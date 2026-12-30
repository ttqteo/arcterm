# Dev workflow reference

The details behind the short rules in `AGENTS.md`: packaging, release builds, tests, the Claude mods, the job queue,
worktrees, visual verification, the changelog markup and engine plans for this repo. `AGENTS.md` keeps the rule; this
file keeps the how and the why.

## Packaging

Tauri packaging targets **Windows** (`cargo tauri build` → NSIS; bundles `wavesrv.x64.exe` + `wsh-*-windows.x64.exe`)
and **macOS on Apple silicon** (`src-tauri/tauri.macos.conf.json`, merged over `tauri.conf.json` on a Mac → `.app` +
`.dmg`, signed with the self-signed certificate `arcterm_local_mac` in the login keychain, not notarized: a fixed
identity keeps the permissions macOS grants arcterm (Screen Recording…) across installs, which an ad-hoc signature, a
new cdhash each build, loses; `APPLE_SIGNING_IDENTITY=-` signs ad-hoc on a Mac without it; bundles `wavesrv.arm64` +
`wsh-*-darwin.arm64`, macOS 13+).

`task build:backend` builds into `dist/bin/`: `wavesrv` (stripped windows x64 on Windows; arm64 + amd64 on a Mac) and
`wsh` for the one target the host's bundle ships — windows x64 on Windows, darwin arm64 on a Mac; on a Mac also
`apple-translate.arm64`, Quick translate's Apple Translation helper (`swiftc`, `pkg/translate/apple/`).

The upstream Electron-era docs were deleted on 2026-07-31 (`BUILD.md`, `CONTRIBUTING.md`, `RELEASES.md`, `SECURITY.md`,
`CODE_OF_CONDUCT.md`, the Docusaurus site under `docs/`, `aiprompts/`); the Electron shell lives on the
`legacy/electron` branch.

## Release builds (`task tauri:build`)

`task tauri:build` (alias `build:app`, and what `npm run build` runs) builds a **commit**, not the working tree
(`scripts/release-build.mjs`): it checks HEAD out into `.worktrees/release-build` (junctioning `node_modules` and
`src-tauri/target`; `dist/bin` is the snapshot's own, since a backend build in the checkout wrote its wavesrv through
that junction into a release), so edits other agents make in the checkout meanwhile stay out; syncs the version,
builds the backend, then `cargo tauri build`, and copies the installer (`.exe`, or `.dmg` on a Mac) into the gitignored
`releases/` with the commit in its name (`arcterm_0.15.11_5900060a2_x64-setup.exe`). `releases/` keeps the newest 3
installers: each build deletes the older ones (`scripts/release-prune.mjs`, `KEEP_RELEASES`), since each is 30-50 MB
and `task install` installs from `src-tauri/target`, not from there. Commit what you want in the build
first. `FROM=<commit>` builds another commit; `FROM=tree` builds the checkout with its uncommitted edits (named
`<commit>-dirty`).

**A build needed in a hurry: `FAST=1`.** A full build takes 6-8 minutes on a quiet machine and up to 26 with agents
running: cargo's fat LTO in one codegen unit (`[profile.release]`) holds the whole program in memory and swaps when
RAM is short (15 of the 22 minutes on 2026-11-27). `FAST=1` builds the Rust shell with `[profile.release-fast]` (thin
LTO, 16 codegen units): parallel, far lighter on memory, an exe a few MB bigger that runs the same. It builds in its
own `src-tauri/target/release-fast`, so neither profile's dependency cache evicts the other's (the first fast build
compiles them all once). `release-build.mjs` copies its bundle over `target/release/bundle`, so `task install` installs
it, and names the installer `<commit>-fast`. Vite (about 4 minutes) is the same in both.

**Bumping.** It does not bump by default (`BUMP=none`); for a release pass `BUMP=auto` (or `patch|minor|major`) and
commit the bump. An agent that builds for the person to install passes `BUMP=auto` unasked (`--bump auto --dry-run` on
`scripts/release-build.mjs` previews the pick).

- `auto` reads the built commit's `CHANGELOG.md` (`scripts/release-bump.mjs`). It counts the lines since the last minor
  release: the Unreleased section and the patch releases under it. At 200 lines (`MIN_RELEASE_LINES`), whatever their
  sections, or 10 `<!-- big -->` lines (`MIN_RELEASE_BIG`) it makes a minor release, about one a week. With fewer it
  makes a patch release, so every build the person installs has its own number (their ask, 2026-12-10). With nothing
  Unreleased it builds with no bump. Until 2026-12-16 it counted the Unreleased lines alone (60, or 5 big), which each
  patch build empties: 36 patch builds with 222 lines never reached 1.19.
- Major is always by hand, for a release that breaks something for the person (a feature removed, a config or
  `wsh`/hook contract changed without migrating). A hand-picked bump smaller than the lines call for stops the build
  unless `FORCE=1`.
- An Unreleased section of 120 lines or more is split into even minor releases first (also the person's ask):
  `node scripts/changelog-split.mjs` (`--dry-run` to preview) cuts its lines by when each landed into dated minor
  releases of at least 60, leaves the newest part Unreleased and moves `package.json` and its sites to the last version
  it wrote; commit `CHANGELOG.md` and those files, then build with `BUMP=auto`.
- A bump closes `CHANGELOG.md`'s Unreleased section itself: the build writes `## <version> — <today>` over its lines
  and a new, empty `## Unreleased` above, in the build and in the checkout. Left open, the same lines made every later
  build a release (1.14.0 to 1.22.0 on 2026-12-01, one per build).
- After a bump, commit it (`package.json`, `package-lock.json`, the synced version sites, `CHANGELOG.md`) before the
  install line. A minor or major build tags its commit `v<version>` (local, never
  pushed); a patch build is not tagged, its `release: <version>` commit names it.

Task resolves the global `VERSION` var once per `task` process: bumping and building in the same invocation would stamp
the Go binaries (and the `wsh-<version>-*` filenames) with the pre-bump version. That is why `tauri:build` shells out to
`tauri:build:post-bump` instead of using a nested `task:` call, and why the callee can't be marked `internal`.

## Installing a build (`task install`)

It installs the last `tauri:build` over the installed arcterm and reopens it: on Windows the installer with no pages
(`/P /UPDATE /R`), started through `wsh detach` from a terminal inside arcterm so arcterm's job does not kill it with
the app it closes; on a Mac `scripts/install-mac.mjs`, which quits arcterm, swaps in the built `arcterm.app` under
`/Applications` and reopens it from a detached process (so it works from a terminal inside arcterm; log in
`$TMPDIR/arcterm-install.log`, `--dry-run` to preview).

It first asks the running arcterm (`scripts/install-guard.mjs`) whether a run's final stage is running, and stops and
names the run if so: closing arcterm cuts off the command the stage is on, and a Final command starts over from its
first scenario. `task install FORCE=1` installs anyway. With no arcterm to ask (it is closed, or the shell is not one of
its terminals) it installs without the check and says so.

It closes the running arcterm and every agent in it, so an agent never runs it, even when asked to "build and
install": build, check the installer landed in `releases/`, finish the rest (commit, notes, what to try), then end the
turn with the installer path and `! task install` for the person to type.

## Go tests

On Windows prefix `go test` with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"` (Bash), or every test that opens
the sqlite store panics with cgo off (`goTestEnv` in `scripts/verify.mjs` sets the same).

For a whole package, list your changed paths in a file (`git diff --name-only main > <file>`) and run
`ARC_VERIFY_CHANGED=<that file> node scripts/verify.mjs ./pkg/x ./pkg/y`: it tests only the packages those paths can
break and deals a large package's tests into batches of 20 (`BATCH_TESTS`), each its own process, 4 at a time.
`pkg/orchestrate` is ~1,250 tests, none parallel, adding up to ~1,300 s (2026-11-23): one plain `go test` process cannot
finish it inside go's 10-minute alarm, and this way takes 6 to 9 min. Keep go's default 10-minute timeout: it is per
process, and a batch takes ~20 s, so a run that reaches it holds a hung test, and the timeout's goroutine dump names it.
Before batches, a quarter of the package (~320 s) per process tripped it on a loaded machine with no test hung.

## Dev data and logs

- The dev app keeps its store, config, and WebView2 profile in `%LOCALAPPDATA%\dev.arc.app-dev\{data,config,EBWebView}`
  (isolated from a packaged install, which uses `dev.arc.app`). `task dev:cleardata` / `dev:clearconfig` clear `data` /
  `config`; stop the dev app first. Delete `EBWebView` by hand.
- The Tauri host writes wavesrv's stderr (including panic stacks), frontend `fe-log` lines, and its own `[tauri]` lines,
  timestamped, to `waveapp.log` in the data dir: `%LOCALAPPDATA%\dev.arc.app\data\` packaged, `dev.arc.app-dev\data\`
  dev. Past 10 MB it rolls to `waveapp.1.log` (one backup). `[tauri] wavesrv stderr closed` marks a backend exit.
- `npm run cockpit:fixtures -- <scenario>` injects a fixture roster into the dev app: it writes the scenario (source:
  `scripts/cockpit-fixtures/`) to `public/cockpit-fixtures/active.json`; reload the app to load it. `--clear` returns to
  live data; no argument lists scenarios.

## Launch bench (Windows)

`node scripts/launchbench.mjs` times how a packaged build opens the first time after an update against a second launch
of the same exes. It needs a release build in `src-tauri/target/release` (`task tauri:build:post-bump` in a worktree
builds one without touching `releases/`). Each cold sample replaces `wave-tauri.exe` and `bin/wavesrv.x64.exe` with a
fresh unbuffered copy (`robocopy /J`), the warm one launches them again; it prints the cold and warm medians of
spawn→created and of every `launch:` mark, and writes the samples to `results-*.json` in the bench folder.

- The app runs with `ARC_BENCH_HOME` (`src-tauri/src/bench.rs`): its store, WebView2 folder and frame files stay under
  the bench folder (default `%TEMP%\arc-launchbench`), it skips the single-instance lock and the global hooks, so the
  person's arcterm stays open. Each launch opens a window for a few seconds.
- `--new-hash` appends one byte to each cold copy, for a scanner that caches verdicts by hash. `--samples N` sets the
  pairs (default 5).

## Stopping the dev app on Windows

The dev app and the user's packaged arcterm share the image names `wave-tauri.exe` and `wavesrv.x64.exe`, so
`taskkill /IM wave-tauri.exe` also kills the running arcterm, and every agent inside it (run 700db496 lost a worker's
uncommitted edits this way). List `Get-Process wave-tauri,wavesrv.x64 | Select Id,Path`, and stop only the PID whose path
is in a repo checkout (`src-tauri\target`, `dist\bin`), never one under `AppData\Local\arcterm` (or `AppData\Local\Arc`,
where installs from before the rename live).

## Claude Code mods

`claude/arc-mod/` is the Claude Code mod `wsh` embeds, straight from that folder (`claude/mods.go`, package `claude`;
there is no copy to keep in step). `wsh install-agent-hooks` writes it, minus tests, `testdata/` and
`.claude-plugin/types/` (`claude.Shipped`), to `~/.arc/claude-mod` and lists that folder in
`env.CLAUDE_CODE_PLUGIN_DIRS` of `~/.claude/settings.json`, so every claude launch loads it.

- Check it with `claude plugin validate claude/arc-mod`; `task check:ts` typechecks it (and the two below) with Claude
  Code's own strict options, against the `claude-code` types Claude Code writes beside the installed copy
  (`~/.arc/claude-mod/.claude-plugin/types/`, skipped with a note until a claude launch has written them), tests left
  to vitest. Its pure logic is in `hooks/*-core.ts`, tested by vitest.
- A mod has no `setTimeout` or other Node or DOM globals: wait with `$.clock`.
- A hook that fails is skipped (fails open), so every gating hook in `register.ts` names its choice with a `.catch`:
  `passOn` where arcterm's trouble must not hold the person's work, a refusal or an ask for a guard (the shell's
  `refusal`, the foreign-repo edit check, an `@mention`); `claude plugin validate` lists one without it.
- `claude/arc-view-mod/` (installed to `~/.arc/claude-view-mod`) draws the transcript rows of prompts the arc mod
  submits, and must stay its own plugin because Claude Code never runs a plugin's `ui.render` hook on a row that plugin
  raised. `claude plugin test` does not apply that rule, so judge a drawn row in a live session.
- `claude/skim-mod/` holds the highlighted must-read sentences and `/skim`. arcterm does not install it (an install
  removes the `~/.arc/claude-skim-mod` an earlier build wrote), but Chat imports its `fold-core.ts` and
  `highlight-core.ts`. It is published on its own as `ttqteo/claude-skim`; `node scripts/publish-skim.mjs` copies it
  there, so edit `claude/skim-mod/`, never that repo.

## Skills

arcterm's own skills live in `skills/` (runs, cockpit, conductor, design, detach, doc-review, handoff, initiatives,
brainstorm, learn, notes, council, research, steps, study, visual), embedded into `wavesrv` by `skills/skills.go`. Every agent-sync apply
(each agent launch) seeds them into the vault's skills root, which then projects them into each harness's skills dir,
except Claude's: it gets them in the installed arc mod (`~/.arc/claude-mod/skills/`, additions included), which lists
them as `arc:<skill>`. A skill's `.arc/` delta directory in the vault is kept. `pi/skills/arc-dev` belongs to the pi
package and stays there.

## App icon

`src-tauri/icons/icon.ico`, `icon.icns` and `icon.png` are generated by `node scripts/gen-app-icon.mjs`, which draws
every frame pixel-exact from the mark's grid. Don't regenerate them with `cargo tauri icon`: that downscales
`public/logos/arcterm.png` and blurs the pixel-art mark at taskbar sizes. Tauri takes the ICO's first frame as the
window icon, so the host replaces it with the exe's resource icons (`use_resource_window_icons` in
`src-tauri/src/main.rs`).

## Heavy commands and the job queue

Before every Bash command an agent runs, the Claude mod and the pi tools extension call `wsh jobslot`; a heavy one (a
build, the typecheck, a whole test suite, `npm install`; dev servers excluded) waits in wavesrv's queue
(`pkg/jobqueue`) until its RAM fits, and holds its slot while it runs. A single test file or `-run` filter is light and
never queues.

- Modes: `jobs:mode` `auto` (default) waits for RAM; `slots` also caps them at `jobs:slots` at once; `off` never waits;
  `jobs:pauseuntil` is off for a while. On macOS "fits" reads the OS memory pressure, on Windows the commit charge
  against the RAM.
- A `wsh protect` job goes ahead of the queue, starts once no heavy job runs, and holds every other heavy one back,
  engine steps included, whatever the mode, until its command exits.
- `wsh jobs hold` (the machine-local `jobs:hold`, Clean Slate's) holds the queue: nothing queued starts, Protect, engine
  steps and NoCPU calls included, over any mode or pause, until `wsh jobs release` or Release in the Jobs popover;
  running jobs finish and Run now still starts one. A command your agent runs then waits too: release it, or Run now.
- A heavy Claude command run with `run_in_background` waits inside its own shell instead (the mod puts
  `wsh jobslot --hold-parent` in front of it), and wavesrv holds the slot until that shell exits; the permission check
  still reads the command as written. The engine's Verify, Final and heavy Setup queue too.
- With no heavy job running, a job whose RAM does not fit still starts at once, except an agent's job while an agent
  outside its own run is working with nothing queued (`Config.Outside`, `JobQueueOutside`): that one waits for the
  RAM up to `jobqueue.AloneWait` (5 min), then starts anyway. Claude Code stops a background command when the machine
  runs critically low on memory while its session is idle, which is how run 40bd8364 lost two workers' test runs.
  Engine steps run under wavesrv, out of that guard's reach, and never take this wait.
- The commands and their RAM estimates are one table in `pkg/memgate/memgate.go`, the fallback: wavesrv measures each
  Claude Bash command's process-tree peak (`pkg/jobmeter`), keeps the last 5 per command pattern and project in
  `jobpeaks.json` in the data dir (`pkg/jobpeaks`) and admits the next run on the largest × 1.2, so a measured peak
  replaces the table's number; an unknown command (`make build`, or a script run by name such as `sh test/render.sh`
  that is not named e2e or smoke) measured at 1 GB or more queues too, which wavesrv
  tells `wsh jobslot` through `~/.arc/jobslot-learned.json` (written only by a wavesrv that installs the global hooks,
  not a dev app). A run whose tree ran `docker`, `docker-compose` or `kind` is kept at no less than 2 GB, or its table
  figure when higher: its containers take their RAM in Docker's daemon, outside the tree the meter reads.
- `auto` also caps the CPU: one heavy job per 6 CPUs (`jobqueue.CPUsPerJob`), so two at once on the 12-thread Windows
  machine; the next waits "CPU busy, 2 at a time".

## `task check:ts` time

Measured 2026-12-18 in a junctioned run worktree, as an engine task tree is (open-issues "(arcterm) check:ts time in
run worktrees" has the rest):

- **Alone, ~50 s:** the frontend tsc ~45 s (40 s of it the type check, on one core), the three mod checks ~3 s, Task
  itself ~1 s. **~105 s with a cold disk cache:** a worktree's `node_modules` is the main checkout's, on the Windows
  machine's D:, a hard disk; tsc reads 4,500 files, 1,675 of them from there (44.5 s of reading cold, 0.5 s warm).
- **A rerun in the same tree is cheaper:** `tsconfig.json` keeps an incremental cache in the tree's
  `.task/tsc/frontend.tsbuildinfo`, so an unchanged rerun takes ~10 s. A changed export, or the first edit after the
  cache was made, still rechecks everything; a fresh tree's first run is always the full one.
- **Beside other runs, minutes:** the typecheck shares the machine with Finals (a cargo build and a dev app), release
  builds, Verify suites and agents starting up, and may first wait for one of the two slots. Over 112 run-worktree
  runs on 2026-12-16..18 the run held its slot a median 88 s, p90 ~4 min, at most 11 min; 28 of them waited first,
  p90 2.6 min, at most 5 min. Two typechecks side by side slow each other only ~20%, so a long one is the machine's
  load, not the typecheck.

In a run worktree, run it in the background, once the code is done, and read a long time as load, not a failure.

## Subagent cost: what the rules come from

- On 2026-10-08 a docs rewrite with four research subagents and a few real Claude agents staged for screenshots took
  the account from ~20M to ~220M tokens in an hour. ~200M of it went to subagents that `cat` whole files, then made ~140
  calls on a 400–566k context. Hence the research/writer split; the briefs are in `docs/agents/subagent-briefs.md`.
- The 2026-10-10 read-only survey of 21 Notion database schemas took sonnet ~207k tokens over 48 calls: a haiku job.
  A subagent whose job is to gather, not judge (list or fetch things, grep and report `path:line`, check a list against
  a source, the research half of the split) runs on haiku and returns raw facts. Design, review, root-cause debugging,
  writing code or prose, and any agent holding write tools where a slip is costly stay on sonnet or better.

## Worktrees

`task worktree:prepare` (run inside the worktree) junctions `node_modules`, `src-tauri/target`, `dist/bin` from the main
checkout so `task dev` there is fast instead of a cold npm+cargo install. `npm:install` (behind `task dev` and
`task check:ts`) skips the install when `node_modules` is a link, so both are safe in a junctioned worktree, an engine
run's included; a real `npm install` there would replace the junction with a full copy.

Remove with `task worktree:cleanup -- <path>`: it deletes the junction links first, never a real directory (a recursive
delete can follow a junction into the main checkout and wipe its `node_modules`), then runs `git worktree remove` and
`git branch -d`.

To run a worktree dev app beside the main one it needs its own everything: CDP port and WebView2 profile
(`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9223"`, `WEBVIEW2_USER_DATA_FOLDER`), Vite port
(`task dev -- --config <json>` setting `build.devUrl` and a `beforeDevCommand` with `--port N --strictPort`), store
(`ARC_DEV_DATA_DIR`, a short path: wavesrv binds `data\wave.sock` under it, and Windows caps a unix socket path at 108
bytes), and its own `CARGO_TARGET_DIR` and `dist/bin` instead of the junctions, which a build writes through into the
main checkout. `ARC_DEV_NO_GLOBAL_INSTALL=1` keeps it from installing its hooks and `~/.arc/bin/wsh` over yours, and
keeps its wavesrv on a vault in its own data dir with no agent sync into your harnesses (`browser-app.mjs` always sets
it). `scripts/cdp/final-verify.mjs` does all of it and runs the scenarios itself, but only with an out dir: by hand,
`ARC_FINAL_OUT=<dir> node scripts/cdp/final-verify.mjs <scenario...>` (without it, it exits 3 "ARC_FINAL_OUT is not
set"). Against a worktree app you started yourself, `CDP_PORT=<port> task verify:ui -- <scenario...>` (CDP_PORT means
`--live`).

## Visual verification

There is no jsdom/render-test harness for the cockpit: verify rendered UI by screenshotting the live dev app over the
Chrome DevTools Protocol. Tauri renders through WebView2 (Chromium/Edge on Windows), which speaks CDP.

- **Enable:** `src-tauri/src/main.rs` sets `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, gated by
  `#[cfg(debug_assertions)]` (compiled out of `cargo tauri build`, never ships).
- **The installed app, to profile its renderer under real load:** write a port number into
  `%LOCALAPPDATA%\dev.arc.app\data\debug-port` (`src-tauri/src/debugport.rs`) and open arcterm again; it then answers CDP
  on `127.0.0.1:<port>` and says so in `waveapp.log`. A file, not an env var, because the installer opens arcterm on its
  own. Delete the file when the measuring is done: while the port is open, any local process can drive the app. A
  `--remote-debugging-port` in the environment arcterm is opened with is dropped, so the file is the only way in: an
  arcterm terminal can carry one (a dev build, or an installed one with the file, sets it in its own environment), and
  `task install` hands it to the installer's relaunch.
- **Capture:** `node scripts/cdp-shot.mjs [out.png] [port]` discovers the page target (port defaults to `9222`; it
  ignores `CDP_PORT`) and writes a PNG (the page is the Vite app inside WebView2, `http://localhost:5174/`). The same
  attach pattern drives full CDP (`Runtime.evaluate` to read the DOM / jotai atoms, `Input.dispatchKeyEvent` for keys).
  `claude-in-chrome` MCP can't attach (needs Chrome + extension): use raw CDP.
- **On a Mac:** WKWebView answers no CDP. `task dev:browser` runs the cockpit in headless Chrome on CDP `:9222` (vite
  `:5180`; `-- --headed` to watch) with its own store (`~/Library/Application Support/dev.arc.app-browser`), then
  `task verify:ui -- --live <name>` (it and Final pass `--experimental-websocket` for node 20, which has no global
  WebSocket without it; run `node --experimental-websocket scripts/cdp-shot.mjs` there too). It is
  Chromium, like WebView2, not WebKit, and has no Tauri host: a WebKit-only bug, or a scenario marked `host: true`,
  needs the real app.
- **Scenario harness:** `task verify:ui -- <name...>` (→ `scripts/cdp/verify-ui.mjs`) starts an app of its own from
  the tree through `final-verify.mjs` (its own store, vault, ports and build slot; ~90 s to boot on a warm slot, a cold
  cargo build the first time a slot is used), then runs each scenario in `scripts/cdp/scenarios.mjs` as arrange → goto
  → shot → assert → teardown, prints a PASS/FAIL table, writes a contact sheet, and exits nonzero on failure. With no
  names it runs every scenario. `-- --live <name...>` (or `CDP_PORT=<port>`) runs `scripts/cdp/verify.mjs` against an
  app already running instead: quicker while iterating, but the main dev app shares your vault, so a scenario that
  creates initiatives or notes shows them in your installed arcterm while it runs, and leaves them if its teardown
  breaks. Shared attach logic is in `scripts/cdp/attach.mjs`; it attaches only to a local page. Every scenario starts
  with the Agent list By project (`agent.tree.mode`, By work by default): `verify.mjs` pins it before each one, reloading
  when it changed, and puts the value it found back at the end; a scenario about the Flat list sets it itself.
- **A Final's app has a Claude Code dir of its own:** `final-verify.mjs` sets `CLAUDE_CONFIG_DIR` to `<store>/claude`
  on the app and on `verify.mjs`, so it lists, scans and resumes none of your sessions (run 8d84477f's Final resumed its
  own lead in the app). A scenario that seeds a transcript or a memory for the app to scan writes it under
  `claudeDir()` (`scripts/cdp/claudedir.mjs`), never `join(homedir(), ".claude")`; with `--live` both are `~/.claude`.
  A Go reader of Claude's dir goes through `wavebase.ClaudeDir` / `ClaudeConfigDir`.
- **A step that tests several things names each one** with `checks()` (`scripts/cdp/checks.mjs`: `c.eq`, `c.has`,
  `c.hasAll`, `c.is`) and passes the list as its verdict, as `scenarios-chat-pair-blocks.mjs` does. A failed step then
  prints the checks that broke (`✗ head: want contains "2 agreed", got "1 agreed"`), and the screenshot viewer's Steps
  drawer leads with them; one `a && b && …` over the whole state only says the step failed. Keep its whole read state as
  the step's detail: the drawer draws it as a table under the checks.
- **A scenario that needs a run with a DAG** follows `docs/reference/cdp-run-fixtures.md`.
- **Test data:** `node scripts/inject-live-agents.mjs <scenario>` (see that script's header).
- **Motion:** `node scripts/cdp/motion-trace.mjs` watches a change frame by frame (a change drawn in one frame prints as
  a `SNAP`). On 2026-11-23 a board's turns column shipped with no fold motion, and the fold added for it left the column
  stuck 32px wide when Collapse came mid-slide; only the frame trace showed it.

## CHANGELOG markup

The app shows `CHANGELOG.md`'s lines as What's new. The top section stays `Unreleased` until its build, when the bump
replaces that word with the build date; if the top section already has a date, open a new `## Unreleased` above it.

- A line about something the user can open ends with `<!-- try: <global binding id> -->` for its Try it button.
- A new feature worth opening the app to try ends with `<!-- big -->`, which makes it one of its release's (at most 5)
  cards (the file's header says how). A new feature with UI the person would open to try is big: don't leave it
  unmarked to skip its picture, since a big line is also what makes the next build a minor.
- A big line ends with its picture, `<!-- shot: <file> -->`, or with `<!-- shot: none -->` when there is nothing to
  picture (a `wsh` command, a behaviour); `whatsnew.test.ts` fails one with neither, in Unreleased and from 1.9.0 on.
- Make the picture from the dev app with the feature on screen: `node scripts/whatsnew-shot.mjs <topic> [--selector
  <css>]` (`CDP_PORT` for a worktree app) writes `public/whatsnew/<next minor>-<topic>.webp`, 2:1 and under 120 KB, and
  prints the comment; in the scenario that shows the feature, `await h.whatsnewShot("<topic>", { selector })` does the
  same, so a Final run leaves it in the run's tree. Once a CHANGELOG line ends with `<!-- shot: <any version>-<topic>.webp
  -->`, the scenario's call writes to the run's out dir (`ARC_FINAL_OUT`, else the temp dir) instead, so a rerun leaves no
  new picture in the tree; a retake is `whatsnew-shot.mjs`, which always writes into the tree.
- A merge conflict in it keeps both sides' lines.

## Engine plans for this repo

Plans the engine runs (`wsh runs start --plan <file>`, or + Run → Orchestrator → A plan file; a lead hands its own plan
over with `wsh jarvis dag submit --plan`) follow `jarvis.PlanFormat` (`pkg/jarvis/plan.go`; the guide is
`docs/guide/plan-format.md`).

- **Header lines:** optional `**Verify:**`, `**Setup:**`, `**Check:**` and `**Final:**` commands in backticks before
  the first task, which run in a POSIX shell (Git Bash on Windows), and an optional `**Prototype:**` design-canvas path
  (not in backticks; absolute, since `.superpowers/` is gitignored and a run's worktree has no copy).
- **Setup:** a plan with no Setup line runs the project's checked-in `.arc/setup` (one command) instead; this repo's
  junctions the main checkout's `node_modules`, `src-tauri/target` and `dist/bin`. With neither, the engine junctions
  the main checkout's installed `node_modules` into each tree where the manifests match (`pkg/orchestrate/linkdeps.go`).
- **Verify** for this repo is `node scripts/verify.mjs <go package patterns>`: at each merge it tests only what the
  merge changed (the engine's `ARC_VERIFY_CHANGED`), and in the final stage everything the patterns name plus the
  frontend typecheck and vitest. A merge never typechecks (one tsc is 80 to 120 s and holds the next merge), so a plan
  whose tasks touch the frontend also puts `task check:ts` in its Check. A test that reads the source tree instead of
  importing it goes on `SOURCE_SCANS` in `scripts/verify.mjs`, or a merge never runs it and it fails first in the
  final stage. A failed test is run again on the run's base (`pkg/orchestrate/verifybase.go`).
- **Final** runs once on the merged result with `ARC_FINAL_OUT` set: exit 0 passes, exit 3 means it could not verify
  (its last output line says why), anything else fails; for this repo it is
  `node scripts/cdp/final-verify.mjs [scenario...]`. On a Mac the same Final runs the scenarios in headless Chrome
  (`final-verify.mjs` starts `task dev:browser`, `scripts/cdp/browser-app.mjs`, a browser build of the cockpit with
  Tauri's modules swapped for the stand-ins in `frontend/tauri/browsershim/`). A scenario marked `host: true` drives
  the Tauri host itself and is skipped there, which ends that Final unverified; WebKit-only behaviour stays a hand
  check. Don't add a `uname -s` guard to a Final.
  On Windows the Final app's window opens off screen and out of the taskbar (`ARC_WINDOW_OFFSCREEN`,
  `src-tauri/src/offscreen.rs`), at the config's 1440x900, so it never covers the person's work; CDP shoots it there.
  `ARC_FINAL_SHOW_WINDOW=1` puts it on a screen to watch a run. Windows a scenario opens itself (Sidecar, a file
  window) still open on a screen.
  A covered or minimized window can stop the page drawing, so every screenshot waits out its 30 s limit
  (`CDP_SHOT_TIMEOUT_MS`): `verify.mjs` measures the frame rate before the first scenario and after a shot times out,
  and under 10 frames a second it stops with that reason, unverified (`scripts/cdp/drawrate.mjs`). It saves its
  manifest into `ARC_FINAL_OUT` before and after each scenario, so a Final stopped at its 30 minutes still says which
  scenarios passed, failed, ran last or were never reached.
  CDP can answer before the app's page is listed: `verify.mjs` waits for it up to `LOAD_WAIT_MS` (`attach`'s `waitMs`),
  and a page never listed ends unverified. A Final first clears the tree's `cdp-shots/`, so a run that never started
  reports none of an earlier run's steps; shots a hand run left there go with it.
- **Scenarios:** name a scenario (`scripts/cdp/scenarios.mjs`) for each UI the plan changes, and have each task that
  builds a view, visual state or interaction name the step that shows it, adding the step if none does (opening the
  surface it sits on does not count; with a Prototype, every board in its folder needs one). Final starts its own dev
  app, runs only the named scenarios (a name no scenario has fails it before the app starts) and stops the app, and the
  final verifier judges only their screenshots, so a UI no scenario opens goes unverified.
- **At most 8 scenarios in a Final:** name only those for the views the plan changes, not every scenario near them.
  They run one after another, so each adds its whole time. A plan that changes more views than 8 scenarios cover still
  names them all, and says why in its text. Of the 145 Finals saved from 2026-11-16 to 2026-12-16, the median named 3
  and took 3.6 minutes; the three that named 16 or more took about 25 minutes each. Those few are also why Final does
  not run scenarios in parallel groups: at best it would save about 50 minutes a month, for a second app's RAM and
  scenarios that share the home folder.
- **Tasks** are `### Task N: <title>` (or `##`) headings numbered 1, 2, 3…, with, as a task's first line, an optional
  `**Depends on:**` — `none`, or `Task 1, Task 3`; left out, the task runs after the previous one, so a plan with no
  Depends lines is serial. The engine runs tasks with nothing between them at the same time, so split a plan by what
  can proceed independently: the Depends lines set its width.
- At submit an engine plan reviewer checks the plan against the spec before any worker starts; a failed review goes
  back to the lead to revise and resubmit.
- Engine runs land on `wave/<runId>` (`--landing checkout` opts out) and the engine merges the branch back into the
  base with `--no-ff` when the run completes, holding it with a reason when it cannot; `docs/guide/orchestrator.md` has
  the details.
