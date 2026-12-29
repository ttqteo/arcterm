// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// What another machine of the person's does with an agent here past reading and prompting it: answering its permission
// prompt, and starting one. Both go through what the phone's page uses.

// askUserQuestionTool raises a permission request for its question dialog, which peerAsk already carries.
const askUserQuestionTool = "AskUserQuestion"

// peerPerm is the permission prompt a block's terminal shows, nil when there is none.
func peerPerm(blockId string) *baseds.AgentPermissionRequest {
	if blockId == "" {
		return nil
	}
	q := agentperm.GlobalRegistry.Snapshot(waveobj.MakeORef(waveobj.OType_Block, blockId).String())
	if len(q) == 0 || q[0].ToolName == askUserQuestionTool {
		return nil
	}
	return &q[0]
}

// remoteAnswerPermission is a var so tests type no key.
var remoteAnswerPermission = RemoteAnswerPermission

// PeerPermit is peer.PermitHook: Allow (once) or Deny on the prompt the person saw, by its id.
func PeerPermit(ctx context.Context, req peer.PermitRequest) error {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), req.Tab)
	if err != nil {
		return err
	}
	if perm := peerPerm(target.blockId); perm == nil || perm.Id != req.Id {
		return agentperm.ErrNotPending
	}
	err = remoteAnswerPermission(ctx, waveobj.MakeORef(waveobj.OType_Block, target.blockId).String(), req.Id, req.Allow)
	if errors.Is(err, remotemode.ErrWrongState) {
		return errors.New("this one is allowed in its terminal")
	}
	return err
}

// PeerStartOptions is peer.StartOptionsHook: the projects and models the phone's New agent sheet lists.
func PeerStartOptions(ctx context.Context) (*wshrpc.PeerStartOptions, error) {
	opts, err := RemoteProjects(ctx)
	if err != nil {
		return nil, err
	}
	out := &wshrpc.PeerStartOptions{Projects: []wshrpc.PeerStartProject{}, Models: []wshrpc.PeerStartModel{}, Quota: opts.Quota}
	for _, p := range opts.Projects {
		out.Projects = append(out.Projects, wshrpc.PeerStartProject{Name: p.Name, Path: p.Path, Model: p.Model})
	}
	for _, m := range opts.Models {
		out.Models = append(out.Models, wshrpc.PeerStartModel{Id: m.Id, Label: m.Label})
	}
	return out, nil
}

// PeerStart is peer.StartHook. A folder or model this machine does not list is refused before anything starts.
func PeerStart(ctx context.Context, req peer.StartRequest) (*wshrpc.CommandPeerAgentsStartRtnData, error) {
	goal := strings.TrimSpace(req.Goal)
	if goal == "" {
		return nil, errors.New("say what the agent is to do")
	}
	if len(goal) > remotemode.NewAgentMaxGoalBytes {
		return nil, fmt.Errorf("the task is over %d KB: start the agent with a short one and send the rest", remotemode.NewAgentMaxGoalBytes>>10)
	}
	opts, err := RemoteProjects(ctx)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(opts.Projects, func(p remotemode.ProjectChoice) bool { return p.Path == req.Path })
	if i < 0 {
		return nil, fmt.Errorf("%q is not one of its projects", req.Path)
	}
	if req.Model != "" && !slices.ContainsFunc(opts.Models, func(m remotemode.ModelChoice) bool { return m.Id == req.Model }) {
		return nil, fmt.Errorf("%q is not one of its models", req.Model)
	}
	model := req.Model
	if model == "" {
		model = opts.Projects[i].Model
	}
	tab, err := RemoteNewAgent(ctx, remotemode.NewAgentRequest{Path: req.Path, Goal: goal, Model: model}, opts.Projects[i].Name)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandPeerAgentsStartRtnData{Tab: tab}, nil
}

func (ws *WshServer) PeerAgentsPermitCommand(ctx context.Context, data wshrpc.CommandPeerAgentsPermitData) error {
	return peer.PermitFn(ctx, data.Machine, peer.PermitRequest{Tab: data.Tab, Id: data.Id, Allow: data.Allow})
}

func (ws *WshServer) PeerStartOptionsCommand(ctx context.Context, machine string) (*wshrpc.PeerStartOptions, error) {
	return peer.StartListFn(ctx, machine)
}

func (ws *WshServer) PeerAgentsStartCommand(ctx context.Context, data wshrpc.CommandPeerAgentsStartData) (*wshrpc.CommandPeerAgentsStartRtnData, error) {
	return peer.StartFn(ctx, data.Machine, peer.StartRequest{Path: data.Path, Goal: data.Goal, Model: data.Model})
}
