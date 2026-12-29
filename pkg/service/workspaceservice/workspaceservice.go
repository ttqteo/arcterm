// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package workspaceservice

import (
	"context"
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/bgagents"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/tsgen/tsgenmeta"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const DefaultTimeout = 2 * time.Second

type WorkspaceService struct{}

func (svc *WorkspaceService) GetWorkspace_Meta() tsgenmeta.MethodMeta {
	return tsgenmeta.MethodMeta{
		ArgNames:   []string{"workspaceId"},
		ReturnDesc: "workspace",
	}
}

func (svc *WorkspaceService) GetWorkspace(workspaceId string) (*waveobj.Workspace, error) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	ws, err := wstore.DBGet[*waveobj.Workspace](ctx, workspaceId)
	if err != nil {
		return nil, fmt.Errorf("error getting workspace: %w", err)
	}
	return ws, nil
}

func (svc *WorkspaceService) CreateTab_Meta() tsgenmeta.MethodMeta {
	return tsgenmeta.MethodMeta{
		ArgNames:   []string{"workspaceId", "tabName", "activateTab"},
		ReturnDesc: "tabId",
	}
}

func (svc *WorkspaceService) CreateTab(workspaceId string, tabName string, activateTab bool) (string, waveobj.UpdatesRtnType, error) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	ctx = waveobj.ContextWithUpdates(ctx)
	tabId, err := wcore.CreateTab(ctx, workspaceId, tabName, activateTab, false)
	if err != nil {
		return "", nil, fmt.Errorf("error creating tab: %w", err)
	}
	updates := waveobj.ContextGetUpdatesRtn(ctx)
	go func() {
		defer func() {
			panichandler.PanicHandler("WorkspaceService:CreateTab:SendUpdateEvents", recover())
		}()
		wps.Broker.SendUpdateEvents(updates)
	}()
	return tabId, updates, nil
}

type CloseTabRtnType struct {
	CloseWindow    bool   `json:"closewindow,omitempty"`
	NewActiveTabId string `json:"newactivetabid,omitempty"`
}

func (svc *WorkspaceService) CloseTab_Meta() tsgenmeta.MethodMeta {
	return tsgenmeta.MethodMeta{
		ArgNames:   []string{"ctx", "workspaceId", "tabId"},
		ReturnDesc: "CloseTabRtn",
	}
}

// tabSessionIds is every Claude session the tab's blocks could be showing (bgagents.SessionIDs): the
// one a block's launch resumed, and the transcripts its agent reported, on the block's meta and in its
// latest status. Closing the tab kills each block's process tree, but a background session the tab
// only attached to runs in the Claude Code daemon, so CloseTab stops those by id.
func tabSessionIds(ctx context.Context, tabId string, blockIds []string) []string {
	// an agent reports its status under its block or its tab
	statusPaths := func(scope string) []string {
		var paths []string
		for _, ev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var d baseds.AgentStatusData
			if utilfn.ReUnmarshal(&d, ev.Data) == nil {
				paths = append(paths, d.TranscriptPath)
			}
		}
		return paths
	}
	out := bgagents.SessionIDs(nil, statusPaths(waveobj.MakeORef(waveobj.OType_Tab, tabId).String())...)
	for _, blockId := range blockIds {
		block, _ := wstore.DBGet[*waveobj.Block](ctx, blockId)
		if block == nil {
			continue
		}
		// one block's args at a time: a dangling --resume must not pair with the next block's first arg
		paths := append(statusPaths(waveobj.MakeORef(waveobj.OType_Block, blockId).String()),
			block.Meta.GetString(waveobj.MetaKey_AgentTranscriptPath, ""))
		for _, id := range bgagents.SessionIDs(block.Meta.GetStringList(waveobj.MetaKey_CmdArgs), paths...) {
			if !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
	}
	return out
}

// closeBrainstormSessions closes the tabs of the one-shot sessions the tab's brainstorm started, its builder check
// and its judge, whatever their state: the Agent tree nests them under the brainstorming agent, so they go with it
// instead of reading on as orphans. Each kind's record names its run.
func closeBrainstormSessions(ctx context.Context, tab *waveobj.Tab) {
	for _, keys := range [][2]string{
		{waveobj.MetaKey_BrainstormCheckChannel, waveobj.MetaKey_BrainstormCheckRun},
		{waveobj.MetaKey_BrainstormJudgeChannel, waveobj.MetaKey_BrainstormJudgeRun},
	} {
		channelId, runId := tab.Meta.GetString(keys[0], ""), tab.Meta.GetString(keys[1], "")
		if channelId == "" || runId == "" {
			continue
		}
		run, err := wstore.GetRun(ctx, channelId, runId)
		if err != nil {
			log.Printf("CloseTab %s: loading its brainstorm session %s: %v\n", tab.OID, runId, err)
			continue
		}
		if err := jarvis.CloseRunWorkerTabs(ctx, run); err != nil {
			log.Printf("CloseTab %s: closing its brainstorm session %s: %v\n", tab.OID, runId, err)
		}
	}
}

// returns the new active tabid
func (svc *WorkspaceService) CloseTab(ctx context.Context, workspaceId string, tabId string) (*CloseTabRtnType, waveobj.UpdatesRtnType, error) {
	ctx = waveobj.ContextWithUpdates(ctx)
	newActiveTabId, err := closeTabIn(ctx, workspaceId, tabId, true)
	if err != nil {
		return nil, nil, err
	}
	rtn := &CloseTabRtnType{}
	if newActiveTabId == "" {
		rtn.CloseWindow = true
	} else {
		rtn.NewActiveTabId = newActiveTabId
	}
	updates := waveobj.ContextGetUpdatesRtn(ctx)
	sendCloseUpdates(updates)
	return rtn, updates, nil
}

// CloseTabFromAfar closes a tab as CloseTab does, for the person at another machine: with no window there to close, the
// one here stays, even for its last tab.
func CloseTabFromAfar(ctx context.Context, workspaceId string, tabId string) error {
	ctx = waveobj.ContextWithUpdates(ctx)
	if _, err := closeTabIn(ctx, workspaceId, tabId, false); err != nil {
		return err
	}
	sendCloseUpdates(waveobj.ContextGetUpdatesRtn(ctx))
	return nil
}

type CloseTabsRtnType struct {
	CloseWindow bool              `json:"closewindow,omitempty"`
	Failed      map[string]string `json:"failed,omitempty"` // tab id to why it did not close
}

func (svc *WorkspaceService) CloseTabs_Meta() tsgenmeta.MethodMeta {
	return tsgenmeta.MethodMeta{
		ArgNames:   []string{"ctx", "workspaceId", "tabIds"},
		ReturnDesc: "CloseTabsRtn",
	}
}

// CloseTabs closes several tabs in one call, a run's sessions all at once: one after another here, with one broadcast of
// the updates at the end, where a CloseTab each costs the cockpit a round trip and a roster redraw per tab. The tabs of one
// workspace are closed in turn, not at once, since each close writes the workspace back whole. A tab that fails to close
// is named in Failed, and the next is still closed.
func (svc *WorkspaceService) CloseTabs(ctx context.Context, workspaceId string, tabIds []string) (*CloseTabsRtnType, waveobj.UpdatesRtnType, error) {
	ctx = waveobj.ContextWithUpdates(ctx)
	rtn := &CloseTabsRtnType{}
	for _, tabId := range tabIds {
		newActiveTabId, err := closeTabIn(ctx, workspaceId, tabId, true)
		if err != nil {
			if rtn.Failed == nil {
				rtn.Failed = map[string]string{}
			}
			rtn.Failed[tabId] = err.Error()
			continue
		}
		if newActiveTabId == "" {
			rtn.CloseWindow = true
		}
	}
	updates := waveobj.ContextGetUpdatesRtn(ctx)
	sendCloseUpdates(updates)
	return rtn, updates, nil
}

func sendCloseUpdates(updates waveobj.UpdatesRtnType) {
	go func() {
		defer func() {
			panichandler.PanicHandler("WorkspaceService:CloseTab:SendUpdateEvents", recover())
		}()
		wps.Broker.SendUpdateEvents(updates)
	}()
}

// closeTabIn closes one tab, its updates collected in ctx, and returns the workspace's new active tab ("" when it was the
// last, and with closeWindow its window closed).
func closeTabIn(ctx context.Context, workspaceId string, tabId string, closeWindow bool) (string, error) {
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if err == nil && tab != nil {
		// the frontend's `[close]` line just before it names the route that asked
		log.Printf("CloseTab: tab %s %q (agent %q, %d blocks)\n", tabId, tab.Name,
			tab.Meta.GetString(waveobj.MetaKey_SessionAgent, ""), len(tab.BlockIds))
		// before the tab itself, so the last tab's close still closes the window
		closeBrainstormSessions(ctx, tab)
		// read before DeleteTab removes the blocks
		sessionIds := tabSessionIds(ctx, tabId, tab.BlockIds)
		go func() {
			for _, blockId := range tab.BlockIds {
				blockcontroller.DestroyBlockController(blockId)
			}
		}()
		if len(sessionIds) > 0 {
			go func() {
				defer func() {
					panichandler.PanicHandler("WorkspaceService:CloseTab:StopBackgroundSessions", recover())
				}()
				if err := bgagents.Stop(context.Background(), sessionIds); err != nil {
					log.Printf("CloseTab %s: stopping background sessions: %v\n", tabId, err)
				}
			}()
		}
	}
	newActiveTabId, err := wcore.DeleteTab(ctx, workspaceId, tabId, closeWindow)
	if err != nil {
		return "", fmt.Errorf("error closing tab: %w", err)
	}
	return newActiveTabId, nil
}
