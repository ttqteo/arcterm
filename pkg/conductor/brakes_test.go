// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestStartBlocked(t *testing.T) {
	const now = int64(1_000_000)
	until := time.UnixMilli(now + 60_000).Local().Format(usageTimeLayout)
	cases := []struct {
		name string
		c    *waveobj.EffortConductor
		want string // the start of the refusal; "" for none
	}{
		{"no conductor", nil, ""},
		{"in its kickoff, whatever else is set", &waveobj.EffortConductor{PausedTs: 5, CheckIn: true, Stopped: true, UsageUntil: now + 1}, ""},
		{"driving", &waveobj.EffortConductor{HandoffTs: 9}, ""},
		{"finished, whatever else is set", &waveobj.EffortConductor{HandoffTs: 9, Finished: true, PausedTs: 5, CheckIn: true, Stopped: true, UsageUntil: now + 1}, ""},
		{"paused", &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 5}, "EC-CONDUCTOR-PAUSED: initiative e1 is paused, so nothing new starts; live runs and workers finish. The person resumes it (Resume on the initiative or in Waiting)"},
		{"at the check-in", &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true}, "EC-CONDUCTOR-CHECKIN: the initiative has grown to twice the chunks planned; it waits for the person's check-in (Keep going or Stop) before anything new starts"},
		{"stopped", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true}, "EC-CONDUCTOR-STOPPED: the person chose Stop at the check-in; start nothing, let live work finish, then finish (wsh effort finish)"},
		{"usage limit ahead", &waveobj.EffortConductor{HandoffTs: 9, UsageUntil: now + 60_000}, "EC-CONDUCTOR-USAGE: the account's usage limit is reached; starts resume after " + until},
		{"usage limit just ahead", &waveobj.EffortConductor{HandoffTs: 9, UsageUntil: now + 1}, "EC-CONDUCTOR-USAGE:"},
		{"usage limit reached the minute it resets", &waveobj.EffortConductor{HandoffTs: 9, UsageUntil: now}, ""},
		{"usage limit passed", &waveobj.EffortConductor{HandoffTs: 9, UsageUntil: now - 1}, ""},
		{"pause comes before the check-in", &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 5, CheckIn: true, Stopped: true, UsageUntil: now + 1}, "EC-CONDUCTOR-PAUSED:"},
		{"the check-in comes before stopped", &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, Stopped: true, UsageUntil: now + 1}, "EC-CONDUCTOR-CHECKIN:"},
		{"stopped comes before the usage limit", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true, UsageUntil: now + 1}, "EC-CONDUCTOR-STOPPED:"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := StartBlocked("e1", tc.c, now)
			switch {
			case tc.want == "" && err != nil:
				t.Fatalf("StartBlocked = %v, want nil", err)
			case tc.want != "" && err == nil:
				t.Fatalf("StartBlocked = nil, want %q", tc.want)
			case tc.want != "" && !strings.HasPrefix(err.Error(), tc.want):
				t.Fatalf("StartBlocked = %q, want it to start %q", err, tc.want)
			}
		})
	}
}

func TestNoteChunks(t *testing.T) {
	// a baseline of 3: the check-in is at 6 counted chunks
	three := func() *waveobj.EffortConductor { return &waveobj.EffortConductor{HandoffTs: 9, Baseline: 3} }
	chunks := func(status ...string) []waveobj.EffortChunk {
		var cs []waveobj.EffortChunk
		for i, s := range status {
			cs = append(cs, waveobj.EffortChunk{Label: string(rune('a' + i)), Status: s})
		}
		return cs
	}
	withLater := append(chunks("pending", "pending", "pending", "pending", "pending"), waveobj.EffortChunk{Label: "later", Status: "pending", Later: true})
	cases := []struct {
		name   string
		c      *waveobj.EffortConductor
		chunks []waveobj.EffortChunk
		want   bool
	}{
		{"no conductor", nil, chunks("pending", "pending", "pending", "pending", "pending", "pending"), false},
		{"exactly twice the baseline", three(), chunks("pending", "done", "active", "pending", "pending", "pending"), true},
		{"one below twice the baseline", three(), chunks("pending", "done", "active", "pending", "pending"), false},
		{"more than twice the baseline", three(), chunks("pending", "pending", "pending", "pending", "pending", "pending", "pending"), true},
		{"a proposed chunk does not count", three(), chunks("pending", "pending", "pending", "pending", "pending", "proposed"), false},
		{"a chunk saved for later does not count", three(), withLater, false},
		{"a skipped chunk does not count", three(), chunks("pending", "pending", "pending", "pending", "pending", "skipped"), false},
		{"done chunks count", three(), chunks("done", "done", "done", "done", "done", "done"), true},
		{"in its kickoff", &waveobj.EffortConductor{Baseline: 3}, chunks("pending", "pending", "pending", "pending", "pending", "pending"), false},
		{"no baseline", &waveobj.EffortConductor{HandoffTs: 9}, chunks("pending", "pending"), false},
		{"finished", &waveobj.EffortConductor{HandoffTs: 9, Baseline: 3, Finished: true}, chunks("pending", "pending", "pending", "pending", "pending", "pending"), false},
		{"stopped, at twice the baseline, stays unraised", &waveobj.EffortConductor{HandoffTs: 9, Baseline: 3, Stopped: true}, chunks("pending", "pending", "pending", "pending", "pending", "pending"), false},
		{"already at its check-in", &waveobj.EffortConductor{HandoffTs: 9, Baseline: 3, CheckIn: true}, chunks("pending", "pending", "pending", "pending", "pending", "pending"), false},
		{"paused still raises it", &waveobj.EffortConductor{HandoffTs: 9, Baseline: 3, PausedTs: 5}, chunks("pending", "pending", "pending", "pending", "pending", "pending"), true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var before waveobj.EffortConductor
			if tc.c != nil {
				before = *tc.c
			}
			got := NoteChunks(tc.c, tc.chunks)
			if got != tc.want {
				t.Fatalf("NoteChunks = %v, want %v", got, tc.want)
			}
			if tc.c == nil {
				return
			}
			// only CheckIn may change, and only when it was raised
			want := before
			want.CheckIn = before.CheckIn || tc.want
			if !conductorEqual(*tc.c, want) {
				t.Fatalf("record = %+v, want %+v", *tc.c, want)
			}
		})
	}
}

func TestAct(t *testing.T) {
	const now = int64(2_000_000)
	counted := []waveobj.EffortChunk{chunk("a", "done", ""), chunk("b", "pending", ""), chunk("c", "skipped", ""), chunk("d", "proposed", ""),
		{Label: "e", Status: "pending", Later: true}, chunk("f", "active", "")}
	cases := []struct {
		name     string
		c        *waveobj.EffortConductor
		action   string
		wantLine string
		wantErr  string // a piece of the refusal; "" for none
		want     waveobj.EffortConductor
	}{
		{name: "pause", c: &waveobj.EffortConductor{HandoffTs: 9}, action: "pause",
			want: waveobj.EffortConductor{HandoffTs: 9, PausedTs: now}},
		{name: "pause at the check-in keeps the check-in", c: &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true}, action: "pause",
			want: waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, PausedTs: now}},
		{name: "pause in the kickoff", c: &waveobj.EffortConductor{}, action: "pause", wantErr: "EC-CONDUCTOR-ACT: cannot pause: the conductor is still in its kickoff",
			want: waveobj.EffortConductor{}},
		{name: "pause when finished", c: &waveobj.EffortConductor{HandoffTs: 9, Finished: true}, action: "pause", wantErr: "EC-CONDUCTOR-ACT: cannot pause: the conductor is finished",
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true}},
		{name: "pause when already paused", c: &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 7}, action: "pause", wantErr: "EC-CONDUCTOR-ACT: cannot pause: the conductor is already paused",
			want: waveobj.EffortConductor{HandoffTs: 9, PausedTs: 7}},

		{name: "resume", c: &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 7}, action: "resume", wantLine: "initiative: resumed",
			want: waveobj.EffortConductor{HandoffTs: 9}},
		{name: "resume leaves the check-in standing", c: &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 7, CheckIn: true}, action: "resume", wantLine: "initiative: resumed",
			want: waveobj.EffortConductor{HandoffTs: 9, CheckIn: true}},
		{name: "resume when driving", c: &waveobj.EffortConductor{HandoffTs: 9}, action: "resume", wantErr: "EC-CONDUCTOR-ACT: cannot resume: the conductor is driving, not paused",
			want: waveobj.EffortConductor{HandoffTs: 9}},
		{name: "resume in the kickoff", c: &waveobj.EffortConductor{}, action: "resume", wantErr: "not paused",
			want: waveobj.EffortConductor{}},

		{name: "keep going when driving", c: &waveobj.EffortConductor{HandoffTs: 9, Baseline: 2}, action: "keep-going", wantErr: "EC-CONDUCTOR-ACT: cannot keep going: the conductor is driving, not at its check-in",
			want: waveobj.EffortConductor{HandoffTs: 9, Baseline: 2}},
		{name: "keep going when stopping", c: &waveobj.EffortConductor{HandoffTs: 9, Stopped: true}, action: "keep-going", wantErr: "stopping",
			want: waveobj.EffortConductor{HandoffTs: 9, Stopped: true}},

		{name: "stop", c: &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, Baseline: 2}, action: "stop", wantLine: "initiative: check-in: stop",
			want: waveobj.EffortConductor{HandoffTs: 9, Stopped: true, Baseline: 2}},
		{name: "stop when driving", c: &waveobj.EffortConductor{HandoffTs: 9}, action: "stop", wantErr: "EC-CONDUCTOR-ACT: cannot stop: the conductor is driving, not at its check-in",
			want: waveobj.EffortConductor{HandoffTs: 9}},
		{name: "stop twice", c: &waveobj.EffortConductor{HandoffTs: 9, Stopped: true}, action: "stop", wantErr: "stopping",
			want: waveobj.EffortConductor{HandoffTs: 9, Stopped: true}},

		{name: "ack clears every brake and keeps the record finished", c: &waveobj.EffortConductor{HandoffTs: 9, Finished: true, Landing: "main", Report: "done", PausedTs: 3, CheckIn: true, Stopped: true, UsageUntil: 8, Baseline: 2},
			action: "ack",
			want:   waveobj.EffortConductor{HandoffTs: 9, Finished: true, Landing: "main", Report: "done", Baseline: 2}},
		{name: "ack before the end", c: &waveobj.EffortConductor{HandoffTs: 9, Landing: "main"}, action: "ack", wantErr: "EC-CONDUCTOR-ACT: cannot acknowledge: the conductor is driving, not finished",
			want: waveobj.EffortConductor{HandoffTs: 9, Landing: "main"}},
		{name: "ack on the branch landing", c: &waveobj.EffortConductor{HandoffTs: 9, Finished: true, Landing: "branch", PausedTs: 3}, action: "ack", wantErr: `landing "branch"`,
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true, Landing: "branch", PausedTs: 3}},
		{name: "ack with no landing", c: &waveobj.EffortConductor{HandoffTs: 9, Finished: true}, action: "ack", wantErr: "EC-CONDUCTOR-ACT: cannot acknowledge",
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true}},

		{name: "unknown action", c: &waveobj.EffortConductor{HandoffTs: 9}, action: "explode", wantErr: `EC-CONDUCTOR-ACT: unknown action "explode"`,
			want: waveobj.EffortConductor{HandoffTs: 9}},
		{name: "no conductor", c: nil, action: "pause", wantErr: "EC-CONDUCTOR-ACT: the initiative has no conductor"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			line, err := Act(tc.c, tc.action, counted, now)
			if tc.wantErr == "" && err != nil {
				t.Fatalf("Act = %v, want no refusal", err)
			}
			if tc.wantErr != "" {
				if err == nil {
					t.Fatalf("Act = nil, want a refusal with %q", tc.wantErr)
				}
				if !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("Act = %q, want it to contain %q", err, tc.wantErr)
				}
				if !strings.HasPrefix(err.Error(), "EC-CONDUCTOR-ACT:") {
					t.Fatalf("Act = %q, want an EC-CONDUCTOR-ACT: refusal", err)
				}
				if line != "" {
					t.Fatalf("a refusal owes no line, got %q", line)
				}
			}
			if line != tc.wantLine {
				t.Fatalf("line = %q, want %q", line, tc.wantLine)
			}
			if tc.c == nil {
				return
			}
			if !conductorEqual(*tc.c, tc.want) {
				t.Fatalf("record = %+v, want %+v", *tc.c, tc.want)
			}
		})
	}
}

func TestActKeepGoingBaseline(t *testing.T) {
	chunks := []waveobj.EffortChunk{chunk("a", "done", ""), chunk("b", "pending", ""), chunk("c", "skipped", ""), chunk("d", "proposed", ""),
		{Label: "e", Status: "pending", Later: true}, chunk("f", "active", "")}
	c := &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, Baseline: 2, Planned: []string{"a", "b"}}
	line, err := Act(c, ActKeepGoing, chunks, 1)
	if err != nil {
		t.Fatal(err)
	}
	if line != "initiative: check-in: keep going" {
		t.Fatalf("line = %q", line)
	}
	if c.CheckIn {
		t.Fatal("keep going left the check-in raised")
	}
	if c.Baseline != 3 || !slices.Equal(c.Planned, []string{"a", "b", "f"}) {
		t.Fatalf("Baseline = %d, Planned = %v, want 3 and [a b f]: the counted chunks, not the skipped, proposed or later ones", c.Baseline, c.Planned)
	}
	// the new baseline is what the next check-in measures against, and Added names nothing the baseline took in
	if got := Added(c, chunks); len(got) != 0 {
		t.Fatalf("Added after keep going = %v, want none", got)
	}
	if NoteChunks(c, chunks) {
		t.Fatal("the check-in came back at once after Keep going")
	}
}

func TestActDoesNotAliasChunks(t *testing.T) {
	chunks := []waveobj.EffortChunk{chunk("a", "pending", "")}
	c := &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, Baseline: 1}
	if _, err := Act(c, ActKeepGoing, chunks, 1); err != nil {
		t.Fatal(err)
	}
	chunks[0].Label = "renamed"
	if c.Planned[0] != "a" {
		t.Fatalf("Planned = %v: it follows later edits to the chunk list", c.Planned)
	}
}

func TestFinish(t *testing.T) {
	cases := []struct {
		name    string
		c       *waveobj.EffortConductor
		report  string
		wantErr string
		want    waveobj.EffortConductor
	}{
		{name: "finishes", c: &waveobj.EffortConductor{HandoffTs: 9, Landing: "main"}, report: "All done.\nSee the PR.",
			want: waveobj.EffortConductor{HandoffTs: 9, Landing: "main", Finished: true, Report: "All done.\nSee the PR."}},
		{name: "clears the pause, the check-in and Stop", c: &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 3, CheckIn: true, Stopped: true, UsageUntil: 8}, report: "r",
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true, Report: "r", UsageUntil: 8}},
		{name: "finishes after Stop", c: &waveobj.EffortConductor{HandoffTs: 9, Stopped: true}, report: "stopped early",
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true, Report: "stopped early"}},
		{name: "before the hand-off", c: &waveobj.EffortConductor{}, report: "r", wantErr: "EC-CONDUCTOR-FINISH:",
			want: waveobj.EffortConductor{}},
		{name: "twice", c: &waveobj.EffortConductor{HandoffTs: 9, Finished: true, Report: "first"}, report: "second", wantErr: "EC-CONDUCTOR-FINISH:",
			want: waveobj.EffortConductor{HandoffTs: 9, Finished: true, Report: "first"}},
		{name: "no conductor", c: nil, report: "r", wantErr: "EC-CONDUCTOR-FINISH:"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := Finish(tc.c, tc.report)
			if tc.wantErr == "" && err != nil {
				t.Fatalf("Finish = %v, want no refusal", err)
			}
			if tc.wantErr != "" {
				if err == nil || !strings.HasPrefix(err.Error(), tc.wantErr) {
					t.Fatalf("Finish = %v, want a refusal starting %q", err, tc.wantErr)
				}
			}
			if tc.c != nil && !conductorEqual(*tc.c, tc.want) {
				t.Fatalf("record = %+v, want %+v", *tc.c, tc.want)
			}
		})
	}
}

func TestFinishCutsTheReport(t *testing.T) {
	const cap = 20 * 1024
	const suffix = "… (cut at 20 kB)"
	finish := func(report string) string {
		c := &waveobj.EffortConductor{HandoffTs: 9}
		if err := Finish(c, report); err != nil {
			t.Fatal(err)
		}
		return c.Report
	}
	t.Run("at the cap it is kept whole", func(t *testing.T) {
		report := strings.Repeat("a", cap)
		if got := finish(report); got != report {
			t.Fatalf("a report of exactly 20 kB was changed: %d bytes", len(got))
		}
	})
	t.Run("past the cap it is cut and says so, within the cap", func(t *testing.T) {
		got := finish(strings.Repeat("a", cap+500))
		if len(got) > cap {
			t.Fatalf("report is %d bytes, over the %d cap", len(got), cap)
		}
		if !strings.HasSuffix(got, suffix) {
			t.Fatalf("report ends %q, want %q", got[len(got)-30:], suffix)
		}
		if body := strings.TrimSuffix(got, suffix); body != strings.Repeat("a", len(body)) || len(body) == 0 {
			t.Fatalf("the kept text is not the head of the report: %d bytes", len(body))
		}
	})
	t.Run("the cut falls on a rune boundary", func(t *testing.T) {
		// 3-byte runes: whatever byte the cap falls on, no half rune is left
		for pad := range 3 {
			report := strings.Repeat("a", pad) + strings.Repeat("€", cap)
			got := finish(report)
			if !utf8.ValidString(got) {
				t.Fatalf("pad %d: the cut report is not valid UTF-8", pad)
			}
			if len(got) > cap || !strings.HasSuffix(got, suffix) {
				t.Fatalf("pad %d: %d bytes, suffix %v", pad, len(got), strings.HasSuffix(got, suffix))
			}
			if body := strings.TrimSuffix(got, suffix); !strings.HasPrefix(report, body) {
				t.Fatalf("pad %d: the kept text is not the head of the report", pad)
			}
		}
	})
	t.Run("an empty report is kept empty", func(t *testing.T) {
		if got := finish(""); got != "" {
			t.Fatalf("report = %q", got)
		}
	})
}

// conductorEqual compares two records field by field; the slices compare by content, nil equal to empty.
func conductorEqual(a, b waveobj.EffortConductor) bool {
	return a.Tab == b.Tab && a.Harness == b.Harness && a.Goal == b.Goal && a.Done == b.Done && a.NotDoing == b.NotDoing &&
		a.FailedIf == b.FailedIf && a.Landing == b.Landing && a.Baseline == b.Baseline && a.HandoffTs == b.HandoffTs &&
		slices.Equal(a.Pending, b.Pending) && slices.Equal(a.DueTold, b.DueTold) && a.PausedTs == b.PausedTs &&
		a.CheckIn == b.CheckIn && a.Finished == b.Finished && a.Stopped == b.Stopped && a.UsageUntil == b.UsageUntil &&
		a.Report == b.Report && slices.Equal(a.Planned, b.Planned)
}
