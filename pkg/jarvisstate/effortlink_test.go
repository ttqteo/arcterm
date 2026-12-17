package jarvisstate

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func cleanupEffort(t *testing.T, oid string) {
	t.Helper()
	t.Cleanup(func() {
		if err := effortstore.Delete(context.Background(), oid); err != nil {
			t.Errorf("cleanup effort: %v", err)
		}
	})
}

func TestAttachRunToChunk(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)

	if err := AttachRunToChunk(ctx, e.OID, "Phase 1", "run:r1"); err != nil {
		t.Fatal(err)
	}
	got, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Chunks[0].WorkRefs) != 1 || got.Chunks[0].WorkRefs[0].ORef != "run:r1" {
		t.Fatalf("workref: %+v", got.Chunks[0].WorkRefs)
	}
}

func TestAttachRunToChunkIdempotent(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	for i := 0; i < 2; i++ {
		if err := AttachRunToChunk(ctx, e.OID, "Phase 1", "run:r1"); err != nil {
			t.Fatal(err)
		}
	}
	got, _ := effortstore.Get(ctx, e.OID)
	if len(got.Chunks[0].WorkRefs) != 1 {
		t.Fatalf("not idempotent: %+v", got.Chunks[0].WorkRefs)
	}
}

func TestAttachRunToChunkUnknownEffort(t *testing.T) {
	err := AttachRunToChunk(context.Background(), "00000000-0000-0000-0000-000000000000", "Phase 1", "run:r1")
	if err == nil {
		t.Fatal("want error")
	}
}

func TestAttachRunToChunkUnknownChunk(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	err := AttachRunToChunk(ctx, e.OID, "nope", "run:r1")
	if err == nil || !strings.Contains(err.Error(), "EC-UNKNOWN-CHUNK") {
		t.Fatalf("want EC-UNKNOWN-CHUNK, got %v", err)
	}
}

func TestDetachRunFromChunk(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	if err := AttachRunToChunk(ctx, e.OID, "Phase 1", "run:r1"); err != nil {
		t.Fatal(err)
	}
	if err := DetachRunFromChunk(ctx, e.OID, "run:r1"); err != nil {
		t.Fatal(err)
	}
	got, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Chunks[0].WorkRefs) != 0 {
		t.Fatalf("workref remains: %+v", got.Chunks[0].WorkRefs)
	}
}

func TestDetachRunFromChunkIdempotent(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	if err := DetachRunFromChunk(ctx, e.OID, "run:never-was"); err != nil {
		t.Fatal(err)
	}
}

func TestDetachRunFromChunkUnknownEffort(t *testing.T) {
	err := DetachRunFromChunk(context.Background(), "00000000-0000-0000-0000-000000000000", "run:r1")
	if err == nil {
		t.Fatal("want error")
	}
}

func TestRunFinishedTextPrefersTheReportTitle(t *testing.T) {
	r := &waveobj.Run{Goal: "Retire the recall arm", Report: "# Retire the recall arm — run report\n\nDAG x: 6/6 tasks done."}
	if got := RunFinishedText(r); got != "Run finished: Retire the recall arm — run report" {
		t.Fatalf("got %q", got)
	}
	r = &waveobj.Run{Goal: "Rule diff vs prod", Evidence: &waveobj.RunEvidence{Summary: "Found 4 drifts.\nTwo expected."}}
	if got := RunFinishedText(r); got != "Run finished: Found 4 drifts." {
		t.Fatalf("got %q", got)
	}
	r = &waveobj.Run{Goal: "Only a goal"}
	if got := RunFinishedText(r); got != "Run finished: Only a goal" {
		t.Fatalf("got %q", got)
	}
}

func TestNoteRunFinishedStampsTheRunOnceAsAgent(t *testing.T) {
	ctx := context.Background()
	e := &waveobj.Effort{Title: "t", Status: "active",
		Chunks: []waveobj.EffortChunk{{Label: "Phase 1", Status: "active"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	ref := waveobj.RunEffortRef{EffortOID: e.OID, ChunkLabel: "Phase 1"}
	for i := 0; i < 2; i++ {
		if err := NoteRunFinished(ctx, ref, "run:r1", "Run finished: x"); err != nil {
			t.Fatal(err)
		}
	}
	got, _ := effortstore.Get(ctx, e.OID)
	notes := got.Chunks[0].Notes
	if len(notes) != 1 {
		t.Fatalf("want one note, got %+v", notes)
	}
	if n := notes[0]; n.Author != "agent" || n.Run != "run:r1" || n.Text != "Run finished: x" {
		t.Fatalf("note: %+v", n)
	}
}

func newTestEffort(t *testing.T, chunks ...waveobj.EffortChunk) *waveobj.Effort {
	t.Helper()
	e := &waveobj.Effort{Title: "t", Status: "active", Chunks: chunks}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.OID)
	return e
}

func chunkOf(t *testing.T, oid, label string) waveobj.EffortChunk {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range e.Chunks {
		if c.Label == label {
			return c
		}
	}
	t.Fatalf("effort %s has no chunk %q", oid, label)
	return waveobj.EffortChunk{}
}

func holdsRun(c waveobj.EffortChunk, runORef string) bool {
	for _, w := range c.WorkRefs {
		if w.ORef == runORef {
			return true
		}
	}
	return false
}

// a run started from To review holds every ticked chunk: proposed ones turn pending, two of one initiative go in
// one batch, and a chunk that is already pending only gains the run
func TestAttachRunToChunksFlipsProposedAndAttaches(t *testing.T) {
	ctx := context.Background()
	a := newTestEffort(t,
		waveobj.EffortChunk{Label: "a1", Status: "proposed"},
		waveobj.EffortChunk{Label: "a2", Status: "proposed"},
		waveobj.EffortChunk{Label: "a3", Status: "proposed"},
		waveobj.EffortChunk{Label: "a-pending", Status: "pending"})
	b := newTestEffort(t, waveobj.EffortChunk{Label: "b1", Status: "proposed"})
	const run = "run:attach-many"

	err := AttachRunToChunks(ctx, []waveobj.RunEffortRef{
		{EffortOID: a.OID, ChunkLabel: "a1"},
		{EffortOID: b.OID, ChunkLabel: "b1"},
		{EffortOID: a.OID, ChunkLabel: "a2"},
		{EffortOID: a.OID, ChunkLabel: "a-pending"},
	}, run)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		oid, label, status string
		held               bool
	}{
		{a.OID, "a1", "pending", true},
		{a.OID, "a2", "pending", true},
		{a.OID, "a-pending", "pending", true},
		{a.OID, "a3", "proposed", false},
		{b.OID, "b1", "pending", true},
	} {
		c := chunkOf(t, tc.oid, tc.label)
		if c.Status != tc.status || holdsRun(c, run) != tc.held {
			t.Fatalf("chunk %s: status %q held %v, want %q held %v", tc.label, c.Status, holdsRun(c, run), tc.status, tc.held)
		}
	}

	// the run now holds two live chunks of a: a later lone attach to a third is still refused, as before
	err = AttachRunToChunk(ctx, a.OID, "a3", run)
	if err == nil || !strings.Contains(err.Error(), "EC-REF-ALREADY-ATTACHED") {
		t.Fatalf("want EC-REF-ALREADY-ATTACHED, got %v", err)
	}
}

// the same call twice changes nothing a second time: the attach is idempotent and a pending chunk stays pending
func TestAttachRunToChunksIsIdempotent(t *testing.T) {
	ctx := context.Background()
	a := newTestEffort(t, waveobj.EffortChunk{Label: "a1", Status: "proposed"}, waveobj.EffortChunk{Label: "a2", Status: "proposed"})
	refs := []waveobj.RunEffortRef{{EffortOID: a.OID, ChunkLabel: "a1"}, {EffortOID: a.OID, ChunkLabel: "a2"}}
	for i := 0; i < 2; i++ {
		if err := AttachRunToChunks(ctx, refs, "run:attach-twice"); err != nil {
			t.Fatal(err)
		}
	}
	for _, label := range []string{"a1", "a2"} {
		c := chunkOf(t, a.OID, label)
		if c.Status != "pending" || len(c.WorkRefs) != 1 {
			t.Fatalf("chunk %s: status %q workrefs %+v", label, c.Status, c.WorkRefs)
		}
	}
}

// one initiative that cannot take the run does not keep the others from it, and the error comes back
func TestAttachRunToChunksKeepsGoingPastABadEffort(t *testing.T) {
	ctx := context.Background()
	good := newTestEffort(t, waveobj.EffortChunk{Label: "g1", Status: "proposed"})
	err := AttachRunToChunks(ctx, []waveobj.RunEffortRef{
		{EffortOID: "00000000-0000-0000-0000-000000000000", ChunkLabel: "x"},
		{EffortOID: good.OID, ChunkLabel: "g1"},
	}, "run:attach-bad")
	if err == nil {
		t.Fatal("want the unknown effort reported")
	}
	if c := chunkOf(t, good.OID, "g1"); c.Status != "pending" || !holdsRun(c, "run:attach-bad") {
		t.Fatalf("the good effort was skipped: %+v", c)
	}
}

func TestAttachRunToChunksNothingToDo(t *testing.T) {
	if err := AttachRunToChunks(context.Background(), nil, "run:none"); err != nil {
		t.Fatal(err)
	}
}

func savedDesignChunk(label, status string) waveobj.EffortChunk {
	return waveobj.EffortChunk{Label: label, Status: status, Later: true, Design: &waveobj.SavedDesign{
		Title: label, Project: "arcterm", Spec: "/p/spec.md", Shape: "orchestrator", SavedTs: 5,
		Brainstorm: &waveobj.DesignBrainstorm{Tab: "t1", Path: "/p/brainstorm.json"}}}
}

func noteTexts(c waveobj.EffortChunk) []string {
	var out []string
	for _, n := range c.Notes {
		out = append(out, n.Text)
	}
	return out
}

// a run started on a saved design takes its later chunk out of Later in the batch that attaches the run: the chunk is the
// initiative's work now, holds the run and keeps its design; a later chunk the run did not take stays, and a proposed
// chunk still turns pending
func TestAttachRunToChunksDropsTheLaterMarkOfAChunkItTakes(t *testing.T) {
	ctx := context.Background()
	e := newTestEffort(t,
		savedDesignChunk("saved design", "pending"),
		savedDesignChunk("other saved", "pending"),
		waveobj.EffortChunk{Label: "proposed", Status: "proposed"},
		waveobj.EffortChunk{Label: "plain", Status: "pending"})
	const run = "run:new-run-on-design"
	before, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}

	err = AttachRunToChunks(ctx, []waveobj.RunEffortRef{
		{EffortOID: e.OID, ChunkLabel: "saved design"}, {EffortOID: e.OID, ChunkLabel: "proposed"},
	}, run)
	if err != nil {
		t.Fatal(err)
	}
	c := chunkOf(t, e.OID, "saved design")
	if c.Later || c.Status != "pending" || !holdsRun(c, run) {
		t.Fatalf("taken chunk: later %v status %q held %v, want not later, pending, held", c.Later, c.Status, holdsRun(c, run))
	}
	if c.Design == nil || c.Design.Brainstorm == nil || c.Design.Brainstorm.Tab != "t1" || c.Design.SavedTs != 5 {
		t.Fatalf("the run took the design off its chunk: %+v", c.Design)
	}
	// the trail says what happened, once each
	if got, want := noteTexts(c), []string{"no longer for later", "run attached: " + run}; !reflect.DeepEqual(got, want) {
		t.Fatalf("notes = %v, want %v", got, want)
	}
	other := chunkOf(t, e.OID, "other saved")
	if !other.Later || other.Status != "pending" || holdsRun(other, run) || len(other.Notes) != 0 {
		t.Fatalf("a later chunk the run did not take changed: %+v", other)
	}
	if p := chunkOf(t, e.OID, "proposed"); p.Status != "pending" || !holdsRun(p, run) || p.Later {
		t.Fatalf("a proposed chunk: %+v, want pending and held", p)
	}
	if plain := chunkOf(t, e.OID, "plain"); len(plain.Notes) != 0 || holdsRun(plain, run) {
		t.Fatalf("a chunk the run did not name changed: %+v", plain)
	}
	// one batch: the mark and the hold land in one write of the initiative
	after, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if after.Version != before.Version+1 {
		t.Fatalf("version %d -> %d, want one write for the whole attach", before.Version, after.Version)
	}
}

// the same call again changes nothing: the later mark is already down and the run already holds the chunk
func TestAttachRunToChunksSecondCallAfterTheLaterMarkChangesNothing(t *testing.T) {
	ctx := context.Background()
	e := newTestEffort(t, savedDesignChunk("saved design", "pending"), waveobj.EffortChunk{Label: "plain", Status: "pending"})
	refs := []waveobj.RunEffortRef{{EffortOID: e.OID, ChunkLabel: "saved design"}}
	if err := AttachRunToChunks(ctx, refs, "run:twice-on-design"); err != nil {
		t.Fatal(err)
	}
	first, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if err := AttachRunToChunks(ctx, refs, "run:twice-on-design"); err != nil {
		t.Fatal(err)
	}
	second, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(first, second) {
		t.Fatalf("a second call changed the initiative:\n first %+v\nsecond %+v", first.Chunks, second.Chunks)
	}
}

// a run that is cancelled lets go of its chunk and nothing more: it stays in the plan, pending, with its design, so New
// run is on its panel again (a chunk that was never taken, a queued start's, stays later with nothing written)
func TestAttachRunToChunksCancelledRunLeavesTheChunkPendingWithItsDesign(t *testing.T) {
	ctx := context.Background()
	e := newTestEffort(t, savedDesignChunk("saved design", "pending"), savedDesignChunk("queued one", "pending"))
	const run = "run:cancelled-on-design"
	if err := AttachRunToChunks(ctx, []waveobj.RunEffortRef{{EffortOID: e.OID, ChunkLabel: "saved design"}}, run); err != nil {
		t.Fatal(err)
	}
	if _, err := DetachRunEverywhere(ctx, run); err != nil {
		t.Fatal(err)
	}
	c := chunkOf(t, e.OID, "saved design")
	if c.Later || c.Status != "pending" || holdsRun(c, run) || len(c.WorkRefs) != 0 {
		t.Fatalf("after the cancel: later %v status %q workrefs %+v, want in the plan, pending, no run", c.Later, c.Status, c.WorkRefs)
	}
	if c.Design == nil || c.Design.Brainstorm == nil || c.Design.Spec != "/p/spec.md" {
		t.Fatalf("the cancel took the design: %+v", c.Design)
	}
	// the summary shows it as a plan chunk carrying the design, which is what puts New run back on its panel
	s := EffortSummaryOf(chunkEffort(t, e.OID))
	if len(s.Chunks) != 1 || s.Chunks[0].Label != "saved design" || s.Chunks[0].Design == nil {
		t.Fatalf("summary chunks: %+v", s.Chunks)
	}
	// the chunk of a start that is still queued was never taken: still later, nothing written
	q := chunkOf(t, e.OID, "queued one")
	if !q.Later || len(q.Notes) != 0 || len(q.WorkRefs) != 0 {
		t.Fatalf("a chunk no run has taken changed: %+v", q)
	}
}

func chunkEffort(t *testing.T, oid string) *waveobj.Effort {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	return e
}

// a release clears the run from every chunk of every initiative that holds it, and says which chunks those were;
// another run's hold is left alone
func TestDetachRunEverywhere(t *testing.T) {
	ctx := context.Background()
	a := newTestEffort(t,
		waveobj.EffortChunk{Label: "a1", Status: "proposed"},
		waveobj.EffortChunk{Label: "a2", Status: "proposed"})
	b := newTestEffort(t, waveobj.EffortChunk{Label: "b1", Status: "proposed"})
	c := newTestEffort(t, waveobj.EffortChunk{Label: "c1", Status: "pending"})
	const run, other = "run:detach-many", "run:detach-other"
	if err := AttachRunToChunks(ctx, []waveobj.RunEffortRef{
		{EffortOID: a.OID, ChunkLabel: "a1"}, {EffortOID: a.OID, ChunkLabel: "a2"}, {EffortOID: b.OID, ChunkLabel: "b1"},
	}, run); err != nil {
		t.Fatal(err)
	}
	if err := AttachRunToChunk(ctx, c.OID, "c1", other); err != nil {
		t.Fatal(err)
	}

	got, err := DetachRunEverywhere(ctx, run)
	if err != nil {
		t.Fatal(err)
	}
	want := map[waveobj.RunEffortRef]bool{
		{EffortOID: a.OID, ChunkLabel: "a1"}: true, {EffortOID: a.OID, ChunkLabel: "a2"}: true, {EffortOID: b.OID, ChunkLabel: "b1"}: true,
	}
	if len(got) != len(want) {
		t.Fatalf("detached %+v, want the three chunks the run held", got)
	}
	for _, ref := range got {
		if !want[ref] {
			t.Fatalf("detached %+v, which the run did not hold", ref)
		}
	}
	for _, tc := range []struct{ oid, label string }{{a.OID, "a1"}, {a.OID, "a2"}, {b.OID, "b1"}} {
		if holdsRun(chunkOf(t, tc.oid, tc.label), run) {
			t.Fatalf("chunk %s still holds the run", tc.label)
		}
	}
	if !holdsRun(chunkOf(t, c.OID, "c1"), other) {
		t.Fatal("another run's hold was removed")
	}
	// the chunks stay pending: a release frees the run's hold, it does not decide the chunk's status
	if st := chunkOf(t, a.OID, "a1").Status; st != "pending" {
		t.Fatalf("a1 status = %q, want pending", st)
	}

	again, err := DetachRunEverywhere(ctx, run)
	if err != nil || len(again) != 0 {
		t.Fatalf("a second release finds %+v, %v; want nothing", again, err)
	}
}

// attachAgentRef puts an agent workref, as `wsh effort chunk attach --agent <id>` writes it, on a chunk.
func attachAgentRef(t *testing.T, oid, chunk, id string) {
	t.Helper()
	err := effortstore.Update(context.Background(), oid, func(e *waveobj.Effort) error {
		return jarvis.ApplyEffortOps(e, []wshrpc.EffortOp{{Op: "attachWork", Chunk: chunk, Kind: "agent", ORef: "agent:" + id}}, "", 1)
	})
	if err != nil {
		t.Fatal(err)
	}
}

func chunkNoteTexts(c waveobj.EffortChunk) string {
	var texts []string
	for _, n := range c.Notes {
		texts = append(texts, n.Text)
	}
	return strings.Join(texts, "\n")
}

// a closed worker's tab frees every workref that names it, by its full id or the 8 characters `wsh agents list` prints,
// on a chunk of any status; another agent's ref, a ref too short to name one tab and a run's are left alone
func TestDetachAgentEverywhere(t *testing.T) {
	ctx := context.Background()
	const tab = "7c4e91ab-5d2f-4a60-9b13-0e8f2c6d1a44"
	const short = "7c4e91ab"
	const other = "7c4e91ac-0000-4000-8000-000000000000"
	a := newTestEffort(t,
		waveobj.EffortChunk{Label: "a-active", Status: "active"},
		waveobj.EffortChunk{Label: "a-done", Status: "done"})
	b := newTestEffort(t,
		waveobj.EffortChunk{Label: "b-pending", Status: "pending"},
		waveobj.EffortChunk{Label: "b-other", Status: "pending"})
	attachAgentRef(t, a.OID, "a-active", tab)
	attachAgentRef(t, a.OID, "a-done", short)
	attachAgentRef(t, b.OID, "b-pending", short)
	attachAgentRef(t, b.OID, "b-other", other)
	attachAgentRef(t, b.OID, "b-other", "7c4e91a") // seven characters: names no one tab
	if err := AttachRunToChunk(ctx, b.OID, "b-other", "run:"+short); err != nil {
		t.Fatal(err)
	}

	if err := DetachAgentEverywhere(ctx, tab); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ oid, label, ref string }{
		{a.OID, "a-active", "agent:" + tab}, {a.OID, "a-done", "agent:" + short}, {b.OID, "b-pending", "agent:" + short},
	} {
		c := chunkOf(t, tc.oid, tc.label)
		if holdsRun(c, tc.ref) {
			t.Errorf("chunk %s still holds %s", tc.label, tc.ref)
		}
		if !strings.Contains(chunkNoteTexts(c), "detached: "+tc.ref) {
			t.Errorf("chunk %s has no detach note for %s: %q", tc.label, tc.ref, chunkNoteTexts(c))
		}
	}
	kept := chunkOf(t, b.OID, "b-other")
	for _, ref := range []string{"agent:" + other, "agent:7c4e91a", "run:" + short} {
		if !holdsRun(kept, ref) {
			t.Errorf("chunk b-other lost %s, which does not name the closed tab", ref)
		}
	}
	// the chunks keep the status they have: a closed worker frees its hold, it does not decide what became of the work
	for _, tc := range []struct{ oid, label, want string }{
		{a.OID, "a-active", "active"}, {a.OID, "a-done", "done"}, {b.OID, "b-pending", "pending"},
	} {
		if got := chunkOf(t, tc.oid, tc.label).Status; got != tc.want {
			t.Errorf("chunk %s is %q after the detach, want %q", tc.label, got, tc.want)
		}
	}

	notes := chunkNoteTexts(chunkOf(t, a.OID, "a-active"))
	if err := DetachAgentEverywhere(ctx, tab); err != nil {
		t.Fatalf("a second detach: %v", err)
	}
	if got := chunkNoteTexts(chunkOf(t, a.OID, "a-active")); got != notes {
		t.Errorf("a second detach added notes: %q, was %q", got, notes)
	}
}

// a tab that no chunk names changes nothing
func TestDetachAgentEverywhereWithNoHolder(t *testing.T) {
	e := newTestEffort(t, waveobj.EffortChunk{Label: "c1", Status: "pending"})
	attachAgentRef(t, e.OID, "c1", "aaaaaaaa-1111-4000-8000-000000000000")
	if err := DetachAgentEverywhere(context.Background(), "bbbbbbbb-2222-4000-8000-000000000000"); err != nil {
		t.Fatal(err)
	}
	if !holdsRun(chunkOf(t, e.OID, "c1"), "agent:aaaaaaaa-1111-4000-8000-000000000000") {
		t.Fatal("another tab's ref was removed")
	}
}

// a run that takes proposed chunks makes them count: the doubling check-in is raised then, not at the next mutate
func TestAttachRunToChunksRaisesTheConductorCheckIn(t *testing.T) {
	ctx := context.Background()
	e := newTestEffort(t,
		waveobj.EffortChunk{Label: "p1", Status: "pending"},
		waveobj.EffortChunk{Label: "p2", Status: "pending"},
		waveobj.EffortChunk{Label: "x1", Status: "proposed"},
		waveobj.EffortChunk{Label: "x2", Status: "proposed"})
	if err := effortstore.Update(ctx, e.OID, func(s *waveobj.Effort) error {
		s.Conductor = &waveobj.EffortConductor{HandoffTs: 9, Baseline: 2}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	err := AttachRunToChunks(ctx, []waveobj.RunEffortRef{
		{EffortOID: e.OID, ChunkLabel: "x1"},
		{EffortOID: e.OID, ChunkLabel: "x2"},
	}, "run:checkin")
	if err != nil {
		t.Fatal(err)
	}
	got, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Conductor.CheckIn {
		t.Fatalf("four counted chunks on a baseline of 2 raise the check-in, got %+v", got.Conductor)
	}
}
