// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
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

// rewriteCommit makes commit c again over parents: rw applied to its tree, its author, author date and message kept, so
// only its parents, tree and committer date can tell the copy from c. committerDate ("<unix seconds> +0000") sets the
// committer date; "" takes it from the clock. index is a private index file, as git's GIT_INDEX_FILE.
func rewriteCommit(t *testing.T, dir string, index []string, c string, parents []string, rw historyRewrite, committerDate string) string {
	t.Helper()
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
	env := []string{
		"GIT_AUTHOR_NAME=" + gitCmd(t, dir, "log", "-1", "--format=%an", c),
		"GIT_AUTHOR_EMAIL=" + gitCmd(t, dir, "log", "-1", "--format=%ae", c),
		"GIT_AUTHOR_DATE=" + gitCmd(t, dir, "log", "-1", "--date=raw", "--format=%ad", c),
	}
	if committerDate != "" {
		env = append(env, "GIT_COMMITTER_DATE="+committerDate)
	}
	args := []string{"commit-tree", tree}
	for _, p := range parents {
		args = append(args, "-p", p)
	}
	return gitWith(t, dir, env, "", append(args, "-m", msg)...)
}

// rewriteMain rewrites the checkout's main from fork on: each commit is made again with rw applied to its tree, the
// same author and author date, and its message, so every commit since fork gets a new hash. The checkout is reset to
// the new head.
func rewriteMain(t *testing.T, dir, fork string, rw historyRewrite) {
	t.Helper()
	index := []string{"GIT_INDEX_FILE=" + filepath.Join(t.TempDir(), "index")}
	parent := fork
	for _, c := range strings.Fields(gitCmd(t, dir, "rev-list", "--reverse", "--topo-order", fork+"..main")) {
		parent = rewriteCommit(t, dir, index, c, []string{parent}, rw, "")
	}
	gitCmd(t, dir, "reset", "-q", "--hard", parent)
}

// rewriteTogether rewrites the history since fork of the branch each checkout has checked out, with one old-to-new
// commit map, as `git filter-branch -- --branches` does: a commit that two of those branches hold is made again once,
// so they share its new hash and the history above it. Each commit is made again as rewriteMain does; committerDate
// sets every copy's committer date, which is all that tells two passes over the same commits apart ("" takes the
// clock, so two passes within one second give the same hashes: one pass by accident). Each checkout is reset onto its
// branch's new head. It returns the map from every old commit to its copy.
func rewriteTogether(t *testing.T, fork string, rw historyRewrite, committerDate string, checkouts ...string) map[string]string {
	t.Helper()
	dir := checkouts[0]
	args := []string{"rev-list", "--reverse", "--topo-order"}
	heads := map[string]string{}
	for _, c := range checkouts {
		heads[c] = gitCmd(t, c, "rev-parse", "HEAD")
		args = append(args, heads[c])
	}
	index := []string{"GIT_INDEX_FILE=" + filepath.Join(t.TempDir(), "index")}
	copied := map[string]string{}
	newOf := func(c string) string {
		if n, ok := copied[c]; ok {
			return n
		}
		return c // fork and what is under it stay
	}
	for c := range strings.FieldsSeq(gitCmd(t, dir, append(args, "^"+fork)...)) {
		var parents []string
		for p := range strings.FieldsSeq(gitCmd(t, dir, "log", "-1", "--format=%P", c)) {
			parents = append(parents, newOf(p))
		}
		copied[c] = rewriteCommit(t, dir, index, c, parents, rw, committerDate)
	}
	for _, c := range checkouts {
		gitCmd(t, c, "reset", "-q", "--hard", newOf(heads[c]))
	}
	return copied
}

// purgeOldCommits is what a person does once a rewrite is done: nothing holds the old commits any more (no ref, no
// reflog, no ORIG_HEAD), and `git gc --prune=now` deletes them. It fails the test when start survives, so a purge case
// cannot silently repeat its unpurged twin.
func purgeOldCommits(t *testing.T, start string, checkouts ...string) {
	t.Helper()
	for _, dir := range checkouts {
		exec.Command("git", "-C", dir, "update-ref", "-d", "ORIG_HEAD").Run()
		gitCmd(t, dir, "reflog", "expire", "--expire=now", "--expire-unreachable=now", "--all")
	}
	gitCmd(t, checkouts[0], "gc", "-q", "--prune=now")
	if commitExists(checkouts[0], start) {
		t.Fatalf("commit %s survived the purge", start)
	}
}

// commitExists reports whether dir's object store holds the commit.
func commitExists(dir, commit string) bool {
	return exec.Command("git", "-C", dir, "cat-file", "-e", commit+"^{commit}").Run() == nil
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
	b := newRewriteBase(t, runNotes, 0)
	rewriteMain(t, b.f.project, b.fork, rw)
	mainMovesOn(t, b.f.project)
	return b.f, b.tree, b.head
}

// rewriteBase is rewriteFixture's run before any rewrite: fork is main's commit under the base commits, base the run's
// start (a hash the rewrites leave behind), head the run's own head.
type rewriteBase struct {
	f                      *mergeFixture
	tree, fork, base, head string
}

// newRewriteBase makes the run. With baseAge set, the base commits are authored that long ago and the run was created
// halfway, as in a real repo: a rewrite keeps an author date, so a copy of a base commit reads as older than the run.
func newRewriteBase(t *testing.T, runNotes string, baseAge time.Duration) rewriteBase {
	t.Helper()
	f := newMergeFixture(t, []waveobj.TaskNode{{ID: "t-0", Label: "first"}})
	b := rewriteBase{f: f, fork: gitCmd(t, f.project, "rev-parse", "HEAD")}
	if baseAge > 0 {
		t.Setenv("GIT_AUTHOR_DATE", fmt.Sprintf("%d +0000", time.Now().Add(-baseAge).Unix()))
	}
	commitProjectFiles(t, f.project, map[string]string{
		"docs/plan.md":  "# Plan\n\nPrototype: C:/Users/alice/proto\n",
		"docs/notes.md": notesWith("C:/Users/alice/notes", "todo: write it"),
		"secret.txt":    "a token\n",
	})
	writeFile(t, filepath.Join(f.project, "model.txt"), "model\n")
	gitCmd(t, f.project, "add", "--", "model.txt")
	gitCmd(t, f.project, "commit", "-q", "-m", "feat(model): add the model")
	if baseAge > 0 {
		os.Unsetenv("GIT_AUTHOR_DATE")
	}
	b.base = gitCmd(t, f.project, "rev-parse", "HEAD")
	b.tree = f.land(t)
	commitOnBranch(t, b.tree, "feature.txt", "feature\n")
	commitOnBranch(t, b.tree, "docs/notes.md", runNotes)
	b.head = gitCmd(t, b.tree, "rev-parse", "HEAD")
	f.markLandable(t, b.base, b.head)
	if baseAge > 0 {
		created := time.Now().Add(-baseAge / 2).UnixMilli()
		if err := wstore.UpdateRun(f.ctx, f.channel, f.ownerID, func(r *waveobj.Run) error {
			r.CreatedTs = created
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	return b
}

// mainMovesOn is main after the rewrite: it deleted the shipped plan and added upstream.txt.
func mainMovesOn(t *testing.T, project string) {
	t.Helper()
	gitCmd(t, project, "rm", "-q", "docs/plan.md")
	gitCmd(t, project, "commit", "-q", "-m", "docs: drop the shipped plan")
	commitOnBase(t, project, "upstream.txt", "upstream\n")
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

// A rewrite of main alone, one that rewords every commit, leaves the branch holding its start but no copy of it by
// subject, so the land holds. The person merges main into the branch as the hold says, and the branch, which then holds
// main's tip, lands plain: a branch that holds the tip needs no proof, whether or not it still holds the run's base. After
// the hand merge `git log head ^tip` still lists the run's old base commits and none has a subject match on tip, so a
// land that asked for the copy proof here would hold on the same reason for good.
func TestLandClearsTheHoldAfterAHandMergeOfAMainRewrittenAlone(t *testing.T) {
	f, tree, _ := rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), historyRewrite{from: scrub.from, to: scrub.to, reword: true})
	calls := captureSpawns(t)
	main := gitCmd(t, f.project, "rev-parse", "main")

	f.assertHeld(t, f.landRun(t, false), main, "holds no commit with the subject and author date of the run's base")

	// merge main by hand, keeping main's version of every file the run did not change: the shipped plan stays deleted,
	// and the run's change to the notes is kept over main's copy of the base's
	exec.Command("git", "-C", tree, "merge", "--no-ff", "--no-commit", "main").Run()
	if !mergeInProgress(tree) {
		t.Fatal("the hand merge of main did not stop on the notes both sides added")
	}
	if got := gitCmd(t, tree, "diff", "--name-only", "--diff-filter=U"); got != "docs/notes.md" {
		t.Fatalf("the hand merge stopped on %q, want only docs/notes.md", got)
	}
	writeFile(t, filepath.Join(tree, "docs", "notes.md"), notesWith("C:/Users/me/notes", "done: wrote it"))
	gitCmd(t, tree, "add", "docs/notes.md")
	gitCmd(t, tree, "rm", "-q", "docs/plan.md")
	gitCmd(t, tree, "commit", "-q", "-m", "Merge main into wave/"+f.ownerID+" by hand")

	if land := f.landRun(t, false); land.State != LandState_Landed {
		t.Fatalf("land after the hand merge = %+v, want landed", land)
	}
	if subjects := gitCmd(t, f.project, "log", "--format=%s", "main"); strings.Contains(subjects, "copy of the run's base") {
		t.Fatalf("a link commit was made:\n%s", subjects)
	}
	if len(*calls) != 0 {
		t.Fatalf("a resolver started: %+v", *calls)
	}
	assertLandedOnScrubbedMain(t, f)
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

// assertLandedOnScrubbedMain checks main once the run has landed on its rewritten base: the scrub in every file, the
// run's own changes, main's later commits, and the shipped plan still deleted.
func assertLandedOnScrubbedMain(t *testing.T, f *mergeFixture) {
	t.Helper()
	for p, want := range map[string]string{
		"feature.txt":   "feature\n",
		"docs/notes.md": notesWith("C:/Users/me/notes", "done: wrote it"),
		"model.txt":     "model\n",
		"upstream.txt":  "upstream\n",
		"secret.txt":    "a token\n",
	} {
		if got := gitCmd(t, f.project, "show", "main:"+p) + "\n"; got != want {
			t.Fatalf("main's %s = %q, want %q", p, got, want)
		}
	}
	if got := gitCmd(t, f.project, "ls-tree", "-r", "--name-only", "main"); got != "base.txt\ndocs/notes.md\nfeature.txt\nmodel.txt\nsecret.txt\nupstream.txt" {
		t.Fatalf("main's files:\n%s\nwant the shipped plan to stay deleted", got)
	}
	if out, err := exec.Command("git", "-C", f.project, "grep", "-n", "alice", "main").CombinedOutput(); err == nil {
		t.Fatalf("main's tree holds what the rewrite scrubbed:\n%s", out)
	}
}

// landedSamePassRun is the land of a run whose branch was rewritten together with main, as `git filter-branch --
// --branches` does (AGENTS.md: rewrite main with the other branches, in the same pass): the branch holds main's new
// hashes and no pre-rewrite commit, though Run.BaseCommit still names one. The branch and main share the rewritten
// history, so the plain merge of main is right and no link is made. With purge, the old commits are gone from the
// repository too, and the run's base with them.
func landedSamePassRun(t *testing.T, purge bool) {
	t.Helper()
	b := newRewriteBase(t, notesWith("C:/Users/alice/notes", "done: wrote it"), 48*time.Hour)
	f := b.f
	copied := rewriteTogether(t, b.fork, scrub, "", f.project, b.tree)
	mainMovesOn(t, f.project)
	if copied[b.base] == b.base {
		t.Fatal("the rewrite left the run's base as it was")
	}
	if got := gitCmd(t, f.project, "merge-base", "main", "wave/"+f.ownerID); got != copied[b.base] {
		t.Fatalf("main and the branch share %s, want the rewritten base %s: not one pass", got, copied[b.base])
	}
	if purge {
		purgeOldCommits(t, b.base, f.project, b.tree)
	} else if !commitExists(f.project, b.base) {
		t.Fatalf("the run's base %s is gone before the purge", b.base)
	}
	if got := f.owner(t).BaseCommit; got != b.base {
		t.Fatalf("Run.BaseCommit = %s, want the pre-rewrite %s", got, b.base)
	}
	calls := captureSpawns(t)

	if got, err := LandConflicts(f.ctx, f.owner(t)); err != nil || got != nil {
		t.Fatalf("LandConflicts = %v, %v, want none: the branch and main share the rewritten history", got, err)
	}
	land := f.landRun(t, false)
	if land.State != LandState_Landed {
		t.Fatalf("land = %+v, want landed", land)
	}
	if len(*calls) != 0 {
		t.Fatalf("a resolver started: %+v", *calls)
	}
	assertLandedOnScrubbedMain(t, f)
	if err := exec.Command("git", "-C", f.project, "merge-base", "--is-ancestor", copied[b.head], "main").Run(); err != nil {
		t.Fatalf("the run's own commits are not in main's history: %v", err)
	}
	subjects := gitCmd(t, f.project, "log", "--format=%s", "main")
	if strings.Contains(subjects, "copy of the run's base") {
		t.Fatalf("a link commit was made:\n%s", subjects)
	}
	if !strings.Contains(subjects, "Merge main into wave/"+f.ownerID+" before landing") {
		t.Fatalf("main's history lacks the merge of main:\n%s", subjects)
	}
	if slices.ContainsFunc(land.Notes, func(n string) bool { return strings.Contains(n, "was rewritten under the run") }) {
		t.Fatalf("notes = %q, want no carried-onto-a-copy note: nothing was carried", land.Notes)
	}
	if mergeInProgress(b.tree) || mergeInProgress(f.project) {
		t.Fatal("a merge was left open")
	}
	if purge {
		// the land's title and its moved-base note read the run's start, which is gone: they fall back, and only log
		return
	}
	if !slices.Contains(land.Notes, "merged onto 2 commits that landed on main during the run; the combination was not verified") {
		t.Fatalf("notes = %q, want only main's 2 later commits counted", land.Notes)
	}
	if got := gitCmd(t, f.project, "log", "-1", "--format=%s", "main"); got != "chore: Coupon codes" {
		t.Fatalf("land subject = %q, want %q", got, "chore: Coupon codes")
	}
}

// Case 1: main and wave/<run> rewritten in one pass, the run's base commit still in the repository.
func TestLandAfterMainAndTheBranchWereRewrittenInOnePass(t *testing.T) {
	landedSamePassRun(t, false)
}

// Case 2: the same, once the person has purged the old objects (refs/original gone, reflog expired, gc --prune=now): the
// run's base no longer exists, and nothing may name it.
func TestLandAfterASamePassRewriteOnceTheOldCommitsArePurged(t *testing.T) {
	landedSamePassRun(t, true)
}

// The author-date proof needs the run's start time. A run with none (an initiative's synthetic run) cannot tell its
// own commits from the base's, so with its base purged the land holds, naming the base.
func TestLandHoldsASamePassRunWithNoStartTimeOnceItsBaseIsPurged(t *testing.T) {
	b := newRewriteBase(t, notesWith("C:/Users/alice/notes", "done: wrote it"), 48*time.Hour)
	f := b.f
	rewriteTogether(t, b.fork, scrub, "", f.project, b.tree)
	mainMovesOn(t, f.project)
	purgeOldCommits(t, b.base, f.project, b.tree)
	if err := wstore.UpdateRun(f.ctx, f.channel, f.ownerID, func(r *waveobj.Run) error {
		r.CreatedTs = 0
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	main := gitCmd(t, f.project, "rev-parse", "main")
	head := gitCmd(t, b.tree, "rev-parse", "HEAD")

	land := f.landRun(t, false)
	f.assertHeld(t, land, main, "main was rewritten under the run")
	for _, want := range []string{shortSha(b.base), "no longer exists in the repository", "no start time"} {
		if !strings.Contains(land.Reason, want) {
			t.Fatalf("reason = %q, want %q", land.Reason, want)
		}
	}
	if gitCmd(t, b.tree, "rev-parse", "HEAD") != head || mergeInProgress(b.tree) {
		t.Fatal("the landing tree moved or was left mid-merge")
	}
}

// Case 3: the initiative's branch and main rewritten in one pass. The sync merges main as usual: no link.
func TestSyncInitiativeAfterMainAndTheBranchWereRewrittenInOnePass(t *testing.T) {
	fork := gitCmd(t, gitRepoTemplate(t), "rev-parse", "HEAD")
	f := newInitiativeFixture(t, map[string]string{"docs/notes.md": notesWith("C:/Users/alice/notes", "todo: write it")})
	start := f.tree.BaseCommit
	commitOnBranch(t, f.tree.Tree, "docs/notes.md", notesWith("C:/Users/alice/notes", "done: wrote it"))
	commitOnBase(t, f.project, "upstream.txt", "C:/Users/alice/upstream\n")
	copied := rewriteTogether(t, fork, scrub, "", f.project, f.tree.Tree)
	commitOnBase(t, f.project, "later.txt", "later\n")
	if copied[start] == start || !commitExists(f.project, start) {
		t.Fatalf("the rewrite left the hand-off commit %s as it was, or it is gone", start)
	}

	if conflicts, reason := SyncInitiative(f.ctx, f.tree); len(conflicts) != 0 || reason != "" {
		t.Fatalf("SyncInitiative = %v, %q, want main merged: the branch and main share the rewritten history", conflicts, reason)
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
	if subjects := gitCmd(t, f.tree.Tree, "log", "--format=%s", "HEAD"); strings.Contains(subjects, "copy of the run's base") {
		t.Fatalf("a link commit was made:\n%s", subjects)
	}
	f.assertTreeClean(t)
}

// rewrittenApart is the run after two passes over its base commits, not one: main's with mainRW, then the branch's own
// with the scrub, each at its own committer date, so the copies of the base differ in hash. The old commits stay in the
// repository. The returned head is the branch's rewritten one.
func rewrittenApart(t *testing.T, mainRW historyRewrite) rewriteBase {
	t.Helper()
	b := newRewriteBase(t, notesWith("C:/Users/alice/notes", "done: wrote it"), 48*time.Hour)
	onMain := rewriteTogether(t, b.fork, mainRW, "1700000000 +0000", b.f.project)
	onBranch := rewriteTogether(t, b.fork, scrub, "1700000100 +0000", b.tree)
	mainMovesOn(t, b.f.project)
	if onMain[b.base] == onBranch[b.base] {
		t.Fatalf("both passes made %s of the run's base: that is one pass", onMain[b.base])
	}
	if exec.Command("git", "-C", b.f.project, "merge-base", "--is-ancestor", onMain[b.base], "main").Run() != nil ||
		exec.Command("git", "-C", b.f.project, "merge-base", "--is-ancestor", onBranch[b.base], "main").Run() == nil {
		t.Fatal("main must hold its own copy of the base and not the branch's")
	}
	b.head = onBranch[b.head]
	return b
}

// dropsSecret is main's pass that rewords every commit and drops secret.txt from all of them.
var dropsSecret = historyRewrite{from: scrub.from, to: scrub.to, drop: []string{"secret.txt"}, reword: true}

// assertHeldForTheHuman checks the land of a run rewritten apart from main: it holds with the rewrite named, for the
// human, so the lead is shown no conflict, no resolver starts, and the landing tree neither moves nor stops mid-merge.
func assertHeldForTheHuman(t *testing.T, b rewriteBase) *waveobj.RunLand {
	t.Helper()
	f := b.f
	calls := captureSpawns(t)
	main := gitCmd(t, f.project, "rev-parse", "main")
	if got, err := LandConflicts(f.ctx, f.owner(t)); err != nil || got != nil {
		t.Fatalf("LandConflicts = %v, %v, want none: the land holds for the human, not for the lead", got, err)
	}
	land := f.landRun(t, false)
	f.assertHeld(t, land, main, "main was rewritten under the run")
	if len(*calls) != 0 {
		t.Fatalf("a resolver started: %+v", *calls)
	}
	if gitCmd(t, b.tree, "rev-parse", "HEAD") != b.head || mergeInProgress(b.tree) {
		t.Fatal("the landing tree moved or was left mid-merge")
	}
	return land
}

// Case 4: main's pass scrubbed the base commits, then the branch's own pass scrubbed them again at another committer
// date, so the branch holds copies of main's commits under other hashes. A plain merge, or a resolver, would meet every
// one of them as an add/add conflict and put back what main's rewrite took out.
func TestLandHoldsWhenTheBranchWasRewrittenInAPassOfItsOwnWithStaleCopies(t *testing.T) {
	assertHeldForTheHuman(t, rewrittenApart(t, scrub))
}

// Case 5: main's pass reworded the base commits and dropped secret.txt; the branch's own pass kept the subjects. No
// commit of the branch has a copy on main, yet a plain merge would bring secret.txt back cleanly.
func TestLandHoldsWhenTheBranchWasRewrittenInAPassOfItsOwnWithNoCopies(t *testing.T) {
	b := rewrittenApart(t, dropsSecret)
	merged, _, err := mergeTree(b.f.ctx, b.f.project, "", b.head, "main")
	if err != nil {
		t.Fatal(err)
	}
	if gitCmd(t, b.f.project, "ls-tree", "--name-only", merged, "secret.txt") == "" {
		t.Fatal("a plain merge does not bring secret.txt back: this case guards nothing")
	}
	assertHeldForTheHuman(t, b)
	if exec.Command("git", "-C", b.f.project, "cat-file", "-e", "main:secret.txt").Run() == nil {
		t.Fatal("secret.txt is on main")
	}
}

// The hold names the proof that failed, which the human reads to know what to merge by hand.
func TestLandNamesTheProofThatFailedWhenTheBranchWasRewrittenApart(t *testing.T) {
	for name, rw := range map[string]historyRewrite{"stale copies": scrub, "no copies": dropsSecret} {
		t.Run(name, func(t *testing.T) {
			b := rewrittenApart(t, rw)
			land := b.f.landRun(t, false)
			for _, want := range []string{"was rewritten in a pass of its own", "lies under the run's base " + shortSha(b.base)} {
				if land == nil || !strings.Contains(land.Reason, want) {
					t.Fatalf("land = %+v, want a reason naming %q", land, want)
				}
			}
		})
	}
}

// Case 6: case 4 once the old commits are purged. The base no longer exists, so the proof rests on author dates: the
// branch holds copies of base commits authored before the run began, which a plain merge would put back. The land
// holds naming the purged base, with no git error. The human merges main into the branch as the hold says, and the
// branch, which then holds main, lands.
func TestLandHoldsAPurgedRunRewrittenApartUntilTheBranchHoldsMain(t *testing.T) {
	b := rewrittenApart(t, scrub)
	f := b.f
	purgeOldCommits(t, b.base, f.project, b.tree)

	land := assertHeldForTheHuman(t, b)
	for _, want := range []string{shortSha(b.base), "no longer exists in the repository", "authored before the run began"} {
		if !strings.Contains(land.Reason, want) {
			t.Fatalf("reason = %q, want %q", land.Reason, want)
		}
	}
	for _, bad := range []string{"fatal:", "exit status", "reading whether"} {
		if strings.Contains(land.Reason, bad) {
			t.Fatalf("reason = %q, want no git error (%q)", land.Reason, bad)
		}
	}

	// merge main by hand, keeping main's version of every file the run did not change: the shipped plan stays deleted,
	// and the run's change to the notes is kept over main's copy of the base's
	exec.Command("git", "-C", b.tree, "merge", "--no-ff", "--no-commit", "main").Run()
	if !mergeInProgress(b.tree) {
		t.Fatal("the hand merge of main did not stop on the notes both sides added")
	}
	writeFile(t, filepath.Join(b.tree, "docs", "notes.md"), notesWith("C:/Users/me/notes", "done: wrote it"))
	gitCmd(t, b.tree, "add", "docs/notes.md")
	gitCmd(t, b.tree, "rm", "-q", "docs/plan.md")
	gitCmd(t, b.tree, "commit", "-q", "-m", "Merge main into wave/"+f.ownerID+" by hand")

	if land := f.landRun(t, false); land.State != LandState_Landed {
		t.Fatalf("land after the hand merge = %+v, want landed", land)
	}
	assertLandedOnScrubbedMain(t, f)
	if subjects := gitCmd(t, f.project, "log", "--format=%s", "main"); strings.Contains(subjects, "copy of the run's base") {
		t.Fatalf("a link commit was made:\n%s", subjects)
	}
}

// With no merge base at all, the branch and main are unrelated histories: no proof that they share the rewritten one.
func TestFindBaseReplayHoldsWhenTheBranchAndTheBaseBranchShareNoHistory(t *testing.T) {
	f, _, _ := rewriteFixture(t, notesWith("C:/Users/alice/notes", "done: wrote it"), scrub)
	empty := gitWith(t, f.project, nil, "", "mktree")
	orphan := gitCmd(t, f.project, "commit-tree", empty, "-m", "orphan")

	r, why, err := findBaseReplay(f.ctx, f.owner(t), orphan, gitCmd(t, f.project, "rev-parse", "main"))
	if err != nil || r != nil || !strings.Contains(why, "shares no history") {
		t.Fatalf("findBaseReplay = %v, %q, %v, want a hold: they share no history", r, why, err)
	}
}
