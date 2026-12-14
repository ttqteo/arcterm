# Final rounds, the final-rerun seed race, and the wake settle flake

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Spec:** `docs/superpowers/specs/2026-12-15-final-rounds-rerun-seed-wake-flake-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate ./pkg/jarvis ./pkg/wshrpc/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs final-rerun`

### Task 1: Three final rounds, and a round the human grants after the last fails (port bb4b4605f)
**Depends on:** none
**Chunk:** Port bb4b4605f (three final rounds, and a human grant of one more with dag submit --round --granted); run aebf7808 stayed on 2 rounds
**Files:** `pkg/orchestrate/final.go`, `pkg/orchestrate/round.go`, `pkg/orchestrate/round_test.go`, `pkg/orchestrate/queue.go`, `pkg/orchestrate/final_test.go`, `pkg/orchestrate/finalshots_test.go`, `pkg/orchestrate/verifylast_test.go`, `pkg/jarvis/leadprompt.go`, `pkg/jarvis/leadprompt_test.go`, `pkg/wshrpc/wshrpctypes_dag.go`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_dag.go`, `pkg/wshrpc/wshserver/wshserver_landing_test.go`, `cmd/wsh/cmd/wshcmd-jarvisdag.go`, `cmd/wsh/cmd/wshcmd-jarvisdag_test.go`
**Files:** `docs/guide/orchestrator.md`, `docs/guide/plan-format.md`, `CHANGELOG.md`, `docs/hand-checks.md`
**Files:** `claude/arc-view-mod/testdata/worker.txt`, `claude/arc-view-mod/testdata/plan-lead.txt`, `claude/arc-view-mod/testdata/plan-lead-replacement.txt`, `claude/arc-view-mod/testdata/autonomous-on.txt`, `claude/arc-view-mod/testdata/lead-goal-autonomous.txt`

Goal: port what `git show bb4b4605f` does onto today's code, per spec D1–D7, and regenerate the arc-view mod's
prompt fixtures (D14). The commit does not cherry-pick, so
re-apply its behaviour. Keep today's additions to the texts it edits: the rerun exception, `land queued` and
`land resolving`, the round-work definition, and `FixPlanInTree` in `submitFixRound`.

Acceptance:
- **Interfaces.**
  - `MaxFinalRounds = 3`.
  - `CheckFixRound(g *waveobj.TaskGroup, granted string) error`.
  - `AppendRound(ctx, dagID, planPath string, tasks []waveobj.TaskNode, granted string)`. A grant posts "the human
    granted round N, past the last: <words>" with `PostQuiet` after the round commits.
  - `CommandDagSubmitData.Granted string` with `json:"granted,omitempty"`. `submitFixRound` passes it to both calls.
    `DagSubmitCommand` refuses a non-blank `Granted` without `Round`.
  - `wsh jarvis dag submit --granted "<words>"`, refused without `--round`.
  - `frontend/types/gotypes.d.ts` is regenerated with `task generate`, never edited by hand.
- **Orchestrate tests:**
  `go test ./pkg/orchestrate -run 'TestCheckFixRoundRefuses|TestAGrantedRoundExtendsPastTheLast|TestAppendRound|TestFinalFailedWake|TestRunFinishedWake|TestAFailingFinalVerifyAfterASkippedOneBlocksTheRun'`
  passes.
  - `roundLeftLine` starts "A round is left". `TestRunFinishedWakeSaysWhetherARoundIsLeft` (final_test.go) asserts that
    prefix, and `TestRunFinishedWakeNamesRoundWorkNotTheRunsGoal` keeps passing.
  - `TestCheckFixRoundRefuses` carries the fork's cases: round 2 failed with a round left; a grant past a failed last
    round; a grant past a granted round that failed; a grant refused on an autonomous dag, with a round left, after a
    passed last round, and on a cancelled dag; a blank grant is no grant. It adds one case of its own: a grant over
    `MaxReviewNoteLen` is refused.
  - `TestAGrantedRoundExtendsPastTheLast`: round `MaxFinalRounds+1` is set up, the dag runs again, and the channel
    holds the grant line.
  - The asking last-round wake offers `` `One more round` `` and `--round --granted "<the human's words>"`. The
    autonomous last-round wake offers neither.
- **Lead prompt:** `go test ./pkg/jarvis -run 'TestOrchestrationRules'` passes.
  - The rules name "the engine counts the rounds", `` `One more round` `` and
    `wsh jarvis dag submit --round --granted "<the human's words>" --plan <fix plan>`, and no longer say "at most 2
    rounds".
  - `AutonomousRules`' "Final stage failed after the last round" sentence also forbids a grant ("never a round with
    `--granted`", spec D3).
  - `TestOrchestrationRulesAutonomous` asserts that `AutonomousRules` names `--granted` only to forbid it, as it does
    for `--force-land`.
- **CLI:** `go test ./cmd/wsh/cmd -run 'TestDagSubmitRoundSendsRound'` passes. It sends the grant with `--round` and
  refuses `--granted` without it.
- **Server:** `go test ./pkg/wshrpc/wshserver -run 'TestDagSubmitRound'` passes, with a new case beside
  `TestDagSubmitRoundTakesAFixPlanWrittenOutsideTheRepository`. After a failed last round, a fix plan without a grant
  is refused ("put it to the human, who can grant one more"), and the same plan with `Granted` is appended as round
  `MaxFinalRounds+1`. A submit with `Granted` and no `Round` is refused.
- **View-mod fixtures (D14).** `ARC_UPDATE_VIEWMOD_FIXTURES=1 go test ./pkg/orchestrate -run '^TestViewModFixtures$'`
  rewrites the five fixture files. It fixes the base's stale `worker.txt`, the drift D5 causes in the
  `plan-lead*.txt` files, and the drift D3 causes in `autonomous-on.txt` and `lead-goal-autonomous.txt`. After that, both of these pass:
  - `go test ./pkg/orchestrate -run '^TestViewModFixtures$'` without the variable;
  - `npx vitest run claude/arc-view-mod`.
- **Docs and changelog.**
  - `docs/guide/orchestrator.md`, written in Vietnamese as that guide is: the "Final stage hỏng" row, the Fix round
    paragraph (three rounds, `One more round`, `--granted`, refused on an autonomous run, and the human's words posted
    to the channel), and a CLI row.
  - `docs/guide/plan-format.md`: one sentence on `--granted` beside `--round`.
  - `CHANGELOG.md`: one user-facing line under the Unreleased `### Changed`.
  - `docs/hand-checks.md`: one `- [ ] (arcterm) …` line for the One more round ask, which no test drives end to end.

### Task 2: Settle the final-rerun scenario's seed with a same-dag resubmit
**Depends on:** none
**Chunk:** final-rerun CDP scenario step 4 races: its reseed of a failed stage loses to the dag tick RerunFinalStage schedules after step 2, even with t-8's nudge (failed run aebf7808's round-2 Final)
**Files:** `scripts/cdp/scenarios.mjs`, `docs/reference/cdp-run-fixtures.md`, `pkg/wshrpc/wshserver/wshserver_dagseed_test.go`

Goal: spec D8–D11. The race is the fixture's out-of-lock write, so the fix is in the scenario. No engine code changes.

Acceptance:
- **The seed and its barrier.** `final-rerun`'s arrange keeps its `dagsubmit` data on `ctx`. `frSeedFailed` then:
  1. seeds with `seedDag`;
  2. sends that same `dagsubmit` again;
  3. reads the stored stage and returns once it reads failed;
  4. otherwise repeats steps 1–3, at most 5 times in all, then throws naming the stored stage.
- **Step 4 and the header comment.** Step 4 no longer passes a `nudge` to `fstAgent`, and its race comment is gone.
  The scenario's header comment says why the resubmit settles the seed.
- **Go replay.** `go test ./pkg/wshrpc/wshserver -run 'TestASameDagResubmitSettlesASeedWrittenOutsideTheDagLock' -count=5`
  passes. The test lives in the new `wshserver_dagseed_test.go` and builds on the JSON-dag fixture of
  `TestDagSubmitAndAction`.
  1. A goroutine holds `orchestrate.WithDagMutation` with a snapshot of the dag loaded before the test writes a
     failed `final` with `wstore.DBUpdate(ctx, dag)`. That is what `seedDag`'s `object.UpdateObject` ends in
     (`ObjectService.UpdateObject`).
  2. The test starts a same-proposal `DagSubmitCommand`. It has not returned while the lock is held.
  3. The goroutine commits its snapshot and releases the lock. The resubmit returns, and the stored `final` is the
     stale one: round 2's lost seed.
  4. A second seed followed by a second resubmit keeps `final` failed.
- **Syntax and docs.** `node --check scripts/cdp/scenarios.mjs` passes. `docs/reference/cdp-run-fixtures.md`'s "A run
  with a final stage" section states the corrected rule (D11).
- **Scenario steps.** All five `final-rerun` steps pass in this plan's Final. The worker runs no CDP and lists the
  scenario under Not verified:
  - step 1: the sheet offers Rerun final stage;
  - steps 2 and 3: clicking it reruns the stage with no error;
  - step 4: reseeded, the Final verification pane offers and reruns it;
  - step 5: reseeded after step 4's rerun, the palette lists and runs it.

### Task 3: Make the wake settle tests deterministic
**Depends on:** none
**Chunk:** TestWakeThatExitsAfterTheSettleTimeoutKeepsTheReason (wshserver_agentsleep_test.go) failed once in run aebf7808's merge Verify and passed 8/8 alone: flaky
**Files:** `pkg/wshrpc/wshserver/wshserver_agentsleep_test.go`

Goal: spec D12–D13. Rewrite `TestWakeThatExitsAfterTheSettleTimeoutKeepsTheReason` and
`TestWakeSlowerThanTheSettleTimeoutStillClearsTheMarks`. No production code changes.

Acceptance:
- **Shape.**
  - Neither test swaps `wakeSettleTimeout`.
  - Each wraps the sleep world's `updateBlockMeta` to record every write's context deadline and to stall 30 ms
    before the write.
  - The exit (or the report-in) is seen only on a poll after the first, and `tE` is stamped there.
  - Each asserts that the reason was recorded (or the marks cleared), with a deadline no earlier than
    `tE + wakeSettleTimeout`.
- **Runs.** `go test ./pkg/wshrpc/wshserver -run 'TestWakeThatExitsAfterTheSettleTimeoutKeepsTheReason|TestWakeSlowerThanTheSettleTimeoutStillClearsTheMarks' -count=20`
  passes.
- **Replay, in the worker's report.**
  - The old bodies, given the same 30 ms stall, fail every run.
  - With `runWake`'s settle context moved before the wait loop, which is 51ea9beb1's bug, both new tests fail. That
    edit is temporary and is not committed.
