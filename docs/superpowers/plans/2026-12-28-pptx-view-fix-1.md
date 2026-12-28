# View a .pptx inside arcterm: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-28-pptx-view-design.md`
**Setup:** `node scripts/worktree-junctions.mjs prepare && { [ -d frontend/node_modules/@aiden0z/pptx-renderer ] || npm install --no-save --no-package-lock --no-audit --no-fund --prefer-offline --prefix frontend @aiden0z/pptx-renderer@1.4.0; }`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs pptx-view file-window`

**What failed:** `task check:ts`, and the end review's blocker. Task 3's worker ran `git add` on `pptxframe.tsx` alone, so the
other 12 files of its task never landed: `pptxframe.tsx` imports `FileSkeleton` and `OsAppButtons`, which
`filestatemessage.tsx` does not export, and nothing mounts `PptxFrame`.

**What the lead did before this plan:** put the lost edits back from the worker's transcript, and ran the `pptx-view` steps
of the File tab (`loading` to `reasons`) against the real `PptxFrame` on a temporary page in headless Edge. The view needed no
change. Three steps of the scenario did:

- `follow` read the count one render too early (still slide 5's), so its wait for Page Up could never end; and one Page Down
  does not pass a slide taller than the pane.
- `select` centred slide 1, which at the File tab's default width puts the title above the pane.
- `slide-error` wanted two other drawn slides, where only two slides in all are near the end at that width.

With them fixed, all 17 steps passed at three pane sizes. The Code, file window and `memory` steps have not run: Final is
their first run.

**For every worker:** simple and direct over clever; KISS, YAGNI, DRY. No CDP on the running app: Final is the only live pass.
Commit messages carry no attribution trailer.

### Task 1: The view's mounts, and three steps of its scenario
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/filestatemessage.tsx`, `frontend/app/view/agents/filetabload.ts`, `frontend/app/view/agents/filetabload.test.ts`, `frontend/app/view/agents/filetab.tsx`, `frontend/app/view/filewindow/filewindowapp.tsx`, `frontend/app/view/code/codeclassify.ts`, `frontend/app/view/code/codeclassify.test.ts`, `frontend/app/view/code/codestore.ts`, `frontend/app/view/code/codeviewer.tsx`, `frontend/app/view/code/codesidepane.tsx`, `frontend/app/view/code/codepeekstore.ts`, `frontend/tauri/filewindowimports.test.ts`, `scripts/cdp/scenarios-pptx-view.mjs`

Goal: a `.pptx` shows its slides in the File tab, the file window, Code and Code's side column, from a commit that holds every
file of the change.

1. Apply the ready patch, made on this branch's head (`a08dca4c2`) and already typechecked, linted and tested:
   `git apply %TEMP%/arc-reports/e6ec929f-b36a-4a29-8e8e-47b73032230b/fix-round-1.patch`.
   It changes exactly the 13 files on the Files line (161 lines added, 64 removed). Read its diff against the list below. If
   the patch is gone, write the change from that list.
   - `codeclassify.ts`: class `pptx` for the `.pptx` and `.ppsx` MIME types at any size; `.ppt` stays `binary`.
   - `filetabload.ts`, `codestore.ts`: `PanelFile` and `CodeFile` gain `{ kind: "pptx"; size; modtime }`, and `panelKey` covers it.
     `codepeekstore.ts`: only its comment; the peek still shows a deck as a binary file.
   - `filestatemessage.tsx` exports `FileSkeleton` (taken from the two copies in `filetab.tsx` and `filewindowapp.tsx`) and
     `OsAppButtons` (Open and Show in Explorer), and uses the second itself.
   - `filetab.tsx`, `filewindowapp.tsx`: `PptxFrame` with `data-file-pptx`, and no view switch for a deck. `codeviewer.tsx`:
     `data-code-pptx`. `codesidepane.tsx`: `data-code-side-pptx`, `stampOf` covers a deck, no modes for one.
   - Tests: a deck's class in `codeclassify.test.ts`, its key in `filetabload.test.ts`, and `@aiden0z/`, `echarts` and `jszip`
     forbidden as static imports in `filewindowimports.test.ts`.
   - `scenarios-pptx-view.mjs`: the three steps above; `missing` and `hidden` scroll their line into view for the shot; the
     What's new picture is taken at 75%, where the whole slide fits.
2. Run `npx vitest run frontend/app/view/code/codeclassify.test.ts frontend/app/view/agents/filetabload.test.ts frontend/tauri/filewindowimports.test.ts frontend/app/view/agents/pptxdeck.test.ts frontend/app/view/agents/pptxmodel.test.ts`
   and `node --check scripts/cdp/scenarios-pptx-view.mjs`.
3. Commit all 13 files with their paths in one command: `git commit -m "<message>" -- <the 13 paths>`. Then check the commit
   and not the tree: `git show --stat HEAD` lists 13 files, and `git status --short` prints nothing. Run `task check:ts` after
   the commit.

Steps in Final that show it: `pptx-view` `loading`, `file-tab`, `no-switch`, `follow`, `near`, `zoom`, `resize`, `missing`,
`hidden`, `links`, `select`, `slide-error`, `changed`, `shorter`, `broken-on-screen`, `broken-at-open`, `reasons`, `code`,
`code-failed`, `code-side`, `code-side-failed`, `memory`; `file-window` step 7.
