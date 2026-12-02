// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

// Stubs so the tree builds before the peer commands are wired (cross-machine agents, Task 3 deletes this file).

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func (ws *WshServer) PeerStatusCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return nil, errors.New("not implemented")
}

func (ws *WshServer) PeerOnCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return nil, errors.New("not implemented")
}

func (ws *WshServer) PeerOffCommand(ctx context.Context) (*wshrpc.PeerStatusData, error) {
	return nil, errors.New("not implemented")
}

func (ws *WshServer) PeerAgentsListCommand(ctx context.Context, data wshrpc.CommandPeerAgentsListData) (*wshrpc.CommandPeerAgentsListRtnData, error) {
	return nil, errors.New("not implemented")
}

func (ws *WshServer) PeerAgentsReadCommand(ctx context.Context, data wshrpc.CommandPeerAgentsReadData) (*wshrpc.CommandAgentsReadRtnData, error) {
	return nil, errors.New("not implemented")
}

func (ws *WshServer) PeerAgentsSendCommand(ctx context.Context, data wshrpc.CommandPeerAgentsSendData) (*wshrpc.CommandAgentsSendRtnData, error) {
	return nil, errors.New("not implemented")
}
