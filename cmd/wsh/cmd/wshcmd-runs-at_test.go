// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// atNow is Friday 2026-12-18 20:00 on a clock 7 hours ahead of UTC: --at reads the machine's local clock.
var atNow = time.Date(2026, 12, 18, 20, 0, 0, 0, time.FixedZone("ICT", 7*3600))

func TestRunsParseAt(t *testing.T) {
	at := func(day, hour, minute int) time.Time { return time.Date(2026, 12, day, hour, minute, 0, 0, atNow.Location()) }
	cases := []struct {
		in   string
		want time.Time
	}{
		{"22:00", at(18, 22, 0)},          // still ahead: tonight
		{"19:00", at(19, 19, 0)},          // gone today: tomorrow
		{"20:00", at(19, 20, 0)},          // now is not ahead
		{"9:30", at(19, 9, 30)},           // one-digit hour
		{" 22:00 ", at(18, 22, 0)},        // spaces around it
		{"sat 22:00", at(19, 22, 0)},      // the next Saturday
		{"Saturday 22:00", at(19, 22, 0)}, // the whole name, any case
		{"fri 22:00", at(18, 22, 0)},      // today is Friday and 22:00 is ahead: today
		{"fri 19:00", at(25, 19, 0)},      // today is Friday and 19:00 is gone: next week
		{"thu 22:00", at(24, 22, 0)},      // the day after the next Wednesday
		{"thurs 08:15", at(24, 8, 15)},
		{"2026-12-20T22:00", at(20, 22, 0)},
		{"2026-12-20 22:00", at(20, 22, 0)},
		{"+2h", atNow.Add(2 * time.Hour)},
		{"+30m", atNow.Add(30 * time.Minute)},
		{"+1h30m", atNow.Add(90 * time.Minute)},
	}
	for _, c := range cases {
		got, err := runsParseAt(c.in, atNow)
		if err != nil {
			t.Errorf("runsParseAt(%q): %v", c.in, err)
			continue
		}
		if !got.Equal(c.want) {
			t.Errorf("runsParseAt(%q) = %v, want %v", c.in, got, c.want)
		}
	}
}

func TestRunsParseAtRefuses(t *testing.T) {
	for _, in := range []string{"", "tonight", "25:00", "22:60", "22", "2200", "22:5", "sa 22:00", "sat", "sat sun 22:00", "+0h", "+-1h", "+2", "2026-12-20"} {
		_, err := runsParseAt(in, atNow)
		if err == nil {
			t.Errorf("runsParseAt(%q) was accepted", in)
			continue
		}
		if !strings.Contains(err.Error(), "--at") || !strings.Contains(err.Error(), "22:00") {
			t.Errorf("runsParseAt(%q) error %q does not name the flag and its forms", in, err)
		}
	}
	for _, in := range []string{"2026-12-18T19:00", "2026-12-18T20:00", "2025-01-01T00:00"} {
		_, err := runsParseAt(in, atNow)
		if err == nil || !strings.Contains(err.Error(), "in the past") || !strings.Contains(err.Error(), "Fri Dec 18 20:00") {
			t.Errorf("runsParseAt(%q) error = %v, want it refused as in the past, naming the time now", in, err)
		}
	}
}

func TestRunsQueuedLineForATimedEntry(t *testing.T) {
	tonight := time.Date(2026, 12, 18, 22, 0, 0, 0, atNow.Location()).UnixMilli()
	thursday := time.Date(2026, 12, 24, 22, 0, 0, 0, atNow.Location()).UnixMilli()
	cases := []struct {
		name       string
		entry      wshrpc.RunQueueEntry
		maxActive  int
		afterTitle string
		want       string
	}{
		{"names the time with its day, and the cap", wshrpc.RunQueueEntry{Id: "q-3f2a", At: tonight}, 3, "",
			"queued q-3f2a — starts at Fri 22:00, when fewer than 3 runs are active"},
		{"a later day", wshrpc.RunQueueEntry{Id: "q-3f2a", At: thursday}, 3, "",
			"queued q-3f2a — starts at Thu 22:00, when fewer than 3 runs are active"},
		{"a cap of one", wshrpc.RunQueueEntry{Id: "q-3f2a", At: tonight}, 1, "",
			"queued q-3f2a — starts at Fri 22:00, when no run is active"},
		{"no cap", wshrpc.RunQueueEntry{Id: "q-3f2a", At: tonight}, 0, "",
			"queued q-3f2a — starts at Fri 22:00"},
		{"and after a run", wshrpc.RunQueueEntry{Id: "q-3f2a", At: tonight, After: []string{"4f2a"}}, 3, "Learned additions",
			"queued q-3f2a — starts at Fri 22:00, after Learned additions lands"},
		{"a time already come reads as any entry", wshrpc.RunQueueEntry{Id: "q-3f2a", At: atNow.UnixMilli()}, 3, "",
			"queued q-3f2a (#1 in line) — starts when fewer than 3 runs are active"},
	}
	for _, c := range cases {
		if got := runsQueuedLine(c.entry, 1, c.maxActive, c.afterTitle, atNow); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

func TestRunsQueueLinesMarkATimedEntry(t *testing.T) {
	now := atNow.UnixMilli()
	tonight := time.Date(2026, 12, 18, 22, 0, 0, 0, atNow.Location()).UnixMilli()
	// list reads the time on the machine's clock; the test's own clock may be in any zone
	label := time.UnixMilli(tonight).Format("15:04")
	if time.UnixMilli(tonight).YearDay() != time.UnixMilli(now).YearDay() {
		label = time.UnixMilli(tonight).Format("Mon 15:04")
	}
	queue := []wshrpc.RunQueueEntry{
		{Id: "q-0001", State: wshrpc.RunQueueState_Waiting, At: tonight, Title: "Night", QueuedTs: 1},
		{Id: "q-0002", State: wshrpc.RunQueueState_Waiting, At: tonight, After: []string{"4f2a"}, Title: "Both", QueuedTs: 1},
		{Id: "q-0003", State: wshrpc.RunQueueState_Blocked, At: tonight - 2*3600_000, Reason: "Missed 20:00", Title: "Missed", QueuedTs: 1},
		{Id: "q-0004", State: wshrpc.RunQueueState_Waiting, At: now - 1, Title: "Due", QueuedTs: 1},
	}
	lines := runsQueueLines(queue, queue, false, now)
	if len(lines) != 4 {
		t.Fatalf("lines = %q", lines)
	}
	if !strings.Contains(lines[0], "at "+label) || strings.Contains(lines[0], "queued #") {
		t.Errorf("a timed entry is marked by its time: %q (want %q)", lines[0], "at "+label)
	}
	if !strings.Contains(lines[1], "at "+label+" · after 4f2a") {
		t.Errorf("a timed entry with an After names both: %q", lines[1])
	}
	if !strings.Contains(lines[2], "blocked: Missed 20:00") {
		t.Errorf("a missed entry reads as blocked with its reason: %q", lines[2])
	}
	if !strings.Contains(lines[3], "queued #3") {
		t.Errorf("an entry whose time has come reads by its place: %q", lines[3])
	}
}
