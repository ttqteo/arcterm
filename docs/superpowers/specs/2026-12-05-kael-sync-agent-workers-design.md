# Kael sync 12-04, chunk 15: agents start workers, every start through the Token burn gate

Initiative: Kael sync 12-04 (effort e6cc6bed), chunk 15. Port the fork's agent workers (`kael` remote, tip
`902eb174b`) into `main`'s shape. Fork references: `git show kael/main:docs/superpowers/specs/2026-11-20-agent-spawned-workers-design.md`
(the design), `git show kael/main:docs/superpowers/specs/2026-11-26-agent-worker-decisions-design.md` (orphans), the
package `git show kael/main:pkg/agentworker/` (worker.go, start.go, launch.go, lifecycle.go, orphan.go, resume.go,
boot.go) and its callers (`wshserver_agentstart.go`, `wshserver_agentmsg.go`). As in every sync, nothing merges: the
behaviour is rebuilt on `main`'s parts.

The sync's cutoff stays `902eb174b`. Three worker fixes Kael pushed after it (owner, 2026-12-05) are folded in:
`6d7522391` (a worker's turn stays open while a brainstorm check reads, merged as `1d56762bf`), `537deb792` (a closed
tab's card goes, and a closed worker leaves its chunk, merged as `9fc2e74bc`) and the block-start half of
`f14319383`. That commit's other two parts, EC-CHUNK-BUSY and the refused `brainstorm: approved`, serve the conductor
and go to chunk 16.

## Why now

The 11-25 sync declined workers (`docs/open-issues.md`, "Kael sync 11-25, owner decision", and
`2026-11-25-kael-sync-agent-tree-nesting-design.md` "Not taken"): a quick run already gives an agent a visible tab,
a worker adds a claude process each, it spawns with no Token burn gate, and the fork's launch path touches every
agent's start. Chunk 16 (the conductor) needs workers: its brainstorm and design steps are a conversation with a
worker (the worker asks, goes idle, the conductor answers, the worker goes on), which a quick run cannot hold, since
a quick run is one goal that ends in a report and `wsh jarvis complete`. Each 11-25 objection gets an answer below:
the gate (every start asks it), RAM (`main`'s agentsleep puts a finished worker to sleep), and the launch path (no
new launch primitive; the UI's launches are untouched).

## What a worker is

An agent an agent starts with `wsh agents start`: an ordinary agent tab with its own terminal, which the person can
watch, type into, stop or close, nested under the agent that started it (its **parent**). It is not a run: no
branch, review, report, evidence or landing, and it never counts toward `runs:maxactive`. The parent hands it a turn
(the first prompt, then each `wsh agents send`), hears a one-line notice when the worker goes idle after that turn,
and reads the answer with `wsh agents read` or `wsh agents wait`, which already work on any live tab.

## Decisions

**Starting**

- `wsh agents start "<prompt>"` (or `--file <brief>`) prints the worker's tab id. Flags: `--harness`, `--model`,
  `--effort`, `--permission-mode`, `--cwd`, `--worktree`. Harness and model default to the parent's; the permission
  mode defaults to the parent's, and a stricter one may be passed, never a looser one. Each flag maps to claude or
  pi through the route code `wsh runs start` uses (`runroute`); there is no pass-through of raw harness arguments,
  so nothing can drop the hooks or extensions Arc reads live state from. Harnesses: claude and pi.
- With no `--cwd` the worker works in the parent's directory. `--worktree` gives it a new branch off the parent's
  HEAD (main's worktree helper and its junctions), which the parent merges or deletes; Arc merges nothing.
- **A run's agents cannot start workers.** A lead, a run worker, a reviewer or a stage session gets a refusal that
  says runs delegate through their plan. Why: the engine merges and deletes a run's tree, so a worker there would
  edit outside review and landing.
- **The tab opens on the backend path a quick run's worker uses**: `jarvis.SpawnPlainAgent` (`plainagent.go`),
  `main`'s agent start that is not a run, already built on `SpawnRunWorker`'s tab seams (`createWorkerTab`, the
  broadcast, cleanup of a failed start) with no run marks, extended for pi, the permission flag, effort and the
  worker's marks (plan decision, 2026-12-05 plan review: it shares the quick run's path without an agent mode in
  `SpawnRunWorker`). Not
  taken: the fork's `LaunchAgentTabCommand` and moving the New Agent dialog's launches onto it. Why: that is the
  "touches every agent's start" objection; the UI's launches stay as they are.

**The Token burn gate**

- **Every start asks the gate, before anything opens**, the way `wsh council start` does
  (`cmd/wsh/cmd/wshcmd-council.go:742`): `tokengateDecide` with `tokengate.Spawn{Tool: "Worker", Agents: 1}` and
  `Earlier` counting the workers the same parent started in the seconds before, so a burst of starts meets the
  "Agents started together" rule (`tokengate:agents`, default 3) as subagents do. The card's sentence names a worker
  ("start a worker"). Pricing is the gate's usual per-agent figure until worker samples exist.
- **Not run** prints the gate's reason and starts nothing (exit non-zero, so the parent sees it); the person's call
  is not retried. **A broken gate never blocks**, as for the council: the start goes ahead and says the gate was
  unavailable. A start that ran without asking writes the gate's usual log line, so `wsh tokengate review` sees
  workers too.
- A resume (a message to a sleeping worker) does not ask: the person or the parent is continuing work already
  allowed.
- `wsh runs start` keeps its own say (the plan Handoff, the run queue) and does not gain a gate card here.

**Where it shows**

- The worker's tab carries `agent:parenttab` (the parent's tab id) as tab meta; it is the only new tab key (the
  notice and orphan marks below are block meta), each added the way `main` adds meta keys (Go definition, then
  `task generate`). The Agent tree nests a worker under its parent
  through the same lineage that nests a quick run under its origin (`runlineage.ts` `Lineage.origins`,
  `agenttreemodel.ts` `buildAgentTree`, `rowDepth`, per-depth guides): a worker is one more kind of origin. A worker's
  workers nest one level further; there is no depth limit. The loop and "no plain row" rules of the run nesting
  apply as they are (a parent that is gone, a run agent, a pair side: the worker stays top-level).
- No new row state: a worker that has stopped is **asleep**, `main`'s state, pill and wake. The fork's `stopped`
  state and pill are not taken.

**The notice**

- When a worker goes idle after a turn its parent gave it, the parent gets one line, marked as from that worker and
  naming its tab, through the path a run uses to tell its origin (`wshserver_originnotify.go`): held while the
  parent is working or asking, retried on the next pass, never sent twice. Whether the turn was the parent's is a
  block meta mark (`agent:noticeowed`), so it survives a restart. That the turn ended is a second block mark
  (`agent:turnend`), stamped when the idle ending a turn is published, since the current status cannot say it: a
  session start and a mid-turn compaction report idle too.
- **A sleeping parent is woken for it when `runs:wakeorigin` is on** (default on), as for a run's outcome. This
  differs from the fork, which held the notice until the parent next ran; `main`'s rule wins, and the conductor
  (chunk 16) depends on being woken.
- A turn the person typed into the worker sends nothing. A worker stopped on a question or a permission sends
  nothing: it shows in the cockpit like any agent's.
- While a worker's own workers are still running, its notice waits; it sends it once it is idle with none left
  running.
- **A brainstorm check still reading keeps the turn open** (Kael `6d7522391`). A worker that runs arc:brainstorm can go
  idle while Arc's builder check or judge reads for its tab (`brainstorm:checkstate` or `brainstorm:judgestate` is
  `reading`; `brainstormcheck.SessionReading` becomes the one test of it). That reader's result reaches the worker
  later as a typed line that opens a turn. Until then the worker owes nothing yet: no notice, no sleep. The turn the
  line opens ends with the notice. A builder check that fails sends no line (`failLine` is nil), so
  `failBrainstormSession` settles a worker waiting on it at once, and its notice goes out.

**Sleep, RAM and closing**

- **A worker whose notice was delivered goes to sleep at once**, through agentsleep's own sleep (its marks, the
  freed-RAM figure, compact-before-sleep where agentsleep would). A worker idle with nothing owed (after a turn the
  person typed, or an orphan the person resumed) sleeps after 5 minutes idle (its prompt-cache lifetime), in place of
  the person's `agentsleep` delay. A message (`wsh agents send`, the composer) wakes it as any asleep agent; `main`
  already waits for the wake (`wshcmd-agents.go:72`).
- agentsleep never sleeps a worker that has workers of its own running (a new `Candidate` fact beside
  `SubagentsRunning`).
- agentsleep never sleeps an agent, worker or not, whose tab has a brainstorm check reading (a second `Candidate`
  fact). Why every agent: the same line lands on any agent, and one slept under it wakes cold to it, as the `InPair`
  fact already records for a judge (2026-11-30).
- **A start refuses at once when memory is short**, without waiting or queuing: when free RAM is under what a claude
  session needs (the learned figure `main` keeps for the project's run workers when there is one, else 1 GB), it
  fails saying how much is free and what the worker needs. A refusal leaves nothing open. Why: the parent hears at
  once instead of hanging, and a full machine is where a new claude process hurts most.
- `wsh agents close <tab>` closes a worker of the caller's that is idle or asleep (refused for another agent's tab
  or a working one). A worker asleep for an hour after its notice was delivered, with no message since, closes on
  its own. Both close as any agent tab closes, so its conversation stays in Library. `wsh agents close` prints
  `closed worker <tab>` on success.
- **A closed tab's card goes** (Kael `537deb792`). `wcore.DeleteTab` queues its workspace updates on the caller's
  ctx, and the app drops a tab only on a broadcast update, so a backend close with no collector (a worker's close,
  the hour close) would leave a dead card. Two callers already work around it locally (`orchestrate/leadclose.go`
  `deleteLeadTab`, `jarvis/runworker.go` `CloseRunWorkerTabs`). DeleteTab broadcasts its own updates when the caller
  collects none, also after a failure part-way, since the blocks already closed are gone. A caller that collects
  them (a service, `CloseRunWorkerTabs`'s batch) still sends them itself. leadclose's wrapper
  (`sendLeadTabUpdates`) and its broadcast tests go, because DeleteTab owns that now.
- **A closed worker leaves its chunk** (Kael `537deb792`). A parent that attached its worker to a chunk
  (`wsh effort chunk attach --agent <tab>`, full or short id) would leave an `agent:` workref nothing works on.
  When a worker's tab closes, its `agent:` workrefs are detached from every initiative that holds one, whatever the
  chunk's status, as `jarvisstate.DetachRunEverywhere` releases a run's. The chunk keeps its status and gets the
  detach note. It runs from DeleteTab's close hook, before the tab goes. The
  record is fixed rather than the tree taught to skip dead refs, so one detach serves every reader.

**Starting a block** (Kael `f14319383`, its blockcontroller half)

- `ShellController.Start` returns once the process runs or failed to start; today it runs `run()` in a goroutine
  (`shellcontroller.go:98`). Why here: a worker's start, its wake and the notice's wake of a sleeping parent all
  start a block and then read its status. A start still in flight reads as stopped, a second delivery
  force-restarts the block, and the first process runs on under a controller no longer registered, where nothing
  reaches or stops it (Kael's initiative 6d175339: two conductors in one tab, 114 ms apart).
- A destroying `Stop` marks the controller destroyed. A start that finishes on a destroyed controller ends its
  process instead of adopting it.
- The plan checks every `Start` caller for a lock held across the call, since the call now waits for the process
  start. A remote connection that is not up yet must still return at once, as today.

**Orphans** (the fork's 11-26 decisions)

- A parent is gone when its tab no longer exists. A parent that is itself a worker keeps its tab when it sleeps or
  exits, so it is not gone. Arc quitting deletes no tab and orphans nobody.
- When a parent is gone, a worker that owes it a notice finishes its current turn; its answer then becomes a Jarvis
  attention item (`pkg/jarvis/attention.go`): the worker's title, that its parent ended, the first line of its
  answer, Open to its tab, Acknowledge to clear. It is derived from a mark on the worker, so it survives a restart.
  The worker then sleeps. An orphan idle with a notice owed raises its item and sleeps at once. A worker on a turn
  the person typed raises nothing.
- The orphan is a top-level row from then on.

**Restart**

- A worker mid-turn when Arc quits comes back the way `main` brings back any agent (`blockcontroller/agentrestore.go`);
  a sleeping worker stays asleep. Its owed notice is still owed.

**Discovery**

- Arc's session-start context names `wsh agents start` and `wsh agents close` beside the other `wsh agents`
  commands, in a neutral line that gives no advice on when to use them.

## Not in this chunk

- The conductor's own session start, resume and restart (the fork's `StartSession`, `ResumeSession`,
  `RestartSession`, the `StoppedParentNotice` / `ConductorTabClosed` / `WorkFinished` hooks): chunk 16, on top of
  what this chunk builds.
- The fork's "Done, committed on <branch>" mark for commits made in a worktree (11-26): not part of workers' function;
  propose separately if wanted.
- The fork's tab sweep at backend start (chunk 1, skipped).
- From `f14319383`: EC-CHUNK-BUSY (a run refused on a chunk another run is still working, `jarvis.RunWorking`) and
  the refused `brainstorm: approved` to an unsettled brainstorm (`brainstormcheck.ApproveBlocker`, EC-NOT-SETTLED).
  Both guard the conductor, so they go to chunk 16.
- The rest of Kael's 52 commits after `902eb174b` (Hub's workspace pane, the conductor timeline, the canvas without
  its band): the cutoff stays, and none of them is in this chunk.

## Fork file to main file

| Fork | Main |
|---|---|
| `pkg/agentworker` (start, launch, lifecycle, resume, orphan, boot) | `pkg/agentworker`: start (gate, refusal for run agents, memory check), notice, orphan, close; its sleep and wake call agentsleep and `wakeAgent`, not a stop/resume of its own |
| `wshserver_agentstart.go` `AgentsStartCommand`, `closeWorker` | same, on `jarvis.SpawnPlainAgent` |
| `wshserver_agentmsg.go` resume of a stopped worker, `SetNoticeOwed` | `AgentsSendCommand` marks the notice owed when the sender is the parent; waking is `main`'s |
| `cmd/server/main-server.go` `ResumeWorkersAtBoot`, `StartIdleSweep` | agentrestore and agentsleep's loop; the hour close joins that loop |
| `agentsviewmodel.ts` `parentTabId`, `stopped` | `runlineage.ts` origins from `agent:parenttab`; asleep as today |
| `scripts/cdp/scenarios-agent-workers.mjs` | `run-nesting` gains a worker under its parent and a worker's worker (dev-mock roster) |
| `agentworker/lifecycle.go` `backgroundTasksRunning` + `brainstormcheck.SessionReading`, `BackgroundEndedSilently` (`6d7522391`) | the notice's "turn still open" test and an agentsleep `Candidate` fact read `SessionReading`; `failBrainstormSession` settles the worker |
| `wcore.DeleteTab` `sendTabUpdates` (`537deb792`) | same; `orchestrate/leadclose.go` drops `sendLeadTabUpdates` |
| `conductor.tabClosed` `detachWorker` (`537deb792`) | a `wshserver` close hook set as `wcore.AgentTabCloseHook` (not in `pkg/agentworker`, which `jarvis` imports: `jarvisstate` imports `jarvis`), `jarvisstate.DetachAgentEverywhere` beside `DetachRunEverywhere` |
| `blockcontroller/shellcontroller.go` `destroyed`, `adoptStarted`, synchronous `run` (`f14319383`) | same |

## Docs and changelog

- `CHANGELOG.md`, under `Added`: an agent can start a worker, a real agent in its own tab nested under it, which it
  hands turns to and hears back from; each start asks the Token burn gate. Not `big` (nothing new to open). No
  `Fixed` line for the DeleteTab broadcast or the block-start race, unless the plan finds a caller in today's main
  that does leave a dead card. The two known backend closers already work around it, and the race needs two quick
  starts of one block, which workers bring.
- `docs/guide/agent.md`: workers, the notice, sleep and closing, orphans. `docs/guide/settings.md`: the "Agents
  started together" row counts workers.
- `docs/open-issues.md`: the 11-25 line says the decline was reversed on 2026-12-05 for the conductor, and how each
  objection is met.

## Checks

- Go: `pkg/agentworker` (the gate call with a stubbed decide: run, not run, broken; refusal for each run agent kind;
  memory refusal; notice owed only for the parent's turns; notice held while the parent works; orphan mark and its
  attention item; the hour close; a reading brainstorm check holds the notice, and a failed builder check settles
  it; a closed worker's workrefs detached), `pkg/agentsleep` (the two new blockers and the 5-minute worker rule),
  `pkg/wcore` (DeleteTab broadcasts with no collector, after a failure part-way, and not with one),
  `pkg/blockcontroller` (Start returns with the process running; a destroy during a start ends that process), and
  the `wshserver` start, send, close and brainstorm-fail paths.
- Frontend: `npx vitest run frontend/app/view/agents/runlineage.test.ts frontend/app/view/agents/agenttreemodel.test.ts`.
- Live: `task verify:ui -- run-nesting` shows a worker nested under its parent and a worker's worker one level
  further.
- By hand (`docs/hand-checks.md`): a real claude agent runs `wsh agents start`; a burst of three starts brings the
  Token burn card; the worker nests, its notice arrives, it sleeps, a `wsh agents send` wakes it; closing the
  parent's tab mid-turn gives the orphan's attention item.
