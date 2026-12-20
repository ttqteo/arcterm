# Waiting on a hand check, part 16

Older lines of `docs/hand-checks.md`, moved here when it grew past its size; the rules and the list of parts
are in that file. Tick a line here when it holds, then remove it; a part left empty is deleted.

## 2026-12-11
- [ ] (arcterm) **A Windows restart brings every agent back** (`sessionEndExit`, `crashSettlesFirst` in
  `pkg/blockcontroller/agentcrash.go`, branch `fix/lost-agents`). With three agents open (one working, one idle, one
  asking), restart Windows from the Start menu. After you sign in and arcterm starts, all three are in the Agent list,
  the working one carries on, and `waveapp.log` has a "kept for the next boot" line per agent before the restart and
  "restoring 3 agents" after it.
- [ ] (arcterm) **A done quick run's agent comes back after an update** (`runOwnsBlock` in
  `pkg/blockcontroller/agentrestore.go`, branch `fix/lost-agents`). Start a quick run from an agent, let it finish,
  then send its agent one more message. Install a build (`task install`): after arcterm starts, the run's agent is in
  the Agent list under the agent that started it, on the same conversation.
- [ ] (arcterm) **Closing a sleeping agent with its ×** (`SleepingCloseButton` in
  `frontend/app/view/agents/agenttree.tsx`, branch `fix/lost-agents`; `agent-sleep` step 1c checks the end states).
  Hover a sleeping row: a × fades in at the end of its name line over 100 ms, on the row's own fill, and fades out when
  the pointer leaves. Tab to it: its focus ring shows. Click it: Close agent asks first; Close removes the row with the
  tree's own exit motion, and Cancel leaves it in place. A long name is cut under the ×, not pushed.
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
- [ ] (arcterm) **One resize when you go back to an agent under its Chat** (`termwrap.ts` fitWaitsForWebGl). Leave an
  agent out of view for over 30 s, then click its row while its Chat is in front, and wait 5 s: `waveapp.log` has no
  `[termfit] stale ... xterm=122x53 fits=126x53` line for its block (before: one per switch, 2026-12-11), and flipping
  to its terminal shows it at the pane's full width with no redraw. Commit: perf(term): a pane shown under its Chat
  fits once, after WebGL loads.
- [ ] (arcterm) **Live cards still narrate with the projection on read** (`livetranscriptatoms.ts`). With two agents
  working, open the Cockpit: it opens about as fast as before (its cards now project their agents' lines when it
  opens, ~20-90 ms each on a long session), each card's lines follow the agent, and its task chip shows its list; open the
  Sidecar: its tiles follow too; open a subagent's interior: its steps arrive. Then stay on the Agent surface with
  Chat in front for ten minutes and read the `[lag] ... in use` lines: `long frames (>=50ms)` should be well under
  the same work before (compare with an agent working on 1.18.6). Commit: perf(agents): project live transcripts
  when read.
- [ ] (arcterm) **The [lag] line splits focus** (`stallwatch.ts`). Use arcterm for ten minutes, then leave it behind
  another window for ten: the first `[lag]` line reads `in use` with its slow frames, the second has few in use
  and its frames under `out of focus`. Commit: feat(stallwatch): the [lag] line counts frames in focus apart.
- [ ] (arcterm) **Remove from board keeps the board on screen** (`boardsplitstore.ts` removeFromBoard). Open a board
  with two bubbles, open one bubble's chat, right-click that bubble and pick Remove from board: the board stays in
  front with one bubble left, and the removed agent's tree row is not lit. Click that row: the agent shows alone.
- [x] (arcterm) **A board opens on its newest drawing** (`boardcanvas.tsx` onApi waits for Excalidraw's `isLoading`
  to clear before placing the view). After installing, restart arcterm and open a board with many drawings that you
  left on its newest: the row's newest chip is current and the view shows that drawing, not one in the middle. If
  `waveapp.log` has a `[boards] open: scene restored N frame(s) late` line, the race this fixes was hit (boards-split
  could not check it: its harness fails on "no AgentsViewModel above the nav rail" before any board opens).
  Commit: fix(boards) open on the newest drawing. Ticked 2026-12-18 from the log: `scene restored 1 frame(s) late
  board=aa4506c0` at 2026-12-16 14:08:43, so the race is real and the wait handled it.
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
- [ ] (arcterm) **The agent panel snaps to a file's width** (`railslide.ts`, `collapsiblerail.tsx`; agent-rail-tabs 7b
  reads the width on every frame, on the test app's dev build). With a long Chat in front and the panel on Overview,
  open a file from a Chat link: the panel is at the file's width at once, with no stutter while Chat wraps; close the
  file: back to 300 px at once. Collapse and open the panel: it still slides. With Windows' Animation effects off,
  it opens and collapses at once. Commit: perf(agents): the agent panel snaps between Overview's width and a wide
  tab's.
- [ ] (arcterm) **Live cards still narrate with the projection on read** (`livetranscriptatoms.ts`). With two agents
  working, open the Cockpit: it opens about as fast as before (its cards now project their agents' lines when it
  opens, ~20-90 ms each on a long session), each card's lines follow the agent, and its task chip shows its list; open the
  Sidecar: its tiles follow too; open a subagent's interior: its steps arrive. Then stay on the Agent surface with
  Chat in front for ten minutes and read the `[lag] ... in use` lines: `long frames (>=50ms)` should be well under
  the same work before (compare with an agent working on 1.18.6). Commit: perf(agents): project live transcripts
  when read.
- [ ] (arcterm) **The [lag] line splits focus** (`stallwatch.ts`). Use arcterm for ten minutes, then leave it behind
  another window for ten: the first `[lag]` line reads `in use` with its slow frames, the second has few in use
  and its frames under `out of focus`. Commit: feat(stallwatch): the [lag] line counts frames in focus apart.
- [ ] (arcterm) **Remove from board keeps the board on screen** (`boardsplitstore.ts` removeFromBoard). Open a board
  with two bubbles, open one bubble's chat, right-click that bubble and pick Remove from board: the board stays in
  front with one bubble left, and the removed agent's tree row is not lit. Click that row: the agent shows alone.
- [x] (arcterm) **A board opens on its newest drawing** (`boardcanvas.tsx` onApi waits for Excalidraw's `isLoading`
  to clear before placing the view). After installing, restart arcterm and open a board with many drawings that you
  left on its newest: the row's newest chip is current and the view shows that drawing, not one in the middle. If
  `waveapp.log` has a `[boards] open: scene restored N frame(s) late` line, the race this fixes was hit (boards-split
  could not check it: its harness fails on "no AgentsViewModel above the nav rail" before any board opens).
  Commit: fix(boards) open on the newest drawing. Ticked 2026-12-18 from the log: `scene restored 1 frame(s) late
  board=aa4506c0` at 2026-12-16 14:08:43, so the race is real and the wait handled it.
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
- [ ] (arcterm) **The agent panel snaps to a file's width** (`railslide.ts`, `collapsiblerail.tsx`; agent-rail-tabs 7b
  reads the width on every frame, on the test app's dev build). With a long Chat in front and the panel on Overview,
  open a file from a Chat link: the panel is at the file's width at once, with no stutter while Chat wraps; close the
  file: back to 300 px at once. Collapse and open the panel: it still slides. With Windows' Animation effects off,
  it opens and collapses at once. Commit: perf(agents): the agent panel snaps between Overview's width and a wide
  tab's.

## 2026-12-10
- [ ] (arcterm) **By work: Other folds only sleepers** (`railblocks.ts` foldMarks, `agenttree.tsx` BlockDivider; not
  seen in the app). The Boards/Councils dividers were taken out again on 2026-12-12 (see that day). Fold Other: only items whose agents are all asleep close on the spring, the awake ones (and one asleep on a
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
  correction note and a reply with no English context. An arcterm agent still shows `English`.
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
- [ ] (arcterm) **By work: Other folds only sleepers** (`railblocks.ts` foldMarks, `agenttree.tsx` BlockDivider; not
  seen in the app). The Boards/Councils dividers were taken out again on 2026-12-12 (see that day). Fold Other: only items whose agents are all asleep close on the spring, the awake ones (and one asleep on a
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
- [ ] (arcterm) **Overview comes back to its own width on a double-click** (`agentrailpanel.tsx` RailHoldEdge,
  `agentrailtabs.ts` releaseRailHold; unit tests only, the dev app was not run). Open an agent's Files tab wide, then
  switch to Overview: it keeps the wide width. Double-click the panel's left edge (a thin line lights on hover): Overview
  goes back to its normal width. Switch to Ask and back: it does not widen again. On Files, Ask or Transcript the
  grip's double-click also drops a wider held width.
