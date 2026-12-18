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

Older parts: [part 18](hand-checks-18.md) · [part 17](hand-checks-17.md) · [part 16](hand-checks-16.md) · [part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) ·
[part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2026-12-18
- [ ] (arcterm) **An orchestrator run's Claude lead works at your default effort again** (`RunAgentOptions` in
  `pkg/jarvis/runexec.go`, initiative 20af3592 chunk 22; unit tests only). Start an orchestrator run with a Claude
  Code lead and no `--reasoning`: the lead's Chat shows your default effort on its turns (high for Opus 5.5 here), not
  xhigh. Start one with `--reasoning xhigh`: its turns show xhigh, also after you close the lead's tab mid-run and
  resume it.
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
- [ ] (arcterm) **The Boards header stays in view under a long Decided list** (`railbrainstormpane.tsx` `Fold`; the
  `brainstorm-mode` scenario opens the folds but has no list long enough to scroll). In an agent's Brainstorm tab with three
  or more answered questions, open "Decided so far" and scroll it: its header holds the top of the list and "Boards" holds
  the bottom. Open Boards too and scroll down: the Boards header holds the top. Nothing shows through either header.
  Drop this line if the decided-in-rail redesign lands first.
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
