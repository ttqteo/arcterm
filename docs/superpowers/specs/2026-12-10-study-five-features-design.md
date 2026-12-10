# English study mode: five more features

**Date:** 2026-12-10
**Builds on:** `docs/superpowers/specs/2026-12-09-english-study-mode-design.md` (study mode, `pkg/study`, the Study
surface) and `docs/superpowers/specs/2026-12-09-study-tips-design.md` (the Tips tab).
**Brainstorm:** `.superpowers/brainstorm/study-five-features/brainstorm.json`

## Why

The person started using English study mode and did not know how to use it well. They asked for five things, all of
them:

1. A way to add words to learn from what they read.
2. English-first meanings: a Vietnamese word-for-word gloss does not carry what an English word means.
3. A test of their English after a period, beside the Monday rule, which measures how they write at work, not what they
   can do.
4. A study agent that opens in no project.
5. A first-time guide that shows how to use study mode.

## What is there today (recon)

- **Meanings are Vietnamese only.** `StudyWord` and `DeckWord` carry `vi` and no English definition
  (`pkg/wshrpc/wshrpctypes_study.go:218`, `pkg/study/decks.go:27`). The three word lists (`pkg/study/decks/office.json`,
  `academic.json`, `interview.json`) hold 150 words each, 450 in all, each with `vi`, `pos`, `ipa` and `sentence`. The
  reading and reply prompts ask for `WORD: word | meaning in Vietnamese | …` (`pkg/study/prompts.go`). Cards show `vi`
  as the hint (`frontend/app/view/study/studywordsview.tsx:524-529`); Today shows it after the word
  (`studytodayview.tsx:206`).
- **Adding a word by hand exists.** `StudyWordAddCommand` (`pkg/study/service.go:751`), used today only by Quick
  translate's Add to notebook (`translatestore.ts`, `translatepanel.tsx`).
- **Chat's selection bar and menu** (`frontend/app/view/agents/chatquotemenu.tsx`): the bar has Reply (`q`), Copy (`c`)
  and Ask privately (`a`); the right-click menu adds Save as idea, Save for later and Add note. `w` is free.
- **No folder exists.** The launcher's Project column ends with No folder: `~/.arc/no-folder`, an empty folder wavesrv
  creates and marks trusted for Claude Code (`jarvis.EnsureNoFolder`, `frontend/app/view/agents/launcher.ts:278`). Its
  agents are filed under No folder in the tree.
- **A tour exists.** The Jarvis tour (`frontend/app/view/jarvis/jarvistour.ts`, `jarvistourcontent.ts`,
  `jarvistourview.tsx`, `jarvistourstore.ts`): a spotlight on a surface's data attributes with a card; a step whose
  target is missing shows its card in the middle.
- **A voice exists, a microphone does not.** Quick translate's Listen (`translatespeech.ts`) reads English aloud. arcterm
  has no microphone input.
- **The study model calls** run on haiku through `pkg/study/headless.go` (`HeadlessModel = "haiku"`), one `Runner` each,
  stubbed in tests.

## Decisions

### 1. English-first meanings

Each word gets a short, simple English definition, like a learner's dictionary, plus one close word (a synonym):
"bottleneck: the one slow part that slows down the whole system ≈ choke point". Vietnamese comes second:

- In the Words list and on Today: small, under the definition.
- On the review card: hidden until the person taps it (or presses a key), so they think in English first.

**Where definitions come from:**

- The 450 list words get a `def` and a `syn` field, written once and committed in `pkg/study/decks/*.json`.
- Words picked from replies and pastes get them from the same haiku call that picks them today: the `WORD` line gains
  two fields.
- A word added by hand (decision 3) or from Quick translate gets them from one haiku call when it is added.
- Words already in the notebook get them the first time they show, one haiku call each, then saved.

`StudyWord` gains `def` and `syn` (Go type → `task generate`). *Agent's call:* `syn` is a new field beside `also`;
`also` stays "Also heard" (another use of the word) on the card, and `syn` is one close word shown after the
definition. No migration.

*Agent's call (old notebook words):* the first time Words opens after the update, the words with no `def` go to haiku in
batches of 20, one call per batch, one batch at a time, in the background. Until a word is filled, the list shows its
Vietnamese as today and the card shows Vietnamese as the hint. List words need no call: `addListWords` copies `def` and
`syn` from the decks.

### 2. Add words from Chat

Select a word or phrase in Chat: the selection bar gets a fourth button, **Add to words**, on the `w` key, and the
right-click menu gets **Add to words** too. It saves the word with the sentence it came from.

### 3. Add a word by hand

The Words tab gets a **+ Add word** box for words read outside arcterm, with an optional sentence.

Every add (this box, Chat's `w`, Quick translate) makes one haiku call that fills the definition, synonym, Vietnamese,
part of speech and IPA, using the sentence when there is one, so a word like "run" gets the meaning it has there. A
selection of more than 6 words is refused with a short line (pick a word or a phrase). A word already in the notebook
is not added twice: the toast says it is there. A new word is tagged "you added" and is due for review the next day.

### 4. Monthly test

The test checks three skills:

- **Writing:** a short email or an explanation of the person's work, about 120 words.
- **Reading:** a text of about 300 words and 5 questions.
- **Listening:** arcterm reads a short passage aloud with the Listen voice; 3 questions.

No speaking: arcterm has no microphone input (see Later).

**How it runs.** A Test tab on the Study surface. From the first working day of a month the Study rail shows a dot
until that month's test is taken; it can be taken any day of the month, once. It takes about 25 minutes. Sonnet writes
the reading and listening texts and questions for the person's work (software, interviews) and grades: a CEFR level
(A2, B1, B2, C1) for each skill, one overall, and two lines on what to work on. Reading and listening answers are scored
right or wrong; writing is graded on a rubric (grammar, words, clarity). Results are saved in the vault and drawn on
Overview as a line per skill, month by month. The result is rough, not an official level, and the page says so.

**It never changes the level by itself.** When the overall result and the person's level disagree by a lot (for example
B2 while on Easy), the result says so and offers Change level; the person decides. The Monday rule stays the only rule
that moves the level.

*Agent's call (CEFR and levels):* A2 = Easy, B1 = Medium, B2 = Hard, C1 = Native. The test suggests a level only when
its overall result is two or more steps from the person's level, and Change level moves to the mapped level.

*Agent's call (an unfinished test):* a started test is saved as it goes in the vault month file
(`study/tests/YYYY-MM.json`, state in progress). The texts and questions are saved when Sonnet writes them, so a resume,
on any machine, shows the same ones. The month's one attempt counts on submit; the rail dot stays until then.

### 5. New study agent

A **New study agent** button on the Study surface and in the palette. It starts a Claude agent in No folder
(`~/.arc/no-folder`), so it cannot touch code. Its first message makes it the person's English tutor: it greets them and
asks one easy question about their work or their day, at their level. They can paste a text any time and it runs
`/study`. It is **always in English mode**: the person's answers are corrected and it writes at their level even when
English only is off; every other agent still follows the switch (builder question 1). The agent carries a study mark
from its launch (for example in its block's meta or environment) that wavesrv reads where it decides who gets
corrected (`studyAppliesTo` and its Go side), so the hook adds the level's context line and the correction runs for it
whatever the toggle says.

*Agent's call:* its messages count toward the Monday rule like any agent's: the answers are real English writing.

### 6. First-time guide: a tour

The first time the Study surface opens, a tour like Jarvis's (reusing the Jarvis tour code) walks through about 8 steps
with a spotlight and a card: the English only toggle (in Chat), a correction under a message, a Say line (Vietnamese
inside English), Today, Words (review keys `Space` and `1`-`4`), Overview and the Monday recap, the monthly Test,
`/study` and the study agent. Each card says what to do and how often (every day, every week, every month), in English
at the person's level. A step whose place is on another surface shows its card in the middle, as the Jarvis tour does.
Tips gets a **Take the tour again** link.

## Left to the builder

- The tour's exact words.
- Writing the 450 definitions and synonyms once: one script over the word lists, checked by hand on a sample, then
  committed.
- The test's prompts, the CEFR rubric and the passage lengths.
- The file format of test results in the vault (`study/tests/YYYY-MM.json`).
- The shape of the Overview chart for test results.
- The toast and error lines for adding words.
- The first message that makes the study agent a tutor.

## Later (not in this spec)

**Speaking from the iPhone.** The Claude iPhone app is a separate app: arcterm cannot read or grade what was said there.
arcterm's own phone page (`docs/remote-phone.md`, Remote mode) can drive an agent, and the iPhone keyboard's mic turns
speech into text with no new code. A later speaking part could ask a question on the phone and grade the dictated
answer, more kindly than writing, since speech-to-text errors would count as mistakes.

## Testing

- Go: `pkg/study` tests for the new `WORD` fields, the add path (dedupe, the 6-word limit, the haiku fill stubbed), the
  test's grading parse, the month's dot and the level suggestion. `TestDecksWellFormed` checks every list word has
  `def` and `syn`.
- Frontend: pure helpers with tests beside them (the card's Vietnamese-on-tap state, the tour steps, the test's state);
  `task check:ts`.
- UI: CDP scenarios for the Words tab (add box, card), the Test tab, the tour's first step and Chat's selection bar with
  the `w` button. `arc:ux-check` once the UI work is done.
- `CHANGELOG.md`: one `<!-- big -->` line per feature a person would open.

## Builder's decisions (lead, 2026-12-10)

Made by the run's lead with nobody at the cockpit; each says why.

### Wire and storage

- **One interface task first.** Every `wshrpc` type, the four test RPCs, the Service's new Config fields and the Study
  surface's skeleton (a fourth tab, the New study agent button, the tour's mount) land first as stubs, so the five
  features then build beside each other instead of in one chain.
- **`StudyWord` gains `def` and `syn`; `StudyDailyWord` gains `def`** (Today shows the definition under the day's
  words). New sources `hand` (the Words tab's box) and `chat` (Chat's Add to words). `StudyWordAddCommand` now answers
  `CommandStudyWordAddRtnData{word, existed}`: "already there" is not an error, and the toast needs to tell it apart.
- **An add saves at once and fills in the background.** The haiku fill takes 3-5 s; the RPC answers as soon as the word
  is saved, and the fill (definition, synonym, Vietnamese, part of speech, IPA, using the sentence) is saved when it
  answers, with a `words` event. A failed fill leaves the word without `def`, and the backfill (below) fills it later:
  one path for every missing definition. Quick translate's Add keeps its source `lookup` and its tag "looked up";
  `hand` and `chat` words get the tag "you added", are not Waiting, and are due from the start of the next local day.
- **The 6-word limit** is enforced in Go (`WordAdd` refuses more than 6 words with "Pick a word or a short phrase (6
  words at most)"); the frontend checks the same limit first so the line shows without a round trip.
- **Backfill:** `Words()` starts a background backfill when none is running and some word has no `def`: batches of 20,
  one haiku call each, one at a time. A failed batch ends it; the next `Words()` read at least 10 minutes later starts
  again. List words never need it (`daily.go` copies `def`/`syn` from the decks).
- **The study agent's mark is its block's environment:** it is launched with `cmd:env` `ARC_STUDY_AGENT=1`. wavesrv
  reads it through a Config func `StudyAgent(blockId) bool` (block meta `cmd:env`), asked only when the toggle is off,
  so `Prompt`, `HookBegin` and `NoteAsk` treat that block as on. No new meta key, so no `task generate` for meta and
  nothing in the hook or the mod changes. Cockpit side, `studyAppliesTo`'s facts gain `study`, read from the block's
  `cmd:env`; the composer chip on a study agent shows a fixed pill "English · tutor" (always on, no click) instead of
  the toggle.
- **The study agent** is a sonnet Claude agent in No folder labelled "English tutor"; it is told to run the `/study`
  skill on a pasted text.

### Monthly test

- **Vault file** `study/tests/YYYY-MM.json`: `{month, state, started, writingprompt, writing, reading, listening,
  result}`; `state` is `in-progress` or `done` (no file is `none`). Reading and listening are `{text, questions}`, each
  question `{question, choices[4], answer, picked}`. **Questions are multiple choice (4 choices)** so scoring is
  deterministic and needs no model. The cockpit never gets `answer` (sent as -1) nor the listening text before submit.
- **Sonnet** runs through the same headless runner with model `sonnet`, a 3-minute timeout, sharing the two slots.
  One call writes the writing task, the reading text (~300 words, 5 questions) and the listening passage (~120 words, 3
  questions), pitched B2-C1 with questions from easy to hard so the score separates levels. One call at submit grades
  the writing (CEFR + a rubric line each for grammar, words, clarity) and writes the two "work on" lines.
- **CEFR of reading and listening from the score** (Go, tested): share right ≥ 0.9 → C1, ≥ 0.65 → B2, ≥ 0.4 → B1,
  else A2. **Overall** is the mean of the three levels' indexes, rounded down. Deterministic and testable; the model
  judges only the writing.
- **Level suggestion:** A2 = Easy … C1 = Native; `Suggest` is set only when overall is two or more steps from the
  person's level at submit. The result never changes the level.
- **The dot:** `StudyState.testdue` is true from the first Monday-Friday day of the month until that month's test is
  done; `studyTabDot` adds it. The test can be started any day of the month; Start on an in-progress test answers that
  test, on a done one is an error.
- **A test left unfinished at the month's end** stays in its month's file, in progress, and is never shown, graded or
  drawn: that month counts as not taken, and the new month offers a fresh test. Its texts were written for that month's
  one attempt, and carrying it over would give one month two attempts.
- **Listening** reads the passage with Quick translate's Listen voice (`translatespeech.ts`), at most 2 plays, the text
  hidden until the result. No timer: the page says "about 25 minutes".
- **Overview** draws the results as one line per skill (A2-C1 on the y axis), month by month, under the existing
  charts, only when there is at least one result, with "A rough level, not an official one".
- **Tab order:** Overview, Words, Tips, Test (Test last keeps the existing tab keys; the one scenario that lists the
  tabs, `study-surface-overview`, is updated with it).

### Tour

- **Its own content and view, the Jarvis tour's model:** `studytour.ts` holds the steps (English only, one language),
  `studytourview.tsx` reuses `jarvistour.ts`'s `stepView`/box math and `jarvistouractions.ts`'s `targetRects`. The
  first-open flag is `localStorage` `study.tour.offered`, as Jarvis keeps its own; the CDP harness sets it so other
  scenarios never see the tour. The tour shows itself on first open (no offer step): the spec says it walks through on
  first open.
- **Steps** (8): English only toggle, a correction, a Say line, Today (these four live on the Agent surface: centered
  card), Words (`Space`, `1`-`4`), Overview + Monday recap, the monthly Test, `/study` + New study agent. Targets are
  data attributes that exist or the interface task adds: `[data-study-tab-btn=…]`, `[data-study-new-agent]`.
- **One text, in simple English** (Easy level), instead of a version per level as decision 6 says ("at the person's
  level"): every level reads Easy English, the tour is read once or twice, and four versions of eight cards would be
  four times the text to keep right for no gain. Changed from the spec.
- **Keys** come from `buildStudyTourBindings` in `bindings.ts`, gated on its own `studyTourAtom`, so the Jarvis tour's
  keys and the study tour's never act on each other.

### Waiting words

- A word tagged "you added" never waits behind the day's list (`waitFunc`): it is due the next day, as decision 3 says,
  whatever the day's list holds.

### Changelog and hand checks

- **CHANGELOG lines and hand-check lines are written by one last docs task**, not per task: parallel tasks cannot share
  a file, and Unreleased already has 2 big lines out of 5. Three big lines (`<!-- shot: none -->`): adding words with
  English meanings, the monthly test, the study agent. The tour and Chat's `w` are plain lines.
