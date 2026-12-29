// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	followPrompt = `{"type":"user","timestamp":"2026-11-06T10:00:00.000Z","origin":{"kind":"human"},"message":{"role":"user","content":"fix it"}}` + "\n"
	followSaid   = `{"type":"assistant","timestamp":"2026-11-06T10:00:01.000Z","message":{"role":"assistant","content":[{"type":"text","text":"Looking at the key part"}]}}` + "\n"
	followTool   = `{"type":"assistant","timestamp":"2026-11-06T10:00:02.000Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"go test"}}]}}` + "\n"
)

func TestPeerFollowSendsTheTurnAsItGrows(t *testing.T) {
	prev := followSettle
	followSettle = 5 * time.Millisecond
	t.Cleanup(func() { followSettle = prev })
	path := filepath.Join(t.TempDir(), "peer-follow-test.jsonl")
	if err := os.WriteFile(path, []byte(followPrompt), 0o644); err != nil {
		t.Fatal(err)
	}
	facts := threeAgents()
	facts.Tabs[0].Status.TranscriptPath = path
	scriptAgents(t, facts)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	turns := make(chan wshrpc.PeerTurn, 16)
	done := make(chan error, 1)
	go func() {
		done <- PeerFollow(ctx, agentsTabA, func(turn wshrpc.PeerTurn) error { turns <- turn; return nil })
	}()
	until := func(what string, ok func(wshrpc.PeerTurn) bool) {
		t.Helper()
		deadline := time.After(5 * time.Second)
		for {
			select {
			case turn := <-turns:
				if ok(turn) {
					return
				}
			case <-deadline:
				t.Fatalf("never sent %s", what)
			}
		}
	}
	until("the prompt", func(turn wshrpc.PeerTurn) bool { return len(turn.Messages) == 1 && turn.Messages[0].Text == "fix it" })
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(followSaid + followTool); err != nil {
		t.Fatal(err)
	}
	until("what it said and runs", func(turn wshrpc.PeerTurn) bool {
		return len(turn.Messages) == 2 && turn.Tool == "Bash" && turn.ToolArg == "go test"
	})
	cancel()
	if err := <-done; err != nil {
		t.Errorf("PeerFollow = %v", err)
	}
}

func TestPeerFollowNeedsAClaudeTranscript(t *testing.T) {
	scriptAgents(t, threeAgents())
	if err := PeerFollow(context.Background(), agentsTabC, nil); err == nil {
		t.Error("followed a pi agent")
	}
}

func TestPeerTurnLiveReply(t *testing.T) {
	now := time.Now()
	reply := func(kind, text string, done bool, age time.Duration) string {
		return fmt.Sprintf(`{"blocks":[{"index":0,"kind":%q,"text":%q}],"done":%v,"at":%d}`, kind, text, done, now.Add(-age).UnixMilli())
	}
	for _, c := range []struct{ name, live, want string }{
		{"being written", reply("text", "Half a sen", false, 0), "Half a sen"},
		{"in the transcript already, its marks gone", reply("text", "Looking at ==the key part==", true, 0), ""},
		{"real thinking", reply("thinking", "hmm", false, 0), ""},
		{"stopped mid-write", reply("text", "Half a sen", false, 2*time.Minute), ""},
		{"done a while ago", reply("text", "Other", true, 20*time.Second), ""},
		{"caught mid-write", `{"blocks":[`, ""},
	} {
		var fold agentsessions.TurnFold
		fold.Line(followSaid)
		if got := peerTurn(&fold, c.live, now).Live; got != c.want {
			t.Errorf("%s: live = %q, want %q", c.name, got, c.want)
		}
	}
}
