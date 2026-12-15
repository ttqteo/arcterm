// pkg/verifyruns/gitchanges.go
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package verifyruns

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
)

// gitBudget bounds all the git calls of one read of an agent's changes.
const gitBudget = 20 * time.Second

// gitOut runs a read through gitexec.Output, so the Verify reads of several agents in one checkout share their git
// runs.
func gitOut(ctx context.Context, dir string, args ...string) (string, error) {
	out, err := gitexec.Output(ctx, append([]string{"-c", "core.quotePath=false", "-C", dir}, args...)...)
	if err != nil {
		return "", fmt.Errorf("git %s: %w", strings.Join(args, " "), err)
	}
	return out, nil
}

// ErrNotRepo is RepoRoot's answer for a cwd git finds no repo in: nothing there opted in to Verify.
var ErrNotRepo = errors.New("not a git repository")

// gitExitFatal is the status git exits with when it dies on a fatal error: outside a repo, in a folder that is gone,
// in a repo it will not trust. Unlike its message, the status does not change with the locale.
const gitExitFatal = 128

// gitSaysNotRepo says whether err is git's own answer that it found no repo: its fatal exit, under a context still
// live. A run cut by the deadline (a timeout under load), a kill (exit 1 on Windows) or a git that did not start is
// no answer.
func gitSaysNotRepo(ctx context.Context, err error) bool {
	var ee *exec.ExitError
	return err != nil && ctx.Err() == nil && errors.As(err, &ee) && ee.ExitCode() == gitExitFatal
}

// RepoRoot is the top of the checkout holding cwd. Outside a repo it errors with ErrNotRepo; any other error is a
// read that failed, and says nothing about cwd.
func RepoRoot(ctx context.Context, cwd string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, gitBudget)
	defer cancel()
	out, err := gitOut(ctx, cwd, "rev-parse", "--show-toplevel")
	if gitSaysNotRepo(ctx, err) {
		return "", fmt.Errorf("%w: %s (%w)", ErrNotRepo, cwd, err)
	}
	if err != nil {
		return "", err
	}
	root := strings.TrimSpace(out)
	if root == "" {
		return "", fmt.Errorf("git rev-parse --show-toplevel: no output")
	}
	return filepath.FromSlash(root), nil
}

// WatchedChanges lists the files matching cfg.Watch that differ from where the agent's branch started, each with
// the time it last changed (ms), in the checkout holding cwd: the files `git status` lists (staged, unstaged and
// untracked, each file of a new folder on its own), and, when the branch is not the default branch, the files it
// changed since it left the default branch (`git diff --name-only <merge-base>..HEAD`). On the default branch
// itself only the uncommitted ones count. It also returns the branch ("" on a detached HEAD) and the default
// branch, with an "origin/" prefix removed. A nil cfg, or one with no watch list, finds no changes.
func WatchedChanges(ctx context.Context, cwd string, cfg *Config) (changes []Change, branch, defaultBranch string, err error) {
	root, err := RepoRoot(ctx, cwd)
	if err != nil {
		return nil, "", "", err
	}
	return watchedChanges(ctx, root, cfg)
}

func watchedChanges(ctx context.Context, root string, cfg *Config) ([]Change, string, string, error) {
	ctx, cancel := context.WithTimeout(ctx, gitBudget)
	defer cancel()

	branch, _ := gitinfo.CurrentBranch(ctx, root) // "" on a detached HEAD or a repo with no commits
	defaultBranch, mergeBase, err := gitinfo.BranchBase(ctx, root)
	if err != nil {
		return nil, "", "", err
	}
	defaultBranch = strings.TrimPrefix(defaultBranch, "origin/")
	if cfg == nil || len(cfg.Watch) == 0 {
		return nil, branch, defaultBranch, nil
	}

	var listed []string
	// --no-renames: a rename reads as its new file and the deletion of the old one, both of them changes
	status, err := gitOut(ctx, root, "status", "--porcelain", "-z", "--untracked-files=all", "--no-renames")
	if err != nil {
		return nil, "", "", err
	}
	for rec := range strings.SplitSeq(status, "\x00") {
		if len(rec) > 3 { // "XY path"
			listed = append(listed, rec[3:])
		}
	}
	if defaultBranch != "" && mergeBase != "" && branch != defaultBranch {
		diff, err := gitOut(ctx, root, "diff", "--name-only", "-z", "--no-renames", mergeBase+"..HEAD")
		if err != nil {
			return nil, "", "", err
		}
		for p := range strings.SplitSeq(diff, "\x00") {
			if p != "" {
				listed = append(listed, p)
			}
		}
	}

	seen := map[string]bool{}
	var changes []Change
	for _, p := range listed {
		p = filepath.ToSlash(p)
		if seen[p] || !cfg.Watches(p) {
			continue
		}
		seen[p] = true
		changes = append(changes, Change{Path: p, Mtime: changeTime(root, p)})
	}
	sort.Slice(changes, func(i, j int) bool {
		if changes[i].Mtime != changes[j].Mtime {
			return changes[i].Mtime > changes[j].Mtime
		}
		return changes[i].Path < changes[j].Path
	})
	return changes, branch, defaultBranch, nil
}

// changeTime is when a changed file last changed (ms). A file that is gone has no time of its own; the nearest
// folder above it that still exists has the time its entry was removed (or something later), and, unlike "now",
// it does not move between reads: a branch that deleted a watched file would otherwise make every run out of date.
func changeTime(root, rel string) int64 {
	full := filepath.Join(root, filepath.FromSlash(rel))
	if info, err := os.Stat(full); err == nil {
		return info.ModTime().UnixMilli()
	}
	for dir := filepath.Dir(full); ; dir = filepath.Dir(dir) {
		if info, err := os.Stat(dir); err == nil {
			return info.ModTime().UnixMilli()
		}
		if dir == root || filepath.Dir(dir) == dir {
			break
		}
	}
	return time.Now().UnixMilli()
}
