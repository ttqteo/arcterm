// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/peerid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The peer port: this machine's agents offered to the person's other machines, and theirs reached from here. The
// calls out go through peer's …Fn seams; peer reaches the roster back through peer.ListHook/ReadHook/ReceiveHook
// (set in main), since pkg/peer cannot import this package.

func (ws *WshServer) PeerStatusCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return peer.Status(), nil
}

func (ws *WshServer) PeerOnCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return peer.On()
}

func (ws *WshServer) PeerOffCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return peer.Off()
}

func (ws *WshServer) PeerAgentsListCommand(ctx context.Context, data wshrpc.CommandPeerAgentsListData) (*wshrpc.CommandPeerAgentsListRtnData, error) {
	if machine := strings.TrimSpace(data.Machine); machine != "" {
		one, err := peer.ListFn(ctx, machine)
		if err != nil {
			return nil, err
		}
		return &wshrpc.CommandPeerAgentsListRtnData{Peers: []wshrpc.PeerAgents{one}}, nil
	}
	return &wshrpc.CommandPeerAgentsListRtnData{Peers: peer.ListAllFn(ctx)}, nil
}

func (ws *WshServer) PeerAgentsReadCommand(ctx context.Context, data wshrpc.CommandPeerAgentsReadData) (*wshrpc.CommandAgentsReadRtnData, error) {
	return peer.ReadFn(ctx, data.Machine, data.Tab, data.Messages)
}

// PeerAgentsSendCommand hands a prompt from a local agent to one on another machine. The target is resolved to its
// full tab id through that machine's list first, so the send-back lock key is exact whatever prefix was typed.
func (ws *WshServer) PeerAgentsSendCommand(ctx context.Context, data wshrpc.CommandPeerAgentsSendData) (*wshrpc.CommandAgentsSendRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	// no sender block is the person, typing in the cockpit: no send-back lock, and the far side types it as is
	person := data.FromORef == ""
	var senderBlock string
	var sender *waveobj.Tab
	if !person {
		senderBlock, sender, err = senderTab(facts, data.FromORef)
		if err != nil {
			return nil, err
		}
	}
	text := strings.TrimSpace(data.Text)
	if text == "" {
		return nil, errors.New("the message is empty")
	}
	listed, err := peer.ListFn(ctx, data.Machine)
	if err != nil {
		return nil, err
	}
	// the receiver records the lock under the sender's short name, and peer.List also takes the full DNS name: key on
	// the name the machine answered with
	machine := listed.Machine
	if machine == "" {
		machine = data.Machine
	}
	if listed.Err != "" {
		return nil, fmt.Errorf("%s: %s", machine, listed.Err)
	}
	rows := make([]agentRow, len(listed.Agents))
	for i, a := range listed.Agents {
		rows[i] = agentRow{AgentInfo: a}
	}
	target, err := resolveAgentTabOn(rows, machine, data.Tab)
	if err != nil {
		return nil, err
	}
	if !person && agentmsg.SendBackLocked(senderBlock, machine+":"+target.TabId) {
		return nil, errors.New(sendLockedText(target.Name))
	}
	self, err := peer.SelfMachineFn()
	if err != nil {
		return nil, err
	}
	from := peer.Sender{Machine: self}
	if !person {
		from.Tab, from.Name = sender.OID, sender.Name
	}
	return peer.SendFn(ctx, machine, peer.SendRequest{Tab: target.TabId, Text: text, From: from})
}

// PeerReceive is peer.ReceiveHook: a prompt from an agent on another machine, which already passed TailnetVerify, so
// its sender is taken as given. It is delivered like a local send, with the sender keyed "<machine>:<tab>" in the
// send-back lock.
func PeerReceive(ctx context.Context, req peer.SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rows := buildAgentRoster(facts)
	target, err := resolveAgentTab(rows, req.Tab)
	if err != nil {
		return nil, err
	}
	if req.From.Tab == "" {
		return personSend(ctx, rows, target, req.Text)
	}
	from := req.From.Machine + ":" + req.From.Tab
	return sendEnvelope(ctx, rows, target, from, from, req.From.Name, req.Text)
}

// personSend types the person's own prompt, sent from their other machine's cockpit, into target as is: no envelope
// and no send-back lock, as if typed here. A sleeping agent is woken with it.
func personSend(ctx context.Context, rows []agentRow, target *agentRow, text string) (*wshrpc.CommandAgentsSendRtnData, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, errors.New("the message is empty")
	}
	if err := deliverToAgent(ctx, rows, target, text, nil); err != nil {
		return nil, err
	}
	return &wshrpc.CommandAgentsSendRtnData{
		TabId:   target.TabId,
		SentTs:  time.Now().UnixMilli(),
		MidTurn: target.State != wshrpc.AgentsState_Idle && target.State != wshrpc.AgentsState_Sleeping,
	}, nil
}

const originTTL = 5 * time.Minute

type originEntry struct {
	origin string
	at     time.Time
}

var (
	originMu    sync.Mutex
	originCache = map[string]originEntry{}
	// readOrigin runs git, which a project may be slow to answer; the cache keeps a list from asking per row each poll.
	readOrigin = peerid.ReadOrigin
)

func projectOrigin(projectPath string) string {
	if projectPath == "" {
		return ""
	}
	originMu.Lock()
	e, ok := originCache[projectPath]
	originMu.Unlock()
	if ok && time.Since(e.at) < originTTL {
		return e.origin
	}
	origin := readOrigin(projectPath)
	originMu.Lock()
	originCache[projectPath] = originEntry{origin, time.Now()}
	originMu.Unlock()
	return origin
}

// PeerAgents is peer.ListHook: this machine's roster, each row carrying its project's normalized git origin.
func PeerAgents(ctx context.Context) ([]wshrpc.AgentInfo, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rows := buildAgentRoster(facts)
	agents := make([]wshrpc.AgentInfo, 0, len(rows))
	for _, row := range rows {
		info := row.AgentInfo
		info.Origin = projectOrigin(row.ProjectPath)
		agents = append(agents, info)
	}
	return agents, nil
}
