# Detached commands under the agent that ran them

Date: 2026-12-01 · Brainstorm: `.superpowers/brainstorm/detached-in-tree/brainstorm.json`

## Why

An agent moved a 17.6 GB `curl` download into `wsh detach` so that it would outlive the agent's turn and an arcterm
restart. Once detached, the download showed nowhere in the cockpit. The agent was no longer told when it ended, and the
person could not tell which agent had started it. The person does not need to attach back to the process. They need to
see which agent a detached command is running under.

## What runs today

- `wsh detach` (`cmd/wsh/cmd/wshcmd-detach.go`) starts the command outside arcterm's job object
  (`jobobject.StartDetached`), waits `detachSettle` (1 s), reports the launch with `RecordDetachedCommand`, then
  exits. The child has no PTY. Its stdin is empty, and stdout and stderr go only to the log file.
- wavesrv stores each launch in `wavebase.GetWaveDataDir()/detached.json` (`pkg/devservers/detached.go`): a
  `DetachedLaunch` `{pid, startms, cmd, cwd, log, owner}`. The file keeps the newest 64 launches (`detachedKeep`).
  `owner` is the `ServerOwner` of the block that ran it (`kind`, `blockid`, `tabid`, `name`, `harness`).
- The launches are read in only one place: `readMachineHolders` (`pkg/wshrpc/wshserver/wshserver_devservers.go`) uses
  them to name the owner of a process that **listens on a TCP port**. `machineLister.list` walks only `snap.ports`.
  `holds()` checks the process's creation time against `startms` within 5 s (`detachStartSlackMs`), so a reused pid
  is not mistaken for the launch.
- The Agent tree shows those listening servers as a green server glyph on the agent's row (`rowServers`,
  `treeservers.ts`; `ServerMark`, `statusdot.tsx`). A command such as `curl` listens on no port, so it shows nowhere.
- An agent's background tasks have rows of their own under the agent (`BackgroundTaskRows`, `agenttree.tsx`, built by
  `backgroundTaskRows` in `agenttreemodel.ts`). These rows show only while the agent is live, and only for tasks the
  agent's harness tracks. A click opens a peek (`monitorPeekAtom`, `backgroundtaskpeek.tsx`) that reads an output file
  by path through `readBackgroundTaskOutput` (`subagentsstore.ts`, `GetAgentTranscriptCommand` with `maxlines`).

## Design

### Where it shows

Each detached command an agent ran gets one row under that agent's row, in the same band as the agent's background
tasks, labelled "detached". The row shows while the agent sleeps and after an arcterm restart. A command that listens
on a port also keeps the server glyph it has today. A detached command that a plain terminal ran gets its row under
that terminal's row.

### While it runs

The row shows the command, cut short when it is long, and the time since it started, as a background task row does.
It shows no log line and no activity dot.

### When it ends

When the process exits, the row stays and reads "stopped" ("đã dừng"), with the time arcterm noticed it stop and the
last lines of its log. It goes by itself 5 minutes after arcterm noticed the stop (the person's call, 2026-12-17; it
stayed until dismissed before), or when the person dismisses it, and it does not come back. The agent is sent nothing.

wavesrv is not the parent of a detached process, so it cannot read an exit code. "Stopped" means the pid is absent from
the process list, or it is present with a creation time that was read and lies outside the 5 s slack (another process
reused it). A pid whose creation time cannot be read (access denied, a failed read) leaves the launch as it was: it
never makes a launch stopped. Once written, a stop is final; a launch never reads running again. The stop time is when
wavesrv first saw it stopped. (Agent's call)

The stopped row has one subline under "stopped · <time>": the last non-empty line of the log, cut short when it is
long. It is an ordinary subline, the same height as a background task row's. The full tail is one click away in the
peek.

### Actions on the row

- A click opens the peek on the tail of the log file, the way a background task row opens its output.
- A stopped row has a dismiss button.
- The row has no stop button and no menu item to copy the log path.

### Left to the builder (agreed)

- A new RPC, for example `ListDetachedCommand`, returns every launch in `detached.json` with its owner (renamed to the
  block's current name, as `readMachineHolders` does), whether it still runs (`holds()` against the process snapshot),
  and when it was first seen stopped. The frontend polls it at the cadence of `machineserversstore.ts`.
- Dismissing writes a `dismissed` flag on that launch in `detached.json`. The stop time is written there too, the
  first time wavesrv sees the launch stopped, so it survives a restart.
- A launch is keyed by `(pid, startms)`, not by pid. `RecordDetached` no longer drops an earlier record with the same
  pid: that record is stopped by definition (its pid was reused), and it stays until dismissed. (Agent's call)
- The 64-launch cap stays. When a new launch would pass it, launches go in this order: dismissed ones oldest first,
  then stopped and not dismissed oldest first. A running launch is never dropped; when all 64 are running the cap is
  passed rather than lose one. (Agent's call)
- Launches already in `detached.json` when this ships: on the first read, a launch already stopped is written as
  dismissed, so it never shows. A launch still running shows as usual, so the download that prompted this design
  appears under its agent. The file gains a `v` (or similar) marker so this runs once. (Agent's call)
- The log tail for the peek is read only while the peek is open, reusing `readBackgroundTaskOutput` /
  `GetAgentTranscriptCommand` with `maxlines`. The stopped row's tail is read once, when wavesrv first sees the launch
  stopped, and saved in `detached.json` beside the stop time, so it survives a restart and a temp dir cleanup.
  (Agent's call)
- A running detached command is not agent work. It does not change the agent row's shown state (`backgroundActivity`,
  `shownState`): a sleeping agent with a live download still reads asleep, as the server glyph does today. Detached
  rows do not count toward `TASK_FOLD_AT` and are never folded behind the task chip, since being seen is their whole
  point. (Agent's call)
- Rows attach to a tree row by `owner.tabid`, as `rowServers` does. They do not go through `backgroundTaskRows`, which
  exists only while the agent is live.
- A launch whose tab has closed, so that no tree row holds its `tabid`, shows nowhere. That is acceptable for now.

## Testing

- Go: a unit test for the list. It covers a running launch, a launch whose pid is gone, and a launch whose pid was
  reused (creation time outside the slack). It also checks that the stop time survives a re-read and that a dismissed
  launch drops out of the list.
- Frontend: the pure model that places detached rows under tree rows by `tabid` and orders them gets a `*.test.ts`.
- CDP: a scenario that runs `wsh detach` from an agent with a short command and checks that the row appears under that
  agent with the command and the elapsed time. Once the command exits, the row must read stopped with the last log
  lines, and after dismiss it must be gone.
- `CHANGELOG.md`: one `Added` line.

## Decisions made while planning

Made by the lead of an autonomous run (nobody at the cockpit); each says why.

1. **File format.** `detached.json` becomes `{"v":2,"launches":[…]}`. Today's bare array reads as version 1. A missing
   file reads as version 2 with no launches (a fresh install has nothing to migrate). `RecordDetached` writes back the
   version it read, so a version-1 file stays pending; only `ListDetached` migrates, because only it probes processes.
   Why: the migration needs the process list, and `RecordDetached` should not grow a process probe for a one-time job.
2. **New launch fields.** `DetachedLaunch` gains `StopMs int64 json:"stopms,omitempty"`,
   `Tail []string json:"tail,omitempty"` and `Dismissed bool json:"dismissed,omitempty"`. A launch runs while `stopms`
   is 0; no separate `running` field travels. Why: one source of truth; a running flag beside a stop time can disagree.
3. **Process probe.** `ListDetached` takes a `ProcProbe{Alive func(int32) bool; CreateMs func(int32) (int64, bool)}`
   so tests inject the process list. The OS probe (`devservers_os.go`) reads one `memusage` table per call and asks
   gopsutil for the creation time only of pids the table has. Why: one process snapshot per poll, as `machineLister`
   does; a table per pid would cost a snapshot of every process each time. (Round 2:) `ListDetached` takes
   `*ProcProbe`; nil means the process list could not be read, and then no launch stops, a version-1 file does not
   migrate and nothing is written. Why: a failed read must not pass for "every launch runs" during the one-time
   migration.
4. **Stop rule.** Exactly the spec's: absent from the table, or a creation time that was read and lies outside
   `detachStartSlackMs`. An unread creation time changes nothing. Once `stopms` is set it never clears. Known limit:
   only the root pid `wsh detach` started is judged, so a launcher that hands its work to a child and exits reads
   stopped while the child still runs.
5. **Tail.** On the first stop, `ListDetached` reads at most the last 64 KB of the log, keeps the last 20 non-empty
   lines, each cut to 500 characters, and saves them in `tail`. A missing or unreadable log saves no tail; the stop is
   still written. Why: enough for the row's last line and a peek on a log the temp cleanup removed, while the file
   stays small at 64 launches.
6. **Dismiss.** `DismissDetached(path, pid, startMs)` sets `dismissed`. A launch that is still running is refused with
   an error (the row has no dismiss while it runs, and a running launch must never vanish). A launch no longer in the
   file returns nil: the row's goal, being gone, holds. `ListDetached` leaves dismissed launches out.
7. **Cap.** As the spec orders it; "stopped" for the cap means `stopms` is set. A launch not yet seen stopped counts as
   running and is never dropped. Why: `RecordDetached` has no probe (decision 1), so it trusts what the list wrote.
8. **Wire.** `ListDetachedCommand(ctx) (*CommandListDetachedRtnData, error)` with
   `CommandListDetachedRtnData{Launches []devservers.DetachedLaunch json:"launches"}`, oldest first; and
   `DismissDetachedCommand(ctx, CommandDismissDetachedData{Pid int32 json:"pid"; StartMs int64 json:"startms"}) error`.
   The handler renames each owner to its block's current name with `blockOwners`; when the roster can't be read it
   logs through `logHoldersErr` and keeps the stored owners.
9. **Row words.** Running: the command on the first line, `detached · running · 5m` under it (`formatAgeShort`, as a
   background task). Stopped: the command, `detached · stopped · 14:32:05` (`clockTime` of `stopms`), and a third
   line with the tail's last line, in the background task row's subline style. An empty command reads
   `detached command`. The "detached" label is the subline's first word, so it reads without an icon legend.
10. **Order and place.** An agent's or terminal's detached rows sort by `startms`, oldest first, so a row does not jump
    when it stops. They render after the background task rows in the same band (`BackgroundTaskRows`), are never
    folded and do not count toward `TASK_FOLD_AT`. A terminal row gets the same band with no task rows.
11. **Peek.** The detached row opens the existing `BackgroundTaskPeek` on a synthesized `BackgroundTask`
    (`toolUseId` and `taskId` `detached:<pid>:<startms>`, `status` running or stopped, `outputFile` the log, `startMs`,
    `endMs` the stop time) with a new optional `detached` prop: no Stop button, no lookup in `backgroundTasksByIdAtom`,
    and the saved tail shown when the log reads no lines. Why: reuse the peek's resize, tail-follow and dismiss code
    instead of a second peek.
12. **Poll.** `detachedstore.ts` holds `detachedReadingAtom` and one poll at `machinePollMs(false)` (15 s), skipped while
    the window is hidden, mounted once on the always-mounted Agent surface. Dismiss removes the row at once and calls
    the RPC; a failure logs and reloads the list, so the row comes back rather than silently staying hidden.
13. **Scenario.** `detached-tree` (`scripts/cdp/scenarios-detached-tree.mjs`) records a real short process against a
    fixture agent's real terminal block, through `RecordDetachedCommand` as `wsh detach` does (running `wsh detach`
    itself in the block when the harness can type into it), then checks the running row, the peek, the stopped row
    with its last line, and dismiss.
