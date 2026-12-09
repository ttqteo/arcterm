# English study mode (Chế độ study English) Implementation Plan

**Goal:** An English-only toggle for every Claude agent the person chats with: the agent writes at the person's level,
each message the person sends gets a correction under its bubble, each reply gets folded In short / Tóm tắt tiếng Việt
rows, words land in a notebook for spaced review, a daily typed interview practice sits in a rail Study tab, and a Study
surface shows progress and the Monday recap.

**Architecture:** wavesrv's new `pkg/study` owns every study fact (toggle, level, notes, notebook, counters, recaps)
behind `StudyCommands` RPCs. The synchronous `UserPromptSubmit` agent-hook adds the level's context line; the arc mod
runs the haiku calls inside the agent's claude (`wsh study begin/end`, the `pkg/chatsuggest` Hooks pattern) with a
headless fallback; the cockpit only reads and draws. The spec's "Builder decisions" section is binding for every task:
read it first.

**Tech Stack:** Go (wavesrv, wsh), TypeScript arc mod (Claude Code plugin), React 19 + jotai + Tailwind 4, CDP scenarios.

**Spec:** `docs/superpowers/specs/2026-12-09-english-study-mode-design.md` (the "Builder decisions" section settles the shapes below)
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/... ./pkg/wps/... ./pkg/tsgen/... ./pkg/wconfig/... ./cmd/wsh/... ./skills/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-toggle study-chat study-rail study-surface-overview study-surface-words`
**Prototype:** D:\work\arcterm\.superpowers\design\english-study-mode\project\Chat.dc.html

Boards in that folder and the scenario step that shows each: `Toggle.dc.html` → `study-toggle`; `Chat.dc.html` →
`study-chat`; `Study.dc.html` → `study-rail`; `Dashboard.dc.html` → `study-surface-overview`; `Words.dc.html` →
`study-surface-words`.

Rules for every task: no `Co-Authored-By` or other trailer in commits; never hand-edit generated files (run
`task generate`); colors only from `@theme` tokens; read `DESIGN.md` before UI; pure logic in `foo.ts` with
`foo.test.ts`, thin `foo.tsx`; scenarios stub the study RPCs in the page as `scenarios-chat-suggest-card.mjs` mocks
wavesrv (no real agent, no model call); an agent of an Arc run runs no CDP itself: write the scenario, Final runs it.

### Task 1: Study interface: RPC types, event, setting, key, store, scenario stubs
**Depends on:** none
**Files:** `pkg/wshrpc/wshrpctypes_study.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshserver/wshserver_study.go`, `pkg/wps/wpstypes.go`, `pkg/tsgen/tsgenevent.go`, `pkg/wconfig/settingsconfig.go`, `pkg/wconfig/vaultlayer.go`, `pkg/wconfig/vaultlayer_test.go`, `schema/settings.json`, `pkg/wconfig/metaconsts.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `frontend/types/waveevent.d.ts`, `pkg/study/key.go`, `pkg/study/key_test.go`, `pkg/study/fsio.go`, `pkg/study/fsio_test.go`, `frontend/app/view/study/studykey.ts`, `frontend/app/view/study/studykey.test.ts`, `frontend/app/view/study/studystore.ts`, `scripts/cdp/scenarios-study-toggle.mjs`, `scripts/cdp/scenarios-study-chat.mjs`, `scripts/cdp/scenarios-study-rail.mjs`, `scripts/cdp/scenarios-study-surface.mjs`, `scripts/cdp/scenarios.mjs`

Land the shared interface so every other task can start at once. Implementation of the commands is Task 4's.

- `wshrpctypes_study.go`: `StudyCommands` interface (added to the composed interface in `wshrpctypes.go`) with:
  `StudyStateCommand(ctx) (*StudyState, error)`, `StudySetCommand(ctx, CommandStudySetData) (*StudyState, error)`,
  `StudyPromptCommand(ctx, CommandStudyPromptData) (*CommandStudyPromptRtnData, error)`,
  `StudyHookBeginCommand(ctx, CommandStudyHookBeginData) (*CommandStudyHookBeginRtnData, error)`,
  `StudyHookEndCommand(ctx, CommandStudyHookEndData) error`,
  `StudyNotesCommand(ctx, CommandStudyNotesData) (*CommandStudyNotesRtnData, error)`,
  `StudyNoteAskCommand(ctx, CommandStudyNoteAskData) (*StudyNote, error)`,
  `StudyCountCommand(ctx, CommandStudyCountData) error`,
  `StudyWordsCommand(ctx) (*CommandStudyWordsRtnData, error)`,
  `StudyWordAddCommand(ctx, CommandStudyWordAddData) (*StudyWordEntry, error)`,
  `StudyReviewCommand(ctx, CommandStudyReviewData) (*StudyWordEntry, error)`,
  `StudyTodayCommand(ctx) (*StudyToday, error)`, `StudyTodayCheckCommand(ctx, CommandStudyTodayCheckData) (*StudyToday, error)`,
  `StudyOverviewCommand(ctx, CommandStudyOverviewData) (*StudyOverview, error)`.
- Types (json tags lower-case of the field name):
  - `StudyState{EnglishOnly bool; Level string; LevelSince int64; OffDays int; Nudge bool; TodayDone int; Due int; Words int; NotesDir string}`
  - `CommandStudySetData{EnglishOnly *bool; Level string; Snooze bool}` (Snooze = "Not this week": nudge off 7 days)
  - `CommandStudyPromptData{BlockId, Session, Prompt string}` / `CommandStudyPromptRtnData{Context string}`
  - `CommandStudyHookBeginData{BlockId, Session, Kind, Text string}` (Kind `user` | `reply`; wavesrv decides `reading`) /
    `CommandStudyHookBeginRtnData{Key, System, Prompt string}` (Key "" = nothing to do)
  - `CommandStudyHookEndData{Key, Text string; Failed bool}`
  - `StudyFix{Wrong, Right, Why, Kind string}`; `StudyWord{Word, Vi, Pos, Ipa, Also, Sentence, Source string}` (Source `reply`|`paste`|`lookup`)
  - `StudyNote{Session, Key, Kind string; Ts int64; Mark, State, Verdict, Better, Good, InEN, Also, Own, Short, Vi string; Fixes []StudyFix; Words []StudyWord}`
    (Kind `user`|`reading`|`reply`|`mark`; State `pending`|`done`|`failed`; Verdict `fix`|`good`|`vi`; Mark `on:<Level>`|`off`|"")
  - `CommandStudyNotesData{Session string}` / `CommandStudyNotesRtnData{Notes []StudyNote}`
  - `CommandStudyNoteAskData{BlockId, Session, Kind, Text string}`
  - `CommandStudyCountData{Event, Session, Key string}` (Event `vi-opened`|`short-opened`|`lookup`; `vi-opened` and `short-opened`
    count once per session+key+event; `lookup` counts every call, the client sending one per translate result)
  - `StudyWordEntry{StudyWord (embedded); Added, Due int64; Interval float64; Strength, Reps, Lapses int; Tags []string}`
  - `StudyMistakeCount{Kind, Example string; Week, Total int}`; `CommandStudyWordsRtnData{Words []StudyWordEntry; Mistakes []StudyMistakeCount}`
  - `CommandStudyWordAddData{Word, Vi, Sentence, Source string}`; `CommandStudyReviewData{Word, Grade string}` (`again`|`hard`|`good`|`easy`)
  - `StudyTodayItem{Kind, Question, File, Heading, Answer, ReadAloud string; Fixes []StudyFix; Done bool}`;
    `StudyToday{Date string; Items []StudyTodayItem; Summary string; NotesDir string}`; `CommandStudyTodayCheckData{Index int; Answer string}`
  - `StudyRecap{Week, From, To, OldLevel, NewLevel, Reason string; Top []StudyMistakeCount; Words []string}`;
    `StudyWeekPoint{Week string; MistakesPerMsg float64; Level string}`;
    `StudyOverview{Recap *StudyRecap; EnglishPct, EnglishPctLast int; MistakesPerMsg, MistakesPerMsgLast float64; ViOpened, Replies, PracticeDays int; Weeks []StudyWeekPoint; Mistakes []StudyMistakeCount; Recaps []StudyRecap; Learned, Due int}`;
    `CommandStudyOverviewData{Weeks int}` (4, 12, 0 = all)
- Event `Event_StudyChanged = "study:changed"` with `StudyChangedData{Part, Session string}` (Part `state`|`notes`|`words`|`today`|`overview`), in `wpstypes.go` (const and list) and `tsgenevent.go`.
- Setting `study:notesdir` (string) in `settingsconfig.go` (`schema/settings.json` and `metaconsts.go` come from
  `task generate`), and in `machineLocalKeys` (`pkg/wconfig/vaultlayer.go`) so it is never written to the vault layer;
  a test in `vaultlayer_test.go` pins that.
- `wshserver_study.go`: every method returns `errors.New("study: not built yet")` (Task 4 replaces them).
- `pkg/study/key.go`: `func Key(text string) string { return chatsuggest.ReplyKey(text) }`; `key_test.go` pins the two vectors in the spec.
- `pkg/study/fsio.go`: the package's only file helpers, which Tasks 2 and 3 both use and must not duplicate:
  `readJSON(path string, v any) error` (missing file → `os.ErrNotExist`; unparsable → a wrapped error) and
  `writeJSON(path string, v any) error` (mkdir, temp file, rename), plus `appendLine(path string, v any) error` for
  `.jsonl`; `fsio_test.go` covers them.
- `studykey.ts`: `studyKey(text): Promise<string>` (same algorithm, `crypto.subtle`); `studykey.test.ts` pins the same vectors.
- `studystore.ts`: `studyStateAtom` (loaded by `StudyStateCommand`, refreshed on `study:changed` part `state`/`today`/`words`, failures logged and leave the last value), `setEnglishOnly(on)`, `setStudyLevel(level)`, `snoozeStudyNudge()`.
- Scenario stubs: four files exporting `export default function (kit) { return []; }` (each task fills its own), registered in `scenarios.mjs` beside `chatSuggestCardScenarios`.
- Run `task generate`; commit the generated files with it.

Acceptance: `go test ./pkg/study -run 'TestKey|TestFSIO'`, `go test ./pkg/wconfig -run 'TestMachineLocal'`, `npx vitest run frontend/app/view/study/studykey.test.ts`, `go build ./...`, `task check:ts` clean.

### Task 2: Study stores: state, levels, notebook, spaced review, counters, notes, recap rule
**Depends on:** Task 1 (uses the wshrpc study types and study.Key)
**Files:** `pkg/study/state.go`, `pkg/study/state_test.go`, `pkg/study/levels.go`, `pkg/study/levels_test.go`, `pkg/study/words.go`, `pkg/study/words_test.go`, `pkg/study/srs.go`, `pkg/study/srs_test.go`, `pkg/study/days.go`, `pkg/study/days_test.go`, `pkg/study/mistakes.go`, `pkg/study/notes.go`, `pkg/study/notes_test.go`, `pkg/study/weekly.go`, `pkg/study/weekly_test.go`, `pkg/study/todaystore.go`

The storage and rules of the spec's "Vault files", "Levels and the Monday rule" and "Spaced review" sections, with no
model calls and no RPC. Every store takes its root dir as a parameter (vault `study/` or machine `study/`) so tests use
`t.TempDir()`; writes go through `fsio.go` (Task 1); a file that does not parse is logged and treated as empty, never
overwritten silently until the next write.

Interfaces other tasks rely on (Task 4):
- `Levels = []string{"Easy","Medium","Hard","Native"}`; `ContextLine(level string) string` (the spec's texts).
- `type Vault struct{ Dir string; Now func() time.Time }` with `State()`, `SetEnglish(on bool)`, `SetLevel(l string)`,
  `Snooze()`, `StateView(machineNotesDir string) wshrpc.StudyState` (OffDays, Nudge = off > 3 days and not snoozed,
  Due/Words from the notebook, TodayDone from today's file).
- Notebook: `AddWords(words []wshrpc.StudyWord)`, `AddLookup(w wshrpc.StudyWord)`, `Review(word, grade string) (wshrpc.StudyWordEntry, error)`,
  `CreditUse(text string, fixes []wshrpc.StudyFix)` (Good once a day per word, tag `you wrote it`), `Words() []wshrpc.StudyWordEntry`.
- `Count(day time.Time, field string, n int)` on `days/YYYY-MM-DD.json`; `LogMistakes(fixes)` to `mistakes/YYYY-MM.jsonl`;
  `MistakeCounts(weeks int) []wshrpc.StudyMistakeCount`.
- `RunWeekly() (*wshrpc.StudyRecap, error)`: the Monday rule, idempotent per ISO week: it does nothing when
  `recaps/YYYY-Www.json` already exists (another machine ran it and the vault synced) or `lastRecapWeek` names the week; writes `recaps/YYYY-Www.json`, moves the level, Vietnamese template reason; `Overview(weeks int) wshrpc.StudyOverview`.
- `type Notes struct{ Dir string }` (machine): `Ensure(session, key, kind, mark string) (wshrpc.StudyNote, bool)` (creates pending, idempotent),
  `Put(n wshrpc.StudyNote)`, `List(session string) []wshrpc.StudyNote`, `Get(session, key string)`; plus `MarkFor(session string, on bool, level string) string`
  (the spec's mark rule, remembering each session's last state in the notes file).
- Today store: `Today(date string) (wshrpc.StudyToday, bool)`, `PutToday(wshrpc.StudyToday)`.

Acceptance (focused tests): `go test ./pkg/study -run 'TestState|TestLevel|TestWords|TestSRS|TestDays|TestNotes|TestWeekly'`
covering: SRS intervals for a new card are 10 min / 1 / 4 / 10 days and grow from a reviewed one; strength caps; Monday
rule up/down/keep and "too few messages"; weekly runs once per week and on a later day of the week when Monday was
missed; no run when that week's recap file already exists; nudge after 3 days off and snooze; marks `on:Easy` on the first message after turning on, `off` once, nothing
after; notes survive reload; a corrupt file reads as empty.

### Task 3: Study model calls: prompts, parsers, mod hooks, headless runner, interview index
**Depends on:** Task 1 (uses the wshrpc study types and study.Key)
**Files:** `pkg/study/prompts.go`, `pkg/study/prompts_test.go`, `pkg/study/parse.go`, `pkg/study/parse_test.go`, `pkg/study/hooks.go`, `pkg/study/hooks_test.go`, `pkg/study/headless.go`, `pkg/study/interview.go`, `pkg/study/interview_test.go`, `pkg/study/practice.go`, `pkg/study/practice_test.go`

The "Model calls" and "Daily practice" sections. Must not reference symbols from Task 2's files (both run at once in
one package; both use Task 1's `fsio.go` helpers and define no file helpers of their own); Task 4 joins them.

- `Classify(prompt string) (kind string, own string, pastes []string, ok bool)`: strips `<pasted_content …>` blocks;
  `reading` when one paste has 80+ words, else `user`; not ok for a command (`/x`, `! x`) or fewer than 3 own words
  (a reading with no own text is still ok).
- `BuildCall(kind, text string, level string) (system, prompt string)` for `user`, `reading`, `reply`; Vietnamese for
  every `Why` and `VI:`; office tone, not over-polite.
- `ParseNote(kind, answer string) (wshrpc.StudyNote, bool)` for the tagged-line formats (tolerant of extra prose,
  bullets, case); 0 FIX lines with BETTER → verdict `good` only if a GOOD line exists, else `fix`.
- `Hooks` (mirror `pkg/chatsuggest/hook.go`, smaller): `Begin(session, kind, key, system, prompt) string` (call key =
  session + key + nonce), `End(callKey, text string, failed bool) (session, key string, ok bool)`,
  `Await(ctx, session, key string, appear, max time.Duration) (string, bool)`.
- `RunHeadless(ctx, system, prompt string) (string, error)`: claude on haiku via `consult` as `chatsuggest.RunClaude`
  does, its own temp work dir, effort low; a semaphore of 2.
- `Index` over the notes folder: split `.md`/`.tex` at headings, unit id `relpath#heading`, cache file with mtimes,
  `Tag(ctx, run)` batches untagged units into one haiku call (`intro`/`star`/`technical`), `Pick(kind) (Unit, bool)`
  least recently used, `MarkUsed(id)`.
- `GenerateQuestions(ctx, run, star, tech Unit) (starQ, techQ string, err)`; built-in fallback lists (10 each);
  `CheckAnswer(ctx, run, question, answer string) (fixes []wshrpc.StudyFix, aloud string, err)` (`ALOUD:` ≤ 60 words).
- Every function that runs a model takes the runner as a parameter (`func(ctx, system, prompt string) (string, error)`) so tests stub it.

Acceptance: `go test ./pkg/study -run 'TestClassify|TestBuildCall|TestParseNote|TestHooks|TestIndex|TestPractice'`
covering the three user shapes, reading with and without own text, a paste of 79 vs 80 words, a reply with no WORD
lines, garbled answers (not ok), Begin/End/Await order both ways and the timeout, heading split for md and tex, LRU pick,
re-tag only changed files, the fallback questions with no folder.

### Task 4: Study RPCs in wavesrv
**Depends on:** Task 2 (uses the stores, rules and Notes), Task 3 (uses Classify, BuildCall, ParseNote, Hooks, the runner and the practice functions)
**Files:** `pkg/wshrpc/wshserver/wshserver_study.go`, `pkg/study/service.go`, `pkg/study/service_test.go`

Replace Task 1's stubs with `study.Service` (one per wavesrv, `sync.OnceValue`, vault dir from `memroots.VaultRoot()`,
machine dir under `wavebase.GetWaveDataDir()`), following the spec's flow diagram:

- `StudyPrompt`: eligible + on → `Classify`, `Notes.Ensure` (with `MarkFor`), counts the study message, returns `ContextLine(level)`; off → records an `off` mark when due, returns "".
- `StudyHookBegin`: off or not eligible → empty; `user` → Ensure + `BuildCall`; `reply` → only when the session's last prompt was a study message; returns the call and registers it in `Hooks`.
- `StudyHookEnd`: `ParseNote`; on ok store `done`, notebook words (`AddWords`), `LogMistakes`, counters (English vs Vietnamese, mistakes, replies), `CreditUse`; on failure store `failed`; publish `study:changed` (`notes`, plus `words` when words were added).
- `StudyNoteAsk`: stored done/failed → return it; else `Hooks.Await` (2 s / 10 s), else `RunHeadless`; store the outcome.
- `StudyCount`, `StudyWords`, `StudyWordAdd` (source lookup, tag `looked up`), `StudyReview`, `StudyOverview`, `StudySet` (publish `state`).
- `StudyState`: runs `RunWeekly` at most once per calendar day before answering (publishes `overview` when a recap was written).
- `StudyToday`: builds the day's three items once a day (index tag + `GenerateQuestions` on the headless runner; built-ins without a folder), `StudyTodayCheck`: `CheckAnswer`, store, count practice, `Summary` once all three are done.
- Every error is logged with `study:` and returned to the caller; no panic reaches the RPC layer.

Acceptance: `go test ./pkg/study -run 'TestService'` with a stub runner and temp dirs: prompt while on → context line +
pending note + mark; begin/end → done note, words in notebook, mistakes logged, event published (stub publisher); end
failed → failed note; ask with no mod → headless runner used once; prompt while off → "" and one `off` mark; weekly
runs from StudyState once.

### Task 5: wsh: `study begin/end` and the context line on UserPromptSubmit
**Depends on:** Task 1 (uses the generated wshclient study commands)
**Files:** `cmd/wsh/cmd/wshcmd-study.go`, `cmd/wsh/cmd/wshcmd-study_test.go`, `cmd/wsh/cmd/wshcmd-agenthook.go`, `cmd/wsh/cmd/wshcmd-agenthook_test.go`

- `wsh study begin`: stdin JSON `{"kind","session","text"}`, block from `WAVETERM_BLOCKID`; prints one JSON line
  `{"key","system","prompt"}` or nothing (exit 0) when wavesrv says there is nothing to do. `wsh study end --key K
  [--failed]`: stdin is the model's text. Modelled on `wshcmd-chatsuggest.go`.
- `agent-hook` on `UserPromptSubmit` (claude path, not `--shadow`), when `reportsToBlock`, not nested and
  `ARC_RUN_AGENT` unset: after the status publish, call `StudyPromptCommand{BlockId, Session: ev.SessionID, Prompt:
  ev.Prompt}` with a 2 s timeout and, when `Context` is non-empty, write
  `{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":…}}` to stdout. Any error: print
  nothing, `hookDebugLine` it. Factor the output builder as a pure func (`studyContextOutput(ctx string) string`).

Acceptance: `go test ./cmd/wsh/cmd -run 'TestStudyContextOutput|TestStudyBeginParse|TestAgentHookStudy'` (empty
context → no output; a run agent → no RPC made; JSON shape exact).

### Task 6: arc mod: corrections and reply summaries in the agent's claude; the `/study` skill
**Depends on:** Task 1 (Verify names `./pkg/study/...`, the package Task 1 creates)
**Files:** `claude/arc-mod/hooks/study-core.ts`, `claude/arc-mod/hooks/study-core.test.ts`, `claude/arc-mod/hooks/register.ts`, `skills/study/SKILL.md`, `skills/skills.go`, `skills/skills_test.go`, `docs/reference/dev-workflow.md`

- `study-core.ts` (pure, like `suggest-core.ts`): `STUDY_MODEL = "haiku"`, effort low, `maxTokens` ~1500, `timeoutMs`
  5000; `wantsStudy({inArc, engineTree, agentId, originKind, isCommand})`; `beginArgs()`, `beginPayload(kind, session,
  text)`, `parseBegin(stdout)`, `endArgs(key, failed)`.
- `register.ts`: in `prompt.submit`'s `keep()`, for the person's own prompt (`endsTurnSay(e.origin.kind)`, not a
  command, `active`, not an engine tree), `void studyCall($, "user", e.text)`; in `turn.complete`, beside
  `suggestReplies`, `void studyCall($, "reply", e.answer)`. `studyCall` mirrors `suggestReplies`: begin → nothing
  printed means return → `$.model.complete` → `end` (failed when no text); never throws, logs to debug, never appends
  to the session. Session id: `await $.session.id()` (as `register.ts` already reads it), passed in the payload.
  No `setTimeout`; every hook keeps its `.catch(passOn)`.
- `skills/study/SKILL.md` (`name: study`): `/study` + a pasted text: explain the hard words and phrases (Vietnamese
  gloss, the sentence it sits in), then ask 3 comprehension questions one at a time in English; the person answers in
  English (arcterm corrects those). Add `study` to the `//go:embed` line; extend `skills_test.go` the way
  `TestVisualSkill` pins its skill (frontmatter name); add `study` to the skills list in dev-workflow "Skills".

Acceptance: `npx vitest run claude/arc-mod/hooks/study-core.test.ts`, `go test ./skills -run 'TestStudySkill'`,
`claude plugin validate claude/arc-mod` passes.

### Task 7: Composer toggle and English placeholder
**Depends on:** Task 1 (uses studystore)
**Files:** `frontend/app/view/study/studytoggle.ts`, `frontend/app/view/study/studytoggle.test.ts`, `frontend/app/view/study/studytoggle.tsx`, `frontend/app/view/agents/chatfooter.tsx`, `frontend/app/view/agents/chatboxstate.ts`, `frontend/app/view/agents/chatboxstate.test.ts`, `frontend/app/view/agents/chatpane.tsx`, `scripts/cdp/scenarios-study-toggle.mjs`

Board `Toggle.dc.html`. Off: plain text chip `English: off`; on: accent pill `English only · all agents` + level chip
(`Easy`), in the footer row beside model and permission mode, on every Claude agent's Chat except a run agent's. A click
flips it for all agents (`setEnglishOnly`). When on, the placeholder (`chatboxstate.ts`) reads `Write to <agent> in
English. Stuck? Vietnamese is fine.` (the waiting-turn variant keeps its own wording in English too); `chatpane.tsx`, `boxPlaceholder`'s caller, passes
the toggle state. Pure label and
placeholder logic in `studytoggle.ts` / `chatboxstate.ts` with tests.

Acceptance: `npx vitest run frontend/app/view/study/studytoggle.test.ts frontend/app/view/agents/chatboxstate.test.ts`.
Scenario `study-toggle` (in `scenarios-study-toggle.mjs`, study RPCs stubbed): step "off" shows `English: off` and the
normal placeholder; step "click on" clicks it, asserts `StudySet{englishOnly:true}` reached the stub, the pill reads
`English only · all agents` with `Easy`, and the placeholder is the English one; step "other agent" switches to a
second fixture agent and sees the same pill; screenshot each.

### Task 8: Chat: correction box, Reading card, reply summaries, toggle lines
**Depends on:** Task 1 (uses studystore, studyKey and the study RPCs)
**Files:** `frontend/app/view/study/chatstudy.ts`, `frontend/app/view/study/chatstudy.test.ts`, `frontend/app/view/study/chatstudystore.ts`, `frontend/app/view/study/chatstudyview.tsx`, `frontend/app/view/agents/chatconversation.tsx`, `scripts/cdp/scenarios-study-chat.mjs`

Board `Chat.dc.html` items 1-7 and the thin line of `Toggle.dc.html`.

- `chatstudystore.ts`: per-session notes atom family, loaded with `StudyNotesCommand` when Chat mounts a session and on
  `study:changed {part: notes, session}`; a note still `pending` 6 s after first drawn, or a reply after a study message
  with no note, triggers one `StudyNoteAsk`.
- `chatstudy.ts` (pure): match notes to Chat items by `studyKey` (a "you" item's text; an "agent" item's last prose
  text), which items get a `mark` line, and what a note draws (box rows per verdict; Reading card fields).
- `chatstudyview.tsx`: under a you-bubble, right-aligned to it: `Checking your English` (muted, fades out when the note
  lands or fails); `Better` / `Fix` (strikethrough wrong → right, Vietnamese why) / `Also`; `Good` + `Also`; `In EN` +
  `Also`; for a paste the **Reading** card (your corrected text, word chips with `added to Notebook`, folded In short /
  Tóm tắt tiếng Việt). Under a study reply: two folded rows `In short` and `Tóm tắt tiếng Việt` (use the existing
  `Fold`); opening them calls `StudyCount` (`short-opened` / `vi-opened`). A `mark` draws a thin centered line
  `English only on · Easy` / `English only off` above its message. A failed note draws nothing.
- `chatconversation.tsx`: only the hooks to draw these beside `YouBubble` and after an agent item; no logic there.

Acceptance: `npx vitest run frontend/app/view/study/chatstudy.test.ts` (matching by key, mark placement, each verdict's
rows, pending → ask after 6 s decision as a pure function of times). Scenario `study-chat` (fixture conversation, notes
from the stubbed `StudyNotesCommand`): steps "fix" (Better/Fix/Also under an English message with mistakes), "good",
"vietnamese" (In EN), "checking" (pending note shows the muted line; then the stub's note lands and the line is gone),
"reading" (paste card with words and `added to Notebook`), "reply folded" (both rows closed), "vi open" (click Tóm tắt
tiếng Việt, its text shows, `StudyCount vi-opened` reached the stub), "mark" (the `English only on · Easy` line above the
first study message), "off mark" (the `English only off` line above the first message sent after turning it off),
"short open" (click In short: its English text shows, `StudyCount short-opened` reached the stub), "failed" (a note
in state `failed` draws nothing under its bubble, no muted line), "remount" (switch to another surface and back: the
notes are drawn again from `StudyNotesCommand`, and opening the session from Library's Conversations draws them too);
screenshot each.

### Task 9: Study surface: Overview and Words with the review card
**Depends on:** Task 1 (uses studystore and the study RPCs)
**Files:** `frontend/app/view/agents/agents.tsx`, `frontend/app/view/agents/surfaceorder.ts`, `frontend/app/view/agents/surfaceorder.test.ts`, `frontend/app/view/agents/cockpitprefsstore.test.ts`, `frontend/app/view/agents/navrail.tsx`, `frontend/app/view/agents/cockpitshell.tsx`, `frontend/app/view/agents/surfacecontext.ts`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `scripts/cdp/attach.mjs`, `frontend/app/view/jarvis/address.ts`, `frontend/app/view/jarvis/address.test.ts`, `frontend/app/view/jarvis/openref.ts`, `frontend/app/view/jarvis/openref.test.ts`, `frontend/app/view/study/studysurface.tsx`, `frontend/app/view/study/studyoverview.tsx`, `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`, `frontend/app/view/study/studywordsview.tsx`, `docs/keyboard-shortcuts.md`, `scripts/cdp/scenarios-study-surface.mjs`

Boards `Dashboard.dc.html`, `Words.dc.html`. Add `"study"` to `SurfaceKey`, the rail after Usage (`RAIL_ORDER`,
`CORE_ITEMS`, an icon), `SURFACE_ORDER` appended last (Ctrl+8), leader `g e` (`g s` is Conversation History), every `Record<SurfaceKey, …>` and
`SURFACE_LABEL` in `attach.mjs`; grep `"usage"` across `frontend/` and `scripts/cdp/` for any other exhaustive list.
Add the addresses `study:overview` and `study:words` to the router (`address.ts` `parseAddress`, `openref.ts`
`openTarget`), with tests, so the rail's `Review N cards` (Task 10) opens Words through `openAddress`.

- **Overview**: header (`English only is on for all agents · level Medium since …`), tabs Overview / Words (`N due`),
  range 4 weeks / 12 weeks / All (`StudyOverviewCommand`); the Monday recap card (old → new level, reason, `Keep <old>`
  → `setStudyLevel(old)`, `Change level` → a level menu), top mistakes, 10 words + `Review these 10`; four tiles; two
  single-series charts (mistakes per message by week; level by week, a step line over the four levels) drawn as inline
  SVG per the dataviz rules (tokens only); the mistakes table; past recaps; empty states when there is no data yet.
- **Words**: search, filters All/Due/New/Learning/Known, rows (word, Vietnamese, the sentence with the word bold,
  strength 4 dots, next review); the review card: the sentence with a gap, Vietnamese hint, `Space` shows the answer
  (word, ipa · pos, `Also heard`), `1`-`4` grade Again/Hard/Good/Easy with each one's next interval
  (`StudyReviewCommand`), `N left`, done state. Keys via `useKeybindings` on this surface only, not in text fields;
  added to `bindings.ts` and `docs/keyboard-shortcuts.md`.
- Pure logic (filters, search, strength bucket, next-interval labels mirroring Task 2's rule, review queue order, chart
  scales) in `studywords.ts` with tests.

Acceptance: `npx vitest run frontend/app/view/agents/surfaceorder.test.ts frontend/app/view/agents/cockpitprefsstore.test.ts frontend/app/store/keybindings/bindings.test.ts frontend/app/view/study/studywords.test.ts frontend/app/view/jarvis/address.test.ts frontend/app/view/jarvis/openref.test.ts`.
Scenarios in `scenarios-study-surface.mjs` (stubbed RPCs): `study-surface-overview` steps "recap" (recap card with Easy
→ Medium and both buttons; Keep Easy calls StudySet{level:Easy}), "tiles and charts" (four tiles, both charts drawn),
"range" (12 weeks asks StudyOverview{weeks:12}), "mistakes and words" (the mistakes table rows with this-week and
12-week counts; the 10 words; `Review these 10` opens Words with those cards), "empty" (no data); `study-surface-words` steps "list" (rows, filter Due
narrows), "card" (gap shown; Space reveals the answer; key 3 calls StudyReview{grade:good} and the next card shows),
"done" (no cards left). Screenshot each; the "recap" step also takes `await h.whatsnewShot("study-mode")` (written to the run's out dir).

### Task 10: Rail Study tab: Today and Notebook
**Depends on:** Task 1 (uses studystore and the study RPCs)
**Files:** `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/agentrailpanel.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/study/studyrail.tsx`, `frontend/app/view/study/studytoday.ts`, `frontend/app/view/study/studytoday.test.ts`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/study/studynotebookview.tsx`, `scripts/cdp/scenarios-study-rail.mjs`

Board `Study.dc.html`. A `study` RailTab, always visible for a Claude agent, last in the strip, fixed 300px
(`wideTabOf` → null); a dot on it while `TodayDone < 3` or `Nudge`. Two sub-tabs:

- **Today**: the nudge line when `Nudge` (`English only has been off for N days…`, `Turn it back on` → `setEnglishOnly(true)`,
  `Not this week` → `snoozeStudyNudge()`); three step chips; the current question with its `from <file>` line; a
  textarea and `Check` (`StudyTodayCheck`, a busy state, an error line on failure); the Fix rows, **Read this aloud**
  with `Listen` (`translatespeech.ts` `speak(text, "en")`, disabled with `cannotSpeak`'s reason), `Next: …`; the done
  summary; with no notes folder a `Pick your interview notes folder` link (Tauri folder dialog, then `SetConfigCommand`
  `study:notesdir` on the machine's settings).
- **Notebook**: `Review N cards` (`openAddress(model, "study:words")`, a string address, so it compiles without Task 9; the route Task 9 adds answers it once both merge), word rows (word, pos ·
  Vietnamese, the quoted sentence, `you looked up` tag), `Mistakes you repeat` with counts; the empty state line from
  the board.

Acceptance: `npx vitest run frontend/app/view/agents/agentrailtabs.test.ts frontend/app/view/study/studytoday.test.ts`
(tab order and width, dot rule, which item is current, summary state). Scenario `study-rail` (stubbed RPCs): steps
"today start" (first question, empty answer, Check), "checked" (type an answer, Check, Fix rows and Read this aloud
show, Listen present), "done" (all three done: summary line, no dot), "nudge" (OffDays 4: the line and both buttons;
Turn it back on calls StudySet), "notebook" (words and mistakes), "notebook empty"; screenshot each.

### Task 11: Quick translate: count lookups, Add to notebook
**Depends on:** Task 1 (uses the study RPCs)
**Files:** `frontend/app/view/agents/translatemodel.ts`, `frontend/app/view/agents/translatemodel.test.ts`, `frontend/app/view/agents/translatestore.ts`, `frontend/app/view/agents/translatestore.test.ts`, `frontend/app/view/agents/translatepanel.tsx`

`isEnglishLookup(source, pair)` (pure): the source language is English and the text is 1-4 words. On such a result,
`StudyCountCommand{event: lookup, key: studyKey(word)}` once per translate result (the store remembers which result it
counted; the server counts every lookup call), toggle on or off; an `Add to notebook` button
calls `StudyWordAddCommand{word, vi: result, source: lookup}` and turns into `Added` (an error shows inline). Nothing
changes for other lookups.

Acceptance: `npx vitest run frontend/app/view/agents/translatemodel.test.ts frontend/app/view/agents/translatestore.test.ts`.
The scenario step that shows the button and its click is `study-rail` "lookup", which Task 12 adds (this task owns no
scenario file).

### Task 12: Docs, changelog, hand checks, and the lookup scenario step
**Depends on:** Task 4 (documents the service it lands), Task 5 (documents the hook's context line), Task 6 (documents the mod calls and /study), Task 7 (hand checks for the toggle), Task 8 (hand checks for Chat's notes), Task 10, Task 11 (the lookup step drives its button)
**Files:** `CHANGELOG.md`, `docs/hand-checks.md`, `docs/open-issues.md`, `docs/reference/architecture.md`, `scripts/cdp/scenarios-study-rail.mjs`

- `CHANGELOG.md` Unreleased `Added`: one big line for English study mode, written for the person, ending
  `<!-- big -->` and `<!-- shot: none -->` (workers run no CDP, so no picture can land in the tree; a hand check below
  retakes it; follow dev-workflow "CHANGELOG markup"), plus a `try:` for the Study surface binding.
- `docs/reference/architecture.md` section: `pkg/study`, the flow, where files live.
- `docs/open-issues.md` "RAM watch": the headless fallback claude (~470 MB a call, at most 2 at once) and how to measure it.
- `docs/hand-checks.md` `- [ ] (arcterm) …` lines for what no scenario can watch: a live agent replies at Easy level;
  a real correction lands 1-2 s after send; the fade of `Checking your English`; Listen speaks; the notes folder picker;
  the changelog picture: run `node scripts/whatsnew-shot.mjs study-mode` on the Study surface and swap the line's
  `shot: none` for the comment it prints.
- `scenarios-study-rail.mjs`: add step "lookup" to `study-rail`: open Quick translate with an English word (stubbed
  translate RPC), see `Add to notebook`, click it, the stub got `StudyWordAdd{source: lookup}`, the button reads `Added`.

Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes with the new line; the `study-rail` "lookup" step is in the scenario.
