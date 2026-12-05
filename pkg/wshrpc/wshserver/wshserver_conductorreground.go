// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortRegroundCommand answers the re-ground hook of a conductor's tab. Task 5 replaces this stub.
func (ws *WshServer) EffortRegroundCommand(ctx context.Context, data wshrpc.CommandEffortRegroundData) (string, error) {
	return "", errors.New("not implemented")
}
