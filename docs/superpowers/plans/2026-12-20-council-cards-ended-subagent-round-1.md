# Council card and row in the ended transcript and a subagent's interior: Final round 1 fix

**Effort:** effort:7655bf18-619e-40cf-8805-5f4a6e5ac85e
**Spec:** `docs/superpowers/specs/2026-12-20-council-cards-ended-subagent-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-council agent-subagents-transcript`

### Task 1: agent-subagents-transcript step 7 puts the pinned viewport back, so step 8 reads the rail
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-agent-subagents-transcript.mjs`, `docs/hand-checks.md`

The Final failed one step, `agent-subagents-transcript` 8 "stopped": its detail has no `rail` (the stopped child's
rail row was not found) while `step`, `stoppedInTree: false` and `auditInTree: true` all held. The cause is in the
scenario, on the base: step 7 "scroll" sets `SHORT_VIEW` and, in its `finally`, calls
`Emulation.clearDeviceMetricsOverride` (line 508). That drops the runner's pinned viewport (`scripts/cdp/verify.mjs`
103-104, `VERIFY_VIEWPORT` 1600x950), so step 8 runs at the real window's size (1440x900 in the Final's shot
`cdp-shots/agent-subagents-transcript-8-stopped.png`), where the right rail is collapsed to its icon strip and
`railRows` finds no `[data-rail-subagent]` rows. Step 1, at 1600x950, found the same row (`fxstopped: stopped`).

1. In `scripts/cdp/scenarios-agent-subagents-transcript.mjs`, add a `PINNED_VIEW` constant beside `SHORT_VIEW`,
   `{ width: 1600, height: 950, deviceScaleFactor: 1, mobile: false }`, with a comment that it is the runner's pinned
   viewport (`verify.mjs` `VERIFY_VIEWPORT`), which a step that changes the size puts back. Step 7's `finally` sets
   `PINNED_VIEW` with `Emulation.setDeviceMetricsOverride` in place of `clearDeviceMetricsOverride` (keep the
   `.catch(() => {})`). Leave teardown's clear as it is: the runner sets the pin again after teardown.
2. Step 8 first waits (`polishWaitFor`, `VIEW_WAIT_MS`) for the stopped child's rail row to read `stopped`, then reads
   as today. Its assert and its texts do not change.
3. In `docs/hand-checks.md`, the "Older parts" list (lines 21-28) names parts 15 to 10 twice (two overlapping runs of
   links, already on the base). Make it one run, newest first: part 18 down to part 2 (oldest), each part once, the
   same link form. Change nothing else in the file.

Run no CDP and no app (the Final is the live pass); no prettier on `scripts/cdp/*.mjs` (hand-formatted 4-space);
edit with the edit tool; `node --check scripts/cdp/scenarios-agent-subagents-transcript.mjs` must pass.

Acceptance:
- `agent-subagents-transcript` step 8 passes: the rail row reads `stopped` with the muted dot and word, the step line
  reads `↳ stopped`, the audit child has a tree row and the stopped child none. Steps 1 to 7 and 2b pass unchanged.
- `chat-council` steps 1 to 11 still pass (no file of it changes).
- The "Older parts" list names each of parts 18 to 2 once.
