// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os/exec"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const peerRemoteTab = "abc12345-remote-tab"

// scriptPeer replaces the peer client seams: the named machine lists one agent, and sends are recorded.
func scriptPeer(t *testing.T, machine string) *[]peer.SendRequest {
	t.Helper()
	oldList, oldSend, oldSelf := peer.ListFn, peer.SendFn, peer.SelfMachineFn
	sent := &[]peer.SendRequest{}
	peer.ListFn = func(_ context.Context, m string) (wshrpc.PeerAgents, error) {
		if m != machine {
			return wshrpc.PeerAgents{}, errTestNoMachine(m)
		}
		return wshrpc.PeerAgents{Machine: machine, Agents: []wshrpc.AgentInfo{
			{TabId: peerRemoteTab, Name: "remote", Machine: machine, Harness: "claude", State: wshrpc.AgentsState_Idle},
		}}, nil
	}
	peer.SendFn = func(_ context.Context, m string, req peer.SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
		*sent = append(*sent, req)
		return &wshrpc.CommandAgentsSendRtnData{TabId: req.Tab}, nil
	}
	peer.SelfMachineFn = func() (string, error) { return "win", nil }
	t.Cleanup(func() { peer.ListFn, peer.SendFn, peer.SelfMachineFn = oldList, oldSend, oldSelf })
	return sent
}

type errTestNoMachine string

func (e errTestNoMachine) Error() string { return "no machine " + string(e) }

func TestPeerReceiveEnvelope(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	rtn, err := PeerReceive(context.Background(), peer.SendRequest{
		Tab:  agentsTabB,
		Text: "  please review  ",
		From: peer.Sender{Machine: "mac", Tab: "abc12345", Name: "  the   lead "},
	})
	if err != nil {
		t.Fatal(err)
	}
	if rtn.TabId != agentsTabB {
		t.Errorf("rtn tab = %q, want %q", rtn.TabId, agentsTabB)
	}
	if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockB {
		t.Fatalf("delivered %+v, want one to block B", *sent)
	}
	text := (*sent)[0].text
	if !strings.HasPrefix(text, `[Message from agent "the lead" (tab mac:abc12345)`) || !strings.HasSuffix(text, "\nplease review") {
		t.Errorf("envelope = %q", text)
	}
	if !agentmsg.SendBackLocked(agentsBlockB, "mac:abc12345") {
		t.Error("the receive did not record the lock under mac:<tab>")
	}
}

// a slash command from another machine is refused like a local one: the envelope's rule holds on both paths
func TestPeerReceiveRefusesASlashCommand(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	_, err := PeerReceive(context.Background(), peer.SendRequest{
		Tab: agentsTabB, Text: "/clear", From: peer.Sender{Machine: "mac", Tab: "abc12345", Name: "lead"},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-SLASH-COMMAND") {
		t.Fatalf("err = %v, want the slash refusal", err)
	}
	if len(*sent) != 0 {
		t.Errorf("a refused receive delivered %+v", *sent)
	}
	if agentmsg.SendBackLocked(agentsBlockB, "mac:abc12345") {
		t.Error("a refused receive locked the send back")
	}
}

func TestPeerSendLockAcrossMachines(t *testing.T) {
	scriptAgents(t, threeAgents())
	sentOut := scriptPeer(t, "mac")
	if _, err := PeerReceive(context.Background(), peer.SendRequest{
		Tab: agentsTabB, Text: "hi", From: peer.Sender{Machine: "mac", Tab: peerRemoteTab, Name: "remote"},
	}); err != nil {
		t.Fatal(err)
	}
	// peer.List also takes the full DNS name and answers with the short name the receiver records the lock under
	listByShort := peer.ListFn
	peer.ListFn = func(ctx context.Context, m string) (wshrpc.PeerAgents, error) {
		if m == "mac.tail1234.ts.net" {
			m = "mac"
		}
		return listByShort(ctx, m)
	}
	sendTo := func(machine, tab string) (*wshrpc.CommandAgentsSendRtnData, error) {
		return (&WshServer{}).PeerAgentsSendCommand(context.Background(), wshrpc.CommandPeerAgentsSendData{
			Machine: machine, Tab: tab, Text: "answer", FromORef: blockORef(agentsBlockB),
		})
	}
	send := func(tab string) (*wshrpc.CommandAgentsSendRtnData, error) { return sendTo("mac", tab) }
	for _, tab := range []string{peerRemoteTab, "abc1"} {
		_, err := send(tab)
		if err == nil || !strings.Contains(err.Error(), "answer in this turn") {
			t.Errorf("send to %q while locked: err = %v, want the send-back refusal", tab, err)
		}
	}
	if _, err := sendTo("mac.tail1234.ts.net", "abc1"); err == nil || !strings.Contains(err.Error(), "answer in this turn") {
		t.Errorf("send to the full DNS name while locked: err = %v, want the send-back refusal", err)
	}
	if len(*sentOut) != 0 {
		t.Fatalf("a locked send reached the peer: %+v", *sentOut)
	}
	agentmsg.TurnEnded(agentsBlockB)
	if _, err := sendTo("mac.tail1234.ts.net", "abc1"); err != nil {
		t.Fatalf("send to the full DNS name after the turn ended: %v", err)
	}
	if len(*sentOut) != 1 {
		t.Fatalf("sent %+v, want one", *sentOut)
	}
	got := (*sentOut)[0]
	if got.Tab != peerRemoteTab || got.Text != "answer" || got.From != (peer.Sender{Machine: "win", Tab: agentsTabB, Name: "design"}) {
		t.Errorf("request = %+v", got)
	}
}

// the person's own prompt, sent from their other machine's cockpit (no sender tab), is typed as is: no envelope and
// no send-back lock
func TestPeerReceiveFromThePerson(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	if _, err := PeerReceive(context.Background(), peer.SendRequest{
		Tab: agentsTabB, Text: "  run the tests again  ", From: peer.Sender{Machine: "mac"},
	}); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 1 || (*sent)[0].text != "run the tests again" {
		t.Fatalf("delivered %+v, want the text as typed", *sent)
	}
	if agentmsg.SendBackLocked(agentsBlockB, "mac:") {
		t.Error("the person's prompt locked a send back")
	}
}

// a send from the cockpit (no sender block) goes out with no sender tab, and no send-back lock stops it
func TestPeerSendFromThePerson(t *testing.T) {
	scriptAgents(t, threeAgents())
	sentOut := scriptPeer(t, "mac")
	if _, err := (&WshServer{}).PeerAgentsSendCommand(context.Background(), wshrpc.CommandPeerAgentsSendData{
		Machine: "mac", Tab: "abc1", Text: "go on",
	}); err != nil {
		t.Fatal(err)
	}
	if len(*sentOut) != 1 || (*sentOut)[0].From != (peer.Sender{Machine: "win"}) || (*sentOut)[0].Tab != peerRemoteTab {
		t.Errorf("request = %+v", *sentOut)
	}
}

func TestPeerSendResolveErrorsNameTheMachine(t *testing.T) {
	scriptAgents(t, threeAgents())
	scriptPeer(t, "mac")
	_, err := (&WshServer{}).PeerAgentsSendCommand(context.Background(), wshrpc.CommandPeerAgentsSendData{
		Machine: "mac", Tab: "zzz", Text: "x", FromORef: blockORef(agentsBlockB),
	})
	if err == nil || !strings.Contains(err.Error(), `"mac:zzz"`) {
		t.Errorf("err = %v, want it to name mac:zzz", err)
	}
}

func TestPeerAgentsOrigin(t *testing.T) {
	withOrigin, bare := t.TempDir(), t.TempDir()
	for _, args := range [][]string{
		{"-C", withOrigin, "init", "-q"},
		{"-C", withOrigin, "remote", "add", "origin", "git@GitHub.com:Owner/Repo.git"},
		{"-C", bare, "init", "-q"},
	} {
		if out, err := exec.Command("git", args...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v: %s", args, err, out)
		}
	}
	a := agentFacts(agentsTabA, "has origin", agentsBlockA, "claude", baseds.AgentState_Idle)
	a.ProjectPath = withOrigin
	b := agentFacts(agentsTabB, "no origin", agentsBlockB, "claude", baseds.AgentState_Idle)
	b.ProjectPath = bare
	c := agentFacts(agentsTabC, "no project", agentsBlockC, "pi", baseds.AgentState_Idle)
	c.ProjectPath = ""
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{a, b, c}})
	rows, err := PeerAgents(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{agentsTabA: "github.com/owner/repo", agentsTabB: "", agentsTabC: ""}
	if len(rows) != len(want) {
		t.Fatalf("rows = %+v", rows)
	}
	for _, r := range rows {
		if r.Origin != want[r.TabId] {
			t.Errorf("tab %s origin = %q, want %q", r.TabId, r.Origin, want[r.TabId])
		}
	}
}
