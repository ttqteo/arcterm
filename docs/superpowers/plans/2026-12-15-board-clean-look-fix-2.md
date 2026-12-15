# Board: the clean look — fix round 2

**Spec:** `docs/superpowers/specs/2026-12-15-board-clean-look-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boardkind/... ./pkg/boarddrawer/... ./pkg/boardforward/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-clean-look board-graph-layout board-new-shapes boards-chat`

Goal: the round-2 Final failed 1 step of 45, `boards-chat` 3 ("no toast while the Agent surface shows the board's
agent"). Its toast list held one toast, `Storage 5.4 GB can be cleaned`, with an Open button. The board raised no
toast.

Why it happened:

- That toast is the storage nudge (`frontend/app/view/agents/storagenudge.tsx`). When a storage scan finishes and more
  than `storage:nudgegb` can be cleaned, the nudge shows once a day per viewer. The default threshold is 2 GB
  (`DEFAULT_NUDGE_GB`, `storagemodel.ts`), and the day is kept in `localStorage["storage.nudge.lastday"]`.
- The app under test scans a machine that holds 5.4 GB to clean, so the toast can come up at any point of the Final. It
  happened to come up inside step 3's 1.5 s wait. Its time on screen is `TOAST_TTL_MS`, 6 s.
- Step 2 is exposed to the same toast: it clicks the first `[data-notification-action]` on the page, which could be the
  storage toast's Open.
- This run did not cause it: no file it changed touches the nudge. The step is flaky on the base.

Decision:

- Nothing in the product changes. The scenario keeps the nudge out of its own run, and step 3 stays as strict as it is
  ("no toast at all").
- Other scenarios that read toasts are exposed too, outside this Final. That is an open issue for the lead's report,
  not this round.

### Task 1: `boards-chat` keeps the storage nudge out of its run
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`

In `arrange`:

- Mark the nudge as already shown today in the page: set `localStorage["storage.nudge.lastday"]` to
  `dayKey(Date.now())`.
  - Take `dayKey` from `app/view/agents/storagemodel.ts` through the page's `mod`, so the format has one source.
  - Keep the previous value in `ctx`.
- Then dismiss any toast already on screen, through `dismissToast` on the ids in `toastsAtom`
  (`app/cockpit/notificationstore.ts`). A scan that finished before `arrange` may already have raised one.

In `teardown`:

- Put the key back as it was, removing it when it was not set before.
- Do this in its own try/catch, the way the file's other teardown parts are written.

Limits:

- Do not loosen or filter any toast check, and change no step's assertions. Step 3 still fails on any toast.
- Do not run prettier on the file: it is hand-formatted.

**Acceptance:**

- `node --check scripts/cdp/scenarios-boards-chat.mjs` passes.
- Scenario `boards-chat` passes every step in the Final, step 3 included, with its check unchanged (`list.length ===
  0`).
- After teardown the key is back to the value it had before the scenario.
