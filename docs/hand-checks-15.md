# Waiting on a hand check, part 15

Older lines of `docs/hand-checks.md`, moved here when it grew past its size; the rules and the list of parts
are in that file. Tick a line here when it holds, then remove it; a part left empty is deleted.

## 2026-12-10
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
  unit tests cover the choice, and `chat-finished-turn` step 5 runs it on a fixture whose records carry no ids). Do it once
  with a Claude agent and once with a Pi or Codex agent, whose records carry no ids. Let an agent finish a long reply
  while you look at another agent. Open it: Chat opens at the "1 new turn" rule. Scroll half way down the reply, switch
  to another agent, then come back: you are where you left off, not at the rule, and the log says `[chat-unread] back
  at the turn already opened at`. Read to the end, let it finish a new turn while away, come back: Chat opens at the
  new rule.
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
- [ ] (arcterm) Words of the day (`daily.go`, `studytodayview.tsx`; the scenarios stub `daily`, so the real list was never read). On the first read of a new day open the Study tab's Today: `Words of the day 0/10` lists ten words with their meaning (your New notebook words first, then the built-in lists). The block fades in when the state read arrives, not before. Grade one in Words: its check appears, the count reads 1/10, and the tab's dot stays until the typed practice and all ten are done. `Learn them` opens the Words review (the day's new words come first, then the older due cards; the Words tab opened any other way has the due cards first). New words outside the list read `waits for a day's list` in Words and are not in the review queue; on a second machine over the synced vault the same ten words show.
- [ ] (arcterm) The switch label at 9:00 and 18:00 in the real app (`pkg/study/schedule.go` `StartSchedule`, `studytoggle.ts`; unit tests call the tick with a time of their own, and the scenario only stubs `until` and `offtoday`). With the default hours (Mon–Fri 9:00–18:00) and Chat open on a Claude agent, change nothing across 9:00 on a working day: the switch turns on by itself and reads `English · until 18:00`; across 18:00 it turns off and reads `English: off`. Turn it off at 10:00: it reads `English: off for today` and stays off until 9:00 of the next working day; click it and it is on again. A sleeping laptop that wakes at 19:00 must come up off. The first launch of this build on a working day inside the hours (no `schedule.json` yet) turns English only on at once, even for someone who never used it: check that this is acceptable. The pill's width grows and shrinks as `· until 18:00` appears and goes while its fill fades; the text swap between `English: off` and `English: off for today` does not jump; at a narrow Chat width the longer pill does not push the footer out.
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
  English. Turn English only off: the next reply is in the language you write (the hook adds the one "English practice is
  now off" line, `study.OffLine`, on that message only), and the hook adds nothing on the messages after it.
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
  Rust build). 2026-12-18: it never worked (the request went as an object, which wry's handler failed on, so the host's
  handler never ran); now a string, tried only with a CDP drag of files, where posting folder handles came back empty:
  check a real Explorer drag, and whether a dropped folder gets its chip. Drag a PDF over 3.5 MB from Explorer onto New
  agent's Task box: a chip with its name appears at once with no size and no error, and the launched agent's prompt lists the original `D:\…` path (no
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
- [ ] (arcterm) **Show earlier steps by 10 turns and stays drawn across a switch** (`chatconversation.tsx` showEarlier,
  `earlierTurnStart`, `transcriptplace.ts` drawnFrom; unit tests only, never run in the app). In a long agent heavy with
  tool calls, the pinned prompt bar counts N turns; a press of Show earlier makes it about N+10, not the whole session,
  and what was in view stays put. Scroll up to the top by hand: 10 more each time. Switch to another agent and back:
  the count is what it was, and the view does not jump as the earlier lines are read again. In a Claude agent each
  press draws without a wait even deep in a long session (it reads only those turns: `readTranscriptTurns`,
  `beforeturns`); in a Codex agent Show earlier still works, reading lines as before.

## 2026-12-08
- [ ] (arcterm) **A sleeping agent keeps its row where it was** (`agentsidebarmodel.ts` projectTree, `flatlist.ts`;
  the "N asleep" group is gone). Unit tests only; the `agent-list-flat` step 6 and `rail-blocks` step 10 scenarios were
  rewritten but not run. Let an agent fall asleep (or Sleep it) in By work, Flat and By project: its row stays in its
  block or folder, dimmed with the moon, with no slide to the foot; no "N asleep" row anywhere. In By work a sleeper with
  no block sits in Other, and the grouping turn may file it once. Alt+digits still reach it.
- [ ] (arcterm) **A finished compaction adds no unread turn** (`unreadagents.ts` compactingIds/nextUnread; unit tests
  only). Type `/compact` in an agent, switch to another agent before it ends: when it ends, the first agent's row and
  the Agent badge gain no count, and opening its Chat shows no "1 new turn" rule. Let an agent auto-compact in the
  middle of a turn off screen: the turn's end still adds one.
- [ ] **(arcterm) A judge's reply shows no `arc-answer` code block** (`pairrelay.ts` bodyOf, `agentpair.withoutAnswer`).
  Open the working agent's Chat of a pair whose judge answered a question card: the judge's reply card shows its
  edits card and prose, no ARC-ANSWER code block (an older relay too); Text as relayed on a new relay holds no
  `arc-answer` fence either. Start a pair on a reply whose arc-pair list has an A item: the judge advises on it with a
  `keep A<n> — …` row in its edits, not in an `arc-answer` block.
- [ ] (arcterm) **A double-click on an agent shown alone keeps it alone** (`agenttree.tsx` openRow, `boardbubbles.ts`
  aloneOnDoubleClick). Pin an agent that is a board's bubble and open the board: a double-click on its row shows its
  chat the whole stage. Scroll its Chat up, then double-click the row again (in the Pinned block too, and once with the
  board closed): it stays the whole stage and Chat goes to the bottom; the board and its bubble window do not come back.
- [ ] **(arcterm) Opening a board moves no agent in the tree** (`markBubbles`, `BoardRow`, `bubbleWhere`). In By
  project, pick a top-level agent whose tied board has a row, click the board's row: the agent's row does not move or
  indent, and its second line says ` › <board>` (no fold, count or `reads …` line on the board row, which shows only
  its name; its tooltip still says `· reads <chat>`). Drag another agent onto the board: same. Click ` › <board>` on a
  row: the board opens. Let a bubble sleep 5+ minutes: it stays a row with its mark, never in "N asleep". A long board
  name truncates on the line, with the full name in the tooltip. Fold the tree: the peek card lists the bubbles as
  plain rows, with no board frame.
- [ ] (arcterm) **The initiative pane keeps its width when a scrollbar appears** (`railinitiativepane.tsx`,
  `[scrollbar-gutter:stable]` on `data-rail-initiative-scroll`). In an agent's rail, open the initiative pane on a
  short initiative, then open a chunk's status menu so the pane overflows: the title, progress bar and chunk cards
  keep the same right edge before and after the scrollbar shows.
- [ ] (arcterm) **Closed streams let go, and an asleep agent off screen drops its pane** (`wshrpcutil-base.ts`, `wshrouter.ts`, `panemounts.ts`; unit tests only, never run in the app). After two hours of normal use the `[census] wiring` line in `waveapp.log` keeps `open rpcs` in the tens, not climbing past a hundred, and its brackets name what is open. Let an agent fall asleep, switch away from it: the `[census]` terminal count drops by one. Open it again: its Chat (or its sleeping transcript) shows at once and its terminal under it holds the old output. Wake an agent from the rail while another is focused, then open it: its terminal shows the new session running, not a blank pane.
- [ ] (arcterm) **A Chat row that slides in keeps no height of its own afterwards** (`stylerun.ts`, used by Chat's
  `Arriving`, the working line in `chatpane.tsx` and Review's `FoldBody`; proved in headless Chrome against motion
  12.40, never watched in the app). In a paired agent's Chat, let a judge reply arrive, then the next one: the older
  card folds, the newer opens, and the agent's reply under each card starts below it, never under the card. In DevTools
  no `[data-chat-item]` row keeps a `style` attribute once it has slid in. A new message still slides in and fades as
  before; the working line under your message and a file opened in Review still open on the spring.
- [ ] (arcterm) **Open in the panel from a background task's peek** (`backgroundtaskpeek.tsx`, typecheck and the
  command's unit test only). Click a detached command's row in the Agent tree (or a background shell's), then the panel
  icon left of the peek's ×: the peek closes and a terminal docks under the agent, printing the log's last 500 lines and
  then each new one as it comes (on Windows via `powershell … Get-Content -Wait`, in whatever shell the terminal opened).
  A row of a plain terminal docks under the agent in view. Ctrl+C ends the follow; the button is absent with no log.
- [ ] (arcterm) **The app bar's mode button by keyboard, and the bar when its width changes** (`railmodebutton.tsx`; the
  `rail-mode` scenario clicks and checks end states). On the Agent surface Tab to the button beside the project filter:
  it takes a ring inside its box. Enter opens the menu with the current mode focused, ↑/↓ move between the three rows,
  Enter picks and puts focus back on the button, Escape closes it the same way and the Agent surface stays put. Flip By
  work → No grouping: the button narrows by about 50px at once, the project half does not move, and the search box in
  the middle takes the room with no flash. With the Christmas theme on, the lights still hang between the bar's boxes
  and clear the wider split.
- [ ] (arcterm) **Move to block and the new block's name box: by keyboard, and their motion** (`agenttree.tsx`; the
  `rail-blocks` scenario drives the menu and the box with the pointer and checks end states, and the box was shot after
  it settled, so its motion was never watched). Right-click an agent in By work: ↓ to Move to block, → opens its submenu
  with the first pickable block highlighted (your own block is ticked and skipped), Enter files the agent there. In the
  submenu ↓ to New block… and Enter: the name box opens above the agent's row on the spring (its height grows from 0 and
  the rows below make room as it grows, none sliding over another) with the cursor in it. Type a name and Enter: the box
  folds while the new divider (count 1) shows right before the block the agent left and the agent's row travels under it.
  Escape, or Enter on an empty box, folds it with nothing changed. Open the box, then right-click another agent: the first
  box closes. With reduced motion on, the box opens and folds at once.
- [ ] (arcterm) **A real grouping turn, and the blocks' motion in By work** (`scenarios-rail-blocks.mjs` scripts the
  page's `AgentGroupCommand` and checks end states, so no real model reply has ever filed a block, and no motion was
  watched). With a Background AI key set, open three agents on one topic and two on another: about 3 s later the rail
  files them under labels the model made, each divider with its spark mark, and a later agent on the same topic is
  filed under the label already drawn. An asking agent's block rises to the top of the list and drops back when it is
  answered; dragging a divider shows the accent line between blocks and the blocks swap with no flash; Rename and
  Merge into… from a divider's menu keep the block at its row. With reduced motion on, all of it is at once. Also
  `public/whatsnew/`: the `rail-blocks` scenario's What's new picture lands there untracked (`shot: none` names none), so
  look at it, then delete it or give the CHANGELOG line its file.
- [ ] (arcterm) **The pinned block's motion in By work and Flat** (`agenttree.tsx`; the `rail-pinned` scenario checks end
  states, not motion). Pin an agent with none pinned: the block opens above the list on the spring (its height grows from
  0, no jump), the agent's row fades out of the list below and shows in the block at once, and the list slides up under
  it. Unpin the last one: the block folds shut while the row shows in the list, so for about a third of a second the
  agent reads in both places and fades from the block. Pin and unpin twice fast: it ends in the state of the last
  press, nothing stuck half-open. With reduced motion on, both are at once.
- [ ] (arcterm) **A block's divider by keyboard and its Grouping-is-off line** (`agenttree.tsx`). Tab to a label block's
  divider (the model's or one you made, not an initiative's or Other): it takes a faint highlight, and Shift+F10 opens
  Rename / Merge into… at it. Remove the Background AI key, open an agent with no initiative, wait for the grouping
  turn (3 s + the call): the "Grouping is off: it needs a Background AI key" line opens under the Other divider on the
  spring, and a press on it opens Settings → Background AI.
- [ ] (arcterm) **Chat's place survives a dropped window**: in an agent with a long conversation, scroll Chat up a few
  turns (not to the end) and note the prompt bar's n/N; open 13 or more other agents (or a board with that many), then
  come back to it and open it from a board's bubble too. Each time Chat opens on the same turn, not one far above it
  (`transcriptplace.ts` anchor, `chatconversation.tsx` restore). The `[chat-place]` / `[chat-show]` lines in waveapp.log
  say where Chat put its view: copy them into a bug row.
- [ ] (arcterm) **Skipped chunk colour**: open an agent's Initiative tab on an initiative with a skipped chunk; its
  segment in the progress bar is a faded violet, set apart from the green done ones and the grey pending ones, in the
  dark theme and a cool one (`briefrowviews.tsx` `SEGMENT_BG`).
- [ ] (arcterm) **Delete the hand copy of the grill-me skill** once arcterm has been rebuilt and `task install`
  has run: `~/.claude/skills/grill-me/SKILL.md` (and its folder). The copy was put there so `/grill-me` works
  before a build; after the install the arc mod has the real one as `/arc:grill-me`, and two skills declaring
  `name: grill-me` sit side by side. Check `/arc:grill-me` is listed first, then delete the copy.
- [ ] (arcterm) **The What's new picture for Ask in side chat is still `shot: none`** (the CHANGELOG line that opens
  Added: select a passage in Chat, press `a`). A run can't take it: with the Ask tab open on an answered question in
  the dev app, run `node scripts/whatsnew-shot.mjs rail-ask --selector 'aside[aria-label="Agent details"]'` and
  replace the `<!-- shot: none -->` in that line with the comment it prints.
- [ ] (arcterm) **The Ask tab's motion** (`railaskpane.tsx`; the CDP scenario `rail-ask-side-chat` checks end states,
  not motion). On a live Claude agent, select a passage in Chat, press `a` and ask a question: the tab fades in when
  the first question is asked; its green dot on the tab and the state line's dot ("Answering · N s") pulse while the
  turn runs; the caret at the end of the streaming text pulses; nothing jumps when the answer finishes.
- [ ] (arcterm) **The Ask tab's layout against the canvas `rail-ask-side-chat`**, at the rail's 300px: the quote above
  the question's bubble, the answer, the button that puts it into the chat box, the red failure line when a turn
  fails, and the box locked while a turn runs and open after it.

## 2026-12-07
- [ ] (arcterm) **A session Claude's safeguards moved to Opus 4.8 says so** (`readSafeguardSwitch` in
  `wshcmd-agenthook.go`, `safeguardmark.ts`). A real flag can't be staged: the next time Claude Code writes "Opus 4.8
  is answering instead" for the whole session (a second flag), the agent's header should read a shield, then
  `opus 4.8 · safeguards` (`opus 4.8` in a narrow cell), and Chat's model chip a shield before Opus 4.8. Both
  tooltips should say "moved it from Opus 5.5 to Opus 4.8 at HH:MM". After `/model claude-opus-5-5`, both marks
  should be gone by the next tool call. A first flag that Claude Code answers once on 4.8 should show no mark.
- [ ] (arcterm) **A dead launch reads quietly, a Restart boots into "Starting…", and a lead that ended keeps its Idle line
  after a reload** (`notifyevents.ts` launchDied, `chatempty.ts` relaunching, wavesrv's exit idle event; run ca29b0aa).
  `agent-start-failed` (steps 1c, 5d, 9) stages the starts, the relaunch's controller status and the reload, so three
  things stay unwatched. (1) Press Restart on an agent that exited before its session, with a real harness: Chat reads
  "Starting Claude Code…" while it boots, then its session opens with no "Finished" toast and no unread count. (2) Put
  arcterm in the background (another app in front), then let an agent exit before its session or fail to start: the OS
  raises no "Finished" notification. (3) End an orchestrator lead's process after its session (its tab stays), then
  reload arcterm: the lead keeps its own Idle line and stamp, and does not read "Exited before it started a session".
- [ ] (arcterm) **A board you drew on by hand keeps your shapes loose when the drawer answers on it**
  (`boardearlier.ts`, wavesrv's board read now carries `drawnts`). Final's scenarios run on stubbed board commands, so
  the real wavesrv read is unwatched. Make a board, draw two shapes on it in Edit, close it, then ask the drawer to draw
  on it from Chat (`@board`), once with the board closed and once with it open: your shapes stay outside any frame and
  the answer is drawing 1. Then undo that turn (the card's Undo), close and reopen the board: your shapes are still
  loose, with no "Earlier drawings" chip. An old board the drawer drew on before drawings were frames still opens as
  1 Earlier drawings.
- [ ] (arcterm) **Toasts arriving together open their places on the spring and never draw over each other**
  (`notificationtoasts.tsx` slots). Raise three toasts at once (three agents finishing in one moment, or a few quick
  errors), then dismiss one while another arrives, and push one more while the last is still opening: each toast's
  place opens on the spring with no jump, the older ones glide up with it, and once everything has settled every
  toast's shadow is not cut at the slot's edge, including one whose opening was cut short. With Windows animations
  off they appear and leave at once. The `notification-toasts` scenario samples every frame for overlap; the feel is
  yours.
- [ ] (arcterm) **A table in Chat keeps its planned columns while the reply streams and while the panel is resized**
  (`chattable.tsx`, `tablecolumns.ts`). Ask an agent for a 4-column comparison with two long prose columns: as rows
  arrive, a short column (a rank) stays on one line and no long column drops to a word a line; drag the Chat panel
  narrower and wider, and the columns re-share the width each time (below ~600px the table scrolls in its box). The
  `chat-table` scenario checks a finished reply only.
- [ ] (arcterm) **A step in the screenshots viewer's Steps panel opens and folds on the spring** (`finalshotsviewer.tsx`
  StepsDrawer, StepBody). Open a Verify or Final check viewer with Steps on, click a PASS row twice slowly, then twice
  fast; do the same on a failed step's "State read" and "Raw JSON": each grows down and folds back up, never snapping
  or sticking half-open, and a long Raw JSON box scrolls inside itself. The `final-shots` scenario checks the end states
  only (4b, 4c).
- [ ] (arcterm) **A send to an exited agent from its Cockpit card after a real reload, and to one still starting**
  (`agentcomposer.tsx` useAgentSend, `chatpending.ts` wakeFailure; run cdcbc119). The `agent-start-failed` scenario
  stands in for the reload by clearing the store and stages the wake's "not asleep" answer. Reload arcterm with an
  agent that exited before its session, open its Cockpit card's composer and send a line: the text stays in the box,
  the toast says it exited before it started a session and has a Restart button that starts it again, with no "not a
  live agent session" text. Send to an agent the moment it launches: a send that fails says it is still starting, not
  that its process exited.
- [ ] (arcterm) **Skipped chunks stay in the Initiative tab's bar, in a lighter grey** (`initiativepopovermodel.ts`
  popoverProgress, `briefrowviews.tsx` SEGMENT_BG). Unit tests only. Open the rail's Initiative tab on an agent of an
  initiative with skipped chunks (Kael sync 12-04): the count beside the bar has the Chunks list's total (`36/51`,
  done and skipped together), the skipped chunks' segments are a lighter grey than the pending track, and the header
  ◇ chip and a split cell's bar read the same count.
- [ ] (arcterm) **A judge stays out of Claude Desktop's import** (`pairlaunch.ts` JUDGE_ENV, `cockpit-actions.ts`
  env, 5a7afc151). Unit tests only. Open a new judge for an agent and let it answer once: the first record of its
  transcript under `~/.claude/projects/<slug>/` has `"entrypoint":"bench"`, its row still reports in (status, verdict
  folded in the worker's Chat), and Claude Desktop's Help → Troubleshooting → Import Claude Code CLI Sessions… no
  longer counts it.
- [ ] (arcterm) **A subagent's Agent step in Chat, against a real Claude session.** Not watched moving: the plan's
  `agent-subagents-transcript` scenario checks the `↳` line's cross-fade (step 2b) and the end states, and runs in the
  Final, but nothing watches the line arrive. In a live Claude agent's Chat with its stretch open, have it start an
  Agent call (an Explore, then one with `run_in_background`): within a couple of seconds of the child's file appearing,
  the step gets a muted `↳ <its call> · <elapsed> · N tools` line that grows in on the spring (the step row's own
  bottom padding gives up 5 px in the first frame, the one step in it: say if it reads as a jump), its type heads the
  step in place of a generic name, and Open sits before the spinner. Each new call
  cross-fades into the line; when the child ends the spinner is gone and the line reads `↳ done · …`. Open shows its
  interior, Esc comes back, and the same Open is on the child's finish notice. A long call (a long path or pattern)
  truncates with the full line as its tooltip and Open stays in view.
- [ ] (arcterm) **Held agent's bar stays on one row on Windows** (`heldpane.tsx`, Add button capped at
  240px). Hold an agent whose suggested initiative has a long title, with the Agent surface wide (bar at its
  760px): the machine line, Remove, "Add to …" (cut with …, full title in its tooltip) and Start now `Enter` sit on
  one row; in the narrow float beside the tree the bar still wraps, Start now last.
- [ ] (arcterm) **New agent: project search lists every project** (`shownProjects` in
  `frontend/app/view/agents/launchermodal.tsx`). With more than nine projects, press / or click "+N more":
  every project shows as a chip, the row scrolls inside its three-line height, ↓ then ← → walk them all; Esc closes
  the box and the row folds back to the last used.
- [ ] (arcterm) **Agent worker follow-ups (Kael sync chunks 26-33), not tried in the app.** Run `node
  scripts/cdp/final-verify.mjs agent-workers` (steps 1-2: the orphan item draws the worker's name once, its sub line
  reads `Worker <8 characters>`, Acknowledge stamps `agent:orphanack`). By hand: an orphan you Acknowledge closes about
  an hour later on its own; a `/compact` typed into a pi worker whose parent handed it a turn sends the parent no
  notice; killing a worker mid-turn (close its process) tells its parent "stopped before the turn you gave it ended";
  under a project filter, an orphan whose tab slept still shows in the Needs you strip.
- [ ] (arcterm) **Jobs popover: a capped RAM figure says "capped"** (`sizeLabel` in `frontend/app/cockpit/jobqueue.ts`,
  `jobpeaks.RAMShare`, branch `fix/jobqueue-idle-head`). With a command whose kept peaks × 1.2 pass a quarter of the
  RAM queued (record one with a big peak, or wait for one), its row reads "<quarter of RAM> capped", the tag sits
  where "measured" did without widening the row, and the tooltip names the cap and the uncapped figure.
- [ ] (arcterm) **Memory: Fix all against a real model, and the motion no scenario samples** (`FixAllButton` and
  `FixBatchLine` in `frontend/app/view/agents/setupmemory.tsx`). The `setup-memory-lint` scenario samples the button's
  Fixing… fade and the fix strip's fold on Undo, and presses Fix all only on a project the backend refuses, so
  nothing watches these. In a registered project whose memory has a lint finding (a memory with no `name:`, one MEMORY.md
  does not link): the Setup badge counts it, and Fix all · N fades in beside Check now (140 ms, no jump of the
  header). Press it: the label crossfades to Fixing… with a spinner, Check now and Fix all stay disabled, and a
  second press does nothing. When the model answers, the button fades out, a "Fix all changed N files" strip grows in
  under the header beside the routine one (if there is one) with the files rewritten on disk and MEMORY.md moved, and
  the badge drops. Its row in the queue opens a card with a diff per file. Undo folds the strip away and puts every
  file back.
