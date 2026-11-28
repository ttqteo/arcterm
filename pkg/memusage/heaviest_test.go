// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memusage

import "testing"

// 10 is the agent; 11 and 12 its children; 13 a grandchild under 11; 20 an unrelated process
func heaviestTable() Table {
	return NewTable(map[int32]int32{10: 1, 11: 10, 12: 10, 13: 11, 20: 1})
}

func TestHeaviestPicksTheLargestDescendant(t *testing.T) {
	foot := map[int32]uint64{10: 900, 11: 100, 12: 300, 13: 500, 20: 9000}
	pid, b, ok := Heaviest(heaviestTable(), 10, func(p int32) (uint64, bool) { v, ok := foot[p]; return v, ok })
	if !ok || pid != 13 || b != 500 {
		t.Fatalf("got %d %d %v, want 13 500 true (the agent itself and outsiders are never picked)", pid, b, ok)
	}
}

func TestHeaviestWithNoChildren(t *testing.T) {
	if _, _, ok := Heaviest(heaviestTable(), 12, func(int32) (uint64, bool) { return 1, true }); ok {
		t.Fatal("a process with no descendants has no heaviest command")
	}
}

func TestHeaviestSkipsUnreadable(t *testing.T) {
	pid, _, ok := Heaviest(heaviestTable(), 10, func(p int32) (uint64, bool) { return 7, p == 12 })
	if !ok || pid != 12 {
		t.Fatalf("got %d %v, want 12 true", pid, ok)
	}
}

func TestIsDescendantRefuses(t *testing.T) {
	tb := heaviestTable()
	if !IsDescendant(tb, 10, 13) {
		t.Fatal("13 is under 10")
	}
	for _, pid := range []int32{10, 20, 1, 99} {
		if IsDescendant(tb, 10, pid) {
			t.Fatalf("%d must be refused: the agent itself, an outsider, a parent, or gone", pid)
		}
	}
}

// an agent block runs `$SHELL -c <cmd>`; fish and pwsh do not exec, so 30 is that shell, 31 the agent under it, and
// 32, 33 the agent's commands
func wrappedTable() Table {
	return NewTable(map[int32]int32{30: 1, 31: 30, 32: 31, 33: 32})
}

// procsOf is a fake process lookup over a fixture; a pid it does not list is a plain program
func procsOf(m map[int32]Proc) func(int32) Proc {
	return func(p int32) Proc {
		if pr, ok := m[p]; ok {
			return pr
		}
		return Proc{Name: "agent"}
	}
}

func TestAgentPidSeesThroughAShellThatDidNotExec(t *testing.T) {
	tb := wrappedTable()
	agent := AgentPid(tb, 30, procsOf(map[int32]Proc{30: {Name: "fish"}}))
	if agent != 31 {
		t.Fatalf("AgentPid = %d, want 31: the shell's one child is the agent", agent)
	}
	foot := map[int32]uint64{31: 9000, 32: 100, 33: 500}
	pid, _, ok := Heaviest(tb, agent, func(p int32) (uint64, bool) { v, ok := foot[p]; return v, ok })
	if !ok || pid != 33 {
		t.Fatalf("got %d %v, want 33 true: the agent itself is never offered", pid, ok)
	}
	if IsDescendant(tb, agent, 31) {
		t.Fatal("a stop on the wrapped agent itself must be refused")
	}
}

func TestAgentPidKeepsTheRoot(t *testing.T) {
	// bash and zsh exec the command, so the root is the agent
	if got := AgentPid(heaviestTable(), 10, procsOf(nil)); got != 10 {
		t.Fatalf("a root that is not a shell is the agent: got %d", got)
	}
	// a shell with two children wraps no single agent
	if got := AgentPid(heaviestTable(), 10, procsOf(map[int32]Proc{10: {Name: "bash"}})); got != 10 {
		t.Fatalf("a shell with two children stays the root: got %d", got)
	}
}

// checkWrappedAgent checks that the walk from root lands on agent, and that neither Heaviest nor a stop can reach
// the agent or any wrapper above it (the fixtures number the chain root, root+1, ..., agent)
func checkWrappedAgent(t *testing.T, tb Table, root, agent int32, procs func(int32) Proc) {
	t.Helper()
	got := AgentPid(tb, root, procs)
	if got != agent {
		t.Fatalf("AgentPid = %d, want %d", got, agent)
	}
	pid, _, ok := Heaviest(tb, got, func(int32) (uint64, bool) { return 1, true })
	if !ok {
		t.Fatal("the agent's commands have a heaviest")
	}
	for p := root; p <= agent; p++ {
		if pid == p || IsDescendant(tb, got, p) {
			t.Fatalf("%d (the agent or a wrapper above it) is offered or stoppable", p)
		}
	}
}

// Windows, npm-installed codex: cmd.exe runs the codex.cmd shim, which runs node on codex.js, which spawns the native
// codex; 33 and 34 are its commands
func TestAgentPidWalksPastACmdShimAndANodeLauncher(t *testing.T) {
	tb := NewTable(map[int32]int32{30: 1, 31: 30, 32: 31, 33: 32, 34: 32})
	procs := procsOf(map[int32]Proc{
		30: {Name: "cmd.exe", Args: []string{`C:\Windows\system32\cmd.exe`, "/d", "/s", "/c", "codex.cmd"}},
		31: {Name: "node.exe", Args: []string{`C:\Program Files\nodejs\node.exe`,
			`C:\Users\u\AppData\Roaming\npm\node_modules\@openai\codex\bin\codex.js`}},
		32: {Name: "codex.exe", Args: []string{`C:\Users\u\AppData\Roaming\npm\node_modules\@openai\codex\vendor\x86_64-pc-windows-msvc\codex\codex.exe`}},
		33: {Name: "pwsh.exe"},
	})
	checkWrappedAgent(t, tb, 30, 32, procs)
}

// Unix: sh runs npx, which runs the package bin through another sh, a node launcher, and the native binary named
// after it with its target triple
func TestAgentPidWalksPastNpxAndShells(t *testing.T) {
	tb := NewTable(map[int32]int32{40: 1, 41: 40, 42: 41, 43: 42, 44: 43, 45: 44, 46: 44})
	procs := procsOf(map[int32]Proc{
		40: {Name: "sh", Args: []string{"/bin/sh", "-c", "npx codex"}},
		41: {Name: "node", Args: []string{"node", "--no-warnings", "/usr/lib/node_modules/npm/bin/npx-cli.js", "codex"}},
		42: {Name: "sh", Args: []string{"sh", "-c", "codex"}},
		43: {Name: "node", Args: []string{"node", "/home/u/.npm/_npx/1/node_modules/.bin/codex"}},
		44: {Name: "codex-x86_64-unknown-linux-musl"},
		45: {Name: "bash"},
	})
	checkWrappedAgent(t, tb, 40, 44, procs)
}

// a node agent (npm-installed claude runs cli.js in node) is the agent itself, even while it has one command running
func TestAgentPidStopsAtANodeAgent(t *testing.T) {
	tb := NewTable(map[int32]int32{50: 1, 51: 50, 52: 51, 53: 52})
	procs := procsOf(map[int32]Proc{
		50: {Name: "fish"},
		51: {Name: "node", Args: []string{"node", "/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js"}},
		52: {Name: "bash", Args: []string{"bash", "-c", "go test ./..."}},
		53: {Name: "go"},
	})
	if got := AgentPid(tb, 50, procs); got != 51 {
		t.Fatalf("AgentPid = %d, want 51: node running cli.js is the agent, its bash a command", got)
	}
}

// a chain of wrappers longer than the bound stops at the bound
func TestAgentPidWalkIsBounded(t *testing.T) {
	parents := map[int32]int32{100: 1}
	for p := int32(101); p < 130; p++ {
		parents[p] = p - 1
	}
	got := AgentPid(NewTable(parents), 100, func(int32) Proc { return Proc{Name: "sh"} })
	if got != 100+maxWrapperDepth {
		t.Fatalf("AgentPid = %d, want %d: the walk takes at most %d steps", got, 100+maxWrapperDepth, maxWrapperDepth)
	}
}

func TestShortCommand(t *testing.T) {
	cases := []struct {
		args []string
		want string
	}{
		{[]string{"/usr/local/go/bin/go", "test", "./pkg/orchestrate"}, "go test ./pkg/orchestrate"},
		{[]string{`C:\Program Files\nodejs\node.exe`, "vite"}, "node.exe vite"},
		{nil, ""},
	}
	for _, c := range cases {
		if got := ShortCommand(c.args); got != c.want {
			t.Errorf("ShortCommand(%q) = %q, want %q", c.args, got, c.want)
		}
	}
	long := ShortCommand([]string{"node", "a-very-long-script-name-that-goes-on-and-on-and-on-and-on.js", "--flag"})
	if r := []rune(long); len(r) != 60 || r[59] != '…' {
		t.Fatalf("a long command is cut to 60 runes ending in …: %q (%d)", long, len(r))
	}
}
