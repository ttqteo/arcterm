// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// verifyFailedEnv names a fresh, empty file a Verify command that fails may write its failed tests to, one per line,
// and only when they are all of its failure: a Verify that also failed on something it cannot name as a test (a build
// error, a typecheck) leaves it empty. A Verify that ignores it fails as before.
const verifyFailedEnv = "ARC_VERIFY_FAILED"

// verifyOnlyEnv names a file listing tests as verifyFailedEnv's file named them: Verify then runs those alone, in a
// tree of the run's base, so a test that already fails there is not held against the run. Empty on every other Verify.
// The engine sets it only for a command that wrote verifyFailedEnv's file, so one that knows neither never sees it.
const verifyOnlyEnv = "ARC_VERIFY_ONLY"

// maxBaseCompared bounds the failed tests looked up on the base: past it the run broke something wide, and the base
// would be tested nearly whole for an answer nobody waits for.
const maxBaseCompared = 40

// verifyBase is what a failed Verify is compared with: the base commit a run's work sits on, and what a tree of it
// needs. The zero value compares with nothing.
type verifyBase struct {
	runID, project, commit, setup string
}

// verifyBaseOf is the newest base commit in tree's branch for a branch-landed run, so a run that merged its base again
// is compared with what it merged; otherwise, and when git cannot say, the project's HEAD when the run was made.
func verifyBaseOf(ctx context.Context, owner *waveobj.Run, tree, setup string) verifyBase {
	b := verifyBase{runID: owner.ID, project: owner.ProjectPath, commit: owner.BaseCommit, setup: setup}
	if owner.LandPath == "" || owner.BaseBranch == "" {
		return b
	}
	commit, err := git(ctx, tree, "merge-base", "HEAD", owner.BaseBranch)
	if err != nil {
		log.Printf("run %s: reading the base its Verify is compared with: %v", owner.ID, err)
		return b
	}
	b.commit = commit
	return b
}

// baseVerified is a Verify judged against the base: shared names the failed tests that fail on the base too. With a nil
// error and shared tests, those were its only failures.
type baseVerified struct {
	output string
	flaky  []string
	shared []string
}

// verifyOverBase runs Verify in dir and, when it fails on tests it named, runs those tests on the base. A failure the
// base shares whole is no failure of the run; one it shares in part stays a failure whose output opens with the tests
// that are not the run's. Anything that keeps the base from being tested leaves the failure as it was.
func verifyOverBase(ctx context.Context, base verifyBase, dir, command string, env []string, progress planProgress) (baseVerified, error) {
	out, rep, err := runVerifyCommand(ctx, dir, command, env, progress)
	res := baseVerified{output: out, flaky: rep.flaky}
	if err == nil || base.commit == "" || len(rep.failed) == 0 || len(rep.failed) > maxBaseCompared || planCommandUnfinished(err) || exitedUnverified(err) {
		return res, err
	}
	if progress != nil {
		progress(strings.TrimRight(out, "\n") + fmt.Sprintf("\nverify: running the %d failed test(s) on the base, %s", len(rep.failed), shortSha(base.commit)))
	}
	onBase, berr := failedOnBase(ctx, base, command, rep.failed)
	if berr != nil {
		log.Printf("run %s: testing Verify's failures on the base %s: %v", base.runID, shortSha(base.commit), berr)
		return res, err
	}
	res.shared = slices.DeleteFunc(slices.Clone(rep.failed), func(t string) bool { return !slices.Contains(onBase, t) })
	if len(res.shared) == 0 {
		return res, err
	}
	if len(res.shared) < len(rep.failed) {
		res.output = fmt.Sprintf("Already failing on the base %s, so not this run's to fix and no reason the stage fails: %s\n%s", shortSha(base.commit), strings.Join(res.shared, "; "), out)
		return res, err
	}
	res.output = strings.TrimRight(out, "\n") + "\n" + sharedVerifyFailure(base.commit, res.shared)
	return res, nil
}

// failedOnBase runs the named tests on the base, in a detached tree, and returns the ones Verify reports failed there.
func failedOnBase(ctx context.Context, base verifyBase, command string, tests []string) ([]string, error) {
	list, err := os.CreateTemp("", "arc-verify-only-*.txt")
	if err != nil {
		return nil, fmt.Errorf("creating the test list: %w", err)
	}
	defer os.Remove(list.Name())
	_, werr := list.WriteString(strings.Join(tests, "\n") + "\n")
	if err := errors.Join(werr, list.Close()); err != nil {
		return nil, fmt.Errorf("writing the test list: %w", err)
	}
	// Git Bash eats the backslashes of an unquoted Windows path
	env := append(slices.Clone(unscopedEnv), verifyOnlyEnv+"="+filepath.ToSlash(list.Name()))
	from := jobqueue.SourceFrom(ctx)
	ctx = jobqueue.WithSource(ctx, jobqueue.Source{RunId: base.runID, Tasks: from.Tasks, Label: "Verify · base tree", Always: from.Always})
	var failed []string
	err = withDetachedTree(ctx, base.project, base.runID+"-vbase", "base tree", base.commit, base.setup, func(wt string) error {
		_, rep, err := runVerifyCommand(ctx, wt, command, env, nil)
		if err != nil && (planCommandUnfinished(err) || exitedUnverified(err)) {
			return err
		}
		failed = rep.failed
		return nil
	})
	return failed, err
}

// sharedVerifyFailure is the unverified reason of a Verify whose every failed test fails on the base too.
func sharedVerifyFailure(commit string, tests []string) string {
	return fmt.Sprintf("Verify fails only on tests that already fail on the base %s, so they are not held against the run (a failure it added inside one of them would not show): %s", shortSha(commit), strings.Join(tests, "; "))
}
