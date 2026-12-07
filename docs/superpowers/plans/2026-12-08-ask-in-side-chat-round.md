# Ask in side chat: taking a staged passage back, and the canvas's two details

The round after the first eight tasks landed and the Final passed. It closes the one real gap the task
reviews found — a staged passage with no way out — and the two places the Ask pane's drawing left the
canvas. Nothing here changes the wire, the store or `pkg/sidechat`: it is the pane, its scenario and one
docs row.

**Lead's calls for this round** (beyond the spec, which says only "no extra buttons" about the pane's
controls):

- *Esc, not a ×.* The spec forbids extra buttons in the pane, so taking the staged passage back is
  keyboard-only. It acts in the Ask box, where the caret already is, and only while the box is empty, so a
  person who has typed a question never loses their words to it — the field keeps its own `Esc` then, as
  `docs/keyboard-shortcuts.md` promises every field.
- *Left out of this round on purpose.* The "Answering · N s" clock can read one second behind the call's
  own (`railaskpane.tsx`'s `now` ticks once a second): cosmetic, and the second tick costs more than it
  buys. `hasChatBox` is read at render and the registry is not reactive, so the insert button stays inert
  until the pane's next render if the agent's cell switches to Chat while the Ask tab is open: that is how
  `filetab.tsx` and `mddoc.tsx` read it too, and making the registry reactive is its own change, not this
  round's.

**Spec:** `docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/consult ./pkg/sidechat ./pkg/claudeaccount ./pkg/wshrpc/wshserver`
**Check:** `task check:ts`
**Prototype:** .superpowers/design/rail-ask-side-chat/project/AskTab.dc.html

### Task 1: Esc takes the staged passage back, and the pane's two details from the canvas

**Files:** `frontend/app/view/agents/sidechatmodel.ts`, `frontend/app/view/agents/sidechatmodel.test.ts`, `frontend/app/view/agents/railaskpane.tsx`, `scripts/cdp/scenarios-rail-ask.mjs`, `docs/keyboard-shortcuts.md`

Three changes to the Ask tab, all in `railaskpane.tsx` except the predicate and the two files that record
them.

**1. `Esc` takes the staged passage back.** Today a passage staged by `a` (or the Ask privately button) can
only leave by being sent: there is no ×, `Esc` does nothing, and while it is staged `has.ask` keeps the tab
alive. Add the way out:

- A pure `escTakesQuoteBack(quote: string | undefined, draft: string, locked: boolean): boolean` in
  `sidechatmodel.ts`, true only when a passage is staged, the draft is empty once trimmed, and the box is
  not locked. Its test pins each false case (no passage; words typed, even just spaces around words; a turn
  running) and the one true case.
- `railaskpane.tsx`'s `onKeyDown` calls it on `Escape`: when it is true, `preventDefault` and
  `stopPropagation` (the key must not travel on to the surface's own `Esc`) and `clearPendingQuote(blockId)`
  — already exported from `sidechatstore.ts`. When it is false the handler does nothing at all and the key
  travels as it does today.
- With no thread yet, clearing the passage drops `has.ask` and the tab and this pane go with it; the rail
  falls back to Overview, which `agentdetailsrail.tsx` already does. The pane must not touch focus or state
  on its way out.

**2. The failed line and the insert button wear the canvas's icons.** The canvas draws a `CircleAlert` at
the head of the red box (14px, `flex-none`, nudged down a couple of px, in the box's own red) with the
sentence beside it, and a `CornerDownRight` (13px) before "Into the chat box". Both exist in
`lucide-react` 0.542. The red line keeps `data-rail-ask-error`, `role="alert"` and `FAILED_LINE` word for
word; the icon is `aria-hidden` and the button's label does not change. Leave `data-rail-ask-callerror`
(the ask itself failing) alone: the canvas does not draw it.

**3. A turn's quote stands full width, as the canvas draws it.** `data-rail-ask-turn-quote` carries
`max-w-[88%] self-end`, which hangs it over the question bubble; the canvas gives the quote the full
column with its left rule and right-aligns only the bubble under it. Drop those two classes, keeping the
left rule, the clamp and the tooltip — the staged quote above the box is already drawn that way, so the
two read alike.

**Acceptance.**

- `npx vitest run frontend/app/view/agents/sidechatmodel.test.ts` passes, with the new cases.
- `task check:ts` exits 0.
- In `scripts/cdp/scenarios-rail-ask.mjs`, step 1's "the person changes their mind" now presses `Escape`
  in the Ask box instead of calling `clearPendingQuote` through the module, and still asserts the tab and
  pane go. Add to it, in the same step, that `Escape` with words in the box leaves the passage staged (type
  a word, press `Escape`, the quote is still there, then clear the box and press `Escape` again).
- A step that already has an answered turn asserts the turn's quote shares its left edge with the turn's
  question bubble's column — that is, `data-rail-ask-turn-quote`'s left is within 2px of
  `data-rail-ask-feed`'s content left, not pushed right — and that `[data-rail-ask-insert]` holds an `svg`.
  A step that draws the failed turn asserts `[data-rail-ask-error]` holds an `svg` and still reads
  `FAILED_LINE`.
- The scenario is not run here: `ARC_RUN_AGENT` is set, so this round's Final is its live pass
  (AGENTS.md). Say so in Not verified.
- `docs/keyboard-shortcuts.md` gains one row directly under the `a` row at :295, in that table's voice:
  `Esc` in the right rail's Ask tab, with a passage staged and the box empty, takes the passage back (with
  no thread yet the tab closes with it); with words typed the box keeps its own `Esc`.
- No `CHANGELOG.md` line: the feature's Unreleased line already describes the Ask tab, and this is a
  detail of it that never shipped without.
