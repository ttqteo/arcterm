// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/zed"
)

var _ wshrpc.ZedCommands = (*WshServer)(nil)

func (ws *WshServer) ZedFindCommand(ctx context.Context) (*wshrpc.CommandZedFindRtnData, error) {
	return &wshrpc.CommandZedFindRtnData{Bin: zed.Bin()}, nil
}

func (ws *WshServer) ZedOpenCommand(ctx context.Context, data wshrpc.CommandZedOpenData) (*wshrpc.CommandZedOpenRtnData, error) {
	r, err := zed.Open(ctx, zed.Request{Kind: data.Kind, Folder: data.Folder, Path: data.Path, Line: data.Line})
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandZedOpenRtnData{NotRepo: r.NotRepo, Refused: r.Refused}, nil
}
