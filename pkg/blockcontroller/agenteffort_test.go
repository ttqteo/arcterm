// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// effortStdoutRecord is the record Claude Code writes for a local command's output (seen 2.1.345)
func effortStdoutRecord(text string) string {
	return `{"type":"user","message":{"role":"user","content":"<local-command-stdout>` + text + `</local-command-stdout>"},"uuid":"u"}`
}

// effortReply is a reply's record as Claude Code writes it (seen 2.1.346): the level it ran at sits on the record itself
func effortReply(level string) string {
	return `{"type":"assistant","isSidechain":false,"effort":"` + level + `","perTurnEffort":"` + level + `","madeBy":"model","message":{"role":"assistant","content":[{"type":"text","text":"done"}]}}`
}

func writeEffortTranscript(t *testing.T, lines ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "s.jsonl")
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestSessionEffort(t *testing.T) {
	setMax := effortStdoutRecord("Set effort level to max (this session only): Maximum capability with deepest reasoning.")
	setLow := effortStdoutRecord("Set effort level to low (this session only): Quick.")
	auto := effortStdoutRecord("Effort set to auto")
	// the same words quoted where no command printed them: a prompt's text block, a tool's result
	quoted := `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"<local-command-stdout>Set effort level to xhigh</local-command-stdout>"}]}}`
	assistant := `{"type":"assistant","message":{"role":"assistant","content":"<local-command-stdout>Set effort level to medium"}}`
	other := effortStdoutRecord("Set model to opus")
	// a failed call's stand-in reply: no level of its own, only the turn's
	synthetic := `{"type":"assistant","isApiErrorMessage":true,"perTurnEffort":"low","madeBy":"model","message":{"model":"<synthetic>","content":[{"type":"text","text":"API Error"}]}}`
	// a subagent's reply runs at the effort its Agent call named, not the session's
	sidechain := `{"type":"assistant","isSidechain":true,"effort":"low","message":{"content":[{"type":"text","text":"sub"}]}}`
	// a request's copy, which Claude Code also writes and may replay out of order
	blob := `{"type":"api-request-blob","message":{"role":"user","output_config":{"effort":"low"}}}`
	// a reply's record quoted in a tool's output
	quotedReply := `{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"{\"type\":\"assistant\",\"effort\":\"low\"}"}]}}`
	cases := []struct {
		name   string
		lines  []string
		want   string
		wantOk bool
	}{
		{"never set", []string{`{"type":"user","message":{"content":"hi"}}`, other}, "", false},
		{"one set", []string{setMax}, "max", true},
		{"the last one wins", []string{setMax, `{"type":"user","message":{"content":"go"}}`, setLow}, "low", true},
		{"auto goes back to the default", []string{setMax, auto}, "", true},
		{"a level after auto", []string{auto, setMax}, "max", true},
		{"quoted text is no command", []string{setLow, quoted, assistant}, "low", true},
		{"an unknown level is passed over", []string{setLow, effortStdoutRecord("Set effort level to ultra")}, "low", true},
		// a key changes the level without a command's output: the replies after it carry the new one
		{"a reply alone", []string{effortReply("xhigh")}, "xhigh", true},
		{"a reply after the command", []string{setMax, effortReply("max"), effortReply("high")}, "high", true},
		{"a command after the last reply", []string{effortReply("high"), setMax}, "max", true},
		{"auto after a reply", []string{effortReply("max"), auto}, "", true},
		{"a synthetic reply names no level", []string{effortReply("max"), synthetic}, "max", true},
		{"a subagent's reply is not the session's", []string{effortReply("max"), sidechain}, "max", true},
		{"a request's copy is no reply", []string{effortReply("max"), blob}, "max", true},
		{"a quoted reply is no reply", []string{effortReply("max"), quotedReply}, "max", true},
		{"a reply's unknown level is passed over", []string{effortReply("max"), effortReply("ultra")}, "max", true},
	}
	for _, c := range cases {
		got, ok := SessionEffort(writeEffortTranscript(t, c.lines...))
		if got != c.want || ok != c.wantOk {
			t.Errorf("%s: SessionEffort = %q, %v; want %q, %v", c.name, got, ok, c.want, c.wantOk)
		}
	}
	if _, ok := SessionEffort(""); ok {
		t.Error("no path read as set")
	}
	if _, ok := SessionEffort(filepath.Join(t.TempDir(), "missing.jsonl")); ok {
		t.Error("a missing transcript read as set")
	}
	// a transcript cut mid-write: its last line has no newline yet
	cut := filepath.Join(t.TempDir(), "cut.jsonl")
	if err := os.WriteFile(cut, []byte(setLow+"\n"+effortReply("medium")), 0o644); err != nil {
		t.Fatal(err)
	}
	if got, ok := SessionEffort(cut); got != "medium" || !ok {
		t.Errorf("a last line with no newline: SessionEffort = %q, %v; want medium, true", got, ok)
	}
}

func TestWithEffortArg(t *testing.T) {
	cases := []struct {
		name  string
		args  []string
		level string
		want  []string
	}{
		{"none named", []string{"--resume", "s"}, "max", []string{"--resume", "s", "--effort", "max"}},
		{"a spaced one", []string{"--resume", "s", "--effort", "low", "-v"}, "max", []string{"--resume", "s", "-v", "--effort", "max"}},
		{"an = one", []string{"--effort=low", "--resume", "s"}, "high", []string{"--resume", "s", "--effort", "high"}},
		{"auto drops it", []string{"--resume", "s", "--effort", "low"}, "", []string{"--resume", "s"}},
		{"nothing", nil, "", []string{}},
	}
	for _, c := range cases {
		if got := WithEffortArg(c.args, c.level); !slices.Equal(got, c.want) || got == nil {
			t.Errorf("%s: WithEffortArg = %q, want %q", c.name, got, c.want)
		}
	}
}

// A resume started with args frozen before the session's last /effort (a sleep by an older build, the boot's restore of
// a live agent) still comes back on that effort: the start reads it, as the 1.18.9 wakes of 2026-12-12 did not.
func TestStartArgsPinTheSessionsEffort(t *testing.T) {
	path := writeEffortTranscript(t, effortStdoutRecord("Set effort level to max (this session only): deepest."))
	meta := agentMeta("claude", "--resume", "s")
	meta[waveobj.MetaKey_AgentTranscriptPath] = path
	args := []string{"--resume", "s"}
	if got, want := restoreStartArgs(uuid.NewString(), meta, args), []string{"--resume", "s", "--effort", "max"}; !slices.Equal(got, want) {
		t.Errorf("a resume ran %q, want %q", got, want)
	}
	if !slices.Equal(args, []string{"--resume", "s"}) {
		t.Errorf("the block's own args changed: %q", args)
	}
	// the nudge stays the last word: it is claude's prompt
	blockId := uuid.NewString()
	queueRestoreNudge(blockId, time.Now())
	if got, want := restoreStartArgs(blockId, meta, args), []string{"--resume", "s", "--effort", "max", restoreNudge}; !slices.Equal(got, want) {
		t.Errorf("a nudged resume ran %q, want %q", got, want)
	}
	// a transcript of another session says nothing about this one
	other := agentMeta("claude", "--resume", "t")
	other[waveobj.MetaKey_AgentTranscriptPath] = path
	if got := restoreStartArgs(uuid.NewString(), other, []string{"--resume", "t"}); !slices.Equal(got, []string{"--resume", "t"}) {
		t.Errorf("another session's effort was pinned: %q", got)
	}
	// a launch, no resume: its own args stand
	launch := agentMeta("claude", "--effort", "low", "do the task")
	launch[waveobj.MetaKey_AgentTranscriptPath] = path
	if got := restoreStartArgs(uuid.NewString(), launch, []string{"--effort", "low", "do the task"}); !slices.Equal(got, []string{"--effort", "low", "do the task"}) {
		t.Errorf("a launch's args changed: %q", got)
	}
}

func TestSleepOnSessionMarksKeepsTheSessionsEffort(t *testing.T) {
	path := writeEffortTranscript(t, effortStdoutRecord("Set effort level to max (this session only): deepest."))
	meta := withMeta(agentMeta("claude", "--resume", "s1", "--model", "opus"), MetaKey_AgentLive, "1")
	meta["agent:baseargs"] = []any{"--model", "opus", "--effort", "low"}
	meta[waveobj.MetaKey_AgentTranscriptPath] = path
	marks, ok := sleepOnSessionMarks(meta, time.Now())
	if !ok {
		t.Fatal("not slept")
	}
	args, _ := marks[waveobj.MetaKey_CmdArgs].([]string)
	// the session is the transcript's stem, s.jsonl
	if want := []string{"--resume", "s", "--model", "opus", "--effort", "max"}; !slices.Equal(args, want) {
		t.Errorf("args %q, want %q", args, want)
	}
}
