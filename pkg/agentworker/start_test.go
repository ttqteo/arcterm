// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestMemoryRefusal(t *testing.T) {
	const gib = uint64(1) << 30
	cases := []struct {
		name        string
		avail, need uint64
		refused     bool
	}{
		{"plenty free", 8 * gib, gib, false},
		{"exactly what it needs", gib, gib, false},
		{"one byte short", gib - 1, gib, true},
		{"nothing free", 0, gib, true},
		{"a learned figure above the default", 2 * gib, 3 * gib, true},
		{"a learned figure that fits", 4 * gib, 3 * gib, false},
	}
	for _, c := range cases {
		got := MemoryRefusal(c.avail, c.need)
		if (got != "") != c.refused {
			t.Errorf("%s: MemoryRefusal(%d, %d) = %q, refused want %v", c.name, c.avail, c.need, got, c.refused)
		}
	}
}

func TestIsRunAgent(t *testing.T) {
	cases := []struct {
		name       string
		tab, block waveobj.MetaMapType
		want       bool
	}{
		{"a person's own agent", waveobj.MetaMapType{"session:agent": "claude"}, waveobj.MetaMapType{"cmd": "claude"}, false},
		{"no meta at all", nil, nil, false},
		{"a worker an agent started", waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "aaaa1111"}, waveobj.MetaMapType{"cmd": "claude"}, false},
		{"a lead or task worker's tab", waveobj.MetaMapType{"jarvis:runoref": "run:r1"}, nil, true},
		{"a block a run stamped", nil, waveobj.MetaMapType{"agent:runid": "r1"}, true},
		{"an agent whose env marks a run", nil, waveobj.MetaMapType{"cmd:env": map[string]any{"ARC_RUN_AGENT": "1"}}, true},
		{"an env without the mark", nil, waveobj.MetaMapType{"cmd:env": map[string]any{"PATH": "/bin"}}, false},
		{"a blank run oref is no run", waveobj.MetaMapType{"jarvis:runoref": ""}, nil, false},
	}
	for _, c := range cases {
		if got := IsRunAgent(c.tab, c.block); got != c.want {
			t.Errorf("%s: IsRunAgent = %v, want %v", c.name, got, c.want)
		}
	}
	if !strings.Contains(RunAgentRefusal, "plan") {
		t.Errorf("the refusal %q must say a run delegates through its plan", RunAgentRefusal)
	}
}

func TestParentPermission(t *testing.T) {
	cases := []struct {
		name    string
		harness string
		args    []string
		want    string
	}{
		{"the skip flag", "claude", []string{"--dangerously-skip-permissions", "--model", "opus", "fix it"}, PermSkip},
		{"no flag", "claude", []string{"--model", "opus"}, PermAsk},
		{"no args", "claude", nil, PermAsk},
		{"the flag is not a prompt's words", "claude", []string{"fix --dangerously-skip-permissions handling"}, PermAsk},
		{"a harness not named reads as claude", "", []string{"--dangerously-skip-permissions"}, PermSkip},
		// pi never asks before a tool runs: it is skip
		{"pi", "pi", []string{"--model", "gpt-5", "fix it"}, PermSkip},
		{"pi with no args", "pi", nil, PermSkip},
		{"pi's tools narrowed to a list", "pi", []string{"--tools", "read,grep"}, PermAsk},
		{"pi's tools narrowed, short form", "pi", []string{"-t", "read"}, PermAsk},
		{"pi with no tools", "pi", []string{"--no-tools"}, PermAsk},
		{"pi with no built-in tools", "pi", []string{"-nbt"}, PermAsk},
		{"a tool flag inside pi's goal is no flag", "pi", []string{"drop the --no-tools option"}, PermSkip},
	}
	for _, c := range cases {
		if got := ParentPermission(c.harness, c.args); got != c.want {
			t.Errorf("%s: ParentPermission(%q, %q) = %q, want %q", c.name, c.harness, c.args, got, c.want)
		}
	}
}

func TestModelOf(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want string
	}{
		{"a model flag", []string{"--dangerously-skip-permissions", "--model", "opus", "go"}, "opus"},
		{"the equals form", []string{"--model=sonnet", "go"}, "sonnet"},
		{"the last one wins", []string{"--model", "opus", "--model", "haiku"}, "haiku"},
		{"no model", []string{"go"}, ""},
		{"a flag with no value", []string{"--model"}, ""},
		{"no args", nil, ""},
	}
	for _, c := range cases {
		if got := ModelOf(c.args); got != c.want {
			t.Errorf("%s: ModelOf(%q) = %q, want %q", c.name, c.args, got, c.want)
		}
	}
}

func TestFreeWorktreeBranch(t *testing.T) {
	taken := func(names ...string) func(string) bool {
		return func(b string) bool { return slices.Contains(names, b) }
	}
	cases := []struct {
		name   string
		parent string
		taken  func(string) bool
		want   string
	}{
		{"the first", "aaaa1111-0000-4000", taken(), "worker/aaaa1111-1"},
		{"skips a taken number", "aaaa1111-0000-4000", taken("worker/aaaa1111-1", "worker/aaaa1111-2"), "worker/aaaa1111-3"},
		{"another parent's branch is no clash", "aaaa1111-0000-4000", taken("worker/bbbb2222-1"), "worker/aaaa1111-1"},
		{"a short tab id is used whole", "abc", taken(), "worker/abc-1"},
	}
	for _, c := range cases {
		if got := FreeWorktreeBranch(c.parent, c.taken); got != c.want {
			t.Errorf("%s: FreeWorktreeBranch = %q, want %q", c.name, got, c.want)
		}
	}
}

// a refusal names both figures and says what to do, since the parent reads it and has no one to ask
func TestMemoryRefusalNamesBothFiguresAndWhatToDo(t *testing.T) {
	got := MemoryRefusal(512<<20, 3<<30)
	for _, want := range []string{"0.5 GB", "3 GB", "free", "worker", "wsh agents close"} {
		if !strings.Contains(got, want) {
			t.Errorf("refusal %q does not mention %q", got, want)
		}
	}
}
