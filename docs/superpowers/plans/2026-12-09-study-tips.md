# Mẹo học, giờ English và từ mới mỗi ngày trong Study mode

**Spec:** `docs/superpowers/specs/2026-12-09-study-tips-design.md` — its "Builder decisions" section (numbered 1–21) is binding; task text below cites them as D1…D21.
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/... ./pkg/wconfig/... ./cmd/server/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-surface-overview study-surface-words study-surface-tips study-rail study-chat study-toggle`

Rules for every task:

- Go tests on Windows: prefix with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. Run only the focused tests a
  task names; Verify runs the rest at merge.
- Never hand-edit generated files (`task generate` writes them). Only Task 1 changes wshrpc/wconfig types.
- No task but Task 16 edits `CHANGELOG.md` or `docs/reference/architecture.md`; only Tasks 15 and 16 edit
  `docs/hand-checks.md`. A UI task names the motions it could not watch in its completion report and Task 16 lists the
  ones this plan names.
- An agent an Arc run started runs no CDP: write or extend the named scenario step; the Final runs it. Scenarios stub
  the study RPCs in the page (`window.__studyRailMock` and its siblings); stubs gain the new optional fields.
- Colors from `@theme` tokens only; UI follows `DESIGN.md`; testable logic in a pure `.ts` with a `.test.ts` beside it.
- Lint/format only touched paths (`npx eslint <paths>`, `npx prettier --check <paths>`); never prettier on `scripts/*.mjs`.

### Task 1: Wire shapes, settings key, kind ids, word-list loader and service seams
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_study.go`, `pkg/wshrpc/wshserver/wshserver_study.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wconfig/settingsconfig.go`, `pkg/wconfig/metaconsts.go`, `pkg/wconfig/vaultlayer.go`, `pkg/study/service.go`, `pkg/study/kinds.go`, `pkg/study/kinds_test.go`, `pkg/study/mistakes.go`, `pkg/study/service_test.go`, `pkg/study/weekly_test.go`, `pkg/study/schedule.go`, `pkg/study/daily.go`, `pkg/study/useit.go`, `pkg/study/tipcount.go`, `pkg/study/decks.go`, `pkg/study/decks_test.go`, `pkg/study/decks/office.json`, `pkg/study/decks/academic.json`, `pkg/study/decks/interview.json`, `cmd/server/main-server.go`, `cmd/server/main-server_test.go`

Lands every shape the other tasks build on (D1), so they run beside each other.

- `wshrpctypes_study.go`: every field and type of D1, all `omitempty`; consts `StudySource_Say = "say"`,
  `StudySource_List = "list"`; mistake-kind consts `StudyMistakeKind_Article` … `_Other` with the ids of D2;
  `StudyUseItCommand(ctx, CommandStudyUseItData{Word, Sentence}) (*CommandStudyUseItRtnData, error)` with
  `CommandStudyUseItRtnData{Verdict, Better, Good string; Fixes []StudyFix; Used bool}` (D13). Glue in
  `wshserver_study.go` calls `studyService().UseIt(ctx, data)`.
- `study:hours` (D14): `StudyHours string` in `settingsconfig.go`, machine-local in `vaultlayer.go`; `study.Config`
  gains `Hours func() string`, wired from the setting; `Service` keeps it as `s.hours`.
- Run `task generate`.
- `pkg/study/kinds.go`: `CategorizeKind(kind string) string` (D2 ids, the keyword table), `KindLabel(id string) string`
  (D3, comment pointing at `studytips.ts`). `mistakes.go`: `normKind` returns `CategorizeKind`; `aggregate` fills
  `Wrong` and `Right` from the newest row beside `Example`. Update the existing assertions in `service_test.go` and
  `weekly_test.go` that expect free-text kinds to the categorized ids (among them `TestServiceTodayCheck`'s
  `Most common slip: is + verb.`, which now reads the id `literal`; Task 3 turns it into the label).
- `study.Config` gains `Decks func() []Deck` (nil means the embedded `Decks()`); `newSvcEnv` in `service_test.go` sets
  it to a func returning nil, so the existing service tests never get word-list words in their notebook. Tests that
  want lists (Task 5) pass their own.
- Seams other tasks fill, each a stub that keeps today's behavior: `schedule.go` with `(s *Service) setEnglish(on bool)
  error` (calls `s.vault.SetEnglish`), `(s *Service) scheduleView(v *wshrpc.StudyState)` (no-op), `(s *Service)
  StartSchedule(ctx context.Context)` (no-op); `daily.go` with `(s *Service) ensureDaily()` and `(s *Service)
  dailyView(v *wshrpc.StudyState)` (no-ops); `useit.go` with `(s *Service) UseIt(ctx, d) (wshrpc.CommandStudyUseItRtnData,
  error)` returning an error `study: use it is not built yet`; `tipcount.go` with `(v Vault) TipModes(kinds []string)
  (map[string]string, error)` returning an empty map (Task 3 fills it). `service.go`: `Set` turns the toggle through
  `s.setEnglish`; `State`, `Words` and `Overview` call `s.ensureDaily()` first; one helper `s.stateView()` builds the
  view (`s.vault.StateView`, then `s.scheduleView`, then `s.dailyView`) and **both `State` and `Set` answer it**, since
  `studystore.ts` stores Set's answer into the same atom.
- `wshserver.StartStudySchedule(ctx)` calls `studyService().StartSchedule(ctx)`; `main-server.go` starts it guarded by
  `snapshotSkips("wshserver.StartStudySchedule")` (it writes the vault), listed in `snapshotBootSkips` and in the test's
  `snapshotMustSkip`.
- `decks.go`: `type DeckWord`, `type Deck{Name, Title string; Words []DeckWord}`, `Decks() []Deck` from `//go:embed
  decks/*.json` (D21), in the order office, academic, interview. Each JSON file holds 3 seed words in the final format.
  `decks_test.go` `TestDecksWellFormed`: every word has all five fields, IPA between slashes, the sentence holds the
  word case-insensitively, no word twice across decks.

New tests are named with their file's prefix (`TestKinds…`, `TestDecks…`), as every test in `pkg/study` is.

Acceptance: `go test ./pkg/study -run 'TestKinds|TestDecks|TestService|TestWeekly'` passes (`TestKindsCategorize`
table: each id maps to itself, the D2 examples, unknown → `other`; the updated service and weekly tests);
`go test ./cmd/server -run 'TestSnapshot'` passes; `go build ./...` passes; `task check:ts` clean.

### Task 2: Tips catalogue and the Tips route
**Depends on:** Task 1 (uses the generated `StudyMistakeCount.wrong/right` and kind ids)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytips.ts`, `frontend/app/view/study/studytips.test.ts`, `frontend/app/view/study/studysurfacestore.ts`, `frontend/app/view/jarvis/address.ts`, `frontend/app/view/jarvis/address.test.ts`, `frontend/app/view/jarvis/openref.ts`, `frontend/app/view/jarvis/openref.test.ts`

The single source of tip text (D5) and the way to open a tip.

- `studytips.ts` (pure): `TIP_SECTIONS` (the five sections, ids of D5, Vietnamese titles allowed, English heading), each
  tip `{id, section, title (English, short), body (Vietnamese, 1–3 sentences), summary (Vietnamese, one sentence),
  example? (English)}`, written after the spec's "Bộ mẹo"; `MISTAKE_KINDS` — `{kind, label (D3), tipId, sampleWrong,
  sampleRight}` for the seven kinds with tips, with the spec table's samples plus new ones for `preposition` and
  `word-order`; `tipById`, `tipForKind(kind)` (null for `other`/unknown), `kindLabel(kind)` (raw text back for an
  unknown kind, so old notes still read), `mistakeTable(mistakes)` (D10 order and real-vs-sample rows), `dailyTip(date,
  mistakes)` (D11).
- `studysurfacestore.ts`: `StudyTab` gains `"tips"`; `studyTipFocusAtom: string | null`; `openStudyTab(tab, tip?)`
  sets the focus when given.
- `address.ts`: the `study` target's tab accepts `"tips"` and an optional `tip`; `openref.ts` `selectStudy` passes it.

Acceptance: `npx vitest run frontend/app/view/study/studytips.test.ts frontend/app/view/jarvis/address.test.ts frontend/app/view/jarvis/openref.test.ts`
passes, with cases for: every `MISTAKE_KINDS.tipId` resolves; every tip id unique; `mistakeTable` sorts by total and
falls back to the sample; `dailyTip` alternates per D11 and is stable for one date; the address round-trips
`study:tips` with a tip id.

### Task 3: Fixed kinds in the prompts, SAY and TIP lines, tip counter
**Depends on:** Task 1 (shares `pkg/study/service.go`)
**Model:** sonnet
**Files:** `pkg/study/prompts.go`, `pkg/study/prompts_test.go`, `pkg/study/practice.go`, `pkg/study/practice_test.go`, `pkg/study/parse.go`, `pkg/study/parse_test.go`, `pkg/study/tipcount.go`, `pkg/study/tipcount_test.go`, `pkg/study/service.go`, `pkg/study/service_test.go`

- Prompts (D6, D7, D8): `userSystem` lists the kind ids and gains the mixed Vietnamese/English shape with `SAY:`;
  `readingSystem` gains the `TIP:` line; `checkSystem` lists the kind ids. The INEN branch for mostly-Vietnamese
  messages is unchanged.
- `parse.go`: SAY lines into `note.Says` (same arrow parsing as FIX; an empty side or equal sides is dropped); any SAY
  makes verdict `fix`; TIP into `note.Tip` per D7 (a bad TIP never fails the note); FIX kinds pass through
  `CategorizeKind`.
- `tipcount.go`: fill Task 1's stub `(v Vault) TipModes(kinds []string) (map[string]string, error)` — reads/writes
  `<vault>/study/tips.json` under `vaultMu`, counts once per distinct kind, skips `other`, answers `full`/`chip` (D4).
- `service.go`: `settle` sets each fix's `Tip` from `TipModes` before storing the note (user notes, verdict fix);
  `afterDone` adds the SAY phrases to the notebook per D6 and keeps them out of the log and every counter;
  `todaySummary` writes `KindLabel`.

New tests carry their file's prefix: `TestBuildCall…`/`TestClassify…` (prompts), `TestParseNote…` (parse),
`TestTipcount…`, `TestService…`, `TestPractice…`.

Acceptance: `go test ./pkg/study -run 'TestBuildCall|TestParseNote|TestTipcount|TestService|TestPracticeCheckAnswer'`
passes, including `TestServiceTodayCheck` reading `Most common slip: Word-for-word translation.`, a
`TestBuildCall…` case asserting `userSystem` and `checkSystem` list every kind id, and a `TestPracticeCheckAnswer…`
case whose stubbed free-text kind comes back categorized. Cases: a mixed message's answer gives Says and verdict fix with zero fixes; the 4th message with an `article`
fix gets `chip`, the first three `full`, two article fixes in one message count once; a SAY phrase lands in the
notebook with source `say` and BETTER as its sentence, the mistakes counter does not move; a 7-word SAY is shown but
not kept; `TIP: long-sentence | s | subj | verb` parses, `TIP: banana` is dropped and the note is still ok.

### Task 4: English hours schedule
**Depends on:** Task 1 (fills the `schedule.go` seams and reads `s.hours`)
**Model:** sonnet
**Files:** `pkg/study/schedule.go`, `pkg/study/schedule_test.go`, `pkg/study/state.go`, `pkg/study/state_test.go`

- `ParseHours(s string) (Hours, error)` per D14; `Hours` knows whether a time is inside, its next working day, the
  newest boundary at or before a time, and the end label (`"18:00"`).
- `VaultState.OffUntil` (`offUntil`, a date); `Vault.SetEnglish` clears it on a turn-on; a new vault method writes it
  with the turn-off (D16).
- `setEnglish`: a manual off inside this machine's hours writes `OffUntil` = next working day; a manual on clears it.
- `scheduleView`: `Hours` (resolved setting), `Until` (on and inside), `OffToday` (off, `OffUntil` after today,
  schedule on) — D17.
- `StartSchedule`: a goroutine with a panic handler, ticking every minute, applying the newest unapplied boundary
  once per D15, remembering it in `<MachineDir>/schedule.json`, dropping the state cache and publishing
  `StudyPart_State` on a change. The tick logic is a method taking `now`, so tests drive it without the goroutine.

New tests are `TestSchedule…` (schedule_test.go) and `TestState…` (state_test.go).

Acceptance: `go test ./pkg/study -run 'TestSchedule|TestState'` passes (`TestStateSetEnglish…` among them). Cases: Tuesday 09:00 turns on; 18:00 turns off; a manual off at 10:00 Tuesday keeps it off through Tuesday and
Wednesday 09:00 turns it on; a Friday off-in-hours waits until Monday; `offUntil` written by machine A stops machine B's
09:00 (two Services over one vault dir, two machine dirs); a machine waking at 19:00 that missed both applies only the
off; a second tick at the same boundary changes nothing; `off` and an unparsable setting behave per D14; a manual on
at 20:00 stays on until the next 18:00.

### Task 5: Words of the day
**Depends on:** Task 1 (fills the `daily.go` seams and loads `Decks()`)
**Model:** sonnet
**Files:** `pkg/study/daily.go`, `pkg/study/daily_test.go`, `pkg/study/words.go`, `pkg/study/words_test.go`, `pkg/study/weekly.go`, `pkg/study/weekly_test.go`

- `words.go`: `addWords` bumps `Seen` when a word comes again; `Vault.Words` marks `Waiting` per D19 from today's
  list (never written to the file); no list file for today means nothing is waiting (D19); `TagWordList = "word list"`.
- `daily.go`: `ensureDaily` builds today's file per D18 from `s.decks()` (the Config's `Decks`, else `Decks()`) (once per day per process after the file exists, under a
  mutex; a list another machine already wrote is kept as is); `dailyView` fills `Daily` and recomputes `Due` without
  waiting words.
- `weekly.go`: the Overview's `Due` leaves waiting words out.

New tests: `TestDaily…` (daily_test.go, Services built with their own `Decks`), `TestWords…`, `TestWeekly…`.

Acceptance: `go test ./pkg/study -run 'TestDaily|TestWords|TestWeekly|TestService'` passes (the existing service tests
untouched, thanks to Task 1's opt-out). Cases: with no list file, a Vault's `Words` and `Overview` mark nothing
waiting;
30 New words → 10 chosen by Seen then age, the other 20 waiting and not due; 4 left New from yesterday carry and only 6
are added; an empty notebook is filled from the day's deck with source `list`, the tag and the deck sentence, skipping
a deck word the notebook has; a list already on disk is read, not rebuilt; grading a list word marks it done.

### Task 6: Use it in a sentence (backend)
**Depends on:** Task 1 (fills its `useit.go` stub and calls its `TipModes` stub)
**Model:** sonnet
**Files:** `pkg/study/useit.go`, `pkg/study/useit_test.go`

`UseIt` per D13: empty word or sentence is an error without a call; the word must be in the notebook; one `s.run` call
with `BuildCall(user, …)` at the vault level under a 30 s timeout; `ParseNote`; `used` rule (`containsWord`, the fix
spans); fixes logged and given the modes `TipModes` answers; no `Count` call. The tag is written by a tag-only
`(v Vault) tagWroteIt(word string) (bool, error)` **in `useit.go`** (`readWords`/`writeWords` under `vaultMu`; never
`CreditUse`, which schedules a Good review); emits `StudyPart_Words` when the tag was added. It runs beside Task 3:
whichever prompt and parser are in the tree serve it.

Acceptance: `go test ./pkg/study -run 'TestUseIt'` passes with a stub runner. Cases: a right use tags the word and
leaves `Due`, `Reps` and `Interval` unchanged; the word inside a fix's wrong span is not used; a Vietnamese answer is
not used; fixes reach the mistake log and the day's counters do not move; a run error comes back as an error. (No
assertion on the tip mode itself: it is Task 3's.)

### Task 7: The Tips tab
**Depends on:** Task 2 (uses the catalogue and the `tips` tab)
**Model:** sonnet
**Files:** `frontend/app/view/study/studysurface.tsx`, `frontend/app/view/study/studytipsview.tsx`, `frontend/app/view/study/studyoverview.tsx`, `scripts/cdp/scenarios-study-surface.mjs`, `docs/keyboard-shortcuts.md`

D10: the third pill, its header line, the five sections, the mistake table from `studyWordsAtom` mistakes (start the
words feed), real rows vs `example` rows, the focus scroll-and-ring from `studyTipFocusAtom` (cleared after use). The
Overview's mistake list shows `kindLabel`. `docs/keyboard-shortcuts.md` Study paragraph names three tabs.

Acceptance: a new scenario `study-surface-tips` in `scenarios-study-surface.mjs`, steps: (1) `←`/`→` reach Tips as the
third tab and its five sections render; (2) the mistakes table lists the mock's kinds by total with the person's own
wrong/right and an `example` row for a kind with none; (3) opening the address `study:tips` with tip
`mistake-article` lands on Tips with that row in view and ringed. `study-surface-overview` gains a step asserting the
mistakes list reads `Articles (a/the)` for the mock's `article` kind (and the raw text for an unknown free-text kind).

### Task 8: Tips, Say and the reading tip in Chat
**Depends on:** Task 2 (uses the catalogue and `openStudyTab("tips", id)`)
**Model:** sonnet
**Files:** `frontend/app/view/study/chatstudy.ts`, `frontend/app/view/study/chatstudy.test.ts`, `frontend/app/view/study/chatstudyview.tsx`, `scripts/cdp/scenarios-study-chat.mjs`

D9 under each fix (kind shown with `kindLabel`); Say rows `“gộp 2 hàm lại” → “merge the two functions”` under the
Better line; the reading card's tip (D7) with subject and verb bold. `More` and the reading tip open Tips at the id through the one router (`openTarget({kind: "study", tab: "tips",
tip})`, `frontend/app/view/jarvis/openref.ts`), as Task 10's tip line does.
The draw model in `chatstudy.ts` carries the rows; the view only draws.

Acceptance: `npx vitest run frontend/app/view/study/chatstudy.test.ts` covers the rows (full, chip, other, old note
without `tip`, says, reading tip present/absent). `study-chat` gains steps: (a) a fix with `tip: "full"` shows the
line, one with `chip` shows `tip` and unfolds on click; (b) a note with says shows the Say row; (c) a reading note's
tip shows the sentence with bold subject and verb; (d) `More` switches to the Study surface's Tips tab at that tip.

### Task 9: Use it in a sentence and waiting words in Words
**Depends on:** Task 7 (shares `scripts/cdp/scenarios-study-surface.mjs` and `docs/keyboard-shortcuts.md`)
**Model:** sonnet
**Files:** `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`, `frontend/app/view/study/studywordsview.tsx`, `frontend/app/view/study/studysurfacestore.ts`, `frontend/app/view/study/studyuseit.ts`, `frontend/app/view/study/studyuseit.test.ts`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `scripts/cdp/scenarios-study-surface.mjs`, `docs/keyboard-shortcuts.md`

- `studywords.ts`: `isDue` is false for `waiting`; `nextReviewLabel` says `waits for a day's list` (D19).
- `studyuseit.ts`: the step's state in atoms (survives unmount: word, draft, busy, result, error) and its pure
  transitions; `StudyUseItCommand` call; errors shown, draft kept.
- `studysurfacestore.ts`: `gradeWord` (and the queue's done set) keeps the graded word as the card on top while its
  use-it step is open after Good or Easy, and moves on when the step closes.
- The review card's tip line once the answer shows (D22), `More` opening Tips through `openTarget` (openref.ts).
- `studywordsview.tsx`: D12 flow; the answer's fix rows are a small local row (wrong → right, `kindLabel`, the tip
  line from `tipForKind` per the fix's `tip`), since Task 8's Chat rows may land in parallel.
- `bindings.ts`: `buildStudyBindings` gains `write` on `W`; Space skips while the step shows. Docs table rows.

Acceptance: `npx vitest run frontend/app/view/study/studywords.test.ts frontend/app/view/study/studyuseit.test.ts frontend/app/store/keybindings/bindings.test.ts`
passes. `study-surface-words` gains steps: (a) a waiting New word is in the list with its label and not in the queue;
(b) Good shows the box unfocused, Space goes to the next card; (c) after Easy, `W`, a typed sentence and Enter show
the stubbed Better, a fix with its tip and `You used it right`, and Space goes on; (d) a revealed card shows its Words
tip line, and `More` lands on the Tips tab at that tip.

### Task 10: Rail Today — tip of the day, words of the day, English hours
**Depends on:** Task 2 (uses `dailyTip` and `openStudyTab("tips", id)`)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytoday.ts`, `frontend/app/view/study/studytoday.test.ts`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/study/studynotebookview.tsx`, `frontend/app/view/study/studyrailstore.ts`, `frontend/app/view/study/studyrailstore.test.ts`, `scripts/cdp/scenarios-study-rail.mjs`

- The tip line above the questions (D11), click opens Tips at it.
- Words of the day block (D20) from `StudyState.daily`; `Learn them` opens Words through the router.
- `studyTabDot` per D20.
- The English hours row and editor (D14) next to the notes folder; writes `study:hours` with `SetConfigCommand`;
  pure helpers `hoursLabel(hours)` and `hoursValue(days, from, to, off)` in `studytoday.ts`.
- Fix kinds in Today's checked answers and Notebook's repeated mistakes (`studynotebookview.tsx`, which draws
  `m.kind` today) show `kindLabel`.

Acceptance: `npx vitest run frontend/app/view/study/studytoday.test.ts frontend/app/view/study/studyrailstore.test.ts`
passes (dot cases, hours parse/format round-trip). `study-rail` gains steps: (a) the tip line, and its click lands on
the Study surface's Tips tab at that tip; (b) `Words of the day 3/10` with three checked; (c) the dot stays with the
practice done and words left, and goes when both are done; (d) Change → Mon–Sat 08:30–17:30 sends
`{"study:hours": "mon-sat 08:30-17:30"}` and the row reads it back; Off sends `off`; (e) `Learn them` lands on the
Study surface's Words tab with the review card of a word of the day on top; (f) a checked answer's fix with kind
`article` reads `Articles (a/the)`, and the Notebook sub-tab's repeated mistakes read the label too.

### Task 11: Toggle labels for English hours
**Depends on:** Task 1 (uses the generated `StudyState.until/offtoday`)
**Model:** sonnet
**Files:** `frontend/app/view/study/studytoggle.ts`, `frontend/app/view/study/studytoggle.test.ts`, `frontend/app/view/study/studytogglechip.tsx`, `scripts/cdp/scenarios-study-toggle.mjs`

D17 labels and tips (the tip says when it turns back on).

Acceptance: `npx vitest run frontend/app/view/study/studytoggle.test.ts` covers on-in-hours, on-outside, off-for-today,
plain off. `study-toggle` gains steps: the chip reads `English only · all agents · until 18:00` with `until: "18:00"`,
and `English: off for today` with `offtoday: true`, and clicking it while off for today sends `englishonly: true`.

### Task 12: Word list — office and tech
**Depends on:** Task 1 (fills the seeded file and its format test)
**Model:** sonnet
**Files:** `pkg/study/decks/office.json`

About 150 words and short phrases an engineer meets at work in English (meetings, code review, incidents, planning,
email): `vi` a natural Vietnamese meaning, `pos`, IPA (General American, between slashes), one example sentence written
fresh about software work holding the word as written. No word that Task 13 or 14 would take (no AWL headwords, no
interview-only phrases). Acceptance: `go test ./pkg/study -run 'TestDecksWellFormed'` passes; the file has 140–160
words.

### Task 13: Word list — academic (IELTS, Academic Word List)
**Depends on:** Task 1 (fills the seeded file and its format test)
**Model:** sonnet
**Files:** `pkg/study/decks/academic.json`

About 150 headwords from the first sublists of the Academic Word List, in sublist order; same fields and rules as
Task 12; sentences written fresh, academic or technical register. Acceptance: as Task 12.

### Task 14: Word list — interviews
**Depends on:** Task 1 (fills the seeded file and its format test)
**Model:** sonnet
**Files:** `pkg/study/decks/interview.json`

About 150 words and phrases for job interviews in English (behavioural answers, describing projects, strengths,
salary and offer talk); same fields and rules as Task 12; no security or SIEM set. Acceptance: as Task 12.

### Task 15: Check the word lists
**Depends on:** Task 12, Task 13, Task 14
**Model:** opus
**Files:** `pkg/study/decks/office.json`, `pkg/study/decks/academic.json`, `pkg/study/decks/interview.json`, `pkg/study/decks_test.go`, `docs/hand-checks.md`

The spec's self-check step: read all ~450 entries, fix wrong Vietnamese meanings, IPA and parts of speech, awkward
sentences, duplicates across lists. Add `TestDecksSizes` (each deck 140–160 words). Every entry still in doubt gets a
`- [ ] (arcterm) word list: <deck> "<word>" — <what to check>` line in `docs/hand-checks.md` under one heading for
this feature. Acceptance: `go test ./pkg/study -run 'TestDecks'` passes; the report lists how
many entries were changed per deck.

### Task 16: CHANGELOG, architecture note, hand checks
**Depends on:** Task 15 (shares `docs/hand-checks.md`)
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/reference/architecture.md`, `docs/hand-checks.md`

- `CHANGELOG.md` top section, per dev-workflow "CHANGELOG markup": Added — the Tips tab (`<!-- big -->` with
  `<!-- shot: none -->`: no run agent can take the picture, since that needs CDP; a hand-check line below asks for
  `node scripts/whatsnew-shot.mjs study-tips` and the comment's swap), tips under Fix and in reading cards, tip of the day, words of the day,
  English hours, Say lines, Use it in a sentence; Changed — mistakes grouped into fixed kinds. Written for the user.
- `architecture.md` English study mode section: the new vault files (`tips.json`, `daily/`, `offUntil`), the
  machine file `schedule.json`, the schedule loop, `study:hours`, the embedded word lists, `StudyUseItCommand`.
- `docs/hand-checks.md`: `- [ ] (arcterm) …` lines for the motions no run watched: the Tips row ring on a deep link,
  the `tip` chip unfolding, the use-it box appearing after Good/Easy, the words-of-the-day check, the toggle label
  changing at 9:00 and 18:00 in the real app, the real haiku answering SAY/TIP lines, and taking the Tips tab's
  What's new picture.

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
