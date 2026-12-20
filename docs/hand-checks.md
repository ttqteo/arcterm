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

Older parts: [part 18](hand-checks-18.md) · [part 17](hand-checks-17.md) · [part 16](hand-checks-16.md) ·
[part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) · [part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) ·
[part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2026-12-20
- [ ] (arcterm) **A finished task worker's transcript draws the council card and row** (`councilModel` in
  `endedtranscript.tsx`; `chat-council` step 11 stages a subagent's interior, which goes through the same prop, but no
  scenario stages an ended worker: it needs a fixture run). Open the ended worker (a done task, `ended:<run>:<task>`) of
  an orchestrator run whose worker ran `wsh council start`: the council's ended card (`Done · N directions · M min`, the
  answer, Open report) stands where its report reached the worker, a council that was still running reads its state with
  Open council and no Stop or Continue, and the agent's summary of the report is plain prose with no council panel.
  Open report shows the council's report.
- [ ] (arcterm) **The Log's filter row under the panel's default width, with a filter set** (`loglayout.ts`,
  `historyfilterrow.tsx`; `diff-log-tab` step 9 measures the unset chips only). On the Diff surface's Log tab drag the
  panel to its narrowest. Click AUTHOR and type a long name, then do the same in PATH: the message field keeps its own
  line with "Filter by message" whole, the chips wrap under it, and nothing scrolls sideways. Hover a shrunk branch chip
  on a history row: its full name shows.
- [ ] (arcterm) **A first launch inside the English hours leaves English only off** (`scheduleTick` in
  `pkg/study/schedule.go`, 615d1de52; unit tests only). With English only off, quit arcterm, move
  `<wave data dir>/study/schedule.json` aside and start arcterm on a weekday between 9:00 and 18:00 (default hours):
  English only stays off, the log has `[study] the English hours start on this machine`, and `schedule.json` is back,
  holding that day's 9:00. At the next 9:00 English only turns on as before.
- [ ] (arcterm) **The words of the day skip a word list's word your notebook has without its accents** (`pickDaily` and
  `foldWord` in `pkg/study`, 615d1de52; unit tests only). Add `resume` in the Words tab's box. On the first day whose
  list reaches the interview list's `résumé`, Today's Words of the day does not show `résumé` and the notebook gains no
  `résumé` card; `resume` keeps its own due date.
- [ ] (arcterm) **Listen's tint comes back after Chat redraws the conversation mid-reading** (`tintTarget` in
  `studylisten.ts`, `ListenButton` in `chatstudyview.tsx`; unit tests only, study-chat step 18 `listen remount` never
  ran: a run agent runs no CDP and a bounded run has no Final). Run `task verify:ui -- study-chat`: step 18 passes, the
  reply's second paragraph tinted in the conversation drawn over while the button reads Stop, and its shot
  `study-chat-18-listen-remount.png` shows that tint.

## 2026-12-19
- [ ] (arcterm) **chat-redesign step 16 judges only the frames the machine left alone** (`scripts/cdp/frametiming.mjs`;
  unit tests only, the step itself first runs in a Final). Run `task verify:ui -- chat-redesign` on a quiet machine:
  step 16 passes with `judged: true`, and `rendererPct` and `mainThreadCpuMs` hold numbers (WebView2 reports
  `ProcessTime` and `ThreadTime`). Run it again while a build keeps the CPU near 100%: step 16 is a SKIP that names the
  load, not a FAIL.
- [ ] (arcterm) **The agent rail's commit row opens the Log on that commit when the Diff surface was last on another
  project** (`openRailCommit` in `agentdetailsrail.tsx`, the path with no branch compare: `openDiff` names the agent, then
  `showInLog` selects the commit; `githistorystore.test.ts` covers the store, unit tests only). On the Diff surface pick
  a commit in a project's Log and leave. In an agent on the default branch (so the rail has no Branch view), use a
  commit row's View diff in the rail: the Diff surface opens on the Log tab with that commit selected and its first
  file open. Switch the source back to the project through the dropdown: the commit you picked there is selected
  again, with the file you left open.
- [ ] (arcterm) **A Codex run worker on Windows asks through a questions file** (`codexAskTool` in
  `pkg/jarvis/leadprompt.go`, `wsh ask --questions-file`; the PowerShell 5.1 hop is covered by
  `TestCodexAskWorksThroughWindowsPowerShell`, but no live codex worker ran the new text). On Windows without
  PowerShell 7, start a run with one task on `**Model:** codex` whose text leaves a choice open, say which of two names
  to use. The worker writes a JSON file in the temp folder with its edit tool and runs
  `wsh ask --wait --questions-file <file>`; the question reaches the lead, or the run sheet, with its quotes and any
  Vietnamese intact, and the answer comes back to the worker.
- [ ] (arcterm) **Open a terminal here starts its shell in the repository** (`SyncFailure` in `syncbar.tsx`,
  `quickTerminal`; `diff-sync` step 7 reads the new block's `cmd:cwd`, and the shot was taken before the prompt drew).
  On the Diff surface, make a Push fail (the branch's upstream moved on) and click Open a terminal here in the red
  notice: a terminal opens on Agent under the project, and its prompt shows the repository's folder. 8da972657
- [ ] (arcterm) **A finished run in line to land says it lands by itself** (`dockNext`, `dockShowsResult` in
  `runsheetmodel.ts`; unit tests and typecheck only, the run had no CDP). Run `task verify:ui -- land-queue`: steps
  2–4 pass, and `land-queue-2-queued-sheet.png` and `land-queue-3-resolving-sheet.png` show "next: lands by itself …"
  in the dock right under the land line. By hand: press Land again on a held run while another run of the project is
  landing, so it goes in line: once the sheet reads in line, the dock shows its land line and next line and no green
  "In line to land. It lands by itself…" under them; once it lands, that green line does not come back.
- [ ] (arcterm) **The first subagent after a wavesrv restart is priced from the saved costs** (`keepCosts` and
  `lastFinishedCosts` in `pkg/usagestats/burn.go`; unit tests only). Let an agent spawn one subagent, restart arcterm,
  then have an agent start one Agent call at once: the Token burn note or card says "going by the cost of N finished …
  subagents", not "about 1.5M tokens (rough)"; its line in `~/.arc/tokengate/estimates.jsonl` has no `fallback`, and
  `waveapp.log` has `no session burn read has finished since the start: N cost rows saved … ago`.
  `subagent-costs.json` sits in the data dir. The read past the spawn's budget should finish in about 5 s
  (`a session burn read past its spawn's budget finished in …`), not about a minute.
- [ ] (arcterm) **A heavy command short of RAM waits for another agent's work** (`jobqueue.plan` with
  `JobQueueOutside`; unit tests only, never run against a live queue). With little RAM free, no heavy job running, and
  an agent of another run working, have an agent run a heavy command whose figure does not fit (a docker-driven e2e,
  4 GB): the Jobs popover lists it with "needs … free; waits up to 5 min for other agents' work to end". It starts
  when that agent goes idle or after 5 minutes, and at once when only its own run's agents are working. In
  `jobpeaks.json`, a run of a script that called `docker` or `kind` is kept at 2 GB or more.
- [ ] (arcterm) **A run started from the queue reaches Brief's Activity at once** (`startedRunRows` in
  `briefingmodel.ts`, `queueStartedRunsAtom`; unit tests and typecheck only, the run had no CDP). Run
  `task verify:ui -- brief-run-queue`: step 9 passes, its `rowLagMs` is under 2000, and `brief-run-queue-9-row.png`
  shows E's run card in Activity. By hand: queue a goal behind a busy run, Start now from its sheet, close the sheet:
  its run's card is already in Activity, with no Refresh.
- [ ] (arcterm) **The Brief's read tries again and re-reads on reconnect** (`startBriefingFeed` in `briefingstore.ts`;
  unit tests and typecheck only). With the Brief open, restart wavesrv (or break its link): once the link comes back the
  Brief reads again on its own, and `[briefing] snapshot not read` lines in the console show a failed read tried again
  15 s, then 30 s, … later, never two reads at once. The Refresh button still reads at once.
- [ ] (arcterm) **A queued plan's sheet says when it couldn't read the cap** (`QueueSlots` in `briefqueue.ts`; unit test
  only). Hard to force by hand: a failed `RunQueueList` read leaves `a free slot (couldn't read the cap)` on a room-only
  plan's sheet, and a `[runqueue] the cap was not read` console line; a good read still reads `(1 of 1 running)`.
- [ ] (arcterm) **A run queued for a set time** (`wsh runs start --at`; unit tests and typecheck only, the CDP scenario
  `run-start-at` was written but not run: this run's agent runs no CDP). `wsh runs start --plan <plan.md> --at +5m`
  prints `queued q-… — starts at <day> <time>, when fewer than N runs are active`; its row on the Agent tree reads
  `Queued · at <time>`, and `wsh runs list` marks it `at <time>`. At the time it starts once there is room. Queue one
  with `--at +2m`, quit arcterm for 20 minutes, open it again: the row reads `Blocked · Missed <time>` in the warning
  tone and a Needs you row says `Did not start: Missed <time>`; Run next clears it to `Queued #N`. Then
  `task verify:ui -- run-start-at`.

## 2026-12-18
- [ ] (arcterm) **Chat logs a jump nobody asked for** (`chatdriftwatch.ts`, a diagnostic; unit test and typecheck only).
  Read a long Chat at its end and scroll by hand: `waveapp.log` gets no `[chat-drift]` line, and Chat scrolls as before.
  When the view jumps up to an old turn on its own, a `[chat-drift]` line names the move. 2172f20c2
- [ ] (arcterm) **The Chat drift line names the rows that moved the view** (`rowChanges` in `chatdrift.ts`; unit test and
  typecheck only). In a long Chat whose view jumped before on coming back to the agent (another agent's tab, then back),
  read mid-Chat, switch away and back: a `[chat-drift]` line now ends `changed …; window …`, naming the rows that grew,
  with `^` on those above the row you read and `(shut -> open)` when a fold opened.
- [ ] (arcterm) **A folder pill in Chat is a folder** (`useMentionIsDir` in `mentionlabel.tsx`, `openFolderInPanel`;
  typecheck only). Send a message with `@D:\…\some-folder` (no closing slash, as a drop or paste writes it): the pill in
  the box and in your bubble shows a folder icon. A click opens the rail's Files tree with that folder open and its row
  selected; a folder outside the agent's worktree opens in Explorer. Show in Explorer on its right-click works too.
  Commit: fix(agents) a folder pill shows a folder and opens it in the tree.
- [ ] (arcterm) **A fold opened at Chat's end grows down** (`opensInPlace` in `openinplace.ts`, read by
  `useStickToBottom`; unit tests only). In a Chat stuck at its end, open the last Task card (or a Show more): its head
  stays where you clicked and the result grows below, with the ↓ pill. Scrolling back to the end follows new turns
  again. A Copy press does not stop the follow. Commit: feat(agents) a fold opened at Chat's end grows down.
- [ ] (arcterm) **Copy as markdown in Chat's selection menu** (`selectionmarkdown.ts`; unit tests only). In Chat,
  select part of a reply with bold, a nested list, a code block and a `$…$` formula, right-click it and pick Copy as
  markdown (or press m with the menu open). Paste in a text editor: you should see `**…**`, `- ` items indented under
  their parent, a ```` ```lang ```` fence without line numbers and `$tex$`, and no button labels (Copy code, Run, Wrap).
  Commit: feat(chat) copy a selection as markdown.
- [ ] (arcterm) **A fold keeps an agent whose subagent still works** (`busyInBackground` in `bgactivity.ts` reads
  `subagentsByIdAtom`; unit tests only). Have an agent start a background subagent and end its turn. Fold its project
  folder (and, in By work, its block): the agent and its subagent row stay drawn under the fold. Once the subagent
  ends, a fold hides it. Commit: fix(agents) fold keeps an agent whose subagent still works.
- [ ] (arcterm) **An agent reads working while its subagent works** (`withSubagents` in `bgactivity.ts`; unit tests
  only). Same setup: after the turn ends, the agent's row (and its split cell) shows the working glyph, not idle. Once
  the subagent ends, it reads idle. Commit: fix(agents) an agent reads working while its subagent works.
- [ ] (arcterm) **The Claude theme looks like the Claude app** (`themes.ts` claude palette; unit tests only). With
  Settings → Appearance → Theme on Claude, put the Claude desktop app beside arcterm: the centre is the app's #191919,
  the agent list and rail its #1f1f1f sidebar, a selected row its #404040, and the text a plain grey with no brown in
  it. The clay accent is unchanged, and Spider still has the warm greys. Commit: feat(themes) Claude takes the app's
  neutral greys.
- [ ] (arcterm) **A sleeping row's name has no empty slot before it** (`SleepGlyph` `collapsed`, `SLEEP_NAME_PULL` in
  `agenttree.tsx`; typecheck only). In the Agent list, a sleeping agent's name starts where an awake row's ✳ stands,
  not 18px to its right. Press Ctrl+click on a row to enter select mode: the sleeping rows get their slot back, and the
  checkbox sits in it, not over the name. Hold Alt: the digit hint on a sleeping row sits at the name's start.
  Commit: feat(agents) a sleeping row's name takes the empty glyph slot.
- [ ] (arcterm) **A git read that runs out of time says so** (`killed` in `pkg/gitexec/gitexec.go`, HistoryLog's
  `faultFailure`; unit tests only, a timeout cannot be staged on demand). Next time the Diff surface's commits list
  fails on a busy disk, its message reads "git did not answer in time", not "exit status 1", and Retry loads it.
  Commit: fix(git) a read killed at its deadline is not an exit status.
- [ ] (arcterm) **A fold keeps an agent whose background command still runs** (`busyInBackground` in `bgactivity.ts`,
  `agentsKept`; unit tests only, a live background shell cannot be staged over CDP). Have an agent start a long
  background command (`sleep 600` with `run_in_background`) and end its turn: its row reads working with the task row
  under it. Fold its project folder (and, in By work, its block): the agent and its task row stay drawn under the
  fold. Once the command ends, a fold hides it. Commit: fix(agents) fold keeps an agent busy in the background.
- [ ] (arcterm) **↑ in New agent's empty task box opens Resume** (`launcherKey` in `launcher.ts`, `taskEmpty`; unit
  tests only, the dev app was not run). In a project with past Claude sessions, press `Ctrl`+`N`, then `↑`: the resume
  step opens on the latest session, and `Enter` resumes it. Type a word first and `↑` only moves the cursor.
  Commit: feat(launcher) ↑ in the empty task box opens the resume step.
- [ ] (arcterm) **Land anyway on a run held by another agent's unsaved edits** (`LandRunCarrying`, `wsh runs land
  --carry`, `landNeedsForce`; Go tests on a temp repo, vitest, and the `land-anyway-dirty` scenario that draws a
  fixture hold, never a live one). Make a live dirty hold: let an orchestrator run finish while another agent has an
  unsaved edit, in the same checkout, to a file the run also changes (different lines, so it merges cleanly). The run's
  row reads Land anyway, not Land again. Press it: the confirm names the file and says the edit is put back on top of the
  merged files. Confirm: the run lands, its notes name the file, and the other agent's edit is still in its file on top
  of the landed version, unstaged and not in the land commit. Repeat with an edit on the same lines as the run: the land
  holds again, names the file "(does not merge cleanly)", and the file is untouched. Then check the pet's peek and the
  Sidecar on a dirty hold: each shows Land anyway on it, with the same confirm naming the files (no scenario draws
  either; their model tests are the only check). Commit: the one adding `--carry` to `wsh runs land`.
- [ ] (arcterm) **A tab switch no longer narrows the open Agent panel** (`holdRailWidth` in `agentrailtabs.ts`,
  `useHeldRailWidth` in `agentrailpanel.tsx`; unit tests and typecheck; the `rail-ask`, `agent-rail-tabs` and
  `rail-brainstorm-initiative` scenarios updated for Final, not run here). Open a file on Files (about 800px), then click
  Ask, Overview, Decided: the panel keeps its width each time, no snap. From Overview click a tab wider than it is now:
  it widens. On Ask held wider than its own width, drag the grip: the panel follows from where it is, narrower too.
  Fold the panel (`d`) and open it on Overview, or select another agent: Overview is 300px again. Commit: the one
  adding `holdRailWidth`.
- [ ] (arcterm) **A brainstorm's run sits under its agent** (`brainstormHeld` / `heldBlock` in `agenttreemodel.ts`,
  `brainstormRunsAtom` in `runoriginlitstore.ts`; unit tests, typecheck and step 4 of the `run-nesting` scenario passed,
  on a seeded brainstorm and a lead with no workers). Approve a real brainstorm and start the run: the run's
  rows (lead, workers, progress) sit right under the brainstorm agent's row, one level in on a guide, not as a separate
  row elsewhere. The agent's row shows its model and branch, not `building 0/4 · run …`. j/k step from the agent into
  the run's rows. Close the agent's tab: the run goes back to the top level. Commit: the one adding `brainstormHeld`.
- [ ] (arcterm) **Chat reads Claude Code's screen one row per screen row** (`bufferRowsToText` in `termutil.ts`, the
  handle's `lines` in `termwrap.ts`; unit tests on the 2.1.352 pause replayed from its PTY bytes, not tried in the app).
  When Opus 5.5's safeguards pause an agent of yours ("Session paused"), Chat shows the card with its text, "1. Switch
  to Opus 4.8" and "2. Edit prompt and retry with Opus 5.5"; a permission prompt's card still shows Yes / No, and Chat's
  footer still sees the prompt is up (the effort and the send hold behave as before).
- [ ] (arcterm) **A flagged safeguards retry reads asking** (`safeguardpausewatch.ts`, `AgentScreenDialogCommand` in
  `wshserver_safeguards.go`; Go and unit tests, not tried in the app). When the safeguards stop a reply of one of your
  agents and the "Session paused" menu shows, within about 2 s the agent moves under Needs you, its row reads asking
  with "Session paused", and waveapp.log has `[safeguard-pause]`. Pick Switch to Opus 4.8 in Chat: it reads working.
- [ ] (arcterm) **The folded agent rail's meters** (`railmeters.tsx`, `railmetersmodel.ts`, `stripFoot` in
  `collapsiblerail.tsx`; unit tests, typecheck and the `agent-rail-meters` scenario written for Final, not run here). Fold
  the details rail (`d`) on a Claude agent: under the icons, CPU and RAM, a rule, then 5h and 7d, each a label over a
  number with no %, grey below 80, amber from 80, red from 95. Hover each: "CPU 34%", "RAM 61% · 9.8 of 16 GB", "5-hour
  9% · resets at 14:30", "Weekly 98% · resets Sun 20:00". CPU and RAM move about every 2 s. The app bar has no Claude 5h
  figure while the strip shows it, and has it back when the rail opens or on another surface. Make the window short:
  CPU and RAM go first, 5h and 7d stay. The strip has no context bar any more. Commit: the one adding `railmeters.tsx`.
- [ ] (arcterm) **Close run closes a run's agents in one go** (`closeTabsLogged` → `WorkspaceService.CloseTabs`; unit
  tests only). On a finished orchestrator run with several open sessions, press Close run on its row. Every session
  leaves at once, waveapp.log has one `[close]` line per tab then the `CloseTab:` lines a few ms apart (not 0.3 s
  apart), and no tab comes back. Commit: the one adding `CloseTabs`.
- [ ] (arcterm) **The moment after a brainstorm answer typed in the terminal** (`inTalkGap`, `settleBrainstorm`,
  `shownBrainstormFile`; unit tests only, no scenario types into a real agent). In a brainstorm, answer a question by
  typing in the agent's terminal rather than in the tab. While the agent writes (it wipes the question first), the
  Brainstorm tab keeps its switch on the view you were on, Question reads "Writing up your answer.", and Chat keeps its
  "Question N is open in the Brainstorm tab" line, with no full card and no timeline in between. When the agent goes
  idle with no question, the tab shows the timeline as before.
- [ ] (arcterm) **A final stage whose Verify failed** (`final.go`, `verifybase.go`, `finalstage.ts`; e7b78efd4, tested with
  stub commands only). On the next orchestrator run whose Verify fails in the final stage: the Final still runs, the
  stage pane draws Verify failed while it does, the headline names both when both fail, and the lead's one fix plan
  covers both. When every failed test fails on the base too, the stage goes on and the run lists them as unverified.

## 2026-12-17
- [ ] (arcterm) **Sidecar's names read from across the room, on a real second screen** (`sidecardashboard.tsx`'s root
  size `clamp(14px, min(1.25vw, 2vh), 40px)`; the `sidecar-full` step `F-sizes` reads the computed sizes at 1100 × 700,
  1920 × 1080 and 2560 × 1440, not a person at a distance). Put Sidecar on the second screen, full screen (`F11`), and
  sit where you watch it from (about 2 m): the number on the left and the agents' names and states in the list read
  without leaning in, at 1080p and at 4K. A question of over 90 characters is smaller and cut at 6 lines, the whole of it
  in its tooltip; its buttons still read. Drag the window down to 1100 px: names stay readable and nothing scrolls
  sideways. Commit: feat(sidecar) the dashboard in both forms, and the HUD goes
- [ ] (arcterm) **A theme switch recolours Sidecar** (`useApplyCockpitTheme`; the dashboard uses `@theme` tokens only).
  With Sidecar open in both forms (full, then S), pick a light theme and a dark one in the main window: the ground, the
  number, the cards, the list, the strain band and Resources take the theme's colours at once with no reload, nothing
  stays blue-black, the alert frame and the strain colours follow the theme's `warning` and `error`, and the ping's ring
  keeps up. Commit: same.
- [ ] (arcterm) **A real run with workers on Sidecar** (the scenarios feed a fixture lineage through `__sidecarLineage`).
  Start an orchestrator run of 3 or more tasks and watch Sidecar from the start to the land: the lead stands in the list
  as `run · N of M` with the run's age and one bar segment a task, and keeps its line after it has idled for over 5
  minutes; the workers have no line while they work; a worker that asks gets a line (`asks you`) and a card, and loses
  both once you answer it; a task that fails makes the number and the frame red and the lead and that task's worker say
  `failed`; when the run lands the lead's line goes. Send the lead to Background: its run is the `1 run` at the bottom
  and a click on it opens the runs in Jarvis. Commit: same.
- [ ] (arcterm) **Sidecar's drawing on a Mac's WebKit** (Apple silicon, where there is no CDP: `task dev:browser`, or
  the installed build). Open Sidecar in both forms: the full window's `em` sizes lay out as at 1280 × 800 (names, the
  number, cards, buttons), a long question is cut at 6 lines, the alert frame follows the window's rounded corners, the
  RAM and CPU figures open Resources and its three columns scroll on their own, and while Resources covers the dashboard
  nothing of it is drawn under it. Commit: same.
- [ ] (arcterm) **Sidecar's RAM on a release build, against 100 MB** (`docs/open-issues.md` "RAM watch", the row for the
  simple dashboard; the dev-app reading is the Final's `F-light` step). `task tauri:build`, 12 agents, the full window on
  screen for a day with Resources opened now and then: read Sidecar's renderer (private working set) and the GPU process's
  share, as the part 3 row did. Under 100 MB and level after the first hour → write the figures into the new row and tick
  this; over → a defect to fix before the next release. Commit: same.
- [ ] (arcterm) **Locked or with the display off, the page stops drawing but keeps listening**
  (`src-tauri/src/pagevisible.rs`; unit tests only, Windows, needs a build). With a few claude agents working and one
  about to ask a question, lock the screen (Win+L): waveapp.log has `[tauri] main page hidden (screen locked)` (and the
  same for `sidecar` if it is open), and the WebView2 renderer and GPU process fall near idle (the sampler in
  `%TEMP%/arc-offscreen`). While locked, the question raises its toast and the tray badge at the time the log has the
  ask, and a run that lands toasts. Unlock: `[tauri] main page shown`, the window draws the current state at once with no
  old frame or blank flash, and typing goes to the focused terminal. Then, with the window in front and no lock, let the
  display go dark (Power settings › screen off after 1 minute): `hidden (display off)`, the same toasts and badge while
  dark, and on a mouse move `shown`, drawn at once, typing still reaching the terminal. A dimmed display keeps drawing.
- [ ] (arcterm) **New run on a saved design, started for real** (`designrun.ts`, `designrunbutton.tsx`; `save-design-run`
  uses deferred runs, so no real start). On a later chunk with a design saved from a brainstorm whose agent tab is still
  open, press New run and Start: the run starts, the chunk leaves Later and sits in the plan with the run, and that agent
  hears `brainstorm: run <id>`. Save one from the plan Handoff card and press New run: the launcher is on "A plan file" with
  the path and no goal, and still is a few seconds later once the project's profile has loaded. Queue it instead (After run…
  or Queue): the chunk stays in Later reading Queued until the entry starts.
- [ ] (arcterm) **The background tasks count has a pulse icon** (`agentrailpanel.tsx` `STAT_ICON`, `railicons.tsx`). With
  an agent that has a background task, look at the counts after the details panel's tabs: the task count shows a pulse, not
  the terminal icon of the Terminal button above it. A click on it opens Background tasks on Overview.
- [ ] (arcterm) **The light bulb, the changed files and the paperclip show once** (`switchListsBrainstorm`, `planRailStats`,
  `agentrailpanel.tsx`; scenarios `brainstorm-mode`, `brainstorm-rail-chat`, `rail-brainstorm-tab`, `rail-tabs-split`,
  `agent-rail-sections` and `agent-uploads` were updated and not run). With an agent whose brainstorm is done, in Chat: the
  header's switch has Chat and Terminal only, the bulb with its dot is in the panel's tabs, Changes carries its number, and
  there is no paperclip. Review the design opens it in the middle and the bulb joins the switch, pressed; Chat leads back
  and it goes. In fullscreen (`f`) with Chat up the bulb is in the switch. On Terminal the paperclip is back.
- [ ] (arcterm) **Groups fold in the folded sidebar's list** (`treepeek.tsx` `FoldHeader`; unit test only, no live pass).
  Fold the sidebar, rest the pointer on the strip, press Boards: its rows go and the list stays open with the count beside
  the name; press again and they are back. Unfold the sidebar: its Boards is folded or open as the list left it.
- [ ] (arcterm) **The Canvas card for boards a script wrote, and the × on a board's row** (`chatcanvaspeek.ts` `turnReveal`,
  `agenttree.tsx` `BoardRow`; unit tests only, no live pass). Have an agent write boards from a shell script and run
  `wsh ui reveal canvas:<topic>`: its turn ends in the Canvas card with every board's picture. In the sidebar's Boards,
  point at a board: a × shows at the end of its name, and a press on it takes the row away, opens nothing, and leaves the
  board in Library → Boards.
- [ ] (arcterm) **The quota is beside New on a wide window** (`usagemeters.tsx` `PlanUsage`; `app-bar-narrow` was updated and
  not run). From 1536 CSS px: each provider's logo, then a 5h and a wk bar with a tick for the time passed, the percent
  and the 5h countdown, in a box before New, a click opens
  Consumers by tokens under it, and the footer has the free RAM and CPU alone. With two providers and the sidebar open the
  agent's header still fits.
- [ ] (arcterm) **New agent in the guides: four pictures still show the old dialog** (words only; a run takes no screenshot).
  The guides' text describes the project list and the task card, but `docs/guide/images/agent-launcher.png`,
  `getting-started-new-dialog.png`, `orchestrator-new-orchestrate.png` and `plan-launcher-preview.png` are the old
  three-column dialog. Retake them on the dev app (New agent on Claude Code with a task; New run on Orchestrate, from a goal
  and from a plan file), and reword the alt text of the last three, which still describes the old pictures.
- [ ] (arcterm) **A long message between two Claude sessions scrolls in its own box** (`narrationtimeline.tsx`
  `PeerMessageRow`; the `chat-peer-messages` scenario has only short texts). In an agent's Chat, ask it to send a chat in
  Claude Desktop a message of 15 lines or more, and have Desktop answer: the "To" and "From" rows each show the text in
  a box about four lines high that scrolls to the last line, and Chat itself keeps its place. (ad46fd9e0)
- [ ] (arcterm) **The window drags by the agent header and by the empty bar** (`app-bar.tsx` `data-tauri-drag-region="deep"`
  on `data-bar-header-slot` itself since 2026-12-17: a bare one there stopped every press on the header; no scenario can
  press and drag a native window). On a Mac and on Windows, with an agent open on the
  Agent surface: press on its name, then on the empty stretch of the bar between the header's right side and New, and
  drag: the window moves each time. A press on ⋯, on an option of the view switch, on Ship or on any other button acts
  and starts no drag; a double-click on the empty bar maximizes the window. With a split open (no header in the bar) the
  empty bar drags too.
- [ ] (arcterm) **The Mac bar keeps the window lights' room and its left part's width** (`app-bar.tsx`, `barheader.ts`
  `barSidebarPx`; no Mac build compiled this). On a Mac: the lights sit clear of the logo and the project box; with the
  sidebar open the bar's left part is as wide as the nav rail plus the Agent list and its right border lines up with the
  sidebar's; a long project name ends in an ellipsis and the two buttons after it stay whole; the header starts 20px
  after that border; in macOS fullscreen (lights hidden) the logo moves back to 16px from the edge.
- [ ] (arcterm) **Scenarios whose reads of the agent header changed and that the Final does not run** (the Final runs
  `agent-header-redesign`, `app-bar-narrow`, `initiative-link`, `pair-header`, `rail-tabs-split` and `agent-chat`; these were
  edited against the new DOM in an Arc run that ran no CDP). Run `task verify:ui -- canvas-swap proto-chips proto-pane
  doc-review-mode rail-initiative-tab chunk-priority-rail agent-start-failed boards-split chat-judge-reply code-peek
  remote-hand worker-capacity consumers-popover jobqueue-chip overlays-frost-jarvis` and expect every step green.
  `proto-chips` and `proto-pane` are unedited: they reach the view switch through `clickCanvasSwap`, which now finds the
  option by `data-view-option`, as does `canvas-swap`. `worker-capacity`, `consumers-popover` and `jobqueue-chip` now set
  a window below 1536 CSS px first, where the bar still holds the 5h figure and the warning chip; the footer's own
  figures are read by `app-bar-narrow`.
- [ ] (arcterm) **An initiative's count leaves deferred chunks out of done** (`initiativepopovermodel.ts`
  `popoverProgress`; unit tests only). Focus an agent on "Calmer work lines in Chat: bugs left after run 0b3a8217" and
  open the rail's Initiative tab: the count reads `10/17 · 6 deferred` (not 16/17), and the header's ◇ chip reads
  `10/17`.
- [ ] (arcterm) **A file window follows arcterm's zoom** (`chrome.ts` `followZoom`; a unit test, and the `file-window`
  scenario checks only the zoom at open). Open a markdown file in a new window, then press Ctrl+= twice in the main
  window: the file window grows to match (at once, or when you click it). On a Mac, the same with ⌘=. Its Preview shows
  the outline dashes on the right edge and keeps the text to a centred column when maximized.
- [ ] (arcterm) **A project's display name everywhere** (`projectsstore.ts` `useProjectLabel`, `projectnametext.tsx`,
  `projectlabel.ts` `channelProjectShown`; unit tests, and the `project-groups` scenario for the New agent dialog only).
  With `My_Software_Engineer_Resume` labelled `resume`, focus an agent there: the header's folder line and the rail's
  facts and Changes line read `resume`. Then look at the same project in Jarvis (a run's sheet and peek, an initiative
  peek, session ideas), Setup › Memory and Context, Settings › Agents (its Claude account), Code's project picker, a
  Library board row and the Tools form's folder list: each reads `resume`, never the folder key.
- [ ] (arcterm) **A very large branch lists first, then counts** (`railbranchcounts.ts`, `pkg/gitinfo/branchcounts.go`; unit
  tests and the `rail-changes-commits` scenario on a two-file branch, the reads alone timed on the large one). In a SIEM
  worktree open Changes, choose Branch vs origin/BD-v2.5.19: 15,435 files show with "counting lines…", and within a
  minute the bar shows about +1.48M −1.37M. Come back to the window: the counts stay, with no new wait. Then on Session
  rest the pointer on a commit for a moment and click: its files are there at once, the whole message above them.
- [ ] (arcterm) **Chat shows no permission mode** (`chatfooter.tsx`, `tuiscreen.ts`; unit tests only, the `agent-chat` and
  `chat-redesign` scenarios were updated but not run). Open a Claude agent in Auto, then press Shift+Tab in its terminal
  through Manual, Accept edits and Plan: the line under the message box shows ENG, the model with its effort and the
  context ring, with no mode and no gap. Run `/effort high` in the terminal: the effort beside the model still follows.
- [ ] (arcterm) **A renamed project's folder shows its new name** (`projectsstore.ts` `projectLabelsAtom`,
  `agentsidebarmodel.ts` `projectLabel`, `agenttree.tsx` FolderRow; unit tests only, the `project-groups` scenario's
  projects have no agent, so no folder). Give a project with a sleeping agent a display name in the project switcher
  (My_Software_Engineer_Resume → resume): its folder in the By project sidebar reads "resume" at once, without a reload;
  in No grouping its rows read "resume" beside them; the folded sidebar's peek card names the group "resume". Clear
  the name and the key comes back.
- [ ] (arcterm) **The Sidebar panel's Auto sort row folds in and out** (`railmodebutton.tsx`, `springFoldHeight`; the CDP
  scenario `rail-mode` checks the end states only). Open the app bar's sliders icon: pick None, then Work, quickly twice.
  The Auto sort row should fold away and back on the spring with the panel's height following, never jumping and never
  left half-open.
- [ ] (arcterm) **Ctrl+Shift+T opens the closed agent's tab at once** (`cockpit-actions.ts` `reopenSession`; unit tests only).
  Close an idle Claude agent, then press Ctrl+Shift+T right away: its tab should open asleep with its Chat whole, with no
  half-second wait, and read as asleep since the close. Try it once more within a second of the close, while the old tab
  is still closing.
- [ ] (arcterm) **A conductor's count line opens and folds on the tree's reveal** (`agenttree.tsx` `ParentRow`, the
  `AnimatePresence` over `ConductorCount`, `composerReveal`; the CDP scenario `conductor-tree` steps 1 and 8 check the
  end states, written in an Arc run that ran no CDP, so the motion was never watched). In the Agent tree with a
  conductor on the roster, reload the app: when its summary loads, the count line (`2/6 chunks`) opens under the runs
  chip with the rows below sliding down with it, not from under it. Give that conductor's tab a kickoff brainstorm and
  press Hand off: the brainstorm's line leaves the second line and the count line opens under it the same way. A
  kickoff opening on a conductor folds the count line shut. Under reduced motion each of these happens at once.
