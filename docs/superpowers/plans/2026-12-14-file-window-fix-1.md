# Open a file in its own window: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-14-file-window-design.md` (read its last section, "Decisions made at planning")
**Verify:** `node scripts/verify.mjs`
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs file-window md-comments md-outline-rail doc-find agent-rail-file-link agent-rail-tabs chat-diagram code-pins`

Final round 1 failed 23 of 81 steps. Its shots and per-step detail are in
`%LOCALAPPDATA%/dev.arc.app/data/final-shots/2f2f5d1e-011b-4b9a-aa23-e4548c90937b/1/shots.json`, its
app log is `dev-app.log` in the same folder. The lead read every failing step's detail against the code; each task
below is one cause, with the steps it must turn to passing. Every task is independent (no two touch the same file).
A run's agent runs no CDP: Final is the live pass, so each task checks what it can without one (unit tests, a stub
pass, reading the DOM the code renders) and says what it could not.

Lint and format only the paths you touched (`npx eslint <paths>`, `npx prettier --check <paths>`; never prettier on
`scripts/*.mjs`).

### Task 1: The file-window scenario reads the heading, the minimized page and the RAM as the app has them
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-file-window.mjs`

Three defects in the scenario itself, not in the page:

- **The guide's heading.** `hasHeading` (and so `GUIDE_DRAWN`) looks for an `h1`. `element/markdown.tsx` draws a
  Markdown heading as a `div.heading.is-N` through its `Heading` component (the same selector
  `OUTLINE_SELECTOR.markdown` in `docoutlineview.tsx` uses), so `GUIDE_DRAWN` is never true. The window does draw
  "File window guide" (shot `file-window-opens.png`). Every step that waits on `GUIDE_DRAWN` or goes through
  `toGuide`, `visit` or `backToGuide` failed for this alone: "opens", "preview" (`heading:false`), "link" (`back`,
  `back2`), "media", "committed", "diff refused", "same", "refresh" (`restored`), "missing" (`readAgain`), "binary"
  (`opened:false`) and the fresh window of "minimize" (`drawn`). Match the heading as Markdown draws it.
- **Minimize.** `attachWindow` turns on `Emulation.setFocusEmulationEnabled` for each window, and Chromium keeps a
  page with emulated focus visible, so `document.hidden` never turns true however the window is minimized. The
  minimize did happen: `waveapp.log` has `[tauri] file-window-1 page hidden (window minimized or hidden)` at
  19:01:25.866 and the close's `going away` 3.2 s later. In the "minimize" step, turn focus emulation off on that
  window's session before pressing `[data-file-window-min]` (the step closes that window right after, so nothing
  restores it), then wait for `document.hidden` as now.
- **RAM (the lead's call; the spec's decision 3 is amended to it by Task 5).** The person's spec says "one window
  over 100 MB is flagged there [the RAM watch row] to drop or cap": a flag for the person, not a bound the build
  must meet. Round 1 read 149.2 MB working set for the File tab's window on `notes.ts`'s Diff, a dev build
  (unbundled modules, React's development build), which overstates a release window; this project's 100 MB budget
  rows (Sidecar's) read private working set on a release build. So the "ram" step reports, and fails only when it
  cannot measure: it passes when `file_window_pids` answers at least one pid, the OS reads every pid with a size
  above 0, and Monaco never loaded in that window. Its detail carries, per pid and in total, the working set (as
  now) and on Windows the private working set too (`Win32_PerfFormattedData_PerfProc_Process`, `WorkingSetPrivate`,
  by `IDProcess`; on macOS `ps` gives rss only, so private is null), `limitMB: 100`, and `over: true|false` for the
  working set against it. Rename the step to say that: the window's renderer memory is read and reported, a reading
  over 100 MB flagged in its detail.

Acceptance:
- `node -e "import('./scripts/cdp/scenarios.mjs').then((m) => { if (!m.SCENARIOS.some((s) => s.name === 'file-window')) process.exit(1) })"`
  exits 0, and a stub pass of your own (outside the repo, as the scenario's first author did) runs every step with
  the new heading match, the focus emulation call and the RAM detail.
- The private working set read is tried on this machine against a live pid (your own `node` process) and parses to
  a number of bytes.
- In Final: `file-window` steps "opens", "preview", "link", "media", "committed", "diff refused", "same",
  "refresh", "missing", "binary", "minimize" and "ram" pass, and no step that passed in round 1 fails.

### Task 2: The file window's page reads the same jotai store its pieces write
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/tauri/filewindow.tsx`

The cockpit renders under `<Provider store={globalStore}>` (`frontend/app/cockpit/cockpit-root.tsx:80`); the file
window's page renders `FileWindowApp` with no Provider. Its hooks (`useAtomValue`) then read jotai's default store,
while the shared pieces write `globalStore`: `useMenuButton` (`frontend/app/element/usemenubutton.ts`) sets
`contextMenuAtom` with `globalStore.set`, and `ContextMenuHost` reads it from the default store, so the header's `⋯`
menu never opens. That failed "wrap" (the Wrap row never clicked, `data-wrap` stayed "on") and "top"
(`clicked:null`). Render the window's tree under the same Provider and store the cockpit uses, so every hook in the
window and every store it imports agree.

Acceptance:
- `npx vitest run frontend/tauri/filewindowimports.test.ts` passes (the import guard: nothing forbidden is pulled
  in).
- `task check:ts` passes.
- In Final: `file-window` steps "wrap" and "top" pass, and no step that passed in round 1 fails.

### Task 3: The Outline rail lights the last heading at the document's end, and its first heading goes to the top
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/docoutline.ts`, `frontend/app/view/agents/docoutline.test.ts`, `frontend/app/view/agents/docoutlineview.tsx`

`md-outline-rail` steps 2, 3 and 4 fail on a rule that predates this run (MdDoc's frame and scroller are unchanged by
the run's refactor; the rail's code is untouched). `activeItem` (`docoutline.ts:34`) lights the last heading whose top
is within `READ_MARGIN` (24 px) of the scroll top. In md-comments' `guide.md` the last heading, Notes, has one
paragraph under it, so scrolled to the end it sits near the bottom of the view and can never reach the top: Guide
stays lit at the end (steps 2 and 3, shot `md-outline-rail-open.png`). And picking Guide scrolls to Guide's top less
`SCROLL_MARGIN`, which is 78 px down because the frontmatter card sits above it (step 4 wants under 40).

The lead's call, the behaviour those steps name: when the scroller is at its end, the last heading is the one lit;
picking the first heading of the outline scrolls the document to its top (0), so whatever is above it (a
frontmatter card) shows. Keep the rule in the pure module with its tests; the view passes whether the scroller is at
its end. The rule is shared with Code's Markdown and LaTeX previews and the review dialog's Outline button, which
get the same behaviour.

Acceptance:
- `npx vitest run frontend/app/view/agents/docoutline.test.ts` passes, with cases for: the last item at the end
  whatever the tops; the existing rule when not at the end (every case that passes now still passes unchanged); the
  first item's jump going to 0 and another item's jump unchanged.
- `task check:ts` passes.
- In Final: `md-outline-rail` steps 1 to 4 pass, and `md-comments` and `doc-find` still pass.

### Task 4: agent-rail-tabs expects the Study tab and the Study surface the base now has
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

`agent-rail-tabs` fails on the base, not on this run's work. Since `42321bb39` (2026-12-09, "the rail's Study tab")
every Claude agent's strip has a Study tab, labelled "Study English" (`hasStudyTab`, `visibleTabs` in
`frontend/app/view/agents/agentrailtabs.ts`: after Summary, before the file tab), and the nav has a Study surface
between Usage and Library (`frontend/app/view/agents/surfaceorder.ts`). The scenario was not updated:
- `railTabLabels` reads every `[role="tab"]` in the panel, so in step 5 the Study panel's own tabs read as `null`.
  Read only the strip's tabs (`[role="tablist"][aria-label="Agent panel"]`).
- Steps 1, 2, 5 and 7: the expected tab lists gain "Study English" in its place. Step 5's walk with → now passes
  Study between Transcript and File; keep what it asserts (→ moves through every tab without leaving the agent, and
  Esc in the File tab goes back to the tab → came from) on the real order.
- Step 4b: six labels with Study. Its counts no longer fit beside six tabs at 300 px and sit on a row of their own
  under the tabs, which is the designed layout (`agentrailpanel.tsx` around line 592, CollapsibleRail's `tabsWrap`,
  `data-rail-counts-wrapped="true"`), but `overlaps` compares left/right edges only, so the wrapped counts read as an
  overlap. Count an overlap only between children on the same row; keep "no tab cut, nothing scrolled out".
- Step 10: the nav's label list gains "Study" after Usage, and the step's name says Library comes after Study.
Change no step's intent and no product code.

Acceptance:
- `node -e "import('./scripts/cdp/scenarios.mjs')"` exits 0.
- In Final: `agent-rail-tabs` passes every step, and `agent-rail-file-link`, `md-comments`, `md-outline-rail`,
  `doc-find`, `chat-diagram` and `code-pins` (the same file holds them) pass.

### Task 5: The spec and the RAM watch row say what was decided and measured
**Depends on:** none
**Model:** sonnet
**Files:** `docs/superpowers/specs/2026-12-14-file-window-design.md`, `docs/open-issues.md`

- Decision 3: RAM is read and reported by the scenario's "ram" step (working set, and on Windows private working
  set, per renderer and in total), and a reading over 100 MB is flagged in the step's detail and in the RAM watch
  row, the person's call to drop or cap, as the spec's "Measure the RAM of one file window" line says; the step
  fails only when it cannot measure or Monaco loaded. Say why: a dev build's working set overstates a release
  window, and this project's 100 MB budget rows read private working set on a release build.
- Decision 17 is wrong: an untracked empty file in a repo reaches "No change since the last commit" (base "" reads
  missing as "", equal to the working copy, no commit found); the scenario's "same" step covers it with `empty.txt`.
  Rewrite it to say that.
- The "Diff in the window" paragraph near the top says any other tracked file diffs against HEAD; decision 11 makes
  Code's open carry the branch base when Code's Diff is against it. Make the paragraph agree with decision 11.
- `docs/open-issues.md`, the RAM watch row "(arcterm) One file window": replace "**Not measured yet.**" with round
  1's reading: 149.2 MB working set, one renderer, the dev app, the File tab's window on `notes.ts`'s Diff, Monaco not
  loaded; over the spec's 100 MB flag, so a candidate to drop or cap, the person's call. Name what is still to read:
  a release build's private working set, as the Sidecar rows have, and the window after a diagram's Expand (the
  viewer's chunk pulls in the cockpit's modules, see the row's notes or add one). Update the row's state column to
  match. Keep the table's format.

Acceptance:
- The four edits are in, each where named, and nothing else in either file changes.
- The edits keep each file's own wrapping (120 columns); prettier is not run over files HEAD does not keep clean.
