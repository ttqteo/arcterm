# Chat's new-turns rule after a surface switch: fix round 2

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-unread-away-turns-design.md`
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-unread-unfocused launcher-resume chat-calm-work chat-unread-turns study-chat`

Round 2's Final ran no scenario. Its report is not this round's result:
- The dev app came up colder than in round 1: vite was ready in 10.2 s, not 1 s, and the Rust host rebuilt
  (`final-shots/673e4c6e-…/2/dev-app.log`). CDP answered at 16:27:55 ("dev app answered after 76s").
- `verify.mjs` attached at once and `attach()` threw `no arcterm page on :9230 (only a local page counts)`
  (`attach.mjs:186`). That error means `/json/list` held no local main page yet. `final-verify.mjs`'s `answers` only
  checks that `/json` replies OK, which WebView2 does before its page has loaded the dev URL. `verify.mjs`'s own render
  wait (`renderWait`, up to `LOAD_WAIT_MS`) comes after `attach`, so it never ran.
- `final-verify.mjs` then published the tree's `cdp-shots/` (`publishShots(SHOTS_DIR, out)`). Nothing had cleared it, so it
  still held round 1's run from 15:49: round 2's `shots.json` is byte for byte round 1's. The "1 step failed" it reports
  (step 8, `agent:34` at +10) is round 1's result, from before 87d555b75 merged run 531db0e1's fix.

So step 8 has not yet run on this round's code, and two harness defects stopped it. Neither is the run's code, and both
are on the base. Each task fixes one. No scenario step changes.

### Task 1: The Final waits for the app's main page before attaching
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/attach.mjs`, `scripts/cdp/attach.test.mjs`, `scripts/cdp/verify.mjs`

Goal: a dev app whose CDP answers before its main page is listed is waited for, not failed.

Acceptance:
- `attach(port, { waitMs })`: with `waitMs` > 0 it polls `/json/list` (about every 500 ms) until `pickMainTarget` finds a
  page or `waitMs` has passed, then attaches or throws today's "no arcterm page" error. Its message says how long it
  waited. The default stays 0, so `cdp-shot.mjs`, `seed-brief.mjs`, `termflood.mjs` and `whatsnew-shot.mjs` behave as
  today. `attachByUrl` already has such a loop: share one wait helper between the two, not a second copy.
- An unreachable CDP (`cannot reach CDP`) still throws at once. It is a different failure from a page not listed yet.
- `verify.mjs` attaches with `waitMs: LOAD_WAIT_MS` (`report.mjs`, the deadline its render wait already uses). When no
  page comes by then, it prints `no arcterm page on :<port> after <N>s, so no scenario ran` and exits `EXIT_UNVERIFIED`,
  as its `not-loaded` case does. Any other attach error is a failure, as today.
- Vitest in `attach.test.mjs` for the wait, driven by a fake target list rather than a network. It returns the page that
  appears on a later poll, and returns none once `waitMs` has passed. With `waitMs` 0 it lists once. Run:
  `npx vitest run scripts/cdp/attach.test.mjs`.
- No prettier on these files. Keep their 4-space formatting.

### Task 2: A Final publishes only the shots its own run wrote
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/final-verify.mjs`, `scripts/cdp/final-verify.test.mjs`, `scripts/cdp/finalshots.mjs`

Goal: a Final whose scenarios never ran never reports another run's steps.

Acceptance:
- Before `final-verify.mjs` starts `verify.mjs`, it removes the tree's `SHOTS_DIR` (`cdp-shots/`, gitignored output that
  `verify.mjs` writes). A later `publishShots` then finds only this run's shots, or none.
- With no shots from this run, it publishes nothing to `ARC_FINAL_OUT` and keeps `verify.mjs`'s exit code and reason,
  rather than a manifest of old steps.
- If the removal fails, the Final says why and ends unverified (`unverified(...)`), since it could not tell which shots
  are its own. It neither carries on with old shots nor swallows the error.
- One helper does the removal (in `finalshots.mjs`, beside `publishShots`, if it fits there), with a vitest in
  `final-verify.test.mjs` on a temp dir. It removes an earlier run's `shots.json` and images, and does nothing when the
  dir is absent. Run: `npx vitest run scripts/cdp/final-verify.test.mjs`.
- No prettier on these files. Keep their 4-space formatting.
