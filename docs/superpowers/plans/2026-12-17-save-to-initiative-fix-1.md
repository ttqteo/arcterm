# Save an approved design for later: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-17-save-to-initiative-design.md`

The final stage's round 1 failed on three things. The plan this fixes is
`docs/superpowers/plans/2026-12-17-save-to-initiative.md`; its decisions and DOM contract stand. The dag keeps its Verify,
Check and Final.

1. **The phone page's bundle is stale.** `chathandoff.ts` imports `handoffsave.ts` now, so that module is in
   `pkg/remotemode/web/static/projectors.js`, but `Taskfile.yml` does not list it and the bundle was not rebuilt. Two tests of
   `pkg/remotemode/web/projectors.test.js` fail.
2. **A save refused after its card has gone tells nobody.** An ask answered in the terminal clears at once, so the Handoff
   card unmounts while the picker (in the cockpit root) stays open. The pick is refused, and the card's `setSaveError` runs on
   an unmounted component: no line, no toast. The Approve card and the pane's bar have the same hole: they keep the error in
   `useAction`, and they fold away, or the person goes to Terminal or another agent, while the picker or the write is open.
3. **A design a run took while the picker was open is still saved.** `notSavable` (`brainstormsend.ts`) asks
   `approveBlocker`, which answers null once the file has a `run`. So the pick writes a later chunk for a design that is being
   built, and tells the agent to stop.

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; never hand-edit a
generated file; run no CDP and no app (the Final is the live pass); no attribution trailer in the commit message.

### Task 1: A refused save is always told, a run's design is not saved, and the phone bundle is current
**Depends on:** none
**Files:** `frontend/app/view/agents/saveddesignstore.ts`, `frontend/app/view/agents/saveddesignstore.test.ts`, `frontend/app/view/agents/chathandoffcard.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/chatbrainstormcheck.tsx`, `frontend/app/view/agents/brainstormcheck.tsx`, `frontend/app/view/agents/brainstormsend.ts`, `frontend/app/view/agents/brainstormsend.test.ts`, `scripts/cdp/scenarios-save-design-handoff.mjs`, `scripts/cdp/scenarios-save-design-approve.mjs`, `Taskfile.yml`, `pkg/remotemode/web/static/projectors.js`, `docs/hand-checks.md`

**A. A failure is told where the person can see it.** One mechanism for the three cards, in `saveddesignstore.ts`, beside
`useSaveTarget`:

- `saveFromCard(save: () => Promise<unknown>, shown: () => boolean): Promise<void>` runs the save. When it throws and the card
  is still `shown()`, rethrow, so the card draws its own error line as today. When the card has gone, call
  `pushFailed("save it for later", e)` and resolve. Nothing is swallowed and nothing is told twice.
- `useSaveFromCard(): (save: () => Promise<unknown>) => Promise<void>` gives a card that function with `shown` answering
  whether the component is mounted (a ref set in a layout effect and cleared in its cleanup, so it also holds under
  StrictMode's double mount).
- Use it in `chathandoffcard.tsx`'s `save` around `onSave(at, design)`, and around `saveForLater(...)` inside the two
  `act.run` calls (`chatbrainstormcheck.tsx`, `brainstormcheck.tsx`). Don't change `useAction`: its other users are not part of
  this.
- In `chatpane.tsx`, key `ChatHandoffCard` by the ask (`askSentKey(agent)`), so a second Handoff question never inherits the
  first one's error line or its "saving" state, and a save pressed on the first counts as gone.
- Update the comments that say where a failure shows (`saveHandoffPlan`, the head of `chathandoffcard.tsx`): the card's line
  while it is up, else a toast.

Tests in `saveddesignstore.test.ts` (its `pushFailed` is already mocked): a refusal with the card shown is rethrown and pushes
no toast; the same refusal with the card gone resolves and pushes `pushFailed("save it for later", <that error>)`, with
`mutateEffortOps`, the sleep and `tell` never called (drive it through `saveDesign` with a `refuse` whose ask clears while
`pickInitiative` is pending); a save that works pushes no failure either way.

**B. A design a run took is not saved.** In `brainstormsend.ts` `notSavable`, refuse a file that has a `run`, with "A run was
started for this design, so nothing was saved.", before it asks `approveBlocker`. Leave `approveBlocker` alone: Approve relies
on its null. Test in `brainstormsend.test.ts`, beside the other `saveForLater` refusals: a run written to the file after the
press makes the `refuse` handed to the save return that sentence.

**C. The scenarios show both.**

- `save-design-handoff`: a new step `H-cleared` right after `H-answered`. An agent linked to none, Save for later pressed, the
  picker up; then the ask leaves the roster row (`setAgent({ linked: false, noAsk: true })`, what an answer typed in the
  terminal does), the card is gone and the picker is still open; pick the fourth initiative. Expect the toast "Couldn't save it
  for later" whose message says the question was already answered, the fourth initiative's chunk count unchanged, and no
  `effortmutate`, `answeragent` or `agentssleepaftersave` call. Shot `H-cleared`. `H-answered` stays: it covers the card
  still being up.
- `save-design-approve`: a new step `A-run-taken` right after `A-fails`. An agent linked to none, Save for later pressed on
  Chat's card, the picker up; then the brainstorm file is written with a `run` (the shape `brainstormmodel.ts` parses; see how
  the chat-brainstorm scenarios write one), and the Approve card has folded away; pick an initiative. Expect the same toast
  title with the run sentence, no chunk that holds the design in any fixture initiative, and no `agentprompt` or
  `agentssleepaftersave` call. Shot `A-run-taken`. The steps after it must still start from a file with no run.
- Add both steps to each file's header comment where it lists what it shows. `node --check` both files, and load
  `scripts/cdp/scenarios.mjs` once to see it still registers them.

**D. The bundle.** Add `frontend/app/view/agents/handoffsave.ts` to the `sync:remoteweb` sources in `Taskfile.yml`, in
alphabetical place among the `frontend/app/view/agents/` lines. Then, after every code change above, run
`task sync:remoteweb` and commit the rebuilt `projectors.js`. If it rewrites any other file with a real content change, say so
in the report and leave that file out.

**E. A hand-check line Task 4 of the first plan could not add** (another task owned the file). In `docs/hand-checks.md`
under `## 2026-12-17`, unless it is there already:

> - [ ] (arcterm) **New run on a saved design, started for real** (`designrun.ts`, `designrunbutton.tsx`; `save-design-run`
>   uses deferred runs, so no real start). On a later chunk with a design saved from a brainstorm whose agent tab is still
>   open, press New run and Start: the run starts, the chunk leaves Later and sits in the plan with the run, and that agent
>   hears `brainstorm: run <id>`. Save one from the plan Handoff card and press New run: the launcher is on "A plan file" with
>   the path and no goal, and still is a few seconds later once the project's profile has loaded. Queue it instead (After run…
>   or Queue): the chunk stays in Later reading Queued until the entry starts.

**Acceptance:**

- `npx vitest run pkg/remotemode/web/projectors.test.js frontend/app/view/agents/saveddesignstore.test.ts frontend/app/view/agents/brainstormsend.test.ts frontend/app/view/agents/handoffsave.test.ts frontend/app/view/agents/chathandoff.test.ts`
  passes, and so does the Check.
- An ask answered from the terminal while the picker is open saves nothing and says so in a toast: step `H-cleared`. With the
  card still up it says so on the card: step `H-answered`, unchanged.
- A design a run took while the picker was open is not saved, the agent hears nothing, and a toast says why: step
  `A-run-taken`. A failed write with the card up still shows on the card: step `A-fails`, unchanged.
