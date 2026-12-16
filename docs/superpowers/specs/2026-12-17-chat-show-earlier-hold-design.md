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

Two more, found by the Final's first round on the merged change (its step 7, and step 6's 1.7 px):

| Press, with decisions 1 and 2 | note retaken at each scroll event | note retaken as the items are drawn, scale without rounding |
|---|---|---|
| the reader scrolls 20 px on each of six frames from the press, the lines arriving 0 to 300 ms after it | **100.1** of the 120 px at 20 and 40 ms: the last scroll before the draw is undone | 120.1 |
| the view is 780.4 or 779.6 px tall, 10 turns loaded (5,369 px) | **2.3, -2.7** | 0.3 |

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

4. Found in the Final's first round: **a `scroll` event comes a frame after the scroll.** A note retaken on the event is
   older than a scroll made in the frame before the items are drawn, and the hold undoes that scroll. The app's own read of
   the lines landed in that frame (chat-switch-back step 7: 120 px undone).
5. Found there too: **`layoutPerScreenPx` took a rounding for a scale.** It divides `offsetHeight`, a whole number, by the
   rect's height, which has a fraction. The 0.03 to 0.05% it is off by is nothing over the few px of a kept place, and 1.7
   to 2.8 px over the 5,400 px a hold moves by, growing with what is loaded.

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
   back at its top. The note is taken again as the items are drawn: in the render whose first entry is another, while the
   page still holds the old rows, so it starts from where the reader is at that moment, whatever moved the scroll. (It was
   retaken at each scroll event until the Final's first round, cause 4; the listener goes.) That is a read of the page in a
   render, which React's own place for it (`getSnapshotBeforeUpdate`) would need a class component for. It is safe here:
   the lines arrive in a plain state update, which React renders and commits in one task, and a render thrown away only
   leaves a newer note. When none of them is left (the whole view was inside one turn the window had cut, which the load merges into a whole
   turn), the old rule by the page's height stands.
4. **`data-chat-item` stays the raw key.** The quote jump, the pinned prompt, the unread count, study and the scenarios look
   a row up by it, and every row draws again when `keyOffset` moves, so it is always the current one. The comparisons made
   by raw key between two renders (arrivals, kept elements) stay as they are, guarded by `keyOffset`.
5. **An element kept from an earlier render is not reused in a render whose `keyOffset` is another.** The parts inside it
   carry React keys named at the old offset. Nothing is lost: the raw keys did not match there before either.
6. **Chat-switch-back's fixture grows from 90 to 100 turns.** Step 7 needs a load of its own after step 6. Every step
   counts from the end, so steps 1 to 5 test what they tested; step 6's press now loads 10 whole turns, which fails on
   HEAD by the same 1,132.8 px, and step 7's press is the one that reaches the start of the file.

7. **A difference of under one px between `offsetHeight` and the rect's height is no scale** (`layoutPerScreenPx`): it is
   the rounding of `offsetHeight`. Fixed there, not in the hold, so every reader of it gets the same answer.
8. **Step 7 scrolls on every frame across the draw,** 20 px six times, the first in the press's own task. One scroll a frame
   after the press tested the case only when the lines happened to land in the next frame, and would have failed for nothing
   when they landed before it. This way some scroll is always the last before the draw, and the first is always made while
   the lines are read.
9. **Chat-judge puts the pointer aside before its first step.** Its step 4 reads the first chip's `title`, which the title
   tip takes off the element under the pointer (`titletiphost.tsx`). Study-chat, which the Final ran just before it for the
   first time, leaves the pointer where that chip is drawn: the title read `""` from step 1 on, and full in the five earlier
   Finals that ran another scenario before it. No check of it changes.

## Out of scope

- **The stretch inside the turn the window starts in the middle of closes when the load brings the rest of that turn.** The
  item then starts at another entry and has another name. The turns below it hold (0.3 px). It did so before; naming a
  stretch by its own first entry would fix it.
- Other state still named by the raw key across a load: a relayed judge card the reader opened (`judgefoldstore.ts`) and
  the message an initiative card was opened after (`chatinitiativestore.ts` `anchor`). Found by reading, not reproduced.
