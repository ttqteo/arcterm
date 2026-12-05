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
- **The doubling check-in** (`Conductor.CheckIn`): when a chunk is added and the chunk total reaches twice
  `Baseline`, Arc sets `CheckIn`. While it is set, starts are refused as for a pause (EC-CONDUCTOR-CHECKIN).
  - **Keep going** resets `Baseline` to the total, clears `CheckIn` and owes `check-in: keep going`.
  - **Stop** clears it, owes `check-in: stop`, and the conductor writes its report and finishes.
  - The count is code's, not the conductor's.
- **Usage limits:** `main` already pauses a run whose agent hits a usage limit (`runpause.PauseForLimit`,
  `wshserver_runlimit.go:55`) and resumes it at the reset `claudequota` reads.
  - When the conductor itself stops on a usage-limit StopFailure, or one of its runs is paused By_Limit, its starts
    are refused until the reset.
  - That is a third brake field, `Conductor.UsageUntil` (unix ms, from `runpause.LimitResumeAt`). It is cleared by
    the run queue's loop at the reset, which owes `usage limit reset`.
  - Not taken: Kael's status-line reading (`noteUsage`). `main` reads the limit from the StopFailure and the quota
    endpoint already.
- **A parked chunk is a blocked chunk:** the conductor sets `blocked` with a note. `main`'s Waiting already shows
  blocked chunks, and moving one back owes `chunk unblocked` (spec 1).
- Chunk status stays editable by the person while the conductor drives. Kael made it read-only, which is not taken:
  `main` has no read-only plan, and an edit the person makes reaches the conductor as a line where it matters
  (unblocked, a due day).

**Finishing.**

- `wsh effort finish --report <file>` (the conductor's own terminal only) sets `Finished` and keeps the report on the
  initiative as a note on its record (`Conductor.Report`, the file's text, capped at 20 kB).
- On the main landing it raises a done item. On the branch landing it raises a review item with Merge (spec 3).
- Acknowledge on the done item clears `Conductor`'s brakes. The initiative's status is set `done`, as `main` closes
  any initiative.

**Cards: attention items.**

- New kinds in `pkg/jarvis/attention.go`, built from initiatives with a `Conductor` (`initiativeItems`):

  | Kind | Action | When it shows | Text and buttons |
  |---|---|---|---|
  | `initiative-checkin` | Decide | `CheckIn` | the count and what was added since the baseline (the chunk labels); Keep going, Stop |
  | `initiative-review` | Review | `Finished` with landing `branch` | the branch, its chunks, the diff size, when main was last merged in; Merge, Report |
  | `initiative-done` | Acknowledge | `Finished` with landing `main` | the report's first line; Report, Acknowledge |
  | `initiative-paused` | Resume | `PausedTs` | how long it has been paused, and what is live; Resume. Kael has no such card, but `main`'s Waiting list is where the person looks for "waiting on me", and a pause is one. |

- Every one of them is added to each frontend kind map (`palette-needs.ts`, `sidecarneeds.ts`,
  `needsyoustripmodel.ts`, `notifyevents.ts`) and to `attentionAct`.

**Where it shows.**

- **Jarvis, the initiative row:** a conductor mark and a state word: auto, paused, check-in, review, done. The line
  under the title is the latest chunk note the conductor wrote (`briefrows.ts`).
- **Jarvis, the opened initiative:** a band over the plan (`inlinetrackerview.tsx`) shows:
  - what the conductor is doing now (its card's activity line);
  - where the work lands;
  - the check-in threshold;
  - Go to conductor;
  - the one control the state needs: Pause, Resume, Keep going/Stop, Merge.
- **Cockpit:** no tile and no footer. The conductor is an agent card like any other. Its runs and workers nest under
  it in the Agent tree (chunk 15 and the 11-25 run nesting). Its card carries a small "Conductor: <initiative>" line
  and the paused or check-in word. Why: chunk 13's decision keeps `main`'s Cockpit; a card that says what it is,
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
| `effortauto.NoteChunks` | `conductor.NoteChunks(effort)` from the addChunk op path |
| `effortauto.GateStart` / `GateRun` | `conductor.StartBlocked` in `createRun` and `AgentsStartCommand` |
| `pkg/conductor/usage.go` | `UsageUntil` from `wshserver_runlimit.go` and the conductor's StopFailure; cleared in the run queue loop |
| `jarvis/attentioninitiative.go` | same file in `main`, four kinds |
| `autonomymodel.ts`, `autonomyband.tsx`, `briefinitiatives.tsx` marks | `conductorband.ts(x)` over `inlinetrackerview.tsx`; marks in `briefrows.ts` |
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
  - the four attention kinds.
- Frontend: the band's model and the row's word (`conductorband.test.ts`), and `attentionAct` for the new kinds.
- Live: a scenario with a fixture initiative carrying `Conductor` fields shows:
  - the row's word;
  - the band and its control in each state (auto, paused, check-in);
  - the check-in item's Keep going clearing it on the server.
- By hand: Pause during a real run lets it finish and refuses the next start.
