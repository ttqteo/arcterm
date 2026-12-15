// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestAgentControlStreamsWhatIsSentUntilTheCallerLeaves(t *testing.T) {
	const blockId = "5f2b1c0e-8a41-4a6b-9d3e-0c7f6a1b2d34"
	ctx, cancel := context.WithCancel(context.Background())
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	ch := (&WshServer{}).AgentControlCommand(ctx, wshrpc.CommandAgentControlData{ORef: oref})
	if !agentctl.Send(blockId, agentctl.Msg{Text: "wake: task 1 done", MidTurn: true}) {
		t.Fatalf("the open stream did not take the text")
	}
	select {
	case msg := <-ch:
		if msg.Error != nil || msg.Response.Text != "wake: task 1 done" || !msg.Response.MidTurn {
			t.Fatalf("got %+v", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("nothing streamed")
	}
	cancel()
	select {
	case _, open := <-ch:
		if open {
			t.Fatalf("a message after the caller left")
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("the stream stayed open after the caller left")
	}
	if agentctl.Has(blockId) {
		t.Fatalf("the block still has a stream after the caller left")
	}
}

// a side chat's fork rides the control stream as sidekey + sideprompt, apart from text and btw (which an older mod would
// run as a prompt or answer as a notice)
func TestAgentControlStreamsASideQuestionByItsKey(t *testing.T) {
	const blockId = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	ch := (&WshServer{}).AgentControlCommand(ctx, wshrpc.CommandAgentControlData{ORef: oref})
	if !agentctl.Send(blockId, agentctl.Msg{SideKey: "msg-1", SidePrompt: "the rules, then: which file?"}) {
		t.Fatalf("the open stream did not take the side question")
	}
	select {
	case msg := <-ch:
		if msg.Error != nil || msg.Response.SideKey != "msg-1" || msg.Response.SidePrompt != "the rules, then: which file?" {
			t.Fatalf("got %+v", msg)
		}
		if msg.Response.Text != "" || msg.Response.Btw != "" {
			t.Fatalf("the side question also came as text or btw: %+v", msg.Response)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("nothing streamed")
	}
}

func TestAgentBtwGoesToTheSessionsModAsASideQuestion(t *testing.T) {
	const blockId = "8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f"
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	ch := (&WshServer{}).AgentControlCommand(ctx, wshrpc.CommandAgentControlData{ORef: oref})
	if err := (&WshServer{}).AgentBtwCommand(ctx, wshrpc.CommandAgentBtwData{BlockId: blockId, Question: "  which file?  "}); err != nil {
		t.Fatalf("the open stream did not take the question: %v", err)
	}
	select {
	case msg := <-ch:
		if msg.Error != nil || msg.Response.Btw != "which file?" || msg.Response.Text != "" {
			t.Fatalf("got %+v", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("nothing streamed")
	}
}

func TestAgentBtwWithNoModStreamIsRefused(t *testing.T) {
	err := (&WshServer{}).AgentBtwCommand(context.Background(), wshrpc.CommandAgentBtwData{BlockId: "no-such-block", Question: "q"})
	if err == nil {
		t.Fatalf("a block with no stream took the question")
	}
	if err := (&WshServer{}).AgentBtwCommand(context.Background(), wshrpc.CommandAgentBtwData{BlockId: "b", Question: " "}); err == nil {
		t.Fatalf("an empty question was taken")
	}
}

func TestAgentControlRefusesAnORefThatIsNoBlock(t *testing.T) {
	ch := (&WshServer{}).AgentControlCommand(context.Background(), wshrpc.CommandAgentControlData{ORef: "tab:abc"})
	if msg := <-ch; msg.Error == nil {
		t.Fatalf("a tab oref opened a stream")
	}
}
