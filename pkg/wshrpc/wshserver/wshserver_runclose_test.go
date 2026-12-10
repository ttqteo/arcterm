// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// closeFacts is a project "ch" with: an orchestrator run "lead" (dag "dag-1") whose task run "task" and verifier run
// "verify" carry its dagoref, an unrelated run "other", and one tab for each, plus the session that started the lead.
func closeFacts() *runCloseFacts {
	runs := map[string]*waveobj.Run{
		"lead":   {OID: "lead", ChannelOID: "ch", Status: "done", Goal: "Build it\nmore", DagORef: "dag-1", OriginTabId: "t-origin", CreatedTs: 1},
		"task":   {OID: "task", ChannelOID: "ch", Status: "done", DagORef: "dag-1", TaskId: "t1", CreatedTs: 2},
		"verify": {OID: "verify", ChannelOID: "ch", Status: "done", DagORef: "dag-1", StageRole: "verifier", CreatedTs: 3},
		"other":  {OID: "other", ChannelOID: "ch", Status: "done", CreatedTs: 4},
		"origin": {OID: "origin", ChannelOID: "ch", Status: "done", CreatedTs: 0},
	}
	return &runCloseFacts{
		Runs:    runs,
		DagLead: map[string]string{"dag-1": "lead"},
		Tabs: []runCloseTab{
			{TabId: "t-lead", WorkspaceId: "ws", RunOid: "lead", State: wshrpc.AgentsState_Idle},
			{TabId: "t-task", WorkspaceId: "ws", RunOid: "task"},
			{TabId: "t-verify", WorkspaceId: "ws", RunOid: "verify", State: wshrpc.AgentsState_Sleeping},
			{TabId: "t-other", WorkspaceId: "ws", RunOid: "other"},
			{TabId: "t-origin", WorkspaceId: "ws", RunOid: "origin"},
		},
	}
}

func closeTabIds(p runClosePlan) []string {
	var ids []string
	for _, t := range p.Close {
		ids = append(ids, t.TabId)
	}
	return ids
}

func TestPlanRunCloseFindsTheRunsTabsByIdAndDag(t *testing.T) {
	f := closeFacts()
	plans := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"lead"}})
	if len(plans) != 1 {
		t.Fatalf("plans = %d, want 1", len(plans))
	}
	p := plans[0]
	if got, want := closeTabIds(p), []string{"t-lead", "t-task", "t-verify"}; !slices.Equal(got, want) {
		t.Fatalf("closes %v, want %v: its own tab and those of the runs sharing its dag, never the origin or another run", got, want)
	}
	if p.Result.Refusal != "" || p.Result.Title != "Build it" || p.Result.NamedId != "" {
		t.Fatalf("result = %+v", p.Result)
	}
}

func TestPlanRunCloseResolvesAChildToItsLeadOnce(t *testing.T) {
	f := closeFacts()
	plans := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"task", "verify", "lead"}})
	if len(plans) != 1 {
		t.Fatalf("plans = %d, want the lead once", len(plans))
	}
	if r := plans[0].Result; r.RunId != "lead" || r.NamedId != "task" {
		t.Fatalf("result = %+v, want the lead, named by its task", r)
	}
	if got := closeTabIds(plans[0]); len(got) != 3 {
		t.Fatalf("closes %v, want the lead's whole set", got)
	}
}

func TestPlanRunCloseQuickRunClosesOnlyItsOwnTab(t *testing.T) {
	plans := planRunClose(closeFacts(), wshrpc.CommandCloseRunsData{RunIds: []string{"other"}})
	if got := closeTabIds(plans[0]); !slices.Equal(got, []string{"t-other"}) {
		t.Fatalf("closes %v, want t-other only", got)
	}
}

func TestPlanRunCloseRefusesARunNotOver(t *testing.T) {
	for _, tc := range []struct {
		name string
		edit func(r *waveobj.Run)
		want string
	}{
		{"executing", func(r *waveobj.Run) { r.Status = "executing" }, "executing, not over"},
		{"paused", func(r *waveobj.Run) { r.Status = "paused" }, "paused, not over"},
		{"land queued", func(r *waveobj.Run) { r.Land = &waveobj.RunLand{State: orchestrate.LandState_Queued} }, "land is queued"},
		{"land resolving", func(r *waveobj.Run) { r.Land = &waveobj.RunLand{State: orchestrate.LandState_Resolving} }, "land is resolving"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := closeFacts()
			tc.edit(f.Runs["lead"])
			// named through its child: over is judged on the lead
			p := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"task"}, Yes: true})[0]
			if !strings.Contains(p.Result.Refusal, tc.want) || len(p.Close) != 0 {
				t.Fatalf("refusal %q closing %v, want %q and nothing closed even with --yes", p.Result.Refusal, closeTabIds(p), tc.want)
			}
		})
	}
	for _, land := range []string{orchestrate.LandState_Held, orchestrate.LandState_Landed} {
		f := closeFacts()
		f.Runs["lead"].Land = &waveobj.RunLand{State: land}
		if p := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"lead"}})[0]; p.Result.Refusal != "" {
			t.Fatalf("a done run whose land is %s is over, got refusal %q", land, p.Result.Refusal)
		}
	}
	f := closeFacts()
	f.Runs["lead"].Status = "cancelled"
	if p := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"lead"}})[0]; p.Result.Refusal != "" {
		t.Fatalf("a cancelled run is over, got refusal %q", p.Result.Refusal)
	}
}

func TestPlanRunCloseLeavesWorkingAndAskingTabsWithoutYes(t *testing.T) {
	f := closeFacts()
	f.Tabs[0].State = wshrpc.AgentsState_Working
	f.Tabs[1].State = wshrpc.AgentsState_Asking
	p := planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"lead"}})[0]
	if got := closeTabIds(p); !slices.Equal(got, []string{"t-verify"}) {
		t.Fatalf("closes %v, want only the sleeping verifier", got)
	}
	if len(p.Result.Refused) != 2 || !strings.Contains(p.Result.Refused[0].Reason, "working") || !strings.Contains(p.Result.Refused[1].Reason, "question") {
		t.Fatalf("refused = %+v", p.Result.Refused)
	}
	p = planRunClose(f, wshrpc.CommandCloseRunsData{RunIds: []string{"lead"}, Yes: true})[0]
	if got := closeTabIds(p); len(got) != 3 || len(p.Result.Refused) != 0 {
		t.Fatalf("with --yes closes %v, refuses %+v; want all three", got, p.Result.Refused)
	}
}

func TestPlanRunCloseLandedPicksOnlyLandedRunsWithOpenTabs(t *testing.T) {
	f := closeFacts()
	add := func(oid, status string, land *waveobj.RunLand, ts int64, tab bool) {
		f.Runs[oid] = &waveobj.Run{OID: oid, ChannelOID: "ch", Status: status, Land: land, CreatedTs: ts}
		if tab {
			f.Tabs = append(f.Tabs, runCloseTab{TabId: "t-" + oid, WorkspaceId: "ws", RunOid: oid})
		}
	}
	add("landed", "done", &waveobj.RunLand{State: orchestrate.LandState_Landed}, 10, true)
	add("held", "done", &waveobj.RunLand{State: orchestrate.LandState_Held}, 11, true)
	add("cancelled", "cancelled", nil, 12, true)
	add("running", "executing", nil, 13, true)
	add("closed", "done", nil, 14, false) // nothing open, or only parked: not listed and not acked
	f.Runs["elsewhere"] = &waveobj.Run{OID: "elsewhere", ChannelOID: "ch-2", Status: "done"}
	f.Tabs = append(f.Tabs, runCloseTab{TabId: "t-elsewhere", WorkspaceId: "ws", RunOid: "elsewhere"})

	plans := planRunClose(f, wshrpc.CommandCloseRunsData{ChannelId: "ch", Landed: true})
	var got []string
	for _, p := range plans {
		got = append(got, p.Result.RunId)
	}
	// "lead" is done with no land, its work in the checkout; its task and verifier runs are its, not leads of their own
	// "origin" is a quick run of its own whose tab started the lead: it is still its own run's session, oldest first
	if want := []string{"origin", "lead", "other", "landed"}; !slices.Equal(got, want) {
		t.Fatalf("landed picks %v, want %v", got, want)
	}
}

func TestCloseRunsCommandClosesThenAcks(t *testing.T) {
	f := closeFacts()
	f.Tabs[1].State = wshrpc.AgentsState_Working
	swap(t, &loadRunCloseFacts, func(context.Context) (*runCloseFacts, error) { return f, nil })
	var closed, acked []string
	swap(t, &closeTab, func(_ context.Context, ws, tabId string, recursive bool) (string, error) {
		if recursive {
			t.Errorf("closing %s recursively would close the window with the last tab", tabId)
		}
		if tabId == "t-other" {
			return "", errors.New("store is down")
		}
		closed = append(closed, ws+"/"+tabId)
		return "", nil
	})
	swap(t, &ackClosedRun, func(_ context.Context, ch, runId string) error {
		acked = append(acked, ch+"/"+runId)
		return nil
	})
	ws := &WshServer{}
	rtn, err := ws.CloseRunsCommand(context.Background(), wshrpc.CommandCloseRunsData{RunIds: []string{"lead", "other", "origin"}})
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"ws/t-lead", "ws/t-verify", "ws/t-origin"}; !slices.Equal(closed, want) {
		t.Fatalf("closed %v, want %v", closed, want)
	}
	lead, other, origin := rtn.Runs[0], rtn.Runs[1], rtn.Runs[2]
	if lead.Closed != 2 || len(lead.Refused) != 1 || lead.Acked {
		t.Fatalf("lead = %+v: two closed, the working task left open, not acked while a session stays", lead)
	}
	if other.Closed != 0 || len(other.Refused) != 1 || !strings.Contains(other.Refused[0].Reason, "store is down") || other.Acked {
		t.Fatalf("other = %+v: a failed close is reported and the run not acked", other)
	}
	// the origin run's only tab started the lead, but it is its own run's session: it closes
	if origin.Closed != 1 || !origin.Acked {
		t.Fatalf("origin = %+v", origin)
	}
	if want := []string{"ch/origin"}; !slices.Equal(acked, want) {
		t.Fatalf("acked %v, want %v", acked, want)
	}

	// a run with nothing open is still acked
	acked = nil
	f.Tabs = nil
	rtn, err = ws.CloseRunsCommand(context.Background(), wshrpc.CommandCloseRunsData{RunIds: []string{"other"}})
	if err != nil || rtn.Runs[0].Closed != 0 || !rtn.Runs[0].Acked || !slices.Equal(acked, []string{"ch/other"}) {
		t.Fatalf("nothing open: rtn %+v err %v acked %v", rtn, err, acked)
	}
}

func TestCloseRunsCommandArgs(t *testing.T) {
	ws := &WshServer{}
	for _, data := range []wshrpc.CommandCloseRunsData{
		{},
		{RunIds: []string{"a"}, Landed: true, ChannelId: "ch"},
		{Landed: true},
	} {
		if _, err := ws.CloseRunsCommand(context.Background(), data); err == nil {
			t.Fatalf("%+v: want an error", data)
		}
	}
}

// The loader reads only the workspace's TabIds: a parked tab of the run is not one to close.
func TestReadRunCloseFactsLeavesParkedTabs(t *testing.T) {
	ctx := context.Background()
	run := &waveobj.Run{OID: uuid.NewString(), ChannelOID: uuid.NewString(), Status: "done"}
	if err := wstore.DBInsert(ctx, run); err != nil {
		t.Fatal(err)
	}
	tab := func() string {
		block := &waveobj.Block{OID: uuid.NewString(), Meta: waveobj.MetaMapType{}}
		tb := &waveobj.Tab{OID: uuid.NewString(), BlockIds: []string{block.OID}, Meta: waveobj.MetaMapType{wstore.MetaKey_JarvisRunORef: "run:" + run.OID}}
		for _, obj := range []waveobj.WaveObj{block, tb} {
			if err := wstore.DBInsert(ctx, obj); err != nil {
				t.Fatal(err)
			}
		}
		return tb.OID
	}
	open, parked := tab(), tab()
	ws := &waveobj.Workspace{OID: uuid.NewString(), TabIds: []string{open}, ParkedTabIds: []string{parked}}
	if err := wstore.DBInsert(ctx, ws); err != nil {
		t.Fatal(err)
	}
	f, err := readRunCloseFacts(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, tb := range runOpenTabs(f, f.Runs[run.OID]) {
		got = append(got, tb.TabId)
		if tb.WorkspaceId != ws.OID || tb.State != "" {
			t.Fatalf("tab = %+v: in its workspace, with no live agent", tb)
		}
	}
	if !slices.Equal(got, []string{open}) {
		t.Fatalf("open tabs %v, want only %s (the parked one stays)", got, open)
	}
}
