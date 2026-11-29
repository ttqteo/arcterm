//go:build darwin

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package resmon

import (
	"os/exec"
	"testing"
	"time"
)

// claude code on a Mac runs a Bash-tool command as `zsh -c <script>`, the script holding `eval '<command>' < /dev/null`
// with spaces in it: the task is found by the command, read from the shell's real argv
func TestTaskOfDarwin(t *testing.T) {
	script := `true && eval 'sleep 5 && echo done' < /dev/null && pwd -P`
	cmd := exec.Command("/bin/sh", "-c", script)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	pid := cmd.Process.Pid
	var child proc
	deadline := time.Now().Add(3 * time.Second)
	for {
		table, err := readTable()
		if err != nil {
			t.Fatal(err)
		}
		if p, ok := table[pid]; ok {
			child = p
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("pid %d never showed in the table", pid)
		}
		time.Sleep(50 * time.Millisecond)
	}
	child.Command = readCmdline(pid)
	parent := proc{Pid: child.Ppid, Name: "claude"}
	_, command, ok := taskOf(child, parent)
	if !ok || command != "sleep 5 && echo done" {
		t.Fatalf("taskOf = %q, %v; want the eval'd command", command, ok)
	}
	if _, _, ok := taskOf(child, proc{Pid: child.Ppid, Name: "node"}); ok {
		t.Fatal("a child of a process that is not claude is no task")
	}
}

func TestIsClaudeImage(t *testing.T) {
	for name, want := range map[string]bool{"claude": true, "claude.exe": true, "CLAUDE.EXE": true, "node": false, "claude-code": false} {
		if got := isClaudeImage(name); got != want {
			t.Errorf("isClaudeImage(%q) = %v, want %v", name, got, want)
		}
	}
}
