# Kael sync 12-04, chunk 16 (3 of 3): where an autonomous initiative lands

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-landing-design.md` (every decision is there; it builds on spec 1, landed at f1db486, and on spec 2, `docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md`, whose run lands before this one starts; the fork's code is a reference to read, never to merge: `git show 902eb174b:<path>`)
**Verify:** `node scripts/verify.mjs ./pkg/conductor/... ./pkg/orchestrate/... ./pkg/storage/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/conductor/... ./pkg/orchestrate/... ./pkg/storage/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/... && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-review conductor-kickoff`

Principles for every worker: build on what specs 1 and 2 landed (`pkg/conductor`, `wshserver_conductor*.go`, the
`EffortConductor` record, `attentioninitiative.go`, `conductorband.ts(x)`, the `effortconductorseed` fixture door)
and on `main`'s land machinery the spec names (`pkg/orchestrate/land.go`, `worktree.go`). Never port the fork's
package shape (no `pkg/effortauto`). Simple and direct, no abstraction for one caller. Errors are handled at the
boundary and never swallowed: a refusal is an `EC-…:` string that says why and what to do. `pkg/conductor` stays pure
(stdlib and `waveobj`): git and the store stay in `pkg/orchestrate` and `pkg/wshrpc/wshserver`. Never hand-edit
generated files: change the Go definition and run `task generate`. Go tests on Windows need
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`; the git tests use the repo helpers in
`pkg/orchestrate/worktree_test.go` (`gitRepoTemplate`). An agent of this run runs no CDP: each UI task writes its
scenario and checks it with `node --check`; the Final runs it.

Every call the spec left open is now in the spec's "Calls made for main's shape" (the `init-<oid8>` key and the
synthetic run, `openInitiativeBranch` in `wshserver`, the seven fields, no resolver session, Setup/Check/Verify from
the newest landed run, the review item, the restart refused while reviewing): read it before your task.

### Task 1: Interfaces: the record's fields, the summary, the key, the merge command, stubs and the scenario module
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `pkg/orchestrate/worktree.go`, `pkg/orchestrate/worktree_test.go`, `pkg/orchestrate/landinitiative.go`, `pkg/wshrpc/wshrpctypes_effort.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_conductormerge.go`, `pkg/wshrpc/wshserver/wshserver_conductorbranch.go`, `pkg/wshrpc/wshserver/wshserver_conductorbranch_test.go`, `pkg/conductor/conductor.go`, `pkg/conductor/conductor_test.go`, `pkg/jarvisstate/jarvisstate.go`, `pkg/jarvisstate/jarvisstate_test.go`, `scripts/cdp/scenarios-conductor-review.mjs`, `scripts/cdp/scenarios.mjs`

- `wtype.go` `EffortConductor`: add, each with a comment, `Branch`, `Worktree`, `BaseBranch`, `BaseCommit` (strings),
  `SyncedTs int64`, `MergeHold string`, `DiffStat string`, json tags lowercase with `omitempty`.
- `worktree.go`: `InitiativeKey(effortOID string) string` (`"init-" + oid[:8]`) beside `FinalWorktreeKey` (`:168`),
  with the fork's comment (`git show 902eb174b:pkg/orchestrate/worktreeroot.go`); test.
- `landinitiative.go` (Task 2 fills the bodies): `type InitiativeTree struct{ Project, Key, Tree, BaseBranch,
  BaseCommit, Title string }`; `SyncInitiative(ctx, t InitiativeTree) (conflicts []string, reason string)` returning
  `nil, "not implemented"`; `LandInitiative(ctx, t InitiativeTree) *waveobj.RunLand` returning a held land
  "not implemented". Each with its doc comment saying what Task 2 makes it do.
- `wshrpctypes_effort.go`: `EffortMergeCommand(ctx, CommandEffortMergeData) (*CommandEffortMergeRtnData, error)`,
  data `{EffortOID, SourceBlock string}` (SourceBlock as `CommandEffortConductorActData`'s: the calling terminal,
  "" for the app), return `{State, Reason, Commit string}` (the land's state: landed or held).
  `EffortConductorSummary` gains `Branch`, `BaseBranch`, `SyncedTs int64`, `MergeHold` (lowercase json, `omitempty`).
- `jarvisstate.go` `conductorSummaryOf` (`:346`) copies the four; its test (`jarvisstate_test.go:406`) sets and
  expects them.
- `wshserver_conductormerge.go`: the command returning `errors.New("not implemented")` (Task 4 fills it).
- `wshserver_conductorbranch.go`: `initiativeTree(e *waveobj.Effort) orchestrate.InitiativeTree` from the record
  (`Project` = `conductorProjectPath(e.Project)`, `Key` = `InitiativeKey(e.OID)`, `Tree` = `Worktree`, `BaseBranch`,
  `BaseCommit`, `Title` = the initiative's title); test. Task 3 adds `openInitiativeBranch` to this file.
- `pkg/conductor/conductor.go`: `LandingBranch = "branch"`, `LandingMain = "main"`; `Phase` unchanged. A
  `Reviewing(c *waveobj.EffortConductor, status string) bool` (finished, landing branch, `Branch` set, initiative not
  `done`) with a test.
- `scenarios-conductor-review.mjs`: `export default function (kit) { return []; }`; `scenarios.mjs` imports it beside
  the brakes modules and spreads it with `JARVIS_KIT`. Task 5 fills it.
- Run `task generate`.

Acceptance: `go build ./...`; `go test ./pkg/orchestrate -run 'TestInitiativeKey'`;
`go test ./pkg/conductor -run 'TestReviewing'`; `go test ./pkg/jarvisstate -run 'TestEffortSummaryConductor'`; `go test ./pkg/wshrpc/wshserver -run 'TestInitiativeTree'`;
`node --check scripts/cdp/scenarios-conductor-review.mjs`.

### Task 2: The branch in git: merge the base in, land
**Depends on:** Task 1 (fills its `landinitiative.go` stubs)
**Model:** sonnet
**Files:** `pkg/orchestrate/landinitiative.go`, `pkg/orchestrate/landinitiative_test.go`, `pkg/orchestrate/landresolver.go`, `pkg/orchestrate/landresolver_test.go`, `pkg/storage/worktrees.go`, `pkg/storage/worktrees_test.go`

Spec "Calls made for main's shape". Reference: `git show 902eb174b:pkg/orchestrate/landinitiative.go` and
`git show 902eb174b:pkg/effortauto/branch.go`.

- `landinitiative.go`:
  - `func (t InitiativeTree) run() *waveobj.Run`: the synthetic run (`ID` = Key, `ProjectPath` = Project, `LandPath` =
    Tree, `BaseBranch`, `Goal` = Title; no `ChannelOID`).
  - `SyncInitiative`: takes the tree's land turn (`tryTakeTurn(t.Tree, t.Key)`, released after; not free, or
    `projectClaimed(t.Tree)` → reason "a run is landing in the initiative's tree <tree>; start this run again once it
    has"), then `syncBase` on `t.run()`. A conflict list means the merge was aborted: `syncBase` aborts it
    (`abortLandTreeMerge`, `land.go:629`); the test checks the tree is clean after.
  - `LandInitiative`: held "nothing has landed on wave/<Key> yet" when no stored run has `BaseBranch` = `wave/<Key>` and
    a landed land (`wstore.GetRunsByLandState(ctx, LandState_Landed)`); else, on
    `context.WithTimeout(context.WithoutCancel(ctx), LandTimeout)` as `landInTurn` does (`landline.go:263`), the
    project's turn (`takeLineTurn(ctx, t.run())`; not free, or `projectClaimed(t.Project)` → held "a run is landing in
    <project>; Merge again once it has"; release with `releaseTurn` then `driveLandLine`, as `landRunLocked` does).
    `g = &waveobj.TaskGroup{Title: t.Title, Setup, Check, Verify, Final: &{State: FinalState_Passed, Commit:
    t.BaseCommit}}` from the newest landed run's dag (`wstore.GetDag(run.DagORef)`); `PrepareTree(ctx, t.Tree,
    g.Setup)` (a failure is held with its tail), then `landRun(ctx, t.run(), g, false)`. A `LandState_Queued` result
    (`claimProject` busy, `land.go:293`) is returned held with the same "a run is landing" reason: the initiative has
    no queue.
- `landresolver.go` `landConflictLand`: `case g == nil || run.ChannelOID == "":` holds naming the files (an unstored
  run has no stage to start a session in). Test.
- `storage/worktrees.go` `judge`: a tree whose folder name starts `init-` reads "an autonomous initiative's branch"
  (still not cleanable). Test.
- Tests (`landinitiative_test.go`, real repos, `gitRepoTemplate` and the `wstore` setup `land_test.go` uses): open a
  tree with `CreateRunWorktree(project, InitiativeKey(oid), head)`; `SyncInitiative` merges a new base commit in, and
  returns the conflicting file with the tree clean after; a CHANGELOG line on both sides resolves (union merge); a busy
  tree turn gives the reason and merges nothing; `LandInitiative` refused with no landed run; lands `--no-ff` into the
  project checkout with the tree and branch removed (seed a stored landed run whose `BaseBranch` is the branch); held
  when Verify fails (a Verify of `false`); held, not queued, when the project's turn is taken. And the spec's two-chunk
  check: a commit on the branch (chunk 1, with a stored landed run), a commit on the base, `SyncInitiative`, a second
  commit on the branch (chunk 2), then `LandInitiative` lands, and the project holds both chunks' files and the base
  commit.

Acceptance: `go test ./pkg/orchestrate -run 'TestSyncInitiative|TestLandInitiative|TestLandConflictLandUnstored'` and
`go test ./pkg/storage -run 'TestJudgeInitiativeTree'` pass.

### Task 3: The hand-off opens the branch, a conductor's run starts in it, and a reviewing initiative is not restarted
**Depends on:** Task 1 (adds to its `wshserver_conductorbranch.go`; uses `InitiativeTree`, `SyncInitiative`, `conductor.Reviewing`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductorbranch.go`, `pkg/wshrpc/wshserver/wshserver_conductorbranch_test.go`, `pkg/wshrpc/wshserver/wshserver_conductor.go`, `pkg/wshrpc/wshserver/wshserver_conductor_test.go`, `pkg/wshrpc/wshserver/wshserver_runs.go`, `pkg/wshrpc/wshserver/wshserver_runs_conductor_test.go`

Spec "Calls made for main's shape": the hand-off, each chunk's run, the base merged in, the restart.

- `wshserver_conductorbranch.go`: `openInitiativeBranch(ctx, e *waveobj.Effort) (branch, tree, baseBranch, baseCommit
  string, err error)` (a `var` seam): the project's folder (`conductorProjectPath`), its current branch
  (`gitinfo.CurrentBranch`; detached → `EC-CONDUCTOR-LANDING: the project is on a detached HEAD, so the initiative
  branch has nothing to merge into; check out a branch, or choose main`) and HEAD, then
  `orchestrate.CreateRunWorktree(project, orchestrate.InitiativeKey(e.OID), head)`. And `var syncInitiative =
  orchestrate.SyncInitiative`, the seam the run tests replace.
- `EffortHandoffCommand` (`wshserver_conductor.go`): replace the `EC-CONDUCTOR-LANDING` refusal with the branch. The
  checks that need no git run first (read the effort, the same refusals), then `openInitiativeBranch` outside the
  store update, then the update writes the answers and the four branch fields. An open that fails refuses the hand-off
  and leaves the kickoff as it was; an update that fails after the open removes the tree and branch
  (`orchestrate.RemoveRunWorktree`). Update its tests (branch accepted with the fields set; open failure leaves
  `HandoffTs` 0; detached HEAD refused).
- `refuseConductorStart` (`wshserver_conductor.go`): refused while `conductor.Reviewing` (`EC-CONDUCTOR-REVIEW:
  initiative <oid> finished on its branch <branch> and waits for its Merge; Merge it from its review item or the band
  before running it again`), so `EffortAutoCommand` never replaces a record that still holds the branch. Test.
- `createRun` (`wshserver_runs.go`): `applyConductorOrigin` (`:145`), for a handed-off conductor on the branch landing,
  sets `data.Worktree = c.Worktree` (refuse `EC-CONDUCTOR-SYNC` when the tree is gone: "the initiative's tree <path>
  is gone; …") and returns that initiative's `initiativeTree(e)` (nil otherwise). The merge runs later, after
  `refuseBrakedStart`, `checkEffortChunk` and `refuseBusyChunk` (`:493-541`) and before the worktree is read (`:566`),
  so a refused start merges nothing and the run branches off the merged tree: `syncInitiative`; a reason refuses the
  run (`EC-CONDUCTOR-SYNC: <reason>`), conflicts refuse it (`EC-CONDUCTOR-SYNC: merging <base> into <branch> conflicts
  in <files>; resolve it in <tree> (git merge <base>), or park the chunk`); otherwise the record's `SyncedTs` is set.
  Tests with the seams replaced: worktree set and the merge called; a conflict refused with the files; a braked or
  busy-chunk start refused without the merge called; the main landing untouched.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestOpenInitiativeBranch|TestEffortHandoff|TestCreateRunConductor|TestRefuseConductorStart|TestEffortAuto'` passes.

### Task 4: The Merge, and the review item
**Depends on:** Task 1 (fills its `wshserver_conductormerge.go`; uses `initiativeTree`, `LandInitiative`, `conductor.Reviewing`)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_conductormerge.go`, `pkg/wshrpc/wshserver/wshserver_conductormerge_test.go`, `pkg/wshrpc/wshserver/wshserver_conductoract.go`, `pkg/wshrpc/wshserver/wshserver_conductoract_test.go`, `pkg/jarvis/attentioninitiative.go`, `pkg/jarvis/attentioninitiative_test.go`

Spec "The final Merge is a land" and "The review item". Reference:
`git show 902eb174b:pkg/wshrpc/wshserver/wshserver_effortmerge.go`.

- `EffortMergeCommand`: the Merge is the person's: `conductorSourceTab(ctx, data.SourceBlock, "EC-CONDUCTOR-MERGE")`
  and `conductorAbove` refuse a conductor or its worker, as `EffortConductorActCommand` does
  (`wshserver_conductoract.go:63-74`). Refused unless `conductor.Reviewing` (`EC-CONDUCTOR-MERGE: initiative <oid> is
  not finished on its branch; nothing to merge`). Calls `orchestrate.LandInitiative(initiativeTree(e))` through a `var`
  seam. Landed: one update sets the initiative `done` (through `jarvis.ApplyEffortOpsAs`, as the acknowledgement does),
  clears `Worktree`, `Branch`, `MergeHold` and spec 2's brakes; returns `{landed, "", commit}`. Held: one update sets
  `MergeHold`; returns `{held, reason, ""}` (not an error: the card shows the reason). Tests with the seam (landed,
  held, not reviewing, from a conductor's tab).
- `EffortFinishCommand` (`wshserver_conductoract.go`, spec 2's): on the branch landing, also writes `DiffStat` from
  `git diff --shortstat <BaseBranch>...<Branch>` in the project (a `var` seam), run before and outside the
  `effortstore.Update` closure (read the effort first); the update writes the result. A failure leaves it empty and is
  logged. Test.
- `attentioninitiative.go`: `AttentionInitiativeReview = "initiative-review"`, built when `conductor.Reviewing`: Key
  `initiative-review:<oid>`, Action `Review`, Text `<branch> → <base> · <done chunks> chunks · <DiffStat>`, Why `Main
  last merged in <age of SyncedTs>.` plus `Last Merge held: <MergeHold>.` when set, WaitingSince the newest chunk's
  `UpdatedTs`. Tests.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestEffortMerge|TestEffortFinishDiffStat'` and
`go test ./pkg/jarvis -run 'TestInitiativeItemsReview'` pass.

### Task 5: Merge in Waiting, the strip, the palette, the peek and on the band, and the branch on the band
**Depends on:** Task 1 (fills its `scenarios-conductor-review.mjs`; uses the generated `EffortMergeCommand` and summary fields)
**Model:** sonnet
**Files:** `frontend/app/view/jarvis/attentionact.ts`, `frontend/app/view/jarvis/attentionact.test.ts`, `frontend/app/view/jarvis/attentionrun.ts`, `frontend/app/view/jarvis/attentionrun.test.ts`, `frontend/app/view/jarvis/petacts.ts`, `frontend/app/view/jarvis/petacts.test.ts`, `frontend/app/view/jarvis/petactrun.ts`, `frontend/app/view/jarvis/petactrun.test.ts`, `frontend/app/view/jarvis/petpeek.tsx`, `frontend/app/view/jarvis/petpeekmodel.ts`, `frontend/app/view/jarvis/petpeekmodel.test.ts`, `frontend/app/view/jarvis/briefingmodel.ts`, `frontend/app/view/jarvis/briefingmodel.test.ts`, `frontend/app/view/jarvis/briefrows.ts`, `frontend/app/view/jarvis/briefrows.test.ts`, `frontend/app/view/jarvis/briefcards.ts`, `frontend/app/view/jarvis/briefcards.test.ts`, `frontend/app/view/jarvis/effortmodel.ts`, `frontend/app/view/jarvis/effortmodel.test.ts`, `frontend/app/cockpit/command-palette.tsx`, `frontend/app/cockpit/palette-needs.ts`, `frontend/app/cockpit/palette-needs.test.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/cockpit/sidecarneeds.test.ts`, `frontend/app/view/agents/needsyoustripmodel.ts`, `frontend/app/view/agents/needsyoustripmodel.test.ts`, `frontend/app/view/agents/notifyevents.ts`, `frontend/app/view/agents/notifyevents.test.ts`, `frontend/app/view/jarvis/conductorband.ts`, `frontend/app/view/jarvis/conductorband.test.ts`, `frontend/app/view/jarvis/conductorbandview.tsx`, `scripts/cdp/scenarios-conductor-review.mjs`

- `initiative-review` in every kind list spec 2 added its three to (grep `"initiative-done"`: the files above), word
  "Initiative to review", with a test case beside each `initiative-done` one.
- `attentionact.ts`: kind `conductor-merge`, label "Merge", for `initiative-review` with an `effort:` oref; its second
  act is Report (kind `open`), as `initiative-done`'s is (`:211`). `attentionrun.ts`: asks first ("Merge <initiative>
  into the project's checkout? Check and Verify run on the merged result first."), calls `RpcApi.EffortMergeCommand`
  with a long timeout (the land re-runs Check and Verify: 20 minutes, one named constant both runners import); a held
  result throws its reason to the feedback, as `landAgain` does; landed says "Merged · <initiative>".
  `petacts.ts` / `petactrun.ts` the same. Tests.
- `effortmodel.ts` (`:143`): the conductor copy carries `branch`, `baseBranch`, `syncedTs`, `mergeHold`. Test.
- `conductorband.ts` / `conductorbandview.tsx`: the branch landing's line ("Lands on <branch>, main merged in <age>",
  "main not merged in yet" before the first sync); reviewing (finished, landing `branch`, `branch` set) → control
  Merge (same call and confirmation, naming the base: "Merge <initiative> into <baseBranch>? …") and the `mergeHold`
  reason under it when set. The row's word: `conductorWord` takes the summary's reviewing state and answers
  `{ word: "review", tone: "asking" }` for it; its callers `briefcards.ts:183` and `briefrows.ts:251` pass it. Tests.
- Scenario `conductor-review` (`scenarios-conductor-review.mjs`, `JARVIS_KIT`, shaped as
  `scenarios-conductor-waiting.mjs`; an initiative seeded with `effortconductorseed` as finished on the branch with a
  `DiffStat` and `SyncedTs`; `EffortMergeCommand` stubbed with `stubRpc`, `scripts/cdp/council/fixtures.mjs:474`).
  Steps:
  1. the review item in Waiting shows the branch, the chunk count, the diff size, Merge and Report;
  2. the Cockpit's Needs-you strip shows it with Merge (as waiting's 2a);
  3. the command palette's Needs-you scope lists it (as waiting's 2b);
  4. the creature's peek shows it with Merge (as waiting's 2c);
  5. Merge (confirmed) calls `EffortMergeCommand` once with the initiative's oid (`rpcCalls`);
  6. a stubbed held result shows its reason in the feedback;
  7. a record seeded with `MergeHold` shows the reason on the band under Merge, the band's branch line, and the row's
     word "review".
  Teardown: `unstubRpc`, close the palette and the peek, clear the seed, delete the initiative.

Acceptance: `npx vitest run` on the test files above; `node --check scripts/cdp/scenarios-conductor-review.mjs`;
scenario `conductor-review` steps 1–7.

### Task 6: The kickoff asks where it lands; the skill, the guide, the changelog and the hand checks
**Depends on:** Task 2 (the skill and the guide describe its sync refusals and the Merge's holds), Task 3 (the hand-off and runs on the branch), Task 4 (the Merge), Task 5 (the band and the card)
**Model:** sonnet
**Files:** `skills/conductor/SKILL.md`, `skills/skills_test.go`, `scripts/cdp/scenarios-conductor-kickoff.mjs`, `docs/guide/jarvis.md`, `CHANGELOG.md`, `docs/hand-checks.md`

- `SKILL.md`: the kickoff's last question is the landing: the initiative branch (every chunk on one branch, merged once
  at the end, for an initiative big enough that main should not see it half done) or straight to main; write the
  answer as `"landing"`. Replace the "landing is main" paragraph (`:52-55`). On the branch: Arc starts each run in the
  tree and merges main in first; `EC-CONDUCTOR-SYNC` means park the chunk or start a worker in the tree to merge and
  resolve, then start the run again (a busy tree: start it again shortly); the finish is the same, and the person's
  Merge lands it. `skills_test.go`: pins it breaks; one that the skill names both landings and `EC-CONDUCTOR-SYNC`.
- `scenarios-conductor-kickoff.mjs`: one step after its last: a kickoff file with landing `branch` shows the bar's
  "lands on the initiative branch" (`kickoffLine`, `brainstormmodel.ts:471`), the row's "The initiative branch, merged
  once at the end." (`:467`) and Hand off enabled. Also harden step 4 (the stubbed refusal), which failed once in spec
  1's Final (run 16dd2932, round 2) and passed on a rerun: after its refused Hand off the pane turned to "Working ·
  Taking in your change.", which unmounts the bar before the step read it. Before the click, wait until step 3's sent
  line has settled (the pane shows the bar again and no working line), and poll for the refusal's text on the bar
  instead of reading it once. If the working line still comes back after a refusal that sent nothing, that is a
  product race in the poller (`brainstormpoller.ts` `pollAndMerge`): say so in the task's report rather than hiding it
  in the scenario. This closes the Flaky tests proposal filed for it.
- `docs/guide/jarvis.md`, "Run autonomously", in Vietnamese as the section is: the two landings, the branch's tree,
  main merged in before each chunk, a conflict, the review item and Merge (Check and Verify on the merged result), a
  hold, and that a finished initiative waiting for its Merge cannot be run again until merged. Remove the last
  "Chưa có" line.
- `CHANGELOG.md`, top section, `Added`, one line: an autonomous initiative can land on its own branch and be merged
  once at the end, with Check and Verify on the merged result.
- `docs/hand-checks.md`, today, `(arcterm)`: a real conductor on the branch landing whose chunk's sync conflicts with
  main parks the chunk or resolves it in the tree (the two-chunk flow itself is Task 2's Go test).

Acceptance: `go test ./skills -run 'TestConductor'`; `npx vitest run frontend/app/cockpit/whatsnew.test.ts`;
`node --check scripts/cdp/scenarios-conductor-kickoff.mjs`; scenario `conductor-kickoff` its new last step.
