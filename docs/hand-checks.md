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

## 2026-11-30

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
