# wavesrv CPU leftovers and three flaky tests (chunk 43 of d59a11ce)

Run 3eb2bfd5. It follows run 8c8591fe (chunk 20). That run's spec is
`docs/superpowers/specs/2026-12-09-wavesrv-cpu-under-agent-load-design.md` and its plan is
`docs/superpowers/plans/2026-12-09-wavesrv-cpu-under-agent-load.md`.

The initiative's failure line applies to every task here. A symptom silenced is a failure: a skipped test, a longer
timeout, a poll made slower, work moved later, a swallowed error, or a cache that can serve stale data. A cache keyed
on a change signal (size, mtime, version, file identity) is allowed.

**Path: architectural.** Six independent fixes in six packages, worked in parallel by the engine.

## Measured before this run (2026-12-10, this machine, 416 processes, about 11 claude processes)

The Go CPU profile on Windows counts threads blocked in syscalls (run 8c8591fe's report). So the per-call costs below
come from `GetProcessTimes` on the calling process. That counter ticks in 15.6 ms steps, so each figure averages 20 to
30 calls.

| Call (jobmeter, one 2 s poll) | wavesrv CPU per call | wall per call |
|---|---|---|
| `resmon.ReadMsysProcs` (`ps -l` of Git's MSYS, 28 rows) | 9.4 ms | 49.5 ms |
| `memusage.ReadTable` (toolhelp snapshot) | 13.5 ms | 17.6 ms |
| `procOf` (gopsutil name + cmdline, per walked pid) | 0.075 ms | |
| any child process spawn (`cmd /c exit`, as a reference) | 27 ms | 50 ms |

Process churn between two 2 s polls, 30 samples at light load: 9 of 30 polls saw no new pid anywhere on the machine.
The others saw 2 to 18 new pids.

## Decisions

### 1. jobmeter measures only the commands whose peak can be recorded

**What the meter does now.** On every poll it samples every Bash-tool shell under every agent: footprints, and on
Windows a `ps -l` of the MSYS install. That read costs 9.4 ms of wavesrv CPU per poll while any shell runs.

At the end, `recordJobPeak` (`pkg/wshrpc/wshserver/wshserver_jobpeaks.go`) throws away every command
`memgate.Pattern` refuses: a compound command with more than one working step, a `wsh protect` line, or a program
memgate rules light (`go test -run X`). `Pattern` depends only on the command string, so the meter knows at discovery
that a command's peak will be thrown away. It still samples that command on every poll until the command ends. That is
work whose result is discarded.

**Fix.** `jobmeter.Config` gains `Wants func(command string) bool`. nil means every command, so the existing jobmeter
tests are unchanged. `step` asks it once, when a new shell is found, with the same string `Done.Command` would carry
(after `HeldOriginal`). A shell it refuses is remembered as refused, keyed by pid, and its argv is kept the way
`argvOf` already keeps it, so it is not asked again on every poll. It is never sampled: no footprint read and no MSYS
read. `JobMeterConfig` passes `Wants: func(c string) bool { _, _, ok := memgate.Pattern(c); return ok }`.

`recordJobPeak` keeps its own `Pattern` check. It is the boundary, and the `jobpeaks.Ran` check there depends on the
peak, so the meter cannot decide it ahead.

**Measure.** Count the MSYS reads and footprint reads over a scripted poll sequence: a measurable and a refused
command running side by side, before and after. Also take the share of Bash-tool commands `Pattern` refuses in this
machine's real transcripts (the last 7 days under `~/.claude/projects`), counted with a throwaway script that is not
committed. That share is the share of command-time that stops costing reads.

**Considered and refused.**
- **Keying the MSYS table on "no new process since the last read."** On Windows, Git Bash's fork exits once the
  command starts, so the command's Windows parent is gone or its pid is reused within seconds, and toolhelp gives no
  creation time to tell the two apart. The only sound key is "no pid appeared anywhere on the machine." That held on
  only 9 of 30 polls at light load, and the read is needed exactly while commands run and spawn processes. It also
  misses an MSYS `setpgid` on a process that is already running. So it would save little, and it could miss a group
  member.
- **Reading the table less often.** Forbidden by the failure line.
- **Reading cygwin's shared process memory directly.** The layout is internal to the MSYS DLL version, so it is too
  fragile.

**Not jobmeter's own: left to initiative 8f41bb36.** `newMeterAgents` reads its roster through
`loadAgentRosterFacts`, which is `readAgentRosterFacts`, once per `meterRosterEvery` (10 s). That function, and the
`ListDevServers`, `ListDetached` and `readMachineHolders` costs it shares, belong to 8f41bb36 (chunk 5, run 4ef5acb1
is working on it now). This run does not touch `readAgentRosterFacts` or `buildAgentRoster`.

**New finding, a follow-up and not fixed here.** `memusage.ReadTable` costs 13.5 ms of CPU on every 2 s poll, about
0.7 % of a core, whether or not any agent or shell exists: `poll` returns early only when `cfg.Agents` is nil, and
wavesrv always sets it. Avoiding the snapshot needs a different source for an agent's new children (the agents' job
objects), which redesigns the meter. The report adds it to the initiative as a follow-up chunk.

### 2. GatherAttention reads efforts shared, and finds orphan workers by an indexed query

**Efforts.** `effortstore.GetAll` already parses each file once per mtime and size (`load`'s cache). Then it clones
every effort on every call. The profile charged 6 GB to this. GatherAttention only reads the efforts.

- **Fix:** add `effortstore.GetAllShared(ctx) ([]*waveobj.Effort, error)`. It does the same listing, pruning, error
  handling and ordering as `GetAll`, and returns the cached pointers with no clone. Its doc comment says the efforts
  are shared and must not be modified, as `wstore.GetChannelRunsShared` does. The returned slice is new on each call,
  so a caller may sort it.
- `GetAll` and `GetAllShared` share one body. The clone is the only difference.
- Before switching `GatherAttentionFromLedger`, audit every read of `in.Efforts` (`chunkDueItems`,
  `planReviewItems`, `initiativeItems` and whatever they call) for a write: a sort in place, an append to a field, a
  map written. Any write found gets a local copy at that site. The cache must never change.
- Also check that every path that writes into `cache` stores an effort no caller still holds. `Create` writes
  `clone(e)`; check `Update`, `write` and the sync path the same way. A shared pointer must never change after it is
  cached.

**Orphan workers.** `gatherOrphanWorkers` already uses the Shared readers. On every gather it still selects the id and
version of every tab (1,666 on the person's store), then builds IN lists over every tab's first block. The profile
charged 7.5 GB to this. Only blocks that carry `agent:orphants` can produce a row, and they are few: Acknowledge clears
the mark.

- **Fix:** add migration `000031` with an expression index on `db_block` for
  `json_extract(data, '$.meta."agent:orphants"')`, and a wstore reader that selects only the blocks carrying the mark
  through `selectShared`, so the index serves the query.
- `gatherOrphanWorkers` then loads those blocks' parent tabs (from `ParentORef`, `tab:<id>`) with `DBGetObjsShared`.
  It keeps a block only when its tab exists and the block is that tab's `BlockIds[0]`. The `metaMillis > 0` test and
  the row fields stay as they are, so a row means exactly what it meant before.
- Row order must match the old order, or `BuildAttention` must sort the rows. Check which, and keep the output equal.
- The old derivation is kept in the test file as the reference for an equality test.
- The test checks the query's plan with `EXPLAIN QUERY PLAN`: it uses the index, with no `SCAN db_block`. Use the
  pattern of `TestRunPollQueriesUseIndexes` (`pkg/wstore/wstore_runindexes_test.go`).
- **Why an index and not a version or count key:** a count plus sum of versions over `db_block` can collide (a row
  deleted and another inserted), so it could serve stale rows. An unindexed `json_extract` scan moves the cost into
  SQLite: run 8c8591fe measured 110-140 ms for such scans on `db_run`.

**Measure.** Benchmarks with `b.ReportAllocs()`:
- `GetAll` against `GetAllShared` over 30 efforts.
- `gatherOrphanWorkers` over 1,700 tabs and blocks with 3 orphans, old against new.

Report allocated bytes and ns per op for each.

### 3. A transcript read numbers lines from a kept line index, extended only by appended bytes

**What the reader does now.** `readTranscriptTurns` (`pkg/wshrpc/wshserver/transcript.go`) reads the whole file
with `ReadString` to count lines and find the window, allocating every line's text, transcripts that reach tens of
MB. Run 8c8591fe's t-5 made only the formatting lazy.

**Why not `statCache`.** `usagestats.statCache` re-parses the whole file whenever its mtime or size changes. The
transcripts the cockpit reads most are the live ones, which change on every append, so a stat-keyed full re-parse
would still scan the whole file on almost every read.

**Fix.** Keep a per-path line index: the start offset of each non-empty line (non-empty as now, `TrimSpace != ""`),
how far the file is indexed (the offset past its last newline), the file's identity, and a fingerprint of the last
bytes before that offset (up to 64).

- On a read, open the file and take `f.Stat()` from the handle. On Windows the file id must come from an open handle:
  run 8c8591fe t-6 found that `os.Stat` reads it lazily.
- Extend the index from where it stopped only when all of these hold: the identity is the same (`os.SameFile`), the
  size is at least the indexed offset, and the fingerprint bytes are unchanged. Otherwise rebuild it from 0.
- The unterminated last line is never indexed. It is read fresh from the indexed offset on each read.
- The window's lines are then read with `ReadAt` over their byte range only.
- `Start`, `Total`, `End`, `Partial`, the turns rule (`startsTurn` over the window's lines) and the `maxLines`
  semantics, including Pi's `-1` and a head read, must be byte-for-byte what the old code returns.

**Why the append rule is sound here.** The append read (`readTranscriptFrom`) already assumes transcripts only grow,
and treats a file shorter than the reader's offset as a reset. The index assumes no more than that. It adds the
identity and fingerprint checks, so a replaced file, or one rewritten in place with a different tail, rebuilds.

- **Bound and RAM.** The index costs 8 bytes per line. Bound the number of files held with an LRU, sized by
  measurement (how many distinct transcripts the cockpit reads at launch). Eviction drops a file's index, which only
  costs a rebuild, never a stale answer. Measure the heap the index holds for that working set and add it to the
  "RAM watch" section of `docs/open-issues.md`.
- **Concurrency.** Concurrent reads of one path must not corrupt the index or index the same bytes twice. Run the
  tests with many goroutines; `-race` cannot run on this machine (Part C).
- **Measure.** A benchmark of a tail read (`maxLines` 200) on a 20 MB transcript of about 10,000 lines. Run it cold
  (first read) and warm (a second read after one appended line). Report allocated bytes and ns per op, against the
  old code on the same file.
- The old `readTranscriptTurns` body stays in the test file as the reference. A randomized equality test compares
  every mode against it over appends, truncation, replacement by a new file, and an in-place rewrite that changes the
  tail.

### 4-6. Flaky tests: root cause first, no blind change

Each was marked flaky by Verify under load: it failed once and passed on a rerun. For each:

1. Reproduce it under load, for example with `-count=N -cpu=1,2,8` and a CPU hog beside it.
   - The hog is a throwaway Go busy loop in the scratchpad on about half the cores.
   - Keep each stress run bounded to about 5 minutes. The machine is shared with other runs.
2. Find the cause in the code or in the test. Fix whichever is wrong.
3. Add a test that fails on the old code. Where the race can be forced (a seam, a hook, a held lock), force it. Where
   it cannot, the proof is the same load command: failures before, none after, with the counts recorded.
4. If it cannot be reproduced or explained, report what was tried and change nothing.

**4. `pkg/council` `TestReplyDuringRound2IsAnsweredAfterTheSummary`.** Failed in run 8c8591fe's final Verify with
`runner_test.go:2541: the call skeptic/r2 never started` after 11.29 s. That is `h.f.entered` timing out after its 10
s wait, so round 2 never reached the skeptic within 10 s. The harness fakes the clock (`h.tick`).

- Rule run 8c8591fe t-2 in or out with evidence. That task made `council.List` cache by size and mtime with a
  generation counter (`pkg/council/store.go`, `listcache_test.go`). Check whether the runner's path to round 2 goes
  through `List`, or through anything that cache or `forgetListed` touches. Run the test on the commit before t-2
  (`9a02ab908^`) under the same load.
- Look for anything in the path from round 1 to round 2 that waits on wall time or on a channel another test
  goroutine owns.

**5. `cmd/remotepreview` `TestPreviewStreamSendsHeldLinesAfterBacklog`.** It sets `holdStep` to 15 ms and requires 13
chunks exactly: the backlog, then each held line alone. A stream goroutine that wakes late under load may send two due
lines in one chunk.

- Decide from `stream`'s contract whether "one line per chunk" is a promise. If it is, fix the code. If it is not, fix
  the test so it checks what is promised: the order, contiguous cursors, every line once, and the elapsed lower bound.
- A fake clock or seam beats wall time if the package has one.

**6. `pkg/wshrpc/wshserver` `TestBoardAgentDrawCreatesAndTiesTheBoard`.** It waits 10 s for `wsh board draw` to
return (`drawDone`). The cause is unknown.

- Find what in-process work can take 10 s under load. It should take milliseconds, so the likely cause is a wall-time
  poll or a hand-off missed by a race, for example `w.land` acking before the draw's turn is registered.
- Raising the 10 s wait is not a fix.

## Part C: not verified, by decision

`go test -race` of `pkg/usagestats` `TestTranscriptCacheMatchesUncachedPerShape` cannot run on this machine:
ThreadSanitizer aborts at startup with zig cc (run 8c8591fe t-4). This run spends no time on it and lists it as not
verified.

## Out of scope

- The roster cost (initiative 8f41bb36).
- The jobmeter's always-on toolhelp snapshot, a follow-up chunk (decision 1).
- The re-measure of the installed build: chunk 42, due 2026-12-13.
