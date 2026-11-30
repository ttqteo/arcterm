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
