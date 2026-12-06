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
	got := initiativeItems([]*waveobj.Effort{e}, nil, 0)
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
	got := initiativeItems([]*waveobj.Effort{e}, nil, 0)
	if len(got) != 1 || got[0].WaitingSince != 7 {
		t.Fatalf("no chunk time: items = %+v", got)
	}
	e = condEffort("e1", "active", c, chunkAt("A", "done", 12), chunkAt("S", "skipped", 30), chunkAt("B", "pending", 20))
	got = initiativeItems([]*waveobj.Effort{e}, nil, 0)
	if len(got) != 1 || got[0].WaitingSince != 30 {
		t.Fatalf("newest chunk: items = %+v", got)
	}
}

// a hand-off made before the planned labels were kept has nothing to compare with: the Why leaves the labels out
func TestInitiativeItemsCheckInWithoutPlanned(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Baseline: 1, CheckIn: true}
	e := condEffort("e1", "active", c, chunkAt("A", "done", 1), chunkAt("B", "pending", 2))
	got := initiativeItems([]*waveobj.Effort{e}, nil, 0)
	if len(got) != 1 {
		t.Fatalf("items = %+v", got)
	}
	if want := "Keep going plans on from 2; Stop has the conductor finish."; got[0].Why != want {
		t.Fatalf("why = %q, want %q", got[0].Why, want)
	}
	// every counted chunk was planned: nothing was added, and there is nothing to name
	c.Planned = []string{"A", "B"}
	got = initiativeItems([]*waveobj.Effort{e}, nil, 0)
	if len(got) != 1 || strings.Contains(got[0].Why, "Added since") {
		t.Fatalf("nothing added: items = %+v", got)
	}
}

func TestInitiativeItemsDone(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "main", Finished: true,
		Report: "\n  Shipped the rail.  \nSecond line the card leaves out."}
	e := condEffort("e1", "active", c, chunkAt("A", "done", 1))
	got := initiativeItems([]*waveobj.Effort{e}, nil, 0)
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
	got = initiativeItems([]*waveobj.Effort{e}, nil, 0)
	if len(got) != 1 || got[0].Text != "The conductor finished" {
		t.Fatalf("empty report: items = %+v", got)
	}
}

// a finished conductor on the branch landing waits on the review card, not the done one; with no branch on its record
// (the landing was never set, or the branch is merged) there is nothing to review either
func TestInitiativeItemsDoneOnlyForMainLanding(t *testing.T) {
	for _, landing := range []string{"branch", ""} {
		c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: landing, Finished: true, Report: "done"}
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c)}, nil, 0); len(got) != 0 {
			t.Fatalf("landing %q: items = %+v", landing, got)
		}
	}
}

const (
	reviewNow  = int64(1_800_000_000_000)
	reviewHour = int64(60 * 60 * 1000)
)

// reviewConductor is a conductor that finished on its branch, which was last merged with main three hours ago
func reviewConductor() *waveobj.EffortConductor {
	return &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "branch", Finished: true, Report: "done",
		Branch: "wave/init-e6cc6bed", BaseBranch: "main", DiffStat: "4 files changed, 90 insertions(+)", SyncedTs: reviewNow - 3*reviewHour}
}

func TestInitiativeItemsReview(t *testing.T) {
	later := chunkAt("L", "done", 5)
	later.Later = true
	// the count is the chunks that are done: not a pending, skipped or proposed one, nor one saved for later; the card
	// waits since the newest chunk changed, whatever its status
	e := condEffort("e1", "active", reviewConductor(),
		chunkAt("A", "done", 10), chunkAt("B", "done", 30), chunkAt("C", "skipped", 20), chunkAt("D", "pending", 25),
		chunkAt("P", "proposed", 15), later)
	got := initiativeItems([]*waveobj.Effort{e}, nil, reviewNow)
	want := []wshrpc.AttentionItem{{
		Kind:         AttentionInitiativeReview,
		Key:          "initiative-review:e1",
		Source:       "Nav rail",
		Text:         "wave/init-e6cc6bed → main · 2 chunks · 4 files changed, 90 insertions(+)",
		Action:       "Review",
		ORef:         "effort:e1",
		EffortOID:    "e1",
		WaitingSince: 30,
		Why:          "Main last merged in 3 hours ago.",
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("items = %+v\nwant   %+v", got, want)
	}
}

func TestInitiativeItemsReviewText(t *testing.T) {
	c := reviewConductor()
	one := condEffort("e1", "active", c, chunkAt("A", "done", 10))
	// one chunk reads as one, and a branch git found no difference on has no size to add
	c.DiffStat = ""
	got := initiativeItems([]*waveobj.Effort{one}, nil, reviewNow)
	if len(got) != 1 || got[0].Text != "wave/init-e6cc6bed → main · 1 chunk" {
		t.Fatalf("one chunk, no size: items = %+v", got)
	}
	// a hand-off that never finished a chunk still has a card: the Merge refuses with its own words
	got = initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c)}, nil, reviewNow)
	if len(got) != 1 || got[0].Text != "wave/init-e6cc6bed → main · 0 chunks" || got[0].WaitingSince != 7 {
		t.Fatalf("no chunks: items = %+v", got)
	}
}

func TestInitiativeItemsReviewWhy(t *testing.T) {
	cases := []struct {
		name     string
		syncedTs int64
		hold     string
		want     string
	}{
		{"never merged in", 0, "", "Main has not been merged in yet."},
		{"under a minute", reviewNow - 20_000, "", "Main last merged in under a minute ago."},
		{"one minute", reviewNow - 60_000, "", "Main last merged in 1 minute ago."},
		{"minutes", reviewNow - 45*60_000, "", "Main last merged in 45 minutes ago."},
		{"one hour", reviewNow - reviewHour - 5, "", "Main last merged in 1 hour ago."},
		{"hours", reviewNow - 23*reviewHour, "", "Main last merged in 23 hours ago."},
		{"one day", reviewNow - 24*reviewHour, "", "Main last merged in 1 day ago."},
		{"days", reviewNow - 9*24*reviewHour - 5, "", "Main last merged in 9 days ago."},
		// a clock that reads before the merge (a record written on a machine whose clock ran ahead) is not a negative age
		{"from the future", reviewNow + reviewHour, "", "Main last merged in under a minute ago."},
		{"a hold", reviewNow - 3*reviewHour, "a run is landing in arcterm; Merge again once it has",
			"Main last merged in 3 hours ago. Last Merge held: a run is landing in arcterm; Merge again once it has."},
		// the hold's first line only: a failed Verify's tail is not a card's text; no second full stop after a reason that has one
		{"a hold that ends in a stop and runs on", reviewNow - 3*reviewHour, "Verify failed on the merged result.\n  --- FAIL: TestX\n  more",
			"Main last merged in 3 hours ago. Last Merge held: Verify failed on the merged result."},
		{"a hold and no merge yet", 0, "the checkout has edits", "Main has not been merged in yet. Last Merge held: the checkout has edits."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			c := reviewConductor()
			c.SyncedTs, c.MergeHold = tc.syncedTs, tc.hold
			got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c, chunkAt("A", "done", 1))}, nil, reviewNow)
			if len(got) != 1 || got[0].Why != tc.want {
				t.Fatalf("why = %+v, want %q", got, tc.want)
			}
		})
	}
}

// the card is for an initiative waiting on its Merge, no other: not one still driving, not one that finished on main
// (the done card), not one whose branch is merged, and not a done or archived one
func TestInitiativeItemsReviewOnlyWhileReviewing(t *testing.T) {
	driving := reviewConductor()
	driving.Finished = false
	main := reviewConductor()
	main.Landing, main.Branch = "main", ""
	merged := reviewConductor()
	merged.Branch = ""
	for name, c := range map[string]*waveobj.EffortConductor{"driving": driving, "main landing": main, "merged branch": merged} {
		for _, it := range initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c, chunkAt("A", "done", 1))}, nil, reviewNow) {
			if it.Kind == AttentionInitiativeReview {
				t.Errorf("%s: raised a review card: %+v", name, it)
			}
		}
	}
	for _, status := range []string{"done", "archived"} {
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", status, reviewConductor(), chunkAt("A", "done", 1))}, nil, reviewNow); len(got) != 0 {
			t.Errorf("status %s: items = %+v", status, got)
		}
	}
	// it is the review card and no done card: the Merge is what closes it
	got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", reviewConductor(), chunkAt("A", "done", 1))}, nil, reviewNow)
	if want := []string{AttentionInitiativeReview}; !reflect.DeepEqual(initiativeKinds(got), want) {
		t.Errorf("kinds = %v, want %v", initiativeKinds(got), want)
	}
	// a paused initiative (its status, not the conductor's brake) still waits for its Merge
	got = initiativeItems([]*waveobj.Effort{condEffort("e1", "paused", reviewConductor(), chunkAt("A", "done", 1))}, nil, reviewNow)
	if want := []string{AttentionInitiativeReview}; !reflect.DeepEqual(initiativeKinds(got), want) {
		t.Errorf("a paused initiative: kinds = %v, want %v", initiativeKinds(got), want)
	}
}

// the builder passes its clock: the age is read off AttentionInput.NowMs, and the card stands with the other initiative cards
func TestInitiativeItemsReviewFromTheBuilder(t *testing.T) {
	review := condEffort("e-review", "active", reviewConductor(), chunkAt("A", "done", 500))
	paused := condEffort("e-paused", "active", &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, PausedTs: 900})
	items := BuildAttention(AttentionInput{Efforts: []*waveobj.Effort{paused, review}, NowMs: reviewNow})
	var keys []string
	for _, it := range items {
		keys = append(keys, it.Key)
	}
	if want := []string{"initiative-review:e-review", "initiative-paused:e-paused"}; !reflect.DeepEqual(keys, want) {
		t.Fatalf("keys = %v, want %v", keys, want)
	}
	if want := "Main last merged in 3 hours ago."; items[0].Why != want {
		t.Errorf("why = %q, want %q", items[0].Why, want)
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
	got := initiativeItems([]*waveobj.Effort{e}, chans, 0)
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
	if got := initiativeItems([]*waveobj.Effort{e}, one, 0); len(got) != 1 || got[0].Why != "1 run still working" {
		t.Fatalf("one run: items = %+v", got)
	}
	if got := initiativeItems([]*waveobj.Effort{e}, nil, 0); len(got) != 1 || got[0].Why != "nothing live" {
		t.Fatalf("no runs: items = %+v", got)
	}
	// a record that names no tab matches no run: a run started from the cockpit has an empty origin too
	c.Tab = ""
	if got := initiativeItems([]*waveobj.Effort{e}, chans, 0); len(got) != 1 || got[0].Why != "nothing live" {
		t.Fatalf("no tab: items = %+v", got)
	}
}

// every card an initiative raises names the initiative's project (a registry name), so the strip can scope it without a
// channel; an initiative with no project names none
func TestInitiativeItemsProject(t *testing.T) {
	cases := []struct {
		kind string
		c    *waveobj.EffortConductor
	}{
		{AttentionInitiativeCheckIn, &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Baseline: 1, CheckIn: true}},
		{AttentionInitiativeDone, &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "main", Finished: true, Report: "done"}},
		{AttentionInitiativeReview, reviewConductor()},
		{AttentionInitiativePaused, &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, PausedTs: 555}},
	}
	for _, tc := range cases {
		for _, project := range []string{"arcterm", ""} {
			e := condEffort("e1", "active", tc.c, chunkAt("A", "done", 1), chunkAt("B", "pending", 2))
			e.Project = project
			got := initiativeItems([]*waveobj.Effort{e}, nil, reviewNow)
			if len(got) != 1 || got[0].Kind != tc.kind {
				t.Fatalf("%s: items = %+v", tc.kind, got)
			}
			if got[0].Project != project {
				t.Errorf("%s with project %q: item.Project = %q", tc.kind, project, got[0].Project)
			}
		}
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
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", c, chunkAt("A", "pending", 1))}, nil, 0); len(got) != 0 {
			t.Errorf("%s: items = %+v", name, got)
		}
	}
	// nor does an initiative the person drives, or a nil entry
	if got := initiativeItems([]*waveobj.Effort{condEffort("e1", "active", nil), nil}, nil, 0); len(got) != 0 {
		t.Errorf("no conductor: items = %+v", got)
	}
}

// an acknowledged (done) or archived initiative raises nothing, whatever its record still says; a paused one still does
func TestInitiativeItemsSkipDoneAndArchived(t *testing.T) {
	c := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 100, Landing: "main", Finished: true, PausedTs: 5, CheckIn: true, Baseline: 1,
		Report: "done"}
	for _, status := range []string{"done", "archived"} {
		if got := initiativeItems([]*waveobj.Effort{condEffort("e1", status, c, chunkAt("A", "done", 1), chunkAt("B", "done", 2))}, nil, 0); len(got) != 0 {
			t.Errorf("status %s: items = %+v", status, got)
		}
	}
	got := initiativeItems([]*waveobj.Effort{condEffort("e1", "paused", c, chunkAt("A", "done", 1), chunkAt("B", "done", 2))}, nil, 0)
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
