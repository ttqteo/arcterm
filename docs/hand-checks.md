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

Older parts: [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) · [part 9](hand-checks-9.md) ·
[part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) · [part 5](hand-checks-5.md) ·
[part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) · [part 2](hand-checks-2.md) (oldest).

## 2026-12-01

- [ ] (arcterm) **Judge rounds in a worker's Chat: blue tint, woken-judge blocks, ⤒ jump, nested Judge & you list**
  (`pairmark.ts`, `chatpairrelay.tsx`, `chatpairmark.tsx` `pairTintClass`, `pinnedpromptbar.tsx`; fdfc78ca6, 5a8adbc58).
  Unit tests and the typecheck only. In a paired agent's Chat: the round's session (its reply down to the bottom
  while relaying, the agent's answer it is still writing included; to its last turn once paused or ended) is one light blue band, unbroken over
  the gaps, the ⚖ line and withheld cards, its left edge on the bar; your bubbles keep their grey on it; a turn after
  the judge was paused stays plain; the ⚖ beside Send is blue while relaying. End the round, then Wake the same judge
  from a later reply: the bar and tint run on unbroken from the first round, through the turns between. Open a new
  judge instead: its block starts apart. Scroll so a message in the block pins: ⤒ beside ↑ scrolls to the block's first
  reply. Open the counter's list: judge rows sit one level in under your message, only the reading group open; the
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
- [ ] (arcterm) **A sleeper joins "N asleep" only 15 minutes after it fell asleep** (`agentsidebarmodel.ts`
  sleeperIds, `ASLEEP_GATHER_MS`). Unit tests only. Put an agent to sleep: its row stays in its folder, above the
  "N asleep" row. Within a minute after it has slept 15 minutes it folds into the group, with the same motion as when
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

## 2026-11-28

- [ ] (arcterm) **Judge name after its pair ended, and unread counts across a restart.** Open the worker of an ended
  pair whose judge tab is still in the cockpit (thesis, "Phương pháp hiện tại trên board"): its judge replies read
  "Judge: …" with ↗, not "thesis". Leave an agent with an unread count, restart arcterm (and once, let the Mac sleep):
  the count is still on its row and on Agent. (dev:browser: chat-pair-worker 1b passes with the pair ended, and a
  count survived a page reload with its agent on the roster. A real restart and a Mac sleep not seen.) 061619f4a.
- [ ] (arcterm) **Chat selection: right-click keeps it, and `q` quotes it (Mac).** In the WKWebView build, select a
  passage of a reply in Chat: the ↩ button shows a `q` hint. Right-click the passage: the highlight stays while the
  menu is open, and the arrows still move through the menu. Escape: the passage is still selected; press `q`: it goes
  into the chat box as a quote. (The real ContextMenu, bundled into a live WKWebView window, keeps the selection
  and the focus; before the fix it lost the selection. chat-quote passes on dev:browser, Chromium, step 3b for q.
  Not seen in the Mac app itself.) cab60dce6.

- [ ] (arcterm) **Prototype: `m` flips Try | Mark.** Open an interactive board (one with `is_interactive`, e.g. a
  prototype an agent drew) in the Canvas pane, focus it and press `m`: the switch moves from Try to Mark and back, and
  in Mark a drag draws a box instead of clicking the board. The Final skipped this step (CDP key events do not reach
  the page) and read the binding instead. 27ff850c3.

- [ ] (arcterm) **Prototype chips and the Try | Mark switch: their motion.** On a board with a variant slot opened
  large (Canvas pane, the brainstorm rail's opened board, the gallery viewer): hover a chip → the slot gets its dashed
  outline without a jump; press B → only the slot region changes, the screen you clicked to stays. Flip Try | Mark
  and draw a mark, go to another screen and back → the mark tray stays, the marks show only on their own screen. No
  run agent watched these frames (`arc:ux-check`'s live pass was not done). 27ff850c3.

- [ ] (arcterm) **Prototype on a Mac.** In the WKWebView build, open a board with a variant slot: the A/B/C chip swaps
  the variant (the swap rules use `:has`, checked only in Chromium), and a mark drawn in Mark mode gets its picture on
  Send. 27ff850c3.

## 2026-11-28

- [ ] (arcterm) **Board drawer: moving drawings and wrapped captions, with a real drawer turn.** (A fed `move` answer
  and a fed caption row pass on the dev app, scenario boards-split step 18j.) On a board with four drawings, ask the
  agent to `wsh board draw` "put these four in a column": all four move in one turn, no new frame appears. Then ask for a
  drawing with long captions under a row of boxes: the captions wrap and none runs into the next, from the first paint
  (one dev run's screenshot showed the caption on one line while the scene already held it wrapped). (600c3db0b)
- [ ] (arcterm) **Chat box: the command badge's keys.** (`/b` listing `/btw` and `/context ` becoming a badge pass on
  the dev app, scenario chat-pair-worker step 6.) With a `context` badge in the box: Backspace beside it selects it,
  again deletes it; ← walks into it as text; Send, and the agent gets `/context …` as written. (35324c3d3)

## 2026-11-27

- [ ] (arcterm) **Pair: the not-sent judge card and the ⚖ count while scrolling.** (The card under its reply, the
  live judge name and the judge card's Mark unread pass on the dev app, scenario chat-pair-worker steps 1, 2 and 4.) In
  the real app: scrolling the worker's Chat past unread judge cards drops the ⚖ count on the tree row and the header's
  Pair button, the worker's own turns never count, and after Mark unread on a judge card scrolling past it again does
  not take the count down until the pair is opened. (b9659f45b, 7f49d13d2)
- [ ] (arcterm) **Storage: the Build output row's spinner.** Settings → Storage, Build output: open a project whose
  size is over a day old (or `not sized`). Its row shows a small spinner left of the size while its folders are walked
  and the spinner goes when the walk lands, with nothing else on the row shifting: the size cell, the Remove button and
  the label stay where they were. Only the project being walked spins, not the ones queued behind it (press Size all
  and watch the spinner hop down the list). With reduced motion the spinner shows without turning. No scenario watches
  it (`settings-storage` steps 7c-7f read the end states from the DOM only).
- [ ] (arcterm) **Storage: `not sized` becoming a number.** On a project row that reads `not sized`, open it: when its
  walk lands the cell swaps to the size in place (same width, no jump), and a size over a day old adds `sized N days
  ago` after `used …` in the detail line. Open its folders: each shows its own size, or `not sized` for one never
  measured.
- [ ] (arcterm) **Storage: Size all and Stop sizing.** Press Size all on Build output: the button turns to `Stop sizing
  (1 of N)` and counts up as each project lands, the card's size and the head's total growing with it. Press Stop
  sizing: the project in hand finishes, the button goes back to `Size all` and the rest stay as they were. Leave
  Settings and come back mid-run: the button and the spinner are still there.
- [ ] (arcterm) **A sleeping agent's question and permission in Chat** (`sleepheldview.tsx`, `permissioncard.tsx`,
  `permissionrow.tsx`, the sleep-keeps-ask run). The run's Final passed `sleep-keeps-ask` on a fixture tab (end state
  only); no real agent was slept while asking, and no motion was watched. With the build
  installed, let a Claude agent ask you something (AskUserQuestion, arc mod on) and Sleep it from its row menu: Chat
  should keep the question beside "Asleep since …" and Wake. Pick an option: the question card goes and your answer
  grows in under the conversation with "Goes in when <name> wakes" (a spring open, no jump; at once under reduced
  motion), and the agent stays asleep. Press Wake: that block should fold away on the same spring and the agent
  carries on with your answer. Then let an agent wait on a permission prompt (a Bash command) and Sleep it: its Chat
  card and its sidebar row should show the command and Wake alone (no Allow, Deny or Answer in Terminal), the dot not
  pulsing; Wake pressed twice quickly should wake it once.
- [ ] (arcterm) **Pair: judge replies read in the working agent's Chat lower the ⚖ count.** In a paired agent with
  several judge replies unread, scroll its Chat down past them without opening the pair: the number on the ⚖ line (tree
  row and header button) drops as each judge card's head comes on screen, and the working agent's own turns never count.
  The judge cards and the "paired this agent with" line name the judge "Judge: …", not the project, old replies too.
  (b9659f45b, 861017c4a)
- [ ] (arcterm) **Priority badges and recent-project buttons on Jarvis initiatives.** In the dev app open Jarvis with
  an initiative whose open chunks have levels set (`wsh effort chunk priority …`): its card shows pills like
  "1 critical" (red) "4 high" right of the `n/m %` count, and its row in All initiatives shows them after the title; at
  a narrow window the row keeps a few words of the title and the pills clip, never the reverse. With more than seven
  projects, three project buttons sit left of the `project ▾` menu (the last launched-into, sorted by name); a press
  filters to it and shows it pressed, a second press goes back to all. Not seen in the running app: no dev app was up.

- [ ] (arcterm) **`wsh jobslot forget` drops a bad peak.** After a build with it installed, in the arcterm checkout run
  `wsh jobslot forget scripts/verify.mjs`: it should print `dropped 10.6 GB` (the 21:42 run of 2026-11-27), the four
  kept peaks, and `admitted on 4.8 GB`; the next queued verify.mjs row in the Jobs popover reads about 4.8 GB, and
  `jobpeaks.json` (data dir) no longer holds the 10.6 GB peak. `wshcmd-jobslotforget.go`, `jobpeaks.Forget`.
- [ ] (arcterm) **A paused run keeps its worker's open question.** After a build, start a run whose worker asks you
  something (AskUserQuestion, arc mod on), pause the run while the question is open: it should stay in Needs you and on
  the run. Answer it while paused, resume: the reopened worker should start with "the person answered your question:
  …" and carry on. Commit e2c1334ef.
- [ ] (arcterm) **Save for later: the What's new picture.** Take it with `node scripts/whatsnew-shot.mjs save-later
  --selector [data-jarvis-brief-region="later-chunks"]` (the Brief with a few later items on screen), then swap the
  CHANGELOG line's `<!-- shot: none -->` for the comment it prints, in one commit (spec "Builder's calls" 17). Until
  then `whatsnew.test.ts` is happy with `none`.
- [ ] (arcterm) **Later section: Ask agent on an agent that has exited.** On Jarvis, Ask agent on an item whose agent
  has exited, and whose conversation is in History, resumes the conversation in a new tab (asleep for a harness that can
  sleep) and its chat box holds the quote once it mounts. The button dims while the resume is in flight. It launches a
  real session, so no scenario covers it (`later-section` step 5 only checks an ended agent with nowhere to go;
  `askagentlater.test.ts` and `chatinsert.test.ts` cover the logic). On a live item (`later-section` step 4 checks the end state) watch the Agent
  surface come forward with the quote in the box and the caret under it.
- [ ] (arcterm) **Later section: the tick and Undo.** Tick a Later row on Jarvis: its check mark shows on hover, the row
  leaves on the spring, the group folds with its last row, and the Undo toast brings the row back where it was. Tick
  the last item of all: the section folds away and the Initiatives section under it does not jump 20px at the end (the
  fold's `marginTop` runs -20 → 0 against the column's `gap-5`). Save the first item again (Chat → Save for later): the
  section opens. (`laterchunksregion.tsx`; `later-section` step 3 checks the end state.)
- [ ] (arcterm) **The Later group on an initiative's page.** Open an initiative holding later items: the Later group
  opens when the first item is saved with the sheet open and folds when the last is moved back. "Not later" on a row: it
  folds out of the group while it opens in the plan, no height stays stuck, and Undo puts it back; pressed twice fast,
  or Undo mid-fold, it ends in one place. The "Not later" menu on a row low in the group does not clip at the sheet's
  bottom. `j`/`k` step into the group and scroll the row into view. With reduced motion on, the group and rows show and
  fold at once. (`inlinetrackerview.tsx` Later group; `later-sheet` checks the end state.)
- [ ] (arcterm) **Save for later: the picker opens at the pointer.** In the Chat of an agent linked to no initiative,
  select text, right-click → Save for later: the picker opens at the right-click point with Recent first (it flips up
  near the bottom of the window and shifts in from the right edge), "Recent" goes the moment you type a letter and the
  rows below jump up, and a pick, Escape or a press outside closes it. A quick double-click, or a double Enter, on a
  row saves one chunk, not two. (`initiativepicker.tsx` `point`, `chatquotemenu.tsx`; `save-later` steps 3 and 5 assert
  the placement.)
- [ ] (arcterm) **Save for later: the toast and its Move to….** After a save, the toast comes and goes on its spring
  with two actions; at a 320px window with a 60-character initiative title, the Open / Move to… row sits under the
  message and does not overflow. Move to…: the toast closes and the picker opens above the button's place (bottom
  right), picking another initiative moves the chunk (its note, due and mark with it) and a second toast says so.
  (`notificationtoasts.tsx`; `save-later` checks the end state.)
- [ ] (arcterm) **The agent's later card: ×, Add and the target.** When an agent offers a list to leave for later: the ×
  on a row folds it away on the spring and the rows below slide up; Add shows the spinner, then the card folds into its
  "Saved for later · … — N items" row with Open ↗; the target button opens the picker under it, Recent first, and the
  chip becomes the picked initiative; a list longer than about eight rows scrolls inside the card with the ×'s focus
  ring unclipped at the row's edge. Not exercised even by the scenario: Dismiss, a failed Add ("Try again"), an exited
  agent's static card, and a new initiative as the target. (`chatinitiativecard.tsx`; `later-card` checks the end
  state.)
- [ ] (arcterm) **The Priority menu on a chunk low in a long plan** (`inlinetrackerview.tsx`, run af2b7967 t-4). The
  Priority section adds about 230px to the status menu, and Final measured its bottom at 960px in an 864px window. On a
  Jarvis initiative card with a long plan, open the status word of the last chunk: the whole menu, Priority to Rename,
  can be reached (it scrolls into view inside the plan, or opens upward) and nothing is cut off under the window edge.

- [ ] (arcterm) **A background command's RAM** (`pkg/resmon/shelltaskmem.go`, `agentram.ts bgTaskRamBytes`,
  `agenttree.tsx BgTaskRam`, `agentdetailsrail.tsx`). Go and vitest only, no dev app run. With the sidebar's RAM field
  on, have an agent run a build in the background (`task tauri:build FAST=1`): its task row reads `running · 8m · 1.2
  GB` within a few seconds of cargo starting, the agent row's RAM grows by about as much (it read 283 MB with 1.2 GB of
  rustc running before), and the rail's Background tasks card shows the same figure. A `sleep 600` task shows a few MB.
- [ ] (arcterm) **A Chat note keeps its project and conversation** (`palette-notesview.tsx`, notestore frontmatter).
  In a real Claude agent's Chat select a sentence, right-click → Add note, then open the toast's Open: the note's row
  shows its project as a small badge before the day, and above the note a badge and `Open conversation ↗`; the body's
  first line reads `From agent "<name>", <day>` (no `agent:` address). Open conversation closes the palette and lands
  on that agent's tab ("is already open" toast); close the tab, do it again: the conversation opens in a new tab. Edit
  the note (`Ctrl`+`Enter`), save: badge and link stay. The vault file starts with `project:` / `session:` frontmatter.
  A note made before this change shows no header. Not run live: `task verify:ui -- chat-quote` step 11 covers the end
  state, never run here.

- [ ] (arcterm) **Links between a board's drawings, and Back** (`boardlinks.ts`, `boardcanvas.tsx` follow/onLinkOpen,
  `BoardBack`, `pkg/boarddrawer` `link`/`@new`). Go and vitest only, no real drawer run, no scenario step. On
  `mit-thesis` harnesspov-method-retrace, have the agent `wsh board draw --ask "in 'Timeline liền mạch', link the box
  '21/10 Thiết kế…' to the drawing 'Thiết kế 21/10'"`: the box gets Excalidraw's link mark. In view mode press the box
  (not only the mark): the view eases to 'Thiết kế 21/10', a Back fades in left of History; press Back (or Backspace on
  the canvas) → back to the timeline, Back fades out. A drag that starts on the box pans and does not follow. In Edit, a
  press selects the box; its link mark still follows. Then `--ask "draw the detail of '22/10 M2' and link that box to
  it"`: one turn adds the drawing and the link.
- [ ] (arcterm) **Allow and Deny on an agent's sidebar row** (`permissionrow.tsx`, branch of the sidebar-permission-row
  run). Vitest and typecheck only; the end state is `task verify:ui -- sidebar-permission-row`, never run here (a run
  agent runs no CDP). With a real Claude agent outside a run, have it run a Bash command that asks permission: its row's
  second line reads `$ <command>` in amber and a third line opens under it on the reveal (height and fade, no jump),
  Allow and Deny on the left, `waiting 4s` on the right. Press Allow: both buttons dim at once, the command runs, the
  third line closes on the same reveal and the row does not get selected or dragged. Have two agents ask at once and
  answer one so the rows re-sort: a click on a button while its row slides does nothing. Then swap the changelog's
  `<!-- shot: none -->` for the picture the scenario leaves (`public/whatsnew/<next minor>-sidebar-permission-row.webp`).
- [ ] (arcterm) **History in a board's header** (`boardhistory.tsx`, `historyRows`). Vitest and typecheck; no scenario
  step. Open a board with several turns: a clock and the count sit left of the chat picker. Press it: the list scales
  in from its top right, newest first, the drawing in view marked; press a drawn row → the list closes and the view
  eases to that drawing; a failed row shows its reason and does nothing on a press; Esc or a press outside closes it.
  Same in Library → Boards, left of Open in split. A board with no turns has no clock.
- [ ] (arcterm) **An ask's Submit button shows ↵ once every question is answered** (`answerbar.tsx` submitButton,
  d58a5abbe). Lint only. Have an agent ask two questions, answer both: the Submit tab's button reads "✓ Submit ↵" and
  Enter sends; before the last answer the grey button has no ↵. Check the ↵ sits on the button's baseline and the
  button does not grow taller than the ← → buttons beside it.
- [ ] (arcterm) **Session ideas: a scan cut off by a restart reads as stopped.** Go tests only. On a dev app, press Scan
  now and stop the dev app (by PID) while it reads, then start it again: the region shows "The scan stopped at session
  N of M: arcterm closed before it finished." with Retry, not a scan that runs forever with Scan now hidden; Retry goes
  on from session N. (`pkg/sessionideas/scan.go` EndUnfinishedScan, `wshserver_sessionideasloop.go`)
- [ ] (arcterm) **A board's drawing chip shows no focus ring on Shift** (`boardstrip.tsx` DrawingsRow, 6f0b0e5c9). Lint
  only, no dev app. Click drawing chip 1, scroll the canvas to drawing 2, hold Shift and scroll: no blue "[ ]" on
  chip 1. Then Tab onto a chip: its ring shows whole, inside the chip, not clipped top and bottom.
- [ ] (arcterm) **→ / ← between a board's drawings** (`boardcanvas.tsx` onKeyDownCapture, `stepDrawing`). Vitest and
  typecheck; no scenario step. Open a board with several short drawings, click the canvas, press → several times: the
  view eases drawing to drawing and the row's marker slides along; at the last drawing → does nothing, ← goes back. On a
  dense "Earlier drawings", → still reads its parts. With a shape selected in Edit, → nudges the shape as before.
- [ ] (arcterm) **An agent waiting on a background command carries on after a restart** (`pkg/blockcontroller`
  agentrestore.go `stoppedBackground`, `restoreNudgeText`). Go tests only, no real restart. Have a Claude agent start
  something long in the background and end its turn waiting on it (`sleep 600` with run_in_background), then restart
  arcterm: the agent comes back with a first turn naming that command, starts it again or says what stopped, and does
  not sit idle. If it only said what stopped and started nothing, a second restart does not nudge it again.
- [ ] (arcterm) **An agent fixes or deletes a drawing in place** (`pkg/boarddrawer` answer.go `drawing` key, prompt).
  Go and vitest only, no real drawer run. On a board with two drawings, have an agent run
  `wsh board draw --board <name> --ask "in <title>, drop the long arrows"`: that drawing changes, no new frame appears.
  Then `--ask "delete the drawing <title>"`: the frame and its shapes go, the other drawing stays, Undo brings it back.
- [ ] (arcterm) **Copy image on a diagram shows a camera** (`mermaidviewer.tsx` CopyImageButton, 820090bc2). Lint
  only. Hover a mermaid diagram in Chat: the toolbar's Copy image is a camera; it turns to a check after a press. Same
  in the enlarged viewer.
- [ ] (arcterm) **A board without turns or ask box; the status line** (`boardstatus.tsx`, `boardsplit.tsx`,
  `libraryboards.tsx`). Typecheck and unit tests; scenarios boards-split 2, 5a–5c and boards-library 5, 6 rewritten,
  not run. Open a board beside an agent: no turns column, no ask box, no Hide turns in the header; the canvas runs to the
  cell's foot. Have the agent `wsh board draw`: a line slides up under the canvas, "Answering · Ns" with the brief, and
  slides away when the drawing lands (the canvas grows back without a jump). A failed turn leaves "Couldn't draw", its
  reason and Retry until a later drawing lands. Library → Boards: the same line, and the running/ended footer under it.
- [ ] (arcterm) **The drawer's second go, its fresh session, and boxes that hold their label** (`pkg/boarddrawer`,
  `boardfit.ts`). Go and vitest only, no real drawer run. On a long board (`contexttokens` ≥ 100k in its
  `.talk.json`), one more `wsh board draw`: waveapp.log says "starting a new one" and the drawing still lands. Open
  `mit-thesis/4e0f9655`: the "Validation: ratchet…" and "23/10 M4…" boxes now hold their three lines.
- [ ] (arcterm) **Delete the part being read** (`boardsplit.tsx`, `boardheader.tsx`, `boardparts.ts` ids). Unit tests and
  typecheck; scenario boards-split 8c written, not run. On a dense board press ‹ 8 parts ›, then turn Edit on (the trash fades in beside the stepper, Whole drawing and the arrows hold still) and press it: the part's shapes go, the view eases back to the whole
  drawing and the count drops by one; the toast's Undo brings them back. An arrow tied to a deleted part's box goes
  with it.
- [ ] (arcterm) **Board strip: Copy view, Export, Delete; Tidy gone** (`boardstrip.tsx`, `boardcanvas.tsx`,
  `boardshot.ts`). Unit tests and typecheck; scenario boards-split 18h written, not run (no dev app was up). Open a
  board with several drawings: the strip shows a camera and a download before Edit, no trash and no Tidy. Zoom
  into a part and press the camera: paste in Paint or Slack shows exactly what the canvas showed, dark ground and light
  ink on the dark board, white on the light one. Download → PNG and → SVG: the Save dialog proposes the drawing's
  title, the files open cut to the drawing's frame in the board's theme; the menu fades and scales in from its top
  right. Turn Edit on: a trash fades in left of the camera, which holds still. Trash: the drawing's chip leaves the row, the view eases to the drawing before, a toast says Drawing deleted;
  its Undo brings the chip and the drawing back and the view eases to it. Reopen the board: the delete (or the undo)
  held.
- [ ] (arcterm) **Board header stepper holds still** (`boardheader.tsx`). Typecheck only. On a dense drawing, step
  with ‹ › through parts whose names differ in length: the arrows stay under the pointer; start reading from
  "‹ 8 parts ›" and leave with Whole drawing: the arrows do not move either.
- [ ] (arcterm) **No wait card while the safeguards' retry goes on** (`tuiscreen.ts` tuiSafeguardsGoesOn,
  `screendialog.ts` screenCardOf; wavesrv `logWaitStatus`). Unit tests only: no dev app was up, and the safeguards
  cannot be called up on purpose. The next time Claude Code (2.1.332 or later) prints "Opus 5.5's safeguards stopped
  the response above · continuing once with that noted" in an agent's terminal, its Chat shows no "Waiting on you in
  the terminal" card while it retries and while Opus 4.8 answers. Then search `waveapp.log` for `now asking` /
  `now waiting` lines around that time: each names the hook and notification type that put the agent there (the
  judge read asking through the retry on 2026-11-27); bring that line back so the state itself gets fixed.
- [ ] (arcterm) **Labels and counts left the code font** (branch `fix/mono-font-audit`). Typecheck and lint only, no
  dev app was up. Check these are sans now: a context menu's grey description (the agent header's `…` menu), the image
  zoom percentage, the Code surface's peek card (`File` eyebrow, path, commit message, diff stat), the Changes rail's
  totals bar, folder and file rows, a Chat chunk chip ("Chunk 3"), the doc-review card's path, and the Workflow lens's
  meta lines and tags. Hashes, run ids, `$ commands` and keycaps are still mono. Nothing shifts width when a count
  updates (`tabular-nums`).
- [ ] (arcterm) **Work on this under a long chunk title** (`railinitiativepane.tsx` rowView `under`). Lint only, no dev
  app was up. On an agent with an initiative, open the rail's Initiative tab and move the cursor (arrows) onto a
  chunk with a long title: the title wraps across the full row width and Work on this `w` sits on the next line,
  lined up with the title's start; other rows still show their tag on the right and Work on this on hover.
- [ ] (arcterm) **Rerun a done run's final-held land** (`land.go awaitsFinalRerun`, `mutation.go endedRunSettles`, 09044e387).
  Unit tests only. Make an orchestrator run's Final fail on something outside the code (stop a service its Check
  needs) and let it complete held: `wsh runs show <id>` reads `land held: the final stage failed` and the dag stays
  `blocked`, not `closed`, and its lead tab closes. Fix the service and run `wsh runs rerun-final <id>`: it is accepted,
  the stage passes, and within a watchdog tick the run lands on its own.
- [ ] (arcterm) **Context ring drops after /compact** (`chatfooter.tsx`, `agentrailmodel.ts contextPctNow`). Unit test
  and typecheck only. In an agent's Chat with a large context, type `/compact`: once the Compacted divider shows
  "N → M tokens", the ring under the input reads M's percent (hover: M tokens), not the old one; after the next reply
  it follows the statusLine again.
- [ ] (arcterm) **A question shows as its own card in Chat** (`chataskcard.tsx`). Typecheck and unit tests only, no
  live pass. Have an agent ask an AskUserQuestion between two tool calls: while it waits, the conversation shows no
  "asked a question" in a fold, only the dock's choices; answer with an option: a card lands in the conversation
  (springing open, no snap) with "Asked · <header>", the question in full, the picked option and its description in a
  raised row, "Not picked: …" under it. Answer another with Other and typed words: the row shows them with "Your words".
  An ask of several questions: "Asked · 2 questions", each with its header. Press Esc on one: "No answer" and
  "Offered: …". A very long question or typed answer wraps, nothing overflows at a narrow Chat. Also
  `task verify:ui -- chat-council` (step 10).
- [ ] (arcterm) **A fork reports in at once, named "Fork: …"** (`wshcmd-agenthook.go`, `chatfork.ts`). Unit tests
  only. On a build with this `wsh`, Fork a Claude agent from Chat (or a session from the palette) and send nothing:
  the new row reads "Fork: <title>", loses "resuming…" within a few seconds of the TUI loading, and shows in
  `wsh agents list`. Fork that fork: its name is still one "Fork: ".
- [ ] (arcterm) **A launch's first frame is split into commit, raf and frame, with the long tasks and long frames
  before it** (`frontend/tauri/main.tsx`, `launchmarks.ts`). The split and the long-task line ran live on Windows
  (1.13.0, 20:17, 2026-11-30: raf=2546 frame=3320, 2 long tasks). The long-frame line ran live at 22:09 and 23:05 and
  missed the first frame both times (its entry came after the frame mark), so it now waits up to 2 s for an entry that
  runs through raf; that wait ran live at 00:08, 2026-12-01 (raf→frame 724 ms: seven ~100 ms frames with script=0).
  Each frame now also shows `tasks=` (before the rendering) and `callbacks=` (rAF, ResizeObserver), and a
  `launch traffic:` line follows it: per phase (boot, render-commit, commit-raf, raf-frame) the websocket messages, their
  MB and handler ms, the service answers and the costliest labels. Both are unit tests only. Open a Windows build with
  it: `launch long frames: N, M ms before frame: <start>+<ms> (script=… tasks=… callbacks=… style+layout=…; top …)`
  comes a moment after `launch long tasks:`, one frame starts before raf and ends after it, and `launch traffic:` comes
  right after with four phases; a line ending "; none ran through raf" means the entry did not come in 2 s. On a Mac:
  the `launch:` line has `render`, `commit`, `raf`, `frame` in that order, neither the long-task nor the long-frame
  line appears, and `launch traffic:` does.
- [ ] (arcterm) **wavesrv starts beside the window, and logs its own start step by step** (`src-tauri/src/main.rs`
  `start_backend`, `cmd/server/startupsteps.go`). Windows ran live (1.13.0, 20:17, 2026-11-30): `wavesrv.spawn=205`
  before `window=787` (was 614), and `[wavesrv] startup: 807 ms from main to listening; …` just before `wavesrv ready`.
  Still to check: on a Mac the window still shows at once with a slow login shell (the PATH probe now waits on the
  backend's thread). A dev run whose `dist/bin` has no wavesrv: the page shows `BOOT ERROR: backend unavailable: failed
  to spawn wavesrv` instead of the app failing to open.
- [ ] (arcterm) **wavesrv settles the last session's runs after it is listening, not before** (`cmd/server/main-server.go`
  `recoverRunsAtBoot`). Go unit tests and vet only, no live run. Open a build with this change: the `startup:` line no
  longer names cleanupdebt, interruptedruns, resumeleads, runpause or brainstorm, is well under the 807 ms of
  2026-11-30, and a `run recovery: N ms, beside the startup; …` line follows it; in the `launch:` line `wavesrv.ready`
  comes before `script`. Quit arcterm while a quick run is executing and open it again: within a second or two the run
  reads interrupted and resumes as before, a paused run resumes, and a queued run still starts from the queue.
- [ ] (arcterm) **A working agent's edits are rebuilt only when its edit calls or HEAD change**
  (`wshserver_agentedits.go`, `cache=reuse`). Unit tests only, no live run. With a build of `c7e364988` or later and a
  Claude agent working: waveapp.log's `agentedits:` lines are mostly `cache=hit` or `cache=reuse` (a few ms each), with
  `cache=miss` only after the agent's Edit/Write or a commit; the agent's card still counts a new file within a few
  seconds of its Write, and its Bash count still rises.
- [ ] (arcterm) **A sent transcript leaves out the request copies and the attachments no reader uses**
  (`pkg/wshrpc/wshserver/transcript.go` `slimUnreadRecord`). Unit tests and a read of six real sessions only (2000-line
  tails of 2.5 to 3.4 MB, about 50 ms of slimming each). With a build of it: the `launch load:` line for
  `getagenttranscript` three minutes in is about half the 42 MB of 2026-11-30 23:05 for as many live agents; Chat still
  shows a message you typed while the agent worked, the subagent tree still lists running and finished background tasks
  and subagents, and Fork from here on a reply still cuts at that reply.
- [ ] (arcterm) **An agent’s change list is built again only when its inputs change**
  (`pkg/wshrpc/wshserver/wshserver_agentedits.go`, `frontend/app/view/agents/cardgitstore.ts`). Unit tests only. With a
  build of it and an agent whose list flags a file as edited outside: `agentedits:` lines in `waveapp.log` for that
  transcript read `cache=reuse` while it only talks, and `cache=miss` after that file is saved again; a working agent’s
  card count follows a new Write within about 30 s, also when the agent stops right after it; `wavesrv` stays under the 55 to
  90% of a core measured on `f39c11dee` (2026-12-01) with as many agents working.
- [ ] (arcterm) **A window whose WebGL draws on the CPU starts Jarvis as Sprout**
  (`frontend/app/view/jarvis/glprobe.ts`, `petstore.ts`, `frontend/tauri/main.tsx`). Unit tests for the name match only;
  measured in headless Chrome, not in the app. On the Windows 10 machine that lagged with one agent, after a fresh
  install: `waveapp.log` has a `webgl:` line after `init:`; if it says `(software: …)` Sprout sits in the corner and
  the WebView processes in Task Manager stay well under the 2 to 3 cores the hologram took there; Settings → Jarvis →
  Form → Hologram still shows the hologram. On this machine the line names the Intel GPU and the hologram stays.
- [ ] (arcterm) **A board's labels are measured in their face, open board or not**
  (`frontend/app/view/boards/boardconvert.ts` `loadFaces`, `landAnswerInFaces`, `refitText`). Measured in headless
  Chrome on the worktree's Vite (no canvas mounted): "3 Edit boundary: the only fork" is 263px before `loadFaces` (the
  clipped width the board saved) and 298px after; not yet watched in the app. Open board `mit-thesis/252731ac`: every
  label reads whole, boxes grown to hold them. Then, just after launch and with no board shown, ask a drawer to draw on
  a closed board, and open it: the new labels are not clipped and nothing shifts as it opens.
- [ ] (arcterm) **Pin to top keeps an agent at its folder's top and out of "N asleep"**
  (`frontend/app/view/agents/pinmodel.ts`, `pinstore.ts`, `agentsidebarmodel.ts` `sleeperIds`, `agenttree.tsx`
  `pinMenuItem`). Unit tests only; no dev app was up, and the asleep-group scenario's fixture agents have no
  transcript, so none can be pinned there. Right-click a plain agent → Pin to top: its row slides to the top of its
  folder (the rows' `layout="position"` motion, not a jump) under any pinned council, with a small pin after its name.
  Let it fall asleep (or Sleep it): it stays there, dimmed, not in the folded "N asleep" row. Unpin: it goes back to its
  place, and into the group if asleep. Close it and resume its session from History: still pinned. Alt+digits follow the
  new order. A run's lead offers no Pin.
- [ ] (arcterm) **A folded "N asleep" row adds up its sleepers' unread turns**
  (`frontend/app/view/agents/agenttree.tsx` `AsleepGroupRow`, `unreadagents.ts` `unreadTotal`). Unit tests only. With a
  sleeper holding unread turns (its row shows e.g. 3), fold the group: the row shows the same blue count before its
  chevron; with two such sleepers, their sum. Open the group: the row's count goes and each sleeper shows its own. Read
  the sleeper's Chat: the count drops to 0 and the badge goes.
- [ ] (arcterm) **A project of sleepers only is one row**
  (`frontend/app/view/agents/agentsidebarmodel.ts` `allAsleep`, `agenttree.tsx` `FolderAsleep`, `foldmotion.ts`
  `rowFolds`). Unit tests only; the `asleep-group` scenario's new step 5 covers it but was not run (no dev app up). A
  project whose agents all sleep (e.g. SIEM-parser): no "N asleep" row, the project row shows a moon and the count and,
  folded, the unread total. Click it: the sleepers fade in at the folder's level (not one level in), with the same
  motion the group had; click again: they fade out together. Wake one: the "N asleep" row comes back under it.
- [ ] (arcterm) **Focus board in the agent header** (`boardfocusstore.ts`, `agentheader.tsx`). Typecheck, unit tests and
  a new step 7b in `task verify:ui -- boards-chat`, not run live. Open a board beside an agent (the board card's Open):
  a ⛶ Focus board button shows in the header left of More; with no board split it is gone. Press it: the agent tree
  folds on its slide, the rail goes, the chat takes 3 parts of 10 and the board 7 (the split's line jumps, as a sash
  drag does), the button lights. Press again: tree, rail and split come back as they were. Drag the sash or press `d`
  while focused: the button goes unlit, and a press focuses again. Press twice fast mid-fold: the tree ends folded or
  open, never stuck half-way.

- [ ] (arcterm) **Long chunk titles show whole** (`railinitiativepane.tsx`, `planreviewsection.tsx`). Typecheck only.
  On an agent linked to an initiative with a long title and long chunk labels, open the Initiative tab (◇ or `i`): the
  title and the "On N · …" line wrap to at most three lines, Open in Jarvis and Mark done stay on the first line; arrow
  through Chunks: the cursor row wraps its whole label, Work on this sits beside its first line, the row before folds
  back to one line without jumping the list oddly; click a row: it stays whole while its status menu is open. A Plan to
  review card in Chat (and the panel's section) wraps each proposed chunk, its ✓ ✎ ✕ centered beside it. Click the
  open row again: the menu closes; open it and click the terminal: it closes too.
- [ ] (arcterm) **Quick note from the rail.** Click Note on the nav rail (above Translate), then press `Mod`+`Shift`+`N`
  from a focused agent terminal: each time Search opens on the Notes scope with the caret in an empty title; type a
  title, `Enter`, a body, `Ctrl`+`Enter` saves it and the Notes list selects it; `Esc` from an empty draft lands on the
  Notes list, twice with text typed. On a narrow window the rail shows the icon alone, its tooltip naming the chord.
- [ ] (arcterm) **Save as idea / Add note on selected Chat text.** In an agent's Chat select a sentence of a reply,
  right-click it: the menu reads Reply, Copy, a rule, Save as idea, Add note. Save as idea toasts "Saved as idea" with
  the passage's first sentence; Open lands on the new idea in Jarvis's Ideas, whose peek shows `From agent "<name>"
  (agent:…)` and the passage quoted. Add note toasts "Added to Notes"; its Open shows the palette's Notes with the new note first. A
  long Vietnamese passage gets a title cut with "…", not a save error. Not run live: the `chat-quote` scenario's steps
  10–11 cover it (the commit adding Save as idea).
- [ ] (arcterm) **Session ideas: scan one project first.** Run `task verify:ui -- sessionideas-brief` (step 10b) on a dev
  app with this change, then by hand on the Brief's offer card (Ideas column, before any scan): with two or more
  projects to read, a `project all ▾` chip sits left of Scan my sessions; its menu lists all, then each project with
  its count, most first. Pick one → the button reads `Scan <name>` and the estimate counts that project only; a long
  name ends in an ellipsis and the row does not wrap. Press it → the region appears with `<name> only` in its header,
  the card stays with `Scanned so far: <name>.`, and once its scan ends the button can be pressed again for the next
  project. When the scan leaves only one project, the chip folds out on the spring (watch it: no snap, the button
  slides left with it; with reduced motion it goes at once). Scan all → the card leaves and the header loses `only`.
  (`sessionideasregion.tsx`, `filtermenu.tsx`, `pkg/sessionideas/scope.go`)
- [ ] (arcterm) **Session ideas: Scan now presses again after a scan.** In the region press Scan now, let the scan end,
  then press Scan now again → it starts a scan; before, the button stayed greyed out until the Brief remounted.
  (`sessionideasregion.tsx` useStarting)

- [ ] (arcterm) **Account name always beside the model.** With every open Claude agent on one account: the chat box's
  footer reads the account (its label, or the /login email for Default) left of the model, and each Claude row in the
  sidebar names it before the model; a long name truncates, the row does not wrap. `d13f49b5e`
- [ ] (arcterm) **To review sheet: long rows stay whole.** Jarvis with more To review items than the sheet's height
  (18 on the person's store): open Review. Each label reads in full with its initiative in muted text under it, and the
  list scrolls; `j`/`k` past the bottom brings the row into view; Later on a row folds it on the spring with no jump of
  the rows below. Only a flex repro in headless Edge was checked (`feff567a7`). Then the calmer rows: Later and Drop
  fade in only on the row under the pointer, on the `j`/`k` cursor's row and on Tab into a row, and showing them does
  not reflow the label; each label's text before its first ": " or ". " is bold; a plan run's heading ends before "as
  specified in". Only a static mock was checked (the commit after `4f52092fb`).
- [ ] (arcterm) **Plan to review card in Chat: its motion.** An agent whose initiative has proposed chunks, in Chat mode:
  the card opens on the spring under the last reply (no jump of what is above it). Accept all: the footer folds away
  on the spring and the card keeps its rows, now `accepted · now pending`. Let the agent take a turn: the card folds
  away with its rows still drawn (not emptying first). Press Accept all and send a message at once: no card left half
  open. With reduced motion on, it opens and closes at once. The `chat-plan-review` scenario checks the end states;
  no frame trace was taken (`chatplanreview.tsx`, `planreviewsection.tsx`).
- [ ] (arcterm) **Brief toast beside the sheet.** Open an initiative in the Brief's sheet, delete a chunk: the "Deleted …"
  toast and its Undo sit in the part of the page left of the sheet, not over its footer; with the sheet closed it is
  centred again. Typecheck only (`brieftoast.tsx`, `--brief-sheet-w`).
- [ ] (arcterm) **Learned headers keep their case.** Settings → Learned with a memory from a folder like `MyApp`: the
  group header reads MyApp, not MYAPP. Settings → Terminal on a fresh config reads font 14, cursor Bar, blink on. The
  rail's Translate panel still slides out of the rail's edge (its motion moved to `motiontokens.ts` leftPanelIn).
  Typecheck only.
- [ ] (arcterm) **A Codex route reads codex.** A run whose workers route is Codex with no model: the plan review's
  stage line, New run's "all on …" and the model picks' running model read codex, not default. Unit test only.

- [ ] (arcterm) **Switching Claude account leaves sleeping agents asleep.** Put one Claude agent to sleep, then switch
  the active Claude account (Settings, or the Chat limit strip): the restart list should not offer the sleeping agent,
  and it should stay asleep. Wake it: it starts on the new account. waveapp.log should hold no "is already asleep" line
  for it afterwards. Unit tests only (`claudeaccount.test.ts`, `TestSleepGoesAheadOverAStaleSleepingMark`).
- [ ] (arcterm) **Overview names the tree's lead.** Only reachable with a run that has two lead tabs (a relaunched lead
  whose old tab stayed): the Overview's run row and the Agent tree name the same lead. Unit test only.
- [ ] (arcterm) **A pair takes the worker's finished reply, not its last mid-turn line.** In a pair, have the working
  agent end a turn with a short line, a tool call, then its real reply (ask it to "say 'Final check:' then run `ls`,
  then answer"). The judge should get the reply after the tool call, never "Final check:"; waveapp.log should hold no
  "pair: … did not reach its transcript" line. Unit tests only (`TestPairStopIdleWaitsForTheTurnEndInTheTranscript`);
  commit fbb202294.
- [ ] (arcterm) **Folded Sprout: a click outside the stay or hide menu closes it.** Fold into Sprout, open the peek,
  open the pin's stay menu (and then the Hide menu): click an empty spot of the float beside the menu. The menu should
  close and the click should not reach the app behind. CDP cannot drive the folded window; read from code only
  (`petpeek.tsx` PetStayPin, `pethidemenu.tsx`, backdrops now carry `data-mini-hit`).
- [ ] (arcterm) **Queue sheet spaces its dot.** On the Brief, open a queued run's sheet started from an agent: the last
  line reads "queued just now · from <session>" with a space each side of the dot. Typecheck only.

## 2026-11-26

- [ ] (arcterm) **Session ideas: a real scan.** No scenario reads a real transcript or calls a model, so this is the one
  pass over the real path. On the real store with the Brief open and nothing scanned yet, the Ideas column ends in the
  "Ideas you floated and left" card with its estimate; press Scan my sessions → the region replaces the card, shows
  `Reading session d of N` with Stop, and the header counts tokens as it goes; at the end a toast says
  `Session scan: K ideas to review, from N sessions` with Review, and the header reads `scanned <day> · <tokens> tokens
  · next by <day>`. Then read the numbers into open-issues "First session scan's tokens" (and set
  `SCAN_TOKENS_PER_SESSION`). Press Keep on one idea → its initiative has a `pending` chunk whose first note holds the
  quote and the session id. (`sessionideasregion.tsx`, `pkg/sessionideas/scan.go`, f1973dc2a, 0792a18fe)
- [ ] (arcterm) **Session ideas: What was said opens and folds.** In the region press What was said on a row → the quotes
  open under the row on a spring (the chevron turns 90°) and press it again → they fold, with no jump or flash and the
  rows below moving with it. (`sessionideasregion.tsx`, f1973dc2a)
- [ ] (arcterm) **Session ideas: a row leaves on Keep and Drop.** Press Keep on a row → it slides out on a spring and the
  rows under it close the gap, a toast says where it went (`Kept on “…”` or `Kept in Ideas`), and for an idea with no
  initiative the Ideas column gains a row; Drop does the same without a toast. A Keep the server refuses (a chunk with
  that label already exists) puts the buttons back and the row stays. (`sessionideasregion.tsx`, f1973dc2a)
- [ ] (arcterm) **Session ideas: the region's panels and fold.** Start a scan → the progress panel opens above the rows
  and its bar widens on a spring; Stop it → the progress panel gives way to the red stopped card with Retry; Retry goes
  on from that session. With a session leaving unscanned the yellow card opens, and Sessions scanned unfolds a coverage
  bar and its rows (scrolling past 320 px). Press Not now on the offer → it folds away. Nothing jumps.
  (`sessionideasregion.tsx`, f1973dc2a)
- [ ] (arcterm) **Session ideas: Sprout's ideas line.** With ideas waiting, open Sprout's popup → the line `N ideas
  from your sessions to review · Review in Jarvis` springs in under the updates and goes when the last idea is decided;
  Review lands on the region, and the nav rail's badge does not count the line. (`petideas.tsx`, 07192f191)
- [ ] (arcterm) **Session ideas: the chips' list and started line.** Press What's waiting? → the ideas open as a list in
  place on a spring, and a second press closes it (Which lose their transcript soon? the same, with only the leaving
  ones). Press Go through N with an agent or Discuss: … → a started line (`No folder · sonnet · started`) opens under
  the chips with Go to agent, and pressing the chip again opens no second agent. (`petideas.tsx`, 07192f191)
- [ ] (arcterm) **Session ideas: the popup's width.** With no ideas waiting the quiet card is 332 px wide; decide the last
  idea or scan a new one → it widens to 420 px while ideas wait and goes back after, and at 420 px the four chips wrap
  onto as many lines as they need without being cut at the panel's edge. (`petpeek.tsx`, 07192f191)
- [ ] (arcterm) **Session ideas: the project picker.** With 8 or more projects waiting for a scan, press the offer card's
  `project ▾` → a frosted picker springs open under it (not the context menu), the filter field focused; type `siem` →
  the list narrows to the SIEM projects, `website/apps/website` included (its path matches); ↑ ↓ move the highlight,
  Enter picks (the button reads `Scan SIEM/src`, the picker closes, focus is back on `project ▾`), Esc closes, a press
  outside closes, and a press on `project ▾` while open closes it. The menu lists no `arc-wt` run trees
  (`03d550fc-t-1`), temp folders or `verify-history-*` seeds, and `~` for the home folder. Seen on the dev app with
  fixtures (step 10c of `sessionideas-brief`, motion-traced: opens in 7 frames, closes in 8, turns upward near the
  window's bottom); not yet over your real sessions. (`filtermenu.tsx`)
- [ ] (arcterm) **Session ideas: a chip press is logged.** Press any chip, then read the end of `waveapp.log` (the
  installed app's `%LOCALAPPDATA%\dev.arc.app\data\waveapp.log`) → one line `sessionideas: pick chip=<kind> at=<n>
  text=…`. Not observed: the line's text is unit-tested, the call through `getApi().sendLog` was only read. (`petideas.tsx`,
  07192f191)
- [ ] (arcterm) **A pinned folder comes and goes like any folder.** In the Agent tree, right-click a project folder →
  Pin folder: a small pin appears at the row's far end. Close its last agent and terminal: the folder stays, its name
  turns faint (a soft colour change, not a jump). Start an agent there from its menu: the name eases back to the plain
  colour. Unpin folder on the empty one: the rows below slide up into its place as when any folder empties, nothing left
  at an in-between height. (`agenttree.tsx` FolderRow, `agentsidebarmodel.ts` projectTree `pinned`; the
  `agent-tree-pinned-folder` scenario checks the end states, not the motion.)
- [ ] (arcterm) make the judge mark's What's new shot with `node scripts/whatsnew-shot.mjs judge-mark` and put it on the
  CHANGELOG line: with a dev app showing a judge round's mark in an agent's Chat (a pair started from an older reply: the
  ⚖ line under that reply and the accent bar beside the turns after it), run the command and replace the
  `<!-- shot: none -->` of the "judge round's mark" line under Unreleased → Added with the comment it prints.
  `whatsnew.test.ts` then checks the file. (`CHANGELOG.md`)
- [ ] (arcterm) **The ⚖ menu grows from its button.** In an agent's Chat, hover a reply and press ⚖ (Judge this reply):
  the menu fades in and scales up from its top-left corner, the corner at the button (not from its middle and not from
  the header), and Escape takes it back the same way into the button's corner; two quick presses end closed, never a
  second copy. With reduced motion on it comes and goes at once. (`pairjudgemenu.tsx` JudgeReplyMenu; the `pair-header`
  scenario's menu-motion step samples the opacity over frames, not where the scale starts.)
- [ ] (arcterm) **A judge round's mark: the motions the Final does not sample.** Start a pair from ⚖ under a reply of a
  working agent's Chat: while the ⚖ line ("The judge is reading this reply · N s" with a spinner) opens under that
  reply, the rows above it do not shove. When the judge answers, the line's words cross-fade to "The judge round
  starts here" in about 140 ms and its height follows on the spring. Send the agent another message while the round
  lives: the bar reaches the new row once that row has opened (the clip of a row that is arriving hides it until then).
  The `chat-judge-reply` scenario's `motion` step samples the rest in the Final, on frames: the line's own height and
  opacity as it opens under a drawn reply, the bar's colour easing from the accent to grey, the ended line's words
  cross-fading, and the reduced-motion end states. It does not sample the rows above the line, and it goes from
  reading straight to ended, so the live state's cross-fade is not seen. (`chatpairmark.tsx`, `chatconversation.tsx`)
- [ ] (arcterm) **A slow-ending sleep still sleeps.** Next time waveapp.log shows `agent sleep: … is asleep, but pids …
  had not ended`, that agent's row reads asleep (not exited), and Wake or a Chat message brings it back on its
  conversation, the log showing `agent wake: block …: ending pids … left from its sleep` first when they still ran. A
  Chat message to an agent whose terminal has no process wakes it (`[chat-send] restart block=…`) instead of a toast
  saying to press Enter. (`wshserver_agentsleep.go` endLeftovers, `chatpending.ts` processGone)
- [ ] (arcterm) **Council Figures: each source is a chip.** Open a council Report whose Số liệu cites a file: under
  each chart and in the Nguồn column the source is a small bordered chip, the file's name in link blue (sans, not mono)
  and its lines muted after it; hovering shows the full `path:lines`; a very long name is cut short with `…` at a
  narrow pane, never pushing the chip past it. (`councilreporttablesview.tsx` Sources)
- [ ] (arcterm) **A Chat visual has no border.** In an agent's Chat, a reply with an `arc-visual` block: the page sits
  flush with the reply's text, no box around it and no line under the small Shapes icon; a tall one still shows its
  expand button at the right of that row. (`chatvisualview.tsx`)
- [ ] (arcterm) **"draft" on the open row.** After a build, type a few letters in the Chat box of the agent you have
  open → its row in the Agent tree reads *draft* on its second line at once (a split cell: after the name); clear the
  box → the word goes. (`agenttree.tsx` drafted, fix/draft-word-on-open-row)
- [ ] (arcterm) **Open in split from Library → Boards.** After a build, in Library → Boards hover a running agent's
  board → a split icon shows beside the trash; click it → the Agent surface opens with the board in a cell right of its
  agent, and a row for it in the Agent tree that stays after you switch away. Open an ended agent's board → the header's
  Open in split puts it beside the agent in focus, its header chat shows "(ended)", and picking a live chat there lets
  you ask. With no agent running the button is greyed with "Start an agent first". Branch `feat/library-board-split`.
- [ ] (arcterm) **A failed Final counts its failed steps.** After a build, open run 4287b55b's Final verification row
  (or any run whose Final failed on CDP steps) → the Agent tree row reads "Final: 1 of 51 steps failed · round 2", the
  Final step reads "1 of 51 failed · 3m 22s", the stage header and the DAG node read "round 2 · Final: paired-button
  failed", and each shows its whole text on hover when cut short. Narrow the window until the step cells are tight: the
  Final cell's text truncates inside its border. `task verify:ui -- final-stage` (B4, B5) checks the end state; neither
  was run. Branch `final-step-tally`.
- [ ] (arcterm) **Council Figures: sources once per file, labels not repeated.** Open a council report whose Số liệu has
  a comparison with labels sharing their opening words (e.g. the secbench audit one, "submit secbench đậu tier-1 trên
  ca …"): the shared words sit once above the bars and each row shows only `blocked_clean`, `crash_before_sink`, …
  whole, not cut with "…"; under each chart the source reads `obsidian_harness/…bilingual.html:713, 714, 715` once
  (the folder fainter), with no exact duplicate like `:795 · :795`. Narrow the pane: labels and paths wrap, nothing
  pushes the value column out. `councilreporttablesview.tsx`; `task verify:ui -- council-report-tables` for the end
  state.
