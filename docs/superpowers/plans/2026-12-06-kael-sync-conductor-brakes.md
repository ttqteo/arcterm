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
scenario and checks it with `node --check`; the Final runs it (so a scenario step may exercise another task's server
code: it runs only after every task has landed).

Facts about `main` the spec left open, and the calls this plan makes (the final verifier reads them as part of the
spec; Task 11 updates the spec's lines to match):

- **The review item and its Merge move to spec 3's plan.** The branch landing is refused until spec 3
  (`EC-CONDUCTOR-LANDING`), so no initiative can reach `initiative-review` here, and its Merge needs spec 3's
  `EffortMergeCommand`. This plan builds three kinds: `initiative-checkin`, `initiative-done`, `initiative-paused`.
  Spec 3's plan adds `initiative-review` on the same code (`attentioninitiative.go`, the kind maps, `attentionact.ts`).
  The row's word `review` and the band's Merge move with it.
- **The done card keeps both buttons:** Acknowledge (first act) and **Report** (second act, kind `open`), which opens
  the initiative, where the band shows the report's text (Task 8). The report has no page of its own.
- **Four fields join the record** (`waveobj.EffortConductor`, `wtype.go:957`): `UsageUntil int64` (unix ms; starts are
  refused before it), `Report string` (the final report's text, capped at 20 kB), `Planned []string` (the labels the
  baseline counted, so the check-in names what was added since), and `Stopped bool` (the person chose Stop at the
  check-in: starts stay refused until the conductor finishes, so a Stop cannot be overlooked mid-turn any more than a
  pause can). `PausedTs`, `CheckIn` and `Finished` were declared by spec 1.
- **What counts toward the check-in:** `conductor.ChunkTotal`, the chunks that are not skipped, not proposed and not
  saved for later (`Later`). The hand-off's baseline uses the same function (it counted "not skipped" in spec 1), so
  the two numbers are one count. The effort summary's `Total` is a different count (it includes skipped chunks), so
  every place that shows the check-in's numbers reads `ChunkTotal`'s count (the summary's `conductor.chunkTotal`). The
  check is made in `EffortMutateCommand`'s store update (`wshserver_effort.go:160`), after the ops apply, for any op,
  so an accepted proposal counts as well as an added chunk. It sends no line: the conductor meets the refusal at its
  next start.
- **The brakes are the person's.** `EffortConductorActCommand` refuses a call whose source block is the conductor's
  tab or one of its workers (the same parent walk as the start check): the conductor cannot lift its own pause.
- **Who may finish:** `EffortFinishCommand` is refused unless its source block is in the conductor's own tab, and
  before the hand-off. Finishing clears `PausedTs`, `CheckIn` and `Stopped`. On the main landing the initiative stays
  `active` until the person's Acknowledge on the done item sets it `done` (spec: "as main closes any initiative"),
  through the `setStatus` op (`jarvis.ApplyEffortOpsAs`, `effortops.go:360`), so the status note and the
  `effort-status` event are written as for any status change. A `done` initiative raises no card.
- **Usage limits:** `noteUsageLimit` (`wshserver_runlimit.go:55`) learns two more things. A block of a conductor's tab
  or of one of its workers that hits the limit sets `UsageUntil` from `runpause.LimitResumeAt` (it returns a
  `time.Time`: store `.UnixMilli()`); such a block is in no run (run worker tabs carry no `agent:parenttab`, so the
  run-pausing path below is unaffected). A run it pauses whose top run's `OriginTabId` is a conductor's tab, or a tab
  under one, sets the same. `notifyConductors` clears a `UsageUntil` that has passed and appends
  `initiative: usage limit reset` to `Pending` in the same store update, and sends no lines to a conductor while its
  `UsageUntil` is ahead (its turn would hit the same limit). The spec's "cleared by the run queue's loop" is this pass:
  `notifyConductors` runs in that loop.
- **The parent walk:** a tab is under a conductor when it is the conductor's tab or its `agent:parenttab` chain
  reaches one within 8 steps (spec). A chain that is longer, loops, or names a tab that is gone is not under one.
- **The row's word** comes from `conductor.Phase` through the effort summary (`jarvisstate.go:302`), which gains
  `conductor: {phase, landing, tab, note, chunkTotal, baseline}`. Words: kickoff, auto (driving), paused, check-in,
  stopping, done (finished). `note` is the newest chunk note whose `Session` is `agent:<conductor tab>`.
- **Fixtures for the Final:** a dev-only `EffortConductorSeedCommand` sets or clears an initiative's `Conductor`
  record, refused outside the dev app as `SessionIdeasSeedCommand` is (`wshserver_sessionideas.go:301`). The scenarios
  seed real initiatives with it, so the check-in's Keep going and the band's Pause change the server's record and the
  scenario reads it back.
- **The paused item's "what is live"** counts the runs still working whose `OriginTabId` is the conductor's tab (the
  attention input has the runs). Workers are not in the attention input; the band shows them from the roster.
- **The agent card** is `AgentRow` (`agentrow.tsx`, drawn by `frontend/app/view/agents/cockpitsurface.tsx`). Its line
  reads `Conductor: <initiative title>` plus the word when paused, check-in or stopping, from `session:conductor` on
  the tab (a new `conductor` flag on the roster row, read where the row reads `session:effort`) and the initiative's
  summary.

### Task 1: Interfaces: the record's fields, the RPC types, the shared pure helpers, the parent walk, the seed door, stubs and the scenario modules
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `pkg/effortstore/effortstore.go`, `pkg/effortstore/effortstore_test.go`, `pkg/wshrpc/wshrpctypes_effort.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductoract.go`, `pkg/wshrpc/wshserver/wshserver_conductorseed.go`, `pkg/wshrpc/wshserver/wshserver_conductorseed_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorbrakes.go`, `pkg/wshrpc/wshserver/wshserver_conductorbrakes_test.go`, `pkg/conductor/conductor.go`, `pkg/conductor/conductor_test.go`, `pkg/conductor/lines.go`, `pkg/conductor/lines_test.go`, `frontend/app/view/jarvis/effortmodel.ts`, `frontend/app/view/jarvis/effortmodel.test.ts`, `cmd/wsh/cmd/wshcmd-effortconductor.go`, `scripts/cdp/scenarios-conductor-band.mjs`, `scripts/cdp/scenarios-conductor-waiting.mjs`, `scripts/cdp/scenarios-conductor-card.mjs`, `scripts/cdp/scenarios.mjs`

Lands every name the other tasks share, so each later task owns its own files and Tasks 3–9 can run side by side.

- `wtype.go` `EffortConductor` (`:957`): add, each with a comment, `UsageUntil int64 \`json:"usageuntil,omitempty"\``,
  `Report string \`json:"report,omitempty"\``, `Planned []string \`json:"planned,omitempty"\``,
  `Stopped bool \`json:"stopped,omitempty"\``. Rewrite the comment on `PausedTs`/`CheckIn`/`Finished` (they are read
  now). No migration: an effort is a JSON file.
- `effortstore.clone` and `cloneConductor` (`wshserver_conductor.go:212`) deep-copy `Planned`; extend
  `TestConductorIsDeepCopied`.
- `wshrpctypes_effort.go`, in `EffortCommands`, with doc comments:
  - `EffortConductorActCommand(ctx, CommandEffortConductorActData) error`, data `{EffortOID, Action, SourceBlock string}`;
    actions are constants in `pkg/conductor`: `pause`, `resume`, `keep-going`, `stop`, `ack`.
  - `EffortFinishCommand(ctx, CommandEffortFinishData) error`, data `{EffortOID, Report, SourceBlock string}` (the
    report's text, read from the file by the CLI).
  - `EffortConductorSeedCommand(ctx, CommandEffortConductorSeedData) error`, data
    `{EffortOID string; Conductor *waveobj.EffortConductor}` ("the dev app's fixture door").
  - `EffortSummary` (`:266`) gains `Conductor *EffortConductorSummary \`json:"conductor,omitempty"\``, type
    `EffortConductorSummary{Phase, Landing, Tab, Note string; ChunkTotal, Baseline int}` (filled by Task 8;
    `ChunkTotal` is `len(conductor.ChunkTotal(chunks))`, never the summary's `Total`).
- `pkg/conductor/conductor.go`: the action constants (`ActPause`, `ActResume`, `ActKeepGoing`, `ActStop`, `ActAck`);
  `PhaseStopping = "stopping"`, and `Phase` reads it after `PhaseFinished`, before driving (`Stopped`). The shared pure
  helpers, with table tests:
  - `ChunkTotal(chunks []waveobj.EffortChunk) (labels []string)`: the chunks not skipped, not proposed, not `Later`,
    in plan order.
  - `Added(c *waveobj.EffortConductor, chunks []waveobj.EffortChunk) []string`: the counted labels not in `Planned`;
    nil when `Planned` is nil (a hand-off before this spec).
  - `FirstLine(report string) string`: the first non-empty line, trimmed, at most 200 runes.
- `pkg/conductor/lines.go`, beside spec 1's builders: `Resumed()`, `CheckInKeepGoing()`, `CheckInStop()`,
  `UsageLimitReset()`, each `LinePrefix + …` (`initiative: resumed`, `initiative: check-in: keep going`,
  `initiative: check-in: stop`, `initiative: usage limit reset`); test `TestBrakeLines`.
- `wshserver_conductorbrakes.go`: `conductorAbove(ctx, tabId string) (effortOID string, ok bool, err error)`: the tab
  itself, then its `agent:parenttab` chain (`waveobj.MetaKey_AgentParentTab`), at most 8 tabs read, stopping at the
  first whose meta `conductor.IsConductorTab` accepts. A gone tab, a loop or a chain past 8 is not under one (ok false,
  no error); a store error is returned. Tab reads go through a `var` seam. Tests `TestConductorAbove`: the conductor's
  own tab, a worker two levels down, a loop, a chain of 9, a gone tab.
- `wshserver_conductoract.go`: `EffortConductorActCommand` and `EffortFinishCommand` returning
  `errors.New("not implemented")` (Task 4 fills them).
- `wshserver_conductorseed.go`: `EffortConductorSeedCommand`, real: refused unless `wavebase.IsDevMode() ||
  wavebase.IsDevApp()` ("effortconductorseed is for the dev app only"); `effortstore.Update` sets `Conductor` to a
  clone of the data's (nil clears it). Test: the refusal outside dev mode (the test process is not the dev app, so the
  refusal is what it can show; read `wavebase` for a test seam before adding one) and, with a seam forcing dev mode,
  the record set and cleared.
- `effortmodel.ts`: `EffortCardModel.conductor?: {phase, landing, tab, note, chunkTotal, baseline}` copied from the
  summary in `buildEffortCard`. Test.
- `wshcmd-effortconductor.go`: register `effortConductorCmd` (`conductor <effort> <pause|resume|keep-going|stop|ack>`)
  and `effortFinishCmd` (`finish <effort> --report <file>`), RunE `not implemented` (Task 4 fills them).
- `scenarios-conductor-band.mjs`, `scenarios-conductor-waiting.mjs`, `scenarios-conductor-card.mjs`:
  `export default function (kit) { return []; }` each; `scenarios.mjs` imports them beside
  `scenarios-conductor-start.mjs` (`:163`) and spreads them into `SCENARIOS` with `JARVIS_KIT`, as it does
  `conductorStartScenarios`. Tasks 7, 8 and 9 fill them.
- Run `task generate`.

Acceptance: `go build ./...`;
`go test ./pkg/conductor -run 'TestPhase|TestChunkTotal|TestAdded|TestFirstLine|TestBrakeLines'`;
`go test ./pkg/effortstore -run 'TestConductorIsDeepCopied'`;
`go test ./pkg/wshrpc/wshserver -run 'TestEffortConductorSeed|TestConductorAbove'`;
`npx vitest run frontend/app/view/jarvis/effortmodel.test.ts`; `node --check` on the three scenario files.

### Task 2: The brakes, pure: the start check, the count, the acts and the finish
**Depends on:** Task 1 (uses `ChunkTotal`, the action constants and `PhaseStopping` from `pkg/conductor/conductor.go`, the line builders from `lines.go`)
**Model:** sonnet
**Files:** `pkg/conductor/brakes.go`, `pkg/conductor/brakes_test.go`

Spec "Arc holds the brakes" and "Finishing". Reference: `git show 902eb174b:pkg/effortauto/effortauto.go` (`Apply`,
`NoteChunks`, `GateStart`).

- `StartBlocked(effortOID string, c *waveobj.EffortConductor, nowMs int64) error` (this signature only): nil when `c`
  is nil, in its kickoff, or finished. Otherwise, in this order: `PausedTs > 0` → `EC-CONDUCTOR-PAUSED: initiative
  <oid> is paused, so nothing new starts; live runs and workers finish. The person resumes it (Resume on the initiative
  or in Waiting)`; `CheckIn` → `EC-CONDUCTOR-CHECKIN: the initiative has grown to twice the chunks planned; it waits
  for the person's check-in (Keep going or Stop) before anything new starts`; `Stopped` → `EC-CONDUCTOR-STOPPED: the
  person chose Stop at the check-in; start nothing, let live work finish, then finish (wsh effort finish)`;
  `UsageUntil > nowMs` → `EC-CONDUCTOR-USAGE: the account's usage limit is reached; starts resume after <local time>`.
- `NoteChunks(c, chunks) bool`: true (and sets `CheckIn`) when the conductor is handed off, not finished, not
  `Stopped`, not already at its check-in, `Baseline > 0`, and `len(ChunkTotal(chunks)) >= 2*Baseline`. Table test at
  exactly 2×, one below, a proposed and a later chunk not counting, a skipped one not counting, and a stopped record
  at 2× staying unraised.
- `Act(c *waveobj.EffortConductor, action string, chunks []waveobj.EffortChunk, nowMs int64) (line string, err error)`,
  on the record in place, each refusal an `EC-CONDUCTOR-ACT:` string naming the state it found:
  - `pause`: refused in the kickoff, when finished, when already paused; sets `PausedTs`. No line.
  - `resume`: refused when not paused; clears it; line `Resumed()`.
  - `keep-going`: refused when not at the check-in; `Planned` = `ChunkTotal`, `Baseline` = its length, clears `CheckIn`;
    line `CheckInKeepGoing()`.
  - `stop`: refused when not at the check-in; clears `CheckIn`, sets `Stopped`; line `CheckInStop()`.
  - `ack`: refused unless finished with landing `main`; clears `PausedTs`, `CheckIn`, `Stopped`, `UsageUntil`. No line
    (the caller sets the initiative `done`).
- `Finish(c, report string) error`: refused before the hand-off (`EC-CONDUCTOR-FINISH`) and when already finished;
  sets `Finished`, `Report` cut to 20 kB on a rune boundary with "… (cut at 20 kB)" appended, clears `PausedTs`,
  `CheckIn`, `Stopped`.

Acceptance: `go test ./pkg/conductor -run 'TestStartBlocked|TestNoteChunks|TestAct|TestFinish'` passes.

### Task 3: Arc refuses starts under the brakes, and counts the chunks
**Depends on:** Task 2 (calls `StartBlocked`, `NoteChunks`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductorbrakes.go`, `pkg/wshrpc/wshserver/wshserver_conductorbrakes_test.go`, `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`, `pkg/wshrpc/wshserver/wshserver_agentstart.go`, `pkg/wshrpc/wshserver/wshserver_agentstart_test.go`, `pkg/wshrpc/wshserver/wshserver_effort.go`, `pkg/wshrpc/wshserver/wshserver_effort_test.go`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductor_test.go`

Spec "Arc holds the brakes".

- `wshserver_conductorbrakes.go` (Task 1 put `conductorAbove` there): `refuseBrakedStart(ctx, tabId string) error`:
  `conductorAbove`, then the initiative's record (`effortstore.Get`), then `conductor.StartBlocked(oid, e.Conductor,
  now)`. `now` is a `var` seam. An initiative that is gone refuses nothing. Test `TestRefuseBrakedStart`.
- `createRun` (`wshserver_runs.go:486`): call `refuseBrakedStart(ctx, data.OriginTabId)` right after
  `applyConductorOrigin`, when the origin is set. Tests `TestCreateRunConductor…` in `wshserver_runs_conductor_test.go`:
  a run from the conductor and from a worker two levels down is refused while paused, at the check-in, stopped and
  before `UsageUntil`; allowed after resume and after `UsageUntil`.
- `AgentsStartCommand` (`wshserver_agentstart.go:199`): after `loadStartParent`, `refuseBrakedStart(ctx,
  parent.tab.OID)`, before any worktree or spawn. Test `TestAgentsStartBraked`: a paused conductor's and its worker's
  start refused with `EC-CONDUCTOR-PAUSED`, nothing spawned.
- `EffortMutateCommand` (`wshserver_effort.go:160`): inside the `effortstore.Update` closure, after
  `ApplyEffortOpsAs`, `conductor.NoteChunks(e.Conductor, e.Chunks)` when `e.Conductor != nil`. Test
  `TestEffortMutateCheckIn`: adding the chunk that reaches 2× sets `CheckIn` on the stored record; accepting a proposal
  that reaches it does too; a stopped record is not raised again.
- `EffortHandoffCommand` (`wshserver_conductor.go:224`): the baseline is `conductor.ChunkTotal(e.Chunks)`; set
  `Planned` to those labels and `Baseline` to their count. The "no chunk" refusal reads the same count. Update its
  tests `TestEffortHandoff…` (a proposed or later chunk does not count).

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestRefuseBrakedStart|TestCreateRunConductor|TestAgentsStartBraked|TestEffortMutateCheckIn|TestEffortHandoff'` passes.

### Task 4: The person's acts and the conductor's finish
**Depends on:** Task 2 (calls `Act`, `Finish`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductoract.go`, `pkg/wshrpc/wshserver/wshserver_conductoract_test.go`, `cmd/wsh/cmd/wshcmd-effortconductor.go`, `cmd/wsh/cmd/wshcmd-effortconductor_test.go`

Spec "Arc holds the brakes" (Resume, Keep going, Stop) and "Finishing". `conductorAbove` is Task 1's
(`wshserver_conductorbrakes.go`); do not edit that file.

- `EffortConductorActCommand`: a source block whose tab is under a conductor (`conductorAbove` on the block's tab) is
  refused (`EC-CONDUCTOR-ACT: the brakes are the person's; a conductor or its worker cannot <action> them`). Otherwise
  one `effortstore.Update` applies `conductor.Act`; an `ack` also applies the `setStatus` op to `done` with
  `jarvis.ApplyEffortOpsAs` in the same update (`effortops.go:360`), so the status note and the `effort-status` event
  are written; never assign `Status` directly. A returned line is queued after the update with spec 1's
  `queueConductorLine`. No conductor → `EC-NO-CONDUCTOR` as spec 1 words it.
- `EffortFinishCommand`: refused unless the source block's tab is the record's `Tab`
  (`EC-CONDUCTOR-FINISH: only the initiative's conductor finishes it, from its own terminal`); then `conductor.Finish`
  in one update.
- CLI (`wshcmd-effortconductor.go`, as spec 1's `effortAutoCmd` is written): `wsh effort conductor <effort> <action>`
  sends the action with `SourceBlock` from the terminal's block (as `wsh effort chunk add` does), prints one line saying
  what changed; `wsh effort finish <effort> --report <file>` reads the file (an empty or missing file is refused before
  the call) and sends its text. It takes no `--summary`. Tests for the argument checks.
- Tests (`wshserver_conductoract_test.go`, names `TestEffortConductorAct…` and `TestEffortFinish…`): each act and its
  queued line; `ack` setting `done` with the `effort-status` event on the record; the act refused from the conductor's
  tab and from its worker; finish refused from another tab, accepted from the conductor's, the report cut at 20 kB.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestEffortConductorAct|TestEffortFinish'` and
`go test ./cmd/wsh/cmd -run 'TestEffortConductorCmd|TestEffortFinishCmd'` pass.

### Task 5: Usage limits stop the conductor's starts until the reset
**Depends on:** Task 1 (uses `conductorAbove` and `UsageLimitReset`, and the `UsageUntil` field)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_runlimit.go`, `pkg/wshrpc/wshserver/wshserver_runlimit_test.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines.go`, `pkg/wshrpc/wshserver/wshserver_conductorlines_test.go`

Spec "Usage limits".

- `noteUsageLimit` (`wshserver_runlimit.go:55`): inside its goroutine, before `limitOwnerRun`, find the block's tab;
  when `conductorAbove` finds a conductor (the block is the conductor's or one of its workers'), set that initiative's
  `UsageUntil` to `runpause.LimitResumeAt(limitQuota(ctx), now).UnixMilli()` and return (such a block is in no run:
  run worker tabs carry no `agent:parenttab`, so run pausing is unaffected). After a run is paused, when the top run's
  `OriginTabId` is under a conductor, set the same. A later `UsageUntil` replaces an earlier one, never the reverse.
  Both writes go through one seam `setConductorUsage(ctx, effortOID string, untilMs int64) error` the tests replace.
- `notifyConductors` (`wshserver_conductorlines.go:46`): per initiative, before the owed-lines check, a `UsageUntil`
  that has passed is cleared and `conductor.UsageLimitReset()` appended to `Pending` (unless already there) in the one
  `effortstore.Update`, so a failed write loses neither; a `UsageUntil` still ahead skips the initiative's sends this
  pass. The clock is the existing seams' style (a `var`).
- Tests, named `TestUsageLimitConductor…` (`wshserver_runlimit_test.go`): the conductor's own StopFailure sets
  `UsageUntil`; a worker's does too; a run paused By_Limit whose origin is a conductor's worker sets it; a run of a
  tab with no conductor above sets nothing. `TestNotifyConductorsUsage…` (`wshserver_conductorlines_test.go`): the
  pass clears a passed one and queues the line once; no send while it is ahead.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestUsageLimitConductor|TestNotifyConductorsUsage'` passes.

### Task 6: The cards: three attention kinds
**Depends on:** Task 1 (uses `Added`, `ChunkTotal`, `FirstLine` and the record's fields)
**Model:** sonnet
**Files:** `pkg/jarvis/attentioninitiative.go`, `pkg/jarvis/attentioninitiative_test.go`, `pkg/jarvis/attention.go`

Spec "Cards: attention items". Reference: `git show 902eb174b:pkg/jarvis/attentioninitiative.go`.

- `attentioninitiative.go`: constants `AttentionInitiativeCheckIn = "initiative-checkin"`,
  `AttentionInitiativeDone = "initiative-done"`, `AttentionInitiativePaused = "initiative-paused"`, and
  `initiativeItems(efforts []*waveobj.Effort, channels []AttentionChannel) []wshrpc.AttentionItem` for initiatives with a
  `Conductor` whose `Status` is neither `archived` nor `done` (an acknowledged initiative raises nothing). Every item:
  `Source` = the initiative's title, `ORef` = `effort:<oid>`, `EffortOID`.
  - check-in (`CheckIn`): Key `initiative-checkin:<oid>:<baseline>`, Action `Decide`, Text `<total> chunks, twice the
    <baseline> planned` (`<total>` is `len(conductor.ChunkTotal)`), Why `Added since the hand-off: <labels>. Keep going
    plans on from <total>; Stop has the conductor finish.` (the labels part left out when `Added` is nil), WaitingSince
    the newest chunk's `UpdatedTs`.
  - done (`Finished` and landing `main`): Key `initiative-done:<oid>`, Action `Acknowledge`, Text
    `conductor.FirstLine(Report)` (else "The conductor finished"), Why `Acknowledge closes the initiative; Report opens
    it, where the report is.`
  - paused (`PausedTs`): Key `initiative-paused:<oid>`, Action `Resume`, Text `Paused`, Why naming the runs still
    working whose `OriginTabId` is the conductor's tab (`1 run still working` / `nothing live`), WaitingSince
    `PausedTs`.
- `attention.go` `BuildAttention` (`:329`): `inits := initiativeItems(in.Efforts, in.Channels)`, sorted with the other
  groups (`:478`) and placed after `queued`, before `plans` (they block the initiative's work, as a queued start
  does). Extend the capacity sum (`:488`).
- Tests: each kind's fields from a record; none for a conductor in its kickoff or driving; archived and `done`
  skipped; the order in `BuildAttention`.

Acceptance: `go test ./pkg/jarvis -run 'TestInitiativeItems|TestBuildAttentionInitiative'` passes.

### Task 7: The cards' buttons, in every list that shows waiting items
**Depends on:** Task 1 (the generated `EffortConductorActCommand` and the registered `conductor-waiting` module)
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/attentionrun.test.ts`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/view/jarvis/petacts.test.ts`, `frontend/app/view/jarvis/petactrun.ts`, `frontend/app/view/jarvis/petpeek.tsx`, `frontend/app/view/jarvis/petpeekmodel.ts`, `frontend/app/view/jarvis/petpeekmodel.test.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/view/jarvis/briefingmodel.test.ts`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/palette-needs.ts`, `frontend/app/cockpit/palette-needs.test.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/cockpit/sidecarneeds.test.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/needsyoustripmodel.test.ts`, `frontend/app/view/agents/notifyevents.ts`, `frontend/app/view/agents/notifyevents.test.ts`, `scripts/cdp/scenarios-conductor-waiting.mjs`

Spec "Cards: attention items". Every list that names attention kinds gets the three: grep each file for
`"worker-orphan"` and add the new kinds beside it with their words (labels: "Check-in", "Initiative done",
"Initiative paused"; the palette's group key as the closest existing one does), with a test case in that file's test
for each kind (the palette, the Sidecar rows, the Needs-you strip, the notify events, the pet peek, the briefing
model). `briefrows.ts`'s kind list is Task 8's: leave it to Task 8.

- `attentionact.ts`: kinds `conductor-keep-going`, `conductor-resume`, `conductor-ack`, `conductor-stop`; labels
  "Keep going", "Resume", "Acknowledge", "Stop". `attentionAct`: check-in → Keep going, paused → Resume, done →
  Acknowledge, each needing an `effort:` oref. `attentionSecondAct`: check-in → Stop; done → **Report** (kind `open`,
  which opens the item's `effort:` oref through `openref.ts`: the initiative, whose band shows the report). Tests.
- `attentionrun.ts` `call`: the four call `RpcApi.EffortConductorActCommand({effortoid, action})` with the oid from the
  oref; Stop asks first (`ConfirmModal`, as `confirmRemoveQueued` does: "Stop <initiative>? The conductor starts
  nothing new, lets live work finish, and writes its report."). `attentionDoneText` for each. Tests.
- `petacts.ts` / `petactrun.ts`: the same acts in the creature's peek, as `resume-cleanslate` is wired. Tests.
- Scenario `conductor-waiting` (`scenarios-conductor-waiting.mjs`; model: `conductor-start`'s initiatives made with
  `effortcreate` and deleted in teardown, and its roster fixture for an agent tab). Seed with `effortconductorseed`.
  Steps:
  1. an initiative at its check-in (baseline 2, four chunks, `Planned` the first two) shows in the Brief's Waiting
     list with its text, the added labels, Keep going and Stop;
  2. Stop asks first: pressing it shows the confirm with the initiative's name; cancelling leaves `checkin` true on
     the server (`effortget`);
  3. Keep going clears it: `effortget` reads `checkin` false and `baseline` 4, and the row leaves the list;
  4. a paused initiative shows Resume; pressing it clears `pausedts` on the server;
  5. a finished one on main shows its report's first line, Report and Acknowledge; pressing Acknowledge sets the
     status `done` and the row leaves the Waiting list;
  6. the refusal: with a paused record whose `tab` is a fixture conductor tab (meta `session:conductor` and
     `session:effort`, as `conductor-start`'s roster fixture is made), `createrun` with that tab as `origintabid` and
     `agentsstart` from it, called over rpc, are each refused with an error naming `EC-CONDUCTOR-PAUSED` (this
     exercises Task 3's check; the Final runs after it lands).
  Teardown clears the seeds, closes the fixture tab and deletes the initiatives.

Acceptance: `npx vitest run frontend/app/view/jarvis/attentionact.test.ts frontend/app/view/jarvis/attentionrun.test.ts frontend/app/view/jarvis/petacts.test.ts frontend/app/view/jarvis/petpeekmodel.test.ts frontend/app/view/jarvis/briefingmodel.test.ts frontend/app/cockpit/palette-needs.test.ts frontend/app/cockpit/sidecarneeds.test.ts frontend/app/view/agents/needsyoustripmodel.test.ts frontend/app/view/agents/notifyevents.test.ts`
passes; `node --check scripts/cdp/scenarios-conductor-waiting.mjs`; scenario `conductor-waiting` steps 1–6.

### Task 8: Where it shows in Jarvis: the row's word and note, and the band on the opened initiative
**Depends on:** Task 1 (the summary type, `ChunkTotal`, `EffortCardModel.conductor`, the generated `EffortConductorActCommand`, the registered `conductor-band` module)
**Model:** sonnet
**Files:** `pkg/jarvisstate/jarvisstate.go`, `pkg/jarvisstate/jarvisstate_test.go`, `frontend/app/view/jarvis/briefrows.ts`, `frontend/app/view/jarvis/briefrows.test.ts`, `frontend/app/view/jarvis/conductorband.ts`, `frontend/app/view/jarvis/conductorband.test.ts`, `frontend/app/view/jarvis/conductorband.tsx`, `frontend/app/view/jarvis/inlinetrackerview.tsx`, `scripts/cdp/scenarios-conductor-band.mjs`

Spec "Where it shows", Jarvis. Reference: `git show 902eb174b:frontend/app/view/jarvis/autonomymodel.ts` and
`autonomyband.tsx`. DESIGN.md before styling: the band is a quiet strip over the plan in the initiative's own frame,
tokens only, no new card style.

- `jarvisstate.go` (`:302`): fill `Conductor` on the summary when the effort has one: `Phase` (`conductor.Phase`),
  `Landing`, `Tab`, `Note` (the newest chunk note whose `Session` is `agent:<Tab>`, its text's first line),
  `ChunkTotal` (`len(conductor.ChunkTotal(e.Chunks))`, not `s.Total`, which counts skipped chunks) and `Baseline`.
  Test `TestEffortSummaryConductor`.
- `briefrows.ts` `initiativeLine` (`:215`): with a conductor (the card model's `conductor`, Task 1), a mark before the
  title (the `kind` slot, "Conductor") and the state word from the phase (kickoff, auto, paused, check-in, stopping,
  done; paused and check-in in the asking tone), taking the place of the plain state except `N blocked`, which still
  wins. The note is the conductor's note when it has one, with no `noteLabel`. Add the three kinds to the kind list
  (`:124`). Tests.
- `conductorband.ts`: `conductorBand(record, conductor summary, roster row | null)` → `{word, doing, lands, threshold,
  control}`: `doing` the roster row's activity, else its state, else "not running" when the tab is gone; `lands`
  "Lands on main"; `threshold` "Check-in at <2×baseline> chunks (now <chunkTotal>)" from the summary's `chunkTotal`;
  `control` by phase: driving → Pause, paused → Resume, check-in → Keep going and Stop, finished on main →
  Acknowledge, kickoff and stopping → none. Tests for each phase.
- `conductorband.tsx`, mounted at the top of `InitiativeDetail` (`inlinetrackerview.tsx:128`) when the effort has a
  conductor (`data-conductor-band`, `data-conductor-control="<action>"` on each button, `data-conductor-goto`,
  `data-conductor-refusal`, `data-conductor-report`): the word, the doing line, the landing, the threshold, **Go to
  conductor** (`openAddress` with the agent's tab, `openref.ts`), the control, which calls `EffortConductorActCommand`
  and shows a refusal inline; Stop asks first as Task 7 words it. Finished: the report's text, folded to its first
  lines with a toggle (`data-conductor-report-toggle`).
- Scenario `conductor-band` (`scenarios-conductor-band.mjs`, `JARVIS_KIT`; seed with `effortconductorseed`; a fixture
  agent tab for the record's `tab`, as `conductor-start` makes its roster fixture). Steps:
  1. a driving initiative's row in the Brief shows the conductor mark, "auto" and the conductor's note;
  2. its opened initiative shows the band: doing, "Lands on main", the threshold with the `ChunkTotal` count, Go to
     conductor and Pause;
  3. Pause sets `pausedts` on the server (`effortget`), and the band's control becomes Resume and the row's word
     "paused";
  4. the inline refusal: the record is re-seeded as finished behind the band's back, then pressing Resume shows the
     `EC-CONDUCTOR-ACT` refusal in `data-conductor-refusal` and the server record is unchanged;
  5. a check-in record's band shows Keep going and Stop, and the row's word "check-in"; Stop shows the confirm, and
     cancelling leaves `checkin` true on the server;
  6. a finished record's band shows the report folded to its first lines and Acknowledge; the toggle unfolds the full
     text;
  7. Go to conductor switches to the Agent surface with the fixture tab focused.
  Teardown clears the seeds, closes the fixture tab and deletes the initiatives.

Acceptance: `go test ./pkg/jarvisstate -run 'TestEffortSummaryConductor'`;
`npx vitest run frontend/app/view/jarvis/conductorband.test.ts frontend/app/view/jarvis/briefrows.test.ts`;
`node --check scripts/cdp/scenarios-conductor-band.mjs`; scenario `conductor-band` steps 1–7.

### Task 9: The conductor's agent card says what it is
**Depends on:** Task 1 (the summary's `conductor` type and the registered `conductor-card` module)
**Model:** sonnet
**Files:** `frontend/app/view/agents/session-models/sessionsidebarmodel.ts`, `frontend/app/view/agents/session-models/sessionviewmodel.ts`, `frontend/app/view/agents/liveagents.ts`, `frontend/app/view/agents/liveagents.test.ts`, `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/agentsviewmodel.test.ts`, `frontend/app/view/agents/agentrow.tsx`, `frontend/app/view/agents/cockpitsurface.tsx`, `scripts/cdp/scenarios-conductor-card.mjs`

Spec "Where it shows", Cockpit: no tile, no footer, one line on the card.

- The flag: `sessionsidebarmodel.ts` reads `session:conductor` into the row beside `effortORef` (`:133`);
  `sessionviewmodel.ts` carries `conductor?: boolean` beside `effortORef` (`:107`, `:134`, `:241`); `liveagents.ts`
  copies it beside `row.effortORef` (`:88`). `agentsviewmodel.ts`: `LiveAgentInput.conductor` (`:640`), set on the
  `AgentVM` where `effortId` is (`:709`).
- `agentsviewmodel.ts`: a pure `conductorLine(vm, summaries: EffortSummary[])` → `"Conductor: <title>"` plus
  ` · paused`, ` · check-in` or ` · stopping` from the matching summary's `conductor.phase` (the `EffortSummary`
  `conductor` field, Task 1); "" for any other agent or when no summary matches. Tests.
- `cockpitsurface.tsx`: reads the effort summaries from the store Jarvis's Brief builds its initiative cards from (grep
  `buildEffortCards(` for it) and passes `conductorLine(…)` to each `AgentRow` it draws.
- `agentrow.tsx`: the line under the name (`data-agent-conductor-line`), in the row's quiet secondary text, truncated.
- Scenario `conductor-card` (`scenarios-conductor-card.mjs`; a fixture agent tab as `conductor-start` makes its
  roster fixture, with `session:conductor` and `session:effort` set on the tab, and a seeded record). Steps:
  1. the card reads `Conductor: <title>`;
  2. with the record paused, it reads `Conductor: <title> · paused`.

Acceptance: `npx vitest run frontend/app/view/agents/liveagents.test.ts frontend/app/view/agents/agentsviewmodel.test.ts`;
`node --check scripts/cdp/scenarios-conductor-card.mjs`; scenario `conductor-card` steps 1–2.

### Task 10: The skill learns the brakes and the finish
**Depends on:** Task 1 (the CLI's names and the line builders), Task 2 (the refusals' codes and words)
**Model:** sonnet
**Files:** `skills/conductor/SKILL.md`, `skills/skills_test.go`

- `SKILL.md`: remove every "not in Arc yet" / "With Pause and the check-in" / "does not exist yet" (`:194-195`,
  `:211-214`, `:230-233`). Say: a start refused with `EC-CONDUCTOR-PAUSED`, `-CHECKIN`, `-STOPPED` or `-USAGE` is not
  a failure and not to be retried or worked around: end the turn; the line that lifts it comes (`resumed`,
  `check-in: keep going`, `usage limit reset`). The table's four lines lose their marker. `check-in: stop`: start
  nothing, let live work finish, then finish. Finishing (`:225-235`): write the report to a file and run
  `wsh effort finish <effort> --report <file>` (no `--summary`: the command takes none); the report is no longer a
  chunk note; on main the person's Acknowledge closes the initiative; do not set it done yourself. Keep the skill's
  voice and length.
- `skills_test.go`: if it pins skill text, update the pins it breaks; add one that the skill names `wsh effort finish`
  and one that it does not name `--summary`.

Acceptance: `go test ./skills -run 'TestConductor'` passes.

### Task 11: The guide, the changelog, the hand checks and the spec's lines
**Depends on:** Task 3 (its hand check names the refusal's commit), Task 4 (the guide documents its `wsh effort conductor` and `wsh effort finish`), Task 5 (its hand check names the usage-limit commit), Task 6 (the guide describes its three cards), Task 7 (the guide describes the cards' buttons), Task 8 (the guide describes the row's word and the band), Task 9 (the guide describes the card's line), Task 10 (the guide points to the skill's finish)
**Model:** sonnet
**Files:** `docs/guide/jarvis.md`, `CHANGELOG.md`, `docs/hand-checks.md`, `docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md`

- `docs/guide/jarvis.md`, section "Run autonomously" (`:92`), written in Vietnamese as the section is: Pause and
  Resume (band, Waiting, `wsh effort conductor <effort> pause|resume`), the check-in at twice the planned chunks with
  Keep going and Stop, usage limits, the three cards (the done card's Report and Acknowledge), the row's word and the
  band, the card's line, and `wsh effort finish`. Rewrite the line ending "Cuối cùng là báo cáo của nó, ghi thành ghi
  chú chunk, và initiative chuyển sang `done`" (`:99`): the report is kept on the initiative with `wsh effort finish`,
  and the initiative turns `done` at the person's Acknowledge. Rewrite the "Chưa có" line (`:101`) to leave only the
  initiative branch and Merge.
- `CHANGELOG.md`, top section, `Added`, one line, not big: Pause, the check-in at twice the planned chunks and the
  cards for an autonomous initiative, with its band in Jarvis.
- `docs/hand-checks.md`, under today's date, `(arcterm)` titles, each naming its commit: a real run started by a
  conductor finishes while the initiative is paused (the refusal itself is covered by `conductor-waiting`); the
  check-in raised by a real conductor adding chunks, then Keep going and Stop reaching it; a real usage-limit stop and
  the `usage limit reset` line at the reset.
- The spec: update its lines to the calls above (the review kind, the row's word `review` and the band's Merge moved
  to spec 3; the done card's Report opening the initiative; the four fields; what counts; the brakes are the person's;
  who finishes and Acknowledge through `setStatus`; `UsageUntil` cleared by `notifyConductors` in the run queue's
  loop; the `stopping` word; the seed door).

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
