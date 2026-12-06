# Kael sync 12-04, chunk 16 (3 of 3): final stage round 1 fixes

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-landing-design.md`

Round 1 of the final stage passed `conductor-kickoff` (6 of 6) and failed 6 of the 10 `conductor-review` steps
(1, 5, 6, 7, 8, 9). The Final's shots are in this tree under `cdp-shots/` (`conductor-review-*.png`, `shots.json`).
They show three causes: two in the scenario's reading, and one in the product.

- Steps 5, 6, 8 and 9 read "the confirm has no Merge button" or "no Cancel button". The confirm is drawn correctly
  (`cdp-shots/conductor-review-5-asks.png`: the right sentence, with Cancel and Merge). `DialogButton`
  (`frontend/app/modals/dialogbutton.tsx`) puts a `<kbd>` key hint inside each button, so `textContent` is
  `CancelEsc` or `MergeEnter`, and the scenario's exact match never hits. The confirm the scenario left open in step 5
  then sat over steps 6 to 9 (`-7-band-held.png` shows it still up).
- Step 1 checks that the Brief's Waiting row reads "Initiative to review". The spec ("The review item") says the
  row's word for the item is "review", and the row draws exactly that as its kind chip (`-1-waiting.png`). The label
  "Initiative to review" is the strip's, and the strip's step (2) passes.
- Step 7 failed on "the Brief draws no row or card for the held initiative". `isDoneInitiative`
  (`frontend/app/view/jarvis/briefcards.ts:36`) counts any initiative whose chunks are all done as done. So an initiative
  waiting for its Merge is moved behind "Show N done" (`-5-asks.png` shows "Show 2 done" and no rows). The spec says
  only a landed Merge sets the initiative `done`, and until then it waits on the person. **Lead's call (product):** an
  initiative whose conductor is reviewing (`conductorReviewing`) is not done. It stays in the list and in the count
  with its word "review", and leaves when the Merge sets it done.

Principles: change only what is named here. Never run prettier on `scripts/*.mjs`, which are hand-formatted 4-space
files. An agent of this run runs no CDP (`ARC_RUN_AGENT`), so check the scenario with `node --check`; the run's Final is
the live pass. Commits carry no attribution trailer.

### Task 1: The scenario reads the confirm's buttons and the Waiting row's word as the app draws them
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-conductor-review.mjs`

- `confirmButton` (~L65) compares the label with the button's text **without its key hint**. Use a clone with its
  `kbd` removed, then `textContent.trim() === label`. Do not use `startsWith`: Merge must not match a button that only
  begins with the word.
- `answerConfirm` (~L165) closes a confirm it could not answer before it returns its reason. Press the dialog's Cancel
  if there is one, else dispatch Escape, then wait for the sentence to leave. A failed step then no longer leaves a
  modal over the steps after it.
- Step 1 (~L324): replace the "Initiative to review" check with the row's kind chip reading `review`. The chip is the
  row's first `span` (`frontend/app/view/jarvis/briefrowviews.tsx` ~L141). Read it in `readBrief` as `word`, compare
  it exactly, and put it in the step's detail. Keep the header comment's step list true to what each step checks.
- `node --check scripts/cdp/scenarios-conductor-review.mjs`.

### Task 2: An initiative waiting for its Merge is not "done" in the Brief
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/briefcards.ts`, `frontend/app/view/jarvis/briefcards.test.ts`

- `isDoneInitiative` takes `conductor` in its `Pick` as well. It returns `false` when
  `c.conductor != null && conductorReviewing(c.conductor, c.status)`, which `briefcards.ts` already imports from
  `./conductorband`. The rest is unchanged. Update the comment above it: an initiative waiting for its Merge stays in
  the list until the Merge lands and sets it done.
- Check that the callers in `briefsurface.tsx` (`:792`, `:1019`, `:1026`) and in `briefcards.ts` (`:42`, `:69`, `:189`)
  pass a value that carries `conductor` (an `EffortCardModel`). If one does not, widen its type rather than casting.
- Tests in `briefcards.test.ts` `describe("isDoneInitiative")`:
  - every chunk done, with a conductor finished on the branch landing that has a branch and a status other than
    `done`, is not done;
  - the same with status `done` (merged) is done;
  - a conductor finished on the `main` landing is done;
  - a finished conductor with an empty branch is done.
- Run `npx vitest run frontend/app/view/jarvis/briefcards.test.ts`. `statusCell` already gives the conductor's word before the done check, so the row reads "review"; add no other
  change.
