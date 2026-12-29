# Chat keeps the reader's place over folded rows: a bug pass on Calmer work lines

**The fold is gone (2026-12-29):** Chat no longer folds a finished turn (see the note at the top of
`2026-12-16-chat-calm-work-design.md`), so what this spec decides about folded rows no longer applies.

Initiative `effort:9e12d56c` chunks 1 and 7, after run 0b3a8217 (spec `2026-12-16-chat-calm-work-design.md`, whose
Builder decisions 1–16 still hold). Nobody was at the cockpit: the decisions below were made by this run's lead, each
with why. No fold rule, look or motion changes (the initiative's non-goal).

## What failed and why

`chat-calm-work` step 8 ("place kept over folded rows") failed in run 0b3a8217's Final round 3: before the surface switch
the top row was `agent:11` at −8 px (scrollTop 533), after it `agent:34` at +16 px (scrollTop 1415).

The run's guess was the place code over hidden rows (`shownRowBottom`, `firstItemBelow`, the restore). It is not. The
Final's own log (`final-shots/26defed2-…/3/waveapp.log`, 13:48:27) reads, at step 8's return:

```
[chat-show] chat:3b896fab…: shown again at 533px, kept with content 2232px, now 2232px
[chat-unread] opens at 1 of 1 unread turns (seq 5, chat:3b896fab…)
```

- The Chat was never mounted again: a surface switch keeps the Agent surface mounted, and `useStickToBottom`
  (`sticktobottom.tsx`) put the scroll back at exactly 533 px with the content's height unchanged. The kept place
  (`transcriptPlace`) and its restore were never read.
- Then the unread jump moved the view down to the "1 new turn" rule (the step's after shot shows that rule mid-view).
  Turn 2 ended in step 6 and stayed unread: a turn that ends while the window has no focus stays unread
  (`unreadagentsstore.ts`), and the Final's window is not the focused one. Step 7 had already jumped to that same turn
  (`opens at 1 of 1 unread turns (seq 3)`).
- Coming back to a turn Chat already opened at, with a place kept since, is meant to go back to the place, not to jump
  again (`returnsToKeptPlace`, unreadturns.ts, 2026-12-10). It names the turn only by its record's anchor
  (`anchorOf`, the uuid of the nearest record at or before it). The fixture's records carry no `uuid`, so both the
  turn noted at step 7 and the turn found at step 8 are `undefined`, and `returnsToKeptPlace` is false: Chat jumps.

Reproduced with the repo's own `anchorOf` and `returnsToKeptPlace` on entries as `transcriptprojection.ts` makes them:
without uuids the decision is false (jump), with them true (back to the place).

This is a real bug, not a fixture artifact. Records with no uuid are a supported case (`agent-page-fixtures.mjs`: "as an
old transcript has none"), and none of `pitranscriptprojection.ts`, `codextranscriptprojection.ts`,
`opencodetranscriptprojection.ts` or `agytranscriptprojection.ts` gives an entry a uuid. For all those agents, a turn read
only part way threw the reader back up to its start on every return: the 2026-12-10 fix never worked for them.

## Decisions

1. **The turn Chat opened at is named as the kept place names its entry.** By the record's anchor where it has one, and
   by its key otherwise: the entry index less the window's `keyOffset`, the convention the kept place already uses
   (`keepTranscriptPlace`'s `key`, restored with `+ keyOffset`). `returnsToKeptPlace` compares the anchors when both
   turns have one, else the keys. Why: one convention for naming an entry across a remount, and the anchor-less case is
   every non-Claude agent. A key is stable while the window lasts (a Show earlier raises `keyOffset` by what it
   prepends); that is the same guarantee the kept place itself has without an anchor.
2. **Step 8 does not change, and its fixture keeps its uuid-less records.** The records are what showed the bug, and they
   now cover the anchor-less case. The scenario's header says so, so nobody "fixes" the fixture by adding uuids. Step 8's
   detail gains whether the unread rule is drawn and the agent's unread count, as diagnostics only; its verdict is
   unchanged. As shipped, the detail carries only `rule` (the rule's number, or null): the plan left the count out,
   since whether the rule is drawn already tells a failure from the unread jump apart from one from the place code.
3. **A new step 8b exercises decision 14 itself.** Step 8 never reaches the place keeper's output (the Chat stays mounted
   across a surface switch), so nothing in the Final tests "a place kept over folded rows" through a mount. 8b switches
   the agent's cell to Terminal (which unmounts its Chat) and back, with the compaction turn's first row 8 px above the
   view's top, and expects the same row at the same offset, the turn still folded.
4. **One home for measuring a row: `chatrows.ts`.** `rowDrawn`, a new `shownRow` and `shownRowBottom` move out of
   `chatunread.ts`, since `pinnedpromptbar.tsx` needs them and `chatunread.ts` already imports `scrollParent` from it (a
   cycle otherwise). `shownRow(row)` is the row when it is drawn, else the nearest drawn `[data-chat-item]` sibling above
   it (the row holding its fold's line, decision 14), else null; `shownRowBottom` is built on it and keeps its fallback
   to the row's own bottom.
5. **A press on a judge round's root over the pinned band (`scrollToItem`) measures its row with `shownRow`.** A reply in
   a whole folded row (a middle agent item of a turn with a compaction or `/btw` in it) has no box, so the scroll read a
   zero rect and went to an unrelated spot. It now scrolls the row holding the fold's line to where the reply would have
   gone, as decision 14 measures a hidden row. With no drawn row at or above it, it does not scroll. Why not open the
   fold, as decision 15 does for a quote jump: the goal asks for decision 14's measure, and the band names the round's
   start, which the fold's line stands for.
6. **`chatstudyview.tsx` needs no change.** Its Listen finds the reply's row by `[data-chat-item]` but reads it through
   `replyBlocks` (`chatfocusreadview.ts`), which returns nothing for a row that is not drawn and skips every part that
   is not drawn (`shown`, lines 138 and 144). A Listen button in a folded row cannot be pressed, and one in a drawn row
   reads only what the page draws.
7. **The pinned band's prompt anchors (`usePinnedPrompt`) need no change.** No `[data-user-prompt]` element sits in a row
   a fold hides: a `/btw` and its side-chat link are command items (no prompt), sent cards start turns, and a pair's
   withheld judge replies are rows of their own after the item's row, never inside it.
8. **The Final names four scenarios:** `chat-calm-work` (steps 8 and 8b), `chat-unread-turns` (the unread jump this
   changes, anchor-less fixture), `chat-scroll-keep` (the place keeper and restore, through the moved helpers) and
   `chat-judge-reply` (the round root press, with a new step for a hidden root). Left out, with why:
   `chat-unread-unfocused` (none of its steps comes back to a turn Chat already opened at with a place kept, so this
   cannot change it; its step C fails on main for chunk 3's cause, which run e690b339 owns) and `chat-switch-back`
   (its records carry uuids, so anchors decide as before; its steps 2 and 3 fail on main for chunk 2's cause).
9. **Path: architectural, fast track.** The goal needs a Final, which only the engine's DAG runs, and an agent an Arc run
   started runs no CDP (AGENTS.md). Two serial tasks: both edit `chatconversation.tsx`.
