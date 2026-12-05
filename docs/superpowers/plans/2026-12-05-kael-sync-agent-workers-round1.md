# Kael sync 12-04, chunk 15, round 1: the Final's agent-workers and run-nesting steps

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-agent-workers-design.md` (the "Orphans" and "Where it shows" sections)
**Verify:** `node scripts/verify.mjs ./pkg/agentworker/... ./pkg/agentsleep/... ./pkg/blockcontroller/... ./pkg/wcore/... ./pkg/orchestrate/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/brainstormcheck/... ./pkg/tokengate/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/agentsleep/... ./pkg/blockcontroller/... ./pkg/wcore/... ./pkg/brainstormcheck/... ./pkg/tokengate/... ./pkg/jarvisstate/... ./pkg/wshrpc/... ./cmd/wsh/... && { test ! -d pkg/agentworker || go vet ./pkg/agentworker/...; } && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs run-nesting agent-workers`

The round-1 Final failed four of six steps. Its shots are under
`%LOCALAPPDATA%\dev.arc.app\data\final-shots\a6e45152-7ec4-45e7-8de5-71cc821d18ff\1\cdp-shots\`.
Agents an Arc run starts run no CDP: the round's Final is the live pass.

### Task 1: agent-workers reads the one-item Waiting strip, and the orphan item names its worker

**Model:** sonnet
**Files:** `scripts/cdp/scenarios-agent-workers.mjs`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_orphan_test.go`

What failed: all three `agent-workers` steps. Shot `agent-workers-1-row.png` shows the Brief with the orphan as the only
waiting item. With one item, `WaitingStrip` (`frontend/app/view/jarvis/waitingstrip.tsx`) draws only its head line:
`[data-jarvis-waiting-head]` holds the kind chip, the title button `[data-jarvis-waiting-title]` (the open) and the
item's acts `[data-jarvis-queue-act]`. It draws no Show all button and no `[data-jarvis-brief-row="queue"]` rows. So the
scenario's `OUR_ROW` never matched, Acknowledge was never pressed (the server still held the item and both marks), and
step 3 never clicked an open. The head also draws only the item's title (`AttentionItem.Text`), and the orphan's title
does not name the worker. The spec asks for the worker's title on the item.

- `pkg/jarvis/attention.go` `workerOrphanItems`: the item's `Text` names the worker. With a name, the text is
  `<name>: its parent ended. <line>`, or `<name>: its parent ended.` when the line is empty. With no name, it is
  `Its parent ended: <line>` as it is now. `Source` stays the name. A test in `attention_orphan_test.go` covers
  both forms.
- `scenarios-agent-workers.mjs`: the scenario finds the worker's item in either form the strip draws:
  - the head, when `[data-jarvis-waiting-head]`'s title holds `LINE`;
  - a queue row once Show all is open, as now.
- Step 1 reads the text and the acts from whichever form matched.
- Step 2 presses that form's `[data-jarvis-queue-act="ack-orphan"]`.
- Step 3 opens the item, then waits for the Agent surface focused on the worker's tab, as now:
  - in the head form, through `[data-jarvis-waiting-title]`;
  - in the row form, through the row's `span[title]`.
- Keep each step's assertions as they are: the name, "parent ended", the line, Acknowledge as the one act, the
  "Acknowledged" toast, both marks off the block, the open landing on the Agent surface. Update the DOM contract in
  the header comment.

Acceptance: `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./pkg/jarvis -run 'TestWorkerOrphan'`
passes. The round's Final shows `agent-workers` steps 1–3 passing.

### Task 2: run-nesting step 2 checks the nesting, not an order the tree no longer keeps

**Model:** sonnet
**Files:** `scripts/cdp/scenarios-run-nesting.mjs`

What failed: step 2. With the starter gone from the roster, the tree drew
`run@0 grand@1 cockpit@0 orphan@0`. The step wants `cockpit@0 run@0 grand@1 orphan@0`, the roster's order. The depths
are right: the run is top-level with no guide, and the run under it is one level in at 28px. Only the position of
`cockpit` differs. Neither this run nor step 2 changed the order. The tree keeps an anchored top-level order
(`buildAgentTree`'s `order`, `agenttreemodel.ts:580`, with the per-folder hand-set order from `018c0cd42` and the row-move
log from `471e3f42b`), so a row its parent leaves keeps its place instead of moving to its roster place. This step
failed on the base too. It is stale, not a tree defect.

- First confirm the reading above. Find where the Agent tree gets `order` (the anchored order) and check that, in step 2,
  `fx-nest-run` keeps the place it held under the starter. If instead the tree's own rule says such a row goes to its
  roster place, the tree is wrong: stop and report it in Found not fixed, and change nothing.
- If the reading holds, step 2 asserts what it is about:
  - the starter's row is gone;
  - `fx-nest-run` is top-level (depth 0, no guide);
  - `fx-nest-grand` comes right after it, one level in (28px, one guide);
  - `fx-nest-cockpit` and `fx-nest-orphan` stay top-level.
- It no longer asserts the position of `fx-nest-cockpit`. Rename the step's text from "in roster order" to what it
  checks, and update the header comment. Steps 1 and 3 stay.

Acceptance: the round's Final shows `run-nesting` steps 1–3 passing.
