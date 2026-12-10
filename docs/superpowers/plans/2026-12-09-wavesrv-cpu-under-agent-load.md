# wavesrv CPU under agent load

**Effort:** effort:d59a11ce-a680-43a5-a536-c11ba3921e97
**Spec:** `docs/superpowers/specs/2026-12-09-wavesrv-cpu-under-agent-load-design.md` (the measurements and every decision with why; read the decision your task implements)
**Verify:** `node scripts/verify.mjs ./pkg/... ./cmd/...`
**Check:** `go vet ./pkg/wstore/ ./pkg/council/ ./pkg/orchestrate/ ./pkg/jarvis/ ./pkg/jarvisvolunteer/ ./pkg/usagestats/ ./pkg/wshrpc/wshserver/`

Backend only: no view changes, so there is no Final. Every task removes work that need not be done. None polls less
often, waits longer or swallows an error. Each task's new test must fail on the code before the task.

### Task 1: Index the JSON fields the run and dag polls filter on
**Depends on:** none
**Model:** sonnet
**Files:** `db/migrations-wstore/000030_runindexes.up.sql`, `db/migrations-wstore/000030_runindexes.down.sql`, `pkg/wstore/wstore_channel.go`, `pkg/wstore/wstore_dag.go`, `pkg/wstore/wstore_runindexes_test.go`, `CHANGELOG.md`

Spec decision 1. Add migration 000030 with expression indexes `idx_run_status` (`json_extract(data, '$.status')`),
`idx_run_landstate` (`'$.land.state'`) and `idx_run_originnotify` (`'$.originnotify'`) on `db_run`, and
`idx_dag_status` (`'$.status'`) on `db_dag`, all `CREATE INDEX IF NOT EXISTS`. The down file drops the four. Move the
SQL of `GetRunsByStatus` (via `selectRunsWhereIn`), `GetRunsByLandState`, `GetRunsAwaitingOriginNotice` and
`GetDagsByStatus` into package-level constants (or one builder for the IN list) that the functions use, so the test
plans exactly the text they run.

Add one line under `### Fixed` in CHANGELOG.md's top section, written for the person, e.g. "wavesrv no longer
re-reads every run and council many times a second while agents work, so it uses far less CPU and disk".

Acceptance:
- `go test ./pkg/wstore -run 'TestRunPollQueriesUseIndexes|TestRunIndexesMigrationDown'` passes.
  `TestRunPollQueriesUseIndexes` runs `EXPLAIN QUERY PLAN` on each constant against the migrated test store, with one
  arg per placeholder. For the status IN list, it builds the SQL the way `selectRunsWhereIn` does for two or more
  statuses and passes that many args. It asserts the plan names the matching index and contains no `SCAN db_run` / `SCAN db_dag`, so
  it fails on the old code. `TestRunIndexesMigrationDown` checks the down file drops each index the up file creates.
- The existing wstore run and dag tests still pass, and the functions return the same rows as before.

### Task 2: council.List re-reads only the councils that changed
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/council/store.go`, `pkg/council/listcache_test.go`

Spec decision 2. `List` keeps each file's parsed council keyed by full path with the size and mtime it was read at
(from the `os.ReadDir` entry's `Info()`). It re-reads only a file whose size or mtime changed and drops entries for
files that are gone. A file that fails to parse is held as failed for that size and mtime, left out, and logged once
per version with `log.Printf` (today it is skipped silently). The returned councils are shared and must not be
modified: say so in `List`'s doc comment, replacing "with no cache". Guard the cache with a mutex. Key by full path so
`rootOverride` (tests) never mixes folders. `Load` stays a fresh read.

No caller changes. The plan review read every `List` caller (runner.go:544 and :3651, `DocBlock`, `councilItems`,
councildoc, counciltree, `CouncilListCommand`, `projectactivity.Aggregate`): all read, or write through `Update`/`Load`
by id. If you still find one that writes into a returned council, do not edit it: name it in your report.

Acceptance: `go test ./pkg/council -run 'TestListReadsOnlyChangedCouncils|TestListDropsRemovedCouncils|TestListLogsBrokenCouncilOnce'` passes.
- A seam (e.g. `var readCouncilFile = readFile`) counts reads. Two `List` calls over an unchanged folder read each
  file once in all.
- After a `Save` of one council that changes its size, the next `List` reads that file only and returns its new
  content. Council tests use a fake `now`, so the test must not rely on the save moving mtime by itself: change the
  size, or set the mtime with `os.Chtimes`. A second case rewrites a file at the same size with `os.Chtimes` to a new
  time, and it is re-read.
- A removed file leaves the list.
- A broken file is left out and read once while unchanged, across two `List` calls. A `log.SetOutput` capture shows
  exactly one log line naming it. After it changes it is read again.

The first and last cases fail on the old code, which reads every file on every call and logs nothing.

### Task 3: Read-only callers take the shared run list
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/orchestrate/cleanup.go`, `pkg/orchestrate/rewind.go`, `pkg/orchestrate/sharedruns_test.go`, `pkg/jarvis/usage.go`, `pkg/jarvis/usage_test.go`, `pkg/jarvisvolunteer/ledger.go`, `pkg/wshrpc/wshserver/wshserver_channels.go`, `pkg/wshrpc/wshserver/wshserver_channels_test.go`, `pkg/wshrpc/wshserver/wshserver_projectactivity.go`

Spec decision 3. Switch these from `wstore.GetChannelRuns` to `wstore.GetChannelRunsShared`: `reapTreeHolders`
(cleanup.go), `taskStartBase` (rewind.go), `jarvis.DagChildRuns`, the volunteer ledger's `getRuns`,
`GetChannelRunsCommand` and `GetProjectActivityCommand`. In `reapTreeHolders`, also list blocks with
`wstore.DBGetAllObjsByTypeShared` in place of `DBGetAllObjsByType`. First audit each caller and what it hands the runs
to, for writes. `listedRuns`/`cutRun` already copy before cutting. A caller that writes into a run keeps
`GetChannelRuns`; record which and why in your report. Leave the cancel's per-task loop as it is (spec says why).
Both shared reads return rows in `createdts` order, as before.

Acceptance:
- `go test ./pkg/orchestrate -run 'TestReapTreeHoldersLeavesSharedRunsUnmodified|TestTaskStartBaseUsesSharedRuns'` passes.
- `go test ./pkg/jarvis -run 'TestDagChildRunsLeavesSharedRunsUnmodified'` passes.
- `go test ./pkg/wshrpc/wshserver -run 'TestGetChannelRunsCommandLeavesSharedRunsUnmodified'` passes.

Each test seeds runs in a channel and runs the caller (`GetChannelRunsCommand` with `goalmax` set and with it unset).
It then checks two things against a fresh `wstore.GetChannelRuns` copy (`reflect.DeepEqual`): the objects
`GetChannelRunsShared` hands out are unchanged, and the result equals what the old read gave. To fail on the old code,
each test also asserts the caller's result holds the same `*waveobj.Run` pointers `GetChannelRunsShared` returns for
the same rows (a shared read), where the caller exposes them. Where it does not (`taskStartBase` returns a string),
use a package seam such as `var channelRuns = wstore.GetChannelRunsShared` and assert the test's counting stand-in is
called.

Two swaps get no new failing test, by decision: the volunteer ledger's default `getRuns` (ledger.go:41;
`ledger_test.go` injects its own `getRuns`) and `GetProjectActivityCommand`. Each is a one-line default swap whose only
observable is which store function it calls, and a function-identity test would prove nothing. Cover them with the
write audit, and say in your report that the two are untested and what the audit found: `projectactivity.Aggregate`
writes only its own day rows (`d.Tokens += r.Tokens`), never a run. The existing ledger tests must still pass.

### Task 4: Transcript usage and cache status parse a transcript once per change
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/usagestats/usagestats.go`, `pkg/usagestats/transcriptcache_test.go`

Spec decision 4 (read it whole: the entry's two results and the cache key are the point).

One size-and-mtime-keyed entry per transcript file holds two things:
- the file's claude records (`extractClaude(filterUsageLines(lines))`);
- its own records as `transcriptRecords` computes them for that file alone, without subagents.

`TranscriptUsage` composes the parent's own records with each subagent file's entry, exactly as `transcriptRecords`
does today. `LastCacheWrite` reads only the parent's claude records. It must never see subagent, codex, agy or pi
records, or its answer changes.

Use `cachedFileParse`'s stat-key and in-flight mechanism, but the key carries the parse kind. `parseCache` is keyed by
path alone and holds `ScanUsage`'s different per-kind `parseFile` results for the same files, so the two must never
read each other's entries. Key the shared map by (kind, path), or give the transcript parse its own map behind the same
helper. Either way it stays one mechanism. A missing file returns what it does today and drops its entry. If the pi
path cannot be cached per file without changing its records, leave it uncached and say so in your report.

Acceptance: `go test ./pkg/usagestats -run 'TestTranscriptUsageReadsUnchangedFileOnce|TestLastCacheWriteSharesTranscriptParse|TestTranscriptUsageSeesAppendedLines|TestTranscriptUsageSeesChangedSubagent|TestTranscriptCacheMatchesUncachedPerShape|TestTranscriptCacheAndScanUsageDoNotCollide|TestLastCacheWriteUnchangedForCodexAndSubagentOnly'` passes.
- A read counter seam over the line reader shows two `TranscriptUsage` calls on an unchanged transcript read it once.
- `LastCacheWrite` after `TranscriptUsage` on the same file reads nothing more.
- An appended assistant usage line, or a changed subagent file, is reflected on the next call.
- Per shape, cached `TranscriptUsage` output equals the uncached computation (`bucket(dedupe(...))` over the old
  `transcriptRecords` logic, kept in the test as the reference). Shapes: claude with a subagent, codex (claude parse
  empty, codex fallback on full lines), agy, opencode shadow, pi.
- `ScanUsage` after `TranscriptUsage` on the same file, and the reverse, each give the same result as on a cold cache.
- `LastCacheWrite` gives nil for a codex transcript, and for a parent whose subagent alone wrote cache it gives what the
  old code gives (nil, when the parent wrote none), with `TranscriptUsage` run first on the same files.

The first two fail on the old code. The existing usagestats tests still pass.

### Task 5: A transcript tail formats only the lines it returns
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/transcript.go`, `pkg/wshrpc/wshserver/transcript_test.go`

Spec decision 5. In `readTranscriptTurns`, keep the raw line text in the sliding window, plus whatever `startsTurn`
needs, and apply `outgoingLine` only to the lines returned, once, at the end. The returned lines, `start`, `total`,
`end`, `partial` and turn handling stay identical for every mode: tail, `before`, `fromstart`, `beforeturns`.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestReadTranscriptTurnsFormatsOnlyReturnedLines'` passes, and the
existing `transcript_test.go` tests pass unchanged. Through a seam (e.g. `var formatOutgoing = outgoingLine`), the new
test counts calls. A 2,000-line transcript read with `maxlines` 50 formats at most 50 lines in tail mode and in a
`before` window, and returns the same lines as before. The tail case fails on the old code, which formats all 2,000.
`fromstart` already formats only the first `maxlines` lines (transcript.go:275): assert it stays at most 50 as a
regression guard. It passes on the old code too.
