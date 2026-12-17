// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitinfo

import (
	"context"
	"errors"
	"fmt"
	"path"
	"strings"
	"sync"
	"time"
)

// A branch off an old base changes thousands of files: listing them takes git 0.3 s and counting their lines 4 s, or 9 s
// and up to 52 s from a cold hard disk (15,435 files, 2026-12-17). So the rail reads the list alone (GetChangesList) and the
// counts here, with a budget of their own. The rail asks again at each turn's end and each time the window comes back;
// the committed part, ref..HEAD, never changes, so the last one is kept per folder and only files with uncommitted
// changes are counted again.

const (
	branchListTimeout  = 30 * time.Second
	branchCountTimeout = 2 * time.Minute
)

// the paths one overlay read takes: Windows caps a command line at 32,767 characters
const maxOverlayArgBytes = 16 * 1024

type branchCount struct{ ref, head, numstat string }

// one entry per folder: the numstat of a large branch is over 1 MB, and the one before HEAD moved is never asked again
var branchCounts = struct {
	sync.Mutex
	m map[string]branchCount
}{m: map[string]branchCount{}}

func committedNumstat(ctx context.Context, cwd, ref, head string) (string, error) {
	branchCounts.Lock()
	kept, ok := branchCounts.m[cwd]
	branchCounts.Unlock()
	if ok && kept.ref == ref && kept.head == head {
		return kept.numstat, nil
	}
	out, err := countRead(ctx, cwd, "diff", "--numstat", "-M", "--relative", ref+".."+head)
	if err != nil {
		return "", err
	}
	branchCounts.Lock()
	branchCounts.m[cwd] = branchCount{ref: ref, head: head, numstat: out}
	branchCounts.Unlock()
	return out, nil
}

func countRead(ctx context.Context, cwd string, args ...string) (string, error) {
	out, err := run(ctx, cwd, args...)
	if err != nil {
		if ctx.Err() != nil {
			return "", fmt.Errorf("git: %w", ctx.Err())
		}
		return "", errors.New(describeGitError(args, err))
	}
	return out, nil
}

// BranchNumstat is the numstat of the working tree against ref (a full commit id, the branch's merge base), untracked
// files included: the counts of the list GetChangesList reads. A path may have two rows, of which the later stands.
func BranchNumstat(ctx context.Context, cwd, ref string) (string, error) {
	if !fullCommitID.MatchString(ref) {
		return "", fmt.Errorf("counting a branch's lines needs a full commit id, not %q", ref)
	}
	ctx, cancel := context.WithTimeout(ctx, branchCountTimeout)
	defer cancel()
	facts := readRepoFacts(ctx, cwd)
	if !facts.isRepo || facts.head == "" {
		if err := ctx.Err(); err != nil {
			return "", fmt.Errorf("git: %w", err)
		}
		return "", errors.New("not a git repository with commits")
	}
	statusZ, err := countRead(ctx, cwd, "--no-optional-locks", "status", "--porcelain=v1", "-z", "-uall", "--", ".")
	if err != nil {
		return "", err
	}
	statusZ = stripPrefixZ(statusZ, facts.prefix)
	numstat, err := committedNumstat(ctx, cwd, ref, facts.head)
	if err != nil {
		return "", err
	}
	if dirty := trackedPathsZ(statusZ); len(dirty) > 0 {
		args := []string{"diff-index", "--numstat", "-M", "--relative", ref}
		if overlays(numstat, dirty) {
			args = append(append([]string{"--literal-pathspecs"}, args...), "--")
			args = append(args, dirty...)
		} else {
			numstat = ""
		}
		rows, err := countRead(ctx, cwd, args...)
		if err != nil {
			return "", err
		}
		numstat += rows
	}
	return numstat + untrackedNumstat(ctx, cwd, untrackedEntriesZ(statusZ)), nil
}

// trackedPathsZ lists the tracked paths of a porcelain -z status, a rename's source included.
func trackedPathsZ(statusZ string) []string {
	var out []string
	parts := strings.Split(statusZ, "\x00")
	for i := 0; i < len(parts); i++ {
		entry := parts[i]
		if len(entry) < 4 || entry[:2] == "??" {
			continue
		}
		out = append(out, entry[3:])
		if (entry[0] == 'R' || entry[0] == 'C') && i+1 < len(parts) {
			i++
			out = append(out, parts[i])
		}
	}
	return out
}

// overlays reports whether the dirty paths can be counted alone over the committed rows. Not when they overflow a
// command line, and not when one may be an end of a committed rename: counted without its other end it reads as a
// whole new file.
func overlays(committed string, dirty []string) bool {
	size := 0
	names := make([]string, 0, len(dirty))
	for _, p := range dirty {
		size += len(p) + 3
		names = append(names, path.Base(p))
	}
	if size > maxOverlayArgBytes {
		return false
	}
	for _, line := range strings.Split(committed, "\n") {
		if !strings.Contains(line, " => ") {
			continue
		}
		for _, name := range names {
			if strings.Contains(line, name) {
				return false
			}
		}
	}
	return true
}
