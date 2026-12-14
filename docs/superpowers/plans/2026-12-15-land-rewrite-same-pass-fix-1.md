# Land after a rewrite of main and the run's branch in the same pass: final-stage fix, round 1

**Effort:** effort:39803de1-7419-4f4d-8a18-a0c32e3a8199
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate`

The final verifier passed the merged result. The end review failed on one gap: rule 2 of `findBaseReplay` (a branch
that already holds main's tip needs no proof, landrewrite.go:113-117) has no test on the path where it changes behavior
most. That path is a rewrite of main alone, with a branch that still holds its start. The code is right, and this
round adds the missing test only. No change to `landrewrite.go`, no docs, no CHANGELOG line.

### Task 1: A hand merge of main clears the hold after a rewrite of main alone
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/orchestrate/landrewrite_test.go`

**Why the test is needed.** Rule 2 applies to every branch. Today only case 6
(`TestLandHoldsAPurgedRunRewrittenApartUntilTheBranchHoldsMain`) shows it, and only on the purged path. A branch
rewritten apart from main would clear through `sharesRewrittenHistory` anyway, because after a hand merge
`merge-base(head, tip)` is tip. So code that checks tip-in-head only when start is purged, or only for a branch that
no longer holds start, passes every test. A rewrite of main alone would then stay stuck on the hold below until a forced
land.

At cd036d849 that hold could never clear: "it holds no commit with the subject and author date of the run's base". It
is the second subtest of `TestLandHoldsWhenMainsCopyOfTheBaseIsUnproven`, where main's rewrite rewords every commit.
After a hand merge of main, `head ^tip` still lists the run's old base commits. None of them has a subject match on tip,
so landrewrite.go:149-150 holds again.

**What to write.** Add a sibling test after `TestLandHoldsWhenMainsCopyOfTheBaseIsUnproven`. Leave that test and
every other test's assertions unchanged. Use the same fixture as the "no commit has the base's subject" subtest:
`rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), historyRewrite{from: scrub.from, to: scrub.to, reword: true})`.

1. Land once. Assert that it holds with "holds no commit with the subject and author date of the run's base" in its
   reason. Use `f.assertHeld` against main's head, as the subtest does.
2. Merge main into the landing tree by hand, as case 6 does at landrewrite_test.go:681-690. Keep main's version of every
   file the run did not change:
   - assert the merge stops on `docs/notes.md`, which both sides added;
   - write the notes as `notesWith("C:/Users/me/notes", "done: wrote it")`, which keeps the run's notes line;
   - `git rm docs/plan.md`, which main deleted;
   - commit.
3. Land again. Assert:
   - it lands (`LandState_Landed`);
   - main's history has no link commit (no subject containing "copy of the run's base");
   - no resolver started (`captureSpawns`, taken before the first land, records no call);
   - `assertLandedOnScrubbedMain(t, f)` holds, which includes that `git grep alice` on main finds nothing.

**Acceptance.**
- The new test passes on this branch.
- Run the new test once against `landrewrite.go` as it was at cd036d849, with the test file as it is now. Then restore
  the file, and say in the report whether the test failed there and with what message. It is expected to fail at step
  3, on the second hold.
- Every existing test in `landrewrite_test.go` and `land_test.go` passes unchanged.
