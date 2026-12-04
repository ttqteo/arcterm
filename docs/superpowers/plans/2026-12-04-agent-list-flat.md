# Agent list Flat mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Spec:** `docs/superpowers/specs/2026-12-04-agent-list-flat-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-list-flat`
**Prototype:** .superpowers/design/agent-sidebar-numbers/project

**Goal:** Make the Agent sidebar a flat, hand-ordered list by default:
- the project tree becomes a Settings choice;
- the order comes from drag and drop;
- a board row gets a fold chevron;
- "N asleep" opens into one line per project.

**Architecture:** The new behaviour is pure functions over the rows `projectTree` already builds:
- `treeorder.ts` holds the item keys and the hand-set order.
- `flatlist.ts` turns projectTree's rows into the Flat list, or orders each folder in By project.
- `sidebarRows` wraps projectTree, and both the tree (`agenttree.tsx`) and the nav order (`activenav.ts`) call it, so the digits and j/k follow the same list.
- The UI changes are confined to `agenttree.tsx` (rows, board chevron, drop gaps) and Settings → Appearance.

**Tech Stack:** React 19, jotai (`atomWithStorage`), motion/react, vitest, CDP scenarios.

## Global Constraints

- Mode setting key `agent.tree.mode`, values `"flat"` (default) and `"project"`; the order key is `agent.tree.order`; folded boards are in `agent.tree.boardsFolded`. All three are local `atomWithStorage`, like `agent.row.fields`.
- Settings row: Appearance → Agent sidebar card, title **Agent list**, `Segmented` options **Flat** / **By project**, id `appearance.treemode`.
- Colours only from `@theme` tokens: the drop line is `bg-accent` 2px, the where label is `text-secondary`, and the board link underlines on hover.
- Motion from `element/motiontokens.ts` only:
  - rows move with `layout="position"`;
  - folds use the tree's existing fold variants (`springReveal` path);
  - a chevron rotates on `durMicro` with the Fluid ease;
  - the drop line shows and hides with no fade;
  - a mode or filter switch redraws at once.
- No row moves when an agent's state changes; only a drop, a pin, gathering into "N asleep" or a fold moves rows.
- `agentTreeWidth` and the row fields are untouched.

## Review Focus

- A drop while the project filter is on: hidden items keep their stored places, and the moved item lands right before the item it was dropped above (Task 1 `moveKey` test "keeps hidden keys in place").
- A sleeper that wakes returns to its old place, not the top (Task 1 `reconcileOrder` test "a known key keeps its place").
- A folded board whose bubble asks: the asking bubble stays a row under the folded board (Task 2 test "an asking bubble stays out of the fold").
- An agent in a board in Flat mode: no where label on the bubble rows, and the board row carries the project (Task 3 test "a cluster's rows carry no where").
- A pinned agent dropped among unpinned ones is refused, and so is a drop into another folder in By project (Task 1 `canDrop` tests).

---

### Task 1: Item keys, the hand-set order, and the view atoms

**Depends on:** none
**Files:** `frontend/app/view/agents/treeorder.ts`, `frontend/app/view/agents/treeorder.test.ts`, `frontend/app/view/agents/treeviewstore.ts`

**Interfaces:**
- Produces, in `treeorder.ts`:
  - `type TreeMode = "flat" | "project"`
  - `treeItemKey(row: ProjectTreeRow): string | undefined`. It returns a key only for a row that heads an item:
    - `agent:<id>` for a `parent` row at depth 0 that is not `asleep`;
    - `run:<runId>` for `lead` and `run`;
    - `board:<boardProject>/<boardId>`;
    - `split:<project>`;
    - `council:<id>`;
    - `queued:<entry id>`;
    - `starting:<id>`;
    - `parked:<parked.id>`.
  - `reconcileOrder(stored: readonly string[], seen: readonly string[]): string[]` puts the keys of `seen` that are not in `stored` first, in `seen`'s order, followed by `stored` as it is. It returns `stored` itself (the same array) when nothing is new, and caps the result at 500 entries by dropping from the end.
  - `applyOrder(keys: readonly string[], stored: readonly string[]): string[]` returns `keys` sorted by their index in `stored`. Keys missing from `stored` go first, in their input order.
  - `moveKey(stored: readonly string[], key: string, before: string | null, lastVisible: string | null): string[]` takes `key` out and puts it back right before `before`. When `before` is null it goes right after `lastVisible`, or at the end if that is null too.
  - `canDrop(drag: { pinned: boolean; project: string }, gap: { pinned: boolean; project: string }, mode: TreeMode): boolean` is false when pinned and unpinned are mixed. In `project` mode it is also false when the projects differ.
- Produces, in `treeviewstore.ts`:
  - `treeModeAtom` (`agent.tree.mode`, default `"flat"`, any other stored value reads as `"flat"`);
  - `treeOrderAtom` (`agent.tree.order`, `string[]`);
  - `foldedBoardsAtom` (`agent.tree.boardsFolded`, `string[]` of `<project>/<boardId>`).

- [ ] **Step 1: Write the failing tests** in `treeorder.test.ts`:
  - `treeItemKey`: one case per kind above. Also check that a `parent` with `depth: 1`, a `check`, a `worker`, an `asleep` row and a `parent` with `asleep: true` all give `undefined`.
  - `reconcileOrder(["agent:b"], ["agent:a", "agent:b"])` equals `["agent:a", "agent:b"]`.
  - "a known key keeps its place": `reconcileOrder(["agent:a", "agent:z", "agent:b"], ["agent:b", "agent:a"])` returns the same array (`toBe`).
  - Capping: 501 stored and 1 new gives length 500, with the new key first.
  - `applyOrder(["agent:a", "agent:new", "agent:b"], ["agent:b", "agent:a"])` equals `["agent:new", "agent:b", "agent:a"]`.
  - "keeps hidden keys in place": `moveKey(["a", "h", "b", "c"], "c", "b", "c")` equals `["a", "h", "c", "b"]`, and `moveKey(["a", "h", "b"], "a", null, "b")` equals `["h", "b", "a"]`.
  - `canDrop`: pinned onto unpinned is false; in `project` mode, project `x` onto `y` is false and onto `x` is true; in `flat` mode, `x` onto `y` is true.
- [ ] **Step 2: Run** `npx vitest run frontend/app/view/agents/treeorder.test.ts`. Expect it to FAIL because the module is missing.
- [ ] **Step 3: Implement `treeorder.ts` and `treeviewstore.ts`** as in Interfaces. The atoms follow `rowfieldsstore.ts`: `atomWithStorage` with `getOnInit: true`, and a read atom that narrows the mode.
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** `feat(tree): item keys and the hand-set order for the agent list`.

### Task 2: Board fold in the tree model

**Depends on:** none
**Files:** `frontend/app/view/agents/agentsidebarmodel.ts`, `frontend/app/view/agents/agentsidebarmodel.test.ts`

**Interfaces:**
- `projectTree` input gains `foldedBoards?: ReadonlySet<string>`, keyed `<boardProject>/<boardId>`.
- The `board` row gains:
  - `folded?: true`;
  - `hidden?: string[]`: the ids of the agents at the head of the bubble blocks the fold hides, for the row to add up their unread turns, running count and RAM.
- `nestBubbles(body, bubbles, folded?: ReadonlySet<string>)`: for a folded board it drops each bubble block whose head agent is not `asking`, and lists those heads in `hidden`. Blocks whose head is asking stay under the row. `bubbles` still counts every block.

- [ ] **Step 1: Write the failing tests** in `agentsidebarmodel.test.ts`, under `describe("nestBubbles fold")`:
  - Folded, with two idle bubbles: the board row has `folded: true` and `hidden` holds both ids, no bubble rows follow, and `bubbles` is 2.
  - "an asking bubble stays out of the fold": one asking and one idle bubble. The asking block follows the row and `hidden` is only the idle id.
  - Not folded: the output is the same as today's.
  - `projectTree` passes `foldedBoards` through: one board folded inside a folder.
- [ ] **Step 2: Run** `npx vitest run frontend/app/view/agents/agentsidebarmodel.test.ts -t "nestBubbles fold"`. Expect FAIL.
- [ ] **Step 3: Implement** the `folded` parameter in `nestBubbles` and thread `input.foldedBoards` through `fold()` in `projectTree`.
- [ ] **Step 4: Run** the same command. Expect PASS. Then run the whole file, which should PASS with no change to the older cases.
- [ ] **Step 5: Commit** `feat(tree): a board row folds its bubbles, an asking one stays out`.

### Task 3: The Flat list and the per-folder order

**Depends on:** Task 1 (uses `treeItemKey`, `applyOrder`), Task 2
**Files:** `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/flatlist.test.ts`, `frontend/app/view/agents/agentsidebarmodel.ts`, `frontend/app/view/agents/agenttreemodel.ts`

**Interfaces:**
- `agenttreemodel.ts`: the `parent` and `lead` rows gain `where?: RowWhere`, where `type RowWhere = { project: string; board?: { project: string; boardId: string; name: string } }`.
- `agentsidebarmodel.ts` changes:
  - export `type ProjectTreeInput = Parameters<typeof projectTree>[0]`;
  - the input gains `allOpen?: true`, under which every folder is open and every folder's asleep group is open;
  - the `asleep` row gains `label?: string` (a per-project line's project) and `nest?: 1`.
- `flatlist.ts` exports:
  - `FLAT_ASLEEP = "*"`;
  - `flatAsleepKey(project: string): string` returns `"*:" + project`;
  - `flatTree(rows: ProjectTreeRow[], view: { order: readonly string[]; asleepOpen: ReadonlySet<string>; focusId?: string | null; pinnedAgents: ReadonlySet<string>; filtered: boolean }): ProjectTreeRow[]`, which takes `projectTree(allOpen)` output and works like this. Under a project filter, projectTree gives one folder's rows with no `group` row, and `allOpen` must open that folder's asleep group too.
    - It cuts the rows into items at each `treeItemKey`. Rows with no key (nested agents, checks, workers, stages, done, queued, a board's bubble blocks) belong to the item before them.
    - It drops the `group` rows.
    - It puts the pinned agent items first, then the others through `applyOrder`.
    - It sets `where` on each item's head `parent` / `lead` row: the project, plus the board when the agent is a bubble whose board is not its item's head. Rows inside a board or run item get no `where`. When `filtered` is true, `where` drops the project: it is left out, or holds only the board.
    - It gathers every folder's sleepers (rows after an `asleep` row with `asleep: true`, and the `parent` rows after a `group` row that has `sleepers`) into one row `{ kind: "asleep", project: FLAT_ASLEEP, count, ids, open }`. When that row is open, one `{ kind: "asleep", project: flatAsleepKey(p), label: p, nest: 1, ... }` row follows per project, in folder order, each followed by its sleepers when open.
    - Folded, the sleeper `focusId` stands right above the `*` row.
    - Last come one `divider` and then every folder's `service` and `terminal` rows. A terminal's `place` becomes `<project>` or `<project> › <place>`.
  - `orderFolders(rows: ProjectTreeRow[], order: readonly string[], pinnedAgents: ReadonlySet<string>): ProjectTreeRow[]` keeps the By project layout, but reorders the items between each `group` row and that folder's first non-item row (`asleep`, `divider`, `service`, `terminal`) through `applyOrder`, with pinned agents and pinned councils first.
  - `sidebarRows(input: ProjectTreeInput, view: { mode: TreeMode; order: readonly string[]; asleepOpen: readonly string[] }): ProjectTreeRow[]`. In `flat` mode it is `flatTree(projectTree({ ...input, allOpen: true }), …)`, with `filtered` set to `input.filter !== ALL_PROJECTS`. In `project` mode it is `orderFolders(projectTree(input), …)`.

- [ ] **Step 1: Write the failing tests** in `flatlist.test.ts`. Build the fixture rows with the helpers `agentsidebarmodel.test.ts` already uses, and match the canvas: projects arcterm, thesis (a board `vong-ngoai-roadmap` with two bubbles), portfolio-journal and No folder. The tests:
  - "flat drops folders": the output has no `group` rows.
  - "order is the hand-set one": `order = ["agent:gold", "board:thesis/vnr"]` puts the gold agent's item before the board item, and the board's bubble rows follow the board row.
  - "a cluster's rows carry no where": bubble rows have no `where`, and the gold agent has `where: { project: "portfolio-journal" }`.
  - "a lone bubble names its board": an agent that is a bubble of a board the tree does not list gets `where.board`.
  - "asleep is one row": sleepers in two folders give one `*` row whose `count` is the sum. Opened (`asleepOpen` has `"*"`), it is followed by one `label` row per project. With `"*:arcterm"` open as well, arcterm's sleepers follow its line.
  - "the focused sleeper stays in sight": folded, with `focusId` a sleeper, that row comes right before the `*` row.
  - "terminals trail": a `divider`, then the services and terminals; a terminal's `place` starts with its project.
  - "pinned first": a pinned agent comes before every ordered item.
  - "a filter drops the project": with projectTree's filtered output for thesis, `filtered: true` and `order` reversed, the items come in the reversed order, and a lone agent's row has no `where`.
  - `orderFolders`: within one folder `order` swaps two agents, while the `asleep` row and the terminals keep their places.
  - `sidebarRows` in `project` mode with an empty order gives the same rows as `projectTree`.
- [ ] **Step 2: Run** `npx vitest run frontend/app/view/agents/flatlist.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** `allOpen` and the new fields in `agentsidebarmodel.ts` / `agenttreemodel.ts`, then `flatlist.ts`.
- [ ] **Step 4: Run** `npx vitest run frontend/app/view/agents/flatlist.test.ts frontend/app/view/agents/agentsidebarmodel.test.ts`. Expect PASS.
- [ ] **Step 5: Commit** `feat(tree): the flat agent list and each folder's hand-set order`.

### Task 4: The Agent list setting

**Depends on:** Task 1 (uses `treeModeAtom`)
**Files:** `frontend/app/view/agents/settingspages/appearance.tsx`, `frontend/app/view/agents/settingsmodel.ts`, `frontend/app/view/agents/settingssurface.tsx`, `frontend/app/view/agents/settingsmodel.test.ts`

**Interfaces:**
- Consumes `treeModeAtom`.
- Produces a settings row with id `appearance.treemode` and key `agent.tree.mode`, scope `local`. It is the first row of the `agentrows` card.

- [ ] **Step 1: Write the failing test** in `settingsmodel.test.ts`: the `agentrows` card's first row has id `appearance.treemode` and title `Agent list`, and searching the index for "flat" finds it.
- [ ] **Step 2: Run** `npx vitest run frontend/app/view/agents/settingsmodel.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement the setting:**
  - Add the row def to `settingsmodel.ts`, with the desc "Flat lists every agent in the order you drag them to; By project groups them in a folder per project."
  - Draw it in `appearance.tsx` as a `Segmented` of `[{value:"flat",label:"Flat"},{value:"project",label:"By project"}]`.
  - Add its `changed` / `revert` (default `"flat"`) in `settingssurface.tsx`.
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** `feat(settings): Agent list — Flat or By project`.

### Task 5: Draw the Flat list, the where label, the board chevron and the asleep lines

**Depends on:** Task 3 (uses `sidebarRows` and the row fields it adds), Task 4 (the tree reads the mode the setting writes)
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/activenav.ts`, `frontend/app/view/agents/foldmotion.ts`, `frontend/app/view/agents/runoriginasleep.ts`

**Interfaces:**
- Consumes `sidebarRows`, `treeModeAtom`, `treeOrderAtom`, `foldedBoardsAtom`, `reconcileOrder`, `treeItemKey`, `FLAT_ASLEEP` and `flatAsleepKey`.
- Produces these DOM hooks, which the Task 7 scenario reads:
  - `data-tree-mode="flat|project"` on `[data-agent-active-rows]`;
  - `data-tree-where={agentId}` on the where label;
  - `data-tree-where-board` on its board link;
  - `data-tree-board-fold={boardProject/boardId}` on the chevron button, with `aria-expanded`;
  - `data-tree-board-rollup` on the folded roll-up;
  - `data-asleep-group={project}` (already there) on every asleep row, `*` and `*:<p>` included.

- [ ] **Step 1: Switch the tree to `sidebarRows`.** In `agenttree.tsx` and `activenav.ts`, replace each `projectTree({...})` with `sidebarRows({...}, { mode, order, asleepOpen })`, passing `foldedBoards` from `foldedBoardsAtom`. In `agenttree.tsx`, a `useEffect` writes `reconcileOrder(order, keys)` into `treeOrderAtom` when the result is not the same array. `keys` are the `treeItemKey`s of the drawn rows.
- [ ] **Step 2: Draw the where label.** In `ParentRow` (and on lead rows), when `where` is set, line 2 starts with `<project>` in `text-secondary`. When `where.board` is set, ` › ` follows, then a `<button data-tree-where-board>` with the board's name that calls `openBoard` (stopPropagation, hover underline), and then the model and branch as today. The label truncates from the end.
- [ ] **Step 3: Add the board row's chevron.** `BoardRow` gets a 16px chevron `<button>` before the pen icon. It has `aria-label` "Fold <name>" or "Show <name>" and toggles the board's key in `foldedBoardsAtom`. It rotates 90° on `durMicro` / Fluid. When folded, `data-tree-board-rollup` shows:
  - the running count, as a working dot, from the roster states of `hidden`;
  - the summed unread count (`unreadTotal(unreadAgentsAtom, hidden)`);
  - the summed RAM (`agentRamAtom` of each hidden agent's block, through `ramReading`).

  In Flat mode the row also shows its project as `text-muted` 10.5px at the right.
- [ ] **Step 4: Draw the asleep lines.** `AsleepGroupRow` takes `label` and `nest`. A `label` row shows the project name and its count and is indented one level. The `*` row reads "N asleep". The toggles write `openAsleepAtom` with the row's `project` key, as today. `foldmotion.ts` and `runoriginasleep.ts` treat `*` / `*:<p>` keys like a folder's.
- [ ] **Step 5: Check.** Run `npx vitest run frontend/app/view/agents/` and expect PASS, then `task check:ts` and expect no errors.
- [ ] **Step 6: Commit** `feat(tree): draw the flat agent list, board fold and asleep lines`.

### Task 6: Drag to reorder

**Depends on:** Task 5
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/agentdragstore.ts`, `frontend/app/view/agents/griddrop.ts`, `frontend/app/view/agents/treeorder.ts`, `frontend/app/view/agents/treeorder.test.ts`

**Interfaces:**
- `griddrop.ts` exports `TREE_ITEM_MIME = "application/x-arc-tree-item"`. Its payload is JSON `{ key: string; pinned: boolean; project: string }`.
- `treeorder.ts` adds `dropTarget(rows: ProjectTreeRow[], index: number): { before: string | null; pinned: boolean; project: string } | null`. This is the gap above row `index`: `before` is the key of the next item head, and the result is `null` when the gap is inside an item.
- DOM: `data-tree-gap={before ?? "end"}` on each gap's drop zone, with `data-tree-gap-on` while it is the target.

- [ ] **Step 1: Write the failing tests** in `treeorder.test.ts`:
  - `dropTarget`: a gap between two agent items gives the next key; a gap between a board row and its first bubble is `null`; the gap after the last item gives `before: null`.
- [ ] **Step 2: Run** `npx vitest run frontend/app/view/agents/treeorder.test.ts -t dropTarget`. Expect FAIL.
- [ ] **Step 3: Implement `dropTarget`.** Then, in `agenttree.tsx`:
  - Agent, lead and board rows set `TREE_ITEM_MIME` on dragstart, next to the existing `AGENT_DRAG_MIME` (board rows become drag sources for this MIME only).
  - Each row's top edge gets a 6px drop zone wherever `dropTarget` is non-null. It shows a 2px `bg-accent` line while `canDrop` holds, with no fade.
  - On drop it writes `moveKey(order, key, before, lastVisibleKey)` into `treeOrderAtom`.
  - Dropping on a board row or a grid cell keeps today's handling.
  - The source row keeps the existing 50% dim.
- [ ] **Step 4: Run** the step 2 command and expect PASS, then `task check:ts` and expect no errors.
- [ ] **Step 5: Commit** `feat(tree): drag an agent, run or board to reorder the list`.

### Task 7: Scenario and changelog

**Depends on:** Task 5 (reads the `data-tree-*` hooks and atoms it wires), Task 6 (drags onto the `data-tree-gap` zones it adds)
**Files:** `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `public/whatsnew/1.16.0-agent-list-flat.webp`

**Interfaces:**
- Consumes the DOM hooks from Tasks 5 and 6, and the atoms from Task 1 (set through `AC.agentPage` + `mod("app/view/agents/treeviewstore.ts")`, as `sidebar-agent-ram` sets `rowFieldsAtom`).

- [ ] **Step 1: Add the scenario.** Add `agent-list-flat` to `SCENARIOS`, modelled on `sidebar-agent-ram`:
  - It saves and restores `agent.tree.mode`, `agent.tree.order` and `agent.tree.boardsFolded`.
  - It seeds the canvas's agents and a board with two bubbles.

  Each step takes a shot, and the step names say which canvas board they show:
  1. `Tree`: Flat mode has no folder rows; the gold agent has `data-tree-where` "portfolio-journal"; the bubbles carry no where.
  2. `ByProject`: setting the mode to `project` brings folder rows back; the board row has an open chevron.
  3. `BoardFolded` and `Motion-BoardFold`: clicking `data-tree-board-fold` hides the bubbles and sets `aria-expanded="false"`; `data-tree-board-rollup` shows the badge sum. Clicking again brings the bubbles back.
  4. `Motion-Asleep`: with sleepers in two projects, clicking `[data-asleep-group="*"]` shows one `*:<p>` line per project.
  5. `Motion-Drag`: a synthetic drag of the gold agent onto the first gap puts its row first and writes `agent:gold` first in `agent.tree.order`.
  6. `Motion-Still`: switching the mode leaves no row with a running animation (`document.getAnimations()` on `[data-agent-active-rows]` is empty within 50 ms).

  It calls `await h.whatsnewShot("agent-list-flat", { selector: "[data-agent-active-rows]" })` at step 1.
- [ ] **Step 2: Run** `node scripts/cdp/final-verify.mjs agent-list-flat`. Expect exit 0 and every step pass.
- [ ] **Step 3: Add the changelog line.** Under `Added` in the top section of `CHANGELOG.md`: "The Agent sidebar is a flat list you order by dragging; Settings → Appearance → Agent list brings the folders back. A board's row now folds its agents. <!-- big --> <!-- shot: <file the shot printed> -->". Run `npx vitest run frontend/app/cockpit/whatsnew.test.ts` and expect PASS.
- [ ] **Step 4: Commit** `feat(tree): agent-list-flat scenario and changelog`.
