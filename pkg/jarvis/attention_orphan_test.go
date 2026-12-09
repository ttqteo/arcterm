// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestWorkerOrphanItemIsBuiltFromTheOrphansMarks(t *testing.T) {
	items := BuildAttention(AttentionInput{OrphanWorkers: []OrphanWorker{
		{TabId: "0123456789-tab", Name: "release notes", Line: "The notes are in docs/notes.md", Since: 700, ProjectPath: "/work/arcterm"},
	}})
	want := wshrpc.AttentionItem{
		Kind: AttentionWorkerOrphan,
		Key:  "worker-orphan:0123456789-tab",
		// the text names the worker; the source is its short tab id, so a row drawing both draws the name once
		Source:       "Worker 01234567",
		Text:         "release notes: its parent ended. The notes are in docs/notes.md",
		Action:       "Acknowledge",
		ORef:         "tab:0123456789-tab",
		WaitingSince: 700,
		// the project filter scopes it by this folder once its tab has left the roster
		ProjectPath: "/work/arcterm",
	}
	if len(items) != 1 || !reflect.DeepEqual(items[0], want) {
		t.Fatalf("got %+v\nwant [%+v]", items, want)
	}
}

// The title is the one line the Brief's one-item Waiting strip draws, so it names the worker; Source is the worker's
// short tab id, never the name again. A worker with no name falls back to a title that names nobody; one with no answer
// line leaves no colon or stray space hanging.
func TestWorkerOrphanItemTextNamesTheWorker(t *testing.T) {
	cases := []struct {
		name, line, want string
	}{
		{"scout", "found it", "scout: its parent ended. found it"},
		{"scout", "", "scout: its parent ended."},
		{"", "found it", "Its parent ended: found it"},
		{"", "", "Its parent ended"},
	}
	for _, c := range cases {
		items := BuildAttention(AttentionInput{OrphanWorkers: []OrphanWorker{{TabId: "tab-1", Name: c.name, Line: c.line, Since: 5}}})
		if len(items) != 1 || items[0].Text != c.want || items[0].Source != "Worker tab-1" {
			t.Errorf("name %q line %q: got %+v, want text %q and source %q", c.name, c.line, items, c.want, "Worker tab-1")
		}
		if c.name != "" && strings.Contains(items[0].Source, c.name) {
			t.Errorf("name %q: source %q repeats the name the text already holds", c.name, items[0].Source)
		}
	}
}

// oldest first, the key breaking a tie; after the questions agents are blocked on, before the reminders nobody asked for
func TestWorkerOrphanItemOrder(t *testing.T) {
	in := AttentionInput{
		OrphanWorkers: []OrphanWorker{
			{TabId: "b-tab", Name: "b", Since: 300},
			{TabId: "c-tab", Name: "c", Since: 100},
			{TabId: "a-tab", Name: "a", Since: 300},
		},
		PendingAsks:   map[string]agentask.PendingAsk{"block:x": {AskId: "1", Ts: 900}},
		AskWorker:     map[string]string{"block:x": "asker"},
		AskWorkerORef: map[string]string{"block:x": "tab:x"},
		BugReports:    &wshrpc.BugReportStatus{Waiting: 1, RepoPath: "/arc"},
	}
	var got []string
	for _, it := range BuildAttention(in) {
		got = append(got, it.Key)
	}
	want := []string{"ask:block:x", "worker-orphan:c-tab", "worker-orphan:a-tab", "worker-orphan:b-tab", "bug-reports"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("order %v, want %v", got, want)
	}
}

// orphanTab stores a tab holding one block with the given meta, and removes both when the test ends. The tab names no
// parent: the item is derived from the block's marks alone.
func orphanTab(t *testing.T, tabMeta, blockMeta waveobj.MetaMapType) (tabId, blockId string) {
	t.Helper()
	ctx := context.Background()
	tabId, blockId = uuid.NewString(), uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, Name: "tab " + tabId[:4], BlockIds: []string{blockId}, Meta: tabMeta}); err != nil {
		t.Fatalf("insert tab: %v", err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blockId, ParentORef: "tab:" + tabId, Meta: blockMeta}); err != nil {
		t.Fatalf("insert block: %v", err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Block, blockId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabId)
	})
	return tabId, blockId
}

func orphanItems(t *testing.T) map[string]wshrpc.AttentionItem {
	t.Helper()
	items, err := GatherAttentionFromLedger(context.Background(), nil, map[string][]*waveobj.Run{})
	if err != nil {
		t.Fatalf("gather attention: %v", err)
	}
	out := map[string]wshrpc.AttentionItem{}
	for _, it := range items {
		if it.Kind == AttentionWorkerOrphan {
			out[it.ORef] = it
		}
	}
	return out
}

// the gather reads the marks off the agent block of each tab: named by the tab's label, else its name, gone once the
// marks are cleared (the person's Acknowledge) or the tab is closed, and a block with no mark makes none
func TestWorkerOrphanItemIsGatheredFromTheAgentBlocksMarks(t *testing.T) {
	ctx := context.Background()
	// a folder in no repository is its own project folder (MainCheckout)
	workDir := t.TempDir()
	labelled, labelledBlock := orphanTab(t,
		waveobj.MetaMapType{"session:label": "verify-notes"},
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(4242), waveobj.MetaKey_AgentOrphanLine: "answer line", waveobj.MetaKey_CmdCwd: workDir})
	unlabelled, _ := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(77)})
	clean, _ := orphanTab(t, nil, waveobj.MetaMapType{"cmd": "claude"})
	zero, _ := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(0), waveobj.MetaKey_AgentOrphanLine: "stale"})

	got := orphanItems(t)
	if len(got) != 2 {
		t.Fatalf("items %+v, want the two orphans only", got)
	}
	a := got["tab:"+labelled]
	if a.Key != "worker-orphan:"+labelled || a.Source != "Worker "+labelled[:8] || a.Text != "verify-notes: its parent ended. answer line" ||
		a.Action != "Acknowledge" || a.WaitingSince != 4242 || a.ProjectPath != workDir {
		t.Errorf("labelled orphan = %+v, want its project folder %s", a, workDir)
	}
	name := "tab " + unlabelled[:4]
	if b := got["tab:"+unlabelled]; b.Source != "Worker "+unlabelled[:8] || b.Text != name+": its parent ended." || b.WaitingSince != 77 || b.ProjectPath != "" {
		t.Errorf("unlabelled orphan = %+v, want the tab's name in the text, its short tab as the source, no line and no folder", b)
	}
	for _, id := range []string{clean, zero} {
		if _, ok := got["tab:"+id]; ok {
			t.Errorf("tab %s makes an item with no orphan mark set", id)
		}
	}

	// Acknowledge clears both marks: the item leaves on the next read, though the block was read (and cached) before
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, labelledBlock),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: nil, waveobj.MetaKey_AgentOrphanLine: nil}, false); err != nil {
		t.Fatal(err)
	}
	got = orphanItems(t)
	if _, ok := got["tab:"+labelled]; ok || len(got) != 1 {
		t.Fatalf("after the marks were cleared: %+v, want the unlabelled orphan only", got)
	}

	// the tab closed: nothing is left to open
	if err := wstore.DBDelete(ctx, waveobj.OType_Tab, unlabelled); err != nil {
		t.Fatal(err)
	}
	if got = orphanItems(t); len(got) != 0 {
		t.Fatalf("after the tab closed: %+v, want none", got)
	}
}
