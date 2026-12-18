# Land anyway on a dirty hold: round 2 fixes

**Spec:** `docs/superpowers/specs/2026-12-18-force-land-dirty-hold-design.md` (decisions 11 and 12 name the printed command; decision 7 the put-back guards)
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate ./pkg/jarvis ./pkg/waveobj ./pkg/wshrpc/... ./cmd/wsh/cmd`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs land-anyway-dirty`

### Task 1: The printed Land anyway command pastes back for any file name
**Depends on:** none
**Files:** `pkg/jarvis/attention.go`, `pkg/jarvis/attention_test.go`, `cmd/wsh/cmd/wshcmd-runs.go`, `cmd/wsh/cmd/wshcmd-runs_test.go`

The defect: `runsLandLines` (`cmd/wsh/cmd/wshcmd-runs.go`, the `land anyway:` line) and `landHeldItem`'s why
(`pkg/jarvis/attention.go`, the overlap branch) both print `--carry ` + `strings.Join(overlap, ",")`, with no quoting.
A file name holding a space splits into two shell words, and one holding a comma splits into two files, because
`--carry` is a pflag string slice that reads each value as one CSV record. The printed command then names files the
hold does not list, and the land holds again.

Decisions:
- One exported function in `pkg/jarvis` builds the flag's value, and both printers call it: the single source for
  how a carry list is written on a command line (`cmd/wsh/cmd` already imports `pkg/jarvis`). Suggested name
  `CarryArg(files []string) string`.
- It writes the list as one CSV record with `encoding/csv` (so a name holding a comma or a double quote is CSV-quoted,
  which the slice flag reads back whole), then shell-quotes the record with `shellutil.HardQuote`
  (`pkg/util/shellutil/shellquote.go`), the repo's POSIX quoting. Ordinary names stay bare, so
  `--carry src/app.ts,src/b.ts` prints exactly as today. Keep the comma-list form the guide and `--help` document; do
  not change the flag's type.
- Leading or trailing spaces in a name are out of scope: `runsLandFlags` trims names by design (t-3's decision).

Acceptance (`go test ./pkg/jarvis -run 'TestCarryArg|TestLandHeldItem'` and
`go test ./cmd/wsh/cmd -run 'TestRunsLand'`; on Windows prefix `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`):
- `TestCarryArgRoundTrips` (table): for `[src/app.ts]`, `[src/app.ts src/b.ts]`, `[docs/My File.md]`,
  `[a,b.txt c.txt]` and `[q"uote.txt]`, the result equals a literal written in the test, and the first two equal
  today's bare comma join.
- In `cmd/wsh/cmd`, a test feeds `runsLandFlags` `--force --carry <value>`, where `<value>` is the word a POSIX shell
  gives for each table row's printed text (written literally in the test), and gets back the row's list exactly.
- The existing `runsLandLines` and `landHeldItem` tests still pass, and one case each shows a name with a space printed
  quoted.

### Task 2: A failed merge's put-back notes reach the hold reason
**Depends on:** none
**Files:** `pkg/orchestrate/landcarry_test.go`

The gap: nothing drives a real failed `git merge` through `LandRunCarrying` and checks that `restoreEdits`' notes are
appended to the hold's reason (`land.go`, the `reason += "; " + strings.Join(notes, "; ")` after `mergeRefusal`).
`TestPutBackLeavesAFileWrittenDuringTheMerge` calls `putBackEdits` and `restoreEdits` directly. This task adds the test
only. A code change is in scope only if the test finds a defect; then fix it in `pkg/orchestrate/land.go` or
`landunion.go` and say so in the report.

Decisions:
- Drive the real path: a forced press naming a clean, non-union carried file, then a merge that git refuses after the
  reset, while the carried file no longer holds the pre-merge HEAD version. The existing helpers show one way to
  refuse the merge (`refuseCommits` in `merge_test.go` installs a failing `commit-msg` hook). A hook that also writes
  the carried file is one way to change it during the merge. If `git merge --abort` makes the hook route unworkable,
  add one seam var beside `beforeCarryReset` in `landunion.go`, run between the reset and the merge, and say why in
  the report.

Acceptance (`go test ./pkg/orchestrate -run 'TestCarryNotesAPutBackOnAFailedMerge'`; Windows prefix as above):
- `TestCarryNotesAPutBackOnAFailedMerge`: the land is held. Its reason holds the merge refusal and, after `; `, the
  note "the uncommitted edit to <file> was not put back". The file holds what was written during the merge. The saved
  copy named in the note exists and holds the press's edit.
