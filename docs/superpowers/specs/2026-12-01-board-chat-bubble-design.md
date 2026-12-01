# Board + chat bubble: the agent folds into a bubble over its board

Date: 2026-12-01 · Mockup: `.superpowers/design/chat-file-open/project/A-rail-docks.dc.html` (gitignored canvas)

## Why

With a board split beside an agent, the chat column takes room the drawing needs, even under Focus board (chat 3 :
board 7). A file link clicked in that chat makes it worse: `openFileInPanel` (`agentrailstore.ts:201`) sets
`railVisibleAtom` to true, the rail pushes in, Focus board turns off and the board is squeezed further.

## Decisions

1. **Scope: only a board split.** The bubble exists only while the grid on screen is a board split beside an agent
   (`boardFocusTarget(grid) != null`, `boardfocus.ts`). No bubble on other surfaces or other grids.
2. **Focus board becomes "Fold chat into a bubble".** The header button that `boardfocus.ts` / `boardfocusstore.ts`
   drive today keeps its place and its hover (snap layouts open on rest, as now). Its press now:
   - gives the board the whole grid,
   - folds the agent's cell into a bubble in the board's bottom-right corner,
   - folds the agent tree and hides the rail, as Focus board does today.
   A second press puts back the layout the first press found (the same `keptAtom` mechanism, per project). The 3 : 7
   layout stays reachable from snap layouts (3 | 7), so dropping Focus board's own press loses nothing.
3. **The bubble.** A 48 px round button with the agent's provider mark, a state dot (working / idle / asking colours
   as the sidebar) and the unread count badge (`--color-unread`); an asking agent shows an amber `?` badge instead
   (one bubble is one agent, so there is no count of askers to show). A click opens the **chat window**; a click on
   the bubble again folds it.
4. **The chat window.** About 400 × 620, floating over the board left of the bubble column, its bottom level with the
   bubble's, border `edge-strong`, raised
   surface. Its header: the agent's name, state and project, a **Dock** button (puts back the split: same as the
   header's second press) and a **Fold** button (back to the bubble). Its body is the agent cell as it is today (Chat
   or Terminal, whichever the cell shows).
5. **File links in Chat show at rest.** An inline-code path that `PathLink` makes a link (`markdownmessage.tsx:209`)
   gets a dotted underline at rest, not only on hover; the last one clicked turns solid accent. Plain code
   (`build_messages`, `_SYSTEM`) stays as it is. This applies to every Chat, not only the bubble (the
   `chat-inline-code` canvas of 2026-11-19 proposed the same and never shipped).
6. **A file clicked from the bubble's chat docks the rail.** The rail opens on the right with the Files tab (today's
   `openFileInPanel`), the board shrinks to make room, and the bubble and its window move to stay left of the rail.
   Closing the rail gives the board its width back; the bubble stays as it was.

## Hard constraint: no re-parenting

The agent cell must stay a child of the one always-rendered grid with its stable key (architecture.md "Agent surface
rules"): moving it into a portal or another parent remounts the xterm and replays the TUI. The bubble state restyles the
cell in place: it leaves the grid's flow (absolutely positioned inside the grid parent, which is allowed for a grid
child) at a fixed size, and the board cell takes the full track. The window opens and closes at a fixed size: nothing
animates the cell's size (the terminal refits through `term.tsx`'s ResizeObserver). Folded to the bubble, the cell is
`hidden` exactly as an off-grid cell is today, so it stays mounted.

## Agent's calls

- **The bubble is built on the board's Expand.** `boardMaxAtom` (`boards/boardsplitstore.ts:61`) already gives a board
  cell the whole grid and hides the other cells under it, still mounted (`agentsurface.tsx:996`). The bubble state is
  that Expand: whenever an expanded board covers an agent cell, the agent shows as a bubble. So the board header's own
  Expand also gives a bubble, and the header button's press is Expand plus the tree folded and the rail hidden. The
  press no longer changes the split's shares; "focused" means the board is expanded, whatever the rail does since
  (decision 6 opens the rail without leaving the bubble state).
- One bubble per agent cell in the split (a board split has one agent today, so one bubble); other agents are not
  shown as bubbles.
- The window does not drag or resize in this version; it sits left of the bubble.
- With nothing kept (the board was expanded from its own header, not by the press), Dock and the press's undo only
  turn the Expand off: the tree and the rail stay as they are.
- Picking a snap layout (3 | 7 included) while the board is expanded turns the Expand off, so the layout shows.
- Esc inside the chat box keeps its current meaning; it does not fold the window.
- The bubble state lives in memory per project, like Focus board's kept layout; an app restart shows the split.

## Out of scope

Bubbles on other surfaces, a bubble per sidebar agent, dragging the window, and opening files inside the bubble.

## Verify

- Pure model: the layout a press leaves and what a second press restores (extend `boardfocus.test.ts` style tests for
  the bubble state; the rail-open case keeps the bubble state).
- CDP scenario: a board split, press the header button → board full width, bubble visible; open the window; click a
  path link → rail docked, board narrower, window left of the rail; press again → split back. `arc:ux-check` for the
  window's open/fold motion and the dotted underline at rest.
- The agent's TUI is not replayed when folding and unfolding (the cell's xterm instance survives).
- CHANGELOG: one `Changed` line (Focus board folds the chat into a bubble) and one `Changed` line (file links in Chat
  show a dotted underline).
