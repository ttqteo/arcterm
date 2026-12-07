# An agent whose launch dies before its session: four follow-ups

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-07-exited-before-session-polish-design.md` (each decision and why; read it first)
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller`
**Check:** `NODE_OPTIONS=--max-old-space-size=6144 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

### Task 1: wavesrv's exit idle event follows the done status and names the session
**Depends on:** none
**Chunk:** (follow-up) Frontend exitedBeforeSession (no transcriptPath on the AgentVM) is narrower than the backend's keptBeforeSession (also no resume args, shellcontroller.go:771), and wavesrv's exit idle event (AgentStatusEvent) carries no transcriptpath: a keeponexit worker or a resumed agent that had a session could read exited-before-session for a moment or after a reload, and now also loses its idle stamp. Check whether it happens in practice before fixing (run ca29b0aa t-2 and end review)
**Files:** `pkg/blockcontroller/shellcontroller.go`, `pkg/blockcontroller/blockcontroller_test.go`

Spec decisions 1 (last bullet) and 4.
- `go emitAgentIdleOnExit(bc.BlockId)` moves from the wait loop's body into its deferred func, after
  `bc.markExited(exitCode)`, so the `done` controller status is published before the exit's idle `agent:status`.
- `idleOnExitEvent(blockId string, blockMeta, tabMeta waveobj.MetaMapType, ts int64) *wps.WaveEvent` sets the event
  data's `TranscriptPath` from `blockMeta`'s `agent:transcriptpath` when it is set. `AgentStatusEvent` is unchanged.
  `emitAgentIdleOnExit` reads the block with `wstore.DBGet[*waveobj.Block]`. A block it cannot read sends the event with
  no path, as today.
- Comments on both functions say why: the order, and the retained event a reload seeds from.

Acceptance:
- `TestIdleOnExitEvent` covers these cases:
  - a block meta with `agent:transcriptpath` gives an event carrying it;
  - one without gives an event with an empty path;
  - a plain terminal (no `session:agent`) still gives nil;
  - the existing cases still pass.
- `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./pkg/blockcontroller -run '^TestIdleOnExitEvent$'` passes.

### Task 2: the frontend reads a dead launch quietly, after a reload, and while a Restart boots
**Depends on:** none
**Chunk:** (follow-up) A launch that dies before its session, like a refused start, goes working to idle, which notifyevents.ts diffEvents turns into a quiet 'Finished' notification and unreadagents.ts counts as a finished unread: the wrong word for a dead launch. Suppress both for an agent with startError or an exited-before-session reading (run ca29b0aa t-1)
**Chunk:** (follow-up) After a reload within 5 minutes of a pre-session exit, the Cockpit hides the exited agent again until the idle grace ends or Chat opens it: the roster overlay withExitedBeforeSession (chatempty.ts) needs the block's controller status, which only a mounted Chat or a send seeds (seedControllerStatus). Seed it for idle agents with no transcript path (run ca29b0aa)
**Chunk:** (follow-up) After Restart of an agent that exited before its session, Chat's empty state reads 'New conversation' while the relaunch boots instead of 'Starting…': the roster row still holds the exit event's idle, and chatEmptyView decides from the roster state, not the controller status (run ca29b0aa, Final round 1 step 8)
**Files:** `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/chatempty.ts`, `frontend/app/view/agents/chatempty.test.ts`, `frontend/app/view/agents/notifyevents.ts`, `frontend/app/view/agents/notifyevents.test.ts`, `frontend/app/view/agents/unreadagents.ts`, `frontend/app/view/agents/unreadagents.test.ts`, `frontend/app/view/agents/agentcontrollerstore.ts`, `frontend/app/view/agents/cockpitshell.tsx`, `CHANGELOG.md`

Spec decisions 1, 2 and 3.
- `AgentVM.exitedBeforeSession?: true`. `withExitedBeforeSession` sets it; its generic Pick adds the key. The early return
  needs the mark as well as idle, no stamp and the line.
- `snapshotOf` / `AgentSnap` carry whether the launch died (`startError` or `exitedBeforeSession`). `diffEvents` emits no
  `reply` for such an agent.
- `UnreadAgent.exitedBeforeSession?`. `nextUnread` skips it as it skips `startError`. The header comment names both.
- `needsControllerStatus(agent, status): boolean` goes in `chatempty.ts`. `seedControllerStatusOnce(blockId)` goes in
  `agentcontrollerstore.ts` (a module Set, then `seedControllerStatus`). `ShellSync` (`cockpitshell.tsx`) runs an effect
  over `model.agentsAtom` that seeds every agent `needsControllerStatus` names.
- `relaunching(agent, status): boolean` goes in `chatempty.ts`. `chatEmptyView` returns the `starting` view when it holds,
  after the exited branch. Its agent Pick adds `transcriptPath` and `idleSince`.
- `CHANGELOG.md`: Fixed lines, written for the user:
  - a launch that died, or was refused, no longer notifies "Finished" or counts as unread;
  - after a reload, an agent that exited before its session is listed in the Cockpit's Idle list at once;
  - Chat reads "Starting…" while a Restart boots;
  - an orchestrator lead that ended no longer reads "exited before it started a session" after a reload (Task 1's
    backend half).

Acceptance (`npx vitest run frontend/app/view/agents/chatempty.test.ts frontend/app/view/agents/notifyevents.test.ts frontend/app/view/agents/unreadagents.test.ts`):
- `withExitedBeforeSession` marks the row, and gives the same object back when it already holds the mark.
- `diffEvents`: a working-to-idle move with `startError`, or with `exitedBeforeSession`, gives no event. A plain one
  still gives "Finished".
- `nextUnread`: an `exitedBeforeSession` agent gets no count, and a count it held is dropped.
- `needsControllerStatus` is true only in this case: idle, block id, no transcript path, no start error, not asleep, no
  status. Each of those conditions has a false case.
- `relaunching` and `chatEmptyView`:
  - idle with no transcript path and status `init` reads starting;
  - status `running` with a start after `idleSince` reads starting;
  - status `running` with a start before `idleSince` reads ready;
  - with a transcript path it reads ready;
  - with no `idleSince` and status `running` it reads ready;
  - status `done` still reads exited.
- Agent-start-failed steps 1c, 5d and 9 (Task 3) show these changes in the app.

### Task 3: agent-start-failed shows all three in the app
**Depends on:** Task 2 (stages and reads the roster mark and the relaunching reading it adds)
**Files:** `scripts/cdp/scenarios-agent-start-failed.mjs`, `docs/hand-checks.md`

Every existing step still passes. New steps, each with a screenshot under `cdp-shots/` and a detail JSON that shows
what it read:
- **1c. A refused start and a pre-session exit raise no Finished notification and leave no unread.**
  - Setup:
    - turn on focus emulation (`Emulation.setFocusEmulationEnabled`) so toasts route in-app;
    - stand on the Cockpit, so neither agent is viewed;
    - while both rows still read `working` (pending launches), start the failing and the exited blocks' controllers
      with the app's own `resyncController` (`agentcontrollerstore.ts`).
  - Wait for the refusal and for the status to read `done`, then for `COALESCE_MS` (2 s) plus a margin.
  - Check:
    - no toast titled `start-exited-…` or `start-failed-…` with the "Finished" label (`toastsAtom` or
      `[data-notification-item]`);
    - neither id is in `unreadAgentsAtom`;
    - the exited row carries `exitedBeforeSession`;
    - the detail records that both rows read `working` before.
  - Turn focus emulation off in teardown.
  - If starting both controllers here breaks a later step, stage the move from `working` to idle another way, through
    the scenario's own pending launch, and say which in the detail.
- **5d. A relaunch that boots reads "Starting…" in Chat, not "New conversation".**
  - Stage the store's controller status for the exited block as `running`, with `shellprocstartts` newer than the row's
    `idleSince`.
  - Check that `[data-chat-empty="starting"]` reads "Starting Claude Code…".
  - Put the real status back: forget it and seed it, as 5b does.
- **9. After a page reload, the Cockpit's Idle list holds the exited agent without Chat opening it.**
  - Runs last before teardown.
  - Setup: `h.reload()` with the Cockpit showing, Live only off as step 7 sets it.
  - Check:
    - the Idle list (`data-idle-section`, opened) holds the exited agent's row with "Exited before it started a session"
      within a few seconds;
    - no `[data-agent-chat="<exitedId>"]` is mounted;
    - the store's status for its block reads `done`, seeded by the shell.
  - Teardown still runs after the reload.

`docs/hand-checks.md` gets one `- [ ]` line, titled "(arcterm) …", for what Final cannot watch:
- a real harness relaunched by Restart going from "Starting…" to its session with no Finished;
- the OS notification route with arcterm in the background;
- an orchestrator lead that ended, read after a reload.

Follow the file's own cap rules.

Acceptance:
- `node --check scripts/cdp/scenarios-agent-start-failed.mjs` passes.
- Final runs `node scripts/cdp/final-verify.mjs agent-start-failed`, and steps 1c, 5d and 9 pass with every earlier step.
