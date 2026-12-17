// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// namingVerify is a Verify that fails TestX when broken-TestX is in its tree, names what failed, and runs only the
// tests it is asked for. With unnamed.txt in the tree it also fails on something it cannot name.
const namingVerify = `tests="TestA TestB"; [ -n "$ARC_VERIFY_ONLY" ] && tests=$(cat "$ARC_VERIFY_ONLY"); bad=; ` +
	`for t in $tests; do if [ -f broken-$t ]; then echo "--- FAIL: $t"; bad="$bad $t"; fi; done; ` +
	`if [ -f unnamed.txt ]; then echo "error: build"; exit 1; fi; ` +
	`for t in $bad; do echo $t >> "$ARC_VERIFY_FAILED"; done; [ -z "$bad" ]`

func TestVerifyOverBase(t *testing.T) {
	for _, c := range []struct {
		name     string
		onBase   []string // committed before the run
		byRun    []string // committed by the run
		noBase   bool
		wantFail bool
		shared   []string
		output   string
	}{
		{name: "a pass asks the base nothing"},
		{name: "a failure of the run's own", byRun: []string{"broken-TestA"}, wantFail: true},
		{name: "a failure the base has too", onBase: []string{"broken-TestA"}, shared: []string{"TestA"}, output: "already fail on the base"},
		{name: "one of each", onBase: []string{"broken-TestA"}, byRun: []string{"broken-TestB"}, wantFail: true, shared: []string{"TestA"}, output: "not this run's to fix and no reason the stage fails: TestA\n"},
		{name: "a failure it cannot name", onBase: []string{"broken-TestA"}, byRun: []string{"unnamed.txt"}, wantFail: true},
		{name: "no base to compare with", onBase: []string{"broken-TestA"}, noBase: true, wantFail: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := newGitRepo(t)
			commit := func(names []string) {
				for _, n := range names {
					commitProjectFiles(t, dir, map[string]string{n: "x\n"})
				}
			}
			commit(c.onBase)
			base := verifyBase{runID: uuid.NewString(), project: dir, commit: gitCmd(t, dir, "rev-parse", "HEAD")}
			if c.noBase {
				base.commit = ""
			}
			commit(c.byRun)

			res, err := verifyOverBase(context.Background(), base, dir, namingVerify, unscopedEnv, nil)

			if (err != nil) != c.wantFail || !slices.Equal(res.shared, c.shared) || !strings.Contains(res.output, c.output) {
				t.Fatalf("got err %v, shared %q, output %q", err, res.shared, res.output)
			}
			if _, err := os.Stat(worktreeDir(dir, base.runID+"-vbase")); !os.IsNotExist(err) {
				t.Fatalf("the base tree is removed, stat gave %v", err)
			}
		})
	}
}

// the base is what the branch last merged, not where it forked: a test the base broke since is the base's
func TestVerifyBaseIsTheNewestBaseCommitInTheBranch(t *testing.T) {
	dir := newGitRepo(t)
	fork := gitCmd(t, dir, "rev-parse", "HEAD")
	branch := gitCmd(t, dir, "rev-parse", "--abbrev-ref", "HEAD")
	commitProjectFiles(t, dir, map[string]string{"later.txt": "x\n"})
	moved := gitCmd(t, dir, "rev-parse", "HEAD")
	owner := &waveobj.Run{ID: uuid.NewString(), ProjectPath: dir, BaseCommit: fork}
	if got := verifyBaseOf(context.Background(), owner, dir, "").commit; got != fork {
		t.Fatalf("a checkout run's base is where it was made, got %s", got)
	}
	owner.LandPath, owner.BaseBranch = dir, branch
	if got := verifyBaseOf(context.Background(), owner, dir, "").commit; got != moved {
		t.Fatalf("want the newest base commit in the branch %s, got %s", moved, got)
	}
}

// brokenBaseFixture is a finalFixture whose run was made on a base where TestA already fails.
func brokenBaseFixture(t *testing.T, finalCmd string) *mergeFixture {
	t.Helper()
	f := finalFixture(t, namingVerify, "", finalCmd)
	commitProjectFiles(t, f.project, map[string]string{"broken-TestA": "x\n"})
	base := gitCmd(t, f.project, "rev-parse", "HEAD")
	if err := wstore.UpdateRun(f.ctx, f.channel, f.ownerID, func(r *waveobj.Run) error {
		r.BaseCommit = base
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return f
}

func TestFinalVerifyFailingOnlyWhereTheBaseFailsIsUnverified(t *testing.T) {
	f := brokenBaseFixture(t, "echo ran")

	g := runFinal(t, f)

	if g.Final.State == FinalState_Failed || g.Final.Detail != "" {
		t.Fatalf("a failure the base has costs no fix round, got %s %q", g.Final.State, g.Final.Detail)
	}
	if !slices.ContainsFunc(g.Final.Unverified, func(s string) bool {
		return strings.Contains(s, "already fail on the base") && strings.Contains(s, "TestA")
	}) {
		t.Fatalf("the run says what fails on its base, got %q", g.Final.Unverified)
	}
	if got, want := finalStepEvents(t, f), []string{"tree true", "verify false", "final true"}; !slices.Equal(got, want) {
		t.Fatalf("want %v, got %v", want, got)
	}
}

func TestFinalVerifyFailureNamesTheTestsTheBaseFails(t *testing.T) {
	f := brokenBaseFixture(t, "")
	commitProjectFiles(t, f.project, map[string]string{"broken-TestB": "x\n"})

	g := runFinal(t, f)

	if g.Final.State != FinalState_Failed || !strings.HasPrefix(g.Final.Detail, "Verify `") || !strings.Contains(g.Final.Detail, "not this run's to fix and no reason the stage fails: TestA\n") {
		t.Fatalf("the fix plan must not chase the base's failure, got %s %q", g.Final.State, g.Final.Detail)
	}
}

// one fix plan answers both: before, the Final's failures were only found in the round that fixed Verify's
func TestFinalRunsAfterAFailedVerifyAndTheStageNamesBoth(t *testing.T) {
	f := finalFixture(t, "echo '--- FAIL: TestX'; exit 1", "", "echo 'FAIL board-layout'; exit 1")

	g := runFinal(t, f)

	d := g.Final.Detail
	if g.Final.State != FinalState_Failed || !strings.HasPrefix(d, "Verify `") || !strings.Contains(d, "--- FAIL: TestX") ||
		!strings.Contains(d, "\n\nFinal `echo 'FAIL board-layout'; exit 1` failed (exit 1)") {
		t.Fatalf("want both failures in one detail, got %s %q", g.Final.State, d)
	}
	if got, want := finalStepEvents(t, f), []string{"tree true", "verify false", "final false"}; !slices.Equal(got, want) {
		t.Fatalf("want %v, got %v", want, got)
	}
}

// Verify found a defect, so a Final killed after it leaves a fix plan to write, not only a rerun
func TestAFinalKilledAfterAFailedVerifyStillAsksForAFixRound(t *testing.T) {
	f := finalFixture(t, "go test ./...", "", "the final")
	stubPlanCommandOutput(t, func(_ context.Context, _, command string) (string, error) {
		if command == "the final" {
			return "", &planCommandError{exitCode: 0xC000013A, killed: "exit 0xc000013a"}
		}
		return "--- FAIL: TestX", &planCommandError{exitCode: 1, output: "--- FAIL: TestX"}
	})

	g := runFinal(t, f)

	if g.Final.State != FinalState_Failed || g.Final.Killed || !strings.Contains(g.Final.Detail, "TestX") || !strings.Contains(g.Final.Detail, "killed from outside") {
		t.Fatalf("want a failure that is not a kill, naming both, got killed=%v %q", g.Final.Killed, g.Final.Detail)
	}
}

// a base that went red after the run was verified must not hold every land until someone fixes it
func TestLandNotesAVerifyFailureTheBaseHas(t *testing.T) {
	f, _ := landFixture(t)
	commitOnBase(t, f.project, "broken-TestA", "x\n")
	f.setLandCommands(t, "", namingVerify)

	land := f.landRun(t, false)

	if land.State != LandState_Landed || !slices.ContainsFunc(land.Notes, func(n string) bool {
		return strings.Contains(n, "already fail on the base") && strings.Contains(n, "TestA")
	}) {
		t.Fatalf("land = %+v, want landed with a note on the base's failure", land)
	}
}

// a merge is not failed for a test its base fails: every lane's merge would be, one after another
func TestMergeVerifyPassesOverABaseFailure(t *testing.T) {
	dir := newGitRepo(t)
	if err := os.WriteFile(filepath.Join(dir, "broken-TestA"), []byte("x\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitCmd(t, dir, "add", "-A")
	gitCmd(t, dir, "commit", "-q", "-m", "red base")
	base := verifyBase{runID: uuid.NewString(), project: dir, commit: gitCmd(t, dir, "rev-parse", "HEAD")}
	res, err := verifyOverBase(context.Background(), base, dir, namingVerify, unscopedEnv, nil)
	out := judgeBatch(context.Background(), []batchTip{{id: "t-1", commit: base.commit}}, true, res.output, res.flaky, err, batchRunner{})
	if out.failed != "" || !slices.Equal(out.passed, []string{"t-1"}) {
		t.Fatalf("want the tip passed, got %+v", out)
	}
}
