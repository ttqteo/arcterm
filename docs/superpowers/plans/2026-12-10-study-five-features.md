# Study: five more features

Builds English-first meanings, adding words (Words tab box, Chat's `w`, Quick translate), the monthly test, the study
agent and the first-time tour on the Study surface. Task 1 lands every wire type, stub and the surface skeleton so the
rest run side by side. Read the spec's "Builder's decisions" section first: it fixes the wire shapes, the test's
scoring, the study agent's mark and the tour's targets.

Workers: follow `AGENTS.md` (no hand-edits of generated files: change `pkg/wshrpc/wshrpctypes_study.go` and run
`task generate`; colors from `@theme` tokens; testable logic in a pure `foo.ts` with `foo.test.ts`; lint/format only
the paths you touched; never prettier on `scripts/*.mjs`). Go tests on Windows: prefix with
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. A scenario never opens a real agent and never calls a model:
stub the RPCs in the page as `scripts/cdp/scenarios-study-surface.mjs` does (`installMock`). Do not edit
`CHANGELOG.md` or `docs/hand-checks.md`: Task 10 writes them.

**Spec:** `docs/superpowers/specs/2026-12-10-study-five-features-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-surface-words study-words-add study-chat-add study-test study-agent study-tour study-surface-overview study-surface-tips study-toggle study-rail`

### Task 1: Wire types, stubs and the Study surface skeleton
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_study.go`, `pkg/wshrpc/wshserver/wshserver_study.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/study/service.go`, `pkg/study/wordadd.go`, `pkg/study/monthtest.go`, `pkg/study/headless.go`, `pkg/study/practice_test.go`, `pkg/study/service_test.go`, `pkg/study/daily.go`, `pkg/study/daily_test.go`, `pkg/study/words.go`
**Files:** `frontend/app/view/study/studysurface.tsx`, `frontend/app/view/study/studysurfacestore.ts`, `frontend/app/view/study/studytestview.tsx`, `frontend/app/view/study/studyagent.ts`, `frontend/app/view/study/studytourview.tsx`, `frontend/app/view/study/studytourstore.ts`, `frontend/app/view/study/studyaddword.ts`, `frontend/app/view/study/studyaddword.test.ts`, `frontend/app/view/study/studytoday.ts`, `frontend/app/view/study/studytoday.test.ts`, `frontend/app/view/study/studywordsview.tsx`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `frontend/app/view/agents/cockpitshell.tsx`, `frontend/app/view/jarvis/address.ts`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-study-surface.mjs`, `scripts/cdp/scenarios-study-rail.mjs`, `scripts/cdp/scenarios-study-words-add.mjs`, `scripts/cdp/scenarios-study-chat-add.mjs`, `scripts/cdp/scenarios-study-test.mjs`, `scripts/cdp/scenarios-study-agent.mjs`, `scripts/cdp/scenarios-study-tour.mjs`

The interface every other task builds on. Behaviour stays as today except where stated.

Wire (`wshrpctypes_study.go`, then `task generate`):
- `StudyWord` gains `Def string json:"def,omitempty"` and `Syn string json:"syn,omitempty"`; `StudyDailyWord` gains `Def`.
- `StudySource_Hand = "hand"`, `StudySource_Chat = "chat"`; `StudyPart_Test = "test"`.
- `StudyWordAddCommand` now returns `*CommandStudyWordAddRtnData{Word StudyWordEntry json:"word"; Existed bool json:"existed,omitempty"}`.
- `StudyState.TestDue bool json:"testdue,omitempty"`; `StudyOverview.Tests []StudyTestResult json:"tests,omitempty"`.
- Test types: `StudyCefr_A2/B1/B2/C1` (`"A2"`…); `StudyTestState_InProgress = "in-progress"`, `StudyTestState_Done = "done"` (no file reads as state `""`); `StudyTestQuestion{Question string; Choices []string; Answer int; Picked int}` (`Answer` -1 to the cockpit before submit, `Picked` -1 when unanswered); `StudyTestPart{Text string; Questions []StudyTestQuestion}`; `StudyTestResult{Month, Writing, Reading, Listening, Overall string (CEFR); ReadingRight, ReadingTotal, ListeningRight, ListeningTotal int; Rubric []string; WorkOn []string; Level string; Suggest string; Submitted int64}`; `StudyTest{Month, State string; Started int64; WritingPrompt, Writing string; Reading, Listening *StudyTestPart; Result *StudyTestResult}`; `CommandStudyTestSaveData{Writing string; Reading []int; Listening []int}`. Lowercase json names.
- RPCs on `StudyCommands`: `StudyTestCommand(ctx) (*StudyTest, error)`, `StudyTestStartCommand(ctx) (*StudyTest, error)`, `StudyTestSaveCommand(ctx, CommandStudyTestSaveData) (*StudyTest, error)`, `StudyTestSubmitCommand(ctx, CommandStudyTestSaveData) (*StudyTest, error)`, glued in `wshserver_study.go` through `studyDo`.

Go (`pkg/study`):
- `headless.go`: `execHeadless(ctx, model, system, prompt)`; `RunHeadless` stays haiku; add `RunHeadlessSonnet Runner` (model `sonnet`, effort `medium`, 3-minute timeout, the same two slots). Update `practice_test.go`'s stubs.
- `service.go`: `Config` gains `RunSonnet Runner` and `StudyAgent func(blockId string) bool` (nil reads as false); `Service` keeps them (`runSonnet`, `studyAgent`), plus `words wordsBg` (type declared in `wordadd.go`, an empty struct with a mutex for now) and `testMu sync.Mutex`. Export `const StudyAgentEnv = "ARC_STUDY_AGENT"`. Move `Words` and `WordAdd` out of `service.go` into the new `wordadd.go` unchanged except: `WordAdd` returns `(wshrpc.CommandStudyWordAddRtnData, error)` with `Existed` true when the word was already in the notebook, and accepts sources `hand` and `chat` (stored like `reply` for now). Fix the callers in `service_test.go` (its "chat is refused" case becomes an unknown source such as `"nope"`) and `daily_test.go`.
- `words.go`: `const TagYouAdded = "you added"`. `daily.go`: `waitFunc` never makes a word tagged "you added" wait (a hand or Chat word goes straight to review on its due day); a `daily_test.go` case.
- `monthtest.go`: `Test`, `TestStart`, `TestSave`, `TestSubmit` methods on `*Service` with the RPC shapes, each returning `errors.New("study: the monthly test is not built yet")`.
- `wshserver_study.go`: wire `RunSonnet: study.RunHeadlessSonnet` and `StudyAgent`: read the block (`wstore`) and report whether its meta `cmd:env` map has `ARC_STUDY_AGENT` = `"1"`; a missing block or read error is false and logged once per call with `[study]`.

Frontend:
- `studysurfacestore.ts`: `StudyTab` adds `"test"`; `address.ts`'s study tab union adds `"test"` and parses `study:test`.
- `studysurface.tsx`: tabs Overview, Words, Tips, **Test** (fourth, `data-study-tab-btn="test"`, header line "A rough level check, once a month") rendering `<StudyTestView />`; a header button **New study agent** with `data-study-new-agent` calling `startStudyAgent(model)`; `<StudyTour />` mounted inside the surface. `StudySurface` takes `model: AgentsViewModel` (`cockpitshell.tsx` passes it).
- Stubs that later tasks own: `studytestview.tsx` (`StudyTestView`, renders a muted "The monthly test is coming." line), `studyagent.ts` (`export const STUDY_AGENT_ENV = "ARC_STUDY_AGENT"`; `startStudyAgent(model: AgentsViewModel): Promise<string | null>` that pushes an info toast "Not built yet" and resolves null), `studytourview.tsx` (`StudyTour`, returns null).
- `studytoday.ts`: `studyTabDot` is also true when `state.testdue`; test in `studytoday.test.ts`.
- `studyaddword.ts` (whole, used by Tasks 5 and 6): `MAX_ADD_WORDS = 6`; pure `checkAddWord(text)` → the trimmed word or the refusal line "Pick a word or a short phrase (6 words at most)"; `addStudyWord({word, sentence, source})` calls `StudyWordAddCommand` and toasts: added ("Added “X” to your words. Its meaning comes in a moment."), already there ("“X” is already in your words."), refused or failed (the reason); returns `"added" | "existed" | "refused" | "failed"`. Tests in `studyaddword.test.ts` (7 words refused and no call, empty refused, existed toast, failed toast).
- Keys (`bindings.ts`): `buildStudyBindings` gains an optional `vi: () => boolean` handler on `v` ("Show the Vietnamese", `paletteHidden`; a missing handler lets the key pass); `studywordsview.tsx` passes a handler that returns false for now (Task 5 fills it). Add `buildStudyTourBindings({next, back, close})` beside `buildJarvisTourBindings`, the same four keys gated on `studyTourAtom` (new `studytourstore.ts`: `studyTourAtom = atom<number | null>(null)`, the step index, null when closed). Update `bindings.test.ts`'s exact study-key list and add a study-tour-bindings block like the Jarvis one.
- Existing scenarios: `study-surface-overview` (`scenarios-study-surface.mjs` ~L838) expects the tabs `overview,words,tips,test`; `study-rail`'s `studywordadd` mock (`scenarios-study-rail.mjs` ~L523) answers `{word: {...}, existed: false}`; `study-rail` gets a step where a state with only `testdue` true lights the Study tab's dot (`[data-study-sub-dot]` or the strip's dot), shot.
- Scenarios: create the five `scripts/cdp/scenarios-study-*.mjs` files listed above, each `export default function (kit) { return []; }` with a header comment naming the task that fills it and its scenario name (`study-words-add`, `study-chat-add`, `study-test`, `study-agent`, `study-tour`), and register them in `scripts/cdp/scenarios.mjs` beside the other study imports.

Acceptance: `task generate` leaves the generated files matching the Go types; `go test ./pkg/study -run 'TestServiceWordAdd|TestPractice|TestDaily'` passes (with the Windows prefix); `npx vitest run frontend/app/view/study/studytoday.test.ts frontend/app/view/study/studyaddword.test.ts frontend/app/store/keybindings/bindings.test.ts` passes, including a case where `testdue` alone lights the dot; `task check:ts` is clean; the `study-surface-tips` scenario still reaches Tips as the third tab, `study-surface-overview` passes with four tabs, and `study-rail` passes with its testdue dot step.

### Task 2: English definitions for the 450 list words
**Depends on:** Task 1 (uses `StudyWord.Def/Syn` and `StudyDailyWord.Def`)
**Model:** sonnet
**Files:** `pkg/study/decks/office.json`, `pkg/study/decks/academic.json`, `pkg/study/decks/interview.json`, `pkg/study/decks.go`, `pkg/study/decks_test.go`, `pkg/study/daily.go`, `pkg/study/daily_test.go`

Give every word of the three lists a `def` (a learner's-dictionary definition: plain words, at most ~14 words, no word
of the same family as the headword) and a `syn` (one close word or short phrase, not the headword). Write them
yourself in the JSON files (a script over the lists that you then fill is fine); read back a sample of 30 across the
three lists against their `sentence` and fix any that do not fit the sense used there; say in your report which you
sampled. `DeckWord` gains `Def`, `Syn`; `daily.go` copies them into the `StudyWord` it adds (line ~152) and sets
`StudyDailyWord.Def` from the notebook entry (~246). Update the `decks.go` header comment's schema.

Acceptance: `TestDecksWellFormed` also fails on a word with an empty `def` or `syn`, a `syn` equal to the word, or a
`def` that contains the word itself (case aside) and passes on the files; a `daily_test.go` case shows a list word
added to the notebook carries its `def`/`syn` and today's daily word its `def`. `go test ./pkg/study -run 'TestDecks|TestDaily'` passes.

### Task 3: Definitions in the word pipeline: WORD line, add-with-fill, backfill
**Depends on:** Task 1 (uses `wordadd.go`, `wordsBg`, the `hand`/`chat` sources and `CommandStudyWordAddRtnData`)
**Model:** sonnet
**Files:** `pkg/study/prompts.go`, `pkg/study/prompts_test.go`, `pkg/study/parse.go`, `pkg/study/parse_test.go`, `pkg/study/wordadd.go`, `pkg/study/wordadd_test.go`, `pkg/study/define.go`, `pkg/study/define_test.go`, `pkg/study/words.go`, `pkg/study/words_test.go`

- WORD line becomes `WORD: word | short English definition | one close word | meaning in Vietnamese | part of speech | IPA | sentence` in both the reading and reply prompts; `parseWordLine` fills `Def`/`Syn`, and still reads the old 5-field line (no def) so an older model answer parses. The rule that tells them apart: a line is the new form when it has at least 7 parts and part 6 (index 5) `looksLikeIPA`, its sentence being parts 7 onward joined with `|`; otherwise it is read as the old form exactly as today (its sentence may hold `|`). Test both, including an old line whose sentence holds `|`.
- `words.go`: `fill` also fills `Def`/`Syn`; a vault function that adds a `hand`/`chat` word: tag `TagYouAdded` (Task 1 declared it and made `waitFunc` never hold such a word back), due from the start of the next local day; a vault function that saves the fields a fill returned onto an existing word without overwriting fields the person or an earlier fill set, except an empty one.
- `define.go`: the haiku prompts and parsers for (a) one word with its optional sentence → def, syn, vi, pos, ipa (the sentence picks the sense) and (b) a batch of up to 20 words → def, syn, vi for each, matched back by word; unknown or missing lines are skipped.
- `wordadd.go`: `WordAdd` normalises the word, refuses more than 6 whitespace-separated words with "Pick a word or a short phrase (6 words at most)", answers `Existed: true` with the existing entry and changes nothing for a word already in the notebook, saves a new word at once (hand/chat via the new vault function, lookup as today), emits `words`, then runs the single-word fill in the background (detached context, the Service's `run`), saving the result and emitting `words` again; a failed fill is logged with `[study]` and leaves the word for the backfill. `Words()` starts the backfill (spec decisions: batches of 20, one at a time, a failed batch ends it, the next start no sooner than 10 minutes after a failure; at most one running, tracked in `wordsBg`).

Acceptance (stubbed `Runner`, no real model): `go test ./pkg/study -run 'TestParseWord|TestBuildCall|TestWordAdd|TestDefine|TestBackfill|TestWords'` passes, covering the 7-field and old 5-field WORD lines; the 6-word refusal; an existing word answered `Existed` with no second call; a `hand` word tagged "you added", not waiting, due tomorrow; the fill saved and a failed fill leaving `def` empty; a backfill of 45 words making 3 calls in order and stopping after a failed batch; a sense-dependent fill prompt containing the sentence.

### Task 4: The study agent
**Depends on:** Task 1 (uses `Config.StudyAgent`, `StudyAgentEnv` and the `studyagent.ts` stub)
**Model:** sonnet
**Files:** `pkg/study/service.go`, `pkg/study/studyagent_test.go`, `frontend/app/view/study/studyagent.ts`, `frontend/app/view/study/studyagent.test.ts`, `frontend/app/view/study/studytoggle.ts`, `frontend/app/view/study/studytoggle.test.ts`, `frontend/app/view/study/studytogglechip.tsx`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/palette-commands.ts`, `frontend/app/cockpit/palette-commands.test.ts`, `scripts/cdp/scenarios-study-agent.mjs`

- Go: in `Prompt`, `HookBegin` and `NoteAsk`, a block the `StudyAgent` func marks is treated as English-only on (context line, pending note, the call, the headless fallback) while the toggle is off; the func is asked only when the toggle is off. Its messages count as any agent's. No `off` mark line for it.
- `studyagent.ts`: `startStudyAgent(model)` launches through `launchAgent` (as `sessionideaslaunch.ts` does): runtime claude, `--model sonnet`, No folder (`EnsureNoFolderCommand`), label "English tutor", `env: { ARC_STUDY_AGENT: "1" }`, and a first message from a pure `tutorPrompt()` that makes it the person's English tutor: greet, ask one easy question about their work or day, keep to the level the study context line names, correct gently, and run the `/study` skill when they paste a text. One launch at a time; a failure toasts why and resolves null. A DEV hook (`__waveStudyAgentLaunch.setHook/launches/clear`, as `sessionideaslaunch.ts`) records the launch instead of opening an agent, for the scenario.
- `studytoggle.ts`: `StudyAgentFacts` gains `blockId?: string` (the agent rows already carry it) and `study?: boolean`; `englishOnlyFor` is true for a study agent whatever the toggle; `studyToggleView` gets a study-agent view: a fixed pill "English · tutor" whose tip says it is always on for this agent. `studytogglechip.tsx` reads `study` from the block's `cmd:env` (the block's meta atom by `agent.blockId`) and draws that pill without a click.
- Palette: a chordless extra `cmd:new-study-agent` "New study agent" in `palette-commands.ts` (as `cmd:new-project`), its dep wired in `command-palette.tsx` to `startStudyAgent(model)`. No keybinding.

Acceptance: `go test ./pkg/study -run 'TestStudyAgent'` covers: toggle off + marked block → context line and pending note; toggle off + unmarked → nothing; toggle on → unchanged and the func not asked. `npx vitest run frontend/app/view/study/studytoggle.test.ts frontend/app/view/study/studyagent.test.ts frontend/app/cockpit/palette-commands.test.ts` passes (the tutor prompt names `/study`; the palette lists New study agent). Scenario `study-agent`: step 1 the Study header's New study agent button, shot; step 2 clicking it records one launch with No folder, `ARC_STUDY_AGENT=1` and the tutor prompt (DEV hook, no agent opened); step 3 the palette row New study agent records a second launch; step 4 a Chat whose block meta carries the env shows the "English · tutor" pill while the toggle is off, shot.

### Task 5: Words tab: English-first meanings, Vietnamese on tap, + Add word
**Depends on:** Task 1 (uses `def`/`syn` on the wire, `studyaddword.ts` and the `v` handler slot)
**Model:** sonnet
**Files:** `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`, `frontend/app/view/study/studywordsview.tsx`, `frontend/app/view/study/studytoday.ts`, `frontend/app/view/study/studytoday.test.ts`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/study/studysurfacestore.ts`, `scripts/cdp/scenarios-study-surface.mjs`, `scripts/cdp/scenarios-study-rail.mjs`, `scripts/cdp/scenarios-study-words-add.mjs`

- Words list and Today's daily words: the definition and `≈ syn` first, the Vietnamese small under it; a word with no `def` yet shows its Vietnamese as today (pure row helpers in `studywords.ts` / `studytoday.ts`, tested).
- Review card: the hint is the definition (Vietnamese when there is no def); the Vietnamese is hidden until the person taps it or presses `v` (fill the `vi` handler Task 1 left in `studywordsview.tsx`: true when it showed a card's Vietnamese, false with no card or the answer not showing); the shown state is per word in an atom in `studysurfacestore.ts`, so a new card starts hidden (pure helper + test).
- **+ Add word** box at the top of the Words tab: a word field and an optional sentence field, Enter adds, a busy state while the RPC runs, the line under it on refusal; it is a text field, so the study keys stand down while it has focus (as the search box does).
- Update the `study-surface-words` scenario in `scenarios-study-surface.mjs` for the card's new hint and hidden Vietnamese (mock words gain `def`/`syn`). In `study-rail`, the Today rows without `def` keep their text (`rollback · quay lại bản trước`, ~L1070), and add a step where a daily word with `def` draws the definition first and the Vietnamese small under it, shot.
- The Add box calls `addStudyWord` (Task 1) with source `hand`.

Acceptance: `npx vitest run frontend/app/view/study/studywords.test.ts frontend/app/view/study/studytoday.test.ts` passes (def-first rows, def-less fallback, card hint and Vietnamese hidden per word). Scenario `study-rail` passes with its daily-word-with-definition step. Scenario `study-surface-words` passes with a step showing a card with the definition hint, the Vietnamese hidden, then shown after `v`. Scenario `study-words-add` (mocked `studywordadd`): step 1 the Add word box, shot; step 2 typing a word and a sentence and pressing Enter sends `{word, sentence, source: "hand"}` and shows the added toast; step 3 a word the mock says exists shows the already-there toast; step 4 seven words show the refusal line and send nothing; step 5 the list row with a definition, `≈ syn` and the small Vietnamese, shot.

### Task 6: Add to words from Chat and Quick translate
**Depends on:** Task 1 (uses `studyaddword.ts`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatquotemenu.tsx`, `frontend/app/view/agents/translatestore.ts`, `frontend/app/view/agents/translatestore.test.ts`, `scripts/cdp/scenarios-study-chat-add.mjs`

- Chat's selection bar gets a fourth button **Add to words** on `w` (beside Reply `q`, Copy `c`, Ask privately `a`; same look, chord hint and title pattern), and the right-click menu an **Add to words** item. Both call `addStudyWord` with the selection as the word, the sentence of the message that holds it as `sentence` (the sentence around the selection, not the whole message), and source `chat`; a selection of more than 6 words shows the refusal toast and sends nothing. Only Chat's own menu has it (where Ask privately is offered), not other QuoteMenu users.
- Quick translate's Add to notebook goes through `addStudyWord` (source `lookup`), so it shows the same added / already-there toasts; `translatestore.test.ts` follows.

Acceptance: `npx vitest run frontend/app/view/agents/translatestore.test.ts` passes. Scenario `study-chat-add` (a Chat on a fixture transcript, as `scenarios-study-chat.mjs` sets one up; `studywordadd` mocked): step 1 selecting a word in a reply shows the bar with Add to words, shot; step 2 `w` sends `{word, sentence, source: "chat"}` with the reply's sentence and shows the added toast; step 3 the right-click menu's Add to words does the same for a phrase; step 4 a selection of 8 words shows the refusal toast and sends nothing; step 5 Quick translate's Add to notebook sends source `lookup` and shows the added toast, and a second add of the same word (mock answers `existed`) shows the already-there toast, shot.

### Task 7: The monthly test, wavesrv side
**Depends on:** Task 1 (fills the `monthtest.go` stubs, uses `runSonnet`, `testMu` and the test types)
**Model:** sonnet
**Files:** `pkg/study/monthtest.go`, `pkg/study/monthtest_test.go`, `pkg/study/state.go`, `pkg/study/state_test.go`, `pkg/study/weekly.go`, `pkg/study/weekly_test.go`

Per the spec's "Monthly test" decisions:
- `Test`: this month's file as the cockpit may see it (`Answer` -1 and the listening `Text` empty until done); state `""` when there is none. A test left in progress in an earlier month stays in its file as it is, is never shown or graded, and is not in Overview: that month counts as not taken (spec decision).
- `TestStart` (under `testMu`): an in-progress test is answered as is; a done one is an error; else one Sonnet call writes the writing task, the reading text (~300 words, 5 questions) and the listening passage (~120 words, 3 questions), each question 4 choices with the right index, for a person who works in software and prepares for interviews; the answer is parsed (a malformed one is an error and saves nothing) and saved as in progress. Pick a model-output format that parses strictly (tagged lines or one JSON block) and test the parser. Emits `test`.
- `TestSave`: saves the writing and picks of an in-progress test (out-of-range picks are an error).
- `TestSubmit`: saves, scores reading and listening, one Sonnet call grades the writing (CEFR, three rubric lines: grammar, words, clarity) and writes two "work on" lines; CEFR from scores and overall by the spec's rule; `Level` the person's level then, `Suggest` per the rule; state done; emits `test` and `state`. A failed grading call leaves the test in progress with the answers saved.
- `Vault.StateView` sets `TestDue` (first Monday-Friday day of the month reached and this month not done). `Vault.Overview` fills `Tests` with every done month, oldest first.

Acceptance (stubbed runners): `go test ./pkg/study -run 'TestMonthTest|TestStateView|TestOverview'` covers: start parses and saves, a resume answers the same texts with no second call, a done test refuses a start; last month's in-progress test is not this month's and not in Overview; answers and the listening text hidden before done; score → CEFR table at its edges; overall rounding; suggestion only at two or more steps (B2 on Easy suggests Hard; B1 on Easy suggests nothing); a failed grading leaves it in progress; `testdue` false before the first working day (a month starting on a Saturday), true after, false once done; Overview lists results oldest first.

### Task 8: The monthly test, Test tab and Overview chart
**Depends on:** Task 1 (fills the `studytestview.tsx` stub, uses the test RPCs and types)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytestview.tsx`, `frontend/app/view/study/studytest.ts`, `frontend/app/view/study/studytest.test.ts`, `frontend/app/view/study/studyteststore.ts`, `frontend/app/view/study/studyoverview.tsx`, `frontend/app/view/study/studycharts.tsx`, `scripts/cdp/scenarios-study-test.mjs`

- `studytest.ts` (pure): the tab's phase from a `StudyTest` (not started, starting, writing, reading, listening, review, grading, done) and the step order; the word count of the writing (aim ~120 shown as a soft count); whether Submit is allowed (every question picked, writing not empty); listening plays left (2 max); the result's chart series (CEFR to a 0-3 index per skill per month).
- `studyteststore.ts`: test atom and load/start/save/submit through the RPCs, reloading on `study:changed` part `test`; answers saved as they change (debounced ~1 s), so a resume shows them; per-entity atoms, since the surface unmounts on switch.
- `studytestview.tsx`: the not-started page (what it checks, "about 25 minutes", "A rough level, not an official one", Start), the three parts (writing box with its count; reading text and 5 questions; listening with Play using `translatespeech.ts`'s voice and at most 2 plays, the text hidden; 3 questions), Submit, a grading state, and the result: four levels, the rubric lines, the two work-on lines, and when `suggest` is set a line saying so with **Change level** (calls the existing `setStudyLevel`/`StudySet`) and Keep. A failed start or submit shows why with Try again. Read `DESIGN.md` first.
- Overview: when `overview.tests` has results, a chart of one line per skill, month by month (A2-C1 axis), under the existing charts, reusing `studycharts.tsx`'s chart parts, with the "rough level" line.

Acceptance: `npx vitest run frontend/app/view/study/studytest.test.ts` passes. Scenario `study-test` (mocked `studytest`, `studyteststart`, `studytestsave`, `studytestsubmit`, `studyoverview`, `studyset`; `speechSynthesis.speak` stubbed to record): step 1 the Test tab not started, shot; step 2 Start shows the writing part, typing updates the count and sends a save; step 3 the reading part, picking answers; step 4 listening: Play records one utterance of the passage, the second Play a second, then Play is disabled; step 5 Submit shows grading then the result with the four levels, shot; step 6 a result with `suggest` shows the line and Change level sends `StudySet{level}`; step 7 Overview with two months of results draws the test chart, shot; step 8 a failed start shows the error with Try again.

### Task 9: First-time tour
**Depends on:** Task 1 (uses `studyTourAtom`, `buildStudyTourBindings` and the `studytourview.tsx` stub)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytour.ts`, `frontend/app/view/study/studytour.test.ts`, `frontend/app/view/study/studytourstore.ts`, `frontend/app/view/study/studytourview.tsx`, `frontend/app/view/study/studytipsview.tsx`, `frontend/app/view/jarvis/jarvistour.ts`, `frontend/app/view/jarvis/jarvistour.test.ts`, `frontend/app/view/jarvis/jarvistourview.tsx`, `scripts/cdp/verify.mjs`, `scripts/cdp/scenarios-study-tour.mjs`

- `studytour.ts`: the 8 steps of the spec's "Tour" decision, written once in plain, simple English (Easy level, which every level reads; spec decision), each saying what to do and how often (every day / week / month), with targets `[data-study-tab-btn="words"]`, `[data-study-tab-btn="overview"]`, `[data-study-tab-btn="test"]`, `[data-study-new-agent]` (steps on the Agent surface name none and show centered); the first-open flag helpers on `localStorage` key `study.tour.offered` (as `jarvistour.ts`'s `shouldOffer`/`markOffered`).
- `studytourview.tsx`: the dim, spotlight and card using `jarvistour.ts`'s `stepView` and `jarvistouractions.ts`'s `targetRects`; Next / Back / Close, step count, keys Right/Enter, Left, Escape. Shows on the Study surface's first mount when the flag is unset, marks it when shown. If the spotlight-and-card drawing in `jarvistourview.tsx` can be shared without changing the Jarvis tour's behaviour, extract it and use it from both (`jarvistour.ts` may widen `TourStep` for one-language content); otherwise reuse only the model and say why. Keys: activate Task 1's `buildStudyTourBindings` with `useKeybindings`; the step index lives in `studyTourAtom`.
- Tips gets a **Take the tour again** link that starts the tour from step 1.
- `scripts/cdp/verify.mjs` sets `study.tour.offered` to `true` beside the Jarvis flag, so other scenarios never see the tour.

Acceptance: `npx vitest run frontend/app/view/study/studytour.test.ts frontend/app/view/jarvis/jarvistour.test.ts` passes (8 steps, targets, flag helpers, next/back bounds). Scenario `study-tour`: step 1 with the flag cleared, opening Study shows the tour's first step card, shot; step 2 Next until the Words step lights the Words tab, shot; step 3 the study agent step lights New study agent; step 4 Escape closes it and sets the flag, and reopening Study shows no tour; step 5 Tips' Take the tour again shows step 1 again. The `jarvis-tour` scenario still passes if `jarvistourview.tsx` changed.

### Task 10: Changelog, architecture note, shortcuts and hand checks
**Depends on:** Task 2 (documents the decks' definitions), Task 3 (documents the add path and backfill), Task 4 (documents the study agent), Task 5 (documents the card's `v` key), Task 6 (documents Chat's `w`), Task 7 (documents the test's vault file), Task 8 (documents the Test tab), Task 9 (documents the tour's keys)
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/reference/architecture.md`, `docs/keyboard-shortcuts.md`, `docs/hand-checks.md`

Read the run's merged diff (`git log` on this branch) first.
- `CHANGELOG.md` Unreleased: three `<!-- big --> <!-- shot: none -->` lines (adding words with English meanings and Vietnamese on tap, from Chat's `w`, the Words box and Quick translate; the monthly test; the New study agent), plain lines for the tour and the old words getting English meanings. Written for the person; `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes (at most 5 big in the release).
- `docs/reference/architecture.md` study section: the new vault file `study/tests/YYYY-MM.json`, the `def`/`syn` fields and backfill, the study agent's `ARC_STUDY_AGENT` mark in "Who is eligible", Sonnet for the test.
- `docs/keyboard-shortcuts.md`: Chat's selection `w`, the card's `v`, the tour's keys.
- `docs/hand-checks.md`, under today's heading (`(arcterm)` prefix): the Listen voice reading the passage aloud, the real study agent launch and its first message, a real haiku fill arriving after an add, the backfill of old words, a real Sonnet test start and grading, the tour's spotlight motion between steps, the card's Vietnamese reveal motion.

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes; the docs name only files and keys that exist in the merged tree.
