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

Older parts: [part 13](hand-checks-13.md) · [part 12](hand-checks-12.md) · [part 11](hand-checks-11.md) · [part 10](hand-checks-10.md) · [part 9](hand-checks-9.md) ·
[part 8](hand-checks-8.md) · [part 7](hand-checks-7.md) · [part 6](hand-checks-6.md) · [part 5](hand-checks-5.md) ·
[part 4](hand-checks-4.md) · [part 3](hand-checks-3.md) · [part 2](hand-checks-2.md) (oldest).

## 2026-12-07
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

- [ ] (arcterm) **The compaction at 30% comes before a run's outcome, and the re-ground text after it.** When the
  conductor's context share is past 30% and a run lands, Arc sends it a compaction first and holds the outcome line
  until that lands, then delivers it (a sleeping conductor is only woken, never compacted). After the compaction the
  conductor re-reads `wsh effort show <oid> --kickoff` and the initiative (the SessionStart `compact` hook,
  `wsh effort reground --inject`). Commit: the one adding the conductor skill.

- [ ] (arcterm) **Run autonomously on a narrow initiative sheet, and the roster wait after pressing it.** Open an
  initiative with a project in a narrow sheet with Work on, Run autonomously, the agent-state text, Activity and More
  all showing: the row wraps or truncates without overlapping. Press Run autonomously: you land on the conductor's tab
  as soon as it is in the roster, and the button is gone from the head while that conductor is live (Go to agent
  finds it). Commit: the one adding the conductor skill.

## 2026-12-05
- [ ] (arcterm) **Ctrl+C in a PowerShell terminal of an arcterm opened from an agent's shell.** After the next
  `! task install` typed in Claude Code (arcterm then relaunches under the agent's shell, which ignores Ctrl+C), run
  `sleep 30` in a Windows PowerShell terminal and press Ctrl+C: the prompt comes back at once. Before 3a9e78981 the
  shell inherited the ignore flag; only a Final's dev app and a unit test were checked.
- [ ] (arcterm) **A harness shell's history stays out of yours, on a Mac and in pwsh 7.** Run `task verify:ui --
  project-overview` on a Mac (zsh) and on a Windows box with pwsh 7: `~/.zsh_history` (or PSReadLine's
  `ConsoleHost_history.txt`) gains no `sleep 30` line. Only Windows PowerShell 5.1 was tried (2026-12-05, 0 lines
  added; 1 without the fix). bash reads `ARC_SHELL_HISTORY` too, untried. Commit: the one adding `ARC_SHELL_HISTORY`.

- [ ] (arcterm) **A real claude agent runs `wsh agents start`.** Every part of the start is stubbed in the tests (the
  gate, the tab, the process); nothing here has opened a real worker. In a claude agent's terminal, ask it to run
  `wsh agents start "say hi and stop"`: it prints a tab id, a new tab opens in the same project with a claude running
  the prompt, and the agent's own tab is untouched. Then try `--harness pi` (a pi agent opens). From a parent that runs
  with `--dangerously-skip-permissions`, `--permission-mode ask` opens a worker that asks before it acts; from a parent
  that does not, `--permission-mode skip` is refused, saying the worker cannot run looser. With `--worktree` on Windows
  the worker's folder is a worktree on `worker/<parent>-1` with the junctions in place (`node_modules`), and it starts.

- [ ] (arcterm) **A burst of three `wsh agents start` brings the Token burn card.** The gate's decision is stubbed in
  the tests. From one agent, start three workers in a row within ten seconds: the third waits on the **Token burn**
  card over every screen (its sentence says "start a worker"). Answer yes and it starts; answer no and the command exits
  non-zero with the reason and opens no tab. One start alone, with the gate's checks under their limits, opens at once
  with no card.

- [ ] (arcterm) **A worker's notice, sleep and wake.** The three run apart in the tests (the notice pass, the sleep
  loop, the wake). Start a worker with a prompt that takes a minute: its row sits one level under the agent. When its
  turn ends the parent gets the line `Worker <tab> ("<name>") is idle after the turn you gave it. Read its answer:
  wsh agents read <tab>` once, never twice, and a parent that was working gets it when its own turn ends. The worker
  then goes to sleep at once (a moon and `sleeping`, its terminal shows **Wake**). With the parent asleep too and
  `runs:wakeorigin` on, the parent wakes for the line. A `wsh agents send <tab> "<text>"` to the sleeping worker wakes
  it and it answers; typing a turn into a worker yourself sends the parent nothing, and the worker sleeps after 5
  minutes idle with **Sleep idle agents** off.

- [ ] (arcterm) **Two quick sends to a sleeping worker start one process.** The block-start race is covered by a
  stand-in process in `blockcontroller`; no real claude has been woken twice. Put a worker to sleep, then run
  `wsh agents send <tab> "one"` and `wsh agents send <tab> "two"` back to back from the parent's terminal: the worker
  wakes once, in one terminal, and answers both prompts in its one session (no second claude in the task manager, no
  doubled terminal output).

- [ ] (arcterm) **`wsh agents close` and the hour close.** Only the tests ran them. `wsh agents close <tab>` on an idle
  worker and on a sleeping one prints `closed worker <tab>` and the row leaves the tree at once (no dead card), and its
  conversation is in Library. On a worker that is working it is refused ("wait for its turn to end"), and so on a tab
  the caller did not start. A worker left asleep for an hour after its notice, untouched, closes by itself; one woken
  at +55 minutes that goes back to sleep closes an hour after its new sleep; one you typed into stays. Its chunk, when
  the parent attached it (`wsh effort chunk attach --agent <tab>`), is detached with a note.

- [ ] (arcterm) **A worker nests under the agent that started it, and its orphan item lands in the cockpit** (the
  Agent tree through `lineageOf`'s `parentTabId`; the `worker-orphan` row in the Brief's Waiting list, the Cockpit's Needs
  you strip, the palette and the creature's peek). The scenarios (`run-nesting` step 3, `agent-workers`) check the end
  states from fixtures only; nothing has been watched moving. With a real claude agent that ran `wsh agents start`: its
  worker's row sits one level in under it on a guide, a worker's own worker two levels in, and when you close the
  parent's tab the worker's row slides up to the top level at the pace of any row leaving a nest, with no jump in the
  rows around it. When that worker finishes a turn the parent owed a notice for, its orphan item appears in the Waiting
  list as "Worker's parent ended" with the worker's name and the first line of its answer. Acknowledge makes the row
  leave the Brief with an "Acknowledged" toast and, in the Needs you strip and the creature's peek, the same
  at once; clicking the row (not the button) opens the worker's tab.

- [ ] (arcterm) **The phone's chat of a real long session, on a real iPhone.** Only `cmd/remotepreview`'s fixtures in
  headless Chrome (`remote-chat-steps`, `remote-phone` steps 8-10) have drawn it, on a 390 px page that is not a
  phone's touch. Hand over a claude agent that has done a long turn (dozens of reads, edits and commands, a compaction
  and an interrupt behind it) and open its chat: each stretch of calls is one folded row with its summary and time, no
  step row until you tap it. Tap a fold: its steps open under your finger and the fold stays where it was. Tap a
  command step: its output opens; an edit, a read and a search stay one line and do not open. A slash command is a chip
  and a `!` command a card that opens. Scroll back through the history and open and close a fold above where you read:
  what you read does not jump. Send a prompt that makes the agent work a long turn while you read earlier in the
  chat: the stretch it works in is open with its last step running, new lines arrive below, and the page keeps its
  place until you scroll to the end. A fold you opened stays open when the lines arrive. `534879363`

## 2026-12-04

- [ ] (arcterm) **The phone's list by project, on a real iPhone.** Only `cmd/remotepreview`'s fixtures in headless
  Chrome have drawn it (`remote-phone` steps 1, 1a, 1c and 15-21): no real roster, escalation or permission prompt has
  run. Run `task verify:ui -- remote-phone` first. With remote on and the page installed, live agents sit under their
  project's name (one that exited to its shell is gone), a handed-over one marked **On phone**, each with a dot
  coloured by state; tap an idle claude's row: its chat opens, and Back without sending returns it to the list. Have
  an agent ask a single-select question: it shows in that agent's own row, a tap on an option answers it, the row loses
  the question and the agent goes on at the desk, and no chat opens; a question of several parts shows **Answer** and
  opens the answer page. Let a run worker's question escalate to you: it sits under **Questions** at the top, answers
  from the phone, and the phone buzzes once for it, not again when it escalates. Hand a claude agent over and let it
  ask for a permission: **Approve** and **Deny** are in its row; answer the prompt at the desk, then tap **Deny** on
  the phone: the row says why it was refused (the request changed) and keeps its place in the list. Scroll down the
  list and wait past a refresh: the page stays where it was. `9c0f6559c`, `5e537bc2c`
- [ ] (arcterm) Phone Approve/Deny by request id: hand a Claude agent to the phone, let it ask for a Bash permission,
  tap Approve on the phone and the command runs; ask again, answer it at the desk first, then tap Deny on the phone:
  it says the prompt was already answered and the agent is not interrupted. `6e852ca4e`
- [ ] (arcterm) Usage's kept record: in the installed app, two minutes or more after start, waveapp.log has no
  "keeping usage:" error, and Settings → Usage, All time, shows about the same total as before the update; then move
  one old session to the trash with Storage → Old sessions and reopen Usage: its tokens and title are still counted.
  `fe593650a`
- [ ] (arcterm) An orchestrator run whose worker asks a question: answer it, then the run's Timeline reads
  "<task> answered · <your answer>" under a "Question answered" row. `9dcc1038b`
- [ ] (arcterm) Canvas: send a mark from a board right after the app has been open a while, and it goes through
  instead of "Couldn't capture the board". `1aa9489e5`
## 2026-12-04

- [ ] (arcterm) **The Flat agent list: mode switch, board fold and asleep lines move as drawn** (`agenttree.tsx`
  `BoardRow`, `foldmotion.ts`). Not watched in the running app (an Arc run agent runs no CDP). Settings → Appearance →
  Agent list, switch Flat ↔ By project: the list redraws at once and no row slides to a place. Fold a board with its
  chevron: the chevron turns 90° on a short ease, its bubbles fade out, and the folded row shows the working count, the
  unread number and the RAM of what it hides. Open "N asleep": one line per project appears indented under it, and a
  line opens into its sleepers; folding "N asleep" takes the lines with it. With the OS's reduced-motion setting on, no
  row slides or scales (fades stay).

## 2026-12-02

- [ ] (arcterm) **Split moves a chat window beside the board without a jump** (`chatbubble.ts` `cellLook`,
  `agentsurface.tsx`). The `boards-chat` scenario step 7e2 checks the end states (the 400 px column, the board narrowed
  beside it, the same xterm node throughout); the motion was not traced. The Split button in the bar fades the column
  in while the board narrows in one step (no animated width), and the terminal under Chat refits once; Float puts it
  back over the board. Also check: Excalidraw's zoom buttons when the board is narrow in split.

- [ ] (arcterm) **The memory lint card shows at the top of a session in Chat, Claude does not mention lint, a snooze
  holds across sessions, and the card's collapse and fold move without a jump** (`memlintcardview.tsx`,
  `claude/arc-mod/hooks/register.ts` `lintMemoryDir`). Unit tests and the `chat-memlint-card` scenario (a fixture
  transcript with two notices and a mocked wavesrv) cover the card; the notice the mod writes and the real snooze file
  were never tried together. In an arcterm agent whose project's auto-memory has issues (an entry in `MEMORY.md` with no
  file, or a file it does not list), start a Claude session: the card sits at the top of Chat, `Memory lint · N issues`
  with the memory dir, the first 5 problems and `Show N more` when there are more, Fix and 1 day, 7 days, Don't remind
  again, and Claude's first reply says nothing about lint. Press 1 day, start a new session in the same project: no
  card. Undo on the collapsed row brings it back. Fix types the list into the agent as your own message and the card
  becomes `Sent to Claude`. Watch the moves: the card folding to its row after a press, and `Show N more` opening and
  closing, glide with no jump of the text above or below (the scenario cannot watch motion). Narrow the Chat column to
  about 360 px: on a snoozed or sent row the memory dir drops to a line of its own instead of pushing the status and Undo
  out.
- [ ] (arcterm) **An asleep agent whose run goes folds away at once, comes back when the run ends, and a hovered run
  lights it** (`runoriginasleep.ts`, `runoriginasleepstore.ts`, `sleeperIds`' `runs`, `OriginLitWash` in
  `agenttree.tsx`). Unit tests and the `asleep-group` scenario's steps 6-9 (written by a run agent, which runs no CDP:
  the run's own checks run it). Still to watch by hand: an agent that started an orchestrator run (`wsh runs start`
  with a plan) and fell asleep folds into its folder's `N asleep` row as it falls asleep, with the fold's usual motion
  and no jump of the rows around it; when the run ends it slides back out above the group and stays there past 5
  minutes until you open it. Hover a run's lead row: the agent's row (or the folded `N asleep` row, or the folded
  folder) takes the hover background at once, and sweeping the pointer down several runs leaves no fading trail. Also
  a brainstorm's Approve run: the brainstorming agent folds away while it runs and comes back when it ends.
- [ ] (arcterm) **A Reply's quote is a full-width block in Chat's box, and the caret moves around it as it does
  around any pill** (`chateditorquotepill.tsx`, `chateditor.tsx` `$deletePill` / `$openPill`). Unit tests and the
  `chat-quote-block` scenario (widths, the question's gap, the 200 px scroll, and real ←, →, Backspace, Delete and typing
  presses under and before the block) cover it on Chromium (WebView2). Still to try by hand: on the macOS app (WKWebView,
  which answers no CDP), reply to a long passage: the block is the box's width, two lines, "N lines" on the right, the
  caret on the line under it. With the caret at the start of the question, ← opens the block into its `>` lines with the
  caret on the blank line between, and → puts it back at the question; Backspace lights the block up and a second one takes
  it away, the question coming up to the top of the box; Delete at the box's very start does the same two presses. Type
  under a quote with nothing below it: the text goes on a line of its own. Four quotes scroll inside the 200 px box.
  And select-all with a quote first, which no scenario looks at, still highlights it.
- [ ] (arcterm) **A sent command is the box's pill, and a panel command's waiting copy swaps for its card without a
  jump** (`SlashLine` in `chatconversation.tsx`, `PendingCommand` in `chatpane.tsx`, `slash` on chatmodel's `you` item).
  Unit tests only (the `chat-command-pill` scenario shows the pills but cannot land a panel's row). In an agent's Chat,
  send `/compact keep the notes`, a skill (`/superpowers:brainstorming idea`, a plugin's or your own command) and a bare
  `/theme`: your bubble opens with the same pill the box drew (accent with the `/` icon for the built-in, purple with ✦
  for the skill), the args after it in sans, wrapping when long; right-click copies `/name args`. `/theme` waits as a
  dimmed card with the pill and "Open in Terminal" under it; close the panel in Terminal: the card that lands (pill
  header, "Opens in Terminal" row) takes its place with the pill, its left edge and its width where the waiting one's
  were. `! ls` and `/btw …` look as before.
- [ ] (arcterm) **A queued brainstorm run stops the asking mark** (`runqueuestore.ts` `syncQueuedBrainstorms`, branch
  `fix/brainstorm-queued-asking`). Unit tests only. Approve a brainstorm with Queue or After run… : the agent's row in
  the Agent tree loses its ? mark and reads "run queued", not "review builder check"; it stays so after reloading the
  app; removing the queue entry brings "review builder check" and the mark back; the run starting shows the run.

- [ ] (arcterm) **A bracketed sentence reads as kept in a changed decision's diff** (`brainstormmodel.ts` `sentences`,
  branch `fix/bs-keepall-sentences`). Unit tests only; no scenario fixture has a bracketed sentence. In a brainstorm, a
  decision whose old text ended "(… chưa xác nhận.)" and to which the agent only added sentences (after a builder check,
  or Keep the change in Chat's Confirm card) shows one "+" line with the new sentences, not a "−" of the old text and a
  "+" of the whole paragraph. (Keep all in the same branch was seen live: `chat-brainstorm-review` step 12c.)

- [ ] (arcterm) **A builder check's clock shows the usual and longest times** (`GetStageRunDurations` in
  `pkg/wstore/wstore_channel.go`, branch `fix/check-times`). In a brainstorm, press Check with a builder: under "A
  builder is reading the design." the clock shows `usual 2:29 · longest 16:39` (or close, from this machine's past
  checks), a bar that fills toward the longest with a tick at the usual, and "Checks here usually take about 2
  minutes."; past the usual time the note turns to "Taking longer than usual: …". Before this it showed only the
  running time and "You can read the design meanwhile."
- [ ] (arcterm) **The hologram marks a question on its rim instead of turning into the sphere** (`hologramhud.ts`
  MARKER_BEARING, `hologrammodel.ts`, branch `feat/asking-marker`; the fork's bearing marker). With Jarvis's form on
  Hologram, have an agent ask you something: within half a second the HUD dims and turns a little away, and an amber
  sector stands on its upper left rim; no sphere, no flare. Answer it: the marker fades and the HUD is back. While it
  asks and other agents work, the pulses still run in along the struts. On another surface than Jarvis the marker still
  comes up, then the form holds still. At size S the marker still reads. Reduced motion: the marker shows without the
  fade. Checked only outside the app (the scene drawn in a headless Edge and screenshotted, plus unit tests).
- [ ] (arcterm) **A board's chat window is 360×470, its tools in its bar; Jarvis at the foot of the right rail**
  (branch `feat/board-chat-compact`). Typecheck and unit tests only: the `boards-chat` scenario (7e now checks the size,
  Skim in the bar and `[data-app-jarvis="rail"]`) was stopped for low memory before it ran. On the Agent surface with a
  board on the stage, click a bubble: the window opens 360 wide and 470 tall with the same entrance as before. Skim and
  Focus read sit in its top bar left of Dock, and the conversation has no column of buttons at its right. Turn Focus read
  on: its ×N/K/J steps hang down from the bar over the conversation and stay clickable. The message box is two rows,
  with the text on top and the `+ <board>` chip beside `+` under it. On an asleep agent the line under the box is one row,
  with "Asleep since…" cut and the whole text in its tooltip. Jarvis is a button at the bottom of the right rail. It
  folds open there on the spring and stays in the same spot when you open or collapse the rail. Its peek and its bubble
  rise from it. Close the board: Jarvis goes back to the corner. Go fullscreen with a board shown: Jarvis moves to the app
  bar.

- [ ] (arcterm) **A claude worker goes on with Opus 4.8 when Opus 5.5's safeguards flag it, without a dialog**
  (`claudeWorkerSettings` in `pkg/jarvis/runexec.go`, branch `fix/refusal-switch-workers`). Unit tests only: a flag
  can't be staged on purpose. With `"switchModelsOnFlag": false` still in `~/.claude/settings.json`, the next time a
  builder check, judge or engine worker on Opus 5.5 gets flagged (security-adjacent thesis work trips it), its terminal
  shows no "Model switch" question: the transcript gets a `model_refusal_fallback` line and the next request is on
  `claude-opus-4-8` within seconds, not minutes. An agent you started yourself from New agent still asks.

- [ ] (arcterm) **A board with no bubble no longer keeps the agent it opened over marked and stuck**
  (`standsInFor` in `frontend/app/view/boards/boardbubbles.ts`, `pickFromTree` / `standInForAtom` in
  `boardbubblesstore.ts`). Unit tests only. Focus an agent, then click a board's row in the sidebar whose chat is not a
  live agent (no bubble in its corner): only the board's row reads selected, not the agent's. Click the agent's row: the
  agent's terminal and Chat come back and the board's row goes unlit. Click the board again: it opens again. A board
  with live bubbles behaves as before: clicking a bubble's row keeps it over its board.
