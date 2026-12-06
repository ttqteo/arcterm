# Kael sync 12-04, chunk 16 (2 of 3): Pause, the check-in, usage limits, the cards, and where it shows

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md` (every decision is there; spec 1, `docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md`, landed at f1db486 and is what this builds on; the fork's code is a reference to read, never to merge: `git show 902eb174b:<path>`)
**Verify:** `node scripts/verify.mjs ./pkg/conductor/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/conductor/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/effortstore/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/... && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-band conductor-waiting conductor-card`

Principles for every worker: build on what spec 1 landed (`pkg/conductor`, `wshserver_conductor*.go`, the
`EffortConductor` record) and on `main`'s parts the spec names. Never port the fork's package shape (no
`pkg/effortauto`, no state field, no transition table): what the conductor is doing reads off the record's fields
(`conductor.Phase`). Simple and direct, no abstraction for one caller. Errors are handled at the boundary and never
swallowed: a refusal is an `EC-…:` string that says why and what to do, as spec 1's are (`wshserver_conductor.go`).
Pure decisions go in `pkg/conductor` (stdlib and `waveobj` only) with table tests. Side effects (the store, the roster,
the line queue) stay in `pkg/wshrpc/wshserver` behind `var` seams the tests replace, as `wshserver_conductorlines.go`
does. Never hand-edit generated files: change the Go definition and run `task generate`. Go tests on Windows need
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. An agent of this run runs no CDP: each UI task writes its
scenario and checks it with `node --check`; the Final runs it.

Facts about `main` the spec left open, and the calls this plan makes (the final verifier reads them as part of the
spec; Task 11 updates the spec's lines to match):

- **The review item and its Merge move to spec 3's plan.** The branch landing is refused until spec 3
  (`EC-CONDUCTOR-LANDING`), so no initiative can reach `initiative-review` here, and its Merge needs spec 3's
  `EffortMergeCommand`. This plan builds three kinds: `initiative-checkin`, `initiative-done`, `initiative-paused`.
  Spec 3's plan adds `initiative-review` on the same code (`attentioninitiative.go`, the kind maps, `attentionact.ts`).
- **Four fields join the record** (`waveobj.EffortConductor`, `wtype.go:957`): `UsageUntil int64` (unix ms; starts are
  refused before it), `Report string` (the final report's text, capped at 20 kB), `Planned []string` (the labels the
  baseline counted, so the check-in names what was added since), and `Stopped bool` (the person chose Stop at the
  check-in: starts stay refused until the conductor finishes, so a Stop cannot be overlooked mid-turn any more than a
  pause can). `PausedTs`, `CheckIn` and `Finished` were declared by spec 1.
- **What counts toward the check-in:** `conductor.ChunkTotal`, the chunks that are not skipped, not proposed and not
  saved for later (`Later`). The hand-off's baseline uses the same function (it counted "not skipped" in spec 1), so
  the two numbers are one count. The check is made in `EffortMutateCommand`'s store update (`wshserver_effort.go:160`),
  after the ops apply, for any op, so an accepted proposal counts as well as an added chunk. It sends no line: the
  conductor meets the refusal at its next start.
- **The brakes are the person's.** `EffortConductorActCommand` refuses a call whose source block is the conductor's
  tab or one of its workers (the same parent walk as the start check): the conductor cannot lift its own pause.
- **Who may finish:** `EffortFinishCommand` is refused unless its source block is in the conductor's own tab, and
  before the hand-off. Finishing clears `PausedTs`, `CheckIn` and `Stopped`. On the main landing the initiative stays
  `active` until the person's Acknowledge on the done item sets it `done` (spec: "as main closes any initiative").
- **Usage limits:** `noteUsageLimit` (`wshserver_runlimit.go:55`) learns two more things. A block of a conductor's tab
  that hits the limit sets `UsageUntil` from `runpause.LimitResumeAt`; it is in no run, so `limitOwnerRun` is false
  for it today. A run it pauses whose top run's `OriginTabId` is a conductor's tab, or a tab under one, sets the same.
  `notifyConductors` clears a `UsageUntil` that has passed and queues `initiative: usage limit reset`, and sends no
  lines to a conductor while its `UsageUntil` is ahead (its turn would hit the same limit).
- **The parent walk:** a tab is under a conductor when it is the conductor's tab or its `agent:parenttab` chain
  reaches one within 8 steps (spec). A chain that is longer, loops, or names a tab that is gone is not under one.
- **The row's word** comes from `conductor.Phase` through the effort summary (`jarvisstate.go:302`), which gains
  `conductor: {phase, landing, note}`. Words: kickoff, auto (driving), paused, check-in, stopping, done (finished).
  `note` is the newest chunk note whose `Session` is `agent:<conductor tab>`.
- **Fixtures for the Final:** a dev-only `EffortConductorSeedCommand` sets or clears an initiative's `Conductor`
  record, refused outside the dev app as `SessionIdeasSeedCommand` is (`wshserver_sessionideas.go:301`). The scenarios
  seed real initiatives with it, so the check-in's Keep going and the band's Pause change the server's record and the
  scenario reads it back.
- **The paused item's "what is live"** counts the runs still working whose `OriginTabId` is the conductor's tab (the
  attention input has the runs). Workers are not in the attention input; the band shows them from the roster.
- **The agent card** is `AgentRow` (`agentrow.tsx`, drawn by `cockpitsurface.tsx`). Its line reads
  `Conductor: <initiative title>` plus the word when paused, check-in or stopping, from `session:conductor` on the tab
  (a new `conductor` flag on the roster row) and the initiative's summary.

### Task 1: Interfaces: the record's fields, the RPC types, the seed door, stubs and the scenario modules
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `pkg/effortstore/effortstore.go`, `pkg/effortstore/effortstore_test.go`, `pkg/wshrpc/wshrpctypes_effort.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductoract.go`, `pkg/wshrpc/wshserver/wshserver_conductorseed.go`, `pkg/wshrpc/wshserver/wshserver_conductorseed_test.go`, `pkg/conductor/conductor.go`, `pkg/conductor/conductor_test.go`, `cmd/wsh/cmd/wshcmd-effortconductor.go`, `scripts/cdp/scenarios-conductor-band.mjs`, `scripts/cdp/scenarios-conductor-waiting.mjs`, `scripts/cdp/scenarios-conductor-card.mjs`, `scripts/cdp/scenarios.mjs`

Lands every name the other tasks share, so each later task owns its own files.

- `wtype.go` `EffortConductor` (`:957`): add, each with a comment, `UsageUntil int64 \`json:"usageuntil,omitempty"\``,
  `Report string \`json:"report,omitempty"\``, `Planned []string \`json:"planned,omitempty"\``,
  `Stopped bool \`json:"stopped,omitempty"\``. Rewrite the comment on `PausedTs`/`CheckIn`/`Finished` (they are read
  now). No migration: an effort is a JSON file.
- `effortstore.clone` and `cloneConductor` (`wshserver_conductor.go:197`) deep-copy `Planned`; extend the clone test.
- `wshrpctypes_effort.go`, in `EffortCommands`, with doc comments:
  - `EffortConductorActCommand(ctx, CommandEffortConductorActData) error`, data `{EffortOID, Action, SourceBlock string}`;
    actions are constants in `pkg/conductor`: `pause`, `resume`, `keep-going`, `stop`, `ack`.
  - `EffortFinishCommand(ctx, CommandEffortFinishData) error`, data `{EffortOID, Report, SourceBlock string}` (the
    report's text, read from the file by the CLI).
  - `EffortConductorSeedCommand(ctx, CommandEffortConductorSeedData) error`, data
    `{EffortOID string; Conductor *waveobj.EffortConductor}` ("the dev app's fixture door").
  - `EffortSummary` (`:266`) gains `Conductor *EffortConductorSummary \`json:"conductor,omitempty"\``, type
    `EffortConductorSummary{Phase, Landing, Tab, Note string}` (filled by Task 8).
- `wshserver_conductoract.go`: `EffortConductorActCommand` and `EffortFinishCommand` returning
  `errors.New("not implemented")` (Task 4 fills them).
- `wshserver_conductorseed.go`: `EffortConductorSeedCommand`, real: refused unless `wavebase.IsDevMode() ||
  wavebase.IsDevApp()` ("effortconductorseed is for the dev app only"); `effortstore.Update` sets `Conductor` to a
  clone of the data's (nil clears it). Test: the refusal outside dev mode (the test process is not the dev app, so the
  refusal is what it can show; read `wavebase` for a test seam before adding one) and, with a seam forcing dev mode,
  the record set and cleared.
- `pkg/conductor/conductor.go`: the action constants (`ActPause`, `ActResume`, `ActKeepGoing`, `ActStop`, `ActAck`);
  `PhaseStopping = "stopping"`, and `Phase` reads it after `PhaseFinished`, before driving (`Stopped`); test.
- `wshcmd-effortconductor.go`: register `effortConductorCmd` (`conductor <effort> <pause|resume|keep-going|stop|ack>`)
  and `effortFinishCmd` (`finish <effort> --report <file>`), RunE `not implemented` (Task 4 fills them).
- `scenarios-conductor-band.mjs`, `scenarios-conductor-waiting.mjs`, `scenarios-conductor-card.mjs`:
  `export default function (kit) { return []; }` each; `scenarios.mjs` imports them beside
  `scenarios-conductor-start.mjs` (`:163`) and spreads them into `SCENARIOS` with `JARVIS_KIT`, as it does
  `conductorStartScenarios`. Tasks 7, 8 and 9 fill them.
- Run `task generate`.

Acceptance: `go build ./...`; `go test ./pkg/conductor -run 'TestPhase'`; `go test ./pkg/effortstore -run 'Clone'`;
`go test ./pkg/wshrpc/wshserver -run 'TestEffortConductorSeed'`; `node --check` on the three scenario files.

### Task 2: The brakes, pure: the start check, the count, the acts and the lines
**Depends on:** Task 1 (adds to its `pkg/conductor/conductor.go` constants and phase)
**Model:** sonnet
**Files:** `pkg/conductor/brakes.go`, `pkg/conductor/brakes_test.go`

Spec "Arc holds the brakes" and "Finishing". Reference: `git show 902eb174b:pkg/effortauto/effortauto.go` (`Apply`,
`NoteChunks`, `GateStart`).

- `StartBlocked(c *waveobj.EffortConductor, nowMs int64) error`: nil when `c` is nil, in its kickoff, or finished.
  Otherwise, in this order: `PausedTs > 0` → `EC-CONDUCTOR-PAUSED: initiative <oid> is paused, so nothing new starts;
  live runs and workers finish. The person resumes it (Resume on the initiative or in Waiting)`; `CheckIn` →
  `EC-CONDUCTOR-CHECKIN: the initiative has grown to twice the chunks planned; it waits for the person's check-in
  (Keep going or Stop) before anything new starts`; `Stopped` → `EC-CONDUCTOR-STOPPED: the person chose Stop at the
  check-in; start nothing, let live work finish, then finish (wsh effort finish)`; `UsageUntil > nowMs` →
  `EC-CONDUCTOR-USAGE: the account's usage limit is reached; starts resume after <local time>`. The oid is a parameter:
  `StartBlocked(effortOID string, c, nowMs)`.
- `ChunkTotal(chunks []waveobj.EffortChunk) (labels []string)`: the chunks not skipped, not proposed, not `Later`, in
  plan order.
- `NoteChunks(c, chunks) bool`: true (and sets `CheckIn`) when the conductor is handed off, not finished, not already
  at its check-in, `Baseline > 0`, and `len(ChunkTotal) >= 2*Baseline`. Table test at exactly 2×, one below, a
  proposed and a later chunk not counting, a skipped one not counting.
- `Added(c, chunks) []string`: the counted labels not in `Planned`; nil when `Planned` is nil (a hand-off before this
  spec).
- `Act(c *waveobj.EffortConductor, action string, chunks []waveobj.EffortChunk, nowMs int64) (line string, err error)`,
  on the record in place, each refusal an `EC-CONDUCTOR-ACT:` string naming the state it found:
  - `pause`: refused in the kickoff, when finished, when already paused; sets `PausedTs`. No line.
  - `resume`: refused when not paused; clears it; line `initiative: resumed`.
  - `keep-going`: refused when not at the check-in; `Planned` = `ChunkTotal`, `Baseline` = its length, clears `CheckIn`;
    line `initiative: check-in: keep going`.
  - `stop`: refused when not at the check-in; clears `CheckIn`, sets `Stopped`; line `initiative: check-in: stop`.
  - `ack`: refused unless finished with landing `main`; clears `PausedTs`, `CheckIn`, `Stopped`, `UsageUntil`. No line
    (the caller sets the initiative `done`).
- `Finish(c, report string) error`: refused before the hand-off (`EC-CONDUCTOR-FINISH`) and when already finished;
  sets `Finished`, `Report` cut to 20 kB on a rune boundary with "… (cut at 20 kB)" appended, clears `PausedTs`,
  `CheckIn`, `Stopped`. `FirstLine(report) string`: the first non-empty line, trimmed, at most 200 runes.
- Line builders beside spec 1's: `Resumed()`, `CheckInKeepGoing()`, `CheckInStop()`, `UsageLimitReset()`, each
  `LinePrefix + …` with the spec's wording.

Acceptance: `go test ./pkg/conductor -run 'TestStartBlocked|TestChunkTotal|TestNoteChunks|TestAdded|TestAct|TestFinish|TestFirstLine|TestBrakeLines'` passes.

### Task 3: Arc refuses starts under the brakes, and counts the chunks
**Depends on:** Task 2 (calls `StartBlocked`, `ChunkTotal`, `NoteChunks`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductorbrakes.go`, `pkg/wshrpc/wshserver/wshserver_conductorbrakes_test.go`, `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentstart_test.go`, `pkg/wshrpc/wshserver/wshserver_effort.go`, `pkg/wshrpc/wshserver/wshserver_effort_test.go`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductor_test.go`

Spec "Arc holds the brakes".

- `wshserver_conductorbrakes.go`:
  - `conductorAbove(ctx, tabId string) (effortOID string, ok bool, err error)`: the tab itself, then its
    `agent:parenttab` chain (`waveobj.MetaKey_AgentParentTab`), at most 8 tabs read, stopping at the first whose meta
    `conductor.IsConductorTab` accepts. A gone tab, a loop or a chain past 8 is not under one (ok false, no error); a
    store error is returned.
  - `refuseBrakedStart(ctx, tabId string) error`: `conductorAbove`, then the initiative's record
    (`effortstore.Get`), then `conductor.StartBlocked(oid, e.Conductor, now)`. `now` is a `var` seam. An initiative
    that is gone refuses nothing.
- `createRun` (`wshserver_runs.go:486`): call `refuseBrakedStart(ctx, data.OriginTabId)` right after
  `applyConductorOrigin`, when the origin is set. Tests in `wshserver_runs_conductor_test.go`: a run from the
  conductor and from a worker two levels down is refused while paused, at the check-in, stopped and before
  `UsageUntil`; allowed after resume and after `UsageUntil`.
- `AgentsStartCommand` (`wshserver_agentstart.go:199`): after `loadStartParent`, `refuseBrakedStart(ctx,
  parent.tab.OID)`, before any worktree or spawn. Test: a paused conductor's and its worker's start refused with
  `EC-CONDUCTOR-PAUSED`, nothing spawned.
- `EffortMutateCommand` (`wshserver_effort.go:160`): inside the `effortstore.Update` closure, after
  `ApplyEffortOpsAs`, `conductor.NoteChunks(e.Conductor, e.Chunks)` when `e.Conductor != nil`. Test: adding the chunk
  that reaches 2× sets `CheckIn` on the stored record; accepting a proposal that reaches it does too.
- `EffortHandoffCommand` (`wshserver_conductor.go:225`): the baseline is `conductor.ChunkTotal(e.Chunks)`; set
  `Planned` to those labels and `Baseline` to their count. The "no chunk" refusal reads the same count. Update its
  tests (a proposed or later chunk does not count).

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestConductorAbove|TestRefuseBrakedStart|TestCreateRunConductor|TestAgentsStartBraked|TestEffortMutateCheckIn|TestEffortHandoff'` passes.

### Task 4: The person's acts and the conductor's finish
**Depends on:** Task 2 (calls `Act`, `Finish`), Task 3 (uses `conductorAbove` from its `wshserver_conductorbrakes.go`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductoract.go`, `pkg/wshrpc/wshserver/wshserver_conductoract_test.go`, `cmd/wsh/cmd/wshcmd-effortconductor.go`, `cmd/wsh/cmd/wshcmd-effortconductor_test.go`

Spec "Arc holds the brakes" (Resume, Keep going, Stop) and "Finishing".

- `EffortConductorActCommand`: a source block whose tab is under a conductor (`conductorAbove` on the block's tab) is
  refused (`EC-CONDUCTOR-ACT: the brakes are the person's; a conductor or its worker cannot <action> them`). Otherwise
  one `effortstore.Update` applies `conductor.Act`; an `ack` also sets the initiative's `Status` to `done`, in the same
  update. A returned line is queued after the update with spec 1's `queueConductorLine`. No conductor →
  `EC-NO-CONDUCTOR` as spec 1 words it.
- `EffortFinishCommand`: refused unless the source block's tab is the record's `Tab`
  (`EC-CONDUCTOR-FINISH: only the initiative's conductor finishes it, from its own terminal`); then `conductor.Finish`
  in one update.
- CLI (`wshcmd-effortconductor.go`, as spec 1's `effortAutoCmd` is written): `wsh effort conductor <effort> <action>`
  sends the action with `SourceBlock` from the terminal's block (as `wsh effort chunk add` does), prints one line saying
  what changed; `wsh effort finish <effort> --report <file>` reads the file (an empty or missing file is refused before
  the call) and sends its text. Tests for the argument checks.
- Tests (`wshserver_conductoract_test.go`): each act and its queued line; `ack` setting `done`; the act refused from the
  conductor's tab and from its worker; finish refused from another tab, accepted from the conductor's, the report cut
  at 20 kB.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestEffortConductorAct|TestEffortFinish'` and
`go test ./cmd/wsh/cmd -run 'TestEffortConductorCmd|TestEffortFinishCmd'` pass.

### Task 5: Usage limits stop the conductor's starts until the reset
**Depends on:** Task 2 (calls `UsageLimitReset`), Task 3 (uses `conductorAbove`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_runlimit.go`, `pkg/wshrpc/wshserver/wshserver_runlimit_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines_test.go`

Spec "Usage limits".

- `noteUsageLimit` (`wshserver_runlimit.go:55`): inside its goroutine, before `limitOwnerRun`, find the block's tab; when
  `conductorAbove` says it is a conductor's tab (the conductor itself hit the limit), set that initiative's
  `UsageUntil` to `runpause.LimitResumeAt(limitQuota(ctx), now)` and return. After a run is paused, when the top run's
  `OriginTabId` is under a conductor, set the same. A later `UsageUntil` replaces an earlier one, never the reverse.
  Both writes go through one seam `setConductorUsage(ctx, effortOID string, untilMs int64) error` the tests replace.
- `notifyConductors` (`wshserver_conductorlines.go:46`): per initiative, before the owed-lines check, a `UsageUntil`
  that has passed is cleared and `conductor.UsageLimitReset()` queued (one update, then the queue); a `UsageUntil`
  still ahead skips the initiative's sends this pass. The clock is the existing seams' style (a `var`).
- Tests: the conductor's own StopFailure sets `UsageUntil`; a run paused By_Limit whose origin is a conductor's worker
  sets it; a run of a tab with no conductor above sets nothing; the pass clears a passed one and queues the line once;
  no send while it is ahead.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestNoteUsageLimit|TestNotifyConductors'` passes.

### Task 6: The cards: three attention kinds
**Depends on:** Task 2 (uses `Added`, `ChunkTotal`, `FirstLine`, `Phase`)
**Model:** sonnet
**Files:** `pkg/jarvis/attentioninitiative.go`, `pkg/jarvis/attentioninitiative_test.go`, `pkg/jarvis/attention.go`

Spec "Cards: attention items". Reference: `git show 902eb174b:pkg/jarvis/attentioninitiative.go`.

- `attentioninitiative.go`: constants `AttentionInitiativeCheckIn = "initiative-checkin"`,
  `AttentionInitiativeDone = "initiative-done"`, `AttentionInitiativePaused = "initiative-paused"`, and
  `initiativeItems(efforts []*waveobj.Effort, channels []AttentionChannel) []wshrpc.AttentionItem` for initiatives with a
  `Conductor` (skip archived). Every item: `Source` = the initiative's title, `ORef` = `effort:<oid>`, `EffortOID`.
  - check-in (`CheckIn`): Key `initiative-checkin:<oid>:<baseline>`, Action `Decide`, Text `<total> chunks, twice the
    <baseline> planned`, Why `Added since the hand-off: <labels>. Keep going plans on from <total>; Stop has the
    conductor finish.` (the labels part left out when `Added` is nil), WaitingSince the newest chunk's `UpdatedTs`.
  - done (`Finished` and landing `main`): Key `initiative-done:<oid>`, Action `Acknowledge`, Text
    `conductor.FirstLine(Report)` (else "The conductor finished"), Why `Acknowledge closes the initiative; its report
    is on the initiative.`
  - paused (`PausedTs`): Key `initiative-paused:<oid>`, Action `Resume`, Text `Paused`, Why naming the runs still
    working whose `OriginTabId` is the conductor's tab (`1 run still working` / `nothing live`), WaitingSince
    `PausedTs`.
- `attention.go` `BuildAttention` (`:469`): `inits := initiativeItems(in.Efforts, in.Channels)`, sorted with the other
  groups (`:478`) and placed after `queued`, before `plans` (they block the initiative's work, as a queued start
  does). Extend the capacity sum.
- Tests: each kind's fields from a record; none for a conductor in its kickoff or driving; archived skipped; the order
  in `BuildAttention`.

Acceptance: `go test ./pkg/jarvis -run 'TestInitiativeItems|TestBuildAttentionInitiative'` passes.

### Task 7: The cards' buttons, in every list that shows waiting items
**Depends on:** Task 1 (the generated `EffortConductorActCommand` and the registered `conductor-waiting` module)
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/attentionrun.test.ts`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/view/jarvis/petactrun.ts`, `frontend/app/view/jarvis/petpeek.tsx`, `frontend/app/view/jarvis/petpeekmodel.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/palette-needs.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/notifyevents.ts`, `scripts/cdp/scenarios-conductor-waiting.mjs`

Spec "Cards: attention items". Every list that names attention kinds gets the three: grep each file for
`"worker-orphan"` and add the new kinds beside it with their words (labels: "Check-in", "Initiative done",
"Initiative paused"; the palette's group key as the closest existing one does). Also `briefrows.ts`'s kind list, which
Task 8 owns: leave it to Task 8.

- `attentionact.ts`: kinds `conductor-keep-going`, `conductor-resume`, `conductor-ack`, `conductor-stop`; labels
  "Keep going", "Resume", "Acknowledge", "Stop". `attentionAct`: check-in → Keep going, paused → Resume, done →
  Acknowledge, each needing an `effort:` oref. `attentionSecondAct`: check-in → Stop. Tests.
- `attentionrun.ts` `call`: the four call `RpcApi.EffortConductorActCommand({effortoid, action})` with the oid from the
  oref; Stop asks first (`ConfirmModal`, as `confirmRemoveQueued` does: "Stop <initiative>? The conductor starts
  nothing new, lets live work finish, and writes its report."). `attentionDoneText` for each. Tests.
- `petacts.ts` / `petactrun.ts`: the same acts in the creature's peek, as `resume-cleanslate` is wired.
- Scenario `conductor-waiting` (`scenarios-conductor-waiting.mjs`; model: `conductor-start`'s initiatives made with
  `effortcreate` and deleted in teardown). Seed with `effortconductorseed`. Steps:
  1. an initiative at its check-in (baseline 2, four chunks, `Planned` the first two) shows in the Brief's Waiting
     list with its text, the added labels and Keep going;
  2. Keep going clears it: `effortget` reads `checkin` false and `baseline` 4, and the row leaves the list;
  3. a paused initiative shows Resume; pressing it clears `pausedts` on the server;
  4. a finished one on main shows its report's first line and Acknowledge; pressing it sets the status `done`.
  Teardown clears the seeds and deletes the initiatives.

Acceptance: `npx vitest run frontend/app/view/jarvis/attentionact.test.ts frontend/app/view/jarvis/attentionrun.test.ts`
passes; `node --check scripts/cdp/scenarios-conductor-waiting.mjs`; scenario `conductor-waiting` steps 1–4.

### Task 8: Where it shows in Jarvis: the row's word and note, and the band on the opened initiative
**Depends on:** Task 1 (the summary type, the generated `EffortConductorActCommand`, the registered `conductor-band` module), Task 2 (uses `Phase`)
**Model:** sonnet
**Files:** `pkg/jarvisstate/jarvisstate.go`, `pkg/jarvisstate/jarvisstate_test.go`, `frontend/app/view/jarvis/effortmodel.ts`, `frontend/app/view/jarvis/effortmodel.test.ts`, `frontend/app/view/jarvis/briefrows.ts`, `frontend/app/view/jarvis/briefrows.test.ts`, `frontend/app/view/jarvis/conductorband.ts`, `frontend/app/view/jarvis/conductorband.test.ts`, `frontend/app/view/jarvis/conductorband.tsx`, `frontend/app/view/jarvis/inlinetrackerview.tsx`, `scripts/cdp/scenarios-conductor-band.mjs`

Spec "Where it shows", Jarvis. Reference: `git show 902eb174b:frontend/app/view/jarvis/autonomymodel.ts` and
`autonomyband.tsx`. DESIGN.md before styling: the band is a quiet strip over the plan in the initiative's own frame,
tokens only, no new card style.

- `jarvisstate.go` (`:302`): fill `Conductor` on the summary when the effort has one: `Phase` (`conductor.Phase`),
  `Landing`, `Tab`, `Note` (the newest chunk note whose `Session` is `agent:<Tab>`, its text's first line). Test.
- `effortmodel.ts`: `EffortCardModel.conductor?: {phase, landing, tab, note}` from the summary. Test.
- `briefrows.ts` `initiativeLine` (`:215`): with a conductor, a mark before the title (the `kind` slot, "Conductor")
  and the state word from the phase (kickoff, auto, paused, check-in, stopping, done; paused and check-in in the
  asking tone), taking the place of the plain state except `N blocked`, which still wins. The note is the conductor's
  note when it has one, with no `noteLabel`. Add the three kinds to the kind list (`:124`). Tests.
- `conductorband.ts`: `conductorBand(record, roster row | null, chunkTotal)` → `{word, doing, lands, threshold,
  control}`: `doing` the roster row's activity, else its state, else "not running" when the tab is gone; `lands`
  "Lands on main"; `threshold` "Check-in at <2×baseline> chunks (now <total>)"; `control` by phase: driving → Pause,
  paused → Resume, check-in → Keep going and Stop, finished on main → Acknowledge, kickoff and stopping → none. Tests
  for each phase.
- `conductorband.tsx`, mounted at the top of `InitiativeDetail` (`inlinetrackerview.tsx:128`) when the effort has a
  conductor (`data-conductor-band`, `data-conductor-control="<action>"` on each button): the word, the doing line, the
  landing, the threshold, **Go to conductor** (`openAddress` with the agent's tab, `openref.ts`), the control, which
  calls `EffortConductorActCommand` and shows a refusal inline; Stop asks first as Task 7 words it. Finished: the
  report's text, folded to its first lines with a toggle.
- Scenario `conductor-band` (`scenarios-conductor-band.mjs`, `JARVIS_KIT`; seed with `effortconductorseed`). Steps:
  1. a driving initiative's row in the Brief shows the conductor mark, "auto" and the conductor's note;
  2. its opened initiative shows the band: doing, "Lands on main", the threshold, Go to conductor and Pause;
  3. Pause sets `pausedts` on the server (`effortget`), and the band's control becomes Resume and the row's word
     "paused";
  4. a check-in record's band shows Keep going and Stop, and the row's word "check-in";
  5. a finished record's band shows the report's first lines and Acknowledge.
  Teardown clears the seeds and deletes the initiatives.

Acceptance: `go test ./pkg/jarvisstate -run 'TestEffortSummaryConductor'`;
`npx vitest run frontend/app/view/jarvis/conductorband.test.ts frontend/app/view/jarvis/briefrows.test.ts frontend/app/view/jarvis/effortmodel.test.ts`;
`node --check scripts/cdp/scenarios-conductor-band.mjs`; scenario `conductor-band` steps 1–5.

### Task 9: The conductor's agent card says what it is
**Depends on:** Task 1 (the registered `conductor-card` module), Task 8 (reads the card model's `conductor` it adds)
**Model:** sonnet
**Files:** `frontend/app/view/agents/liveagents.ts`, `frontend/app/view/agents/liveagents.test.ts`, `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/agentsviewmodel.test.ts`, `frontend/app/view/agents/agentrow.tsx`, `scripts/cdp/scenarios-conductor-card.mjs`

Spec "Where it shows", Cockpit: no tile, no footer, one line on the card.

- `liveagents.ts`: the roster row reads `session:conductor` into `conductor?: boolean` beside `effortORef`
  (`:82` area). `agentsviewmodel.ts`: `LiveAgentInput.conductor` (`:640`), and a pure
  `conductorLine(input, summaries)` → `"Conductor: <title>"` plus ` · paused`, ` · check-in` or ` · stopping` from the
  summary's phase; "" for any other agent. Tests.
- `agentrow.tsx`: the line under the name (`data-agent-conductor-line`), in the row's quiet secondary text, truncated.
- Scenario `conductor-card` (`scenarios-conductor-card.mjs`; a fixture agent tab as `conductor-start` makes its
  roster fixture, with `session:conductor` and `session:effort` set on the tab, and a seeded record). Steps:
  1. the card reads `Conductor: <title>`;
  2. with the record paused, it reads `Conductor: <title> · paused`.

Acceptance: `npx vitest run frontend/app/view/agents/liveagents.test.ts frontend/app/view/agents/agentsviewmodel.test.ts`;
`node --check scripts/cdp/scenarios-conductor-card.mjs`; scenario `conductor-card` steps 1–2.

### Task 10: The skill learns the brakes and the finish
**Depends on:** Task 3 (the refusals it names), Task 4 (`wsh effort finish`), Task 5 (the usage line)
**Model:** sonnet
**Files:** `skills/conductor/SKILL.md`, `skills/skills_test.go`

- `SKILL.md`: remove every "not in Arc yet" / "With Pause and the check-in" / "does not exist yet" (`:194-195`,
  `:211-214`, `:230-233`). Say: a start refused with `EC-CONDUCTOR-PAUSED`, `-CHECKIN`, `-STOPPED` or `-USAGE` is not
  a failure and not to be retried or worked around: end the turn; the line that lifts it comes (`resumed`,
  `check-in: keep going`, `usage limit reset`). The table's four lines lose their marker. `check-in: stop`: start
  nothing, let live work finish, then finish. Finishing: write the report to a file and run
  `wsh effort finish <effort> --report <file>`; on main the person's Acknowledge closes the initiative; do not set it
  done yourself. Keep the skill's voice and length.
- `skills_test.go`: if it pins skill text, update the pins it breaks; add one that the skill names `wsh effort finish`.

Acceptance: `go test ./skills -run 'TestConductor'` passes.

### Task 11: The guide, the changelog, the hand checks and the spec's lines
**Depends on:** Task 7 (the cards' buttons), Task 8 (the band), Task 9 (the card line), Task 10 (the skill)
**Model:** sonnet
**Files:** `docs/guide/jarvis.md`, `CHANGELOG.md`, `docs/hand-checks.md`, `docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md`

- `docs/guide/jarvis.md`, section "Run autonomously" (`:92`), written in Vietnamese as the section is: Pause and
  Resume (band, Waiting, `wsh effort conductor <effort> pause|resume`), the check-in at twice the planned chunks with
  Keep going and Stop, usage limits, the three cards, the row's word and the band, the card's line, and
  `wsh effort finish`. Rewrite the "Chưa có" line (`:101`) to leave only the initiative branch and Merge.
- `CHANGELOG.md`, top section, `Added`, one line, not big: Pause, the check-in at twice the planned chunks and the
  cards for an autonomous initiative, with its band in Jarvis.
- `docs/hand-checks.md`, under today's date, `(arcterm)` titles, each naming its commit: Pause during a real run lets
  it finish and refuses the conductor's next start, Resume sends `initiative: resumed` and it starts again; the
  check-in raised by a real conductor adding chunks, Keep going and Stop; a real usage-limit stop.
- The spec: update its lines to the calls above (the review kind moved to spec 3; the four fields; what counts; the
  brakes are the person's; who finishes; the seed door).

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
