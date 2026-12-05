// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"fmt"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/memgate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// the marks that say an agent is one a run started. The literals are the ones the run code writes (the tab's
// jarvis:runoref in wstore, the block's agent:runid in jarvis.SpawnRunWorker, ARC_RUN_AGENT in jarvis.RunAgentEnv);
// this package cannot import them, since jarvis imports it.
const (
	runTabMark   = "jarvis:runoref"
	runBlockMark = "agent:runid"
	runEnvMark   = "ARC_RUN_AGENT"
	skipFlag     = "--dangerously-skip-permissions"
)

// RunAgentRefusal is what a lead, a run worker, a reviewer or a stage session is told when it tries to start a worker.
const RunAgentRefusal = "an agent of a run cannot start a worker: the engine merges and deletes a run's tree, so a worker " +
	"there would edit outside review and landing. A run delegates through its plan: put the work in the plan as a task"

// IsRunAgent says the agent whose tab and block meta are given is one a run started: its tab names the run, its block
// carries the run's id, or its environment marks it. Any one of the three is enough.
func IsRunAgent(tabMeta, blockMeta waveobj.MetaMapType) bool {
	return tabMeta.GetString(runTabMark, "") != "" ||
		blockMeta.GetString(runBlockMark, "") != "" ||
		blockMeta.GetStringMap(waveobj.MetaKey_CmdEnv, false)[runEnvMark] != ""
}

// ParentPermission is the permission mode of an agent launched with args (its block's cmd:args): skip when they hold the
// skip flag as an argument of their own, ask otherwise. A flag typed inside the goal's words is no flag.
func ParentPermission(args []string) string {
	if slices.Contains(args, skipFlag) {
		return PermSkip
	}
	return PermAsk
}

// ModelOf is the model an agent launched with args names, "" when none: the value after --model, or after --model=. The
// last one wins, as it does for the harness.
func ModelOf(args []string) string {
	model := ""
	for i, a := range args {
		switch {
		case a == "--model" && i+1 < len(args):
			model = args[i+1]
		case strings.HasPrefix(a, "--model="):
			model = strings.TrimPrefix(a, "--model=")
		}
	}
	return model
}

// FreeWorktreeBranch is the branch a worker started with --worktree works on: worker/<parent's first 8 characters>-<n>
// for the first n from 1 that taken does not report. taken says a branch or its worktree directory exists.
func FreeWorktreeBranch(parentTab string, taken func(branch string) bool) string {
	prefix := "worker/" + parentTab[:min(8, len(parentTab))] + "-"
	for n := 1; ; n++ {
		if branch := fmt.Sprintf("%s%d", prefix, n); !taken(branch) {
			return branch
		}
	}
}

// MemoryRefusal is the pure memory rule of a start: "" when avail bytes of free RAM cover need (what one more claude
// session takes: the learned per-worker figure, else DefaultWorkerBytes), else the refusal the parent reads. A start
// never waits or queues for memory, so the text names both figures and what to do about it.
func MemoryRefusal(avail, need uint64) string {
	if avail >= need {
		return ""
	}
	return fmt.Sprintf("not enough free memory to start a worker: %s free, a worker needs about %s. "+
		"Close a worker you are done with (wsh agents close <tab>) or wait for memory to free up, then start it again",
		memgate.FormatGB(avail), memgate.FormatGB(need))
}
