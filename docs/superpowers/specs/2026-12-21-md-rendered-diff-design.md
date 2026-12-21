# The File tab's Diff of a markdown file, rendered

**Prototype:** `.superpowers/design/md-file-readable/project/FileDiff.dc.html` (one board, the picked option C)

## Why

The File tab's Diff draws every file in Monaco: 12px mono, two line-number columns, soft-wrapped lines. For a
markdown file of long prose (a preregistration, a plan, a report) that reads as a wall of mono text in which a changed
sentence is hard to find, and the markup (`**`, `` ` ``, `|`) sits among the words. The person picked "C, open the
rendered one directly": a markdown file's Diff shows the document as Preview draws it, with the change marked on it.

## What the person sees

A `.md` / `.markdown` file's Diff view in the agent panel's File tab (`currentFileView` returns `"diff"`) draws:

- The same "Committed in <hash>" line above it as today, when the working copy matches HEAD.
- The document rendered as Preview renders it (`Markdown`, sans 14px, `markdown-doc markdown-rail`, the same gutter),
  one top-level block at a time: a heading, a paragraph, a list item (nested items stay inside it), a blockquote, a
  table, a code block.
- **An added block:** its rendered body on the added tint with the 3px added edge (`diff-line-added`).
- **A removed block:** its rendered body on the removed tint with the removed edge (`diff-line-removed`), its text struck
  through in the mid ink.
- **A modified block** (a block of the same kind sharing at least 60% of its words with the old one): the new block
  rendered once, with the inserted words on the added tint (`<ins>`) and the deleted words struck on the removed tint
  (`<del>`), as Doc review's Changes tab tints words (`INSERTED`, `DELETED` in `prosetokens.tsx`), and the added edge at
  its left. Markup that changed (a `**` added, a link's target) is not marked; the words are.
- **A modified block whose words cannot be marked safely** (a code block, raw HTML, a table whose rows changed, or a
  marked source that no longer parses as the same kind of block): the old block drawn removed, then the new block
  drawn added.
- **Unchanged blocks:** one on each side of a change is drawn plain; a longer run is one button
  "N unchanged lines" (N counts the file lines it spans), followed by ": <first heading> to <last heading>" when the run
  holds headings (": <heading>" for one). A click draws the run in place.
- **A new file:** the whole document rendered once with the added edge and no tint (Doc review's rule for a new file).
- **A deleted file:** the whole old document rendered once as removed.

Every other file keeps the Monaco diff. The Diff surface and the file window keep the Monaco diff for markdown too:
the line diff is one ⋯ → "Open in Diff, with the agent's other changes" away.

The ⋯ menu drops "Wrap long lines" for this view (prose always wraps). The scroll place is kept per file as the Monaco
diff keeps it (`filescroll.ts`, view `"diff"`). Mod+F in this view does nothing new (Monaco's find was the Diff's; the
Preview's find bar is out of scope).

## How

- `mdparts.ts` (pure): a markdown text into its top-level parts with their file lines, parsed with `remark-parse` +
  `remark-gfm` (the parser react-markdown already uses), the frontmatter split off first as Preview does
  (`splitFrontmatter`, `bodyOffset`). A list is split into its items.
- `mddiff.ts` (pure): the two part lists aligned by `prosediff.ts`'s `align` / `interleave` (exported for it): equal
  parts pair first, then, between two equal ones, removed and added parts of the same kind pair as modified when their
  word bags' Dice score is at least `MODIFY_SIMILARITY` (0.6). Then the rows: changes, context, folds.
- `mdwords.ts` (pure): a modified part's new source with `<ins>`/`<del>` around changed words, or null when that is not
  safe. `rehype-raw` already turns them into elements and `rehype-sanitize`'s default schema keeps `ins` and `del`.
- `filetabmddiff.tsx`: draws the rows; `filetabdiff.tsx` picks it for a markdown path.

Out of scope: comments on the rendered diff (the comment tray stays as it is), the Diff surface, the file window,
side-by-side, a toggle back to the line diff inside the File tab.
