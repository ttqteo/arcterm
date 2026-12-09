# Large answers, Final round 1: bring the failing scenario steps up to the base

**Effort:** effort:8f41bb36-176f-475a-8ea4-78d8c892bc52
**Spec:** `docs/superpowers/specs/2026-12-09-large-launch-answers-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/council/... ./pkg/storage/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-ref-badges chat-council rail-council-tab agent-chat run-sheet-done palette-goal`

The Final of round 1 failed 9 of 134 steps (shots: `%LOCALAPPDATA%/dev.arc.app/data/final-shots/c1f1f074-a39f-4bfb-a634-5c99b490b832/1/cdp-shots/shots.json`).
None reads anything this run changed: each step's expectation predates a later change on the base, and no Final had run
these scenarios since (agent-chat last 11-25, chat-ref-badges 11-17, rail-council-tab never). Each task brings its steps
up to what the app now does, keeping what each step proves. A step's own claim is changed only where the base changed the
product on purpose (named below); never loosen a check to make it pass. No CHANGELOG line (nothing a user sees changes).
An Arc-run agent runs no CDP: read the step, the component and the recorded detail in `shots.json` to see what the app
drew, and fix from that.

### Task 1: rail-council-tab step 1 allows the Study tab after Council
**Depends on:** none
**Files:** `scripts/cdp/scenarios-rail-council.mjs`
Recorded: `tabs1` = `["overview","tree","changes","council","study"]`, label and dot right. The Study tab (42321bb39,
12-09, `visibleTabs` in `frontend/app/view/agents/agentrailtabs.ts`) is pushed after Council by design, and the fixture
agent is one English study mode covers. Keep the claim that Council comes after every tab it used to follow: assert
Council is last among the tabs other than `study`, and, when `study` shows, that it is the only tab after Council. Reword
the step's title to say so ("after the others, Study aside").
Acceptance: the step's check reads the order above as a pass and `["overview","council","tree"]` as a fail (a small
pure helper in the file, or the check written so both cases are evident); `node --check scripts/cdp/scenarios-rail-council.mjs`.

### Task 2: agent-chat and chat-ref-badges read the @ mention key with its machine part, and agent-chat 13 and 14b read today's app
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`
- **Mention keys (agent-chat 86, 87; chat-ref-badges 6, 7a, 7b).** Since 205e7d00f (12-05) a ref row's key is
  `ref:<kind>:<machine>:<id>` (`frontend/app/view/agents/filemention.tsx` rowKey), `ref:agent::<id>` for a local agent.
  The steps build `ref:agent:${id}`, `ref:effort:${ctx.effortId}`, `ref:session:${CRB_SESSION_ID}` and slice the id
  after `"ref:agent:"` (86's `picked86` came out `":c6083fb4-…"`, so its `want86` was `agent::c6083fb `). Add one helper
  near the scenario helpers, `refKey(kind, id, machine = "")`, and one that parses a key back to `{ kind, machine, id }`;
  use them at every site (grep `ref:agent:`, `ref:effort:`, `ref:session:` in the file, lines ~49957-50005 and
  ~53580-53650). Prefix selectors `^="ref:agent:"` stay right. The recorded details show the rows, badges and written
  text are otherwise what the steps want.
- **agent-chat 13.** Recorded empty text "Starting Claude Code…Setting up a new conversation in arcterm". Since b6669910b
  (12-07) `chatEmpty` reads an idle agent with no transcript whose process started after its `idleSince` as relaunching
  (`relaunching` in `frontend/app/view/agents/chatempty.ts`). The fixture's `bare` row (`acRoster`, ~line 46000) stamps
  `idleSince: now - 60_000` before the bare tab's shell starts, so the fixture reads as a relaunch. Give `bare` an
  `idleSince` after its block's `shellprocstartts` for step 13 (read the block's runtime status, or set the roster for
  step 13 once the shell is up), so the step again shows the ready state it claims. Do not change `chatempty.ts`.
- **agent-chat 14b.** Recorded `switchF: false`, every field null. Since 7095de326 (11-30) the focused agent's cell in a
  split draws its `AgentHeader` as the bar (`data-agent-header-in-cell`, `agentsurface.tsx` ~1242), whose Chat | Terminal
  view switch carries `data-chat-view-asleep` (`agentheader.tsx` ~1152), and only the other cells draw `GridCellBar`
  with `ChatSwitch` (`data-agent-chat-switch`). The step looks only in `[data-agent-cell-bar]`. Read each agent's switch
  from whichever bar its cell draws (header-in-cell or cell bar), keeping every claim: F's is drawn, Chat selected, both
  buttons disabled, opacity in (0.35, 0.45), A's not marked asleep. If the in-cell header's switch for an asleep agent is
  not dimmed or not disabled, that is a product defect: fix it in `agentheader.tsx` to match `ChatSwitch`
  (`chatswitch.tsx`), and add that file to this task's commit.
Acceptance: `node --check scripts/cdp/scenarios.mjs`; the helpers parse `ref:agent::abc`, `ref:agent:host:abc` and
`ref:effort::id` (a few asserts in a throwaway node run are enough, nothing committed); grep finds no `"ref:agent:" .length`
slice or `` `ref:<kind>:${`` built by hand left in the file.

### Task 3: agent-chat 23 sends `/model` and the cell flips to Terminal again
**Depends on:** Task 2 (same file, `scripts/cdp/scenarios.mjs`; run after it so the two never conflict)
**Files:** `scripts/cdp/scenarios.mjs`, `frontend/app/view/agents/chatcomposer.tsx`, `frontend/app/view/agents/slashmenu.tsx`, `frontend/app/view/agents/slashcommands.ts`, `frontend/app/view/agents/slashcommands.test.ts`
(The four product files only if the cause is in the product; `chatcomposer.tsx` is where `opensTui` decides the flip.)
Recorded: the menu part passes (live list, `/compact` picked, no disk fetch); after typing `/model` with the menu open
and Enter, nothing was sent (`sentModel: []`), the cell stayed on Chat. `/model` is in `TUI_NAMES`, so `opensTui` holds.
Find what Enter now does with the menu open on `/model` when the session's live list (the step's mock) does not list
`model`: since abe7f9e99 (12-02, the command badge) and 8540a48c3 (a pick runs an In Chat command), Enter may pick or
pill the row instead of sending, or the menu may swallow Enter with no row. Decide from the code which is the intended
behavior today:
- if the app is right (a built-in typed in full is pilled or picked first, then a second Enter sends), make the step do
  what a person does (the second Enter) and keep its claims: `["/model", "\r"]` reaches the block and the cell flips;
- if the app is wrong (a built-in TUI command typed in full and sent no longer reaches Claude Code), fix it in the
  composer or `slashcommands.ts` with a unit test in `slashcommands.test.ts` (or the composer's pure helper test) for
  Enter on a full built-in name the live list lacks.
Record which one it was and why in the task report.
Acceptance: `node --check scripts/cdp/scenarios.mjs`; with a product fix, its unit test passes
(`npx vitest run frontend/app/view/agents/slashcommands.test.ts`).
Final scenario step: agent-chat step 23 (unchanged claim) shows it.
