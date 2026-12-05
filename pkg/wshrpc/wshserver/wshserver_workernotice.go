// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"maps"
	"slices"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The notice a worker's parent is told when the turn it gave ended (spec 2026-12-05-kael-sync-agent-workers-design).
// The run queue's loop calls notifyWorkerParents on every evaluation, as it calls notifyOrigins. The interface task
// lands the stub and the set of worker blocks the passes gate on; the notice task replaces the stub.

// notifyWorkerParents tells each worker's parent, once, that the worker's turn ended.
func notifyWorkerParents(ctx context.Context) {}

// The worker blocks: the agent block of every tab `wsh agents start` made, kept in memory so the notice and the hour
// close cost nothing on a machine with no worker. A start adds its block, the close hook removes it, and the first
// pass seeds the set with the workers an earlier wavesrv left open.
var (
	workerBlocksMu sync.Mutex
	workerBlocks   = map[string]struct{}{}
	// workerBlocksSeedOnce makes workerBlocksSeed scan the tabs once per process.
	workerBlocksSeedOnce sync.Once
	// workerBlocksLoadTabs reads every tab for the seed. A var so tests need no store.
	workerBlocksLoadTabs = func(ctx context.Context) ([]*waveobj.Tab, error) {
		return wstore.DBGetAllObjsByTypeShared[*waveobj.Tab](ctx, waveobj.OType_Tab)
	}
)

// workerBlocksAdd records blockId as a worker's block.
func workerBlocksAdd(blockId string) {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	workerBlocks[blockId] = struct{}{}
}

// workerBlocksRemove forgets blockId; one that was never recorded is no error.
func workerBlocksRemove(blockId string) {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	delete(workerBlocks, blockId)
}

// workerBlocksAny says the set holds a block: the cheap test a pass makes before it reads anything else.
func workerBlocksAny() bool {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	return len(workerBlocks) > 0
}

// workerBlocksList is a copy of the set, in block id order.
func workerBlocksList() []string {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	return slices.Sorted(maps.Keys(workerBlocks))
}

// workerBlocksSeed adds, once per process, every block of every tab whose meta names a parent (agent:parenttab): the
// workers a wavesrv that has since stopped started. It is one scan of the tabs. A scan that fails is logged and
// leaves the set as it is: the workers started since this process began are still added by their start.
func workerBlocksSeed(ctx context.Context) {
	workerBlocksSeedOnce.Do(func() {
		tabs, err := workerBlocksLoadTabs(ctx)
		if err != nil {
			log.Printf("agent workers: reading the tabs to find the workers an earlier run left open: %v", err)
			return
		}
		workerBlocksMu.Lock()
		defer workerBlocksMu.Unlock()
		for _, tab := range tabs {
			if agentworker.ParentOf(tab.Meta) == "" {
				continue
			}
			for _, blockId := range tab.BlockIds {
				workerBlocks[blockId] = struct{}{}
			}
		}
	})
}
