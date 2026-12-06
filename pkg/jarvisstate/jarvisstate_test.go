// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvisstate

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jarvisdossier"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestTimelineDropsRecordsThatShadowARun(t *testing.T) {
	runs := []*waveobj.Run{trun("r1", "done", 100, 500, ev("shipped a"))}
	dossiers := []jarvisdossier.Dossier{
		{ID: "shadow", Objective: "goal-r1", Status: "completed", Updated: 600, Refs: []string{"run-r1"}},
		{ID: "gone", Objective: "a run not loaded", Status: "active", Updated: 650, Refs: []string{"run-r9"}},
		{ID: "own", Objective: "a record of its own", Status: "active", Updated: 700},
	}
	var kept []string
	for _, e := range Timeline(runs, nil, nil, dossiers, nil, 0) {
		if e.Kind == "dossier" {
			kept = append(kept, e.NavTarget)
		}
	}
	if len(kept) != 2 || kept[0] != "task:own" || kept[1] != "task:gone" {
		t.Fatalf("dossier events = %v, want the shadow of r1 dropped and the rest kept", kept)
	}
}

func TestTimelineRunEventsNameTheirInitiative(t *testing.T) {
	r := trun("r1", "done", 100, 500, ev("shipped a"))
	r.EffortRef = &waveobj.RunEffortRef{EffortOID: "eff-1", ChunkLabel: "c"}
	plain := trun("r2", "done", 100, 500, ev("shipped b"))
	for _, e := range Timeline([]*waveobj.Run{r, plain}, nil, nil, nil, nil, 0) {
		want := ""
		if e.NavTarget == "run:r1" {
			want = "eff-1"
		}
		if e.EffortOID != want {
			t.Fatalf("%s event of %s effortoid = %q, want %q", e.Kind, e.NavTarget, e.EffortOID, want)
		}
	}
}

func trun(id, status string, created, completed int64, evidence *waveobj.RunEvidence) *waveobj.Run {
	return &waveobj.Run{OID: id, ID: id, Goal: "goal-" + id, Status: status, ProjectPath: "/p/one",
		CreatedTs: created, CompletedTs: completed, Evidence: evidence}
}

func ev(summary string) *waveobj.RunEvidence {
	return &waveobj.RunEvidence{Summary: summary, Files: []waveobj.EvidenceFile{{Path: "a.go", Stat: "M", Add: 3, Del: 1}}}
}

func sess(id, project, status string, lastActive int64) agentsessions.SessionInfo {
	return agentsessions.SessionInfo{ID: id, Runtime: "pi", ProjectPath: project, Task: "task-" + id, Model: "m", Status: status, LastActiveTs: lastActive, StartedTs: lastActive}
}

func TestActiveWorkSkipsTerminalRuns(t *testing.T) {
	runs := []*waveobj.Run{
		trun("r1", "executing", 100, 0, nil),
		trun("r2", "done", 100, 200, ev("x")),
		trun("r3", "cancelled", 100, 200, nil),
	}
	items := ActiveWork(runs, nil, nil, nil)
	if len(items) != 1 || items[0].Kind != "run" || items[0].Title != "goal-r1" {
		t.Fatalf("items=%+v want only the executing run", items)
	}
	if items[0].Detail != "status: executing" || items[0].NavTarget != "run:r1" {
		t.Fatalf("item=%+v want status detail + run navtarget", items[0])
	}
}

func TestActiveWorkAttentionMapsProjectViaRun(t *testing.T) {
	runs := []*waveobj.Run{trun("r1", "executing", 100, 0, nil)}
	attn := []wshrpc.AttentionItem{{Kind: "gate", Key: "k", RunId: "r1", Source: "the ask bridge", Text: "review", Action: "Review", WaitingSince: 150}}
	items := ActiveWork(runs, nil, attn, nil)
	if len(items) != 2 {
		t.Fatalf("items=%+v want run + attention", items)
	}
	var a *wshrpc.ActiveWorkItem
	for i := range items {
		if items[i].Kind == "attention" {
			a = &items[i]
		}
	}
	if a == nil || a.Project != "/p/one" || a.Detail != "Review: review" || a.Ts != 150 {
		t.Fatalf("attention item=%+v want project from its run", a)
	}
}

func TestActiveWorkIncludesLiveSessionsAndBlockers(t *testing.T) {
	sessions := []agentsessions.SessionInfo{
		sess("s1", "/p/one", "waiting", 300),
		sess("s2", "/p/one", "done", 200),
	}
	dossiers := []jarvisdossier.Dossier{{ID: "d1", Objective: "ship ledger", Status: "active", Updated: 400, Blockers: []string{"needs decision on X"}}}
	items := ActiveWork(nil, sessions, nil, dossiers)
	if len(items) != 2 {
		t.Fatalf("items=%+v want session + blocker", items)
	}
	var blocker, live *wshrpc.ActiveWorkItem
	for i := range items {
		switch items[i].Kind {
		case "blocker":
			blocker = &items[i]
		case "session":
			live = &items[i]
		}
	}
	if blocker == nil || blocker.Title != "ship ledger" || blocker.Detail != "needs decision on X" || blocker.NavTarget != "task:d1" {
		t.Fatalf("blocker=%+v wrong", blocker)
	}
	if live == nil || live.Detail != "pi m" {
		t.Fatalf("live session=%+v wrong", live)
	}
}

func TestShippedFiltersDoneWithEvidenceAndWindow(t *testing.T) {
	runs := []*waveobj.Run{
		trun("r1", "done", 100, 500, ev("shipped a")),
		trun("r2", "done", 100, 900, ev("shipped b")),
		trun("r3", "done", 100, 0, nil),         // done but never sealed
		trun("r4", "blocked", 100, 0, ev("nope")), // sealed but not done
	}
	items := Shipped(runs, 600)
	if len(items) != 1 || items[0].RunOID != "r2" || items[0].Summary != "shipped b" {
		t.Fatalf("items=%+v want only r2 in window", items)
	}
	if items[0].CompletedTs != 900 || len(items[0].Files) != 1 {
		t.Fatalf("item=%+v wrong fields", items[0])
	}
	all := Shipped(runs, 0)
	if len(all) != 2 || all[0].RunOID != "r2" {
		t.Fatalf("all=%+v want both sealed, newest first", all)
	}
}

func cancelled(id string, created, cancelledTs int64) *waveobj.Run {
	r := trun(id, "cancelled", created, 0, nil)
	r.CancelledTs = cancelledTs
	return r
}

// Earlier lists the runs that ended without shipping: a cancelled run in the window is listed, newest
// first; a done run, an in-flight run, a DAG worker and a run that ended before the window are not
func TestEndedListsCancelledRunsInWindow(t *testing.T) {
	older := cancelled("c1", 100, 700)
	older.Mode = "quick"
	newer := cancelled("c2", 100, 900)
	newer.Mode = "orchestrator"
	worker := cancelled("w1", 100, 950)
	worker.Mode, worker.DagORef = "quick", "dag:d1"
	runs := []*waveobj.Run{
		older,
		newer,
		worker,
		cancelled("old", 100, 500),            // ended before the window
		trun("d1", "done", 100, 800, ev("x")), // shipped, not ended
		trun("x1", "executing", 650, 0, nil),  // in flight
	}
	items := Ended(runs, 600)
	if len(items) != 2 || items[0].RunOID != "c2" || items[1].RunOID != "c1" {
		t.Fatalf("items=%+v want c2 then c1", items)
	}
	want := wshrpc.EndedItem{Project: "/p/one", RunOID: "c2", Goal: "goal-c2", Status: "cancelled", Mode: "orchestrator", CompletedTs: 900}
	if items[0] != want {
		t.Fatalf("item=%+v want %+v", items[0], want)
	}
	if all := Ended(runs, 0); len(all) != 3 {
		t.Fatalf("all=%+v want the three non-worker cancelled runs when unbounded", all)
	}
}

// a run cancelled before CancelledTs was recorded is dated by its last phase activity, else its creation
func TestEndedDatesLegacyCancelledRuns(t *testing.T) {
	phased := cancelled("p1", 100, 0)
	phased.Phases = []waveobj.RunPhase{{Kind: "plan", StartedTs: 200, DoneTs: 300}, {Kind: "execute", StartedTs: 400}}
	bare := cancelled("b1", 150, 0)
	items := Ended([]*waveobj.Run{phased, bare}, 0)
	if len(items) != 2 || items[0].RunOID != "p1" || items[0].CompletedTs != 400 || items[1].CompletedTs != 150 {
		t.Fatalf("items=%+v want p1@400 then b1@150", items)
	}
}

func TestTimelineMergesAndSortsDesc(t *testing.T) {
	runs := []*waveobj.Run{
		trun("r1", "done", 100, 500, ev("shipped a")),
		trun("r2", "blocked", 300, 0, nil),
	}
	sessions := []agentsessions.SessionInfo{sess("s1", "/p/one", "done", 200)}
	decisions := []DecisionEntry{{ID: "d1", Summary: "chose sqlite", CreatedTs: 400}}
	dossiers := []jarvisdossier.Dossier{{ID: "dd", Objective: "ship ledger", Status: "active", Updated: 600}}
	evs := Timeline(runs, sessions, decisions, dossiers, nil, 0)
	if len(evs) != 6 {
		t.Fatalf("evs=%+v want 6 events", evs)
	}
	for i := 1; i < len(evs); i++ {
		if evs[i-1].Ts < evs[i].Ts {
			t.Fatalf("not sorted desc: %+v", evs)
		}
	}
	if evs[0].Kind != "dossier" || evs[0].Title != "ship ledger" || evs[0].NavTarget != "task:dd" {
		t.Fatalf("newest=%+v want dossier event", evs[0])
	}
	if evs[5].Kind != "run-created" || evs[5].Title != "goal-r1" {
		t.Fatalf("oldest=%+v want run-created", evs[5])
	}
}

func TestTimelineWindowFilter(t *testing.T) {
	runs := []*waveobj.Run{
		trun("r1", "done", 100, 500, ev("x")),
		trun("r2", "blocked", 300, 0, nil),
	}
	evs := Timeline(runs, nil, nil, nil, nil, 250)
	if len(evs) != 2 {
		t.Fatalf("evs=%+v want only events >= 250", evs)
	}
	for _, e := range evs {
		if e.Ts < 250 {
			t.Fatalf("event %+v before window", e)
		}
	}
}

func TestDeltaAddsAttentionSince(t *testing.T) {
	runs := []*waveobj.Run{trun("r1", "done", 100, 500, ev("x"))}
	attn := []wshrpc.AttentionItem{{Kind: "ask", Key: "k", RunId: "r1", Source: "worker", Text: "question", Action: "Answer", WaitingSince: 400}}
	evs := Delta(350, runs, nil, nil, attn, nil, nil)
	var found bool
	for _, e := range evs {
		if e.Kind == "attention" {
			found = true
			if e.Project != "/p/one" || e.Detail != "Answer: question" {
				t.Fatalf("attention event=%+v wrong", e)
			}
		}
	}
	if !found {
		t.Fatalf("evs=%+v want an attention event in the delta", evs)
	}
	for _, e := range evs {
		if e.Ts < 350 {
			t.Fatalf("event %+v before since", e)
		}
	}
}

func TestActiveWorkRunWorkerOrefsSortedDeduped(t *testing.T) {
	r := trun("r1", "executing", 100, 0, nil)
	r.Phases = []waveobj.RunPhase{
		{Kind: "plan", WorkerOrefs: []string{"tab:b", "tab:a"}},
		{Kind: "execute", WorkerOrefs: []string{"tab:a"}},
	}
	items := ActiveWork([]*waveobj.Run{r}, nil, nil, nil)
	if len(items) != 1 {
		t.Fatalf("items=%+v want the one run", items)
	}
	got := items[0].WorkerORefs
	if len(got) != 2 || got[0] != "tab:a" || got[1] != "tab:b" {
		t.Fatalf("workerorefs=%v want [tab:a tab:b] sorted + deduped", got)
	}
}

func TestActiveWorkRunWithoutPhasesHasNoWorkerOrefs(t *testing.T) {
	items := ActiveWork([]*waveobj.Run{trun("r1", "executing", 100, 0, nil)}, nil, nil, nil)
	if items[0].WorkerORefs != nil {
		t.Fatalf("workerorefs=%v want nil (omitted on the wire)", items[0].WorkerORefs)
	}
}

func TestShippedCarriesReportAndChunk(t *testing.T) {
	r := trun("r1", "done", 100, 500, ev("sum"))
	r.Report = "# t\n\nlead"
	r.EffortRef = &waveobj.RunEffortRef{EffortOID: "e1", ChunkLabel: "N1 box upgrade"}
	items := Shipped([]*waveobj.Run{r, trun("r2", "done", 100, 600, ev("b"))}, 0)
	byID := map[string]wshrpc.ShippedItem{}
	for _, it := range items {
		byID[it.RunOID] = it
	}
	if !byID["r1"].HasReport || byID["r1"].EffortOID != "e1" || byID["r1"].ChunkLabel != "N1 box upgrade" {
		t.Fatalf("r1 = %+v", byID["r1"])
	}
	if byID["r2"].HasReport || byID["r2"].EffortOID != "" {
		t.Fatalf("r2 = %+v", byID["r2"])
	}
}

// a DAG's task workers are represented by their orchestrator run: the ledger lists the lead only,
// and the lead's row carries the workers' tabs so their live agents do not surface as direct agents
func dagRuns() []*waveobj.Run {
	lead := trun("lead", "executing", 100, 0, nil)
	lead.Mode, lead.DagORef = "orchestrator", "dag:d1"
	lead.Phases = []waveobj.RunPhase{{Kind: "plan", WorkerOrefs: []string{"tab:lead"}}}
	w1 := trun("w1", "executing", 110, 0, nil)
	w1.Mode, w1.DagORef = "quick", "dag:d1"
	w1.Phases = []waveobj.RunPhase{{Kind: "execute", WorkerOrefs: []string{"tab:w1"}}}
	w2 := trun("w2", "done", 120, 500, ev("worker landed"))
	w2.Mode, w2.DagORef = "quick", "dag:d1"
	w2.Phases = []waveobj.RunPhase{{Kind: "execute", WorkerOrefs: []string{"tab:w2"}}}
	solo := trun("solo", "done", 130, 600, ev("solo landed"))
	solo.Mode = "quick"
	return []*waveobj.Run{lead, w1, w2, solo}
}

func TestActiveWorkFoldsDagWorkersIntoTheirLead(t *testing.T) {
	items := ActiveWork(dagRuns(), nil, nil, nil)
	if len(items) != 1 || items[0].NavTarget != "run:lead" {
		t.Fatalf("items=%+v want only the lead", items)
	}
	if items[0].Mode != "orchestrator" {
		t.Fatalf("mode=%q want orchestrator", items[0].Mode)
	}
	got := items[0].WorkerORefs
	if len(got) != 3 || got[0] != "tab:lead" || got[1] != "tab:w1" || got[2] != "tab:w2" {
		t.Fatalf("workerorefs=%v want the lead's and both workers' tabs", got)
	}
}

func TestShippedLeavesOutDagWorkers(t *testing.T) {
	items := Shipped(dagRuns(), 0)
	if len(items) != 1 || items[0].RunOID != "solo" || items[0].Mode != "quick" {
		t.Fatalf("items=%+v want only the solo quick run, with its mode", items)
	}
}

func TestBrainstormSessionRunIsNoRunYouStarted(t *testing.T) {
	check := &waveobj.Run{OID: "check", Goal: "builder check", Status: "done", CompletedTs: 5, CreatedTs: 4,
		StageRole: jarvis.UsageRole_BuilderCheck, Evidence: &waveobj.RunEvidence{}}
	running := *check
	running.OID, running.Status = "check-live", "executing"
	judge := *check
	judge.OID, judge.StageRole = "judge", jarvis.UsageRole_BrainstormJudge
	runs := []*waveobj.Run{check, &running, &judge}
	if got := ActiveWork(runs, nil, nil, nil); len(got) != 0 {
		t.Fatalf("active work = %+v, want none", got)
	}
	if got := Shipped(runs, 0); len(got) != 0 {
		t.Fatalf("shipped = %+v, want none", got)
	}
	if got := Timeline(runs, nil, nil, nil, nil, 0); len(got) != 0 {
		t.Fatalf("timeline = %+v, want none", got)
	}
}

func TestTimelineLeavesOutDagWorkers(t *testing.T) {
	for _, e := range Timeline(dagRuns(), nil, nil, nil, nil, 0) {
		if e.NavTarget == "run:w1" || e.NavTarget == "run:w2" {
			t.Fatalf("event %+v is a DAG worker's", e)
		}
	}
}

// the Brief's cards read the pin off the summary: an effort's pin has to reach it
func TestEffortSummaryCarriesPinnedTs(t *testing.T) {
	if got := EffortSummaryOf(&waveobj.Effort{OID: "e1", PinnedTs: 777}).PinnedTs; got != 777 {
		t.Fatalf("summary PinnedTs = %d, want 777", got)
	}
	if got := EffortSummaryOf(&waveobj.Effort{OID: "e2"}).PinnedTs; got != 0 {
		t.Fatalf("unpinned summary PinnedTs = %d, want 0", got)
	}
}

// An initiative with a conductor carries it on its summary, for the row's word and the band: the phase, the landing,
// the tab, the count the check-in measures (not Total, which counts skipped chunks), the baseline, and the newest chunk
// note the conductor's own session wrote, first line only.
func TestEffortSummaryConductor(t *testing.T) {
	chunks := []waveobj.EffortChunk{
		{Label: "a", Status: "done", Notes: []waveobj.EffortNote{
			{Ts: 100, Text: "done a\nwith a second line", Session: "agent:tab-c"},
		}},
		{Label: "b", Status: "active", Notes: []waveobj.EffortNote{
			{Ts: 300, Text: "someone else's note", Session: "agent:tab-w"},
			{Ts: 200, Text: "  the conductor's newest\nmore  ", Session: "agent:tab-c"},
		}},
		{Label: "skipped one", Status: "skipped"},
		{Label: "proposed one", Status: "proposed"},
		{Label: "saved for later", Status: "pending", Later: true, Notes: []waveobj.EffortNote{
			{Ts: 900, Text: "a later note", Session: "agent:tab-c"},
		}},
		{Label: "c", Status: "pending"},
	}
	conductorOf := func(c waveobj.EffortConductor) *waveobj.Effort {
		return &waveobj.Effort{OID: "e1", Title: "t", Status: "active", Chunks: chunks, Conductor: &c}
	}

	t.Run("no conductor, no summary", func(t *testing.T) {
		if got := EffortSummaryOf(&waveobj.Effort{OID: "e0", Chunks: chunks}).Conductor; got != nil {
			t.Fatalf("an initiative with no conductor carries %+v", got)
		}
	})

	t.Run("a driving conductor", func(t *testing.T) {
		s := EffortSummaryOf(conductorOf(waveobj.EffortConductor{
			Tab: "tab-c", Landing: "main", Baseline: 2, HandoffTs: 50,
		}))
		got := s.Conductor
		if got == nil {
			t.Fatal("the summary carries no conductor")
		}
		want := wshrpc.EffortConductorSummary{
			Phase: conductor.PhaseDriving, Landing: "main", Tab: "tab-c", Note: "the conductor's newest",
			ChunkTotal: 3, Baseline: 2,
		}
		if *got != want {
			t.Fatalf("conductor summary = %+v, want %+v", *got, want)
		}
		// the summary's Total counts the skipped chunk, the check-in's count does not: the two must not be mixed up
		if s.Total != 4 {
			t.Fatalf("Total = %d, want 4 (done, active, skipped, pending)", s.Total)
		}
	})

	t.Run("a conductor on the branch landing carries the branch, its base, the last sync and the hold", func(t *testing.T) {
		got := EffortSummaryOf(conductorOf(waveobj.EffortConductor{
			Tab: "tab-c", Landing: "branch", Baseline: 2, HandoffTs: 50, Finished: true,
			Branch: "wave/init-e1", Worktree: "/trees/init-e1", BaseBranch: "main", BaseCommit: "abc123", SyncedTs: 1234,
			MergeHold: "Verify failed", DiffStat: "3 files changed",
		})).Conductor
		if got == nil {
			t.Fatal("the summary carries no conductor")
		}
		want := wshrpc.EffortConductorSummary{
			Phase: conductor.PhaseFinished, Landing: "branch", Tab: "tab-c", Note: "the conductor's newest",
			ChunkTotal: 3, Baseline: 2,
			Branch: "wave/init-e1", BaseBranch: "main", SyncedTs: 1234, MergeHold: "Verify failed",
		}
		if *got != want {
			t.Fatalf("conductor summary = %+v, want %+v", *got, want)
		}
	})

	t.Run("the phase is conductor.Phase's word", func(t *testing.T) {
		cases := []struct {
			name string
			c    waveobj.EffortConductor
			want string
		}{
			{"kickoff", waveobj.EffortConductor{Tab: "tab-c"}, conductor.PhaseKickoff},
			{"paused", waveobj.EffortConductor{Tab: "tab-c", HandoffTs: 1, PausedTs: 5}, conductor.PhasePaused},
			{"check-in", waveobj.EffortConductor{Tab: "tab-c", HandoffTs: 1, CheckIn: true}, conductor.PhaseCheckIn},
			{"stopping", waveobj.EffortConductor{Tab: "tab-c", HandoffTs: 1, Stopped: true}, conductor.PhaseStopping},
			{"finished", waveobj.EffortConductor{Tab: "tab-c", HandoffTs: 1, Finished: true}, conductor.PhaseFinished},
		}
		for _, tc := range cases {
			if got := EffortSummaryOf(conductorOf(tc.c)).Conductor; got == nil || got.Phase != tc.want {
				t.Errorf("%s: phase = %+v, want %q", tc.name, got, tc.want)
			}
		}
	})

	t.Run("no note without a tab, or from another session", func(t *testing.T) {
		if got := EffortSummaryOf(conductorOf(waveobj.EffortConductor{HandoffTs: 1})).Conductor; got == nil || got.Note != "" {
			t.Fatalf("a conductor with no tab carries note %+v", got)
		}
		if got := EffortSummaryOf(conductorOf(waveobj.EffortConductor{Tab: "tab-none", HandoffTs: 1})).Conductor; got == nil || got.Note != "" {
			t.Fatalf("a conductor whose session wrote nothing carries note %+v", got)
		}
	})
}

// the summary's chunks carry their level, so the frontend sites that rank chunks (the Brief's card, the band, the
// Chat chip) read the same priority the server ranks by
func TestEffortSummaryCarriesPriority(t *testing.T) {
	e := &waveobj.Effort{Title: "t", Status: "active", Chunks: []waveobj.EffortChunk{
		{Label: "c1", Status: "pending", Priority: "critical"},
		{Label: "c2", Status: "pending"},
		{Label: "c3", Status: "pending", Priority: "information"},
	}}
	s := EffortSummaryOf(e)
	if len(s.Chunks) != 3 || s.Chunks[0].Priority != "critical" || s.Chunks[1].Priority != "" || s.Chunks[2].Priority != "information" {
		t.Fatalf("chunk priorities: %+v", s.Chunks)
	}
}

// ActiveChunk is the chunk the order of work names first: the active chunk, else the highest-ranked pending chunk
// (ties by position), else the highest-ranked blocked or deferred one
func TestEffortSummaryActiveChunkFollowsTheOrderOfWork(t *testing.T) {
	cases := []struct {
		name   string
		chunks []waveobj.EffortChunk
		want   string
	}{
		{
			name: "an active chunk stays next whatever the others' levels",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "done"},
				{Label: "b", Status: "active", Priority: "information"},
				{Label: "c", Status: "pending", Priority: "critical"},
			},
			want: "b",
		},
		{
			name: "of two active chunks, the first by position",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "active", Priority: "low"},
				{Label: "b", Status: "active", Priority: "critical"},
			},
			want: "a",
		},
		{
			name: "no active chunk: the highest-ranked pending one",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "pending", Priority: "low"},
				{Label: "b", Status: "pending", Priority: "high"},
				{Label: "c", Status: "pending", Priority: "medium"},
			},
			want: "b",
		},
		{
			name: "unset ranks as medium, and ties keep position",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "pending", Priority: "low"},
				{Label: "b", Status: "pending"},
				{Label: "c", Status: "pending", Priority: "medium"},
			},
			want: "b",
		},
		{
			name: "information opens last",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "pending", Priority: "information"},
				{Label: "b", Status: "pending", Priority: "low"},
			},
			want: "b",
		},
		{
			name: "a pending chunk is next before a blocked or deferred one, whatever their levels",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "blocked", Priority: "critical"},
				{Label: "b", Status: "deferred", Priority: "high"},
				{Label: "c", Status: "pending", Priority: "information"},
			},
			want: "c",
		},
		{
			name: "only parked chunks: the highest-ranked of them",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "blocked", Priority: "low"},
				{Label: "b", Status: "deferred", Priority: "high"},
			},
			want: "b",
		},
		{
			name: "done, skipped and proposed chunks are never next",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "done", Priority: "critical"},
				{Label: "b", Status: "skipped", Priority: "critical"},
				{Label: "c", Status: "proposed", Priority: "critical"},
				{Label: "d", Status: "pending", Priority: "low"},
			},
			want: "d",
		},
		{
			name: "nothing open: no active chunk",
			chunks: []waveobj.EffortChunk{
				{Label: "a", Status: "done"},
				{Label: "b", Status: "proposed"},
			},
			want: "",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := EffortSummaryOf(&waveobj.Effort{Title: "t", Status: "active", Chunks: tc.chunks})
			if s.ActiveChunk != tc.want {
				t.Fatalf("ActiveChunk = %q, want %q", s.ActiveChunk, tc.want)
			}
		})
	}
}

func TestActiveWorkRunCarriesTheTimeItEnteredItsStatus(t *testing.T) {
	stamped := trun("r1", "blocked", 100, 0, nil)
	stamped.StatusTs = 150
	// a run stored before Run.StatusTs reads as in its status since it was made
	legacy := trun("r2", "executing", 120, 0, nil)
	items := ActiveWork([]*waveobj.Run{stamped, legacy}, nil, nil, nil)
	got := map[string]int64{}
	for _, it := range items {
		got[it.NavTarget] = it.StatusTs
	}
	if got["run:r1"] != 150 || got["run:r2"] != 120 {
		t.Fatalf("statusts=%v want run:r1 150 and run:r2 its CreatedTs 120", got)
	}
}
