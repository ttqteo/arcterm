// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortMergeCommand is the final Merge of an initiative that finished on its own branch (see
// wshrpc.WshRpcInterface.EffortMergeCommand). It is the person's: a conductor or its worker is refused. Not built yet:
// it refuses every call until the Merge is.
func (ws *WshServer) EffortMergeCommand(ctx context.Context, data wshrpc.CommandEffortMergeData) (*wshrpc.CommandEffortMergeRtnData, error) {
	return nil, errors.New("not implemented")
}
