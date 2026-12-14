# Open a file in its own window

**Spec:** `docs/superpowers/specs/2026-12-14-file-window-design.md` (read its last section, "Decisions made at planning": each task below implements some of those decisions, named by number)
**Verify:** `node scripts/verify.mjs`
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs file-window md-comments md-outline-rail doc-find agent-rail-file-link agent-rail-tabs chat-diagram code-pins`

Read `DESIGN.md` before styling anything; colours come from the `@theme` tokens only. Lint and format only the paths
you touched (`npx eslint <paths>`, `npx prettier --check <paths>`; never prettier on `scripts/*.mjs`).

The DOM contract the page (Task 8), its views (Tasks 5, 6, 7), the shared block (Task 3) and the scenario (Task 9)
agree on, so each can be built apart:
- Title bar `[data-file-window-titlebar]` holding the file name; pin `[data-file-window-pin][aria-pressed]`; window
  buttons `[data-file-window-min]`, `[data-file-window-max]`, `[data-file-window-close]` (none on a Mac frame).
- Header: the shared `fileheader.tsx` pieces with the File tab's attributes: `[data-file-head]`, `[data-file-view]`,
  `[data-file-open-code]`, `[data-file-menu]`; Back and Forward `[data-file-back]`, `[data-file-forward]`; ⋯ rows
  `[data-file-wrap]`, `[data-file-top]`. The opener's row is `[data-file-new-window]`.
- Body `[data-file-window-body]`. Preview: `[data-md-doc]` (Task 5's core). Source: `[data-file-source]`, a
  `[data-md-doc]` scroller, rows `[data-src-line="<n>"]`, the opened line's row also `[data-src-hit]`, and
  `[data-wrap="on|off"]` on the scroller. Diff: `[data-line-diff]`, a `[data-md-doc]` scroller, rows
  `[data-diff-row="add|del|ctx|gap"]`, plus `[data-file-diff-commit]`, `[data-file-diff-same]` and
  `[data-file-diff-none]` (the "Cannot show the diff" state). Frames: `[data-file-image]`, `[data-file-pdf]`,
  `[data-file-html]`, as the File tab passes them. State block: `[data-file-state="missing|error|binary|toolarge"]`.
  Find bar: `DocFindBar`'s own `[data-doc-find]`, `[data-doc-find-input]`, `[data-doc-find-count]`.

The `file-window` scenario's steps, named in the tasks' acceptance (Task 9 writes them; Final runs them):
"code menu", "opens", "preview", "diagram", "find", "link", "media", "source", "wrap", "top", "diff", "committed",
"diff refused", "refresh", "missing", "binary", "maximize", "pin and reopen", "second window", "open in code",
"file tab", "ram".

### Task 1: The host window: build, place, pin, remember, close with the main window
**Depends on:** none
**Model:** sonnet
**Files:** `src-tauri/src/filewindow.rs`, `src-tauri/src/main.rs`, `src-tauri/src/sidecar.rs`, `src-tauri/capabilities/filewindow.json`

Goal: a Rust module modeled on `sidecar.rs` (`sidecar_builder`, `open_window`, `on_window_event`, `close_with_main`)
that opens any number of file windows (spec "How the window is built", "Keep on top", "After arcterm restarts";
decisions 3, 9, 10, 14). Reuse `winframe.rs` (`Frame`, `Seen`, `next_frame`, `on_screen`, `seen`) for frames.

Interface other tasks rely on (keep these names):
- `#[tauri::command] async fn open_file_window(app, query: String) -> Result<String, String>`: builds a window
  labelled `file-window-<n>` (a counter, never reused in one run) on `filewindow.html?<query>`, the host appending
  `&pinned=1` when it opens pinned and `&frame=mac` on macOS; answers the label. async: a window built from a
  synchronous command deadlocks on Windows. Built hidden, placed, then shown and focused.
- `#[tauri::command] fn file_window_pin(window: WebviewWindow, pinned: bool) -> Result<(), String>`: sets always on top
  and keeps the pin with that window's state.
- `#[tauri::command] async fn file_window_pids(app) -> Result<Vec<u32>, String>`: the renderer pids drawing a
  `filewindow.html` page. Give sidecar.rs's `renderer_pids` the page path to look for (`/sidecar.html` stays
  Sidecar's) and make it `pub(crate)`; `sidecar_pids` keeps its behaviour.

Behaviour:
- Builder: decorations off on Windows and Linux; on macOS the overlay title bar, hidden title and the traffic lights at
  Sidecar's place. `.on_new_window` sends a `window.open` / `target=_blank` to `commands::open_external` and denies
  it, as main.rs does for the main window. `pagevisible::follow_window`, so `document.hidden` is true while minimized.
  Title "arcterm file" until the page sets its own. Min size 360×300 logical.
- Place (decision 10, as pure functions with tests): another file window open → the newest open one's frame moved
  24 logical px (times that screen's scale) down and right, pinned as it is; else the remembered record when its
  frame is `on_screen`, with its pin; else 880×1000 logical, cut to 90% of the work area, centred on the main window's
  screen.
- Keep each open window's last frame (from `Moved`/`Resized`, as Sidecar samples) and pin in memory by label. On a
  file window's `Destroyed`, that state becomes the record, written to `file-window-frame.json`
  (`file-window-frame-dev.json` in a debug build) under `bench::config_dir`. A record that does not parse, or is
  missing, reads as none; a failed write is logged with `applog::log_line`, never swallowed.
- The main window `Destroyed` destroys every `file-window-*` window (queued with `run_on_main_thread`, `destroy()` not
  `close()`), as `close_with_main` does for Sidecar. Nothing reopens at launch.
- main.rs: `mod filewindow;`, the three commands in `generate_handler!`, `filewindow::on_window_event(window, event)`
  beside Sidecar's in `.on_window_event`.
- `capabilities/filewindow.json`: `"windows": ["file-window-*"]`; `core:event:default`; window
  `allow-start-dragging`, `allow-internal-toggle-maximize`, `allow-minimize`, `allow-toggle-maximize`,
  `allow-close`, `allow-is-maximized`, `allow-set-title`; and the main window's `http:default` scope for
  127.0.0.1 and localhost (Markdown images and `ImageFrame` fetch through the http plugin, `fetchutil.ts`).

Acceptance:
- `cargo test --manifest-path src-tauri/Cargo.toml filewindow` passes, with tests for: the offset place (24 logical
  px at scale 1 and 1.5, pin copied from the newest open window); the record used when on a screen and not when its
  screen is gone; the first-open frame cut to 90% of a small screen; the record's JSON round trip, a missing field
  read as its default, and a file that is not a record read as none; labels counting up.
- `cargo test --manifest-path src-tauri/Cargo.toml sidecar` still passes.
- Scenario `file-window` steps "opens", "maximize", "pin and reopen", "second window" and "ram" pass in Final.

### Task 2: The file window's target, its query, and the opener
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/filewindow/filewindowquery.ts`, `frontend/app/view/filewindow/filewindowquery.test.ts`, `frontend/app/view/filewindow/openfilewindow.ts`, `frontend/app/view/filewindow/openfilewindow.test.ts`, `frontend/tauri/browsershim/core.ts`

Goal: the one contract the openers, the page and the bridge share (spec "Where you open it", "What the window
shows"; decisions 4, 11, 12).

Interface (keep these names):
- `filewindowquery.ts` (imported by the page, so it may import only types and pure helpers):
  - `type FileWindowView = "preview" | "source" | "diff"`;
    `interface FileWindowDiff { rel: string; base: string; cwd?: string; end?: string }` ("" base is HEAD);
    `interface FileWindowTarget { abs: string; root?: string | null; line?: number; view: FileWindowView; diff?: FileWindowDiff }`.
  - `fileWindowQuery(t: FileWindowTarget): string`, a `URLSearchParams` string without `?` (`abs`, `root`, `line`,
    `view`, `rel`, `base`, `cwd`, `end`, each only when set).
  - `parseFileWindowQuery(search: string): FileWindowTarget | null`: null without `abs`; an unknown view reads as
    `source`; a line that is not a positive integer is dropped; `diff` only when `rel` is there.
  - `const FILE_WINDOW_OPEN_CODE_EVENT = "filewindow:open-code"` with payload
    `{ abs: string; root: string | null; line?: number }`.
- `openfilewindow.ts` (main window only):
  - `openFileWindow(t: FileWindowTarget): Promise<void>`: `invoke("open_file_window", { query })`; a failure is
    logged with `console.error` and shown with `pushToast` (`notificationstore.ts`), then resolves.
  - `fileWindowMenuItems(t: FileWindowTarget | null): ContextMenuItem[]`: `[]` for null; else the row
    `{ label: "Open in new window", attrs: { "data-file-new-window": "" }, click }` and a separator after it.
  - `fileWindowTargetOfRef(ref: FileRef, view: FileView): FileWindowTarget | null` (`agentrailtabs.ts`): null for a
    `live` ref; else the ref's `abs`, `root`, `line`, `diff`, at `view`.
  - `codeFileWindowTarget(a: { projectPath: string; rel: string; mode: ViewMode; plain: boolean; caretLine: number | null; diffTarget: DiffTarget; diffBase: DiffBase | null }): FileWindowTarget`
    (`codeclassify.ts` `ViewMode`, `codedifftarget.ts` `DiffTarget`, `DiffBase`): `pdf` opens `source`; the line only
    in `source`; `diff` is `{ cwd: projectPath, rel, base }` unless `plain`, where `base` is `diffBase.sha` when the
    mode is `diff`, the target `base` and the base `usable`, else "" (HEAD, the `disk` target included; decision 11);
    `abs` from `joinRepoPath`, `root` the project.
- `browsershim/core.ts`: add `open_file_window` and `file_window_pin` (both throw "A file window is a window of the
  Tauri host") and `file_window_pids` (answers `[]`) to `BROWSER_COMMANDS` and `invoke`, so `browsershim.test.ts`'s
  "answers every Tauri command" holds once Tasks 3 and 8 invoke them.

Acceptance:
- `npx vitest run frontend/app/view/filewindow/filewindowquery.test.ts frontend/app/view/filewindow/openfilewindow.test.ts frontend/tauri/browsershim/browsershim.test.ts`
  passes, with cases for: a round trip of a target with every field, and of one with only `abs` and `view`; a Windows
  path with spaces and `#`; a query without `abs`; a bad line and an unknown view; a live ref gives null and no menu
  rows; a File-tab ref keeps its `diff` with `end`; Code's `pdf` mode opens Source; a plain folder gets no `diff`; the
  caret line kept only in Source; Code's Diff against a usable branch base carries its sha, and against `disk`, a
  `skip` base or HEAD carries "".

### Task 3: "Open in new window" in Code's path bar and the File tab, and the shared file-state block
**Depends on:** Task 2 (uses `fileWindowMenuItems`, `fileWindowTargetOfRef`, `codeFileWindowTarget`)
**Model:** sonnet
**Files:** `frontend/app/view/code/codepathbar.tsx`, `frontend/app/view/code/codestore.ts`, `frontend/app/view/agents/filetab.tsx`, `frontend/app/view/agents/filestatemessage.tsx`

Goal: the row in both `⋯` menus, first, with its separator (decision 12); and the File tab's missing, error, binary
and too-large block lifted into a component the window uses too (decision 13; spec "Left to the builder", first item).

- `codestore.ts`: export `caretLine(): number | null`, reading the reader `setCaretLineReader` already lends.
- `codepathbar.tsx`: the row from `codeFileWindowTarget`, with the view `resolveViewMode` gives (the one
  `ViewModeToggle` shows), `codeDiffTargetAtom` and `codeDiffBaseAtom`, and `caretLine()` read when the row is
  clicked, not at render.
- `filetab.tsx`: the row from `fileWindowTargetOfRef(ref, view)`; a Live log has none.
- `filestatemessage.tsx`: `FileStateMessage` takes the non-text `PanelFile` state, the file's `abs`, `dir` and `name`,
  whether its button is Close, and the Close and Open in Code handlers. It renders exactly what the File tab renders
  today (titles, bodies, Open / Show in Explorer for an OS-openable file), adds `data-file-state="<kind>"`, and imports
  nothing of the agents view (`agents.tsx`, `agentsviewmodel.ts`, `agentrailstore.ts`). The File tab uses it.

Acceptance:
- `task check:ts` passes (the Check).
- Scenario `file-window` steps "code menu", "file tab", "missing" and "binary" pass in Final; `code-pins` and
  `agent-rail-tabs`, which open the File tab's `⋯` and its Diff, still pass.

### Task 4: Keep the Markdown renderer's imports light, and a static import walker
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/element/mermaid.tsx`, `frontend/app/element/mermaidviewer.tsx`, `frontend/app/element/mermaidtoolbar.tsx`, `frontend/tauri/importgraph.ts`, `frontend/tauri/importgraph.test.ts`

Goal: decision 1. Today `markdown.tsx` reaches 1,209 modules through
`mermaid.tsx → mermaidviewer.tsx → modalshell.tsx → christmaslights.tsx → navrail.tsx → agentsviewmodel.ts`.

- Move `DiagramToolbar` (and only what it needs) into `mermaidtoolbar.tsx`, which must not import `ModalShell`.
  `mermaid.tsx` imports the toolbar statically and `MermaidViewer` through `React.lazy`, rendered (in `Suspense`)
  only while a diagram is expanded. Nothing else imports either (checked: `mermaid.tsx` is the only importer).
- `importgraph.ts` (test-only, node `fs`): `staticImports(entry: string): Set<string>`, the repo-relative files an
  entry reaches through static `import`/`export … from`, resolving the aliases `vite.config.ts` and `tsconfig.json`
  name (`@/app`, `@/store`, `@/view`, `@/element`, `@/util`) and relative paths with `.ts`/`.tsx`/`index`; it skips
  `import type`, `export type` and dynamic `import()`; a bare package is kept as its package name.

Acceptance:
- `npx vitest run frontend/tauri/importgraph.test.ts` passes, with: a fixture tree under the test's temp dir where a
  type import, a dynamic import and an alias are each handled; and the real `frontend/app/element/markdown.tsx`,
  whose graph reaches neither `frontend/app/view/agents/agentsviewmodel.ts` nor `frontend/app/view/agents/agents.tsx`
  nor `frontend/app/modals/modalshell.tsx`.
- Scenario `chat-diagram` still passes in Final (a diagram draws, its toolbar shows, Expand opens the viewer), and
  `file-window` step "diagram" (a diagram in the window's Preview, its Expand opening the viewer) passes.

### Task 5: A slim Markdown core out of MdDoc
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/mddoccore.tsx`, `frontend/app/view/agents/mddoc.tsx`

Goal: the spec's "Preview, slim": the reading part of `mddoc.tsx` as `MdDocCore`, which the File tab's `MdDoc` keeps
on top of, unchanged for the person.

Interface (keep these names):
- `MdDocCore` props: `fileRef: FileRef`, `text: string`, `onLink: (href: string) => boolean` (Markdown's
  `onClickLink`), `onToggleTask?: (line: number) => void` (absent: task boxes show and do not tick), and the seams
  MdDoc needs to hang its parts on: `blockAfter?`, `scrollRef?`, `contentRef?`, mouse and key handlers on the content
  and the scroller, an `overlay?` node drawn under the text, a `floating?` node drawn over it, `onBlocks?(els)` with the
  stamped `[data-src-start]` blocks as they change, and `children` for siblings inside the frame.
- The core owns: the `[data-md-doc]` scroller and `[data-md-doc-body]`, the frontmatter split and
  `FrontmatterCard`, `resolveOpts` from the file's folder, `srcLineOffset`, the saved scroll per open
  (`filescroll.ts`) and centring the opened line's block once per open. It imports nothing of the agents view or of
  chat (`agents.tsx`, `agentsviewmodel.ts`, `agentrailstore.ts`, `chat*`, `mdcommentstore.ts`, `docoutlineview.tsx`,
  `focusreadpill.tsx`).
- `MdDoc` keeps its props and its exports (`revealMdBox` too) and renders `MdDocCore` with its comments, quote,
  gutter +, image Comment, outline rail and Focus read.

Acceptance:
- `task check:ts` passes.
- Scenarios `md-comments`, `md-outline-rail`, `doc-find` and `agent-rail-file-link` still pass in Final (the File
  tab's Preview, comments, outline, find and links as before).
- Scenario `file-window` steps "preview" (the frontmatter card and the heading, a task box that does not tick, and no
  comment, quote, outline or Focus read) and "link" pass.

### Task 6: Source without Monaco, and the Diff view's interface
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/filewindow/sourceview.tsx`, `frontend/app/view/filewindow/sourcelines.ts`, `frontend/app/view/filewindow/sourcelines.test.ts`, `frontend/app/view/filewindow/diffview.tsx`, `frontend/app/view/agents/filetabdiffload.ts`, `frontend/app/view/agents/filetabdiffload.test.ts`

Goal: decisions 4 and 7, and the signatures the page (Task 8) builds on while Task 7 writes the diff itself. None of
these files may import `monaco-editor` or `@/app/monaco/`, statically or lazily.

Interface (keep these names):
- `sourcelines.ts`: `sourceLines(text: string, path: string): CodeToken[][]` through `highlight.ts` `highlightCode`
  with the file's language (by extension), plain one-token lines past 300 KB.
- `SourceView({ abs, text, line, wrap })`: the DOM contract's Source (line numbers `select-none`, so `DocFindBar`
  skips them); the opened line's row centred once per open and marked as the File tab marks it (grey fill, accent left
  edge); `wrap` wraps long lines.
- `DiffView({ abs, cwd, rel, base, end, modified, reread, wrap })`, with exactly these props: this task ships it as a
  `[data-line-diff]` placeholder that names the base and says the diff is not drawn yet; Task 7 draws it.
- `filetabdiffload.ts`: `inGitTree(cwd: string, rel: string): Promise<boolean>`, one `GitFileAtRefCommand` with
  `ref: "HEAD"`, `maxbytes: 1`, read for `isrepo`; an RPC failure answers false and is logged.

Acceptance:
- `npx vitest run frontend/app/view/filewindow/sourcelines.test.ts frontend/app/view/agents/filetabdiffload.test.ts`
  passes, with: a `.ts` file coloured, a 400 KB file left plain, `\r\n` lines split as `\n`; `inGitTree` with a
  mocked RPC for a repo, a folder outside git and a failed call.
- Scenario `file-window` steps "source" and "wrap" pass in Final.

### Task 7: The line diff, and the File tab's Diff logic shared
**Depends on:** Task 6
**Model:** sonnet
**Files:** `frontend/app/view/filewindow/linediff.ts`, `frontend/app/view/filewindow/linediff.test.ts`, `frontend/app/view/filewindow/diffview.tsx`, `frontend/app/view/agents/filetabdiffload.ts`, `frontend/app/view/agents/filetabdiffload.test.ts`, `frontend/app/view/agents/filetabdiff.tsx`

Goal: decisions 5, 6 and 17. `DiffView` keeps Task 6's props; only `filetabdiff.tsx` keeps a lazy Monaco diff.

Interface (keep these names):
- `linediff.ts`: `type DiffRow = { kind: "ctx" | "add" | "del"; text: string; oldNo?: number; newNo?: number } | { kind: "gap"; hidden: number }`;
  `lineDiff(before: string, after: string, context = 3): DiffRow[]`: a Myers diff over lines after the common head
  and tail are cut; unchanged runs longer than twice the context fold to a `gap`; past 5,000 edits it gives up and
  answers every old line removed and every new line added. `\r\n` and `\n` read the same.
- `filetabdiffload.ts` gains what `filetabdiff.tsx` does today, moved and shared:
  `type DiffBase = { kind: "text"; text: string; commit?: { hash: string; subject: string; head: string }; end?: string } | { kind: "none"; message: string }`;
  `loadDiffBase(a: { cwd: string; rel: string; base: string; end?: string; modified: string }): Promise<DiffBase>`
  (the range end, the newest-commit fallback, the binary and too-large refusals, an RPC failure as `none`);
  `shownDiff(orig, modified, base)` → `{ kind: "same" } | { kind: "diff"; before: string; after: string; commit?: { hash: string; subject: string } }`
  (the "Committed in" and "No change since the last commit" choices). `FileTabDiff` keeps its props and draws as
  before, reading through these.
- `DiffView`: the DOM contract's Diff from `loadDiffBase`, `shownDiff` and `lineDiff` (signs, numbers and gap rows
  `select-none`), its "Committed in" bar, its same state and its "Cannot show the diff" state as the File tab shows
  them; the base read again when `reread` changes.

Acceptance:
- `npx vitest run frontend/app/view/filewindow/linediff.test.ts frontend/app/view/agents/filetabdiffload.test.ts`
  passes, with: an edit in the middle, an add at the end, a delete at the start, a file emptied and one created from
  nothing; old and new line numbers; gaps folded with 3 lines of context; `\r\n` against `\n` reads as no change; a
  20,000-line file with 10 changed lines in under 200 ms; two unrelated 20,000-line files in under 1 s; `loadDiffBase`
  with a mocked RPC for a range, a binary base, a too-large base and the newest-commit fallback; `shownDiff`'s same and
  commit cases (the same state is reached only here: decision 17).
- Scenario `agent-rail-tabs` (the File tab's Diff) still passes in Final.
- Scenario `file-window` steps "diff", "committed" and "diff refused" pass.

### Task 8: The window's page, and Open in Code back in the main window
**Depends on:** Task 2 (parses the query, the event name), Task 3 (uses `FileStateMessage`), Task 4 (the import walker, the light renderer), Task 5 (uses `MdDocCore`), Task 6 (uses `SourceView`, `DiffView`'s props, `inGitTree`)
**Model:** sonnet
**Files:** `frontend/tauri/filewindow.html`, `frontend/tauri/filewindow.tsx`, `frontend/tauri/vite.config.ts`, `frontend/tauri/filewindowimports.test.ts`, `frontend/app/view/filewindow/filewindowapp.tsx`, `frontend/app/view/filewindow/filewindowtitlebar.tsx`, `frontend/app/view/filewindow/filewindowhistory.ts`, `frontend/app/view/filewindow/filewindowhistory.test.ts`, `frontend/app/cockpit/filewindowbridge.tsx`, `frontend/app/view/agents/cockpitshell.tsx`

Goal: the spec's page ("What the window shows", "The window's top", "How the window is built"; decisions 1, 4, 7, 8,
9, 14, 16).

- `filewindow.html` + `filewindow.tsx`, a fourth entry in `vite.config.ts` (and its comment). Boot: log window errors
  with `hlog`, `invoke("get_init")`, `installTauriApi`, `setPlatform`, `loadFonts`, then `initWshrpc` with the route id
  `filewindow:<window label>` and the auth key: never `bootWaveCore`. No endpoints, or no `abs` in the query, renders
  a plain message saying why.
- `FileWindowApp`: `useApplyCockpitTheme()`, its own `<ContextMenuHost />`, the title bar, the shared header
  (`FileCrumbs`, `ViewSwitch`, Open in Code, `FileMenuButton` with the copy items, Wrap for Source and Diff, Back to
  the top), and the body: skeleton while loading, `MdDocCore` for a markdown Preview (no `onToggleTask`), `HtmlFrame`
  for an HTML Preview, `PdfFrame`, `ImageFrame`, `SourceView`, `DiffView`, else `FileStateMessage` (Close closes the
  window). The views offered: `fileViews` for markdown or HTML, with Diff when the target has a `diff` or
  `inGitTree(dir, name)` holds (decision 4, `cwd` the file's folder and `rel` its name then).
- Wrap is the window's own state per path, on by default (decision 1); never `codewrap.ts`.
- Reading: `readPanelFile`, then every 1.5 s with the last stamp, not while `document.hidden`; `afterReread`; a change
  bumps the Diff's `reread` so the base is read again.
- History (`filewindowhistory.ts`, pure): `back`, `current`, `forward`; a followed link pushes, Back and Forward move;
  each entry keeps its view. A Preview link that `panelLink` (`mdcomments.ts`) reads as a file opens in this window
  with the current `root`, at Preview for markdown and HTML and at Source otherwise (decision 16); any other link goes
  to `openLink` as before.
- Find: Ctrl/Cmd+F opens `DocFindBar` over Preview, Source and Diff (not PDF, image or HTML), holding a one-line
  selection; Esc closes it. Another file or view closes it.
- Title bar (`filewindowtitlebar.tsx`): the file name as the drag region (`data-tauri-drag-region`, double click
  maximizes), the pin (`invoke("file_window_pin")`, pressed from `pinned=1` at open; a failure keeps the old state and
  logs), and minimize, maximize/restore and close through `getCurrentWindow()`; with `frame=mac` the traffic lights'
  room and no buttons of its own. The page sets the window title (decision 14).
- Open in Code: `emitTo("main", FILE_WINDOW_OPEN_CODE_EVENT, { abs, root, line })`. `FileWindowBridge` (mounted
  once in `cockpitshell.tsx`, beside `SidecarBridge`) listens, opens it with `openRefInCode`, then `showMain`;
  a failure is logged, never dropped.
- `filewindowimports.test.ts`: `staticImports("frontend/tauri/filewindow.tsx")` reaches none of
  `frontend/app/view/agents/agents.tsx`, `frontend/app/view/agents/agentsviewmodel.ts`,
  `frontend/app/boot/boot-core.ts`, `frontend/app/view/code/codestore.ts`, `frontend/app/cockpit/cockpit-root.tsx`,
  `monaco-editor`, anything under `frontend/app/monaco/`, or `@xterm/*`.

Acceptance:
- `npx vitest run frontend/tauri/filewindowimports.test.ts frontend/app/view/filewindow/filewindowhistory.test.ts frontend/tauri/browsershim/browsershim.test.ts`
  passes (history: follow, back, forward, a follow after Back drops the forward list, each entry keeps its view, an
  HTML link opens at Preview).
- `task check:ts` passes.
- Scenario `file-window` steps "opens", "preview", "diagram", "find", "link", "media", "source", "wrap", "top",
  "diff", "refresh", "missing", "binary", "maximize", "pin and reopen" and "open in code" pass in Final.

### Task 9: The file-window scenario, the docs and the changelog
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-file-window.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/attach.mjs`, `scripts/cdp/attach.test.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`, `docs/open-issues.md`

Goal: decisions 2, 3, 15, 17; spec "Left to the builder", items 2 to 4. This worker runs no CDP: it writes the
scenario against the DOM contract above and the host commands Task 1 names (`open_file_window`, `file_window_pin`,
`file_window_pids`); Final runs it.

- `attach.mjs`: the main-page pick skips `filewindow.html` as it skips tray and Sidecar; `attach.test.mjs` gets a case.
- `scenarios-file-window.mjs`, registered in `scenarios.mjs` beside the other split files: scenario `file-window`,
  `host: true`, attaching to the window with `attachByUrl(/\/filewindow\.html(?:[?#]|$)/i)` as `scenarios-sidecar.mjs`
  does. Arrange a temp git repo whose first commit holds: a markdown file (frontmatter, a heading, a task box, a
  ```mermaid fence, a long line, links to the other files), `app.ts`, `notes.ts`, `pic.png`, `doc.pdf` (a minimal
  valid one), `page.html`, `blob.bin` (NUL bytes) and `bad.txt` (invalid UTF-8 bytes); a second commit changes
  `notes.ts` (so its Diff, unchanged since, shows "Committed in"). Then on disk, uncommitted: the markdown file and
  `app.ts` changed, and `bad.txt` rewritten as plain text. Open the markdown file in Code (see `scenarios-code-pins.mjs`
  and `scenarios-code-blame-draft.mjs` for reaching the stores from the page). Steps, each with a shot of the window:
  1. "code menu": Code's `⋯` has `[data-file-new-window]` (`file-menu.mjs` `fileMenuJs`).
  2. "opens": clicking it opens a window; its page has the title bar with the file name, the Preview view pressed, no
     `.monaco-editor` and no loaded resource whose url names monaco.
  3. "preview": frontmatter card and heading; the task box is disabled; no `[data-md-plus]`, `[data-md-comment]`,
     outline rail or Focus read pill.
  4. "diagram": the mermaid fence draws; its toolbar's Expand opens the viewer; Escape closes it.
  5. "find": Ctrl+F opens `[data-doc-find]`; a word counted in Preview, again in Source and in Diff.
  6. "link": the `app.ts` link opens it in the same page at Source (no new page target), Back returns, Forward again.
  7. "media": the links to `pic.png`, `doc.pdf` and `page.html` show `[data-file-image]`, `[data-file-pdf]` and
     `[data-file-html]` in turn, Back between them.
  8. "source": Source has `[data-src-line]` rows with token colours; opened at a line, that row is `[data-src-hit]`.
  9. "wrap": `[data-file-wrap]` in the `⋯` menu turns `[data-wrap]` off and on, and the long line's row height follows.
  10. "top": scrolled down, `[data-file-top]` brings the `[data-md-doc]` scroller back to 0.
  11. "diff": the markdown file's Diff against HEAD shows `add` and `del` rows and a `gap`.
  12. "committed": `notes.ts`'s Diff shows `[data-file-diff-commit]` naming the second commit.
  13. "diff refused": `bad.txt`'s Diff shows `[data-file-diff-none]`.
  14. "refresh": a write to the open file on disk shows in the window within 5 s.
  15. "missing": the file deleted shows `[data-file-state="missing"]`; put back, it reads again.
  16. "binary": `blob.bin` shows `[data-file-state="binary"]`.
  17. "maximize": `[data-file-window-max]` maximizes the window (`outerWidth` within 16 px of `screen.availWidth`),
      and again restores its size (±2 px).
  18. "pin and reopen": the pin toggles `aria-pressed`; closed with its close button and opened again, the window comes
      back at the same `screenX`/`screenY`/`outerWidth`/`outerHeight` (±2 px) with the pin pressed; unpin it after.
  19. "second window": with one open, a second opens 24 px (±2) down and right of it.
  20. "open in code": the window's Open in Code puts the main window on Code with that file.
  21. "file tab": the agent panel's File tab (a fixture agent, as `scenarios-code-pins.mjs` sets one) offers the row;
      a file opened there with a Files-changed base opens the window on Diff against that base.
  22. "ram": `file_window_pids` from the main page, their working set read from the OS (Windows
      `Get-Process -Id … | Select WorkingSet64`, macOS `ps -o rss= -p …`), reported in the step's detail; the step
      fails over 100 MB.
  Teardown closes every file window it opened (with their close buttons), unpins, and removes the temp repo.
- `CHANGELOG.md` under Unreleased → Added: one line for the person, ending `<!-- big --> <!-- shot: none -->`
  (decision 15).
- `docs/hand-checks.md`, today's section: the pin keeps the window over another app; minimize; the Mac frame and
  traffic lights; closing the main window closes every file window and a restart opens none; make the What's new
  picture with a file window open (`node scripts/whatsnew-shot.mjs`) and replace `shot: none`.
- `docs/open-issues.md` RAM watch: a row for one file window naming the "ram" step as its measure and the 100 MB flag.

Acceptance:
- `npx vitest run scripts/cdp/attach.test.mjs frontend/app/cockpit/whatsnew.test.ts` passes.
- `node -e "import('./scripts/cdp/scenarios.mjs').then((m) => process.exit(m.SCENARIOS.some((s) => s.name === 'file-window' && s.host) ? 0 : 1))"`
  exits 0: the scenario is registered and marked `host`.
- Final runs `file-window`, every step passing.
