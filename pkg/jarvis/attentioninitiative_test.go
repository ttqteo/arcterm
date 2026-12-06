// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// condEffort is an initiative with a conductor record; the chunks are the ones the tests name.
func condEffort(oid, status string, c *waveobj.EffortConductor, chunks ...waveobj.EffortChunk) *waveobj.Effort {
	return &waveobj.Effort{OID: oid, Title: "Nav rail", Status: status, Chunks: chunks, Conductor: c, UpdatedTs: 7}
}

func chunkAt(label, status string, updatedTs int64) waveobj.EffortChunk {
	return waveobj.EffortChunk{Label: label, Status: status, UpdatedTs: updatedTs}
}

func initiativeKinds(items []wshrpc.AttentionItem) []string {
	var out []string
	for _, it := range items {
		out = append(out, it.Kind)
	}
	return out
}

func TestInitiativeItemsCheckIn(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Baseline: 3, CheckIn: true, Planned: []string{"A", "B", "C"}}
	later := chunkAt("L", "pending", 90)
	later.Later = true
	// the count is ChunkTotal's: skipped, proposed and saved-for-later chunks are not in it
	e := condEffort("e1", "active", c,
		chunkAt("A", "done", 10), chunkAt("B", "done", 20), chunkAt("C", "active", 30),
		chunkAt("D", "pending", 50), chunkAt("E", "pending", 40), chunkAt("F", "pending", 45),
		chunkAt("S", "skipped", 80), chunkAt("P", "proposed", 85), later)
	got := initiativeItems([]*waveobj.Effort{e}, nil)
	want := []wshrpc.AttentionItem{{
		Kind:         AttentionInitiativeCheckIn,
		Key:          "initiative-checkin:e1:3",
		Source:       "Nav rail",
		Text:         "6 chunks, twice the 3 planned",
		Action:       "Decide",
		ORef:         "effort:e1",
		EffortOID:    "e1",
		WaitingSince: 90,
		Why:          "Added since the hand-off: D, E, F. Keep going plans on from 6; Stop has the conductor finish.",
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("items = %+v\nwant   %+v", got, want)
	}
}

// the check-in waits since the newest chunk, whatever its status, and since the initiative itself when no chunk has a time
func TestInitiativeItemsCheckInWaitingSince(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Baseline: 1, CheckIn: true}
	e := condEffort("e1", "active", c, chunkAt("A", "done", 0), chunkAt("B", "pending", 0))
	got := initiativeItems([]*waveobj.Effort{e}, nil)
	if len(got) != 1 || got[0].WaitingSince != 7 {
		t.Fatalf("no chunk time: items = %+v", got)
	}
	e = condEffort("e1", "active", c, chunkAt("A", "done", 12), chunkAt("S", "skipped", 30), chunkAt("B", "pending", 20))
	got = initiativeItems([]*waveobj.Effort{e}, nil)
	if len(got) != 1 || got[0].WaitingSince != 30 {
		t.Fatalf("newest chunk: items = %+v", got)
	}
}

// a hand-off made before the planned labels were kept has nothing to compare with: the Why leaves the labels out
func TestInitiativeItemsCheckInWithoutPlanned(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Baseline: 1, CheckIn: true}
	e := condEffort("e1", "active", c, chunkAt("A", "done", 1), chunkAt("B", "pending", 2))
	got := initiativeItems([]*waveobj.Effort{e}, nil)
	if len(got) != 1 {
		t.Fatalf("items = %+v", got)
	}
	if want := "Keep going plans on from 2; Stop has the conductor finish."; got[0].Why != want {
		t.Fatalf("why = %q, want %q", got[0].Why, want)
	}
	// every counted chunk was planned: nothing was added, and there is nothing to name
	c.Planned = []string{"A", "B"}
	got = initiativeItems([]*waveobj.Effort{e}, nil)
	if len(got) != 1 || strings.Contains(got[0].Why, "Added since") {
		t.Fatalf("nothing added: items = %+v", got)
	}
}

func TestInitiativeItemsDone(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "main", Finished: true,
		Report: "\n  Shipped the rail.  \nSecond line the card leaves out."}
	e := condEffort("e1", "active", c, chunkAt("A", "done", 1))
	got := initiativeItems([]*waveobj.Effort{e}, nil)
	want := []wshrpc.AttentionItem{{
		Kind:         AttentionInitiativeDone,
		Key:          "initiative-done:e1",
		Source:       "Nav rail",
		Text:         "Shipped the rail.",
		Action:       "Acknowledge",
		ORef:         "effort:e1",
		EffortOID:    "e1",
		WaitingSince: 7,
		Why:          "Acknowledge closes the initiative; Report opens it, where the report is.",
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("items = %+v\nwant   %+v", got, want)
	}
	// a report with no text still has a card
	c.Report = " \n "
	got = initiativeItems([]*waveobj.Effort{e}, nil)
	if len(got) != 1 || got[0].Text != "The conductor finished" {
		t.Fatalf("empty report: items = %+v", got)
	}
}

// a finished conductor that landed on a branch waits on the review card, which is spec 3's: this plan raises nothing
func TestInitiativeItemsDoneOnlyForMainLanding(t *testing.T) {
	for _, landing := range []string{"branch", ""} {
		c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: landing, Finished: true, Report: "done"}
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c)}, nil); len(got) != 0 {
			t.Fatalf("landing %q: items = %+v", landing, got)
		}
	}
}

func TestInitiativeItemsPaused(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, PausedTs: 555}
	e := condEffort("e1", "active", c, chunkAt("A", "pending", 1))
	run := func(id, origin, status string) *waveobj.Run {
		return &waveobj.Run{ID: id, OriginTabId: origin, Status: status}
	}
	chans := []AttentionChannel{
		{OID: "c1", Runs: []*waveobj.Run{
			run("r1", "t1", RunStatus_Executing),
			run("r2", "t1", RunStatus_Planning),
			run("r3", "t1", RunStatus_Done),      // over
			run("r4", "t1", RunStatus_Blocked),   // held: waits on its starter, not working
			run("r5", "t9", RunStatus_Executing), // another tab's
			run("r6", "", RunStatus_Executing),   // started from the cockpit
		}},
		{OID: "c2", Runs: []*waveobj.Run{run("r7", "t1", RunStatus_AwaitingReview)}},
	}
	got := initiativeItems([]*waveobj.Effort{e}, chans)
	want := []wshrpc.AttentionItem{{
		Kind:         AttentionInitiativePaused,
		Key:          "initiative-paused:e1",
		Source:       "Nav rail",
		Text:         "Paused",
		Action:       "Resume",
		ORef:         "effort:e1",
		EffortOID:    "e1",
		WaitingSince: 555,
		Why:          "3 runs still working",
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("items = %+v\nwant   %+v", got, want)
	}

	one := []AttentionChannel{{OID: "c1", Runs: []*waveobj.Run{run("r1", "t1", RunStatus_Executing)}}}
	if got := initiativeItems([]*waveobj.Effort{e}, one); len(got) != 1 || got[0].Why != "1 run still working" {
		t.Fatalf("one run: items = %+v", got)
	}
	if got := initiativeItems([]*waveobj.Effort{e}, nil); len(got) != 1 || got[0].Why != "nothing live" {
		t.Fatalf("no runs: items = %+v", got)
	}
	// a record that names no tab matches no run: a run started from the cockpit has an empty origin too
	c.Tab = ""
	if got := initiativeItems([]*waveobj.Effort{e}, chans); len(got) != 1 || got[0].Why != "nothing live" {
		t.Fatalf("no tab: items = %+v", got)
	}
}

func TestInitiativeItemsNoneForKickoffOrDriving(t *testing.T) {
	records := map[string]*waveobj.EffortConductor{
		"kickoff":                  {Tab: "t1"},
		"driving":                  {Tab: "t1", HandoffTs: 100, Baseline: 3, Landing: "main"},
		"stopping":                 {Tab: "t1", HandoffTs: 100, Baseline: 3, Landing: "main", Stopped: true},
		"waiting on a usage limit": {Tab: "t1", HandoffTs: 100, Landing: "main", UsageUntil: 9_000_000_000_000},
	}
	for name, c := range records {
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c, chunkAt("A", "pending", 1))}, nil); len(got) != 0 {
			t.Errorf("%s: items = %+v", name, got)
		}
	}
	// nor does an initiative the person drives, or a nil entry
	if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", nil), nil}, nil); len(got) != 0 {
		t.Errorf("no conductor: items = %+v", got)
	}
}

// an acknowledged (done) or archived initiative raises nothing, whatever its record still says; a paused one still does
func TestInitiativeItemsSkipDoneAndArchived(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "main", Finished: true, PausedTs: 5, CheckIn: true, Baseline: 1,
		Report: "done"}
	for _, status := range []string{"done", "archived"} {
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", status, c, chunkAt("A", "done", 1), chunkAt("B", "done", 2))}, nil); len(got) != 0 {
			t.Errorf("status %s: items = %+v", status, got)
		}
	}
	got := initiativeItems([]*waveobj.Effort{condEffort("e1", "paused", c, chunkAt("A", "done", 1), chunkAt("B", "done", 2))}, nil)
	if want := []string{AttentionInitiativeCheckIn, AttentionInitiativeDone, AttentionInitiativePaused}; !reflect.DeepEqual(initiativeKinds(got), want) {
		t.Errorf("a paused initiative: kinds = %v, want %v", initiativeKinds(got), want)
	}
}

// the cards block the initiative's work, as a queued start does: after the queued ones, before the plans to review
func TestBuildAttentionInitiativeOrder(t *testing.T) {
	planned := condEffort("e-plan", "active", nil, chunkAt("A", "done", 1), chunkAt("P", "proposed", 5))
	paused := condEffort("e-paused", "active", &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, PausedTs: 400})
	checkin := condEffort("e-checkin", "active",
		&waveobj.EffortConductor{Tab: "t2", HandoffTs: 100, Baseline: 1, CheckIn: true}, chunkAt("A", "done", 300), chunkAt("B", "pending", 300))
	done := condEffort("e-done", "active",
		&waveobj.EffortConductor{Tab: "t3", HandoffTs: 100, Landing: "main", Finished: true, Report: "ok"})
	done.UpdatedTs = 200
	items := BuildAttention(AttentionInput{
		Efforts: []*waveobj.Effort{planned, paused, checkin, done},
		Queue:   []wshrpc.RunQueueEntry{queueEntry("q1", "queued", wshrpc.RunQueueState_Blocked, "x", 999)},
	})
	var keys []string
	for _, it := range items {
		keys = append(keys, it.Key)
	}
	// queued first, then the initiative cards oldest first (key breaks the tie), then the plan
	want := []string{"run-queue-blocked:q1", "initiative-done:e-done", "initiative-checkin:e-checkin:1", "initiative-paused:e-paused", "plan-review:e-plan"}
	if !reflect.DeepEqual(keys, want) {
		t.Fatalf("keys = %v, want %v", keys, want)
	}
}

func TestBuildAttentionInitiativeFromChannelRuns(t *testing.T) {
	e := condEffort("e1", "active", &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, PausedTs: 400})
	items := BuildAttention(AttentionInput{
		Efforts:  []*waveobj.Effort{e},
		Channels: []AttentionChannel{{OID: "c1", Runs: []*waveobj.Run{{ID: "r1", OriginTabId: "t1", Status: RunStatus_Executing}}}},
	})
	if len(items) != 1 || items[0].Kind != AttentionInitiativePaused || items[0].Why != "1 run still working" {
		t.Fatalf("items = %+v", items)
	}
}
