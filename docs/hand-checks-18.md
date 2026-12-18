# Waiting on a hand check, part 18

Older lines of `docs/hand-checks.md`, moved here when it grew past its size; the rules and the list of parts
are in that file. Tick a line here when it holds, then remove it; a part left empty is deleted.

## 2026-12-16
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
