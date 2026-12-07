# An agent whose launch dies before its session: four follow-ups

Initiative `e6cc6bed` chunks 54 to 57, found by runs 6904fb40, cdcbc119 and ca29b0aa, which built the exited-before-session
path (`chatempty.ts` `exitedBeforeSession` / `withExitedBeforeSession`, `pkg/blockcontroller` `keptBeforeSession`).
Kickoff failure line: nothing doubled, no second path beside main's. Every change below extends a path main already has.

## The path today

- A launch reads `working` as a pending launch until its harness reports. If its process ends first, wavesrv publishes the
  `done` controller status (`markExited`) and a retained `agent:status` of idle stamped with the exit
  (`emitAgentIdleOnExit`, `Persist: 1`), which carries no transcript path.
- The roster overlay `withExitedBeforeSession` (applied in `agents.tsx` `rosterAtom`) turns an agent with a `done`
  controller status, not asleep, no start error and no transcript path into an idle row with no idle stamp and the line
  "Exited before it started a session", so it parks in the Cockpit's Idle list.
- The controller status lives in `getControllerStatusAtom` (`agentcontrollerstore.ts`). Events reach an open window only;
  after a reload only `seedControllerStatus` fills it, and only Chat's mount and a send call it.

## Decisions

### 1. No "Finished" and no unread for a dead launch (chunk 54)

- **The overlay marks the reading on the row.** `AgentVM` gains `exitedBeforeSession?: true`, set by
  `withExitedBeforeSession` (the same object back when it already holds the mark, idle with no stamp and its line, so
  `shareRoster` keeps reusing it). Why: the overlay is where the reading is decided. Recomputing it from the controller
  status inside notify and unread would be a second path to the same reading.
- **`notifyevents.ts`:** `snapshotOf` carries, per agent, whether its launch died (`startError` or
  `exitedBeforeSession`). `diffEvents` emits no `reply` ("Finished") for such an agent. A start refusal was never skipped
  here, and the chunk asks for both.
- **`unreadagents.ts`:** `nextUnread` skips `exitedBeforeSession` as it already skips `startError`. A skipped agent is left
  out of the map, so a count it got before the reading landed is dropped too.
- **Rejected: "no transcript path" as the rule.** Not every harness is known to stamp a transcript path on its first hook.
  One that never does would lose every Finished notification.
- **wavesrv publishes the exit's idle event after the `done` status.** `go emitAgentIdleOnExit(...)` moves from the wait
  loop's body into its deferred func, after `bc.markExited(exitCode)`. Today the goroutine is started before
  `markExited` runs, so the idle row can reach the frontend before the `done` status. The roster then reads idle with no
  mark for one snapshot, and the diff fires "Finished" before the overlay can mark the row. Both events are published
  synchronously from the same flow, so publish order holds. Why in the backend: it removes the race where it starts. A
  frontend fix would need a second filter at delivery (the toast buffer) and could not take back a Sprout bubble already
  shown.

### 2. The exited agent is listed after a reload (chunk 55)

- **Pure predicate `needsControllerStatus(agent, status)`** in `chatempty.ts`. It is true when the agent has a block id, reads
  idle, has no transcript path, no start error, is not asleep, and the store holds no status for its block.
- **`seedControllerStatusOnce(blockId)`** in `agentcontrollerstore.ts`. It keeps a module `Set` of the blocks it has
  read, then calls `seedControllerStatus`. Once per block per window: a block with no controller answers with no status,
  and without the set it would be read again on every roster change. A status it did seed stays current through the
  global `controllerstatus` subscription, and a later start of that controller arrives as an event.
- **Called from `ShellSync` (`cockpitshell.tsx`)**, an always-mounted effect over `model.agentsAtom`. The roster, and so
  the overlay, is read on every surface. Chat's mount and the send path keep their own `seedControllerStatus` calls.

### 3. "Starting…" while a Restart boots (chunk 56)

- **Pure helper `relaunching(agent, status)`** in `chatempty.ts`. It is true when the row reads idle, has no transcript
  path, no start error, is not asleep, and the controller status says a process is coming up after that idle reading:
  `init`, or `running` with `shellprocstartts > idleSince` (both UnixMilli). An idle row with no stamp is not relaunching.
- **`chatEmptyView` reads `starting` when `relaunching`**, checked after the exited branch and before the roster's state.
  Its `agent` Pick adds `transcriptPath` and `idleSince`, and `chatpane.tsx` already passes the whole `AgentVM`.
- **Why not in the roster overlay (the row reading `working`):** the new session's first idle report would then read
  working to idle, which means a Finished notification and an unread, the very thing decision 1 removes.
- **Why the stamp comparison, not "running with no transcript path":** a harness idle at its prompt that has not stamped
  a path yet reported its idle after its process started, so it still reads ready.
- **Left as is:** while a Restart boots, the Cockpit still lists the row as idle with the exit's stamp. The goal names
  Chat's empty state only.

### 4. The frontend reading against the backend rule (chunk 57)

**Finding: it can happen, so it is fixed.**

- An orchestrator lead carries `cmd:keeponexit` (`pkg/jarvis/runexec.go` `makeWorkerBlockMeta`). When its process ends
  after its session, the tab and its `done` controller stay. The lead is not crash-slept: `crashSleepMarks` skips a block
  that does not track as live, and a clean exit never sleeps.
- While the window stays open, the roster keeps the lead's transcript path: `mergeAgentStatusData` keeps
  `transcriptpath` across events that omit it.
- After a reload, the roster seeds each block from its one retained `agent:status`. `readRetainedStatus` reads with
  `maxitems: 1` and does not merge. That event is the exit's idle event, which has no `transcriptpath`, so the row has no
  transcript path. Once its controller status is read (Chat's mount, a send, or decision 2's seed), the lead reads
  exited-before-session:
  - the wrong Idle line;
  - its idle stamp dropped;
  - a send gets the Restart toast instead of the wake;
  - decision 1's suppression applies to it.
- Decision 2 would spread this to the Cockpit for every such lead, so the fix is required.

**A resumed agent that had a session cannot reach this on its own.**

- Its resume args make `keptBeforeSession` false. So its exit closes the tab (`agentShouldCloseOnExit`) or crash-sleeps
  it, and asleep means `processEnded` is false.
- The only kept block with resume args is a `keeponexit` one: a lead resumed by an account switch. That is the lead case
  again, and its block meta keeps the `agent:transcriptpath` its hooks stamped.

**Fix:**

- `idleOnExitEvent` carries the block meta's `agent:transcriptpath`, the field `keptBeforeSession` reads, so the retained
  exit event names the session. Its new signature is
  `idleOnExitEvent(blockId string, blockMeta, tabMeta waveobj.MetaMapType, ts int64) *wps.WaveEvent`.
- `emitAgentIdleOnExit` reads the block (`wstore.DBGet[*waveobj.Block]`) as well as the tab. A block it cannot read sends
  the event without the path, as today.
- `AgentStatusEvent` stays as it is: the path is set on the returned event's data.
- A block with no transcript path (a real pre-session exit) sends what it sends today.
- Not mirrored: the resume-args half of the backend rule. No kept block reaches the roster with resume args and no
  transcript path apart from the lead case, which the path now covers.

## Checks

- Pure logic with tests beside it: `chatempty.test.ts`, `notifyevents.test.ts`, `unreadagents.test.ts`; Go
  `TestIdleOnExitEvent`.
- `agent-start-failed` (Final, `node scripts/cdp/final-verify.mjs agent-start-failed`) gains three steps:
  - a refused start and a pre-session exit, both out of view and with the window focused, raise no Finished toast and
    leave no unread;
  - a staged relaunch (status `running`, started after the row's idle stamp) reads "Starting…" in Chat;
  - after a real page reload, the Cockpit's Idle list holds the exited agent without Chat opening it.
- `CHANGELOG.md`: Fixed lines for 1 to 4.
- `docs/hand-checks.md`: what Final cannot watch:
  - a real harness relaunched by Restart going from "Starting…" to its session with no Finished;
  - the OS notification route with the window in the background;
  - an orchestrator lead that ended, read after a reload.
