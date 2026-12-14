# Branch fix: a run list row carries Run.NoAutoPauseUntil

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Verify:** `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./pkg/wshrpc/wshserver`

### Task 1: Name noautopauseuntil in cutRunListKeys
**Depends on:** none
**Files:** `pkg/wshrpc/wshserver/runlists_test.go`

Before anything else, run `wsh effort show 39803de1-7419-4f4d-8a18-a0c32e3a8199 --kickoff` and weigh the change against it.

The initiative branch wave/init-39803de1 fails `TestCutRunCarriesTheListFields` (pkg/wshrpc/wshserver/runlists_test.go). Run 6f9f1e86 added `NoAutoPauseUntil int64 \`json:"noautopauseuntil,omitempty"\`` to waveobj.Run (pkg/waveobj/wtype.go). main's list-cut test (c3fb031e8) asks every new Run field to be decided in cutRun (pkg/wshrpc/wshserver/wshserver_channels.go) and named in `cutRunListKeys`. The failure held run 597c5779's land.

cutRun copies every field of the run and blanks only the large ones (Report, Evidence's sections, a long Goal). noautopauseuntil is one int64, like lastresumedts, so a run list row carries it and cutRun needs no change. Add `noautopauseuntil` to `cutRunListKeys`. Change nothing else.

Acceptance: `go test ./pkg/wshrpc/wshserver -run '^TestCutRunCarriesTheListFields$'` passes. It fails before the change, with noautopauseuntil in "got" and not in "want".

Verify is the one Go package on purpose, not `node scripts/verify.mjs`. The branch has two other failures: `TestViewModFixtures` (pkg/orchestrate, a stale `claude/arc-view-mod/testdata/worker.txt`) and `browsershim.test.ts` (`drag_pasteboard_paths`). Held run 597c5779 already fixes both, and it can land only once this fix is on the branch. Do not fix them here: the same files changed twice would conflict at 597c5779's land. If `go test ./pkg/wshrpc/wshserver` fails for another reason, report it with its output, and say whether it fails on the base too.
