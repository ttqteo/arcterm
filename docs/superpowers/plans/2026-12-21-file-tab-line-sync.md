# The File tab's Source and Diff keep the reader's line

**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs file-tab-md-diff agent-rail-tabs`

**Goal:** in the agent panel's File tab, switching a file between Diff and Source opens the other view at the line the
reader was on, instead of at the top (the first time) or wherever that view was last left. Today each view keeps only
its own scroll offset in pixels (`frontend/app/view/agents/filescroll.ts`), and a pixel of the Diff is not a pixel of
the Source: the Diff has removed lines and folded runs the Source has not.

**Architecture:** each view also records the file line at the top of its viewport, and which view recorded it, beside
the pixel offset it already saves. A view that mounts after another view recorded a line opens at that line; a view
that recorded the newest line itself goes back to its own pixel offset, as today. The line is a line of the working
copy, the text Source shows: the Monaco Diff reads it from its modified editor, whose text is the working copy (or HEAD
when they match), and the rendered markdown Diff reads it from the `after.start` of the part rows it draws. The logic
is pure functions in `filescroll.ts` and `mddiff.ts` with tests; the three views call them.

**Base:** this plan runs after the rendered markdown Diff (`docs/superpowers/plans/2026-12-21-md-rendered-diff.md`)
landed: `frontend/app/view/agents/filetabmddiff.tsx`, `mddiff.ts` and the `file-tab-md-diff` scenario exist. Read
those files as they are; where this plan describes them from that plan and the code differs, follow the code.

**Decisions:**

1. Preview is left out: it keeps its own pixel offset and records no line. Switching Diff → Preview → Source still
   opens Source at the Diff's line, since Preview writes nothing over it.
2. A line inside a folded run of the rendered Diff opens that fold, so the reader sees the same text they left.
3. A line the Diff cannot show (a removed part has no line of the new text; Monaco may hide a line in an unchanged
   region) lands on the nearest row above it.
4. A file opened from a `file:line` link starts at that line as today: it is a fresh `FileRef`, so it has no saved
   line yet.

### Task 1: A view's top line, saved and restored
**Depends on:** none
**Files:** `frontend/app/view/agents/filescroll.ts`, `frontend/app/view/agents/filescroll.test.ts`, `frontend/app/view/agents/mddiff.ts`, `frontend/app/view/agents/mddiff.test.ts`

**Step 1: Write the failing tests.** Append to `frontend/app/view/agents/filescroll.test.ts` (extend its import with
`lineAt`, `saveTopLine`, `startPlace`, `topFor`):

```ts
describe("the reader's line across views", () => {
    it("opens a view at the line another view was left on", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "source", 300);
        saveScroll(ref, "diff", 900);
        saveTopLine(ref, "diff", 120);
        expect(startPlace(ref, "source")).toEqual({ kind: "line", line: 120 });
    });

    it("goes back to its own offset when it recorded the newest line itself", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "diff", 900);
        saveTopLine(ref, "diff", 120);
        expect(startPlace(ref, "diff")).toEqual({ kind: "top", top: 900 });
    });

    it("has no place for a view of a file nothing scrolled yet", () => {
        expect(startPlace({ abs: "/repo/a.md", root: "/repo" }, "source")).toBeUndefined();
    });

    it("reads the line of the last row at or above the top", () => {
        const marks = [
            { top: 16, line: 1 },
            { top: 60, line: 3 },
            { top: 140, line: 8 },
        ];
        expect(lineAt(marks, 0)).toBe(1);
        expect(lineAt(marks, 60)).toBe(3);
        expect(lineAt(marks, 100)).toBe(3);
        expect(lineAt(marks, 500)).toBe(8);
        expect(lineAt([], 40)).toBeUndefined();
    });

    it("scrolls to the row holding a line, or the nearest row above it", () => {
        const marks = [
            { top: 16, line: 1 },
            { top: 60, line: 3 },
            { top: 140, line: 8 },
        ];
        expect(topFor(marks, 3)).toBe(60);
        expect(topFor(marks, 5)).toBe(60);
        expect(topFor(marks, 99)).toBe(140);
        expect(lineAt(marks, topFor(marks, 8))).toBe(8);
        expect(topFor([], 4)).toBe(0);
    });
});
```

Append to `frontend/app/view/agents/mddiff.test.ts` (extend its import with `foldHolding`):

```ts
describe("the fold that holds a line", () => {
    it("names the fold whose unchanged run spans the line, blank lines between its parts included", () => {
        const doc = (changed: string) =>
            ["# Top", changed, ...Array.from({ length: 8 }, (_, i) => `Para ${i}.`), "End."].join("\n\n") + "\n";
        const rows = diffRows(diffParts(mdParts(doc("Old words here.")), mdParts(doc("New words there."))));
        const fold = rows.find((r) => r.kind === "fold");
        expect(fold).toBeDefined();
        const id = fold!.kind === "fold" ? fold!.id : -1;
        const para3 = mdParts(doc("New words there.")).find((p) => p.source === "Para 3.")!;
        expect(foldHolding(rows, para3.start)).toBe(id);
        expect(foldHolding(rows, para3.start + 1)).toBe(id);
        expect(foldHolding(rows, 1)).toBeUndefined();
    });
});
```

**Step 2:** `npx vitest run frontend/app/view/agents/filescroll.test.ts frontend/app/view/agents/mddiff.test.ts`.
Expected: FAIL, the new names are not exported.

**Step 3: Write the code.** In `frontend/app/view/agents/filescroll.ts`, after `saveScroll`, add:

```ts
// The file line at the top of the view the reader scrolled last, and which view that was. A line of the working copy,
// the text Source shows; the Diff reads it off its new side. A view mounting after another view scrolled opens at
// that line, since a pixel of one view is not a pixel of the other (the Diff has removed lines and folds).
const tops = new WeakMap<FileRef, { view: FileView; line: number }>();

export function saveTopLine(ref: FileRef, view: FileView, line: number): void {
    tops.set(ref, { view, line });
}

export type StartPlace = { kind: "top"; top: number } | { kind: "line"; line: number };

export function startPlace(ref: FileRef, view: FileView): StartPlace | undefined {
    const t = tops.get(ref);
    if (t != null && t.view !== view) {
        return { kind: "line", line: t.line };
    }
    const top = savedScroll(ref, view);
    return top == null ? undefined : { kind: "top", top };
}

// A drawn row of a view that is not a code editor (the rendered markdown Diff): where it starts in the scroller's
// content, and the file line it starts at. Sorted by top.
export interface LineMark {
    top: number;
    line: number;
}

export function lineAt(marks: LineMark[], scrollTop: number): number | undefined {
    let line = marks[0]?.line;
    for (const m of marks) {
        if (m.top > scrollTop + 1) {
            break;
        }
        line = m.line;
    }
    return line;
}

export function topFor(marks: LineMark[], line: number): number {
    let top = 0;
    for (const m of marks) {
        if (m.line > line) {
            break;
        }
        top = m.top;
    }
    return top;
}
```

Update the file's header comment: it now keeps each view's offset and the line the reader was on.

In `frontend/app/view/agents/mddiff.ts`, after `diffRows`, add:

```ts
// the fold whose unchanged run spans a line of the new text, so a place restored inside it opens it first
export function foldHolding(rows: DiffRow[], line: number): number | undefined {
    for (const r of rows) {
        if (r.kind === "fold" && line >= r.changes[0].after!.start && line <= r.changes[r.changes.length - 1].after!.end) {
            return r.id;
        }
    }
    return undefined;
}
```

**Step 4:** the Step 2 command. Expected: PASS.

**Step 5:** `npx eslint` and `npx prettier --check` on the four files. Expected: clean.

**Step 6: Commit**

```bash
git commit -m "feat(filetab): each view records the file line at its top, for the other view to open at" -- frontend/app/view/agents/filescroll.ts frontend/app/view/agents/filescroll.test.ts frontend/app/view/agents/mddiff.ts frontend/app/view/agents/mddiff.test.ts
```

### Task 2: Source and the line Diff open at each other's line
**Depends on:** Task 1 (uses saveTopLine and startPlace from filescroll.ts)
**Files:** `frontend/app/view/agents/filetab.tsx`, `frontend/app/view/agents/filetabdiff.tsx`

Shown by scenario `file-tab-md-diff` step M7 (Source opened at the Diff's line). The Monaco Diff of a non-markdown file
has no fixture long enough to scroll: Task 4 adds its hand-check line.

**Step 1: Source.** In `frontend/app/view/agents/filetab.tsx`, the `MonacoCodeEditor`'s `onMount` (the one keyed
`line == null ? ref.abs : …`, around line 463):

- Replace `const place = followingRef.current ? undefined : savedScroll(ref, view);` with
  `const start = followingRef.current ? undefined : startPlace(ref, view);`.
- In the `onDidScrollChange` handler, inside the `height > 0 && refNow.current != null` branch, after `saveScroll`,
  add: `const first = editor.getVisibleRanges()[0];` and, only when `first != null`,
  `saveTopLine(refNow.current, view, first.startLineNumber);`. With no visible range yet (the editor not laid out),
  save nothing: a fallback line 1 would overwrite the other view's line and send the reader to the top.
- Replace `if (place != null) { editor.setScrollTop(place); }` with: when `start?.kind === "top"`,
  `editor.setScrollTop(start.top)`; when `start?.kind === "line"`, `editor.setScrollTop(editor.getTopForLineNumber(start.line))`.
- The `if (place == null) { revealLineInCenter… }` test becomes `if (start == null)`.
- Import `saveTopLine` and `startPlace` from `./filescroll`; drop `savedScroll` from the import if nothing else in the
  file uses it (grep first).

**Step 2: The line Diff.** In `frontend/app/view/agents/filetabdiff.tsx`, the `MonacoDiffViewer`'s `onMount`:

- `const place = savedScroll(fileRef, "diff");` becomes `const start = startPlace(fileRef, "diff");`, and `restore`
  becomes a function that sets `ed.setScrollTop(start.top)` for `kind === "top"` and
  `ed.setScrollTop(ed.getTopForLineNumber(start.line))` for `kind === "line"`, and does nothing without a `start`. It
  still runs once at mount and once more on the first `onDidUpdateDiff`, as today (the folds and removed lines change
  the heights under the first restore).
- In the `onDidScrollChange` handler, after `saveScroll`, add `const first = ed.getVisibleRanges()[0];` and, only
  when `first != null`, `saveTopLine(refNow.current, "diff", first.startLineNumber);` (`ed` is the modified editor: its
  line numbers are the working copy's). No visible range yet: save nothing, as in Step 1.
- Fix the imports the same way as Step 1.

**Step 3:** `npx eslint` and `npx prettier --check` on the two files, then `task check:ts` (in the background in a run
worktree). Expected: clean.

**Step 4: Commit**

```bash
git commit -m "feat(filetab): Source and the line Diff open at the line the other was left on" -- frontend/app/view/agents/filetab.tsx frontend/app/view/agents/filetabdiff.tsx
```

### Task 3: The rendered markdown Diff reads and restores the line
**Depends on:** Task 1 (uses saveTopLine, startPlace, lineAt, topFor and foldHolding)
**Files:** `frontend/app/view/agents/filetabmddiff.tsx`

Shown by scenario `file-tab-md-diff` step M7 (Diff reopened at Source's line, its fold opened).

**Step 1: Mark the rows.** In `frontend/app/view/agents/filetabmddiff.tsx`, every drawn row that has a line of the new
text carries it as `data-md-line`:

- a part row whose change has `after` (`same`, `added`, `modified`): `data-md-line={change.after.start}`; for a
  `modified` change drawn as two rows (no safe word marks), only the added row carries it;
- a fold row that is not opened: `data-md-line={row.changes[0].after!.start}`;
- a `removed` row and the new-file or deleted-file single row carry none.

`PartRow` takes an optional `line?: number` prop for this.

**Step 2: The marks.** In the same file, a helper outside the component:

```ts
// where each row with a line starts in the scroller's content, top to bottom
function marksOf(scroller: HTMLElement): LineMark[] {
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
    return [...scroller.querySelectorAll<HTMLElement>("[data-md-line]")].map((el) => ({
        top: el.getBoundingClientRect().top - base,
        line: Number(el.dataset.mdLine),
    }));
}
```

**Step 3: Record the line.** In the scroller's `onScroll`, inside the branch that calls `saveScroll` (client height
above 0), add: `const line = lineAt(marksOf(e.currentTarget), e.currentTarget.scrollTop);` and, when it is not
undefined, `saveTopLine(refNow.current, "diff", line)`.

**Step 4: Restore it.** Replace the `useLayoutEffect` on `[abs]` that sets `scrollTop` from `savedScroll(fileRef, "diff")`:

- `const start = startPlace(fileRef, "diff")`. `kind === "top"`: set `scrollTop` to `start.top`, as today.
- `kind === "line"`: `const fold = foldHolding(rows, start.line)`. When it names a fold not in `opened`, store both in
  a ref, `pending.current = { line: start.line, fold }`, and `setOpened((s) => new Set(s).add(fold))`; otherwise set
  `scrollTop` to `topFor(marksOf(scroller), start.line)` at once.
- A second `useLayoutEffect` on `[opened]`, declared after the restore effect: it acts only when `pending.current` is
  set, the scroller is there and `opened.has(pending.current.fold)`; then it sets `scrollTop` to
  `topFor(marksOf(scroller), pending.current.line)` and clears the ref. The fold check is required: both layout effects
  run in the mount commit, in order, so this effect runs right after the restore with `opened` still empty; without the
  check it would scroll by the marks of the shut fold (landing on the fold row) and clear the ref, and nothing would
  scroll again once the fold opened.
- The effect that resets `opened` to an empty set on `[before, after]` must skip the mount: keep the last
  `before`/`after` in a ref and reset only when either changed. This is required, not conditional: that effect is
  passive, so on mount its updater queues after the restore's add and would close the fold again.

**Step 5:** `npx eslint` and `npx prettier --check` on the file, then `task check:ts` (in the background in a run
worktree). Expected: clean.

**Step 6: Commit**

```bash
git commit -m "feat(filetab): the rendered markdown Diff keeps the reader's line across Source and back" -- frontend/app/view/agents/filetabmddiff.tsx
```

### Task 4: The M7 scenario step, the changelog and the hand check
**Depends on:** Task 2 (M7 checks Source opens at the Diff's line), Task 3 (M7 checks the data-md-line rows and the reopened fold)
**Files:** `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

**Step 1: A longer notes.md.** In `railTabsFixture`'s `md` branch (`scripts/cdp/scenarios.mjs`), BEFORE and AFTER both
get 60 paragraphs `Log 1.` … `Log 60.`, each its own paragraph (blank line between), inserted between the `## Data`
heading and its table, the same in both texts. They join the unchanged run already folded there (`Filler two.` to
`## Data`), so there is still one Data fold, the table still shows as context of the removed last line, and M1 and M2
keep passing unchanged. Run them in your head against the new text: if M2 checks that no fold is left after its click, it
still holds, since there is one fold.

**Step 2: Step M7** in `fileTabMdDiff.assert`, after M6 (M5 and M6 already exist: gone.md and a.txt), recorded with
`rec` and a `h.shot` like the others (`cdp-shots/file-tab-md-diff-m7-source.png`, `…-m7-diff.png`). After M6 the panel
shows a.txt, so start over on notes.md:

1. `mdDiffOpen("notes.md")`, `polishWaitFor` `!!${MD_DIFF}`, then click `MD_DIFF_DATA_FOLD` and `polishWaitFor` that
   `Log 40.` is in `MD_DIFF_TEXT` (a fresh open has every fold shut, as in M2).
2. In the aside, find the `[data-md-diff]` scroller and the row holding `Log 40.`; set the scroller's `scrollTop` to
   the row's top within the scroller's content (`row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
   + scroller.scrollTop`), and wait two animation frames so its `onScroll` ran.
3. Click `[data-file-view="source"]` in the aside and `polishWaitFor` its `.monaco-editor .view-lines`. Read the
   `.view-lines` text with `.replace(/\u00a0/g, " ")` first (Monaco draws spaces as NBSP; see the same replace near
   `scenarios.mjs:13410`). Pass when that text holds `Log 40.` and does not hold `# Notes` (the file's first line).
   Shot of the panel.
4. Click `[data-file-view="diff"]` and `polishWaitFor` the `[data-md-diff]` scroller. Pass when no
   `[data-md-diff-fold]` holds the `Log` run any more (the fold was opened) and the `Log 40.` row's rect lies inside
   the scroller's rect with 2 px of slack on each edge (after `scrollTop` rounds, the row's top can sit a sub-pixel
   above the scroller's). Shot.

**Step 3:** `node --check scripts/cdp/scenarios.mjs`. Expected: no output. Do not run prettier on it.

**Step 4: CHANGELOG.** Under `## Unreleased` → `### Changed`:

```markdown
- File tab: switching a file between Diff and Source keeps your place. The other view opens at the line you were
  reading, instead of at the top.
```

**Step 5: Hand check.** In `docs/hand-checks.md`, under today's date (add the heading if missing), a `- [ ]` line:
"(arcterm) **Source and the line Diff open at each other's line**: open a long code file whose change sits far down in
the File tab, scroll its Diff to the change, switch to Source (it shows the same lines), scroll Source a screen further,
switch back to Diff (it shows those lines). `filetab.tsx`, `filetabdiff.tsx`; no fixture is long enough to scroll."

**Step 6: Commit**

```bash
git commit -m "test(cdp): file-tab-md-diff checks Source and Diff keep the reader's line" -- scripts/cdp/scenarios.mjs CHANGELOG.md docs/hand-checks.md
```
