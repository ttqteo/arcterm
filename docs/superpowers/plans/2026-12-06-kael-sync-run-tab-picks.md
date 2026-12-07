# Kael sync 12-04, chunk 8: Run tab picks and the blockcontroller trio

Ports Kael's Run tab picks onto main's own views (no workspace pane) and the blockcontroller trio onto main's
crash-sleep and session test. Every decision and every commit not taken, with why, is in the spec. Read a Kael commit
with `git show <hash>`; Kael's tree is `kael/main`. Main's shape wins: where a Kael file has no main counterpart, the
behaviour goes into the main file the spec names, never into a new copy of Kael's file.

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-06-kael-sync-run-tab-picks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller ./pkg/orchestrate ./pkg/waveobj`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed kael1113-final-stage kael1113-tree-lanes ended-row-changes`

### Task 1: Wire fields: proc stamps, exit record keys, Final verdict text
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/blockcontroller/blockcontroller.go`, `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/wtype.go`, `pkg/waveobj/metaconsts.go`, `frontend/types/gotypes.d.ts`

Fields only, no behaviour; then `task generate` (never hand-edit the generated files). The names other tasks rely on:
- `BlockControllerRuntimeStatus.ShellProcStartTs` / `ShellProcExitTs` → json `shellprocstartts`, `shellprocexitts`
  (int64 UnixMilli, omitempty), as Kael 3728858b3.
- Block meta keys `cmd:startts`, `cmd:exitts`, `cmd:exitcode` → `MetaKey_CmdStartTs`, `MetaKey_CmdExitTs`,
  `MetaKey_CmdExitCode`, as Kael 56769897f's `wtypemeta.go`.
- `waveobj.FinalStage.VerdictText` → `verdicttext` (string, omitempty), as Kael 9d981e3d3's `wtype.go`.

Acceptance: `go build ./...` and `task check:ts` pass; `frontend/types/gotypes.d.ts` carries the three wire names.

### Task 2: Go: pre-session exit kept, stamps set, exit record across a restart; verdict text kept
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/blockcontroller/blockcontroller.go`, `pkg/blockcontroller/shellcontroller.go`, `pkg/blockcontroller/blockcontroller_test.go`, `pkg/orchestrate/final.go`, `pkg/orchestrate/verifier_test.go`, `pkg/orchestrate/finalshots_test.go`

Port the behaviour of Kael 3728858b3, 8488de08b and 56769897f onto main (spec "1."), and `applyFinalVerdict` setting
`f.VerdictText = v.text` for both verdicts (spec "3.", Kael 9d981e3d3's `final.go`).

Rules: `keptBeforeSession(blockMeta, tabMeta)` is: tab meta `session:agent` set, `crashSession(blockMeta) == ""`
(`agentcrash.go`: transcript stem, pi path, else `restoreSession(cmd:args)`), and no `cmd:closeonexitforce`; not Kael's
`agent:transcripts`. `agentShouldCloseOnExit` returns false for it; every other block goes on to main's crash-sleep and
close as today (`agentcrash.go` unchanged). Keep main's `checkCloseOnExit(blockId, exitCode, exited, stopped, inTurn)`
signature and its `stoppedOnPurpose` / `shuttingDown` checks; only the tab-meta read moves into a `blockTabMeta`
helper. A quit's kills (`shuttingDown`) write no exit record. Main already has `maintest_test.go`: do not add Kael's
TestMain.

Acceptance:
- `go test ./pkg/blockcontroller -run 'TestKeptBeforeSession|TestAgentShouldCloseOnExit|TestResyncKeepsPreSessionExit|TestPreSessionExitRecord|TestProcStamps|TestCrashSleepMarksSession'`:
  an agent tab with no transcript path and no resume args is kept on any exit code; one with a transcript path, or
  with only resume args in `cmd:args`, is not kept (closes or crash-sleeps as before; `TestCrashSleepMarksSession`
  still passes unchanged); `cmd:closeonexitforce` closes it; a plain terminal is unchanged; a non-forced resync of a
  kept done controller does not restart it and keeps its stamps; a forced one restarts it and clears the exit stamp; a
  non-forced resync with no controller and an exit record registers a done controller with the record's stamps; a
  forced resync drops the record; a failed start sets only the exit stamp.
- `go test ./pkg/orchestrate -run 'TestFinalVerdicts|TestAppendRoundKeepsThePastFinal'`: the stage keeps the verdict
  text whole for pass and fail (`TestFinalVerdicts`), and `AppendRound`'s past round keeps it
  (`TestAppendRoundKeepsThePastFinal`, extended with a `VerdictText`).

### Task 3: Chat's empty state reads a pre-session exit, with Restart
**Depends on:** Task 2 (the kept block its scenario shows and, through Task 1, the status fields)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatempty.ts`, `frontend/app/view/agents/chatempty.test.ts`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/agentcontrollerstore.ts`, `frontend/app/view/agents/agentcontrollerstore.test.ts`, `scripts/cdp/scenarios-agent-start-failed.mjs`

Spec "2.". Read Kael's `notranscriptmodel.ts` (`git show kael/main:frontend/app/view/agents/notranscriptmodel.ts`) for
the wording, the peek rule and the exit-banner list; port them into main's `chatEmptyView` as a new phase `exited`,
not as a new view or file. `agentcontrollerstore.ts` keeps each block's start/exit stamps and exit code from the
`controllerstatus` event and reads the status once when a block's Chat mounts, so a reload shows the same state (Kael
177abf5ad's `agentcontrollerstore.ts` and its test show the shape). The peek reads the terminal's screen the way main's
Chat screen card already does (`screendialog.ts` and its caller). Restart calls `resyncController({ ..., forcerestart:
true })` (as `claudeaccount.ts` does), and the empty state returns to `starting` when the controller runs again. Main's
`failed` phase (`startError`) is unchanged.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatempty.test.ts frontend/app/view/agents/agentcontrollerstore.test.ts`:
  exited title/detail for a non-zero exit, exit 0, and a failed start (no "after"); the peek drops trailing blank rows
  and exit banners and keeps the last 6; a running status reads `starting`; `startError` still reads `failed`; the
  store keeps the stamps from an event and from the mount read, and clears the exit on `running`.
- Scenario `agent-start-failed` gains steps (make the block as the scenario already makes agent tabs: a tab with
  `session:agent` meta whose block runs a command that prints a line and exits 3 at once, no transcript path, no resume
  args, nothing written to disk): (a) the tab stays and Chat shows `data-chat-empty="exited"` with "exit 3", the
  printed line in the peek and a Restart button; (b) after a remount of that agent's cell (switch away and back) it is
  still exited with the same exit stamp; (c) Restart runs it again (status `running`, or exited again with a newer
  start stamp). Screenshot of (a).

### Task 4: Final stage pane: rounds keep their verdict, and the Tests card
**Depends on:** Task 1 (the `verdicttext` field on `FinalStage` in `gotypes.d.ts`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/finalstage.ts`, `frontend/app/view/agents/finalstage.test.ts`, `frontend/app/view/agents/finalstageviews.tsx`, `frontend/app/view/agents/finalstagepane.tsx`, `frontend/app/view/agents/testoutput.ts`, `frontend/app/view/agents/testoutput.test.ts`, `frontend/app/view/agents/testcard.tsx`, `scripts/cdp/scenarios-kael1113-final.mjs`

Spec "3." and "4.". `pastRoundExtras` (`finalstage.ts`) reads a round's `verdicttext`, falling back to its `detail`; a
past round with either opens to it; an ended current stage that passed shows its verdict text in `FinalOutcome`
(`finalstageviews.tsx`). Port Kael's `testoutput.ts` and its test (`git show kael/main:frontend/app/view/agents/testoutput.ts`,
with 3d72473fd's final-verify parser and 7d227f430's blank-line fix) as a new pure file, and a `TestCard` in a new
`testcard.tsx` drawn in main's look (DESIGN.md, `@theme` tokens; no Kael `BashCardShell`). In `FinalStagePane`, the
shown step's running tail or kept output that parses draws the card above main's `FinalOutput` / `FinalKeptOutput`;
output that does not parse draws as today.

Acceptance:
- `npx vitest run frontend/app/view/agents/testoutput.test.ts frontend/app/view/agents/finalstage.test.ts`: go -json,
  go -v, go plain, vitest and final-verify report outputs parse to the right counts and failures; non-test output
  returns null; blank lines inside a failure's detail do not end it; a past round with verdict text opens to it, a fail
  with only `detail` opens to that, one with neither does not open.
- Scenario `kael1113-final-stage` gains steps, laying the rounds and the kept output onto its fixture run as it already
  lays its stage: (a) a past round that passed opens to its verdict text (`data-final-past-round-detail`); (b) an ended
  current stage that passed shows its verdict text in the pane's outcome; (c) a step whose kept output is test output
  shows the Tests card with its counts and a failure row (`data-test-counts`, `data-test-failure`). Screenshots of
  each.

### Task 5: An ended worker's and the ended verifier's Changes from the land commit
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentdiffnav.ts`, `frontend/app/view/agents/agentdiffnav.test.ts`, `frontend/app/view/agents/railstore.ts`, `frontend/app/view/agents/railstore.test.ts`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/runlineagestore.ts`, `scripts/cdp/scenarios-ended-row-changes.mjs`, `scripts/cdp/scenarios.mjs`

Spec "5." (read its rows, sources and fallback exactly). Read Kael 37888e759 for the shape (`finishedRowRange`, merge
facts, sealed fallback, Final round reload key) and write it onto main's `railstore.ts` `loadRailForAgent` /
`showRailState` and the rail's Changes, which today draw `SealedFiles` for an ended row (`agentdetailsrail.tsx`). The
rows: the ended worker row (`ended:<run>:<task>`) and the ended verifier row (`ended:<run>:verifier:<id>`,
`runlineage.ts` `endedVerifierId`; `runlineagestore.ts` gives it `files: []` today). The task's commit is its lane
tip's entry in `digest.report.commits[]` (lane from `digest.lanes`; main records one squash commit per lane, on the tip
only: `pkg/orchestrate/digest.go` ~845), not Kael's `persistMergedTask`. The verifier row's range is the lead's
`run.basecommit` (on the lead's `Run`, as `agentdiffnav.ts` `diffScopeOfRun` reads it; not on the dag)
`..dag.final.commit`. `loadRailForAgent` reads the run named by the row id through `runInfoAtom(runId)` and the lead's
`Run`. Open on Diff opens the same range through main's `openDiff` / `runDiffScope`. Keep `SealedFiles` as the
fallback, with one line saying why (not landed yet / not recorded / does not resolve). The Final stage's own row
(`isFinalStageId`) is unchanged.

Acceptance:
- `npx vitest run frontend/app/view/agents/agentdiffnav.test.ts frontend/app/view/agents/railstore.test.ts`:
  `finishedRowRange` gives a lane tip's commit range for the tip and for an earlier task of the same lane, lists the
  lane's tasks it landed, gives the verifier row's `basecommit..final.commit` with its round, and falls back to sealed
  (with its reason) when the tip has not merged or no commit is recorded; a read whose commit does not resolve lands
  the sealed fallback with its reason.
- New scenario `ended-row-changes` in `scripts/cdp/scenarios-ended-row-changes.mjs`, registered in `scenarios.mjs`: a
  temp git repo with one squash commit landing a two-task lane's files and a fixture run whose digest records it on the
  lane's tip: (a) focusing the lane's first task's ended row lists its own files first with diffs, the other task's
  files under "Also in this commit", and the commit line; (b) Open on Diff opens the Diff surface on that range; (c) a
  task whose lane has no recorded commit shows the sealed list and the why line; (d) the ended verifier row lists
  `basecommit..final.commit` with its round. Temp repo and fixtures removed in teardown. Screenshots of (a), (c), (d).

### Task 6: The rail's lane rows carry their time
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/runrail.ts`, `frontend/app/view/agents/runrail.test.ts`, `frontend/app/view/agents/runrailsections.tsx`, `scripts/cdp/scenarios-kael1113-timeline.mjs`

Spec "6.". `laneRows(dag, digest, events, now)`: a working row "working · 12m" since `TaskNode.spawnedts`; an asking
row "asks you · 3m" since the task digest's `askts`; a failed row keeps its state word and adds the time since the
task's latest failure event ("verify-failed · 2m ago"; event kinds `task-failed`, `task-verify-failed`,
`task-review-failed`, `task-merge-failed`); a row whose source is missing keeps today's bare word; queued, lead and
done rows unchanged. `Lanes` and the other caller in `runrailsections.tsx` (line ~490, `laneTasks`) pass the run's
events (`useRunEvents`, already loaded there) and the surface's `nowAtom`.

Acceptance:
- `npx vitest run frontend/app/view/agents/runrail.test.ts`: each state's text with its source present and missing;
  the existing failed-text assertions now read "<state> · N ago" where a failure event is given, unchanged otherwise.
- Scenario `kael1113-tree-lanes` gains a step: seed one task in a working state with a `spawnedts` some minutes back on
  the fixture dag (the scenario's real t-1 worker stops at once, so do not rely on it), and read `[data-lane-text]` for
  that lane: it reads "working · Nm". Its existing `/verify-failed/` match still passes (the word is kept).

### Task 7: CHANGELOG and hand checks
**Depends on:** Task 3 (its pre-session exit line describes it), Task 4 (its Final rounds and Tests card lines describe it), Task 5 (its finished-task Changes line describes it), Task 6 (its lane time line describes it)
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/hand-checks.md`

One line each, written for the user, in CHANGELOG's top section: Fixed: an agent that exits before it starts a session
keeps its tab, and Chat says why with Restart; Added: a Final round keeps the verifier's verdict, and the Final stage
pane draws test output as a Tests card; Changed: a finished task's Changes show the diff of the commit it landed in;
Changed: the run's lane rows say how long a task has been working, asking or failed. Read the merged code first and
word each line to what landed. In `docs/hand-checks.md`, a `- [ ] (arcterm) …` line under today's date for each motion
the tasks' reports say they could not watch (the Restart transition in Chat, a past round opening).

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
