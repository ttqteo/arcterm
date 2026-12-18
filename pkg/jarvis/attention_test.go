// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// heldRun is a run that waits on the human by its own row alone: its branch was not merged back.
func heldRun(id, goal string, completedTs int64) *waveobj.Run {
	return &waveobj.Run{
		ID:          id,
		Goal:        goal,
		CompletedTs: completedTs,
		Land:        &waveobj.RunLand{State: "held", Reason: "dirty"},
	}
}

func escalationMsg(id, askORef, workerORef, question string, ts int64) *waveobj.ChannelMessage {
	return escalationMsgFor(id, askORef, "1", workerORef, question, ts)
}

func escalationMsgFor(id, askORef, askId, workerORef, question string, ts int64) *waveobj.ChannelMessage {
	data, _ := json.Marshal(JarvisCardData{AskORef: askORef, AskId: askId, WorkerORef: workerORef, Question: question})
	return &waveobj.ChannelMessage{ID: id, Kind: "jarvis-escalation", Ts: ts, Data: string(data)}
}

func TestBuildAttentionFindsAHeldLandInANonActiveChannel(t *testing.T) {
	in := AttentionInput{Channels: []AttentionChannel{
		{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{heldRun("r1", "refactor auth", 500)}},
	}}
	items := BuildAttention(in)
	if len(items) != 1 {
		t.Fatalf("want 1 item, got %d: %+v", len(items), items)
	}
	got := items[0]
	if got.Kind != AttentionRunLandHeld || got.RunId != "r1" || got.ChannelId != "c1" ||
		got.ChannelName != "alpha" || got.Source != "refactor auth" ||
		got.Action != "Review" || got.WaitingSince != 500 {
		t.Fatalf("wrong held-land item: %+v", got)
	}
}

func TestBuildAttentionIgnoresARunWithNothingWaiting(t *testing.T) {
	run := &waveobj.Run{ID: "r1", Goal: "g", Status: "executing",
		Phases: []waveobj.RunPhase{{State: "running"}}}
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Runs: []*waveobj.Run{run}}}})
	if len(items) != 0 {
		t.Fatalf("want none, got %+v", items)
	}
}

func TestBuildAttentionCountsAnEscalationOnlyWhileItsAskIsPending(t *testing.T) {
	ch := AttentionChannel{OID: "c1", Name: "alpha",
		Messages: []*waveobj.ChannelMessage{escalationMsg("m1", "block:a", "tab:w", "Which order?", 900)}}

	none := BuildAttention(AttentionInput{Channels: []AttentionChannel{ch}})
	if len(none) != 0 {
		t.Fatalf("an answered escalation must not wait on anyone: %+v", none)
	}

	live := BuildAttention(AttentionInput{
		Channels:    []AttentionChannel{ch},
		PendingAsks: map[string]agentask.PendingAsk{"block:a": {AskId: "1", Ts: 900}},
		AskWorker:   map[string]string{"block:a": "worker-3"},
		AskChannel:  map[string]string{"block:a": "c1"},
	})
	if len(live) != 1 || live[0].Kind != AttentionEscalation || live[0].Text != "Which order?" ||
		live[0].Source != "worker-3" || live[0].WaitingSince != 900 {
		t.Fatalf("wrong escalation item: %+v", live)
	}
}

// an agent raises every ask on its one block oref, so an answered escalation must not come back when the
// same agent asks its next question: that one is waiting, the old card is not
func TestBuildAttentionDropsAnAnsweredEscalationWhenItsAgentAsksAgain(t *testing.T) {
	items := BuildAttention(AttentionInput{
		Channels: []AttentionChannel{{OID: "c1", Name: "alpha",
			Messages: []*waveobj.ChannelMessage{escalationMsgFor("m1", "block:a", "first", "tab:w", "Which landing?", 900)}}},
		PendingAsks: map[string]agentask.PendingAsk{"block:a": {AskId: "second", Ts: 2000,
			Questions: []baseds.AgentAskQuestion{{Question: "Spec review?"}}}},
		AskChannel: map[string]string{"block:a": "c1"},
		AskWorker:  map[string]string{"block:a": "lead"},
	})
	if len(items) != 1 || items[0].Kind != AttentionAsk || items[0].Text != "Spec review?" {
		t.Fatalf("want only the new ask, got %+v", items)
	}
}

// An escalated ask is ONE thing waiting, not two. See "Deviation from the spec" in the plan.
func TestBuildAttentionDoesNotCountAnEscalatedAskTwice(t *testing.T) {
	items := BuildAttention(AttentionInput{
		Channels: []AttentionChannel{{OID: "c1", Name: "alpha",
			Messages: []*waveobj.ChannelMessage{escalationMsg("m1", "block:a", "tab:w", "Q?", 900)}}},
		PendingAsks: map[string]agentask.PendingAsk{"block:a": {AskId: "1", Ts: 900}},
		AskChannel:  map[string]string{"block:a": "c1"},
		AskWorker:   map[string]string{"block:a": "worker-3"},
	})
	if len(items) != 1 || items[0].Kind != AttentionEscalation {
		t.Fatalf("want one escalation, got %+v", items)
	}
}

func TestGatherAttentionDropsAskForDeletedBlock(t *testing.T) {
	oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
	agentask.GlobalRegistry = agentask.MakeRegistry()
	agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{AskId: "orphan", Ts: 42})

	items, err := GatherAttentionFromLedger(context.Background(), nil, map[string][]*waveobj.Run{})
	if err != nil {
		t.Fatalf("gather attention: %v", err)
	}
	events := wps.Broker.ReadEventHistory(wps.Event_AgentAsk, oref, 1)
	if len(events) != 1 {
		t.Fatalf("deleted block must publish one clear event, got %d", len(events))
	}
	cleared, ok := events[0].Data.(baseds.AgentAskData)
	if !ok || !cleared.Cleared || cleared.AskId != "orphan" {
		t.Fatalf("clear event = %#v", events[0].Data)
	}
	if len(items) != 0 {
		t.Fatalf("deleted block must not remain in attention: %+v", items)
	}
	if _, ok := agentask.GlobalRegistry.Get(oref); ok {
		t.Fatal("deleted block's pending ask must be claimed")
	}
}

// The gather reads the initiatives as the store holds them, shared: it copies none of them (the clone of every effort on
// every poll was 6 GB of the 2026-12-10 profile) and changes none (the store hands the same objects to the next poll).
func TestGatherAttentionReadsTheEffortsSharedAndLeavesThemAlone(t *testing.T) {
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	ctx := context.Background()
	gather := func() []wshrpc.AttentionItem {
		t.Helper()
		items, err := GatherAttentionFromLedger(ctx, nil, map[string][]*waveobj.Run{})
		if err != nil {
			t.Fatalf("gather attention: %v", err)
		}
		return items
	}
	heavy := func(title, status string) *waveobj.Effort {
		e := &waveobj.Effort{Title: title, Status: status, Project: "/work/p",
			Notes:     []waveobj.EffortNote{{Ts: 1, Text: "kickoff"}},
			Events:    []waveobj.EffortEvent{{Ts: 1, Kind: "effort-created"}},
			Meta:      waveobj.MetaMapType{"nested": map[string]any{"k": "v", "list": []any{"x", "y"}}},
			Conductor: &waveobj.EffortConductor{Branch: "wave/x", BaseBranch: "main", Planned: []string{"a", "b"}}}
		for i := range 8 {
			e.Chunks = append(e.Chunks, waveobj.EffortChunk{Label: fmt.Sprintf("chunk %d", i), Status: "pending",
				Notes:    []waveobj.EffortNote{{Ts: 1, Text: "n"}, {Ts: 2, Text: "m"}},
				WorkRefs: []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:x"}}})
		}
		if err := effortstore.Create(ctx, e); err != nil {
			t.Fatal(err)
		}
		return e
	}

	// one initiative that raises a due chunk, a plan to review and a check-in: the readers that could write do their work
	e := heavy("in play", "active")
	if err := effortstore.Update(ctx, e.OID, func(s *waveobj.Effort) error {
		s.Chunks[0].Due = "2000-01-01"
		s.Chunks[1].Status = "proposed"
		s.Conductor.CheckIn = true
		s.Conductor.Baseline = 4
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	held, err := effortstore.GetAll(ctx) // copies, taken before the gather
	if err != nil || len(held) != 1 {
		t.Fatalf("want the one effort, got %v %v", held, err)
	}
	kinds := map[string]bool{}
	for _, it := range gather() {
		kinds[it.Kind] = true
	}
	for _, want := range []string{AttentionChunkDue, AttentionPlanReview, AttentionInitiativeCheckIn} {
		if !kinds[want] {
			t.Errorf("no %s item from an effort that raises one: %v", want, kinds)
		}
	}
	shared, err := effortstore.GetAllShared(ctx)
	if err != nil || len(shared) != 1 || !reflect.DeepEqual(held[0], shared[0]) {
		t.Fatalf("the gather changed a cached effort:\nbefore %+v\nafter  %+v (%v)", held[0], shared, err)
	}

	// thirty heavy initiatives that raise nothing (done) are listed, not copied: a copy of each is a thousand allocations
	few := testing.AllocsPerRun(3, func() { gather() })
	for i := range 30 {
		heavy(fmt.Sprintf("finished %d", i), "done")
	}
	many := testing.AllocsPerRun(3, func() { gather() })
	if many > few+500 {
		t.Errorf("a gather allocated %.0f times with one initiative and %.0f with thirty-one: it copies them", few, many)
	}
}

func TestBuildAttentionYieldsAStandaloneAskWithNoChannel(t *testing.T) {
	items := BuildAttention(AttentionInput{
		PendingAsks: map[string]agentask.PendingAsk{"block:z": {AskId: "9", Ts: 42}},
		AskWorker:   map[string]string{"block:z": "solo"},
	})
	if len(items) != 1 {
		t.Fatalf("want 1, got %+v", items)
	}
	if items[0].ChannelId != "" || items[0].Kind != AttentionAsk ||
		items[0].Action != "Answer" || items[0].WaitingSince != 42 {
		t.Fatalf("wrong standalone ask: %+v", items[0])
	}
}

func TestStandaloneAskCarriesTabORef(t *testing.T) {
	items := BuildAttention(AttentionInput{
		PendingAsks:   map[string]agentask.PendingAsk{"block:z": {AskId: "9", Ts: 42}},
		AskWorkerORef: map[string]string{"block:z": "tab:t1"},
	})
	if len(items) != 1 {
		t.Fatalf("want 1, got %+v", items)
	}
	got := items[0]
	if got.ORef != "tab:t1" || got.ChannelId != "" || got.Source != "agent" ||
		got.Why != "The agent is paused until you answer." {
		t.Fatalf("wrong standalone ask: %+v", got)
	}
}

func TestStandaloneAskWithoutTabHasNoORef(t *testing.T) {
	items := BuildAttention(AttentionInput{
		PendingAsks:   map[string]agentask.PendingAsk{"block:z": {AskId: "9", Ts: 42}},
		AskWorkerORef: map[string]string{"block:z": "block:z"},
	})
	if len(items) != 1 {
		t.Fatalf("want 1, got %+v", items)
	}
	got := items[0]
	if got.ORef != "" || got.Source != "worker" || got.Why != "worker is paused until you answer." {
		t.Fatalf("wrong standalone ask: %+v", got)
	}
}

func TestChannelAskUnchanged(t *testing.T) {
	items := BuildAttention(AttentionInput{
		Channels:      []AttentionChannel{{OID: "c1", Name: "alpha"}},
		PendingAsks:   map[string]agentask.PendingAsk{"block:a": {AskId: "1", Ts: 5}},
		AskChannel:    map[string]string{"block:a": "c1"},
		AskWorkerORef: map[string]string{"block:a": "tab:w"},
	})
	if len(items) != 1 {
		t.Fatalf("want 1, got %+v", items)
	}
	got := items[0]
	if got.ORef != "" || got.Source != "worker" || got.ChannelId != "c1" {
		t.Fatalf("wrong channel ask: %+v", got)
	}
}

func TestBuildAttentionOrdersByKindThenOldestFirst(t *testing.T) {
	in := AttentionInput{
		Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{
			heldRun("newer", "b", 800),
			heldRun("older", "a", 100),
		}}},
		PendingAsks: map[string]agentask.PendingAsk{"block:z": {AskId: "9", Ts: 50}},
		AskWorker:   map[string]string{"block:z": "solo"},
	}
	items := BuildAttention(in)
	if len(items) != 3 {
		t.Fatalf("want 3, got %+v", items)
	}
	// held lands before asks even though the ask is the oldest thing here
	if items[0].RunId != "older" || items[1].RunId != "newer" || items[2].Kind != AttentionAsk {
		t.Fatalf("wrong order: %+v", items)
	}
}

func TestBuildAttentionResolvesAnAskToItsOwningRun(t *testing.T) {
	run := &waveobj.Run{ID: "r1", Goal: "g", Status: "executing",
		Phases: []waveobj.RunPhase{{State: "running", WorkerOrefs: []string{"tab:w"}}}}
	items := BuildAttention(AttentionInput{
		Channels:      []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{run}}},
		PendingAsks:   map[string]agentask.PendingAsk{"block:a": {AskId: "1", Ts: 5}},
		AskChannel:    map[string]string{"block:a": "c1"},
		AskWorker:     map[string]string{"block:a": "worker-3"},
		AskWorkerORef: map[string]string{"block:a": "tab:w"},
	})
	if len(items) != 1 || items[0].RunId != "r1" {
		t.Fatalf("ask should carry its owning run: %+v", items)
	}
}

func TestAskAndEscalationCarryTheWorkerRunsInitiative(t *testing.T) {
	run := &waveobj.Run{
		ID:        "r9",
		EffortRef: &waveobj.RunEffortRef{EffortOID: "e-2", ChunkLabel: "backfill"},
		Phases:    []waveobj.RunPhase{{State: "running", WorkerOrefs: []string{"tab:w"}}},
	}
	in := AttentionInput{
		Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{run},
			Messages: []*waveobj.ChannelMessage{escalationMsg("m1", "block:a", "tab:w", "Which order?", 900)}}},
		PendingAsks: map[string]agentask.PendingAsk{
			"block:a": {AskId: "1", Ts: 900},
			"block:b": {AskId: "2", Ts: 950, Questions: []baseds.AgentAskQuestion{{Question: "Which DB?"}}},
		},
		AskChannel:    map[string]string{"block:a": "c1", "block:b": "c1"},
		AskWorker:     map[string]string{"block:a": "worker-3", "block:b": "worker-3"},
		AskWorkerORef: map[string]string{"block:a": "tab:w", "block:b": "tab:w"},
	}
	items := BuildAttention(in)
	if len(items) != 2 {
		t.Fatalf("want an escalation and an ask, got %+v", items)
	}
	esc, ask := items[0], items[1]
	if esc.Kind != AttentionEscalation || ask.Kind != AttentionAsk {
		t.Fatalf("wrong order: %+v", items)
	}
	for _, it := range items {
		if it.EffortOID != "e-2" || it.ChunkLabel != "backfill" || it.RunId != "r9" {
			t.Fatalf("%s lost its worker run's attribution: %+v", it.Kind, it)
		}
	}
	if esc.Why != "Jarvis escalated this instead of answering it; worker-3 is paused until it is decided." {
		t.Fatalf("escalation why-line: %q", esc.Why)
	}
	if ask.Why != "worker-3 is paused until you answer." {
		t.Fatalf("ask why-line: %q", ask.Why)
	}
}

// an item that names a run carries that run's origin tab, whatever its kind and whichever channel holds the run: the
// list names a run only by id, so the server, which holds the run, says whose it is. A run the cockpit started has no
// origin, an item with no run has none, and a run no channel holds has none to read.
func TestBuildAttentionOriginTab(t *testing.T) {
	gateRun := &waveobj.Run{ID: "run-1", Goal: "ship auth", Status: "executing", OriginTabId: "tab-lead"}
	heldRun := &waveobj.Run{ID: "run-held", Goal: "refactor", CompletedTs: 500, OriginTabId: "tab-held",
		Land: &waveobj.RunLand{State: "held", Reason: "dirty"}}
	escRun := &waveobj.Run{ID: "r9", OriginTabId: "tab-starter", Status: "executing",
		Phases: []waveobj.RunPhase{{State: "running", WorkerOrefs: []string{"tab:w"}}}}
	cockpitRun := &waveobj.Run{ID: "r5", Status: "executing",
		Phases: []waveobj.RunPhase{{State: "running", WorkerOrefs: []string{"tab:c"}}}}
	ghost := dagWithStatus("blocked")
	ghost.ID, ghost.RunID, ghost.ChannelId = "dag-ghost", "ghost", ""
	items := BuildAttention(AttentionInput{
		Channels: []AttentionChannel{
			{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{escRun, cockpitRun},
				Messages: []*waveobj.ChannelMessage{escalationMsg("m1", "block:a", "tab:w", "Which order?", 900)}},
			{OID: "ch-1", Name: "proj", Runs: []*waveobj.Run{gateRun, heldRun}},
		},
		Dags: []*waveobj.TaskGroup{dagWithStatus("awaiting-review"), ghost},
		PendingAsks: map[string]agentask.PendingAsk{
			"block:a": {AskId: "1", Ts: 900},
			"block:b": {AskId: "2", Ts: 950},
			"block:c": {AskId: "3", Ts: 960},
			"block:d": {AskId: "4", Ts: 970},
		},
		AskChannel:    map[string]string{"block:a": "c1", "block:b": "c1", "block:c": "c1"},
		AskWorker:     map[string]string{"block:a": "worker-3", "block:b": "worker-3", "block:c": "worker-5", "block:d": "solo"},
		AskWorkerORef: map[string]string{"block:a": "tab:w", "block:b": "tab:w", "block:c": "tab:c", "block:d": "tab:solo"},
	})
	got := map[string]string{}
	for _, it := range items {
		got[it.Kind+":"+it.RunId] = it.OriginTabId
	}
	want := map[string]string{
		AttentionDagGate + ":run-1":        "tab-lead",    // a gate, its run in another channel than the escalation's
		AttentionRunLandHeld + ":run-held": "tab-held",    // a held land
		AttentionEscalation + ":r9":        "tab-starter", // an escalation
		AttentionAsk + ":r9":               "tab-starter", // an ask of the same run
		AttentionAsk + ":r5":               "",            // a run the cockpit started
		AttentionAsk + ":":                 "",            // a standalone agent's ask names no run
		AttentionDagBlocked + ":ghost":     "",            // a run no channel holds
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("origin tabs = %v\nwant         %v\nitems = %+v", got, want, items)
	}
	// an item built from an initiative names no run, so it carries no origin tab
	e := dueEffort("e1", "active", dueChunk("re-measure", "pending", "2026-10-20"))
	for _, it := range BuildAttention(AttentionInput{Efforts: []*waveobj.Effort{e}, Today: "2026-10-21"}) {
		if it.RunId != "" || it.OriginTabId != "" {
			t.Fatalf("an item with no run: %+v", it)
		}
	}
}

func TestDagGateAndBlockedWhyCountSkippedTasksAsFinished(t *testing.T) {
	tasks := []waveobj.TaskNode{
		{ID: "t-1", State: "done"},
		{ID: "t-2", State: "skipped"},
		{ID: "t-3", Label: "merge", State: "done", Gate: true, LastActivity: 40},
		{ID: "t-4", State: "pending"},
	}
	gate := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{
		{ID: "d1", RunID: "r1", ChannelId: "c1", Status: "awaiting-review", Tasks: tasks, UpdatedTs: 40},
	}})
	if len(gate) != 1 || gate[0].Kind != AttentionDagGate {
		t.Fatalf("want one dag gate, got %+v", gate)
	}
	want := "3 of 4 tasks done. Everything downstream stays queued until this one is released."
	if gate[0].Why != want {
		t.Fatalf("dag-gate why-line:\n got %q\nwant %q", gate[0].Why, want)
	}

	blocked := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{
		{ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", Failures: 3, Tasks: tasks, UpdatedTs: 40},
	}})
	wantBlocked := "3 of 4 tasks done. The group stays stopped until you retry or skip."
	if blocked[0].Why != wantBlocked {
		t.Fatalf("dag-blocked why-line:\n got %q\nwant %q", blocked[0].Why, wantBlocked)
	}
}

func TestBlockedReviewFailedNamesTheReviewAndItsActions(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{
			{ID: "t-1", Label: "Restore the steering RPCs", State: "review-failed", ReviewNote: "reviewer gave no verdict within 20m0s"},
			{ID: "t-2", State: "pending"},
		},
	}}})
	if len(items) != 1 {
		t.Fatalf("items = %+v, want the one blocked dag", items)
	}
	it := items[0]
	if want := "Review of Restore the steering RPCs failed: reviewer gave no verdict within 20m0s"; it.Text != want {
		t.Fatalf("text = %q, want %q", it.Text, want)
	}
	for _, want := range []string{"0 of 2 tasks done.", "wsh jarvis dag approve t-1", "wsh jarvis dag sendback t-1"} {
		if !strings.Contains(it.Why, want) {
			t.Fatalf("why = %q, want %q in it", it.Why, want)
		}
	}
	if strings.Contains(it.Text+it.Why, "consecutive failures") {
		t.Fatalf("a review failure read as a failure count: %q / %q", it.Text, it.Why)
	}
	if it.TaskId != "t-1" || it.Retry {
		t.Fatalf("taskid/retry = %q/%v, want t-1/false", it.TaskId, it.Retry)
	}
}

func TestBlockedReviewFailedOutranksAMerge(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked",
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "blocked-merge"}, {ID: "t-2", State: "review-failed", ReviewNote: "two rounds failed"}},
	}}})
	if !strings.HasPrefix(items[0].Text, "Review of t-2 failed") || items[0].TaskId != "t-2" {
		t.Fatalf("got %q (task %q), want t-2's review first, as the digest ranks it", items[0].Text, items[0].TaskId)
	}
}

func TestBlockedFailedTaskNamesItsFailureNotACount(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", Failures: 1,
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "failed", LastFailureKind: "exited"}},
	}}})
	if items[0].Text != "t-1 failed: exited" || !strings.Contains(items[0].Why, "wsh jarvis dag retry t-1") || strings.Contains(items[0].Text, "consecutive") {
		t.Fatalf("got %q / %q", items[0].Text, items[0].Why)
	}
}

func TestBlockedWithNoNamedCauseListsTheTasks(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked",
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}, {ID: "t-2", State: "stalled"}},
	}}})
	if items[0].Text != "The group is blocked: t-2 is stalled" || !strings.Contains(items[0].Why, "wsh jarvis dag status") {
		t.Fatalf("got %q / %q", items[0].Text, items[0].Why)
	}
}

func TestBlockedWithNothingToNameSaysSo(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked",
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}, {ID: "t-2", State: "pending"}},
	}}})
	if items[0].Text != "The group is blocked." {
		t.Fatalf("text = %q, want no dangling list", items[0].Text)
	}
}

func TestBlockedMergeNamesWhereToFixIt(t *testing.T) {
	blocked := func(run *waveobj.Run, state string) string {
		t.Helper()
		items := BuildAttention(AttentionInput{
			Channels: []AttentionChannel{{OID: "c1", Runs: []*waveobj.Run{run}}},
			Dags: []*waveobj.TaskGroup{{
				ID: "d1", RunID: run.ID, ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
				Tasks: []waveobj.TaskNode{{ID: "t-2", State: state}},
			}},
		})
		if len(items) != 1 {
			t.Fatalf("items = %+v, want the one blocked dag", items)
		}
		return items[0].Why
	}
	tree := "/p/.waveterm/worktrees/r1"
	landed := &waveobj.Run{ID: "r1", ProjectPath: "/p", LandPath: tree}
	checkout := &waveobj.Run{ID: "r2", ProjectPath: "/p"}
	if why := blocked(landed, "blocked-merge"); !strings.Contains(why, "Resolve the conflict in "+tree+",") {
		t.Fatalf("why = %q, want it to name the landing tree", why)
	}
	if why := blocked(checkout, "blocked-merge"); !strings.Contains(why, "Resolve the conflict in the project checkout,") {
		t.Fatalf("why = %q, want the project checkout", why)
	}
	// a fix committed on the human's branch would leave the run's Verify failing
	if why := blocked(landed, "verify-failed"); !strings.Contains(why, "Commit a fix in "+tree+",") {
		t.Fatalf("why = %q, want it to name the landing tree", why)
	}
	if why := blocked(checkout, "verify-failed"); !strings.Contains(why, "Commit a fix in the project checkout,") {
		t.Fatalf("why = %q, want the project checkout", why)
	}
}

func TestDagItemsNameTheirTask(t *testing.T) {
	gate := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "awaiting-review", UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{{ID: "t-3", State: "done", Gate: true, LastActivity: 5}},
	}}})
	if len(gate) != 1 || gate[0].TaskId != "t-3" {
		t.Fatalf("dag gate = %+v, want TaskId t-3", gate)
	}
	failed := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d2", RunID: "r2", ChannelId: "c1", Status: "blocked", Failures: 2, UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}, {ID: "t-4", State: "failed"}},
	}}})
	if failed[0].TaskId != "t-4" || !failed[0].Retry {
		t.Fatalf("circuit break = %+v, want TaskId t-4 and Retry", failed[0])
	}
	merge := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d3", RunID: "r3", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{{ID: "t-2", State: "blocked-merge"}},
	}}})
	if merge[0].TaskId != "t-2" || merge[0].Retry {
		t.Fatalf("merge block = %+v, want TaskId t-2 and no Retry", merge[0])
	}
}

func TestBlockedFinalStageSaysWhatFailed(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}},
		Final: &waveobj.FinalStage{State: "failed", Round: 1, Detail: "Check `go vet ./...` failed (exit 1):\nvet: x.go:3: unreachable code"},
	}}})
	if len(items) != 1 {
		t.Fatalf("items = %+v, want the one blocked dag", items)
	}
	if want := "The final stage failed on the merged result: Check `go vet ./...` failed (exit 1)"; items[0].Text != want {
		t.Fatalf("text = %q, want %q", items[0].Text, want)
	}
	if !strings.Contains(items[0].Why, "wsh jarvis dag submit --round") {
		t.Fatalf("why = %q, want the fix round named", items[0].Why)
	}
}

// a step something outside killed judged nothing: the card asks for a rerun, which spends no round, not a fix round
func TestBlockedKilledFinalStageAsksForARerun(t *testing.T) {
	items := BuildAttention(AttentionInput{Dags: []*waveobj.TaskGroup{{
		ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
		Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}},
		Final: &waveobj.FinalStage{State: "failed", Round: 1, Killed: true, Detail: "Final `node scripts/cdp/final-verify.mjs` failed (killed from outside (exit 0xc000013a)):\nscenario 2 of 5"},
	}}})
	if len(items) != 1 {
		t.Fatalf("items = %+v, want the one blocked dag", items)
	}
	if want := "A step of the final stage was killed before it finished: Final `node scripts/cdp/final-verify.mjs` failed (killed from outside (exit 0xc000013a))"; items[0].Text != want {
		t.Fatalf("text = %q, want %q", items[0].Text, want)
	}
	if !strings.Contains(items[0].Why, "wsh runs rerun-final r1") || strings.Contains(items[0].Why, "--round") {
		t.Fatalf("why = %q, want the rerun named and no fix round", items[0].Why)
	}
}

func TestDagItemsLeaveWithTheirFinishedRun(t *testing.T) {
	dags := []*waveobj.TaskGroup{
		{ID: "d1", RunID: "r1", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
			Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done"}}, Final: &waveobj.FinalStage{State: "failed", Round: 2}},
		{ID: "d2", RunID: "r2", ChannelId: "c1", Status: "awaiting-review", UpdatedTs: 5,
			Tasks: []waveobj.TaskNode{{ID: "t-1", State: "done", Gate: true}}},
		{ID: "d3", RunID: "r3", ChannelId: "c1", Status: "blocked", UpdatedTs: 5,
			Tasks: []waveobj.TaskNode{{ID: "t-1", State: "failed"}}},
	}
	cancelled := finishedRun("r2", nil, nil)
	cancelled.Status = "cancelled"
	items := BuildAttention(AttentionInput{Dags: dags, Channels: []AttentionChannel{{OID: "c1", Runs: []*waveobj.Run{
		finishedRun("r1", nil, &waveobj.RunLand{State: "landed"}),
		cancelled,
		{ID: "r3", Status: "executing"},
	}}}})
	if len(items) != 1 || items[0].RunId != "r3" {
		t.Fatalf("items = %+v, want only the executing run's blocked dag", items)
	}
}

func finishedRun(id string, ev *waveobj.RunEvidence, land *waveobj.RunLand) *waveobj.Run {
	return &waveobj.Run{ID: id, Goal: "coupon codes", Status: "done", CompletedTs: 40, Evidence: ev, Land: land}
}

func itemsOfKind(items []wshrpc.AttentionItem, kind string) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, it := range items {
		if it.Kind == kind {
			out = append(out, it)
		}
	}
	return out
}

func TestUnverifiedRunNamesEachReasonUntilAcknowledged(t *testing.T) {
	unverified := &waveobj.RunEvidence{Verification: &waveobj.RunVerification{
		State: "unverified", Reasons: []string{"t-2: the timeout path has no test", "the plan has no Verify"},
	}}
	moved := &waveobj.RunLand{State: "landed", Notes: []string{"merged onto 2 commits that landed on main during the run; the combination was not verified"}}
	passed := &waveobj.RunEvidence{Verification: &waveobj.RunVerification{State: "passed"}}
	acked := finishedRun("r4", unverified, nil)
	acked.VerificationAckTs = 50
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{
		finishedRun("r1", unverified, nil),
		finishedRun("r2", passed, moved),
		finishedRun("r3", passed, &waveobj.RunLand{State: "landed"}),
		acked,
	}}}})
	got := itemsOfKind(items, AttentionRunUnverified)
	if len(got) != 2 || got[0].RunId != "r1" || got[1].RunId != "r2" {
		t.Fatalf("run-unverified items = %+v, want r1 and r2", got)
	}
	for _, want := range []string{"t-2: the timeout path has no test", "the plan has no Verify"} {
		if !strings.Contains(got[0].Why, want) {
			t.Fatalf("r1 why = %q, want %q named", got[0].Why, want)
		}
	}
	if !strings.Contains(got[1].Why, "merged onto 2 commits") {
		t.Fatalf("r2 why = %q, want the land note named", got[1].Why)
	}
	if got[0].Key != "run-unverified:r1" || got[0].ChannelId != "c1" || got[0].Action != "Accept" || !strings.Contains(got[0].Why, "wsh runs ack r1") {
		t.Fatalf("r1 item = %+v", got[0])
	}
}

func TestBuildAttentionLeavesOutABrainstormSessionRun(t *testing.T) {
	unverified := &waveobj.RunEvidence{Verification: &waveobj.RunVerification{State: "unverified", Reasons: []string{"no check"}}}
	check := finishedRun("r-check", unverified, &waveobj.RunLand{State: "held", Reason: "dirty"})
	check.StageRole = UsageRole_BuilderCheck
	judge := finishedRun("r-judge", unverified, &waveobj.RunLand{State: "held", Reason: "dirty"})
	judge.StageRole = UsageRole_BrainstormJudge
	quick := finishedRun("r-quick", unverified, nil)
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{check, judge, quick}}}})
	if len(items) != 1 || items[0].RunId != "r-quick" {
		t.Fatalf("items = %+v, want only the quick run's unverified item", items)
	}
}

func TestHeldLandSaysWhy(t *testing.T) {
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{
		finishedRun("r1", nil, &waveobj.RunLand{State: "held", Reason: "the checkout is on x, not main"}),
		finishedRun("r2", nil, &waveobj.RunLand{State: "pending"}),
		finishedRun("r3", nil, &waveobj.RunLand{State: "held", Reason: "the merge conflicts with main", Dismissed: true}),
	}}}})
	got := itemsOfKind(items, AttentionRunLandHeld)
	if len(got) != 1 || got[0].RunId != "r1" || got[0].Key != "run-land-held:r1" {
		t.Fatalf("run-land-held items = %+v, want r1", got)
	}
	if !strings.Contains(got[0].Text, "the checkout is on x, not main") || !strings.Contains(got[0].Why, "wsh runs land r1") {
		t.Fatalf("item = %+v, want the reason and the retry named", got[0])
	}
}

func TestHeldLandOnAFailedFinalNamesTheFailingStep(t *testing.T) {
	held := func(id string) *waveobj.Run {
		return finishedRun(id, nil, &waveobj.RunLand{State: "held", Reason: "the final stage failed"})
	}
	dag := func(runID string, final *waveobj.FinalStage) *waveobj.TaskGroup {
		return &waveobj.TaskGroup{OID: "g-" + runID, RunID: runID, Status: "blocked", Final: final}
	}
	shots := &waveobj.FinalStage{State: "failed", Round: 2, Detail: "Final `x` failed (exit 1):\n...", Shots: []waveobj.FinalShot{
		{Name: "launcher", Steps: []waveobj.FinalShotStep{
			{Step: "4. in Project, ArrowDown moves the pick", State: "pass"},
			{Step: "5. Terminal's digit picks it", State: "fail", Detail: "{}"},
			{Step: "9. Escape closes it", State: "fail"},
		}},
		{Name: "launcher-resume", Steps: []waveobj.FinalShotStep{{Step: "1. lists the session", State: "fail"}}},
	}}
	items := BuildAttention(AttentionInput{
		Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{held("r1"), held("r2"), held("r3")}}},
		Dags: []*waveobj.TaskGroup{
			dag("r1", shots),
			dag("r2", &waveobj.FinalStage{State: "failed", Detail: "Final `go test ./...` failed (exit 1):\n--- FAIL: TestX"}),
		},
	})
	got := itemsOfKind(items, AttentionRunLandHeld)
	if len(got) != 3 {
		t.Fatalf("run-land-held items = %+v, want 3", got)
	}
	byRun := map[string]wshrpc.AttentionItem{}
	for _, it := range got {
		byRun[it.RunId] = it
	}
	if r1 := byRun["r1"]; r1.Text != "The final stage failed at launcher, 5. Terminal's digit picks it (and 2 more steps)" {
		t.Fatalf("r1 text = %q, want the first failing step and the count of the rest", r1.Text)
	}
	if r2 := byRun["r2"]; r2.Text != "The final stage failed: Final `go test ./...` failed (exit 1)" {
		t.Fatalf("r2 text = %q, want the detail's first line without a steps manifest", r2.Text)
	}
	if r3 := byRun["r3"]; r3.Text != "The run's branch was not merged back: the final stage failed" {
		t.Fatalf("r3 text = %q, want the plain reason when the dag is not loaded", r3.Text)
	}
	for _, it := range got {
		// landing again only reads the same failed stage: the way out is the forced land, and no fix clears it
		if !strings.Contains(it.Why, "wsh runs land "+it.RunId+" --force") || strings.Contains(it.Why, "Clear the reason") {
			t.Fatalf("%s why = %q, want the forced land named and no clear-the-reason advice", it.RunId, it.Why)
		}
	}
}

// the held land's item carries the overlap the UI reads to offer Land anyway, and its why names the forced land with
// the files; a failed-final item and a staged-changes item read as they did
func TestLandHeldItemCarriesTheOverlap(t *testing.T) {
	overlapReason := "the checkout has unstaged edits to files the run changes: src/app.ts, docs/b.md"
	stagedReason := "the checkout has staged changes: a.go"
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{
		finishedRun("r-overlap", nil, &waveobj.RunLand{State: "held", Dirty: true, Reason: overlapReason, Overlap: []string{"src/app.ts", "docs/b.md"}}),
		finishedRun("r-staged", nil, &waveobj.RunLand{State: "held", Dirty: true, Reason: stagedReason}),
		finishedRun("r-final", nil, &waveobj.RunLand{State: "held", Reason: "the final stage failed"}),
	}}}})
	byRun := map[string]wshrpc.AttentionItem{}
	for _, it := range itemsOfKind(items, AttentionRunLandHeld) {
		byRun[it.RunId] = it
	}
	if len(byRun) != 3 {
		t.Fatalf("run-land-held items = %+v, want 3", byRun)
	}

	got := byRun["r-overlap"]
	wantWhy := "The work is on wave/r-overlap. It lands by itself once those edits are committed; Land anyway (`wsh runs land r-overlap --force --carry src/app.ts,docs/b.md`) lands it now and keeps them on top."
	if !slices.Equal(got.Overlap, []string{"src/app.ts", "docs/b.md"}) || got.Why != wantWhy || got.Reason != overlapReason {
		t.Fatalf("overlap item = overlap %v, why %q, reason %q; want the overlap and the new why", got.Overlap, got.Why, got.Reason)
	}
	if got.Text != "The run's branch was not merged back: "+overlapReason {
		t.Fatalf("overlap item text = %q, want the plain reason", got.Text)
	}

	staged := byRun["r-staged"]
	if staged.Overlap != nil || staged.Why != "The work is on wave/r-staged. It lands by itself once the checkout is clear (changes committed, stashed or moved aside, a merge, rebase or cherry-pick finished or aborted); `wsh runs land r-staged` tries now." {
		t.Fatalf("staged item = overlap %v, why %q, want no overlap and today's why", staged.Overlap, staged.Why)
	}

	final := byRun["r-final"]
	if final.Overlap != nil || !strings.Contains(final.Why, "Land anyway (`wsh runs land r-final --force`) lands it as it is") {
		t.Fatalf("failed-final item = overlap %v, why %q, want no overlap and today's why", final.Overlap, final.Why)
	}
}

// a file name with a space is one shell word and a comma inside a name must not split it into two files, so the
// printed --carry value is CSV (what the slice flag reads) inside POSIX quotes; ordinary names stay bare
func TestCarryArgRoundTrips(t *testing.T) {
	cases := []struct {
		files []string
		want  string
	}{
		{[]string{"src/app.ts"}, `src/app.ts`},
		{[]string{"src/app.ts", "src/b.ts"}, `src/app.ts,src/b.ts`},
		{[]string{"docs/My File.md"}, `"docs/My File.md"`},
		{[]string{"a,b.txt", "c.txt"}, `"\"a,b.txt\",c.txt"`},
		{[]string{`q"uote.txt`}, `"\"q\"\"uote.txt\""`},
		{[]string{"a$b.txt"}, `"a\$b.txt"`},
	}
	for _, c := range cases {
		if got := CarryArg(c.files); got != c.want {
			t.Errorf("CarryArg(%q) = %s, want %s", c.files, got, c.want)
		}
	}
	// the common case prints exactly as the plain comma join did
	for _, files := range [][]string{{"src/app.ts"}, {"src/app.ts", "src/b.ts"}} {
		if got := CarryArg(files); got != strings.Join(files, ",") {
			t.Errorf("CarryArg(%q) = %s, want the bare comma join", files, got)
		}
	}
}

// a name with a space is printed quoted in the held land's why, so the pasted command carries the file whole
func TestLandHeldItemQuotesTheCarryList(t *testing.T) {
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{
		finishedRun("r-space", nil, &waveobj.RunLand{State: "held", Dirty: true, Reason: "the checkout has unstaged edits to files the run changes", Overlap: []string{"docs/My File.md", "src/app.ts"}}),
	}}}})
	held := itemsOfKind(items, AttentionRunLandHeld)
	if len(held) != 1 {
		t.Fatalf("run-land-held items = %+v, want 1", held)
	}
	want := "The work is on wave/r-space. It lands by itself once those edits are committed; Land anyway (`wsh runs land r-space --force --carry \"docs/My File.md,src/app.ts\"`) lands it now and keeps them on top."
	if held[0].Why != want {
		t.Fatalf("why = %q, want %q", held[0].Why, want)
	}
}

func TestGoalHeadline(t *testing.T) {
	long := strings.Repeat("é", 100)
	cases := []struct{ goal, want string }{
		{"ship coupons", "ship coupons"},
		{"", ""},
		{"Fix five findings\nfrom the doc:\n(1) ...", "Fix five findings"},
		{"\n\n  first real line  \nsecond", "first real line"},
		{long, strings.Repeat("é", attentionSourceMaxLen-1) + "…"},
	}
	for _, c := range cases {
		if got := goalHeadline(c.goal); got != c.want {
			t.Errorf("goalHeadline(%q) = %q, want %q", c.goal, got, c.want)
		}
	}
}

func TestBuildAttentionShortensEveryGoalSource(t *testing.T) {
	goal := "Fix the attention row " + strings.Repeat("and more words ", 20) + "\n(1) a long second line"
	want := goalHeadline(goal)
	held := &waveobj.Run{ID: "r2", Goal: goal, Land: &waveobj.RunLand{State: "held", Reason: "dirty"}}
	unverified := &waveobj.Run{ID: "r3", Goal: goal, Status: RunStatus_Done,
		Evidence: &waveobj.RunEvidence{Verification: &waveobj.RunVerification{State: "unverified", Reasons: []string{"no check"}}}}
	items := BuildAttention(AttentionInput{Channels: []AttentionChannel{
		{OID: "c1", Name: "alpha", Runs: []*waveobj.Run{held, unverified}},
	}})
	if len(items) != 2 {
		t.Fatalf("want 2 items, got %+v", items)
	}
	for _, it := range items {
		if it.Source != want {
			t.Errorf("%s source = %q, want %q", it.Kind, it.Source, want)
		}
	}
}

func queueEntry(id, title, state, reason string, queuedTs int64) wshrpc.RunQueueEntry {
	return wshrpc.RunQueueEntry{Id: id, Title: title, State: state, Reason: reason, QueuedTs: queuedTs}
}

func TestBuildAttentionListsABlockedQueueEntryButNotAWaitingOne(t *testing.T) {
	items := BuildAttention(AttentionInput{Queue: []wshrpc.RunQueueEntry{
		queueEntry("q-aaaa", "Brainstorm ideas", wshrpc.RunQueueState_Waiting, "", 100),
		queueEntry("q-bbbb", "Learned additions", wshrpc.RunQueueState_Blocked, "Rail chắt lọc was held: the merge conflicts with main", 200),
	}})
	if len(items) != 1 {
		t.Fatalf("want one item for the blocked entry, got %+v", items)
	}
	want := wshrpc.AttentionItem{
		Kind:         AttentionRunQueueBlocked,
		Key:          "run-queue-blocked:q-bbbb",
		QueueId:      "q-bbbb",
		Source:       "Learned additions",
		Text:         "Did not start: Rail chắt lọc was held: the merge conflicts with main",
		Action:       "Start",
		WaitingSince: 200,
		Why:          "Start now starts it anyway; Remove drops it from the queue.",
	}
	if !reflect.DeepEqual(items[0], want) {
		t.Fatalf("item = %+v, want %+v", items[0], want)
	}
}

func TestBuildAttentionOrdersBlockedQueueEntriesOldestFirstAfterAsks(t *testing.T) {
	oref := "block:b1"
	items := BuildAttention(AttentionInput{
		PendingAsks: map[string]agentask.PendingAsk{oref: {AskId: "1", Ts: 900, Questions: []baseds.AgentAskQuestion{{Question: "pick"}}}},
		Queue: []wshrpc.RunQueueEntry{
			queueEntry("q-late", "late", wshrpc.RunQueueState_Blocked, "x", 300),
			queueEntry("q-early", "early", wshrpc.RunQueueState_Blocked, "x", 100),
		},
	})
	var kinds, keys []string
	for _, it := range items {
		kinds = append(kinds, it.Kind)
		keys = append(keys, it.Key)
	}
	want := []string{AttentionAsk, AttentionRunQueueBlocked, AttentionRunQueueBlocked}
	if strings.Join(kinds, ",") != strings.Join(want, ",") {
		t.Fatalf("kinds = %v, want %v", kinds, want)
	}
	if keys[1] != "run-queue-blocked:q-early" || keys[2] != "run-queue-blocked:q-late" {
		t.Fatalf("keys = %v, want oldest first", keys)
	}
}

const ideasDayMs = int64(24 * 60 * 60 * 1000)

// ideasNow is a fixed clock, so the days a test counts do not move with the day it runs.
const ideasNow = int64(1_800_000_000_000)

func reviewIdea(id, gist string, foundTs int64) wshrpc.SessionIdea {
	return wshrpc.SessionIdea{ID: id, Gist: gist, FoundTs: foundTs, State: wshrpc.SessionIdeaState_Review}
}

func ideasLines(d *wshrpc.SessionIdeasData, now int64) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, it := range BuildAttention(AttentionInput{SessionIdeas: d, NowMs: now}) {
		if it.Kind == AttentionSessionIdeas {
			out = append(out, it)
		}
	}
	return out
}

func TestSessionIdeasAttentionNoneUnderSevenDays(t *testing.T) {
	d := &wshrpc.SessionIdeasData{Ideas: []wshrpc.SessionIdea{
		reviewIdea("a", "one", ideasNow-7*ideasDayMs+1),
		reviewIdea("b", "two", ideasNow-1*ideasDayMs),
	}}
	if got := ideasLines(d, ideasNow); len(got) != 0 {
		t.Fatalf("an idea a millisecond short of 7 days makes no line: %+v", got)
	}
}

func TestSessionIdeasAttentionAfterSevenDays(t *testing.T) {
	d := &wshrpc.SessionIdeasData{Ideas: []wshrpc.SessionIdea{
		reviewIdea("b", "newer idea", ideasNow-2*ideasDayMs),
		reviewIdea("a", "older idea", ideasNow-9*ideasDayMs-5),
		{ID: "k", Gist: "kept one", FoundTs: ideasNow - 30*ideasDayMs, State: wshrpc.SessionIdeaState_Kept},
		{ID: "x", Gist: "dropped one", FoundTs: ideasNow - 30*ideasDayMs, State: wshrpc.SessionIdeaState_Dropped},
	}}
	got := ideasLines(d, ideasNow)
	want := []wshrpc.AttentionItem{{
		Kind:         AttentionSessionIdeas,
		Key:          "session-ideas",
		Source:       "Session ideas",
		Text:         "2 ideas from your sessions, waiting 9 days",
		Action:       "Review",
		WaitingSince: ideasNow - 9*ideasDayMs - 5,
		Why:          "newer idea · older idea",
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v\nwant %+v", got, want)
	}
}

func TestSessionIdeasAttentionCountsInTheBadge(t *testing.T) {
	d := &wshrpc.SessionIdeasData{Ideas: []wshrpc.SessionIdea{reviewIdea("a", "one", ideasNow-8*ideasDayMs)}}
	items := BuildAttention(AttentionInput{SessionIdeas: d, NowMs: ideasNow})
	if len(items) != 1 || items[0].Kind != AttentionSessionIdeas || items[0].Text != "1 idea from your sessions, waiting 8 days" {
		t.Fatalf("the badge counts the items BuildAttention returns, and one idea reads singular: %+v", items)
	}
}

func TestSessionIdeasAttentionNoneWhileSnoozed(t *testing.T) {
	d := &wshrpc.SessionIdeasData{
		Ideas:        []wshrpc.SessionIdea{reviewIdea("a", "one", ideasNow-20*ideasDayMs)},
		SnoozedUntil: ideasNow + 1,
	}
	if got := ideasLines(d, ideasNow); len(got) != 0 {
		t.Fatalf("snoozed until after now: %+v", got)
	}
	d.SnoozedUntil = ideasNow
	if got := ideasLines(d, ideasNow); len(got) != 1 {
		t.Fatalf("the line is back at the moment the snooze ends: %+v", got)
	}
}

func TestSessionIdeasAttentionSeenResetsTheClock(t *testing.T) {
	d := &wshrpc.SessionIdeasData{
		Ideas:  []wshrpc.SessionIdea{reviewIdea("a", "one", ideasNow-20*ideasDayMs)},
		SeenTs: ideasNow - 3*ideasDayMs,
	}
	if got := ideasLines(d, ideasNow); len(got) != 0 {
		t.Fatalf("looked at 3 days ago, so the 7 days count from then: %+v", got)
	}
	d.SeenTs = ideasNow - 8*ideasDayMs
	got := ideasLines(d, ideasNow)
	if len(got) != 1 || got[0].WaitingSince != ideasNow-8*ideasDayMs || !strings.HasSuffix(got[0].Text, "waiting 8 days") {
		t.Fatalf("seen 8 days ago: the wait runs from the look, not the oldest idea: %+v", got)
	}
	// a seen mark older than the oldest idea does not pull the wait back before the idea existed
	d.SeenTs = ideasNow - 40*ideasDayMs
	got = ideasLines(d, ideasNow)
	if len(got) != 1 || got[0].WaitingSince != ideasNow-20*ideasDayMs {
		t.Fatalf("the wait runs from the later of the look and the oldest idea: %+v", got)
	}
}

func TestSessionIdeasAttentionNoneWithoutIdeasInReview(t *testing.T) {
	kept := wshrpc.SessionIdea{ID: "k", Gist: "kept", FoundTs: ideasNow - 30*ideasDayMs, State: wshrpc.SessionIdeaState_Kept}
	for name, d := range map[string]*wshrpc.SessionIdeasData{
		"store not read": nil,
		"empty":          {},
		"all resolved":   {Ideas: []wshrpc.SessionIdea{kept}},
	} {
		if got := ideasLines(d, ideasNow); len(got) != 0 {
			t.Errorf("%s: nothing waits, no line: %+v", name, got)
		}
	}
}

func TestSessionIdeasAttentionSortsLast(t *testing.T) {
	d := &wshrpc.SessionIdeasData{Ideas: []wshrpc.SessionIdea{reviewIdea("a", "one", 1)}}
	items := BuildAttention(AttentionInput{
		SessionIdeas:    d,
		NowMs:           ideasNow,
		BugReports:      &wshrpc.BugReportStatus{Waiting: 1, RepoPath: "/repo"},
		BugReportsSince: ideasNow,
	})
	if len(items) != 2 || items[0].Kind != AttentionBugReports || items[1].Kind != AttentionSessionIdeas {
		t.Fatalf("a reminder nothing waits on sorts after everything else: %+v", items)
	}
}

func TestCleanSlateAttentionIsOneRowFirstUntilTheResumeEndsIt(t *testing.T) {
	if got := cleanSlateItems(nil); len(got) != 0 {
		t.Fatalf("no Clean Slate in force: %+v", got)
	}
	d := &wshrpc.CleanSlateData{
		StoppedTs: 500,
		Runs:      []wshrpc.CleanSlateRun{{RunId: "r1"}},
		Agents:    []wshrpc.CleanSlateAgent{{TabId: "a"}, {TabId: "b", Asking: true}},
		Trees:     []wshrpc.CleanSlateTree{{Path: "/w", Changed: 2}},
		Failed:    []wshrpc.CleanSlateItem{{Kind: "agent", Name: "codex"}},
	}
	ideas := &wshrpc.SessionIdeasData{Ideas: []wshrpc.SessionIdea{reviewIdea("a", "one", ideasNow-8*ideasDayMs)}}
	items := BuildAttention(AttentionInput{CleanSlate: d, SessionIdeas: ideas, NowMs: ideasNow})
	if len(items) != 2 || items[0].Kind != AttentionCleanSlate {
		t.Fatalf("items %+v: want the Clean Slate row first", items)
	}
	want := wshrpc.AttentionItem{
		Kind:         AttentionCleanSlate,
		Key:          "clean-slate",
		Source:       "All agents",
		Text:         "1 run paused, 2 agents asleep, 1 with a question kept",
		Action:       "Resume",
		ORef:         CleanSlateRef,
		WaitingSince: 500,
		Why:          "1 checkout with uncommitted files · 1 thing could not be stopped or resumed",
	}
	if !reflect.DeepEqual(items[0], want) {
		t.Fatalf("got %+v\nwant %+v", items[0], want)
	}
	quiet := cleanSlateItems(&wshrpc.CleanSlateData{StoppedTs: 1})
	if len(quiet) != 1 || quiet[0].Text != "0 runs paused, 0 agents asleep" || quiet[0].Why != "" {
		t.Fatalf("a Clean Slate that stopped nothing still waits on its Resume: %+v", quiet)
	}
}
