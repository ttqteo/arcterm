// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// markedAgents scripts n idle agents, each with a transcript, in a stored workspace with the given meta. It returns the
// facts, the sessions in tab order and the workspace.
func markedAgents(t *testing.T, n int, meta func(sessions []string) waveobj.MetaMapType) (*agentRosterFacts, []string, string) {
	t.Helper()
	facts := &agentRosterFacts{}
	var sessions, tabs []string
	for i := range n {
		session, tab := uuid.NewString(), fmt.Sprintf("tab-%d", i)
		tf := agentFacts(tab, fmt.Sprintf("agent %d", i), uuid.NewString(), "claude", baseds.AgentState_Idle)
		tf.ProjectPath, tf.Status.TranscriptPath = "", `C:\Users\me\.claude\projects\x\`+session+".jsonl"
		facts.Tabs = append(facts.Tabs, tf)
		sessions, tabs = append(sessions, session), append(tabs, tab)
	}
	scriptAgents(t, facts)
	oldConductors, oldFind := peerConductors, findCloseWorkspace
	peerConductors = func(context.Context) (map[string]string, error) { return nil, nil }
	ws := &waveobj.Workspace{OID: uuid.NewString(), TabIds: tabs, Meta: meta(sessions)}
	if err := wstore.DBInsert(context.Background(), ws); err != nil {
		t.Fatal(err)
	}
	findCloseWorkspace = func(context.Context, string) (string, error) { return ws.OID, nil }
	t.Cleanup(func() {
		peerConductors, findCloseWorkspace = oldConductors, oldFind
		wstore.DBDelete(context.Background(), waveobj.OType_Workspace, ws.OID)
	})
	return facts, sessions, ws.OID
}

func noMarks([]string) waveobj.MetaMapType { return waveobj.MetaMapType{} }

// listedMarks is each row's pin and later mark as another machine hears them.
func listedMarks(t *testing.T) map[string][2]int64 {
	t.Helper()
	rows, err := PeerAgents(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	out := map[string][2]int64{}
	for _, r := range rows {
		out[r.TabId] = [2]int64{r.PinnedTs, r.LaterTs}
	}
	return out
}

func TestPeerAgentsCarryPinsAndLaterMarks(t *testing.T) {
	markedAgents(t, 3, func(s []string) waveobj.MetaMapType {
		return waveobj.MetaMapType{
			waveobj.MetaKey_SessionPins:  map[string]any{s[0]: 11.0, "gone": 1.0},
			waveobj.MetaKey_SessionLater: map[string]any{s[0]: 12.0, s[1]: 13.0},
		}
	})
	got := listedMarks(t)
	want := map[string][2]int64{"tab-0": {11, 12}, "tab-1": {0, 13}, "tab-2": {0, 0}}
	if len(got) != len(want) {
		t.Fatalf("marks = %v", got)
	}
	for tab, w := range want {
		if got[tab] != w {
			t.Errorf("%s = %v, want %v", tab, got[tab], w)
		}
	}
}

func TestPeerActMarks(t *testing.T) {
	facts, _, wsId := markedAgents(t, 2, noMarks)
	act := func(tab, act string, ts int64) error {
		_, err := PeerAct(context.Background(), peer.ActRequest{Tab: tab, Act: act, Ts: ts})
		return err
	}
	for _, a := range []string{wshrpc.PeerAct_Pin, wshrpc.PeerAct_Later} {
		if err := act("tab-0", a, 77); err != nil {
			t.Fatalf("%s: %v", a, err)
		}
	}
	got := listedMarks(t)["tab-0"]
	if got[0] <= 77 || got[1] != 77 {
		t.Errorf("marks = %v, want a pin dated now and a later mark dated 77", got)
	}
	if err := act("tab-0", wshrpc.PeerAct_Later, 99); err != nil {
		t.Fatal(err)
	}
	if again := listedMarks(t)["tab-0"]; again != got {
		t.Errorf("marking it twice moved its time: %v, was %v", again, got)
	}
	for _, a := range []string{wshrpc.PeerAct_Unpin, wshrpc.PeerAct_Done} {
		// the second clear finds nothing and is no error
		for range 2 {
			if err := act("tab-0", a, 0); err != nil {
				t.Fatalf("%s: %v", a, err)
			}
		}
	}
	ws, err := wstore.DBGet[*waveobj.Workspace](context.Background(), wsId)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{waveobj.MetaKey_SessionPins, waveobj.MetaKey_SessionLater} {
		if v, held := ws.Meta[key]; held {
			t.Errorf("%s is still %v", key, v)
		}
	}

	facts.Tabs[1].Status.TranscriptPath = ""
	if err := act("tab-1", wshrpc.PeerAct_Pin, 0); err == nil || !strings.Contains(err.Error(), "no conversation") {
		t.Errorf("an agent with no transcript: %v", err)
	}
	facts.Runs = []*waveobj.Run{{OID: "w", TaskId: "t-1", Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:tab-0"}}}}}
	for _, a := range []string{wshrpc.PeerAct_Pin, wshrpc.PeerAct_Later} {
		if err := act("tab-0", a, 0); err == nil || !strings.Contains(err.Error(), "works for a run") {
			t.Errorf("%s on a run's worker: %v", a, err)
		}
	}
}

// the cap holds from afar as in the row menu here: counted over the agents that have a row, naming the oldest pin
func TestPeerPinCap(t *testing.T) {
	markedAgents(t, maxPins+1, func(s []string) waveobj.MetaMapType {
		pins := map[string]any{"gone": 1.0}
		for i, session := range s[:maxPins] {
			pins[session] = float64(100 - i)
		}
		return waveobj.MetaMapType{waveobj.MetaKey_SessionPins: pins}
	})
	pin := func(tab, act string) error {
		_, err := PeerAct(context.Background(), peer.ActRequest{Tab: tab, Act: act})
		return err
	}
	last := fmt.Sprintf("tab-%d", maxPins)
	oldest := fmt.Sprintf(`"agent %d"`, maxPins-1)
	if err := pin(last, wshrpc.PeerAct_Pin); err == nil || !strings.Contains(err.Error(), oldest) {
		t.Errorf("over the cap: %v, want it to name %s", err, oldest)
	}
	if err := pin("tab-0", wshrpc.PeerAct_Pin); err != nil {
		t.Errorf("one pinned already is refused: %v", err)
	}
	if err := pin("tab-0", wshrpc.PeerAct_Unpin); err != nil {
		t.Fatal(err)
	}
	if err := pin(last, wshrpc.PeerAct_Pin); err != nil {
		t.Errorf("under the cap again: %v", err)
	}
}
