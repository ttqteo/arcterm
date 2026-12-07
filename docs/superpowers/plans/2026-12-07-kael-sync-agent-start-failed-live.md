# agent-start-failed passes live again after the composer toast change

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

### Task 1: Make agent-start-failed steps 6, 6b, 7, 7b and 8 pass on a live app
**Depends on:** none
**Chunk:** (follow-up) agent-start-failed steps 6, 6b, 7, 7b and 8 fail live on main (bad5ca0aa)
**Files:** `scripts/cdp/scenarios-agent-start-failed.mjs`, `frontend/app/view/agents/agentcomposer.tsx`, `frontend/app/view/agents/chatpending.ts`, `frontend/app/view/agents/chatpending.test.ts`, `frontend/app/cockpit/notificationtoasts.tsx`

First run `wsh effort show e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2 --kickoff` and weigh every call against it. Read run cdcbc119's report (`wsh runs show cdcbc119`): its commit f6ba6ecbb gave every composer's failed send to an exited agent a toast with a Restart action, reworded the toast message from "press Restart" to "restart it", and added scenario steps 7, 7b and 8. That run took the bounded path, so its Final never ran. The conductor ran `node scripts/cdp/final-verify.mjs agent-start-failed` on main at bad5ca0aa: steps 1 to 5c pass; 6, 6b, 7, 7b and 8 fail. Its output, shots and the dev app's `waveapp.log` are in `%TEMP%/arc-final-out-eyFGi5` (read them if the folder is still there).

What the conductor saw, to check in the source before you act on it:
- 6 and 6b: the app did what the step wants. `waveapp.log` has `[chat-send] exited-before-session` for both sends, and the shot shows the text back in Chat's box. The step's wait requires a toast whose text includes "Restart", but it reads the text of `[data-notification-toast]`, which in `notificationtoasts.tsx` is the toast body (title and message) only; the action button is a sibling outside it, and the message now says "restart it". By the time the 20 s wait ended, the toast had timed out, so `toasts` read `[]`. Decide whether the step should read the toast's action (as step 7's `notSentToast` already does) or the toast should be found whole; keep the step's other checks (no wavesrv wake error, no tab id).
- 7 and 7b: the shot (`agent-start-failed-7-card-sent-to-exited.png`) shows the Cockpit in Cards with "Live only" on and no card, the exited agent sitting in the collapsed Idle or Background group, so `card` read false. Find out where an exited-before-session agent's card lives on main's Cockpit and send from the composer that is really there; do not add a new card kind or move the agent into the live lane to make the step pass (the kickoff's failure line).
- 8: `starting` read false: the step never staged an agent still starting. Find why from the scenario and the app log.

Fix the scenario where it is the scenario's fault. Where a step shows the app is wrong (a toast with no way to Restart, a composer that cannot reach an exited agent), fix the app in the listed files and add a `chatpending.test.ts` case for any pure logic you change. A CHANGELOG line only if the app's behaviour changes for the person. You run no CDP (`ARC_RUN_AGENT`): Final is the live pass, so make every step's recorded detail say clearly what it saw. Decide the design calls yourself and record them. Acceptance: Final passes all 13 steps of agent-start-failed; check:ts is clean.
