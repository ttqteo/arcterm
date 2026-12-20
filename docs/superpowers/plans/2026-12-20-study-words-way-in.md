# Study: the Words review's way in

**Effort:** effort:7a18d767-2e9e-4273-aefd-f9d74ea2f6cb
**Spec:** `docs/superpowers/specs/2026-12-20-study-words-way-in-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-surface-words study-rail study-read`

### Task 1: The Words keys work right after a click on a Study tab
**Depends on:** none
**Model:** sonnet
**Chunk:** Words tab keys do nothing right after a click on a Study tab: the strip is data-owns-keys, so the dispatcher reads a focused tab as editable (dispatcher.ts:167) and buildStudyBindings navigate() stands down (Space, 1-4, w, v) until the person clicks elsewhere. The Read tab got the fix (studyTabFocused in bindings.ts, run 8338978a t-9)
**Files:** `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`, `frontend/app/store/keybindings/dispatcher.test.ts`, `scripts/cdp/scenarios-study-surface.mjs`, `docs/keyboard-shortcuts.md`, `CHANGELOG.md`

Goal: spec decisions 1 to 4.

Acceptance:
- One module-level Study keys guard in `bindings.ts` is the `when` of every binding `buildStudyBindings` and `buildStudyReadBindings` return; no second copy of the focused-tab check is left. The Read builder keeps its Enter/Space `buttonFocused` rule.
- Words' Space is claimed while a Study tab has the focus even when `reveal` does not apply (decision 3); with no tab focused it still passes when `reveal` does not apply.
- `bindings.test.ts`, Study surface bindings: all seven Words bindings are live with the focus on a `role="tab"` inside `[data-study-surface]` and `editable: true`; each is off over a modal (plain and on the tab), in a text field of the surface, on a tab outside the Study surface, in a non-tab key-owning element of the surface, and on the tab with the surface not Study. Space with `reveal` false runs as claimed on a focused Study tab and as passed with nothing focused. No key clashes with the global and list bindings while a Study tab has the focus (modal on and off, leader null and `g`). Every Read binding test keeps asserting what it asserts today.
- `dispatcher.test.ts`: with the focus on a Study tab inside a `data-owns-keys` strip, `deriveKeyContext().editable` is true and `matchBinding` picks `study:reveal` for Space and `study:grade-1` for 1; with the Study tour up it picks neither.
- `npx vitest run frontend/app/store/keybindings/bindings.test.ts frontend/app/store/keybindings/dispatcher.test.ts` passes.
- `study-surface-words` gains step `7. keys after a tab click`: with a card due face down, a real click on the Overview tab and then on the Words tab leaves `document.activeElement` on the Words tab button; Space shows the answer; a second Space leaves the answer showing and the Words tab selected; 3 sends `StudyReview{grade: good}`. The file's header comment lists step 7.
- `docs/keyboard-shortcuts.md`: the Words keys paragraph says a click on a Study tab leaves them live, as the Read tab's row does.
- `CHANGELOG.md`, Unreleased, Fixed: one line, written for the person.

### Task 2: Learn them opens on the day's words first
**Depends on:** Task 1
**Model:** sonnet
**Chunk:** Learn them opens the plain review queue (due cards before the day's new words, D19/D20); decide whether it opens on the day's words first
**Files:** `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`, `frontend/app/view/study/studysurfacestore.ts`, `frontend/app/view/study/studysurfacestore.test.ts`, `frontend/app/view/study/studywordsview.tsx`, `frontend/app/view/study/studytodayview.tsx`, `frontend/app/view/jarvis/address.ts`, `frontend/app/view/jarvis/openref.ts`, `frontend/app/view/jarvis/openref.test.ts`, `scripts/cdp/scenarios-study-rail.mjs`, `docs/superpowers/specs/2026-12-09-study-tips-design.md`, `CHANGELOG.md`

Goal: spec decisions 5 to 10.

Acceptance:
- `reviewQueue` takes the words to put first as a last optional parameter (decision 8). `studywords.test.ts`: the day's New words come first in the list's order, before due reviews and other New words; matched without case; a listed word not in the plain queue (not due, waiting, unknown) adds nothing; a listed word already graded keeps its plain place; a named round ignores the list; a held use-it card stays on top; the queue holds the same cards with and without the list; null and empty give today's order. The existing `reviewQueue` tests pass unchanged.
- `studysurfacestore.test.ts` (new): `openStudyTab("words", undefined, true)` turns `studyDailyFirstAtom` on; `openStudyTab` with any other tab or without the flag, `startReviewOf` and `endReviewRound` turn it off.
- `openref.test.ts`: `openTarget(model, { kind: "study", tab: "words", dailyFirst: true })` has the flag on when the surface switches; a later `openAddress(model, "study:words")` turns it off; `dailyFirst` on another tab leaves it off; `parseAddress("study:words")` still equals `{ kind: "study", tab: "words" }`.
- The Words tab passes the day's words (`StudyState.daily`) to `reviewQueue` only while the flag is on. Learn them opens through `openTarget` with `dailyFirst: true`; its label and title are unchanged. Nothing is sent to wavesrv by opening the review.
- `npx vitest run frontend/app/view/study/studywords.test.ts frontend/app/view/study/studysurfacestore.test.ts frontend/app/view/jarvis/openref.test.ts frontend/app/view/jarvis/address.test.ts` passes.
- `study-rail` step `17. learn them`, on a notebook of its own (steps 12 and 13 read what they read today) that adds one reviewed word outside the day's list, due before the day's words: after Learn them the card on top is `FIRST_NEW_WORD`, `N left` is the same count the plain queue gives, and no `studyreview` or `studyset` call was sent; a real click on the Study surface's Overview tab and then its Words tab puts the reviewed due word on top. A shot of each.
- Decision 20 of `docs/superpowers/specs/2026-12-09-study-tips-design.md` states the rule (decision 10).
- `CHANGELOG.md`, Unreleased, Changed (opened if missing): one line, written for the person.
