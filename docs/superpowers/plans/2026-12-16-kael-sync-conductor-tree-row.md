# Kael sync: a conductor's runs under its row in the Agent tree

The goal: a conductor's row in the Agent tree holds the orchestrator runs it (or a worker of it) started, nested under
it, and shows its progress: a runs chip that folds them and the initiative's chunk count (`3 runs · 48/59 chunks`).
Ported from `kael/main` `a85d9f618`, `ce0ff7d12` and `86f16f06f` (read them with `git show`; their end state, rebuilt on
`main`'s parts). The spec holds every design call and why (D1–D11), the DOM contract and the scenario's steps: read it
first. Pure logic goes in a `.ts` with a `.test.ts` beside it; no jsdom render tests. Colours only from `@theme`
tokens. Never hand-edit generated files (`task generate`). Lint and format only the paths you touched
(`npx eslint <paths>`, `npx prettier --check <paths>`), and never run prettier on `scripts/**/*.mjs`. On Windows, a Go
test runs as `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test …`. Commits carry no attribution trailer.

Task 1 lands the interfaces every other task builds on, and nothing else. After it the Go stamp, the tree model's logic
and the ordering consumers run side by side, and after the pure row model (Task 3) the rendering and the writes that
reload it. The scenario and the docs run from the start.

**Spec:** `docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-tree run-nesting`

### Task 1: The interfaces: `Run.conductoreffort`, `RunInfo.conductorEffort`, the row fields and the fold toggle
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/runlineage.ts`, `frontend/app/view/agents/runlineage.test.ts`, `frontend/app/view/agents/agenttreemodel.ts`, `frontend/app/view/agents/runlineagestore.ts`

Spec D1, D2 and D4: types and one toggle only. No behaviour changes here: `buildAgentTree` and `runRows` stay as they
are (Task 4 fills them in).

- **`waveobj.Run`** gains `ConductorEffort string \`json:"conductoreffort,omitempty"\``, next to `EffortRef`. Its
  comment says what it is: the bare oid of the autonomous initiative whose conductor, or a worker under it, started the
  run; empty for any other run; set once at creation; the Agent tree nests the run under that conductor by it.
- **`task generate`.** `frontend/types/gotypes.d.ts`'s `Run` gains `conductoreffort?: string`. Commit what it wrote;
  never hand-edit it.
- **`runlineage.ts`:** `RunInfo` gains `conductorEffort?: string`, the bare oid off the lead run's `conductoreffort`.
  `runInfoOf` sets it, and leaves it out when the run has none.
- **`agenttreemodel.ts`**, types only:
  - Export `interface ConductorFold { runs: number; open: boolean; attn: number; live: boolean }`, each field
    commented as in the spec's D2.
  - Add `conductor?: ConductorFold` to the `parent` row variant.
  - Add `depth?: number` to the `lead`, `run`, `worker`, `stage`, `final`, `done` and `queued` variants: the row's own
    level, set only while its run nests under a conductor, left out at the top level. Comment it so.
- **`runlineagestore.ts`:** add `toggleConductorRunsCollapsed(tabId: string)`, which toggles the conductor's tab id in
  `treeFoldsAtom`'s `collapsed`, beside `toggleRunCollapsed`. `openRunFold`'s comment says it opens any key of
  `collapsed`, a conductor's tab id too (Task 7 calls it with one).

Acceptance:

- `runlineage.test.ts`: `conductorEffort` is read off the lead run, and absent when the run has none.
- `npx vitest run frontend/app/view/agents/runlineage.test.ts frontend/app/view/agents/agenttreemodel.test.ts` passes,
  with the second file unchanged.
- `go build ./pkg/waveobj/` succeeds.
- `task check:ts` is clean.

### Task 2: Stamp `conductoreffort` on a conductor's run
**Depends on:** Task 1 (uses the `Run.ConductorEffort` field it adds)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`

Spec D1.

- `applyConductorOrigin` (`wshserver_runs.go`) becomes `(*waveobj.Effort, string, error)`. The string is the bare oid
  (`effortstore.BareOID`) of the conductor's own initiative: the `effortOID` it already settles before
  `applyInitiativeBranch`, which is the tab's, or the sent `--effort` when the tab names none. It is `""` when the
  origin is under no conductor.
- Its one caller, `createRun` (`wshserver_runs.go:494`), sets `run.ConductorEffort` beside `run.EffortRef`.
- Update the function's comment.

Acceptance:

- `TestCreateRunConductorOrigin` asserts `conductoreffort` equals the initiative's bare oid in three cases:
  - the conductor's own run;
  - a run from a worker below it (two levels);
  - the "conductor tab that names no initiative" case, where it is the sent effort's oid.
- `TestCreateRunConductorOriginLeavesOthersAlone` gains a case that asserts it is empty for a person's own Autonomous run
  on an initiative. The run comes from an ordinary tab and sends `Mode: jarvis.RunMode_Orchestrator`, the `EffortOID`,
  `ChunkLabel: "a1"` and `Autonomous` true: `createRun` refuses Autonomous on any other mode, and an effort with no
  chunk. It asserts `Autonomous` and `EffortRef` are set, so the case proves the stamp alone is missing. Give it an
  initiative of its own (`rcEffort`), since a run holds its chunk (EC-CHUNK-BUSY).
- `go test ./pkg/wshrpc/wshserver -run '^(TestCreateRunConductorOrigin|TestCreateRunConductorOriginLeavesOthersAlone|TestCreateRunConductorBranch)$'`
  passes.

### Task 3: The conductor row's view model and its summaries store
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/conductorrowmodel.ts`, `frontend/app/view/agents/conductorrowmodel.test.ts`, `frontend/app/view/agents/conductorsummarystore.ts`

Spec D7 and D8. New files only; nothing imports them until Tasks 6 and 7.

**`conductorrowmodel.ts`** (pure: no React, no jotai, no RPC). It exports:

```ts
export type ConductorSession = { asking: boolean; acting: boolean };
export type ConductorRowView = {
    mark: { tone: LeadMarkTone; pulse: boolean }; // LeadMarkTone from ./leadcardmodel
    word?: "check-in";
    line?: { text: string; tone: "muted" | "warning" | "success"; done: boolean; detail?: string };
    tint: boolean;
};
export function conductorRowView(summary: EffortSummary | undefined, session: ConductorSession, live: boolean): ConductorRowView;
export function conductorReloadKey(agents: readonly Pick<AgentVM, "id" | "conductor" | "effortId" | "state">[]): string;
```

- `conductorRowView` follows the spec's D8 table row for row:
  - The session mark is asking → warning, pulsing; acting → working, pulsing; `live` → working, still; otherwise
    muted, still.
  - Review is `conductorReviewing(summary.conductor, summary.status)` from `@/app/view/jarvis/conductorband`.
  - The check-in line reads `plan grew from ${conductor.baseline} to ${conductor.chunktotal} chunks`.
  - `detail` is `summary.activechunk` where the table says so, left out when empty.
- `conductorReloadKey` returns `""` for a roster with no conductor (an agent with `conductor` true and an `effortId`).
  Otherwise it returns a string that names each conductor's id, initiative and whether its `state` is `working`. So it
  changes when a conductor joins or leaves, or starts or ends a turn, and stays the same when anything else on the
  roster changes.

**`conductorsummarystore.ts`**:

- `conductorSummariesAtom`, a jotai primitive atom `Record<string, EffortSummary>` keyed by bare effort oid (the
  `oref` without `effort:`). It holds only the initiatives that have a `conductor` summary.
- `loadConductorSummaries(): Promise<void>` calls `RpcApi.EffortListCommand(TabRpcClient, {})`. It guards against
  overlapping loads so the newest wins. A failure goes to `console.error` and keeps the last value: never swallowed
  silently.
- `useConductorSummaries(agents: readonly AgentVM[]): void` reloads whenever `conductorReloadKey(agents)` changes to a
  non-empty key.

Acceptance:

- `conductorrowmodel.test.ts` covers each row of D8's table:
  - no summary;
  - kickoff;
  - driving: with and without an active chunk, asking, acting, `live`, idle;
  - checkin: asking, and not asking;
  - paused;
  - stopping;
  - finished on main, and finished on review;
  - an unknown phase.
- It also covers `conductorReloadKey`: empty with no conductor; stable when a non-conductor changes; changes when a
  conductor's state moves between `working` and `idle` and when a conductor leaves.
- `npx vitest run frontend/app/view/agents/conductorrowmodel.test.ts` passes.

### Task 4: Nest a conductor's runs in the tree model
**Depends on:** Task 1
**Model:** sonnet
**Files:** `frontend/app/view/agents/agenttreemodel.ts`, `frontend/app/view/agents/agenttreemodel.test.ts`

Spec D2, D3, D4 and D5. The row fields and `ConductorFold` exist (Task 1); this fills them in.

- **`runRows`** takes the head's depth. With one, it sets:
  - the head to that depth;
  - `worker`, `stage`, `final`, `done` and `queued` rows to the head's depth + 1;
  - a `nested` worker to the head's depth + 2.

  With none it leaves `depth` out, as today.
- **`buildAgentTree`** (signature unchanged) applies D3:
  - Conductors are agents with `conductor` and `effortId` that have their own plain row (`ownRow`); the first in the
    tree's order wins per initiative.
  - Run items whose `run.conductorEffort` names one are held out of the groups. They are laid out after the
    conductor's check rows and before its started agents and waiters, one level deeper than its row: not complete
    first (`runComplete`), then complete, each in tree order.
  - That holds wherever the conductor's own row is drawn: at the top, under the agent that started it (`pushStarted`) or
    under the agent it waits on (`pushWaiters`). One helper lays the runs out for all three.
  - Every row of a nested run carries the conductor's folder as its `project` (the spec's D3, as `pushStarted`'s rows
    carry their origin's).
  - They are counted there (`count`, `attn`, `running`) as a top-level run is, folded or not.
  - Its row's `conductor` fold carries `runs`, `open` (`!folds.collapsed.has(tabId)`), `attn` (its runs' workers that
    need you plus their leads asking) and `live`.
  - A conductor with no runs still gets `conductor` (`runs: 0`).
  - Folded, none of its runs' rows are emitted.
- Update the function's doc comment, and the file header's list of what nests.

Acceptance:

- `agenttreemodel.test.ts` covers:
  - a conductor with two lead runs and one leadless run nests them under it, at depth 1 with their worker, stage,
    final, done and queued rows at depth 2 (a nested extra tab at 3), all carrying the conductor's folder;
  - not complete before complete;
  - the conductor's check rows come before the runs, and its workers (`parentTabId`) after them;
  - a run on the same initiative with no `conductorEffort` stays top-level;
  - a run whose conductor is not on the roster stays top-level;
  - two conductor tabs for one initiative: only the first holds the runs;
  - a conductor whose own row is nested holds its runs one level under it: at depth 1 under the agent that started it
    (`parentTabId`), and at depth 1 under the agent it waits on, its runs' heads are at depth 2 and their workers at 3;
  - a run whose project differs from the conductor's sits and counts in the conductor's folder;
  - folded (collapsed holds the tab id): no run rows, the fold's `attn` counts an asking worker, and the group counts
    are unchanged;
  - a conductor with no runs has `conductor.runs === 0`;
  - with no conductor on the roster, the existing tests pass unchanged.
- `npx vitest run frontend/app/view/agents/agenttreemodel.test.ts` passes.

### Task 5: A nested run belongs to its conductor's item
**Depends on:** Task 1 (uses the `depth` field the `lead` and `run` rows gain)
**Model:** sonnet
**Files:** `frontend/app/view/agents/treeorder.ts`, `frontend/app/view/agents/treeorder.test.ts`, `frontend/app/view/agents/railblocks.ts`, `frontend/app/view/agents/railblocks.test.ts`, `frontend/app/view/agents/pinmodel.ts`, `frontend/app/view/agents/pinmodel.test.ts`, `frontend/app/view/agents/flatlist.test.ts`

Spec D6. The tests build their rows by hand, with `depth` set as the spec's D2 describes.

- **`treeorder.ts`:**
  - `treeItemKey` returns `undefined` for a `lead` or `run` row with `rowDepth(row) > 0`.
  - `agentItemKeys` maps a nested lead's agent to the item it sits in, as it maps a nested `parent`.
- **`railblocks.ts`:**
  - `headsItem` answers the same for `lead` and `run` rows at depth > 0. Its comment says it mirrors `treeItemKey`.
  - `headsPausedRun` is true only for a row that heads its item (`headsItem(r)`). `foldMarks` and `foldedFolderRows` ask
    it of every row of an item, so without this one paused nested run makes the conductor's whole item a paused run and
    a fold hides a working conductor. The comment says so. The agents of a paused nested run count by the state they
    last reported (the spec's D6).
- **`pinmodel.ts`:** `pinAgentRows` keeps every row of a run nested under a pinned conductor with that conductor.
  - The test is the row's own `depth` field, `r.depth != null && r.depth > 0`, not `rowDepth`. `rowDepth` is already 1
    for a top-level run's nested worker (`agenttreemodel.ts` `rowDepth`, which reads `nested`).
  - A top-level run's rows behave as today.
- `flatlist.ts` needs no change: `cutItems` follows `treeItemKey`.

Acceptance:

- `treeorder.test.ts`:
  - a nested lead and a nested run row head no item;
  - `agentItemKeys` gives a nested lead the conductor's `agent:<id>` key;
  - `dropTarget` finds no gap between a conductor and its nested run's rows.
- `railblocks.test.ts`:
  - a folded block keeps a conductor's nested run rows in the conductor's item;
  - a working conductor holding a paused nested run stays drawn in a folded block, in folded Other and in a folded
    folder (`foldedFolderRows`), and so does an idle one with an unread turn in a folded block and a folded folder;
  - Other's divider counts no paused run for that item, and still counts a paused run at the top level.
- `pinmodel.test.ts`:
  - a pinned conductor moves to the top with its nested run's lead, workers and folds;
  - a top-level run's nested extra tab (`nested`, no `depth`) behaves as today.
- `flatlist.test.ts`: in No grouping, a conductor and its nested runs are one item.
- `npx vitest run frontend/app/view/agents/treeorder.test.ts frontend/app/view/agents/railblocks.test.ts frontend/app/view/agents/pinmodel.test.ts frontend/app/view/agents/flatlist.test.ts`
  passes.

### Task 6: Draw the conductor's row and its nested runs
**Depends on:** Task 1 (uses `ConductorFold`, the rows' `depth` and `toggleConductorRunsCollapsed`), Task 3 (uses `conductorRowView` and the summaries store)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agenttree.tsx`

Spec D8, D9, D10 and the DOM contract. Read DESIGN.md (Status, Tooltips, Motion) first. The terminal stack is not
touched: tree rows only (AGENTS.md, Agent surface rules). The rows come from `buildAgentTree`, which Task 4 fills in
beside this task: draw from the row fields and do not depend on its order.

- **`AgentTree`:**
  - Calls `useConductorSummaries(agents)`.
  - Passes `conductor={r.conductor}` to a `parent` row's `ParentRow`, and `depth={rowDepth(r)}` to a `lead` row's.
  - Passes `r.depth` to `RunRow`, `WorkerRow`, `StageRow`, `FinalRow` and `FoldRow` (done and queued).
  - Passes `RunRow`'s `project` only for a top-level run.
- **`ParentRow`**, given `conductor`:
  - Reads its summary from `conductorSummariesAtom` by `agent.effortId`.
  - Builds the view with `conductorRowView(summary, { asking: agent.state === "asking", acting: agent.state ===
    "working" }, conductor.live)`.
  - Draws D9:
    - the `Compass` mark, `data-conductor-mark={tone}`;
    - the `check-in` word, `data-conductor-word`;
    - `asking-tint` while `view.tint`;
    - on the second line, the runs chip (`FoldChip`, `toggleConductorRunsCollapsed`, aria `Show runs` / `Hide runs`,
      word `run` / `runs`; no chip at 0 runs);
    - the asking badge while folded with `attn` > 0. `AskingBadge` takes only `n` today, so give it the
      `data-conductor-asking` attribute through a prop or a wrapper;
    - the count button (`data-conductor-line`, `openOrPeek(model, { kind: "effort", effortId }, e)` with
      `stopPropagation`, `title` as D9, a 10px `Check` with `data-conductor-done` when done);
    - in place of the origin chip, the model and the branch.
  - Sets `data-conductor-row` on the row.
  - A brainstorm attached keeps its `BrainstormTreeLine` in place of the count.
  - With no summary yet, the row has the mark and the chip and no count.
- **Run rows:** `RunRow`, `WorkerRow`, `StageRow`, `FinalRow` and `FoldRow` draw `<Guides depth={level} />` at
  `level = depth ?? <today's level>`: 1, or 2 for a nested worker; a `RunRow` at the top is 0.
  - With `depth` set they pad with `levelPad(level)` (an inline `paddingLeft`). With none they keep today's padding
    class, so a top-level run draws exactly as today: a `RunRow`'s `px-[10px]` is not `levelPad(0)`, which is 11.
  - Each carries `data-tree-depth={level}`, and `FoldRow` carries `data-tree-fold="done"` or `"queued"`.

Acceptance:

- The `conductor-tree` scenario's steps pass in the Final:
  - 1, nested:
    - the mark, the runs chip and the count;
    - the nested leads and run row at depth 1 and their workers at depth 2, in order;
    - the complete run's `[data-tree-fold="done"][data-tree-depth="2"]` and an unfinished run's
      `[data-tree-fold="queued"][data-tree-depth="2"]`;
    - the person's run at the top;
    - the count's title naming the next chunk;
  - 2, folded: the runs leave, `1 asking` shows, and unfolding brings them back, the row below sliding both ways;
  - 4, check-in: the word, the wash and the line;
  - 5, opened: a click on the count opens the initiative's sheet and leaves the focused agent as it was;
  - 6, paused: the muted, still mark, the plain count and no word;
  - 7, finished: the `success` mark, and `D/T chunks done` with its check;
  - 8, gone.
- `run-nesting` still passes.
- `task check:ts` is clean.
- `npx eslint frontend/app/view/agents/agenttree.tsx` and `npx prettier --check frontend/app/view/agents/agenttree.tsx`
  are clean.

### Task 7: The row follows the person's writes, and a link opens the conductor's fold
**Depends on:** Task 1 (uses `RunInfo.conductorEffort`), Task 3 (uses `loadConductorSummaries`)
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/conductorbandview.tsx`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/attentionrun.test.ts`, `frontend/app/view/jarvis/petactrun.ts`, `frontend/app/view/jarvis/petactrun.test.ts`, `frontend/app/view/jarvis/effortstore.ts`, `frontend/app/view/jarvis/effortstore.test.ts`, `frontend/app/view/agents/runopen.ts`, `frontend/app/view/agents/runopen.test.ts`

Spec D4's last point and D7's list of writes.

- **Reload the summaries.** An idle conductor starts no turn when the person pauses it, merges its branch or edits a chunk,
  so `conductorReloadKey` does not change and the row would keep its old mark and count. Call
  `void loadConductorSummaries()` right beside the `void loadBriefingAsync()` that follows each write, and say in the
  comment there that the Agent tree's conductor row reads it:
  - `conductorbandview.tsx` `readAgain`;
  - `attentionrun.ts` `call`: the `conductor-keep-going` / `-resume` / `-ack` / `-stop` case and the `conductor-merge` case;
  - `petactrun.ts`: the `conductor` case and the `merge` case;
  - `effortstore.ts` `mutateEffort`.

  Where a refused act reloads no briefing today, it reloads no summaries either.
- **`runopen.ts` `openRunFromAgent`:** when the run in the lineage (`runs[runId]`) has a `conductorEffort`, call
  `openRunFold(a.id)` for every roster agent with `conductor` and that `effortId`, beside `openRunFold(runId)`. Opening the
  fold of a tab that holds no runs changes nothing. A run with no tab in the tree still opens in Jarvis and opens no fold.

Acceptance:

- `attentionrun.test.ts` and `petactrun.test.ts`: each conductor act and the Merge, landed and held, load the summaries once;
  a refused act, and an act that is no conductor's, load none.
- `effortstore.test.ts`: an edit of an initiative loads the summaries once.
- `runopen.test.ts` (new; it mocks `./runlineagestore` and `@/app/view/jarvis/openref`):
  - a run under a conductor opens its own fold and the fold of that initiative's conductor, then selects the lead;
  - another initiative's conductor, and an agent on the same initiative that is no conductor, stay as they were;
  - a run with no `conductorEffort` opens its own fold only;
  - a run with no tab in the tree opens no fold and goes to Jarvis.
- `npx vitest run frontend/app/view/jarvis/attentionrun.test.ts frontend/app/view/jarvis/petactrun.test.ts frontend/app/view/jarvis/effortstore.test.ts frontend/app/view/agents/runopen.test.ts`
  passes.
- `task check:ts` is clean.
- The `conductor-tree` scenario's steps pass in the Final: 3, linked (the link opens the fold and the lead's row is drawn
  and focused), and 6, paused (a Pause on the band changes the row with no other reload).

### Task 8: The `conductor-tree` scenario, the changelog and the docs
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-conductor-tree.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/guide/jarvis.md`

Spec D11, the DOM contract and "The scenario `conductor-tree`". You run no CDP (an Arc run's agent does not): write
the scenario from the contract, check it with `node --check`, and the Final runs it.

**The scenario.** Model it on `scripts/cdp/scenarios-run-nesting.mjs` (roster through `AC.setRoster`, runs into the
page's object cache, `polishWaitFor`, shots under `cdp-shots/conductor-tree-…`) and
`scripts/cdp/scenarios-conductor-card.mjs` (a real initiative made with `effortcreate` and deleted in teardown,
`effortconductorseed`). It takes `JARVIS_KIT`, which holds `waveService` and `polishWaitFor` both.

- **Fixture:** two initiatives, each with a seeded conductor record:
  - A is handed off, driving, with chunks of which some are done (`effortmutate` status ops) and an active one;
  - B is at its check-in (`checkin: true`, a `baseline` and enough chunks for a `chunktotal` above it).
- **Roster**, in this order, all in one project, so the list (By project, as `verify.mjs` pins it) draws A's item first and
  the rest below it: A's conductor, B's conductor, the person's run, then the runs' other agents:
  - a conductor row for each, with `conductor: true` and `effortId`;
  - for A, three runs with `conductoreffort` = A's bare oid:
    - two with lead tabs and workers;
    - one with workers only;
    - one of the three complete, with done tasks so its `done` fold shows;
    - one unfinished with tasks still to start, so its `queued` fold shows;
    - the lead of one unfinished run is a real tab with nothing running in it (`AC.tabFixtures`' `makeTab`, as
      `scenarios-conductor-card.mjs` makes its conductor's), its row carrying that tab's id and `blockId`: step 3's link
      selects only a tab with a terminal. The other fixture agents carry no block, so no terminal resyncs;
  - a person's run on A with no `conductoreffort`;
  - one of A's run workers asking.
- **Runs and dags:** seed the run, child-run and dag objects into the page's object cache the way `lineageOf`
  (`runlineage.ts`) reads them. `scripts/cdp/scenarios-agent-header.mjs` and `scripts/cdp/scenarios-rail-blocks.mjs`
  seed dags there and show how.
- **Summaries:** after seeding, call `loadConductorSummaries()` from `app/view/agents/conductorsummarystore.ts`
  through the page lib's `mod()`, then wait for the rows.
- **Steps:** the spec's 1 to 8, each with its shot, asserting through the DOM contract's selectors. What the contract does
  not hold is read from the app: the focused agent and the surface off `agentsModel()` (`readLanding` in
  `scenarios-conductor-band.mjs`), and the sheet and its band by that file's selectors.
  - Step 1 includes the nested `done` and `queued` folds at depth 2.
  - Step 2 samples the fold's motion with `scripts/cdp/surfaces-spring/springprobe.mjs`: `startSampler` on the person's
    run's row (a top-level row below A's item), the press on the runs chip, then `readSampler`. `between(samples, "top")`
    and `singleCopy(samples)` hold for the fold, and again for the unfold. Let the first sample window end before the
    second press. A failed check's detail gives the first and last `top` and the number of frames.
  - Step 3 calls `openRunFromAgent(agentsModel(), <run id>)` from `app/view/agents/runopen.ts` through `mod()`.
  - Step 5 presses the count and waits for the sheet with A's title; the focused agent is still step 3's lead.
  - Step 6 presses Pause on the open sheet's band, waits for the server's record to hold `pausedts` (`effortget`), shows
    the Agent surface (`h.goto("agent")`) and waits for the muted mark. It must not call `loadConductorSummaries()`: the
    step proves the act reloads the row (Task 7).
  - Step 7 seeds A's record again with `finished: true` on the main landing and no `pausedts`, then calls
    `loadConductorSummaries()`.
- **Teardown:** restores the roster, closes the real tab (`closeTabs`) and deletes both initiatives. A run that stopped
  half way left initiatives behind: arrange deletes any with the scenario's titles first.
- **Registry:** register it in `scripts/cdp/scenarios.mjs` beside `conductorCardScenarios`, as
  `...conductorTreeScenarios(JARVIS_KIT)`.

**The docs:**

- `CHANGELOG.md`: one line under `### Changed` in the top (`Unreleased`) section, written for the person: in the Agent
  tree a conductor's row now holds the runs it started, nested under it, and shows its progress (a runs chip that
  folds them, and the initiative's chunk count).
- `docs/guide/jarvis.md`: add the Agent tree row to the "Hàng, band và thẻ agent" bullet, in Vietnamese as the guide
  is: the conductor's runs sit under its row, the runs chip folds them, and the chunk count opens the initiative.
- `docs/hand-checks.md` gets no line: step 2 samples the fold's motion, so nothing is left for a person to watch.

Acceptance:

- `node --check scripts/cdp/scenarios-conductor-tree.mjs` passes.
- `node -e "import('./scripts/cdp/scenarios.mjs').then(({ SCENARIOS }) => process.exit(SCENARIOS.some((s) => s.name === 'conductor-tree') ? 0 : 1))"`
  exits 0.
- `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes. It is the test that parses `CHANGELOG.md`.
- The scenario's eight steps are what the Final runs (Tasks 6 and 7 build what they read).
