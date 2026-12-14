# Sub-blocks in the Agent list

**Spec:** `docs/superpowers/specs/2026-12-14-sub-blocks-design.md` (read "The builder's decisions", D1–D11: they hold every name, signature and rule the tasks share)
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sub-blocks rail-blocks`
**Prototype:** D:/work/arcterm/.superpowers/design/sub-blocks/project/Sidebar.dc.html

### Task 1: The block tree model
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentblocks.ts`, `frontend/app/view/agents/agentblocks.test.ts`, `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/flatlist.test.ts`, `frontend/app/view/agents/agentsidebarmodel.ts`, `frontend/app/view/agents/agentgroupstore.ts`, `frontend/app/view/agents/agentgroupstore.test.ts`, `frontend/app/view/agents/closetab.ts`

Goal: the pure model of nested blocks (spec D1, D2, D3, D5, D6, D8, and the pure half of D7), and the two callers whose
signature it changes.

Acceptance:
- `agentblocks.ts` exports `BlockParents`, `LiveAgent`, `CutOptions.parents`, `AgentBlock.depth` / `children`,
  `walkBlocks`, `liveBlockKeys`, `pruneParents`, `refileParents`, `isInsideBlock(parents, key, ancestor)` (cycle-safe:
  whether `key` is `ancestor` or sits inside it), `rowBlock`, `canPlaceBlock`, and `blockDropTarget` with `parent`, as
  D2–D8 define them. `dropEmptyBlocks` takes live block keys and `parents`; `keepMade` takes `parents`.
- `flatlist.ts`: `BlocksView.parents`; `blockRows` draws each block's divider, then its child blocks' rows, then its
  own items, setting `blockDepth` above 0 only. Every `ProjectTreeRow` (`agentsidebarmodel.ts`) may carry
  `blockDepth?: number`. With no `parents`, By work's rows come out exactly as before.
- `agentgroupstore.ts` `dropEmptyBlocksAfterClose(live: readonly LiveAgent[])` computes `liveBlockKeys` and calls the
  new `dropEmptyBlocks` with no links yet (Task 3 adds the meta key and passes them); `closetab.ts` hands it
  `{ sessionId: laterKey(transcriptPath), effortId }` of every roster agent but the closed tabs. Nothing else in the
  store changes here.
- Tests, each named for what it proves, in `agentblocks.test.ts`: the board's tree (thesis › evo-pov › evo-read:
  depths 0/1/2, counts 4/3/1, children before own items in `walkBlocks`); a one-item block with an entry stands at
  depth 1 and with `""` at the top; a one-item block with no entry falls into Other; a block with no own items stands
  through a standing child, with the hand mark (label) or diamond (initiative); a cycle, a self entry and an entry
  naming Other land at the top; the asking lift inside one parent and among the top level, by a subtree's wait;
  `moveChoices` lists nested blocks; `dropEmptyBlocks` keeps a parent's places while a child is live, and an
  initiative child keeps its label parent; `keepMade` keeps a made parent; every `pruneParents` rule of D6, and the
  same object back when nothing changes; `refileParents` rename, merge, and a merge into a block inside the merged
  one with no cycle; `liveBlockKeys`; `blockDropTarget` for each gap of D8 (above a child divider, the end of a
  block's children, the outermost level where two end, among own items, the list's end) and `inside` after a child's
  rows; `rowBlock` for a parent's own item after its children; `canPlaceBlock` for the own level, an ancestor's level,
  the top, a gap inside the dragged block and among another block's children. In `flatlist.test.ts`: the nested row
  order and `blockDepth`, and unchanged rows with no links. The existing tests of the three files keep passing
  (`dropEmptyBlocks` and `dropEmptyBlocksAfterClose` callers updated to the new input).
- Run: `npx vitest run frontend/app/view/agents/agentblocks.test.ts frontend/app/view/agents/flatlist.test.ts frontend/app/view/agents/agentgroupstore.test.ts`.

### Task 2: Folds, unread and menu targets over nested rows
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/railblocks.ts`, `frontend/app/view/agents/railblocks.test.ts`

Goal: the row scans of `railblocks.ts` read nested rows (spec D3, D4, D9). They read `blockDepth` from their own row
types (`FoldRow`, `DividerRow`), absent = 0, so this task needs nothing from Task 1.

Acceptance:
- `foldMarks` returns `{ rows, shut, levels }` (D4). A folded divider shuts its whole run (D3), child dividers
  included, keeping the items of agents asking, working, open or unread; their `levels` entry is the folded divider's
  depth, while their `blockDepth` is left as it was. A fold of a child block alone ends at its parent's own items.
  Other's sleeper fold and the Boards dividers behave as today.
- `foldedUnread` counts a shut row toward the outermost folded divider whose run holds it. `foldBlocks` keeps its
  signature and drops the shut rows, nested ones too.
- `handBlockAgents` reads each agent row's block by its depth (D3), so a parent's own agents after a hand-made child
  block are judged by the parent's mark.
- `moveIntoTargets(rows, from)` per D9.
- Tests in `railblocks.test.ts`: folding a parent shuts child dividers and their rows; an asking agent two levels down
  stays drawn with `levels` = the parent's depth; folding only the child leaves the parent's own items drawn; nested
  folds; `foldedUnread` sums a child block's shut unread into the folded parent; `handBlockAgents` after a child block;
  `moveIntoTargets` leaves out the block and the blocks inside it and keeps the current parent; flat rows (no
  `blockDepth`) give the same results as before (existing tests pass).
- Run: `npx vitest run frontend/app/view/agents/railblocks.test.ts`.

### Task 3: Storing the links
**Depends on:** Task 1 (uses `pruneParents`, `refileParents`, `isInsideBlock`, `liveBlockKeys`, the new `keepMade`)
**Model:** sonnet
**Files:** `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/agentgroupstore.ts`, `frontend/app/view/agents/agentgroupstore.test.ts`

Goal: `session:blockparents` on the workspace, written with the places and the made list in one call, and the store
calls the rail uses (spec D1, D6, D7).

Acceptance:
- `SessionBlockParents map[string]string` with json `session:blockparents,omitempty` (workspace) in `wtypemeta.go`;
  `task generate` regenerates `metaconsts.go` and `gotypes.d.ts` (never edited by hand).
- `agentgroupstore.ts` exports `blockParentsAtom`, `moveBlockInto(key, parent)`, `placeBlockAt(key, parent, before,
  shown)` and `syncBlockLinks(live, efforts?)` per D6–D7; every write goes through one function that writes
  `session:groups`, `session:handblocks` and `session:blockparents` together; `renameBlockLabels` and
  `mergeBlockLabels` carry the links (and write when only the links changed); `dropEmptyBlocksAfterClose` also prunes
  the links. All of them never reject, as the store's calls do today.
- Tests in `agentgroupstore.test.ts`: `moveBlockInto` writes the entry and refuses a block into itself or into a
  block inside it; `placeBlockAt` writes `""` when a block leaves its parent for the top level, writes nothing for a
  reorder among siblings, and moves the block order; rename moves the entry and repoints children; merge moves the
  children into the target; `syncBlockLinks` drops a dead label's entry, keeps an initiative's entry with no live
  agent, drops an initiative the given `efforts` lacks, and writes nothing when nothing changes;
  `dropEmptyBlocksAfterClose` keeps a parent's places while a child lives and prunes a dead child's entry; one
  `SetMetaCommand` per write carries all three keys.
- Run: `npx vitest run frontend/app/view/agents/agentgroupstore.test.ts` and `go build ./pkg/waveobj/`.

### Task 4: The rail draws and drives nested blocks
**Depends on:** Task 2 (uses `foldMarks` levels, `foldedUnread`, `handBlockAgents`, `moveIntoTargets`), Task 3 (uses `blockParentsAtom`, `moveBlockInto`, `placeBlockAt`, `syncBlockLinks`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/activenav.ts`, `scripts/cdp/scenarios-sub-blocks.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: By work draws, folds, drags and menus nested blocks (spec D8, D9, D10), the nav keys follow them, and the CDP
scenario `sub-blocks` shows it (D11).

Acceptance:
- `agenttree.tsx` and `activenav.ts` pass `parents: blockParentsAtom` into the cut options, so j/k and the digits step
  through the nested order. Each row is drawn `levels[i]` steps in with its guides (D10); level 0 rows are unchanged.
  A dragged divider gets gaps from `blockDropTarget` with `canPlaceBlock` (refused gaps drawn but refusing) and drops
  through `placeBlockAt`; a dragged item reads its block with `rowBlock`. A label divider's menu holds Rename, Merge
  into…, Move into… (submenu from `moveIntoTargets`, a pick calls `moveBlockInto` and opens the target and its folded
  ancestors); an initiative's divider holds Move into… only. An effect calls `syncBlockLinks` per D6. The markers of
  D10 are on the dividers, rows and gaps.
- `scripts/cdp/scenarios-sub-blocks.mjs`, registered in `scripts/cdp/scenarios.mjs`, on a fixture roster as
  `scenarios-rail-blocks.mjs` builds one (project `arc-verify-subblocks`, By work): thesis with one own agent and made
  by hand, evo-pov with two model-placed agents, evo-read with one hand-placed agent and made by hand, SIEM with one
  agent made by hand, an initiative with two agents, the block order seeded so the top level reads thesis, evo-pov,
  evo-read, SIEM, the initiative; every agent idle and none of thesis's, evo-pov's or evo-read's open, so no asking
  lift or kept row moves a block except where a step says. Teardown puts back
  `session:groups`, `session:handblocks`, `session:blockparents`, the local storage keys it touched and the roster.
  Steps, each a screenshot and a check:
  1. `move-into-menu`: right-clicking evo-read's divider shows Rename, Merge into…, Move into…; Move into… lists
     thesis, evo-pov, SIEM and the initiative, not evo-read.
  2. `move-into`: picking evo-pov draws evo-read's divider (`data-block-depth` 1) right under evo-pov's, its agent
     at level 1, before evo-pov's own agents; evo-pov counts 3; the workspace's `session:blockparents` holds
     evo-read → evo-pov.
  3. `nested` (the Prototype's board): Move evo-pov into thesis gives thesis (0, count 4), evo-pov (1, 3), evo-read
     (2, 1), evo-read's agent (2), evo-pov's agents (1), thesis's own agent (0), then the other blocks; evo-pov's Move
     into… lists neither evo-pov nor evo-read; `h.whatsnewShot("sub-blocks", { selector: "[data-agent-tree]" })`.
  4. `initiative-menu`: the initiative's divider menu holds Move into… only.
  5. `fold`: with evo-read's agent asking, folding thesis shuts the evo-pov and evo-read dividers and the idle
     agents, and draws evo-read's agent right under thesis's divider at level 0; thesis still counts 4. The step puts
     the agent back to idle and opens thesis when it ends.
  6. `drag-out`: thesis opened, dragging evo-read's divider to the top-level gap before SIEM puts it at depth 0 before
     SIEM, still drawn with its one agent; `session:blockparents` holds evo-read → `""`; evo-pov counts 2.
  7. `refused`: dragging thesis's divider shows the gap above evo-pov's divider with `data-block-gap-refused`, and a
     drop there changes nothing.
  8. `reload`: after a reload the rail is as step 7 left it.
  9. `parent-no-own`: with thesis's own agent taken off the roster, thesis stays drawn with the hand mark, evo-pov
     inside it, count 2.
- `CHANGELOG.md`: one `Added` line under `## Unreleased` for the person (Move into… keeps a block as its own block
  inside another, folding with it; dragging its divider out puts it back), ending `<!-- big --> <!-- shot: none -->`.
- `docs/hand-checks.md`: a `- [ ] (arcterm) …` line under today's heading for each motion the run cannot watch (a
  parent folding with its child blocks, the reflow after Move into… and after a drag out).
- Run: `task check:ts`; `npx eslint` and `npx prettier --check` on the TS paths touched. No CDP in the run (Final
  runs `sub-blocks` and `rail-blocks`).
