# Board bubbles from drag and drop (the Focus board button goes)

Implements `docs/superpowers/specs/2026-12-01-board-focus-button-design.md`: its "Builder's decisions" section (numbered
D1-D20 below) is binding for every task. An agent dragged onto a board becomes that board's bubble; a board shows alone
on a "stage" in the one terminal grid, its bubbles in its corner; the header's Focus board button, the board's Expand,
board splits and the centre's `board` mode go.

Shared rules for every task: keep the Agent surface's terminal stack one always-rendered grid (AGENTS.md): a bubble's
cell is restyled, never re-parented or conditionally rendered. Colors from `@theme` tokens. Pure logic in a `.ts` with a
`.test.ts` beside it; no jsdom render tests. Handle errors at the boundary (a failed RPC shows a toast), never swallow
them. Before changing a symbol's signature or deleting it, grep its references across `frontend/` and `scripts/`.

**Spec:** `docs/superpowers/specs/2026-12-01-board-focus-button-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boardstore`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat boards-split boards-library board-model-frame chat-board-ref surface-smoke`

### Task 1: The bubbles store and the stage rule
**Depends on:** none
**Files:** `frontend/app/view/boards/boardbubbles.ts`, `frontend/app/view/boards/boardbubbles.test.ts`, `frontend/app/view/boards/boardbubblesstore.ts`, `frontend/app/view/boards/boardbubblesstore.test.ts`

The single source of which agent is a bubble of which board (D1), the stage rule (D3, D9), who can be a bubble (D12),
the reader (D13) and the saved-split migration (D15). Must not import `agents/gridstore.ts` (gridstore imports this).

Interface other tasks rely on (names and shapes are fixed; add helpers freely):

- `boardbubbles.ts` (pure, no store):
  - `type Bubbles = Readonly<Record<string, readonly string[]>>` (boardKey → agent ids, oldest first)
  - `parseBubbles(raw: unknown): Bubbles` (repairs anything stored)
  - `attachBubble(b: Bubbles, board: string, id: string): Bubbles` (takes `id` off any other board; on this board it
    moves to last)
  - `detachBubble(b: Bubbles, id: string): Bubbles`, `boardOfBubble(b: Bubbles, id: string): string | undefined`
  - `interface BubbleTab { id: string; kind?: string; blockId?: string; agent?: string; sleeping?: unknown; project?: string }`
  - `liveBubbles(b: Bubbles, board: string, roster: readonly BubbleTab[]): string[]` (attach order; only roster tabs
    with a terminal and kind `agent` or none)
  - `pruneBubbles(b: Bubbles, roster: readonly BubbleTab[]): Bubbles` (drops ids not in the roster or not an agent;
    returns the same object when nothing changes)
  - `canBeBubble(tab: BubbleTab | undefined, boardProject: string): boolean` (D12; project as `projectOf` reads it)
  - `boardReader(b: Bubbles, board: string, roster: readonly BubbleTab[]): string | undefined` (D13: last live,
    awake, `agent === "claude"` bubble)
  - `interface Stage { board: string; holder: string | undefined }`
  - `stageOnScreen(input: { focusId: string | undefined; bubbles: Bubbles; stage: Stage | null; openBoards: ReadonlySet<string>; roster: readonly BubbleTab[] }): string | null` (D3 rules a then b; boardKey or null)
  - `migrateBoardSplits(grids: ProjectGrids, b: Bubbles): { grids: ProjectGrids; bubbles: Bubbles; changed: boolean }` (D15; types from `agents/agentgrid.ts`, board ids via `boards/boardcell.ts` `boardCellRef`)
- `boardbubblesstore.ts`:
  - `boardBubblesAtom` (localStorage `board.bubbles`, `getOnInit: true`, read through `parseBubbles`)
  - `boardStageAtom: PrimitiveAtom<Stage | null>` (in memory)
  - `stageShownAtom(model: { focusIdAtom: Atom<string | undefined>; agentsAtom: Atom<ReadonlyArray<BubbleTab>> }): Atom<string | null>` (memoized per model; reads `openBoardsAtom` from `boards/boardentries.ts`)
  - `attachToBoard(ref: BoardSplit, agentId: string, roster: readonly BubbleTab[]): void` and
    `detachFromBoard(agentId: string, roster: readonly BubbleTab[]): void`: write the atom, then `syncBoardReaders`
  - `syncBoardReaders(roster: readonly BubbleTab[]): void` (D13: per board with bubbles, compare `boardReader` to the
    tie in the loaded `boardListAtom(project)` from `boardstore.ts`; differs and non-null → `moveBoardToChat`
    (`boardactions.ts`); a rejection shows the "The board kept its chat" toast; the same (board, reader) is not
    retried until it changes)  - `pruneBoardBubbles(roster: readonly BubbleTab[], seeded: boolean): void` (a no-op until `seeded`, D12)

Acceptance (`npx vitest run frontend/app/view/boards/boardbubbles.test.ts`): attach moves an agent between boards and
re-attach moves it last; detach; liveBubbles skips terminals, background agents, tabs with no terminal and ids not in
the roster; canBeBubble refuses another project, a terminal, a background agent; boardReader picks the last awake live
Claude bubble, skips Codex/Pi and sleeping ones, and is undefined with none; stageOnScreen: an explicit stage shows
while the focus is its holder or its live bubble, and not after the focus moves to another agent; focus on a live
bubble of an open board shows that board with no stage set; a closed board never shows; migrateBoardSplits turns a
grid `[agent A, board B, agent C]` (focused A) into the grid `[A]` with B's bubbles `[A, C]` and leaves a grid without a
board cell untouched (`changed: false`). `npx vitest run frontend/app/view/boards/boardbubblesstore.test.ts`
(mock `boardactions.ts` and the toast): `syncBoardReaders` moves a board only when its loaded tie differs from the
reader, not while the list is unloaded nor with no reader, shows the toast on a rejection and does not retry the same
(board, reader); `pruneBoardBubbles` keeps every saved bubble while not seeded.

### Task 2: Drop an agent on a board: one bubble zone
**Depends on:** Task 1 (calls attachToBoard and canBeBubble)
**Files:** `frontend/app/view/agents/griddrop.ts`, `frontend/app/view/agents/griddrop.test.ts`, `frontend/app/view/agents/griddropoverlay.tsx`

D14 and spec points 1 and 3. `allowedZones` gains the board cases: a board drag offers `[]` on any cell; a board target
offers `["center"]` only when the caller says the dragged tab can be its bubble (pass that in, e.g. an options
argument), else `[]`. `zoneLabel` loses `ties` and says "Add as bubble" for a board target. `tiesBoard` and
`tiedBoardZone` go, with their tests. In the overlay, a board target computes `canBeBubble` from the roster and the
board's project, highlights the whole cell whatever the pointer's zone, and its drop calls `attachToBoard` (no focus
change, no grid change); the board-drop branch (`ensureBoardOpen`, `moveBoardToChat`) goes. An Alt-drop mention on an
agent cell stays as it is.

Acceptance (`npx vitest run frontend/app/view/agents/griddrop.test.ts`): one zone on a board cell for a bubble-able
agent and none for a terminal or another project's agent; no zone for a board dragged over an agent cell or a board
cell; agent-on-agent zones unchanged; the label "Add as bubble". Scenario steps: Task 6.

### Task 3: The header's layout button does one thing
**Depends on:** none
**Files:** `frontend/app/view/agents/agentheader.tsx`, `frontend/app/view/agents/gridlayoutmenu.tsx`

Spec point 6. Remove the `onPress` / `pressed` / `boardFocus` props of `GridLayoutButton` and `data-board-focus`; in
`agentheader.tsx` remove the `boardfocus` / `boardfocusstore` imports and the Focus target (`focusTarget`,
`boardFocused`, `boardFocusOn`); the button's label and title are the plain Layout ones on every split. The split check (~line 648) stops passing
`openBoards` to `gridEligibility`: use `eligibleIds([...rosterAgents, ...rosterTerminals])` from `gridstore.ts` (valid
before and after Task 4) and drop the `openBoardsAtom` read. Do not delete
the boardfocus files (Task 5 does, after `agentsurface.tsx` stops importing them).

Acceptance: `task check:ts` passes; grep finds no `boardFocus` / `data-board-focus` in these two files. Scenario steps:
Task 6 (the layout button on a two-agent split opens the snap layouts on click).

### Task 4: Board cells leave the grid; openers open the stage
**Depends on:** Task 1 (stageShownAtom, boardStageAtom, migrateBoardSplits, attachToBoard)
**Files:** `frontend/app/view/agents/gridstore.ts`, `frontend/app/view/agents/gridstore.test.ts`, `frontend/app/view/agents/gridstore.persist.test.ts`, `frontend/app/view/agents/activenav.ts`, `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/boards/boardcell.ts`, `frontend/app/view/boards/boardcell.test.ts`, `frontend/app/view/boards/boardsplitstore.ts`, `frontend/app/view/boards/boardsplitstore.test.ts`, `frontend/app/view/boards/boardsplit.tsx`, `frontend/app/view/boards/boardapplier.ts`, `frontend/app/view/boards/boardapplier.test.ts`, `frontend/app/view/agents/gridlayoutstore.ts`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/chatboardcard.tsx`, `frontend/app/view/jarvis/openref.ts`, `frontend/app/view/jarvis/openref.test.ts`, `frontend/app/view/library/boarddelete.ts`, `frontend/app/view/library/boarddelete.test.ts`, `frontend/app/view/library/libraryboards.tsx`, `frontend/app/view/library/libraryboardsmodel.ts`, `frontend/app/view/library/libraryboardsmodel.test.ts`

D2, D5 (except deleting `boardMaxAtom`, Task 5), D6, D8 (Close), D15 (the call), D17.
- `gridstore.ts`: `gridEligibility` no longer adds open boards (drop its `openBoards` parameter; fix the callers in
  `agentsurface.tsx` and `activenav.ts` / `treeSplits`); `openBoardCell` / `removeBoardCell` / `replaceBoardCell` go;
  `currentGrid(model)` returns `{ ids: [boardCellId], focused: boardCellId }` while `stageShownAtom(model)` names a
  board; `canOpenInSplit` is false then. Run `migrateBoardSplits` once on load of the stored grids, before anything
  reconciles them, writing both atoms when `changed`.
- `boardcell.ts`: drop `openBoardCellIn`, `replaceBoardCellIn` and `boardCellIds` if unused; keep the id helpers.
- `boardsplitstore.ts`: `openBoard(model, chat: string | undefined, project, boardId)` per D6 is the one opener, plus
  `dockBubble(model, agentId)` (D8); `closeBoard` per D8 (also
  clears the stage when it is that board); `switchBoard` per D17; `ensureBoardOpen` stays (the drop overlay calls it until Task 2 removes that call).
  `boardMaxAtom` / `setBoardMax` stay exported for `agentsurface.tsx` until Task 5, with no other caller.
- Callers: the tree's board row (click → `openBoard` with the tie from the project's loaded `boardListAtom`; its
  "Open in split" item, its Expand item and its drag go), `openref.ts` (`showBoardAlone` → `openBoard` with
  `board.agenttabid`), `boarddelete.ts` (a deleted board on the stage clears it, in
  place of `boardAloneAtom`), Library's open (`libraryboards.tsx`, D20: "Open in split" becomes Open through `openBoard` with the
  row's tie, `splitAnchor` / `splitTitle` go from `libraryboardsmodel.ts` with their tests; "Open beside Chat…"
  passes the picked tab), `chatboardcard.tsx` and `boardapplier.ts` (pass the tie). `boardsplit.tsx`: no Expand button, always
  drawn expanded, the header's drag handle goes, and its chat picker (`onChat`) calls `attachToBoard` (D19). `gridlayoutstore.ts`: the `setBoardMax` loop goes.
- `agentcenter.ts` is Task 5's: stop reading `boardAloneAtom` / `showBoardAlone` everywhere else here.

Acceptance (`npx vitest run frontend/app/view/agents/gridstore.test.ts frontend/app/view/agents/gridstore.persist.test.ts frontend/app/view/boards/boardsplitstore.test.ts frontend/app/view/boards/boardcell.test.ts frontend/app/view/jarvis/openref.test.ts frontend/app/view/library/boarddelete.test.ts frontend/app/view/boards/boardapplier.test.ts`):
a grid never holds a board cell after reconcile; a saved split with a board migrates to its focused tab with the board's
bubbles; `currentGrid` is the board cell alone while a stage shows and `openInSplit` refuses; `openBoard` with a live
Claude tie attaches it, focuses it and sets the stage; with no live bubble the stage holds the current focus;
`dockBubble` detaches, clears the stage and focuses the agent; `closeBoard` takes the board off the open list and
clears its stage but keeps its bubbles; `switchBoard` moves the stage and closes the board left; openref opens a live board through `openBoard` with its
tie attached (openref.test.ts). Scenario steps: Task 7's switcher, Close and chat-picker steps, Task 6's open from the
card.

### Task 5: The stage on the surface: bubbles from attachments, Dock, + New agent
**Depends on:** Task 3 (agentheader stops importing boardfocus), Task 4
**Files:** `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/agentcenter.ts`, `frontend/app/view/agents/chatbubble.ts`, `frontend/app/view/agents/chatbubble.test.ts`, `frontend/app/view/agents/chatbubbleview.tsx`, `frontend/app/view/agents/chatbubblestore.ts`, `frontend/app/view/boards/boardsplitstore.ts`, `frontend/app/view/boards/boardsplitstore.test.ts`, `frontend/app/view/agents/boardfocus.ts`, `frontend/app/view/agents/boardfocus.test.ts`, `frontend/app/view/agents/boardfocusstore.ts`

D3, D4, D7, D9, D10, D16, spec points 5-7.
- `chatbubble.ts`: `bubbleIds` takes the board on screen and its live attached ids (from Task 1), not the cells under
  an expanded board; `cellLook` keeps its contract. Update `chatbubble.test.ts`.
- `agentsurface.tsx`: while `stageShownAtom(model)` names a board, the grid's only visible cell is that board's
  `BoardGridCell` (whole area, wrapper `data-board-cell-of` plus `data-board-stage="<project>/<board>"`); the board's
  live bubbles' wrappers wear `data-cell-look="bubble|window"` as today, every other tab wrapper stays hidden and
  mounted. Header per D10. Effects: `pruneBoardBubbles(roster, rosterSeeded)` and `syncBoardReaders` on roster change; clear a stage that no
  longer shows (D9; never one whose holder is the focus); open the focused bubble's window when the focus moves onto a live bubble (D7). Dock calls
  `dockBubble` (Task 4). Remove `maxedBoard` / `boardMaxAtom` use and `BoardAlone`; then delete `boardMaxAtom` /
  `setBoardMax` from `boardsplitstore.ts` (and their tests in `boardsplitstore.test.ts`), the `board` CenterMode, `boardAloneAtom` and `showBoardAlone` from
  `agentcenter.ts`, and `boardfocus.ts`, `boardfocus.test.ts`, `boardfocusstore.ts` (grep every import first).
- `chatbubbleview.tsx`: the Dock button's `aria-label` becomes `"Dock: show the agent alone"` and its title says the
  agent shows alone (no "split back"); `BubbleStack` renders on
  every stage, its last item a 48 px round `+` button (`data-bubble-new`, `aria-label="New agent on this board"`)
  calling `newBubbleAgent` (D16), placed in `chatbubblestore.ts`: `launchAgent` with the launcher's Claude defaults
  (`launchermodal.tsx`; Ctrl+N only opens the launcher), then at once `attachToBoard` and the stage
  `{ board, holder: newId }`; toast on failure.
- `chatbubblestore.ts`: drop the `boardfocusstore` reference in its comment.

Acceptance (`npx vitest run frontend/app/view/agents/chatbubble.test.ts`, `task check:ts`): bubbles come from
attachments, in attach order, live agents only; grep finds no `boardMaxAtom`, `boardAloneAtom`, `boardfocus` in
`frontend/`. Scenario steps: Task 6 (drag → bubble with the board alone, Dock, + New agent, focus a bubble from the
tree) and Task 7 (a board opened from the tree shows on the stage).

### Task 6: Scenario boards-chat, shortcuts doc, changelog
**Depends on:** Task 2 (the bubble drop zone the steps drag onto), Task 5 (the stage, Dock and + button the steps drive)
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`, `docs/keyboard-shortcuts.md`, `CHANGELOG.md`, `docs/hand-checks.md`

Replace steps 7b-7f's Focus-board presses with (each a screenshot plus a DOM assert; keep reading the agent cell's
`[data-agent-terminal] .xterm` node before and after to prove no remount): the board card opens the board alone on the
stage with its chat as a bubble whose window is open; dragging the second fixture agent from the tree onto the board
(a synthetic drag with `application/x-arc-agent`) shows the "Add as bubble" zone and leaves two bubbles, the board
still alone; dragging the board's tree row is impossible and dragging a board over an agent cell offers no zone (assert
the overlay shows no zone); Fold and reopen a window; Dock (`[aria-label="Dock: show the agent alone"]`): the agent shows alone with no board cell on screen, and
opening the board again shows the one remaining bubble; focusing that bubble's tree row shows the board with its
window open; + New agent (`[data-bubble-new]`) adds a bubble whose window opens (stub the launch the way the scenario's
fixtures stub other commands if a real one cannot run); the file link step (7e) runs in an open window; the snap layout
step (7f) moves to a plain two-agent split and asserts the layout button opens the layouts on click. Update the header
comment's selectors. `docs/keyboard-shortcuts.md` (~line 404): the layout button paragraph loses Focus board; add a
sentence on dragging an agent onto a board; Library: Boards (~line 350) says a live agent's board opens alone
on the Agent surface with its chat as a bubble. `docs/hand-checks.md`: rewrite the two bubble entries (~lines 43-60)
for the stage (no Expand, no Focus board, Dock shows the agent alone) and add a `- [ ]` line for each motion the
scenario's end states cannot show (the window's entrance, the + agent's window opening when it goes live). `CHANGELOG.md` Unreleased: replace the Focus board line with one user-facing
line (drag an agent onto a board to make it a bubble, + to start one there, Dock shows the agent alone; boards no
longer split beside an agent).

Acceptance (no CDP in a worker: the run's Final is the live pass): `node --check scripts/cdp/scenarios-boards-chat.mjs`
passes; each step above exists with a numbered name, a screenshot and a DOM assert; Final's `boards-chat` runs them.

### Task 7: The other board scenarios run on the stage
**Depends on:** Task 5 (the stage the boards now open on)
**Files:** `scripts/cdp/scenarios-boards-split.mjs`, `scripts/cdp/scenarios-boards-library.mjs`, `scripts/cdp/scenarios-boards-model.mjs`, `scripts/cdp/scenarios-chat-board-ref.mjs`

D4, D18. `boards-split`: a board opens from its tree row on the stage (`[data-board-stage]`, its cell the grid's only
visible one) instead of a cell beside the agent; drop the steps about the sibling cell, Expand, board drags and splits;
keep the header, status line, dense/small board and drawings steps (8b, 17, 18) on the stage; keep the switcher
step (~lines 857-870, its `SPLIT(B1)` selectors read the stage) and assert the board left is closed (no longer in
`[data-board-stage]`, not open); keep the chat-picker step (13) and assert the picked agent is now a bubble of the board
(`[data-chat-bubble="<id>"]`); add a Close step: the board header's × leaves the agent in focus alone (no
`[data-board-stage]`), and opening the board again from its tree row shows its bubbles back. `boards-library`: the
`[data-board-alone]` and split assertions read the stage. `board-model-frame` and `chat-board-ref`: their board-cell
selectors find the board on the stage. Each changed step keeps a screenshot and a DOM assert.

Acceptance (no CDP in a worker: the run's Final is the live pass): `node --check` passes on each of the four files;
the switcher, chat-picker and Close steps exist with numbered names, screenshots and DOM asserts; Final runs them.
