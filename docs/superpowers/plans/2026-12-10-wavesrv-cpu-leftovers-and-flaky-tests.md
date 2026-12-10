# wavesrv CPU leftovers and three flaky tests

**Effort:** effort:d59a11ce-a680-43a5-a536-c11ba3921e97
**Spec:** `docs/superpowers/specs/2026-12-10-wavesrv-cpu-leftovers-and-flaky-tests-design.md` (the measured numbers and every decision with why; read the decision your task implements)
**Verify:** `node scripts/verify.mjs ./pkg/... ./cmd/...`
**Check:** `go vet ./pkg/jobmeter/ ./pkg/effortstore/ ./pkg/jarvis/ ./pkg/wstore/ ./pkg/wshrpc/wshserver/ ./pkg/council/ ./pkg/boarddrawer/ ./cmd/remotepreview/`

This is backend only. No view changes, so there is no Final.

There is no CHANGELOG line: the goal says internal changes need none, and nothing here is visible to a user. The
follow-up chunk for the jobmeter's always-on `memusage.ReadTable` snapshot (spec decision 1) is the lead's job, not a
task's.

These rules hold for every task. The initiative fails if a symptom is silenced rather than fixed. That means no
skipped test, no longer timeout or wait, no poll made slower, no work moved later, no swallowed error, and no cache
that can serve stale data. A cache keyed on a change signal is allowed.

- **New tests.** Each task's new test must fail on the code before the task. Say in your report how you proved it:
  break the code, watch the test fail, then revert.
- **Perf tasks (1 to 3).** Report a before and an after number from a benchmark (`-benchmem`) or a counter, not an
  estimate. Other tasks may run CPU hogs at the same time, so run old and new back to back and rest the proof on bytes
  and allocations (or counted reads). Report ns per op only as context. Benchmarks may be committed. Throwaway measuring scripts stay in your scratchpad.
- **Flaky tasks (4 to 6).** Stress runs share the machine with other runs. Keep each one bounded to about 5 minutes,
  with a CPU hog on about half the cores. A hog is a throwaway Go busy loop in your scratchpad.
- **Windows Go commands.** Prefix them with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.
- **`-race`.** It cannot run here (ThreadSanitizer aborts with zig cc). Don't try it. Test concurrency with many
  goroutines instead.

### Task 1: jobmeter measures only the commands whose peak can be recorded
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/jobmeter/jobmeter.go`, `pkg/jobmeter/jobmeter_test.go`, `pkg/wshrpc/wshserver/wshserver_jobpeaks.go`, `pkg/wshrpc/wshserver/wshserver_jobpeaks_test.go`

This task implements spec decision 1.

- **Interface.** `jobmeter.Config` gains `Wants func(command string) bool`. nil means every command.
- **When `Wants` is asked.** `step` asks it once, when a shell is first found under an agent, with the command
  `Done.Command` would carry (after `resmon.HeldOriginal`).
- **A refused shell** is never sampled: no footprint read, no MSYS table read. It is never reported as Done. It is not
  asked about again on later polls, so remember the refusal by pid until the pid leaves the table or its parent is no
  longer that agent, by the same rule a tracked shell ends.
- **wavesrv's wiring.** `JobMeterConfig` sets `Wants` to `memgate.Pattern`'s ok. `recordJobPeak` keeps its own
  checks.
- **Leave the roster alone.** Don't touch `newMeterAgents`' roster read, `readAgentRosterFacts` or
  `buildAgentRoster`: they belong to initiative 8f41bb36.

**Acceptance:**
- `go test ./pkg/jobmeter -run 'TestStepSkipsACommandItDoesNotWant|TestStepAsksWantsOncePerShell'` passes. It uses
  scripted seams that count `footprint` and `msys` calls.
  - A refused command beside a wanted one gets no footprint read and no msys read, and no Done.
  - The wanted one is measured as before.
  - `Wants` is asked once per shell across many polls.
- `go test ./pkg/wshrpc/wshserver -run 'TestJobMeterConfigWantsOnlyPatternedCommands'` passes:
  - a compound command (`make build && gradle test`) and a `go test -run X` are refused;
  - `task check:ts` and `make build` are wanted.
- **Before and after.** Report the counted footprint and msys reads of a 10-poll script with one wanted and one
  refused shell running together.
- **Real share.** Report the share of Bash-tool commands `memgate.Pattern` refuses in this machine's transcripts from
  the last 7 days (`~/.claude/projects/**/*.jsonl`, `tool_use` blocks named `Bash`, `input.command`), counted with a
  throwaway script.

### Task 2: GatherAttention reads efforts shared and finds orphan workers by an indexed query
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/effortstore/effortstore.go`, `pkg/effortstore/effortstore_test.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attentioninitiative.go`, `pkg/jarvis/attention_orphan_test.go`, `pkg/jarvis/attention_test.go`, `pkg/wstore/wstore_dbops.go`, `pkg/wstore/wstore_orphanindex_test.go`, `db/migrations-wstore/000031_orphanindex.up.sql`, `db/migrations-wstore/000031_orphanindex.down.sql`

This task implements spec decision 2.

**Efforts.**
- **Interface.** Add `effortstore.GetAllShared(ctx context.Context) ([]*waveobj.Effort, error)`. It shares
  `GetAll`'s body: the same listing, pruning, error handling and newest-first order, with a new slice each call. It
  returns the cached pointers with no clone.
- Its doc comment says the efforts are shared and must not be modified.
- `GatherAttentionFromLedger` uses it.
- **Before the switch, audit two things.**
  - Every read of `in.Efforts`: `chunkDueItems`, `planReviewItems`, `initiativeItems` (`attentioninitiative.go`) and
    what they call. Look for writes: a sort in place, an append into a field, a map written. Copy locally where one is
    found.
  - Every path that stores into effortstore's `cache`. It must store an object no caller keeps or later changes.
- List the audit's result in your report.

**Orphans.**
- **Migration.** Add migration 000031 with `CREATE INDEX IF NOT EXISTS idx_block_orphants ON db_block
  (json_extract(data, '$.meta."agent:orphants"'))`. The down file drops it.
- **Reader.** Add a wstore reader in `wstore_dbops.go` that returns the blocks carrying the mark through
  `selectShared`. Keep the SQL in a package constant so the test can plan it.
- **`gatherOrphanWorkers`.**
  - Read only those blocks.
  - Load their parent tabs (`ParentORef` `tab:<id>`) with `DBGetObjsShared`.
  - Keep a block only if its tab exists and `tab.BlockIds[0]` is the block.
  - The `metaMillis > 0` test and every row field stay as they are.
- **Order.** Keep the row order the old code produced, or show that `BuildAttention` sorts the rows.
- **Migration number.** If 000031 is taken in your tree or on `main` when you start, take the next free number and say so.

**Acceptance:**
- `go test ./pkg/effortstore -run 'TestGetAllSharedMatchesGetAll|TestGetAllSharedReturnsTheCachedEfforts'` passes:
  - equal content and order to `GetAll`;
  - the same pointers on a second call while the files are unchanged;
  - a new pointer for a file that changed;
  - a malformed file is skipped and logged as before.
- `go test ./pkg/wstore -run 'TestOrphanQueryUsesIndex|TestOrphanIndexMigrationDown'` passes:
  - `EXPLAIN QUERY PLAN` shows the index and no `SCAN db_block`;
  - the down migration drops it.
  - Model these on `pkg/wstore/wstore_runindexes_test.go`.
- `go test ./pkg/jarvis -run 'TestOrphanWorkersMatchTheTabWalk|TestGatherAttention'` passes. Keep the old tab-walk
  derivation in the test file as the reference, and compare on a store that holds all of these:
  - orphans that are and are not first blocks;
  - a block whose tab is gone;
  - a cleared mark;
  - many plain tabs.
- **Before and after.** Benchmarks with `-benchmem`:
  - `BenchmarkGetAll` against `BenchmarkGetAllShared` over 30 efforts;
  - `BenchmarkGatherOrphanWorkers` over 1,700 tabs and blocks with 3 orphans, old against new.
  - Report bytes, allocations and ns per op.

### Task 3: A transcript read numbers lines from a kept line index
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/transcript.go`, `pkg/wshrpc/wshserver/transcriptindex.go`, `pkg/wshrpc/wshserver/transcriptindex_test.go`, `pkg/wshrpc/wshserver/transcript_test.go`, `docs/open-issues.md`

This task implements spec decision 3.

- **What changes.** `readTranscriptTurns` keeps its signature and every result field. It now finds the window from
  a per-path line index in `transcriptindex.go`.
- **What the index holds.** The start offset of each non-empty line (`TrimSpace != ""`, as now), the indexed offset
  (past the last newline), the file identity from the open handle's `f.Stat()`, and a fingerprint of up to the last 64
  bytes before the indexed offset.
- **When it extends.** Only when the identity is the same (`os.SameFile`), the size is at least the indexed offset,
  and the fingerprint bytes are unchanged. Otherwise rebuild from 0.
- **The unterminated last line** is read fresh on each read.
- **Reading the window.** The window's lines are read with `ReadAt` over their byte range. Formatting stays as t-5
  left it: only the returned lines, once each.
- **Bound.** Bound the files held with an LRU, sized by a measurement: the distinct transcripts read at a cockpit
  launch. Say how you counted them.
- **Concurrency.** Reads of one path may run concurrently. Guard the index so they neither corrupt it nor index the
  same bytes twice.
- **RAM watch.** Add a row to `docs/open-issues.md` "RAM watch": the measured heap the index holds for that working
  set, and how it was measured.

**Acceptance:**
- `go test ./pkg/wshrpc/wshserver -run 'TestTranscriptIndexMatchesFullScan'` passes. It keeps the old full-scan
  `readTranscriptTurns` body in the test file as the reference and compares every field.
  - Modes: tail, before, fromstart, beforeturns with `ClaudeStartsTurn`, `maxLines` -1, 0 and positive.
  - Files: random files with blank and whitespace-only lines, a CRLF line, an unterminated last line, and a line over
    1 MB.
  - Changes between reads: appends (including one that completes the unterminated line), truncation, replacement by
    a new file of greater size, and an in-place rewrite of greater size with a different tail.
- `go test ./pkg/wshrpc/wshserver -run 'TestTranscriptIndexReadsOnlyAppendedBytes|TestTranscriptIndexConcurrentReads'`
  passes.
  - The first test counts bytes read through a seam: a second read after an append reads the appended bytes plus the
    window, not the file.
  - The second test runs 16 goroutines reading while one appends, and checks every result against the reference.
- `go test ./pkg/wshrpc/wshserver -run 'Transcript'` still passes: every existing transcript test.
- **Before and after.** `BenchmarkReadTranscriptTail` with `-benchmem`: maxLines 200 on a 20 MB, about 10,000-line
  transcript, cold and warm (after a one-line append), old against new. Report bytes, allocations and ns per op.

### Task 4: council TestReplyDuringRound2IsAnsweredAfterTheSummary under load
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/council/runner.go`, `pkg/council/runner_test.go`, `pkg/council/store.go`, `pkg/council/listcache_test.go`

This task implements spec decision 4.

**The failure to explain.** Run 8c8591fe's final Verify logged `runner_test.go:2541: the call skeptic/r2 never
started` after 11.29 s: the gate was not entered within `entered`'s 10 s.

- Reproduce it under load: `go test ./pkg/council -run '^TestReplyDuringRound2IsAnsweredAfterTheSummary$' -count=200
  -cpu=1,2,8`, with a hog. Also run it beside the rest of the package (`-run 'TestReply|TestRound'`).
- **Rule t-2 in or out with evidence.** Run 8c8591fe t-2 (`9a02ab908`) added the `List` cache, `forgetListed` and the
  generation counter. Run the same load on an export of `9a02ab908^`: `git archive 9a02ab908^ | tar -x -C
  <scratch dir>`, in your scratchpad. That is a plain copy with no junctions; delete it when done. Don't make a
  worktree for it. Read whether the runner's path to round 2
  touches `List` or that cache.
- **Fix the cause** in the code or the test, whichever is wrong. Raising the 10 s is not a fix.
- **If it cannot be reproduced or explained** in the time you can bound, change nothing and report every command
  and count you ran.

**Acceptance:**
- `go test ./pkg/council -run '^TestReplyDuringRound2IsAnsweredAfterTheSummary$'` passes, together with the forcing
  test you add (name it in your report).
- **Fixed.** A test that forces the race fails on the old code and passes now. If no seam can force it, say so, and
  the same load command shows failures before and 0 failures in at least as many runs after, with both counts
  reported.
- The report states whether t-2 is ruled in or out, and on what evidence.

### Task 5: remotepreview TestPreviewStreamSendsHeldLinesAfterBacklog under load
**Depends on:** none
**Model:** sonnet
**Files:** `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`

This task implements spec decision 5.

- **Suspected cause.** The test sets `holdStep` to 15 ms and requires exactly 13 chunks, each held line alone. A
  late wake under load may send two due lines in one chunk.
- **Reproduce it** under load (`-count=200 -cpu=1,2,8` with a hog) and find the failing assertion.
- **Decide from `stream`'s contract** and its callers (the remote page) whether one line per chunk is promised.
  - If it is, fix `stream`.
  - If not, make the test check what is promised: the backlog chunk as now, then held chunks that together carry lines
    248 to 260 once each, in order, with contiguous cursors, the last ending at the transcript's end, and the elapsed
    lower bound.
- Prefer a clock seam to wall time if the package has one, or add one only in the test path.

**Acceptance:**
- `go test ./cmd/remotepreview -run 'TestPreviewStream'` passes.
- The load command shows failures before and 0 failures in at least as many runs after, with both counts reported.
- If you changed the code, a test that forces a late wake fails on the old code.
- If it cannot be reproduced, change nothing and report what you ran.

### Task 6: wshserver TestBoardAgentDrawCreatesAndTiesTheBoard under load
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_boarddrawer.go`, `pkg/wshrpc/wshserver/wshserver_boarddrawer_test.go`, `pkg/wshrpc/wshserver/wshserver_board_test.go`, `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/wshrpc/wshserver/wshserver_boardforward.go`, `pkg/boarddrawer/runner.go`, `pkg/boarddrawer/drawer.go`

This task implements spec decision 6.

- **Reproduce it under load:** `go test ./pkg/wshrpc/wshserver -run '^TestBoardAgentDrawCreatesAndTiesTheBoard$'
  -count=200 -cpu=1,2,8`, with a hog, and beside the other `TestBoardAgent` tests. Find which wait or assertion fails.
- **Suspects.** The harness is `newBoardWorld`, `land`, `ack`, `waitAnswer` and `waitFor` in
  `wshserver_board_test.go`. `newBoardWorld` sets `boardDrawWait` to 10 s, the same as `drawDone`'s wait, and `land`
  waits at most 5 s. So a `drawDone` timeout means `land` finished and the command overran its own 10 s wait: look
  before and inside `boardDrawer.Wait`, the inbox and ack commands in `wshserver_board.go`, and `boardForwarder` in
  `wshserver_boardforward.go`.
  - A hand-off between `w.draw`, `w.land` and the drawer's turn that can be missed. `land` may run before the turn is
    registered.
  - Or a poll on wall time inside the drawer or the command.
- **Fix the cause** in whichever side is wrong. Raising `drawDone`'s 10 s is not a fix.
- **If the fix needs files beyond this task's Files line**, stop and report rather than editing them: tasks 1 and 3
  own other files in this package.
- **If it cannot be reproduced or explained**, change nothing and report what you ran.

**Acceptance:**
- **Fixed.** A test that forces the race fails on the old code and passes now. If no seam can force it, the load
  command shows failures before and 0 failures in at least as many runs after, with both counts reported.
- `go test ./pkg/wshrpc/wshserver -run 'TestBoardAgentDraw'` passes.
