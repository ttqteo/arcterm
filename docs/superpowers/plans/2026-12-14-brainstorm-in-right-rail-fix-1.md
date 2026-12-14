# Brainstorm in the right rail: fix round 1

The final stage of round 1 failed: 262 of 320 steps passed, and 58 failed in 20 scenarios. This round fixes every
failing step. Some failures predate the run, and they still hold the land. Each task below lists its failing steps,
the cause the lead found with `path:line`, and the call made on each.

**Spec:** `docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md` (decisions 1–7, then P1–P13 under "Decisions made at planning")

## Evidence for every task

- Round 1's results are in
  `%LOCALAPPDATA%/dev.arc.app/data/final-shots/131a6b02-c3d2-4931-88be-7935d33ceb9b/1/shots.json`.
  It is an array of `{name, files, steps: [{step, state, detail}]}`, and `detail` is a JSON string. To print one
  scenario:
  `node -e "const j=require('%LOCALAPPDATA%/dev.arc.app/data/final-shots/131a6b02-c3d2-4931-88be-7935d33ceb9b/1/shots.json'); for (const st of j.find(s=>s.name==='<name>').steps) console.log(st.state, st.step, '\n', st.detail)"`
- The screenshots are in `cdp-shots/` beside it; the Read tool shows PNGs.
- `dev-app.log` and `waveapp.log` are beside it too. Round 1 logged no frontend errors.
- This run's agents run no CDP, so the Final is the first live run of every fix. Read each step's detail and its
  screenshot before changing it. If the cause you find differs from the one written here, fix the real cause and say so
  in your report.
- Principles: keep it simple and direct (KISS, YAGNI, DRY), with one source of truth. Handle errors at boundaries and
  never swallow them. Never weaken a step's assertion just to make it pass: a step asserts what the spec says the app
  does.

## A cause shared by five tasks: sends refused by wavesrv

- Since `bf0ca5492` (2026-11-16), `AgentPromptCommand` refuses to send to a block whose shell holds no process. The
  refusal is `unreachablePrompt` in `pkg/wshrpc/wshserver/wshserver_agentmsg.go:615-640`, with the text "back at its
  shell prompt, its agent gone".
- A scenario's terminal is a plain shell at its prompt, so every line the page sends it is refused. The detail then
  shows the call in `sent` with `"inTerminal": false`. App flows that wait for the send fail as well: Approve never opens
  New run, no "Writing up your answer." note appears, and the verdict records nothing.
- The kit's `bsHoldAgent(h, ctx)` (`scripts/cdp/scenarios.mjs:34744`, in `BS_KIT` and `CBR_KIT`) starts a nested shell,
  and after that the lines are typed. A scenario that sends lines calls it once, right after its brainstorm is shown, as
  `scripts/cdp/scenarios-brainstorm-board-pick.mjs:191` does. Put its result into the detail of the scenario's first send
  step, so a failed hold reads as one.
- This predates the run, and it is fixed here because it holds the land.

### Task 1: The app: fullscreen, Esc over a board, and the chips in an unfocused cell's bar
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/brainstormroute.ts`, `frontend/app/view/agents/brainstormroute.test.ts`, `frontend/app/view/agents/railbrainstormpane.tsx`, `frontend/app/view/agents/railbrainstorm.ts`, `frontend/app/view/agents/railbrainstorm.test.ts`, `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/gridcellbar.tsx`, `CHANGELOG.md`

Three app defects.

1. **The door in fullscreen (P3).**
   - Terminal fullscreen hides the details rail (`agentsurface.tsx:1495`, `!fullscreen && …`). In the talk phase,
     `showBrainstorm` (`brainstormroute.ts:38`) opens the rail's Brainstorm tab and asks it for the focus, but nothing
     draws. So in fullscreen, `b`, the header's option and the tree's chip show nothing.
   - **Lead's call:** in the talk phase, `showBrainstorm` also sets `terminalFullscreenAtom` (`railstore.ts`) to false.
     P3 makes the door show the question, and a hidden rail does not.
   - `maybeOpenRailFirst` leaves fullscreen alone. The first open must not take the screen from the person unasked.
   - Outside the talk phase nothing changes. The center already shows the brainstorm there.
2. **Esc in the tab while a board is open over the design (P4).**
   - The tab root's Esc handler (`railbrainstormpane.tsx:150-160`) calls `leaveDesign` whenever the talk phase holds and
     the center is on the brainstorm. If a board is open large in the design's dialog, Esc should close that board first,
     and the design should stay.
   - This is the order `paneBack` gives (`brainstormmodel.ts` ~2424-2446): `"board"` before `"leave"`.
   - **Decision:** the handler takes `paneBack`'s step and does not re-derive it. `"board"` closes the board with
     `openBrainstormBoard(id, null)`. `"leave"` runs `leaveDesign`, then focuses Chat's box as it does today.
   - Failing step: brainstorm-rail-tab 5. Its first Esc left the design (`view: null`).
3. **The ◇ chip and the Brainstorm marker in an unfocused cell's bar.**
   - Failing steps: rail-tabs-split 3 and 3b. A click on either one focused the cell, but the rail did not open
     (`up: false`, `railVisibleAtom` false).
   - The lead's reading, not verified:
     - The cell wrapper's `onMouseDownCapture` calls `focusCell` (`agentsurface.tsx:1199`, `985-999`). Its only exemption
       is `[data-agent-cell-remove]`.
     - Focusing swaps the unfocused `GridCellBar` for `AgentHeader` (`agentsurface.tsx:1267-1276`). The chip is then
       gone before mouseup, so its `onClick` (`gridcellbar.tsx:59-62`, `107-110`) never runs.
   - Confirm this by reading the code, then exempt the chip and the marker as the remove button is exempt. Their own
     handlers already focus the cell and open the rail tab.
   - If the cause is different, fix that one instead, and say so.
   - Step 3c, a chip in the already-focused header, passes and must still pass.

**CHANGELOG:** items 1 and 2 belong to this run's unreleased feature, which its existing line covers. If item 3 was
broken before the run, add one plain `Fixed` line for it.

**Acceptance:**
- `npx vitest run frontend/app/view/agents/brainstormroute.test.ts`, covering three cases:
  - In the talk phase, `showBrainstorm` turns fullscreen off and opens the tab.
  - Outside the talk phase, it leaves fullscreen as it was.
  - `maybeOpenRailFirst` never changes fullscreen.
- If you extract the tab's Esc decision into `railbrainstorm.ts`, add its cases to `railbrainstorm.test.ts`:
  - board open: close the board;
  - none open: leave the design.
- `task check:ts`.
- In the Final: brainstorm-rail-tab 5 (together with Task 4's selector fix), and rail-tabs-split 3 and 3b.

### Task 2: scenarios.mjs: brainstorm-mode, approve-run, and chat-redesign's hold
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-chat-redesign.mjs`

**brainstorm-mode.** The failing steps are 2m, 2l3, 2l3b, 2l6, 2l7, 2l4, 2l4b, 2l5, 2l8, 2l9, 2l10, 2l11, 3, 3b and 3c.

- **Cause (a): `bsWideTalk` (`scenarios.mjs:34961`) turns on terminal fullscreen to widen the pane.**
  - Fullscreen hides both the details rail and the agent tree (`agentsurface.tsx:1495` and `:1039`). The tab that holds
    the question is gone with them.
  - The detail shows `options: []`, `paneW: 1377`, and every tab read null. 2l3, 2l3b, 2l6, 2l7, 2l4, 3 and 3b follow
    from this. 3c follows from it too: the design never opened, so `bsNarrow` measured a pane width of 0.
  - **Decision:** never use fullscreen here.
  - The arithmetic, measured: the viewport is about 1455 wide. The nav takes 78, the tree 280, and the tab 600 by
    default with a 360 minimum. Even with the tree folded (20) and the tab at 360, the pane is 997, under
    `BS_WIDE_PANE_MIN` 1190.
  - What `bsWideTalk` does instead:
    1. Save `ctx.viewport` (the window's real size) before any override. `bsNarrow` uses `??=` and would otherwise
       capture the widened size.
    2. Keep the rail open and fullscreen off, and fold the agent tree. Extend `bsSetLayout` to carry the tree's fold
       (`treeFoldedAtom`, `app/view/boards/boardsplitstore.ts`; check the name) and to return what it was.
    3. Narrow the tab to its 360 minimum with `bsTabWidth`, saved in `ctx.tabWidth`.
    4. Widen the viewport with `Emulation.setDeviceMetricsOverride` to about 1700, which gives a pane of about 1242.
       `cockpitofficescenarios.mjs:979` already widens past the window, to 2000.
    5. Return the pane width. 2l3 asserts it is at least 1190.
  - `bsRestoreLayout` puts back the viewport, the tab width, the rail, fullscreen and the tree's fold.
  - Re-check 2l12 after this change: the column may draw at a different width than before.
- **Cause (b), step 2m: `bsRead`'s `title` reads the talk view's `h1` when the tab is drawn.**
  - That `h1` is the question, so 2m read the question as the design's title.
  - **Decision:** add a `designTitle` field read from the center's pane, and have 2m assert it.
  - Leave `title` as it is for the steps that want the question's (around 35357 and 35407).
- **Step 2l4b's expectation is wrong (P3).**
  - Over the design's board dialog in the center, `b` is `agent:brainstorm-close` (`bindings.ts:2680`). It leaves the
    design (`leaveDesign`), which is what P3 says.
  - The "board dialog's `b`" among P3's doors is Chat's `ChatBoardDialog` (`brainstormbandview.tsx:251`), not the
    design's dialog.
  - **Decision:** 2l4b asserts that `b` closes the design and that:
    - the center shows the terminal;
    - the tab still holds the question;
    - no line was sent.

    Then reopen the design with `bsOpenDesignFromTab`, and wait for its two tiles before 2l5.
- **Assert every opening.**
  - Wherever a step opens the design (`bsOpenDesignFromTab`) before reading it, put the result into the step's
    condition. In round 1, 2l8, 2l9, 2l10, 2l11 and 3 read a closed design without noticing it.
  - 3c opens the design before `bsNarrow` and asserts `narrowW > 0`. `bsNarrow` shows the tree, as its comment assumes.
- **The remaining steps follow from the fixes above.** 2l5, 2l8, 2l9, 2l10, 2l11, 3 and 3b came from a hidden tab or a
  closed design. If any still has a cause of its own once the above is fixed, fix that too.

**brainstorm-approve-run** (`scenarios.mjs:37127`). Steps 2 and 3 are the refused send:
`approveAndOpenRun` (`brainstormsend.ts:232-240`) awaits the send before it opens New run. Call `bsHoldAgent` right
after `bsShowFile` in `assert`.

**chat-redesign 14c** (`picked: false`) is the refused send:
- **Fix:** add `bsHoldAgent` to `CR_KIT` (`scenarios.mjs:69497`), then call it in `scenarios-chat-redesign.mjs`'s
  arrange once its agent's terminal is up.
- `scenarios-chat-brainstorm-review.mjs:366-376` shows the pattern.

**Acceptance:**
- `node --check scripts/cdp/scenarios.mjs` and `node --check scripts/cdp/scenarios-chat-redesign.mjs` pass.
- This prints `[]`:

  ```
  node -e "import('./scripts/cdp/scenarios.mjs').then(async ({SCENARIOS}) => { const {unknownScenarios} = await import('./scripts/cdp/report.mjs'); console.log(JSON.stringify(unknownScenarios(SCENARIOS, ['brainstorm-mode','brainstorm-approve-run','chat-redesign']))) })"
  ```
- In the Final, every step of brainstorm-mode, brainstorm-approve-run and chat-redesign passes.

### Task 3: The builder, review, run and judge scenario files
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-brainstorm-builder.mjs`, `scripts/cdp/scenarios-brainstorm-review.mjs`, `scripts/cdp/scenarios-brainstorm-run.mjs`, `scripts/cdp/scenarios-brainstorm-judge.mjs`

- **Refused sends** (see the shared cause above). Each of these scenarios calls `bsHoldAgent` right after `bsShowFile`:
  - brainstorm-builder-ask: 2, 2b, 2c and 6b;
  - brainstorm-builder-check: 6;
  - brainstorm-check-review: 3, 4 and 4b;
  - brainstorm-judge-wait: 3, 4, 5 and 6.

  The `working: ""` in judge-wait's detail comes from the same refusal: `sent` is set only after the send succeeds
  (`brainstormsend.ts:121-126`).
- **brainstorm-builder-check 2 and 2c** (`bar: false`, `usualAt: null`, `times: ""`). This predates the run.
  - `seedCheckRuns` (`scenarios-brainstorm-builder.mjs:313-320`) seeds only `completedts`.
  - Since `f4ade9145` and `73b5dd69e`, the server takes a check's end from `max(phases[].donets)`
    (`pkg/wstore/wstore_channel.go:424-431`). So no past check counts, and there is no bar, no usual mark and no
    "Checks here usually" line.
  - **Fix:** seed each past run with `phases: [{ state: "done", donets: <its end> }]`.
  - Also fix the spread around `:962` that overwrites `times` in the detail with the RPC's result.
- **brainstorm-check-review 1.** This predates the run.
  - The step reads the check's rail inside the pane (`scenarios-brainstorm-review.mjs:222`).
  - Outside the talk phase, `RailRow` portals that rail into the details rail's slot (`brainstormrail.tsx:976`). P2
    keeps that as it was.
  - **Fix:** read it from `document`, as `bsRead` does (`scenarios.mjs:34442-34456`).
- **brainstorm-run-blocked 1.** This predates the run.
  - `RUN_READ` reads a handed row's `from` as `r.children[3]` (`scenarios-brainstorm-run.mjs:115-118`).
  - Since `c8e28c1cb`, `HandedRow` (`brainstormrun.tsx:342-361`) has three children, and the `from` line sits at
    `children[2].children[1]`. **Fix:** read it there.
- **brainstorm-run-landed 2 and 4.** This predates the run.
  - The fixture's worker tab stays in the roster after `cancelrun` (`scenarios-brainstorm-run.mjs:245-249`). So
    `closesRun` is true (`brainstormrunmodel.ts:279-281`), and the button reads "Close brainstorm and run"
    (`brainstormrun.tsx:240`; deliberate since `b69324a58`). Step 1 already passes on "ends the run's 1 open session".
  - **Decision:** keep the fixture. Steps 2 and 4 assert and click "Close brainstorm and run", and the step texts say
    so. Step 4 keeps its checks: only the brainstorm folder is deleted, every canvas is kept, and the idle agent ends.
- **brainstorm-judge-wait 8.** The run introduced this one.
  - The step writes `WAIT_IN_CHECK`, then at once clicks the header's Brainstorm option through `bsShowPane`
    (`scenarios-brainstorm-judge.mjs:601-602`).
  - The poller has not read the file yet (`BRAINSTORM_POLL_MS` is 3000). So `showBrainstorm` still sees the talk phase
    and only opens the tab, and the center stays on Chat.
  - **Fix:** after the write, wait until the tab has left the talk view (no `[data-brainstorm-talk]`). Then show the
    brainstorm, which P3 now sends to the center.
- **brainstorm-judged-question 4.** The run introduced this one.
  - `DONE` (`scenarios-brainstorm-judge.mjs:120-124`) has no question and no working note. So `talkInRail` is false, the
    tab's body is the timeline (`railbrainstorm.ts:27-30`), and the timeline has no Decided fold. The center stays on
    Chat.
  - **Decision:** keep the fixture, which is the state under test. After the write, wait for the talk view to go, then
    show the brainstorm through the door (`bsShowPane`). Read the Q4 row from the design's Decided column in the center.
  - Do not add a working note to `DONE`: that would test a different state.

**Acceptance:**
- `node --check` passes on each of the four files.
- This prints `[]`:

  ```
  node -e "import('./scripts/cdp/scenarios.mjs').then(async ({SCENARIOS}) => { const {unknownScenarios} = await import('./scripts/cdp/report.mjs'); console.log(JSON.stringify(unknownScenarios(SCENARIOS, ['brainstorm-builder-ask','brainstorm-builder-check','brainstorm-check-review','brainstorm-run-blocked','brainstorm-run-landed','brainstorm-judge-wait','brainstorm-judged-question']))) })"
  ```
- In the Final, every step of those seven scenarios passes.

### Task 4: The rail scenario files
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-brainstorm-rail.mjs`, `scripts/cdp/scenarios-rail-brainstorm-initiative.mjs`

- **brainstorm-rail-tab 5 and 11: the Chat dialog selector.**
  - `CHAT_DIALOG` is `[data-chat-board-dialog]` (`scenarios-brainstorm-rail.mjs:199`).
  - `ChatBoardDialog`'s root carries that attribute and stays mounted with no board open
    (`brainstormbandview.tsx:267-279`). So "no Chat dialog" can never hold, and it already reads true in steps 1, 6
    and 9.
  - **Fix:** use `[data-chat-board-dialog] [data-bsband-preview]`, an open board, as
    `scenarios-rail-brainstorm-initiative.mjs:74` does.
  - Step 5's other half, Esc closing the board while the design stays, is Task 1's app fix. Keep the step's assertion
    as written: the first Esc closes the board and the design stays; the second leaves the design.
- **brainstorm-rail-tab 7: `box: "a"`.**
  - `clearBox` (`:345-346`) uses `execCommand("selectAll")` and `execCommand("delete")`. That does not clear Chat's
    Lexical box (see `acClear`, `scenarios.mjs:46751-46764`). Step 3 typed "a" at `:690`, and the box kept it.
  - **Fix:**
    1. Clear the box as `acClear` does: Ctrl+A with `commands: ["selectAll"]`, then Backspace, then wait until the box
       reads empty.
    2. Use the kit's helper if `BS_KIT` carries it. Otherwise write a local one the same way and say so in your report;
       `scenarios.mjs` is Task 2's.
    3. Assert the box is empty before step 7 presses `b`.
- **rail-brainstorm-tab 1 and 2, and rail-tabs-split's dots: the fixture reads as asking.**
  - The run set the shared `fileOf`'s `working` to null (`scenarios-rail-brainstorm-initiative.mjs:145`), so the file is
    no longer in the talk phase.
  - Its `logging` part is still `"guess"` (`:151`), so `awaitsReview` is true (`brainstormmodel.ts:649-651`). The idle
    fixture agent then reads as asking (`:672-687`), and the dot is the amber "asking" dot.
  - That dot carries no `data-brainstorm-tab-new` in the header (`agentheader.tsx:1165-1172`). It never clears from the
    rail tab (`agentdetailsrail.tsx:940-945`). It also changes rail-tabs-split's dot reads (`:1896`, `:1948`,
    `:1972-1975`).
  - **Fix:** make `logging` a part that is not a guess, with a state that still lists its board under Open parts. Check
    which state that is in `brainstormmodel.ts`.
  - Do not make the roster agent working: rail-brainstorm-tab 6 needs asking.
- **rail-tabs-split 1 and 1b: the cells are too narrow for the header's chip.**
  - The window is 1900 (`:1738`). The first open puts the rail on Brainstorm at 600 (P5, P12) instead of Overview's 300.
    Each of the four cells' headers drops to 374, under `TINY_PX` 480 (`headermodel.ts:16`), so the chip and the name
    are hidden.
  - **Decision:** widen the window by the tab's extra 300 (to about 2200), so each cell keeps the room it had. Put the
    cell header's width into the step's detail.
  - Do not move the rail off Brainstorm: that is not what the person would see.
- **rail-tabs-split 3 and 3b:** Task 1's app fix. Change the scenario only if its own code is wrong.

**Acceptance:**
- `node --check` passes on both files.
- This prints `[]`:

  ```
  node -e "import('./scripts/cdp/scenarios.mjs').then(async ({SCENARIOS}) => { const {unknownScenarios} = await import('./scripts/cdp/report.mjs'); console.log(JSON.stringify(unknownScenarios(SCENARIOS, ['brainstorm-rail-tab','rail-brainstorm-tab','rail-tabs-split']))) })"
  ```
- In the Final, every step of those three scenarios passes.

### Task 5: The Chat, palette and kickoff scenario files
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-brainstorm-review.mjs`, `scripts/cdp/scenarios-chat-verdict-handoff.mjs`, `scripts/cdp/scenarios-palette-brainstorm-resume.mjs`, `scripts/cdp/scenarios-conductor-kickoff.mjs`

- **chat-brainstorm-review 1 and 1b: no question card.** The run introduced this one.
  - `railAway` (`scenarios-chat-brainstorm-review.mjs:447-452`) closes the rail as soon as the strip reads
    "brainstorm". That tab appears once the brainstorm attaches, before the file is read.
  - The real first open (`maybeOpenRailFirst`, `agentsurface.tsx:645-649`) comes after it. It reopens the rail, and
    Chat draws the pointer line instead of the card (P7).
  - **Fix:** in `railAway`, wait for the first open itself, that is the tab's `[data-brainstorm-talk]` or Chat's
    `[data-chat-bscard-rail]`, before closing the rail.
- **chat-brainstorm-review 2: `news: 0`.** The run introduced this one.
  - Step 1c writes F2, then shows the rail. The Confirm card mounts for a moment and unmounts when the line replaces it.
  - Its cleanup marks the guesses seen (`chatbrainstormconfirm.tsx:43-46`), so step 2 finds no New rows.
  - **Decision:** fix the order in the scenario. Show the rail on Brainstorm before 1c writes F2, or run 1c after the
    last step that reads New.
  - The product stays as it is: a Confirm card the person saw in Chat counts as seen.
- **chat-verdict-handoff 2, 2b and 7c: the refused send.** This predates the run.
  - The kit is `CBR_KIT`, which carries `bsHoldAgent`. Call it in arrange once the agent's terminal is up. Fix and Skip
    go through `chatverdictsend.ts`, and 7c through `sendBrainstorm`.
- **chat-verdict-handoff 7b.** This predates the run, and its cause is not pinned.
  - The held run's ✓ row is up, but `[data-chat-run-card=<id>]` stayed for the 5 s `noRunCard` poll (`:1027`, helper
    `:373`). A shot 6.4 s later shows no live card, so it may still have been in its exit motion
    (`chatconversation.tsx:3012-3022`).
  - **Fix:** confirm the cause from the shots and the code first. If it is the exit, wait with the scenario's
    `WAIT_MS`, or read through `readRuns()` as step 7 does (`:963`).
- **palette-brainstorm-resume 1.** The scenario is fragile.
  - The query also matches "Resume · <session title>" rows from the real `~/.claude` sessions
    (`command-palette.tsx:1134-1146`). This run's own lead session is titled "Brainstorm in right rail".
  - The step pressed Enter on the top row (`scenarios-palette-brainstorm-resume.mjs:198-201`), and that resumed the lead
    session in the final app.
  - **Fix:** select the `cmd:resume-brainstorm` row explicitly, by arrowing or clicking it by its id. Never take
    whatever ranks first.
- **conductor-kickoff 4, 5 and 6.** This predates the run.
  - Step 3's Hand off spends the kickoff: `setKickoffHandedOff` (`brainstormsend.ts:221-222`), and
    `shownBrainstormFile` forces `handedOff` (`brainstormstore.ts:83`; since `0ad108a3a`). After that,
    `kickoffReady` is false, and the bar and the Chat card are gone.
  - **Fix:** steps 4, 5 and 6 each start from a kickoff that is not handed off. Either clear `handedOff` through the
    store before each, or order the steps so the ones that need an unspent kickoff come first. Step 5 spends it again.

**Acceptance:**
- `node --check` passes on each of the four files.
- This prints `[]`:

  ```
  node -e "import('./scripts/cdp/scenarios.mjs').then(async ({SCENARIOS}) => { const {unknownScenarios} = await import('./scripts/cdp/report.mjs'); console.log(JSON.stringify(unknownScenarios(SCENARIOS, ['chat-brainstorm-review','chat-verdict-handoff','palette-brainstorm-resume','conductor-kickoff']))) })"
  ```
- In the Final, every step of those four scenarios passes.
