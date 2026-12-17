# Open a file in its own window

Brainstorm: `.superpowers/brainstorm/file-window/brainstorm.json` (2026-12-14). Follows the shared file header
(`frontend/app/view/code/fileheader.tsx`, commit `bc2174b03`).

## Intent

Read a file beside your work, on a second screen or over another app, as Claude's file pane does with **Open in new
window** and **Keep window on top**. The window is for reading: Preview, Source and Diff, refreshed when the file
changes. It is read-only; to edit, **Open in Code** goes back to the main window.

## Decisions

### Where you open it

**Open in new window** is a row in the `⋯` menu of the file header (`fileheader.tsx`), in Code's path bar
(`codepathbar.tsx`) and in the agent panel's File tab (`filetab.tsx`). It opens the file shown, at the same view
(Preview, Source or Diff) and line. A background task's Live log (`FileRef.live`) does not offer it.

### What the window shows

Each **Open in new window** opens a new window for that file, so several file windows can be open at once. Each window
shows one file; a link followed inside it stays in that window, with Back and Forward.

Diff in the window (Agent's call): a file opened from the File tab with a Files-changed base (`FileRef.diff`) keeps
that base, its range (`end`) included, as the File tab shows it (`filetabdiff.tsx`). A file opened from Code carries the
base Code's Diff is against when that is the branch base (its commit, decision 11), and HEAD when Code's Diff is
against HEAD or against disk (`codepathbar.tsx`). Any other tracked file, and a file reached by a link inside the
window, diffs against HEAD. A file outside git has no Diff. The window's query carries `rel`, `base`, `cwd` and `end`
when the opener had them.

### The window's top

A title bar of our own (decorations off, as Sidecar): the file name to drag by, a **Keep window on top** pin, then
minimize, maximize and close (on a Mac, the traffic lights, as `sidecar_builder` does). Under it, the same file header
as Code and the File tab: breadcrumb, Preview / Source / Diff icons, **Open in Code** (which brings the main window
forward on that file) and the `⋯` menu with the copy items, Wrap (for Source and Diff) and Back to the top.

### Keep on top

Each file window has its own pin. A new window opens where the last file window closed, at its size, and pinned if
that one was pinned. A second window open at the same time opens a little offset (24 px down and right), so it does not
hide the first.

### After arcterm restarts

File windows are not saved. They close when the main window closes or arcterm quits, as Sidecar does (`main.rs`: the
main window destroyed closes Sidecar), and a restart starts with none. Only the last place, size and pin are
remembered.

### How the window is built (the lightest way)

- A fourth Vite page, `frontend/tauri/filewindow.html` + `filewindow.tsx`, added to `vite.config.ts`'s inputs beside
  index, tray and sidecar.
- A Rust module (`src-tauri/src/filewindow.rs`) with a command that builds a `WebviewWindowBuilder` on that page,
  modeled on `sidecar_builder` / `open_window`: a unique label per window (`file-window-<n>`), the file and view in the
  page's query, `set_always_on_top` for the pin, and one remembered frame + pin record written when a file window
  closes. The main window destroyed closes every file window. Allow the new windows in `src-tauri/capabilities`.
- The page boots no cockpit. It gets the auth key from `get_init` (`init.rs`) and starts **only** the wsh RPC client
  (`initWshrpc` from `wshrpcutil`), with a route id of its own, not `bootWaveCore` (`boot-core.ts`), which loads the
  store, badges, agent subscriptions and WOS objects.
- **Monaco never loads in the window.** `filetab.tsx` and `filetabdiff.tsx` load it only through lazy imports, so a
  page that never renders them never pays for it:
  - Source: the file as highlighted text, line numbers, Wrap.
  - Diff: a plain list of added and removed lines against the base from `GitFileAtRefCommand`, as `filetabdiff.tsx`
    reads it.
  - Preview, slim (builder question 2): the shared Markdown renderer with the frontmatter card; links (file
    mentions included) open in the same window; task boxes show but do not tick (`toggleTaskInFile` writes the file,
    and the window is read-only); the File tab's outline rail (added 2026-12-17, on request) and a centred reading
    column; no Focus read, no comment tray, no quote. A slim core renderer is
    split out of `mddoc.tsx`, and the File tab keeps its full MdDoc on top of it.
  - PDF and images from `/wave/stream-file` (`pdfframe.tsx`, `imageframe.tsx`); HTML through
    `HtmlPreviewServeCommand` (`htmlframe.tsx`).
- Find: Ctrl+F opens one find bar over Preview, Source and Diff (builder question 1). Monaco's find is gone with
  Monaco, so the bar searches the plain Source text and the Diff lines too; `DocFindBar` (`docfindbar.tsx`) is cut
  loose from the agents view to serve all three.
- Reading reuses `readPanelFile` (`filetabload.ts`) and the File tab's change polling (size and modtime every 1.5 s, not
  while the window is hidden).
- The pieces the File tab and the window share are cut loose from `AgentsViewModel` so the page does not import the
  agents view.

## Left to the builder

- A file deleted or moved shows the File tab's missing state.
- Measure the RAM of one file window and log it under RAM watch in `docs/open-issues.md`. No cap on open windows in
  this build (Agent's call); one window over 100 MB is flagged there to drop or cap.
- `verify:ui` has no CDP into a second window today: a scenario checks the `⋯` row and the open command; the window
  itself gets a `- [ ]` line in `docs/hand-checks.md`.
- `CHANGELOG.md`: a `<!-- big -->` line under Added, with its shot.

## Context

- Sidecar (`src-tauri/src/sidecar.rs`, `frontend/tauri/sidecar.tsx`) is the only second window today. Its page boots
  no wsh client and gets data from the main window over Tauri events.
- `main.rs` builds the main window with `on_new_window` sending every `window.open` to the default browser.
- The judge weighed seven ways twice (answers 4 and 6). Dropped: a page bridged through the main window (dies on its
  reload), a plain HTML page (a second markdown renderer, Diff still needs RPC), `index.html` in a file-only mode (a
  full boot per window), a child window via `window.open` + portal, Rust reading files with a watcher, and handing the
  file to the OS app.

## Decisions made at planning (2026-12-14, autonomous run)

Made by the planning agent with nobody at the cockpit; each says why. Where one changes a line above, it says which.

1. **The Markdown renderer's static imports are cut at the diagram viewer.** Measured with a static import walk of
   what the window renders: `markdown.tsx` reached 1,209 modules, the whole cockpit included, through
   `mermaid.tsx → mermaidviewer.tsx → modalshell.tsx → christmaslights.tsx → navrail.tsx → agentsviewmodel.ts`. With
   `MermaidViewer` loaded lazily (it is a modal shown on Expand) and `DiagramToolbar` in a file of its own, the
   window's whole graph is 95 modules, none of them the agents view, the boot or Monaco. The window keeps its Wrap
   choice in its own state (on by default, per path, as `codewrap.ts` does), since `codewrap.ts` imports the Code
   surface's store. A test walks the page's static imports and fails when it reaches `agents.tsx`,
   `agentsviewmodel.ts`, `boot-core.ts`, `codestore.ts`, `monaco-editor`, `@/app/monaco/` or `@xterm/`. Expand in a
   window still works: it loads the viewer chunk on the click.
2. **The window gets a real CDP scenario** (changes "Left to the builder", third item). `verify:ui` does reach a
   second window: the Sidecar scenarios attach to `sidecar.html` by url (`attach.mjs` `attachByUrl`, `host: true`).
   The `file-window` scenario opens the window from Code's `⋯` and attaches to `filewindow.html`; `attach.mjs`'s
   main-page pick skips `filewindow.html` as it skips the tray and Sidecar pages. The scenario also drives a diagram's
   Expand and maximize / restore. `docs/hand-checks.md` keeps only what CDP cannot see: the pin over another app,
   minimize, the Mac traffic lights, and the main window's close taking the file windows with it (and a restart
   opening none).
3. **RAM is measured by the scenario, and a reading over 100 MB is flagged, not failed.** A host command
   `file_window_pids` names the renderer processes drawing a `filewindow.html` page (sidecar.rs's `renderer_pids`,
   given the page to look for). The scenario's "ram" step reads each one's working set from the OS (Windows
   `Get-Process`, macOS `ps -o rss=`) and, on Windows, its private working set too (`WorkingSetPrivate` of
   `Win32_PerfFormattedData_PerfProc_Process`; `ps` gives rss only, so private is null on a Mac), per renderer and in
   total, and puts them in its detail with `limitMB: 100` and `over: true|false` for the working set. A reading over
   100 MB is the flag of "Measure the RAM of one file window" above: the step's detail and the RAM watch row in
   `docs/open-issues.md` carry it, and to drop or cap is the person's call, not a bound the build must meet. The step
   fails only when it cannot measure (no pid, or a pid the OS reads as 0) or when Monaco loaded in the window. Why not
   a bound: a dev build's working set overstates a release window (unbundled modules, React's development build), and
   this project's 100 MB budget rows (Sidecar's) read private working set on a release build. The RAM watch row names
   the step as the measure. This replaces the first draft's "fails its step over 100 MB".
4. **Diff with no base reads the file's own folder.** A window opened without `rel`/`cwd` (Code's open passes them;
   a link followed in the window does not) diffs `HEAD:./<name>` from the file's folder (`gitinfo.FileAtRef` resolves
   `./path` against `cwd`). One probe with `maxbytes: 1` tells whether the file is in a git work tree (`isrepo`):
   outside one, the view switch offers no Diff. An untracked file in a repository diffs as all added, as the File
   tab's Diff reads a missing base.
5. **The line diff is our own** (a Myers diff over lines, after the common head and tail are cut), in a pure module
   with tests: no diff package is installed and one is not worth a dependency. Unchanged runs fold to 3 lines of
   context with a "N unchanged lines" row, as the File tab's Monaco diff folds them.
6. **The File tab's Diff logic is shared, not copied.** Reading the base (the range `end`, the newest-commit fallback,
   the binary and too-large refusals) and choosing what is shown ("Committed in", "No change since the last commit")
   move out of `filetabdiff.tsx` into `filetabdiffload.ts`, which the File tab's Monaco diff and the window's line diff
   both use. The window reads the base again when the file changes, so a commit made meanwhile is seen.
7. **Source without Monaco**: `highlight.ts` `highlightCode` colours a file up to 300 KB; a larger one shows plain
   lines. Every line is in the DOM (no virtual list), so the shared find bar finds over it as it does over a Preview:
   Source and Diff render inside a `[data-md-doc]` scroller with their line numbers and signs `select-none`, which
   `DocFindBar` already skips. The find bar needs no move: it imports nothing of the agents view.
8. **Open in Code** goes over a Tauri event (`filewindow:open-code`, the file and line) to a bridge in the main
   window, which opens it through `openRefInCode` and raises the window with `showMain`, the way Sidecar's open does.
9. **The pin is a host command** (`file_window_pin`), so Rust knows each window's pin for the remembered record and
   the capability grants no `set-always-on-top`. A window opened pinned learns it from `pinned=1` in its query.
10. **Where a new window opens:** with another file window open, at the newest open one's frame moved 24 logical px
    down and right, pinned as that one is; with none open, at the last closed window's frame and pin when that frame
    is still on a screen; else 880×1000 logical px (cut to 90% of the screen) centred on the main window's screen. The
    record is written to `file-window-frame.json` (`file-window-frame-dev.json` in a dev build) in the config dir
    each time a file window is destroyed, from its frame as its last move or resize left it.
11. **Code's PDF view opens the window in Source**: the built PDF is another file. Code passes the editor's caret line
    when Source is shown, and its project folder and the path as `cwd` and `rel` for a tracked file. The base follows
    Code's Diff target (`codeDiffTargetAtom`), so the window opens "at the same view": against the branch base it
    carries that base's commit (`codeDiffBaseAtom`'s `sha` when usable); against HEAD, or against disk (the stale
    bar's compare, which has no meaning without Code's unsaved draft), it carries HEAD ("").
12. **The menu row** "Open in new window" is the first row of the `⋯` menu in Code's path bar and the File tab, with
    a separator under it. The window's own `⋯` does not offer it.
13. **A shared file-state block**: the File tab's missing, error, binary and too-large messages become one component
    the window uses too; in the window, Close closes the window.
14. **The window's title** is set by the page to "<file name> · arcterm" ("(dev)" after it in a dev build), so the
    taskbar and Alt+Tab tell two file windows apart; the capability grants `set-title` for it.
15. **What's new**: the window has no picture yet, since a run's agents run no CDP to make one, so its big line says
    `<!-- shot: none -->` and `docs/hand-checks.md` asks for the picture (`node scripts/whatsnew-shot.mjs`).
16. **A link followed in the window** opens a markdown or HTML file at Preview and any other file at Source (an
    image, a PDF or a binary file shows its frame or its state block whatever the view).
17. **"No change since the last commit"** shows when no commit ever changed the file and it matches HEAD. An untracked
    empty file in a repository reaches it: its base reads as "" (a file missing at the base is read as empty), which
    equals the working copy, and no commit is found for it. A tracked file never does, since any committed file has
    the commit that added it and so shows "Committed in". The scenario's "same" step covers it with `empty.txt`, its
    "committed" step covers "Committed in" and its "diff refused" step "Cannot show the diff"; `shownDiff`'s unit
    tests cover the rule.
