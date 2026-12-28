# A localhost page beside Chat: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-28-localhost-panel-design.md`

The Final passed `services-rail` and 5 of `localhost-page`'s 17 steps. This fixes the 12 that failed and the end review's three
findings. The plan this fixes is `docs/superpowers/plans/2026-12-28-localhost-page.md`; its decisions and its contract stand.
The dag keeps its Verify, Check and Final.

| What failed | Cause |
|---|---|
| `folded` | **The scenario.** The panel slides for 0.36 s as it folds (`collapsiblerail.tsx`, `MOTION.durMacro`), and its folded icons are centred in it, so they travel about 330 px. The step measures the Page icon in the middle of the slide and presses where it was. |
| `browser-click` to `redirect` (11 steps) | **The same miss.** The panel stayed folded, and each step starts from what the one before it left. A click on something that is not there gives `false`, which most callers drop. |
| Review 1, Escape in the address box | **The app.** The key dispatcher listens on `window` in the capture phase, before the box's own handler, and `subagent:back` stands down only for a region marked `data-owns-keys`. |
| Review 2, a clicked outside link is missed | **The app.** A click the page stops with `stopPropagation` never reaches the script's listener on `window`. |
| Review 3, "what is typed stays while typing" | **The scenario.** It passes even when a tracked address overwrites the draft, as the address does not move while the draft is there. |

Checked in a throwaway WebView2 program, so do not work around them: `Page.getFrameTree` lists the page's frame by its name, an
isolated world in it can run `history.replaceState`, a press on a blank place in it gives the frame the focus, and the script
change below opens a stopped link in the browser with the page staying where it is.

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; run no CDP and no app
(the Final is the live pass); no attribution trailer in the commit message.

### Task 1: Escape stays in the address box, a stopped link still opens the browser, and a scenario that waits for the panel
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/pagepane.tsx`, `src-tauri/src/pagelinks.js`, `scripts/pagelinks.test.mjs`, `scripts/cdp/scenarios-localhost-page.mjs`, `scripts/cdp/scenarios.mjs`

**A. The address box owns its keys.** `data-owns-keys` on the `<label>` around the address input in `pagepane.tsx`, with a short
comment, as `filetab.tsx` does. Nothing else about the box changes.

**B. A stopped click** (`src-tauri/src/pagelinks.js`). Test first, in `scripts/pagelinks.test.mjs`.

- In the capture listener, give this event its own `stopPropagation` and `stopImmediatePropagation`: each calls the original,
  then `queueMicrotask(() => open(event))`. The microtask runs right after the page's handler returns, while the click is still
  being dispatched, so the link can still be read and the click still cancelled. `open` already leaves a cancelled click alone,
  which also keeps a link from opening twice. Say why in the comment.
- The test's stand-in click gets both methods, and a `queueMicrotask` in its window. Its `click` lets the microtasks run after
  the page's handler, and skips the bubble listeners when the click was stopped. New cases: stopped with either method opens
  once and cancels the click; stopped and cancelled is left alone; a stopped click on a `localhost` link is left alone. The
  cases already there stay as they are but for awaiting the click.

**C. Clicks that wait** (`scripts/cdp/scenarios-localhost-page.mjs`).

- `click` and `clickInFrame` press only once their target has the same place in two looks in a row (`until` polls every 200 ms)
  and `document.elementFromPoint` there gives the target or something inside it. For `clickInFrame` the target is the iframe
  element, and the point is the one inside it. Both share one helper.
- A target that never gets there within `WAIT_MS` throws, and the message says which: not there, still moving, or covered, with
  the start of the covering element's HTML. No click fails silently any more. `click` still gives `true`, so its checks stand.

**D. Each step starts by itself**, so one failure no longer takes the rest with it.

- One helper, `onPage(path)`: agent A in focus, its page opened at `path` on the port of `current` through `openPage` (which also
  opens the panel), and the state once `up` holds with that address in the box. Its throw names the state it last saw.
- These steps begin with it, each on a path of its own: `folded`, `address` (`/moved`), `inside`, `reload-key`, `loading`,
  `other-agent`, `server-stops`, `card`, `outside-typed`, `outside-link`, `redirect`. `browser-click` begins with the pages
  closed and the panel shown (`setRail(h, true)`), then Overview.
- `at` and `url` take `current.port` by default, and every request count is read after `onPage` and compared with that reading,
  never with a fixed number. What each step asserts stays as it is but for the paths.

**E. The `address` step proves the draft and Escape.** After the typed address has loaded:

1. Open a subagent's interior on agent A: set `focusSubagentAtom` (`subagentsstore.ts`) to a child whose transcript `seed` wrote,
   as `scenarios-chat-council.mjs` does near its line 1196, and wait for `[data-subagent-header]`.
2. Type `half typed` with no Enter, then `history.replaceState(null, "", "/tracked")` inside the frame through `inFrame`.
   `replaceState`, not `pushState`, so Back still goes to `/moved`.
3. Wait until agent A's address in `pagesAtom` is the `/tracked` one, so the page's address has really moved. The box must still
   hold `half typed`.
4. Press Escape: the box shows `/tracked`, and `[data-subagent-header]` is still there.
5. Close the interior, then the Back and Forward checks as they are, Forward now landing on `/tracked`. Teardown closes the
   interior too.

**F. A stopped link on screen.** The served page gets a third outside link, id `card`, at top 320 px, path `/card`, inside a `div`
whose `onclick` is `event.stopPropagation()`. `outside-link` clicks `#out` and then `#card`, and checks for each that the host
logged its address, that the page and its address stayed, and that the outside server got no request.

**G. The What's new picture.** The one this Final took holds a toast and the fixture's `failed to start`.

- `PageTab` asks `whatsnewShot` for the area from the Chat's top left corner to the panel's right edge, half as high as it is
  wide: `selector` the Chat's, `pad: 0`, `size` from the two boxes on screen. That keeps the Page tab, its header and the page,
  and leaves out the app bar, the agent tree and the toast.
- The served page gets a heading and two short paragraphs to the right of its links (left 260 px, above 400 px), so the picture
  reads as a page. The links stay where they are.

**H. `rail-servers`' teardown** (`scripts/cdp/scenarios.mjs`) clears the viewport its arrange now sets
(`Emulation.clearDeviceMetricsOverride`), as a step of its own beside the others. Without it the size stays on for every scenario
after it.

**Acceptance**

- `npx vitest run scripts/pagelinks.test.mjs`, the new cases seen failing before the change.
- `node --check` on both scenario files, `npx eslint` on the five paths, and the plan's Check.
- Final's `localhost-page` shows each change: `address` (Escape in the box with the interior open, the draft kept while the
  address moves), `outside-link` (the stopped link), and `folded` and the eleven steps after it.
