# Kael sync conductor core: fix round 1 (the failed Chat step and three defects the tasks found)

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md` (the plan `docs/superpowers/plans/2026-12-05-kael-sync-conductor-core.md` holds the calls where `main` differs from the spec; the spec now records them)
**Verify:** `node scripts/verify.mjs ./pkg/conductor/... ./pkg/brainstormcheck/... ./pkg/jarvis/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/orchestrate/... ./pkg/agentworker/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/brainstormcheck/... ./pkg/jarvis/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/... && { test ! -d pkg/conductor || go vet ./pkg/conductor/...; } && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-kickoff conductor-start`

Every worker: Go tests on Windows need `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. Tasks 2, 3 and 4 add
tests to the same Go package (`pkg/wshrpc/wshserver`) in parallel: name every new test helper with a prefix of your
task's subject (`originConductor…`, `noticeConductor…`, `busyChunk…`), because two lanes declaring the same helper broke
the build at a merge in round 0. Edit with the Write/Edit tools, not shell heredocs or `sed -i`.

### Task 1: The kickoff's Chat card step reaches Chat
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-conductor-kickoff.mjs`, `frontend/app/view/agents/chatbrainstorm.ts`, `frontend/app/view/agents/chatbrainstorm.test.ts`, `frontend/app/view/agents/chatbrainstormcheck.tsx`

The Final failed step 5 of `conductor-kickoff`: `{"shown":false,"card":{"card":false,...},"clicked":"missing"}`. Its
screenshot (`conductor-kickoff-5.png`) shows the agent still on its **Brainstorm** view, with the pane's kickoff bar.
Steps 1 to 4 leave the agent on that view, and step 5 only calls `window.__arcChatMode.set(tab, "chat")`, which changes
the stored chat mode but not the agent's view: Terminal/Chat, Canvas, Review and Brainstorm are exclusive views switched
through `frontend/app/view/agents/agentview.ts` `setAgentView`, and the header's Chat segment
(`agentheader.tsx:1208-1219`) calls `selectCellView(agent.id, "chat", now)` for it. Nothing put the agent back on Chat,
so no `[data-agent-chat="<tab>"]` layer drew.

- In step 5, before waiting for the card, leave the Brainstorm view the way the header's Chat segment does: click that
  segment, or call the same functions through the page (`AC.agentPage` with `mod("app/view/agents/agentview.ts")`, as
  `scenarios.mjs:46861` does). Wait for `[data-agent-chat="<tab>"]` to exist, then for the card.
- Then confirm that a settled kickoff file draws the check card in Chat at stage `review` with the four
  `data-chat-bscard-kickoff-row` rows and `[data-chat-bscard-approve]` reading "Hand off" (`chatbrainstorm.ts`
  `checkCard`'s `kickoffReady` branch and `chatbrainstormcheck.tsx`, both from round 0's task 8). Read the code path from
  the file to the drawn card. If the card would still not draw, or would draw at another state than the step waits for
  (it waits for `data-chat-bscard-state="waiting"`), fix the code, not the step's expectations, with a test in
  `chatbrainstorm.test.ts`; the step's assertions are the spec's.
- Afterwards the step puts the agent back on its terminal as it does now, so the scrollback reads for `bsTyped`.

An agent an Arc run started runs no CDP (AGENTS.md); this round's Final runs the scenario.

Acceptance: `node --check scripts/cdp/scenarios-conductor-kickoff.mjs` passes; `npx vitest run frontend/app/view/agents/chatbrainstorm.test.ts`
passes; the Final's `conductor-kickoff` step 5 ("the Chat card of a settled kickoff reads Hand off; pressing it calls
EffortHandoffCommand once, then the terminal gets brainstorm: approved") passes.

### Task 2: A run's outcome tells a conductor to carry on, not to stop
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_originnotify.go`, `pkg/wshrpc/wshserver/wshserver_originnotify_test.go`, `skills/conductor/SKILL.md`

`originMessage` (`wshserver_originnotify.go:244`) ends a landed run's message with "…then report to the user in a few
lines. Do not start another run." and a held run's with "Do not force the land; propose the fix to the user." The
same text goes to a conductor (the origin tab is known to be one at `:154`/`:208`, `isConductor(run.OriginTabId)`),
whose job is to start the next chunk's run without a person: the message contradicts the conductor skill's lines table.

- Give `originMessage` a conductor flag (the caller already knows it). For a conductor, keep the first lines (the
  outcome and the plan path) and replace the closing advice with text that matches the skill's row for that outcome:
  landed → check the chunk against the kickoff and go on to the next open chunk; held → diagnose with
  `wsh runs show <id>`, never force the land, and fix it with a run or escalate as the skill says. Read the skill's
  lines table first and word the text so the two agree; change the skill's row only where it no longer matches.
- Every other origin keeps today's text exactly.
- Tests: a landed and a held run for a conductor origin (the new closing text, no "Do not start another run"), and the
  existing non-conductor cases unchanged.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'Origin'` passes; `go test ./skills/... -run 'TestConductorSkill'` passes.

### Task 3: A worker's notice to its conductor compacts the conductor first
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_workernotice.go`, `pkg/wshrpc/wshserver/wshserver_workernotice_test.go`

Spec "The conductor's context": at 40% the conductor compacts before any prompt it is sent. `compactConductorFirst`
(`wshserver_conductorcontext.go:39`) is asked before an owed line (`wshserver_conductorlines.go`) and a run's outcome
(`wshserver_originnotify.go:208`), but not before a worker's notice: `notifyWorkerParents`'s `agentworker.NoticeSend`
branch (`wshserver_workernotice.go:204`) types into a conductor parent with no check, so a conductor that only hears from
its workers is never compacted at 40%.

- In the `NoticeSend` branch, when the parent is a conductor tab (the pure `factsTabIsConductor(facts, tabId)` round 0
  added), ask `compactConductorFirst(ctx, row, false)` first; when it returns true (compaction started), `continue`
  without sending or stamping, so the notice stays owed and goes on a later pass, as the origin pass does. Put the call
  behind a `var` seam if the test needs to replace it (as `conductorCompactFirst` is in `wshserver_conductorlines.go`).
- A non-conductor parent is unchanged.
- Tests: a conductor parent whose compaction starts gets no notice and no stamp this pass, and gets it on the next; a
  conductor parent under the threshold gets the notice as today; a plain parent never asks.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'WorkerNotice|NotifyWorkerParents'` passes.

### Task 4: A chunk is busy for a run that holds it through its work refs
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`

`refuseBusyChunk` (`wshserver_runs.go:183`) finds a working run on a chunk by its `EffortRef` only. A To review run on
several chunks has `EffortRef` naming its first chunk and is on the others only through each chunk's `WorkRefs`
(`waveobj.ChunkWorkRef{Kind, ORef, Ts}`, `wtype.go:1009-1019`, a run ref is `Kind "run"`, `ORef "run:<id>"`), so a second run on one of those other chunks is not refused EC-CHUNK-BUSY.

- Also refuse when `eff.Chunks[idx].WorkRefs` names a run that is in the working set (`GetRunsByStatus` with the same
  three statuses, already listed in the function). Read `ChunkWorkRef`'s fields and where they are written to match a
  ref to a run; a ref to a run that is not working (landed, cancelled, gone) does not make the chunk busy.
- The refusal text is the same `EC-CHUNK-BUSY` text with that run's id.
- Tests: a working run that holds the chunk only through `WorkRefs` is refused; a ref to a finished run is not; the
  existing `EffortRef` cases unchanged.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'BusyChunk|ChunkBusy'` passes.
