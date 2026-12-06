# Kael sync 12-04, chunk 13: Cockpit picks into main's cards view (with chunk 38)

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md` — read it first. Each pick's mapping onto main, the API in "3.", and every decision with its reason are there.
**Verify:** `node scripts/verify.mjs ./pkg/jarvis/... ./pkg/wshrpc/... ./pkg/jarvisstate/... ./pkg/remotemode/...`
**Check:** `go build ./... && go vet ./pkg/jarvis/... ./pkg/wshrpc/... && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-waiting cockpit-run-picks cockpit-lead-stream agent-streams-offsurface`

Main's shape wins. Kael's tile files (`cockpitsessionmodel.ts`, `cockpitsessionstore.ts`, `cockpitthumbnail.tsx`,
`conductortile.ts`) are not on main and must not be added. Each pick goes into main's own files, named per task.

You run inside an Arc run (`ARC_RUN_AGENT` is set), so you run no CDP. Write or extend the scenario step your
acceptance names, check it with `node --check`, and leave the live run to the Final.

Scenario fixtures follow these rules:
- **The attention list is never written by hand.** `AttentionPoller` reloads `attentionAtom` every 10 s and on events,
  and it would overwrite the value. A wait comes from a real fixture run, which the server lists.
- **There is one roster writer per scenario.** The fixture run's roster file (`arrangeFixtureRun` → `treeRailRoster`)
  and `setRoster` both feed the dev mock roster. Give the full roster (the run's lead and any origin agent) in one of
  them, never in both.

Pure logic goes in a `.ts` module with a `.test.ts` beside it. There are no render tests. Colors come from the `@theme`
tokens, and new UI follows `DESIGN.md`. Write no `Co-Authored-By` or other attribution trailer.

### Task 1: Wire fields on `AttentionItem`
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_channels.go`, `frontend/types/gotypes.d.ts`

Spec "1. Wire". Add to `wshrpc.AttentionItem`, each with a comment in its neighbours' style:
- `Project string json:"project,omitempty"`: the registry name of an item's project when it has no channel.
- `OriginTabId string json:"origintabid,omitempty"`: the origin tab of the run an item names.

Run `task generate`. Never hand-edit `gotypes.d.ts`. This task only declares the fields; Task 2 fills them.

Acceptance:
- `go build ./...` passes.
- `gotypes.d.ts` has `project?: string` and `origintabid?: string` on `AttentionItem`.

### Task 2: The server fills `project` and `origintabid`
**Depends on:** Task 1 (fills the fields it declares)
**Model:** sonnet
**Files:** `pkg/jarvis/attention.go`, `pkg/jarvis/attentioninitiative.go`, `pkg/jarvis/attentioninitiative_test.go`, `pkg/jarvis/attention_test.go`, `pkg/jarvis/attention_due_test.go`, `pkg/jarvis/attention_plan_test.go`, `pkg/jarvis/attention_dag_test.go`

- `Project` is the initiative's `Effort.Project` on every item built from an initiative: the four kinds in
  `attentioninitiative.go` (set it in the shared `card` helper) and `chunk-due` and `plan-review` in `attention.go`. An
  initiative with no project leaves it empty.
- `OriginTabId` is filled in one pass at the end of `BuildAttention`, for every item with a `RunId`, from the
  `OriginTabId` of the run with that id among `in.Channels[*].Runs`. Do not set it per item kind.

Acceptance:
- The new tests pass: `go test ./pkg/jarvis -run 'TestInitiativeItemsProject|TestAttentionDueProject|TestAttentionPlanReviewProject|TestBuildAttentionOriginTab'`.
  They check that each of the six initiative-built kinds carries the initiative's project (and none when it has no
  project), that a run item (a gate and an escalation) carries its run's origin tab, and that an item with no run
  carries none.
- The existing jarvis tests that compare whole items are updated and pass.

### Task 3: `runCardKept`, and the two new scenario files
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/cardgridlayout.ts`, `frontend/app/view/agents/cardgridlayout.test.ts`, `scripts/cdp/scenarios-cockpit-run-picks.mjs`, `scripts/cdp/scenarios-cockpit-lead-stream.mjs`, `scripts/cdp/scenarios.mjs`

Spec "4." (last paragraph).
- Export `runCardKept(run: RunInfo): boolean` from `cardgridlayout.ts`. It is true while the run's dag is unfinished
  (today's rule in `withActiveRunLeads`) or its `land.state` is `pending`, `queued`, `resolving`, or `held` and not
  dismissed. `withActiveRunLeads` uses it.
- Create `scripts/cdp/scenarios-cockpit-run-picks.mjs` and `scripts/cdp/scenarios-cockpit-lead-stream.mjs`, each
  `export default function (kit) { return [] }` with a header comment naming the scenario it will hold
  (`cockpit-run-picks`, `cockpit-lead-stream`) and the spec. Register both in `scenarios.mjs`, beside the other
  `scenarios-*.mjs` imports, with `JARVIS_KIT`, which carries `arrangeFixtureRun` and `teardownFixtureRun`. Later tasks
  fill them; this task adds no steps.

Acceptance:
- `npx vitest run frontend/app/view/agents/cardgridlayout.test.ts` passes, with `runCardKept` cases:
  - a running dag;
  - a done run whose land is pending, queued, resolving, or held;
  - a done run whose held land is dismissed;
  - a landed run;
  - a cancelled run;
  - a run with no dag and no land.
- The existing `withActiveRunLeads` tests still pass.
- `node --check` passes on the three scenario files.

### Task 4: The strip scopes initiative items by project; the attention poll keeps its array
**Depends on:** Task 1 (reads the `project` wire field)
**Model:** sonnet
**Chunk:** Cockpit's Needs-you strip under a one-project filter hides the conductor's check-in, paused and done cards (they name no project); give an initiative item its project
**Files:** `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/needsyoustripmodel.test.ts`, `frontend/app/view/agents/attentionstore.ts`, `frontend/app/view/agents/attentionstore.test.ts`, `scripts/cdp/scenarios-conductor-waiting.mjs`

Spec "2." and "7.".
- `buildNeedsYouRows` scopes an item by its project in this order: an orphaned worker's own project, then
  `a.project`, then `projectpath`, then its channel.
- Export `kindLabel(kind: string, fallback: string): string`, which returns the strip's own label for an attention kind
  (the existing `KIND_LABEL`), or `fallback` for a kind it lacks. Task 6 names a run's wait with it. Do not add a second
  word table.
- `loadAttention` leaves `attentionAtom` untouched when the new list holds the same data as the current one. Use
  `rostershare.ts`'s `sameData` / `keepSameData`, not a new comparer. A failed load stays as it is today.

Acceptance:
- `npx vitest run frontend/app/view/agents/needsyoustripmodel.test.ts frontend/app/view/agents/attentionstore.test.ts`
  passes, with new cases:
  - Under filter "arcterm", an `initiative-checkin` with `project: "arcterm"` shows and one with `project: "other"`
    does not.
  - The same holds for `chunk-due`.
  - Under "all", both show.
  - `kindLabel` returns a known label, and the fallback for an unknown kind.
  - Two loads of equal lists leave the atom's value identical (`toBe`), and a changed list replaces it. Mock the RPC
    as the file's existing tests do.
- **Scenario step** in `conductor-waiting` (`scripts/cdp/scenarios-conductor-waiting.mjs`):
  - Its initiative fixture gets a project, the registered project the scenario's tab sits in.
  - With the Cockpit's project filter (`agent.projectFilter`) set to that project, the strip
    (`[data-needs-you-row]`) still shows the initiative's check-in or paused row.
  - With the filter set to another registered project, it does not.
  - Restore the filter in teardown, as `scenarios-conductor-card.mjs` does.

### Task 5: Who a run's wait belongs to; the outward list
**Depends on:** Task 1 (reads the `origintabid` wire field), Task 3 (fills the `cockpit-run-picks` scenario file it registers)
**Model:** sonnet
**Files:** `frontend/app/view/agents/runwaits.ts`, `frontend/app/view/agents/runwaits.test.ts`, `frontend/app/view/agents/attentionpoller.tsx`, `frontend/app/view/agents/notifysync.tsx`, `scripts/cdp/scenarios-cockpit-run-picks.mjs`

Spec "3." gives the rule and the exact API: `WaitOwner` with `untilMs`, `isRunWait`, `waitOwner`, `RunWaitAtoms`, and
`runWaitAtomsFor(model)`, memoized per model in a WeakMap. Keep those names and shapes, because Task 6 reads them.
- A run wait has a `runid` and is not of kind `ask`.
- Until `rosterSeededAtom` is true, a run wait that names an origin is held without an owner: absent from `owners` and
  from `outward`, and not marked as the person's.
- The person owns it at once when:
  - it has no origin, or its origin is not in the roster;
  - its origin is asleep (`sleeping`) or asking;
  - its origin is idle with no background activity.
- It is held while the origin works (`untilMs` absent).
- While the origin is idle with background activity (`bgactivity.ts`'s
  `backgroundActivity(backgroundTasksByIdAtom[id], null)`), it is held until `untilMs` = first sight + 5 min, then
  it is the person's.
- Once the person's, it stays the person's until its key leaves the list.
- The clock is `model.structuralNowAtom`.
- `outward` keeps its value while its content is unchanged (`rostershare.ts`).

Wiring:
- `AttentionPoller`'s taskbar list uses `outward` instead of `attentionAtom`.
- `NotifySync`'s snapshot (`snapshotOf`) takes `outward`.
- `openNotifyTarget`, `stillWaiting` and every in-app list keep reading `attentionAtom`.

Acceptance:
- `npx vitest run frontend/app/view/agents/runwaits.test.ts` passes, with these cases, each with its expected owner:
  - no origin; origin not in the roster after the seed; origin asleep; origin asking; origin idle with no tasks;
  - origin working: held with no `untilMs`, also past 5 min;
  - origin idle with a Monitor: held with `untilMs` at 4 min, the person's at 5;
  - the person's stays the person's when the origin starts working again;
  - before the seed: held, absent, and not sticky once the seed lands;
  - an `ask` item and a non-run item are never held;
  - `outward` drops exactly the held keys and keeps its identity when nothing changed.
- **Scenario** `cockpit-run-picks`, in the file Task 3 registered:
  - Arrange a fixture origin agent tab, working, in the roster. Then create a fixture run with `arrangeFixtureRun`,
    with `runExtra` `{ origintabid: <that tab> }` (`createrun` takes it), and raise a real `dag-gate` the way
    `lead-card-merge-gate` does (`dagsubmit` + `seedDag`). The server then lists the gate with `origintabid`.
  - Step 1: after `loadAttention`, the item is in `attentionAtom`, and no pet event `needs:<key>` is in
    `petEventsAtom` (`frontend/app/view/jarvis/petstore.ts`). The window is focused, and `routeNotify` sends attention
    to the pet then, never to a toast.
  - Step 2: turn the origin idle at its prompt. The pet event `needs:<key>` arrives within the structural clock's
    tick plus the coalesce window.
  - Each step takes a shot. Teardown with `teardownFixtureRun` restores the roster.

### Task 6: The run card says whose turn
**Depends on:** Task 5 (reads `runWaitAtomsFor`, extends its scenario), Task 4 (names a wait with `kindLabel`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/leadcardmodel.ts`, `frontend/app/view/agents/leadcardmodel.test.ts`, `frontend/app/view/agents/leadcard.tsx`, `frontend/app/view/agents/cockpitsurface.tsx`, `scripts/cdp/scenarios-cockpit-run-picks.mjs`

Spec "4.". A pure function in `leadcardmodel.ts`, `runTurnChip(waits, owners, now)`, takes the run's waits (the
`attentionAtom` items with its `runid` that pass `isRunWait`) and `runWaitAtomsFor(model).owners`. It returns the
card's chip, or none:
- The oldest wait decides the chip, with `+N` when there are more.
- Its word is `kindLabel(item.kind, item.action)`.
- Owned by the person: `<word> · your turn`, warning tone.
- Held: `<word> · <origin name> has it`, muted. The title reads "Comes to you when <name> ends its turn" with no
  `untilMs`, else "Comes to you in N min if <name> doesn't act" (N rounded up from `untilMs - now`).
- An item with no owner (before the seed) gives no chip.

`LeadCardVM.needsYou` also becomes true when the person owns a wait of the run. The chip sits in the header chip row,
beside "N asking you". `cockpitsurface.tsx` passes the waits and owners in. Its Asking tab and un-backgrounding already
read `needsYou`.

Any field added to `LeadCardInput` or `LeadCardVM` is optional. The Office reads `LeadCardVM` (`officedialog.tsx`,
`officeinputs.ts`, `officeinputs.test.ts`), and those files must compile unchanged.

Acceptance:
- `npx vitest run frontend/app/view/agents/leadcardmodel.test.ts` passes, with these cases:
  - no waits gives no chip;
  - a held wait while the origin works gives the muted chip, the turn-end title, and needsYou unchanged;
  - a held wait with `untilMs` gives the "in N min" title;
  - a wait the person owns gives the warning chip and needsYou true;
  - two waits pick the oldest and show `+1`;
  - an unknown kind uses the action word.
- **Scenario steps** appended to `cockpit-run-picks`, on Task 5's fixture run card:
  - While the origin works, the card's chip reads `… has it`.
  - Once it is idle, the chip reads `… · your turn` and the card has the warning border.
  - A run whose land is held still has its card on the grid. Set the land with the fixture's run RPCs as
    `lead-card-merge-gate` drives its land, or use a second fixture run.

  Each step takes a shot.

### Task 7: A kept card's lead keeps its stream
**Depends on:** Task 3 (uses `runCardKept`, fills the `cockpit-lead-stream` file it registers)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/agentsviewmodel.test.ts`, `frontend/app/view/agents/cockpitshell.tsx`, `scripts/cdp/scenarios-cockpit-lead-stream.mjs`, `docs/open-issues.md`

Spec "5.".
- `streamableTranscriptAgents(agents, now, { focusId, keptIds })` also streams an agent whose id is in `keptIds`.
- `AgentStreams` in `cockpitshell.tsx` passes the lead tab ids of every run in `model.lineageAtom` that `runCardKept`
  keeps: the role-lead agents, or `leadTabIds`.
- Plain idle agents are unchanged.
- Add a row to `docs/open-issues.md` "5 · (arcterm) RAM watch". It records:
  - the new long-lived streams: one per kept run's lead past the idle grace, ended when the run finishes and its land
    settles;
  - their bound, from `livetranscript.ts`'s caps (read them; quote the numbers);
  - what to measure in the dev app: the heap with 3 kept idle leads streamed against unstreamed.
  
  Title the row "(arcterm) …".

Acceptance:
- `npx vitest run frontend/app/view/agents/agentsviewmodel.test.ts -t streamableTranscriptAgents` passes, with new
  cases:
  - an idle agent past the grace in `keptIds` is streamed, and one not in it is not;
  - an id is never listed twice.
- **Scenario** `cockpit-lead-stream`, in the file Task 3 registered:
  - A fixture run (`arrangeFixtureRun`) whose lead row in the run's roster file is idle, with `idleSince` well past
    the 5-minute grace.
  - Its run is kept, because its dag is unfinished.
  - The lead's transcript temp file holds a known message.
  - The card's lead transcript shows that message from the live stream (`entriesAtomFor`), not from `previousInfo`.
  - It takes a shot.
- The `agent-streams-offsurface` scenario is untouched and still passes.

### Task 8: A live worker row shows its diff stat; changelog and hand checks
**Depends on:** Task 6 (edits the same run card files and scenario)
**Model:** sonnet
**Chunk:** Cockpit picks into main's cards view
**Files:** `frontend/app/view/agents/leadcard.tsx`, `frontend/app/view/agents/leadcardmodel.ts`, `frontend/app/view/agents/leadcardmodel.test.ts`, `scripts/cdp/scenarios-cockpit-run-picks.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Spec "6.". A `live` task row whose `worker` has an entry in `diffStatsByIdAtom` draws a compact `+a −d` button at the
row's end, in the shape of the lead's chip (`leadcard.tsx`, "Review changes in Diff"). The press stops propagation and
calls the card's `onOpenDiff(worker.id)`. Done and waiting rows are unchanged. If the row needs a pure decision (for
example, which rows show it), put it in `leadcardmodel.ts` with a test.

Then the docs, written from the spec (the other tasks' changes land in the same run):
- `CHANGELOG.md`, in the top section, written for the user. There is no `<!-- big -->`, since no new surface opens.
  - `Changed`: a run's wait reaches the pet and the taskbar only once the session that started the run can't take it.
  - `Changed`: run cards say whose turn a wait is.
  - `Changed`: a run card stays while its land is under way or held.
  - `Changed`: a live worker row shows its diff.
  - `Changed`: an idle lead keeps its transcript on its run card.
  - `Fixed`: under a one-project filter, the Needs-you strip shows that project's initiative cards (check-in, paused,
    done, review, due chunks, plans).
- `docs/hand-checks.md`: one dated `- [ ]` line per motion nobody watched live: the turn chip appearing and switching
  tone, and the worker diff chip appearing.

Acceptance:
- Any new pure case passes with `npx vitest run frontend/app/view/agents/leadcardmodel.test.ts`.
- **Scenario step** appended to `cockpit-run-picks`: on the fixture run card, a live worker row whose worker has a
  `diffStatsByIdAtom` entry shows `+a −d`. That atom is not polled, so the scenario may set it through the store.
  Pressing the button focuses that worker with the Diff surface scoped to it (read the focus and `agentDiffScope` as
  `scenarios-diff-scope.mjs` does). It takes a shot.
