// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Parking the sessions of runs that ended. A run's lead, workers and reviewers each keep a tab after the run is done
// or cancelled, until someone closes the run, and the cockpit loads every tab of the workspace at launch: on
// 2026-12-01 a store held 1,666 tabs, 1,559 of them on ended runs, and the page's main thread stood still for about
// 12 of the launch's first 28 seconds working through them. A parked tab moves from the workspace's TabIds to its
// ParkedTabIds: the tab, its block and the conversation stay in the store, and the cockpit, which reads TabIds, no
// longer loads it. UnparkTabs puts them back.

// ParkAfter is how long a run has been over before its sessions are parked: the day after, its rows are still what
// the person reads and closes.
const ParkAfter = 24 * time.Hour

// the Run.Status values of a run that is over (pkg/jarvis RunStatus_Done, RunStatus_Cancelled; wcore cannot import it)
const (
	runStatusDone      = "done"
	runStatusCancelled = "cancelled"
)

// block meta marks of a session that is not a leftover: its process runs under this server (pkg/blockcontroller
// MetaKey_AgentLive), or it is asleep and waits for a Wake
const (
	metaKeyAgentLive      = "agent:live"
	metaKeyAgentRestoring = "agent:restoring"
)

// ParkTab is what the rule reads of one tab.
type ParkTab struct {
	TabId  string
	Active bool // the workspace's active tab
	RunOid string
	// the run's status and when it ended (its CompletedTs, or its CreatedTs for a run that never sealed); RunFound is
	// false for a run no longer in the store, whose tab is parked as an ended run's
	RunFound  bool
	RunStatus string
	RunEndTs  int64
	Held      bool // a block of it is live, restoring or asleep
}

// ShouldPark is whether a tab is an ended run's leftover session: it works for a run, the run is done or cancelled
// (or gone) for longer than ParkAfter, and nothing of it runs or sleeps. The active tab never parks.
func ShouldPark(t ParkTab, now time.Time) bool {
	if t.RunOid == "" || t.Active || t.Held {
		return false
	}
	if !t.RunFound {
		return true
	}
	if t.RunStatus != runStatusDone && t.RunStatus != runStatusCancelled {
		return false
	}
	return now.Sub(time.UnixMilli(t.RunEndTs)) >= ParkAfter
}

// SplitParked splits tabIds into those that stay and those that park, each in its order.
func SplitParked(tabIds []string, park func(tabId string) bool) (keep []string, parked []string) {
	keep = make([]string, 0, len(tabIds))
	for _, id := range tabIds {
		if park(id) {
			parked = append(parked, id)
		} else {
			keep = append(keep, id)
		}
	}
	return keep, parked
}

func runOidOfTab(tab *waveobj.Tab) string {
	ref := tab.Meta.GetString(wstore.MetaKey_JarvisRunORef, "")
	return strings.TrimPrefix(ref, waveobj.OType_Run+":")
}

// metaSet is whether a meta mark holds something: not absent, empty, false or zero.
func metaSet(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case string:
		return x != ""
	case bool:
		return x
	case float64:
		return x != 0
	case int64:
		return x != 0
	case int:
		return x != 0
	}
	return true
}

func tabHeld(ctx context.Context, tab *waveobj.Tab) bool {
	for _, blockId := range tab.BlockIds {
		block, _ := wstore.DBGet[*waveobj.Block](ctx, blockId)
		if block == nil {
			continue
		}
		if metaSet(block.Meta[metaKeyAgentLive]) || metaSet(block.Meta[metaKeyAgentRestoring]) {
			return true
		}
		if metaSet(block.Meta[waveobj.MetaKey_AgentSleeping]) {
			return true
		}
	}
	return false
}

// ParkEndedRunTabs moves every workspace's leftover sessions of ended runs (ShouldPark) to its ParkedTabIds, and
// returns how many it moved. A boot calls it before the listeners are up, so the cockpit's first read of the
// workspace is already the short list; it publishes nothing.
func ParkEndedRunTabs(ctx context.Context, now time.Time) (int, error) {
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return 0, fmt.Errorf("listing workspaces: %w", err)
	}
	total := 0
	for _, ws := range workspaces {
		runs := map[string]*waveobj.Run{}
		keep, parked := SplitParked(ws.TabIds, func(tabId string) bool {
			tab, _ := wstore.DBGet[*waveobj.Tab](ctx, tabId)
			if tab == nil {
				return false
			}
			runOid := runOidOfTab(tab)
			if runOid == "" || tabId == ws.ActiveTabId {
				return false
			}
			run, seen := runs[runOid]
			if !seen {
				run, _ = wstore.DBGet[*waveobj.Run](ctx, runOid)
				runs[runOid] = run
			}
			t := ParkTab{TabId: tabId, RunOid: runOid, RunFound: run != nil}
			if run != nil {
				t.RunStatus = run.Status
				t.RunEndTs = max(run.CompletedTs, run.CreatedTs)
			}
			if !ShouldPark(t, now) {
				return false
			}
			// read last: most tabs are settled by the run alone
			return !tabHeld(ctx, tab)
		})
		if len(parked) == 0 {
			continue
		}
		ws.TabIds = keep
		ws.ParkedTabIds = append(ws.ParkedTabIds, parked...)
		if err := wstore.DBUpdate(ctx, ws); err != nil {
			return total, fmt.Errorf("parking %d tabs of workspace %s: %w", len(parked), ws.OID, err)
		}
		total += len(parked)
	}
	return total, nil
}

// UnparkTabs puts parked tabs back at the end of their workspace's TabIds and publishes the workspace: those of the
// run runOid, or every parked tab when runOid is "". A parked id whose tab is gone is dropped. Returns how many came
// back.
func UnparkTabs(ctx context.Context, runOid string) (int, error) {
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return 0, fmt.Errorf("listing workspaces: %w", err)
	}
	total := 0
	for _, ws := range workspaces {
		if len(ws.ParkedTabIds) == 0 {
			continue
		}
		// read before the write: there can be thousands of parked tabs, and the write holds the store
		leaves := map[string]bool{} // the parked ids that go, and whether the tab comes back
		for _, tabId := range ws.ParkedTabIds {
			tab, _ := wstore.DBGet[*waveobj.Tab](ctx, tabId)
			if tab == nil {
				leaves[tabId] = false
			} else if runOid == "" || runOidOfTab(tab) == runOid {
				leaves[tabId] = true
			}
		}
		if len(leaves) == 0 {
			continue
		}
		moved := 0
		err := wstore.DBUpdateFn(ctx, ws.OID, func(ws *waveobj.Workspace) {
			still, left := SplitParked(ws.ParkedTabIds, func(tabId string) bool {
				_, ok := leaves[tabId]
				return ok
			})
			ws.ParkedTabIds = still
			for _, tabId := range left {
				if leaves[tabId] {
					ws.TabIds = append(ws.TabIds, tabId)
					moved++
				}
			}
		})
		if err != nil {
			return total, fmt.Errorf("unparking %d tabs of workspace %s: %w", len(leaves), ws.OID, err)
		}
		SendWaveObjUpdate(waveobj.ORef{OType: waveobj.OType_Workspace, OID: ws.OID})
		total += moved
	}
	return total, nil
}

// ParkedTabCount is how many tabs are parked, over every workspace.
func ParkedTabCount(ctx context.Context) (int, error) {
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, ws := range workspaces {
		n += len(ws.ParkedTabIds)
	}
	return n, nil
}

// takeTabId removes tabId from the workspace's TabIds, or from its ParkedTabIds, and returns the index it held in
// TabIds (-1 for a parked tab) and whether it was in either.
func takeTabId(ws *waveobj.Workspace, tabId string) (int, bool) {
	if idx := slices.Index(ws.TabIds, tabId); idx != -1 {
		ws.TabIds = slices.Delete(ws.TabIds, idx, idx+1)
		return idx, true
	}
	if idx := slices.Index(ws.ParkedTabIds, tabId); idx != -1 {
		ws.ParkedTabIds = slices.Delete(ws.ParkedTabIds, idx, idx+1)
		return -1, true
	}
	return -1, false
}
