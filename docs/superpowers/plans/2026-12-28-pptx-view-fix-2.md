# View a .pptx inside arcterm: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-28-pptx-view-design.md`
**Setup:** `node scripts/worktree-junctions.mjs prepare && { [ -d frontend/node_modules/@aiden0z/pptx-renderer ] || npm install --no-save --no-package-lock --no-audit --no-fund --prefer-offline --prefix frontend @aiden0z/pptx-renderer@1.4.0; }`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs pptx-view file-window`

**What failed:** all 22 `pptx-view` steps passed. Four `file-window` steps failed, and the end review found one bug.

- `file-window` 12, 13 and 14: the scenario clicks Diff as soon as the file's name shows, but the window offers Diff only once
  git has answered for the file's folder. The click found no button. The window itself is right.
- `file-window` 19: it waits for `document.hidden`, which a Final can never see: `final-verify.mjs` sets `ARC_KEEP_PAGE_SHOWN`
  (since 2026-12-16), which keeps a minimized window's page shown.
- End review: an embedded object (an Excel sheet, an old equation) whose EMF or WMF preview does not draw leaves an empty box
  with no missing line. PowerPoint puts that preview in the `mc:Fallback` inside `graphicData`, which the library draws and
  `isLeftOut` skips.
- Found by the lead in that Final's log: 32 unhandled rejections, "The resource id … is invalid". `loadDeck` gives its abort
  signal to `fetch`; Tauri's http plugin keeps listening to it after the body is read, so closing or replacing a deck cancels
  requests the host has already dropped.

**What the lead did before this plan:** made the changes and ran the steps on temporary pages in headless Edge, the file window
over a stand-in host with real git answers. With the old `clickView`, 12 to 14 failed there exactly as in Final; with the new
one they pass. All 17 File tab steps pass, slide 10 carries the missing line, and a deck closed after or during its read leaves
no rejection. Step 19 has not run: only a real window can be minimized.

**For every worker:** simple and direct over clever; KISS, YAGNI, DRY. No CDP on the running app: Final is the only live pass.
Commit messages carry no attribution trailer.

### Task 1: The embedded object's missing line, the abort, and four steps of file-window
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/pptxdeck.ts`, `frontend/app/view/agents/pptxdeck.test.ts`, `scripts/cdp/fixtures/pptx/make-deck.py`, `scripts/cdp/fixtures/pptx/deck.pptx`, `scripts/cdp/scenarios-pptx-view.mjs`, `scripts/cdp/scenarios-file-window.mjs`

Goal: Final passes, from a commit that holds every file of the change.

1. Apply the ready patch, made on this branch's head (`d05f13034`) and already typechecked, linted and tested:
   `git apply %TEMP%/arc-reports/e6ec929f-b36a-4a29-8e8e-47b73032230b/fix-round-2.patch`.
   It changes exactly the 6 files on the Files line (`deck.pptx` is binary). Read its diff against the list below. If the patch
   is gone, write the change from that list.
   - `pptxdeck.ts`, `isLeftOut`: a `Fallback` is left out unless its `AlternateContent` sits in `graphicData`.
   - `pptxdeck.ts`, `fetchDeck`: `fetch` gets no signal. The body is read through
     `resp.body.pipeThrough(new TransformStream(), { signal })`, so an abort during the read cancels it, and one after it
     reaches nothing.
   - `pptxdeck.test.ts`: an abort during the read rejects with the abort's reason and cancels the body once, and `fetch` was
     given no signal.
   - `make-deck.py`, `deck.pptx`: slide 10 is an embedded sheet as PowerPoint writes one, with the unreadable EMF as its
     Fallback preview. The deck keeps 10 slides, so no count in the scenario changes; slide 6 keeps the plain picture.
   - `scenarios-pptx-view.mjs`: step `missing` also visits slide 10 and expects its line.
   - `scenarios-file-window.mjs`: `clickView` waits for the button before it clicks; step 19 asks the host whether the window is
     minimized (`plugin:window|is_minimized` with the window's label, from the main page, which has the grant).
2. Run `npx vitest run frontend/app/view/agents/pptxdeck.test.ts`, and `node --check` on both scenario files. Don't run
   `make-deck.py`: `deck.pptx` is in the patch.
3. Commit all 6 files with their paths in one command: `git commit -m "<message>" -- <the 6 paths>`. Then check the commit and
   not the tree: `git show --stat HEAD` lists 6 files, and `git status --short` prints nothing. Run `task check:ts` after the
   commit.

Steps in Final that show it: `pptx-view` `missing`; `file-window` steps 12, 13, 14 and 19.
