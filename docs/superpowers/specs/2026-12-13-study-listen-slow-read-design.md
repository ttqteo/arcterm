# English study mode: Listen and the slow read

## Why

The person reads their agents' long English replies, skims them, misses ideas and tires before the end. Study mode
corrects what they write, keeps their words, sets typed questions and a monthly test, and folds an "In short" under each
reply, but nothing trains reading a long text all the way through. Two habits help a learner here: listening while
reading, so the eye follows the voice, and one slow, full read a day with a check of the main idea, which trains
attention the way short feeds wear it down. This spec adds both, from the person's own work text, at their level.

## What is there today (recon)

- Read aloud: `frontend/app/view/agents/translatespeech.ts` (`speak`, `cannotSpeak`, `stopSpeaking`,
  `useSpeechVoices`): the OS's voices through the Web Speech API, no network and no memory while silent. Quick
  translate, Today's Listen (`studytodayview.tsx`) and the monthly test's listening part use it.
- The rows under a study reply: `chatstudyview.tsx` `StudyReply` (In short, Tóm tắt tiếng Việt), drawn for the
  replies the arc mod summarises (`claude/arc-mod/hooks/study-core.ts` `replyWorthSummary`).
- A reply's blocks: Focus read's `proseBlocks` (`frontend/app/view/agents/chatfocusreadview.ts`) walks a reply's prose
  into text, code, table and card blocks.
- The reply's text reaches wavesrv in `StudyHookBegin` with kind `reply` (`pkg/study/service.go` `HookBegin`), once the
  study checks pass (English on for the block, the session's last prompt a study message).
- Today's practice is checked with one haiku call (`TodayCheck`, through `Service.run`); the day counters are
  `pkg/study/days.go` `Day` in the vault; the Overview counts practice days (`weekly.go`).
- `Config.MachineDir` (`<data dir>/study`) is this machine's only; `Config.VaultDir` syncs between machines.

## Decisions

### 1. Listen under a study reply

- The `StudyReply` row gets a third control after its two folds: **Listen** (the `Volume2` icon, in the folds' 12.5px
  muted style). While that reply is being read it reads **Stop** (the `Square` icon).
- It reads the reply's text blocks aloud in order, at rate 0.9. The block being read wears `data-study-speaking`,
  which `tailwindsetup.css` tints with `--color-accentbg` and a 4px radius, so the eye can follow. Code blocks, tables
  and cards are skipped without a word.
- The text of a block is its rendered text (`innerText`), with spaces collapsed; a URL is read as "link"; a path (a
  token holding a `/` and a file extension, or two `/` or more) is read as its last segment; a part over 220 characters
  is split at sentence ends, since Chromium can stop a long utterance early.
- One reply reads at a time in the whole app. Listen stops when its reply ends, when Stop is pressed, or when Listen
  starts on another reply. It does not scroll the conversation, and leaving the surface does not stop it.
- With no voice (`cannotSpeak(voices, "en")` gives a reason), the button is `aria-disabled` with that reason as its
  title. Nothing is counted.

### 2. The slow read

**Where the text comes from.** At `StudyHookBegin` for a reply that passed the study checks, wavesrv keeps the reply
as a candidate when its prose (the text minus fenced code blocks and markdown table rows) has 150 words or more. It goes
into `<MachineDir>/reads/<YYYY-MM-DD>.json` with the time, the session, the project (the base name of the block's
folder, `Config.BlockDir`, "" for none), the prose word count and the text, cut to 600 prose words at a block boundary
(a first block longer than that is cut at a sentence end). The first 20 of a day are kept, a reply already kept that
day is not kept twice, and a reads file older than 14 days is deleted when a new one is written. A kept candidate
tells the cockpit (the `read` and `state` parts of `study:changed`), so the Today card and the dot show it at once.
**Reads stay on the machine:** an agent's reply holds work text, and the vault is pushed to a remote.

**The day's pick.** The first time a day's read is asked for, wavesrv picks it from the newest earlier day of the last
7 that has candidates, and when there is none, from the day's own candidates so far. It takes the candidate whose prose
is nearest 350 words, the newer one on a tie. The pick is stored and does not change that day. With no candidate, the
day has nothing to read yet, and it picks once one exists.

**Blocks.** wavesrv splits the text into blocks at blank lines. A fenced code block is one block whatever it holds. A
block under 6 words (a heading such as `## Why`) joins the next one. A text block over 120 words is split after the
first sentence that brings a part to 100 words, so no step is a wall of text; a remainder under 30 words joins the part
before it.

**The Read tab.** The Study surface gets a tab **Read**, third (Overview, Words, Read, Tips, Test), at the address
`study:read`, header line "One long reply a day, read to the end".
- A column of at most 640px, text at 15px with a 1.7 line height, each block drawn with Chat's markdown component.
- The header: `A reply in <project>, from <yesterday | today | Mon 8 Dec>` (`A reply from …` with no project), and
  `<words> words · about <n> min`, n being the words over 80, rounded, at least 1.
- The blocks above the current one in `text-secondary`; the current one in `text-primary` with a 2px accent rule on
  its left; the blocks after it are not drawn: a muted `<k> more parts` line stands for them, so the eye cannot run ahead.
- Under the current block: **Next** (primary; Enter, Space or `j`), **Back** (`k`) and **Listen** (`l`: reads the
  current block through the player of decision 1; Next and Back stop it, and as in decision 1 leaving the tab or the
  surface does not). With no voice it is disabled as decision 1's button is, with the same reason as its title.
- Before the read arrives the tab says `Getting today's read…`; a read that fails says `Could not get today's read:
  <error>.` with **Try again**; a day with nothing to read says `Nothing to read yet. A long English reply from your
  agents becomes your next read.`
- `w` with a word or short phrase selected in the text adds it to the notebook with its sentence, source `read` (a new
  source, stored as `hand` and `chat` are: tagged "you added").
- The place in the text survives a surface switch (an atom by date). An app restart starts the text again from the top.

**The check.** After the last block, Next shows the summary step: `In one or two sentences: what was this about?`, a
text box and **Check** (Ctrl+Enter, ⌘+Enter on a Mac). Check needs 3 words; over 60 words it is refused with "One or
two sentences are enough (60 words at most)". While it runs the box reads `Checking…`; a failed call keeps the answer
and says "The check failed. Try again." The check is one haiku call on the existing headless path, which sends the
text (clipped head and tail as a reply's call is) and the summary, and answers:
- `GOT: yes | partly | no`: yes when the summary names the text's main point, partly when it names a side point or half
  of it, no otherwise;
- `MAIN:` the main point in one plain sentence of 25 words at most, at the person's level;
- `MISSED:` one short line on what the summary left out, for partly and no only;
- up to 3 `FIX` lines about the summary's English, in the format Today's check uses.

An answer with no `GOT` line, or another value, is a failed call. The check names the day of the read it checks, so a
read finished after midnight is stored in its own day.

**The result.** `You got the main point.`, `You got part of it.` or `Not quite.`, then `The main point:` and MAIN, then
MISSED when there is one, then the fixes as Today's result draws them, then **Read it again**, which shows every block
at full contrast with the result kept. A second check replaces the result.

**Counted.** The first check of a day's read counts 1 in the day's new `reads` counter. The Overview's tiles get
**Slow reads**, `<n> of 7`, `days this week`, after Daily practice.

**On the Study rail's Today**, a Slow read card sits between the questions and Words of the day:
- nothing to read: one muted line, "Slow read: a long English reply from your agents becomes your next read.";
- a read waiting: `Slow read · about <n> min`, the header line, and **Read it**, which opens `study:read`;
- checked: `✓ Slow read done ·` and the result's first line, with **See it**.

`StudyState.ReadDue` is true while the day has a text (picked, or a candidate it would pick) and no check yet; the Study
tab's dot shows for it as it does for the questions and the words.

**The tour** gets a step after "Review your words": **Read slowly**, on the Read tab's button: "Read one long reply
from your agents, all of it, one part at a time. Then say in a sentence or two what it was about. Do it every day."
(Every tour step names how often, `every day|week|month`, which `studytour.test.ts` checks.) The tour has nine steps.

### 3. The study-rail scenario

`study-rail` fails steps 9, 14 and 17 on `main` (`docs/open-issues.md`). Steps 14 and 17 click rows that the day's
report card and the Translate card (both 1.18.1) pushed below the 300px pane's fold: the scenario's `click` presses the
middle of an element's box, which then lies outside the scrolled pane, so the press lands on nothing. `click` scrolls
its element into view first. Step 9 crashes on a null Translate input after the nav button's click; it records whether
the panel came up and fails with that reason, and the cause is found and fixed. The Read card adds a row to the same
pane, so this comes first.

## Cost

Listen makes no model call, uses no network and holds no memory while silent. The slow read's capture is a small file
write. Its check is one haiku call a day on the existing headless path: one `claude` child of about 470 MB for a few
seconds (at most 2 at once), nothing between calls.

## Not in this spec

Auto-scroll while listening; a speed control; reading In short aloud; Listen outside study mode; a built-in text for a
day with no reply; a history of past reads.
