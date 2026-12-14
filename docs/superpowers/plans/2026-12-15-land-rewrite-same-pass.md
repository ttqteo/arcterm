# Land after a rewrite of main and the run's branch in the same pass

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate`

### Task 1: Detect a rewrite only when the run's branch still holds its start commit
**Depends on:** none
**Files:** `pkg/orchestrate/landrewrite.go`, `pkg/orchestrate/landrewrite_test.go`

Before anything else, run `wsh effort show 39803de1-7419-4f4d-8a18-a0c32e3a8199 --kickoff` and weigh every call against it: its done line, its not-doing line and its failure criteria (a change that loses a lane's commits or edits, or lands the wrong commits on main). Then read `wsh runs show a8560b5c`. That run (chunk 43, commit af2e287f9) added `pkg/orchestrate/landrewrite.go`. This task fixes a regression that commit brought in. You decide the design calls yourself and record them in your report.

**The regression, as read in the source at the branch head cd036d849.** `findBaseReplay` (landrewrite.go:73) starts detection only on "main no longer holds `run.BaseCommit`" (:78). `Run.BaseCommit` is set once, when the run starts (engine.go:1410, wshserver_runs.go:663), and is never refreshed.

AGENTS.md tells the person to rewrite main's history together with the other branches, "in the same pass (`-- --branches`)". After such a rewrite, `wave/<run>` holds main's new hashes and no pre-rewrite commit. Then:

- `head ^tip` (:93) lists only the run's own commits, none of them has a copy on main, and :104 returns `noCopy`. `linkRewrittenBase` holds the land with `rewriteUnprovenHold`. Before af2e287f9, the plain `git merge main` reached back to the shared rewritten history and merged cleanly.
- The hold tells the person to merge main by hand and land again. Doing that holds again the same way, because the branch still holds no copy. Only a forced land would get past it.
- Once the person purges the old objects (deletes `refs/original`, expires the reflog, runs `gc --prune=now`), `run.BaseCommit` no longer exists. `gitAsk`'s `merge-base --is-ancestor` (:78) exits 128, and the land holds on a git error.
- The same reaches the initiative branch's sync (`syncBase`, land.go:646, using the conductor's stored start commit) and the complete gate's `LandConflicts` (land.go:995).

**What to build.** A start commit that the run's branch no longer holds, or that no longer exists in the repository, means the branch was rewritten too. If, in that case, no commit on the branch has a copy on main, the land does what it did before af2e287f9: no link, and today's merge.

When the branch does not hold its start but does hold stale copies of main's commits (main and the branch were rewritten in separate passes), the land must still hold. A plain merge or a resolver there would put back what main's rewrite took out. Check this before you change anything: it may already hold on today's code through the `start under base` check (:109).

**Acceptance.** Each new test replays its case on real git, as landrewrite_test.go already does, and fails at cd036d849 before your change. Say in the report how each one failed there.

1. Main and `wave/<run>` are rewritten in the same pass. Use a scrub filter over both refs, with `Run.BaseCommit` left at the old hash. `LandConflicts` names nothing, and the run lands with no link commit. Main's tree keeps the scrub, and the run's commits are on main.
2. The same rewrite, then the old objects are purged, so `Run.BaseCommit` no longer exists. The run lands as in case 1.
3. Main and the initiative branch are rewritten together. `SyncInitiative` merges cleanly.
4. A guard: main and the run's branch are rewritten in separate passes, so the branch keeps stale copies but not its start. The land holds and starts no resolver. If this case already holds at cd036d849, keep it as a guard test, and say so.

Every existing test in landrewrite_test.go and land_test.go passes unchanged. That includes both subtests of `TestLandHoldsWhenMainsCopyOfTheBaseIsUnproven`, where the branch still holds its start.

**Docs.** If `docs/guide/orchestrator.md` or the 2026-12-15 line in `docs/hand-checks.md` describes the rewrite case in a way this change makes wrong, fix it. Add no new CHANGELOG line: this belongs to the same unreleased fix.

**Out of scope.** Chunks 52, 53 and 54 stay out:

- chunk 52: the nil return at land.go:80;
- chunk 53: detection for a rewrite that began after the initiative's hand-off;
- chunk 54: the run-finished wake's checkout precheck.

The pre-rewrite base commits that the link merge brings into main's history also stay as they are. That is the person's call at the initiative's Merge.
