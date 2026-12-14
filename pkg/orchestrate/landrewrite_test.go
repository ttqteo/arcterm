// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// gitWith runs git in dir with extra environment and stdin, as gitCmd does.
func gitWith(t *testing.T, dir string, env []string, stdin string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdin = strings.NewReader(stdin)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// historyRewrite is what rewriteMain does to every commit since the fork, as `git filter-repo --replace-text` would.
type historyRewrite struct {
	from, to string   // text replaced in every file
	drop     []string // paths removed from every commit
	reword   bool     // every subject changed too
}

// rewriteMain rewrites the checkout's main from fork on: each commit is made again with rw applied to its tree, the
// same author and author date, and its message, so every commit since fork gets a new hash. The checkout is reset to
// the new head.
func rewriteMain(t *testing.T, dir, fork string, rw historyRewrite) {
	t.Helper()
	index := []string{"GIT_INDEX_FILE=" + filepath.Join(t.TempDir(), "index")}
	parent := fork
	for _, c := range strings.Fields(gitCmd(t, dir, "rev-list", "--reverse", "--topo-order", fork+"..main")) {
		gitWith(t, dir, index, "", "read-tree", c)
		for _, p := range strings.Split(gitCmd(t, dir, "ls-tree", "-r", "--name-only", c), "\n") {
			if slices.Contains(rw.drop, p) {
				gitWith(t, dir, index, "", "update-index", "--force-remove", "--", p)
				continue
			}
			if content := gitCmd(t, dir, "show", c+":"+p); strings.Contains(content, rw.from) {
				blob := gitWith(t, dir, nil, strings.ReplaceAll(content, rw.from, rw.to)+"\n", "hash-object", "-w", "--stdin")
				gitWith(t, dir, index, "", "update-index", "--cacheinfo", "100644,"+blob+","+p)
			}
		}
		tree := gitWith(t, dir, index, "", "write-tree")
		msg := gitCmd(t, dir, "log", "-1", "--format=%B", c)
		if rw.reword {
			msg = "reworded: " + msg
		}
		author := []string{
			"GIT_AUTHOR_NAME=" + gitCmd(t, dir, "log", "-1", "--format=%an", c),
			"GIT_AUTHOR_EMAIL=" + gitCmd(t, dir, "log", "-1", "--format=%ae", c),
			"GIT_AUTHOR_DATE=" + gitCmd(t, dir, "log", "-1", "--date=raw", "--format=%ad", c),
		}
		parent = gitWith(t, dir, author, "", "commit-tree", tree, "-p", parent, "-m", msg)
	}
	gitCmd(t, dir, "reset", "-q", "--hard", parent)
}

// notesWith is docs/notes.md: a local path on its first line, the line the rewrite scrubs, and last a line the run
// may change, far enough from it for the two changes to merge.
func notesWith(path, last string) string {
	return "path: " + path + "\nkeep\nkeep\nkeep\n" + last + "\n"
}

// rewriteFixture is runs fb1b4a93's and de501e59's land: a done run branched from main's base commits (a plan and a
// notes file holding a local path, then a model), and main rewritten under it to scrub that path, so main holds the
// run's base only under new hashes. Then main moved on: it deleted the shipped plan and added upstream.txt. The run's
// branch added feature.txt and changed the notes file's last line (runNotes). It returns the run's own head.
func rewriteFixture(t *testing.T, runNotes string, rw historyRewrite) (f *mergeFixture, tree, head string) {
	t.Helper()
	f = newMergeFixture(t, []waveobj.TaskNode{{ID: "t-0", Label: "first"}})
	fork := gitCmd(t, f.project, "rev-parse", "HEAD")
	commitProjectFiles(t, f.project, map[string]string{
		"docs/plan.md":  "# Plan\n\nPrototype: C:/Users/alice/proto\n",
		"docs/notes.md": notesWith("C:/Users/alice/notes", "todo: write it"),
		"secret.txt":    "a token\n",
	})
	writeFile(t, filepath.Join(f.project, "model.txt"), "model\n")
	gitCmd(t, f.project, "add", "--", "model.txt")
	gitCmd(t, f.project, "commit", "-q", "-m", "feat(model): add the model")
	base := gitCmd(t, f.project, "rev-parse", "HEAD")
	tree = f.land(t)
	commitOnBranch(t, tree, "feature.txt", "feature\n")
	commitOnBranch(t, tree, "docs/notes.md", runNotes)
	head = gitCmd(t, tree, "rev-parse", "HEAD")
	f.markLandable(t, base, head)

	rewriteMain(t, f.project, fork, rw)
	gitCmd(t, f.project, "rm", "-q", "docs/plan.md")
	gitCmd(t, f.project, "commit", "-q", "-m", "docs: drop the shipped plan")
	commitOnBase(t, f.project, "upstream.txt", "upstream\n")
	return f, tree, head
}

var scrub = historyRewrite{from: "C:/Users/alice", to: "C:/Users/me"}

// linkSubject is the subject of the commit that carries the run onto main's copy of its base.
func linkSubject(f *mergeFixture) string {
	return "Merge main's copy of the run's base into wave/" + f.ownerID + " before landing"
}

// Runs de501e59 and fb1b4a93: main was rewritten under the run, and the land's merge of main met every base commit
// as an add/add conflict (13 files in fb1b4a93), until the lead carried the run onto main's copy of its base by hand.
// The land does it itself now: main's copy of the run's base is found by subject and author date and has the same
// files, the run's own changes are carried onto it from the run's base, and main's later commits merge as usual.
func TestLandCarriesTheRunOntoMainsCopyOfItsBaseAfterARewrite(t *testing.T) {
	f, tree, head := rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), scrub)
	f.markResolverTried(t)
	copyOfBase := gitCmd(t, f.project, "rev-parse", "main~2")

	if got, err := LandConflicts(f.ctx, f.owner(t)); err != nil || got != nil {
		t.Fatalf("LandConflicts = %v, %v, want none: the run carries onto main's copy of its base", got, err)
	}
	land := f.landRun(t, false)
	if land.State != LandState_Landed {
		t.Fatalf("land = %+v, want landed", land)
	}
	files := map[string]string{
		"feature.txt":   "feature\n",
		"docs/notes.md": notesWith("C:/Users/me/notes", "done: wrote it"),
		"model.txt":     "model\n",
		"upstream.txt":  "upstream\n",
		"secret.txt":    "a token\n",
	}
	for p, want := range files {
		if got := gitCmd(t, f.project, "show", "main:"+p) + "\n"; got != want {
			t.Fatalf("main's %s = %q, want %q", p, got, want)
		}
	}
	if got := gitCmd(t, f.project, "ls-tree", "-r", "--name-only", "main"); got != "base.txt\ndocs/notes.md\nfeature.txt\nmodel.txt\nsecret.txt\nupstream.txt" {
		t.Fatalf("main's files:\n%s\nwant the shipped plan to stay deleted", got)
	}
	// the rewrite's scrub holds in every file, the one the run changed included
	if out, err := exec.Command("git", "-C", f.project, "grep", "-n", "alice", "main").CombinedOutput(); err == nil {
		t.Fatalf("main's tree holds what the rewrite scrubbed:\n%s", out)
	}
	if err := exec.Command("git", "-C", f.project, "merge-base", "--is-ancestor", head, "main").Run(); err != nil {
		t.Fatalf("the run's own commits are not in main's history: %v", err)
	}
	link := gitCmd(t, f.project, "log", "-1", "--format=%H %P", "--grep", "copy of the run's base", "main")
	if parts := strings.Fields(link); len(parts) != 3 || parts[1] != head || parts[2] != copyOfBase {
		t.Fatalf("link commit and parents = %q, want parents %s (the run's head) and %s (main's copy of its base)", link, head, copyOfBase)
	}
	if subjects := gitCmd(t, f.project, "log", "--format=%s", "main"); !strings.Contains(subjects, linkSubject(f)) || !strings.Contains(subjects, "Merge main into wave/"+f.ownerID+" before landing") {
		t.Fatalf("main's history lacks the link or the merge of main:\n%s", subjects)
	}
	if !slices.ContainsFunc(land.Notes, func(n string) bool { return strings.Contains(n, "main was rewritten under the run") }) ||
		!slices.Contains(land.Notes, "merged onto 2 commits that landed on main during the run; the combination was not verified") {
		t.Fatalf("notes = %q, want the rewrite named and only main's 2 later commits counted", land.Notes)
	}
	// typed from the run's own subjects (none conventional), not the base's pre-rewrite feat(model)
	if got := gitCmd(t, f.project, "log", "-1", "--format=%s", "main"); got != "chore: Coupon codes" {
		t.Fatalf("land subject = %q, want %q", got, "chore: Coupon codes")
	}
	if mergeInProgress(tree) || mergeInProgress(f.project) {
		t.Fatal("a merge was left open")
	}
}

// A land held after the link (here by Verify) finds the copy in the branch the next time: it merges main as usual and
// makes no second link.
func TestLandLinksARewrittenBaseOnce(t *testing.T) {
	f, _, _ := rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), scrub)
	f.setLandCommands(t, "", "false")
	head := gitCmd(t, f.project, "rev-parse", "main")
	f.assertHeld(t, f.landRun(t, false), head, "Verify `false` failed")

	f.setLandCommands(t, "", "true")
	if land := f.landRun(t, false); land.State != LandState_Landed {
		t.Fatalf("land = %+v, want landed", land)
	}
	if n := strings.Count(gitCmd(t, f.project, "log", "--format=%s", "main"), linkSubject(f)); n != 1 {
		t.Fatalf("%d link commits in main's history, want 1", n)
	}
}

// When the engine cannot prove which of main's commits is the run's base, the land holds and says why, with no
// resolver: a plain merge would bring back what the rewrite took out (here, secret.txt comes back cleanly).
func TestLandHoldsWhenMainsCopyOfTheBaseIsUnproven(t *testing.T) {
	for _, c := range []struct {
		name, want string
		rw         historyRewrite
	}{
		{"the copy deletes a file the base holds", "adds or deletes files: D secret.txt", historyRewrite{from: scrub.from, to: scrub.to, drop: []string{"secret.txt"}}},
		{"no commit has the base's subject", "holds no commit with the subject and author date of the run's base", historyRewrite{from: scrub.from, to: scrub.to, reword: true}},
	} {
		t.Run(c.name, func(t *testing.T) {
			f, tree, head := rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), c.rw)
			calls := captureSpawns(t)
			main := gitCmd(t, f.project, "rev-parse", "main")

			run := f.owner(t)
			if got, err := LandConflicts(f.ctx, run); err != nil || got != nil {
				t.Fatalf("LandConflicts = %v, %v, want none: the land holds for the human, not for the lead", got, err)
			}
			if lines := landBlockerLines(f.ctx, run); !strings.Contains(lines, "main was rewritten under the run") || !strings.Contains(lines, c.want) {
				t.Fatalf("run-finished lines = %q, want the hold and why", lines)
			}
			land := f.landRun(t, false)
			f.assertHeld(t, land, main, "main was rewritten under the run")
			if !strings.Contains(land.Reason, c.want) {
				t.Fatalf("reason = %q, want %q", land.Reason, c.want)
			}
			if len(*calls) != 0 {
				t.Fatalf("a resolver started: %+v", *calls)
			}
			if gitCmd(t, tree, "rev-parse", "HEAD") != head || mergeInProgress(tree) {
				t.Fatal("the landing tree moved or was left mid-merge")
			}
		})
	}
}

// The run changed the line the rewrite scrubbed: carrying its changes onto main's copy conflicts there, and the land
// holds with that file named, for the human: a resolver's or the lead's `git merge main` would meet every base commit
// as an add/add conflict, so no resolver starts and the lead is told, not asked to merge.
func TestLandHoldsWhenTheRunsChangeConflictsWithTheRewrite(t *testing.T) {
	f, tree, head := rewriteFixture(t, notesWith("D:/work/notes", "todo: write it"), scrub)
	calls := captureSpawns(t)
	main := gitCmd(t, f.project, "rev-parse", "main")

	run := f.owner(t)
	if got, err := LandConflicts(f.ctx, run); err != nil || got != nil {
		t.Fatalf("LandConflicts = %v, %v, want none: the land holds for the human, not for the lead", got, err)
	}
	if lines := landBlockerLines(f.ctx, run); !strings.Contains(lines, "The land will hold: main was rewritten under the run") || !strings.Contains(lines, "docs/notes.md") {
		t.Fatalf("run-finished lines = %q, want the hold naming docs/notes.md", lines)
	}
	land := f.landRun(t, false)
	f.assertHeld(t, land, main, "carrying the run's own changes onto it conflicts in docs/notes.md")
	if !slices.Equal(land.Conflicts, []string{"docs/notes.md"}) {
		t.Fatalf("conflicts = %v, want docs/notes.md", land.Conflicts)
	}
	if len(*calls) != 0 {
		t.Fatalf("a resolver started: %+v", *calls)
	}
	if gitCmd(t, tree, "rev-parse", "HEAD") != head || mergeInProgress(tree) {
		t.Fatal("the landing tree moved or was left mid-merge")
	}
}

// A commit main also holds under another hash is no rewrite while main still holds the run's base: a lane that
// cherry-picked main's fix lands by the plain merge, with no link.
func TestLandMergesACherryPickWithoutALink(t *testing.T) {
	f, tree := landFixture(t)
	commitOnBase(t, f.project, "fix.txt", "fix\n")
	gitCmd(t, tree, "cherry-pick", "main")
	commitOnBase(t, f.project, "upstream.txt", "upstream\n")
	f.markLandable(t, f.owner(t).BaseCommit, gitCmd(t, tree, "rev-parse", "HEAD"))

	if land := f.landRun(t, false); land.State != LandState_Landed {
		t.Fatalf("land = %+v, want landed", land)
	}
	if subjects := gitCmd(t, f.project, "log", "--format=%s", "main"); strings.Contains(subjects, "copy of the run's base") {
		t.Fatalf("a cherry-pick was read as a rewrite:\n%s", subjects)
	}
}

// An initiative's branch synced with main, then main rewritten under it: the next sync carries the branch onto main's
// copy of the newest base commit it holds (the synced one, past the branch's own start) and merges main's later commits.
func TestSyncInitiativeCarriesTheBranchOntoMainsCopyAfterARewrite(t *testing.T) {
	fork := gitCmd(t, gitRepoTemplate(t), "rev-parse", "HEAD")
	f := newInitiativeFixture(t, map[string]string{"docs/notes.md": notesWith("C:/Users/alice/notes", "todo: write it")})
	commitOnBranch(t, f.tree.Tree, "docs/notes.md", notesWith("C:/Users/alice/notes", "done: wrote it"))
	commitOnBase(t, f.project, "upstream.txt", "C:/Users/alice/upstream\n")
	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" {
		t.Fatalf("first sync = %v, %q, want main merged", conflicts, reason)
	}
	rewriteMain(t, f.project, fork, scrub)
	commitOnBase(t, f.project, "later.txt", "later\n")

	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want the branch carried onto main's copy and main merged", conflicts, reason)
	}
	for p, want := range map[string]string{
		"docs/notes.md": notesWith("C:/Users/me/notes", "done: wrote it"),
		"upstream.txt":  "C:/Users/me/upstream\n",
		"later.txt":     "later\n",
	} {
		if got := gitCmd(t, f.tree.Tree, "show", "HEAD:"+p) + "\n"; got != want {
			t.Fatalf("the branch's %s = %q, want %q", p, got, want)
		}
	}
	if err := exec.Command("git", "-C", f.tree.Tree, "merge-base", "--is-ancestor", "main", "HEAD").Run(); err != nil {
		t.Fatalf("main is not in the initiative's branch: %v", err)
	}
	if n := strings.Count(gitCmd(t, f.tree.Tree, "log", "--format=%s", "HEAD"), "Merge main's copy of the run's base into wave/"+f.tree.Key); n != 1 {
		t.Fatalf("%d link commits, want 1", n)
	}
	f.assertTreeClean(t)
}
