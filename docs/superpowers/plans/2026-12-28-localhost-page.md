# A localhost page beside Chat

**Spec:** `docs/superpowers/specs/2026-12-28-localhost-panel-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs localhost-page services-rail`
**Prototype:** .superpowers\design\localhost-panel\project\PageTab.dc.html

Work simply: KISS, YAGNI, DRY, one source of truth. Handle errors at boundaries, never swallow one. Commits carry no
`Co-Authored-By` or other attribution line. An agent of this run drives no CDP: Final is the only live pass.

**Decisions beyond the spec** (where they differ from it, these win; Task 4 corrects the spec's text)

1. **A clicked outside link is caught by a fixed host script in the page, not by cancelling the frame's navigation.**
   WebKit checks the CSP before it asks the navigation delegate (`PolicyChecker::checkNavigationPolicy`), so on a Mac the
   host never hears a link `frame-src` blocks. The script runs in every frame at document start, acts only in one named
   `arc-page-…`, cancels the click and calls `window.open(href)`, which `on_new_window` already sends to the browser. A
   throwaway wry 0.55.1 program on Windows showed it work in the sandboxed frame, the page staying where it was; a link
   the page itself handled, a redirect and a script's own navigation were left alone.
2. **Reload never runs `location.reload()` on a blocked page:** the same program showed that it asks for the outside
   address again. `location.href` reads `chrome-error://chromewebdata/` there, so an address that may not show means
   "load the kept address".
3. **A tracked address never touches the iframe.** The frame loads the kept address when it mounts, and again each time a
   navigation counter is bumped (a typed address, Reload's fallback, the server answering again), by setting `src` on the
   element. That kept Back working after a typed address in the program. A new host or port mounts a new frame.
4. **The port check is a TCP connect by the host** every 2 s while the tab is on screen, so it writes no request into the
   dev server's log. The address is read at each load and every second while on screen (a `pushState` fires no load).
5. **The dev server sends the CSP's `frame-src`,** or Final could not show a blocked redirect: Tauri applies its CSP only
   to a built app.
6. **An off-screen verify run opens no browser:** the host logs the address instead, which the scenario reads.
7. **`rail-servers` is not in Final:** it stops at its step 0 on `main` (`docs/open-issues.md`), so its later steps have not
   run for weeks and could fail for reasons of their own. `localhost-page` covers the port clicks, with an arrange that does
   not share that fault (Task 3). `services-rail` is in Final, since the pinned apps' frames share the code this changes.

**Contract between the tasks**

- The page frame's `name` is `arc-page-<agentId>` (an app's stays `arc-app-<tabId>`); its key in the slot, seen and loading
  state, and its `data-app-frame`, is `page:<agentId>`.
- `invoke("app_frame_address", { name })` gives `string | null`: the frame's `location.href`; null with no such live frame
  and off Windows; an error for a name with neither prefix. `app_frame_action` keeps its signature and actions.
- `invoke("port_answers", { host, port })` gives `boolean`; an error for a host other than `localhost` or `127.0.0.1`.
- `openPage(model, agentId, url)` in `frontend/app/view/agents/pagestore.ts` opens an agent's page.
- In an off-screen verify run `open_external` writes `[open-external] not opened (off-screen run): <url>` to the app's log.

### Task 1: The host: read a page's address, check a port, send a clicked outside link to the browser
**Depends on:** none
**Model:** sonnet
**Files:** `src-tauri/src/pagekeys.rs`, `src-tauri/src/portcheck.rs`, `src-tauri/src/pagelinks.js`, `src-tauri/src/main.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/offscreen.rs`, `src-tauri/src/framestorage.rs`, `src-tauri/tauri.conf.json`, `frontend/tauri/vite.config.ts`, `scripts/pagelinks.test.mjs`, `scripts/verify.mjs`

Goal: the two commands of the contract, the click script, and which pages may show.

- `app_frame_address` runs one fixed script (`location.href`) and returns its result; a failed script is an error to the
  caller, not a log line. The caller gives only a name, never a script.
- `port_answers` tries every address the host resolves to, at most 500 ms each, off the main thread: a server on `[::1]`
  alone answers for `localhost` and not for `127.0.0.1`.
- `pagelinks.js` is added to the main window only, with `initialization_script_for_all_frames`. It acts on a trusted plain
  left click (no Ctrl, Shift, Alt or Meta) that the page has not cancelled, on a link whose address is http or https and
  not http on `localhost` or `127.0.0.1`. It acts only in a frame whose name starts with `arc-page-`: never in the
  cockpit's own page, a pinned app's frame, or a frame nested in a page or an app, whatever its name.
- `frame-src` is `http://127.0.0.1:* http://localhost:*` and nothing else in the CSP changes. `vite.config.ts` sends that
  one directive, read out of `tauri.conf.json`, as the dev server's `Content-Security-Policy` header.
- The off-screen log line comes after the existing refusal of an address, and only when `offscreen::wanted` holds.
- `framestorage.rs`'s header says what the webview frames now.

Acceptance:
- `cargo test --manifest-path src-tauri/Cargo.toml pagekeys`: the address script is the fixed one, an unknown action is
  refused, a name with neither prefix is refused, and a script result decodes to the address.
- `cargo test --manifest-path src-tauri/Cargo.toml portcheck`: a listener on `[::1]` alone, one on `127.0.0.1`, a closed
  port, and a host that is refused.
- `npx vitest run scripts/pagelinks.test.mjs scripts/verify.test.mjs`: the script, run against a stand-in window, opens and
  cancels a clicked outside link (https, another host, `https://localhost`), and leaves alone an inside link, a modified
  click, an untrusted click, one the page cancelled, `mailto:`, an app's frame, a frame with another name (`preview`) and
  the cockpit's own page (no name). The test reads a source file, so it is on `SOURCE_SCANS`.
- `localhost-page` steps `outside-link`, `address` and `redirect` (Task 3) show it live.

### Task 2: The Page tab, and the port and Chat link clicks that open it
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/pagemodel.ts`, `frontend/app/view/agents/pagemodel.test.ts`, `frontend/app/view/agents/pagestore.ts`, `frontend/app/view/agents/pagestore.test.ts`, `frontend/app/view/agents/pagepane.tsx`, `frontend/app/view/agents/pagelinkcontext.ts`, `frontend/app/view/agents/appmodel.ts`, `frontend/app/view/agents/appmodel.test.ts`, `frontend/app/view/agents/appstore.ts`, `frontend/app/view/agents/apppane.tsx`, `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/agentrailstore.ts`, `frontend/app/view/agents/agentrailpanel.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/cockpitshell.tsx`, `frontend/app/view/agents/railservers.tsx`, `frontend/app/view/agents/markdownmessage.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/tauri/browsershim/core.ts`, `frontend/tauri/browsershim/browsershim.test.ts`

Goal: everything the spec says under The tab, What opens it, The header, When the server stops and How long a page stays
loaded, drawn as board PageTab.dc.html with `@theme` tokens (read `DESIGN.md` first).

- `RailTab`, `RailHas` and `ResizableTab` gain `"page"`: last in the strip, after App; a width of its own
  (`agent.rail.pageWidth`, App's default and minimum); a fall back to Overview when the page is gone; an icon on the
  folded panel too.
- `AppFrames` draws the pinned apps' frames and then the pages', with the same slot, one-minute limit and loading line. No
  frame already loaded moves in the DOM. Only a page's frame has `sandbox`: `allow-scripts allow-same-origin allow-forms
  allow-popups allow-modals allow-downloads`. A pinned app's frame and header behave as before.
- One pure rule says which address may show (http, `localhost` or `127.0.0.1`, any port, no user or password), used by the
  typed address, the tracked address and the Chat link. A typed `localhost:4321/x` is not a URL with the scheme
  `localhost:`.
- `openPage` shows the agent and its panel on the Page tab, as `openFileInPanel` does. The same host and port keeps the
  frame and goes to the address; another one starts afresh.
- A tracked address never overwrites one being typed. Escape in the box does not reach the cockpit's keys. Ctrl+R in a page
  reloads that page.
- The dot, its tip and the card come from the port's answers alone: not asked yet, never answered since it opened (card,
  no frame), answering, stopped answering (page stays, grey), answering again (loads again). Try again asks at once.
- A page goes when its tab closes or its agent leaves a loaded roster, with its seen, loading and rect entries.
- Only `ChatPane` provides the context `MdLink` reads: with none, a link opens the browser as today. Ctrl+click, Cmd on a
  Mac, opens the browser, from a port and from a link; both tips name both ways.
- The browser stand-in answers `app_frame_address` with null and `port_answers` with a `no-cors` fetch.
- For the scenario: `[data-rail-tab="page"]`, `[data-rail-page-close]`, `[data-page-pane="<agentId>"]`,
  `[data-page-address]`, `[data-page-dot="checking|up|down"]`, `[data-page-back]`, `[data-page-forward]`,
  `[data-page-reload]`, `[data-page-browser]`, `[data-page-card]`, `[data-page-retry]`.

Acceptance:
- `npx vitest run frontend/app/view/agents/pagemodel.test.ts frontend/app/view/agents/pagestore.test.ts
  frontend/app/view/agents/appmodel.test.ts frontend/app/view/agents/agentrailtabs.test.ts
  frontend/tauri/browsershim/browsershim.test.ts`: which address may show; how a typed address is read (`/docs`,
  `localhost:4321/docs`, https, another host, nonsense); which click goes where on Windows and on a Mac; the tab's place,
  width and fall back; the address loaded after a drop and after a blocked one; Reload on a page and on a blocked one, and
  where the host cannot; the dot and card for each run of answers; one page per agent, and pages dropped with their agent.
- `localhost-page` (Task 3) shows each view and interaction: `port-click`, `PageTab`, `folded` (the folded panel's Page
  icon), `browser-click` (Ctrl+click, and the header's Open in browser), `address` (typing, Escape, Back, Forward),
  `inside`, `reload-key` (Ctrl+R in the page, and the header's Reload), `loading` (the loading line), `other-agent`,
  `server-stops`, `card`, `outside-typed`, `outside-link`, `redirect`, `kept`, `close`. `services-rail` shows the
  pinned apps unchanged.

### Task 3: The `localhost-page` scenario
**Depends on:** Task 1 (the off-screen log line, the dev server's CSP and the two commands its steps rely on), Task 2 (the data attributes and texts its steps read)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-localhost-page.mjs`, `scripts/cdp/scenarios.mjs`

Goal: a `host: true` scenario over the real app, with two fixture agents that have a transcript and a project folder, and
servers of its own: one listening on `localhost` (`::1`) only, in the first agent's folder so Servers lists it, one for the
second agent, and an outside one on `127.0.0.2`. The servers count their requests, so "not loaded again" is a count. Build
it from `scenarios-pptx-view.mjs` (its roster, viewport and `railVisibleAtom`), taking only the server processes from
`rail-servers`. Every step cleans up what it stubs, and
teardown ends the servers and puts back the roster and the panel's keys. Pictures go to `cdp-shots/localhost-page-<step>.png`.

The arrange must not rest on what stops `rail-servers` at its step 0. Two faults show in the code: it stores only
`agent.rail.visible`, while a Final's 1440 px window at the page's 1.1 zoom is about 1309 CSS px, under `railNarrow`'s 1358,
so the panel reads `agent.rail.narrowVisible` (off); and it takes `railStat("servers")` for "the panel is up", which
`planRailStats` draws only once a server is listed. Read both paths (`railstore.ts`, `railnarrow.ts`, `agentrailsections.ts`,
`useDevServers`) before writing. So: a 1600 px wide viewport, the panel opened through `railVisibleAtom` after the reveal,
"up" read from the panel's tab strip, then a wait of up to 30 s for the port's row. A row that never comes fails with the
folder the panel read and what `listdevservers` answers for it. The same two faults are put right in `rail-servers`.

Acceptance, a step by each name, each failing when its behaviour is missing:
- `port-click`: a click on the port in Servers opens the Page tab with the page over its slot.
- `PageTab` (the board): with the panel hidden, a click on a Chat link opens the panel on the page at the link's path; the
  tab, Back, Forward, Reload, the address with a green dot and Open in browser are there, with Chat beside it. It also
  calls `h.whatsnewShot("localhost-page", …)`.
- `folded`: with a page open and the panel folded, the folded panel shows the Page icon, and a click on it opens the panel
  on the page.
- `browser-click`: Ctrl+click on the port and on the link each reach `openExternal` once, and no tab opens. With a page
  open and moved to another path, `[data-page-browser]` gives `openExternal` that path's address.
- `address`: a typed path and Enter go there; Escape puts the real address back; Back returns, and Forward goes there again.
- `inside`: a clicked link in the page, and a `pushState`, move the address.
- `reload-key`: with the page's frame holding the focus after a click in it, the host's `page-reload-key` event (emitted by
  the scenario, since CDP keys may not reach the host's accelerator) makes one more request for the page it is on, and the
  cockpit is not reloaded; `[data-page-reload]` makes one more.
- `loading`: a page the server answers slowly shows `[data-app-loading]` along its top until it has loaded.
- `other-agent`: the second agent has no Page tab, then its own page; going back shows the first page, not loaded again.
- `server-stops`: the dot turns grey with its tip and the page stays; started again, it loads by itself at that address.
- `card`: a port nothing answers on shows the card with both buttons; Try again keeps it; the server starting opens the page.
- `outside-typed`: a typed outside address reaches `openExternal`, and the page and address stay.
- `outside-link`: a clicked outside link writes the off-screen log line, and the page stays. With no
  `ARC_DEV_DATA_DIR` it is a skipped step, since the click would open the person's browser.
- `redirect`: after a link that redirects outside, the address keeps the last localhost one, and Reload brings the page back.
- `kept`: on another surface for a few seconds the page is not loaded again; after a little over a minute its frame is gone,
  and coming back loads the address it was on.
- `close`: the x, and a middle click, take the tab and its frame away at once.
- `memory`: reports, and never fails on size, the private working set of the app's renderers with no page, one page, two
  agents' pages and after a minute out of sight. Its pages use `127.0.0.1`, which has a renderer of its own in the dev app
  as `localhost` has in a built one. It shares `kept`'s minute rather than waiting another.
- In `rail-servers`, step 4 presses Ctrl for the browser.
- `node --check scripts/cdp/scenarios-localhost-page.mjs` passes and
  `npx vitest run scripts/cdp/final-verify.test.mjs scripts/cdp/verify-ui.test.mjs` passes.

### Task 4: The docs
**Depends on:** none
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/guide/agent.md`, `docs/guide/cockpit.md`, `docs/deferred.md`, `docs/open-issues.md`, `docs/hand-checks.md`, `docs/reference/architecture.md`, `docs/superpowers/specs/2026-12-28-localhost-panel-design.md`

Goal: the docs the spec's Checks name, true for what this plan builds.

Acceptance:
- `CHANGELOG.md`: one line under Unreleased → Added, for the user, ending `<!-- big --> <!-- shot: none -->` (the lead puts
  the Final's picture in). `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes.
- `agent.md` (Vietnamese): the Page tab in the panel's list of tabs, what a port click and a Chat link do in Servers and
  Chat, Ctrl+click (Cmd on a Mac), the address box, the dot, and the one-minute limit. `cockpit.md`: the footer's Servers
  popover still opens the browser, unlike the agent's own Servers.
- `deferred.md`: the "Preview pane: localhost dev servers and HTML files" entry is gone.
- `open-issues.md` RAM watch: a row for the page frames, saying the reading comes from `localhost-page`'s `memory` step.
- `hand-checks.md`, today's section: the spec's Mac line, and one for an installed Windows build (a `localhost` page shows
  under the release CSP and keeps its storage).
- `architecture.md`: the Page tab beside `AppFrames`, and the two new commands in the host's list with its count right.
- The spec says what decisions 1 and 4 above do: how a clicked outside link is caught and why, with its test in vitest
  rather than Rust, and how the port is checked.
