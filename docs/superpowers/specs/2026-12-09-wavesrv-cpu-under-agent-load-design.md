# wavesrv CPU under agent load — design

Initiative d59a11ce (Kael sync: bugs and polish), chunk 20. The person's wavesrv burns ~0.9 core on average (up to 3)
while agents work; agentedits (c7e364988) explained about a quarter. This spec names what burns the rest, measured on
the running app, and the fix for each cause. Every fix removes work that need not be done or re-reading of what has not
changed. None of them polls less often or later.

## What was measured (before)

The running app: arcterm 1.17.0, installer `arcterm_1.17.0_e869a4a16-fast` (commit e869a4a16, 2026-12-09 17:11, 44
commits behind main at cf03209bf), wavesrv started 2026-12-09 17:23, built from the release-build worktree. pprof on
:6060. Profiles taken 21:38–21:42 with several agents and orchestrator runs working.

- **Process counters** (`Win32_Process`, 30 s sample): **0.36 core** (kernel 0.24, user 0.12); **42 MB/s read** in
  **10,100 read ops/s**, 2,900 other ops/s. Lifetime (4 h 17 min): 5,742 CPU s (0.37 core average), **kernel 3,617 s
  vs user 2,162 s**, 609 GB read in 154 M read ops. Kernel time is most of the burn, so the fix is mostly about the
  reads.
- **CPU profiles** (3 × 30–60 s). On Windows, Go's profiler also counts threads blocked in syscalls (pty reads,
  ReadDirectoryChangesW, IOCP waits), which made the raw totals 770–840 %. With those blocked stacks left out, the Go
  side is 0.2–0.6 core:
  - Profile 1: 10.6 s of 30 s (0.35 core) in **one dag cancel**: `settleEndedRun → cancelDag → removeTaskTree` per
    task `→ CleanupTaskWorktree → reapLaneWorkers → reapTreeHolders → wstore.GetChannelRuns`. That decodes every run
    of the channel (4,255 rows, 417 ms in SQL alone, more in mapstructure) once per task tree.
  - Profiles 2–3: a spread with no single hot spot. `selectRuns`/`GetRunsByStatus` (runregulator, run queue, keepawake),
    `GatherAttention` (council.List), jobmeter, transcript tailing, `GitChangesCommand`, roster facts.
- **Allocation profile** since start: **378 GB allocated in 4 h 15 min (~25 MB/s)**, which drives GC and reads.
  - `council.List` from `GatherAttentionFromLedger`: **117 GB (31 %)**. It reads and JSON-decodes all 71 council
    files (6.2 MB) on every attention gather, ~1.2 times a second (`GetAttentionCommand` polls plus the remote pusher
    every 5 s): ~7.5 MB/s of file reads for files that almost never change.
  - `wstore.GetChannelRuns` (full decode, no shared cache): **34 GB (9 %)**. Callers: `reapTreeHolders` 11 GB,
    `GetChannelRunsCommand` 9.7 GB, `taskStartBase` 7.8 GB, `jarvis.DagChildRuns` 4.1 GB, the volunteer ledger 1.2 GB.
  - Transcript readers under `~/.claude/projects`: `GetAgentTranscriptCommand` 12 GB (`outgoingLine` on every line,
    also the ones dropped from the tail window, 4 GB), `GetTranscriptUsageCommand` 7.6 GB, `GetCacheStatusCommand`
    6.4 GB. The last two re-read and re-parse the whole transcript and every subagent transcript on each call, changed
    or not.
- **SQLite full-table scans** (benchmarked on a copy of the live `waveterm.db`, 120 MB: `db_run` 4,949 rows / 45 MB,
  `db_dag` 218 rows / 31 MB). Every run and dag query filtered on a JSON field other than `channeloid` scans the whole
  table and parses every row's JSON:

  | query | before | with an index |
  |---|---|---|
  | `GetRunsByStatus` (status IN …) | 132 ms, SCAN db_run | 0.5 ms |
  | `GetRunsByLandState` | 124 ms, SCAN db_run | <0.1 ms |
  | `GetRunsAwaitingOriginNotice` | 128 ms, SCAN db_run | 12 ms |
  | `GetDagsByStatus` | 109 ms, SCAN db_dag | <0.1 ms |

  These run on every runregulator tick, run-queue poke (one per run write), keepawake tick, watchdog tick (five dag
  statuses plus held lands and the land line), worker-slot check and run start. The read counter's 42 MB/s matches
  about one 45 MB `db_run` scan per second, served from the OS file cache. That is the kernel time.

## Decisions

### 1. Index the JSON fields the run and dag queries filter on

A new migration `000030_runindexes` adds expression indexes `idx_run_status` (`json_extract(data, '$.status')`),
`idx_run_landstate` (`'$.land.state'`), `idx_run_originnotify` (`'$.originnotify'`) on `db_run` and
`idx_dag_status` (`'$.status'`) on `db_dag`. The down file drops them.

Why: the scans are the largest single source of the reads and kernel time, and an index removes the work instead of
running the polls less often. SQLite matches an expression index by expression tree, so the existing queries use it
unchanged (verified with EXPLAIN QUERY PLAN on the live copy). Cost: four small indexes, built once at the migration
(well under a second each on the 45 MB table), and an index update on each run or dag write, which is negligible next
to the JSON write itself.

Left out on purpose: `GetWorkflowScanRuns` (only a user's scan command reads it), `GetDagsWithPendingCleanup` (once at
startup), `GetStageRunDurations` and the createdts queries (reports a person opens). None of them is on a poll.

The test plans the exact SQL the store functions run, so a query edited away from its index fails the test. The SQL
moves into package-level constants that the functions and the test share, one source of truth.

### 2. council.List re-reads only the councils that changed

`List` keeps the parsed council of each file, keyed by its path, with the size and modification time it was read at.
A call still lists the folder (one `os.ReadDir`; on Windows the entries carry size and mtime with no extra syscall). It
reads and parses only a file whose size or mtime differs from what it holds, and drops the entries for files that are
gone. A file that fails to parse is held as failed for that same size and mtime and left out, as today. It is now
logged once per version of the file, where today it is skipped silently on every call.

The councils `List` returns are shared between callers and must not be modified (the contract `wstore.selectShared`
already has). The plan review read every caller (runner.go's queue and stale marking, `DocBlock`, `councilItems`,
councildoc, counciltree, `CouncilListCommand`, `projectactivity.Aggregate`): all read, or write through `Update`/`Load`
by id, so no caller changes. `Load(id)` stays a fresh read.

Why: the folder changes only when a council saves, while attention gathers ~1.2 times a second. Size plus mtime is
how `usagestats.cachedFileParse` already detects a changed transcript, but here it covers only changes made outside
wavesrv. wavesrv's own writes invalidate directly. Same-size saves inside one mtime tick do happen: the plan review
measured 42 of 3,000 same-size saves 1.6 ms apart sharing an mtime, and re-saves are usually the same size (fixed-width
ids and ms stamps). So `writeLocked` and `Remove` drop that path's entry under the cache mutex, and a generation counter
that writes bump keeps a `List` that began before a write from storing what it read. Only a JSON parse error is held
as failed: a read error (a busy file, or one missing for an instant) is never cached, so it cannot hide a valid
council. Not chosen: the council folder watcher
(`council/watch.go`) as the invalidation signal. A missed event would serve a stale council forever, while a stat check
cannot miss.

### 3. Read-only callers take the shared run list

`reapTreeHolders`, `taskStartBase`, `jarvis.DagChildRuns`, the volunteer ledger's `getRuns`, `GetChannelRunsCommand`,
`GetProjectActivityCommand` and `jarvis/usage.go`'s channel read switch from `wstore.GetChannelRuns` to
`wstore.GetChannelRunsShared`, and `reapTreeHolders` lists blocks with `DBGetAllObjsByTypeShared`. Each is audited for
writes into the runs. A caller that writes keeps `GetChannelRuns`, and the task records which one and why.
`listedRuns`/`cutRun` already copy before they cut.

Why: `GetChannelRunsShared` decodes a row only when its version changed since the last read. A channel of 4,255 runs
then costs one id-and-version index pass (~23 ms) instead of a full decode (400 ms+) on every call: per task tree in a
cancel, per task start, per DagStatus read. The cancel's per-task loop stays as it is: with the shared read each pass
is cheap, and hoisting the listing would hand stale runs to the later trees of a cancel that takes minutes.

### 4. Transcript usage and cache status parse a transcript once per change

`usagestats.TranscriptUsage` and `usagestats.LastCacheWrite` read a transcript file through a size-and-mtime-keyed
cache of that file's own parse, one entry per file: the parent and each subagent transcript separately. The entry holds
two results:
- the file's claude records (`extractClaude(filterUsageLines(lines))`), which is all `LastCacheWrite` reads;
- the file's own records as `transcriptRecords` computes them for that file alone (claude, else the codex fallback, or
  the agy, opencode-shadow or pi parse).

`TranscriptUsage` composes the parent's own records with its subagents' records exactly as `transcriptRecords` does
today. A subagent file contributes only `extractClaude(readClaudeLines(file))`, so its entry holds just that. Subagents
are added only when the parent's claude records are non-empty, so a codex parent never counts them. The composition
builds a fresh slice on every call: appending onto a cached slice would write into the shared backing array.

`LastCacheWrite` keeps its answer: the parent's claude records only, with no subagents and no codex, agy or pi fallback.
So a codex transcript still gives nil, and a parent whose subagent alone wrote cache still gives what it gives today.

The cache uses the stat-key and in-flight-dedupe mechanism `cachedFileParse` has, but its key carries the parse kind.
`parseCache` (keyed by path alone) holds `ScanUsage`'s per-kind `parseFile` results for the same Claude files, and the
two parses differ (deduped within the file, with cwd, title and big tool results), so they must never read each
other's entries. The worker either keys the shared map by (kind, path) or gives the transcript parse its own map
behind the same helper. Either way it is one mechanism, not a second copy of the stat and in-flight logic.

Records and buckets stay identical for every shape, proved by a cached-against-uncached equality test per shape. If the
pi path, whose subagent lookup reads other files, cannot sit behind a per-file entry without changing what it returns,
it stays uncached, and the worker's report says so.

Why: the cache-status rail refreshes the same transcript periodically, and the Active rows re-read every live agent's
usage at each turn end. Both re-parsed the whole file and all its subagent files even when nothing changed. Not chosen:
an incremental append-only reader. Live transcripts are 1–4 MB (11 files over 1 MB changed in the last 4 h, 25 MB in
all), so one parse per real change is cheap, and a byte-offset reader would add a second parser state for every shape.

### 5. A transcript tail formats only the lines it returns

`readTranscriptTurns` keeps the raw text of its sliding window and runs `outgoingLine` only on the lines it returns,
not on every line it passes. The output is identical. The `fromstart` mode already formats only the first `maxLines`
lines; the tail and `before` windows are the ones that format every line they pass.

Why: `outgoingLine` was 4 GB of the 7.3 GB that tail reads allocated, almost all of it on lines then dropped from the
window. Left as a follow-up (not this run): a tail still scans the whole file to number its lines. Avoiding that needs a
per-file line-offset index, which this measure (files of at most a few MB) does not justify yet.

## Found, and left to initiative 8f41bb36 ("Lag: the installed app under agent load")

- `ListDevServersCommand` (16 GB), `ListAllDevServersCommand` (9 GB), `readMachineHolders` (16 GB) and
  `ListDetachedCommand` (8.8 GB) allocations, together ~13 % of all. Most of it goes through `readAgentRosterFacts`,
  which lists every block (`DBGetAllObjsByTypeShared`, 12 GB) and resolves `MainCheckoutCached` (7.5 GB) on each call.
- `GitChangesCommand` / `gitinfo.GetChanges` and `GitAgentEditsCommand` process spawns (~2–3 % of a core in the
  profiles).

## Found, and not fixed here (small; follow-ups)

- `jobmeter` spawns a process listing (`resmon.ReadMsysProcs`) each poll and calls `readAgentRosterFacts` through
  `newMeterAgents` (9.9 GB): ~2.4 % of a core while heavy jobs run.
- `GatherAttention`: `effortstore.GetAll` clones every effort per gather (6 GB), and `gatherOrphanWorkers` lists all
  blocks and objects (7.5 GB).
- `readTranscriptTurns` scans a whole transcript to number its lines (see 5).

## How the person measures the after

Once a build with these fixes is installed and agents are working, sample the running wavesrv. Run this in PowerShell;
it finds wavesrv itself:

```powershell
$id = (Get-Process wavesrv*).Id
function Get-Io { Get-CimInstance Win32_Process -Filter "ProcessId=$id" | Select ReadOperationCount, ReadTransferCount, KernelModeTime, UserModeTime }
$a = Get-Io; Start-Sleep 60; $b = Get-Io
"read {0:N1} MB/s, {1:N0} ops/s; kernel {2:N2} + user {3:N2} cores" -f (($b.ReadTransferCount-$a.ReadTransferCount)/60/1MB), (($b.ReadOperationCount-$a.ReadOperationCount)/60), (($b.KernelModeTime-$a.KernelModeTime)/1e7/60), (($b.UserModeTime-$a.UserModeTime)/1e7/60)
```

Before: 42 MB/s, 10,100 ops/s, 0.24 kernel + 0.12 user cores (0.37 core lifetime average). Compare the allocation
rate too: `go tool pprof -sample_index=alloc_space -top 'http://localhost:6060/debug/pprof/allocs'` and divide the
total by the process uptime. Before it was ~25 MB/s, and `council.List`, `GetChannelRuns` and `GetRunsByStatus`
should be gone from the top of the list.
