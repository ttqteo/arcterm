// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var errSidebarReviewNotBuilt = errors.New("sidebar review: not built yet")

// ReviewSidebarCommand streams one result per agent as it is known (pkg/sidebarreview). Not built yet: it answers an
// error and closes the stream.
func (ws *WshServer) ReviewSidebarCommand(ctx context.Context, data wshrpc.CommandReviewSidebarData) chan wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult], 1)
	go func() {
		defer func() {
			panichandler.PanicHandler("ReviewSidebarCommand", recover())
		}()
		defer close(ch)
		ch <- wshutil.RespErr[wshrpc.SidebarReviewResult](errSidebarReviewNotBuilt)
	}()
	return ch
}

// ReviewSidebarKeepCommand marks the kept agents with their transcript's size. Not built yet.
func (ws *WshServer) ReviewSidebarKeepCommand(ctx context.Context, data wshrpc.CommandReviewSidebarKeepData) error {
	return errSidebarReviewNotBuilt
}
