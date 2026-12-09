// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"fmt"
	"reflect"
	"slices"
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
func orphanTab(t testing.TB, tabMeta, blockMeta waveobj.MetaMapType) (tabId, blockId string) {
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

// orphanWorkersByTabWalk is gatherOrphanWorkers as it was before the index: every tab, then the first block of every
// tab, then a row for each block that carries the mark. It is kept here as the reference the indexed gather must agree
// with, and as the "old" side of the benchmark.
func orphanWorkersByTabWalk(ctx context.Context) ([]OrphanWorker, error) {
	tabs, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Tab](ctx, waveobj.OType_Tab)
	if err != nil {
		return nil, fmt.Errorf("loading tabs: %w", err)
	}
	blockIds := make([]string, 0, len(tabs))
	for _, tab := range tabs {
		if len(tab.BlockIds) > 0 {
			blockIds = append(blockIds, tab.BlockIds[0])
		}
	}
	blocks, err := wstore.DBGetObjsShared[*waveobj.Block](ctx, blockIds)
	if err != nil {
		return nil, fmt.Errorf("loading the agent blocks: %w", err)
	}
	var out []OrphanWorker
	for _, tab := range tabs {
		if len(tab.BlockIds) == 0 {
			continue
		}
		block := blocks[tab.BlockIds[0]]
		if block == nil {
			continue
		}
		since := metaMillis(block.Meta, waveobj.MetaKey_AgentOrphanTs)
		if since <= 0 {
			continue
		}
		name := strings.TrimSpace(tab.Meta.GetString(waveobj.MetaKey_SessionLabel, ""))
		if name == "" {
			name = tab.Name
		}
		out = append(out, OrphanWorker{
			TabId:       tab.OID,
			Name:        name,
			Line:        strings.TrimSpace(block.Meta.GetString(waveobj.MetaKey_AgentOrphanLine, "")),
			Since:       since,
			ProjectPath: MainCheckoutCached(block.Meta.GetString(waveobj.MetaKey_CmdCwd, "")),
		})
	}
	return out, nil
}

// plainTabs stores n tabs that hold one unmarked agent block each: the bulk of a real store (1,666 tabs on the
// person's), none of which can make a row.
func plainTabs(t testing.TB, n int) {
	t.Helper()
	for range n {
		orphanTab(t, nil, waveobj.MetaMapType{"cmd": "claude", waveobj.MetaKey_CmdCwd: "/work/plain"})
	}
}

// sortedByTab is rows in tab order, so two derivations that walk the store differently can be compared
func sortedByTab(rows []OrphanWorker) []OrphanWorker {
	out := slices.Clone(rows)
	slices.SortFunc(out, func(a, b OrphanWorker) int { return strings.Compare(a.TabId, b.TabId) })
	return out
}

// The indexed gather finds the rows the tab walk found, on a store with all the shapes a block can have: an orphan that is
// its tab's first block and one that is not, a block whose tab is gone, a tab with no blocks, a cleared mark, a zero
// mark, and plain tabs by the hundred. BuildAttention sorts the rows (by when they began waiting, the key breaking a
// tie, and the key holds the tab id, so no two rows tie), so the order the gather returns them in does not reach the
// list: the test compares the items too.
func TestOrphanWorkersMatchTheTabWalk(t *testing.T) {
	ctx := context.Background()
	workDir := t.TempDir()
	labelled, labelledBlock := orphanTab(t,
		waveobj.MetaMapType{"session:label": "verify-notes"},
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(4242), waveobj.MetaKey_AgentOrphanLine: "  answer line ", waveobj.MetaKey_CmdCwd: workDir})
	unlabelled, _ := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(77)})
	newer, _ := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: float64(9000), waveobj.MetaKey_AgentOrphanLine: "later"})
	cleared, clearedBlock := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(5), waveobj.MetaKey_AgentOrphanLine: "gone"})
	orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(0), waveobj.MetaKey_AgentOrphanLine: "stale"}) // a zero mark
	closed, _ := orphanTab(t, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(31)})

	insert := func(objs ...waveobj.WaveObj) {
		t.Helper()
		for _, o := range objs {
			if err := wstore.DBInsert(ctx, o); err != nil {
				t.Fatalf("insert %T: %v", o, err)
			}
			t.Cleanup(func() { _ = wstore.DBDelete(ctx, o.GetOType(), waveobj.GetOID(o)) })
		}
	}
	// a marked block that is the second block of its tab: the tab's agent block (the first) is plain, so no row
	secondTab, secondFirst, secondMarked := uuid.NewString(), uuid.NewString(), uuid.NewString()
	insert(
		&waveobj.Tab{OID: secondTab, Name: "second", BlockIds: []string{secondFirst, secondMarked}},
		&waveobj.Block{OID: secondFirst, ParentORef: "tab:" + secondTab, Meta: waveobj.MetaMapType{"cmd": "claude"}},
		&waveobj.Block{OID: secondMarked, ParentORef: "tab:" + secondTab, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(88)}},
	)
	// a marked block whose tab lists no block, and one whose tab was never stored
	emptyTab := uuid.NewString()
	insert(
		&waveobj.Tab{OID: emptyTab, Name: "empty"},
		&waveobj.Block{OID: uuid.NewString(), ParentORef: "tab:" + emptyTab, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(99)}},
		&waveobj.Block{OID: uuid.NewString(), ParentORef: "tab:" + uuid.NewString(), Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(100)}},
	)
	// Acknowledge cleared one mark; closing the tab removed another's tab but left its block
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, clearedBlock),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: nil, waveobj.MetaKey_AgentOrphanLine: nil}, false); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBDelete(ctx, waveobj.OType_Tab, closed); err != nil {
		t.Fatal(err)
	}
	plainTabs(t, 60)

	check := func(stage string, want ...string) {
		t.Helper()
		old, err := orphanWorkersByTabWalk(ctx)
		if err != nil {
			t.Fatalf("%s: tab walk: %v", stage, err)
		}
		got, err := gatherOrphanWorkers(ctx)
		if err != nil {
			t.Fatalf("%s: gather: %v", stage, err)
		}
		if !reflect.DeepEqual(sortedByTab(old), sortedByTab(got)) {
			t.Fatalf("%s: the gather differs from the tab walk:\nwalk   %+v\ngather %+v", stage, sortedByTab(old), sortedByTab(got))
		}
		var ids []string
		for _, r := range got {
			ids = append(ids, r.TabId)
		}
		slices.Sort(ids)
		wantIds := slices.Clone(want)
		slices.Sort(wantIds)
		if !slices.Equal(ids, wantIds) {
			t.Fatalf("%s: rows for tabs %v, want %v (the other shapes make none)", stage, ids, wantIds)
		}
		items := func(rows []OrphanWorker) []wshrpc.AttentionItem {
			return BuildAttention(AttentionInput{OrphanWorkers: rows})
		}
		if !reflect.DeepEqual(items(old), items(got)) {
			t.Fatalf("%s: the attention items differ:\nwalk   %+v\ngather %+v", stage, items(old), items(got))
		}
	}
	check("all shapes", labelled, unlabelled, newer)
	rows, err := gatherOrphanWorkers(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		switch r.TabId {
		case labelled:
			if r.Name != "verify-notes" || r.Line != "answer line" || r.Since != 4242 || r.ProjectPath != workDir {
				t.Errorf("labelled row = %+v, want its label, the trimmed line, 4242 and %s", r, workDir)
			}
		case newer:
			if r.Since != 9000 {
				t.Errorf("a float mark (what the store hands back) read as %d, want 9000", r.Since)
			}
		}
	}

	// a mark set and one cleared since the last read are both followed, though the blocks were read (and shared) before
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, labelledBlock),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: nil, waveobj.MetaKey_AgentOrphanLine: nil}, false); err != nil {
		t.Fatal(err)
	}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, clearedBlock),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(6)}, false); err != nil {
		t.Fatal(err)
	}
	check("after a clear and a mark", unlabelled, newer, cleared)

	// the cost does not follow the number of tabs: four hundred more plain tabs add no allocation to a gather that goes
	// to the marked blocks, where the tab walk allocated for every tab and every first block
	allocs := func() float64 {
		return testing.AllocsPerRun(5, func() {
			if _, err := gatherOrphanWorkers(ctx); err != nil {
				t.Fatal(err)
			}
		})
	}
	few := allocs()
	plainTabs(t, 400)
	many := allocs()
	if many > few+25 {
		t.Errorf("a gather allocated %.0f times with 60 plain tabs and %.0f with 460: its cost follows the tabs", few, many)
	}
}

// Before and after for the attention gather: the profile charged the tab walk 7.5 GB, on 1,666 tabs and 3 orphans.
func BenchmarkGatherOrphanWorkers(b *testing.B) {
	ctx := context.Background()
	plainTabs(b, 1700)
	for i := range 3 {
		orphanTab(b, nil, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(1000 + i), waveobj.MetaKey_AgentOrphanLine: "answer"})
	}
	for _, c := range []struct {
		name string
		read func(context.Context) ([]OrphanWorker, error)
	}{{"old", orphanWorkersByTabWalk}, {"new", gatherOrphanWorkers}} {
		b.Run(c.name, func(b *testing.B) {
			if rows, err := c.read(ctx); err != nil || len(rows) != 3 { // a poll finds the shared reads warm
				b.Fatalf("want 3 rows, got %d %v", len(rows), err)
			}
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if _, err := c.read(ctx); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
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
