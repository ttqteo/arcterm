# Round 2: the eight Final steps of A simpler Sidecar

**Effort:** effort:3aa2811d-7c3b-4014-89cf-e431a43bd3dc
**Spec:** `docs/superpowers/specs/2026-12-17-sidecar-simple-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sidecar-full sidecar-small`

Round 1's Final passed 39 of 47 steps. The 8 failures have four causes, read from the Final's `shots.json`, its shots and
its `waveapp.log`. One task fixes all four: they share `scripts/cdp/scenarios-sidecar.mjs`. Change only what is listed
here: no other step's assertion, no CHANGELOG line (nothing the person sees changes). `scripts/*.mjs` are hand-formatted:
never run prettier on them. `ARC_RUN_AGENT` is set: run no CDP; the Final is the live pass.

### Task 1: the small form's age in its own element, the taskbar id, the maximized window, and the strain reset
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-sidecar.mjs`, `frontend/app/cockpit/sidecardashboard.tsx`

Cause 1, steps `S-ask`, `S-keys`, `S-run`, `S-failed`, `S-overflow`: the small form's line under an agent's name is
one span, `data-sidecar-agent-state`, holding `${row.state} · ${row.age}` (`sidecardashboard.tsx:590` and `:620-627`).
The scenario compares that text with the bare state (`"asks you"`, `"answered"`, `"working"`, `"failed"`), so every
small-form check of a line's state fails (`asks you · 20m`, `answered · 20m`, `working · 1h 29m`, `failed · 30m`).
The look is right (plan: "the small form puts state and age under the name"); the age needs an element of its own.

- In `AgentLine` (`sidecardashboard.tsx:577-657`), small form: keep one line under the name with the classes it has
  now (`truncate text-[12px] leading-4 tabular-nums` and the tone's colour). Inside it, the state in its own span
  carrying `data-sidecar-agent-state`, then, when `row.age !== ""`, the text ` · ` and the age in a span carrying
  `data-sidecar-agent-age`. Drop `stateText`. It must draw exactly as before: same text, same colour, same truncation.
- Full form: add `data-sidecar-agent-age` to the age span (`:650`). Nothing else changes there.
- `DASH_READ` in `scenarios-sidecar.mjs:621-653`: `age` is the text of `[data-sidecar-agent-age]` inside the line
  in both forms (null when there is none), and `state` is the state element's text alone, as now. In the small form
  `stateRect` is the rect of the line under the name (the state span's parent), so `S-critical`'s "third line"
  check (`:1719-1721`) still measures the line box. Rewrite the comment at `:634`.
- `runStep` (`:1570`): one check for both forms, `lead.state === "run · 7 of 9" && /^1h \d+m$/.test(lead.age ?? "")`.
  The other state checks (`:1065`, `:1099`, `:1531`, `:1581`, `:1612`, `:1618`, `:1681`, `:1684`, `:1794`) stay as
  they are: they now hold in both forms.

Cause 2, `sidecar-full` step 2 (the taskbar id): `APP_ID` is the constant `"dev.arc.app-dev.sidecar"`
(`scenarios-sidecar.mjs:70-71`), but on Windows `src-tauri/tauri.windows.conf.json` sets the identifier to
`dev.arcterm.app`. The host logged `[sidecar] app id dev.arcterm.app-dev.sidecar`, which is right
(`sidecar_app_id`, `src-tauri/src/sidecar.rs:766-771`). This failed on the base too.

- Derive `APP_ID` from the Tauri config the dev app runs with: `identifier` of `src-tauri/tauri.conf.json`, replaced by
  the platform file's `identifier` when that file has one (`tauri.windows.conf.json` on win32,
  `tauri.macos.conf.json` on darwin), then `-dev.sidecar` on the end. Read the files with `readFileSync` relative to
  `import.meta.url`, as `FIXTURE` is. Rewrite the comment above it to say so.

Cause 3, `sidecar-full` step 3 (the window calls): with two screens Sidecar opens maximized on the other one (the
Final's log: `[sidecar] first open on screen 1 of 2: 1280x800 at 296,200, maximized`). `set_size` on the maximized
window changed what the host reports (`inner_size` 200x207) but not the page: `innerWidth`/`innerHeight` stayed
1872x1200, so `resized` was false. The step was written on one screen, where the window is not maximized.

- In `windowCallsStep` (`:950-986`), after leaving full screen: read `is_maximized` (`windowCall(side,
  "is_maximized")`, granted in `src-tauri/capabilities/sidecar.json`). When it is true, call
  `windowCall(side, "toggle_maximize")` (granted too) and wait (`until`, up to 5 s) until `is_maximized` is false and
  two reads of `innerSize` 300 ms apart agree. Only then read `first`.
- Replace the two fixed `sleep(900)` waits with polls (up to 5 s each, every 250 ms): after `set_size(200, 200)` until
  the page's size differs from `first` (or the window was already at the minimum), after putting `first` back until it
  is within 2 px of it. Keep `resized`, `restored` and the full-screen check as the assertion.
- When the window was maximized, maximize it again at the end (`toggle_maximize`, then wait until `is_maximized` is
  true) so the steps after it see the window as it opened. Add `wasMaximized` and `maximizedAgain` to the detail and
  keep `hostClampedToMinimum` recorded, not asserted. Rewrite the comment above the function to name the maximized
  case.

Cause 4, `sidecar-full` step 26 (`F-overflow`): the step ran with the red band of `F-critical` still up (its shot: the
error frame and `RAM critical (14 GB free)`), so `settleState` never saw `calm`. `applyState` (`:800-817`) resets the
strain track (`resetStrain`, `window.__sidecarFeed([])`) before it replaces `F-critical`'s red machine seam. The
bridge's 5 s machine poll (`readMachine`, `sidecarbridge.tsx:501-506`) can run between those two evaluations and take
the red seam into the empty track, and the red level then holds for `CLEAR_MS` (30 s) per level
(`sidecarstrainmodel.ts:114-122`).

- In `applyState`, set the machine and heavy seams of the state and reset the track in one `h.ev`, the seams first,
  then `window.__sidecarFeed([])`, so a poll on either side of it reads the new seam. Keep `refresh` after it as now.
  Leave the strain steps' own `setSeams` calls (`:1223-1374`) as they are. Rewrite the comment at `:809` (and the one
  above `resetStrain`, `:771`, if `resetStrain` keeps another caller; remove it if it has none).

Acceptance:
- `node --check scripts/cdp/scenarios-sidecar.mjs` passes, and so does the round's Check (`task check:ts`).
- `npx prettier --check frontend/app/cockpit/sidecardashboard.tsx` and `npx eslint frontend/app/cockpit/sidecardashboard.tsx`
  pass.
- `git diff` touches only `AgentLine` in `sidecardashboard.tsx`, and in `scenarios-sidecar.mjs` only `APP_ID`,
  `DASH_READ`'s agent read, `windowCallsStep`, `applyState` (with `resetStrain`) and `runStep`'s `stateOk`, with their
  comments.
- Final: every step of `sidecar-full` and `sidecar-small` passes, 47 of 47. Step 2's `idLines` holds
  `[sidecar] app id dev.arcterm.app-dev.sidecar` on Windows; step 3's detail holds `wasMaximized` (true when the run's
  machine has two screens) and a `small` size under `first`; `F-overflow` shows no band and no frame; `S-run`'s lead
  reads `run · 7 of 9` with the age `1h 3Xm` apart; `S-critical` still passes.
