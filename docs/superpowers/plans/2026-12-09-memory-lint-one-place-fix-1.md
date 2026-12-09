# Gom memory lint về một chỗ — fix round 1

The round-1 Final's Verify timed out after 20 minutes on the merged result. No test failed or hung there: on the same tree,
`go test ./pkg/memhygiene` passes in one process in 599 s on a machine at 90–100 % CPU, with the new lint and Fix all
tests among the slowest (`TestUndoBatchOfAFixRestoresEveryByteAndRemovesTheChange` 33 s,
`TestEvidenceRulesNameTheLintWarnings` 29 s, `TestFixBadRepliesWriteNothing` 22 s). Nearly all of that time is `git`
process starts: every `initRepo` spawns eight git processes (init, four configs, add, commit, rev-parse), and this run
took the package from 157 to 212 tests. One run also failed `TestAsk_queuesSecond` on `askTestWait`'s 10 s deadline;
alone it passes 3/3. This round makes the package's tests cheaper and their waits load-proof, without weakening any
assertion.

**Spec:** `docs/superpowers/specs/2026-12-09-memory-lint-one-place-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/memhygiene ./pkg/wshrpc/... ./pkg/remotemode/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs setup-memory setup-memory-lint chat-memlint-gone`

### Task 1: Cut the git processes in pkg/memhygiene's test helpers, and make the ask wait load-proof
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/memhygiene/helpers_test.go`, `pkg/memhygiene/ask_test.go`

Test code only: no file outside `*_test.go` changes, and no test's assertions change.

1. In `helpers_test.go`, `initRepo` builds the repo once per test binary and copies it per test. A `sync.Once`
   creates a template repo under a directory made with `os.MkdirTemp` in `TestMain`, removed after `m.Run()`, with the
   same steps `initRepo` runs today: `git init --initial-branch=main`, the four configs (user.name, user.email,
   commit.gpgsign false, core.autocrlf false) and the initial commit of `README.md`. Each `initRepo(t)` then copies that
   whole tree, `.git` included, into `t.TempDir()` with plain file copies (`filepath.WalkDir` + `os.MkdirAll` / copy
   bytes, keeping file modes), and spawns no git process. Keep its signature and return value. If any test depends on
   two repos having different initial commit hashes, or on the repo's mtime, say which in your report and keep that
   test's own setup instead.
2. In `commit`, drop the separate `rev-parse HEAD` process if the hash can be had without one; if not, leave it.
   Do not merge `add` and `commit` into one shell line.
3. In `ask_test.go`, `askTestWait`'s deadline goes from 10 s to 60 s, as `sweep_test.go` already waits 30 s: a real
   hang still fails, and a loaded machine no longer does.

Acceptance:
- `go test -count=1 ./pkg/memhygiene` passes.
- Report its wall time before and after your change on the same machine, measured back to back, and the five slowest
  tests after (from `-v`). Say how loaded the machine was (another run's jobs, CPU).
- `go test -count=3 -run '^TestAsk_queuesSecond$' ./pkg/memhygiene` passes.
- `go vet ./pkg/memhygiene` is clean.
