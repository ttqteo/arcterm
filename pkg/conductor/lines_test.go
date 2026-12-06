// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func chunk(label, status, due string) waveobj.EffortChunk {
	return waveobj.EffortChunk{Label: label, Status: status, Due: due}
}

func TestBrakeLines(t *testing.T) {
	cases := []struct {
		name string
		got  string
		want string
	}{
		{"resumed", Resumed(), "initiative: resumed"},
		{"keep going", CheckInKeepGoing(), "initiative: check-in: keep going"},
		{"stop", CheckInStop(), "initiative: check-in: stop"},
		{"usage limit reset", UsageLimitReset(), "initiative: usage limit reset"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.got != tc.want {
				t.Fatalf("got %q, want %q", tc.got, tc.want)
			}
		})
	}
}

func TestDueLines(t *testing.T) {
	const today = "2026-12-06"
	later := chunk("saved for later", "pending", "2026-12-01")
	later.Later = true
	cases := []struct {
		name      string
		effort    *waveobj.Effort
		wantLines []string
		wantKeys  []string
	}{
		{"no effort", nil, nil, nil},
		{"no conductor", &waveobj.Effort{Status: "active", Chunks: []waveobj.EffortChunk{chunk("a", "pending", "2026-12-01")}}, nil, nil},
		{"no today", &waveobj.Effort{Status: "active", Conductor: &waveobj.EffortConductor{}, Chunks: []waveobj.EffortChunk{chunk("a", "pending", "2026-12-01")}}, nil, nil},
		{
			"due today and overdue, in chunk order",
			&waveobj.Effort{Status: "active", Conductor: &waveobj.EffortConductor{}, Chunks: []waveobj.EffortChunk{
				chunk("overdue", "active", "2026-12-01"),
				chunk("today", "blocked", "2026-12-06"),
				chunk("pending one", "pending", "2026-12-06"),
			}},
			[]string{"initiative: chunk due: overdue", "initiative: chunk due: today", "initiative: chunk due: pending one"},
			[]string{"overdue|2026-12-01", "today|2026-12-06", "pending one|2026-12-06"},
		},
		{
			"not yet due, no due day, or no longer open",
			&waveobj.Effort{Status: "active", Conductor: &waveobj.EffortConductor{}, Chunks: []waveobj.EffortChunk{
				chunk("tomorrow", "pending", "2026-12-07"),
				chunk("no day", "pending", ""),
				chunk("done", "done", "2026-12-01"),
				chunk("deferred", "deferred", "2026-12-01"),
				chunk("skipped", "skipped", "2026-12-01"),
				chunk("proposed", "proposed", "2026-12-01"),
				later,
			}},
			nil, nil,
		},
		{
			"told once per label and due day: a moved date is news again",
			&waveobj.Effort{Status: "active", Conductor: &waveobj.EffortConductor{DueTold: []string{"told|2026-12-01", "moved|2026-12-01"}}, Chunks: []waveobj.EffortChunk{
				chunk("told", "pending", "2026-12-01"),
				chunk("moved", "pending", "2026-12-05"),
			}},
			[]string{"initiative: chunk due: moved"},
			[]string{"moved|2026-12-05"},
		},
		{
			"an initiative that is done or archived tells nothing",
			&waveobj.Effort{Status: "done", Conductor: &waveobj.EffortConductor{}, Chunks: []waveobj.EffortChunk{chunk("a", "pending", "2026-12-01")}},
			nil, nil,
		},
		{
			"a paused initiative still tells (attention lists it too)",
			&waveobj.Effort{Status: "paused", Conductor: &waveobj.EffortConductor{}, Chunks: []waveobj.EffortChunk{chunk("a", "pending", "2026-12-01")}},
			[]string{"initiative: chunk due: a"},
			[]string{"a|2026-12-01"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			day := today
			if tc.name == "no today" {
				day = ""
			}
			lines, keys := DueLines(tc.effort, day)
			if !slices.Equal(lines, tc.wantLines) || !slices.Equal(keys, tc.wantKeys) {
				t.Fatalf("DueLines = %q, %q; want %q, %q", lines, keys, tc.wantLines, tc.wantKeys)
			}
		})
	}
}

func TestDueLinesDoesNotChangeTheEffort(t *testing.T) {
	e := &waveobj.Effort{Status: "active", Conductor: &waveobj.EffortConductor{DueTold: []string{"x|2026-01-01"}},
		Chunks: []waveobj.EffortChunk{chunk("a", "pending", "2026-12-01")}}
	DueLines(e, "2026-12-06")
	if !slices.Equal(e.Conductor.DueTold, []string{"x|2026-01-01"}) || len(e.Conductor.Pending) != 0 {
		t.Fatalf("DueLines wrote to the record: %+v", e.Conductor)
	}
}

func TestUnblocked(t *testing.T) {
	cases := []struct {
		name          string
		before, after []waveobj.EffortChunk
		want          []string
	}{
		{"nothing changed", []waveobj.EffortChunk{chunk("a", "blocked", "")}, []waveobj.EffortChunk{chunk("a", "blocked", "")}, nil},
		{"blocked moved back to work", []waveobj.EffortChunk{chunk("a", "blocked", "")}, []waveobj.EffortChunk{chunk("a", "active", "")}, []string{"a"}},
		{"blocked back to pending", []waveobj.EffortChunk{chunk("a", "blocked", "")}, []waveobj.EffortChunk{chunk("a", "pending", "")}, []string{"a"}},
		{"blocked ticked done is no longer blocked", []waveobj.EffortChunk{chunk("a", "blocked", "")}, []waveobj.EffortChunk{chunk("a", "done", "")}, []string{"a"}},
		{"newly blocked is not an unblock", []waveobj.EffortChunk{chunk("a", "active", "")}, []waveobj.EffortChunk{chunk("a", "blocked", "")}, nil},
		{"other statuses moving are not an unblock", []waveobj.EffortChunk{chunk("a", "pending", "")}, []waveobj.EffortChunk{chunk("a", "done", "")}, nil},
		{"a chunk that is gone was not moved back", []waveobj.EffortChunk{chunk("a", "blocked", "")}, nil, nil},
		{"a chunk added unblocked was never blocked", nil, []waveobj.EffortChunk{chunk("a", "active", "")}, nil},
		{
			"matched by label, not by position, in the order of before",
			[]waveobj.EffortChunk{chunk("a", "blocked", ""), chunk("b", "active", ""), chunk("c", "blocked", "")},
			[]waveobj.EffortChunk{chunk("c", "active", ""), chunk("b", "active", ""), chunk("a", "pending", "")},
			[]string{"a", "c"},
		},
		{
			"one of two unblocked",
			[]waveobj.EffortChunk{chunk("a", "blocked", ""), chunk("b", "blocked", "")},
			[]waveobj.EffortChunk{chunk("a", "blocked", ""), chunk("b", "active", "")},
			[]string{"b"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Unblocked(tc.before, tc.after); !slices.Equal(got, tc.want) {
				t.Fatalf("Unblocked = %q, want %q", got, tc.want)
			}
		})
	}
}
