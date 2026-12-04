// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentperm"
)

// permTestAnswer is one call of PermissionAnswerHook.
type permTestAnswer struct {
	oref, id string
	allow    bool
}

// permTestRecordAnswers records what PermissionAnswerHook is asked, answering each with err.
func permTestRecordAnswers(t *testing.T, err error) *[]permTestAnswer {
	t.Helper()
	var got []permTestAnswer
	prev := PermissionAnswerHook
	PermissionAnswerHook = func(_ context.Context, oref, id string, allow bool) error {
		got = append(got, permTestAnswer{oref, id, allow})
		return err
	}
	t.Cleanup(func() { PermissionAnswerHook = prev })
	return &got
}

// Approve and Deny answer the request the phone showed by its id, through the desk's answer, and type nothing of
// their own but a deny's message.
func TestPermissionActionsAnswerByRequestId(t *testing.T) {
	handTestEnv(t, agentsTestPermission("tab-perm"))
	handTestHand(t, "tab-perm")
	cases := []struct {
		name  string
		act   AgentAction
		want  permTestAnswer
		typed []string
	}{
		{"approve", AgentAction{Kind: ActionApprove, PermId: "p1"}, permTestAnswer{"block:blk-tab-perm", "p1", true}, nil},
		{"deny", AgentAction{Kind: ActionDeny, PermId: "p1"}, permTestAnswer{"block:blk-tab-perm", "p1", false}, nil},
		{
			"deny with text",
			AgentAction{Kind: ActionDeny, PermId: "p1", Text: "use the staging host"},
			permTestAnswer{"block:blk-tab-perm", "p1", false},
			[]string{agentsTestPaste + "use the staging host" + agentsTestEnd, "\r"},
		},
	}
	for _, c := range cases {
		answers := permTestRecordAnswers(t, nil)
		rec := agentsTestRecordInput(t)
		if err := remoteAct(context.Background(), "tab-perm", c.act); err != nil {
			t.Errorf("%s: %v", c.name, err)
			continue
		}
		if len(*answers) != 1 || (*answers)[0] != c.want {
			t.Errorf("%s: answered %+v, want %+v", c.name, *answers, c.want)
		}
		if _, writes := rec.get(); !slices.Equal(writes, c.typed) {
			t.Errorf("%s: typed %q, want %q", c.name, writes, c.typed)
		}
	}
}

// A tap the terminal moved past, or one that names no request, is refused as a wrong state and types nothing.
func TestPermissionActionsRefuseAStalePrompt(t *testing.T) {
	handTestEnv(t, agentsTestPermission("tab-perm"))
	handTestHand(t, "tab-perm")
	cases := []struct {
		name string
		act  AgentAction
		err  error
	}{
		{"answered elsewhere", AgentAction{Kind: ActionApprove, PermId: "p1"}, agentperm.ErrNotPending},
		{"no request id", AgentAction{Kind: ActionDeny, Text: "no"}, nil},
	}
	for _, c := range cases {
		answers := permTestRecordAnswers(t, c.err)
		rec := agentsTestRecordInput(t)
		if err := remoteAct(context.Background(), "tab-perm", c.act); !errors.Is(err, ErrWrongState) {
			t.Errorf("%s: got %v, want ErrWrongState", c.name, err)
		}
		if _, writes := rec.get(); len(writes) != 0 {
			t.Errorf("%s: typed %q", c.name, writes)
		}
		if c.act.PermId == "" && len(*answers) != 0 {
			t.Errorf("%s: answered %+v with no request id", c.name, *answers)
		}
	}
}

// In the permission state the phone reads the id of the request the terminal shows, the head of the queue.
func TestHandedAgentNamesTheShownPermission(t *testing.T) {
	oref := "block:blk-tab-perm"
	agentperm.GlobalRegistry.DropAll(oref)
	t.Cleanup(func() { agentperm.GlobalRegistry.DropAll(oref) })
	if got := handedAgent(agentsTestPermission("tab-perm"), 0); got.PermId != "" {
		t.Fatalf("no request queued: permid %q, want none", got.PermId)
	}
	first := agentperm.GlobalRegistry.Raise(oref, "Bash", []byte(`{"command":"ls"}`), 1)
	agentperm.GlobalRegistry.Raise(oref, "Bash", []byte(`{"command":"pwd"}`), 2)
	if got := handedAgent(agentsTestPermission("tab-perm"), 0); got.PermId != first.Id {
		t.Fatalf("permid %q, want the head %q", got.PermId, first.Id)
	}
	if got := handedAgent(handTestClaude("tab-perm"), 0); got.PermId != "" {
		t.Fatalf("an idle agent carries permid %q", got.PermId)
	}
}
