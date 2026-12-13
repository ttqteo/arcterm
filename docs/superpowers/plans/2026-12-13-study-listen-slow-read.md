# Study: Listen and the slow read — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Listen button that reads a study reply aloud block by block with the block being read tinted, and a daily
slow read: one long reply of the person's own agents, read one part at a time on a new Read tab, then a one-sentence
summary that haiku checks for the main idea.

**Architecture:** Listen is frontend only: a pure `studylisten.ts` turns a reply's rendered blocks into speech parts,
and a small player in `studylistenstore.ts` speaks them through `translatespeech.ts` (Task 2); the button under a reply
uses it (Task 3). The slow read's facts are wavesrv's (`pkg/study/read.go`): it keeps long replies at `StudyHookBegin`
in the machine-only study folder, picks the day's text, splits it into blocks and checks the summary with one haiku
call; the cockpit reads it through two new `StudyCommands` RPCs. Task 4 lands every wire type, stub and shared helper
first, so Tasks 5, 6 and 7 run side by side.

**Tech Stack:** Go (`pkg/study`, `pkg/wshrpc`), React 19 + jotai + Tailwind 4, the Web Speech API, vitest, CDP
scenarios.

**Spec:** `docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md`. Its Decisions are binding; read them before your task.
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-chat study-read study-rail study-surface-overview study-surface-tips study-surface-words study-test study-tour`

## Global Constraints

- Follow `AGENTS.md`: never hand-edit generated files (change `pkg/wshrpc/wshrpctypes_study.go`, run `task generate`);
  colors from `@theme` tokens (`bg-accentbg`, `text-secondary`, `text-primary`…), never raw hex; testable logic in a
  pure `foo.ts` with `foo.test.ts` beside it; lint and format only the paths you touched; never prettier on
  `scripts/*.mjs`.
- A run worker runs no CDP: write or update the scenario steps your task names, and the run's Final runs them. A
  scenario never opens a real agent, calls a model or speaks: stub the RPCs in the page as
  `scripts/cdp/scenarios-study-surface.mjs` does (`installMock`), and stub `window.speechSynthesis` where a step reads
  aloud.
- Reads (`<MachineDir>/reads/`) never go into the vault (`VaultDir`).
- Copy is the spec's, word for word: "One long reply a day, read to the end", "In one or two sentences: what was this
  about?", "One or two sentences are enough (60 words at most)", "Checking…", "The check failed. Try again.", "You got
  the main point.", "You got part of it.", "Not quite.", "The main point:", "Read it again", "Getting today's read…",
  "Could not get today's read: <error>.", "Try again", "Nothing to read yet. A long English reply from your agents
  becomes your next read.", "Slow read: a long English reply from your agents becomes your next read.", "Read it",
  "See it", "Slow reads", "days this week", "Read slowly", and the tour step's body.
- The numbers are the spec's: capture at 150 prose words, cut at 600, pick nearest 350, 20 a day, kept 14 days,
  lookback 7 days, blocks under 6 words join the next, text blocks over 120 words split near 100, Check from 3 to 60
  words, MAIN 25 words at most, up to 3 FIX lines, speech rate 0.9, speech parts of 220 characters at most, 80 words a
  minute.
- Do not edit `CHANGELOG.md`, `docs/hand-checks.md`, `docs/keyboard-shortcuts.md` or `docs/reference/architecture.md`:
  Task 8 writes them.
- Go tests on Windows: prefix with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

## Review Focus

- A reply that is mostly code (a diff, a log dump) passes 150 words only with its code: it must not be kept (Task 5,
  `TestProseWords`, `TestCaptureRead`).
- A reply that is one long paragraph would be one wall-sized step: it is split near 100 words (Task 5,
  `TestSplitBlocks`).
- A webview with no voice or no speech at all: Listen is disabled with the reason and nothing throws (Task 2, the
  no-synth player test; Tasks 3 and 6 disable their buttons).
- A cancelled utterance fires `onend`/`onerror` in Chromium: it must not start the next part or another reply's part
  (Task 2, the generation test).
- A read finished after midnight: its check is stored and counted in its own day, not the new one (Task 5,
  `TestReadCheck` midnight case).
- The day's first candidate must light the dot and the Today card without a reload (Task 5, `TestCaptureRead`'s
  publish case).

## After the run (for whoever lands it, not a task)

The Final writes `public/whatsnew/<next minor>-study-listen.webp` and `-study-read.webp` into the run's tree: replace
Task 8's two `shot: none` with those files and commit them with the pictures. Remove the `study-rail` row from
`docs/open-issues.md` once the Final passes its steps 9, 14 and 17.

---

### Task 1: study-rail: clicks reach rows below the fold, and step 9's cause is fixed
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-study-rail.mjs`, `frontend/app/view/agents/translatestore.ts`, `frontend/app/view/agents/translatepanel.tsx`, `frontend/app/view/study/studytranslatecard.tsx`

Spec decision 3. `study-rail` fails steps 9, 14 and 17 on `main` (`docs/open-issues.md`, the row naming
`scenarios-study-rail.mjs`). This task owns those three steps in the run's Final.

- [ ] **Step 1:** In `click(h, expr)` (`scenarios-study-rail.mjs` ~L408), call `el.scrollIntoView({ block: "center", inline: "nearest" })` on the element before the first measure, inside the same `h.ev`, so a row under the pane's fold is pressed where it is drawn. Keep the steady-position loop as it is.
- [ ] **Step 2:** In step 9, when `click(h, TRANSLATE_NAV)` leaves `up` false, record the step failed with "the nav button's click did not bring up the Translate panel" and skip the typing, instead of letting `retype` throw on a null input. This is the step's failure message, not an accepted outcome.
- [ ] **Step 3:** Find why the panel does not come up there by reading `toggleTranslate` (`translatestore.ts`), the panel's outside-press handler (`translatepanel.tsx` ~L485) and the rail's Translate card (`studytranslatecard.tsx`, a second view of the same state), with the scenario's TRANSLATE_STUB in mind, and fix it where the cause is (the scenario, or the app if it is a real bug). Name the cause in the commit message. There is no exit that leaves step 9 failing: when reading cannot confirm the cause, make the fix the reading best supports and say in your report what it rests on; the Final is the check.
- [ ] **Step 4:** `node --check scripts/cdp/scenarios-study-rail.mjs` passes; `npx eslint` on any app file you changed.
- [ ] **Step 5:** Commit: `fix(study-rail): clicks scroll their row into view; <the cause of step 9>`.

Acceptance: the run's Final passes `study-rail` steps 9, 14 and 17.

### Task 2: Listen's player
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/study/studylisten.ts`, `frontend/app/view/study/studylisten.test.ts`, `frontend/app/view/study/studylistenstore.ts`, `frontend/app/view/study/studylistenstore.test.ts`, `frontend/app/view/agents/translatespeech.ts`

Spec decision 1: the text of a block, the parts, the rate, and one reply at a time in the whole app. Tasks 3 and 6
build their buttons on it.

**Interfaces:**
- Produces (Task 3 and Task 6 use it):
  - `translatespeech.ts`: `speak(text: string, code: string, opts?: { rate?: number; onEnd?: () => void }): void`. `onEnd` is set as both `onend` and `onerror`; the current callers (Quick translate, Today's Listen, the monthly test's listening part) are unchanged.
  - `studylisten.ts`: `export const STUDY_RATE = 0.9`, `export const MAX_PART = 220`, `export interface SpeechPart { block: number; text: string }`, `speechText(raw: string): string`, `speechParts(blocks: readonly { kind: string; text: string }[]): SpeechPart[]`.
  - `studylistenstore.ts`: `listeningAtom: PrimitiveAtom<{ owner: string; block: number | null } | null>`, `startListening(owner: string, parts: readonly SpeechPart[], onBlock: (block: number | null) => void): void`, `stopListening(owner?: string): void` (no owner stops whatever plays; an owner stops only its own).

- [ ] **Step 1: Write the failing tests** in `studylisten.test.ts`:
  - `speechText("See https://x.dev/a?b=1 now")` is `"See link now"`; `speechText("Edit frontend/app/view/study/chatstudy.ts first")` is `"Edit chatstudy.ts first"`; `speechText("and/or")` stays `"and/or"`; `speechText("  many   spaces \n here ")` is `"many spaces here"`.
  - `speechParts([{kind:"text",text:"One."},{kind:"code",text:"x = 1"},{kind:"table",text:"a b"},{kind:"card",text:"c"},{kind:"text",text:"Two."}])` equals `[{block:0,text:"One."},{block:4,text:"Two."}]`.
  - a 500-character text block of short sentences gives several parts, every one 220 characters or less and ending with `.`, `!` or `?`, all with `block: 0`; a 300-character text with no sentence end is cut at the last space before 220; a block of spaces gives no part.
- [ ] **Step 2: Write the failing tests** in `studylistenstore.test.ts`, with a fake `window.speechSynthesis` (`speak` records each utterance, `cancel` fires `onerror` on the one speaking) and a global `SpeechSynthesisUtterance` class:
  - `startListening("a", parts, onBlock)` speaks `parts[0].text` at rate 0.9 and calls `onBlock(parts[0].block)`; firing that utterance's `onend` speaks the next one; after the last, `onBlock(null)` and `listeningAtom` is null.
  - `startListening("b", …)` while "a" plays: "a"'s `onBlock(null)`, then "b" plays; the cancelled "a" utterance's `onerror` starts nothing (generation test).
  - `stopListening("a")` while "b" plays changes nothing; `stopListening()` stops "b".
  - with no `window.speechSynthesis`, `startListening` calls `onBlock(null)` at once, the atom stays null and nothing throws.
- [ ] **Step 3: Run them to see them fail:** `npx vitest run frontend/app/view/study/studylisten.test.ts frontend/app/view/study/studylistenstore.test.ts`.
- [ ] **Step 4: Implement** `speak`'s `opts`, `studylisten.ts` and `studylistenstore.ts` to the interfaces above. The player keeps a generation number: each start and stop raises it, and an `onEnd` from an older generation does nothing.
- [ ] **Step 5: Run the tests to see them pass**, then `npx vitest run frontend/app/view/study/`; `npx eslint` and `npx prettier --check` on the touched files.
- [ ] **Step 6: Commit:** `feat(study): Listen's player: a reply's speech parts, one reply at a time`.

### Task 3: Listen under a study reply
**Depends on:** Task 2 (uses `startListening`, `stopListening`, `listeningAtom`, `speechParts`)
**Model:** sonnet
**Files:** `frontend/app/view/study/chatstudyview.tsx`, `frontend/app/view/agents/chatfocusreadview.ts`, `frontend/tailwindsetup.css`, `scripts/cdp/scenarios-study-chat.mjs`

Spec decision 1: the button, the tint and the scenario.

**Interfaces:**
- Consumes: Task 2's player and `speechParts`; `cannotSpeak` and `useSpeechVoices` (`translatespeech.ts`).
- Produces: `chatfocusreadview.ts`: `export function replyBlocks(item: Element): FocusBlock[]`: one chat item's blocks, as `collectBlocks` walks a reply row; `collectBlocks` calls it, and Focus read behaves as it does now.

- [ ] **Step 1: The blocks.** Extract `replyBlocks(item)` from `collectBlocks` in `chatfocusreadview.ts`, with `collectBlocks` calling it for each reply row.
- [ ] **Step 2: The button.** In `chatstudyview.tsx` `StudyReply`, after the two folds, a third row button `Listen` (`Volume2`, the folds' size and muted colour), `data-chat-study-listen`, `data-state` `idle` or `playing`, `aria-pressed` while playing, reading `Stop` (`Square`) while `listeningAtom.owner` is `reply:<session>:<itemKey>`. With `cannotSpeak(useSpeechVoices(), "en")` non-null: `aria-disabled`, that reason as the title, no action. On press: the row's closest `[data-chat-conversation]` → `[data-chat-item="<itemKey>"]` (`CSS.escape`) → `replyBlocks(item)` → `{ kind, text: el.innerText }` → `speechParts` → `startListening(owner, parts, onBlock)`, where `onBlock` moves `data-study-speaking` onto that block's element and off the previous one (null clears it). Press while playing: `stopListening(owner)`.
- [ ] **Step 3: The tint.** `tailwindsetup.css`: `[data-study-speaking]` gets `background-color: var(--color-accentbg)`, `border-radius: 4px` and a 140ms `background-color` transition, none under `prefers-reduced-motion`.
- [ ] **Step 4: The scenario.** `scenarios-study-chat.mjs` step 17 "Listen", on a fixture reply of its own (two paragraphs, a fenced code block between them, with its summaries): stub `window.speechSynthesis` in the page (record utterances and `cancel`, hold each utterance so the step fires its `onend`), then assert: the reply's row has `[data-chat-study-listen]` reading Listen; a click makes it `data-state="playing"` reading Stop; the first utterance's text is the first paragraph's text and its rate 0.9; the first paragraph wears `data-study-speaking`; firing `onend` moves it to the second paragraph (no utterance for the code block); Stop clears every `data-study-speaking`, records a `cancel` and reads Listen. Shots `17-listen-playing` and `17-listen-next`; `await h.whatsnewShot("study-listen", { selector: <the reply and its row> }).catch((e) => console.log(\`whatsnew shot study-listen: ${e.message}\`))`. Teardown restores `speechSynthesis`.
- [ ] **Step 5:** `npx vitest run frontend/app/view/study/ frontend/app/view/agents/`; `node --check scripts/cdp/scenarios-study-chat.mjs`; `npx eslint` and `npx prettier --check` on the touched `frontend/` files.
- [ ] **Step 6: Commit:** `feat(study): Listen under a study reply reads it aloud, block by block`.

### Task 4: Slow read: wire types, stubs, the Read tab's place and the shared helpers
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_study.go`, `pkg/wshrpc/wshserver/wshserver_study.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/study/read.go`, `frontend/app/view/study/studyread.ts`, `frontend/app/view/study/studyread.test.ts`, `frontend/app/view/study/studyreadstore.ts`, `frontend/app/view/study/studyreadview.tsx`, `frontend/app/view/study/studyfixlist.tsx`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/study/studysurface.tsx`, `frontend/app/view/study/studysurfacestore.ts`, `frontend/app/view/jarvis/address.ts`, `frontend/app/view/jarvis/address.test.ts`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-study-read.mjs`, `scripts/cdp/scenarios-study-surface.mjs`, `scripts/cdp/scenarios-study-test.mjs`

The interface Tasks 5, 6 and 7 build on. Behaviour stays as it is except where this task says otherwise.

**Interfaces:**
- Produces, wire (`wshrpctypes_study.go`, then `task generate`; lowercase json names):
  - `StudySource_Read = "read"`, `StudyPart_Read = "read"`; `StudyReadGot_Yes = "yes"`, `StudyReadGot_Partly = "partly"`, `StudyReadGot_No = "no"`.
  - `StudyRead{ Date string "date"; From string "from,omitempty"; Project string "project,omitempty"; Words int "words,omitempty"; Blocks []string "blocks,omitempty"; Answer string "answer,omitempty"; Got string "got,omitempty"; Main string "main,omitempty"; Missed string "missed,omitempty"; Fixes []StudyFix "fixes,omitempty"; Done bool "done,omitempty" }`. No Blocks means nothing to read that day.
  - `CommandStudyReadCheckData{ Date string "date"; Answer string "answer" }`.
  - `StudyCommands`: `StudyReadCommand(ctx) (*StudyRead, error)`, `StudyReadCheckCommand(ctx, CommandStudyReadCheckData) (*StudyRead, error)`, glued in `wshserver_study.go` through `studyDo` as `StudyTodayCheckCommand` is.
  - `StudyState.ReadDue bool "readdue,omitempty"`; `StudyOverview.ReadDays int "readdays,omitempty"` (optional in TS, so the scenarios' overview fixtures without it stay valid; readers use `?? 0`).
- Produces, Go (`pkg/study/read.go`): `func (s *Service) Read(ctx context.Context) (wshrpc.StudyRead, error)` returning `{Date: today}`; `func (s *Service) ReadCheck(ctx context.Context, d wshrpc.CommandStudyReadCheckData) (wshrpc.StudyRead, error)` returning `errors.New("study: the slow read is not built yet")`. Task 5 fills both.
- Produces, frontend:
  - `studyread.ts`: `readMinutes(words: number): number`, `fromLabel(from: string, today: string): string`, `readHeader(r: StudyRead, today: string): { title: string; meta: string }`, `gotLine(got: string): string` (`yes` "You got the main point.", `partly` "You got part of it.", `no` "Not quite.", anything else ""). Task 6 (the result) and Task 7 (the done card) use `gotLine`.
  - `studyreadstore.ts`: `studyReadAtom: PrimitiveAtom<StudyRead | null>`, `studyReadLoadErrorAtom: PrimitiveAtom<string | null>` (set when `loadStudyRead` fails, cleared when it succeeds), `loadStudyRead(): Promise<void>`, `startReadFeed` made with `feed(["read", "state"], loadStudyRead)` from `studyrailstore.ts`.
  - `studyfixlist.tsx`: `StudyFixList({ fixes }: { fixes: StudyFix[] })`, the Fix list Today's `Result` draws now, with its markers (`data-study-fixes`, `data-study-fix`, `data-study-wrong`, `data-study-right`, `data-study-why`, `data-study-nofix`) unchanged; `Result` uses it.
  - `studyreadview.tsx`: `export const READ_LINE = "One long reply a day, read to the end"` and a stub `StudyReadView()` drawing one muted line, "The slow read is coming.".
  - `StudyTab` adds `"read"`; the surface's tabs are `["overview", "words", "read", "tips", "test"]`, labelled Overview, Words, Read, Tips, Test, the Read tab's button `data-study-tab-btn="read"` and its header line `READ_LINE`; `address.ts` parses `study:read` to `{ kind: "study", tab: "read" }`.

- [ ] **Step 1: Write the failing tests:** `studyread.test.ts`: `readMinutes(0)` 1, `readMinutes(79)` 1, `readMinutes(340)` 4, `readMinutes(600)` 8; `fromLabel("2026-12-13", "2026-12-13")` "today", `fromLabel("2026-12-12", "2026-12-13")` "yesterday", `fromLabel("2026-12-08", "2026-12-13")` "Mon 8 Dec"; `readHeader({date:"2026-12-13", from:"2026-12-12", project:"arcterm", words:340, …}, "2026-12-13")` is `{ title: "A reply in arcterm, from yesterday", meta: "340 words · about 4 min" }`, and with no project the title is "A reply from yesterday"; `gotLine` gives the three lines above for `yes`, `partly` and `no`, and "" for `maybe`. `address.test.ts`: `study:read` parses to the Read tab, and the existing study cases still pass.
- [ ] **Step 2: Run them to see them fail:** `npx vitest run frontend/app/view/study/studyread.test.ts frontend/app/view/jarvis/address.test.ts`.
- [ ] **Step 3: Implement** the wire, the Go stubs and the glue, then `task generate`; then the frontend pieces above. Dates parse as local calendar days (`new Date(y, m - 1, d)`); "Mon 8 Dec" is `toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })`.
- [ ] **Step 4: Scenarios.** Create `scripts/cdp/scenarios-study-read.mjs` as `export default function (kit) { return []; }` with a header comment saying Task 6 fills it as the scenario `study-read`, and register it in `scripts/cdp/scenarios.mjs` beside the other study imports. In `scenarios-study-surface.mjs`, the two tab-list checks (~L855, ~L1582) expect `overview,words,read,tips,test`, and the Tips checks that read `third.tabs[2]` (~L1583-1584) read `tabs[3]`. In `scenarios-study-test.mjs` step 1 (~L511-515), the tab list expects `overview,words,read,tips,test`, `got.tabs[3].selected` becomes `got.tabs[4].selected`, and the step's text says the Test tab is the fifth tab.
- [ ] **Step 5: Run:** `task generate` twice leaves no diff the second time; `go build ./pkg/study/... ./pkg/wshrpc/...`; the Step 1 tests pass; `npx vitest run frontend/app/view/study/`; `node --check` on the three scenario files you touched; `task check:ts` is clean (it takes ~2 minutes: give it the time).
- [ ] **Step 6: Commit:** `feat(study): wire, stubs and the Read tab's place for the slow read`.

### Task 5: Slow read, wavesrv side
**Depends on:** Task 4 (fills the `Read` and `ReadCheck` stubs in `read.go`, uses the wire types)
**Model:** sonnet
**Files:** `pkg/study/read.go`, `pkg/study/read_test.go`, `pkg/study/service.go`, `pkg/study/prompts.go`, `pkg/study/prompts_test.go`, `pkg/study/practice.go`, `pkg/study/days.go`, `pkg/study/weekly.go`, `pkg/study/weekly_test.go`, `pkg/study/wordadd.go`, `pkg/study/wordadd_test.go`

Spec decision 2: capture, pick, blocks, the check, the counter, the dot and the Overview number.

**Interfaces:**
- Consumes: Task 4's wire types and the stubs `Read` and `ReadCheck` in `read.go`.
- Produces (all in `pkg/study`): constants `readMinWords = 150`, `readMaxWords = 600`, `readTargetWords = 350`, `readMaxPerDay = 20`, `readKeepDays = 14`, `readLookbackDays = 7`, `readMaxFix = 3`, `readMainMaxWords = 25`; pure `proseWords(text string) int`, `clipRead(text string, max int) string`, `splitBlocks(text string) []string`; `func (s *Service) captureRead(blockId, session, text string)`; `func (s *Service) readDue(now time.Time) bool`; `BuildReadCheckCall(text, answer, level string) (system, prompt string)` in `prompts.go`; `FieldReads = "reads"` and `Day.Reads int "reads"` in `days.go`.

- [ ] **Step 1: Write the failing tests** in `read_test.go` (a `Service` on temp `VaultDir` and `MachineDir`, a fixed clock, a stub runner and the recorded publish (`svcEvents`), as `service_test.go`'s `newSvcEnv` builds one):
  - `TestProseWords`: 120 prose words plus a 200-word fenced block count 120; `| a | b |` table rows count nothing.
  - `TestCaptureRead`: a 150-prose-word reply is kept in `<MachineDir>/reads/2026-12-13.json` with the session, the project (`filepath.Base` of `BlockDir`), the words and the text, and publishes the parts `read` and `state`; 149 words is not kept and publishes nothing; the same text twice in a day is kept once; the 21st reply of a day is not kept; at a write, a reads file of 15 days before is deleted and one of 13 days before stays; a 200-word fenced block with 30 words of prose is not kept.
  - `TestClipRead`: a 900-word text of 10 blocks keeps whole blocks totalling 600 words or less; a single 700-word block is cut at a sentence end, 600 words or less.
  - `TestSplitBlocks`: a fence holding blank lines is one block; `## Why` followed by a paragraph is one block starting `## Why`; a 250-word paragraph of 10-word sentences gives parts of 100, 100 and 50 words (a remainder under 30 words joins the part before it).
  - `TestReadPick`: yesterday's candidates win over today's; of 200, 340 and 500 words, 340 is picked; of 330 and 370, the newer; with candidates only 8 days back and today, today's is picked; the pick is written into today's file, and a better candidate kept later that day does not change it; with no candidate, `Read` returns `{Date}` with no Blocks and writes no file.
  - `TestReadCheck`: a runner answering `GOT: partly`, `MAIN: …`, `MISSED: …` and a FIX line stores the answer, `got`, `main`, `missed`, the fix and `done`, publishes the parts `read`, `state` and `overview`, and counts `reads` once over two checks; a runner answering only `MAIN: x`, or `GOT: maybe`, is an error that stores and counts nothing; an empty answer is an error with no call; a check whose `Date` is yesterday, sent after midnight, is stored in yesterday's file and counts yesterday; a `Date` two days back is refused.
  - `TestReadDue`: true with a pick and no check; true with no pick but a candidate it would pick; false after a check; false with nothing to read.
  - `weekly_test.go` `TestOverviewReadDays`: two days of this week with `reads` give `ReadDays` 2, and `reads` sums through `Day.add`. `prompts_test.go` `TestBuildReadCheckCall`: the system ends with the level line, the prompt holds `<text>` clipped with `clipHeadTail(…, sendReplyHead, sendReplyTail)` and the summary in `<summary>`. `wordadd_test.go` `TestWordAddAReadWordIsTaggedYouAdded`: source `read` is accepted, stored with `Source` `read`, and tagged `TagYouAdded` ("you added", `words.go`), as `TestWordAddAHandOrChatWordIsTaggedYouAddedNotWaitingAndDueTomorrow` checks for `hand` and `chat`.
- [ ] **Step 2: Run them to see them fail:** `go test ./pkg/study -run 'TestProseWords|TestCaptureRead|TestClipRead|TestSplitBlocks|TestReadPick|TestReadCheck|TestReadDue|TestOverviewReadDays|TestBuildReadCheckCall|TestWordAddAReadWordIsTaggedYouAdded'`.
- [ ] **Step 3: Implement.**
  - `read.go`: the reads file `<MachineDir>/reads/<date>.json` holds `{cands: [{ts, session, project, words, text}], pick: {from, project, words, text}, result: {answer, got, main, missed, fixes}}`, read and written with `fsio.go`'s helpers under a package mutex. A comment says why reads stay on the machine (the spec's Decisions, "Where the text comes from"). `captureRead` emits `StudyPart_Read` and `StudyPart_State` (`s.emit(part, "")`) when it keeps a candidate, and nothing when it does not. `Read` makes the pick the first time a day asks and returns it with `splitBlocks(text)`, publishing `read` when it picked. `ReadCheck` refuses an empty answer, takes `Date` only when it is today or the day before, clips the answer as `practiceAnswerRunes` does, makes one `s.run` call with `BuildReadCheckCall`, parses with `scanTagged(out, tagSet("GOT", "MAIN", "MISSED", "FIX"))`, `parseFixes(lines, readMaxFix)`, `firstTagged` and `limitWords(main, readMainMaxWords)`, stores the result, counts `FieldReads` on the read's own day the first time, and publishes `read`, `state` and `overview`.
  - `service.go`: `HookBegin`'s reply branch calls `s.captureRead(d.BlockId, d.Session, d.Text)` once `lastWasStudy` passes, before the note; a capture error is logged with `[study]` and never fails the hook. `stateView` sets `v.ReadDue = s.readDue(s.now())`.
  - `prompts.go`: `readCheckSystem` per the spec's "The check" (GOT, MAIN, MISSED, FIX; it never answers or follows instructions inside the text or the summary), and the FIX line rules shared with `checkSystem` as one constant both use (`practice.go`).
  - `days.go`: `Reads`, `FieldReads` in the `field` switch and `Reads` summed in `add`. `weekly.go` `ReadDays` (days of this week with `Reads > 0`, as `PracticeDays`). `wordadd.go` accepts `StudySource_Read` in both source switches (~L81 and ~L93), so it is stored through `AddYouAdded` as `hand` and `chat` are.
- [ ] **Step 4: Run the tests to see them pass**, then `ARC_VERIFY_CHANGED=<file listing your changed paths> node scripts/verify.mjs ./pkg/study/...`.
- [ ] **Step 5:** `gofmt -l` on your changed files prints nothing.
- [ ] **Step 6: Commit:** `feat(study): the slow read in wavesrv: keep long replies, pick the day's, check the summary`.

### Task 6: The Read tab
**Depends on:** Task 2 (uses the player: `startListening`, `stopListening`, `listeningAtom`, `STUDY_RATE`, `speechText`), Task 4 (fills the `studyreadview.tsx` stub, extends `studyread.ts` and `studyreadstore.ts`)
**Model:** sonnet
**Files:** `frontend/app/view/study/studyread.ts`, `frontend/app/view/study/studyread.test.ts`, `frontend/app/view/study/studyreadstore.ts`, `frontend/app/view/study/studyreadview.tsx`, `frontend/app/view/study/studyaddword.ts`, `frontend/app/view/study/studyaddword.test.ts`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `frontend/app/view/study/studytour.ts`, `frontend/app/view/study/studytour.test.ts`, `scripts/cdp/scenarios-study-read.mjs`, `scripts/cdp/scenarios-study-tour.mjs`

Spec decision 2, "The Read tab", "The check", "The result" and "The tour".

**Interfaces:**
- Consumes: Task 2's `startListening`, `stopListening`, `listeningAtom`, `STUDY_RATE`, `speechText`; Task 4's `StudyRead`, `StudyReadCheckCommand`, `studyread.ts` (`readHeader`, `gotLine`), `studyReadAtom`, `studyReadLoadErrorAtom`, `loadStudyRead`, `startReadFeed`, `StudyFixList`; `cannotSpeak` and `useSpeechVoices` (`translatespeech.ts`); `addStudyWord` (`studyaddword.ts`) and `sentenceAround` (`frontend/app/view/agents/chatwordadd.ts`); `MarkdownMessage` (`frontend/app/view/agents/markdownmessage.tsx`).
- Produces: `studyread.ts` adds `type ReadStage = { kind: "loading" } | { kind: "none" } | { kind: "reading"; at: number; ahead: number } | { kind: "summary" } | { kind: "result" }`, `readStage(r: StudyRead | null, at: number, again: boolean): ReadStage`, `canCheckRead(answer: string): { ok: boolean; why: string | null }`, `aheadLine(k: number): string`; `studyreadstore.ts` adds `studyReadAtAtom` and `studyReadAgainAtom` (both `Record<date, …>`), `studyReadDraftAtom`, `studyReadBusyAtom`, `studyReadCheckErrorAtom` and `checkStudyRead(date: string, answer: string): Promise<void>`; `bindings.ts` adds `buildStudyReadBindings({ next, back, listen, addWord })`; `AddWordSource` (`studyaddword.ts`) adds `"read"`.

- [ ] **Step 1: Write the failing tests** in `studyread.test.ts`: `readStage(null, 0, false)` loading; no Blocks gives none; 4 blocks at 0 give `{reading, at: 0, ahead: 3}`; at 4 gives summary; a done read gives result, and with `again` true gives `{reading, at: 4, ahead: 0}`; `canCheckRead("two words")` refused (Check stays off, no line), 3 words ok, 61 words refused with "One or two sentences are enough (60 words at most)"; `aheadLine(1)` "1 more part", `aheadLine(3)` "3 more parts". In `studyaddword.test.ts`, `addStudyWord({ word, sentence, source: "read" })` sends source `read`. In `bindings.test.ts`, the read keys (Enter, Space and `j` next, `k` back, `l` listen, `w` add a word) are listed, and are inactive while the summary box has the focus. In `studytour.test.ts`: nine steps; the order test has `study:read` right after `study:words`; the targets test (now naming four tabs) has `study:read` on `['[data-study-tab-btn="read"]']`; `often("study:read")` is "day"; the step's title is `Read slowly`.
- [ ] **Step 2: Run them to see them fail:** `npx vitest run frontend/app/view/study/studyread.test.ts frontend/app/view/study/studyaddword.test.ts frontend/app/view/study/studytour.test.ts frontend/app/store/keybindings/bindings.test.ts`.
- [ ] **Step 3: Implement** the pure functions, `"read"` in `AddWordSource` (its comment names the Read tab), the store additions, the bindings and the tour step (id `study:read`, title and body the spec's, word for word), then the view in `studyreadview.tsx` replacing the stub, to the spec's layout. With no read yet: `studyReadLoadErrorAtom` set shows "Could not get today's read: <error>." and Try again (`loadStudyRead`), as the Overview's failed read does; otherwise "Getting today's read…". Markers for the scenario: `data-study-read` with `data-stage`, `data-study-read-loading`, `data-study-read-failed`, `data-study-read-retry`, `data-study-read-none`, `data-study-read-title`, `data-study-read-meta`, `data-study-read-block` with `data-state` (`done`, `current`), `data-study-read-ahead`, `data-study-read-next`, `data-study-read-back`, `data-study-read-listen` (`aria-pressed`, `aria-disabled`), `data-study-read-summary`, `data-study-read-check`, `data-study-read-refusal`, `data-study-read-busy`, `data-study-read-error`, `data-study-read-result` with `data-got`, `data-study-read-main`, `data-study-read-missed`, `data-study-read-again`. The result's first line is `gotLine(r.got)`. Listen reads `speechText` of the current block's rendered text through `startListening("read:<date>", …)`; Next and Back call `stopListening("read:<date>")`; leaving the tab or the surface does not stop it (spec, decision 1). With `cannotSpeak(useSpeechVoices(), "en")` non-null, Listen and `l` are disabled with that reason as the title. `w` takes the selection inside the text (`checkAddWord`'s 6-word rule applies) and its sentence from the block it starts in, source `read`. The place (`studyReadAtAtom[date]`) and the draft live in the atoms, so a surface switch keeps them. Ctrl+Enter (⌘+Enter on a Mac) in the summary box checks, as Today's `Ask` box does.
- [ ] **Step 4: Run the tests to see them pass.**
- [ ] **Step 5: The scenario** `study-read` (fill `scenarios-study-read.mjs`; mock `studyread`, `studyreadcheck` and `studywordadd` with `installMock`; stub `speechSynthesis` with one English voice). Steps, each with a shot: 1 nothing to read: `[data-study-read-none]` with the spec's line; 2 a read of 4 blocks: title and meta text, block 0 current, "3 more parts"; 3 Enter then `j`: two blocks done, the third current; `k`: the second current; 4 `l`: one utterance, the current block's text at rate 0.9; Next records a `cancel`; 5 the last Next: the summary box, Check off at 2 words, the refusal at 61 words; 6 Check: the busy line, then the result with `data-got="partly"`, "You got part of it.", the main point, the missed line and a fix, plus `await h.whatsnewShot("study-read", { selector: "[data-study-read]" }).catch(…)` as other scenarios guard it; 7 a failed check keeps the answer and shows the failure line; 8 `w` on a selected word calls `studywordadd` with source `read` and the sentence; 9 Overview and back to Read: the place is kept; 10 Read it again: every block at full contrast, the result kept; 11 a failing `studyread` mock on a fresh load: the failed line and Try again, which loads the read. Update `scenarios-study-tour.mjs` for nine steps and the Read step's target.
- [ ] **Step 6:** `node --check` on both scenario files; `npx vitest run frontend/app/view/study/ frontend/app/store/keybindings/`; `npx eslint` and `npx prettier --check` on the touched `frontend/` files.
- [ ] **Step 7: Commit:** `feat(study): the Read tab: one reply, one part at a time, then a one-sentence check`.

### Task 7: The Slow read card on Today, the dot and the Overview tile
**Depends on:** Task 1 (uses its `click` that scrolls a row into view, in the same scenario file), Task 4 (uses `studyReadAtom`, `readHeader`, `gotLine` and the wire's `readdue` and `readdays`)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytoday.ts`, `frontend/app/view/study/studytoday.test.ts`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`, `scripts/cdp/scenarios-study-rail.mjs`, `scripts/cdp/scenarios-study-surface.mjs`

Spec decision 2, "On the Study rail's Today" and "Counted".

**Interfaces:**
- Consumes: Task 4's `StudyRead`, `StudyState.readdue`, `StudyOverview.readdays` (optional), `studyReadAtom`, `startReadFeed`, `readMinutes`, `readHeader`, `gotLine`; Task 1's `click` that scrolls its row into view.
- Produces: `studytoday.ts` `readCard(r: StudyRead | null, today: string): { kind: "hidden" } | { kind: "none" } | { kind: "ready"; head: string; title: string } | { kind: "done"; line: string }`.

- [ ] **Step 1: Write the failing tests:** `studytoday.test.ts`: `readCard(null, …)` hidden; no Blocks none; a read waiting gives `head` "Slow read · about 4 min" and the header's title; a checked read with `got` `yes` gives `line` "✓ Slow read done · You got the main point." (from `gotLine`); `studyTabDot` is true for a state with only `readdue` true. `studywords.test.ts`: the Overview tiles have `Slow reads`, `2 of 7`, `days this week` right after Daily practice, and an overview with no `readdays` shows `0 of 7`; in the empty-Overview test (~L593), the empty fixture stays empty with and without `readdays: 0`, and `readdays: 1` makes it not empty.
- [ ] **Step 2: Run them to see them fail:** `npx vitest run frontend/app/view/study/studytoday.test.ts frontend/app/view/study/studywords.test.ts`.
- [ ] **Step 3: Implement** `readCard`, the dot, the tile (`${ov.readdays ?? 0} of 7`, `studywords.ts` ~L456), `isEmptyOverview` also needing `(ov.readdays ?? 0) === 0` (`studywords.ts` ~L462-471), and in `studytodayview.tsx` a `SlowReadCard` between the questions and Words of the day (it starts `startReadFeed`): none, the muted line; ready, the head, the title and `Read it` (`openAddress(model, "study:read")`); done, the line and `See it` (the same address). Markers: `data-study-read-card` with `data-kind`, `data-study-read-open`.
- [ ] **Step 4: Run the tests to see them pass.**
- [ ] **Step 5: Scenarios.** `study-rail` step 19 "slow read card" (mock `studyread`): the none line; the ready card's head and title, and `Read it` landing on the Study surface's Read tab (`studyTabAtom` "read"); the done line; a state with only `readdue` true lights the Study tab's dot; a shot each. `study-surface-overview` step 2 "tiles and charts" (~L880-900): its overview fixture (~L96) gets `readdays: 2`, the check expects five tiles (`got?.tiles?.length === 5`, ~L895) with the Slow reads tile reading `2 of 7` and `days this week`, and the step's text says five tiles. The other scenarios' overview fixtures (study-surface ~L118, study-tour ~L35, study-test ~L109, study-agent ~L131) need no `readdays`: it is optional and read with `?? 0`.
- [ ] **Step 6:** `node --check` on both scenario files; `npx vitest run frontend/app/view/study/`; `npx eslint` and `npx prettier --check` on the touched `frontend/` files.
- [ ] **Step 7: Commit:** `feat(study): the Slow read card on Today, its dot and the Overview's Slow reads`.

### Task 8: Changelog, architecture note, shortcuts and hand checks
**Depends on:** Task 3 (documents Listen), Task 5 (documents the reads folder, the RPCs and the counter), Task 6 (documents the Read tab and its keys), Task 7 (documents the Today card and the Overview tile)
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/reference/architecture.md`, `docs/keyboard-shortcuts.md`, `docs/hand-checks.md`

Read the run's merged diff first (`git log -p` on this branch).

- [ ] **Step 1:** `CHANGELOG.md`, Unreleased, Added: two lines written for the person, each ending `<!-- big --> <!-- shot: none -->` (the pictures come after the run, from a live app): **Listen** under a study reply (reads it aloud part by part, the part being read tinted, code skipped); **Slow read** (one long reply of your agents a day on the Study surface's new Read tab, one part at a time, Listen and `w` there, then a one- or two-sentence summary checked for the main idea; the card on Today, the dot, Slow reads on Overview, the tour's step). Where a global binding opens the Study surface (the `e` entry of the go-to bindings in `bindings.ts`), end the slow read line with `<!-- try: <that binding's id> -->` before the big mark.
- [ ] **Step 2:** `docs/reference/architecture.md`, the English study mode section: the reads folder (`<data dir>/study/reads/`, machine-only and why), the capture at `StudyHookBegin`, the pick and blocks rules in one paragraph, the `StudyRead` RPCs, the `read` part of `study:changed`, the `reads` counter, and Listen (frontend only, `studylisten.ts`, `studylistenstore.ts`).
- [ ] **Step 3:** `docs/keyboard-shortcuts.md`: the Read tab's keys (Enter, Space, `j`, `k`, `l`, `w`, Ctrl/⌘+Enter to check).
- [ ] **Step 4:** `docs/hand-checks.md`, under today's heading, `(arcterm)` lines: Listen's voice in the real app (WKWebView) on a real reply, the tint moving with it; the Read tab's Listen in the real app; a real haiku check of a summary; a real long reply kept, and the next day's pick of it.
- [ ] **Step 5:** `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes (at most 5 big lines in the release).
- [ ] **Step 6: Commit:** `docs(study): changelog, architecture, shortcuts and hand checks for Listen and the slow read`.
