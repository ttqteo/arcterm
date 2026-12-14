// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// SnapshotDocs commits spec and plan into the landing tree and returns their repo-relative paths, one per
// path given and "" for an empty one. Every lane is cut from the landing branch, so each task reads the
// version the dag was submitted with, never the lead's live copy, and the docs land with the run. A path
// outside the tree is copied to its repo-relative path first, over an earlier snapshot of it. Content the
// tree already holds commits nothing: a retried submit, or docs the lead committed itself, must not fail
// on an empty commit.
func SnapshotDocs(ctx context.Context, landTree, runID, title string, paths ...string) ([]string, error) {
	rels := make([]string, len(paths))
	var staged []string
	for i, p := range paths {
		if p == "" {
			continue
		}
		rel, err := snapshotInto(ctx, landTree, p)
		if err != nil {
			return nil, fmt.Errorf("snapshotting %s into %s: %w", p, landTree, err)
		}
		rels[i] = rel
		staged = append(staged, rel)
	}
	if len(staged) == 0 {
		return rels, nil
	}
	// --ignored so an ignored doc reaches `git add` and fails there with git's reason, rather than
	// passing as unchanged while no lane ever sees it
	status, err := git(ctx, landTree, append([]string{"status", "--porcelain", "--ignored", "--"}, staged...)...)
	if err != nil {
		return nil, err
	}
	if status == "" {
		return rels, nil
	}
	if _, err := git(ctx, landTree, append([]string{"add", "--"}, staged...)...); err != nil {
		return nil, err
	}
	// a doc that differs only in line endings shows as modified, then `git add` normalises it back to the
	// committed blob and leaves nothing to commit
	diff, err := git(ctx, landTree, append([]string{"diff", "--cached", "--name-only", "--"}, staged...)...)
	if err != nil {
		return nil, err
	}
	if diff == "" {
		return rels, nil
	}
	args := []string{"commit", "-m", snapshotSubjectPrefix + changeTitle(title), "-m", runTrailer + ": " + runID}
	// a resubmit after a failed plan review revises docs no lane has read yet, so it replaces their snapshot
	// rather than adding a second commit with the same subject
	if revisableSnapshot(ctx, landTree, runID) {
		args = append(args, "--amend")
	}
	// the pathspec keeps anything else the lead staged in the tree out of the commit
	args = append(args, "--")
	if _, err := git(ctx, landTree, append(args, staged...)...); err != nil {
		return nil, err
	}
	return rels, nil
}

const snapshotSubjectPrefix = "docs: spec and plan for "

// MoveSpecIntoTree moves a spec git does not track from the project checkout into the run's landing tree, at
// the same repo-relative path, and returns where it is now. Left behind, it is a second copy: the lead revises
// the one in its tree, and the land then finds a draft in the checkout that matches nothing the run's branch
// held, and holds on it. A tracked or ignored spec, one already in the tree, one from another repository, and
// one whose place in the tree is taken all stay where they are.
func MoveSpecIntoTree(ctx context.Context, tree, spec string) (string, error) {
	if spec == "" {
		return spec, nil
	}
	target, err := treeTarget(ctx, tree, spec)
	if err != nil || target == spec {
		return spec, nil
	}
	untracked, err := git(ctx, filepath.Dir(spec), "ls-files", "--others", "--exclude-standard", "--", filepath.Base(spec))
	if err != nil {
		return spec, fmt.Errorf("checking whether git tracks %s: %w", spec, err)
	}
	if untracked == "" {
		return spec, nil
	}
	if _, err := os.Stat(target); err == nil {
		return spec, nil
	}
	if err := MoveFile(spec, target); err != nil {
		return spec, err
	}
	return target, nil
}

// SpecIgnored reports whether git ignores spec. SnapshotDocs commits a run's spec with its plan, and git add
// refuses an ignored path, so such a spec fails only at submit, after the lead has planned the whole run. A
// spec outside any repository is an error here: it is treeTarget's to refuse.
func SpecIgnored(ctx context.Context, spec string) (bool, error) {
	out, err := git(ctx, filepath.Dir(spec), "ls-files", "--others", "--ignored", "--exclude-standard", "--", filepath.Base(spec))
	if err != nil {
		return false, fmt.Errorf("checking whether git ignores %s: %w", spec, err)
	}
	return out != "", nil
}

// MoveFile moves from to to, creating to's directory. It copies rather than renames, since the landing tree
// can sit on another volume than the checkout.
func MoveFile(from, to string) error {
	data, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(to, data, 0o644); err != nil {
		return err
	}
	if err := os.Remove(from); err != nil {
		os.Remove(to)
		return fmt.Errorf("removing %s after copying it to %s: %w", from, to, err)
	}
	return nil
}

// revisableSnapshot reports whether the tree's HEAD is runID's own earlier docs snapshot and only the run's
// landing branch holds it. A lane cut from it is a branch that holds it too, and has read those docs.
func revisableSnapshot(ctx context.Context, tree, runID string) bool {
	msg, err := git(ctx, tree, "log", "-1", "--format=%B", "HEAD")
	if err != nil || !strings.HasPrefix(msg, snapshotSubjectPrefix) || !slices.Contains(strings.Split(msg, "\n"), runTrailer+": "+runID) {
		return false
	}
	refs, err := git(ctx, tree, "for-each-ref", "--contains", "HEAD", "--format=%(refname)", "refs/heads")
	return err == nil && strings.TrimSpace(refs) == "refs/heads/wave/"+runID
}

// snapshotInto puts p in tree, copied when it lives elsewhere in the repository, and returns its
// repo-relative path in slash form.
func snapshotInto(ctx context.Context, tree, p string) (string, error) {
	target, err := treeTarget(ctx, tree, p)
	if err != nil {
		return "", err
	}
	if target != p {
		data, err := os.ReadFile(p)
		if err != nil {
			return "", err
		}
		if existing, err := os.ReadFile(target); err != nil || !bytes.Equal(existing, data) {
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return "", err
			}
			if err := os.WriteFile(target, data, 0o644); err != nil {
				return "", err
			}
		}
	}
	return treeRel(tree, target)
}

// FixPlanInTree is the path a fix round's plan is snapshotted from. A fix plan the run's tree has no place for, one
// written outside the repository (run 69a69bfc's lead had one refused), is copied beside the run's plan as
// <plan>-fix-<round>.md, the failed round's number, so it never takes another doc's name and a resubmit of the same
// round replaces its own copy. runPlan is the dag's repo-relative plan; with none, there is nothing to put it beside,
// and SnapshotDocs refuses it as before.
func FixPlanInTree(ctx context.Context, landTree, runPlan string, round int, fixPlan string) (string, error) {
	if runPlan == "" || filepath.IsAbs(runPlan) {
		return fixPlan, nil
	}
	if _, err := treeTarget(ctx, landTree, fixPlan); err == nil {
		return fixPlan, nil
	}
	ext := filepath.Ext(runPlan)
	target := filepath.Join(landTree, filepath.FromSlash(fmt.Sprintf("%s-fix-%d%s", strings.TrimSuffix(runPlan, ext), round, ext)))
	data, err := os.ReadFile(fixPlan)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(target, data, 0o644); err != nil {
		return "", err
	}
	return target, nil
}

// DocPaths returns the repo-relative paths SnapshotDocs would give paths, committing and copying nothing. An empty
// path gives an empty one.
func DocPaths(ctx context.Context, landTree string, paths ...string) ([]string, error) {
	rels := make([]string, len(paths))
	for i, p := range paths {
		if p == "" {
			continue
		}
		target, err := treeTarget(ctx, landTree, p)
		if err != nil {
			return nil, err
		}
		if rels[i], err = treeRel(landTree, target); err != nil {
			return nil, err
		}
	}
	return rels, nil
}

// treeRel is target's path relative to tree, in slash form.
func treeRel(tree, target string) (string, error) {
	rel, err := filepath.Rel(tree, target)
	if err != nil {
		return "", err
	}
	return filepath.ToSlash(rel), nil
}

// treeTarget is where path belongs in tree: path itself when it is inside, else the same repo-relative
// path in tree. A path from another repository has no place there.
func treeTarget(ctx context.Context, tree, path string) (string, error) {
	if rel, err := filepath.Rel(tree, path); err == nil && filepath.IsLocal(rel) {
		return path, nil
	}
	dir := filepath.Dir(path)
	top, err := git(ctx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return "", fmt.Errorf("%s cannot be placed in the run's tree: write it inside the repository, such as in the run's worktree: %w", path, err)
	}
	src, err := git(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return "", err
	}
	dst, err := git(ctx, tree, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return "", err
	}
	if filepath.Clean(src) != filepath.Clean(dst) {
		return "", fmt.Errorf("%s is not in the repository %s belongs to", path, tree)
	}
	rel, err := filepath.Rel(filepath.FromSlash(top), path)
	if err != nil || !filepath.IsLocal(rel) {
		// git names its root by the real path, so a path reached through a symlink or a junction is not under it by
		// name: git's own prefix for the folder says where it is in the repository
		prefix, perr := git(ctx, dir, "rev-parse", "--show-prefix")
		rel = filepath.Join(filepath.FromSlash(prefix), filepath.Base(path))
		if perr != nil || !filepath.IsLocal(rel) {
			return "", fmt.Errorf("%s is outside its repository root %s", path, top)
		}
	}
	return filepath.Join(tree, rel), nil
}

// DocPath resolves a dag's spec or plan path for a reader working in tree. A branch-landed dag stores
// them repo-relative, committed at submit, so each reader gets the snapshot in its own tree; a
// checkout-landed dag stores them absolute, and every reader shares that one file.
func DocPath(g *waveobj.TaskGroup, tree, p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(tree, p)
}
