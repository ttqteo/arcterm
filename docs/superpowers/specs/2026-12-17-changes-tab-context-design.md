# The rail's Changes tab shows a file's unmodified lines, both line numbers and the file's colours

2026-12-17. The person compared arcterm's diff with Claude Desktop's "Changes" pane and asked for the same. The output card
in Chat, the other half of that ask, is `chatturnfiles.tsx` (2026-12-16-chat-calm-work-design.md, section 6).

## What it does

- **Folds.** Between two changes, above the first and below the last, a bar reads "41 unmodified lines" with the function git
  names. It takes the place of the `⋯` label row. A click opens 20 lines at each end; a fold with one end at a change
  (the file's start or end) opens 40 there. With 60 or fewer left, it opens all of them. Below the last change the bar reads
  "Rest of the file" until the file is read: the patch does not say how long the file is.
- **Two numbers.** A card 460px wide or more has the old side's line number in a column of its own. A narrower one keeps one
  column: the new number, and a removed line's old one. A new file has one column at any width.
- **Colours by file type.** A hunk is coloured by the file's grammar (`highlight.ts highlightRows`, from the extension), each
  side as one text. In markdown only what the grammar names is coloured. An unknown type keeps the old line pass.

## How

- `railfolds.ts` (pure) finds the folds in the hunks and puts opened lines into the hunk beside them. The hunks keep their
  number and order, so the change counter, comments and drags work on opened lines unchanged. A step to a change lands on
  the change, past the lines opened over it (`lead`, `data-changes-hunk-start`).
- The first click in a file reads its new side: the file on disk, or the source's end commit. This is a second read beside
  `loadChangesPatch`; it replaces "the rail reads no full file text" in 2026-12-15-rail-changes-enhance-design.md, and only
  on a click. No server change.
- Read text that does not match the patch (the agent edited the file since) opens nothing: the bar says so and the patch is
  read again. A change to the file folds its lines again.

## Not in it

- Undo of a file or a change. It needs its own design: it must refuse when the text has changed since.
