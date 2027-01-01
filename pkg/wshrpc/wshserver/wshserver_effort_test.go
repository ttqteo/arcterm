package wshserver

import (
	"context"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jarvisstate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func cleanupEffort(t *testing.T, oid string) {
	t.Helper()
	t.Cleanup(func() {
		if err := effortstore.Delete(context.Background(), oid); err != nil {
			t.Errorf("cleanup effort: %v", err)
		}
	})
}

func TestEffortCreateAndMutateRoundTrip(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{
		Title: "Scenario gate clearance", Ticket: "SIEM-1662",
		Chunks: []wshrpc.CommandEffortChunkSeed{{Label: "Phase 1"}, {Label: "Phase 2", Owner: "soc"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, rtn.EffortOID)

	got, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: rtn.EffortOID,
		Ops: []wshrpc.EffortOp{
			{Op: "setChunkStatus", Chunk: "Phase 1", Status: "done"},
			{Op: "addChunk", Label: "Phase 3"},
			{Op: "advance"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.Effort.Chunks[0].Status != "done" || got.Effort.Chunks[1].Status != "active" || len(got.Effort.Chunks) != 3 {
		t.Fatalf("mutate result: %+v", got.Effort.Chunks)
	}
}

// an idea saved from a passage in Chat starts with that passage as your note, holding the agent it came from; one
// created with no note keeps the "effort created" trail note
func TestEffortCreateWithANoteWritesItAsTheFirstNote(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	for name, tc := range map[string]struct {
		note, session string
		want          waveobj.EffortNote
	}{
		"with a note":  {note: "  From agent \"loom\"\n\n> retry the push  ", session: "agent:t1", want: waveobj.EffortNote{Text: "From agent \"loom\"\n\n> retry the push", Author: "you", Session: "agent:t1"}},
		"with no note": {want: waveobj.EffortNote{Text: "effort created"}},
		"a blank note": {note: " \n ", session: "agent:t1", want: waveobj.EffortNote{Text: "effort created"}},
	} {
		rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "Retry the push", Note: tc.note, NoteSession: tc.session})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		cleanupEffort(t, rtn.EffortOID)
		e, err := effortstore.Get(ctx, rtn.EffortOID)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(e.Notes) != 1 {
			t.Fatalf("%s: notes = %+v, want one", name, e.Notes)
		}
		got := e.Notes[0]
		got.Ts = 0
		if got != tc.want {
			t.Errorf("%s: first note = %+v, want %+v", name, got, tc.want)
		}
	}
}

// agentBlock makes a block in a tab of its own, the terminal an agent runs `wsh effort` from, and returns the block's
// oref and its tab's id.
func agentBlock(t *testing.T) (blockORef, tabID string) {
	t.Helper()
	ctx := context.Background()
	tabID, blockID := uuid.NewString(), uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabID, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blockID, ParentORef: "tab:" + tabID}); err != nil {
		t.Fatal(err)
	}
	return "block:" + blockID, tabID
}

// agentBlockWithTranscript is agentBlock for an agent whose block reports a transcript file.
func agentBlockWithTranscript(t *testing.T, transcript string) (blockORef, tabID string) {
	t.Helper()
	blockORef, tabID = agentBlock(t)
	oref, err := waveobj.ParseORef(blockORef)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := wstore.UpdateObjectMeta(context.Background(), oref,
		waveobj.MetaMapType{waveobj.MetaKey_AgentTranscriptPath: transcript}, false); err != nil {
		t.Fatal(err)
	}
	return blockORef, tabID
}

// Every note an agent writes from a terminal names the conversation too: the stem of its block's transcript file, the id a
// past session is reopened by. A block with no transcript yet names none, and the session stays the tab as before.
func TestAgentAuthorConversation(t *testing.T) {
	ctx := context.Background()
	for name, tc := range map[string]struct{ transcript, want string }{
		"a posix path":      {"/home/me/.claude/projects/p/3f0c9a2e-1111-4222-8333-444455556666.jsonl", "3f0c9a2e-1111-4222-8333-444455556666"},
		"a windows path":    {`C:\Users\me\.claude\projects\p\abc-123.jsonl`, "abc-123"},
		"no extension":      {"/t/just-a-name", "just-a-name"},
		"no transcript yet": {"", ""},
	} {
		block, tabID := agentBlockWithTranscript(t, tc.transcript)
		by := agentAuthorForBlock(ctx, block)
		if by.Who != "agent" || by.Session != "agent:"+tabID || by.Conversation != tc.want {
			t.Errorf("%s: author = %+v, want an agent on agent:%s in conversation %q", name, by, tabID, tc.want)
		}
	}
	// a block that is gone has no tab and no conversation, as before
	if by := agentAuthorForBlock(ctx, "block:"+uuid.NewString()); by.Who != "agent" || by.Session != "" || by.Conversation != "" {
		t.Errorf("an unknown block: author = %+v, want a bare agent", by)
	}
}

// addChunk's op note is the chunk's first note. From a terminal the server derives where it came from (the tab and the
// conversation of the calling block) and ignores what the op claims; from the cockpit ("you") the op names them.
func TestAddChunkFirstNote(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	newEffort := func() string {
		rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "Leave it for later " + uuid.NewString()[:8]})
		if err != nil {
			t.Fatal(err)
		}
		cleanupEffort(t, rtn.EffortOID)
		return rtn.EffortOID
	}
	add := func(data wshrpc.CommandEffortMutateData) waveobj.EffortChunk {
		t.Helper()
		got, err := ws.EffortMutateCommand(ctx, data)
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Effort.Chunks) != 1 {
			t.Fatalf("chunks: %+v", got.Effort.Chunks)
		}
		return got.Effort.Chunks[0]
	}
	op := wshrpc.EffortOp{Op: "addChunk", Label: "Push DEV", Later: true, Note: "> push DEV first\n\nFrom the chat.",
		Session: "agent:claimed", Conversation: "claimed-conv"}

	// the cockpit: Author "you" and no terminal, so the op names the agent session and the conversation
	c := add(wshrpc.CommandEffortMutateData{EffortOID: newEffort(), Author: "you", Ops: []wshrpc.EffortOp{op}})
	if !c.Later || len(c.Notes) != 1 {
		t.Fatalf("a cockpit add: %+v", c)
	}
	if n := c.Notes[0]; n.Text != op.Note || n.Author != "you" || n.Session != "agent:claimed" || n.Conversation != "claimed-conv" || n.Run != "" {
		t.Errorf("the cockpit's first note: %+v", n)
	}

	// a terminal: the calling block's tab and transcript, whatever the op claims
	block, tabID := agentBlockWithTranscript(t, "/projects/p/real-conv.jsonl")
	c = add(wshrpc.CommandEffortMutateData{EffortOID: newEffort(), SourceBlock: block, Author: "you", Ops: []wshrpc.EffortOp{op}})
	if len(c.Notes) != 1 {
		t.Fatalf("a terminal add: %+v", c)
	}
	if n := c.Notes[0]; n.Author != "agent" || n.Session != "agent:"+tabID || n.Conversation != "real-conv" {
		t.Errorf("a terminal's first note: %+v, want agent on agent:%s in real-conv, not the op's claim", n, tabID)
	}

	// neither "you" nor a terminal: the op's claim is not taken on trust
	c = add(wshrpc.CommandEffortMutateData{EffortOID: newEffort(), Author: "agent", Ops: []wshrpc.EffortOp{op}})
	if len(c.Notes) != 1 || c.Notes[0].Author != "" || c.Notes[0].Session != "" || c.Notes[0].Conversation != "" {
		t.Errorf("an unattributed add: notes %+v, want a note with no origin", c.Notes)
	}
}

// createWithSeeds runs `effort create` for two seeded chunks and returns the stored effort.
func createWithSeeds(t *testing.T, proposed bool, sourceBlock string) *waveobj.Effort {
	t.Helper()
	ctx := context.Background()
	rtn, err := (&WshServer{}).EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{
		Title:       "Standing bugs " + uuid.NewString()[:8],
		Chunks:      []wshrpc.CommandEffortChunkSeed{{Label: "flaky scenario step"}, {Label: "stale doc line"}},
		Proposed:    proposed,
		SourceBlock: sourceBlock,
	})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, rtn.EffortOID)
	e, err := effortstore.Get(ctx, rtn.EffortOID)
	if err != nil {
		t.Fatal(err)
	}
	if len(e.Chunks) != 2 {
		t.Fatalf("chunks: %+v", e.Chunks)
	}
	return e
}

// `wsh effort create --proposed` from an agent's terminal seeds proposals, each with the "proposed" note that keeps
// the proposer's session, as `chunk add --proposed` writes it.
func TestEffortCreateProposedSeedsProposalsWithTheSessionNote(t *testing.T) {
	block, tabID := agentBlock(t)
	e := createWithSeeds(t, true, block)
	for _, c := range e.Chunks {
		if c.Status != "proposed" {
			t.Errorf("chunk %q is %q, want proposed", c.Label, c.Status)
		}
		var proposed []waveobj.EffortNote
		for _, n := range c.Notes {
			if n.Text == jarvis.ProposedNote {
				proposed = append(proposed, n)
			}
		}
		if len(proposed) != 1 {
			t.Fatalf("chunk %q has %d proposed notes: %+v", c.Label, len(proposed), c.Notes)
		}
		if n := proposed[0]; n.Session != "agent:"+tabID || n.Author != "agent" || n.Run != "" || n.Ts == 0 {
			t.Errorf("chunk %q note: %+v, want agent session agent:%s and no run", c.Label, n, tabID)
		}
		if jarvis.ProposalRun(c) != "" {
			t.Errorf("chunk %q names run %q though its tab belongs to none", c.Label, jarvis.ProposalRun(c))
		}
	}
	// proposals stay out of the initiative's Total until accepted
	if got := jarvisstate.EffortSummaryOf(e); got.Total != 0 {
		t.Errorf("total %d, want 0 until the proposals are accepted", got.Total)
	}
}

// a seeded proposal's note names the conversation too, as every agent note does
func TestEffortCreateProposedNamesTheConversation(t *testing.T) {
	block, _ := agentBlockWithTranscript(t, "/projects/p/conv-77.jsonl")
	e := createWithSeeds(t, true, block)
	for _, c := range e.Chunks {
		if len(c.Notes) != 1 || c.Notes[0].Conversation != "conv-77" {
			t.Errorf("chunk %q notes: %+v, want one proposed note in conversation conv-77", c.Label, c.Notes)
		}
	}
}

// a run's lead creating an initiative names its run on every seeded proposal: that is what makes them To review's
func TestEffortCreateProposedNamesTheRunOfTheTab(t *testing.T) {
	ctx := context.Background()
	ch, err := wstore.CreateChannel(ctx, "effort-create-proposed", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	block, tabID := agentBlock(t)
	run := jarvis.NewRun("goal", "ws-1", ch.ProjectPath, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
	run.Phases[0].WorkerOrefs = []string{"tab:" + tabID}
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatal(err)
	}
	e := createWithSeeds(t, true, block)
	for _, c := range e.Chunks {
		if got := jarvis.ProposalRun(c); got != "run:"+run.ID {
			t.Errorf("chunk %q proposal names run %q, want run:%s", c.Label, got, run.ID)
		}
	}
}

// without --proposed the seeded chunks are plain pending work with no "proposed" note, whoever runs the command
func TestEffortCreateWithoutProposedKeepsTheChunksPending(t *testing.T) {
	block, _ := agentBlock(t)
	for name, src := range map[string]string{"from an agent's terminal": block, "with no terminal": ""} {
		e := createWithSeeds(t, false, src)
		for _, c := range e.Chunks {
			if c.Status != "pending" {
				t.Errorf("%s: chunk %q is %q, want pending", name, c.Label, c.Status)
			}
			for _, n := range c.Notes {
				if n.Text == jarvis.ProposedNote {
					t.Errorf("%s: chunk %q has a proposed note: %+v", name, c.Label, n)
				}
			}
		}
	}
}

// with no terminal there is no session to keep: the chunks are still proposed, with no note, as `chunk add --proposed`
// from the cockpit is
func TestEffortCreateProposedWithNoTerminalWritesNoNote(t *testing.T) {
	e := createWithSeeds(t, true, "")
	for _, c := range e.Chunks {
		if c.Status != "proposed" || len(c.Notes) != 0 {
			t.Errorf("chunk %q: status %q, notes %+v; want proposed with none", c.Label, c.Status, c.Notes)
		}
	}
}

func TestEffortCreateValidation(t *testing.T) {
	ws := &WshServer{}
	_, err := ws.EffortCreateCommand(context.Background(), wshrpc.CommandEffortCreateData{
		Title:  "",
		Chunks: []wshrpc.CommandEffortChunkSeed{{Label: "x"}},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-INVALID-TITLE") {
		t.Fatalf("want EC-INVALID-TITLE, got %v", err)
	}
	_, err = ws.EffortCreateCommand(context.Background(), wshrpc.CommandEffortCreateData{
		Title:  "dup",
		Chunks: []wshrpc.CommandEffortChunkSeed{{Label: "a"}, {Label: "a"}},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-DUPLICATE-LABEL") {
		t.Fatalf("want EC-DUPLICATE-LABEL, got %v", err)
	}
}

func TestEffortMutateAtomicBatchRejected(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "atomic"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, rtn.EffortOID)
	_, err = ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: rtn.EffortOID,
		Ops: []wshrpc.EffortOp{
			{Op: "rename", Title: "should-not-stick"},
			{Op: "setChunkStatus", Chunk: "nope", Status: "done"},
		},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-UNKNOWN-CHUNK") {
		t.Fatalf("want EC-UNKNOWN-CHUNK, got %v", err)
	}
	got, gerr := effortstore.Get(ctx, rtn.EffortOID)
	if gerr != nil {
		t.Fatal(gerr)
	}
	if got.Title != "atomic" {
		t.Fatalf("batch not atomic: %+v", got)
	}
}

// The person moving a blocked chunk back to work owes the initiative's conductor a line. What the conductor changes
// itself owes it nothing, and neither does an initiative whose conductor has not been handed its kickoff yet.
func TestEffortMutateQueuesAnUnblockForTheConductor(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	conductorBlock, conductorTab := agentBlock(t)
	otherBlock, _ := agentBlock(t)
	unblocked := "initiative: chunk unblocked: a"

	cases := []struct {
		name      string
		conductor *waveobj.EffortConductor
		from      wshrpc.CommandEffortMutateData // who mutates: the terminal, or the cockpit's "you"
		want      []string
	}{
		{"the person's unblock", &waveobj.EffortConductor{Tab: conductorTab, HandoffTs: 1}, wshrpc.CommandEffortMutateData{Author: "you"}, []string{unblocked}},
		{"the conductor's own unblock", &waveobj.EffortConductor{Tab: conductorTab, HandoffTs: 1}, wshrpc.CommandEffortMutateData{SourceBlock: conductorBlock}, nil},
		{"another agent's unblock", &waveobj.EffortConductor{Tab: conductorTab, HandoffTs: 1}, wshrpc.CommandEffortMutateData{SourceBlock: otherBlock}, []string{unblocked}},
		{"a conductor still in its kickoff", &waveobj.EffortConductor{Tab: conductorTab}, wshrpc.CommandEffortMutateData{Author: "you"}, nil},
		{"an initiative driven by the person", nil, wshrpc.CommandEffortMutateData{Author: "you"}, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{
				Title:  "Unblock " + uuid.NewString()[:8],
				Chunks: []wshrpc.CommandEffortChunkSeed{{Label: "a"}, {Label: "b"}},
			})
			if err != nil {
				t.Fatal(err)
			}
			cleanupEffort(t, rtn.EffortOID)
			err = effortstore.Update(ctx, rtn.EffortOID, func(e *waveobj.Effort) error {
				e.Conductor = tc.conductor
				e.Chunks[0].Status = "blocked"
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}

			data := tc.from
			data.EffortOID = rtn.EffortOID
			data.Ops = []wshrpc.EffortOp{{Op: "setChunkStatus", Chunk: "a", Status: "active"}}
			if _, err := ws.EffortMutateCommand(ctx, data); err != nil {
				t.Fatal(err)
			}
			e, err := effortstore.Get(ctx, rtn.EffortOID)
			if err != nil {
				t.Fatal(err)
			}
			if e.Chunks[0].Status != "active" {
				t.Fatalf("the mutation did not apply: %+v", e.Chunks[0])
			}
			var got []string
			if e.Conductor != nil {
				got = e.Conductor.Pending
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("Pending = %q, want %q", got, tc.want)
			}

			// a change that leaves no chunk newly unblocked owes nothing more
			data.Ops = []wshrpc.EffortOp{{Op: "setChunkStatus", Chunk: "b", Status: "active"}}
			if _, err := ws.EffortMutateCommand(ctx, data); err != nil {
				t.Fatal(err)
			}
			e, err = effortstore.Get(ctx, rtn.EffortOID)
			if err != nil {
				t.Fatal(err)
			}
			got = nil
			if e.Conductor != nil {
				got = e.Conductor.Pending
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("after an unrelated change Pending = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestEffortMutateUnknownEffort(t *testing.T) {
	ws := &WshServer{}
	_, err := ws.EffortMutateCommand(context.Background(), wshrpc.CommandEffortMutateData{
		EffortOID: "00000000-0000-0000-0000-000000000000",
		Ops:       []wshrpc.EffortOp{{Op: "rename", Title: "x"}},
	})
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("want not-found error, got %v", err)
	}
}

func TestEffortLinkParentValidation(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	parent, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "parent"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, parent.EffortOID)
	child, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "child"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, child.EffortOID)
	// self-link rejected
	_, err = ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: parent.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "link", ParentOID: parent.EffortOID}},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-BAD-PARENT") {
		t.Fatalf("want EC-BAD-PARENT, got %v", err)
	}
	// unknown parent rejected
	_, err = ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: child.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "link", ParentOID: "00000000-0000-0000-0000-000000000000"}},
	})
	if err == nil || !strings.Contains(err.Error(), "EC-BAD-PARENT") {
		t.Fatalf("want EC-BAD-PARENT, got %v", err)
	}
	// valid link
	_, err = ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: child.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "link", ParentOID: parent.EffortOID}},
	})
	if err != nil {
		t.Fatal(err)
	}
}

// the check-in is code's count: every mutate of a handed-off conductor's initiative reads the chunks that count
// (conductor.ChunkTotal) against twice the hand-off's baseline, whichever op moved them, and sends no line
func TestEffortMutateCheckIn(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	ws := &WshServer{}
	mutate := func(t *testing.T, oid string, ops ...wshrpc.EffortOp) *waveobj.EffortConductor {
		t.Helper()
		rtn, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{EffortOID: oid, Ops: ops})
		if err != nil {
			t.Fatal(err)
		}
		stored := conductorOf(t, oid)
		if (stored == nil) != (rtn.Effort.Conductor == nil) || (stored != nil && stored.CheckIn != rtn.Effort.Conductor.CheckIn) {
			t.Fatalf("the reply says conductor %+v, the store %+v", rtn.Effort.Conductor, stored)
		}
		return stored
	}
	add := func(label string) wshrpc.EffortOp { return wshrpc.EffortOp{Op: "addChunk", Label: label} }

	t.Run("the chunk that reaches twice the baseline raises it", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", HandoffTs: 5, Baseline: 2, Pending: []string{"initiative: x"}})
		if c := mutate(t, oid, add("c")); c.CheckIn {
			t.Fatal("3 chunks against a baseline of 2 raised the check-in")
		}
		c := mutate(t, oid, add("d"))
		if !c.CheckIn {
			t.Fatal("4 chunks against a baseline of 2 did not raise the check-in")
		}
		if !slices.Equal(c.Pending, []string{"initiative: x"}) {
			t.Errorf("Pending = %q: the check-in sends no line, the conductor meets the refusal at its next start", c.Pending)
		}
		w := newTabWorld(t)
		w.conductor("cond", oid)
		if err := refuseBrakedStart(ctx, "cond"); err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-CHECKIN") {
			t.Errorf("the next start = %v, want EC-CONDUCTOR-CHECKIN", err)
		}
	})

	t.Run("an accepted proposal counts, a proposed chunk does not", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", HandoffTs: 5, Baseline: 2})
		proposed := func(label string) wshrpc.EffortOp {
			return wshrpc.EffortOp{Op: "addChunk", Label: label, Status: "proposed"}
		}
		if c := mutate(t, oid, proposed("c"), proposed("d")); c.CheckIn {
			t.Fatal("two proposals raised the check-in")
		}
		accept := func(label string) wshrpc.EffortOp {
			return wshrpc.EffortOp{Op: "setChunkStatus", Chunk: label, Status: "pending"}
		}
		if c := mutate(t, oid, accept("c")); c.CheckIn {
			t.Fatal("3 counted chunks raised the check-in")
		}
		if c := mutate(t, oid, accept("d")); !c.CheckIn {
			t.Fatal("accepting the proposal that makes 4 did not raise the check-in")
		}
	})

	t.Run("a chunk saved for later does not count", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", HandoffTs: 5, Baseline: 2})
		later := func(label string) wshrpc.EffortOp { return wshrpc.EffortOp{Op: "addChunk", Label: label, Later: true} }
		if c := mutate(t, oid, later("c"), later("d")); c.CheckIn {
			t.Fatal("two later chunks raised the check-in")
		}
		if c := mutate(t, oid, wshrpc.EffortOp{Op: "setChunkLater", Chunk: "c", Later: false}, wshrpc.EffortOp{Op: "setChunkLater", Chunk: "d", Later: false}); !c.CheckIn {
			t.Fatal("taking both off the later list, 4 counted chunks, did not raise the check-in")
		}
	})

	t.Run("any op reads the count, and a pause does not stop the check-in", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", HandoffTs: 5, Baseline: 1, PausedTs: 9})
		if c := mutate(t, oid, wshrpc.EffortOp{Op: "appendNote", Chunk: "a", Note: "a note moves no chunk"}); !c.CheckIn {
			t.Fatal("2 chunks against a baseline of 1 did not raise the check-in on an unrelated op")
		}
	})

	t.Run("a stopped record is not raised again, nor one in its kickoff or finished, nor one with no conductor", func(t *testing.T) {
		for name, record := range map[string]*waveobj.EffortConductor{
			"stopped":        {Tab: "t", HandoffTs: 5, Baseline: 2, Stopped: true},
			"in its kickoff": {Tab: "t"},
			"finished":       {Tab: "t", HandoffTs: 5, Baseline: 2, Finished: true},
			"no conductor":   nil,
		} {
			oid := newConductorEffort(t, record)
			if c := mutate(t, oid, add("c"), add("d"), add("e")); c != nil && c.CheckIn {
				t.Errorf("%s: the check-in was raised", name)
			}
		}
	})

	t.Run("a record at its check-in stays there", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", HandoffTs: 5, Baseline: 2, CheckIn: true})
		if c := mutate(t, oid, add("c")); !c.CheckIn {
			t.Fatal("a mutate cleared the check-in; only the person's Keep going or Stop does")
		}
	})
}

func TestEffortListAndGet(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	rtn, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "listed", Project: "proj-a"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, rtn.EffortOID)
	archived, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "archived"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, archived.EffortOID)
	if _, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: archived.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "setStatus", Status: "archived"}},
	}); err != nil {
		t.Fatal(err)
	}
	list, err := ws.EffortListCommand(ctx, wshrpc.CommandEffortListData{})
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range list.Efforts {
		if s.ORef == "effort:"+archived.EffortOID {
			t.Fatalf("archived effort leaked into list: %+v", list.Efforts)
		}
	}
	// get works for archived
	got, err := ws.EffortGetCommand(ctx, wshrpc.CommandEffortGetData{EffortOID: archived.EffortOID})
	if err != nil {
		t.Fatal(err)
	}
	if got.Effort.Status != "archived" {
		t.Fatalf("get: %+v", got.Effort)
	}
}

// a blocked chunk's row in the Brief has no attention item to read the other machine off, only the summary. The Brief
// reads its summaries from JarvisStateCommand, everything else from EffortListCommand: both must carry the name.
func TestEffortListNamesAnotherMachine(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	other := map[string]string{"windows": "darwin"}[runtime.GOOS]
	want := "Mac"
	if other == "" {
		other, want = "windows", "Windows"
	}
	there, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "over there"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, there.EffortOID)
	here, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "no conductor"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, here.EffortOID)
	if err := effortstore.Update(ctx, there.EffortOID, func(e *waveobj.Effort) error {
		e.Conductor = &waveobj.EffortConductor{Machine: "another", MachineOS: other}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	list, err := ws.EffortListCommand(ctx, wshrpc.CommandEffortListData{})
	if err != nil {
		t.Fatal(err)
	}
	state, err := ws.JarvisStateCommand(ctx, wshrpc.CommandJarvisStateData{})
	if err != nil {
		t.Fatal(err)
	}
	for from, efforts := range map[string][]wshrpc.EffortSummary{"effortlist": list.Efforts, "jarvisstate": state.State.Efforts} {
		got := map[string]string{}
		for _, s := range efforts {
			got[s.ORef] = s.Elsewhere
		}
		if got["effort:"+there.EffortOID] != want || got["effort:"+here.EffortOID] != "" {
			t.Errorf("%s: elsewhere = %v, want %q for %s alone", from, got, want, there.EffortOID)
		}
	}
}

func TestEffortListIncludeArchived(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	active, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "still going"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, active.EffortOID)
	archived, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "put away"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, archived.EffortOID)
	if _, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: archived.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "setStatus", Status: "archived"}},
	}); err != nil {
		t.Fatal(err)
	}
	list, err := ws.EffortListCommand(ctx, wshrpc.CommandEffortListData{IncludeArchived: true})
	if err != nil {
		t.Fatal(err)
	}
	var sawActive, sawArchived bool
	for _, s := range list.Efforts {
		switch s.ORef {
		case "effort:" + active.EffortOID:
			sawActive = true
		case "effort:" + archived.EffortOID:
			sawArchived = true
		}
	}
	if !sawArchived {
		t.Fatalf("includearchived did not return the archived effort: %+v", list.Efforts)
	}
	if !sawActive {
		t.Fatalf("includearchived dropped the active effort: %+v", list.Efforts)
	}
}

// `wsh effort list` prints ids as effort:<oid>, so that form arrives wherever an id does; it must be
// stored bare, since every reader rebuilds the oref by prefixing
func TestEffortParentInORefFormIsStoredBare(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	parent, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "parent"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, parent.EffortOID)
	prefixed := "effort:" + parent.EffortOID

	created, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "created child", ParentOID: prefixed})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, created.EffortOID)
	got, err := effortstore.Get(ctx, created.EffortOID)
	if err != nil {
		t.Fatal(err)
	}
	if got.ParentOID != parent.EffortOID {
		t.Fatalf("create: ParentOID = %q, want %q", got.ParentOID, parent.EffortOID)
	}

	linked, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "linked child"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, linked.EffortOID)
	rtn, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
		EffortOID: linked.EffortOID,
		Ops:       []wshrpc.EffortOp{{Op: "link", ParentOID: prefixed}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if rtn.Effort.ParentOID != parent.EffortOID {
		t.Fatalf("link: ParentOID = %q, want %q", rtn.Effort.ParentOID, parent.EffortOID)
	}
}

func TestEffortSelfLinkRejectedAcrossIDForms(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	e, err := ws.EffortCreateCommand(ctx, wshrpc.CommandEffortCreateData{Title: "self"})
	if err != nil {
		t.Fatal(err)
	}
	cleanupEffort(t, e.EffortOID)
	prefixed := "effort:" + e.EffortOID
	for _, c := range [][2]string{{prefixed, e.EffortOID}, {e.EffortOID, prefixed}} {
		_, err := ws.EffortMutateCommand(ctx, wshrpc.CommandEffortMutateData{
			EffortOID: c[0],
			Ops:       []wshrpc.EffortOp{{Op: "link", ParentOID: c[1]}},
		})
		if err == nil || !strings.Contains(err.Error(), "EC-BAD-PARENT") {
			t.Fatalf("link %s --parent %s: want EC-BAD-PARENT, got %v", c[0], c[1], err)
		}
	}
}
