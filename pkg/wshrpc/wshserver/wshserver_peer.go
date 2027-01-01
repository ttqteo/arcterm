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
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/peerid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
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

// the dispatcher finds a command by name through reflection (pkg/wshutil/wshadapter.go), so one with no method here would
// only answer "command not implemented" at run time: this makes it a build error
var _ wshrpc.PeerCommands = (*WshServer)(nil)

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
	typeIfRefused(target.blockId, text)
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

// peerConductors is the tab of each autonomous initiative's conductor, by the initiative's oid. A var so tests need no
// store.
var peerConductors = func(ctx context.Context) (map[string]string, error) {
	efforts, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Effort](ctx, waveobj.OType_Effort)
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, e := range efforts {
		if e.Conductor != nil && e.Conductor.Tab != "" {
			out[e.OID] = e.Conductor.Tab
		}
	}
	return out, nil
}

// PeerAgents is peer.ListHook: this machine's roster, each row carrying its project's normalized git origin, the agent
// it belongs under, the question it asks the person, and the person's own marks on it.
func PeerAgents(ctx context.Context) ([]wshrpc.AgentInfo, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	conductors, err := peerConductors(ctx)
	if err != nil {
		log.Printf("peer agents: reading the conductors: %v\n", err)
	}
	pins, later, err := sessionMarks(ctx)
	if err != nil {
		log.Printf("peer agents: reading the pins and later marks: %v\n", err)
	}
	rows := buildAgentRoster(facts)
	runs := newRemoteRuns(ctx, facts)
	listed := make(map[string]bool, len(rows))
	for _, row := range rows {
		listed[row.TabId] = true
	}
	agents := make([]wshrpc.AgentInfo, 0, len(rows))
	for i := range rows {
		row := &rows[i]
		info := row.AgentInfo
		info.Origin = projectOrigin(row.ProjectPath)
		info.Label = row.label
		run := ownerRun(facts.Runs, row.TabId)
		for _, tab := range peerOwners(facts, conductors, row, run) {
			if tab != row.TabId && listed[tab] {
				info.Under = tab
				break
			}
		}
		if isRunWorker(run) {
			info.Line = runs.workerLine(run)
		}
		info.Quiet = row.status.Notice || isRunWorker(run) || (run != nil && run.DagORef != "")
		info.Woken = row.status.Woken
		if session := rowSession(row); session != "" {
			info.PinnedTs, info.LaterTs = pins[session], later[session]
		}
		if row.State == wshrpc.AgentsState_Idle {
			// not while it works: each tool's report would send every machine the roster again
			info.TurnTs = row.status.Ts
		}
		info.Ask = peerAsk(row.blockId)
		if row.State == wshrpc.AgentsState_Working || row.State == wshrpc.AgentsState_Asking {
			// an idle or asleep agent's queue is one its process left behind (permissionmodel.ts cardShown)
			info.Perm = peerPerm(row.blockId)
		}
		agents = append(agents, info)
	}
	return agents, nil
}

// peerOwners are the tabs a row may belong under, the closest first: the lead of the dag its run works in, the lead that
// spawned the run, the conductor whose initiative started it, the agent that started it as a worker, the session that
// started the run.
func peerOwners(facts *agentRosterFacts, conductors map[string]string, row *agentRow, run *waveobj.Run) []string {
	var tabs []string
	if run != nil {
		if run.DagORef != "" && isRunWorker(run) {
			for _, r := range facts.Runs {
				if r.DagORef == run.DagORef && !isRunWorker(r) {
					// a relaunched lead's tab comes after the one it replaced
					for _, ph := range slices.Backward(r.Phases) {
						for _, oref := range slices.Backward(ph.WorkerOrefs) {
							tabs = append(tabs, strings.TrimPrefix(oref, "tab:"))
						}
					}
				}
			}
		}
		tabs = append(tabs, strings.TrimPrefix(run.ParentLeadORef, "tab:"))
		if run.ConductorEffort != "" {
			tabs = append(tabs, conductors[run.ConductorEffort])
		}
	}
	tabs = append(tabs, row.ParentTab)
	if run != nil {
		tabs = append(tabs, run.OriginTabId)
	}
	return tabs
}

// peerAsk is the question open on a block that the person is to answer, nil when there is none or a run's lead owns it.
func peerAsk(blockId string) *baseds.AgentAskData {
	if blockId == "" {
		return nil
	}
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	pending, ok := agentask.GlobalRegistry.Get(oref)
	if !ok || len(pending.Questions) == 0 || pending.Owner == agentask.AskOwner_Lead {
		return nil
	}
	return &baseds.AgentAskData{ORef: oref, AskId: pending.AskId, Questions: pending.Questions, Ts: pending.Ts,
		Prose: pending.Prose, Note: pending.Note, Hold: pending.Hold}
}

// PeerAnswer is peer.AnswerHook: the person answers, from their other machine, the question an agent here is asking. The
// ask is claimed by its id, so an answer chosen for one question never lands on the next.
func PeerAnswer(ctx context.Context, req peer.AnswerRequest) error {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), req.Tab)
	if err != nil {
		return err
	}
	ask := peerAsk(target.blockId)
	if ask == nil || ask.AskId != req.AskId {
		return errors.New("that question is no longer open: it was answered or replaced")
	}
	// the hold rules, the typing and the clear are the cockpit's own answer path
	if err := agentask.ValidateAnswers(ask.Questions, req.Answers, ask.Prose); err != nil {
		return err
	}
	_, err = agentask.DeliverAnswer(ask.ORef, ask.AskId, req.Answers)
	return err
}

func (ws *WshServer) PeerAgentsAnswerCommand(ctx context.Context, data wshrpc.CommandPeerAgentsAnswerData) error {
	return peer.AnswerFn(ctx, data.Machine, peer.AnswerRequest{Tab: data.Tab, AskId: data.AskId, Answers: data.Answers})
}

func (ws *WshServer) PeerLiveCommand(ctx context.Context) ([]wshrpc.PeerAgents, error) {
	return peer.Live(), nil
}

// NotePeerChange is wps.Observe: it wakes the machines following this one when an event touches what the roster is made
// of. It runs inside every publish, so it only looks at the event's kind.
func NotePeerChange(ev wps.WaveEvent) {
	switch ev.Event {
	case wps.Event_AgentStatus, wps.Event_AgentAsk, wps.Event_AgentPermission, wps.Event_ControllerStatus:
		peer.Changed()
	case wps.Event_WaveObjUpdate:
		if len(ev.Scopes) == 1 {
			switch otype, _, _ := strings.Cut(ev.Scopes[0], ":"); otype {
			// a workspace holds the pins and the later marks
			case waveobj.OType_Tab, waveobj.OType_Run, waveobj.OType_Effort, waveobj.OType_Block, waveobj.OType_Workspace:
				peer.Changed()
			}
		}
	}
}
