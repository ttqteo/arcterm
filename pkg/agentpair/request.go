// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// A judge an agent asks for (wsh pair start, docs/guide/agent-pair.md "An agent asks for a judge"): the agent offered a
// judge on one of its replies, the person said yes, and the agent asks while it works on that yes. The pair must not
// start then: Start sees the agent up to its latest answer, so the line the agent ends its turn with would reach the
// judge as a second message. The request waits here until the agent's turn ends, and only then goes to the cockpit,
// which opens the judge the way ⚖ Judge this reply does, on the reply the request named.

// RequestTTL is how long a request waits for its agent's turn to end. A turn that runs longer drops it, and the cockpit
// says so; the limit only keeps a request from an agent that never reports idle again from waiting for good.
const RequestTTL = 2 * time.Hour

// judgeRequest is a request waiting for its agent's turn end: the record uuid of the reply to judge, and when it was made
// (ms), which names it to its expiry.
type judgeRequest struct {
	from string
	at   int64
}

// RequestJudge queues a new judge for the agent at tab, on the reply its newest typed prompt answers (the reply it
// offered the judge on). Refused, with an error that says why: a tab that is no agent, an agent that is not claude (only
// a claude reply can be named), an agent already in a pair, an agent with no reply before its newest typed prompt. A
// second request before the turn ends replaces the first.
func (m *Manager) RequestJudge(ctx context.Context, tab string) (*wshrpc.CommandPairJudgeRequestRtnData, error) {
	facts, err := m.Link.Agent(ctx, tab)
	if err != nil {
		return nil, err
	}
	if facts.Harness != "claude" {
		return nil, fmt.Errorf("only a claude agent can ask for a judge (%s is %s): press ⚖ Judge this reply under the reply instead", facts.Name, facts.Harness)
	}
	m.lock()
	p, _ := m.pairOf(tab)
	m.mu.Unlock()
	if p != nil {
		return nil, fmt.Errorf("%s is already in a pair: add a judge with + on its header", facts.Name)
	}
	uuid, text, ts, err := m.Link.ReplyBeforePrompt(ctx, tab)
	if err != nil {
		return nil, err
	}
	if uuid == "" {
		return nil, errors.New("no reply of yours comes before the person's newest typed message: offer the judge in a reply, and ask for it after the person's yes")
	}
	at := m.nowMs()
	m.lock()
	m.requests[tab] = judgeRequest{from: uuid, at: at}
	m.mu.Unlock()
	time.AfterFunc(RequestTTL, func() { m.expireRequest(tab, at) })
	return &wshrpc.CommandPairJudgeRequestRtnData{WorkerTab: tab, From: uuid, Reply: replyHead(text), ReplyTs: ts}, nil
}

// replyHead is the first line of a reply, cut to 100 runes: enough for the agent to see which reply the judge reads.
func replyHead(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	if r := []rune(line); len(r) > 100 {
		return string(r[:100]) + "…"
	}
	return line
}

// takeRequestLocked is the request the agent at tab made, taken off the queue at its turn end; ok false with none. A tab that
// a pair took meanwhile (the person pressed ⚖ or +) drops it: that pair has its judge. The lock is held.
func (m *Manager) takeRequestLocked(tab string) (judgeRequest, bool) {
	r, ok := m.requests[tab]
	if !ok {
		return judgeRequest{}, false
	}
	delete(m.requests, tab)
	if p, _ := m.pairOf(tab); p != nil {
		log.Printf("pair: %s asked for a judge but is in pair %s now: the request is dropped\n", tab, p.Id)
		return judgeRequest{}, false
	}
	return r, true
}

// expireRequest drops the request made at `at` when it still waits, and tells the cockpit.
func (m *Manager) expireRequest(tab string, at int64) {
	m.lock()
	r, ok := m.requests[tab]
	if ok && r.at == at {
		delete(m.requests, tab)
	}
	m.mu.Unlock()
	if !ok || r.at != at {
		return
	}
	log.Printf("pair: %s's request for a judge expired: its turn ran past %s\n", tab, RequestTTL)
	m.publishRequest(wshrpc.PairJudgeRequestData{WorkerTab: tab, From: r.from, Expired: true})
}

func (m *Manager) publishRequest(d wshrpc.PairJudgeRequestData) {
	if m.PublishRequest != nil {
		m.PublishRequest(d)
	}
}

// estimatePairs is how many of the newest finished pairs JudgeEstimate prices from, and minEstimatePairs the fewest it
// gives a price with.
const (
	estimatePairs    = 20
	minEstimatePairs = 3
)

// JudgeEstimate is what a judge has cost on this machine: the judge tokens of the newest finished pairs (not relaying,
// counting the judges only, with tokens spent), their mean, median and p25–p90, as the Token burn card states a range.
// Under minEstimatePairs it carries only the sample count and the cap. The pairs are this app's: another machine and a
// new install start with none.
func (m *Manager) JudgeEstimate() (*wshrpc.CommandPairEstimateRtnData, error) {
	m.lock()
	all, err := store{dir: m.Dir}.readAll()
	m.mu.Unlock()
	if err != nil {
		return nil, err
	}
	type spent struct{ updated, tokens int64 }
	var done []spent
	for _, p := range all {
		if p.State == StateRelaying || !p.JudgeTokens || p.Tokens <= 0 {
			continue
		}
		updated := p.UpdatedTs
		if updated == 0 && len(p.Messages) > 0 {
			updated = p.Messages[len(p.Messages)-1].Ts
		}
		done = append(done, spent{updated, p.Tokens})
	}
	slices.SortFunc(done, func(a, b spent) int { return cmp.Compare(b.updated, a.updated) })
	done = done[:min(len(done), estimatePairs)]
	out := &wshrpc.CommandPairEstimateRtnData{Samples: len(done), Cap: DefaultTokenCap}
	if len(done) < minEstimatePairs {
		return out, nil
	}
	sorted := make([]int64, len(done))
	var sum int64
	for i, s := range done {
		sorted[i] = s.tokens
		sum += s.tokens
	}
	slices.Sort(sorted)
	out.Mean = sum / int64(len(sorted))
	out.P25, out.P50, out.P90 = nearestRank(sorted, 25), nearestRank(sorted, 50), nearestRank(sorted, 90)
	return out, nil
}

// nearestRank is the p-th percentile of sorted (ascending, not empty): the ceil(p/100 × n)-th value, as usagestats
// ranks the subagent costs the Token burn card prices from.
func nearestRank(sorted []int64, p int) int64 {
	return sorted[max((p*len(sorted)+99)/100, 1)-1]
}
