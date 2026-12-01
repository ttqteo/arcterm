# Board + chat bubble Implementation Plan

**Spec:** `docs/superpowers/specs/2026-12-01-board-chat-bubble-design.md`
**Prototype:** .superpowers/design/chat-file-open/project
**Check:** `task check:ts`
**Verify:** `node scripts/verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat`

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** On a board split, the agent folds into a bubble in the board's corner and its chat opens as a floating
window over the board; file links in Chat show they open even when not hovered.

**Architecture:** The bubble state is the board's existing Expand (`boardMaxAtom`): an expanded board covers the
agent cell, which stays in the one always-rendered grid (`agentsurface.tsx`) and is restyled in place: `hidden` when
folded, absolutely positioned at a fixed size when its window is open. It is never re-parented, so the xterm is never
remounted. The header's Focus board press becomes Expand + tree folded + rail hidden. A pure model decides which cells
are bubbles, which badge a bubble wears and which windows are open; a small jotai store holds the open set.

**Tech Stack:** React 19, jotai, Tailwind 4 tokens (`frontend/tailwindsetup.css`), vitest, CDP scenarios.

**Rules every task keeps (AGENTS.md):** never re-parent a pane or render the grid conditionally; nothing animates a
cell's size; colours only from `@theme` tokens; no jsdom render tests (logic in a pure `.ts` with a `.test.ts`); lint
and format only the paths you touched (`npx eslint <paths>`, `npx prettier --check <paths>`); commits carry no
attribution trailer.

---

### Task 1: Focus board press becomes Expand + fold tree + hide rail

**Depends on:** none
**Files:** `frontend/app/view/agents/boardfocus.ts`, `frontend/app/view/agents/boardfocus.test.ts`, `frontend/app/view/agents/boardfocusstore.ts`, `frontend/app/view/agents/agentheader.tsx`, `frontend/app/view/agents/gridlayoutstore.ts`

Today `boardfocus.ts` sets the split's shares to chat 3 : board 7. Per the spec ("Agent's calls"), the press now turns
the board's Expand on (`setBoardMax`, `frontend/app/view/boards/boardsplitstore.ts:63`), folds the tree and hides the
rail; it no longer touches `gridSizesAtom`. "Focused" is now: that board's `boardMaxAtom` is on (the rail may have been
opened since by a file link, which must not read as unfocused). `boardMaxAtom` is not persisted, so "nothing kept"
only happens when the board was expanded from its own header: then undoing turns the Expand off and leaves the tree
and the rail as they are (spec "Agent's calls").

**Step 1: Rewrite the tests first** in `boardfocus.test.ts`:

- `boardFocusTarget(grid)` returns `{ cell: <the first board cell id> }` when a board shares the grid with another
  cell, else `null` (keep the three null cases of today's first test; replace the share expectations with the cell id,
  e.g. `expect(boardFocusTarget({ ids: ["a", BOARD], focused: "a" })).toEqual({ cell: BOARD })`).
- `focusedLayout(before)` returns `{ treeFolded: true, railVisible: false, boardMax: true }`.
- `isBoardFocused(now)` is `now.boardMax` alone: true with the rail visible and the tree open too.
- `unfocusedLayout(now, before)` returns `before` with `boardMax: false` when kept; with nothing kept
  `{ ...now, boardMax: false }` (tree and rail untouched), e.g. now `{ treeFolded: false, railVisible: true,
  boardMax: true }` → `{ treeFolded: false, railVisible: true, boardMax: false }` and now `{ treeFolded: true,
  railVisible: false, boardMax: true }` → `{ treeFolded: true, railVisible: false, boardMax: false }`.

Run: `npx vitest run frontend/app/view/agents/boardfocus.test.ts` → FAIL (old signatures).

**Step 2: Implement** in `boardfocus.ts`: `FocusLayout = { treeFolded: boolean; railVisible: boolean; boardMax: boolean }`,
`BoardFocusTarget = { cell: string }`; drop `BOARD_FOCUS_OTHER_SHARE`, the axis logic and the `GridSizes` import. Update
the file's top comment to say the press expands the board and the agent shows as a bubble (spec decision 2).

**Step 3: Store** (`boardfocusstore.ts`): `layoutOf(project, target)` reads `treeFoldedAtom`, `railVisibleAtom` and
`boardMaxAtom(boardKey(boardCellRef(target.cell)!))` (`boardCellRef` from `@/app/view/boards/boardcell`); `write`
sets those three. `Kept` keeps only `before`. `boardFocusedAtom` becomes `(project, target) => get(boardMaxAtom(...))`.
`toggleBoardFocus(project, target)` keeps its name and parameters (Task 3's Dock calls it). Drop `gridSpan`,
`clampShare`, `gridSizesAtom`, `sizesOf` imports.

**Step 4: Snap layouts while expanded** (`gridlayoutstore.ts` `applyGridLayout`): after a successful
`relayoutGrid`, turn the Expand off for each board cell of the grid (`boardCellRef(id)` non-null →
`setBoardMax(ref, false)`), so picking 3 | 7 while focused shows the 3 : 7 split (spec decision 2: the 3 : 7 layout
stays reachable from snap layouts). Tree and rail stay as they are; a kept layout left behind is overwritten by the
next press.

**Step 5: Header** (`agentheader.tsx:1266-1275`): keep the call sites; change the title texts to
`"Fold chat into a bubble: the board takes the whole grid (rest the pointer here for layouts)"` and, when on,
`"Restore layout: the chat back beside the board, the sidebar and the rail as they were"`; `ariaLabel` "Fold chat into
a bubble" / "Restore layout". Keep `data-board-focus` as it is (the scenario reads it).

**Step 6:** `npx vitest run frontend/app/view/agents/boardfocus.test.ts` → PASS; `task check:ts` clean. Commit:
`git commit -m "feat(boards): Focus board expands the board and folds the chat" -- <the five files>`

**Acceptance:** `boardfocus.test.ts` passes; scenario `boards-chat` step 7b (rewritten in Task 5) shows the board over
the whole grid after the press, and step 7f the snap layout after a pick while expanded.

### Task 2: Bubble model and store

**Depends on:** none
**Files:** `frontend/app/view/agents/chatbubble.ts`, `frontend/app/view/agents/chatbubble.test.ts`, `frontend/app/view/agents/chatbubblestore.ts`

**Step 1: Failing tests** (`chatbubble.test.ts`) for pure functions

```ts
export interface BubbleCell { id: string; kind?: "agent" | "terminal" | "background" }
// the agent cells an expanded board covers, in grid order: each is a bubble. Terminals are no bubble (they stay hidden
// under the board as today), and with no expanded board there are none.
export function bubbleIds(cells: readonly BubbleCell[], boardMax: string | null): string[];
// how a covered cell shows: "window" when its chat window is open, else "bubble"; "cell" when no board covers it
export function cellLook(id: string, bubbles: readonly string[], open: ReadonlySet<string>): "cell" | "bubble" | "window";
// the open set after a click on a bubble: its window toggles, and opening one folds any other (one window at a time)
export function toggleOpen(open: ReadonlySet<string>, id: string): ReadonlySet<string>;
// the badge a bubble wears (spec decision 3): an asking agent "?" in amber whatever its unread count, else its unread
// count as unreadLabel draws it (unreadagents.ts), else none
export function bubbleBadge(state: string, unread: number): { kind: "asking"; label: "?" } | { kind: "unread"; label: string } | null;
```

Cases: no `boardMax` → `[]`; board cell ids (`board:` prefix) never bubbles; terminals never; two agents → both, in
order; `cellLook` for an id not in `bubbles` → `"cell"`; `toggleOpen(∅, a)` → `{a}`, `toggleOpen({a}, a)` → `∅`,
`toggleOpen({a}, b)` → `{b}`; `bubbleBadge("asking", 3)` → asking, `bubbleBadge("idle", 0)` → `null`,
`bubbleBadge("working", 2)` → unread with `unreadLabel(2)`.

Run: `npx vitest run frontend/app/view/agents/chatbubble.test.ts` → FAIL.

**Step 2: Implement** `chatbubble.ts` (pure, imports nothing from React or stores except `unreadLabel` from
`./unreadagents`; board prefix as in `boardfocus.ts`, a local `"board:"` constant with a comment pointing at
`boards/boardcell.ts BOARD_CELL_PREFIX`).

**Step 3: Store** `chatbubblestore.ts`: `bubbleOpenAtom = atom<ReadonlySet<string>>(new Set())` (in memory, spec:
restart shows the split), `toggleBubble(id)` (sets `toggleOpen(current, id)`), `foldBubble(id)`.

**Step 4:** tests PASS. Commit `feat(agents): which agent cells an expanded board turns into bubbles`.

**Acceptance:** `chatbubble.test.ts` passes, including the one-window rule (`toggleOpen`) and the badge rule.

### Task 3: Render the bubble and the floating chat window

**Depends on:** Task 2 (uses `bubbleIds`, `cellLook`, `bubbleBadge` and the store)
**Files:** `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/chatbubbleview.tsx`

Mockup: `A-rail-docks.dc.html` in the Prototype folder (the bubble column bottom-right, the window left of it). The
mockup draws three bubbles to show their states; this build draws one per agent cell the board covers (spec "Agent's
calls"), today one.

**Step 1: The grid parent** (`agentsurface.tsx:948`): add `relative` to its className, so absolutely placed children
sit inside it (a grid container is the containing block of an absolute child only when it is positioned). Do not
change anything else about the grid.

**Step 2: The agent cell** (`agentsurface.tsx:965-1011`): compute `const look = cellLook(a.id, bubbles, open)` with
`bubbles = bubbleIds(cells.map(<each cell's tab>), boardMax)` once per render above the map, built from the grid's
`cells` (the cells on screen), not from `cellTabs`/`cellTabById` (which hold every mounted tab). Today a covered cell
is `hidden` (`boardMax == null` fails). Keep that for `look === "bubble"`. For `look === "window"`:

- `style`: not `placementStyle(cell.placement)` (an absolute grid child with a grid-row/column is placed in that
  grid area, so it would land in the agent's old track): pass `{ gridArea: "auto", "--cell-bar-h": "36px" }`.
- `className`: drop the base `relative` (it would override `absolute`) and use
  `"absolute bottom-[16px] right-[72px] z-[30] flex h-[620px] w-[400px] max-h-[calc(100%-32px)] flex-col overflow-hidden rounded-[14px] border border-edge-strong bg-surface-raised"`
  (`isolate min-h-0 min-w-0` stay).
- the window bar (Step 3) in place of the cell bar.

Same element, same key, same children: only the style, the className and the bar change, so the pane is never
re-parented. Add `data-cell-look={look}` to the wrapper for the scenario. The size is fixed: no transition on width or
height (motion, if any, is opacity/transform only, per `docs/superpowers/specs/2026-07-03-cockpit-motion-system-design.md`).

**Step 3: `chatbubbleview.tsx`**: two components.

- `BubbleWindowBar({ agent, onDock, onFold })`: a 36 px row (the grid's `--cell-bar-h`, so ChatLayer's
  `top-[var(--cell-bar-h)]` in `chatpane.tsx:1290` sits right under it), the state dot
  (`STATE_COLOR[shownState(agent.state, activity)]` from `agentheader.tsx` / `bgactivity.ts:55`, `activity` read as
  the agent header reads it), the name, the state label (`STATE_LABEL`), the project; right side a Dock button
  (`aria-label="Dock beside the board"`, lucide `PanelRight`) and a Fold button (`aria-label="Fold to bubble"`, lucide
  `Minus`). Attributes: `data-bubble-window-bar`.
- `BubbleStack({ model, ids })`: absolute `bottom-[16px] right-[16px] z-[31] flex flex-col gap-[12px]`, one 48 px
  round `<button>` per id (`data-chat-bubble="<id>"`, `aria-pressed` when its window is open, `aria-label` "<name>,
  <state>"), border `border-edge-strong`, `border-accent` (2 px) when open. Inside it: the provider mark
  (`RuntimeMark runtime={agent.agent}` from `runtimemark.tsx`), a state dot in the corner
  (`data-bubble-state="<shown state>"`, coloured as the bar's dot), and the badge from
  `bubbleBadge(agent.state, unread)` (`unread` from `unreadAgentsAtom`, `unreadagentsstore.ts`): unread in
  `bg-unread text-background`, asking `?` in `bg-warning text-on-warning`; attribute `data-bubble-badge="<kind>"`.
  Click → `toggleBubble(id)` (so a click on the bubble of an open window folds it).

Render `BubbleStack` inside the grid parent, after the board cells, when `bubbles.length > 0`. Dock =
`toggleBoardFocus(project, boardFocusTarget(grid)!)` always: after Task 1 it restores the kept layout after a header
press, and only turns the Expand off when the board was expanded from its own header. Fold = `foldBubble(id)`.

**Step 4:** Keyboard: the bubble buttons are real `<button>`s; Esc is not bound (spec: Esc keeps its meaning in the
chat box).

**Step 5:** `task check:ts` clean; `npx eslint` and `npx prettier --check` on the two files. Commit
`feat(agents): an expanded board shows its agent as a bubble with a chat window`.

**Acceptance:** scenario `boards-chat` steps 7c and 7d (Task 5).

### Task 4: File links show at rest

**Depends on:** none
**Files:** `frontend/app/view/agents/pathlinkcontext.tsx`, `frontend/app/view/agents/pathlinkstate.ts`, `frontend/app/view/agents/pathlinkstate.test.ts`, `frontend/app/view/agents/markdownmessage.tsx`

Today `PathLink` underlines only on hover (`pathlinkcontext.tsx`, `hover:underline`). It also serves
`chatfilepill.tsx:19`, `chatstepsview.tsx:106` and `narrationtimeline.tsx:467`, which keep their look: spec decision 5
is inline-code links only.

**Step 1:** `pathlinkstate.ts` (pure + one atom): `lastOpenedPathAtom = atom<string | null>(null)` and
`linkLook(path, last): "rest" | "opened"`. Test it in `pathlinkstate.test.ts`. Run → FAIL, implement, PASS.

**Step 2:** `PathLink` takes a new prop `showAtRest?: boolean`; only `markdownmessage.tsx:209` passes it. Call
`useAtomValue(lastOpenedPathAtom)` at the top, before the `opener == null` return (hooks rule). With `showAtRest`: at
rest `underline decoration-dotted decoration-muted underline-offset-[3px]`; when `linkLook` is `"opened"`,
`decoration-solid decoration-accent`; hover keeps `hover:text-accent-soft`; add `data-path-link-look={look}`. Without
it, the classes are today's. On open from any PathLink (click, Enter/Space, the menu's "Open beside the agent") set
`lastOpenedPathAtom` to the path.

**Step 3:** `task check:ts`; lint and format the touched files. Commit
`feat(chat): a file link shows a dotted underline before you hover it`.

**Acceptance:** `pathlinkstate.test.ts` passes; scenario `boards-chat` step 7e (Task 5).

### Task 5: Scenario steps, docs and changelog

**Depends on:** none (the scenario's attribute and function names are fixed in this plan)
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`, `CHANGELOG.md`, `docs/keyboard-shortcuts.md`, `docs/hand-checks.md`, `docs/hand-checks-11.md`

**Step 1: Scenario `boards-chat`** (`scripts/cdp/scenarios-boards-chat.mjs`; read its header comment and step 7b at
line ~694 first; do not prettier this file). Today 7b ends with `closeSplit()` and the "no board split, no button"
check (line ~747): move both to the end of the last new step (7f), so 7c–7f run on the split 7b leaves. Each step
reads stores the way 7b's `layout()` does (`AC.agentPage` + `mod(...)`).

- **7b (rewrite):** press `[data-board-focus]` → `boardMaxAtom` of the board on and the board cell over the whole
  grid (its box equals the grid's content box within 1 px), the tree folded, the rail hidden, one
  `[data-chat-bubble]` visible with a `[data-bubble-state]` dot matching the agent's shown state, the agent cell
  `data-cell-look="bubble"`; press again → the split back (tree open, rail shown, shares as before), no bubble.
  Store the agent cell's xterm element (`[data-agent-terminal="<id>"] .xterm`) on `window.__bubbleXterm` before the
  first press and check after each press that the same node is still in the document (`isConnected` and `===` the
  current query): proves no remount across fold and unfold.
- **7c:** press again (bubble state); click `[data-chat-bubble]` → `[data-bubble-window-bar]` visible, the agent cell
  `data-cell-look="window"`, its box 400 wide and ≤ 620 high, its bottom 16 px above and its right edge 72 px left of
  the grid's (within 2 px), so inside the board's area, not the agent's old track; the bubble `aria-pressed="true"`;
  the xterm node unchanged. Screenshot. Click the bubble again → the window folded (`data-cell-look="bubble"`), the
  bubble left; click it once more to reopen.
- **7d:** click the window's Fold (`[aria-label="Fold to bubble"]`) → the window gone, the bubble left, xterm node
  unchanged; open the window again and click Dock (`[aria-label="Dock beside the board"]`) → the split back as 7b's
  second press left it, xterm node unchanged. Then expand the board from its own header (`setBoardMax(ref, true)` via
  `mod("app/view/boards/boardsplitstore.ts")`) with the tree open and the rail shown, open the window, Dock → Expand
  off, tree still open, rail still shown.
- **7e:** press into the bubble state and open the window. In the chat, an inline path link
  (`[data-path-link-look]`) has `data-path-link-look="rest"` and a dotted underline
  (`getComputedStyle(el).textDecorationStyle === "dotted"`); click it → the rail visible, the board narrower than
  before, the window still open and its right edge left of the rail's left edge, the bubble still shown, the link's
  look `"opened"`. Screenshot. Close the rail (`railVisibleAtom` false) → the board back to the grid's full width, the
  bubble still shown, `boardMaxAtom` still on.
- **7f:** with the board expanded, apply the 3 | 7 snap layout (`applyGridLayout(model, <the 3|7 id>)` via
  `mod("app/view/agents/gridlayoutstore.ts")`, or the layout menu as an existing step does) → Expand off, the split
  drawn about 0.3 : 0.7, no bubble. Then the moved `closeSplit()` and the "no board split, no button" check.

The chat needs a message with an inline path the agent's cwd holds: add one to the scenario's fixture transcript if it
has none (see how `scenarios.mjs:39732` finds `docs/guide.md:9`).

**Step 2: CHANGELOG.md**, top section, `Changed` (one line each, for the user; not `<!-- big -->`: a change to an
existing button, and a big line's picture can only be made in the Final, after Verify has checked it):
- "Focus board on a board split now folds the chat into a bubble in the board's corner and gives the board the whole
  grid; click the bubble to chat in a window over the board, Dock to put the split back. The 3 | 7 layout is still in
  the snap layouts."
- "A file path in Chat that opens a file shows a dotted underline before you hover it."

**Step 3:** `docs/keyboard-shortcuts.md:404`: the layout button on a board split is now "Fold chat into a bubble".

**Step 4:** `docs/hand-checks-11.md:215` (the Focus board entry): rewrite it for the new press (tree folds, rail goes,
the board takes the grid, the agent shows as a bubble; a second press puts it back), keeping its `- [ ]`.
`docs/hand-checks.md`: one `- [ ] (arcterm) …` line for the window's open/fold motion (watch it in the dev app: no
size animation, no flash of the cell at its grid place).

**Step 5:** `npx vitest run frontend/app/cockpit/whatsnew.test.ts` → PASS.
Commit `docs: board chat bubble in the changelog, shortcuts and hand checks` plus the scenario.

**Acceptance:** the scenario steps 7b–7f run in the Final; `whatsnew.test.ts` passes.
