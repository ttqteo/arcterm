// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgroup

import (
	"maps"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func testSessions() []wshrpc.AgentGroupSession {
	return []wshrpc.AgentGroupSession{
		{SessionID: "s-aaa", Title: "Sửa chương 3 luận văn", Activity: "Editing chapter3.tex"},
		{SessionID: "s-bbb", Title: "Fix rail flicker", Activity: "Running vitest"},
		{SessionID: "s-ccc", Title: "Draft the rebuttal", Activity: ""},
	}
}

func TestBuildPrompt_namesEverySessionAndEveryKnownLabel(t *testing.T) {
	prompt := BuildPrompt(testSessions(), []string{"Luận văn", "Rail work"})
	for _, want := range []string{
		"s-aaa · Sửa chương 3 luận văn · Editing chapter3.tex",
		"s-bbb · Fix rail flicker · Running vitest",
		"s-ccc · Draft the rebuttal",
		"Luận văn",
		"Rail work",
	} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt does not contain %q:\n%s", want, prompt)
		}
	}
}

func TestBuildPrompt_noKnownLabelsSaysSo(t *testing.T) {
	prompt := BuildPrompt(testSessions(), nil)
	if !strings.Contains(prompt, "none yet") {
		t.Errorf("a prompt with no known labels should say there are none yet:\n%s", prompt)
	}
}

func TestBuildPrompt_oneLinePerSession(t *testing.T) {
	// a newline in a title or an activity must not turn one session into two lines the model reads as two rows
	prompt := BuildPrompt([]wshrpc.AgentGroupSession{
		{SessionID: "s-1", Title: "two\nline title", Activity: "tab\tand  spaces"},
	}, nil)
	if !strings.Contains(prompt, "s-1 · two line title · tab and spaces") {
		t.Errorf("a session should be one collapsed line:\n%s", prompt)
	}
}

func TestBuildPrompt_boundsALongTitle(t *testing.T) {
	long := strings.Repeat("x", 5000)
	prompt := BuildPrompt([]wshrpc.AgentGroupSession{{SessionID: "s-1", Title: long}}, nil)
	if strings.Contains(prompt, long) {
		t.Errorf("a 5000-rune title should be cut, the prompt is %d bytes", len(prompt))
	}
}

func TestParseLabels_bareFencedAndProseAllGiveTheSameMap(t *testing.T) {
	const body = `{"s-aaa": "Luận văn", "s-bbb": "Rail work", "s-ccc": "Luận văn"}`
	want := map[string]string{"s-aaa": "Luận văn", "s-bbb": "Rail work", "s-ccc": "Luận văn"}
	replies := map[string]string{
		"bare":                      body,
		"fenced":                    "```json\n" + body + "\n```",
		"fenced without a language": "```\n" + body + "\n```",
		"prose around it":           "Here are the groups:\n" + body + "\nHope that helps!",
		"prose with a stray brace":  "I used {braces} in my thinking. " + body,
	}
	for name, reply := range replies {
		got := ParseLabels(reply, testSessions())
		if !maps.Equal(got, want) {
			t.Errorf("%s: got %v, want %v", name, got, want)
		}
	}
}

func TestParseLabels_dropsASessionThatWasNotAsked(t *testing.T) {
	got := ParseLabels(`{"s-aaa": "Luận văn", "s-zzz": "Invented"}`, testSessions())
	want := map[string]string{"s-aaa": "Luận văn"}
	if !maps.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestParseLabels_dropsWhatIsNotALabel(t *testing.T) {
	got := ParseLabels(`{"s-aaa": "  ", "s-bbb": 7, "s-ccc": "  Spaced \n out  "}`, testSessions())
	want := map[string]string{"s-ccc": "Spaced out"}
	if !maps.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestParseLabels_unparseableGivesAnEmptyMapNotNil(t *testing.T) {
	for _, reply := range []string{"", "I could not group these.", "{not json", `["s-aaa", "Luận văn"]`} {
		got := ParseLabels(reply, testSessions())
		if got == nil || len(got) != 0 {
			t.Errorf("reply %q: got %#v, want an empty non-nil map", reply, got)
		}
	}
}
