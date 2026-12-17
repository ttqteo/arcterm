// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavevault

import (
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func chunk(label string, ts int64, notes ...waveobj.EffortNote) waveobj.EffortChunk {
	return waveobj.EffortChunk{Label: label, Status: "pending", UpdatedTs: ts, Notes: notes}
}

func note(ts int64, text string) waveobj.EffortNote {
	return waveobj.EffortNote{Ts: ts, Text: text}
}

func effort(ts int64, chunks ...waveobj.EffortChunk) *waveobj.Effort {
	return &waveobj.Effort{OID: "e1", Version: 1, Title: "t", Status: "active", Chunks: chunks, CreatedTs: 1, UpdatedTs: ts}
}

func labels(e *waveobj.Effort) []string {
	var out []string
	for _, c := range e.Chunks {
		out = append(out, c.Label)
	}
	return out
}

func findChunk(e *waveobj.Effort, label string) *waveobj.EffortChunk {
	for i := range e.Chunks {
		if e.Chunks[i].Label == label {
			return &e.Chunks[i]
		}
	}
	return nil
}

func TestMergeEffort(t *testing.T) {
	edited := chunk("b", 20)
	edited.Status = "done"

	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		check              func(t *testing.T, got *waveobj.Effort)
	}{
		{
			name:   "chunk added ours",
			base:   effort(10, chunk("a", 10)),
			ours:   effort(20, chunk("a", 10), chunk("b", 20)),
			theirs: effort(15, chunk("a", 10)),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "a", "b")
			},
		},
		{
			name:   "chunk added theirs",
			base:   effort(10, chunk("a", 10)),
			ours:   effort(20, chunk("a", 10)),
			theirs: effort(15, chunk("a", 10), chunk("c", 15)),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "a", "c")
			},
		},
		{
			name:   "removed ours, unchanged theirs is gone",
			base:   effort(10, chunk("a", 10), chunk("b", 10)),
			ours:   effort(20, chunk("a", 10)),
			theirs: effort(15, chunk("a", 10), chunk("b", 10)),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "a")
			},
		},
		{
			name:   "removed ours, edited theirs is kept edited",
			base:   effort(10, chunk("a", 10), chunk("b", 10)),
			ours:   effort(30, chunk("a", 10)),
			theirs: effort(20, chunk("a", 10), edited),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "a", "b")
				if c := findChunk(got, "b"); c.Status != "done" {
					t.Fatalf("chunk b status = %q, want the edited \"done\"", c.Status)
				}
			},
		},
		{
			name: "both edited: newer chunk wins, notes and workrefs unioned",
			base: effort(10, chunk("a", 10, note(1, "base"))),
			ours: func() *waveobj.Effort {
				c := chunk("a", 20, note(1, "base"), note(5, "ours"))
				c.Status = "active"
				c.WorkRefs = []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:1", Ts: 5}}
				return effort(20, c)
			}(),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30, note(1, "base"), note(3, "theirs"))
				c.Status = "done"
				c.WorkRefs = []waveobj.ChunkWorkRef{{Kind: "agent", ORef: "agent:x", Ts: 2}}
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				if c.Status != "done" || c.UpdatedTs != 30 {
					t.Fatalf("chunk = %+v, want theirs (newer)", c)
				}
				wantNotes(t, c.Notes, "base", "theirs", "ours")
				want := []waveobj.ChunkWorkRef{{Kind: "agent", ORef: "agent:x", Ts: 2}, {Kind: "run", ORef: "run:1", Ts: 5}}
				if !reflect.DeepEqual(c.WorkRefs, want) {
					t.Fatalf("workrefs = %+v, want %+v", c.WorkRefs, want)
				}
			},
		},
		{
			name: "note union de-dups identical notes and sorts by ts",
			base: &waveobj.Effort{OID: "e1", Notes: []waveobj.EffortNote{note(1, "a")}},
			ours: &waveobj.Effort{OID: "e1", UpdatedTs: 5, Notes: []waveobj.EffortNote{note(1, "a"), note(4, "c")}},
			theirs: &waveobj.Effort{OID: "e1", UpdatedTs: 6,
				Notes: []waveobj.EffortNote{note(1, "a"), note(2, "b"), note(4, "c")}},
			check: func(t *testing.T, got *waveobj.Effort) {
				wantNotes(t, got.Notes, "a", "b", "c")
			},
		},
		{
			name: "a note removed on one side stays removed, the other side's addition is kept",
			base: &waveobj.Effort{OID: "e1", Notes: []waveobj.EffortNote{note(1, "a"), note(2, "gone")}},
			ours: &waveobj.Effort{OID: "e1", UpdatedTs: 5, Notes: []waveobj.EffortNote{note(1, "a")}},
			theirs: &waveobj.Effort{OID: "e1", UpdatedTs: 6,
				Notes: []waveobj.EffortNote{note(1, "a"), note(2, "gone"), note(3, "new")}},
			check: func(t *testing.T, got *waveobj.Effort) {
				wantNotes(t, got.Notes, "a", "new")
			},
		},
		{
			name:   "an edited note replaces the original",
			base:   &waveobj.Effort{OID: "e1", Notes: []waveobj.EffortNote{note(1, "draft")}},
			ours:   &waveobj.Effort{OID: "e1", UpdatedTs: 5, Notes: []waveobj.EffortNote{note(1, "draft"), note(4, "b")}},
			theirs: &waveobj.Effort{OID: "e1", UpdatedTs: 6, Notes: []waveobj.EffortNote{note(1, "final")}},
			check: func(t *testing.T, got *waveobj.Effort) {
				wantNotes(t, got.Notes, "final", "b")
			},
		},
		{
			name: "a detached workref and a removed chunk note stay gone on a chunk both sides changed",
			base: func() *waveobj.Effort {
				c := chunk("a", 10, note(1, "old"))
				c.WorkRefs = []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:1", Ts: 1}}
				return effort(10, c)
			}(),
			ours: effort(20, chunk("a", 20, note(1, "old"), note(5, "ours"))),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30)
				c.WorkRefs = []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:1", Ts: 1}, {Kind: "run", ORef: "run:2", Ts: 6}}
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				wantNotes(t, c.Notes, "ours")
				want := []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:2", Ts: 6}}
				if !reflect.DeepEqual(c.WorkRefs, want) {
					t.Fatalf("workrefs = %+v, want %+v", c.WorkRefs, want)
				}
			},
		},
		{
			name: "events union",
			base: &waveobj.Effort{OID: "e1", Events: []waveobj.EffortEvent{{Ts: 1, Kind: "effort-created"}}},
			ours: &waveobj.Effort{OID: "e1", UpdatedTs: 5, Events: []waveobj.EffortEvent{
				{Ts: 1, Kind: "effort-created"}, {Ts: 3, Kind: "chunk-added", Label: "x"}}},
			theirs: &waveobj.Effort{OID: "e1", UpdatedTs: 6, Events: []waveobj.EffortEvent{
				{Ts: 1, Kind: "effort-created"}, {Ts: 2, Kind: "effort-note", Text: "hi"}}},
			check: func(t *testing.T, got *waveobj.Effort) {
				want := []waveobj.EffortEvent{
					{Ts: 1, Kind: "effort-created"}, {Ts: 2, Kind: "effort-note", Text: "hi"}, {Ts: 3, Kind: "chunk-added", Label: "x"}}
				if !reflect.DeepEqual(got.Events, want) {
					t.Fatalf("events = %+v, want %+v", got.Events, want)
				}
			},
		},
		{
			name: "scalars merge per field: changed on one side takes it, changed on both takes the newer",
			base: &waveobj.Effort{OID: "e1", Title: "base", Status: "active"},
			ours: &waveobj.Effort{OID: "e1", Title: "ours", Status: "active", Project: "p1", UpdatedTs: 5},
			theirs: &waveobj.Effort{OID: "e1", Title: "theirs", Status: "done", Ticket: "T-1", ParentOID: "p",
				Meta: waveobj.MetaMapType{"k": "v"}, UpdatedTs: 9},
			check: func(t *testing.T, got *waveobj.Effort) {
				if got.Title != "theirs" || got.Status != "done" || got.Project != "p1" || got.Ticket != "T-1" ||
					got.ParentOID != "p" || got.Meta["k"] != "v" {
					t.Fatalf("scalars = %+v, want title from theirs (newer), project from ours (only change), rest theirs", got)
				}
			},
		},
		{
			name:   "an effort field only the older side changed is kept",
			base:   &waveobj.Effort{OID: "e1", Title: "t", Status: "active", Meta: waveobj.MetaMapType{"k": "base"}},
			ours:   &waveobj.Effort{OID: "e1", Title: "t", Status: "done", Meta: waveobj.MetaMapType{"k": "ours"}, UpdatedTs: 5},
			theirs: &waveobj.Effort{OID: "e1", Title: "renamed", Status: "active", Meta: waveobj.MetaMapType{"k": "base"}, UpdatedTs: 9},
			check: func(t *testing.T, got *waveobj.Effort) {
				if got.Status != "done" || got.Meta["k"] != "ours" || got.Title != "renamed" {
					t.Fatalf("got status=%q meta=%v title=%q, want ours' status and meta, theirs' title", got.Status, got.Meta, got.Title)
				}
			},
		},
		{
			name: "a chunk field only the older side changed is kept",
			base: effort(10, chunk("a", 10)),
			ours: func() *waveobj.Effort {
				c := chunk("a", 20)
				c.Status = "done"
				return effort(20, c)
			}(),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30)
				c.Owner, c.Stage = "x", "s1"
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				if c.Status != "done" || c.Owner != "x" || c.Stage != "s1" || c.UpdatedTs != 30 {
					t.Fatalf("chunk = %+v, want ours' status, theirs' owner and stage, updatedts 30", c)
				}
			},
		},
		{
			name: "a chunk's due only the older side changed is kept",
			base: func() *waveobj.Effort {
				c := chunk("a", 10)
				c.Due = "2026-11-01"
				return effort(10, c)
			}(),
			ours: func() *waveobj.Effort {
				c := chunk("a", 20)
				c.Due = "2026-12-01"
				return effort(20, c)
			}(),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30)
				c.Due = "2026-11-01"
				c.Owner = "x"
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				if c.Due != "2026-12-01" || c.Owner != "x" || c.UpdatedTs != 30 {
					t.Fatalf("chunk = %+v, want ours' due 2026-12-01, theirs' owner, updatedts 30", c)
				}
			},
		},
		{
			name: "a chunk's basecommit only the older side changed is kept",
			base: func() *waveobj.Effort {
				c := chunk("a", 10)
				c.BaseCommit = "aaa111"
				return effort(10, c)
			}(),
			ours: func() *waveobj.Effort {
				c := chunk("a", 20)
				c.BaseCommit = "bbb222"
				return effort(20, c)
			}(),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30)
				c.BaseCommit = "aaa111"
				c.Status = "done"
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				if c.BaseCommit != "bbb222" || c.Status != "done" || c.UpdatedTs != 30 {
					t.Fatalf("chunk = %+v, want ours' basecommit bbb222, theirs' status, updatedts 30", c)
				}
			},
		},
		{
			name: "a chunk's due and basecommit both sides changed take the newer side",
			base: func() *waveobj.Effort {
				c := chunk("a", 10)
				c.Due, c.BaseCommit = "2026-11-01", "aaa111"
				return effort(10, c)
			}(),
			ours: func() *waveobj.Effort {
				c := chunk("a", 20)
				c.Due, c.BaseCommit = "2026-12-01", "bbb222"
				return effort(20, c)
			}(),
			theirs: func() *waveobj.Effort {
				c := chunk("a", 30)
				c.Due, c.BaseCommit = "2026-12-15", "ccc333"
				return effort(30, c)
			}(),
			check: func(t *testing.T, got *waveobj.Effort) {
				c := findChunk(got, "a")
				if c.Due != "2026-12-15" || c.BaseCommit != "ccc333" {
					t.Fatalf("chunk = %+v, want theirs' (newer) due 2026-12-15 and basecommit ccc333", c)
				}
			},
		},
		{
			name:   "nil base: every scalar from the newer side, even an empty one",
			base:   nil,
			ours:   &waveobj.Effort{OID: "e1", Title: "t", Project: "p1", Meta: waveobj.MetaMapType{"k": "v"}, UpdatedTs: 5},
			theirs: &waveobj.Effort{OID: "e1", Title: "t2", UpdatedTs: 9},
			check: func(t *testing.T, got *waveobj.Effort) {
				if got.Title != "t2" || got.Project != "" || got.Meta != nil {
					t.Fatalf("got title=%q project=%q meta=%v, want theirs' (newer) values", got.Title, got.Project, got.Meta)
				}
			},
		},
		{
			name: "a chunk new on both sides takes the newer chunk whole",
			base: effort(1),
			ours: func() *waveobj.Effort {
				c := chunk("a", 5)
				c.Owner = "o"
				return effort(5, c)
			}(),
			theirs: effort(9, chunk("a", 9)),
			check: func(t *testing.T, got *waveobj.Effort) {
				if c := findChunk(got, "a"); c.Owner != "" {
					t.Fatalf("owner = %q, want theirs' empty owner (newer chunk)", c.Owner)
				}
			},
		},
		{
			name:   "scalar tie goes to ours",
			base:   &waveobj.Effort{OID: "e1", Title: "base"},
			ours:   &waveobj.Effort{OID: "e1", Title: "ours", UpdatedTs: 5},
			theirs: &waveobj.Effort{OID: "e1", Title: "theirs", UpdatedTs: 5},
			check: func(t *testing.T, got *waveobj.Effort) {
				if got.Title != "ours" {
					t.Fatalf("title = %q, want ours on a tie", got.Title)
				}
			},
		},
		{
			name:   "order is the newer side's plus the other side's extras",
			base:   effort(1, chunk("a", 1), chunk("b", 1), chunk("c", 1)),
			ours:   effort(5, chunk("a", 1), chunk("b", 1), chunk("c", 1), chunk("x", 5), chunk("y", 5)),
			theirs: effort(9, chunk("c", 1), chunk("b", 1), chunk("a", 1), chunk("z", 9)),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "c", "b", "a", "z", "x", "y")
			},
		},
		{
			name:   "version max+1, updatedts max, createdts min non-zero, oid from ours",
			base:   &waveobj.Effort{OID: "e1", Version: 3, CreatedTs: 2},
			ours:   &waveobj.Effort{OID: "e1", Version: 4, CreatedTs: 0, UpdatedTs: 50},
			theirs: &waveobj.Effort{OID: "other", Version: 7, CreatedTs: 2, UpdatedTs: 40},
			check: func(t *testing.T, got *waveobj.Effort) {
				if got.Version != 8 || got.UpdatedTs != 50 || got.CreatedTs != 2 || got.OID != "e1" {
					t.Fatalf("got version=%d updatedts=%d createdts=%d oid=%q", got.Version, got.UpdatedTs, got.CreatedTs, got.OID)
				}
			},
		},
		{
			name:   "nil base: both add the same label, newer wins",
			base:   nil,
			ours:   effort(5, func() waveobj.EffortChunk { c := chunk("a", 5); c.Owner = "ours"; return c }()),
			theirs: effort(9, func() waveobj.EffortChunk { c := chunk("a", 9); c.Owner = "theirs"; return c }()),
			check: func(t *testing.T, got *waveobj.Effort) {
				wantLabels(t, got, "a")
				if c := findChunk(got, "a"); c.Owner != "theirs" {
					t.Fatalf("owner = %q, want theirs (newer)", c.Owner)
				}
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			tc.check(t, MergeEffort(tc.base, tc.ours, tc.theirs))
		})
	}
}

// A chunk's later mark merges like its due: the side that changed it from the base wins. It is a bool, so two sides that
// both changed it agree, and a side that did not touch it never undoes the other's edit just by being newer.
func TestMergeLater(t *testing.T) {
	withLater := func(ts int64, later bool, tweak func(c *waveobj.EffortChunk)) *waveobj.Effort {
		c := chunk("a", ts)
		c.Later = later
		if tweak != nil {
			tweak(&c)
		}
		return effort(ts, c)
	}
	owner := func(c *waveobj.EffortChunk) { c.Owner = "x" }
	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		want               bool
	}{
		{"only the older side marked it", withLater(10, false, nil), withLater(20, true, nil), withLater(30, false, owner), true},
		{"only the older side dropped it", withLater(10, true, nil), withLater(20, false, nil), withLater(30, true, owner), false},
		{"only the newer side marked it", withLater(10, false, nil), withLater(20, false, owner), withLater(30, true, nil), true},
		{"both dropped it", withLater(10, true, nil), withLater(20, false, nil), withLater(30, false, owner), false},
		{"both marked it", withLater(10, false, nil), withLater(20, true, nil), withLater(30, true, owner), true},
		{"only ours changed it, though theirs is newer", withLater(10, true, nil), withLater(20, false, nil), withLater(30, true, nil), false},
		{"only theirs changed it, though ours is newer", withLater(10, false, nil), withLater(30, false, nil), withLater(20, true, nil), true},
		{"neither changed it", withLater(10, true, nil), withLater(20, true, owner), withLater(30, true, nil), true},
		{"no base: the newer chunk whole", nil, withLater(20, true, nil), withLater(30, false, nil), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := findChunk(MergeEffort(tc.base, tc.ours, tc.theirs), "a")
			if got == nil || got.Later != tc.want {
				t.Fatalf("chunk = %+v, want later=%v", got, tc.want)
			}
		})
	}
}

// A pin keeps UpdatedTs, so it cannot ride the newer-side rule: the side that pinned is often the older.
// a chunk's priority merges per field against the base, like its due: a level set on the older side is not lost to
// the newer side's unrelated edit
func TestMergeEffortChunkPriority(t *testing.T) {
	withPriority := func(ts int64, priority string, edit func(c *waveobj.EffortChunk)) *waveobj.Effort {
		c := chunk("a", ts)
		c.Priority = priority
		if edit != nil {
			edit(&c)
		}
		return effort(ts, c)
	}
	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		wantPriority       string
		wantOwner          string
	}{
		{
			name:         "only the older side set a level: it is kept",
			base:         withPriority(10, "", nil),
			ours:         withPriority(20, "high", nil),
			theirs:       withPriority(30, "", func(c *waveobj.EffortChunk) { c.Owner = "x" }),
			wantPriority: "high",
			wantOwner:    "x",
		},
		{
			name:         "only the older side cleared a level: it stays cleared",
			base:         withPriority(10, "critical", nil),
			ours:         withPriority(20, "", nil),
			theirs:       withPriority(30, "critical", func(c *waveobj.EffortChunk) { c.Owner = "x" }),
			wantPriority: "",
			wantOwner:    "x",
		},
		{
			name:         "both sides changed the level: the newer side wins",
			base:         withPriority(10, "low", nil),
			ours:         withPriority(20, "high", nil),
			theirs:       withPriority(30, "critical", nil),
			wantPriority: "critical",
		},
		{
			name:         "only the newer side changed the level: it is taken",
			base:         withPriority(10, "low", nil),
			ours:         withPriority(20, "low", func(c *waveobj.EffortChunk) { c.Owner = "x" }),
			theirs:       withPriority(30, "information", nil),
			wantPriority: "information",
			wantOwner:    "x",
		},
		{
			name:         "a chunk new on both sides takes the newer chunk's level",
			base:         effort(10),
			ours:         withPriority(20, "high", nil),
			theirs:       withPriority(30, "low", nil),
			wantPriority: "low",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := MergeEffort(tc.base, tc.ours, tc.theirs)
			c := findChunk(got, "a")
			if c == nil {
				t.Fatalf("chunk a missing: %v", labels(got))
			}
			if c.Priority != tc.wantPriority || c.Owner != tc.wantOwner {
				t.Fatalf("chunk = %+v, want priority %q and owner %q", c, tc.wantPriority, tc.wantOwner)
			}
		})
	}
}

func TestMergeEffortPinnedTs(t *testing.T) {
	pinned := func(ts, pinnedTs int64) *waveobj.Effort {
		e := effort(ts)
		e.PinnedTs = pinnedTs
		return e
	}
	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		want               int64
	}{
		{"pinned on the older side survives a newer edit", pinned(10, 0), pinned(10, 500), pinned(30, 0), 500},
		{"pinned theirs, older side", pinned(10, 0), pinned(30, 0), pinned(10, 500), 500},
		{"unpinned on the older side survives", pinned(10, 500), pinned(10, 0), pinned(30, 500), 0},
		{"unpinned theirs, older side", pinned(10, 500), pinned(30, 500), pinned(10, 0), 0},
		{"both changed: a pin beats an unpin", pinned(10, 500), pinned(20, 0), pinned(15, 700), 700},
		{"both changed: the later pin wins", pinned(10, 0), pinned(20, 600), pinned(15, 900), 900},
		{"neither changed", pinned(10, 500), pinned(20, 500), pinned(15, 500), 500},
		{"new on both sides, nil base", nil, pinned(20, 0), pinned(15, 400), 400},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := MergeEffort(tc.base, tc.ours, tc.theirs).PinnedTs; got != tc.want {
				t.Fatalf("PinnedTs = %d, want %d", got, tc.want)
			}
		})
	}
}

func TestMergeEffortConductor(t *testing.T) {
	mk := func(ts int64, c *waveobj.EffortConductor) *waveobj.Effort {
		e := effort(ts)
		e.Conductor = c
		return e
	}
	started := &waveobj.EffortConductor{Tab: "t1", Harness: "claude", Goal: "g", HandoffTs: 5, Pending: []string{"initiative: x"}}
	handedOff := &waveobj.EffortConductor{Tab: "t1", Harness: "claude", Goal: "g", HandoffTs: 9, Pending: []string{"initiative: x"}}
	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		want               *waveobj.EffortConductor
	}{
		{"set on the older side survives a newer edit", mk(10, nil), mk(10, started), mk(30, nil), started},
		{"set on theirs, older side", mk(10, nil), mk(30, nil), mk(10, started), started},
		{"changed on the older side survives", mk(10, started), mk(10, handedOff), mk(30, started), handedOff},
		{"changed on theirs, older side", mk(10, started), mk(30, started), mk(10, handedOff), handedOff},
		{"both changed: the newer side wins", mk(10, started), mk(20, handedOff), mk(15, &waveobj.EffortConductor{Tab: "t2"}), handedOff},
		{"new on both sides, nil base", nil, mk(20, started), mk(15, handedOff), started},
		{"neither has one", mk(10, nil), mk(20, nil), mk(15, nil), nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := MergeEffort(tc.base, tc.ours, tc.theirs).Conductor
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("Conductor = %+v, want %+v", got, tc.want)
			}
		})
	}

	// the merge hands back a copy: a later write to it reaches neither input
	ours, theirs := mk(20, started), mk(10, nil)
	got := MergeEffort(nil, ours, theirs)
	got.Conductor.Tab = "mutated"
	got.Conductor.Pending[0] = "mutated"
	if ours.Conductor.Tab != "t1" || ours.Conductor.Pending[0] != "initiative: x" {
		t.Fatalf("the merge shares the conductor with its input: %+v", ours.Conductor)
	}
}

// Planned, like Pending and DueTold, is a slice the merge must copy: a write to the merged record's labels reaches
// neither input.
func TestMergeEffortConductorSharesNoPlanned(t *testing.T) {
	planned := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 9, Baseline: 2, Planned: []string{"a", "b"}, DueTold: []string{"a|2026-12-01"}}
	ours := effort(20)
	ours.Conductor = planned
	got := MergeEffort(nil, ours, effort(10))
	if got.Conductor == nil || !reflect.DeepEqual(got.Conductor.Planned, []string{"a", "b"}) {
		t.Fatalf("merged Planned = %+v, want [a b]", got.Conductor)
	}
	got.Conductor.Planned[0] = "mutated"
	got.Conductor.DueTold[0] = "mutated"
	if planned.Planned[0] != "a" || planned.DueTold[0] != "a|2026-12-01" {
		t.Fatalf("the merge shares a slice of the conductor with its input: %+v", planned)
	}
}

func wantLabels(t *testing.T, e *waveobj.Effort, want ...string) {
	t.Helper()
	if got := labels(e); !reflect.DeepEqual(got, want) {
		t.Fatalf("chunk labels = %v, want %v", got, want)
	}
}

func wantNotes(t *testing.T, notes []waveobj.EffortNote, want ...string) {
	t.Helper()
	var got []string
	for _, n := range notes {
		got = append(got, n.Text)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("notes = %v, want %v", got, want)
	}
}

// A chunk's design merges like its later mark: the side that changed it from the base wins, and the sides compare by
// value, so two copies of one design (two pointers) are not a change. A newer side that only touched something else
// never undoes the other's save.
func TestMergeChunkDesign(t *testing.T) {
	d := func(title string) *waveobj.SavedDesign {
		return &waveobj.SavedDesign{Title: title, Spec: "/p/spec.md", SavedTs: 5, Brainstorm: &waveobj.DesignBrainstorm{Tab: "t1", Path: "/p/brainstorm.json"}}
	}
	withDesign := func(ts int64, design *waveobj.SavedDesign, tweak func(c *waveobj.EffortChunk)) *waveobj.Effort {
		c := chunk("a", ts)
		c.Design = design
		if tweak != nil {
			tweak(&c)
		}
		return effort(ts, c)
	}
	owner := func(c *waveobj.EffortChunk) { c.Owner = "x" }
	cases := []struct {
		name               string
		base, ours, theirs *waveobj.Effort
		want               *waveobj.SavedDesign
	}{
		{"only the older side saved it", withDesign(10, nil, nil), withDesign(20, d("v1"), nil), withDesign(30, nil, owner), d("v1")},
		{"only the older side changed it", withDesign(10, d("v1"), nil), withDesign(20, d("v2"), nil), withDesign(30, d("v1"), owner), d("v2")},
		{"only the newer side changed it", withDesign(10, d("v1"), nil), withDesign(20, d("v1"), owner), withDesign(30, d("v2"), nil), d("v2")},
		{"both changed it: the newer one", withDesign(10, d("v1"), nil), withDesign(20, d("v2"), nil), withDesign(30, d("v3"), nil), d("v3")},
		{"both made the same change", withDesign(10, d("v1"), nil), withDesign(20, d("v2"), nil), withDesign(30, d("v2"), owner), d("v2")},
		{"neither changed it", withDesign(10, d("v1"), nil), withDesign(20, d("v1"), owner), withDesign(30, d("v1"), nil), d("v1")},
		{"only the older side dropped it", withDesign(10, d("v1"), nil), withDesign(20, nil, nil), withDesign(30, d("v1"), owner), nil},
		{"no base: the newer chunk whole", nil, withDesign(20, d("v1"), nil), withDesign(30, d("v2"), nil), d("v2")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := findChunk(MergeEffort(tc.base, tc.ours, tc.theirs), "a")
			if got == nil {
				t.Fatal("the merge lost the chunk")
			}
			if !reflect.DeepEqual(got.Design, tc.want) {
				t.Fatalf("design = %+v, want %+v", got.Design, tc.want)
			}
		})
	}

	t.Run("a chunk on one side only keeps its design", func(t *testing.T) {
		ours := effort(20, chunk("a", 10), func() waveobj.EffortChunk { c := chunk("b", 20); c.Design = d("v1"); return c }())
		theirs := effort(15, chunk("a", 10))
		got := findChunk(MergeEffort(effort(10, chunk("a", 10)), ours, theirs), "b")
		if got == nil || !reflect.DeepEqual(got.Design, d("v1")) {
			t.Fatalf("chunk = %+v, want its design kept", got)
		}
	})

	t.Run("the merge shares no design with its inputs", func(t *testing.T) {
		base, ours, theirs := withDesign(10, d("v1"), nil), withDesign(20, d("v2"), nil), withDesign(30, d("v1"), owner)
		oneSide := effort(20, chunk("a", 10), func() waveobj.EffortChunk { c := chunk("b", 20); c.Design = d("v1"); return c }())
		got := MergeEffort(base, ours, theirs)
		got.Chunks[0].Design.Title = "mutated"
		got.Chunks[0].Design.Brainstorm.Tab = "mutated"
		side := MergeEffort(effort(10, chunk("a", 10)), oneSide, effort(15, chunk("a", 10)))
		findChunk(side, "b").Design.Brainstorm.Path = "mutated"
		for name, e := range map[string]*waveobj.Effort{"ours": ours, "base": base, "theirs": theirs} {
			if got := e.Chunks[0].Design; got.Title == "mutated" || got.Brainstorm.Tab == "mutated" {
				t.Fatalf("%s was mutated through the merge: %+v", name, got)
			}
		}
		if p := findChunk(oneSide, "b").Design.Brainstorm.Path; p == "mutated" {
			t.Fatalf("the one-sided chunk was mutated through the merge")
		}
	})
}

func TestMergeEffortDoesNotMutateInputs(t *testing.T) {
	mk := func(ts int64, text string) *waveobj.Effort {
		c := chunk("a", ts, note(ts, text))
		c.WorkRefs = []waveobj.ChunkWorkRef{{Kind: "run", ORef: "run:" + text, Ts: ts}}
		e := effort(ts, c, chunk(text, ts))
		e.Notes = []waveobj.EffortNote{note(ts, text)}
		e.Events = []waveobj.EffortEvent{{Ts: ts, Kind: "effort-note", Text: text}}
		e.Meta = waveobj.MetaMapType{"nested": map[string]any{"k": text}}
		return e
	}
	base, ours, theirs := mk(1, "base"), mk(5, "ours"), mk(9, "theirs")
	wantBase, wantOurs, wantTheirs := mk(1, "base"), mk(5, "ours"), mk(9, "theirs")

	got := MergeEffort(base, ours, theirs)
	got.Chunks[0].Notes[0].Text = "mutated"
	got.Notes[0].Text = "mutated"
	got.Meta["nested"].(map[string]any)["k"] = "mutated"

	for _, c := range []struct {
		name      string
		got, want *waveobj.Effort
	}{{"base", base, wantBase}, {"ours", ours, wantOurs}, {"theirs", theirs, wantTheirs}} {
		if !reflect.DeepEqual(c.got, c.want) {
			t.Fatalf("%s was mutated:\n got %+v\nwant %+v", c.name, c.got, c.want)
		}
	}
}

func TestParseEffortRejectsMalformed(t *testing.T) {
	for name, in := range map[string]string{
		"bad json":       `{"oid": "e1",`,
		"missing oid":    `{"title": "t"}`,
		"empty oid":      `{"oid": ""}`,
		"not an object":  `[1, 2]`,
		"trailing value": `{"oid": "e1"} {"oid": "e2"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := ParseEffort([]byte(in)); err == nil {
				t.Fatalf("ParseEffort(%q) = nil error, want an error", in)
			}
		})
	}
}

func TestMarshalEffortRoundTrip(t *testing.T) {
	in := effort(9, chunk("a", 5, note(3, "n")))
	in.Notes = []waveobj.EffortNote{{Ts: 4, Text: "x", Author: "you"}}
	in.Events = []waveobj.EffortEvent{{Ts: 1, Kind: "effort-created"}}
	in.Meta = waveobj.MetaMapType{"k": "v"}

	b, err := MarshalEffort(in)
	if err != nil {
		t.Fatalf("MarshalEffort: %v", err)
	}
	if !strings.HasSuffix(string(b), "}\n") || !strings.Contains(string(b), "\n  \"oid\": \"e1\"") {
		t.Fatalf("MarshalEffort output not two-space indented with a trailing newline:\n%s", b)
	}
	out, err := ParseEffort(b)
	if err != nil {
		t.Fatalf("ParseEffort: %v", err)
	}
	if !reflect.DeepEqual(in, out) {
		t.Fatalf("round trip:\n got %+v\nwant %+v", out, in)
	}
}
