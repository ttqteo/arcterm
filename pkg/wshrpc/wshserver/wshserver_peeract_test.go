// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// usePeerActs records the closes and renames instead of making them.
func usePeerActs(t *testing.T) (closed *[]string, metas *[]wshrpc.CommandSetMetaData) {
	t.Helper()
	closed, metas = &[]string{}, &[]wshrpc.CommandSetMetaData{}
	oldClose, oldMeta, oldFind := peerCloseTab, peerSetMeta, findCloseWorkspace
	peerCloseTab = func(_ context.Context, ws, tab string) error { *closed = append(*closed, ws+"/"+tab); return nil }
	peerSetMeta = func(_ context.Context, d wshrpc.CommandSetMetaData) error { *metas = append(*metas, d); return nil }
	findCloseWorkspace = func(context.Context, string) (string, error) { return "w1", nil }
	t.Cleanup(func() { peerCloseTab, peerSetMeta, findCloseWorkspace = oldClose, oldMeta, oldFind })
	return closed, metas
}

func TestPeerActRename(t *testing.T) {
	scriptAgents(t, threeAgents())
	_, metas := usePeerActs(t)
	for _, name := range []string{"  My scout ", ""} {
		if _, err := PeerAct(context.Background(), peer.ActRequest{Tab: agentsTabC, Act: wshrpc.PeerAct_Rename, Name: name}); err != nil {
			t.Fatal(err)
		}
	}
	if len(*metas) != 2 || (*metas)[0].ORef != waveobj.MakeORef(waveobj.OType_Tab, agentsTabC) {
		t.Fatalf("writes = %+v", *metas)
	}
	if got := (*metas)[0].Meta[waveobj.MetaKey_SessionLabel]; got != "My scout" {
		t.Errorf("label = %v", got)
	}
	if got, ok := (*metas)[1].Meta[waveobj.MetaKey_SessionLabel]; !ok || got != nil {
		t.Errorf("an empty name writes %v, want the label taken off", got)
	}
	if _, err := PeerAct(context.Background(), peer.ActRequest{Tab: agentsTabC, Act: wshrpc.PeerAct_Rename, Name: strings.Repeat("x", maxPeerName+1)}); err == nil {
		t.Error("an endless name was taken")
	}
}

func TestPeerActClose(t *testing.T) {
	facts := threeAgents()
	lead := &waveobj.Run{OID: "run-1", DagORef: "dag:1", Status: jarvis.RunStatus_Executing,
		Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + agentsTabA}}}}
	facts.Runs = []*waveobj.Run{lead}
	scriptAgents(t, facts)
	closed, _ := usePeerActs(t)
	act := func(tab string) error {
		_, err := PeerAct(context.Background(), peer.ActRequest{Tab: tab, Act: wshrpc.PeerAct_Close})
		return err
	}
	if err := act(agentsTabA); err == nil || !strings.Contains(err.Error(), "not over") {
		t.Errorf("a running run's lead: %v", err)
	}
	if len(*closed) != 0 {
		t.Fatalf("closed %v", *closed)
	}
	if err := act(agentsTabB); err != nil {
		t.Error(err)
	}
	lead.Status = jarvis.RunStatus_Done
	if err := act(agentsTabA); err != nil {
		t.Error(err)
	}
	if want := "w1/" + agentsTabB + " w1/" + agentsTabA; strings.Join(*closed, " ") != want {
		t.Errorf("closed %v, want %s", *closed, want)
	}
	call := &wakeCall{done: make(chan struct{})}
	wakeMu.Lock()
	wakeCalls[agentsBlockC] = call
	wakeMu.Unlock()
	t.Cleanup(func() { wakeMu.Lock(); delete(wakeCalls, agentsBlockC); wakeMu.Unlock() })
	if err := act(agentsTabC); err == nil {
		t.Error("closed an agent while it wakes")
	}
}

func TestPeerActRefusals(t *testing.T) {
	scriptAgents(t, threeAgents())
	usePeerActs(t)
	// its process runs: one that exited would be woken
	oldExited := controllerExited
	controllerExited = func(string) (bool, int) { return false, 0 }
	t.Cleanup(func() { controllerExited = oldExited })
	for act, want := range map[string]string{
		wshrpc.PeerAct_Sleep: "not idle",
		wshrpc.PeerAct_Wake:  "not asleep",
		"explode":            "does not know",
	} {
		_, err := PeerAct(context.Background(), peer.ActRequest{Tab: agentsTabA, Act: act})
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v, want %q", act, err, want)
		}
	}
}
