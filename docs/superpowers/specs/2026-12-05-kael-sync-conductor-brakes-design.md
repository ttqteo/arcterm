# Kael sync 12-04, chunk 16 (2 of 3): Pause, the check-in, usage limits, the cards, and where it shows

Second of three specs for chunk 16 of Kael sync 12-04 (effort e6cc6bed). It builds on
`2026-12-05-kael-sync-conductor-core-design.md` (the `Effort.Conductor` fields, the line pass) and is built after it.

Fork references (cutoff `902eb174b`): the pipeline design's decisions 9, 15–24
(`git show 902eb174b:docs/superpowers/specs/2026-12-02-autonomous-initiative-pipeline-design.md`). In the fork's code:
- `effortauto.go`: `Apply` Pause/Resume/KeepGoing/Stop/Finish, `NoteChunks`, `GateStart`.
- `pkg/conductor/usage.go`.
- `pkg/jarvis/attentioninitiative.go`.
- Hub: `autonomymodel.ts`, `autonomyband.tsx`, `briefinitiatives.tsx`.
- Cockpit: `conductortile.ts`, `cockpitconductorfooter.tsx`.

## Owner's decisions

- The initiative keeps only Pause, the doubling check-in and the landing, as fields Arc enforces (2026-12-05).
- Cockpit (chunk 13, 2026-12-04): keep `main`'s Cockpit, cards and Office; Kael's conductor tile is not taken there.
  How the conductor shows is decided here.

## Calls made for main's shape

**Arc holds the brakes.**

- **Pause** (`Conductor.PausedTs`): Arc refuses a new run or worker from the conductor or from any of its workers,
  with EC-CONDUCTOR-PAUSED naming Resume. Live runs and workers finish. **Resume** clears it and owes `resumed`.
  - The check is one function, `conductor.StartBlocked(effort)`. It is called from `createRun` (keyed by the
    origin tab's initiative) and from `AgentsStartCommand` (keyed by the caller's tab, or its parent chain up to the
    conductor, at most 8 levels).
  - Why the refusal and not a line: a pause the conductor can overlook mid-turn is not a pause (Kael's decision 21).
  - A tab is under a conductor when it is the conductor's tab or its `agent:parenttab` chain reaches one within 8
    steps. A chain that is longer, loops, or names a tab that is gone is not under one.
  - **The brakes are the person's.** `EffortConductorActCommand` refuses a call whose source block is the conductor's
    tab or one of its workers (the same parent walk as the start check): the conductor cannot lift its own pause.
    Pause is allowed after the hand-off and before the conductor finishes.
- **Four fields join the record** (`waveobj.EffortConductor`; `PausedTs`, `CheckIn` and `Finished` were declared by
  spec 1): `UsageUntil int64` (unix ms; starts are refused before it), `Report string` (the final report's text, capped
  at 20 kB), `Planned []string` (the labels the baseline counted, so the check-in names what was added since) and
  `Stopped bool` (the person chose Stop at the check-in: starts stay refused until the conductor finishes, so a Stop
  cannot be overlooked mid-turn any more than a pause can).
- **The doubling check-in** (`Conductor.CheckIn`): when the chunks that count reach twice `Baseline`, Arc sets
  `CheckIn`. While it is set, starts are refused as for a pause (EC-CONDUCTOR-CHECKIN).
  - **What counts:** `conductor.ChunkTotal`, the chunks that are not skipped, not proposed and not saved for later
    (`Later`). The hand-off's baseline uses the same function, so the two numbers are one count. The effort summary's
    `Total` is a different count (it includes skipped chunks), so every place that shows the check-in's numbers reads
    `ChunkTotal`'s count (the summary's `conductor.chunkTotal`).
  - **Where it is checked:** in `EffortMutateCommand`'s store update, after the ops apply, for any op, so an accepted
    proposal counts as well as an added chunk. It sends no line: the conductor meets the refusal at its next start.
  - **Keep going** resets `Baseline` to the total, sets `Planned` to the counted labels, clears `CheckIn` and owes
    `check-in: keep going`.
  - **Stop** clears `CheckIn`, sets `Stopped` and owes `check-in: stop`; the conductor writes its report and finishes.
    While `Stopped`, starts are refused (EC-CONDUCTOR-STOPPED) and the row's word is `stopping`.
  - The count is code's, not the conductor's.
- **Usage limits:** `main` already pauses a run whose agent hits a usage limit (`runpause.PauseForLimit`,
  `wshserver_runlimit.go:55`) and resumes it at the reset `claudequota` reads.
  - When the conductor itself stops on a usage-limit StopFailure, or one of its runs is paused By_Limit, its starts
    are refused until the reset (EC-CONDUCTOR-USAGE, naming the reset time).
  - That is a brake field, `Conductor.UsageUntil` (unix ms, from `runpause.LimitResumeAt`). `noteUsageLimit` sets it
    for a block of a conductor's tab or of one of its workers that hits the limit (such a block is in no run: run
    worker tabs carry no `agent:parenttab`, so the run-pausing path is unaffected), and for a run it pauses whose top
    run's `OriginTabId` is a conductor's tab or a tab under one.
  - `notifyConductors` clears a `UsageUntil` that has passed and appends `usage limit reset` to `Pending` in the same
    store update. `notifyConductors` runs in the run queue's loop, so this pass is "cleared by the run queue's loop at
    the reset". It sends no lines to a conductor while its `UsageUntil` is ahead: its turn would hit the same limit.
  - Not taken: Kael's status-line reading (`noteUsage`). `main` reads the limit from the StopFailure and the quota
    endpoint already.
- **A parked chunk is a blocked chunk:** the conductor sets `blocked` with a note. `main`'s Waiting already shows
  blocked chunks, and moving one back owes `chunk unblocked` (spec 1).
- Chunk status stays editable by the person while the conductor drives. Kael made it read-only, which is not taken:
  `main` has no read-only plan, and an edit the person makes reaches the conductor as a line where it matters
  (unblocked, a due day).

**Finishing.**

- `wsh effort finish --report <file>` sets `Finished` and keeps the report on the initiative as a note on its record
  (`Conductor.Report`, the file's text, capped at 20 kB).
  - **Who may finish:** `EffortFinishCommand` is refused unless its source block is in the conductor's own tab, and
    before the hand-off. Finishing clears `PausedTs`, `CheckIn` and `Stopped`.
- On the main landing it raises a done item. The branch landing is refused until spec 3 (EC-CONDUCTOR-LANDING), so no
  initiative can reach a review item here: **the review item and its Merge move to spec 3's plan**, which adds
  `initiative-review` on the same code (`attentioninitiative.go`, the kind maps, `attentionact.ts`).
- Acknowledge on the done item clears `Conductor`'s brakes. On the main landing the initiative stays `active` until
  that Acknowledge, which sets its status `done` through the `setStatus` op (`jarvis.ApplyEffortOpsAs`), as `main`
  closes any initiative, so the status note and the `effort-status` event are written as for any status change. A
  `done` initiative raises no card.

**Cards: attention items.**

- New kinds in `pkg/jarvis/attention.go`, built from initiatives with a `Conductor` (`initiativeItems`). Three are
  built in this spec; `initiative-review` is spec 3's (see Finishing):

  | Kind | Action | When it shows | Text and buttons |
  |---|---|---|---|
  | `initiative-checkin` | Decide | `CheckIn` | the count and what was added since the baseline (the chunk labels, from `Planned`); Keep going, Stop |
  | `initiative-review` (spec 3) | Review | `Finished` with landing `branch` | the branch, its chunks, the diff size, when main was last merged in; Merge, Report |
  | `initiative-done` | Acknowledge | `Finished` with landing `main` | the report's first line; Report, Acknowledge |
  | `initiative-paused` | Resume | `PausedTs` | how long it has been paused, and what is live (the runs still working whose `OriginTabId` is the conductor's tab; workers are not in the attention input, the band shows them from the roster); Resume. Kael has no such card, but `main`'s Waiting list is where the person looks for "waiting on me", and a pause is one. |

- **The done card keeps both buttons:** Acknowledge (the first act) and **Report** (the second act, kind `open`), which
  opens the initiative, where the band shows the report's text. The report has no page of its own.

- Every one of them is added to each frontend kind map (`palette-needs.ts`, `sidecarneeds.ts`,
  `needsyoustripmodel.ts`, `notifyevents.ts`) and to `attentionAct`.

**Where it shows.**

- **Jarvis, the initiative row:** a conductor mark and a state word: kickoff, auto, paused, check-in, stopping, done.
  The word comes from `conductor.Phase` through the effort summary (`jarvisstate.go`), which gains `conductor:
  {phase, landing, tab, note, chunkTotal, baseline}`. `review` is spec 3's word. The line under the title is the
  newest chunk note whose `Session` is `agent:<conductor tab>` (`briefrows.ts`).
- **Jarvis, the opened initiative:** a band over the plan (`conductorbandview.tsx`, mounted through
  `InitiativeDetail`'s `band` slot, with its pure model in `conductorband.ts`) shows:
  - what the conductor is doing now (its card's activity line);
  - where the work lands;
  - the check-in threshold;
  - Go to conductor;
  - the one control the state needs: Pause, Resume, Keep going/Stop, Acknowledge (a finished conductor on main). The
    band's **Merge** moves to spec 3 with the review item;
  - once the conductor finished, its report's text: the first lines, with the rest folded.
- **Cockpit:** no tile and no footer. The conductor is an agent card like any other. Its runs and workers nest under
  it in the Agent tree (chunk 15 and the 11-25 run nesting). Its card (`AgentRow`, drawn by `cockpitsurface.tsx`)
  carries a small "Conductor: <initiative title>" line and the paused, check-in or stopping word, read from
  `session:conductor` on the tab (a `conductor` flag on the roster row, read where the row reads `session:effort`) and
  the initiative's summary. Why: chunk 13's decision keeps `main`'s Cockpit; a card that says what it is,
  plus the band in Jarvis, shows the same thing without a second layout.
- The phone (remote mode): not in this chunk. Propose after the hand check.

## Not taken

- Kael's states `usage`, `stopped`, `review` and `done` as states: they are the fields above.
- Read-only chunk status while driving.
- The Cockpit conductor tile, its Pause card, and the footer (chunk bar, Now/Next).
- The phone's Keep going/Stop/Acknowledge (`wshserver_remoteinitiative.go`).

## Fork file to main file

| Fork | Main |
|---|---|
| `effortauto.Apply` Pause/Resume/KeepGoing/Stop/Finish/Ack | `wshserver_conductor.go` `EffortConductorActCommand{effort, action}` on the fields |
| `effortauto.NoteChunks` | `conductor.NoteChunks(effort)` from `EffortMutateCommand`'s store update, after any op |
| `effortauto.GateStart` / `GateRun` | `conductor.StartBlocked` in `createRun` and `AgentsStartCommand` |
| `pkg/conductor/usage.go` | `UsageUntil` from `wshserver_runlimit.go` and the conductor's StopFailure; cleared by `notifyConductors` in the run queue's loop |
| `jarvis/attentioninitiative.go` | same file in `main`, three kinds (`initiative-review` is spec 3's) |
| `autonomymodel.ts`, `autonomyband.tsx`, `briefinitiatives.tsx` marks | `conductorband.ts`, `conductorbandview.tsx` in `InitiativeDetail`'s band slot; marks in `briefrows.ts` |
| `conductortile.ts`, `cockpitconductorfooter.tsx`, `conductorrow` | not taken; one line on the agent card (`agentrow.tsx` / card model) |

## Docs and changelog

- `CHANGELOG.md` `Added` (one line, not big): Pause, the check-in and the cards for an autonomous initiative.
- The guide section from spec 1 gains Pause, the check-in, usage limits and the cards.

## Checks

- Go:
  - `conductor.StartBlocked` for pause, check-in and usage, from a conductor and from a worker two levels down;
  - `NoteChunks` at exactly 2× the baseline;
  - each act and its line;
  - `UsageUntil` set and cleared;
  - the three attention kinds.
- Frontend: the band's model and the row's word (`conductorband.test.ts`), and `attentionAct` for the new kinds.
- Live: a scenario with a fixture initiative carrying `Conductor` fields shows (the fixtures come from a dev-only
  `EffortConductorSeedCommand`, which sets or clears an initiative's `Conductor` record and is refused outside the dev
  app, as `SessionIdeasSeedCommand` is; so the check-in's Keep going and the band's Pause change the server's record
  and the scenario reads it back):
  - the row's word;
  - the band and its control in each state (auto, paused, check-in);
  - the check-in item's Keep going clearing it on the server.
- By hand: Pause during a real run lets it finish and refuses the next start.
