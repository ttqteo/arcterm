# Board panel: the right panel follows the board on the stage

Date: 2026-12-12. Source: brainstorm `board-panel`.

## Problem

A board always belongs to a project. `wsh board draw` creates it in the drawing agent's project, which must be a
registered one (`pkg/wshrpc/wshserver/wshserver_boarddrawer.go:128,151`). Its key is `project/boardId`. On the Agent
surface, though, a board is no focus target: while a board is on the stage, `focusIdAtom` still holds the agent focused
before, and the right panel is that agent's `AgentDetailsRail` (`frontend/app/view/agents/agentsurface.tsx:1474`). The
Files tab lists that agent's cwd, and every file opened goes through `openFileInPanel(model, agentId, ref)`
(`agentrailstore.ts:209`) with that agent's id and root. A file opened while looking at a board therefore opens
against the previous agent, which may be in another project.

## Decisions

### What the board's panel holds (confirmed, answer 1)

The board's panel has the Files tab only: the tree of the root folder of the board's project. A click on a file opens
it as a file tab in that panel, resolved against the board's project. There is no Overview, Changes or other tab for a
board.

### Reuse what exists (confirmed)

No new screen. The board owns the right panel only while it is on the stage (`stageShownAtom(model)` is not null) and
the focus is on none of its live bubbles: a board opened on its own from the tree, with the focus on the agent that
held it (`stageOnScreen`'s first case, `boards/boardbubbles.ts:179-207`). When one of its bubbles has the focus, the
panel is that bubble's, as today, matching the header, which over a board is already the focused bubble's
(`agentsurface.tsx:446-448`) (builder question 1). While the board owns it, the panel keeps its current frame:

- The panel state and the tree state are stored under the board's key (`board:<project>/<boardId>`) instead of an
  agent id (`railPanelsAtom`, `railTreeStateAtom`).
- The root is the project's path, read from the registered projects' map (`projectRootsAtom`,
  `worktreegonestore.ts:31`; project name -> root path).
- A file tab the board owns is read-only toward agents: quoting a selection into a chat (`filetab.tsx:93-126`,
  `quoteFileInChat`), sending markdown comments (`mdcomments.ts`, `mdCommentAtom`) and opening an agent's diff
  (`filetab.tsx:245-246`) are hidden, and nothing writes the board's key into `focusIdAtom` (builder question 2).
- Only the Files tab and the file tabs show. Every tab that needs an agent (Overview, Changes, Decided, Transcript, Ask,
  Council, Brainstorm, Initiative, Summary, Study) is hidden.
- Agent's call: board drawings carry no file links today (`boardlinks.ts` knows only element links and `board:`), so
  nothing about links in the drawing is in scope: no drawer, prompt or canvas change.
- Agent's call: a path link in a bubble's chat keeps opening in that bubble's panel, resolved against the bubble's cwd
  (`pathlinkroute.ts` as today), so a file in the bubble's worktree opens the right copy.
- When the board leaves the stage, the panel goes back to the focused agent's, as today.

### Left to the builder (confirmed)

- Let `railPanelsAtom` / `railTreeStateAtom` and the file-tab helpers take an owner key (an agent id, or
  `board:<project>/<boardId>`) instead of only an agent id. `RailHas` already hides tabs by what the owner has; a
  board's owner has `tree: true` and nothing else.
- When the board's project resolves to no path (the project was unregistered since), the panel shows one line saying
  so and no Files tab.
- The panel's keys (`d` toggles it; opening a file from a link) act on the board as owner while the board owns the
  panel.
- Agent's call: a board opened on its own while a plain terminal held the focus still gets its panel. The panel's mount
  gains a board branch instead of rendering only when the subject is an agent; a maximized dock still hides it, as
  today.

## Background

- The stage: `stageShownAtom` (`frontend/app/view/boards/boardbubblesstore.ts:95`) gives the board in front from the
  focus, the bubbles, `boardStageAtom`, the open boards and the roster. The board may stand in front of the focused
  agent when that agent is one of its bubbles (`standsInFor`), or be opened on its own from the tree (the stage
  remembers the agent that held the focus).
- The Files tab is `railtreepane.tsx` (`agentId`, `cwd`); file tabs are `agentrailtabs.ts` `openFile`/`followFile`
  over a `PanelState`.

## Verification

- Unit: the owner-key helpers and the board's `RailHas` in pure `.ts` files with tests beside them.
- UI: a CDP scenario. With agent A focused in project P1 and a board of project P2 opened on its own on the stage, the
  panel lists P2's root and has only the Files tab; opening a file there opens a file tab rooted at P2; closing the
  board brings back A's panel with its tabs as they were. Focusing a bubble of the board shows that bubble's own panel,
  with its tabs.
