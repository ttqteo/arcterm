// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavevault

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"reflect"
	"slices"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// EffortsDir holds one efforts/<oid>.json file per effort. It is not a scanned collection.
const EffortsDir = "efforts"

// ParseEffort decodes one effort file. Trailing data after the object and an empty OID are errors.
func ParseEffort(b []byte) (*waveobj.Effort, error) {
	dec := json.NewDecoder(bytes.NewReader(b))
	var e waveobj.Effort
	if err := dec.Decode(&e); err != nil {
		return nil, fmt.Errorf("parse effort: %w", err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errors.New("parse effort: trailing data after the effort object")
	}
	if e.OID == "" {
		return nil, errors.New("parse effort: missing oid")
	}
	return &e, nil
}

// MarshalEffort is the one on-disk encoding of an effort, shared by the store and by sync so a
// rewrite of an unchanged effort produces an identical file.
func MarshalEffort(e *waveobj.Effort) ([]byte, error) {
	b, err := json.MarshalIndent(e, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal effort %s: %w", e.OID, err)
	}
	return append(b, '\n'), nil
}

// MergeEffort three-way merges two concurrent versions of one effort against their common ancestor
// (base, nil when the file is new on both sides). Scalars merge per field against the base (pickField);
// chunks merge by Label, an edit outliving a concurrent delete; notes, events and workrefs merge as sets
// against the base (mergeByTs). It never mutates its inputs.
func MergeEffort(base, ours, theirs *waveobj.Effort) *waveobj.Effort {
	// per field against an empty base would let a one-sided value beat a newer empty one
	hasBase := base != nil
	if !hasBase {
		base = &waveobj.Effort{}
	}
	theirsNewer := theirs.UpdatedTs > ours.UpdatedTs
	newer, other := ours, theirs
	if theirsNewer {
		newer, other = theirs, ours
	}
	return &waveobj.Effort{
		OID:       ours.OID,
		Version:   max(ours.Version, theirs.Version) + 1,
		Title:     pickField(hasBase, theirsNewer, base.Title, ours.Title, theirs.Title),
		Project:   pickField(hasBase, theirsNewer, base.Project, ours.Project, theirs.Project),
		Ticket:    pickField(hasBase, theirsNewer, base.Ticket, ours.Ticket, theirs.Ticket),
		Status:    pickField(hasBase, theirsNewer, base.Status, ours.Status, theirs.Status),
		ParentOID: pickField(hasBase, theirsNewer, base.ParentOID, ours.ParentOID, theirs.ParentOID),
		Chunks:    mergeChunks(base.Chunks, ours.Chunks, theirs.Chunks, newer.Chunks, other.Chunks),
		Notes:     mergeByTs(base.Notes, ours.Notes, theirs.Notes, func(n waveobj.EffortNote) int64 { return n.Ts }),
		Events:    mergeByTs(base.Events, ours.Events, theirs.Events, func(ev waveobj.EffortEvent) int64 { return ev.Ts }),
		CreatedTs: minNonZero(ours.CreatedTs, theirs.CreatedTs),
		UpdatedTs: max(ours.UpdatedTs, theirs.UpdatedTs),
		PinnedTs:  mergePinnedTs(base.PinnedTs, ours.PinnedTs, theirs.PinnedTs),
		Conductor: cloneConductor(pickField(hasBase, theirsNewer, base.Conductor, ours.Conductor, theirs.Conductor)),
		Meta:      cloneMeta(pickField(hasBase, theirsNewer, base.Meta, ours.Meta, theirs.Meta)),
	}
}

// cloneConductor deep-copies the conductor record so the merge shares nothing with its inputs.
func cloneConductor(c *waveobj.EffortConductor) *waveobj.EffortConductor {
	if c == nil {
		return nil
	}
	cc := *c
	cc.Pending = slices.Clone(c.Pending)
	cc.DueTold = slices.Clone(c.DueTold)
	cc.Planned = slices.Clone(c.Planned)
	return &cc
}

// pickField merges one scalar against the base: changed on one side takes that side; changed on both
// (or no base) takes the newer side, ours on a tie. Values compare whole (reflect.DeepEqual), so Meta
// is taken as a unit.
func pickField[T any](hasBase, theirsNewer bool, base, ours, theirs T) T {
	takeTheirs := theirsNewer
	if hasBase {
		oursChanged, theirsChanged := !reflect.DeepEqual(base, ours), !reflect.DeepEqual(base, theirs)
		if oursChanged != theirsChanged {
			takeTheirs = theirsChanged
		}
	}
	if takeTheirs {
		return theirs
	}
	return ours
}

// mergePinnedTs merges the pin three-way. It cannot follow the newer-UpdatedTs rule: a pin keeps
// UpdatedTs, so the side that pinned may well be the older one. A side that changed it from base wins;
// when both changed it, the larger wins (a pin beats an unpin, the later pin beats the earlier).
func mergePinnedTs(base, ours, theirs int64) int64 {
	oursChanged, theirsChanged := ours != base, theirs != base
	switch {
	case oursChanged && theirsChanged:
		return max(ours, theirs)
	case theirsChanged:
		return theirs
	default:
		return ours
	}
}

// mergeChunks walks the newer side's order, then the other side's extras; ours/theirs decide what
// each label becomes. The result is never nil: "chunks" has no omitempty and readers expect a list.
func mergeChunks(base, ours, theirs, newer, other []waveobj.EffortChunk) []waveobj.EffortChunk {
	baseBy, oursBy, theirsBy := chunksByLabel(base), chunksByLabel(ours), chunksByLabel(theirs)
	out := []waveobj.EffortChunk{}
	seen := make(map[string]bool)
	for _, c := range slices.Concat(newer, other) {
		if seen[c.Label] {
			continue
		}
		seen[c.Label] = true
		if merged, keep := mergeChunk(baseBy, oursBy, theirsBy, c.Label); keep {
			out = append(out, merged)
		}
	}
	return out
}

func mergeChunk(baseBy, oursBy, theirsBy map[string]waveobj.EffortChunk, label string) (waveobj.EffortChunk, bool) {
	o, inOurs := oursBy[label]
	t, inTheirs := theirsBy[label]
	if inOurs && inTheirs {
		theirsNewer := t.UpdatedTs > o.UpdatedTs
		win := o
		if theirsNewer {
			win = t
		}
		b, inBase := baseBy[label] // the zero chunk when new on both sides: its lists merge as a plain union
		win.Status = pickField(inBase, theirsNewer, b.Status, o.Status, t.Status)
		win.Stage = pickField(inBase, theirsNewer, b.Stage, o.Stage, t.Stage)
		win.Owner = pickField(inBase, theirsNewer, b.Owner, o.Owner, t.Owner)
		win.Due = pickField(inBase, theirsNewer, b.Due, o.Due, t.Due)
		win.Later = pickField(inBase, theirsNewer, b.Later, o.Later, t.Later)
		win.Priority = pickField(inBase, theirsNewer, b.Priority, o.Priority, t.Priority)
		win.BaseCommit = pickField(inBase, theirsNewer, b.BaseCommit, o.BaseCommit, t.BaseCommit)
		// the design compares by value (pickField's DeepEqual follows the pointers), and the winner is copied so the
		// merge shares nothing with its inputs
		win.Design = pickField(inBase, theirsNewer, b.Design, o.Design, t.Design).Clone()
		win.Notes = mergeByTs(b.Notes, o.Notes, t.Notes, func(n waveobj.EffortNote) int64 { return n.Ts })
		win.WorkRefs = mergeByTs(b.WorkRefs, o.WorkRefs, t.WorkRefs, func(w waveobj.ChunkWorkRef) int64 { return w.Ts })
		return win, true
	}
	side := o
	if inTheirs {
		side = t
	}
	if b, inBase := baseBy[label]; inBase && reflect.DeepEqual(b, side) {
		// deleted on one side, untouched on the other
		return waveobj.EffortChunk{}, false
	}
	side.Notes = slices.Clone(side.Notes)
	side.WorkRefs = slices.Clone(side.WorkRefs)
	side.Design = side.Design.Clone()
	return side, true
}

func chunksByLabel(chunks []waveobj.EffortChunk) map[string]waveobj.EffortChunk {
	m := make(map[string]waveobj.EffortChunk, len(chunks))
	for _, c := range chunks {
		if _, dup := m[c.Label]; !dup {
			m[c.Label] = c
		}
	}
	return m
}

// mergeByTs three-way merges two versions of a list against base, by full value: what both sides kept
// stays, what either side added is kept, and a base value either side dropped (removed it, or edited
// it into a new value) is dropped. With an empty base it is the union. It returns a new slice of the
// distinct values of a then b, stably sorted by ts; nil when empty, so an omitempty field stays omitted.
func mergeByTs[T comparable](base, a, b []T, ts func(T) int64) []T {
	set := func(vs []T) map[T]bool {
		m := make(map[T]bool, len(vs))
		for _, v := range vs {
			m[v] = true
		}
		return m
	}
	inBase, inA, inB := set(base), set(a), set(b)
	var out []T
	seen := make(map[T]bool, len(a)+len(b))
	for _, v := range slices.Concat(a, b) {
		if seen[v] {
			continue
		}
		seen[v] = true
		if inBase[v] && !(inA[v] && inB[v]) {
			continue
		}
		out = append(out, v)
	}
	slices.SortStableFunc(out, func(x, y T) int { return cmp.Compare(ts(x), ts(y)) })
	return out
}

func minNonZero(a, b int64) int64 {
	if a == 0 || (b != 0 && b < a) {
		return b
	}
	return a
}

func cloneMeta(m waveobj.MetaMapType) waveobj.MetaMapType {
	if m == nil {
		return nil
	}
	return cloneJSONValue(map[string]any(m)).(map[string]any)
}

func cloneJSONValue(v any) any {
	switch t := v.(type) {
	case map[string]any:
		c := make(map[string]any, len(t))
		for k, x := range t {
			c[k] = cloneJSONValue(x)
		}
		return c
	case waveobj.MetaMapType:
		return waveobj.MetaMapType(cloneJSONValue(map[string]any(t)).(map[string]any))
	case []any:
		c := make([]any, len(t))
		for i, x := range t {
			c[i] = cloneJSONValue(x)
		}
		return c
	default:
		return v
	}
}
