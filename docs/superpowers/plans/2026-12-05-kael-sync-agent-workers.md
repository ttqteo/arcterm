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
  The notice is due when the worker's status is idle with a status `Ts` later than that time, so a send that has not
  yet started the turn does not read as finished.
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
**Files:** `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentclose.go`, `pkg/agentworker/agentworker.go`, `pkg/agentworker/agentworker_test.go`

Lands every name the other tasks share, so Tasks 4, 5 and 7 run side by side.

- `wtypemeta.go`, with comments in the file's style (`// tab (...)`, `// block (...)`):
  - tab `AgentParentTab string \`json:"agent:parenttab,omitempty"\``: the tab id of the agent that started this worker
    with `wsh agents start`.
  - block `AgentNoticeOwed int64 \`json:"agent:noticeowed,omitempty"\``: when the parent handed the turn the notice is
    owed for (unix ms), 0 when none is owed.
  - block `AgentNoticeTs int64 \`json:"agent:noticets,omitempty"\``: when the last notice reached the parent (unix
    ms), which the hour close reads.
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
  `wshserver_agentclose.go`: the same for `AgentsCloseCommand` and `AgentsAckOrphanCommand`; Task 6 replaces them.
- `pkg/agentworker/agentworker.go` (stdlib, `waveobj` and `wshrpc` only, so `wshserver`, `jarvis` and `agentsleep`
  may all import it): package doc naming the spec; constants `WorkerIdle = 5 * time.Minute`,
  `CloseAfter = time.Hour`, `BurstWindow = 10 * time.Second` (the starts that count as `Earlier`),
  `DefaultWorkerBytes uint64 = 1 << 30`; `ParentOf(tabMeta waveobj.MetaMapType) string`; `PermissionMode` values
  `PermSkip = "skip"`, `PermAsk = "ask"` and `StricterOrEqual(parent, asked string) bool`; and
  `NoticeLine(tabId, name string) string` (the call above, `tabId[:8]`). Doc comments say what each returns.
- `agentworker_test.go`: `ParentOf`, `StricterOrEqual` (skip→ask allowed, ask→skip refused, "" means the parent's),
  `NoticeLine`.
- Run `task generate`.

Acceptance: `go test ./pkg/agentworker -run 'TestParentOf|TestStricterOrEqual|TestNoticeLine'` passes, and
`go build ./...` passes.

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
- A connection that is not up must still return at once: read `run`'s connection branch and keep it asynchronous
  where it waits on a connection today. Then read every caller of `Start` and `ResyncController`
  (`grep -rn "\.Start(ctx\|ResyncController(" pkg cmd`) and list in the commit body any that holds a lock across the
  call. Move a held lock out of the call only if it would now be held for a process start; otherwise leave the
  caller alone.

Acceptance: `go test ./pkg/blockcontroller -run 'TestStartReturnsRunning|TestDestroyDuringStartEndsProcess'` passes.
Add both tests beside the existing ones in `blockcontroller_test.go`, with the start seam the file already uses (or
the fork's test as a model): after `Start` returns, the status is running or done, never init; a destroy between the
start's begin and its process start leaves no adopted process and closes the started one.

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
and `go test ./pkg/orchestrate -run 'TestDeleteLeadTab'` pass.

### Task 4: `wsh agents start`: the gate, the refusals, the shared tab path
**Depends on:** Task 1 (uses its RPC types, meta keys and agentworker API)
**Model:** sonnet
**Files:** `cmd/wsh/cmd/wshcmd-agents.go`, `cmd/wsh/cmd/wshcmd-agentsstart.go`, `cmd/wsh/cmd/wshcmd-agentsstart_test.go`, `cmd/wsh/cmd/wshcmd-tokengate.go`, `pkg/tokengate/tokengate.go`, `pkg/tokengate/tokengate_test.go`, `pkg/jarvis/runexec.go`, `pkg/jarvis/runexec_test.go`, `pkg/agentworker/start.go`, `pkg/agentworker/start_test.go`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentstart_test.go`

Spec "Starting" and "The Token burn gate".

- **wsh side** (`wshcmd-agentsstart.go`, registered in `wshcmd-agents.go`'s `AddCommand`):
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
  5. Open the tab on the quick run's path. Factor `jarvis.SpawnRunWorker` (`runexec.go:368`) so a worker can use it
     through `RunWorkerOptions`: add `AgentWorker bool` and `PermissionMode string`. For an agent worker,
     `makeWorkerBlockMeta` leaves out `ARC_RUN_AGENT` and `cmd:lowpriority`, and `RunWorkerSpecWithOptions` adds the
     skip flag only for `PermSkip` (claude). `--settings` and model args stay as they are. A run's own spawns are
     unchanged, and `runexec_test.go` proves both shapes. The tab meta gets `agent:parenttab` and the parent's
     `session:project`. The block meta gets `agent:noticeowed` = now, since the first prompt is the parent's turn.
     Then `jarvis.StartRunWorker`, and `wps.Broker.SendUpdateEvents` of the collected updates, as
     `spawnRunWorkersWithPrompt` does.
  6. Effort: `runroute` carries none, so `--effort <level>` goes on a claude worker's args as the New Agent dialog
     passes it (`frontend/app/view/agents/launch.ts:53`, `--effort`), through a `RunWorkerOptions.Effort` field. pi
     refuses the flag with a clear error.
- Tests (`wshserver_agentstart_test.go`, with seams for roster, memory, spawn and start): refusal for a lead, a task
  worker, a reviewer (each run-agent mark); a looser permission mode refused; a stricter one accepted; the memory
  refusal leaves no tab; an unknown harness refused; a start stamps `agent:parenttab` and `agent:noticeowed`.
  `wshcmd-agentsstart_test.go`: gate not run → no RPC and a non-zero exit; gate error → started with the stderr line;
  burst count → `Earlier`.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestAgentsStart'`, `go test ./cmd/wsh/cmd -run 'TestAgentsStart'`,
`go test ./pkg/jarvis -run 'TestRunWorkerSpec|TestSpawnRunWorker'`, `go test ./pkg/tokengate -run 'TestWhatWorker'`
and `go test ./pkg/agentworker -run 'TestMemoryRefusal'` pass.

### Task 5: The notice, brainstorm reads, and sleep
**Depends on:** Task 1 (uses its meta keys and agentworker API)
**Model:** sonnet
**Files:** `pkg/agentworker/notice.go`, `pkg/agentworker/notice_test.go`, `pkg/agentsleep/agentsleep.go`, `pkg/agentsleep/agentsleep_test.go`, `pkg/wshrpc/wshserver/wshserver_agentsleeploop.go`, `pkg/wshrpc/wshserver/wshserver_agentsleeploop_test.go`, `pkg/wshrpc/wshserver/wshserver_workernotice.go`, `pkg/wshrpc/wshserver/wshserver_workernotice_test.go`, `pkg/wshrpc/wshserver/wshserver_runqueue.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg_test.go`, `pkg/brainstormcheck/brainstormcheck.go`, `pkg/brainstormcheck/brainstormcheck_test.go`, `pkg/wshrpc/wshserver/wshserver_brainstorm.go`, `pkg/wshrpc/wshserver/wshserver_brainstorm_test.go`

Spec "The notice", "Sleep, RAM and closing" (the sleep half) and "Orphans" (the mark). Reference for the brainstorm
half: `git show 6d7522391`.

- **Roster:** `buildAgentRoster` fills `AgentInfo.ParentTab` from the tab's `agent:parenttab`.
- **Send marks the turn:** in `AgentsSendCommand` (`wshserver_agentmsg.go:378`), after a delivery that succeeded, when
  the target's tab `agent:parenttab` is the sender's tab id, set the target block's `agent:noticeowed` to the send
  time. A send from anyone else, and a turn the person types, mark nothing.
- **brainstormcheck:** `StateReading = "reading"` and `SessionReading(tabMeta) bool`, which reads
  `brainstorm:checkstate` or `brainstorm:judgestate` = reading. `wshserver_brainstorm.go`'s `brainstormReading`
  becomes `brainstormcheck.StateReading`. In `failBrainstormSession`, when the kind has no `failLine` (the builder
  check), call `settleWorker(ctx, s.TabId)` (a var seam): the notice pass looks at that worker on its next run,
  with the reading state already cleared.
- **The pure decision** (`agentworker/notice.go`): `type NoticeFacts struct` (worker: state, status Ts, noticeowed,
  brainstorm reading, own workers working; parent: present, state; wakeorigin on) and
  `DecideNotice(f) NoticeAction`: `NoticeWait` (worker still working or asking, a brainstorm still reading, own
  workers still working, parent working or asking, parent asleep with wakeorigin off), `NoticeSend` (parent awake and
  idle), `NoticeWake` (parent asleep, wakeorigin on), `NoticeOrphan` (parent's tab gone), `NoticeNone` (nothing owed,
  or the status Ts is not past noticeowed). A worker stopped on a question or a permission is asking: it waits, and
  sends nothing for that stop. Table-test every row.
- **The pass** (`wshserver_workernotice.go`, `notifyWorkerParents(ctx)`, called in `wshserver_runqueue.go` right
  after `notifyOrigins(ctx)`): read the roster once. For each row with a `ParentTab` and a block whose
  `agent:noticeowed` > 0, build the facts and act. Send: `deliverAgentMessage(parent.blockId,
  agentworker.NoticeLine(...))`. Wake: `originWake(ctx, parentRow, line, false)`, and on failure hold that worker for
  `originWakeRetry` as origins are held. Then clear `agent:noticeowed`, set `agent:noticets`, and sleep the worker at
  once through `sleepAgent(ctx, row, false)`. A refusal is logged, and the 5-minute rule takes the worker later.
  Orphan: set `agent:orphants` = now and `agent:orphanline` = the first line of its last answer (the reader
  `wsh agents read` uses), clear `agent:noticeowed`, and sleep the worker. A clear that fails holds the worker out
  of later passes, so a notice is never sent twice (as `stampOrigin`). Seams for every call outside the roster.
- **agentsleep:** `Candidate` gains `Worker bool` (has a parent), `WorkersRunning bool` (a row whose `ParentTab` is
  this tab is working or asking) and `BrainstormReading bool`. `canSleep` is false with `WorkersRunning` or
  `BrainstormReading`. `due` uses `WorkerIdle` for a worker. `Pick` still sleeps due workers when `!s.Enabled` (the
  plan's call above). `Blocker` names "workers it started are still running" and "a brainstorm check is still
  reading". The loop (`wshserver_agentsleeploop.go`) fills the three facts, and computes the sleep facts for a worker
  even when the setting is off (the `sleepFacts` line at ~447).

Acceptance: `go test ./pkg/agentworker -run 'TestDecideNotice'`,
`go test ./pkg/agentsleep -run 'TestWorker|TestBrainstormReading|TestWorkersRunning'`,
`go test ./pkg/brainstormcheck -run 'TestSessionReading'`, and
`go test ./pkg/wshrpc/wshserver -run 'TestNotifyWorkerParents|TestAgentsSendMarksNoticeOwed|TestFailBrainstormSettlesWorker|TestSleepLoopWorker'`
pass. The wshserver tests cover: notice held while the parent works and sent on the next pass, never sent twice
after a failed clear, a sleeping parent woken (and with wakeorigin off, left asleep with the notice waiting), a person-typed
turn sends nothing, the orphan mark, a brainstorm read holding the notice.

### Task 6: Closing, the hour close, orphan items, workrefs
**Depends on:** Task 3 (sets the wcore.AgentTabCloseHook it adds), Task 4, Task 5
**Model:** sonnet
**Chunk:** Agent workers and orphans, every spawn through the Token burn gate
**Files:** `cmd/wsh/cmd/wshcmd-agents.go`, `pkg/wshrpc/wshserver/wshserver_agentclose.go`, `pkg/wshrpc/wshserver/wshserver_agentclose_test.go`, `pkg/wshrpc/wshserver/wshserver_runqueue.go`, `pkg/agentworker/close.go`, `pkg/agentworker/close_test.go`, `pkg/jarvisstate/effortlink.go`, `pkg/jarvisstate/effortlink_test.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_test.go`, `cmd/server/main-server.go`

Spec "Sleep, RAM and closing" (the close half), "Orphans" (the item), "A closed worker leaves its chunk".

- **`wsh agents close <tab>`** in `wshcmd-agents.go`: calls `AgentsCloseCommand` and prints `closed worker <tab>`.
  Server: resolve the tab and the caller (`FromORef`); refuse a tab whose `agent:parenttab` is not the caller's tab
  ("not a worker you started"), and a working or asking one. Close through `wcore.DeleteTab` (it broadcasts after
  Task 3). `agentworker.CloseBlocker(...)` holds the pure rule.
- **Hour close:** `closeRestedWorkers(ctx)`, called in `wshserver_runqueue.go` after `notifyWorkerParents`. It
  closes a worker that is asleep, has `agent:noticets` older than `agentworker.CloseAfter`, has no
  `agent:noticeowed`, and has no orphan item open. `agentworker.DueClose(...)` holds the pure rule.
- **Workrefs:** `jarvisstate.DetachAgentEverywhere(ctx, tabId) error` beside `DetachRunEverywhere`. It matches an
  `agent:` workref whose id is the tab id or a prefix of it at least 8 long (the short form `wsh agents list` prints),
  and detaches it with `detachWork`. The chunk keeps its status. `agentworker.OnTabClose` is set as
  `wcore.AgentTabCloseHook` where `main` wires `WorkerTabCloseHook` (`orchestrate/outcome.go:21` sets that one at
  init; set this one at server start in `cmd/server/main-server.go`). It calls `DetachAgentEverywhere` for a worker
  tab only.
- **Orphan item:** `AttentionWorkerOrphan = "worker-orphan"` in `attention.go`; `AttentionInput.OrphanWorkers
  []OrphanWorker{TabId, Name, Line string; Since int64}`, which `GatherAttention` reads from the tabs whose agent block
  has `agent:orphants` > 0. Item: `Key "worker-orphan:<tab>"`, `ORef "tab:<tab>"`, `Source` the worker's name,
  `Text "Its parent ended: <line>"`, `Action "Acknowledge"`, `WaitingSince` the orphan time.
  `AgentsAckOrphanCommand` clears `agent:orphants` and `agent:orphanline`.
- Tests: close refused for another agent's worker and for a working one; close of an idle worker deletes the tab;
  `DueClose` rows; `DetachAgentEverywhere` with a full and a short id, chunk status kept; the orphan item built and
  gone after ack.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestAgentsClose|TestCloseRestedWorkers|TestAgentsAckOrphan'`,
`go test ./pkg/agentworker -run 'TestCloseBlocker|TestDueClose'`, `go test ./pkg/jarvisstate -run 'TestDetachAgentEverywhere'`
and `go test ./pkg/jarvis -run 'TestWorkerOrphanItem'` pass.

### Task 7: The tree nests workers; the orphan item in the cockpit
**Depends on:** Task 1 (uses the generated ParentTab field, meta keys and AgentsAckOrphanCommand)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/liveagents.ts`, `frontend/app/view/agents/session-models/sessionsidebarmodel.ts`, `frontend/app/view/agents/runlineage.ts`, `frontend/app/view/agents/runlineage.test.ts`, `frontend/app/view/agents/agenttreemodel.test.ts`, `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/notifyevents.ts`, `scripts/cdp/scenarios-run-nesting.mjs`, `scripts/cdp/scenarios-agent-workers.mjs`, `scripts/cdp/scenarios.mjs`

Spec "Where it shows" and the orphan item.

- `agent:parenttab` reaches `AgentVM.parentTabId` the way `session:forkof` reaches `forkOf`: the sidebar model reads
  the tab meta, the live row carries it, and `agentVMFromInput` sets it.
- `lineageOf` (`runlineage.ts:172`): an agent with no `runId` and a `parentTabId` gets `origins[a.id] = parentTabId`.
  `buildAgentTree` needs no change: a worker is one more origin, and the loop and gone-origin rules apply as they are.
  Tests: a worker under its parent, a worker's worker two levels in, a worker whose parent is gone at the top, a loop
  of parents at the top.
- Attention: add `worker-orphan` to every kind map (`command-palette.tsx`, `sidecarneeds.ts`,
  `needsyoustripmodel.ts`, `notifyevents.ts`), with the label "Worker's parent ended". `attentionAct` returns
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
**Depends on:** Task 6 (documents the close, the hour close and the orphan item it builds), Task 7 (documents the nesting and the item's Acknowledge it draws)
**Model:** sonnet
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
