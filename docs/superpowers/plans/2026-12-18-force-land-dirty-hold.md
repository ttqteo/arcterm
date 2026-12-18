# Land anyway on a hold made by another agent's unsaved edits

**Spec:** `docs/superpowers/specs/2026-12-18-force-land-dirty-hold-design.md` (its "Decisions made for the plan" section settles every name, rule and text below)
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate ./pkg/jarvis ./pkg/waveobj ./pkg/wshrpc/... ./cmd/wsh/cmd`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs land-anyway-dirty`

### Task 1: The wire fields
**Depends on:** none
**Files:** `pkg/waveobj/wtype.go`, `pkg/wshrpc/wshrpctypes_runs.go`, `pkg/wshrpc/wshrpctypes_channels.go`, `frontend/types/gotypes.d.ts`, `cmd/wsh/cmd/wshcmd-runs_test.go`

Add the three fields of spec decision 1, each with a doc comment saying what it holds and when it is set:
`RunLand.Overlap []string` (`json:"overlap,omitempty"`), `CommandLandRunData.Carry []string` (`json:"carry,omitempty"`,
"the files a Land anyway press carries; only with Force"), and `AttentionItem.Overlap []string`
(`json:"overlap,omitempty"`, set only on run-land-held). Also reword the `RunLand.Force` comment: force goes past a
failed final stage. Carrying edits is never saved and needs the press's own list. Run `task generate`; never
hand-edit `gotypes.d.ts`. The `Carry` slice makes `CommandLandRunData` non-comparable. Line 726 of
`cmd/wsh/cmd/wshcmd-runs_test.go` (`TestRunsLandAndAckSendTheirRpcs`) compares it with `!=`. Make it compare the fields,
or use `reflect.DeepEqual`.

Acceptance: the regenerated `frontend/types/gotypes.d.ts` adds `overlap?: string[]` to `RunLand` and `AttentionItem`
and `carry?: string[]` to `CommandLandRunData`, and no other generated file changes. These pass: `go build ./...`,
`go vet ./cmd/wsh/cmd ./pkg/wshrpc/...`, `go test ./cmd/wsh/cmd -run 'TestRunsLandAndAckSendTheirRpcs'` and
`task check:ts`.

### Task 2: The engine carries a press's named edits across the land
**Depends on:** Task 1 (uses RunLand.Overlap and CommandLandRunData.Carry)
**Files:** `pkg/orchestrate/land.go`, `pkg/orchestrate/landunion.go`, `pkg/orchestrate/landline.go`, `pkg/orchestrate/queue.go`, `pkg/orchestrate/land_test.go`, `pkg/orchestrate/landunion_test.go`, `pkg/orchestrate/landcarry_test.go`, `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_landing_test.go`

Implement spec decisions 2–7, 9 and 10 and the spec's "What force does to the edits" and "Guards on the carry":
- Add `func LandRunCarrying(ctx context.Context, channelID, runID string, carry []string) (*waveobj.RunLand, error)`: a
  forced land that carries the named files. `LandRun` keeps its signature. Both delegate to one unexported function.
- Thread the press's list through `landRun`, `landPrecheck` (so through `checkoutHold`; update `queue.go`'s call),
  `clearEditedCopies` and `unstagedOverlap`. Keep the signature of the unexported
  `landRun(ctx, run, g, force)`. Its other caller is `landinitiative.go:123`, which must carry nothing. The carry
  goes through a sibling that `landRun` wraps with no list. A named file tries `carryableEdit` under the clean-merge
  rule. A union file keeps the add-only rule.
- The clean-merge rule (decision 5) needs `git merge-file`'s conflict count. `mergeFileDiff3` (`landunion.go`, about
  line 405) throws it away today. Return it and update its three callers in `landunion.go`. `carriedEdit` records the
  rule it was read under, so `onto` applies the same rule when `putBackEdits` calls it after the merge.
- A queued press keeps its list in memory until its turn and drops it once the land leaves `queued` (decision 4).
  The list is read in `landRunLocked` (`land.go`). The land driver reaches that function through `landline.go:266`.
- The re-read guard runs before the reset in `setAsideEdits`. The put-back guards run in `putBackEdits` and
  `restoreEdits`, and the notes of `restoreEdits` join the failed merge's reason (decisions 6, 7).
- A landed land notes each named file it carried (decision 8).
- Set `Overlap` on every unstaged-edit hold (decision 2). `requeueCleanedLand` saves the current `Reason` and
  `Overlap` on a changed `Dirty` hold, and `retryHeldLands` skips `Fixture` lands (decision 10).
- `LandRunCommand` calls `LandRunCarrying` when `Carry` is non-empty. It refuses `Carry` without `Force`.

Acceptance: these focused tests pass (`go test ./pkg/orchestrate -run '<names>'`; on Windows prefix
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`). Each is named in `landcarry_test.go` unless noted.
- `TestCarryLandsACleanEditToACodeFile`: a forced press naming a non-union file lands. The edit is in the checkout on
  top of the merged file, and the land's notes name the file.
- `TestCarryHoldsOnAClashAndLeavesTheFile`: the hold names the file "(does not merge cleanly)", `Overlap` lists it,
  and the file is byte for byte as it was.
- `TestCarryHoldsWhenTheEditChangesBeforeTheReset`: through a test seam between the read and the reset. The land
  holds dirty, and both the file and the change survive.
- `TestCarryHoldsAnAddOnlyOverlapInACodeFile`: no add-only resolve outside union files.
- `TestOverlapHoldWithoutCarryIsUnchanged`: a press without a list holds as today and sets `Overlap`. A staged-changes
  hold sets no `Overlap`.
- `TestCarryHoldsAnOverlapThePressDidNotName`.
- `TestCarryDoesNotSurviveARetry`: a clash-held press's land, requeued by the watchdog once the clash is gone, carries
  nothing. A failed-final `LandRun(force)` carries nothing.
- `TestQueuedPressCarriesInItsTurn`: the list is used when the land driver gives the land its turn, and dropped
  after.
- `TestPutBackLeavesAFileWrittenDuringTheMerge`: covers `putBackEdits` and `restoreEdits`. The agent's write stays,
  the saved copy stays under `arc-carried/<run>`, and a note names it.
- `TestWatchdogSavesTheCurrentOverlap`: the saved `Overlap` follows the checkout, and a `Fixture` held land is left
  as written.
- `TestLandRunCommandRefusesCarryWithoutForce`, in `wshserver_landing_test.go`.
Existing land tests still pass.

### Task 3: `wsh runs land --carry`, the attention item, and the docs
**Depends on:** Task 1 (uses CommandLandRunData.Carry, RunLand.Overlap and AttentionItem.Overlap)
**Files:** `cmd/wsh/cmd/wshcmd-runs.go`, `cmd/wsh/cmd/wshcmd-runs_test.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_test.go`, `docs/guide/orchestrator.md`, `CHANGELOG.md`, `docs/hand-checks.md`

- `wsh runs land` gets `--carry <files>`, a string slice refused without `--force` (decision 11). Its help says what
  `--force` covers now: a failed final stage, and with `--carry`, the named files' unsaved edits, which are put back
  on top.
- `runsLandLines` adds a line under a held land with an `Overlap`:
  `         land anyway: wsh runs land <id> --force --carry <a,b>`.
- `landHeldItem` copies `Overlap` onto the item, with decision 12's why.
- `docs/guide/orchestrator.md` (Vietnamese, like the rest of the guide) covers the new Land anyway on this hold.
  Update the dirty-hold paragraph, the held-land paragraph and the `wsh runs land` table row.
- Add one `CHANGELOG.md` line under Changed in the top section, written for the user, not `<!-- big -->`.
- Add a `docs/hand-checks.md` line titled "(arcterm) …": press Land anyway on a live dirty hold, and check the other
  agent's edit is still in its file, on top of the landed version. Check also that the pet's peek and the Sidecar
  show Land anyway on that hold, with the same confirm naming the files. No scenario draws those two; their model
  tests in Task 4 are the run's only check of them.

Acceptance: these tests pass.
- `go test ./cmd/wsh/cmd -run 'TestRunsLandLinesOffersLandAnywayOnAnOverlap|TestRunsLandCarryNeedsForce'`.
- `go test ./pkg/jarvis -run 'TestLandHeldItemCarriesTheOverlap'`: the overlap is on the item with the new why. A
  failed-final item and a staged-changes item read as today.

### Task 4: Land anyway in every place Land again shows
**Depends on:** Task 1 (uses the generated RunLand.overlap, AttentionItem.overlap and CommandLandRunData.carry types)
**Files:** `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/landrun.ts`, `frontend/app/view/jarvis/landrun.test.ts`, `frontend/app/view/jarvis/runsheetmodel.ts`, `frontend/app/view/jarvis/runsheetmodel.test.ts`, `frontend/app/view/jarvis/runsheet.tsx`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/view/jarvis/petacts.test.ts`, `frontend/app/view/jarvis/petactrun.ts`, `frontend/app/view/jarvis/petactrun.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/attentionrun.test.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/view/jarvis/briefingmodel.test.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/needsyoustripmodel.test.ts`, `scripts/cdp/scenarios-land-anyway-dirty.mjs`, `scripts/cdp/scenarios.mjs`

Implement spec decision 13 and "Where the button shows" and "The confirm":
- `landNeedsForce(land: { reason?: string | null; overlap?: string[] | null } | null | undefined)`.
- `AttentionActInput.overlap?: string[]`, filled wherever `reason` is (briefingmodel, needsyoustripmodel, petacts).
- `confirmForceLand(what: string, overlap: string[] | undefined, onConfirm)`.
- `landAgain(channelId, runId, force, carry?)`.
- The `PetAct` land verb gets `carry?: string[]`. The Sidecar's buttons come from these acts.
- Each Land anyway press on an overlap hold, in the strip, the Brief, the pet, the Sidecar and the run sheet, sends
  `carry = overlap`. The run sheet's `next` line uses decision 13's text.
- Add the CDP scenario `land-anyway-dirty` in its own file and register it in `scripts/cdp/scenarios.mjs`. It makes a
  channel with a temp project and one deferred run, written done with the land `{ state: "held", dirty: true,
  overlap: ["src/app.ts"], reason: "the checkout has unstaged edits to files the run changes: src/app.ts",
  fixture: true }`. Write it as the run-sheet scenario's `lineRun` does (`{ ...land, fixture: true }`,
  `scenarios.mjs` about line 82016): no dag, no agent. `fixture: true` is required. Without it the watchdog picks up
  the dirty hold, and on a temp project with no git repo it rewrites the reason and clears the overlap (decision 10).
  Teardown removes the channel and the temp dir.

Acceptance:
- vitest `attentionact.test.ts`, `runsheetmodel.test.ts`, `petacts.test.ts`, `landrun.test.ts`,
  `attentionrun.test.ts`, `petactrun.test.ts`, `briefingmodel.test.ts` and `needsyoustripmodel.test.ts` cover these
  cases. An overlap hold gets Land anyway. A failed final still gets Land anyway with today's confirm. Staged changes
  and other holds keep Land again. The `next` line matches. The confirm text matches the spec with the files named.
  The press sends `carry`.
- `task check:ts` passes.
- Scenario steps in `land-anyway-dirty`, each with a screenshot:
  - "1. the held run's sheet says Not merged back with the reason, and its land button reads Land anyway".
  - "2. the sheet's next line says Land anyway lands it now and keeps those edits on top".
  - "3. Land anyway opens a confirm that names src/app.ts and says the edits are put back on top of the merged files".
  - "4. Cancel closes the confirm, and the run's land is still held with its overlap".
  - "5. the Brief's Waiting row for the run offers Land anyway".
  - "6. the Needs you strip's row for the run, on the Agent surface, offers Land anyway".
