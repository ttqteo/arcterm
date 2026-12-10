// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// resetWorkerBlocks empties the set and re-arms its seed for a test, and puts both back when it ends.
func resetWorkerBlocks(t *testing.T) {
	t.Helper()
	reset := func() {
		workerBlocksMu.Lock()
		workerBlocks = map[string]struct{}{}
		workerBlocksMu.Unlock()
		workerBlocksSeedMu.Lock()
		workerBlocksSeeded = false
		workerBlocksSeedMu.Unlock()
	}
	reset()
	oldLoad := workerBlocksLoadTabs
	t.Cleanup(func() {
		workerBlocksLoadTabs = oldLoad
		reset()
	})
}

func TestWorkerBlocksAddRemove(t *testing.T) {
	resetWorkerBlocks(t)
	if workerBlocksAny() {
		t.Fatal("a fresh set reports a worker block")
	}
	workerBlocksAdd("b-2")
	workerBlocksAdd("b-1")
	workerBlocksAdd("b-2") // twice is once
	if !workerBlocksAny() {
		t.Fatal("the set holds two blocks and says it is empty")
	}
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-1", "b-2"}) {
		t.Fatalf("list = %v, want [b-1 b-2]", got)
	}
	// the list is a copy: changing it must not change the set
	list := workerBlocksList()
	list[0] = "changed"
	workerBlocksRemove("b-1")
	workerBlocksRemove("never-added") // removing what is not there is no error
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-2"}) {
		t.Fatalf("after remove, list = %v, want [b-2]", got)
	}
	workerBlocksRemove("b-2")
	if workerBlocksAny() || len(workerBlocksList()) != 0 {
		t.Fatalf("an emptied set still holds %v", workerBlocksList())
	}
}

func TestWorkerBlocksSeedAddsEveryBlockOfAWorkersTab(t *testing.T) {
	resetWorkerBlocks(t)
	calls := 0
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) {
		calls++
		return []*waveobj.Tab{
			{OID: "t-worker", BlockIds: []string{"b-w1", "b-w2"}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "t-parent"}},
			{OID: "t-parent", BlockIds: []string{"b-p"}},
			{OID: "t-plain", BlockIds: []string{"b-x"}, Meta: waveobj.MetaMapType{"display:name": "shell"}},
			{OID: "t-empty-parent", BlockIds: []string{"b-e"}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: ""}},
			{OID: "t-no-blocks", Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "t-parent"}},
		}, nil
	}
	workerBlocksSeed(context.Background())
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-w1", "b-w2"}) {
		t.Fatalf("seeded %v, want only the blocks of the tab with a parent: [b-w1 b-w2]", got)
	}
	// it scans once: a second call, and the blocks added or removed since, leave the scan alone
	workerBlocksAdd("b-new")
	workerBlocksRemove("b-w1")
	workerBlocksSeed(context.Background())
	if calls != 1 {
		t.Errorf("the tab scan ran %d times, want once", calls)
	}
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-new", "b-w2"}) {
		t.Errorf("a second seed changed the set: %v", got)
	}
}

func TestWorkerBlocksSeedFailureLeavesTheSetEmpty(t *testing.T) {
	resetWorkerBlocks(t)
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) { return nil, errors.New("the store is down") }
	workerBlocksSeed(context.Background())
	if workerBlocksAny() {
		t.Fatalf("a failed scan left %v in the set", workerBlocksList())
	}
	// a worker started after the failed seed is still tracked
	workerBlocksAdd("b-after")
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-after"}) {
		t.Errorf("list = %v, want [b-after]", got)
	}
}

// a scan that fails is tried again on the next call, and once one succeeds the set holds the workers an earlier wavesrv
// left open; after that success no call scans again
func TestWorkerBlocksSeedRetriesAfterAFailedScan(t *testing.T) {
	resetWorkerBlocks(t)
	calls := 0
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) {
		calls++
		if calls == 1 {
			return nil, errors.New("the store is busy")
		}
		return []*waveobj.Tab{
			{OID: "t-worker", BlockIds: []string{"b-w"}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "t-parent"}},
		}, nil
	}
	workerBlocksSeed(context.Background())
	if workerBlocksAny() {
		t.Fatalf("a failed scan left %v in the set", workerBlocksList())
	}
	workerBlocksSeed(context.Background())
	if got := workerBlocksList(); !slices.Equal(got, []string{"b-w"}) {
		t.Fatalf("after the retry the set is %v, want [b-w]", got)
	}
	workerBlocksSeed(context.Background())
	if calls != 2 {
		t.Errorf("the tab scan ran %d times, want 2: one failure, one success, then none", calls)
	}
}
