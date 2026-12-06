# Kael sync 12-04, follow-up: a message sent to an exited agent

Run b59dc2ad (chunk 8) added the pre-session exit states: an agent whose process ended shows the exited state with a
Restart button in Chat's empty area. Its t-3 and t-7 reports say, by reading only, that a message typed into Chat's
box while the agent is exited draws as a pending bubble (`opening` hides `ChatEmpty`, so the Restart button goes out
of sight) and is sent to a dead terminal, where it never lands until the pending message times out.

Reading the source (plan review) shows the claim is half true. A kept-exited block keeps its controller with no input
chan (`pkg/blockcontroller/shellcontroller.go`, `keptBeforeSession`), so every write gets "no shell input chan":

- A one-line message of 200 chars or fewer fails at stage `type`; `processGone` (`frontend/app/view/agents/chatpending.ts`)
  matches it, and the composer restarts the agent with the message (`wakeAgent`).
- A multi-line or longer message goes as a paste through the mounted terminal, which reports no error; the Enter then
  fails at stage `enter` with "no shell input chan" (or at stage `echo` after 8 s). `processGone` matches stage `enter`
  only on "no controller found for block", so there is no restart: the text is not put back and the toast says to
  press Enter in the terminal. `chatpending.test.ts` pins `enter` + "no shell input chan" as not gone today.

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/wshserver`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed`

### Task 1: A send to an exited agent restarts it or gives the text back, at both send stages
**Depends on:** none
**Chunk:** (follow-up) A message sent to an exited agent hangs as pending
**Files:** `frontend/app/view/agents/chatpending.ts`, `frontend/app/view/agents/chatpending.test.ts`, `frontend/app/view/agents/agentcomposer.tsx`, `scripts/cdp/scenarios-agent-start-failed.mjs`, `CHANGELOG.md`

First run `wsh effort show e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2 --kickoff` and weigh every call against it. Read run
b59dc2ad's spec `docs/superpowers/specs/2026-12-06-kael-sync-run-tab-picks-design.md` for the exited state.

The one restart path for a send is the composer's `processGone(f)` branch in `agentcomposer.tsx`, which calls
`wakeAgent(agent.id, { message })`: it carries the message, and wavesrv's `AgentsWakeCommand`
(`pkg/wshrpc/wshserver/wshserver_agentsleep.go`) restarts an exited controller from its `cmd:args` (an agent with no
session has no resume args, so it starts on its launch flags). The Restart button in Chat's empty area
(`chatpane.tsx`, `resyncController({ forcerestart: true })`) is a separate control and stays as it is: do not route
it through `wakeAgent`, do not add a second restart control, and do not hide the box. A failed wake writes
`agent:wakefailed`; for an agent that is not asleep nothing draws it (`sleepingOf` in `agentsleep.ts` reads it only
under `agent:sleeping`), and the next wake clears it, so that mark needs no change.

1. In `chatpending.ts`, make `processGone` read stage `enter` with "no shell input chan" as process gone, as it reads
   stage `type`. Before you do, confirm in `shellcontroller.go` that a nil input chan means no process can have taken
   the pasted text (so a restart cannot type it twice); if the source shows a live process could have, keep `enter` as
   it is, give the text back with a toast instead, and say why in the report. Update the comment above `processGone`.
2. In `chatpending.test.ts`, replace the `enter` + "no shell input chan" → false case and pin both stages of the
   exited state: `type` + "no shell input chan" → gone, `enter` + "no shell input chan" → gone. Keep `echo` and
   "shell input buffer full" not gone. If the decision of what the composer does on a failed wake (text back, toast
   text) is not already pure, extract it beside `sendFailure` and test it there; no jsdom.
3. In `agentcomposer.tsx`, change only what step 1 or 2 needs: a send that the restart path takes must either land
   once the agent is back or put the text back in the box with a toast saying why.
4. In `scenarios-agent-start-failed.mjs`, after step 5 (the exited state), add a step that sends to the exited agent
   (its `node -e` program exits again, so the wake cannot come back) first a short one-line message, then a
   multi-line message over 200 chars, and checks for each that it does not stay a pending bubble: it lands, or the
   box holds the text again and an error toast names the agent. Wait with the scenario's existing polling helpers,
   long enough for the wake's ready timeout. Number it after the existing steps and keep the cleanup steps working.
5. Add a `Fixed` line to `CHANGELOG.md`'s top section, written for the user.

Acceptance: `npx vitest run frontend/app/view/agents/chatpending.test.ts` passes (and any other test file you
touched); the `processGone` tests cover both the `type` and the `enter` stage of "no shell input chan"; `task check:ts`
is clean; the new scenario step is in `agent-start-failed`, which Final runs.
