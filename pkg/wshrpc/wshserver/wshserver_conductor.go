// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortAutoCommand sets the initiative's Conductor and starts (or reopens) the conductor's tab. Task 4 replaces this
// stub.
func (ws *WshServer) EffortAutoCommand(ctx context.Context, data wshrpc.CommandEffortAutoData) (*wshrpc.CommandEffortAutoRtnData, error) {
	return nil, errors.New("not implemented")
}

// EffortHandoffCommand fills the conductor's kickoff answers and hands the initiative to it. Task 4 replaces this stub.
func (ws *WshServer) EffortHandoffCommand(ctx context.Context, data wshrpc.CommandEffortHandoffData) error {
	return errors.New("not implemented")
}
