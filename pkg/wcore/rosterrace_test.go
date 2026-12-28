// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The sidebar draws only the tabs on their workspace's TabIds. On 2026-12-28 an agent opened while a run's worker tab
// was closing ran on with no row anywhere: the close wrote back the workspace it had read before the agent's tab was
// there. These tests change the workspace in the middle of each writer.

func storedWorkspace(t *testing.T, wsId string) *waveobj.Workspace {
	t.Helper()
	ws, err := wstore.DBMustGet[*waveobj.Workspace](context.Background(), wsId)
	if err != nil {
		t.Fatal(err)
	}
	return ws
}

// openTab opens a tab with no block, as the app does for a tab it fills itself (a block needs the event broker).
func openTab(t *testing.T, wsId string, activate bool) string {
	t.Helper()
	id, err := CreateTab(context.Background(), wsId, "opened", activate, true)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestDeleteTabKeepsATabOpenedDuringTheClose(t *testing.T) {
	stubTabUpdates(t)
	wsId, tabId, _ := closableTab(t, &waveobj.Block{})
	old := WorkerTabCloseHook
	t.Cleanup(func() { WorkerTabCloseHook = old })
	var opened string
	WorkerTabCloseHook = func(context.Context, string) { opened = openTab(t, wsId, true) }

	newActive, err := DeleteTab(context.Background(), wsId, tabId, false)
	if err != nil {
		t.Fatal(err)
	}
	ws := storedWorkspace(t, wsId)
	if !slices.Contains(ws.TabIds, opened) {
		t.Errorf("the tab opened during the close is off the roster: %v", ws.TabIds)
	}
	if slices.Contains(ws.TabIds, tabId) {
		t.Errorf("the closed tab is still on the roster: %v", ws.TabIds)
	}
	if ws.ActiveTabId != opened || newActive != opened {
		t.Errorf("active tab stored %q, returned %q, want the one opened during the close, %q", ws.ActiveTabId, newActive, opened)
	}
}

// the same loss one step further in: closing an agent block settles the pins, which reads every stored block between
// reading the workspace and writing it
func TestDeleteBlockKeepsATabOpenedWhileItUnpins(t *testing.T) {
	closed, kept := uuid.NewString(), uuid.NewString()
	wsId, _, blockIds := pinnedTab(t, kept, []string{closed, ""}, map[string]any{closed: 1.0, kept: 2.0})
	old := liveTranscriptPaths
	t.Cleanup(func() { liveTranscriptPaths = old })
	var opened string
	liveTranscriptPaths = func(ctx context.Context) ([]string, error) {
		opened = openTab(t, wsId, false)
		return old(ctx)
	}

	if err := unpinClosedBlock(context.Background(), mustBlock(t, blockIds[0])); err != nil {
		t.Fatal(err)
	}
	if ws := storedWorkspace(t, wsId); !slices.Contains(ws.TabIds, opened) {
		t.Errorf("the tab opened while the pins settled is off the roster: %v", ws.TabIds)
	}
	if pins := storedPins(t, wsId); len(pins) != 1 || pins[kept] == nil {
		t.Errorf("pins = %v, want only the kept agent's", pins)
	}
}

func mustBlock(t *testing.T, blockId string) *waveobj.Block {
	t.Helper()
	b, err := wstore.DBMustGet[*waveobj.Block](context.Background(), blockId)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// tabs opened, activated and unparked at the same time all end up on the roster, each once
func TestConcurrentTabWritesLoseNone(t *testing.T) {
	ctx := context.Background()
	wsId, _, _ := closableTab(t)
	const n = 40
	var want []string
	for i := range n {
		tab := &waveobj.Tab{OID: uuid.NewString(), Name: fmt.Sprintf("parked %d", i), Meta: waveobj.MetaMapType{}}
		if err := wstore.DBInsert(ctx, tab); err != nil {
			t.Fatal(err)
		}
		want = append(want, tab.OID)
	}
	if err := wstore.DBUpdateFn(ctx, wsId, func(ws *waveobj.Workspace) { ws.ParkedTabIds = slices.Clone(want) }); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			id, err := CreateTab(ctx, wsId, "opened", true, true)
			if err != nil {
				t.Error(err)
			}
			mu.Lock()
			defer mu.Unlock()
			want = append(want, id)
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		if back, err := UnparkTabs(ctx, ""); err != nil || back < n {
			t.Errorf("unparked %d, %v, want at least %d", back, err, n)
		}
	}()
	wg.Wait()

	ws := storedWorkspace(t, wsId)
	count := map[string]int{}
	for _, id := range ws.TabIds {
		count[id]++
	}
	lost := 0
	for _, id := range want {
		if count[id] != 1 {
			lost++
		}
	}
	if lost > 0 || len(ws.ParkedTabIds) != 0 {
		t.Fatalf("%d of %d tabs are not on the roster exactly once, %d still parked", lost, len(want), len(ws.ParkedTabIds))
	}
}

// the app sends the whole order it last saw: a tab opened since is kept, one closed since does not come back
func TestUpdateWorkspaceTabIdsOnlyReorders(t *testing.T) {
	ctx := context.Background()
	wsId, second, _ := closableTab(t)
	first := storedWorkspace(t, wsId).TabIds[0]
	closed := uuid.NewString()
	opened := openTab(t, wsId, false)

	if err := UpdateWorkspaceTabIds(ctx, wsId, []string{second, closed, first}); err != nil {
		t.Fatal(err)
	}
	if got, want := storedWorkspace(t, wsId).TabIds, []string{second, first, opened}; !slices.Equal(got, want) {
		t.Fatalf("roster = %v, want %v", got, want)
	}
	if err := UpdateWorkspaceTabIds(ctx, uuid.NewString(), nil); err == nil {
		t.Fatal("a workspace that is not stored must be an error")
	}
}
