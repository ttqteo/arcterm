# Menu bar and tray popover

arcterm gets an icon in the macOS menu bar and the Windows tray. Clicking it opens a small popover with the
machine's state: memory, CPU and disk, what arcterm holds of each, the heavy-job queue, what waits on you, and
Claude's 5-hour window. Its two subpages free memory and disk for real: they stop a command or clean what arcterm
left behind. You can see why the Mac is slow, and act on it, without bringing the cockpit forward. The person asked
for it after looking at CleanMyMac's menu: "the compact part of the machine, with this."

**Redrawn 2027-01-01** (prototype `.superpowers/design/menu-bar-popover/project/`, gitignored, which replaces
`tray-popover`). The sections below describe the redrawn page. Every board is a state the built popover reaches:

- `Main`: macOS, memory pressure high, nothing urgent, no job. `CanWait`: the same with things that can wait.
- `Busy`: pressure critical, two questions and a gate, one job running and one queued.
- `Paused`: the queue paused with no job, Claude's 5h at 91%.
- `Offline`: wavesrv not answering.
- `Windows`: two drives, the popover above the taskbar.
- `Icon`: what stands beside the menu bar glyph in each state.

Free up, Clean up, the loading page and the Windows tray icon kept their first design (`tray-popover`'s `A-FreeUp`,
`A-Storage`).

## Decisions

### The icon

- **One icon on both platforms**, built with Tauri's tray API (the `tray-icon` feature of the `tauri` crate, built
  in `.setup` from a new `src-tauri/src/tray.rs`).
  - A left click opens or closes the popover.
  - On Windows a right click opens a native menu: **Open arcterm** and **Quit arcterm**.
  - On macOS a right click opens the popover too, and there is no menu (2026-10-16). macOS 27 opens a status item's
    attached menu itself on a left click and never passes the click to the app, so with the menu attached the
    popover never opened; the popover's footer has **Open arcterm**, and ⌘Q quits.
  - Linux has no packaging here and gets no tray.
- **The glyph is the "t>" mark**, drawn pixel-exact at runtime from its 12×9 grid by `src-tauri/src/trayicon.rs`
  (cells mirrored from `scripts/gen-app-icon.mjs`), so the badge, the dot and the dimming compose onto it without a
  PNG per state. Never downscale `public/logos/arcterm.png`.
  - macOS: a template image 18 pt high (a 36 px square, the mark 3 px per cell across its middle, so 13.5 pt tall
    like the icons beside it), so the system tints it for light and dark menu bars. 4 px per cell filled all 18 pt
    and stood out (2026-10-16).
  - Windows: a white glyph on transparent, square at the tray's size for the monitor's scale (16, 20, 24 or 32 px).
- **The count is the urgent things that wait on you on this machine** (2027-01-01): `waitsHere(attentionAtom).urgent`
  (`view/jarvis/waitsmodel.ts`), the number Sprout wears (`useWaitingCount`, `view/jarvis/petview.tsx`). Urgent is
  Sidecar's rule (`isUrgentKind`): an agent or a run is stopped until you act.
  - Before, it was every row of the queue, and the vault carries initiatives between machines: a Mac counted the PC's
    finished report and its due chunk. An item read off an initiative another machine's conductor runs has
    `AttentionItem.elsewhere` ("Windows", "Other machine"; `pkg/jarvis/attentionmachine.go`), and the icon, the popover
    and Sprout leave it out. The Brief lists it with that label.
  - The machine is recorded when the conductor's tab opens (`EffortConductor.machine`, `machineid.Self`). An older
    record is guessed from its worktree's path and from whether its project is registered here.
  - On macOS it is the status item's title beside the glyph (`set_title`).
  - Windows has no tray title, so the count is drawn into the icon as the needs-you badge: an amber circle with
    `on-warning` text, holding 1–9 or 9+, drawn by `trayicon.rs` like the glyph.
  - At 0 the title is empty and the icon has no badge.
- **Memory pressure critical turns the memory figure red** beside the icon (2027-01-01, board `Icon`), so the icon alone
  tells you the machine is about to stall. High colours nothing, and the rest stays in the menu bar's own colour: a
  template icon among the system's.
  - Before, a red `●` led the title. Beside a count it read as "something new", and the figure it was about stood plain.
  - With no figure to colour (`app:traymemory` off, or no reading) the dot still leads.
  - The host colours that part of the status item's attributed title through AppKit (`trayicon.rs` `mac_alert_span`,
    `macwindow.rs` `tint_tray_alert`). On Windows the dot is drawn into the icon, as before.
- **Offline dims the glyph** to 45% and drops the count (board `Offline`). The host sets this itself when wavesrv's
  stderr closes (`[tauri] wavesrv stderr closed`), since no frontend can then tell it.
- **A setting turns it off:** `app:tray`, default on, shown in Settings → General as "Show arcterm in the menu bar"
  ("in the tray" on Windows). The popover's gear opens Settings → General, where that row sits.

### The popover window

- **A second webview window, label `tray`**, created when the popover opens and destroyed when it closes.
  - It costs nothing while closed. A WKWebView or WebView2 process is 50–100 MB, and on an 8 GB Mac keeping one alive
    for an occasional glance is the wrong trade.
  - The cost is a cold open of about 0.3–0.5 s. If it measures past 0.5 s on the Mac, keep the window hidden after
    its first open instead; that is the one fallback.
  - **Taken 2026-10-17:** on the 8 GB Mac the cold open measured 0.5–1.8 s (most near 0.65 s; 0.15–0.25 s only
    within ~3 s of a close). The window is now built on the pointer's first hover over the icon (or the click) and
    kept hidden between opens; a kept panel fades in natively, the page's reveal plays on its first show only. It is
    dropped at critical memory pressure and with the icon off (`trayicon::keeps_popover`). `tray.rs` logs each open
    as `popover shown N ms after the click (cold | still loading | warmed | kept)`.
- **It closes** on a click outside it (blur), Esc on the main page, a second click on the icon, and any action that
  opens the cockpit. Esc on a subpage goes back to the main page.
- **Size and place:**
  - 360 px wide. Its height follows its content and is reported by the page (`tray_popover_size`), capped at the
    monitor's work area minus 16 px, with the content scrolling past that.
  - It sits under the icon on macOS and above it on Windows, aligned to the icon's rect from the click event, kept
    on screen, and flipped when the taskbar is at the top or a side.
  - Borderless and transparent. The page draws its own 12 px radius and `edge-strong` border. The shadow is the
    window's native one, since a CSS shadow would be clipped at the edge of a window sized to the page.
  - Always on top, never in the taskbar or Mission Control, and shown on every Space and over full-screen apps.
- **It must not raise the main window.** On macOS, showing a normal window activates the app, which brings the
  cockpit forward too. The popover shows in a non-activating panel through AppKit: `macwindow.rs` moves its
  webview out of Tauri's window, which stays hidden, into an `ArcTrayPanel` made from scratch (`show_in_panel`), and
  back before the destroy (`close_panel`, also at exit). The panel losing the key is the blur. The popover is only
  worth having if the cockpit stays where it was.
  - Swapping the window's own class for the panel class instead (the first build) aborted the app at every close
    (2026-10-16): the swap drops the `NSKVONotifying_` class KVO gives a window it observes (AppKit's
    `_windowLayerContext` at creation, WebKit's `contentLayoutRect` once the webview is in), so removing those
    observers threw `NSRangeException`. Swapping it back cannot help once anything observes the panel class too.
- **Its own Vite entry:** `frontend/tauri/tray.html` + `tray.tsx`. It is a small React page with the same
  `tailwindsetup.css` and theme: the theme preset sits in the shared `localStorage`, and `themestore.ts` applies it
  the same way. It does not boot the cockpit, the wsh client or WOS.

### Data flows through the main window

The main webview already holds everything the popover shows: the attention queue, the agents, the job queue, the
usage meters, the storage report and the consumers poll. It runs as long as arcterm runs, folded into Sprout or not.
So it is the popover's only source:

- **The snapshot.** A pure `cockpit/traysnapshot.ts` (`traySnapshot(...)` with a test beside it) turns those atoms
  into one plain `TraySnapshot`. A `TrayBridge` component in the always-mounted cockpit shell sends it to the `tray`
  window as the `tray:snapshot` event whenever it changes while the popover is open. The popover keeps no state of
  its own beyond which page shows.
- **Actions** go back as `tray:act` events (`{ kind, id, ... }`). `TrayBridge` runs each with the code that already
  does it:
  - `JobQueueRunNowCommand`, `JobQueueSkipCommand`, `pacePatch`, `pausePatch`;
  - `CleanStorageCommand` with the category's confirm copy;
  - the stop command below;
  - opening the cockpit at an item: the router (`openref.ts`) after showing and focusing the main window.
- **The badge.** `TrayBridge` calls `set_tray_status { count, alert, visible }` whenever the count, the pressure
  level or `app:tray` changes, whether or not the popover is open.
- **Why not let the popover connect to wavesrv itself?** It would need copies of the attention queue, the agents
  roster and the usage meters, which are joined in the frontend from several stores. Sprout and the tray must never
  disagree about what waits on you.

### What is new in Go

- **`GetMachineStatsCommand`** (`pkg/machinestats`, new) returns the machine's figures:
  - memory total and available (gopsutil `mem.VirtualMemory`);
  - the memory pressure level (`jobqueue.ReadPressure`: Activity Monitor's on macOS, the commit charge on Windows;
    unknown elsewhere);
  - the CPU's load over the last second, none before wavesrv's first reading;
  - swap total and used (gopsutil `mem.SwapMemory`: `vm.swapusage` on macOS, the paging file on Windows), never
    counted in the memory total;
  - the system volume's total and free bytes, and its name. The name is read once: the root volume's name on macOS
    (Macintosh HD unless renamed), `Local Disk (C:)` or the drive's label on Windows.
  - CPU is read once a second from wavesrv's start (`machinestats.RunCPU`). **Changed 2026-10-17:** it was sampled
    only while calls kept coming, so each open began with no sample (a 0 %), then the previous open's figure, and
    a line of a few seconds stretched across the card. A reading costs ~6.5 µs of CPU (0.0006 % of a core once a
    second) and the last one is all that is kept. `TrayBridge` polls once a second while the popover is open, and
    reads once before feeding a reopened one.
- **A `memorypressure` event** published when the level changes. A watcher in wavesrv reads the level every 10 s,
  which on macOS is one `sysctl`. It feeds the icon's red dot while the popover is shut.
- **The heaviest command per agent, on every OS.** `GetConsumersCommand`'s rows gain the agent's heaviest descendant
  process: pid, a shortened command line and its footprint, from `pkg/memusage`'s process table.
  - Today that comes from the Resource Manager, whose sampler is Windows-only (`resmon/sample_other.go` returns
    nothing). On the Mac, Free up would otherwise have nothing to stop.
  - The agent's own process and arcterm's processes (wavesrv, the host, the webview) are never offered.
- **`StopProcessCommand { pid, blockid }`** ends that process's subtree:
  - Unix: SIGTERM, then SIGKILL after 3 s for whatever is left. Windows: resmon's existing tree kill.
  - It first re-checks that the pid is still a descendant of that agent's process, and refuses anything else.
  - The agent is not told separately; it sees its command end.
- Run `task generate` after the new wshrpc types and the `app:tray` key.

### What is new in the Tauri host

- **`tray.rs`** builds the icon and the right-click menu, opens and places the popover window, closes it on blur,
  and restarts the app for **Restart arcterm** (`AppHandle::restart`).
- **New commands:**
  - `set_tray_status { count, alert, visible }`, from the main window (`visible` is `app:tray`);
  - `tray_popover_size { height }`, from the popover.

  Add both to `docs/reference/architecture.md`'s command list ("eleven Tauri commands" becomes thirteen).
- **A capability for the `tray` window** (`src-tauri/capabilities/tray.json`): event emit and listen, and the
  popover's size command, nothing else. Opening the cockpit or a URL goes through `tray:act` to the main window.
- **Offline:** when wavesrv's stderr closes, the host sets the dimmed icon itself. If the popover is open or opens
  later, it shows the offline page.
  - Its actions: **Restart arcterm**; **Show log**, which opens `waveapp.log` with the OS's handler; and **Quit**.
  - It also shows when the cockpit last heard from wavesrv (not the last snapshot's arrival: the cockpit keeps
    sending snapshots after wavesrv has gone).

### The popover's content

Copy and order follow the boards. The rules behind them:

- **Four tiles lead**, two by two: Memory, Storage, CPU, Claude 5h. It is a menu bar app about the machine, so the
  machine comes before the work. With no Claude plan reading the last one is left out and CPU takes the row.
- **Memory tile:** "1.3 GB free of 8 GB", a bar of arcterm (`accent`) and the other apps (`ink-faint`), then Pressure
  (Normal, High or Critical with its dot and colour), arcterm and Swap. **Free up** opens the subpage.
  - arcterm's share is what it holds in RAM (`inrambytes`), as in the Consumers panel. A footprint also counts what a Mac
    swapped out, and under pressure would pass the bar.
  - The bar is a `GetConsumersCommand` poll, every 5 s while the main page or Free up shows, none while the popover is
    shut. Measured 2027-01-01 on the 8 GB Mac with 10 agents: 24 ms of wavesrv's CPU a read, 0.5% of a core.
  - Swap has its own line: on a full Mac it, not the free figure, is what makes everything slow.
- **Storage tile:** free and total of the one drive with its bar and name, or a line and a bar for each of several
  ("C: 335 of 511 GB free"); arcterm's share, what can be cleaned, and **Clean up**.
  - arcterm's share is the storage report's total plus `storebytes`. What can be cleaned is the sum of `cleanablebytes`
    over the categories the popover cleans in place (Run worktrees, Old Claude sessions, and Logs, cache and trash).
  - The report is the last scan (`GetStorageCommand`); with none, "Not scanned yet". The popover never starts a scan.
- **CPU tile:** the last second's load, whole-machine, and its bar.
- **Claude 5h tile:** the percent coloured by `usageLevel`, the bar with the elapsed tick, what is left of the window and
  the week's percent.
- **Waiting on you**, drawn only while something urgent waits on this machine (the icon's count):
  - A row is its title (two lines at most) over its kind, whose it is and how long it has waited. A click on it opens it
    in the cockpit.
  - **A question one key can answer is answered here:** its options are buttons numbered 1-9, and a bare digit picks one.
    One question is open at a time, the first; another opens by its **Answer**. More than two options stack.
  - Any other row has its own button (Approve, Retry, Acknowledge, Land again, Start now, Review). One that opens
    something or asks first raises the main window (`trayactmodel.ts` `needsWindow`).
  - An answered row reads "Sent: …" until its agent has taken it, then fades out. No other question opens by itself
    meanwhile, and an act carries the time its wait began, so a second press never answers the next question. A press
    that did not go through says why on the row.
  - Past five rows, "N more". What is not urgent is one line with its kinds, "2 can wait  rule, council", alone when
    nothing is urgent. Both open the Brief.
- **Heavy jobs**, drawn only while a job runs or waits, or the queue is paused:
  - A row: running or its place in the queue, the command (a click opens its agent or run), its peak RAM and its time; then
    whose it is, why it waits, **Run now** and **Skip** (no Skip on the engine's own jobs).
  - One menu holds the pace (Auto, 1-4, Off) and the pause (1h, 4h). While paused a row reads "Paused, 52m left: every job
    starts at once" with **Resume**, and the menu has no pause.
  - With nothing queued the pace is in Settings → Runs, and the pause in the Jobs popover (command palette).
- **Footer:** **Open arcterm** with the agents at work ("● 3 working", which was a card of its own in the first draft),
  and the gear.
- **Free up subpage:**
  - The summary: free of total, and the split bar arcterm against other apps.
  - Each agent by footprint, heaviest first, with ↗.
  - Under each agent, its heaviest command and that command's size, with **Stop** in `error`. Stop asks no confirm
    (the agent carries on); its tooltip says so.
  - arcterm's own row, with no action.
  - "Other apps hold N GB" with **Open Activity Monitor** (Task Manager on Windows).
  - The figures come from `GetConsumersCommand`, polled while the subpage shows.
- **Clean up subpage:**
  - Settings → Storage's categories, with its copy (`storagemodel.ts` `CARD_COPY`).
  - Run worktrees, Old Claude sessions, and Logs, cache and trash clean in place. A first click turns the button
    into a confirm naming the action and its size ("Clean all 4.1 GB?"); a second click cleans, the way Settings →
    Storage's card cleans that category.
  - Build output and Design canvases have only ↗, to Settings → Storage and the Canvas gallery, where they are
    cleaned one by one.
  - The store shows, never cleaned.
- **Keyboard:** the popover takes focus when it opens. Tab walks the controls, Enter acts, and Esc goes back or
  closes. It adds no global shortcut.
- **Motion:** the shared popover reveal (`PopoverReveal`'s tokens), a bar's slide to its new width and an answered row's
  fade, 140 ms each; reduced motion respected. A card comes and goes at once, since the native window's height follows it.

### Out of scope

Temperatures (macOS needs private SMC access), network, battery, the trash, a Linux tray, a global shortcut to open
the popover, and purging memory (it only drops file cache, which fills again).

## Verification

- **Unit tests:** `traysnapshot.test.ts` covers the snapshot: the count rule, the five-row cap with "N more", the
  pressure caption per level, the storage sums, and the usage chip's level. `trayformat.test.ts` covers the page's
  sizes, words and captions, and `trayactmodel.test.ts` what each `tray:act` does.
- **Go tests:** `pkg/machinestats` (sampler start/stop, the ring), the pressure watcher's publish-on-change, the
  heaviest-descendant pick, and `StopProcessCommand`'s descendant check, which refuses the agent itself, wavesrv
  and a pid outside the tree.
- **CDP scenarios** (`scripts/cdp/scenarios.mjs`):
  - `tray.html` loads in headless Chrome with a fixture snapshot (`?fixture=<name>`), one scenario per board:
    `tray-main`, `tray-canwait`, `tray-busy`, `tray-paused`, `tray-offline`, `tray-windows`, and `tray-freeup`,
    `tray-storage`, `tray-sent`, `tray-quiet` for the states with no board; `tray-settings-row` finds the toggle in
    Settings → General.
  - A `tray-actions` scenario clicks Run now, Skip, an answer, Approve, Stop and a clean-confirm, answers a question by
    its digit, and asserts the `tray:act` events sent.
  - These run on the Mac's `task dev:browser` path; none needs the Tauri host.
- **Hand checks on the Mac** (`host: true` territory). The Final judges only the popover's page: the icon and the
  window's behaviour belong to the Tauri host, which the Mac's headless-Chrome Final does not run, so these stay hand
  checks and the run reports them unverified. Their logic is unit-tested in Rust.
  - the template icon on a light and a dark menu bar;
  - the icon's states: the count, none at 0, the red memory figure, the dimmed glyph (board `Icon`);
  - the popover under the icon on a full-screen Space;
  - the cockpit staying put when the popover opens;
  - the cold open's time, which `tray.rs` logs to `waveapp.log`, against the 0.5 s line;
  - closing on a click outside, and on a second click on the icon;
  - Free up's Stop on a real `sleep 600` under an agent;
  - the offline page after killing wavesrv by its PID;
  - Restart arcterm;
  - Settings → General's toggle hiding the icon.
- **Windows:** the code builds for it, and the scenarios cover its page (`Win-Main` differs only in labels and
  position). The tray icon, its badge and the popover above the taskbar go unverified: there is no Windows machine
  now. Say so in the final report.

## Changelog

`Added`: "arcterm in the menu bar (the tray on Windows): see memory, CPU and disk, free them up, run or skip a queued
job, and open what waits on you, without bringing the window forward." with `<!-- big -->`.
