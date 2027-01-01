# Architecture reference

Extracted from the repo-root `AGENTS.md` so it is read on demand rather than loaded into every
agent turn. `AGENTS.md` keeps the rules and gotchas; this file is the descriptive map.

Three layers, all part of the running app.

### 1. Tauri shell — Rust (`src-tauri/`)

Thin native host that replaces the Electron main process. `main.rs` mints a per-launch UUID auth key and **spawns `wavesrv` as a child process**, passing `WAVETERM_AUTH_KEY`, `WAVETERM_APP_PATH`, `WAVETERM_DATA_HOME`, `WAVETERM_CONFIG_HOME` via env. It then **parses the `WAVESRV-ESTART` line off wavesrv's stderr** (`estart.rs`) to discover the dynamically-assigned websocket/web ports. The frontend reaches native code through twenty-eight Tauri commands only (`init.rs`: `get_init`, `fe_log`; `commands.rs`: `set_window_init_status`, `open_external`, `reveal_path` (Reveal in Finder / Show in Explorer for a file or folder), `open_path` (a document or media file the File panel cannot show, in the OS default app; an allowlist of extensions, never one that runs); `canvas.rs`: `capture_webview`; `clipboard.rs`: `clipboard_text`, the clipboard's text for Quick translate's paste suggestion, read only after a new copy, or that macOS denies it; `droppaths.rs`: `drag_pasteboard_paths`, the files on the last drag's pasteboard (macOS); `pagekeys.rs`: `app_frame_action` (reload, Back, Forward, Open in the browser inside a pinned app's frame or a Page frame) and `app_frame_address` (such a frame's `location.href`, by a fixed script; Windows only); `portcheck.rs`: `port_answers`, a TCP connect to `localhost` or `127.0.0.1` for the Page tab's dot; `filewindow.rs`: `open_file_window`, `file_window_pin` (keep a file window on top) and `file_window_pids`; `notify.rs`: `notify_os`; `macwindow.rs`, macOS only: `set_folded_chrome` (the fold's hidden traffic lights, and the window on every Space when it folds over a full-screen app), `redirect_minimize`; `winframe.rs`: `hold_window_frame`, `cloak_window` (Windows: hides the window, shadow included, while the Full ↔ Float switch changes its frame); `foreground.rs`: `app_foreground`, whether the OS's foreground is arcterm's, another app's that hides arcterm, or one beside it, for `window:autosprout`, and `raise_topmost`, which lifts the folded Sprout above the app in front on Windows; `tray.rs`: `set_tray_status`, the menu bar / tray icon's count, red dot and visibility, from the cockpit, and `tray_popover_size`, the popover's height, from the `tray` window; `sidecar.rs`: `open_sidecar`, the Ctrl+P row "Open Sidecar", which builds the Sidecar window or brings it forward, and `sidecar_form`, the S button and the pin button: shrink to the small form and pin, restore, or pin alone, and the answer is the window's form, `sidecar_pids`, the processes drawing `sidecar.html` (the WebView2 renderers on Windows, its WKWebView's WebContent process on macOS), for the resource panel's own row, and `sidecar_corner`, the radius macOS rounds the window to (AppKit's `_cornerRadius`), which the alert frame follows). `sidecar.rs` owns Sidecar, a second webview window (`sidecar.html`, label `sidecar`, undecorated, resizable down to 340×440, capability `sidecar.json`): it opens maximized on a screen other than the main window's, or centred with one screen, closes when the main window is destroyed (not when it is hidden to the tray icon), and emits `sidecar:closed` to the main window when it is gone; it reopens as last time (`sidecar-frame.json` in the app config dir keeps whether it was open, its frame, built from `winframe.rs`'s, full screen, the small form with the frame the S button returns to, and the pin; only the person's own close keeps it shut at the next launch). The S button's shrink is 340×440 logical at the scale of the screen holding the window's centre, keeping its top-right corner, clamped into that work area; the window's frame has the host as its one owner, so the page holds no window permission for it (`sidecar.json` has no set-position or set-always-on-top). `tray.rs` also owns the tray icon and its popover, a second webview window (`tray.html`) created on open and destroyed on close; the cockpit feeds it over the `tray:snapshot` / `tray:act` events. `winframe.rs` reopens the window at its last Full frame (`window-frame.json` in the app config dir), held while Float or the fold shrinks the window. The window is borderless (`decorations: false`), and transparent, so the float can fold into a free-floating Sprout — the titlebar/app-bar is drawn in React.

Migration principle (from prior phases): don't re-port Electron-IPC-shaped contracts; build the Tauri-native primitive and let the old method die.

### 2. Go backend (`cmd/`, `pkg/`)

- **`wavesrv`** (`cmd/server`) — the main backend process: SQLite-backed object store, an HTTP server (`pkg/web`) for service calls, and a websocket for RPC.
- **`wsh`** (`cmd/wsh`) — the CLI helper binary (cobra-based) that ships inside terminals and gets copied to remote hosts; it talks back to `wavesrv` over wshrpc. `wavesrv` locates it via `WAVETERM_APP_PATH`. **Agents report into the cockpit through `wsh`**, so if it isn't on PATH in a spawned shell the cockpit stays empty.
- Other `cmd/*` are codegen (`generatets`, `generatego`, `generateschema`) and test harnesses.
- **`apple-translate`** (`pkg/translate/apple/main.swift`, macOS only) — a Swift helper beside `wavesrv` in `{app_path}/bin`, built by `swiftc` (Taskfile `build:translate:macos`) and shipped by `tauri.macos.conf.json`. Quick translate's `translate.Engine` runs it once a request for Apple Translation on the device when Google cannot answer.

**`pkg/wshrpc` is the spine** — the unified, typed RPC system spanning frontend ↔ wavesrv ↔ wsh ↔ remote. Nearly all cross-process behavior is a wshrpc command. `WshRpcInterface` (in `wshrpctypes.go`) is now **composed from per-domain interfaces** split across `wshrpctypes_*.go` (`_runs`, `_dag`, `_channels`, `_jarvis`, `_agents`, `_agentsync`, `_ask`, `_effort`, `_tasks`, `_ui`, `_projects`, `_blocks`, `_git`, `_file`, `_stream`, `_secrets`, `_notify`, `_board`); `wshserver/wshserver_*.go` implements them file-per-domain, `wshclient` is the typed client, routing is by route IDs (`pkg/wshutil/wshrouter.go`).

Other core packages:

- **`pkg/service`** — HTTP-callable backend services (`clientservice`, `windowservice`, `workspaceservice`, `objectservice`, `blockservice`), reached from the FE via `callBackendService` (a `fetch`, used during early boot before the websocket is up).
- **`pkg/waveobj` + `pkg/wstore`** — the ORef-addressed object model (client/window/workspace/tab/layout/block, plus cockpit types like `Run`) persisted in SQLite and mirrored to the frontend.
- **`blockcontroller`** (terminal/block processes), `remote/fileshare` + `remote/connparse` (file ops over wsh connections), `filestore`, `secretstore`, `wconfig` (config + JSON schema).

Cockpit-specific backend domains (all newer than the Electron→Tauri migration):

- **Runs / Channels** (`wshrpctypes_runs.go`, `pkg/consult`) — the run model. A `Run` is a goal executed in phases (`quick` or `orchestrator`); `CreateRunCommand` spawns the first worker, `AdvanceRunCommand` completes a phase and spawns the next. `pkg/consult` runs one-shot headless CLI agents (claude, pi) behind the Channels "ask @runtime" gesture.
- **Orchestrator engine** (`pkg/orchestrate`, `wshrpctypes_dag.go`) — the deterministic DAG engine an orchestrator run's lead hands its plan to: worktrees, lanes, merges, Setup/Verify/Check/Final. `docs/guide/orchestrator.md` is the user-level guide (Vietnamese).
- **Agent pair** (`pkg/agentpair`, `wshrpctypes_pair.go`) — a working agent and its judge(s): stored pair files, the `arc-pair` / `arc-judge` block parsers and the stop rule are pure, and a `Manager` relays each side's reply to the other and holds heavy commands in `JobSlotCommand`; the frontend draws it as the `pair` centre mode (`pairSelAtom`, `showPair`) and the rail's Decided tab, both reading `pairstore.ts`. `docs/guide/agent-pair.md` is the user-level guide (Vietnamese).
- **Jarvis second brain** (`pkg/jarvis*`) — conversation backend plus dossiers (`jarvisdossier`), attribution (`jarvisattrib`), continuity (`jarviscontinuity`), capture-on-dispatch (`jarviscapture`), and volunteered loose ends (`jarvisvolunteer`). Recall, embeddings and proactive resurfacing were retired.
- **Wave Vault** (`pkg/wavevault`, `memroots`) — the durable-knowledge store Jarvis reads: `memroots` is the single registry of vault locations (`memory:vaultpath` is the root's source of truth, resolved in `wconfig`), `wavevault` the typed retriever over its collections (`tasks`, `decisions`, `attachments`, …). The vault also holds initiatives (`efforts/<oid>.json`, read and written only through `pkg/effortstore`), the Jarvis profile and the portable settings layer (`config/`), and syncs across machines when it has an `origin` remote (`wavevault.Sync`, the loop in `syncloop.go`, `wsh vault remote|sync|status`; spec `docs/superpowers/specs/2026-10-01-vault-sync-design.md`). The memory subsystem that also lived here — `memvault`, `memgarden`, `memdistill`, the Vault surface and the 17 `Memory*` RPCs — was removed; see `docs/deferred.md` for the recovery command.
- **Scanners** (`pkg/usagestats`, `pkg/agentsessions`, `pkg/gitinfo`, `pkg/bgagents`) — read-only readers over on-disk agent transcript JSONL, git state, and `claude agents --json` that feed the Usage and Files surfaces and the Agent surface's sidebar and Conversation History.
- **`pkg/agentask`** — the agent-cockpit ask protocol. Note that multi-answer is gated **server-side** in `encode.go`.
- **Research ledger** (`pkg/research`, `wshrpctypes_research.go`; spec `docs/superpowers/specs/2026-12-29-research-hub-design.md`, whose "Builder's decisions" win) — a project's `.arc/research.yaml` points at each experiment's conclusion and rule in the repo and in commit messages. wavesrv parses it, follows the pointers, compares a signed rule with its version at the signing commit, runs the paper check (a fresh read-only Claude session) and keeps its result and the person's Ignores in `research-checks.json` in the data dir; one RPC answers the whole ledger, resolved, and the views (`frontend/app/view/research/`) only draw it, asking again every 2 s with the stamp they hold. `docs/guide/research.md` is the user-level guide (Vietnamese).
- **Boards** (spec `docs/superpowers/specs/2026-11-19-kael-boards-design.md`, ported from Kael's fork) — an Excalidraw drawing per topic, per project, that a claude agent draws with `wsh board draw`, which briefs a cheap read-only drawer. `pkg/boardstore` keeps `<data>/boards/<project>/<id>.excalidraw` and a sidecar (the board's turns, its agent's tab id, the drawer's session id), saved rev-guarded; `pkg/boarddrawer` runs one headless `claude --model sonnet` (`Read,Grep,Glob`) per turn, which either draws or flags the line as a question; `pkg/boardforward` writes the `[From board "…" · turn <id>]` marker and finds the agent's reply, and `wshserver/wshserver_board*.go` implements the `Board*` commands (`wshrpctypes_board.go`) and the forwarder. wavesrv publishes the **`board:update`** event (`wps.Event_BoardUpdate`, `wshrpc.BoardUpdateData`) on every change. The drawer's answer is element skeletons, so the frontend lands it: `view/boards/boardapplier.ts`, mounted once as `BoardsFeed` in `cockpit-root.tsx`, reads a board's inbox on `board:update`, converts it with Excalidraw (one undo step on the open canvas, else a rev-guarded save of the file) and acks it; an answer may carry a `graph` (nodes, labelled edges, groups; checked in `pkg/boarddrawer/graph.go`) that `view/boards/boardlayout.ts` lays out with dagre over text measured in the board's face, so no label lands on another; `@excalidraw/excalidraw` loads by `import()` only when a board shows or an answer lands. A board shows as a layer in the agent's cell beside `ChatLayer` (`boardsplit.tsx`, `boardsplitstore.ts`), Chat draws a card per board and a chip on a forwarded message, and Library's Boards tab lists every board again.

### 3. Frontend — React 19 + Vite + Tailwind 4 + jotai (`frontend/`)

The **Tauri cockpit (`frontend/tauri/main.tsx`) is the sole shipping frontend** (the Electron entry was removed in the Phase 5b teardown). Path aliases: `@/app`, `@/store`, `@/util`.

**Boot flow** (`frontend/tauri/main.tsx`):

1. `invoke("get_init")` → fetch `InitData` (endpoints, auth key, identity) from Rust.
2. `installTauriApi(init)` — builds `window.api`, the `HostApi` over Tauri `invoke`/`listen`.
3. `resolveBootIds()` — HTTP calls to the Go services to find the client/window/workspace/tab IDs (Electron used to supply these via IPC).
4. `bootWaveCore()` (`frontend/app/boot/boot-core.ts`) — connects the wshrpc **websocket** on the tab route, inits `GlobalModel` + jotai atoms, pins the client/window/tab/workspace objects via WOS, loads config.
5. Renders `<CockpitRoot/>`.

**The cockpit is one window with N surfaces, not tabs.** `CockpitRoot` (`frontend/app/cockpit/cockpit-root.tsx`) constructs a single long-lived `AgentsViewModel` (`view/agents/agentsviewmodel.ts` — the shared model that nearly every surface reads) and renders `CockpitShell` (`view/agents/cockpitshell.tsx`), which switches on `model.surfaceAtom`. Two orders name the surfaces (`view/agents/surfaceorder.ts`, re-exported by `view/agents/agents.tsx`): `RAIL_ORDER` is what the NavRail draws — the core group (Cockpit, Jarvis, Agent, Usage, Library) above its tools (Code, Diff) — and `SURFACE_ORDER` is the chord order, cockpit, jarvis, agent, usage, code, files, library, which is `Ctrl+1..7`. They differ because Library sits fifth on the rail and is Ctrl+7, so the rail's Ctrl-held digit hint reads `SURFACE_ORDER` (it shows the chord that works), while `[` `]` and the start-surface options follow `RAIL_ORDER`; `setup` and `settings` are `SurfaceKey`s deliberately outside both. What is over lives on the **Library** surface (`view/library/librarysurface.tsx`, state and routes in `view/library/librarystore.ts`), kept apart from what is live: four tabs — Conversations (Conversation History's list and detail; one ended session's or run's pane at full width when opened from outside Library, with Back returning to where it came from), Canvases (the Canvas gallery), Councils (every council, closed ones too) and Boards (every board an agent drew, per project; one whose agent is alive opens beside that agent's Chat on the Agent surface instead). A council the Agent tree still lists (it runs, waits, is pinned, ended a day ago or less, or is unread) opens in Agent's centre column; any other opens inside Library's Councils tab, on Library's own selection (`LIBRARY_COUNCIL_HOST`; the council views read their host through `useCouncilHost`, `view/agents/councilhost.ts`), and `openCouncil` is the one router that chooses. The Agent surface's centre column has a mode in `centerModeAtom` (`view/agents/agentcenter.ts`, whose header lists them) — the live terminal, a council, a project's Overview (`projectoverview.tsx`, opened from a project folder's right-click menu) and a held agent — and its sidebar is one tree per project (`projectTree` in `agentsidebarmodel.ts`: a folder per project holding its agents, then its terminals and tools). The app bar's project switcher narrows the tree to one project, while the centre keeps the agent you chose; Library lists every project whatever it says. Two consequences:

- **Only the Agent surface stays mounted** when off-screen (hidden via `display:none`, so its live xterm is never torn down and re-fitted at a stale size). Every other surface unmounts on switch — surface-local `useState` is lost, so persist anything survival-worthy in a per-entity jotai atom.
- Cross-surface concerns (pending-launch pruning, ask-draft reset, channel priming) live in the always-mounted shell, not in a surface.

The Office (floors, rooms, the notice board) is a view of the Cockpit surface (`cockpitoffice.tsx`), unrelated to
Jarvis. The nav badges are disjoint (`navrail.tsx`): Cockpit counts the agents that need you, Jarvis the rest that
waits on you (gates, runs to confirm or land, escalations), Agent the agents with an unread turn, Setup the projects
whose memory has a change to review.

### Agent surface rules

- **The terminal stack is one CSS grid parent that is always rendered, never conditionally.** It is a deliberate
  exception to DESIGN.md's "grid only for card grids" (a 2x2 of live terminals, not a card grid): don't "fix" it back to
  flex. Every agent and terminal that has a block keeps its cell wrapper under it with a stable `key`, and its
  `CockpitFocusPane` once mounted stays mounted until its terminal closes; `panemounts.ts` mounts the app's own agents
  and terminals the first time they show (so the first load does not replay them all at once), and one opened later at
  once. `agentgrid.ts` / `gridstore.ts` only decide which panes show and where (inline `gridRow`/`gridColumn`; the rest
  `hidden`), and a cell is an agent or a terminal (a tool is a terminal); the terminal in the panel under the agent
  (`terminaldock.ts`) is never a cell. Re-parenting a pane or rendering the stack conditionally remounts the xterm and
  replays the TUI. Panes refit through `term.tsx`'s ResizeObserver, so keep the tracks `minmax(0, 1fr)`, the cells
  `min-w-0 min-h-0`, and nothing animating a cell's size.
- **The agent's header is drawn into the app bar through a portal, and stays a child of the surface.** `AgentSurface` renders
  `AgentHeader` (`agentheader.tsx`) with `createPortal` into the bar's slot (`[data-bar-header-slot]` in `cockpit/app-bar.tsx`,
  held in `barHeaderSlotAtom`), so the header keeps its React parent, its handlers and the surface's model, and no terminal
  pane changes parent. `headerInBar` (`barheader.ts`, pure) is the one rule that says whether it is there (the Agent surface
  on screen, an agent rather than a plain terminal, not Float, not a split cell's, not a board with no live bubble in focus,
  not under a maximized dock, the stack not hidden unless it shows a pair's conversation); the surface writes the answer to
  `headerInBarAtom` in a layout effect, and the bar's grounds and line, the rails' top line and the Christmas lights read
  it. A split draws the header in its active cell instead (`cell` prop, 36px). Focus on a button of the bar's header counts
  as focus on the surface (`chattypingtarget.ts`), so a letter typed after pressing the view switch still goes to Chat.
  The ⋯ menu's rows are the pure `agentheadermenu.ts`; `agentheader.tsx` only maps a row to an icon and a click.
- **A box around transcript content clips with `overflow-clip`, never `overflow-hidden` or a scroller.** A code
  block's head and an opened step row are sticky below the pinned prompt band (`top: var(--pinned-prompt-h)`); a box
  that hides or scrolls becomes their scroller, so they pin that far down inside the box, over its first line. This
  holds for a fold, a reveal, a card, and a height animation's inline `overflow` (set `clip`, or let it end
  `visible`). `scripts/cdp/stickyheads.mjs` checks it after every CDP scenario.
- **Inside the Agent surface, `model` is a copy that holds the roster and the clocks while the surface is off screen**
  (`offscreenmodel.ts` `agentSurfaceModel`, made in `cockpitshell.tsx`): `agentsAtom`, `terminalsAtom`, the lineage and
  `nowAtom` / `structuralNowAtom` move on there only when the roster changes shape (an agent or terminal that came, left,
  changed state, project, run or session, or fell asleep), and are live again in the render that shows the surface. So
  nothing under `AgentSurface` may be the one place that reacts to an agent's activity, usage or age while another
  surface shows: that belongs in the shell (`ShellSync`), which reads the cockpit's own model.
- **`focusIdAtom` stays the one "selected agent", and it holds a terminal's id too.** `AgentSurface` reconciles the
  saved grid against it, so every route that selects an agent or a terminal (the tree, `j`/`k`, Ctrl+Tab, the palette,
  the picker) obeys one rule: a cell of the split takes focus, any other shows alone and leaves the split as it was (a
  grid of one cell follows it), and picking a terminal no longer docks it; the grid never overrides a focused agent or
  terminal, it is only the fallback when nothing is in focus. Only a drop, Open in split or a cell's x reshapes a split,
  and those act on the grid on screen (`gridstore.currentGrid`), so one opened from a tab shown alone replaces the split
  kept aside.
- **The right panel has an owner key, not always an agent id** (`railowner.ts`). It is the focused agent's, except while
  a board on the stage has none of its live bubbles in focus (`boardbubbles.ts panelBoard`): then it is the board's,
  `board:<project>/<boardId>` (`boardrail.tsx`), Files of the board's project and its file tabs, with nothing toward an
  agent. Panel state (`railPanelsAtom`, `railTreeStateAtom`) and the file-tab helpers take the owner key; a board key
  never goes into `focusIdAtom` (`openFileInPanel` moves the focus only for an agent).
- **The sidebar is one tree per project**, not an Active section plus a Terminals section: `projectTree` in
  `agentsidebarmodel.ts` builds a folder per project holding its agents, a divider, then its terminals and tools (Home
  holds the terminals with no project), and it is the whole sidebar: past conversations, the Canvas gallery and the
  councils the tree no longer lists are Library's, not rows or a section here. A board is a peer of its folder's agents,
  showing only its name; the agents that are its bubbles keep their own places and say ` › <board>` (`markBubbles`). A
  plain terminal is a peer of an agent
  and takes the centre when picked; the panel under the agent is a place you move a terminal to, and it folds to a
  strip.
- **A tool** is a plain terminal (`controller: "shell"`, `cmd:firstcommand` the tool's command) whose block meta
  `tool:id` is its only lasting marker. The catalog is Go (`pkg/arctools`, plus the user's `tools.json` in the config
  dir, answered by one wshrpc command with PATH status); the pure model is `view/agents/toolsmodel.ts`, the state and the
  open / install actions `toolsstore.ts`, the views `toolslibrary.tsx` (Setup → Tools), `toolpicker.tsx` and the New
  dialog's Tool row.
- **A service** is a tool with a page (a localhost url, or `port: "auto"`; `arctools.IsService`): wavesrv's
  `pkg/services` holds it as one `cmd`-controller block (`tool:service`) in a tab of its own, starts it when it shows,
  restarts it after a crash and stops it a minute after it leaves the screen once nothing it started is still working
  (`services.Busy`) and its `viewers_url`, when it has one, says no browser tab outside arcterm shows its page
  (`Deps.Viewers`), unless it is set to Keep running; the cockpit reads its state through
  `view/agents/servicesstore.ts` (the five service commands and the `services:changed` event), and words its tree row,
  page header and Setup → Tools row from the pure `servicesmodel.ts`. The Agent tree lists a service once it is opened
  and keeps it when it stops on its own; only the row's Hide takes it out (`hiddenServicesAtom`, localStorage
  `apps.hidden`) until it is opened again (from its tab, the rail, its switch under Also in the list in the Sidebar panel,
  `railmodebutton.tsx`, or Setup → Tools); Setup → Tools manages the apps (state, Pin, Keep running, Stop, Restart,
  Open), and the Servers popover (the palette's Servers row, or the warning chip when servers have no owner) names a
  service's server `app · <name>`. There is no Services chip or popover in the app bar. A service can also be pinned
  to the nav rail (up to three, under Diff; `railapps.ts` is the pure model,
  `railappsstore.ts` the localStorage `apps.rail` list and the shown service): it opens as the `app` surface
  (`appsurface.tsx`), whose body publishes the app slot, so the one page frame moves there through the shell's
  `AppFrames` without a reload.
- **The Page tab** (`pagepane.tsx`, `pagemodel.ts`, `pagestore.ts`; spec
  `docs/superpowers/specs/2026-12-28-localhost-panel-design.md`) shows one dev server page per agent on the rail, drawn
  by the same `AppFrames` after the pinned apps' frames (slot, one-minute limit and loading line shared; the frame is
  named `arc-page-<agentId>` and keyed `page:<agentId>`, and only a Page frame is sandboxed). `frame-src` allows
  `http://127.0.0.1:*` and `http://localhost:*`. A clicked outside link is caught by `src-tauri/src/pagelinks.js`, a
  host script added to every frame that acts only in a frame named `arc-page-…` and calls `window.open`. The script also
  keeps the page from opening a window with no click or key in it.

Frontend structure:

- **`frontend/app/store/`** — the state + IPC core: jotai atoms (`global-atoms`, `global`), `GlobalModel`, the wshrpc client plumbing (`wshclient`, `wshclientapi` [generated], `wshrouter`, `wshrpcutil`, `tabrpcclient`), **WOS** (`wos.ts` — `loadAndPinWaveObject`, ORef objects mirrored from Go), `wps` (wave pub/sub events), and keybindings (`keybindings/` — matcher, dispatcher, g-leader chords; `keymodel.ts` is the older layer).
- **`frontend/app/cockpit/`** — window chrome + global overlays: `cockpit-root`, `app-bar`, `command-palette`, `hints-footer`, `shortcuts-cheatsheet`. From 1536 CSS px (`widewindow.ts`) the footer is mounted (key hints, servers, version: `footerstatus.tsx`), and the app bar's quota beside New shows every plan window (`usagemeters.tsx`); a narrower window has no footer, and the bar has each provider's 5h figure and the warning chip (`compactalert.ts`). From 1200 CSS px the bar also has the Jobs chip, and the machine's CPU and RAM left of the quota in its box (`HeaderFigures`); every figure of that box opens the one Consumers panel, ranked by it. On the Agent surface the bar is two columns while the sidebar is open (`barSidebarPx` in `barheader.ts`: the left part is the nav rail plus the Agent list wide, on the sidebar's ground), and it holds the agent's header in its slot (see the header's portal under Agent surface rules).
- **`frontend/app/view/agents/`** — by far the largest area (~350 files): the surfaces themselves plus their stores. It surfaces external Claude Code / pi agents driven by hooks/reporters that live **outside this repo** (under `~/.claude`); see `docs/agents/`.
- **`frontend/app/view/jarvis/`** — the Jarvis surface: the Brief, the record peek, the run sheet, and the `openref.ts` cross-surface router, which splits each target into a load (proves it exists, writes nothing) and a select (writes the destination's selection, open only), so `peekTarget` can show the item view in the avatar popup (`petpeek.tsx`) without landing on it.
- **`frontend/app/view/library/`** — the Library surface (`librarysurface.tsx`: the tab strip and the tab's body) and `librarystore.ts`, its module-level state and every route into it (`showLibrary`, `showLibrarySession`, `openCouncil`, `LIBRARY_COUNCIL_HOST`). The views it shows (Conversation History, the Canvas gallery, the council views, the session and run panes) are still under `view/agents/`.
- Remaining `frontend/app/view/` entries: `orchestrate` (run and DAG UI), `code` (the Code surface), `codeeditor`, `term`.
- **`frontend/app/waveenv/`** — the DI seam: `WaveEnv` bundles rpc/atoms/wos/services so models can be constructed against a mock in tests.
- `frontend/app/element` (UI primitives), `frontend/app/modals` (the modal host).

### English study mode (`pkg/study`)

Spec `docs/superpowers/specs/2026-12-09-english-study-mode-design.md`; its "Builder decisions" section is binding. An
English only switch makes every Claude agent the person chats with write at their level, corrects each message they send,
folds a summary under each reply, fills a notebook of words for spaced review, and sets a daily typed interview practice.
A second spec, `docs/superpowers/specs/2026-12-09-study-tips-design.md` (its "Builder decisions" are binding too), adds
tips, the English hours schedule, Say lines, the words of the day and the use-it sentence; they are described after the
flow and in "Where files live". A third, `docs/superpowers/specs/2026-12-10-study-five-features-design.md` (its "Builder's
decisions" are binding), adds English-first meanings, adding words (the Words tab's box, Chat's `w`, Quick translate), the
monthly test, the study agent and the first-time tour; they follow the use-it step. A fourth,
`docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md` (its Decisions are binding), adds Listen under a
reply and the slow read; they follow the tour.

**One owner: `pkg/study` in wavesrv holds every study fact** (toggle, level, notes, notebook, counters, recaps). The hook,
the mod and the cockpit only ask it, through the `StudyCommands` RPCs (`pkg/wshrpc/wshrpctypes_study.go`; the glue is
`wshserver/wshserver_study.go`, over one `study.Service` per wavesrv). wavesrv publishes `study:changed {part, session?}`
(parts `notes` with the session, `words`, `state`, `today`, `overview`, `test`, `read`) and the cockpit's feed re-reads on it. Nothing
reads a study file but wavesrv.

**The flow of one message:**

1. **The context line.** The synchronous `UserPromptSubmit` agent hook (`cmd/wsh/cmd/wshcmd-agenthook.go`, its last act,
   2 s timeout) asks `StudyPrompt`. wavesrv records the toggle mark and a pending note, and answers the level's context
   line, which the hook prints as `hookSpecificOutput.additionalContext`; `""` when study is off or the agent is not
   eligible, so the hook prints nothing. It works with no arc mod, or when another plugin skips the mod's hooks.
2. **The model call, in the agent's own claude.** The arc mod (`claude/arc-mod/hooks/study-core.ts`, `studyCall` in
   `register.ts`, begun from `prompt.submit` and `turn.complete` beside `suggestReplies`, never awaited) runs
   `wsh study begin` (hidden; stdin `{kind: user|reply, session, text}`, stdout one `{key, system, prompt}` line or
   nothing), runs the completion on haiku at low effort with a 5 s cut (`$.model.complete`), then runs
   `wsh study end --key <key>` with the answer on stdin, or `--failed`. The key is opaque: `StudyHookBegin` makes it, so
   it names the call (session, message, kind), not the text. `pkg/study/hooks.go` is the `pkg/chatsuggest` Begin/End/Await pattern.
   A reply's call is begun for every answer and wavesrv answers it with nothing unless the session's last prompt was a
   study message. What the mod makes never enters the agent's context.
3. **The note is stored** by `StudyHookEnd`: `parse.go` reads haiku's tagged lines (`BETTER/FIX/ALSO`, `GOOD`, `INEN`,
   `SHORT/VI/WORD` of a reading, a reply's `WORD` lines (or `NONE`), and the tips spec's `SAY` and `TIP`, never JSON), the note goes to the machine, words go to the
   notebook, `FIX` lines to the mistake log and the counters to the vault, and `study:changed notes` goes out. An empty or
   failed answer stores `state: failed`. A `SAY: <Vietnamese phrase> => <English>` line (a mostly-English message with a
   Vietnamese phrase inside) makes the verdict `fix`, puts the English in the notebook (source `say`) and stays out of the
   mistake log and every counter. A reading note's `TIP:` line is one of the two Reading tip ids Go knows (`read-skim`,
   `read-long-sentence`) and a bad one is dropped without failing the note. `settle` sets each fix's `Tip` (`full`, or
   `chip` from the fourth time) from the tip counter before the note is stored, so a note redrawn later keeps its look.
4. **Chat draws it** (`frontend/app/view/study/chatstudy*.ts(x)`): the correction box under the bubble, the Reading card
   for a long paste, Listen under a reply to a study message (hidden by Settings → Appearance → Chat's switch,
   localStorage `chat.listen`; a reply's note draws nothing, it only adds the reply's words to the notebook), and the
   toggle lines. It reads
   `StudyNotes{session}` on mount, on reconnect and on `study:changed notes`. A note still pending 6 s after Chat drew
   its message is asked for with `StudyNoteAsk`: wavesrv waits for the mod (2 s to begin, 10 s to end), else runs a
   **headless claude** (`headless.go`: haiku, no tools, MCP servers or settings, an empty working folder; ~60 MB private
   (~185 MB working set) and 3-7 s a call, measured 2026-12-18; at most 2 at once) and stores the outcome. **Chat's
   text must equal the hook's text**: a note is keyed by `study.Key(text)` (= `chatsuggest.ReplyKey`, TS twin
   `studykey.ts`, same test vectors), so Chat sends the whole `item.text` for a message and the reply's last prose, or
   wavesrv makes a second note and a second call.
5. **The daily practice and the Monday rule** run in wavesrv with no agent: `StudyToday` and `StudyTodayCheck` call
   haiku headless (`practice.go`; the notes folder is cut into units by heading and tagged by `interview.go`), and the
   Monday re-evaluation (`weekly.go` `RunWeekly`) is a rule over the counters, no model, run by the first `StudyState`
   on or after Monday whose week has no recap.
6. **The English hours** (`schedule.go`) run in wavesrv with no agent, so the switch changes on time with Chat closed.
   `Service.StartSchedule` (started by `wshserver.StartStudySchedule` from `cmd/server/main-server.go`; a snapshot store
   skips it, since it writes the vault) ticks every minute, finds the newest start or end boundary of the hours at or
   before now and, when it is newer than the one this machine last applied (`schedule.json`), applies it once: the start
   turns English only on unless today is before `offUntil`, the end turns it off. A machine that slept through 9:00 turns
   it on when it wakes, and a manual turn between two boundaries stays until the next one. The hours are the machine-local
   setting `study:hours`, read each tick (`""` is `mon-fri 09:00-18:00`, `off` turns the schedule off, otherwise
   `<day>-<day> HH:MM-HH:MM`; `ParseHours`, an unparsable value reads as the default and is logged once). A manual off
   (`StudySet englishonly=false`) inside this machine's hours also writes `offUntil`, the next working day, so no machine's
   schedule turns the switch back on before then; a manual on clears it, and the schedule's own end-of-hours off never
   writes it. `scheduleView` adds `Hours`, `Until` and `OffToday` to the state the toggle's label reads
   (`studytoggle.ts`); writing `study:hours` publishes no study event, so the rail reads the state again after it saves.
   A machine with no `schedule.json` (its first launch, or hours that were off until now) only records the newest
   boundary, so the first one it applies is the next: a launch inside the hours does not turn English only on at once. A
   `schedule.json` that does not parse is not a first launch; it applies the newest boundary as before.
7. **The words of the day** (`daily.go`): the first read of a day (State, Words or Overview) writes
   `<vault>/study/daily/<date>.json` (`{"date", "words"}`, the spellings; the meaning and the done mark come from the
   notebook) under a lock, at most 10 words: New words still left from the newest earlier list, then New notebook words
   by how often they came again (`Seen`, bumped when a word the notebook has comes again), then words of the embedded
   word lists, which enter the notebook with source `list`, the tag `word list` and the list's sentence. A list word the
   notebook or the day's list has, accents aside (`foldWord`: `résumé` is `resume`), is skipped; that skip is the only
   comparison that folds accents, so two notebook words that differ only in them stay two cards. A New word that
   is not in today's list is `Waiting`: not due, not in the review queue and not in `Due`. With no list file for today
   nothing waits, so a missing file never hides words; the list is not topped up during the day. The word lists are
   `pkg/study/decks/{office,academic,interview}.json`, embedded in wavesrv (`go:embed`, `decks.go`; `Config.Decks`
   replaces them in tests); no model is called to make a day's list.
8. **Use it in a sentence**: `StudyUseItCommand {word, sentence}` (`useit.go`) runs one headless haiku call (30 s cut)
   with `userSystem` at the person's level, whatever the switch. It answers `{verdict, better, good, fixes, used}`;
   `used` (a verdict other than `vi`, the word present, not inside a fix's wrong span) adds the tag `you wrote it` and
   does not move the review. Its fixes go to the mistake log and get their tip modes; no day counter moves, and only a
   `words` event goes out.
9. **English meanings, adding words and the backfill** (`define.go`, `wordadd.go`). `StudyWord` has `def` (a
   learner's-dictionary definition, 14 words at most) and `syn` (one close word) beside `vi`; `StudyDailyWord` has `def`.
   `syn` is its own field: `also` stays "Also heard", another use of the word. The `WORD` line of a paste or reply note
   is `word | definition | close word | Vietnamese | part of speech | IPA | sentence`. The 450 list words carry `def` and
   `syn` in `decks/*.json` (`TestDecksWellFormed` checks every word has both) and `daily.go` copies them when a list
   word enters the notebook. `StudyWordAddCommand {word, sentence, source}` takes the sources `hand` (the Words tab's
   box), `chat` (Chat's `w`) and `lookup` (Quick translate's Add to notebook); all three cockpit callers go through
   `addStudyWord` (`studyaddword.ts`), so every add shows the same toasts. `WordAdd` refuses more than `MaxAddWords` (6)
   words, and answers `{word, existed}`: a word the notebook already has is `existed` and nothing changes and no call is
   made. A new `hand` or `chat` word is saved at once, tagged `you added` (`TagYouAdded`), never Waiting (`waitFunc`)
   and due from the start of the next local day; a `lookup` word keeps its tag `looked up`, is due at once and keeps the
   Vietnamese Quick translate sent. The fill (`DefineWord`, one haiku call, using the sentence to pick the sense) runs in
   the background after the answer, saves `def`, `syn`, `vi`, `pos` and `ipa` and publishes `words` again, so the Words
   tab re-reads on `words`. **One path fills every missing definition:** a fill that fails leaves the word with no
   `def`, and `Words()` starts the backfill (`startBackfill`, state in `Service.words`) when none is running and some
   word has none, in batches of 20 (`DefineBatch`), one call at a time, in the background. A failed batch, or a word the
   model left out, makes the next start wait `backfillRetry` (10 minutes). Until a word is filled the views show its
   Vietnamese in the definition's place.
10. **The monthly test** (`monthtest.go`, Test tab). One file a month, `<vault>/study/tests/YYYY-MM.json`, holds a whole
    `wshrpc.StudyTest`: `{month, state, started, writingprompt, writing, reading, listening, result}`, `state` being
    `in-progress` or `done` (no file reads as none), each part `{text, questions}`, each multiple-choice question
    `{question, choices[4], answer, picked}`. `Test`, `TestStart`, `TestSave` and `TestSubmit` (`StudyTest*Command`)
    change a month's file only under `Service.testMu`. **Sonnet** runs through `Config.RunSonnet` (`RunHeadlessSonnet`:
    model `sonnet`, medium effort, a 3-minute cut, the same two slots as haiku): one call at Start writes the paper (a
    writing task of about 120 words, a reading text of about 300 words with 5 questions, a listening passage of about 120
    words with 3), and one at Submit grades the writing (a CEFR level, a line each on grammar, words and clarity, and two
    lines to work on). Reading and listening are scored in Go with no model, from the share right (0.9 or more is C1,
    0.65 B2, 0.4 B1, else A2); the overall level is the mean of the three, rounded down. `Result.Suggest` names a level
    (A2 Easy, B1 Medium, B2 Hard, C1 Native) only when the overall result is two or more steps from the person's level at
    submit, and the cockpit's Change level is the only thing that moves it: **the test never changes the level by
    itself**; the Monday rule stays the only rule that does. `cockpitTest` sends `answer` as -1 until the test is done.
    The listening text does go out, since the page hands it to Quick translate's Listen voice (`translatespeech.ts`, at
    most 2 plays), but it is drawn only once the test is done. `TestSave` publishes nothing (the page takes its answer
    as the test); `TestStart` and `TestSubmit` publish `test`, and `TestSubmit` also `state` and `overview`.
    `StudyState.testdue` is the Study rail's dot (`studyTabDot`): true from the first Monday-Friday day of the month
    until that month's test is done. A test left unfinished stays in its own month's file and is never shown, graded or
    drawn: that month counts as not taken, and the next month offers a fresh test. `StudyOverview.Tests` holds the done
    results, oldest first, and Overview draws them as a line per skill (`TestChart` in `studycharts.tsx`).
11. **The study agent** (`studyagent.ts`): a sonnet Claude agent in No folder (`EnsureNoFolderCommand`), labelled
    English tutor, launched by the Study header's New study agent button or the palette's `cmd:new-study-agent` with
    `ARC_STUDY_AGENT=1` in its block's `cmd:env` and a first message (`tutorPrompt`) that makes it the person's tutor.
    Its mark is read where "Who is eligible" is decided: see below.
12. **The first-time tour** (`studytour.ts`, `studytourview.tsx`, `studytourstore.ts`): nine steps in one text of plain
    English, using the Jarvis tour's box math (`jarvistour.ts`) and `targetRects` (`jarvistouractions.ts`). The four steps
    about the Agent surface (the toggle, a correction, a Say line, Today) show their card in the middle; the others light
    `[data-study-tab-btn=…]` or `[data-study-new-agent]`. It shows when the Study surface first mounts and
    `localStorage` `study.tour.offered` is unset, and marks the flag as it shows; Tips' Take the tour again starts it from
    step 1. Its keys are `buildStudyTourBindings`, gated on `studyTourAtom` (the step index), so the Jarvis tour's keys
    and its never act on each other. The CDP harness (`scripts/cdp/verify.mjs`) sets the flag so no other scenario sees it.
    The sixth step, Read slowly, lights the Read tab's button.
13. **The slow read** (`read.go`, Read tab) **and Listen** (frontend only). The slow read is one long reply of the person's
    own agents a day, read one part at a time, then a one- or two-sentence summary that haiku checks for the main idea.
    - **Where the text lives.** `captureRead` runs in `StudyHookBegin` for a reply that passed the study checks and keeps
      it as a candidate when its prose (the text minus fenced code blocks and Markdown table rows) has 150 words or more,
      in `<data dir>/study/reads/<YYYY-MM-DD>.json` beside the day's pick and result. The text is cut to 600 prose words at
      a block boundary (a first block longer than that, at a sentence end); a day keeps its first 20, the same text is not
      kept twice, and a file older than 14 days is deleted when a new one is written. **Reads are machine-only, never in
      the vault:** an agent's reply holds work text (code, paths, customer names) and the vault is pushed to a remote; only
      the day's `reads` counter (`Day.Reads`, `FieldReads`) goes there. A kept candidate publishes `read` and `state`, so
      the Today card and the Study tab's dot show it at once; a reply that is not kept publishes nothing.
    - **The pick and the blocks.** The first `StudyRead` of a day picks the candidate whose prose is nearest 350 words (the
      newer on a tie) from the newest earlier day of the last 7 that has one, else from the day's own candidates so far,
      never a text that was an earlier day's pick. The pick is stored and does not change that day; a day with no
      candidate answers `{date}` with no blocks and writes nothing, and picks once one exists. The blocks are the text
      split at blank lines, a fenced code block one block whatever it holds, a text block under 6 words (a heading) joined
      to the next, and a text block over 120 words cut after the first sentence that brings a part to 100 words (a
      remainder under 30 words joins the part before).
    - **The RPCs.** `StudyRead` answers the day's `StudyRead` (`date`, `from`, `project`, `words`, `blocks`, and once
      checked `answer`, `got`, `main`, `missed`, `fixes`, `done`). `StudyReadCheck {date, answer}` makes one haiku call on
      the headless path (the text clipped head and tail, as a reply's call is) and reads `GOT: yes|partly|no`, `MAIN`
      (25 words at most), `MISSED` (for partly and no) and up to 3 `FIX` lines; an answer with no usable `GOT` is a failed
      call that stores and counts nothing. `date` is today or yesterday: a read finished after midnight is checked, stored
      and counted in its own day. The first check of a read counts 1 in its day's `reads`; a second check replaces the
      result and counts nothing. The server does not enforce the 3 to 60 words; the Read tab does.
    - **Events and state.** The `read` part of `study:changed` goes out when a candidate is kept (with `state`), when the
      first `StudyRead` of a day picks, and after a check (with `state` and `overview`). `StudyState.readdue` is true while
      the day has a text (picked, or a candidate it would pick) and no check: it lights the Study tab's dot
      (`studyTabDot`) for a read alone. `StudyOverview.readdays` (days of this week with a checked read) is the Overview's
      Slow reads tile. Both are optional on the TS side and read with `=== true` and `?? 0`. The Today card does not read
      `readdue`: `readCard` (`studytoday.ts`) draws none, ready or done from the day's `StudyRead` itself.
    - **The cockpit** (`frontend/app/view/study/`): `studyread.ts` is the pure logic (the header line and minutes, the
      stage the tab shows, the 3 to 60 words a summary needs), `studyreadstore.ts` holds the day's read, the place in it by
      date, the summary draft and the check in atoms (the Study surface unmounts on a switch) and `startReadFeed` (reloads
      on `read` and `state`; the Today card and the Read tab both mount it), `studyreadview.tsx` is the Read tab
      (`study:read`; its keys are `buildStudyReadBindings`). A word picked in the text is added with the source `read`
      (`StudySource_Read`, tagged `you added`, never Waiting).
    - **Listen** makes no model call, no network and holds nothing while silent. `studylisten.ts` is pure: a reply's blocks
      become speech parts (text blocks only; a URL is read as "link", a path as its last segment; a part is 220 characters
      at most, split at sentence ends) at rate 0.9. `studylistenstore.ts` is the player: one reading at a time in the whole
      app (`listeningAtom {owner, block}`; the owner is the button's key), speaking through `translatespeech.ts`. Every
      start and stop raises a generation, and the player keeps `speechEpoch()` from its own last `speak()`, so the
      `onend`/`onerror` of a cancelled utterance, or of speech another caller started (Quick translate, Today's Listen, the
      monthly test), never starts the next part. With no speech in the webview nothing starts and nothing throws. Under a
      study reply the button is in `chatstudyview.tsx` (`ListenButton`, in the reply's row of buttons), and the block
      being read wears `data-study-speaking`, which `tailwindsetup.css` tints; the Read tab's Listen uses the same player
      and attribute. When Chat draws the conversation over mid-reading, the elements found at the press are out of the
      page: the next part finds the reply again from this reading's button (`data-listen-owner`), and tints it only when
      its blocks read as they did at the press (`tintTarget` in `studylisten.ts`); the part read at the remount stays
      untinted. Leaving the surface does not stop a reading.

**Mistake kinds and tips.** A `kind` is one of eight fixed ids (`kinds.go`: `article`, `plural`, `third-s`, `tense`,
`literal`, `preposition`, `word-order`, `other`). `CategorizeKind` maps free text onto them by a keyword table, on write
and on read (`normKind`), so the old rows of the append-only, synced log group under the new kinds without being
rewritten. The tips' text, five sections and the mistakes table's sample rows live only in the frontend
(`frontend/app/view/study/studytips.ts`); the kind labels exist twice, in `kinds.go` and `studytips.ts`, each file
pointing at the other. A tip is opened through the one router (`openref.ts`): `openTarget(model, {kind: "study", tab: "tips",
tip})`, or the address `study:tips#<tip id>`; the Tips view takes the request from `studyTipFocusAtom`, clears it at once,
scrolls to the tip and rings it.

**Who is eligible** (context line, notes, counts): a Claude agent in an arcterm block (`WAVETERM_BLOCKID` set), not
nested, not a run's agent (`ARC_RUN_AGENT`; `isEngineTree` in the mod). Council seats, Jarvis jobs and the Background lane
run outside a block and so are out. The composer's switch shows on every Claude agent's Chat but a run agent's
(`studyAppliesTo` in `studytoggle.ts`, the one cockpit-side rule).

**The study agent is always in English mode, by its mark.** It is launched with `ARC_STUDY_AGENT=1` in its block's meta
`cmd:env` (`study.StudyAgentEnv` in Go, `STUDY_AGENT_ENV` in `studytoggle.ts`; no new meta key, so no `task generate`).
`Config.StudyAgent(blockId)` (`isStudyAgent` in `wshserver_study.go`) reads that map, and the Service asks it only when
the toggle is off, where `StudyPrompt`, `StudyHookBegin` and `StudyNoteAsk` then treat the block as on; a missing block or
a read error counts as not a study agent and is logged with `[study]` on each ask. Every other agent still follows the
switch. On the cockpit side `studyAppliesTo`'s facts carry `study` (read from the block's `cmd:env` by `isStudyAgentEnv`),
and the composer shows a fixed pill, `English · tutor`, with no click, in place of the toggle. The hook and the mod are
unchanged. Its messages count toward the Monday rule like any agent's.

**Switch off** costs nothing: the hook adds nothing, `StudyHookBegin` answers an empty key fast, and Chat draws nothing.

**Where files live:**

- **Vault** (`<vault>/study/`, syncs between machines): `state.json` (the switch, and `offUntil`, the day before which the
  schedule does not turn it on), `words.json` (the notebook), `mistakes/YYYY-MM.jsonl`, `days/YYYY-MM-DD.json` (the day's
  counters), `recaps/YYYY-Www.json`, `today/YYYY-MM-DD.json` (the day's three questions and answers), `tips.json` (how
  often each kind's tip was shown, `{"shown": {"<kind>": n}}`), `daily/YYYY-MM-DD.json` (the day's words, `{"date",
  "words"}`) and `tests/YYYY-MM.json` (the month's test: its paper, the person's answers and, once done, the result).
  Whole-file writes, temp then rename. A word in `words.json` may carry `def` and `syn` (the English meaning and a
  close word), which an older file lacks until the backfill fills them; there is no migration.
- **This machine** (`<wave data dir>/study/`, never the vault): `notes/<session>.json` (each message's correction and each
  reply's summary), `interview-index.json`, `counted.json` (the counts already made), `schedule.json` (the newest
  start or end of the hours this machine applied) and `reads/<YYYY-MM-DD>.json` (the day's slow-read candidates, its pick
  and the result of its check; kept 14 days, and never in the vault since it holds an agent's reply). The notes folder and the hours are the per-machine settings
  `study:notesdir` and `study:hours`, in `machineLocalKeys` (`pkg/wconfig/vaultlayer.go`).
- **`pkg/study`**: `service.go` (the Service), `hooks.go`, `headless.go`, `prompts.go` and `parse.go` (the calls),
  `notes.go`, `state.go`, `words.go` and `srs.go` (notebook and spaced review), `days.go`, `mistakes.go`, `weekly.go`,
  `levels.go`, `todaystore.go`, `practice.go` and `interview.go`; and the tips spec's `kinds.go`, `tipcount.go`,
  `schedule.go`, `daily.go`, `useit.go` and `decks.go` (with `decks/*.json`); and the five-features spec's `define.go`
  and `wordadd.go` (the English meaning, adding a word and the backfill) and `monthtest.go` (the monthly test); and the
  Listen and slow read spec's `read.go` (the day's text, its pick, its parts and its check).
- **`frontend/app/view/study/`**: `studystore.ts` (the ref-counted state feed, `startStudyFeed()`), `studytoggle.ts` and
  `studytogglechip.tsx` (the composer switch), `chatstudy*` (Chat), `studyrail*`, `studytoday*` and `studynotebookview.tsx`
  (the rail's Study tab, in `view/agents/agentrailtabs.ts`), and the Study surface's Overview, Words and Tips views
  (`studytips.ts` is the tips catalogue, `studytipsview.tsx` the Tips tab, `studyuseit.ts` the use-it step of a Words
  review card). Quick translate (`view/agents/translatestore.ts`) counts English lookups and adds words to the notebook.
  The five-features spec adds `studyaddword.ts` (`addStudyWord`, the one add every caller uses; Chat's `w` is
  `view/agents/chatquotemenu.tsx` with `chatwordadd.ts`), `studytest*.ts(x)` (the Test tab and its store), `studyagent.ts`
  and `studytour*.ts(x)`. The Listen and slow read spec adds `studylisten.ts` and `studylistenstore.ts` (Listen),
  `studyread.ts`, `studyreadstore.ts` and `studyreadview.tsx` (the Read tab) and the Slow read card in `studytodayview.tsx`.
- **The mod and the skill:** `claude/arc-mod/hooks/study-core.ts`, `skills/study/SKILL.md` (`/study`, listed as `arc:study`
  in Claude).
- **Scenarios** (`scripts/cdp/`): `study-toggle`, `study-chat`, `study-rail` and `study-surface-*`, and the five-features
  spec's `study-words-add`, `study-chat-add`, `study-test`, `study-agent` and `study-tour`, and the Listen and slow read
  spec's `study-read` (and a Listen step in `study-chat`), with the study RPCs stubbed in the page and `speechSynthesis`
  faked where a step reads aloud; no real agent runs, no model is called and nothing speaks.
