// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os/exec"
	"slices"
	"strconv"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// baseReplay is a run's own changes carried onto the base branch's copy of its base, after the base branch's history
// was rewritten under the run. A rewrite (runs de501e59 and fb1b4a93: main rewritten to scrub local paths) gives every
// base commit a new hash, so `git merge main` reaches back to the last commit both histories share and meets each base
// commit the branch holds as an add/add conflict with its copy.
type baseReplay struct {
	base string // the newest base commit the branch holds, which the base branch now holds only as copy
	copy string // the base branch's commit with base's subject and author date, holding the same files
	// copies counts the branch's commits the base branch holds under other hashes: base and all its history since the
	// rewrite, none of them the run's own
	copies int
	// tree is the run's own changes on copy's tree: a merge of the branch and copy from base, so every file the run did
	// not change keeps copy's version. "" when carrying them conflicts, in conflicts.
	tree      string
	conflicts []string
	commit    string // the link commit linkRewrittenBase made of tree, "" until it does
}

// commitKey names a commit across a rewrite: its author date and subject, which a rewrite of its content keeps.
func commitKey(date, subject string) string { return date + "\x1f" + subject }

type keyedCommit struct{ hash, key string }

// keyedCommits lists the commits git log args selects, newest first, each with its commitKey.
func keyedCommits(ctx context.Context, dir string, args ...string) ([]keyedCommit, error) {
	out, err := git(ctx, dir, slices.Concat([]string{"log", "-z", "--date=raw", "--format=%H%x1f%ad%x1f%s"}, args)...)
	if err != nil {
		return nil, err
	}
	var commits []keyedCommit
	for rec := range strings.SplitSeq(out, "\x00") {
		hash, rest, ok := strings.Cut(strings.TrimSpace(rec), "\x1f")
		if !ok {
			continue
		}
		date, subject, _ := strings.Cut(rest, "\x1f")
		commits = append(commits, keyedCommit{hash, commitKey(date, subject)})
	}
	return commits, nil
}

// findBaseReplay decides how the land crosses a rewrite of the base branch's history: it carries the run's branch, at
// head, onto tip's copy of its base, merges plainly, or says why not (why). The base branch was rewritten when tip no
// longer holds the run's base commit, start (Run.BaseCommit, set once when the run starts), or start no longer exists.
// A base branch that still holds start returns nil: today's plain merge. Once it does not:
//
//  1. start's existence is checked first, with git rev-parse --verify --quiet, before any git call that names it. A
//     start the person purged (refs/original deleted, reflog expired, gc --prune=now) is never named, so the land does
//     not hold on a git error for it.
//  2. A branch that already holds tip needs no proof: the person merged the base by hand, as a hold asks. It returns
//     nil, and the land merges.
//  3. A branch that no longer holds start, or whose start is purged, was rewritten too. A plain merge, with no link, is
//     right only when the branch and tip share the rewritten history, as after one pass over both (`git filter-branch
//     -- --branches`, which AGENTS.md asks for). After two passes it would bring back what the base branch's rewrite
//     took out (a dropped secret.txt), though no commit of the branch has a copy on tip. So it merges only on a
//     proof, and otherwise why names the proof that failed. With start in the repository, the merge base of head and
//     tip must not be under start: in one pass it is the shared rewritten base, which the old history never held; in
//     two it is the pre-rewrite fork, which lies under start; unrelated histories are no proof. With start purged,
//     nothing ties the new history to the old, and the proof is author dates, which a rewrite keeps: every non-merge
//     commit a merge would bring from the branch must be authored at or after the run's CreatedTs. A run with no
//     CreatedTs, such as an initiative's synthetic run, has no such proof.
//  4. A branch rewritten in a pass of its own holds copies of tip's commits but not start, so rule 3 holds it: its
//     merge base lies under start, or its stale copies predate the run.
//
// A branch that still holds start was not rewritten, as when the base branch alone was. The detection below carries it
// onto tip's copy of its base, and sets why when the engine cannot prove which of tip's commits is the run's base, so
// the land must hold, not merge across the rewrite:
//   - the base is the branch's newest commit that tip holds under another hash, matched by subject and author date
//     (AGENTS.md: a branch is matched against main by subjects, not by hashes), and it must hold the run's base commit;
//   - every commit under it that tip lacks has a copy on tip, and none of the run's commits after it has one;
//   - the copy holds the same files as the base, only their contents differing, as a scrub's do.
//
// The run's own changes are carried from the base, not from the copy: from the copy, every line the rewrite changed
// in a file the run never touched would read as the run's change and come back on main (run de501e59's kael-boards
// plan would have got its unscrubbed path back). And the carried tree may differ from the copy only in files the run's
// own commits change.
func findBaseReplay(ctx context.Context, run *waveobj.Run, head, tip string) (*baseReplay, string, error) {
	dir, start := run.ProjectPath, run.BaseCommit
	if start == "" {
		return nil, "", nil
	}
	exists, err := gitAsk(ctx, dir, "rev-parse", "--verify", "--quiet", start+"^{commit}")
	if err != nil {
		return nil, "", fmt.Errorf("reading whether the run's base %s exists: %w", shortSha(start), err)
	}
	if exists {
		kept, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", start, tip)
		if err != nil {
			return nil, "", fmt.Errorf("reading whether %s holds the run's base %s: %w", run.BaseBranch, shortSha(start), err)
		}
		if kept {
			return nil, "", nil
		}
	}
	if merged, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", tip, head); err != nil {
		return nil, "", fmt.Errorf("reading whether the run's branch holds %s: %w", run.BaseBranch, err)
	} else if merged {
		return nil, "", nil
	}
	if !exists {
		why, err := authoredSinceTheRunBegan(ctx, run, head, tip)
		return nil, why, err
	}
	holdsStart, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", start, head)
	if err != nil {
		return nil, "", fmt.Errorf("reading whether the run's branch holds its base %s: %w", shortSha(start), err)
	}
	if !holdsStart {
		why, err := sharesRewrittenHistory(ctx, run, head, tip)
		return nil, why, err
	}
	onTip, err := keyedCommits(ctx, dir, tip, "^"+start)
	if err != nil {
		return nil, "", fmt.Errorf("listing %s's commits since the run's base: %w", run.BaseBranch, err)
	}
	copiesOf := map[string][]string{}
	for _, c := range onTip {
		copiesOf[c.key] = append(copiesOf[c.key], c.hash)
	}
	branch, err := keyedCommits(ctx, dir, "--topo-order", head, "^"+tip)
	if err != nil {
		return nil, "", fmt.Errorf("listing the run's commits %s lacks: %w", run.BaseBranch, err)
	}
	var copies []keyedCommit
	for _, c := range branch {
		if len(copiesOf[c.key]) > 0 {
			copies = append(copies, c)
		}
	}
	noCopy := fmt.Sprintf("it holds no commit with the subject and author date of the run's base %s", shortSha(start))
	if len(copies) == 0 {
		return nil, noCopy, nil
	}
	// topo order puts no commit after one of its descendants: no copy descends from base
	base := copies[0]
	if under, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", start, base.hash); err != nil {
		return nil, "", fmt.Errorf("reading whether the run's base %s is under %s: %w", shortSha(start), shortSha(base.hash), err)
	} else if !under {
		return nil, noCopy, nil
	}
	for _, c := range copiesOf[base.key] {
		if linked, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", c, head); err != nil {
			return nil, "", fmt.Errorf("reading whether the run's branch holds %s: %w", shortSha(c), err)
		} else if linked {
			return nil, "", nil
		}
	}
	if why, err := baseHistoryCopied(ctx, dir, base.hash, tip, copies); why != "" || err != nil {
		return nil, why, err
	}
	twin, why, err := sameFilesCopy(ctx, dir, base.hash, copiesOf[base.key])
	if why != "" || err != nil {
		return nil, why, err
	}
	r := &baseReplay{base: base.hash, copy: twin, copies: len(copies)}
	if r.tree, r.conflicts, err = mergeTree(ctx, dir, base.hash, head, twin); err != nil {
		return nil, "", fmt.Errorf("carrying the run's own changes onto %s: %w", shortSha(twin), err)
	}
	if len(r.conflicts) > 0 {
		r.tree = ""
		return r, "", nil
	}
	if why, err := carriedOnlyTheRun(ctx, dir, r, head); why != "" || err != nil {
		return nil, why, err
	}
	return r, "", nil
}

// sharesRewrittenHistory says why head and tip do not share rewritten history, for a branch that no longer holds the
// run's base start, which still exists: the merge base of head and tip must not be under start. In one pass over both,
// the shared commits are new ones, which the old history never held. In two, the newest commit they share is one
// neither pass changed, from before the rewrites, which lies under start; a plain merge from there would put back
// whatever the base branch's rewrite took out. No merge base at all (unrelated histories) is no proof either.
func sharesRewrittenHistory(ctx context.Context, run *waveobj.Run, head, tip string) (string, error) {
	dir, start, branch := run.ProjectPath, run.BaseCommit, "wave/"+run.ID
	out, err := git(ctx, dir, "merge-base", "--all", head, tip)
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) && exit.ExitCode() == 1 && ctx.Err() == nil {
			return fmt.Sprintf("%s shares no history with %s, so a merge would bring in every commit of both", branch, run.BaseBranch), nil
		}
		return "", fmt.Errorf("finding what %s and %s share: %w", branch, run.BaseBranch, err)
	}
	for shared := range strings.FieldsSeq(out) {
		under, err := gitAsk(ctx, dir, "merge-base", "--is-ancestor", shared, start)
		if err != nil {
			return "", fmt.Errorf("reading whether %s, which %s and %s share, is under the run's base %s: %w", shortSha(shared), branch, run.BaseBranch, shortSha(start), err)
		}
		if under {
			return fmt.Sprintf("%s was rewritten in a pass of its own: the newest commit it shares with %s, %s, lies under the run's base %s, so a plain merge would bring back what %s's rewrite took out", branch, run.BaseBranch, shortSha(shared), shortSha(start), run.BaseBranch), nil
		}
	}
	return "", nil
}

// authoredSinceTheRunBegan says why head and tip do not share rewritten history, for a run whose base no longer exists
// in the repository: no object ties the new history to the old, so the proof rests on author dates, which a rewrite
// keeps. Every non-merge commit a merge would bring from the branch must be authored at or after the run's CreatedTs
// (milliseconds; git's dates are whole seconds, and a commit of the same second does not count as after). The run's
// own commits are; a copy of a base commit keeps its date from before the run, which means the branch was rewritten in
// a pass of its own. A run with no CreatedTs, such as an initiative's synthetic run, has no such proof.
func authoredSinceTheRunBegan(ctx context.Context, run *waveobj.Run, head, tip string) (string, error) {
	branch := "wave/" + run.ID
	gone := fmt.Sprintf("the run's base %s no longer exists in the repository", shortSha(run.BaseCommit))
	if run.CreatedTs <= 0 {
		return fmt.Sprintf("%s, and the run has no start time to tell its own commits from its base's, so the engine cannot tell whether %s was rewritten with %s or in a pass of its own", gone, branch, run.BaseBranch), nil
	}
	out, err := git(ctx, run.ProjectPath, "log", "--no-merges", "--format=%at %h", head, "^"+tip)
	if err != nil {
		return "", fmt.Errorf("listing the commits a merge of %s would bring from %s: %w", run.BaseBranch, branch, err)
	}
	var older []string
	total := 0
	for line := range strings.SplitSeq(out, "\n") {
		secs, sha, ok := strings.Cut(strings.TrimSpace(line), " ")
		if !ok {
			continue
		}
		total++
		at, err := strconv.ParseInt(secs, 10, 64)
		if err != nil {
			return "", fmt.Errorf("reading the author date of %s: %w", sha, err)
		}
		if at*1000 < run.CreatedTs {
			older = append(older, sha)
		}
	}
	if len(older) == 0 {
		return "", nil
	}
	return fmt.Sprintf("%s, and %d of the %d commits a merge of %s would bring from %s were authored before the run began (%s): it was rewritten in a pass of its own, and a plain merge would bring back what %s's rewrite took out", gone, len(older), total, run.BaseBranch, branch, clipList(older, 5), run.BaseBranch), nil
}

// baseHistoryCopied says why base is not the run's whole base: a commit under it that tip lacks has no copy on tip
// (the rewrite dropped or reworded it), or a copy lies outside base's history (one of the run's own commits was
// cherry-picked onto the base branch, and carrying from base would land it twice).
func baseHistoryCopied(ctx context.Context, dir, base, tip string, copies []keyedCommit) (string, error) {
	out, err := git(ctx, dir, "rev-list", base, "^"+tip)
	if err != nil {
		return "", fmt.Errorf("listing the history of the run's base %s: %w", shortSha(base), err)
	}
	under := map[string]bool{}
	for h := range strings.FieldsSeq(out) {
		under[h] = true
	}
	for _, c := range copies {
		if !under[c.hash] {
			return fmt.Sprintf("the run's commit %s after its base %s is there under another hash", shortSha(c.hash), shortSha(base)), nil
		}
	}
	// every copy is under base, so the rest of base's history has none
	if missing := len(under) - len(copies); missing > 0 {
		return fmt.Sprintf("%d of the %d commits under the run's base %s are not there under their subject and author date (the rewrite dropped or reworded them)", missing, len(under), shortSha(base)), nil
	}
	return "", nil
}

// sameFilesCopy picks, among the base branch's commits with base's subject and author date, one holding the same files
// as base: a rewrite that scrubs text changes contents, and one that adds, deletes or renames files did more than the
// land can vouch for. why names the files the first candidate differs in when none does.
func sameFilesCopy(ctx context.Context, dir, base string, candidates []string) (twin, why string, err error) {
	for _, c := range candidates {
		out, err := git(ctx, dir, "diff", "--no-renames", "--name-status", "-z", base, c)
		if err != nil {
			return "", "", fmt.Errorf("comparing the run's base %s with its copy %s: %w", shortSha(base), shortSha(c), err)
		}
		var other []string
		fields := strings.Split(out, "\x00")
		for i := 0; i+1 < len(fields); i += 2 {
			if fields[i] != "M" {
				other = append(other, fields[i]+" "+fields[i+1])
			}
		}
		if len(other) == 0 {
			return c, "", nil
		}
		if why == "" {
			why = fmt.Sprintf("its copy %s of the run's base %s adds or deletes files: %s", shortSha(c), shortSha(base), clipList(other, 5))
		}
	}
	return "", why, nil
}

// carriedOnlyTheRun says why the carried tree is not the copy plus the run's own changes: it differs from the copy in
// a file the run's commits do not change (a rename git followed across the rewrite, say).
func carriedOnlyTheRun(ctx context.Context, dir string, r *baseReplay, head string) (string, error) {
	own, err := git(ctx, dir, "diff", "--no-renames", "--name-only", "-z", r.base, head)
	if err != nil {
		return "", fmt.Errorf("listing the run's own changes since %s: %w", shortSha(r.base), err)
	}
	carried, err := git(ctx, dir, "diff", "--no-renames", "--name-only", "-z", r.copy, r.tree)
	if err != nil {
		return "", fmt.Errorf("listing what carrying the run onto %s changes: %w", shortSha(r.copy), err)
	}
	ownPaths := strings.Split(own, "\x00")
	var beyond []string
	for p := range strings.SplitSeq(carried, "\x00") {
		if p != "" && !slices.Contains(ownPaths, p) {
			beyond = append(beyond, p)
		}
	}
	if len(beyond) == 0 {
		return "", nil
	}
	return fmt.Sprintf("carrying the run onto its copy %s would change %s, which the run's own commits do not", shortSha(r.copy), clipList(beyond, 5)), nil
}

// clipList joins up to n items, saying how many more there are.
func clipList(items []string, n int) string {
	if len(items) <= n {
		return strings.Join(items, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(items[:n], ", "), len(items)-n)
}

// mergeTree merges ours and theirs (commits or trees) in memory, from base when it is set, else from their merge
// base: neither the checkout nor any tree is touched. It returns the merged tree, and the files it conflicts in,
// sorted; git writes the tree with conflict markers then.
func mergeTree(ctx context.Context, dir, base, ours, theirs string) (tree string, conflicts []string, err error) {
	args := []string{"-C", dir, "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z"}
	if base != "" {
		args = append(args, "--merge-base="+base)
	}
	out, err := gitexec.Command(ctx, append(args, ours, theirs)...).Output()
	fields := strings.Split(string(out), "\x00")
	if err == nil {
		return strings.TrimSpace(fields[0]), nil, nil
	}
	var exit *exec.ExitError
	if !errors.As(err, &exit) {
		return "", nil, err
	}
	// exit 1 is a conflict only with the merged tree's id first; a bad ref also exits 1, with nothing on stdout
	if exit.ExitCode() != 1 || !objectID.MatchString(fields[0]) {
		return "", nil, fmt.Errorf("%w: %s", err, strings.TrimSpace(string(exit.Stderr)))
	}
	for _, p := range fields[1:] {
		if p != "" {
			conflicts = append(conflicts, p)
		}
	}
	slices.Sort(conflicts)
	return fields[0], slices.Compact(conflicts), nil
}

// linkRewrittenBase commits findBaseReplay's carried tree on wave/<run> in its landing tree, as a merge of the
// branch's head and the base branch's copy of its base. The merge of the base branch that follows then reaches back
// to the copy, and meets only the base branch's own commits since it. Nothing is committed when the base branch still
// holds the run's base or the branch already holds the copy. reason is why the land must hold instead: the engine
// cannot prove the copy, or carrying the run onto it conflicts; with replay set, replay.conflicts names the files.
func linkRewrittenBase(ctx context.Context, run *waveobj.Run) (replay *baseReplay, reason string) {
	// a run started on a detached HEAD has no base branch to have been rewritten: the land's precheck holds it
	if run.BaseBranch == "" || run.LandPath == "" {
		return nil, ""
	}
	tip, err := git(ctx, run.ProjectPath, "rev-parse", run.BaseBranch)
	if err != nil {
		return nil, "reading " + run.BaseBranch + ": " + err.Error()
	}
	head, err := WorktreeHeadCommit(ctx, run.ProjectPath, run.ID)
	if err != nil {
		return nil, "reading the run's branch: " + err.Error()
	}
	r, why, err := findBaseReplay(ctx, run, head, tip)
	switch {
	case err != nil:
		return nil, err.Error()
	case why != "":
		return nil, rewriteUnprovenHold(run, why)
	case r == nil:
		return nil, ""
	case len(r.conflicts) > 0:
		return r, rewriteConflictHold(run, r)
	}
	if err := checkLandingTree(ctx, run); err != nil {
		return nil, fmt.Sprintf("%s was rewritten under the run, and the run cannot be carried onto it: %v", run.BaseBranch, err)
	}
	if open := midMergeHold(ctx, run); open != "" {
		return nil, open
	}
	branch := "wave/" + run.ID
	subject := fmt.Sprintf("Merge %s's copy of the run's base into %s before landing", run.BaseBranch, branch)
	body := fmt.Sprintf("%s was rewritten under the run: its base %s is %s there. This merge carries the run's own changes onto %s, so every file the run did not change keeps %s's version. The %d pre-rewrite base commits stay in the run's history.", run.BaseBranch, r.base, r.copy, r.copy, run.BaseBranch, r.copies)
	if r.commit, err = git(ctx, run.LandPath, "commit-tree", r.tree, "-p", head, "-p", r.copy, "-m", subject, "-m", body, "-m", "Arc-Run: "+run.ID); err != nil {
		return nil, fmt.Sprintf("committing the run carried onto %s's copy %s of its base: %v", run.BaseBranch, shortSha(r.copy), err)
	}
	// the tree is clean (landingTreeHold), so the fast-forward only moves the branch and its files
	if _, err := git(ctx, run.LandPath, "merge", "--ff-only", r.commit); err != nil {
		return nil, fmt.Sprintf("moving %s to the run carried onto %s's copy %s of its base: %v", branch, run.BaseBranch, shortSha(r.copy), err)
	}
	log.Printf("run %s: %s was rewritten under it; carried its own changes from %s onto the copy %s as %s", run.ID, run.BaseBranch, shortSha(r.base), shortSha(r.copy), shortSha(r.commit))
	return r, ""
}

// rewriteUnprovenHold is the land's reason when the base branch was rewritten under the run and the engine cannot
// prove which of its commits is the run's base, or that the run's branch shares the base branch's rewritten history
// (it was rewritten in a pass of its own). A plain merge, or a resolver taking the run's side of an add/add conflict,
// would put back what the rewrite took out, so the merge is the human's.
func rewriteUnprovenHold(run *waveobj.Run, why string) string {
	return fmt.Sprintf("%s was rewritten under the run: it no longer holds the run's base %s, and the engine cannot carry the run onto a copy of it: %s. Merge %s into wave/%s in %s by hand, keeping %s's version of every file the run did not change, then %s", run.BaseBranch, shortSha(run.BaseCommit), why, run.BaseBranch, run.ID, run.LandPath, run.BaseBranch, againHint(run, "Land again"))
}

// rewriteConflictHold is the land's reason when carrying the run's own changes onto the base branch's copy of its base
// conflicts: the run changed lines the rewrite changed too. A resolver's `git merge` would meet every base commit as an
// add/add conflict, so the merge is the human's.
func rewriteConflictHold(run *waveobj.Run, r *baseReplay) string {
	return fmt.Sprintf("%s was rewritten under the run: its base %s is %s there, and carrying the run's own changes onto it conflicts in %s. In %s, `git merge-tree --write-tree --merge-base=%s HEAD %s` names them; resolve them, commit the tree with HEAD and %s as parents, then %s", run.BaseBranch, shortSha(r.base), shortSha(r.copy), strings.Join(r.conflicts, ", "), run.LandPath, r.base, r.copy, r.copy, againHint(run, "Land again"))
}

// rewriteNote is the landed run's note when the land carried it onto the base branch's copy of its base.
func rewriteNote(run *waveobj.Run, r *baseReplay) string {
	return fmt.Sprintf("%s was rewritten under the run: the land carried the run's own changes onto %s, the copy of its base %s, so the tree keeps %s's version of every file the run did not change; the %d pre-rewrite base commits came into %s's history with the run", run.BaseBranch, shortSha(r.copy), shortSha(r.base), run.BaseBranch, r.copies, run.BaseBranch)
}
