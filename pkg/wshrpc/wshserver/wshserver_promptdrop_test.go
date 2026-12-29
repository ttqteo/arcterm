// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const stoppedReason = "the session was stopped and nobody has sent input since"

// refuseDeliveries has the scripted session refuse every prompt, as the mod of a stopped one reports.
func refuseDeliveries(t *testing.T) {
	t.Helper()
	deliverAgentMessage = func(blockId, text string) {
		err := (&WshServer{}).AgentPromptDroppedCommand(context.Background(), wshrpc.CommandAgentPromptDroppedData{ORef: blockORef(blockId), Text: text, Reason: stoppedReason})
		if err != nil {
			t.Error(err)
		}
	}
}

func TestAgentsSendFailsWhenTheSessionRefusesIt(t *testing.T) {
	scriptAgents(t, threeAgents())
	refuseDeliveries(t)
	awaitTurnStart = waitTurnStart
	_, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
	if err == nil || !strings.Contains(err.Error(), stoppedReason) {
		t.Fatalf("err = %v, want the session's reason", err)
	}
	if agentmsg.SendBackLocked(agentsBlockB, agentsBlockA) {
		t.Error("a refused message still locks its target out of writing back")
	}
}

func TestAgentsSendSaysWhenNoTurnWasSeen(t *testing.T) {
	scriptAgents(t, threeAgents())
	awaitTurnStart = func(context.Context, string, int64, <-chan string) (bool, string) { return false, "" }
	rtn, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
	if err != nil || rtn.Started {
		t.Fatalf("rtn = %+v, err = %v; want not started", rtn, err)
	}
}

func TestWaitTurnStartReadsOnlyAReportNewerThanTheSend(t *testing.T) {
	const block = "d0000000-0000-4000-8000-0000000000d1"
	report := func(ts int64) {
		oref := blockORef(block)
		publishEvent(context.Background(), wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
			Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Working, Agent: "claude", Ts: ts}})
	}
	sentAt := time.Now().UnixMilli()
	report(sentAt - 1000)
	ctx, cancel := context.WithTimeout(context.Background(), 3*turnStartPoll)
	defer cancel()
	if started, _ := waitTurnStart(ctx, block, sentAt, nil); started {
		t.Fatal("an older turn read as the message's")
	}
	report(sentAt + 1)
	if started, _ := waitTurnStart(context.Background(), block, sentAt, nil); !started {
		t.Fatal("the turn the message opened was not seen")
	}
}

func TestThePersonsPromptIsTypedWhenTheSessionRefusesIt(t *testing.T) {
	scriptAgents(t, threeAgents())
	refuseDeliveries(t)
	typed := make(chan agentsDelivery, 1)
	old := typeToAgent
	typeToAgent = func(blockId, text string) { typed <- agentsDelivery{blockId, text} }
	t.Cleanup(func() { typeToAgent = old })
	if err := (&WshServer{}).AgentPromptCommand(context.Background(), wshrpc.CommandAgentPromptData{BlockId: agentsBlockB, Text: "go on"}); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-typed:
		if got != (agentsDelivery{agentsBlockB, "go on"}) {
			t.Errorf("typed %+v", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the prompt was lost")
	}
}
