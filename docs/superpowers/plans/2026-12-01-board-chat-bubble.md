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
are bubbles; a small jotai store keeps which windows are open.

**Tech Stack:** React 19, jotai, Tailwind 4 tokens (`frontend/tailwindsetup.css`), vitest, CDP scenarios.

**Rules every task keeps (AGENTS.md):** never re-parent a pane or render the grid conditionally; nothing animates a
cell's size; colours only from `@theme` tokens; no jsdom render tests (logic in a pure `.ts` with a `.test.ts`); lint
and format only the paths you touched (`npx eslint <paths>`, `npx prettier --check <paths>`); commits carry no
attribution trailer.

---

### Task 1: Focus board press becomes Expand + fold tree + hide rail

**Depends on:** none
**Files:** `frontend/app/view/agents/boardfocus.ts`, `frontend/app/view/agents/boardfocus.test.ts`, `frontend/app/view/agents/boardfocusstore.ts`, `frontend/app/view/agents/agentheader.tsx`

Today `boardfocus.ts` sets the split's shares to chat 3 : board 7. Per the spec ("Agent's calls"), the press now turns
the board's Expand on (`setBoardMax`, `frontend/app/view/boards/boardsplitstore.ts:63`), folds the tree and hides the
rail; it no longer touches `gridSizesAtom`. "Focused" is now: that board's `boardMaxAtom` is on (the rail may have been
opened since by a file link, which must not read as unfocused).

**Step 1: Rewrite the tests first** in `boardfocus.test.ts`:

- `boardFocusTarget(grid)` returns `{ cell: <the first board cell id> }` when a board shares the grid with another
  cell, else `null` (keep the three null cases of today's first test; replace the share expectations with the cell id,
  e.g. `expect(boardFocusTarget({ ids: ["a", BOARD], focused: "a" })).toEqual({ cell: BOARD })`).
- `focusedLayout(before)` returns `{ treeFolded: true, railVisible: false, boardMax: true }`.
- `isBoardFocused(now)` is `now.boardMax` alone: true with the rail visible and the tree open too.
- `unfocusedLayout(now, before)` returns `before` with `boardMax: false` when kept; with nothing kept (app restarted)
  `{ treeFolded: false, railVisible: true, boardMax: false }`.

Run: `npx vitest run frontend/app/view/agents/boardfocus.test.ts` → FAIL (old signatures).

**Step 2: Implement** in `boardfocus.ts`: `FocusLayout = { treeFolded: boolean; railVisible: boolean; boardMax: boolean }`,
`BoardFocusTarget = { cell: string }`; drop `BOARD_FOCUS_OTHER_SHARE`, the axis logic and the `GridSizes` import. Update
the file's top comment to say the press expands the board and the agent shows as a bubble (spec decision 2).

**Step 3: Store** (`boardfocusstore.ts`): `layoutOf(project, target)` reads `treeFoldedAtom`, `railVisibleAtom` and
`boardMaxAtom(boardKey(boardCellRef(target.cell)!))` (`boardCellRef` from `@/app/view/boards/boardcell`); `write`
sets those three. `Kept` keeps only `before`. `boardFocusedAtom` becomes `(project, target) => get(boardMaxAtom(...))`.
Drop `gridSpan`, `clampShare`, `gridSizesAtom`, `sizesOf` imports.

**Step 4: Header** (`agentheader.tsx:1266-1275`): keep the call sites; change the title texts to
`"Fold chat into a bubble: the board takes the whole grid (rest the pointer here for layouts)"` and, when on,
`"Restore layout: the chat back beside the board, the sidebar and the rail as they were"`; `ariaLabel` "Fold chat into
a bubble" / "Restore layout". Keep `data-board-focus` as it is (the scenario reads it).

**Step 5:** `npx vitest run frontend/app/view/agents/boardfocus.test.ts` → PASS. Commit:
`git commit -m "feat(boards): Focus board expands the board and folds the chat" -- <the four files>`

**Acceptance:** scenario `boards-chat` step 7b (rewritten in Task 4) shows the board over the whole grid after the press.

### Task 2: Bubble model and store

**Depends on:** none
**Files:** `frontend/app/view/agents/chatbubble.ts`, `frontend/app/view/agents/chatbubble.test.ts`, `frontend/app/view/agents/chatbubblestore.ts`

**Step 1: Failing tests** (`chatbubble.test.ts`) for a pure function

```ts
export interface BubbleCell { id: string; kind?: "agent" | "terminal" | "background" }
// the agent cells an expanded board covers, in grid order: each is a bubble. Terminals are no bubble (they stay hidden
// under the board as today), and with no expanded board there are none.
export function bubbleIds(cells: readonly BubbleCell[], boardMax: string | null): string[];
// how a covered cell shows: "window" when its chat window is open, else "bubble"; "cell" when no board covers it
export function cellLook(id: string, bubbles: readonly string[], open: ReadonlySet<string>): "cell" | "bubble" | "window";
```

Cases: no `boardMax` → `[]`; board cell ids (`board:` prefix) never bubbles; terminals never; two agents → both, in
order; `cellLook` for an id not in `bubbles` → `"cell"`.

Run: `npx vitest run frontend/app/view/agents/chatbubble.test.ts` → FAIL.

**Step 2: Implement** `chatbubble.ts` (pure, imports nothing from React or stores; board prefix as in
`boardfocus.ts`, a local `"board:"` constant with a comment pointing at `boards/boardcell.ts BOARD_CELL_PREFIX`).

**Step 3: Store** `chatbubblestore.ts`: `bubbleOpenAtom = atom<ReadonlySet<string>>(new Set())` (in memory, spec:
restart shows the split), `toggleBubble(id)`, `foldBubble(id)`. Opening one window folds any other (one window at a
time).

**Step 4:** tests PASS. Commit `feat(agents): which agent cells an expanded board turns into bubbles`.

### Task 3: Render the bubble and the floating chat window

**Depends on:** Task 2 (uses `bubbleIds`, `cellLook` and the store), Task 1 (the window's Dock button calls `toggleBoardFocus` with its new target)
**Files:** `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/chatbubbleview.tsx`

Mockup: `A-rail-docks.dc.html` in the Prototype folder (the bubble column bottom-right, the window left of it).

**Step 1: The grid parent** (`agentsurface.tsx:948`): add `relative` to its className, so absolutely placed children
sit inside it. Do not change anything else about the grid.

**Step 2: The agent cell** (`agentsurface.tsx:994-1011`): compute `const look = cellLook(a.id, bubbles, open)` with
`bubbles = bubbleIds(<the cells' tabs>, boardMax)` once per render above the map. Today a covered cell is `hidden`
(`boardMax == null` fails). Keep that for `look === "bubble"`. For `look === "window"`, render the same wrapper with
`"absolute bottom-[16px] right-[72px] z-[30] flex h-[620px] w-[400px] max-h-[calc(100%-32px)] flex-col overflow-hidden rounded-[14px] border border-edge-strong bg-surface-raised"`
instead of `hidden`, and the window header (Step 3) in place of the cell bar. Same element, same key, same children:
only the className and the bar change, so the pane is never re-parented. The size is fixed: no transition on width or
height (motion, if any, is opacity/transform only, per `docs/superpowers/specs/2026-07-03-cockpit-motion-system-design.md`).

**Step 3: `chatbubbleview.tsx`**: two components.

- `BubbleWindowBar({ agent, onDock, onFold })`: 42 px row, the state dot (`STATE_COLOR[shownState(agent)]` from
  `agentheader.tsx` / `bgactivity.ts`), the name, the state label, the project; right side a Dock button
  (`aria-label="Dock beside the board"`, lucide `PanelRight`) and a Fold button (`aria-label="Fold to bubble"`,
  lucide `Minus`). Attributes: `data-bubble-window-bar`.
- `BubbleStack({ model, ids })`: absolute `bottom-[16px] right-[16px] z-[31] flex flex-col gap-[12px]`, one 48 px
  round `<button>` per id (`data-chat-bubble="<id>"`, `aria-pressed` when its window is open, `aria-label` "<name>,
  <state>"), border `border-edge-strong`, `border-accent` (2 px) when open; inside it the agent's state glyph as the
  sidebar row draws it; an unread badge from `unreadAgentsAtom` (`unreadagentsstore.ts`) with `unreadLabel`
  (`unreadagents.ts`) in `bg-unread text-background`, or for an asking agent the count in `bg-warning
  text-on-warning`. Click → `toggleBubble(id)`.

Render `BubbleStack` inside the grid parent, after the board cells, when `bubbles.length > 0`. Dock =
`toggleBoardFocus(project, target)` when the header's Focus is on, else `setBoardMax(ref, false)` (the board was
expanded from its own header). Fold = `foldBubble(id)`.

**Step 4:** Keyboard: the bubble buttons are real `<button>`s; Esc is not bound (spec: Esc keeps its meaning in the
chat box).

**Step 5:** `task check:ts` clean; `npx eslint` and `npx prettier --check` on the two files. Commit
`feat(agents): an expanded board shows its agent as a bubble with a chat window`.

**Acceptance:** scenario `boards-chat` steps 7c and 7d (Task 4).

### Task 4: File links show at rest

**Depends on:** none
**Files:** `frontend/app/view/agents/pathlinkcontext.tsx`, `frontend/app/view/agents/pathlinkstate.ts`, `frontend/app/view/agents/pathlinkstate.test.ts`

Today `PathLink` underlines only on hover (`pathlinkcontext.tsx`, `hover:underline`).

**Step 1:** `pathlinkstate.ts` (pure + one atom): `lastOpenedPathAtom = atom<string | null>(null)` and
`linkLook(path, last): "rest" | "opened"`. Test it in `pathlinkstate.test.ts`. Run → FAIL, implement, PASS.

**Step 2:** In `PathLink`: at rest `underline decoration-dotted decoration-muted underline-offset-[3px]`; when
`linkLook` is `"opened"`, `decoration-solid decoration-accent`; hover keeps `hover:text-accent-soft`. On open (click,
Enter/Space, the menu's "Open beside the agent") set `lastOpenedPathAtom` to the path. Add
`data-path-link-look={look}` for the scenario.

**Step 3:** `task check:ts`; lint and format the touched files. Commit
`feat(chat): a file link shows a dotted underline before you hover it`.

**Acceptance:** scenario `boards-chat` step 7e (Task 5).

### Task 5: Scenario steps, docs and changelog

**Depends on:** Task 1 (the scenario presses the new Focus press), Task 3 (the scenario reads `data-chat-bubble` and `data-bubble-window-bar`), Task 4 (the scenario reads `data-path-link-look`)
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`, `CHANGELOG.md`, `docs/keyboard-shortcuts.md`, `docs/hand-checks.md`

**Step 1: Scenario `boards-chat`** (`scripts/cdp/scenarios-boards-chat.mjs`; read its header comment and step 7b at
line ~694 first; do not prettier this file):

- **7b (rewrite):** press `[data-board-focus]` → the board cell spans the grid (its style `gridColumn: 1 / span 2`),
  the tree folded, the rail hidden, one `[data-chat-bubble]` visible; press again → the split back, no bubble.
- **7c:** with Focus on, click `[data-chat-bubble]` → `[data-bubble-window-bar]` visible, the agent cell's box is
  400 × ≤620 at the grid's bottom-right; the cell's xterm element is the same node before and after (store it on
  `window.__cell` before, compare after: proves no remount). Screenshot.
- **7d:** click the window's Fold → the window gone, the bubble left; click Dock → the split back.
- **7e:** in the chat, an inline path link has `data-path-link-look="rest"` and a dotted underline
  (`getComputedStyle(el).textDecorationStyle === "dotted"`); click it with the window open → the rail visible, the
  window still open and its right edge left of the rail's left edge, the link's look `"opened"`. Screenshot.

The chat needs a message with an inline path the agent's cwd holds: add one to the scenario's fixture transcript if it
has none (see how `scenarios.mjs:39732` finds `docs/guide.md:9`).

**Step 2: CHANGELOG.md**, top section, `Changed` (one line each, for the user):
- "Focus board on a board split now folds the chat into a bubble in the board's corner and gives the board the whole
  grid; click the bubble to chat in a window over the board, Dock to put the split back. The 3 | 7 layout is still in
  the snap layouts." Mark it `<!-- big -->` with a `<!-- shot: … -->` as dev-workflow "CHANGELOG markup" says
  (`whatsnew.test.ts` checks it).
- "A file path in Chat that opens a file shows a dotted underline before you hover it."

**Step 3:** `docs/keyboard-shortcuts.md:404`: the layout button on a board split is now "Fold chat into a bubble".

**Step 4:** `docs/hand-checks.md`: a `- [ ] (arcterm) …` line for the window's open/fold motion and for typing in the
window's Chat while a long TUI turn streams (no replay).

**Step 5:** `npx vitest run frontend/app/cockpit/whatsnew.test.ts` → PASS.
Commit `docs: board chat bubble in the changelog, shortcuts and hand checks` plus the scenario.
