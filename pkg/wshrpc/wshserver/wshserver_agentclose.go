// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The closing of agent workers (spec 2026-12-05-kael-sync-agent-workers-design): `wsh agents close`, the person's
// Acknowledge of an orphan, and the hour close the run queue's loop makes. The interface task lands the names; the
// closing task replaces these bodies.

// AgentsCloseCommand closes an idle or sleeping worker of the caller's.
func (ws *WshServer) AgentsCloseCommand(ctx context.Context, data wshrpc.CommandAgentsCloseData) error {
	return errors.New("not implemented")
}

// AgentsAckOrphanCommand is the person's Acknowledge of an orphaned worker's answer.
func (ws *WshServer) AgentsAckOrphanCommand(ctx context.Context, data wshrpc.CommandAgentsAckOrphanData) error {
	return errors.New("not implemented")
}

// closeRestedWorkers closes the workers that slept an hour after their notice, with no message since. The run queue's
// loop calls it on every evaluation.
func closeRestedWorkers(ctx context.Context) {}
