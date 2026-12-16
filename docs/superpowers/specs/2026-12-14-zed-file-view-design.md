# Open a file, its folder or its change in Zed

**Removed 2026-12-17:** the person judged the Zed integration a bad idea, and all of it was taken out. Kept as a record.

Brainstorm: `.superpowers/brainstorm/zed-file-view/brainstorm.json` (2026-12-14). Sits beside
`docs/superpowers/specs/2026-12-14-file-window-design.md` (the file window, being built by run `94d91b70`).

## Intent

Zed sits beside the file window. The file-window run finishes as planned. arcterm also offers **Open in Zed**, because
Zed is light on resources: reading a file in Zed costs arcterm nothing while it stays open.

## Decisions

### What goes to Zed

Three links go to Zed in this first build:

- **Open in Zed**: the file at its line.
- **Open folder in Zed**: the agent's folder.
- **Show change in Zed**: the file's change in Zed's diff view, read as the File tab reads it (below).

Editing prompts in Zed (Claude Code's Ctrl+G with `EDITOR=zed --wait`) is left out.

### Which Zed window

A file opens in Zed together with the agent's folder: `zed <folder> <file>:<line>`. Zed reuses the window that already
has that folder open, or opens one. **Open folder in Zed** goes to the same window.

### Where the rows show

The three rows show in the right-click menu of every file link (`PathLink` in
`frontend/app/view/agents/pathlinkcontext.tsx`), next to Show in Explorer / Reveal in Finder, added in `PathLink`
itself (builder question 2). That covers Chat (`chatpane.tsx`), the agent row's timeline (`agentrow.tsx`), the lead
card (`leadcard.tsx`), the rail's Transcript tab (`railtranscript.tsx`), and ended and sleeping transcripts
(`endedtranscript.tsx`, `sleepingtranscript.tsx`). Code, the File tab, Diff and the agent header's own buttons get no
Zed row in this build.

The menu becomes:

1. Open beside the agent
2. Show in Explorer (Reveal in Finder on a Mac)
3. Open in Zed
4. Open folder in Zed
5. Show change in Zed: greyed out only for a file outside any repository.

### Which change Show change in Zed shows

Like the File tab's Diff (`frontend/app/view/agents/filetabdiff.tsx:103-124`), builder question 1:

- A file changed since the last commit is compared with HEAD.
- A file that matches HEAD (the agent already committed it) shows the newest commit that changed it: the old side is
  the file at `<hash>^`, from `gitinfo.LastChange`, as `GitFileAtRefCommand` with `lastchange` reads it
  (`pkg/wshrpc/wshserver/wshserver_git.go:147-155`). The new side is the file itself, which equals that commit's copy.
  When that commit added the file, the old side is empty.
- A new, untracked file is compared with an empty file (Agent's call).
6. (separator)
7. Copy path

### How arcterm starts Zed

A new wshrpc command in wavesrv does all three rows. It:

- finds Zed's CLI (below, under Left to the builder);
- for **Show change in Zed**, writes the old side (above) to a temp file with `gitinfo.FileAtRef`
  (`pkg/gitinfo/gitinfo.go:1473`, the code behind `GitFileAtRefCommand` in
  `pkg/wshrpc/wshserver/wshserver_git.go:137`), so the file's text never passes through the page;
- starts Zed with `jobobject.StartDetached` (`pkg/util/jobobject/detach_windows.go`, `detach_other.go`), as `wsh detach`
  does, so Zed stays open when arcterm quits.

The judge weighed seven ways. Dropped: the Rust host running Zed (the diff's old text would go Go to page to Rust), a
`zed://` link through `open_external` (a link cannot carry `--diff`), an external-editor setting (Zed only for now; it
can sit on top of this runner later), the OS default app for code files (no line, no folder, no diff, and it breaks
`OPENABLE_EXTS`'s rule), talking to a running Zed directly (Zed's internal protocol), and a `wsh zed` subcommand (agents
opening Zed was not asked for).

### When Zed is not found

The three Zed rows are hidden. The menu looks as it does today.

## Left to the builder

- **Finding Zed:** wavesrv's PATH first, then `%LOCALAPPDATA%\Programs\Zed\bin\zed.exe`; on a Mac, `zed` on the login
  shell's PATH (wavesrv has it, `src-tauri/src/main.rs:223`), then Zed.app's CLI. The running arcterm's PATH may lack
  Zed's `bin` even when the user PATH has it, so the install folder is always checked. Look once and keep the answer,
  so the menu does not wait on it.
- **The path:** resolve the link as Show in Explorer does (`revealAgentPath`, `resolveCwd`, `locateAgentPath` in
  `frontend/app/view/agents/pathlinkroute.ts`). The agent's folder is its cwd from `resolveCwd`. A link that does not
  resolve shows the same "File not found" toast.
- **The calls:** `zed <folder> <file>:<line>` (no `:<line>` when the link has none); `zed <folder>`;
  `zed --diff <old temp file> <file>`. Arguments go to the process directly, never through a shell.
- **The old side:** a temp file under wavesrv's temp folder that keeps the file's extension, so Zed colors it. Old temp
  files are cleared when wavesrv starts.
- **Greyed Show change in Zed:** only a file outside any repository. If that check cannot finish before the menu
  opens, the row stays on and a click shows a "Not in a git repository" toast.
- **Breakaway refused** (`ErrBreakawayDenied`, when another app's job holds arcterm): a toast says Zed could not start
  outside arcterm.
- **On a Mac:** `detach_other.go` starts the process in a session of its own; check that Zed keeps running after
  arcterm quits.
- **Tests:** Go tests for finding Zed and for the arguments; a vitest for the menu rows as a pure function beside
  `pathlinkcontext.tsx`; a CDP scenario that right-clicks a Chat file link and shows the three rows (one place is enough: every place
  shares `PathLink`); a `- [ ]` line in
  `docs/hand-checks.md` for Zed actually opening (file at its line, folder, diff).
- **Run `94d91b70`** (the file window) is still building: build this in a worktree and merge after it lands.
- **`CHANGELOG.md`:** one line under Added, written for the user.
- **Measure Zed after the build** (answer 8): open one Zed project window through Open in Zed (language servers
  included) and log its RAM under RAM watch in `docs/open-issues.md`. If it is high, the window choice (answer 3) is
  reopened. Nothing new stays running in arcterm itself.

## Context

- Zed 1.32.0 is installed at `%LOCALAPPDATA%\Programs\Zed`. Its CLI (`bin\zed.exe`) supports `path:line:col`, `-e`
  (open window), `-a` (add to workspace), `-n` (new window), `-w` (wait) and `--diff OLD NEW` (two folders give one
  multi-diff view).
- Diff's ⋯ menu has **Open in editor**, which does nothing today: `diffpane.tsx:566` calls `openExternal` with a file
  path, and `open_external` (`src-tauri/src/commands.rs:52-63`) reads the drive letter as a scheme and refuses it. Not
  in this build's scope.
- wavesrv runs in the host's kill-on-close job (`src-tauri/src/main.rs:260-296`); everything it starts dies with
  arcterm unless it leaves the job with `StartDetached`.
- What Zed costs (measured 2026-12-14): `Zed.exe` 451 MB plus its crash handler 36 MB, with no language servers. A
  project window can start language servers (gopls, rust-analyzer, a TypeScript server for arcterm); Zed's
  `enable_language_server` setting turns them off. Not measured here.
