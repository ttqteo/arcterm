# Changelog

What changed in arcterm for the person using it, newest first. Internals (tests, specs, plans, build
scripts) stay in `git log`.

Add one line in the same commit as any change a user would notice, under `Added`, `Changed` or
`Fixed` in the top section. The top section stays `Unreleased` until its build: a build that bumps
the version dates it as that version and opens a new, empty `## Unreleased` above it
(`scripts/release-build.mjs`); commit that with the bump.

The lines decide the version: `task tauri:build BUMP=auto` makes a minor release when 200 lines, of any section, or 10
`<!-- big -->` lines landed since the last minor release, the patch releases since then included; with fewer it makes a
patch release, so each build has its own number, and with nothing Unreleased it builds without a bump. A major bump is
for a release that breaks something for the person (a feature removed, a config, `wsh` or hook contract changed without
migrating it) and is passed by hand. Each minor or major build tags its commit `v<version>`.

The app reads this file for What's new (the palette's About arcterm row). A line about something you can open may end
with `<!-- try: <id> -->`, the id of a global keybinding (`buildGlobalBindings` in
`frontend/app/store/keybindings/bindings.ts`, such as `go:usage` or `open-tool`): its note gets a Try it button that
runs it. `whatsnew.test.ts` fails on an id that is gone.

A new feature someone would open the app to try ends with `<!-- big -->` (either order beside a try comment): What's
new's Features view draws it as a card. At most 5 per release, and `whatsnew.test.ts` fails a release with more; a fix,
a tweak or a rename is never big.

A big line ends with `<!-- shot: <file> -->`, a picture of the feature in `public/whatsnew/` that its card shows above
the title, or with `<!-- shot: none -->` when there is nothing to picture (a `wsh` command, a behaviour): a feature
with a screen gets its picture, since a card without one is only text. Make the picture with the feature on screen
in the dev app: `node scripts/whatsnew-shot.mjs <topic> [--selector <css>]` writes a 2:1 WebP named
`<version>-<topic>.webp` and prints the comment (a scenario calls `h.whatsnewShot(topic, { selector })`).
`whatsnew.test.ts` fails a big line with neither (in Unreleased and from 1.9.0 on), a missing file, one over 120 KB,
and a picture given to a line that is not big.

## Unreleased

## 1.20.20 — 2027-01-03

### Added

- Send pictures and files to an agent on your other machine: paste them, drop them on its page, or pick them with `+`. They
  are copied to that machine first, up to 20 MB for a file you pick or drop from a folder and 3.5 MB for one you paste.
  Both machines need this version.
- Stop an agent on your other machine from its page: the Stop button or `Esc` while it works. Once it is idle, `Esc` leaves
  the page as before.
- When an agent on your other machine asks you something or finishes a turn, arcterm tells you as it does for the agents
  here, and a click opens its page. Nothing is said about the page you are looking at, or a machine you hid in the Sidebar
  panel.
- The page of an agent on your other machine has Chat's round ↓ (`Ctrl+↓`, `⌘↓` on a Mac) back to the newest message.
- Spotlight on Chat: its words turn white and everything around it fades, so you read the conversation alone. A part lights
  up again while the pointer is in it, and an agent that asks you something never fades. Turn it on with the lamp in Chat's
  top right corner, `Alt+Shift+R`, or Settings → Appearance → Chat. <!-- try: chat-spotlight -->

### Changed

- What you type to an agent on your other machine stays in its box when you open another agent or restart arcterm, and its
  row in the Agent list says `draft`. Typing with the focus out of the box goes into it, as in Chat.

### Fixed

- `Tab` on the page of an agent on your other machine puts the focus in its message box, as in Chat, after you scrolled or
  clicked in the conversation.

## 1.20.19 — 2027-01-02

### Added

- Pin a message in Chat, yours or Claude's, with the pin under it or from its right-click menu. The bar at the top of
  Chat counts the pinned ones: click the count to list them, go to one, or unpin it. They are kept with the conversation
  on this machine, after a restart too.
- On the page of an agent on your other machine, a message has Copy, Pin and when it was sent under it, and the bar at the
  top counts your prompts and your pinned messages and lists them. Pins made there stay on the machine you made them on.

### Changed

- The row under a message in Chat is shorter: Copy, Pin and Judge this reply stay, and Add to initiative…, Fork from here
  and Mark unread from here are in its new … menu.
- CPU, RAM and the plan's 5h and weekly figures are one box on the top bar, since a click on either of the old two opened
  the same panel. Consumers now starts with those four figures in full (what is free, arcterm's share, tokens used, when
  each window resets), and its list has CPU, RAM and the last 10 minutes' cost side by side. The figure you click is what
  the list is ranked by; click a column's name to rank it again. arcterm's own processes show their CPU too.

### Fixed

- The CPU in the app bar and in the Mac menu bar is one figure, the load over the last 5 seconds, and both change at the
  same moment. They were two one-second readings taken at different times, so they could stand far apart (57% and 32%).

## 1.20.18 — 2027-01-02

### Added

- On a Mac the menu bar shows how busy the CPU is beside the memory free (`38% · 1.1 GB`). Settings → General → CPU
  beside the icon turns it off.

### Changed

- In Jarvis, what waits on your other machine is one folded line under Waiting on you (`6 on your other machine`), and
  the waiting count, Jarvis's badge and the Dock's number leave it out.

### Fixed

- In Jarvis, a blocked chunk of an initiative on your other machine says which machine. 1.20.17 listed this, but it never
  reached the page.

## 1.20.17 — 2027-01-02

### Added

- A file in the folder of an agent on another machine can be downloaded: Download above the file saves a copy in this
  computer's Downloads, up to 10 MB, with Show in Finder or Show in Explorer beside it. That machine needs this version.

### Changed

- The Files tab of an agent on another machine shows what git ignores, dimmed, as this machine's does. An ignored folder
  is read only when you open it, so a `node_modules` costs nothing. That machine needs this version.
- A file path in the reply of an agent on another machine is a link when the file is in the agent's folder: it opens in
  the Files tab, at its line when the path names one.

### Fixed

- In Jarvis, a blocked chunk of an initiative that runs on your other machine says which machine, as its other rows do.

## 1.20.16 — 2027-01-01

### Changed

- A prompt sent to an agent on another machine behaves as one sent here: it is drawn the moment you press Enter, with one
  Working line until the turn ends. The page went through a spinner, "Sent · waiting for its answer", "Working…" and the
  name of each command; the command is now on hover. A send that fails puts the prompt back in the box.
- The menu bar icon and Sprout count only what is urgent on this machine: a question, a gate, a blocked task, a plan, a
  held land. What can wait is one line in the menu bar popover and sits below the urgent rows in Sprout's popup. An
  initiative that runs on your other machine is in neither; Jarvis still lists it, with that machine's name.
- The menu bar popover has a new layout: memory, storage, CPU and Claude's 5 hours in four tiles, with a bar of what
  arcterm holds of your RAM and your drive. A question is answered right there, by its button or the keys 1-9, and a gate
  or a failed task has its own button. Heavy jobs shows only while a job runs or waits, or the queue is paused.
- When memory is about to run out, the memory figure in the menu bar turns red. The red dot is gone, unless you hide the
  figure.

## 1.20.15 — 2027-01-01

### Changed

- The machine's CPU and RAM and the Jobs chip are on the top bar, left of the 5h quota, in any window from 1200 px wide.
  They were in the footer, which a 13-inch Mac screen is too narrow to show at the default zoom. RAM is now the percent
  in use (the GB are on hover), each figure turns amber on its own, and a click opens what uses the RAM or the queue.
- Consumers, the panel behind the CPU, RAM and 5h figures, is redrawn. A bar at its top splits the machine's RAM between
  arcterm, other apps and free. Below it one list, heaviest first, holds your agents, runs and arcterm's own processes,
  each with a bar for its RAM. Sleeping agents fold into one line that counts them by project, with Select all when open,
  which takes the place of the tick per project. On Windows and Mac alike an agent's actions are in its ⋯ menu.

### Fixed

- In Consumers a name that fits is no longer cut with "…", and a long command shows its program's name instead of the
  folders it sits in.

## 1.20.14 — 2027-01-01

### Changed

- Selecting text in a Doc review shows one small bar with Comment and Edit in place of two large buttons. When you select
  to the end of a paragraph it stands beside the last line, so it no longer covers the heading above.

### Fixed

- A Doc review draws the tables of a markdown or LaTeX file, where it showed only `[Table: …]`. A changed cell, row or
  column is marked in place, and an edit inside a table whose headers or caption stayed the same no longer reads as
  unchanged. A row takes a comment like a sentence does, and Code's preview of a `.tex` file draws its tables too.
- A Doc review says `source changed` beside a LaTeX figure or table when what changed is something it does not draw, such
  as the figure's file.
- A Doc review marks three edits it used to call unchanged: a link that points somewhere else (`link changed`, with both
  addresses when you hover it), a word that became bold, italic or code, and a LaTeX macro swapped for another. A macro
  with no argument now shows by its name, where the sentence had a hole.
- A Doc review keeps your place: coming back from the terminal, the PDF tab, another agent or another page opens it where
  you left it, and Whole file unfolds the document around the passage you are reading.
- A Chat left open on one agent for a long time no longer keeps every turn drawn, which took arcterm past 1 GB of RAM.
  While you are at its end it keeps the last 10 to 16 turns, and scrolling up draws the earlier ones again.

## 1.20.13 — 2027-01-01

### Added

- Another computer's agents in the Agent list show their pins and later marks, and you set or clear both from here. A
  pinned agent stands at the top of its project, asleep or not. Both computers need this version.
- A sleeping agent of another computer has a × on its row while you hover it, which closes it there after asking.

### Fixed

- Another computer's block counted unread turns and working agents that no row showed once you opened it, when they were
  in a folded project or under "Show more asleep". Those agents now stay in view, as this computer's do.
- An agent that waits on Claude Code's "Trust this folder?" prompt reads asking in the Agent list and counts in Needs
  you again. Newer Claude Code versions reworded the prompt, and a new or resumed agent waited there unseen.

## 1.20.12 — 2026-12-31

### Fixed

- An agent that changed files only through Bash or PowerShell showed no Files changed at all. Its panel now says its shell
  calls may have changed files, and opens every file changed since the session started.

## 1.20.11 — 2026-12-30

### Added

- The page of an agent on another machine shows Chat's TASK row where a background task's end started a new turn, so two
  answers in a row say why. The other machine needs this version too.

### Fixed

- The page of another machine's agent recovers when the connection drops for a moment: it reads again once that machine
  is heard from, offers Read again, and no longer says "It has not answered yet." after a read that failed.
- The page of an agent on another machine, and Quick look, keep every answer: when a background task's end or another
  agent's message started a new turn, the answer before it went missing. The other machine needs this version too, since
  it is the one that sends the messages.
- Going back to the page of an agent on another machine shows what it answered meanwhile: the page kept what it had read
  when the agent had worked and was idle again, also after this machine slept. The other machine needs this version too.

## 1.20.10 — 2026-12-30

### Changed

- Another machine in the Agent list stands apart from the folders: a line across the list above it, and a larger name.

### Fixed

- A web address in inline code in Chat opens in the browser: `example.com/contact` said File not found, and
  `https://example.com` was plain text.

## 1.20.9 — 2026-12-30

### Added

- A research project that has `.arc/research.yaml` opens it as an experiment ledger: each experiment's conclusion, its limits and whether the rule you signed before the run has changed since. Check the paper lists the sentences that say more than the ledger allows. <!-- big --> <!-- shot: none -->
- The phone page shows sleeping agents, folded under their project. A message to one wakes it, then is delivered.
- An agent's ⋯ menu on the phone page renames it, puts it to sleep or wakes it, and closes it.
- The phone page has History: this computer's past conversations by day, with a search. Open one to read it, and a
  message continues it in a new agent.
- An agent's chat on the phone page has two more tabs. Changes lists the files not committed in its folder, and a tap
  opens a file's diff. Files goes through the folder one level at a time and shows a file's text. <!-- big --> <!-- shot: 1.21.0-phone-changes.webp -->
- The phone page lists the agents of your other computers too, a group per computer, and opens them as it opens this
  one's: chat, changes, files, menu and History. One that is asleep or closed says so. Both need this version and
  `wsh peer on`. <!-- big --> <!-- shot: 1.21.0-phone-two-computers.webp -->

### Changed

- In Code, Back and Forward return a file that has a Preview in the view you left it in.
- The phone page opens an agent to read and write at once. There is no taking it to the phone first, and leaving its chat
  gives nothing back.
- Messages on the phone page look like the desk's Chat, with code in colour.
- `wsh agents send` says a turn started only once it saw one start, which can take up to 10 seconds. Otherwise it says the
  message may not have arrived, and so does the message's card in Chat.

### Fixed

- A message to an agent whose turn you had stopped was lost while its sender read it as sent. Your own message now gets
  there, from another machine too, and another agent's is refused with the reason.
- On the phone page, Send no longer stays off after you answer a question the agent had already gone on from.

## 1.20.8 — 2026-12-30

### Changed

- The page of an agent on another machine keeps the prompt you are reading the answer to pinned at the top, as Chat does.
  A click on it scrolls back to that prompt.
- That page also draws diagrams, formulas, step checklists, review verdicts, pasted blocks and attached files as Chat does.
  A picture or a visual is named with the machine it is on.

### Fixed

- A prompt sent to an agent on another machine says one thing while it works, not both "waiting for its answer" and
  "Working". A long prompt is drawn once there, without the tag Claude Code puts around it.
- A prompt sent from Chat or from another machine no longer goes missing from that page and from the conversation's title
  and digest. Both machines need this version for the page to show it.

## 1.20.7 — 2026-12-30

### Added

- A right-click on an agent of another machine has a menu: Rename, Mark as read, New agent in its project, Wake or Sleep,
  Copy name, Copy id and Close, which asks first. Rename, Wake, Sleep and Close need this version on that machine too.

### Changed

- An agent of another machine shows the name given to it there, and its row has the text size of this machine's rows.

### Fixed

- On a Mac, an error inside macOS while the pointer moves (the Writing Tools button over text) no longer closes arcterm.
- Other machines answer again when arcterm was opened from the Dock or by macOS after a crash: it could not run Tailscale
  then, and said the other machine was asleep. When the trouble is on this machine, the block now says what it is.
- Folders in the Files list of an agent on another machine have their icons.
- The Files list of an agent on another machine comes in about a third of the time in a big repository, and at once for a
  second agent in the same folder. The first needs this version on that machine too.
- Sending a prompt to an agent asleep on another machine no longer jumps to an agent of this one: its page stays while it
  wakes.
- A brainstorm whose agent asked you something instead of starting the builder check shows the decisions to confirm, where
  it showed "The builder check did not finish" with a Try again that sent a builder a design you had not confirmed.
- While a builder reads a brainstorm's design, the agent's row reads "builder check" and does not count as asking you,
  where it could read "confirm 5 decisions" with every button for them locked.

## 1.20.6 — 2026-12-30

### Added

- An agent on another machine that asks for permission is answered on its page: the command or the file it asks for, with
  Allow for this once and Deny. A plan or an MCP tool is still allowed in its terminal there.
- The + on another machine's block starts a Claude agent there: write the task, pick one of its projects and a model, and
  its page opens. Both need this version on that machine.
- The page of a Claude agent on another machine shows its turn as it goes: what it says, the reply as it is written, and
  the command or file it is on. That machine needs this version too.

### Fixed

- The rail of an agent on another machine shows its changes and files: it only said "command not implemented".
- The page of an agent on another machine opens where you left it, not at the end every time.

## 1.20.5 — 2026-12-30

### Added

- The agents of your other machine keep up by themselves: a state that changes, an answer that ends and a new question
  show at once, with a count of the turns you have not read. Both machines need this version; an older one is still read
  when you open its block or press refresh.
- A question an agent on another machine asks you is answered on its page, with no walk to that machine.
- The page of an agent on another machine has a rail: Changes shows the files it changed as a diff, and Files its folder's
  tree and the text of a file. Both are read-only, and that machine needs this version too.

### Changed

- Another machine's agents are listed as this machine's are: a folder per project, and a run's workers, a conductor's runs
  and the agents another agent started nested under it.

### Fixed

- The page of an agent on another machine shows each earlier answer whole, where it cut one off at 1,500 characters with
  "…". The other machine needs this version too, since it is the one that sends the messages.
- An agent of a run started inside a worktree is listed under its project, not under the worktree's folder name.
- The page of an agent on another machine no longer goes blank when that machine stops answering.

## 1.20.4 — 2026-12-29

### Added

- A Word document (`.docx`) opens as its pages in the File tab, the file window, Code and Code's side column, with zoom, links and selectable text. It used to say "Binary file". <!-- big --> <!-- shot: 1.21.0-docx-view.webp -->

### Fixed

- A file named in Chat by its browser address (`@file:///D:/…/page.html`) opens when you click it. It said "File not
  found" for a file that was there.
- A notification that names a long path wraps it inside its card. The path ran out over the edge.

## 1.20.3 — 2026-12-29

### Fixed

- On a Mac, a Marp deck's slides fill their frames in Preview at any zoom. They used to be drawn smaller, with an empty
  strip at the right and the bottom.

## 1.20.2 — 2026-12-29

### Changed

- A finished turn in Chat no longer folds into one "Worked for …" line. Everything the agent said and did stays in view as
  it was while it worked, also in a turn you cut short with a new message. Each stretch of tools is still one line that opens.

## 1.20.1 — 2026-12-29

### Fixed

- A diff no longer shows a thin dark line between two added or removed lines now and then. It was a gap a pixel high that came and went with the zoom and the scroll position.
- The Usage & RAM panel opens faster the first time after arcterm starts: it no longer reads the whole conversation of every sleeping agent, only of those that did something in the last 10 minutes.

## 1.20.0 — 2026-12-29

### Fixed

- Pointing at a sleeping agent, a run, a terminal or a board in the sidebar shortens its name to make room for the ×. The × used to lie over the name and cut its last letters in half.

## 1.19.41 — 2026-12-29

### Changed

- A turn in Chat stays open while a background command or a subagent it started still works, and folds into its "Worked
  for …" line when that ends. It used to fold as soon as the agent said it was waiting.

## 1.19.40 — 2026-12-28

### Added

- A running dev server's page opens beside an agent's Chat: click its port in the agent's Servers, or a `localhost` link in its Chat, and it shows in a Page tab of that agent's panel. Ctrl+click (Cmd on a Mac) still opens the browser. <!-- big --> <!-- shot: 1.20.0-localhost-page.webp -->

### Fixed

- A PowerPoint deck opens at the slide and zoom you left it at, in the File tab, a file window, Code and Code's side column. It used to go back to slide 1 each time you came back from another file, agent or surface.
- A Markdown preview in Code opens where you left it when you come back from another file or surface, and stays there when the pane changes size. Both used to send it back to the top.
- Code's side column keeps your place in a Markdown preview, a TeX preview and Source, and Code's Diff keeps its own, when you go to another file or surface and come back.
- A file window's Source and Diff keep your place when you switch views or go Back and Forward.

## 1.19.39 — 2026-12-28

### Added

- A `.pptx` or `.ppsx` shows its slides in the File tab, the file window, Code and Code's side column, with zoom, links and selectable text. <!-- big --> <!-- shot: 1.20.0-pptx-view.webp -->

## 1.19.38 — 2026-12-28

### Added

- A Marp deck (a markdown file with `marp: true`) previews as its slides, in the deck's own theme and with its images and math, in Code, an agent's Files tab and a file window. What you type shows on the slides before you save. It used to preview as one long document. <!-- big --> <!-- shot: 1.20.0-marp-slides.webp -->

### Fixed

- An agent you open while another one is closing, such as a run's worker that just finished, no longer goes missing from the sidebar: it kept running with no row, and a message card to it said "not found in arcterm".
- A markdown file with a comment line (`# …`) in its frontmatter shows the frontmatter as the card again; the whole block came out as large headings at the top of the document.
- A `.sql` file opens as text instead of saying "Binary file", in the Agent panel, Code and the terminal's peek. So do `.php`, `.rb`, `.erb`, `.graphql`, `.liquid`, `.mm`, `.pem`, `.crt`, `.geojson`, `.webmanifest`, `.xsl` and other files built on JSON or XML.

## 1.19.37 — 2026-12-26

### Changed

- A step in an agent's checklist says "Waiting for background work" and keeps its green ring while a build, a test run or a subagent the agent started still runs after its turn; "Not finished" now shows only when nothing runs.

### Fixed

- Closing an agent that has a builder check or a judge takes them out of the Agent list with it at once; they used to come out as rows of their own for a moment, and only then close.
- A board you leave for another agent comes back as you left it: the chat open beside it, the place you had panned and zoomed to, and the right panel. It came back with its chat folded into a bubble, fitted to a whole drawing. A board you close and open again still starts folded and fitted.
- Clicking a shape's name in a Chat whose board is not on screen shows the board with that chat beside it again; the chat folded into its bubble as the board came up.
- A board with a drawing you have not seen yet shows "1 new" with an arrow at the end of its row of drawings; press it to go there. On a board with many drawings the new one landed past the end of the row, blue dot included, so nothing on the board said where it was.
- Going to a small or narrow drawing on a board marks it as the one you are on and clears its blue dot; when a larger drawing stood beside it, the board took that one instead, the dot stayed and › did not move on.
- An agent that builds its brainstorm's design itself, without a run, now closes the brainstorm when it is done; the Confirm the design card stayed at the end of Chat, waiting on you, for work already in the code.
- A message you send no longer vanishes from Chat after 5 seconds when the computer is slow and Claude Code takes longer than that to take it: it stays until the conversation holds it.
- Chat opened at an agent's new turn that fits on screen follows the end again: it stayed where it was as more came in or the message box grew, and the next time you opened that agent it stood scrolled up a little.
- The model menu in the New agent dialog opens above its label when the window is short of room below it; resuming a session with a long last message left it cut to a row and a half.
- An agent in a project tied to its own Claude account no longer wakes or resumes on the active account when the computer is too slow to answer in time.
- An agent in a project tied to its own Claude account names that account under Chat from the start; until its first reply, or while asleep, it named the active account, so a resume looked like a switch to another account.

## 1.19.36 — 2026-12-25

### Changed

- A message between two agents has one look in Chat, in teal, whichever way the agent sent it; purple now means a skill only. A tag says where the other agent is: in arcterm, not found in arcterm, or a subagent. An agent in arcterm shows as a badge you can click to open it.
- Pointing at an agent's bubble on a board outlines that agent's row in the sidebar, or its project when the project is folded.

### Fixed

- A message an agent sent to an agent that could not be reached says Not sent in Chat, and one sent to an address shows the other agent's name, not a `uds:` pipe path.
- The highlight on the line a file link points to fades after 3 seconds; it stayed on the text for as long as the file was open.
- A detached command that a restart of the PC ended no longer stays in the agent tree as running.

## 1.19.35 — 2026-12-24

### Fixed

- A code or plan review the agent is still writing shows in Chat as its card, not as raw JSON until the reply ends.

## 1.19.34 — 2026-12-24

### Fixed

- Hovering a step's icon in Chat's checklist says its state: Done, In progress, Not started, Blocked, Skipped or Not finished.

## 1.19.33 — 2026-12-24

### Changed

- With a board open beside a Claude chat, each message you send tells Claude which board and which drawing you are looking at, what you selected on it, and that drawing's text, so you can say "this one" without attaching the board. New sessions only.
### Fixed

- Chat no longer jumps up to an older turn when a board opens beside it: the turn you were reading stays in place.

## 1.19.32 — 2026-12-23

### Changed

- Claude is told to link a section of a file by its line, so clicking the link in Chat opens the file at that section instead of its top. New sessions only.

## 1.19.31 — 2026-12-23

### Added

- A text file open in the agent panel or in its own window has a copy button in its header, which copies the whole file.

### Changed

- Chat's box stays open while an agent wakes: keep typing, paste or drop files, and a message you send then is queued and
  goes once the agent is awake.
- Chat's `+` shows for an agent asleep or waking too, and adds files.

### Fixed

- Agent list: an agent with many server ports shows the ones that fit and `+N` for the rest, instead of a port cut off at
  the row's edge.
- Agent panel: the edge you drag to resize it is wider, and so is the line it shows on hover.

## 1.19.30 — 2026-12-23

### Fixed

- A message you sent in Chat no longer shows a second time under newer ones when it held a tab or a wide gap, such as
  text copied from a table, and an agent gets such a gap as spaces.

## 1.19.29 — 2026-12-23

### Fixed

- A long reply an agent gives to your message before it goes on working stays in view in Chat when the turn ends; it used
  to fold away into the "Worked for …" line under your message.

## 1.19.28 — 2026-12-22

### Added

- Hover a link in Chat or in a Markdown preview to see the address it opens.

## 1.19.27 — 2026-12-22

### Changed

- arcterm no longer installs the skim mod in Claude Code, and removes the copy it installed before. New Claude replies
  come without highlighted sentences, in the terminal and in Chat; `ttqteo/claude-skim` still has the mod on its own.

## 1.19.26 — 2026-12-22

### Added

- Right-click a picture in Chat for Copy image and Save image….

## 1.19.25 — 2026-12-22

### Added

- An agent's step list in Chat can mark a step blocked, with the reason under it in yellow, or skipped. Skipped steps are
  left out of the card's done/total count.
- An agent with a blocked step is told to finish the steps that do not need it before it stops, so you do not have to
  type "continue" for them.
- Settings → Agents: the `/login` Claude account can have a name of its own. Its `⋯` menu has Rename, and Use the email
  as name to go back; the name shows wherever the account does, with the email beside it in Settings.

### Changed

- Agent panel: double-click a tab's icon to give a panel that got too wide the tab's own width back, as a double-click on
  the panel's edge does.
- Chat's suggested answer under a choice question no longer has the Read the code and pick (Đọc code rồi chọn) button,
  and `Alt`+`J` only retries a judge that failed. A question with no suggested pick shows no line.
- Chat: picking a model or an effort no longer adds a card to the conversation. The label under the box shows the new
  model and effort at once, before the next reply. A pick that fails still shows its card.
- The cache-miss strip in Chat says why the cache missed, about what it cost at API prices and what to do next time, on
  lines that wrap instead of being cut. Claude's terminal and the notification use the same plain words, without the
  cost.

### Fixed

- A step an agent was on when it stopped shows as not finished in Chat's step list, instead of looking like a step it
  never started.
- A step written with a marker Chat does not know stays in the list as not started, instead of disappearing.

## 1.19.24 — 2026-12-22

### Changed

- New agent's four icons (attach, flag, worktree, command) are now one `+` menu, so the account and model labels beside
  Launch agent have room to be read.

## 1.19.23 — 2026-12-22

### Changed

- The model menus in Chat and on the New agent card offer Opus 5.6 and Sonnet 5.6; Opus 5.5 and Sonnet 5.5 move to
  More models. Usage prices them at their own rates.

### Fixed

- Usage priced Sonnet 5.5 cache reads at twice their real rate ($0.20 per million tokens, not $0.10).

## 1.19.22 — 2026-12-21

### Added

- The Agent panel's Files tree: a right-click now offers Rename (F2), Delete (the Delete key, after a confirm, on every
  row selected), Send to Agent (types the paths at the agent's prompt, as a drag does), Open in Code, and Open in
  Default App for a document or picture; the path copies sit in one Copy submenu, with the name beside them.

### Changed

- The Diff surface: "Open in editor", which did nothing, is gone from the `⋯` menu (Open in Code is beside it), and
  Enter on a file in its list opens the file in Code.
- Sidecar: the 5-hour and weekly windows at the foot are bars with their percent, amber over 60% and red over 85%, as
  on the app bar.

### Fixed

- A markdown file's rendered diff, Doc review's Changes tab and its suggestion cards mark only the punctuation that
  changed: `ngày,` → `ngày` strikes the comma, not the whole word beside a new one.
- Brainstorm's review and Chat's Confirm and check cards show a punctuation mark that was removed or added: `lại;` →
  `lại` strikes the semicolon, where the line used to show `lại` as unchanged.
- Chat no longer jumps up to an older turn when its column gets narrower or wider, such as when the Agent panel opens
  beside it as you switch to an agent: the turn you were reading stays in place, and a Chat at its end stays at the end.

## 1.19.21 — 2026-12-21

### Added

- Settings → Agents: a project can be tied to your /login account too, under "+ Project account", so its agents stay
  on it while another account is checked.

### Fixed

- A markdown Preview with an image at a Windows or `file:` path (`![a](D:/a.png)`), or a raw `<img>` without a
  `src`, shows `[img]` in its place instead of breaking the view.

### Changed

- Doc review: the list of sections no longer scrolls away with the top of the page. A thin bar stays at the top with
  the section you are reading; click it for the whole list. The green edge of an added passage sits a little further
  from its text.
- Sidecar: the agents' list names each state once, as a heading over its group (Needs you, Working, Finished), so a
  long name keeps the room "working" took on every line; a line keeps only what it adds, like `+944 −13` or
  `run · 7 of 9`. The selected line shows its whole name.

## 1.19.20 — 2026-12-21

### Changed

- Chat: the line under the box is shorter. The model reads "Opus 5.5 xHigh", and the context ring shows only its
  percent; its colour still warns, and the token count is in its tooltip and popover.

## 1.19.19 — 2026-12-21

### Added

- File tab: a markdown file's Diff shows the document rendered, as Preview draws it, with added parts in green, removed
  ones struck in red, changed words marked inside a paragraph, and unchanged stretches folded into one line you click
  to open. Other files keep the line diff. <!-- big --> <!-- shot: 1.20.0-md-rendered-diff.webp -->

### Changed

- Diff: a changed line stands out, with a solid green or red bar at its left edge and a stronger wash, as in the
  agent panel's Changes tab.
- Doc review: a new file (a plan, a report) reads as plain text instead of every word highlighted green, and a
  paragraph or heading added whole gets one green bar beside it. Word highlights stay for what changed inside a
  paragraph.
- File tab Diff: rows have more room between them and the +/- stands clear of the text, and a file past line 999
  shows its old and new line numbers apart instead of run together.
- Sidecar on a wide screen (about 1650 px and up) shows Resources as a column beside the agents, with no click: the
  CPU, RAM and GPU charts, arcterm's rows and the other apps, each with its icon.
- Chat: a message to or from another session (Claude Desktop, another agent) stands out from the agent's own text,
  headed "Message from" or "Sent to" in purple, in a box with a purple bar at its left edge.
- New agent's resume step: the card has no Back button any more. Alt+← (or ← from the sessions) and the agent or
  project in the title row still go back to a new session.
- File tab: switching a file between Diff and Source keeps your place. The other view opens at the line you were
  reading, instead of at the top.

### Fixed

- The agent panel's left edge shows a resize cursor on hover while a tab is held wider than its own width, where a
  double-click gives the tab its own width back.
- A view that breaks while it draws (a file in the File tab, Chat, Doc review, Brainstorm, Canvas, Sidecar, a file
  window) now shows "… hit an error" with Try again in its place, instead of leaving the whole window blank.

## 1.19.18 — 2026-12-21

### Added

- In New agent, the picked project's row ends in a › while the agent has past sessions there: a click, or →, opens
  Resume on that project.

### Fixed

- A file opened from a Chat turn's card shows its change again when the copy on disk differs from the last commit only
  in line endings, instead of the whole file from the top with nothing marked.

## 1.19.17 — 2026-12-21

### Added

- An agent that proposed chunks for its initiative shows an amber "N to review" on its sidebar row; a click opens
  Plan to review on the rail. Its Close ✓ waits until the plan is decided.

### Fixed

- Turning English only off in a Chat that already had English turns now makes the agent reply in your language again;
  before, it kept replying in English.
- A message with a paste copied from a web page no longer shows twice in Chat. Claude Code drops the page's hidden
  characters, so the copy Chat drew while sending never cleared.

## 1.19.16 — 2026-12-20

### Fixed

- A council an agent started with `wsh council start` shows its card in a subagent's interior and in a finished task
  worker's transcript, as it does in the agent's own Chat. There the call used to be only a tool line, with no card or
  Open report.
- In Diff, comparing two branches answers sooner on a busy machine, and a compare that runs out of time says it
  couldn't compare them instead of "Not a git repository."
- Listen under a study reply in Chat tints the part it reads again after Chat redraws the conversation mid-reading (its
  transcript read again, or the agent moving to another transcript file); the tint used to stay gone until Stop.
- With `CLAUDE_CONFIG_DIR` set, arcterm's session lists, resume, history, memory, usage and Claude settings read that
  folder, as Claude Code does, instead of `~/.claude`.
- In Diff, switching the source back to a project or agent finds its Log on the commit and file you left, View diff on
  an agent opens on its own changes, and a commit whose files are still loading says so instead of showing another
  read's files.
- On the Diff surface's Commit tab, `j` / `k` (and `↓` / `↑` outside the list) step through the files to commit, with
  each one's diff shown. They used to move the Log tab's selected commit out of sight and change nothing on screen.
- The Diff panel's top bar keeps the source's name at its narrowest width when the branch has no upstream yet. The words
  "no upstream" give way to it there (Publish says the same); the name used to shrink to nothing beside them.
- The Diff panel's Log tab reads when the panel is narrower than its default. The message filter takes a line of its
  own with the author and path filters under it, so its placeholder no longer reads "Filt", and a commit with a long
  branch name keeps about ten characters of its message: the branch shrinks (its full name on hover) and the author's
  initials give way. At the narrowest width the message used to show one character.
- The Token burn card prices the first subagent after arcterm restarts from the costs it measured before, not a flat
  1.5M guess, and its first read of your transcripts after a restart takes about 5 s instead of about a minute.
- An agent's heavy test run no longer starts into memory the machine does not have just because no other heavy job
  is running: while another agent's work could still free some, it waits up to 5 minutes (the Jobs popover says so),
  so Claude Code stops fewer background test runs for low memory. Scripts run by name and commands that drive Docker
  now count as heavy once they are seen to be.
- A run started from the queue (Start now, or the queue starting it on its own) shows in the Brief's Activity at once.
  It used to wait for the next visit to the Brief or a Refresh.
- The Brief tries its read again when it fails, and reads again when the app's link to its server comes back. A failed
  first read used to leave the error banner and old runs in Activity until you pressed Refresh.
- A queued plan's sheet says when it couldn't read the cap. It used to show the plan waiting with no cap at all.
- A Codex run worker on Windows can ask you or the lead a question again. Its shell, Windows PowerShell 5.1 when
  PowerShell 7 is not installed, stripped the quotes from the question it typed into the command, so the question
  never reached the cockpit. Codex now writes the question to a file first.
- A finished run's sheet now says, under "In line to land" or "A resolver is merging…", that the run lands by itself,
  so you can tell nothing waits on you. After Land again it no longer repeats that in a second line, and no longer
  keeps saying "In line to land" once the run has landed.
- On the Study surface, the Words tab's keys (`Space` shows the answer, `1`-`4` grade, `W`, `V`) work right after you
  click a tab. They used to do nothing until you clicked somewhere else.

### Changed

- On the Study surface, Learn them on the Today card opens the Words review on the day's words first, then the cards
  that are due. Opening the Words tab any other way keeps the due cards first.

- Study's words of the day no longer add a word list's "résumé" when your notebook already has "resume": a list word
  you have, spelled with or without accents, is skipped. Two words of yours that differ only in accents stay apart.
- The first launch of arcterm on a machine no longer turns English only on at once inside the English hours (Mon–Fri
  9:00–18:00 by default). The hours take over from their next start or end; a machine that ran them before is unchanged.
- Sidecar's title bar and its Resources chart no longer show two different CPU figures at once (69% beside 61%). While
  Resources is open the bar shows the chart's reading; closed, it shows the machine's as before.

### Added

- `wsh runs start --at 22:00` queues a run to start at a clock time (also `sat 22:00`, `2026-12-20T22:00`, `+2h`),
  so a heavy run can wait for the evening. Its row on the Agent tree reads `Queued · at 22:00` until then. With `--at`
  an orchestrator run answers its own questions unless you pass `--autonomous=false`. If arcterm was closed or the PC
  asleep at that time, the run does not start late: its row reads `Blocked · Missed 22:00` until you press Start now or
  Remove.

### Changed

- Sidecar is simpler. The full window has one big number on the left, how many urgent things need you, with each of
  them under it and its buttons, and a plain list of your agents on the right in large type; the small form is the
  same in one column. The orbit, the Runs box, the Resources band, the footer of key hints and the blue HUD look are
  gone: Sidecar wears your theme's colours. A run shows as its lead's line (`run · 7 of 9`, a bar with a segment a
  task) and its workers get a line only while they need you. A run whose lead is not on the list is the `1 run` at the
  bottom, which opens the runs in Jarvis. Up and down walk the cards and then the agents; left and right do nothing.
- Only what stops an agent or a run until you act is in Sidecar's number now: an ask, a gate, a failed task, a plan to
  review, a run to check or land. A due chunk, a rule to approve, ideas, a council report and the like are `can wait`
  at the bottom: click it to open them under the urgent ones, and again to close them.
- Sidecar's RAM and CPU figures in the title bar open Resources in both forms (the full window used to carry it as a
  band along the bottom). It is closed at first, so Sidecar asks for no readings until you open it, and shows the
  charts, arcterm and the other apps as three columns in the full window. While it is open, a line above it says
  `1 needs you · <the agent that has waited longest>`; a click goes back to the question.

## 1.19.15 — 2026-12-18

### Added

- Chat's right-click menu on selected text has Copy as markdown (m): it copies the passage with its bold, lists,
  headings, links, code blocks and formulas as markdown, where Copy gives the plain text.

### Changed

- In Chat, a card or Show more you open at the bottom grows down from where you clicked. The view used to follow the
  end and push what you clicked up out of sight.
- In Chat, a reply's lists stand apart from its paragraphs: bullets and numbers sit further in, with a little space
  between items and after the list, and the markers are gray so the text reads first.

### Fixed

- A folded project folder or block in the Agent tree keeps an agent whose turn ended while a subagent it started still
  works. The fold used to hide it and the subagent with it.
- An agent whose turn ended while a subagent it started still works reads as working in the Agent tree. It used to
  read idle until the subagent ended.
- A folder you mention in Chat (`@D:\x\snapshots`, dropped or pasted without its closing slash) shows a folder icon,
  and a click on it opens that folder in the Files tree. It used to show a file icon and say "File not found".
- A double-click on the agent panel's left edge brings Overview back to its normal width after a wider tab. Overview
  used to keep the wider width with no edge to reset it.
- In Chat, the suggestion card under a reply sits a little lower, so the reply's hover buttons no longer touch it.

## 1.19.14 — 2026-12-18

### Changed

- A sleeping agent's name in the Agent list starts where its icon would be, with no empty gap on the left.
- The Claude theme takes the Claude app's new neutral greys: a darker #191919 canvas, a #1f1f1f sidebar and plain grey
  text, in place of the warm brown greys. Its clay accent stays.

## 1.19.13 — 2026-12-18

### Added

- In New agent, `↑` in the empty task box opens Resume on the latest session, like `Alt`+`R`: resuming is `Ctrl`+`N`,
  `↑`, `Enter`.

### Changed

- A project folder in the Agent tree has no fold arrow now: a click anywhere on its row folds or opens it, and its
  Overview opens from a small › at the row's right end (shown on hover).
- A sleeping agent's row shows no mark in front of its name, in place of the moon.
- In the Agent list, the pointer on an agent now also marks the runs it started, not only the other way round. The
  linked row gets a thin accent edge instead of a grey fill, so it no longer looks like the selected row.
- The suggestion card under Chat's last reply is more compact: the pick, where it comes from and Read the code and pick
  share one row, and the reason sits under it.

### Fixed

- When a slow disk makes a git read run out of time, the Diff surface's commits list now says git did not answer in
  time, in place of a bare "exit status 1".
- A file dragged from Explorer onto New agent's or Chat's box now attaches by its own path. It used to fail with
  "Could not read the dropped files' paths", and a file dropped beside a box opened in place of arcterm.
- A file pill from outside the project keeps its folder (`~\Downloads\…`) when the file name is long; the name is cut
  instead of running past the pill.
- A folded project folder or block in the Agent tree keeps an agent whose turn ended but whose background command still
  runs. Its row reads working, and the fold used to hide it.

## 1.19.12 — 2026-12-18

### Added

- When the open files in the Agent panel's Files view no longer fit their row, a ⌄ at its end lists them all, each with
  its folder under its name: a click shows one, its × closes one and keeps the list open.

### Changed

- The Agent panel no longer narrows when you switch tabs while it stays open: Overview, Decided, Initiative and Study,
  or a tab whose own width is smaller, keep the width the panel had, and a tab with a larger width still widens it.
  Folding the panel or showing another agent lets the width go back to the tab's own.
- The run a brainstorm's Approve starts now sits under that brainstorm's agent in the Agent tree, one level in, instead of
  as a separate row elsewhere in the list. The agent's row then shows its model and branch again, since the run's own
  rows say where it stands. The run moves back to the top level once the agent's tab is closed.
- With the agent's details rail folded, its strip shows four small labelled meters: CPU and RAM, a rule, then the Claude
  5-hour and weekly quota (5h, 7d). Each is grey until 80%, amber from 80% and red from 95%, and its tooltip has the rest
  (RAM in GB, when the window resets); a click opens the usage panel. The app bar then leaves the Claude 5h figure to the
  rail, the strip no longer draws the unlabelled context bar (Chat's status bar shows the context), and a short window
  drops CPU and RAM first.
- While an agent asks its design questions, the Brainstorm tab has a switch at its top, Question · Decided · Boards
  (keys `1` `2` `3`), and each view takes the whole tab. Decided so far lists each answer as one short row, the question
  on one line and your answer in bold under it, that opens to the other options and the reasoning; the answer you gave
  last starts open, here and in the design's column. A new question that comes while you read puts a dot on Question
  instead of switching.
- The agent's header is quieter: the state word, the model and the context are gone (the dot shows the state, its
  tooltip says it, and the details rail has the rest), and so are the Verify chip and the Ship and Close buttons. Ship
  and Close stay in the ⋯ menu and on `Alt+S` and `Alt+W`; Verify stays in the details rail.
- A run held only because another agent has unsaved edits in files the run also changes now offers Land anyway, not
  Land again, on the Needs you strip, the Brief, the pet, the Sidecar and the run sheet. It lands the run now and puts
  those edits back on top of the merged files; an edit that clashes with the run still holds it. On the command line:
  `wsh runs land <id> --force --carry <files>`.
- A message's right-click menu in Chat is smaller: no icons, shorter rows, and the hint for Fork from here sits under it
  instead of beside it, so the menu is about half as wide.
- The left side is lighter. The icon rail has no border or divider lines, so beside the agent list it reads as one
  panel. An agent whose second line held only its project now takes one line, with the project at the right of its
  name; a row with a model, a branch, figures or anything else keeps its two lines.
- In New agent, the Claude account has its own label before the model label, so switching account is one click. It
  was hidden in the model menu.
- In New agent, a busy machine no longer holds the agent: Launch agent always starts it now. Amber `CPU busy` (or
  `RAM high`) words in the button row warn you, and their tooltip says why.

### Fixed

- The safeguards' "Session paused" menu (Switch to Opus 4.8, or edit and retry) shows in Chat again as a card with a
  button per choice. Claude Code now pads a menu's rows to the screen's edge, and Chat read the two choices as one
  line, so it showed no card and only "Working" while the agent waited in its terminal. Other menus drawn that way, a
  permission prompt's Yes / No among them, read right again too.
- An agent whose reply Claude's safeguards stopped, and whose retry they flagged too, now reads asking under Needs you
  while Claude Code's "Session paused" menu waits on you. Before, it read working for as long as the menu sat there.
- Close run closes all of a run's agents at once, instead of one after another.
- A run's row in the Agent sidebar shows a × when you hover it, which closes the run. Before, Close run was only in the
  right-click menu.
- Just after you answer a brainstorm question in the terminal, the Brainstorm tab no longer drops back to the timeline,
  and Chat no longer shows the answered question as a full card, until the agent writes the next one.
- Decided so far in the Brainstorm tab lines up with the question above it instead of sitting 8 px to the right.
### Changed

- An orchestrator run's Claude Code lead thinks at your own default effort again, like its workers and reviewers: at
  xhigh it used about twice the tokens and cut no fix rounds or failed Verify runs. `wsh runs start --reasoning xhigh`
  still sets it for one run.

## 1.19.11 — 2026-12-18

### Added

- A finished design or plan can be kept for later instead of built now. Save for later, between Keep talking and
  Approve on a design's card (in Chat and in the Brainstorm tab) and under the four choices of a plan's handoff card,
  keeps it as a later chunk of an initiative (the agent's own, or one you pick, or a new one), puts the agent to sleep
  and stops it; the card folds into "Saved for later · <initiative>" with Open, and Undo or Move to… sit on the toast.
  New run on that chunk opens the launcher filled in from the design. <!-- big --> <!-- shot: 1.20.0-save-for-later.webp -->

### Changed

- An orchestrator run needs fewer fix rounds: its final check runs the app's scenarios even when Verify failed, so one
  round fixes both, and a run that passed opens another round only for a defect.

### Fixed

- A test that already fails on the branch a run started from no longer fails the run, its merges or its land: the run
  lists it as unverified.
- In the list that opens beside the folded sidebar, a group's name (Boards, a project, a block) folds the group again, not
  only opens it.

## 1.19.10 — 2026-12-17

### Changed

- The quota beside New has its bars again on a wide window: one for the 5-hour window and one for the week, each with a
  tick at how much of the window has passed.
- A board's row in the sidebar has a × when you point at it, which does what Close in its menu does: the row goes, the
  board stays in Library.

### Fixed

- Chat shows the Canvas card, with its pictures, whenever an agent opens a canvas for you: the card was missing when the
  boards were written by a script, or when the agent only opened the canvas again.
- The window drags by the agent's name and the empty room in its header, and by the logo.

## 1.19.9 — 2026-12-17

### Changed

- The count of background tasks beside an agent's tabs has an icon of its own, a pulse, instead of the same terminal icon
  as the Terminal button above it.
- Your plan quota is beside New again on a wide window, with the 5-hour and the weekly figure of each provider. The footer
  keeps the free RAM and the CPU.
- An agent's brainstorm is named once: the light bulb is in the details panel's tabs, and the header shows it only while
  the brainstorm is open in the middle, or in fullscreen. `b` opens it as before.
- The number of changed files is on the Changes tab itself, in place of a second count with the same icon, and the
  paperclip leaves the panel's tabs while you are in Chat, whose box has + for files.

## 1.19.8 — 2026-12-17

### Added

- The Changes tab beside an agent shows the lines a diff leaves out: click "41 unmodified lines" between two changes, or
  "Rest of the file" under the last one. A wide panel numbers the old and the new side, and each file takes the colours of
  its own type, markdown included.

### Changed

- Chat lists the files a finished turn changed in a card under its answer, a row each with its folder and its +/− lines.
  A click on a row opens its diff beside the chat, and past five files the rest open from "N more files".
- New agent has a new look: projects in a list at the left, and the task in a card with Launch, the model and the
  effort inside it. The model menu stays open while you pick, and shows the effort you saved for each model.
- An agent's header is one row in the window's top bar, and Chat gains the height it took. The project, the initiative,
  the run and Close moved into its ⋯ menu, which has nine rows at most, and Float is off in the header until Settings →
  Appearance → Agent header turns it on. From 1536px wide the free RAM, CPU and quota figures sit in the footer.
- A markdown file opened in its own window has the outline on its right edge, as the File tab has, and keeps its text
  to a centred reading column with roomier lines, so a wide window no longer runs each line across the whole screen.
- arcterm uses less CPU while your screen is locked or the display is off (Windows): its windows stop drawing until you
  are back, while questions, toasts and the tray badge still arrive on time.
- When an agent talks with another Claude session (another agent, or a chat in Claude Desktop), Chat shows each
  message with its text and who it came from or went to, in place of a folded "Task" card or a hidden step. A message
  that arrived while the agent was idle shows too, and one that could not be sent says "Not sent".

### Fixed

- The Boards header in the Brainstorm tab stays in view while a long "Decided so far" list is open. It used to scroll out
  of sight under the list.
- A file opened in its own window shows at arcterm's zoom, and follows it when you zoom the main window.
- A project you gave a display name now shows by that name everywhere, not only in the sidebar and the project switcher:
  the New agent dialog (its filter finds the name too), the agent header and rail, Jarvis, Setup, Code, Library and the
  other places that named it by its folder.
- An initiative's chunk count on the agent header, a split cell and the rail no longer counts deferred chunks as done:
  the rail reads `10/17 · 6 deferred` where it read 16/17.
### Changed

- In Chat, a "Pasted" card you open now draws a pasted note as it should look: bold, titles, lists and tables. Pasted
  code and logs still show as plain text.

## 1.19.7 — 2026-12-17

### Added

- The Sidebar panel (the Agent list's mode button in the app bar) has an Other machines part: a switch for each of your
  other machines shows or hides its agents at the end of the list. It shows only when arcterm knows another machine.
- Click a commit in the Changes tab and its whole message now shows above its files: four lines, then Show more.

### Fixed

- A click on a commit in the Changes tab lists its files sooner, above all in a large repository: the read starts when
  the pointer rests on the row, and its parts run together.
- "Branch vs …" in the Changes tab lists a very large branch's files first and says it is counting their lines, then
  shows the counts. Before, it waited for the count, and could show +0 −0 on every file.
- The Sidebar panel has a switch for each of your other machines, which shows or hides its agents at the end of the list.
- Ctrl+\ (⌘\ on a Mac) folds the agent list and shows it again, from inside the terminal and Chat too.

### Changed

- The app bar's Agent list button is now two icons with no words: one folds the list, the other opens the Sidebar panel.
  The mode (By work, By project) is in its tooltip and in the panel.
- The agent list now folds and opens at once, with no slide.
- In the Sidebar panel, the apps you hid and your other machines share one part, Also in the list, with a switch each.
- A `wsh detach` command that stopped now leaves the Agent tree by itself after 5 minutes. Its × still closes it sooner.
- A message in Chat that is only a long paste now shows its text, with Show more under the first lines, instead of a
  "Pasted · 21 lines" chip. A paste sent with words you typed is still a chip.

### Fixed

- The shortcut list shows Ctrl+` and Ctrl+\ as those keys, not as `c{Backquote}` and `c{Backslash}`.
- The file tree no longer loses an ignored folder at the top of a project that has thousands of ignored files deeper
  down.

## 1.19.6 — 2026-12-17

### Changed

- Chat's line under the message box no longer shows the permission mode, in any mode. To change it, press Shift+Tab in
  the agent's terminal.
- The first time you open Jarvis after starting arcterm, it shows at once. Before, it stayed on the loading blocks for
  3–5 seconds; now its content loads in the background shortly after launch.

## 1.19.5 — 2026-12-17

### Changed

- The file tree beside an open file now shows and hides at once, with no slide.

### Fixed

- A project you rename in the project switcher now shows its new name in the Agent sidebar too: on its folder, beside
  each row in No grouping and By work, in the folded sidebar's peek card and in the palette.

## 1.19.4 — 2026-12-17

### Changed

- Chat's cache miss notice ("Cache miss: 51k re-billed, 133m idle") is now a strip above the message box, under the
  usage-limit warning, instead of a line under the reply. It still goes when the next turn starts.
- The Agent list's mode button in the app bar now opens a Sidebar panel: Group by, Auto sort, which fields an agent row shows, the apps you hid, and Review sidebar at its foot. The Review button left the app bar; while a review waits behind an agent you opened, the mode button carries a dot and the panel reads Back to review.
- Chat's footer no longer shows the permission mode while an agent runs in Bypass permissions; any other mode still shows its chip.
- The English only switch under the message box is now a small ENG badge: the accent pill while it is on, grey and outlined while it is off. Its tip still says the rest (off for today, until 18:00, your level).

## 1.19.3 — 2026-12-17

### Fixed

- Pausing, archiving, unarchiving, pinning or unpinning an initiative changes its row at the press. It used to wait a second or more for the whole Brief to load again.
- Retry, Skip, Approve, Send back, Merge and Escalate on a run's task say they are on their way (Retrying…) until the engine answers, in Needs you, on the Brief, on the run's card and in its graph, and no longer read as failed while a busy engine still carries them out.
- Reopening a closed agent (Ctrl+Shift+T) no longer reads every past conversation on disk first, so its tab opens about half a second sooner.
- Show earlier in Chat keeps your place with a "Worked for …" stretch open: the view no longer jumps up by the height of the stretch, the stretch does not fold and open again on the press, and a scroll you make while the earlier turns load is not pulled back.

### Changed

- In the Agent tree a conductor's row now holds the runs it started, nested under it, and shows its progress: a runs
  chip (`3 runs`) that folds them, and under it the initiative's chunk count (`48/59 chunks`), which opens the
  initiative.

## 1.19.2 — 2026-12-17

### Changed

- A file link's right-click menu no longer has Open in Zed, Open folder in Zed and Show change in Zed.

### Added

- Chat says when a Claude turn missed the prompt cache, under its reply as the terminal does: how much was re-billed, and
  why when it is known ("Cache miss: 51k re-billed, 133m idle"). It goes when you send the next message.

### Fixed

- Chat's working line no longer stays invisible when a turn starts again just as the last one ends.
- Closing an agent no longer turns the whole window blank when another agent reports at the same moment.

## 1.19.1 — 2026-12-16

### Changed

- A wide window (from 1536 px, so a maximized one on most screens) shows its free RAM, weekly quota and Jobs chip on the
  app bar again, and the footer with its key hints, Servers, bug report, shortcuts and version is back. A narrower window
  stays compact, and the search box stays gone: Ctrl+P opens the palette.

## 1.19.0 — 2026-12-16

### Fixed

- The agent header's buttons (Chat, Terminal, Pair, Close) turned into icons although there was room once the right panel left its Overview tab, and stayed so until the window got wider; they keep their words now.
- Closing an agent or a terminal takes its row away at once and marks the one you go to next, where the list used to
  stand still for about half a second; a whole run's rows go together, and the close key pressed twice closes two.
- Chat keeps the turns you drew with Show earlier: back on the agent they are all drawn again, a new turn no longer drops one from the top, and each press leaves the turn you were reading where it was.
- A stretch of tools you opened in Chat stays open when you press Show earlier, and a click on a quote still goes to its own turn while earlier turns load; before, the stretch closed and the same one ten turns up opened.
- A turn in Chat that ended on a tool after a compaction no longer leaves a blank gap under its "Worked for …" line.
- Opening a long "Worked for …" line in Chat no longer springs every row at once: only the rows near your view move, and the rest are drawn when they are done.

### Changed

- The app bar always shows your 5-hour quota, at every width, and the footer and the search box are gone: Ctrl+P opens
  the palette, where Servers, Báo lỗi arcterm, Keyboard shortcuts and About arcterm (the version) now live. RAM, the job
  queue, the remote and servers with no owner show in one warning chip only when something is wrong.
- A terminal's row in the Agent list has a × while you point at it, which closes the terminal.
- In Chat the row of buttons with the time (Copy, Fork and the rest) shows only under the last text of an agent's turn.
  Right-click any other text to copy it or fork from it.

### Fixed

- Jarvis's quiet card reads "Nothing waiting on you" whole again beside the stay pin and the Hide button, instead of
  cutting it to "Nothing waiting o…".
- Sprout, the walking Jarvis, walks again: since 2026-12-10 he stood where he was and only moved a step when something
  changed (a bubble, a click, a new agent), never rested or turned on his own, and a posture did not walk him off a
  terminal.
- A cancelled run counts only the tasks it finished: one cancelled before any work reads 0/7 with a dim strip, not 7/7.
- After you frame a region in the bug box (Báo lỗi arcterm), the text box has the focus again, so typing and Ctrl+Enter
  work without a click.
- Closing the palette or a dialog opened over Chat's message box puts the cursor back where it was, so a `/` menu you
  had open comes back instead of staying shut.
- New agent's agent chips wear the Christmas hat again while the Christmas decor shows.
- Cancelling a run also closes its plan reviewer and final verifier, and a lead that had no tasks yet; their rows used
  to stay under the cancelled run.
- A run's final stage no longer starts over when arcterm restarts in the middle of it: a Check and Verify that already
  passed on the same commit are kept, and only the step that was cut off runs again.

## 1.18.36 — 2026-12-16

### Changed

- Selecting text in Chat with the mouse copies it at once, and the selection bar's Copy button shows its check.
- In a narrow window the app bar hides the job and usage chips, and shows one only when something needs you: low RAM, a stuck job, a plan past 85% or Arc running hot. Open them any time from the palette: Usage & RAM, Jobs. <!-- try: palette -->
- A run's fix round runs the Final scenarios that failed last time first, and stops there if one fails again, so a
  failed fix shows in about a minute instead of after every scenario.

### Fixed

- A quick `sed` piped into `cut` or `head` no longer waits in Heavy jobs behind check:ts runs when it always ran light
  in this project.
- An agent's command that Heavy jobs measured under 0.5 GB in this project runs at once instead of waiting for a
  slot; one heavy run makes it wait again.
- The Diff surface's commit list shows when a commit was written, as other git tools do: a rebased commit no longer
  reads "20m" for a week-old change.
- A run's Final no longer reports the last round's failed step again when its scenarios could not start: it comes back
  unverified, with the reason.
- Coming back to the Agent surface after turns ended there, Chat opens at the first of them under the new-turns rule and counts them all; it used to open at a turn you had already read and count one too few.
- Chat comes back to where you were in a turn you had read only part way for agents whose transcripts carry no record ids (Pi, Codex and others, or an older Claude session), instead of jumping back up to that turn each time.
- Pressing a judge round's first line over Chat's pinned band scrolls to the turn's folded line when the reply it names is folded away, instead of an unrelated spot.

## 1.18.35 — 2026-12-16

### Changed

- Copy id sits in an agent's right-click menu itself, no longer under More.
- With Focus read on, the mouse wheel and trackpad scroll freely again: the lit blocks follow the reading line as you
  scroll and stay where you stop. J and K still step one block.
- Focus read lights a band, not a fixed count of blocks: drag the bar in the gutter by its ends to make the band taller
  or shorter, or by its middle to move it. Every block inside the band is lit. The ×1 to ×5 button is gone.

### Fixed

- The folded Agent list in By work shows its blocks again: the card lists agents under each block's name, and the dots leave a gap between blocks.
- Hand off to a conductor that lands on a branch no longer fails on a large project; a failed try leaves nothing to clean up.

## 1.18.34 — 2026-12-16

### Added

- Click the command at the top of a background task's quick view to see it whole, wrapped over several lines. Click again to fold it.
- The project switcher can show a project under a name you choose and file projects under groups: hover a project and press the pencil. The project itself keeps its name, so agents and runs are not touched. <!-- big --> <!-- shot: 1.19.0-project-groups.webp -->

### Changed

- Chat's text has more room: lines sit further apart and letters are no longer squeezed, so Vietnamese accents stop
  crowding the line above.
- A folded project folder in By project still shows its pinned agents, the ones asking you or working, the one open
  and those with a reply you have not read, as a folded block in By work already does. Only the quiet rows fold away.
- Side chats are tabs now: each `/btw` or private question opens its own tab, `+` starts a new one, and two can be
  answered at once. Closing a tab keeps its chat: reopen it from the `⌄` menu or from its link in Chat.
- The side chat (`/btw` and Ask privately) looks like the main Chat: the same text size and spacing, the same message
  bubble, and the same box with a Send button. The box grows as you type more lines.
- Right-click an agent: the menu is shorter, and Archive is called Close again, here and everywhere else an agent or a
  run is closed. Close still keeps the conversation in History. Duplicate, Copy name, Copy id and the red Delete are now
  under More, so Delete is no longer right beside Close.
- An app pinned on the rail shows a green dot while it runs, so you can tell it is live without opening it.
- In Chat, an answered brainstorm question opens: click its ✓ row to see the question, every option and the one you
  picked.
- A finished turn in Chat folds its tool lines and short updates into one "Worked for 3m 12s +225 −118" line over the
  agent's final answer, and the files it changed sit as a light line under the answer. Click the line to open the turn
  as it was; the turn still under way shows as before.
- An app pinned on the rail opens in the agent's right panel, beside its Chat, instead of taking the whole window. Its
  Open full size button, or Open full size in the pin's menu, still opens it alone.
- A click on Jarvis's hologram in the window's corner opens its panel right above the hologram again, instead of at the
  top right of the window.
- In a narrower window, the agent's right panel folds by itself so Chat keeps its room. Open it there with `d` or its
  arrow and it stays open at that size; a wide window keeps its own choice.
- When the usage limit and the context both warn over Chat's box, they share one row: the context warning, with a +1 that
  opens the usage one.
- The agent header leaves the model and context to the right panel while its Overview shows them.

### Fixed

- A run's Final whose app window stops drawing (covered or minimized) now stops within a minute and says why, instead of timing out after 30 minutes. A Final that does time out now says which scenarios passed, failed or were never reached.
- A submenu opened near the bottom of the window now moves up to fit, so its last rows are not cut off.
- The branch under Chat's box no longer shrinks to a single letter: with no room for it, it steps aside.
- New agent's Resume step no longer draws the project, account and model over each other: long names are cut with "…"
  and show whole on hover. The buttons at the bottom fit on one line.
- In a medium-width window, the top bar no longer pushes the Close button off its edge or squeezes the
  search to nothing. The usage bars and the key hints step aside there; hover the usage to see them.
- The File tab's diff of a new file reads like the file: no green on every line, no + signs and no removed line 1.
- A small command such as `sed -n 1,60p` no longer waits in the job queue because one run in another project read
  heavy: where its own runs stayed under 0.5 GB, it runs at once.
- Opening a run from Jarvis no longer waits 1–2 seconds the first time in a project with thousands of past runs.
- With the design open, the agent panel's Brainstorm tab folds its Decided so far, which the design already shows.
- Opening Changes on a branch with thousands of changed files no longer freezes arcterm: the tab shows the first 200
  files and a line with View diff for the rest, and the branch's files are only read while Branch is chosen.

## 1.18.33 — 2026-12-16

### Changed

- Chat's replies are easier to scan: lines in a paragraph sit closer, and paragraphs stand further apart.
- A clean board's text is in the same hand-written font as a hand-drawn board, so it no longer looks like Arial.
- A hand-drawn board's text is always in the same hand-written font, whether it is in English or Vietnamese. Boards
  you drew before change to it when you open them, and so does text you type on a board.

## 1.18.32 — 2026-12-15

### Added

- A board can show a clean status board: lanes of status cards in four colors, tables and answer boxes, drawn with no
  rough lines, in a plain font that reads Vietnamese. Double-click an answer box to type your answer in it, and the
  answer goes to the board's agent in Chat. <!-- big --> <!-- shot: 1.19.0-board-clean-look.webp -->

## 1.18.31 — 2026-12-15

### Added

- **Line comments in the agent panel's Changes tab.** Point at a line number in an open file and press its + to write a
  note on that line, drag over several numbers for a range, or select rows' text and press `m`. The notes wait in the
  same batch as the Diff surface's, and a Send bar at the foot of the tab sends them to the agent. A note hangs under
  its line, or sits in a short list at the top when its lines are no longer shown. <!-- big --> <!-- shot: none -->
- The Changes tab has the Reviewed ticks the Diff surface has: a tick on each file's header, an "N/M reviewed" count
  above the list with Clear, and a tick that goes dashed when the agent changed the file after you ticked it.
- A click on a commit row in the Changes tab shows only that commit's files and hunks, with a chip to go back (Show
  all). The row's small arrow still opens the commit in Diff, and ticks and comments made there belong to that commit.
- In a Claude agent's Chat, the row of buttons under a message now says when it was sent, such as "3 minutes ago".
  Point at it to see the full date and time.

### Changed

- When a brainstorm's design is done, Chat shows the Confirm the design card again, even with the right rail on the
  Brainstorm tab. Before, Chat showed only a line that sent you to the tab.
- In the Agent list, a row's checkbox shows only when you point at the row's left end. Pointing at the rest of the
  row keeps the agent's status mark in view.
- arcterm's backend holds much less memory while Usage is open: about 190 MB for the all-time view, down from about
  610 MB, and its 60-second refresh makes far less work for the garbage collector.
- Jarvis's From your sessions groups its ideas by project, the project with the newest idea first. Click a project to
  see its ideas, 20 at a time, with Show 20 more under them. The projects you opened stay open when you come back to
  Jarvis.
- In English study mode, Listen is now a speaker icon in the row of buttons under a reply, next to Copy and ⚖. It no
  longer takes a line of its own under every reply. The row stays shown while the reply is read, so Stop is easy to
  reach.

### Fixed

- The panel icon of the Agent list button in the app bar sits centered in its focus ring and hover.
- Jarvis opens fast with thousands of ideas from your sessions. Before, it froze for several seconds each time you
  opened it, because it drew every idea.

## 1.18.30 — 2026-12-15

### Changed

- A long agent reply now splits into sections you can see, as Claude Desktop draws one: each heading and each line
  that is only bold text gets space above it, in Chat, the council, the pair view, the rail's side chat and the agent
  feeds. Small cards keep their tight spacing.
- A markdown file's Preview no longer floats Comment and Quote buttons over the text you select: right-click the
  selection for Comment, Quote in chat and Copy (c and q still work). Click the Preview and press Ctrl+A to select the
  whole document, and nothing else in the app.
- Archiving an agent no longer asks first: its right-click menu, Ctrl+Shift+W and the × buttons close it at once. A
  toast names the agent and the keys that reopen it. It still asks when the agent is working or leads a run, and
  before closing a terminal.
- In English study mode, a reply no longer shows In short and Tóm tắt tiếng Việt under it: only Listen stays, and
  Settings → Appearance → Chat → Listen under replies hides that too. The Study Overview drops its "Vietnamese
  summaries opened" tile, and the Monday level check no longer counts them.
- Chat's reading column is wider: 880px instead of 760px, with the message box under it at 840px. A sleeping or
  ended agent's transcript, Sessions, Pair, Peer and Held use the same width.
- An agent you start from New agent with a task now works in the background: you stay on the agent you were on, and
  a toast names the new one with an Open button. With no task, the new agent still opens for you to type in.
- While an agent asks its design questions, its header's Chat · Terminal switch no longer shows Brainstorm: the
  rail's Brainstorm tab holds the questions. Brainstorm comes back to the switch once the design is done, to open the
  review in the center, and while the design is open there.
- A click on Jarvis's hologram in the window's corner opens its panel at the top right, under the app bar, as it
  opens from Jarvis's button beside a board. It used to rise from the hologram at the bottom of the window.

### Fixed

- Diff no longer says "This folder isn't a Git repository" about a repository it could not read in time, as it did
  when the disk was busy. It shows that the read failed, with a Retry, and the change list now waits 15 s instead of
  5 s before it gives up.

## 1.18.29 — 2026-12-15

### Added

- A pinned app on the rail can now have its own icon, so two pins no longer look the same. Right-click it and choose
  **Change icon…**, then pick one of 18 icons, the page's own favicon, or the first letter of its name.
- When the drawer adds to a drawing you haven't looked at yet, opening that drawing now shows where: the new shapes
  blink, then keep an outline tagged **New** (or **Changed** for ones it changed) until you click, scroll or leave.
  Pressing a drawn turn in a board's History does the same for that turn's shapes.

### Fixed

- A double-click on the row of a board's bubble that is not the agent in focus now shows that agent alone with its Chat
  at the end, as it does for the one in focus. Before, the board stayed in front and the Chat stayed folded.

### Changed

- When a brainstorm's design is done, the Brainstorm tab now lists the decisions that still wait on you under
  **Review the design**: the agent's guesses and the ones it changed. Click one to open the review at that decision.
- A `/btw` typed in Chat now opens a side chat of its own in the Ask tab on the right, answered from the whole session,
  and you can follow up in it. Every side question reads as one scrolling chat, and Chat keeps a one-line link where
  you typed each `/btw`. An agent that sleeps is not woken for it. <!-- big --> <!-- shot: 1.19.0-btw-side-chat.webp -->

### Fixed

- An idle agent that arcterm was about to put to sleep no longer loses the message you send it then, and no longer
  falls asleep right after. Its compaction before sleep could wait unseen for minutes, then run in place of your
  message; now it runs at once or not at all, and a message to the agent calls the sleep off and restarts its idle time.
- Pressing **That's right** or **Keep the change** in a brainstorm's review no longer switches the screen back to the
  question layout while the agent writes your change. Before, Decided so far and Boards showed twice until it was done.

## 1.18.28 — 2026-12-15

### Added

- In the Agent list's By work view you can now drag a block onto the middle of another block's header to put it inside
  that block. The header lights up while you hold it there. Before, only Move into… in the right-click menu could do this.

### Changed

- An orchestrator run now gets three Final rounds instead of two. When the last one fails, the lead's question to you
  offers **One more round** next to Land anyway and Keep the land held: pick it and the lead submits one more fix plan
  with your words, which the run posts to its channel. An autonomous run never gets that round, since nobody is there to
  grant it.
- arcterm no longer reads your last 28 days of sessions in the background after launch, which kept about 90 MB in
  memory. So the first Usage visit after a launch takes 15–25 s again. For the old speed, turn on **Get Usage ready at
  startup** in Settings → General.
- A pinned agent in the Agent list now keeps its place when you send it a message. Before, the message moved it to the
  top of the pinned agents. Drag it to change the order. Unpinned agents still move to the top as before.
- A brainstorm's Decided so far column beside the agent now opens at about a third of the window instead of a narrow
  300px, so its answers and reasons wrap less. Drag its edge to change it; arcterm remembers the width you leave it at.

### Fixed

- The agent panel's Verify tile, the header's Verify chip and the strip's Verify count no longer vanish when git is
  slow to answer on a busy machine: they keep what they showed until the next read goes through.
- A Verify Skip or Undo that fails now says so in its row, as Ask the agent to rerun does, instead of doing nothing.
- Review no longer draws an agent twice. After reopening the page or pressing Read again, a stray copy of a row could
  stay under the list reading "Reading…", overlapping the rows. A group's heading now also folds in and out instead of
  appearing at once.
- With Auto sort on in By work, an agent the model keeps leaving out of every block is now asked about at most six
  times, then stays in Other until arcterm restarts. Before, it cost a model call every half hour for as long as the
  agent was on screen. A missing Background AI key does not count toward the six.
- On Windows, a Claude session an agent opens inside its own terminal, through a pipe or `timeout`, no longer takes over
  that agent's row and Chat. Before, the agent could read idle under the other session's title, and Chat showed the
  other conversation in place of the agent's own.
- An agent whose reply Claude's safeguards stopped now reads working while Claude retries it or moves to the fallback
  model, not asking. Before, a judge's row said it was asking you, the header said asking, and Chat showed "Waiting on
  you in the terminal" until the fallback model's reply came.
- The agent header's context and the details rail's Context now drop to what a compaction left right after it, as Chat's
  input ring already did. Before, they kept the old count until the agent's next reply.
- A run still going when you rewrite main's history (to scrub local paths, say) now lands by itself. Before, its land
  met every commit it started from as a conflict, and the lead had to merge main by hand. The land puts the run's own
  changes on main's copy of those commits, so files the run did not touch keep main's scrubbed version. When it cannot
  find that copy, or the run changed a line the rewrite changed too, the land holds and says why.
- A run whose own tree went missing mid-run no longer stops at every merge until you add the tree back by hand: the
  engine checks it out again from the run's branch and runs the plan's Setup there before the next Verify.
- When a merged task changes `package.json` or a lockfile, the run's Setup runs again in the run's tree before Verify,
  so a package the task added (vitest, say) is installed instead of failing Verify as "not recognized".
- Storage's auto-clean and Clean all no longer remove a run tree inside a project when this arcterm has no record of
  its run: it may be a live run of another arcterm (the dev app, or a test's). Only that tree's own button removes it.
- A run you resume after Arc paused it to free memory now keeps running for 30 minutes before Arc may pause it again.
  Before, Arc paused it again about a minute later while memory stayed tight, and each pause stopped its workers'
  background commands. A resumed agent is now told that the pause stopped its background commands, so it starts again
  the ones it still needs.
- When a run's task fails because its worker exited without reporting, `wsh jarvis dag status` and the lead's wake now
  say why: the exit code and the last lines its terminal printed. The worker's time no longer reads 0 s. The lead is
  also no longer told a worker "may be stuck" while it waits on its own background command or writes files outside
  the repo.
- When an orchestrator run's Final fails, its error and the lead's wake now start with every failing step from the
  Final's `shots.json` and the checks that broke. Before, a long Final kept only the end of its output, so the lead had
  to run it again to find which steps failed. `wsh jarvis dag submit --round` also accepts a fix plan written outside
  the repository now: it is copied next to the run's plan.
- A run's workers are no longer told to run the Final scenario they change. That contradicted AGENTS.md and the
  ux-check skill, which say an agent a run started runs no app of its own, so workers kept asking which rule to follow.
  The Final is the only live pass, and a worker lists the steps it could not run under Not verified.
- After an app restart, a run's lead no longer reads a stalled task's "worker exited" wake after it has already retried
  that task, where it read as if the new worker had died. A wake about a task's earlier attempt is dropped once the
  task is retried, skipped or escalated, and a lead that was just resumed or relaunched gets its wakes after its first
  turn.
- Skipping a task the engine had just picked to start no longer leaves a work tree, with the plan's Setup run in it,
  behind for the skipped task.
- `wsh jarvis dag retry` of a task held back by the worker limit or by low memory now says why it waits and that
  `wsh jarvis dag skip` drops it.
- Folding a block in the Agent list now hides a paused run, in Other too, and Other's folded header says how many
  ("2 paused"). A paused run's background commands no longer read running under it: the pause stopped them.

## 1.18.27 — 2026-12-15

### Changed

- Another machine's folded block shows its agents' states as a coloured dot and a number each (asking in amber first, then working, idle, asleep), so its name and project no longer get cut off; hover for the words.
- An agent's page on your other machine opens with its last 20 messages, not 5, and scrolling up reads 20 more at a time.

## 1.18.26 — 2026-12-15

### Changed

- A file pill for a file or folder outside the agent's project now shows its path (`~/Downloads`, `D:\data\x.pdf`),
  so it no longer looks like a file of the project; a file inside the project still shows only its name.

## 1.18.25 — 2026-12-15

### Changed

- The page of an agent on your other machine now shows its last 5 messages, your prompts and its answers, instead of
  only its last answer. Scroll up to the top, or press Earlier messages, and it reads the 5 before them. A Claude Code
  agent only; the other machine needs this version too, and until it has it the page shows the last answer as before.
- After you send a prompt from that page, it waits for the agent's answer and shows it when the turn ends, with its
  state in the header following along, instead of asking you to press Read again. It stops waiting when you leave the
  page, and after 10 minutes, saying so under your prompt.
- On a Mac, a file or folder dropped from Finder on the New agent's Task box, the chat box or a terminal now goes in
  by its own path, as on Windows, instead of being copied, so a file over 3.5 MB no longer fails. A file with no path
  yet, such as a photo dragged from Photos, is still copied.

## 1.18.24 — 2026-12-14

### Changed

- The agent panel's Files tab now shows the open file and the file tree side by side, so opening a file no longer takes
  you away from the tree. The files you have open are a row of tabs above the file (the panel strip's Files icon counts
  them), a single click on a file in the tree opens it in an italic preview tab that the next click replaces, and a
  double click keeps it. A button at the right of the file's header, or Ctrl+Shift+Y, hides the tree. A board's panel
  does the same once a file is open there.
- `Ctrl+Shift+F` (`⌘⇧F`) on the Agent surface now stays there: it opens the panel's Files tab with the caret in its
  filter box, instead of going to Code's Search. On the Code surface it still searches there, and the search button in
  the Files tab still opens Code's Search with the filter's text.

### Fixed

- Chat dims the conversation under the message box again while a reply grows below it after you send, so its text
  no longer shows through the box and the line under it.

## 1.18.23 — 2026-12-14

### Changed

- Your other machine's divider reads as a short path, `nnrea7h / lab-report ▾`: a Windows machine's name drops its
  `DESKTOP-` word, the project picker is the second step, and when the list was last read moves into the refresh
  button's tooltip, so nothing is cut off. With a project picked, the rows no longer repeat it.

### Fixed

- Your other machine's block names each agent by its task, as that machine's own Agent list does, instead of by its
  project's name; an agent asleep, or not heard from since that machine's arcterm started, keeps the title it last had.
  The other machine needs this version too.

## 1.18.22 — 2026-12-14

### Added

- The block of your other machine in the Agent list has a project picker on its divider: pick `lab-report` and it
  lists only that machine's `lab-report` agents, with a "N in other projects" row under them to show the rest again. It
  is kept per machine and leaves the app bar's project filter for this machine alone.

## 1.18.21 — 2026-12-14

### Added

- Your other machine on the tailnet gets a block at the end of the Agent list, with its agents awake first and the
  ones that slept last after them. It reads that machine only when you open the block or press its refresh, and an
  agent's row opens a page with its last answer and a box to send it a prompt.

### Changed

- In the chat box's `@` picker, `@m` lists your other machine's agents straight away, and `@d:` stands for the
  machine whose name starts with `d`; the list is read when the box opens, so it shows without a wait.

### Fixed

- On a Mac, a `tailscale serve` left behind by an arcterm that quit badly no longer blocks the peer port (or remote
  mode) from opening again.

## 1.18.20 — 2026-12-14

### Changed

- **Blocks inside blocks**, in the Agent list's By work: right-click a block's divider and pick Move into… to keep it as a
  block of its own inside another one (evo-read and evo-lab inside thesis, say). It is drawn a step in under its parent's
  divider and folds with it; drag its divider to a gap outside the parent to put it back. An initiative's block has Move
  into… in its menu too, and nothing else. <!-- big --> <!-- shot: none -->
- **Open in new window**, the first row of the ⋯ menu of Code's path bar and of the agent panel's File tab, opens the
  file in a light window of its own, at the same view and line, to read beside your work or on a second screen: Preview
  (diagrams and links work, and a link stays in the window, with Back and Forward), Source with Wrap, or Diff, refreshed
  when the file changes, with Ctrl+F to find in any of them. Pin it to keep it over other apps; open as many as you
  like; Open in Code brings the main window back to the file to edit it. <!-- big --> <!-- shot: none -->
- With Zed installed, a file link's right-click menu has Open in Zed (the file at its line, in a window on the agent's
  folder), Open folder in Zed and Show change in Zed. Zed stays open when arcterm quits.
- A brainstorm's questions now sit in a wide Brainstorm tab on the right, beside Chat, instead of taking its place;
  the review and the builder check still open in the center.

### Fixed

- In a split, clicking the ◇ initiative chip or the Brainstorm icon on a cell you had not focused now opens its tab on
  the right; before, the click only focused the cell.
- A document's Outline lights its last heading when you scroll to the end, even when that last section is short, and
  picking the first heading scrolls to the very top, so a frontmatter card above it shows.

## 1.18.19 — 2026-12-14

### Added

- **Review**, a button in the app bar beside the project switcher on the Agent surface, goes through every agent in the
  sidebar for you: a small model reads each one and writes what it did and what is left, and suggests Archive or Keep.
  Flip any agent's Archive / Keep switch, then one press archives the ones set to Archive. The ones you keep rest in "Kept
  earlier" until they have a new turn. <!-- try: review-sidebar --> <!-- big --> <!-- shot: 1.19.0-sidebar-review.webp -->
- A board's drawings row has ‹ › buttons that step to the drawing before or after.
- Right-click an agent in the sidebar to Mark as unread, or Mark as read when it has unread turns.
- Double-click any resize edge to put the panel back to its default size: the right panel, the Diff panel and its
  log split, the brainstorm rail, the Code sidebar and the Code side column.
- The model menu's More models lists Mythos 5.2 and Mythos 5.1, for accounts that have Mythos.

### Changed

- A click on a For later row in Jarvis opens the session in a Quick look dialog, so you stay on Jarvis. Its Open
  button still takes you to the full session.
- In the sidebar, a chain of agents that wait on each other now nests level by level: an agent waiting on an agent
  that itself waits sits one step further in, instead of staying at the top with "waits on …".
- Close agent is now called Archive: it stops the agent and keeps its conversation in History, where `Ctrl+Shift+T`
  brings it back. Under it, a red Delete stops a Claude agent and moves its conversation to the trash in one step
  (not for an agent in a run). Picked rows, finished runs, a landed run's ✓ and the Chat chip say Archive too.
- In By work, you can now drag the Boards and Other blocks to any place, and drag other blocks below Other.
- The ports of an agent's running dev servers sit on their own line in the sidebar, so more of them show.
- A board opens with room to read: its chats stay folded to bubbles, the right panel closes (`d` opens it), and the
  view fits a whole drawing instead of the pan and zoom you left. The panel comes back as it was when the board closes.
- A file's header in Code and in the agent panel's File tab is quieter and the same in both: the path reads as folders
  and a bold file name (a folder in Code shows it in Files), Preview, Source and Diff are icons, and Wrap, Blame, Pin,
  Back to the top, Open in Diff and the copy items moved into a `⋯` menu that shows what is on and its key.
- `Ctrl+Shift+F` on the Agent surface now opens Code's Search on the focused agent's folder, with the search box
  focused, from the terminal or Chat alike. It no longer opens the Transcript tab: click the tab instead.

### Fixed

- At a narrow window (under 1200px) the app bar fits again, so the window's Close button stays on screen: the list mode
  shows its icon only, and the RAM chip reads `10 GB · 58%` (its tooltip has the full words).
- A file name in a Chat reply now opens when the agent reached the file with `cd` into another folder, such as the main
  checkout from a worktree, instead of saying "File not found".
- An old agent in the sidebar that you have not written to no longer jumps to the top of its block when a new agent
  starts.
- In the Code view, the line pinned at the top while you scroll no longer shows the code under it through its text.
- Usage no longer sits on grey placeholders for 15–25 seconds the first time you open it after arcterm starts: arcterm
  reads the last four weeks of history in the background a couple of minutes after it starts.

## 1.18.18 — 2026-12-14

### Changed

- The Agent sidebar is 280px wide again, down from 320px, so Chat has more room.
- Chat's stop button is now a plain filled square, with no white button around it.

## 1.18.17 — 2026-12-14

### Added

- **Context popover** in Chat: click the ring at the right of the footer to see what fills the context, as a stacked bar
  and one row per group (Messages, System tools, Memory files, Skills, MCP …), each with its share of the window. A
  group opens to its files, skills or servers. Under them it shows how long the cache stays warm, the free space and
  what autocompact keeps, with Compact and Refresh. The first open reads the breakdown from Claude Code's `/context`
  (about 30 s, beside the agent). The footer's left now also shows the git branch and the session's total tokens.
  <!-- big --> <!-- shot: 1.19.0-chat-context-popover.webp -->

### Changed

- The English study pill in Chat's footer reads "English" instead of "English only · all agents"; hover it for the
  details.
### Changed

- The nav rail can drop its labels to take less room: right-click the rail, or Settings → Appearance → Nav rail → Show
  labels. Each icon still names itself on hover.
- Chat shows one button at a time while the agent works: Stop with an empty box, Send once you type. Esc still stops
  the agent.
- By work forgets a block once its last open or asleep agent closes: an old session you resume later no longer brings
  its block name back.
- The Agent sidebar is one fixed 320px wide, so titles show more. It no longer shrinks when you turn RAM or Tokens off.

## 1.18.16 — 2026-12-14

### Changed

- New agent's Model button names the model Default runs on, from the `model` in `~/.claude/settings.json`
  ("Model: Default · Opus 5.5"), and the Default row in its menu says where it comes from. Default still adds no
  `--model`, and an edit to settings.json shows the next time you open the menu.
- Chat's Send button is a filled square in the accent colour, dimmed until there is something to send; Stop beside it
  is a square too.

## 1.18.15 — 2026-12-14

### Added

- **Listen** under a study reply: it reads the reply aloud part by part, the part being read tinted so your eye can follow
  the voice, and skips code, tables and cards. Press Stop, or Listen on another reply, to end it. Without a voice on this
  machine the button is greyed and says why. <!-- big --> <!-- shot: 1.19.0-study-listen.webp -->
- **Slow read**: one long reply of your own agents a day, on the Study surface's new Read tab. You read it one part at a
  time (Listen and `w` to add a word work there too), then say in a sentence or two what it was about, and a quick check
  tells you whether you got the main point. Today's Slow read card, the Study tab's dot, the Overview's Slow reads tile
  and a step of the Study tour all point to it. The text stays on this machine, never in your synced notes.
  <!-- try: go:study --> <!-- big --> <!-- shot: 1.19.0-study-read.webp -->

### Changed

- In By work, a folded block also keeps its working agents and those with a turn you have not read in view, besides
  the agent you have open and any asking you, so collapsing a group hides only the quiet ones. Unread turns now show on
  those rows instead of a count on the folded divider.

### Fixed

- Opening a long Chat holds up the window for less time, up to half as long on a very long one: its tables and the
  pinned prompt bar no longer make the whole conversation lay out again.
- Study rail: Today and Notebook scroll their last row clear of Jarvis's hologram in the window's corner. On a
  short window the hologram covered the English hours' Off switch, and pressing it opened Jarvis instead.

## 1.18.14 — 2026-12-13

### Changed

- Agent list, By work: agents with no block are filed into blocks only while **Auto sort** is on, a switch in the
  By work menu of the app bar. It starts off, so blocks never move while you look until you turn it on.
- Agent list: picking several agents is easier to find and use. Hover a row and its status mark turns into a checkbox;
  a pick opens a bar at the top of the list with the count, **Discuss together**, **Pair** and **Close**, every row
  shows its checkbox, and a plain click picks. **Done** or Esc leaves.
- Agent list: an agent you send a message to from arcterm (a wake of a sleeping one included) moves to the top of its
  block, folder or list; one pinned moves to the top of Pinned. Nothing else moves a row.
- Agent list, By work: a pinned agent belongs to no block. A block's count is the agents drawn under it, and a pin no
  longer keeps a block of two alive; unpinned, the agent goes back to its block.

### Fixed

- Agent list, By work: a folded block (Other included) shows the unread count of the agents it hides; folding Other
  used to hide sleepers' unread turns with no trace.

## 1.18.13 — 2026-12-13

### Fixed

- Agents: closing a pinned agent unpins it, so resuming its session later brings it back unpinned; it used to come
  back pinned at the top of its folder. Sleeping still keeps the pin.
- Clicks no longer freeze the window for a moment while a long Chat is open: each press and each release made the whole
  window redraw its styles, up to a third of a second apiece.

## 1.18.12 — 2026-12-13

### Added

- When an agent waiting on your answer is scrolled out of view in the Agent sidebar, a "↓ 1 asking" pill appears at
  the sidebar's bottom edge (or "↑" at its top); click it to scroll to that agent and open it. An agent that ended its
  reply on a question counts too, and a folded By work block keeps it in view.

### Changed

- Boards in the Agent list stand in one Boards block, under a divider drawn like the other blocks': after the work
  blocks and before Other in By work, after the agents in No grouping, and at the end of each folder in By project. It
  folds like them, keeping the board on the stage and any board with a drawing you have not seen, and each board's
  second line names the agent that drew it (`<name> · closed` once that agent has closed).
- In By work, a folded block still shows the agent you have open and any agent asking you, so neither disappears when
  you collapse its group; the block's asking badge is gone, as those agents are now in plain view.

### Fixed

- Settings → Storage: Build output's size says `not sized` while none of its projects was measured, and beside a total
  that leaves some out it says how many are `not sized`; it read 0 KB beside rows that said not sized.
- Settings → Storage: Stop sizing stops at once, the project being measured included (it keeps the folders measured
  before the stop); it used to let that project finish, which on a big repo took over 10 minutes. Size all and Stop
  sizing also show their new state as you press them, not 1.5 s later.
- Sidebar: a sleeping agent's × on hover covers the end of its name only; it used to sit over the unread count (and the
  pane tag or pin) at the end of the name line.

## 1.18.11 — 2026-12-12

### Changed

- In the Agent list, a folder (or By work's top) with two or more boards gathers them under one folded Boards row: a
  click opens it, and while it is folded the board on the stage and any with a drawing you have not seen still show.

## 1.18.10 — 2026-12-12

### Changed

- An agent that sends another agent a command with `wsh agents send` (`/effort max`) is now told it did not run and
  how to get it done; before, the command arrived as words and the sender believed it had run.

### Fixed

- A Claude agent also keeps its reasoning effort when arcterm restarts or updates, and when it wakes from a sleep an
  older version put it in, however you set it (/effort, Chat's effort menu, or in Claude Code itself): it no longer
  comes back on the default (high) after you set max.

## 1.18.9 — 2026-12-12

### Added

- `wsh runs start --reasoning <level>` starts a run whose Claude agent thinks at that effort (low to max), so an
  agent that opens a run for you can ask for max instead of your default.
- Click the amber "for later" ribbon on an agent's row to clear the mark (Done), without opening its menu. A toast
  offers Undo.

### Changed

- In the Agent list's By work, each board and each council is a row of its own again, above the blocks, instead of
  sitting under a Boards or Councils divider.
- A board on the stage with none of its agents in focus has a right panel of its own: the Files tab of the board's
  project, and a file you open there opens from that project, not from the agent that was in focus before.
- Opening a board from the Agent list, Library, the board switcher or a link no longer pulls the agent it belongs to
  onto it as a bubble: drag an agent onto the board when you want it there. Open on the card an agent's drawing ends
  in, and on the board drawer's notification, still bring that agent along.
- With text selected in Chat, `c` copies it, as `q` replies and `a` asks; you no longer hold Ctrl for the copy button's
  key. Ctrl+C still works.

### Fixed

- A Claude agent you set to another reasoning effort (/effort, or the effort menu in Chat) wakes from sleep on that
  effort, instead of going back to the default.
- The Claude account shows again under the Chat box of an agent that is a bubble of an open board; only the bubble's
  narrow chat window leaves it out.
- With many agents working, the cockpit stutters less: the agent list and Chat no longer redraw every agent each time
  one agent's subagents or background tasks are re-read.

## 1.18.8 — 2026-12-11

### Added

- A sleeping agent's row shows a × when you hover it, to close the agent without opening its menu. It asks first,
  like every Close.

### Changed

- arcterm stays quicker to answer while agents work: an agent's live conversation is read into its card only while a
  card, the Sidecar or another view shows it, not on every new line for every working agent (up to 90 ms each on a
  long session).
- Opening a file in the agent panel no longer stutters beside a long Chat: the panel takes the file's width at once
  instead of sliding to it, and goes back to Overview's width the same way. Each step of the slide made Chat wrap its
  whole conversation again. Opening and collapsing the panel still slide.

### Fixed

- Agents no longer go missing from the Agent list after you restart Windows. A restart ended them before arcterm
  heard of it, so it took them for agents that had quit, and none came back.
- An agent you keep talking to after its quick run is done now comes back when arcterm restarts. Before, an update
  or a restart left it out of the Agent list.
- An agent arcterm cannot bring back after a restart now stays in the Agent list, asleep, so Wake resumes it. Before,
  it vanished from every list.
- Going back to an agent whose Chat is in front no longer resizes its terminal twice: the agent redrew its whole screen
  twice on each switch, and the terminal sat four columns narrow for a few seconds.
- With animation effects off in Windows (reduced motion), the agent panel and the Cockpit's Events panel open and
  collapse at once. They still slid before.

## 1.18.7 — 2026-12-11

### Added

- A board shows what the drawer drew while you were not looking: its row in the Agent list gets a count and a bold
  name, and each drawing you have not seen has a dot on its chip until it is in view. The marks survive a restart.
- A brainstorm whose every decision is yours offers Check with a builder on its sidebar row, so you can start the check
  without opening the agent.

### Changed

- The apps you hid from the Agent list are no longer a line at its foot: open the list's menu (By work ▾) to show
  them again. The menu names them only while one is hidden.
- An agent's edits (its card and the Diff surface) cost far less to keep up to date while it works: arcterm reads only
  the new part of a long conversation, and no longer starts git on each check when nothing was committed.
- An orchestrator run's Claude Code lead now thinks at xhigh effort, above your own default, since its spec and plan
  steer every worker. Workers and reviewers keep your default.
- arcterm starts far fewer git processes while agents work: the cards, the rail, the Diff surface and the Verify tile
  share their git reads of a checkout, and on Windows each git call is one process instead of two. Windows 11 leaks
  kernel memory with process launches, so this also slows that leak.

### Fixed

- A message you send while Claude Code shows a dialog Chat draws as a card (such as a held message from another
  session) now waits until you answer it, then goes by itself. Before, it went into the dialog and was lost while
  its bubble read Queued. The queued message's × now always removes the bubble.
- Small commands like `git diff` no longer join the Heavy jobs queue on Windows: a run could be measured with gigabytes
  of other apps' memory, after which every run of the command waited for a slot.
- A box whose label grew when a drawing landed no longer covers the box next to it: the board moves shapes apart
  before it lands, and `wsh board draw` tells the agent what it moved and any overlap it could not fix.
- Double-clicking an agent of the board on screen shows its Chat at the end of the conversation, not where you last
  read or at its first unread turn.
- Remove from board keeps the board on screen: it no longer jumps to the removed agent's own view.
- A board opens on its newest drawing again: on the first open after starting arcterm it could land on a drawing in
  the middle of the board (8 of 15) instead.
- The Agent list's By work mode files agents into named blocks again: its model call was cut off after 5 seconds every
  time, and retried every 45 seconds all day. A call that fails now waits longer before each retry, up to 30 minutes.
- With the Agent list folded, its strip and peek card show your boards again: the board in front is lit, and a click
  on its name opens it.
- Chat keeps your place when its width changes: opening a file in the side panel (or resizing the window) no longer
  throws the conversation far up or down from what you were reading.
- A long message you sent that starts with a code block folds to its first lines again: the block's Wrap and Copy bar
  no longer slides down over its first line and leaves a blank strip above it. The same holds for a code block in a
  side answer (btw), in a subagent's result, in a message of the Pair view, and in a judge's reply or pair brief
  relayed into Chat.
- The agent panel's tabs no longer run under its collapse arrow when there are more than fit: the row stops before the
  arrow, fades the edge that hides some, and scrolls with the mouse wheel.
- A quoted passage in Chat's message box shows when it holds more than its first two lines: the text ends on "…" and
  says "+2 more" in place of the total line count, which read as if the two lines were all of it.

## 1.18.6 — 2026-12-10

### Changed

- The bar over a passage selected in Chat hints only the keys that work as pressed: q and a, and Copy's c only while
  you hold Ctrl (⌘ on a Mac), since a bare c no longer copies.

## 1.18.5 — 2026-12-10

### Fixed

- arcterm opens again: 1.18.4 showed only a black window, its cockpit stopped on a load-order error before drawing

## 1.18.4 — 2026-12-10

### Added

- A board can link to another board: Copy link on a board's row in the Agent list, paste it as a shape's link
  (Ctrl+K in Edit) on another board, and a press on that shape opens the linked board, say from an outdated board to
  the one that replaced it.
- A pinned app whose page is open in Chrome or Safari keeps running: give its `tools.json` entry a `viewers_url` (a
  path such as `/api/viewers` that answers `{"viewers": N}`), and arcterm asks it before putting the app to sleep.
- The Agent list ends with "N hidden apps" when you hid an app's row: a click lists them to show again. Setup → Tools
  and the app's rail menu have Show in the Agent tree too.

### Changed

- Right-clicking a board in Library → Boards opens a menu: Open on Agent, Open chat, Rename board, Copy name and
  Delete board….
- Right-clicking a pinned app on the rail now has Stop, Restart, Keep running, Open in the browser and Edit in
  Setup → Tools, as on its row in the Agent list.

### Fixed

- Opening a pinned app from the rail brings back its row in the Agent list if you had hidden it.

## 1.18.3 — 2026-12-10

### Changed

- In the Agent list's By work, boards and councils each sit under a block of their own (Boards, Councils) instead of
  loose above the blocks.
- Folding Other in By work now hides only its sleeping agents: the awake ones stay, and the divider says how many it hid.
- A board's row in the Agent list has more on its right-click menu: Open chat, Rename board, Copy name, Open in
  Library and Delete board….
- Right-clicking an agent's bubble on a board opens a menu: Open or Fold chat, Show alone, Copy name, Copy id, Sleep or
  Wake, Remove from board and Close agent.

## 1.18.2 — 2026-12-10

### Changed

- What's new shows each feature as a card with a picture of it, two to a row, and no longer puts an icon on every line.
  The features from 1.15 to 1.18 now have their pictures.
- In Chat, with text selected, Ctrl+C (⌘C on a Mac) copies it and shows the Copy button's check. A bare c no longer
  copies.

### Fixed

- The `/` command list in Chat no longer shows on top of What's new or another dialog opened while you type. It comes
  back when the dialog closes.

## 1.18.1 — 2026-12-10

### Added

- The Study rail has a Translate card under Today and Notebook: type a word, see its Vietnamese, and add it to your
  notebook. A word you look up 3 times goes into your notebook by itself, and the card shows how often you looked it up.
- A daily English report at 17:30 on your English-hours days: a toast, and a card at the top of the Study tab's Today
  with the day's messages, mistakes, your two most common mistakes with their tip, the new words, and a short note for
  tomorrow. A day with no English messages gets no report.

### Changed

- What's new has two views. Features lists every big feature since November, newest first by month, so you can see
  what is worth trying. Releases shows each release by its date, with New, Improved and Fixed.
- Chat's selection bar is back to Reply, Copy and Ask. Add to words is still in the right-click menu.
- In English mode, "In short" and "Tóm tắt tiếng Việt" now show only under answers. A turn of 5 or more tool steps gets
  them only when its final message is over 200 words, and no summary call is made for the others.

### Fixed

- Dragging an item in the Agent list to a new place is easier: drop it anywhere over a row and it lands at the nearest
  line between items. Before, only a thin line between two items took the drop.
- English study no longer corrects the messages arcterm sends to an agent itself, such as the note after a restart, a
  run's outcome or a worker's notice. Only what you type gets a correction.

## 1.18.0 — 2026-12-10

### Added

- English only can leave a project out: `wsh study project off lab-report` stops English replies and corrections for
  the agents in that folder, while every other agent keeps them. Their chat shows `English: off in lab-report`; click
  it to put the project back.
- A brainstorm that is ready to approve shows **Approve** and **Keep talking** right on its agent's row in the
  sidebar, like Allow and Deny on a permission prompt. A kickoff shows **Hand off** instead of Approve.
- `wsh runs close <run-id>` closes the sessions a finished run left in the Agent tree, as its ✓ Close run does, and
  `wsh runs close --landed` closes every landed run of the project, so an agent can tidy them up when you ask.
- **English study mode**: an English only switch under the chat box (one switch for every Claude agent you chat with;
  `English: off` when it is off) makes your agents write at your level, Easy first and then Medium, Hard and Native,
  from your next message. Each message you send gets a correction under its bubble (a better version, the one to three
  mistakes with a short reason in Vietnamese, and another way to say it; a Vietnamese message gets its English), each
  reply has In short and Tóm tắt tiếng Việt rows folded under it, and the words worth learning land in a notebook for
  spaced review, with the English words you look up in Quick translate through its new Add to notebook button. A Study
  tab, last in the Agent rail, gives you a typed interview question each day (from your own notes folder once you pick
  one) and your notebook; the Study surface, after Usage, shows your progress, your words and the Monday recap that moves
  your level up or down. `/study` teaches a text you paste. <!-- big --> <!-- shot: 1.18.0-study-fix.webp -->
- **Tips tab**: the Study surface has a third tab, after Overview and Words, with five habits that make English stick
  (reading, learning words, the mistakes you repeat, writing, a 20-minute day). Its mistakes table lists each kind of
  slip with your own wrong and right sentence, the one you repeat most first; a tip anywhere else in the app opens this
  tab at its row. <!-- big --> <!-- shot: 1.18.0-study-tips.webp -->
- **Tips where you need them**: a correction that catches a kind of mistake that has a tip (articles, plurals,
  third-person -s, tense, word-for-word translation, prepositions, word order) shows one line of advice under the fix
  the first three times, then a small `tip` button that opens it. The Reading card for a long paste says how to read it:
  skim the first lines, or find the subject and verb of a long sentence. A Words review card shows a tip too.
- **Tip of the day** and **Words of the day**: the Study tab's Today starts with one tip a day, favoring the kind of
  mistake you repeated most this week, and lists ten new words to learn, taken from your notebook first and then from
  three built-in word lists (office and tech, IELTS, interviews), with a `Learn them` button that opens the review. A
  new word waits for the day's list before it comes up for review, so a busy day cannot pile dozens into your queue,
  and the Study tab's dot stays until the words are done as well as the typed question.
- **English hours**: English only turns itself on at 9:00 and off at 18:00, Monday to Friday, even with Chat closed;
  the switch reads `English only · all agents · until 18:00` while it is on inside the hours. Turn it off inside the
  hours and it stays off, on every machine, until 9:00 of the next working day (`English: off for today`). Change the
  hours, or turn the schedule off, in the Study tab next to the notes folder.
- **Say lines**: stuck for a word, type the Vietnamese phrase inside your English sentence (`Please clean up this
  function, ý là gộp 2 hàm lại`). The correction writes the whole sentence in English with a line
  `“gộp 2 hàm lại” → “merge the two functions”`, and the English phrase goes into your notebook. A Say line is not
  counted as a mistake.
- **Use it in a sentence**: after you grade a Words card Good or Easy, a box asks for a sentence about your work with
  that word. It is corrected like a chat message, a right use counts as one more time you remembered the word, and
  Space skips it.
- **Add words to learn, with the meaning in English**: Words has a **+ Add word** box for a word or phrase you read
  somewhere else (6 words at most, and the sentence it came from if you like). In an agent's Chat, select a word or a
  phrase and press `w` (or Add to words, in the bar or the right-click menu) to save it with its sentence, and Quick
  translate's Add to notebook does the same. A new word comes back for review the next day, and a few seconds after you
  add it gets a short definition in plain English, one close word, the Vietnamese, how it is said and what part of
  speech it is, taken from your sentence, so "run" means what it means there. Every word now shows its English meaning
  first, with the Vietnamese small beneath it; on a review card the Vietnamese waits behind a tap (or `V`), so you think
  in English first. <!-- big --> <!-- shot: 1.18.0-study-add-word.webp -->
- **Monthly test**: a Test tab, last on the Study surface, checks your writing, reading and listening once a month, in
  about 25 minutes. You write a short email, read a text and answer 5 questions, then listen to a passage (arcterm reads
  it aloud, twice at most, and the text stays hidden) and answer 3. A new test is written for your work each month, and
  your answers are saved as you go, so you can stop and come back. You get a rough level for each part and one overall
  (A2 to C1, not an official one) with two things to work on, and Overview draws your levels month by month. The Study
  tab's dot shows from the first working day of the month until you have taken it. The test never changes your level
  by itself: when its result is two or more steps from your level it offers Change level, and you decide.
  <!-- big --> <!-- shot: 1.18.0-study-test.webp -->
- **New study agent**: a button on the Study surface, and a row in the command palette, opens an English tutor: a Claude
  agent in No folder, so it cannot touch your code. It greets you and asks one easy question about your work or your
  day, then goes on at your level. It always answers in English and corrects your messages, even when English only is
  off (its chip under the chat box reads `English · tutor`); your other agents still follow the switch. Paste a text any
  time and it runs `/study`. <!-- big --> <!-- shot: 1.18.0-study-agent.webp -->
- **Study tour**: the first time you open the Study surface, eight short steps with a spotlight and a card show how to
  use study mode and how often (every day, every week, every month). `→` or `Enter` goes on, `←` goes back and `Esc`
  ends it. Take the tour again is the first row on the Tips tab.
- The words you already had get an English meaning too: the first time Words opens after this update, the ones with none
  are filled in the background, 20 at a time, and show their Vietnamese as before until then. The 450 words of the three
  built-in lists come with theirs.
- The `@` picker lists folders as well as files, and a name with spaces can be typed as it reads
  (`@EBSI Web Security Monthly…`): the list stays open while a file still holds every word.
- An agent you tell to close can close its own tab: `wsh agents close --self`. A Claude agent that ends the
  conversation closes its tab the same way. Either one can be brought back with Ctrl+Shift+T.
- A board's drawer draws a few main boxes of a drawing as hand-drawn icons (a database, a person, a shield…) with the
  label underneath, in place of a plain box; the other boxes stay plain.

### Changed

- On Windows, arcterm does much less work while its window is minimized or closed to the tray: it stops drawing until
  you bring it back. Agents' questions, landed runs, toasts, the tray icon and Sidecar still arrive as fast as before.
- arcterm runs far fewer git processes while agents work: an agent card's change count re-reads only what changed, the
  Diff and Commit lists stop refreshing while the window is minimized, and the agent panel's Servers list stops while
  you are on another view. Each catches up the moment you look.
- The memory lint card no longer shows in each agent's Chat. Memory problems are counted on the Setup badge, and the
  Memory tab's Fix all fixes them with headless Claude, with Undo.
- English study mode sorts mistakes into eight fixed kinds (Articles (a/the), Plurals, Third-person -s, Tense,
  Word-for-word translation, Prepositions, Word order, Other) in the corrections, the Overview and the Notebook's
  repeated mistakes. Mistakes logged before are sorted into them too, and none is lost.
- In By project, a project's header is drawn like a block's divider in By work: a small chevron and folder, the name
  in small text, then a thin line to the edge.
- On Windows a file or folder dragged from Explorer onto the chat box, the New agent's Task box or a terminal goes in by
  its own path, at any size, instead of being copied (which refused files over 3.5 MB and folders).
- On Windows, arcterm can be installed on a machine that already has Arc (the kaeltran16 fork) without touching it:
  it keeps its own data, its own window profile and its own single-app lock, and leaves Arc's `~/.arc`, agent hooks,
  skills and vault alone. Agents started in arcterm there run without its hooks, so they show no status or ask
  cards. An install that already had arcterm keeps its data where it was.

### Fixed

- After you approve a brainstorm and start its run, Chat no longer shows Arc's `brainstorm: run <id>` line as a message
  you sent, and the agent's reply to it no longer marks the agent unread.
- The English check no longer corrects text you quote (`> …` lines) or code blocks in your message: it corrects only
  what you wrote. A long quoted article now gets the reading help, as a long paste does.
- The English check no longer marks a sentence that starts with a small letter, a small "i" or a missing full stop as a
  mistake, in Chat and in Today's typed answer; those no longer count toward the Monday level either.
- Chat keeps your place in a reply you were part way through. Before, each time you came back to the agent, Chat
  jumped up to the start of that new turn again.
- On Windows, a board's list or a drawing turn no longer fails with "the board's file won't open" while the board is
  being saved, and an agent's drawing no longer stalls for seconds on a busy machine.
- A brainstorm's judge that fails while you have its agent asleep now tells the agent once you wake it. Before, the
  failure was typed into the sleeping agent and lost, so the woken agent kept waiting on a judge that had already
  failed.
- A board Undo that takes over a minute no longer ends another window's Undo on the same board when it finishes late.
- In the palette's Commands scope, the best match now comes first, as in All, so Enter runs it. Typing
  `c:resume brainstorm` used to pick Resume on an agent whose name held those words instead of Resume brainstorm….
- arcterm holds less memory after hours of agent work: each terminal's output, and each call that never got an answer,
  left something behind that only a restart cleared.
- On Windows, vault sync no longer opens a "Git for Windows" password dialog after every turn when GitHub wants a
  token it does not have: the sync fails and says so instead. Reading an account's token on Settings → GitHub accounts
  no longer can open it either.
- arcterm updated from one of its own terminals no longer leaves a DevTools port open that any program on the machine
  could use to drive it: only the data folder's `debug-port` file opens one now.
- On a Reviewer picks run on the fast track, a plan the lead amends after the light review keeps that review's model
  picks for the tasks it kept, instead of running every task on the lead's model.
- On Windows, the settings kept in the window (drafts, layouts, rail and Chat preferences) that read as reset after the
  last update are back: that build opened a new, empty window profile instead of the one they live in. An update
  started from one of arcterm's own terminals no longer carries that profile over into the reopened app.
- After Mark unread from here, scrolling the Chat up no longer marks those turns read again: only scrolling back down
  to them, or leaving the agent, reads them.
- A board's chat window you folded into its bubble stays folded when you pick another agent and come back to this one;
  it opens again only when you open it.
- A brainstorm's builder check or judge that finishes while you have put its agent to sleep no longer loses its result:
  the check keeps reading and hands the agent its result once you wake it.
- An agent that asks before it acts can no longer start a pi worker, which never asks: the start is refused and says to
  start a claude worker instead. An agent that skips permissions still starts pi workers.
- wavesrv no longer re-reads every run and every orchestrator dag many times a second while agents work, so it uses far
  less CPU and disk. The first start after the update builds the indexes that make this possible.
- Only the newest Chat card of a board offers Undo; an older card of the same board no longer takes back its latest turn.
- Undo on a board can no longer race a drawing that lands meanwhile: the board waits for the undo, and an Undo pressed
  while the drawer is drawing says so and changes nothing.
- A board's first `wsh board draw --model` request is drawn as the model, with no size cap and the assembly rule, not as
  an ordinary short drawing.
- Agent workers: a worker whose parent ended now closes an hour after you Acknowledge its answer, instead of staying
  asleep until you close it. Its item names the worker once (the line beside it is the worker's tab) and stays under
  its project's filter after its tab sleeps. A `/compact` typed into a pi worker no longer tells its parent the turn
  ended, a worker killed mid-turn tells its parent it stopped instead of that it is idle, a pi agent can start a worker
  that skips permissions as it does itself, and `wsh agents start --effort` refuses a level claude does not take.
- arcterm lags less, most at launch and while agents work: it no longer reads every run and every council of your
  projects in full, or Chat's highlights file, again and again to find one run, one council or one highlight. Nothing
  you see changes.

## 1.17.0 — 2026-12-09

### Added

- In By work, a press on a block's divider (Other included) folds that block to its divider and a second press opens it
  again. Every block starts open, and a folded block still shows how many of its agents are asking.
- A background shell's or detached command's peek has an Open in the panel button: its whole output opens in a terminal
  docked under the agent and keeps following the log, so you can scroll it all after the peek closes.
- The Agent rail now groups your agents into blocks, each under a thin divider with its mark, name and count: one block
  per initiative, one per topic a small model names from the agents' titles (it needs a Background AI key; without one
  the Other block says so and opens Settings → Background AI), and Other last. Drag an agent into another block to move
  it (a moved agent keeps its block), drag a divider to reorder the blocks, and right-click a divider to rename the block or
  merge it into another. Right-click an agent and pick Move to block to file it in another block, or New block… to start
  one of your own, which stays even with a single agent. Pinned agents stay at the top in a block of their own, five at
  most, and a sleeping agent with an unread turn keeps its row in its block. By work is the default for anyone who never
  picked a list; No grouping and By project are still in Settings → Appearance → Agent list. <!-- big --> <!-- shot: 1.17.0-rail-blocks.webp -->
- On the Agent surface a button beside the project filter in the app bar sets how the rail is laid out (By work, No
  grouping or By project), and names the one in use; with no grouping it is just the panel icon. It writes the same
  setting as Settings → Appearance → Agent list, so turning grouping off is one click and so is turning it back on.
- `/grill-me` turns the interview around: you bring an idea that is still loose and the agent
  questions you in waves, a whole numbered list at a time, until there is no unstated assumption left. It writes
  nothing; when the session turns out to have work in it, it offers a spec, a brainstorm or a run at the end.
- Select a passage in Chat and press `a` (or pick Ask privately in the selection's menu) to open the Ask tab on the
  right rail and ask about it on Sonnet without sending the agent anything. The answer flows in as it is written, and
  one button puts it into the agent's chat box as a draft you edit and send. <!-- big --> <!-- shot: 1.17.0-rail-ask.webp -->
- Boards can be renamed: the pencil in Library → Boards, a double-click on the board's title, or
  `wsh board rename <board> "<new name>"`. An open board keeps the new name when it saves.
- When Claude's safeguards move an agent's session to Opus 4.8, its header and Chat's model chip say so: a shield
  beside the model, its version at every width, and "safeguards" on a wide header. Hover it for the model the session
  left and the time it moved; the shield goes away once you pick another model.

### Changed

- An initiative's Run autonomously button reads in full white beside Work on, so it no longer looks disabled.
- The + under a board's bubbles opens a chat window to type in first, with a Model/Effort pick for this agent only;
  Claude starts when you send the first message. Folding it keeps what you typed, and the + wears a dot until you send.
- Hovering an agent that is on a board lights that board's row in the Agent list, so you can see which board it
  belongs to even when it is pinned or sits far from its board.
- A sleeping agent keeps its row where it was in the Agent list, dimmed with its moon, instead of moving into an
  "N asleep" group at the foot of the list or its folder. Close the ones you are done with.
- In By work, an agent you moved into a block by hand is marked with a small hand at the start of the line under its
  name, where an unread count no longer pushes it around; in a block you made yourself only the block's own name shows
  the hand.
- Opening a board no longer moves agents in the agent list: a board's bubble stays where it was, with › and its board's
  name beside it (click the name to open the board). A board's row now shows only its name, with no fold or count.
- A command an agent names inside a sentence (`! task install`) now carries its own Run button, the same one a command
  block has: it goes to that agent as a `! command`, so you no longer have to retype a command that was not in a block.
- The panel icon of the app bar's Agent list button folds the agent list and opens it again; the words beside it (By
  work, By project) open the menu of layouts. The thin strip that stood beside the open list is gone; folded, the strip
  is still there with a dot per agent and the peek card.
- A skipped chunk in the Initiative tab's progress bar is a faded violet instead of a grey that read as blue.
- The Ask tab widens with the rail's grip, like Council, so a long answer is not read in 300px. Its answers draw as
  markdown, and a quoted passage keeps the line breaks it had: it folds to three lines and opens where it sits when
  pressed, instead of hiding its full text in a tooltip.
- An Ask answer no longer carries an Into the chat box button. Select any of it instead and the floating bar you know
  from Chat appears: `q` puts that passage in the agent's chat box as a quote to edit and send, `c` copies it. One
  sentence of an answer is usually what you want the agent to act on, not the whole of it.
- Chat draws earlier messages by itself as you scroll up towards the top of a conversation, so Show earlier no longer
  needs a press and the list of your prompts fills in as you go. Opening an agent still reads no more than before.
- New agent's Model menu is now the chat box's menu: Default, then Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5
  (1–4 pick one while it is open), with Effort and More models beside it. The agent starts on the exact model and
  effort you picked, for that launch only.
- In the chat box's `/` menu, Enter on a command you typed in full fills it in as Tab does (`/btw ` waits for your
  question) instead of sending it bare; the next Enter sends.
- The Steps panel beside a scenario's screenshots (Final check and the rail's Verify) gives each step one line, its
  result and its name, instead of a long claim and a line of raw JSON under every step. A failed step opens on what
  broke — each check with what it wanted and what it got, and a count of the checks that held — and the state the
  scenario read is a short table of its fields, the raw JSON one click further. A passing step opens on a click.
- A judge's edits card puts what the judge changes first: the items it keeps fold into one "Kept · D1, D3" row at the
  bottom (a keep with a wrong or unverified claim stays in place), a Change row is marked in amber like Add and Drop,
  each edit's colored edge runs down past its reason, and a wrong or unverified count on a claims toggle shows in its
  own color.
- An initiative's count on the Initiative tab and the header chip takes deferred chunks in beside the done and
  skipped ones, so an initiative that finished with its follow-ups deferred reads full.

### Fixed
- A Chat message that ends with `\` is sent, instead of sitting in Claude Code's box on a new line.
- After Mark unread from here, scrolling that agent's Chat up no longer reads the turns you just marked: only scrolling
  down to them does.
- In a board's chat window, the model menu's Effort and More models lists open whole beside the menu instead of cut
  off at the window's left edge; the same in a narrow Chat cell.
- Chat's Show earlier draws your 10 turns before the ones on screen, instead of dozens at once in a session with many
  tool calls, and in a Claude session reads only those turns, often a fraction of what it read before; switching to another agent and back keeps the turns you drew instead of dropping back to a shorter
  part.
- New starts on the project the app bar has picked, on any surface, instead of the focused agent's project or the last
  one used.
- Library's Conversation History follows the app bar's project: the list, the search results, councils and pairs show
  only that project's, and an empty list offers Show every project.
- A board's labels no longer stay cut off at the end ("Nhánh mới (đa" for "Nhánh mới (đang") when the board opens before its font has loaded: it measures them again once the font is in, instead of leaving them cut off until you open the board again.
- Clicking a board in Library → Boards that was copied into its folder by hand (from another machine) opens its overview: it used to do nothing until arcterm restarted. Reload also reads the open board's project again.
- An agent a Monitor or a background job wakes again and again no longer piles up unread turns: wakes that follow each other count as one, and its Chat opens at the first of them instead of many turns up.
- A finished compaction no longer counts as an unread turn: the agent's badge stays as it was, and its Chat no longer puts a "1 new turn" rule above a reply you had already read.
- A judge's reply in the working agent's Chat no longer shows its picks for a question card as a raw `arc-answer` code block, and the working agent no longer receives them: they reach it only through the card, once you submit. A judge now advises on a list's A item with a `keep A<n> — …` line in its edits.
- Double-clicking the tree row of an agent that fills the stage keeps it there and takes its Chat to the bottom: on a board's bubble it used to bring the board back with the chat window over it.
- Esc closes the board viewer, and leaves a canvas, after you click inside a board: the board used to keep the key.
- arcterm no longer slows down over a few hours of use: a live transcript or Chat stream that closed stayed held in memory, about 950 of them after six hours, until the app restarted.
- An agent asleep and off screen lets go of its terminal pane, so a session with many sleepers stays light; it comes back as you open the agent or it wakes.

- The initiative pane in the Agent rail keeps its width when its content grows past the pane: opening a chunk's menu
  no longer narrows every card to make room for the scrollbar.
- A judge's card in Chat no longer covers the reply under it. A message that slid in could keep the height it slid in
  at, so a card that opened later (the newest judge reply opens by itself) was drawn over the agent's next reply. The
  same could happen to the working line under your message and to a file opened in Diff's Review mode.
- Coming back to an agent, or opening it from a board, puts Chat where you left it again. It could land far up the
  conversation instead, on a message you read long ago (the prompt bar on an old one, such as 8/18), whenever arcterm
  had let go of that conversation's loaded lines meanwhile, which looked random.
- Removing anything in Settings → Storage answers at once. The server measured the whole category again before it
  replied, so on a loaded machine a run worktree's Remove sat there for up to a minute with no toast; it now drops
  what it removed from the list and reads the folders again in the background.
- Clicking the words that point at a drawing works from a chat opened on its own: the board comes up as a column
  beside the chat and eases to the shapes, instead of the click reaching nothing because the board was not on screen.
- Selecting a sentence in Chat now takes the words that point at a drawing on the board, and an agent or run badge,
  along with it: they were left out of the selection, so a quote, a copy or a reply came back missing a word
  mid-sentence.
- Typing in the Files tab's filter keeps up with you in a big repo. The first letters of a filter match thousands of
  files, and the rail drew a row for every one of them before it could draw your next keystroke; it now lists the
  first 300, says how many there are in all, and tells you to type more to narrow it.
- A question an agent asks while the window sits unused, the display off, now shows in Chat when you come back: Chat
  no longer reads "Working" for hours while the agent waits on you.
- The time on Chat's "Working" line leaves out the time the agent's questions waited for your answer, so a turn you
  answered in the morning reads the minutes it worked, not the night.
- An agent that never got a session started — a launch that died, one that exited first, a start that was refused —
  is listed in the Cockpit's Idle list at once, on a fresh launch and after a reload alike, instead of vanishing from
  the Cockpit for its first five minutes or staying out of sight until you opened its Chat.
- A message to such an agent comes back with a toast that has a Restart button, from Chat, the agent's Cockpit card
  and the Idle list alike; before, the card and the list told you to press a Restart that only Chat has, and after a
  reload showed a raw "not a live agent session" error with the tab's id. Chat now reads "Starting…" while that
  Restart boots it, instead of "New conversation", and a message to an agent that is merely still starting says so
  and asks you to send it again once it is up.
- An agent that never got a session started no longer notifies "Finished", counts as unread or shows as finished in
  the Cockpit's Events rail: no turn of it ever ended.
- An orchestrator lead whose process ended after its session no longer reads "exited before it started a session"
  after a reload.
- An agent New held while the machine was busy now starts on the Claude account you picked for it, not the active one.
- A `/btw` asked while the agent is still working answers only your side question: before, it also answered (or
  drafted) the request the agent was busy with.
- A click on an agent in Chat answers sooner: its terminal under the conversation loads its renderer a moment later
  instead of on the click, and the pictures in a conversation you come back to show at once instead of loading again.
- An agent whose Chat opens at its unread turns, or where you left it, no longer shows the end first and then scrolls
  up by itself: it draws once, already there.
- A table in Chat no longer squeezes one long column down to a word or two a line beside a longer one: a short column
  (a rank, a name) stays on one line and the long ones share the rest, so the table is as short as it can be.
- Toasts that arrive together, or arrive as another one leaves, no longer draw over each other: each toast's place
  opens on the spring and the older ones move up with it.
- A board you drew on by hand keeps your shapes as you left them when the drawer first answers on it: they are no
  longer boxed as "Earlier drawings", and the answer lands beside them as drawing 1. A board the drawer drew on
  before drawings were frames still opens as one Earlier drawings.
- The progress bar in an agent's Initiative tab counts skipped chunks again, in a lighter grey, so its total matches
  the Chunks list below it; the ◇ chip in the agent header and a split cell's bar read the same.

## 1.16.0 — 2026-12-07

### Added

- A Final round keeps the verdict its verifier gave: a past round in the Final stage opens to that text (a failed
  round still opens to why it failed first), and a Final stage that passed shows it. The Final stage pane also draws
  `go test`, vitest and final-verify output as a Tests card above the output: passed, failed and skipped counts, and
  a row per failure with its name, where and message, five of them before "N more".
- A live Claude agent's session breakdown in the Agent rail lists its MCP servers and skills, each with a switch: an MCP server turns on or off through Claude's own `/mcp`, a skill for this project (or, with the globe, every project) as `/skills` does, and each row shows what the session reports, with the reason when a change did not take. <!-- big --> <!-- shot: 1.16.0-session-toggles.webp -->
- An initiative can run on its own: Run autonomously starts its conductor, which settles a short kickoff with you, then splits the work, drives each chunk through workers and autonomous runs, and asks you only when it is stuck. <!-- big --> <!-- shot: 1.16.0-conductor.webp -->
- An autonomous initiative can land on its own branch and be merged once at the end, with Check and Verify on the merged result.
- You can Pause an autonomous initiative (live runs finish, nothing new starts), and its conductor checks in with you when the initiative grows to twice the chunks it started with; Keep going, Stop, Resume and the done report are cards in Waiting on you, with the conductor's state and a control band on the initiative in Jarvis.
- An agent can start a worker, a real agent in its own tab nested under it, which it hands turns to and hears back from; each start asks the Token burn gate.
- The Agent sidebar is a flat list you order by dragging; Settings → Appearance → Agent list brings the folders back. A board's row now folds its agents. <!-- big --> <!-- shot: 1.16.0-agent-list-flat.webp -->
- The Jobs popover says how long a heavy command usually takes here ("usually ~1m", from its last runs), turns it
  into "longer than usual" once a run goes well past that, and tells the next job in line its turn ("turn in ~40s")
  when it waits on a busy slot. A wait on low memory shows no time: nothing in the queue can tell when RAM frees.
- In Chat, a click on a quote in your message scrolls to the reply it came from and lights the passage up for a
  moment; one whose source is no longer above it says "Not found above". A quote from a file (its `path:N-M` line)
  stays as it was.
- In Chat, `@` lists your other machine on the tailnet too: `@desktop`, `@máy` or `@m` shows its row, a pick steps
  into its agents (awake first), and an agent picked there goes in as `<machine>:<tab>`, which the agent reads over
  the tailnet with `wsh agents read`.
- Each project in the Switch project menu has an Open overview button beside its remove button, which opens that
  project's Overview from any surface.
- A Claude agent offers a judge at the end of a reply the next step builds on (a count, a result, a fix), with what a
  judge has cost on this machine; type yes and the judge opens on that reply when the agent's turn ends.
- The board drawer can answer a flow, a lifecycle or an architecture as a graph that the board lays out itself, each box
  sized to its words and each arrow label given its own place, so no label lands on another; asking it to change such a
  drawing draws it again in the same place.
- Memory checks now apply the routine fixes themselves (trimming a memory, deleting a stale one, merging two, linking an
  unlinked one) and say so in one line on the project in Setup → Memory, with Undo all; a change you undo is kept as
  is, so the next check leaves it. Moves into a repo doc, the split and Reviews still wait for you.

### Changed

- A finished task's Changes on the rail show the diff of the commit its lane landed as: the task's own files first,
  with diffs that open and Open on Diff, then the commit's other files under "Also in this commit"; a finished
  verifier's row lists the run's changes up to the commit Final verified. A task with no commit to read keeps the files
  it sealed, with a line saying why.
- The run's lane rows say how long a task has been working ("working · 12m"), asking ("asks you · 3m") or failed
  ("verify-failed · 2m ago"); a row without that time keeps the bare word.
- A pair's judge now answers with edits to the agent's list (keep, change, drop, add), each with the claims it checked in the code marked held, wrong or unverified, and Chat draws them as a Judge's edits card with a +/−/~ count; a row whose claim is wrong or unverified opens on its own.
- Jarvis's All initiatives list runs under project headings when no project is picked, with the initiatives that have
  no project last.
- A live run's card in Jarvis's Activity shows how long it has been in its state beside the state word, not how long
  ago it started.
- Pausing an autonomous initiative no longer raises a toast: the pause is yours, and its card still waits in Waiting on
  you.
- An agent in a judge pair opens its right panel on Decided, not Overview, until you pick another tab.
- The Decided tab stays after a judge pair ends, read-only, so a D item the agent names later can still be looked up.
- Switching agents answers at once: the row lights up as you press, the agent you left stays until the new one is
  drawn, and holding an arrow draws only the agent it stops on. Chat opens on the conversation's last turn or two,
  then reads the rest of its last few hundred lines (it read the last 2,000, often several MB, before drawing
  anything), and earlier ones when you press Show earlier. An agent not opened lately no longer flashes a loading
  skeleton, and resting the pointer on its row reads it ahead of the click.
- A board's drawer is no longer refused for a label over 12 words, which on a Vietnamese label meant 12 syllables: it
  is still asked to keep labels short.
- A board's chat window shrinks back into its bubble when you fold it (the Fold button or a click on the bubble), instead of vanishing at once.
- The rail Verify tile's "Open the N screenshots" opens them in the screenshot viewer, on that scenario with its steps
  beside the shot and the other scenarios of the same run as tabs, instead of the contact sheet in the File tab.
- Plan to review on the rail lists each proposed chunk on one line with Accept and Drop always shown, and opens one at a
  time (the first, until you open another) with its whole title, note, priority, Rename, Accept and Drop. Its card no
  longer repeats its heading, the initiative and the agent's name, or the whole title under Continue; with one proposal
  the buttons drop the "all". Chat's plan card loses the same repeats.
- A double-click on an agent's row while its board is open shows the agent alone, its chat the whole stage; the board
  stays open, and another double-click puts the chat back over it.
- A `/btw` card in Chat is quieter: while it asks it shows only the pulsing lines, and "not in the conversation" moved
  from its footer into the btw tag's tooltip.
- Tooltips look the same everywhere, and one that lists things (the servers an agent left running, token use,
  hidden tabs) puts its heading first and each item on its own line, a long command cut short instead of wrapping.
  Color marks what matters: ports in green, each hidden tab's state in its dot's color, token use by its level;
  shortcuts show as keycaps.
- A board's tools (Copy view, Export, Model frame, Edit) moved up into its header, so the row of drawings under it
  has the whole width. Reading a drawing part by part is now a pager at the foot of the canvas, with a dot per part
  and the part's name as a menu of every part; it stays clear of an open chat window.
- New agent shows only the projects you used in the last 7 days, have an agent running in, or picked, plus your 3
  most recent; the rest are behind "+N more" (or `/`). The project chips are lighter, with no outline.
- In the flat Agent list, the project under a row's name is quieter, in the same grey as the model beside it, and an
  agent or terminal with no project reads "no folder", fainter still, so it no longer looks like a project of that name.
  When the line is short, the model gives way and the project reads whole, instead of both being cut.
- The phone's chat reads like the desk's Chat: a stretch of tool calls folds into one row with a summary and its time
  (tap it for its steps), slash commands, skills and `!` commands show as chips and cards, a command opens to its output,
  a subagent step names its type, and compactions, interrupts and Arc's own messages have their own rows. Edits, reads
  and searches stay one line, with no diff.
- A pi session on a model with a 1M-token window compacts once it has used 20% of the window, when it settles,
  instead of carrying hundreds of thousands of stale tokens until the window is nearly full.
- A chat window open over a board now stays open while you drag, scroll or draw on the board, instead of shrinking to a
  strip. When the board moves the view itself (stepping through parts, picking a drawing, following a link, Esc back to
  the whole drawing), it centres what it shows in the part of the board left of the window, not behind it.
- The phone page lists agents by project, handed over or not, and a question an agent asks shows in that agent's own row,
  answered there with a tap when it has options. An agent on the phone that waits for approval shows Approve and Deny in
  its row too.
- A subagent's step in Chat shows what it is doing now and opens it.
- A run's wait reaches the pet, the taskbar and the system notification only once the session that started the run
  can't take it: while that session works, the wait is held and shows only in the lists (Needs you, the Brief, the
  palette); it comes to you when the session ends its turn, or 5 minutes after it first showed if that session only
  watches background work. A run started from the Cockpit, or from a session that is gone, reaches you at once.
- A run card says whose turn each of its waits is: "Review task · your turn" lights the card up, and "Review task ·
  api-agent has it" says the session that started the run (here api-agent) still holds it, and its tooltip says when
  it comes to you.
- A run card stays on the Cockpit while its land is under way or held (queued, resolving or held), not only until its
  tasks finish.
- A live worker row on a run card shows that worker's diff (`+added −removed`); pressing it opens the worker's Diff.
- A run card keeps showing its lead's live transcript while the card stays, even once the lead has sat idle for over 5
  minutes, instead of an older saved copy of it.

### Fixed

- A judge arcterm opens for a judge pair no longer shows up in Claude Desktop's Import Claude Code CLI Sessions, as a
  run's workers already don't.
- Opening a board with no agent on it from the sidebar no longer leaves the agent you were on marked too, and clicking
  that agent's row brings it back; before, the board stayed in front until you picked another agent and came back.
- In New agent, "+N more" and / open the project search with every project listed to pick from; before, the box said
  "15 of 15" but still showed only the last used few until you typed.
- A heavy job whose RAM estimate is more than the machine has free now starts on its own once no other heavy job is
  running, instead of waiting in the Jobs queue for hours and holding every job behind it.
- A heavy job's measured RAM figure stops at a quarter of the machine's RAM (the Jobs popover says "capped"), so one
  run measured wrong no longer makes the command wait for RAM it never uses.
- Once you hand an initiative off to its conductor, the "Hand off to the conductor" card leaves Chat and the
  Brainstorm tab, and the conductor no longer reads as waiting on you; before, the card stayed with Hand off lit, and
  pressing it failed with "already handed off".
- An agent that exits before it starts a session keeps its tab instead of closing it 2 seconds later: Chat says
  "Claude exited before it started a session" (with the harness's own name) and gives its exit code and how long it
  ran, or "failed to start", the last lines it printed, and a Restart button. The exited state stays after a reload or
  a restart of arcterm.
- A message you send from Chat to an agent that exited before it started a session comes back to the box with a note
  to press Restart, instead of hanging as a pending message that hid the Restart button; before, a long or multi-line
  message was sent to the dead terminal and the text was not given back.
- After an update, a conductor or an agent that arcterm starts itself (`wsh agents start`, a restored agent) gets the
  new build's skills at once; a conductor started before you opened any agent failed with "Unknown skill:
  arc:conductor".
- A `! command` that restarts arcterm (`! task install`) no longer shows twice in Chat, once with "its output was not
  kept" and once with its output, when the transcript did keep it.
- A judge pair no longer pauses on "no new points" when the judge's last reply was written before it read the working
  agent's newest message: the judge reads that message first, so a point in it is not lost and the pause no longer
  offers a Resume that only hands it over.
- Clicking a file:line link again, after scrolling away in the file it opened, scrolls back to that line in Preview and
  Source, instead of leaving you where you were.
- A board's chat window opens where you left its conversation when you come back from another agent, instead of
  somewhere else in it.
- Remove from board on a board's last chat unlinks them for good: opening the board no longer attaches that chat again,
  and the board shows No chat until you pick one or drag an agent onto it.
- In Chat, a selection dragged from the margin beside or under the text starts at the line you pressed beside, instead
  of far up the conversation and taking in everything from there.
- A Canvas card in Chat draws its board pictures as soon as it comes on screen, instead of sitting empty for a while,
  and a board picture in Chat or the brainstorm rails shows a placeholder until its page has drawn.
- A triple-click on an agent's question selects just that question, without a highlight band running down past the
  options to the answer field.
- In Chat, a judge round's tinted band and bar end just under its last row instead of running into the
  Working line below it.
- A board an agent draws joins the Agent list right above that agent's row instead of at the top, so opening it no
  longer lifts the agent you are reading to the top of the list.
- Chat no longer jumps back up to the start of the last reply while you read it: it goes to your unread turns once
  when the agent comes on screen, and a Chat drawn again after that (its transcript read again, its window opened
  over a board) stays where you were.
- With the Agent tree folded, its peek card lists the agents on a board in a frame under the board's name (a click
  on the name opens the board), and the strip joins their dots; before, they were missing from both.
- A visual in Chat that is wider than the conversation scrolls sideways instead of being cut off at the right edge.
- Right after arcterm starts, an agent it brings back (or one asleep) keeps its conversation's name in the tree instead
  of reading its project's name until it reports in.
- A failed step in Chat keeps what it was run on readable: the long error beside it is cut short first.
- A tree row too narrow for an agent's server port no longer shows it cut (":518("): it shows only whole ports, or just
  how many.
- Ctrl+C stops a running command in a PowerShell terminal even when arcterm was opened from a terminal that ignores
  Ctrl+C, such as an agent's shell.
- A question that was escalated to you can be answered from the phone, and the phone no longer buzzes a second time when
  a question escalates.
- Approve and Deny on the phone answer the permission prompt it showed: a tap that the agent has moved past is refused instead of answering its newer prompt.
- A folded turn that spawned subagents reads "spawned N agents" again, not "used N other tools", and each subagent step heads with its type.
- Usage keeps counting a session after its transcript is cleared in Storage or purged by Claude Code, with its title and its run.
- A run's timeline says what a worker asked and what it was answered, not only that it asked.
- Sending a mark from a canvas no longer fails with "Couldn't capture the board: The source image could not be
  decoded" after a hiccup in the app's internal messaging.
- arcterm no longer fails to start on a busy machine because clearing its temporary files at startup took more
  than 2 seconds.
- In a project that is a subfolder of its repo, Diff history now lists the files a commit changed elsewhere in the
  repo, instead of showing 0 files for it.
- The ⚖ Judge this reply menu no longer runs off the top of the window when the project has many agents: it fits the
  room it has and the list of live agents scrolls. It also stops listing earlier judges that sleep out of sight in the
  tree; the newest one of this conversation is still offered first, as Wake.
- The Agent badge on the left rail no longer counts a pair's judges, whose answers go to the agent they judge: it said
  9+ while the tree showed only 2 unread, because judges resting out of sight in the tree still counted.
- Under a one-project filter, the Cockpit's Needs you strip shows that project's initiative cards (a conductor's
  check-in, paused and done cards, a review, a due chunk, a plan to review), which named no project and so vanished.

## 1.15.0 — 2026-12-03

### Added

- When an agent with a judge ends its reply in a question card, the judge is shown the card's questions and answers
  them: its picks are filled in on the card, with a line under each question saying what the judge chose and why, or
  that it left the question to you. Nothing is sent until you press Submit, and an answer you already gave stays.
- Agents can list, read, message and wait on the same project's agents on your other machine over Tailscale (`wsh peer on` on each machine, then `wsh agents send <machine>:<tab>`).
- A chat window open over a board now steps aside while you work on the board: drag, scroll or press a tool key on the
  canvas and the window tucks into a slim strip beside the + button that shows the agent's name and state, never its
  messages. Click the strip or the bubble to bring the window back. The new Split button in the window's bar puts the
  chat in a column beside the board instead, so it covers nothing; the board keeps your choice. <!-- big --> <!-- shot: 1.15.0-board-chat-split.webp -->
- A command an agent moved into `wsh detach` now shows under that agent in the Agent tree, so you can tell which agent started it. It reads `detached · running` with how long it has run and opens its log on a click. When the process exits the row stays as `detached · stopped` with the last line of its log, until you dismiss it. A plain terminal's detached commands show under that terminal.
- When a builder check changed two or more decisions you had confirmed, its card in Chat has Keep all N changes beside
  Approve, as the Brainstorm tab's review does, so you no longer keep them one at a time.
- Hovering a run's row in the Agent tree lights the agent that started it, or the folded `N asleep` row or folder that
  holds that agent, so you can tell where a run came from.

### Changed

- A board's chat window is calmer and roomier: no Skim or Focus read buttons and no highlights in it, a one-row message
  box with the board as a small mark beside Send, no account under the box, and the window and its split column 400 px
  wide (the window 600 px tall).
- In Chat, the suggested pick and a judge round reading the same reply share one card under it, and that card sits inside the round's band instead of half outside it.
- A board's menu in the Agent tree has one Close in place of Close board and Remove from list. Close shuts the board
  and takes its row out of the tree until the agent draws on it again or you open it. The × on a board's header does
  the same, and the board stays in Library → Boards.
- Library → Boards shows a board's overview when you click it, whether its agent still runs or not: a large preview,
  who drew it, its counts, History and Open conversation. Open on Agent takes it to its canvas. Open beside Chat… is
  gone: pick the chat in the board's header on Agent instead.
- Code blocks in Chat are colored by their language: Python, Go, Rust, JSON, SQL, YAML and the rest get their own
  keywords, comments, multi-line strings and function names, with function calls in blue, types in cyan and keywords
  in a stronger purple.
- In a pair, the working agent's reply no longer repeats its whole list: its `arc-pair` block holds only the items that
  are new or changed (and `drop 4` takes one off), so a long list no longer adds dozens of lines and tokens to every reply.
  Decided and the Pair list card in Chat still show the whole list, and a paired Claude agent gets the list back after its
  session is compacted.
- Memory lint is now a card in Chat, at the top of a session, with Fix, which sends Claude the list to work through, and snoozes for 1 day, 7 days or for good. Claude no longer mentions lint in its first reply, so a session that finds issues no longer opens with that reminder.
- An asleep agent that handed its work to a run (one it started with `wsh runs start`, or its brainstorm's Approve)
  now folds into its folder's `N asleep` row at once instead of after 5 minutes. When the run ends it comes back out
  and stays out until you open it, so you see that the run it started is done.
- A Reply's quote in Chat's message box is now a block as wide as the box, in place of a small chip: a bar on its left, the passage's first two lines, and how many lines it has when there are more. Your question goes on the line under it, and the whole passage still shows when you hover over the block.
- A slash command or skill you send is now drawn in Chat as the same pill the message box shows, with its arguments after it in plain text, in place of a grey code block, and the pill heads the card of a command that printed something. Skills, plugin commands and your own commands are purple with a ✦, in the box too; Claude Code's built-in commands stay the accent colour.
- The hologram no longer turns into the amber sphere when an agent asks you something. It stays the same form: it
  dims and turns away, and a filled marker in the asking colour stands on its upper left rim until the question is
  answered. Off the Jarvis surface a waiting question no longer keeps it drawing.
- An agent's chat window on a board is smaller (360×470, was 400×620), so it covers less of the board. Skim and Focus
  read are in the window's top bar, the board's chip sits inside the message box, and the line under the box keeps to
  one row. While a board shows, Jarvis waits at the bottom of the right rail, open or collapsed, instead of on the app
  bar; with no rail on screen it is still on the app bar.
- Opening a new judge for an agent no longer jumps to the judge's terminal and back. You stay where you were, the agent's
  row says "judge starting…" until the judge is ready, and the judge never shows up as a row of its own.
- Double-clicking an agent in the Agent tree now also takes its Chat to the end of the conversation, as well as putting
  the keyboard in its box. A single click still opens the agent where you were reading.
- Notes save as you type. The rail's Note button (and `Mod`+`Shift`+`N`) opens a small panel beside the rail, as
  Translate does, instead of Search: one box whose first line is the title, with your latest notes under it to click
  and edit. In Search's Notes, `Enter` edits a note in the right pane in place of its preview, and `Mod`+`C` copies it
  as markdown. There is no separate title field and no Save step any more, so nothing is lost when you close.
  <!-- try: new-note -->
- In New agent, when the machine is busy the warning is a short amber note beside Launch agent ("RAM high · will be
  held"), the full reason on hover, instead of a line in the middle of the dialog.
- On a Mac, a single-key shortcut hint now shows the key in lower case, as you press it (`q` and `c` on the reply and copy buttons over selected Chat text). Shortcuts with ⌘, ⌃, ⌥ or ⇧ still show the letter as a capital.
- Closing the agent you are on now goes back to the agent you were on before it, instead of the row below it in the sidebar, which could be an agent asleep. With no earlier agent to go back to, it still takes the row beside it.
- The hologram on the "Setting up arcterm" screen keeps moving while arcterm loads. It used to freeze and jump, because it was drawn by the same thread that was busy loading your agents.
- arcterm opens faster when many runs have ended. A day after a run is done or cancelled, the next launch parks the sessions it left open: they stay stored with their conversations, but the Agent tree no longer loads them (on one machine 1,517 of 1,679 sessions were such leftovers, and the window stood still for about 12 seconds of each launch). `wsh agents unpark --run <id>` or `--all` brings them back.
- Drag an agent from the tree onto a board to make it a bubble of that board: the board shows alone, its agents are round
  bubbles in its corner (click one to chat in a window over the board), and the + after them starts a new agent there,
  its chat window open at once so you can type while it starts. Dock in a bubble's window shows that agent alone again.
  A board no longer splits beside an agent, and the Focus board button is gone from the agent header.
- In the Agent tree, the agents that are bubbles of a board sit under that board's row, one level in, with their judge
  and check rows. A bubble that is asleep stays there instead of going into the folder's asleep group. Clicking such an
  agent shows it full size when its board is not on screen; with the board on screen it opens as the board's bubble.
  Remove from board in its right-click menu makes it a plain agent again.
- A file path in Chat that opens a file shows a dotted underline before you hover it.
- In a paired agent's Chat, the exchange with the judge sits on a light blue band: the reply you asked the judge about,
  and each of the judge's replies (with a blue ⚖) with the agent's answer to it. What you go on asking the agent under it,
  and its replies to you, keep their plain look. The ⚖ beside Send is blue while the judge reads.
- A judge you wake again for a later round continues the earlier round's bar and blue background in Chat, through the
  turns between them; a new judge agent starts a block of its own.
- While the pinned message at the top of Chat is in a judge session, a row above it shows ⚖ and the first line of the
  reply the judge is judging; a click takes you back to that reply.
- In the Judge & you list, each judge reply sits one level in under your message before it, and your message folds
  them away with its chevron (or → and ←). The list opens with only the group you are reading unfolded.
- The prompt bar at the top of Chat (your message, its counter and the list of prompts) stays up as you read: it no
  longer goes away while that message is still on screen or when you reach the end of the conversation.
- Open in a session's Quick look on a project Overview now puts the session back in the sidebar as an asleep agent, with its conversation and a box to wake it, instead of opening its transcript in Library. A session that cannot sleep still opens in Library, and Open transcript in the row's menu still does.
- arcterm reads less at launch when a project has thousands of runs: the run lists behind History, the `@` list and
  `wsh runs` leave out each run's report and the sections of its sealed record, which open with the run itself (on
  one machine a launch read 6 MB of run lists instead of 32 MB).
- arcterm reads less at launch and while agents work: the Agent tree reads each agent's conversation for its
  subagents, background tasks and compactions only, not the whole text (the 40 latest conversations on one machine
  came to 6.5 MB instead of 50 MB).
- arcterm sends less while Storage scans: each update from a scan or a build-folder sizing carries only the lists
  that changed, not the whole list of old sessions again (one scan's six updates came to 0.9 MB instead of 4.7 MB).
- While a board is open, Jarvis moves from the bottom-right corner, where it covered the board and its bubbles' +, to
  a button on the top bar beside Sidecar. Click it for the same panel. It turns amber while an agent asks you
  something, and Jarvis goes back to the corner when you leave the board.
- A passage you Reply to in Chat sits in the chat box as one line, where you put it: its first words and how many lines
  it has, the whole passage on hover. Quote, ask, quote, ask keeps each question next to its passage; ← or a double-click
  opens it to edit, and the agent still gets the passage as before.
- The right-click menu on text selected in Chat is narrower: Reply and Copy show their keys (`q`, `c`), which work with
  the menu open.
- Labels, counts, file names, branch names and menu descriptions are no longer in the code font: context-menu
  descriptions, the image zoom figure, the Code peek card's header and commit message, the Changes rail's file rows and
  totals, chunk numbers, the doc-review card's path, the Workflow lens's facts and tags, and a few more. The code font
  is kept for code, commands, keys and ids.
- An agent that falls asleep joins its folder's "N asleep" group after 5 minutes instead of 15.

### Fixed

- A builder check's usual and longest times leave out the time the computer slept while a check ran, so one check
  left over a closed lid no longer stretches the bar for every check after it.
- An agent whose pair has ended no longer keeps ending its replies with a pair list after its conversation is compacted,
  nor writes one as a raw `<arc-pair …>` tag in Chat: arcterm tells it the pair is over.
- Copy under a reply in Chat (and Copy text, Copy conversation) no longer takes a pair's list or a judge's marks, the
  cards drawn under the text: only what the agent wrote.
- A brainstorm whose run you queued no longer shows as asking you ("review builder check" and the ? mark in the
  Agent tree) while the run waits in the queue: its line says "run queued" until the run starts.
- While a builder check runs, its clock in a brainstorm now shows how long checks here usually take and the longest
  one took, and says when this one is taking longer than usual. It had shown only the time running.
- In Chat, a code block's Wrap and Copy row now sits right under the pinned message, with no thin line of the code
  scrolling past showing between them.
- An agent whose reply Claude's safeguards stopped, and that goes on by itself (it retries once, then Opus 4.8
  answers), no longer shows "Waiting on you in the terminal" in Chat with its last message in it while it works.
- A brainstorm decision the agent only added to no longer reads as rewritten whole when its text ended in a sentence
  in brackets, such as "(… not confirmed yet.)". What it had is kept, and only the new sentences show as added.

- Coming back to an agent that replied while you were in another view, Chat opens at the message you sent with the new
  reply under it, and never higher up than your own last message.

- Chat no longer jumps up to an earlier turn when you come back to an agent you were following at the end while
  arcterm's window was in the background. When Chat does open at the turns you missed, their "N new turns" line now
  shows below the pinned prompt instead of under it.
- Closing an agent no longer drops you onto a board when the agent shown next is one of that board's bubbles: it
  shows on its own, as it does when you pick it in the Agent tree. It still opens over the board when that board was
  the one in front.
- A table in a narrow Chat no longer squeezes a column of commit hashes or code into one letter per line: each stays
  whole, and a table too wide for the panel scrolls sideways.
- A file link in Chat such as `loop.py:273` opens again in a conversation you continued on another machine. The
  conversation names the file by both machines' paths, and arcterm took that for two files and showed "File not found".
- A brainstorm whose run is paused says "paused" in the Agent tree and on its Run step, not "building".
- A builder check, a judge or a run's worker on Claude no longer stops to ask whether to switch models when Opus 5.5's
  safeguards flag a message, and so no longer waits there until you happen to press a key. It goes on with Opus 4.8,
  even when your own Claude settings say to ask each time; your own agents still ask.
- A brainstorm whose Approve started its run no longer stays on "review builder check" after the run starts:
  arcterm checks that the agent wrote the run down, tells it once more when it did not, and notes it on the run's
  timeline if it still does not.
- A finished orchestrator run no longer sits on "Wrapping up" when its lead writes its final report without
  completing the run: after 10 minutes at its prompt the lead is reminded to complete, and if it still does not, the
  run's timeline offers Relaunch lead.

## 1.14.0 — 2026-12-01

### Added

- A folded folder in the Agent tree, and a folded "N asleep" row, show how many sessions in it you marked for later,
  with the same amber ribbon, so folding no longer hides a mark.
- Sleeping agents fold away: each folder of the Agent tree gathers its sleepers into one "N asleep" row at its foot,
  folded at first and remembered per project. An agent joins it 15 minutes after it falls asleep, so the one you just
  put to sleep stays in sight. Click a sleeper inside to open its Chat as before; one still asking you or whose wake
  failed stays in the folder.
- Pin to top, in an agent's right-click menu: a pinned agent stands at the top of its folder, under the pinned councils,
  and stays in sight when it falls asleep instead of folding into "N asleep". It keeps its pin when its session is
  resumed.
- Links in the message box: a web address typed or pasted in Chat's box or the New agent Task box shows as a link, and
  Ctrl+click (Cmd+click on a Mac) opens it in the browser; the text sent to the agent is unchanged.
- The app bar's RAM chip shows the machine's CPU beside the free RAM ("3.8 GB free · 30% CPU"), amber from 90%; Float's
  ledge shows it short ("3.8 GB · 30%").
- Text selected in Chat (an agent's or a council's) gets a Copy button beside ↩ Reply, with a `c` hint: pressing `c`
  copies the selection, and the button shows a check for a moment.
- Pause the judge: while a judge round runs, ⚖ ⏸ beside Send pauses the judge; once the round is paused it reads ▶
  Resume judge, and a message you send instead ends the round as it reaches the agent.
- Fold the judge in Chat: the chevron on a round's ⚖ line folds the turns of that round into a card that names the
  judge, how many turns are folded and what the round agreed and left open; older judge reply cards fold to one line
  (the newest stays open).
- Start a new agent from the phone page: pick a project, type a goal, pick a model, and chat with it there. The phone
  chat no longer jumps while an agent streams, loads older messages as you scroll up, and answers a Token burn card in
  place. <!-- big --> <!-- shot: 1.14.0-phone-new-agent.webp -->
- `wsh jobs hold` holds the heavy-job queue: nothing waiting starts, jobs already running finish, and Run now still
  starts one. The Jobs chip says "held", and Release in the Jobs popover (or `wsh jobs release`) lets the queue go.
  The hold stays through a restart.
- Clean Slate stops every agent at once: `Ctrl+Shift+Backspace` (or "Clean Slate: stop every agent" in Search)
  first counts what it will stop, then pauses every running run (never cancels one), puts every agent outside a run to
  sleep (a working turn gets Esc first, a question it waits on is kept) and holds the job queue; services keep running.
  Its report lists what stopped, every checkout left with uncommitted files and anything it could not stop, and a
  Clean Slate row in Needs you keeps Resume, which brings it all back in the order it stopped. `wsh cleanslate
  stop|show|resume` does the same from a terminal. <!-- big --> <!-- shot: 1.14.0-clean-slate.webp -->
- Boards can assemble one model in one frame: `wsh board draw --model` (or the Model frame button in the board's strip)
  makes a drawing the model, and every later turn builds into it with no cap on its size; a growing model pushes the
  drawings beside it aside. Any drawn turn can be undone whole from History or its Chat card, leaving shapes you edited
  since as they are.
- Pick the model in New agent: with Claude Code, a Model menu beside the account (or `Alt`+`M`) runs this one agent on
  Opus, Sonnet, Haiku or Fable, also when resuming a session or holding it for later; your default in Claude Code's
  settings is left as it is, and a reopened agent stays on the model it was started with.

### Changed

- An agent marked for later shows a small amber ribbon hanging from its row's top-right corner, in place of the grey
  bookmark after its name.
- Rest the pointer on a Board chip of a brainstorm question in Chat to see that board small above it, so the options
  can be told apart without opening each one; a click still opens it large.
- A folded "N asleep" row shows how many finished turns its sleepers have that you have not read, added up, so an
  answer from a sleeping agent is not hidden by the fold.
- A project whose agents are all asleep is one row in the Agent tree: no "N asleep" row under it, the project row
  shows the moon and how many sleep (with their unread count), and opening it lists the sleepers.
- In Chat, the tool calls an agent is running show open under their line, so you see it at work without a click; they
  fold back to one line once the agent moves on, and a click either way keeps your choice.
- New run's Orchestrate band has two columns, Start from on the left and Workers at once and When on the right, so the
  dialog is shorter.
- New agent is smaller: the agents are chips under the Task box (Alt+1–3), the projects are chips too (the nine last
  used, the rest behind "+N more" or `/`, each with a count of agents running there), and the Start and Session columns
  are gone. Resume… (Alt+R) opens the past sessions on the latest one, and the footer's one line holds Quick run,
  Orchestrate, Tool and Council on their Alt keys.
- A Pair list item's badge reads as its number, `Reopened #7` or `Agreed #4`, so it no longer looks like a count.
- The composer's judge button is one ⚖, bright while the judge reads the agent's replies and grey once it is paused,
  instead of ⚖ ⏸ and a ▶ Resume judge pill.
- arcterm's backend starts while the window is being built instead of after it, and settles the runs the last session
  left once it is up instead of before, so the cockpit should appear sooner when arcterm opens.
- In a split, each name shows once: the agent's header moves into its own cell as that cell's bar (one line), and a
  board's header is its cell's bar, so the board no longer has a second bar repeating its name and its chat.
- A board's top is two rows with one job each: the board (its name, history, the chat it reads as an icon, Expand,
  Close), then the drawing in view (its drawings, its ‹ parts ›, Copy, Export, Model frame and Edit).
- arcterm's backend starts while the window is being built instead of after it, so the cockpit should appear sooner
  when arcterm opens.
- A prototype's A/B/C chip sits just above the part it swaps instead of over its corner, so it no longer hides that
  part's buttons, the letter showing is filled in the accent colour, and ‹ › at its ends step to the previous or
  next variant.
- New project shows the newest project folders on disk before you type, so a repo you just made is there without
  searching for it, and a Rescan button looks for folders again without closing the dialog.
- The top bar's button beside New opens Sidecar now, from any view. Folding into Sprout or Jarvis stays on ⌘M / Ctrl+M
  and the window's − (yellow light on a Mac), and its options are in Settings → Jarvis → Folding.
- Chat takes files dropped anywhere on the conversation, not only on the message box: they attach to the box as before.
- A Pair list card in Chat names each item with a badge (Ask 27, Open 3, Agreed 4, Reopened 2, New) in place of the
  bare codes A27, O3, D4.
- A brainstorm question whose options differ in structure (which model plays which role, what feeds what) gets its
  options drawn side by side on the topic's board, linked from the agent's reply; "vẽ lên board" in the answer box
  draws without answering the question.

### Fixed

- An agent whose process crashes (the machine running out of memory, for one) no longer vanishes from the Agent tree
  with its tab: it stays, asleep, reading "Crashed at …", outside the "N asleep" group, and Wake resumes its
  conversation, telling it to carry on when the crash cut its work short. Switching the Claude account no longer fails
  a run whose lead it restarts while the lead is still writing its plan.
- `wsh runs show`, `land`, `cancel` and the other commands that name a run find it by the 8-character id a run's
  notice gives, and answer at once: each one used to read every project's whole run list, up to 30 MB a call, which
  slowed the app while an agent kept checking on a run.
- A board's Copy button works in the board viewer Chat opens from a pick card or a Canvas card, and on the brainstorm
  band's board: it did nothing there before.
- Notifications show over an open dialog: an error raised from inside one used to hide behind it.
- Scrolling a Chat past your prompts no longer stutters, and with Focus read on a mouse wheel steps one block per
  notch instead of one block for the whole spin. The app also stays lighter when idle: the Jarvis hologram slows down
  or holds still while you are on another view, and Library's All activity draws its events as you scroll.
- A board's hand-drawn labels no longer lose their ends ("the only f", "6 Fitness" cut to "5 Fitness"): a drawing now
  waits for the board's font before it is sized, also when it lands on a board that is not open, and a board already
  clipped fixes itself when opened.
- On a machine whose window draws without a graphics card (an old or blocked driver, a virtual machine, a remote
  session), Jarvis now starts as the Character instead of the hologram, which alone kept 2 to 3 CPU cores busy there
  and made arcterm lag from the first agent. Settings → Jarvis → Form still offers the hologram.
- "Setting up arcterm" no longer stands for half a minute, stuttering, when the Agent tree holds many sessions (every
  finished run leaves its own): the tree was worked out again for each session as it loaded, and is now worked out
  once for all that load together.
- arcterm no longer rebuilds a working agent’s change list every few seconds: an agent with a file that something
  else also edited had its whole list rebuilt each time it wrote a line, and a card now reads its count at most every
  30 seconds while its agent works.
- The Agent screen no longer redraws its whole sidebar and the agent in view each time any agent reports what it is
  doing: only the row of the agent that changed is drawn again.
- A builder check no longer gets stuck on "1 decision still open": the line names the decision, and an open one the
  agent wrote out (such as "Left to the builder") gets That's right and Edit in the review and the Chat card, so
  Approve can open.
- Quoting a passage in Chat (q, or Reply) leaves the caret in the box under the quote, ready to type, instead of a box
  that shows the quote but has no caret until you click it.
- The builder check counts on: a question you leave to the agent stays in its queue, so the next one reads "Builder 2
  of 6", not "1 of 5", and its row says "the agent decided". A question the agent wrote in the wrong field now shows its
  text, instead of a blank title and a bare dot in the queue.
- Chat no longer keeps arcterm busy for as long as a tool runs: the running tool's ring was repainting the page at every
  screen refresh, which alone doubled the app's CPU. Its dashes now go round in steps, a little slower.
- Chat is lighter while an agent writes its reply: the words still stream in, drawn about 7 times a second instead of at
  every change, and each draw is the new words alone, not the whole last turn with every tool line in it.
- A board opened again returns to the pan and zoom you left it at, instead of fitting its newest drawing again; it
  fits only a drawing that landed while it was closed.
- Tab moves between a prototype's A/B/C chips and ← → step the one it is on, also after a click inside the board:
  that part is outlined and its chip ringed, a click on a chip makes it the one, and Escape or a click elsewhere lets
  ← → step boards again.
- A prototype part at the very top of its board has its A/B/C chip in the board's label row instead of over the part's
  top-right corner, so a pane's own buttons there (Edit, expand, close) are no longer covered.
- Brainstorm fits a narrow Chat or pane: a question card's footer no longer squeezes "Pros and cons are there too" to
  a word a line, the agent's pick and an option's Board chip make room for the option's text, the toolbar keeps only
  the current phase, approaches put their name over the description, and buttons drop to a line of their own instead
  of crushing the text beside them.
- The folded Agent tree's peek card no longer drops a project you folded: it shows as a line with its count (and an
  asking dot when one of its agents waits on you), and a click unfolds it. Runs another agent started and a
  brainstorm's judge sessions are left out of the card, so each agent shows once.
- In a narrow Chat, an answered brainstorm question's ✓ row (and the other ✓ rows of a brainstorm) no longer runs past
  the edge: a long question name is cut short with the answer beside it, and "You picked" drops out when there is no
  room.
- While you are on another surface, the Agent surface no longer redraws out of sight each time an agent reports in or the
  clock ticks: it catches up the moment you come back to it.
- Jarvis and Library do about half the work each time an agent reports in: Jarvis redrew itself three times for every
  such report, and both were redrawn whether or not anything they show had changed.
- arcterm does less while nothing is pressed: Library no longer redraws its whole conversation list every second, the
  Jarvis hologram no longer asks for a frame at every screen refresh between its draws, and the status dots of an
  Agent surface that is not on screen are no longer written 12 times a second.
- Typing `@` and an orchestrator lead's id (its row's Copy id) in Chat now finds that run, as its run id already did.
- An agent whose reply a judge is reading, and the judge itself, no longer fall asleep while the round runs: the
  judge's answer reaches an agent that is still awake.
- A link on a board shows where it goes: hovering a linked shape (or its link icon) outlines the shape it points at,
  and following it flashes that shape. Back now floats in the board's top-left corner and returns to the exact view you
  left, the whole board included, where it was missing or went to a whole drawing.
- arcterm lags less while Claude agents work: an agent's card no longer rebuilds its edited-files count every few
  seconds when the agent has only been talking, reading or running commands since the last count. The backend also
  does less per agent update: a board question waiting on one agent no longer rereads every agent at each other
  agent's update, the agent rail's server list reads the running processes once per look (about 20 times faster on
  Windows), and each agent's project folder is looked up once every 30 s instead of at every read.
- Chat's tool steps say what a web search looked for and which page a fetch read: a "Searched the web" row now shows
  its query and how many links it found, and opens to those links (a click opens one in the browser) and the answer the
  search wrote; a fetch opens to what it read on the page. Before, these rows showed the verb alone and did not open.
- A new judge runs on the Opus its worker runs on: a worker Claude's safeguards moved to Opus 4.8 no longer gets a
  judge on Opus 5.5 that the same safeguards pause at its first prompt. An agent that fell back to Opus 4.8 also wakes
  from sleep on 4.8, not on the model that was flagged.
- A run's open issues stay in its own project: a lead with no initiative to file on now looks only at that project's
  initiatives, so an issue no longer turns up in To review on another project's bugs-and-polish initiative.
- On Windows, a new or resumed Claude agent installed with npm no longer closes a second after it opens: PowerShell's
  default script policy refused Claude's launcher, so the agent quit before showing anything.
- arcterm's window no longer grows in memory the longer it stays open: it kept every answer it had asked the
  backend for, about 4,800 of them after eight hours.
- A question an agent asks now waits for you however long you are away: after 30 minutes its card left arcterm and
  only Claude's own dialog was left, which could send a two-question ask with the second answer missing.
- An agent can fix the text of a box or a drawing's title on a board with `wsh board set-text`, in a moment and with no
  drawer turn, by the ids `wsh board shapes` lists.
- A command block in Chat has a second button beside Run that runs it in a new terminal docked under the agent, for a
  server or watcher that would otherwise hold the agent's `!` until you stop it.
- The search palette answers a sum: type `216+50` and its first row shows `= 266`, which Enter copies. It takes
  `+ - * / ^`, `x` or `×` for times, a trailing `%`, brackets, `.` as the decimal point and `,` between thousands.
- A held agent's Start now answers `Enter` and `Cmd`+`Enter`: before, the keys did nothing unless the pane itself held
  the focus, and `Cmd`+`Enter` never.
- A visual in Chat no longer shows a white bar down its right edge.
- arcterm's window takes less memory from launch: it no longer reads every project's runs whole to find the few an
  agent started, reads a project's councils once however many views ask, keeps an agent's recent conversation for
  its subagents and background tasks only while it is active, and sends a storage scan's progress as one report, not
  six.
- The Claude account under the Chat box sits right beside the model again, instead of floating in the middle of the
  line.
- An agent's row in the Agent sidebar no longer counts the RAM of the background tasks listed under it, which show
  their own (hover it for the total), and a run lead's row leaves out its workers listed under it the same way; with
  those rows folded, it shows the total again.
- In a narrow Chat, such as with a board open beside it, the judge's marks and a brainstorm card's decided list put a
  label over its text instead of beside it, and a card's counts drop to a second line, so text no longer runs one word
  a line.
- In a narrow Chat, the model, its effort, the permission mode and the context % under the box move to a second line
  instead of running past the Chat's edge, where the context % was cut off or not shown at all.
- On a machine short of memory, such as an 8 GB Mac, starting arcterm no longer pushes about 1 GB into swap:
  reading your past sessions and usage now runs as many files at once as the free memory holds, not eight.
- Showing the last lines of an agent's conversation (Chat, the sidebar's titles, a subagent's output) no longer holds
  its whole transcript in memory: a 52 MB transcript now takes about 8 MB while it is read, not 53 MB.
- Reading your past sessions and usage skips the screenshots and pasted images inside transcripts, a fifth of their
  size and over half of the largest: reading the biggest one now allocates 82 MB instead of 192 MB.
- Chat and the rail read an agent's conversation without the screenshots its tools took, which nothing shows: the last
  2000 lines of a long session now arrive as 4.5 MB instead of 46 MB. Images you paste into a prompt still show. They
  also leave out the copies of each request Claude Code keeps and the context it attaches (prompt snapshots, skill and
  tool listings), which nothing shows either: those 2000 lines now come to 2.5 to 3.5 MB.
- The window no longer grows past a gigabyte while agents work: keeping an agent's subagents, background tasks and
  compactions up to date reads only what it wrote since the last look, not its last 2000 lines every few seconds.
- On a Mac, `Cmd`+`Enter` saves a note in the note editor, as its footer now shows; before, only `Control`+`Enter`
  did, and `Cmd`+`Enter` did nothing.
- On a Mac, a running background command in the sidebar and the rail's Background tasks card shows its RAM, as it
  already did on Windows.
- An agent asks you before it merges into the default branch while its Verify is red or amber in more ways than a plain
  `git merge`: `gh pr merge`, a `git pull` of another branch, and a merge inside `bash -c "…"` or `$(…)`.
- Chat's `@` list names agents and runs as their sidebar rows do: an agent on a quick run is found by its row's
  name (before, only by the prompt it was given), an orchestrator run by its plan's title, a paired agent's judges are
  no longer listed, and a live agent's conversation is no longer listed a second time beside the agent.
- The Servers on this machine panel opens over Jarvis in the bottom-right corner; before, Jarvis showed through on
  top of the panel's last row.

## 1.13.0 — 2026-11-29

### Added

- Plan to review shows each proposed chunk's severity (critical to information) under its title, and one that came
  without a level has Set priority, so you can rank a proposal before you accept it. Agents and run leads now give
  each proposal a level.
- In a paired agent's Chat, the list behind the pinned prompt bar holds the judge's replies too, tagged Judge and You
  as in the pair's own conversation, so you can jump to them.
- Mark unread from here, under an agent's reply in Chat: the agent's unread badge counts that turn and every later one
  again, and stays up until you scroll; then it counts down as each turn comes into view.
- **Clickable prototypes**: a board the agent draws as a prototype now runs where you open it large: click through its
  screens, and swap A/B/C on one part of a screen from the chip sitting on that part, with the rest of the screen left
  as it was. In the Canvas, Try | Mark switches between clicking through and drawing marks (`m` toggles), and the header
  names the screen and the option you are on. Marks keep the screen and the options they were drawn on, stay when you go
  back to Try, and one Send saves a picture per screen and tells the agent which screen and option each mark is on. A
  prototype's screen files no longer show up as boards of their own. <!-- big -->
  <!-- shot: 1.13.0-proto-pane.webp -->
- In a brainstorm, the prototype opened from the rail takes the same Try | Mark switch. When the question is about one
  part of the screen, that part's A/B/C chip lights the matching option, and picking under the board takes the option
  the chip shows.
- `wsh jobslot forget <command>` drops the largest RAM peak measured for a command in the current project, so one
  bad measurement no longer makes the heavy-job queue hold that command back for its next five runs. `--all` drops
  every measured peak.
- Jarvis initiative cards and rows show how many open chunks carry each priority ("1 critical", "4 high"), so you see
  the urgent work without opening the initiative.
- When All initiatives has many projects, the three you used last sit as buttons left of the project menu: one press
  shows that project, a second press shows every project again.
- The chat box's `/` menu and `@` list show the rest of the highlighted name faintly after what you typed (`/co` shows
  `ntext`); Tab or → takes it.
- Snap layouts for a split, as Windows has: rest the pointer on the layout button in the agent header (Focus board's,
  on a board split) and pick a zone of 1 | 1, 7 | 3, 3 | 7, one beside two, or 2 × 2; the agent in focus goes there
  and the other cells fill the rest. The palette has the same as Layout rows, and Swap cells for a split of two.
- With a board in the split beside a Chat, a dashed chip with its name shows under the chat box: a click attaches the
  board to your next message (it goes as `board:<id>`, so the agent draws or answers on that board), and it lets go
  once that message is sent.
- Words in Chat that name a shape of the board beside it light that shape on the board while the pointer is on them,
  and a click shows it there (again for the next drawing that holds it; Back returns). A message sent with the board
  attached gives the agent the board's shapes, so it links the ones it talks about; quotes, dates and short bold
  phrases or table cells that match a shape's text point too, underlined dotted. `wsh board shapes board:<id>` lists
  a board's shapes.
- A pair's conversation pins the judge's or your last message to the top once it scrolls away, as Chat does with your
  prompts, and the counter on it lists only the judges' messages and yours, each tagged Judge or You, to jump to.
- Close several runs at once: pick their agents' rows in the Agent tree and Close ("Close 3 runs and 2 agents") closes
  every session of those runs, or pick "Close the N finished runs" from an agent's run chip. It closes at once unless a
  session is working or a picked run is still going.

### Changed

- Chat's Fork from here icon explains itself in a tooltip: it starts a new session from that point and leaves this one
  as it is.
- The ↩ Reply button on text selected in Chat shows a `q` hint, and pressing `q` quotes the selection into the chat box.
- A judge that sees a different way to do the work no longer only picks at the working agent's: it raises the other
  direction, and the working agent puts both to you as a Keep / Switch choice in Decided instead of deciding alone.
- A slash command or skill you pick with Tab, or type out, shows as a badge at the start of the chat box instead of
  loose `/name` text.
- With Focus read on, scrolling steps the lit blocks like J and K: one notch of the mouse wheel or one trackpad swipe
  moves them one block, in Chat and in a markdown Preview, so you no longer reach for the step buttons. Past the last
  block the wheel scrolls as usual, and dragging the scrollbar stays free.
- Focus read no longer has Q: the quote button is gone from its pill and the `q` key no longer quotes the lit
  blocks into the chat box. Select text and use the selection's quote instead.
- Settings → Storage lists build output at once and sizes a project when you open its row, or all of them with Size all.
  A project not sized yet reads `not sized`, and one sized more than a day ago says how long ago.
- A Storage scan finishes in seconds: the package caches are measured in the background, and their card fills in when
  their sizes are known.
- Sleep now works on an agent that is asking you a question or waiting for a permission: its question waits for you, an
  answer you give while it sleeps reaches it when it wakes.
- One letter after `@` picks a kind: `@a` lists agents, `@r` runs, `@c` councils, `@s` conversations, `@e` initiatives
  and `@b` boards, ahead of the files.
- The folded Agent tree shows splits: the peek card frames a split's agents and its board together, and the strip runs
  their dots on one pill.

### Fixed

- An orchestrator run's reviewer, plan reviewer or final verifier no longer loses its verdict while a long step holds
  the run: a pass or fail, and a Final's end or rerun, that arrives then is kept and applied once the run frees.
- A run's task reviewer reads the worker's report as soon as the worker hands it in, instead of waiting up to a minute
  for the task's seal and sometimes starting without it; a note the lead leaves for a later task's reviewer reaches it
  whole, not cut off at 1,000 characters.
- A task worker retried after an arcterm restart cut the one before it short is told where that worker's unsaved edits
  were kept (a patch under `.waveterm/recovery/`) and how to apply the part that was lost.
- Once tasks have merged, a run's workers are no longer simply told the plan's Check fails on the base: the note names
  the tasks merged since and says a pass may mean one of them fixed it.
- A lead started on a run whose Setup failed now gets the plan's spec to check the tasks against.
- A restart right after a run's land started its conflict resolver no longer starts a second resolver, and the land is
  recorded at the merge the resolver made.
- Settings → Storage's Clean on one package cache finishes in seconds: it no longer measures every other cache again,
  which took up to two minutes.
- A broken agy `hooks.json` no longer stops arcterm's launch setup from installing pi's extensions and theme and
  Codex's hooks.
- History no longer lists a copy of an agy conversation saved inside another conversation's folder as a conversation of
  its own.
- A worktree reached through a symlinked folder (a repo under a linked folder on a Mac) now belongs to its main
  checkout's project, and Claude Code agents there are not asked again to trust the folder.
- In a long Chat, the ✓ rows of runs that finished before the part on screen no longer pile up under every new reply:
  they sit at the top of the conversation, where they started.
- A run's land that joins the line just as the land before it ends starts at once, instead of waiting up to 30 seconds.
- An agent's Overview and Changes no longer wait minutes on a checkout full of untracked files: the list shows at once,
  and the untracked files past the first 2,000 (or two seconds of reading) say "uncounted" instead of +0.
- A run's ready task that waits for a worker slot or for memory says so: the run's next step reads "held back: …"
  instead of "dispatching", and `wsh jarvis dag status` prints the reason on the task's row.
- A run's land in a project that is a folder inside its repo (apps/portal in a monorepo) no longer holds on an
  uncommitted edit that is already the run's version of the file.
- Setup's Launch flags rows show more of each flag's description, and the runtime tab strip has a key pill like
  every other setting.
- On Diff's Commit tab, `r` reads the working tree again, as the refresh button's tooltip says.
- A comparison on Diff > Log no longer reads "0 files +0 −0" while its files load: it says it is reading them.
- An Antigravity (agy) conversation in History shows the title agy gave it on the next refresh, instead of the first
  request until its next turn or an arcterm restart.
- The agent of a finished run now goes to sleep once it has sat idle like any other agent, instead of keeping its RAM
  until you close its tab: a dozen finished quick runs held about 8 GB and made Arc pause the runs still going.
- The route picker lists Codex with a "default" row when `~/.codex/config.toml` names no model, so a Codex worker or
  lead can be picked; before, Codex was missing from the picker.
- Settings → Storage's Rescan keeps the package caches' sizes for 10 minutes after they were last measured, instead of
  reading every cache from disk again on each Rescan.
- Typing into a sleeping agent's card on the Agent surface now answers the question it was put to sleep with, as Chat
  does, instead of waking it; the box says so.
- A run's lead card shows a finished task whose merge waits behind another task's Verify as waiting to merge, with
  what it waits on, instead of as landed.
- A run's final check that fails on a Go package that does not compile now keeps the compiler error in its saved
  output, not only `[build failed]`.
- Line review comments on a commit keep the commit's subject in the message you send, even after the Log is filtered
  or the commit has scrolled out of the loaded history.
- A run lead's merge-conflict wake now shows its commands (`git status, then wsh jarvis dag status t-3`) in the
  lead's terminal, as other wakes do.
- An ignored folder the rail's Files tree cannot read now says why in a notice when you open it, instead of opening
  empty like a folder with nothing in it.
- Diff opened before any agent or project existed now folds its panel on a narrow window once the first one appears,
  instead of waiting until you left Diff and came back.
- Judge again on a stopped pair's Library page opens the conversation under the pair's working agent, as the Agent
  tree's pair row does, not under whichever agent had the focus; the page's foot line now says the pair is stopped.
- Restart arcterm from the tray's offline page now keeps the window where you left it and Sidecar's state, and lets
  the server shut down on its own, as a quit does.
- Chat's usage-limit strip now offers a Switch for an agent on your Claude login after `/login` moved to another
  email: it picked the agent's own login as the target and then showed no button.
- Chat's usage-limit strip names and reads the project's own Claude account for a new agent in a project tied to one,
  instead of the active account, before the agent's first reply.
- Diff's Log keeps its Uncommitted row while a range or scope change reloads the change list, and a click on any row
  opens it then instead of doing nothing.
- Escape closes Diff's line review "Send to" agent menu and puts focus back on its button, instead of leaving the
  Diff surface.
- The Token burn card prices the first subagent after a quiet stretch from what finished subagents cost, instead of a
  flat "about 1.5M tokens (rough)", and the estimate log says why whenever it does fall back to the flat price.
- A council's price counts every check it runs: a message two or more seats answer is priced with its two round checks,
  not one, and a chat whose context is unknown (a pi chat, a new claude chat) costs a seat's turn instead of nothing.
- A path an agent shortens with three dots (`media/.../file`) is no longer a link in Chat, so clicking it no longer
  ends in "File not found".
- A reply or a Judge card that arrives while the screen is off (the display asleep while agents run) is drawn whole
  when you come back, instead of half-faded on top of the reply it belongs under.
- Folding a project in the Agent tree fades everything under it out together, a split included, before the folders below
  slide up; a split no longer stays on screen for a moment after its project folds. Opening one fades its rows in as the
  folders below move out of the way.
- In a narrow Chat, the model, mode and context under the message box no longer draw over the board chip beside them:
  the account under the box gives way first, then the board's name.
- A board's box no longer drops a lone word onto a line of its own ("đóng băng / không / vượt direct"): its label wraps
  afresh each time it is measured, and a board fixed this way heals when it is opened.
- Replying to or copying a formula in Chat gives `+5`, not `+`, `5` and `+5` on three lines.
- A link in Chat to a drawing the agent just drew on a board now opens that drawing, not the one before it.
- In Chat, a reply's Copy, Fork and Mark unread buttons no longer show through under the message box, over the
  "Asleep since…" line.
- Right-clicking selected text in the Mac app keeps it selected while the menu is open, instead of losing the highlight.
- Selecting text in Chat by dragging up to the pinned question at the top selects up to the line under it, instead
  of the whole conversation above.
- A question an agent in a paused run had open no longer disappears when the run pauses: you can answer it while the
  run is paused, and the agent gets your answer when the run resumes.
- A split keeps its agents across a restart of arcterm: an agent coming back used to drop out of its split until it
  spoke, and a board beside it lost its split with it.
- A message you write to both sides of a pair reaches the judge when the working agent's turn on it ends, even when
  that turn only ran tools and wrote no reply; the judge no longer sits waiting for a reply that never comes.
- A judge arcterm starts for a pair is named "Judge: <agent>" on its replies in Chat, not the project's name, in
  the replies it already sent too while its tab is open, after the pair has ended as well.
- An agent's unread count (the badge on its row and on Agent) stays across a restart of arcterm and a Mac sleep,
  where it used to start back at nothing.
- A pair's new-message count on the ⚖ line drops as you scroll the working agent's Chat past each judge reply, and no
  longer counts the working agent's own messages.
- A board question forwarded to a Claude agent, and a council seat held by one, take the agent's last reply of the
  turn, not a line it wrote before its last tool call.
- An orchestrator run's final stage no longer stalls with every other step of the run waiting when its Setup cannot get
  a heavy-job slot: after two minutes it gives the slot up and tries again on a later tick.
- Queued runs show up in the Agent tree and the Brief when arcterm starts before its backend is ready, as after a
  reinstall: the queue is read again until it loads, and again whenever the connection comes back, with no reload.
- Free up in the menu bar and tray popover, and the Sidecar's busiest command, no longer offer an agent started through
  a wrapper (npm-installed codex, a .cmd shim, npx, a shell that kept running) as one of its own commands, so Stop
  cannot end the agent itself.
- A judge reply a pair kept from the working agent when it paused now shows in that agent's Chat, under the reply it
  answers, marked not sent; every judge card has Mark unread from here, which puts the ⚖ count back up.
- The `/` menu in Chat offers `/btw` again: typing `/b` lists it, and Tab puts it in the box for your side question.
- A board's drawer moves every drawing a line asks it to rearrange, whole and in one turn, where it moved only one
  or drew a copy of one; captions it puts side by side under a row of boxes wrap instead of running into each other.

## 1.12.0 — 2026-11-27

### Added

- Save for later: right-click text you selected in Chat and pick Save for later to leave it on an initiative to come
  back to, not to work on now. An agent linked to an initiative saves into it at once; any other opens a picker with
  your recent initiatives first, and a toast follows with Open and Move to…. An agent can also offer a list of things to
  leave for later as a card in its Chat, one row each with a × and an Add. What you saved sits in a Later section on
  Jarvis right under Waiting on you, grouped by initiative with its age and due day, ticked off when done, and Ask agent
  on an item takes you to the agent that said it (or reopens its conversation) with the passage quoted in the chat box.
  Saved items stay out of the initiative's plan, its count and its next step. <!-- big --> <!-- shot: none -->
- Give a chunk a priority (critical, high, medium, low or information) from the menu on its status word, or with
  `wsh effort chunk priority`. The level shows as a word on the chunk's row, and the chunk that opens next, the one
  the "next" arrow points at, is the open chunk with the highest level, equal levels keeping their plan order. Advancing
  an initiative, `wsh effort show` and the agent's Initiative tab follow the same order, so a chunk no longer has to move
  up the plan, and change its number, to come first. <!-- big -->
  <!-- shot: 1.12.0-chunk-priority.webp -->
- A running background command shows how much RAM it holds, beside how long it has run, in the sidebar and in the
  agent's Background tasks. On Windows an agent's RAM now counts what its commands run too, such as a build's compilers,
  which it used to leave out.

- A box on a board can link to another drawing: press it and the board eases there, then Back in the header (or
  Backspace) returns. Ask the agent for "the detail of this box, linked from it" and the drawer draws the detail and
  sets the link in one go.
- Answer an agent's permission prompt from its sidebar row: the row says what the agent asks ("subagent · Update the
  board scenarios", `$ npm test`) and holds Allow and Deny under it, so you no longer pick the agent or open its chat.
  A prompt with choices of its own, such as a plan approval, offers Answer in chat instead. <!-- big -->
  <!-- shot: none -->
- History in a board's header (a clock with the turn count), beside Library → Boards' buttons too: every drawing the
  agent asked for and every question, newest first, when and how it went. Press a drawn one and the board eases to its
  drawing; hover one for the whole request.
- `→` and `←` on a board step to the next and previous drawing, easing there as a click on its chip does, so a board
  of drawings reads like slides. A dense drawing read in parts still steps through its parts first.
- A Note button on the nav rail, above Translate, and `Mod`+`Shift`+`N` open a new note straight away: you type its
  title and body and save it with `Ctrl`+`Enter`. Before, it took Search, the Notes scope and its New note row.
  <!-- try: new-note -->
- Chunks an agent proposes for its initiative now show as a Plan to review card at the end of its Chat, so you see
  them right under the reply that proposed them. Accept, rename or drop each one, or Accept all and continue, without
  opening the rail. The card goes once you have decided them all and the agent moves on. <!-- big -->
  <!-- shot: 1.12.0-chat-plan-review.webp -->
- Each Claude agent names the Claude account it runs on, left of the model under the chat box.
- Right-click text you selected in Chat to keep it: Save as idea puts it on Jarvis's Ideas to plan later, Add note
  saves it as a note. Each is named by the passage's first sentence and keeps the passage with the agent it came from.
  A note made this way shows its project as a badge in Notes, and Open conversation above it takes you back to the
  conversation, even after its tab has closed.
- A Focus board button in the agent header while a board is split beside the agent: one press folds the sidebar, hides
  the rail and gives the board 7 parts of 10 (chat 3 : board 7); a second press puts the layout back as it was.
- Buttons on a board's strip, beside Edit: Copy view puts the board on the clipboard as a picture, just as it shows at
  its zoom; Export saves the drawing in view as a PNG or SVG file; and while Edit is on, Delete removes the drawing in
  view, with an Undo on its toast.
- While you read one part of a board (‹ 3/13 ›) with Edit on, a trash button beside the stepper deletes the part (one
  drawn by mistake), with an Undo on its toast.

### Changed

- An agent's question card shows ↵ on its Submit button once every question is answered, so you know Enter sends.
- When an agent sums up progress over time, results with numbers or a roadmap in words, Chat offers a chip to draw it
  on a board ("vẽ timeline lên board"), and the agent offers it itself: a timeline, a chart, a map of topics, with the
  to-do items going to an initiative instead.
- An agent can now fix a drawing on a board in place, or delete one, instead of drawing a corrected copy beside it:
  ask it to fix "Part 1" and the drawer edits that drawing.
- A board's Tidy button is gone.
- A board no longer has a turns column or an ask box, so the canvas gets the whole cell: ask about a board in Chat
  with `@board`. A line under the canvas shows only while the drawer works (Stop once it runs long) or when the latest
  drawing failed (why, and Retry). Library → Boards drops its turns column the same way.
- When a board's drawer answers in a way Arc can't use (a label over 12 words, a reply that is not one JSON object),
  it is told why and asked once more, so fewer drawings end in "Couldn't draw" and need the agent to ask again.
- A board's drawer starts a fresh session once its talk has grown long, instead of re-reading the whole day's
  talk for every new drawing: a board drawn on all day stops costing more usage per drawing.
- A visual in Chat shows at its whole height, so you scroll the chat past it rather than inside it; the icon row over
  it and its Show all button are gone. The visual's HTML file no longer shows up in the turn's changed-files card.
- Copy image on a diagram in Chat (its toolbar and the enlarged viewer) shows a camera, as Copy screenshot does
  elsewhere, so it no longer looks like copying the text.
- The part stepper in a board's header (‹ 3/13 ›) stays in one place beside the header's buttons: stepping through
  parts with long and short names no longer moves the arrows under the pointer.

- Ideas from your sessions can scan one project first: the offer card on Jarvis's Brief has a project menu (most
  sessions first), and its estimate and button follow the pick. Until you scan all projects, arcterm keeps reading only
  the projects you scanned, and the region says which. Each project is named by the folder its sessions were started in
  (`SIEM/src`, `~` for your home folder), a long menu has a search field, and the folders of arcterm's own runs and
  temp folders are left out of the menu and the scan.
- The To review sheet on Jarvis reads more calmly: Later and Drop show only on the row under the pointer or the `j`/`k`
  cursor, each proposal's opening phrase is in bold, and a run's heading no longer trails its plan's file path.
- A question the agent asked you shows in Chat as a card of its own, no longer folded into "Ran 2 commands, asked a
  question": the question in full, then what you decided (the option you picked with its description, or the words you
  typed), and the options you passed over in one line.

### Fixed

- An agent can delete empty drawings on a board, and several drawings in one request ("delete the empty frames"):
  deleting an empty frame used to fail with "it drew nothing", and the drawer could remove a drawing's shapes but
  leave its frame and title behind.
- A board's drawing chip you clicked no longer lights up with a cut-off blue outline when you hold Shift to scroll
  sideways.
- A box on a board grows to hold its label: a label that wrapped to more lines than the box had room for used to run
  out of it. Boards drawn before this are fixed the next time they open.
- An agent that was waiting on a background command (a dev app coming up, a build) carries on after arcterm restarts:
  it is told which of its commands the restart stopped and starts again what its work still needs. Before, it sat idle
  until you typed something.
- A long chunk title in the rail's Initiative tab reads across the whole row when you select it: Work on this sits on
  its own line under the title, no longer beside it squeezing the title into a narrow column of short lines.
- The context ring under Chat's input drops right after a compaction: it shows what the compaction left (14k), not
  the reading from before it, until the next reply brings a fresh one.
- `wsh runs rerun-final` works on a finished run whose merge a failed final stage held, as its help says: once the
  rerun passes, the run merges by itself. Before, it answered "run … is cancelled" and the run could only be merged
  with `wsh runs land --force`.
- A fork's tab is named "Fork: <title>" rather than "<title> (fork)", so it reads as a fork at the start of its row.
- `git status` or `git log` in a repo no longer waits in Heavy jobs for gigabytes of free RAM because one heavy
  `git -C <repo> push` was measured there: a learned git or make command is now known by its subcommand (`git push`),
  not by the folder after `-C`. Commands learned the old way are forgotten once and relearned at their next heavy run.

### Fixed

- A forked Claude session no longer sits on "resuming…" until you send it a message: it shows as idle at its prompt
  as soon as it has loaded.
- Long chunk and initiative titles show in full. In the agent panel's Initiative tab, the title and the chunk the
  agent is on take up to three lines, and the chunk under the cursor or with its menu open shows its whole title.
  Plan to review, in Chat and in the panel, shows each proposed chunk whole.
- A chunk's status menu in the Initiative tab closes when you click its row again or click outside the tab.
- The To review sheet on Jarvis shows each proposal whole, with its initiative under it, and scrolls when the list is
  long. Before, a long list squeezed every row to fit and cut its text off.
- A run on Codex or agy with no model picked shows its harness where it read "default": the plan review's stage line,
  New run's workers and the model picks.
- The Brief's undo toast no longer covers the bottom of an open initiative (or any Brief sheet).
- Settings → Learned shows a skill's or folder's name as you wrote it (MyApp), not in capitals.
- Switching Claude account no longer offers to restart sleeping agents: they stay asleep and wake on the new account.
  An agent a restart had woken that way can sleep again; before, its sleep failed every minute.
- With Jarvis folded into Sprout, a click beside the open stay or Hide menu closes it instead of falling through to
  the app behind.
- A queued run's sheet on the Brief spaces the dot in "queued just now · from <session>" again.
- A pair no longer passes the judge a line the working agent wrote halfway through its turn (such as "Final check:")
  in place of its finished reply. It now waits until the reply is saved before it reads it.
- A diagram opened full size no longer stutters when you scroll it: a two-finger swipe or a mouse wheel scrolls it the
  way a page scrolls, smooth even while agents are busy. Zoom with a pinch, cmd + wheel, or + and -.
- Closing an agent now closes the judges arcterm opened for it, awake or asleep, and ends its pair. Before, a judge that
  was still awake stayed behind as a stray row with nobody to judge. A live agent you picked as a judge stays open.
- When you resume a conversation that had a judge, ⚖ under a reply offers "Resume Judge: …" first. It reopens that same
  judge with what it read in the earlier rounds, so you don't have to brief a new one.
### Added

- From your sessions: Jarvis's Brief has a region for ideas that were floated in an earlier session and never decided.
  Scan my sessions reads your sessions still on disk, not the ones arcterm's councils, runs and brainstorm checks leave
  behind (one haiku call each, the first scan's cost estimated before you
  press it; nothing is scanned before that), and each idea shows what was said, the initiative it would go on and the day
  its transcript is deleted, with Keep (a pending chunk with the quote as its first note, or a new idea), Drop, Discuss
  (a sonnet agent on it) and Go through N with an agent. After that, sessions are scanned on their own before their
  transcripts go. Sprout's popup carries the same ideas as a line and four chips, a typed "duyệt giúp tôi" goes through
  them, and the Brief's Since you looked, a toast and a Waiting on you line after 7 days say when there is something to
  review. Storage's Sessions confirm says how many of the sessions it would move were never scanned, and offers Scan them
  first. `wsh sessionideas` lists, keeps and drops them. <!-- big --> <!-- shot: 1.11.0-session-ideas.webp -->
- A brainstorm brings back the ideas from your earlier sessions in its project that are on its topic: each shows under
  What the agent found, with what was said and when. One you turn down in the brainstorm leaves the Brief too.
- Pin a project folder in the Agent tree (right-click it → Pin folder): it stays in the tree after its last agent and
  terminal close, faint and marked with a pin, so you can start the next agent there from its menu. Unpin folder lets it go.
- With a Vietnamese (Telex) or other input method on, the chat box's `/` command menu and `@` list show while you type,
  not only after the word is committed: `/co` or `@a` lists its matches right away.

## 1.11.0 — 2026-11-26

### Added

- A judge round's mark in the working agent's Chat: a ⚖ line under the reply the round started from ("The judge is
  reading this reply · 12 s", then "The judge round starts here" with Open pair) and a bar along the turns it covers,
  accent while the round lives and grey once it ended, when the line reads the round's times and what it settled and
  opens its page in Library. A reply that started two rounds carries both. <!-- big --> <!-- shot: none -->
- A finished council's Discussion ends on a closing card: the council's answer in one sentence, what it settled
  (agreed, still open, ruled out) and Open Report.
- Tidy on a board: the button beside Edit lays the drawing in view out again, its boxes in rows along the way its arrows
  run and the arrows routed between them, so a drawing whose arrows crossed or bunched reads cleanly. The boxes slide
  to their new places, and `Ctrl`+`Z` puts them back.
- A pair that pauses leaves a card in its conversation: why it paused, the judge's summary when it wrote one, then what
  waits on you (with its answer buttons), what is still open and what is agreed. The pair's page in Library draws the
  same card.
- Resume on a pair that stopped at its token cap: a button on the pause card, on the judge's line in the working agent's
  row and on its page in Library, labelled with the judge tokens it gives back (Resume · judge +3.0M). Where the pair
  paused with nothing queued, the card offers Judge again, which opens the composer with `@judge ` typed.
- GitHub accounts, one per folder: in Settings → Agents, tie each GitHub account to the folders its repos live in, and
  every repo under them commits with that account's name and email and pushes with its token, in any terminal or IDE,
  with arcterm open or not. The card also finds repos that keep a token in their remote URL and removes it in one
  reviewed pass. <!-- big --> <!-- shot: 1.11.0-git-accounts.webp -->
- Open a tool in a split: `Ctrl`+`Enter` (`⌘`+`Enter` on a Mac) in Open a tool (`Ctrl`+`Shift`+`O`) opens it as a cell
  under the agent you are looking at, beside the Shift+Enter that opens it in the panel. With the split full (4 cells)
  the tool opens in the centre. <!-- try: open-tool -->
- Judge pairs stay readable after they end: Library's Conversations lists each pair under the session of the agent that
  worked, read-only with its Decided list, and pairs synced from your other machine read the same. `wsh read <pair id>`
  prints one as text.
- Quote from a file into the chat: select a passage in the agent panel's File tab and press Quote (or `q`) in a
  markdown Preview, or Quote in chat (`Alt`+`Q`, or the right-click menu) in Source. It lands in the agent's chat box as
  a `> ` quote under the file and lines it came from (`docs/plan.md:42-44`), the caret under it for your question.
- Small runs go on a fast track: a plan of 4 tasks or fewer gets one light plan review instead of two rounds, no review
  of each task, and one end review of the whole merged diff in the final stage; a plan of 5 tasks or more keeps the
  full review (from the kaeltran16 fork).
- A run an agent starts with `wsh runs start` sits under that agent in the Agent tree, and a run its own agent starts
  sits one level further; a run started from the cockpit, or whose agent has closed, keeps a row of its own (from the
  kaeltran16 fork).
- The agent panel's Files tab has a Search button at the top, beside Locate: it opens Code's Search on that folder,
  with the filter's text, as `Mod`+`Shift`+`F` does there.
- Each drawer answer on a board is its own titled drawing: the row above the board lists them one click away, and the
  view moves to a new drawing as it lands unless you went back to an earlier one, which then shows a `new` mark on the
  new one (from the kaeltran16 fork). <!-- big --> <!-- shot: 1.11.0-board-drawings.webp -->
- Open in split in Library → Boards, on a board's row and in the open board's header: it puts the board in a cell on
  the Agent surface and in the Agent tree, beside its agent while that agent runs, or beside the agent in focus when its
  agent has ended (pick a chat in the board's header there to ask on it).

### Changed

- Conversation History search reaches back 90 days, as far as Claude Code keeps transcripts, instead of 30.
- A diagram opened full size moves the way a design tool does on a Mac trackpad: a two-finger swipe pans it and follows
  the fingers at once, instead of zooming and gliding on after you stop. A pinch, cmd + scroll or a mouse wheel zooms.

- Add judge moved from the agent's header onto each reply: ⚖ under a reply in Chat (beside Copy and Fork, on hover)
  pairs a judge, and an older reply can be judged, not only the latest. The judge reads that reply and, where it is
  older, is told where the agent's transcript is to see what it did since; the agent is told which reply is being
  judged. The header keeps Pair and + once a pair exists.
- Opening an agent in Chat with unread turns takes you to the oldest of them, under an "N new turns" rule, and its
  blue count drops by one for each turn you scroll to the end of, instead of going to 0 at once. In Terminal it still
  clears at once.
- A council Report's Figures show each source as a small chip, the file's name and its lines, as a council message's
  cites do; hover it for the full path.
- A visual in Chat no longer sits in a bordered box: it lines up with the reply's text around it.
- The word "draft" on an agent's row also shows on the row you have open, as soon as its box holds a message you have
  not sent.
- A run's Final that fails on its screen checks says how many: "1 of 51 failed" on its Final step, "Final: 1 of 51 steps
  failed" on the run's row and on earlier rounds, and the failed step's name in the stage's header and on the DAG.
- A pair's relayed reply now reads in Chat as the sender's own turn, whole: the judge's in the working agent's Chat and
  the working agent's in the judge's. Its name opens its conversation, the line it answers shows above it, and its
  marks or list draw as cards; the pair brief folds to one line.
- Chat's Judge it button under a suggested answer is now Read the code and pick (Đọc code rồi chọn), with a magnifier
  in place of the scales, so it no longer looks like a pair's judge; Alt+J is the same, and the answer it gives reads
  Read the code: picks.
- A message you send to both agents of a pair is answered by the working agent first, and the judge then judges that
  answer, instead of the judge answering you in parallel; `@judge` still asks the judge at once.
- A pair is a review round on the working agent, which stays your main agent: the judge is a line inside its row, not a
  row of its own. Going back to the working agent after the pair has paused ends the round (the pair goes to Library, and
  the judge arcterm launched goes to sleep until you wake it with Add judge), and the token cap counts the judge's
  tokens only, not the working agent's.
- Jarvis's All initiatives opens to twice its height on "+N more" and scrolls inside the box, instead of stretching
  the whole Brief.
- Switching back to an agent you already viewed keeps its details rail in place: Files changed, the branch, the
  session's spend and model and the cache countdown show at once and update quietly, instead of flashing through
  a placeholder.
- Files you send with a Chat message sit over your bubble, and two or more fold into one tilted pile showing the first
  names, the folder, the count and the total size; hover fans it, a click opens it into a list, one file a row.
- A run's lead hears "may be stuck" only for a worker whose tree has not changed in 20 minutes; the check for the same
  command failing the same way three times is gone (it never fired here, and its wakes elsewhere came too late to help).
- What you are writing to an agent stays in its box when arcterm closes or reloads, attached files too, and the small
  message box on an agent's row shares that one draft with its Chat.
- In Chat, a paste in your message folds to a small chip as wide as its label ("Pasted · 20 lines"); it widens to the
  bubble only when you open it.
- Councils moved into Conversations: the Councils tab is gone, `Mod+G o` opens Conversations with the Council chip on,
  and a council nests under the session that started it.
- Library's tabs are plain labels with a sliding underline; the 1–3 keys still switch them, named in each tab's tooltip
  rather than beside its label.
- In Chat, a pair's list and a judge's marks show as cards instead of code: the newest list with its answer chips,
  an earlier one folded to a row.
- A fast-track run says so: a `fast track` chip on the run sheet, the same words on `wsh runs show` and Chat's run card.
  The plan review rows read Light review (and `amended by the lead` when the lead's revised plan went ahead), tasks have
  no Reviewing state, and the final stage has an End review step (from the kaeltran16 fork).
- An agent in a brainstorm opens its panel on the Brainstorm tab, and one linked to an initiative on the Initiative tab,
  instead of Overview; once you pick a tab, the panel stays on yours.
- The green server mark beside an agent or a project lists every port its servers listen on that fits on the row, not
  two and a `+N`; only the ports with no room left fold into `+N`, so the RAM, tokens and age stay on the row.
- The suggested answer under an agent's last message is a card: the pick, its reason written out and Read the code and
  pick as a button, with no hovering; once you answer, it folds back to a thin line that keeps the reason in the
  tooltip.
- A long paste into New agent's Task box folds into a Pasted text chip, as in the chat box, so the task you type around
  it stays in view; the agent still gets the paste whole.
- Pinned files are kept in the workspace instead of the window's storage, so they survive a reset of the app's web data
  and a script can read and sync them with `wsh setmeta` (`code:pins`); the pins you have move over on first launch.
- The agent header stays over a pair's conversation: Pair, beside Chat and Terminal, switches between the two (a + beside
  it adds another judge; on a judge, a link goes to the agent it judges), and the rail turns to Decided.
- In Chat, a `! command` an agent asks you to type inside a sentence is highlighted like the must-read lines, so it no
  longer reads as just another piece of code.
- A Claude agent's turn that asks you nothing no longer starts a background Claude (about 470 MB for several seconds)
  when the agent's own suggestion is late: in a week it found nothing worth a chip. Its suggestion still comes from the
  agent when it is in time.
- Chat's suggested replies answer a question the agent follows with a short sentence or two ("Want me to run it? It
  takes 5 minutes."), as they do one it ends on: before, such a turn got a next step at most, and no yes or no.
- Boards open for viewing, with no drawing toolbar and drags that pan; press Edit above the board to draw, move or
  select shapes and ask about them (from the kaeltran16 fork).
- The drawer keeps each drawing short, a few words per box and one idea per drawing; more becomes another drawing (from
  the kaeltran16 fork).

### Fixed

- An idle agent whose process ends slowly as it goes to sleep (a machine short on memory) now sleeps, and wakes with
  Wake or the next message you send it. Before, its tab was left exited with no Wake, and a message sent to it failed.
- A PowerShell terminal reads as running when you run the same command twice in a row. Before, the repeat ran
  unmarked: the terminal stayed idle in the sidebar and the Overview's Running list while it worked.
- A council report's Figures name each source file once with its lines ("audit.html:713, 714, 715") instead of
  repeating the whole path per figure, and a comparison whose labels all open with the same words says them once above
  the bars, so each label keeps the part that tells it apart instead of being cut off.
- A board's cell in the Agent tree's split row does something on a click: with the split on screen it expands the board
  over the grid (a second click collapses it), and with the split elsewhere it brings that split up.
- A decision changed since you confirmed it shows the sentences it gained (or lost) in a row as one block, not a box
  per sentence, and a `!` or `.` inside parentheses or before a lowercase word no longer cuts a sentence in two.
- A paired agent's replies after a pause no longer show under the last question you asked in the pair, and after a token
  cap they no longer pile up for the judge.
- A run you start or queue from the command line for a brainstorm now shows on its card, instead of the card still
  offering Approve.
- A plan whose `**Depends on:**` line is not the first line under its task heading is refused with the rule, instead
  of running that task after the one before it while its prompt names another.
- A run's worker that reports done and then exits with an error is reviewed as done, not counted as a failed attempt.
- A blocked run's DAG header offers Cancel, so a run stuck on a failed task or Final can be given up from there too.
- A renamed file's Diff compares it with its old name, instead of drawing the whole file as added, and a comment on its
  removed lines names the old path. The history graph no longer shows a stash as a branch tip.
- Enter on a question card's Submit tab sends the answers again: the tab now puts the focus on its Submit button,
  where before the focus fell off the card when the last answer moved you there and Enter did nothing.
- In an agent's terminal, a path cut off by an ellipsis (`docs/specs/2026-11-01-c…`, a long command's preview cut at
  the edge) no longer links: it names no file. A path the ellipsis does not touch still links.
- Blame (`b` or its button) on Code in Preview or Diff switches to Source with the column on, instead of lighting the
  button with nothing beside it; the button reads pressed only while the column shows.
- Usage's By provider chart draws every day of the picked window, as By work does, instead of starting at the first
  day with usage: a provider used on two days of the last 7 shows 7 columns.
- Ctrl+P's hint on Code says Alt+O lists the open file's symbols; it said `@` did, but an `@` typed there searches
  paths (`@scope/pkg`, a Next.js `@slot` folder).
- A new agent's first message with a long paste in it shows the paste as a folded card, not as raw
  `<\pasted_content>` text.
- A failed subagent no longer stays in the Agent tree forever: it leaves once its agent starts another subagent after
  it (a retry, or the next piece of work), and a ✕ on its row dismisses it, for good, when the agent moved on without one.
- A pair names its agents by their title, as the Agent tree does, not by the project their tab was launched in, and
  the agent's rail with the Decided tab stays beside the conversation; the way back to Chat reads as a button.
- A background subagent cut off when its agent's session ended no longer shows as running in the Agent tree forever,
  and no longer keeps its agent from going to sleep: it reads stopped, as the agent was told when it resumed.
- Expanding a board that then fits whole drops its ‹ N parts › stepper, and collapsing it brings the stepper back. The
  parts used to stay as they were when the board opened.

## 1.10.0 — 2026-11-25

### Added

- Pair an agent with a judge: Add judge in an agent's header (or right-click two agents in the Agent tree, Pair: worker
  + judge) lets the two talk to each other directly, each reply passing to the other on its own, while you read the
  conversation in the centre and only answer what waits on you. The new Decided tab on the rail lists what they agreed,
  what is still open and what waits on you. A heavy command waits until the judge has answered (Run now lets it
  through), the pair pauses when the judge has no new points or both agree, and Unpair ends it. <!-- big --> <!-- shot: 1.10.0-agent-pair.webp -->
- When an agent ends on a choice question (A or B?), Chat shows under its message a suggested answer and why (hover the name for the reason), and Judge it (Alt+J) starts a fresh sonnet session that reads the code without seeing which option the agent leans to and may name a better one. The judged answer sits first in the chips, so Cmd/Ctrl+Enter sends it. <!-- big --> <!-- shot: none -->
- A folded Agent sidebar still gets you to any agent: its thin strip shows a dot per agent (green working, amber
  asking, blue for turns you have not read, the open one on a lit tile like the selected row in the tree), and resting the pointer on it, or holding Alt, opens a small card of your agents by project to pick one,
  with their Alt+1..9 numbers while Alt is held. The terminal beside it keeps its size. <!-- big --> <!-- shot: 1.10.0-tree-peek.webp -->
- `wsh protect -- <command>` runs one long job with the machine held for it: it goes ahead of the heavy-job queue,
  starts once the heavy jobs already running finish, and every other agent's build, typecheck or test suite (and a
  run's Verify or Final) waits until it exits, even with the queue off or paused. The Jobs chip says Protected, and
  the popover lists it first.
- `docker build`, `docker buildx build`, `docker compose build` and `docker compose up -d` from an agent now wait their
  turn in the heavy-job queue like any other build.
- A board's header names the chat it reads, and its menu moves the board to another Claude chat of the project, even
  while the first one is still running; the board then reads the new chat. <!-- big --> <!-- shot: 1.10.0-board-chat.webp -->
- Hide turns, in a board's header, folds its turns column and ask box to a thin strip so the canvas gets the room.
- A reply that names a picture by its full path (`/tmp/shot.png`) shows the picture under the path in Chat, and Claude
  agents are told to write a picture they want you to see as an image, so it shows in the reply.
- Library → Boards can delete a board: the trash button on a row (on hover) or in the open board's header asks first,
  then moves the drawing and its turns to `~/.arc/trash`, where they stay 7 days.
- The agent panel's Files tree can make files and folders: New File and New Folder in a row's right-click menu (a
  right-click on blank space makes them at the top), or `n` and `Shift+N`; you type the name in place, and a new file
  opens in the File tab.
- `Ctrl+Shift+F` in the agent panel's Files tab searches inside the files: it opens Code's Search on the agent's folder
  with what you typed in the filter.
- Files outside the project that you give a council are copied into `docs/council/briefs/` when it starts, so the lines
  its report cites resolve on every machine; one too large to copy is named in the report instead.
- `wsh council redoc` rewrites a project's old council reports in the new short layout (`--dry-run` lists what it would
  rewrite).
- `wsh council refigure <id>` draws an old council's figures as charts: one small model call says how its verified
  numbers hang together (parts of a whole, a value before and after, a limit), Go checks each link, and the council's
  report is rewritten with them. A number that is the earlier value of another is no longer also taken as a part of it.
- A council Report's Figures table lists a number once even when the seats cited it in a file and in its copy, with
  both places in its source.
- A council Report's Figures are drawn, not only listed: the numbers the seats group together sit under the group's
  name, a whole split into parts is one bar of its parts (947 → 94 + 41 + the rest), a rate is a bar over its
  denominator (70,6% of 170 beside 79,5% of 151), a number and its earlier value show the change, a number held to a
  limit shows the limit and whether it is over, numbers over rounds or dates are a line, and numbers in one unit are
  bars side by side. The saved report gets the same groups, with a Relation column. Go checks every relation against
  the figures it verified, and lists one that does not hold under About the council. <!-- big --> <!-- shot: 1.10.0-council-figure-charts.webp -->
- A split on the Agent surface can be resized: drag the line between its cells to give one more room, and double-click
  it to even them again. Each project's split keeps its own sizes.
- A file pill or an `agent:` badge in Chat's message box can be edited: ← into it from after it (or → from before it)
  opens it back into its text, `@path`, with the caret in it; move the caret away and it is a pill again.

### Changed

- Chat's message box shows what you type as plain text: a ``` block, `inline code` and a `>` quote are no longer drawn
  as code boxes, chips or slanted quotes while you type them. Your sent message still draws them, and a pasted log or
  stack trace still goes in wrapped in ```.
- In a council report's Figures, the parts of one whole (94 | 41 of 135) each have their own colour, matched by the legend under the bar, instead of lighter and lighter shades of one colour.
- Your own council roles and groups (`councilroles.json`) now live in the vault and sync between machines like your settings. A role edited on one machine and another role edited on the other both keep their edits. The first start moves the old file from the config folder into the vault.
- Unread turns are marked in blue in every theme, as a chat app marks unread messages: the count beside an agent in the Agent sidebar, its dot on the folded sidebar's strip and the Agent badge on the nav rail. In the Claude and Carbon themes they used to take the theme's orange accent.
- Dragging an agent onto the split is smoother: the drop zones fade in, the highlighted half glides from edge to edge
  instead of jumping, and the row you drag dims while it is held.
- A council's saved report is now short: a to-do table (each task, why, the files it touches, its kind) and a table of
  the figures checked against the project's files, written in the question's language. The full reasoning, the
  discussion and everything about how the council worked move to a `.discussion.md` file beside it.
- A council's Report in the cockpit opens with the same two tables, To do and Figures, under the answer; At a glance
  and the figures that did not check out are folded under About the council.
- The version at the bottom right reads only the number again (`v1.9.0`); What's new, which it opens, says when the build was made beside the version. The commit stays in Settings → About.
- A message another agent sends you reads like a message in Chat: its whole text in the reading font, with its lists, paragraphs and `code` drawn as Markdown, folded under a fade with Show more when long, instead of six lines of monospace that began with the sender's tab id; that id is now a short chip beside the sender's name, which opens its conversation like the name does.
- On the sending side, a message an agent sends another shows in its Chat as a card where it was sent: who it went to, whether it started a turn, and the message as Markdown (read from the file it was written to when sent with `--file`). The answer it brings back with `--wait` or `wsh agents read` shows under it as a card of its own, instead of a tool line and an `.output` file to open.
- A visual drawn in Chat scrolls with the app's scrollbars: hidden until the pointer is over it.
- The installer is about 30 MB instead of 47 MB. To get there, Code no longer gives TypeScript and JavaScript hovers,
  completions or error squiggles (it still colors them), and a board's Chinese text draws in the system font instead of
  Excalidraw's hand-drawn Chinese face.
- A council's Ease of use seat also reviews what a screenshot cannot show: whether each state change animates or snaps, what a second press mid-slide leaves behind, the empty, error and long-text states, and the clicks a task takes; it says which of these it read in code and did not see.
- Opening a running agent's board from Library, a mention or `wsh ui` shows it alone over the Agent view, as a click on
  its tree row does, instead of putting it in a split beside the chat.

- A board's turns column slides open and shut when you hide or show it, instead of jumping.
- A board is a pane of its own in the split, like an agent: drag it by its bar, open more than one at once, and it stays
  open when the agent it was opened beside leaves the split. In the Agent tree it is a row of its own beside the
  agents, naming the chat it reads, and a cell of the split row while the split holds it; a click on its row shows it
  alone, the way a click on an agent does, its menu closes it or removes it from the list until it is drawn on again, and
  dropping it on the middle of another Claude agent's pane makes it read that chat.
- Switching back to an agent in Chat shows its conversation at once instead of a skeleton; what it wrote meanwhile
  appears when it has been read, all at once.
- The agent panel's Brainstorm tab shows each board as a small picture of the board itself, not just its file name; a
  click still opens it large.
- The agent panel's Brainstorm tab wears the amber dot while the agent asks you through the brainstorm, as the header's
  Brainstorm switch does, and the folded panel's Brainstorm, Initiative and Council icons wear the same dots as its tabs.

### Fixed

- A file path typed by hand in Chat's message box no longer turns into a pill at the dot before its extension
  (`@src/app.` became a pill of `src/app`); it becomes one once a space follows it or the caret leaves it.
- A long message of yours in Chat opens and folds smoothly on Show more / Show less instead of jumping.
- On Windows, an image an agent's reply names by a full path written with backslashes (`C:\Users\…\shot.png`) is drawn
  in Chat, where it showed as "not a full path".
- An agent's row in the tree no longer runs past its edge when it has subagents and background tasks: a single
  subagent or background task just shows under the row, a fold chip comes from two on, and two fold chips on one line
  keep only their counts.
- A new agent whose terminal was not on screen when it started (Start now on a held agent, or another view over it)
  starts at once and works on its task, instead of waiting until you open it.
- On Windows, arcterm no longer pops up a terminal window when it checks your agent CLIs' versions (such as
  `agy --version`, half a minute after launch and every 6 hours) or updates one.
- After you approve a brainstorm and start its run, the agent's row reads "starting run" and the builder check card reads Working until the run is created, instead of "asking question" and Waiting on you. A builder check waiting on you names it ("review builder check", "answer 2 builder questions") rather than "asking question" with no number.
- A project's Overview no longer loses an agent that sits idle or asleep in its tab. The Now column lists them under Idle, asleep ones with a moon, and the Activity footer's "Last 7 days" counts their sessions instead of reading 0 sessions beside their tokens.
- Sidecar's Resources (the wall's band and the small form's panel) shows its readings again. Since the last build it sat on "Measuring…" with empty charts however long you waited.
- A question in Sidecar's Needs you reads whole: a dot inside a file name or a version (`results.json`, 1.9.0) no longer cuts it to its last few words.
- The Latest note in an agent's initiative pane scrolls when it runs past six lines, instead of being cut off with no way to read the rest.
- Settings → Agents → Compact before the cache goes cold no longer says only Claude Code compacts an agent that stays
  awake: when Claude Code's own compaction is off, arcterm does it.
- In Chat, a `! command` an agent writes as a bare line, not in code, now draws as a command row with Run and Copy, exactly as written. Before, it read as a paragraph: the `**` inside a quoted string turned into bold and dropped out, so the command you saw and copied was not the one the agent wrote.
- When the project Overview's History cannot read its sessions, its heading no longer says "0 sessions": the count is left out and the error line under it says the read failed, with Retry.
- A table's Copy button sits beside the table instead of over its last header cell, and the copy pastes into Chat's input, an agent's prompt or an editor as a Markdown table instead of tab-separated text that lost its rows and columns. A doc or spreadsheet still pastes it as real cells.
- A council report's Figures now draws a rate and the earlier rate it replaced as one before → after chart ("79,5% → 70,6%, −8,9 điểm"), even when each rate has its own denominator. Before, the two stood as separate bars and the drop between them was not drawn.
- In the New dialog, a long command no longer drops onto a line of its own below the `›` prompt: it stays on the prompt's line and scrolls inside the field.
- A zoomed-out board's "Read <part>" label no longer covers a selected shape's style panel or the toolbar: it shows only while the pointer is over the drawing, and not while a shape is selected.
- A Claude agent you answer, in its terminal or on arcterm's card, reads working again at once. It used to stay "asking" in the tree and the roster until its next tool call, through a long answer or a file it was writing.
- A prompt that starts with `@` and the id of a council, a run or a past conversation now goes to the agent you typed it to, which reads that id, instead of being dropped as a message to an agent that isn't there.
- A message a hook stops before it reaches the agent now shows "Not sent" in Chat with the reason, and its text comes back to the box once. Before, Chat showed it as sent, and each retry added another copy to the terminal's box.
- A folded Agent sidebar stays folded when a new agent is held because the machine is busy, and when a council, a project's Overview or a board opens in the centre; it used to spring open on its own.
- A file path with a line range in Chat (`notes/todo.md:57-77`) is a link again, opening the file at the range's first line; in a terminal the range is part of the link too.
- Tab from New agent's Task box goes straight to the project again when the task has attachments, instead of stopping on each attachment chip first.
- Esc in Chat on a message you just sent with pastes now puts it back as you wrote it, pastes as chips, not wrapped in Claude Code's paste tags. Sending it again no longer leaves a stray copy of it under the conversation.
- A long code block in Chat no longer hides its lines under its header when the pinned prompt above it goes away: the header moves up as the pinned prompt leaves.
- Sidecar's Resources no longer sits on "Measuring…" when the machine is too busy to answer in time: it says it can't read and keeps trying, and its reads no longer pile up behind a slow one.
- Chat's tool rows are easier to read and to close. Hovering a command's line shows its description, not a tooltip
  holding the whole script; an opened row's header stays at the top of Chat while its output scrolls past, its command
  scrolls inside a box of its own, and a Collapse button at its foot folds it and brings you back to the row.
- Settings → Agents shows each Claude account's own limits. A `claude -p` an agent ran from its shell used your /login
  account but its usage was saved under the agent's token account, so a token account could show your /login
  account's numbers; the /login row now keeps updating while a token account is the one new agents use, instead of
  freezing at its last reading; and after /login moves to another account, the old account's numbers are no longer
  shown as the new one's.
- In a repository with more than 20,000 files, the Files tab and Code no longer drop the repository's own files when
  an output folder of thousands of untracked files fills the list: tracked files are kept first. Filtering the Files tab
  while it reloads no longer covers it with a loading placeholder, and a filter with no match says when only part of the
  files was searched.
- A new agent's name no longer flips to its project's name while it starts: it reads your first message until Claude
  titles the session, and the header fades the title's words in when it arrives.
- Updating arcterm removes the `wsh` copies earlier versions left in its install folder, which had grown by 14 MB per
  release (about 260 MB by 1.13.0).
- A running Monitor's Output tab shows what it has printed so far, instead of "No output yet" until it ends.
- Sidecar's Resources panel opened just after its column closed no longer flashes the column's charts for half a
  second before measuring.
- A paste you folded into a chip, sent while the agent was working, shows as a "Pasted" card in your message instead
  of raw text with `<\pasted_content>` tags, and its "Queued" bubble no longer stays stuck under the conversation.
- arcterm no longer loses its backend right after launch: when the window was busy for a while after opening, the link
  could drop and stay dead, so sleeping agents read as their project's name, Chat showed a skeleton and a pasted
  picture would not send until arcterm restarted. The link now holds through the busy start, and reconnects by itself
  if it ever goes quiet.

## 1.9.0 — 2026-11-22

### Added

- A dense board reads one part at a time: while its text is too small to read, a label sits over each part of the
  drawing; click one (or press `→` / `←`) and the board eases to that part at a size its text reads at, and `Esc` or
  Whole board goes back. The header names the part and steps through them.
- A long paste in Chat's box (10 lines or more, or 1,000 characters) folds into a "Pasted text" chip over the box,
  like an attachment, so your question stays in view. Click the chip to read it all or put it back in the text; it is
  sent after your message, fenced when it is code or a log.
- Hold `Option` (`Alt` on Windows) a moment on the Agent surface and each header button shows its key: `K` for Chat
  and Terminal, `D` the rail, `I` the initiative, `F` fullscreen, `S` Ship, `W` Close. Press `Option` and the letter to
  use it.
- When a Claude agent's context passes 200k tokens, Chat asks once over the box, while the agent is idle, whether to
  Compact or Clear it (or Later). It asks again only after the context has dropped under 150k and climbs back.
- The rail's Changes tab shows every changed file's diff in one scroll, grouped by folder: open a file or a whole
  folder to read its hunks, or Expand all. `Shift`+`N` / `Shift`+`P` step through the changes, `Shift`+`W` hides
  whitespace, and the tab widens with the File tab's grip.
- A board can be light: the sun in its top-right corner turns every board white, the moon turns them dark again.
- Beside a board, the agent list slides open and shut when you click its strip, and the strip's arrow turns with it.
- The agent list folds to its thin strip without a board too: click the strip beside it to hide the list and give
  Chat or the terminal the width, click again to bring it back. The choice is kept after a restart.
- Library → Boards reads the boards again each time you open it and has a Reload button beside the search, so a board
  file copied into the boards folder shows without reloading the window.
- Chat's `@` lists the project's boards (`@board`, `@draw` or part of a board's name), the one open beside Chat first:
  a pick puts the board in your message as a badge, and the agent draws your request on that board instead of starting
  a new one.
- Clicking Chat's Compacted line opens the summary the agent kept in the side panel, and a second click closes it.

- A board whose agent has ended opens beside the Chat of a running Claude agent of its project: Open beside Chat… in
  Library → Boards lists them, and the one you pick takes the board over, so you can ask on it again.
- The agent rail shows your agent's UI checks in a Verify tile: a failed step in red, a run that never finished or a UI
  change nobody checked in amber, with Ask the agent to rerun and Skip; the agent asks you before it merges while Verify
  is red or amber. <!-- big --> <!-- shot: 1.9.0-rail-verify.webp -->
- A diagram in Chat opens full size: click it, or Expand in the toolbar that shows over it on hover, then zoom with the
  wheel or + and -, drag to pan, and 0 or a double click to fit. Copy image puts the whole diagram on the clipboard as
  a sharp PNG on the app's background, ready to paste into a doc or a message. Agents now draw a flow or pipeline as a
  diagram instead of ASCII arrows in a code block. <!-- big --> <!-- shot: 1.9.0-diagram-zoom.webp -->

### Changed

- The panel that reads a file (and Transcript, Changes, Summary) drags much wider: Chat keeps a min-width of 420px
  instead of 640px, and a folded agent tree no longer counts its full width against the panel.
- A board now opens as its own pane beside the agent's Chat, and each agent's latest board is a row under it in the Agent tree.
  <!-- big --> <!-- shot: 1.9.0-board-cells.webp -->
- Focus read's reading line moves: drag the accent tick in the gutter up or down, in Chat or a Markdown Preview, and
  the line stays where you let go, for every agent and document, instead of always sitting a third of the way down.
- A Markdown document's Outline card opens over its rail of dashes, as Notion's does: whole headings, wrapped instead
  of cut, the one you are reading in blue, and the rail's lit dash is the text colour instead of blue.
- A dense board no longer puts a label over every part: the part under the pointer shows one Read label, and the header
  counts the parts with `‹ N parts ›` to read them in order. A board small enough to read whole has neither.
- A one-line command in a reply (`! task install`) is a box as wide as the command, with its Run and Copy beside it,
  instead of a bar across the whole Chat.
- A long paste you folded into a chip shows in your sent message as a "Pasted · N lines" card you open, the way a
  paste in Claude Code's own box does, instead of plain text under the question you typed.
- A Reply's quote goes into Chat's box where you are typing, drawn there as a quote, instead of a block over the box:
  quote, your words, another quote, more words reads in the order you wrote it, and a long quote scrolls with the text.
- Beside Chat a board shows only its latest turn, one line over the ask box, with "N earlier" to open them all, so the
  drawing gets the height.
- A passage you Reply to in Chat sits over the chat box as a quote block, like Notion's: a bar beside the words,
  upright and up to three lines, in line with what you type; a second quote is one more block under it, and the ×
  shows when you point at one.

- The context gauge turns red at 200k tokens instead of 300k, and Chat's context ring and its /context card now go
  amber at 150k and red at 200k like the details rail, showing the tokens beside the percent: on a 1M window a calm
  20% already means every turn re-reads 200k.
- A board open beside Chat gets most of the width: Chat narrows to a 360px column and the agent list folds to a thin
  strip, which opens it again until the board closes.
- Click an agent in the list and start typing: the text goes into its chat box, no `Tab` first. In Chat every letter is
  text: `j` and `k` no longer move between agents (the arrows in the list and `Ctrl`+`Tab` still do), and the letter
  keys `d`, `f`, `i`, `r`, `p` work in Terminal only; in Chat they are `Option`+`D`, `F`, `I`, `V` (review), `P`, and
  `Option`+`K` switches Chat and Terminal.
- Chat keeps more room for reading: a passage you Reply to sits as a small chip over the chat box instead of taking
  lines in it, and the prompt pinned to the top hides while you are at the end of the conversation.
- Brainstorm and initiative moved out of the band above Chat into two tabs of the agent's right panel: the brainstorm
  as one timeline with each board under its decision, the initiative with its chunks, plan to review and notes. The ◇
  chip and i open it. <!-- big --> <!-- try: go:agent --> <!-- shot: 1.9.0-rail-tabs.webp -->

- A board whose agent has ended is no longer stuck: the next agent of its project that draws on it by name takes it over,
  drawing and turns kept, and it opens beside that agent's Chat.
- A visual in Chat no longer shows its HTML file name in its header, only its icon.
- A council's Report now opens with What it settled under the answer: the direction it chose, what it agreed, what is
  still open and what it ruled out (with why). What it spent moves to the foot of the Report as one folded line of
  tokens, calls and time; a click still opens the per-seat charts.
- A board with Vietnamese text now reads in Shantell Sans, a hand-drawn face that has every Vietnamese letter, instead of
  the plain Nunito that sat oddly beside the sketched shapes.
- The Compacted line in the Agent details rail opens the summary in a Summary tab of the rail, with an x to close it,
  instead of a sheet over Chat; the summary scrolls on its own, and the tab widens with a drag like File.
- The rail's Council tab widens with a drag like File and Transcript, so a council's long messages have room.
- The "Báo lỗi arcterm" agent starts one run for all the small bugs it handles together instead of a run per bug, and
  holds a small fix it finds later until that run has landed.

### Fixed

- A file opened from a Claude agent's Files changed shows only that agent's own edits on its Diff, as the Diff surface
  does, instead of also showing a later change someone else made to the same file.
- Typing `>` in Chat's box shows the quote's bar at once, before anything follows it, instead of an empty line that
  gave no sign the quote had started.
- An agent with an unsent message in its box shows the word "draft" on its row's second line, in place of the blue pen
  at the row's edge that looked like a rename button.
- A new Claude session no longer opens with a reminder that some memories are over 30 days old: the start-of-session
  memory check names only broken memories (a missing file, a dead link or path), and old ones wait in Setup's memory
  review, where Still true quiets them.
- Opening a folded paste in Chat's box wraps its long lines instead of cutting them at the panel's edge.
- An image an agent's reply names by its full path (a screenshot it took, `![shot](/path/shot.png)`) shows in Chat,
  and a click shows it at full width, instead of a broken-image box; one named by a relative path shows its file name.
- Pinching to zoom a board on a Mac trackpad is smooth: the shapes no longer redraw on every frame of the pinch, only
  once when it ends.
- A visual drawn in Chat no longer flickers while the details rail folds or opens: it keeps its width during the
  slide and takes the new one once, when the column stops.
- A file attached in Chat, and a file open in a tab of the Agent panel, shows its type's icon (a PDF's, a
  spreadsheet's) instead of a plain page.
- Text you select in a file's Source view, and in the Code and Diff panes, stands out in the theme's accent instead of
  a dark tint that all but hid it.
- An agent that is compacting its conversation says "compacting…" on its sidebar row, not only in Chat.

- An agent's row no longer shows a server port that is the agent itself: on a Mac, Claude Code's own localhost port
  read as a server, and an agent in another tab of the same project showed in the Servers list.

- A diagram opened full size zooms smoothly: a wheel notch glides to its zoom instead of jumping, and a trackpad pinch
  zooms in the Mac app too. A label in a diagram's box no longer loses its last letter.
- A picture an agent read from a bug report (its screen.png) keeps showing in Chat after the report is marked done,
  instead of reading as no longer on disk once the report's folder moved to done/.
- A council report's direction card wraps a long file path in its title and First step instead of running past the
  card's edge.
- Words typed in Chat's box while Claude asks one question (the plan Handoff card among them) go as your answer, as
  the card says, instead of waiting as "Queued · sends once you answer" behind a question nothing else could answer.
- A fork started from a project's History (a session row's menu, Quick look, or the session pane) shows the
  conversation it forks in Chat at once, as a fork from Chat does, instead of an empty New conversation.
- On a narrow Chat (an agent beside a file Preview, say), the Skim and Focus read buttons in its top-right corner stack
  in one column, Focus read under Skim, so the conversation keeps more of its width; a wide Chat keeps them side by
  side.
- A session opened from Usage's By session table shows its transcript in Library, however old it is, instead of "This
  session is not in the archive yet" for one past the most recent 100.
- Escape on the Agent surface turns Chat's focus read off first, even after a click on the agent tree, the header or the
  Wake box, instead of leaving for the Cockpit with focus read still on.

## 1.8.0 — 2026-11-20

### Added

- A board can hold bar and line charts drawn to scale: give the agent, or the board's Ask, the numbers ("add a bar
  chart of pass rate: baseline 0.42, LLM 0.61") and the chart lands beside the drawing, with its values and labels, as
  plain shapes you can still move and edit.
- Claude agents can draw an explanation on a board: they run `wsh board draw` and a cheap drawer sketches the flow, the
  architecture or the choice in Excalidraw, while their turn in Chat gets a card with Open that splits the board beside
  Chat. Select shapes on the board and Ask: a question the drawer can't answer by drawing goes to the agent as your own
  message, and its reply is copied under it. Library's new Boards tab (key 4) brings every board of a project back.
  <!-- big --> <!-- shot: 1.8.0-boards.webp -->
- A council's Report draws what its panel found and spent: where each direction stands on evidence and agreement, who
  backed or opposed it, what each seat spent and read twice, and, on the Map, who answered which idea. Library's
  Councils tab charts the benchmark. <!-- big --> <!-- shot: none -->
- What your runs leave behind now waits under To review on the Brief, grouped by run: tick the things you want done and
  start one run with them, keep an item for later, or drop it. A run's lead files each open issue as a proposal, and a
  proposal from a run no longer lands in Needs you; `wsh effort backfill-proposed` moves what runs left since
  2026-11-13 into To review. <!-- big --> <!-- shot: 1.8.0-run-review.webp -->
- Agent's edits: a Claude agent's Diff now lists only the files it changed itself, rebuilt from its own edits, instead
  of everything that changed in the checkout since its session started. A switch under the panel's header takes you
  back to Since session start. A file the rebuild could not match exactly is marked (no backup, or changed outside the
  agent between its edits), and a caption counts the Bash calls that may have changed files it cannot show.
  <!-- big --> <!-- shot: 1.8.0-agent-edits.webp -->
- Open in Claude Desktop: an ended Claude conversation opens in Claude Desktop's Code tab to carry on there, from the
  icon beside Fork above its transcript or from its row's menu in a project's History.
- An agent that started a council has a chat button after its panel's tabs, with a dot while the council works or
  waits on you: click it, or press `c`, to open that council's Discussion.
- Focus read works in a markdown file's Preview too: the same pill at the top of its right edge (or Alt+R with the
  document in focus) lights a few blocks at a time and dims the rest, and J and K step through them. One switch for
  every markdown file, remembered.

### Changed

- A run whose plan is under review says how big the plan is in the Agent tree, "Plan review · 7 tasks", instead of a
  "0/7" that never moves before any worker starts.
- The council an agent started now shows in the Agent panel itself: a Council tab after Transcript holds the
  council's chat beside the agent's terminal, the seats' messages as they come, whose move it is (send held drafts on,
  read the report) and a box to message the council. `c` opens it, and Open shows the full Discussion. It replaces the
  chat button after the panel's tabs. <!-- big --> <!-- shot: 1.8.0-rail-council.webp -->
- A compaction's summary no longer opens in the middle of Chat: Chat keeps only the thin Compacted line, and the
  Compacted line in the Agent details rail opens the summary in a wide sheet at the window's right edge. A pi agent's
  compaction now shows in the rail too.
- A council's expert cards (the first step and the Map) now say what each expert is there for, under its name: its
  focus (`novelty`, `baselines`) and the start of its brief. Hover a card to read the whole brief.
- A project's History can fork a Claude conversation: Fork is in a session row's right-click menu and beside Resume
  in Quick look, as it already was in the full session pane.
- An agent's reply in Chat draws the agents, runs and councils it names by id (`4e6ea128`, or `agent:4e6ea128`) as
  badges with their names, as your own messages do: click one to open it. A commit hash or an id that names nothing
  open stays as written.
- Chat's suggested replies follow what you type: the chips your text matches light up (marks aside, so `dong` finds
  "đóng gói"), the rest fade, and the one your text starts shows its rest in grey in the box, which → or Tab fills in.
  Tab then walks only the matching chips.
- A brainstorm question in Chat shows its boards up front instead of only a small link at the bottom: when each option
  has its own board, the option's row carries a Board button that opens it large over Chat; otherwise the boards are a
  row of buttons above the options.
- The Council decisions block arcterm writes into a project's CLAUDE.md or AGENTS.md now lists only what was agreed or
  ruled out, without commit hashes or open questions, and with `/` paths on every OS.
- Claude agents now offer a council and wait for your yes, instead of starting one on their own; Setup's cost line says
  how many past councils its price came from.
- The council benchmark judges a Review report on its whole list, not its first 5 items, and `wsh council bench results`
  shows recall@5 beside recall@all. `wsh council bench rejudge` scores the reports already saved the same way, one opus
  call each, without running a council again.
- A council's saved report now opens with a chart of its directions by checked evidence and the panel's backing, and
  ends with charts of where the tokens went, how each seat looked things up (and how often it read a file another seat
  had already read) and when each seat worked. `wsh council bench results --chart` draws each variant's key lines found
  against its tokens per run.
- A Claude agent's card, Agent details rail and Hub peek count only the files that agent changed itself, so a second
  agent in the same checkout no longer shows the first one's uncommitted work as its own.
- A council's first round and its pause now use the whole width of the pane: the experts' cards and the ideas fill it
  instead of stopping at 900 px with an empty strip on the right, while an idea's argument keeps a readable line length.
- On Windows, heavy jobs and runs are held back for memory only once less than a tenth of the RAM is free, not a
  fifth: with 3 to 6 GB free on a 32 GB machine, builds and tests no longer wait one at a time and runs are no longer
  paused while the machine still runs smoothly.
- The tabs at the top of the Agent panel (Overview, Files, Changes, Transcript and the open files) are pills: the one
  on show is filled, the others light up when you hover them, in place of an underline.
- A file you @-mention in Chat shows its file type's icon (HTML, TypeScript, Markdown…) in the message box and in the
  sent message, the same icons as the Code tree, instead of one plain page glyph for every file.

### Fixed

- A visual an agent draws in Chat sits on the chat's dark background instead of a white box, even when its page sets
  no colours of its own.
- A conversation you resume no longer shows as working while it loads: it reads "resuming…", with no Stop and no
  working dot, until it is at its prompt, and is no longer counted as an unread turn once it gets there.
- Chat's Working line no longer blinks out and back when the agent takes a message you queued while it worked, which
  made that message jump down.
- A tool call Claude Code refuses for a malformed input now says why on its Tool failed line in Chat ("exactly one
  of command or ws"), instead of stopping at "InputValidationError: [".
- An agent can brief a board from a file (`wsh board draw --context-file`), so a briefing of several lines, or with
  Vietnamese accents, reaches the drawer intact from PowerShell instead of failing or being flattened to one line.
- On Windows, a council an agent starts through PowerShell now gets its card in Chat, and the agent's summary of its
  report draws in the council panel. Commands run through PowerShell also show their output in Chat the way Bash
  commands do. The summary also lands in the panel when the agent's wait for the report ran past its timeout.
- A board an agent drew from PowerShell (Claude agents on Windows) now gets its card with Open in Chat, as one drawn
  from Bash always did.
- Vietnamese on a board reads in one font and whole: a board whose text has Vietnamese letters the hand-drawn font lacks
  (ơ, ư, đ, ạ…) is drawn in Nunito instead of a mix of fonts with the ends of its lines cut off, and a board drawn before
  this turns when you open it.
- Chat's suggested replies to a question that offers options and asks something more ("A hay B, và có thêm X
  không?") now include each option, instead of several replies that all pick the recommended one.


- A fork of a conversation synced from another machine starts in the project's folder on this one, instead of your
  home folder with a "trust this folder?" prompt; with no such folder here, Fork says so and starts nothing.
- A fork's Chat shows the conversation it was forked from as soon as it opens, instead of "New conversation" until
  you send it a message, and its Working line no longer counts the hours since the last message it copied.
- A project's Overview opens faster: its History reads only that project's sessions, a page at a time as you scroll,
  instead of reading back through up to 1,000 sessions of every project first. While older pages are unread the
  session count reads "30+".


- Older: Conversation History in a project's Overview, and Conversation History on the empty Agent page, open the
  list of conversations again, not the last session you had open full width in Library.
- Chat's `@` picker lists only what the Agent tree shows at its top level: a run's plan reviewers, verifiers, workers
  and check sessions no longer fill it, so name the run or the agent that started them.
- A conversation forked from Chat's Fork is named after the agent it came from ("… (fork)"), not just "Fork".
- A council's price on the Token burn card and in Setup now comes from what your last councils actually cost, instead of
  a fixed guess that read 3 to 5 times low.
- A council report's Cite check no longer lists a file named by its bare name as Wrong: it reads it through the full path
  the report cites elsewhere, or lists it as not checked.
- A git that times out no longer reads as "no upstream" or a detached HEAD: Push no longer publishes the branch anew,
  and Pull says the read did not answer instead of reporting no upstream.
- Sessions counts the tokens of a session's subagents, so a session that fanned out reads the same there as in the
  details rail.
- A session opened with `!` is named by your first typed prompt (until then `! <command>`), not by the raw command tags.
- A field only one side changed (title, status, project…) is no longer lost when the vault syncs an initiative.
- An interrupted vault merge no longer blocks every later sync; the edits made since are kept.
- A config file replaced while arcterm runs (a project registered from a script, say) shows up without a restart, even
  when Windows still held the file for a moment.
- Chat's suggested replies to a yes-or-no question no longer repeat the yes in other words ("Đổi luôn đi" next to
  "ok"): an answer that only says the question's own action back is left out, and the ones left say something more.
- A task worker or judge reopened after its tab was closed stays out of Claude Desktop's CLI import, as it did when it
  first started.
- Chat no longer starts a background claude (~470 MB) to suggest replies to a line a Claude agent wrote mid-turn or
  to a reply it has already moved past, and an agent's own suggestion that takes over 5 s gives up so Chat's own call
  starts at once instead of 10 s later.
- Chat opens again where you were reading when you come back to an agent from another one or from its Terminal, even
  after the agent kept working meanwhile: it no longer lands on a later message or at the top of the conversation.
- A council seat whose answer comes back in the wrong shape is asked once more to resend it, so your question no longer
  goes unanswered while the council reads as done; a seat that still fails is named in the report's Run facts with the
  command that retries it.
- `wsh council show`, `wait`, `retry`, `summarize`, `stop`, `rm`, `pin` and `memory` take the short council id arcterm
  prints, as `wsh read` does.
- The phone page installed on your home screen reloads itself after arcterm updates, so new things on it (such as
  the Computer section's Locked or Unlocked) show without closing the app; it waits while you answer, chat or type.
  A page opened before this update needs one reload by hand.
- A Claude agent's suggested replies in Chat come about 2 s after its turn ends, as 1.6.0 promised: the agent's own
  claude worked them out, but its answer never reached Chat, which then started a claude of its own each time and
  showed the chips 6 to 15 s later.
- Chat's suggested replies are shorter and fit the turn better: no "build đi" or "làm đi" for work the agent already
  said it will do or that has nothing to build, and no reply that states something only you know ("no customer runs
  Wazuh"); a turn that only reports what was done gets none.
- What a `!` command prints in Chat is in colour, as an agent's command output is: the program's own colours, passes
  and failures toned, and the commands Task runs (`task: [install:windows] …`) in the shell's colours. `&&`, `<` and
  `>` no longer read as `&amp;&amp;`, `&lt;` and `&gt;`, in the command and in its output.
- Claude Desktop's "Import Claude Code CLI sessions" no longer brings in the sessions an orchestrator run starts on its
  own (task workers, reviewers, judges), so its Code sidebar keeps the conversations you had; a run's lead and a quick
  run are still imported.
- Focus read in Chat stays on when you scroll to the bottom while the agent is working, instead of the dimming
  switching off there with the button still on; the reply being written stays undimmed.
- In a narrow Chat, the text keeps clear of the Focus read and Skim buttons in the corner instead of running under them.
- A file opened from a turn's Edited files card shows its change even once it is committed: its Diff shows the newest
  commit that changed it, named above the diff, instead of "No change since the last commit".
- A long path or command in a Chat reply shows in full, wrapped over as many lines as it needs, instead of being cut
  off with "…" on a line of its own.
- A file link in Chat that names only the end of a path (`handbook/parsers/development.md` for
  `apps/portal/content/handbook/parsers/development.md`) now opens when exactly one file in the agent's repo ends that
  way, even if the agent read it through a shell command, instead of saying "File not found".
- Focus read in Chat steps smoothly: J and K (and the arrows) move at once, and quick or held presses glide on instead
  of stopping and starting at every block.

## 1.6.0 — 2026-11-19

### Added

- The Agent details rail's session block says when the agent last compacted: **Compacted · 202k → 13k · manual ·
  12m ago**, with ×2 ahead when it compacted more than once. A click opens the summary Claude kept, as Chat's divider
  does.
- The bug box can frame where it went wrong: Khoanh vùng under the picture lays the picture over the window, you drag a
  rectangle and press Enter, and the report goes to Jarvis with that area framed on the picture.
- The phone page's Computer section says whether the computer is **Locked** or **Unlocked** (Windows), and its Lock
  button rests while the screen is locked.
- A message queued in Chat while Claude works has a **×** beside Send now: it takes the queued messages out of
  Claude's queue and the turn runs on. ↑ in the empty box brings the text back if you want it.
- A run held because its final stage failed now offers **Land anyway** in Needs you, the Brief, the creature's peek
  and the run sheet, in place of a Land again that only re-read the same failure: after a confirm it lands the branch
  as it is, the same as `wsh runs land <run> --force`.
- A bug button at the footer's right end (also Ctrl+Alt+R, and "Báo lỗi arcterm" in the palette) reports a bug in
  arcterm on the spot: it captures the window, takes a line on what went wrong, and keeps the picture, the last 5
  minutes of the log, the version and the agent in focus on this machine. Nothing is sent anywhere.
  <!-- try: global:bug-report -->
- Jarvis's Waiting on you shows the bug reports waiting as one row, and Xử lý starts one Claude agent in arcterm's own
  repo that reads them all: it groups the ones about the same bug, starts a run for a small fix, files an initiative
  for a large one, and asks you back when a report is unclear.
- Chat's message box draws a `>` quote (slanted, with a bar beside it in place of the `>`) and `inline code` as you type them, as the sent
  message shows them. A pasted stack trace, log or block of code goes in wrapped in a ``` code block; Ctrl+Z takes the
  wrapping away and keeps the paste.
- A shell command in a Chat reply (a `bash`, `sh` or `powershell` block, or a `! command` line) has a Run button: it
  sends the command to that agent as a `! command`, as if you typed it in the box, so the output shows in the
  conversation and the agent sees it. With a draft in the box it asks you to send or clear it first.
- Sidecar's Resources can end an app: hover one of the other apps (Chrome, Docker…), press its × and then End, and
  every process of it closes, as Task Manager's End task does. The system's own processes and arcterm's have no ×.
  While the window's frame is red or amber, Resources says why in a line at the top; pressing it goes back to the
  dashboard.
- Sidecar's Needs you rows can be settled from Sidecar: each has its buttons (Accept or Dismiss a learned rule, Accept
  a run to check, Approve a gate, Retry a failed task, Work on a due chunk, an agent's options, Open). Each row also
  says what kind of thing waits ("Rule to approve", "Due", "Run to check", "Asks you") and how long it has waited, or
  how late a due chunk is. A run that finished with something unverified no longer turns the window's frame red.

### Changed

- An app in the Agent sidebar that stops on its own when nobody is using it keeps its row (it reads sleeping) instead
  of vanishing; only its Hide takes it out, until you open it again.
- Conversation History, the Canvas gallery and the Councils list now live on their own Library page (Ctrl+7, or g then l), with a
  tab for each, and the Agent sidebar keeps only what is live: your agents and terminals, with no History,
  Canvas gallery or Councils row and no Conversations section. A session opened from Usage, Jarvis or a project's
  Overview reads at full width in Library with Back to where you were, and a council that has left the sidebar opens in
  Library's Councils tab. <!-- try: go:library -->
- When the agent rewrites a brainstorm decision you confirmed, a sentence it changed in a few words now reads as one
  line, the old words struck right before the new ones, instead of the old lines all first and the new ones after.
- In Chat's message box, Stop sits at the far right after Send, instead of before it.
- Focus read in Chat starts at three blocks lit at a time, and its size button now goes up to five (×4, ×5). J and K
  slide the lit group one block at a time instead of jumping a whole group, J goes on to the last block (the group
  shrinking to the blocks left) instead of stopping when the group reaches the end, the accent tick stays beside the lit block
  (at the end of a conversation too), Escape turns focus read off, and when a turn you were following ends, the new
  reply is lit from its start.
- Chat's suggested replies answer a yes-or-no question at once with ok and không (yes and no in English), and the
  model's fuller answers join after them when they come. The row is no longer capped at three: it shows every
  suggestion that fits whole on its one line.
- Sidecar's small form (the S button) and the smallest the window drags to are now 340 × 640, tall enough for
  Resources to show its charts, arcterm's rows and the other apps without scrolling. Resources' "Other apps" title is
  no longer cut off in it.
- A run's lifecycle timeline folds neighbouring rows with the same title into one ("Cleanup complete ×14 · t-1 →
  t-14", open it for each task), writes a time range with its date and hour once ("Nov 14 01:19–20") so titles no
  longer cut off, and names a paused or resumed run in words, with who paused it and the RAM it held.
- A step the agent took alone between two paragraphs in Chat (one command, one file read) shows as its own row in a
  box, which opens to its output, instead of a line that opened to a row saying the same words again.
- A click on the thumbnail of a picture the agent read in Chat opens the picture full size at once, instead of opening
  the line, then its row, then the picture.

### Fixed

- Chat's suggested replies no longer vanish when you paste or attach an image: they stay above the box, and a click
  sends the reply with the image attached.
- Typing ``` in Chat's box and pasting right after it no longer turns the rest of the message into code: the paste goes
  on the lines under the fence and the block is closed after it.
- A `!` command you sent from Chat keeps its colours in its bubble, as the box drew it while you typed it, instead of
  turning plain white once sent.
- A split of No folder's agents and terminals shows as one split row in the Agent tree again, as every project's does,
  instead of its cells staying separate rows.
- Sidecar's Resources no longer sits on "Measuring…" with empty charts after arcterm restarts with Sidecar open, or
  after the main window reloads: it asks for its readings again instead of waiting to be closed and opened.
- Chat's last line (the Working line above all) is no longer dimmed by the fade over the box: the fade shows only
  while the conversation runs on under the box.
- Chat's `@` list shows a run once: its lead agent, with the same title, is no longer listed beside it. A name typed
  without its spaces still finds it (`buildl` finds "Build Library"), Vietnamese matches whichever vowel the tone was
  typed on (`baó` finds "báo"), and the letters that matched are highlighted on agent and run rows as on file rows.
- Sidecar's Other apps lists WSL's and Docker's virtual machine (VmmemWSL, Vmmem) with the gigabytes Task Manager
  shows, and names each app's WebView2 panes after the app (`WebView2: ms-teams.exe`) instead of summing every app's
  into one msedgewebview2.exe row.
- A command an agent ran is in colour wherever it opens (a Chat step, its full view, the live feed): the command in
  the shell's colours, and its output either as code (a `sed`, `cat` or `grep` of a source file, line numbers dim)
  or in the colours its program printed, a failure red. A Grep step's matches in a source file, a failed git command
  in Diff and a task's Verify output in the run DAG are coloured too.
- A `.jsonl` or `.ndjson` file opens in colour, like JSON, with no error marked on every line after the first.
- Sidecar shows every run in progress, not only the newest: a Runs box above Needs you lists up to three, a failed run
  first, and sums up the rest in one line ("+2 more · 1 failed") that opens them in Jarvis; a row opens its run. The box
  stays when the memory band shows, and the "due today" line it repeated from Needs you is gone.
- Sidecar's Resources view names each agent by its task, as the cockpit does, instead of a row of "arcterm" (the
  project's name), and its arcterm mark no longer draws a bold "t" beside a thin, jagged chevron.
- A question an agent asks stays in Chat with its choices while its background subagents keep working, instead of
  turning into an "Answer in Terminal" card a few seconds later.
- A line you type straight under a `>` quote, with no blank line between, shows in your sent message as its own line
  under the quote, as the box drew it, instead of inside the quote.
- Clicking an agent whose Chat reads with focus read puts the keyboard in its conversation, so J/K step blocks at once
  instead of moving to the next agent in the tree.
- Chat's usage-limit warning and suggested replies no longer show the conversation through them when
  you scroll up: the fade under them now grows with them.

## 1.5.0 — 2026-11-19

### Added

- Chat warns above the box when the Claude account an agent runs on is near its weekly (80%) or 5-hour (90%) limit,
  with the reset time. With more than one account it names the one in use and offers Switch to the account with the
  most room, which moves this agent over and offers to restart the others; Snooze hides it for an hour, four hours or
  until tomorrow.
- Sidecar shows what everything takes, like Task Manager: across the bottom of the full window a Resources band charts
  the machine's CPU, RAM and GPU over the last 5 minutes and lists Sidecar's own CPU, GPU and RAM, the rest of arcterm,
  each agent, and the other apps holding over 200 MB, each row with its icon (the app's own, or the agent's runtime
  logo); in the small form the RAM · CPU figures in the title bar open the same as a panel (Windows). <!-- big -->
- On the phone page, tap a Claude or pi agent in the Agents list to take it: read its transcript, send a prompt, stop a
  turn or approve a permission from the phone, without handing it over at the desk first; if you leave without doing
  any of those it goes back to the desk by itself. A new Computer section locks the PC and turns its volume down, up or
  off (Windows and macOS).
- The Task box of New agent works like Chat's box: `@` names an agent, a run, a council, a past conversation or an
  initiative as well as a file, `/` lists Claude Code's commands, and any file can be attached (paste, drop, the
  paperclip or Cmd+U / Ctrl+U), not only images.
- A Jarvis theme in Settings → Appearance: a deep navy ground, thin cyan-tinted edges and a cyan accent, like a
  heads-up display.

### Changed

- An agent whose work is done shows one Close in its header: the × turns into the green ✓ Close with the session's tokens, instead of the two sitting side by side.
- The phone page's Agents list shows only live agents (a session back at its shell is gone from it), with a dot that
  shows what the agent is doing and a line under its name: its question when it asks, the first sentence of its last
  reply when it is idle. A run's workers are one row under Runs that opens to its worker lines, the header counts what
  needs you ("3 need you"), and a chat loads older messages when you scroll to its top.
- In an empty chat box, Cmd+Enter (Ctrl+Enter on Windows) takes the first suggested reply.
- Sidecar's full window no longer draws each agent's last 2 hours as lanes: the Resources band stands there instead.
- An agent whose brainstorm's builder check waits on you (a builder question, or the review to approve) now reads as
  asking: its row in the Agent tree breathes amber, and it counts in Cockpit's Needs you.
- A run's final stage and an agent's background tasks show their commands' output in colour, as a terminal would: a
  test that passed has a green ✓ (or `ok`), one that failed is red, warnings yellow, skips and each test's time dimmed,
  `git status -s` in git's colours and a task's `[exited with code N]` green or red. Output that comes with its own
  colours keeps them.
- Chat's bash mode looks like Claude Desktop's: the box stays one row with a Bash pill beside Send, instead of a
  caption over a dark well.
- A one-line command in a reply (`! task install`, a one-line `bash` block) is one compact row with Run (▷) and Copy
  at its right, instead of a block with a header, Wrap and a line number.
- An agent's run link (a worker's ↑ way back to its lead, a lead's own run, the runs a session started) sits on the line
  under its name, after the project, so a long name no longer gets cut to make room for it.
- A long message of yours folded behind Show more opens with a click anywhere on its bubble; once open, only Show less
  folds it again, so you can still select its text.
- Focus read in Chat is each agent's own: turning it on for one agent leaves the others as they were.
- Clicking a file in the "Edited N files" card that ends a turn in Chat opens it in the rail beside the terminal, in a
  tab of its own, on its diff against the last commit (also for a file in a worktree under the agent's folder; a change
  already committed says so). See all still opens the Diff.
- Switching back to an agent in Chat shows a skeleton while it reads what the agent wrote meanwhile, then draws the
  conversation at once, instead of opening each of those rows one by one.
- Chat no longer draws commit suggestion cards: an agent that has to ask before committing asks in plain words again,
  and no longer writes the suggestion as an `arc-commit` code block.

### Fixed

- An agent resumed or woken after a night idle no longer reads "Working (10h 24m · ↓ 841 tokens)" in Chat while it starts: the time and tokens of a turn that already ended are not counted again.
- A background task's or server's output opened in full view shows its colours, as its peek does, instead of the raw escape codes.
- On a Mac, Sidecar's Resources panel and the agents' RAM now show figures instead of "read on
  Windows only": arcterm itself (with its WebKit processes and Sidecar's own row), each agent and run command, and the
  apps outside arcterm with their icons, each app's helpers counted under it (Zalo's renderers under Zalo).
- On a Mac, Sidecar's Resources shows the swap in use beside RAM's figure ("6.3 GB of 8 GB · swap 3.6 GB"), when
  anything is in swap.
- Hovering a Resources chart shows the reading in a label over the plot, so the title row and the panel around it no
  longer shift as the pointer moves.
- With Resources open, Sidecar no longer draws the dashboard hidden under it, which held a full-window image of its
  own on a Retina screen.
- Sidecar redraws only its CPU and RAM figures when they alone change, instead of the whole dashboard every 5 s, so
  its memory climbs less between clean-ups.
- A hidden Sidecar (minimized, on another Space, or covered whole) is sent nothing until it shows again, when it
  catches up at once, so it does not keep redrawing out of sight.
- In Sidecar's small form, the title bar's figures switch the whole window to Resources and back, as a tab does,
  instead of dropping a box partway down over the dashboard; on a Mac its note names Activity Monitor's memory figure.
- Sidecar no longer paints a text selection over its labels and buttons when you drag across it or press Cmd+A.
- On a Mac, Sidecar's coloured frame follows the window's own rounded corners, which macOS 26 and later round more, so
  its line no longer breaks off at the four corners.
- Cmd+A or a drag over Chat no longer paints a selection over the usage warning, the chips and the box's frame.
- A message from Chat to an agent whose Claude Code had exited (`/exit`, a crash) starts it again on its conversation
  and goes in once it is back, instead of failing with "no controller found for block".
- Switching the agent on screen (from the tree, Sidecar or a terminal) no longer crashes the agent header with
  "number … is not iterable".
- Typing in the find bar of a long session no longer lags: each key took up to a few tenths of a second on a session
  with a million characters of conversation, and now takes a few milliseconds.
- A Claude agent left idle on screen is compacted again before its prompt cache goes cold when Claude Code's own idle
  compaction is off (auto-compact or `idleCompaction` turned off): since 1.0.7 nothing compacted it, and the next turn
  after an hour re-read the whole conversation at the full rate.
- An agent or terminal started in No folder from the New dialog sits in No folder in the Agent tree, rather than in a
  second folder named Home beside it. A project of yours named Home keeps its own folder.
- A project you add or remove shows in the cockpit as soon as it is saved, also when the machine is busy: arcterm
  waited for the config file's change event, which under load came half a minute or more later.
- A brainstorm's Decided so far rail always opens as wide as the agent's details rail, so switching to it moves
  nothing; a width dragged there no longer sticks.

## 1.4.0 — 2026-11-18

### Added

- When an agent's work is done (its last turn committed and you have read it), the suggested replies over Chat's box end
  with "close agent", which closes it as the header's ✓ Close does.
- A shell command shows in colour as you type it in Chat's bash mode and in a reply's shell block: the command apart
  from its arguments, flags and pipes dimmed, variables and strings in their own colours.
- A picture the agent read shows as a small thumbnail in Chat: at the end of its folded line of steps and of its Read
  row, which now opens to the picture itself (click it to see it full width).
- A turn in which the agent drew design boards now ends in a Canvas card in Chat, with a small live picture of each
  board it drew: click one to look at it full size over Chat, Look at all to see them side by side, or Open in Canvas.
- **Your phone as a remote for arcterm**: through Tailscale (no domain needed) or your own Cloudflare tunnel, set up in
  Settings → Remote (or `wsh remote setup`), an installed web app on your phone lists what waits on you and every
  live agent with its state (working, idle, asking), pushes a notification when an agent asks, and answers its
  questions. Hand a Claude or pi agent to the phone (`p`, or More → Hand to phone) to read its
  transcript, send the next prompt, stop a turn and approve a permission prompt from the phone. It runs only while you
  turn it on; a Remote chip in the footer shows it. <!-- big -->

### Changed

- Sidecar now wears a HUD look, in the full window and in the small form: a blue-black ground with glowing cyan rings,
  tick marks and corner brackets that bend round the rounded corners of every box.
- Focus read in Chat fades in steps: the block before and after the lit one stay half bright, so you keep your place,
  and `J` / `K` pass over tool steps and cards to the next block of text. Its button and the `K` `J` `Q` buttons
  under it are now one pill, with a ×1 / ×2 / ×3 button on it that lights one, two or three blocks at a time: `J` / `K`
  then step a whole group and `Q` quotes all of it. <!-- try: chat-focus-read -->
- A Claude agent's suggested replies in Chat come sooner, about 2 s after its turn ends instead of 5-6 s, and no longer
  start a second claude (about 470 MB) each time: the agent's own claude works them out.
- Scrollbars stay hidden until you point at the area that scrolls, then show as a thin bar that thickens under the
  pointer, so the sidebar, Chat and lists read as clean panels.
- A message you send while the agent works no longer has a Queued caption under it: its dimmed bubble says it waits, and
  the line under it is Send now alone (two or more still read "2 queued").
- Background tasks in the agent's details rail split into Running and Finished, each with its count, and each task
  shows how long it ran. A click opens it in place, with its command and the end of its output in colour; Open full
  view opens the whole output beside it, as a click did before.
- The agent header puts the project and initiative on a second line under the agent's name, in the height the header
  already had, so the run link, model and context beside it get the room back.
- Sidecar's small-form button is a screen with a small window in its corner, so it no longer looks like the full
  screen button beside it, and the full window has its own pin button, so a maximized or full-screen Sidecar can stay
  on top too.
- The Comment button on text you select in a markdown doc now floats above the selection, at its start, instead of
  under it.
- Agents with no project now sit in No folder in the Agent tree, with the terminals that have none, rather than in a
  separate "ungrouped" folder.
- An app's row in the Agent tree says its state in a word or two (external, port taken, no page, retry in 8s), so it
  is no longer cut off. Hover the row for the full sentence.
- → Sonnet in the Consumers panel re-runs a working run worker's task on Sonnet, after a confirm: a model switch
  would only land when its turn ends, which for a worker is the end of its task.
- A terminal in a split shows a terminal mark in its bar, and Move to the panel, as it does when it is the one in focus.
- Chat's Pick a board card opens its boards in a window over Chat instead of switching to the Canvas: Compare shows
  only the boards the agent asked about, side by side, and a click on one shows it alone with a Pick button. Open in
  Canvas is still in that window.

### Fixed

- A dev server that starts and detaches itself (Astro's `astro dev`) is no longer put down to an agent of another
  project whose background task happened to end as it came up, and a project kept in a folder inside its repo shows
  the servers running under that folder on its folder in the Agent tree.
- Chat no longer jumps around a send: a message that takes a few seconds to reach a busy Claude Code stays in place
  instead of vanishing and coming back, the "working" line opens and closes smoothly instead of shoving the
  conversation as each turn starts and ends, and a message of yours that lands with nothing standing in for it opens
  like any other row.
- Selecting text in Chat keeps the words their own colour, and the highlight behind them is your system's own selection
  colour rather than the theme's accent.
- Opening arcterm from the Start menu or a shortcut while it runs in the tray brings its window back, instead of
  starting a second arcterm that stopped on "wavesrv did not report its ports" beside a second Sidecar and tray icon
  (Windows). When the backend does stop at launch, the error now says why at once rather than after 15 seconds.
- Sending a message in Chat no longer folds away the last turn's "Edited N files" card and opens it again a moment
  later: the conversation stays still until your message lands.
- A run's line in a narrow Agent tree says its stage again ("Working · 0/5", "Planning · 0/5") whenever there is room
  for the word whole; it is left out only when it truly does not fit, instead of below a fixed 240 px.
- In focus read, ↑ and ↓ step one block like K and J instead of scrolling a little and jumping back.
- Sidecar's alert frame follows the window's rounded corners on Windows, maximized or full screen included, instead of
  being cut off at them, and the heaviest-agent cards in its RAM band no longer squeeze an agent's name to one letter:
  the buttons wrap under it.
- The Consumers panel no longer shows a pi or codex agent as using no tokens: it says it cannot tell, since it reads
  only Claude's transcripts.
- Picking No folder for a tool in the New dialog opens it in your home folder even when you have a project named Home.
- A folded project folder that holds only apps says how many it holds, rather than looking empty.
- Changing where a built-in tool opens (Setup → Tools) no longer fixes its command in `tools.json`, so a later
  arcterm that changes the tool's command still reaches you.
- Changing Opens in or Shows right after turning Keep running on or off no longer undoes that Keep running click.
- Opening an app and starting it at nearly the same moment no longer leaves an extra tab behind.
- A server in the agent's rail that refuses to stop (access denied) says why on its row, and an app that refuses Stop
  or Restart from its menu says so, rather than the click seeming to do nothing.
- A terminal on another machine is no longer marked as in a removed folder because a local folder with the same path
  was deleted.
- Switching between HTML files no longer flashes white before the page shows.
- On a Mac, Sidecar is a native window like the main one: rounded corners, a shadow and the traffic lights, whose
  green button takes it full screen in both its forms.
- A file an agent edited on your other machine (a session started on Windows and resumed on the Mac) opens from the
  card at a turn's end, found in the agent's folder here, instead of "This file no longer exists".

## 1.3.0 — 2026-11-17

### Added

- **Focus read in Chat**: turn it on with the button beside the highlighter (or Alt+R) and a reading line a third of
  the way down lights one block of the conversation at a time and dims the rest. `J` / `K` or Space step block by
  block, `Q` quotes the lit block into the box (a code block fenced, a table as a table), and scrolling settles the
  nearest block onto the line. A reply still being written and anything waiting on you are never dimmed.
  <!-- try: chat-focus-read --> <!-- big -->
- An agent whose chat box holds a message you started and did not send shows a pencil after its name in the Agent
  tree, so you can find the one you were writing to.
- The Agent tree shows a server's port (`:4321`) on the agent or terminal that runs it, and on its project's folder
  while the folder is folded or when no row of it holds the server, so you can tell which project has a server up.
- Pick several agents in the Agent sidebar (Ctrl+click, Shift+click) and right-click one: Close N agents closes them
  together, asking first when one is working. Agents working for a run stay; close those from their run.
- References to agents, runs, councils, past conversations and initiatives you write in Chat (`agent:7cd99627`,
  `session:9f31c2a4`, or picked from `@`) show as badges with their name, tinted by kind, with a live agent's state, a
  conversation's age or an initiative's chunks done; click one to open it. <!-- big -->
- A link in Chat shows a small copy button on its top-right corner when you hover it, over none of the words around
  it, and a right-click on it offers Copy link: either copies its url without selecting the text.
- The New dialog's Project and Session columns have a magnifier (or `/`) that opens a search box in place of the column
  header. Project filters by name; for Claude Code and Pi, Session filters by title at once and then adds the sessions
  whose conversation holds the words, under "Matched by content", each with its snippet. <!-- try: new-agent -->
- Conversation History has a search box that finds past sessions of the last 30 days, across projects, by what was said in
  them, and opens a result scrolled to its match with a find bar (`Enter` for the next match). <!-- try: go:history --> <!-- big -->

### Changed

- Brainstorm keeps the right column: its Boards and Decided so far take the agent details panel's place, so switching
  between Chat, Terminal and Brainstorm no longer moves the header's buttons. With the details panel closed (`d`) they
  stay beside the question as before.
- A reference or an `@path` you type or paste into Chat's box becomes a badge or a file pill as soon as a space or
  punctuation follows it, and deleting one leaves a single space.
- The run launcher's When choices (Run now, After run…, Queue) are pill badges now, so none gets cut off, and the one
  Jarvis suggests carries a small Jarvis badge.
- A turn in Chat reads calmer: a stretch of one command reads as what the agent said it does ("Checked the working
  tree") instead of "Ran a command", a running stretch stays one folded line with its spinner until you open it, the
  Working line no longer repeats the running call, and a finished stretch shows its time only from 10 s up. A finished
  turn that changed files ends in a card of those files with their +/− lines; click a file to open it in the Diff, or
  See all for every change.
- Chat's box is one line now: `+` at its left, your text, and Send (Stop while the agent works) at its right. It grows
  for several lines, an attachment or a `!` command, with `+` and Send moving to a row at its bottom. The model and
  effort, the permission mode and the context ring sit under the box as plain text, and the Show the diff / Open the
  terminal chips and the suggested replies sit above it.
- The second line of each row in the Agent tree (a run's workers chip and progress, an agent's model and badges, a
  conversation's details) starts at the row's left edge, under its icon, so a narrow tree shows more of it: a run's
  "Working · 0/3" now reads whole from a 240 px tree instead of 300 px. Narrower than that, the run's line leaves out
  the stage word rather than cutting it to "W…": it shows the count alone, coloured by the stage, with the stage in its
  tooltip.
- Opening a run from an agent (a brainstorm's run line in the Agent tree, its Open run, or Open run on Chat's run card)
  shows it in the Agent tree first, its lead selected and its lanes unfolded, instead of switching to Jarvis; a run with
  no agent left in the tree still opens in Jarvis.
- A canvas board's screenshot button (Copy, at the board's top right) shows a camera instead of the copy icon.
- When a run's reviewer rejects a task for the first time, the worker that built it gets the findings in its own
  session and tab, so it fixes its work remembering why it did what it did, instead of a new worker starting over. A
  worker whose context is already 150k tokens or more, or one that can't be reopened, is still replaced by a new one;
  the run's timeline says which happened.
- A queue tag in the Agent tree (`#1`, `×2`) opens the Heavy jobs popover with that row's jobs selected, so you see at
  once which one is yours.
- The agent header no longer shows the Alt+C keycap, and Mark done no longer shows its `m` keycap (its tooltip still
  names it); both keys still work.
- Selected text in Chat is highlighted as one shape with slightly rounded outer corners, also when it wraps over
  several lines: the corners where one line meets the next are square.
- A project's Overview fits the screen: the header and Activity stay put, and Now and History each scroll on their
  own.
- Close brainstorm in the agent's More (⋯) menu takes the brainstorm pane and its Chat card down so you can talk on
  in the terminal, and telling the agent to stop the brainstorm now closes it too. The file keeps what was decided,
  and resuming it brings the pane back.
- An agent that must ask before committing shows a commit card in Chat: edit the message, untick a file, and press
  Commit to have the agent commit exactly that.
- On Windows each Claude agent uses about 56 MB less memory: it now starts on its own instead of under a PowerShell
  kept open for it. Agents installed as a `.cmd` (npm shims) still start through PowerShell.
- Claude Code's "trust this folder?" prompt shows in Chat as a card with No, exit and Yes, I trust this folder, where
  Chat used to stay on the agent's last step while the terminal waited for an answer. The agent reads asking and
  counts in Needs you while the prompt waits, instead of staying "working".
- Sidecar is now a dashboard: what waits on you counted in the middle of an orbit of your agents, the queue to answer
  from, the run and the last 2 hours, framed red when RAM is critical or a run fails; shrunk, it keeps the count, the
  queue and a dot per agent.
- On Windows, Sidecar has its own taskbar button with its own icon, arcterm's mark with a small screen, instead of
  sharing arcterm's.
- Leaving the Transcript tab after reading a long session back to its start gives that memory back: arcterm keeps
  only the session's recent part for when you come back, as it does after a first read.
- The Agent sidebar widens to 280px whenever RAM and Tokens are both on, Age on or off, so a row's second line has
  room for its words; turning RAM or Tokens off still narrows it to 248px.
- Chat's Working dot crackles with current while the agent works: bolts strike out from its core at a new angle,
  length and zigzag each time, the core flickers, and now and then the dot and the Working words jolt and flare. With
  reduced motion it stays still, as before.
- An agent with more than two servers running shows the first two ports and `+N` beside its server mark
  (`:5175 :9230 +2`) instead of every port; hovering the mark still lists them all.
- When an agent's header is too narrow for everything, its buttons on the right (Chat, Terminal, Ship, Close) show
  only their icons, so the name, project and model keep their room and no longer run under the buttons; the words
  come back once there is space. Hover a button for its name, and Close for the session's tokens.
- Chat sums up each stretch of tools in words ("Edited server.js, ran 2 commands +5 −2 · 38s"), says what a running
  tool is doing, and shows a command by its description; the command itself shows when you open the line.
- An opened stretch of tools in Chat is one bordered box with a plain row per tool ("Edited server.js +5"): a command
  opens to its command and output in the box, a file's name opens the file, and a failed tool says so in red on its
  own row. The file chips under each stretch are gone: the edit rows carry the files and their counts.
- A council's Setup draws each seat's letter on a disc in its colour, as the Discussion and the map do, instead of a
  coloured ring.
- The agent header keeps Split and Fullscreen in its More (⋯) menu, so it shows only More, Float and Close beside the
  view control; Settings → Appearance → Agent header puts any of Split, Float and Fullscreen back in the header.
- The agent header's view switch carries an icon before each word (Chat, Terminal, Brainstorm, Canvas, Review), as
  does a split cell's Chat | Terminal switch, and the header's buttons read the switch, Split, then More (⋯) beside
  Close.
- The chat box's `@` list shows the agents of the chat's own project first, so one there is no longer pushed out by
  agents of other projects.
- While an agent asks you a single question, a message sent from the chat box goes to it at once as your answer,
  instead of waiting until you answer on the question's card. A card with several questions still holds the message.
- Asking an agent to "create an agent in <project>" now opens a real agent in that project's tree, with its own tab,
  instead of a hidden subagent inside the asking session.

### Fixed

- A brainstorm board opened from Chat covers the Focus read and Skim buttons, instead of the two buttons floating over
  the board.
- An agent's header and its run chip in the Agent tree list the runs it started in a project opened after arcterm
  launched, instead of missing them until a restart.
- An agent's step list in Chat shows as a checklist when it writes its steps as a Markdown task list (`- [ ] …`),
  instead of as a block of code.
- A run whose lead was started again (after arcterm restarted, or when the lead's process died) keeps its new lead
  on the run's row in the Agent tree, instead of the old lead's sleeping tab holding the row and the new lead showing
  as a separate agent.
- An agent whose run you cancelled and then queued again reads only the queued plan, not `cancelled` beside it.
- The Heavy jobs popover stays where it opened after Run now, instead of jumping to the bottom right corner when the
  queue tag you opened it from goes away.
- A sleeping agent keeps its conversation's title after arcterm restarts, instead of now and then reading as its
  project's name until the next restart.
- Selecting text in Chat that runs over a `code` span highlights it in the same colour as the words around it, instead
  of a second, darker shade where the span's own background showed through.
- A run's Final verification shows a long output line whole, wrapped in its box, instead of cutting it off at the
  box's right edge.
- Sidecar shows every agent that is asking you, even one in another project than the Cockpit's filter or in the
  Background lane, where the title bar could say "1 need you" while the small form said nothing waits on you.
- A 1-9 answer from Sidecar goes only to the question you saw: when the agent asked something new in the meantime, the
  answer is dropped instead of landing on the new question.
- A maximized or full-screen Sidecar on a high-scale screen (a 1920 px screen at 175%) shows the wall of agents instead
  of the small form.
- A server an agent or terminal starts with `wsh detach` shows in Servers as that agent's or terminal's, with Log
  opening its log file, instead of "no owner". One started before this update stays "no owner" until it is restarted.
- A highlighted sentence in Chat that ends on a bare link (`==… http://localhost:4321/.==`) is highlighted again,
  instead of showing its `==` marks with the link running on into them.
- A Markdown Preview that holds a placeholder in angle brackets (`<a complete script>`, `<name>`) shows it as written,
  instead of turning everything after it into one link or hiding it.
- Once a brainstorm's run is under way, its agent's row in the Agent sidebar drops the builder check and judge chip
  and their rows; a check that still asks you, or that you have selected, stays.
- Chat's quick pick card now shows when an agent names its canvas options as "**A, chip trầm**", with a comma
  after the letter, instead of leaving you only the guessed reply chips.
- A brainstorm you keep talking in after its run finished shows its cards in Chat again (a builder question, Confirm the
  design), instead of none until arcterm restarted.
- Chat no longer shows a "Waiting on you in the terminal" card quoting only Claude Code's mode line while an agent
  waits on you, and the mode chip under the chat box follows Shift+Tab again. A permission dialog's card also stops
  showing the dashed lines around a command as part of its text.
- An idle agent about to sleep no longer gets `/compact` every 10 minutes ("Not enough messages to compact") when
  the compaction does not show up where arcterm looks: one that found nothing to compact, or never landed, lets it
  sleep. A session forked off an agent's tab (moved to the background) now reports its work into the tab instead of
  being dropped as late.
- A run's lead row in the Agent tree shows one queue tag for the lead's waiting command, not the same `#1` twice.
- arcterm no longer stalls for seconds at a time with many agents open on a store holding thousands of past runs:
  each agent's asks, effort updates and the resource meter made the backend re-read every run (tens of MB) to find
  the agent's run, which held up messages you sent and terminal output.
- A council's Summary no longer offers Summarize when every idea in it is still a held draft or was dropped, as the
  Discussion already did: the summary had nothing to work from and could only fail.
- What a council settled now reaches the project's CLAUDE.md even when an agent or an editor has the file open at that
  moment (Windows); before, that update was dropped until the council's Memory changed again.
- A council no longer fails to save ("Access is denied") on a busy Windows machine while the cockpit is reading it,
  and no longer reads as missing for an instant while it saves.
- A finished run no longer records that it changed no files when git was too slow to answer on a busy machine: its
  record now waits and fills in its files the next time you open the run.
- A run no longer freezes its other workers, merges and your actions for up to a minute while it checks out a task's
  tree and runs its Setup.
- A message a run's lead sends a working task now reaches its worker, not a `claude -p` the worker started.
- On Diff, n and p open the folder of the file they step to, so its row no longer stays hidden in a collapsed folder.
- On the Cockpit, Enter sends a one-question ask you answered by typing only, as it already did for a picked option.
- arcterm no longer fails to start the first time on a busy machine, and its store's write-ahead log stays
  trimmed after a request times out instead of growing to the size of the largest write.
- The Chat you are reading no longer jumps to the top when an agent you just launched finishes starting up.
- A message you send while a Claude agent works no longer leaves it reading idle for the rest of that turn: Chat keeps
  its Working line and the roster its working state.
- An agent started with Work on stays on the initiative you picked: reading or writing another initiative along the
  way no longer moves its header and initiative band to that one.
- The Jarvis hologram no longer turns into the pixel pet for a few seconds when you close or switch agents after a
  while of using many terminals: closed and hidden terminals give their graphics slot back at once, and the hologram
  is no longer the first one dropped when they run short.
- Typing or pasting `@agent:<id>` (or `@run:`, `@council:`) in the chat box now finds that agent, run or council in
  the `@` list.
- Picking a whole paragraph in Chat no longer highlights the line number of a code block right below it.
- A finished run or council in Chat now stays where it finished instead of following every new reply to the bottom:
  a run's ✓ row sits where its landed (or held) message came, or, for a quick run that never lands, where it finished,
  and a council's Done card where its report reached the agent, just above the agent's summary. Only runs and councils
  still going stay at the end.
- Canvases you move to the trash from the Canvas gallery's Clean up leave the gallery at once, even when the gallery
  fails to reload its list afterwards.
- Choosing an agent whose brainstorm waits on your answer no longer moves the keyboard into its terminal, so `j`/`k`
  keep moving through the tree.
- In a narrow pane, a brainstorm handed to a run shows the run under the summary instead of squeezing it, and each part
  you handed over puts its gist under its title.
- With a brainstorm board open, `[` `]` and the arrow keys step through the boards its rail lists (the asked part's),
  instead of every board of the canvas and its All view.
- A pi that quits back to its shell leaves `wsh agents list`, so a message sent to it is no longer typed into the
  shell.
- A message to an agent that was killed rather than quit (its terminal back at the shell prompt) is refused with a
  reason, instead of being typed into the shell.
- The Diff surface's refresh no longer briefly locks the git index, which could make an agent's commit in the same
  checkout fail with "index.lock exists".
- A conversation whose transcript could not be read for a moment (a lock, an antivirus scan) no longer stays missing
  from Conversation History until arcterm restarts.
- A run that a session started no longer draws its ↰ over the run's count (`0/5`) in a tight sidebar row: the
  stage word gives way and the count stays whole beside the ↰.
- If arcterm cannot write its Claude Code mod at launch, the hooks for pi, opencode, agy and Codex are still installed.
- Bringing your own skills into arcterm treats `review` and `Review` as the same skill, as Windows and macOS do.

## 1.2.0 — 2026-11-16

### Added

- Starting a run now asks when: the run launcher (+ Run, and Approve on a brainstorm) has a When row with Run now,
  After run… and Queue, and Jarvis picks one for you with a one-line reason. If the new run edits the same files as a
  run that is still going it suggests waiting for that run, so the two don't end in a held merge; with room under the
  active-run cap it suggests Run now, and without room, Queue. After run… lists the live runs to tick, and a queued
  brainstorm shows Queued, or Queued after <run>, where Approve was. <!-- big -->
- `wsh runs start --after` and the queue can wait on several runs: an entry starts once every one of them has landed,
  and the Agent tree, Chat and the Brief name them all. A queued entry also checks again when its turn comes and
  waits for a newer run that edits the same files, saying why in its sheet.
- Chat's message box draws a ``` fenced block as a code box while you type it, in the code font, so a pasted command
  reads as code before you send it. Code typed on the fence's own line (```` ```curl https://… ````) now stays in the
  block in your sent message instead of disappearing as its language name.
- An agent's run chip (`2 runs` on its tree row and in its header) has an × on hover that hides the runs it started
  that are over (landed, done, failed or cancelled), so a finished session stops carrying them; a run still going, or
  one whose land is held, stays. Jarvis and the runs list keep them.
- When an agent drew option boards in its Canvas and asks you to pick one, Chat ends with a card: one row per board
  (A, B, C… with the board's title) that sends your pick in one click, a button to open each board, and Compare in
  Canvas. <!-- big -->
- Ask Jarvis now starts at No folder: ask a question and it answers in the popover, or give it a job and Jarvis hands
  it to the right project's agent, opens a new one there, or asks you which project when it is unsure. The agent that
  got the job says which project Jarvis chose, with a Wrong project? button to move the job on.
- A Float tab whose agent replied while you were elsewhere carries a small dot until you look at it.
- Sidecar, a second window for another screen that shows the Cockpit's agents at a glance (those asking, working or
  just finished, under the Cockpit's project and Live only filters; idle ones are only counted): the Sidecar button on
  the Cockpit's header, Open Sidecar on a right-click of the Jarvis button in the app bar, or Ctrl+P → Open Sidecar. It opens
  maximized on your other screen (centred when you have one), F11 or its full-screen button toggles full screen, and
  it closes with arcterm's window, and opens again where you left it (screen, size, full screen) the next time arcterm
  starts, unless you closed it yourself. <!-- try: open-sidecar --> <!-- big -->
- Sidecar warns you when the machine is strained. Its title bar always shows the memory free and the CPU; when the
  memory runs low, or the CPU stays over 90% for 2 minutes, a band over the wall says which and since when, and names
  the three agents that weigh most. Stop ends the process that weighs most (after you confirm, the agent keeps running)
  and Sleep agent frees the whole agent. The band turns red when the machine is about to run out of memory, the × hides
  it until it changes, and it clears 30 seconds after the machine calms down.
- Sidecar's tiles scroll back: scroll up inside a tile to read earlier messages.
- Sidecar's small form: drag the window narrower than about 1100 px and it shows only what waits on you, one card per
  question with its options as 1–9 keys (arrows move between cards, Enter opens the agent). The S button on its title
  bar shrinks it to 340×440 and pins it on top of your other windows; pressed again it goes back to where it was, and
  it reopens small and pinned after a restart. <!-- try: open-sidecar -->
- Jump to any earlier prompt from the bar pinned at the top of Chat: its counter (10/12) or a right-click on the bar
  lists every prompt you sent in the conversation, and picking one scrolls back to it (arrows and Enter work too). <!-- big -->
- DUM-E: turn it on in Settings → Runs & limits, give an initiative chunk the owner `dum-e`, and in the last hour of a
  5-hour window with quota to spare, sonnet works it on its own branch for you to merge. The Brief header and
  `wsh dume status` say what it did and why. <!-- big -->
- In Chat, a `! command` sent to a sleeping agent runs right away in its folder without waking it. The agent reads
  the command and its output with your next message, and a command that failed has Ask agent to fix, which wakes the
  agent to look into it.
- The version at the bottom right names the commit the build was made from (`v1.1.3 · e999f3db4`, `-dirty` when it
  held uncommitted edits), and Settings → About has it as a Commit row, so two builds of one version can be told apart.
- In Chat, Shift+Enter on a suggested reply picked with Tab puts its text in the box so you can edit it before sending.
- In Chat, a message that moved the agent to another initiative chunk shows a "Chunk N · name" divider above it, so
  you can tell where each chunk's work begins.
- The initiative band in Chat shows three steps on how to use it the first time you open it; Got it hides them and
  the ? beside the band's chevron brings them back.
- An initiative chunk not yet done now says when the code has moved since it was written ("Written 23 commits ago:
  check it still holds"), with Mark checked once it is still right. Agents started on a chunk check it against the
  current code before following it, and reread the open chunks after finishing one.
- An open initiative chunk that names a file now says when that file changed or went away since the chunk was written
  ("councilstore.ts changed 4 times since this was written"), on the chunk and as a "changed since" or "file gone"
  chip on its row in the plan. Chunks written before this get the commit of the day they were added, and arcterm
  checks every initiative on its own every 15 minutes; `wsh effort stale` lists the flagged chunks.

### Changed

- A council an agent ran stays a card at the end of Chat once it ends (Done, its directions, its answer and Open report),
  instead of a one-line row back where the agent started it, and the agent's summary of its report sits in a council
  panel you can't miss.
- Every tooltip shows the moment you hover, long ones included (they used to wait over half a second).
- A council's discussion no longer shows the ↩ Back button after Top or Latest; only ↑ Top and ↓ Latest stay.
- An agent waiting in the background on a council or another agent no longer shows that wait as a terminal row in the
  Agent sidebar or above Chat's message box: the council card or the other agent's own row already shows it.
- A run that landed offers ✓ Close run, like the ✓ Close of an agent that committed: on its ✓ row in the Chat that
  started it, and in the Agent sidebar as a ✓ on the agent that started it, which closes that agent and the run's
  sessions together (or the agent alone); a run no agent started keeps the ✓ on its own row. All after a confirm.
- A run's Landing line in the Agent sidebar shows a short tip on hover, and a click opens a tidier card: the step's
  state with a status dot, the run and the branch it lands into, then labelled rows with the commands as code.
- In Chat, the ↩ Reply button on selected text now sits diagonally off the selection's top-right corner, clear of
  its words.
- In the Agent sidebar, a run's second line now starts under its title, lined up with an agent's, instead of under
  its icon.
- In Chat, an agent's calls that read or edit the same file several times in a row now show as one line, "Edit
  rail.tsx ×4 +1 −24", that opens to each call; every edit line also shows the lines it added and removed.
- The Reply button over text you select in Chat now sits above the selection instead of over the words after it.
- The agent's session card in the right rail no longer shows a Tools row counting each kind of tool call.
- The command palette's New run and New agent rows, and its Quick and Orchestrate rows, now say they open the New
  dialog, not the New run or New agent window it replaced.
- Jarvis's peek no longer shows the pin button while Jarvis is the hologram, which never walks off; Sprout and the
  folded peek keep it.
- An initiative's Parent initiative is picked from a searchable list of your initiatives (those in the same project
  first) and shows the parent's name, instead of a box asking for its id.
- Settings → Jarvis & Office → Form now picks Hologram or Character (it said Sprout, which is also one of the
  characters), and shows only the picked form's settings: Hologram size for the hologram, Character and Vietnam's
  colours for a character. The fold button says Fold into Jarvis while Jarvis is the hologram.
- The agent header reads at a glance: after the name and state come three groups, each with its own icon: the
  project and its initiative (`/ + initiative` when there is none), one run link (a lead's run, the runs a session
  started, or a worker's lead; a click opens a menu of this run, where it was started from and the runs it started),
  and the model with its context. Chat shows the runtime, state, model and context too, and its ◇ initiative opens the
  band. In a narrow pane the words shorten and Split, Float and Fullscreen move into the More menu.
- Building the Activity graph's token history in the background, which on a fresh install reads every transcript on
  disk, now uses half your cores, so the machine stays responsive while it runs.
- The Files tab's filter finds a file by its path once you type a `/` (`results/study/audit_prefill.json`), and a
  pasted absolute path finds the file it ends with; without a `/` it still matches file names only.
- Find in a document (Ctrl+F in the File tab) floats on the same frosted glass as find in a terminal.
- The highlighted row in a frosted menu, picker or popover stays visible over a bright terminal: it lifts with a light tint instead of a solid grey, and the dim text in those panels is a shade brighter so it stays readable on it.
- A brainstorm board opened over Chat now steps to the previous or next board with ← and →.
- A brainstorm question about a part with no board of its own keeps the rail's Boards tab, listing every part's boards;
  the rail still opens on Decided so far, where before the Boards tab was gone until a question with boards came.
- Going from Full to Float and back no longer jumps: the window fades out, changes size out of sight and fades back
  in. Reduced motion keeps the instant switch.
- Float's usage on its ledge is compact: the free RAM and each plan's percent alone; the bars and the 5-hour countdown
  are in its tooltip.
- Reply to selected text takes less room: in Chat and a council's Discussion the big Reply button under a selection is
  now a small ↩ at the end of its last line, so it no longer covers the line below. Right-clicking the selection also
  offers Reply (and Copy).
- Jarvis's initiatives stop jumping around while you look at them: the order is set when you open Jarvis, and one
  that changes after that keeps its place and gets a dot instead. Leave Jarvis and come back to re-sort.
- Finished initiatives no longer count in Jarvis's "Pinned N of M": the heading says how many are done, and the
  done ones leave the cards and the list for a "Show N done" button under it. A pinned one stays a card.
- Jarvis set to the hologram now shows as the hologram in Float too, on the float bar where Sprout would stand, and
  when the window folds, in Sprout's place on your screen. Before, both kept Sprout.
- The Cockpit, Jarvis, Diff and Setup move on the same smooth spring as Chat: rows and cards open and fold instead of
  jumping, and a filter switch or a big update still shows at once.
- A suggested reply clicked over text you typed now asks on the chip itself ("Replace & send") instead of in a notice
  in the corner: click it again or press Enter to send, or keep typing or press Esc to keep your text. A council's
  suggested asks work the same way.
- A sleeping agent's message box shows the suggested replies too, and `Tab` walks them there: sending one wakes the
  agent with it, as a typed message does.
- A suggested reply that asks for a build ("build đi") carries a hammer, as commit's and push's chips carry theirs.
- Chat's suggested replies stay on one line in a narrow box, such as a float window: a long one is shortened with …,
  and its whole text shows on hover and in the box once `Tab` picks it.
- In Chat, `Shift`+`Enter` on a suggested reply picked with `Tab` now adds its text after what you typed instead of
  replacing it; `Enter` twice still replaces your text and sends.
- Chat's jump to the latest message is now ⌘↓ (Ctrl+↓ on Windows) instead of ⌘End, which a Mac laptop has no key for.
- In the initiative band, Work on this is now Switch to this chunk, so it no longer reads like Jarvis's Work on (which
  opens a new agent), and it tells the agent at once when the message box is empty. With a draft in the box, the
  switch still goes with your next message, and the line above the box says so.
- In a council, Chốt (set as direction) shows a compass instead of a pin, so it no longer looks like Pin to Report
  beside it on a seat's message. A pinned chat seat's Final proposal in the saved report names the chat with its key
  (`notes · 0976023f`), as the Report does.
- A council's Setup says what each expert looks at, such as Memory watcher (memory).
- Radar is gone: its surface, its scans and their saved findings, its Settings card, and `Ctrl+G` `r`. The nav rail
  now runs Cockpit, Jarvis, Agent, Usage, then Code and Diff, so `Ctrl+6` opens Diff, and a Startup surface set to
  Radar opens Cockpit.

### Fixed

- A run worker's header no longer spills its lead's long name over the project and under the Chat | Terminal switch:
  the link back to the lead is cut to one line, the whole name on hover.
- A council summary's long direction tag (two seats with long names) wraps inside its card instead of running past
  the edge.
- Suggested replies under a council's or a Chat's box sit side by side when they fit, instead of one to a line.
- A menu Claude Code shows in its terminal that Chat knew nothing about (the safeguards' "Session paused" choice of
  model, for one) now shows in Chat as a card with its text and a button per choice, instead of an empty chat that
  only read "asking". "Edit prompt and retry" brings your prompt back into Chat's box to edit, and anything else an
  agent waits on in its terminal (a form, a "Press Enter") shows as the foot of its screen with Answer in Terminal.
- An agent Claude Code's safeguards pause now reads asking, so it shows under Needs you, instead of idle.
- The project list under the Jarvis peek's Ask box opens in the app's dark colors instead of white with grey names.
- Lists and boxes the browser draws itself, such as a field's suggestions and unchecked checkboxes, are dark now
  instead of white.
- Chat's Stop button on a turn Claude has not answered yet puts your message back in Chat's box, as Esc does. It
  used to stay hidden in the terminal's box and get stuck onto your next message.
- A message that reached the conversation no longer comes back as a stuck bubble under it after an interrupt, nor
  stays as one when it reached it joined to another message.
- Chat's pinned bar no longer shows "(picture)" for a message of only pictures or files: it keeps your last message
  that says something.
- Interrupting a Claude agent in Chat no longer empties the conversation and loads it again from the top: on Windows
  the interrupt named the agent's transcript with other slashes, and Chat took it for a new conversation.
- New project no longer lists the folders arcterm makes for its own agents (the council bench's practice projects)
  among the folders Claude Code has worked in.
- A menu with a long row, such as an agent's Started runs list, no longer spreads across the window: the row is cut
  to one line with an ellipsis and the run's status stays in view; hover a run to read its whole goal.
- Chat's permission card now answers an agent's claude.ai Artifact prompts (publish, delete), with a line saying what
  it does to which artifact, instead of raw JSON and only Answer in Terminal.
- Chat no longer suggests a reply that is only an HTML tag, such as `</br>`.
- The agent you leave on screen no longer falls asleep while you work in another window: Sleep idle agents now spares
  it whether or not arcterm has the focus.
- Esc closes the Brief sheet again when you last clicked the cockpit behind it; Esc in a picker's open menu still
  closes only the menu.
- Switching the New dialog to Terminal no longer greys out Open terminal while an image pasted into the Task box is
  still saving: a terminal does not send the task, so it no longer waits on its images.
- The brainstorm card in Chat no longer vanishes and pops back at every step: once you answer, the question stays in
  place with your answer under it until the agent's next question, Confirm or builder check takes its spot, and the card
  eases to its new height instead of collapsing and reopening.
- The harness menu in Ask Jarvis no longer runs off the bottom of a short window: it fits the space beside its button
  and scrolls, so every harness can be picked.
- Ctrl+R and Ctrl+Shift+R no longer try to redraw a sleeping agent's terminal, whose process has ended.
- Settings search finds the Claude account card by "subscription", "login" or "switch account", not only by its name.
- Switching between Full and Float takes about half as long and no longer stutters as it fades: at the default zoom
  the window waited half a second for nothing on every switch, and Jarvis's hologram was rebuilt in the middle of the
  fade. Opening the window back out of Sprout skips that half-second wait too. On Windows the window's empty outline no
  longer jumps two or three times before the new layout fades in: the window stays out of sight while it changes size.
- A row in the Agent sidebar no longer pushes its RAM · tokens · age off its end: a run link such as `plan queued #1`,
  what an agent asks you, a worker's held ask or `in council` shortens instead, its tooltip still saying it in full.
  A run, agent or worker waiting in the job queue shows a short `#1` (or `×2` for a run) instead of `queued #1`, whole
  beside its progress and columns; hover it for the words. When the row is tight, a run line cuts its `Working`, never
  its `2/6`, and a landed run with no RAM, tokens or age keeps no blank columns, so its `Landed` is not cut.
- Agents keep their colors in an arcterm reopened by `! task install` typed in a Claude Code session: that shell
  sets `NO_COLOR` without the markers arcterm looked for, so every agent drew in plain white again.
- A Chat message that ends with a file you mentioned is sent: Claude Code's file suggestions took its Enter, so the
  message sat unsent in Claude Code's box until your next one joined it.
- Text typed right against a file chip in Chat's box gets a space before it, so it no longer joins the file's path and
  sends the agent a file that does not exist.
- Chat's suggested replies no longer repeat one answer in other words ("build đi", "ok build đi"): each offers a
  different choice.
- In a narrow window (Float), the New agent dialog keeps its Agent column to a strip of keys and icons (each name in its
  tooltip), so the project and session names read.
- In Float, Jarvis's hologram sits small in a fixed box at the ledge's right corner, with what waits on you as a badge:
  it no longer walks the floor, grows, drifts or stands over the Jobs chip when a heavy job shows.
- Float's ledge holds its layout while a heavy job runs: the Jobs chip is its icon and count, and the tabs narrow
  instead of being cut off at the edge.
- Float's "+N" wears the dot of what its hidden tabs are doing on its corner: in front of the count, "● +5" read as
  five tabs working when one was.
- Float's title bar gives the agent's name the room: the dot says the state (the word shows only when it asks), and
  the model is in the name's tooltip.
- Jarvis's panel opens beside the hologram in Float again, inside the window, instead of off past its edge and cut off.
- On a Mac, Chat's jump-to-latest button shows its ↓ once: the ⌘↓ beside it said the same arrow again (it stays in the
  tooltip).
- The tabs under a Float window's terminal are readable again: a narrow float shows fewer tabs, each wide enough for
  its name, instead of four cut to "Tr…", "M…". An agent waiting on you is never hidden under "+N", and "+N" shows a
  dot when one it holds is asking you or working.
- A Float window now shows how much RAM is free beside the usage meter, and clicking it opens the panel where you can
  put an agent to sleep or stop it to free memory, as the RAM chip in the app bar does. The Jobs chip shows there too
  while heavy jobs wait their turn.
- A held agent's buttons (Remove, Add to, Start now) go onto a second line in a narrow window, such as a Float window,
  instead of running off its edge.
- Chat's suggested replies show in full when the message box is wide enough: the ones that do not fit go on a second
  line instead of every chip being cut short with "…". A narrow box (a Float window, a cell of a split) keeps them on one line.
- A Chat message holding tabs (a row pasted from a spreadsheet) no longer shows twice while the agent works: its
  Queued bubble now goes once the conversation holds it.
- A question you answer in Chat no longer leaves a "Wants to use AskUserQuestion" card behind it, which held your
  next message back until the agent ran another tool.
- An agent held because the machine is busy no longer also pops a toast over its own held page, where it covered the
  bar's buttons; the page already says it was held and why.
- The New agent dialog keeps its columns readable in a Float window: project and session names no longer shrink to a
  few letters, and the column hints stay on one line.
- An agent waiting on your answer to its question is no longer put to sleep: the question card stayed gone from Chat
  while the terminal still showed the question.
- A question or permission prompt left open over a minute no longer reads the agent as idle: once answered, the agent
  shows as working again instead of idle for the rest of its turn, and one waiting on a permission is no longer slept.
- A message sent in Chat to a sleeping agent now leaves the box at once and shows as your bubble with "Waking…" under
  it while the agent comes back, instead of sitting in the box until the wake finished and then popping in. If the
  wake fails, the text and its files go back in the box.
- A reply in Chat no longer draws twice, then flickers back to one, when you send the next message (or press Send now) as it finishes.
- A `! command` that restarts arcterm (`! task install`) stays in Chat afterwards, where you ran it, with a note that its output was not kept.
- `wsh effort show`, `wsh effort list` and an initiative's row in the Brief's search count its progress the way Chat's
  initiative band does: a skipped chunk leaves the total, so they read 29/33 where they read 29/35.
- Jarvis' peek no longer stutters when it grows or shrinks, as it does when you open or shut its Earlier list: it
  dropped about one frame in three while it resized, and now holds the screen's frame rate.
- Runs you cancelled no longer count toward an agent's runs, neither on the run chip of its row in the Agent sidebar
  nor in the "↳ N runs" link of its header, and the header's menu no longer lists them: an agent with one live run and
  one cancelled one shows that live run, not "2 runs". When every run the agent started was cancelled, both show the
  newest of them, marked cancelled.
- Escape closes the Jobs popover (the app bar's heavy-jobs chip) on every surface. Before, on Jarvis, Diff, Usage or
  Code it went back to the Cockpit with the popover still open, and on the Agent surface it could stop a working
  agent's turn.
- Escape in a document's Outline list closes the list, instead of leaving the agent or stopping its turn. The list
  that opens from the File tab's Outline rail is frosted like the other popovers.
- Escape closes Code's review list or Send review menu even after a click elsewhere on the surface, instead of going
  back to the Cockpit with it still open.
- Commenting on a table in a Markdown file's Preview (the + beside its rows) opens the comment box under the table
  again, and the comment's card shows there; the box stayed hidden, so Ctrl+Enter sent the comments you had instead.
- The agent details panel's tab strip fits its counts on Overview with files open: the tabs sit a little closer, so
  Files changed and Uploads no longer fade out at the edge.
- ↑ in Chat's empty box recalls your last message again while a Queued bubble lingers after Claude already took it,
  instead of doing nothing.
- A long bash command (`!`) that scrolls in Chat's box keeps its suggestion right after the last character.
- Sixel images (from `img2sixel`, `chafa` and the like) now draw in terminals: the app's security policy
  blocked the decoder they need.
- On an agent's initiative band beside a Brainstorm part, the "?" button no longer draws over "On <chunk>": the
  initiative's title gives way first.
- A run whose lead stopped working (its process died) now reads Failed, in red, in the Agent tree, the Brief and the
  run sheet, instead of Working.
- Deleting or editing an initiative chunk whose name is only digits no longer hits another chunk when the plan
  changed elsewhere in the meantime: the edit is refused instead.
- A plan an agent proposed now opens that agent from Needs you and the palette, even when it is a worker in a run,
  instead of the initiative.
- Sprout's "initiatives changed · idle" line now shows the first time you open Sprout after a launch, without
  opening Jarvis first.
- Accept all and continue now tells you when the plan was accepted but the message to start could not reach the
  agent's terminal, instead of failing silently.
- Renaming or deleting a stage in the Brief right after deleting a chunk now acts on the stage you clicked, not the
  one after it.
- The initiative link in an agent's header now says that Ctrl+click (⌘-click) peeks at the initiative in Sprout,
  which is what it does.
- A submenu opened the moment its context menu appears now sits beside its row, instead of a few pixels off until
  you reopen it.
- A reply holding a review verdict no longer shows twice in Chat for a moment while it lands.
- Notifications no longer cover Jarvis's hologram: while the hologram shows in the corner, they stack just above it.
- The Office no longer redraws its building over and over, with scrollbars flashing, when the window's size leaves the
  view a fraction of a pixel short of the Office.
- A file link in Chat that the agent named from a folder it had cd'd into now opens instead of saying "File not found".
- A Chat message no longer reaches Claude twice: the same words sent again within a few seconds of the first are
  dropped, so a second Enter on a box that had not cleared yet sends nothing more.
- Retry the summary on a council's Report is off when no idea was sent, and says why.
- An image over 3.5 MB is refused when you add it to a message, not lost on send.
- A council that was running when arcterm closed now gets its saved report too, like one you stopped.
- A question you ask with Continue at a council's pause that names a file with @ is answered after the experts read it.
- In a council's third round, an expert can open the image or file you attached to an earlier reply it is shown.
- A council's verify folder left behind when arcterm closed in the middle of a check is cleaned up the next time
  arcterm starts.
- A council started in a folder that is not one of your projects shows in the tree, in Home's folder.
- A Token burn card raised inside a run (a worker starting subagents, or `wsh council start`) comes to you in Needs
  you at once, instead of sitting with the run's lead until it was refused 30 minutes later.
- `wsh agents list` also shows the agents working in a folder that is not one of your projects, marked `(no
  project)`, and ends with how many agents other projects have, so an agent can find one you opened in a scratch
  folder.
- In Chat, the "Goes with your next message: switched to chunk…" line above the message box has its own frame, so
  the conversation no longer shows through its text while you scroll.
- arcterm no longer replaces a Claude or pi `settings.json` it could not read at launch (a file an editor or sync tool
  held for a moment used to lose your model, permissions and hooks). It also keeps a hook of yours that shares a group
  with one of its own, and reads a settings file saved with a byte-order mark.
- A `settings.json` that does not parse no longer stops the pi, opencode, agy and Codex setup at launch, and the
  reason a hook install failed is now in `waveapp.log`.
- A link whose address holds a raw quote or space is no longer opened: on Windows a quote could break out of the link
  and run a command.
- The app log keeps recording when another program has it open at the 10 MB mark, instead of going silent.
- The vault no longer sticks on a leftover `index.lock` after a slow git call, and a stalled fetch or push no longer
  holds the vault past its timeout.
- Notes, events and linked runs you removed from an initiative no longer come back when another machine syncs a change
  to the same initiative.
- An initiative or note you save while the vault syncs no longer overwrites what the sync merged in.
- The initiatives list is no longer empty when the vault folder has a `[` in its name.
- Adopting skills no longer deletes your own skill when it is named like one arcterm used to ship (`design-local`,
  `cockpit-runs`, `cockpit-ui`, `effort-tracking`, `ideas`): it stays in the harness.
- A skill folder whose name differs from a vault skill only in case (`Review` and `review`) is left alone on Windows
  and macOS instead of being overwritten, and Setup's skills matrix shows it as yours.
- A steering file whose end marker was lost keeps the text you wrote after it, instead of the next sync cutting it.
- Claude's goalpost check reads Windows backslash paths, in the files an agent edits and in the commands it types, so
  weakening a `tsconfig`, a workflow or a lint rule, or deleting a test file, is flagged on Windows as it is elsewhere.
- A `git commit` or `git tag` whose message only names a refused command (a push, a branch switch, a worktree remove)
  is no longer refused in a run's worktree.
- A message you send to a Claude agent from the cockpit that starts with a path (`/tmp/build.log has the failing
  test`) is sent as a message instead of being lost as an unknown slash command, and a `/word` the session will not
  run is sent as plain text too.
- Usage no longer bills a forked pi session's copied history again, and it counts the tokens pi pays outside the
  conversation (such as its cache refreshes).
- A council or consult on Windows no longer leaves `wave-consult-stderr-*` files piling up in your temp folder.
- An opencode session that could not be read once (a lock, a handle limit) no longer stays missing or partial until
  arcterm restarts.
- `wsh agents send --wait` fails after 30 s when the message started no turn, instead of waiting out the whole
  timeout, and a timeout names the agent's state.
- An agent at a permission prompt reads as asking, not idle, so a message is no longer typed into its dialog.
- An answer to an agent's question that did not reach the agent shows an error and can be sent again, instead of the
  card reading Answered while the agent stayed blocked.
- A prompt sent to an agent whose terminal is gone is refused with an error instead of being lost, and a Claude
  session that quit back to its shell leaves the `wsh agents` list, so a message is no longer typed into the shell.
- A run's lead cards and Events rail load again by themselves after a failed read, and keep an event that arrives while
  the history loads.
- A worker tab that joins a run appears under the run in the Agent tree from its first frame, instead of jumping there
  a moment later.

## 1.1.3 — 2026-11-14

### Added

- Name an agent, a run or a council in a prompt ("đọc agent 5065bd8c rồi …", `council:<id>`) and the agent reads it
  before acting, with the new `wsh read <id>`: the other agent's last turns, the run's status, the council's report and
  whole discussion. In Chat, `@` then `agent`, `run`, `council` or a few words of a name lists them above the files, and
  a pick writes the reference. Nothing is sent to the agent or council you name.
- Chat draws formulas: an agent's `$…$` and `$$…$$` show as typeset math (KaTeX), and agents inside arcterm are told
  to write their formulas that way instead of as code. A price like "$5" stays as written.
- In Chat, select any text in the conversation (a reply, your own message, a tool's output) and click Reply: it goes
  into the message box as a quote, with the caret under it for your question.
- In Chat, a message another agent sent you heads with a link: click "message · from <agent>" to open that agent's
  conversation (Ctrl-click peeks it).
- **Pin tabs in Float**: right-click a tab on the strip under a float's terminal and pick **Pin tab**. Pinned tabs
  come first and never fold into "+N"; **Unpin tab** lets one go.
- A council's questions to ask next sit in the message box as Chat's suggested replies do, and fade in and out:
  `Tab` picks one, `Enter` sends it, `Shift`+`Enter` (or a click) puts it in the box to edit first. A thread's
  suggested replies sit in its reply box the same way.
- In a council's Discussion, select text in a message and click Reply: it goes into the message box as a quote (the
  thread's reply box when you selected it in a thread), as in Chat.
- A council's experts write formulas as LaTeX, and the Discussion draws them as typeset math, as Chat does.
- A council's Discussion takes `Tab` as Chat does: with the focus out of the box (after a scroll or a click on an
  idea), `Tab` puts it back in the message box, or in the open thread's reply box.
- In Chat, `Tab` walks the suggested replies under the box (`Shift`+`Tab` back) and `Enter` sends the one it picked,
  which shows the Enter key; the empty box says so. Reply chips lose the ↵ arrow that read as Enter on every one.
- Chat draws a council the agent started as a card, like its runs and verdicts: while the council runs it sits at the
  end of the conversation with the question, a chip for each expert, the step it is on and a Stop button; it asks
  Continue or Stop when it pauses after round 1, and shows what it waits for when it is queued. Once it ends, the card
  folds into one row where the agent started it (✓ with the count of directions or ideas and Open report, or ■ stopped,
  ! failed, – not run with the reason), and Open council takes you to its room.
- Chat draws a Doc review the agent asks for as a card: the file, what to look at and Review and Approve buttons
  (Request changes stays in the review view, where each comment sits on its passage). Once you answer, it folds into
  one row in place: "approved", or "changes requested" with the number of comments.
- In Chat, an agent linked to an initiative shows it in a band under the header instead of a chip with a popover over
  the conversation: the initiative's title, its progress and the chunk the agent is on, with Mark done beside it. Open
  the band (click it, or press `i`) and it pushes the conversation down, never over it, to the chunks around the
  agent's own, the latest note, Add note and Open in Jarvis. Work on this, on a chunk no one holds, moves the agent
  there, and the agent is told with your next message (a line over the box says so, and ✕ drops it). An agent with no
  initiative shows Link to initiative in the header. <!-- big -->
- In Chat, an agent with a brainstorm attached always shows it in the band under the header, between two questions
  too: how many boards it has, with a dot and "N new" for the ones that arrived since you last opened the Brainstorm
  tab (the tab carries the same dot), and how many decisions are yours. Open that part and it pushes the conversation
  down to the decisions and the boards; a click on a board opens it large over the Chat, without leaving it (Esc
  closes it, Open in Brainstorm goes to the tab). With an initiative beside it, Mark
  done moves into the initiative's opened view (the `m` key still works).

### Changed

- A document's outline (a Markdown file in the File tab, a Markdown or LaTeX preview in Code) is now a row of short
  dashes down the middle of its right edge, the one you are reading lit as you scroll; hover it for the list of
  headings. The text keeps clear of it.
- A long code block in Chat keeps its Wrap and Copy buttons in view as you scroll through it, just under the pinned
  prompt.
- Float's tabs follow the Agent tree: a run is one tab, its lead, instead of a tab for every worker it started, and a
  brainstorm's check sessions stay under the agent that started them.
- The Note tab in Float and its `Cmd`+`Shift`+`N` shortcut are gone. The note's text stays in `notes/scratch.md` in
  your vault.
- `wsh council summarize <id>` has the coordinator write a council's report now, as the app's Summarize does: a
  council paused after round 1, stopped, failed, or done with a discussion that moved on.
- A message you send in Chat rises in at its place again, as in a messenger, instead of flying out of the message box.
- Chat's suggested replies stay while you type instead of all going at the first letter; clicking one over text you
  typed asks first, in a toast whose Send replaces your text with the reply.
- A decision the agent changed, in Chat's Confirm the design and builder check cards, now shows what changed as the
  Brainstorm tab's review does: the removed sentences in red with −, the added ones in green with +, then why, and
  your answer, in place of the old text under "Was:".
- Mark done now moves the agent on to the next chunk, and an agent that holds no chunk is no longer treated as working
  the initiative's active one: it shows "No chunk for this agent" until you pick one.
- Chat's chips float just above the message box instead of sitting in it, so the box keeps its height as they come and
  go and the conversation no longer jumps.
- A resume of a past session picked in New is held too while the machine is busy, and Start now picks the same
  session up. Every held agent now says so in a toast, with Open to go to it.
- A week after a run's task, review or stage session ends, arcterm keeps only the first line of the prompt the engine
  gave it, so the store stops growing with prompts no one reopens; the report and the evidence stay.
- Menus, popovers, toasts and the command palette are frosted like Chat's suggestion panel: a softly blurred, see-through
  panel in place of a solid one.

### Fixed

- Chat's model chip names the agent's effort ("Opus 5.5 High") from its first tool call or finished turn on, not only
  for the few seconds after an `/effort`.
- New agent's Task box opens with the cursor after a restored draft, so you keep typing where you left off.
- A new agent opens on itself again: once it started, the Agent surface could jump to the next live agent below it in
  the tree.
- On the Agent surface the arrow keys no longer jump to another agent while you read Chat: they step agents only with
  keyboard focus in the Agent tree (`j` / `k` still step from anywhere).
- In Chat, words typed in the box while a plan's Handoff card waits answer it, as the card says, instead of waiting
  behind "Answer Claude's question first".
- The blinking caret in Chat's message box shows in front of the grey hint again, not half hidden behind its first
  letter.
- A council you write to again after its report no longer works from an outdated memory: before the seats answer, it
  reads what you settled since in the agent that started it and the diffs of its files, and closes or corrects the
  Agreed and Open lines they outdate (so CLAUDE.md's Council decisions block follows). Its experts now read the files
  that changed since the report instead of trusting the report's view of them, and an agent can update the memory
  itself with `wsh council memory`.
- A council seat whose answer Claude's safeguards stopped part-way, and that Claude then finished on a fallback
  model, no longer fails with "invalid character '\n' in string": the seat's answer is the fallback's reply alone.
- A question card with several questions or a pick-many question can be sent again. Several questions end in a
  Submit tab, as in Claude Code's own picker, that lists your answers and sends them, with ← → to step through; a
  lone pick-many question has a Submit button. The card no longer says "press Enter to submit", which the Chat box
  caught.
- An app server an agent starts (`mvn spring-boot:run`, `./gradlew bootRun`, `uvicorn`, `next dev` and the like) no
  longer holds a heavy-job slot for up to an hour, which kept builds and typechecks waiting behind it.
- arcterm's background service no longer keeps a CPU core busy once you have thousands of past runs: the servers
  list re-read every run on each refresh.
- The Storage scan arcterm runs at start and once a day waits until no build, typecheck or test suite is running
  (up to 30 minutes), so it no longer slows them down or drags on for many minutes beside them.
- On Windows, a build or typecheck an agent runs in the background keeps its heavy-job slot until it ends. It let go
  after two seconds, so more of them ran at once than the queue allows.
- Selecting text in Chat on a Mac highlights only the text you pick, one band per line as on Windows: no fill running
  to the column's edge or across the gaps between paragraphs, no boxes around list numbers and bullets, and no dark
  strips between the lines of a wrapped paragraph.
- A council waiting on you after its first round now shows in the Cockpit's Needs you too, under its project's
  filter, and its Open takes you to its Discussion.
- In the command palette's Needs you, Enter on a learned rule now takes you to the Cockpit, where you accept or
  dismiss it, instead of doing nothing.
- With a council's Ideas rail folded, the button that brings it back carries the Memory dot when a suggestion or a
  held direction waits for you.
- A council's Retry on a failed summary is off, and says why, when no idea was ever sent, instead of failing when
  pressed.
- An image pasted or dropped into a council over 3.5 MB is refused on its chip at once. The chip allowed up to
  10 MB, but anything over 3.5 MB then failed to save.
- A council report's jump link to Also raised now unfolds those ideas as it scrolls to them.
- In a council of three rounds, an idea withdrawn in round 2 now reads "Withdrawn in round 2" in the report and its
  table, not round 3.
- Sending a held draft in a council with a live agent seated no longer holds up other council actions while it looks
  the agent up.

## 1.1.2 — 2026-11-14

### Added

- Chat's suggested replies learn the short messages you send often ("build đi", "pull về và build"): counted over your
  Claude Code sessions of the last 30 days, one is offered word for word when it fits the turn. Setup → Learned lists
  them under Your usual replies, where × takes one out for good.

### Changed

- Graphite is the default theme and Google Sans Flex the default interface font, in place of Claude and Inter; a
  theme or font you already picked in Settings → Appearance stays. <!-- try: go:settings -->
- Jarvis shows as the hologram by default, in the window's bottom-right corner; Settings → Jarvis & Office → Form
  brings Sprout back to the footer. If you already picked a form, it stays.
- A message you send in Chat flies from the box to its place: its text lifts out of where you typed it and becomes the
  bubble, and the conversation slides up to make room instead of jumping.
- While an agent works, Chat's Show the diff appears only once the turn has edited a file, and Open the terminal only
  while a command has run 10 seconds or more: a turn that only reads and searches shows neither.

### Fixed

- With Google Sans Flex as the interface font, `->`, `=>`, `<-`, `<->` and `<=>` draw as arrows again, as they do in
  Inter, and the arrows agents write (→ ⇒ ↑) draw in Google Sans Flex instead of the system font.
- Esc in Chat before the agent answers no longer leaves your message standing in the conversation: it goes back into
  the box, and its bubble goes with it, instead of staying as sent beside its own text.
- Triple-clicking text in Chat on a Mac no longer flashes a wide highlight before it settles, and a paragraph or list
  item that runs over several lines is highlighted as one solid block, without dark strips between its lines.
- Chat's chip line no longer flickers. Show the diff and Open the terminal come once the agent has worked a second and
  leave half a second after it stops, so a turn the usage limit ends at once shows nothing, and the usage limit's line
  gets no suggested replies.

## 1.1.1 — 2026-11-13

### Added

- When memory is tight, a new agent is held instead of started. New agent works as ever, and while memory pressure is
  high (or the CPU is pegged) Launch agent holds the agent: it waits as a dashed row among its project's agents, with
  its task and pasted screenshots kept and no memory used. Click it to see it as a conversation not yet sent: Start
  now starts it as New would have, and one click adds it to the initiative its task best matches, with an Undo.
  <!-- try: new-agent -->
- When an agent's turn ends, the chat box suggests what you would likely send next, in your own words, as chips you
  click to send: "commit đi" when it left changes uncommitted, "push đi" when its commits are not pushed, the answers
  to a question it ended on (the one it recommends first, spelled out, such as "B, ẩn thẻ Pin"), or a next step its
  reply calls for, such as "vẽ tôi xem". The answers come from a small Haiku call a few seconds after the turn ends,
  made only for the agent you have open.
- An agent working on an initiative offers its chunk in the chat box: after a turn that ends on a commit, "xong:
  <chunk>" ticks the chunk done (as Mark done in the header's initiative popover does), then "làm tiếp: <chunk>"
  sends the agent on to the next one.
- Jarvis has a For later list at the bottom of its side column: every session you marked for later, in every
  project, newest mark first. Click one to open its conversation (or its agent, if it is still running), Resume an
  ended one, or press Done to clear the mark; a mark whose session is gone still shows, so you can clear it.
  <!-- try: go:jarvis -->
- Chat shows a Claude agent's plan as a checklist in its reply, as Claude Desktop does: done steps are ticked, the
  step being worked on pulses green, and the rest wait in a dashed ring. The list updates in place as the agent works,
  and the agent card's done/total chip counts it too. <!-- big -->
- Chat draws a reviewer's verdict as a card: each finding with its severity and a file link, a tick on the ones to
  fix, and Fix N selected or Skip the review, which send one line to the agent. The plan handoff is four lettered
  choices, and every run the agent starts is a card at the call that started it, kept up to date until it lands. Each
  folds into a ✓ row once you have answered or the run is over.
- The chat box says when the agent has work running in the background: a line at its top names the newest shell
  command, Monitor or background subagent and how many more; press it to list them all, open a task's output or a
  subagent's conversation, and stop a task.
- Every board in a canvas has a Copy button above its right edge: it puts a screenshot of the board, as it shows on
  screen, on the clipboard, ready to paste into a chat or a doc. In an agent's canvas and in the Canvas gallery.
- Click Jarvis and press the Hide button (the crossed eye) in its peek to hide it for an hour, till 8:00, or for a time
  you type ("2h", "14:30"). It powers down as it goes and powers back on when the time is up, and says nothing while
  it is away; Ctrl+P → Show Jarvis brings it back early.
- The Route DAG's header has an Adjust button: it opens the run's settings (parallelism, worker and reviewer routes,
  approvals) under the header and saves them the way the run sheet does. It goes away once the run has ended.
- A worker run's sheet has Open in the run's DAG, which opens the DAG with that task selected, and
  `wsh ui reveal dag:<id>#<task>` does the same from a terminal; Ctrl+click on such an address peeks the run that owns
  the DAG. The DAG window now takes its run from the DAG itself, so no opener can show it under another run.
- The Events rail shows what you did to a run: your retry, skip, escalate, take-over and final-stage rerun are rows of
  their own, a failure the lead forwarded to you reads as asked, and the final stage's end reads finished or failed.

### Changed

- **Radar is gone**: the surface, its badge, `Ctrl+G r` and its Settings rows are removed; `Ctrl+1`…`Ctrl+6` now cover
  the six surfaces left, and pinned apps sit under Diff.
- An agent in Chat adds chunks and notes to an initiative itself instead of handing you a card to add: what you
  asked for goes straight in, and a chunk you did not ask for waits as proposed on the initiative for you to accept
  or drop (a yes in the conversation accepts it).
- Jarvis's Since you looked is split by kind: the runs that moved, one row per initiative for the whole stretch
  (not one per day), five at a time, and the records folded into one row you open. It also stops listing every
  record first and counting raw events in its "+N more". Ideas and For later moved under the initiatives, side by
  side, so the two columns end near each other instead of the side one running a screen past the main one.
  <!-- try: go:jarvis -->
- While an agent works, Show the diff and Open the terminal are chips with their names under the chat box's text
  again, instead of two bare icons beside Stop.
- The whole app starts one size bigger: the default zoom is now 110%, and `Cmd`+`0` (`Ctrl`+`0` on Windows) returns
  there. A zoom you set yourself is kept.
- Jarvis's hologram takes the avatar's shape from the Kael fork: three rings stacked in depth around a hollow
  core, swaying slowly. Its centre no longer glows into a white blob; while agents work, light runs in along its six
  struts, and when Jarvis speaks it turns to face you and sweeps.
- A message you send in Chat while the agent works shows dimmed under Queued until the agent reads it, then turns
  full strength as the conversation takes it.
- The chat box's model and effort are one chip, as in Claude Desktop ("Opus 5.5 High"): its menu lists the four
  current models (1–4 pick one), then Effort and More models, where Fable 5.1 down to Haiku 4.5 can be picked.
- Copy buttons draw an outline icon, as the Flag and Fork beside them do, instead of a solid one.
- Chat's working line starts with a small Jarvis hologram: two rings turning around a hot core, with sparks
  crackling out while the agent works (still under reduced motion).
- The buttons on Chat's brainstorm cards ease into their hover colour, and a card's folds (Agent's calls, Decided,
  a ✓ row's detail) slide open and closed instead of popping.
- The Jarvis hologram turns amber only while an agent is asking you something; gates, plans to review and runs to
  land wait in Jarvis's badge and queue and leave it on its usual rings.
- The Jarvis hologram stays faint over the corner of your screen even while agents work or ask, and turns solid when
  you hover it or open its peek. Right-clicking Jarvis no longer opens a menu.
- When an agent asks you something, the hologram's rings wind in and fold into the amber sphere with a flare of light,
  instead of a plain crossfade.
- Hovering a queued plan in the Agent sidebar opens a card to its right: the plan's file name above its folder, the
  whole reason when it is blocked, the lead and workers it will run with, and when it was queued.
- Every agent, run and worker row in the Agent sidebar ends with the same three columns, RAM · tokens · age, lined up
  down the list and in a quieter ink; a RAM figure of 1 GB or more turns amber. The unread count moved up beside the
  name, and an agent asking you keeps its columns. The sidebar widens a little only while all three columns are on:
  turn one off in Settings → Appearance → Agent sidebar and it is back to its old width.
- Jarvis has a new icon in the nav rail and in What's new: an arc reactor instead of a brain.
- The model chip under the chat box offers Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5 as a plain list of names,
  as Claude Code's own model menu does, with a check on the model the agent runs.
- An Effort chip sits beside the model chip under the chat box: pick Low, Medium, High, Extra high, Max or Auto,
  each drawn as a five-bar meter, and it sends `/effort` to Claude Code.
- In Chat, Esc stops the agent's turn while it works, as it does in Claude Code, whether or not the focus is in the
  chat box; a queued message comes back into the box. It no longer sends you back to the Cockpit mid-turn.
- Right-clicking a file path in Chat opens a menu of its own: Open beside the agent, Show in Explorer (Reveal in
  Finder on a Mac) and Copy path.
- A finished run files its leftover issues on the initiatives that already gather them (flaky tests, hand checks, a
  topic's bugs and polish) and notes an issue that is already there, instead of opening a new "follow-ups (run X)"
  initiative each time.
- When you ask a Claude agent in Chat to put something in an initiative, it adds it straight away and says where,
  instead of showing an Add to initiative card for you to confirm. A card still asks for what you did not ask for.
- The New dialog's Home row is now No folder: an agent, terminal or tool picked there starts in an empty folder of its
  own (`~/.arc/no-folder`) instead of your home folder, and Claude Code no longer asks to trust the folder on every
  launch. Claude Code runs there as in any project, no longer ask-only, and its past sessions there can be resumed
  from the Session column. The Agent tree's Home folder reads No folder.
- In the New dialog, picking a session keeps the dialog's height, and the columns and the session's read fade into
  each other.
- An ended or plan-review run's DAG says what is true: an ended DAG offers no retry or skip, its failed and skipped
  cards read "run cancelled" or "run ended", waiting cards read "waits on plan review" while the plan is reviewed, and
  the Cancel in the header shows the engine's refusal instead of doing nothing.
- A run's timeline keeps its events in the order they arrived, keeps a row you opened open when an earlier event
  arrives, counts events (not groups) in its header and filter chips, and reads a long run's whole history instead of
  the last 200 events. An ended run's timeline stops at its last event and says "ended <date time>", with no live
  marker; times carry the date once a run spans days. The Lifecycle drawer takes at most 35% of the DAG window and no
  longer draws the strip, so the graph keeps the larger share.
- The timeline names who acted: a retry, skip or escalate reads "you" or "lead", a final-stage rerun has its own row,
  the final stage's end reads Final verification passed, unverified or failed, and each final step reads by its result
  ("Final Check passed", "Final Verify failed").
- In the Agent tree and the rail's lanes, a failed, verify-failed, blocked-merge or review-failed task has a red dot
  and says why. A lane tip that is ready to merge but held behind another task's failed Verify, running Verify or
  merge conflict stays among the run's live rows with "merge ready · waits on t-3's failed Verify", offers no Merge
  button, and reads the same line in Jarvis's Runs rows and the DAG peek; a skipped task reads "skipped" there, and a
  failed Verify's row reads its failing line.
- The task peek shows a review note whole (clamped to three lines, with Show the whole note), "worked 8m" on a
  finished task, a Verify tail without colour escape codes and a failed task's latest failure ("Never dispatched ·
  failed at <kind>" when it never had a worker). A route picker with nothing to inherit reads "Pick a model".
- A lead can skip a task that is under review, pending or ready: `dag skip` stops its reviewer and the run goes on.
  The help of `dag skip` and `dag cancel` says skip drops one task and cancel ends the whole run.
- Plan reviewers are shown the Depends edges the engine parsed (a task with no Depends line is marked as waiting for
  the one before it), and a lead's plan step tells it to grep the callers of anything a task changes. Engine
  reviewers, judges and workers start with less context: no MCP servers, and no skills listing for reviewers and
  judges.

### Fixed

- A heavy command an agent re-runs after auto mode refused it no longer queues twice in Heavy jobs and waits on
  itself: it takes one slot and runs.
- Triple-clicking a line in Chat selects just its text: on a Mac the highlight no longer runs on to the column's right
  edge, and the copy no longer ends in a stray line break.
- While an agent compacts its conversation (`/compact`), Chat says Compacting… instead of Working…, with no timer
  counting up from your last message.
- A file path in an agent's reply in Chat can be selected and copied with the text around it. It used to drop out of
  every selection; a click still opens the file.
- Idle Claude agents go to sleep again when Claude Code keeps a CPU core busy on its own while idle: that made them
  look busy, so they never slept and their RAM grew past 2 GB each. An idle one that has grown past 1.5 GB now sleeps
  after a minute instead of waiting for After idle for.
- With Jarvis set to the hologram, the fold button at the right of the app bar shows the hologram instead of Sprout.
- A permission card in Chat shows the Enter key on the button ↑ ↓ have picked, so you can see what Enter will send.
- Chat no longer stops mid-word ("Writ") while Claude writes a file: the sentence it says before a tool call shows
  whole at once, instead of waiting seconds for the tool call to finish streaming.
- A long Confirm the design card in Chat keeps its button in view: Confirm all guesses and Check with a builder
  sit at the card's foot, just above the chat box, instead of at its top, where many decisions pushed them off
  screen.
- A brainstorming agent waiting on your answer reads "asking question 3" in the Agent tree, not "asking asking…".
- Two Add to initiative cards in one Chat reply no longer touch: they sit apart, as the reply's other blocks do.
- A run's Verify, Check and Final wait for the RAM your agents' runs of the same command measured, when that is more
  than the queue's estimate: a Final that took 4.8 GB no longer starts when only 3 GB is free. A heavy command you
  skip from the Jobs popover no longer counts as a tiny run that lowers its next estimate.
- Jarvis's hologram comes back by itself a few seconds after the graphics card drops it (a GPU reset, or many open
  terminals); before, it turned into Sprout until you picked the form again. It stays Sprout only if it keeps failing.
- A Chat message no longer sits unsent in Claude Code's box with a line break after it: arcterm now presses Enter only
  once Claude Code's box shows the whole message. Taking queued messages back
  with ↑ or Esc in Chat reads Claude Code's box again too.
- An agent whose end-of-turn report was lost (Claude Code gave up on it on a slow machine) no longer reads "Working…"
  for good: within about 30 seconds arcterm sees in the conversation that the turn ended and shows the agent idle.
- On a Mac, shortcut hints no longer name keys a Mac does not have: the Open in Brainstorm button, the wrap and
  Send-review buttons in Code, the commit buttons, the + menu, the tool picker, the Jarvis tour and a few tooltips now
  show ⌥, ⌘ and ⇧ (⌥C, ⌘⏎) where they said Alt+C or Ctrl+Enter.
- A run task whose Setup waits for memory in the heavy-job queue no longer holds up the run's other tasks: after two
  minutes it steps out of the queue, stays pending and tries again, so merges and other tasks carry on meanwhile.
- The Agent details rail keeps one width whether it scrolls or not, so the Spend table's columns no longer shift
  and its labels no longer wrap when a scrollbar appears; a Context group (Skills, Memory files…) now folds open and
  shut smoothly.
- A run whose Verify, Setup or Final waits in the heavy-job queue now says so in the Agent sidebar: the run's line
  shows "queued #N" (or "N queued") even when folded, and the task's row carries its own "queued #N" tag and reads
  "verify queued" instead of a Verify clock that ran before the command had started.
- An agent that failed to start says so at the end of its name in the Agent sidebar, as a lead does, so its second
  line no longer runs past the row when it also shows the runs it started.
- Changing an initiative (from the app or `wsh effort`) no longer stalls or fails with a timeout while the vault
  syncs over the network; it waits only for the vault's quick local commit.
- A Chat message that never reaches Claude Code no longer sits under "Queued" for good: arcterm tells you it was not
  sent and puts it back in the chat box with its files, so you can send it again.
- Topics (an initiative others are filed under, such as "Chat" or "Misc") no longer fill Jarvis's Ideas column: they
  sit in All initiatives with their sub-initiatives under them, with no 0/0 bar, and stay out of Review.
- In Chat, the ring beside a running step ("Ran", "Read"…) turns in place instead of wobbling off its centre.
- A paused run's progress strip no longer blinks: the task and stage it stopped on hold still in grey until you
  resume it.
- The RAM popover now groups each run's agents under one head row: the run's title and its total CPU, RAM and spend,
  then its lead, workers and reviewers, each named by role ("Lead", "Task t-3", "review t-4"). Leads and reviewers no
  longer sit loose among your own agents, which come first; the chevron folds a run to its head row.
- A plan with a code fence on a list item (`- ```bash`) or saved with a byte-order mark now parses as written, and a
  plan heading in the wrong shape ("### Task 3 - c", "# Task 2: b") is refused with the shape to write instead of
  folding into the task above it. A worker report whose fence is left open over a heading says so.
- A worker's outcome summary is cut at a whole character, so the channel's message and the task-failed wake no longer
  end in half an em dash.
- A squash that git refuses to commit (a hook, signing, a lock) is put back instead of staying staged and holding
  every later merge, and a land that cannot tell whether the checkout is mid-merge holds with the reason instead of
  merging over it. A branch probe git cannot answer no longer marks a lane merged and deletes its unmerged branch,
  and a recovery patch is never overwritten: a second dump for the same lane is saved as `<name>-2.patch`.
- A stale cleanup pass no longer erases the cleanup a merge or a cancel set, which left a merged lane's tree and
  branch behind. A task the engine retries by itself no longer leaves its failed worker's run executing.
- `wsh jarvis dag merge --continue` that its caller gave up on (a client timeout) still finishes once the dag lock
  frees and wakes the lead if it fails, and `wsh` says whether the request took effect; `wsh jarvis dag status` says
  why a held tip waits ("merge held: waits on t-3's failed Verify").
- A branch run's evidence lists the run's own files, not the checkout's uncommitted edits, and a landed run whose
  evidence had to wait is sealed from its merge instead of staying unsealed.
- A lead's resubmitted plan that the engine refuses, or a revision after the last plan-review round, no longer leaves
  its edit committed on the run's branch, and a first submit the run refuses no longer runs Setup first.
- A plan reviewer keeps a row in the Agent tree once its round is over, and its transcript opens read-only.
- Taking a worker's question over answers the lead's relay of it, so the lead is no longer left waiting. A final-stage
  Rerun answers the question the lead is holding with the rerun line, instead of a wake that reached it after it had
  acted on your answer, and a stopped final stage's result no longer ends its rerun.
- A lead's `wsh jarvis complete` reports the land even when the complete fails afterwards. A run's timeline lists
  "Child run created" beside "Child done", and its row opens the child run.
- A run's worker, reviewer and judge tabs sit under the run's project in the Agent tree. A failed resume of a closed
  worker in a new tab no longer leaves an armed tab behind and puts the closed tab back, so the next resume spawns a
  new one; a run worker whose spawn fails part-way no longer leaves an empty tab behind.
- Saving the global run defaults refuses a parallelism above 8 or a worker route that cannot resolve when you save,
  instead of failing the next run's launch.
- Deleting number-labelled chunks one after another inside the undo window no longer removes a different chunk, and
  the New initiative form's stage and done ticks land on the right chunk when the chunks are labelled by number.
- A conversation followed live no longer repeats a line, or garbles one, when the agent writes in a burst.
- A route picker above the DAG window keeps its Tab, Escape and arrow keys, and a confirm or the Final shots viewer
  above the window owns Escape and Tab. The graph refits when the window is resized, the stage line wraps, a timeline
  hover no longer stays drawn after the DAG closes, and Jarvis's sprite hides while the window is open.
- A DAG whose status refresh failed reads stale and asks again after 5 s, 30 s and 2 min, instead of keeping the old
  health strip until another event arrives.
- The final stage's node on a cancelled run reads "did not run · run cancelled". Each Earlier rounds line opens that
  round's failure detail and links to its screenshots, and a round with none says where it ended ("Round 2 ended at
  Verify, before the Final command ran."). A step under a second reads <1s, the pane's Verifier step opens the
  verifier's transcript, and a failed stage's pane says what the run's lead does about it.
- A task's recovery line counts only the engine's own retries, not yours or the lead's.

## 1.1.0 — 2026-11-13

### Added

- Fork a session from Chat: Fork in the agent header's ⋯ menu starts a new session with the whole conversation, and
  Fork from here, on any message or reply (beside Copy, or right-click), starts one with the conversation up to that
  point. From one of your messages, its text waits in the new session's box to edit and send. The session you forked
  stays as it was. Claude agents only. <!-- big -->
- Chat now carries a brainstorm past its questions: the design's review (Confirm the design), the builder check and the
  run each show as a card in the conversation, and fold into a ✓ row once their step is done. The decisions made so far
  fold into the question card's footer, and the `brainstorm: …` lines Arc sends for your clicks no longer show as
  messages. <!-- big -->
- Chat can add to an initiative without leaving the conversation: a new chunk, a note on a chunk, or a new initiative.
  The agent proposes it as a card you add, edit or dismiss, and any message or reply has an Add to initiative… entry
  (beside Copy, or right-click) that opens the same card with its text. A handled card folds into one row, and the
  agent hears the outcome with your next message. Claude agents only. <!-- big -->
- The Agent rail's breakdown shows what fills the context: the conversation apart from what loads every turn (tools,
  memory files, skills, MCP), each memory file and skill a click from opening, and how long the cache stays warm.
  <!-- big -->
- Jarvis as a hologram: Settings → Jarvis & Office → Form → Hologram puts Jarvis in the window's bottom-right corner
  instead of Sprout on the footer. Blue rings while all is calm (the core beats while agents work), an amber neural
  sphere while something waits on you; click it for the same peek. Hologram size picks S, M or L. Float and the fold
  keep Sprout. <!-- big -->
- Chat shows Claude's reply as it is written, word by word as in the terminal, instead of each paragraph appearing
  only once it is done. Claude agents started after the update.
- Chat's permission card answers from the keyboard: with the chat box empty, ↑ and ↓ move between Allow, "Yes, and
  don't ask again" and Deny, and Enter picks the highlighted one, as in the terminal's own prompt.
- A file chip under Chat's "Worked" row has an arrow that opens the file in the agent's File tab (an HTML page or
  markdown opens as its preview), as clicking its path in the terminal does; the chip itself still opens its diff.

### Changed

- A long live transcript keeps only its last screens drawn while you follow it, instead of drawing every message the
  session has added since you opened it.
- A working run's row in the Agent sidebar says how many of its tasks are stuck (`Working · 1/6 · 3 stuck`), and hover
  names each one (`t-2 verify failed · t-3 stalled`), instead of reading as if all were moving.
- Settings → Jarvis & Office groups Jarvis's settings into three short cards: Jarvis (character, Vietnam's colours),
  Form (Sprout or hologram, and the hologram's size) and Behaviour (roams, quotes).
- With Jarvis set to the hologram, arcterm now starts up with Jarvis in the middle of the screen, its rings lighting up
  one by one and then turning until your agents load, instead of Sprout running; the corner hologram appears once
  loading is done.
- A run's follow-ups initiative is filed under the topic it belongs to (Chat, Council…) instead of at the top of the
  initiatives list, and `wsh effort list --topics` lists those topics.
- A run's row in the Agent sidebar shows the RAM the whole run holds (its lead and every worker together) instead of
  the lead's alone; hover it for the lead's own figure.
- Hovering a queued plan in the Agent sidebar opens a card to its right: the plan's file name above its folder, the
  whole reason when it is blocked, the lead and workers it will run with, and when it was queued.
- In a Chat box's bash mode (`!`), Tab now takes the grey command suggested from your history, as → does; with no
  suggestion showing, Tab still completes the word under the caret.
- A session you start with a task is named after that task while Claude Code starts, instead of the project name,
  until Claude Code's own title for it arrives.
- A `/btw` side question in Chat is now one card across Claude's column: your question as its header (no longer the raw
  command in monospace), the side answer under it with its own Copy button, and a footer saying Claude doesn't read
  it. While it asks, the same card shows placeholder lines, so nothing jumps when the answer lands.
- Inline code in Chat and other markdown is now lavender, as in Claude Code's terminal, instead of gold, so it no
  longer blends into a highlighted sentence.
- Chat's jump-to-latest button now shows its shortcut (Ctrl+End) beside the ↓, not only in its tooltip.
- Chat's "Working…" line now takes Jarvis's colours: its dot is a small blue core and the text shimmers, a bright band
  sweeping across it as Claude Code's spinner does, instead of a plain dot in the accent colour.
- A message you send in Chat now rises into the conversation from the box, instead of appearing there at once.
- A message you send in Chat shows as your normal bubble at once, no longer dimmed, and Claude taking it no longer
  makes it blink or shift the conversation: there is no "Sending…" line, and a message sent while the agent works has
  one Queued line under it (with Send now) that folds away once Claude takes it.
- The prompt pinned to the top of Chat and of the transcript now fades in and out instead of popping, and the next
  prompt pushes it up as you scroll to it.
- Back as before 1.0.7: Usage's By provider Daily chart starts at your first day of use again rather than padding
  empty days back to the window's start (By work still spans the window); Blame (`b` or its button) in Preview or Diff
  no longer switches the file to Source; a path just before an ellipsis ("Editing src/foo.ts…") is a link again; and
  an `@` typed into Ctrl+P on Code searches paths again — Alt+O still opens the open file's symbols.
- The heavy-job queue learns what a job really takes. Once a Claude agent has run `task check:ts` or another heavy
  command, the queue plans its next run on the largest of its last 5 peaks plus 20%, in that project, instead of a fixed
  estimate, so a small repo no longer claims 3 GB. A build the queue did not know (`make build`, `gradle build`) that
  peaks at 1 GB or more starts queueing from its next run. The Jobs popover says whether a row's RAM is measured or an
  estimate (est.), and its tooltip names the runs behind it.

### Fixed

- A run no longer quietly drops part of its plan: a line of prose that starts with inline code (```` ``` ````) was read
  as an unclosed code block, and every task after it vanished from the run. Such a line now reads as prose, and a code
  block left open over later tasks is refused at submit with the line it opened on.
- A lead that queued the next part of its plan no longer reads as if its own run were waiting in line: the chip on its
  row says `plan queued #1` (or `plan blocked`) instead of `queued #1`.
- A lead's run line in the Agent sidebar no longer cuts its progress down to "Worki…": on a narrow sidebar the run's
  RAM figure leaves the line (it shows again once the sidebar is wide enough for it), and "failed to start" for a lead
  whose terminal could not start now sits at the end of its name line.
- Chat's brainstorm card comes back when you ask the agent a question back instead of answering it, and the agent asks
  that question again.
- A typed answer's row in Chat says "You replied" instead of "You picked".
- In a Chat box's bash mode (`!`), Tab escapes names with spaces or symbols, so `my file.txt` stays one word.
- In bash mode, the Tab list closes when you click away from the box.
- In bash mode, the grey suggestion stays on a long command's last line instead of drifting off its text.
- In bash mode, an `@path` in the middle of a command stays plain text instead of turning into a file pill.
- An inline visual in Chat takes on a new theme at once, instead of keeping the colours it loaded with.
- Interrupt, Compact, Clear and Nudge are no longer offered on a sleeping agent, where they did nothing.
- The pinned prompt in the Transcript tab no longer lets a line of text show above it.
- Jumping to an item in the Transcript tab, such as a compaction marker, lands it below the pinned prompt instead of
  under it.
- Conversation History of a long live session no longer shifts its drawn messages or open folds while the session grows.
- An agent whose launch failed no longer counts as an unread turn on the Agent badge.
- A duplicated session's header names its harness while it starts, instead of Unknown.
- Opening Code from the palette leaves the keyboard on its file tree, so j/k and the arrows work with no click first.
- A busy Monitor no longer drops out of the Agent tree while it is still running.
- The Memory tab's error alert goes away once you move to another change or project.
- When past conversations fail to load, the Agent tree's Conversations section now says it could not read them and
  offers Retry, instead of "No past conversations", and it tries again on its own.
- The Code peek card says "changes unknown" when git's changes cannot be read, rather than "no changes".
- The Diff's Commit tab rows show the pending-comment badge, as the Log tab's rows do.
- Review of a landed run reads only the run's own changes, up to its tip, as its file list does, rather than the
  checkout's later commits and uncommitted edits.
- A skill or memory file saved with Windows line endings or a byte order mark keeps its description in Setup, and a
  harness override merges into its front matter instead of stacking a second block.
- A run whose lead dies while the run waits on it (after a failed plan review, or a failed final stage) now shows
  Relaunch lead, and an autonomous run brings its lead back by itself, instead of sitting with no lead and nothing to
  press. `wsh runs relaunch-lead <run>` does the same from a terminal.
- Resuming a paused run no longer reopens a lead that was stopped before it wrote anything into an endless "No
  conversation found": it starts that lead fresh. A pause no longer counts against a plan, task or final reviewer
  either, so a resume does not throw away reviewers that were still working.
- `wsh runs cancel` no longer asks for `--yes` because of a lead or worker whose process is already gone.
- A run whose lead hangs in one command for 30 minutes (nothing running under it, every later report waiting behind it)
  now has the lead stopped and replaced, or its questions handed to you, instead of the run waiting forever.
- A worker's question no longer goes missing when arcterm is slow: when the hook that reports it times out, the engine
  finds the open question in the worker's transcript and hands it to the lead as usual, instead of marking the task
  stalled.
- A plan's Verify that calls `npx` (or another Node shim) no longer fails with exit 127 on Windows when Git's `usr\bin`
  comes first on PATH.
- A run's worker sleeps once its task has passed review, freeing its RAM; Wake reopens it.
- Pausing a run no longer makes the engine start a replacement lead: after a resume the lead keeps its run context, so
  its `wsh jarvis` commands keep working.
- A run's task no longer reads as stalled while its worker waits on a command of its own that runs in the background (a
  long typecheck, say).
- Right-clicking the Agent sidebar on a Mac no longer shows a stray "Open Frame in New Window" menu after you had
  clicked into an app's page and left it.
- The Canvas tab in an agent's header now shows its dot when the agent draws a canvas you have not opened yet, not only
  when it changes one you already looked at.
- Highlights in Chat no longer vanish from one agent's replies while other Claude agents are running: each agent kept
  overwriting the others' saved highlights, so switching away and back showed the reply plain.
- On a Mac, text replacements (System Settings → Keyboard → Text Replacements, such as `sv` → sinh viên) work in
  Chat's message box again, still without red underlines under Vietnamese words.
- A message you took back in Chat (Esc before Claude answered) and sent again no longer shows twice: Chat now shows
  only the message you sent, as the terminal does, and a conversation rewound to an earlier point drops what came after.
- Allowing a subagent from Chat's card no longer leaves a second "Wants to start a subagent" card behind, whose Allow
  typed a stray `1` into Claude's box, ahead of the next message you sent ("1có…").
- A subagent's report reaching Chat no longer shows as a message from you ("Agent message", pinned at the top as your
  prompt): it shows as the subagent's report row, which opens to the full report.
- The prompt pinned to the top of Chat stands out from the reply scrolling under it, in a small or floating window too.
- Opening a compaction's summary at the bottom of Chat scrolls it into view: the Compacted line rises to the top as the
  summary opens, instead of the summary opening out of sight below.
- Chat no longer drops what Claude says between tool calls when Claude Code keeps only a summary of it (the lines the
  terminal marks "· summary"): the summary shows as Claude's reply.
- A brainstorm's judge or builder check that wrote its answer but could not hand it in before its 20 minutes ran out
  (on a busy machine) no longer ends as "The judge was lost": the answer it wrote is used.
- Putting an agent to sleep now says so while it happens: its Chat box reads "Going to sleep…" (or "Compacting, then
  sleeping…" when it compacts first) and stays shut, and Sleep, Stop and the header's More menu wait until it sleeps.
  Asleep, the box itself says "Asleep since 16:52 · freed 503 MB" in place of the card above the conversation, and
  Send reads Wake while the box is empty.
- When a Claude agent asks you a question in Chat, only its question card shows: the extra "Wants to use AskUserQuestion" card with the raw question and Answer in Terminal is gone.
- A sleeping Claude agent left on its Brainstorm, Canvas or Review can go back to its conversation: Chat stays clickable
  (and Alt+C reaches it) while the agent sleeps; only Terminal waits for it to wake.
- An agent's row in the Agent tree no longer shows a stray "14/14"-style chip picked from any n/m in its last message;
  an agent asking you still stands out by its pulsing row.
- A message sent from Chat no longer sits unsent in Claude Code's box with a line break after it, to go out joined to
  your next message: Chat now presses Enter only once the box shows the whole message.
- An agent that runs `claude -p` from its own shell no longer gets stuck: Chat used to show the nested session, your
  message stayed at Sending…, and the agent read idle under the wrong name while it kept working.
- Collapsing a compaction summary in Chat now animates closed, as its other folds do, instead of snapping shut.
- When the machine is short of RAM and slow, an agent's heavy command no longer skips the job queue just because
  reaching arcterm took a few seconds: it gets 15 s to connect, then 5 s for an answer. A command that still ran
  without waiting its turn is counted at the bottom of the Jobs popover, with the latest one, even when arcterm could
  not be reached at all; for 30 minutes after one, the Jobs chip stays in the app bar ("2 ran unqueued") to say so.
- Pressing Esc while an agent's heavy command waits its turn in the job queue now drops it for good: it no longer
  runs anyway once the wait ends.
- On a Mac, Option+←/→ in Code's editor and inputs moves the caret a word again, instead of jumping back and forward
  through opened files.
- Code's Send review no longer offers an agent that is waiting on a question: the review's Enter would have answered
  it.
- Diff comments work on a worktree picked in the Diff sidebar, and are sent to a new agent in that worktree.
- Diff comments stay on screen when a commit moves HEAD under the working tree, instead of vanishing while still
  counted.
- Diff shows line counts as unavailable, not +0 −0, when git can't count them for an agent's or a run's changes.
- An empty shared Instructions doc no longer empties the arcterm section of every harness's instructions file.
- A comment you started in Code no longer follows you into another project.
- Usage keeps a session's initiative when its tab closes along with its last pane.

## 1.0.7 — 2026-11-12

### Added

- A compaction summary opened in Chat has a Collapse button at its top and at its end, so a long one closes without
  scrolling back up to the Compacted line; the one at the end brings that line back on screen.
- Ctrl+End (⌘End on a Mac) in Chat jumps back to the latest message, as the round ↓ above the box does; its tooltip
  names the key.
- Take a message back in Chat: Esc while Claude works brings the messages that show Queued back into the box without
  stopping the turn, or, with none queued, the message Claude has not answered yet (that turn stops). ↑ in an empty
  box takes back queued messages too, as in Claude Code's own box. Edit them and send again.
- Each agent in the Agent sidebar shows the RAM it and the commands it runs hold now, beside its tokens. Settings →
  Appearance → Agent sidebar → RAM turns it off.
- In Chat, a `!` command you send shows at once with Running… until it finishes, instead of nothing until its output
  lands.
- Chat keys: Tab puts you back in the chat box after you scrolled or clicked in the conversation, and Ctrl+Enter
  (⌘+Enter on a Mac) in the empty box is Send now for a queued message, shown beside the button.
- An agent can reopen a past conversation for you: `wsh ui reveal session:<id>` opens it in a tab, as Resume in
  Conversation History does, and `wsh agents send` then wakes it with a message.
- Chat answers `/usage`, `/cost`, `/context`, `/tasks`, `/stats`, `/skills`, `/help` and `/status` itself: a card under
  the conversation with your plan windows and the session's cost, how full the context is (with Compact now), the
  background tasks and subagents (Stop, see the output, open a subagent), your token totals, the commands to pick from,
  and the agent's model, account and session. They work on a sleeping agent too, and each card offers the real panel
  in the Terminal. `/diff` opens the Diff surface on the agent. <!-- big -->
- Skim in Chat folds a long reply as it does in the terminal: its verdict and the sentences Claude marked (or its top
  reasons), then Show more with the reply's length to read it all. The Skim button turns it off with the highlights.
- `wsh council bench` also measures Arc's brainstorm skill, and its results table is split into Review and Brainstorm.
- A goal meter for Claude Code's `/goal`: above Chat's box and above the prompt in the terminal, the goal, a mark for
  each check Claude's evaluator made, how long it has run, and Goal met or stopped with its counts; the evaluator's
  reason is a click away, ✕ clears the goal, and a goal Claude proposes shows while it waits on your answer. <!-- big -->
- Fork a Claude conversation: a new session that starts from where it is, in a tab of its own, while the original
  stays as it was. It is in a conversation's right-click menu and beside Resume when you read one.
- A message queued in Chat while Claude works has a Send now beside Queued: Claude moves what it is running to the
  background and reads your queued messages at once, as Claude Code's own send-now key does.
- `/btw <question>` from Chat gets its answer in Chat: a card under your question, the answer from the conversation so
  far, marked as a side answer that Claude's conversation never sees; the agent's work goes on meanwhile.
- Chat's bash mode (a message that starts with !) shows the command in a shell well, suggests the last matching !
  command you ran (→ takes it), and completes commands, $variables and files with Tab.
- **Review comments in Code, sent to an agent** (from the kaeltran16 fork): `Alt`+`M` on the selected lines (or the
  caret's line), or Add review comment in the editor's right-click menu, leaves a note on them, drawn as a bar in the
  gutter that follows its line when the file shifts. The toolbar counts the project's comments, lists them (a click
  jumps to one) and has Send review (`Alt`+`Shift`+`M`): the whole review goes to the agent you pick as one message, or
  is copied when none runs in the project. Comments stay per project across restarts, and a send that fails keeps
  them. <!-- try: go:code --> <!-- big -->
- **Symbols, go to definition and find references in Code** (from the kaeltran16 fork): the sidebar's fourth tab lists
  the open file's outline, and `@` first in the finder (`Mod`+`P`) lists the same symbols; `Alt`+`O` opens it. `F12` on
  a word jumps to where it is declared (several candidates are listed in Search), `Shift`+`F12` lists the places that
  use it; the editor's right-click menu has both. <!-- try: go:code -->
- **Peek at a file from an agent's terminal** (from the kaeltran16 fork): `Ctrl`+`Shift`+click (`Cmd`+`Shift`+click on
  a Mac) on a file path in an agent's terminal unfolds a read-only card under the line: Preview for markdown, Source,
  Diff against HEAD for a changed file, and Open in Code. `Enter` opens the file in Code and `Esc` closes the card; a
  plain `Ctrl`+click on the path opens it as before. <!-- try: go:agent --> <!-- big -->
- **Comments on a diff's lines** (from the kaeltran16 fork): hover a line in Diff and click the + in its gutter, or
  select lines and press `m`, to write a note that stays under those lines as a pending card. The bar under the diff
  counts the batch, names who gets it (the agent that made the changes, a run by its landing rule, or a new agent in
  the project's folder) and `Shift`+`Enter` sends it as one message; the changed-file list badges each file's count.
  <!-- try: go:files --> <!-- big -->
- **Usage → By work** (from the kaeltran16 fork): a lens beside By provider that shows what the usage paid for: All
  usage, each project and each initiative as cards, and under them the runs and sessions behind it, eight rows first and
  25 more per Show more. A session carries its role, task, chunk and initiative, and a row with no price shows an
  estimate and how much of the usage it covers. `j` / `k` walk the cards and rows, and `Esc` steps back from an item to
  its scope. <!-- try: go:usage -->
- **Usage → Workflow** (from the kaeltran16 fork): a second lens that follows the newest workflow scan: its four stages
  as they finish, the findings it made, and Open agent, Open run, Open in Diff and Copy. Scan workflow starts one for
  the project you pick without leaving Usage. <!-- try: go:usage -->
- **Setup → Instructions has Sync now** (from the kaeltran16 fork): when a harness file is out of date or not written, a
  button beside the header's status writes the shared doc into it. It checks first and shows the plan's counts
  ("Writing the doc into 2 harness files · 3 skill copies updated · 1 left alone"), then syncs and reads the files
  again. A harness row is a button that previews its file, a blank shared doc reads "The shared doc is empty", a
  harness's note shows in its own tone, and `Ctrl`+`S` in the shared editor saves. <!-- try: go:setup -->
- **Setup → Skills handles links and stray copies** (from the kaeltran16 fork): a skills-folder entry that is a link
  (a broken one too) is listed under "Linked from another folder" and never written through. A copy of a vault skill in
  a harness's folder stays where it is unless you pick Replace it with the vault copy, and any unmanaged skill can be
  left alone; Manage says what it did. <!-- try: go:setup -->

### Changed

- Chat's box takes pictures and files while its agent is asleep: paste, drop or Ctrl+U attach them, and they go with
  the message that wakes it.
- In Chat's bash mode the `!` sits beside the command as a marker with a gap after it, as in Claude Code's own box,
  instead of running into the first word; Backspace at the start of the command leaves bash mode.
- The Graphite theme is closer to Antigravity: brighter, near-white text, a touch lighter background, and code blocks
  in Chat sit as a lighter card instead of a darker well.
- Google Sans Flex, Antigravity's interface font, is a choice in Settings → Appearance → Fonts, with Vietnamese.
  <!-- try: go:settings -->
- In Chat, the / menu lists the commands Chat answers with its own card (/usage, /context, /tasks, /status…) first,
  under In Chat, and a click or Enter on one runs it at once instead of only filling the box.
- Auto in the heavy-job queue watches the CPU as well as the RAM: one heavy job per 6 CPU threads runs at once (2 on a
  12-thread PC, 1 on an 8-core Mac), so several agents' typechecks and builds no longer run side by side and lag the
  machine while the RAM still fits. A council's experts don't count, and the next job waits with "CPU busy".
- Chat is calmer: your pinned message at the top is a plain card like your message bubble instead of an orange one,
  Show the diff and Open the terminal are two small icons beside Stop instead of a row of chips, and a folded "Worked
  for …" line no longer shows a red failed count (a failed step stays red when you open it). Click a pasted image in
  the box to see it full size.
- Chat has a new look and moves more smoothly: the message box floats over the conversation as a rounded pill that
  changes shape while the agent works or files are dragged onto it, a stretch of tools shows one compact line per step
  and folds into "Worked for …" when the agent moves on, and a brainstorm question draws in the conversation as a card
  you can answer from (a click, or the box), which folds into one ✓ row once answered. New rows and opened details
  ease in instead of jumping.
- On Windows, shortcuts are written out in words everywhere: Ctrl+Enter, Shift+Enter, Esc, Ctrl+Shift+P, instead of
  ⏎, ↵, ⌫ or lower-case ctrl+p. A Mac keeps its ⌘⇧ glyphs.
- A folded long reply keeps its point: every heading keeps a line, a bold label keeps the sentence after it, the
  options a "choose one:" sentence points at stay, and so do the warnings and what waits on you that the old fold cut
  away. A fold that would be most of the reply shows the reply in full instead.
- Chat no longer folds a long reply: the skim button only highlights the sentences that matter, and every reply draws
  in full. Turn folding back on in Settings → Appearance → Chat.
- The Claude sessions arcterm's runs, verify checks and background passes leave behind move to
  `~/.arc/archive/claude-sessions` once their worktree is gone, so Claude Desktop no longer lists hundreds of worker
  sessions as projects; arcterm's history, run usage and token stats still read them there.
- A bare `/theme`, `/privacy-settings` or another command whose panel only Claude Code's own screen draws now flips
  Chat to the Terminal, as `/model` does, instead of leaving a card waiting until you went there yourself.
- A Claude agent that stays awake and idle is compacted by Claude Code's own idle compaction, which arcterm now
  starts at your Compact threshold (100k unless you changed it) instead of Claude's 200k; arcterm compacts only the
  agents it puts to sleep, so the two never compact the same agent. It applies to agents started after the update.
- An agent's status keeps up when its hooks fall silent (a killed `wsh`, a hook another plugin skips): arcterm's
  terminals now answer the program-status protocol (OSC 7501) that Claude Code reports through, and when no hook
  has said anything for 10 seconds around a change, the agent's dot takes what Claude Code reported.
- The / menu in Chat lists every command Claude Code offers in that session (built-ins, its own skills, plugins, MCP),
  grouped and scrolling, and the + button opens a menu: add files or a folder, slash commands, MCP servers, plugins.
- In Chat, the files you send show as cards under your message (type, name, folder and size; click to open), the files
  you @mention as pills, and pasted or tagged content (a paste, a system reminder, command output) as a folded card,
  instead of raw paths and tags.
- Chat's message box shows a file you @mention as a pill, and @ walks folders: type @../ or @D:/ to browse, Tab to step
  into a folder.
- Chat's `@` file list opens above the box, puts the files the agent just read or wrote first, and marks the
  letters you typed in each name.
- Every button eases its hover and focus colours in instead of snapping, and sinks a little when you press it.
- Chat's Working line counts the turn as the terminal does: how long it has run and the tokens Claude has written,
  as in "(1m 11s · ↓ 3.1k tokens)".
- In Chat, the agent's header keeps only its name and project: the model and the context are in the message box, and
  what it is doing in the chat. Link to initiative moved into the … menu (`i` still opens it); the Terminal view keeps
  the full header.
- While Claude waits on a permission prompt or a question, Chat's message box says so above your text, and Send
  queues the message instead of doing nothing: it goes by itself once you answer (Cancel takes it back).
- **Diff says why it cannot show a file** (from the kaeltran16 fork): a file over 2 MB, a binary one, a new or deleted
  empty file, and a file whose read failed (with Retry) each say so instead of an endless skeleton or a blank pane. A
  new file draws every line as added, with no band on the old side. When git cannot count the lines, the file list
  stays and says "Line counts unavailable" instead of showing +0 −0. <!-- try: go:files -->
- **A landed run's Diff stops at its own tip** (from the kaeltran16 fork): a run that landed shows what it changed, not
  what the checkout gained since. An ended agent's Diff says so, with Open its folder, and a failed refresh keeps the
  last list under a notice. A failed history read stays in the Log tab with Retry while the working tree, its list and
  the diff stay. Compare opens on the most recent other local branch against the default branch, `r` re-reads it, and
  Fetch hides in a repository with no remote. `Shift`+`D` does nothing while the pane is too narrow to draw split.
- **Code keeps your place** (from the kaeltran16 fork): Refresh index no longer closes the open file or the folders you
  expanded, picking the project already shown only closes the picker, a folder you made stays in the tree until a file
  lands in it, and a failed delete keeps the open file. `Esc` closes the project picker or the unsaved list before it
  leaves Code, and the header counts the files with unsaved edits.
- **Code's Preview follows links and jumps** (from the kaeltran16 fork): a `doc.md#heading` link, a Symbols heading
  row, an `@` pick and an in-page `#anchor` scroll the Preview to that heading, a link to a folder reveals it in the
  tree, and a jump into another file lands in that file (one whose file turns out binary, missing or unreadable is
  dropped). Opening a large markdown file no longer flashes "Opening…".
- **Code's Diff view** (from the kaeltran16 fork): says when a file is deleted in the working tree, unchanged, or new
  (every line drawn as added); the header picks HEAD or the branch base, and the stale bar over an unsaved draft offers
  Compare with disk. The Changed pane's rows are buttons you walk with `↑` / `↓`. The editor's right-click menu has Copy
  path, `Alt`+`←` / `→` go back and forward from the editor too, and `d` does nothing in a folder that is not a git
  repository.
- **Usage keeps what it measured** (from the kaeltran16 fork): the daily chart of one project or initiative spans the
  whole held window, empty days included, and a failed switch of the range shows a panel with Retry over the held
  figures.
- A background command that left a server running is named in the Agent tree by the server and its port
  (`portal/web · 4310`) instead of the words the agent started it with; hover the row to read those.
- The peek of a background command or Monitor opens at a set size and no longer stretches across the window to fit a
  long line: drag its right edge, bottom edge or corner to make it larger, and it keeps that size the next time it
  opens (double-click an edge for the default again).
- A new session's Chat no longer reads "No messages yet" over a "Working…" line while it starts. A session launched
  with a task shows that task at once as your first message, captioned "Starting Claude Code…"; one launched without
  a task shows the agent's logo, "Starting Claude Code…" and the project it starts in. Once it is ready, it shows
  "New conversation" with the model, the project and how to begin (`@` for a file, `/` for a command). An agent that
  failed to start says so, with why.

### Fixed

- In Chat, the caret of a "Worked for …" line and the icons of the steps under it now sit in one column, and its text
  lines up with the step names.
- On Windows, an agent's RAM in the sidebar and in Resource Manager now matches the RAM popover and Task Manager: it
  no longer counts the system pages every process shares, which put each agent about 170 MB too high.
- A reply scrolling under your pinned message in Chat no longer shows through beside it, under the Skim button.
- When Claude wants to start a subagent and arcterm asks you first, Chat shows the card (what the subagent is for, its
  type and model, with Allow and Deny) instead of leaving the question to the terminal, and the agent reads waiting
  on you until you answer.
- A message you send in Chat while Claude is idle reads Sending… until it lands, instead of flashing Queued with a Send
  now button as the turn it starts gets going; one sent while Claude works still reads Queued.
- An agent's shell commands no longer freeze while arcterm is busy: an ordinary command never waits on the heavy-job
  queue, and a build or test suite waits at most 5 seconds for the queue to answer before it runs anyway.
- A whole test suite an agent runs with its output sent to a file or a pipe (`npm test 2>&1 | tail`,
  `npx vitest run > out.txt`) waits its turn in the heavy-job queue; before, the redirection read as a test file name
  and the suite ran at once beside every other heavy job.
- A build or test suite an agent runs behind `nice -n 10`, `time -p`, `/usr/bin/time -l`, `env -u X`, `nohup`,
  `caffeinate -i` or `gtimeout` waits its turn in the heavy-job queue too, where the wrapper's flags hid the command.
- The heavy-job queue also holds a Final an agent runs by hand (`node scripts/cdp/final-verify.mjs`, which starts a dev
  app and a browser), `node scripts/release-build.mjs`, `go build ./...`, `go vet ./...`, a command inside
  `bash -c '…'` or `zsh -c '…'`, and npm with its flags anywhere (`npm --prefix web run build`, `npm -w web test`).
  Another project's `npm run build` shows in Jobs as itself instead of `task tauri:build`.
- Chat no longer shows "Could not read the transcript: … cannot find the path specified" for a run's lead or worker
  that has not written its first message yet
- In Chat, the "Worked for …" line of what the agent is doing now folds when you click it; before, it stayed open
  until the agent stopped. Selecting a tool line's text no longer opens or closes the line.
- Resuming a conversation from New agent shows its messages in Chat at once, while Claude Code is still loading, instead
  of "No messages yet".
- Opening a compaction's summary in Chat at the end of the conversation keeps the COMPACTED line in place and opens the
  summary below it, instead of scrolling to the summary's last line.
- Chat's card for a Claude question (AskUserQuestion) now goes away once the question is answered, instead of staying
  until the turn ended and keeping the message box from sending.
- Chat's Send now shows Ctrl+↵ on Windows instead of ⌘↵.

- Switching between agents no longer shows Chat loading each time: an agent you come back to shows its conversation at
  once and reads only what was written since.
- A new Claude Code session you have sent nothing to reads as waiting at its prompt, not "Working…" with a Stop
  button.
- A question card with several questions in Chat, a run's card or a held command's dialog switches between its tabs
  again, and picking an answer moves on to the next question.
- A Chat message with a picture or several lines, sent while Claude works, no longer shows twice, once still marked
  Queued after Claude has it.
- A Chat message queued while Claude runs a long command keeps its Queued bubble until Claude takes it, instead of
  vanishing after two minutes.
- Chat's message box no longer underlines Vietnamese (or any non-English) words as misspelled.
- A run whose agent hits your Claude usage limit pauses until the limit resets, reading "Paused · usage limit,
  resumes 05:02", and carries on by itself after it, instead of retrying the worker into the same limit every 15
  minutes until the retries ran out. An agent stopped by any API error now reads idle instead of working.
- What a slash command prints shows in Chat under the command, as a `! command`'s output does (`/goal`'s "Goal set",
  a failed `/compact`'s error, `/login`'s "Login successful"), where it used to be dropped, along with a command such as
  `/login` itself; a command whose panel only Claude Code's own screen draws (`/config`, `/usage`…) says it opens in the
  Terminal, with a button to show it.
- A `claude -p` (or any claude) an agent starts from its own terminal no longer takes the agent over: its state, its
  conversation in Chat and the agent's control stream stay the agent's, where they used to switch to the nested
  session and, once it ended, leave the agent without its stream until it restarted.
- A message sent from Chat (or the cockpit, a slash command, Compact, Clear, a model pick, a nudge) is submitted every
  time, instead of now and then landing in Claude Code's box with a line break after it and waiting there unsent.
- A service you stop stays stopped, through a restart of arcterm and when it shows on screen: its card says it is
  stopped and offers Start, instead of it starting again by itself (a reinstall used to bring a stopped app back up).
- A service whose page runs Claude (a dashboard asking Claude for an analysis) is no longer taken for an agent: it no
  longer shows as a sleeping agent, and the memory regulator no longer stops it to free RAM.
- A `! command` you run in the agent's box shows in Chat as one card: the command, then what it printed (errors in red,
  "No output" for one that printed nothing), instead of an empty "Bash input" card and a bubble of raw `<bash-stdout>`
  tags.
- Chat's message box goes into bash mode when it starts with `!`, as Claude Code's own box does: a Bash caption says
  the text runs in the agent's shell.
- A skill the agent runs by itself shows as a Skill step in its work, instead of a bubble on your side that looked like
  you had typed the slash command.
- A Chat message you send while the agent is working shows as you wrote it, its pictures as thumbnails, instead of
  raw `<pasted_content id="…">` tags around the text and a list of image paths.
- A command Claude Code refused before it ran (a hook, a permission rule, you declining it) shows as Blocked in grey
  in the agent's transcript, instead of a red failure in the "N failed" count of the tools it worked through.
- A run you pause stays paused until you resume it: Arc's memory regulator no longer resumes it a moment later, and
  a restart no longer resumes it either. It reads "Paused · until you resume".
- A long message sent from Chat is submitted instead of sitting in Claude Code's box as a new line while Chat showed
  it Queued.
- A message you cleared with Esc in the terminal no longer stays Queued in Chat: its bubble goes a few seconds after
  Claude stops.
- A run holds far less RAM: a task's worker stops once it hands its commit to review, and its reviewer once its
  verdict is in, instead of both idling at their prompt (~1.5 GB each) until the lane landed. Pausing a run now stops
  those idle sessions too.
- **A closed tab's session stays under its initiative** (from the kaeltran16 fork): Usage counted a session under the
  initiative its tab carried only while the tab was open; it keeps it after the tab closes. A brainstorm judge's or
  check's session shows its role instead of reading as a plain session.
- **A quoted startup command keeps its argument whole** (from the kaeltran16 fork): a startup command such as
  `claude --append-system-prompt "a b"` reaches the agent with `a b` as one argument, instead of split in two with the
  quote marks left inside.
- **An opencode conversation survives a stray `null`** (from the kaeltran16 fork): a `null` line, or a tool call whose
  input is `null` or any other value that is not an object, no longer stops an opencode transcript from showing; the
  messages after it still appear.
- **Older Claude models read as a family and a version** (from the kaeltran16 fork): `claude-3-7-sonnet-20250219`
  shows as "Sonnet 3.7" and `claude-3-5-haiku-20241022` as "Haiku 3.5", where the first read "Sonnet 20250219".
- **Leaving Jarvis closes the DAG modal** (from the kaeltran16 fork): a DAG left open no longer reappears on your next
  visit to Jarvis.
- **A digit or Enter walks an ask of several questions** (from the kaeltran16 fork): on the Cockpit, a digit picks an
  option and moves to the next unanswered question, and Enter sends once every question is answered, otherwise moves to
  the first unanswered one, instead of opening the agent over a partial answer.
### Changed

- A background command that left a server running is named in the Agent tree by the server and its port
  (`portal/web · 4310`) instead of the words the agent started it with; hover the row to read those.
- The peek of a background command or Monitor opens at a set size and no longer stretches across the window to fit a
  long line: drag its right edge, bottom edge or corner to make it larger, and it keeps that size the next time it
  opens (double-click an edge for the default again).
### Changed

- A new session's Chat no longer reads "No messages yet" over a "Working…" line while it starts. A session launched
  with a task shows that task at once as your first message, captioned "Starting Claude Code…"; one launched without
  a task shows the agent's logo, "Starting Claude Code…" and the project it starts in. Once it is ready, it shows
  "New conversation" with the model, the project and how to begin (`@` for a file, `/` for a command). An agent that
  failed to start says so, with why.

## 1.0.6 — 2026-11-10

### Added

- A Claude agent's cell opens in Chat: its conversation as bubbles with a message box under it (Stop, attachments, pasted images that show in your message, and `@` for a project file included), an Allow / Deny card when Claude Code asks for permission, and the choices of a question it asks as buttons. The real terminal is one flip away, in the header's Chat / Terminal switch or with Ctrl+Shift+K (Cmd+Shift+K on a Mac); a split's cells each have their own switch. <!-- big -->
- In Chat, a message you send while Claude is working shows as yours at once, marked Queued, and stays where Claude
  takes it; one you queued in the terminal shows as your bubble too.
- In Chat, `/` in the message box lists Claude Code's commands and your skills, ↑ puts back the last message you sent,
  and under the box the model, the context used and the permission mode are shown (the chips are under Changed). A
  permission card also offers the prompt's own "Yes, and don't ask again" choice, and Copy shows on
  hover under a message and on every code block.
- In an agent's Files tab, drag files or folders onto a folder of the tree to move them there; pins and open file tabs
  follow. Dragging onto a terminal still types the paths.
- A session's menu in History has Copy session id, beside Copy title and Copy transcript path.
- Chat shows Claude's skim highlights, the sentences worth reading, as the terminal does; the highlighter button at the
  top of Chat turns them off and on.
- Claude agents can draw a visual right in Chat: a chart, an illustration, a widget or a quiz, in the app's colours, whose
  buttons ask Claude the next question for you. <!-- big -->

### Changed

- An agent's replies in Chat read as a page instead of bubbles beside an avatar, and your message pins to the top
  of the chat once you scroll past it; click it to go back.
- The Chat message box shows the model and the permission mode as chips: click either to pick another from a menu.
  The context shows as a small ring.
- A sleeping agent keeps the same chat as an awake one: putting it to sleep or waking it only folds the message
  box's chips in or out. Chat fades over the terminal and back, and the Chat | Terminal control slides between its
  two sides.
- Float window is a button in the agent header, beside Fullscreen, instead of a row in the … menu.
- Choosing an agent or terminal that is not in your split now shows it on its own, instead of swapping it into the
  split's focused pane. The split stays as it was: click its row in the sidebar, or one of its agents, to bring it back.
- New agent, Claude Code: pick a past session and the dialog turns into a resume step, with the Task box on top,
  your sessions on the left and the picked session's last 5 messages on the right, shown at once and formatted as in
  the transcript; scroll up to read older ones, back to the session's start. New session keeps the usual columns. The
  agent and project sit in the title: click one, Back in the footer (Alt+←), or press ← from the sessions, to change
  them. Esc now closes the dialog in one press. The step has no Open asleep button: Open asleep stays in History and
  Conversations' menus.
- The lobby Christmas tree grows with the tasks your runs finish on every machine that syncs the same vault, not
  only this one. Where you hung the ornaments stays your own on each machine.

### Fixed

- Switching to another agent or surface and back no longer empties Chat's message box: what you were writing and the
  files you had attached are still there.
- A file dragged onto Chat's message box from arcterm's file tree, VS Code or Obsidian is attached, as one dragged
  from Explorer is, instead of landing as its path in plain text.
- A subagent an agent starts while a Token burn card is already up waits for your answer on that card, instead of
  starting unasked after 10 seconds.
- A tool that is still running shows as running in Chat, with a spinner and how long it has run, instead of as done.
- A message sent from an agent's message box with an attached picture, or written over several lines, is sent at once
  instead of sitting unsent in Claude's own prompt box while Chat shows "Sending…".
- A long file path in an agent's Chat reply ends in "…" inside its bubble instead of running past the bubble's edge;
  hover it to read the whole path.
- A run's attention rows with a long task name cut the name short instead of hiding why the task stopped and pushing
  its retry/skip/escalate tag past the edge; hover the name to read it whole.
- The Route DAG, a project's Branches graph and an opening design canvas load on a blank area instead of placeholder
  blocks shaped like something they are not.
- Attach on a Cockpit Background session opens that session in its tab with `claude attach`, so it keeps running in
  the background and its row moves on to done when it finishes, instead of staying on "needs input" forever.
- Claude agents always start in the fullscreen renderer when your Claude settings ask for it (`/tui fullscreen`):
  closing or restarting an agent in its first seconds no longer makes the next ones open in the classic renderer,
  or turns fullscreen off altogether.
- On a Mac, new terminals and agents no longer fail to start with "too many open files" after a while with several
  agents open: following an agent's transcript no longer holds open every other session file of its project.
- Agents keep their colors in an arcterm reopened by an installer run from an agent's shell: Claude Code's PowerShell
  sets `NO_COLOR`, which arcterm passed on to every agent it started. A `NO_COLOR` you set yourself still applies.
- Sending a message from Chat scrolls to the end, even when you had scrolled up to read.

## 1.0.5 — 2026-11-06

### Added

- New agent: Quick look shows a Claude session's last 5 messages before you resume it (Shift+Enter).
- An initiative with no project shows a `+ Project` button under its title in the Brief's sheet: pick the project there,
  without starting an agent, and Work on goes straight to it afterwards.
- In the New agent dialog, the `Claude: <account>` line at the bottom is now a menu: pick another of your Claude accounts (or your /login one) and that one agent runs on it, without switching the active account or the project's. A resumed session started this way keeps its account; a later account switch's restart moves it to the new one.
- A council's views have keys: `r` the Report, `c` the Discussion, `m` the Map, each drawn beside its tab.
- **Terminal rows say what they run** (from the kaeltran16 fork): under its name, each terminal in the Agent tree shows a
  dot, the command its shell is running with how long it has run ("node server.js  3s") or "idle", and a chip with the
  port its processes listen on (":5173 +1" for several). Windows only for now; on a Mac the row stays one line.
  <!-- try: go:agent -->
- **Arcterm's prompts show as cards in a Claude transcript** (from the kaeltran16 fork): what a run sends a lead, a
  worker, a reviewer, a plan reviewer or the final verifier, an agent message, a child run's end, a brainstorm line and a
  note for a later task now read as a card with its role, tags and labelled parts, instead of the whole prompt as raw
  text. Ctrl+O still shows the text the model reads.
- **Image zoom in Code's Preview** (from the kaeltran16 fork): click an image in a markdown file's Preview to open it
  full-window, fitted to the window and never enlarged past its size. The wheel zooms around the pointer, `+` and `-`
  around the centre, drag pans, `0` fits again, and Esc or a click outside closes it.
- **n and p in Diff** (from the kaeltran16 fork): in the changed-file list, `n` opens the next file and `p` the previous
  one in the order the list draws, without marking it reviewed, and stop at the ends. `r` re-reads the comparison on
  screen while compare is on.
- **Resume a brainstorm from the palette** (from the kaeltran16 fork): Commands → Resume brainstorm… lists the
  brainstorms left open in every project, newest first, with the question each waits on. Enter starts an agent on one in
  its own project; Ctrl+Enter (Cmd+Enter on a Mac) dismisses it until it next changes. <!-- try: go:palette -->
- **The Brief's blocked rows say what they need** (from the kaeltran16 fork): a chunk marked blocked shows its note, its
  age and any newer note, the oldest first, and has Unblock and Done (each with Undo) in place of Open; Open lands on
  the chunk in its initiative. The queue's summary counts the initiatives the blocked chunks span, the filter reaches
  rows inside every fold, and Initiatives counts the quiet ones.

### Changed

- **The reviewer checks a task's Files line** (from the kaeltran16 fork): an orchestrator run's task reviewer is told
  which files a task's commits changed outside its Files line and fails the ones the task did not call for; it also
  fails a requirement the worker's report admits is unmet, and passes a cosmetic point with a note.
- Setup → Memory reviews one memory at a time, with its text, Delete and Ask an agent.
- A run's agents, and the builds, typechecks and test suites they and the engine start, run below normal CPU priority
  (niced on a Mac), so the machine stays responsive while a run works, and the run still takes the whole CPU when
  you are not using it.
- A council's pin button on an idea, a message or a Memory row is now called Set as direction, and its tooltip says what
  that does: the line becomes the one every seat reads first, after a check against what the seats agreed.
- A Brainstorm council splits the problem into zones, one per seat, and picks its top 3 ideas from different zones where
  it can, so one part of the problem no longer takes every place; an idea that says what the code does today cites the
  line, and between two even ideas the one read in the code ranks first.
- The app bar's Christmas lights hang only in gaps wide enough for three bulbs or more, so the narrow gaps around New
  and the fold button no longer hold a lone bulb.
- An agent's Brainstorm view no longer keeps the details rail on its right, so the brainstorm's own Boards and
  Decided rail get the width; it comes back with the terminal.
- While the judge weighs a brainstorm question, the agent's approaches are headed "Answer now, or wait for the judge",
  so it is plain the rows answer, and every row has a tick box to send several together, as the judge's options may
  allow.
- A folded reply keeps the bold heading of the section a highlighted sentence sits in, so "the list is not built"
  still says which part it is about.
- A folded reply whose opening ends on a colon ("answering when it will be done:") keeps the paragraph after it, which
  holds the answer, and claude is asked to highlight the answer to your question first.
- The prompt pinned to the top of a transcript shows as the top card of a stack when earlier prompts lie above it:
  one card's edge peeks out under it.
- A council's Report, Discussion and Map share one header row, so the tabs and the ⋯ menu stay in place when you
  switch. The Report's row shows the mode, the clock, the replies and the tokens after the status chip, and the lone ⓘ
  button is gone from the Discussion and the Map.
- A council report's idea cards name each expert once, as an avatar: the "from …" list of names and the row of
  "Proposed" chips are gone. An expert who agrees, doubts or opposes has its avatar ringed in that colour, and
  hovering an avatar says who it is and where it stands.
- The app bar shows the t> mark alone, without the "arcterm" name beside it.
- With the Christmas theme, the t> mark dresses for the season: the t a pine with a star and two baubles, the > a
  string of red and gold lights. On a Mac the menu bar icon wears it too, in colour, in deeper tones on a light menu bar.
- With the Christmas theme, the app bar's lights hang in swags between the search, the chips and New, hooked to their
  top corners, instead of one long string along the bar's bottom edge, so no bulb sits on a box.

### Fixed

- **Blame follows unsaved edits** (from the kaeltran16 fork): with a file open and changed since saving, Code's blame
  column keeps each entry beside its own line instead of drifting after an inserted or deleted line, and the lines you
  inserted or edited read `unsaved` instead of borrowing a neighbour's blame.
- A resumed brainstorm's agent gets its brainstorm pane back, whether you resume from the exited pane or from the
  palette.
- The ↓ button in a transcript now scrolls smoothly down to the latest line instead of jumping there.
- After an update, arcterm installs its own version's Claude mod and hooks again: it used to pick an old `wsh` left
  behind by an earlier install, so the Claude mod stayed at that old version.
- A council reply you send to a long message no longer stretches off the left edge of the Discussion: the quote shortens
  to fit and your text shows beside it.
- A run started from a brainstorm's Approve (or a canvas's Build this…) now opens the New dialog with the project's saved Profile (Approvals, workers, workers at once) instead of always Ask me.
- With every initiative archived, Jarvis's Brief shows the "No initiative yet" box with its New initiative button again,
  over Show N archived, instead of saying every initiative is on a card above when there are no cards.
- A project's Overview shows an agent's whole name in Running and Finished, not the first 15 letters: the line of
  what it is doing beside it shortens instead.
- A folded `claude` reply whose list has one item past the four it shows draws all of them, rather than four and
  "… 1 more", and a numbered list keeps its numbers, so "type 2" in the reply still points at its item.
- A brainstorm's decision titles are written with their diacritics in Vietnamese, as the rest of the pane is, instead
  of sometimes showing as "Quy mo chay".
- A short table in an agent's reply sits in a frame as wide as the table, instead of one stretched across the pane.
- In a sleeping or ended agent's transcript, nothing shows above the pinned prompt any more: a strip of what scrolled
  past used to peek out over it.
- An app with Keep running that you stopped stays stopped when arcterm restarts, instead of starting again on its
  own; opening it or pressing Start runs it, and from then on it starts with arcterm as before.
- **Vault notes with Windows line endings** (from the kaeltran16 fork): a memory, task or decision saved with CRLF line
  endings or a byte-order mark keeps its status, objective and id when arcterm reads it, and changing its status no
  longer stacks a second front-matter block on top of the first. The file keeps its own line endings.
- **Conversation History titles and finish marks** (from the kaeltran16 fork): a session is titled by its first real
  prompt, not by an `effort:` reference, a local command's output or the "Work by these principles" preamble; a session
  written to in the last five minutes no longer shows a "finished" event; and pi's subagent runs are no longer listed
  as sessions of their own.
- **Agents that fail to start say so** (from the kaeltran16 fork): an agent whose controller refuses to start now reads
  "failed to start" with the reason in the Agent header and its tree row, and its terminal prints the error in red,
  instead of staying a booting, working row forever.
- **Tools used stay filled off the Cockpit** (from the kaeltran16 fork): the Agent surface's details rail shows an
  agent's live Tools, Subagents and Background tasks without opening the Cockpit first, and keeps them after you leave
  it.
- **Background subagents end at their notification** (from the kaeltran16 fork): a subagent started in the background
  now ends when its completion notice arrives, as a success or a failure, instead of a neutral "done"; the plumbing
  handback row is gone from the transcript, a subagent's interior, Tools and the Cockpit card.
- **Focus after a palette pick** (from the kaeltran16 fork): picking Cockpit from the search palette with nothing
  focused leaves the Cockpit's `j`, `k` and Enter working at once, instead of dead until you click.

## 1.0.4 — 2026-11-06

### Added

- Jarvis's Brief opens on the initiatives you pinned, as cards: up to six, each with its progress bar, its next chunk and Work on. Pin one from a card's ⋯ menu, a list row, the open initiative's Pin, or `p` under the cursor; every other initiative sits in one compact list under the cards, and with nothing pinned the six that most need you show as cards. <!-- try: go:jarvis --> <!-- big -->
- `wsh effort pin <initiative>` and `wsh effort unpin <initiative>` pin an initiative to the Brief's cards from a terminal. Pinning a seventh says six are pinned and offers to unpin the oldest (`--replace-oldest` in the terminal).
- A council's report opens in the Brief's side sheet from its line in Activity: the verdict, the ranked directions with their first steps, Work on (it opens the New agent dialog filled in and never starts an agent by itself), Add to initiative…, and what to ask next. <!-- try: go:jarvis -->
- Reply to one seat's message in a council: Reply beside Copy and Pin puts "Replying to …" above the message box, and what you send goes to the seat that wrote it, with its message quoted on yours. It works in the chat and in an idea's thread; × or Esc stops replying.
- A project's CLAUDE.md (or its AGENTS.md when it has no CLAUDE.md) keeps a "Council decisions" block: the direction,
  Agreed, Ruled out and Open of each of its councils' Memory, newest first, rewritten a few seconds after a Memory
  changes. Every agent of the project starts from what the councils settled. Arcterm writes only that block; the rest
  of the file stays yours.
- Update CLAUDE.md at the foot of a council's Memory tab hands a Claude agent of the project a prompt to bring the rest
  of its CLAUDE.md in line with what the council settled (a stale status line, the next steps, an outdated direction),
  showing you the diff before it commits. With several agents open you pick one; with none it copies the prompt.

### Changed

- A council's report opens with its tab bar at the top (Report / Discussion / Map and the jump to its ideas), not at the
  bottom of the screen under the cover, and has one `⋯` menu there: Save as doc, Create initiative and Run again sit
  with Resume and Pin.
- A big council (more than forty ideas and replies) opens at once: its header and an outline of the chat show while the chat draws, instead of arcterm pausing on the click.
- The Brief shows what is waiting on you as one strip at the top (Show all opens the full queue under it), and runs and councils together in one Activity column on the right: live ones as cards, the last week's finished councils and failed or cancelled runs under Earlier, with tabs for all, orchestrator, quick and councils. <!-- try: go:jarvis -->
- An initiative opens in the side sheet instead of expanding in place, and its plan is still editable there (add, rename, move and remove chunks). `j`/`k` step its chunks, Previous and Next step the initiatives, and Activity ↗ shows its feed. A run's ↳ link opens its initiative on that chunk.
- A chunk opens inside its initiative's sheet instead of a separate side panel: one status button (`s`, then `1`–`6`; blocked asks why and keeps the reason as a note) beside the move it most needs (Start, Done, Reopen, Unblock), and its trail newest first, where Notes only hides the bare status changes. Esc goes back to the initiative.
- Pause a run from its ⋯ menu (the run sheet, the lead card on the Cockpit, the DAG view's header) or with `wsh runs pause <run>`, to free its memory without losing it: the lead, the workers and any running Verify or Final stop, the worktrees, commits and sessions stay, and a paused run reads "Paused · resumes when memory frees" in the Agent tree and the run list. Resume it from the same menu, from the small Resume button on its row, or with `wsh runs resume <run>`, and each agent carries on in its own session.
- Arc pauses a run by itself when memory stays tight, the one with the fewest tasks done, never one in its Final stage or mid-merge, and resumes it once memory has been free for a while, so a crowded machine slows down instead of stalling. It does nothing while the heavy-job queue is switched off, and it leaves a notice only in the run itself, never a card or a toast.
- A landing run's line in the Agent tree says what the land is doing: Check or Verify running and for how long, or
  waiting for RAM or a job slot in the heavy-job queue. Hover it for the details; click it for Run now, Jobs and Copy
  for an agent, to hand a stuck land to another agent.
- The Files tab in an agent's side panel has a filter box: type part of a file name (or press `/` in the tree) and
  the tree keeps only the files that match, their folders open. Enter opens the file, Esc shows it in the whole tree.
- A landing run's line in the Agent tree says what the land is doing: Check or Verify running and for how long, or
  waiting for RAM or a job slot in the heavy-job queue. Hover it for the details; click it for Run now, Jobs and Copy
  for an agent, to hand a stuck land to another agent.
- In a `claude` session, a long reply folds to its verdict and the first sentence of each of its top reasons, or,
  when Claude highlighted sentences in it, to its verdict and those sentences, still highlighted, with a ▾ show more
  button that opens it in full (and ▴ show less to fold it back), set a line below the reply in Claude's
  orange so it never reads as one of its items. `/skim` off draws replies in full.
- Right-click a session in a project's History to mark it for later: a bookmark shows on its row, the same mark the
  Agent tree's Conversations carry, and Done clears it.
- A Christmas tree stands in the Office's lobby from 1 November to New Year and grows as your orchestrator runs finish tasks: every finished task hangs an ornament, ten small ones merge into a big bauble, and the tree gains tiers of branches, then its lights, then its star, with a notice each time it reaches a new stage. Walk the boss to the tree and press `Space` for a close-up: pick an ornament with the arrows, lift it and hang it somewhere else, and the tree keeps your arrangement. <!-- big -->

### Changed

- A brainstorm whose run merged can now be closed even when the run's final check could not verify everything (it
  asks first), and Close also closes what is left of the run: accepts its outcome, ends its open sessions and removes
  the worktrees its cleanup left.
- Your own messages in a session's transcript sit in an accent-tinted box, so they stand out from the agent's replies.
- An agent asking you something in the Agent tree breathes amber over its whole row again, not only its glyph, without the stray amber line beside the row.
- The Christmas snow has its own Snow switch under Christmas effects in Settings → Appearance, off by default, and
  falls smoothly instead of in jerky steps when you turn it on.
- The Christmas theme's green is a shade darker, so text, code and cards on it read more easily.
- The Christmas lights run along the bottom of the app bar, behind its search and buttons, instead of hanging over the top of the screen below, where they sat on buttons and made them look disabled.
- While arcterm starts up (a long wait after a reinstall), the Agent and Cockpit screens show your pet running back and forth with "Setting up arcterm" instead of blank grey boxes, so it no longer looks stuck.

### Fixed

- A council seat you ask again in the Discussion remembers the chat since the report, its own earlier answers
  included: it no longer says it has not read a paper it answered about one message up, and a file or link you gave
  earlier in the chat stays open to it.
- A council's Memory keeps what you decide in the chat (a choice, a fact you correct, an option you drop), and what a
  seat settles at the end of a long answer: it used to read only a message's first 400 characters and only what the
  seats agreed on.
- A council's chat no longer jumps while you scroll or loses your place when you come back to it: a diagram in it
  keeps its height from the start instead of growing a few hundred pixels when it finishes drawing.
- A council's Ideas and Memory tabs keep where you scrolled them: switching between them, or to an idea's thread, and
  back no longer returns the list to the top.
- A run no longer logs "Cleanup failed" every 30 seconds when a dev server a worker started and left behind holds a
  finished task's folder: the engine stops what holds the folder and deletes it.
- Stop on an agent's background shell task on Windows also stops the command the task started (a `sleep`, a dev
  server), which kept running before.
- A finished run no longer waits on you to land because its spec was edited in your checkout after it started: the land keeps the run's version, moves your newer draft into the repo's `.git/arc-drafts/<run>/`, and says so in the land's notes.
- In a `claude` session, a folded reply keeps the command Claude asks you to type (`! task install`), highlighted,
  instead of ending on "type the command below:" with the command hidden under show more; and a reply that ends on a
  question for you (which way, A, B or C?) is drawn in full, so the question and its options are never folded away.

## 1.0.3 — 2026-11-05

### Added

- In the Canvas gallery, a canvas that redraws an older one now says `Replaces <topic>`, and the older card is dimmed with an Outdated chip and a Newer link to the latest version. Scan for versions finds the pairs already there for you to untick and link in one go, a card that looks like a new version offers Link or No, and an open canvas has Link an older version… (and × to undo a link). <!-- try: go:canvases -->

### Changed

- More of arcterm dresses up with the Christmas theme on: the snow keeps falling while a dialog is open (fainter over the dialog itself); New agent, New project, Keyboard shortcuts and Quick look hang a string of lights from their top edge; New agent's Start column, the cockpit's "No agents running" window and the Christmas theme chip wear Santa hats, as do the pet on the app bar's fold button and in What's new; a finished run's check becomes a gift; and the lights hang along the Christmas effects switch in Settings. A small Christmas tree stands in the bottom corner of an agent's Overview panel. <!-- try: new-agent -->
- In a project's Overview, clicking a session in History opens it in Quick look, over the page, instead of leaving for the full session; Open in the dialog (or Open transcript in the row's right-click menu) still takes you there.

### Fixed

- Right-clicking twice in a terminal opens its menu again instead of pasting twice; a double right-click at an ordinary pace no longer counts as two clicks.
- An agent that finished its turn but is still watching a Monitor or a background command no longer offers Resume in its Overview panel: the panel says it is waiting, like the agent's header, since the agent picks up again on its own.
- An agent asking you something in the Agent tree no longer flickers: its row keeps a steady amber box, and the stray amber line that came and went beside it is gone.
- In Quick look, the prompt pinned to the top of a long transcript no longer sits on a dark band that does not match the dialog.
- Every orchestrator run no longer stalls for minutes while the engine deletes one task's worktree that holds a full `node_modules`.
- New run now takes Jarvis's Parallel workers "auto": Workers at once reads auto and the lead picks the width, instead of always starting at 3. Press − at 1 to go back to auto.
- A tooltip that explains something at length (the reason the council's router picked a seat, a source's note) no longer pops over the text you are reading as the pointer passes: it waits a moment before it shows. A control's short name still shows at once. In a council, the router's reason shows only when you point at the chips above your message, and it opens above them instead of over the message.

## 1.0.2 — 2026-11-05

### Added

- **Christmas**, a new theme in Settings → Appearance → Theme: forest green and antique gold, snow falling over the window (fainter over a terminal), a string of lights under the app bar that blinks while an agent needs you, Christmas trees, gifts and a wreath in the Office, and a Santa hat on the pet and on everyone in the Office. The Christmas effects switch under the themes drops the decor and keeps the colours; with reduced motion on, the snow and the blink stop and the rest stays. <!-- big --> <!-- shot: 1.0.2-christmas.webp -->
- With the Christmas theme on, every icon on the nav rail wears a small Santa hat; it goes when you turn the Christmas effects off.
- In a project's Overview, each session in History has a Quick look button (and a Quick look item in its right-click menu) that opens its transcript in a dialog over the page, with Resume and Open, so you can read a session without leaving the Overview.

### Changed

- A Claude agent that goes to edit a file in another repo than the project it was started in now asks you first, naming both repos, even in auto mode; once you say yes it edits that repo freely until the session ends. A run's agent, which nobody is watching, is refused instead and told to ask.
- A session or run opened from a project's Overview (or from History, Councils or the Canvas gallery) now goes back there with its Back button and Escape, and the button says where ("Back to Overview"), instead of always going back to the terminal.
- In a council's message box, an `@seat` you pick or type is tinted in that seat's colour (and an `@file` as a link) as you write, as the sent message shows it, instead of sitting in the text as plain words.
- In a brainstorm, clicking a board in the Boards rail opens it large in a dialog over the question, instead of stretching the rail and squeezing the question into a thin column. A board tied to an answer has a Pick button for that answer under it.
- A Review council's report now leads with up to five ranked, evidence-backed findings and folds the rest under Also raised (a brainstorm folds its wild ideas kept aside the same way); click the heading to open them. A Review council also finishes sooner, because its seats start reviewing each other's ideas as they arrive instead of waiting for every seat to finish.
- In a council, an idea's "4 agree" shows the avatars of the seats that agreed, and hovering it lists them one per line with their avatars, instead of a plain tooltip with their names run together.
- Setup in the nav rail now carries a badge counting the projects whose memory has something to review, and its Memory tab reads `Memory · N`, so a stale or oversized memory gets noticed without opening Setup to look.

### Fixed

- The New dialog's Orchestrate and Quick run now start from the project's saved Profile (Approvals, workers, workers at once): picking the row used to count as changing the run by hand, so an Autonomous default never showed and it stayed on Ask me.
- Quick translate on Windows keeps translating when Google turns it away for too many requests: it falls back to MyMemory's free translator (up to about 500 characters at a time and a few thousand a day) instead of failing until Google lets it back in. On a Mac it is tried after Apple Translation.
- Setup → Memory now shows each project's memory size even when its model check fails, and lists the memories worth a second look without a model: one untouched for 30 days, or (when the model check failed) one naming a file that is gone. Each comes up as a Review; Still true marks it reviewed, so neither this tab nor the session-start memory check flags it again for 30 days.
- Ctrl+Z in a council's message box takes back a seat or file picked from the `@` list, a suggested question put in with a click, and text pasted beside an image; before, any of these wiped the box's undo, so Ctrl+Z did nothing after them.
- After you click a chunk in an initiative's Notes to show only that chunk, the bar on top shows the chunk's whole title, wrapping onto more lines, instead of cutting it off with "…".

## 1.0.1 — 2026-11-05

### Added

- An agent whose last turn left work to commit or push shows a **Ship** button in its header (`Alt`+`S`, also from inside the terminal): one click asks it to commit only its own changes, pull and resolve any conflict, then push, and it stops to ask only on a conflict it cannot settle. The header's … menu and the palette also offer Ship and Commit only for any idle agent, and when a Pull or Push in Diff fails because the branches diverged, its notice has a button that hands the merge to the agent whose work is shown. <!-- big -->
- A saved council report has a Cite check section after the Matrix: arcterm reads every `path:line` the report cites, the coordinator's own sentences included, with no model, and counts how many hold, how many point at a line that says nothing the sentence claims, and how many are wrong or outside the project, listing each with where it was cited. `wsh council cites <report.md>` runs the same check on a report you already have.
- An agent that starts a council on the same topic as one that ended in the past week is stopped first: it shows you what that council said to do first and whether the council has been upgraded since, and runs again only with what is new (`--new-evidence`) or because you want the upgraded council's answer (`--rerun-upgraded`).

### Changed

- The council's Memory tab is now the council's memory: one list of what the seats agreed on, ruled out and left open, kept up after each round, with the direction pinned on top. Every seat reads it before it answers.
- A council idea is quieter: its bubble holds only what the seat wrote, and one line under it carries the replies, who agreed, a weak or wrong claim, like and dislike, Chốt (now just a pin), its files as an icon with a count, and Copy and Pin to Report under a … menu; hover any of them for the details (the last reply's time, the names, the claim's note, the file list). The Ideas rail drops its caption and the agree count under Agreed, and the Read files switch and the cost estimate under the message box wait until you type.
- Switching a council between Report, Discussion and Map fades the new view in instead of cutting to it, and between Discussion and Map the grey mark slides to the tab you clicked.
- A council's header is one slim row: the Report, Discussion and Map tabs are icons, the title gets the room, the mode, time, replies and tokens sit at the foot of the Ideas rail (under an ⓘ in the header when the rail is folded), the seats show two avatars and +N (hover for the whole list), and Summarize, Resume, Pin and Stop moved into a … menu.
- A council ranks directions by how many experts picked them, counting an expert once across merged proposals, and its report says "3 experts, 1 model" rather than "5 picks": seats on one model are not independent votes. Run facts says when every seat ran on one model.

- An agent that starts a council now puts the seats that must judge whether your question's claim, method or result holds on opus, and tells you which and the token estimate before you approve; a light question stays all sonnet. A council role an agent writes for you is named in your language, checked against the library first, and saved only once you approve it.
- In a council's Discussion, an idea whose thread has replies you have not read says `2 new replies` on its reply chip and its Ideas rail row; the rail can show only those ideas.
- A council's Discussion header wraps a long title onto a second line instead of cutting it short, and its step chip reads shorter (`Round 1/2`, `Round 2/2 · 3 drafts`); the full words are on hover.
- The app bar's fold button shows only the pet, without its name; the tooltip still says what it folds into.
- In the New agent dialog, Flag, Worktree and Command are small icons beside the Task box, so its hint shows in full; Worktree lights up when on, and the flags you turned on sit as chips under the text.
- In a project's History, the runs and councils a session started hang off it on a tree line (├ └), so you can see which session they belong to and where its group ends.

### Fixed

- On Windows, Float and the fold into Sprout take a maximized window out of maximized first and size and place it right on a scaled display (125%, 150%), and coming back to arcterm grows a folded Sprout back to Full, maximized: they had followed macOS's rules.
- On Windows, Sprout's card names Ctrl+M (not ⌘M) for Restore window, and dragging an agent over a grid cell says "hold Alt to mention" (not ⌥).
- A click on an idea in a council's Ideas rail glides the Discussion to it instead of jumping there (still a jump with reduced motion on).
- Settings → Storage no longer marks a finished run's tree "has uncommitted changes" when all it holds are the links its Setup made (`node_modules`, `src-tauri/target`), so Clean all and the automatic cleanup now remove it.
- The Jobs chip reads the queue again when the app reconnects to its backend, so a job that started or ended while the connection was down no longer leaves it showing the old queue.
- In a council's message box, the `@` list no longer offers a live chat the message already mentions, so picking it again cannot write the mention twice.
- In a narrow window (about 1000px) the app bar fits again: the usage meters keep their label and percent and drop their bars and countdown (still in the tooltip), so the window's Close button is no longer pushed off the edge and All projects stays on one line.
- In a council's Discussion with the Ideas rail open, an idea's reply line (replies, new replies, last reply) wraps onto more lines instead of spilling past the narrow message column and cutting off its time.
- A background task's Output and a Monitor's Events show the colors the program printed (a build's file names, a test run's ✓ and ✗) instead of raw escape codes like `▯[36m`; a progress line redrawn in place shows its last state.
- An HTML page previewed in arcterm (the File tab, a design canvas, a brainstorm board) can no longer send what it holds to another site: it loads its own folder's files, common CDNs and Google Fonts, and its fetches, forms and frames go nowhere else. Images and video from other sites still show.
- A note titled in Vietnamese keeps its words in its id (`wsh note add "Cải tiến"` → `…-cai-tien`, not `…-c-i-ti-n`); so do Jarvis's dossier and decision files, and the id of a tool you add.
- The old `ideas` skill, which told an agent to run the removed `wsh idea` and got `unknown command`, is cleared from your skills on the next agent launch.
- A council report's file name is plain ASCII (`chot-bai-toan…`, not `chốt-bài-toán…`), so the path it prints opens with a click in the terminal.
- While a council's experts are still on their first ideas, the cards in Discussion draw their tables, lists and highlighted sentences instead of showing raw `|` and `==` marks.
- Open DAG no longer stalls before the window appears: the window opens at once with a placeholder, and the graph fills in a moment later.
- A click on an idea in a council's Ideas tab now shows which message it is: the row and its message in the channel both wear an accent ring, the message rings wider for a moment where it lands, and each idea in the channel carries its `Idea N` number, as on the tab.
- A pinned council's right-click menu in the Agent tree offers Unpin again; before, it had neither Unpin nor Close, so a pinned council could not be taken out of the tree from there.
- New opened while a council (or a council's Setup) is in the centre starts on that council's project, as it does from a project's Overview, instead of the project of whichever agent was last in focus.
- On Windows, heavy jobs (builds, typechecks, test suites) and run workers no longer go one at a time just because the commit charge is past your RAM, which a pagefile allows: they wait only when free RAM drops under a tenth.
- Dragging a file from the Files tab onto a terminal no longer types a name holding a line break (which a shell would run as Enter) or a double quote (which ends the quoting early): such a path is left out and a warning names it.

## 1.0.0 — 2026-11-04

### Added

- In a council's Discussion, every idea and reply a seat has sent now has **Copy** (its markdown, a table or list as the seat wrote it) and **Pin to Report** beside the thumbs when you point at it. The pinned message shows as the Report's **Final proposal** at its end, with Open in Discussion, Copy and Unpin, and it closes the saved document; a council with no summary shows it too.
- **Scan workflow**, a Start row in the palette when a project is active, scans the last 14 days of your runs for a correction or failure that came back in three or more of them, and opens an agent that proposes a small fix to the prompt or config behind each pattern, asks you which to apply and commits only those. A fix that belongs to another project is shown as text to copy, never applied. <!-- try: go:palette --> <!-- big -->
- **A council has a Memory tab, and a Chốt button to fill it**: the direction the seats read before the Report. Chốt an idea or a seat's message (the button beside like and dislike, or `p` on the idea under the cursor), or write the direction yourself; it is checked against what the seats agreed first, and one that clashes waits on the tab for you to Edit, Set anyway or Discard. After a round the check may suggest a new direction, with Show the messages it rests on. The tab keeps the chosen direction and what it replaced, and a change of direction marks the Report Outdated. <!-- big -->
- **A council's Ideas tab groups the ideas by where the seats stand**: Waiting on you, Agreed, Has doubts, Someone against it, No stance yet and Withdrawn, each under a header with its colour and a count, in the order they arrived. An idea moves group as a seat changes its stance; a withdrawn one says which round it left in, and one you cut says `cut by you`.
- **Close project…** in a project folder's right-click menu in the Agent tree closes every agent and terminal in it at once, after a confirm that says how many and how many are still working. Their conversations stay in Conversations, and the folder's councils and services stay.
- **Open asleep** in the right-click menu of a session in a project Overview's History and in the Agent tree's Conversations: the session comes back on the roster with its transcript and a box to wake it, and costs nothing until you Wake it or send a message. A codex session, which cannot sleep, still only resumes.
- In a council, a seat that cites part of a screenshot or a pasted image now marks it with a box, and the boxed part shows as an image with a red rectangle under the idea or reply, in the channel and the thread panel. A click opens the whole screenshot in Sources with the same box on it, and the council's saved document embeds the images. A box that does not fit the image is a Wrong cite, and in a checked claim a screenshot cited with no box counts as no evidence. <!-- big -->

### Changed

- A brainstorm whose agent judges the build small (a few files, no mockup to match) now offers a quick run at approve, where it always offered an orchestrator run; Change still opens the launcher to pick the other.
- An agent waiting on your answer now breathes amber over its whole row in the Agent tree, where only its glyph pulsed, so you see it from across the tree.
- Under critical memory pressure the heavy-job queue still starts one job at a time, where it held every job until you paused the queue, and the pause then let them all start at once.
- The heavy-job queue runs e2e and smoke checks one at a time even in Auto, where several agents' runs started together and pegged the CPU though the RAM fit; it also catches a check wrapped in `timeout`, `node scripts/smoke.mjs`, `npm run smoke`, `npx playwright test` and npm/pnpm scripts named e2e or smoke.
- An agent with three or more commands running in the background folds them behind a `3 running` chip on its row in the Agent tree; click it to list them. One or two still show as rows.
- In a council, a chat seat's chip in your message (`@82faafca`) opens that chat's terminal, as its name on a message does, and the message an answer's quote takes you back to rings for two seconds where it lands.
- A chat seat's button in a council's Seats list shows the agent mark and reads Go to <name>, where it showed a terminal icon; its name's hover says the same.
- A Vietnamese council's experts have short, everyday names that fit on their cards: UX, Đo RAM, Khách, Tìm bug, Thư ký, Giám khảo A / B, Biên tập, Tổng hợp, Thiết kế, Dev, Phản biện and Điều phối, where every name started with "Người". A council you already ran keeps its names.
- A council message with a web link (`https://…`) now lets the experts open that page with WebFetch, where they said they could not open it and read the repo instead; the link locks Let them read files on and names the site. A link in the council's question does the same for round 1.
- In a council's Discussion, the idea whose replies are open on the right wears a bright ring, where only its tint deepened and it barely stood out from its neighbours.
- In a council, an idea its author withdrew wears a Withdrawn badge and is drawn dim, its title struck in its thread, and the author's reply reads "withdrew it" with the reason it gave, where the thread only showed a bare "Withdrawn." reply.
- In a council, an author's change to its own idea reads "revised it", with the new title on a line of its own above its reason, where the reply ran "Retitled: <title>." into the reason as one English-prefixed paragraph.
- In a council's Discussion, an idea you unticked at the pause wears a Cut badge and is drawn dim, its title struck in its thread, as the Map already showed it; it looked like any other idea.
- A Vietnamese council's experts have short names that fit on their cards: Trải nghiệm, Canh RAM, Soi lỗi, Tổng hợp, Phản biện A, Thợ code, Cãi ngược and so on, where every name started with "Người". A council you already ran keeps its names.

### Fixed

- A brainstorm handed to a quick run now follows that run: the Agent tree and the Run step say it is working, blocked or done instead of "planning" forever, and Close the brainstorm appears once it is done.
- Clicking an idea in a council's Ideas rail no longer pushes the whole window up off its frame: only the discussion scrolls to the idea. Moving between ideas with j and k, and jumping back to a quoted question, scroll the same way.
- A run no longer waits for hours to start its next task while your computer is short of memory and another run is working: each run now keeps at least one worker going, and Jobs set to Off (or paused) stops runs waiting for memory too, as it already did for builds and tests.
- Pausing the heavy-job queue now pauses it on this computer only, where the pause synced through the vault and let every heavy job on your other computers start at once too.
- A canvas board whose page runs longer than its board size is now drawn whole, at its page's full height, where it showed a second scrollbar inside the board beside the canvas's own.
- A council that was stopped after it wrote its summary reads Done in the Agent tree and its header, where it read Stopped, even right after it answered a follow-up you asked.
- A chat seated in a council whose tab you closed comes back: open its conversation again (Resume, Open asleep, or click the seat's name, avatar or @ chip, which now opens it asleep) and Retry reaches it in its new tab, where Retry used to fail with "is gone" for good. A seat from before this keeps its conversation from its next turn, while its tab is still open.
- A council synced from your other computer opens a chat seat's conversation again when you click its name, avatar or @ chip, and Retry reaches it, where it said "Couldn't reopen the session: its conversation is no longer in Conversation History" because the seat named the session by the other computer's path.
- A council's progress bar no longer touches the Discussion tab's underline while the council runs.
- On a council's report, clicking Report scrolls down past the answer to the report itself, where it did nothing, and the Directions and Also raised links glide down to their section instead of jumping there.
- A council message long enough to wrap grows its box line by line, where the box stayed one line tall and cut off the first line as you typed.
- A run graph's task and Final verification details read in the app's own font: the worker, review, tokens, activity times and the Open in Agent button were drawn in the code font.
- More labels read in the app's own font instead of the code font: the brainstorm pane (question numbers, the check clock, topic and file names), the background task peek's title, state and tabs, Setup → Memory's line counts and file names, the @ file picker, the roles in the Claude account restart list, and the Brief's plan path, "just now" and field labels.

## 0.15.21 — 2026-11-03

### Added

- A failed final stage can be run again in the same round, for a failure outside the code (a service that was down, a tool that was not installed) once you have fixed it: **Rerun final stage** on the run sheet and in the Final verification pane, in the palette, or `wsh runs rerun-final <run>`. It spends no fix round, the lead is told to drop its fix plan, and a run held only by that failed stage lands by itself once the rerun passes.
- The Monitors and background shells an agent left running show in the Agent tree, one row under their agent with what the task reported and, for a Monitor with a timeout, how long is left. Click a row to peek at it: a Monitor has an Events tab that lists what it reported and an Output tab for its output file once it has one, a background shell has only the Output tab, which follows the file while it runs, Esc or a click outside closes the peek, and on Windows Stop ends a running task with two clicks. A task that ends or is stopped leaves the tree. <!-- big -->
- A message to the whole council now goes to the one seat (or two) best placed to answer it, not to every seat: your message names whom the router chose (hover it for why), Ask <seat> too has another seat weigh in, and `@all` asks everyone. Let them read files is Auto, On or Off, and in Auto the router decides for a message it takes.
- A council checks what its experts claim. Every idea, and every reply that takes a side, is labelled by arcterm, never by a model: **Ran** when a test the expert asked for ran and came out as they said, **Disproved** when it came out the other way, **Read code** when a `path:line` it cites holds up, **Guess** when it cites nothing that holds. A cite that does not hold shows as **Wrong cite** on its chip. An expert can ask for up to two tests (`go test`, `vitest` or `cargo test` on one package, file or test), which run in a throwaway copy of your project as it stands, never in your checkout, before the pause after round 1, and every expert reads the results in round 2. <!-- big -->
- A council has a **Map** tab beside Report and Discussion: a card per expert with what it is doing now and a bar of how many of its claims were run, disproved, read or guessed, and a table of who agrees with which idea, with each idea's label and how it ended. Click an idea to see each expert's reason. A seat's timeline of what it read, searched, ran and said opens from its card or from Seats. <!-- big -->
- **Resume** on a council the Agent sidebar no longer lists (ended over a day ago, or closed): it comes back to its project's folder for a day and opens on its Discussion, ready for your reply. Nothing runs until you send one. It sits beside Pin in the council's header and on its row in Councils.

### Changed

- In a council's Discussion, whom your message goes to is a row of seat chips at the top of its bubble instead of a `For …` line under it, and an `@UX` you typed is UX's chip; an answer that does not sit right under your message opens on a quote of it, which you click to go back to it.
- A chat seated in a council reads as its name and the key you @ it by (`notes · 0976023f`), so two chats of one project no longer share a name; click its name or avatar on a message to open its terminal, and hover it for its session's title.
- In the final stage a Check or Verify that exits 3 now reads as unverified, like the Final command, and the stage goes on instead of failing; at a merge point exit 3 still fails.
- The lead sends the leftovers inside the feature a run built (a defect, a doc that no longer matches it, a check a worker can write) to the fix round instead of a follow-up initiative; the run-finished wake says what counts as round work.
- Two runs at once start at most 8 workers between them, a run refills only to its share while another run waits, and new workers wait while the machine's memory pressure reads warn or critical (one still starts when none is live).
- While a task's commit is under review, another task starts in its slot at once instead of waiting for the review.
- Plan review flags a Setup, Check or Verify command, or a task step, that names a path a later task creates (a package pattern, a test file) unless that task is among its Depends, instead of every worker hitting a command that fails in its tree.
- Plan review checks the plan's claims about existing code (what a function calls, who calls it, what a test asserts) against the tree, so a false claim is a finding and not a worker stopping to ask the lead.
- A failed plan review no longer types up to ~10k characters into the lead's composer: the wake keeps whole findings up to a cap and names `wsh jarvis dag planreview findings`, which prints them all.
- A task wake tells the lead what failed (the review's first finding, the failure's first line, the first failing Verify line, the conflicted files) and ends on `wsh jarvis dag status <task>`, which now prints only that task; a worker-stopped task's wake no longer claims a spent retry.
- A project's councils sit in the Agent sidebar among its agents, with no Councils label of their own.
- `wsh council bench` now runs the council against a Claude Code agent team on two new cases, stops at a 50M token cap, and `wsh council bench results` says whether the team is a go.
- The Memory tab is made for a backlog of changes. Apply and Keep move on to the next change still to review, and `j` / `k` step through the table, `a` applies, `x` keeps and `u` undoes. Each labelled group of a split project has an Apply all (two clicks) that applies its open changes one at a time and shows its progress. The project list puts projects with changes to review first and draws a checked project with an empty index on one line; a change's kind is tinted by what it does (remove, bring in, edit in place), an empty size reads 0 KB, and a long path shortens its folder, not its file name.
- Check now in the Memory tab spins and reads Checking… while it runs, and a note says what the check found (Checked · N to review, Checked · nothing to review, or Check failed) for five seconds. The tab fades when you switch project or change, and its meters ease to their new width; with reduced motion on, nothing animates.
- The Diff, Code and File views draw the ligatures of the code font (`->`, `!=`, `=>` in JetBrains Mono, the default, and in Fira Code); Hack has none.
- A council's experts have plain names, in the language of your question: Ease of use, Memory watcher, Bug hunter, Summarizer, Final judge and Other side, or "Người lo trải nghiệm", "Người canh RAM", "Người soi lỗi" and so on for a Vietnamese question. The roles Setup suggests are named in that language too.
- A council expert's timeline: what it read, searched, ran (a verify command in mono, with whether it passed) and proposed, newest at the bottom. It opens in the Seats popover from a seat's Timeline button, a click on an expert's card in the Map, or a click on an expert's card while the experts first read.
- In a narrow pane (under 900 px) a council's Report, Discussion and Map tabs shrink to their icons, the word moving into the tooltip, and the Discussion's count stays beside its icon.
- A like or dislike you give a council expert's message shows as a Liked or Disliked chip under it, which a press takes back; the time and the two thumbs sit together at the right end of the message's byline and show on hover.
- An evidence chip that cites many lines of a file keeps the file's name and cuts the list of lines with an ellipsis (the tooltip holds all of them), where a long list used to push the name out.
- The questions Ask next offers in a council, and the replies a seat suggests in a thread, stay while you type; pressing one puts its text in the box in place of what you typed.
- The question at the top of a council's Discussion folds under its text: Show more sits beneath the question and its limits, the text grows to its full height and the rest of the limits fade in, and Show less folds it back. It stays still when you ask for reduced motion.
- Pin replaces a council's Close and Reopen: Pin (Pinned once pinned) in the Discussion header, the Report's tab bar, Councils and a project Overview's History keeps a council at the top of its project, running ones too. The tree now keeps only live, pinned, unread or recent councils, and Councils, which marks the pinned ones, lists every other. Close on an ended council's tree row (on hover, and in its right-click menu) takes it off the tree at once; Councils still lists it.
- A council's Discussion keeps its chat and puts its ideas in a quiet rail beside it: one entry per idea with its number, author, title and a line of its replies and stances. A click scrolls the chat to that idea, an idea's replies open its thread on the rail's second tab, and the rail folds away.
- A council's Report says Outdated only when a new idea came, an idea was revised or an expert changed their stance since the summary, and names what changed; other replies only add "N replies since" under it.
- A council's minutes count the time it ran, not the clock since it started, so a council chatted in the next day no longer reads hundreds of minutes.
- A council's Discussion keeps the replies on an idea in that idea's thread, where each one also showed in the channel: the channel holds the ideas, your messages to the whole council and the answers to them, and an idea's reply chip opens its thread.
- A run started from a spec (Build … as specified in …, as a brainstorm starts it) no longer stops for your Plan review click after the plan's second review: the lead carries the findings into the tasks and goes on, and asks you only about a finding that would change what the spec decided.
- An app's page header on the Agent surface is tidier: Back, Forward, Reload and Home show only while the page does, and Restart moved into a ⋯ menu beside Stop (with Keep running and Pin), so its arrow no longer sits next to Reload's.
- A message to the whole council that needs no expert, such as a greeting, thanks or an ok, is answered by the router itself at once, with Ask <seat> too under it to bring a seat in; the router also picks a seat faster than before.

### Fixed

- A council seat's failure line (a usage limit, an error) sits under the message it failed on, with its Retry, instead of at the bottom under every message sent after it, where it read as the newest message's failure.
- A Claude session begun on another computer and synced over now lists under this computer's copy of its project, in the Overview's History and Activity and in Conversation History, and resumes there, instead of under the other computer's path.
- A final step that something outside killed holds the land but asks for a rerun, not a fix round, since it judged nothing; a base Check that timed out or was killed no longer lets the run's own Check failures pass as shared.
- The lead fixes every failing final step, one already failing on the base included, instead of reading the run-finished exemptions into it and leaving the land held.
- A skip, retry, escalate or stop that cannot finish no longer cancels the whole dag: the task shows failed (worker-stopped), the other workers go on and the lead is woken.
- Cancelling one worker's run by hand fails its task and leaves the dag and its other workers going.
- A plan started with a spec leaves no untracked copy of it in the checkout, so the land no longer holds on a draft there; an autonomous lead writes its spec inside its own tree.
- A spec git ignores, such as one under `.superpowers/`, is refused up front with the folder to use (`docs/superpowers/specs/`), instead of failing at submit after the lead planned the run.
- A task whose tree's folder an editor or shell holds no longer fails every dispatch, retry-cleanup and skip: it runs in a fresh folder beside the old one, which shows as the task's cleanup debt until it can be deleted.
- A plan's Setup or Verify that runs through a shim on PATH, such as corepack's pnpm, runs on Windows instead of failing with a node path on the wrong drive.
- After the app quits mid-dispatch, the runs a tick had started but never recorded are cancelled at the next start instead of reading executing forever.
- Closing the tab of a quick run's worker, or of an orchestrator lead before its plan, fails the run with a "tab was closed" reason instead of leaving it executing, and Resume restarts that worker in a new tab.
- A lead that fixes a failed merge Verify in the run's tree and runs `dag merge --continue` without committing is told to commit first, instead of Verify passing on a fix the land then deletes; a land with uncommitted changes in that tree holds, naming the files, instead of merging without them.
- A run whose project is a subfolder of its repo lands when its spec or plan also sits untracked in the checkout, instead of holding with git's "would overwrite untracked files".
- `dag merge --continue` over a squash the lead threw away, or a resolution it committed itself, is refused with the way out instead of marking the task merged on the wrong commit or without its Arc trailers; the card and the lead's rules say to `git add` the resolution without committing.
- A merge Verify that times out or is killed is no longer bisected, and its wake says so; a bisect step that times out stops the bisect instead of blaming its tip; and a failure only the landing tree shows lands every lane with the failure listed as a flaky item for the final stage.
- Retrying a task that already merged, holds a merge conflict, or has a Verify running or failed is refused with the command to use instead, rather than running a second attempt whose commit never merges or letting later merges land on a failing commit.
- `wsh jarvis dag escalate` on a task whose merge conflicted is refused with `dag merge <task> --continue`, instead of starting a fresh worker and leaving the conflicted squash holding later merges.
- A worker that alternates a tool-call error with a failed spawn reaches the lead after three failures in a row, instead of being retried forever; a retry of your own gives it a fresh count.
- A council report's title (what it was about) no longer looks the same as its answer: the title is smaller and quieter, so the answer is the one bold line on the cover.
- The box under a sleeping agent's conversation (and the other message boxes) no longer shows a sideways and an up-down scrollbar when the app is zoomed in, and a message of two lines or more no longer gets a scrollbar it does not need.
- A run that finished and landed with one task still failed no longer reads Cancelled in its Conversations group or a brainstorm's Run step, and `wsh runs show` says its plan was closed when the run ended instead of `status=cancelled`.
- Deleting a session you just closed now says it was written to seconds ago and how long to wait, instead of "still running … stop it first"; a session a tab still holds says so on its own.
- A council question that names an `.astro`, `.vue` or `.svelte` file turns on Let them read files by itself, like any other source file.
- A council file synced in from another machine shows in the tree and in Councils on its own, without waiting for another council to change.
- The app zoom you set with Ctrl+= / Ctrl+- is kept: arcterm opens at the same size after a restart or a reinstall.
- A run you landed with Land anyway after its final check failed reads Landed in the Agent tree and the Brief, not Cancelled.
- A council with a long question keeps its status chip readable in the Discussion and Map headers: the title shortens first, where the chip used to be cut to its first letter.
- In a project's Overview, a run's diamond in History is no longer cut off on its left, and a Branches row with long branch names shortens them instead of spilling over the History column.
- Starting a run in a project that is one folder of a large repo no longer fails and cancels itself while its tree checks out: the run's trees check out only that folder, and a tree that still takes long finishes in the background while the run waits for it.
- A council message that a seat failed to answer, because of a usage limit or a failed call, now says so under it (`New user could not answer: …`), where it used to read as answered with no reply.
- New agent (⌘N or Ctrl+N, the app bar's New, the palette) opened from a project's Overview starts on that project, where it started on the project of the agent last in focus.
- The Transcript tab's Compactions button no longer leaves the compaction marker hidden behind the pinned prompt on a long conversation.
- A run's timeline reads "Started from the queue", "Land in line" and "Resolving conflicts with the base" again, where it showed the raw event names.
- A council message that cites a screenshot shows it as one chip with an image icon, cut short with the full name on hover, where a long name spilled out of its chip.
- An `.svg` opened in Code (or the File tab) draws, where it showed "Cannot show this image".
- On Windows the Float window keeps its size from one float to the next, where it grew a little each time, and the window you leave Float to no longer grows either.
- Sprout stands on the Float window's ledge when you enter Float, where it could rest half above it until something moved it.
- A council's Report has the Close and Reopen button too, at the end of its tab bar: a closed council opened from Councils lands on its Report, where you could only reopen it from the Discussion tab.

## 0.15.20 — 2026-11-02

### Changed

- A council's chat reads more like a messenger. Your own messages have no name line above them (the time shows on
  hover), and under the newest one Sent turns to Seen, with the small avatars of the seats on it, a second after you
  send; only then do their typing bubbles of three rising dots appear, in place of the "… is writing" line. A seat's
  reply names its stance only when it takes one, with its time on hover, and "For …" shows only when your message goes
  to someone other than the usual seats.
- A council's reply box sends from a round button with a send icon, in a box whose corners follow it, as a messenger's
  does. The tooltip still names Reply or Send and Enter.
- A council's Discussion header shows its seats as one stack of avatars instead of a row that cut a seat in half on a
  narrow pane: hover or click it for the list of every seat, with what each is doing and its message count, and pick
  one to see only its messages. Close is now an X (Reopen an arrow).
- A council's report now reads like one: a cover holds the question, the answer and the council at a glance (its
  state, experts, time and tokens, who did what, the saved document), the ideas worth trying are cards with their
  first step, and a click on one opens why it was picked and who weighed in under them. Report and Discussion are two
  tabs instead of a Show the discussion button, and the Discussion's seats sit in its one-row header, so the chat gets
  the height. <!-- try: go:councils -->
- In the New dialog, typing a letter in the Project or Session column now starts the task, as it does in the Start
  column: focus jumps to the Task (or Goal) box with the letter in it, instead of filtering the list. Digits and the
  arrows still pick a project or a session. Only a pick with no Task box (a terminal, a tool, a council, a run from a
  plan file) still filters the projects as you type, and the Session column no longer searches older sessions.
  <!-- try: new-agent -->
- A closed council no longer stays in the Agent tree under a Closed councils fold: it leaves the tree. Every council,
  closed ones too, is in the new Councils list at the top of the Agent sidebar (under Canvas gallery, or `Ctrl+G` `o`),
  newest first by Today, Yesterday and Earlier, with a search; open one there and Reopen puts it back in the tree.
  <!-- try: go:councils -->
- The jump buttons are now just their arrows: a council's Top, Back and Latest (↑ ↩ ↓), and the Latest button (↓) in
  an agent's transcript; hover one to see what it does.

### Added

- A seat's answer in a council thread suggests two or three replies you might send next, as chips over the thread's
  box: a click puts one in the box to edit and send.
- Like or dislike a council's messages: 👍 and 👎 sit under every idea, and in the line over each seat's reply when
  you hover it. The seats read what you liked and disliked in their next turns and the summary weighs it as your own
  view, so you can steer the discussion without typing; press the same thumb again to take it back.
- A council that already exists, running or done, can take a live claude or pi chat into it: type `@` in its message
  box, pick the chat under Add a live chat (its short id, title, project and how much context it holds are listed) and
  send. The chat joins the council, answers that message from its own context, and stays a seat.
- A council's message boxes, the channel's and an idea's thread, take images and files: paste or drop an image and it
  waits as a thumbnail above the text, and type `@` then a few letters of a project file to name it. The seats that
  answer read what you attached, and your message shows the image as a thumbnail and each file as a chip you can open.
- When two or more council seats failed, the seat strip offers Retry all: pick a model beside each failed seat (its own
  by default), and they all run again together instead of one Retry refusing the next while the first runs.
- An agent can pick the experts' models when it starts a council for you: `wsh council start --model sonnet`, or
  `--model skeptic=opus` for one seat, and `wsh council retry --all` reruns every failed seat at once.
- An agent you ask for a council on named chats now seats those chats in it, beside a Skeptic and a coordinator, and
  the council runs to the report without holding drafts for you to send: `wsh council start --agent <tab id>`, and
  `--agent self` for the chat that asks.
- A project folder in the Agent sidebar shows on its icon how many of Jarvis's waiting items (a gate, a run to confirm
  or land, an escalation) are that project's.
- Jarvis has a Councils region under Runs: every council still at work across your projects, and the ones that ended
  this week, with the ones waiting on you first. A row opens the council, on its report once it has one.
- Right-click a project folder in the Agent sidebar → New agent… opens the New dialog with that project already
  picked.
- A project can run on a Claude account of its own: Settings → Agents → Claude account → + Project account. Agents
  and terminals opened in that project use its account, and so do a council, a Radar audit or a background AI call
  run in its folder; every other project keeps using the checked one, and the New dialog's footer names the account a
  launch will use.
- A project's History list opens a menu on right-click: a session can open its transcript, resume, copy its title or
  transcript path, or be deleted; a run or a council can be opened or have its title copied. Each session row also
  names its model.
- A council call that failed can be retried on another model: Retry with… beside Retry picks opus, Opus 4.8, sonnet,
  fable or haiku for that one call, the seat keeps its own model, and the saved document notes the retry. A call
  Claude's safeguards flagged offers Opus 4.8 first, the model Claude Code itself falls back to.
- A council call Claude's safeguards flag runs again once on Opus 4.8 by itself, as Claude Code does, so a flagged
  summary no longer fails the council; the saved document notes it. An agent can retry a failed council call too:
  `wsh council retry <id> [--expert <seat>] [--model <model>]`.
- Jarvis can stay put: pin it from its panel, or from Settings → Jarvis, for an hour, four hours or until you let it
  roam again, and it now roams at a calmer pace for everyone.
- A council's Discussion has Top and Latest buttons in the channel's bottom right corner, and after either jump a
  Back to where you were button that puts the message you were reading back where it was.
- Translate offers what you just copied: a word or a short sentence shows as a Paste chip under the box, and a click
  or Tab pastes and translates it. Links, paths, file names, commands, code, numbers and images are never offered. On a
  Mac, macOS may ask whether arcterm can paste from other apps. <!-- try: translate -->
- A council's experts can put a small table, a numbered list or a flowchart in an idea or a reply when it reads
  better than sentences, and the Discussion and the report draw it as one, a table with its copy button. Councils
  started before this update have none.
- A council's experts now mark the one or two sentences you must read in a long idea or reply, and the Discussion
  and the report draw them highlighted, as your terminal does. Councils started before this update have no marks.
- A council's report ends with two or three questions worth asking the panel next: where the experts still disagree,
  a condition nobody checked, or a view the panel was missing. They sit as chips under the newest message in the
  Discussion and under Ask next in the report; a click puts the question in the box, with `@` the expert it is for, to
  edit and send. Councils started before this update have none until you Summarize again.
- Typing `@` in New agent's Task box lists the project's files; ↑↓ and Enter (or a click) put `@path` in the task,
  and Esc closes the list without closing the dialog. <!-- try: new-agent -->
- Council Setup's Auto-generate button writes the topic, a question and the mode from what the seated agents were
  talking about. It asks before replacing text you already wrote.
- A table in a Markdown Preview or an agent's reply has a copy button on its corner when you point at it: it pastes
  into Sheets, Excel, Numbers, Notion or Docs as a table with real cells and a border round each, not as `| a | b |`
  text.
- Drop files or folders from Finder or Explorer onto the agent panel's Files tree to copy them into the folder under
  the pointer (onto a file: its folder; onto empty space: the project root). The originals stay where they are, and a
  name already taken becomes `name (1)`, `name (2)`…
- Translate keeps a history: with the box empty, the panel lists what you translated last, newest first. A click on a
  row translates it again, ☆ stars a word you want to learn (Starred lists only those, and they stay however long the
  history grows), and × removes a row. Speaker buttons read the text and the translation aloud in your system's voice.
  <!-- try: translate -->

### Changed

- A council's message box is more compact: Let them read files and the cost line share one row under it, and the
  channel's Top, Back and Latest buttons sit side by side with shorter labels.
- A council in the Agent sidebar now reads like a group chat in a chat list: two of its seats as overlapping circles
  (a green dot while one writes, a red one when a call failed), its title, and under it its state and how long ago
  its last message came.
- A council's message box now lines up with the messages above it instead of running the full width, and a message
  you send rises into the chat from the box.
- Once a brainstorm's Approve starts its run, the agent that ran the brainstorm goes to sleep 15 seconds after it
  records the run, freeing its RAM; Wake or any message brings it back. It stays awake when Sleep idle agents is off.
- A sleeping agent's side panel no longer offers a Transcript tab: its conversation already fills the terminal's place, and the tab comes back when it wakes.
- A run or council in a project's History names its kind on its second line, so its title lines up with the sessions'.
- Tables in agent messages, notes and councils wrap their cells to fit, instead of scrolling sideways.
- The must-read sentence highlighted in a message is yellow, so it shows on a blue bubble too.
- A council's seat filters are short, flat buttons instead of long coloured pills: a seat at work shows only its dot,
  and what it is doing is on hover.
- A brainstorming agent's Builder check and Judge rows fold into a small chip on its row once they have answered, with a
  mark per check; click the chip to show them again. They stay open while one is still reading or asks you.
- A brainstorm mockup's thumbnail opens the board full size when you click it, not only from its Open full size link.
- An ended council's × in the Agent tree now closes it instead of deleting it: it folds into its project's Closed
  councils, where Reopen brings it back (a retry or a reply reopens it too). Remove council… on its right-click menu
  still deletes one for good, into ~/.arc/trash, and `wsh council close` / `wsh council close --reopen` do the same.
- A brainstorm's boards now sit in a resizable right rail beside the question instead of small thumbnails in it: drag
  the rail wider and they lie side by side, each headed by its option and lit with it when you point at either, and a
  click opens a board large in the rail while the question stays on screen, with marking still there.
- A council's header fits on one line: the mode leads, a long question shortens to fit instead of pushing the status
  onto a second row, and Top, Latest and Back in its discussion glide to their place instead of jumping.
- New dialog: a session picked to resume is forgotten once the dialog has been closed for 30 seconds, not two minutes.
- A council message you send to several experts is answered by one of them first; the others read that answer and add
  only what their own angle brings, or show as "agrees" under it, instead of each opening with the same "you're right".
  It takes a little longer, one answer before the rest.
- A council follow-up that names a file or a path (`rail-apps.json`, `pkg/services/idle.go`) turns Let them read files
  on by itself and says which file it saw; one that names none answers from the discussion, which costs about a fifth.
  Flip the switch to choose for yourself. The experts answering a follow-up now also see the report, so "direction 2"
  in your question means the report's second one.
- A council's experts talk to each other as "you" (bạn) in their replies instead of calling out a role name ("Phương
  pháp ơi").
- The New dialog opens in its Task box, now at the top above the columns: type what the agent should do and press Enter
  to start it (Shift+Enter for a new line). Alt+1–9 picks another agent without leaving the box; a run opens in its
  Goal the same way. <!-- try: new-agent -->
- A file open in an agent's File tab updates by itself when it changes on disk, as an agent edits it, and Preview and
  Source keep your place. Before, only a background task's Live output did.
- A project folder in the Agent sidebar folds from its folder icon as well as its chevron; a click on its name still
  opens the project's Overview.
- A council's chat shows when each message came as the time of day (`14:32`); hover it for the date and how far into
  the council it came. Before, `1:16` was the time since the council started and read like a clock.
- The files a council message cites are a small chip each, its lines after it (`huong_harness.md:65`), in place of a
  chip per line with the whole path; past two, the rest fold into `+N files`. Hover one for the path. A click opens
  Sources on the right: the cited lines lit, a line each side, the message's other files above, and Open in Code. Esc
  goes back to the thread.
- A council's report keeps its facts in a column beside it that stays in view as you scroll: the state and cost, an
  outline of the report (a click jumps to a part; the one you are reading is grey), each expert with its model and what
  it did, and the saved document. Click an expert to see only their ideas and replies in the Discussion, each reply
  naming the idea it is on; Show everyone brings the rest back. The header keeps only the title and its actions.
- A council reads at the size a brainstorm does: its report, Discussion, Setup and Sources step up a size, and the
  report's answer is set larger as the headline it is.
- A council's Discussion reads as a chat: each expert's ideas and replies sit in bubbles tinted their colour, and the
  avatars carry two letters (ĐV, KT) that tell apart seats whose names start alike. Your question sits on the right,
  folded to three lines with its limits as chips. The seats at the top are filters, each with how many messages it
  wrote, and a thread slides in from the right. The report folds what you asked into a card that opens on the whole
  question and the limits you set.
- A council's experts write their ideas and replies like chat messages to you: short, friendly sentences with the point
  first, in place of dense report prose. Councils started before this update keep the old wording.
- A council's Discussion reads as a group chat: once a round is over, the experts' ideas take turns instead of coming
  as one expert's block after another, and every reply sits in the chat under a quote of the idea it answers, the
  replies to one idea together. An idea is its message alone, with no title over it; the thread still gathers each
  idea's replies.

### Fixed

- A reply you send in a council's thread or channel scrolls into view, wherever you had scrolled to, and a thread you
  are reading at its end keeps up with the seats' new replies instead of leaving them below the fold.
- Translate keeps working when Google turns it away ("429 Too Many Requests") or cannot be reached: on a Mac, Apple
  Translation answers on the device instead (macOS 26 or later, with the language pair downloaded in System Settings →
  General → Language & Region → Translation Languages; it adds no phonetics or word classes). After a 429, arcterm
  leaves Google alone for a few minutes instead of asking again on every edit, and the error says until when.
  <!-- try: translate -->
- The New project search no longer matches every folder when you type your user name: it reads paths from `~`, and
  lists the folders whose name matches before the ones that match only by path.
- A running task's mark in a run's graph sits back in the middle of its pulsing ring, and every task's mark lines up
  with its title again, instead of sitting a few pixels low.
- A brainstorm's Approve stays off while the run it started is still starting, with "The run is starting" beside it,
  so pressing it again in the minute before the agent records the run no longer starts the same run twice.
- A brainstorm's "What you handed over" list keeps its text readable: where each decision came from now sits under the
  text instead of in a column of its own that squeezed it to one word a line.
- The counts beside the Agent panel's tabs scroll sideways with the mouse wheel when the panel is too narrow for them
  all, with a fade on the edge that hides some, instead of the last ones being cut off out of reach.
- A brainstorm whose design waits on you to confirm the agent's guesses now pulses its agent and says "confirm N
  decisions" in the tree, as an open question does, instead of reading "in progress".
- A run started from a brainstorm now shows in History by its feature ("Build …"), with its spec's file name on the
  line under it, instead of a title cut off halfway through the spec's full path.
- In a council, when you ask everyone something, the experts who answer after the first one no longer open with the
  same "Right, agreed…" and repeat its point: they add only what is new, or show as agreeing.
- A council an agent starts inside a project registered at a repo's subfolder (such as `apps/website`) now shows
  under that project in the Agent tree, instead of nowhere.
- A council expert whose answer breaks a line inside its JSON no longer fails with "invalid character '\n' in string
  literal": the answer is read as written.
- Resuming a conversation again while its tab is still loading says the agent is still starting, instead of "already
  open" over an empty terminal.
- Starting a run no longer fails over and over with "Selected route is unavailable" when the list of installed agents
  had not loaded: arcterm loads it again and starts the run on the project's route.
- On a brainstorm board opened large in the rail, `[` `]` and ← → step through its boards as on an agent's canvas, instead of
  switching to another surface or another agent. While any canvas is shown, ← → never jump to another agent: when its
  board is loading, unreachable or being marked they do nothing.
- A council's Summary failed panel has a close button; it comes back only when the summary fails again, and the
  Coordinator's Retry stays in the strip above.
- While the brainstorm judge weighs a question's approaches, an approach's facts open from a clear button set apart
  from the row, so reading them no longer risks answering by mistake, and Show all facts opens every approach's facts
  at once.
- A council's message box holds its one line level with the Send or Reply button, not low at the foot of the
  box.
- A finished council you left on its Discussion opens there again from its row in the Agent sidebar, instead of on
  the report; a council with a newer summary still opens on the report.
- A council's message box no longer shows a scrollbar over its hint while it holds one line.
- A council's chat, its open thread and its Summary keep your place: leaving for another council, the Summary, another
  agent or another surface and coming back lands where you were reading, not at the newest message or the top.
- In New agent, Tab from the Task box goes to the Project column, then the sessions, Cancel and Launch, and round to
  the box again. It no longer stops at + Flag, Worktree, Command or the Agent column: Alt+1–9 (Option on a Mac) picks
  the agent from the box.
- On a Mac, agents no longer show `?` with no model or title, and hook errors in every turn, when macOS has started
  killing arcterm's helper (`~/.arc/bin/wsh`): arcterm replaces a copy that no longer runs within seconds, mid-session
  too, not only when it opens.
- A heavy command a Claude agent runs in the background (a typecheck, a build) waits its turn in the Jobs queue like
  one it runs in the foreground. Before, it let go of its place at once, so two or three agents could each start a
  3 GB typecheck at the same time and push the Mac into swap.
- The Agent badge no longer counts a brainstorm's Judge and Builder check sessions as unread: their answer goes to the
  brainstorming agent, so the badge had a number no row in the tree showed.
- Images in a Markdown Preview (the File tab, Code) show: a figure on disk beside the file, PNG, SVG or any other,
  drew as `[img]` or an empty box with only its caption.
- On a Mac, a pinned app keeps the settings it saves in its page (a dark mode, filters) when arcterm restarts. Before,
  it opened with none of them each time, though the same app in a browser kept them.
- A sleeping agent's conversation, a finished run worker's, and one opened in Conversation History come back where you
  left off when you switch away and back, instead of jumping to the last message. One read to the end still opens at
  the end.
- A canvas's toolbar no longer draws its text on top of itself when you zoom in (Cmd +) or the pane is narrow: the
  "updated … ago" line gives way first, then the topic and the board tabs shorten with `…`, and the buttons stay
  whole.

## 0.15.19 — 2026-10-30

### Added

- **Who wrote this line**: the Code surface's Blame button (or `b`) opens a column beside the editor with each
  block's commit, its age and, when a run landed it, that run's goal. A click opens the run, or copies the sha.
- The Code surface's diff (`d`) now steps from `HEAD` to the branch base (everything this branch changed in the file)
  and then off; the diff header says which one you are looking at.
- A run's task reviewer is now shown every check a Claude worker loosened (a skipped or deleted test, a rewritten
  expected value, `--no-verify`) and must pass or fail each one; outside a run, Claude is told so it says so in its
  reply.
- **Live agents in a council, and a council that reads as a chat**: a council can seat your running claude and pi
  agents beside its role experts, each answering from its own session, and every answer waits for you as a draft to
  send to the others, edit or drop. The discussion of every council is now a chat: each idea is a message in a channel
  with a reply chip that opens its thread on the right, and j / k, Enter and Esc move over the ideas, open a thread
  and close it. <!-- big -->
- **Translate**: a button above Setup on the nav rail, or Ctrl+Shift+D (⌘⇧D on a Mac), opens a small panel beside the
  rail. Type or paste text and its translation shows below, from English to Vietnamese or any other pair (⇄ swaps them,
  and Detect language reads the source for you), with the phonetic and word classes for a single word. Nothing needs
  installing, and the text stays when you close the panel. <!-- try: translate -->
- A Markdown or HTML file's Preview in an agent's File tab has a Back to the top button in its header, beside the
  outline.
- A Claude agent with a large context (100k tokens or more) is compacted while its prompt cache is still warm: just
  before it sleeps, and, when it stays awake, once it has sat idle with 5 minutes of cache left. Waking it later reads
  the summary instead of re-reading the whole conversation at twice the input price. Sleep on such an agent compacts
  it first and puts it to sleep once the summary lands. Settings → Agents → Sleep idle agents turns it off or moves
  the threshold.
- Right-clicking a council in the Agent tree offers Copy id, a running council's too, so `wsh council show <id>` and
  the other council commands no longer need the id typed out.
- A brainstorm question says over its answers whether you pick one or more. When the answers can be combined, each row
  has a tick box: tick several and Send gives them to the agent together, while clicking a row still sends it alone.
  Every approach in the judge's list now has its letter, the fifth and later ones included.
- Read back a whole conversation beside the terminal: the Transcript tab on the agent's panel (Ctrl+Shift+F, ⌘⇧F on a
  Mac, from anywhere on Agent) draws it as the sleeping view does, loads the earlier part as you scroll up, and keeps up
  with what the agent writes while you read. Its Compactions button steps back through each compaction, so what a
  compaction dropped from the terminal can be read again. Esc returns to the terminal.
- A project's Overview has a Branches card: the newest commits of every branch drawn over the commit graph, with your
  uncommitted changes on top.

### Changed

- A plan review's first round runs two independent reviewers instead of five, for about the same findings at a
  lower cost, and engine sessions use a 5-minute prompt cache instead of an hour.
- A run started with `wsh runs start` from inside a linked worktree branches from that worktree and lands back into
  it, instead of the main checkout.
- Motion: the palette's scope underline slides between tabs, a DAG task settles when it finishes, live timeline rows
  fade in, Jarvis's reply shows a flow bar while it thinks (and can be dismissed), and a failed copy now reads
  "Copy failed".
- Brainstorm part rows are roomier, and the question and working views sit a third of the way down the pane.
- arcterm's log (`waveapp.log`) is about 98% smaller: routine connection and call lines are gone, errors stay.
- Close the brainstorm, once its run has merged, now also ends the agent that brainstormed it (unless it is still at
  work), and keeps the design canvas in the Canvas gallery instead of deleting it.
- A project's Overview fills the centre pane: Now and the Branches card sit in a column beside History, which loads
  more sessions as you scroll.
- A click on a project's folder in the Agent sidebar opens its Overview; the chevron before it folds and unfolds the
  folder.
- When an agent offers you options that differ in UI, in a brainstorm or a plain chat, it draws each one as its own
  board on a canvas beside its terminal (Option A, Option B…) instead of ASCII boxes, and asks first before drawing
  a mockup only a few lines tall. In a brainstorm the boards sit beside the question in the options' order; after you
  pick, the boards you passed over move out of the canvas into an `unchosen/` folder, so a run only builds the one you
  chose.
- In a float, the Translate tab shows the Translate panel over the terminal (Ctrl+Shift+D opens it there too) instead of
  opening translate-shell, so it works without installing anything. A translate-shell terminal opened from Setup →
  Tools is an ordinary tab in the float.
- Start run in the New dialog no longer holds the dialog on "Starting…" while the run is created: the dialog closes at
  once and the run shows as a Starting row in its project's folder in the Agent tree until its lead takes its place.
  The row's × cancels it; a start that fails stays as a Failed row with Try again and Dismiss.
- A project's Overview shows a year of activity as a calendar in your theme's colour, and its History lists each
  session with the runs and councils it started under it. The Run and Council buttons are gone from its header: an
  agent session starts those.
- A council in a project Overview's History is named as in the Agent tree, and a click unfolds it in place (its
  question, answer and top directions) instead of leaving the Overview: Open council takes you to it.
- The Token burn card lists each subagent an agent wants to start, with the model it will run on and its task. A
  subagent given no model says so and names the one it falls back to: this session's (an Explore with no model runs
  on Opus when the session does). The estimate now says it comes from finished subagents.
- The Token burn card (and an Antigravity question that holds its agent) always pops up as a dialog, over the agent's
  own terminal too, instead of sitting above the terminal. Later hides it and leaves a one-line strip above the
  terminal whose Answer brings it back.
- The Token burn card's "about" figure is what a subagent of that type usually costs (the median), about a third of
  the average it showed before, which a few very big subagents pulled up; the share of the 5-hour window and the 10%
  check still go by the average.
- Jarvis's Waiting on you opens the rows past its first three with "+2 more" (the count it hides) and folds them with
  "Show less", as the other regions do, instead of "Show all 5", which read like a cap of five.
- The how-to hint at the top of a brainstorm is one slim row instead of a four-line card, so the question sits higher.
- The New dialog is quieter: a past session is one line (its title and how long ago), the command folds under
  Command ›, and Project lists names only (the folder is in the tooltip). <!-- try: new-agent -->
- A council review reads like a brainstorm: at most three directions, each with a first step, and the rest under Also
  raised, one line each, with wording-only fixes kept out of the top three. A review used to list every direction as a
  long paragraph.

### Fixed

- A run that ended while its DAG was blocked or finalizing no longer leaves that DAG stuck (and retrying every 30
  seconds).
- The cache-miss notice no longer covers a survey above the prompt.
- A run held because the checkout was in the middle of a merge, rebase or cherry-pick now lands by itself once
  that operation is finished or aborted, instead of waiting for you to land it by hand.
- A run's lead or worker you open for the first time after it has been working no longer shows its terminal
  garbled, two frames of different widths over each other. Its output now replays at the size it was drawn at.
- While the brainstorm judge weighs a question's approaches, an approach's "N facts" opens the facts under its row.
  Before, only the count showed, and clicking the row sent the approach as your answer.
- A run's route takes a pi model from a provider whose own ids carry an org, such as
  `river/deepseek-ai/DeepSeek-V4.1-Flash`. Before, the route was refused as the wrong namespace.
- In Jarvis, opening an initiative's panel no longer shades every agent row under Runs as if it were the one open.
- A message typed under a sleeping agent stays in its box while the agent wakes, even if you open another agent and
  come back. Before, the box came back empty, so the message read as lost, though it still reached the agent.
- Vietnamese in the Hack and Fira Code fonts no longer breaks apart: letters such as ả, ị and ở drew with a gap after
  them ("ả nh"), in monospace labels and in the terminal. They now come from JetBrains Mono at the same width.
- Closing a brainstorming agent closes its builder check and its judge with it. Before, they kept reading in tabs of
  their own, and stayed in the Agent tree after the agent was gone.
- A brainstorm's earlier judge or builder check no longer turns up as a separate session in the Agent tree when the
  agent asks for a new one: the earlier one's tab closes as the new one starts.
- A brainstorm whose agent was put to sleep keeps showing the brainstorm instead of "exited with code 1 · Resume in a
  new agent": Wake above it brings the same agent back, and answering in the pane wakes it with your answer.
- An agent's Files tab lists the files of a folder that is not a git repository, as Code does, leaving out
  node_modules, build output and dot-folders. Before, the files flashed up and gave way to a "Not a git repository"
  note.
- A canvas board no longer flickers between two sizes (86% and 87%) when the pane's width shifts by a few pixels: the
  board shrinks at once when the pane narrows, and grows again only once it widens by more than a little.
- The summary under a Compacted divider reads as formatted markdown from its first section. Before, its opening ran
  into one raw block with the `<system-reminder>` tags showing, and it ended with Claude Code's instructions to the
  model.

## 0.15.18 — 2026-10-27

### Added

- Brainstorm mode: an agent's brainstorm opens beside its terminal, one question at a time, with a blind judge for
  approach questions and a builder check before you approve the run. Ask an agent to brainstorm a feature and its
  Brainstorm switch appears; Approve opens New run with the design attached. <!-- try: new-agent --> <!-- big -->
  <!-- shot: 0.15.18-brainstorm.webp -->
- A file an agent names without its folder ("It's in docs/slide/ as Deck.pptx") is a link again: Ctrl+click finds
  it in a folder named on the lines around it.
- A deck, a sheet or a video an agent links to opens: the File panel, which shows only text, PDFs and images, now
  offers Open (in PowerPoint, Excel or the file's own app) and Show in Explorer instead of a dead end.
- Remove a council you are done with: hover its row in the Agent tree and click ×, right-click it, or click Remove in
  its header. A council that is running or waits on you has to be stopped first; the document it saved stays.
- Right-click a project's folder in the Agent tree and pick Open overview: one page with what in the project waits on
  you, what is running in it, and buttons to start an agent, a terminal, a run or a council there.
- Right-click an app in the Agent tree and pick Hide (Stop and hide while it runs) to take its row out of the tree;
  it comes back when it starts again, and Setup → Tools still lists it.
- **Brainstorm**: a council has a second mode beside Review. Ask it about a problem or a goal and its experts offer
  ideas, build on each other's and keep the wild ones aside; the report ranks up to three ideas worth trying, each with
  a first step. arcterm picks the mode from your question, and the chip in New council flips it. <!-- try: new-council --> <!-- big -->
  <!-- shot: 0.15.18-council-brainstorm.webp -->
- Every finished council is saved in its project as `docs/council/<date>-<feature>.md` with its whole discussion, and
  the report shows the path and opens the file.
- An agent starts a council when the conversation holds a real open question (two directions weighed and neither won,
  a spec or plan just written), and at once when you ask for one; it sums the report up in the chat when the council
  ends.
- A finished council's report asks "Was this useful?" with Useful and Not really; the answer can be changed later,
  and the council benchmark counts it beside its own scores.
- `wsh council bench` runs the council benchmark: each case with a solo agent and with a council, one at a time, and a
  judge scores every report against the case's key. It prices the plan and asks the Token burn card once before it
  starts; `wsh council bench results` prints the scores per version of the council's prompts and models, and
  `wsh council bench stop` ends a run early. What it runs never shows in the app or in the project.

### Changed

- Ideas are gone, since Brainstorm mode replaces them: an agent's rail has no Ideas count or section, selecting text in
  a terminal no longer offers **Add as idea** (`Ctrl+Shift+I` does nothing), `wsh idea` and the `/idea` command are
  removed, and a council keeps its directions in its report rather than adding them to Ideas. The idea files already
  saved stay on disk, unread.
- A project's Overview has a History column beside what needs you: its sessions, councils and runs of the last 7
  days, searchable with /, and the agents that finished a turn you have not read. Running now lists the project's
  runs, their workers counted as the Agent tree counts them, and three or more items of one kind in Needs you fold
  into one row.
- An agent's right-click menu has **Copy id** in place of Copy @mention: it copies the bare id, so pasting it to tell
  an agent about another one keeps the message with the agent you typed to, where a leading `@id` sent it away. Drag
  an agent onto a pane holding Alt still types its `@` token to message it.
- A council that ends shows a toast and an unread dot on its row, and one waiting on you has an item in Needs you that
  opens it.
- New council moved from every project's folder in the Agent tree to the New dialog: pick **Council** and a project,
  then Set up council. A project lists Councils only once it has one.
- A council reads shorter: its answer is one plain sentence and its summary a few, both in the language you asked in;
  each proposal keeps to a few sentences, and an expert who revises one says in a line what changed instead of
  repeating the whole new argument.
- A row in Needs you unfolds when you click its text: a run to confirm lists each thing it left unverified, so you
  know what to check before Accept.
- A finished council opens on its answer: one sentence first, then the directions.
- The council speaks in plain words (Agrees, Has doubts, Is against it) and ranks ideas by each expert's top three
  picks; an expert who agrees without a comment shows as a reaction under the idea, not as a reply.
- New council is one box: write what to review, and the options sit under it.
- A running council reads as a group chat: a bar for the step it is on, a chip for each expert with what it is doing
  now, and every idea and reply as a message in the order it came, with Reply on each expert's message.
- One council runs at a time across all projects. A council started while another runs shows in the Agent tree as
  Queued, can be removed from the queue, and starts when the running one ends or waits on you.

### Fixed

- A sleeping agent that a run's message (or yours) woke no longer stays shown as asleep when it took more than a few
  seconds to resume: its row and its terminal show it awake. One already stuck that way comes back with Wake, or with
  a message from its composer, without restarting it.
- While a sleeping agent wakes, what would cut the wake short is off until it is back: Close, the header's … menu,
  Send and Wake everywhere else, and Close agent in its row's menu.

## 0.15.17 — 2026-10-21

### Added

- **Council**: ask a panel of expert agents to review a feature. They propose, argue in a thread you can join, and
  Summarize ranks the directions with a matrix of who stood where. <!-- try: new-council --> <!-- big -->
- The Agent panel has a Changes tab beside Overview and Files: the agent's whole Files changed list, not only its
  first eight files, with the Session / Branch switch and View diff; a file opens on its Diff. It says which branch
  and worktree the list is measured in, lists that range's commits over their graph with what is not committed yet on
  top, commits ticked files without leaving the agent, and reads git again when the agent finishes a turn, when you
  open it and when you come back to the window.
- Servers: a server started outside arcterm whose output goes to a file (a redirect, or a task a Claude session that
  has ended ran in the background) now opens that file as its live Log. A server with no owner also has
  Restart in arcterm, which stops it and runs it again in a terminal in its folder, so you can see its output from then on.
- A pinned app's page shows a thin line along its top while it loads, after opening it, Home or Reload, with the page
  it had staying in view meanwhile.
- arcterm's Ctrl and Alt shortcuts (the palette, Ctrl+Tab, a surface's keys) work while you are clicked into a pinned
  app's page; the page keeps its own copy, paste, select all and undo.

### Changed

- A split shows in the Agent sidebar as one row: its agents and terminals leave their places in the folder and sit
  together, laid out as on screen, with the split on screen framed. Every project's saved split keeps its row, so a
  click on one of its cells brings that split back; the × on a cell takes it out of the split.
- The Servers popover shows each server's Log button all the time, not only on hover; a server started outside
  arcterm shows it faded, and its tooltip says why there is no log to open.
- Each project keeps its own split in Agent: choosing an agent or terminal of another project shows that project's
  split, and coming back finds the first one as you left it. Open in split and the header's Split menu offer only the
  project's own agents and terminals; terminals that name no project split among themselves. A split arranged before
  this update is not kept.
- The Agent panel's Files tab is as wide as Overview and Changes, fixed; only an open file's tab can be dragged wider.
- Claude highlights the must-read sentences in every long reply, a report of what it did or a list included: what
  changed, any caveat, and any decision left to you, not only the caveat.
- When the rest of a reply dims around its highlighted sentences, the bold words that open a list item or a paragraph
  stay bright, as headings do, so the reply keeps its outline.
- A run's land no longer holds on your uncommitted edits to a file your project lists in `.arc/union-merge` (such as
  `CHANGELOG.md`): when they sit apart from the run's changes, or only add lines beside its own, the land merges and
  puts your edits back on top, still uncommitted.

### Fixed

- Dropping an agent or terminal on a split cell's top or bottom edge stacks it there, as the drop preview shows;
  before, two cells always sat side by side whichever edge you dropped on. A drop splits the cell under it, so a cell
  beside another offers only its top and bottom edges, and closing a cell lets its neighbour fill the space.
- Text in a split no longer turns into wrong characters when a pane opens beside it or you click from one pane to the
  other (a `claude` or `codex` running in a terminal showed it most).
- Sentences Claude highlights below a table in its reply now show highlighted; before, every one after the table
  stayed plain.
- Updating arcterm now always updates the `wsh` its agents run; before, an agent session left running across the
  update could keep them on the old one, so newer commands such as `wsh detach` were missing.
- The mouse's Back and Forward buttons no longer go back in another app's page, out of sight, or in one whose app had
  stopped, which then showed an error: they now do nothing. The Back and Forward buttons in an app's header still go
  back and forward in its page.
- A folder's file tree (the Agent panel's Files tab, the Code surface) shows at once: the files git listed last time
  show while it reads the folder again, and a folder never listed before shows its top level from the disk meanwhile.
  Before, the tree sat on a placeholder for as long as git took, over ten seconds on a busy machine.
- An agent arcterm brought back after a restart no longer goes missing from the Agent tree when it was slow to load:
  resuming its conversation said it was already open and went nowhere. It now shows once it loads.

## 0.15.16 — 2026-10-21

### Added

- `wsh detach <command>` starts a dev server, database or watcher that keeps running when its terminal closes and
  when arcterm quits or is reinstalled; it prints the pid, a log file and the command that stops it, and agents use it
  for the servers they leave running.
- `wsh memory` runs a memory check from a shell and applies or keeps what it proposes, as Setup → Memory does;
  while a project's memory index is over the budget it states (`Budget: N bytes`), the check proposes cuts to fit.
- arcterm now looks after your pinned apps' servers: it gives each a port, starts it when you open the app, restarts it when it crashes, and stops it a minute after you leave it, never while it is still working (a chat answer, a script it started). Setup → Tools shows each app's state with Stop, Restart, Keep running and its rail pin, and the footer's Servers names an app's server. Keep running starts it with arcterm and never stops it. <!-- big -->
- Pin up to three of your apps to the nav rail: each opens as its own full-width surface, with the same page you had in Agent. <!-- big -->
- A pinned app's page reloads where it is with `Ctrl`+`R` or `F5` pressed in it, or its new Reload button, as in a
  browser (Windows).
- Setup → Tools suggests the terminal tools it finds on your computer (htop, ncdu, tig, bottom and about 20 more)
  under **Found on this machine**: **Add** puts one in the library and in Open a tool, the cross hides it. Mole (`mo`),
  the disk cleaner and app uninstaller, joins the library's System tools.
- Diff → Review shows a changed image (PNG, JPG, GIF, WebP) as its before and after side by side, with each one's
  pixel size and file size, where it used to say "Binary file — no text to show". <!-- big -->
- Pinned apps: give a tool of yours a **Page** (`http://127.0.0.1:<port>`) and a **Folder** in Setup → Tools, and
  opening it runs its command, waits for the page and shows it right in arcterm, in place of its terminal. Page and Log
  switch between the page and the server's output, with Back, Forward, Home, Open in the browser and Stop beside
  them. A page already up is shown without starting anything, and closing it then leaves that server running. The app
  sits in the sidebar under the project its folder is in, or Home, and nothing runs until you open it. No need to
  remember the command or the port: pick the folder and the form offers the scripts that run a server, each with the
  port read from its code, or press **Pin as app** on a server already running in the Servers list.
  <!-- try: open-tool -->
  <!-- big --> <!-- shot: 0.15.16-pinned-apps.webp -->
- An agent waiting on another agent sits under it in the sidebar, on a tree guide, and goes back to its place when
  the wait ends; when the two are in different projects its row says whom it waits on instead. Agents wait with the
  new `wsh agents wait <tab>`, which returns once that agent stops working; a loop that watches another agent's tab
  counts too.
- The agent panel opens several files at once, each in a tab of its own (up to 5): the files you open from Files,
  Files changed or a path no longer replace each other, and a link followed inside a file keeps Back and Forward in
  its tab. On Overview and Files the tabs fold into one icon with how many are open.
- The Office's music is a music-box Spider-Man theme in place of the day and night tunes, crunched as a Game Boy
  Advance would play it and picking up where it stopped when you come back. A file at `~/.arc/office-music.mp3`
  plays instead.
- **New project** finds folders Claude Code never ran in: type, and under the Claude Code list a **Found on disk**
  section shows the projects (a git repo, or a folder with a `package.json`, `pom.xml`, `pyproject.toml`…) in and near
  the folders your projects sit in, each with what it is and when it last changed.
- Settings → Storage has a **Package caches** card: what npm, Go, Cargo, Homebrew and the like downloaded or built
  once, each with its own Remove, which the next install or build fetches again.
- Markdown draws `==text==` highlighted, as Obsidian does: in a file's Preview in the agent panel and on Code, and in
  its Source view, where the `==` marks stay but fade. Ask Claude to highlight a markdown file and it writes the marks
  into that file instead of printing the file in its reply.
- Right-click a file or folder in Code's tree or the agent panel's Files, an open file's path or its tab, for **Copy
  Relative Path**, **Copy Absolute Path** and **Reveal in Finder** (Show in Explorer on Windows).

### Changed

- A run's lead asks shorter questions: one decision per question, two lines at most, with several decisions
  as separate questions in one ask instead of one long paragraph.
- A plan's `**Depends on:**` reference between two tasks whose `**Files:**` lines share no path must say why in
  parentheses (`Task 1 (uses the rows it adds)`): submit refuses a bare one, so a needless edge no longer makes a
  task wait for another.
- A terminal's header no longer spells out "Ctrl Tab back to …": the bar is shorter, and `Ctrl`+`Tab` still goes
  back to the agent you were on.
- Folded into the bottom-right corner, your pet sits in the corner again, 24px in, instead of 96px up.
- Resume agents on a new Claude account lists them by project, with each run's lead and workers under the run, a
  checkbox for a whole project or run, and Select all; a long list scrolls instead of running off the screen.
- `Ctrl`+`R` and `F5` never reload the whole arcterm window any more (Windows): outside a terminal `Ctrl`+`R` redraws
  it, as `Cmd`+`R` does on a Mac, `Ctrl`+`Shift`+`R` redraws from inside one, and in a terminal `Ctrl`+`R` stays the
  shell's reverse search. **Reload the window** in the command palette reloads arcterm when you mean it.
- A pinned app's page stays where you left it, scroll and all, when you switch to another agent, its Log or another
  view and come back. A page out of sight for 10 minutes is let go and loads afresh next time; its server keeps
  running.
- The Brief's Runs kind and Initiatives project filters sit on a line of chips under their head, each with its
  count; past six projects they fold into one menu in the head.
- Claude Code lists arcterm's own skills as `arc:runs`, `arc:cockpit`, `arc:design`, `arc:initiatives`, `arc:notes`,
  `arc:doc-review`, `arc:ideas` and `arc:learn`, from the arc mod, with the rules you approved through `wsh learn`;
  other harnesses keep the plain names (`runs`, `cockpit`, …), and the old names (`cockpit-runs`, `cockpit-ui`,
  `design-local`, `effort-tracking`) go, keeping your rules.
- An orchestrator run's DAG opens a node's peek beside it on a click: the worker's session, its route, the
  description and the actions it needs; the final stage's node shows its steps there. The hover peek and the rails
  under the graph are gone, and every run, finished ones included, opens in the run sheet.
- Engine runs in a project with no Setup line and no `.arc/setup` link the main checkout's installed `node_modules`
  into each tree, so a task's tests run without an install.
- The tray's Storage card shows every drive on a PC with more than one, each with its free space and arcterm's share
  of it (worktrees and build output count on the drive they sit on), and leaves out virtual drives such as Google
  Drive's.
- Setup → Memory shows a change in a rail as wide as Skills' one, growing with the window, so its diff no longer
  wraps every few words.
- An agent whose turn ended while work it started still runs in the background no longer reads idle: its header and
  sidebar row say working while a command is at work, and waiting, on a slower pulse, while it only watches (a Monitor,
  a loop that checks and sleeps).
- Settings is sorted by what each setting changes: a Runs & limits page holds the run route, how many runs and heavy
  jobs go at once, keeping the Mac awake and when a costly spawn asks first; the pet's folding sits with Jarvis & Office;
  the vault with Storage & sync; About at the foot of the list. <!-- try: settings -->
- Settings → Storage's Build output also lists the repos agents worked in, not only your projects, says when an agent
  last worked in each and puts the longest unused first; a project's row opens onto each folder with its own Remove.
- **Work on** an initiative that has no project asks which project to start the agent in, and the initiative keeps
  it, instead of an error telling you to run `wsh effort project`.
- Plan to review in the agent's details rail shows a row's Accept, Rename and Drop only while the pointer is over it,
  so each proposed step's title gets the rail's full width.
- In the Office, **Open** in a desk's dialog box shows the full card in a game-framed panel on the right, and the office
  slides over when the panel would hide the desk; **Terminal** takes you to the agent's terminal, and `f` opens or shuts
  the panel.
- **Translate** translates into Vietnamese only, like Google Translate's English → Vietnamese: an English word shows
  its Vietnamese meanings instead of a whole English dictionary entry first. Type `:en` in it to translate into English.
  It answers short: the translation with a word's phonetics, then one line of meanings per word class (noun, verb…),
  where it used to print each meaning on two lines under headers and repeat what you typed.

### Fixed

- An agent you resume on a new Claude account after it stopped mid-turn (at a usage limit, say) carries on with its
  work, as one does after arcterm restarts; it used to wait at its prompt for you to type continue.
- Docker Desktop started by an agent keeps running when that agent is restarted (such as resuming it on another
  Claude account), its tab is closed, or arcterm quits or updates; it used to quit with the agent.
- A link that opens a new window (`target="_blank"`, `window.open`) in a pinned app's page or in the cockpit opens in
  your default browser; it did nothing. An app's Open in the browser button opens the page you are on, not its start
  page.
- An app that is starting counts the seconds it has waited for its page; it read 0 s the whole time.
- A file link in an agent or in Diff switches to Code at once, instead of after the repository's file list has
  loaded, which on a large repository looked as if the click did nothing.
- A running worker's row in the Agent tree shows how long it has run since it started; it read <1m for as long as
  the worker stayed busy.
- On Windows, a program you installed while arcterm was open now runs in the next terminal or agent you open, and
  Setup → Tools shows it installed, without restarting arcterm.
- A path from your home folder or through a dot folder, such as `~/.claude/usage-data/report.html`, is a link in a
  terminal and an agent's transcript: Ctrl+click opens it.
- A prompt you sent, in the live transcript and a past one, keeps its line breaks and shows its headings and code
  blocks, so an engine task's long prompt no longer reads as one wall of text; a long prompt shows its first lines,
  with Show more.
- Holding `Ctrl` in the Agent view no longer leaves a copy of **Redraw the terminal** in the bottom bar each time.
- A service whose program starts agents of its own (a dashboard that calls `claude -p`) is listed once in the Agent
  tree, as its service row, instead of a second time as an agent.
- In the New dialog, a click anywhere in the Command box puts the caret in it, not only a click on the text.
- Settings → Storage fills each card as soon as its scan is done, instead of reading Scanning… for minutes until
  build output and the package caches have been measured.
- A pinned app's Back and Forward step through that app's own pages (Windows); they did nothing, or moved a page you
  could not see.
- A run that fails to start while the machine is short on memory is cancelled, instead of staying "executing" with no
  agent in the sidebar.
- A context menu takes the arrow keys and Enter as soon as it opens, and the Brief's list no longer moves under it.
- An agent that left a dev server running in the background no longer reads as working once its turn ends, even
  when it started the server with `2>&1` or another redirection: its dot goes idle and a green server glyph beside it
  (with the ports, in the agent's header) says the server is still up. In the rail's Servers, such a server now reads
  `this agent` with its Log, instead of `already running`.
- Open on a plan to review whose agent has closed opens the initiative in Jarvis's Brief, on the proposed chunks
  with Accept all and Drop all, instead of its Activity sheet, which had no way to decide them.
- A stalled orchestrator task whose worker starts working again goes back to running, and a plan reviewer that sits
  at its prompt without a verdict is replaced after the short grace instead of 20 minutes.
- A button reached with Tab keeps Enter and Space: the Brief no longer opens the row under its cursor instead.
- A terminal's link tooltip says Ctrl on Windows, not Cmd.
- A terminal keeps showing its output when saving it to the scrollback store fails under load.
- An agent you let run a command from its permission prompt reads working again as soon as you answer, instead of
  asking until the command finished.
- An agent whose turn ended no longer reads as working with nothing running in the background: a background command
  arcterm refused before it started, or a command whose output only quoted one, kept the row's dot green and held its
  Close back.
- On a Mac, **Fold when you leave** folds behind any app that covers arcterm, not only Chrome: under an app whose window
  hid arcterm completely, the fold waited until you came back and then folded the window as you returned, so the Dock
  icon or `⌘Tab` showed Sprout instead of the cockpit.
- Settings → Storage shows a clean as it happens: Remove reads Removing… with a spinner until the folder is
  gone, the card's own button reads Cleaning…, and the row leaves as soon as the clean ends instead of after the rescan.
- Skim highlights every sentence Claude marks in a reply, not only the first four: the fifth on no longer draws as
  plain text, nor dims with the rest. A reply marked through most of its length draws in full instead of dimmed.
- A Claude agent watching something with a Monitor counts as having background work: its details list the Monitor,
  and it is neither put to sleep nor offered Close until the Monitor ends.
- An HTML page in Code or the agent panel's File tab opens where you left it after you switch to another surface or
  file and come back, or an agent rewrites it, instead of jumping back to the top.
- Resting the pointer on an HTML or PDF preview no longer hangs a chip with the file's path over the path bar.
- A tooltip holding a long path wraps it inside its box instead of running the path out past the edge.
- In the agent panel's File tab only the path itself is the copy button: the empty space beside it no longer turns
  grey or pops the full path up over the top of the document.
- An image opened in Code or the File tab now shows in the installed app, instead of "Cannot show this image".
- The output of a run's Verify, Check and Final steps no longer shows boxes and stray `[24m` codes where a tool
  printed colors: the color codes are dropped, so the text reads as plain lines.
- The t> mark in the Mac menu bar sits level with the memory beside it, its middle on the text's middle, instead of
  hanging below the text.
- The menu bar icon opens its popover again after arcterm let the popover go at critical memory pressure; one such
  time left every click opening nothing until arcterm restarted.
- In a float, the agent tabs no longer slide over the Translate button or under the usage: a narrow float shows as many
  tabs as fit and puts the rest under "+N".
- **New project**'s Claude Code list shows only projects: `/`, your home folder and the orchestrator's run worktrees
  are gone, and a session begun in a repo's subfolder counts for the repo.

## 0.15.15 — 2026-10-17

### Added

- **Note and Translate in Float**: the strip under a float's terminal has a **Note** tab, one markdown note that saves
  itself as you type (with Preview), and a **Translate** tab that opens translate-shell, its prompt showing the
  language it translates into, with `↑` recalling past lookups. `Cmd`+`Shift`+`N` floats the note.
  <!-- big -->
- Office sounds: chiptune jingles when a task finishes, a run lands or someone needs you, with optional footsteps and
  day and night music (`s` or the office menu's Mute sound mutes them). Settings → Appearance turns the jingles, the
  boss's sounds and the music on or off, and sets how loud they play.
- On a Mac, translate-shell is in the tool library (Setup → Tools), translating into English and Vietnamese.
- **Answer an agent's question from Telegram**: pair a bot in Settings → General → Notifications, then tap an option
  or reply in your own words. <!-- big --> <!-- shot: 0.15.15-telegram.webp -->
- **Your pet is the Office's boss**: in the Cockpit's Office you walk around as Sprout, the Minion, or Spider-Man, who
  swings in through a window and turns into Peter Parker in a shirt and tie. Its speech bubble and the condition panel
  open over it, and the footer pet comes back when you leave. <!-- big --> <!-- shot: 0.15.15-office-boss.webp -->
- The memory free shows beside arcterm's menu bar icon on a Mac (`4 · 1.1 GB`), and in the tray icon's tooltip on
  Windows. Settings → General → Window turns it off.
- Find in a file the agent panel opens: `Cmd`+`F` in a markdown Preview opens a find bar that marks every match and
  steps through them with `Enter`; in Source and Diff it opens the editor's find from anywhere in the tab.

### Changed

- The menu bar popover's Memory and CPU cards are one line each ("1.2 GB free of 16 GB", "Load: 38%"), and Memory
  shows the swap in use. CPU shows the right load the moment it opens, instead of 0% or the figure from the last
  time you opened it.
- On a Mac, a float's title bar ends in a − in place of the button with your pet's name: it folds the float into the
  pet, and a right-click picks the corner it folds to.
- Folded into the bottom-right corner, your pet sits higher, clear of the chat or help button a page keeps there
  (Messenger's, for one).
- Telegram connects only while an agent's question is open, and only when you allow it: for a while (1h, 2h, 4h or
  your own), on a schedule such as office hours, or always.
- **Background tucked away in the Office**: the Backgrounded and Background lists no longer sit under the building,
  so the office fills the Cockpit. The office menu (`m`) lists **Background** with how many agents are there; pick
  it to show both lists under the office, and **Hide background** to tuck them away again. Cards still shows them.
  <!-- big --> <!-- shot: 0.15.15-office-background.webp -->
- The Office's music and jingles fade out instead of cutting off when you leave the Office, switch away from the
  window, or mute.
- The Office's boss turns the way it walks again: its back going up, its side going left or right, its front going
  down, and it stays turned when it stops.
- The Office's boss walks faster, and runs while you hold `Shift` with the arrows.
- `Space` is the Office's action key: it talks at a desk, picks the ▶ item in a dialog box, rides the lift and puts a
  carried room down. `Enter` still works.
- The Office's boss is as tall as the people working there; it was drawn smaller than them.
- The Office's notice board opens when nothing waits on you too: walk up and press `Space`, click it, or pick Notice
  board in the office menu, and it says nothing is waiting.
- The Office's sounds are softer: the shrill top of the chiptune is filtered off and the whole mix is a little quieter.
- An Office dialog box's menu drops Terminal, which did what Open does, offers Diff to open the agent's changed files
  while its box shows them, and calls Background "Send to background".
- An Office dialog box no longer shows a key beside the item under the ▶: as in a game, ↑ ↓ move the ▶ and `Space`
  or `Enter` picks. The letter and number keys still work.
- The agent header no longer shows a bare `i` key beside the initiative; `i` still opens it, and the link's tooltip
  says so.
- The system notification for an agent that needs you no longer plays a sound; the Dock icon still bounces.
- With the menu bar icon on (the tray icon on Windows), closing arcterm's window hides it instead of quitting: your
  agents keep running and the icon keeps showing the memory free. The popover's Open arcterm, or the Dock icon, brings
  the window back; Quit (`⌘Q`) still quits.
- The Resume list and Conversation History load older sessions as you scroll, instead of stopping at the newest 50 or 100. <!-- try: go:history -->
- Typing in the Resume list finds any session of that project still on disk. <!-- try: new-agent -->
- Claude Code now keeps conversations 90 days instead of 30, unless you set `cleanupPeriodDays` yourself.

### Fixed

- On a Mac, closing the menu bar popover no longer crashes arcterm.
- On macOS 27 the menu bar icon looks pressed while its popover is open; it only did on earlier macOS.
- On a Mac, arcterm folded into Sprout over a full-screen app comes back where you can see it: the Dock icon, `⌘Tab` or
  a double-click on Sprout takes the screen to arcterm's desktop instead of leaving it on the full-screen app.
- A conversation no longer ends up open in two tabs after arcterm restarts: resuming it right after a restart goes to
  the tab already running it, a restart brings back one tab per conversation, and a sleeping copy says which tab has
  it open instead of waking beside it.
- In a Claude reply with highlighted sentences, a command for you to type (`! task install`) is highlighted too,
  with the sentence saying what it will do, instead of fading with the rest of the explanation.
- A Claude agent's heavy commands (a build, the typecheck, a whole test suite) wait their turn in the job queue
  again, so two agents no longer run the typecheck at once and push a small Mac deep into swap.
- The menu bar popover opens at once instead of after a half-second to two-second wait: it loads while the pointer
  reaches the icon and stays ready between opens. At critical memory pressure it gives its memory back and loads
  again on the next open.
- The app no longer scrolls as a whole: the window stays put instead of sliding up out of view, or bouncing under a
  trackpad fling on macOS.
- A new terminal (New → Terminal, or the Diff panel's Open a terminal here) opens in the centre with the cursor in it,
  as a new agent does, instead of waiting in the sidebar to be clicked.
- The keys the Office menu (`m`) shows beside its items, such as `s` or `j`, now work while the menu is open: the
  menu shuts and the key does its job. Before, only ↑ ↓ and `Space` did anything there.
- The Office opens straight onto the office when no agent is running: no grey card placeholders while it loads, and
  no "No agents running" panel over the rooms. The Cards view keeps both.
- The Office's boss stops with its whole body against a wall, instead of walking half through it into the next room or
  with its head over the top of the building.
- In the Office the coffee machine, the plants and the notice board hide the boss and anyone walking behind them,
  instead of the boss being drawn on top of them.
- In the Office the boss walks right up to an empty seat on the sofa, instead of stopping a step short of it as if
  someone sat there.
- A click in the Office, or a jump to a desk, walks the boss round the desks, tables and the sofa instead of through
  them, and so do the people walking to the lounge.
- The plant in an Office room no longer stands in its doorway, where it stopped the boss walking in: it now stands at
  the end of the first desk row, under the door.
- Highlighted sentences in Claude's replies now show on Team accounts too. Claude Code's security plugin there kept
  the instructions out of the system prompt, so Claude never marked anything; they now ride with your prompt instead.
- `Esc` in the Office stays in the Office: it only steps back, and no longer reaches the window behind it, where on a
  Mac it could take arcterm out of full screen.
- The menu bar icon looks pressed while its popover is open, as a menu's does, and the popover fades in when it opens
  instead of popping up.
- On a Mac, clicking arcterm's menu bar icon, with either button, opens the popover with memory, CPU and what waits on
  you, instead of only Open / Quit, and the icon is the size of the icons beside it.
- Disk sizes read as Finder and System Settings read them: a 245 GB drive shows 245 GB in the menu bar popover and
  Settings → Storage, not 228 GB. Memory keeps the units Activity Monitor uses.
- On a Mac, closing an agent or a terminal also stops what it left running in the background (a daemon such as
  codex's app-server, a `nohup` server), so those no longer hold memory after it is gone. A sleeping agent keeps them,
  and a tmux or screen server started in it stays.

## 0.15.14 — 2026-10-16

### Added

- **The run queue in Jarvis**: a plan queued with `--after` sits in the Brief's Runs right under the run it waits on
  (a chain nests one level per link), a plan waiting for room at the end. Click one for what it waits on, its plan
  and route, and Start now, Run next or Remove; a run started from the queue says what it was queued after.
- **Initiatives by project**: the Brief's Initiatives head has a project filter (all, each project, no project) when
  the initiatives name more than one; it narrows before the list is cut, and the paused count and archived ones follow
  it.
- **Stop a background command**: a Claude agent's running background command (a hung build, a dev server it left
  behind) has a Stop beside it in the agent rail's Background tasks; two clicks end it and what it started. Windows.
- The Office has a notice board in the hall: what needs you waits there as pinned slips, and ↵ at the board pages
  through them with the same buttons the Cards view shows. The Office's "need you" count adds the board's slips to the
  agents that ask.
- **Memory hygiene**: Setup → Memory checks each project's Claude Code memory every week, or when you ask, and
  proposes changes with their evidence (files a memory names that are gone, a rule already in AGENTS.md, how often
  sessions open it): drop, merge, or move a shared memory into the project's own. Nothing changes until you accept a
  change, and an applied one can be undone for 30 days. <!-- big -->
- **Autonomous runs**: an orchestrator run's **Approvals** can be Autonomous (the New dialog, the profile, the run
  sheet, `wsh runs start --autonomous`). Its lead makes the calls it would otherwise ask you and records each one with
  why in its report; **Go autonomous** / **Ask me again** in the palette switch a run that is going.
- **A wider plan review**: round 1 runs four lens reviewers (spec coverage, task order and files, tests and commands,
  final coverage) beside the full review, and round 2 is one follow-up that checks only what the lead changed. The
  lens reviewers run on the new **Light reviewers** route, Sonnet unless you pick one.
- **Radar audits more kinds**: besides a fix's siblings it audits bugs a change introduced and hotspot files, sorts
  commits that have no `fix:` prefix (pick its model under Settings → Background AI → Commit classifier), and keeps
  git to a project that is a subfolder of its repository.
- arcterm in the menu bar (the tray on Windows): see memory, CPU and disk, free them up, run or skip a queued job, and open what waits on you, without bringing the window forward. <!-- big -->
- A Doc review lists the document's headings under Sections, beside the agent's ask: click one to jump there. The ask's
  items that lead to a section now show an arrow, and one the agent wrote short ("New in Go" for "What is new in Go")
  finds its section too.
- **Claude highlights what to read**: in a Claude session, a reply that explains something draws its 2–4 must-read
  sentences on a tinted ground and dims the rest (`/skim` turns the dimming off), and a brainstorm highlights only the
  question waiting on you, its options left bright. A copy, the transcript and Conversation History get the reply
  without the marks. In the fullscreen terminal, a question that scrolled out of view stays above the prompt until
  you answer. <!-- big -->
- **Resume a canvas's session**: a canvas opened from the Canvas gallery offers the session that drew it, beside its
  title: Resume puts that conversation back in a tab, or Jump goes to its agent if it is still running.
  <!-- try: go:canvases --> <!-- big --> <!-- shot: 0.15.14-canvas-resume.webp -->
- **The Mac stays awake while work runs**: while an agent is working, a run is going or a heavy job runs, the Mac no
  longer sleeps when left idle, so a run you walk away from keeps moving. The display still turns off, closing the lid
  still sleeps it, and on battery it lets go under 20%. Turn it off in Settings → Agents → Runs.

### Changed

- **The Office is now a building of floors**: you ride a lift between them. Each project is one room, its runs are
  meeting tables in it, and you arrange the rooms with g or by dragging.
- A plan queued behind another run reads **Queued · after** and the run's name in the Agent tree, so its row says it is queued even when
  the run's name is cut off.
- **The office lives in the Cockpit only**: Jarvis's Runs list no longer has an **office** chip, and Jarvis stays on
  the footer instead of taking a desk under the runs.
- **The Office plays like a pixel game**: ↵ at a desk opens a dialog box at the edge of the office with what the agent
  says, its question and its numbers, and a ▶ menu of what you can do there: ↑ ↓ pick, ↵ does it, Esc steps back, and
  Full card (f) shows the whole card. A run's room offers Open lead and Adjust, a worker's seat its task's own buttons.
  <!-- big -->
- **The Office fills the Cockpit**: its counts, Cards/Office, projects and Live only sit in a bar inside the office,
  the footer shows only `m menu` and the newest event, and `m` opens the office menu (Events shows the Events rail,
  which Office now hides).
- The Office view is drawn in pixel art: a bright office in work hours and a dim one after hours, people you can tell apart by their hair, the boss in a cap. It also draws with about 280 fewer page elements.
- **The Office's ⚡ reads as energy**: it shows what is left of Claude's 5-hour window, so 4 % used reads ⚡ 96 %, and
  it turns amber at 10 % left.
- **The Office walks lighter**: a step of the boss or a walker moves only that figure instead of redrawing it, so while
  they walk the Office takes about 10 % of a core, down from up to 19 %.
- **A calmer Ideas list**: each idea takes at most two lines, an open question reads brightest and a decision dimmest,
  and hovering one shows its whole text, turn and author beside the rail. Click an idea to pick it for Merge or Drop:
  the card itself lights up, with no checkbox. Only the topic under way stays open; the others fold, with a dot when
  they hold something new. Editing an idea, the kind you chose stands out from the other two.
- **Background tasks, newest first**: the agent rail lists the task started last at the top, so a running one no
  longer sits under the ones already done.
- **A clearer agent rail**: the session's context, spend and facts sit on their own tile, the list headers (Files
  changed, Servers…) read brighter, and a short rule sets the Overview and Files tabs apart from the counts after them.
- **Rail lists carry their icons**: each list on the agent rail (Ideas, Files changed, Uploads, Servers, Background
  tasks…) leads with the same icon as its count in the strip above.
- **The Office offers a card instead of opening it**: when the boss stands at a desk, a ↵ over the person there
  offers its card, like a game's "press E"; press Enter or click it to open the card, and Esc to close it again.
  Walking with `j`/`k`, `n` or the arrows no longer opens cards by itself; a click on a desk still opens its card.
  The boss no longer walks onto a desk or the person at it, and the ↵ shows only while it stands in front of a desk.
- **A bigger Office card**: ⤢ on the card's corner, or `f`, grows it to about half the office and most of its height,
  so a long answer reads without scrolling; the size you pick stays for the next card.
- **The session tile keeps to the session**: the agent rail no longer lists the project's AGENTS.md or CLAUDE.md under
  the session's facts; Setup → Project lists it, with every other file that shapes the agent. <!-- try: go:setup -->
- **Stop and Resume sit on the session tile**: the agent's state, its cache countdown and Resume or Stop moved from the
  foot of the agent rail into the session tile, under project · branch · model and over Compact and Clear.
- **The session's figures open the breakdown**: click the context line or the token bar on the session tile (a ⌄ at
  the bar's end) to see where the tokens and spend went; the separate Breakdown button is gone.
- **No empty context slot on a sleeping agent**: the spend now sits at the end of the token bar, and the context line
  shows only while the agent runs, so an agent asleep or one waiting for its first turn after a restart shows no blank
  row.

### Fixed

- **An initiative opened in the sheet no longer draws a dark band** behind its Notes' day header (`TODAY`).
- **A run's workers sit in their project's room in the office**, and under that project everywhere else, instead of a
  room named after their task ("1", "4").
- **A GPU reset no longer leaves a terminal white**: it switches to the plain renderer at once and goes back to WebGL
  two seconds later.
- **arcterm starts even when a window opens before its server**: boot no longer fails with "wavesrv did not report
  its ports".
- **A run stopped by an app restart carries on**: a quick run, or a lead that had not submitted its plan, resumes
  instead of waiting Blocked for you to press Resume.
- **Finished plan reviewers and final verifiers close**, instead of idling at their prompt until arcterm quits, and the
  worktree folders of finished runs are swept up.
- **A lead's wake is no longer held** by a tool hook that reported after its turn ended, or while you type an answer
  to its question.
- **A spec the run revised no longer holds its land.**
- **Settings → Storage sees the engine's trees**: Run worktrees now lists and cleans the trees runs leave in
  `arc-wt` (under your cache folder), not only the old `.waveterm/worktrees`. A tree whose run this app does not
  know, such as one the dev app and the installed arcterm share, is left to its own button.
- **Finished orchestrator runs show under their project again**: in the Agent sidebar's Conversations, a run whose
  lead and workers ran in arcterm's own tree folder (`arc-wt`) is filed under its project instead of under the tree's
  name, where the sidebar hid it.
- **A background command's log is never empty**: a Claude agent that starts a background command with its output
  redirected to a file (`task dev > dev.log`) is told to drop the redirect, since Claude Code already keeps that
  output in the file the Background tasks and Servers lists open.
- **"The Mac slept for…" counts the whole sleep**: it counts from when the Mac fell asleep, not from the last few
  seconds macOS woke it in the night for maintenance, so a night's sleep no longer reads as nine minutes. The pet now
  says it two minutes after the Mac wakes.
- **The boss walks around the lounge's furniture**: in the Office the boss no longer walks onto the sofa, the coffee
  machine or a plant; it stops in front of them, as it does at a desk.
- **The Office fills the Cockpit's height**: a quiet office no longer stops partway down with an empty strip below
  it; the last room stretches to the bottom. An agent coming in or leaving no longer makes the office blink.
- **arcterm's share of the RAM bar adds up when the Mac swaps**: the bar counts what arcterm and its agents hold in
  RAM now, so on a Mac short of memory it no longer fills the whole used part and shows other apps at 0 MB. What they
  come to with what macOS compressed or swapped out is named beside it, and the header shows the swap in use.
- **Canvas previews show, and work on a Mac**: the Canvas gallery's cards show the preview taken the first time you
  open a canvas (the installed app drew them blank before), a Mac now takes them, and Send captures the board there.
  They use the Screen Recording permission arcterm already has; without it Send says so.
- **An agent cut off by a restart carries on**: when arcterm quits, updates or crashes while a claude, pi, agy or
  codex agent is working, waiting on a permission or asking you something, it comes back with a note to pick up where
  it left off (and to ask again if it was waiting on you), instead of sitting at its prompt until you type "continue".
  An agent that had finished its turn comes back waiting, as before.
- **Sprout's bubble no longer hides your prompt**: it has a × to close it, and typing puts it away at once instead of
  covering the bottom of the terminal for several seconds. What it said stays unread on Sprout; ⌘J reads it back.
- **An agent's terminal fills its pane again**: a run's worker or lead opened after it started no longer stays
  drawn at 80×24 inside a larger pane when the Mac is short of RAM; the pane fits itself within two seconds, as
  Redraw did.
- **The Office card stays in the office**: the card beside a desk keeps to the office's height and scrolls, instead of
  running down the page with the agent's whole last answer; a finished card's age no longer runs into Review changes.
- **A run that finished while arcterm was out of touch reads finished**: when the window loses its connection to the
  backend for a while (folded, say) and a run moves on or lands meanwhile, the Agent tree catches up as soon as it
  reconnects, instead of showing the run working with a task stalled until the app restarts.

## 0.15.13 — 2026-10-15

### Added

- **The Cockpit as an office**: press `o`, or Office beside Live only, to see your agents as a floor plan: a room per
  project, a glass meeting room per run, idle agents in the lounge, the lights off where no one works. Walk the boss
  with the arrow keys; `n` shows the way to the next Needs you; the card of the desk you stand at opens beside it. Its
  cost shows in the RAM panel, and Settings → Appearance → Office turns the animation off. <!-- big -->
- **Ideas grouped by topic**: the agent names a topic for each line of a brainstorm, and the Ideas list on the agent's
  rail groups by it — open questions first, then each topic in the order it came up, then Other. A list with no
  topics reads Decided / Ideas / Open as before.
- **Correct or delete a memory in Setup → Project**: a Claude memory's panel has **Correct…**, which sends Claude one
  line saying what is wrong so Claude fixes the file itself (or copies the line when no Claude agent is open in that
  project), and **Delete**, which moves the memory to `~/.arc/trash` and drops its line from `MEMORY.md`.
  <!-- try: go:setup -->
- **Jarvis has an office too**: with the Runs list's **office** chip on, Jarvis leaves the footer for a desk of its own
  under the runs, beside a desk for every agent you started yourself. It keeps watch when something waits on you, works
  while your agents work, reads, listens to music or plays ball when all is quiet, and sleeps at night; with no agent
  around, a free desk opens a new one. Click Jarvis to open its panel, as on the footer.
  <!-- try: go:jarvis --> <!-- big -->

### Changed

- **The link between a session and its run is shorter**: under the session it is a small run chip on its second line
  (`0/7`, `queued #2`, `merged`, `2 runs`) instead of a line with the run's name, and the run's row shows a ↰ instead
  of `from <session>`. The names are in their tooltips, and a click still goes to the other.
- **⌘R redraws the terminal** on a Mac: garbled text in an agent or terminal pane repaints and the TUI draws
  itself again, as the header menu's Redraw does, from inside the terminal too.
- **A tidier Ideas list**: when a later decision replaces an earlier line, the agent drops or rewrites the old one, and
  it no longer records status (commits, estimates) as ideas, so the list shows where a brainstorm stands. Each line
  holds the gist in a few words, leaving the details to the spec, and the agent adds nothing when nothing new came up.
- **An idea's Edit and Drop buttons sit at its bottom right**, beside the turn line, so hovering a line no longer
  covers the end of its text.
- **Wider side panels in Setup**: the file panel on Setup → Project takes about half the window, and the skill panel on
  Setup → Skills grows too, so a file reads at a comfortable width.
- **Canvases is now the Canvas gallery**: the sidebar row, the gallery's title and the `Ctrl+G` `v` command use the new
  name. <!-- try: go:canvases -->
- **What's new** is livelier: a release's highlights show a picture of the feature, every note leads with a colored
  icon for what it is about, and your Jarvis pet tells the news in the corner.
- **Waiting on you is easier to read**: each row in Jarvis puts the title over a second line saying why it waits, where
  it is from and how long; the kind chip is amber only where an agent or a run waits on your answer (red when stuck,
  grey for a reminder); and the box no longer repeats the count its heading shows. <!-- try: go:jarvis -->

### Fixed

- **On macOS arcterm stays on its own Desktop**: switching to another Desktop no longer folds it into Sprout, and a
  folded Sprout stays on arcterm's Desktop, so opening it no longer moved arcterm to the Desktop you were on. Sprout
  still follows you over a full-screen app.
- **An answered question no longer leaves its agent stuck on asking**: a question's card could stay behind after you
  answered it (most often on a Claude Team or Enterprise account), hidden while the agent worked and back as "asking"
  (with a Waiting on you card) every time it finished a turn, until the app reloaded. An agent that finishes a turn
  now drops any card the server no longer holds.
- **A sleeping session never reads as asking**: a question card left behind on a session that has since gone to sleep
  no longer marks it "asking" in the sidebar, where it stood above the agent that really was waiting on you.
- **Heavy jobs no longer pile up on a Mac short of memory**: under yellow memory pressure the Jobs queue runs one
  heavy command at a time, where it used to let in another every minute (three typechecks on an 8 GB Mac swapped
  for a quarter of an hour), and while one is still starting up the next joins it only when the free RAM fits both.
- **Work on a due chunk turns into Go to agent** once the agent it started is open, on the Brief, the Needs you strip
  and Sprout's peek, so the row takes you back to that agent. An unverified run in Waiting on you no longer reads
  "blocked".
- **A Claude subagent asks once on the Token burn card**, not twice: the gate ran a second time for the same spawn
  under the tool's old name, Task, so a plain Allow brought the card straight back.
- **Three subagents started at once now ask on the Token burn card**: Claude starts each one as it writes it, a
  second or so apart, so the gate saw two and then one and never asked. Spawns within 10 seconds of each other now
  count together, and the third asks.
- **The Token burn card no longer asks about a subagent arcterm will refuse anyway**: once a session has started
  its 10 subagents, the spawn is refused with that reason at once, not after you allowed it. A subagent that arrives
  while the gate is still deciding on the ones before it is counted too, instead of slipping through with them.
- **Allow this turn lasts the whole turn**: a background subagent reporting back no longer ends it, or a Don't
  spawn, so the Token burn card no longer comes back before your next prompt.
- **A spawn after Don't spawn says why it was refused**: a subagent the agent tries later in the turn is told you
  chose Don't spawn earlier, not refused in the words of the card it never had (such as "run a workflow").

## 0.15.12 — 2026-10-14

### Added

- **Edit and create skills in Setup**: on Setup → Skills, **Edit** opens a vault skill's `SKILL.md` right in the side
  panel and **Save** copies it into every harness at once; **New skill** asks a name and a description, then opens the
  new skill to write. Skills that ship with arcterm stay read-only.
- **Canvases**: every mockup an agent drew lives on in Agent → Canvases, with a preview of each; open one to page
  through its boards, or Clean up to move the old ones to the trash. Agents no longer delete a canvas when its feature
  ships unless you turn that on in Settings → Storage. <!-- try: go:canvases --> <!-- big -->
  <!-- shot: 0.15.12-canvases.webp -->
- **Runs as an office**: in Jarvis, the Runs list's **office** chip draws each run as a pixel office floor under its
  row: the lead in a glass corner office and one person per task, typing, stuck, in review, carrying the merge, or
  raising a hand when they need you. Click a person to open their terminal.
- **Ideas on the agent's rail**: while you brainstorm, the agent lists what was decided, floated and left open, and you
  can add, edit, merge or drop ideas, or run the idea command in Claude to keep the idea just discussed. An Ideas count
  on the rail opens the list and shows a dot while some are new; an ended session in Conversation History shows its list
  too.
- **Keep a selection as an idea**: select text in an agent's terminal and press `Ctrl+Shift+I` (`Cmd+Shift+I` on a Mac),
  or click **Add as idea** beside the selection, to keep it in the agent's Ideas; the toast has Undo. With nothing
  selected, the same keys open the Ideas box.
- **Setup → Project**: one place to see what shapes Claude in a project: its CLAUDE.md or AGENTS.md, its memory
  grouped by type, its settings and hooks, its skills, agents and commands, and `.arc/setup`. Pick a file to read it
  beside the list. <!-- try: go:setup -->
- **Reopen an agent you just closed**: `Ctrl+Shift+T` (`Cmd+Shift+T` on a Mac) brings back the agent closed last, as a
  browser reopens a closed tab. Its conversation returns asleep, so it costs nothing until you wake it or send it a
  message. The last 5 closed agents are kept. <!-- try: reopen-agent -->
- **Agents learn your corrections**: agents now note how you correct them. When the same correction comes up in two
  sessions, Needs you asks whether to keep it as a rule, and the lines you accept appear, highlighted, under
  Setup → Learned and in each skill.
- **Claude checks its memory at session start**: on every machine with arcterm, a new Claude session looks over the
  project's Claude memory and, when something has gone stale (a broken link, a file or `task` that no longer exists, a
  memory untouched for 30 days), shows a toast and lists it in its first reply, offering to fix it.
- **Review an agent's proposed plan on its rail**: when an agent proposes chunks for its initiative, its details rail
  opens on Plan to review; accept, rename or drop each, or Accept all and continue. Proposed chunks don't count toward
  progress until accepted. <!-- try: go:agent -->
- **The agent's initiative from its header**: click the initiative link (or press `i`) for its progress, the chunk
  this agent is on with Mark done, what's next and a note; an agent with no initiative can Link to one.
  <!-- try: go:agent -->
- **Review initiatives**: Jarvis → Initiatives → Review (`v`) walks what changed since you last reviewed, then the
  ones idle for two weeks, with Pause, Archive and Mark reviewed. <!-- try: go:jarvis -->
- **Sub-initiatives on the List**: link an initiative under another from its ⋯ menu; children sit under their parent.
  <!-- try: go:jarvis -->
- **Queue a plan instead of starting it**: `wsh runs start --plan <file> --queue` (or `--after` another run, which
  implies `--queue`) leaves the plan waiting on the Agent tree, and arcterm starts it by itself when fewer than
  `runs:maxactive` runs are going. A queued plan is a row in its project's folder with Start now, Run next and Remove.
- **A session and the runs it started point at each other**: a session that started a run shows where the run is under
  its name (`→ Setup · 3/5`, `→ Queued #2`, `→ merged`, `→ held`, or `→ 2 runs`), and the run's row says
  `from <session>`. A click on either goes to the other.
- **Pick the corner Sprout folds into**: right-click the Sprout button → **Fold to**, or Settings → General → Window
  → Fold to: top left, top right, bottom left or bottom right. Folded, Sprout moves there at once; a drag still keeps
  its own spot until you pick a corner again. <!-- big --> <!-- shot: 0.15.12-fold-corner.webp -->
- **Close several agents at once from the Consumers panel**: hover a row and tick it, or tick Sleeping to pick every
  sleeping agent, then press Close in the bar under the list. It asks first only when a ticked agent is working; the
  closed agents' conversations stay under Conversations. A run's lead and workers still close with their run. <!-- big -->
  <!-- shot: 0.15.12-close-agents.webp -->
- **Pick one project's sleeping agents in the Consumers panel**: when the agents asleep come from more than one
  project, Sleeping lists them under a head per project, with a tick that picks just that project's.
- **What's new**: click the version at the bottom right for the latest release notes, a headline each (click one for
  the rest); **Try it** on a note takes you to that feature. The shortcuts button beside it is now a round help icon. <!-- big -->
- **Code browses folders that are not git repositories** (from the kaeltran16 fork): a plain folder picked in Code
  lists and searches its files, skipping `node_modules`, build output and dot-folders; Changed and Diff are greyed
  out with the reason. <!-- big -->
- **A finished Check, Verify or Final step keeps its output**: click the step in the final stage pane or the run's
  rail to read it after the next step has started.

### Changed

- **Setup says where a skill's copy is, not "Synced"**: a cell now reads **Up to date** or **Out of date** against
  the copy in that harness's skills folder on this machine, and the side panel lists those folders under Copied into.
  The Instructions tab says Up to date too.
- **Setup → Skills separates your skills from arcterm's**: the vault's skills sit under **Your skills** (with Edit) and
  **Ships with arcterm** (read-only); the side panel is wider and grows with the window, and its SKILL.md scrolls with
  the panel rather than in a second scrollbar of its own; **Manage … in arcterm** shows only while a skill sits outside
  the vault.
- A run whose lead tab is closed looks the same in the Agent sidebar as one whose lead is open: same mark, title and
  line under it; only the token count is missing.
- **The Cockpit badge counts only agents that need you**, matching its "need you" tab. Runs to confirm or land,
  approvals, escalations and due chunks are counted on Jarvis, where you act on them.
- **Open a tool moved to `Ctrl+Shift+O`** (`Cmd+Shift+O` on a Mac), freeing `Ctrl+Shift+T` for reopening an agent.
- **Folded, Sprout tells you first**: while Sprout is folded and another app is in front, an agent that needs you
  shows only Sprout's bubble; the system notification follows 30 seconds later, and only if it still waits on you.
- **Subagent questions name the model**: when an agent asks to start a subagent with no model set, or on Opus, the
  question says so and suggests haiku for collecting or sonnet for code; answer No (or Tab) and name one to switch.
- **What's new leads with each release's highlights**: a few cards for the features worth trying, and every other
  note, fixes too, folded under one "58 more changes · 12 fixes" line.
- **Python and pnpm projects wait their turn for RAM too**: an agent's whole `pytest` run (bare, `uv run` or
  `python -m`), `pnpm test` / `pnpm build`, `astro build` and an `e2e.sh` script now queue in Jobs like a build,
  so parallel workers no longer get killed for low memory; one test file or a `-k` filter still runs at once.
- **Jobs on Windows watches the commit charge**: once the memory handed out passes the RAM (the machine is paging),
  heavy commands start one at a time, and past 130% with little RAM free none start until it eases, instead of
  piling on while a few GB still read as free.
- **A conflict with the base at land goes to a resolver session**: in the files your project lists in `.arc/union-merge`
  (such as `CHANGELOG.md`), lines both sides only added are all kept, the base's first; any other conflict gets one
  resolver agent in the run's landing tree, and the land is held, naming the files, only if that fails.
- **The Jarvis graph peek is gone**: `Shift+G` on Jarvis and the record peek's **Where it sits on the map** no longer
  open the vault graph, which drew mostly unlinked dots. A record's runs are still listed in its peek.
- **A tidier agent header**: Open a tool, Float and Redraw moved into a new `…` button (the same menu as a right-click
  on the header), leaving `…`, Split, Fullscreen and Close. A project folder in the sidebar no longer shows a `+` on
  hover; open a terminal from **New**.
- The folded Sprout's "Restore, don't fold for" is one box now: click into it and 1 hour and till 8:00 pop up over
  the card, or type a time as before.
- **Close the agent or terminal in focus with ⌘⇧W on a Mac**, the same shape as Ctrl+Shift+W on Windows. ⌘W on its
  own now does nothing.
- **One click on the folded Sprout opens its card of agents and terminals** and keeps it open, instead of the Jarvis
  chat: pick one to float on it, or open the chat from the card. Click Sprout again, press Esc or click away to close
  it; a double-click still restores the window.
- **Anything at work is green, never the accent**: a working agent's dot, glyph and header, subagents, a run's lanes,
  strip and graph, the Jobs queue and an effort's active chunk are now the status green, so in a theme with a blue
  accent (Spider, Graphite, One Dark…) a working agent no longer reads as the selected one. In a run's strip and an
  effort's bar the done segments are the same green dimmed.
- **A run's land commit gets a conventional subject** (`feat(cockpit): <plan title>`), typed from the branch's own
  commits, instead of the bare plan title.
- **A land held only by uncommitted changes in the checkout lands by itself** once they are committed, stashed or
  moved aside; the lead's `complete` now prints `landed <sha>` or `held: <reason>`, and its wake names every land
  blocker, not only conflicts.

### Fixed

- **arcterm's icon shows at small sizes on a Mac**: in Finder's list view, app lists and other small places it was a
  noisy red-and-blue square instead of the t> mark.
- **Runs that finish together land one after another** instead of each after the first being held. A land waits its
  turn in its project (`Landing · #2 in line` in the Agent tree), merges the base into the run's branch itself and
  re-runs Check and Verify on the result, so you no longer merge `main` into a branch by hand before Land again.
- **A queued run waiting on a held run starts once you land that run anyway**, with Land again or
  `wsh runs land --force`, instead of staying blocked until you press Start now.
- **A finished run no longer waits to land on a file in your checkout that already matches the run's version**,
  such as a generated copy a dev build rewrites. A real edit of yours to a file the run changes still holds it.
- **An ended session shows in Conversations right away** when its tab stays open: after `/clear`, after quitting
  claude and starting it again in the same terminal, or after resuming another session there. A session marked for
  later now stays at the top of its project instead of sinking under "Show more".
- Long names no longer run into the CPU and RAM columns of the RAM popover; they end in "…", with the full name on
  hover. A run with many tasks no longer spills its task strip out of its card in Conversation History.
- A run whose plan review failed no longer shows a green check on its finished fold in the Agent sidebar: the fold
  shows a red dot and "1 failed" until the lead's next round replaces that review.
- What's new shows the open arrow only on notes that have more to read; a short note that already shows in full no
  longer has one that does nothing.
- **A pick in Claude's own question dialog no longer comes back as dismissed** on a Team or Enterprise Claude account,
  and the arcterm card stays the one waiting for your answer instead of being swapped for another.
- **The Token burn card asks again on each prompt** on a Team or Enterprise Claude account: one allow or deny held for
  the rest of the session, and its estimate now counts what the session has already used.
- The Heavy jobs popover names a run's Check, Verify, Setup and Final steps by the run's title instead of only its short
  id ("Run 973afb").
- **Sprout names the project** when it says an agent finished or is waiting at a permission prompt: the project
  sits beside Notice / Needs you, as it did on the toast.
- **Sprout folds to where you last dragged it** instead of always the bottom-right corner, where it covered the buttons
  many pages keep there (a chat's heads, a help bubble). Drag it once and the next fold lands it in the same place.
- **A folded project folder in the Agent sidebar stays inside the sidebar** when its agents are running: its running
  agents read as the working dot and a number, its agents and terminals as a mark and a number each (hover for the
  words), and the project's name always shows.
- **The Dock icon brings arcterm back over a full-screen app on a Mac**: with the window folded into Sprout above a
  full-screen app, clicking the Dock icon (or ⌘Tab, or a double-click on Sprout) now takes you to arcterm's desktop
  instead of leaving the screen on the full-screen app.
- **Mission Control shows arcterm while it is folded into Sprout or pinned in Float on a Mac**: a window kept on top
  used to be left out of Mission Control altogether; now it shows there with your other windows.
- **A sleeping agent keeps its conversation's title** instead of reading as its project's name: when it slept long
  enough ago that newer conversations pushed it out of Conversations, its title now comes from its own transcript.
- **Resuming a conversation that a tab already holds takes you to that tab** instead of opening a second one on the
  same conversation, whether it is awake or asleep, from the command palette, New's Resume list, Open asleep or
  Conversations. A message typed with the resume wakes the agent with it, or goes to it if awake.
- **pi loads the arc package from arcterm's own repository** (`github.com/ttqteo/arcterm`) instead of the upstream
  fork's; an entry an earlier build wrote for the fork is replaced on the next launch.
- A resumed session's tab is named after the session instead of the project.
- `wsh jarvis dag submit` no longer stops at a bare timeout: it says whether the plan landed, did not land, or
  cannot tell, and `dag status` shows whether a plan review is running or failed.
- The shared instructions editor in Setup wraps long lines instead of scrolling sideways.
- Files an older arcterm build installed into the Claude mod folder are removed when a newer build drops them.

## 0.15.11 — 2026-10-13

### Added

- **Stop the fold that follows you out of arcterm for a while**: with "Fold when you leave arcterm" on, the folded
  Sprout's hover card restores the window and holds the fold off for 1 hour, until the next 8:00, or until a time you
  type (`2h`, `30m`, `14:30`). While it holds, the card says until when, with Resume to end it.
- **The New agent dialog says which Claude account a Claude Code launch runs on** ("· Claude: Max 2", or your
  /login email for Default), once you have added a token account in Settings → Agents → Claude account. With only
  /login, the footer is unchanged. <!-- try: new-agent --> <!-- big -->

- **A library of terminal tools (lazygit, yazi, btop and more) that opens in the right folder**: Setup → Tools lists
  nine built-in tools and any of your own, shows which are installed, and installs one with winget or brew in a
  terminal you can watch. **Open a tool** (`Ctrl+Shift+T`, the agent header's Tool button, the tool button on a
  project folder, or Search) opens one in the focused agent's folder, and the New dialog's Tool row opens one in a
  project's root. <!-- try: open-tool --> <!-- big -->
- **Resource Manager** (from the kaeltran16 fork): the footer shows arcterm's CPU and RAM; click it, or `Mod`+`G` `m`,
  for a popover of every process arcterm and its agents started, grouped by agent, with `x` to kill a runaway process
  and its children (asks first, never the agent itself). <!-- big -->
- **Mark files reviewed in the Diff surface's log**: a check at each file's right end, `v` or **Mark reviewed** in the
  diff header to mark the open file and step to the next unreviewed one, and an _n/m reviewed_ bar over the list. <!-- try: go:files --> <!-- big -->
- **Notes in the palette**: the palette's Notes scope lists, previews, copies, edits and deletes your notes, and
  `wsh note add` lets an agent write one. <!-- try: go:palette -->
- **A run's final stage has its own row**: a Final verification row under the run in the agent list, with the step
  pipeline, the running command and End final stage, and the stage as the last node of the run's DAG.
- **A missed prompt cache is named**: when a Claude turn re-billed a cache miss, a line above Claude's prompt says
  how much, and arcterm shows it as a notice.
- A new waiting item flashes arcterm's taskbar button while arcterm is in the background.
- A finished orchestrator run takes one more round for the leftovers inside its goal before it completes.
- Spider-Man as a third Jarvis character (Settings → Appearance → Character): the Homecoming suit at work, Peter Parker at rest. He walks the footer side-on, thwips when he speaks, hangs from a strand when you drag him and rappels down when you let go, now and then crawls along under the app bar and hangs upside down until your cursor comes near, web-swings out and back when the window folds, and folded sits on a rooftop whose windows light up for each running agent, with his web and the count of agents at work beside it. <!-- try: go:settings --> <!-- big -->
- A Spider theme (Settings → Appearance → Theme): Claude's colours with the suit's soft blue as the accent and its red
  in the spider decor, a spider in place of the arcterm logo, a small spider that drops on its thread over the agent list and
  senses an agent asking you, another hanging over the empty Agent screen, and a web in the top-left corner behind
  the sidebar's icons. Picking Spider-Man as Jarvis asks whether to switch to it, and as Jarvis he now and then says a
  line from his films.
- **Your design canvases are back after a restart**: the palette (search “canvas”) lists the canvases in the
  selected agent’s project, and opening one shows it on that agent. <!-- try: go:palette -->
- **Usage → Insights answers in English or Vietnamese**: an EN / VI switch beside Analyze picks the language, and
  re-runs an analysis that is on screen in the other one. <!-- try: go:usage -->

### Changed

- **A smaller Jarvis popup**: the harness and the project a question goes to are one line of small text under the
  field instead of two dropdowns. Folded into Sprout, the popup only shows what waits on you and a reply already on
  its way, with no field to ask in; restore the window to ask.
- **The folded Sprout's "don't fold" box says what it takes**: it reads "Custom…", and shows "e.g. 2h, 30m, or until
  14:30" once you click into it.
- The RAM popup on Windows now shows what arcterm's total is made of, on one line under the agents: Agents,
  Interface (the webview), Server, Host and Terminals.
- **Agent rows in the sidebar are calmer.** Background commands an agent left running no longer mark its row (Servers
  and the rail's Background tasks list them; Close still waits for them), its canvas is a grid icon beside its name,
  Close is a green check alone, and the Later bookmark is grey instead of yellow.
- **Choose what an agent row shows**: Settings → Appearance → Agent sidebar turns its model, branch, tokens and age on
  or off. All stay on unless you turn one off. <!-- try: go:settings -->
- **A split no longer moves anything in the sidebar.** Its agents and terminals keep their rows in their own folders,
  each marked with a split icon, so the row you click stays under the pointer (Remove from split and End split are on
  the row's menu). Moving between a split's cells keeps the agent's header and details panel, so the panes no longer
  jump in size when a terminal in the split takes the focus.
- The app bar's usage meters keep to Claude's 5-hour and weekly windows: a model's own weekly window (Fable wk) is
  only on the Usage surface now.
- **The New dialog lists everything in three columns and keeps one height**: Agent, Project, and the pick's own list
  (an agent's sessions, the tools, a run's model or its start and width). A long project or session list scrolls in
  its column instead of growing the dialog; type in the Session column to filter it, as in Project, and Home is `0`.
  It now offers up to 30 recent sessions to resume, not 5.
- **On Windows, Alt+Tab back to a folded arcterm opens it maximized**, in Full, whatever size it was folded from (Full,
  Float, or a smaller window); the taskbar button does the same. On macOS ⌘Tab still gives back the size it folded from.
- **The Resource Manager is now part of the Consumers panel.** On Windows the app bar's RAM chip opens Consumers again,
  one line per agent: its CPU, RAM, spend of the last 10 minutes, and the heaviest command it runs
  (`git log --all -p`), with Kill, Switch to Sonnet, Sleep and Stop in one ⋯ menu; the header reads free RAM, what
  arcterm itself holds and its CPU share, and the 5-hour quota on one line (`6.2 GB free · arcterm 5.9 GB · 4% CPU`).
  The separate popover and `Mod`+`G` `m` are gone. On macOS the panel is unchanged.
- **A sleeping agent reads apart from an idle one in the sidebar**: a moon takes its ✳ at the head of the row and the
  row fades, its age is how long it has slept.
- **Alt+Tab back to arcterm opens the window again from Sprout**, however it was folded (the Sprout button, minimize,
  or Fold when you leave), as ⌘Tab does on macOS; a click on Sprout itself still leaves it folded.
- **Spider-Man shows the same working dots as Sprout** in place of the small web, which read as a green smudge.
- **RAM is read in one place.** On Windows the app bar's RAM chip opens the Resource Manager, which now names Arc's
  total CPU and memory and the free RAM at its top; the footer's `Arc … CPU` readout is gone, and Consumers keeps
  tokens and spend alone. On macOS the chip opens Consumers by RAM as before.
- **The Resource Manager shows an agent and the commands it runs**, not every launcher, console and wrapping shell:
  they fold into a `+ N helper processes` line that opens the whole tree, and an agent running nothing starts folded.
- **A project folder in the Agent sidebar says how many of its agents are running**, open or folded; its hover keeps
  only the `+` for a new terminal, and a tool opens from New.
- **The free RAM and the plan-usage meters in the app bar are now one button**, since both open the same panel: click
  the RAM figure for the list ranked by RAM, the meters for it ranked by tokens. Hovering a meter now says when the
  window resets ("resets at 14:30", "resets Tue 09:00") instead of repeating the countdown.
- **Usage → Insights ranks what to change by what it would save**: each fix (long context, oversized reads, noisy
  Bash output, Opus on clear work, cold resumes) shows at most how much of the window's spend it recovers, the tabs
  behind it open with a click, and a General tips row holds advice your numbers do not measure. Re-analyze once to
  get the new card. <!-- try: go:usage -->
- **Terminals sit with their project's agents in the sidebar and open in the centre**: the Active and Terminals
  sections are one tree, a folder per project with its agents, then its terminals and tools. Picking a terminal (in
  the tree, with `j` / `k`, `Ctrl+Tab` or Search) shows it in the centre, and a quick `Ctrl+Tab` goes back to the
  agent. A terminal can also take a cell in the split. One whose folder was removed (the worktree of an agent that
  landed) offers to reopen in the project.
- **The terminal panel folds to a strip** showing the terminal's name and latest output line; `` Ctrl+` `` opens and folds
  it. Moving a terminal into the panel is now a button, not what picking it does.
- **The sidebar's Conversations section and its project folders open and close smoothly**: folding them slides their
  rows closed instead of dropping them at once.
- **A run's line in the sidebar fits again**: it reads `Plan review · 0/11` and no longer cuts off at the count;
  whether its lead has started is in the tooltip, and in a narrow sidebar the workers chip keeps just its number.
- **Click a file's path to copy it**: in the Agent panel's File tab and in Code, the path at the top copies its full
  path on click, in place of a separate copy button.
- **Right-click in a terminal copies or pastes**: with text selected it copies it, with nothing selected it pastes;
  right-click twice to open the terminal menu. Highlighting text now copies it by default too. Both are switches in
  Settings → Terminal (Copy on select, Right-click to paste).
- **A canvas with too many boards for a row of tabs shows three of them**, the open one with its neighbours, between
  ‹ and › that step to the previous and next board as [ and ] do; beside them, where you are (4/8) opens the menu of
  every board.
- New dialog: a session picked to resume is forgotten once the dialog has been closed for more than two minutes, so a
  later New starts a new session instead of a resume you forgot about. What you typed is still kept.
- **An ended session's transcript has a message box**: type the next message and press Enter to resume the session
  with it (empty, Enter just resumes); Shift+Enter is a newline.
- **The New dialog's Transcript button moved to the footer**, beside Launch, with its key Shift+Enter, which now opens
  the picked session's transcript from anywhere but the Task box, and Launch shows its key as Enter.
- **A sleeping agent's conversation has a message box under it** on the Agent screen: type and press Enter to wake the
  agent with that as its next message, without pressing Wake first.
- **New dialog: Open asleep** replaces Transcript beside Launch (Shift+Enter) when a Claude, pi or agy session is
  picked to resume: the session goes on the agent list asleep, showing its conversation, and starts only when you wake
  it or send it a message. A codex session, which cannot sleep, keeps Transcript.
- **Ctrl+V in the New dialog pastes into the Task** (or a run's Goal) wherever focus is outside a text field, images
  included, and leaves the cursor there.
- **An agent's ✳ in the sidebar now shows its state** in place of the dot on its second line: it pulses in the accent
  colour while working, in yellow while asking, and goes grey when idle or asleep.
- **Fold when you leave** is simpler and calmer: on Windows it folds only when the app you switch to is maximized or
  full screen on arcterm's screen and stays in front for about 3 seconds, so a dialog or popup that grabs the focus while
  you watch something no longer folds it. It grows back as soon as you come back to arcterm, by Alt+Tab, the taskbar
  button or a click. A fold from the Sprout button or `Ctrl+M` stays until you double-click Sprout, press `Ctrl+M`
  again, pick **Restore**, or click arcterm's taskbar button (the Dock icon on macOS).
- **One click on the folded Sprout opens the Jarvis chat, a double-click brings the window back**, and `⌘M`
  (`Ctrl+M`) folds and unfolds. The card that shows when the cursor rests on Sprout lists your agents and has an **Ask
  Jarvis** row too; a cursor that only passes over Sprout no longer pops the card, and the card shows even while Sprout
  is speaking.
- **On macOS the folded Sprout follows you to every Space**, beside a full-screen app too, instead of staying on the
  Desktop you folded it on.
- The launcher's **Transcript** button on a picked session spells out its key, **Shift+Enter**, in place of ⇧⏎.
- In the launcher, **Task is wider than Resume** (6 to 4) when there are sessions to resume, so a long task has more
  room to type in.
- **Usage → Analyze now sees oversized tool results**: whole-file reads and long command output (over 20k characters)
  are counted per tool and per tab, and its advice names concrete fixes such as reading a file by range, making a
  command print only failures, or compacting before you step away. <!-- try: go:usage -->

### Fixed

- **An initiative's progress bar no longer paints its next chunk in the accent colour**, which read as work under
  way when nobody had picked it up. Only a chunk actually marked active is accent; the next one stays grey.
- **The folded Sprout's Jarvis chat closes when you click away** to another app, as a popup should, instead of
  staying open over it.
- **A Claude agent that restarts on Claude Code's classic renderer scrolls again.** When arcterm restarted while a
  resumed Claude was still starting, Claude Code fell back to its classic renderer on the next launch and drew it
  inside the fullscreen screen left over from before, which has no scrollback, so the wheel did nothing.
- **A canvas with only a few boards has ‹ and › beside its tabs too**, and on a canvas `←` / `→` step the boards as
  `[` and `]` do (`↑` / `↓` and `j` / `k` still move between agents).
- **Closing the agent or terminal you are looking at opens the one beside it** in the sidebar (the one below, or above
  when it was last), instead of jumping back to the first agent.
- **Usage no longer sits on its loading placeholders after arcterm starts**: the first scan of your transcripts could
  outlast a 5-second limit and lose its answer, leaving By session and Subagent cost blank until you switched the
  window. The scans now get up to a minute, and opening Usage reads each transcript once instead of up to three times.
- **A dev server whose launcher exited still names the agent that started it.** `pnpm run dev` on Astro 7 starts
  the server and returns, so the agent's Servers list read `already running` and the footer's Servers popover read
  `no owner`; both now say the agent, and its log opens from the task that started it.
- **A long "Open …" link in the Jarvis card no longer runs off its edge**: it ends in "…", and hovering it shows the
  whole title.
- **A sleeping agent keeps its title in the Agent sidebar** instead of showing only its project name: the row reads the
  conversation's title from Conversation History while the agent has no process to report it.
- **Spider-Man's corner web no longer splits in two** after opening the Agent surface from another one: the tree's
  half sat at the tree's own edge until the window was resized.
- A sleeping agent stays on the agent list with its conversation after arcterm restarts or reloads, instead of
  turning into a plain terminal or losing its transcript.
- A plan run no longer cancels itself at submit when its plan or spec differs from the committed copy only in line
  endings (a file saved with Windows CRLF).
- **Fold when you leave** no longer folds arcterm for a screenshot, the lock screen, Alt+Tab's switcher or the Start
  menu.
- **Fold when you leave works on macOS**: switching to an app whose window covers most of arcterm, such as a maximized
  Chrome, folds it into Sprout. Before, nothing folded it on a Mac.
- Settings: **Fold when you leave** now describes the rule of your OS: on Windows only a maximized or full-screen
  window folds arcterm, however big an unmaximized one is; on macOS any window covering most of arcterm does.
- **A window folded on leaving grows back on ⌘Tab** on macOS: coming back to arcterm with ⌘Tab sometimes left it in
  Sprout until you clicked the Dock icon.
- On Windows, Sprout folded on leaving now floats above the app you switched to instead of hiding under it, and a
  return to arcterm grows it back even when the fold came while that app was in front.
- The mouse wheel scrolls Claude Code's fullscreen view again after arcterm restarts or reloads its pane.
- An agent with a background task still running is no longer offered **✓ Close**: closing it would end that task.
- Jarvis: opening a long run goal with **Show more** no longer pushes the run's tasks and its bottom bar (with the
  screenshots button) out of the sheet; the goal scrolls on its own instead.
- Jarvis: a run's **Screenshots** button and Final check row no longer vanish while a later Final round runs; they
  keep showing the last finished round, marked with its number.
- Agent sidebar: clicking the top row of a run started from a plan (it has no lead) now shows the terminal of the run's
  agent that is asking or working, such as its plan reviewer or a worker, and a double-click lets you type into it.
  The click used to fold and unfold the run, so a double-click did nothing; the workers chip still folds it.

## 0.15.10 — 2026-10-12

### Added

- Jarvis: a **New run** button in the header, **Work on this chunk** in the chunk panel, and ideas you jot down
  inline. <!-- try: go:jarvis -->
- **Type straight into the task in the New dialog**: with focus on the Start column, a letter moves you into the Task
  box (or a run's Goal) with that letter in it, so a digit, then the task, then Enter launches.
- **Images open in the Agent panel's File tab and in Code**: a `.png`, `.jpg`, `.gif`, `.webp`, `.svg` or other image
  shows fitted to the pane, with its size underneath; click it to see it at its own size. It showed "Binary file"
  before.
- **Tick a task box in a markdown Preview**: in the Agent panel's File tab, clicking a `- [ ]` box ticks it (or clears
  a ticked one) and saves the file.
- **A server running in one of arcterm's terminals says which terminal** in Servers, and its Log opens that terminal
  with its search box.
- **A run's own actions on its row's right-click menu** in the agent tree: Open in Jarvis, Open the DAG, Open the
  diff, Workers at once, Resume, Stop a worker, Copy run id and Cancel run, each offered only when it applies, as in
  the command palette.
- **Read a past session without resuming it**: in the New dialog's Resume list, **Transcript** on a session (or
  Shift+Enter, which the picked session's button shows) opens its transcript on the Agent surface instead of starting
  the agent again. <!-- try: new-agent --> <!-- big -->
- **A `?` button on the bottom bar** opens the keyboard shortcuts on every surface, also while you type in a
  terminal, where the `?` key itself is text. <!-- try: help -->
- **⌘⇧Enter toggles terminal fullscreen** (Ctrl+Shift+Enter on Windows), from inside the terminal too: the same
  chord on both platforms, since a Mac keyboard has no F11 of its own. F11 still works.
- **Fold when you leave**: switch to another app whose window hides arcterm (maximized or full screen on its screen)
  and the full window folds into Sprout after a moment; an app beside it, or on another screen, leaves it be. Coming
  back to arcterm (Alt+Tab, the taskbar) focuses Sprout, and a double-click or Restore grows it back. Off by default;
  right-click the Sprout button in the app bar to switch it, or Settings → General → Window. Your own dialogs (a file
  picker) leave it be. <!-- big -->
- **⌘J opens Jarvis's What's waiting popup** in one chord, from any surface and from inside a terminal (Ctrl+J on
  Windows, where Shift+Enter is the terminal's newline). Hold ⌘ on its own and the creature shows a J. <!-- try: go:waiting -->
- **@mention another agent** without looking up its id: right-click an agent in the sidebar (or a segment of the split
  row) → **Copy @mention**, its `@` token shown beside the label. Or drag an agent onto a Claude agent's pane holding
  ⌥ (Alt on Windows) to type its token at that prompt; a drag without the key still places it in the split. <!-- big -->
- **Home** in the New agent dialog: the last row of the Project column starts Claude Code or a terminal in your home
  folder, outside any project. Claude Code there is ask-only: it cannot edit files, every shell command asks first
  (even one you once allowed for good), keys and `.env` files stay unreadable, and bypass and auto mode are off.
  Resuming one of those sessions keeps it ask-only. <!-- try: new-agent -->
- Your pet (Sprout or the Minion) **teleports** when you minimize into it and back: it turns to light and leaves in a
  blue beam from where it walks, then lands in the screen's corner on a ring with a burst of sparks; Restore plays it
  the other way. Reduced motion skips it.
- **Ctrl+Tab** on the Agent surface opens a tab switcher over the terminal, as the system's app switcher works: hold
  Ctrl and press Tab to move through your agents and terminals, most recent first, then let go to open the one picked.
  A quick Ctrl+Tab flips back to the tab you were on before, and passing over an agent leaves its unread turns unread.
  It works the same in a float and in fullscreen, and Option+Tab works too on a Mac. Ctrl+Shift+Tab now steps back
  through the switcher; it no longer jumps to the next agent that is asking. <!-- big -->
- **Code** can pin files: right-click a file → **Pin**, or **Pin** in the bar above the editor. Pinned files list at
  the top of the Files tab, per project; clicking one opens it and shows where it lives in the tree, and the
  file search (Ctrl+P, ⌘P on a Mac) lists them first. The agent panel's **Files** tab shows the same pins above its
  tree for the agent's folder, and right-clicking a file there pins or unpins it on both sides. <!-- try: go:code --> <!-- big -->
- An **HTML file** opens as the page itself in **Code** and the agent panel's file tab, with **Source** one toggle
  away: images, styles and scripts beside it load, so an exported slide deck shows and pages through as it would in a
  browser. It shows the saved file, and a page too big to open as text still previews.
- **Locate** and **Collapse All** at the top of Code's file tree and of the agent panel's Files tab. Locate opens
  the folders down to the file you are reading and puts it under the cursor, in the middle of the list (IntelliJ's
  Select Opened File); Collapse All closes every folder.
- The agent panel's file tab has a **Pin** button, as Code's path bar does: it pins the file in the agent's folder, to
  the same Pinned list the Files tab and Code show.
- **Outline on the agent panel's File tab**: a markdown file in Preview lists its headings, as Code does; pick one to
  scroll there.

### Changed

- Jarvis: **Waiting on you** shows its first three items, **Runs** come before **Initiatives**, and **Since you
  looked**, **Shipped** and **Ideas** sit in a column beside them.
- Jarvis: initiatives are one-line rows, blocked ones first, that open in place.
- An unverified run is accepted with **Accept** (was Acknowledge).
- Runs read one way everywhere (Working, Final check, Wrapping up, Landing, Landed), and a run's strip ends in three
  pips for Final check, Wrap-up and Land, so all tasks green no longer reads as finished.
- **Tidier file headers**: in the Agent panel's File tab, Outline, Wrap and Pin are icon buttons now, and so are Wrap,
  Pin and Copy path above Code's editor; a pinned file shows a filled pin instead of the word "Pinned".
- **An agent in a worktree reads clearly in the Agent panel**: the branch moves to its own line beside the
  worktree's short name, so the project name keeps its width, and a run's long id shows as its first 8 digits (the
  full name is in the tooltip).
- **The RAM and tokens panel is redrawn**: a bar of your RAM (arcterm, other apps, free) under the free-memory line,
  column heads, tokens and spend in their own columns, and a row's Stop, Sleep and → Sonnet only when you point at it,
  so agent names get the room. arcterm's own processes fit on one line.
- **Ctrl+C copies in a terminal on Windows while text is selected**, as in Windows Terminal and VS Code; with nothing
  selected it is the interrupt as before. **Copy on select is now off by default**, so highlighting what you read no
  longer replaces what you copied; Settings → Terminal turns it back on.
- **A double-click on a sidebar row opens the agent**, typing in its terminal; it used to fold a run's workers or an
  agent's subagents, which their chip still does.
- **A canvas with many boards stays readable**: past four boards the header picks the board from a menu (with
  `[` and `]` still stepping), the header's buttons no longer get cut off, and All shows the boards as a grid of
  tiles at least 560px wide instead of shrinking them all into one picture. A click on a tile opens that board.
- **⌘, / Ctrl+, opens Settings**, as in VS Code, and **⌘⇧E / Ctrl+Shift+E** focuses Code's file tree (VS Code's
  Explorer key; Alt+T still works). <!-- try: settings -->
- The **Launch a Pi tab** shortcut (⌘⇧N / Ctrl+Shift+N) is gone; the New dialog's Pi row starts one.
- **Every file wraps long lines by default** in Code, Diff and the agent panel's File tab, not only prose; **Wrap**
  (Alt+Z) still turns it off for a file.
- **More config files are colored** in Code and the File tab: `.env` and `.env.*`, `.toml`, `.conf`, `.cfg`,
  `.npmrc`, `.gitignore` and the other ignore files, `.jsonc`, `.json5`, `Dockerfile.*`, `.zshrc`, `.bashrc` and
  `.envrc`. Comments in `tsconfig.json` and `.vscode/*.json` no longer show as errors.
- An agent's model shows its version, **opus 5.5** rather than **opus**, in the sidebar, the agent header, the tab
  switcher and a lead card's workers.
- **Minimize into Sprout** always lands Sprout in the bottom-right corner of the screen (above the Dock on a Mac),
  rather than wherever Sprout happened to be walking, so it is always in the same place. You can still drag it
  anywhere while folded; the next minimize puts it back in the corner.
- **⌘W** closes the agent or terminal in focus, as a terminal app closes its tab (Ctrl+Shift+W on Windows, where
  Ctrl+W still deletes a word in the terminal). It works from inside the terminal and asks first, and it no longer
  closes arcterm's window. Ctrl+C twice no longer closes an agent: it always goes to the terminal.
- A **sleeping agent** shows its conversation where its terminal was: the terminal kept only the lines printed before
  the agent started and the kill that put it to sleep. **Wake** brings the live terminal back.
- Images attached to a **new agent's task** show as pictures in its transcript, not as a list of paths. They are kept
  in `~/.arc/attachments` rather than a temp folder emptied after a day, so the pictures stay; **Settings → Storage**
  removes them under Logs, cache and trash. An image whose file is gone is named in its place.
- In the **New agent** dialog, **Resume** now sits left of **Task**: pick the session first, then write what to send
  it, the first prompt of a new session or the next message of a resumed one. Tab follows the same order.
- The counts beside the **Agent panel**'s tabs (files changed, uploads, background tasks…) toggle their section: a
  click closes one already open on screen, and opens it, scrolled into view, otherwise.
- The **Split** menu's **Show only this agent** is now **Close split**.
- The **File** tab's header shows the file's whole path, `slides/slide.pdf`, not only its folder, and a middle click
  on the tab closes it, as an editor's tab.
- **New** starts on the project of the agent or terminal you are focused on in the Agent surface, rather than the
  last project picked in the dialog. A draft you closed keeps the project it was written for.
- arcterm reopens at the **size and place** you left its window, maximized or not, instead of its default frame
  each launch. Quitting while in Float or folded into Sprout reopens at the full window you came from, and a window
  left on a display that is gone opens at the default.
- The **Agent panel** slides between Overview's width and a wider tab's (Files, an open file), as it slides when it
  opens and collapses, instead of jumping.
- The **File** tab keeps your place: switching agents, tabs, or Back and Forward brings a file back where you left it
  in Source, Preview and Diff, not at the top. A file opened afresh from a link still starts at its line. A PDF or a
  web page still opens at the top.
- Diff's **Log** shows who made each commit again: a round mark with the author's initials beside its age, and the
  author's name, email and the exact date when you hover the row.

### Changed

- The Token burn card prices a spawn from what finished subagents of the same type cost (general-purpose, Explore,
  fork…), with a likely range, and says how much of the 5-hour and weekly windows the agent's session has used so
  far, its subagents included. It also asks when the week is 80% used (`tokengate:weekpct`) or the session has used
  25% of the 5-hour window (`tokengate:sessionpct`). `wsh tokengate review` shows how far the estimates of the last
  week were from what ran.

- **Usage → By session** shows each tab's share of the 5-hour and weekly quota windows (**5h**, **Wk**), and a
  **Subagent cost** card lists what each subagent type costs: the figures the Token burn card prices from.

### Fixed

- **A long document's Outline is readable again**: with many headings, the list squeezed every row down to a sliver
  instead of scrolling.
- Jarvis: `i` focuses the run sheet's composer; a blocked run no longer reads green; the tour's first card no longer
  covers the Waiting controls; a chunk note whose run is gone says so instead of loading forever.
- **← → in the Final check viewer walk every screenshot**: past a scenario's last shot they go on to the next
  scenario, so a round of plain screenshots (one per tab) no longer leaves the arrows doing nothing, and the selected
  tab scrolls into view.
- **A file an agent names from another folder opens on Ctrl+click**: when an agent writes a path relative to the
  folder it is working in (`huong_C/plan.md` rather than `notes/huong_C/plan.md`), the link now finds the file it
  read or wrote there, in its terminal and in its transcript. Before, it was not a link at all.
- **Images pasted into the New dialog's Task show in the transcript again**, live and when you read the session
  back, instead of "no longer on disk". In the New dialog itself a click on a pasted image now shows it larger.
- The **RAM and tokens panel lines up in columns**: the model, RAM, tokens and each button (→ Sonnet, Sleep or
  Wake, Stop) keep one place down the list instead of moving row to row.
- **No more red spellcheck underlines** in text fields (the New dialog's Task, the composer, comments): the
  built-in spellchecker marked every Vietnamese word as wrong.
- A run's task strip draws a **working task in blue**, so it no longer looks like a failed task's red.
- A sidebar row with both a **canvas** tag and **Close** no longer runs past the sidebar's edge: beside the canvas tag
  Close shows only its check.
- **Esc closes a terminal's search box** and puts you back in the terminal, as its Close button's tooltip says; it did
  nothing before.
- Switching to an agent whose panel you left on **Files** now opens it on Files at once: it no longer slid to
  Overview's width, flashed Overview, then slid back once the agent's git status loaded.
- In the Spec review dialog, **a decision points at its place in the spec** when you rest on it or click it, even when
  the spec is written in another language: it matches the names it shares with a passage (`release_items`,
  FieldPolicy, /infra), and dims the rest down to that one list item. The **SPEC REVIEW** label no longer wraps.
- **Zoom on a Mac is ⌘= / ⌘- / ⌘0**, as in other Mac apps; it was Control.
- In a review, a click outside the note field under a selected passage closes it; a note already typed there is kept
  in Your notes.
- An agent's model, and a past conversation's in History, no longer reads `<synthetic>` after you interrupt Claude
  or an API error ends a turn: it keeps the model the session last answered with.
- On macOS, a double-click or right-click on a button, the app bar (its search box too), the surface rail or the
  footer no longer selects a word of its text. Text boxes still select as before.
- **Float** shows an orchestrator run as one tab, its lead, not a tab for every worker and reviewer it started;
  Ctrl+Tab and the folded Sprout's list skip them too. A worker you opened keeps its tab while you are on it.
- Holding **Ctrl** shows the **Agent** rail item's digit again: the count of working agents was drawn over it, and
  now steps aside until you let go.
- **Float** has a close button for the agent or terminal it shows, next to **Leave float**, as the agent header has
  outside Float; it asks first, like ⌘W.
- Search's **Files** scope (⌘P) finds a file an agent created after the project's file list was loaded: each time it
  opens, it reads the list again, and the Code tree picks up the new file too.
- A file reached by a jump (**Open in Code**, a pinned file, a search result) lands in the middle of the file tree,
  not on its bottom edge. The arrow keys still scroll a row at a time.
- The agent panel's file tab shows a long file name in full when the panel has room, instead of cutting it at a fixed
  width; a narrow panel cuts the name, never the counts beside it.
- On macOS, `Ctrl`+`Enter` sends your markdown comments from the File tab's Source view too, not only from Preview.
- A Claude session you send to the background from a terminal started as plain `claude`, `claude --continue` or a
  `--resume` picked from the list keeps showing its status and subagents in that tab.
- After a reload, the agent grid comes back focused on the cell you left focused, not on whichever agent loaded first.
- Picking an agent from the search palette while typing in another agent's terminal moves the keyboard to the picked
  agent instead of dropping it, so keys work without a click.
- With a dialog open over Agent, Diff or Code (the shortcuts sheet, a confirm), `Esc` closes the dialog and `j`/`k`,
  `d` and `f` no longer act on the surface behind it.

## 0.15.9 — 2026-10-11

### Added

- **Settings → Storage** shows what arcterm and its agents leave on disk (finished runs' worktrees, old Claude
  sessions, logs, cache and trash, your projects' build output) and cleans each with a button; the safe parts clean
  themselves daily, and a toast says when more than 2 GB can go. <!-- big -->

- Jarvis has a tour: the **?** button in its header walks you through the Brief, Initiatives, the run sheet and the
  Profile one control at a time, in Vietnamese or English, and Jarvis offers it once the first time you open it.

- Before an agent starts a costly batch of subagents or a workflow, a Token burn card shows its context, the
  5-hour window and a rough cost, and waits for Allow, Allow this turn, Allow this session or Don't spawn. A
  single subagent with room in the window runs without asking. Tune it with the `tokengate:*` settings.

- **Setup → Skills** shows a selected skill's SKILL.md in its side panel: the description under the name for
  every skill, then the file itself, read from the copy **Open SKILL.md** opens. A relative link in it opens its
  file in Code.

- A chunk of an initiative can carry a due day (`wsh effort chunk due <effort> <chunk> 2026-10-20`, or `+14d`).
  From that day it waits in Needs you, in the Brief's queue and in Sprout's list, with **Work on** to start an agent
  on what its notes say, and Sprout tells you once when it comes due. It leaves when the chunk is done, deferred or
  skipped, or its date moves on; the chunk's row on the Brief shows the day.

- **Sync now** in **Settings → General → Vault & sync** syncs the vault at once, without waiting for the window to
  regain focus; a failed sync shows in the card's status line in red, and the button stays ready to retry.

- Jarvis can be a one-eyed Minion instead of Sprout: pick it in **Settings → Appearance → Jarvis → Character**. It
  walks, rests and plays like Sprout, wears the same marks, and the flag shirt turns its overalls red.

- Message another live agent from any Claude prompt: start it with `@` and the agent's tab id
  (`@3f2a91bc review this diff`) and it goes straight to that agent's session, not the one you typed in; a line under the prompt says it
  was sent, and a message that could not go comes back to the box with the reason. Right-click an agent card and
  **Copy @mention** copies the id.

- An agent idle for 30 minutes goes to sleep: its process ends and its RAM is freed, but its row and conversation
  stay; **Wake**, or a message to it, picks it up where it was. When RAM runs low the longest-idle one sleeps early.
  Settings → Agents → **Sleep idle agents** sets the time or turns it off; **Sleep** is also in the RAM panel and the
  row's menu. <!-- big -->
- Codex can work a task in an orchestrator run: pick it as the run's Workers (it is listed once
  `~/.codex/config.toml` names a `model`), or write `**Model:** codex:gpt-5.5` (or `codex`, or `agy:<model>`) on a
  plan task and start the run on **Reviewer picks**. A Codex worker runs with its approval, sandbox and hook-trust
  checks off, since no one is there to answer them, and its heavy commands skip the job queue. <!-- big -->
- The Jarvis pet's popup answers every agent question in place, not only one-pick ones: a question with several
  parts or several picks opens its answer form under the row (**Answer**, or `Enter`), where `1`–`9` pick, `←` / `→`
  change question and `Enter` sends. Clicking a "Needs you" bubble lands on that question with its form open.
- Codex agents show working, idle and "needs you" on the rail with their session's title and model, and come back in
  their own session after arcterm restarts. arcterm adds its hooks to `~/.codex/hooks.json`; trust them once with
  `/hooks` in Codex.
- The **Sprout** button on the app bar and on the float bar, and minimize (the yellow button on macOS), fold the
  window into Sprout right where Sprout stood, from the cockpit or a float: the window shrinks into Sprout, which stays
  in place, and Sprout floats over your other apps; hover it
  to see every agent and float on one; click it to answer what waits on you or ask Jarvis; drag it anywhere; and
  double-click it or press **Restore** to get back the window you folded, at the same size and place. `⌘M` (`Ctrl`+`M`
  on Windows) folds too, even from inside a terminal. **Settings → General → Window → Minimize** sends minimize to the
  Dock or taskbar instead. On macOS, a click on arcterm's Dock icon brings a folded window back, for when Sprout is out
  of sight on another Space.
- In a float, Sprout walks a ledge under the terminal, with a count of what waits on you; click it for the Jarvis chat.
  In a float and folded, a "…" beside Sprout's head says how many agents are working.
  Tabs on the ledge, beside Sprout, switch the float to another agent's terminal or to a plain terminal; past five, a
  **+N** menu lists the rest, and `Ctrl`+`Tab` / `Ctrl`+`Shift`+`Tab` (on a Mac `Option`+`Tab` too) step through them all,
  even from inside a terminal.
  A tab's dot pulses while its agent works or asks, as on the float bar and in folded Sprout's list. The ledge's right
  end shows the plan usage, each provider's 5-hour window with its countdown; hover it for the weekly one.
  In a float and folded into Sprout, what used to be a toast is Sprout's bubble, a permission prompt included; folded,
  it shows even while another app is in front, and what needs you also reaches the system notifications.
- Builds, typechecks and whole test suites from every agent and run now go through one queue that starts each as soon
  as the free RAM allows, so several runs no longer push the machine into swap; the new Jobs chip in the app bar shows
  what runs and what waits, with Run now and Skip. <!-- big -->
- An agent whose build or test waits in the job queue says so on its row and in its header, as `queued #2` instead of
  working, with why it waits (RAM or a busy slot) in the tooltip; a click opens the Jobs popover.
- The Jobs popover's Slots picker sets how the queue runs: **Auto** (the default) as many at once as the free RAM
  allows, **1–4** no more than that many at once, **Off** never makes one wait.
- **Pause the queue for 1h or 4h** in the Jobs popover: every heavy job starts at once until then, the chip counts the
  pause down, and **Resume** ends it early.
- Diff can commit and sync. The Commit tab lists the working tree's files with a tick each (Changes ticked,
  Unversioned not): write a message and press **Commit** or `Ctrl`+`Enter`, and only the ticked files are committed, so
  what another session staged stays staged. **Amend** loads the last commit's message and turns off once that commit is
  pushed. Beside the source picker, **Fetch**, **Pull** and **Push** work on the branch against its upstream and show
  how many commits it is ahead and behind: Pull only fast-forwards and asks first when an agent is working in that
  folder, Push never forces, and a refusal from git is shown instead of changing anything. <!-- big -->
- A run an agent started with `wsh runs start` links back to that session: `↰ <session>` in the run's header on
  Agent and **started from** on its run sheet, which open the session's terminal, or its transcript once it has ended.
  The other way round, the session's header links its runs with `↳`: one opens its run sheet, several
  (`3 runs, 1 active`) a menu of them.
- The Agent panel's File tab has a copy button in its header that copies the file's full path.

### Changed

- arcterm now wears Claude's colors by default: a new **Claude** theme (claude.ai's warm greys, the clay accent and
  Claude Code's status colors) heads **Settings → Appearance → Theme**, and the pi theme follows it. In it the
  terminal keeps a real blue, and the Claude Code mark is ivory like the Codex and Pi marks, so clay stays the
  accent. A theme you picked yourself stays; pick **Graphite** to go back to the old look.
- The Agent panel's File tab is roomier. Its header no longer repeats the file name the tab already shows, only its
  folder. Back and Forward appear only once you have opened a second file, and Open in Code is an icon. A markdown
  preview there has smaller headings and less margin, so more of the file fits.
- The RAM panel's arcterm section has an **Agents** line, every agent's RAM added up, so its rows add up to
  **Total, with agents**.
- The Codex and Antigravity marks are a white mark on a dark tile, like pi's, so they read clearly on a dark theme
  instead of fading into it.
- The header button for a finished agent reads **✓ Close · 8.7M tok**, like its sidebar row's ✓ Close, instead of
  repeating itself as Done — Close.
- A float window stays above your other apps from the moment it opens; its pin button turns that off.
- The Low RAM card is gone: a heavy command waits in the job queue instead.
- On a Mac the job queue judges RAM by macOS's own memory pressure, which counts compressed memory and swap, so heavy
  jobs no longer wait on a machine that only looks full: they run at green, one at a time at yellow, and wait at red.
- New agent: the task and the list of sessions to resume sit side by side, so the dialog fits without scrolling; a long
  list scrolls inside itself.
- Pressing any other key while holding `Ctrl` or `Alt`, as in `Ctrl`+`C`, hides the shortcut bar and the rail and
  agent numbers again.
- Those rail and agent numbers are a small badge in the icon's corner instead of covering the whole icon.
- The **Agent** item in the left rail keeps its count of working agents while you are on Agent, not only from other
  surfaces.

### Fixed

- A held card that pops up over the cockpit, such as an Antigravity agent's question, is headed by its own title
  instead of "Low RAM".
- On a Claude Team plan the app bar no longer shows Fable's weekly share as your weekly usage ("wk 0%" however much
  you used). Anthropic does not report a Team seat's all-models week, so a Team seat shows its 5-hour window, then
  Fable's weekly share as its own "Fable wk" bar, as claude.ai does; the Usage surface's Claude tab shows it as a
  "Fable weekly" card.
- On macOS, the Claude usage in the app bar and on the Usage surface is read fresh from Anthropic for your `/login`
  account, as on Windows, instead of from Claude Code's own saved copy, which could be hours old.
- On macOS, a Claude account added with a token stays signed in after arcterm restarts. Before, its token was lost on
  every restart and new agents quietly ran on your `/login` account; an account whose token is gone now says so in
  **Settings → Claude account**.
- On macOS, a right-click or double-click on a sidebar row, a file in Code's tree, the agent header or a worker on a
  lead card no longer selects a word of its text. The rename and new-file boxes still select as before.
- On macOS, folding into Sprout or floating from a maximized window no longer shows the window jumping to an old size
  and place before it shrinks.
- The float bar shows the arrow cursor over the agent's name, as a title bar does, instead of the text cursor.
- Sprout slides over when the floor it walks narrows under it (a tab or the usage growing in a float, the window
  shrinking) instead of jumping there.
- Restoring from Sprout waits for the window's new size before the window grows out of Sprout, so the growth is seen,
  and an agent picked in folded Sprout's list grows its float out of Sprout too.
- A Terminal opened from New with a command in its Command field runs that command when it opens, at the shell's
  first prompt, and stays a shell afterwards; the command was ignored before.
- Codex sessions show their runtime icon and use the first prompt as a title when the reporter omits it.
- The app bar's 5-hour meter shows again at 0% when Claude's usage reading says the window is unused, and its
  countdown to the reset is back beside it instead of only in the tooltip.
- An arcterm reinstalled from inside a Claude background job no longer names every new Claude session after that
  job.

## 0.15.8 — 2026-10-09

### Added

- `Alt`+`W` closes the focused agent when its header shows **Done — Close**, also from inside its terminal; the button's
  tooltip names the key.
- **Mark for later** in a session's menu, in the Agents tree or under Conversations, flags it with a bookmark until you
  pick **Done**; the mark stays when you close the agent, puts the conversation first in its project's list, and is back
  on the row when you resume it. <!-- big -->
- New agent: paste or drop images into the task, and resume a recent session of the picked agent and project. <!-- big -->
- A Low RAM card now pops up over whatever surface you are on, so a command held for memory no longer waits unseen
  behind Jarvis or the Cockpit; press its number to answer, **Open agent** to go to it, or **Later** (`Esc`) to leave
  it on the agent's own card.
- The Agent rail shows the project's instructions file under the project and branch, `CLAUDE.md` for a Claude agent
  (or `AGENTS.md` when there is none) and `AGENTS.md` for pi and the others; click it to read it in the rail.
- An **Outline** button lists a document's headings and jumps to the one you pick, with the section you are reading
  marked: in the Spec and Plan review, and over the Code surface's Markdown and LaTeX previews. <!-- big -->
- In a Spec or Plan review, resting the pointer on a finding scrolls the document to the task it names and dims
  the rest, so you read only the part it changes; click the finding to keep it shown while you read.
- Jarvis's pet keeps busy between walks: when it stops to rest it may read a book, listen to music on headphones,
  type at a laptop or dribble a ball, picked at random each time, as well as standing or sitting still.
- `Alt`+`C` switches an agent between Terminal, Canvas and Review from inside its terminal, where a bare `c` is
  typed into the agent.
- `Alt`+`1`…`9` jumps to an agent in the Agent surface's Active list, even from inside its terminal; hold `Alt` a
  moment and each agent row shows its number. Holding `Ctrl` (`Cmd` on a Mac) likewise numbers the rail's surfaces
  for `Ctrl`+`1`…`7`.
- On the Agent surface, clicking the unread count on the rail's Agent icon opens the agent that finished last; click
  again for the next one.
- In Float, a small Sprout in the bar shows when something waits on you (`?`, `!` or the review eye); click it, or
  press `g` `w`, to open the pet's popup below it.
- When the computer sleeps while agents are working, Jarvis's pet says so on waking: how long it slept, from when to
  when, and how many agents it held up, so a run that sat still reads as a sleep rather than a hung agent.
- Now and then, when nothing waits on you, Jarvis's pet says a well-known line about programming, with its author.
  Settings → Appearance → **Jarvis quotes** turns it off.
- The Agent panel's Files changed can list the whole branch: on a branch off the default one, a Session / Branch vs
  main switch shows everything the branch carries against where it left main, committed or not, and View diff opens
  that comparison. <!-- big -->
- The agent header has a **Redraw** button (also in its right-click menu) for a terminal whose text came out garbled
  or overlapping: it repaints the pane and has the agent draw its whole screen again at the pane's size, without
  restarting the session.

### Changed

- Diff is one panel beside a wide diff instead of four columns. At the panel's top a source dropdown (the project,
  worktree and agent tree) replaces the Worktrees column; under it, Commit and Log tabs. Log holds the history graph
  over the selected commit, split by a divider you can drag, and Compare… lives there; the range strip and the
  right-hand summary are gone, and the diff's header is one line with a `⋯` menu for the view options. Drag the
  panel's right edge to resize it. `Shift`+`B` hides the whole panel: the diff then takes the full width and its
  header carries the source, the tabs and a file stepper. `Shift`+`H` opens the Log tab and `Shift`+`C` the Commit
  tab.
- Diff: choosing a source, a commit, the session row or a comparison opens its first file at once, and `↑`/`↓` in a
  file list open the next or previous file without Enter.
- Rename opens on the session's current name, all of it selected, so you can type a new one or edit the old one.
- Hold `Ctrl` (`⌘` on a Mac) or `Alt` a moment and the bottom bar lists every shortcut on that key that works right
  now, so from inside an agent's terminal you can see each way out without leaving it.
- The Agent rail's top row shows only the counts you can click (lists with something in them, and Attach), so its
  icons no longer run past the rail's edge.
- New agent and New run: the Task and Goal boxes grow as you type, to about eleven lines before they scroll, instead
  of staying a fixed few lines tall.
- A run started from a session is no longer listed one level in under that session, in the sidebar or in
  Conversations: it sits on its own row in its project, so closing the session no longer moves the run.
- A Claude agent asks you before it starts a subagent, naming it and warning that one can cost millions of tokens
  (agents in an engine run are not asked); the 10-subagent cap per session, which had stopped holding, holds again.
- The app bar is slimmer: 38px instead of 46px, with a narrower search box and smaller buttons, and the 5-hour
  meter's countdown moved into its tooltip. The agent header's Redraw, Float, fullscreen and close buttons are bare
  icons that fill on hover rather than boxed buttons.
- Float has one bar instead of two: the agent's header is gone, and the float bar shows the agent's state, model and
  context next to its name, so the small window gives the terminal more room.
- The Agent panel's Files tab opens as wide as Overview instead of the File tab's width, and remembers its own width
  when you drag its edge.
- On Windows, the Consumers panel's RAM figures are each process's private memory, as Task Manager shows it, instead
  of a working set that also counted memory shared with other apps (the Interface row read about a third too high).
- A terminal hidden for more than 30 seconds gives its GPU drawing context back and takes a new one when it shows
  again, so the interface holds less memory with many agents open.
- The Low RAM card above an agent's terminal is tinted amber with an amber border, so it no longer blends into the
  terminal behind it.

### Fixed

- Diff: a commit whose files are still loading, or could not be read, no longer shows `0 files +0 −0` beside an
  empty diff. The list says it is reading, or that the read failed with a Retry, and a commit that really changes
  no files says so.
- A run in its final stage now reads **Verifying** in the run sheet, with the step it is on and for how long, instead
  of **Executing** over a full strip; a run's progress line in the Agents tree shows its full text on hover when cut
  off.
- An orchestrator lead no longer collects an unread count once its plan is running: the turns the engine wakes it
  for (a task done, a merge, a handoff) are not news for you, and what it needs from you still arrives as a question.
- A run held because its final stage failed names the step that failed in Needs you, and says
  `wsh runs land <run> --force` is the way to land it, instead of advising to clear a reason that Land again can never clear.
- A run held because the checkout has uncommitted edits to a file it changes now says so and names the files,
  instead of quoting git's whole merge command and error.
- The Cockpit's nav badge (and the Dock badge on a Mac) counts an agent at a permission prompt or a question asked in
  its terminal, so it no longer reads 0 while the Cockpit's "need you" tab says 3.
- A card waiting on you with no choices it can show (a permission prompt, or a question asked in the terminal) says
  so and offers **Open terminal**, instead of "Waiting on you" over nothing to answer.
- An agent that committed and then ran a few more commands with long output in the same turn now offers ✓ Close;
  before, a commit more than 64 KB back in its transcript went unseen.
- An agent whose last turn committed a plan and started an orchestrator run with it no longer offers ✓ Close while
  that run, nested under it, is still going; the offer comes back once the run ends.
- New run: Cancel or Esc while a run is starting now cancels that run and frees the dialog at once, instead of
  leaving it stuck on Starting… when reopened. Its key legend reads `Tab` for next.
- An agent's terminal on Windows garbles far less often, so Redraw is rarely needed: a pane that grows taller no
  longer draws Claude's screen on the wrong rows, and an agent opened after a restart repaints itself at the pane's
  size instead of showing its old output stacked out of line.
- Code's sidebar keeps one width across Files, Search and Changed, so switching between them no longer moves the
  editor's edge; dragging it in any mode sets it for all three.
- Changed-file lists (Code's Changed and the Diff surface) no longer show `+0 −0` for a change git cannot count in
  lines: a binary file reads `bin`, a nested git repository `repo`, and a submodule with changes inside it `dirty`. A
  file with a non-ASCII name (`tên.txt`) now shows its real counts.
- In Code, a markdown or TeX file's Preview keeps where you scrolled it: switching to another file or surface and
  coming back lands on the same spot instead of the top.
- In a narrow sidebar, an agent row with subagents no longer runs past the row's right edge: its subagents chip shows
  just the count, and a long model name is cut short.
- Jarvis's Runs list no longer jumps around while agents start and stop: rows keep their place instead of all
  re-sliding each time one agent's state changes.
- A blocked run's sheet offers **Resume lead** (or **Resume worker**) when the run can be picked up again, says how
  long it ran and when it stopped instead of an elapsed time that kept counting, and no longer tells you the lead is
  writing its plan when it stopped before submitting one.
- A new run no longer lists every older plan in the same project as an attributed record ("+14 more"): an old plan
  is linked to a new run only while its own run is still going.
- A subagent that has finished no longer stays listed as running under its agent in the sidebar.
- After opening a subagent from the sidebar, clicking its agent's row brings the agent's terminal back.

## 0.15.7 — 2026-10-09

### Added

- The Agent panel has a Files tab that lists the agent's worktree as a tree. Drag files or folders from it onto a
  terminal to type their paths at the prompt: `@` paths on an agent's terminal, plain paths in a shell.
- Float: the agent header's Float button (or `Shift+F`) shrinks the window to the focused agent's terminal, which a
  pin keeps on top of your other apps. Leaving it gives the window its size back, and the next float opens where
  the last one was.

### Changed

- The Diff surface lists every project with its worktrees in a sidebar on the left, each with its branch, its
  uncommitted files and how far it is ahead of or behind the main branch, and the agents working in it. Click one to
  see its changes; it replaces the source picker. In a narrow window the sidebar starts folded to a rail so the diff
  keeps room; `Shift+B` folds or unfolds it, and that choice is kept.
- In the New dialog, `→` moves from the Agent column to the Project column and `←` moves back; the key legend shows
  them in place of Tab while a column has focus.
- The plan-usage meters and the free-RAM chip are back in the app bar, where they are easier to read; clicking either
  opens Consumers below it. The Servers chip and the version stay in the footer.
- Consumers shows each agent's RAM and its tokens and spend on the same row, with free RAM and the 5-hour quota
  together in its header, instead of making you switch between a RAM and a Tokens view.
- Plan usage takes colour only as it nears a limit: the app bar meters and Usage's 5-hour and weekly cards stay
  grey while there is plenty left and turn amber past 60% and red past 85%, and a provider's tab in Usage colours
  its `5h` or `wk` figure the same way, so you see it without opening that tab.
- Jarvis's pet looks tired only when a plan quota runs low, the 5-hour or the weekly one, and says so once when a
  window passes 85% and once when it runs out. A full RAM no longer tires it; it stays a line in the pet's popup,
  which now says how much free RAM one more worker needs.
- The pet's lines read without dashes.
- A question or a decision waiting on you shows in Jarvis's pet bubble instead of a **Needs you** toast, naming the
  agent that asks. The bubble stays 15 seconds, and as long as the pointer is on it; click it to answer in the pet's
  popup. In Float, where the pet is hidden, the toast still says it. **Finished** toasts are unchanged.

### Fixed

- arcterm opens faster with many agents and terminals: an agent or terminal no longer loads its output until you first
  open it (in the grid or the panel under the agent), instead of all of them loading at once on start.
- Deleting, creating or renaming a file in Code no longer resets the whole view: the file you were reading, the open
  folders and the tree's scroll stay where they were.
- Claude sessions are saved again after arcterm is reinstalled or reopened from an agent's terminal (`task install`
  on a Mac): before, every session started or resumed in that arcterm kept no transcript or title, and vanished
  from the sidebar and Conversation History once it ended.
- A run you landed after its final check failed now reads **✓ landed** in the sidebar, on its lead card and in
  Conversation History, instead of "7/7 done" as if it were still waiting.
- A finished run no longer leaves idle tabs behind: its plan reviewer, its final verifier and its lead close a few
  minutes after their turn ends, and the run's folder under `.waveterm/worktrees` goes with them.

## 0.15.6 — 2026-10-08

### Added

- Usage shows Claude usage per tab (context size, cold resumes, subagent share) and an Analyze button that has Claude
  explain where your quota goes and what to change; providers are tabs across the top and the charts sit in one
  compact row.
- From any other surface, the **Agent** item in the left rail shows a pulsing green dot with the number of agents
  still working, so you can see a run is busy from Code or Diff. Hover it for the count in words.
- An agent whose last turn ended on a git commit, once you have read that turn, offers to close itself: a **✓ Close**
  chip on its sidebar row and a **Done · 30.7M tok — Close** button in its header, both asking first as Close agent
  does. Agents a run started are left to the run. Claude agents for now.
- A part named without a total, as a heading that opens a line (`## Phần 2`, `**Phần 1:**`, `Part 3:`), now shows its
  number on the agent's row, the way `Phần 2/4` shows `2/4`. A message whose headings walk through several parts
  shows none.
- Consumers' RAM view ends its arcterm section with **Total, with agents**: everything arcterm runs, its own
  processes and every agent, in one figure.
- A **+** on a project's folder in the sidebar's Terminals section opens a terminal in that project, and with a
  project picked in the app bar the **+** sits in the Terminals header, so a terminal no longer takes New → Terminal.
- A terminal in the sidebar's Terminals section shows a pulsing dot while a command runs in it (a dev server, a
  build) and none once it is back at its prompt, so you can tell which terminals are busy.
- The app bar's usage meter shows how long until the 5-hour window resets (`1h55`), and each bar carries a light
  tick for how much of its window has passed: a bar short of its tick will last until the reset.
- The footer has a **Servers** chip: how many servers run inside your repos, and how many nothing holds any more.
  Click it to see every listening process on the machine, grouped by repo, with what each belongs to (an agent, a
  terminal, an app, or no owner), and open, read the log of, copy or stop it.

### Changed

- Settings is six pages instead of eleven, laid out as cards: each setting is a title and one line of description, its
  config key appears when you hover it (click to copy), and Startup surface is a dropdown.
- A plan-usage bar's colour follows how much of it is used, amber past 60% and red past 85%, instead of how fast it
  is going: a fast start no longer turns 27% red. The tick still shows how much of the window has passed.
- An agent's row in the sidebar keeps its name alone on the first line: its canvas tag, state (asking, Low RAM,
  review), tokens and age moved to the second line beside its model, so a long name is no longer cut short. A lead's
  row ends its workers line with them, and a run's worker rows do the same with their canvas tag and asking label.
- The plan-usage meters and the free-RAM chip moved from the app bar to the footer, beside the version, on every
  surface, which leaves the app bar more room for search and **New**. Each provider's meters start with its logo,
  and clicking the meters or the chip opens Consumers upward from the footer.
- Go to… opens only with `Ctrl`+`G` (`Cmd`+`G` on a Mac), the same on every surface and inside the terminal: a bare
  `g` no longer opens it, and every go-to key is now `Ctrl`+`G` then a letter (`Ctrl`+`G` `a` for Agent).
- Consumers' **RAM** and **Tokens** are now two views, not two sort orders of one list: RAM shows each agent's RAM,
  free RAM and arcterm's own processes; Tokens shows each agent's tokens and spend of the last 10 minutes and the
  5-hour quota. Rows are ranked when the panel opens and keep their place while it is open, so switching views or a
  new reading no longer moves them.
- The app bar's usage meter turns amber when you are using quota faster than the window passes, not when it passes
  60%: 72% with 20 minutes left stays blue, 50% with 3 hours left turns amber. Its refresh button moved to Usage only;
  switching to the Default Claude account reads its quota at once.
- An agent whose build or test run is held for low RAM reads **Low RAM** instead of **asking**, and its card (Run now,
  Wait for RAM, Don't run) sits above its terminal, so you answer it there instead of hunting for it in Jarvis.
- The sidebar's conversations take one line each: the runtime, the title, its tokens and its age, with a second line
  only when it tells a row apart (a branch other than `main`, or when it started if another row has the same title).
  A finished orchestrator run shows the tokens of all its sessions, and its tasks as a bar across the row. **Show
  more** says how many are left, and **Show less** folds the list back to its first page.
- The app bar has one **New** button in place of New run and New agent: it opens the New dialog on whatever you
  picked last, and a number key switches between an agent and a run. `Cmd+N` still opens it on an agent and
  `Cmd+Shift+R` on a run (`Ctrl` on Windows).
- arcterm uses less disk and memory over time: a terminal idle for 30 days gives up its stored output (its tab and
  transcript stay), the database's write-ahead log is cut back after each checkpoint, and finding which run an agent
  belongs to no longer reads every run.
- A terminal you have not renamed is named for the command it last ran (`task dev`), or "Terminal 2" before it has
  run one, instead of every terminal in a repo sharing the repo's name. PowerShell, Windows PowerShell 5.1 included,
  now reports its commands to arcterm.
- Settings → Claude account is simpler: each account is one line with its 5-hour and weekly use (as bars, in the
  warning colour from 80%) and a ⋯ menu for Rename, Same account as… and Remove, and + Add account holds both signing
  in and pasting a token.
- The labels still in Vietnamese are now in English: the Claude account settings and its sign-in and restart
  dialogs, the Cockpit's **Needs you** strip, **Delete session**, and the usage refresh's retry time.
- Switching an agent between Terminal and Canvas (or Review) no longer reshapes the screen: the details rail stays,
  so the header's controls stay put, and the canvas and review toolbars match the header, with underlined board
  tabs and header-sized buttons.
- In the details rail's Servers section the Stop button is red before you click it, and a server's log opens in a
  tab named by its port and command (`:8100 uvicorn app.main:app`) instead of the output file's id; a background
  task's log is named by the task.

### Fixed

- A Markdown quote (`> …`) whose lines are a chat log or an email keeps each line on its own line in the preview,
  instead of running them together into one paragraph. Lines outside quotes still join as before.
- A part an agent only quotes as an example, in quotes or code (`kiểu "Phần 2/4"`), no longer shows on its row as
  the part it stopped on, and no longer keeps a finished agent from offering **Close**.
- An ended conversation no longer keeps the amber "waiting for you" dot after you answered its question; the dot
  stays only on a question still unanswered.
- Consumers opens right under (or over) the control you clicked, the usage meters or the free-RAM chip, instead of
  at the window's right edge.
- An agent's terminal you had not opened for a while no longer comes back as garbled characters: showing it again
  redraws its text.
- Choosing an agent that is asking a question in its terminal now moves typing into that terminal, so the arrow keys
  answer its picker instead of moving through the agent list.
- Background tasks a resumed Claude session had left unfinished no longer show **running** forever: the "didn't
  finish before the previous session ended" notice now marks them stopped, so a server's Log button opens the
  command that is actually running.
- The live agents in the sidebar's Active section keep their places when you switch to the Cockpit and back, instead
  of the ones that had gone idle dropping to the bottom.
- On Windows, Consumers no longer sits on "Reading…": listing the machine's processes took over ten seconds there,
  longer than the panel waits between readings, and now takes a fraction of one.
- Resuming agents after switching Claude account resumes them instead of closing them.
- Adding a Claude account with **+ Sign in to account** on Windows no longer stores a cut-off token: the dialog's
  terminal wraps the token, and arcterm kept only its first line, so every claude on that account failed with
  "401 OAuth access token is invalid". An account added this way before the fix needs to be added again. Adding an
  account, signed in or pasted, now asks Claude whether it accepts the token and refuses one it rejects. A pasted
  token copied across a line wrap, or with some text around it, is cleaned up before it is checked.
- A terminal whose text went missing after the machine slept or stalled, leaving only colored backgrounds and a few
  stray letters, redraws its text when the window comes back or you click into it.
- A Claude agent walking you through a design in parts shows its **1/4** badge while it asks "Part 1/4 look right?"
  with a question, not only when it stops on a plain message. It also reads "part 1 out of 3", "phần 1 trong 3",
  "round 1 of 2", "question 2/5" and "[1/4]", and no longer mistakes a date like "05/10" for a part.

## 0.15.5 — 2026-10-08

### Added

- Clicking the app bar's RAM chip opens **Consumers**: every running agent with its RAM, model and tokens of the last
  10 minutes, a run's workers under their run, and arcterm's own memory below. **Stop** ends an agent (a worker's task
  is not retried), and an agent on Opus has **→ Sonnet**. The plan-usage meters open it sorted by tokens; **Open
  Usage** at its foot goes to the Usage surface.
- Antigravity CLI (agy) is back as a harness: live status, questions on the card, launch and resume, consults,
  Conversation History, usage, and plan task workers.
- The Jarvis pet wears Vietnam's colours: a red flag shirt with the yellow star, or the flag in its hand. Settings →
  Appearance picks the shirt, the flag or neither; on 30/4, 1/5 and 2/9 it wears the shirt even when that is off.
- The Jarvis pet's popup answers a worker's question in place: a one-question ask (an escalation too) shows its
  options as buttons, and `1`…`9` sends one, the same answer as the Cockpit's answer bar.
- `g` `w` opens the Jarvis pet's popup (what's waiting on you) from any surface; `Cmd+G` `w` (`Ctrl+G` `w` on Windows)
  reaches it from inside the terminal.
- **New run** has a shortcut, `Cmd+Shift+R` on macOS and `Ctrl+Shift+R` on Windows, and the app bar's New run and
  New agent buttons show their shortcut beside the label.
- When RAM is short, a heavy command an agent runs (a build, the typecheck, a whole test suite, `npm install`) waits
  on a **Low RAM** card that says how much it needs and how much is free: **Run now**, **Wait for RAM** (it starts
  on its own once there is room) or **Don't run**.
- The terminal shows images: Sixel and iTerm inline images (`imgcat`, `chafa`, image previews in TUIs) draw in place.

### Changed

- **New agent** and **New run** are one dialog. Pick what to start with its number key, Tab to the project column
  (type to filter it, or press a project's number), then `Cmd+Enter` (`Ctrl+Enter` on Windows). A click outside now
  closes it, and opening it again brings back what you had typed.
- An agent's OS notification names its project first, `[arcterm] Finished: <agent>`, and a finished agent's
  notification shows the first sentence of its last answer underneath (up to 80 characters) instead of the project.
- The Jarvis pet falls back to the footer when you drop it, with a small bounce, instead of snapping there; and when
  the footer under it changes height (switching to the Cockpit) it hops up or drops down to the new edge rather than
  jumping.
- The RAM chip in the app bar shows the free RAM (`1.3 GB free`) instead of how many more workers fit; that
  number moved to its tooltip. The chip turns amber with a ⚠ only when free RAM drops below 512 MB, not whenever
  another worker would not fit.
- On macOS the app's shortcuts use `Cmd` instead of `Ctrl`: `Cmd+P` search, `Cmd+N` new agent, `Cmd+1`…`7`
  surfaces, `Cmd+Enter` to send or approve, `Cmd+S` save, `Cmd+G` go-to from the terminal. `Ctrl+P` and `Ctrl+N`
  now reach the shell in a terminal. `Ctrl+Tab` and the double `Ctrl+C` that closes an agent stay as they were.
- A background task's output opens in the panel following live and wrapped, finished or not, and drops the
  **Open in Code** button.
- arcterm reopens on the surface you left it on. Settings → Startup surface has **Last opened** as its new default,
  and a surface picked there now actually opens at launch.
- The agent rail's **Token usage** and **Details** become one block at its top: the context and spend, the session's
  total tokens before their bar, then project · branch · model on one line, with Compact and Clear beside a
  **Breakdown** toggle, the one part that opens and closes. The spend shows once, and the context tokens drop their
  "ctx" (the tooltip names the context window).
- A run's goal heading (the Jarvis run sheet and the Agent surface's run panel) no longer grows and shrinks on a click.
  A goal that is cut off or runs past one paragraph gets a **Show more** link that reveals the rest below the heading,
  at the same size; a goal that already shows in full has no toggle.
- The lead and reviewer route pickers list only the harnesses that can lead a run (Claude and Pi). A run no longer
  starts with a lead that cannot lead because your shared route preference names one, such as Antigravity.

### Fixed

- On macOS a click on an agent's notification opens that agent, as on Windows, instead of only bringing arcterm to the
  front on whichever agent was showing.
- A newly launched agent's prompt takes your typing at once, without a click into its terminal.
- On macOS the `Option` shortcuts work: `Option+Z` word wrap, `Option+T` file tree and `Option+E` editor on Code.
- On macOS `Cmd`+click peeks a link, and holding `Cmd` underlines what can be peeked. `Ctrl`+click, the Mac's right
  click, never peeked.
- The Jarvis pet no longer stays hidden under a **Needs you** toast: it no longer repeats the toast's question in its
  own bubble (it keeps the `?` mark), and while it speaks it walks out from under a toast or a terminal instead of
  standing still there.
- A subagent's **Model** in the agent rail names the model it runs on again, instead of always showing `—`.
- Most emoji in the terminal (🚀, ✅, ✨) take the two cells a TUI expects, so a line with one no longer pushes the
  rest of it, or the cursor, a column out of place.

## 0.15.4 — 2026-10-07

### Added

- Radar audits recent fix commits for the same bug elsewhere in the code: each finding names its root cause, the
  sibling sites and the fix it came from, and Settings picks the model the audit runs on. It replaces the old lens scan.
- Agents can message each other: `wsh agents list`, `wsh agents send` (which can wait for the answer) and
  `wsh agents read`.
- Jarvis's pet announces a landed run on every surface, and a held land's row in its popup has **Dismiss** beside
  **Land again**.
- A message sent to a busy Claude agent joins the turn it is running instead of being typed into its prompt.
- A Claude agent in arcterm is refused commands that kill arcterm by image name, or push or move branches in a run's
  worktree.
- The run sheet's header puts the run line under the project, and the run id is a chip that copies it.
- An ended Claude session can be deleted from Conversation History, the sidebar's right-click menu or the command
  palette (**Xoá session**): its transcript moves to `~/.arc/trash` and is removed for good after 7 days.
- The plan usage strip and the Usage tab have a **Refresh usage** button that reads Claude's windows now instead of
  waiting for the next check; if Anthropic is rate-limiting the read, it says when to try again.
- Submitting a plan whose parallel tasks list the same file is refused.
- The agent rail lists the servers listening in the agent's project — port, command, who started it and for how
  long — with open, log, copy and stop.

### Changed

- What needs you (run approvals, blocked tasks, runs to acknowledge or land, escalations) now shows at the top of the
  Cockpit with its action buttons, and its nav and Dock badge moved from Jarvis to Cockpit.
- **`g` `c`** opens the Cockpit (it was `g` `h`).
- Claude tool calls no longer wait on arcterm's status reports.
- Usage, attention and channel views load faster on long histories.
- An orchestrator run's last merge leaves its Verify to the final stage.

### Fixed

- A Claude session you send to the background from its own tab keeps reporting to that tab: its status, transcript
  and subagents stay current.
- After an update, a crash or a quit, the claude, pi and opencode agents that were running come back on their own,
  each in its own session, instead of staying gone until reopened from history.
- Claude plan usage now follows the real account (its email) across `/login` changes, and a token account can be tied
  to an email so it shows that account's last usage.
- A Claude agent started before a `/login` change no longer reports its old account's usage as the new one's.
- The installed app shows the Final check's screenshots.
- Deleting a channel deletes its runs and their DAGs.
- Orchestrator runs: a worker waiting on a question no longer stalls, a stuck engine tick is reported without stopping
  the other runs, a transient dispatch failure is retried, and a run's lead resumes after a restart.

## 0.15.3 — 2026-10-07

### Added

- `wsh runs route` shows which models a new run's lead and workers will use, and saves the workers default
  (`--global --worker-runtime claude --worker-model sonnet`) so runs started from an agent stop defaulting
  every worker to the harness's default model.
- LaTeX and BibTeX files are highlighted on Code and in the agent panel's File tab, and a **Wrap** toggle (`Alt+Z` on
  Code) wraps long lines; `.tex`, `.bib`, `.md` and `.txt` wrap by default. A `.pdf` now opens in a viewer instead of
  "Binary file".
- A `.tex` file opens on Code as a readable preview: its title and authors, numbered headings, and the prose with
  `\cite`/`\ref` keys and rendered math. Double-click a sentence to edit it in Source. When the paper has a built PDF
  (Doc review's build, or the one beside the main file), a **PDF** mode shows it with how old it is.
- Code has a read-only side column: drag a file from the tree onto the right half of the editor, choose **Open to the
  Side**, or press `Ctrl+\` to see a file beside the one you edit — a paper's PDF or preview next to its source
  follows your typing. A `.tex` file with nothing to preview, such as a generated macros file, opens on Source.
- In a Doc review you can suggest an edit: select text and press `e` (or the pencil beside a paragraph) to edit that
  paragraph's LaTeX or Markdown source. The file is not changed; Request changes sends the agent the exact
  `Edit: replace "…" with "…"`, shown on the card word by word.
- The Diff surface has a **Wrap** toggle (`Alt+Z`) too, shared per file with Code and the agent panel's File tab.
- A background task's output in the agent panel has a **Live** toggle: while the task runs the output follows along as
  it grows, staying at the end unless you scroll up.
- Switch the Claude account in Settings: sign in extra subscriptions once, pick one, and new agents and the plan usage
  follow it.
- A file in the agent panel's **Files changed** opens beside the agent as a diff against where the session started,
  with **Source** to see the whole file and a button to the Diff surface; **View diff** still opens Diff.

### Changed

- Added and removed lines in a diff are a softer green and red; a new file no longer reads as a solid block of green.
- Opening an idea in Jarvis no longer shows an empty initiative plan. It shows the whole title and when you jotted it,
  with **Plan it** (an agent breaks the idea into chunks) and **Add first chunk**, which turns it into an initiative card.
- An agent notification says what it is at a glance: an amber question tile and **Needs you**, a green check and
  **Finished**, with the project and the agent's harness on the right, instead of tacking "finished" onto the name.
  A toast stays while the pointer is on it, one that needs you stays 15 seconds instead of 6, and its × closes it
  without opening the agent. Jarvis's pet walks out from under a new toast at once instead of on its next stroll.

### Fixed

- Expanding a run's records in the Jarvis sheet no longer pushes the run's buttons (Open DAG, Cancel run…) off the
  bottom of the sheet: the records take at most half the sheet and scroll.
- An agent that has just finished its turn no longer shows as asking for about a minute, or sends a false
  **Needs you** notification.
- A notification toast in the corner is no longer covered by Jarvis's pet; the pet walks off the stretch below it.
- Code no longer fails with "Could not list files: exit status 1" the first time it opens a large project;
  a listing that really does run out of time now says so.
- Shortcuts work with a Vietnamese input method such as EVKey or Unikey left on Telex: outside a text field or the
  terminal, a letter it rewrites ("đ" for `dd`, "ư" for `w`, "á" for `a` `s`) acts as the key you pressed.

## 0.15.2 — 2026-10-07

### Added

- The New agent dialog warns when free RAM can't hold another agent, with how much is free, so you can close one
  before the machine starts to lag. It still lets you launch. The "No terminal running" screen shows the same
  warning, since resuming a recent session there launches at once.
- An agent that stops on one part of a walk-through, such as "Part 1/3", shows `1/3` at the end of its row in
  place of the unread count, and keeps it until you reply, so a half-reviewed design is not forgotten.
- **Claude Code updates.** arcterm checks for a newer Claude Code every 6 hours and Jarvis says once when one is out.
  Settings → About lists each installed harness with its version, and Update installs the new one; open sessions keep
  theirs until they restart. Turn the check off with "Check for harness updates".
- Notifications when an agent needs you or finishes its turn: a system notification while arcterm is in the
  background (click it to open the agent), a toast while it is in front. Settings → Notifications turns each off.
- The keyboard hints bar shows the running arcterm version at its right end; hover it for the backend version and
  build time.

### Changed

- A run a session starts with `wsh runs start` is listed under that session in the sidebar, one level in with a guide
  line, both while they run and in Conversations once they end, so you can tell which conversation launched it. Runs started before this update keep their old place.
- Unread counts (the Agent badge in the nav rail, the Dock badge on macOS, a bold row) come only from top-level
  agents: a run's workers report to their lead, so their finished turns no longer count as unread.
- An agent waiting on a permission prompt now shows amber, like one asking a question.
- `g` `j` now goes to Jarvis (it was `g` `c`).
- On Windows, shortcuts are spelled out in words, `ctrl+shift+p` and `shift+g`, instead of `^⇧P` and `⇧G`; macOS
  keeps its ⌘ ⌃ ⌥ ⇧ symbols.
- Jarvis shows each initiative as a card with a bar of its chunks and the one to do next, and lists ideas in
  their own column beside the cards; an initiative's menu is always shown, and Waiting on you is hidden while
  nothing waits.
- An Active agent's row shows its session's token total after the model, as a Conversations row does, updated each
  time a turn ends.
- In an agent's card and a conversation's transcript, your prompt pins to the top once its turn's reply scrolls it
  away, so you can see what the reply answers; click it to scroll back.
- A conversation's header is one compact row: title, status and project, branch, time and tokens on one line, with
  the way back to the terminal at its start.
- The agent pane's header is one row: the name, the harness's mark, its state, model and context, then the project,
  which truncates first; the harness's name is in the mark's tooltip.
- The Agent sidebar's Conversations lists only the projects you have added to arcterm; conversations from other
  folders stay in Conversation History, and a row under the list counts them and opens it.
- Conversation History has no page-wide header any more: the list column heads itself with the way back, the title,
  the live count and the status filter, beside the conversation's own header, so the transcript starts higher.
- Conversation History always lists every project, whichever one the app bar has chosen; the project choice narrows
  the sidebar's Conversations only.
- Clicking a pinned prompt scrolls the transcript smoothly back to it instead of jumping, unless reduced motion is
  on, and a conversation's header buttons share one height, so the row is shorter.
- Clicking a pinned prompt while the agent is still writing scrolls back to it and stays there, instead of being
  pulled back to the newest output on every streamed line.
- Choosing a terminal while an agent is on screen opens it in a panel under the agent instead of in its place. Drag
  the panel's top edge to resize it, between 120 px and 60% of the column; its maximize button (or a double-click on
  its bar) gives it the whole area and back, and its x hides it while the shell keeps running.
  The right panel no longer lists terminals: the sidebar's Terminals section is where you switch between them.
- A row under Background tasks shows the command it runs, and a click opens the command's output in the panel's File
  tab; clicking again reads it afresh while the command is still running.

### Fixed

- Picking an answer in Claude's own question dialog in the terminal no longer comes back to Claude as "The user
  dismissed the question."
- A file path too long for its line in the terminal, such as a report path an agent prints, now opens with Ctrl+click
  instead of being split in two at the line break.
- A turn an agent finishes while arcterm is in the background now stays unread, even when that agent is the one on
  screen.
- A finished conversation's "done" mark sits level with its title in the header instead of above it.
- A run in Jarvis no longer repeats an agent's name ("X · X") when the agent has no task of its own.
- A question's option previews keep the agent's mockups as drawn: each line and space in a monospace box, below the
  options in a narrow pane and beside them in a wide one, where they had wrapped into a paragraph.
- A pasted image is listed in the right panel's Uploads as `Image #N`, the number Claude Code shows in its
  prompt, as soon as you paste it, on any surface, instead of as Pasted image until the prompt is sent.
- A prompt sent with a pasted image shows the image, in an agent's card and in a conversation's transcript, instead
  of only its `[Image #N]` label; click it to see it full width.
- A Claude Code conversation's token total counted a reply once per block it wrote (text, each tool call), often
  two or three times too high; it now matches the Usage numbers.
- Terminal text a TUI draws on its own background, such as your past prompts in Claude Code, is lifted to
  a readable contrast instead of grey on grey.
- `Ctrl`+`Tab` pressed while typing in an agent's terminal keeps you typing in the next agent's terminal, instead of
  dropping the keyboard until you click it.
- `↑` / `↓` move between agents on the Agent surface, as the hints bar always said; `←` / `→` and `j` / `k` still work.
- `Ctrl`+`Tab` and the agent keys step through the Active list as it reads, top to bottom. They used to follow the
  Cockpit's order, which was stale until you opened the Cockpit, so an agent started since then was skipped.
- An image you paste into an agent's prompt and then delete before sending leaves Uploads once the prompt goes out
  with images, instead of staying listed.

## 0.15.1 — 2026-10-07

### Added

- **macOS on Apple silicon.** arcterm builds and runs as an ad-hoc signed `.app` and `.dmg` (macOS 13+),
  with the native traffic lights over the app bar.
- **Dock badge on macOS.** The app icon counts agents with a turn you haven't looked at plus what Jarvis is
  waiting on you for, and clears at zero.
- **Worker RAM capacity.** An app bar chip shows how many more workers free RAM holds. Each worker counts
  at its typical footprint, and one heavy job's extra (a `tsc` run, say) is held back once.
- The worker steppers in New run and on a run's lead card warn when the width you pick is more than
  fits in RAM; Jarvis says so too, and takes a "RAM full" state when there is no room left.
- **Comments on markdown in the Agent panel.** The File tab shows a `.md` file rendered, with a Preview /
  Source toggle. Select text and press `c`, click a block's `+` (Shift+click for a range), or hover an image
  and click Comment; the tray sends every comment to the agent as one message (`Ctrl`+`Enter`), or copies it.
- Code shows gitignored files in the tree, dimmed. A directory ignored as a whole is one entry that
  lists its contents on demand.
- In Jarvis's brief, an initiative with no chunks reads as an idea, under an "Ideas" label. Each row's
  `…` menu (or right-click) has rename, details, pause/resume, archive and delete without expanding
  the row.

### Changed

- **Usage is a compact dashboard.** The live limits and the historical totals share one row of tiles,
  Daily and Where it goes sit side by side, and the header no longer repeats the totals. With a single
  provider, the provider rail is dropped and the page takes the full width.
- In the Agent sidebar, double-click a run's lead row to fold or unfold its workers, or an agent's row to fold its
  subagents; a single click still selects it.
- The Agent panel's details rail counts its lists (subagents, files changed, artifacts, uploads, background
  tasks) in the tab strip, each count opening its section, and opens on one status line: context, tokens
  and the session's spend.
- Code blocks wrap long lines by default instead of scrolling sideways.
- Jarvis's peek approves a gate or retries a failed task in place, as the brief does, instead of only
  opening it.
- Hover tooltips fade in over 90 ms from the side facing their control.
- Code's header is one compact row, so the editor gets more height.
- The default terminal font size is 14.

### Fixed

- Typing with XKey and other macOS Vietnamese input methods no longer drops letters when a key replaces
  several at once ("mặc định" came out "mặ ị").
- Fast terminal input reaches the shell in the order it was typed.
- On macOS, Ctrl shortcuts show as ⌃, not ⌘.
- On macOS, Code, worktree diffs and skill files open the right paths instead of backslashed ones that
  don't exist; renaming a directory now carries its drafts with it.
- The app bar keeps room to drag the window beside the search at narrow widths.
- On macOS, a tooltip stays open through a screenshot shortcut (⌘⇧4, ⌘⇧5).
- Code's markdown preview shows a file's relative images instead of `[img:…]` text.

## 0.15.0 — 2026-10-06

- Renamed to arcterm. This changelog starts here; earlier history is in `git log`.
