// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentobserve

import (
	"os"
	"testing"
)

func TestNestedIn(t *testing.T) {
	sh := procLink{name: "sh"}
	zsh := procLink{name: "zsh"}
	wavesrv := procLink{name: "wavesrv.arm64"}
	agent := procLink{name: "claude", cmdline: "claude --resume b15a588a-543e-41ed-bc1b-5190879e814b"}
	printMode := procLink{name: "claude", cmdline: "claude -p --model claude-haiku-5-5 say ok"}
	ptyHost := procLink{name: "claude", cmdline: `claude --bg-pty-host "\\.\pipe\claude-pty-abc123"`}
	daemon := procLink{name: "claude", cmdline: "claude daemon run"}
	hosted := procLink{name: "claude", cmdline: "claude --session-id 11111111-2222-3333-4444-555555555555"}

	for name, tc := range map[string]struct {
		chain []procLink
		want  bool
	}{
		"the agent's own hook":                           {[]procLink{sh, agent, wavesrv}, false},
		"a claude -p the agent's Bash tool ran":          {[]procLink{sh, printMode, zsh, agent, wavesrv}, true},
		"an interactive claude inside an agent":          {[]procLink{agent, zsh, agent, wavesrv}, true},
		"a session the daemon hosts":                     {[]procLink{sh, hosted, ptyHost, daemon}, false},
		"hosted straight under the daemon":               {[]procLink{sh, hosted, daemon}, false},
		"a claude -p inside a hosted session":            {[]procLink{sh, printMode, zsh, hosted, ptyHost, daemon}, true},
		"the Mac's native install, named by its version": {[]procLink{sh, {name: "2.1.322", cmdline: "claude -p hi"}, zsh, {name: "2.1.322", cmdline: "claude --resume b15a588a"}, wavesrv}, true},
		"its own hook under the native install":          {[]procLink{sh, {name: "2.1.322", cmdline: "claude --resume b15a588a"}, wavesrv}, false},
		"a claude run by its full path":                  {[]procLink{sh, {name: "2.1.322", cmdline: "/Users/me/.local/bin/claude -p hi"}, zsh, agent}, true},
		"Windows names":                                  {[]procLink{{name: "cmd.exe"}, {name: "claude.exe", cmdline: "claude.exe -p hi"}, {name: "pwsh.exe"}, {name: "CLAUDE.EXE", cmdline: "claude.exe"}}, true},
		"no claude at all":                               {[]procLink{sh, zsh, wavesrv}, false},
		"an empty chain":                                 {nil, false},
	} {
		if got := nestedIn(tc.chain); got != tc.want {
			t.Errorf("%s: nestedIn = %v, want %v", name, got, tc.want)
		}
	}
}

func TestNestedSessionPrintMode(t *testing.T) {
	sh := procLink{name: "sh"}
	agent := procLink{name: "claude.exe", cmdline: "claude --resume b15a588a-543e-41ed-bc1b-5190879e814b"}
	// what a Git Bash pipeline leaves on Windows: the nested claude, then the fork stub that already exited
	broken := []procLink{sh, {name: "claude.exe", cmdline: "claude -p hi"}, {name: "timeout.exe"}, {name: "timeout.exe"}}
	walked := 0
	walk := func(chain []procLink, gone bool) func() ([]procLink, bool) {
		return func() ([]procLink, bool) {
			walked++
			return chain, gone
		}
	}
	if !nestedSession("sdk-cli", "", walk(broken, true)) {
		t.Error("a print-mode claude whose chain ends at a gone stub is not the block's agent")
	}
	if walked != 0 {
		t.Error("print mode decides it without walking the process tree")
	}
	if nestedSession("cli", "", walk(broken, true)) {
		t.Error("an interactive claude whose chain shows no outer claude stays the agent")
	}
	if nestedSession("cli", "", walk([]procLink{sh, agent}, false)) {
		t.Error("the agent's own hook is not nested")
	}
	if !nestedSession("", "", walk([]procLink{sh, {name: "claude.exe", cmdline: "claude"}, {name: "bash.exe"}, agent}, false)) {
		t.Error("with no entrypoint the walk still decides")
	}
}

// An interactive claude an agent opens through a Git Bash pipe or `timeout`: the chain ends on a stub that already
// exited, so no outer claude shows. Only CLAUDE_CODE_EXECPATH, which Claude Code exports to the commands its tools
// run and not to its own hooks, says the session was started from inside another claude's tool shell.
func TestNestedSessionBrokenChain(t *testing.T) {
	const execPath = `C:\Users\me\.local\bin\claude.exe`
	bash := procLink{name: "bash.exe"}
	claude := procLink{name: "claude.exe", cmdline: "claude"}
	stub := procLink{name: "timeout.exe"}
	wavesrv := procLink{name: "wavesrv.x64.exe"}
	agent := procLink{name: "claude.exe", cmdline: "claude --resume b15a588a-543e-41ed-bc1b-5190879e814b"}
	ptyHost := procLink{name: "claude.exe", cmdline: `claude --bg-pty-host "\\.\pipe\claude-pty-abc123"`}
	daemon := procLink{name: "claude.exe", cmdline: "claude daemon run"}
	hosted := procLink{name: "claude.exe", cmdline: "claude --session-id 11111111-2222-3333-4444-555555555555"}
	broken := []procLink{bash, claude, stub, stub}

	walked := 0
	walk := func(chain []procLink, gone bool) func() ([]procLink, bool) {
		return func() ([]procLink, bool) {
			walked++
			return chain, gone
		}
	}
	for name, tc := range map[string]struct {
		entrypoint, execPath string
		chain                []procLink
		gone                 bool
		want                 bool
	}{
		"EXECPATH set, the chain ends on a gone stub":        {"cli", execPath, broken, true, true},
		"no entrypoint exported, the same chain":             {"", execPath, broken, true, true},
		"no EXECPATH, the same chain":                        {"cli", "", broken, true, false},
		"wavesrv in the chain":                               {"cli", execPath, []procLink{bash, claude, wavesrv, stub}, true, false},
		"WAVESRV in capitals, as a Windows name may read":    {"cli", execPath, []procLink{bash, claude, {name: "WAVESRV.X64.EXE"}}, true, false},
		"the chain ends at pid 1 or the depth limit":         {"cli", execPath, broken, false, false},
		"a second claude above the stub":                     {"cli", execPath, []procLink{bash, claude, stub, agent}, true, true},
		"a second claude, no EXECPATH":                       {"cli", "", []procLink{bash, claude, stub, agent}, false, true},
		"hosted by the daemon, chain ends on a gone pid":     {"cli", execPath, []procLink{bash, hosted, ptyHost, daemon}, true, false},
		"hosted straight under the daemon, a gone end":       {"cli", execPath, []procLink{bash, hosted, daemon}, true, false},
		"a print-mode claude decides without the chain":      {"sdk-cli", "", broken, true, true},
		"a print-mode claude with every condition failing":   {"sdk-cli", "", []procLink{bash, claude, wavesrv}, false, true},
		"the agent's own hook, EXECPATH exported to hooks":   {"cli", execPath, []procLink{bash, agent, wavesrv}, false, false},
		"the agent's own hook, its chain ends on a gone pid": {"cli", execPath, []procLink{bash, agent, wavesrv, {name: "wave-tauri.exe"}}, true, false},
	} {
		walked = 0
		if got := nestedSession(tc.entrypoint, tc.execPath, walk(tc.chain, tc.gone)); got != tc.want {
			t.Errorf("%s: nestedSession = %v, want %v", name, got, tc.want)
		}
		if tc.entrypoint == "sdk-cli" && walked != 0 {
			t.Errorf("%s: print mode walked the process tree", name)
		}
	}
}

func TestAncestorsOfAGonePid(t *testing.T) {
	// a process gone before the walk reads it ends the chain instead of failing, and the walk says it ended there
	chain, gone := ancestors(int32(1<<30), 3)
	if len(chain) != 0 {
		t.Fatalf("a pid that does not exist gave %v", chain)
	}
	if !gone {
		t.Error("a walk that ended on a pid that does not exist reports it")
	}
}

func TestAncestorsStoppedByTheDepthLimit(t *testing.T) {
	// the walk stops after one link while the process above it is still there: that is not a gone end
	chain, gone := ancestors(int32(os.Getpid()), 1)
	if len(chain) != 1 {
		t.Fatalf("a limit of 1 gave %v", chain)
	}
	if gone {
		t.Error("stopping at the depth limit is not ending on a gone pid")
	}
}
