# Kael sync 12-04, follow-up: a message sent to an exited agent — fix round 1

Final round 1 failed on the merged result (`5db2d34`). The composer's restart path (`processGone` → `wakeAgent`) never
restarts an agent that exited before it started a session: `AgentsWakeCommand`
(`pkg/wshrpc/wshserver/wshserver_agentsleep.go`) resolves the tab through `buildAgentRoster`, which skips a non-sleeping
tab with no reported harness status (`wshserver_agentmsg.go`, ~265), so the wake fails at once with wavesrv's roster
error (`tab "<uuid>" is not a live agent session; wsh agents list shows the live agents`). Final steps 6 and 6b show it,
and the toast prints that raw error, with the tab uuid and a CLI hint, to the person. The CHANGELOG line promises a
restart that never happens.

**Lead's call (product):** for this state the send does not restart the agent. Chat gives the text back with a plain
toast pointing at the Restart button. Reasons: the state already has its own control, Restart in Chat's empty area
(`chatpane.tsx`, `resyncController({ forcerestart: true })`), which comes back into view once the pending bubble is
gone. An agent that exited before it reported a session most often failed at launch (flags, auth, a crash), so a
silent restart with a queued message would usually just fail again, and the person should see the exit first. Teaching
`AgentsWakeCommand` to wake a tab outside the roster would widen a command the CLI and the sleep loop share. A send to
an agent that exited after its session started (`/exit`, a crash) is in the roster and keeps the wake path unchanged.

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/wshserver`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

### Task 1: A send to an agent that exited before its session gives the text back and points at Restart
**Depends on:** none
**Chunk:** (follow-up) A message sent to an exited agent hangs as pending
**Files:** `frontend/app/view/agents/chatpending.ts`, `frontend/app/view/agents/chatpending.test.ts`, `frontend/app/view/agents/agentcomposer.tsx`, `frontend/app/view/agents/chatpane.tsx`, `scripts/cdp/scenarios-agent-start-failed.mjs`, `CHANGELOG.md`

First run `wsh effort show e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2 --kickoff`. Read the round-1 work in `5db2d34`
(`processGone` reads `type` and `enter` + "no shell input chan" as gone; `wakeFailure` sets `restore: true`): keep both.
Do not change `AgentsWakeCommand`, the roster, or the Restart button.

1. Give the composer a way to know the agent is in the exited-before-session state: the same reading that makes
   Chat's empty area draw phase `exited` (`chatEmptyView` in `chatempty.ts`: the block's controller status is done, the
   agent is not asleep and has no start error) and that the agent has no session yet. Find the field the frontend
   already has for "reported a session" (what the roster's harness status feeds) and use it; pass the result from
   `chatpane.tsx` into the composer as a prop, or read it in the composer from the same atoms; do not add a backend call
   on the send path. An agent that exited after its session started must keep the wake path.
2. In `chatpending.ts`, add a pure `exitedFailure(f, harness)` beside `wakeFailure`: `restore: true`, and a message in
   user terms, e.g. "Claude exited before it started a session, so nothing was sent. It is back in the chat box: press
   Restart, then send it again." (the harness's own label, as `chatEmptyView` names it). No uuid, no wavesrv text, no CLI
   hint.
3. In `agentcomposer.tsx`, in the `processGone(f)` branch: when step 1 says exited-before-session, skip `wakeAgent` and
   use `exitedFailure`; otherwise keep the wake and `wakeFailure` as they are. The text goes back to the box, the toast
   title stays "Message to <agent> not sent".
4. In `chatpending.test.ts`, test `exitedFailure` (restore true, message names the harness and Restart, carries no
   "not a live agent session" text) and keep the round-1 tests. If the step-1 decision is pure logic, put it in a pure
   function with its own tests; no jsdom.
5. In `scenarios-agent-start-failed.mjs`, tighten steps 6 and 6b: each send must come back to the box with an error
   toast that names the agent and mentions Restart, and the toast must not contain "not a live agent session" or the
   tab's uuid. The exited state and its Restart button are drawn again. Drop the "either outcome" acceptance; the wait
   no longer needs the wake's ready timeout (the multi-line send can still take the 8 s echo stage, so poll for ~20 s).
6. Reword the round-1 `Fixed` line in `CHANGELOG.md` to the real behaviour: a message sent from Chat to an agent that
   exited before it started a session comes back to the box with a note to press Restart, instead of hanging as pending.

Acceptance: `npx vitest run frontend/app/view/agents/chatpending.test.ts` passes (and any other test file you touched);
`task check:ts` is clean; steps 6 and 6b in `agent-start-failed` require the Restart-pointing toast and the text back.
