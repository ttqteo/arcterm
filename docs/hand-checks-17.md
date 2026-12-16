# Waiting on a hand check, part 17

Older lines of `docs/hand-checks.md`, moved here when it grew past its size; the rules and the list of parts
are in that file. Tick a line here when it holds, then remove it; a part left empty is deleted.

## 2026-12-15
- [ ] (arcterm) **Listen alone under a study reply, and its switch** (`StudyReply` in `chatstudyview.tsx`,
  `chatListenOnAtom` in `studylistenstore.ts`, `markArrivals` in `chatstudy.ts`, branch `feat/study-listen-only`; end
  state seen in the study-chat scenario, motion not traced). With English only on, send a message and wait for a reply
  that took over 15 s: Listen should open under it on the spring, not snap in, and no In short / Tóm tắt tiếng Việt
  rows show. Then Settings → Appearance → Chat → Listen under replies off: every Listen row closes on the spring; on
  again: they open the same way. Press the switch twice fast: the rows end open, at full height.
- [ ] (arcterm) **A message sent while the sleep loop compacts an agent is kept, and the agent stays awake**
  (`wshserver_agentsleeploop.go`, `agentctl.NoteSubmit`, the arc mod's `compactnow`; Go and mod tests only, the
  refusal that queued the compaction was not reproduced). After this build, watch waveapp.log for `agent sleep:
  compacting "<name>" … before it sleeps` on an idle agent, then send it a message from Chat within the minute: the log
  should say `took a prompt after its compaction was asked for; it stays awake`, the agent answers, and it does not
  fall asleep. If Claude Code refuses the compaction, its transcript shows no `<command-name>/compact` row for it.
- [ ] (arcterm) **A press in a brainstorm's review keeps the review, and the Brainstorm tab lists what waits on you**
  (`talkInRail` in `brainstormmodel.ts`, `WaitingRows` in `railbrainstormpane.tsx`, branch `fix/rail-review-double`;
  `brainstorm-rail-chat` steps 4b and 4c check the end states, not yet run). With a done design that has an agent's
  guess and a changed decision, put Chat in the center and the rail on Brainstorm: under Review the design, "Waiting on
  you · 2" lists both, newest first, as the review does. Hover a row: it fills. Click it: the review opens in the center
  with that row open and in view. Press That's right there: the review stays as it was while the agent writes (its
  working note shows; no Close the design chip; Decided so far and Boards show once). Back in Chat, the list shows only
  what is left, and goes when nothing is.
- [ ] (arcterm) **A pinned app's Page favicon shows a real dev server's icon** (`pkg/pagefavicon`, `railiconpicker.tsx`;
  the `services-rail-icon` scenario uses a fixture page with one SVG `<link rel="icon">`, and Go tests cover
  `/favicon.ico` and an SPA that answers every path with its index page). Pin one of your own apps (a Vite app names
  `/vite.svg`; others serve a multi-size `favicon.ico`), right-click it, Change icon…: the Page favicon row should
  preview the icon the browser tab shows, and picking it should draw it on the rail, sharp at 16 px. Stop the app and
  restart arcterm: the icon should still show while the app sleeps.
- [ ] (arcterm) **A pinned agent keeps its place when you message it** (`treeorder.ts` `bumpKey`'s `held`,
  `treeviewstore.ts` `bumpAgentInTree`; a unit test checks the pure part, never tried in the app).
  Pin two agents in one folder, then send the lower one a message from the Agent composer and from Chat: it stays
  second, and no `[tree-bump]` line for it lands in `waveapp.log`. Send one to an unpinned agent: it still moves to the
  top of the unpinned rows.
- [ ] (arcterm) **Usage is no longer warmed at startup, and wavesrv keeps about 90 MB less** (`usage:warmcache`,
  `pkg/projectactivity/tally.go` `WarmUsageOn`; a Go test checks the switch and the `settings-usagewarm` scenario its
  row, but a test app runs no daily tally, so no app has skipped the warm-up yet). After installing, about 2 minutes
  after launch `waveapp.log` should say `usage cache: not warmed at startup (usage:warmcache is off)`, and the census
  `Backend` figure should sit near 650 MB instead of ~740 MB with the same agents. The first Usage visit then takes
  15-25 s. Turn on Settings → General → Get Usage ready at startup, restart, and the log should say `usage cache:
  warmed the last 28 days` instead.
- [ ] (arcterm) **A run lands with no hold and no link after main and its branch were rewritten in the same pass**
  (`findBaseReplay` in `pkg/orchestrate/landrewrite.go`; Go tests rewrite real repos with one old-to-new commit map, as
  `git filter-branch -- --branches` does, but no live run has landed this way). The next time you rewrite main with
  `-- --branches` while a branch-landed run is open, its run-finished wake should list no conflict, and its land should
  land with no hold and no link commit, both before and after you purge the old objects (delete `refs/original`, expire
  the reflog, `git gc --prune=now`). Check that `git grep` of a scrubbed path on main finds nothing.
- [ ] (arcterm) **A run lands by itself after main's history was rewritten under it** (`linkRewrittenBase` in
  `pkg/orchestrate/landrewrite.go`; Go tests rewrite a real repo's main, but no live run has landed across a rewrite
  yet). The next time you rewrite main alone (a path scrub, with the run's branch left as it is) while a branch-landed
  run is open, its run-finished wake should not list a conflict per base commit, and its land should land. Check main's
  log for `Merge main's copy of the run's base into wave/<run> before landing`. Only a rewrite of main alone makes it;
  a same-pass rewrite (`-- --branches`) makes none. Check that `git grep` of a scrubbed path on main finds nothing.
- [ ] (arcterm) **The lead offers One more round after a failed last Final round** (`finalFailedWake` / `grantedRoundOption`
  in `pkg/orchestrate/queue.go`, the final-stage-failed rule in `pkg/jarvis/leadprompt.go`; Go tests read the wake's and
  the rules' text and drive `AppendRound` with a grant, but no lead was ever asked and no one answered it). On the next
  Ask-me orchestrator run whose Final fails in round 3, the lead's question to you should offer `One more round`
  beside `Land anyway` and `Keep the land held`. Pick One more round: the lead writes a fix plan and submits it with
  `wsh jarvis dag submit --round --granted "<your words>" --plan <fix plan>`, the dag runs a round 4 and its Final
  runs again, and the run's next wake carries `the human granted round 4, past the last: <your words>`. If round 4
  fails too, the lead asks you again the same way. On an Autonomous run the lead completes held instead and offers no
  such choice.
- [ ] (arcterm) **A run you resume by hand is not paused again for 30 minutes** (`runregulator` `decidePause`,
  `runpause.Resume` sets `Run.NoAutoPauseUntil`; unit tests only, memory pressure never staged). With memory tight
  enough that the regulator pauses a run (`runregulator: pausing run <id>` in waveapp.log), press Resume on it: it
  keeps running, waveapp.log shows no second pause of that run for 30 minutes, and a resumed worker's first turn says
  the pause stopped its background shells.
- [ ] (arcterm) **dag status says why a worker's exit failed its task** (`HandleChildOutcome`'s task-failed row,
  `failureDetailOf`; unit tests only). When a task fails `worker-exit-unreported`, `wsh jarvis dag status t-N` shows a
  line `t-N failed (worker-exit-unreported): exited with code … ; its terminal ended: …`, the lead's wake carries the
  same, and the task's worker time is not 0 s.
- [ ] (arcterm) **A failed Final's error starts with its failing steps** (`failingFinalSteps` in
  `pkg/orchestrate/finalshots.go`, f9fa60dce; Go tests only, never seen in the app). On the next run whose Final fails
  on a scenario step: the run sheet's Final stage error and the lead's `the final stage failed` wake open with
  `N steps failed in shots.json:` and one `- <scenario>: <step>` line per failing step, its broken checks under it,
  before the output's tail. The pane should still read well with that block on top.
- [ ] (arcterm) **Decided so far beside the agent opens wider and keeps a drag** (`brainstormrail.tsx`
  `SLOT_WIDTH_KEY`; scenario `brainstorm-rail-chat` step 4 checks the opening width only, so no real drag, no reload
  and no switch was watched). With the details rail open, show an agent's brainstorm past its talk (a kickoff, a
  review): the right column should open at about a third of the agent's width, not 300px. Drag its left edge, switch
  the agent to Chat and back, then restart arcterm: it should open at the width you dragged it to. Double-click the edge:
  it goes back to a third. Switching Chat ↔ Brainstorm moves the header buttons by the width difference in one step,
  with no slide.
- [ ] (arcterm) **A real safeguards flag keeps a judge's or worker's row reading working** (`wshserver_safeguards.go`
  `safeguardsRetryAsWorking`; the unit tests and the `agent-readings` scenario hand wavesrv a made-up transcript and a
  published Notification, so no real Claude Code flag, no real Notification hook and no real fallback model was run).
  The next time Claude's safeguards stop a reply in a judge or a worker (Chat shows "safeguards stopped the response
  above · continuing once with that noted"), watch its row, the agent's header and Chat through the retry and the move to
  the fallback model: all of them read working, never "judge is asking you", "asking" or "Waiting on you in the
  terminal". If one reads asking, wavesrv's `waveapp.log` has a line `agent status: … now asking|waiting … from hook …`
  naming the report that did it.
- [ ] (arcterm) **A real /compact drops the header's context at once** (`wshcmd-agenthook.go` `lastCompactTokens`,
  `wshserver_compacttokens.go`, `liveagents.ts` `usageAfterCompaction`; the unit tests and the `agent-readings` scenario
  hand it a made-up transcript and a published SessionStart, so no real `compact_boundary` record was read, and a
  SessionStart hook that runs before Claude Code has flushed the boundary to disk was not seen; it also covers the ring
  under Chat's input, which parts 11 and 12 list as `contextPctNow`). In a Claude agent with a large context, type
  `/compact`: when it finishes, the agent header's context, the details rail's context line and the ring under Chat's
  input drop together to the size the Compacted divider says was kept ("N → M tokens"), before the next reply, and read
  the measured size again after the agent's first tool call. If they stay at the old size until then, the hook read the
  transcript before the boundary was written and reported no size.
- [ ] (arcterm) **A nested interactive claude started through a pipe leaves the agent alone** (`pkg/agentobserve/nested.go`
  `nestedSession`; Windows only; the unit tests hand it chains and the `CLAUDE_CODE_EXECPATH` value, so no real Git Bash
  pipeline, no real hook environment and no real process walk was run). From a Claude agent's Git Bash in arcterm, have
  the agent start an interactive claude the way its tool would, `timeout 120 claude … | cat` (no `-p`, a short prompt
  into it or a `--resume` of any session) and let that session run a turn. The agent's row keeps its own state and title
  (never idle under the nested session's title), Chat keeps the agent's own conversation with your message not stuck at
  Sending…, and the agent's `wsh agentctl` stream is still there once the nested claude ends.
- [ ] (arcterm) **Verify's failed Skip and Undo say so in the row** (`railverify.tsx` `skip`, `verifystore.ts` `skipVerify`;
  scenario `rail-verify` step 5 refuses one skip in the page and reads the message, but the run that wrote it starts no CDP,
  so the step has not run yet). Run `task verify:ui -- rail-verify`: step 5's `5-skip-failed` shot shows the no-result row
  still open with `Couldn't skip: the skip was refused` under its buttons in red, and `5-skipped` shows it gone once the
  second Skip went through. Nothing in the tile moves for the message: it appears and goes with no motion.
- [ ] (arcterm) **Review the sidebar's motions, one list now** (`reviewpage.tsx` over `reviewItems`; written by an Arc run
  agent, so no CDP and no motion was watched: the `sidebar-review` scenario asserts each end state and that each row is
  drawn once, not the frames between). Press Review with a few agents: a summary that arrives fades in (about 140 ms, no
  slide) and its row slides to its group on the layout spring, with no copy left behind; a group's heading folds in
  with its first row and away with its last. Flipping a Close / Keep switch moves no row. Press Close N: the
  closed rows fold to height 0 before the page leaves. Open and fold Kept earlier on its head: its rows fold open and
  shut on the same spring, and pressing the head twice fast leaves them at a full height or gone, never half-way. Close
  the page with Esc, reopen it and press Read again: no row reading "Reading…" stays under the list. With reduced
  motion on, every one of these snaps to its end state.

## 2026-12-14
- [ ] (arcterm) **A block dropped on another block's header goes inside it** (`agenttree.tsx` `BlockInto`, `railblocks.ts`
  `canMoveInto`; scenario `sub-blocks` steps 10 and 11 drive the hit test with synthetic drag events and read the end
  state, so no real mouse drag, no drag cursor and no motion was watched). In By work, drag a block's header with the mouse
  over another block's header: near its top edge the accent line lights above it (a reorder); over its middle the whole
  header lights up in the accent instead, at once, and follows the pointer with no flicker between the two. Let go there:
  the dragged block and its agents slide in under the target a step in, and a folded target opens. Over the middle of the
  block it already sits in, of a block inside it, or of Other or Boards, nothing lights and the cursor says no.
- [ ] (arcterm) **The Files tab's tree strip slides, and the file follows its edge** (`railfilesview.tsx` `useTreeSlide`;
  scenario `rail-worktree-files` step 8 reads the strip's width before and after the slide, not the motion between).
  With a file open beside the tree on an agent's Files tab, press Hide file tree (the button at the right of the file's
  header): the strip's width slides to nothing on a spring while the file's right edge follows it, the two never part,
  and the strip's own content (its header row, the rows) keeps its 250px and is clipped, not squeezed. Press Show
  file tree: the same in the other direction, the tree finding the open file's row. Drag the panel's grip across the
  611px line while a file is open (the tree shows from 611px, 610px and under it hides): the tree hides and shows with it. With reduced motion on in the system, the strip goes
  and comes at once. Opening the first file from the tree (an italic preview tab) and the preview turning real on a
  double click make no motion at all.
- [ ] (arcterm) **Ctrl+Shift+Y hides the file tree on a Mac** (`bindings.ts` `agent:files-tree`; the key is `Ctrl:Shift:y`,
  Control and not Cmd, since Cmd+Shift+Y is macOS's Make New Sticky Note; the CDP run here is Windows, where Ctrl is the
  modifier). On a Mac with a file open beside the tree on the agent panel's Files tab, press Control+Shift+Y: the tree
  hides, and again: it shows. Press Cmd+Shift+Y: the system's own service answers and the tree stays as it was. The
  button's tooltip reads Hide file tree with the chord in the Mac's spelling.
- [ ] (arcterm) **A parent block folds with its child blocks** (`agenttree.tsx` rows' `levels`, `railblocks.ts` `foldMarks`;
  scenario `sub-blocks` step 5 reads the end state of the fold, not the motion; written by an Arc run agent, so no CDP ran and
  no motion was watched).
  In By work, nest a block inside another (Move into…, twice for three levels), then press the parent's divider to fold it
  and again to open it. The child dividers and their agents should close on the same spring as the parent's own agents, with no
  row left behind or jumping, and open again from where they were. With an agent inside a child block asking you (or one open),
  folding the parent leaves only that agent drawn right under the parent's divider, at the parent's level, not stepped in.
- [ ] (arcterm) **The rows reflow after Move into… and after a drag out** (`agenttree.tsx` `BlockDivider`, `BlockGap`, the row
  wrappers' `data-block-level`; scenario `sub-blocks` steps 2, 3 and 6 read the end states, and no CDP ran and no motion was
  watched). Right-click a
  block, Move into… another: the block and its agents should slide to their new place under the target's divider a step in,
  and the target should open if it was folded, so the moved block is never lost under a fold. Drag a nested block's divider to
  a gap at the top level: the line lights in the gap (stepped in when the gap is among a parent's children), the block and its
  agents slide out to the top level, and nothing flashes. A gap among another block's children shows no line and the cursor
  says no.
- [ ] (arcterm) **Open in new window: what CDP cannot see** (`src-tauri/src/filewindow.rs`, `filewindow.tsx`; written by
  an Arc run agent with no CDP: the `file-window` scenario asserts everything the page and the host's commands show,
  including minimize, maximize, the pin's state, the remembered frame and the RAM). (1) Press the pin on a file window
  and put another app over it: the file window stays above it; unpin, and the other app covers it. (2) On a Mac: the
  window's frame has the traffic lights at the place Sidecar's have, no buttons of its own, and they close, minimize and
  zoom it. (3) With two file windows open, close the main window: both close with it, and starting arcterm again opens
  no file window. (4) Make the What's new picture with a file window open (`node scripts/whatsnew-shot.mjs file-window`)
  and replace `<!-- shot: none -->` on the CHANGELOG's Open in new window line with the comment it prints.
- [ ] (arcterm) **Zed opens from a file link** (`pkg/zed`, `pathlinkcontext.tsx`; scenario `zed-file-link` reads the menu
  rows and what each asks wavesrv, with Zed stubbed, so Zed itself never starts there). With Zed installed, right-click a
  file link in an agent's Chat. Open in Zed opens the file at its line in a Zed window on the agent's folder, and a second
  link of that agent reuses the window. Open folder in Zed goes to the same window. Show change in Zed opens Zed's diff
  view: an edited file against HEAD, a file the agent committed against the copy before its newest commit, and a new
  file against an empty side, each old side colored as the file is. Quit arcterm: Zed stays open. On a Mac, check the
  same, Zed staying open included (`detach_other.go` starts it in a session of its own).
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
- [ ] (arcterm) **For later's click opens Quick look** (`briefsurface.tsx` openLater; scenario jarvis-brief-later step
  6 saw it open and close, motion not watched). In Jarvis, click a For later row with a real transcript: the Quick look
  dialog fades in over Jarvis with the transcript; Esc closes it; its Open goes to the session (a Claude one asleep on
  the roster, a live one to its agent). Enter on the row under the j/k cursor does the same.
- [ ] (arcterm) **A chain of waiting agents nests level by level** (`agenttreemodel.ts` buildAgentTree, dca9b386a;
  unit tests only). In one folder, let agent B wait on A and agent C wait on B: the sidebar shows A, then B one step in,
  then C two steps in, each with its tree guide lines; neither B nor C shows "waits on …".
- [ ] (arcterm) **A Chat file link opens from a folder the agent cd'd into** (`pathlinks.ts` transcriptCwds, 49e1400bd;
  unit tests and a replay on the real transcript, not clicked in the app). In the evopov-arm-e agent's Chat, click
  `eshuf_test.json`: it opens `mit-thesis/harnesspov/results/evopov/eshuf_test.json` beside the agent, no toast.
- [ ] (arcterm) **Old agents keep their sidebar place when a new agent starts** (`treeorder.ts` capOrder, 864c1f241;
  unit tests only). With an old agent you have not written to near the bottom of its block, start a new agent: the old
  one stays where it was, and waveapp.log has no `[tree-move]` line for it at that moment.
- [ ] (arcterm) **Mark as unread / Mark as read in an agent's row menu** (`agenttree.tsx` unreadMenuItems,
  `unreadagentsstore.ts` markLastTurnUnread; unit test only). Right-click an idle agent with no count: Mark as unread
  puts a 1 on its row. On an agent you are not viewing it stays; open it in Chat and Chat goes to that last turn. On the
  agent in view showing its terminal, the 1 stays until you switch away. On a row with a count, Mark as read clears it.
  An asking agent and a run's worker offer neither.
- [ ] (arcterm) **An agent's dev-server ports on a line of their own** (`agenttree.tsx`, `data-agent-server-line`;
  typecheck only). An agent that left dev servers running shows the server glyph and its ports on a third line under
  the model line, with more ports before `+N` than before; the model, branch and columns line no longer holds them.
- [ ] (arcterm) **One file header in Code and the File tab** (`fileheader.tsx`; end state seen in CDP shots, motion not
  traced). Open a deep file in Code: folders read grey, the name bold, the head folds to `…` (its tip is the full
  path), and a folder click shows it in Files. Open `⋯`: it grows from the button as other menus do, Wrap shows `Alt+Z`
  and a tick when on, Blame shows `B` (press `b` with the menu open), Pin ticks. In the agent panel's File tab at 300 px
  the name never cuts below a few letters; Esc in its menu closes only the menu, not the file.
- [ ] (arcterm) **Close asks no more** (`agentactions.ts` `confirmCloseSession`, `sessiondelete.ts` `closeAsks`;
  unit-tested, not tried in the app). Right-click an idle agent in the tree and pick Close, press Ctrl+Shift+W on
  one, and press a × (sleeping row, chat chip): each closes at once, no dialog, and a toast reads `Closed "<name>"`
  with the reopen keys; Ctrl+Shift+T brings it back. A working agent, a lead with a run and a terminal still show
  their dialog.
- [ ] (arcterm) **Chat reads in a wider column** (`--container-read` 880px, `--container-readbox` 840px in
  `tailwindsetup.css`; not tried in the app). In a wide Chat the text and the message box are wider, the box 20px in
  from the text on each side. Skim and Focus read sit side by side from a 1032px pane and stack below it, and the text
  never runs under the stacked pill as the pane narrows. A sleeping agent, Sessions, Pair, Peer and Held match Chat.
- [ ] (arcterm) **New agent with a task starts in the background** (`launchfocus.ts`, `launchermodal.tsx`; the CDP
  scenario `new-agent-background` drives it with a node stand-in, not a real harness). With an agent in view, start
  Claude Code from New agent with a task: you stay on that agent, a toast reads `Started "<task's first line>"` with
  Open, and the new row works on the task. Open it a minute later: its conversation shows the task taken and answered.
  Start one with an empty Task: it opens at once, the cursor in its terminal.
- [ ] (arcterm) **Brainstorm leaves the header switch while the agent asks** (`agentheader.tsx`,
  `switchListsBrainstorm`; end state in CDP, motion not traced). Start a brainstorm: the switch stays Chat · Terminal
  from the start, with no Brainstorm showing for a moment and going. A part link in the rail's Brainstorm tab opens the
  design in the center: Brainstorm joins the switch, pressed, and the fill slides to it; Esc takes it away again, the
  fill back on Chat. Once the design is done, Brainstorm is back, not pressed; a click puts the review in the center.
- [ ] (arcterm) **The Code view's sticky line is opaque** (`monacotheme.ts`, `editorStickyScroll.background`; unit
  test only). With `editor:stickyscrollenabled` on, open a long file and scroll inside a function: the pinned `def` /
  `function` line at the top has a solid ground, and the line under it no longer shows through its text. Switch theme:
  the band follows the new background.
- [ ] (arcterm) **Double-click a resize edge for the default size** (`agentrailpanel.tsx` RailResizeGrip,
  `diffpanel.tsx`, `brainstormrail.tsx`, `codesurface.tsx`, `codeeditorarea.tsx`; typecheck only). Drag each edge to a
  new size, then double-click it: the right panel's wide tabs go to their default width, the Diff panel to 340 px and its
  log split back to its default, the brainstorm rail to its first width, the Code sidebar to 280 px, the Code side column
  to half. Each stays after a reload. A double-click does not leave a half-drag behind.
- [ ] (arcterm) **Close and Delete for an open agent** (`agentactions.ts` confirmDeleteAgent, `sessiondelete.ts`
  canDeleteAgent; `agent-sleep` and `tree-multi-close` passed, but no fixture agent has a transcript, so none shows
  Delete). On a Claude agent with a few turns, open the header's … menu: Close (plain, Ctrl+Shift+W) is last, and More
  above it holds a red Delete with "to trash". Delete asks, then the agent's tab goes, its row leaves the sidebar, and the
  session is gone from History and in `~/.arc/trash`. The same Delete is under More in its sidebar row menu and its board
  bubble menu. A run's lead or worker, a Pi agent and a terminal show no Delete. A working agent's Close dialog is blue;
  Ctrl+Shift+T brings the agent back. Once a run lands, its ✓ row in Chat reads `✓ Close run · N open` and asks a blue
  Close run; a lead-less run row's menu has Close run (plain, not red). A committed agent's Chat chip reads "close agent"
  ("đóng agent" in VI).
- [ ] (arcterm) **Drag Boards and Other in By work** (`agentblocks.ts` insertInOrder, `agenttree.tsx` BlockDivider;
  `rail-blocks` passed but drags neither). Drag the Boards divider above a work block, then Other to the top: each lands
  where the accent line showed and stays after a reload. Drag another block below Other: it lands there. A block that asks
  still rises above an Other dragged to the top. In By project a folder's Boards divider does not drag.
- [ ] (arcterm) **A board opening: panel closing and the fit** (`agentsurface.tsx` rail effect, `boardcanvas.tsx`
  `keepOpeningFit`). With the right panel open, open a board from its tree row: the panel folds closed as it does on `d`,
  and the drawing stays centred and whole while the canvas widens, with no jump at the end. Its chats stay bubbles. Close
  the board: the panel comes back open.
- [ ] (arcterm) **The drawings row's ‹ ›** (`boardstrip.tsx` StepButton). On a board with one drawing there are no
  arrows; when a second drawing lands they fade in beside the row. ‹ is dim on the first drawing, › on the last; a press
  eases the view to the next drawing and the keyboard stays on the canvas (← → still step).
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
