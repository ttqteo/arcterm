# Phone: new agent and a smooth chat — design

Date: 2026-11-29. Brainstorm: `.superpowers/brainstorm/phone-remote-more/brainstorm.json`.

## Intent

The phone page (remote mode, `pkg/remotemode`) can only drive work that was started at the desk: answer asks, take
an agent, read its transcript, send, stop, approve or deny. The owner wants the phone to do more, and the first thing
it should do is **start a new agent on the machine and chat with it straight away on the phone**.

## Goals

Two parts, one spec and one run (answer 8):

- From the phone page, pick a project, type a goal, pick a model and start a new agent.
- The new agent is an ordinary arcterm agent tab, as the desk's **New agent** dialog opens one (in the cockpit, the
  roster, Jarvis, the Token burn gate), not a quick run and not a separate system. *Builder question 1.*
- Once started, the phone takes the agent and opens the existing chat view (transcript, send, stop, approve, deny).
- The phone chat stops stuttering while an agent streams: a new line redraws only what changed (answer 7). The owner
  finds today's chat hard to use and its message loading unsteady (answer 6).

## Non-goals

- Cloning or forking an outside app (Happy, CC Pocket) or running one beside arcterm.
- Orchestrator runs, plans or initiative chunks from the phone.
- Attaching images, from the new-agent sheet or from the chat.
- Turning remote mode on from the phone (still an anti-goal of `2026-10-27-answer-arc-from-phone-design.md`).
- Starting agents from Telegram (`2026-10-16-telegram-asks-design.md` keeps Telegram to answering asks).

## Anti-goals

- A second chat surface or a second session model next to the existing take/chat view.
- Any new endpoint reachable while remote mode is off, or one that skips `handlerPost`'s Origin and JSON checks.

## Approaches

The question was whether to clone an existing GitHub repo and carry it on, or build on the phone page arcterm
already has. A separate judge weighed seven approaches:

- **Build on the existing phone page (picked).** The hard parts (take, chat, stream, transcript, approve/deny,
  push) already exist in `pkg/remotemode/handler.go:106-119`; a plain agent tab can be taken
  (`Eligible`, `pkg/remotemode/handover.go:119`); only a create
  endpoint and a sheet are missing. No new stack, no signed app.
- **Build on the phone page, borrowing Happy's new-session screen.** Same as above plus reading Happy (MIT) for UX
  ideas; Happy is React Native, so nothing copies straight into `phone.js`. Not needed for a sheet this small.
- **Run Happy beside arcterm.** Works today with no code, but Happy's sessions are invisible to the roster, runs,
  Jarvis and the Token burn gate, and it means two places to chat with agents.
- **Phone opens a tab that runs `claude remote-control`.** Still needs the same create button, pairs by QR at the
  machine (the owner is away from it), and bypasses the chat view arcterm already has.
- Dropped by the judge: forking Happy as the phone app (a Happy-protocol adapter in wavesrv and a signed Expo build,
  only to get back a chat view the page has), forking CC Pocket (Flutter, its bridge runs its own Claude Code), and a
  Telegram `/new` command (outside the Telegram spec's scope, no transcript to keep chatting in).

## Design

### The sheet

A **+ New** button sits at the right of the **Agents** heading (`pkg/remotemode/web/static/phone.js:698`). It opens a
sheet:

```
New agent                      ✕
[ lọc project…               ]
● arcterm           2 phút trước
○ mozox-api         hôm qua
○ thesis            3 ngày trước
  …
Goal
[ sửa lỗi Servers panel…      ]
[                              ]
Model  (Opus) Sonnet  Haiku
       [ Start agent ]
```

- **Projects:** the same list as the desk's New project picker, `PickerProjects`
  (`pkg/agentsessions/pickerprojects.go`): every folder Claude Code ran in, folded into its repo root, newest first,
  with a filter box. The newest project is selected by default.
- **Goal:** a multi-line text box; typed or dictated with the iPhone keyboard's own dictation. **Start** is enabled
  only when the goal is not blank.
- **Model:** one row (Opus / Sonnet / Haiku); the default is the project's saved route. The picked model is grey
  (`surface-selected`), not accent; the accent is only for **Start agent**.
- **Empty list:** with no agents the Agents heading is not drawn, so a **New agent** button sits under "Nothing is
  waiting on you.", above Computer.
- **Loading the list:** while it loads the Project section reads `Loading projects…`; if it cannot be read it reads
  `arcterm is not reachable.` with **Try again**; with no projects it reads `No projects yet. Run Claude Code in a folder
  at the desk once, and it shows here.` Start agent stays disabled in all three.
- **Motion:** the sheet slides up on open and down on close with CSS transitions (the phone page is plain JS and has no
  `springReveal`, which is the cockpit's), reduced motion honoured.
- **Boards:** `.superpowers/design/phone-new-agent/project/`: `Main` (list with + New), `Sheet` (default),
  `Sheet-notice` (filtered, limit lines), `Sheet-failed` (failed start, goal kept), `Empty` (empty list).

### Start

- The phone sends `POST /api/agents/new` (behind `handlerPost`, served only while remote mode is on) with the
  project, goal and model.
- wavesrv opens a plain Claude Code agent in that project, as the desk's **New agent** dialog does: the goal is the
  first prompt (its Task box), the model as picked, and the session stays open to chat. It waits for the agent's
  stream, then takes it as `POST /api/agents/{tab}/hand` does. A quick run is not used: its worker commits,
  reports, calls `wsh jarvis complete` and its session ends (`docs/guide/orchestrator.md:13`, `:121`), after which
  `Eligible` refuses it (`pkg/remotemode/handover.go:128`) and the phone's chat would stop.
- The take is marked as acted on (`handMarkActed`, `pkg/remotemode/take.go:54`): the goal was the first prompt, so
  leaving the chat view does not release the agent back to the desk.
- The phone opens the existing chat view for that agent.
- If the create fails, the sheet stays open with the goal kept and shows the reason; **Start agent** can be pressed
  again.
- If the agent was created but the take fails (no stream yet within the wait), the endpoint still returns the new
  agent's tab: the sheet replaces **Start agent** with **Open this agent** (which takes that agent) and never starts a
  second one, so no duplicate agent works on the same checkout. *Agent's call (builder question 3).*

### Limits

A plain agent is not a run, so there is no `runs:maxactive` cap and no overlap warning. Start agent starts at once.
When the 5-hour window is already high, the sheet shows one quota line (how much is used, when it resets),
informative only; it never blocks.

### Token burn cards on the phone

The owner wants a Token burn card to show on the phone with Allow / Deny (builder question 2). The code already sends
it there: `wsh tokengate` raises the card as an ordinary `AskCommand` (`cmd/wsh/cmd/wshcmd-tokengate.go:228-234`,
`Hold: true`), every pending ask becomes a Questions item in attention (`pkg/jarvis/attention.go:399-426`), and
`BuildWaiting` (`pkg/remotemode/waiting.go:65`) puts it on the phone. Not yet seen on a real phone. Confirmed by the owner:

- A Go test shows a held tokengate ask comes out of `BuildWaiting` with its Allow / Deny options.
- In a taken agent's chat, while the agent asks (a Token burn card included), the card is answered in the chat, as
  the approve/deny card is, instead of only the "Back to the list" link (`chat.js:520`). An answer sent from the chat
  counts as acting on the take, so leaving the chat afterwards does not release the agent to the desk.
- Only if a live check shows the card does not reach the phone is a new kind of waiting item added.

### At the desk

The agent is a plain agent tab, as if opened with **New agent** at the desk: in the sidebar, roster, Jarvis and the
Token burn gate, not in the runs list. Its header reads
**On phone · Take back** (`agentheader.tsx`), as after any take. `CHANGELOG.md` gets one `Added` line, marked
`<!-- big -->` with its `<!-- shot: … -->`.

### The chat: draw only what changed

Today every `lines` event of the stream (`chat.js:94`) calls `drawBody()`, which re-projects every line held
(`projectFor`), re-parses every reply's markdown, and replaces the whole body with `body.replaceChildren(...rows)`
(`chat.js:417`). The longer the session, and the more older pages are loaded, the more each new line costs, and the
DOM under the reader's finger is replaced while they swipe.

- Every chat item gets a stable key (for example the position of its first transcript line from the session's
  start; lines carry no offset of their own today, only each chunk's cursor, so the builder picks how).
  `chatItems()` (`chatmodel.js:189`) returns them keyed.
- `drawBody()` compares the new item list with the one drawn: an item whose key and content are unchanged keeps its
  DOM node; the last item, when it changed (a reply growing, a tool call getting its outcome), has only its node
  replaced; new items are appended; an older page is inserted at the top. A reply's markdown is parsed again only
  when its text changed. No whole-body `replaceChildren`.
- It follows the end only when the reader is at the end and not touching the screen; while they swipe it never sets
  `scrollTop`. An older page keeps the item under the reader where it was.
- No library: the page stays plain JS.

### The chat: reading older messages

From the owner's line "có thể đọc thêm tin nhắn cũ nữa", confirmed. When the reader is about one screen from the top, the next older page loads by itself (not
only on touching the top), inserted above without moving what they read, until the session's start. Only the running
session: an earlier session (after `/clear`) and finished conversations in Library still do not open on the phone.

## Context

- Chat loading today: opening a chat is blank until the stream's backlog, the last 200 transcript lines
  (`pkg/remotemode/handover.go:41-42`); when those project to few items, `fillScreen()` (`chat.js:440`) loads
  200-line pages one after another, redrawing everything after each. Each scroll to the top gains about 20 items
  (`transcriptpages.js` `SCREENFUL`, `pkg/remotemode/transcriptpage.go:12`).

- Today's phone endpoints: `GET /api/waiting`, `POST /api/answer`, `/api/off`, `/api/subscribe`,
  `GET /api/agents/{tab}/stream` and `/transcript`, `POST /api/agents/{tab}/{act}`, `/hand`, `/takeback`,
  `/release`, `/api/pc/lock`, `/api/pc/volume` (`pkg/remotemode/handler.go:106-119`). Reached over the tunnel or
  Tailscale (`tunnel.go`, `tailnet.go`).
- The desk opens a plain agent from the frontend (`frontend/app/view/agents/launch.ts`, `buildLaunchMeta`); there is
  no Go path for it today.
- GitHub repos looked at: slopus/happy (Expo app + CLI wrapping claude + encrypted sync server, MIT), its forks
  happier-dev/happier and hitosea/happy, K9i-0/ccpocket (Flutter), sijiaoh/pockode (O'Saasy licence, no
  contributions), orseni/claude-remote-hub, skelpo/mobilecode (archived). All run claude through their own wrapper.

## Left to the builder

- The two parts share no file: the chat in `chat.js`, `chatmodel.js` and their tests; New agent in `phone.js`,
  `phone.css`, the new Go endpoints and their tests. The phone page's bundle and `tokens.css` are regenerated once,
  at the end.
- Tests for the keyed drawing: `chatmodel.test.js` checks item keys stay stable across merge, prepend and a
  reconnect; a CDP scenario for the stream (a new line keeps the older items' nodes; reading mid-way is not pulled
  down).

- How wavesrv opens a plain agent: a Go path that creates the agent block with the same meta `buildLaunchMeta`
  builds, or a request to the open cockpit to launch it.
- Which window the tab opens in (the main open window, or the last focused one).
- A project in the picker with no channel yet: create its channel as the desk's New project picker does.
- The model row's choices come from the Claude routes the app already knows, not hard-coded ids.
- A `GET /api/projects` endpoint for the phone, built on `PickerProjects`.
- After changing the static files, regenerate the phone page's bundle and `tokens.css` as earlier commits did.
- Go tests for the new handlers, and a CDP scenario for the sheet (open, filter, pick a model, a failed create).
