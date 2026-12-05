// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// AgentsStartCommand starts a worker for the agent that called it (spec 2026-12-05-kael-sync-agent-workers-design).
// The interface task lands the name; the start task replaces this body.
func (ws *WshServer) AgentsStartCommand(ctx context.Context, data wshrpc.CommandAgentsStartData) (*wshrpc.CommandAgentsStartRtnData, error) {
	return nil, errors.New("not implemented")
}
