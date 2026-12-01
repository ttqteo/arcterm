# Board bubbles from drag and drop (replaces the Focus board button)

Date: 2026-12-01. Supersedes the "Focus board becomes Fold chat into a bubble" and "Dock" parts of
`2026-12-01-board-chat-bubble-design.md`. The bubble itself, its badge and the chat window stay as that spec and
`chatbubble.ts` / `chatbubbleview.tsx` have them.

## Why

The Focus board button on the agent header did two things on one control: a click folded every agent of the board
split into bubbles, a resting pointer opened the snap layouts. It sat on the agent's header while what changed was the
board, it showed on every agent of the split while acting on all of them, and the board's own Expand (⤢) reached the
same bubbles by another road. The person wants an agent to reach a board's bubble by dragging it there, and the board
to stand alone with its agents floating over it.

## The design

1. **Drag an agent onto a board: it becomes a bubble of that board.** A drop anywhere on a board cell (the centre and
   the edges alike) attaches the agent to the board as a bubble. The drop overlay over a board cell shows one zone,
   labelled for the bubble (e.g. "Add as bubble"). Today's Replace / Place left / right / above / below on a board cell
   go away (`griddrop.ts` `allowedZones`, `zoneLabel`).
2. **A board with bubbles stands alone.** There is no more split of a board beside an agent: the board takes the whole
   grid, every agent attached to it shows as a bubble in its corner. Dragging the agent that sits beside a board onto it
   leaves the board alone in the grid with that agent as its bubble. Dragging agent B from the tree onto a board makes
   B a bubble; nothing else moves. A board opened any other way (the board card in a chat, a toast, Library, the
   tree's board row, `wsh ui`; `openBoard` in `boardsplitstore.ts`) opens alone, and the chat the server ties to it
   (`BoardInfo.agenttabid`) becomes its bubble when it is not one yet (builder question 1).
3. **No drop of a board onto an agent.** Dragging a board over an agent cell offers no zone. Only agent → board makes a
   bubble. `tiesBoard`, `tiedBoardZone` and the "Read this chat" label go.
4. **The chat a board reads follows its bubbles.** The agent dragged onto a board is the chat that board reads; with
   several bubbles, the one added last (Agent's call).
5. **Dock: the agent shows alone.** The chat window's Dock button takes the agent out of the bubble: the agent shows
   alone in the grid, the board steps back. Opening the board again shows its remaining bubbles. Fold (back to the
   bubble) stays as it is. Dock detaches: the agent is no longer a bubble of that board (Agent's call). Focusing an
   agent that is a bubble from anywhere else (the tree, a notification or toast, the cockpit keys) shows its board with
   that bubble's chat window open; the agent stays a bubble (builder question 2). So "board + its bubbles" is a grid
   state that focusing one of its agents resolves to (`gridstore.ts` `currentGrid` / `onScreenGrid`), kept within the
   one always-rendered grid: the bubble's cell is restyled, never re-parented.
6. **The Focus button goes.** On every split the header's layout button does one thing: click or rest opens the snap
   layouts, as on a split with no board today. Remove `boardfocus.ts`, `boardfocus.test.ts`, `boardfocusstore.ts`, the
   `onPress` / `pressed` / `boardFocus` props of `GridLayoutButton` (`gridlayoutmenu.tsx`) and their use in
   `agentheader.tsx` (around line 1262) and `agentsurface.tsx`; `chatbubblestore.ts` imports from `boardfocusstore`
   and is updated. Board splits no longer exist, so the layout button never shows on one.
7. **+ New agent on the board.** A + button at the end of the bubble stack in the board's corner, there even when the
   board has no bubble. A click starts a Claude agent at once in the board's project with default settings
   (`launchAgent`, `cockpit-actions.ts`), which is born as a bubble of that board with its chat window open, ready to
   type in. For another runtime or a branch: Ctrl+N, then drag the agent onto the board.

## Left to the builder

- A board split saved from before (grid state, a snap layout) opens as the board alone, the agents that were in the
  split becoming its bubbles.
- Which agents are bubbles of which board is persisted per board and survives a restart (Agent's call); which chat
  window is open is not (`bubbleOpenAtom` stays in memory).
- Terminals and background agents are no bubble: a drop of one on a board offers no zone (Agent's call).
- An agent is the bubble of one board at a time: dropped on another board, it moves there (Agent's call).
- A non-Claude agent (Codex, Pi…) can be a bubble, but does not move the chat the board reads: only a Claude bubble
  does (Agent's call).
- When the bubble the board reads leaves (Dock, moved to another board, closed, asleep), the board reads the most
  recently added Claude bubble still on it; with none, it keeps its old chat, as a board does today when its chat is
  not on screen (Agent's call).
- Only an agent of the board's project can be its bubble: an agent of another project offers no drop zone over the
  board, as `dropAgentOnGrid` refuses another project's tab today (Agent's call).
- `chatbubble.ts` `bubbleIds` today derives bubbles from the cells an expanded board covers (`boardMaxAtom`). It must
  read the board's attached agents instead; whether `boardMaxAtom` and the board's Expand still serve any layout once
  board splits are gone is the builder's to settle, and removed if not.
- Update `scripts/cdp/scenarios-boards-chat.mjs`, `docs/keyboard-shortcuts.md` (the paragraph on the layout button,
  around line 404) and the Unreleased CHANGELOG line about Focus board.

## Verify

- Unit: `griddrop.test.ts` (one bubble zone on a board cell, none for a board over an agent), `chatbubble.test.ts`
  (bubbles from attachments).
- `task check:ts`.
- CDP: `scenarios-boards-chat.mjs` covers drag agent → board (bubble, board alone), Dock (agent alone, board keeps its
  other bubbles), + New agent (bubble with an open window), and no zone for board → agent.

## Builder's decisions (autonomous run, 2026-12-01)

The builder's questions above, and what the code forced, settled as follows. Each says why.

1. **The attachments are their own persisted store, the single source of which agent is a bubble of which board.**
   `boards/boardbubbles.ts` (pure) and `boards/boardbubblesstore.ts` keep `Record<boardKey, agentId[]>` (oldest first)
   in localStorage `board.bubbles`. Why: the spec wants bubbles per board, surviving a restart, while a project has only
   one grid; keeping them in the grid would lose a board's bubbles when another board of the project opens, and would
   be two sources of truth.
2. **Board cells leave the project grids.** A grid holds only agents and terminals again (`gridEligibility` no longer
   adds open boards; `openBoardCellIn` / `replaceBoardCellIn` / `openBoardCell` / `removeBoardCell` /
   `replaceBoardCell` go). Why: design point 2, no split of a board beside an agent.
3. **"The board in front" is a stage, derived, not stored as a grid.** `stageOnScreen` decides which board (if any) is
   shown: (a) the stage set by an explicit open (`boardStageAtom`, in memory: `{ board, holder }`, `holder` being the
   agent in focus when it was opened) while the focus is that holder or one of the board's live bubbles; else (b) the
   board the focused agent is a live bubble of. A board must be open (`openBoardsAtom`) to show. Why: point 5 (focusing a
   bubble from anywhere shows its board) falls out of (b) with no extra state; (a) is needed only for a board with no
   live bubble (a new board, or one whose chat is gone), which still has to show alone with its + button. `focusIdAtom`
   keeps naming an agent at all times: a board never holds focus, as before.
4. **The stage is drawn inside the one terminal grid, and replaces the centre's `board` mode.** While a stage shows,
   the grid's only cell is the board's (`BoardGridCell`, whole area); each live bubble's own cell wrapper is restyled to
   a bubble (hidden, mounted) or a window, as `cellLook` does today. `agentcenter.ts`'s `board` CenterMode,
   `boardAloneAtom` and `BoardAlone` go and `showBoardAlone`'s callers open the stage. Why: a bubble window is the
   agent's own cell restyled, and the centre modes hide the whole terminal stack; two "board alone" views would also
   be two sources of truth.
5. **The board's Expand (⤢) and `boardMaxAtom` go.** Why: a board on the stage always takes the whole grid; there is
   no split left for Expand to cover.
6. **Opening a board** (`openBoard(model, chat, project, boardId)`, `chat` now meaning the board's tied chat,
   `BoardInfo.agenttabid`, or undefined when the caller cannot know it, never the agent it was opened beside): the
   board opens; the tied chat, when it can be a bubble (D12) and is not this board's bubble yet, becomes its last
   bubble (moving off another board if it was one); the focus goes to the board's reader bubble, else its last live
   bubble, whose window opens; with no live bubble the stage holds the agent in focus. Every opener goes through it
   and passes the tie it has: the board card, the drawer's toast, Library, openref (`wsh ui`, its `board.agenttabid`)
   and the tree's board row (the tie from the project's loaded `boardListAtom`). Why: point 2 and builder question 1
   say every opener attaches the tie; one function keeps that rule in one place.
7. **Focusing a bubble opens its window.** When the focus moves to an agent that is a live bubble of the board on
   screen, its window opens (one at a time, `toggleOpen`). Fold closes the window and leaves the focus where it is.
   Why: point 5 (builder question 2), and it gives + New agent its open window for free.
8. **Dock** detaches the agent, clears the stage and focuses the agent: it shows alone. **Close** (the board header's
   ×) takes the board off the open list and clears the stage: the agent in focus shows alone, the bubbles stay the
   board's and show again when it opens. Why: point 5; a closed board must not come back the moment its bubble is
   focused.
9. **A stage that no longer shows is cleared** (the focus moved to an agent that is neither its holder nor its bubble),
   so returning to the old holder later shows that agent alone, not the board. Why: a stale stage would make the board
   reappear unasked.
10. **The header over a stage** is the focused bubble's (as under today's expanded board); with the focus on no bubble
    (a board with none live) no agent header row is drawn over the board. Why: the holder is not on screen, so its
    header would name the wrong thing.
11. **A bubble may also be a cell of a split.** Attaching does not take the agent out of a split; focusing it shows its
    board (rule 3b), focusing another cell of the split shows the split with it as a plain cell. Why: one wrapper per
    agent makes both looks safe, and pulling it from the split is extra code no point asks for (YAGNI).
12. **Who can be a bubble** (`canBeBubble`): an agent tab (kind `agent` or none), live (has a terminal), of the board's
    project. Terminals, background agents and another project's agents get no zone. A sleeping agent stays attached and
    shows as a bubble with its state; it never reads the board. Ended agents are pruned from the attachments only once the
    roster is seeded (`rosterSeededAtom`): a roster still loading would wipe the saved bubbles at every launch.
13. **The reader** (`boardReader`): the last attached Claude bubble that is live and awake. After every attach, detach
    and roster change, a board whose reader differs from its tie (`BoardInfo.agenttabid` from `boardListAtom`, only once
    that list is loaded) is moved with `moveBoardToChat`; with no reader it keeps its tie. A failed move shows the
    "The board kept its chat" toast and is not retried until the inputs change. Why: points 4 and the builder's
    "board reads" rules; the server already refuses a non-Claude or ended tab.
14. **Drop on a board cell**: one zone covering the whole cell, labelled "Add as bubble", the same wherever the pointer
    is; a board drag offers no zone anywhere. Boards are no longer draggable (the tree's board row and the board cell's
    header drop their drag). Why: points 1 and 3; a drag no target accepts should not start.
15. **Saved board splits migrate once on load**: each project grid holding a board cell attaches its other cells to
    that board (terminals included; they never show, and the seeded prune drops them), and the grid becomes its focused
    tab alone. The board is already open (it was a cell), so the focused agent, now a bubble, shows the board. Why:
    the builder's first point, done before any reconcile can prune the board cell.
16. **+ New agent** sits last in the bubble column, a 48 px round button with a `+`, shown on every stage. It launches
    Claude in the board's project with the defaults Ctrl+N uses for Claude (no branch, no task), attaches the new id at
    once (a pending tab is in the roster, so the prune keeps it), and sets the stage `{ board, holder: newId }` so the
    board stays in front while the tab is still pending (launchAgent itself moves the focus to the new tab); rule 7
    opens its window when it goes live. The defaults are the launcher's (`launchermodal.tsx`): Ctrl+N only opens the
    launcher. A launch that fails shows a toast.
17. **Board switching** (the board header's switcher, `switchBoard`) opens the other board on the stage with rule 6's
    focus, and closes the one it left.
18. **Removed files**: `boardfocus.ts`, `boardfocus.test.ts`, `boardfocusstore.ts`; `scenarios-boards-split.mjs`
    keeps the board cell's own steps (header, status line, drawings), run on the stage instead of a split.
19. **The board header's chat picker** (`boardsplit.tsx` `onChat`) attaches the picked Claude agent as the board's
    bubble (D13 then makes it the reader and moves the tie), instead of calling `moveBoardToChat` alone. Why: a tie
    moved behind the bubbles' back would be moved back by the reader sync on the next roster change.
20. **Library's "Open in split"** becomes **Open** (on the Agent surface's stage, through `openBoard`), and its
    `splitAnchor` / `splitTitle` go. Why: there are no board splits left to open into.
