// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func waitingBlockInfo(info map[string][2]string) func(string) (string, string) {
	return func(oref string) (string, string) {
		v := info[oref]
		return v[0], v[1]
	}
}

func TestBuildWaiting(t *testing.T) {
	q := []baseds.AgentAskQuestion{{Question: "Which?", Header: "Pick", Options: []baseds.AgentAskOption{{Label: "A"}}}}
	items := []wshrpc.AttentionItem{
		{Kind: jarvis.AttentionRunLandHeld, Key: "held:r1", Source: "Ship it", ChannelName: "arc", Text: "Run held", Reason: "merge conflict in go.mod", WaitingSince: 100},
		{Kind: jarvis.AttentionAsk, Key: "ask:block:new", Source: "worker-2", ChannelName: "arc", WaitingSince: 1},
		{Kind: jarvis.AttentionAsk, Key: "ask:block:gone", Source: "worker-3", ChannelName: "arc"},
		{Kind: jarvis.AttentionAsk, Key: "ask:block:solo", Source: "claude", WaitingSince: 2},
		{Kind: "unverified", Key: "unv:r2", Source: "Fix login", ChannelName: "web", Text: "Run finished unverified", WaitingSince: 50},
	}
	asks := map[string]agentask.PendingAsk{
		"block:new":  {AskId: "a-new", Questions: q, Ts: 300},
		"block:solo": {AskId: "a-solo", Questions: q, Ts: 200, Prose: true},
	}
	info := waitingBlockInfo(map[string][2]string{
		"block:new":  {"pi", "ignored-since-channel-wins"},
		"block:solo": {"claude", "waveterm"},
	})

	got := BuildWaiting(items, asks, info)

	wantQ := []WaitingQuestion{
		{Key: "ask:block:solo", ORef: "block:solo", AskId: "a-solo", Source: "claude", Project: "waveterm", Runtime: "claude", WaitingSince: 200, Prose: true, Questions: q},
		{Key: "ask:block:new", ORef: "block:new", AskId: "a-new", Source: "worker-2", Project: "arc", Runtime: "pi", WaitingSince: 300, Questions: q},
	}
	wantS := []WaitingShown{
		{Key: "held:r1", Kind: jarvis.AttentionRunLandHeld, Title: "Ship it", Project: "arc", WaitingSince: 100, Reason: "merge conflict in go.mod"},
		{Key: "unv:r2", Kind: "unverified", Title: "Fix login", Project: "web", WaitingSince: 50, Reason: "Run finished unverified"},
	}
	if !reflect.DeepEqual(got.Questions, wantQ) {
		t.Errorf("questions:\n got %+v\nwant %+v", got.Questions, wantQ)
	}
	if !reflect.DeepEqual(got.Shown, wantS) {
		t.Errorf("shown:\n got %+v\nwant %+v", got.Shown, wantS)
	}
}

// a held Token burn ask is an ordinary question to the phone: the chat answers it with a tap on one of its options
func TestBuildWaitingCarriesATokenBurnCard(t *testing.T) {
	spawn := tokengate.Spawn{Tool: "Agent", Agents: 2, Types: []string{"general-purpose", "Explore"}}
	card := tokengate.Question(spawn, tokengate.Price(spawn, nil), tokengate.Quota{}, time.UTC)
	items := []wshrpc.AttentionItem{
		{Kind: jarvis.AttentionAsk, Key: "ask:block:burn", Source: "claude", WaitingSince: 5},
	}
	asks := map[string]agentask.PendingAsk{
		"block:burn": {AskId: "a-burn", Questions: []baseds.AgentAskQuestion{card}, Ts: 7},
	}

	got := BuildWaiting(items, asks, waitingBlockInfo(map[string][2]string{"block:burn": {"claude", "arcterm"}}))

	if len(got.Questions) != 1 {
		t.Fatalf("questions = %+v, want the one Token burn ask", got.Questions)
	}
	w := got.Questions[0]
	if w.ORef != "block:burn" || w.AskId != "a-burn" || w.Project != "arcterm" || w.Runtime != "claude" || w.Prose {
		t.Errorf("question = %+v, want the ask for block:burn, not prose", w)
	}
	if len(w.Questions) != 1 || w.Questions[0].Header != "Token burn" {
		t.Fatalf("questions = %+v, want one with the header Token burn", w.Questions)
	}
	var labels []string
	for _, o := range w.Questions[0].Options {
		labels = append(labels, o.Label)
	}
	if want := []string{"Allow", "Allow this turn", "Allow this session", "Don't spawn"}; !slices.Equal(labels, want) {
		t.Errorf("options = %v, want %v in this order", labels, want)
	}
	// the phone sends the picked index back, so the options must keep the order tokengate's verdict reads
	for i, want := range map[int]string{
		tokengate.OptionAllow: "Allow", tokengate.OptionAllowTurn: "Allow this turn",
		tokengate.OptionAllowSession: "Allow this session", tokengate.OptionDeny: "Don't spawn",
	} {
		if label := w.Questions[0].Options[i].Label; label != want {
			t.Errorf("option %d = %q, want %q", i, label, want)
		}
	}
}

// an ask Jarvis escalated is still the agent's pending ask: the phone answers it like any other, under the key
// the ask had before it escalated
func TestWaitingEscalationWithPendingAskIsAQuestion(t *testing.T) {
	q := []baseds.AgentAskQuestion{{Question: "Which order?", Header: "Order", Options: []baseds.AgentAskOption{{Label: "A"}}}}
	items := []wshrpc.AttentionItem{
		{Kind: jarvis.AttentionEscalation, Key: "esc:m1", AskORef: "block:esc", Source: "worker-3", ChannelName: "arc", Text: "Which order?", WaitingSince: 900},
	}
	asks := map[string]agentask.PendingAsk{"block:esc": {AskId: "a-esc", Questions: q, Ts: 400}}

	got := BuildWaiting(items, asks, waitingBlockInfo(map[string][2]string{"block:esc": {"claude", "ignored-since-channel-wins"}}))

	wantQ := []WaitingQuestion{
		{Key: "ask:block:esc", ORef: "block:esc", AskId: "a-esc", Source: "worker-3", Project: "arc", Runtime: "claude", WaitingSince: 400, Questions: q},
	}
	if !reflect.DeepEqual(got.Questions, wantQ) {
		t.Errorf("questions:\n got %+v\nwant %+v", got.Questions, wantQ)
	}
	if len(got.Shown) != 0 {
		t.Errorf("shown = %+v, want none: the escalation became a question", got.Shown)
	}
}

// an escalation whose ask is gone (answered since the attention list was built) is not a question the phone
// could answer, so it stays a row the phone only shows
func TestWaitingEscalationWithoutAskStaysShown(t *testing.T) {
	items := []wshrpc.AttentionItem{
		{Kind: jarvis.AttentionEscalation, Key: "esc:m1", AskORef: "block:gone", Source: "worker-3", ChannelName: "arc", Text: "Which order?", WaitingSince: 900},
		{Kind: jarvis.AttentionEscalation, Key: "esc:m2", Source: "worker-4", ChannelName: "arc", Text: "No ask named", WaitingSince: 950},
	}

	got := BuildWaiting(items, map[string]agentask.PendingAsk{}, waitingBlockInfo(nil))

	wantS := []WaitingShown{
		{Key: "esc:m1", Kind: jarvis.AttentionEscalation, Title: "worker-3", Project: "arc", WaitingSince: 900, Reason: "Which order?"},
		{Key: "esc:m2", Kind: jarvis.AttentionEscalation, Title: "worker-4", Project: "arc", WaitingSince: 950, Reason: "No ask named"},
	}
	if !reflect.DeepEqual(got.Shown, wantS) {
		t.Errorf("shown:\n got %+v\nwant %+v", got.Shown, wantS)
	}
	if len(got.Questions) != 0 {
		t.Errorf("questions = %+v, want none", got.Questions)
	}
}

func TestBuildWaitingEmptyIsNotNull(t *testing.T) {
	got := BuildWaiting(nil, nil, waitingBlockInfo(nil))
	if got.Questions == nil || got.Shown == nil {
		t.Fatalf("want empty slices so the json carries [], got %+v", got)
	}
}
