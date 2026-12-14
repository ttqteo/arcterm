// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidebarreview

import (
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// readWorkers is how many reads run at once. study.RunHeadless starts its one-minute clock before it waits for one of its
// two slots, so feeding it more than two calls at a time would time the surplus out while it queues.
const readWorkers = 2

// harnessClaude is the one harness whose transcript is read: ClaudeTailMessages reads Claude's records only.
const harnessClaude = "claude"

// Stats counts how a review ended, for the one log line the handler writes.
type Stats struct {
	// Agents is how many agents the review was asked about.
	Agents int
	// Kept, Skipped and Empty are the agents answered without a read: kept earlier, not Claude, no transcript.
	Kept, Skipped, Empty int
	// Cached is the agents answered from a cached read; Read the reads made now that landed; Failed the reads that
	// failed.
	Cached, Read, Failed int
}

// job is one agent waiting for its read.
type job struct {
	agent wshrpc.SidebarReviewAgent
	path  string
}

// Review answers every agent in input order, through emit. The agents that need no model call come first: empty (no
// transcript, or its file is gone), kept (a kept mark at least as large as the transcript now, with the cached summary
// when one exists for that size), skipped (not a Claude agent) and read (a cached read for the path and size). The rest
// are read by two workers, one run call each at a time, each emitting read or failed as it lands. Emits are serialized.
// Cancelling ctx drops the reads still queued, and a read cut short by it emits nothing.
func Review(ctx context.Context, agents []wshrpc.SidebarReviewAgent, run study.Runner, emit func(wshrpc.SidebarReviewResult)) Stats {
	var (
		mu    sync.Mutex
		stats = Stats{Agents: len(agents)}
	)
	send := func(r wshrpc.SidebarReviewResult, count func(*Stats)) {
		mu.Lock()
		defer mu.Unlock()
		count(&stats)
		emit(r)
	}
	var queue []job
	for _, a := range agents {
		res, count := answerWithoutCall(a)
		if res != nil {
			send(*res, count)
			continue
		}
		queue = append(queue, job{agent: a, path: a.TranscriptPath})
	}
	var next atomic.Int64
	var wg sync.WaitGroup
	for range min(readWorkers, len(queue)) {
		wg.Go(func() {
			defer func() { panichandler.PanicHandler("sidebarreview.Review", recover()) }()
			for ctx.Err() == nil {
				i := int(next.Add(1)) - 1
				if i >= len(queue) {
					return
				}
				res, count := readOne(ctx, queue[i], run)
				if res == nil {
					continue
				}
				send(*res, count)
			}
		})
	}
	wg.Wait()
	mu.Lock()
	defer mu.Unlock()
	return stats
}

// answerWithoutCall answers an agent that needs no model call, with the Stats counter that answer adds to; nil when the
// agent has to be read.
func answerWithoutCall(a wshrpc.SidebarReviewAgent) (*wshrpc.SidebarReviewResult, func(*Stats)) {
	if a.TranscriptPath == "" {
		return emptyResult(a.Id)
	}
	info, err := os.Stat(a.TranscriptPath)
	if err != nil || info.IsDir() || info.Size() == 0 {
		return emptyResult(a.Id)
	}
	size := info.Size()
	if keptAt, ok := theStore.keptSize(a.TranscriptPath); ok && keptAt >= size {
		res := &wshrpc.SidebarReviewResult{Id: a.Id, Status: wshrpc.SidebarReview_Kept}
		if e, ok := theStore.cachedRead(a.TranscriptPath, size); ok {
			res.Summary = e.Summary
		}
		return res, func(s *Stats) { s.Kept++ }
	}
	if strings.ToLower(strings.TrimSpace(a.Harness)) != harnessClaude {
		return &wshrpc.SidebarReviewResult{Id: a.Id, Status: wshrpc.SidebarReview_Skipped, Suggest: "keep"},
			func(s *Stats) { s.Skipped++ }
	}
	if e, ok := theStore.cachedRead(a.TranscriptPath, size); ok {
		return &wshrpc.SidebarReviewResult{Id: a.Id, Status: wshrpc.SidebarReview_Read, Summary: e.Summary, Suggest: e.Suggest},
			func(s *Stats) { s.Cached++ }
	}
	return nil, nil
}

// emptyResult answers an agent with no conversation to read. The page's rules decide its suggestion where they can (the
// rules need the roster, which wavesrv does not have); where they cannot it is keep.
func emptyResult(id string) (*wshrpc.SidebarReviewResult, func(*Stats)) {
	return &wshrpc.SidebarReviewResult{Id: id, Status: wshrpc.SidebarReview_Empty, Suggest: "keep"},
		func(s *Stats) { s.Empty++ }
}

// errNoMessages says a transcript holds no message to read yet: a session that has only just started.
var errNoMessages = errors.New("no messages yet")

// readOne makes one read: the size before the tail read, the tail, one run call, and the answer, kept on success only. It
// answers nil when ctx ended the read.
func readOne(ctx context.Context, j job, run study.Runner) (*wshrpc.SidebarReviewResult, func(*Stats)) {
	summary, suggest, err := readTranscript(ctx, j, run)
	switch {
	case ctx.Err() != nil:
		return nil, nil
	case errors.Is(err, errNoMessages):
		return emptyResult(j.agent.Id)
	case err != nil:
		return &wshrpc.SidebarReviewResult{Id: j.agent.Id, Status: wshrpc.SidebarReview_Failed, Error: err.Error()},
			func(s *Stats) { s.Failed++ }
	}
	return &wshrpc.SidebarReviewResult{Id: j.agent.Id, Status: wshrpc.SidebarReview_Read, Summary: summary, Suggest: suggest},
		func(s *Stats) { s.Read++ }
}

func readTranscript(ctx context.Context, j job, run study.Runner) (summary, suggest string, err error) {
	// the size is taken before the tail is read, so a turn that lands during the read leaves the cached entry stale
	// (read again next time) and never lets it claim a size it did not see
	info, err := os.Stat(j.path)
	if err != nil {
		return "", "", err
	}
	size := info.Size()
	msgs, _, err := agentsessions.ClaudeTailMessages(j.path, tailMessages)
	if err != nil {
		return "", "", err
	}
	if len(msgs) == 0 {
		return "", "", errNoMessages
	}
	out, err := run(ctx, systemPrompt, BuildPrompt(j.agent, msgs))
	if err != nil {
		return "", "", err
	}
	summary, suggest, err = ParseAnswer(out)
	if err != nil {
		return "", "", err
	}
	if err := theStore.putRead(j.path, size, summary, suggest); err != nil {
		// the read itself is good: the page gets it, and the next review reads this agent again
		log.Printf("[sidebarreview] cannot keep a read: %v\n", err)
	}
	return summary, suggest, nil
}
