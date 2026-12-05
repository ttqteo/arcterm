// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"os"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// TestMain gives the tests a real wstore in a throwaway data dir.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "wcore-test-*")
	if err != nil {
		panic(err)
	}
	wavebase.DataHome_VarCache = dir
	if err := wavebase.EnsureWaveDBDir(); err != nil {
		panic(err)
	}
	if err := wstore.InitWStore(); err != nil {
		panic(err)
	}
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}

// stubTabUpdates replaces the broadcast seam with a recorder, so a test needs no event broker.
func stubTabUpdates(t *testing.T) *[]waveobj.UpdatesRtnType {
	t.Helper()
	var sent []waveobj.UpdatesRtnType
	old := sendTabUpdates
	t.Cleanup(func() { sendTabUpdates = old })
	sendTabUpdates = func(u waveobj.UpdatesRtnType) { sent = append(sent, u) }
	return &sent
}

// closableTab stores a workspace of two tabs, a kept one (active) and the one to close, and gives the tab to close
// the blocks named: a block with a sub block id that no block holds cannot be deleted, so DeleteTab fails on it.
// It returns the workspace, the tab to close and its blocks' ids.
func closableTab(t *testing.T, blocks ...*waveobj.Block) (wsId, tabId string, blockIds []string) {
	t.Helper()
	ctx := context.Background()
	wsId, tabId = uuid.NewString(), uuid.NewString()
	keptId := uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: keptId, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	for _, b := range blocks {
		b.OID = uuid.NewString()
		b.ParentORef = waveobj.MakeORef(waveobj.OType_Tab, tabId).String()
		b.Meta = waveobj.MetaMapType{}
		if err := wstore.DBInsert(ctx, b); err != nil {
			t.Fatal(err)
		}
		blockIds = append(blockIds, b.OID)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, BlockIds: blockIds, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	ws := &waveobj.Workspace{OID: wsId, TabIds: []string{keptId, tabId}, ActiveTabId: keptId, Meta: waveobj.MetaMapType{}}
	if err := wstore.DBInsert(ctx, ws); err != nil {
		t.Fatal(err)
	}
	return wsId, tabId, blockIds
}

// updated reports whether the updates hold an update of the given kind for the object.
func updated(updates waveobj.UpdatesRtnType, updateType, otype, oid string) bool {
	return slices.ContainsFunc(updates, func(u waveobj.WaveObjUpdate) bool {
		return u.UpdateType == updateType && u.OType == otype && u.OID == oid
	})
}

// the app drops a tab only on a broadcast workspace update: a backend close (`wsh agents close`, a sweep, a lead's
// close) collects no updates of its own, and without this broadcast the closed worker stayed a card
func TestDeleteTabBroadcastsWithoutCollector(t *testing.T) {
	sent := stubTabUpdates(t)
	wsId, tabId, _ := closableTab(t)

	if _, err := DeleteTab(context.Background(), wsId, tabId, false); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 1 {
		t.Fatalf("got %d broadcasts, want 1", len(*sent))
	}
	var wsSent *waveobj.Workspace
	for _, u := range (*sent)[0] {
		if u.OType == waveobj.OType_Workspace && u.OID == wsId {
			wsSent, _ = u.Obj.(*waveobj.Workspace)
		}
	}
	if wsSent == nil || slices.Contains(wsSent.TabIds, tabId) {
		t.Fatalf("want the workspace broadcast without tab %s, got %+v", tabId, (*sent)[0])
	}
	if !updated((*sent)[0], waveobj.UpdateType_Delete, waveobj.OType_Tab, tabId) {
		t.Fatalf("want the tab's delete broadcast, got %+v", (*sent)[0])
	}
}

// a service collects its updates and returns them to the app itself, so DeleteTab must not send them a second time
func TestDeleteTabLeavesCollectorToCaller(t *testing.T) {
	sent := stubTabUpdates(t)
	wsId, tabId, _ := closableTab(t)
	ctx := waveobj.ContextWithUpdates(context.Background())

	if _, err := DeleteTab(ctx, wsId, tabId, false); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 0 {
		t.Fatalf("got %d broadcasts, want none: the caller's collector holds them", len(*sent))
	}
	if !updated(waveobj.ContextGetUpdatesRtn(ctx), waveobj.UpdateType_Delete, waveobj.OType_Tab, tabId) {
		t.Fatalf("the caller's collector must hold the tab's delete, got %+v", waveobj.ContextGetUpdatesRtn(ctx))
	}
}

// a DeleteTab that fails part-way may already have closed blocks, which are gone, so what it did is still broadcast
func TestDeleteTabBroadcastsAfterFailure(t *testing.T) {
	sent := stubTabUpdates(t)
	wsId, tabId, blockIds := closableTab(t, &waveobj.Block{}, &waveobj.Block{SubBlockIds: []string{"no-such-block"}})

	if _, err := DeleteTab(context.Background(), wsId, tabId, false); err == nil {
		t.Fatal("the delete error must be returned: the second block cannot be deleted")
	}
	if len(*sent) != 1 {
		t.Fatalf("got %d broadcasts, want the partial updates sent once", len(*sent))
	}
	if !updated((*sent)[0], waveobj.UpdateType_Delete, waveobj.OType_Block, blockIds[0]) {
		t.Fatalf("want the first block's delete, which did happen, broadcast: %+v", (*sent)[0])
	}
}

// the agent hook hears the tab right after the worker hook, while the tab and its blocks are still stored, since the
// close deletes the blocks before their processes end and the hook reads what the tab names
func TestDeleteTabCallsAgentCloseHook(t *testing.T) {
	stubTabUpdates(t)
	wsId, tabId, _ := closableTab(t, &waveobj.Block{})
	oldWorker, oldAgent := WorkerTabCloseHook, AgentTabCloseHook
	t.Cleanup(func() { WorkerTabCloseHook, AgentTabCloseHook = oldWorker, oldAgent })
	var calls []string
	tabStored := func(ctx context.Context, id string) bool {
		tab, _ := wstore.DBGet[*waveobj.Tab](ctx, id)
		return tab != nil && len(tab.BlockIds) == 1
	}
	WorkerTabCloseHook = func(ctx context.Context, id string) {
		if id == tabId && tabStored(ctx, id) {
			calls = append(calls, "worker")
		}
	}
	AgentTabCloseHook = func(ctx context.Context, id string) {
		if id == tabId && tabStored(ctx, id) {
			calls = append(calls, "agent")
		}
	}

	if _, err := DeleteTab(context.Background(), wsId, tabId, false); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(calls, []string{"worker", "agent"}) {
		t.Fatalf("hooks heard %v, want the worker hook then the agent hook, each with the tab still stored", calls)
	}
}

// a tab that is not in the workspace is refused before any hook runs: a hook acts on a close that happens
func TestDeleteTabCallsNoHookForATabItDoesNotClose(t *testing.T) {
	stubTabUpdates(t)
	wsId, _, _ := closableTab(t)
	oldAgent := AgentTabCloseHook
	t.Cleanup(func() { AgentTabCloseHook = oldAgent })
	called := false
	AgentTabCloseHook = func(context.Context, string) { called = true }

	if _, err := DeleteTab(context.Background(), wsId, uuid.NewString(), false); err == nil {
		t.Fatal("a tab outside the workspace must be refused")
	}
	if called {
		t.Fatal("the agent hook must not hear a tab that is not closing")
	}
}
