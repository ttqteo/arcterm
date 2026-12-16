// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// branchExists reports whether dir's repository has the local branch.
func branchExists(dir, branch string) bool {
	return exec.Command("git", "-C", dir, "show-ref", "--verify", "-q", "refs/heads/"+branch).Run() == nil
}

// the hand-off's branch: the project's current branch and head, and a tree on wave/init-<oid8> at that head
func TestOpenInitiativeBranch(t *testing.T) {
	ctx := context.Background()
	const oid = "e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2"
	const branchName = "wave/init-e6cc6bed"
	// project is a repo registered as "proj"; the registry knows no other
	registered := func(t *testing.T, dir string) *waveobj.Effort {
		t.Helper()
		swap(t, &conductorProjectPath, func(project string) string {
			if project == "proj" {
				return dir
			}
			return ""
		})
		return &waveobj.Effort{OID: oid, Title: "Ship the thing", Project: "proj"}
	}

	t.Run("makes the branch and its tree at the project's head", func(t *testing.T) {
		dir, git := newLandingRepo(t)
		e := registered(t, dir)
		head := git("rev-parse", "HEAD")

		branch, tree, baseBranch, baseCommit, err := openInitiativeBranch(ctx, e)
		if err != nil {
			t.Fatalf("openInitiativeBranch: %v", err)
		}
		if branch != branchName || baseBranch != "main" || baseCommit != head {
			t.Fatalf("branch %q, base %q at %q; want %q, main at %q", branch, baseBranch, baseCommit, branchName, head)
		}
		if filepath.Base(tree) != "init-e6cc6bed" {
			t.Errorf("tree = %q, want a directory named for the initiative key", tree)
		}
		if _, err := os.Stat(filepath.Join(tree, "base.txt")); err != nil {
			t.Fatalf("the tree is not a checkout of the project: %v", err)
		}
		if got := gitIn(t, tree, "rev-parse", "--abbrev-ref", "HEAD"); got != branchName {
			t.Errorf("the tree is on %q, want %q", got, branchName)
		}
		if got := gitIn(t, tree, "rev-parse", "HEAD"); got != head {
			t.Errorf("the tree is at %q, want the project's head %q", got, head)
		}
	})

	t.Run("the base is the branch the project is on, not main", func(t *testing.T) {
		dir, git := newLandingRepo(t)
		git("checkout", "-b", "develop")
		_, _, baseBranch, _, err := openInitiativeBranch(ctx, registered(t, dir))
		if err != nil || baseBranch != "develop" {
			t.Fatalf("base = %q, err %v; want develop", baseBranch, err)
		}
	})

	t.Run("a detached head is refused and makes nothing", func(t *testing.T) {
		dir, git := newLandingRepo(t)
		git("checkout", "--detach")
		_, tree, _, _, err := openInitiativeBranch(ctx, registered(t, dir))
		if err == nil {
			t.Fatal("want a refusal")
		}
		for _, w := range []string{"EC-CONDUCTOR-LANDING", "detached HEAD", "choose main"} {
			if !strings.Contains(err.Error(), w) {
				t.Errorf("refusal %q does not name %q", err, w)
			}
		}
		if tree != "" || branchExists(dir, branchName) {
			t.Errorf("a refused open left a tree %q or the branch behind", tree)
		}
	})

	t.Run("a folder that is not a git repository is refused", func(t *testing.T) {
		useTestWorktreeRoot(t)
		_, _, _, _, err := openInitiativeBranch(ctx, registered(t, t.TempDir()))
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), "not a git repository") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-LANDING saying it is not a git repository", err)
		}
	})

	t.Run("a project the registry has no folder for is refused", func(t *testing.T) {
		e := registered(t, t.TempDir())
		e.Project = "unregistered"
		_, _, _, _, err := openInitiativeBranch(ctx, e)
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-PROJECT") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-PROJECT", err)
		}
	})

	// the 5 s RPC deadline killed git mid-checkout: the branch was made and the tree left locked "initializing"
	t.Run("an open cut off mid-checkout takes back its branch and tree", func(t *testing.T) {
		dir, _ := newLandingRepo(t)
		e := registered(t, dir)
		var cut string
		swap(t, &createInitiativeWorktree, func(ctx context.Context, project, key, base string) (string, error) {
			wt, err := orchestrate.CreateRunWorktree(ctx, project, key, base)
			if err != nil {
				t.Fatal(err)
			}
			cut = wt
			gitIn(t, project, "worktree", "lock", "--reason", "initializing", wt)
			return "", errors.New("exit status 1")
		})
		_, tree, _, _, err := openInitiativeBranch(ctx, e)
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), "nothing was left behind") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-LANDING saying nothing was left behind", err)
		}
		if tree != "" || branchExists(dir, branchName) {
			t.Errorf("the failed open left a tree %q or the branch behind", tree)
		}
		if _, err := os.Stat(cut); !os.IsNotExist(err) {
			t.Errorf("the half-made tree %s is still on disk: %v", cut, err)
		}
		swap(t, &createInitiativeWorktree, orchestrate.CreateRunWorktree)
		if _, _, _, _, err := openInitiativeBranch(ctx, e); err != nil {
			t.Fatalf("pressing Hand off again: %v", err)
		}
	})

	t.Run("a branch left from an earlier open is refused and left alone", func(t *testing.T) {
		dir, _ := newLandingRepo(t)
		e := registered(t, dir)
		_, tree, _, _, err := openInitiativeBranch(ctx, e)
		if err != nil {
			t.Fatal(err)
		}
		_, again, _, _, err := openInitiativeBranch(ctx, e)
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), branchName) {
			t.Fatalf("err = %v, want EC-CONDUCTOR-LANDING naming %s", err, branchName)
		}
		if again != "" {
			t.Errorf("a refused open returned the tree %q", again)
		}
		if _, err := os.Stat(tree); err != nil || !branchExists(dir, branchName) {
			t.Errorf("a second open took the first one's tree or branch away: %v", err)
		}
	})
}

// The initiative's tree is read off its record: the project's folder from the registry, the key from the oid, and the
// rest as the hand-off stored it.
func TestInitiativeTree(t *testing.T) {
	old := conductorProjectPath
	t.Cleanup(func() { conductorProjectPath = old })
	conductorProjectPath = func(project string) string {
		if project == "proj" {
			return "/work/proj"
		}
		return ""
	}
	const oid = "e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2"

	t.Run("a handed-off initiative on the branch landing", func(t *testing.T) {
		e := &waveobj.Effort{OID: oid, Title: "Ship the thing", Project: "proj", Conductor: &waveobj.EffortConductor{
			Landing: "branch", Branch: "wave/init-e6cc6bed", Worktree: "/trees/init-e6cc6bed",
			BaseBranch: "develop", BaseCommit: "abc123",
		}}
		want := orchestrate.InitiativeTree{
			Project: "/work/proj", Key: "init-e6cc6bed", Tree: "/trees/init-e6cc6bed",
			BaseBranch: "develop", BaseCommit: "abc123", Title: "Ship the thing",
		}
		if got := initiativeTree(e); got != want {
			t.Fatalf("initiativeTree = %+v, want %+v", got, want)
		}
	})

	t.Run("a project that is not registered has no folder", func(t *testing.T) {
		e := &waveobj.Effort{OID: oid, Title: "t", Project: "gone", Conductor: &waveobj.EffortConductor{Worktree: "/trees/x"}}
		if got := initiativeTree(e); got.Project != "" || got.Tree != "/trees/x" {
			t.Fatalf("initiativeTree = %+v, want an empty Project and the record's tree", got)
		}
	})

	t.Run("an initiative with no conductor has a key and no tree", func(t *testing.T) {
		got := initiativeTree(&waveobj.Effort{OID: oid, Title: "t", Project: "proj"})
		want := orchestrate.InitiativeTree{Project: "/work/proj", Key: "init-e6cc6bed", Title: "t"}
		if got != want {
			t.Fatalf("initiativeTree = %+v, want %+v", got, want)
		}
	})
}
