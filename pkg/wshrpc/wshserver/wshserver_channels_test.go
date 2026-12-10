// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestGetChannelRunsAndMessagesCommands(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "rpc", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	if err := wstore.AppendRun(ctx, ch.OID, waveobj.Run{ID: "r1", Goal: "g", Status: "planning", CreatedTs: 1}); err != nil {
		t.Fatalf("append run: %v", err)
	}
	if _, err := wstore.PostChannelMessage(ctx, ch.OID, wstore.NewChannelMessage("human", "you", "hi", "", 5)); err != nil {
		t.Fatalf("post msg: %v", err)
	}
	runsRtn, err := ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID})
	if err != nil || len(runsRtn.Runs) != 1 || runsRtn.Runs[0].ID != "r1" {
		t.Fatalf("GetChannelRuns wrong: %+v err=%v", runsRtn, err)
	}
	held := map[string]int{"r1": runsRtn.Runs[0].Version}
	chgRtn, err := ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{ChannelId: ch.OID, Known: held})
	if err != nil || len(chgRtn.RunIds) != 1 || chgRtn.RunIds[0] != "r1" || len(chgRtn.Runs) != 0 {
		t.Fatalf("GetChannelRunChanges with the run held wrong: %+v err=%v", chgRtn, err)
	}
	msgRtn, err := ws.GetChannelMessagesCommand(ctx, wshrpc.CommandGetChannelMessagesData{ChannelId: ch.OID})
	if err != nil || len(msgRtn.Messages) != 1 || msgRtn.Messages[0].Text != "hi" {
		t.Fatalf("GetChannelMessages wrong: %+v err=%v", msgRtn, err)
	}
}

func TestGetChannelRunCommandsLeaveOutABrainstormSession(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "rpc-check", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	for _, run := range []waveobj.Run{
		{ID: "quick", Goal: "g", Status: "done", CreatedTs: 1},
		{ID: "plan-rev", Goal: "g", Status: "done", CreatedTs: 2, DagORef: "dag-1", StageRole: jarvis.UsageRole_PlanReviewer},
		{ID: "check", Goal: "g", Status: "done", CreatedTs: 3, StageRole: jarvis.UsageRole_BuilderCheck},
		{ID: "judge", Goal: "g", Status: "done", CreatedTs: 4, StageRole: jarvis.UsageRole_BrainstormJudge},
	} {
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatalf("append %s: %v", run.ID, err)
		}
	}
	idsOf := func(runs []*waveobj.Run) []string {
		var out []string
		for _, r := range runs {
			out = append(out, r.ID)
		}
		return out
	}
	want := []string{"quick", "plan-rev"}

	runsRtn, err := ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID})
	if err != nil || !slices.Equal(idsOf(runsRtn.Runs), want) {
		t.Fatalf("GetChannelRuns = %v err=%v, want %v", idsOf(runsRtn.Runs), err, want)
	}
	chgRtn, err := ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{ChannelId: ch.OID})
	if err != nil || !slices.Equal(chgRtn.RunIds, want) || !slices.Equal(idsOf(chgRtn.Runs), want) {
		t.Fatalf("GetChannelRunChanges from nothing = ids %v rows %v err=%v, want both %v", chgRtn.RunIds, idsOf(chgRtn.Runs), err, want)
	}
	held := map[string]int{}
	for _, r := range runsRtn.Runs {
		held[r.ID] = r.Version
	}
	chgRtn, err = ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{ChannelId: ch.OID, Known: held})
	if err != nil || !slices.Equal(chgRtn.RunIds, want) || len(chgRtn.Runs) != 0 {
		t.Fatalf("GetChannelRunChanges with the rest held = ids %v rows %v err=%v, want ids %v and no rows", chgRtn.RunIds, idsOf(chgRtn.Runs), err, want)
	}
}

// A view polls a channel's run list, and a project's channel holds thousands of runs, so the command reads the shared
// list: a full decode of every row on each poll was 9.7 GB of allocation in four hours. What it returns is what the
// full-decode read returned, whole or cut to goalmax, and it writes into no run it was handed.
func TestGetChannelRunsCommandLeavesSharedRunsUnmodified(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "rpc-shared", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	for i, run := range []waveobj.Run{
		{ID: "gcr-long", Goal: strings.Repeat("goal ", 20), Report: "# report", Status: "done",
			Evidence: &waveobj.RunEvidence{Hash: "h", Summary: "long summary", AddTotal: 3, Files: []waveobj.EvidenceFile{{}}}},
		{ID: "gcr-plain", Goal: "short", Status: "planning"},
		{ID: "gcr-check", Goal: "check", Status: "done", StageRole: jarvis.UsageRole_BuilderCheck},
	} {
		run.CreatedTs = int64(i + 1)
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatalf("append %s: %v", run.ID, err)
		}
	}

	for _, goalMax := range []int{0, 20} {
		rtn, err := ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID, GoalMax: goalMax})
		if err != nil {
			t.Fatalf("goalmax %d: %v", goalMax, err)
		}
		// what the full-decode read gave: every run but the brainstorm session's, whole or cut
		fresh, err := wstore.GetChannelRuns(ctx, ch.OID)
		if err != nil {
			t.Fatal(err)
		}
		kept, _ := withoutBrainstormSessions(fresh)
		if want := listedRuns(kept, false, goalMax); !reflect.DeepEqual(rtn.Runs, want) || len(want) != 2 {
			t.Fatalf("goalmax %d: GetChannelRuns = %+v, want %+v", goalMax, rtn.Runs, want)
		}

		shared, err := wstore.GetChannelRunsShared(ctx, ch.OID)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(shared, fresh) {
			t.Fatalf("goalmax %d: a shared run differs from its row after the call:\nshared %+v\nfresh  %+v", goalMax, shared, fresh)
		}
		byID := map[string]*waveobj.Run{}
		for _, r := range shared {
			byID[r.ID] = r
		}
		for _, r := range rtn.Runs {
			cut := goalMax > 0 && r.ID == "gcr-long"
			if cut == (byID[r.ID] == r) {
				t.Errorf("goalmax %d: run %s: a cut run must be a copy, and an uncut one the shared run itself; the command read with GetChannelRuns, a full decode", goalMax, r.ID)
			}
		}
	}
}

func TestGetAttentionCommandSeesAHeldLandInAnyChannel(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "attn", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	run := waveobj.Run{
		ID: "r-held", Goal: "refactor auth", Status: "done", CreatedTs: 1, CompletedTs: 700,
		Land: &waveobj.RunLand{State: "held", Reason: "dirty"},
	}
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatalf("append run: %v", err)
	}

	rtn, err := ws.GetAttentionCommand(ctx)
	if err != nil {
		t.Fatalf("GetAttention: %v", err)
	}
	var found *wshrpc.AttentionItem
	for i := range rtn.Items {
		if rtn.Items[i].RunId == "r-held" && rtn.Items[i].Kind == "run-land-held" {
			found = &rtn.Items[i]
		}
	}
	if found == nil {
		t.Fatalf("held land not reported: %+v", rtn.Items)
	}
	if found.ChannelId != ch.OID || found.WaitingSince != 700 {
		t.Fatalf("wrong held-land item: %+v", *found)
	}
}

func TestCreateChannelCommandIsIdempotentPerProject(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	first, err := ws.CreateChannelCommand(ctx, wshrpc.CommandCreateChannelData{Name: "wave", ProjectPath: "/repo/wave"})
	if err != nil {
		t.Fatalf("first CreateChannelCommand: %v", err)
	}
	second, err := ws.CreateChannelCommand(ctx, wshrpc.CommandCreateChannelData{Name: "wave again", ProjectPath: "/repo/wave/"})
	if err != nil {
		t.Fatalf("second CreateChannelCommand: %v", err)
	}
	if second.OID != first.OID {
		t.Fatalf("second create made a new channel %s, want the existing %s", second.OID, first.OID)
	}
	// the existing channel is returned as it stands: a second create does not rename it
	if second.Name != "wave" {
		t.Fatalf("second create renamed the channel to %q, want %q", second.Name, "wave")
	}
}

func TestCreateChannelCommandStillCreatesWithoutAProject(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	a, err := ws.CreateChannelCommand(ctx, wshrpc.CommandCreateChannelData{Name: "scratch one"})
	if err != nil {
		t.Fatalf("first: %v", err)
	}
	b, err := ws.CreateChannelCommand(ctx, wshrpc.CommandCreateChannelData{Name: "scratch two"})
	if err != nil {
		t.Fatalf("second: %v", err)
	}
	if a.OID == b.OID {
		t.Fatalf("two pathless channels collapsed onto %s; a pathless channel is not a project", a.OID)
	}
}

func channelsAt(t *testing.T, path string) int {
	t.Helper()
	chans, err := wstore.GetChannels(context.Background())
	if err != nil {
		t.Fatalf("GetChannels: %v", err)
	}
	n := 0
	for _, ch := range chans {
		if wstore.MatchChannelAtPath([]*waveobj.Channel{ch}, path) != nil {
			n++
		}
	}
	return n
}

func TestSyncProjectChannelsGivesEachRegisteredProjectOneChannel(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	existing, err := ws.CreateChannelCommand(ctx, wshrpc.CommandCreateChannelData{Name: "ran-before", ProjectPath: "/sync/ran-before"})
	if err != nil {
		t.Fatalf("seed channel: %v", err)
	}
	projects := map[string]wconfig.ProjectKeywords{
		"ran-before": {Path: "/sync/ran-before"},
		"never-ran":  {Path: "/sync/never-ran"},
		"no-path":    {},
	}

	SyncProjectChannels(ctx, projects)
	SyncProjectChannels(ctx, projects) // the watcher fires on every config change, so it must be idempotent

	if n := channelsAt(t, "/sync/never-ran"); n != 1 {
		t.Fatalf("never-ran has %d channels, want 1", n)
	}
	if n := channelsAt(t, "/sync/ran-before"); n != 1 {
		t.Fatalf("ran-before has %d channels, want 1 (the existing one)", n)
	}
	got, err := wstore.ChannelAtPath(ctx, "/sync/ran-before")
	if err != nil || got == nil || got.OID != existing.OID {
		t.Fatalf("ran-before's channel = %v (err %v), want the existing %s", got, err, existing.OID)
	}
	created, err := wstore.ChannelAtPath(ctx, "/sync/never-ran")
	if err != nil || created == nil || created.Name != "never-ran" {
		t.Fatalf("never-ran's channel = %v (err %v), want one named after the project", created, err)
	}
}

// A run's update can follow the delete of its channel: there is no row left to send, and no panic.
func TestSendWaveObjUpdateForADeletedRowDoesNothing(t *testing.T) {
	ctx := context.Background()
	ch, err := wstore.CreateChannel(ctx, "deleted-before-update", t.TempDir())
	if err != nil {
		t.Fatalf("CreateChannel: %v", err)
	}
	if err := wstore.DeleteChannel(ctx, ch.OID); err != nil {
		t.Fatalf("DeleteChannel: %v", err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, ch.OID))
}

func TestPostChannelMessageCommandStoresItsData(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "post-data", "")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	const card = `{"askId":"ask-1"}`
	if _, err := ws.PostChannelMessageCommand(ctx, wshrpc.CommandPostChannelMessageData{
		ChannelId: ch.OID, Kind: "jarvis-answered", Author: "jarvis", Text: "Answered", Data: card,
	}); err != nil {
		t.Fatalf("post: %v", err)
	}
	msgs, err := wstore.GetChannelMessages(ctx, ch.OID, 0, 0)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if len(msgs) != 1 || msgs[0].Data != card {
		t.Fatalf("data not stored as given: %+v", msgs)
	}
	if _, err := ws.PostChannelMessageCommand(ctx, wshrpc.CommandPostChannelMessageData{
		ChannelId: ch.OID, Kind: "jarvis-answered", Author: "jarvis", Text: "Answered", Data: "{not json",
	}); err == nil {
		t.Fatal("data that is not JSON must be refused")
	}
}

// a list can ask for the runs a session started only, and for goals cut short; the stored runs stay as they were
func TestListedRunsOriginOnlyAndGoalMax(t *testing.T) {
	long := strings.Repeat("é", 10)
	runs := []*waveobj.Run{
		{ID: "a", Goal: long, OriginTabId: "tab-1"},
		{ID: "b", Goal: "short"},
		nil,
	}
	if got := listedRuns(runs, false, 0); len(got) != 3 {
		t.Fatalf("no options keeps every run, got %d", len(got))
	}
	got := listedRuns(runs, true, 4)
	if len(got) != 1 || got[0].ID != "a" || got[0].Goal != "éééé" {
		t.Fatalf("origin only, goals cut to 4: %+v", got)
	}
	if runs[0].Goal != long {
		t.Fatal("cutting a goal changed the stored run")
	}
	if got := listedRuns(runs, false, 100); len(got) != 2 || got[0] != runs[0] {
		t.Fatalf("a goal shorter than the cut is the same run: %+v", got)
	}
}

// a cut list leaves out the report and the evidence's sections, which a list row never shows (a project of a few
// thousand runs is 30 MB with them); it keeps the verification History counts and the evidence's totals
func TestListedRunsCutLeavesOutReportAndEvidenceSections(t *testing.T) {
	ev := &waveobj.RunEvidence{
		Hash: "h", Summary: "long summary", AddTotal: 3, DelTotal: 1, Model: "m",
		Files:        []waveobj.EvidenceFile{{}},
		Verifs:       []waveobj.EvidenceVerif{{}},
		Artifacts:    []waveobj.EvidenceArtifact{{}},
		Usage:        []waveobj.UsageRow{{}},
		Dag:          &waveobj.EvidenceDag{Answered: 2},
		Verification: &waveobj.RunVerification{State: "unverified", Reasons: []string{"no test"}},
	}
	runs := []*waveobj.Run{{ID: "a", Goal: "g", Report: "# report", Evidence: ev}}
	got := listedRuns(runs, false, 300)
	if len(got) != 1 {
		t.Fatalf("got %d runs", len(got))
	}
	r := got[0]
	if r.Report != "" {
		t.Errorf("report kept: %q", r.Report)
	}
	if !r.Reported {
		t.Error("a cut row whose run had a filed report must say so (Reported): the palette's Open the diff reads it")
	}
	if r.Evidence == nil {
		t.Fatal("evidence dropped whole; History reads its verification")
	}
	if r.Evidence.Summary != "" || r.Evidence.Files != nil || r.Evidence.Verifs != nil || r.Evidence.Artifacts != nil ||
		r.Evidence.Usage != nil || r.Evidence.Dag != nil {
		t.Errorf("evidence sections kept: %+v", r.Evidence)
	}
	if r.Evidence.Verification != ev.Verification || r.Evidence.Hash != "h" || r.Evidence.AddTotal != 3 || r.Evidence.Model != "m" {
		t.Errorf("evidence totals or verification lost: %+v", r.Evidence)
	}
	if runs[0].Report != "# report" || runs[0].Evidence != ev || ev.Summary != "long summary" || ev.Dag == nil {
		t.Fatal("leaving them out changed the stored run")
	}
	if runs[0].Reported {
		t.Fatal("Reported is set only on the cut copy, never on the stored run")
	}
	if whole := listedRuns(runs, false, 0); whole[0] != runs[0] || whole[0].Reported {
		t.Fatal("a list with no cut must carry the run whole, and never sets Reported")
	}

	// a blank report is no filed report; whether or not the row has evidence to cut
	for _, blank := range []string{"", "  \n\t "} {
		runs := []*waveobj.Run{
			{ID: "b1", Goal: "g", Report: blank, Evidence: ev},
			{ID: "b2", Goal: strings.Repeat("g", 400), Report: blank},
		}
		for _, r := range listedRuns(runs, false, 300) {
			if r.Reported || r.Report != "" {
				t.Errorf("run %s with report %q: Reported=%v Report=%q, want a row that says no report", r.ID, blank, r.Reported, r.Report)
			}
		}
	}

	// a report alone, with no long goal and no evidence, is still cut and still marked
	only := []*waveobj.Run{{ID: "c", Goal: "g", Report: "# done"}}
	if got := listedRuns(only, false, 300); got[0].Report != "" || !got[0].Reported || only[0].Report != "# done" || only[0].Reported {
		t.Fatalf("a run with only a report: cut %+v, stored %+v", got[0], only[0])
	}
}

// GetRunCommand reads one run with its channel; a brainstorm session's run, which no run list shows, is not found.
func TestGetRunCommand(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "getrun", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	for _, run := range []waveobj.Run{
		{ID: "9e7a11aa-0001", Goal: "build it", Status: "planning"},
		{ID: "9e7a11aa-0002", Goal: "check", Status: "planning", StageRole: jarvis.UsageRole_BuilderCheck},
	} {
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatalf("append %s: %v", run.ID, err)
		}
	}
	rtn, err := ws.GetRunCommand(ctx, wshrpc.CommandGetRunData{RunId: " 9e7a11aa-0001 "})
	if err != nil || rtn.Run == nil || rtn.Run.Goal != "build it" || rtn.Channel == nil || rtn.Channel.OID != ch.OID {
		t.Fatalf("GetRun = %+v err=%v, want the run with its channel", rtn, err)
	}
	for _, id := range []string{"9e7a11aa-0002", "nope-nope-nope"} {
		rtn, err := ws.GetRunCommand(ctx, wshrpc.CommandGetRunData{RunId: id})
		if err != nil || rtn.Run != nil || rtn.Channel != nil {
			t.Errorf("GetRun(%s) = %+v err=%v, want nothing found", id, rtn, err)
		}
	}
}
