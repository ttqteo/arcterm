// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/memlintsnooze"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// ReadMemlintSnoozeCommand answers a memory dir's snoozes that are still live (pkg/memlintsnooze); a missing or broken
// snooze file is no snoozes.
func (ws *WshServer) ReadMemlintSnoozeCommand(ctx context.Context, data wshrpc.CommandReadMemlintSnoozeData) ([]wshrpc.MemlintSnooze, error) {
	if data.Dir == "" {
		return nil, errors.New("dir is required")
	}
	return memlintsnooze.Read(memlintsnooze.Path(wavebase.GetHomeDir()), data.Dir, time.Now().UnixMilli())
}

// WriteMemlintSnoozeCommand adds a snooze to, or removes one from, a memory dir, and answers the dir's live snoozes
// after the write.
func (ws *WshServer) WriteMemlintSnoozeCommand(ctx context.Context, data wshrpc.CommandWriteMemlintSnoozeData) ([]wshrpc.MemlintSnooze, error) {
	return writeMemlintSnooze(memlintsnooze.Path(wavebase.GetHomeDir()), data, time.Now().UnixMilli())
}

// writeMemlintSnooze is WriteMemlintSnoozeCommand over a file path and a clock, so a test needs neither the home dir
// nor the time.
func writeMemlintSnooze(path string, data wshrpc.CommandWriteMemlintSnoozeData, now int64) ([]wshrpc.MemlintSnooze, error) {
	if data.Dir == "" {
		return nil, errors.New("dir is required")
	}
	switch data.Op {
	case wshrpc.MemlintSnoozeOp_Add:
		return memlintsnooze.Add(path, data.Dir, data.Problems, data.Until, now)
	case wshrpc.MemlintSnoozeOp_Remove:
		return memlintsnooze.Remove(path, data.Dir, data.Id, now)
	default:
		return nil, fmt.Errorf("unknown memlint snooze op %q (want %q or %q)", data.Op, wshrpc.MemlintSnoozeOp_Add, wshrpc.MemlintSnoozeOp_Remove)
	}
}
