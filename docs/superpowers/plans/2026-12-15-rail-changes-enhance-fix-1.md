# Rail Changes, fix round 1: three scenarios that fell behind the base

The final stage failed four steps, none in code this run built: each scenario expects a layout the base has since
changed on purpose. Workers run no CDP; the Final reruns these scenarios. Never edit app code for them: the app is
right, the expectations are stale.

- `surface-smoke` (two steps): the Study surface (bb81b231b, 2026-12-09) sits fifth on the rail and takes Ctrl+8
  (`frontend/app/view/agents/surfaceorder.ts`: RAIL_ORDER, SURFACE_ORDER; `bindings.ts` chords
  `SURFACE_ORDER.slice(0, 9)`, so Ctrl+9 is unbound).
- `ended-row-changes` step 0: its own copy of the lead-row finder wants the row's mark to be a bare svg, but a pickable
  row wraps it (PickSlot, 2555d093c, 2026-12-13). `scenarios.mjs`' `focusFixtureLead` already handles the wrapper.
- `rail-changes-commits` step 6: since the hunks port (ec6ed3a2b, 2026-11-20), `[data-rail-files-header]` is drawn
  only for an empty list (`agentdetailsrail.tsx`, "the hunks' own bar counts the files"); a listed range's files sit
  under the hunks bar `[data-rail-changes-bar]`.

### Task 1: Bring surface-smoke, ended-row-changes and rail-changes-commits up to the base
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-ended-row-changes.mjs`

Scenario files only, hand-formatted 4-space (never prettier). Change nothing else in these scenarios.

1. `surface-smoke` (`scenarios.mjs`, `surfaceSmoke`):
   - The nav-labels step reads the first eight labels as `Cockpit, Jarvis, Agent, Usage, Study, Library, Code, Diff`
     (still no Radar), its step text saying so.
   - The chord step: Ctrl+6 lands on Diff, Ctrl+7 on Library, Ctrl+8 on Study, and Ctrl+9 leaves the surface on Study
     (send a Digit9 press the way the others are sent). Step text and detail name all four.
   - The digit-hint step also wants `Study` at `8`, its text naming it.
   - Update the comment above them ("Mod+1..7 … seven surfaces") to the eight chorded surfaces.
2. `ended-row-changes`: add `focusFixtureLead` to `JARVIS_KIT` in `scenarios.mjs` and have
   `scenarios-ended-row-changes.mjs` call `kits.jarvis.focusFixtureLead(h, ctx, LEAD)` where it called its own
   `focusLead`. Delete the local `focusLead` (one finder, so the next row change cannot leave a stale copy). Keep every
   constant the file still uses elsewhere (teardown restores the storage keys), and add the kit member to the file's
   header comment. The three `scenarios-kael*.mjs` copies of the same finder are not in this run's Final: leave them.
3. `rail-changes-commits` step 6 (`scenarios.mjs`, "--- 6. States"): replace the `[data-rail-files-header]` read with
   one of `[data-rail-changes-bar]` (W's Branch lists files, so the hunks bar holds them while the commits read has
   failed). Rename the detail key to match, and the step text to "… a failed one names it, keeps the files' bar and
   recovers on Retry".

Acceptance: `node --check scripts/cdp/scenarios.mjs` and `node --check scripts/cdp/scenarios-ended-row-changes.mjs`
pass. In the Final: `surface-smoke`'s nav-labels, chord and digit-hint steps pass with Study, `ended-row-changes` steps
0–5 pass (5 being the run's own absence step, never run yet), and `rail-changes-commits` step 6 passes with the
files' bar.
