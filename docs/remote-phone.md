# Answer Arc from your phone

Remote mode puts what waits on you (an agent's question, a lead's approval, a held or blocked run)
on an installed iPhone web app, and lets you answer agent questions from it. The page lists the agents
by project, the sleeping ones too, with a question in the row of the agent asking it. A tap opens any
claude or pi agent, to read and to write to, and **History** has the past conversations. It runs only while you turn it
on: off means the tunnel and the phone listener are both stopped. Designs:
`docs/superpowers/specs/2026-10-27-answer-arc-from-phone-design.md` and
`docs/superpowers/specs/2026-11-03-arc-pwa-more-design.md` and
`docs/superpowers/specs/2026-11-29-phone-remote-more-design.md` (New agent, the chat) and
`docs/superpowers/specs/2026-12-04-phone-list-by-project-design.md` (the project list).

The phone reaches Arc one of two ways, picked under Settings → Remote → Connection:

- **Tailscale** (`pkg/remotemode/tailnet.go`): `tailscale serve` puts the phone listener on this machine's tailnet
  address, `https://<pc>.<tailnet>.ts.net`, open only to devices in your tailnet. No domain and no Cloudflare account;
  the phone runs the Tailscale app whenever you use it.
- **Cloudflare**: a named tunnel on a domain you own, behind Cloudflare Access. Arc never holds a Cloudflare API
  token; it holds only the tunnel token, in its secret store.

Either way the listener binds `127.0.0.1` only, and the push notifications go through Apple's push service, not the
tunnel.

## Set up with Tailscale

1. **Install Tailscale** on the PC and on the iPhone, and log both in as the same user.
2. **Turn HTTPS on for the tailnet** once: the admin console, DNS, HTTPS Certificates (MagicDNS must be on too).
   Without it the status reads "Serve is not enabled on your tailnet: enable it at <link>"; open the link, enable,
   and the address comes up by itself.
3. **Pick Tailscale** in Settings → Remote → Connection, or run `wsh remote setup --provider tailscale`. The tailnet
   address and the one login let in are read from `tailscale status`; `--hostname` and `--email` (or the two fields)
   override them, and a hand-set login is kept by later setups.
4. **Turn it on**: the switch, or `wsh remote on`. Arc runs `tailscale serve --https=443 http://127.0.0.1:<port>` in the
   foreground as its child, so the serve config lasts only while remote mode is on; turning off kills it and
   tailscaled drops the config. It takes port 443 of the tailnet address, so it clashes with a serve of your own there.
5. **On the iPhone**, with the Tailscale app connected, open the address in Safari, Share, Add to Home Screen, open it
   from the icon and tap **Turn on notifications**.

Every request must carry `Tailscale-User-Login`, which `tailscale serve` sets for a device's logged-in user after
dropping any copy the client sent, and it must match the stored login; a tagged device, a Funnel request or another
tailnet user gets 403. A program on the PC itself can reach the loopback listener directly and could forge the header,
but such a program can already drive Arc through `wsh`.

## Set up with Cloudflare

1. **Install cloudflared** on the PC: `winget install --id Cloudflare.cloudflared`.
2. **Create a named tunnel** in the Cloudflare dashboard (Zero Trust, Networks, Tunnels). Add a
   public hostname on your own domain (for example `arc.example.com`) pointing at
   `http://localhost:47821` (the default port; use your own if you pass `--port` below). Copy the
   tunnel token the dashboard shows.
3. **Create an Access application** (Zero Trust, Access, Applications, self-hosted) for that
   hostname, with one policy that allows only your email, by one-time PIN or Google. Note the team
   name (the part before `.cloudflareaccess.com`) and the application's AUD tag (on the
   application's overview).
4. **Give Arc the details.** The token is read from stdin, never a flag, so it stays out of the
   process list and your shell history:

   ```
   wsh remote setup --team <team> --aud <aud-tag> --email <you@example.com> --hostname arc.example.com [--port N]
   ```

   Type the token at the `Tunnel token:` prompt, or pipe it in. Setup prints the status; a re-setup
   keeps the stored phone subscription.
5. **Turn it on:** `wsh remote on`. `wsh remote status` shows whether the tunnel is `up`, and
   `wsh remote off` turns it off. The cockpit shows the same state in Settings → Remote; while remote mode is on, a
   tunnel that is down also raises the app bar's warning chip ("Remote down"), and a click on it opens Settings → Remote.
   Nothing about remote mode sits on the screen at rest.
6. **On the iPhone**, open `https://arc.example.com` in Safari and log in. Share, Add to Home
   Screen. Open Arc from the new home-screen icon (push only works from the installed app), and tap
   **Turn on notifications**.

`wsh remote status` reads, for example:

```
Remote mode: on
Address: https://arc.example.com
Local port: 47821
Tunnel: up
Phone: subscribed (1)
Setup: complete
```

If it prints `cloudflared not found`, install it as in step 1.

## Check the login on a real iPhone

The home-screen app keeps its own cookies apart from Safari, and the Access login redirects to the
team's cloudflareaccess.com address, which may open outside the installed app and never bring the
login back. Check this once, as the first use of the finished feature:

1. With remote mode on, open the installed app from the home screen and log in from inside it.
2. Have an agent ask a question and wait for the push on the phone.
3. Open the app from that push.
4. Answer the question, and see the agent continue at the desk.

A failed login looks like one of these:

- the login page opens in Safari instead of inside the installed app, and the app stays on the login;
- the app loops back to the login after you finish it.

If the login cannot be completed inside the installed app, report what you saw instead of
loosening anything. The Access check on every request and the owner-email lock stay as they are;
nothing is bypassed to make the login work.

## The project list

Under what waits on you, the phone page lists the agents that are alive in the cockpit, grouped by project: one group
per project, headed by its name, holding that project's agents, with the sleeping ones folded at its end. A session that
exited back to its shell is not listed, and a run's workers are not listed one by one: they are grouped under **Runs**
(below). The list is both a glance at what is running and the way into an agent's chat. It comes from the same
`/api/waiting` call as the rest of the page: its `projects` are the groups and its `orphans` the questions no agent
owns, which `BuildList` (`pkg/remotemode/list.go`) joins and orders from the questions and the roster (`BuildAgentList`,
`pkg/remotemode/agents.go`). A roster that cannot be read leaves the agents out rather than failing the page, and every
question is then a card under **Questions**.

From the top: **History** (in the header), **Questions** (only the ones no listed agent owns: a run worker's ask, or an
ask whose tab is not listed; each a card that opens the answer page), the project groups, **Waiting at the desk**
(**Held runs** when everything under it is a held run), **Runs**, **New agent**, **Computer**, then **Turn off remote
mode**.

Each row has the agent's name (and its project, only when that differs from the name), a dot coloured by what the agent
is doing, the state chip, and a second line: a working agent shows what it is doing, one asking you shows its question,
one waiting for approval shows what it wants to run, and an idle one shows the first sentence of its last reply (at
most 160 characters; arcterm rereads the transcript only when its file changed). Rows in a group are ordered asking,
needs approval, needs input, working, idle, the longest wait first within a state, then by name; the groups by their
first row in that order, then by project name, so the top of the list is what has waited longest on you. An agent's
group is its own project, whatever project the question it asks names.

- **Opening an agent.** Tap a row to open its chat, and read and write at once (see The chat below). The agent stays at
  the desk as it was, and both places can write to it. A row the phone cannot open (a codex, agy or opencode session, an
  agent with no terminal) is dimmed, has no ⋯ and does nothing.
- **Sleeping agents.** A project's sleeping agents are one line under its rows, "3 asleep": tap it to list them, the last
  to fall asleep first, each with how long it has slept, and tap it again to fold them. Their chats open like any other,
  and a message wakes the agent, then is delivered. One that fell asleep with its question still open is an ordinary
  row, so the question is not hidden. A project with only sleeping agents is listed too, after the others.
- **A question in its agent's row.** An agent that is asking draws its question under its line, joined to the row by
  the agent's block. With one question, single-select, with options, each option is a button: a tap answers
  (`POST /api/answer`, as the chat does), the row's options rest while the answer is out, and the row loses the question
  once arcterm has it. If the question was already answered or withdrawn, the row says so and the list refreshes. Any
  other question (several, multi-select, free text only) shows **Answer**, which opens the full-screen answer page. A
  press on an option or **Answer** never opens the agent.
- **A permission prompt in its row.** An agent waiting for approval shows what it wants to run, with **Approve** and
  **Deny** (`POST /api/agents/<tab>/approve` or `deny` with the prompt's `permid`). When the agent has moved past that
  prompt, the row shows why the press was refused, and the list refreshes.
- **Your place.** A refresh (every 10 seconds, and after an answer) keeps the page's scroll offset, and the line a
  refused press left stays on its row until that row's next press or until the row leaves the list.
- **Escalated questions.** A question passed up to you (an escalation) is answered from the phone like any other, and
  the phone buzzes once for it: its push id is the ask's, as before it escalated.
- **Runs.** A run with a live worker is one row under **Runs**: its name, the workers' states counted ("2 working · 1
  needs approval"), and **Needs you at the desk** when a worker is asking or waits for approval or input (such a run
  sorts first; the phone cannot answer a worker, it says to go to the desk). Tap it to open one line per worker (its
  task, "Review: " and the task for a reviewer, "Plan reviewer", "Verifier" or "Land resolver" for a stage session,
  then what it is doing); tap again to close it. Workers are read-only: they are their run's to manage. An open run
  stays open through the 10-second refresh, not a reload. A run's orchestrator lead and a Quick run's agent are not
  workers: they are ordinary rows.
- **The header's count.** It reads "N need you", or "Nothing waits on you", and counts each thing once: the open
  questions, the held, blocked and other items under Held runs, and every agent (listed, or a run's worker) waiting for
  approval or input. An agent that is asking counts through its question, not again as an agent, and a working, idle or
  sleeping agent never counts. The line under it counts what the page lists.

### An agent's menu

The **⋯** on an agent's row, and in its chat's header, opens a sheet with what the agent's row at the desk can do
(`pkg/remotemode/manage.go`, `pkg/wshrpc/wshserver/wshserver_remotemanage.go`):

- **Rename** changes the name at the desk too. An empty name goes back to the agent's own.
- **Sleep** ends the agent's process and frees its memory. When work still runs in the background, the sheet lists it
  and asks first (**Sleep anyway** ends it). An agent that writes a summary before it sleeps says so.
- **Wake**, in Sleep's place on a sleeping agent, resumes its session where it stopped, with no message.
- **Close** asks first, then closes the agent's tab at the desk. The conversation stays in **History**. An agent that
  works for a run that is not over is refused: close it at the desk, where the whole run can be closed.

Each is `POST /api/agents/<tab>/rename`, `sleep`, `wake` or `close`. A refusal shows its reason in the sheet.

### History

**History**, in the page's header, lists this computer's past Claude Code conversations, newest first, under Today,
Yesterday, This week and Earlier (`GET /api/sessions`). The ones a run's workers and reviewers had are left out. The box
at the top searches the titles, and **Load more** reads the next page.

- **Reading.** Tap a conversation to read it (`#session/<id>`). It is drawn as a chat is, older messages loading as you
  scroll up (`GET /api/sessions/<id>/transcript`). One an agent has open reads "open now", and a tap opens that agent.
- **Continuing.** A message sent from it opens the conversation in a new agent tab, in its project's folder, and is
  delivered there (`POST /api/sessions/<id>/resume`); the page then shows that agent's chat. If an agent opened it
  meanwhile, that agent gets the message: two processes never write one conversation. When the agent opened but the
  message did not go, its chat has the message back in the box, with the reason.
- A conversation Claude Code cannot open again has its box off and says it can only be read. One whose folder is gone
  is refused with that reason when you send.

### New agent

**New agent**, a button under the project groups and **Runs** and above **Computer** (or under "Nothing is waiting on
you." when nothing is listed), opens a sheet that starts a plain Claude Code agent on the PC, as the desk's **New agent**
dialog does, and opens its chat on the phone (`pkg/remotemode/newagent.go`,
`pkg/wshrpc/wshserver/wshserver_remotenewagent.go`).

- **Project:** the desk's project picker list (every folder Claude Code ran in, folded into its repo root, newest
  first; `GET /api/projects`), with a filter box. Four rows show, with **Show N more** for the rest; the newest is
  picked. While the list loads it reads `Loading projects…`, when it cannot be read it says arcterm is not reachable
  with **Try again**, and with no projects it says to run Claude Code in a folder at the desk once.
- **Goal:** the agent's first prompt, at most 16 KiB. **Start agent** needs a goal.
- **Model:** the Claude models the app knows, starting on the project's saved route.
- When the 5-hour window is at 70% or more, one line says how much is used and when it resets. It never blocks.

**Start agent** sends `POST /api/agents/new` (`{path, goal, model}`). arcterm opens the agent as a new tab in its
first window, registering the project if it has no channel yet, then waits up to a minute for its session to start, and
the page opens its chat. At the desk it is an ordinary agent tab; it is not a run. If the start fails (with no arcterm
window open on the PC, say), the sheet keeps the goal and shows why. If the agent started but could not be opened in
time, the sheet offers **Open this agent**, whose chat waits for it, and never starts a second one.

### Computer

Above **Turn off remote mode**, **Computer** has **Lock**, **Volume down**, **Mute** and **Volume up**, on the main
view and the empty one. A press is one request, with no confirm: unlocking needs your password at the desk, and locking
stops no agent. A refusal or a failure shows its reason under the buttons until a later press goes through
(`POST /api/pc/lock`, `POST /api/pc/volume` with `{"step": "down" | "mute" | "up"}`, `pkg/remotemode/pc*.go`).

- **Windows:** Lock calls `LockWorkStation`; each volume button presses the keyboard's media key once (about 2%).
  The heading also says **Locked** or **Unlocked**, read from the session's lock state (`/api/waiting`'s `locked`), and
  Lock rests while the screen is locked. A display only turned off still reads Unlocked.
- **macOS:** Lock runs `pmset displaysleepnow`, which locks the screen only when the account asks for its password at
  once on sleep (the default); volume moves the output volume by 6 points, and Mute toggles it.
- **Elsewhere** there are no controls: `/api/waiting` carries `pc: false` and the page leaves the section out.
- Off Windows `locked` is null and the heading names no state.

The page shows no volume level: neither platform's media keys can read it.

## The chat

The phone opens a claude or pi agent in a terminal that no run started, live or asleep: read its transcript, send the
next prompt, stop a turn, and approve or deny a Claude Code permission prompt. What you send is delivered as the desk's
Chat delivers it, as your own prompt, and a `/` or `!` command is typed into the agent's terminal, the only place one
runs. A message leaves the box at once and stays under the chat as "Sending…", or "Waking it, then sending…", until the
transcript has it. One that did not go returns to the box with the reason.

The chat reads like the desk's Chat, because the phone builds it with the desk's own code. Your prompts are bubbles; a
slash command or a skill is a chip with its arguments, and a `!` command is a card you tap to open its output. A message
Arc typed into the agent is an outlined card of Arc's, not your bubble. A stretch of tool calls is one folded row with
the desk's summary ("Edited 3 files, ran a command, read 6 files") and its time; tap it for its steps. The stretch the
agent is working in is open, and its last step shows as running with its elapsed time. Edits, reads and searches stay
one line each, with no diff and no file contents (**Changes** and **Files** below have those). A command (Bash or
PowerShell) is the one step that opens, to its output; a subagent step names the subagent and what it was asked. A
compaction, an interrupt and a finished subagent task are one-line dividers and rows. Code in a reply is coloured as at the desk (`highlight.js`, bundled from
`frontend/app/view/agents/remotehighlight.ts`). What you open stays open while new lines arrive, and opening or closing
a fold above where you are reading does not move what you read.

- **Older messages.** A chat opens on the latest messages (the stream's last 200 transcript lines). Scroll up to
  about one screen from the top and the page before them loads by itself (`GET /api/agents/<tab>/transcript?before=<byte
  offset>`, 200 lines a page, until a screenful of new messages or the session's start), inserted above while the
  message you were reading stays in place; while your finger is down it waits for the lift. Only the running session
  loads: an earlier one (after `/clear`) does not, and is in **History**. A new streamed line redraws only the messages
  that changed, and the chat follows the end only when you are at the end and not touching the screen. When the
  connection drops, the stream resumes at the byte after the last line the page has (the SSE `Last-Event-ID`), so the
  live messages continue with no gap and no repeat, and what you scrolled back through stays.
- **Answering in the chat.** While an agent asks one question (a Token burn card included), the chat shows it, with its
  options as buttons when it takes one pick, and words typed in the box answer it too (`POST /api/answer`, as on the main
  list). It reads **Sent** once arcterm has it, and if the question was already answered elsewhere it says so. An ask of
  several questions keeps the **Back to the list** link.
- **Leaving.** Back closes the chat and changes nothing at the desk.
- **When the agent goes.** Once its session exits or its tab closes, the chat says "This agent is gone". This lands about
  15 seconds later: an agent that drops out for less (seen once on a live claude session) keeps its chat, and the
  phone's sends and presses are refused until it is back.

### Changes and Files

An agent's chat has three tabs under its header: **Chat**, **Changes** and **Files**. The ⋯ and **Stop** stay in the
header on each, and the message box is on **Chat** alone, which keeps its place while another tab is open. Both read the
folder the agent works in, live or asleep, and neither can change anything in it (`pkg/remotemode/files.go`,
`agentfiles.js`). Nothing is read by a clock: a tab reads when you open it, a folder, a file or a diff when you tap it,
and **Refresh** reads again.

- **Changes** (`GET /api/agents/<tab>/changes`) is what is not committed in that folder: the branch and the count ("main ·
  3 files not committed"), then a row per file with its folder and its added and removed lines. Tap a row to open its
  diff under it (`GET /api/agents/<tab>/diff?path=…`). The list is the folder's: with several agents in one checkout it
  holds what each of them changed, where the desk's rail lists a Claude agent's own edits.
- **Files** (`GET /api/agents/<tab>/folder?path=…`) shows one folder at a time, folders first, with its path and an **Up**
  row. What git ignores is counted, not listed. Tap a file for its text (`GET /api/agents/<tab>/file?path=…`, at most
  512 KB, its first 1000 lines until you ask for the rest). A path that leaves the agent's folder, by `..` or through a
  link, reads as missing.

## Your other computers

With the peer port on (`wsh peer on`, the one that lets agents of two machines talk), the page also lists the
agents of your other computers, a group per machine: **Mac**, *this page runs here*, then **Windows**, *over Tailscale*.
Two machines on the same system have their tailnet names beside it. A machine is listed once it has answered on the peer
port, and both need this version.

- **Everything of an agent works there as here:** its chat, Changes and Files, its ⋯ menu, its questions and approvals,
  and that machine's **History**, whose link is beside its name. Its pages have the machine in their address,
  `#m/<machine>/agent/<tab>`, and its chat's header names it.
- **Not on this page for another machine:** starting an agent (**New agent on Mac** is the page's own machine), Computer,
  and its notifications. A phone is pushed by each machine whose own page it subscribed on.
- **The header** counts what needs you on every machine that answered.
- **A machine that does not answer** says "Not reachable. It may be asleep, or arcterm is closed there.", with **Try
  again**; the rest of the page goes on working. It is asked again once a minute. An older arcterm says so instead.

The phone talks only to the machine the page runs on. That one forwards `/api/m/<machine>/…` to the other's peer port
(`pkg/peer/phone.go`), which serves the page's own agent API there (`remotemode.MachineAPI`) whether or not its remote
mode is on. The phone's login is checked before anything is forwarded and does not go along; the other machine checks
that the ask comes from your tailnet login, as for every peer call.

## Hand to phone, at the desk

The desk can still mark a live claude or pi agent as handed to the phone. The phone page does not need it and shows
nothing for it: every agent above opens without it. What it does is turn remote mode on if it is off, and show
**On phone · Take back** in the agent's header at the desk.

- **From the cockpit:** **Hand to phone** in the agent header's More (⋯) menu, or `p` with the agent focused; `p` again,
  or the header's button, takes it back.
- **From a terminal:** `wsh remote hand [tab]` and `wsh remote take-back [tab]`. The tab is an id or a
  unique prefix. With no tab, `wsh` acts on the agent in the terminal it runs in, so an agent can hand
  itself over.

A run's task worker, reviewer, stage session or lead-started child cannot be handed over, nor can a codex session, a
sleeping agent, a closed tab, or a session that has exited back to its shell. A refused hand-over says why and does not
turn remote mode on.

The mark goes when you take the agent back, about 15 seconds after its session exits or its tab closes (wavesrv logs it
as `remote mode: hand-over of tab ...` in `waveapp.log`), and when remote mode turns off. It lives in memory only, so an
Arc restart clears it, even when remote mode itself comes back on at start. Re-running `wsh remote setup` keeps it.

## After an update

An installed page can stay in the phone's memory for days. `/api/waiting` carries `build` (the serving
wavesrv's version and build time), and a page that sees it change from the one it loaded with reloads itself
at its next refresh (10 s), so it runs the new page's code. It waits while an answer, a chat or the Turn off
confirmation is open, or while something is typed into a field. Every page file is served `Cache-Control: no-cache`,
so the reload fetches the new files. A page opened before this existed still needs one reload by hand.

## Turning it off

`wsh remote off`, the switch in Settings → Remote, or **Turn off remote mode** at the foot of the phone
page. The page then goes offline and the PC may sleep again.
