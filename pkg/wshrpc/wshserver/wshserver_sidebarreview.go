// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/sidebarreview"
	"github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// ReviewSidebarCommand streams one result per agent as it is known (pkg/sidebarreview): the agents that need no model
// call first, then each haiku read as it lands. The channel holds a result for every agent and each send also watches
// ctx, so a page that has gone never holds the review up.
func (ws *WshServer) ReviewSidebarCommand(ctx context.Context, data wshrpc.CommandReviewSidebarData) chan wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult], max(len(data.Agents), 1))
	go func() {
		defer func() {
			panichandler.PanicHandler("ReviewSidebarCommand", recover())
		}()
		defer close(ch)
		start := time.Now()
		stats := sidebarreview.Review(ctx, data.Agents, study.RunHeadless, func(r wshrpc.SidebarReviewResult) {
			select {
			case ch <- wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult]{Response: r}:
			case <-ctx.Done():
			}
		})
		log.Printf("[sidebarreview] %d agents: %d kept, %d cached, %d read, %d failed in %s\n",
			stats.Agents, stats.Kept, stats.Cached, stats.Read, stats.Failed, time.Since(start).Round(time.Millisecond))
	}()
	return ch
}

// ReviewSidebarKeepCommand marks the kept agents with their transcript's size (Close N, Close nothing). A path that
// cannot be stat'd is skipped and named in the error; the others are still marked.
func (ws *WshServer) ReviewSidebarKeepCommand(ctx context.Context, data wshrpc.CommandReviewSidebarKeepData) error {
	return sidebarreview.Keep(data.TranscriptPaths)
}
