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

// piToolLimits are pi's flags that narrow the tools a session may call (pi 0.73.1 dist/cli/args.js): a pi launched with
// one does not run every tool unasked, and how far it was narrowed is not arcterm's to judge.
var piToolLimits = []string{"--tools", "-t", "--no-tools", "-nt", "--no-builtin-tools", "-nbt"}

// ParentPermission is the permission mode of an agent of harness launched with args (its block's cmd:args).
//
// claude: skip when the args hold the skip flag as an argument of their own, ask otherwise. A flag typed inside the
// goal's words is no flag.
//
// pi has no permission mode to read: it never asks before a tool runs ("No permission popups", pi's README; its CLI
// has no such flag), so a pi session is skip, the mode that matches what it does. Read as ask, a pi parent could not
// start a skip claude worker though it acts unasked itself. A pi launched with a tool-limiting flag (piToolLimits)
// reads as ask: its worker never gets more than a session that asks.
func ParentPermission(harness string, args []string) string {
	if harness == "pi" {
		if slices.ContainsFunc(args, func(a string) bool { return slices.Contains(piToolLimits, a) }) {
			return PermAsk
		}
		return PermSkip
	}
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
