// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/jarvisstate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The closing of agent workers (spec 2026-12-05-kael-sync-agent-workers-design, "Sleep, RAM and closing" and
// "Orphans"): `wsh agents close`, the hour close the run queue's loop makes, the person's Acknowledge of an orphan, and
// the hook that frees a closed worker's chunks. A worker's tab closes as any agent tab does, through wcore.DeleteTab,
// so its conversation stays in Library.

const (
	// workerCloseHoldPrefix keys a worker's block in the origin holds (originHeld) for a close that failed, beside the
	// runs' and the notice's.
	workerCloseHoldPrefix = "workerclose:"
	// workerCloseRetry is how long a close that failed waits before the next pass tries it again.
	workerCloseRetry = 5 * time.Minute
)

// the side effects, as vars so tests script them without a store or a workspace
var (
	// findCloseWorkspace is the workspace holding a tab, "" for a tab in none.
	findCloseWorkspace = wstore.DBFindWorkspaceForTabId
	// closeTab deletes a tab and its blocks, and broadcasts the change so the app drops its card.
	closeTab = wcore.DeleteTab
	// loadWorkerBlocks reads the stored blocks with these ids, shared (wstore's Shared readers): the hour close asks
	// every 15 s, and only a block that changed since is decoded again. A block that is gone is left out of the map.
	loadWorkerBlocks = func(ctx context.Context, ids []string) (map[string]*waveobj.Block, error) {
		return wstore.DBGetObjsShared[*waveobj.Block](ctx, ids)
	}
	// readCloseTab is a tab as the store holds it, nil for one that is gone.
	readCloseTab = func(ctx context.Context, tabId string) (*waveobj.Tab, error) {
		return wstore.DBGet[*waveobj.Tab](ctx, tabId)
	}
	// detachAgentEverywhere frees every chunk's workref that names a closed worker's tab.
	detachAgentEverywhere = jarvisstate.DetachAgentEverywhere
)

func init() {
	// DeleteTab calls it before the tab's blocks go, for every tab that closes, as orchestrate sets WorkerTabCloseHook
	wcore.AgentTabCloseHook = onAgentTabClose
}

// AgentsCloseCommand closes an idle or sleeping worker of the caller's. Whose worker it is and what it is doing is
// agentworker.CloseBlocker's rule.
func (ws *WshServer) AgentsCloseCommand(ctx context.Context, data wshrpc.CommandAgentsCloseData) error {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), data.Tab)
	if err != nil {
		return err
	}
	caller, err := closeCaller(facts, data.FromORef)
	if err != nil {
		return err
	}
	if refusal := agentworker.CloseBlocker(target.TabId, target.ParentTab, caller.OID, target.State); refusal != "" {
		return errors.New(refusal)
	}
	return closeWorkerTab(ctx, target.TabId)
}

// closeCaller is the tab of the agent whose terminal ran wsh agents close, found from the block wsh ran in, so the
// caller cannot name another agent as itself.
func closeCaller(facts *agentRosterFacts, fromORef string) (*waveobj.Tab, error) {
	oref, err := waveobj.ParseORef(fromORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		return nil, fmt.Errorf("cannot tell who is closing the worker: %q is not a block; wsh agents close runs inside an agent's terminal", fromORef)
	}
	for _, tf := range facts.Tabs {
		if slices.Contains(tf.Tab.BlockIds, oref.OID) {
			return tf.Tab, nil
		}
	}
	return nil, fmt.Errorf("cannot tell who is closing the worker: block %s is in no tab", oref.OID)
}

// closeWorkerTab deletes a worker's tab, with its terminal and process. It never closes the workspace or window
// beside it, even for the last tab in it: closing a worker must not take the person's window with it.
func closeWorkerTab(ctx context.Context, tabId string) error {
	short := agentworker.ShortTab(tabId)
	workspaceId, err := findCloseWorkspace(ctx, tabId)
	if err != nil {
		return fmt.Errorf("finding the workspace of worker %s: %w", short, err)
	}
	if workspaceId == "" {
		return fmt.Errorf("worker %s is in no workspace, so its tab cannot be closed", short)
	}
	if _, err := closeTab(ctx, workspaceId, tabId, false); err != nil {
		return fmt.Errorf("closing worker %s: %w", short, err)
	}
	return nil
}

// AgentsAckOrphanCommand is the person's Acknowledge of an orphaned worker's answer: it clears the two marks its
// attention item is derived from, and stamps the Acknowledge (agent:orphanack), which the orphan's hour close counts
// from (agentworker.DueClose). A tab that is gone has nothing left to acknowledge, and one with no orphan mark is
// already acknowledged: neither is an error, and neither is written, so a second press does not move the hour.
func (ws *WshServer) AgentsAckOrphanCommand(ctx context.Context, data wshrpc.CommandAgentsAckOrphanData) error {
	tab := strings.TrimSpace(data.Tab)
	if tab == "" {
		return errors.New("a tab id is required: the orphaned worker's tab")
	}
	blockId := tabAgentBlock(ctx, tab)
	if blockId == "" {
		return nil
	}
	meta, err := readBlockMeta(ctx, blockId)
	if err != nil {
		return fmt.Errorf("reading the orphaned worker %s: %w", agentworker.ShortTab(tab), err)
	}
	if metaMillis(meta, waveobj.MetaKey_AgentOrphanTs) <= 0 {
		return nil
	}
	err = updateBlockMeta(ctx, blockId, waveobj.MetaMapType{
		waveobj.MetaKey_AgentOrphanTs:   nil,
		waveobj.MetaKey_AgentOrphanLine: nil,
		waveobj.MetaKey_AgentOrphanAck:  originNow().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("acknowledging the orphaned worker %s: %w", agentworker.ShortTab(tab), err)
	}
	return nil
}

// closeRestedWorkers closes the workers that slept an hour after their notice, with no message since
// (agentworker.DueClose). The run queue's loop calls it on every evaluation. It reads nothing when no worker is open,
// and otherwise only the blocks of the worker set, never every block: one shared read for all of them. A close that
// fails is logged and held for workerCloseRetry, and the next worker is still looked at.
func closeRestedWorkers(ctx context.Context) {
	workerBlocksSeed(ctx)
	if !workerBlocksAny() {
		return
	}
	ids := workerBlocksList()
	blocks, err := loadWorkerBlocks(ctx, ids)
	if err != nil {
		log.Printf("agent workers: reading the worker blocks to close the ones that rested: %v\n", err)
		return
	}
	now := originNow()
	for _, blockId := range ids {
		if ctx.Err() != nil {
			return
		}
		block := blocks[blockId]
		if block == nil {
			// the block went without its tab's close hook hearing of it: nothing left to close or to read
			workerBlocksRemove(blockId)
			continue
		}
		key := workerCloseHoldPrefix + blockId
		if originIsHeld(key) {
			continue
		}
		exited, _ := controllerExited(blockId)
		facts := agentworker.CloseFacts{
			Sleeping:       metaMillis(block.Meta, waveobj.MetaKey_AgentSleeping),
			NoticeTs:       metaMillis(block.Meta, waveobj.MetaKey_AgentNoticeTs),
			TurnEnd:        metaMillis(block.Meta, waveobj.MetaKey_AgentTurnEnd),
			NoticeOwed:     metaMillis(block.Meta, waveobj.MetaKey_AgentNoticeOwed),
			OrphanTs:       metaMillis(block.Meta, waveobj.MetaKey_AgentOrphanTs),
			OrphanAck:      metaMillis(block.Meta, waveobj.MetaKey_AgentOrphanAck),
			ProcessRunning: !exited,
		}
		if !agentworker.DueClose(facts, now) {
			continue
		}
		tabId, ok := strings.CutPrefix(block.ParentORef, waveobj.OType_Tab+":")
		if !ok || tabId == "" {
			log.Printf("agent workers: worker block %s sits in %q, not a tab: not closing it\n", blockId, block.ParentORef)
			holdOrigin(key, workerCloseRetry)
			continue
		}
		if err := closeWorkerTab(ctx, tabId); err != nil {
			log.Printf("agent workers: closing the worker that rested an hour: %v\n", err)
			holdOrigin(key, workerCloseRetry)
			continue
		}
		log.Printf("agent workers: closed worker %s, asleep for %s since its notice\n", agentworker.ShortTab(tabId), agentworker.CloseAfter)
	}
}

// onAgentTabClose is wcore.AgentTabCloseHook: a tab about to close, with its blocks still stored. For a worker's tab
// only (its tab meta names a parent) it forgets the worker's blocks and detaches the agent workrefs that name the tab
// from every chunk, so no chunk keeps a ref nothing works on; the chunk keeps its status. It lives here, not in
// pkg/agentworker, which jarvis imports while jarvisstate imports jarvis. A failure is logged and never stops the
// close.
func onAgentTabClose(ctx context.Context, tabId string) {
	tab, err := readCloseTab(ctx, tabId)
	if err != nil {
		log.Printf("agent workers: reading tab %s as it closes: %v\n", tabId, err)
		return
	}
	if tab == nil || agentworker.ParentOf(tab.Meta) == "" {
		return
	}
	for _, blockId := range tab.BlockIds {
		workerBlocksRemove(blockId)
	}
	if err := detachAgentEverywhere(ctx, tabId); err != nil {
		log.Printf("agent workers: freeing the chunks of closed worker %s: %v\n", agentworker.ShortTab(tabId), err)
	}
}
