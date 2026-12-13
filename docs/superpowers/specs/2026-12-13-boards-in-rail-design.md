# Boards in the Agent list: one Boards block, drawn like a block

Date: 2026-12-13. Source: brainstorm `boards-in-rail`. Mockup: `.superpowers/design/boards-in-rail/project/Rail.dc.html`
(By work, the chosen layout).

## Problem

Three things the person named (answer 1):

- In By work, boards look as if they belong to Pinned. `flatlist.ts` `blockRows` (around line 140) puts every board in
  `loose` and draws it after the pinned agents and before the first block, with no header between them.
- The Boards row is drawn unlike a block divider. `BoardsFoldRow` (`agenttree.tsx` ~4476) has its chevron on the right
  and its own row style. `BlockDivider` (`agenttree.tsx` ~5036) puts the chevron on the left, then the label, the count
  and a rule.
- You cannot see which work a board belongs to.

Two lines per board was not one of the person's complaints.

## Decisions

### By work: one Boards block (answer 2)

Every board goes into one block named **Boards**. It has a divider drawn like the work blocks (left chevron, mark,
label, count, rule) and folds the same way they do. The block sits after the work blocks and before Other. A board's
second line names the agent that drew it, in place of the project (below).

A rule closes the pinned block (builder question 6, the person's answer). The other rows `blockRows` puts in `loose`
(councils, queued plans, starting runs, parked launches, splits) keep their place between Pinned and the first block,
but a rule drawn as soon as the pinned rows end (`pinnedRowCount`, `flatlist.ts:261`) stops them looking pinned. The
rule shows only when pinned rows exist and something follows them. Flat has the same pinned block, so it gets the rule
too.

The judge's other options were turned down: a board as a child row under the agent that drew it, boards gathered at the
end of their work's block, and no board rows at all (a chip on the agent's row).

### By project and Flat: the same look (answer 3)

- **By project:** at the end of each folder, a nested **Boards** divider (left chevron), with that folder's boards
  under it. This replaces today's Boards fold row, which sits among the folder's agents (`groupBoards`,
  `boardgroups.ts`). Agent's call (builder question 1): "the end of each folder" is the end of the folder's items,
  after its councils and before the folder's plain divider, services and terminals. The Boards divider stays inside the
  reorderable run, so `orderFolders` and `ENDS_ITEMS` need no new trailing segment. With a project filter (one
  folder, no `group` row) the same place holds.
- **Flat:** one Boards block like By work's, after the agent rows. Agent's call (builder question 4): it folds, with
  the keep rule below, and shares By work's fold key, so folding Boards in one of the two modes folds it in the other.
  Fold marking and its motion come to Flat for this one block only.

### Folded (answer 4)

Folding the Boards block (or a folder's Boards divider) hides its boards except two kinds, which stay drawn under the
divider: the board on the stage (`stageShownAtom(model)`) and boards with a drawing the person has not seen
(`boardUnreadAtom`). Today's `groupBoards` keeps the same ones under a folded Boards row.

### When the block shows, and its default (confirmed guess)

- The block, and a folder's Boards divider, shows from **one** board up. Today's fold waits for two
  (`BOARD_GROUP_MIN = 2`), but a single board with no divider would again look attached to the group above it.
- With no boards there is no block.
- It starts open, like the work blocks. Its folded state is kept per machine, like theirs.
- Which boards are listed does not change (`treeBoards`, `agentsidebarmodel.ts:526`): the boards open in the stage, the
  boards with an unseen drawing, and the latest board of each live chat. Close still hides a board until its next turn.

### A board's second line (confirmed guess)

- The second line names the agent that drew the board: `TreeBoard.chat`, the live agent's name, or else the stored
  `agenttitle`.
- When that chat has closed, the line reads `<stored name> · closed`, in the faint tone. Agent's call (builder
  question 3): English, like the rest of the rail's chrome, with the name first; the mockup's Vietnamese label is not
  the string.
- A board that never had a chat has no second line.
- In Flat the agent's name replaces the project, as in By work. Agent's call (builder question 2): the second line is
  drawn in every mode, By project and filtered lists included, whenever the board has a chat. `BoardRow` takes no
  `showProject` flag for boards any more.
- The ` › <board>` label on the row of an agent chatting on the board stays as it is.

### Left to the builder (confirmed)

- Boards in the block keep the hand-set order (`treeOrder`). Agent's call (builder question 5): a newly drawn board
  lands at the top of its Boards block (By work, Flat) or of its folder's Boards divider (By project); `orderAnchors`
  no longer anchors a board to its chat's item. A board drags within the Boards block and cannot be
  dropped into a work block (`itemDropPlan`, `railblocks.ts`).
- By work's fold key for the Boards block goes through `collapsedBlocksAtom`, with a key of its own that no work block
  can take (a work block's key is `effort:` / `label:` / `OTHER_BLOCK`; see `agentblocks.ts`). By project folds per
  folder.
- Remove `BoardsFoldRow`, `BOARD_GROUP_MIN` and `openBoardGroupsAtom` (`projectfoldstore.ts:20`) once nothing uses
  them. Grep every import first.
- A board is still no focus target: j/k, the digit keys and Ctrl+Tab skip it.
- Update the CDP scenario `board-groups` (`scripts/cdp/scenarios-board-groups.mjs`) to cover all three modes: the block
  and its divider, folded with a stage board and an unread board kept, and By project's nested divider.

## Background

- `TreeBoard.chatId` is `BoardInfo.agenttabid` (`agentsidebarmodel.ts:537`), the chat that drew the board, and `chat`
  is that chat's name.
- By project builds a folder's board rows in `boardRowsOf` (`agentsidebarmodel.ts:716`), after the folder's agents.
- `foldMarks` (`railblocks.ts`) folds By work's blocks. It shuts whole items and keeps open any item holding the focused
  agent or an agent asking (since `076657bb8`). Board rows head an item of their own (`ITEM_HEADS`). The Boards block
  needs its own keep rule: the stage board and the unread boards, not the focus.
- `BoardRow` (`agenttree.tsx` ~4386) draws the second line from `showProject`; it becomes the agent's name.
- `BlockDivider` shows the folded asking badge no more (removed in `076657bb8`). The Boards divider has no badge either:
  its unread boards stay drawn under it.
