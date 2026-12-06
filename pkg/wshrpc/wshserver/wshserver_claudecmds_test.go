// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestClaudeSessionRequestAsksTheBlocksStream(t *testing.T) {
	ws := &WshServer{}
	ctx := context.Background()
	msgs, done := agentctl.Register("claudesession-req-a")
	defer done()
	took, err := ws.RequestClaudeSessionCommand(ctx, wshrpc.CommandRequestClaudeSessionData{BlockId: "claudesession-req-a"})
	if err != nil || !took {
		t.Fatalf("request on a block with a stream = %v, %v; want true", took, err)
	}
	select {
	case msg := <-msgs:
		if msg != (agentctl.Msg{Measure: true}) {
			t.Fatalf("the stream got %+v, want a measure", msg)
		}
	default:
		t.Fatal("the stream got nothing")
	}
	took, err = ws.RequestClaudeSessionCommand(ctx, wshrpc.CommandRequestClaudeSessionData{BlockId: "claudesession-req-none"})
	if err != nil || took {
		t.Fatalf("request on a block with no stream = %v, %v; want false, no error", took, err)
	}
}

func TestClaudeSessionSetThenGetOverTheWire(t *testing.T) {
	ws := &WshServer{}
	ctx := context.Background()
	if err := ws.SetClaudeSessionCommand(ctx, wshrpc.CommandSetClaudeSessionData{BlockId: "claudesession-rt-a", Snapshot: `{"a":1}`}); err != nil {
		t.Fatal(err)
	}
	got, err := ws.GetClaudeSessionCommand(ctx, wshrpc.CommandGetClaudeSessionData{BlockId: "claudesession-rt-a"})
	if err != nil || got.Snapshot != `{"a":1}` || got.Ts <= 0 {
		t.Fatalf("get = %+v, %v; want the text with a stamp > 0", got, err)
	}
	if err := ws.SetClaudeSessionCommand(ctx, wshrpc.CommandSetClaudeSessionData{BlockId: "claudesession-rt-a", Snapshot: `[]`}); err == nil {
		t.Fatal("set of an array: want an error")
	}
	none, err := ws.GetClaudeSessionCommand(ctx, wshrpc.CommandGetClaudeSessionData{BlockId: "claudesession-rt-none"})
	if err != nil || none != (wshrpc.ClaudeSessionSnapshot{}) {
		t.Fatalf("get on a block with none = %+v, %v; want ts 0 and an empty snapshot", none, err)
	}
}

func TestClaudeMcpServerToggleRidesTheControlStream(t *testing.T) {
	const blockId = "8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f"
	ws := &WshServer{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	stream := ws.AgentControlCommand(ctx, wshrpc.CommandAgentControlData{ORef: waveobj.MakeORef(waveobj.OType_Block, blockId).String()})
	for _, tc := range []struct {
		enable bool
		want   string
	}{
		{true, `{"mcpserver":"my server","mcpenable":true}`},
		{false, `{"mcpserver":"my server"}`},
	} {
		took, err := ws.SetClaudeMcpServerCommand(ctx, wshrpc.CommandSetClaudeMcpServerData{BlockId: blockId, Server: "my server", Enable: tc.enable})
		if err != nil || !took {
			t.Fatalf("enable=%v on a block with a stream = %v, %v; want true", tc.enable, took, err)
		}
		select {
		case msg := <-stream:
			raw, _ := json.Marshal(msg.Response)
			if msg.Error != nil || string(raw) != tc.want {
				t.Fatalf("the stream yielded %s (err %v), want %s", raw, msg.Error, tc.want)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("nothing streamed")
		}
	}
	took, err := ws.SetClaudeMcpServerCommand(ctx, wshrpc.CommandSetClaudeMcpServerData{BlockId: "claudemcp-none", Server: "x", Enable: true})
	if err != nil || took {
		t.Fatalf("a block with no stream = %v, %v; want false, no error", took, err)
	}
	for _, server := range []string{"", "x\ny"} {
		if _, err := ws.SetClaudeMcpServerCommand(ctx, wshrpc.CommandSetClaudeMcpServerData{BlockId: blockId, Server: server}); err == nil {
			t.Errorf("server %q: want an error", server)
		}
	}
}
