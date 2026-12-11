# Waiting on a hand check

Changes that shipped tested only by unit tests or the typecheck, never tried in the running app (or a platform branch
no build here compiled). Split out of `docs/open-issues.md` on 2026-11-03; that file keeps the rest of the backlog.

Each line: what to do, what you should see, where, and the commit. Tick it when it holds, then remove it; when it
does not, say what you saw and it becomes a bug row under Actionable.

**Days.** Lines sit under a `## YYYY-MM-DD` heading, the day the change landed, newest day first, so "check what was
built today" is one section. A new line goes at the top of today's section; when the top heading is an older day, open
`## <today>` above it first. A day's heading goes once its last line is removed. The days before 2026-11-20 were sorted
from `git blame`: the day each entry's first line was last written.

**Parts.** This file is the open part: a new line always goes here, under today's heading. When an edit takes it past
400 lines, move its oldest lines (whole entries from the bottom, a date heading with its entries) to the top of the
highest-numbered `hand-checks-N.md` until this file is under 250 lines; when that part would pass 600 lines, start
`hand-checks-<N+1>.md` with the same header instead, and add it to the list below. The higher the number, the newer
its lines. Lines in an older part are ticked and removed where they are; a part left empty is deleted and taken off the
list (its number is not reused).

Older parts: [part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) · [part 13](hand-checks-13.md) ·
[part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2026-12-11
- [ ] (arcterm) **A double-click on a bubble shows its Chat at the end** (`chatjump.ts`, `chatpane.tsx`, d86f25374;
  boards-split step 13d fails on the code before, the run with the fix not yet done). With a board on screen and two of
  its agents as bubbles, focus one, let the other finish a turn, then double-click the other's row in the Agent list:
  it shows alone over the board with its Chat at the last message, not at the first unread turn or where you last read.
  Also with its window folded and its Chat scrolled up first.
- [ ] (arcterm) **A send waits behind a dialog on Claude Code's screen** (`screendialogstore.ts`, `chatpending.ts`
  sendHold; unit tests only). Have another session message an agent whose permission mode differs, so Claude Code
  shows "Held peer message". While its card is up in Chat: the line over the box reads "Answer the dialog first",
  Send keeps the message, and no Send now or × shows on a queued bubble. Pick Deliver: the message goes by itself and
  lands in the transcript. Also: a Queued bubble whose message Claude Code never got goes at the first press of ×.
- [ ] (arcterm) **Small commands stay off the Heavy jobs queue on Windows** (`pkg/memusage/parents.go`, 7aba002bd;
  unit tests and one live table read only). After installing, let agents run `git diff` / `git log` for a day: they
  never show in the Jobs popover, and `jobpeaks.json` (in the app's data dir) keeps their peaks under 0.2 GB.
- [ ] (arcterm) **Unread drawings on boards** (`boardunreadstore.ts`; the run's boards-split steps 18c and 18f check
  the dot, the row's badge and its clearing, but no agent watched it live). With a board closed, ask its agent to draw
  on it: the board's row in the Agent list shows a round count and a bold name, also in the collapsed sidebar's peek
  card. Open it: the new drawing's chip has a dot until the drawing is in view, then the dot and the badge go. Switch
  to Cockpit while a drawing lands on the open board: coming back marks it read only once you see it; with arcterm
  behind another app it stays marked until you come back. Restart arcterm with a mark left: it is still there.
  Commit: feat(boards) unread drawings.
- [ ] (arcterm) **An orchestrator run's Claude lead works at xhigh** (`jarvis.LeadEffort`, 79f74e000). Start an
  orchestrator run with a Claude Code lead: the lead's Chat shows effort xhigh on its turns, and a task worker's shows
  your default. Close the lead's tab mid-run and resume it: the new tab is still at xhigh.
- [ ] (arcterm) **Fewer git processes, and the kernel token leak in the paging log** (`pkg/gitexec`,
  `machinestats/pooltags.go`). After installing, with a few agents working: count new git processes for 30 s
  (2026-12-11 saw ~170, each launched twice through `cmd\git.exe`): far fewer, and no git whose parent is another git
  started by wavesrv. Commit from the Diff surface in a repo with a pre-commit hook: the hook runs. Commit in an
  agent's terminal: its card and the Diff surface show it within a few seconds. In `waveapp.log`, `[paging]` lines end
  with `kernel tokens N GB in M`, and while that is over 1 GB a `[paging] kernel tokens:` warning comes once an hour.
  Commits: perf(git): share git reads and start the real git.exe; feat(paging): the paging log names the kernel token
  pool.
- [ ] (arcterm) **Remove from board keeps the board on screen** (`boardsplitstore.ts` removeFromBoard). Open a board
  with two bubbles, open one bubble's chat, right-click that bubble and pick Remove from board: the board stays in
  front with one bubble left, and the removed agent's tree row is not lit. Click that row: the agent shows alone.
- [ ] (arcterm) **A board opens on its newest drawing** (`boardcanvas.tsx` onApi waits for Excalidraw's `isLoading`
  to clear before placing the view). After installing, restart arcterm and open a board with many drawings that you
  left on its newest: the row's newest chip is current and the view shows that drawing, not one in the middle. If
  `waveapp.log` has a `[boards] open: scene restored N frame(s) late` line, the race this fixes was hit (boards-split
  could not check it: its harness fails on "no AgentsViewModel above the nav rail" before any board opens).
  Commit: fix(boards) open on the newest drawing.
- [ ] (arcterm) **By work grouping answers again.** After installing, with the Agent list in By work and an agent no
  initiative holds, wait a minute and read `waveapp.log`: no more `agentgroup: the grouping turn failed` every ~45 s
  (1067 of them on 2026-12-11), and the agent lands in a named block. A failure line now says how long it ran; it
  should come at most a few times an hour. Commit: fix(agentgroup) 40 s RPC timeout and backoff (`13ef08af4`).
- [ ] (arcterm) **Agent edits checks got cheaper (Kael port).** After installing, let a Claude agent with a long
  conversation work for ten minutes with its card or the Diff surface open, then read the `agentedits:` lines in
  `waveapp.log`: `cache=hit` and `cache=reuse` should mostly be under 50 ms (before: 438 ms and 374 ms on average,
  2026-12-11), and the Diff still follows a commit or a branch switch. Commits: perf(agentedits) resume transcript
  parses / reuse the checkout and anchor.
- [ ] (arcterm) **Code block head in a btw answer and a subagent result** (`chatconversation.tsx` btw card,
  `narrationtimeline.tsx` subagent result: overflow-clip; the folded bubble is checked by chat-bubble-fold 5). Ask a
  `/btw` whose answer has a code block, scroll so the pinned prompt band shows, and stop with the block below it: its
  Wrap/Copy bar sits on the block's top, over no line, and sticks under the band as the block scrolls up. Same for a
  subagent's result with a code block opened in the Activity view. The card's round corners still clip.
- [ ] (arcterm) **Hidden apps in the list's menu** (`railmodebutton.tsx` Hidden apps part; end state checked by
  rail-mode 9, motion not traced). Hide a running app from its row in the Agent list: the row leaves, and no line
  appears at the list's foot. Open By work ▾: the menu opens on its usual reveal with a Hidden apps part under the
  modes; click Show: the menu closes and the row comes back. Hide two and pick Show all fast, twice: nothing stuck.
- [ ] (arcterm) **Folded Agent list shows boards** (`treepeek.tsx` BoardPeekRow, strip mark; end state checked by
  boards-split 13b, motion not traced). Fold the Agent list, open a board with no bubble from Library: the strip's lit
  tile glides from the agent's dot to the board's pen mark, and the mark brightens; pause on the strip: the card lists
  the board by name, lit; click it on another board's row: that board opens, the card closes.

## 2026-12-10
- [ ] (arcterm) **By work: Boards/Councils blocks, Other folds only sleepers** (`flatlist.ts` blockRows,
  `railblocks.ts` foldMarks, `agenttree.tsx` BlockDivider; not seen in the app). In the Agent list, By work: boards
  sit under a "Boards" divider and councils under "Councils", above the agents' blocks; a board drags only within
  Boards. Fold Other: only items whose agents are all asleep close on the spring, the awake ones (and one asleep on a
  question) stay, and the divider reads "N asleep"; wake a hidden one and it slides back in. Press the fold twice fast:
  nothing stuck half-closed.
- [ ] (arcterm) **A board row's menu** (`agenttree.tsx` useBoardActions, BoardRow). Right-click a board in the Agent
  list: Open, Open chat · <chat> (when it reads one), Rename board, Copy name, Copy link, Open in Library, Close, Delete board…. Rename opens
  a box in place of the name: Enter saves, Escape cancels, a name another board of the project has gives a toast.
  Delete asks first, then the row goes and the board is in ~/.arc/trash.
- [ ] (arcterm) **A link to another board** (`boardlinks.ts` goAt/linkGo, `boardcanvas.tsx` go, `boardsplit.tsx`
  onOpenBoard). Copy link on board B's row, open board A, Edit, select a shape, Ctrl+K, paste, leave Edit. A press on the
  shape (and on its corner link icon) opens B on the stage, no browser tab, no toast; a link to a deleted board gives the
  router's toast. A link to a shape of A still eases within A.
- [ ] (arcterm) **A Library board row's menu** (`libraryboards.tsx` boardRowMenu, renamingBoardAtom). Right-click a
  board in Library → Boards: Open on Agent (greyed with no live agent), Open chat · <agent> (only while it runs), Rename
  board, Copy name, Delete board…. Rename on a row that is not the open one shows its overview with the title in edit,
  focused; Escape keeps the name, and picking another board does not leave a box open on the first.
- [ ] (arcterm) **A board bubble's menu** (`chatbubbleview.tsx` BubbleButton, `agenttree.tsx` bubbleMenuItems).
  Right-click a bubble in a board's corner: Open chat (Fold chat while its window is open), Show alone (the agent
  leaves the board and shows in the grid), Copy name, Copy id, Sleep/Wake, Remove from board, Close agent (asks).
- [ ] (arcterm) **What's new in two views** (`whatsnewsheet.tsx`, canvas whatsnew-highlights; the `whats-new`
  scenario was changed and not run). Click the version at the bottom right: the sheet opens on Features, two months of
  big features with their picture or icon, date and version, and Try it where one has a key. Show older features adds
  the earlier months. Switch to Releases: each release is titled by its date ("December 10, 2026") with its version as
  a chip, New / Improved / Fixed, at most 8 notes and "N more notes" under them; a big note wears a Feature tag. Run
  `task verify:ui -- whats-new` once a dev app is up.
- [ ] (arcterm) **The 17:30 daily English report** (`pkg/study/report.go`, `studyreportcard.tsx`,
  `studyreporttoast.ts`; canvas study-daily-report; Go tests stub haiku, no scenario covers the card). On a weekday with
  English mode on and a few English messages sent, wait for 17:30: a toast "Your English today: N messages, N mistakes"
  shows once with Open, and Open shows the focused agent's Study tab. The card is at the top of Today with three
  numbers, up to two mistakes with their tip, the new words, and "Writing your note for tomorrow…" that turns into 2-3
  sentences within a minute. `<vault>/study/reports/<day>.json` holds the same. Restart arcterm after 18:00: no second
  toast and no second haiku call. On a day with no English message no report is made. Check the card at the rail's
  300px with a long note and long words.
- [ ] (arcterm) **An Agent list drag lands anywhere over a row** (`agenttree.tsx` gapDropZone, `treeorder.ts`
  nearestGap; scenarios fire synthetic drag events, no real mouse drag was watched). With the mouse, drag an agent
  slowly down the list, over row bodies and an agent's workers: the 2px accent line always shows at the nearest place
  between items, jumps from one place to the next with no flicker, goes out when the pointer leaves the list, and the
  drop lands where the line was. In By project, over another folder no line shows and the cursor says no. Drag a block
  divider in By work the same way.
- [ ] (arcterm) **"In short" and "Tóm tắt tiếng Việt" only under answers** (`chatstudy.ts` replyWorthSummary and the mod's
  `study-core.ts` wantsStudyReply; needs a build, since the mod comes with it). With English mode on, ask an agent a
  question it answers without tools: both rows show under the reply. Then give it a task of 5 or more tool steps that
  ends with a short "done" message: no rows show, and `waveapp.log` has no `[study] note` line for that reply. A work
  turn that ends in a report of over 200 words keeps both rows.
- [ ] (arcterm) **English study skips arcterm's own messages** (`pkg/sysmsg`, commit 4b5ee2b94; only Go tests). With
  English only on, restart arcterm while an agent is mid-turn: its first turn "The app restarted while you were
  working…" shows in Chat with no Better/Fix box and no "Checking" line, and the reply under it has no summary. Then
  type a sentence of your own to the same agent: it still gets its correction box.
- [ ] (arcterm) **The Study rail's Translate card** (`frontend/app/view/study/studytranslatecard.tsx`, canvas
  chat-word-meaning; no scenario covers it yet). Open a Claude agent's Study tab: the card sits under Today / Notebook
  and stays when you switch between them. Type `anecdote`: the Vietnamese shows under the box with the word class and
  phonetic, and Add to notebook under them. Open the Translate panel (`Ctrl+Shift+D`): it holds the same word, since the
  two share one state. Clear it with ×. Look at a long Vietnamese answer and a failed one (go offline): the card grows
  and the error line wraps inside the 300px rail.
- [ ] (arcterm) **A word looked up 3 times goes into the notebook by itself** (`translatelookups.ts`,
  `translatestore.ts` settleLookup). Look up a new English word in the card, clear it, and look it up again more than
  10 minutes later, three times in all (a second lookup within 10 minutes is the same one). After the second the card
  says "looked up 2 times"; after the third a toast says "Added “…” to your words" with "You looked it up 3 times."
  under it, the button reads Added and the word is in Notebook. A fourth lookup adds nothing.
- [ ] (arcterm) **Chat's selection bar has three buttons** (`chatquotemenu.tsx`; scenarios `rail-ask` and
  `study-chat-add` were changed to expect it and not run). Select a word in a Chat reply: the bar shows Reply q, Copy c
  and Ask a, and `w` does nothing. Right-click the selection: Add to words is still under Ask privately and adds the word.
- [ ] (arcterm) **A real Sonnet writes and grades the monthly test** (`TestStart` and `TestSubmit` in
  `pkg/study/monthtest.go`, its prompts `testWriteSystem` and `testGradeSystem`, commits e4c80d95f and 7b03de2b9; the Go
  tests stub Sonnet and no scenario calls a model). On the Study surface's Test tab press Start the test: a "Writing your
  test" card shows for about a minute, then the writing task, the reading text (5 questions, 4 choices each) and the
  listening part (3 questions) are there. If the card says `study: the test paper: …` with Try again, the paper's JSON did
  not parse: copy the line, since the prompt needs a fix. Close the app mid-test and reopen it: the same texts and your
  answers are back. Answer everything and Submit: a "Grading your test" card shows for about a minute, then a level for
  writing, reading, listening and overall, three rubric lines (grammar, words, clarity) and two things to work on; a
  `study: the grade of the writing: …` line with Try again means the grade's JSON did not parse. The Study tab's dot is
  gone, and Overview draws a point for each skill with "A rough level, not an official one". At about 600 px wide the Test
  tab and both wait cards have no sideways scroll.
- [ ] (arcterm) **The Listen voice reads the test's passage aloud** (`ListeningStep` in `studytestview.tsx`,
  `playStudyTestPassage` in `studyteststore.ts`, the voice of `translatespeech.ts`, commit 7b03de2b9; the `study-test`
  scenario never plays a voice). In a test's Listening part press Play: arcterm reads the passage in an English voice
  and the passage text is nowhere on the page. The line under the button counts down, `1 play left.` and then `No plays
  left. Answer from what you heard.`, and Play stays off after the second. Press Back mid-reading: the voice stops. On a
  Mac the voice is WKWebView's own: it should read as clearly as Quick translate's Listen.
- [ ] (arcterm) **The study agent opens and greets for real** (`startStudyAgent` and `tutorPrompt` in `studyagent.ts`,
  `isStudyAgent` in `wshserver_study.go`, commit c3d977276; the `study-agent` scenario records the launch and opens no
  agent). On the Study surface press New study agent, and once from the palette's New study agent row: a tab named
  English tutor opens in No folder on Sonnet, and its first reply is one short greeting and one easy question about your
  work or day, with no file read or written. Turn English only off, then answer it: it replies in English at your level, a
  correction shows under your message, and its chip reads `English · tutor` and does not click. Another agent's chip still
  follows the switch. Paste a short article into the tutor: it runs `/study`.
- [ ] (arcterm) **A real haiku fill arrives after an add** (`WordAdd` and `fillWord` in `pkg/study/wordadd.go`,
  `DefineWord` in `define.go`, commits ce605b7ed, 0a846a303 and 71688a214; the Go tests stub the model). In the Words tab's
  + Add word box add `run` with the sentence `I run the nightly build`: the toast says its meaning comes in a moment, the
  row is there at once, and 3 to 5 seconds later, with no reload, it shows an English definition of that sense of
  `run`, one close word and the Vietnamese. Add `run` again from the box, from Chat's `w` and from Quick translate's Add
  to notebook: each toast says it is already in your words and nothing changes. A word from the box or Chat's `w` comes back
  for review the next day, not the same day; one from Quick translate is due at once.
- [ ] (arcterm) **Old words get an English meaning in the background** (`startBackfill` and `backfill` in
  `pkg/study/wordadd.go`, `DefineBatch` in `define.go`, commit ce605b7ed; the Go tests stub the model). On a vault with
  words from before this update (a word with no English meaning), open Words: they show their Vietnamese at first, then,
  20 at a time with no reload, each row gains its English meaning and close word within a minute or so; a word that has a
  sentence gets the sense it has there. With `claude` unavailable the words keep their Vietnamese, no error shows, and
  `waveapp.log` has `[study] filling the meanings`; opening Words again before 10 minutes have passed starts no new try.
- [ ] (arcterm) **Add to words in Chat, in the real Tauri window on macOS** (`chatquotemenu.tsx`, `chatwordadd.ts`, commit
  71688a214; the `study-chat-add` scenario runs on Chromium over CDP, so only WKWebView is untried). Select a phrase in an
  agent's Chat: the bar shows Reply, Copy, Ask privately and Add to words. Press `w`: the toast reads `Added “…” to your
  words. Its meaning comes in a moment.`, the bar goes, and the word is on the Words tab with its sentence. Select seven
  words and press `w`: a toast refuses it and the bar and selection stay.
- [ ] (arcterm) **The tour's spotlight steps from one control to the next without a flash** (`studytourview.tsx`, commit
  e99f63d75; the `study-tour` scenario reads each step's end state, and the first spot step's first frames were not
  watched). Open Study with the tour not yet offered (clear `study.tour.offered` in the window's local storage, or use
  Tips' Take the tour again) and press Next through all 8 steps: the centered cards (toggle, correction, Say line,
  Today) have a plain dim, then Words, Overview, Test and New study agent each light their own control with the card
  beside it. The card never shows in a corner of the window for a frame before it moves next to the control, and neither
  does the lit ring.
- [ ] (arcterm) **The card's Vietnamese reveal on the Words tab** (`ReviewPane` in `studywordsview.tsx`, `showCardVi`,
  commit 0a846a303; the `study-surface-words` and `study-words-add` scenarios read the end state only). Press Space on a
  review card whose word has a Vietnamese meaning: the English meaning shows with Show the Vietnamese under it. Press `V`
  (and, on the next card, click the button): the Vietnamese takes the button's place, and the grade buttons under it
  move by one line at most, with no flash and no second fold-open of the answer. The next card hides the Vietnamese
  again.
- [ ] (arcterm) **English only leaves a project out** (`pkg/study/projects.go`, `offProjectFor` in `studytoggle.ts`):
  with English only on and `wsh study project off mit-thesis` run, an agent opened in `mit-thesis` (or a subfolder)
  shows `English: off in mit-thesis` under the chat box, its placeholder is the Vietnamese one, and a message gets no
  correction note and a reply with no English context. An arcterm agent still shows `English only · all agents`.
  Clicking the chip in the thesis agent puts it back (`wsh study project list` then shows none). Check also an agent
  whose roster project name differs from its folder: the chip may still say on while wavesrv leaves it out.
- [ ] (arcterm) **A brainstorm's sidebar row: Approve and Keep talking** (`brainstormrowline.tsx`, `rowApproveAction` in
  `brainstormmodel.ts`; scenario `chat-brainstorm-review` steps 13b–13c saw the line open over several frames and both
  buttons record their lines; its fold-out was seen gone, not watched, and a kickoff's Hand off was not tried). Bring a
  brainstorm to its reviewed builder check and look at its row in the sidebar: under "review builder check" a third line
  slides open with Approve and Keep talking. Press Approve: the run launcher opens, and the line folds away on the same
  reveal while the agent writes. On a kickoff ready to hand off the row says Hand off, which hands it to the conductor.
- [ ] (arcterm) **A brainstorm's sidebar row: Check with a builder** (`brainstormrowline.tsx`, `rowCheckOffered` in
  `brainstormmodel.ts`; unit tests and a new assert in scenario `chat-brainstorm-review` step 6, which was not run).
  Bring a brainstorm to "every decision is yours" with the agent's turn over: its sidebar row slides open a third line
  with Check with a builder. Press it: the line folds away while the builder reads, and the Brainstorm tab shows "A
  builder is reading the design.". The row offers nothing while the agent works or a check is failed (Try again is on
  the tab).
- [ ] (arcterm) **A brainstorm's run line is no message of yours, and its turn is never unread**
  (`brainstormsend.ts` openRunLauncher's `started` → `runqueuestore.ts` recordStartedBrainstorm; the hook's `notice`,
  `turnOutcome` in `cmd/wsh/cmd/wshcmd-agenthook-commit.go`, `unreadagents.ts` nextUnread, `unreadturns.ts` startsTurn;
  unit tests only, the dev app was not run). Approve a brainstorm and pick Start now, then switch to another agent:
  Chat of the brainstorm's agent shows no `brainstorm: run <id>` bubble, only the run card at its end, and the agent's
  sidebar row gets no unread count from its "the run has started" reply. Once the run lands, the line's place shows the
  ✓ "Run · <name> · Landed" row. Needs a wsh rebuilt for the hook.
- [ ] (arcterm) **The English check skips capital letters and the final full stop** (`skipFixRule` in
  `pkg/study/prompts.go`, `onlyCaseOrEndMark` in `pkg/study/parse.go`, commit 4c47fdf61; unit tests only, the dev
  wavesrv was not rebuilt). With English only on, send an agent `can you check why the build is failing` (small first
  letter, no full stop): the box under it shows a good note, or fixes about other things, never one about the capital
  letter or the full stop. The same for a typed answer on Today.
- [ ] (arcterm) **`wsh runs close` closes a finished run's sessions** (`CloseRunsCommand` in
  `pkg/wshrpc/wshserver/wshserver_runclose.go`, `cmd/wsh/cmd/wshcmd-runsclose.go`, commit df50fa7bf; unit tests only, the
  app's wsh was not rebuilt). On a build with it, pick a landed orchestrator run whose rows still show in the Agent
  tree and run `wsh runs close <its id>` in its project: it prints `closed run <id> …: N sessions`, its lead, worker,
  reviewer and verifier rows leave the tree, their conversations are in Library, and its attention item goes. Then
  `wsh runs close --landed` closes the other landed runs' rows; a running run named by id prints `not closed: the run
  is executing, not over` and exits non-zero.
- [ ] (arcterm) **The Stage's sheet is the run's from the first frame** (`stageRunAtom` in `jarvissubjectstore.ts`,
  `RunSheet` in `runsheet.tsx`; the `run-sheet-done` scenario reads the end state, a unit test the atom, and no one
  watches the frames). Reload arcterm, then open a channel whose live run you have not opened since (its project in the
  Brief). The sheet's header (the run's id and "orchestrator run") is there at once and the body fills in a beat later;
  the launcher ("run this in <project>", the goal field) never shows between them.
- [ ] (arcterm) **Chat goes back to your place in a part-read unread turn** (`returnsToKeptPlace`, `unreadOpenedAt`;
  unit tests cover the choice only). Let an agent finish a long reply while you look at another agent. Open it: Chat
  opens at the "1 new turn" rule. Scroll half way down the reply, switch to another agent, then come back: you are
  where you left off, not at the rule, and the log says `[chat-unread] back at the turn already opened at`. Read to the
  end, let it finish a new turn while away, come back: Chat opens at the new rule.
- [ ] (arcterm) **Find why a turn counts as read too early** (`[chat-read]` diagnostic in `chatunread.ts`). If an
  agent's unread badge goes away while its reply still runs on below the view, grep `waveapp.log` for `[chat-read]`:
  the line gives the end item's bottom, the view's bottom and whether it read as at the end.
- [ ] (arcterm) **A judge that fails while its agent sleeps tells it after the wake** (`failBrainstormSession`,
  `deliverWhenAwake`; unit tests drive the tick and the hold, never a real sleep). In a brainstorm, start the judge on an
  approach question, put the agent to sleep, and make the judge fail (stop its session's tab, or let it run past its
  timeout). Wake the agent: after the wake's own message it gets one `brainstorm: judge failed: …` line, and the
  judge's session was stopped only once (one stop in `waveapp.log`).
- [ ] (arcterm) **An Undo's done hands back its own hold** (`BoardUndo.HoldId`, `Drawer.ReleaseUndo`). On a live
  wavesrv, press Undo on a drawn turn, then at once ask the drawer for another drawing: it runs and lands (the done named
  the hold, so the board was handed back at once, not a minute later by `no one ended its undo hold`).

### Study tips
- [ ] (arcterm) Tips tab: a deep link rings its row once (`studytipsview.tsx`, `studyTipFocusAtom`; the `study-surface-tips` scenario reads the end state, never the motion). From a correction's `More`, the Reading card's tip, a Words card's tip or the Today tip line, open a tip: Study switches to Tips, the row scrolls smoothly into view and a ring fades in, holds about 2 s and fades out; leaving Tips and coming back does not ring it again. With reduced motion on the scroll is instant and the ring does not fade. Watch it with `node scripts/cdp/motion-trace.mjs` or by eye: no jump, no ring stuck on.
- [ ] (arcterm) The `tip` chip unfolds under a fix (`chatstudyview.tsx`; `study-chat` checks the end state only). Make the same kind of mistake in four messages (a missing `the`, say): the first three corrections show the tip line under the fix, from the fourth a small `tip` button sits beside the kind. Click it: the line opens in place and eases open instead of jumping, the correction box grows with it and the messages below move with it; a second click folds it the same way; `More` on it opens Tips at that kind's row. A correction and a Reading card arriving with the new rows (Say, tip) should still fade in as before.
- [ ] (arcterm) The use-it box after Good or Easy (`studywordsview.tsx`, `studyuseit.ts`; the scenario reads end states). On Study → Words grade a card Good or Easy: the box `Use it in a sentence about your work` appears in place of the grade buttons without taking focus, `Space` goes on to the next card, `W` or a click focuses it. `Esc` with the cursor in the box: the box loses focus and the Study surface stays (the textarea only calls React `stopPropagation`, which does not help if the global keydown dispatcher listens below the React root, so watch that the surface does not also go back); a second `Esc` then does the normal surface back. Send a sentence with the word (`Enter`): it shows it is working during the 3-5 s haiku call, then the Better line, any fixes with their tip and `You used it right` fold open under the box (`springFoldHeight`) with no jump of the card, and the cursor moves to `Next card` unless you had clicked into another field meanwhile; `Space` or `Enter` then goes on.
- [ ] (arcterm) Words of the day (`daily.go`, `studytodayview.tsx`; the scenarios stub `daily`, so the real list was never read). On the first read of a new day open the Study tab's Today: `Words of the day 0/10` lists ten words with their meaning (your New notebook words first, then the built-in lists). The block fades in when the state read arrives, not before. Grade one in Words: its check appears, the count reads 1/10, and the tab's dot stays until the typed practice and all ten are done. `Learn them` opens the Words review (older due cards come first, then the day's new words). New words outside the list read `waits for a day's list` in Words and are not in the review queue; on a second machine over the synced vault the same ten words show.
- [ ] (arcterm) The switch label at 9:00 and 18:00 in the real app (`pkg/study/schedule.go` `StartSchedule`, `studytoggle.ts`; unit tests call the tick with a time of their own, and the scenario only stubs `until` and `offtoday`). With the default hours (Mon–Fri 9:00–18:00) and Chat open on a Claude agent, change nothing across 9:00 on a working day: the switch turns on by itself and reads `English only · all agents · until 18:00`; across 18:00 it turns off and reads `English: off`. Turn it off at 10:00: it reads `English: off for today` and stays off until 9:00 of the next working day; click it and it is on again. A sleeping laptop that wakes at 19:00 must come up off. The first launch of this build on a working day inside the hours (no `schedule.json` yet) turns English only on at once, even for someone who never used it: check that this is acceptable. The pill's width grows and shrinks as `· until 18:00` appears and goes while its fill fades; the text swap between `English: off` and `English: off for today` does not jump; at a narrow Chat width the longer pill does not push the footer out.
- [ ] (arcterm) The rail Today's tip line and English hours editor (`studytodayview.tsx`, `studyrailstore.ts`; `study-rail` steps 11 to 17 read end states only, and at 300 px nothing was looked at). Tip of the day: the line sits above the questions and fades over 120 ms when the tip changes; a click opens Tips at it. English hours: `English hours: Mon–Fri 9:00–18:00 · Change` swaps with the editor by a fade; the `Off` switch's knob slides; Save writes the setting (Mon–Sat 8:30–17:30: the row reads it back, and an end not after the start is refused); focus returns to `Change` after Save, Cancel and `Esc`, and `Esc` with a select's popup open closes only the popup. Check the layout at the rail's narrowest width.
- [ ] (arcterm) A real haiku answers the SAY and TIP lines (`prompts.go` `userSystem` and `readingSystem`, `parse.go`; every test uses a stub answer, so the prompts' wording never met the model). With English only on, send `Please clean up this function, ý là gộp 2 hàm lại`: the correction gives the whole sentence in English and a Say line `“gộp 2 hàm lại” → “merge the two functions”` (or the model's wording), no mistake is counted, and the English phrase is in the notebook. Paste a text of several paragraphs: the Reading card shows the skim tip; paste one very long sentence: it shows the sentence with its subject and verb in bold. Also check that Fix kinds come back as the fixed ids (a missing article reads `Articles (a/the)`, not `Other`).
- [ ] (arcterm) Take the Tips tab's What's new picture (`CHANGELOG.md` has `<!-- shot: none -->` on its line because a run agent cannot take it). With the dev app on Study → Tips and some mistakes in the log, run `node scripts/whatsnew-shot.mjs study-tips` (`CDP_PORT` for a worktree app; add `--selector` if the tab is too tall), then swap the Tips tab line's `<!-- shot: none -->` for the comment it prints; `whatsnew.test.ts` checks the file's size.
- [ ] (arcterm) word list: office "per my last email" — the Vietnamese says it sounds curt ("nghe hơi gắt"); a Vietnamese reader to confirm that nuance and that the gloss is not stronger than the English.
- [ ] (arcterm) word list: office "bus factor" — no standard Vietnamese term; check that "số người tối thiểu mà nếu họ cùng nghỉ thì dự án đình trệ" reads as a clear paraphrase.
- [ ] (arcterm) word list: office "story point" — the gloss writes "điểm story"; check whether Vietnamese teams keep "story point" untranslated, and say so in the gloss if they do.
- [ ] (arcterm) word list: office "velocity" — the gloss paraphrases the agile sense ("lượng việc xong mỗi sprint"); a Vietnamese engineer to confirm it is the sense they use.
- [ ] (arcterm) word list: office "tribal knowledge" — the gloss "kiến thức truyền miệng trong nhóm" is my paraphrase; check it does not read as folk tradition.
- [ ] (arcterm) word list: office "bikeshedding" — check "tranh cãi mãi về chuyện vụn vặt" carries the point (a long argument over a trivial choice, because everyone can have an opinion on it).
- [ ] (arcterm) word list: office "rebase" — the gloss was reworded to "chuyển các commit của một nhánh lên đầu nhánh khác"; check it is clear to a Vietnamese engineer, not only literal.
- [ ] (arcterm) word list: office "test coverage" — a new entry that replaced "walk through" (a near-duplicate of interview "walk me through"); check "độ phủ của test" is the term Vietnamese teams use.
- [ ] (arcterm) word list: office "triage" — the IPA /triˈɑːʒ/ stresses the second syllable (the verb); dictionaries also give /ˈtriːɑːʒ/; pick one if the stress should match the noun.
- [ ] (arcterm) word list: academic "administrate" — a rare verb ("administer" is the usual one; this is the Academic Word List headword); check the sentence reads naturally.
- [ ] (arcterm) word list: academic "consequent" — used mostly before a noun ("the consequent fall") or in "consequent upon"; check the gloss "kéo theo, do đó mà có" fits that use.
- [ ] (arcterm) word list: academic "evaluate" — reworded to "thẩm định, đánh giá giá trị hoặc chất lượng" so it no longer matches "assess" ("đánh giá, ước định"); check the pair can be told apart.
- [ ] (arcterm) word list: interview "behavioral question" — the gloss is "câu hỏi hành vi"; check a Vietnamese reader does not expect "câu hỏi tình huống" (the situational question).
- [ ] (arcterm) word list: interview "STAR method" — the gloss spells S-T-A-R out in Vietnamese (tình huống, nhiệm vụ, hành động, kết quả); check that is the usual wording.
- [ ] (arcterm) word list: interview "fresh graduate" — common in Vietnam, but native speakers more often say "recent graduate" or "new grad"; decide whether to keep it or swap it.
- [ ] (arcterm) word list: interview "vest" — the gloss "được trao quyền sở hữu dần theo thời gian"; check it reads as the stock-option sense.
- [ ] (arcterm) word list: interview "résumé" — `normWord` does not fold accents, so a notebook word `resume` is not seen as the same word and the daily list will not skip it; decide whether to fold accents or keep the plain spelling.
- [ ] (arcterm) **Off-screen draw loops stop while the window shows** (`onscreen.ts`, `hologramview.tsx`,
  `petview.tsx` walker, `cockpitoffice.tsx` frame clock; unit counters only, no CDP in the run). Form = hologram: fold to
  Sprout and back; the corner hologram is moving the moment the window unfolds, with no blank or frozen frame. Sprout as
  the pet: fold and unfold; he walks on from where he stood. Office view with someone nodding: switch to Jarvis and back;
  the nod is running at once. The startup loader's assembling hologram plays as before. In a CDP trace while folded,
  the hologram rAF loop (was 323 frames / 25 s) is gone.
- [ ] (arcterm) **Fewer git processes, and nothing stale when you look** (`cardgitstore.ts`, `agentchanges.ts`
  `readAgentCounts`, `pollWhileShown` in `pagehidden.ts`, `devserversstore.ts`, `pkg/gitinfo/rangecache.go`; unit tests
  only, needs a build). With a few claude agents editing: their cards' `+N −M` pills still move as they edit. Minimize
  arcterm for a few minutes while they work, then restore: the pills, the open Diff list and the Commit tab show the new
  edits within a second or two of the window coming back. With Sidecar open on another screen and arcterm minimized,
  Sidecar's tiles keep their change counts current. Switch from the Agent view to another and back: the panel's Servers
  list refreshes at once. Count: the git.exe children of wavesrv over 3 minutes with 6 agents fell from ~200 (2026-12-10).

## 2026-12-09
- [ ] (arcterm) **An older Chat card's Undo leaves when a later turn draws** (`chatboardcard.tsx`, its Undo under
  `AnimatePresence` with `microFade`; the scenarios `boards-chat` and `board-model-frame` check the end state only, never
  the exit). In an agent's Chat, have it draw on a board (its card offers Undo), then have it draw on the same board
  again: the older card's Undo fades out in about 140 ms, and the older card's row (name, facts, Open) does not jump or
  shift sideways as it goes. With the OS set to reduce motion it just disappears.
- [ ] (arcterm) **An Undo holds the board on the real drawer** (`Drawer.UndoBegin` / `UndoDone`, `undoBoardTurn`; the
  scenarios `boards-chat` 6b and `board-model-frame` 3 and 5 run it against stubs, never a live wavesrv). On a board
  whose agent drew a turn: press Undo in History: the drawing goes, the row reads undone and the toast says "Undid the
  turn". Right after, ask the drawer for another drawing: it runs (the board was handed back) and lands. In
  `waveapp.log` no line `no one ended its undo hold` appears.
- [ ] (arcterm) **File subjects and routed calls stay flat** (`wps.ts` `publishFileEvent`, `global.ts`,
  `wshrpcutil-base.ts`; unit tests only, never run in the app). With 8 agents working for two hours, the
  `[census] wiring` line in `waveapp.log` keeps `file subjects` equal to the census's terminal count (one more while the
  Claude sign-in modal is open), not climbing past it; `routed rpcs` stays within a few of `open rpcs`, and its brackets
  name what the router still holds if it does not. Minimized, an agent's question and a run landing still toast on time.
- [ ] (arcterm) **Minimized, the page stops drawing but keeps listening** (`src-tauri/src/pagevisible.rs`,
  `whileShown` in `frontend/app/element/pagehidden.ts`; Windows, needs a build). With a few claude agents working,
  minimize arcterm: waveapp.log has `[tauri] main page hidden (window minimized or hidden)`, and Task Manager shows the
  WebView2 renderer and GPU process near idle. Then, still minimized: an agent's question raises its toast and the tray
  badge at once, a run that lands raises its toast, and Sidecar (open on another screen) shows the ask without delay.
  Restore it: `[tauri] main page shown`, the window looks as it did (hologram, pulses, spinners, terminals redrawn with
  their text, typing goes to the focused terminal). Close it to the tray and open it from the tray: the same two
  lines. Minimize Sidecar and restore it: it is current at once.
- [ ] (arcterm) **A terminal started while minimized starts at once** (`pagevisible.rs`). Minimize arcterm while a
  run is about to start workers (or `wsh runs start` from another terminal): the new agents' processes start and
  work while the window stays minimized (their status moves in Sidecar or the tray), not when it is restored.
- [ ] (arcterm) **A WebView2 app or dev arcterm started from an arcterm terminal keeps its own browser arguments**
  (`main.rs` drops `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` from wavesrv's environment). In a terminal of the installed
  app, `echo $WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` prints nothing, and `task dev` there still opens CDP on 9222.
- [ ] (arcterm) **Study surface: how it moves, and the read that fails** (`studywordsview.tsx`, `studyoverview.tsx`,
  `studycharts.tsx`; the scenarios `study-surface-overview` and `study-surface-words` check end states only, never the
  motion). On Study → Words: press Space on a card: the answer and the four grades open under the sentence and the card
  grows with them (a spring, no jump, nothing clipped); press 3: the next card fades in face down in about 140 ms and
  `N left` drops by one; grade the last card: "No cards left" fades in. With wavesrv stopped, press Space then 1: the
  error line folds in under the card and the card stays. On Overview: move the pointer over each chart: a hairline, a
  ringed point and a tip naming the week follow it with no lag and leave with it; press a Past recaps row: its reason
  folds open, press again: it folds shut. Switch Overview ↔ Words: the new tab fades in once, with no flash of the old
  one. Press 4 weeks / 12 weeks / All quickly: the charts end on the last one pressed. With the OS set to reduce motion
  every one of these happens at once. Then open Overview with wavesrv down before anything was read: "Could not read
  your progress: …" and Try again, which reads it when wavesrv is back. On a window narrower than 1024 px the Words tab
  is one column that scrolls as a whole, the card below the list.
- [ ] (arcterm) **A live agent writes at your level, and the context line reaches the turn** (`pkg/study` `StudyPrompt`,
  `studyPromptOutput` in `cmd/wsh/cmd/wshcmd-agenthook.go`, `e69541f6a` and `169cc44f6`; the glue that fills the hook's
  environment is covered by no test, and no real turn was watched). In a Claude agent of a real tab (not an engine run's
  agent), turn English only on (Easy) and send `why does the build fail`: the reply is in short English sentences (under
  about 15 words), common words, no idioms, technical terms as they are. Send `ok merge vào main đi`: the reply is still
  English. Turn English only off: the next reply is in the language you write, and the hook adds nothing (no study line in
  the hook's debug log).
- [ ] (arcterm) **A real correction lands 1-2 s after the message** (`studyCall` in `claude/arc-mod/hooks/register.ts`,
  `pkg/study` Hooks, `6ff7f63f1`; unit tests and stubbed scenarios only, no live haiku call). With English only on, send
  `can you check why the build is fail`: it goes at once, `Checking your English` shows under it, and 1-2 s later the
  box has `Better`, `Fix` (`is fail` → `is failing`, with a Vietnamese reason) and `Also`. `ok merge vào main đi` gets
  `In EN` and `Also`; a fine English sentence gets `Good` and `Also`; a message under 3 words or a `/command` gets
  nothing. Each reply gets In short and Tóm tắt tiếng Việt, folded. Where the agent has no arc mod, or its hook is
  skipped, the same box comes after about 6 s plus 3-5 s (Chat's ask, then headless claude on haiku): watch one `claude`
  child come and go in the RAM popup.
- [ ] (arcterm) **`Checking your English` fades out as the correction opens, and the folds move** (`chatstudyview.tsx`,
  `98c72fdb6`; the `study-chat` scenario reads end states only). Send a message: the dim line fades out as the box fades
  in over 150 ms, and the bubbles below do not jump. Press In short and then Tóm tắt tiếng Việt, each twice fast: the text
  closes and opens with no stuck height. Open a conversation whose note is pending and leave it: the dim line closes by
  itself at 60 s. With the OS's reduced motion on, corrections and folds appear and leave at once. In a narrow Chat (the
  rail's width) the box and the Reading card stay inside the column. The copy button that hangs under a bubble on hover
  overlaps the top of the box under it by 8 px, as it does the judge line: say if it bothers you.
- [ ] (arcterm) **The English only switch under the chat box** (`studytogglechip.tsx`, `chatfooter.tsx`, `bbd9059fb`; the
  `study-toggle` scenario reads end states). The switch folds in once when the first state read lands (not again on
  later Chat mounts); clicking it fades the colour of the pill and of the plain `English: off` text; in a
  bubble's narrow window the footer group wraps and the pill still reads right. With a suggested-reply chip showing, the
  box shows the Tab hint, not the `Write to … in English` line.
- [ ] (arcterm) **Listen speaks** (`Listen` in `studytodayview.tsx`, `translatespeech.ts` `speak(text, "en")`, `e377af442`;
  the scenario checks the button, never the sound). In the Study tab's Today, check an answer and press Listen under Read
  this aloud: the shorter version is spoken in English, in Quick translate's voice. On a machine with no English voice the
  button stays but says so (its title) and does nothing.
- [ ] (arcterm) **The Study tab's dot and its fades** (`agentrailtabs.ts`, `studyrail.tsx`, `studytodayview.tsx`,
  `e377af442`). The Study tab shows a dot on the strip, and on the folded rail's icon, while today's practice is not done
  or the nudge shows, and loses it when the third item is checked. A result, the Notebook and the done box fade in over
  150 ms. `Review N cards` opens the Study surface on Words.
- [ ] (arcterm) **The notes folder picker** (`pickNotesDir` in `studyrailstore.ts`, a Tauri dialog, `e377af442`; never
  opened). With no folder set, Today shows `Pick your interview notes folder`. Press it: the folder dialog titled the same
  opens; cancelling changes nothing. Pick a folder holding `.md` notes: Today shows its loading state (the first day can
  take 10 s or more: up to three tag calls and the question call), the link goes, and the STAR and technical questions
  say `from <file>`. The folder is in this machine's settings only: the vault's `config/` layer has no `study:notesdir`.
- [ ] (arcterm) **The Monday run** (`RunWeekly` in `pkg/study/weekly.go`, run by `StudyState`, `169cc44f6`; no test ran on a
  real Monday). On the first open on or after a Monday, with 10 or more English study messages last week, Overview's
  recap shows the old and new level with a Vietnamese reason that names the numbers that moved, and
  `<vault>/study/recaps/YYYY-Www.json` exists. With fewer than 10 messages the level stays and the reason says too few
  messages. Opening arcterm again, or on a second machine after the vault syncs, moves nothing more.
- [ ] (arcterm) **The changelog picture and its Try it** (`CHANGELOG.md`, the English study mode line, which is big with
  `<!-- shot: none -->` because a run's worker cannot take a picture). With the dev app on the Study surface, run
  `node scripts/whatsnew-shot.mjs study-mode` (`CDP_PORT` for a worktree app), swap the line's `<!-- shot: none -->` for
  the comment it prints, and add `<!-- try: go:study -->` to the line (the id exists once the Study surface is in); then
  `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
- [ ] (arcterm) **Vault sync asks for no password** (`syncGitEnv` in `pkg/wavevault/git.go`, `noPromptEnv` in
  `pkg/gitaccount/gitconfig.go`, 5e654c277; unit tests only). Install the build. Point the vault at a remote git has no
  token for (or take the vault folder off its account in Settings → GitHub accounts), then end an agent turn: no "Git for
  Windows" password dialog opens, and the vault's sync status shows the failed fetch instead. Put the folder back after.
- [ ] (arcterm) **An agent closes its own tab** (`wsh agents close --self`, the `agent-hook --end-conversation` hook on
  EndConversation, `uiclient.ts` handle_uiagentcloseself; unit tests only, never run in the app). Install the build (the
  hook is written at launch). Tell an agent "close yourself" and let it run `wsh agents close --self`: it prints
  "Closing this agent's tab…", a toast says it closed itself with Ctrl+Shift+T, and the tab goes; Ctrl+Shift+T brings it
  back asleep. Tell another to end the conversation with EndConversation: same, the toast saying it ended its conversation.
- [ ] (arcterm) **A drop from Explorer goes in by its own path** (`droppaths.ts`, `src-tauri/src/droppaths.rs`; needs a
  Rust build, never tried in the app). Drag a PDF over 3.5 MB from Explorer onto New agent's Task box: a chip with its
  name appears at once with no size and no error, and the launched agent's prompt lists the original `D:\…` path (no
  `~/.arc/attachments` copy). Drop a folder: a chip for it, its path ending in `\`. Drop a file and a folder on an agent's
  terminal: `@"D:/…/a b.pdf" @D:/…/folder/` is typed at the prompt. A WebView2 runtime too old for handles drops the
  files and leaves the folder out; any failure is an error toast, never a copy.
- [ ] (arcterm) **`@` lists folders and reads a name with spaces** (`filemention.tsx`, `launchermention.ts`). In the
  Task box of a project, `@app` lists the folder `…/app/` with a folder icon beside the files; Enter writes `@…/app/ `.
  In a project holding a file `EBSI Web Security Monthly Report.pdf`, type `@EBSI Web Sec`: the list stays open past
  the spaces with that file first, and Enter writes `@"…/EBSI Web Security Monthly Report.pdf" `. Type `@ebsi please
  check`: the list closes at `please`, and Enter sends.
- [ ] (arcterm) **A folded board chat window stays folded when you come back** (`chatbubblestore.ts`
  `bubbleFoldedAtom`, `chatbubble.ts` `windowToOpen`; unit tests only). On a board with an agent's bubble, open its
  window, press Fold: it shrinks into the bubble. Pick another agent in the tree, then this one again: the board shows
  with the bubble, no window. Click the bubble: it opens; pick another agent and come back: it opens again on its own.
- [ ] (arcterm) **Scrolling up after Mark unread keeps the turns unread** (`chatunread.ts`, only a downward wheel,
  touch, scrollbar drag or key ends the hold; unit tests only, never scrolled in the dev app). In a live agent's Chat
  at the end, press Mark unread from here under the last reply: the row's badge shows 1. Wheel up a few notches: the
  badge stays. Wheel back down to the end: it clears. Same with PageUp then PageDown, and with a scrollbar drag.
- [ ] (arcterm) **Windows: arcterm beside Kael's Arc** (`tauri.windows.conf.json` identifier `dev.arcterm.app`,
  `paths::guest_from` / `data_dir_identifier` in `src-tauri/src/paths.rs`; packaged build only). On this machine:
  install over 1.17, open it: same agents, drafts and layout as before, data still in `%LOCALAPPDATA%\dev.arc.app`.
  On Kael's machine (Arc in `%LOCALAPPDATA%\Arc`): install, open it beside Arc: both windows open, arcterm's data
  lands in `%LOCALAPPDATA%\dev.arcterm.app`, its log says "a guest beside another Arc", and `~/.arc/bin/wsh` and
  `~/.claude/settings.json` keep Arc's timestamps.
- [ ] (arcterm) **Run autonomously no longer looks disabled** (`initiativesheet.tsx`, the button's text is now
  `text-ink-hi`; never seen in the dev app). Open an initiative with a project and no conductor: Run autonomously reads
  as white as Work on, with a dimmer border, and hover still lifts its border and background.
- [ ] (arcterm) **A board's + opens a draft, and sending it starts the agent in its place** (`chatbubbledraftview.tsx`,
  `chatbubblestore.ts` sendDraft, `agentsurface.tsx` windowMotion; unit tests and the `boards-chat` 7k scenario, never
  watched moving). On a board in front, press the + under its bubbles: a window rises from the corner where a bubble's
  window stands (and slides in as the column in split mode), reading "New agent in <project>", with the box focused and
  no tab or process started. Type, press Fold (or Esc): the window shrinks into the corner, and the + pops a dot; a
  second + press reopens it with the text. Clear the text and fold: the dot pops out, and Model/Effort is back on
  Default at the next opening. Open Model under the box: the menu opens upward, its submenus beside it, bottoms level.
  Press Enter: the message rises into the window as pending ("Starting Claude Code…"), then the agent's window is just
  there in the same place, with no fold or second entrance, and its first turn answers that message with the picked
  model. Press + twice fast: the window ends open or folded as a slow press would, never stuck half-way.
- [ ] (arcterm) **The chat footer's menus open from the body** (`chatfooter.tsx` ChipMenu; end state seen in
  `boards-chat` 7e1 and `overlays-frost-chat`, motion not traced). In a board's bubble window, click the model chip:
  the menu scales up from the chip's corner as before; hover Effort and the list slides in whole to the menu's left,
  over the board; click the chip again and the menu shrinks back into it, no copy left behind. Switch to another surface
  with the menu open (Ctrl+number): it is gone there and comes back closed.
- [ ] (arcterm) **A board's bubble lights its board's row on hover** (`agenttree.tsx` BoardRow `data-tree-board-lit`,
  `boardbubblesstore.ts` bubbleHoverProps; typecheck only, never run in the app). Pin an agent that is a bubble of a
  board (its second line reads `project › <board>`) and hover its row: the board's row further down takes the hover
  wash at once and loses it when the pointer leaves, with no fade trail across rows. The board in front (already
  selected) does not change; an agent on no board lights nothing.
- [ ] (arcterm) **Chat keeps your place when its width changes** (`chatpane.tsx` useKeepPlaceOnWidth, `widthanchor.ts`;
  unit tests and a headless Chrome repro only, never run in the app). In a long Chat on a pane wider than 900px, scroll
  up into the middle of a reply and click a file path in it: the side panel opens the file, the Chat narrows, and the
  line that was at the top of the view stays there (before: the view landed far up the conversation). Close the file:
  the same line stays as the Chat widens. Scrolled to the end, the tail stays pinned at the end through both changes.
- [x] (arcterm) **waveapp.log says every 10 minutes what lagged and what wavesrv sent** (`frontend/tauri/stallwatch.ts`
  formatLagWindow, `pkg/loadledger` takePeriod; unit tests only, never run in the app). Use the installed build for 20
  minutes with a few Chats opened. `%LOCALAPPDATA%\dev.arc.app\data\waveapp.log` gets a `[lag] last 10m:` line every
  10 minutes (slow frames of 200 ms or more, their time split into script, layout and other, the JS heap and the
  scripts that took longest, or "no slow frames"), and from 13 minutes after launch a `load 10m:` total with up to 12
  rows of the RPCs, events and files sent since the last one. Neither line comes more often than every 10 minutes.
- [ ] (arcterm) **A drawing lands with no shape on another** (`boardspread.ts` planSpread, `boardmodel.ts`
  spreadDrawing and spreadGrown; unit tests only, never run in the app). On a board with a drawing of boxes stacked in a
  column, have an agent run `wsh board draw` asking to replace the top box's label with five long lines. The top box
  grows down and the boxes under it move down with it, their arrows still on them; the drawing's frame grows to hold
  them. The agent's line ends with "Moved N shapes apart so none overlaps." A drawing whose boxes did not overlap
  lands unchanged, and its line has no such sentence.
