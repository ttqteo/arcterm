# Rail block menu: New block from an agent row, grouping mode in the app bar

**Spec:** `docs/superpowers/specs/2026-12-08-rail-block-menu-design.md` (its last section, "Chốt khi lập plan", holds the lead's calls: English UI copy, the `session:handblocks` list, where a new block lands in the order, what the submenu lists, the icon and the width)
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-mode rail-blocks agent-list-flat`
**Prototype:** .superpowers/design/rail-block-menu/project/Menu.dc.html

The board still draws "Flat"; the spec wins there ("No grouping" in the menu and in Settings, no text on the button).

### Task 1: Hand-made blocks in the block model and its store
**Depends on:** none
**Files:** `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/agentblocks.ts`, `frontend/app/view/agents/agentblocks.test.ts`, `frontend/app/view/agents/agentgroupstore.ts`, `frontend/app/view/agents/agentgroupstore.test.ts`, `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/flatlist.test.ts`, `frontend/app/view/agents/activenav.ts`, `frontend/app/view/agents/agenttree.tsx`

Goal: a block made by hand ("New block…") is recorded and exempt from the two-item rule; nothing else is.

- Workspace meta `session:handblocks` (`[]string`, block keys) in `wtypemeta.go` beside `SessionGroups`, then `task generate` (never hand-edit `metaconsts.go` / `gotypes.d.ts`).
- `agentblocks.ts` (pure):
  - `CutOptions.made?: ReadonlySet<string>`: in `cutBlocks` a key in `made` keeps its block with one item; every other rule stays (an all-pinned block still gets no divider).
  - `keepMade(made: readonly string[], places: BlockPlaces): string[]`: the keys some place still points at.
  - `renameInMade(made: readonly string[], from: string, to: string): string[]`: a rename carries the mark; a merge does not.
  - `moveChoices(items: readonly BlockItem[], opts: CutOptions, itemKey: string): { key: string; label: string; current: boolean }[]`: the blocks `cutBlocks` cuts with no item hidden as pinned, in drawn order, Other last when it exists; `current` marks the one holding `itemKey`.
- `agentgroupstore.ts`: `madeBlocksAtom` (reads `session:handblocks`); `writePlaces` writes places and `keepMade` of the list in one `SetMetaCommand` (null when empty), so every write (move, rename, merge, model turn, prune) drops a key with no place left; rename runs `renameInMade`. New `moveToNewBlock(sessionId: string, name: string, at: { from: string; shown: readonly string[] }): Promise<void>`: trims, refuses empty, key `label:<name>`, hand place, adds the key to the list, and sets the block order with `moveBlock(order, newKey, at.from === OTHER_BLOCK ? null : at.from, at.shown)` so the new block sits right before the block the agent left (at the end when it left Other). `from` (the block the agent is drawn in) and `shown` (the drawn block keys, top to bottom) come from the caller, which holds the rail's items: this module must not import activenav.ts (activenav imports it). Never rejects; errors are logged like the module's others.
- `flatlist.ts` `BlocksView` gains `made`; `activenav.ts` and `agenttree.tsx` (the `blocks` memo only) pass `madeBlocksAtom`'s set, so the digits and j/k follow the drawn list.

Acceptance (focused tests): `npx vitest run frontend/app/view/agents/agentblocks.test.ts frontend/app/view/agents/agentgroupstore.test.ts frontend/app/view/agents/flatlist.test.ts` covering: a made key with one item is its own block, an unmade one falls into Other; an all-pinned made block draws no divider but is in `moveChoices`; `keepMade` drops a key whose last place moved away and after `prunePlaces`; rename keeps the mark under the new key, merge drops it; `moveChoices` order and `current`; `flatTree` with `made` draws the one-row block. `go build ./pkg/waveobj/...`. The rendered one-row block is shown by the rail-blocks step Task 3 adds.

### Task 2: Split button in the app bar and the "No grouping" name
**Depends on:** none
**Files:** `frontend/app/view/agents/treemodes.ts`, `frontend/app/view/agents/treemodes.test.ts`, `frontend/app/view/agents/railmodebutton.tsx`, `frontend/app/view/agents/projectswitcher.tsx`, `frontend/app/cockpit/app-bar.tsx`, `frontend/app/view/agents/settingspages/appearance.tsx`, `frontend/app/view/agents/settingsmodel.ts`, `frontend/app/view/agents/settingsmodel.test.ts`, `scripts/cdp/scenarios-rail-mode.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-rail-blocks.mjs`, `CHANGELOG.md`

Goal: spec §1, §2, §4 and "Chỉ nửa phải ẩn khi rời surface Agent".

- `treemodes.ts` (pure, the one source of the names): `TREE_MODES` (`work` "By work", `flat` "No grouping", `project` "By project", in that order) and `treeModeButtonCopy(mode): { text: string | null; title: string; grouped: boolean }` (`flat`: no text, title `Agent list: no grouping`, bare icon; the others: their label, `Agent list: By work` / `Agent list: By project`). Settings' `TREE_MODE_OPTS` and the button read it. The stored value stays `"flat"`.
- `railmodebutton.tsx`: the right half. Panel icon (14 px SVG, frame with a left column; two short group strokes in the column when `grouped`), the mode text when there is one, a chevron; `PopoverReveal` menu of the three modes with a check on the current one (`role="menuitemradio"`, `aria-checked`); a pick sets `treeModeAtom` and closes. Width fits its content. Data hooks: `data-rail-mode-button`, `data-rail-mode-option="<id>"`. Tokens only, no raw colors (DESIGN.md).
- `ProjectSwitcher` `variant="bar"` gains an optional `joined` prop: the left half of the split (one side rounded, the divider rule) when true, today's standalone button otherwise; the left half's behaviour is unchanged. `app-bar.tsx` renders the right half only while `model.surfaceAtom` is `agent`; on other surfaces the switcher stands alone.
- Settings → Agent list: "No grouping" replaces "Flat" in the segmented control and in the row's description; update `settingsmodel.test.ts`: the search test looks for "no grouping" (not "flat"), and the order test reads By work < No grouping < By project. Fix `settingsMode("Flat")` in the `agent-list-flat` scenario (`scripts/cdp/scenarios.mjs`) and `rail-blocks` step 1 (`scripts/cdp/scenarios-rail-blocks.mjs` ~454–459: expected labels `["By work", "No grouping", "By project"]` and its step text), and grep for any other user-visible "Flat" naming this mode.
- CHANGELOG: one plain line (not big) under Unreleased for the button, and the existing Unreleased grouping line says "No grouping" for "Flat".
- New scenario `rail-mode` (`scenarios-rail-mode.mjs`, registered in `scenarios.mjs` like `railBlocksScenarios`): (1) on Agent the split shows both halves, the right one reads "By work" with the grouped icon, title `Agent list: By work`; (2) open the right half: three options, By work checked, screenshot of the open menu; (3) pick No grouping: the button has no text and the bare icon, the rail has no block divider, `agent.tree.mode` is `"flat"`, Settings → Agent list shows "No grouping" selected; (4) the button is still there and picking By work brings the dividers back; (5) on another surface (Code) the right half is gone and the project switcher stands alone with both corners rounded. `scripts/cdp/verify.mjs` pins every scenario to By project and reloads, so arrange sets `agent.tree.mode` to `"work"` and reloads (as `rail-blocks` and `rail-pinned` do), recording the value it found; teardown puts it back and reloads.

Acceptance: `npx vitest run frontend/app/view/agents/treemodes.test.ts frontend/app/view/agents/settingsmodel.test.ts`; scenario `rail-mode` steps 1–5, `agent-list-flat` and `rail-blocks` step 1 pass.

### Task 3: "Move to block" and "New block…" on the agent row
**Depends on:** Task 1, Task 2
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/railblocks.ts`, `frontend/app/view/agents/railblocks.test.ts`, `scripts/cdp/scenarios-rail-blocks.mjs`, `CHANGELOG.md`

Goal: spec §3, "Chuyển sang khối → chỉ hiện ở By work", and the plan-time calls on the submenu and the name box.

- `agentRowMenuItems` gains a "Move to block" item with a submenu only when `treeModeAtom` is `work` (read at open time): `moveChoices` over `blockItems(activeNavRows(model), pinned agents)` with the store's places, made list, order and effort titles, as radio items (the current block checked and disabled), a separator, then "New block…". Picking a block calls `moveToBlock(sessionId, key)`. An agent with no session id (`laterKey` null) shows the item disabled with the reason as its title.
- "New block…" sets `renamingRowAtom` to `newBlockId(agent.id)` (`railblocks.ts`, `newblock:<id>`, apart from every tab id and `blockRenameId`); the tree draws a divider-styled row with the name box right above that agent's row. `BlockRenameBox` becomes one shared name box (initial text, placeholder, commit callback); placeholder "Name the new block"; Enter or blur with text calls `moveToNewBlock(sessionId, name, { from, shown })`, where the menu callback takes `from` (the `current` choice's key) and `shown` (the choices' keys in drawn order) from the `moveChoices` result it built and hands them to the name box. Escape or empty text cancels.
- CHANGELOG: extend the Unreleased grouping line (or one plain line): right-click an agent → Move to block, or New block… to make a block of your own, which stays even with one agent.
- Scenario `rail-blocks`, new steps after the existing ones: (a) right-click an agent row in By work: "Move to block" lists the drawn blocks with its own checked, Other last, then "New block…" (screenshot of the open submenu); (b) pick another block: the agent moves under it and its place is `by: "hand"`; (c) "New block…" opens the name box above the row (screenshot), typing a name and Enter draws a new divider with count 1 right before the block it left, the agent under it, and `session:handblocks` holds its key; (d) after a reload the one-row block is still drawn; (e) moving that agent into another block removes the divider and the key from `session:handblocks`; (f) Escape in the name box changes nothing; (g) in No grouping the agent menu has no "Move to block". Teardown restores `session:handblocks` with the keys it already puts back.

Acceptance: `npx vitest run frontend/app/view/agents/railblocks.test.ts` (newBlockId apart from blockRenameId and tab ids); scenario `rail-blocks` steps (a)–(g) pass along with its existing steps.
