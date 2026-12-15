// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"reflect"
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/consult"
)

// the flag set was run against a throwaway session on 2026-12-15 (claude 2.1.347): a session that had run one tool, then
// this fork with the flags below. It answered from the whole session (it named the tool call), streamed its text, and left
// no session file for the fork's own id.
func TestResumedArgsForkTheSessionAndLeaveNothingBehind(t *testing.T) {
	got := ResumedArgs("988f4556-0cc2-4667-be1d-31bf8fd3c252", "")
	want := []string{
		"--resume", "988f4556-0cc2-4667-be1d-31bf8fd3c252", "--fork-session", "--no-session-persistence",
		"--setting-sources=", "--disable-slash-commands",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ResumedArgs = %q, want %q", got, want)
	}
}

// "--setting-sources=" is one argument: an empty one is lost through cmd on Windows and the next flag would become its value
func TestResumedArgsHoldNoEmptyArgument(t *testing.T) {
	for _, model := range []string{"", "opus"} {
		args := ResumedArgs("s1", model)
		if slices.Contains(args, "") || slices.Contains(args, "--setting-sources") {
			t.Fatalf("model %q: args = %q, want no empty argument and --setting-sources written as one", model, args)
		}
	}
}

// the agent's own model rides along when its args named one, and only then; it is the last pair, so the fork-session flags
// keep their place
func TestResumedArgsCarryTheAgentsModel(t *testing.T) {
	got := ResumedArgs("s1", "claude-opus-4-8")
	if n := len(got); n < 2 || got[n-2] != "--model" || got[n-1] != "claude-opus-4-8" {
		t.Fatalf("ResumedArgs = %q, want --model claude-opus-4-8 last", got)
	}
	if slices.Contains(ResumedArgs("s1", ""), "--model") {
		t.Fatalf("an agent that names no model got --model: %q", ResumedArgs("s1", ""))
	}
}

// no session, no fork: --resume with an empty value would take the next flag as its session
func TestResumedArgsRefuseAnEmptySession(t *testing.T) {
	if got := ResumedArgs("", "opus"); got != nil {
		t.Fatalf("ResumedArgs with no session = %q, want nil", got)
	}
}

// what the call is, put through consult: no tools and no MCP servers (consult adds them when Tools is empty), the model once,
// and no sonnet system prompt, since the fork's prompt carries the rules (ForkPrompt)
func TestResumedArgsThroughConsultGiveNoToolsAndOneModel(t *testing.T) {
	args := consult.ClaudeArgs(consult.CallOpts{ExtraArgs: ResumedArgs("s1", "opus"), OnText: func(string) {}})
	if !hasPair(args, "--tools", "") || !slices.Contains(args, "--strict-mcp-config") {
		t.Fatalf("args = %q, want no tools and strict MCP", args)
	}
	count := 0
	for _, a := range args {
		if a == "--model" {
			count++
		}
	}
	if count != 1 || !hasPair(args, "--model", "opus") {
		t.Fatalf("args = %q, want --model opus exactly once", args)
	}
	if slices.Contains(args, "--system-prompt") {
		t.Fatalf("args = %q, the resumed fork has no sonnet system prompt", args)
	}
	if !hasPair(args, "--resume", "s1") || !slices.Contains(args, "--fork-session") || !slices.Contains(args, "--no-session-persistence") {
		t.Fatalf("args = %q, want the session forked and not persisted", args)
	}
}

func hasPair(args []string, flag, value string) bool {
	for i := 0; i+1 < len(args); i++ {
		if args[i] == flag && args[i+1] == value {
			return true
		}
	}
	return false
}
