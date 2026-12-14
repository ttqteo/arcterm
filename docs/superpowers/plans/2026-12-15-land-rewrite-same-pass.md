# Land after a rewrite of main and the run's branch in the same pass

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate`

### Task 1: Land a run whose branch was rewritten with main in the same pass, and only then
**Depends on:** none
**Files:** `pkg/orchestrate/landrewrite.go`, `pkg/orchestrate/landrewrite_test.go`, `docs/hand-checks.md`

Before anything else, run `wsh effort show 39803de1-7419-4f4d-8a18-a0c32e3a8199 --kickoff` and weigh every call against it: its done line, its not-doing line and its failure criteria (a change that loses a lane's commits or edits, or lands the wrong commits on main). Then read `wsh runs show a8560b5c`. That run (chunk 43, commit af2e287f9) added `pkg/orchestrate/landrewrite.go`. This task fixes a regression that commit brought in. You decide the design calls left open below yourself and record them in your report.

**The regression, as read in the source at the branch head cd036d849.** `findBaseReplay` (landrewrite.go:73) starts detection only on "main no longer holds `run.BaseCommit`" (:78). `Run.BaseCommit` (start, below) is set once, when the run starts (engine.go:1410, wshserver_runs.go:663), and is never refreshed.

AGENTS.md tells the person to rewrite main's history together with the other branches, "in the same pass (`-- --branches`)", which is `git filter-branch` rewriting every local branch with one old-to-new commit map. After such a rewrite, `wave/<run>` holds main's new hashes and no pre-rewrite commit. Then:

- `head ^tip` (:93) lists only the run's own commits, none of them has a copy on main, and :104 returns `noCopy`. `linkRewrittenBase` holds the land with `rewriteUnprovenHold`. Before af2e287f9, the plain `git merge main` reached back to the shared rewritten history and merged cleanly.
- The hold tells the person to merge main by hand and land again. Doing that holds again the same way, because the branch still holds no copy. Only a forced land would get past it.
- Once the person purges the old objects (deletes `refs/original`, expires the reflog, runs `gc --prune=now`), start no longer exists. `gitAsk`'s `merge-base --is-ancestor` (:78) exits 128, and the land holds on a git error. The `^start` at :85 and the `merge-base` at :109 fail the same way.
- The same reaches the initiative branch's sync (`syncBase`, land.go:646, using the conductor's stored start commit) and the complete gate's `LandConflicts` (land.go:995).

**What to build.** These rules apply only once main no longer holds start, or start no longer exists. Rules 1 and 2 apply to every branch. Rules 3 and 4 apply to a branch that was rewritten too. A branch that still holds start keeps today's path in every other respect.

1. **Check that start exists first**, with `git rev-parse --verify --quiet <start>^{commit}`, before any git call that names it. A purged start never reaches :78, :85 or :109, and never holds the land on a raw git error.
2. **A branch that already holds tip needs no proof.** The person merged main into it by hand, as `rewriteUnprovenHold` asks, so `findBaseReplay` returns nil and the land merges. Today it returns nil only when the branch holds main's copy of its base (:114-119), so a hand merge after a no-copy hold holds again.
3. **The branch was rewritten too** when it no longer holds start, or start is purged. A plain merge with no link is right only when the branch and main share the rewritten history. A same pass is one case. Two separate passes are the other: main's rewrite dropped or reworded something that the branch's own pass kept. That second case also leaves the branch with no commit that has a copy on main. A plain merge there brings back what main's rewrite took out (`secret.txt` in the fixture), which is the effort's wrong-commits failure. So "no commit on the branch has a copy on main" is not enough by itself. The land merges with no link only on this proof, and otherwise holds with `rewriteUnprovenHold`, naming which proof failed:
   - **Start exists:** `merge-base(head, tip)` is not an ancestor of start. In a same pass it is the shared rewritten base, which the old history never held. In separate passes it is the pre-rewrite fork, which lies under start. No merge base at all (unrelated histories) is no proof.
   - **Start is purged:** no git object ties the new history to the old one, so the proof rests on author dates, which a rewrite keeps. Every non-merge commit the merge would bring from the branch (`git log --no-merges head ^tip`) must have an author date at or after the run's `CreatedTs` (milliseconds; git's dates are seconds). Such commits are the run's own. A stale copy of a base commit keeps its pre-run author date, so it fails the proof. A run with no `CreatedTs` has no such proof and holds. The initiative's synthetic run (`InitiativeTree.run`, landinitiative.go:25) is such a run. The hold's why says that the run's base no longer exists in the repository.
4. **Stale copies still hold.** The branch was rewritten in a pass of its own, so some of its commits have copies on main, but it does not hold start. A plain merge or a resolver would put back what main's rewrite took out. Today's `start under base` check (:109) may already hold this case while start exists; replay it on real git before you change anything. With start purged, rule 3's author-date proof fails on the stale copies, so the land holds through it.

Update `findBaseReplay`'s doc comment to state these rules.

**Known degrade, accepted.** With start purged, `branchSubjects` (land.go:1133) and `movedBaseNote` (land.go:1246) only log their git error. The land's title falls back to the default type, and the "not verified" note about main's moved commits is not written. Leave both as they are.

**Test helpers.** Cases 1-3 rewrite both refs in one pass. Write a helper that rewrites main and `wave/<run>` (or the initiative's branch) with one old-to-new commit map, as `filter-branch -- --branches` does, so a commit both refs hold gets a single new hash. The helper then resets the project checkout and the landing tree (`reset --hard`) onto their new heads. Do not build the separate-pass cases from two `rewriteMain`-style passes alone. `rewriteMain` rewrites only `fork..main`, and `commit-tree` takes the committer date from the clock, so two passes within one second give identical hashes: a same-pass rewrite by accident, and the guard proves nothing. A separate-pass case sets a different `GIT_COMMITTER_DATE` (or different scrub text) for its second pass. It also asserts that the branch's copy of the base has a different hash from main's. A purge case deletes every ref and reflog that holds the old commits and runs `git gc --prune=now`. It then asserts that `git cat-file -e <start>` fails, so it cannot silently repeat its unpurged twin.

**Acceptance.** Each new test replays its case on real git, as landrewrite_test.go already does. Say in the report how each one did at cd036d849, before your change. Cases 1, 2, 3 and 6 must fail there. Cases 4 and 5 are guards and may already pass there; say so if they do.

1. Main and `wave/<run>` are rewritten in the same pass with the scrub, and `Run.BaseCommit` is left at the old hash, still in the object store. `LandConflicts` names nothing, and the run lands with no link commit. Main's tree keeps the scrub, and the run's commits are on main.
2. Case 1, then the purge. The run lands as in case 1. Do not assert the land title's type or the moved-base note, per the degrade above.
3. Main and the initiative's branch are rewritten in the same pass. `SyncInitiative` merges cleanly, with no link commit.
4. Separate passes with stale copies. Main's pass applies the scrub. Then `wave/<run>`'s own pass applies the same scrub at another committer date. Start stays in the object store. `LandConflicts` names nothing, the land holds with no resolver, and the landing tree neither moves nor is left mid-merge.
5. Separate passes with no copies. Main's pass rewords and drops `secret.txt`; the branch's own pass applies the scrub and keeps the subjects. Start stays in the object store. The land holds on rule 3's proof, with no resolver, and `secret.txt` is not on main. This is the case that catches a change that merges plainly on "no copy" alone.
6. Case 4, then the purge. The land holds with `rewriteUnprovenHold`, naming the purged base, with no git error and no resolver. Then merge main into `wave/<run>` by hand, as the hold says, and land again: the run lands, and main's tree keeps the scrub.

Every existing test in landrewrite_test.go and land_test.go passes unchanged. That includes both subtests of `TestLandHoldsWhenMainsCopyOfTheBaseIsUnproven`, where the branch still holds its start.

**Docs.** `docs/hand-checks.md`, required:

- The first 2026-12-15 line (:28-32) tells the person to look for main's `Merge main's copy of the run's base into wave/<run> before landing` commit. Say that this holds for a rewrite of main alone. A same-pass rewrite (`-- --branches`) makes no such commit.
- Add an `(arcterm)` `- [ ]` line under the 2026-12-15 heading for the untried same-pass land. Name `findBaseReplay` in `pkg/orchestrate/landrewrite.go`, and say that Go tests rewrite real repos but no live run has landed this way. The next time the person rewrites main with `-- --branches` while a branch-landed run is open, its run-finished wake lists no conflict. Its land lands with no hold and no link commit, both before and after the old objects are purged, and `git grep` of a scrubbed path on main finds nothing.

`docs/guide/orchestrator.md` has no rewrite text and needs no change. Add no CHANGELOG line: this belongs to the same unreleased fix.

**Out of scope.**

- chunk 52: the nil return at land.go:80;
- chunk 53: detection for a rewrite that began after the initiative's hand-off;
- chunk 54: the run-finished wake's checkout precheck;
- an initiative whose start was purged: its synthetic run has no `CreatedTs`, so it holds (rule 3);
- the purged-start degrade of the land's title and moved-base note.

The pre-rewrite base commits that the link merge brings into main's history also stay as they are. That is the person's call at the initiative's Merge.
