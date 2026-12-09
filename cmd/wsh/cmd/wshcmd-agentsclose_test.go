// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// scriptAgentsClose scripts who is calling and what the RPC answers, and records what it was sent.
func scriptAgentsClose(t *testing.T, rpcErr error) *[]wshrpc.CommandAgentsCloseData {
	t.Helper()
	oldFrom, oldRPC := agentsCloseFrom, agentsCloseRPC
	t.Cleanup(func() { agentsCloseFrom, agentsCloseRPC = oldFrom, oldRPC })
	sent := &[]wshrpc.CommandAgentsCloseData{}
	agentsCloseFrom = func() (*waveobj.ORef, error) {
		oref := waveobj.MakeORef(waveobj.OType_Block, "a0000000-0000-4000-8000-000000000001")
		return &oref, nil
	}
	agentsCloseRPC = func(data wshrpc.CommandAgentsCloseData) error {
		*sent = append(*sent, data)
		return rpcErr
	}
	return sent
}

func TestAgentsCloseNamesTheClosedWorker(t *testing.T) {
	sent := scriptAgentsClose(t, nil)
	var out bytes.Buffer
	if err := agentsCloseDo(&out, "bbbb2222"); err != nil {
		t.Fatal(err)
	}
	if out.String() != "closed worker bbbb2222\n" {
		t.Errorf("printed %q, want %q", out.String(), "closed worker bbbb2222\n")
	}
	want := wshrpc.CommandAgentsCloseData{Tab: "bbbb2222", FromORef: "block:a0000000-0000-4000-8000-000000000001"}
	if len(*sent) != 1 || (*sent)[0] != want {
		t.Errorf("sent %+v, want [%+v]", *sent, want)
	}
}

// a refusal is the command's error, so it exits non-zero and the caller reads why; nothing is printed as closed
func TestAgentsCloseReturnsARefusal(t *testing.T) {
	scriptAgentsClose(t, errors.New("worker bbbb2222 is working: wait for its turn to end"))
	var out bytes.Buffer
	err := agentsCloseDo(&out, "bbbb2222")
	if err == nil || !strings.Contains(err.Error(), "is working") {
		t.Fatalf("err = %v, want the server's refusal", err)
	}
	if out.Len() != 0 {
		t.Errorf("printed %q after a refusal", out.String())
	}
}

func TestAgentsCloseNeedsAnAgentsTerminal(t *testing.T) {
	sent := scriptAgentsClose(t, nil)
	agentsCloseFrom = func() (*waveobj.ORef, error) { return nil, errors.New("resolving blockid: no block") }
	var out bytes.Buffer
	if err := agentsCloseDo(&out, "bbbb2222"); err == nil || len(*sent) != 0 {
		t.Fatalf("err = %v, sent %v: want an error and no call", err, *sent)
	}
}

// scriptAgentsCloseSelf records what --self sends the cockpit and answers with notice, err.
func scriptAgentsCloseSelf(t *testing.T, notice string, rpcErr error) *[]wshrpc.CommandUiAgentCloseSelfData {
	t.Helper()
	old := agentsCloseSelfRPC
	t.Cleanup(func() { agentsCloseSelfRPC = old })
	sent := &[]wshrpc.CommandUiAgentCloseSelfData{}
	agentsCloseSelfRPC = func(data wshrpc.CommandUiAgentCloseSelfData) (string, error) {
		*sent = append(*sent, data)
		return notice, rpcErr
	}
	return sent
}

func TestAgentsCloseSelfAsksTheCockpitForTheCallersTab(t *testing.T) {
	sent := scriptAgentsCloseSelf(t, "closing this agent's tab", nil)
	var out bytes.Buffer
	if err := agentsCloseSelfDo(&out, "blk-1", wshrpc.UiAgentCloseSelfViaCommand); err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandUiAgentCloseSelfData{CallerBlockId: "blk-1", Via: "command"}
	if len(*sent) != 1 || (*sent)[0] != want {
		t.Errorf("sent %+v, want [%+v]", *sent, want)
	}
	if out.String() != "closing this agent's tab\n" {
		t.Errorf("printed %q", out.String())
	}
}

// outside an agent's terminal there is no tab to close: nothing is sent
func TestAgentsCloseSelfNeedsABlock(t *testing.T) {
	sent := scriptAgentsCloseSelf(t, "", nil)
	if err := agentsCloseSelfDo(&bytes.Buffer{}, "", wshrpc.UiAgentCloseSelfViaCommand); err == nil || len(*sent) != 0 {
		t.Fatalf("err = %v, sent %v: want an error and no call", err, *sent)
	}
}

// a cockpit that is not up reads as such, not as a routing error
func TestAgentsCloseSelfSaysTheCockpitIsNotRunning(t *testing.T) {
	scriptAgentsCloseSelf(t, "", errors.New("no route for \"cockpit\""))
	err := agentsCloseSelfDo(&bytes.Buffer{}, "blk-1", wshrpc.UiAgentCloseSelfViaCommand)
	if err == nil || err.Error() != "the cockpit is not running" {
		t.Fatalf("err = %v", err)
	}
}

func TestEndConversationClosesTabOnlyForThatToolOutsideARun(t *testing.T) {
	cases := []struct {
		tool, runAgent string
		want           bool
	}{
		{"EndConversation", "", true},
		{"EndConversation", "1", false},
		{"Bash", "", false},
	}
	for _, c := range cases {
		if got := endConversationClosesTab(ccHookEvent{ToolName: c.tool}, c.runAgent); got != c.want {
			t.Errorf("tool %q run %q: %v, want %v", c.tool, c.runAgent, got, c.want)
		}
	}
}

func TestEndConversationHookIsManaged(t *testing.T) {
	want := managedHook{Event: "PreToolUse", Matcher: "EndConversation", Args: "agent-hook --end-conversation", Timeout: 10}
	found := false
	for _, mh := range managedHooks {
		found = found || mh == want
	}
	if !found {
		t.Fatalf("managed hooks missing %+v", want)
	}
	if !isManagedCommand(`"C:\bin\wsh.exe" agent-hook --end-conversation`) {
		t.Fatal("the end-conversation hook command is not recognized as arcterm-managed")
	}
}
