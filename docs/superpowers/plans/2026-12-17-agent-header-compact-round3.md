# Agent header, compact: round 3 fixes

**Spec:** `docs/superpowers/specs/2026-12-17-agent-header-compact-design.md` (its "Builder decisions" section holds the calls made while planning: every task follows it)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-header-redesign app-bar-narrow initiative-link pair-header rail-tabs-split agent-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\agent-header-compact\project

Goal: the 8 steps that failed in round 2's Final (176 of 184 passed). The run's output is
`C:/Users/me/AppData/Local/dev.arc.app/data/final-shots/49cc1dd1-f95f-44d8-baf0-6a9b9e32d1cc/2/shots.json` (each
step's `detail`) with its shots under `cdp-shots/`. One is a product defect (Task 1); seven are steps that read the app
wrongly (Task 2). Both tasks start at once. Workers run no CDP (AGENTS.md): Final is the only live pass, so a fix must be
right from the code and the recorded details alone.

### Task 1: A disabled view option is drawn dimmed
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/viewswitch.tsx`

Goal: `agent-chat` step 14 failed: a sleeping Claude agent's Terminal option in the header's switch is disabled but drawn
at opacity 1 (detail: `{"view":"terminal","disabled":true,"asleepMark":true,"opacity":1}`), so it looks pressable. The
base header's buttons dimmed it (`disabled:cursor-default disabled:opacity-40`, `agentheader.tsx` on `main`);
`ViewSwitch` (Task 3 of round 1) dropped that, though `ViewOption.disabled` still says "drawn dimmed, taking no press".

Acceptance:
- A disabled option's button is drawn at opacity 0.4 (`disabled:opacity-40` on the option's button), so step 14 reads
  it between 0.35 and 0.45 once the buttons' 140 ms opacity ease has settled. Its hover stays off, as now.
- When the whole switch is `dimmed` (a sleeping cell's Chat | Terminal), its options are not dimmed a second time: the
  group's `opacity-40` stays the only one, so nothing reads 0.16. Grep `scripts/cdp/` for steps that read a dimmed
  switch's button opacity and keep them true.
- Nothing else in the switch changes; `task check:ts` is clean; eslint and prettier on `viewswitch.tsx` only.

### Task 2: The header scenario's steps read what the app draws
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-agent-header.mjs`

Goal: seven `agent-header-redesign` steps failed on how they read the app, not on what it draws. Fix each step in place
and keep its name (the text before the first ". "). Never run prettier on this file (hand-formatted, 4 spaces).

Acceptance:
- **Main, Rail, Rail-folded, Away**: every value they read passes except a 1px border, which they compare with
  `=== "1px"`. The app runs at 110% and Chromium snaps a border to whole device pixels, so a 1px border reads
  `0.909091px` (`leftBorderRight`, `borderTop`, `borderLeft`, `barBorderBottom` in the details). Compare a 1px border
  with one hairline rule, as `acHairline` in `scripts/cdp/scenarios.mjs:48260` does (a computed width above 0.5 and at
  most 1), a single local helper used by all four steps; a "no border" check (`"0px"`) stays as it is. Rail and
  Rail-folded also check `railBar.header`, `railBar.barBg` and `stripBar.header`, which their details leave out: put
  every value a step's check reads into its detail, so the next failure names its cause.
- **States-failed**: the header shows "failed to start: error getting block: not found", not the fixture's "claude:
  command not found". The failed agent's pane tries to start its fixture block, which does not exist, and the
  controller's start error (`getStartErrorAtom("fx-blk-hdr-failed")`, `agentcontrollerstore.ts`) wins over the roster's
  `startError`. `clearStartError` (line 365) already handles this for every other agent. For the failed one, wait until
  the pane has raised its error, then set that atom to "claude: command not found", and keep the step's checks as they
  are.
- **States-failed-narrow**: the 470px half passed. Set the long reason through the same atom (its `wait` for "install
  Claude Code" timed out because the roster's `startError` does not win), and put the fixture's reason back afterwards.
  The cell half read the wrong cell: after `openInSplit(agentsModel(), IDS.lead)` the focus moved to the lead, and
  `CELL_HEADER` (the first `[data-agent-header-in-cell]`, the focused cell's full header) was the lead's (`cellOf:
  "fx-hdr-lead"`). Give the failed agent's cell the focus (`focusIdAtom`, as the step `Cell` or `Split` does) and wait
  until the cell's header is the failed agent's before sizing the window and reading it.
- **Menus-run**: "Hide the finished run" was never offered, and the model is right. The run the step cancels to make a
  finished one is left out of the session's shown runs (`startedRunsShown` in `runorigin.ts` drops cancelled runs when
  the session has others), and only shown runs can be hidden, as with the run chip's × on `main`. Keep the cancelled run
  for the Close checks, and make one of the plain session's shown runs finished (failed, landed, or done with no
  branch: `finishedRun` in `runorigin.ts`) for the Hide checks, through whatever the fixtures or the app's run objects
  allow. Put it back after. If no such way exists, the step asserts "each only when there is one" as the app has it (no
  Hide with no finished shown run) and the task's report says why. The rest of the step is unchanged.
- `node --check scripts/cdp/scenarios-agent-header.mjs` passes, and the cockpit fixtures' tests still pass
  (`npx vitest run scripts/cockpit-fixtures/scenarios.test.mjs`).
