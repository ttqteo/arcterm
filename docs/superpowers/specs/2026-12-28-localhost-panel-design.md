# A localhost page beside Chat

Date: 2026-12-28. Status: design, from the brainstorm `.superpowers/brainstorm/localhost-panel/`. Mockup:
`.superpowers/design/localhost-panel/project/PageTab.dc.html`.

## Intent

See your page while the agent edits it. A running dev server's page opens in the agent's panel, beside its Chat, with one
click and no setup. This is the localhost half of the old `docs/deferred.md` entry "Preview pane: localhost dev servers
and HTML files", removed with this work; the HTML half was built before (`htmlframe.tsx`).

## What exists

- **The App tab** (`RailTab` `"app"`, `appsurface.tsx` `AppView`): a pinned app's page in an iframe beside Chat, since
  1.18.34. The app is a service from Setup → Tools with a folder and a command. `railAppAtom` holds one app for every
  agent's panel, and its header and cards are built on the service's state.
- **The frame** is drawn in the shell by `AppFrames` (`apppane.tsx`) over a slot the pane leaves, so it stays loaded when
  the surface or tab changes. `appStatesAtom`, `appSlotAtom`, `appSeenAtom` and `appFrameName` are keyed by the
  service's terminal tab id. A page out of sight is dropped after `APP_FRAME_IDLE_MS` (one minute).
- **The host** (`src-tauri/src/pagekeys.rs`): `app_frame_action` finds a frame by name and runs a fixed script in it
  (`reload`, `back`, `forward`, `open`) on Windows. It logs a failed script and drops its result. On a Mac it answers
  false. Ctrl+R and the cockpit's chords pressed inside a frame already reach the app.
- **Servers** (`railservers.tsx`, `pkg/devservers`): the agent's running servers with their ports. A click on a port calls
  `openExternal(serverUrl(port))`, and `serverUrl` is `http://localhost:<port>`.
- **Links in Chat** (`markdownmessage.tsx` `MdLink`) call `openLink`, which opens the browser. `MarkdownMessage` is also
  used outside Chat (councils, notes, plans, the palette).
- **The panel's state** (`PanelState`, `agentrailtabs.ts`) is kept per agent. `ResizableTab` gives a wide tab a width of
  its own.
- **CSP** (`src-tauri/tauri.conf.json`): `frame-src http://127.0.0.1:*`; `connect-src` already has `http://localhost:*`.

## Findings the design stands on

- Some dev servers answer on `localhost` only. On this PC, three Astro servers refuse `127.0.0.1`. So the frame must load
  the address as given, and not change `localhost` to `127.0.0.1`.
- With the agent tree open, the panel is at most 662 px wide in a 1440 px window and 1142 px in a 1920 px one.
- One pinned app's page costs about 45 MB, and each one more 10 to 17 MB (`docs/open-issues.md`, RAM watch).
- A page that sends `X-Frame-Options` or `frame-ancestors` refuses to be framed. Logins that use redirects or `SameSite`
  cookies may fail in a frame. Neither was tested here.

## Design

### The tab

- Each agent's panel has its own **Page** tab: a globe icon with an x, in the panel's row of tabs. It is there only while
  that agent has a page open. Switching agents switches the page.
- Each agent has one page. A click on another port or link replaces it.
- Opening a page opens the panel if it is closed and puts the Page tab in front.
- The tab keeps a width of its own, as the App tab does.
- It fades in as the App tab does, and closes at once with its x or a middle click.
- A restart of arcterm closes the pages.
- The App tab stays as it is. A pinned app and a page can both be open.

### What opens it

- A click on a port in the agent's **Servers**, or on a `http://localhost:<port>` or `http://127.0.0.1:<port>` link in
  the agent's **Chat**, opens that agent's Page tab at that address, path included.
- Ctrl+click (Cmd on a Mac) on either opens the browser.
- Everything else opens the browser as today: links in the terminal, ports in the footer's Servers, and links in a
  `MarkdownMessage` that is not an agent's Chat.
- The port's and the link's tip names both ways. (Agent's call.)

### The header

- An address you can edit. Type another path and press Enter to go there. Escape puts the real address back. (The second
  half: agent's call.)
- Beside it: Back, Forward, Reload and Open in browser, as in the App tab. Ctrl+R in the page reloads only the page.
- Back and Forward walk the pages the frame has on its own port. The browser shows a page no other port's entries, so when a
  link goes to another local port the tab keeps the address it left, and Back loads that page again in the same frame.
  Pages before it on that port are not reached. (Agent's call, after the run's last final.)
- A typed address without `http://` is read as one: `localhost:4321/docs`, and `/docs` keeps the port. (Agent's call.)
- A typed address that is not http on `localhost` or `127.0.0.1` opens in the browser, and the tab stays where it was.
- A link you click in the page that goes to another site opens in the browser, and the page stays where it was, on
  Windows and on a Mac. A fixed host script in the page does it (`pagelinks.js`, added to every frame at document start):
  in a frame named `arc-page-…` it cancels a trusted plain left click on such a link and calls `window.open`, which the
  host already sends to the browser. It cannot be done by cancelling the frame's navigation: WebKit checks the CSP before
  it asks the navigation delegate, so on a Mac the host never hears a link `frame-src` blocks. It covers only a click,
  and only Page frames: a pinned app's frame stays as it is. (The last part: agent's call.)
- A redirect or a script that goes outside by itself stays blocked.
- A script in the page opens a browser tab only within a few seconds of your click or key in it, as under a browser's
  popup blocker: with none, its `window.open`, and its own click on a `target="_blank"` link in the page, do nothing.
  This stops a page that opens a tab when it loads, again at each reload arcterm makes. It is no wall against a page that
  means to get past it: a link never put in the page, a form a script sends to a new tab, and a frame inside the page
  still open one. The pages are your own dev servers, and a tab in your browser is all they gain. (Agent's call.)
- The tab keeps the last localhost address the page was on. When the page tries to go outside and is blocked, the
  address box, Reload, and the load after a drop all use that address, so Reload is always the way back. (Agent's
  call, from the builder check.)
- On Windows the address follows the page as you click links in it. On a Mac it shows the last address you opened, and
  Reload loads that one.
- A dot before the address: green while the server answers, grey when it does not, with a tip in words.

### Which pages may show

- Only http pages on `localhost` or `127.0.0.1`, on any port. `frame-src` gets `http://localhost:*` beside
  `http://127.0.0.1:*`, and nothing else.
- The frame cannot navigate the cockpit's own window: it is sandboxed without `allow-top-navigation`, with scripts, its
  own origin, forms, popups, modals and downloads allowed. (Agent's call. Pinned apps' frames stay as they are.)
- The host reads a page's address only from a Page or App frame, by a fixed script, never one the page or the caller
  gives. (Agent's call.)

### When the server stops

- The host checks the port by a TCP connect every 2 s while the tab is on screen, so it writes no request into the dev
  server's log. The address is read at each load and every second while on screen.
- The page stays on screen. The dot turns grey, and its tip says "Nothing answers on localhost:4321".
- When the port answers again, the page loads again by itself at the same address.
- When you open a page and nothing answers, a card says so in place of the page, with **Try again** and **Open in
  browser**. The page opens by itself when the port answers.
- A page that refuses to be framed cannot be told apart from a blank one, so nothing is said about it; Open in browser is
  in the header. (Agent's call.)

### How long a page stays loaded

- A page out of sight stays loaded for one minute, as a pinned app's does, then it is dropped.
- When you come back it loads again: on Windows at the address it was on, on a Mac at the last address you opened.
- Closing the tab, or the agent, drops its page at once. (The agent part: agent's call.)

## Out of scope

Picking an element on the page to send to the agent, phone and tablet widths, an agent opening the page by itself, a full
browser for other sites, DevTools in the panel, and more than one page per agent.

## Checks

- Unit tests for the pure parts: which address may show, how a typed address is read, which links and clicks open the tab,
  the tab's place in the strip and what it falls back to, the address to load after a drop or a blocked address, and the dot and card from the
  port's answers.
- Rust tests: the new frame script is one of the fixed ones, an unknown action is refused, and the port check answers for
  `localhost` and `127.0.0.1` alone.
- A vitest test runs the click script against a stand-in window: which clicks are cancelled and sent to the browser
  (clicked and outside), and which are left alone.
- A CDP scenario (Windows, `host: true`) with a small server of its own on `localhost` only, and one step for the board
  `PageTab.dc.html`: a click on a port opens the tab with the page; a Chat link opens its path; Ctrl+click opens the
  browser and not the tab; a typed path goes there; a link inside the page moves the address; another agent shows its own
  page or no tab; the server stopped turns the dot grey and leaves the page; started again, the page loads by itself; a
  typed outside address and a clicked outside link each open the browser and leave the page; after a blocked redirect, Reload brings the page back.
- A line in `docs/hand-checks.md` for a Mac (WKWebView): a `localhost` page shows, Reload and coming back load the last
  address opened, a clicked outside link opens the browser and leaves the page, and the page keeps its storage after a restart (`framestorage.rs` was written for `127.0.0.1`).
- A RAM row in `docs/open-issues.md`: one page open, two agents' pages, and after one minute out of sight.
- `CHANGELOG.md`: one line, marked big, with its picture. The guides `docs/guide/agent.md` and `cockpit.md` say what a
  port click does now. The `docs/deferred.md` entry is removed.

## Left to the builder

File and component names; how `AppFrames` is keyed so that it draws both a pinned app and a running server; how the Chat
passes its agent to a link; and the exact words of the tips and the card.
