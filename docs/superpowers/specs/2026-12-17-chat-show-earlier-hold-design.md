# Show earlier keeps the reader's place with a Worked stretch open

Initiative `effort:9e12d56c` chunk 9. With a Worked stretch open in or below the turn that heads the view, pressing Show
earlier moved the view up by the stretch's height. This spec gives the measurements, the cause and the decisions. The fold
itself does not change (`2026-12-16-chat-calm-work-design.md`, and its follow-ups
`2026-12-16-chat-fold-follow-ups-design.md`, still hold).

## Measured

The real `ChatConversation`, mounted on a page of its own in headless Chrome over a fixture like chat-switch-back's (turns
of 28 tool calls), with no app and no CDP. The numbers are the px the turn that headed the view moved by, from before the
press to after everything settled. Its top reads 57.5 px before the press, as in the app's own chat-switch-back step 4.

| Press | HEAD | stable keys | and held by the row |
|---|---|---|---|
| no stretch open | -0.1 | -0.1 | -0.1 |
| only the Worked line open | -0.1 | -0.1 | -0.1 |
| the stretch open in the heading turn (5 or 10 turns loaded) | **1,132.9** | -0.1 | -0.1 |
| the stretch open in the turn below it | **1,132.9** | -0.1 | -0.1 |
| the stretch still springing open at the press | **89.9** | **-887.1** | -0.1 |
| a turn lands at the end while the lines are read | **-472.1** | **-494.1** | -0.1 |
| the reader scrolls 300 px while the lines are read | **pulled back by 300** | **pulled back by 300** | stays where they scrolled |

1,132.9 px is the stretch's height open (1,158.4) less its line alone (25.9). "Stable keys" is decisions 1 and
2 without 3. The two rows about the press on an opening stretch and the landing turn depend on when the lines arrive (300 ms
here), so their size is an example, not a constant.

### Was it there before run 7d966e4f?

Yes, and worse. On `cce659aab^` the same press held nothing: no scroll was written, and the view moved by everything that
was loaded, 2,663.9 px for 5 turns, with or without a stretch open. That run's `cce659aab` added the hold, and its
`5e5f24d7b` made it exact with no stretch open. The move by a stretch's height is what was left: it reads 1,132.9 px at
`5e5f24d7b` (where the stretch also closed), at `d4302db4c` (where it stays open) and on HEAD.

## Cause

1. **React names a row by its raw key.** A load of whole turns in front gives every raw key to another entry of the same
   kind. `opened` is kept by `stableKey`, so the stretch still reads open, but in another element: its box mounts again
   there and springs open from nothing (`springReveal`). The layout effect that holds the scroll runs in that commit and
   reads `scrollHeight` with the stretch at its line's height, so it scrolls too little by the rest. The folds do not do
   this, because they draw at once in a render where `keyOffset` moved (`still`); a stretch's box has no such rule.
2. **A stretch's own rows are keyed by `work.startIndex + row.start`,** which moves with a load too. With only cause 1
   fixed the rows mount again inside the kept box, and the view still moves by -27.1 px.
3. **The hold measures the whole page, from the moment of the press.** Anything that changes height anywhere between the
   press and the lines landing is taken for height put in front: a turn that ends, a stretch still opening. And the scroll
   it starts from is the one at the press, so a scroll made meanwhile is undone. The automatic load starts 600 px before
   the top, while the reader is scrolling, so it meets this more than the press does.

## Decisions

1. **What Chat draws for an item is keyed, for React, by its `stableKey`**: the row, its parts, the line and the step list
   of a fold, and the rows drawn beside it (the judge's line, a judge round's line, study's two rows, the initiative
   cards). Same element, same item, across a load: nothing mounts again, nothing springs, and what a row keeps inside
   itself (a tool row opened in a stretch) stays. This is the fix of the cause; holding by the row alone would keep the
   place and still show the reader's open stretch fold and open again under their eyes.
2. **A stretch's rows are named by their place in the stretch** (`row.start`), for their React key and for the rows and
   runs the reader opened in it. `StepList` belongs to one stretch, so the place is enough.
3. **The scroll is held by the rows in view, not by the page's height.** At the press, the drawn rows from the head of the
   view down to its foot are noted with their tops. After the load, the first of them still on the page and drawn is put
   back at its top. The note is taken again at each scroll while the lines are read, so it starts from where the reader is.
   When none of them is left (the whole view was inside one turn the window had cut, which the load merges into a whole
   turn), the old rule by the page's height stands.
4. **`data-chat-item` stays the raw key.** The quote jump, the pinned prompt, the unread count, study and the scenarios look
   a row up by it, and every row draws again when `keyOffset` moves, so it is always the current one. The comparisons made
   by raw key between two renders (arrivals, kept elements) stay as they are, guarded by `keyOffset`.
5. **An element kept from an earlier render is not reused in a render whose `keyOffset` is another.** The parts inside it
   carry React keys named at the old offset. Nothing is lost: the raw keys did not match there before either.
6. **Chat-switch-back's fixture grows from 90 to 100 turns.** Step 7 needs a load of its own after step 6. Every step
   counts from the end, so steps 1 to 5 test what they tested; step 6's press now loads 10 whole turns, which fails on
   HEAD by the same 1,132.8 px, and step 7's press is the one that reaches the start of the file.

## Out of scope

- **The stretch inside the turn the window starts in the middle of closes when the load brings the rest of that turn.** The
  item then starts at another entry and has another name. The turns below it hold (0.3 px). It did so before; naming a
  stretch by its own first entry would fix it.
- Other state still named by the raw key across a load: a relayed judge card the reader opened (`judgefoldstore.ts`) and
  the message an initiative card was opened after (`chatinitiativestore.ts` `anchor`). Found by reading, not reproduced.
