# New agent, the task as a card: round 2 fixes

**Spec:** `docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/runroute/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs launcher launcher-empty launcher-resume launcher-session-peek tools-launcher run-start-choice run-start-choice-live parked-launch route-picker-flat draft-model-menu`
**Prototype:** D:\work\arcterm\.superpowers\design\new-agent-look\project

**Goal:** the final stage's Verify passes. One test failed there, `pkg/remotemode/web/projectors.test.js` > "sync:remoteweb lists every
bundled module of the repo as a source", and it stopped the stage before the scenarios ran.

**Cause:** commit `f8325eb6c`, on the base before this run, made `chattagblocks.ts` import `chatpastes.ts`, which imports `chatmarks.ts`
and `chatfences.ts`. The phone page's bundle holds the three now, and `sync:remoteweb` in `Taskfile.yml` does not list them. The run's own
work did not cause it. `main` has the same fix already (`ecc19e3ae`).

The 10 scenarios are the first plan's, two over the usual 8, for the reason its decision 6 gives. This plan changes no view.

### Task 1: List the three chat modules as sync:remoteweb sources
**Depends on:** none
**Files:** `Taskfile.yml`

In `Taskfile.yml`, task `sync:remoteweb`, add to `sources` the three modules the bundle holds and the list lacks:
`frontend/app/view/agents/chatfences.ts`, `frontend/app/view/agents/chatmarks.ts` and `frontend/app/view/agents/chatpastes.ts`, each in its
alphabetical place among the `frontend/app/view/agents/chat*.ts` lines. Make the lines and their places the same as `main`'s
(`git show ecc19e3ae -- Taskfile.yml`), so the land merges with no conflict.

Change nothing else: the committed bundle is current (the test beside this one says so), so do not regenerate it, and do not loosen the test.

Acceptance:
- `npx vitest run pkg/remotemode/web/projectors.test.js` passes, all 8 tests.
- `git diff ecc19e3ae -- Taskfile.yml` shows no difference inside the `sync:remoteweb` task.
- No scenario step: nothing rendered changes.
