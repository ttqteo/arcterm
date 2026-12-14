# Agent panel Files: the open file beside the tree

Brainstorm: `.superpowers/brainstorm/rail-files-split/brainstorm.json` (2026-12-14). Canvas:
`.superpowers/design/rail-files-split/` (`Files.dc.html`, `FilesEmpty.dc.html`); it replaces the `rail-file-search`
canvas.

## Intent

Today the agent panel's Files tab shows the worktree tree, and opening a file from it moves the panel to a separate
File tab, so the tree goes out of view. That is hard to follow. The open file and the tree should sit side by side in
one view, as in Claude's file pane: the file on the left, the tree on the right, and a **Hide file tree** button.

## Decisions

### One Files view for every file in the panel

Every file the panel opens, from the tree, from a link in Chat or from Changes, shows in the same Files view with the
tree on its right. There is no longer a separate File tab: the panel's `tree` and `file` tabs
(`agentrailtabs.ts` `RailTab`) become one view.

### Open files are a row of tabs inside Files

The panel's tab strip (`RailTabStrip`, `agentrailpanel.tsx`) keeps one **Files** icon, with the number of open files
beside it. The open files become a row of tabs of their own inside the Files view, directly above the file being
read, with each tab's close `×` (board `Files.dc.html`). Under that row is the file header as today (`fileheader.tsx`:
breadcrumb, Preview / Source / Diff, `⋯`), followed by **Hide file tree** at its right end.

### The tree's own header row

The tree keeps its header row at the top of its strip (`railtreepane.tsx`, today around lines 632-682): the folder
name, **Search inside the files**, **Collapse all folders** and **Refresh**. It hides with the tree. **Locate the open
file** is removed, because the tree now follows the tab on show (below). The pinned files stay as they are. (Builder
question 2.)

### Width

The Files view has one width (default about 780px, draggable). The tree takes a fixed strip on the right of it, about
250px, and hiding the tree gives that room to the file. Chat does not move when the tree is shown or hidden.

### Clicking a file in the tree opens a preview tab

As in VS Code: a single click on a file in the tree opens it in a **preview tab**, its name in italics. Clicking
another file in the tree replaces the preview tab's file. A double click keeps it as a real tab. Files opened from
Chat or Changes always open as real tabs, so the tree never replaces them.

### Hide file tree

Showing or hiding the tree is one switch shared by every agent, kept across restarts of arcterm.

### No file open

The Files view keeps its full width even with no file open: the left side shows the empty state ("Open files appear
here" / "Pick a file in the tree."), and the tree is on the right (board `FilesEmpty.dc.html`). Opening the first file
does not change the panel's width. With no file open there is no Hide file tree button, since the tree is the only
thing to see.

### A board's panel

A board's panel (`boardrail.tsx`, Files is its home tab) uses the same joined view once a file is open: file and tree
side by side at the Files width, the preview tab and the shared Hide switch. With no file open it shows only the tree
at 300px, as today, so the board on the stage keeps its width (builder question 1). Opening its first file widens the
panel to the joined view; closing its last file goes back to the tree alone.

## Left to the builder

These are Agent's calls; the person confirmed the list.

- **Width record (Agent's call):** Files keeps a width of its own (default 780px, draggable), separate from File's width
  today, which Council, Ask, Summary and Changes share (`railWidthAtoms`, `agentrailstore.ts`; `wideTabOf`,
  `agentrailtabs.ts`). Those tabs keep their current shared width. The tree is fixed at 250px.
- **Narrow windows (Agent's call):** when showing the tree would leave the file under 360px (`RAIL_WIDE_MIN_PX`), the
  tree hides for that view. The shared switch does not change. The panel's maximum stays `wideWidthMax` (Chat keeps
  `CHAT_MIN_PX`, 420px).
- **Preview tab (Agent's call):** a preview tab becomes a real tab on a double click of its file in the tree, a double
  click on its tab, or when the same file is opened from Chat or Changes. The 5-tab limit (`FILE_TABS_MAX`) stays, and
  the preview tab counts as one of the five.
- **Tree follows the tab (Agent's call):** switching tabs selects the file's row in the tree and opens its parent
  folders. A file outside the worktree (for example under `~/.claude/`) still opens; the tree then selects no row.
- **No tree (Agent's call):** an owner with nothing to list (`RailHas.tree` false: a subagent interior) shows files
  alone at the Files width, with no tree and no Hide file tree button. A board's panel does have a tree
  (`boardRailHas`, `railowner.ts`): see "A board's panel" above.
- **Clicks in the tree (Agent's call):** a single click on a file selects its row and opens it in the preview tab.
  Ctrl+click and Shift+click still only select several rows and open nothing. Enter on the cursor row opens the preview
  tab, as a single click does.
- **Closing the last file (Agent's call):** an agent's panel stays on Files with the empty state, at the same width;
  a board's goes back to the tree alone.
- **Sequencing (Agent's call):** this work starts after the file-window run (`94d91b70`) lands, since both edit
  `filetab.tsx`.
- **Shortcut (Agent's call):** Hide file tree is `Ctrl+Shift+Y`, which no binding uses today. It is declared in
  `frontend/app/store/keybindings/bindings.ts`, mirrored in `docs/keyboard-shortcuts.md`, and labelled through
  `util/keysym.ts`.
- **Keyboard:** the panel strip's arrow keys (`stripKeys`, `nextTab`) no longer step through each file; the file tab
  row has arrow keys of its own. Back / Forward per tab (`followFile`, `goBack`, `goForward`) stay as they are. A
  background task's live log (`FileRef.live`) opens in the same row, as it does today.
- **Motion:** showing or hiding the tree rides `MOTION.spring` (`element/motiontokens.ts`); the file's width follows.
  A preview tab turning into a real tab has no motion. Under reduced motion the change is instant.
- **Verify:** update the `rail-worktree-files` scenario (`scripts/cdp/scenarios.mjs`) for the joined view: a file
  opened from the tree beside the tree, the preview tab replaced by a second click and kept by a double click, Hide
  file tree, and the empty state. Each motion that cannot be watched gets a `- [ ]` line in `docs/hand-checks.md`.
- **CHANGELOG.md:** one line under `Changed`, written for the user.

## The builder's calls (the run that built it, 2026-12-14)

Made by the lead of the autonomous run, beyond the list above, each with its reason.

- **One key for Files.** The joined view keeps the `RailTab` key `"tree"` and `"file"` goes. `"files"` already names
  the Files changed count, and the scenarios and the strip's `data-rail-tab="tree"` read `"tree"`. Files is in the strip
  while the owner has a tree **or** a file open, so a subagent's interior with an open file still reaches it; with
  neither it falls back to Overview, as a Files tab with no worktree does today.
- **Strip keys.** With no file tabs in the panel strip, `stripKeys`, `shownKey`, `selectKey` and `fileKey` would equal
  `visibleTabs`, `shownTab` and `selectTab`, so they go (one source of truth). The strip keeps its `data-rail-key`
  attribute, its value the tab: several scenarios read it.
- **Widths.** Files gets a resizable width of its own, `files` (default 780px, min `RAIL_WIDE_MIN_PX`, stored as
  `agent.rail.filesWidth`). The width File shared with Council, Ask, Summary and Changes is renamed `wide`, since no
  tab is "file" any more; its storage key `agent.rail.wideWidth` stays, so a width the person dragged survives.
- **Preview tab details.** A tree click that replaces the preview tab's file keeps the tab's place in the row and
  clears its Back / Forward: it is another file, not a followed link. A new preview tab goes at the end of the row.
  Following a link from a preview tab makes it a real tab, since it now holds Back history a tree click would throw
  away. A tree click on a file another tab already shows brings that tab forward as it is (a real tab stays real).
- **Pinned files and New File open real tabs,** as today: both are files the person chose, not a glance.
- **Hide file tree in a narrow view.** When the narrow-window rule hides the tree, the button stays but is disabled,
  titled that the panel is too narrow for the tree, so it never flips the shared switch from a view where the tree
  cannot show anyway.
- **The narrow line counts the panel's border.** The panel has a 1px left border (`CollapsibleRail`), so the file gets
  the panel's width less 1px less the tree's 250px. The tree fits from a 611px panel and hides at 610px, where the file
  would get 359px (`filesTreeFits`, `RAIL_BORDER_PX`; set in the final stage's fix round).
- **Shortcut chord.** `Ctrl:Shift:y` literally, Control on a Mac too, not `Mod`: on a Mac Cmd+Shift+Y is the
  system's "Make New Sticky Note" service. The binding is registered only while the Files view shows a file beside a
  tree it has room for.
- **The file header spans the panel.** As on the canvas, the open-files row and the file header run the full width;
  the tree strip starts under the header and runs to the bottom. `FileTab` gains a slot at the header's right end (the
  toggle) and an inset: room it keeps free on the right of its body and comment tray, under its header. The tree strip
  is not inside `FileTab`: the Files view lays it over that room, from the header's bottom (`HEAD_ROW_PX`) to the
  panel's bottom. Inside `FileTab` the tree's keys would bubble into its handler (Esc closes the file, Ctrl+F opens the
  file's find, Ctrl+Enter sends) and the tree's names would be part of `[data-rail-file]`'s text, which scenarios read.
  The strip's width and the inset follow one spring, so the file's edge and the strip's never part.
- **Tree follows the tab.** When the file on show changes, or the tree shows again, its row is selected, its folders
  opened and the row scrolled into view; a file outside the worktree clears the tree's selection and cursor. With no
  file open the tree keeps its own selection.
- **A board's panel with no file** draws the tree pane alone at 300px exactly as today; the joined view is drawn only
  once a file is open.
- **Closing the last file** never changes the stored tab: it stays Files. The board then draws its tree alone at
  300px; an owner with no tree (a subagent's interior) falls back to Overview, since Files has left its strip.
- **An older stored default tab** (`file` or `tree` in localStorage from an earlier build) opens Overview: `panelFor`
  keeps only Overview and Changes as a stored default.
- **Sequencing.** The file-window run (`94d91b70`) has landed (`6b3a3fd01`), so this work starts on top of it.

## Context: what runs today

- The Files tab (`tree`) is fixed at 300px (`RAIL_OVERVIEW_PX`). A single click on a file in the tree only selects
  its row; a double click (or Enter) calls `openFileInPanel` (`railtreepane.tsx:387-395`, `agentrailstore.ts:227`),
  which moves the panel to the File tab (`showFile` in
  `agentrailtabs.ts`), 520px by default (`RAIL_WIDE_DEFAULT_PX`) and draggable, so the tree goes out of view.
- `openFile` (`agentrailtabs.ts`) brings back the tab already showing a file, or opens a new one and closes the oldest
  past `FILE_TABS_MAX` (5). `followFile` moves the shown tab to a followed link, with Back.
- On File every open file is a tab in the panel strip, after up to 11 icon tabs; elsewhere they fold into one tab
  (`RailTabStrip`, `stripKeys`).
- The panel body picks `FileTab` (`filetab.tsx`) for File and `RailTreePane` for Files (`agentdetailsrail.tsx`, around
  line 1870); the width comes from `wideTabOf` / `useWideWidth` (`agentdetailsrail.tsx:987`, `agentrailpanel.tsx`).
- The tree already has the filter box, Collapse all, pinned files and drag-a-path (`railtreepane.tsx`).
