# Waiting on a hand check, part 13

Older lines of `docs/hand-checks.md`, moved here when it grew past its size; the rules and the list of parts
are in that file. Tick a line here when it holds, then remove it; a part left empty is deleted.

## 2026-12-01

- [ ] (arcterm) **Judge rounds in a worker's Chat: blue tint, woken-judge blocks, session root row, nested Judge & you list**
  (`pairmark.ts`, `chatpairrelay.tsx`, `chatpairmark.tsx` `pairTintClass`, `pinnedpromptbar.tsx`; fdfc78ca6, 5a8adbc58).
  Unit tests and the typecheck only. In a paired agent's Chat: the reply you judged, each judge card and the
  agent's answer to it (up to your next message) sit on a light blue band, its left edge on the bar, the ⚖ line and
  withheld cards included; an ask of yours under the reply while the judge reads, and the agent's reply to it, stay
  plain; the ⚖ beside Send is blue while relaying. End the round, then Wake the same judge
  from a later reply: the bar and tint run on unbroken from the first round, through the turns between. Open a new
  judge instead: its block starts apart. Scroll so a message in the block pins: a row over it shows ⚖ and the block's first
  reply's first line, and pressing it brings that reply back just under the band (the chat-judge-reply scenario's
  session-root step checks this on fixtures). Open the counter's list: judge rows sit one level in under your message, only the reading group open; the
  chevron and → / ← fold and unfold on the spring, a folded group shows "N judge", ↑↓ skip folded rows.

- [ ] (arcterm) **Detached commands show under the agent that ran them**
  (`frontend/app/view/agents/agenttree.tsx` `BackgroundTaskRows`, `detachedstore.ts`, `backgroundtaskpeek.tsx`). The
  `detached-tree` scenario passed in the run's Final (end states); no motion was watched. From an
  agent's terminal run `wsh detach node -e "setTimeout(()=>{},20000)"`: within 15 s a row appears under that agent,
  after its background tasks, reading the command over `detached · running · <1m`; the agent's own state does not
  change, and it still shows while the agent sleeps. Click the row: a peek opens beside it on the log, a second click
  closes it. When the process exits, the next poll turns the row to `detached · stopped · hh:mm:ss` with the log's last
  line on a third line and an X at its right edge on hover; the row grows by one line, so watch that the rows below
  slide (they ride their `layout="position"` wrapper) and nothing jumps. X removes the row at once, closes its peek if
  open, and it stays gone after the next poll and after a restart. Run `wsh detach` from a plain terminal: its row
  hangs under that terminal's row. Tab to a stopped row: Enter opens the peek, Tab again reaches X, and Enter on it
  dismisses (focus then falls to the page: the row it was on is gone).
- [ ] (arcterm) **A brainstorm whose run is paused reads "paused", not "building"**
  (`frontend/app/view/agents/brainstormrunmodel.ts` `runStepView`). Pause a run a brainstorm handed off to (SIEM-portal's
  `e00c1b39` is one): the brainstorm's tree line says `paused 0/7 · run e00c1b39`, and its Run step says "The run is
  paused: 0 of 7 tasks landed" with a grey dot and who resumes it.
- [ ] (arcterm) **The startup loader's hologram is drawn by a worker** (`hologramloader.worker.ts`,
  `startuploader.tsx` WorkerHologram). With Jarvis's form on Hologram, quit and open arcterm: the hologram on "Setting up
  arcterm" builds layer by layer and sways without freezing or jumping while the agents load, then the corner
  hologram takes over. Checked only outside the app (the worker in a headless Edge: frames at most 28 ms apart while
  the page's main thread was blocked for 3 s); not seen in a packaged build, where the worker must load under the
  app's CSP. If the screen shows Sprout instead of the hologram, the worker failed to start.
- [ ] (arcterm) **A launch parks the sessions of runs that ended a day ago** (`pkg/wcore/parktabs.go`, called from
  `cmd/server/main-server.go` before the listeners). After installing: `waveapp.log` has a line
  `parked N tabs of runs that ended more than 24h0m0s ago` (about 1,500 on the first launch), the Agent tree still shows
  every live and sleeping agent and the runs of the last day, and the launch's `[stall]` lines at `stormbatch` are
  gone or far shorter (they were 3.4 + 1.5 + 4.0 s on 2026-12-01). `wsh agents unpark` prints the count;
  `wsh agents unpark --run <oid>` puts one old run's sessions back in the tree at once, without a restart.
- [ ] (arcterm) **A board on the stage shows its agents as bubbles, and a bubble opens a chat window**
  (`agentsurface.tsx`, `chatbubbleview.tsx`, `chatbubble.ts`, `.bubble-window-in` in `tailwindsetup.css`). Typecheck,
  unit tests and `task verify:ui -- boards-chat` steps 7-7l, which see end states only. Open a board from a chat's
  card: it stands alone over the whole grid (no split beside the agent, no Expand, no Focus board in the header) and
  the agent's round 48 px bubble sits in its bottom-right corner (provider mark, state dot, a blue count of unread turns
  or an amber "?" while the agent asks) with a dashed + under it. The agent's chat window is already open: a 400 px
  window left of the bubbles, its bottom level with the lowest, fading and growing from 94% out of the corner in about
  0.3 s (the terminal or Chat inside is not redrawn, and nothing resizes while it moves; with reduced motion it appears
  at once). Fold (the bar's `-`) and a second click on the bubble close it at once, and Fold leaves the keyboard on the
  bubble. With a long agent or project name the bar cuts it with a title; with a narrow window the window narrows to
  fit left of the bubbles. Dock (the bar's panel icon) shows the agent alone: the board is gone and the agent's own
  header is back; open the board again and the agent is no bubble of it, the others still are.
- [ ] (arcterm) **The bubble's chat window opens and folds with no size animation** (`agentsurface.tsx` cell looks,
  `chatbubbleview.tsx`). Typecheck, unit tests and `task verify:ui -- boards-chat` steps 7e and 7g, which see the end
  states only. On a board with a bubble, click the bubble: the agent's chat appears as a 400-wide window over the board,
  left of the bubbles, with only the short fade-and-scale out of the bubble's corner (its layout size is final from the
  first frame: nothing slides from the agent's old column, and the cell never flashes at its place in the grid); click
  the bubble or Fold: it is gone at once and the bubble stays. The terminal under it does not redraw or replay when the
  window opens and folds (watch it with the agent working in Terminal). Dock hands the screen from the board to the
  agent in one step, with no flash of the board and no jump of the chat's text.
- [ ] (arcterm) **A new agent's window opens as it goes live** (`chatbubblestore.ts` newBubbleAgent, `agentsurface.tsx`).
  `task verify:ui -- boards-chat` step 7k runs it against a stubbed launch (a fixture tab joins the roster); the real
  launch and the timing are not seen. On a board, press the + in the corner: the board stays in front while the new tab
  starts (no bubble yet, the + still there), then the new agent's bubble arrives in the column, the + moves down one
  place without a jump, and the agent's chat window opens at once with the window's own entrance, the terminal not
  redrawn. With the agent slow to report in (a busy machine) the bubble comes late, up to a minute, and its window
  opens then; a launch that fails shows a toast and leaves the board as it was.
- [ ] (arcterm) **An agent dropped on a board becomes its bubble with no jump** (`griddropoverlay.tsx`,
  `boardbubblesstore.ts`). `task verify:ui -- boards-chat` step 7c drops a synthetic drag and reads the end state only.
  Drag an agent's row from the tree over a board: the whole board dims with one dashed zone labelled Add as bubble
  (the same wherever the pointer is, it does not glide to an edge), and fades out on the drop; the agent's bubble
  appears in the column with nothing else moving (the board, the focus and an open window stay as they were). Drag the
  same row over an agent's cell: the usual Replace / Place zones, as before.
- [ ] (arcterm) **A crashed agent stays asleep instead of losing its tab** (`pkg/blockcontroller/agentcrash.go`,
  `checkCloseOnExit`; wake nudge in `wshserver_agentsleep.go` runWake). Unit tests only. In the dev app, start a Claude
  agent, give it a long task, and kill its `claude.exe` from Task Manager mid-turn: within ~2 s its row reads
  "Crashed at HH:MM (exit 1) · Wake resumes it", stays out of "N asleep", and waveapp.log has `agent crash: block …
  kept asleep`. Wake: it resumes the same conversation and its first turn is the "Your process crashed…" nudge. Kill one
  idle: Wake sends no nudge. `/exit` in an agent still closes its tab.
- [ ] (arcterm) **A Claude account switch no longer fails a run mid-plan** (`shellcontroller.go`, `stopRequested`).
  Unit tests cover the pieces, not the path. Start an orchestrator run, and while its lead is still planning switch the
  Claude account and restart the lead from the dialog: `wsh runs show <run>` stays executing, with no "lead exited
  before submitting a plan".

- [ ] (arcterm) **Copy on a board in Chat's board viewer** (`canvasthumb.ts` boardRect, `data-board-clip`): open a
  pick card's or Canvas card's boards from Chat, show one board, press Copy above its right edge: it turns to "Copied"
  and a paste gives the board. Same on the brainstorm band's board.
- [ ] (arcterm) **A toast shows over an open dialog** (`notificationtoasts.tsx` z-[72]): with a dialog open (Chat's board
  viewer), make an error toast: it draws above the scrim, a click on it leaves the dialog open, and with Jarvis's pet
  peek open the toast now sits over the peek too.

- [ ] (arcterm) **A folded folder counts its sessions marked for later** (`agentsidebarmodel.ts` projectTree `later`,
  `agenttree.tsx` `FoldedLater`). Unit tests only: the `asleep-group` scenario's new steps 1b, 2 and 5 check it but have
  not run: on 2026-12-01 16:27 its app never booted (wavesrv took 66 s to listen, db open 26 s, "memory is tight at
  startup"; the page timed out first). Rerun it off-hours. Mark an agent for later, fold its folder: the folder row shows a small amber
  ribbon and 1 after the asking badge; unfold: the ribbon is the row's own again. In a folder whose agents all sleep
  (e.g. SIEM-parser) the folder row shows it beside the moon; a marked sleeper inside a folded "N asleep" row puts it
  on that row, before the unread count. It appears and leaves with the fold, at once, as the folder's other counts do.
- [ ] (arcterm) **A sleeper joins "N asleep" only 5 minutes after it fell asleep** (`agentsidebarmodel.ts`
  sleeperIds, `ASLEEP_GATHER_MS`). Unit tests only. Put an agent to sleep: its row stays in its folder, above the
  "N asleep" row. Within a minute after it has slept 5 minutes it folds into the group, with the same motion as when
  an agent fell asleep before, and Alt+digit stops reaching it while the group is folded. Also rerun
  `task verify:ui -- asleep-group` off-hours: on 2026-12-01 it stopped at arrange (its awake fixture agent never got a
  row while wavesrv logged critical paging); the shot showed the two 30-minute sleepers gathered.
- [ ] (arcterm) **Chat scrolls past your prompts without a hitch** (`pinnedpromptbar.tsx`, a74387093). Measured before
  the change only (the dev app was stopped for low memory): a smooth-paced scroll had 23% of frames over 20 ms. In a
  Chat with several prompts, wheel up and down through them: the pinned band pops in and is shoved out by the next
  prompt with no stutter; a code block's sticky head still sits under the band; the band's prompt list (the counter)
  opens, is placed under the card, follows a scroll while open and closes with its fade.
- [ ] (arcterm) **Focus read steps a block per notch of a mouse wheel** (`chatfocusread.ts` wheelNotch, a74387093): with
  Focus read on, spin a mouse wheel a few notches: the lit block moves one block per notch (it moved one block for the
  whole spin before); a trackpad swipe still steps once, and at the last block a notch scrolls on to the chat box.
- [ ] (arcterm) **The hologram slows off Jarvis** (`hologramview.tsx` hologramPace, ef96dc8fe): with the hologram form,
  on any surface but Jarvis and no agent working, it holds still; with an agent working it moves at a slow pace; on
  Jarvis, or with its peek open, it moves as before; a question still morphs it to the sphere smoothly anywhere.
- [ ] (arcterm) **Library's All activity draws its events as you scroll** (`conversationhistory.tsx` MergedFeed,
  3da570552): Library → Conversations → All activity shows the newest events, and scrolling to the end keeps adding
  older ones until the count in its header is reached.
- [ ] (arcterm) **The later ribbon sits clear of the row** (`agenttree.tsx` LaterMark). Mark an agent for later: an
  amber ribbon hangs from the row's top-right corner, in the right padding, over neither the unread badge nor the
  meta line, on a selected row, a hovered one, an asking one (amber wash) and a nested one; the hover says since when.
  No CDP was reachable when it landed.
- [ ] (arcterm) **A Board chip on a brainstorm question card peeks at its board** (`chatboardpeek.tsx`). With a
  question waiting whose options each have a board: rest the pointer on an option's Board chip for about a third of a
  second, you should see that board small above the chip with its name and "Click to open large", fading in; moving
  away removes it at once, and a click still opens the board large over Chat. Tab onto a chip shows it too, Esc hides
  it. The `rail-brainstorm-tab` scenario's peek step checks the end states, not the fade.
- [ ] (arcterm) **A Reply's quote is one pill in Chat's box** (`chateditorquotepill.tsx`, `quotespans.ts`): select a long
  passage in Chat, press `q`, type a question, Reply to a second passage, type again. Each quote shows as one line (quote
  mark, first words, "N lines") above its question; hover shows the passage; ← or a double-click opens it into `>` lines;
  Backspace beside it selects it, the next one deletes it; typing right before a quote at the box's start puts the text
  on its own line. The sent bubble still shows blockquotes. Branch `feat/quote-pill`.
- [ ] (arcterm) **The selection's right-click menu is compact, `q`/`c` work in it** (`chatquotemenu.tsx`,
  `contextmenu.tsx` `compact`, `accelKeyItem`): right-click selected text in Chat. Rows are shorter, Reply and Copy show
  `q` and `c`, no grey sublabels but Save for later's initiative; pressing `q` with the menu open quotes and closes it.
  Branch `feat/quote-pill`.

- [ ] (arcterm) **A folder's "N asleep" group folds with a project folder's motion** (`agenttree.tsx` AsleepGroupRow,
  `foldmotion.ts` rowFolds / foldedKeys). Written in an Arc run, which runs no CDP: the `asleep-group` scenario checks
  the end states, nobody watched it move. With two sleeping agents in a folder: a click on the "2 asleep" row at the
  folder's foot fades its sleepers in one level under it after the rows below slide down, and a second click fades them
  out together before the rows below slide up; folding the whole folder with the group open fades the sleepers with the
  rest; opening a sleeper, then folding its group, slides its row to just above the group row, lit, with no flash.
- [ ] (arcterm) **Ctrl+click a link in the message box opens it** (`chateditorurls.tsx`): type a URL in Chat's box and
  in the New agent Task box; Ctrl+click (Cmd+click on a Mac) opens the browser, a plain click only places the caret, and
  in a `!` bash command the URL stays in the shell colours. The `composer-links` scenario checks the paint and the
  hover, not the click.
- [ ] (arcterm) **New agent's Model menu pops, and Alt+M cycles it** (`launchermodal.tsx` ModelPicker, `springPop`).
  Written in an Arc run, which runs no CDP: the `launcher` scenario's steps 29–30 check the end states, nobody watched
  it move. In New agent (`Mod`+`N`) with Claude Code picked: a click on "Model: Default" in the title row pops its menu
  from the button's corner and Esc shrinks it away, the dialog staying; a second click mid-pop leaves it shut, not half
  drawn; `Alt`+`M` steps the label Default → Opus → Sonnet → Haiku → Fable → Default at once; launching on Opus starts
  `claude … --model opus`, and a reopen of that agent keeps it.
- [ ] (arcterm) **A running stretch of tools opens on its own, folds when the turn moves on** (`chatconversation.tsx`
  drawPart `work`). In a working agent's Chat the live stretch shows its rows under the spinner line as calls land; once
  the agent writes its next paragraph, the stretch folds to its line on the spring with no jump of the text below.
  Fold it while it runs: it stays folded. Open a finished one: it stays open.
- [ ] (arcterm) **Copy button beside ↩ Reply on a selection, in a council's Discussion** (`chatquotemenu.tsx`; an
  agent's Chat is covered by the `chat-quote` scenario, step 3c). Select text in a council's channel or thread: ↩ `q`
  then copy `c` sit off the selection's corner; `c` or a click copies it (paste somewhere to see), the icon turns to
  a check for about a second, the selection stays. Typing `c` in either box types a letter.
- [ ] (arcterm) **A launch's tabs and blocks land together** (`stormbatch.ts`, `wos.ts` `landLoads`,
  `agentstatusstore.ts` `settledReads`). Measured only in vitest, on a copy of a 1,670-tab workspace: 67 s of main
  thread until the roster is read became 0.4 s, the sidebar model computed 3 times, not 3,292. Never run in the app.
  Open the installed arcterm with the many finished-run sessions still in the tree: "Setting up arcterm" gives way to
  the agents within a few seconds of the window showing, and its figure moves without stuttering; the tree lists every
  agent and terminal it did before, none missing or stuck loading. Then open a new agent, close one and switch tabs:
  each shows at once, as before (a single load is not held back).

## 2026-11-30

- [ ] (arcterm) **An agent that did not change keeps its row** (`rostershare.ts`; the tree and the Agent surface read
  the roster by its shape, each row and pane reads its own agent). Counted in headless Chrome on the fixture roster only.
  On the Agent screen with several agents working: each row's activity line, age and token count keep moving; the
  header, the rail and Chat of the agent in view follow it (state, model, usage); an agent that starts asking, goes
  idle, sleeps, is renamed or closed changes its row at once; a split shows the right agent in each cell.
- [ ] (arcterm) **The running tool's ring steps round** (`chatstepsview.tsx` Spinner: `dashRun` in 3 s, 36 steps).
  Measured in headless Chrome and, as animation effects off, on the installed app; the new ring was never seen by a
  person. In Chat while a tool runs: the ring's dashes still read as going round (12 steps a second, a third of the old
  speed), it stays centred at 125% and 150% display scaling, and it stops with reduced motion. If it reads as stuttering,
  the choice is its speed and step count, not the smooth run it had.
- [ ] (arcterm) **Chat keeps the parts of a turn that did not change** (`chatconversation.tsx` DrawnPart), and the
  status pulses and the scroller lookup are cheaper (`pulsedriver.tsx`, `pinnedpromptbar.tsx` scrollParent). Measured in
  headless Chrome on a written live file; `chat-redesign`, `chat-council`, `chat-steps`, `chat-scroll-keep` and
  `chat-bubble-fold` read the same on it as before (the same three steps fail on both). With a real agent at work in
  Chat: a tool line that was running turns to done when its result lands, a stretch of tools opens and folds on a click
  while the reply streams, the last stretch still reads as growing, Copy, Fork and ⚖ under an earlier reply of the same
  turn still act on that reply, a council's summary still draws inside its panel, the pinned prompt band still follows
  the scroll, and every working or asking dot still pulses (none frozen, none pulsing after it stopped).
- [ ] (arcterm) **A streaming reply is drawn at most every 150 ms** (`chatlive.ts` LIVE_DRAW_MS, `chatlivestore.ts`).
  Measured in headless Chrome with a written live file, never with a real agent. In Chat, while Claude writes a long
  reply: the words still arrive steadily (no visible stutter), the first words of a reply and of each step show at once,
  the reply does not stay half-written when it ends (its last words land at once), and it is replaced by the
  transcript's copy without a flash or a doubled paragraph.
- [ ] (arcterm) **The Agent surface holds its roster and clocks while off screen** (`offscreenmodel.ts`, `cockpitshell.tsx`).
  Counted in headless Chrome on a fixture roster only. With real agents: stay on Cockpit or Jarvis while an agent works,
  then go to Agent: its tree row, header, ages and Chat are current at once, not as they were when you left. Close the
  focused agent from the Cockpit, then open Diff: it follows a live agent, not the closed one. Start an agent from the
  Cockpit's launcher and stay there: Ctrl+Tab and Alt+1..9 still reach it. In Float and folded into Sprout the terminal
  and its header still update.
- [ ] (arcterm) **The shell no longer renders on the roster; Jarvis publishes its lists only on a change; Library keeps its
  roster** (`cockpitshell.tsx` ShellSync, `briefsurface.tsx`, `conversationhistory.tsx`). Counted in headless Chrome on a
  fixture roster only. With real agents working: an ask still resets its answer draft, an agent that finishes off screen
  still gets its unread badge and a turn-end notification, a Doc review still opens and clears, a sleeping agent still
  shows its title, and the dock badge still counts. In Jarvis with a run sheet open, j and k still step through the runs
  and n / N is right after a run ends, and the sheet's chunk line still names the chunk after its stage changes. In
  Library, a session reads running when its agent starts, asking when it asks, and a run's card follows its lead.
- [ ] (arcterm) **A prototype's A/B/C chip sits above its slot, the shown letter filled** (`slotchips.tsx`).
  `task verify:ui -- proto-chips` failed twice at its setup step 0 (the launched terminal never reached the
  roster), so step 1b's new position was never read. Open a clickable prototype with a slot in the Canvas: the chip's
  bottom is just over the slot's top-right corner and covers nothing inside the slot (a card's buttons there show); the
  shown letter is an accent-filled square, the others readable grey; a slot at the page's very top keeps its chip
  inside the frame, over the slot's top. ‹ and › at the chip's ends step the variant one letter (A→B→C), the board
  swapping as a letter's click does; ‹ is dim on the first letter and › on the last, and neither does anything there.
- [ ] (arcterm) **A slot at the board's top has its A/B/C chip in the label row** (`slotchips.tsx`, protomodel
  `chipSpot`). No CDP fixture has a slot at the page's top (proto-chips' slot is at y 120). Open a board whose slot
  starts a few px from the top (`.superpowers/design/split-header-dedupe` BoardHeader): the chip sits on the label row
  over the frame, its right end at the slot's right less 12px, clear of Copy; the board's label truncates before it;
  nothing of the board is covered; hovering the chip outlines the slot; ‹ › and the letters swap the variant; under All
  (tiles) no chip shows.
- [ ] (arcterm) **Tab picks a slot, ← → step its A/B/C** (`canvaspane.tsx` chipKey claim and `arc-canvas-key`,
  `boardscript.js`). Unit-tested, and the `proto-chips` scenario step 4d (never run yet). On a board with two or more
  slots, in the board modal from Chat (several tabs) and in the Canvas pane: click a chip → its slot is outlined solid,
  its chip ringed, the other chips plain; Tab / Shift+Tab move the outline round the slots; → ← step that slot, holding
  at the first and the last letter (no jump to the next board). Click inside the board on a plain spot (not a field):
  the keys still drive the slots; in a field of the board they type there. Escape (outside the board) or a click on the
  surface ends it, and ← → step boards again. On a Mac also in the WKWebView build.
- [ ] (arcterm) **Idle cost: the hologram's frame pacing, hidden status dots, Library's clock** (`hologramview.tsx`,
  `pulsedriver.tsx`, `conversationhistory.tsx`). Measured only in headless Chrome on a fixture roster, never in the
  Tauri app. With the hologram form on: Jarvis still sways and breathes smoothly while calm, speeds up while an agent
  works or asks, and is drawn at once when the window comes back from minimised (it may hold its last frame for up to
  0.1 s). Go to Agent from another surface: every working and asking dot is pulsing again within a moment, none stuck
  dim. In Library → Conversations, a session that just ended reads "just now" and then its minutes, at most 15 s late.
- [ ] (arcterm) **Board model mode: the Model frame toggle's press** (`boardstrip.tsx` ModelFrameToggle). The scenario
  reads the end state (`board-model-frame` step 1), not the motion. Open a board with two drawings: Model frame sits
  beside Export in View as well as Edit, and presses on the drawing in view: it turns to the selected ground at once
  (a class swap, like Edit), the word shows in a wide cell and goes to the icon alone in a narrow one (under ~460px),
  the other drawing reads un-pressed when you move to it, and two quick presses end where a slow one does.
- [ ] (arcterm) **Board Undo: the button appearing and going** (`boardhistory.tsx`, `chatboardcard.tsx`). Same: the
  scenarios read the end state (`board-model-frame` step 3, `boards-chat` 6b), not the motion. After a drawn turn lands,
  Undo fades in on its History row (newest row only) and on the board's Chat card beside Open; press it and it fades out
  as the row reads "undone"; while the drawer is on the next turn it is not there; Undo twice fast takes the turn back
  once, with one toast.
- [ ] (arcterm) Chat takes a drop anywhere on the pane (`useDropArea` in `promptbox.ts`, branch `feat/chat-drop-area`;
  the scenario fires script-built drags). Drag a file from Explorer over the conversation, well above the box: the box
  shows Drop files to attach as soon as the drag enters the pane, drop it there and its chip lands in the box; drag out of
  the pane and the box returns, with no zone left behind. Drag a path from the rail's file tree over the conversation too.
- [ ] (arcterm) `@` + a lead's tab id finds its run (`refmention.ts` treeRefs/refMatches, branch `fix/ref-lead-tabid`).
  Right-click an orchestrator lead row → Copy id, then in another agent's Chat type `@` and paste: the picker lists that
  run (◆, its title), and Enter writes `run:<run id>` as a run badge.
- [ ] (arcterm) The composer's ⚖ switch with a real pair (`feat/judge-round-fold`; the scenarios run on fixtures,
  which press nothing that reaches a pair). Pair an agent; while it relays the ⚖ is bright: press it and the pair shows
  "Paused: you paused the judge" and the ⚖ turns grey. Send a message: the round ends as it reaches the agent (the
  bar turns grey above the new turn before the agent replies). Pair again, let it stop, press the grey ⚖ (it turns
  bright) and send: the reply is relayed to the judge.
- [ ] (arcterm) The folded judge round's card with a real round (`feat/judge-round-fold`): fold a round with Decided
  items; the card names the judge, the folded turns and the counts, lists open items before agreed ones, and "Show N
  turns" opens the round again with the card cross-fading back to the line.
- [ ] (arcterm) A worker idle while its judge reads, or the judge, is never slept by the sleep loop while the pair
  relays (`fix(sleep)` on `feat/judge-fold`): pair an agent, let the judge work past "Sleep idle agents after", and
  the worker stays awake.
- [ ] (arcterm) **A web search row in Chat names its query and opens to its results** (`transcriptprojection.ts`
  `targetFor`, `webresult.ts`, `ToolDetailBody` "web"). The rows, the opened search and fetch and a failed fetch are
  checked by the `chat-web-results` scenario on a fixture transcript; not tried: a click on a link opens it in the
  browser and leaves the row open; "Open full view" shows the links and the answer in the modal; a real search with
  ~10 links and a long answer scrolls inside the panel (320px cap) and opens on the spring like a Read row.

- [ ] (arcterm) **A judge follows the worker down to Opus 4.8, and a flagged agent wakes on 4.8.** Unit tests only
  (`pairlaunch.ts` judgeModel/latestModelOf, `wshserver_agentsleep.go` safeguardFallbackModel). On a worker that
  Claude's safeguards moved to Opus 4.8 (its transcript has a `model_refusal_fallback` record), ⚖ → New judge: the
  judge's process runs `--model claude-opus-4-8` (its block's cmd:args) and its first reply is on Opus 4.8, with no
  "Session paused". A worker on Opus 5.5 still gets a judge on `--model opus`. An agent that fell back, put to Sleep
  then woken, answers on Opus 4.8.
- [ ] (arcterm) **The foot-of-screen card writes its read to waveapp.log.** Unit tests only (`screendialog.ts`
  footLogLine). Next time Chat shows "Waiting on you in the terminal" while the Terminal shows the safeguards'
  "Session paused" menu, find the `[screen-card] foot` line in waveapp.log: `paused=` and `option=` say whether the
  rows Chat read held the menu at all, `terms=` how many terminals the block had mounted and each one's size and
  scroll. Note what it says on the 11-20 line in part 9, then fix the card from it.
- [ ] (arcterm) **Idle agents still sleep after the sleep loop's agent walk** (`wshserver_agentsleeploop.go`
  `agentTreeOf`, 375d71bc0). Unit tests, and the walk read a live Claude tree right; not watched in the loop. The
  agent is now found past every wrapper (memusage.AgentPid), and the shell above it no longer counts as a command. On a
  build with this wavesrv: an idle Claude agent with sleep on still sleeps after the delay, and one whose `npm test`
  (or another long command) is running stays awake until it ends.

## 2026-11-29

- [ ] (arcterm) **A new agent from a real phone.** Over the tunnel on a phone: Agents > + New, pick a project, type a
  goal, pick a model, Start agent. The chat opens within a minute on the phone, the agent works in that project's
  folder, and at the desk its tab shows **On phone · Take back**. With the PC's window closed, Start agent says why
  and keeps the goal (27c211408, d14a86767, fa831331f).
- [ ] (arcterm) **The New agent sheet's slide on iOS Safari.** Open the sheet and Close it, then Close it again
  half-way through the slide: it rises and drops smoothly, the list behind does not scroll or jump, the keyboard
  opening on the Goal box leaves Start agent reachable, and with Reduce Motion on it appears and goes at once
  (fa831331f).
- [ ] (arcterm) **An older page landing during a momentum scroll on iOS.** In a chat with a long history, flick up
  hard toward the top: the older page loads before you reach the top, and the message under your thumb keeps its place
  when it lands, with no jump and no stopped scroll. While the agent streams, a finger down mid-list is never moved
  (1e73701eb).
- [ ] (arcterm) **A real Token burn card in the phone chat.** Hand an agent to the phone and have it spawn three or
  more subagents: its chat shows the Token burn card with Allow, Allow this turn, Allow this session and Don't spawn.
  Tap Allow: the card reads Sent, the spawn runs at the desk, and leaving the chat does not hand the agent back
  (1e73701eb, d14a86767).
- [ ] (arcterm) **Agent tree after its imports were reordered (fa0612709).** Format-only, typecheck clean; open the
  Agent surface and check the tree draws as before (agents, runs, boards, services rows), since an import reorder can
  change module side-effect order. Not opened live.
- [ ] (arcterm) **A held job queue.** After a build, run `wsh jobs hold` in an agent's terminal: the Jobs chip should
  read "held" with a hand icon even with nothing queued. Start a heavy command (`task check:ts`) in an agent: it waits,
  its row saying "the queue is held: Release in the Jobs popover", and the chip "held · 1 queued" without turning to
  the warning colour. Open the popover: a "Held" strip with Release in place of Pause 1h / 4h; Run now on the row
  starts it. Release: the strip goes back to Pause (it swaps at once, like Pause/Resume) and queued jobs start. Restart
  arcterm while held: still held. Not watched live; the chip and strip swaps are untraced.
- [ ] (arcterm) **Clean Slate stop.** After a build, with one quick run working, one Claude agent working, one asking
  a two-question ask and one idle: run `wsh cleanslate stop` from a fifth agent's terminal. The run reads Paused ·
  until you resume; the working agent's turn ends with an interrupt before it sleeps; the asking agent sleeps with its
  card kept (answer it, Wake: the answer arrives); the idle one sleeps; the fifth stays awake and is listed under Left
  running. The Jobs chip reads "held". Leave a file uncommitted in one agent's tree: the report lists that checkout
  with its branch and file count. `wsh cleanslate show` prints the same report after a restart. Not run live; tests
  script every side effect.
- [ ] (arcterm) **Clean Slate from the key.** After a build, with an agent working and one asking: press
  Ctrl+Shift+Backspace (Cmd on a Mac), also from inside a terminal. The confirm counts them ("Stop 2 agents? 1 is
  asking you a question…"); Enter stops, the "Stopping every agent…" toast leaves when it is done, and the report opens
  listing both (the working one "turn cancelled", the asking one "question kept"). The Needs you row (also in the Brief,
  the Sidecar and Ctrl+J's popup) reads Clean Slate with Resume; Resume brings both back and the row leaves. The
  clean-slate scenario ran this on an empty store only (no agents to stop).
- [ ] (arcterm) **Clean Slate resume.** Right after the stop above, answer the asleep asking agent's card, Wake one
  other agent by hand, then run `wsh cleanslate resume`: the run comes back first, then each slept agent in the order
  it slept (the asking one gets the answer you gave), the one you woke is listed under Skipped, the Jobs chip leaves
  "held", and `wsh cleanslate show` says no Clean Slate is in force. Not run live; tests script every side effect.
- [ ] (arcterm) **Close several runs at once.** Start two quick runs from one agent (`wsh runs start`) and let them
  finish. In the Agent tree, Ctrl+click both runs' agent rows and a plain agent, right-click: "Close 2 runs and 1 agent"
  closes at once, the rows leave the tree with their usual exit (no snap, no gap left behind), a "Closed 2 runs and 1
  agent" toast shows and the picks clear. With one of them working, a confirm names it first. Then on an agent with
  two or more started runs, some finished with sessions open: its header's run chip menu ends with "Close the N
  finished runs", which closes them, the chip's count drops without a jump, and the entry is gone the next time the
  menu opens.
- [ ] (arcterm) **Old run rows leave the bottom of a long Chat.** In the "Chunk tự động và agent" agent (13 quick runs
  started early in a 15 MB transcript), the 12 ✓ "Run · Fix initiative chunk…" rows no longer sit above the input under
  every reply; Show earlier until the top, and they draw there (or at their `wsh runs start` calls once those load).
  A run still going stays at the end.
- [ ] (arcterm) **A held-back task says why.** With a run going while memory is short (or the worker slots full of
  another run's workers), its run sheet's next step reads "held back: the machine's memory is short — <task>" (or
  "all N worker slots are in use"), not "dispatching", and `wsh jarvis dag status` shows `held: …` on that task's row;
  both go once the task starts.
- [ ] (arcterm) **Launch flags rows keep their whole description.** Setup > Agents > Launch flags at a narrow
  window: a flag's description (Bypass all permissions …) runs to the row's end and only shortens while the row is
  hovered and its key pill shows; hovering the runtime tab strip shows its key pill before "per runtime".
- [ ] (arcterm) **A comparison's file count waits for its read.** On Diff > Log, compare two branches far apart (a
  slow read), and with the aggregate row selected watch the line over the files: a spinner and "Reading this
  comparison's files…", no "0 files +0 −0", then the count and totals once it lands.
- [ ] (arcterm) **A checkout of many untracked files lists at once.** In a scratch repo add 20,001 small untracked
  files, start an agent there and focus it: the rail's Overview and Changes fill within seconds, not minutes; on the
  Changes list and the Diff surface the first 2,000 untracked files show +N and the rest read "uncounted" (hover says
  why), never +0 (c1a604ee4).
- [ ] (arcterm) **A finished quick run's agent sleeps.** Start a small quick run, let it land, and leave its tab
  closed to view: after `agents:sleepaftermin` idle its row reads asleep and its claude process is gone from Task
  Manager; Send to it wakes it in its own session (fbf6830e3).
- [ ] (arcterm) **Codex with no model line shows in the route picker.** With codex installed and no `model =` line in
  `~/.codex/config.toml`, open + Run's Workers picker: a Codex section with one "default · CLI default" row; pick it,
  the face reads "default", and a run started with it spawns codex with no `-m` (60448e48d).
- [ ] (arcterm) **Restart from the tray's offline page saves the window.** Move and resize the main window, stop
  wavesrv by its PID so the tray popover shows offline, press Restart: arcterm comes back at the same place and size,
  and waveapp.log shows the Exit handler ran, with no orphaned wavesrv in Task Manager (c2db8ac14).
- [ ] (arcterm) **Library's Judge again opens under the pair's worker.** Stop a pair at no new points, focus another
  agent, open the pair on Library: the foot reads "Stopped. You write to it on the Agent surface."; press Judge again:
  the Agent surface opens the conversation under the pair's working agent (its header, Decided on the rail), with
  `@judge ` in the composer (a396dabbf).
- [ ] (arcterm) **Diff measures its width after its empty state.** In a fresh profile with no agent or project, open
  Diff (the "No changes to show" screen), narrow the window under 1000 px, then start an agent: Diff's panel folds on
  its own without leaving Diff (171609c4f).
- [ ] (arcterm) **Fork from here's two-line tooltip.** Hover the fork icon under a Chat message: after the usual delay
  a tooltip reads "Fork from here" in bold over "Starts a new session from this point. This one stays as it is.", it
  fades the way other tooltips do, a click forks and hides it, and the row's icons do not shift (b0aff20f3).
- [ ] (arcterm) **Stopping `task dev:browser` by its PID stops everything.** Start `task dev:browser`, then stop the
  `task` process by its PID (Task Manager, or `Stop-Process -Id`): within about 2 s browser-app.mjs prints "its parent
  (pid N) is gone" and its wavesrv, vite and Chrome are gone too; Ctrl+C still stops it as before (255f2e570).
- [ ] (arcterm) **A sleeping pi agent's card answers its kept question.** Put a pi (or agy) agent to sleep while it asks
  one question, open its card's composer on the Agent surface: the box reads the answer placeholder; type an answer and
  send: the agent stays asleep, the ask leaves Needs you, and on Wake it gets the answer. With no kept question the box
  still wakes it (aeae8feb8).
- [ ] (arcterm) **An unreadable ignored folder says why.** In a repo with an ignored folder you deny yourself read
  access to (`icacls build /deny %USERNAME%:R`), open it in the rail's Files tree: a "Could not open build" notice with
  the error, the folder open and empty; a tree reload after that shows no second notice (45ed99b5f).
- [ ] (arcterm) **Line review keeps a commit's subject.** On Diff's Log, open a commit, Review, comment on a line;
  then filter the Log so that commit is hidden and press Copy in the tray: the message reads "Review comments on
  commit abc1234 (<its subject>)", not the bare hash (2a04adb90).
- [ ] (arcterm) **Limit strip: the switch for a Default agent after `/login` moved.** With a token account added, run a
  claude agent on Default, then `/login` to another email and let its account near its weekly limit: Chat's strip
  offers "Switch to <the token account>", never your old login or Default (e38a3be2a).
- [ ] (arcterm) **Limit strip names a pinned project's account before the first report.** In a project tied to a token
  account other than the active one, start a claude agent while that account's saved weekly reading is past 80%, and
  look before its first reply: the strip reads " · <the project's account>", not the active one, and offers no
  Switch (08b9ab085).
- [ ] (arcterm) **Diff's Log keeps its Uncommitted row through a range change.** On Diff with an agent that has
  uncommitted edits, switch the range (session start ↔ working tree): the Uncommitted row stays at the top through
  the reload (its old count until the new list lands), and a click on a commit row during the reload opens it
  (67b7bd4ea).
- [ ] (arcterm) **Escape closes the line review agent menu.** On Diff with line comments and two agents live in the
  project, open the Send button's agent menu and press Escape: the menu closes with its fold-out motion, focus is on
  the Send button, and the surface stays on Diff; a second Escape goes home (6087b421f).
- [ ] (arcterm) **Free up never offers a wrapped agent itself.** On Windows, start npm-installed codex in an agent tab
  (`codex.cmd`, so cmd.exe → node codex.js → codex.exe) and have it run a long command; in the tray popover its
  Heaviest is that command, never codex.exe or node, and Stop ends only the command. Same on a Mac with codex from
  `npm i -g` (22a84b3c2).
- [ ] (arcterm) **The first subagent after a quiet stretch is priced from measured costs.** After an hour or more of
  agents working with no subagent spawned, have an agent start one Agent call: the Token burn note or card says "going
  by the cost of N finished … subagents", not "about 1.5M tokens (rough)", and its line in
  `~/.arc/tokengate/estimates.jsonl` names the session and has no `fallback`. Right after a wavesrv restart it may
  still fall back, with `"fallback":"wavesrv's first read of the transcripts was still under way"`. Only unit tests
  cover it. e41d78c6f.
- [ ] (arcterm) **A to-both message reaches the judge after a tool-only worker turn.** In a live pair, send a message
  to both that the worker answers only with tool calls (no text): the judge gets the message and replies to it, instead
  of the judge side sitting idle until the worker writes something. Only `TestPersonToBothGoesToTheJudgeAfterAWorker…`
  covers it. 6c68a85ab.
- [ ] (arcterm) **Queued runs show up after a reinstall with no reload.** With a run queued, install a build (or
  restart wavesrv so the cockpit boots before the backend answers): the Agent tree and the Brief list the queued run
  within ~30 s, and again after the socket drops and comes back. Only `bootread.test.ts` covers it. 7cf3b8e1b.
- [ ] (arcterm) **Board forward and council seat take a Claude agent's last reply.** Forward a board question to a
  live Claude agent whose answer needs a tool call before its last line (and seat one in a council): the forwarded
  reply and the seat's answer end with the agent's final line, not the line it wrote before its last tool call. Only
  unit tests stand in for the race. 532936990.
