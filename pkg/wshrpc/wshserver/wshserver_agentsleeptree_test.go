// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/memusage"
)

// treeFixture is one block's process tree for agentTreeOf: each pid's parent, what AgentPid reads of it, its CPU
// time and its footprint.
type treeFixture struct {
	parent map[int32]int32
	procs  map[int32]memusage.Proc
	cpu    map[int32]float64
	bytes  map[int32]uint64
}

func (f treeFixture) measure(root int32) agentTree {
	return agentTreeOf(memusage.NewTable(f.parent), root,
		func(pid int32) memusage.Proc { return f.procs[pid] },
		func(pid int32) (float64, bool) { v, ok := f.cpu[pid]; return v, ok },
		func(pid int32) (uint64, bool) { v, ok := f.bytes[pid]; return v, ok },
	)
}

// npm-installed codex under pwsh: the shell, then codex.js's node launcher, then the native binary, which runs a
// command. The native binary is the agent: its own CPU is not a command's, and its RAM is what the agent holds.
// Stepping past the one shell only, the launcher counted as the agent (the chunk this fixes).
func TestAgentTreeOfWalksPastNpmCodexLauncher(t *testing.T) {
	f := treeFixture{
		parent: map[int32]int32{10: 1, 11: 10, 12: 11, 13: 12},
		procs: map[int32]memusage.Proc{
			10: {Name: "pwsh.exe", Args: []string{"pwsh", "-c", "codex"}},
			11: {Name: "node.exe", Args: []string{"node", `C:\npm\node_modules\@openai\codex\bin\codex.js`}},
			12: {Name: "codex-x86_64-pc-windows-msvc.exe", Args: []string{"codex-x86_64-pc-windows-msvc.exe"}},
			13: {Name: "git.exe", Args: []string{"git", "status"}},
		},
		cpu:   map[int32]float64{10: 5, 11: 20, 12: 900, 13: 40},
		bytes: map[int32]uint64{11: 60 * mib, 12: 400 * mib},
	}
	got := f.measure(10)
	if got.wholeMs != 965 {
		t.Errorf("wholeMs = %v, want 965 (every process in the tree)", got.wholeMs)
	}
	if got.commandsMs != 40 {
		t.Errorf("commandsMs = %v, want 40 (git only: the native binary is the agent, the wrappers sit above it)", got.commandsMs)
	}
	if got.agentBytes != 400*mib {
		t.Errorf("agentBytes = %d MiB, want 400 (the native binary's, not the launcher's)", got.agentBytes/mib)
	}
}

// claude's node runs cli.js, which is the agent itself: the walk stops at it, under a shell or as the root (bash
// exec'd it), and its children are the commands.
func TestAgentTreeOfStopsAtClaude(t *testing.T) {
	claude := memusage.Proc{Name: "node", Args: []string{"node", "/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js"}}
	for _, tc := range []struct {
		name string
		f    treeFixture
		root int32
	}{
		{"under fish", treeFixture{
			parent: map[int32]int32{10: 1, 11: 10, 12: 11},
			procs:  map[int32]memusage.Proc{10: {Name: "fish"}, 11: claude, 12: {Name: "npm", Args: []string{"npm", "test"}}},
			cpu:    map[int32]float64{10: 5, 11: 300, 12: 70},
			bytes:  map[int32]uint64{10: 8 * mib, 11: 250 * mib},
		}, 10},
		{"as the root", treeFixture{
			parent: map[int32]int32{11: 1, 12: 11},
			procs:  map[int32]memusage.Proc{11: claude, 12: {Name: "npm", Args: []string{"npm", "test"}}},
			cpu:    map[int32]float64{11: 300, 12: 70},
			bytes:  map[int32]uint64{11: 250 * mib},
		}, 11},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := tc.f.measure(tc.root)
			if got.commandsMs != 70 || got.agentBytes != 250*mib {
				t.Errorf("commandsMs = %v, agentBytes = %d MiB; want 70 and 250 (claude is the agent)", got.commandsMs, got.agentBytes/mib)
			}
		})
	}
}

// two children under the shell: nothing says which is the agent, so the shell stays it, as AgentPid leaves it, and
// both children count as commands. A process whose CPU cannot be read counts nowhere.
func TestAgentTreeOfShellWithTwoChildren(t *testing.T) {
	f := treeFixture{
		parent: map[int32]int32{10: 1, 11: 10, 12: 10},
		procs:  map[int32]memusage.Proc{10: {Name: "bash"}, 11: {Name: "node"}, 12: {Name: "tail"}},
		cpu:    map[int32]float64{10: 5, 11: 30},
		bytes:  map[int32]uint64{10: 4 * mib},
	}
	got := f.measure(10)
	if got.wholeMs != 35 || got.commandsMs != 30 || got.agentBytes != 4*mib {
		t.Errorf("got whole %v, commands %v, agent %d MiB; want 35, 30, 4", got.wholeMs, got.commandsMs, got.agentBytes/mib)
	}
}
