# Sub-blocks in the Agent list: a block inside a block

Spec from the brainstorm `sub-blocks` (2026-12-14). Board:
`.superpowers/design/sub-blocks/project/Sidebar.dc.html` (By work at 280px: child blocks first, each a step in).

## Why

By work cuts the Agent list into blocks, but only one level deep. A block's menu has Rename and Merge into…, and a
merge folds one block away into another. The person wants to keep related blocks as blocks and group them under a
parent (evo-pov and evo-read under thesis), so they sit together and fold together.

## How blocks work today

- `agentblocks.ts` `cutBlocks` cuts the rail into blocks. An item (an agent, a run with its workers, a board) goes to
  one block key: `label:<text>` (coined by the small grouping model, or made by hand) or `effort:<oid>` (an
  initiative).
- Where a session was put is filed in the workspace meta `session:groups` as `{ block, by: model | hand, at }`.
  Blocks made by hand are listed in `session:handblocks`.
- The block order is one flat list of keys (`agent.tree.blockorder`).
- A block with fewer than two items falls into Other, unless it was made by hand. A block with an asking agent rises
  to the top.
- A label block's right-click menu has only Rename and Merge into… (`agenttree.tsx` `openBlockMenu`, `railblocks.ts`
  `mergeTargets`). An initiative's block and Other have no menu.
- Nothing stores a parent for a block. Initiatives have a parent link (`ParentOID`, `pkg/waveobj/wtype.go`), but the
  block cut does not read it, and this spec does not use it.

## What a parent block is

- Any work block can be a parent. Moving evo-read into evo-pov keeps evo-read as its own block inside evo-pov:
  evo-pov keeps its own agents, and evo-read shows inside it. A merge folds a block away; a move keeps it.
- Blocks nest to any depth: a child block can take children of its own (thesis › evo-pov › evo-read).
- Every work block can move into another block and take child blocks: a label block (the model's or one made by hand)
  and an initiative's block alike. Other and Boards never move and never take children.
- Nesting shows only in By work, the one mode with work blocks. Flat and By project are unchanged.

## Putting a block in, taking it out

- **In: Move into… in the block's right-click menu**, beside Merge into…. Right-click evo-read, Move into… → evo-pov.
  The submenu lists every work block except the block itself and the blocks inside it, so no block can end up inside
  itself.
- An initiative's block gets a right-click menu with only Move into… (no Rename, no Merge: its title is the
  initiative's).
- **Out: drag.** A dragged divider drops in a gap between dividers at its own level or any level above it (its
  parent's, the top level), and lands at that level and place. A gap among another block's child blocks refuses the
  drop, with a no-drop mark. Drag never puts a block inside another block; only Move into… does.
- **Later the same day (the person asked): In by drag too.** A divider dropped on the *middle* of another block's divider
  moves into it, as Move into… does (`agenttree.tsx` `BlockInto`, `railblocks.ts` `canMoveInto`). The middle is one more
  gap of the list, its line at the divider's centre, so the nearest-gap pick gives it the middle half of the divider and
  the edges stay with the gaps above and below, which still reorder and drag out as above. Lit, it rings the target's
  divider in the accent. The dragged block itself, a block inside it, the block it sits in now, Other and Boards refuse
  it with the no-drop mark. The gaps between dividers keep the rule above: a drop *between* blocks never nests.
- A parent moves with its children, by drag or by Move into….
- The grouping model does not nest blocks. It keeps filing sessions into label keys as today; a label that is a child
  block is still just a key.

## How it looks

- A child block steps in one level (17px) under its parent, with a tree guide line down its side, and its agent rows
  step in with it. It is the look agents nested under agents already have (`agenttree.tsx` `Guides`, `levelPad`,
  `GUIDE_PX` / `LEVEL_PX`).
- Under a block's divider come its child blocks first, then its own agents, like folders before files in a file
  tree. A child block always hangs right under its parent's divider, never under an agent, and a block's own agents
  keep their width.

## Counts, folds, asking

- A parent's count includes the agents of all its child blocks (thesis 4 on the board). A folded divider carries no
  unread badge: a fold keeps every agent with an unread turn drawn under it, at any depth, with its own count on its row,
  so a badge over the shut rows would always read 0 (run 935e30b1 dropped `foldedUnread`, chunk 42; the 1.18.x change
  that keeps unread agents in view said so: "Unread turns now show on those rows instead of a count on the folded
  divider"). One exception, since c8127d586: a paused run folds with its block even when it holds an unread turn
  (unless one of its agents asks you or is the one open); Other's folded divider says how many paused runs it shut
  ("N paused"), and no divider counts the turns that wait.
- Folding a parent hides its child blocks too. As today, the focused agent and the agents asking you stay drawn
  under a folded divider, at any depth. Such an agent shows alone, right under the folded divider at that block's
  level, not stepped in: no child divider is drawn for it. So a child divider row is never shut or kept on its own; a
  fold shuts the whole run of rows below its divider (child dividers included) up to the next divider at its own
  level or above, and keeps only the kept agents' rows, flattened. `foldMarks` and the j/k and digit
  navigation (`foldBlocks`, `activenav.ts`) follow that.
- A block with an asking agent rises to the top today. With nesting, the top-level block that holds it rises among
  the top-level blocks, and inside each parent the child that holds it rises above its siblings.

## When a block lives

- **Agent's call:** a block stays while it or any block inside it has an agent. A parent with no agents of its own
  keeps its divider, its name and the hand mark, kept alive by the parent link, whether its last own agent was closed
  or moved to another block. Closing or moving one agent never reshapes the tree. So `keepMade`, `dropEmptyBlocks`
  and `prunePlaces` are no longer the only things that decide whether a block lives, and the cut builds a divider for
  a key that has no items of its own but has child blocks with agents.
- **Agent's call:** moving a block into another block, or out by drag, marks it as placed by hand, so it stands with
  one agent at any level, like a block made with New block…, and does not fall into Other. The mark covers an
  initiative's block too, which has no places to keep it by today, so it is a mark of its own, not `session:handblocks`
  alone.
- A link outlives its child block for initiatives only. An initiative's block whose agents all closed (or that has too
  few open agents to form) keeps its link, and returns inside its old parent when its agents reopen. A label block's
  link dies with the block, every way it can go (last agent closed or moved away, under two items, its places cut by
  the cap), so a label the model coins again later starts at the top level. The parent map is pruned on every places
  write and on roster changes, not only on close. Links of initiatives that no longer exist are pruned too.

## What happens to children

- Rename keeps a block's children.
- Merge into… moves the merged block's child blocks into the target.
- A block with agents below it never goes away (above), so no child block is ever left without its parent.

## Left to the builder

- Where a block's parent is kept: a new workspace meta map beside `session:groups` (child block key → parent key),
  carried by Rename and Merge like the places are (`agentgroupstore.ts` `refileBlock`).
- Cutting blocks into a tree (`agentblocks.ts` `cutBlocks`), with the asking lift and the one-agent rule for nested
  blocks, as pure functions with unit tests beside them.
- The drop test for a dragged divider (`blockDropTarget`): which level a gap belongs to, and the edge case of a
  parent with no own agents, where the gap after its last child and the next top-level divider meet (decide by the
  pointer's x, or give it to the top level).
- The divider's guide lines and 17px step, from the agent rows' `Guides` and `levelPad`.
- The Move into… submenu, and the small menu on an initiative's block.
- A CDP scenario that nests two blocks and shows the result, and a CHANGELOG line.

## The builder's decisions

Made by the lead of the run that builds this (2026-12-14), each with why. The names below are the contract the plan's
tasks share.

### D1. One map holds the link and the hand mark

- Workspace meta `session:blockparents` (Go `SessionBlockParents map[string]string`, `pkg/waveobj/wtypemeta.go`):
  child block key → parent block key, or `""` for a block put at the top level by hand (dragged out).
- An entry is the "placed by hand" mark: a block with one stands with one item, at any level, an initiative's too.
  Its value is where it sits. No entry: the block sits at the top level and follows the two-item rule as today.
- TS: `export type BlockParents = Readonly<Record<string, string>>` in `agentblocks.ts`.
- Why one map: the link and the mark are written by the same two acts (Move into…, drag out) and must live and die
  together. Two stores could disagree; one cannot.

### D2. The cut is a tree

- `CutOptions.parents?: BlockParents` (and `BlocksView.parents?` in `flatlist.ts`).
- `AgentBlock` gains `depth: number` (0 at the top) and `children: AgentBlock[]` (drawn order). `items` stays the
  block's own items. `count` = own items + every child block's `count`: items, as today, not agents.
- `cutBlocks` returns the top-level blocks (Boards and Other among them, placed as today). `walkBlocks(blocks)` gives
  every block flattened, parent before its children (pre-order). `moveChoices` lists from `walkBlocks`.
- A block's parent is its entry in `parents` when the entry names a work block (`label:` / `effort:`) other than
  itself. An entry that names nothing, names Other or Boards, or closes a cycle puts the block at the top level.
- A block stands when it has 2+ own items, or is made (`made`), or has an entry in `parents` and 1+ own item, or holds
  a standing child block. A block that does not stand sends its items to Other, as today.
- Siblings: ordered by the stored block order (`applyBlockOrder` over the siblings). The asking lift runs in each
  sibling group, by the longest wait anywhere in a sibling's subtree. Other never rises.
- A block with no own items draws the hand mark (a label: only a person's nesting keeps it) or the diamond (an
  initiative).

### D3. Rows carry their depth

- Every `ProjectTreeRow` may carry `blockDepth?: number`, absent at 0. `flatlist.ts` `blockRows` sets it on a nested
  block's divider and on every row of that block's own items. Flat and By project rows never carry it.
- Row order under a divider: the child blocks' rows first (each subtree whole), then the block's own items.
- A row's block (`rowBlock(rows, index): string | null`, `agentblocks.ts`): a block divider's own key; for any other
  row, the nearest block divider above it with the same `blockDepth`, stopping at a row that ends the blocks (a folder,
  a divider with no block, a service, a terminal); null when there is none (a pinned or loose item).
- A block's run of rows: the rows after its divider while they sit deeper, or at its depth and are not a divider.
  It ends at a divider at its depth or above, a shallower row, or a row that ends the blocks.

### D4. Folds keep depth apart from where a row is drawn

- `foldMarks` returns `{ rows, shut, levels }`. `levels[i]` is the depth row `i` is drawn at: its own `blockDepth`,
  or for a row kept under a fold (asking, working, focused, unread), the folded divider's depth. Rows keep their own
  `blockDepth`, so a kept agent's drag still knows its real block.
- A folded divider's run is shut whole (child dividers too), save the kept items. A fold inside a folded run changes
  nothing more.
- Why `levels` and not rewriting `blockDepth`: rewriting would make a kept agent look like the parent's own, and a
  drop in place would refile it into the parent.

### D5. A block lives while it or a block inside it holds a live agent

- `export interface LiveAgent { sessionId?: string; effortId?: string }` and
  `liveBlockKeys(agents: readonly LiveAgent[], places): Set<string>`: `blockKeyOf` of each agent on the roster,
  asleep ones too. Per agent, not per item: a few extra keys only keep a link a little longer; a missing key would
  kill one.
- `dropEmptyBlocks(places, liveBlocks: ReadonlySet<string>, parents?: BlockParents)` now takes live block keys (it took
  session ids): a block keeps its places while it, or a block below it, is live. So a parent's closed sessions keep
  their places while a child lives, and an initiative child (no places) keeps its label parent alive.
  `agentgroupstore.ts` `dropEmptyBlocksAfterClose(live: readonly LiveAgent[])` and `closetab.ts` follow.
- `keepMade(made, places, parents?)` also keeps a made key that some entry names as its parent.

### D6. Pruning the links

- `pruneParents(parents, liveBlocks, efforts?: ReadonlySet<string>): BlockParents` (same object when nothing
  changes) drops:
  - a label child's entry when no live agent is in it or in a block below it (the label died: closed, moved away,
    under two items, its places cut by the cap);
  - an entry whose child or parent is an initiative `efforts` does not hold. `efforts` is the oids of the Brief's
    initiatives (archived ones are not in it), passed only when the Brief loaded with `sources.efforts` healthy;
    without it no initiative entry is pruned;
  - an entry that names itself, Other, Boards, or a key that is no work block.
- Where it runs: in the close path (with the live roster, no `efforts`), and in the rail through
  `syncBlockLinks(live: readonly LiveAgent[], efforts?: ReadonlySet<string>)` (`agentgroupstore.ts`), called by
  `agenttree.tsx` on every change of the places, the links, the live roster or the initiatives, once the roster the rail
  reads is ready (`devRosterReadyAtom`: seeded, and in a dev build the fixture fetch settled). It writes only when the
  map changes. The roster is `devRosterAtom` (the live roster, or a dev fixture standing in for it), as both the rail
  and `closetab.ts` read it, never the drawn rows (a project filter cuts those).
- Why the rail calls it: the store cannot import the roster module (`liveagents.ts` pulls the session models;
  `closetab.ts` loads it lazily for the same cycle), and the rail is always mounted.

### D7. One write for places, made list and links

- `agentgroupstore.ts` writes `session:groups`, `session:handblocks` and `session:blockparents` in one
  `SetMetaCommand`, each `null` when empty, the made list through `keepMade` with the links. Every write path (move,
  rename, merge, new block, model turn, close, link changes) goes through it.
- `blockParentsAtom`: the stored map, kept as the same object while its entries do not change (as `madeListAtom`).
- `moveBlockInto(key, parent)`: sets the entry. Refused (no write) when `parent` is the block itself or a block inside
  it, or either is not a work block. Opens nothing by itself; the rail opens the target (D10).
- `placeBlockAt(key, parent: string | null, before: string | null, shown)`: the drop of a dragged divider. Writes the
  entry (`parent ?? ""`) only when it differs from the stored one (a reorder among siblings marks nothing), and the
  block order with `moveBlock(order, key, before, shown)`: `before` null puts it last among its new siblings.
- Rename (`refileParents(parents, from, to, carry: true)`): the entry of `from` moves to `to` (kept when `to` has one),
  and every child of `from` points at `to`. Merge (`carry: false`): every child of `from` points at `into`, `from`'s
  entry goes, and `into` keeps its own, save when `into` sits inside `from`: then `into` takes `from`'s entry, so no
  cycle forms. `refileBlock` writes when either the places or the links changed (a parent with no own places renames).

### D8. The drop test for a dragged divider

- `blockDropTarget(rows, index)` keeps `{ inside, before }` and gains `parent?: string | null`: with `before` set, the
  level the gap belongs to (the parent block's key, null at the top level).
  - Above a divider: its level, `before` = that block.
  - Above a block's first own item that follows its child blocks: the end of that block's children
    (`parent` = the block, `before` null).
  - After the last block of the list (the end, or a services/terminals tail): the end of the top level.
  - Where several levels end at one gap, the outermost takes it (no pointer-x test): simple, and every level stays
    reachable through the gap above one of its dividers.
  - Among a block's own items: no divider place (`before` undefined), as today.
- `inside` follows D3: the block of the row above the gap (`rowBlock`), or the divider right above it. The gap above a
  block's first own item after its child blocks is the end of the last child.
- `canPlaceBlock(rows, dragged, drop): boolean`: true when `drop.parent` is null or the dragged block's parent or one of
  its ancestors (read from the rows). Any other gap is drawn but refuses: no line, the no-drop cursor
  (`useGapDrop(id, false, …)`). So a block never lands in itself, in a block inside it, or among another block's
  children.
- A dragged item reads its own block with `rowBlock` (it was `blockDropTarget(rows, i).inside`, which after a child
  block's rows named the child).

### D9. The menus

- A label block: Rename, Merge into…, Move into…. An initiative's block: Move into… only. No menu when it would be
  empty. Other and Boards: none, as today.
- `moveIntoTargets(rows, from)` (`railblocks.ts`): every work block's divider in the rows (shut ones included) but
  `from` and the blocks in its run, in drawn order, `{ key, label }`. The current parent is listed, as the board shows.
- Merge into… keeps its targets (every other work block); D7 makes a merge into a block inside it safe.

### D10. The look

- In By work each row is drawn `levels[i]` steps in: 17px a step (`LEVEL_PX`), with one 1px guide (`bg-edge-strong`,
  as `Guides`) per step, through the parent divider's chevron column. A nested agent row's own guides still sit in
  its own box, so they move in with it. A row at level 0 is drawn exactly as today.
- Markers for the scenario: a divider carries `data-block-depth`, a row's wrapper `data-block-level` when its level is
  above 0, a divider gap `data-block-gap-parent` (`""` at the top level) beside `data-block-gap`, and
  `data-block-gap-refused` on a gap that refuses.
- Move into… opens the target and every folded block above it (`collapsedBlocksAtom`), so the moved block stays in
  view: a block that vanished under a fold after a menu pick would read as lost.

### D11. Verifying it

- CDP scenario `sub-blocks` (`scripts/cdp/scenarios-sub-blocks.mjs`), on a fixture roster as `rail-blocks` does:
  Move into… twice to build thesis › evo-pov › evo-read (the board's view), the initiative's menu, a fold with an
  asking agent kept flat under it, a drag out to the top level and a refused gap, a reload. `rail-blocks` runs beside
  it in Final, since the flat blocks must work as before.
- CHANGELOG: one `Added` line, `<!-- big --> <!-- shot: none -->`; the scenario calls
  `h.whatsnewShot("sub-blocks", …)` on the nested view so Final leaves the picture in the run's tree, and the line
  takes it once it exists. Motion the run cannot watch goes to `docs/hand-checks.md`.
