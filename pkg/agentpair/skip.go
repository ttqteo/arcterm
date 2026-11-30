// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"context"
	"errors"
	"time"
)

// SkipNext keeps the working agent's next reply from the judges: the person sent it a message from its own Chat with
// the judge switched off for that message, so the reply to it is the person's business. The skip covers the first
// answer the working agent gives after now (Pair.SkipAfter); a reply it was already writing when the message went
// (an answer to the judge) is older and goes to the judges as usual. The pair keeps relaying, and the reply after the
// skipped one is judged again. A second skip before the first is used moves it to now. Only a relaying pair takes one:
// a stopped pair relays nothing, and a message to its working agent ends the round anyway.
func (m *Manager) SkipNext(ctx context.Context, workerTab string) error {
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
	var refused error
	m.change(id, func(p *Pair) bool {
		if p.State != StateRelaying {
			refused = errors.New("the pair is not relaying, so there is no judge to keep the reply from")
			return false
		}
		p.SkipAfter = m.nowMs()
		return true
	})
	return refused
}

// SkippedLine is the system line that says the person kept a reply of the working agent from the judges (ts is the
// reply's time, ms).
func SkippedLine(ts int64) string {
	return "Not judged: you kept the reply from " + time.UnixMilli(ts).Format("15:04") + " from the judge"
}

// takeSkipped takes the working agent's answer at ts when a skip covers it: marked seen, neither recorded nor queued,
// and a system line in its place. It reports whether it took it. The lock is held.
func (m *Manager) takeSkipped(p *Pair, tab string, ts int64) bool {
	if tab != p.Worker.Tab || p.SkipAfter == 0 || ts <= p.SkipAfter {
		return false
	}
	p.Seen[tab] = ts
	p.SkipAfter = 0
	m.addSystem(p, SkippedLine(ts))
	return true
}
