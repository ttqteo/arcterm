# Review the sidebar: close or keep each agent

**Spec:** `docs/superpowers/specs/2026-12-14-sidebar-review-design.md` (read its last section, "Decisions made at planning": numbered decisions D1–D18 below refer to it; where it differs from the lines above it, it stands)
**Verify:** `node scripts/verify.mjs ./pkg/sidebarreview ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sidebar-review app-bar-narrow surface-smoke`
**Prototype:** D:\work\arcterm\.superpowers\design\sidebar-review\project\B-review-page.dc.html

Decisions beyond the canvas: the Review button sits in the app bar, after the project / list-mode split button and only on
the Agent surface (spec "Starting it"). There is no header over the sidebar list, as the canvas draws one. The same
button reads **Back to review** while a review waits behind an agent the person opened (D2). Colors are `@theme`
tokens; the canvas's hex values are those tokens' Claude defaults.

The width: Task 1 lands the wire. Then Task 2 (wavesrv), Tasks 3 → 4 (frontend) and Task 5 (the scenario) run side by
side. Task 5 writes its scenario against the DOM contract below and Task 4 builds to it, so neither waits on the other.
Workers in an Arc run drive no CDP, so the scenario first runs in Final.

**DOM contract (Task 4 builds it, Task 5 drives it; keep these names):**
- The app bar's button is `[data-review-button]` with `aria-pressed`. Its text is `Review` or `Back to review`.
- The page is `[data-review-page]`, with:
  - the header line `[data-review-header-line]` and `[data-review-read-again]`;
  - the groups `[data-review-group="close|keep|reading|kept"]`, each holding `[data-review-group-count]`;
  - the Kept earlier head `[data-review-kept-toggle]` with `aria-expanded`;
  - the empty state `[data-review-empty]`.
- A row is `[data-review-row="<tab id>"]` with `data-review-pick="close|keep"`. It holds:
  - its title button `[data-review-open]`, which opens the agent;
  - `[data-review-title]`;
  - `[data-review-summary]`, carrying `data-faint` on the faint lines;
  - the switch `[data-review-switch="close"]` and `[data-review-switch="keep"]`, with `aria-pressed`;
  - a close error `[data-review-row-error]`.
- The footer is `[data-review-footer]`, holding:
  - `[data-review-footer-line]`;
  - one `[data-review-warning]` per busy pick;
  - `[data-review-cancel]` and `[data-review-close]`, the latter's text the button copy.
- The wire command names the RPC mock answers are `reviewsidebar` (a stream of `SidebarReviewResult`) and
  `reviewsidebarkeep`.

### Task 1: The wire: two wshrpc commands, their types, generated clients, the empty package
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshrpctypes_sidebarreview.go`, `pkg/wshrpc/wshserver/wshserver_sidebarreview.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/sidebarreview/doc.go`

Goal: the interface every other task builds on. Keep these names exactly.

- In `AgentCommands` (`wshrpctypes_agents.go`), with a one-line comment each:
  - `ReviewSidebarCommand(ctx context.Context, data CommandReviewSidebarData) chan RespOrErrorUnion[SidebarReviewResult]`
    streams one result per agent as it is known.
  - `ReviewSidebarKeepCommand(ctx context.Context, data CommandReviewSidebarKeepData) error` marks kept agents with
    their transcript size.
- New `wshrpctypes_sidebarreview.go`:
  - `SidebarReviewAgent{Id "id", TranscriptPath "transcriptpath", Harness "harness", Title "title", Project "project,omitempty", State "state" (idle|working|asking|asleep), AgeMs int64 "agems", Committed bool "committed,omitempty", Unread int "unread,omitempty"}`.
  - `CommandReviewSidebarData{Agents []SidebarReviewAgent "agents"}`.
  - `SidebarReviewResult{Id "id", Status "status", Summary "summary,omitempty", Suggest "suggest,omitempty" (close|keep), Error "error,omitempty"}`.
  - `CommandReviewSidebarKeepData{TranscriptPaths []string "transcriptpaths"}`.
  - Status consts `SidebarReview_Read = "read"`, `SidebarReview_Kept = "kept"`, `SidebarReview_Skipped = "skipped"`,
    `SidebarReview_Empty = "empty"`, `SidebarReview_Failed = "failed"`, each with its D11 meaning as a comment.
- `wshserver_sidebarreview.go`: both handlers, for now answering the error `sidebar review: not built yet`. The stream
  handler sends it on its channel and closes it. Task 2 replaces both bodies.
- `pkg/sidebarreview/doc.go`: the package clause and a doc comment (what the package does, per D9–D13). Verify names
  this package at every merge, and `go test` fails on a pattern whose directory is missing.
- Run `task generate`. Never hand-edit the three generated files.

Acceptance:
- `go vet ./pkg/wshrpc/... ./pkg/sidebarreview` is clean.
- After `task generate`, `RpcApi.ReviewSidebarCommand` returns `AsyncGenerator<SidebarReviewResult, void, boolean>`, and
  `SidebarReviewResult` and `SidebarReviewAgent` are global types in `gotypes.d.ts`.
- A second `task generate` leaves no diff.

### Task 2: wavesrv reads each agent with haiku: cache, kept marks, two at a time
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/sidebarreview/doc.go`, `pkg/sidebarreview/review.go`, `pkg/sidebarreview/review_test.go`, `pkg/sidebarreview/store.go`, `pkg/sidebarreview/store_test.go`, `pkg/sidebarreview/prompt.go`, `pkg/sidebarreview/prompt_test.go`, `pkg/wshrpc/wshserver/wshserver_sidebarreview.go`

Goal: the backend of the spec's "Reading each agent" and "Keep", by D9–D13 and D17. The package uses the wshrpc types
from Task 1 directly.

- `Review(ctx, agents []wshrpc.SidebarReviewAgent, run study.Runner, emit func(wshrpc.SidebarReviewResult))` answers,
  in input order, every agent that needs no call:
  - `empty`: no transcript path, or the file is missing.
  - `kept`: a kept mark at least as large as the current size, carrying the cached summary when one exists for that size.
  - `skipped`: harness not `claude`.
  - `read`: a cache hit for path and size.
  It then reads the rest on two worker goroutines, one `run` call each at a time (D12), emitting `read` or `failed` as
  each lands. Emits are serialized. Cancelling ctx drops the queued reads.
- Store (`store.go`): one file, `sidebar-review.json` in `wavebase.GetWaveDataDir()` (its path is a package var, so a test
  points it at a temp dir), shaped as in D9. It is loaded once, held in memory behind a mutex, and written atomically.
  Every write prunes entries untouched for 30 days. A read is cached only on success, keyed by the cleaned path and
  the size taken before the tail read. `Keep(paths []string) error` stats each path and marks its current size,
  rewriting an existing mark with a fresh date (D17). A path it cannot stat is skipped and named in the returned
  error; the rest are still marked.
- Prompt (`prompt.go`): `BuildPrompt(agent, msgs []agentsessions.PeekMessage) string` and a fixed system prompt, per
  D13 (12 messages from `agentsessions.ClaudeTailMessages`, and the facts). `ParseAnswer(text) (summary, suggest string, err error)`
  reads the tags case-insensitively, clips the summary to 300 characters, errors when there is no summary, and turns
  any suggestion other than `close` into `keep`.
- Handlers: `ReviewSidebarCommand` runs `Review` with `study.RunHeadless` in a goroutine under
  `panichandler.PanicHandler`, sends on a buffered channel with a `select` on `ctx.Done()` (a send never blocks once
  the page is gone), and closes the channel. When the review ends, it logs one line:
  `[sidebarreview] <n> agents: <k> kept, <c> cached, <r> read, <f> failed in <dur>`.
  `ReviewSidebarKeepCommand` calls `Keep`.

Acceptance: `go test ./pkg/sidebarreview -run 'TestReview|TestStore|TestBuildPrompt|TestParseAnswer'` passes, with
these tests (the runner is a stub; transcripts are temp files written in Claude's record shape):
- `TestReviewAnswersWithoutACallFirst`: empty, kept, skipped and cached agents are emitted before any read result, in
  input order.
- `TestReviewRunsAtMostTwoCalls`: 5 agents to read, and the stub sees at most 2 calls at once.
- `TestReviewCachesBySize`: a second review of an unchanged transcript makes no call. After a line is appended, it calls
  again.
- `TestReviewKeptUntilTheTranscriptGrows`: kept while the size is unchanged, read once the file grew. A kept answer
  carries the cached summary when there is one.
- `TestReviewFailedReadIsNotCached`: a stub error gives `failed` with its text, and the next review calls again.
- `TestReviewCancelDropsQueuedReads`: ctx cancelled after the first call starts, and no further call starts.
- `TestStorePrunesAfter30Days`, `TestStoreKeepNamesPathsItCannotStat`, `TestStoreKeepRefreshesAnOldMark`.
- `TestBuildPromptCarriesFactsAndMessages`, `TestParseAnswer` (table: both tags; lower case; no summary → error; a
  suggestion that is not close → keep; a summary clipped at 300).

### Task 3: The page's pure model
**Depends on:** Task 1 (uses the `SidebarReviewAgent` and `SidebarReviewResult` types it generates)
**Model:** sonnet
**Files:** `frontend/app/view/agents/reviewmodel.ts`, `frontend/app/view/agents/reviewmodel.test.ts`

Goal: everything the page decides, as pure functions (spec "Left to the builder", D4–D8, D11, D14, D15, D17). Task 4
relies on these exports:
- `type ReviewPick = "close" | "keep"`.
- `reviewRoster(agents: AgentVM[], o: { projectFilter: string; dismissed: ReadonlySet<string>; pendingIds: ReadonlySet<string> }): AgentVM[]`
  applies D6.
- `ruleSuggestion(agent: AgentVM, done: boolean): ReviewPick | null` applies D8. `done` is doneSuggestion's answer,
  which the caller computes.
- `reviewHarness(agent): string` applies D7.
- `reviewFacts(agent: AgentVM, unread: number, now: number): SidebarReviewAgent` gives state `asleep` when sleeping,
  and the age since the state began.
- `buildReview(input: { agents: AgentVM[]; reads: Record<string, SidebarReviewResult>; rules: Record<string, ReviewPick | null>; flips: Record<string, ReviewPick>; closeErrors: Record<string, string>; now: number }): ReviewView`.
  - `ReviewView` has `groups: { close: ReviewRow[]; keep: ReviewRow[]; reading: ReviewRow[]; kept: ReviewRow[] }`,
    `header: string`, `footer: { count: number; text: string; button: string }`, `warnings: string[]`,
    `closeIds: string[]` and `keepPaths: string[]`.
  - `ReviewRow` carries `id`, `title`, `meta` (`project · state · age`), `glyph` (`idle` | `working` | `asking`),
    `summary`, `summaryFaint` (true for the skipped, empty and bare-kept lines), `suggestion`, `pick` and `error?`.
  - Placement: a kept row goes to `kept`, with its pick defaulting to keep and its switch live (D17). A row with an
    answer goes to the group of its suggestion: the rule, else haiku's, else keep. A row with no answer yet goes to its
    rule's group with `Reading…` when a rule decides, and to `reading` otherwise. The copy follows the spec and
    D11/D15: `Could not read this agent.`, `No summary: only Claude agents are read for now.` (no read is ever waited
    on for those, so they never sit in `reading`), `No conversation yet.` and `Kept earlier.`.
  - `keepPaths` follows D17.
- `closeOutcome(closeIds: string[], errors: ReadonlyMap<string, string>): { closed: string[]; failed: Record<string, string>; leave: boolean }`
  applies D14: the page leaves only when no close failed.

Acceptance: `npx vitest run frontend/app/view/agents/reviewmodel.test.ts` passes, covering:
- Roster:
  - Terminals, `kind: "background"`, `runId` set, ended-worker and final-stage ids, pending launches and dismissed
    agents are out.
  - Asleep agents and Background-lane agents are in.
  - The project filter narrows the roster.
- Rules: asking → keep; working → keep; asleep asking → keep; idle with done → close; asleep → null.
- Placement: each group above, including:
  - a rule-decided row still `Reading…`;
  - a codex row that never sits in `reading`;
  - a kept row with and without a cached summary;
  - a kept row flipped to Close, which is in `closeIds`.
- Picks: a flip overrides the suggestion and the row stays in its suggestion's group. An untouched row follows a changed
  suggestion.
- Copy:
  - the header with and without kept rows (`6 of 7 read · 2 skipped, kept earlier`);
  - the footer for 0, 1 and N (`Nothing will close.` / `Close nothing`, `Close 1 agent`, `Close 4 agents`, and the
    singular and plural sentences);
  - both warnings (`<title> is still working and will be stopped.`, `<title> is asking you; its question will be
    dropped.`).
- `keepPaths`: read, kept and skipped Keep rows are in. Still-reading and failed Keep rows are out unless flipped to
  Keep. Rows with no transcript path are out. `closeIds` holds only Close rows.
- `closeOutcome`: with no error, `leave` is true and every id is closed. With one error, `leave` is false and that id
  is failed with its message.

### Task 4: The review page, its store, the Review button, Close N, Esc, the binding and the changelog line
**Depends on:** Task 3 (uses `reviewmodel.ts`'s exports), Task 1 (uses `RpcApi.ReviewSidebarCommand` and `ReviewSidebarKeepCommand`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/reviewstore.ts`, `frontend/app/view/agents/reviewstore.test.ts`, `frontend/app/view/agents/reviewpage.tsx`, `frontend/app/view/agents/reviewbutton.tsx`, `frontend/app/view/agents/agentcenter.ts`, `frontend/app/view/agents/agentcenter.test.ts`, `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/cockpit/app-bar.tsx`, `frontend/app/view/agents/agentactions.ts`, `frontend/app/view/agents/agentactions.test.ts`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `docs/keyboard-shortcuts.md`, `CHANGELOG.md`

Goal: the spec's page, by D1–D5, D14, D17 and D18, built to the DOM contract above, styled after the canvas and
DESIGN.md (tokens only), with the spec's Motion section.

- `agentcenter.ts`: `CenterMode` gains `"review"` (with its line in the header comment). `agentsurface.tsx`
  `AgentCenterPane` draws `<ReviewPage model={model} />` for it.
- `reviewstore.ts`:
  - `reviewSessionAtom` (null when no review is open) holds the row ids, reads, flips, close errors and the running
    stream.
  - `openReview(model)` starts a session (snapshot `reviewRoster`, centre `"review"`, start the stream), or with one
    open just shows the page again.
  - `readAgain(model)` adds roster agents not yet on the page, drops failed answers, cancels the running stream with
    `gen.return()` and streams every row again.
  - `cancelReview()` ends the session with no marks and leaves the centre.
  - `closeReviewed(model)`, per D14:
    1. sends `ReviewSidebarKeepCommand` with `keepPaths`; a failure is `console.error`ed and does not stop the closes;
    2. runs `closeSessionsEach` on `closeIds`;
    3. records `closeOutcome` in the session.
    The page then lets the closed rows fold and ends the session when `leave` is true. With a failed close it stays,
    and the failed rows keep their error line.
  - `Close nothing` writes the marks and ends the session.
  - The stream is `RpcApi.ReviewSidebarCommand` with a timeout of ⌈rows/2⌉ × 60 s + 60 s. Each result lands in
    `reads`. A stream error marks every unanswered row `failed` with its message and is `console.error`ed.
  - The rules are computed with doneSuggestion's inputs, as D8 lists them.
- `agentactions.ts`: `closeSessionsEach(vms: ClosingVM[], why: string): Promise<Map<string, string>>` closes each
  through `closeTabLogged` in turn, carries on past a failure, notes only the closed ones on the reopen stack
  (`noteClosed`), and returns the error message per failed id.
- `reviewpage.tsx` follows the DOM contract:
  - Kept earlier is folded and opens on its head.
  - Clicking `[data-review-open]` opens the agent with `selectAgentRow(model, id, true)`; the session stays.
  - A row's title dims to `secondary` while its pick is Close.
  - Motion is as the spec says: the summary fades in on the Fluid ease at `durMicro`, a row moves on the `layout`
    spring, and closed rows and Kept earlier fold on `springReveal`. The page leaves once the closed rows' fold ends.
    Reduced motion shows every end state at once.
- `reviewbutton.tsx`, mounted in `app-bar.tsx` after the `data-bar-split` div, only on the Agent surface. It reads
  `Review` or `Back to review` (D2), takes `aria-pressed` and `surface-selected` while the page shows, and closes the
  page as Cancel does when pressed again.
- `bindings.ts`:
  - Esc on the review page runs `cancelReview()` (the `agent:leave-center` binding, or one beside it that never fires
    with it).
  - The new keyless global binding `agent:review` "Review the sidebar" (D18).
  - Update `docs/keyboard-shortcuts.md` for both, as it lists Escape's row and the keyless bindings.
- `CHANGELOG.md`: one `Added` line in the top Unreleased section, written for the person: what Review does, Close/Keep
  per agent, and where the button is. It ends `<!-- try: agent:review --> <!-- big --> <!-- shot: none -->` (D16).

Acceptance:
- `npx vitest run frontend/app/view/agents/agentcenter.test.ts frontend/app/view/agents/reviewstore.test.ts frontend/app/view/agents/agentactions.test.ts frontend/app/store/keybindings/bindings.test.ts frontend/app/cockpit/whatsnew.test.ts`
  passes, with new cases:
  - `agentcenter.test.ts`: leaving the centre from `"review"` goes back to the terminal.
  - `reviewstore.test.ts` (with `RpcApi` and `closeSessionsEach` mocked):
    - the keep command goes out before the first close, with `keepPaths`;
    - a failed keep command still lets the closes run;
    - a failed close leaves the session open with that row's error;
    - `cancelReview` sends no keep command;
    - opening an agent (`showTerminal`) keeps the session.
  - `agentactions.test.ts` (with `closeTabLogged` and `noteClosed` mocked): `closeSessionsEach` carries on past a
    failed close, returns its error by id, and notes only the closed ones.
  - `bindings.test.ts`:
    - Esc with the centre on `"review"` runs the review's cancel (the session is null afterwards), and no other Escape
      binding claims it;
    - `agent:review` lands on Agent and opens the page.
- `task check:ts` is clean.
- In Final, scenario `sidebar-review` (Task 5) shows each view and interaction this task builds, by its steps 1–10
  (Task 5 lists them). Scenario `app-bar-narrow` still passes with the new button: no part of the bar spills past a
  1000 px window, and the left side stays on one line.

### Task 5: Scenario `sidebar-review`, the guide and the hand checks
**Depends on:** Task 1 (its RPC mock answers the `reviewsidebar` stream with the `SidebarReviewResult` shape Task 1 fixes)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-sidebar-review.mjs`, `scripts/cdp/scenarios.mjs`, `docs/guide/agent.md`, `docs/hand-checks.md`

Goal: the run's only live check of the page, written against the DOM contract above (Task 4 builds it beside this
task), plus the user guide. An agent started by an Arc run drives no CDP, so Final runs the scenario first.

- The scenario goes in a new file, after `scripts/cdp/scenarios-chat-suggest-card.mjs`'s pattern (`export default
  function (kit)`, registered in `scenarios.mjs` with `CR_KIT`):
  - A fixture roster (`agent-page-fixtures.mjs` `setRoster`) over real fixture tabs (`tabFixtures` `makeTab`), so the
    closes really close tabs. It is shaped like the board's:
    - three idle Claude agents suggested Close: one by the rule (committed, read, unread 0) and two by haiku;
    - an idle Claude agent haiku keeps;
    - an asking agent and a working agent;
    - an idle Claude agent held in Still reading;
    - two Claude agents kept earlier: one with a cached summary, one without;
    - a codex agent, and a Claude agent with no transcript;
    - a plain terminal and a run session (`runId`), both of which must not show;
    - for step 10, a row whose id is no tab: `CloseTab` answers `tab … not found in workspace`, so its close fails.
  - An RPC mock (`setMockRpcClient`) answers `reviewsidebar` with a scripted async stream, one answer held until a
    step releases it, and records `reviewsidebarkeep`. No haiku call is ever made.
  - Each step has a screenshot and names its checks with `checks()`.
- Steps:
  1. Opening Review (`[data-review-button]`) shows `[data-review-page]`. Its checks:
     - the rows sit in the right groups, with the right counts;
     - the terminal and the run session are absent;
     - the header line reads `6 of 7 read · 2 skipped, kept earlier`;
     - Kept earlier is folded, with count 2;
     - the held row sits in Still reading with `Reading…`;
     - the codex row's summary is `No summary: only Claude agents are read for now.` and the no-transcript row's is
       `No conversation yet.`, both `data-faint`;
     - the footer reads `Close 3 agents`;
     - the button is pressed.
  2. Flipping the working agent to Close, while the held row still reads, shows:
     - `<title> is still working and will be stopped.`;
     - `Close 4 agents`;
     - its title dimmed.
     This is the Prototype board's step (`B-review-page`). It calls
     `h.whatsnewShot("sidebar-review", { selector: "[data-review-page]" })`.
  3. Releasing the held answer moves that row into its group with its summary, and the header reads `7 of 7 read`.
  4. Kept earlier opens on its head. The row without a cached summary reads `Kept earlier.` (faint).
  5. `[data-review-open]` on a row opens that agent, and the button reads `Back to review`. Pressing it brings the page
     back with the step 2 flip kept.
  6. Close N:
     - `reviewsidebarkeep` got exactly the D17 paths: no still-reading or failed row unless flipped;
     - the closed fixture tabs are gone from wavesrv's workspace and the kept ones remain;
     - the page has left.
  7. Reopened, Esc closes the page and sends no keep command.
  8. With the project filter on a project with no agents, the page shows `[data-review-empty]` `No agents to review.`.
  9. A scripted failed read shows `Could not read this agent.` on Keep. Read again streams again (the mock counts 2
     calls), and the row reads.
  10. With the ghost row and one real fixture tab set to Close, Close N closes the real tab. The ghost row stays with
      `[data-review-row-error]` and the page stays.
- Teardown: the roster, the mock, the fixture tabs, the project filter, and the review session cancelled.
- `docs/guide/agent.md`: a short `### Review the sidebar` subsection under `## Sidebar`, in the guide's Vietnamese.
- `docs/hand-checks.md`: one `- [ ] (arcterm) …` line for the motions no step watches frame by frame:
  - the summary fade-in;
  - a row moving to its group;
  - the closed rows' fold before the page leaves;
  - the Kept earlier fold;
  - the same with reduced motion.
  AGENTS.md has a run's agent leave a motion it cannot watch there. The steps above assert each end state.

Acceptance:
- `node --check scripts/cdp/scenarios-sidebar-review.mjs` passes, and so does
  `node -e "import('./scripts/cdp/scenarios.mjs').then(({ SCENARIOS }) => process.exit(SCENARIOS.filter((s) => s.name === 'sidebar-review').length === 1 ? 0 : 1))"`
  (the scenario loads, and exactly one has its name).
- Final check, not run by the worker: `node scripts/cdp/final-verify.mjs sidebar-review` runs steps 1–10 with every
  check passing.
