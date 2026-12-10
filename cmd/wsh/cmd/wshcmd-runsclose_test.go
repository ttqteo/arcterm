// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestRunsCloseLines(t *testing.T) {
	lines, failed := runsCloseLines([]wshrpc.RunCloseResult{
		{RunId: "r1", Title: "Build it", Closed: 3, Acked: true},
		{RunId: "r2", NamedId: "c2", Closed: 1, Refused: []wshrpc.RunCloseTab{{TabId: "t9", Name: "worker", Reason: "its agent is still working (--yes closes it anyway)"}}},
		{RunId: "r3", Acked: true},
		{RunId: "r4", Refusal: "the run is executing, not over"},
	})
	want := []string{
		"closed run r1 Build it: 3 sessions",
		"closed run r2 (the lead of c2): 1 session",
		"  left open t9 worker: its agent is still working (--yes closes it anyway)",
		"run r3: nothing open",
		"run r4: not closed: the run is executing, not over",
	}
	if !slices.Equal(lines, want) || !failed {
		t.Fatalf("lines =\n%s\nfailed %v; want\n%s", strings.Join(lines, "\n"), failed, strings.Join(want, "\n"))
	}
	if _, failed := runsCloseLines([]wshrpc.RunCloseResult{{RunId: "r1", Closed: 1, Acked: true}}); failed {
		t.Fatal("a clean close is not a failure")
	}
}

func TestRunsCloseResolveRefusesAQueueEntry(t *testing.T) {
	if id, refusal := runsCloseResolve("q-3f2a"); id != "" || !strings.Contains(refusal, "has not started") {
		t.Fatalf("id %q refusal %q", id, refusal)
	}
}
