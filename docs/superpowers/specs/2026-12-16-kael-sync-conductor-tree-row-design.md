# Kael sync: a conductor's runs under its row in the Agent tree

Port of Kael's conductor tree row onto `main`, from three commits on `kael/main` that no sync spec took (Kael sync 12-04
range): `a85d9f618` (the row, its nested runs, the fold, the scenario and its fixtures), `ce0ff7d12` (nest only the runs
a conductor or its worker started, by a `conductoreffort` stamped at creation) and `86f16f06f` (trim the row to its
name and its progress). Read them with `git show <sha>`. The end state of the three together is what is ported, not
each commit in turn. As in every Kael sync nothing merges: the behaviour is rebuilt on `main`'s parts, and `main`'s
shape wins where the two differ.

Builds on `docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md` (the conductor record, its tab's
`session:conductor` / `session:effort`, and `createRun`'s conductor handling, `applyConductorOrigin`) and the brakes
spec beside it (`conductor.Phase`, `EffortSummary.conductor`).

## What the person sees

Today a conductor (an agent tab with `session:conductor`, bound to an initiative) is a plain agent row in the Agent
tree, with an origin chip naming the runs it started, and every orchestrator run it starts is a top-level lead row of
its own. After this change:

- The conductor's row carries a compass mark, its name, and on its second line a runs chip (`3 runs`, which folds them)
  and the initiative's chunk count (`48/59 chunks`, whose tooltip names the next chunk and whose click opens the
  initiative).
- Every orchestrator run the conductor started, or a worker of it started, sits under the conductor's row, one level
  in, with its workers, stages and folds one level further, as a top-level run's rows are today.
- At the check-in the row says `check-in` and takes the asking wash; the count line reads `plan grew from 4 to 9
  chunks`.
- A run a person starts on the same initiative stays a top-level row.

## Decisions

Each call is the lead's (the run is autonomous); the why is under it.

**D1. Runs nest by `Run.conductoreffort`, stamped at creation.**

- `waveobj.Run` gains `ConductorEffort string \`json:"conductoreffort,omitempty"\``. It holds the bare oid of the
  autonomous initiative whose conductor, or a worker under it, started the run, and is empty for any other run. It is
  set once, in `createRun`, and never changed.
- The value is the conductor's own initiative: the oid `applyConductorOrigin` already resolves for the branch landing
  (the tab's `session:effort`, else the sent `--effort` when the conductor's tab names none), as a bare oid.
- `applyConductorOrigin` returns it beside the initiative record: `(initiative *waveobj.Effort, conductorEffort string,
  err error)`. It returns `""` for a run whose origin is under no conductor. `createRun` sets `run.ConductorEffort`
  beside `run.EffortRef`.
- Why the stamp and not `origintabid`:
  - A conductor whose tab was closed reopens in a new tab (Run autonomously again), so the old runs' origin tab is gone.
  - A run a conductor's worker starts names the worker's tab, not the conductor's.
  - A person's own Autonomous run on the initiative must not nest (Kael measured 44 of 181 initiative-linked runs in
    his store as human-started Autonomous).
- A run created before this change has no stamp and stays a top-level row. There is no backfill: telling a conductor's
  run from a person's after the fact is what the stamp exists to avoid.

**D2. No new tree row kind.**

- A conductor is a `parent` row with a `conductor` fold, as a brainstorming agent's row carries its `checks` fold.
- A nested run's rows are the kinds they are today (`lead`, `run`, `worker`, `stage`, `final`, `done`, `queued`), each
  with `depth`: that row's own level.
  - The head row (`lead` or `run`) is one level under the conductor's row: 1 under a top-level conductor.
  - Its `worker`, `stage`, `final`, `done` and `queued` rows are one level further.
  - A `nested` worker (a task's extra tab) is two levels further.
  - `depth` is left out on a top-level run's rows, where today's fixed levels hold.
- Why: `main`'s tree feeds three list modes, the hand-set order, pinning, By work blocks and their folds, keyboard
  navigation and @-mentions, all switching on row kinds. Kael's `conductor` and `landed` kinds would touch every one
  of them, while main's `checks` fold already shows the shape.
- The fold:

  ```ts
  // a conductor's fold of the runs nested under it (agenttreemodel.ts)
  export interface ConductorFold {
      runs: number;   // the runs nested under it, folded or not
      open: boolean;  // !folds.collapsed.has(<conductor tab id>)
      attn: number;   // what waits on you inside those runs: their workers that need you and their leads asking
      live: boolean;  // a run under it is not complete (runmodel.ts runComplete)
  }
  ```

  The parent row variant gains `conductor?: ConductorFold`.

**D3. Which agent is a conductor, and where its runs go.**

- An agent is a conductor in the tree when:
  - `AgentVM.conductor` is true and `effortId` is set;
  - it has a plain row of its own (`ownRow` in `buildAgentTree`);
  - it is the first such agent in the tree's order for its initiative.

  `buildAgentTree`'s signature does not change: everything it needs is on `AgentVM`.
- A run (a lead item or a leadless run item) whose `RunInfo.conductorEffort` names a conductor's initiative is not a
  top-level item. Its rows sit under the conductor's row, in this order:
  1. after the conductor's check rows;
  2. before the workers it started and the agents waiting on it (main's nesting by origin and by wait);
  3. one level deeper than the conductor's row, wherever that row is drawn.
- The runs are ordered unfinished first, then complete ones (`runComplete`), each in the tree's order.
- A nested run sits in the conductor's folder, whatever its own project (a branch-landing run's checkout is the
  initiative's tree). Every row of it carries that folder as its `project`, as the rows `pushStarted` lays out carry
  their origin's, so `flatlist.ts` `withWhere` and `treeorder.ts` `dropTarget` read the conductor's folder. It counts
  there (`count`, `attn`, `running`) folded or not, as main's nested quick runs do.
- A run whose conductor has no plain row on the roster stays a top-level row, as today. This covers a closed
  conductor tab, and two tabs flagged for one initiative, where only the first holds the runs.

**D4. The fold folds the runs only.**

- The runs chip toggles the conductor's tab id in `TreeFolds.collapsed`, the set that already holds folded runs by run
  id. A new `toggleConductorRunsCollapsed(tabId)` in `runlineagestore.ts` does the toggle. The fold is open by default.
- Folded, the conductor's row shows `N asking` (`AskingBadge`) beside the chip when `attn` > 0.
- The workers it started (`wsh agents start`) keep nesting under it as main nests any agent's workers, with no fold.
  Kael's chip fallback (`N agents` with no runs) is not taken: with no runs there is no chip.

**D5. Kael's landed fold is not taken.**

On `main` a landed orchestrator run's lead tab closes (`pkg/orchestrate/leadclose.go`), so a landed run leaves the
tree on its own. A complete run whose sessions are still open sits last under the conductor (D3), and its own `done`
fold already folds its finished rows.

**D6. A nested run belongs to the conductor's item.**

- `treeorder.ts` `treeItemKey` returns `undefined` for a `lead` or `run` row whose `rowDepth` is above 0. So a nested
  run is no item of its own: it moves with its conductor in a drag, the hand-set order, By work blocks and the folds of
  blocks.
- `agentItemKeys` maps a nested lead's agent to the conductor's item.
- `railblocks.ts` `headsItem` gives the same answer as `treeItemKey`.
- `pinmodel.ts` `pinAgentRows` keeps every row of a nested run with its conductor, so a pinned conductor moves to the
  top with its runs.

**D7. The conductor's summary comes from `EffortListCommand`, reloaded per conductor turn.**

- A small store, `conductorsummarystore.ts`, holds the effort summaries of initiatives that have a conductor, by bare
  oid. It loads them with `EffortListCommand`.
- The tree loads them when the roster's conductors change. A conductor appears or leaves, or one starts or ends a turn
  (its `state` enters or leaves `working`). The conductor writes chunk statuses, notes and new chunks in its turns, and
  the engine never ticks a chunk on its own (`Run.EffortRef` is advisory), so a turn's end is when the count moves.
- The key that decides a reload is pure: `conductorReloadKey(agents)` in `conductorrowmodel.ts`.
- A failed load logs and keeps the last summaries; it is never silently dropped.
- Why not the briefing, which the Cockpit card's `conductorLine` reads:
  - it is `JarvisStateCommand`, a walk of every ledger measured at about 14 s on a warm corpus;
  - nothing outside the Brief reloads it, so the count would freeze at its first load.
- Why not Kael's `effort:update` event: `main` has none.
- `EffortListCommand` is a store read through the same `jarvisstate.EffortSummaryOf` projection, so a reload per turn
  costs little.
- The Cockpit card keeps reading the briefing; moving it onto this store is left for later (see the report).

**D8. The row's look (the pure part is `conductorRowView` in `conductorrowmodel.ts`).**

Input: the summary (or `undefined` while none is loaded); the session, `{ asking: agent.state === "asking", acting:
agent.state === "working" }`; and `live` from the fold. Output:
`{ mark: { tone: LeadMarkTone; pulse: boolean }; word?: "check-in"; line?: { text; tone: "muted" | "warning" |
"success"; done: boolean; detail?: string }; tint: boolean }`.

- **Session mark** (kickoff, driving, and with no summary): asking gives `warning`, pulsing; acting gives `working`,
  pulsing; `live` gives `working`, still; otherwise `muted`, still. The tones are `main`'s `LeadMarkTone`, so Kael's
  accent becomes the green a working lead's mark wears.
- Per phase (`summary.conductor.phase`, `conductor.Phase`'s words):

  | phase | mark | word | line | tint |
  |---|---|---|---|---|
  | none (no summary yet) | session | none | none | no |
  | `kickoff` | session | none | `kickoff`, muted | no |
  | `driving` | session | none | `D/T chunks`, muted, detail = `activechunk` | no |
  | `checkin` | warning, still | `check-in`, unless asking | `plan grew from <baseline> to <chunktotal> chunks`, warning | yes |
  | `paused`, `stopping` | muted, still | none | `D/T chunks`, muted, detail = `activechunk` | no |
  | `finished`, on review (`conductorReviewing`) | muted, still | none | `D/T chunks`, muted | no |
  | `finished`, otherwise | success, still | none | `D/T chunks done`, success, done | no |
  | an unknown phase | session | none | `D/T chunks`, muted | no |

  `D/T` is the summary's `done` / `total`, as the Brief counts them. The check-in line uses the conductor's
  `baseline` and `chunktotal`, the counts Arc's check-in compares.
- Paused, stopping and review carry no word on the row: the band and the Waiting on you cards already say them (Kael
  `86f16f06f`).

**D9. Where the parts sit in `ParentRow`.**

- **Mark slot:** a lucide `Compass` (12px, `strokeWidth` 1.8, `LEAD_MARK_CLASS[tone]`, `pulse-dot` while pulsing).
  It stands in place of the runtime or sleep glyph, asleep too, where it is muted; the dimmed name already says
  asleep. A conductor that failed to start keeps `failedBadge` on its name line as any row does.
- **Name line:** unchanged, plus the `check-in` word (`text-warning`, the size and weight of the row's other words)
  before the unread badge.
- **Second line:**
  - The runs chip (`FoldChip` with label `N`, word `run` / `runs`, aria `Show runs` / `Hide runs`), then the asking
    badge while folded with asks, then the count button.
  - These stand in place of the origin chip, the model and the branch. The runs it started are under it, and its
    progress is what the line is for.
  - The line keeps the moved mark, the where label, the draft word, the ask and compact notes, `waiting on`, and the
    checks, subagents and tasks chips and the columns.
  - While a brainstorm is attached (the kickoff is one), its `BrainstormTreeLine` stands where the count would, as it
    stands in place of the model on any agent's row.
- **The count:**
  - It is a button, `text-[10.5px]`, in the line's tone, with a 10px `Check` before the text when done. It underlines
    on hover.
  - Its click opens the initiative through the one router, `openOrPeek(model, { kind: "effort", effortId }, e)`, and
    does not select the row.
  - Its `title` is `Open the initiative`. With an active chunk the title is `Next: <activechunk>`, a blank line, then
    `Open the initiative`: a heading and its detail, as DESIGN.md's tooltips read.
- **Check-in:** the row takes `asking-tint`, the breathing wash an asking row wears.
- **Not taken from Kael:**
  - the trim of the title line's chips and pane tag (`86f16f06f`): `main`'s name line holds no chips for a non-lead,
    and the pane tag stays;
  - `openBeside` (the workspace pane): not on `main`;
  - `DrawCheck`: not on `main`, so a plain `Check`.
- Colours only from `@theme` tokens.

**D10. Nested run rows draw at their `depth`.**

- `lead` rows pass `rowDepth(r)` to `ParentRow`, which already pads and draws guides by depth.
- `RunRow`, `WorkerRow`, `StageRow`, `FinalRow` and `FoldRow` (done and queued) pad with `levelPad(level)` and draw
  `<Guides depth={level}>` at `level = r.depth ?? <today's fixed level>`.
- Each of those rows carries `data-tree-depth={level}`.
- The terminal stack is untouched: this is the tree only (AGENTS.md, Agent surface rules).

**D11. The scenario carries its own fixture.**

- `conductor-tree` follows `main`'s Agent-tree harness, as `run-nesting` and `conductor-card` do:
  - the roster goes through `AC.setRoster`;
  - the runs and dags go into the page's object cache (`WOS.setObjectValue`);
  - the summary comes from a real initiative (`effortcreate`, chunk statuses through `effortmutate`) with a conductor
    record seeded through the dev door `effortconductorseed`;
  - the store reloads through `loadConductorSummaries()`, imported with the page lib's `mod()`.
- Kael's `conductors` cockpit fixture and its devmock loading of `{ agents, efforts, runs, dags }` are not taken: main's
  devmock loads a roster array only, and main's tree reads no fixture efforts.

## DOM contract (what the scenario reads)

| What | Where |
|---|---|
| a conductor's row | `[data-agent-row="<tab>"][data-conductor-row]`, with `data-tree-depth` |
| its mark | `svg[data-conductor-mark="<tone>"]` inside the row; `pulse-dot` in its class while pulsing |
| the runs chip | the row's `button[aria-label="Hide runs"]` (open) or `"Show runs"` (folded), `aria-expanded`, `title` `N runs` |
| the asking badge | the row's `[data-conductor-asking]`, text `N asking` (`AskingBadge` takes only `n` today: it gains the attribute through a prop or a wrapper) |
| the count | the row's `button[data-conductor-line]`, its text the line, its `title` as D9 |
| the word | the row's `[data-conductor-word]`, text `check-in` |
| the check-in wash | `asking-tint` in the row's class |
| a nested lead | `[data-agent-row="<lead tab>"][data-tree-depth="1"]` |
| a nested run with no lead | `[data-agent-run-row="<runId>"][data-tree-depth="1"]` |
| a nested worker | `[data-agent-row="<worker tab>"][data-tree-depth="2"]` (or `[data-tree-task]` with no agent) |
| a nested fold | `[data-tree-fold="done"]` / `[data-tree-fold="queued"]` with `data-tree-depth` |

## The scenario `conductor-tree`

The steps, each with a screenshot:

1. **Nested.**
   - The conductor's row is drawn with the compass, the runs chip reading `3 runs` (its title) and the count reading
     `D/T chunks`, `D` and `T` being the fixture initiative's.
   - Its three runs' rows sit under it:
     - two with a lead in the roster: the lead at depth 1, its workers at depth 2;
     - one with no lead: its run row at depth 1.
   - The unfinished runs come before the complete one.
   - The nested runs' folds draw at depth 2: the complete run has done tasks, so its
     `[data-tree-fold="done"][data-tree-depth="2"]` shows; an unfinished run has tasks still to start, so its
     `[data-tree-fold="queued"][data-tree-depth="2"]` shows.
   - A run on the same initiative with no `conductoreffort` (a person's run) is a top-level row at depth 0.
   - The count's title names the initiative's next chunk.
2. **Folded.**
   - The runs chip folds the runs: the nested rows leave the tree and the chip's label becomes `Show runs`.
   - A worker under one of the runs is asking, so the row shows `1 asking`.
   - Unfolding brings the rows back.
3. **Check-in.**
   - The second initiative's conductor (record seeded with `checkin`) reads `check-in`, has the asking wash and its
     count line reads `plan grew from <baseline> to <chunktotal> chunks`.
   - The first conductor shows no word.
4. **Gone.** With the conductor's tab gone from the roster, its runs are top-level rows at depth 0.

## Checks

- **Go:** `TestCreateRunConductorOrigin` checks that `conductoreffort` is the initiative for:
  - the conductor's run;
  - a worker's run;
  - a conductor tab that names no initiative, where it is the sent effort.

  `TestCreateRunConductorOriginLeavesOthersAlone` checks that a person's run with `--effort` on the same initiative and
  Autonomous on has none.
- **Vitest:**
  - `runlineage.test.ts`: `conductorEffort` read off the lead run.
  - `agenttreemodel.test.ts`: the nesting, the order, the fold, the counts and the depths.
  - `conductorrowmodel.test.ts`: every row of the D8 table, and `conductorReloadKey`.
  - `treeorder.test.ts`, `railblocks.test.ts`, `pinmodel.test.ts` and `flatlist.test.ts`: D6.
- **Live:** the Final runs `conductor-tree` and `run-nesting` (the nesting rules it shares).
- **By hand** (`docs/hand-checks.md`): the fold's motion on a real conductor, the one thing the Final's end-state
  screenshots cannot show. A real conductor's runs nesting is covered by the Go stamp test and the scenario.

## Docs

- `CHANGELOG.md`, `Changed`: in the Agent tree a conductor's row now holds the runs it started, nested under it, and
  shows its progress: a runs chip that folds them, and the initiative's chunk count.
- `docs/guide/jarvis.md`: the "Hàng, band và thẻ agent" bullet (Vietnamese, as the guide is) gains the Agent tree row.
