// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/runroute"
)

func TestPeerPermitAnswersThePromptShown(t *testing.T) {
	scriptAgents(t, threeAgents())
	oref := blockORef(agentsBlockA)
	t.Cleanup(func() { agentperm.GlobalRegistry.DropAll(oref) })
	if peerPerm(agentsBlockA) != nil {
		t.Fatal("a prompt with none raised")
	}
	req := agentperm.GlobalRegistry.Raise(oref, "Bash", json.RawMessage(`{"command":"make"}`), 1)
	if p := peerPerm(agentsBlockA); p == nil || p.Id != req.Id || p.Summary != "make" || !p.Answerable {
		t.Fatalf("prompt = %+v", p)
	}
	var got []string
	var fail error
	prev := remoteAnswerPermission
	remoteAnswerPermission = func(_ context.Context, oref, id string, allow bool) error {
		got = append(got, fmt.Sprint(oref, id, allow))
		return fail
	}
	t.Cleanup(func() { remoteAnswerPermission = prev })

	if err := PeerPermit(context.Background(), peer.PermitRequest{Tab: agentsTabA, Id: "an-older-one", Allow: true}); !errors.Is(err, agentperm.ErrNotPending) {
		t.Errorf("a prompt that was replaced: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("a stale Allow reached the terminal: %v", got)
	}
	if err := PeerPermit(context.Background(), peer.PermitRequest{Tab: agentsTabA, Id: req.Id, Allow: true}); err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprint(oref, req.Id, true); len(got) != 1 || got[0] != want {
		t.Errorf("answered %v, want %s", got, want)
	}
	fail = fmt.Errorf("%w: answer this one at the desk", remotemode.ErrWrongState)
	if err := PeerPermit(context.Background(), peer.PermitRequest{Tab: agentsTabA, Id: req.Id, Allow: true}); err == nil || !strings.Contains(err.Error(), "in its terminal") {
		t.Errorf("a prompt only the terminal allows: %v", err)
	}
}

func TestPeerPermLeavesAQuestionToItsCard(t *testing.T) {
	oref := blockORef(agentsBlockA)
	t.Cleanup(func() { agentperm.GlobalRegistry.DropAll(oref) })
	agentperm.GlobalRegistry.Raise(oref, askUserQuestionTool, json.RawMessage(`{}`), 1)
	if p := peerPerm(agentsBlockA); p != nil {
		t.Errorf("prompt = %+v, want none", p)
	}
}

func TestPeerStartOnlyWhatIsListed(t *testing.T) {
	withConfigHome(t, t.TempDir())
	dir := t.TempDir()
	useRemoteFixture(t, remoteFixture{
		found:   []agentsessions.ClaudeProject{{Path: dir, Name: "alpha", LastActiveTs: 1}},
		catalog: []runroute.ModelEntry{{Runtime: "claude", Model: "opus"}, {Runtime: "claude", Model: "sonnet"}},
		prefRT:  "claude", prefModel: "sonnet",
		now: time.Now(),
	})
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	for name, req := range map[string]peer.StartRequest{
		"no task":        {Path: dir, Goal: "  "},
		"another folder": {Path: t.TempDir(), Goal: "x"},
		"another model":  {Path: dir, Goal: "x", Model: "gpt"},
		"too long":       {Path: dir, Goal: strings.Repeat("x", remotemode.NewAgentMaxGoalBytes+1)},
	} {
		if _, err := PeerStart(context.Background(), req); err == nil {
			t.Errorf("%s was started", name)
		}
	}
	if spawn.calls != 0 {
		t.Fatalf("a refused start spawned %d agents", spawn.calls)
	}
	out, err := PeerStart(context.Background(), peer.StartRequest{Path: dir, Goal: " fix the build "})
	if err != nil {
		t.Fatal(err)
	}
	if out.Tab != "tab-new" || spawn.spec.Goal != "fix the build" || spawn.spec.Model != "sonnet" || spawn.spec.Cwd != dir {
		t.Errorf("tab %q, spec %+v", out.Tab, spawn.spec)
	}
}
