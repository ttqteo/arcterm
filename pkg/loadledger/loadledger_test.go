// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package loadledger

import (
	"strings"
	"testing"
)

func TestRouteKind(t *testing.T) {
	for in, want := range map[string]string{"tab:abc": "tab", "proc:1:2": "proc", "": "", "bare": "bare"} {
		if got := RouteKind(in); got != want {
			t.Errorf("RouteKind(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSummary(t *testing.T) {
	es := map[key]*tally{
		{"rpc", "tab", "getchannelruns"}:   {count: 6, bytes: 6 << 20},
		{"event", "tab", "waveobj:update"}: {count: 100, bytes: 2 << 20},
		{"rpc", "proc", "getchannelruns"}:  {count: 1, bytes: 1 << 20},
	}
	lines := summary(es, 2)
	if len(lines) != 4 {
		t.Fatalf("want a total, two rows and a more line, got %q", lines)
	}
	if !strings.Contains(lines[0], "107 sends, 9.0 MB") {
		t.Errorf("total: %q", lines[0])
	}
	if !strings.Contains(lines[1], "getchannelruns") || !strings.Contains(lines[1], "tab") || !strings.Contains(lines[1], "6x") {
		t.Errorf("biggest first: %q", lines[1])
	}
	if !strings.Contains(lines[2], "waveobj:update") || !strings.Contains(lines[3], "1 more") {
		t.Errorf("rest: %q", lines[2:])
	}
}

func TestDetailLines(t *testing.T) {
	ds := map[key]*tally{
		{kind: "getagenttranscript", name: "tail 2000"}:                {count: 3, bytes: 2 << 20},
		{kind: "getagenttranscript", name: "tail 2000 tasksdir again"}: {count: 5, bytes: 4 << 20},
		{kind: "getagenttranscript", name: "append"}:                   {count: 9, bytes: 1 << 10},
	}
	lines := detailLines(ds)
	if len(lines) != 3 {
		t.Fatalf("want every row, got %q", lines)
	}
	if !strings.Contains(lines[0], "tail 2000 tasksdir again") || !strings.Contains(lines[0], "5x") ||
		!strings.Contains(lines[0], "4.00 MB") {
		t.Errorf("biggest first: %q", lines[0])
	}
	if !strings.Contains(lines[2], "append") {
		t.Errorf("smallest last: %q", lines[2])
	}
}

func TestAgain(t *testing.T) {
	if Again("transcript", "a.jsonl") {
		t.Fatal("first read of a file reads as again")
	}
	if !Again("transcript", "a.jsonl") {
		t.Fatal("second read of a file reads as first")
	}
	if Again("other", "a.jsonl") {
		t.Fatal("a scope sees another scope's ids")
	}
}
