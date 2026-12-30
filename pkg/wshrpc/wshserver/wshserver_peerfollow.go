// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// Package vars so tests run in milliseconds.
var (
	// followSettle gathers the writes of a reply being streamed (the arc mod writes every 100 ms) into one snapshot.
	followSettle = 250 * time.Millisecond
	// followRecheck is how often a follow looks whether the agent moved to another transcript (/clear, a resume).
	followRecheck = 20 * time.Second
)

// how long a live reply that stopped changing still counts (chatlive.ts LIVE_LINGER_MS, LIVE_STALE_MS)
const (
	liveReplyLinger = 8 * time.Second
	liveReplyStale  = time.Minute
)

// PeerFollow is peer.FollowHook: the turn an agent here is in, sent as it stands and after each change, until ctx ends,
// send fails or the agent moves to another transcript. Claude sessions only.
func PeerFollow(ctx context.Context, tab string, send func(wshrpc.PeerTurn) error) error {
	path, err := followedTranscript(ctx, tab)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var mu sync.Mutex
	var fold agentsessions.TurnFold
	var live string
	wake := make(chan struct{}, 1)
	poke := func() {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
	failed := make(chan error, 2)
	var wg sync.WaitGroup
	defer wg.Wait()
	defer cancel()
	run := func(name string, f func() error) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() {
				panichandler.PanicHandler(name, recover())
			}()
			if err := f(); err != nil {
				failed <- err
			}
		}()
	}
	run("peerfollow.transcript", func() error {
		return watchTranscript(ctx, path, 0, -1, func(b transcriptBatch) error {
			mu.Lock()
			for _, line := range b.lines {
				fold.Line(line)
			}
			mu.Unlock()
			poke()
			return nil
		})
	})
	if file, err := liveReplyFile(liveReplyDir(), path); err == nil {
		ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentLiveReplyUpdate], 16)
		run("peerfollow.reply", func() error {
			defer close(ch)
			return streamLiveReply(ctx, file, ch)
		})
		run("peerfollow.live", func() error {
			for u := range ch {
				mu.Lock()
				live = u.Response.Text
				mu.Unlock()
				poke()
			}
			return nil
		})
	}

	recheck := time.NewTicker(followRecheck)
	defer recheck.Stop()
	var last *wshrpc.PeerTurn
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-failed:
			return err
		case <-recheck.C:
			if now, err := followedTranscript(ctx, tab); err != nil || now != path {
				return err
			}
			continue
		case <-wake:
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(followSettle):
		}
		mu.Lock()
		turn := peerTurn(&fold, live, time.Now())
		mu.Unlock()
		if last != nil && reflect.DeepEqual(*last, turn) {
			continue
		}
		if err := send(turn); err != nil {
			return err
		}
		last = &turn
	}
}

func followedTranscript(ctx context.Context, tab string) (string, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return "", err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), tab)
	if err != nil {
		return "", err
	}
	path, err := agentTranscriptPath(ctx, target)
	if err != nil {
		return "", err
	}
	if target.Harness != "claude" || !strings.HasSuffix(path, ".jsonl") {
		return "", errors.New("it has no conversation to follow yet")
	}
	return path, nil
}

// peerTurn is the snapshot sent: what the transcript holds, and the reply under way less what the transcript has of it.
func peerTurn(fold *agentsessions.TurnFold, live string, now time.Time) wshrpc.PeerTurn {
	msgs := fold.Messages()
	turn := wshrpc.PeerTurn{Messages: make([]wshrpc.SessionPeekMessage, len(msgs))}
	for i, m := range msgs {
		turn.Messages[i] = wshrpc.SessionPeekMessage{Role: m.Role, Text: m.Text, Ts: m.Ts, Status: m.Status}
	}
	if t := fold.Running(); t != nil {
		turn.Tool, turn.ToolArg = t.Name, t.Arg
	}
	var reply struct {
		Blocks []struct {
			Kind string `json:"kind"`
			Text string `json:"text"`
		} `json:"blocks"`
		Done bool  `json:"done"`
		At   int64 `json:"at"`
	}
	if live == "" || json.Unmarshal([]byte(live), &reply) != nil {
		return turn
	}
	age := now.Sub(time.UnixMilli(reply.At))
	if age > liveReplyStale || (reply.Done && age > liveReplyLinger) {
		return turn
	}
	held := map[string]bool{}
	for _, m := range msgs {
		held[sameReplyText(m.Text)] = true
	}
	var parts []string
	for _, b := range reply.Blocks {
		if strings.TrimSpace(b.Text) == "" || (b.Kind != "text" && !fold.Narrates) || held[sameReplyText(b.Text)] {
			continue
		}
		parts = append(parts, b.Text)
	}
	turn.Live = strings.Join(parts, "\n\n")
	return turn
}

// what two copies of one reply share: the transcript's is stored without its highlight marks
func sameReplyText(s string) string {
	return strings.Join(strings.Fields(strings.ReplaceAll(s, "==", "")), " ")
}

func (ws *WshServer) PeerAgentsFollowCommand(ctx context.Context, data wshrpc.CommandPeerAgentsReadData) chan wshrpc.RespOrErrorUnion[wshrpc.PeerTurn] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.PeerTurn], 4)
	go func() {
		defer func() {
			panichandler.PanicHandler("PeerAgentsFollowCommand", recover())
		}()
		defer close(ch)
		err := peer.FollowFn(ctx, data.Machine, data.Tab, func(turn wshrpc.PeerTurn) error {
			select {
			case ch <- wshrpc.RespOrErrorUnion[wshrpc.PeerTurn]{Response: turn}:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		})
		if err != nil && ctx.Err() == nil {
			ch <- wshutil.RespErr[wshrpc.PeerTurn](err)
		}
	}()
	return ch
}
