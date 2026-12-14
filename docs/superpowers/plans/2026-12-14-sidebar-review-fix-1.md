# Review the sidebar: fix round 1 (Verify's navitems timeout)

**Spec:** `docs/superpowers/specs/2026-12-14-sidebar-review-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/sidebarreview ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sidebar-review app-bar-narrow surface-smoke`

The final stage's Verify failed on the merged result in one test, `frontend/app/view/agents/navitems.test.ts`
("nav rail items > load before settingsui maps them, whichever module comes first"). The test timed out at vitest's
20 s `testTimeout` (`vitest.config.ts:52`), both in the full suite and when rerun alone (20.0 s). The lead reran it
alone afterwards with `--testTimeout=180000`, and it passed in 16.6 s. So it is not a hang. The case pays the cold
transform of the app's module graph through two dynamic imports inside its own 20 s, and a loaded machine pushes that
past the limit. It is chunk 38 on the "Flaky tests" effort: it was already seen failing then passing on a rerun in runs
2036dca9 and 8338978a.

### Task 1: Pay navitems' cold imports in a beforeAll, so the case's timeout does not depend on machine load
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/navitems.test.ts`

Goal: the test keeps checking what it checks (navrail loads first, then settingsui maps the rail's items without
failing), but the cold transform of the module graph no longer runs inside the case's 20 s.

- Follow the pattern of 3e98aba97 (`gridstore.persist.test.ts`, `railstore.test.ts`) and 9e778d777 (`browsershim.test.ts`).
  A `beforeAll` with a 120 s timeout makes the two imports, in the same order: `./navrail` first, then `./settingsui`.
  It keeps what the case needs (`startupLabel`). The case only asserts on it, under the default timeout.
- Keep the comment that says why navrail comes first (the 1.18.4 black window). Add one line saying why the imports sit
  in the hook.
- Do not raise `testTimeout` in `vitest.config.ts`, and do not change `navrail`, `navitems` or `settingsui`.

Acceptance:
- `node node_modules/vitest/vitest.mjs run frontend/app/view/agents/navitems.test.ts` passes.
- The same command with `--testTimeout=50` also passes: the case no longer depends on the import's time.
- The test still fails when the import-order bug comes back. Check this once by hand and revert the probe; do not commit
  it. Make settingsui read navrail's items at load in a way that throws while they are not yet defined, for example
  through a temporary throwing getter, and the file must fail. Say in the report how you checked it.
- `npx eslint frontend/app/view/agents/navitems.test.ts` and `npx prettier --check frontend/app/view/agents/navitems.test.ts`
  are clean.
