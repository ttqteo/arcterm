# Two follow-ups on Chat's folded turns: an empty last row, and a long fold that moves whole

**The fold is gone (2026-12-29):** Chat no longer folds a finished turn (see the note at the top of
`2026-12-16-chat-calm-work-design.md`), so what this spec decides about folded rows no longer applies.

Initiative `effort:9e12d56c` chunks 5 and 6, after run 0b3a8217 (spec `2026-12-16-chat-calm-work-design.md`, "the calm
spec" below, whose Builder decisions 1–16 still hold) and run 531db0e1 (`2026-12-16-chat-place-over-folds-design.md`).
Nobody was at the cockpit: run c7647b33's lead made the decisions below, each with why. This is a bug pass: no fold rule,
look or motion changes beyond the two bugs.

## What is wrong, and why

### 1. An empty row with its gap (chunk 5)

A turn that spans several agent items (a compaction, a `/btw` or an interruption inside it) draws one row per item. When
its last item holds only work, every part of that row folds, and the row draws nothing. `rowsOf` (`chatfold.ts`) never
hides the turn's last agent item, because the turn's boards, canvas peek and file line are drawn under it. When the turn
has none of those, the row stays in the column: 0 px tall, still drawn, with the column's 16 px gap on both sides.

Reproduced with the repo's own `foldTurns` on `[you, agent(prose, work), compaction, agent(work)]`: `byPart` folds
`agent:4#0`, `Fold.items` is `["marker:3"]`, and `byItem` has no `agent:4`. On a static page with the same boxes, the gap
between the rows around it is 32 px, and 16 px once the empty row is `display: none`.

### 2. Opening a long fold moves almost every member (chunk 6)

`moveFold` (`chatconversation.tsx`) skips the spring for a member outside the window. Each member runs it in its own
layout effect, one after another, and the one before has just been set to height 0 with a negative margin. So when a fold
opens, every member is measured at the line's own place, reads as in view, and springs. Closing does not have this: its
members are measured at their full heights.

Reproduced on a static page running `moveFold`'s own measuring loop over 100 members of 60 px in an 805 px window: opening
moves 100 of 100, closing moves 7. Seven members are in view once the fold is open, 12 within 320 px of it. Each member
also costs one forced layout, since a write to one sits between the reads of two.

## Decisions

1. **A turn's last agent row folds whole when nothing is drawn under it.** It then is a folded row like the turn's middle
   ones: in `Fold.items` and `byItem`, with its wrapper closing and opening as one, gap included. Why: every wrapper
   already has that shape (calm spec decision 10), so nothing remounts, and the calm spec's decision 14 already measures
   such a row as the one holding the line. A row under which boards, a canvas peek or a file line are drawn stays, as now.
   CSS that hides an empty row was ruled out: the row is not empty (its members are hidden inside it), and its gap would
   jump at the end of the motion instead of closing with it.
2. **`foldTurns` asks its caller whether anything hangs under a turn**, through one new option beside `staysOut`:
   `drawsUnder?: (parts: readonly AgentPart[]) => boolean`, given every agent part of the turn; left out, it is true (the
   row stays). `chatconversation.tsx` answers it from the same reading that draws those cards, so the two cannot differ.
   Why: whether board cards draw depends on the agent and the cockpit, which the pure module does not know.
   *Known limit:* a board the list does not hold (deleted) draws no card, but counts as one here, so that row keeps its gap.
   The list loads later than the conversation and lives in the card; reading it here would redraw the whole conversation
   on every change of it, for a case that needs a compaction, no answer, no files and a deleted board at once.
3. **Which members move is decided once per commit, from one reading of the open layout.** The members whose fold changed
   in a commit are collected as their effects run, then handled together, before any layout effect of the conversation
   that reads the layout. In order: read where each interrupted member is and whether it is drawn; stop the runs in motion
   and draw every member; measure them all; then write. Why: only the open layout says what will be in view, and one
   reading costs one layout, not one per member.
4. **Opening: members within 320 px (`ARRIVAL_CAP_PX`) of the view spring as today; the others wait, hidden, and are drawn
   at once when the last spring is over.** With no member near the view, all are drawn at once. Why wait rather than draw
   them on the first frame: the near members start at height 0, so the first far one would appear right under the line (at
   340 px in the static page), replace the answer for a moment and then slide away. After the springs, the near members
   fill the view and 320 px past it, so what is drawn then is out of sight.
5. **The view is where the reader ends up.** Usually the scroll does not move and the view is the scroller's box. While
   the scroller follows its tail (`useStickToBottom`), the pin keeps the end in view, so the view is the last screenful of
   the open layout and the members nearest the answer move. The three callers of `ChatConversation` pass
   `useStickToBottom`'s `isStuck`. Being near the bottom does not tell the two apart: after the unread jump Chat can stand
   at the end without following it. Following the tail when a fold opens is today's behaviour and stays.
6. **Closing moves the same members as today**: those in the view, the others gone at once. It uses the one reading too. A
   member that is not drawn when its fold closes (one still waiting from an opening cut short) stays hidden and never
   flashes.
7. **A mover that is stopped counts as over.** motion's `stop()` never settles `finished`, so waiting members that hung
   on that promise alone would stay hidden for good after a row was unmounted mid-motion. Stopped or ended, the last mover
   releases them. A press that reverses the fold mid-motion takes its members over instead: none of the waiting ones is
   drawn.
8. **What stays as it is:** the spring, the fade, the gap's negative margin, a tall member moving over its last 320 px, a
   press mid-motion going on from where it was, and everything drawn at once with no `glide` (catching up, reduced motion,
   a quote jump) or while the page is hidden.
9. **A quote jump into a fold that is still opening waits for it.** Added after the end review, as fix round 1. The jump
   (calm spec decision 15) takes a passage with no client rects to be in a closed fold, opens it and looks again for 20
   frames. A waiting member has no rects either, and it is drawn only when the last spring is over: 450 to 720 ms after the
   press, by motion's own spring generator at `MOTION.spring`, against 333 ms for 20 frames at 60 Hz and less on a faster
   screen. So a quote clicked just after the press did nothing. The jump now waits by time, one second, which outlasts the
   springs at any frame rate, and centres the passage once it is drawn. Why wait rather than cut the motion short: the
   passage lands where it stays, and no second way to end a motion is needed.

## DOM contract (for the scenario)

- A member (`[data-chat-folded]`) in motion has an inline `height`. One that waits, or is closed, has no client rects. At
  rest, open, it has no inline `height`, `margin-top`, `opacity`, `overflow` or `display`.
- A turn's last agent row with nothing under it carries `data-chat-folded` on the row (`[data-chat-item]`) itself.

## Checks

`chat-calm-work` gains three steps: 9 (no empty row), 10 (a long fold, the line near the top of the view) and 11 (a long
fold at the followed end of Chat). Steps 1–8b do not change. `chat-quote-source` gains step 7 (a quote clicked while its
fold is still opening); steps 1–6 do not change. The feel of the motion goes to `docs/hand-checks.md`.
