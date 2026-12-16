# A compact cockpit, second pass: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-16-compact-cockpit-2-design.md` (its "Builder decisions" section holds)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs app-bar-narrow capacity-warn surface-smoke peek-ctrl-click brief-layout diff-commit-tab jarvis-pet pet-stay jarvis-hide jarvis-modes float-ledge-tabs terminal-theme christmas-theme canvas-swap brainstorm-hints worker-capacity consumers-popover consumers-close-picked agent-sleep machine-servers jobqueue-chip jobqueue-measured jobqueue-usual tools-app whats-new chat-redesign bug-report-box remote-switch cockpit-office cockpit-office-controls overlays-frost-agents overlays-frost-jarvis`

Goal: the Final on the merged result passes, inside its 30 minutes. Round 1's Final timed out at 30 minutes: it finished 28
of 32 scenarios, 16 failed, and `tools-app` was still running when it was stopped (`whats-new`, `cockpit-office` and
`cockpit-office-controls` never ran). `jarvis-pet` alone took 792 s, most of it in waits for states that never came, so
fixing its steps is also what brings the Final under its limit. Each failing step's recorded detail is in
`~/AppData/Local/dev.arc.app/data/final-shots/ee811f6a-09f1-4245-9fbd-ed8924ebf9ad/1/shots.json` (state
"fail"), with the screenshots in `cdp-shots/` beside it; each task quotes what matters.

Several failures are older than this run: the scenarios were never brought up to a later commit on main (each is named
below). Those keep the app as main has it, and the step is changed to read it. Tasks 1 and 3 start at once. Task 2
follows Task 1: both change `scripts/cdp/scenarios.mjs`, in different scenarios. Every task follows these rules:

- Check the named cause in the code (and `git log -S` / `git show` for the commit named) before changing anything. A
  worker that finds a different cause fixes that one and says so in its report. If the cause is in an app file the task's
  Files line does not name, fix it there and list it under Differs from plan.
- A step keeps the intent its text states. Where the text no longer matches the product, reword the text along with the
  check.
- No step waits out a long timeout once an earlier wait in it has already failed: a failing step fails fast. The Final
  has 30 minutes for 32 scenarios.
- No worker runs CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs` file,
  read each changed page expression against the DOM the code draws, and run the focused vitest files of any app file
  changed, plus `task check:ts`. Never run prettier on `scripts/`.

### Task 1: The scenario steps outside the pet
**Depends on:** none
**Model:** opus
**Files:** `scripts/cdp/scenarios.mjs`, `docs/guide/cockpit.md`, `docs/guide/usage.md`, `docs/hand-checks.md`, `frontend/app/cockpit/float-ledge.tsx`

In `scenarios.mjs` this task changes `paletteRun`, `app-bar-narrow`, `consumers-popover`, `consumers-close-picked`,
`agent-sleep`, `capacity-warn`, `jobqueue-chip`, `machine-servers`, `canvas-swap`, `float-ledge-tabs` and `jarvis-hide`.
It leaves the pet's helpers, `jarvis-pet` and `pet-stay` to Task 2.

#### A. Opening from the palette, and where it hangs

1. `paletteRun` (near 31559) returns once it has clicked the row. The palette is a `ModalShell`
   (`frontend/app/modals/modalshell.tsx`): its scrim (`fixed inset-0 z-[70]`) leaves through `AnimatePresence` and still
   covers the page while it fades. A click or hover sent at once lands on the leaving scrim. Make `paletteRun` wait until
   the palette's dialog and scrim are gone from the DOM before it returns. That explains:
   - `consumers-popover` 13: after `openByPalette`, a click at (40, 432) did not close the panel (`reopened2: true`);
   - `consumers-close-picked` 2: a hover on `fx-cp-idle` showed neither tick (`idle: false`). Also wait for the tick with
     `polishWaitFor`, not one read right after the move.
2. `app-bar-narrow` "the palette's Usage & RAM opens the Consumers panel at the right end of the app bar": the panel
   opened at `{ top: 38, right: 249 }`. The app is right. `command-palette.tsx:589` opens it from
   `appBarOpener("[data-app-usage]")`, which is the 5h meter whenever the meter is on screen, and the meter now always
   shows. The bar's right end is only the fallback when no meter shows. Change the step to expect the panel hanging under
   the 5h meter: its top at the bar's bottom, and its right edge within 8 px of `[data-app-usage]`'s right edge. Reword
   the step. Correct the same claim in `docs/guide/cockpit.md:324`, `docs/guide/usage.md:158` and
   `docs/hand-checks.md:55`: from the palette, Consumers hangs under the 5h meter, or under the bar's right end when no
   meter shows. Jobs keeps the right end.
3. Since main's `c6b3aa81f` and `011e0f885` (2026-12-15/16), closing an agent asks first only for a terminal or a
   working agent (`closeAsks`, `frontend/app/view/agents/sessiondelete.ts:70`). Anything else closes at once with a
   `Closed "<name>"` toast. Two steps still expect a dialog:
   - `agent-sleep` 1c: the sleeping row's × closed with no "Close agent" dialog (`closeAsked: false`);
   - `consumers-popover` 18: Stop on the idle throwaway agent closed its tab with no confirm (`liveConfirm: false`,
     `liveGone: true`).

   Bring both to the rule, keeping what each step is for. For agent-sleep, the × shows on hover, and its click closes
   the sleeping agent. Check that later steps that need that agent still have it, or move the close last. For
   consumers-popover, Stop on a live agent ends it and its tab leaves the workspace. Either expect no dialog for the idle
   one, or give the throwaway agent the `working` state so the confirm path is still exercised. Say which you chose.

#### B. Stale stubs in the capacity, jobs and servers scenarios

1. `capacity-warn` 2 and 4: the New run and the Brief launcher's Workers steppers read `auto` with no warning
   (`{"value":"auto","amber":false,"warn":false}`). Step 1 showed the mock reached the app. Since main's `f6a506cbc`
   (2026-11-05, "New run takes the profile's auto worker width") the width starts unset, so the scenario's comment
   ("the launcher's width defaults to DEFAULT_PARALLELISM ... need no stepping") is stale. Step the width to a number
   with the stepper's `+` before reading, then check the warning as before. Fix the comment.
2. `jobqueue-chip` 8: a job injected with `queuedts: Date.now() - 6 * 60_000` raised `Jobs waiting 5m`, not `6m`. Find
   the clock the warning chip's minutes come from. `compactalert.ts` takes `now` from the chip, and that `now` lags
   `Date.now()`. Inject a wait whose whole minutes cannot read differently under that lag, for example 6 minutes 20
   seconds, or wait for the expected text. Do the same in `app-bar-narrow`'s `Jobs waiting 6m` step if it uses the same
   injection; it passed this time, but by the same clock.
3. `machine-servers` 1: the warning chip read `3 servers no owner` (`tip`: "Servers 3 servers no owner"). Base
   `7a73ced50`'s step expected the footer chip `3 · 1 no owner` from the same fixture: three servers, one (astro)
   with no owner, uvicorn owned by the fixture agent, vite by the terminal. The popover's badges step (4) passed, so the
   popover resolves the owners. The chip and the popover build the same view (`useMachineServersView`). Find why the
   count read 3. One candidate: the step reads the chip at the first tooltip that matches `MS_NO_OWNER_LINE` (any count),
   before the services feed or the roster resolves the owners. In that case, wait for `Servers 1 server no owner`
   itself. If the chip's count really differs from the popover's, that is an app bug: fix it in the app (one source for
   both) and say so.

#### C. Float, the canvas key and Jarvis hidden

These three were not changed by this run's scenario tasks, or only in a footer read, so first find whether this run's
code changed what they read (`git diff 7a73ced50 HEAD -- frontend/`) or whether they fail on main too:
1. `canvas-swap` 7 and 8: after `c` back to the terminal (step 4 passed), the scenario blurs the terminal and focuses
   `[data-cockpit-surface-wrap]` (drawn twice in `agentsurface.tsx`, 1046 and 1067), then presses `c`, and the canvas
   did not come back (`pane=false`). Step 8 (the removed state) fails only because no canvas pane was there. Find why
   the second `c` is not handled: the focus target, or the binding's condition. Fix the cause.
2. `float-ledge-tabs` 2: at 640 px the narrowest tab was 68 px, under the step's 80 px (`tabs: 3`, `more: "+4"`,
   `tabsRight: 352.9`, `floorLeft: 352.9`, `usageLeft: 416.9`). This run touched Float's chips only in comments and the
   `JobQueueChip` className prop. Find what took the width: the usage button, the floor, or the tab fit rule. Fix the
   app if a tab can be drawn under its minimum, or else the step.
3. `jarvis-hide` threw "nav button "Agent" not found for surface "agent"" at step 6's `h.goto("agent")`, right after
   step 5's `[data-float-exit]` click. Every recorded step was lost with the throw. `cdp-shots/jarvis-hide-4-float.png`
   is a blank Float window with the waiting count alone. Find why Float was not left: the exit button absent or hidden,
   or the wait. Leave Float by the app's own route and wait until the nav is back. Make a throw record the steps run
   so far.

Acceptance: `node --check scripts/cdp/scenarios.mjs`. Each changed step's text says what it now checks; the three doc
lines match `appBarOpener`. The report gives the cause found for each item of B and C, and whether it is on main.

### Task 2: Sprout on the window's bottom edge
**Depends on:** Task 1 (both change scripts/cdp/scenarios.mjs)
**Model:** opus
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/overlays-frost/jarvis.mjs`, `frontend/app/view/jarvis/petwalk.ts`, `frontend/app/view/jarvis/petwalk.test.ts`, `frontend/app/view/jarvis/petview.tsx`, `frontend/app/view/jarvis/petledge.ts`, `frontend/app/view/jarvis/petledge.test.ts`

In `scenarios.mjs` this task changes only the pet helpers (near 8850-9000), `jarvis-pet` and `pet-stay`.

The footer is gone, so Sprout walks the window's bottom edge (spec section 8). What the Final measured on Agent
(`jarvis-pet` steps 1 and 4): the ledge is `{ top: 864 (= innerHeight), left: 78, right: 1447 }`. The terminal's
`.xterm` is `[362, 77, 1454, 859]`, which now reaches the window's bottom with no footer under it. The avoid spans are
`[[362, 1453.5], [1118.5, 1438.5]]`. So the only clear spot on Agent is left edges 78 to 314. The creature sat at x 1231
to 1261 in state `walk` throughout, and the failures follow from that:
- step 3: over 1 s it moved 3 px (1243 to 1240) and showed only `walk2`;
- step 4: no rest, its span on the xterm;
- step 5: forced `tired` and `idle` stayed `walk`, and `speaking` showed no speak mark;
- step 13: a drop on the xterm with a gate arriving held `walk` on the xterm;
- steps 16 to 18: every forced Spider-Man pose read `walk1`;
- step 20: no crawl frames recorded (`frames: 0`, `x: [null, null]`);
- step 6 shows a drop at x 333 rests at 309 as it should.

`pet-stay` step 0 (Cockpit, after its reload) never read `window.__jarvisPet` within 15 s (`contract: false`, so
`first.pet` was null at the end of the wait). It ran right after `jarvis-pet`. `overlays-frost-jarvis` steps 2c and 2d
(the peek's stay menu and hide menu) found no panel: `pinned: false`, "the panel was not found".

Find out why the walker crawls at about 3 px a second on one pose and never reaches the clear spot. The pace is
`FRAME_MS` 125 and `STEP_PX` a step. Reproduce it in `petwalk.test.ts` with the Final's geometry: the ledge, the avoid
spans above, and a start at 1243. A walker on a blocked spot must walk to `clearSpot` at its normal pace and rest there,
and a forced posture must take once it stands clear. Fix the app if the walker is wrong on this geometry. If it is
right, make the scenarios start each of those steps from a clear spot, as step 6 does with `petClearRelease`, or run
them where the ledge is clear (Cockpit, Cards). Compare with base `7a73ced50` (the footer's top was the ledge) to see
what the steps assumed.

For `pet-stay`, find why no `__jarvisPet` was drawn after the reload. Check whether `jarvis-pet`'s teardown leaves a
character, form, theme or hide setting that keeps the sprite away (it picks Minion, Spider-Man and the Spider theme).
`pet-stay`'s arrange must set what it needs itself. For `overlays-frost-jarvis` 2c and 2d, find why the peek's pin and
Hide menus were not found, and fix that cause.

Acceptance: the new `petwalk.test.ts` case passes (`npx vitest run frontend/app/view/jarvis/petwalk.test.ts
frontend/app/view/jarvis/petledge.test.ts`). The report names the cause of each failed step and what changed for it.
`jarvis-pet`'s steps no longer wait out their timeouts on a creature that cannot get clear.

### Task 3: The New agent hat, Chat and the bug box
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/launchermodal.tsx`, `scripts/cdp/scenarios-chat-redesign.mjs`, `frontend/app/cockpit/whatsnewsheet.tsx`, `frontend/app/cockpit/command-palette.tsx`, `scripts/cdp/scenarios-bug-report-box.mjs`, `frontend/app/cockpit/bugreportbox.tsx`

1. `christmas-theme` 8c: every Start mark in New agent read `hat: false`. The snow, backdrop and lights parts passed.
   Main's `75b0a130c` (2026-12-01, New agent drops the Start column) removed `<RailSantaHat iconSize={16} />` and its
   import with the old column. The Christmas decor spec (2026-11-05) puts the hat on New agent's marks, and the slim
   spec does not drop it. Put it back on each mark under `data-start-row` (both places, about 1464 and 1946), inside
   the mark's span made `relative`, as `navrail.tsx` does.
2. `chat-redesign` 9: prose computed `line-height 23.1px` and `letter-spacing normal`. The step wants 20.7 to 21.3 px
   and -0.14 px. Main's `9cf760ecb` (2026-12-16, "roomier Chat text, line 1.65 and no negative tracking") changed both
   on purpose. Bring the step to 1.65 (23.1 px at 14 px) and normal tracking, and reword it.
3. `chat-redesign` 4a: with `/` typed, the palette's About arcterm row opened What's new and the slash panel went. Escape
   shut What's new, but the panel did not come back (`back: false`). The footer's version button, which this run removed,
   opened the sheet without moving focus off the Chat box. Now the palette takes focus first. Closing a dialog must
   return focus to where the person was. Find where focus lands after the palette's row opens the sheet and the sheet
   closes, and fix the app so it returns to the element that was focused before the palette opened (the Chat box).
4. `bug-report-box` 7: after the region was framed and Enter brought the box back (`back: true`, `marked: true`), text
   set with `setText` and Ctrl+Enter did not save (`closed7: false`). In `cdp-shots/bug-report-box-7-region-marked.png`
   the send button is dim. Step 6 saved the same way without a region. Find why. Possibilities: the field's value is
   not in React state after the picker, focus is not in the box after the picker returns, or the box remounts. Fix the
   app if a person typing after framing a region could not send; otherwise fix the step.

Acceptance: `task check:ts`; `node --check` on both scenario files. The report gives the cause of 3 and 4.
