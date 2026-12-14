# Round 1 fix: TestRunsInLandLine's stored lands keep the land driver landing nothing

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Verify:** `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./pkg/wshrpc/wshserver`

### Task 1: Seed TestRunsInLandLine's lands as fixtures
**Depends on:** none
**Files:** `pkg/wshrpc/wshserver/runlists_test.go`

The final stage failed: `go test ./pkg/wshrpc/wshserver` fails `TestAResolverCompletingMovesItsLandOn` (pkg/wshrpc/wshserver/wshserver_leadcomplete_test.go:536). The plan run's land reads `pending` with Force and ResolverTried set, or `held` ("the resolver ended without finishing"), right after the resolver's complete. The test passes alone. In the full package it failed 3 runs of 3, on this branch's base too, since this run changed only a key list.

The cause is in the same test file as the run's own change. `TestRunsInLandLine` (pkg/wshrpc/wshserver/runlists_test.go:134) stores runs `q-origin` and `q-plain` with a `queued` land, and `p-origin` with a `pending` one, through `wstore.AppendRun`. None of them has a LandPath. The store outlives the test. Once any later test drives the land line (`orchestrate.LandRun` drives it when it lets go of the turn, as `TestAManualLandGetsAConventionalSubject` does), `driveLandLinePass` (pkg/orchestrate/landline.go:225) gives the turn to `q-origin`. Then `landInTurn` (landline.go:263) gets nil from `landRunLocked` (no LandPath, pkg/orchestrate/land.go:80) and drives the line again, which picks `q-origin` again. The driver loops for the rest of the package. Each pass runs `tendResolvingLands`, so the resolver test's land is tended and landed while the test still checks it is untouched. A temporary stack log showed this loop, with `q-origin` the land it picked each time.

The land driver skips a land marked `Fixture`: the queue scan (landline.go:239), the boot requeue of pending lands (landline.go:288) and the resolver tend (pkg/orchestrate/landresolver.go:88) all skip it. `runsInLandLine` and `GetChannelRunsCommand` (pkg/wshrpc/wshserver/wshserver_channels.go:91) do not read Fixture, so the test still checks the same lists. In `TestRunsInLandLine`, make the `land` helper return `&waveobj.RunLand{State: state, Fixture: true}`, with a one-line comment that the store outlives the test and the land driver must never take these lands. Change nothing outside this test, and nothing in pkg/orchestrate.

Acceptance:
- `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu" go test ./pkg/wshrpc/wshserver -count=1 -run '^(TestRunsInLandLine|TestAManualLandGetsAConventionalSubject|TestAResolverCompletingMovesItsLandOn)$'` passes. Without the change it fails `TestAResolverCompletingMovesItsLandOn` in both subtests (about 4 s).
- `TestRunsInLandLine` still passes with the same expected lists.

Leave the two failures the first plan names alone (`TestViewModFixtures`, `browsershim.test.ts`): held run 597c5779 fixes them and does not touch runlists_test.go.
