# CDP scenarios that cannot record their steps: settings-claude-account and launcher 18c

**Effort:** effort:38355234-6a5f-48e5-a016-5b03ca90a394
**Spec:** `docs/superpowers/specs/2026-12-15-scenario-fixtures-offline-design.md` (decisions D1–D6)
**Verify:** `node scripts/verify.mjs ./pkg/claudeaccount ./cmd/server`
**Check:** `node --check scripts/cdp/scenarios.mjs && node --check scripts/cdp/final-verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs settings-claude-account launcher sidebar-review app-bar-narrow`

### Task 1: dev-only endpoint for the Claude token check (spec D1, D2's env line)
**Depends on:** none
**Files:** `pkg/claudeaccount/checktoken.go`, `pkg/claudeaccount/checktoken_test.go`, `cmd/server/main-server.go`, `cmd/server/main-server_test.go`, `scripts/cdp/final-verify.mjs`, `docs/superpowers/specs/2026-10-07-claude-account-switch-design.md`

Acceptance:
- `cmd/server/main-server.go`: `devTelegramAPIBase` becomes one helper, `devEndpoint(envVar, what string) string`. It returns the variable's value only while `wavebase.NoGlobalInstall()` holds, and logs the value it uses. The Telegram call site passes `"ARC_TELEGRAM_API_BASE"`, and its behaviour and log line stay the same.
- After `wavebase.CacheAndRemoveEnvVars()`, wavesrv calls `claudeaccount.SetCheckEndpoint(u)` with `u := devEndpoint("ARC_CLAUDE_TOKEN_CHECK_URL", …)`, and only when `u` is not empty.
- `pkg/claudeaccount/checktoken.go`: new `SetCheckEndpoint(url string)` sets `checkEndpoint`. Its comment says that only the test harness's dev app calls it. `CheckToken` is unchanged.
- `scripts/cdp/final-verify.mjs`: the dev app's env gains `ARC_CLAUDE_TOKEN_CHECK_URL: process.env.ARC_CLAUDE_TOKEN_CHECK_URL || "http://127.0.0.1:18766/v1/messages"`, beside `ARC_TELEGRAM_API_BASE`, with a one-line comment naming the scenario's fake.
- The claude-account-switch spec's check bullet gains one sentence: the override exists, it is dev-harness only, and why a packaged build must never read it (the token would go to another host).
- `TestDevEndpointOnlyInTheHarnessApp` (cmd/server) covers three cases, saving and restoring `wavebase.NoGlobalInstall_VarCache` and using `t.Setenv`:
  - not the harness app, variable set: returns `""`;
  - harness app, variable set: returns the value;
  - harness app, variable unset: returns `""`.
  It cannot build on the old code.
- `TestSetCheckEndpointPointsTheCheckAtIt` (pkg/claudeaccount): `CheckToken` refuses a token that a 401 `httptest` server, set through `SetCheckEndpoint`, refuses. Restore the endpoint in a Cleanup.
- Focused tests:
  - `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./cmd/server -run '^TestDevEndpoint'`
  - `go test ./pkg/claudeaccount -run 'CheckToken|SetCheckEndpoint'`

### Task 2: launcher seeds an agent with flags; 17, 18 and 18c always record (spec D5)
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`

Acceptance:
- Before step 17's agent pick, the launcher scenario waits up to 30 s for the boot harness catalog (`window.__getHarnesses()` not empty). It then keeps a snapshot of the catalog on `ctx` and sets, through `window.__setHarnesses`, a copy in which `claude` is installed: unchanged when claude is already installed, `installed: true` set on claude's entry when it is not, an entry added when there is none. It then picks `claude`.
- Right after step 18d, the snapshot goes back. Teardown also puts it back when it is still on `ctx`.
- Step 17's flag-menu click and steps 18 and 18c lose their `if (hasFlags)` guards. With no `Add a flag` button, 18 and 18c record `ok: false` with a detail naming the picked agent and saying it offers no flags; they never skip recording.
- The comment above step 17 says why claude is seeded (chunk 15: a pick with no flags recorded nothing).
- Scenario steps: in Final, `launcher` records 17, 18, 18c and 18d, and 18c passes with claude's first flag as the one chip.
- No CDP in the worker (`ARC_RUN_AGENT`). `node --check scripts/cdp/scenarios.mjs` passes.

### Task 3: settings-claude-account checks its tokens against a local fake (spec D2–D4)
**Depends on:** Task 2
**Files:** `scripts/cdp/scenarios.mjs`

Acceptance:
- New `caStartCheckFake()` (beside the `CA_*` helpers): a `node:http` server on `127.0.0.1:18766`.
  - `POST /v1/messages` answers 401 when the bearer token contains `fixtureRefused`, and 400 otherwise.
  - It records each bearer token it was asked about.
  - It has a `close()`.
- Arrange starts the fake before its first `claudeaccountadd`. A failed `listen` becomes `arrangeError`, naming the port.
- After A and B are added, arrange sets `arrangeError` unless the fake saw both tokens. The error says the dev app was not started with `ARC_CLAUDE_TOKEN_CHECK_URL=http://127.0.0.1:18766/v1/messages` (the fake saw no check).
- Teardown closes the fake. So does an arrange that fails after starting it.
- New step `6b. a setup-token Claude refuses (401) is refused with Claude's reason under the field, which keeps the token, and nothing is added` runs between step 6 and the `fixtureC` paste. It pastes `sk-ant-oat01-fixtureRefused` and presses Enter. It passes when:
  - `[data-claude-signin-paste-error]` contains `refused this token (401)`;
  - the field still holds the token;
  - the account count is unchanged;
  - the fake saw the token.
  It takes a shot, `cdp-shots/settings-claude-account-paste-refused.png`.
- The scenario's header comment names the fake and the env variable, as settings-telegram's header does.
- Scenario steps: in Final, `settings-claude-account` records every step, 0 included, and passes. Step 0 fails on the old code: online on Claude's 401, offline because the fake saw no check.
- No CDP in the worker. `node --check scripts/cdp/scenarios.mjs` passes.
