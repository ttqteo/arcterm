# Final rounds, the final-rerun seed race, and the wake settle flake (initiative 39803de1, chunks 34, 33, 38)

Run 597c5779 closes three chunks of "Orchestrator engine follow-ups". The kickoff decides each call. It says:
- No new engine features: only what each chunk names is built.
- The run fails if a change makes a run lose a lane's commits or uncommitted edits, or land the wrong commits on main.

**Path: architectural, fast track (3 tasks).** Chunk 33's fix is in a CDP scenario. The lead of this run is an
agent an Arc run started (`ARC_RUN_AGENT`), so it runs no CDP. The engine's Final is the only live pass that scenario
can get, and a bounded run has no Final. The final stage also runs Verify unscoped on the merged result. That covers
the whole `pkg/orchestrate` and `pkg/wshrpc/wshserver` suites that run 7042478f still owed. The three tasks share no
file, so they run side by side.

## Chunk 34: three final rounds, and a round the human grants after the last fails

The source is bb4b4605f (remotes/kael/main, 2026-10-26). It does not cherry-pick onto today's code. Run 7042478f has
since changed `submitFixRound` (`FixPlanInTree`) and the failed Final's detail, so the port re-applies what the commit
does onto today's code.

- **D1. `MaxFinalRounds` goes from 2 to 3.** The engine runs the first round and two fix rounds on its own. *Why:*
  run aebf7808 stayed on two rounds and left this port as chunk 34. Its round-2 Final failed on one step out of 29.
  A third round would have been round work.
- **D2. `wsh jarvis dag submit --round --granted "<the human's words>" --plan <fix plan>` takes one round past a
  failed last round.**
  - `CheckFixRound(g, granted)` accepts a grant only when two things hold: the stage failed, and its round is
    `>= MaxFinalRounds`.
  - A granted round is "the last" again, because `finalFailedWake`'s `last` is `Round >= MaxFinalRounds`. A failed
    granted round therefore comes back to the human the same way.
  - The grant is refused in three cases: with a round left (drop `--granted`), after a passed or unverified last
    round, and on a cancelled dag.
  - A blank grant is no grant, and the usual refusal follows.
  - A grant longer than `MaxReviewNoteLen` is refused.
  - `--granted` without `--round` is refused, both by the CLI and by `DagSubmitCommand`. The server check catches
    callers other than the CLI; without it, a grant sent with no round would be ignored silently.

  *Why:* the engine cannot tell a nearly fixed run from one chasing a flake, so only the human can lift the cap. This
  is the fork's own reasoning.
- **D3. A grant is refused on an autonomous run.** *Why:* nobody is at the cockpit to grant it. `AutonomousRules`
  already tell the lead to complete held after the last round, and the autonomous last-round wake stays as it is.
  An autonomous lead also reads the asking rules, whose final-failed rule now offers `One more round`. So
  `AutonomousRules`' "Final stage failed after the last round" sentence forbids `--granted` beside `--force-land`:
  "never with `--force-land`, and never a round with `--granted`". `TestOrchestrationRulesAutonomous` pins it the way
  it pins `--force-land`. (Added after the plan review.)
- **D4. Granting posts the human's words to the run's channel after the round commits** (`PostQuiet`: "the human
  granted round N, past the last: <words>"). *Why:* that line is the record of who lifted the cap. The fork posts it
  the same way, after the commit, so a refused round posts nothing.
- **D5. The texts follow the new count.**
  - The lead's final-failed rule: "at most 2 rounds" becomes "while the wake gives you one: the engine counts the
    rounds". The last-round ask offers `One more round` beside `Land anyway` and `Keep the land held`, with the
    `--granted` command for that answer.
  - The asking last-round wake appends `grantedRoundOption`.
  - `CheckFixRound`'s last-round refusal reads "no fix rounds left; put it to the human, who can grant one more".
  - `roundLeftLine` starts "A round is left", because with three rounds, two can be left.
  - Today's other additions to these texts stay: the rerun exception, `land queued` and `land resolving`, and the
    round-work definition.
- **D6. No change on the land path.** A granted round goes through `AppendRound`, as any round does. Its tasks are
  cut from the landing head, and the final stage runs again on the merged result. The grant changes only the cap
  check. It cannot drop a lane's commits or change what lands, and a failed granted round holds the land as any
  failed round does (kickoff failure criteria).
- **D7. The docs are `docs/guide/orchestrator.md` (in Vietnamese, as that guide is) and `docs/guide/plan-format.md`.**
  The fork's `docs/orchestrator-guide.md` no longer exists.
- **D14. The arc-view mod's prompt fixtures are regenerated, not left frozen.**
  - `TestViewModFixtures` (`pkg/orchestrate/viewmod_fixtures_test.go`) pins `claude/arc-view-mod/testdata/*.txt` to
    the live prompts. The mod's vitest suite (`claude/arc-view-mod/hooks/prompt-core.test.ts`) parses them.
  - On the base (35a72dfae) the test fails: run 7042478f changed the worker brief and left `worker.txt` behind, taking
    it for a frozen fixture.
  - D5's change to the lead's rules makes `plan-lead.txt` and `plan-lead-replacement.txt` drift too. D3's change to
    `AutonomousRules` makes `autonomous-on.txt` and `lead-goal-autonomous.txt` drift.
  - Task 1 rewrites all of them with `ARC_UPDATE_VIEWMOD_FIXTURES=1` and runs the mod's suite on them. *Why:* every
    failing step holds the land, one already on the base included. The final stage runs this test in its unscoped
    Verify, and Task 1's merge Verify runs `pkg/orchestrate`.
- The wshrpc field `CommandDagSubmitData.Granted` (`json:"granted,omitempty"`) is regenerated with `task generate`,
  never hand-edited.

## Chunk 33: the final-rerun scenario's reseed loses to a tick

- **D8. The race is in the scenario, not in the engine.**
  - The tick's commit replaces the whole dag with a snapshot it loaded under the dag lock. The engine documents that
    this is sound only while every dag writer holds that lock (`pkg/orchestrate/engine.go`, the commit block;
    `WithDagMutation` in `mutation.go`).
  - `seedDag` (`scripts/cdp/scenarios.mjs`) writes through `object.UpdateObject`, outside that lock. Any tick that
    loaded the dag before the seed writes its copy over the seed when it commits. That can be the tick
    `DagActionCommand`'s `final-rerun` case schedules after `RerunFinalStage`, or the watchdog's tick every 30 s.
  - `seedDag`'s read-back can pass before that commit lands, and so can t-8's nudge, which reseeds only until the
    row shows.
  - The tick after a rerun is correct: on a dag whose tasks all landed, it is what starts the stage's commands again.
    The state the fixture builds, a failed stage while a task is still at work, never occurs in a real run.
  - Changing when the engine ticks would leave the watchdog's overlap in place.
- **D9. The fix: `frSeedFailed` seeds, then settles the seed with a resubmit of the same dag as a barrier.**
  - It sends `dagsubmit` again with exactly the data the arrange submitted, which the arrange keeps on `ctx`. Then it
    reads the stored stage. If the seed did not survive, it seeds again, at most 5 times, then throws naming the
    stored stage.
  - *Why this is deterministic:* a resubmit of the same proposal is taken as a retry (`SameDagProposal`). It runs one
    tick, `orchestrate.Schedule`, before it answers (`DagSubmitCommand`).
  - That tick queues on the dag lock behind any tick holding it. So by the time the RPC returns, every tick that
    loaded the dag before the seed has committed. If the seed is still stored then, every later tick loads it.
  - Step 4's `nudge` and its comment go: the seed now holds before the scenario reads the page.
  - Step 5 reseeds after step 4's rerun through the same `frSeedFailed`.
- **D10. A Go test replays the race and pins the barrier.** It lives in `pkg/wshrpc/wshserver`.
  - A snapshot loaded under `orchestrate.WithDagMutation` before an out-of-lock seed, and committed while the lock is
    still held, loses the seed. That is round 2's failure. The seed is written with `wstore.DBUpdate`, which is what
    `seedDag`'s `object.UpdateObject` ends in (`ObjectService.UpdateObject`).
  - A same-dag `DagSubmitCommand`, started while that lock is held, has not returned before the lock is released.
    After it returns, the stale snapshot is what is stored.
  - A reseed followed by another resubmit keeps the seed.
  - *Why:* the scenario's barrier rests on the resubmit's tick running before the RPC answers. If that tick were made
    asynchronous, the scenario would race again with nothing to say so.
- **D11. `docs/reference/cdp-run-fixtures.md` gets the corrected rule.** Its "A run with a final stage" section says
  the engine never touches a seeded `final` on a dag with a task at work. The tick does not change the stage, but a
  tick that loaded the dag before the seed writes its whole copy over it. A seed that a later step depends on is
  settled with the same-dag resubmit.

## Chunk 38: TestWakeThatExitsAfterTheSettleTimeoutKeepsTheReason

- **D12. The flake is still there.**
  - Neither the test nor `runWake`'s `settle` has changed since 51ea9beb1 (2026-10-23). The 8 later edits to
    `wshserver_agentsleep_test.go` touched other tests.
  - The timing it depends on: the test shortens `wakeSettleTimeout` to 20 ms, and the sleep world's fake
    `updateBlockMeta` refuses a write whose context is over. So the reason is recorded only if the goroutine gets
    from `context.WithTimeout` in `settle` to the fake's `ctx.Err()` within 20 ms of wall clock.
  - On a machine busy with a merge Verify, a goroutine stalled past 20 ms loses the write, and `agent:wakefailed`
    reads empty. An idle machine never stalls that long there, which is why the test passed 8/8 alone.
  - `TestWakeSlowerThanTheSettleTimeoutStillClearsTheMarks` has the same 20 ms window, in `awake`'s settle.
- **D13. The fix: the tests check the property directly instead of racing it.**
  - The tests keep the production `wakeSettleTimeout` (10 s).
  - A wrapper around the fake records each write's context deadline. It stalls 30 ms before the write, standing in
    for the loaded machine.
  - The agent's exit (or report-in) is seen only on a poll after the first, stamped `tE` there.
  - The test asserts two things: the write that records the reason (or clears the marks) went through, and its
    deadline is no earlier than `tE + wakeSettleTimeout`.
  - A settle context made before the wait, which is the bug 51ea9beb1 fixed, has an earlier deadline, so the test
    still catches it, without a short timeout a busy machine can overrun.
  - Both tests are fixed: they live in the same file, depend on the same timing, and take the same fix.
