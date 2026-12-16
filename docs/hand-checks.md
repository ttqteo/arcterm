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

## 2026-12-16
- [ ] (arcterm) **A calmer app bar in a narrow window** (`app-bar.tsx`, `compactalertchip.tsx`, `compactalert.ts`;
  the CDP scenario `app-bar-narrow` checks the end states, written in an Arc run that ran no CDP, so never run yet).
  In a window under 1536 CSS px (about 1690px at the 1.1 zoom), the Jobs chip and the usage button are gone and nothing
  stands in while all is well. Let a heavy job wait past 5 minutes (or free RAM drop under 512 MB): "▲ Jobs waiting 6m"
  folds open left of New on the spring, New and Sidecar sliding aside rather than jumping; once the job starts it folds
  shut the same way. Drag the window's edge across 1536 with the chip up: the chips and the warning swap at once, with no
  fold. Ctrl+P, Usage & RAM and Jobs open their panels under the bar's right end. With either panel open from its chip in
  a wide window, narrow the window past 1536: the panel stays put instead of jumping to the top left.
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
  for …" line with no jump of the answer under it, and the file line arrives softly under the answer. Click the line:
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
- [ ] (arcterm) **Swap `shot: none` for the clean look's What's new picture** (the CHANGELOG line on clean status boards
  ends `<!-- big --> <!-- shot: none -->` because the run's workers run no CDP, so no task could commit a picture; step 1
  of the `board-clean-look` scenario takes it with `h.whatsnewShot("board-clean-look", { selector })` on the lane board,
  in the light theme). After the Final run, find `public/whatsnew/<version>-board-clean-look.webp` it wrote in its tree,
  open it (the lane board whole: five lanes in two rows, the cards' words readable), commit it, and replace `shot: none`
  on that line with `shot: <version>-board-clean-look.webp`.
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
  Agent, Tab to the panel icon right of the project filter: the focus ring and hover sit evenly around the icon.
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
