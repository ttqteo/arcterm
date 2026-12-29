---
name: runs
description: Use when the person asks you to create, open or start an agent ("tạo agent bên <project> và làm …", "open an agent in X") — that is an arcterm agent with its own tab, a quick run via `wsh runs start --project <dir>`, never the Agent tool; or when you need to start an arcterm run (quick, or orchestrator from a goal or a plan file), check on, cancel or close a run, or see what is waiting on the user — via `wsh runs`; or message a live agent tab, read its answer, or wait until it stops working — via `wsh agents`; or start a worker of your own (an agent in its own tab, nested under you, that takes a prompt as its first turn) or close one — via `wsh agents start` and `wsh agents close`; or read what an id the person names holds (a live agent, a run, a council, a judge pair, a past conversation, an initiative: "đọc agent <hash> rồi …") — via `wsh read`; or clean up what arcterm and its runs left on disk (run trees, old sessions, logs, build output) — via `wsh storage`.
---

# arcterm runs from the command line

`wsh runs` does what the cockpit's + Run launcher and run sheet do. `wsh runs <cmd> --help` has every flag.

**"Tạo agent" means an arcterm agent, not a subagent.** When the person asks you to create, open or start an agent
("tạo agent bên worktree SIEM-portal và làm", "spin up an agent in X to do Y"), start a quick run with the task as its
goal: `wsh runs start "<goal>" --project <dir>`, where `<dir>` is the folder they named (a linked worktree makes the
run work in that worktree). It opens an agent with its own tab under that project, which they can watch and talk to.
Do not use the Agent tool for it: a subagent runs hidden inside your session and never shows under the other project.
Use the Agent tool only when they say subagent. The rules below apply as for any start (`wsh runs route` first; the
folder must belong to a project in the cockpit, or pass `--channel`). Put everything the agent needs in the goal: it
does not see this conversation.

- `wsh runs start "<goal>"` or `wsh runs start --plan <plan.md>`: a plan implies an orchestrator run.
  `--effort <id> --chunk <label|n>` attaches it to an initiative chunk (ids from `wsh effort list`). The reasoning
  level of the run's claude agent is `--reasoning low|medium|high|xhigh|max` (without it, an orchestrator's lead and
  a quick run's agent run at the person's own default). It is the only way to set it: `wsh agents send` refuses a
  message that opens with a command (`/effort max`), and a worktree's `effortLevel` loses to the person's per-model
  setting.
- `wsh runs start --plan <plan.md> --queue [--after <id>]` queues the start instead of making it: arcterm starts the
  run when fewer than `runs:maxactive` top-level runs are active (3 unless set; 0 is no cap). `--after` takes a run id
  or a queue id (a unique prefix of either), also waits for that run to land, and implies `--queue`. It prints
  `queued q-3f2a (#2 in line) — …`.
- `wsh runs start-now <q-id>` starts a queued entry now, past the cap and past its `--after`. `wsh runs run-next <q-id>`
  moves it to the head of the queue, where it still waits for room and for its `--after`. `wsh runs dequeue <q-id>`
  removes it without starting it.
- `wsh runs list` shows this project's top-level runs, queued entries first (`queued #N`, `after <id>` or
  `blocked: <reason>`); `--tasks` adds the runs that work one task of another, `--all` every project. `--json` prints
  `{"queued": [...], "runs": [...]}`, not a bare array.
- `wsh runs show <run-id>` shows status, route, commits, the task digest and the sealed report.
- `wsh runs answer <run-id> '<answers-json>'` answers the run's own pending question (a lead's AskUserQuestion), which `wsh runs show` prints with numbered options.
- `wsh runs cancel <run-id>` cancels a run.
- `wsh runs close <run-id>...` closes every session a finished run still holds in the Agent tree (lead, workers,
  reviewers, verifier), as the ✓ Close run does, and acks it; each conversation stays in Library. A task or reviewer
  run's id closes its lead's whole run. `--landed` closes every landed run of this project that still has a session
  open. A run not over is refused whole; a session still working or asking stays open unless `--yes`. Only when the
  person asks.
- `wsh runs pause <run-id>` pauses a top-level run: every agent and command under it stops and its RAM comes back,
  while their sessions, worktrees and commits are kept. Take the exact id `wsh runs list` prints.
- `wsh runs resume <run-id>` resumes a paused run: every agent reopens in its own session, where it was. Take the exact
  id `wsh runs list` prints.
- `wsh runs attention` lists everything waiting on the user, across every project.
- `wsh runs route` prints the lead, workers and reviewer routes a new run here would use, and where each
  comes from. `wsh runs route [--global] --worker-runtime <h> --worker-model <m>` (or `--reviewer-picks`,
  `--same-as-lead`) saves the workers default for this project, or for every project.
- `wsh workflow scan --start [--window <days>]` starts a workflow scan: a quick Opus run that reads every project's
  recent run records (14 days by default), has Sonnet name the problems that recur, drafts a small fix for each and
  asks the user which to apply. One scan runs at a time; its agent runs `wsh workflow scan` and `wsh workflow result`.

Message a live agent (claude or pi) with `wsh agents`:

- `wsh agents list` shows the live agent tabs, with a tab prefix, each one's state, the folder it works in
  when that is not the project's checkout (a worktree), and its task title. `(you)` marks your own tab.
  Rows of one project can share a name: pick the target by folder and title, never by name alone. It lists your
  project's agents and those working in a folder that is no project (`(no project)` after the folder's name); a last
  line counts the agents of other projects, which `wsh agents list --all` shows.
- The same project's agents on your other machine show in `list` too, their id as `<machine>:<tab>`
  (`desktop-winbox1:2e6f935f`); a machine that could not be reached gets its own line. Run `wsh peer on` once on each
  machine first (`wsh peer status` says how it is doing; without it `list` shows only this machine). `send`, `read` and
  `wait` take `<machine>:<tab>` wherever they take `<tab>`; a wait that loses the machine for 30 seconds ends saying
  so, never as done: the turn there may still be running, so `wsh agents read <machine>:<tab>` once it is back.
- `wsh agents send <tab> "<text>"` hands the agent a prompt; `--file <path>` reads the text from a file, `--wait` blocks until it has answered.
  An agent whose turn the person stopped takes no message from another agent until the person writes to it: the send
  fails and says so, and asking the person is the way on, not sending again.
  A message that opens with a slash command (`/effort max`, `/clear`) is refused and nothing is sent: an agent never
  runs a command in another's session. Say in words what it should do; set a worker's effort or model when you start
  it (`--effort`, `--model`), and for an agent already running ask the person to.
- `wsh agents read <tab>` prints the agent's last answer.
- `wsh agents start "<prompt>"` starts a worker: an agent of yours in its own tab, nested under you, which takes the
  prompt as its first turn and prints its tab id. You hear one line when it is idle after a turn you gave it; read its
  answer with `wsh agents read <tab>`, and hand it the next turn with `wsh agents send`. `--file`, `--harness`
  (claude or pi), `--model`, `--effort`, `--permission-mode` (skip or ask, never looser than yours), `--cwd` and
  `--worktree` are its flags. A start asks the person's Token burn gate and is refused saying why when it is not run,
  when memory is short, or when you are an agent of a run.
- `wsh agents close <tab>` closes a worker of yours that is idle or asleep. `wsh agents close --self` closes your own
  tab, with no dialog: run it only when the person told you to close this agent, and as your last step (your process
  ends a moment after it prints). The person reopens it with Mod+Shift+T. Ending the conversation with Claude's
  EndConversation tool closes the tab the same way.
- `wsh read <id>` prints what an arcterm id holds, without sending anything: a live agent's last turns (its last answer in
  full), a run (as `wsh runs show`), a council's report and whole discussion with its follow-up questions, a judge
  pair's whole conversation and what it agreed, asked and left open (any pair: live, ended or synced from another
  machine), a past conversation's last turns, or an initiative (as `wsh effort show`). It takes a bare id or a unique
  prefix (8 characters) and finds the kind; `agent:` / `run:` / `council:` / `pair:` / `session:` / `effort:` picks one
  when a prefix matches several things, which it lists.
- `wsh agents wait <tab>` blocks until the agent stops working (its turn ends, it asks the user, it sleeps or its tab
  closes). To carry on once another agent is done, run it as a background command instead of writing a polling loop:
  you are told when it ends, and the cockpit nests your row under that agent.
- `wsh agents unpark` says how many sessions are parked: a day after a run is done or cancelled, the next launch takes
  the sessions it left open off the roster (they stay stored, with their conversations) so the cockpit does not load
  them. `--run <oid>` brings one run's sessions back, `--all` every one. Only when the person asks for them.

Rules:
- **An id the person names is to read, not to message.** "đọc agent 5065bd8c rồi …", "read run/agent <hash> and …",
  `council:<id>` or `agent:<id>` (what the chat box's `@` list writes) means `wsh read <id>` first, then the action they
  asked for, from what it printed. Do not `wsh agents send` to that tab or post to that council unless they ask you to
  ask it something. A prompt that *starts* with `@<tab id>` never reaches you: arcterm sends it to that tab.
- Before every `start`, run `wsh runs route` and tell the user the lead and worker models in one line.
  When the workers show "same as lead" from the global default (nothing saved) and the lead model is
  "(harness default model)", the run would put every worker on the harness's default (often the most
  expensive model): ask which worker model to use, pass it as `--worker-runtime`/`--worker-model` (or
  `--reviewer-picks`), and offer to save it with `wsh runs route --global ...` so the next start needs
  no question. When a default is saved, use it without asking.
- A launch can take minutes. If `start` reports no reply, the run may have started anyway:
  `wsh runs list` first, and start it again only when it is not there. A retry is a second full run.
- The project is the git repository you are in; a worktree resolves to its main checkout's project. It must
  be a project in the cockpit already, otherwise pass `--channel <id>`.
- Started from a linked worktree, the run works in that worktree: it branches from your branch's head and
  lands back into your branch, never the main checkout. Commit first (uncommitted work is not in the base),
  and leave the files the run changes alone until it lands: the land holds on edits to them. `--channel`
  turns this off.
- The lead route is the project's saved route unless you pass `--runtime`/`--model`. Pass one only
  when the user asked for it. With no saved route `start` fails with "no route": ask the user for the
  harness and model (it is their cost to choose), pass what they pick, and suggest saving a route for
  the project in the cockpit so the next start needs none. Without a project route, the lead falls back
  to the harness preference in settings, which can name no model.
- A queued start reads the plan and takes the base commit when it starts, not when it is queued: the plan file must
  still be there then (a missing one blocks the entry), and an edit to it meanwhile is what runs. The route is the
  exception: it is fixed when you queue, so the models you told the user about at `wsh runs route` are the ones that
  run. Queue when the user picked the queued engine choice at the handoff (it is the recommended one when
  `wsh runs list --all` shows `runs:maxactive` runs active or more); chain with `--after` a plan that touches the same
  files as another run.
- A queued entry is blocked, and stays so, when its `--after` run was cancelled or its land is held (not a dirty
  checkout, which lands by itself), its `--after` entry was removed, its plan file is gone, or its start failed
  (`blocked: <reason>`). It is also a Needs you item. `run-next` makes it wait again, but while the cause remains
  (the `--after` run is still held) the next pass blocks it again: `start-now` or `dequeue` is the way on.
- `start-now` starts one entry at a time and can take minutes. "another queued run is starting; try again in a moment"
  is not the entry failing: it is not blocked, so wait and run it again. A start that does fail blocks the entry with
  the error as its reason. As with `start`, a reply that never comes may still be a run that started: `wsh runs list`
  first.
- A run started from this session sends the session one message when it lands (`[arc] Run <id> "<goal>" landed: …`) or
  is held (`… held: <reason>`), unless `runs:wakeorigin` is false in settings (unset is true). It arrives while the
  session is idle or waiting, once per run, and not when the run was cancelled or the session is closed. It asks for a
  review of the result as the session that wrote the plan: do that, report to the user in a few lines, and do not start
  another run.
- `cancel` stops live workers, so it asks for `--yes` when there are any. Cancel only a run the user
  asked you to stop. A finished run cannot be cancelled.
- On a Mac or Windows machine, arcterm may resume a run paused this way once memory has been free for a few minutes, so
  a paused run is not guaranteed to stay paused.
- Steer one task of a run (asks, approve, retry, merge, message a worker) with `wsh jarvis dag <cmd>
  --channel <id> --runid <run-id>`. A lead spawning a child of its own run uses `wsh jarvis run`.
- For follow-up work on something a finished run did, look for that run's agent in `wsh agents list`
  first. When its tab is live, send it the follow-up and read the answer; start a new run only when
  no live agent holds that context. The target answers in its own turn and the sender reads it, so a
  target does not send a message back.
- Starting a run does not call for showing it: the user sees it in the cockpit already, and a reveal
  takes them off the surface they are working on. Run `wsh ui reveal run:<id>` only when the user asks
  to see the run.

Clean up what arcterm and its runs left on disk with `wsh storage` (the Settings > Storage section):

- `wsh storage scan --wait` scans afresh and prints the report; `wsh storage report` prints the last scan
  (`--json` for the full report). It lists each category (`runworktrees`, `sessions`, `housekeeping`,
  `buildoutput`, `canvases`, `packagecaches`) with every item's id, size and whether clean takes it.
- A scan lists build output (`node_modules`, `target`, ...) without walking it, so a build folder's size is the one
  kept from when it was last sized, and a folder never sized reads `not sized` and counts as 0 B. Run
  `wsh storage size --wait` before judging build output: it sizes every listed project, the oldest size first, skips
  folders sized in the last 24 hours (`--force` walks those too), and prints each project's size. The first run
  can take many minutes; name a project's path (`wsh storage size <project> --wait`) to size only that one.
  `report` marks an item `not sized` or `sized N days ago`.
- `wsh storage clean <category> --all`, or `clean <category> <id...>`, removes the items marked cleanable:
  they lose nothing, and each is re-checked right before it goes.
- A guarded item (a run tree with uncommitted changes, or one whose run is not in this app's store) is
  skipped by clean. Look at what it holds (`git -C <tree> status`, `git log`), then show the user the item
  and what you found, and ask. Only for an item the user approved, run `wsh storage delete <category> <id>`.
  What it held is gone afterwards.
