// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortConductorActCommand is the person's brake on an initiative's conductor. Not implemented yet: the stub keeps the
// RPC surface whole while the brakes are built.
func (ws *WshServer) EffortConductorActCommand(ctx context.Context, data wshrpc.CommandEffortConductorActData) error {
	return errors.New("not implemented")
}

// EffortFinishCommand is how a conductor ends. Not implemented yet, as EffortConductorActCommand.
func (ws *WshServer) EffortFinishCommand(ctx context.Context, data wshrpc.CommandEffortFinishData) error {
	return errors.New("not implemented")
}
