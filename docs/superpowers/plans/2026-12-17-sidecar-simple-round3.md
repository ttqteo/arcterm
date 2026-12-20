# Round 3: a Sidecar page that reloads blank sinks the rest of the Final

**Effort:** effort:3aa2811d-7c3b-4014-89cf-e431a43bd3dc
**Spec:** `docs/superpowers/specs/2026-12-17-sidecar-simple-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sidecar-full sidecar-small`

Round 2's fixes hold: the taskbar id, the window calls and `F-overflow` pass, and every state step up to `F-overflow`
passes. The 19 failures that remain have one cause, read from the Final's `shots.json`, its shots and its `waveapp.log`.

- `F-resources` reloads the Sidecar page (`reloadPage`, `scenarios-sidecar.mjs:880`) and the new page never drew:
  `the page did not render its nav within 30s of a reload` (attach.mjs `reload`, which waits for `SIDECAR_READY`).
  The shots from `F-resources-ask` to `F-light` are the bare `#111111` body, and `F-light` counts 9 elements: the
  page's module never ran or threw before `createRoot(...).render` (`frontend/tauri/sidecar.tsx:375`). Earlier reloads in
  the same run (step 4, `F-keys`) drew, and a later one (`S-keys`) drew again, so it is a page boot that failed once,
  not a state the code reaches. The reload started at 11:17:53, as wavesrv's storage scan ran over the D: hard disk the
  worktree's `node_modules` junction points to (`storage scan took 11.366s`, 11:18:03). The harness records no page
  errors, so the cause is not known.
- So `F-resources`, `F-resources-ask`, `F-sizes`, `F-light` and `F-light (Sidecar's own RAM)` failed on a blank page.
- Teardown closes Sidecar with its title bar's close button (`:2245`), which a blank page does not have, so the window
  stayed open: `waveapp.log` has no second `[sidecar] app id` line. `sidecar-small` opened onto the same blank page, and
  `openSidecar` passes step 1 without checking the page drew (`side.ready()`'s result is dropped, `:905`). S was never
  pressed (step 3: no title bar), so every small-form step after it ran on the full 1872x1200 window, and the pin and S
  steps (14, 15) pressed buttons in the wrong form. The page drew again only at `S-keys`' reload.

One task makes the scenario survive a page that boots blank, say why when it happens, and keep one scenario's blank
window out of the next. Change only `scripts/cdp/scenarios-sidecar.mjs`: no app code, no `attach.mjs` (other
scenarios use its `reload`), no step's own assertion beyond what is listed, no CHANGELOG line. `scripts/*.mjs` are
hand-formatted: never run prettier on them. `ARC_RUN_AGENT` is set: run no CDP; the Final is the live pass.

### Task 1: the Sidecar page reloads with one retry and a record of why, opens drawn, and closes when blank
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-sidecar.mjs`

- A helper `reloadSidecar(side)` replaces `side.reload()` for the Sidecar page: in `reloadPage` (`:880-885`) and in
  `sidecar-full`'s waiting-state reload (`:2324`). It returns `{ attempts, troubles }`:
  - First attempt as `attach.mjs` does it (`window.__cdpReloading = true; location.reload()`), then
    `waitFor(side.ev, "!window.__cdpReloading && " + SIDECAR_READY, 15_000)`.
  - Not drawn: read the page once into `troubles`: `document.readyState`, the number of elements, whether `#sidecar`
    has a child, and the last 15 `performance.getEntriesByType("resource")` entries as `{ path, status:
    responseStatus, ms: Math.round(duration) }` (the path without the origin), each read guarded so it never throws.
    Then reload once more with `side.cdp("Page.reload", { ignoreCache: true })` after setting the same
    `__cdpReloading` marker, and wait up to 30 s for the same check.
  - Still not drawn: throw an error whose message carries `troubles` as JSON.
  - `reloadPage` keeps putting the full form's device override back after it, and returns the helper's record.
- The steps that reload put the record in their detail as `reload` when `attempts > 1`: step 4 (the waiting state),
  `keysStep` and `resourcesStep`. Their assertions do not change.
- `openSidecar` (`:890-912`): use `side.ready()`'s result. When the page is not drawn, `reloadSidecar` once. Step 1
  asserts the page is drawn (`SIDECAR_READY`) beside what it asserts now, with `drawn` and the `reload` record (when
  there was one) in its detail. A window an earlier scenario left blank then starts drawn.
- Teardown (`:2231-2248`): when `[data-sidecar-btn="close"]` is not on the page, close the window with
  `windowCall(side, "close")`: the same `plugin:window|close` the button calls (`sidecartitlebar.tsx:272`), granted by
  `core:window:allow-close` in `src-tauri/capabilities/sidecar.json`. Keep the button as the first choice.
- Comments: say above `reloadSidecar` that a Final saw the page boot blank once after a reload (round 2, cause unknown)
  and that the retry and the troubles are there so a Final both goes on and says why.

Acceptance:
- `node --check scripts/cdp/scenarios-sidecar.mjs` passes, and so does the round's Check (`task check:ts`).
- `git diff` touches only `scripts/cdp/scenarios-sidecar.mjs`: the new helper, `reloadPage`, the step 4 reload,
  `openSidecar`, the teardown's close, and the `reload` key in the details of step 4, `keysStep` and `resourcesStep`.
- Final: every step of `sidecar-full` and `sidecar-small` passes, 47 of 47. A step that needed a second reload says
  so in its detail with the page's `troubles`; `waveapp.log` has a second `[sidecar] app id` line, from
  `sidecar-small`'s own open.
