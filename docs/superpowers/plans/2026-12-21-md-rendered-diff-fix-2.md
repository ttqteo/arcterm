# The File tab's Diff of a markdown file, rendered: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-21-md-rendered-diff-design.md`

The run passed its Final; this round fixes one defect the plan review named and the lead checked in the tree, plus a
small look fix in the same view. The plan this fixes is `docs/superpowers/plans/2026-12-21-md-rendered-diff.md`; its
decisions and DOM contract stand. The dag keeps its Verify, Check and Final.

1. **An unchanged strikethrough reads as deleted.** `frontend/tailwindsetup.css` styles `[data-md-diff] del` (and
   `[data-md-diff] ins`) as the diff's word marks. But `Markdown` renders GFM `~~text~~` as `<del>` too
   (`frontend/app/element/markdown.tsx` uses `remarkGfm`), so the author's own strikethrough in a `same` or `added` part,
   or the author's raw `<ins>`, gets the removed (inserted) tint and reads as a change. The marks `markWords` writes only
   ever sit in a `modified` part (`filetabmddiff.tsx`), so the rules belong there.
2. **A changed frontmatter has a 28px empty band.** `fm()` in `filetabmddiff.tsx` draws `FrontmatterCard`, whose `<dl>`
   carries `mb-7` (`frontend/app/view/code/frontmattercard.tsx`): in Preview that spaces the card from the body, but in a
   part row it is an empty tinted band under the card. The whole-document header (`whole()`) keeps it: there the body
   follows.

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; never
hand-edit a generated file; run no CDP and no app (the Final is the live pass); no attribution trailer in the commit
message.

### Task 1: Only a modified part's marks are tinted, and a frontmatter part has no empty band
**Depends on:** none
**Files:** `frontend/tailwindsetup.css`, `frontend/app/view/agents/filetabmddiff.tsx`, `scripts/cdp/scenarios.mjs`

**Step 1: The CSS.** In `frontend/tailwindsetup.css`'s rendered-diff block, scope the word-mark rules to a modified
part: `[data-md-diff] ins` → `[data-md-diff-part="modified"] ins`, `[data-md-diff] del` (both rules, keeping
`.md-diff-removed .content` in the first selector list as it is) → `[data-md-diff-part="modified"] del`, and
`[data-md-diff] del + ins` → `[data-md-diff-part="modified"] del + ins`. Extend the block's comment by one sentence: the
marks only sit in a modified part, and outside one a `<del>` is the author's own `~~strike~~`, drawn as Preview draws it.
A removed part keeps its struck text through `.md-diff-removed .content`.

**Step 2: The frontmatter part.** In `filetabmddiff.tsx`, `fm()` wraps the card in `<div className="[&>dl]:mb-0">`, with
a short comment (the card's bottom margin spaces it from the body in Preview; a part has no body under it). `whole()`'s
`header` card is unchanged.

**Step 3: The scenario shows 1.** In `scripts/cdp/scenarios.mjs`:

- In both `MD_NOTES_BEFORE` and `MD_NOTES_AFTER`, change `"Filler one."` to `"Filler one, ~~struck~~ by its author."`
  (same line count on both sides, so the rows, the fold labels and M1 to M6 are unchanged; it stays the one context part
  shown before the `Data` fold). Update the comment above `MD_NOTES_BEFORE` that lists the rows if it names the text.
- Add a step right after M2, named
  `M2b. the author's own ~~struck~~ in an unchanged part is a del with no removed tint, while the marked cat has it`.
  Probe (with `settle`, as M1 does), in the aside's `[data-md-diff]`: `own` = the `del` whose text is `struck` sits in a
  `[data-md-diff-part="same"]` row; `untinted` = its `getComputedStyle(...).backgroundColor` is `"rgba(0, 0, 0, 0)"`;
  `marked` = the `del` holding `cat` has a `backgroundColor` that is not `"rgba(0, 0, 0, 0)"`. Pass when all three hold;
  the detail is the probe.

**Step 4.** `npx vitest run frontend/app/view/agents/` (expected: PASS), `node --check scripts/cdp/scenarios.mjs`
(expected: no output), `npx prettier --check frontend/app/view/agents/filetabmddiff.tsx` and
`npx eslint frontend/app/view/agents/filetabmddiff.tsx` (expected: clean).

**Step 5: Commit** the three files by pathspec:
`fix(filetab): only a modified part's word marks are tinted in the rendered diff, and a frontmatter part has no empty band`.
No CHANGELOG line: the feature's own line, not yet released, covers it.
