# Brainstorm in the right rail

The spec's design is decisions 1–7. Every call the planner made on top of them is in the spec's last section,
"Decisions made at planning" (P1–P13). Each task below names the P-decisions it implements: read those first.

## Shared contract

Every task keeps these names. The scenario tasks write their steps against this contract while the UI tasks build it,
so a UI task that cannot keep a name must say so in its report.

**Phase.** `talkInRail` (P1) is "the talk phase". While it is true, the question is drawn only in the rail's
Brainstorm tab.

**Selectors in the tab** (root `[data-rail-brainstorm]`):
- The talk view is `[data-brainstorm-talk]`. Inside it the center's question attributes stay the same:
  - the question and its parts: `data-brainstorm-question`, `-option="i"`, `-answer`, `-why`, `-new-findings`;
  - the judge's wait: `-judging`, `-judge-status`;
  - the working note: `-working`;
  - the open-the-design link: `-design-btn`.
- Folds: `[data-rail-brainstorm-fold="decided"|"boards"]`, each with a toggle button that carries `aria-expanded`.
  Decided so far is `DecidedRail` (`[data-brainstorm-rail]`). Boards are the tab's `[data-rail-board="<name>"]` chips.
- Review the design: `[data-rail-brainstorm-review]`.
- The tab's grip is the existing `RailResizeGrip` (`role="separator"`, `aria-label="Resize panel"`, with
  `aria-valuenow` and `aria-valuemax`).

**Selectors in the center:**
- The design is `[data-brainstorm-pane][data-brainstorm-view="design"]`.
- During the talk phase its back chip is `[data-brainstorm-back]`, which reads "Close the design".
- Its own Boards and Decided column (`[data-brainstorm-board-rail]`) sits beside it, with no
  `[data-brainstorm-rail-slot]` in the document.
- A board opened large over it is `[data-brainstorm-board-dialog]`.
- A board opened over Chat or the terminal is `[data-chat-board-dialog]`.

**Chat:** the pointer line is `[data-chat-bscard-rail]`.

**Widths:**
- The Brainstorm tab's width is `min(600, wideWidthMax)` on a fresh store. Read the max as the grip's
  `aria-valuemax`, never as a fixed number.
- File's stored width is `agent.rail.wideWidth`. Brainstorm's is `agent.rail.brainstormWidth`.

**Spec:** `docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md` (decisions 1–7, then P1–P13 under "Decisions made at planning")
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs brainstorm-rail-tab brainstorm-rail-chat brainstorm-mode brainstorm-question-reasons brainstorm-main brainstorm-rail-reasons brainstorm-review-skim brainstorm-hints brainstorm-approve-run brainstorm-judged-question brainstorm-judge-wait brainstorm-new-findings brainstorm-board-pick brainstorm-narrow brainstorm-builder-ask brainstorm-builder-check brainstorm-check-review brainstorm-run-blocked brainstorm-run-landed brainstorm-run-missing proto-rail rail-brainstorm-tab rail-tabs-split chat-brainstorm-review chat-redesign palette-brainstorm-resume conductor-kickoff chat-verdict-handoff run-start-choice-brainstorm study-rail`
**Prototype:** D:\work\arcterm\.superpowers\design\brainstorm-in-right-rail\project\A-wide-tab.dc.html

### Task 1: The shared rules, stores and the one door
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/agentrailstore.ts`, `frontend/app/view/agents/brainstormmodel.ts`, `frontend/app/view/agents/brainstormmodel.test.ts`, `frontend/app/view/agents/brainstormroute.ts`, `frontend/app/view/agents/brainstormroute.test.ts`, `frontend/app/view/agents/brainstormdecided.tsx`, `frontend/app/view/agents/brainstormpane.tsx`, `frontend/app/view/agents/brainstormbandview.tsx`, `frontend/app/view/agents/chatboardpeek.tsx`, `frontend/app/view/agents/railbrainstormpane.tsx`, `frontend/app/view/agents/chatbrainstormparts.tsx`

Goal: land every interface the other tasks build on (P1, P3, P4, P5, P6, P10, P12). Change no rendered behaviour beyond
two things: the Brainstorm tab's width (P5), and the doors routing through `showBrainstorm`.

Interfaces (keep these names and shapes):
- `agentrailtabs.ts`:
  - `ResizableTab = "file" | "transcript" | "brainstorm"`.
  - `RAIL_BRAINSTORM_DEFAULT_PX = 600` and `RAIL_WIDTHS.brainstorm = { min: RAIL_WIDE_MIN_PX, def: RAIL_BRAINSTORM_DEFAULT_PX }`.
  - `wideTabOf("brainstorm") === "brainstorm"`.
  - `type RailShown = { owner: string; tab: RailTab }`.
  - `railShows(shown: RailShown | null, railVisible: boolean, owner: string, tab: RailTab): boolean`.
  - Update the comments that list Brainstorm among the fixed 300px tabs.
- `agentrailstore.ts`:
  - `railBrainstormWidthAtom`: `atomWithStorage("agent.rail.brainstormWidth", 600, …, { getOnInit: true })`, and
    `railWidthAtoms.brainstorm` set to it.
  - `railShownAtom: PrimitiveAtom<RailShown | null>`.
  - `railBrainstormFocusAtom: PrimitiveAtom<string | null>`: the agent whose Brainstorm tab takes the focus when it
    next shows. The pane clears it, as `railInitiativeFocusAtom` works.
  - `openRailBrainstorm(agentId: string, focus = false)`. Its existing caller, `gridcellbar.tsx`, stays as it is.
- `brainstormmodel.ts`:
  - `talkInRail(f: BrainstormFile | null, s: { error: string | null; removed: boolean; showDesign: boolean; board: string | null; sent: SentLine | null }, exited: boolean): boolean`,
    as P1 defines it. Use `paneView` and `mainView(f, false, s.sent != null)`.
  - `talkOptions(f: BrainstormFile | null, s: { removed: boolean; sent?: SentLine | null }): number`: the answers the
    rail's question offers to the letter keys. These are the question's options, or the judge's approaches during the
    wait, capped at `OPTION_KEYS.length`. It is 0 with a check in the file and while a sent line is pending.
  - `firstRailOpen(talk: boolean, f: BrainstormFile | null, opened: boolean): boolean` (P12).
  - Leave `pickableOptions` and `paneBack` as they are: Task 5 changes them with the tests that read them.
- `brainstormroute.ts` (new). It imports only `agentview`, `agentrailstore`, `brainstormstore`, `brainstormmodel` and
  `agentcontrollerstore`, so there is no import cycle.
  - `brainstormTalks(agent: Pick<AgentVM, "id" | "blockId" | "sleeping">): boolean`: `talkInRail` over
    `shownBrainstormFile` and the store's state, with `procExited(getProcExitAtom(blockId), sleeping)`.
  - `showBrainstorm(agent)`: during the talk phase, `openRailBrainstorm(agent.id, true)`; otherwise
    `setAgentView(agent.id, "brainstorm", now)`.
  - `designFocusAtom(agentId)`: an atomFamily of `{ ids: string[]; board?: string; nonce: number } | null`.
  - `openDesignAt(agentId: string, ids: string[], board?: string)`: bumps the nonce with `ids` and `board`, then
    `setAgentView(agentId, "brainstorm", now)`.
  - `leaveDesign(agentId: string)`: `setAgentView(agentId, "terminal", now)`, and `designOpen` false.
  - `railOpenedPathsAtom: PrimitiveAtom<ReadonlySet<string>>`.
  - `maybeOpenRailFirst(agent, agentSurfaceShown: boolean): boolean`: when `firstRailOpen` holds and the surface is
    shown, it calls `openRailBrainstorm(agent.id)`, adds the path, and returns true.
- `brainstormdecided.tsx` (new): move `DecidedRail`, `RailQuestion`, `IntoLinks`, `EmptyMark` and `scrollParent`
  verbatim out of `brainstormpane.tsx`, and export `DecidedRail`. `brainstormpane.tsx` imports it from there and keeps
  no copy.
- `brainstormbandview.tsx`:
  - `openBrainstorm(agent: Pick<AgentVM, "id" | "blockId" | "sleeping">)` calls `showBrainstorm`.
  - `openChatBoard(agent, name)` takes the agent too.
  - New `openTabBoard(agent, name)`: with the agent's mode "brainstorm", it calls `openDesignAt(agent.id, [], name)`;
    otherwise `openChatBoard`.
  - Update every caller: `chatboardpeek.tsx`, `railbrainstormpane.tsx`, and `ChatBoardDialog` here.
- `chatbrainstormparts.tsx`: `openBrainstorm(agent)` calls `showBrainstorm`.

Acceptance:
- `npx vitest run frontend/app/view/agents/agentrailtabs.test.ts frontend/app/view/agents/brainstormmodel.test.ts frontend/app/view/agents/brainstormroute.test.ts`
  passes, with:
  - Widths: `wideTabOf("brainstorm")` is "brainstorm" (replacing the old `toBeNull`). `clampWideWidth(NaN, 900, "brainstorm")`
    is 600, `(200, 900, "brainstorm")` is 360, and `(NaN, 500, "brainstorm")` is 500.
  - `railShows`: false with the rail hidden, false for another owner or another tab, true for the owner's tab with the
    rail visible.
  - `talkInRail`:
    - True for a design-phase question, the judge's wait (approaches plus `working`), and `working` with no question.
    - False with a check or a run in the file, for an exited agent, for a removed file, and with no question and no
      `working`.
  - `talkOptions`: the options' count for a question, the approaches' count for the judge's wait, and 0 with a check,
    while a line is pending, and for a removed file. It is never above 4.
  - `firstRailOpen`: true only for talk plus a question plus not opened.
  - `brainstormroute.test.ts`, on `globalStore`, as `agentview.test.ts` does:
    - `showBrainstorm` during a question leaves `mode` "terminal", sets `railVisibleAtom`, puts the agent's panel on
      "brainstorm" and sets `railBrainstormFocusAtom`.
    - With the design done it sets `mode` "brainstorm".
    - `openDesignAt` bumps the nonce, carrying `board`, and sets `mode` "brainstorm".
    - `leaveDesign` sets `mode` "terminal" and `designOpen` false.
    - `maybeOpenRailFirst` opens once per path, never while the surface is hidden, and opens again for a new path.
- `task check:ts` is clean.

### Task 2: The center keeps only the design, the review and the check
**Depends on:** Task 1 (uses talkInRail, brainstormTalks, designFocusAtom, leaveDesign, maybeOpenRailFirst and brainstormdecided.tsx)
**Model:** sonnet
**Files:** `frontend/app/view/agents/brainstormpane.tsx`, `frontend/app/view/agents/agentsurface.tsx`

Goal: P2, P4 (the center's half), P10 (the center's dialog) and P12 (the hook).
- `brainstormpane.tsx`, `Design`:
  - Draw `DesignMain`, the `LineBar` (`lineBox` as today) and the kickoff bar always. Drop the question, judging and
    working branches and those imports.
  - Keep `RailRow` and `BrainstormRail` in every design phase, with `DecidedRail` from `brainstormdecided.tsx`. Pass
    `question={talk}`, so its Boards show the question's part, as the tab's fold does. During the talk phase no slot is
    mounted, so `RailRow` draws that column beside the design (P2).
  - Read `designFocusAtom(agent.id)`. On each new nonce:
    - open the `ids` rows, scroll to the first and focus the column, as `openParts` does today;
    - with `board` set, switch the column to Boards and open that board large, as a tile's click does
      (`attachCanvas` + `openBrainstormBoard`), so it shows in `[data-brainstorm-board-dialog]` over the center.
  - `DesignMain`'s back chip (`data-brainstorm-back`) shows while `talkInRail` holds, with the pending line and not
    `designOpen`. It reads "Close the design" and calls `leaveDesign`.
- `agentsurface.tsx`:
  - When `swapped === "brainstorm"` and the focused agent's brainstorm is in the talk phase (`brainstormTalks`), render
    `AgentDetailsRail` in the rail's place, not `BrainstormRailSlot`. Leave the other phases as they are.
  - Mount the first-open effect: in the always-mounted surface, call
    `maybeOpenRailFirst(focusedAgent, surface === "agent")` whenever the focused agent's id, its brainstorm's file or
    the surface changes.

Acceptance:
- `task check:ts` is clean, and `npx vitest run frontend/app/view/agents/brainstormroute.test.ts` still passes.
- Scenario `brainstorm-rail-tab`:
  - Step 1: the first question opens the rail on Brainstorm with Chat in the center and no `[data-brainstorm-pane]`.
  - Step 4: the part link opens the design in the center with the rail kept.
  - Step 5: a Boards chip in the tab opens `[data-brainstorm-board-dialog]` over the design.
  - Step 6: Esc returns to Chat.
  - Step 8: the second question does not reopen a closed rail.
- Scenario `brainstorm-rail-chat`:
  - Step 4: Review the design puts the review in the center with `[data-brainstorm-rail-slot]` in the rail's place.
  - Step 5: the unfocused agent's rail opens on focus.
- Scenario `brainstorm-mode`'s review, check and run steps still pass.

### Task 3: The wide Brainstorm tab
**Depends on:** Task 1 (edits railbrainstormpane.tsx after it, uses talkOptions, railShownAtom, railBrainstormFocusAtom, openDesignAt, openTabBoard, showBrainstorm and DecidedRail)
**Model:** sonnet
**Files:** `frontend/app/view/agents/railbrainstormpane.tsx`, `frontend/app/view/agents/railbrainstorm.ts`, `frontend/app/view/agents/railbrainstorm.test.ts`, `frontend/app/view/agents/brainstormui.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `CHANGELOG.md`

Goal: P8, P9, P10 (the tab's half) and P11, drawn like board A of the Prototype: the question with its pros, cons and
the judge's pick on top, and Decided so far and Boards folded below it.
- `railbrainstorm.ts`: a pure `railBrainstormBody(input): "talk" | "review" | "timeline"`, from the talk phase, the
  design being done (the view is design, `mainView` is "design", `f.done`) and whether the center already shows the
  brainstorm. Add a pure helper for the Boards fold's list (the question's part's boards, else all of them).
- `brainstormui.tsx`:
  - Add the `narrow` prop (P9) to `QuestionMain`, `JudgingMain`, `WorkingMain`, `MainBody`, `QuestionHead` and
    `Track`.
  - Narrow keeps every data attribute the wide view has. The wide rendering stays exactly as it is, because the
    builder check uses it.
- `railbrainstormpane.tsx`:
  - Draw the three bodies.
  - Talk: the narrow view under `[data-brainstorm-talk]`. Its `goTo` and the findings link call `openDesignAt`, and
    the design link calls `openDesignAt(id, [])`.
  - Below it, the folds of the shared contract:
    - Decided so far, open by default, drawing `DecidedRail` with `heading={false}`.
    - Boards, closed by default. Its chips call `openTabBoard`.
    - Keep each agent's fold state in an atomFamily, so it outlives tab switches. The fold block is capped at 45% of
      the height and scrolls inside.
  - Review: `[data-rail-brainstorm-review]` (primary, "Review the design") calls `showBrainstorm`.
  - Keys in the root (P11), counted by `talkOptions`.
  - Take the focus when `railBrainstormFocusAtom` names this agent, then clear it.
- `agentdetailsrail.tsx`:
  - Publish `{ owner: agent.id, tab: shown }` to `railShownAtom` in an effect. On unmount, clear it only while it
    still holds this owner's value.
  - Fix the width comments: Brainstorm now has its own dragged width. The grip shows through `wideTabOf`.
- `CHANGELOG.md`: one `Changed` line under Unreleased (P13), for example: "A brainstorm's questions now sit in a wide
  Brainstorm tab on the right, beside Chat, instead of taking its place; the review and the builder check still open in
  the center."

Acceptance:
- `npx vitest run frontend/app/view/agents/railbrainstorm.test.ts frontend/app/cockpit/whatsnew.test.ts` passes, with
  `railBrainstormBody` cases:
  - talk for a question, the judge's wait and working;
  - review for a done design while the center is not on it;
  - timeline for a check, a run, an exited agent, an error, reading and a removed file;
  - the fold list cases (the question's part's boards, or all boards).
- `task check:ts` is clean.
- Scenario `brainstorm-rail-tab`:
  - Step 1 (the board-A screenshot): the question with pros, cons and the judge's pick on top, Decided open, Boards
    closed.
  - Step 2: the grip widens Brainstorm alone.
  - Step 3: the letters work only with focus in the tab.
  - Step 7: `b` from Chat focuses the tab.
  - Step 9: the judge's wait and the working note show in the tab.
  - Step 10: the folds toggle and keep their state.
  - Step 11: `]`, Esc and the design link in the tab.
- Scenario `brainstorm-rail-chat` step 4: the Review the design button.
- Scenario `rail-brainstorm-tab`: the timeline outside the talk phase.

### Task 4: Chat gives the rail the question and the Confirm card
**Depends on:** Task 1 (uses railShows, railShownAtom, brainstormTalks and openRailBrainstorm)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatbrainstormcard.tsx`, `frontend/app/view/agents/chatbrainstorm.ts`, `frontend/app/view/agents/chatbrainstorm.test.ts`, `frontend/app/view/agents/chatconversation.tsx`

Goal: P7 (decisions 5 and 6).
- `chatbrainstorm.ts`: a pure `railPointerLine(card: ChatCard, talk: boolean): string | null`.
  - A question card that is waiting, weighing or working gives "Question N is open in the Brainstorm tab", only while
    `talk` holds.
  - A Confirm card that is not static gives "The design is done: review it from the Brainstorm tab".
  - A static card, the check card and the run card give null.
- `chatconversation.tsx`, where the card slot is drawn (`cardKey`, `CardSlot`):
  - While `railShows(railShown, railVisible, agent.id, "brainstorm")` holds and the line is not null, draw the line in
    place of the card.
  - The line is `[data-chat-bscard-rail]`, a one-line button, drawn in `chatbrainstormcard.tsx`, that calls
    `openRailBrainstorm(agent.id, true)`.
  - Key the slot `rail:<cardKey>` while it draws the line, so the card and the line swap with the slot's own motion.
- The check and run cards are untouched.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatbrainstorm.test.ts` passes, with `railPointerLine` cases:
  - question waiting, weighing and working, each with talk;
  - a question with talk false (a talk question during the check);
  - a static question;
  - confirm, static confirm, check and run.
- `task check:ts` is clean.
- Scenario `brainstorm-rail-chat`:
  - Step 1: the line while the rail shows Brainstorm.
  - Step 2: another tab, or the rail closed, brings the card back.
  - Step 3: the line focuses the tab.
  - Step 4: Confirm gives way to the line on Brainstorm and shows on Overview.

### Task 5: Keys, the remaining doors and the docs
**Depends on:** Task 1 (edits brainstormmodel.ts after it, uses showBrainstorm, brainstormTalks and leaveDesign)
**Model:** sonnet
**Files:** `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `frontend/app/store/keybindings/store.test.ts`, `frontend/app/cockpit/footer-visible.test.ts`, `frontend/app/view/agents/brainstormmodel.ts`, `frontend/app/view/agents/brainstormmodel.test.ts`, `frontend/app/view/agents/agentheader.tsx`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/jarvis/openref.ts`, `docs/keyboard-shortcuts.md`, `docs/guide/agent.md`, `docs/agents/brainstorm.md`

Goal: P3, P4 (Esc) and P11 (the global half), and the docs that describe the old place.
- `brainstormmodel.ts`:
  - `pickableOptions` loses the design-phase branch: the center no longer draws those answers.
  - `paneBack` adds `"leave"`, for the design view while `talkInRail` holds. It takes the pending line
    (`s.sent`), so its parameter type gains `sent`.
- `bindings.ts`:
  - `agent:brainstorm-open` (`b`) runs `showBrainstorm(focused agent)`.
  - `agent:brainstorm-close` (`b` with the center on the brainstorm) calls `leaveDesign` during the talk phase.
  - `agent:view-chord` (Ctrl+Shift+B): with the center on the brainstorm, back to the terminal; otherwise
    `showBrainstorm`.
  - `agent:view-cycle` (Alt+C) passes false for the brainstorm flag of `cellViewOptions` during the talk phase.
  - `agent:brainstorm-back` runs `leaveDesign` on `"leave"`.
  - `agent:brainstorm-send` is live with the focus in `[data-brainstorm-talk]` too.
- `agentheader.tsx`:
  - The view control's `onChange`, for `v === "brainstorm"` while the center is not on it, calls `showBrainstorm`.
  - The ⋯ menu offers "Hide details" / "Show details" while the design is over Chat in the talk phase (P3).
- `agenttree.tsx` `PaneTag`, when it is not showing, calls `showBrainstorm`.
- `openref.ts` `selectBrainstorm`'s owner branch calls `showBrainstorm`, with the agent looked up in the model.
- Docs, each in its own language:
  - `docs/keyboard-shortcuts.md`: the Agent: brainstorm mode section; the `b`, `a`–`d`, Esc and Alt+C rows; and the
    Brainstorm tab's keys in the `i` row's paragraph.
  - `docs/guide/agent.md`: "Tab Brainstorm", which is in Vietnamese.
  - `docs/agents/brainstorm.md`: "What is new" and "The right rail".
  - Each describes the tab as P8–P12 have it.

Acceptance:
- This passes:

  `npx vitest run frontend/app/view/agents/brainstormmodel.test.ts frontend/app/store/keybindings/bindings.test.ts frontend/app/store/keybindings/store.test.ts frontend/app/cockpit/footer-visible.test.ts`

  Rewrite to the new meaning, don't delete, the tests that asserted design-phase letters or Esc back to the question.
  New cases:
  - `b` during a question leaves the mode "terminal" and opens the rail on Brainstorm;
  - `b` with the design done sets "brainstorm";
  - `b` and Esc in the design during a question return to "terminal";
  - the letters do nothing in the design phase;
  - Alt+C during a question skips Brainstorm.
- `task check:ts` is clean.
- Scenario `brainstorm-rail-tab`:
  - Step 6: Esc from the design returns to Chat.
  - Step 7: `b` from Chat opens and focuses the tab.
  - Step 12: the header's Brainstorm option, the tree's chip and Alt+C during the talk phase.
- Scenario `brainstorm-mode`'s steps on `b`, Esc and the letters in the check still pass.

### Task 6: The scenario kit
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-brainstorm-rail.mjs`

Goal: the small part every scenario task below uses. In `scenarios.mjs`, exported through `BS_KIT`:
- `bsRead` reads the question fields from `[data-brainstorm-talk]` when it is present, else from the pane. These are
  `question`, `options`, `why`, `answerBox`, `working`, `title` and the judge's fields. It adds `talk: boolean`.
- Add `bsShowTalk(h, ctx)`. It shows the rail on the agent's Brainstorm tab: it clicks the rail strip's Brainstorm tab,
  opening the rail first when it is closed (the rail's own toggle). It returns whether `[data-brainstorm-talk]` or the
  tab's timeline is drawn.
- Add `bsOpenDesignFromTab(h)`, which clicks the talk view's `[data-brainstorm-design-btn]` and waits for the design.
- Add `bsCloseRail(h)` and `bsRailTab(h)`: the shown rail tab's key, or null while the rail is hidden.
- `bsShowPane` stays the center's: it waits for the design or the check.
- Create `scripts/cdp/scenarios-brainstorm-rail.mjs` as a module taking the kit and returning `[]`, and register it as
  the other brainstorm modules are.

Acceptance:
- `node --check scripts/cdp/scenarios.mjs` and `node --check scripts/cdp/scenarios-brainstorm-rail.mjs` pass.
- Run this, and it prints `[]`. That is the check final-verify makes before it starts:

  ```
  node -e "import('./scripts/cdp/scenarios.mjs').then(async ({SCENARIOS}) => { const {unknownScenarios} = await import('./scripts/cdp/report.mjs'); console.log(JSON.stringify(unknownScenarios(SCENARIOS, ['brainstorm-mode','rail-brainstorm-tab','chat-brainstorm-review']))) })"
  ```

### Task 7: The two new rail scenarios
**Depends on:** Task 6
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-brainstorm-rail.mjs`, `docs/hand-checks.md`

Goal: the scenarios the Final runs for decisions 1–7, P2–P12 and board A, written against the shared contract. This
run's agents run no CDP, so leave the run to the Final.

`brainstorm-rail-tab`. The fixture is one agent with the rail closed and a fresh `agent.rail.brainstormWidth`.
Question 1 has three options, with pros, cons and the judge's pick (`judge: { kind: "weighed", … }`, `pick: true` on
A), and one board for its part.
1. Question 1 arrives, and the rail opens on Brainstorm. The width is `min(600, grip aria-valuemax)`. Chat is in the
   center, with no `[data-brainstorm-pane]`. The question is in `[data-brainstorm-talk]`, Decided is open and Boards is
   closed. Take a screenshot: this is the Prototype's board A.
2. Drag the grip 80px left: the width is `min(before + 80, aria-valuemax)`. On Changes, the width is File's stored
   width, unchanged. Back on Brainstorm, the dragged width.
3. Type `a` with the focus in Chat's box: it lands in the box and focuses no option. Focus the tab and press `b`:
   option 1 is focused. Enter types the answer line (`bsTyped`).
4. Question 1 again (rewrite the file): its part link opens the design in the center, with that row open. The rail
   keeps `[data-brainstorm-talk]`, `[data-brainstorm-board-rail]` sits in the center, and there is no
   `[data-brainstorm-rail-slot]`. The back chip reads "Close the design".
5. With the design still open, open Boards in the tab and click its chip: `[data-brainstorm-board-dialog]` opens over
   the center. Esc closes it.
6. Esc returns to Chat, and the question is still in the tab.
7. Close the rail, put the focus on no field and press `b`: the rail opens on Brainstorm with the focus inside
   `[data-rail-brainstorm]`.
8. Close the rail. Question 2 arrives, and the rail stays closed.
9. Open the tab. Write the judge's wait: `[data-brainstorm-talk] [data-brainstorm-judging]` shows its approaches.
   Write `working` with no question: `[data-brainstorm-working]` shows in the tab. Take a screenshot of each.
10. Toggle the folds: close Decided and open Boards. Switch to Overview and back: both keep their state.
11. Focus the tab and press `]`: `[data-chat-board-dialog]` opens over the cell. Close it. Press Esc in the tab: the
    focus moves to Chat's box. Click the tab's design link: the design opens in the center. Esc.
12. With a question open and the center on Chat:
    - The header's Brainstorm option leaves the center on Chat and focuses the tab.
    - So does the tree's brainstorm chip.
    - Alt+C from Chat goes to Terminal and back to Chat, never to Brainstorm.

`brainstorm-rail-chat`:
1. With the rail on Brainstorm and a question open, Chat ends with `[data-chat-bscard-rail]` naming question N, and
   draws no question card. Take a screenshot.
2. Pick Files: the question card shows and the line goes. Close the rail: the card stays.
3. Reopen the rail on Brainstorm. Clicking the line focuses the tab.
4. Write a done design that has guesses to confirm:
   - The tab shows `[data-rail-brainstorm-review]`.
   - Chat shows the line, not Confirm.
   - On Overview, Confirm shows.
   - Back on Brainstorm, Review the design puts the review in the center (`[data-brainstorm-review]`), with
     `[data-brainstorm-rail-slot]` in the rail's place. Take a screenshot.
5. A second, unfocused agent's first question leaves the rail as it is. Focusing that agent opens the rail on its
   Brainstorm tab.

`docs/hand-checks.md`: add a `- [ ] (arcterm) …` line for each motion the scenarios cannot watch: the first open's
slide, the width change between Brainstorm and a 300px tab, and the card-and-line swap.

Acceptance:
- `node --check scripts/cdp/scenarios-brainstorm-rail.mjs` passes.
- Task 6's `unknownScenarios` command, given `brainstorm-rail-tab` and `brainstorm-rail-chat`, prints `[]`.

### Task 8: The brainstorm scenarios inside scenarios.mjs
**Depends on:** Task 6
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

Goal: every scenario in `scenarios.mjs` that asserted a design-phase question, judge's wait or working note in the
center now reads it in the tab (`bsShowTalk`, `bsRead`).
- These are `brainstorm-mode`, `brainstorm-question-reasons`, `brainstorm-main`, `brainstorm-rail-reasons`,
  `brainstorm-review-skim`, `brainstorm-hints` and `brainstorm-approve-run`.
- Steps on the design reach it from the tab (`bsOpenDesignFromTab`). Steps that asserted "Back to question N" assert
  "Close the design".
- Steps that read the design's Boards and Decided column during the talk phase find it in the center, not in the slot.
- The steps on the review, the check and the run keep their meaning.
- The first open now puts the rail on Brainstorm. Where a step needs another tab, it selects it.
- Keep each scenario's step numbers. Reword a step only where its meaning moved, and say so in its text.

Acceptance:
- `node --check scripts/cdp/scenarios.mjs` passes.
- Task 6's `unknownScenarios` command, given these seven names, prints `[]`.

### Task 9: The brainstorm and rail scenarios in their own files
**Depends on:** Task 6 (uses the kit's bsShowTalk, bsOpenDesignFromTab and the talk-aware bsRead)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-brainstorm-judge.mjs`, `scripts/cdp/scenarios-brainstorm-findings.mjs`, `scripts/cdp/scenarios-brainstorm-board-pick.mjs`, `scripts/cdp/scenarios-brainstorm-narrow.mjs`, `scripts/cdp/scenarios-brainstorm-builder.mjs`, `scripts/cdp/scenarios-brainstorm-review.mjs`, `scripts/cdp/scenarios-brainstorm-run.mjs`, `scripts/cdp/scenarios-proto-rail.mjs`, `scripts/cdp/scenarios-rail-brainstorm-initiative.mjs`

Goal: the same move as Task 8, in these files.
- The judge's wait and the judged question are read in the tab.
- The findings link opens the design in the center.
- Board pick:
  - The pick bar under a widened board works in the center's dialog, reached from the design's column or the tab's
    Boards chip.
  - `proto-rail`'s prototype slots work the same way.
- `brainstorm-narrow` checks the tab at its 360px minimum (the grip's Home key), not the center's stacked column.
- `rail-brainstorm-tab`:
  - Its width is the tab's own (`min(600, aria-valuemax)` on a fresh store), not 300.
  - Its timeline steps run outside the talk phase.
- `rail-tabs-split` keeps its tab order.
- The builder, review and run files only need the first open taken into account: the rail may now be open on
  Brainstorm.

Acceptance:
- `node --check` passes on each file.
- Task 6's `unknownScenarios` command, given every scenario these files define, prints `[]`.

### Task 10: The other scenarios a brainstorm's first open touches
**Depends on:** Task 6 (uses the kit's bsShowTalk and bsCloseRail)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-brainstorm-review.mjs`, `scripts/cdp/scenarios-conductor-kickoff.mjs`, `scripts/cdp/scenarios-chat-redesign.mjs`, `scripts/cdp/scenarios-run-start-choice.mjs`, `scripts/cdp/scenarios-palette-brainstorm-resume.mjs`, `scripts/cdp/scenarios-chat-verdict-handoff.mjs`, `scripts/cdp/scenarios-study-rail.mjs`

Goal: these scenarios attach a brainstorm while asserting Chat or the rail. The first open (decision 7) now puts the
rail on Brainstorm, wider than 300px. While it is shown, Chat's talk question and Confirm cards give way to the
pointer line. In each file:
- Read what it asserts.
- Where it needs Chat's card, put the rail on another tab or close it first.
- Where it needs the brainstorm's question, read it in the tab.
- Where it measures the rail, account for the Brainstorm tab's width.

`chat-brainstorm-review` keeps asserting the cards, with the rail off Brainstorm, and adds one step: the pointer line
shows while the rail is on Brainstorm. `conductor-kickoff`'s approve bar stays in the center after Review the design.
Leave a file that turns out not to be affected unchanged, and say so in the report.

Acceptance:
- `node --check` passes on each changed file.
- Task 6's `unknownScenarios` command, given `chat-brainstorm-review`, `chat-redesign`, `palette-brainstorm-resume`,
  `conductor-kickoff`, `chat-verdict-handoff`, `run-start-choice-brainstorm` and `study-rail`, prints `[]`.
