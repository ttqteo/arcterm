# Bubbles stay where they are in the agent tree

Date: 2026-12-08. From the brainstorm `.superpowers/brainstorm/board-open-duplicate/`.

## Problem

Opening a board from the agent tree moves agents around. `openBoard`
(`frontend/app/view/boards/boardsplitstore.ts:94`) attaches the board's tied chat (`BoardInfo.agenttabid`) as a bubble.
The tree then nests every bubble under its board's row (`nestBubbles` → `nestListedBubbles` in
`frontend/app/view/agents/agentsidebarmodel.ts`). An agent that sat at the top level of its folder ends up as a child
of the board. The person finds that jump unpleasant.

## Decisions

1. **Clicking a board does not move the agent in the tree** (answer 2). The agent still becomes a bubble on the board,
   as it does today. In the tree it keeps its place at the top level, with ` › <board name>` beside it, the same mark
   the Flat list already shows.
2. **The rule covers every bubble** (answer 3), however it joined the board: clicking the board, dragging an agent onto
   it, the board's chat picker, or + New agent on the board. The tree no longer nests any agent under a board row.
3. **A board row shows only the board's name** (answer 4). It has no bubble count and cannot be folded or unfolded.
   Clicking it still opens the board.
   - *Agent's call (builder question 1):* in the By project tree the board row has no second line either. Today
     `BoardRow` (`agenttree.tsx:4277`) shows `reads <chat>` (`data-tree-board-chat`) only while bubbles are nested
     under it; with nesting gone that line would show on every board row. It is dropped: the chat already carries
     ` › <board>`. The row's `title` tooltip keeps `· reads <chat>`. The Flat list keeps the project on its board rows
     (`data-tree-row-project`), as every Flat row has it.
4. **A sleeping bubble keeps its place** (*Agent's call, builder question 3*). Today a nested bubble is never gathered
   into its folder's "N asleep" row (`sleeperIds` takes only top-level rows, `agentsidebarmodel.ts:492`). With every
   bubble at the top level, `sleeperIds` skips bubbles, so a board's chat that falls asleep stays where it was, with its
   ` › <board>` mark. This now applies to every bubble, including those whose board had no row in the folder.

## What stays the same

- Which agents are bubbles of which board (`boardBubblesAtom`, `attachToBoard`, `syncBoardReaders`). How bubbles
  appear on the stage and their chat windows.
- `openBoard` still attaches the board's tied chat, and focus still moves to the board's reader.
- **Remove from board** stays in a bubble's menu (`boardMenuItems` in `agenttree.tsx`).
- Board rows keep their position after the agents of their folder.

## Code changes (for the builder)

- `agentsidebarmodel.ts`: `nestBubbles` stops nesting. Remove `nestListedBubbles`, and have the `markLoneBubbles` mark
  (`bubbleOf` on a top-level parent row) apply to every bubble, whether or not its board has a row in the folder.
  Remove `bubbles`, `folded` and `hidden` from the board row type (`ProjectTreeRow` kind `"board"`).
- Remove board folding: `foldedBoardsAtom` (`treeviewstore.ts`) and every place that uses it. Grep `foldedBoards`
  first: today it appears in `agenttree.tsx`, `agenttreemodel.ts`, `activenav.ts`, `treepeekmodel.ts`, `flatlist.ts`
  and `agentsidebarmodel.ts`. Also remove the fold control on the board row and any binding or menu item that folds a
  board (check `bindings.ts` and `docs/keyboard-shortcuts.md`).
- Draw the ` › <board>` mark in the By project tree (*Agent's call, from the builder's note*). Today `bubbleOf` is set
  but only `flatlist.ts` `withWhere` reads it (into `where.board`, drawn by `WhereLabel`). Reuse `WhereLabel` with an
  empty project on a bubble's row in `agenttree.tsx`, as the Flat list's filtered view does. Clicking the board name
  opens the board.
- `sleeperIds` skips every bubble (decision 4), with a test.
- **The folded tree's peek drops board framing** (builder question 2, the person's answer). `peekGroups`
  (`treepeekmodel.ts:118-158`) no longer looks for a board's bubbles: remove `PeekBoard`, `PeekRow.board`, the board
  frame on the peek card and the board join in `peekStripItems`. A bubble is listed on the peek like any other agent.
  Update or remove the tests and any scenario step that read the frame.
- `BoardRow`: drop the fold button, the folded rollup and the `reads <chat>` line (decision 3). Update
  `scenarios-boards-split.mjs:578`, which reads `data-tree-board-chat`.
- `agentsidebarmodel.test.ts`: rewrite the `nestBubbles` tests to check the new rule (a bubble stays top-level and
  carries `bubbleOf`; a board row has no `bubbles` field). Remove the fold tests.
- Before deleting a symbol, grep every import of it, `import type` and re-exports included.
- `CHANGELOG.md`: one line under `Changed`, e.g. "Opening a board no longer moves agents in the tree: a bubble stays
  where it was, with › and its board's name beside it."

## Verify

- `npx vitest run frontend/app/view/agents/agentsidebarmodel.test.ts` and the tests of the other files touched.
- `task check:ts`.
- In the app: pick a top-level agent whose tied board exists, click the board's row, and confirm the agent's row does
  not move and shows ` › <board>`. Drag another agent onto the board and confirm the same. The board row shows only its
  name, with no fold control. Clicking ` › <board>` on a row opens the board.
