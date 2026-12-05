# Kael sync 12-04, chunk 16 (1 of 3): the conductor, its kickoff and the lines Arc owes it

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md` (every decision is there; the fork's code is a reference to read, never to merge: `git show 902eb174b:<path>`, and `git show f14319383 -- <path>` for the two guards)
**Verify:** `node scripts/verify.mjs ./pkg/conductor/... ./pkg/brainstormcheck/... ./pkg/jarvis/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/orchestrate/... ./pkg/agentworker/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/brainstormcheck/... ./pkg/jarvis/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/... && { test ! -d pkg/conductor || go vet ./pkg/conductor/...; } && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-kickoff conductor-start`

Principles for every worker: build on `main`'s parts the spec names, never port the fork's package shape (no
`pkg/effortauto`, no state field, no transition table, no kickoff file, no resume or boot code of the conductor's own).
Simple and direct, no abstraction for one caller. Errors are handled at the boundary and never swallowed: a refusal is
an `EC-…:` string (the repo's form, e.g. `wshserver_effort.go:30`) that says why and what to do. Pure decisions go in
the new `pkg/conductor` (stdlib, `waveobj` and `agentworker` only) with table tests. Side effects (store writes, the
roster, wake, compaction, tab create) stay in `pkg/wshrpc/wshserver` behind `var` seams the tests replace, as
`wshserver_originnotify.go` and `wshserver_workernotice.go` do. Never hand-edit generated files: change the Go
definition and run `task generate`. Go tests on Windows need `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

Facts about `main` the spec got wrong or left open, and the calls this plan makes (the final verifier reads them as
part of the spec; Task 10 updates the spec's lines to match):

- **`--chunk` is not required on `main`.** It is only checked when `--effort` is set (`wshserver_runchunks.go:25-35`,
  `wshcmd-runs.go:421-424`). A run from a conductor requires it: EC-CONDUCTOR-CHUNK. Other callers are unchanged.
- **Mode from a conductor:** an empty mode becomes orchestrator before `resolveRunPlan` (`wshserver_runs.go:487`); an
  explicit quick or pipeline mode is refused (EC-CONDUCTOR-MODE, naming `--mode orchestrator`). Autonomous is set
  true after the profile default (`wshserver_runs.go:516-518`), whatever the request or profile says.
- **A conductor whose tab is gone is not reopened by the pass.** On `main` an agent tab survives a restart
  (agentrestore) and sleeps rather than closes, so a gone tab is one the person closed: that is their stop. Run
  autonomously again (any of its three doors) reopens it with the record kept, and its first turn carries the owed
  lines plus `initiative: restarted`. Kael's replacement existed for its own tab sweep, which `main` does not have
  (chunk 1 was skipped).
- **runs:wakeorigin does not apply to a conductor.** With it off, `notifyOrigins` sends nothing (`:51-54`), and a
  conductor would never hear a run end. A run whose origin tab is a conductor is always notified, and a sleeping
  conductor is always woken, for run outcomes and for its own lines.
- **Harness is claude only** for now: the skip flag, compaction and the re-ground hook are claude's. `Harness` is
  recorded as `claude`.
- **The branch landing is refused until spec 3** (EC-CONDUCTOR-LANDING: "the initiative branch comes with the landing
  spec; choose main"). Spec 3 replaces that check with opening the branch.
- **Two fields beyond the spec's list:** `Goal` (the `--goal` text, so a reopened conductor's launch prompt still has
  it) and `DueTold []string` (each `label|due` already sent, so a due chunk's line goes once).
- **Context share** is the statusline usage's `ContextPct` (`baseds.go:66`). `main` keeps no usage on the roster
  (`LatestAgentStatus` drops stateless usage events); the only record is `orchestrate.workerContexts`
  (`fixround.go:30`), in tokens. It also keeps the percentage. An unknown share compacts nothing.
- **One compaction per held send:** when a send is due and the share passes its threshold, Arc sends the compaction,
  holds the send while it is pending (`compactPending`, with its give-up), then delivers whatever the share is.
- **Approve guard, Go side:** `brainstormcheck.ApproveBlocker` ports `main`'s TS `approveBlocker`
  (`brainstormmodel.ts:1876`), not the fork's Go (whose order and wording differ). Only the parts the file holds:
  `starting` and `queued` are the pane's and are not read. Both tests run one case file,
  `pkg/brainstormcheck/testdata/approve-cases.json`, with exact strings, so the two cannot drift.
- **Workers' structured asks:** `ResolveAskOwner` resolves a worker whose `agent:parenttab` is a conductor tab to the
  initiative project's channel (`wstore.ChannelAtPath`), with the classifier task "Initiative <title>. Done when:
  <done>. Not doing: <notdoing>." When `handleAsk` would escalate, a conductor's worker's ask becomes the line
  `initiative: ask from worker <tab8>: <question>` with its options and how to answer, and the "@you" post is
  skipped. The ask itself stays on the person's attention list as any agent's ask does. The conductor answers with
  a new `wsh agents answer <tab> <answers-json>` (its own workers only).
- **`chunk unblocked`** is noticed in `EffortMutateCommand` only, the person's path (other status writers never move a
  chunk out of blocked). A change whose author's session is `agent:<conductor tab>` sends nothing.
- **`chunk due`:** a chunk with a `Due` on or before today (the local date, as `attention.go:1208`) whose status is
  pending, active or blocked, once per `label|due`.
- **Lines are taken off `Pending` before they are delivered** and put back at the front when the delivery fails, so a
  line never goes twice; a crash between the two loses it, which the conductor's next `wsh effort show` covers.
- **The kickoff's Hand off** reads the four answers from brainstorm.json's `kickoff` record in the pane and sends them
  to `EffortHandoffCommand`, then `brainstorm: approved`. The Chat card's Approve on a kickoff file is the same Hand
  off.
- **Run autonomously** shows on the initiative head and as palette action `effort:auto` while the initiative has a
  project and no live conductor (`Conductor` nil, finished, or its tab gone). With one live, the head's existing "Go
  to agent" already finds it (`initiativework.ts:56` matches its `session:effort`).
- **The CHANGELOG line is big with `<!-- shot: none -->`:** a run's agents run no CDP, and `whatsnew.test.ts` needs the
  picture to exist. The hand check takes the picture after the try and swaps the comment.

### Task 1: Interfaces: the record, the meta key, RPC types, stubs and the conductor package
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `pkg/effortstore/effortstore.go`, `pkg/effortstore/effortstore_test.go`, `pkg/wavevault/effortmerge.go`, `pkg/wavevault/effortmerge_test.go`, `pkg/wshrpc/wshrpctypes_effort.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorcontext.go`, `pkg/wshrpc/wshserver/wshserver_conductorreground.go`, `pkg/wshrpc/wshserver/wshserver_runqueue.go`, `cmd/wsh/cmd/wshcmd-effortconductor.go`, `cmd/wsh/cmd/wshcmd-agentsanswer.go`, `pkg/conductor/conductor.go`, `pkg/conductor/conductor_test.go`, `scripts/cdp/scenarios-conductor-kickoff.mjs`, `scripts/cdp/scenarios-conductor-start.mjs`, `scripts/cdp/scenarios.mjs`

Lands every name and shared call site the other tasks need, so each later task owns its own files.

- `wtype.go`: `type EffortConductor struct` beside `Effort` (`:931`), json tags lowercase, a comment per field:
  `Tab`, `Harness`, `Goal`, `Done`, `NotDoing`, `FailedIf`, `Landing` (`"branch"|"main"`), `Baseline int`,
  `HandoffTs int64`, `Pending []string`, `DueTold []string`, `PausedTs int64`, `CheckIn bool`, `Finished bool`
  (the last three are spec 2's: declared, unread here). `Effort` gains `Conductor *EffortConductor
  \`json:"conductor,omitempty"\``. No migration: an effort is a JSON file (`effortstore.go:4`).
- `wtypemeta.go`, tab section: `SessionConductor bool \`json:"session:conductor,omitempty"\`` ("this tab is an
  initiative's conductor; session:effort names the initiative").
- `effortstore.clone` (`:366`) deep-copies `Conductor` (the struct and both slices); a test mutates a clone's
  `Pending` and reads the cache unchanged.
- `wavevault.MergeEffort` (`effortmerge.go:63-78`) carries `Conductor` through `pickField` like `Meta`, cloned; a test
  shows a Conductor changed on one side survives the merge.
- `wshrpctypes_effort.go`, in `EffortCommands` (`:14-32`) with doc comments:
  `EffortAutoCommand(ctx, CommandEffortAutoData) (*CommandEffortAutoRtnData, error)`,
  `EffortHandoffCommand(ctx, CommandEffortHandoffData) error`,
  `EffortRegroundCommand(ctx, CommandEffortRegroundData) (string, error)`. Types:
  `CommandEffortAutoData{EffortOID, Goal string}`, `CommandEffortAutoRtnData{TabId string; Reopened bool}`,
  `CommandEffortHandoffData{EffortOID, Done, NotDoing, FailedIf, Landing string}`,
  `CommandEffortRegroundData{SourceBlock string}` ("block:<id>").
- `wshserver_conductor.go`: the three commands returning `errors.New("not implemented")` (Tasks 4 and 5 replace
  them). `wshserver_conductorreground.go` holds only `EffortRegroundCommand`'s stub, so Task 5 owns it.
- `wshserver_conductorlines.go`: `func notifyConductors(ctx context.Context) {}` (Task 6 fills it) and a real
  `queueConductorLine(ctx, effortOID, line string) error`: `effortstore.Update` appending to `Conductor.Pending`,
  an error when the effort has no conductor, a line already queued not added again. Test it in
  `wshserver_conductorlines_test.go` (store root from `effortstore.UseRootForTest`).
- `wshserver_conductorcontext.go`: `func compactConductorFirst(ctx context.Context, row *agentRow, boundary bool) bool
  { return false }` (Task 7 fills it; "true" means hold the send).
- `wshserver_runqueue.go` `evaluateRunQueue` (`:140-145`): call `notifyConductors(ctx)` after `closeRestedWorkers`.
  No later task edits this file.
- `pkg/conductor/conductor.go`: package doc naming the spec; `const LinePrefix = "initiative: "`, `Skill =
  "arc:conductor"`; `Phase(c *waveobj.EffortConductor) string` returning `"kickoff"` (HandoffTs 0), `"paused"`,
  `"checkin"`, `"finished"` or `"driving"`, in the spec's order; `IsConductorTab(meta waveobj.MetaMapType) (effortOID
  string, ok bool)` (true when `session:conductor` is set; the oid is `session:effort` without its `effort:` prefix);
  line builders `ChunkUnblocked(label)`, `ChunkDue(label)`, `Restarted()`, `AskFromWorker(tab, question string,
  options []string)` (`initiative: ask from worker <tab8>: <question> (0) a, 1) b). Answer: wsh agents answer <tab8>
  '[{"selectedindexes":[0]}]'`, or `'[{"text":"..."}]'` when there are no options); `Join(lines []string) string`
  (newline-joined). `conductor_test.go` covers each.
- `wshcmd-effortconductor.go`: self-registers (`init(){ effortCmd.AddCommand(...) }`, as `wshcmd-effortbacklog.go:41`)
  `effortAutoCmd` (`auto <effort>`, `--goal`) and a hidden `effortRegroundCmd` (`reground`, `--inject`), RunE
  `not implemented`. `wshcmd-agentsanswer.go`: `agentsAnswerCmd` (`answer <tab> <answers-json>`), added to `agentsCmd`
  in its own `init`, RunE `not implemented`. Task 5 fills all three.
- `scenarios-conductor-kickoff.mjs` and `scenarios-conductor-start.mjs`: `export default function (kit) { return []; }`
  each; `scenarios.mjs` imports both beside `scenarios-agent-workers.mjs` (`:159`) and spreads them into `SCENARIOS`
  (`:78410`, with `BS_KIT` for the kickoff and `JARVIS_KIT` for the start). Tasks 8 and 9 fill them.
- Run `task generate`.

Acceptance: `go test ./pkg/conductor ./pkg/effortstore ./pkg/wavevault` passes,
`go test ./pkg/wshrpc/wshserver -run 'TestQueueConductorLine'` passes, `go build ./...` passes,
`node --check scripts/cdp/scenarios.mjs` passes.

### Task 2: The unsettled approve is refused, in Go, on the TS rule
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/brainstormcheck/approve.go`, `pkg/brainstormcheck/approve_test.go`, `pkg/brainstormcheck/testdata/approve-cases.json`, `frontend/app/view/agents/brainstormmodel.test.ts`, `pkg/wshrpc/wshserver/wshserver_agentmsg.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg_test.go`

Spec "An unsettled approve is refused". Reference for the refusal's place only: `git show f14319383 --
pkg/wshrpc/wshserver/wshserver_agentmsg.go` (`refuseUnsettledApproval`). The rule itself comes from `main`'s TS.

- `approve.go`: `const LineApproved = "brainstorm: approved"` and `func ApproveBlocker(raw []byte) (string, error)`:
  the file parts of `approveBlocker` (`brainstormmodel.ts:1876-1918`) in the same order with the same strings: `run`
  set → ""; `working` → the writing line; unanswered builder questions; then changed parts, guesses, the open question
  and open decisions, joined and capitalised as the TS does. Port `decisionParts` (`:1225`, notes never count) and
  `partView` (`:1277`) as private helpers. A JSON error returns the error.
- `testdata/approve-cases.json`: `[{"name", "file", "want"}]`. Start from the cases of `describe("approveBlocker")`
  (`brainstormmodel.test.ts:1809-1861`, the seven that need no `starting`/`queued`), plus one with curly quotes in a
  part title. `approve_test.go` runs every case with exact equality.
- `brainstormmodel.test.ts`: a new `it.each` in `describe("approveBlocker")` reads the same file
  (`fs.readFileSync` on `pkg/brainstormcheck/testdata/approve-cases.json`, path from the test's own dir) and checks
  `approveBlocker(parse(file), null, null)` equals `want`. The existing cases stay.
- `wshserver_agentmsg.go` `AgentsSendCommand` (`:385`): after the target resolves and before delivery, when
  `strings.TrimSpace(data.Text) == brainstormcheck.LineApproved` and the target tab's `session:brainstorm` meta names
  a file (`facts.Tabs`, matched by `target.TabId`), read it and refuse a non-empty blocker with
  `EC-NOT-SETTLED: agent %q's design (%s) is not ready to approve: %s. Settle it, then send %q again; nothing was
  sent`. No meta, or a file that cannot be read, sends as today (the pane's rule already ran for it).
- A test in `wshserver_agentmsg_test.go`: an unsettled file refused with EC-NOT-SETTLED and nothing delivered; a
  settled one delivered.

Acceptance: `go test ./pkg/brainstormcheck -run TestApproveBlocker` passes; `npx vitest run
frontend/app/view/agents/brainstormmodel.test.ts -t approveBlocker` passes;
`go test ./pkg/wshrpc/wshserver -run 'TestAgentsSend.*Approve'` passes.

### Task 3: Runs from a conductor, and a chunk worked by one run at a time
**Depends on:** Task 1 (uses `conductor.IsConductorTab` and the `session:conductor` key)
**Model:** sonnet
**Files:** `pkg/jarvis/run.go`, `pkg/jarvis/run_test.go`, `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`

Spec "Runs and workers the conductor starts" (runs half) and EC-CHUNK-BUSY. Reference: `git show f14319383 --
pkg/jarvis/run.go pkg/wshrpc/wshserver/wshserver_runs.go`.

- `jarvis.RunWorking(status string) bool`: true for `RunStatus_Planning`, `RunStatus_AwaitingReview`,
  `RunStatus_Executing` (`run.go:17-25`); blocked, paused, done and cancelled are false. Table test.
- `wshserver_runs.go` `createRun` (`:415`):
  - **Conductor origin:** when `data.OriginTabId`'s tab (`wstore.DBGet[*waveobj.Tab]`, as `:137`) passes
    `conductor.IsConductorTab`: an empty `data.EffortOID` becomes its initiative; an empty `data.ChunkLabel` is
    refused (EC-CONDUCTOR-CHUNK, "a conductor's run names its chunk: --chunk <label>"); an empty `data.Mode` becomes
    orchestrator and any other non-orchestrator mode is refused (EC-CONDUCTOR-MODE) before `resolveRunPlan`
    (`:487`); after the profile default (`:516-518`) `data.Autonomous` is forced true. Put this in one helper,
    `applyConductorOrigin(ctx, *wshrpc.CommandCreateRunData) error`, called before `resolveRunPlan`, plus the one
    line after the profile default.
  - **EC-CHUNK-BUSY** for every caller: `refuseBusyChunk(ctx, eff, idx)` as the fork has it (`wstore.GetAllRunsShared`,
    `jarvis.RunWorking`, `jarvis.ResolveChunkIndex`), called right after `checkEffortChunk` for `data.EffortOID`
    (`:443-448`) and for each `data.Chunks` ref (`:450-454`). The text names the run and both ways out (cancel with
    `wsh runs cancel <id> --yes`, or wait).
- `wshserver_runs_conductor_test.go`: from a conductor tab, a quick run refused, a pipeline run refused, no chunk
  refused, an empty mode made orchestrator, Autonomous forced over a profile that says false, the effort defaulted;
  from an ordinary tab nothing changes; a chunk with a working run refused for both, a held (blocked) run's chunk
  accepted. Seam the run creation the way existing `createRun` tests do (find them with
  `grep -n "createRun(" pkg/wshrpc/wshserver/*_test.go`).

Acceptance: `go test ./pkg/jarvis -run TestRunWorking` and
`go test ./pkg/wshrpc/wshserver -run 'TestCreateRun.*(Conductor|ChunkBusy)'` pass.

### Task 4: Starting the conductor and the hand-off
**Depends on:** Task 1 (fills its `EffortAutoCommand` and `EffortHandoffCommand` stubs, uses the record and `pkg/conductor`)
**Model:** sonnet
**Files:** `pkg/conductor/start.go`, `pkg/conductor/start_test.go`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductor_test.go`

Spec "Starting" and "The kickoff" (server half). Reference: `git show 902eb174b:pkg/conductor/conductor.go`
(`launchPrompt` `:76-106`, `Start` `:47-74`) and `wshserver_effortauto.go` `handoffAutonomy` (`:216-257`).

- `start.go`: `LaunchPrompt(e *waveobj.Effort, extra []string) string`. Its lines: `You are the conductor of the
  autonomous initiative "<title>" (effort <oid>).`; `What it should achieve: <goal>` when set; then one of: the
  kickoff is done (`HandoffTs > 0`: "Its kickoff is done: read it with `wsh effort show <oid> --kickoff`."), open
  chunks ("It already has a plan: run the kickoff for what is left, the chunks not done: <labels>."), all chunks done,
  or nothing planned ("run a fresh kickoff"); then `Load the arc:conductor skill now and follow it.`; then the
  `extra` lines (owed `initiative:` lines) after a blank line. Table test for each branch.
- `wshserver_conductor.go`:
  - `EffortAutoCommand`: refuse a missing effort; `done` or `archived` status (EC-CONDUCTOR-STATUS); no project, or a
    project the registry has no path for (`effortProjectPath`, `wshserver_effort.go:243`; EC-CONDUCTOR-PROJECT naming
    `wsh effort project <effort> <name>`); a conductor whose tab still exists and is not finished
    (EC-CONDUCTOR-EXISTS, naming its tab). Otherwise claim it in one `effortstore.Update` (new `Conductor{Harness:
    "claude", Goal}` when none or finished; kept fields when its tab is gone, `Goal` replaced only when given), then
    `startConductor`. On a spawn failure, undo the claim (a fresh record is removed; a kept one keeps its old `Tab`).
    `Reopened` is true when the handed-off record was kept.
  - `startConductor(ctx, e *waveobj.Effort, extra []string) (tabId string, err error)`, a `var` for tests: the
    workspace is `remoteWorkspaceId(ctx)` (`wshserver_remotenewagent.go:181`, the first window's, as the cockpit's own
    tab creation); `jarvis.SpawnPlainAgent` (`plainagent.go:144`) with `ProjectName: e.Project`, `Cwd` the project
    path, `Harness: "claude"`, `SkipPermissions: true`, `Goal: conductor.LaunchPrompt(e, extra)`, `TabMeta`
    `session:conductor: true`, `session:effort: "effort:<oid>"`, `session:label: "Conductor: <title>"`. Then store
    `Conductor.Tab`. A reopen passes `Pending` (taken off the record) plus `conductor.Restarted()` as `extra`.
  - `EffortHandoffCommand`: refuse no conductor or one already handed off, an empty done line or no chunk that is not
    skipped (EC-CONDUCTOR-KICKOFF, saying which); a landing other than `branch` or `main` (EC-CONDUCTOR-KICKOFF); the
    landing `branch` (EC-CONDUCTOR-LANDING, the plan's call). Otherwise one `effortstore.Update` sets `Done`,
    `NotDoing`, `FailedIf`, `Landing`, `Baseline` (the count of chunks not skipped) and `HandoffTs`.
- `wshserver_conductor_test.go`: each refusal; a start that sets the record and the tab meta (spawn stubbed, the spec
  it got checked); a failed spawn that leaves no record; a reopen whose tab is gone keeping the handed-off fields and
  sending the owed lines plus `initiative: restarted`; the hand-off filling the fields and each of its refusals.

Acceptance: `go test ./pkg/conductor -run TestLaunchPrompt` and
`go test ./pkg/wshrpc/wshserver -run 'TestEffort(Auto|Handoff)'` pass.

### Task 5: The commands: `wsh effort auto`, `show --kickoff`, the re-ground hook, `wsh agents answer`
**Depends on:** Task 1 (fills its CLI and `EffortRegroundCommand` stubs)
**Model:** sonnet
**Files:** `cmd/wsh/cmd/wshcmd-effortconductor.go`, `cmd/wsh/cmd/wshcmd-effortconductor_test.go`, `cmd/wsh/cmd/wshcmd-effort.go`, `cmd/wsh/cmd/wshcmd-agentsanswer.go`, `cmd/wsh/cmd/wshcmd-agentsanswer_test.go`, `cmd/wsh/cmd/wshcmd-installhooks.go`, `cmd/wsh/cmd/wshcmd-installhooks_test.go`, `pkg/conductor/reground.go`, `pkg/conductor/reground_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorreground.go`, `pkg/wshrpc/wshserver/wshserver_conductorreground_test.go`

Spec "The kickoff lives on the record", "Re-grounding", and the plan's answer call.

- `wsh effort auto <effort> [--goal "<text>"]`: calls `EffortAutoCommand`; prints `started the conductor in tab
  <tab8>` or `reopened the conductor in tab <tab8>`; a refusal is the command's error.
- `wsh effort show <effort> --kickoff` (`wshcmd-effort.go`, flag beside `--json` at `:979`): prints the done line,
  not doing, failed if and landing from `Conductor`, or `no kickoff handed off yet` (exit 0). `--json` with it prints
  the `Conductor` object. `formatEffortShowWith` is unchanged.
- `pkg/conductor/reground.go`: `RegroundText(e *waveobj.Effort) string`: the identity line, "Its kickoff is done. You
  work by the arc:conductor skill.", and "A compaction just dropped the chunk plan from your context: before your
  next call, re-read `wsh effort show <oid> --kickoff` and `wsh effort show <oid>`." Test.
- `EffortRegroundCommand`: the block's tab (`wstore.DBFindTabForBlockId`); "" unless the tab is a conductor
  (`IsConductorTab`), its initiative's `Conductor.Tab` is that tab and `HandoffTs > 0`; else `RegroundText`. Test
  the three cases.
- `wsh effort reground --inject` (hidden): calls it with the caller's block (`RpcContext.BlockId`); prints nothing for
  "", else wraps the text as `jarvis dag rules --inject` does its own (find its helper in `wshcmd-jarvisdag.go`).
  It never fails the hook: an RPC error prints nothing and exits 0.
- `wshcmd-installhooks.go`: add `{Event: "SessionStart", Matcher: "compact", Args: "effort reground --inject",
  Timeout: 15}` beside `:70`, and the args to `isManagedCommand`'s list (`:132-133`) so a rerun adds no copy.
  `TestCompactionHooksAreManaged` (`wshcmd-installhooks_test.go:804`): the new entry in `want`, and SessionStart
  groups 7 (`:833`).
- `wsh agents answer <tab> <answers-json>`: finds the agent by tab id or 8-char prefix in `AgentsListCommand`'s
  roster; refuses one whose `ParentTab` is not the caller's tab (the caller's tab from the environment, as
  `wsh runs start` reads it, `wshcmd-runs.go:335`: "only the agent that started a worker answers its asks"); parses
  the JSON as `[]baseds.AgentAnswerItem`; calls `AnswerAgentCommand` (`wshserver_ask.go:153`) with `block:<id>`.
  Prints `answered <tab8>`. Tests for the parse, the refusal and the printed line, as `wshcmd-agentsclose_test.go`
  does.

Acceptance: `go test ./pkg/conductor -run TestRegroundText`,
`go test ./pkg/wshrpc/wshserver -run TestEffortReground`, and
`go test ./cmd/wsh/cmd -run 'TestCompactionHooksAreManaged|TestEffortAuto|TestEffortShowKickoff|TestAgentsAnswer'`
pass.

### Task 6: The lines Arc owes the conductor
**Depends on:** Task 1 (fills `notifyConductors`, uses `queueConductorLine`, the line builders and the `compactConductorFirst` stub)
**Model:** sonnet
**Files:** `pkg/conductor/lines.go`, `pkg/conductor/lines_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines_test.go`, `pkg/wshrpc/wshserver/wshserver_effort.go`, `pkg/wshrpc/wshserver/wshserver_effort_test.go`, `pkg/jarvis/watcher.go`, `pkg/jarvis/watcher_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorask.go`, `pkg/wshrpc/wshserver/wshserver_conductorask_test.go`

Spec "Lines Arc owes the conductor" and "Workers' questions". Reference: `git show 902eb174b:pkg/conductor/deliver.go`
for the delivery shape, and `wshserver_workernotice.go` (`notifyWorkerParents`, `:128`) for `main`'s pass.

- `lines.go` (pure): `DueLines(e *waveobj.Effort, today string) (lines, keys []string)` (the plan's due call);
  `Unblocked(before, after []waveobj.EffortChunk) []string` (labels of chunks that were `blocked` before and are not
  now; a chunk is matched by label). Table tests.
- `notifyConductors` (`wshserver_conductorlines.go`): for every effort (`effortstore.GetAll`) with a conductor handed
  off (`HandoffTs > 0`) and not finished: the owed lines are its `Pending` plus `DueLines`. None owed: skip. Find the
  conductor's row in the roster by `Conductor.Tab` (one roster read per pass, only when some effort owes a line).
  No row (the tab gone, or its shell not up): skip, the lines wait. Working or asking: hold. Asleep: wake it with the
  joined lines (`originWake`, `wshserver_originnotify.go:56`, held on failure as `originHeld` holds with key
  `conductor:<oid>`). Idle: `compactConductorFirst(ctx, row, false)` true holds; else deliver with
  `deliverAgentMessage` (`wshserver_agentmsg.go:77`). Take the lines off `Pending` and add the due keys to `DueTold`
  in one `effortstore.Update` before sending; on a failed send put them back at the front and drop the keys. Tests
  with stubbed roster, wake, deliver and store root: a line sent once, never twice across two passes; held while
  working and asking; a sleeping conductor woken; a failed send keeps the lines in order; a due chunk told once; no
  roster read when nothing is owed.
- `wshserver_effort.go` `EffortMutateCommand` (`:107`): after the update, when `updated.Conductor` is handed off and
  the author's session is not `agent:` + its tab (`noteAuthorFor`, `:365`), queue `conductor.ChunkUnblocked` for each
  label `Unblocked(cur.Chunks, updated.Chunks)` returns. A queue error is logged, never returned (the mutation
  happened). Test: the person's unblock queues the line; the conductor's own does not.
- Workers' asks (`pkg/jarvis/watcher.go`):
  - `ResolveAskOwner` (`:108`): after the run path and before `resolveGatekeeperChannelByMeta`, a new branch through
    `var ConductorAskOwner func(ctx, ownerORef string) (*waveobj.Channel, string, string)` (nil-safe; nil channel
    falls through). It is set by wshserver.
  - `handleAsk` (`:120-157`): at each `postEscalation` call, first `if ConductorEscalate != nil &&
    ConductorEscalate(ctx, ownerORef, data) { return }`, with `var ConductorEscalate func(ctx, ownerORef string,
    data baseds.AgentAskData) bool`. A test in `watcher_test.go` with both vars stubbed: a conductor's worker's
    escalation goes to the hook and posts nothing; any other ask posts as before.
- `wshserver_conductorask.go`, its `init` sets both vars:
  - `ConductorAskOwner`: the owner tab's `agent:parenttab` (`agentworker.ParentOf`) names a tab that
    `IsConductorTab`; its initiative's project path's channel (`wstore.ChannelAtPath`); the task line from the plan's
    call; the source `"Conductor's worker"`.
  - `ConductorEscalate`: same resolution; `queueConductorLine` with `conductor.AskFromWorker` for the first question
    (the rest named as "and N more", answered the same way); true only when queued.
  - Tests for both, including a worker whose parent is an ordinary agent (nil, false).

Acceptance: `go test ./pkg/conductor -run 'TestDueLines|TestUnblocked'`,
`go test ./pkg/jarvis -run 'TestHandleAsk.*Conductor'`, and
`go test ./pkg/wshrpc/wshserver -run 'TestNotifyConductors|TestEffortMutate.*Unblock|TestConductor(AskOwner|Escalate)'`
pass.

### Task 7: The conductor's context: compaction at a boundary, and run outcomes always reach it
**Depends on:** Task 1 (fills `compactConductorFirst`, uses `IsConductorTab`)
**Model:** sonnet
**Files:** `pkg/conductor/context.go`, `pkg/conductor/context_test.go`, `pkg/orchestrate/fixround.go`, `pkg/orchestrate/fixround_test.go`, `pkg/wshrpc/wshserver/wshserver_agentsleeploop.go`, `pkg/wshrpc/wshserver/wshserver_agentsleep.go`, `pkg/wshrpc/wshserver/wshserver_conductorcontext.go`, `pkg/wshrpc/wshserver/wshserver_conductorcontext_test.go`, `pkg/wshrpc/wshserver/wshserver_originnotify.go`, `pkg/wshrpc/wshserver/wshserver_originnotify_test.go`

Spec "Compaction at a chunk boundary" and the plan's wakeorigin call. Reference:
`git show 902eb174b:pkg/conductor/deliver.go` (`compactDue`, `compactInstructions`).

- `context.go`: `CompactAtBoundaryPct = 30`, `CompactAnyPct = 40`; `CompactDue(pct float64, known, boundary bool)
  bool` (unknown never); `CompactInstructions`: "Keep: the initiative you conduct and its kickoff (re-read it with
  `wsh effort show <oid> --kickoff`), the runs and workers in flight (ids and chunks), the calls you made and why, and
  the turn in progress. Drop: file contents, run logs, tool output and reports you already acted on." Tests.
- `fixround.go`: `workerContexts` also keeps the last `ContextPct` by block oref; exported
  `WorkerContextPct(blockORef string) (float64, bool)`. Test beside the tokens one.
- `sendCompact` (`wshserver_agentsleeploop.go:122`) takes the instructions: `func(blockId, instructions string)
  bool`; its two callers (`wshserver_agentsleep.go:502`, `wshserver_agentsleeploop.go:506`) pass
  `agentsleep.CompactInstructions`. Test stubs that replace `sendCompact` change signature with it
  (`grep -rn "sendCompact = " pkg/wshrpc/wshserver`).
- `compactConductorFirst` (`wshserver_conductorcontext.go`): claude rows with a stream only (as
  `sleepAfterCompaction`, `wshserver_agentsleep.go:475`). A map `conductorCompacted` by block: set and pending →
  hold; set and landed or given up (`compactPending` false) → clear it, do not hold. Not set: `CompactDue` with
  `WorkerContextPct("block:"+id)`; due → `sendCompact(id, conductor.CompactInstructions)`, `setCompactPending` with
  `then: agentsleep.SleepAfterNone`, set the map, hold. A failed send holds nothing. Tests for each branch.
- `notifyOrigins` (`wshserver_originnotify.go:120`): an origin tab that `IsConductorTab` is notified and woken even
  with `runs:wakeorigin` off (`:51-54`), and before delivering to an idle conductor
  `compactConductorFirst(ctx, row, true)` true holds the run's notice for the next pass. Every other origin is
  unchanged. Tests: wakeorigin off still tells a conductor; a held compaction delays the notice once and it goes
  after.

Acceptance: `go test ./pkg/conductor -run TestCompactDue`, `go test ./pkg/orchestrate -run 'TestWorkerContext'`,
and `go test ./pkg/wshrpc/wshserver -run 'TestCompactConductorFirst|TestNotifyOrigins.*Conductor|Compact'` pass.

### Task 8: The kickoff in the brainstorm pane: Approve and hand off to the conductor
**Depends on:** Task 1 (the generated `EffortHandoffCommand` and the registered scenario module), Task 2 (extends its `approve.go` and case file)
**Model:** sonnet
**Files:** `frontend/app/view/agents/brainstormmodel.ts`, `frontend/app/view/agents/brainstormmodel.test.ts`, `frontend/app/view/agents/brainstormcheck.tsx`, `frontend/app/view/agents/brainstormpane.tsx`, `frontend/app/view/agents/brainstormsend.ts`, `frontend/app/view/agents/brainstormsend.test.ts`, `frontend/app/view/agents/chatbrainstorm.ts`, `frontend/app/view/agents/chatbrainstorm.test.ts`, `frontend/app/view/agents/chatbrainstormcheck.tsx`, `pkg/brainstormcheck/approve.go`, `pkg/brainstormcheck/testdata/approve-cases.json`, `scripts/cdp/scenarios-conductor-kickoff.mjs`

Spec "The kickoff". Reference: `git show 902eb174b:frontend/app/view/agents/brainstormmodel.ts` (`Kickoff` `:93-101`,
`parseKickoff` `:328-346`, `kickoffReady` `:469-471`, `kickoffLine` `:494-513`, `handoffData` `:515-524`),
`brainstormcheck.tsx` `KickoffBar` (`:467-536`), `brainstormsend.ts` `handOffKickoff` (`:179-195`). DESIGN.md before
styling: the bar is `ApproveBar`'s frame (`brainstormcheck.tsx:373`) with four label rows, not a new layout.

- `brainstormmodel.ts`: `Kickoff = {effort, done, notdoing, failedif, landing: "branch" | "main" | null}` and
  `kickoff?: Kickoff` on `BrainstormFile` (`:96-117`), parsed in the file parser (`:346-363`) as the fork does (no
  effort is a parse error; another landing reads null). `kickoffReady(f)`, `kickoffRows(k)` ("Done when", "Not
  doing", "Failed if", "Lands on"), `kickoffLine(project, landing)` ("<project> · conductor · lands on main", "… lands
  on the initiative branch", "… landing not chosen yet"), `handoffData(k)` → `CommandEffortHandoffData`. `canCheck`
  (`:408`) is false for a kickoff (the builder check judges a design a run builds). `approveBlocker` gains, after
  `working`: a kickoff with no landing → "Answer the landing question". Tests for each.
- `approve.go` and `approve-cases.json`: the same kickoff rule and string, plus two cases (no landing; landing set).
- `brainstormsend.ts`: `handOffKickoff(agent, s, io?)`: refuses a file with no kickoff or with a blocker (throws the
  reason); calls `RpcApi.EffortHandoffCommand` through an injectable `handoff` (as `PromptIO` injects `prompt`), then
  `sendBrainstorm(agent, { kind: "approved" })`. A refused hand-off sends nothing. Tests with the fake io.
- `brainstormcheck.tsx`: `KickoffBar` (`data-brainstorm-kickoff-bar`): the four rows, the title "Approve and hand off
  to the conductor", the line, "Keep talking" and "Hand off" (`data-brainstorm-handoff`, disabled with the blocker
  as its title, busy while it runs, the server's refusal shown as `ApproveBar` shows a failure). Mounted where
  `ApproveBar` is (`:162`): a kickoff file gets `KickoffBar` instead. `brainstormpane.tsx`: no new panel; only the
  wiring if `Check` needs the kickoff passed.
- Chat card (`chatbrainstorm.ts` `:674`, `chatbrainstormcheck.tsx:297-306`): for a kickoff file the button reads
  "Hand off" and calls `handOffKickoff`. Test in `chatbrainstorm.test.ts`.
- Scenario `conductor-kickoff` (`scenarios-conductor-kickoff.mjs`, `BS_KIT`; model: `brainstorm-approve-run`,
  `scenarios.mjs:36322`, with `bsArrangeAgent` and `bsFile`): stub `EffortHandoffCommand` with `stubRpc`
  (`scripts/cdp/council/fixtures.mjs:474`). Steps:
  1. a settled kickoff file with landing `main` shows the bar: four rows with their text, the line, Hand off enabled;
  2. the same file with landing null: Hand off disabled, its title "Answer the landing question";
  3. Hand off calls `EffortHandoffCommand` once with the four answers and `landing: "main"`, then the terminal gets
     `brainstorm: approved` (`bsTyped`);
  4. a stubbed refusal (`{reject}`) shows its text on the bar and sends no line.
  `teardown` calls `unstubRpc`.

Acceptance: `npx vitest run frontend/app/view/agents/brainstormmodel.test.ts frontend/app/view/agents/brainstormsend.test.ts frontend/app/view/agents/chatbrainstorm.test.ts`
passes; `go test ./pkg/brainstormcheck` passes; `node --check scripts/cdp/scenarios-conductor-kickoff.mjs` passes.

### Task 9: Run autonomously from the initiative head and the palette
**Depends on:** Task 1 (the generated `EffortAutoCommand`, the `conductor` field on `Effort`, the registered scenario module)
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/initiativework.ts`, `frontend/app/view/jarvis/initiativework.test.ts`, `frontend/app/view/jarvis/initiativesheet.tsx`, `frontend/app/cockpit/actions/initiative.ts`, `frontend/app/cockpit/actions/initiative.test.ts`, `scripts/cdp/scenarios-conductor-start.mjs`

Spec "Starting". DESIGN.md before styling.

- `initiativework.ts`: `canRunAutonomously(effort, liveAgents)`: true when the initiative is not done or archived, has
  a project, and has no live conductor (`conductor` null, `finished`, or its `tab` not among the live agents);
  `runAutonomously(model, effort)`: `RpcApi.EffortAutoCommand({effortoid})`, then opens the returned tab on the Agent
  surface through `openAddress` (`openref.ts`); a refusal is toasted as other initiative actions toast theirs. Tests.
- `initiativesheet.tsx`: a "Run autonomously" button (`data-jarvis-run-auto`) in the head's action row after "Work
  on" (`:278-294`), shown when `canRunAutonomously`. No project: the existing Project pill (`:193-207`) is what the
  person sees, and the button stays hidden.
- `actions/initiative.ts`: `{ id: "effort:auto", label: "Run autonomously", group: "steer", applies:
  canRunAutonomously…, run: runAutonomously }` in the actions array (`:13-30`); test beside the four existing.
- Scenario `conductor-start` (`JARVIS_KIT`; fixture efforts as `scenarios-jarvis-sheet.mjs:104-148`: `effortcreate`,
  open with `window.__openAddress("effort:<oid>")`; `stubRpc` for `EffortAutoCommand` answering `{tabid: "<a live
  tab>"}`). Steps:
  1. an initiative with a project and no conductor shows Run autonomously in its head;
  2. pressing it calls `EffortAutoCommand` once with the initiative's oid and lands on the Agent surface;
  3. an initiative with no project shows the Project pill and no Run autonomously.

Acceptance: `npx vitest run frontend/app/view/jarvis/initiativework.test.ts frontend/app/cockpit/actions/initiative.test.ts`
passes; `node --check scripts/cdp/scenarios-conductor-start.mjs` passes.

### Task 10: The conductor skill, the guide, the changelog and the hand checks
**Depends on:** Task 3 (the skill names the run rules it enforces), Task 4 (the start and hand-off), Task 5 (the commands the skill uses), Task 6 (the line table), Task 7 (compaction), Task 8 (the kickoff the skill runs), Task 9 (the doors the guide names)
**Model:** sonnet
**Files:** `skills/conductor/SKILL.md`, `skills/skills.go`, `skills/skills_test.go`, `docs/guide/jarvis.md`, `docs/guide/agent-integration.md`, `docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md`, `CHANGELOG.md`, `docs/hand-checks.md`

- `skills/conductor/SKILL.md`: port `git show 902eb174b:skills/conductor/SKILL.md` (252 lines; headings at `:6`,
  `:39`, `:81`, `:87`, `:126`, `:151`, `:165`, `:177`, `:198`, `:215`, `:241`) rewritten to `main`'s commands and the
  spec's rules (its "The skill" list). Changes from the fork:
  - The kickoff's yardstick is `wsh effort show <oid> --kickoff`, never a file.
  - Runs: `wsh runs start --mode orchestrator --effort <oid> --chunk "<label>" [--plan <file>]`, no quick runs, and
    no `--autonomous` flag (Arc forces it).
  - A refused start is not retried. EC-CHUNK-BUSY means wait.
  - Workers: `wsh agents start/read/send/close` and `wsh agents answer`.
  - Date gates: `wsh effort chunk ... --due`.
  - The `initiative:` line table has the lines this spec sends:
    - run outcomes: `notifyOrigins`' own text, read `originMessage` for it;
    - `chunk unblocked`, `chunk due`, `restarted`, `ask from worker`.
    - Spec 2's lines (`resumed`, `check-in: …`, `usage limit reset`) are marked "with Pause and the check-in".
  - Finishing names `wsh effort finish --report <file>` as spec 2's. Until spec 2 lands, the skill says: write the
    report as a chunk note and set the initiative done.
  - Drop the fork's idle-sweep and tab-sweep sections. `main` sleeps idle agents itself.
- `skills/skills.go:11`: add `conductor` to the embed line. `skills_test.go`: a pin that the skill names
  `wsh effort show` with `--kickoff` and never `--autonomous`.
- `docs/guide/jarvis.md` `## Initiatives` (`:38`, Vietnamese like the file): a subsection on Run autonomously (the
  three doors), the kickoff and Hand off, what the conductor does, what reaches the person (the kickoff, the worker
  asks it cannot settle, the end), and that closing its tab stops it and Run autonomously reopens it.
  `agent-integration.md` (`:120-140`): the skill's row and its name in the list.
- The spec: update the lines the plan's calls change (`--chunk` required from a conductor only, the gone tab, the
  wakeorigin rule, the two extra fields, the shot).
- `CHANGELOG.md` `Added`, in the top section: "An initiative can run on its own: Run autonomously starts its conductor,
  which settles a short kickoff with you, then splits the work, drives each chunk through workers and autonomous runs,
  and asks you only when it is stuck." `<!-- big --> <!-- shot: none -->`
- `docs/hand-checks.md`, `(arcterm)` lines at the top of today's section:
  - **A real small initiative from kickoff to its first landed run** (the owner's condition, before the conductor
    drives anything bigger). Take two docs-only chunks:
    1. Run autonomously.
    2. The kickoff brainstorm and Hand off with landing main.
    3. The conductor starts one orchestrator run on chunk 1, Autonomous, with its chunk set.
    4. The run's outcome reaches the conductor.
    5. It ticks the chunk and writes its notes.
    6. Close its tab; Run autonomously reopens it with `initiative: restarted`.

    Then take the What's new picture of the bar (`node scripts/whatsnew-shot.mjs conductor-kickoff --selector
    "[data-brainstorm-kickoff-bar]"`) and swap `shot: none` for it.
  - A worker's AskUserQuestion under a conductor reaches the project's Gatekeeper. An escalated one arrives at the
    conductor as `initiative: ask from worker …`, and `wsh agents answer` answers it.
  - The compaction at 30% before a run's outcome, and the re-ground text after it (SessionStart compact).

Acceptance: `go test ./skills` passes; `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
