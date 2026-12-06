# Kael sync 12-04, chunk 16 (3 of 3): where an autonomous initiative lands

Third of three specs for chunk 16 of Kael sync 12-04 (effort e6cc6bed). It builds on spec 1
(`2026-12-05-kael-sync-conductor-core-design.md`, the kickoff's landing answer) and spec 2
(`2026-12-05-kael-sync-conductor-brakes-design.md`, the review item and its Merge). It can be built beside spec 2,
once spec 1 has landed.

Fork references (cutoff `902eb174b`): the pipeline design's decisions 8 and 24, `pkg/effortauto/branch.go`
(`CreateBranch`), `pkg/orchestrate/landinitiative.go` (`LandInitiative`), `orchestrate/worktreeroot.go`
(`InitiativeKey`), `wshserver_effortmerge.go`, and the conductor skill's merge step (SKILL.md:119–123).

## What changes

The kickoff's last question picks where the work lands:

- **Initiative branch:** every chunk's run lands on one branch, `wave/init-<oid8>`, in its own worktree. The person
  reviews and merges the whole initiative at the end, with one Merge that is Arc's own land.
- **Straight to main:** each run lands on the project's checkout as runs do today. There is no merge at the end.

## Calls made for main's shape

- **The branch and its tree open at hand-off,** only on the branch landing. They are a run's tree and branch keyed
  `orchestrate.InitiativeKey(oid)` (`"init-" + oid[:8]`, beside `TaskWorktreeKey` and `FinalWorktreeKey`): every land
  helper keys by a run id, so `orchestrate.CreateRunWorktree` (`worktree.go:174`) at the project's HEAD makes
  `wave/init-<oid8>` in `<worktree root>/init-<oid8>` unchanged. `openInitiativeBranch` in `wshserver` makes them
  (`pkg/conductor` stays pure: no git). The worktree sweep leaves the tree (`RunKeyForTreeDir` finds no run key in it:
  `splitRunKey` rejects a key that is not a run UUID, `worktreeroot.go:121`), and Storage lists it as "an autonomous
  initiative's branch", never cleanable. A hand-off whose branch cannot be made is refused and leaves the initiative
  in its kickoff; so is one on a detached HEAD (the branch would have nothing to merge into).
- **The record gains seven fields:** `Branch`, `Worktree`, `BaseBranch` (the project checkout's branch at the hand-off:
  main merges come from it and the final Merge lands into it), `BaseCommit` (the project's HEAD at the hand-off),
  `SyncedTs` (the last merge of the base into the branch, unix ms), `MergeHold` (why the last Merge was held, "" when
  it was not) and `DiffStat` (`git diff --shortstat` of the base against the branch, written when the conductor
  finishes). The ledger's conductor summary carries `Branch`, `BaseBranch`, `SyncedTs` and `MergeHold` to the band.
- **Each chunk's run starts in the initiative's tree.** `main` already branches a run started from a linked
  worktree off that worktree's branch and lands it back into it (`BaseBranch`, `wshserver_runs.go:557`). So
  `createRun` from a conductor on the branch landing sets the run's worktree to `Conductor.Worktree`, and nothing
  else changes in the engine. The run's own landing (`branch` by default) still holds: it lands its `wave/<run>`
  into the initiative branch.
- **The base is merged into the branch before each chunk's run,** so the branch is never more than one chunk behind.
  Arc does it in `createRun`, not the conductor: `orchestrate.SyncInitiative` runs `main`'s `syncBase` (`land.go:603`)
  on a synthetic run built from the record (`ProjectPath` the project checkout, `ID` the key, `LandPath` the tree,
  `BaseBranch` the record's), so the union-merge files (`.arc/union-merge`, the CHANGELOG) resolve as a run's land
  resolves them. It runs after the start's own refusals (brakes, the chunk, a busy chunk), so a refused start merges
  nothing, and under the tree's land turn, so it never races a chunk run landing in that tree; a busy turn refuses the
  start, to be tried again.
  - Why Arc and not the skill (Kael has the conductor run `git merge main` itself): a step Arc does cannot be
    skipped, and `main` already owns branch-into-branch merges at land.
  - It is a merge, never a rebase: history is not rewritten.
  - **A conflict has no resolver session:** `main`'s resolver (`landConflictLand`, `landresolver.go:22`) starts a
    stage session in a run's dag and saves the land on a stored run, and the initiative has neither. The merge is
    aborted and the run refused with `EC-CONDUCTOR-SYNC`, naming the files and the tree; the conductor parks the
    chunk, or starts a worker in the tree to merge the base and resolve, then starts the run again.
    `landConflictLand` holds an unstored run (no `ChannelOID`) naming the files instead of saving to a run that does
    not exist.
  - `Conductor.SyncedTs` records the last merge, which the review item shows.
- **The final Merge is a land:** `orchestrate.LandInitiative` lands `wave/init-<oid8>` into the project's checkout
  through `landRun` (`land.go:257`), with the synthetic run and a synthetic dag: `Setup`, `Check` and `Verify` from the
  newest run that landed on the branch, the initiative's title, and a passed `Final` whose commit is `BaseCommit`, so
  `reverifyHold` runs Check and Verify scoped to everything the initiative changed:
  - the tree gets the plan's Setup first (`PrepareTree`), as a run's landing tree does at submit;
  - Check and Verify re-run on the merged result (`reverifyHold`);
  - `--no-ff`;
  - the tree and the branch removed once it lands;
  - it takes the project's land turn and does not queue: a busy turn or a claimed checkout is a hold ("a run is
    landing in <project>; Merge again once it has");
  - it runs to its end under its own timeout (`LandTimeout`), not the caller's, so a merge is never cut halfway;
  - a hold is kept on the record (`MergeHold`) and shown on the review item and the band.
  It is refused when no run has landed on the branch. A landed result sets the initiative `done` and clears the
  record's branch, tree and hold, so the review item leaves. The Merge is the person's: a conductor or its worker is
  refused it, as the brakes are.
- **The review item** is the kind spec 2 moved here: `initiative-review` (Finished, landing `branch`, initiative not
  `done`), Action `Review`, acts Merge and Report (Report opens the initiative, as the done card's does), built in
  `attentioninitiative.go` beside the other three. Its text is the branch, the done chunks and the diff size; its
  why says when main was last merged in and the last hold. The row's word for it is "review". Until the Merge lands
  the initiative is not done in the Brief (`isDoneInitiative` excepts `conductorReviewing`): it stays in the list and
  the count, its word "review", though every chunk is done.
- **A finished initiative waiting for its Merge cannot be run autonomously again** (`EC-CONDUCTOR-REVIEW`): a new
  conductor record would drop the branch and tree, and the next hand-off could not open them again. Merge it first.
- **Straight to main** needs nothing new: the conductor's runs land as any run does.

## Not taken

- Kael's skill-side `git merge main` (above).
- A choice of landing at creation: only the kickoff shows how big the initiative is (Kael's own reason, kept).

## Fork file to main file

| Fork | Main |
|---|---|
| `effortauto/branch.go` `CreateBranch` | `openInitiativeBranch` (`wshserver`) on `orchestrate.CreateRunWorktree`, `InitiativeKey` |
| `effortauto.GateRun` `data.Worktree = a.Worktree` | same, in `createRun`'s conductor branch |
| skill `git merge main` | `orchestrate.SyncInitiative` (`syncBase` on a synthetic run; a conflict refuses the run), called by `createRun` |
| `landinitiative.go` `LandInitiative` | same name, through `landRun` with a synthetic run and dag |
| `wshserver_effortmerge.go` `EffortMergeCommand` | same name, in `wshserver_conductormerge.go`; called by the review item's Merge |

## Docs and changelog

- `CHANGELOG.md` `Added` (one line): an autonomous initiative can land on its own branch and be merged once at the
  end, with Check and Verify on the merged result.
- The guide section gains the two landings.

## Checks

- Go:
  - `openInitiativeBranch` (made, and refused cleanly when it cannot be, a detached HEAD included);
  - `createRun` from a conductor on the branch landing (worktree set, main merged first, a conflict refused, a refused
    start merges nothing);
  - `LandInitiative` (lands, holds on a failed Verify, refused with no landed run);
  - two chunks on the branch with a commit on main between them: the second sync merges it in, and the Merge lands
    both chunks and the main commit (real repos).
- Live: the review item's Merge on a fixture initiative, in Waiting, the Needs-you strip, the palette and the peek,
  calls the command (stubbed), and a hold shows its reason, on the band too.
- By hand: a real conductor on the branch landing parks or resolves a chunk whose sync conflicts.
