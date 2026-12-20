# Study: the Words review's way in

Initiative `7a18d767` (Study mode: bugs and polish), chunks 4 and 1. Two small changes on the Study surface's Words tab,
both about how the Words review opens and takes its keys. Not doing: any new Study feature, tab, card, setting or copy
beyond what the fix needs. Failed if a Study key (Space, 1-4, w, v) fires while a text field, a modal or another
key-owning region has the focus.

## 1. The Words keys after a click on a Study tab (chunk 4)

A click on a Study tab leaves the focus on that tab. The tab strip is `data-owns-keys`, so the dispatcher counts the
context as editable (`dispatcher.ts` `deriveKeyContext`: `editable: isEditableTarget(..) || ownsKeys(..)`), and
`buildStudyBindings`' `navigate()` stands down: Space, 1-4, w and v do nothing until the person clicks elsewhere. The Read
tab got the fix in run 8338978a t-9 (`studyTabFocused` in `buildStudyReadBindings`).

Decisions:

1. **One shared guard.** The Read builder's `studyTabFocused()` and its `on` move to module level in `bindings.ts` as one
   predicate (the Study keys' `when`): on the Study surface, and either `navigate(ctx)`, or no modal and the focus on a
   `role="tab"` element inside `[data-study-surface]`. `buildStudyBindings` and `buildStudyReadBindings` both use it; the
   Read builder keeps its own `buttonFocused` rule for Enter and Space. Why: one rule for every Study key is what the
   failure criteria ask for, and a copy would drift.
2. **What stays off.** A modal (the Study tour counts as one), a text field (the search box, the use-it box), a tab outside
   the Study surface (the Study rail's tabs on the Agent surface), any other key-owning region (a `data-owns-keys` element
   that is not a Study tab), and every surface but Study. Only a focused Study tab opens the guard, and only with no
   modal.
3. **Space on a focused Study tab never presses the tab.** Space that applies (shows the answer, or skips the use-it
   step) is claimed as today, and the dispatcher's `preventDefault` keeps the tab from pressing itself. Space that does not
   apply (the answer already up, no step) is also claimed while a Study tab has the focus: otherwise it would press the
   Words tab, whose `openStudyTab("words")` puts the card face down again, so a second Space would hide the answer the
   first one showed. Off a tab nothing changes: Space that does not apply still passes to a focused button. A mouse click
   on the tab and Enter on it still press it. The other keys need no such rule (a digit, w or v on a button does nothing).
4. **The strip keeps its own keys.** Its `onKeyDown` handles the arrows, Home and End only; no Words binding claims them.

## 2. Learn them opens on the day's words first (chunk 1)

The Today card's Learn them (`studytodayview.tsx` `WordsOfDay`) opens `study:words`, the plain queue: reviews due first,
then New words by when they were added (decisions 19 and 20 of `2026-12-09-study-tips-design.md`). The person decided
that Learn them opens on the day's words first, before the due cards. Opening the Words tab any other way keeps today's
order. No card's due date, interval or grade changes.

Decisions:

5. **The router carries it.** Learn them opens `openTarget(model, { kind: "study", tab: "words", dailyFirst: true })`.
   The study `OpenTarget` (`address.ts`) gains an optional `dailyFirst`, which only code sets: no address string says it
   (an agent or a link opening `study:words` gets the plain queue, and nothing needs more yet). `selectStudy` passes it to
   `openStudyTab`. Why: AGENTS.md routes every cross-surface open through `openref.ts`, and the flag is written before the
   surface switches, so the Words tab's first frame already has the right card on top (no frame of the plain order).
6. **The store keeps a flag, not a copy of the list.** `studysurfacestore.ts` gains `studyDailyFirstAtom` (boolean).
   `openStudyTab(tab, tip?, dailyFirst?)` sets it on every call to `tab === "words" && dailyFirst === true`, so every
   other way in (a tab click, the arrows on the strip, an address, a tip link) turns it off. `startReviewOf` (a named
   round is not the day's words) and `endReviewRound` (back to the plain queue) turn it off too. Like the review round, it
   survives a surface switch: coming back to a half-done Learn them review keeps its order.
7. **The day's words come from `StudyState.daily`**, which `studyStateAtom` already holds (wavesrv's list, the one
   source). The Words tab reads it only while the flag is on. Why: a copy in the target could go stale and would be a
   second source.
8. **The order lives in the pure `reviewQueue` (`studywords.ts`).** It gains a last parameter, the words to put first
   (`readonly string[] | null`, default null). With no named round (`only` null), the plain queue's cards that are in
   that list and still New (`stageOf` is `new`) come first, in the list's order (the order the Today card shows), matched
   without case as `only` is; the rest follow in the plain order. A named round ignores it, and a card held by its open
   use-it step stays on top over both. Why still New: a day's word is done for the day once first graded (decision 19),
   and from then on it comes back by its due time like any card, even before the state's `done` flag is read again.
9. **Only the order changes.** The queue holds the same cards, so `N left`, the done state and its copy stay as they are.
   Learn them sends nothing to wavesrv: no grade, due date or interval is written by opening the review.
10. **Docs.** Decision 20 of `2026-12-09-study-tips-design.md` gets this rule (Learn them: the day's words first, then
    the due cards; any other way in: decision 19's order).

## Checks

- Unit: the shared guard's on and off cases (`bindings.test.ts`), the dispatcher's real context with a focused Study tab
  (`dispatcher.test.ts`), `reviewQueue`'s first-words order (`studywords.test.ts`), the flag through the router and the
  store (`openref.test.ts`).
- Live (the run's Final): `study-surface-words` step 7 (keys after a tab click) and `study-rail` step 17 (Learn them,
  then the plain order after a tab click).
