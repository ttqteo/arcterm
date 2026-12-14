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

Older parts: [part 16](hand-checks-16.md) · [part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) ·
[part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2026-12-14
- [ ] (arcterm) **The nav rail's Show labels** (`navrail.tsx`, `navrailstore.ts`, `navrailwidth.ts` `navRailNarrow`;
  unit tests and typecheck only, a run agent runs no CDP). On the Agent surface with a terminal up, right-click the
  rail's empty space: one item, Show labels, checked. Click it: the rail snaps from 78px to 56px in one frame, the
  labels go, the terminal grid widens once with no replay or flicker, and hovering an icon shows its name beside it.
  Right-click Cockpit: the same menu, unchecked; right-click a pinned app: its own Unpin / Move menu. Shrink the window
  under 900px and widen it again: icons only throughout. Settings → Appearance → Nav rail → Show labels is off with
  the changed dot; turn it on and the rail snaps back to 78px with its labels. With the right panel dragged to its
  widest, labels off lets it go 22px wider. Scenario `nav-rail-labels` checks the end states.
- [ ] (arcterm) **The Agent sidebar is a fixed 320px** (`AGENT_TREE_PX` in `rowfields.ts`, `agenttree.tsx`; unit
  tests and typecheck only). Turn Tokens or RAM off in Settings → Appearance → Agent sidebar: the sidebar stays 320px
  and long titles show more words. The right panel's drag still stops with Chat at 420px or more. Scenario
  `sidebar-columns` (steps 1 and 9) checks the width.
- [ ] (arcterm) **Closing the last agent of a block drops the block** (`closetab.ts` `dropEmptyBlocks`,
  `agentgroupstore.ts` `dropEmptyBlocksAfterClose`; unit tests only). By work: make a block with New block… on one
  agent, then Close agent on it. The block's divider and its name in Move to block go. Close one agent of a block that
  still holds another: the block stays. The first close also clears the old names: `wsh getmeta -b workspace
  "session:*"` lists only blocks an open or asleep agent is in.
- [ ] (arcterm) **Chat's Send is a filled accent square** (`chatcomposer.tsx` `data-chat-send`, `data-chat-stop`; no dev
  app was up, so not seen). Empty box: the square is dimmed. Type: it turns full accent with the white return arrow.
  While the agent works: one button only. Empty box: Stop, a white square. Type: Stop folds out and Send folds in
  at the same spot, with no jump; clear the text and Stop comes back. Esc with text in the box still stops the agent. Asleep: the square widens to Wake and
  Waking… without its corners jumping. Check a light theme too: the arrow stays readable on the accent.
- [ ] (arcterm) **New agent's Model button names the model Default runs on** (`launchermodelpicker.tsx`,
  `launchermodel.ts` launchModelLabel/defaultModelNote, `GetClaudeSettingsModelCommand`; written by an Arc run agent,
  so no CDP and no motion was watched: the label swap is a text change with no motion of its own). With
  `"model": "claude-opus-5-5"` in `~/.claude/settings.json`, open New agent on Claude Code: the title row reads
  `Model: Default · Opus 5.5`, and the first open after an app start may swap from `Model: Default` to it without the row
  jumping in a way that moves the Close button under the pointer. Open the menu: the Default row reads `Default` with
  `Opus 5.5 · settings.json` at its right, the check still on Default. Alt+M steps Fable 5.2 → Opus 5.5 → Sonnet 5.5 →
  Haiku 5.5 → `Default · Opus 5.5`. Launch on Default: the agent's command has no `--model`. Remove the `model` key (or
  set it to `sonnet`, then to a made-up long id) and reopen the menu without restarting: it reads a bare `Default` and
  `Claude Code decides` (`Default · Sonnet 5.5`; the long id truncates with its full text on hover). A board's draft
  chat window's Model button shows the same words.
- [ ] (arcterm) **Listen reads a study reply aloud, in the real app** (`studylisten.ts`, `studylistenstore.ts`,
  `chatstudyview.tsx` ListenRow; spec `2026-12-13-study-listen-slow-read-design.md`; the player has only run against a
  fake `speechSynthesis`, so a real voice was never heard). On a Mac build (WKWebView) and on Windows (WebView2), with
  English only on and a real study reply of several paragraphs, a list and a code block: press Listen under it. A voice
  reads the paragraphs in order at an easy pace, the block being read is tinted (it fades in over about 140 ms and snaps
  out as the next one takes over), code, tables and cards are skipped without a word, a link is said as "link" and a path
  as its file name, and no sentence is cut off early. The button reads Stop meanwhile; press it: the voice stops at once
  and the tint goes. Press Listen on a second reply while the first reads: the first ends, the second starts, and the
  first reply's button is back to Listen. At the end the tint goes by itself. Start Quick translate's Listen during a
  reading: the reply's reading ends and its button goes back to Listen. On a machine with no English voice the button is
  greyed and its title says why. Commit: feat(study): Listen under a study reply reads it aloud, block by block.
- [ ] (arcterm) **The Read tab, with a real long reply** (`studyreadview.tsx`, `studyreadstore.ts`, `read.go`; the
  scenarios stub every RPC, and no motion was traced). After a day of real study replies with at least one over 150 words
  of prose, open Study → Read (`g e`, then the Read tab): the header names the project and the day ("A reply in <folder>,
  from yesterday"), the first part shows and "<k> more parts" stands for the rest. Press Enter on a part: the next part
  fades in (about 140 ms), the old one drops to the quieter tone at once and the page keeps the new part in view. Press
  Listen (`l`) on a part, then Next: the voice cuts off and the button goes back to Listen; with the Read tab's Listen
  playing, the part is tinted too. Select a word in the text and press `w`: a toast, and the word is in Words tagged "you
  added". Press Next on the last part: the summary box fades in and takes the focus. Type 61 words: the refusal line
  fades in and Check does not move. Commit: feat(study): the Read tab: one reply, one part at a time, then a
  one-sentence check.
- [ ] (arcterm) **A real haiku check of a summary** (`ReadCheck`, `BuildReadCheckCall` in `read.go`, `prompts.go`; the
  tests stub the model). Write one or two sentences on a real read and press Check (`Ctrl`+`Enter`): the box says
  "Checking…" for a few seconds, then the result fades in over the box: "You got the main point.", "You got part of it." or
  "Not quite.", "The main point:" in one plain sentence, a line on what you left out for part and not quite, and up to 3
  fixes of your English. Try a summary of something else on purpose: it should say "Not quite.". Press Read it again: the
  whole text appears under the kept result. Check again: the result is replaced, and the Overview's Slow reads tile
  does not count the day twice. Commit: feat(study): the slow read in wavesrv: keep long replies, pick the day's, check
  the summary.
- [ ] (arcterm) **A real long reply is kept, and the next day picks it** (`captureRead` at `StudyHookBegin`,
  `pickRead`; the tests write the files themselves). Have an agent answer in English only mode with a reply of 150 words
  or more of prose (not a diff or a log dump): at once the Today card on the Study rail goes from the "Slow read: a long
  English reply …" line to "Slow read · about <n> min" and the Study tab's dot lights, with no reload; the file is in
  `<data dir>/study/reads/<today>.json`, and nothing of it in the vault. A reply that is mostly code does not light them.
  The next day, open Study → Read: the pick is the kept reply nearest 350 words, from yesterday, and it does not change on
  a second open. Finish a read after midnight: the check is stored and counted in the read's own day. Commit: feat(study):
  the slow read in wavesrv: keep long replies, pick the day's, check the summary.
- [ ] (arcterm) **The Slow read card on Today swaps without a jolt** (`studytodayview.tsx` SlowReadCard; scenario
  `study-rail` step 19, motion not traced). In the Agent rail's Study tab, with a read waiting, then after its check:
  the card swaps nothing → ready → done on an opacity fade only, and the blocks below it jump by the height difference
  without a spring. Check that it reads fine in the narrow rail and not janky, and that Read it / See it open the Read
  tab. The Study tab's dot lights for a read alone and goes when it is checked. Commit: feat(study): the Slow read card on
  Today, its dot and the Overview's Slow reads.
- [ ] (arcterm) **A folded By work block keeps its working and unread agents** (`railblocks.ts` agentsKept/keepsOpen;
  unit tests and rail-blocks step 21 updated, not run live). Fold a block holding a working agent, one with an unread
  count and an idle read one: the first two stay drawn under the divider, the idle one closes on the spring. When the
  working one ends, its unread count keeps it; once read and another agent is open, it closes. j/k steps only onto
  the rows still drawn.

## 2026-12-13
- [ ] (arcterm) **Sticky heads and tables after the long-Chat restyle fix** (`pinnedpromptbar.tsx` bandRuleFor,
  `chattable.tsx` measureSoon; measured on a test app only). In a Chat with code blocks, scroll until a code block's
  head sticks: it sits right under the pinned prompt band, not behind it, and stays there as the band changes to the
  next prompt. Open a tool step with long output and scroll it: its row sticks under the band too. Tables keep their
  planned column widths (no column squeezed to a word a line), also in the first Chat opened after the app starts.
  Commit: perf(chat): opening a long Chat restyles it less.
- [ ] (arcterm) **Boards in one Boards block, in every mode** (`flatlist.ts` boardsBlock, `railblocks.ts` foldMarks,
  `agenttree.tsx` BlockDivider and BoardRow; spec `2026-12-13-boards-in-rail-design.md`; scenario `board-groups`
  rewritten but not run, and no motion traced: the run agent runs no CDP). With 3–4 real boards: By work shows a
  "Boards" divider (left chevron, board mark, count, rule) after the work blocks and before Other; No grouping shows it
  after the agent rows; By project shows one at the end of each folder's items, above the folder's terminals. Press its
  chevron: the boards roll up under it on the spring, leaving the board on the stage and one with an unseen drawing;
  press again, they open. Fold it in By work, switch to No grouping: still folded. Press twice fast: it ends as a slow
  press would, no row stuck half-height or invisible. Reduced motion: it folds and opens at once. Each board's second
  line names the agent that drew it; close that agent: it reads `<name> · closed`, fainter. Drag a board: it reorders
  inside the Boards block and is refused in a work block; an agent is refused among the boards. With pinned agents, the
  rule under the pinned block shows only while rows follow it.
- [ ] (arcterm) **The sidebar's "↓ 1 asking" pill** (`askingjump.ts`, `agenttree.tsx` AskingJump, the Stop hook's
  `question` flag; branch `feat/asking-below`; scenario `asking-jump` on a fixture roster, motion not traced). Needs the
  new `wsh` (an installed build). Let a real Claude agent end its reply on a question ("…, A hay B?") and scroll it out
  of the sidebar's view: the amber pill pops in at the bottom edge (on the spring, from its bottom), at the top edge
  when the row is above. Click it: the list scrolls smoothly so the row sits in the middle and the agent opens; the pill
  pops out. Reply to the agent: it no longer counts. An agent that ends on a question inside a folded By work block
  stays drawn under the fold. Reduced motion: the pill appears at once and the jump does not animate.
- [ ] (arcterm) **The [lag] line counts time away apart** (`stallwatch.ts` `inUseAt`, `IDLE_MS`; unit tests only).
  Leave arcterm in front with agents working and lock the screen (Win+L) for 20 minutes: the `[lag]` lines of that time
  put their slow frames under `idle (no input 2m+)`, and `in use` has few or none. Then read a reply for a minute
  without touching anything: its frames still count as `in use`. Commit: feat(stallwatch): the [lag] line counts
  frames with no input apart.
- [ ] (arcterm) **A click beside a long Chat no longer stutters** (`tailwindsetup.css` `html[data-text-drag]`; measured
  on a production-React dev app: 0.7 s of slow frames per click beside a 20k-element Chat, then none). Open an agent
  with a long Chat (Show earlier a few times) and click around the Chat and the tree for a minute: no hitch at each
  press, and the next `[lag]` lines show few long frames. Then drag a text selection from a reply upward onto the pinned
  prompt band: the selection still ends on the reply under the band, not on every turn above it. Commit:
  perf(chat): a press no longer restyles every element of the app.
- [ ] (arcterm) **A folded By work block keeps the agent open and the ones asking** (`railblocks.ts` foldMarks; branch
  `feat/fold-keep-focus`; unit tests only). Open an agent in a block, fold the block: its row (and its run's rows) stays
  under the folded divider while the rest close on the spring. Click an agent in another block: the first one closes.
  An agent that starts asking inside a folded block opens under it; j/k steps onto it. The folded divider shows no
  asking badge any more.

## 2026-12-12
- [ ] (arcterm) **Subagents and background tasks still update in the list and Chat** (`subagentsAtomFor`,
  `backgroundTasksAtomFor`, `compactionsAtomFor`, `samePlain` in `subagentsstore.ts`; `sameWaits` in the tree; branch
  `perf/agent-maps`, no CDP run). With an agent that starts a subagent and a background shell task: its sidebar row
  shows the subagent working and then done, the Chat background line counts the task and clears when it ends, a
  `wsh agents wait <tab>` nests the waiter under its target and un-nests when the wait ends. After 30 minutes with
  10+ agents, `[lag]` long frames stay well under the 1.18.8 numbers (233 per 10 min at the worst).
- [ ] (arcterm) **A board on its own has its own panel** (`boardrail.tsx`, `railowner.ts`, `panelBoard` in
  `boardbubbles.ts`; run be3a3b16, its `board-panel` scenario written but never run, no CDP in the run). Focus an agent
  of project A, then open a board of project B that has no live bubble (its agent closed) from its row: the right
  panel has only Files, listing B's root; double-click a file: it opens as a file tab, with no Comment or Quote on a
  selection and no Open in Diff, and the focus stays on A. `d` folds and opens it. Close the board: A's panel is back
  on the tab it was on. Watch the swap between the two panels frame by frame (motion-trace): the width may snap from
  the agent's file width to Files' 300px, the same snap a tab change makes; any other jump is a bug.
- [ ] (arcterm) **Opening a board attaches no agent; the account stays under a bubble's full Chat** (`openBoard`'s
  `attach` in `boardsplitstore.ts`, `noAccount={inBubble}` in `chatcomposer.tsx`; branch fix/chat-account-board, scenarios
  `boards-split` 1b and `boards-library` 8 updated but not run). With an agent that drew a board in focus, open the board
  from its tree row, Library's Open on Agent and the header's switcher: the board shows, no bubble joins its corner, and
  the agent stays in focus. Open on the card the agent's draw ended in: that agent becomes the board's bubble. Drag an
  agent onto the board: it becomes a bubble. Then, with the board still open, look at that bubble's Chat wherever it
  shows wide (not in the bubble's 400 px window; the board chip beside Send is there): the account name sits left of
  the model under the box. In the bubble's window: no account.
- [ ] (arcterm) **A woken agent keeps its /effort; a run takes `--reasoning`** (`WithSessionEffort` in
  `pkg/blockcontroller/agenteffort.go`, `RunAgentOptions` in `pkg/jarvis/runexec.go`; c6d70f4d6, not tried in the app).
  In a Claude agent type `/effort max`, Sleep it, Wake it: Chat's model chip reads max on its next turn and its
  block's `cmd:args` end with `--effort max`. `/effort auto` then Sleep/Wake: no `--effort` is left. Then
  `wsh runs start "say hi" --reasoning max`: the run's agent's `cmd:args` carry `--effort max` and its chip reads max.
  Since 13eb55eae a restart pins it too: with an agent on `/effort max` still running, quit and reopen arcterm (or
  install a build); the restored `claude.exe`'s command line ends with `--effort max`. Since the replies' level is
  read too, set an agent's effort in Claude Code itself (its own effort control, no `/effort`), let it answer once,
  Sleep and Wake it: it comes back on that level. From an agent, `wsh agents send <worker> "/effort max"` fails with
  `EC-SLASH-COMMAND` and nothing reaches the worker.
- [ ] (arcterm) **By work: boards and councils are loose rows again** (`flatlist.ts` blockRows; not seen in the app).
  In the Agent list, By work: no "Boards" or "Councils" divider; each board and council is a row of its own under the
  pinned agents and above the first block, a board's bubbles still under it. Drag a board among those rows: it moves;
  drag it into a block: refused.
- [ ] (arcterm) **Clicking the for-later ribbon clears the mark** (`LaterMark` in `agenttree.tsx`; not seen in the
  app). Mark an agent for later, hover its ribbon: it drops a little longer and the pointer is a hand. Click it: the
  mark goes, the row is not selected, a "Later mark cleared" toast's Undo brings it back with its old "marked … ago".
  A sleeping agent with a mark: hover the row, the × sits left of the ribbon and each takes its own click.
- [ ] (arcterm) **`c` copies a Chat selection** (`chatquotemenu.tsx`; not tried in the app). Select text in Chat: the
  bar reads ↩ q, copy c, ask a. Press `c`: the copy button shows its check and the clipboard holds the text; Ctrl+C
  does the same. In the chat box, `c` still types a c.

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
