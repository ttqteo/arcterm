# An agent whose launch dies before its session: round 1

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-07-exited-before-session-polish-design.md` (decisions 1 and 2; read it first)
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller`
**Check:** `NODE_OPTIONS=--max-old-space-size=6144 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

This round fixes two gaps the run left in the feature it built.

1. The Cockpit's Events rail (`cockpitevents.ts` `agentTransitions`) still pushes a "finished" row for a dead launch's
   move from working to idle. Final round 1's 1c shot shows both dead launches as "finished" under NEW. Decision 1 says
   a dead launch is never a finished turn. The rail is a third reader of that move, beside `diffEvents` and
   `nextUnread`, and it gets the same skip.
2. A plain terminal (`kind: "terminal"`, `agentsviewmodel.ts` `deriveTerminalVMs`) has a block id, is idle and has no
   transcript path, so it can be given the "exited before session" reading:
   - A terminal's tab stays after its shell exits (`shellcontroller.go` `agentShouldCloseOnExit` closes a non-agent block
     only with `cmd:closeonexit`; Enter restarts it). The `done` status then makes `withExitedBeforeSession` turn the row
     into "Exited before it started a session" in the Idle list.
   - That already happened in an open window. Decision 2's seed (`needsControllerStatus`) now spreads it to every
     reload, and costs one controller-status read per terminal.
   - A terminal has no session to start, so the reading is never its own.

### Task 1: a dead launch is no finished row on the Events rail, and a terminal never reads exited before its session
**Depends on:** none
**Files:** `frontend/app/view/agents/cockpitevents.ts`, `frontend/app/view/agents/cockpitevents.test.ts`, `frontend/app/view/agents/cockpiteventsrail.tsx`, `frontend/app/view/agents/chatempty.ts`, `frontend/app/view/agents/chatempty.test.ts`, `CHANGELOG.md`

- `agentTransitions` pushes no `finished` event for an agent that reads idle with `startError` or `exitedBeforeSession`.
  The same two fields make `notifyevents.ts` `snapshotOf`'s `launchDied`: read the row's mark, and do not decide it
  again from the controller status.
  - Its snapshot still records the new state, so a later move is diffed from idle.
  - Moves to and from asking are unchanged.
  - Say why in a comment, naming `diffEvents`.
- `cockpiteventsrail.tsx`: each rail row carries `data-rail-event={e.kind}` and `data-rail-focus={e.focusId}`, so a
  scenario can read the list. Nothing else changes on the row.
- `chatempty.ts`: a `kind: "terminal"` agent never reads exited before its session.
  - The check goes in `exitedBeforeSession` itself (its Pick adds `kind`). That keeps one rule for the overlay
    `withExitedBeforeSession`, which hands a terminal back unchanged, and for the send path.
  - `needsControllerStatus` is false for a terminal (its Pick adds `kind`).
  - The comments say why: a terminal has no session to start, and its tab outlives its shell.
  - Check that the callers of `exitedBeforeSession` and `needsControllerStatus` still type-check. They pass the whole
    `AgentVM` or a wider Pick; widen any narrower one.
- `CHANGELOG.md`: two lines under Unreleased → Fixed, written for the user:
  - extend the existing line, which says a dead launch no longer notifies "Finished" or counts as unread, so it also
    says the Cockpit's Events rail no longer lists it as finished;
  - a new line: a terminal whose shell ended no longer reads "Exited before it started a session" in the Cockpit's
    Idle list.

Acceptance (`npx vitest run frontend/app/view/agents/cockpitevents.test.ts frontend/app/view/agents/chatempty.test.ts`):
- `agentTransitions`, for a move from working to idle:
  - with `exitedBeforeSession`, no event, and `next` records idle;
  - with `startError`, no event;
  - a plain one still gives `finished`;
  - a move from asking to idle with the mark still gives `answered`.
- `exitedBeforeSession` and `withExitedBeforeSession`, for a terminal with a `done` status and no transcript path:
  - `exitedBeforeSession` is false;
  - the overlay gives the same object back.
- The agent case is unchanged.
- `needsControllerStatus` is false for a terminal that holds every other condition.
- Task 2's scenario steps show both changes in the app.

### Task 2: agent-start-failed shows the rail and the terminal
**Depends on:** Task 1 (reads the rail's new data attributes and the terminal reading it changes)
**Files:** `scripts/cdp/scenarios-agent-start-failed.mjs`

Every existing step still passes. Each new check goes in its step's detail JSON.

- **1c reads the Events rail as well.** After its existing checks, check that the Cockpit's Events rail holds no
  `[data-rail-event="finished"]` row whose `data-rail-focus` is the failing agent's id or the exited agent's id.
  - Record in the detail the rail rows read for those two ids.
  - If the rail is not shown on the Cockpit at that width, show it the way the app does, and say how in the detail.
  - Keep the step's screenshot.
- **New step 9b, after 9 and before teardown: a terminal whose shell ended does not read exited before its session.**
  - Setup: open a plain terminal tab the way the scenario's other tabs are made, with no `session:agent` meta. Push it
    to `ctx.tabIds` so teardown closes it.
  - Wait for its roster row, `kind: "terminal"`.
  - Stage the store's controller status for its block as `done`, the way 5d stages one, with a version newer than the
    one in the store.
  - Check:
    - its roster row has no `exitedBeforeSession`;
    - its activity is not "Exited before it started a session";
    - the Idle list (`data-idle-section`, opened) does not show that line on its row.
  - Put the real status back: forget it and seed it, as 5b does.
  - Take a screenshot under `cdp-shots/`.
  - If the scenario cannot make a plain terminal tab, say so in the detail and stage the row through the roster
    instead. Do not drop the check.

Acceptance:
- `node --check scripts/cdp/scenarios-agent-start-failed.mjs` passes.
- Final runs `node scripts/cdp/final-verify.mjs agent-start-failed`. Step 1c, with its rail check, and step 9b pass,
  with every earlier step.
