# Chat keeps the reader's place over folded rows

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-place-over-folds-design.md` (cause, evidence and decisions 1–9; `2026-12-16-chat-calm-work-design.md`'s Builder decisions still hold)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work chat-unread-turns chat-scroll-keep chat-judge-reply`

Workers run no CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs`
file and read each new step's page expression against the DOM the code draws. A step that exists is never weakened.

### Task 1: Back to the kept place on a turn Chat already opened at, with or without record ids
**Depends on:** none
**Model:** sonnet
**Chunk:** chat-calm-work 8: a surface switch with a folded turn at the top loses the place (agent:11 at -8 became agent:34 at +16)
**Files:** `frontend/app/view/agents/unreadturns.ts`, `frontend/app/view/agents/unreadturns.test.ts`, `frontend/app/view/agents/unreadagentsstore.ts`, `frontend/app/view/agents/chatconversation.tsx`, `scripts/cdp/scenarios-chat-calm-work.mjs`, `CHANGELOG.md`

Goal (spec decisions 1 and 2): Chat, back on screen with a turn still unread that it already opened at, returns to the
reader's kept place for transcripts whose records carry no uuid too (Pi, Codex, OpenCode, Agy, older Claude), instead of
jumping up to that turn on every return.

Interface (Task 2 does not use it):
- `unreadturns.ts` exports `interface TurnAt { key: number; anchor?: PlaceAnchor }`: the turn's first entry, named as the
  kept place names an entry (`key` = entry index less the window's `keyOffset`; `anchor` = `anchorOf` of it, when any).
- `returnsToKeptPlace(opened: TurnAt | undefined, first: TurnAt | undefined, hasPlace: boolean): boolean`: false unless
  `hasPlace` and both turns are given; then the anchors decide (same `uuid` and `back`) when both carry one, else the keys.
- `unreadagentsstore.ts`: `unreadOpenedAt(agentId): TurnAt | undefined`, `noteUnreadOpenedAt(agentId, turn: TurnAt | undefined)`; the map's
  other uses (deleted on read to 0 and on a mark) are unchanged. Update the doc comments of both files to say "anchor, else key".
- `chatconversation.tsx`, the unread jump effect: `first` becomes `{ key: keyIndex(rule.key) - keyOffset, anchor: anchorOf(entries, keyIndex(rule.key)) }`
  when the rule's item is found, else undefined; `keyOffset` joins the effect's deps. Nothing else in the effect changes.

Acceptance:
- `npx vitest run frontend/app/view/agents/unreadturns.test.ts` passes, with `returnsToKeptPlace` cases: no anchors and
  the same key → true; no anchors and another key → false; both anchored with the same anchor and different keys (the
  window read again from another line) → true; both anchored with different anchors and the same key → false; one
  anchored and one not → the keys decide; either turn undefined, or no place kept → false. The no-anchor "same key" case
  fails on the old code.
- `scenarios-chat-calm-work.mjs`: the header says the fixture's records carry no uuid on purpose (an anchor-less
  transcript; step 8 comes back to a turn Chat already opened at, named then by its key, `returnsToKeptPlace`), so
  nobody adds uuids to "fix" it. Step 8's `readTop` detail gains `rule` (the `data-chat-unread-rule` number of the rule
  drawn in the layer, or null) for both reads; its verdict and words are unchanged. `node --check` passes.
- Final: `chat-calm-work` step "8. place kept over folded rows" passes (after.key equals before.key, sameOffset within
  2 px of before.offset, the turn still folded), and every `chat-unread-turns` step still passes.
- `CHANGELOG.md`, under Unreleased → Fixed: Chat comes back to where you were in a turn you had read only part way for
  agents whose transcripts carry no record ids (Pi, Codex and others, or an older Claude session), instead of jumping
  back up to that turn each time.

### Task 2: One measure of a hidden row, for the place code, the unread count and the round root press
**Depends on:** Task 1
**Model:** sonnet
**Chunk:** pinnedpromptbar.tsx and chatstudyview.tsx read rects of rows by [data-chat-item]; a folded row has no box
**Files:** `frontend/app/view/agents/chatrows.ts`, `frontend/app/view/agents/chatrows.test.ts`, `frontend/app/view/agents/chatunread.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/pinnedpromptbar.tsx`, `scripts/cdp/scenarios-chat-calm-work.mjs`, `scripts/cdp/scenarios-chat-judge-reply.mjs`, `CHANGELOG.md`

Goal (spec decisions 3–7): a row a closed fold hides is measured as the row holding its fold's line (decision 14) by one
helper, which the kept place, the unread count and the judge round's root press all read.

Interface:
- New `chatrows.ts` exports `rowDrawn(row: HTMLElement): boolean` (has client rects), `shownRow(row: HTMLElement): HTMLElement | null`
  (the row when drawn, else the nearest previous sibling carrying `data-chat-item` that is drawn, skipping siblings
  without it such as the unread rule, else null) and `shownRowBottom(row: HTMLElement): number` (`shownRow`'s bottom, else
  the row's own). `rowDrawn` and `shownRowBottom` move here from `chatunread.ts` (no re-export there);
  `chatunread.ts` and `chatconversation.tsx` import them from `./chatrows`. No `instanceof HTMLElement` in the module:
  its test runs in node on fake elements.
- `pinnedpromptbar.tsx` `scrollToItem` reads its rect and zoom from `shownRow(target)`, and does not scroll when that is
  null. Its comment names decision 14.
- `chatstudyview.tsx` is not changed (spec decision 6), nor the pinned prompt anchors (decision 7).

Acceptance:
- `npx vitest run frontend/app/view/agents/chatrows.test.ts frontend/app/view/agents/unreadturns.test.ts` passes, the
  new file covering: a drawn row is its own; a hidden row after a drawn one gives that one; a run of hidden rows gives
  the nearest drawn row above them; a drawn sibling without `data-chat-item` is skipped; with none drawn `shownRow` is
  null and `shownRowBottom` is the row's own bottom.
- `chat-calm-work`, new step after step 8, "8b. place kept over folded rows when Chat mounts again": the compaction
  turn's first agent row put 8 px above the view's top as step 8 does (share step 8's `readTop`, hoisted), the agent's
  cell switched to Terminal (`chatmodestore.ts` `setChatMode(id, "terminal")`) until `[data-agent-chat="<id>"]` is gone,
  then back to Chat until `rowsNow().length >= 10` and a 2 s nap: passes when the same `data-chat-item` row is at the
  top with its offset within 2 px of before, the turn's folded members are still not shown (`foldedShown` 0) and its
  hidden rows are as many as before (at least 1). Shots `cdp-shots/chat-calm-work-8b-place-before.png` and `-after.png`.
  The step leaves the cell in Chat.
- `chat-judge-reply`, new step after `session-root`, "session-root-folded": the same short window and the fourth reply
  at the top less 40 px as `session-root` sets them; the third reply's row hidden with `style.display = "none"` (as a
  closed fold leaves a whole row) and a marker attribute; the band's root pressed by `click()`: passes when the band
  showed the root with the third reply's first line, the hidden row still has no client rects, and over 2.5 s the
  nearest drawn `[data-chat-item]` row above it ends with its top under the band within `session-root`'s tolerance
  (`top >= under && top <= under + 24`). The row's display and the window size are given back in a `finally`. On the
  old `scrollToItem` (a zero rect) the step fails. Shot `cdp-shots/chat-judge-reply-session-root-folded.png`.
- `node --check` passes on both scenario files. Final: `chat-calm-work` steps 8 and 8b, every `chat-scroll-keep` step,
  every `chat-unread-turns` step and every `chat-judge-reply` step (`session-root` and `session-root-folded` included) pass.
- `CHANGELOG.md`, under Unreleased → Fixed: pressing a judge round's first line over Chat's pinned band scrolls to the
  turn's folded line when the reply it names is folded away, instead of an unrelated spot.
