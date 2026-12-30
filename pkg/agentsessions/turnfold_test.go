// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentsessions

import "testing"

func foldLines(lines ...string) *TurnFold {
	f := &TurnFold{}
	for _, l := range lines {
		f.Line(l)
	}
	return f
}

func TestTurnFold(t *testing.T) {
	f := foldLines(peekPrompt(t, "one"), peekAnswer(t, "looking"), peekToolUse())
	assertPeek(t, f.Messages(), "user: one", "assistant: looking")
	if r := f.Running(); r == nil || r.Name != "Bash" || r.Arg != "ls" {
		t.Fatalf("running %+v, want the Bash call", r)
	}
	f.Line(peekToolResult(t, 10))
	if r := f.Running(); r != nil {
		t.Fatalf("running %+v after its result", r)
	}
	f.Line(peekAnswer(t, "done one"))
	assertPeek(t, f.Messages(), "user: one", "assistant: looking", "assistant: done one")

	// the next prompt leaves the turn before it as a page draws it, and drops any older one
	f.Line(peekPrompt(t, "two"))
	assertPeek(t, f.Messages(), "user: one", "assistant: done one", "user: two")
	f.Line(peekPrompt(t, "three"))
	assertPeek(t, f.Messages(), "user: two", "user: three")
}

// A turn a background task's end starts leaves the answer before it standing, while it runs and once the next prompt is in.
func TestTurnFoldKeepsTheAnswerBeforeAWake(t *testing.T) {
	const task = `task: Background command "Build" completed`
	f := foldLines(peekPrompt(t, "zero"), peekAnswer(t, "done zero"),
		peekPrompt(t, "one"), peekAnswer(t, "looking"), peekAnswer(t, "done one"), peekToolUse(),
		peekWake(t, "task-notification", peekTaskEnd))
	assertPeek(t, f.Messages(), "user: one", "assistant: done one", task)
	if r := f.Running(); r != nil {
		t.Fatalf("running %+v in a turn that just started", r)
	}
	f.Line(peekAnswer(t, "reading"))
	f.Line(peekAnswer(t, "the task is done"))
	assertPeek(t, f.Messages(), "user: one", "assistant: done one", task, "assistant: reading", "assistant: the task is done")
	f.Line(peekPrompt(t, "two"))
	assertPeek(t, f.Messages(), "user: one", "assistant: done one", task, "assistant: the task is done", "user: two")
	f.Line(peekPrompt(t, "three"))
	assertPeek(t, f.Messages(), "user: two", "user: three")
}

func TestTurnFoldNarratedThinking(t *testing.T) {
	const think = `"timestamp":"2026-11-06T10:00:01.000Z","message":{"role":"assistant","content":[{"type":"thinking","thinking":"Reading the config"}]}}`
	assertPeek(t, foldLines(`{"type":"assistant",`+think).Messages())
	assertPeek(t, foldLines(`{"type":"assistant","thinkingDisplay":"updates",`+think).Messages(), "assistant: Reading the config")
}

func TestTurnFoldLeavesSubagentsAndBrokenLinesOut(t *testing.T) {
	f := foldLines(`{"type":"assi`, `{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"sub"}]}}`)
	assertPeek(t, f.Messages())
}
