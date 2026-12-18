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

Older parts: [part 17](hand-checks-17.md) · [part 16](hand-checks-16.md) · [part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) ·
[part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2026-12-18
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

## 2026-12-16
- [ ] (arcterm) **Sprout steps on his own again** (`onscreen.ts` `followOnScreen`, `petview.tsx`; unit tests only, the CDP run
  has no app for it). Settings → Jarvis → Form → Character, with an agent's terminal on Agent: Sprout walks along the
  window's bottom edge by himself (a cell every 125 ms, walk1 and walk2 alternating), and off the terminal to the clear
  end at the left; he rests there, turns, walks again. Before this he sat still after boot, moving one cell each time
  something else changed (since 2026-12-10, the on-screen gate). Also fold to Sprout and unfold: he walks on.
- [ ] (arcterm) **The warning chip folds on the spring, and the window ends cleanly with no footer** (`compactalertchip.tsx`,
  `app-bar.tsx`, the 2026-12-16 compact-cockpit-2 spec; the CDP scenarios check the end states, never the motion). Make the window
  1240px wide (the chip and the missing footer are a narrow window's, under 1536 CSS px). Lower the free RAM (a stub, or a heavy build) until the warning chip shows, then let it clear:
  the chip folds in and out on the spring, and New and Sidecar slide aside rather than jump. Then walk
  every surface (Cockpit in Cards and Office, Jarvis, Agent, Usage, Library, Code, Diff, Setup, Settings): the window's
  bottom edge reads cleanly, with no footer strip, no gap and nothing cut off, and Sprout walks that bottom edge.
- [ ] (arcterm) **New agent's Christmas hats sit right on the route buttons** (`launchermodal.tsx`: the agent chips'
  marks and the footer's Quick run, Orchestrate, Tool and Council buttons; the `christmas-theme` step 8c checks only
  that each carries a hat, not where it sits). With the Christmas decor on, open New agent: each agent chip's mark
  wears the hat as the nav rail's icons do, and each footer route wears a small one on its top-left corner, clear of
  its label and not cut off by the footer's edge, at the default width and at 640px.
- [ ] (arcterm) **A long "Worked for" line opens with only the rows near the view moving** (`chatfoldrun.ts` `moveFolds`,
  `chatfoldmotion.ts` `foldChoices`, `chatconversation.tsx` `Arriving`; chat-calm-work steps 10 and 11 check the end
  states and sample every frame, the feel nobody watched). In a long finished turn (dozens of tool lines), scroll the
  "Worked for …" line to near the top of the view and press it: the first rows under it spring open from nothing, one
  after another within the screen, and the answer under them slides down once; no row flashes in under the line and
  slides away, and the line stays where it was. Press it again: the rows in view fold up and the answer slides back,
  the rest are gone at once. Go to the end of Chat (the pill, or scroll down) and press the line there: the rows nearest
  the answer open and the answer stays at the bottom of the view; the rows far above are drawn with no motion, out of
  sight. Press the line twice quickly while it opens: the rows go on from where they were and fold, and no hidden row
  appears. Scroll down while it opens: the rows still opening finish, and what was waiting is drawn below the view with
  no flash.
- [ ] (arcterm) **Show earlier leaves the end of a long Chat still** (`chatarrival.ts` `drawnStill`,
  `chatconversation.tsx`, `chathold.ts`; positions checked in CDP by chat-switch-back, motion not traced; 5e5f24d7b,
  d4302db4c). In a long Chat read to the end, scroll to the top and press Show earlier a few times, then scroll back
  down: the rows at the end did not open again on the spring. A turn that ends afterwards still opens on the spring.
  Open a "Worked" stretch in the top turn and press Show earlier: the stretch stays open on its turn, and the turn stays
  where it was. Watch the stretch on the press: it does not fold or open again, even while it is still springing open.
  Scroll a little while the earlier lines are read: the view is not pulled back to where it stood at the press.
- [ ] (arcterm) **Selecting text in Chat copies it** (`chatquotemenu.tsx` copy on select; commit "feat(chat): selecting text copies it"; the
  `chat-quote` scenario's step 3d stubs the clipboard). In an agent's Chat, drag over a passage, then paste it in
  another app: it is the passage, and the selection bar's Copy shows its check for a moment. A right-click on the
  selection does not copy it again.
- [ ] (arcterm) **Rows written while away land at once on the return** (`railtranscript.tsx` `useTranscriptWindow`'s
  `live`, `chatpane.tsx` `streaming`; commit 228f8e890; no scenario step watches the motion). With an agent's Chat open
  on the Agent surface, go to another surface (Cockpit) while the agent ends one or two turns, then come back: the rows
  written while you were away appear at once, with no spring or slide-in. Chat opens under the "N new turns" rule over
  the first of those turns, and the view does not move again after.
- [ ] (arcterm) **A fix round's Final runs what failed first** (`final-verify.mjs`, `verify.mjs` ARC_VERIFY_FIRST,
  `final.go` ARC_FINAL_PREV; unit tests only, no live Final ran the new path, and wavesrv needs a build). In a run
  whose Final failed one scenario, let the fix round's Final run: its `final.txt` says "failed last round, run first:
  <name>"; if it fails again the other scenarios read "not reached … failed again" and the round fails in about a
  minute after boot; if it passes, every other scenario runs too. A Final whose app never lists its page comes back
  unverified, not with the last round's failure. Commits 5b28cc18d, 3ea76fc39.
- [ ] (arcterm) **Focus read: free wheel and a reading band** (`chatfocusreadview.ts`, `focusreadpill.tsx`
  FocusReadBand, branch `fix/focus-read-free-wheel`). Turn on Focus read (Alt+R) in a long Chat and spin the wheel: the
  page scrolls at normal speed, the lit blocks change as they pass the band, and nothing snaps when you stop. The gutter
  shows a bar with a cap at each end: drag the bottom cap down and more blocks light; drag the top cap and the bottom
  stays; drag the middle and the band moves whole. The caps are easy to grab; the bar does not flicker while dragging.
  Same in a markdown Preview with Focus read on.
- [ ] (arcterm) **Folded Agent list keeps By work's blocks** (`treepeekmodel.ts` peekGroups, `treepeek.tsx`): in By
  work, fold the Agent list and hover its strip. The card names each block (pinned agents first with no name, Boards,
  Other, Terminals last); a nested block's name steps in; the strip leaves a gap between blocks. Fold a block in the
  tree: the card shows it as a › header with its count, and a click unfolds it. By project and No grouping look as
  before (No grouping gains a Boards and a Terminals header).
- [ ] (arcterm) **Copy id is out of More** (`agenttree.tsx` agentRowMenuItems / bubbleMenuItems, `agentrowmodel.ts`):
  right-click an agent in the tree, a board bubble and a rail row. Copy id with its short id shows right above More;
  More holds Duplicate (tree only), Copy name and Delete. Press Copy id and paste: the bare 8-char id.
- [ ] (arcterm) **A finished Chat turn folds and opens on the spring** (`chatconversation.tsx` with `chatfold.ts`,
  `workedline.tsx`; the `chat-calm-work` scenario reads the end states and that no node is redrawn, but nobody watched
  the motion). Watch an agent's Chat while its turn ends: the step lines and short updates close up into one "Worked
  for …" line with no jump of the answer under it, and the file card arrives softly under the answer. Click the line:
  the updates and step lines open in order, a little muted, with no flicker, and a second click closes them again;
  the same on a turn cut by a question card (a line before the card, a line after it). Press the line again mid-motion:
  it settles on the state you pressed, with no jump.
- [ ] (arcterm) **Chat text has more room** (`CHAT_PROSE` line 1.65, no `-0.01em` tracking on the conversation or the
  pending bubble; not seen in the app). Open a Chat with a long Vietnamese reply at Ctrl+ zoom: accents no longer
  touch the line above, and a message you send lands with no jump when its bubble turns into the transcript row.
- [ ] (arcterm) **A Final whose window is covered keeps drawing, or stops fast** (`final-verify.mjs` occlusion flags and
  `ARC_KEEP_PAGE_SHOWN`, `verify.mjs` frame probe in `drawrate.mjs`; unit tests only). Run an engine Final and, once its
  dev app window opens, minimize it, then cover it with another window. Each scenario still takes seconds, and the log
  says `the page draws ~60 frames a second`. If it ever says under 10, the Final ends within a minute with the reason
  `the Final app's page stopped drawing`, and its shots.json lists the scenarios not reached.
- [ ] (arcterm) **A folded By project folder keeps its live rows** (`railblocks.ts` `foldedFolderRows`, unit tests
  only). In By project, pin one agent, start one working, leave one idle, and fold the folder: the pinned and the
  working agent stay under the folder's row, the idle one, the divider and the terminals fold away. When the working
  one goes idle (and you read it) it folds away too. Fold and open again: the kept rows do not flash or jump.
- [ ] (arcterm) **Delete under More, and a submenu near the window's bottom** (`agentmoremenu.tsx`, `contextmenu.tsx`
  `submenuTop`; `tree-multi-close` step 4b saw More open with Duplicate and the two copies, but no fixture agent has a
  transcript, so no Delete showed, and its menu was not near the bottom). Right-click a Claude agent low in a full
  sidebar and open More: it moves up to fit, with a red Delete `to trash` last. The header's … menu has More › Delete.
- [ ] (arcterm) **A background task's quick view folds its whole command open** (`backgroundtaskpeek.tsx` title
  button, `springFoldHeight`). Open a detached command's row with a long command (an `ssh -N -o …` tunnel) and click
  its title: the full command slides open under the header, wrapped, and you can select it. Click again: it slides shut.
  Press twice fast: it ends folded, with no box stuck half-way. On a Monitor with a `$ …` line, that line folds away
  as the full one opens.
- [ ] (arcterm) **An answered brainstorm question's ✓ row opens in Chat** (`ChatBrainstormAnswered`, `DoneRow`
  kind `answer`). In a Chat with a live brainstorm, click a "✓ Question N · … You picked" row: the question and every
  option slide open under it on the spring (the picked one ✓ and bold, Agent's pick marked), the caret turns; click
  again and it folds. Click twice fast: it ends open or closed, never half. At a narrow Chat (under 360px) "You
  picked" goes and the caret stays at the right end.
- [ ] (arcterm) **The Brainstorm tab folds Decided so far while the design is open** (`railbrainstormpane.tsx`
  `decidedOverDesign`). With a question in the rail's Brainstorm tab, press Open the design: the tab's Decided so far
  folds shut (the design's column shows the list). Close the design: it opens again. Opening it by hand while the
  design is open works, and does not change how it is over Chat.
- [ ] (arcterm) **A pinned app opens in the agent's right panel** (`railappopen.ts`, `AppView` in `appsurface.tsx`,
  the App tab in `agentrailpanel.tsx`). With an agent focused and its panel folded, click a pinned app on the nav rail:
  the panel slides open on the App tab, and the page rides the slide with no gap or jump; the tab's icon fades in.
  Drag the panel to its narrowest (360px): the header's name truncates, every button stays in view. Click the pin
  twice fast, and click it during the slide: the panel ends open once, the page over it. From a terminal the pin still
  opens full size.
- [ ] (arcterm) **Project switcher: the edit form's fold** (`projectdisplayedit.tsx`; scenario `project-groups` checks
  the end states, the motion was not traced). Open the app-bar project switcher, hover a project, press the pencil: the
  row turns into a name box at the same height and the group box folds open under it on the spring, not in one frame.
  Esc folds it away the same way. Press the pencil on a second row while the first is open: one folds shut as the
  other opens, and nothing is left half open.
- [ ] (arcterm) **A new file's diff in the File tab has no green** (`filetabdiff.tsx` `newFile`,
  `[data-diff-new-file]` in `tailwindsetup.css`). Open an untracked `.md` in an agent's File tab and switch to Diff:
  no green bands, no `+` signs, no `1 —` row on top. Then a modified file still shows its green and red as before.

## 2026-12-15
- [ ] (arcterm) **Every board reads in Shantell Sans** (`excalidrawfonts.ts` `CLEAN_FACE_FILE`, `boardmodel.ts`
  `withReadableFont`, `boardcanvas.tsx` `currentItemFontFamily`). The `board-clean-look` run of 2026-12-16 showed the
  clean text in Shantell Sans, inside its cards with the Vietnamese marks whole, and a hand-drawn landing in Nunito.
  Still to see by hand: double-click a clean text to edit it and the words do not jump. Open an old hand-drawn board in
  English only: its text turns to Shantell Sans as it opens, every label still inside its box. Add a text by hand: it
  starts in Shantell Sans.
- [ ] (arcterm) **Ask the `thesis-status` board again, as a lane board, and judge it against the claude.ai whiteboard**
  (the build did not redraw it: that takes your board and a real drawer turn, and every check so far used a stubbed
  drawer; spec §9). In an agent on that project, ask for the thesis experiments' status as a lane board with each
  card's kind. It should come back as one clean drawing: a one-line summary over it, lanes in a grid, a bold status line
  on each card, at most four colors that each mean something, and Vietnamese words whole in a plain font. Put it beside
  the whiteboard you drew on claude.ai and say what still reads worse. Then ask for an answer box under a question, type
  a number in it and press Enter: the agent's Chat shows the answer chip and the agent replies, and `wsh board set-text
  --kind done <id> "Xong"` on a waiting card changes its word and its color.
- [ ] (arcterm) **A commit row's selection and its chip in the Changes tab** (`railcommitssection.tsx`,
  `CommitChip` in `agentdetailsrail.tsx`; the `rail-changes-commits` and `rail-changes-review` scenarios read the chip,
  the selected row and the list in the DOM, but nobody watched the motion). On an agent's Changes tab with commits, click
  a commit row: the row should take its fill and its sha the brighter ink, the chip "Only <sha> · N files · Show all M"
  should appear over the list, and the list should swap to that commit's files with no jump of the rail's scroll box. A
  second click on the row, or Show all, should drop the chip and bring the range's list back. Click another commit: the
  chip and list change in place.
- [ ] (arcterm) **The row's arrow shows on hover and focus, and on the selected row** (`data-rail-commit-diff` in
  `railcommitssection.tsx`; no scenario hovers). Point at a commit row: a small arrow should take the place of its age at
  the right end, and a click there should open the Diff surface on that commit. Tab onto the row: the arrow shows too.
  Select the row and move the pointer away: the arrow stays.
- [ ] (arcterm) **The Reviewed tick on a file's header** (`ReviewBox` in `changedfilelist.tsx`, `FileHeader` in
  `railchangespane.tsx`; the `rail-changes-review` scenario clicks it and reads its state, nobody watched it). Tick a
  file in the Changes tab: the box should fill with its check at once and the "N/M reviewed" count should step up; a click
  again unticks it. Let the agent change the ticked file: the tick should go dashed (stale) with the title "Changed since
  you reviewed it", and the count should drop. The tick should sit last in the header row, after Open in Code, in the
  closed list and on an open file's sticky header alike.
- [ ] (arcterm) **The + on a line number and the card opening under the line** (`diffrow.tsx`, `railcommentlayer.tsx`;
  the `rail-changes-review` scenario hovers, clicks and drags with CDP input, but no step watched the motion or a real
  pointer's hover). In an open file of the Changes tab, point at a line number: a + should show over it and go when the
  pointer leaves. Click it: the draft card should open under that line with its field focused and the tab scrolled to
  show it; Add comment (or Ctrl+Enter) should turn it into a pending card in place, Esc should close the draft. Drag from
  one + over other numbers: the rows should wear the accent bar while the button is down. Select rows' text and press
  `m`: the draft opens under the last row. The comment count should show on the file's header and the Send bar at the
  tab's foot. Open Commit…: the Send bar should give the foot to the commit box and return on Cancel.
- [ ] (arcterm) **What's new picture for "Line comments in the agent panel's Changes tab"** (`CHANGELOG.md`, Unreleased,
  `<!-- shot: none -->`; `whatsnew.test.ts` fails a `shot:` naming a picture only the Final scenario would make, so the
  line ships without one). With the dev app on the `rail-changes-review` fixture (a file with a card open and a pending
  note under a line), run `node scripts/whatsnew-shot.mjs rail-changes-review`, then replace `shot: none` on that line
  with the comment it prints.
- [ ] (arcterm) **A real `/btw` asked mid-turn is answered by the session fork in the Ask tab** (the arc mod's
  `answerSide` + `wsh sidechat end`, wavesrv's `pkg/sidechat`; Go and mod tests only, the whole path never ran end to
  end; the `btw-side-chat` scenario uses a fake). In Chat, give a Claude agent a request that takes a while, and while
  it works send `/btw <an unrelated question>`: the rail opens on Ask with the question at the end of the scroll, wearing `/btw`, then the
  answer, and the head reads "session fork". The answer is about the question alone, with no draft of the running
  request and no "two questions" opening (the check that `btwPrompt` used to carry, commit 24ece2d5b). Nothing is typed
  into the agent's terminal and the agent's turn goes on. Ask a follow-up in the box: it answers in the same chat from
  the fork too. A `/btw` on an agent that has not finished a turn yet falls back to sonnet, and the head's tooltip says why.
- [ ] (arcterm) **A `/btw` to a sleeping agent is answered by sonnet and does not wake it** (`useAgentSend`'s /btw
  branch runs before the sleeping branches; `btw-side-chat` step 7 uses a fake). Let an idle Claude agent fall asleep
  (it sleeps after your idle time), send `/btw <question>` from its Chat: the Ask tab opens with the answer, the head reads "sonnet",
  hovering it says the agent is asleep and was not woken, and the agent's row still shows its moon (no process starts,
  RAM does not come back).
- [ ] (arcterm) **"Ask the whole session" on a real sleeping Claude agent** (`pkg/sidechat/resumed.go`, a headless
  `claude -p --resume <session> --fork-session`; unit tests with a stub only). Under the sonnet answer of a sleeping
  agent, press **Ask the whole session**: the same question is asked again in the same chat, answered as "resumed
  session" from the agent's whole conversation (name something only an old turn said), the agent stays asleep, and no
  new session file appears beside its own in `~/.claude/projects`.
- [ ] (arcterm) **The side chat's box grows on the spring, and its tabs open and close on it** (`railaskpane.tsx`,
  `railasktabs.tsx`; nobody watched them move). In the Ask tab press Shift+Enter several times: the box grows line by line
  without a jump, stops at about seven lines and scrolls, and the last answer stays in view above it. Delete the lines,
  then send a long question: it shrinks back to one line. Press `+`: the new tab widens in from nothing. Press `+` and × fast
  several times: no tab is left half-wide. Close a tab in the middle: its neighbours slide over, with no jump.
- [ ] (arcterm) **The link in Chat and the head's label, in motion** (`BtwLink` in `chatconversation.tsx`,
  `railaskpane.tsx`; the `btw-side-chat` and `rail-ask-side-chat` scenarios check end states only). Send a `/btw` in
  Chat: the one-line link opens under the last message on the spring (it does not jump the conversation) and keeps the
  live turn open while the agent works. Press it from another rail tab: the rail goes to Ask with that chat's tab shown,
  the caret in the box once the answer is in. A new /btw opens its own tab; a follow-up goes into the chat shown; a
  passage staged with `a` waits in the New side chat tab and
  stays staged when a link in Chat is pressed. When a fork cannot answer and sonnet takes over, or a follow-up is answered by another engine, the head's
  label changes in place (from "session fork" to "sonnet") with no jump in the feed; an earlier answer gains its small
  engine label, and "Ask the whole session" opens under a sleeping agent's sonnet answer and closes when the chat goes on.
- [ ] (arcterm) **From your sessions: groups open and fold on the spring, and Jarvis opens without a freeze**
  (`IdeaGroup`, `GroupRows` in `sessionideasregion.tsx`; unit tests and the typecheck only, scenario
  `sessionideas-brief` steps 1 and 15 were written but not run, and no motion was watched). With your real ideas in
  review, leave Jarvis and open it: no long pause, and the region shows one folded row per project, newest first. Click
  a project: its chevron turns and its first 20 ideas open on the spring; Show 20 more springs the next 20 in one by
  one. Keep or Drop one: its row folds away and the next idea opens at the bottom. Leave Jarvis and come back: the
  project is open again, at 20. Click its head: the group folds on the spring.
- [ ] (arcterm) **Listen is an icon in the row of buttons under a study reply** (`ListenSlot` in `chatstudyview.tsx`,
  `BubbleCopy` in `chatconversation.tsx`; not run in the app, and `study-chat` steps 6, 7 and 17 not run). With English
  study on, point at a reply: a speaker icon ends the row after ⚖, and no Listen line sits under the reply. Click it:
  the icon turns to a square and the row stays shown when the pointer leaves; click again to stop. A reply with text
  in several parts has one icon, under its last part. Run `task verify:ui -- study-chat` for the What's new shot too.
- [ ] (arcterm) **An Agent list row's checkbox shows only on the row's left end** (`PickSlot` in `agenttree.tsx`;
  not run in the app). Point at an agent row's name: the status mark stays and no checkbox shows. Point at the row's
  left end: the checkbox shows on a tinted square, and a click there picks the row. In select mode every row shows it.
- [ ] (arcterm) **The Agent list button's panel icon sits centered** (`railmodebutton.tsx`; not run in the app). On
  Agent, Tab to the panel icon and then the sliders right of the project filter: the focus ring and hover sit evenly
  around each icon.
- [ ] (arcterm) **Chat keeps the Confirm the design card with the rail on Brainstorm** (`railPointerLine` in
  `chatbrainstorm.ts`; unit tests only, scenarios `chat-brainstorm-review` 1c and `brainstorm-rail-chat` 4 were updated
  but not run). Finish a brainstorm's design with the rail on its Brainstorm tab: Chat should show the Confirm card, not
  "The design is done: review it from the Brainstorm tab". An open question still shows only the pointer line.
- [ ] (arcterm) **Diff says a slow read failed, never "This folder isn't a Git repository"** (`gitinfo.HistoryLog`
  `faultFailure`, `diffBody`'s `listFailed`, `GitChangesCommand` at 15 s in `filesstore.ts`; unit tests only, a slow
  disk was not staged). While D: is busy (a big `git log` or a build), open Diff on an agent in a large repo: you should
  see the loading state, then the list, or "Couldn't read this repository" with a Retry. Never the not-a-repo panel.
- [ ] (arcterm) **Jarvis's panel rises from the corner hologram again** (`petview.tsx`, undoing dbbf8877b; nobody
  watched it open). With Jarvis as the hologram and no board on screen, click the hologram: the panel should open just
  above it, growing from its bottom right corner, and be whole on screen. Hide Jarvis and open the panel with its chord:
  same place. Open a board: the panel opens from Jarvis's button in the rail or app bar.
- [ ] (arcterm) **The marks on new shapes wait until the view is still for about 0.4 s** (`boardcanvas.tsx`
  `MARKS_STILL_MS`; the `board-new-shapes` scenario presses chips and History rows, but no step pans by hand, and nobody
  watched the wait). Let the drawer add a shape to a drawing you are not looking at, then pan or zoom by hand onto that
  drawing and stop: the blink should start about 0.4 s after the view comes to rest, not during the pan. Keep panning
  across it without stopping: nothing should blink until you stop.
- [ ] (arcterm) **The marks on new shapes blink, then fade in an outline and tags, and fade out when you press or scroll**
  (`boardpointerglow.tsx` mark layer; the `board-new-shapes` scenario finds the outlines, tags and blink in the DOM, but
  nobody watched the motion, and a test app has no reduced-motion setting). Open a drawing with an unread dot after the
  drawer added a shape and changed another: once the view is still, the marked shapes should blink twice in the
  accent (the click flash's look), and as the blink ends a quieter outline should fade in around each, with a "New" or
  "Changed" tag sitting on its top-left corner at any zoom (zoom out and in to see it stay the same size). A wheel, a
  press or a key on the canvas should fade the outlines and tags out together, not pop them. With the system's reduced
  motion on, the outlines and tags should show at once with no blink.
- [ ] (arcterm) **A long reply's sections stand apart outside Chat** (`remarksectiontitle.ts`, MarkdownMessage
  `sections`; Chat is the `chat-sections` scenario, the other places were not opened). Find a reply with a `**Checks**`
  line or a `##` heading in each: a council seat's message and the Summary's final proposal, a pair's relay row, the
  rail's side chat answer, the compact transcript, an agent card's feed and the Jarvis lead's transcript. Each title has
  clear space above it (20px), the first line of a reply none; a memory card or a plan preview keeps its tight gaps.
  While a reply streams in, a bold line drops into place once its closing `**` arrives (no motion, by design).
- [ ] (arcterm) **A markdown Preview's right-click menu and Ctrl+A** (`mddoc.tsx`, `mddoccore.tsx`, branch
  `feat/md-select-menu`; typecheck and lint only, the `md-comments`, `file-quote`, `board-panel` and `file-window`
  scenarios were updated but stopped before they ran). On an agent showing Chat, open a markdown file in its File tab
  and select a phrase: nothing floats over it. Right-click the selection: a menu of Comment (c), Quote in chat (q) and
  Copy; each does what it says. Right-click off the selection: no menu. Click the Preview, press Ctrl+A: only the
  document is selected, not the tray or the rail; with a comment card in it, Ctrl+C pastes the document without the
  card's note.
- [ ] (arcterm) **The card of a turn's files in Chat** (`chatturnfiles.tsx`, `turnfilecard.ts`; the `chat-calm-work` and
  `agent-chat` scenarios read its rows and a row's click, not these two). On a finished turn that changed six files or
  more, press "N more files": the rest open on the spring inside the card with no jump of the rows above, and Show fewer
  closes them. Press Open Diff: the Diff opens on that agent's working tree.
- [ ] (arcterm) **Opened lines in the Changes tab while the agent works** (`railfolds.ts`, `openChangesFold`; unit tests
  only for this case). Open "N unmodified lines" in a file, then let the agent edit that file: after its turn the lines are
  folded again and the diff is the new one. Edit a file on disk and click a bar before the tab reads again: the bar says
  the file no longer matches, the diff is read again, and a second click opens the lines.
- [ ] (arcterm) **A real agent that hears Save for later, stops, and sleeps** (`saveForLater` in `brainstormsend.ts`,
  `saveHandoffPlan` in `chatpane.tsx`, `agentssleepaftersave` in the server; the `save-design-approve` and
  `save-design-handoff` scenarios record the page's `agentprompt`, `answeragent` and sleep calls and never forward them,
  and the server's sleep is covered by unit tests with a fake clock only). With Sleep idle agents on, run a brainstorm to
  an approved design in a real Claude agent and press Save for later on the Approve card: the agent writes nothing and
  starts nothing, answers with one short line, goes idle, and falls asleep about 15 seconds after that turn ends (a row
  in the tree reads asleep). Write to it: it wakes. Do the same on a plan's handoff card (the agent hears the saved
  answer, stops, sleeps). Press Undo before the 15 seconds pass: it stays awake. With Sleep idle agents off the agent
  stops and stays awake.
