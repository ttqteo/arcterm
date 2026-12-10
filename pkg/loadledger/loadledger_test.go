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
	lines := summary(es, 2, "launch load (first 3m0s)", "launch load")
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

// After the launch window, what is sent goes on counting into a period that takePeriod logs and starts afresh, so a
// renderer memory jump hours after launch can be read against what wavesrv handed the webview in the same 10 minutes.
func TestPeriodAfterLaunch(t *testing.T) {
	mu.Lock()
	wasClosed := closed
	closed = true
	period = map[key]*tally{}
	mu.Unlock()
	t.Cleanup(func() {
		mu.Lock()
		closed = wasClosed
		mu.Unlock()
	})
	Add("rpc", "tab", "getagenttranscript", 3<<20)
	Add("rpc", "tab", "getagenttranscript", 1<<20)
	Add("event", "tab", "waveobj:update", 1<<10)
	lines := takePeriod()
	if len(lines) != 3 {
		t.Fatalf("want a total and two rows, got %q", lines)
	}
	if !strings.HasPrefix(lines[0], "load 10m: 3 sends, 4.0 MB") {
		t.Errorf("total: %q", lines[0])
	}
	if !strings.HasPrefix(lines[1], "load 10m: rpc") || !strings.Contains(lines[1], "getagenttranscript") ||
		!strings.Contains(lines[1], "2x") || !strings.Contains(lines[1], "4.00 MB") {
		t.Errorf("biggest first: %q", lines[1])
	}
	if again := takePeriod(); again != nil {
		t.Errorf("a period with nothing sent logs nothing, got %q", again)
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
