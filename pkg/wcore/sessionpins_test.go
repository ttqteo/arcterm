// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"errors"
	"maps"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestSessionIdOfTranscript(t *testing.T) {
	cases := map[string]string{
		"":                                      "",
		"/Users/a/.claude/projects/p/abc.jsonl": "abc",
		`C:\Users\a\.claude\projects\p\abc.jsonl`: "abc",
		"abc": "abc",
	}
	for in, want := range cases {
		if got := SessionIdOfTranscript(in); got != want {
			t.Errorf("SessionIdOfTranscript(%q) = %q, want %q", in, got, want)
		}
	}
}

func transcriptOf(session string) string { return "/home/x/.claude/projects/p/" + session + ".jsonl" }

// stubLiveSessions makes the stored blocks run exactly these sessions, or fail to be read when err is set.
func stubLiveSessions(t *testing.T, err error, sessions ...string) {
	t.Helper()
	old := liveTranscriptPaths
	t.Cleanup(func() { liveTranscriptPaths = old })
	liveTranscriptPaths = func(context.Context) ([]string, error) {
		paths := []string{}
		for _, s := range sessions {
			paths = append(paths, transcriptOf(s))
		}
		return paths, err
	}
}

func TestSettleSessionPins(t *testing.T) {
	ctx := context.Background()
	pinsOf := func(meta waveobj.MetaMapType) map[string]any {
		p, _ := meta[waveobj.MetaKey_SessionPins].(map[string]any)
		return p
	}
	settle := func(meta waveobj.MetaMapType, closing string) bool {
		drop := endedSessionPins(ctx, meta, closing)
		if len(drop) > 0 {
			dropSessionPins(meta, drop)
		}
		return len(drop) > 0
	}

	stubLiveSessions(t, nil, "closing", "kept")
	meta := waveobj.MetaMapType{waveobj.MetaKey_SessionPins: map[string]any{"closing": 1.0, "kept": 2.0, "dormant": 3.0}}
	if !settle(meta, "closing") {
		t.Fatal("want the closing and the dormant pins dropped")
	}
	if got := pinsOf(meta); !maps.Equal(got, map[string]any{"kept": 2.0}) {
		t.Fatalf("pins = %v, want only kept's: a sleeping agent keeps its block, so its pin", got)
	}
	if settle(meta, "not-pinned") {
		t.Fatal("closing a session that is not pinned, with no dormant pin, changes nothing")
	}
	if !settle(meta, "kept") || meta[waveobj.MetaKey_SessionPins] != nil {
		t.Fatalf("the last pin dropped clears the key, as the app writes it: %v", meta)
	}
	if settle(waveobj.MetaMapType{}, "a") {
		t.Fatal("no pins at all changes nothing")
	}

	// blocks that cannot be read: only the closing session's pin goes, never a pin that may still be live
	stubLiveSessions(t, errors.New("db gone"))
	meta = waveobj.MetaMapType{waveobj.MetaKey_SessionPins: map[string]any{"closing": 1.0, "maybe": 2.0}}
	if !settle(meta, "closing") || !maps.Equal(pinsOf(meta), map[string]any{"maybe": 2.0}) {
		t.Fatalf("pins = %v, want only maybe's", pinsOf(meta))
	}
}

// pinnedTab stores a workspace with a kept tab, running the agent of session kept, and a tab of the agent blocks named
// by their session ids (a "" id is a plain terminal), and pins the sessions in pins.
func pinnedTab(t *testing.T, kept string, sessions []string, pins map[string]any) (wsId, tabId string, blockIds []string) {
	t.Helper()
	ctx := context.Background()
	wsId, tabId, keptId := uuid.NewString(), uuid.NewString(), uuid.NewString()
	insertBlock := func(parentTab, session string) string {
		meta := waveobj.MetaMapType{}
		if session != "" {
			meta[waveobj.MetaKey_AgentTranscriptPath] = transcriptOf(session)
		}
		b := &waveobj.Block{OID: uuid.NewString(), ParentORef: waveobj.MakeORef(waveobj.OType_Tab, parentTab).String(), Meta: meta}
		if err := wstore.DBInsert(ctx, b); err != nil {
			t.Fatal(err)
		}
		return b.OID
	}
	keptBlock := insertBlock(keptId, kept)
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: keptId, BlockIds: []string{keptBlock}, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	for _, s := range sessions {
		blockIds = append(blockIds, insertBlock(tabId, s))
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, BlockIds: blockIds, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	ws := &waveobj.Workspace{OID: wsId, TabIds: []string{keptId, tabId}, ActiveTabId: keptId,
		Meta: waveobj.MetaMapType{waveobj.MetaKey_SessionPins: pins}}
	if err := wstore.DBInsert(ctx, ws); err != nil {
		t.Fatal(err)
	}
	return wsId, tabId, blockIds
}

func storedPins(t *testing.T, wsId string) map[string]any {
	t.Helper()
	ws, err := wstore.DBGet[*waveobj.Workspace](context.Background(), wsId)
	if err != nil || ws == nil {
		t.Fatalf("reading workspace %s: %v", wsId, err)
	}
	pins, _ := ws.Meta[waveobj.MetaKey_SessionPins].(map[string]any)
	return pins
}

// closing an agent's tab drops its pin and a dormant one, and keeps the pin of an agent still in the store
func TestDeleteTabUnpinsItsAgent(t *testing.T) {
	stubTabUpdates(t)
	closed, kept, dormant := uuid.NewString(), uuid.NewString(), uuid.NewString()
	wsId, tabId, _ := pinnedTab(t, kept, []string{closed, ""}, map[string]any{closed: 1.0, kept: 2.0, dormant: 3.0})

	if _, err := DeleteTab(context.Background(), wsId, tabId, false); err != nil {
		t.Fatal(err)
	}
	if got := storedPins(t, wsId); !maps.Equal(got, map[string]any{kept: 2.0}) {
		t.Fatalf("pins = %v, want only the kept agent's", got)
	}
}

// closing the agent block alone (its ×, a dock terminal staying) drops its pin too, and the app hears of it
func TestDeleteBlockUnpinsItsAgent(t *testing.T) {
	ctx := waveobj.ContextWithUpdates(context.Background())
	closed, kept := uuid.NewString(), uuid.NewString()
	wsId, _, blockIds := pinnedTab(t, kept, []string{closed, ""}, map[string]any{closed: 1.0, kept: 2.0})

	if err := DeleteBlock(ctx, blockIds[0], true); err != nil {
		t.Fatal(err)
	}
	if got := storedPins(t, wsId); !maps.Equal(got, map[string]any{kept: 2.0}) {
		t.Fatalf("pins = %v, want only the kept agent's", got)
	}
	if !updated(waveobj.ContextGetUpdatesRtn(ctx), waveobj.UpdateType_Update, waveobj.OType_Workspace, wsId) {
		t.Fatal("the workspace's new pins must reach the app")
	}
}

// the last block of a tab takes the tab with it (DeleteBlock's recursive close): the pin still goes
func TestDeleteLastBlockUnpinsItsAgent(t *testing.T) {
	stubTabUpdates(t)
	closed, kept := uuid.NewString(), uuid.NewString()
	wsId, _, blockIds := pinnedTab(t, kept, []string{closed}, map[string]any{closed: 1.0, kept: 2.0})

	if err := DeleteBlock(context.Background(), blockIds[0], true); err != nil {
		t.Fatal(err)
	}
	if got := storedPins(t, wsId); !maps.Equal(got, map[string]any{kept: 2.0}) {
		t.Fatalf("pins = %v, want only the kept agent's", got)
	}
}

// closing a plain terminal leaves the pins alone, dormant ones included: only an agent's close settles them
func TestDeleteTerminalKeepsPins(t *testing.T) {
	stubTabUpdates(t)
	kept, dormant := uuid.NewString(), uuid.NewString()
	wsId, tabId, _ := pinnedTab(t, kept, []string{""}, map[string]any{kept: 2.0, dormant: 3.0})

	if _, err := DeleteTab(context.Background(), wsId, tabId, false); err != nil {
		t.Fatal(err)
	}
	if got := storedPins(t, wsId); !maps.Equal(got, map[string]any{kept: 2.0, dormant: 3.0}) {
		t.Fatalf("pins = %v, want them untouched", got)
	}
}
