# Rail block menu, round 2: sleepers out of the block items, and checks for the keyboard paths

**Spec:** `docs/superpowers/specs/2026-12-08-rail-block-menu-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-mode rail-blocks agent-list-flat`

Round of run 9bc343a6 for the open issues the first pass left that a worker can fix: one defect in `blockItems` and
the behaviour no scenario step exercises. Motion (the name box's spring) is not here: it stays on the hand-check lines.

### Task 1: Sleepers are no block items
**Depends on:** none
**Files:** `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/flatlist.test.ts`, `frontend/app/view/agents/agenttree.tsx`

Goal: `blockItems` returns exactly the items `blockRows` cut into blocks, so "Move to block" lists the drawn blocks and
the grouping turn never asks about a sleeper.

- Today (`flatlist.ts` ~250–290) two kinds of sleeper rows reach `blockItems` as items: the focused sleeper `flatTree`
  draws right above a folded asleep row (`{ ...shown, asleep: undefined }`, with no ending row between it and the last
  block's items), and the sleepers listed under an open project line (`asleep: true`, after an `asleep` row). Both are
  left out of the cut by `blockRows`, yet `blockItems` counts them: a sleeper can lift a one-item block over the
  two-item rule in the menu, and `groupingSessions(blockItems(…))` in the tree hands sleepers to the grouping turn.
- Fix it at the source in `flatlist.ts` so every caller of `blockItems` gets the right list; the focused sleeper row
  must still draw as it does now (same row, same place, same look). Then drop the menu's own `asleep === true` filter
  in `agenttree.tsx` (`moveToBlockMenuItems`) if it is no longer needed, so the rule lives in one place.

Acceptance: `npx vitest run frontend/app/view/agents/flatlist.test.ts` with new cases: By work with a folded asleep
row and the focused agent asleep: `blockItems` holds no item for it and the drawn rows are unchanged; the asleep group
and a project line open: none of the listed sleepers is a block item; a block of one awake agent plus a focused sleeper
of the same block is not counted as two.

### Task 2: Scenario steps for the keyboard paths and By project
**Depends on:** none
**Files:** `scripts/cdp/scenarios-rail-mode.mjs`, `scripts/cdp/scenarios-rail-blocks.mjs`

Goal: the paths the first pass checked only by pointer, or not at all, each get a scenario step.

- `rail-mode`, new steps after step 5's return to Agent (or before it, so the surface is Agent): open the right half
  with Enter from the focused button, ↓ moves focus to the next mode row, Enter picks it (mode stored, menu closed,
  focus back on `[data-rail-mode-button]`); open again and press Escape: the menu closes, focus is on the button, and
  nothing else on the Agent surface reacted to that Escape (the focused agent and its open pane are unchanged).
  Restore the mode the step found.
- `rail-blocks`, new steps after the existing ones: (h) open an agent row's menu, reach "Move to block" with ↓, open its
  submenu with →, move to another block with ↓ and press Enter: the agent is under that block with `by: "hand"`;
  (i) in By project the agent row's menu has no "Move to block"; (j) an agent row that heads an item and has no
  transcript (no session id: add one to the step's roster if the fixture has none) shows "Move to block" disabled,
  its title giving the reason. Mind the notes of the first pass: a step after 14 runs on a rail with no board, run or
  service rows, and teardown must restore `session:handblocks`, the places and the mode the steps found.

Acceptance: scenario `rail-mode` with its new steps and `rail-blocks` (h)–(j) pass along with their existing steps.
