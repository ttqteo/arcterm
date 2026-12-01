// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// parkFixture is a workspace of its own with a tab per case, each with one block.
type parkFixture struct {
	ws   *waveobj.Workspace
	tabs map[string]string // case name -> tab id
}

func newParkFixture(t *testing.T, now time.Time) parkFixture {
	t.Helper()
	ctx := context.Background()
	old := now.Add(-wcore.ParkAfter - time.Hour).UnixMilli()
	fresh := now.Add(-time.Hour).UnixMilli()
	run := func(status string, completed int64) string {
		r := &waveobj.Run{OID: uuid.NewString(), Status: status, CreatedTs: old, CompletedTs: completed}
		if err := wstore.DBInsert(ctx, r); err != nil {
			t.Fatalf("inserting a run: %v", err)
		}
		return r.OID
	}
	doneOld := run("done", old)
	fx := parkFixture{ws: &waveobj.Workspace{OID: uuid.NewString(), TabIds: []string{}}, tabs: map[string]string{}}
	tab := func(name string, runOid string, blockMeta waveobj.MetaMapType) {
		block := &waveobj.Block{OID: uuid.NewString(), Meta: blockMeta}
		if block.Meta == nil {
			block.Meta = waveobj.MetaMapType{}
		}
		meta := waveobj.MetaMapType{}
		if runOid != "" {
			meta[wstore.MetaKey_JarvisRunORef] = "run:" + runOid
		}
		tb := &waveobj.Tab{OID: uuid.NewString(), Name: name, BlockIds: []string{block.OID}, Meta: meta}
		for _, obj := range []waveobj.WaveObj{block, tb} {
			if err := wstore.DBInsert(ctx, obj); err != nil {
				t.Fatalf("inserting %s: %v", name, err)
			}
		}
		fx.ws.TabIds = append(fx.ws.TabIds, tb.OID)
		fx.tabs[name] = tb.OID
	}
	tab("plain", "", nil)
	tab("done-old-1", doneOld, nil)
	tab("done-old-2", doneOld, nil)
	tab("cancelled-old", run("cancelled", 0), nil)
	tab("done-fresh", run("done", fresh), nil)
	tab("executing", run("executing", 0), nil)
	tab("done-old-live", doneOld, waveobj.MetaMapType{"agent:live": "tok"})
	tab("done-old-asleep", doneOld, waveobj.MetaMapType{waveobj.MetaKey_AgentSleeping: float64(old)})
	tab("done-old-active", doneOld, nil)
	tab("run-gone", uuid.NewString(), nil)
	fx.ws.ActiveTabId = fx.tabs["done-old-active"]
	if err := wstore.DBInsert(ctx, fx.ws); err != nil {
		t.Fatalf("inserting the workspace: %v", err)
	}
	t.Cleanup(func() { wstore.DBDelete(ctx, waveobj.OType_Workspace, fx.ws.OID) })
	return fx
}

func (fx parkFixture) read(t *testing.T) *waveobj.Workspace {
	t.Helper()
	ws, err := wstore.DBMustGet[*waveobj.Workspace](context.Background(), fx.ws.OID)
	if err != nil {
		t.Fatal(err)
	}
	return ws
}

func (fx parkFixture) ids(names ...string) []string {
	out := make([]string, 0, len(names))
	for _, n := range names {
		out = append(out, fx.tabs[n])
	}
	return out
}

func TestParkEndedRunTabsMovesOnlyLeftovers(t *testing.T) {
	ctx := context.Background()
	now := time.Now()
	fx := newParkFixture(t, now)
	if _, err := wcore.ParkEndedRunTabs(ctx, now); err != nil {
		t.Fatal(err)
	}
	ws := fx.read(t)
	wantParked := fx.ids("done-old-1", "done-old-2", "cancelled-old", "run-gone")
	wantKept := fx.ids("plain", "done-fresh", "executing", "done-old-live", "done-old-asleep", "done-old-active")
	if !slices.Equal(ws.ParkedTabIds, wantParked) {
		t.Errorf("parked %v, want %v", ws.ParkedTabIds, wantParked)
	}
	if !slices.Equal(ws.TabIds, wantKept) {
		t.Errorf("roster %v, want %v", ws.TabIds, wantKept)
	}
	// a second boot finds nothing new
	if _, err := wcore.ParkEndedRunTabs(ctx, now); err != nil {
		t.Fatal(err)
	}
	if again := fx.read(t); !slices.Equal(again.ParkedTabIds, wantParked) || !slices.Equal(again.TabIds, wantKept) {
		t.Errorf("a second park changed the lists: roster %v parked %v", again.TabIds, again.ParkedTabIds)
	}
	// a parked tab is still its workspace's, and still closes
	parkedId := fx.tabs["cancelled-old"]
	if wsId, _ := wstore.DBFindWorkspaceForTabId(ctx, parkedId); wsId != fx.ws.OID {
		t.Errorf("a parked tab's workspace reads %q, want %q", wsId, fx.ws.OID)
	}
	if _, err := wcore.DeleteTab(ctx, fx.ws.OID, parkedId, false); err != nil {
		t.Fatalf("closing a parked tab: %v", err)
	}
	after := fx.read(t)
	if slices.Contains(after.ParkedTabIds, parkedId) || after.ActiveTabId != fx.ws.ActiveTabId {
		t.Errorf("after closing a parked tab: parked %v active %q", after.ParkedTabIds, after.ActiveTabId)
	}
	if tab, _ := wstore.DBGet[*waveobj.Tab](ctx, parkedId); tab != nil {
		t.Error("the closed parked tab is still in the store")
	}
}

func TestAgentsUnparkBringsBackARunOrAll(t *testing.T) {
	ctx := context.Background()
	now := time.Now()
	fx := newParkFixture(t, now)
	if _, err := wcore.ParkEndedRunTabs(ctx, now); err != nil {
		t.Fatal(err)
	}
	srv := &WshServer{}
	before, err := srv.AgentsUnparkCommand(ctx, wshrpc.CommandAgentsUnparkData{})
	if err != nil {
		t.Fatal(err)
	}
	tab, _ := wstore.DBMustGet[*waveobj.Tab](ctx, fx.tabs["done-old-1"])
	runRef := tab.Meta.GetString(wstore.MetaKey_JarvisRunORef, "")
	one, err := srv.AgentsUnparkCommand(ctx, wshrpc.CommandAgentsUnparkData{RunOid: runRef})
	if err != nil {
		t.Fatal(err)
	}
	if one.Unparked != 2 || one.Parked != before.Parked-2 {
		t.Fatalf("one run: unparked %d, parked %d -> %d", one.Unparked, before.Parked, one.Parked)
	}
	ws := fx.read(t)
	if got := ws.TabIds[len(ws.TabIds)-2:]; !slices.Equal(got, fx.ids("done-old-1", "done-old-2")) {
		t.Errorf("the run's tabs came back as %v", got)
	}
	// a parked id whose tab is gone is dropped, not brought back
	ws.ParkedTabIds = append(ws.ParkedTabIds, "no-such-tab")
	if err := wstore.DBUpdate(ctx, ws); err != nil {
		t.Fatal(err)
	}
	if _, err := srv.AgentsUnparkCommand(ctx, wshrpc.CommandAgentsUnparkData{All: true}); err != nil {
		t.Fatal(err)
	}
	ws = fx.read(t)
	if len(ws.ParkedTabIds) != 0 || slices.Contains(ws.TabIds, "no-such-tab") {
		t.Errorf("after --all: parked %v, roster holds the missing tab: %v", ws.ParkedTabIds, slices.Contains(ws.TabIds, "no-such-tab"))
	}
	for _, name := range []string{"cancelled-old", "run-gone"} {
		if !slices.Contains(ws.TabIds, fx.tabs[name]) {
			t.Errorf("%s did not come back", name)
		}
	}
}
