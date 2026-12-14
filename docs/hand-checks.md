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
- [ ] (arcterm) **Opening the design from the Brainstorm tab keeps the details rail** (`agentsurface.tsx` swaps
  `BrainstormRailSlot` and `AgentDetailsRail`, `RailRow` in `brainstormpane.tsx`; scenario `brainstorm-rail-tab` steps 4
  to 6 read the end states, not the swap). With a question open, press a part's link in the Brainstorm tab so the design
  opens over Chat, so the details rail stays on the right. Let the agent finish its last question (or ask a new one)
  while the design is open: the surface swaps the slot and the details rail in the same place, and the design's Boards
  and Decided column moves between the rail and the design's own row. There should be no double slide and no jump in the
  column.
- [ ] (arcterm) **The "Close the design" chip comes and goes without motion** (`brainstormpane.tsx`, the design's back chip,
  which reads `talkInRail`). With the design open over Chat, the chip appears when a question starts and goes when the questions end,
  with no fade or slide. Confirm that reads as fine.
- [ ] (arcterm) **The Brainstorm tab's folds and bodies** (`railbrainstormpane.tsx`, `foldReveal`, `viewFade`; scenario
  `brainstorm-rail-tab` step 10 reads the fold states, not the motion). Press the Decided so far and Boards fold heads
  twice fast: the body slides, the chevron turns, and the final state matches a slow press. When the questions end, the
  tab fades from the talk body to Review the design. A new question fades in.
- [ ] (arcterm) **Esc, `b` and Alt+C around the Brainstorm tab** (`bindings.ts` `agent:brainstorm-back`,
  `agent:brainstorm-open`, `agent:view-cycle`; unit tests and scenario `brainstorm-rail-tab` steps 6, 7 and 12). With a
  question open and the design open over Chat, press Esc: Chat comes back with the question still in the tab, and the
  details rail does not jump. With the focus off the Agent surface (on the nav rail), press `b`: the rail opens on
  Brainstorm with the focus in the tab. Alt+C from Chat goes Terminal, then Chat, never to the design.
- [ ] (arcterm) **A brainstorm's first question slides the rail open on Brainstorm** (`maybeOpenRailFirst` in
  `brainstormroute.ts`; the slide is the rail's own, `collapsiblerail.tsx` / `railslide.ts`; scenario `brainstorm-rail-tab`
  step 1 reads where the rail ends up and what it holds, written by an Arc run agent, so no CDP and no motion was
  watched). With the rail closed on an agent in Chat, let its brainstorm ask its first question: the rail slides open from
  the right edge on the Brainstorm tab to about 600px, the same motion as opening it by hand, and Chat narrows beside it
  without a jump. Close the rail and let the next question arrive: the rail stays closed.
- [ ] (arcterm) **The rail's width between Brainstorm and a 300px tab** (`agentdetailsrail.tsx`, `agentrailpanel.tsx`,
  `railslide.ts`; scenario `brainstorm-rail-tab` steps 2 and 10 read the widths once they settled, not the change). With
  the rail on Brainstorm, click Overview, then Brainstorm again: the width goes between the Brainstorm width and 300px the
  way File and Overview do today, in one step with no slide through the widths between, Chat's lines wrapping once and
  not on every frame. Brainstorm keeps the width you dragged it to, and File's tabs keep theirs.
- [ ] (arcterm) **Chat's question card and the pointer line swap** (`chatconversation.tsx` `CardSlot`, the slot keyed
  `rail:<cardKey>` while it draws the line; scenario `brainstorm-rail-chat` steps 1 to 4 read each end state, not the
  swap). With a question open in Chat, switch the rail between Brainstorm and Files: the card and the one-line pointer
  trade places in the card slot, which springs between their heights as it does when one card takes another's place,
  with the conversation above standing still. The same for the Confirm the design card on a done design, and closing the
  rail brings the card back the same way.
- [ ] (arcterm) **Drag Boards and Other in By work** (`agentblocks.ts` insertInOrder, `agenttree.tsx` BlockDivider;
  `rail-blocks` passed but drags neither). Drag the Boards divider above a work block, then Other to the top: each lands
  where the accent line showed and stays after a reload. Drag another block below Other: it lands there. A block that asks
  still rises above an Other dragged to the top. In By project a folder's Boards divider does not drag.
- [ ] (arcterm) **Chat's stop button as a plain square** (`chatcomposer.tsx` `[data-chat-stop]`, b73af3249). While an
  agent works, the stop button is a 12px filled square with no white button around it; hover shows a light background
  in the 28px area, and Tab shows the focus ring. Check it in a light theme too.
- [ ] (arcterm) **The context popover's motions** (`chatfooter.tsx` ChipMenu/ContextChip, `chatcontextpopover.tsx`,
  `ctxbreakdownview.tsx`; written by an Arc run agent, so no CDP and no motion was watched). In Chat, click the ring at the
  footer's right: the panel fades and scales in from its bottom right corner (about 140 ms), the ring keeps its fill while
  it is open, and Escape, a click outside or the ring again fades it out at once with the focus back on the ring. Open
  Memory files: the rows slide open under it (about 360 ms) and the chevron turns 90° with it; fold it and they slide
  shut; with reduced motion on both snap. On an agent whose folder nothing has read, open it: the head and the percent
  show at once, a skeleton bar and three skeleton rows stand where the groups will be, and when the read lands (about
  30 s) they crossfade to the bar and groups without the bar's segments growing in from zero. A group you had open stays
  open through Refresh. With the popover open, a turn ending moves Messages and the head's figure in place.
- [ ] (arcterm) **The footer's left part folds in and out** (`chatfooter.tsx` `data-chat-footer-left`, `foldX`; no motion
  was watched). Open a Chat on an agent in a git folder: after the first token total arrives, "branch · 1.6M tokens" folds
  in from the left (about 140 ms) without the model, mode and ring jumping. Press Sleep on the agent: the branch and total
  fold away as the moon words fold in; wake it: they come back the same way. Narrow the Chat: the branch truncates with an
  ellipsis before anything else moves, and the right group stays on the first row.
- [ ] (arcterm) **A real /context read from the popover** (`chatcontextpopover.tsx`, `readCtxBreakdown`; the scenario seeds
  the breakdown, so no headless claude ran). On a Claude agent whose folder has no read yet (a fresh app start), open the
  ring's popover: the skeleton shows "Reading what fills the …k from Claude Code's /context… about 30 s", then, about 30 s
  later, the groups: Messages first with "≈", System tools, Memory files, Skills and the rest, each percent of the window.
  Open the Agent details rail's Context part on the same agent: it already holds the read (no second 30 s). Press
  Refresh: "Reading…" replaces the read time and the groups stay; press Compact on an awake agent: the popover closes and
  `/compact` is typed into the terminal.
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
