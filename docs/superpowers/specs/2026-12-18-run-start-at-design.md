# Start a run at a set time — design

Date: 2026-12-18. Brainstorm: `.superpowers/brainstorm/run-start-at/brainstorm.json`.

## Intent

Long runs and stress runs lag the machine during the day. Today the person waits until evening and starts them by
hand. With this change, they queue a heavy run now and it starts at a clock time, like 22:00, when the machine is
free: `wsh runs start ... --at 22:00`.

Due chunks that run their own check, and repeating jobs, are not part of this. The older chunk-based design
(`docs/superpowers/specs/2026-11-15-scheduled-runs-design.md`) is kept for later as chunk 22 on the initiative
"Runs and workers: bugs and polish".

## What runs today

- The run queue is `runqueue.json` in the data dir (`pkg/runqueue/runqueue.go`). Its loop
  (`pkg/wshrpc/wshserver/wshserver_runqueue.go`) evaluates on every poke and every 15 s (`runQueueTick`), and starts
  one entry at a time through `CreateRunCommand`, under `runs:maxactive`.
- `runqueue.Next` (`pkg/runqueue/rules.go`) picks the first waiting entry that may start: its `After` is empty or
  every run in it landed, and there is room under the cap. An entry still waiting on its `After` does not hold up the
  entries behind it.
- An entry is `RunQueueEntry` (`pkg/wshrpc/wshrpctypes_runqueue.go`): `Id`, `Data`, `Title`, `ProjectPath`, `After`,
  `QueuedTs`, `State` (`waiting` or `blocked`), `Reason`, `BlockedOn`, `Brainstorm`.
- `wsh runs start` has `--queue` and `--after` (`--after` implies `--queue`), and `--autonomous` (a bool; absent, the
  profile decides).
- A queued entry is a row on the Agent tree under its project folder. Its sub-line is built by `queuedMeta`
  (`frontend/app/view/agents/runqueuemodel.ts`): `Queued #2`, `Queued · after <title>`, or `Blocked · <reason>`.
  Hover gives Start now and Remove; right-click adds Run next. `wsh runs list` prints queued entries on top.
- The keep-awake check (`wshserver_keepawake.go`) holds only a Mac awake, and only while runs are active. A Windows
  PC that sleeps at night misses a clock time.

## Decisions

### Setting the time

The time is set only on the command line: `wsh runs start ... --at <time>`. `--at` implies `--queue`, like
`--after`. It takes:

- `22:00`: the next 22:00, tonight if it is still ahead, else tomorrow;
- a weekday and a time: `sat 22:00`, the next such day;
- a full date and time: `2026-12-20T22:00`;
- a delay: `+2h`, `+30m`.

All in the machine's local time. There is no At… button in the New box and no Change time… menu on a row.

### When the time comes

Before its time the entry is not ready. At the time it becomes like any queued entry: it starts when fewer than
`runs:maxactive` runs are active. It never goes over the cap, and it does not wait for heavy jobs to end (its own
heavy commands already queue through `wsh jobslot`).

### Questions at night

With `--at` and no `--autonomous` flag, an orchestrator run is Autonomous: the lead answers its own questions and
writes each call in its report. `--autonomous=false` keeps Ask me. A quick run has no Autonomous mode: its asks wait
for the person.

### The Token burn card

No change. At night a card waits, nobody answers, it ends as Don't spawn, and the agent does the work itself and says
so in its report.

### A missed time

If arcterm was closed, or the PC asleep, at the set time, the entry does not start when arcterm comes back. It is
held, and its row reads `Missed 22:00`. The person presses Start now, or Removes it and queues again with a new
`--at`.

### Where it shows

- The queued row on the Agent tree reads `Queued · at 22:00` before the time (`Queued · at Sat 22:00` when the day
  is not today), then `Queued #N` like any entry once the time has come. A missed entry reads
  `Blocked · Missed 22:00` in the warning tone, as other blocked entries do.
- `wsh runs list` prints the same, and `wsh runs start --at` prints the time it resolved, with the day:
  `queued q-3f2a — starts at Thu 22:00, when fewer than 3 runs are active`.

## Left to the builder

- The entry keeps the time as a field (for example `At`, unix ms) in `runqueue.json`; `runqueue.Next` treats an
  entry before its time as not ready, and it does not hold up the entries behind it, as `--after` does.
- Missed: arcterm first sees the time already passed by more than 15 minutes (the loop ticks every 15 s). The entry
  becomes `blocked` with the reason `Missed 22:00`. An entry late only because the cap is full is not missed.
- `--at` with `--after`: allowed; the entry waits for both.
- Start now ignores the time. Run next moves the entry to the head; it still waits for its time if the time is
  ahead. On a missed entry, Run next clears the time, and the entry then waits for a slot like any entry (Agent's
  call: `RunQueueRunNextCommand` already turns a blocked entry back to waiting, and a kept past time would block it
  again as missed on the next tick).
- Parsing the forms above; a time in the past is refused at the command, with a clear error.
- `task generate` after the wshrpc type change.
- A `CHANGELOG.md` line under Added; `docs/guide/orchestrator.md`'s "Queued starts" section and the
  `wsh runs start` flag row.
- A CDP scenario step that shows a queued row reading `Queued · at <time>` and a missed row.

## Out of scope

- Setting or changing the time in the UI (New box, row menu).
- Repeating runs, cron expressions, and due chunks that start runs (the 2026-11-15 design, kept for later).
- Waiting for the machine to be idle, or for the 5-hour token window.
- Keeping a PC or a Mac awake for a timed run. `pkg/keepawake` does not change: a Mac holds itself awake only while
  runs are active, as today, so a Mac that sleeps before the time misses it, and the entry is held as above.
