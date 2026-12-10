# wavesrv CPU under agent load: final-stage fix, round 1

**Effort:** effort:d59a11ce-a680-43a5-a536-c11ba3921e97
**Spec:** `docs/superpowers/specs/2026-12-09-wavesrv-cpu-under-agent-load-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/... ./cmd/...`
**Check:** `go vet ./pkg/wstore/ ./pkg/council/ ./pkg/orchestrate/ ./pkg/jarvis/ ./pkg/jarvisvolunteer/ ./pkg/usagestats/ ./pkg/wshrpc/wshserver/`

The final stage's whole-tree Verify failed on two packages the run never touched: `pkg/stablewsh` and `pkg/projectscan`.
Both tests fail on Windows on main as well. Each has a fixture that cannot work on Windows as written, and the code
under test is right. Fix the fixture so that each test checks what it means to check on Windows too. Do not skip either
test, and do not change `stablewsh.go` or `projectscan.go`. Tests only, so there is no CHANGELOG line.

### Task 1: stablewsh's replaced-copy tests read the file id before the replace on Windows
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/stablewsh/stablewsh_test.go`

`TestSync_replacesAnIdenticalCopyThatCannotRun` (line 77) and `TestHeal_replacesACopyThatNoLongerRuns` (line 198) fail
on Windows with "was kept; want a new file in its place", although `replace` (stablewsh.go:116-124) renames a new file
over `dst`. The cause is in the test. On Windows, an `os.FileInfo` from `os.Stat` does not hold the volume and file
index: `os.SameFile` loads them later by opening the path again. By then the path names the new file, so `before` and
`after` describe the same file and `SameFile` returns true.

Add one helper in the test file that returns a FileInfo whose identity is read at once, by opening the file and calling
`(*os.File).Stat`. On Windows that fills the volume and index from the handle. Close the file before returning, since
an open handle would block the rename. Use the helper for the `before` stat in every test in this file that compares
with `os.SameFile` (grep for `SameFile`). Use it for `after` as well, for symmetry. Keep each test's assertions as they
are.

Acceptance:
- `go test ./pkg/stablewsh -run 'TestSync_replacesAnIdenticalCopyThatCannotRun|TestHeal_replacesACopyThatNoLongerRuns'`
  passes on Windows.
- Prove that the fixed tests still catch the bug they guard against. Temporarily make `Sync` keep an identical copy
  even when `Runs` is false, and make `Heal` return without replacing. Both tests must fail. Revert, and say in your
  report that you did this and what each test printed.
- The other tests in the file that use `SameFile` (for example "an identical copy is kept") still pass. They now read
  the identity eagerly too, so they compare the right files.

### Task 2: projectscan's TestFind links the outside folder with a junction when Windows refuses a symlink
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/projectscan/projectscan_test.go`

`TestFind` (line 118) calls `os.Symlink`, which fails on Windows without the symlink privilege ("A required privilege
is not held by the client"). The test then fails before it checks anything. The link is there to prove that `Find`
does not walk into a linked folder (projectscan.go:131-136, where a DirEntry of a link is not a dir).

When `os.Symlink` fails on Windows, make a directory junction instead with
`exec.Command("cmd", "/c", "mklink", "/J", link, target)`. A junction needs no privilege, and on Windows it is the link
Find meets most often (worktrees junction `node_modules`). This is the same fallback `pkg/jarvis/claudetrust_test.go:500-506`
uses. If the symlink fails on another OS, or the junction fails too, call `t.Fatalf` with both errors and the mklink
output. Do not call `t.Skip`: a test that quietly stops checking is what this run must not leave behind. The
expectation stays `[app, deep]`, so the linked folder's `package.json` must not be found. With Go 1.25 a junction's
DirEntry is not a dir (it reports `ModeIrregular`), so `Find` leaves it alone.

Acceptance:
- `go test ./pkg/projectscan -run '^TestFind$'` passes on Windows, both without the symlink privilege (this machine)
  and where a symlink can be made.
- Prove that the junction case still guards the rule. Temporarily make `Find` follow a link, for example by deciding
  is-dir with `os.Stat(path)` instead of `e.IsDir()`. `TestFind` must then fail with the linked folder in its result.
  Revert, and say in your report that you did this and what the test printed.
