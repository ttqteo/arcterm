# A compact cockpit, second pass: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-16-compact-cockpit-2-design.md` (its "Builder decisions" section holds)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs app-bar-narrow capacity-warn surface-smoke peek-ctrl-click brief-layout diff-commit-tab jarvis-pet pet-stay jarvis-hide jarvis-modes float-ledge-tabs terminal-theme christmas-theme canvas-swap brainstorm-hints worker-capacity consumers-popover consumers-close-picked agent-sleep machine-servers jobqueue-chip jobqueue-measured jobqueue-usual tools-app whats-new chat-redesign bug-report-box remote-switch cockpit-office cockpit-office-controls overlays-frost-agents overlays-frost-jarvis`

Goal: the next Final passes, inside its 30 minutes. It is the last one the engine runs for this plan
(`MaxFinalRounds` is 3), so a step that fails then holds the land. Round 2's Final passed 242 of 247 steps. Five steps
failed, each in a scenario that had also failed the round before, so `verify.mjs` stopped early and 15 scenarios did not
run. Twelve of those 15 passed in round 1. `whats-new`, `cockpit-office` and `cockpit-office-controls` have never run on
this branch. The recorded details are in
`~/AppData/Local/dev.arc.app/data/final-shots/ee811f6a-09f1-4245-9fbd-ed8924ebf9ad/2/shots.json` (state
"fail"), with `cdp-shots/` and `waveapp.log` beside it; round 1's are in `../1/`.

The three tasks own different files and start at once. Every task follows these rules:

- Check the named cause in the code before changing anything. A worker that finds a different cause fixes that one and
  says so in its report. If the cause is in an app file the Files line does not name, fix it there and list it under
  Differs from plan.
- A step keeps the intent its text states. Where the text no longer matches the product, reword it along with the check.
  Never drop a check, or widen one past what its named cause needs, to make it pass.
- The Final's page runs at `devicePixelRatio` 1.1 (the app's zoom), so a CSS length read from `getBoundingClientRect()`
  comes back off by up to half a device pixel. A step that compares a read length with `===` needs rounding or a
  half-pixel tolerance.
- The Final's app sees this machine's real dev servers, so the warning chip can read "N servers no owner" at rest.
- No worker runs CDP (`ARC_RUN_AGENT`). Run `node --check` on every changed `.mjs` file, read each changed page
  expression against the DOM the code draws, and run the vitest files of what you changed, plus `task check:ts` if you
  changed the app. Never run prettier on `scripts/`.

### Task 1: The peek's title, four stale steps and the Final's time
**Depends on:** none
**Model:** opus
**Files:** `frontend/app/view/jarvis/petpeek.tsx`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/final-verify.mjs`, `scripts/cdp/final-verify.test.mjs`, `CHANGELOG.md`

1. `pet-stay` 5: the quiet peek's title is clipped ("Nothing waiting on you" needs 147 px and has 134). The card's cap
   is `max-w-[332px]`: 300 px, plus the stay pin's 28 px and its 4 px gap. The Hide button (`PetHideButton`, drawn
   between the pin and Full view) joined the header later and takes another 28 + 4 px. Raise the cap to 364 px and fix
   the two comments that explain 332 (near 998 and 1270). The step's `order` also predates the Hide button: the header
   now reads `H2, DIV:pin, DIV, BUTTON:full, BUTTON:close`. Name the Hide button in the step's order and text. Add a
   Fixed line to `CHANGELOG.md`'s Unreleased section.
2. `canvas-swap` 0: the launched terminal never showed, because the sidebar held `tools-app`'s stand-in roster ("tt
   agent", see `cdp-shots/canvas-swap.png`). Round 1's Final was killed at 30 minutes inside `tools-app`, so its
   `public/cockpit-fixtures/active.json` stayed in this tree, and the app draws that file in place of the live roster.
   Scenarios that save and restore an existing fixture kept it alive. Round 2's `tools-app` teardown has since removed
   it. Make `final-verify.mjs` delete a leftover `active.json` before it starts the app, only when the engine runs it
   (`ARC_FINAL_OUT` was set, so `made` is false): by hand, the file may be one a developer put there. Log a line when it
   deletes one. Put the rule in a small exported function and test it in `final-verify.test.mjs`.
3. `jobqueue-chip` 9a: the row read `verify jobqueue 90792: do nothing, make no file changes · Verify · Task 1`. The step
   wants `Run <id> · Verify · Task 1`. The app is right: since `f7255f03a` a run's job is named by the run's title, and
   `Run <id>` only stands in until the run has loaded (`sourceLabel` in `jobqueue.ts`). Round 1 passed by reading the
   row before it loaded. Wait for the row to show the run's title (`ctx.goal`), check that, and reword the step.
4. `tools-app` 3d: the line's height read 1.9886, not 2 (the 1.1 ratio above). Compare within half a pixel. `top` and
   `width` compare two boxes of the same page and may stay, unless they can differ by rounding too.
5. `whats-new` has never run on this branch. Step 6 cannot pass: it needs a Try it note that goes to a surface
   (`go:<surface>` or `settings`) in the releases shown, and the newest five dated releases (1.18.36 to 1.18.32) carry one
   Try it, `palette`. Make the step independent of what the changelog holds that week: take a Try it that is on screen
   and check what its own id does (`palette`: the notes close and the palette opens; `go:<surface>` and `settings`: as
   now). If neither view shows a Try it the step can check, it is a skip with that reason, not a fail. Then read the
   rest of the scenario, steps 1 to 5b, against `whatsnewsheet.tsx`, `whatsnew.ts` and today's `CHANGELOG.md`, and fix
   what cannot hold.
6. `jarvis-modes` passed in round 1 with Sprout standing still; round 1's fix made him walk again (`onscreen.ts`). Read
   its Float steps against a creature that walks the ledge, and fix a step that assumed he stays put.
7. The time. Round 2 took 2 min 42 s to boot and 19 min 42 s for 17 scenarios, with two other runs building on the
   machine. The 15 others need about 8 to 9 minutes more, which is past 30. Save at least three minutes, with every
   check kept:
   - `XMAS_HOLD_MS` (two 10 s holds) and `jhMetrics` (two 5 s holds) only measure numbers for the log; no step judges
     them. Hold 3 s and 2 s, and keep the divisors right (`jhMetrics` divides by a literal 5).
   - `jarvis-pet` took about 210 s. Gaps between its shots: 26 s before step 8's right half, 25 s between step 17's two
     facings, 21 s between step 16's, 21 s before step 10, 16 s before step 3. Where a step waits for Sprout to walk
     somewhere or turn round, place him next to it with `force({ at })` (as `petStandClear` does) so he walks a short way.
   - `consumers-popover` has a 31 s gap between steps 10 and 14 and a 69 s gap between steps 15 and 20; round 1's were 6 s
     and 8 s. Find the waits that run out. `openByPalette` does not record `paletteRun`'s `closed`: if the palette's
     scrim is still there after 3 s, every palette open costs that wait. Record `closed` in the details of the steps that
     open by the palette.

Acceptance: `npx vitest run scripts/cdp/final-verify.test.mjs` and `frontend/app/cockpit/whatsnew.test.ts` pass;
`node --check` on both `.mjs` files; `task check:ts`. The report lists the seconds saved per item, by arithmetic from
the waits removed.

### Task 2: Chat's frame timing under a loaded machine
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-redesign.mjs`

`chat-redesign` 16 judges Chat's cost from one 6 s sample, and other work on the machine decides it. Across six recorded
Finals it passed three times at a p95 of 13.5 ms and failed three times (26.7, 36.9 and 322.9 ms). This branch passed at
13.5 ms in round 1 and failed at 26.7 ms in round 2 with no change to Chat's rendering between them, while two other runs
were building.

Take up to three samples and stop at the first that meets the bar; the step fails when all three miss it. A cost in
Chat's own code shows in every sample, and a busy machine rarely does. The bar stays `FRAME_P95_MAX_MS` (20 ms). Each
sample must meet every part of the check: more than 30 frames, the last block shown, the view at the end.
- The last-block check looks for "Block 30 of 30." in the pane, which an earlier sample leaves there. Give each sample's
  blocks their own words, so a later sample cannot pass on an earlier one's text.
- Wait about 3 s between samples, so one burst of load does not cover them all.
- Record every sample in the step's detail, and say "in the best of up to 3 samples" in its text.
- Check that the steps after it (17 on) do not depend on how many blocks the transcript holds.

Acceptance: `node --check scripts/cdp/scenarios-chat-redesign.mjs`. The report says what each later step reads from the
transcript.

### Task 3: The Office scenarios, read before their first run
**Depends on:** none
**Model:** opus
**Files:** `scripts/cdp/cockpitofficescenarios.mjs`

`cockpit-office` and `cockpit-office-controls` have not run on this branch, and no recorded Final of the last weeks holds
them. Read both, step by step, against the code as it is now, and fix each step that cannot pass. Where the app itself is
wrong, fix the app. Look first at:
1. What this run changed under them. The footer is gone, so the Office has about 28 px more height: check the steps that
   depend on the view's size (`cockpit-office` 1d, 1e, 6b, 6c, 14b; `cockpit-office-controls` 0 and 7). `OfficeBar`
   (`officebar.tsx`) replaced the hints bar: check steps 0, 8, 10 and 10b of the controls scenario against what it draws,
   its `kbd` count included.
2. `cockpit-office` 16 opens Consumers by the palette's Usage & RAM row, which ranks by tokens; the removed RAM chip
   ranked by RAM. Check that the Office's cost (Office JS, People, Images, DOM nodes) and its button draw in that view,
   on Windows too, where the panel has a compact header. The palette's scrim is still over the page for a moment after the
   row runs: `openPaletteRow` in this file does not wait for `[data-modal-scrim]` to go, as `paletteRun` in
   `scenarios.mjs` now does. Make it wait.
3. What changed on main since these steps were last edited (`git log` from 2026-11-15 on for the files each step reads):
   `closeAsks` (an idle agent closes with no dialog), Chat as a Claude cell's default view (a letter typed there is text),
   and the draw loops that stop off screen (`f2f092471`, with this run's fix in `onscreen.ts`).
4. Exact-pixel comparisons under the 1.1 ratio, and checks that depend on the hour of day (work hours are 09:00 to 18:00;
   the Final can run at night).

Fix only what you can show would fail, or would pass for the wrong reason, and leave the rest alone.

Acceptance: `node --check scripts/cdp/cockpitofficescenarios.mjs`, and the vitest files of any app file changed. The
report has one line per step of both scenarios: holds, or what was wrong and what changed.
