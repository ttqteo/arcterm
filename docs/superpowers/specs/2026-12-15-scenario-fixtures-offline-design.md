# CDP scenarios that cannot record their steps: settings-claude-account and launcher 18c

Initiative 38355234 ("Agent surface: bugs and polish"), chunks 9 and 15. Both are fixture problems in
`scripts/cdp/scenarios.mjs`: the product works, but the scenario cannot set up what it checks, so its steps record
nothing (or fail at step 0) and the view goes unverified.

## The two problems

**Chunk 9: settings-claude-account.** Since 7abeb824 `ClaudeAccountAddCommand` sends any `sk-ant-oat…` token an
empty `POST https://api.anthropic.com/v1/messages` (`claudeaccount.CheckToken`) and refuses it on a 401. The scenario
adds its fixture accounts through that RPC (`sk-ant-oat01-fixtureA`, `…fixtureB` in arrange, `…fixtureC` pasted at
step 7, `…fixtureSignin0` printed at step 14). Online, Anthropic answers 401 for each, so arrange fails at step 0 and
nothing after it records. Offline, the check cannot decide and lets them through, which is why the scenario passed
before.

**Chunk 15: launcher 18c.** Steps 18 and 18c (flag menu, flag chip on the Task row) run only `if (hasFlags)`: when the
picked agent offers no flags, they record no step at all, so a run can pass without ever showing the chip. Which agent
is picked depends on which CLIs the machine has installed (the harness catalog; `isRuntimeOffered`).

## Decisions

### D1. A dev-only override of the token check's endpoint, behind the harness app's gate

`wavesrv` reads `ARC_CLAUDE_TOKEN_CHECK_URL` only when `wavebase.NoGlobalInstall()` holds (`ARC_DEV_NO_GLOBAL_INSTALL`,
set only by the test harnesses' dev app), and then points `CheckToken` at it. This is the gate `ARC_TELEGRAM_API_BASE`
already uses (`cmd/server/main-server.go` `devTelegramAPIBase`). The two share one helper
(`devEndpoint(envVar, what string) string`) so there is one gate, not two copies of it.

`claudeaccount` gains `SetCheckEndpoint(url string)`, called once at startup after `wavebase.CacheAndRemoveEnvVars()`
(which fills the `NoGlobalInstall` cache) when the helper returns a non-empty URL. `CheckToken` itself is unchanged:
the same request, the same 401 rule, the same fail-open rule for a check that cannot decide.

Why this one:
- The real check still runs in the scenario. It talks to a stand-in, so the scenario exercises `CheckToken`'s accept
  path (400) and, with D3, its refusal path (401).
- A packaged build never reads the variable. This matters beyond correctness: an endpoint override in a packaged build
  would send the person's real setup-token to whatever host a stray environment variable names.

Rejected:
- Skipping the check in dev builds: that weakens it (the person's dev app would store unchecked tokens), and the
  scenario would no longer exercise `CheckToken`.
- A fixture marker in the token that skips the check: a test special case in product code, reachable by any pasted
  value.
- Writing the accounts straight into the account store and secret store: that bypasses the RPC the scenario drives,
  and the store layout is not the scenario's contract.
- Pointing the check at a dead loopback port, so "cannot decide" lets the tokens through: it would pass, but it tests
  the fail-open branch, not the accept path, and it cannot show a refusal.

### D2. The scenario serves a fake Messages API; final-verify points the dev app at it

`final-verify.mjs` starts its dev app with
`ARC_CLAUDE_TOKEN_CHECK_URL = process.env.ARC_CLAUDE_TOKEN_CHECK_URL || "http://127.0.0.1:18766/v1/messages"`, beside
`ARC_TELEGRAM_API_BASE`.

settings-claude-account's arrange starts a node `http` server on `127.0.0.1:18766` before its first add:
- `POST /v1/messages` answers 401 when the bearer token contains `fixtureRefused`, and 400 for any other token.
- It records each token it was asked about.
- Teardown closes it, and so does an arrange that fails after starting it.

The port is fixed, as settings-telegram's 18765 is. Two Final stages running this scenario at the same moment would
collide, the same exposure the Telegram fake already has. Accepted, and a failed `listen` becomes the arrange error,
naming the port.

### D3. Arrange names the cause when the override is missing

After adding A and B, arrange checks that the fake saw both tokens. If it did not, `arrangeError` says the dev app was
not started with `ARC_CLAUDE_TOKEN_CHECK_URL=<url>` (the fake saw no check). On the old code, step 0 fails either way:
- online with Claude's 401;
- offline with this cause.

### D4. A new step 6b shows the check still refuses

Between step 6 (a value that is not a setup-token) and the `fixtureC` paste, step 6b pastes `sk-ant-oat01-fixtureRefused`.
It passes when:
- `[data-claude-signin-paste-error]` shows the 401 reason (`Claude refused this token (401)`);
- the field keeps the token;
- no account is added;
- the fake saw that token.

It is the end-to-end evidence that the override did not weaken the check. It also shows the dialog's 401 state, which no
step showed before.

### D5. Launcher: seed an installed agent with flags, and record 18 and 18c always

Before step 17 picks the agent row, the launcher scenario waits for the boot harness catalog load, so a late load cannot
overwrite the seed. It then snapshots the catalog with the existing DEV seam `window.__getHarnesses()`
(`harnessupdatestore.ts`), and sets a copy in which `claude` is installed with `window.__setHarnesses(...)`:
- If the catalog already lists `claude` installed, the copy is unchanged.
- If it lists `claude` uninstalled, the copy sets `installed: true` on that entry.
- If it has no `claude` entry, the copy adds one.

It picks `claude`, whose `RUNTIME_FLAGS` list is not empty. The snapshot goes back after step 18d, so steps 19 onward
(the Terminal launch at 26, `claude --version` at 29) see the real catalog. Teardown also puts it back, in case a step
throws.

Steps 17, 18 and 18c drop their `if (hasFlags)` guards. With no `Add a flag` button, 18 and 18c record a failure that
says so; they never record nothing.

Rejected:
- Picking "the first offered agent with flags": on a machine where none is installed, it still records nothing.
- Putting a fake `claude` on the dev app's PATH: heavy, and it changes what other scenarios in the same Final see.

### D6. The Final also runs sidebar-review and app-bar-narrow

Run 4127ba61 landed a sidebar-review check ("each row is drawn once") and found that efed7011e already fits the app bar
(chunks 37 and 38). That run went bounded, so neither was ever run live. This run's Final runs both. A failure is fixed
in this run's Final fix round. For app-bar-narrow, VersionMismatchPill and a JobQueueChip are the first suspects (run
4127ba61's report).

## What fails on the old code

| Check | On the old code |
|---|---|
| settings-claude-account step 0 | fails online (401 from Anthropic) and offline (the fake saw no check) |
| settings-claude-account step 6b | the old code has no override, so it never reaches the fake |
| launcher 18c | on a machine whose picked agent has no flags, the old 18c records nothing; the new one records a result |
| `cmd/server` `TestDevEndpoint…` | fails to build on the old code (no shared helper); it pins that the variable is ignored outside the harness app |

## Out of scope

- A per-slot port for the fakes (D2).
- Recording a real `claude setup-token` run (chunk 7, deferred).
