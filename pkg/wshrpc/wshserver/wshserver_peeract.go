// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/service/workspaceservice"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// What the person does from another machine to an agent's row here: wake, sleep, rename, close, and the marks they put on
// it (wshserver_peermarks.go). Each goes through what the
// row's own menu calls, so the same refusals hold.

// vars so tests touch no store
var (
	peerCloseTab = workspaceservice.CloseTabFromAfar
	peerSetMeta  = func(ctx context.Context, data wshrpc.CommandSetMetaData) error {
		return (&WshServer{}).SetMetaCommand(ctx, data)
	}
)

// maxPeerName bounds a name typed on another machine.
const maxPeerName = 200

// PeerAct is peer.ActHook.
func PeerAct(ctx context.Context, req peer.ActRequest) (*wshrpc.CommandPeerAgentsActRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rows := buildAgentRoster(facts)
	target, err := resolveAgentTab(rows, req.Tab)
	if err != nil {
		return nil, err
	}
	out := &wshrpc.CommandPeerAgentsActRtnData{}
	switch req.Act {
	case wshrpc.PeerAct_Wake:
		err = (&WshServer{}).AgentsWakeCommand(ctx, wshrpc.CommandAgentsWakeData{Tab: target.TabId})
	case wshrpc.PeerAct_Sleep:
		out.Sleep, err = (&WshServer{}).AgentsSleepCommand(ctx, wshrpc.CommandAgentsSleepData{Tab: target.TabId, Force: req.Force})
	case wshrpc.PeerAct_Rename:
		err = peerRename(ctx, target, req.Name)
	case wshrpc.PeerAct_Close:
		err = peerClose(ctx, facts, target)
	case wshrpc.PeerAct_Pin:
		err = peerPin(ctx, facts, rows, target)
	case wshrpc.PeerAct_Unpin:
		err = clearSessionMark(ctx, waveobj.MetaKey_SessionPins, rowSession(target))
	case wshrpc.PeerAct_Later:
		err = peerMarkLater(ctx, facts, target, req.Ts)
	case wshrpc.PeerAct_Done:
		err = clearSessionMark(ctx, waveobj.MetaKey_SessionLater, rowSession(target))
	default:
		err = fmt.Errorf("this machine does not know how to %q an agent: update arcterm there", req.Act)
	}
	if err != nil {
		return nil, err
	}
	return out, nil
}

func peerRename(ctx context.Context, target *agentRow, name string) error {
	name = strings.TrimSpace(name)
	if len(name) > maxPeerName {
		return fmt.Errorf("the name is over %d bytes", maxPeerName)
	}
	// nil takes the label off, and the row goes back to the agent's own name
	var label any
	if name != "" {
		label = name
	}
	return peerSetMeta(ctx, wshrpc.CommandSetMetaData{
		ORef: waveobj.MakeORef(waveobj.OType_Tab, target.TabId),
		Meta: waveobj.MetaMapType{waveobj.MetaKey_SessionLabel: label},
	})
}

// peerClose closes an agent's tab. A lead or a worker of a run that is not over is left to this machine, whose own Close
// offers the whole run: closed alone from afar it would leave the run without it.
func peerClose(ctx context.Context, facts *agentRosterFacts, target *agentRow) error {
	if run := ownerRun(facts.Runs, target.TabId); run != nil && (isRunWorker(run) || run.DagORef != "") {
		if why := runNotOver(run); why != "" {
			return fmt.Errorf("%q works for a run and %s: close it on that machine", target.Name, why)
		}
	}
	wakeMu.Lock()
	_, waking := wakeCalls[target.blockId]
	wakeMu.Unlock()
	if waking {
		return errors.New("it is waking up: close it once it is awake")
	}
	workspaceId, err := findCloseWorkspace(ctx, target.TabId)
	if err != nil {
		return fmt.Errorf("finding its workspace: %w", err)
	}
	if workspaceId == "" {
		return errors.New("its tab is in no workspace, so it cannot be closed")
	}
	log.Printf("peer: closing %q (tab %s) for the person on another machine\n", target.Name, target.TabId)
	return peerCloseTab(ctx, workspaceId, target.TabId)
}

func (ws *WshServer) PeerAgentsActCommand(ctx context.Context, data wshrpc.CommandPeerAgentsActData) (*wshrpc.CommandPeerAgentsActRtnData, error) {
	// a stop has a way of its own: the phone page's, which older builds of that machine take too
	if data.Act == wshrpc.PeerAct_Stop {
		if err := peer.StopFn(ctx, data.Machine, data.Tab); err != nil {
			return nil, err
		}
		return &wshrpc.CommandPeerAgentsActRtnData{}, nil
	}
	return peer.ActFn(ctx, data.Machine, peer.ActRequest{Tab: data.Tab, Act: data.Act, Name: data.Name, Force: data.Force, Ts: data.Ts})
}
