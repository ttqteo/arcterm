// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// initiativeFixture is an autonomous initiative's branch over a real repo: the project's checkout on main, and
// wave/init-<oid8> with its tree opened at the checkout's head, as the hand-off opens them. The fixture's dag is the plan
// a run that landed on the branch would carry.
type initiativeFixture struct {
	*mergeFixture
	tree InitiativeTree
}

// newInitiativeFixture commits seed (path to content) on the project before the branch is opened, so the tree starts
// with it.
func newInitiativeFixture(t *testing.T, seed map[string]string) *initiativeFixture {
	t.Helper()
	f := newMergeFixture(t, []waveobj.TaskNode{{ID: "t-0", Label: "first"}})
	// a land of the project's line ends by driving the line, which starts stages
	t.Cleanup(func() { waitStages(t) })
	if len(seed) > 0 {
		commitProjectFiles(t, f.project, seed)
	}
	key := InitiativeKey(uuid.NewString())
	head := gitCmd(t, f.project, "rev-parse", "HEAD")
	tree, err := CreateRunWorktree(f.ctx, f.project, key, head)
	if err != nil {
		t.Fatal(err)
	}
	return &initiativeFixture{mergeFixture: f, tree: InitiativeTree{Project: f.project, Key: key, Tree: tree, BaseBranch: "main", BaseCommit: head, Title: "Kael sync"}}
}

// landedOnBranch stores the fixture's owner run as the newest run that landed on the initiative's branch, with the
// fixture's dag as its plan.
func (f *initiativeFixture) landedOnBranch(t *testing.T) {
	t.Helper()
	if err := wstore.UpdateRun(f.ctx, f.channel, f.ownerID, func(r *waveobj.Run) error {
		r.BaseBranch, r.Status, r.CompletedTs = "wave/"+f.tree.Key, jarvis.RunStatus_Done, time.Now().UnixMilli()
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	f.seedLand(t, f.ownerID, &waveobj.RunLand{State: LandState_Landed})
}

// setPlan gives the plan Setup, Check and Verify.
func (f *initiativeFixture) setPlan(t *testing.T, setup, check, verify string) {
	t.Helper()
	if err := wstore.UpdateDag(f.ctx, f.dagID, func(cur *waveobj.TaskGroup) error {
		cur.Setup, cur.Check, cur.Verify = setup, check, verify
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

// treeHead is the branch's tip, read in its tree.
func (f *initiativeFixture) treeHead(t *testing.T) string {
	t.Helper()
	return gitCmd(t, f.tree.Tree, "rev-parse", "HEAD")
}

// assertTreeClean fails when the tree is left mid-merge or with a change, which a merge that stopped half-way leaves.
func (f *initiativeFixture) assertTreeClean(t *testing.T) {
	t.Helper()
	if mergeInProgress(f.tree.Tree) {
		t.Fatal("the initiative's tree is left mid-merge")
	}
	if out := gitCmd(t, f.tree.Tree, "status", "--porcelain"); out != "" {
		t.Fatalf("the initiative's tree has changes after the sync: %q", out)
	}
}

// assertNotLanded fails when the project's branch moved or the initiative's branch or tree is gone.
func (f *initiativeFixture) assertNotLanded(t *testing.T, mainHead string) {
	t.Helper()
	if got := gitCmd(t, f.project, "rev-parse", "main"); got != mainHead {
		t.Fatalf("main moved from %s to %s", mainHead, got)
	}
	if !branchExists(f.project, "wave/"+f.tree.Key) {
		t.Fatal("the initiative's branch is gone")
	}
	if _, err := os.Stat(f.tree.Tree); err != nil {
		t.Fatalf("the initiative's tree is gone: %v", err)
	}
}

func TestSyncInitiativeMergesTheBaseIn(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBase(t, f.project, "upstream.txt", "base\n")

	conflicts, reason := SyncInitiative(f.ctx, f.tree)
	if len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want the base merged", conflicts, reason)
	}
	if err := exec.Command("git", "-C", f.tree.Tree, "merge-base", "--is-ancestor", "main", "HEAD").Run(); err != nil {
		t.Fatalf("main is not in the initiative's branch: %v", err)
	}
	if _, err := os.Stat(filepath.Join(f.tree.Tree, "upstream.txt")); err != nil {
		t.Fatalf("the base's file is not in the tree: %v", err)
	}
	f.assertTreeClean(t)
	if tryTakeTurn(f.tree.Tree, "someone-else") {
		releaseTurn(f.tree.Tree, "someone-else")
	} else {
		t.Fatal("the sync kept the tree's land turn")
	}

	// the base is in the branch now: nothing to merge again
	head := f.treeHead(t)
	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" || f.treeHead(t) != head {
		t.Fatalf("a second SyncInitiative = %v, %q, head %s -> %s, want nothing merged", conflicts, reason, head, f.treeHead(t))
	}
}

func TestSyncInitiativeReturnsAConflictAndLeavesTheTreeClean(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "feature.txt", "the branch's feature\n")
	commitOnBase(t, f.project, "feature.txt", "the base's own feature\n")
	head := f.treeHead(t)

	conflicts, reason := SyncInitiative(f.ctx, f.tree)
	if !slices.Equal(conflicts, []string{"feature.txt"}) || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want the conflict in feature.txt", conflicts, reason)
	}
	f.assertTreeClean(t)
	if got := f.treeHead(t); got != head {
		t.Fatalf("the branch moved from %s to %s: a conflicted sync must put the tree back", head, got)
	}
}

// the CHANGELOG and the files .arc/union-merge lists resolve as a run's land resolves them
func TestSyncInitiativeResolvesALineAddedOnBothSides(t *testing.T) {
	f := newInitiativeFixture(t, map[string]string{
		".arc/union-merge": "CHANGELOG.md\n",
		"CHANGELOG.md":     "# Changelog\n\n## Unreleased\n\n- first\n",
	})
	commitOnBranch(t, f.tree.Tree, "CHANGELOG.md", "# Changelog\n\n## Unreleased\n\n- first\n- from the branch\n")
	commitOnBase(t, f.project, "CHANGELOG.md", "# Changelog\n\n## Unreleased\n\n- first\n- from the base\n")

	conflicts, reason := SyncInitiative(f.ctx, f.tree)
	if len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want the changelog resolved", conflicts, reason)
	}
	got := readFile(t, filepath.Join(f.tree.Tree, "CHANGELOG.md"))
	if !strings.Contains(got, "- from the branch") || !strings.Contains(got, "- from the base") || strings.Contains(got, "<<<<<<<") {
		t.Fatalf("CHANGELOG.md = %q, want both sides' lines and no markers", got)
	}
	f.assertTreeClean(t)
}

func TestSyncInitiativeRefusesWhileTheTreeIsLanding(t *testing.T) {
	busy := func(f *initiativeFixture) string {
		return "a run is landing in the initiative's tree " + f.tree.Tree + "; start this run again once it has"
	}
	for name, hold := range map[string]func(t *testing.T, f *initiativeFixture){
		"a run holds the tree's land turn": func(t *testing.T, f *initiativeFixture) {
			if !tryTakeTurn(f.tree.Tree, "a-run") {
				t.Fatal("the tree's turn is not free")
			}
			t.Cleanup(func() { releaseTurn(f.tree.Tree, "a-run") })
		},
		"a task's merge claims the tree": func(t *testing.T, f *initiativeFixture) {
			claim, err := claimProject(f.tree.Tree, "a-dag", "t-1")
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { releaseProject(f.tree.Tree, claim) })
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newInitiativeFixture(t, nil)
			commitOnBase(t, f.project, "upstream.txt", "base\n")
			head := f.treeHead(t)
			hold(t, f)

			conflicts, reason := SyncInitiative(f.ctx, f.tree)
			if len(conflicts) != 0 || reason != busy(f) {
				t.Fatalf("SyncInitiative = %v, %q, want the reason %q", conflicts, reason, busy(f))
			}
			if got := f.treeHead(t); got != head {
				t.Fatalf("the branch moved from %s to %s under a busy tree", head, got)
			}
			if _, err := os.Stat(filepath.Join(f.tree.Tree, "upstream.txt")); err == nil {
				t.Fatal("the base was merged into a tree that was landing")
			}
		})
	}
}

// a chunk's run of a project in a repo subfolder lands under the subfolder of the tree (createRun: ProjectInCheckout),
// so that is the land turn the sync must wait for
func TestSyncInitiativeKeysTheTurnOnTheChunksProjectPath(t *testing.T) {
	f := newInitiativeFixture(t, map[string]string{"svc/main.txt": "service\n"})
	f.tree.Project = filepath.Join(f.project, "svc")
	commitOnBase(t, f.project, "upstream.txt", "base\n")
	head := f.treeHead(t)
	landsAt := filepath.Join(f.tree.Tree, "svc")
	if !tryTakeTurn(landsAt, "a-run") {
		t.Fatal("the chunk's land path is not free")
	}

	conflicts, reason := SyncInitiative(f.ctx, f.tree)
	if want := "a run is landing in the initiative's tree " + f.tree.Tree + "; start this run again once it has"; len(conflicts) != 0 || reason != want {
		releaseTurn(landsAt, "a-run")
		t.Fatalf("SyncInitiative = %v, %q, want the reason %q", conflicts, reason, want)
	}
	if got := f.treeHead(t); got != head {
		releaseTurn(landsAt, "a-run")
		t.Fatalf("the branch moved from %s to %s under a busy tree", head, got)
	}

	releaseTurn(landsAt, "a-run")
	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q once the turn was free, want the base merged", conflicts, reason)
	}
	if _, err := os.Stat(filepath.Join(f.tree.Tree, "upstream.txt")); err != nil {
		t.Fatalf("the base's file is not in the tree: %v", err)
	}
	if tryTakeTurn(landsAt, "someone-else") {
		releaseTurn(landsAt, "someone-else")
	} else {
		t.Fatal("the sync kept the turn it took")
	}
}

// an initiative with no project or no tree has nothing to merge in, and git run in an empty dir would act on the
// server's own checkout
func TestInitiativeWithoutAProjectOrATreeIsRefused(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	f.landedOnBranch(t)
	for name, tree := range map[string]InitiativeTree{
		"no project": {Key: f.tree.Key, Tree: f.tree.Tree, BaseBranch: "main", Title: "Kael sync"},
		"no tree":    {Project: f.project, Key: f.tree.Key, BaseBranch: "main", Title: "Kael sync"},
		"no base":    {Project: f.project, Key: f.tree.Key, Tree: f.tree.Tree, Title: "Kael sync"},
	} {
		t.Run(name, func(t *testing.T) {
			if conflicts, reason := SyncInitiative(f.ctx, tree); len(conflicts) != 0 || reason == "" || reason == "not implemented" {
				t.Fatalf("SyncInitiative = %v, %q, want a reason", conflicts, reason)
			}
			if land := LandInitiative(f.ctx, tree); land.State != LandState_Held || land.Reason == "" || land.Reason == "not implemented" {
				t.Fatalf("LandInitiative = %+v, want held with a reason", land)
			}
		})
	}
}

func TestLandInitiativeIsRefusedWhenNothingHasLanded(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := LandInitiative(f.ctx, f.tree)
	if land.State != LandState_Held || !strings.Contains(land.Reason, "nothing has landed on wave/"+f.tree.Key+" yet") {
		t.Fatalf("land = %+v, want held: nothing has landed on the branch", land)
	}
	f.assertNotLanded(t, head)
}

func TestLandInitiativeLandsTheBranchWithItsPlan(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
	f.landedOnBranch(t)
	out := filepath.ToSlash(t.TempDir())
	f.setPlan(t, "echo setup > "+out+"/setup", "test -f chunk1.txt && echo check > "+out+"/check", "test -f chunk1.txt && echo verify > "+out+"/verify")
	// the Merge runs to its end under its own timeout: a caller that gives up halfway must not cut it
	ctx, cancel := context.WithCancel(f.ctx)
	cancel()

	land := LandInitiative(ctx, f.tree)
	if land.State != LandState_Landed || land.Reason != "" {
		t.Fatalf("land = %+v, want landed", land)
	}
	head := gitCmd(t, f.project, "rev-parse", "HEAD")
	if land.Commit != head {
		t.Fatalf("land commit %s, want the checkout's new head %s", land.Commit, head)
	}
	if parents := strings.Fields(gitCmd(t, f.project, "log", "-1", "--format=%P")); len(parents) != 2 {
		t.Fatalf("head has parents %v, want a --no-ff merge", parents)
	}
	msg := gitCmd(t, f.project, "log", "-1", "--format=%B")
	if !strings.Contains(strings.SplitN(msg, "\n", 2)[0], "Kael sync") || !strings.Contains(msg, "Arc-Run: "+f.tree.Key) {
		t.Fatalf("merge message %q, want the initiative's title and the Arc-Run line", msg)
	}
	if got := strings.ReplaceAll(readFile(t, filepath.Join(f.project, "chunk1.txt")), "\r\n", "\n"); got != "chunk one\n" {
		t.Fatalf("chunk1.txt = %q after the land", got)
	}
	if _, err := os.Stat(f.tree.Tree); !os.IsNotExist(err) {
		t.Fatalf("the initiative's tree is still there: %v", err)
	}
	if branchExists(f.project, "wave/"+f.tree.Key) {
		t.Fatal("the initiative's branch was not deleted")
	}
	for _, name := range []string{"setup", "check", "verify"} {
		if _, err := os.Stat(filepath.Join(out, name)); err != nil {
			t.Fatalf("the plan's %s did not run in the initiative's tree: %v", name, err)
		}
	}
}

func TestLandInitiativeHoldsWhenVerifyFails(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
	f.landedOnBranch(t)
	f.setPlan(t, "", "", "false")
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := LandInitiative(f.ctx, f.tree)
	if land.State != LandState_Held || !strings.Contains(land.Reason, "Verify `false` failed") {
		t.Fatalf("land = %+v, want held on the failed Verify", land)
	}
	f.assertNotLanded(t, head)
	f.assertTreeClean(t)
}

func TestLandInitiativeHoldsWhenSetupFails(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
	f.landedOnBranch(t)
	f.setPlan(t, "echo no-such-dependency >&2; false", "", "")
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := LandInitiative(f.ctx, f.tree)
	if land.State != LandState_Held || !strings.Contains(land.Reason, "Setup") || !strings.Contains(land.Reason, "no-such-dependency") {
		t.Fatalf("land = %+v, want held on the Setup, with its output", land)
	}
	f.assertNotLanded(t, head)
}

func TestLandInitiativeHoldsAConflictNamingTheFiles(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	calls := captureSpawns(t)
	commitOnBranch(t, f.tree.Tree, "feature.txt", "the branch's feature\n")
	commitOnBase(t, f.project, "feature.txt", "the base's own feature\n")
	f.landedOnBranch(t)
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := LandInitiative(f.ctx, f.tree)
	if land.State != LandState_Held || !strings.Contains(land.Reason, "feature.txt") || !slices.Equal(land.Conflicts, []string{"feature.txt"}) {
		t.Fatalf("land = %+v, want held on feature.txt", land)
	}
	if len(*calls) != 0 {
		t.Fatalf("%d sessions spawned, want none: an initiative has no stage to start a resolver in", len(*calls))
	}
	f.assertNotLanded(t, head)
	f.assertTreeClean(t)
}

// the initiative has no queue: a land of the project in its turn, or a task's merge in its checkout, is a hold to try again
func TestLandInitiativeHoldsInsteadOfQueueingWhenTheProjectIsBusy(t *testing.T) {
	busy := func(f *initiativeFixture) string {
		return "a run is landing in " + f.project + "; Merge again once it has"
	}
	setup := func(t *testing.T) (*initiativeFixture, string) {
		t.Helper()
		f := newInitiativeFixture(t, nil)
		commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
		f.landedOnBranch(t)
		return f, gitCmd(t, f.project, "rev-parse", "main")
	}
	check := func(t *testing.T, f *initiativeFixture, land *waveobj.RunLand, head string) {
		t.Helper()
		if land.State != LandState_Held || land.Reason != busy(f) {
			t.Fatalf("land = %+v, want held with %q: the initiative has no queue", land, busy(f))
		}
		f.assertNotLanded(t, head)
	}
	t.Run("a land holds the project's turn", func(t *testing.T) {
		f, head := setup(t)
		out := filepath.ToSlash(t.TempDir())
		f.setPlan(t, "", "", "echo verify > "+out+"/verify")
		if !tryTakeTurn(f.project, "a-run") {
			t.Fatal("the project's turn is not free")
		}
		land := LandInitiative(f.ctx, f.tree)
		releaseTurn(f.project, "a-run")
		check(t, f, land, head)
		if _, err := os.Stat(filepath.Join(out, "verify")); err == nil {
			t.Fatal("Verify ran for a land that was not in its turn")
		}
	})
	t.Run("a task's merge claims the checkout", func(t *testing.T) {
		f, head := setup(t)
		claim, err := claimProject(f.project, "a-dag", "t-1")
		if err != nil {
			t.Fatal(err)
		}
		land := LandInitiative(f.ctx, f.tree)
		releaseProject(f.project, claim)
		check(t, f, land, head)
		if !tryTakeTurn(f.project, "someone-else") {
			t.Fatal("the held Merge kept the project's turn")
		}
		releaseTurn(f.project, "someone-else")
	})
	t.Run("a task's merge takes the checkout during the Verify", func(t *testing.T) {
		f, head := setup(t)
		f.setPlan(t, "", "", "claim-the-checkout")
		var claim *landing
		orig := runPlanCommand
		runPlanCommand = func(ctx context.Context, dir, command string, env []string, timeout time.Duration, progress planProgress) (string, error) {
			if command != "claim-the-checkout" {
				return orig(ctx, dir, command, env, timeout, progress)
			}
			var err error
			claim, err = claimProject(f.project, "a-dag", "t-1")
			return "", err
		}
		restoreAfterStages(t, func() { runPlanCommand = orig })
		land := LandInitiative(f.ctx, f.tree)
		if claim == nil {
			t.Fatal("Verify did not run")
		}
		releaseProject(f.project, claim)
		check(t, f, land, head)
	})
}

// the spec's check: a commit on the branch (chunk 1), a commit on the base, the sync, a second commit on the branch
// (chunk 2), and the Merge lands both chunks and the base's commit
func TestLandInitiativeLandsBothChunksAndTheBasesCommit(t *testing.T) {
	f := newInitiativeFixture(t, nil)
	commitOnBranch(t, f.tree.Tree, "chunk1.txt", "chunk one\n")
	f.landedOnBranch(t)
	commitOnBase(t, f.project, "upstream.txt", "from the base\n")
	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want the base merged before chunk 2", conflicts, reason)
	}
	commitOnBranch(t, f.tree.Tree, "chunk2.txt", "chunk two\n")
	f.setPlan(t, "", "", "test -f chunk1.txt && test -f chunk2.txt && test -f upstream.txt")

	land := LandInitiative(f.ctx, f.tree)
	if land.State != LandState_Landed || len(land.Notes) != 0 {
		t.Fatalf("land = %+v, want landed with no note: the base was merged in before the Verify", land)
	}
	for _, name := range []string{"chunk1.txt", "chunk2.txt", "upstream.txt"} {
		if _, err := os.Stat(filepath.Join(f.project, name)); err != nil {
			t.Fatalf("the project's checkout lacks %s after the Merge: %v", name, err)
		}
	}
	if _, err := os.Stat(f.tree.Tree); !os.IsNotExist(err) || branchExists(f.project, "wave/"+f.tree.Key) {
		t.Fatalf("the initiative's tree or branch is still there (tree: %v)", err)
	}
}
