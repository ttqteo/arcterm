# Kael sync 12-04, chunk 8: Run tab picks and the blockcontroller trio

Initiative `e6cc6bed` ("Kael sync 12-04: port Kael's work since 45edf22ed, main's shape wins"), chunk 8: "Agent view:
Run tab Graph, Final rounds, finished rows, workspace pane, Tests card, pre-session exit states". Written against main
at 534e999c0 (the chunk was written at 1aa9489e5, about 285 commits earlier). Kael's work is on `kael/main`.

## The one call that shapes the rest

Kael's "Run tab" is a tab of Kael's **workspace pane** (`workspacepane.tsx`, `workspaceruntasks.tsx`,
`workspacerungraph.tsx`, `workspacefinaltab.tsx`, `workspacetasktab.tsx`, `workspacechangestab.tsx`, ...). Main has no
workspace pane: two earlier syncs rejected it (`docs/superpowers/specs/2026-11-25-kael-sync-boards-drawings-design.md`
line 15, `2026-12-05-kael-sync-agent-workers-design.md` line 184). Main's own places for the same things are:

| Kael's place | Main's own |
|---|---|
| Run tab Tasks / Activity | the details rail's Run section (`runrailsections.tsx`, `runrail.ts`) |
| Run tab Graph (Lanes, Focus board) | the rail's Lanes, and the DAG modal's graph (`orchestrate/daggraph.tsx`, `dagnodes.tsx`, `dagpeekcard.tsx`) |
| Final tab (rounds) | the Final stage pane (`finalstagepane.tsx`, `finalstageviews.tsx` `FinalPastRounds`) and rail (`finalstagerail.tsx`) |
| Task tab (finished task) | the rail's Task section (`TaskSection`), the DAG modal's task peek (`dagtaskpeek.tsx`) |
| Changes tab of a finished row | the rail's Changes for an ended row (`agentdetailsrail.tsx` `SealedFiles`) |
| Run tab done body (report / evidence) | the run sheet (`jarvis/runsheet.tsx`, `RunReportView`), Library's run detail |
| no-transcript states in Kael's Rendered view | Chat's empty state (`chatempty.ts`, `chatpane.tsx` `ChatEmpty`) |

So the workspace pane itself is **not taken**, and every pick below lands in main's place for it. This follows the
initiative's non-goal ("only the named picks are ported onto main's views") and its failure criterion (no second view
beside main's own).

## Picks taken

### 1. Pre-session exit kept (blockcontroller trio 3728858b3, 8488de08b, 56769897f)

An agent tab whose process exits **before it ever reported a session** now keeps its block and tab instead of closing
2 s later, so Chat can say why it died and offer a restart.

- **Session test on main:** "no session to resume", the same test main's crash-sleep already makes:
  `crashSession(meta) == ""` (`agentcrash.go`: Claude's transcript stem from `agent:transcriptpath`, pi's transcript
  path, else `restoreSession(cmd:args)`). Kael tested `agent:transcripts`, which main does not have; main stamps
  `agent:transcriptpath` on a harness's first hook report (`cmd/wsh/cmd/wshcmd-agenthook.go:911`, `wshcmd-agyhook.go:101`,
  `wshcmd-codexhook.go:82`), and a woken or restored agent names its session in `cmd:args`. One pure rule,
  `keptBeforeSession(blockMeta, tabMeta)`: tab meta `session:agent` set, `crashSession(blockMeta) == ""`, and no
  `cmd:closeonexitforce`. `agentShouldCloseOnExit` and `ResyncController` both use it.
- **Order against main's crash-sleep:** crash-sleep sleeps only a block with a session to resume, and that block is
  never `keptBeforeSession`; so the two never claim the same block and the order does not matter. A block with a
  session goes on to crash-sleep and close exactly as today (`TestCrashSleepMarksSession` "no transcript yet", a block
  with resume args, is still slept). Nothing in `agentcrash.go` changes. *(Revised after plan review round 1: the first
  draft tested only `agent:transcriptpath`, which would have kept a block main crash-sleeps today.)*
- **Stamps:** `BlockControllerRuntimeStatus` gains `shellprocstartts` and `shellprocexitts` (UnixMilli); a failed start
  sets only the exit stamp; a restart clears the exit stamp (`markRunning` / `markExited`, as Kael).
- **Resync:** a non-forced resync of a done controller that `keptBeforeSession` holds returns without restarting it (a
  terminal's first layout resyncs without force; an app reload would otherwise relaunch it). A forced resync (Restart)
  runs it again.
- **Across a wavesrv restart:** the exit writes `cmd:exitts`, `cmd:exitcode`, `cmd:startts` to the block (both exit
  paths: process exit and failed start). A non-forced resync that finds no controller and a kept record registers a
  done controller from it with the same stamps; a forced resync drops the record before it runs the block. A quit's
  kills are not recorded (main's `shuttingDown`), so an agent still starting at quit starts again on the next launch.
- **Run workers are not excluded.** A worker's outcome reaches the engine through `AgentOutcomeHook` at exit
  (`pkg/jarvis/onexit.go`), not through the block's deletion, so keeping its tab changes nothing for the run; the kept
  tab shows the person why it died. `wcore/parktabs.go` parks tabs of ended runs as before.
- Main already has `pkg/blockcontroller/maintest_test.go` (a real wstore for the package's tests): Kael's TestMain part
  of 8488de08b is not taken.

### 2. Chat's empty state reads a pre-session exit (folds Kael 177abf5ad / dec8d7bfe's exited state)

`chatEmptyView` gains phase `exited`: title "<Harness> exited before it started a session", a detail "exit N · after
Xs" (or "failed to start" for main's start-failed exit code), the last few lines the terminal printed (trailing blanks
and the controller's own exit banner dropped), and a **Restart <Harness>** button that runs a forced resync through
`agentcontrollerstore.restartAgentProcess` (over `resyncController`). The proc stamps come from the controller status:
the store keeps them from the `controllerstatus` event and reads the status once on mount, so a reload still shows the
exited state with the same times. Main's existing `failed` phase (a controller that refused to start, `startError`) stays as it is.

A message sent from Chat's box in this state does not restart the agent (follow-up run 6904fb40): the send finds no
process (`processGone`, at stage `type` or `enter`), `exitedBeforeSession` (`chatempty.ts`: process done, awake, no start
error, no transcript path) skips `wakeAgent`, and `exitedFailure` puts the text back in the box with a toast pointing at
Restart. The roster does not list such a tab, so a wake could not reach it, and a pre-session exit is usually a launch
failure the person should see before restarting. An agent that exited after its session started keeps the wake path.

Every composer sends through `useAgentSend`, the compact ones too (a Cockpit card, the Idle list), and those have no
Restart of their own (follow-up run cdcbc119). So the toast carries the Restart itself (`SendFailure.restart`, a toast
action running `agentcontrollerstore.restartAgentProcess`, the one forced resync Chat's button runs too), and the send
seeds the controller status before it decides, since only Chat seeds it as it mounts and a reload loses the events. A
wake that fails is worded in the person's terms (`wakeFailure`): "not asleep" is a controller still starting (send
again once it is up), and the roster's "not a live agent session" refusal offers Restart instead of showing wavesrv's
words.

Not taken: Kael's Rendered-view component and its "starting with terminal peek" state. Main's Chat already has a
starting state, and the Rendered view is a non-goal.

### 3. Final rounds keep the verdict (Kael 9d981e3d3, backend part, folded into main's Final stage pane)

`FinalStage.VerdictText` (`verdicttext`): `applyFinalVerdict` keeps the verifier's text for both verdicts (today only a
fail's text survives, as `Detail`; a pass's is only posted to the channel). A past round copies it with the stage. In
main's Final stage pane, a past round opens to its verdict text (a fail falls back to its `Detail` as today, older
rounds with neither do not open), and an ended current stage that passed shows its verdict text in `FinalOutcome`.

Not taken from 9d981e3d3: Kael's Final tab (round switch, sections) is the workspace pane's; the screenshot `filesteps`
tagging (report.mjs, final-verify.mjs, finalshots.go, `h.shot` step tags) has no consumer outside that tab (YAGNI).
Not taken: 0ac27c206 (drops the past rounds' screenshots link: on Kael the Final tab opens them; on main this link is
the only way), f2d3946be (Kael's Final tab Changes counts and verifier wording, `finalTabView` only).

### 4. Tests card in the Final stage pane (Kael 3d72473fd, 7d227f430 testoutput part)

A pure parser, `testoutput.ts` (ported from Kael: `go test -json`, `-v` and plain, vitest, and Arc's own CDP report
format that `final-verify.mjs` prints), and a `TestCard` (counts: passed / failed / skipped; one row per failure with
its name, where, and message; capped with a "N more" toggle). In main's Final stage pane, a step whose shown output
(the running tail or the kept output) parses as test output draws the card above main's coloured output; output that
does not parse draws as today. Includes 7d227f430's blank-line fix in the parser.

Not taken: the Final stage pane "in the transcript look" (fc96f261f, f72ac5575, afe9ef2d8): a restyle to Kael's Rendered
transcript, a non-goal; main's pane keeps its look. Not taken: a Tests card on Chat's bash steps: that is Kael's Rendered
transcript (`renderregistry.ts`, `toolrenderers.tsx`); main colours test output in Chat (`outputtone.ts`).

### 5. Finished rows: an ended worker's Changes from its land commit (Kael 37888e759, folded into main's rail)

Today the rail lists an ended worker's sealed files with counts and no diff (`SealedFiles`, for the ended worker row
`ended:<run>:<task>`), and the ended verifier row (`ended:<run>:verifier:<id>`) draws an empty `SealedFiles` (its files
are `[]`, `runlineagestore.ts`). With this pick:

- **Ended worker row:** reads the commit its lane landed as. Main records one squash commit per lane, on the lane's tip
  only (`pkg/orchestrate/digest.go` ~845: `digest.report.commits[]` holds `{taskid: <tip>, commit}`), so the task's
  commit is its lane's tip's (lane from `digest.lanes`), when the tip merged. It is read as `parent..commit` at the run's
  checkout root: the task's own sealed files first, with diffs that open like any rail change and an **Open on Diff**
  for the same range, then the commit's other files under "Also in this commit", and one line naming the commit and the
  lane's tasks it landed. When there is no commit (the lane's tip has not merged, or nothing was recorded) or it does
  not resolve (gc'd, another clone), the list falls back to today's `SealedFiles` with a line saying why.
- **Ended verifier row:** reads the lead's `run.basecommit` (on the lead's `Run`, as `agentdiffnav.ts`
  `diffScopeOfRun`, not on the dag) `..dag.final.commit`, with a line naming the commit and its round, and reloads when
  a new round's commit arrives. Without a Final commit it keeps today's empty list.
- `loadRailForAgent` gets the run from the row's id (`ended:<run>:…`) through `runInfoAtom(runId)` (dag, digest) and
  the lead's `Run` as main's run reads do; the range is one pure function (`finishedRowRange`) shared by the read and
  the Open on Diff button.
- The Final stage's own row (`isFinalStageId`) is not changed: its rail is the Final section only, with no cwd.

Not taken: 7a76b3381 (finished rows get the workspace pane, not the rail), 9976470c6 (Task tab board: main's Task
section and DAG task peek are its own), 5fe1aa552 (a done run's report in the Run tab: main never removed its run sheet,
which still draws `RunReportView`). *(Revised after plan review round 1: lane-tip commit, the verifier row instead of the
Final stage row, `run.basecommit`.)*

### 6. Graph: lane rows carry their time (Kael b46ad3099, folded into main's rail Lanes)

Main's Lanes already read a state word and "waits on t-3, t-4". The pick adds the time Kael's rows carry, each from a
named source; a row whose source is missing keeps today's bare word:

- working: "working · 12m" since `TaskNode.spawnedts` (restamped each attempt, so it is the current attempt's time;
  `runningFor`'s `firstactivity` is stamped once and never revised, so it is not used here);
- asks you: "asks you · 3m" since the task digest's `askts`;
- failed: "<state> · 2m ago" (the state word stays, e.g. "verify-failed · 2m ago", so readers matching the word keep
  matching) since the task's latest failure event in the run's events (`useRunEvents`, which `runrailsections.tsx`
  already loads; kinds `task-failed`, `task-verify-failed`, `task-review-failed`, `task-merge-failed`), as Kael read it.

`laneRows(dag, digest, events, now)` in `runrail.ts`, fed by `Lanes` with the surface's `nowAtom`. *(Revised after plan
review round 1: named sources; the failed word is kept.)*

Not taken: the Focus board and its centre card (c8b7c5c1f, 2048d0355, 412eac990): a second graph of the dag beside main's
DAG modal graph, which the initiative's failure criterion forbids.

## Workspace pane commits not taken, and why

All of these exist for the workspace pane main rejected: a14c66990/c94edf967 lineage (Run tab shell), a82f0dcef (Run
tab Settings view; main keeps `runsettingsmodal.tsx`), 212a0c8e8 (pane key), 2bb9ed3b5 (transcript glide on pane
open), bdcb8ac41 (tree links in the pane), 383de90b3 (pane in Cockpit zoom), f2f08d88c/8e4f2e701/332dcf1a1/6dc546fca
(conductor and Initiative tabs in the pane: chunk 16's conductor already landed on main's views), 9c539a105, f84496ea7,
0068eb2bf, ce7017c93, b76226371, a28507c3b (Hub tabs, chunk 14's call). Other parts of 7d227f430 (CDP fixture races,
phone tail retries, objectservice) are not Run tab work and stay with their own chunks.

## RAM

No long-lived addition: the exit record is three block meta keys, the controller status read is once per mount, the
land-commit read is one git read per focus like the rail's existing reads. No RAM watch line.

## Verification

Each UI change has a step in a scenario the Final runs: `agent-start-failed` (pre-session exit in Chat, kept across a
remount, Restart), `kael1113-final-stage` (a past round's verdict text, the Tests card), `kael1113-tree-lanes` (lane
times), and a new `ended-row-changes` (an ended worker's Changes from its lane's land commit, the fallback, and the ended
verifier row). A real harness exiting before a session is not staged: no harness fails that way on demand at no cost,
and the scenario's real process exit exercises the same controller path.
