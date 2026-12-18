// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package runqueue

import (
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func mkRun(id, status string, mods ...func(*waveobj.Run)) *waveobj.Run {
	r := &waveobj.Run{ID: id, OID: id, Goal: "goal " + id, Status: status}
	for _, m := range mods {
		m(r)
	}
	return r
}

func withLand(state, reason string, dirty bool) func(*waveobj.Run) {
	return func(r *waveobj.Run) { r.Land = &waveobj.RunLand{State: state, Reason: reason, Dirty: dirty} }
}

func withGoal(goal string) func(*waveobj.Run) { return func(r *waveobj.Run) { r.Goal = goal } }

func runMap(runs ...*waveobj.Run) map[string]*waveobj.Run {
	m := map[string]*waveobj.Run{}
	for _, r := range runs {
		m[r.ID] = r
	}
	return m
}

// testNow is Friday 2026-12-18 20:00 on a clock 7 hours ahead of UTC: the time rules read the day on now's clock.
var testNow = time.Date(2026, 12, 18, 20, 0, 0, 0, time.FixedZone("ICT", 7*3600))

// mkEntry is a waiting entry after the ids given; an empty id is no After.
func mkEntry(id string, after ...string) wshrpc.RunQueueEntry {
	e := wshrpc.RunQueueEntry{Id: id, Title: "plan " + id, State: wshrpc.RunQueueState_Waiting}
	for _, a := range after {
		if a != "" {
			e.After = append(e.After, a)
		}
	}
	return e
}

func blockedEntry(id, after, reason string) wshrpc.RunQueueEntry {
	e := mkEntry(id, after)
	e.State = wshrpc.RunQueueState_Blocked
	e.Reason = reason
	return e
}

// blockedOnRun is an entry blocked by the outcome of the run it waits After.
func blockedOnRun(id, after, reason string) wshrpc.RunQueueEntry {
	e := blockedEntry(id, after, reason)
	e.BlockedOn = after
	return e
}

func TestTopLevel(t *testing.T) {
	cases := []struct {
		name string
		mod  func(*waveobj.Run)
		want bool
	}{
		{"plain run", func(*waveobj.Run) {}, true},
		{"lead-spawned child", func(r *waveobj.Run) { r.ParentLeadORef = "tab:abc" }, false},
		{"task worker", func(r *waveobj.Run) { r.TaskId = "t-1" }, false},
		{"stage session", func(r *waveobj.Run) { r.StageRole = "verifier" }, false},
		{"task reviewer", func(r *waveobj.Run) { r.Review = true }, false},
	}
	for _, c := range cases {
		if got := TopLevel(mkRun("r", "executing", c.mod)); got != c.want {
			t.Errorf("%s: TopLevel = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestActive(t *testing.T) {
	runs := []*waveobj.Run{
		mkRun("planning", "planning"),
		mkRun("review", "awaiting-review"),
		mkRun("exec", "executing"),
		mkRun("blocked", "blocked"),
		mkRun("done", "done"),
		mkRun("done-held", "done", withLand("held", "conflict", false)),
		mkRun("cancelled", "cancelled"),
		mkRun("child", "executing", func(r *waveobj.Run) { r.ParentLeadORef = "tab:abc" }),
		mkRun("task", "executing", func(r *waveobj.Run) { r.TaskId = "t-1" }),
		mkRun("stage", "executing", func(r *waveobj.Run) { r.StageRole = "plan-reviewer" }),
		mkRun("reviewer", "executing", func(r *waveobj.Run) { r.Review = true }),
		nil,
	}
	if got := Active(runs); got != 4 {
		t.Errorf("Active = %d, want 4 (planning, awaiting-review, executing, blocked)", got)
	}
	if got := Active(nil); got != 0 {
		t.Errorf("Active(nil) = %d, want 0", got)
	}
}

// a paused run still holds its place against runs:maxactive: the queue starts nothing in its stead
func TestActiveCountsAPausedTopLevelRun(t *testing.T) {
	paused := func(r *waveobj.Run) { r.Pause = &waveobj.RunPause{PausedTs: 1, By: "auto"} }
	underPause := func(r *waveobj.Run) { r.ParentLeadORef = "tab:abc"; r.PausedUnder = "top" }
	runs := []*waveobj.Run{
		mkRun("top", "paused", paused),
		mkRun("child", "executing", underPause), // marked under the paused run, and not top-level
		mkRun("task", "executing", func(r *waveobj.Run) { r.TaskId = "t-1"; r.PausedUnder = "top" }),
	}
	if got := Active(runs); got != 1 {
		t.Errorf("Active = %d, want 1: the paused top-level run counts, the runs marked under it do not", got)
	}
}

func TestNextStartsNothingInThePlaceOfAPausedRun(t *testing.T) {
	runs := runMap(mkRun("p", "paused", func(r *waveobj.Run) { r.Pause = &waveobj.RunPause{PausedTs: 1, By: "auto"} }))
	start, _, _, _ := Next([]wshrpc.RunQueueEntry{mkEntry("q1", "")}, runs, 1, testNow)
	if start != "" {
		t.Fatalf("started %q while the one allowed run is paused", start)
	}
	start, _, _, _ = Next([]wshrpc.RunQueueEntry{mkEntry("q1", "")}, runs, 2, testNow)
	if start != "q1" {
		t.Fatalf("with a second slot free start = %q, want q1", start)
	}
}

func TestOutcome(t *testing.T) {
	cases := []struct {
		name       string
		run        *waveobj.Run
		final      bool
		landed     bool
		reason     string
		wantReason bool // whether reason is compared
	}{
		{"landed", mkRun("r", "done", withLand("landed", "", false)), true, true, "", true},
		{"held", mkRun("r", "done", withLand("held", "the final stage failed", false)), true, false, "the final stage failed", true},
		{"dirty hold lands by itself", mkRun("r", "done", withLand("held", "dirty checkout", true)), false, false, "", false},
		{"land pending", mkRun("r", "done", withLand("pending", "", false)), false, false, "", false},
		{"land queued behind another", mkRun("r", "done", withLand("queued", "", false)), false, false, "", false},
		{"land resolving a conflict", mkRun("r", "done", withLand("resolving", "", false)), false, false, "", false},
		{"done in the checkout", mkRun("r", "done"), true, true, "", true},
		{"done on a branch not yet landed", mkRun("r", "done", func(r *waveobj.Run) { r.LandPath = "/wt/wave-r" }), false, false, "", false},
		{"cancelled", mkRun("r", "cancelled"), true, false, "cancelled", true},
		{"running", mkRun("r", "executing"), false, false, "", false},
		{"planning", mkRun("r", "planning"), false, false, "", false},
		{"blocked mid-run", mkRun("r", "blocked"), false, false, "", false},
		{"nil", nil, false, false, "", false},
	}
	for _, c := range cases {
		final, landed, reason := Outcome(c.run)
		if final != c.final || landed != c.landed {
			t.Errorf("%s: Outcome = final %v landed %v, want final %v landed %v", c.name, final, landed, c.final, c.landed)
		}
		if c.wantReason && reason != c.reason {
			t.Errorf("%s: reason = %q, want %q", c.name, reason, c.reason)
		}
	}
}

func TestClampMaxActive(t *testing.T) {
	one, zero, neg := 1, 0, -2
	if got := ClampMaxActive(nil); got != 3 {
		t.Errorf("nil = %d, want the default 3", got)
	}
	if got := ClampMaxActive(&one); got != 1 {
		t.Errorf("1 = %d, want 1", got)
	}
	if got := ClampMaxActive(&zero); got != 0 {
		t.Errorf("0 = %d, want 0 (no cap)", got)
	}
	if got := ClampMaxActive(&neg); got != 0 {
		t.Errorf("-2 = %d, want 0", got)
	}
}

func execRuns(n int) []*waveobj.Run {
	var runs []*waveobj.Run
	for i := range n {
		runs = append(runs, mkRun("busy"+string(rune('a'+i)), "executing"))
	}
	return runs
}

func TestNext(t *testing.T) {
	landed := mkRun("landed", "done", withLand("landed", "", false), withGoal("Landed plan"))
	running := mkRun("running", "executing")
	held := mkRun("held", "done", withLand("held", "the final stage failed", false), withGoal("Learned additions"))
	dirty := mkRun("dirty", "done", withLand("held", "dirty checkout", true))
	cancelled := mkRun("cancelled", "cancelled", withGoal("Dropped plan"))
	checkout := mkRun("checkout", "done")

	cases := []struct {
		name      string
		entries   []wshrpc.RunQueueEntry
		runs      []*waveobj.Run
		maxActive int
		start     string
		block     map[string]string // entry id → reason
		blockOn   map[string]string // entry id → BlockedOn; an id left out must have none
		unblock   []string
	}{
		{
			name:      "under the cap starts the head",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", ""), mkEntry("q-b", "")},
			runs:      execRuns(2),
			maxActive: 3,
			start:     "q-a",
		},
		{
			name:      "cap reached starts nothing",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "")},
			runs:      execRuns(3),
			maxActive: 3,
			start:     "",
		},
		{
			name:      "no cap when maxActive is 0",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "")},
			runs:      execRuns(10),
			maxActive: 0,
			start:     "q-a",
		},
		{
			name:      "children do not count against the cap",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "")},
			runs:      append(execRuns(1), mkRun("t1", "executing", func(r *waveobj.Run) { r.TaskId = "t-1" }), mkRun("t2", "executing", func(r *waveobj.Run) { r.Review = true })),
			maxActive: 2,
			start:     "q-a",
		},
		{
			name:      "a done run with a held land holds no agents",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "")},
			runs:      []*waveobj.Run{held, dirty, running},
			maxActive: 2,
			start:     "q-a",
		},
		{
			name:      "after a landed run starts",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
			start:     "q-a",
		},
		{
			name:      "after a run done in the checkout starts",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "checkout")},
			runs:      []*waveobj.Run{checkout},
			maxActive: 3,
			start:     "q-a",
		},
		{
			name:      "after a landed run still waits for room",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed")},
			runs:      append(execRuns(3), landed),
			maxActive: 3,
			start:     "",
		},
		{
			name:      "after a running run is skipped and the next entry starts",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "running"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{running},
			maxActive: 3,
			start:     "q-b",
		},
		{
			name:      "after a held run is blocked with the hold's reason",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "held"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{held},
			maxActive: 3,
			start:     "q-b",
			block:     map[string]string{"q-a": "Learned additions was held: the final stage failed"},
			blockOn:   map[string]string{"q-a": "held"},
		},
		{
			name:      "after a dirty hold keeps waiting",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "dirty"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{dirty},
			maxActive: 3,
			start:     "q-b",
		},
		{
			name:      "after a cancelled run is blocked",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "cancelled")},
			runs:      []*waveobj.Run{cancelled},
			maxActive: 3,
			start:     "",
			block:     map[string]string{"q-a": "Dropped plan was cancelled"},
			blockOn:   map[string]string{"q-a": "cancelled"},
		},
		{
			name:      "after two landed runs starts",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "checkout")},
			runs:      []*waveobj.Run{landed, checkout},
			maxActive: 3,
			start:     "q-a",
		},
		{
			name:      "after two runs waits while the second still runs, and the entry behind it starts",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "running"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{landed, running},
			maxActive: 3,
			start:     "q-b",
		},
		{
			name:      "after two runs waits while the first still runs",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "running", "landed")},
			runs:      []*waveobj.Run{landed, running},
			maxActive: 3,
			start:     "",
		},
		{
			name:      "after two runs, one dirty hold, keeps waiting",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "dirty")},
			runs:      []*waveobj.Run{landed, dirty},
			maxActive: 3,
			start:     "",
		},
		{
			name:      "after two landed runs still waits for room",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "checkout")},
			runs:      append(execRuns(3), landed, checkout),
			maxActive: 3,
			start:     "",
		},
		{
			name:      "after two runs is blocked on the second when it ends held",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "held"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{landed, held},
			maxActive: 3,
			start:     "q-b",
			block:     map[string]string{"q-a": "Learned additions was held: the final stage failed"},
			blockOn:   map[string]string{"q-a": "held"},
		},
		{
			name:      "after two runs is blocked on the first when it is cancelled",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "cancelled", "landed")},
			runs:      []*waveobj.Run{cancelled, landed},
			maxActive: 3,
			block:     map[string]string{"q-a": "Dropped plan was cancelled"},
			blockOn:   map[string]string{"q-a": "cancelled"},
		},
		{
			name:      "a held run blocks the entry while the other run it waits after is still going",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "running", "held")},
			runs:      []*waveobj.Run{running, held},
			maxActive: 3,
			block:     map[string]string{"q-a": "Learned additions was held: the final stage failed"},
			blockOn:   map[string]string{"q-a": "held"},
		},
		{
			name:      "with two runs that never land, the first in the list names the block",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "cancelled", "held")},
			runs:      []*waveobj.Run{cancelled, held},
			maxActive: 3,
			block:     map[string]string{"q-a": "Dropped plan was cancelled"},
			blockOn:   map[string]string{"q-a": "cancelled"},
		},
		{
			name:      "after a landed run and a queued entry is never ready",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-b", "landed", "q-a"), mkEntry("q-a", "running")},
			runs:      []*waveobj.Run{landed, running},
			maxActive: 3,
			start:     "",
		},
		{
			name:      "an unknown id in the list blocks it with no run to lift it",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "landed", "gone"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
			start:     "q-b",
			block:     map[string]string{"q-a": "gone is not a run or a queued entry"},
		},
		{
			name: "an entry blocked on the second of two runs is unblocked when it has landed",
			entries: []wshrpc.RunQueueEntry{func() wshrpc.RunQueueEntry {
				e := blockedEntry("q-a", "", "Learned additions was held")
				e.After, e.BlockedOn = []string{"landed", "checkout"}, "checkout"
				return e
			}()},
			runs:      []*waveobj.Run{landed, checkout},
			maxActive: 3,
			unblock:   []string{"q-a"},
		},
		{
			name:      "after a queue entry is never ready",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-b", "q-a"), mkEntry("q-a", "running")},
			runs:      []*waveobj.Run{running},
			maxActive: 3,
			start:     "",
		},
		{
			name:      "after a queue entry does not hold up the entry behind it",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-b", "q-a"), mkEntry("q-a", ""), mkEntry("q-c", "")},
			maxActive: 3,
			start:     "q-a",
		},
		{
			name:      "after an unknown id is blocked",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "gone"), mkEntry("q-b", "")},
			maxActive: 3,
			start:     "q-b",
			block:     map[string]string{"q-a": "gone is not a run or a queued entry"},
		},
		{
			name:      "a blocked entry ahead is skipped and not blocked again",
			entries:   []wshrpc.RunQueueEntry{blockedEntry("q-a", "held", "kept"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{held},
			maxActive: 3,
			start:     "q-b",
		},
		{
			name:      "an entry blocked on a run that has landed since is unblocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "landed", "Landed plan was held"), mkEntry("q-b", "")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
			start:     "q-b", // q-a waits again; the caller evaluates once more to start it
			unblock:   []string{"q-a"},
		},
		{
			name:      "an entry blocked on a run done in the checkout is unblocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "checkout", "kept")},
			runs:      []*waveobj.Run{checkout},
			maxActive: 3,
			unblock:   []string{"q-a"},
		},
		{
			name:      "an entry blocked on a run that is still held stays blocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "held", "kept")},
			runs:      []*waveobj.Run{held},
			maxActive: 3,
		},
		{
			name:      "an entry blocked on a run whose land is queued or resolving stays blocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "queued", "kept"), blockedOnRun("q-b", "resolving", "kept")},
			runs:      []*waveobj.Run{mkRun("queued", "done", withLand("queued", "", false)), mkRun("resolving", "done", withLand("resolving", "", false))},
			maxActive: 3,
		},
		{
			name:      "an entry blocked on a run that was cancelled stays blocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "cancelled", "kept")},
			runs:      []*waveobj.Run{cancelled},
			maxActive: 3,
		},
		{
			name:      "an entry blocked on a run that cannot be read stays blocked",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "gone", "kept")},
			maxActive: 3,
		},
		{
			// a start that failed, a plan that is gone or an entry that was removed has no BlockedOn: unblocking it
			// would start it, fail it and block it again on every pass
			name:      "an entry blocked for another reason is not unblocked when its After run landed",
			entries:   []wshrpc.RunQueueEntry{blockedEntry("q-a", "landed", "route unavailable")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
		},
		{
			name:      "an unblocked entry is not also blocked again",
			entries:   []wshrpc.RunQueueEntry{blockedOnRun("q-a", "landed", "kept")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
			unblock:   []string{"q-a"},
		},
		{
			name:      "a run's title falls back to its id",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "bare")},
			runs:      []*waveobj.Run{mkRun("bare", "cancelled", withGoal(""))},
			maxActive: 3,
			block:     map[string]string{"q-a": "bare was cancelled"},
			blockOn:   map[string]string{"q-a": "bare"},
		},
		{
			name:      "a run's title is its goal's first line",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "multi")},
			runs:      []*waveobj.Run{mkRun("multi", "cancelled", withGoal("  First line  \nsecond line"))},
			maxActive: 3,
			block:     map[string]string{"q-a": "First line was cancelled"},
			blockOn:   map[string]string{"q-a": "multi"},
		},
		{
			name:      "a hold with no reason is named plainly",
			entries:   []wshrpc.RunQueueEntry{mkEntry("q-a", "bare")},
			runs:      []*waveobj.Run{mkRun("bare", "done", withLand("held", "", false), withGoal("Bare"))},
			maxActive: 3,
			block:     map[string]string{"q-a": "Bare was held"},
			blockOn:   map[string]string{"q-a": "bare"},
		},
		{
			name:      "an empty queue starts nothing",
			maxActive: 3,
			start:     "",
		},
	}
	for _, c := range cases {
		start, block, unblock, due := Next(c.entries, runMap(c.runs...), c.maxActive, testNow)
		if len(due) != 0 {
			t.Errorf("%s: due = %v, want none: no entry has a time", c.name, due)
		}
		if start != c.start {
			t.Errorf("%s: start = %q, want %q", c.name, start, c.start)
		}
		if len(unblock) != len(c.unblock) {
			t.Errorf("%s: unblock = %v, want %v", c.name, unblock, c.unblock)
		} else {
			for i, id := range c.unblock {
				if unblock[i] != id {
					t.Errorf("%s: unblock = %v, want %v", c.name, unblock, c.unblock)
					break
				}
			}
		}
		if len(block) != len(c.block) {
			t.Errorf("%s: block = %v, want %v", c.name, block, c.block)
			continue
		}
		for id, reason := range c.block {
			if block[id].Reason != reason {
				t.Errorf("%s: block[%s].Reason = %q, want %q", c.name, id, block[id].Reason, reason)
			}
			if block[id].On != c.blockOn[id] {
				t.Errorf("%s: block[%s].On = %q, want %q", c.name, id, block[id].On, c.blockOn[id])
			}
		}
	}
}

// atEntry is a waiting entry with a time, given as a time on testNow's clock.
func atEntry(id string, at time.Time, after ...string) wshrpc.RunQueueEntry {
	e := mkEntry(id, after...)
	e.At = at.UnixMilli()
	return e
}

func TestNextWithATime(t *testing.T) {
	landed := mkRun("landed", "done", withLand("landed", "", false))
	running := mkRun("running", "executing")
	tonight := testNow.Add(2 * time.Hour)
	cases := []struct {
		name      string
		entries   []wshrpc.RunQueueEntry
		runs      []*waveobj.Run
		maxActive int
		start     string
		block     map[string]string
		due       []string
	}{
		{
			name:      "before its time an entry does not start, and does not hold up the entry behind it",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", tonight), mkEntry("q-b")},
			maxActive: 3,
			start:     "q-b",
		},
		{
			name:      "at its time it starts like any entry, and is due so its time is cleared",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow)},
			maxActive: 3,
			start:     "q-a",
			due:       []string{"q-a"},
		},
		{
			name:      "its time came while the cap is full: it waits, due, and is not missed",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow.Add(-time.Minute))},
			runs:      []*waveobj.Run{running},
			maxActive: 1,
			due:       []string{"q-a"},
		},
		{
			name:      "first seen 15 minutes past its time it still starts",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow.Add(-MissedAfter))},
			maxActive: 3,
			start:     "q-a",
			due:       []string{"q-a"},
		},
		{
			name:      "first seen more than 15 minutes past its time it is missed, named by the time on now's day",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow.Add(-MissedAfter-time.Second)), mkEntry("q-b")},
			maxActive: 3,
			start:     "q-b",
			block:     map[string]string{"q-a": "Missed 19:44"},
		},
		{
			name:      "a time missed on another day names the day",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow.Add(-22*time.Hour))},
			maxActive: 3,
			block:     map[string]string{"q-a": "Missed Thu 22:00"},
		},
		{
			name:      "a missed time wins over an After still going",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow.Add(-time.Hour), "running")},
			runs:      []*waveobj.Run{running},
			maxActive: 3,
			block:     map[string]string{"q-a": "Missed 19:00"},
		},
		{
			name:      "with an After the entry waits for both: its time came, the run has not landed",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", testNow, "running")},
			runs:      []*waveobj.Run{running},
			maxActive: 3,
			due:       []string{"q-a"},
		},
		{
			name:      "with an After the entry waits for both: the run landed, its time is ahead",
			entries:   []wshrpc.RunQueueEntry{atEntry("q-a", tonight, "landed")},
			runs:      []*waveobj.Run{landed},
			maxActive: 3,
		},
		{
			name: "a blocked entry whose time comes is due, so it is not missed once it waits again",
			entries: []wshrpc.RunQueueEntry{func() wshrpc.RunQueueEntry {
				e := blockedEntry("q-a", "", "the start failed")
				e.At = testNow.UnixMilli()
				return e
			}()},
			maxActive: 3,
			due:       []string{"q-a"},
		},
		{
			name: "a blocked entry long past its time stays blocked for its own reason",
			entries: []wshrpc.RunQueueEntry{func() wshrpc.RunQueueEntry {
				e := blockedEntry("q-a", "", "the start failed")
				e.At = testNow.Add(-time.Hour).UnixMilli()
				return e
			}()},
			maxActive: 3,
		},
	}
	for _, c := range cases {
		start, block, _, due := Next(c.entries, runMap(c.runs...), c.maxActive, testNow)
		if start != c.start {
			t.Errorf("%s: start = %q, want %q", c.name, start, c.start)
		}
		if !slices.Equal(due, c.due) {
			t.Errorf("%s: due = %v, want %v", c.name, due, c.due)
		}
		if len(block) != len(c.block) {
			t.Errorf("%s: block = %v, want %v", c.name, block, c.block)
			continue
		}
		for id, reason := range c.block {
			if block[id].Reason != reason || block[id].On != "" {
				t.Errorf("%s: block[%s] = %+v, want reason %q and no run", c.name, id, block[id], reason)
			}
		}
	}
}

func TestAtLabel(t *testing.T) {
	at := func(d time.Duration) int64 { return testNow.Add(d).UnixMilli() }
	cases := []struct {
		name    string
		at      int64
		label   string
		withDay string
	}{
		{"later today", at(2 * time.Hour), "22:00", "Fri 22:00"},
		{"earlier today", at(-8 * time.Hour), "12:00", "Fri 12:00"},
		{"tomorrow", at(6 * time.Hour), "Sat 02:00", "Sat 02:00"},
		{"six days on", at(6*24*time.Hour + 2*time.Hour), "Thu 22:00", "Thu 22:00"},
		{"a week on names the date", at(7*24*time.Hour + 2*time.Hour), "Fri Dec 25 22:00", "Fri Dec 25 22:00"},
		{"yesterday", at(-22 * time.Hour), "Thu 22:00", "Thu 22:00"},
	}
	for _, c := range cases {
		if got := AtLabel(c.at, testNow); got != c.label {
			t.Errorf("%s: AtLabel = %q, want %q", c.name, got, c.label)
		}
		if got := AtDayLabel(c.at, testNow); got != c.withDay {
			t.Errorf("%s: AtDayLabel = %q, want %q", c.name, got, c.withDay)
		}
	}
	// the day is read on now's clock, not UTC's: 02:00 Saturday at +7 is 19:00 Friday in UTC
	if got := AtLabel(at(6*time.Hour), testNow.UTC()); got != "19:00" {
		t.Errorf("on a UTC clock AtLabel = %q, want 19:00", got)
	}
}
