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
Older parts: [part 18](hand-checks-18.md) · [part 17](hand-checks-17.md) · [part 16](hand-checks-16.md) · [part 15](hand-checks-15.md) · [part 14](hand-checks-14.md) ·
[part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) ·
[part 9](hand-checks-9.md) · [part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) ·
[part 5](hand-checks-5.md) · [part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) ·
[part 2](hand-checks-2.md) (oldest).

## 2027-01-03

- [ ] (arcterm) **Files, Stop, drafts and notices for an agent on another machine** (`peerpane.tsx`, `peernotify.ts`,
  `pkg/peer` `Attach`/`Stop`; unit and Go tests only: `peer-tree` 5h and 5i have not run, and nothing crossed a tailnet).
  With this build on both machines, open an agent there: paste a screenshot and drop a file, send, and it reads both; while
  it works press Stop, then in another turn `Esc`, and the turn ends there; leave a half-typed message, open another agent
  and come back, and it is still there with `draft` on the row; scroll up and ↓ and `⌘↓` go to the end. Open a local agent,
  let the one there ask or finish, and a toast (an OS notice with arcterm in the background) opens its page on a click.
- [ ] (arcterm) **Tab on the page of an agent on another machine** (`bindings.ts` `agent:chat-focus-box`; unit tests only:
  `peer-tree` 5d5 has not run). On a build, with the other machine on: open an agent there, scroll or click in its
  conversation, press `Tab`, and the caret is in the box at the bottom. In a local agent's Chat `Tab` still does the same.

## 2027-01-02

- [ ] (arcterm) **Copy and pins on the page of an agent on another machine** (`peerpane.tsx`, `peermessage.tsx`,
  `peerparts.ts`, `chatpinjump.ts`; unit tests, and `peer-tree` 23/23 and `chat-pins` 8/8 in headless Chrome, where
  the other machine is a fixture). On a build, with the other machine on: a reply there has Copy, Pin and its time on hover; pin one, scroll far up in a long conversation and pin
  another, go back to the end, and picking it from the count at the top reads back to it.
- [ ] (arcterm) **Pinned messages and the … under a message in Chat** (`chatconversation.tsx` BubbleCopy, `chatpinlist.tsx`,
  `chatpins.ts`; unit tests, and `chat-pins` 8/8, `chat-fork`, `pair-header` and `chat-pair-worker` passed in headless
  Chrome, `chat-initiative` but for 8a–8c, which failed before this too). Not seen in the installed app, which draws with
  WebKit: pin a reply and a message of yours, and each keeps a blue pin in the button's place; the count at the top lists
  them, and picking one from hours ago in a long conversation of yours brings it under the bar with the count in sight.
  Close arcterm and open it again: the pins are still there.
- [ ] (arcterm, Mac) **The CPU beside the menu bar icon** (`traybridge.tsx`, `trayicon.rs` `mac_title`, `macwindow.rs`
  `even_tray_digits`; unit tests, and the digits' widths measured in AppKit; the icon itself has not run). On a build: the
  icon reads `38% · 1.1 GB` (seen on 1.20.18), and its CPU and the app bar's are the same number and change together,
  every 5 seconds or so, with the popover's when it is open; the icons at its left stay put while
  the figure is under 100; the icon stays selected while the popover is open and the figure changes; Settings → General →
  CPU beside the icon takes it away and brings it back at once.

## 2027-01-01

- [ ] (arcterm) **The menu bar popover redrawn** (`traypage.tsx`, `traybridge.tsx`, `trayicon.rs` `mac_alert_span`; unit
  tests, and the real page drawn from its fixtures in a WKWebView, where the `tray-*` scenarios passed; the popover itself,
  the icon and a real answer have not run). On a build: with a question open in an agent, the icon counts it, the popover
  shows its options, and `1` answers it: "Sent: …", then the row fades and the agent goes on. Approve a gate there. The
  memory bar fills within a second of opening and slides after. At critical pressure the GB figure beside the icon is red on
  a light and a dark menu bar, with no dot; Settings → General → Free memory beside the icon off brings the dot back.
- [ ] (arcterm) **The icon and Sprout count this machine's urgent items** (`waitsmodel.ts`, `attentionmachine.go`; unit
  tests). On a build: the finished report and the due chunk of the PC's initiatives are in the Brief,
  under `N on your other machine`, with `Other machine` and `Windows` beside their age, and in neither the icon's count, the popover nor Sprout's popup.
  A conductor started from now on writes `machine` and `machineos` in its initiative's file.
- [ ] (arcterm) **One box on the app bar opens one Consumers panel** (`HeaderFigures` in `usagemeters.tsx`,
  `consumerspanel.tsx`, `listItems` in `consumers.ts`; unit tests, and the real components drawn to a static page in
  Chrome; the updated `consumers-popover`, `consumers-close-picked`, `agent-sleep`, `worker-capacity` and
  `app-bar-narrow` scenarios have not run). `task verify:ui -- consumers-popover consumers-close-picked agent-sleep
  worker-capacity app-bar-narrow`, then on a build: click CPU, RAM, 5h and wk in turn. Each opens the same panel under the
  box, ranked by that figure (5h and wk by the last 10 minutes' spend), and its four rows read the percents the bar reads.
  A click on another head ranks the list again; no row moves otherwise. By spend, arcterm's own processes are under every
  agent. `N sleeping` opens at once and its rows come into view under a long list; Wake and the tick show on hover;
  folding it drops the ticks. ⋯ kills a command, sleeps and stops.
- [ ] (arcterm) **A Doc review marks a changed link, style and LaTeX macro** (`sentenceKey` and `was` in `prosediff.ts`;
  unit tests, and the real pane on a test page in Chrome). On a build with this fix, open a Doc review of a note where
  only a link's address changed: `link changed` stands beside it and hovering it gives both addresses. In a `.tex`, a
  macro such as `\sys` reads by its name inside the sentence.
- [ ] (arcterm) **A Doc review's selection bar is small and out of the way** (`selectionBarPlace`, `selectionTail`; unit
  tests, and the real pane on a test page in Chrome and WKWebView). Triple-click a paragraph under a heading: the bar with
  Comment and Edit stands right of its last line and the heading stays readable. Select part of a sentence: it stands just
  above. `c` and `e` still work.
- [ ] (arcterm) **A Doc review and Code's preview draw LaTeX tables** (`texRows` in `docprose.ts`; unit tests, every
  `tabular` of 68 local papers read, and both views on a test page in Chrome). On a build with this fix, open a Doc review
  of a `.tex` where a number in a table changed: the table is under its `[Table: …]` line with the old number struck beside
  the new one. A figure whose file changed says `source changed`. In Code, the `.tex` preview draws the same table, and a
  double click on a row opens Source at its line.
- [ ] (arcterm) **A Doc review draws markdown tables and keeps your place** (`docreviewtable.tsx`, `usereviewplace.ts`;
  unit tests, and the real pane on a test page in Chrome and WKWebView; steps 8d and 8e of the CDP scenario
  `doc-review-mode` are written but not run). On a build with this fix, open a Doc review of a `.md` whose table changed:
  the table is drawn, a changed cell shows the old words struck beside the new ones, and selecting a cell then `c`
  comments on that row. Scroll to the middle, press `r` twice, then open another agent and come back: the same passage is
  under the section bar each time. Whole file on and off: that passage stays where it was.
- [ ] (arcterm) **An agent on Claude Code's "Trust this folder?" prompt reads asking in the tree** (`trustReport` and
  `trustScan` in `pkg/blockcontroller/trustprompt.go`; Go tests, and a replay of a resumed agent's real stored output,
  only). On a build with this fix, resume a Claude agent in a folder Claude Code does not trust yet and leave it
  unopened: within a few seconds its row reads asking and it counts in Needs you (`waveapp.log`: "shows Claude Code's
  folder trust prompt; reading it asking"). Chat shows the card `Trust this folder?` with `No, exit` and `Yes, I trust
  this folder`. Yes → the row reads idle; No, exit → idle.

## 2026-12-30

- [ ] (arcterm) **A web address in inline code opens in the browser** (Chat; `inlineWebAddress` in `pathlinks.ts`). In a
  reply that names a page without its scheme in code, such as `example.com/contact`: the code has a dotted underline,
  hovering it shows the https address, and a click opens the browser with no "File not found". The same for a full
  address in code, such as `https://example.net`. A file in code, such as `docs/README.md`, still opens beside
  the agent. The `chat-quote` scenario's step 7b tests both and has not been run.
- [ ] (arcterm) **Write a real project's first ledger** (`arc:research` skill, `pkg/research`; Research hub run; the three
  lines below need it). In a research repo, ask an agent to write `.arc/research.yaml`: its signed sections, each with
  `signed` and its rule, and a few results with no rule; `papers` lists the drafts, `registers` the preregistration. Open
  the file in the File tab: every signed entry reads "Rule unchanged since signing", no row says "Has an error", and the
  lines under the list name only headings you meant to leave out. Note how long the first open takes.
- [ ] (arcterm) **The check finds the overclaim a correction had to fix** (`check.go`, `check-prompt.md`; stubbed in every
  scenario, tried on one draft only). Put a draft as it was before a correction in the project, list it under `papers`
  with the later result in the ledger, and press Check the paper: it reports the sentence whose claim was narrowed.
- [ ] (arcterm) **The same sentence does not come back after the correction.** Check the corrected draft: that sentence is
  not reported again. Count the sentences reported by mistake, and note the time the check took.
- [ ] (arcterm) **A paper with no preregistration** (a LaTeX paper against the entries with no signed rule): the ledger shows
  them as "Limits written after the result was seen", the check runs, and the loaded files are named under "Not checked:".
  An entry with no rule, allowed or forbidden text can only be reported against a limit, so see whether a sentence that
  contradicts its conclusion is missed.
- [ ] (arcterm) **The phone page on a real phone, with real agents** (`pkg/remotemode`; only its preview in a headless
  browser has run). Open a working agent and send it a line; message a sleeping one and see it wake and answer; rename,
  sleep and close one from its ⋯; continue a conversation from History. In an agent's chat open Changes: the files are
  those `git status` lists in its folder, and a tap opens a diff. In Files walk down to a file and back up: the list is
  where you left it. Turn to Chat again: it is where you left it.
- [ ] (arcterm) **Two real computers on the phone page** (`pkg/peer/phone.go`; Go tests over loopback, and the
  `remote-phone-machines` scenario on fixtures; nothing has crossed a real `tailscale serve`). With this version and
  `wsh peer on` on both: the page of one lists the other's agents under its name; a chat over there streams as the agent
  writes, and a message, an approval and a question's answer arrive. Put that computer to sleep: within a minute its group
  says "Not reachable", this one's list goes on working, and after a wake Try again brings it back.

## 2026-12-29

- [ ] (arcterm) **The peek card's Diff colours** (`codepeekcard.tsx` `--diff-ground`, the diff bands in
  `tailwindsetup.css`; `code-peek` opens no card on `main`, `docs/open-issues.md`, so no run has shown it).
  Ctrl+Shift+click a changed file's path in an agent's terminal and pick Diff: the green and red lines sit on the card's
  own grey with no darker or lighter box round them, and text you select on them shows as selected.

- [ ] (arcterm) **The sidebar's × takes its room from the name, on the rows no scenario looked at** (`RowCloseButton` in
  `agenttree.tsx`; `agent-sleep` 1e saw a sleeping agent's). Point at a run, a terminal with a branch chip and a board,
  each with a long name: the name or the chip ends in "…" before the ×, nothing shows behind it, and at rest the name
  reaches as far as it did before.

- [ ] (arcterm) **A finished turn in Chat keeps its steps and short updates in view** (`chatturnends.ts`,
  `chatconversation.tsx`; the `chat-finished-turn` scenario reads what is drawn, nobody watched a turn end). Watch an
  agent's Chat while its turn ends: nothing above the answer moves or closes, and the card of changed files arrives under
  it. Send a message while an agent works: the turn it cuts short keeps everything the agent had said.

## 2026-12-28

- [ ] (arcterm) **A localhost page beside Chat, on a Mac (WKWebView).** Click a port in an agent's Servers: the
  `localhost` page shows in the Page tab. Open another path from the address box, press Reload, and come back after more
  than a minute on another surface: both load the last address you opened. Click a link to another site in the page: the
  browser opens it and the page stays. Open a page that calls `window.open` when it loads: no browser tab opens. Set something in the page's storage, restart arcterm, open it again: it is still
  there (`framestorage.rs` was written for `127.0.0.1`). No Mac build here ran it.
- [ ] (arcterm) **A localhost page on an installed Windows build.** Final runs the dev app, where the dev server sends
  the CSP. On an installed build open a `localhost` page from Servers: it shows under the release CSP (`frame-src`), and
  what it keeps in its storage is there after a restart of arcterm.
- [ ] (arcterm) **The peek card's Markdown Preview scrolls and looks right.** Ctrl+Shift+click a `.md` path in an agent's
  terminal: the text scrolls with the wheel to its end, with even space around it (`element/markdown.tsx` scrolls a plain
  element now, not OverlayScrollbars). The `code-peek` scenario could not show it: its card does not open on `main` either
  (open-issues). The same view in Code's two columns was checked live by `kept-places`.
- [ ] (arcterm) On a Mac (WKWebView), open a `.pptx` with a chart and a web link in the Agent panel's File tab: the slides
  draw, the chart draws, Cmd + wheel zooms with the slide kept in place, and the link opens in the browser without
  moving the app. `frontend/app/view/agents/pptxframe.tsx` (not tried on a Mac; `scripts/cdp/fixtures/pptx/deck.pptx` has both).
- [ ] (arcterm) On a Mac (WKWebView), open a `.docx` with a numbered list and a web link in the Agent panel's File tab:
  the pages draw with the right list numbers, a drag selects text and Cmd+C copies it (the pages are in a shadow root),
  Cmd + wheel zooms with the place kept, and the link opens in the browser. `frontend/app/view/agents/docxframe.tsx`
  (not tried on a Mac; `scripts/cdp/fixtures/docx/doc.docx` has both).
- [ ] **(arcterm) An agent opened while another closes keeps its row.** Close an agent (or let a run's workers close) and,
  within a second or two, open a new agent: its row is in the sidebar and stays. Drag a row to reorder its project's
  agents right after: every row is still there, in the new order. Backend only, tested in `pkg/wcore`
  (`rosterrace_test.go`), not tried in the app. `fix/lost-tab`.
- [ ] (arcterm) **A Marp deck previews as its slides** (`deckframe.tsx`, `pkg/htmlserve/deck.go`; the `code-deck`
  scenario, step 5b of `md-comments` and step 7 of `file-window` ran on the dev app on Windows; no installed build and
  no Mac). On an installed build open a deck with math and an image beside it: the slides draw (Marp's package loads
  under the release CSP). Click a web link in a slide: it opens in the browser and the slides stay. Open the deck to the
  side and type in Source: the slides follow and keep their place. On a Mac: the slides fill their frames, also after
  Cmd + and Cmd - and in a file window (1.20.2 drew them at 1/zoom of the size; the fix was seen in a bare WKWebView, not in
  the app), and the frame's background is the app's.
- [ ] (arcterm) **A `.sql` file opens as text** (`TEXTISH_MIME` in `codeclassify.ts`; only unit tests saw it). In the Agent
  panel's file tree open `supabase/seed_java_core.sql` (228 KB): its SQL shows, coloured, not "Binary file". Open in Code
  shows the same.

## 2026-12-25
- [ ] (arcterm) **A pair's judge leaves the list with its agent** (`closesWith` in `closetab.ts`; `agent-close-smooth` step 5
  sees it for a brainstorm's builder check and judge, a launched judge of a pair only has unit tests). Press ⚖ under a reply
  to launch a judge, then close the working agent while the judge still reads: no "Judge: …" row comes out in the Agent
  list, and the judge's tab is closed too. A judge you picked from the live list stays, as a row of its own.
- [ ] (arcterm) **A board left for another agent comes back as it was** (`BoardLeft` in `boardbubblesstore.ts`, `movedOffFit` in
  `boarddrawings.ts`; step 7i5 of `boards-chat` does it on a fixture board). On a real board with many drawings: open its
  chat as a column, go to an older drawing, pan a little, pick another agent, then press the board's row: the column, the
  place and the right panel are as you left them, with no jump as the column comes in. The same between two open boards.
- [ ] (arcterm) **A shape's name in Chat brings the board up with the chat beside it** (`showBoardBesideChat`; only a unit test).
  With a bubble's agent shown alone, click a dotted shape name in its reply: the board shows with that chat as a column.
- [ ] (arcterm) **An agent that builds its own design closes the brainstorm** ("Built without a run" in
  `skills/brainstorm/SKILL.md`; a rule for the agent, never seen followed). In a new agent, brainstorm something small,
  then tell it "làm luôn đi" instead of pressing Check with a builder: when it says the work is done, the Confirm the design
  card and the Brainstorm tab are gone, and they stay gone on its next turn.
- [ ] (arcterm) **Chat follows the end after it opens at a new turn** (`tailEventAfterJump` in `sticktobottom.tsx`; read from the
  code and 38 opens in `waveapp.log`, not reproduced in an app). Let an agent finish a short reply while you are on another
  one, open it (Chat is at the end, no ↓ pill), then send it a message or make the box taller: the end stays in view. Go to
  another agent and back: it is still at the end, not some 100 to 200 px above it.
- [ ] (arcterm) **An agent of a tied project wakes on its own Claude account on a slow machine** (`makeSwapToken` in
  `blockcontroller.go`; a unit test makes the tab lookup fail, no real slow wake). With the active account another one than
  the project's, wake a sleeping agent of that project while the disk is busy: the footer under its Chat names the
  project's account, also after its first reply. If `waveapp.log` says "error finding tab for block", that is the case.
- [ ] (arcterm) **The model menu opens over its label in the resume step** (`dropplace.ts`; seen in the `launcher` scenario
  with a long task, not with a resumed session; its `L-model-short` step was changed after its last run). In New agent press
  Resume…, pick a session with a long last message in a short window, press the model label: the menu is whole, above it.
- [ ] (arcterm) **A sent message stays in Chat while Claude Code's hook hangs** (`pendingIdleSince`, `PENDING_UNSEEN_MS` in
  `chatpending.ts`; unit tests on the times of agent dbb4e3cc, no real hung hook). On a slow machine send a message to an
  idle Claude agent, then a second one: both bubbles stay until the conversation holds them. Then send one, press Esc
  in the agent's terminal so Claude Code puts it back in its own box: its bubble goes about five seconds later.

## 2026-12-24
- [ ] (arcterm) **Chat keeps its turn when a board opens beside it** (`chatwidthhold.ts`; the `chat-scroll-keep` scenario
  hides and narrows the scroller itself, no real board). Scroll an agent's long Chat a little above its end, open its
  board: the Chat beside the board shows the same turn. Before, it jumped up some 9 turns.

## 2026-12-23
- [ ] (arcterm) **A reply that points at a section of a file** (`MATH_SECTION` in `claude/arc-mod/hooks/chatmath-core.ts`;
  only unit tested): in a new Claude agent, ask which section of a long markdown file covers something. Its reply names
  the file as `path:line`, and clicking it opens the Preview scrolled to that section.
- [ ] (arcterm) **A message queued while an agent wakes** (`afterWake` in `chatcomposer.tsx`; `agent-sleep` 4b2 saw the
  queue and a failed wake, not a real agent waking): message a sleeping Claude agent, and before it is back type a
  second message and press Enter. The box says "Queued · sends once … is awake", and about a second after the agent is
  back the second message goes by itself, as a message of its own after the first.
- [ ] (arcterm) **Many server ports fold into `+N`** (`ServerMark` in `statusdot.tsx`; a static page of the same flex box
  only): in the agent list, an agent with 6 or more server ports in a narrow sidebar shows whole ports and then `+N`,
  none cut at the edge; widen the sidebar and more ports show (`f52387d73`).
- [ ] (arcterm) **A message with a tab in it shows once in Chat** (`submitSteps`, `idledOutIds` in `chatpending.ts`; unit
  tests and typecheck only): copy two cells of a sheet, paste them into a Claude agent's Chat box on one line and send.
  The agent's terminal shows the gap as spaces, and the bubble goes as the message lands. Send another message: the
  first does not come back under it.

## 2026-12-22
- [ ] (arcterm) **Copy image and Save image… on a picture in Chat** (`chatpictureaction.ts`; `chat-code-box` step 1c2
  saw the menu and the copied PNG, not the save dialog or a real paste): right-click a picture in a reply. Copy image
  pastes into another app at the picture's full size; Save image… opens the save dialog with the file's own name, and
  the saved file opens. Do the same on an image pasted into your own message. A right-click on text beside it shows
  neither item.
- [ ] (arcterm) **Cache-miss words in the terminal and the notification** (`cache-core.ts`; unit tests only): in a Claude
  agent with over 20k tokens of context, switch the model and send a message. When the turn ends, the band above the
  prompt and Jarvis's bubble both read "Cache started over after a model switch. Nk tokens billed again.", with no cost
  and no tip; Chat's strip has both.
- [ ] (arcterm) **Opus 5.6 and Sonnet 5.6 in the model menus** (`MODEL_CHOICES` in `chatfootermodel.ts`; unit tests
  and typecheck only): open the model chip in a Chat's footer, then the New agent card's model menu. Both list Fable 5.2,
  Opus 5.6, Sonnet 5.6 and Haiku 5.5 on keys 1–4, with Opus 5.5 and Sonnet 5.5 under More models. Pick Opus 5.6: the
  agent switches with no Claude Code menu, and the chip reads "Opus 5.6" with its effort. `0d0ef911c`

## 2026-12-21
- [ ] (arcterm) **Brainstorm's edited lines show punctuation that changed** (`wordOps` in `brainstormmodel.ts`):
  rewrite a decision so one sentence only loses a comma or gains a `;`; the Brainstorm tab's review (and Chat's Confirm
  and check card) draws one edited line with just that mark struck or tinted, and no struck space stands alone.
- [ ] (arcterm) **Word marks split punctuation off a word** (`WORD`/`PUNCT` in `mdwords.ts`, `wordDiff` in
  `proseanchor.ts`): in a `.md` file's rendered diff on the Diff surface, an edit from `ngày,` to `ngày` strikes only
  the comma and `70967c11` to `(70967c11;` tints only `(` and `;`; a Doc review suggestion card and Doc review's
  Changes tab (`edgePieces` in `prosediff.ts`) show the same.
- [ ] (arcterm) **Chat keeps its place when the Agent panel draws beside it** (`chatwidthhold.ts`): with an agent's
  Files tab open on a file in the Agent panel, read a long Chat a little above its end, switch to another agent and
  back; the turn you were reading is still at the top, and `waveapp.log` has no `[chat-drift]` line for it (a
  `[chat-width]` line says the hold did the work). The CDP step narrows the column by hand, not the panel's real draw.
  `046acad06`
- [ ] (arcterm) **The Files tree's Open in Code, Open in Default App and Copy submenu** (`rowMenu` in
  `railtreepane.tsx`, `pathMenuItemsGrouped` in `pathmenu.tsx`): right-click a `.ts` file in an agent's Files tab,
  Open in Code lands on it in Code; on a `.pdf` or `.png` Open in Default App opens it in its viewer, and a `.ts` has
  no such row; hover Copy and each of Relative Path, Absolute Path and Name puts that text on the clipboard. The CDP
  scenario checks Rename, Delete and Send to Agent, not these.
- [ ] (arcterm) **A project can be tied to the /login account** (Settings → Agents → Claude account): with an added
  account checked, "+ Project account" → a project → your /login email. The project's row shows that email in its
  dropdown, a new agent there runs on /login (its account badge), and checking another account does not offer to
  restart that project's agents. `2ef72188d`.
- [ ] (arcterm) **Source and the line Diff open at each other's line**: open a long code file whose change sits far
  down in the File tab, scroll its Diff to the change, switch to Source (it shows the same lines), scroll Source a screen
  further, switch back to Diff (it shows those lines). `filetab.tsx`, `filetabdiff.tsx`; no fixture is long enough to
  scroll.
- [ ] (arcterm) **Chat's footer is shorter** (`short` in `chatfootermodel.ts`, `ContextRing` in `chatfooter.tsx`; unit
  test and typecheck only). An agent on Extra high: the chip reads `Opus 5.5 xHigh`, its menu still says Extra high. An
  agent on a 1M window past the warn line: the ring reads `16%` alone in amber, and hovering it shows the tokens.
- [ ] (arcterm) **The Chat drift line says the column's width and what grew inside each row** (`widthNote`,
  `insideChange` in `chatdrift.ts`; unit test and typecheck only). Switch to a long Chat you left near its end (77caa8d3
  jumped up ~3,000px on open on 2026-12-21): a `[chat-drift]` line now has `width A -> B` after `view …px`, and each
  named row ends `[nodes a -> b, kid n/m … +Npx]`. Same width and more nodes: a part drawn late; another width: text
  wrapping again. Scrolling a long Chat feels as before.
- [ ] (arcterm) **A markdown file's rendered Diff keeps its scroll place when you come back to it**
  (`filetabmddiff.tsx` `onScroll` + `savedScroll`/`saveScroll`; no scenario step reads it). Open a long plan file an
  agent edited from Overview's Files changed (a `docs/superpowers/plans/*.md` with changes far down), scroll the rendered
  Diff past the first fold, switch the panel to another file tab or to Overview and back: the Diff is where you left
  it, not at the top, and Source and Preview keep their own places.
- [ ] (arcterm) **A changed frontmatter in a markdown file's Diff shows as cards, not `---` lines**
  (`filetabmddiff.tsx` `fm()` over `FrontmatterCard`; no scenario fixture has a frontmatter). Open a markdown file
  whose `---` header an agent changed (edit a plan's `status:` line) from Overview's Files changed: the Diff draws the
  old header as a struck red card and the new one as a green card with the same fields as Preview's, never the raw
  `---` lines as a rule and a heading.
- [ ] (arcterm) **Sidecar's Resources column on your 1920 x 1080 screen** (`SidecarResourcesColumn`, e967d0045,
  `resourcesColumnFor`; CDP `F-column` emulates the size, the real screen and its scale were not tried). Maximize
  Sidecar on the 1920 screen: the right third shows the CPU, RAM and GPU charts in a row, arcterm's rows and Other apps
  with their icons, with no click; at 125% scale (1536 CSS px) it stays as before. Hover an app row: the × ends it.
- [ ] (arcterm) **A view that throws while it draws keeps the window alive** (`PanelErrorBoundary` in
  `errorboundary.tsx`, `rendererror.ts`; unit tests and the typecheck only, branch `fix/error-boundaries`). In a dev app,
  make `FileTab` throw (a `throw new Error("test")` at its top), open a file: the File panel shows "File hit an error and
  stopped drawing" with Try again, Chat and the tree still work, and another file draws once the throw is gone;
  `waveapp.log` has a `RENDER ERROR (caught, main)` line naming `FileTab` under `components:`. The same with a throw in
  `CockpitRoot`: the window shows "arcterm's window hit an error" with Reload window, not a blank page. The crash it
  came from: 2026-12-21 11:28:04, 19× `reading 'startsWith'`; v1.19.20's log named it at 14:05:47: `MarkdownImg`'s
  effect, an img the sanitizer left without a src (fixed on `fix/md-img-src`, the next item).
- [ ] (arcterm) **An image the Preview's sanitizer strips shows `[img]`** (`imgSrcStep` in `markdown-util.ts`; unit
  tests and the typecheck only, branch `fix/md-img-src`). Write a `.md` with `![a](D:/x.png)`, `![b](file:///C:/x.png)`
  and `<img alt="c">`, open it in the File tab's Preview: three `[img]` in their places, the rest of the document drawn,
  no "File hit an error" and no `RENDER ERROR` in `waveapp.log`. A `[d](D:/x.md)` link in it does nothing on a click.
- [ ] (arcterm) **The agent panel's held-width edge shows a resize cursor** (`RailHoldEdge` `cursor-e-resize`;
  not tried in the app, 62116307d). Open a wide tab on the agent panel (Changes), widen it, then switch to Overview:
  hovering the panel's left edge shows ↔ instead of the arrow, with the tooltip; a double-click shrinks it.
- [ ] (arcterm) **A turn's file whose disk copy has CRLF lands on its change** (`filetabdiffload.ts` sameText; unit tests
  and the typecheck only). In an agent's Chat, click a long file on the turn's file card whose last line ends
  in CRLF on disk and LF in git: the panel shows "Committed in …" over a diff folded to the changed hunks, not the file
  from line 1 with nothing marked.
- [ ] (arcterm) **The File tab's Diff gutter keeps 4-digit line numbers apart** (`lineNumberChars` in
  `diffoptions.ts`, lineHeight 18 and lineDecorationsWidth 14 in `filetabdiff.tsx`; unit test and the typecheck only).
  Open `PREREG.md` in the File tab's Diff: near line 1490 the old and new numbers read `1487 1487`, not
  `14871487`, and the `+`/`-` has a gap before the text.
- [ ] (arcterm) **A message with hidden characters shows once** (`chatpending.ts` HIDDEN; unit tests and the typecheck
  only). Copy a Facebook post (or any text with a zero-width space) into Chat's box as a long paste and send it, to an
  idle agent and to a new agent from New agent: once the transcript takes it, one bubble of yours stays, not two.

## 2026-12-20
- [ ] (arcterm) **A proposed plan shows on the agent's sidebar row** (`planReviewsByAgent`, the `data-agent-plan-review`
  chip in `agenttree.tsx` ParentRow; unit tests and the typecheck only). Have an agent linked to an initiative run
  `wsh effort chunk add <effort> "x" --proposed`: within a poll its row's second line reads an amber `1 to review` left of
  the columns, and no Close ✓. A click selects the agent and opens the rail's Initiative tab on Plan to review; Accept or
  Drop it and the chip goes at the next poll.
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

## 2026-12-20
- [ ] (arcterm) **Sidecar's S comes back to the full window** (landed by hand: the run's Final passed 46 of 47, and
  `sidecar-small` step 15 failed). Open Sidecar on the second screen at its full size, press S for the small form, then
  S again: the window returns to the size it had, unpinned, showing the full dashboard, and the main window keeps its
  size and focus. Then `task verify:ui -- sidecar-full sidecar-small`. Commit: Merge A simpler Sidecar (run 273f053f).
- [ ] (arcterm) **The first Jarvis open after a launch draws at once** (`briefingstore.ts` preloadBriefing; the open
  joins the load already on its way through `startBriefingFeed`). Launch arcterm, wait 10 s, open Jarvis: the briefing is
  there with no loading wait. Open it within the first 5 s instead: one load, no second `JarvisStateCommand` starting
  the wait over. Then `task verify:ui -- jarvis-preload`. Commit: Merge branch 'perf/jarvis-preload'.
- [ ] (arcterm) **An open Pasted card draws a pasted note as markdown** (`chattagblock.tsx`). Paste a note with
  headings and a list into an agent's prompt, send it, open its Pasted card in Chat: headings and bullets render; a
  pasted log or code stays plain monospace. Commit: fix(chat) an open Pasted card draws a pasted note as markdown.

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
  9% · resets at 14:30", "Weekly 98% · resets Sun 20:00". RAM moves about every 2 s, CPU every 5. The app bar has no Claude 5h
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
- [ ] (arcterm) **The quota is beside New on a wide window** (`usagemeters.tsx` `HeaderFigures`; `app-bar-narrow` was updated and
  not run). From 1536 CSS px: each provider's logo, then a 5h and a wk bar with a tick for the time passed, the percent
  and the 5h countdown, in one box with CPU and RAM before New, a click opens
  Consumers by spend under it, and the footer has none of them. With two providers and the sidebar open the
  agent's header still fits.
- [ ] (arcterm) **New agent in the guides: four pictures still show the old dialog** (words only; a run takes no screenshot).
  The guides' text describes the project list and the task card, but `docs/guide/images/agent-launcher.png`,
  `getting-started-new-dialog.png`, `orchestrator-new-orchestrate.png` and `plan-launcher-preview.png` are the old
  three-column dialog. Retake them on the dev app (New agent on Claude Code with a task; New run on Orchestrate, from a goal
  and from a plan file), and reword the alt text of the last three, which still describes the old pictures.
- [ ] (arcterm) **A long message between two Claude sessions scrolls in its own box** (`agentmessagecard.tsx`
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
- [ ] (arcterm) **Diff's changed lines carry a solid edge, side by side too** (`tailwindsetup.css` diff edges,
  `monacotheme.ts` washes). The `diff-compare` shot showed unified view only. Open a modified file in Diff, press ⇧D for
  side by side: each removed line on the left has a red bar at its margin, each added line on the right a green one,
  and the left side's blank space across from added lines has no bar. A new file shows no bars at all.
- [ ] (arcterm) **Doc review marks a whole added paragraph with one bar, not a highlighter** (`docreviewview.ts`
  `addedMark`, `docreviewpane.tsx` `ADDED_EDGE`). `doc-review-mode` step 0b saw a new file read plain; the bar itself
  is not on any shot. Ask a review of a markdown file the agent extended with a new section: the new heading and each
  of its paragraphs have a thin green bar at their left, clear of the pencil that shows on hover, with plain text;
  a sentence added inside a kept paragraph keeps its green word tint.
- [ ] (arcterm) **A session row's rename box logs how it closed** (`rowrename.tsx`, `rowrenamelog.ts`). Not tried in the
  app. Rename an agent row and press Enter: waveapp.log has `[rename] saved tab=… name="…" from="…"` next to wavesrv's
  `SetMetaCommand: tab:… | meta keys=[session:label]`. Escape logs `cancelled`; a box that vanishes while you type logs
  `dropped`. Asked for after a rename made before the 2026-12-21 13:49 restart never reached wavesrv.
- [ ] (arcterm) **New agent's `+` menu and the room it gives the labels** (`launcheragentfields.tsx`, `launchercard.tsx`
  `beside`; unit tests and a static page of the row's flex rules only, the updated `launcher`, `launcher-resume` and
  `launcher-session-peek` scenarios have not run). `task verify:ui -- launcher launcher-resume launcher-session-peek`,
  then by hand: open `+` and Add a flag, tick two flags, press Escape twice: the list shuts, then the menu, and typing
  goes on in the Task box. Pick Attach files: the file picker opens and the menu is gone. With two accounts and a full
  email the model label is whole, also with `CPU busy` on the row.
- [ ] (arcterm) **A prompt tells Claude which drawing of the open board is in view** (`claude/arc-mod/hooks/boardview-core.ts`,
  `wsh board view`, `boardinview.ts`; unit tests, and step 1c of `chat-board-ref` for the cockpit's answer; a real Claude
  has not been prompted with it). In a new session with a board beside its Chat, open drawing 3 and ask "what is this
  about?": Claude answers on that drawing with no `wsh board` call. Select a box in Edit and ask about "this one". Ask
  something unrelated: the reply does not bring the board up. Sending feels no slower. Steps 1b, 2 and 3 of
  `chat-board-ref` fail on 9fcc713d5 without this change too (the agent's window does not open over the board).
- [ ] (arcterm) **Another machine's agents, live** (`pkg/peer/live.go`, `peertree.ts`, `peerpane.tsx`, `peerask.tsx`; Go and
  unit tests only, the new `peer-tree` scenario has not run, and nothing has crossed a real `tailscale serve`).
  `task verify:ui -- peer-tree`, then with this version on both machines: a turn that ends over there turns its row idle
  within a second or two and counts as unread; an `AskUserQuestion` there is answered from the page here and the agent goes
  on; the rail lists the same changed files as that agent's own rail there, and opens one of them; a Bash prompt there is allowed from its page and the command runs; **+** on the block starts an
  agent there whose page opens; while it works, its page shows its words as they are written; a prompt sent from its page shows one Working line from Enter to the end of the turn, with no other status before, between or after (step 5e4 of `peer-tree`, not run yet), and Waking… first when it was asleep; put that machine to sleep and wake it: the block says offline within a minute, then comes back by itself.
- [ ] (arcterm) **Ignored files and a download from another machine** (`wshserver_peerfiles.go`, `peerrail.tsx`; Go and unit
  tests, and step 4c of `peer-tree` against a stand-in machine; nothing has crossed two real ones). With this version on both: an
  agent's Files tab there shows its ignored folders dimmed, and one opens to what it holds; a path in its reply opens the
  file at its line; Download on a file over 512 KB puts it in Downloads here (macOS asks once for access to that folder),
  and a second one is saved as "name (1)".
- [ ] (arcterm) **Pins and later marks across two machines** (`wshserver_peermarks.go`, `peerblockview.tsx`; Go and unit
  tests, and step 3b of `peer-tree` against a stand-in machine; nothing has crossed two real ones). With this version on both machines: pin an agent over
  there and it moves to its project's top here within a second or two; pin and mark one from here and its row over there
  changes too, without a reload; press the ribbon here, then Undo, and the mark keeps its old age; a sixth pin is refused
  with the oldest pin's name; the × on a sleeping row asks, then closes that agent there.
- [ ] (arcterm) **Spotlight on Chat** (`chatspotlight.ts`, `chatspotlightview.ts`, `tailwindsetup.css` `data-spot-dim`; unit
  tests only, the new `chat-spotlight` scenario and the changed step 6e of `chat-focus-read` have not run).
  `task verify:ui -- chat-spotlight chat-focus-read asking-jump peer-tree`, then by hand with the mode on: 35% is faint but still
  readable on your screen, in your theme and in a light-text one; the frost of a row's menu, the quota panel, the job queue
  and New's dialog looks as it does with the mode off; moving from the list into its menu never blinks the list; a pinned
  app in the right panel lights the panel while you click in it; a split keeps every cell and the docked terminal full, and
  turning the mode on moves or resizes no terminal; another machine's page turns white and fades its surroundings with
  `Alt+Shift+R`, and its asking row stays full; Focus read on together with it; reduced motion switches at once.
