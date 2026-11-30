// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"context"
	"errors"
)

// Pause is the working agent's composer ⏸ and ▶: the person pauses the judge of a relaying pair, or lets a stopped one
// relay again.
//   - Pause stops the pair (StopPaused) with the usual "Paused: …" message. The queues are kept, a judge that is reading
//     still answers into the pair, and no heavy command of the working agent is held while it is paused (Hold).
//   - Resume puts a stopped pair back to relaying, whatever stopped it, and delivers what is still queued. Unlike the
//     pause card's Resume it does not ask that something be queued: the person is about to write to the working agent,
//     and its reply is the judges' to read. A pair with no judge left refuses it.
func (m *Manager) Pause(ctx context.Context, pairId string, paused bool) error {
	var refused error
	resumed := false
	if !m.change(pairId, func(p *Pair) bool {
		switch {
		case paused && p.State != StateRelaying:
			refused = errors.New("the pair is not relaying, so there is no judge to pause")
			return false
		case paused:
			m.stop(p, StopPaused)
			return true
		case p.State != StateStopped:
			refused = errors.New("the pair is not stopped, so there is nothing to resume")
			return false
		case p.StopReason == StopJudgesGone:
			refused = errors.New("no judge is left, so resuming would stop the pair again: use ⚖ under a reply to pair a new one")
			return false
		}
		resume(p, m.nowMs())
		resumed = true
		return true
	}) {
		return errNoPair(pairId)
	}
	if resumed {
		m.deliverAll(ctx, pairId, true)
	}
	return refused
}

// WorkerMessage is the person sending the working agent a message from its own Chat. On a stopped pair the round ends
// now: the person went back to the working agent. Before this the round ended only when the agent's reply came (a stopped
// pair's worker reply that answers nothing, takeAnswer), so for the whole turn the round still looked open around a
// message that was not the judge's business. A relaying pair is left alone: the reply to the message is the judges' as
// any reply. A message from the terminal, Sidecar or wsh agents send still ends the round at the reply.
func (m *Manager) WorkerMessage(ctx context.Context, workerTab string) error {
	m.lock()
	p, worker := m.pairOf(workerTab)
	var id string
	if p != nil && worker {
		id = p.Id
	}
	m.mu.Unlock()
	if id == "" {
		return errors.New("the agent is not the working agent of a pair")
	}
	var ended *roundEnd
	m.change(id, func(p *Pair) bool {
		if p.State != StateStopped {
			return false
		}
		ended = m.endRound(p)
		return true
	})
	if ended != nil {
		m.afterRound(ctx, ended)
	}
	return nil
}
