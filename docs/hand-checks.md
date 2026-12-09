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

Older parts: [part 14](hand-checks-14.md) · [part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) ·
[part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) · [part 9](hand-checks-9.md) ·
[part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) · [part 5](hand-checks-5.md) ·
[part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) · [part 2](hand-checks-2.md) (oldest).

## 2026-12-09
- [ ] (arcterm) **The chat footer's menus open from the body** (`chatfooter.tsx` ChipMenu; end state seen in
  `boards-chat` 7e1 and `overlays-frost-chat`, motion not traced). In a board's bubble window, click the model chip:
  the menu scales up from the chip's corner as before; hover Effort and the list slides in whole to the menu's left,
  over the board; click the chip again and the menu shrinks back into it, no copy left behind. Switch to another surface
  with the menu open (Ctrl+number): it is gone there and comes back closed.
- [ ] (arcterm) **A board's bubble lights its board's row on hover** (`agenttree.tsx` BoardRow `data-tree-board-lit`,
  `boardbubblesstore.ts` bubbleHoverProps; typecheck only, never run in the app). Pin an agent that is a bubble of a
  board (its second line reads `project › <board>`) and hover its row: the board's row further down takes the hover
  wash at once and loses it when the pointer leaves, with no fade trail across rows. The board in front (already
  selected) does not change; an agent on no board lights nothing.
- [ ] (arcterm) **Show earlier steps by 10 turns and stays drawn across a switch** (`chatconversation.tsx` showEarlier,
  `earlierTurnStart`, `transcriptplace.ts` drawnFrom; unit tests only, never run in the app). In a long agent heavy with
  tool calls, the pinned prompt bar counts N turns; a press of Show earlier makes it about N+10, not the whole session,
  and what was in view stays put. Scroll up to the top by hand: 10 more each time. Switch to another agent and back:
  the count is what it was, and the view does not jump as the earlier lines are read again. In a Claude agent each
  press draws without a wait even deep in a long session (it reads only those turns: `readTranscriptTurns`,
  `beforeturns`); in a Codex agent Show earlier still works, reading lines as before.

## 2026-12-08
- [ ] (arcterm) **A sleeping agent keeps its row where it was** (`agentsidebarmodel.ts` projectTree, `flatlist.ts`;
  the "N asleep" group is gone). Unit tests only; the `agent-list-flat` step 6 and `rail-blocks` step 10 scenarios were
  rewritten but not run. Let an agent fall asleep (or Sleep it) in By work, Flat and By project: its row stays in its
  block or folder, dimmed with the moon, with no slide to the foot; no "N asleep" row anywhere. In By work a sleeper with
  no block sits in Other, and the grouping turn may file it once. Alt+digits still reach it.
- [ ] (arcterm) **A finished compaction adds no unread turn** (`unreadagents.ts` compactingIds/nextUnread; unit tests
  only). Type `/compact` in an agent, switch to another agent before it ends: when it ends, the first agent's row and
  the Agent badge gain no count, and opening its Chat shows no "1 new turn" rule. Let an agent auto-compact in the
  middle of a turn off screen: the turn's end still adds one.
- [ ] **(arcterm) A judge's reply shows no `arc-answer` code block** (`pairrelay.ts` bodyOf, `agentpair.withoutAnswer`).
  Open the working agent's Chat of a pair whose judge answered a question card: the judge's reply card shows its
  edits card and prose, no ARC-ANSWER code block (an older relay too); Text as relayed on a new relay holds no
  `arc-answer` fence either. Start a pair on a reply whose arc-pair list has an A item: the judge advises on it with a
  `keep A<n> — …` row in its edits, not in an `arc-answer` block.
- [ ] (arcterm) **A double-click on an agent shown alone keeps it alone** (`agenttree.tsx` openRow, `boardbubbles.ts`
  aloneOnDoubleClick). Pin an agent that is a board's bubble and open the board: a double-click on its row shows its
  chat the whole stage. Scroll its Chat up, then double-click the row again (in the Pinned block too, and once with the
  board closed): it stays the whole stage and Chat goes to the bottom; the board and its bubble window do not come back.
- [ ] **(arcterm) Opening a board moves no agent in the tree** (`markBubbles`, `BoardRow`, `bubbleWhere`). In By
  project, pick a top-level agent whose tied board has a row, click the board's row: the agent's row does not move or
  indent, and its second line says ` › <board>` (no fold, count or `reads …` line on the board row, which shows only
  its name; its tooltip still says `· reads <chat>`). Drag another agent onto the board: same. Click ` › <board>` on a
  row: the board opens. Let a bubble sleep 5+ minutes: it stays a row with its mark, never in "N asleep". A long board
  name truncates on the line, with the full name in the tooltip. Fold the tree: the peek card lists the bubbles as
  plain rows, with no board frame.
- [ ] (arcterm) **The initiative pane keeps its width when a scrollbar appears** (`railinitiativepane.tsx`,
  `[scrollbar-gutter:stable]` on `data-rail-initiative-scroll`). In an agent's rail, open the initiative pane on a
  short initiative, then open a chunk's status menu so the pane overflows: the title, progress bar and chunk cards
  keep the same right edge before and after the scrollbar shows.
- [ ] (arcterm) **Closed streams let go, and an asleep agent off screen drops its pane** (`wshrpcutil-base.ts`, `wshrouter.ts`, `panemounts.ts`; unit tests only, never run in the app). After two hours of normal use the `[census] wiring` line in `waveapp.log` keeps `open rpcs` in the tens, not climbing past a hundred, and its brackets name what is open. Let an agent fall asleep, switch away from it: the `[census]` terminal count drops by one. Open it again: its Chat (or its sleeping transcript) shows at once and its terminal under it holds the old output. Wake an agent from the rail while another is focused, then open it: its terminal shows the new session running, not a blank pane.
- [ ] (arcterm) **A Chat row that slides in keeps no height of its own afterwards** (`stylerun.ts`, used by Chat's
  `Arriving`, the working line in `chatpane.tsx` and Review's `FoldBody`; proved in headless Chrome against motion
  12.40, never watched in the app). In a paired agent's Chat, let a judge reply arrive, then the next one: the older
  card folds, the newer opens, and the agent's reply under each card starts below it, never under the card. In DevTools
  no `[data-chat-item]` row keeps a `style` attribute once it has slid in. A new message still slides in and fades as
  before; the working line under your message and a file opened in Review still open on the spring.
- [ ] (arcterm) **Open in the panel from a background task's peek** (`backgroundtaskpeek.tsx`, typecheck and the
  command's unit test only). Click a detached command's row in the Agent tree (or a background shell's), then the panel
  icon left of the peek's ×: the peek closes and a terminal docks under the agent, printing the log's last 500 lines and
  then each new one as it comes (on Windows via `powershell … Get-Content -Wait`, in whatever shell the terminal opened).
  A row of a plain terminal docks under the agent in view. Ctrl+C ends the follow; the button is absent with no log.
- [ ] (arcterm) **The app bar's mode button by keyboard, and the bar when its width changes** (`railmodebutton.tsx`; the
  `rail-mode` scenario clicks and checks end states). On the Agent surface Tab to the button beside the project filter:
  it takes a ring inside its box. Enter opens the menu with the current mode focused, ↑/↓ move between the three rows,
  Enter picks and puts focus back on the button, Escape closes it the same way and the Agent surface stays put. Flip By
  work → No grouping: the button narrows by about 50px at once, the project half does not move, and the search box in
  the middle takes the room with no flash. With the Christmas theme on, the lights still hang between the bar's boxes
  and clear the wider split.
- [ ] (arcterm) **Move to block and the new block's name box: by keyboard, and their motion** (`agenttree.tsx`; the
  `rail-blocks` scenario drives the menu and the box with the pointer and checks end states, and the box was shot after
  it settled, so its motion was never watched). Right-click an agent in By work: ↓ to Move to block, → opens its submenu
  with the first pickable block highlighted (your own block is ticked and skipped), Enter files the agent there. In the
  submenu ↓ to New block… and Enter: the name box opens above the agent's row on the spring (its height grows from 0 and
  the rows below make room as it grows, none sliding over another) with the cursor in it. Type a name and Enter: the box
  folds while the new divider (count 1) shows right before the block the agent left and the agent's row travels under it.
  Escape, or Enter on an empty box, folds it with nothing changed. Open the box, then right-click another agent: the first
  box closes. With reduced motion on, the box opens and folds at once.
- [ ] (arcterm) **A real grouping turn, and the blocks' motion in By work** (`scenarios-rail-blocks.mjs` scripts the
  page's `AgentGroupCommand` and checks end states, so no real model reply has ever filed a block, and no motion was
  watched). With a Background AI key set, open three agents on one topic and two on another: about 3 s later the rail
  files them under labels the model made, each divider with its spark mark, and a later agent on the same topic is
  filed under the label already drawn. An asking agent's block rises to the top of the list and drops back when it is
  answered; dragging a divider shows the accent line between blocks and the blocks swap with no flash; Rename and
  Merge into… from a divider's menu keep the block at its row. With reduced motion on, all of it is at once. Also
  `public/whatsnew/`: the `rail-blocks` scenario's What's new picture lands there untracked (`shot: none` names none), so
  look at it, then delete it or give the CHANGELOG line its file.
- [ ] (arcterm) **The pinned block's motion in By work and Flat** (`agenttree.tsx`; the `rail-pinned` scenario checks end
  states, not motion). Pin an agent with none pinned: the block opens above the list on the spring (its height grows from
  0, no jump), the agent's row fades out of the list below and shows in the block at once, and the list slides up under
  it. Unpin the last one: the block folds shut while the row shows in the list, so for about a third of a second the
  agent reads in both places and fades from the block. Pin and unpin twice fast: it ends in the state of the last
  press, nothing stuck half-open. With reduced motion on, both are at once.
- [ ] (arcterm) **A block's divider by keyboard and its Grouping-is-off line** (`agenttree.tsx`). Tab to a label block's
  divider (the model's or one you made, not an initiative's or Other): it takes a faint highlight, and Shift+F10 opens
  Rename / Merge into… at it. Remove the Background AI key, open an agent with no initiative, wait for the grouping
  turn (3 s + the call): the "Grouping is off: it needs a Background AI key" line opens under the Other divider on the
  spring, and a press on it opens Settings → Background AI.
- [ ] (arcterm) **Chat's place survives a dropped window**: in an agent with a long conversation, scroll Chat up a few
  turns (not to the end) and note the prompt bar's n/N; open 13 or more other agents (or a board with that many), then
  come back to it and open it from a board's bubble too. Each time Chat opens on the same turn, not one far above it
  (`transcriptplace.ts` anchor, `chatconversation.tsx` restore). The `[chat-place]` / `[chat-show]` lines in waveapp.log
  say where Chat put its view: copy them into a bug row.
- [ ] (arcterm) **Skipped chunk colour**: open an agent's Initiative tab on an initiative with a skipped chunk; its
  segment in the progress bar is a faded violet, set apart from the green done ones and the grey pending ones, in the
  dark theme and a cool one (`briefrowviews.tsx` `SEGMENT_BG`).
- [ ] (arcterm) **Delete the hand copy of the grill-me skill** once arcterm has been rebuilt and `task install`
  has run: `~/.claude/skills/grill-me/SKILL.md` (and its folder). The copy was put there so `/grill-me` works
  before a build; after the install the arc mod has the real one as `/arc:grill-me`, and two skills declaring
  `name: grill-me` sit side by side. Check `/arc:grill-me` is listed first, then delete the copy.
- [ ] (arcterm) **The What's new picture for Ask in side chat is still `shot: none`** (the CHANGELOG line that opens
  Added: select a passage in Chat, press `a`). A run can't take it: with the Ask tab open on an answered question in
  the dev app, run `node scripts/whatsnew-shot.mjs rail-ask --selector 'aside[aria-label="Agent details"]'` and
  replace the `<!-- shot: none -->` in that line with the comment it prints.
- [ ] (arcterm) **The Ask tab's motion** (`railaskpane.tsx`; the CDP scenario `rail-ask-side-chat` checks end states,
  not motion). On a live Claude agent, select a passage in Chat, press `a` and ask a question: the tab fades in when
  the first question is asked; its green dot on the tab and the state line's dot ("Answering · N s") pulse while the
  turn runs; the caret at the end of the streaming text pulses; nothing jumps when the answer finishes.
- [ ] (arcterm) **The Ask tab's layout against the canvas `rail-ask-side-chat`**, at the rail's 300px: the quote above
  the question's bubble, the answer, the button that puts it into the chat box, the red failure line when a turn
  fails, and the box locked while a turn runs and open after it.

## 2026-12-07
- [ ] (arcterm) **A session Claude's safeguards moved to Opus 4.8 says so** (`readSafeguardSwitch` in
  `wshcmd-agenthook.go`, `safeguardmark.ts`). A real flag can't be staged: the next time Claude Code writes "Opus 4.8
  is answering instead" for the whole session (a second flag), the agent's header should read a shield, then
  `opus 4.8 · safeguards` (`opus 4.8` in a narrow cell), and Chat's model chip a shield before Opus 4.8. Both
  tooltips should say "moved it from Opus 5.5 to Opus 4.8 at HH:MM". After `/model claude-opus-5-5`, both marks
  should be gone by the next tool call. A first flag that Claude Code answers once on 4.8 should show no mark.
- [ ] (arcterm) **A dead launch reads quietly, a Restart boots into "Starting…", and a lead that ended keeps its Idle line
  after a reload** (`notifyevents.ts` launchDied, `chatempty.ts` relaunching, wavesrv's exit idle event; run ca29b0aa).
  `agent-start-failed` (steps 1c, 5d, 9) stages the starts, the relaunch's controller status and the reload, so three
  things stay unwatched. (1) Press Restart on an agent that exited before its session, with a real harness: Chat reads
  "Starting Claude Code…" while it boots, then its session opens with no "Finished" toast and no unread count. (2) Put
  arcterm in the background (another app in front), then let an agent exit before its session or fail to start: the OS
  raises no "Finished" notification. (3) End an orchestrator lead's process after its session (its tab stays), then
  reload arcterm: the lead keeps its own Idle line and stamp, and does not read "Exited before it started a session".
- [ ] (arcterm) **A board you drew on by hand keeps your shapes loose when the drawer answers on it**
  (`boardearlier.ts`, wavesrv's board read now carries `drawnts`). Final's scenarios run on stubbed board commands, so
  the real wavesrv read is unwatched. Make a board, draw two shapes on it in Edit, close it, then ask the drawer to draw
  on it from Chat (`@board`), once with the board closed and once with it open: your shapes stay outside any frame and
  the answer is drawing 1. Then undo that turn (the card's Undo), close and reopen the board: your shapes are still
  loose, with no "Earlier drawings" chip. An old board the drawer drew on before drawings were frames still opens as
  1 Earlier drawings.
- [ ] (arcterm) **Toasts arriving together open their places on the spring and never draw over each other**
  (`notificationtoasts.tsx` slots). Raise three toasts at once (three agents finishing in one moment, or a few quick
  errors), then dismiss one while another arrives, and push one more while the last is still opening: each toast's
  place opens on the spring with no jump, the older ones glide up with it, and once everything has settled every
  toast's shadow is not cut at the slot's edge, including one whose opening was cut short. With Windows animations
  off they appear and leave at once. The `notification-toasts` scenario samples every frame for overlap; the feel is
  yours.
- [ ] (arcterm) **A table in Chat keeps its planned columns while the reply streams and while the panel is resized**
  (`chattable.tsx`, `tablecolumns.ts`). Ask an agent for a 4-column comparison with two long prose columns: as rows
  arrive, a short column (a rank) stays on one line and no long column drops to a word a line; drag the Chat panel
  narrower and wider, and the columns re-share the width each time (below ~600px the table scrolls in its box). The
  `chat-table` scenario checks a finished reply only.
- [ ] (arcterm) **A step in the screenshots viewer's Steps panel opens and folds on the spring** (`finalshotsviewer.tsx`
  StepsDrawer, StepBody). Open a Verify or Final check viewer with Steps on, click a PASS row twice slowly, then twice
  fast; do the same on a failed step's "State read" and "Raw JSON": each grows down and folds back up, never snapping
  or sticking half-open, and a long Raw JSON box scrolls inside itself. The `final-shots` scenario checks the end states
  only (4b, 4c).
- [ ] (arcterm) **A `/btw` asked mid-turn answers only the side question** (`btw-core.ts` btwPrompt). In Chat, give
  an agent a request that takes a while, and while it works send `/btw <an unrelated question>`: the btw card answers
  that question alone, with no draft of the running request and no "two questions" opening. Commit 24ece2d5b.
- [ ] (arcterm) **A send to an exited agent from its Cockpit card after a real reload, and to one still starting**
  (`agentcomposer.tsx` useAgentSend, `chatpending.ts` wakeFailure; run cdcbc119). The `agent-start-failed` scenario
  stands in for the reload by clearing the store and stages the wake's "not asleep" answer. Reload arcterm with an
  agent that exited before its session, open its Cockpit card's composer and send a line: the text stays in the box,
  the toast says it exited before it started a session and has a Restart button that starts it again, with no "not a
  live agent session" text. Send to an agent the moment it launches: a send that fails says it is still starting, not
  that its process exited.
- [ ] (arcterm) **Skipped chunks stay in the Initiative tab's bar, in a lighter grey** (`initiativepopovermodel.ts`
  popoverProgress, `briefrowviews.tsx` SEGMENT_BG). Unit tests only. Open the rail's Initiative tab on an agent of an
  initiative with skipped chunks (Kael sync 12-04): the count beside the bar has the Chunks list's total (`36/51`,
  done and skipped together), the skipped chunks' segments are a lighter grey than the pending track, and the header
  ◇ chip and a split cell's bar read the same count.
- [ ] (arcterm) **A judge stays out of Claude Desktop's import** (`pairlaunch.ts` JUDGE_ENV, `cockpit-actions.ts`
  env, 5a7afc151). Unit tests only. Open a new judge for an agent and let it answer once: the first record of its
  transcript under `~/.claude/projects/<slug>/` has `"entrypoint":"bench"`, its row still reports in (status, verdict
  folded in the worker's Chat), and Claude Desktop's Help → Troubleshooting → Import Claude Code CLI Sessions… no
  longer counts it.
- [ ] (arcterm) **A subagent's Agent step in Chat, against a real Claude session.** Not watched moving: the plan's
  `agent-subagents-transcript` scenario checks the `↳` line's cross-fade (step 2b) and the end states, and runs in the
  Final, but nothing watches the line arrive. In a live Claude agent's Chat with its stretch open, have it start an
  Agent call (an Explore, then one with `run_in_background`): within a couple of seconds of the child's file appearing,
  the step gets a muted `↳ <its call> · <elapsed> · N tools` line that grows in on the spring (the step row's own
  bottom padding gives up 5 px in the first frame, the one step in it: say if it reads as a jump), its type heads the
  step in place of a generic name, and Open sits before the spinner. Each new call
  cross-fades into the line; when the child ends the spinner is gone and the line reads `↳ done · …`. Open shows its
  interior, Esc comes back, and the same Open is on the child's finish notice. A long call (a long path or pattern)
  truncates with the full line as its tooltip and Open stays in view.
- [ ] (arcterm) **Held agent's bar stays on one row on Windows** (`heldpane.tsx`, Add button capped at
  240px). Hold an agent whose suggested initiative has a long title, with the Agent surface wide (bar at its
  760px): the machine line, Remove, "Add to …" (cut with …, full title in its tooltip) and Start now `Enter` sit on
  one row; in the narrow float beside the tree the bar still wraps, Start now last.
- [ ] (arcterm) **New agent: project search lists every project** (`shownProjects` in
  `frontend/app/view/agents/launchermodal.tsx`). With more than nine projects, press / or click "+N more":
  every project shows as a chip, the row scrolls inside its three-line height, ↓ then ← → walk them all; Esc closes
  the box and the row folds back to the last used.
- [ ] (arcterm) **Jobs popover: a capped RAM figure says "capped"** (`sizeLabel` in `frontend/app/cockpit/jobqueue.ts`,
  `jobpeaks.RAMShare`, branch `fix/jobqueue-idle-head`). With a command whose kept peaks × 1.2 pass a quarter of the
  RAM queued (record one with a big peak, or wait for one), its row reads "<quarter of RAM> capped", the tag sits
  where "measured" did without widening the row, and the tooltip names the cap and the uncapped figure.

## 2026-12-06
- [ ] (arcterm) **Hand off to the conductor: the card goes once handed off** (`handOffKickoff` in
  `frontend/app/view/agents/brainstormsend.ts`, `readHandedOff` in `brainstormpoller.ts`, commit a7df81890). In a
  conductor's Chat whose initiative is already handed off, after a reload: no "Hand off to the conductor" card, no
  Hand off bar in its Brainstorm tab, and the agent card does not read as waiting on you. On a fresh kickoff, press
  Hand off: the card leaves at once and the conductor gets `brainstorm: approved` once.
- [ ] (arcterm) **Chat's exited state opens under the title without stepping it, and nothing moves under reduced
  motion.** The `agent-start-failed` scenario reads the state, the peek and Restart on a stand-in process; the motion
  was not watched. Open an agent whose process ended before it reported a session (a harness that exits at launch, an
  empty conversation). The title ("Claude exited before it started a session", with the harness's name) stays where it
  is while the peek (the last lines it printed) and the Restart button open under it on the spring; the peek may open a
  moment after the button. With the system's reduced motion on, they appear with no movement. Commit: eaf37d2da.
- [ ] (arcterm) **Restart in Chat's exited state folds the peek away and the flow bar runs.** Same agent: press Restart.
  The peek and the button fold away on the spring, the mark pulses and the flow bar runs as `starting`; if the process
  ends again before a session, the exited state returns the same way, with the new exit and time. A second press while
  it starts does nothing. Commit: eaf37d2da.
- [ ] (arcterm) **A past Final round opens to its verdict text.** The `kael1113-final-stage` scenario seeds the rounds;
  a real run's second round was not watched. On a run whose Final verifier gave a verdict and then went another round,
  open the Final stage pane and a past round: it opens to the verifier's whole text with no jump (a failed round to why
  it failed first), and an ended stage that passed shows its text under the outcome. Commit: 78660611c.
- [ ] (arcterm) **The Tests card sits above a running step's output, and its "N more" opens the rest.** Needs a Final
  step running `go test`, vitest or final-verify output: once the output parses, the card (Tests, the runner, passed /
  failed counts, a row per failure) appears above the tail, and the scrolled tail keeps its place under it. With more
  than 5 failures, "N more" opens them all with their whole messages (the body scrolls past 260px) and "show less"
  folds them again. Output that does not parse draws as before, with no card. Commit: 78660611c.

- [ ] (arcterm) **Memory: what Arc applied after a check, and Undo all** (`AutoBatchLine` in
  `frontend/app/view/agents/setupmemory.tsx`, `pkg/memhygiene/auto.go`, branch of run f4d78e2d). The new
  `setup-memory` step 1i2 (`node scripts/cdp/final-verify.mjs setup-memory`: the verify-mem-auto project's line reads
  "Arc applied 2 routine changes after the check", "MEMORY.md 5 → 3 lines", "Undo all 2"; Undo all brings both
  memories and their index lines back and the rows read Kept) has not run: the run's agent runs no CDP. Live: Check now
  on a project whose memory has a stale date or an unlinked memory; when the check ends the note reads "Checked · Arc
  applied N · …" and a line under the project header says what it did. Watch Undo all: the line folds up and the index
  cards below move up with it, no jump at the end; with reduced motion it goes at once. A second click while the undo
  runs does nothing (the button is disabled). Undo one change from its card: the line reads "· 1 undone since" and its
  button "Undo" or "Undo all N-1". Make an undo fail (write a file by hand where Arc deleted a memory, then Undo all):
  the red alert names the project and says how many it undid before stopping.
- [ ] (arcterm) **A run card's turn chip appears in its header and changes tone.** The `cockpit-run-picks` scenario
  reads the chip's text, tone and tooltip, never the chip arriving. Start a run from an agent's session (`wsh runs
  start` in it) whose plan has a gated task, and watch the run's card on the Cockpit while that session still works
  and the gate is reached: the header row gains a muted `Review task · <session> has it` chip (its tooltip says it
  comes to you when the session ends its turn), and the card does not light up. End the session's turn (or let it idle
  at its prompt): the chip becomes `Review task · your turn` in the warning tone. Look for the chip to appear and
  swap without the header's status line or buttons jumping, and `+N` to join it when a second wait stacks. Commit:
  feat(cockpit): Kael sync cockpit picks, task 6: the run card says whose turn.
- [ ] (arcterm) **A run card whose wait turns yours re-deals on the grid's layout spring.** Same run, same moment: when
  the chip turns `your turn` the card gets the warning border, shows under the Asking tab and takes its needs-you share
  and column slot, which the grid moves on its layout spring, as it already does for an ask. Look for the card to slide
  to its new place and size rather than jump, and for no card beside it to be squashed or flicker while it does. Nothing
  watched a wait, rather than an ask, trigger it. Commit: feat(cockpit): Kael sync cockpit picks, task 6: the run card
  says whose turn.
- [ ] (arcterm) **A live worker row's diff chip appears at its end.** The `cockpit-run-picks` scenario sets the stat in
  the store and reads the chip's text and its press; nothing watched git feed it. On a run whose worker is editing
  files, watch that worker's row on the run card: once the worker's first edit has been read (a few seconds, then at
  most every 30 s while it works) `+a −d` appears at the row's end beside its tag, in the lead chip's shape, without
  the label or the tag jumping. Press it: that worker is focused and the Diff opens scoped to it. A done or waiting row
  shows none. Commit: feat(cockpit): Kael sync cockpit picks, task 8: a live worker row shows its diff stat.
- [ ] (arcterm) **The rail's MCP servers and Skills switches against a real Claude session.** Only the
  `rail-session-toggles` scenario has driven them, with the page standing in for the arc mod; no real mod has
  answered a measure, run `/mcp`, or seen a skill override land. On a live Claude agent with an MCP server or two,
  open the session breakdown (click the tokens row): the MCP servers and Skills parts fill within a second or two, a
  claude.ai connector reads under its `claude.ai X` name, and a server you turned off in `/mcp` reads off. Turn a
  server off between turns: the row says pending, then off, and the agent's `/mcp` shows it disabled; turn it on mid-turn:
  the row says Claude runs /mcp only between turns. Turn a skill off: `.claude/settings.local.json` in the agent's
  folder gains `"skillOverrides": {"<name>": "off"}` and the row lands on off within ~3 s. Watch the pending word come
  and go, the reason fold in under the row and out again on the next toggle, and the breakdown's height as the parts
  replace their skeleton. Then take the What's new picture (`node scripts/whatsnew-shot.mjs rail-session-toggles
  --selector "[data-rail-session-toggles]"`) and swap the CHANGELOG line's `shot: none` for it. Commit: this run's land.
- [ ] (arcterm) **A board drawing laid out as a graph, live.** Neither the new `board-graph-layout` scenario
  (`node scripts/cdp/final-verify.mjs board-graph-layout`: a graph answer lands with no label on another, an edit with a
  graph draws the drawing again in its frame, a Vietnamese graph lands in Nunito) nor a real drawer turn has run: the
  run that ported it was an Arc run agent, which runs no CDP. Run the scenario, then on a real board ask "draw the
  lifecycle of a worker" and "add a retry state": the boxes fit their words, no arrow label sits on another or across
  a box, and the second answer replaces the drawing in place. Kael sync 12-04 chunk 9.
- [ ] (arcterm) **A real judge answers with edits and Chat draws them.** The grammar is `pkg/agentpair` and
  `pairblocks.ts` tests and the card is the `chat-pair-blocks` scenario on a fixture fence; no live judge has written one.
  Press ⚖ under a reply of an agent whose `arc-pair` block holds a few items, Open a new judge, and read its first
  answer: its `arc-judge` fence walks the reply's items in order as `keep` / `change` / `drop` with a why, then `add:`
  lines, with `held:` / `wrong:` / `unverified:` claims carrying `file:line` under them. In the working agent's Chat the
  fence draws as Judge's edits with the right `+/−/~` count, a row with a wrong claim opened, and a changed or dropped
  item shows in Decided under Still open as reopened by the judge. Commit: feat(pair) the judge answers with edits.
- [ ] (arcterm) **The Judge's edits card's claims fold moves.** Not watched (the run's agent runs no CDP; the
  `chat-pair-blocks` scenario checks only the end state). In the working agent's Chat, press "1 held" under a folded edit
  row of a Judge's edits card: its claims open with the spring (springReveal, as Agreed opens on the Pair list card) and
  the chevron turns; press again and they fold the same way. Press twice fast: it ends folded, no row stuck half-open.
  With reduced motion it opens and folds at once.
- [ ] (arcterm) **Jarvis's project headings open and fold on the spring.** Only `jarvis-initiative-groups`' end states
  were seen (Final). With All initiatives showing two projects, pin the first row of one project to the cards: its
  heading should move down onto the next row without a jump, and the leaving row fold. Then type a search that keeps one
  project: every heading folds away with no frame where a heading sits over the wrong row. Kael sync 12-04 chunk 14.
- [ ] (arcterm) **The initiative head's agent word at a narrow width.** `conductor-start` step 1a reads the row at 520 px
  and 1600 px; nobody has watched it in between. Open an initiative in a Brief sheet and, in DevTools' device mode (the
  window itself stops at 1280 px), narrow the page from wide to about 520 px: the "no agent open" / "● agent working" word should go once the row is under 480 px, and Work on, Run
  autonomously, Activity and the menu stay whole on one line the whole way. Kael sync 12-04 chunk 25.
- [ ] (arcterm) **A new build's skills reach an agent arcterm starts before any desk launch.** The boot sync and the
  sync before a conductor, `wsh agents start` or phone start are `pkg/wshrpc/wshserver`'s Go tests on a temp home.
  Install a build that ships a changed or new skill, and as the first thing after it starts run an initiative
  autonomously (no agent opened from the desk first): the conductor's first turn loads `arc:conductor` with no
  "Unknown skill", and waveapp.log's `startup:` line shows `harnesssync=` only when it took 5 ms or more. Commit:
  fix(agentsync) sync before wavesrv starts an agent.
- [ ] (arcterm) **A real conductor on the branch landing meets a sync conflict with main.** Needs a live conductor's
  turn: the two-chunk flow (main merged in before the second chunk, one Merge landing both) is `pkg/orchestrate`'s Go
  test on real repos, and the refusal itself is `pkg/wshrpc/wshserver`'s. On a small initiative, choose the initiative
  branch at the kickoff's last question and hand off (the band reads `Lands on wave/init-<oid8>, main not merged in
  yet`). Let chunk 1 land, then commit to main a change to a file chunk 1 also changed, and have the conductor start
  chunk 2. Its start is refused with `EC-CONDUCTOR-SYNC` naming the file and the tree, and nothing started. The
  conductor either parks chunk 2 (a `Parked:` note, the initiative on the Brief's top) or starts a worker in the tree
  that merges main and resolves it, then starts the run again; the run starts in the tree and the band's `main merged
  in` moves. When it finishes, the Initiative to review card carries Merge: press it, and the merge commit holds both
  chunks and the main change. Commit: 79bc13a1e (the sync), 7e677fc7e (the refusal, the run in the tree).

- [ ] (arcterm) **A real finish on the branch shows Merge in place of Acknowledge, and a held Merge shows its
  reason.** Look only, the scenario stubs the Merge. On the initiative above, when the conductor finishes
  (`wsh effort finish`): the band's word reads `review`, its control is **Merge** (not Acknowledge) and asks first, the
  row's word reads `review` and Waiting on you holds an Initiative to review card with Merge and Report. Make the
  Merge hold (break the project's Verify command, then press Merge): the band shows the reason under Merge, the card
  its first line, and the branch and tree are still there. Fix it and press Merge again: it lands, the initiative
  turns `done` and the card goes. Commit: 7927de970 (the Merge), 7afde5d0c (the card and the band).

- [ ] (arcterm) **A real run a conductor started finishes while its initiative is paused.** Needs a live agent run: the
  refusal itself is covered by the `conductor-waiting` scenario, which only seeds a conductor and calls the server.
  On the small initiative below, with the conductor driving a run on chunk 1, press Pause in the band while the run is
  working. The run keeps going and lands as usual (its outcome line still reaches the conductor), the band reads
  `paused` with Resume, and the conductor's next start (a run or a worker) is refused with `EC-CONDUCTOR-PAUSED`, so it
  waits and starts nothing. Resume: the conductor gets `initiative: resumed` and its next start goes through. Commit:
  b0e09199a (the refusal), d96e1296a (the acts).

- [ ] (arcterm) **A real conductor meets the check-in, then Keep going and Stop reach it.** Needs a live agent's turn:
  the scenario raises the check-in by calling the mutate itself. Have a handed-off conductor add chunks until the
  count reaches twice the hand-off's (`wsh effort show <oid>` shows the chunks, the band says `Check-in at N chunks`).
  The band and Waiting on you show the check-in, naming the chunks added. The conductor's next start is refused with
  `EC-CONDUCTOR-CHECKIN` and it stops starting. Keep going: it receives `initiative: check-in: keep going`, the
  threshold in the band moves to twice the new count, and it starts again. Raise the check-in again and press Stop
  (it asks first): the conductor receives `initiative: check-in: stop`, the row reads `stopping`, its starts are refused
  with `EC-CONDUCTOR-STOPPED`, and it lets live work finish and ends with `wsh effort finish <oid> --report <file>`: the
  band then reads `done` with the report's first three lines and a done card with Report and Acknowledge appears.
  Commit: b0e09199a (the check-in), d96e1296a (Keep going, Stop, finish).

- [ ] (arcterm) **A real usage-limit stop and the `usage limit reset` line at the reset.** Needs the account to hit its
  limit: nothing else sets `UsageUntil` with a real reset time. When a conductor, one of its workers or a run it
  started stops on the usage limit, its next start is refused with `EC-CONDUCTOR-USAGE` naming the reset time, and it
  gets no line meanwhile. After the reset (within the run queue's next pass) the conductor receives
  `initiative: usage limit reset` once, and its starts go through. Commit: 678b50ad5.

- [ ] (arcterm) **The band's motion and the report's fold.** No scenario watches motion. On an initiative with a
  conductor: press Pause then Resume in the band, and the word and the control trade with a short fade, nothing left
  half-faded after two quick presses. When an act is refused (provoke one if you can, for example Pause pressed after
  `wsh effort conductor <oid> pause` already paused it), the refusal's inline line opens and folds on the spring. On a finished conductor with a long report, **Show the whole
  report** opens the rest on the spring and **Show less** folds it. In a narrow sheet the band's header row wraps without
  overlapping. Commit: 20035fe1e.

- [ ] (arcterm) **The conductor's mark, word and note on the Brief's rows, and its agent card's line.** Look only, never
  seen in the app. On a driven initiative: the Brief's card, list row and review row show the Conductor mark, the word
  and the note under the title, and a long title or note truncates without pushing the word off. The conductor's agent
  card in the Cockpit reads `Conductor: <title>` (plus `paused`, `check-in` or `stopping`), truncating in a narrow
  column. Commit: 20035fe1e (the row), 58e934b32 (the card).

- [ ] (arcterm) **A real small initiative, from kickoff to its first landed run** (the owner's condition, before the
  conductor drives anything bigger). Everything the conductor does is tested against stubs; nothing has run one.
  Make an initiative in a project with two docs-only chunks, then:
  1. Run autonomously (the initiative head's button, the palette or `wsh effort auto <oid>`): a Claude tab named
     `Conductor: <title>` opens in the project and its brainstorm pane asks a few questions about done, not doing and
     failed if.
  2. Answer them. The pane shows the four lines (landing is main) and **Approve and hand off to the conductor**: press
     Hand off. `wsh effort show <oid> --kickoff` prints the four lines, and the conductor starts working.
  3. The conductor starts one orchestrator run on chunk 1: in `wsh runs show` it is Autonomous and carries the chunk.
     A second run on the same chunk is refused (`EC-CHUNK-BUSY`).
  4. When the run lands, its outcome line reaches the conductor (also with Settings `runs:wakeorigin` off, and when the
     conductor was asleep).
  5. The conductor ticks the chunk and writes its calls as chunk notes, one per decision with its reason.
  6. Close its tab. Nothing reopens it. Run autonomously again: the same record reopens, its first turn carries
     `initiative: restarted`, and it does not ask for a kickoff again.

  Then take the What's new picture of the bar: `node scripts/whatsnew-shot.mjs conductor-kickoff --selector
  "[data-brainstorm-kickoff-bar]"`, and swap `shot: none` in the CHANGELOG line for what it prints. Commit: the one
  adding the conductor skill (core spec, task 10).

- [ ] (arcterm) **A worker's AskUserQuestion under a conductor.** During the run above, have the conductor start a
  worker whose brief makes it raise an AskUserQuestion. With the project's Gatekeeper on, a routine question is
  answered there. One it escalates arrives at the conductor as `initiative: ask from worker <tab8>: …` and no "@you"
  post appears; `wsh agents answer <tab8> '[{"selectedindexes":[0]}]'` from the conductor answers it and the worker
  goes on. With the Gatekeeper off, the same question goes straight to the conductor as the line. A question only you
  can answer should leave the chunk `blocked` with a `Parked:` note. Commit: the one adding the conductor skill.

- [ ] (arcterm) **New agent's Model menu moves like the chat box's.** Open New agent on Claude Code and click
  `Model: Default`: the menu reveals from the button's corner, over the dialog's bottom edge, with nothing cut off.
  Hover Effort, then More models: each opens to the menu's left and the other folds, no flicker. Click the button
  twice fast: it ends shut, no panel left half-faded. With the window short (under ~500 px), the panels scroll.

- [ ] (arcterm) **Enter in the `/` menu fills a command typed in full.** In a Claude agent's chat box type `/btw` and
  press Enter: the box reads `/btw ` with the caret after the space, the menu closes, nothing is sent. Type a question,
  Enter sends it as a side answer. `/clear` + Enter, Enter clears; `/usage` + Enter still opens its card at once.

- [ ] (arcterm) **The Ask quote opens and folds on the spring.** In a Claude agent, select a long passage of Chat
  (several paragraphs) and press `a`. The staged quote above the box keeps the passage's own line breaks, shows three
  lines and a chevron. Press it: the box grows to the whole passage on the spring, no snap and no in-between height
  left behind; press it again to fold. Press it twice fast: it ends open or shut, never stuck part-way. With reduced
  motion on, both happen at once. Widen the rail past the passage's length: the chevron goes. The end states ran in
  `task verify:ui -- rail-ask-side-chat` step 8 (folded 48px, open 112px, folded again 48px); the spring between them
  was never watched frame by frame, and neither was the twice-fast press.

- [ ] (arcterm) **Reply from an Ask answer.** In the Ask tab, select a sentence of an answer: the floating bar shows
  Reply and Copy only (no Ask privately). Press it, or `q`: that sentence lands in the agent's chat box as a quote
  under whatever was typed there, the bar and the selection go, and the agent is sent nothing. With the agent's cell
  showing Terminal instead of Chat, the bar does not come up at all. Ran in `task verify:ui -- rail-ask-side-chat`
  step 4; not tried by hand in the real app.

- [ ] **(arcterm) A selection takes the words that point at the board, and a ref badge, with it.** In a Claude agent
  whose Chat sits beside a board, find a reply with a board pointer (words with a solid accent underline, from a
  `[words](#shape-…)` link) or a phrase match (dotted), and a reply with an agent or run badge. Drag over the whole
  sentence: the selection band covers those words too, and Copy, Reply (`q`) and Ask privately (`a`) all give the
  sentence whole, with no word missing mid-sentence. A plain click on the pointer still lights its shapes on the
  board and a click on the badge still opens it; a drag that ends on either selects and opens nothing.

- [ ] **(arcterm) A board pointer clicked from a chat shown alone brings its board up.** Pick an agent that is a
  bubble of a board from the tree (so its chat shows alone, no board on screen) and find words with a solid accent
  underline. Hover: the title reads "…which opens beside this chat". Click: the board opens as a column beside the
  chat, the chat stays where it was reading, and the canvas eases to those shapes and flashes them once. Click another
  pointer with the board up: it eases as before, and the same pointer twice steps to the next drawing. Then close the
  board and open it again: it opens where it was left, with no jump to what you last pointed at.

- [ ] **(arcterm) Run on a command named inside a sentence.** In a Chat, find a reply where a command sits in the
  prose, in the mark's tint (`! task install`). Its ▷ sits on the sentence's line and does not break the wrap: check
  it where the sentence wraps around the span (a narrow Chat beside a wide rail panel) and in the Christmas and
  Spider themes. With a draft in the message box, Run refuses and says so; with the box empty it sends the command
  as `! …` and the output lands in the conversation.

- [ ] **(arcterm) Folding the agent list from its menu.** On Agent, open the app bar's Agent list menu and pick Fold
  agents: the list slides away on the spring while the menu closes over it, with nothing jumping, and the strip with
  the agent dots takes its place without a flash. Pick it again to open the list. Folded, pause on the strip (or hold
  Alt) and check the peek card still opens and picks an agent.

- [ ] **(arcterm) Esc after a click inside a board.** Open a turn's Canvas card (or a quick pick's boards), show one board
  alone, click inside it, press Esc: the viewer closes. On a board with A/B chips, Tab to a slot first: the first Esc
  ends the slot, the next closes. In the Canvas pane, a click in a board then Esc does what Esc does there.
