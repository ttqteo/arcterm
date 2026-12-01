# Detached commands under the agent that ran them: round 2 fixes

Fast track (1 task). Two minor findings from the end review and the final verifier on the merged result.

**Spec:** `docs/superpowers/specs/2026-12-01-detached-in-tree-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/devservers/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs detached-tree monitor-tasks`

### Task 1: A failed process read neither migrates nor stops; a dismissed row never comes back
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/devservers/detached.go`, `pkg/devservers/detached_test.go`, `pkg/devservers/devservers_os.go`, `pkg/wshrpc/wshserver/wshserver_devservers.go`, `pkg/wshrpc/wshserver/wshserver_devservers_test.go`, `frontend/app/view/agents/detachedstore.ts`

1. **The migration runs only on a real process read.** Today, when `memusage.ReadTable` fails, `OSProcProbe` returns a
   probe that says every pid is alive and `ListDetached` still migrates a version-1 file. It marks nothing dismissed
   and writes `v: 2`, so launches that stopped before the upgrade later show as stopped rows. Make the failed read
   explicit. `ListDetached` takes `probe *ProcProbe`, where nil means the process list could not be read. With nil,
   no launch is marked stopped and a version-1 file is not migrated or written; the launches list as stored. The next
   list with a real probe migrates. `OSProcProbe` returns `(nil, err)` on a failed read, so the always-alive stand-in
   goes. `ListDetachedCommand` logs the error as today and passes nil. Update every caller and test of the changed
   signature.
2. **A dismissed launch stays filtered out of later readings.** In `detachedstore.ts`, `dismissDetached` deletes the id
   from `dismissing` as soon as the RPC returns. A `loadDetached` reading that was taken before wavesrv wrote the
   dismiss, and lands after that delete, puts the row back until the next 15 s poll. On success, keep the id in
   `dismissing`: wavesrv never lists a dismissed launch again, so the set only grows by the person's dismisses in a
   session. Rename the set and its comment to say it holds the dismissed launches. On failure, remove the id and reload,
   as today.

Acceptance (`go test ./pkg/devservers -run 'Detached'` and `go test ./pkg/wshrpc/wshserver -run 'Detached'`):
- a version-1 file listed with a nil probe returns its launches, none stopped, and the file on disk is byte-identical
  (still a bare array). A following list with a probe that has those pids gone migrates them dismissed and writes `v: 2`;
- a version-2 file listed with a nil probe marks no running launch stopped and writes nothing;
- the handler test: with the probe var failing, `ListDetachedCommand` still returns the stored launches with no error;
- `task check:ts` passes; `detached-tree` and `monitor-tasks` still pass in the Final.
