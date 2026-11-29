// pkg/verifyruns/gate.go
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package verifyruns

import (
	"regexp"
	"strings"
)

var leadingStepNumber = regexp.MustCompile(`^\s*(\d+)\.`)

// The kinds of merge the arc mod finds in a shell command (claude/arc-mod/hooks/verifygate-core.ts).
const (
	// MergeLocal is `git merge`: it merges into the branch the checkout is on.
	MergeLocal = "merge"
	// MergePull is `git pull <remote> <ref>...`: it merges the named refs into the checkout's branch.
	MergePull = "pull"
	// MergePR is `gh pr merge`: GitHub merges the pull request into its base, whatever the checkout is on. The base is
	// taken to be the default branch: reading the real one would mean a call to GitHub.
	MergePR = "pr"
)

// Gate decides whether a merge should ask the person first: only one into the project's default branch, while the
// agent's Verify is red or amber. kind is one of the Merge kinds ("" for a command that merges nothing); refs are
// what a pull names. A `git merge` or `git pull` counts when the checkout is on the default branch, and a pull only
// when it names a ref other than the default branch: `git pull` and `git pull origin main` bring main up to date, they
// bring nothing into it. A `gh pr merge` always counts. Derive has already left skipped rows (and a skipped not-run
// warning) out of the verdict, so a skip never asks. The reason names each thing that is wrong:
//
//	Verify: chat-council-card failed steps 7, 8, 9; rail-council-tab has no result. Merge anyway?
func Gate(st State, branch, defaultBranch, kind string, refs []string) (ask bool, reason string) {
	if !intoDefault(branch, defaultBranch, kind, refs) {
		return false, ""
	}
	if st.Verdict != VerdictRed && st.Verdict != VerdictAmber {
		return false, ""
	}
	var parts []string
	for _, row := range st.Rows {
		switch row.State {
		case StateFailed:
			parts = append(parts, row.Scenario+" "+failedSteps(row.Failed))
		case StateNoResult:
			parts = append(parts, row.Scenario+" has no result")
		case StateOutOfDate:
			parts = append(parts, row.Scenario+" passed before "+row.ChangedFile+" changed")
		}
	}
	if st.NotRun && !st.NotRunSkipped {
		parts = append(parts, "UI files changed and no scenario ran")
	}
	if len(parts) == 0 {
		return false, ""
	}
	return true, "Verify: " + strings.Join(parts, "; ") + ". Merge anyway?"
}

func intoDefault(branch, defaultBranch, kind string, refs []string) bool {
	if kind == MergePR {
		return true
	}
	if kind != MergeLocal && kind != MergePull {
		return false
	}
	if branch == "" || defaultBranch == "" || branch != defaultBranch {
		return false
	}
	if kind == MergeLocal {
		return true
	}
	for _, ref := range refs {
		if name := pulledBranch(ref); name != "" && name != defaultBranch {
			return true
		}
	}
	return false
}

// pulledBranch is the branch a pull refspec fetches: `+refs/heads/x:y` reads x. Empty for HEAD and an empty source.
func pulledBranch(refspec string) string {
	src, _, _ := strings.Cut(strings.TrimPrefix(refspec, "+"), ":")
	src = strings.TrimPrefix(src, "refs/heads/")
	if src == "HEAD" {
		return ""
	}
	return src
}

// failedSteps words a failed row: the leading `N.` of each failed step text, e.g. "failed steps 7, 8, 9". A
// step with no number is left out of the list; none numbered at all reads just "failed".
func failedSteps(failed []string) string {
	var nums []string
	for _, text := range failed {
		if m := leadingStepNumber.FindStringSubmatch(text); m != nil {
			nums = append(nums, m[1])
		}
	}
	switch len(nums) {
	case 0:
		return "failed"
	case 1:
		return "failed step " + nums[0]
	}
	return "failed steps " + strings.Join(nums, ", ")
}
