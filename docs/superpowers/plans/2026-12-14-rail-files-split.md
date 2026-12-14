# Agent panel Files: the open file beside the tree

**Spec:** `docs/superpowers/specs/2026-12-14-rail-files-split-design.md` (its "The builder's calls" section holds the decisions this plan makes beyond the spec)
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-worktree-files board-panel agent-rail-tabs code-pins machine-servers rail-transcript-tab`
**Prototype:** D:\work\arcterm\.superpowers\design\rail-files-split\project\Files.dc.html

### Task 1: The panel model, its store and the panel frame for one Files view
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/agentrailstore.ts`, `frontend/app/view/agents/railowner.test.ts`, `frontend/app/view/agents/agentrailpanel.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/boardrail.tsx`

Goal: the File tab merges into Files (`RailTab` `"tree"`; `"file"` is removed), open files gain a preview tab, Files gets its own width, and the panel strip and widths follow. Tasks 2-4 rely on these names exactly:
- `agentrailtabs.ts`: `FileTab.preview?: boolean`; `previewFile(p, ref)`, `keepFile(p, id)`; `openFile` (a real tab; a preview tab already showing the file turns real), `followFile` (the tab it moves turns real), `selectFile(p, id)` and `closeFile` all keep or put the panel on `"tree"`, and `closeFile` never changes the stored tab; `RAIL_FILES_TREE_PX = 250`, `RAIL_FILES_DEFAULT_PX = 780`; `ResizableTab = "wide" | "files" | "transcript" | "brainstorm"` (`"wide"` is File's old shared width, still `agent.rail.wideWidth`), `wideTabOf("tree") === "files"`; `filesTreeFits(width): boolean` (width − 250 ≥ `RAIL_WIDE_MIN_PX`) and `filesTreeShown({ tree, fileOpen, on, width }): boolean` (a tree, and either no file open, or the switch on and it fits). `stripKeys`, `shownKey`, `selectKey`, `fileKey` are removed.
- `agentrailstore.ts`: `railFilesWidthAtom` (`agent.rail.filesWidth`, 780) in `railWidthAtoms.files`; `railFilesTreeAtom` (`agent.rail.filesTree`, boolean, default true: the shared Hide switch); `toggleRailFilesTree()`; `previewFileInPanel(model, owner, ref)` (as `openFileInPanel`, through `previewFile`); `keepRailFile(owner, id)`; `selectRailFile(owner, id)`; `selectRailKey` is removed (callers use `selectRailTab`).
- `agentrailpanel.tsx`: `useSideScroll` is exported; `RailTabStrip` draws no file tabs (`RailFileTab` is removed), shows the Files icon while `visibleTabs` has `"tree"`, with the open files' count beside it (`data-rail-files-count`), keeps `data-rail-key` (= the tab) and its arrow keys walk `visibleTabs`; `RailStats` loses `hold`.
- `agentdetailsrail.tsx` / `boardrail.tsx`, until Task 4 mounts the joined view: Files draws `FileTab` for the active file, else `RailTreePane`; the agent's Files is always at the Files width with its grip; a board's is at `RAIL_OVERVIEW_PX` with no file open and at the Files width with its grip once one is; the collapsed strip's `file` icon merges into Files (shown with a tree or an open file); `tabsWrap` is always on.

Acceptance (`npx vitest run frontend/app/view/agents/agentrailtabs.test.ts frontend/app/view/agents/railowner.test.ts`):
- Files is in `visibleTabs` with a tree or an open file and shows for either; with neither, `shownTab` falls back home (an agent's Overview).
- A tree click: `previewFile` opens a preview tab, replaces the preview tab's file in place with Back/Forward cleared, brings forward a tab already showing the file unchanged; `keepFile` and an `openFile` of the same file make it real; a real open beside a preview tab leaves it; past `FILE_TABS_MAX` the oldest tab closes and the preview tab counts as one.
- `followFile` from a preview tab makes it real, with Back.
- Closing the last file keeps the panel on Files, for an agent's and a board's panel; with no tree it then shows Overview.
- `wideTabOf`: Files → `files` (default 780, min 360), Council / Ask / Summary / Changes → `wide`, Transcript and Brainstorm unchanged; `filesTreeShown` / `filesTreeFits` at 610 and 609px, no file open, switch off, no tree.
- `panelFor` with a stored default of `"file"` or `"tree"` opens Overview.
- `railowner.test.ts`: a board's panel lists `["tree"]` with or without files, and starts and stays on Files.
- These tests replace the strip-keys and File-tab cases that no longer hold; `task check:ts` passes.

### Task 2: The Files view: the open files' row, the file beside the tree, Hide file tree
**Depends on:** Task 1 (uses `previewFile`/`keepFile`/`selectFile` store actions, `railFilesTreeAtom`, `toggleRailFilesTree`, `filesTreeShown`, `filesTreeFits`, `RAIL_FILES_TREE_PX` and `useSideScroll`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/railfilesview.tsx`, `frontend/app/view/agents/filetab.tsx`, `frontend/app/view/code/fileheader.tsx`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `docs/keyboard-shortcuts.md`

Goal: a new `RailFilesView({ model, owner, agent, panel, treeCwd, cwd, agentState, width })` (`agent` null on a board's panel; `treeCwd` null when the owner has no tree; `cwd` is FileTab's; `agentState` is RailTreePane's reload signal; `width` the panel's width now) that Task 4 mounts, drawn as the canvas boards `Files.dc.html` and `FilesEmpty.dc.html` with `@theme` tokens (DESIGN.md).

Acceptance:
- Root `[data-rail-files]` with `data-rail-files-tree="shown|hidden|none"`. With a file open: the open-files row (`role="tablist" aria-label="Open files"`, full width), then `FileTab`, whose header spans the panel and ends with Hide file tree; the tree strip (`[data-rail-files-tree-strip]`, 250px, `RailTreePane` keyed `${owner}:${treeCwd}`) runs from under the header to the bottom, the file to its left.
- The tree strip is never inside `FileTab`'s DOM: `FileTab` keeps the strip's width free on the right of its body and tray (its `inset`), and the Files view lays the strip over that room, positioned from `HEAD_ROW_PX` (a new export beside `HEAD_ROW` in `fileheader.tsx`, the header row's 36px) to the bottom. So Esc, Ctrl+F and Ctrl+Enter on a tree row never reach `FileTab`'s handler (Esc must not close the file), and `[data-rail-file]`'s text holds none of the tree's names.
- Each open-file tab: icon and name (`fileTabLabel`), the name in italics while `preview` (`data-preview`), `data-rail-file-tab="<id>"`, `aria-selected`, a close × `[data-rail-file-close="<label>"]`; click selects, a double click on a preview tab keeps it, middle click closes, right click gives the path menu; ←/→/Home/End move between files (`nextTab`); the shown tab scrolls into view, overflow scrolls under `useSideScroll`'s fade.
- Hide file tree: `[data-rail-files-tree-toggle]`, `aria-pressed` = tree shown, label and title "Hide file tree" / "Show file tree" with `formatChordString("Ctrl:Shift:y")`; it flips `railFilesTreeAtom`. Absent with no tree or no file open; disabled, titled that the panel is too narrow, when `filesTreeFits(width)` is false (the tree then hides and the switch stays as it was).
- Show/hide slides the strip's width on `MOTION.spring`, `FileTab`'s inset following the same value so the two edges never part; the strip's content keeps 250px while it slides; under reduced motion (checked explicitly: a width is not a transform) it is instant. Preview turning real has no motion.
- No file open: `[data-rail-files-empty]` ("Open files appear here" / "Pick a file in the tree.") beside the tree, no row and no toggle.
- No tree (`treeCwd` null): the file alone at the full width, `data-rail-files-tree="none"`, no toggle.
- `FileTab` takes optional `headEnd` (after its ⋯ menu, past a divider) and `inset` (px, or a motion value, kept free on the right of its body and tray, under its header); without them it renders as today.
- Bindings: `buildRailFilesBindings()` in `bindings.ts` with `agent:files-tree`, keys `Ctrl:Shift:y`, group "Agent", toggling the switch; `RailFilesView` registers it (memoized) only while it shows a file beside a tree that fits. `npx vitest run frontend/app/store/keybindings/bindings.test.ts` passes (no chord collision).
- `docs/keyboard-shortcuts.md`: Ctrl+Shift+Y; arrows in the open-files row; the panel strip's arrows without File; the Files tab's Enter, click and double click as the spec puts them (preview tab, kept tab); Esc in an open file.
- Shown live by Task 4's `rail-worktree-files` steps "Files: a single click opens a preview tab beside the tree", "Files: Hide file tree", "Files: a narrow panel hides the tree and disables the toggle", "Files: an owner with no tree shows the file alone", "Files: arrow keys in the open-files row", "Files: closing the last file shows the empty state" and the board-panel step "a board's first file opens the joined view". `task check:ts` passes.

### Task 3: The tree: a click opens the preview tab, the tree follows the tab, Locate goes
**Depends on:** Task 1 (uses `previewFileInPanel` and the panel's active file)
**Model:** sonnet
**Files:** `frontend/app/view/agents/railtreepane.tsx`, `frontend/app/view/agents/railtree.ts`, `frontend/app/view/agents/railtree.test.ts`

Goal: the tree's clicks and keys as the spec's "Clicks in the tree" and "Tree follows the tab" put them, in the 250px strip.

Acceptance:
- A plain click on a file selects its row and opens it with `previewFileInPanel`; on a folder it opens or closes it as today; Ctrl/Cmd+click and Shift+click only select and open nothing.
- A double click on a file opens it with `openFileInPanel` (keeps it as a real tab); Enter on the cursor row and Enter in the filter box open the preview tab; a pinned file and a New File still open real tabs.
- The header row keeps the folder name, Search inside the files, Collapse all folders and Refresh; Locate the open file (`data-rail-tree-locate`, `locateShown`) is removed.
- A pure `followShown(s, rel: string | null)` in `railtree.ts`: a path reveals its row (selected, cursor, parent folders opened, as `revealRow`); null (a file outside the worktree) clears the selection, anchor and cursor. The pane applies it whenever the active file changes and when it mounts with one, and scrolls the row into view; with no file open it leaves the tree's state alone. Tests in `railtree.test.ts` (`npx vitest run frontend/app/view/agents/railtree.test.ts`).
- Shown live by Task 4's `rail-worktree-files` steps "Files: a single click opens a preview tab beside the tree", "Files: another click replaces the preview, a double click keeps it", "Files: Enter opens the preview tab" and "Files: the tree follows the tab". `task check:ts` passes.

### Task 4: Mount the joined view on agent and board panels, and prove it live
**Depends on:** Task 1, Task 2 (mounts `RailFilesView`), Task 3 (its scenario steps drive the tree's preview click, double click and Enter)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/boardrail.tsx`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-board-panel.mjs`, `scripts/cdp/scenarios-code-pins.mjs`, `scripts/cdp/scenarios-rail-transcript.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: Files on an agent's panel always draws `RailFilesView` at the Files width (`treeCwd` only while the agent has a tree); a board's panel draws `RailTreePane` alone at 300px with no file open and `RailFilesView` with its root as the tree once one is.

Acceptance:
- `rail-worktree-files` (scenarios.mjs) has these steps, with a shot each, replacing today's steps 7 and 8: "Files: a single click opens a preview tab beside the tree" (italic `data-preview` tab, the file left of the 250px strip, the panel's width the same as before the click; board Files.dc.html); "Files: another click replaces the preview, a double click keeps it" (still one tab, then no `data-preview`, then a further click opens a second, preview, tab); "Files: Enter opens the preview tab"; "Files: the tree follows the tab" (selecting the other tab selects its row); "Files: arrow keys in the open-files row"; "Files: Hide file tree" (the toggle and then Ctrl+Shift+Y hide and show the strip, the file widens, the panel's width stays, `agent.rail.filesTree` stored; with the tree shown, Esc on a focused tree row leaves the file open, and `[data-rail-file]`'s text holds no tree row's name); "Files: a narrow panel hides the tree and disables the toggle" (`railFilesWidthAtom` set to 609 through the store: `data-rail-files-tree="hidden"`, the toggle disabled with its too-narrow title, `agent.rail.filesTree` unchanged; at 610 the tree shows again); "Files: an owner with no tree shows the file alone" (an agent with no resolved cwd: a roster fixture agent with none, or one whose `railCwdsAtom` entry in `railstore.ts` the step clears and keeps clear; a file opened with `openFileInPanel` shows at the Files width with `data-rail-files-tree="none"` and no toggle); "Files: closing the last file shows the empty state" ("Open files appear here" beside the tree at the same width; board FilesEmpty.dc.html); and the strip's Files icon shows the open files' count. Its later steps that click `[data-rail-tab="tree"]` still pass.
- `board-panel`: its tabs read `["tree"]`; a step "a board's first file opens the joined view" (file and tree side by side at the Files width, preview tab, Hide file tree) and closing it returns the tree alone at 300px.
- `agent-rail-tabs`, `code-pins`, `machine-servers` (scenarios.mjs) and `rail-transcript-tab` drop `[data-rail-tab="file"]`, `file:<n>` keys and `File <name>` strip labels for the open-files row (`[data-rail-file-tab]`, `[data-rail-file-close]`); widths expect Files at its own width (780 default, `agent.rail.filesWidth`) and Council / Ask / Summary / Changes at the shared one; closing the last file stays on Files. Grep the other scenarios for the same old contract and fix what they assert.
- `CHANGELOG.md`: one line under `Changed` in the top section, for the user. `docs/hand-checks.md`: an "(arcterm) …" line under today's heading for the tree strip's spring show/hide with the file's width following, and one for Ctrl+Shift+Y on a Mac.
- `task check:ts` passes; `npx prettier --check` and `npx eslint` on the touched frontend files pass (never prettier on `scripts/*.mjs`).
