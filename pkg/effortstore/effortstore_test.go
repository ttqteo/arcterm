// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package effortstore

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wavevault"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func useTempRoot(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	t.Cleanup(UseRootForTest(root))
	return root
}

func effortFile(root, oid string) string {
	return filepath.Join(root, wavevault.EffortsDir, oid+".json")
}

func mustCreate(t *testing.T, e *waveobj.Effort) *waveobj.Effort {
	t.Helper()
	if err := Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e
}

func TestCreateGetRoundTrip(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "Scenario gate clearance", Ticket: "SIEM-1662",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "pending"}, {Label: "Phase 2", Status: "done"}},
		Meta:   waveobj.MetaMapType{"k": "v"}})
	if _, err := os.Stat(effortFile(root, e.OID)); err != nil {
		t.Fatalf("effort file not written: %v", err)
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Title != "Scenario gate clearance" || got.Ticket != "SIEM-1662" || len(got.Chunks) != 2 || got.Meta["k"] != "v" {
		t.Fatalf("round-trip mismatch: %+v", got)
	}
	b, err := os.ReadFile(effortFile(root, e.OID))
	if err != nil {
		t.Fatal(err)
	}
	want, _ := wavevault.MarshalEffort(got)
	if !bytes.Equal(b, want) {
		t.Fatalf("file is not MarshalEffort output:\n%s", b)
	}
}

func TestCreateDefaults(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "t", Version: 7})
	if e.OID == "" || e.Status != "active" || e.Version != 1 || e.CreatedTs == 0 || e.UpdatedTs != e.CreatedTs {
		t.Fatalf("defaults not set: %+v", e)
	}
	kept := mustCreate(t, &waveobj.Effort{OID: "fixed-oid", Title: "t", Status: "paused"})
	if kept.OID != "fixed-oid" || kept.Status != "paused" {
		t.Fatalf("given oid/status overwritten: %+v", kept)
	}
	if err := Create(context.Background(), &waveobj.Effort{OID: "fixed-oid", Title: "dup"}); err == nil {
		t.Fatal("creating an existing oid succeeded")
	}
}

func TestUpdateBumpsVersionAndTs(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "before"})
	time.Sleep(2 * time.Millisecond)
	if err := Update(context.Background(), e.OID, func(x *waveobj.Effort) error {
		x.Title = "after"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Title != "after" || got.Version != 2 || got.UpdatedTs <= e.UpdatedTs || got.CreatedTs != e.CreatedTs {
		t.Fatalf("update not applied: %+v (created %+v)", got, e)
	}
}

// a pin is a view preference: it is written (Version moves, so sync carries it) but is not work on the
// effort, so UpdatedTs stays where the last real change left it
func TestUpdateKeepTsBumpsVersionKeepsUpdatedTs(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "pin me"})
	time.Sleep(2 * time.Millisecond)
	if err := UpdateKeepTs(context.Background(), e.OID, func(x *waveobj.Effort) error {
		x.PinnedTs = 1234
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if got.PinnedTs != 1234 || got.Version != 2 || got.UpdatedTs != e.UpdatedTs {
		t.Fatalf("keep-ts update: got %+v, want PinnedTs 1234, Version 2, UpdatedTs %d", got, e.UpdatedTs)
	}
}

func TestUpdateFnErrorLeavesFileUntouched(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "keep"})
	before, err := os.ReadFile(effortFile(root, e.OID))
	if err != nil {
		t.Fatal(err)
	}
	boom := errors.New("boom")
	err = Update(context.Background(), e.OID, func(x *waveobj.Effort) error {
		x.Title = "changed"
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("want fn error, got %v", err)
	}
	after, err := os.ReadFile(effortFile(root, e.OID))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatalf("file changed after fn error:\n%s", after)
	}
	got, _ := Get(context.Background(), e.OID)
	if got.Title != "keep" {
		t.Fatalf("cache changed after fn error: %+v", got)
	}
}

func TestUpdateMissingIsNotFound(t *testing.T) {
	useTempRoot(t)
	err := Update(context.Background(), "nope", func(*waveobj.Effort) error { return nil })
	if !errors.Is(err, wstore.ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
	if _, err := Get(context.Background(), "nope"); !errors.Is(err, wstore.ErrNotFound) || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("want not-found error, got %v", err)
	}
}

func TestGetAllSortedByUpdatedDesc(t *testing.T) {
	useTempRoot(t)
	old := mustCreate(t, &waveobj.Effort{Title: "older"})
	time.Sleep(2 * time.Millisecond)
	mid := mustCreate(t, &waveobj.Effort{Title: "mid"})
	time.Sleep(2 * time.Millisecond)
	if err := Update(context.Background(), old.OID, func(*waveobj.Effort) error { return nil }); err != nil {
		t.Fatal(err)
	}
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 || all[0].OID != old.OID || all[1].OID != mid.OID {
		t.Fatalf("want newest-updated first, got %+v", all)
	}
}

func TestGetAllWithGlobCharsInVaultPath(t *testing.T) {
	root := filepath.Join(t.TempDir(), "vault [work]")
	t.Cleanup(UseRootForTest(root))
	e := mustCreate(t, &waveobj.Effort{Title: "listed"})
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].OID != e.OID {
		t.Fatalf("want the one effort, got %+v", all)
	}
}

func TestGetAllEmptyVault(t *testing.T) {
	useTempRoot(t)
	all, err := GetAll(context.Background())
	if err != nil || len(all) != 0 {
		t.Fatalf("want empty list, got %v %v", all, err)
	}
}

func TestGetAllRereadsChangedFile(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "first"})
	if _, err := GetAll(context.Background()); err != nil { // warm the cache
		t.Fatal(err)
	}
	e.Title = "edited by hand"
	b, _ := wavevault.MarshalEffort(e)
	path := effortFile(root, e.OID)
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.Now().Add(time.Hour)
	if err := os.Chtimes(path, later, later); err != nil {
		t.Fatal(err)
	}
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].Title != "edited by hand" {
		t.Fatalf("changed file not re-read: %+v", all)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if all, _ := GetAll(context.Background()); len(all) != 0 {
		t.Fatalf("removed file still listed: %+v", all)
	}
}

func TestGetAllSkipsMalformed(t *testing.T) {
	root := useTempRoot(t)
	good := mustCreate(t, &waveobj.Effort{Title: "good"})
	bad := effortFile(root, "broken")
	if err := os.WriteFile(bad, []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].OID != good.OID {
		t.Fatalf("want only the good effort, got %+v", all)
	}
	_, err = Get(context.Background(), "broken")
	if err == nil || !strings.Contains(err.Error(), "broken.json") {
		t.Fatalf("want an error naming the file, got %v", err)
	}
}

func TestGetReturnsIndependentCopy(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "orig",
		Chunks: []waveobj.EffortChunk{{Label: "a", Notes: []waveobj.EffortNote{{Ts: 1, Text: "n"}},
			WorkRefs: []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:x"}}}},
		Notes:  []waveobj.EffortNote{{Ts: 1, Text: "n"}},
		Events: []waveobj.EffortEvent{{Ts: 1, Kind: "effort-created"}},
		Meta:   waveobj.MetaMapType{"nested": map[string]any{"k": "v"}, "list": []any{"x"}}})
	mutate := func(x *waveobj.Effort) {
		x.Title = "mutated"
		x.Chunks[0].Label = "mutated"
		x.Chunks[0].Notes[0].Text = "mutated"
		x.Chunks[0].WorkRefs[0].ORef = "mutated"
		x.Notes[0].Text = "mutated"
		x.Events[0].Kind = "mutated"
		x.Meta["nested"].(map[string]any)["k"] = "mutated"
		x.Meta["list"].([]any)[0] = "mutated"
		x.Meta["added"] = true
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	mutate(got)
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	mutate(all[0])
	for _, read := range []func() (*waveobj.Effort, error){
		func() (*waveobj.Effort, error) { return Get(context.Background(), e.OID) },
		func() (*waveobj.Effort, error) {
			all, err := GetAll(context.Background())
			if err != nil {
				return nil, err
			}
			return all[0], nil
		},
	} {
		x, err := read()
		if err != nil {
			t.Fatal(err)
		}
		if x.Title != "orig" || x.Chunks[0].Label != "a" || x.Chunks[0].Notes[0].Text != "n" ||
			x.Chunks[0].WorkRefs[0].ORef != "run:x" || x.Notes[0].Text != "n" || x.Events[0].Kind != "effort-created" ||
			x.Meta["nested"].(map[string]any)["k"] != "v" || x.Meta["list"].([]any)[0] != "x" || x.Meta.HasKey("added") {
			t.Fatalf("cache corrupted by a caller's mutation: %+v", x)
		}
	}
}

// the conductor record is a pointer with three slices: a caller's change to a copy must reach neither the cache nor
// the next read
func TestConductorIsDeepCopied(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "auto", Conductor: &waveobj.EffortConductor{
		Tab: "t1", Goal: "g", Pending: []string{"initiative: one"}, DueTold: []string{"a|2026-12-01"}, Planned: []string{"a", "b"}}})
	mutate := func(x *waveobj.Effort) {
		x.Conductor.Tab = "mutated"
		x.Conductor.Pending[0] = "mutated"
		x.Conductor.DueTold[0] = "mutated"
		x.Conductor.Planned[0] = "mutated"
		x.Conductor.Pending = append(x.Conductor.Pending, "added")
		x.Conductor.Planned = append(x.Conductor.Planned, "added")
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	mutate(got)
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	mutate(all[0])
	// the value Create was handed is cloned before it is cached too
	mutate(e)
	x, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if x.Conductor == nil || x.Conductor.Tab != "t1" || !slices.Equal(x.Conductor.Pending, []string{"initiative: one"}) ||
		!slices.Equal(x.Conductor.DueTold, []string{"a|2026-12-01"}) || !slices.Equal(x.Conductor.Planned, []string{"a", "b"}) {
		t.Fatalf("cache corrupted by a caller's mutation of the conductor: %+v", x.Conductor)
	}
}

// a chunk's design is a pointer holding a pointer (the brainstorm): a caller's change to a copy must reach neither the
// cache nor the next read, whether the copy came from Get, GetAll, the value Create was handed, or what an Update left
func TestChunkDesignIsDeepCopied(t *testing.T) {
	useTempRoot(t)
	design := func() *waveobj.SavedDesign {
		return &waveobj.SavedDesign{Title: "Dark mode", Project: "arcterm", Spec: "/p/spec.md", Shape: "quick", SavedTs: 5,
			Brainstorm: &waveobj.DesignBrainstorm{Tab: "tab-1", Path: "/p/brainstorm.json"}}
	}
	e := mustCreate(t, &waveobj.Effort{Title: "d", Chunks: []waveobj.EffortChunk{
		{Label: "a", Later: true, Design: design()}, {Label: "b"}}})
	mutate := func(x *waveobj.Effort) {
		x.Chunks[0].Design.Title = "mutated"
		x.Chunks[0].Design.Spec = "mutated"
		x.Chunks[0].Design.Brainstorm.Tab = "mutated"
		x.Chunks[0].Design.Brainstorm.Path = "mutated"
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	mutate(got)
	all, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	mutate(all[0])
	mutate(e)
	// the design an Update's callback wrote is cloned before it is cached
	var kept *waveobj.SavedDesign
	if err := Update(context.Background(), e.OID, func(x *waveobj.Effort) error {
		kept = design()
		x.Chunks[1].Design = kept
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	kept.Title = "mutated"
	kept.Brainstorm.Tab = "mutated"
	x, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if x.Chunks[0].Design == nil || !reflect.DeepEqual(*x.Chunks[0].Design, *design()) {
		t.Fatalf("cache corrupted by a caller's mutation of a design: %+v", x.Chunks[0].Design)
	}
	if x.Chunks[1].Design == nil || !reflect.DeepEqual(*x.Chunks[1].Design, *design()) {
		t.Fatalf("cache follows the design an Update left in a caller's hands: %+v", x.Chunks[1].Design)
	}
	if x.Chunks[0].Design.Brainstorm == nil || x.Chunks[0].Design.Brainstorm.Tab != "tab-1" {
		t.Fatalf("cache corrupted through the design's brainstorm: %+v", x.Chunks[0].Design.Brainstorm)
	}
}

// `wsh effort list` prints each effort as an oref, and agents paste it straight into show/update/delete
func TestGetUpdateDeleteAcceptTheORef(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "by oref"})
	oref := waveobj.OType_Effort + ":" + e.OID
	if got, err := Get(context.Background(), oref); err != nil || got.OID != e.OID {
		t.Fatalf("Get(%q) = %+v, %v", oref, got, err)
	}
	if err := Update(context.Background(), oref, func(x *waveobj.Effort) error { x.Title = "renamed"; return nil }); err != nil {
		t.Fatalf("Update(%q): %v", oref, err)
	}
	if got, _ := Get(context.Background(), e.OID); got == nil || got.Title != "renamed" {
		t.Fatalf("update by oref did not land: %+v", got)
	}
	if err := Delete(context.Background(), oref); err != nil {
		t.Fatalf("Delete(%q): %v", oref, err)
	}
	if _, err := os.Stat(effortFile(root, e.OID)); !os.IsNotExist(err) {
		t.Fatalf("file still present after delete by oref: %v", err)
	}
}

func TestDeleteRemovesFile(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "gone"})
	if err := Delete(context.Background(), e.OID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(effortFile(root, e.OID)); !os.IsNotExist(err) {
		t.Fatalf("file still present: %v", err)
	}
	if _, err := Get(context.Background(), e.OID); !errors.Is(err, wstore.ErrNotFound) {
		t.Fatalf("want not found after delete, got %v", err)
	}
	if all, _ := GetAll(context.Background()); len(all) != 0 {
		t.Fatalf("deleted effort still listed: %+v", all)
	}
}

func TestDeleteUnlinksChildren(t *testing.T) {
	useTempRoot(t)
	ctx := context.Background()
	parent := mustCreate(t, &waveobj.Effort{Title: "parent"})
	child := mustCreate(t, &waveobj.Effort{Title: "child", ParentOID: parent.OID})
	other := mustCreate(t, &waveobj.Effort{Title: "other parent"})
	kept := mustCreate(t, &waveobj.Effort{Title: "kept", ParentOID: other.OID})
	before, err := Get(ctx, child.OID)
	if err != nil {
		t.Fatal(err)
	}
	if err := Delete(ctx, "effort:"+parent.OID); err != nil {
		t.Fatal(err)
	}
	got, err := Get(ctx, child.OID)
	if err != nil {
		t.Fatal(err)
	}
	if got.ParentOID != "" {
		t.Fatalf("child still linked to the deleted parent: %q", got.ParentOID)
	}
	if got.UpdatedTs != before.UpdatedTs {
		t.Fatalf("unlinking moved the child's updatedts: %d -> %d", before.UpdatedTs, got.UpdatedTs)
	}
	if k, _ := Get(ctx, kept.OID); k == nil || k.ParentOID != other.OID {
		t.Fatalf("an effort under another parent lost its link: %+v", k)
	}
}

func TestConcurrentUpdatesSameOID(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "busy"})
	const n = 20
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- Update(context.Background(), e.OID, func(x *waveobj.Effort) error {
				x.Notes = append(x.Notes, waveobj.EffortNote{Ts: int64(i), Text: fmt.Sprintf("note %d", i)})
				return nil
			})
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Notes) != n || got.Version != n+1 {
		t.Fatalf("want %d notes and version %d, got %d notes, version %d", n, n+1, len(got.Notes), got.Version)
	}
}

// a sync holds the vault lock while it merges the remote side into the file; an Update that arrives
// meanwhile must apply its change on top of the merged file, not over it
func TestUpdateWaitingOnSyncKeepsItsMerge(t *testing.T) {
	root := useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "synced"})
	path := effortFile(root, e.OID)

	unlockSync := wavevault.LockRoot(root)
	done := make(chan error, 1)
	go func() {
		done <- Update(context.Background(), e.OID, func(x *waveobj.Effort) error {
			x.Notes = append(x.Notes, waveobj.EffortNote{Ts: 2, Text: "local"})
			return nil
		})
	}()
	time.Sleep(100 * time.Millisecond) // let Update reach the vault lock
	// read the file as a sync does: Update holds the path lock, so Get would wait on it
	cur, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	merged, err := wavevault.ParseEffort(cur)
	if err != nil {
		t.Fatal(err)
	}
	merged.Notes = append(merged.Notes, waveobj.EffortNote{Ts: 1, Text: "from the other machine"})
	b, err := wavevault.MarshalEffort(merged)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
	unlockSync()
	if err := <-done; err != nil {
		t.Fatal(err)
	}

	got, err := Get(context.Background(), e.OID)
	if err != nil {
		t.Fatal(err)
	}
	texts := []string{}
	for _, n := range got.Notes {
		texts = append(texts, n.Text)
	}
	if !slices.Contains(texts, "from the other machine") || !slices.Contains(texts, "local") {
		t.Fatalf("want the merged note and the local note, got %v", texts)
	}
}

// sharedFixture makes n efforts with distinct update times and some weight (chunks, notes, events, meta, a
// conductor), so a clone has something to copy and the order has something to sort.
func sharedFixture(tb testing.TB, n int) []*waveobj.Effort {
	tb.Helper()
	out := make([]*waveobj.Effort, 0, n)
	for i := 0; i < n; i++ {
		e := &waveobj.Effort{Title: fmt.Sprintf("initiative %d", i), Status: "active",
			Notes:  []waveobj.EffortNote{{Ts: 1, Text: "kickoff"}},
			Events: []waveobj.EffortEvent{{Ts: 1, Kind: "effort-created"}, {Ts: 2, Kind: "chunk-added"}},
			Meta:   waveobj.MetaMapType{"nested": map[string]any{"k": "v", "list": []any{"x", "y"}}},
			Conductor: &waveobj.EffortConductor{Branch: "wave/x", Planned: []string{"a", "b"},
				Pending: []string{"p"}}}
		for c := 0; c < 8; c++ {
			e.Chunks = append(e.Chunks, waveobj.EffortChunk{Label: fmt.Sprintf("chunk %d", c), Status: "pending",
				Notes:    []waveobj.EffortNote{{Ts: 1, Text: "n"}, {Ts: 2, Text: "m"}},
				WorkRefs: []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:x"}}})
		}
		if err := Create(context.Background(), e); err != nil {
			tb.Fatal(err)
		}
		out = append(out, e)
		time.Sleep(2 * time.Millisecond) // CreatedTs and UpdatedTs are millisecond clocks: keep the order strict
	}
	return out
}

// GetAllShared lists what GetAll lists, in the same order: only the clone differs.
func TestGetAllSharedMatchesGetAll(t *testing.T) {
	root := useTempRoot(t)
	made := sharedFixture(t, 6)
	// one with a later update, so the order is not the creation order
	if err := Update(context.Background(), made[1].OID, func(e *waveobj.Effort) error { e.Title = "touched"; return nil }); err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	if err := os.WriteFile(effortFile(root, "broken"), []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}

	want, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got, err := GetAllShared(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(want) != len(made) || len(got) != len(want) {
		t.Fatalf("want %d efforts from both, GetAll %d, GetAllShared %d", len(made), len(want), len(got))
	}
	if !reflect.DeepEqual(want, got) {
		t.Fatalf("GetAllShared differs from GetAll:\nGetAll       %+v\nGetAllShared %+v", want, got)
	}
	if got[0].OID != made[1].OID {
		t.Fatalf("want the touched effort first (newest-updated), got %s", got[0].Title)
	}
	for _, e := range got {
		if e.OID == "broken" {
			t.Fatal("the malformed file was listed")
		}
	}
	if n := strings.Count(logs.String(), "effortstore: skipping"); n < 2 || !strings.Contains(logs.String(), "broken.json") {
		t.Fatalf("want each of the two reads to log the malformed file, got %d lines:\n%s", n, logs.String())
	}

	// a file removed since the listing is skipped without a log line, and a vault with no efforts dir is empty
	if err := os.Remove(effortFile(root, made[0].OID)); err != nil {
		t.Fatal(err)
	}
	if after, _ := GetAllShared(context.Background()); len(after) != len(made)-1 {
		t.Fatalf("a removed file is still listed: %d efforts", len(after))
	}
	t.Cleanup(UseRootForTest(t.TempDir()))
	if none, err := GetAllShared(context.Background()); err != nil || len(none) != 0 {
		t.Fatalf("want an empty list for an empty vault, got %v %v", none, err)
	}
}

// GetAllShared hands out the cached objects: the same pointers while the files are unchanged, a new one for a file
// that changed, a new slice on every call (so a caller may sort it), and GetAll still hands out copies.
func TestGetAllSharedReturnsTheCachedEfforts(t *testing.T) {
	root := useTempRoot(t)
	made := sharedFixture(t, 4)
	first, err := GetAllShared(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	again, err := GetAllShared(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 4 || len(again) != 4 {
		t.Fatalf("want 4 efforts twice, got %d and %d", len(first), len(again))
	}
	if &first[0] == &again[0] {
		t.Fatal("the two calls share a backing array: a caller sorting the result would reorder the other's")
	}
	for i := range first {
		if first[i] != again[i] {
			t.Errorf("effort %d: a second call with the files unchanged returned another pointer", i)
		}
	}
	// GetAll copies what GetAllShared shares
	copies, err := GetAll(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for i := range copies {
		if copies[i] == first[i] {
			t.Errorf("effort %d: GetAll returned the cached pointer, not a copy", i)
		}
	}
	// sorting one call's slice leaves the next call's order alone
	slices.SortFunc(first, func(a, b *waveobj.Effort) int { return strings.Compare(a.OID, b.OID) })
	third, _ := GetAllShared(context.Background())
	for i := range third {
		if third[i] != again[i] {
			t.Errorf("effort %d: sorting a returned slice reordered a later call", i)
		}
	}

	// one file changed by hand: that effort is a new object, the others are the ones held
	changed := made[2]
	changed.Title = "edited by hand"
	b, _ := wavevault.MarshalEffort(changed)
	path := effortFile(root, changed.OID)
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.Now().Add(time.Hour)
	if err := os.Chtimes(path, later, later); err != nil {
		t.Fatal(err)
	}
	after, err := GetAllShared(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	held := map[string]*waveobj.Effort{}
	for _, e := range again {
		held[e.OID] = e
	}
	for _, e := range after {
		if e.OID == changed.OID {
			if e == held[e.OID] || e.Title != "edited by hand" {
				t.Errorf("the changed file was not re-read into a new effort: %+v", e)
			}
			continue
		}
		if e != held[e.OID] {
			t.Errorf("%s: an unchanged file returned a new object", e.Title)
		}
	}
}

// What the store caches is never an object a caller holds. An Update callback is handed an effort and may keep it;
// if the cache stored that same object, GetAllShared's readers would see it change.
func TestUpdateCachesACopyNotWhatTheCallbackSaw(t *testing.T) {
	useTempRoot(t)
	e := mustCreate(t, &waveobj.Effort{Title: "orig", Chunks: []waveobj.EffortChunk{{Label: "a", Status: "pending"}}})
	var kept *waveobj.Effort
	if err := Update(context.Background(), e.OID, func(s *waveobj.Effort) error {
		kept = s
		s.Title = "updated"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	shared, err := GetAllShared(context.Background())
	if err != nil || len(shared) != 1 {
		t.Fatalf("want the one effort, got %v %v", shared, err)
	}
	kept.Title = "changed after the update returned"
	kept.Chunks[0].Status = "done"
	if shared[0].Title != "updated" || shared[0].Chunks[0].Status != "pending" {
		t.Fatalf("a callback that kept its effort changed the cached one: %+v", shared[0])
	}
	// and Create caches a copy of the caller's effort
	mine := mustCreate(t, &waveobj.Effort{Title: "created", Chunks: []waveobj.EffortChunk{{Label: "a", Status: "pending"}}})
	list, _ := GetAllShared(context.Background())
	mine.Title = "changed after the create returned"
	mine.Chunks[0].Status = "done"
	for _, c := range list {
		if c.OID == mine.OID && (c.Title != "created" || c.Chunks[0].Status != "pending") {
			t.Fatalf("the caller's effort changed the cached one: %+v", c)
		}
	}
}

// Before and after for the attention gather: the profile charged GetAll's clone of every effort on every poll.
func BenchmarkGetAll(b *testing.B) {
	benchEfforts(b, GetAll)
}

func BenchmarkGetAllShared(b *testing.B) {
	benchEfforts(b, GetAllShared)
}

func benchEfforts(b *testing.B, read func(context.Context) ([]*waveobj.Effort, error)) {
	restore := UseRootForTest(b.TempDir())
	defer restore()
	sharedFixture(b, 30)
	ctx := context.Background()
	if _, err := read(ctx); err != nil { // warm the cache: a poll finds it warm
		b.Fatal(err)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		all, err := read(ctx)
		if err != nil || len(all) != 30 {
			b.Fatalf("want 30 efforts, got %d %v", len(all), err)
		}
	}
}

func TestWritesPokeSync(t *testing.T) {
	useTempRoot(t)
	wavevault.PokedForTest()
	e := mustCreate(t, &waveobj.Effort{Title: "poke"})
	if !wavevault.PokedForTest() {
		t.Fatal("Create did not poke sync")
	}
	if err := Update(context.Background(), e.OID, func(*waveobj.Effort) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if !wavevault.PokedForTest() {
		t.Fatal("Update did not poke sync")
	}
	if err := Delete(context.Background(), e.OID); err != nil {
		t.Fatal(err)
	}
	if !wavevault.PokedForTest() {
		t.Fatal("Delete did not poke sync")
	}
}
