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

- **The branch and its tree open at hand-off,** only on the branch landing. They are made with `main`'s run worktree
  helper (`orchestrate.CreateRunWorktree`, `worktree.go:174`) at the project's HEAD. The key is
  `InitiativeKey(oid)` beside `TaskWorktreeKey` and `FinalWorktreeKey`, under the same worktree root, so Storage and
  `task worktree:cleanup` see it like a run's tree. `Conductor.Branch` and `Conductor.Worktree` record them. A
  hand-off whose branch cannot be made is refused and leaves the initiative in its kickoff.
- **Each chunk's run starts in the initiative's tree.** `main` already branches a run started from a linked
  worktree off that worktree's branch and lands it back into it (`BaseBranch`, `wshserver_runs.go:557`). So
  `createRun` from a conductor on the branch landing sets the run's worktree to `Conductor.Worktree`, and nothing
  else changes in the engine. The run's own landing (`branch` by default) still holds: it lands its `wave/<run>`
  into the initiative branch.
- **Main is merged into the branch before each chunk's run,** so the branch is never more than one chunk behind.
  Arc does it in `createRun`, not the conductor: `git merge --no-ff main` in the initiative tree. A conflict goes
  through `main`'s land conflict path (`landresolver.go`), as `syncBase` sends a run's base conflict there. A merge
  that cannot be resolved refuses the run with the conflict named, and the conductor parks the chunk.
  - Why Arc and not the skill (Kael has the conductor run `git merge main` itself): a step Arc does cannot be
    skipped, and `main` already owns branch-into-branch merges at land.
  - It is a merge, never a rebase: history is not rewritten.
  - `Conductor.SyncedTs` records the last merge, which the review item shows.
- **The final Merge is a land:** `orchestrate.LandInitiative(ctx, effort)` lands `wave/init-<oid8>` into the
  project's checkout on `LandRun`'s machinery (`land.go:57`):
  - Check and Verify re-run on the merged result (`reverifyHold`);
  - `--no-ff`;
  - the tree and the branch removed once it lands;
  - a hold shown on the review item with its reason.
  It is refused when no run has landed on the branch. A landed result clears the item and sets the initiative
  `done`.
- **Straight to main** needs nothing new: the conductor's runs land as any run does.

## Not taken

- Kael's skill-side `git merge main` (above).
- A choice of landing at creation: only the kickoff shows how big the initiative is (Kael's own reason, kept).

## Fork file to main file

| Fork | Main |
|---|---|
| `effortauto/branch.go` `CreateBranch` | `conductor.OpenBranch` on `orchestrate.CreateRunWorktree`, `InitiativeKey` |
| `effortauto.GateRun` `data.Worktree = a.Worktree` | same, in `createRun`'s conductor branch |
| skill `git merge main` | `orchestrate.SyncInitiative` (merge main into the tree; conflicts through `landresolver.go`), called by `createRun` |
| `landinitiative.go` `LandInitiative` | same name, on `LandRun`'s machinery |
| `wshserver_effortmerge.go` `EffortMergeCommand` | same, called by the review item's Merge |

## Docs and changelog

- `CHANGELOG.md` `Added` (one line): an autonomous initiative can land on its own branch and be merged once at the
  end, with Check and Verify on the merged result.
- The guide section gains the two landings.

## Checks

- Go:
  - `OpenBranch` (made, and refused cleanly when it cannot be);
  - `createRun` from a conductor on the branch landing (worktree set, main merged first, a conflict refused);
  - `LandInitiative` (lands, holds on a failed Verify, refused with no landed run).
- Live: the review item's Merge on a fixture initiative calls the command (stubbed), and a hold shows its reason.
- By hand: a two-chunk initiative on the branch landing, with a commit on main between its chunks, merged at the
  end.
