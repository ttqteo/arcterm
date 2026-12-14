// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidebarreview

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestBuildPromptCarriesFactsAndMessages(t *testing.T) {
	agent := wshrpc.SidebarReviewAgent{
		Id: "t1", Title: "Fix the login race", Project: "payments-api", State: "idle",
		AgeMs: 3 * 3600 * 1000, Committed: true, Unread: 2,
	}
	msgs := []agentsessions.PeekMessage{
		{Role: "user", Text: "Fix the race in login"},
		{Role: "assistant", Text: "Fixed it and committed."},
	}
	got := BuildPrompt(agent, msgs)
	for _, want := range []string{
		"Fix the login race", "payments-api", "idle for 3 h", "git commit: yes", "not read: 2",
		"Fix the race in login", "Fixed it and committed.", "[Person]", "[Agent]",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the prompt lacks %q:\n%s", want, got)
		}
	}
	if strings.Index(got, "Fix the race in login") > strings.Index(got, "Fixed it and committed.") {
		t.Errorf("the messages are not oldest first:\n%s", got)
	}

	// no commit, no project, a state that lasted minutes
	got = BuildPrompt(wshrpc.SidebarReviewAgent{Id: "t2", Title: "Draft", State: "working", AgeMs: 5 * 60 * 1000}, msgs)
	if !strings.Contains(got, "git commit: no") || !strings.Contains(got, "working for 5 min") || strings.Contains(got, "Project:") {
		t.Errorf("a working agent that has not committed, with no project:\n%s", got)
	}

	// the system prompt asks for the two tags ParseAnswer reads
	for _, tag := range []string{"SUMMARY:", "SUGGEST:"} {
		if !strings.Contains(systemPrompt, tag) {
			t.Errorf("the system prompt does not ask for %s", tag)
		}
	}
}

func TestParseAnswer(t *testing.T) {
	cases := []struct {
		name, in, summary, suggest string
		wantErr                    bool
	}{
		{name: "both tags", in: "SUMMARY: Added the button. Tests still to write.\nSUGGEST: keep", summary: "Added the button. Tests still to write.", suggest: "keep"},
		{name: "close", in: "SUMMARY: Shipped it.\nSUGGEST: close", summary: "Shipped it.", suggest: "close"},
		{name: "lower case", in: "summary: shipped it\nsuggest: Close", summary: "shipped it", suggest: "close"},
		{name: "markdown around the tags", in: "**SUMMARY:** Shipped it.\n**SUGGEST**: close.", summary: "Shipped it.", suggest: "close"},
		{name: "a summary over two lines", in: "SUMMARY: Shipped the first half\nand left the second.\nSUGGEST: keep", summary: "Shipped the first half and left the second.", suggest: "keep"},
		{name: "suggest first", in: "SUGGEST: close\nSUMMARY: Shipped it.", summary: "Shipped it.", suggest: "close"},
		{name: "close with a reason", in: "SUMMARY: s\nSUGGEST: close - it is committed", summary: "s", suggest: "close"},
		{name: "no summary", in: "SUGGEST: close", wantErr: true},
		{name: "an empty summary", in: "SUMMARY:\nSUGGEST: close", wantErr: true},
		{name: "no tags", in: "The agent finished the work.", wantErr: true},
		{name: "empty answer", in: "", wantErr: true},
		{name: "a suggestion that is not close", in: "SUMMARY: s\nSUGGEST: maybe", summary: "s", suggest: "keep"},
		{name: "not close", in: "SUMMARY: s\nSUGGEST: do not close", summary: "s", suggest: "keep"},
		{name: "no suggestion", in: "SUMMARY: s", summary: "s", suggest: "keep"},
		{name: "an empty suggestion", in: "SUMMARY: s\nSUGGEST:", summary: "s", suggest: "keep"},
		{name: "a summary at the limit", in: "SUMMARY: " + strings.Repeat("a", 300), summary: strings.Repeat("a", 300), suggest: "keep"},
		{name: "a summary clipped at 300", in: "SUMMARY: " + strings.Repeat("a", 400) + "\nSUGGEST: close", summary: strings.Repeat("a", 299) + "…", suggest: "close"},
		{name: "a summary clipped by characters, not bytes", in: "SUMMARY: " + strings.Repeat("é", 400), summary: strings.Repeat("é", 299) + "…", suggest: "keep"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			summary, suggest, err := ParseAnswer(c.in)
			if c.wantErr {
				if err == nil {
					t.Fatalf("no error; got %q, %q", summary, suggest)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if summary != c.summary || suggest != c.suggest {
				t.Fatalf("got %q, %q; want %q, %q", summary, suggest, c.summary, c.suggest)
			}
			if n := len([]rune(summary)); n > summaryMax {
				t.Fatalf("summary is %d characters", n)
			}
		})
	}
}
