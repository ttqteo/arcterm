// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"strings"
	"testing"
)

func TestCompactDue(t *testing.T) {
	cases := []struct {
		name     string
		pct      float64
		known    bool
		boundary bool
		want     bool
	}{
		{"unknown share never compacts at a boundary", 90, false, true, false},
		{"unknown share never compacts at any prompt", 90, false, false, false},
		{"below both thresholds at a boundary", 29.9, true, true, false},
		{"below both thresholds elsewhere", 29.9, true, false, false},
		{"at the boundary threshold, at a boundary", 30, true, true, true},
		{"at the boundary threshold, not at a boundary", 30, true, false, false},
		{"between the thresholds, at a boundary", 35, true, true, true},
		{"between the thresholds, not at a boundary", 39.9, true, false, false},
		{"at the any threshold, not at a boundary", 40, true, false, true},
		{"at the any threshold, at a boundary", 40, true, true, true},
		{"well past, not at a boundary", 85, true, false, true},
		{"a known zero share is not due", 0, true, true, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := CompactDue(c.pct, c.known, c.boundary); got != c.want {
				t.Errorf("CompactDue(%v, %v, %v) = %v, want %v", c.pct, c.known, c.boundary, got, c.want)
			}
		})
	}
}

func TestCompactThresholds(t *testing.T) {
	if CompactAtBoundaryPct != 30 || CompactAnyPct != 40 {
		t.Errorf("thresholds = %d and %d, the spec says 30 and 40", CompactAtBoundaryPct, CompactAnyPct)
	}
}

func TestCompactInstructionsNameWhatToKeepAndDrop(t *testing.T) {
	for _, want := range []string{"Keep:", "Drop:", "wsh effort show <oid> --kickoff", "runs and workers in flight", "the calls you made and why", "the turn in progress", "run logs"} {
		if !strings.Contains(CompactInstructions, want) {
			t.Errorf("CompactInstructions = %q, missing %q", CompactInstructions, want)
		}
	}
	if strings.Contains(CompactInstructions, "\n") {
		t.Errorf("CompactInstructions must be one line: it is typed after /compact")
	}
}
