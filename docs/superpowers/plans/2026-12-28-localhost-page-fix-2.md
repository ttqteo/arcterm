# A localhost page beside Chat: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-28-localhost-panel-design.md`

Every step of the Final's round 2 passed (17 of `localhost-page`, 14 of `services-rail`). This fixes what the final verifier and
the end review found by reading. The plan this fixes is `docs/superpowers/plans/2026-12-28-localhost-page.md`; its decisions and
its contract stand. The dag keeps its Verify, Check and Final. **This is the last fix round, so read each part against the code
before changing it.**

| Finding | Cause |
|---|---|
| A link to another local port loads that page twice, and Back is lost | `AppFrames` keys a page's frame by `pageHost(page.url)`, and `page.url` is also the tracked address. The link moves the frame, the address is tracked, the key changes, and React mounts a new iframe. |
| `localhost:4321/login?next=http://localhost:4321/home` and `example.com/share?u=https://a.b/c` do nothing when typed | `readTypedAddress` takes `://` anywhere in the text for a scheme. |
| A page opens browser tabs with no click | WebView2 blocks no popup by itself, and `on_new_window` cannot tell who asked. |
| No test covers a read of the address that a newer navigation overtook | `trackPageAddress`'s guard is untested. |

Checked in a throwaway WebView2 program, with nothing clicked: today a page's `window.open` at load and from a timer, and its own
click on a `target="_blank"` link in the page, each reach the host. With part C's guard none of the three does, not even when
the click before it was made in the page just left. `window.open` in a click's handler and 0.7 s after it, a script's click on such a
link inside a click, a clicked outside link, and `window.open(url, "_self")` with no click all still work. A frame that follows a
link to another local port keeps its history, so Back works once the frame is kept. A link never put in the page, a form a script
sends and a frame inside the page still open a tab: the spec now says so, and that is the accepted limit, not work for this round.

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; run no CDP and no app
(the Final is the live pass); no attribution trailer in the commit message.

### Task 1: The page keeps its frame across local ports, a typed address with a URL in it is read, and no tab opens without a click
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/pagemodel.ts`, `frontend/app/view/agents/pagemodel.test.ts`, `frontend/app/view/agents/pagestore.test.ts`, `frontend/app/view/agents/apppane.tsx`, `src-tauri/src/pagelinks.js`, `scripts/pagelinks.test.mjs`, `scripts/cdp/scenarios-localhost-page.mjs`, `docs/reference/architecture.md`, `docs/hand-checks.md`, `docs/open-issues.md`

For A to D write the test first and see it fail.

**A. The frame follows our own navigation, never the tracked address.**

- `Page` gets `frame: number`, "bumped for each page that starts afresh, which is another iframe". Only `openedPages`' fresh branch
  (another host or port than the page is on) sets it: one more than the page there had, 0 for an agent's first.
- `AppFrames` keys `PageFrame` by `${pageFrameKey(id)}:${page.frame}`, and the comment beside it says why it is not the host.
- Everything else that reads the address stays: the port check, the dot, the tip and the frame's title follow the host the page is
  on.
- `pagemodel.test.ts`: another host or port gives a new `frame`, the same one keeps it. `pagestore.test.ts`: a tracked address on
  another port changes `url` and leaves `nav` and `frame`.

**B. A scheme counts only at the start.** `readTypedAddress` takes a text for one with a scheme only when it starts with it
(`/^[a-z][a-z0-9+.-]*:\/\//i`). `pagemodel.test.ts` gets both addresses of the table: the first goes to the page, the second to
the browser as `http://example.com/share?u=https://a.b/c`. The cases already there hold.

**C. No tab without a click** (`src-tauri/src/pagelinks.js`), after the check of the frame's name.

- Keep the page's original `window.open`. The replacement calls it, with the arguments it was given, when the page is within reach of
  a click or key (`navigator.userActivation?.isActive !== false`, so a WebKit too old to say, before macOS 13.3, stays as it is), or
  when its second argument is `_self`, `_parent` or `_top` in any case, which opens no new window. Else it returns `null`, as a
  browser's popup blocker does.
- The script's own opening of a clicked outside link uses the original, so a page that already used up its click cannot stop it.
- In the capture listener, an untrusted click with no activation on a link whose `target` is `_blank` is cancelled. The page's own
  handlers still run. Share the one line that finds the link.
- The header comment says what the script does now, in a sentence.
- `scripts/pagelinks.test.mjs`: the stand-in window gets `navigator.userActivation`, active unless a case says otherwise, and a link
  can have a `target`. Cases: with no activation `window.open` gives `null` and opens nothing; with it, it opens; `_self` passes
  through without it; with no `userActivation` at all it opens; an untrusted click on a `_blank` link is cancelled without
  activation and left alone with it; a clicked outside link opens even when activation is gone; in a frame of another name
  `window.open` is the original.

**D. An overtaken read** (`pagestore.test.ts`): start `trackPageAddress`, submit another path before the host's answer comes, then
let the old address come: the typed one is kept. Check that the case fails with the `page.nav !== before.nav` part of the guard
taken out, and put it back.

**E. The scenario** (`scripts/cdp/scenarios-localhost-page.mjs`).

- `inside`, first thing after its `onPage`: through `inFrame`, point `#in` at agent B's server
  (`http://localhost:<ctx.b.port>/from-a`), and click it with the real mouse. The address box shows that address with a green dot. After
  1.5 s more, B's server has had exactly one request for `/from-a`. Back then shows `/inside` on A's server, in the box and in the
  frame. The rest of the step goes on from there.
- `outside-link`, first thing: the server answers `/popup` with its usual page and a script that, at load, calls `window.open` on
  `<outside>/at-load`, 200 ms later on `<outside>/timer`, and 400 ms after load clicks a `target="_blank"` link in the page to
  `<outside>/own-click`; and with a button, id `pop`, whose click calls `window.open` on `<outside>/in-click`. Open `/popup`, wait 1.5 s: the
  host's log has a line for none of the three. Click `#pop`: it has the line for `/in-click`, so the check could have failed. The
  outside server still has no request. The rest of the step stays, with its own `onPage`.
- `memory`: the reading after a minute was taken 3 s after the frames went, with the page's renderer still there, so it does not say
  whether the memory comes back. Wait first, at most 20 s, until no more renderers are left than in `noPage`, and record the seconds it
  took, or that it did not happen. Give every reading `pagesMB` too: the private working set of the renderers that were not there in
  `noPage`, which tells the pages' own cost from the cockpit's growth. A failed read stays the `memory` step's error, never `kept`'s.

**F. The docs.**

- `architecture.md`, "The Page tab": the script also keeps the page from opening a window with no click or key in it.
- `hand-checks.md`, the line for a Mac: also open a page that calls `window.open` when it loads: no browser tab opens.
- `open-issues.md`: one row in the table of open items, in its form: the three ways left for a page to open a tab with no click (the
  spec's list), a gap, and that closing it on Windows takes the host's own `NewWindowRequested` handler with `IsUserInitiated` and the
  frame it came from, which wry does not pass on.
- Leave the RAM row and the CHANGELOG line alone: the lead fills both in from the Final.

**Acceptance**

- `npx vitest run frontend/app/view/agents/pagemodel.test.ts frontend/app/view/agents/pagestore.test.ts
  frontend/app/view/agents/appmodel.test.ts scripts/pagelinks.test.mjs`.
- `node --check scripts/cdp/scenarios-localhost-page.mjs`, `npx eslint` on the code paths, and the plan's Check.
- Final's `localhost-page` shows each change: `inside` (another local port, once, and Back), `outside-link` (no tab without a click, one
  with it), `address` (typed addresses still go where they went), `memory`.
