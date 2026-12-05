# Kael sync 12-04, chunk 15: agents start workers, every start through the Token burn gate

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-agent-workers-design.md` (every decision is there; the fork's code is a reference to read, never to merge: `git show kael/main:pkg/agentworker/<file>`)
**Verify:** `node scripts/verify.mjs ./pkg/agentworker/... ./pkg/agentsleep/... ./pkg/blockcontroller/... ./pkg/wcore/... ./pkg/orchestrate/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/brainstormcheck/... ./pkg/tokengate/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/agentsleep/... ./pkg/blockcontroller/... ./pkg/wcore/... ./pkg/brainstormcheck/... ./pkg/tokengate/... ./pkg/jarvisstate/... ./pkg/wshrpc/... ./cmd/wsh/... && { test ! -d pkg/agentworker || go vet ./pkg/agentworker/...; } && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs run-nesting agent-workers`

Principles for every worker: build on `main`'s parts the spec names, never port the fork's package shape (no
`LaunchAgentTabCommand`, no `stopped` state, no resume or boot code of its own). Simple and direct, no abstraction for
one caller. Errors are handled at the boundary and never swallowed: a refusal says why and what to do. Pure decisions
go in `pkg/agentworker` with table tests. The side effects (roster, wake, sleep, tab create and delete) stay in
`pkg/wshrpc/wshserver` behind `var` seams the tests replace, as `wshserver_originnotify.go` does. Never hand-edit
generated files: change the Go definition and run `task generate`. Go tests on Windows need
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

Calls this plan makes where the spec leaves room (the final verifier reads them as part of the spec):

- **Permission mode** is two values, since `main` knows only the skip flag (`frontend/app/view/agents/launch.ts:30`):
  `--permission-mode skip|ask`. The parent's mode is `skip` when its block's `cmd:args` holds
  `--dangerously-skip-permissions` (claude) and `ask` otherwise. `ask` is stricter. A pi worker has no prompts and
  takes no flag.
- **Notice owed** is a time, not a flag: block meta `agent:noticeowed` (unix ms) is when the parent handed the turn.
  The current status is no test of a finished turn: a new or woken claude reports idle from `SessionStart`
  (`wshcmd-agenthook.go:157-175`) before its first `UserPromptSubmit`, a mid-turn auto-compaction reports a
  `SessionStart` idle too, pi re-reports idle on `session_info_changed` / `message_end`, and a later `Notification`
  idle replaces a `Stop`. So a **turn's end is stamped when it is published**: block meta `agent:turnend` (unix ms)
  is the `Ts` of the last idle report whose previous report (the scope's event history, read before publishing, as
  `publishEvent`'s log line reads it) was working and whose `Hook` is not `SessionStart`. That covers claude's
  `Stop`, `StopFailure` and `TranscriptTurnEnd` and pi's `agent_settled`, and leaves out every session start and a
  typed `/compact`. The stamp is written only on a worker's block (one whose meta has `agent:noticeowed` or
  `agent:noticets` set, the only blocks that carry either), so it costs one cached meta read per turn end. The
  notice is due when `agent:turnend > agent:noticeowed`. It survives a restart.
- **Parent present** means the parent's tab exists (`wstore.DBGet[*waveobj.Tab]`), not that the roster lists it: the
  roster leaves out a tab whose shell is not running yet (every tab just after wavesrv starts, an agent relaunching;
  `wshserver_originnotify.go:150-160`). A parent whose tab exists but has no roster row is waited on, as
  `holdAbsentOrigin` waits; only a tab that no longer exists orphans the worker.
- **The tab path is `jarvis.SpawnPlainAgent`** (`pkg/jarvis/plainagent.go:75`): `main`'s existing agent start that is
  not a run, built on `SpawnRunWorker`'s tab seams (`createWorkerTab`, `deleteWorkerTab`, the broadcast, cleanup of a
  failed start) and carrying no run marks. Task 4 extends it rather than adding an agent mode to `SpawnRunWorker`, so
  the spec's "the quick run's backend path, shared" is met by that function. The spec line is updated to name it.
- **The at-once sleep after a notice keeps compact-before-sleep**: it is the person's Sleep path,
  `sleepAfterCompaction` first and `sleepAgent` when that returns nil (as `AgentsSleepCommand`), so a claude worker
  whose cache pays off is compacted and the sleep loop sleeps it once the summary lands.
- **runs:wakeorigin off:** `main` then sends no origin notice at all (`notifyOrigins` returns at once). A worker's
  notice still goes to an awake idle parent, and waits while the parent sleeps.
- **Workers sleep even when "Sleep idle agents" is off:** the 5-minute worker rule is the spec's answer to the RAM
  objection, so it does not depend on the person's sleep setting.
- **The notice line** is plain text, like `originMessage` (no agent envelope, since the worker sent nothing):
  `Worker <tab8> ("<title or name>") is idle after the turn you gave it. Read its answer: wsh agents read <tab8>`.
- **Discovery:** `main` has no session-start line listing `wsh agents` commands. Its equivalent is
  `skills/runs/SKILL.md`'s `wsh agents` list, which gets the neutral line.
- **The orphan's attention item** is kind `worker-orphan` with one in-place act, Acknowledge (`ack-orphan`); the row
  itself opens the worker's tab, as other items open their oref.

### Task 1: Interfaces: meta keys, RPC types, the agentworker API
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentclose.go`, `pkg/wshrpc/wshserver/wshserver_workernotice.go`, `pkg/wshrpc/wshserver/wshserver_runqueue.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg.go`, `cmd/wsh/cmd/wshcmd-agents.go`, `cmd/wsh/cmd/wshcmd-agentsstart.go`, `cmd/wsh/cmd/wshcmd-agentsclose.go`, `pkg/agentworker/agentworker.go`, `pkg/agentworker/agentworker_test.go`

Lands every name and every shared call site the other tasks need, so Tasks 4, 5, 6 and 7 each own their own files
and run side by side.

- `wtypemeta.go`, with comments in the file's style (`// tab (...)`, `// block (...)`):
  - tab `AgentParentTab string \`json:"agent:parenttab,omitempty"\``: the tab id of the agent that started this worker
    with `wsh agents start`.
  - block `AgentNoticeOwed int64 \`json:"agent:noticeowed,omitempty"\``: when the parent handed the turn the notice is
    owed for (unix ms), 0 when none is owed.
  - block `AgentNoticeTs int64 \`json:"agent:noticets,omitempty"\``: when the last notice reached the parent (unix
    ms), which the hour close reads.
  - block `AgentTurnEnd int64 \`json:"agent:turnend,omitempty"\``: the status `Ts` of the worker's last finished
    turn (unix ms), stamped when the idle that ends it is published (the plan's call above).
  - block `AgentOrphanTs int64 \`json:"agent:orphants,omitempty"\`` and `AgentOrphanLine string
    \`json:"agent:orphanline,omitempty"\``: when the worker's answer became an orphan item and that answer's first
    line. Both are cleared on Acknowledge.
- `wshrpctypes_agents.go`, beside `AgentsSendCommand` in the interface:
  `AgentsStartCommand(ctx, CommandAgentsStartData) (*CommandAgentsStartRtnData, error)`,
  `AgentsCloseCommand(ctx, CommandAgentsCloseData) error`,
  `AgentsAckOrphanCommand(ctx, CommandAgentsAckOrphanData) error`. Types:
  `CommandAgentsStartData{Prompt, Harness, Model, Effort, PermissionMode, Cwd string; Worktree bool; FromORef string}`
  (FromORef is the caller's block oref, as in `CommandAgentsSendData`),
  `CommandAgentsStartRtnData{TabId, Cwd, Branch string}` (Branch only with Worktree),
  `CommandAgentsCloseData{Tab, FromORef string}`, `CommandAgentsAckOrphanData{Tab string}`. `AgentInfo` gains
  `ParentTab string \`json:"parenttab,omitempty"\``. JSON tags are lowercase, as the file's.
- `wshserver_agentstart.go`: `AgentsStartCommand` returning `errors.New("not implemented")`; Task 4 replaces the body.
  `wshserver_agentclose.go`: the same for `AgentsCloseCommand` and `AgentsAckOrphanCommand`, and
  `func closeRestedWorkers(ctx context.Context) {}`; Task 6 replaces them. `wshserver_workernotice.go`:
  `func notifyWorkerParents(ctx context.Context) {}`; Task 5 replaces it.
- `wshserver_runqueue.go`: `evaluateRunQueue` calls `notifyWorkerParents(ctx)` then `closeRestedWorkers(ctx)` right
  after `notifyOrigins(ctx)`. No later task edits this file.
- `wshserver_agentmsg.go`: `buildAgentRoster` fills `AgentInfo.ParentTab` from the tab's `agent:parenttab`.
- **wsh registration:** `wshcmd-agentsstart.go` declares `agentsStartCmd` (`start "<prompt>"`, its flags, a `RunE`
  that returns `not implemented`) and `wshcmd-agentsclose.go` declares `agentsCloseCmd` (`close <tab>`, the same);
  `wshcmd-agents.go` adds both to its `AddCommand`. Task 4 fills the first file, Task 6 the second; neither edits
  `wshcmd-agents.go`.
- `pkg/agentworker/agentworker.go` (stdlib, `waveobj` and `wshrpc` only, so `wshserver`, `jarvis` and `agentsleep`
  may all import it): package doc naming the spec; constants `WorkerIdle = 5 * time.Minute`,
  `CloseAfter = time.Hour`, `BurstWindow = 10 * time.Second` (the starts that count as `Earlier`),
  `DefaultWorkerBytes uint64 = 1 << 30`; `ParentOf(tabMeta waveobj.MetaMapType) string`; `PermissionMode` values
  `PermSkip = "skip"`, `PermAsk = "ask"` and `StricterOrEqual(parent, asked string) bool`; and
  `NoticeLine(tabId, name string) string` (the call above, `tabId[:8]`). Doc comments say what each returns.
- `agentworker_test.go`: `ParentOf`, `StricterOrEqual` (skip→ask allowed, ask→skip refused, "" means the parent's),
  `NoticeLine`.
- Run `task generate`.

Acceptance: `go test ./pkg/agentworker -run 'TestParentOf|TestStricterOrEqual|TestNoticeLine'` passes,
`go test ./pkg/wshrpc/wshserver -run 'TestBuildAgentRosterParentTab'` passes (a new test: a tab with
`agent:parenttab` gives its row `ParentTab`), and `go build ./...` passes.

### Task 2: A block start returns once its process runs
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/blockcontroller/shellcontroller.go`, `pkg/blockcontroller/blockcontroller_test.go`

Spec "Starting a block". Reference: `git show f14319383 -- pkg/blockcontroller/` (only that half of the commit).

- `ShellController.Start` (`shellcontroller.go:90`) calls `sc.run(...)` in the caller's goroutine. Inside `run`, the
  `DoRunShellCommand` call moves out of its own goroutine: it returns once the process runs, since its read and wait
  loops already run on their own. `UnlockRunLock` becomes a plain `defer`.
- A `destroyed` field set by a `Stop(..., destroy=true)` under `sc.Lock`. `setupAndStartShellProcess` returns
  `nil, nil` when destroyed before it starts anything. A process that finished starting on a destroyed controller is
  closed instead of adopted (`adoptStarted`; `markRunning` reports whether it marked). `DoRunShellCommand` returns
  nil on a nil process.
- A connection that is not up must still return at once. `run` itself has no connection branch: find where a remote
  block waits on its connection (`setupAndStartShellProcess` and the conn code it calls) and keep that wait off the
  caller's goroutine, as today. Then read every caller of `Start` and `ResyncController`
  (`grep -rn "\.Start(ctx\|ResyncController(" pkg cmd`) and list in the commit body any that holds a lock across the
  call. One is known: `ResyncController` holds the per-block resync mutex (`getBlockResyncMutex`,
  `blockcontroller.go:226`) across `Start`, so a second resync of the same block now waits for the first's process
  start. Keep it: that serialisation is what makes two quick deliveries start one process. Name it in the commit
  body. Move another held lock out of the call only if it would now be held for a process start.

Acceptance: `go test ./pkg/blockcontroller -run 'TestStartReturnsRunning|TestDestroyDuringStartEndsProcess'` passes.
`blockcontroller_test.go` has no start seam today: take the fork's (`git show f14319383 --
pkg/blockcontroller/blockcontroller_test.go`, its `ResyncController` and `adoptStarted` tests) as the model and add
the seam it needs (a `var` for the process start) in `shellcontroller.go`. After `Start` returns, the status is
running or done, never init; a destroy between the start's begin and its process start leaves no adopted process and
closes the started one.

### Task 3: DeleteTab broadcasts its own updates; a second close hook
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wcore/workspace.go`, `pkg/wcore/workspace_test.go`, `pkg/orchestrate/leadclose.go`, `pkg/orchestrate/leadclose_test.go`

Spec "A closed tab's card goes". Reference: `git show 537deb792 -- pkg/wcore/workspace.go pkg/orchestrate/leadclose.go`.

- `wcore.DeleteTab` (`workspace.go:265`): when `waveobj.ContextGetUpdates(ctx) == nil`, it makes its own collector
  and `defer`s `sendTabUpdates(waveobj.ContextGetUpdatesRtn(ctx))`, so the updates also go out after a failure
  part-way. `var sendTabUpdates = func(u waveobj.UpdatesRtnType) { wps.Broker.SendUpdateEvents(u) }` is the test seam.
  A caller that collects (a service, `jarvis.CloseRunWorkerTabs`) is unchanged.
- `orchestrate/leadclose.go`: `deleteLeadTab` drops its own collector and `sendLeadTabUpdates`; its broadcast tests in
  `leadclose_test.go` go, and the stub-based tests stay.
- `workspace.go` gains `var AgentTabCloseHook func(ctx context.Context, tabId string)` beside `WorkerTabCloseHook`,
  called right after it in `DeleteTab` (Task 6 sets it). Its comment: it hears an agent tab about to close, injected so
  `wcore` imports no `agentworker`.

Acceptance: `go test ./pkg/wcore -run 'TestDeleteTabBroadcastsWithoutCollector|TestDeleteTabLeavesCollectorToCaller|TestDeleteTabBroadcastsAfterFailure|TestDeleteTabCallsAgentCloseHook'`
and `go test ./pkg/orchestrate -run 'TestMaybeCloseOrchestratorLead|TestCloseOrchestratorLeadOnExit'` pass (the kept
stub-based tests that close a lead through `deleteLeadTab`; `TestDeleteLeadTab*` are the two this task deletes).

### Task 4: `wsh agents start`: the gate, the refusals, the shared tab path
**Depends on:** Task 1 (uses its RPC types, meta keys, agentworker API and the registered `agentsStartCmd`)
**Model:** sonnet
**Files:** `cmd/wsh/cmd/wshcmd-agentsstart.go`, `cmd/wsh/cmd/wshcmd-agentsstart_test.go`, `cmd/wsh/cmd/wshcmd-tokengate.go`, `pkg/tokengate/tokengate.go`, `pkg/tokengate/tokengate_test.go`, `pkg/jarvis/plainagent.go`, `pkg/jarvis/plainagent_test.go`, `pkg/agentworker/start.go`, `pkg/agentworker/start_test.go`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentstart_test.go`

Spec "Starting" and "The Token burn gate".

- **wsh side** (`wshcmd-agentsstart.go`, already registered by Task 1; fill in its `RunE` and help):
  `wsh agents start "<prompt>" | --file <brief>` with `--harness`, `--model`, `--effort`, `--permission-mode`,
  `--cwd`, `--worktree`. Long help in the style of `agentsSendCmd`'s: what a worker is, that its notice arrives as a
  line, `wsh agents read/wait/close`. Order of work:
  1. Count the caller's starts in the last `agentworker.BurstWindow` from a wsh-side ledger beside the subagent one:
     `filepath.Join(subagentLedgerDir(), "workers-"+<caller tab id>)`, one unix-ms line per start that went through.
     Lines older than the window are dropped on each write. A ledger that cannot be read counts 0 and never blocks.
  2. `tokengateDecide(ctx, tokengate.Spawn{Tool: "Worker", Agents: 1, Earlier: n}, transcript, onHold)`, exactly as
     `councilStartRun` (`wshcmd-council.go:742`): a gate error prints `token gate unavailable (<err>); starting the
     worker anyway` to stderr and goes on; `!verdict.Run` prints the reason and exits non-zero with nothing started.
  3. `AgentsStartCommand`, then print the worker's tab id (and its branch with `--worktree`).
- **tokengate:** `what()` words `Tool == "Worker"` as `start a worker` / `start N workers`; `tokengateCapped`
  (`wshcmd-tokengate.go:325`) leaves `Worker` alone as it does `Council` (a worker is no Agent call). A test for the
  sentence.
- **Server** (`wshserver_agentstart.go`), in this order, each refusal an error that says why and leaves nothing open:
  1. Resolve the caller's tab from `FromORef` (as `senderTab` does). **Refuse a run's agent:** the caller's tab has
     `jarvis:runoref`, or its block has `agent:runid`, or its env marks `ARC_RUN_AGENT`. The text says a run
     delegates through its plan.
  2. Route: harness and model default to the parent's (its tab's `session:agent`, its block's model args);
     `runroute.Resolve(waveobj.RoutePin{Runtime, Model})`. Only claude and pi: anything else is refused. The
     permission mode defaults to the parent's, and a looser one is refused (`agentworker.StricterOrEqual`).
  3. **Memory:** `workercap.Read(vm.Total, vm.Available, workerBlockRunning)` as `GetWorkerCapacityCommand` reads
     it. The need is `c.PerWorker` when `c.Measured`, else `agentworker.DefaultWorkerBytes`. Refuse when available
     is under it, naming both figures (`memgate.FormatGB`). `agentworker.MemoryRefusal(avail, need uint64) string`
     holds the pure rule and the text.
  4. Directory: `--cwd` or the parent's `cmd:cwd`. With `--worktree`, `gitinfo.CreateWorktree(ctx, repo, branch)`
     with branch `worker/<parent tab8>-<n>`, then `orchestrate.PrepareTree(ctx, wt, "")` so the tree gets the
     project's tools as a run's does.
  5. Open the tab through `jarvis.SpawnPlainAgent` (`plainagent.go:75`, the plan's call above), in the parent tab's
     workspace. It already opens a tab on `SpawnRunWorker`'s seams with no run marks, broadcasts when the caller
     collects nothing, and removes the tab on any failure. Extend `PlainAgentSpec`, keeping the phone's callers'
     behaviour unchanged (their zero values give today's claude launch):
     - `Harness string` (`""` = claude): for `pi`, the command and base args come from the same builder a run's pi
       worker uses in `runexec.go` (read `RunWorkerSpecWithOptions`'s `case "pi"`), minus anything that marks a run.
       No `cmd:lowpriority`, no `ARC_RUN_AGENT`, for either harness.
     - `SkipPermissions bool`: adds `--dangerously-skip-permissions` to a claude worker's base args (set for
       `PermSkip`); `Effort string`: adds `--effort <level>` to a claude worker's base args as the New Agent dialog
       passes it (`frontend/app/view/agents/launch.ts:53`). `runroute` carries no effort; pi refuses `--effort`
       with a clear error in step 2.
     - `TabMeta`, `BlockMeta waveobj.MetaMapType`: merged into the tab's and block's meta before the start. The
       server passes `agent:parenttab` (and the parent's `session:project` as `ProjectName`) and
       `agent:noticeowed` = now, since the first prompt is the parent's turn.
     The goal limit stays `SpawnPlainAgent`'s: a `--file` brief over it is refused naming the limit.
     `plainagent_test.go` proves the phone's shape is unchanged and the worker's shapes (claude skip, claude ask with
     effort, pi).
- Tests (`wshserver_agentstart_test.go`, with seams for roster, memory and `jarvis.SpawnPlainAgent`): refusal for a
  lead, a task worker, a reviewer (each run-agent mark); a looser permission mode refused; a stricter one accepted;
  the memory refusal opens no tab; an unknown harness refused; a start passes `agent:parenttab` and
  `agent:noticeowed`.
  `wshcmd-agentsstart_test.go`: gate not run → no RPC and a non-zero exit; gate error → started with the stderr line;
  burst count → `Earlier`.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestAgentsStart'`, `go test ./cmd/wsh/cmd -run 'TestAgentsStart'`,
`go test ./pkg/jarvis -run 'TestPlainAgent|TestSpawnPlainAgent'`, `go test ./pkg/tokengate -run 'TestWhatWorker'`
and `go test ./pkg/agentworker -run 'TestMemoryRefusal'` pass.

### Task 5: The notice, brainstorm reads, and sleep
**Depends on:** Task 1 (uses its meta keys and agentworker API)
**Model:** sonnet
**Files:** `pkg/agentworker/notice.go`, `pkg/agentworker/notice_test.go`, `pkg/agentsleep/agentsleep.go`, `pkg/agentsleep/agentsleep_test.go`, `pkg/wshrpc/wshserver/wshserver_agentsleeploop.go`, `pkg/wshrpc/wshserver/wshserver_agentsleeploop_test.go`, `pkg/wshrpc/wshserver/wshserver_workernotice.go`, `pkg/wshrpc/wshserver/wshserver_workernotice_test.go`, `pkg/wshrpc/wshserver/wshserver.go`, `pkg/wshrpc/wshserver/wshserver_turnend.go`, `pkg/wshrpc/wshserver/wshserver_turnend_test.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg_test.go`, `pkg/brainstormcheck/brainstormcheck.go`, `pkg/brainstormcheck/brainstormcheck_test.go`, `pkg/wshrpc/wshserver/wshserver_brainstorm.go`, `pkg/wshrpc/wshserver/wshserver_brainstorm_test.go`

Spec "The notice", "Sleep, RAM and closing" (the sleep half) and "Orphans" (the mark). Reference for the brainstorm
half: `git show 6d7522391`. The roster's `ParentTab` and the pass's call in `wshserver_runqueue.go` are Task 1's.

- **Send marks the turn:** in `AgentsSendCommand` (`wshserver_agentmsg.go:378`), after a delivery that succeeded, when
  the target's tab `agent:parenttab` is the sender's tab id, set the target block's `agent:noticeowed` to the send
  time. A send from anyone else, and a turn the person types, mark nothing. (A send to a sleeping worker returns
  after the wake's report-in, so its `SessionStart` idle is older than the mark.)
- **The turn-end stamp** (the plan's call above): `noteWorkerTurnEnd(ev)`, called from `publishEvent`
  (`wshserver.go:254`) for an `Event_AgentStatus` that passed the stale and out-of-turn filters, reading the scope's
  previous status before the publish. An idle whose previous report was working and whose `Hook` is not
  `SessionStart`, on a block whose meta has `agent:noticeowed` or `agent:noticets` > 0, sets `agent:turnend` to the
  report's `Ts`. A failed write is logged. Put the helper in `wshserver_turnend.go` beside the turn-end watch, with a
  test: a claude `Stop` after working stamps; a `SessionStart` startup, resume and compact idle stamp nothing; a pi
  idle after working (no hook) stamps; a non-worker block is not written.
- **brainstormcheck:** `StateReading = "reading"` and `SessionReading(tabMeta) bool`, which reads
  `brainstorm:checkstate` or `brainstorm:judgestate` = reading. `wshserver_brainstorm.go`'s `brainstormReading`
  becomes `brainstormcheck.StateReading`. In `failBrainstormSession`, when the kind has no `failLine` (the builder
  check), call `settleWorker(ctx, s.TabId)` (a var seam): the notice pass looks at that worker on its next run,
  with the reading state already cleared. Check the order on the success path: the reader's line must open the
  worker's turn (or be delivered) before the reading state clears, or a pass in between sees an idle worker with a
  finished turn and sends the notice early. If the order is the other way, move the clear after the delivery and
  test it.
- **The pure decision** (`agentworker/notice.go`): `type NoticeFacts struct` (worker: state, noticeowed, turnend,
  brainstorm reading, own workers working; parent: tab exists, roster row present, state; wakeorigin on) and
  `DecideNotice(f) NoticeAction`: `NoticeWait` (worker still working or asking, a brainstorm still reading, own
  workers still working, parent's tab exists with no roster row, parent working or asking, parent asleep with
  wakeorigin off), `NoticeSend` (parent awake and idle), `NoticeWake` (parent asleep, wakeorigin on), `NoticeOrphan`
  (parent's tab no longer exists), `NoticeNone` (nothing owed, or `turnend` is not past `noticeowed`). A worker
  stopped on a question or a permission is asking: it waits, and sends nothing for that stop. Table-test every row,
  including a new worker at its prompt after `SessionStart` (turnend 0: none) and a parent tab with no roster row
  (wait, never orphan).
- **The pass** (`wshserver_workernotice.go`, `notifyWorkerParents(ctx)`, replacing Task 1's stub): read the roster
  once. For each row with a `ParentTab` and a block whose `agent:noticeowed` > 0, build the facts and act. Parent
  presence is the tab's existence (`wstore.DBGet[*waveobj.Tab]`), read only when the roster has no row for it; a
  roster-absent parent whose tab exists is held with backoff as `holdAbsentOrigin` holds a run. Send:
  `deliverAgentMessage(parent.blockId, agentworker.NoticeLine(...))`. Wake: `originWake(ctx, parentRow, line, false)`,
  and on failure hold that worker for `originWakeRetry` as origins are held. Then clear `agent:noticeowed`, set
  `agent:noticets`, and sleep the worker at once the person's way (the plan's call above):
  `sleepAfterCompaction(ctx, row, false, now)`, then `sleepAgent(ctx, row, false)` when it returns nil. A refusal is
  logged, and the 5-minute rule takes the worker later. Orphan: set `agent:orphants` = now and `agent:orphanline` =
  the first line of its last answer (the reader `wsh agents read` uses), clear `agent:noticeowed`, and sleep the
  worker the same way. A clear that fails holds the worker out of later passes, so a notice is never sent twice (as
  `stampOrigin`). Seams for every call outside the roster.
- **agentsleep:** `Candidate` gains `Worker bool` (has a parent), `WorkersRunning bool` (a row whose `ParentTab` is
  this tab is working or asking) and `BrainstormReading bool`. `canSleep` is false with `WorkersRunning` or
  `BrainstormReading`. `due` uses `WorkerIdle` for a worker. `Pick` still sleeps due workers when `!s.Enabled` (the
  plan's call above). `Blocker` names "workers it started are still running" and "a brainstorm check is still
  reading". The loop (`wshserver_agentsleeploop.go`) fills the three facts. Two places keep a worker's sleep when
  the setting is off, both changed: `tick`'s early branch (`:382-391`), which today Forgets every idle and CPU clock
  and returns before the roster when `!s.Enabled`, must go on to the roster when any worker is live and Forget only
  the clocks of non-workers; and the `sleepFacts` line (~447) computes the sleep facts for a worker whatever
  `s.Enabled` says. With the setting off, only workers are candidates.

Acceptance: `go test ./pkg/agentworker -run 'TestDecideNotice'`,
`go test ./pkg/agentsleep -run 'TestWorker|TestBrainstormReading|TestWorkersRunning'`,
`go test ./pkg/brainstormcheck -run 'TestSessionReading'`, and
`go test ./pkg/wshrpc/wshserver -run 'TestNotifyWorkerParents|TestAgentsSendMarksNoticeOwed|TestNoteWorkerTurnEnd|TestFailBrainstormSettlesWorker|TestSleepLoopWorker'`
pass. The wshserver tests cover: notice held while the parent works and sent on the next pass, never sent twice
after a failed clear, a sleeping parent woken (and with wakeorigin off, left asleep with the notice waiting), a
person-typed turn sends nothing, a new worker idle at its prompt before its first turn sends nothing, a parent tab
with no roster row holds the notice and is not orphaned, the orphan mark when the tab is gone, a brainstorm read
holding the notice, the at-once sleep going through `sleepAfterCompaction` first, and (`TestSleepLoopWorker`) a
worker idle 5 minutes slept with the sleep setting off while a non-worker is not.

### Task 6: Closing, the hour close, orphan items, workrefs
**Depends on:** Task 1 (its meta keys, RPC stubs, `closeRestedWorkers` stub and registered `agentsCloseCmd`), Task 3 (sets the wcore.AgentTabCloseHook it adds)
**Model:** sonnet
**Files:** `cmd/wsh/cmd/wshcmd-agentsclose.go`, `pkg/wshrpc/wshserver/wshserver_agentclose.go`, `pkg/wshrpc/wshserver/wshserver_agentclose_test.go`, `pkg/agentworker/close.go`, `pkg/agentworker/close_test.go`, `pkg/jarvisstate/effortlink.go`, `pkg/jarvisstate/effortlink_test.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_test.go`

Spec "Sleep, RAM and closing" (the close half), "Orphans" (the item), "A closed worker leaves its chunk".
`pkg/agentworker` stays pure (Task 1's import rule): nothing here makes it import `jarvisstate`, `jarvis` or `wstore`.

- **`wsh agents close <tab>`** in `wshcmd-agentsclose.go` (registered by Task 1): calls `AgentsCloseCommand` and
  prints `closed worker <tab>`. Server: resolve the tab and the caller (`FromORef`); refuse a tab whose
  `agent:parenttab` is not the caller's tab ("not a worker you started"), and a working or asking one. Close through
  `wcore.DeleteTab` (it broadcasts after Task 3). `agentworker.CloseBlocker(...)` holds the pure rule.
- **Hour close:** `closeRestedWorkers(ctx)`, replacing Task 1's stub (its call in `wshserver_runqueue.go` is already
  there). Spec: "asleep for an hour after its notice was delivered, with no message since".
  `agentworker.DueClose(f CloseFacts, now time.Time) bool` holds the pure rule, from block meta: asleep
  (`agent:sleeping` > 0), `agent:noticets` > 0, the sleep began at or after the notice (`agent:sleeping >=
  agent:noticets`), the sleep is at least `CloseAfter` old (`now - agent:sleeping`, never the notice's age), no turn
  ended since the notice (`agent:turnend <= agent:noticets`: any message, the composer's included, opens a turn that
  Task 5 stamps), no `agent:noticeowed`, and no `agent:orphants`. Rows: a worker the person woke at +55 min and that
  re-slept with no turn is closed an hour after its new sleep, not at +60; one that took a typed turn is never
  closed by this rule; a fresh at-once sleep closes at +60.
- **Workrefs:** `jarvisstate.DetachAgentEverywhere(ctx, tabId) error` beside `DetachRunEverywhere`. It matches an
  `agent:` workref whose id is the tab id or a prefix of it at least 8 long (the short form `wsh agents list` prints),
  and detaches it with `detachWork`. The chunk keeps its status. The hook lives in `wshserver_agentclose.go`, not in
  `pkg/agentworker` (which `jarvis` imports, while `jarvisstate` imports `jarvis`: a cycle):
  `onAgentTabClose(ctx, tabId)` reads the tab's `agent:parenttab` and, for a worker tab only, calls
  `jarvisstate.DetachAgentEverywhere`, logging a failure. Set it in that file's `init()` as
  `wcore.AgentTabCloseHook = onAgentTabClose`, as `orchestrate/outcome.go:21` sets `WorkerTabCloseHook` at init.
- **Orphan item:** `AttentionWorkerOrphan = "worker-orphan"` in `attention.go`; `AttentionInput.OrphanWorkers
  []OrphanWorker{TabId, Name, Line string; Since int64}`, which `GatherAttention` reads from the tabs whose agent block
  has `agent:orphants` > 0. Item: `Key "worker-orphan:<tab>"`, `ORef "tab:<tab>"`, `Source` the worker's name,
  `Text "Its parent ended: <line>"`, `Action "Acknowledge"`, `WaitingSince` the orphan time.
  `AgentsAckOrphanCommand` clears `agent:orphants` and `agent:orphanline`.
- Tests: close refused for another agent's worker and for a working one; close of an idle worker deletes the tab;
  `DueClose` rows above; `DetachAgentEverywhere` with a full and a short id, chunk status kept; `onAgentTabClose`
  detaches for a worker tab and does nothing for a plain one; the orphan item built and gone after ack.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestAgentsClose|TestCloseRestedWorkers|TestAgentsAckOrphan|TestOnAgentTabClose'`,
`go test ./pkg/agentworker -run 'TestCloseBlocker|TestDueClose'`, `go test ./pkg/jarvisstate -run 'TestDetachAgentEverywhere'`
and `go test ./pkg/jarvis -run 'TestWorkerOrphanItem'` pass.

### Task 7: The tree nests workers; the orphan item in the cockpit
**Depends on:** Task 1 (uses the generated ParentTab field, meta keys and AgentsAckOrphanCommand)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/liveagents.ts`, `frontend/app/view/agents/session-models/sessionsidebarmodel.ts`, `frontend/app/view/agents/runlineage.ts`, `frontend/app/view/agents/runlineage.test.ts`, `frontend/app/view/agents/agenttreemodel.test.ts`, `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/palette-needs.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/notifyevents.ts`, `frontend/app/view/jarvis/petpeekmodel.ts`, `frontend/app/view/jarvis/petpeek.tsx`, `scripts/cdp/scenarios-run-nesting.mjs`, `scripts/cdp/scenarios-agent-workers.mjs`, `scripts/cdp/scenarios.mjs`

Spec "Where it shows" and the orphan item.

- `agent:parenttab` reaches `AgentVM.parentTabId` the way `session:forkof` reaches `forkOf`: the sidebar model reads
  the tab meta, the live row carries it, and `agentVMFromInput` sets it.
- `lineageOf` (`runlineage.ts:172`): an agent with no `runId` and a `parentTabId` gets `origins[a.id] = parentTabId`.
  `buildAgentTree` needs no change: a worker is one more origin, and the loop and gone-origin rules apply as they are.
  Tests: a worker under its parent, a worker's worker two levels in, a worker whose parent is gone at the top, a loop
  of parents at the top.
- Attention: add `worker-orphan` to every kind map (`command-palette.tsx`, `palette-needs.ts` (an unlisted kind lands
  in Blocked there), `sidecarneeds.ts`, `needsyoustripmodel.ts`, `notifyevents.ts`, `petpeekmodel.ts`,
  `petpeek.tsx`; grep `"run-land-held"` and `"chunk-due"` for any other), with the label "Worker's parent ended". `attentionAct` returns
  `{ label: "Acknowledge", kind: "ack-orphan" }` for it (the label and kind unions grow). The places that run acts
  (`attentionrun.ts`, `briefingmodel.ts`, `petacts.ts`, found by grepping `"ack-run"`) call
  `RpcApi.AgentsAckOrphanCommand` with the tab from the item's oref. Test in `attentionact.test.ts`.
- **Scenarios** (the run's Final runs them):
  - `run-nesting` gains step 3: two dev-mock roster rows with `parentTabId`, a worker under the starter one level in
    (28px guide) and that worker's worker two levels in (45px). Update the header comment's step list.
  - New `scenarios-agent-workers.mjs` (`agent-workers`), registered in `scenarios.mjs` beside
    `runNestingScenarios`: a real fixture tab whose terminal block has no controller (as `later-section` makes its
    live agent). Its block meta gets `agent:orphants` and `agent:orphanline`, and the tab's `session:label` names it.
    Step 1: the Brief's Waiting list shows the `worker-orphan` row with its line and Acknowledge. Step 2: Acknowledge
    clears it on the server, and the row leaves. Step 3: the row's open goes to the worker's tab. Clean up the tab
    at the end.

Acceptance: `npx vitest run frontend/app/view/agents/runlineage.test.ts frontend/app/view/agents/agenttreemodel.test.ts frontend/app/view/jarvis/attentionact.test.ts`
passes. The run's Final shows `run-nesting` step 3 (worker and worker's worker nested) and `agent-workers` steps 1–3
(the orphan item, its Acknowledge, its open).

### Task 8: Docs, skill line, changelog, hand checks
**Depends on:** Task 2 (its hand check covers the block-start race it fixes), Task 4 (documents the start and its refusals), Task 5 (documents the notice and sleep), Task 6 (documents the close, the hour close and the orphan item it builds), Task 7 (documents the nesting and the item's Acknowledge it draws)
**Model:** sonnet
**Chunk:** Agent workers and orphans, every spawn through the Token burn gate
**Files:** `skills/runs/SKILL.md`, `docs/guide/agent.md`, `docs/guide/settings.md`, `docs/open-issues.md`, `CHANGELOG.md`, `docs/hand-checks.md`, `docs/keyboard-shortcuts.md`

Spec "Docs and changelog" and "Discovery".

- `skills/runs/SKILL.md`: in the `wsh agents` list, one neutral line each for `wsh agents start "<prompt>"` (a worker
  in its own tab under you; you hear one line when it is idle after your turn; `wsh agents read` for its answer) and
  `wsh agents close <tab>`. Give no advice on when to start one. Edit only this source, never the vault or
  `~/.claude/skills` copies.
- `docs/guide/agent.md`: a Workers section: start, the gate, nesting, the notice, sleep after 5 minutes and at
  once after a notice, closing and the hour close, orphans and their item, refusals (run agents, memory,
  permission). `docs/guide/settings.md`: the "Agents started together" row counts workers; the `runs:wakeorigin`
  row says it also wakes a sleeping parent for its worker's notice.
- `docs/open-issues.md`: the 11-25 "Kael sync 11-25, owner decision" line says the decline was reversed on
  2026-12-05 for the conductor, and how each objection is met (gate, sleep, no new launch path).
- `CHANGELOG.md` under `Added` in the top section: "An agent can start a worker, a real agent in its own tab nested
  under it, which it hands turns to and hears back from; each start asks the Token burn gate." Not `<!-- big -->`.
- `docs/hand-checks.md`, `- [ ] (arcterm) …` lines: a real claude agent runs `wsh agents start`; a burst of three
  starts brings the Token burn card; the worker nests, its notice arrives, it sleeps, a `wsh agents send` wakes it;
  closing the parent's tab mid-turn gives the orphan item; two quick sends to a sleeping worker start one process
  (the block-start race).
- `docs/keyboard-shortcuts.md` is listed only in case a binding changes; leave it untouched if none does.

Acceptance: `go test ./skills -run 'TestShippedSkills'` passes (it checks the shipped skill files), and
`node -e "process.exit(require('fs').readFileSync('CHANGELOG.md','utf8').includes('start a worker')?0:1)"` exits 0.
