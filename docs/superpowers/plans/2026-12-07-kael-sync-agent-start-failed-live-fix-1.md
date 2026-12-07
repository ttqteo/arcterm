# agent-start-failed, Final round 1 fix (steps 7, 7b and 8)

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

### Task 1: The exited agent parks in the Idle list at once, and step 8 checks the staging it can see
**Depends on:** none
**Chunk:** (follow-up) agent-start-failed steps 6, 6b, 7, 7b and 8 fail live on main (bad5ca0aa)
**Files:** `frontend/app/view/agents/chatempty.ts`, `frontend/app/view/agents/chatempty.test.ts`, `frontend/app/view/agents/agents.tsx`, `scripts/cdp/scenarios-agent-start-failed.mjs`, `CHANGELOG.md`

Round 1's Final on the merged result (t-1, commit 69a9700d9) passed steps 1 to 6b and failed these three:

- **Step 7:** `idleSeen.names` lists only `start-failed-<tag>`, the exited agent is not on the grid either (`onGrid: false`), so no composer was found and nothing after it ran. The status before the step was `done`, exit 3.
- **Step 7b:** it fails because step 7 never sent anything (`pressed: false`).
- **Step 8:** only `readsStarting` failed. The toast was right: still starting, send it again once it is up, no action, one wake, text back in the box. But Chat's empty phase read `ready`, not `starting`. The shot shows the header "idle" and a Resume button.

What the lead found in the source (the cause of all three):

1. **The exited agent is not a pending launch by step 7.** When an agent block's process ends, wavesrv publishes a retained `agent:status` of `idle`, stamped with the exit time. This is `emitAgentIdleOnExit` and `idleOnExitEvent` in `pkg/blockcontroller/shellcontroller.go`, through `AgentStatusEvent` in `blockcontroller.go`. `liveAgentBaseAtom` (`liveagents.ts`) then lists the tab as an ordinary idle row with `idleSince` set to that stamp. `usePrunePendingLaunches` (`cockpitshell.tsx`) drops the pending launch, because the base roster now holds its tab. `withExitedBeforeSession` returns early for an agent that already reads idle, so it never touched this row.
2. **A fresh `idleSince` hides the row for 5 minutes.**
   - `splitRecentlyIdle` (`cockpitsurfacemodel.ts`) counts the agent as recently idle (`IDLE_GRACE_MS` is 300 s), so it goes to the grid's list instead of the Idle list.
   - `hiddenAgentIds` then hides it there, because it has no entries and no activity (`cardHasContent`).
   - So on main, a launch that dies before its session vanishes from the Cockpit for its first 5 minutes, and only then shows in the Idle list. The t-1 fix covered only the moment before the idle event, while the pending launch still read working.
3. **Step 8's `readsStarting` cannot hold on a live app.** The roster's row reads idle from the exit event, and `markStarting` only fakes the controller status to `init`. So `chatEmptyView` gets `state: "idle"` and gives `ready`. The send path reads the controller status, not the roster state, which is why the toast was right.

What to do:

- **`withExitedBeforeSession` (`chatempty.ts`): also apply to an agent that already reads idle.** Design call by the lead, recorded in the run report: an agent that ended before it reported a session skips the idle grace. Its card would have nothing to show, so it parks in the Idle list at once, as a start refusal does.
  - When `exitedBeforeSession(agent, status)` holds, return the agent with `state: "idle"`, with `idleSince` removed (so `isRecentlyIdle` is false), and with the activity line it already gets when its own is blank.
  - Otherwise return the same object. That covers a transcript path, a start error, asleep, running or init, and no status.
  - It is also the same object when the agent already reads idle with no `idleSince` and has its line. This keeps `shareRoster`'s identity reuse.
  - The Idle row's age then reads like the start refusal's row does (no `idleSince`). That is acceptable: the row's line says why.
  - Update the doc comment and the `agents.tsx` comment to say why: the exit event makes it idle with a fresh stamp, and the grace would hide its empty card.
  - Tests in `chatempty.test.ts`:
    - an idle row with `idleSince`, no transcript path and status `done` comes back idle, with no `idleSince` and the line;
    - a working pending row still comes back idle;
    - the unchanged cases are unchanged: transcript path, start error, sleeping, status running or init, no status;
    - an idle row with a transcript path and `idleSince` keeps its `idleSince`.
- **Steps 7 and 7b: no change to their logic.** With the fix, the agent is in the open Idle list with its composer while its status is `done`.
  - Keep step 7's detail as it is: `idleSeen` names and `onGrid`.
  - Add the roster row's `state` and whether it has `idleSince`, read from `agentsModel().agentsAtom`, so a later failure shows which side was wrong.
- **Step 8: replace `readsStarting` with a check on the staging the send path reads.** It should check that the store's controller status for the exited block is `init` right after `markStarting` (read it into the detail) and that the toast offers no Restart. That second part is already `noAction`. Drop the Chat-phase check.
  - Reword the step's comment: the roster row still reads idle from the exit event, so Chat's empty state is not what decides the send. The controller status is.
  - Keep the rest of the step as it is.
- **CHANGELOG:** the Unreleased `Fixed` line t-1 added ("…now shows in the Cockpit's Idle list…") stays true. Make it say "at once" if that reads better to the person. Add no second line.

You run no CDP (`ARC_RUN_AGENT`), so Final is the live pass: make every changed step's detail say what it saw. Acceptance:

- `npx vitest run frontend/app/view/agents/chatempty.test.ts frontend/app/view/agents/chatpending.test.ts` passes;
- check:ts is clean;
- Final passes all 13 steps of agent-start-failed.
