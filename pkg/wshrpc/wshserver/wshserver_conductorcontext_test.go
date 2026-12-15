// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// conductorCompactWorld scripts what compactConductorFirst reads and calls: the context share each block reported, and the
// compaction send. The conductor is a claude row with a control stream.
type conductorCompactWorld struct {
	pct      map[string]float64 // by block oref
	sent     []compactSend
	sendOK   bool
	conducts *agentRow
}

type compactSend struct{ blockId, instructions string }

func newConductorCompactWorld(t *testing.T) *conductorCompactWorld {
	t.Helper()
	w := &conductorCompactWorld{
		pct:    map[string]float64{},
		sendOK: true,
		conducts: &agentRow{
			AgentInfo: wshrpc.AgentInfo{TabId: agentsTabA, Name: "conductor", Harness: "claude", State: wshrpc.AgentsState_Idle},
			blockId:   agentsBlockA,
			hasStream: true,
		},
	}
	swap(t, &compacts, map[string]pendingCompact{})
	swap(t, &compactsGaveUp, map[string]time.Time{})
	swap(t, &conductorCompacted, map[string]bool{})
	swap(t, &conductorContextPct, func(blockORef string) (float64, bool) {
		pct, ok := w.pct[blockORef]
		return pct, ok
	})
	swap(t, &sendCompact, func(blockId, instructions string, now bool) bool {
		if now {
			// a conductor's held send waits on it: refused mid-turn, it runs once the turn ends rather than not at all
			t.Errorf("the conductor's compaction asked now or not at all, want it queued behind a running turn")
		}
		w.sent = append(w.sent, compactSend{blockId, instructions})
		return w.sendOK
	})
	return w
}

func (w *conductorCompactWorld) share(pct float64) { w.pct[blockORef(agentsBlockA)] = pct }

func (w *conductorCompactWorld) ask(boundary bool) bool {
	return compactConductorFirst(context.Background(), w.conducts, boundary)
}

func TestCompactConductorFirstSendsTheConductorsCompactionAtABoundary(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(30)
	before := time.Now()
	if !w.ask(true) {
		t.Fatal("a conductor at 30% before a boundary send was not held for its compaction")
	}
	if len(w.sent) != 1 || w.sent[0] != (compactSend{agentsBlockA, conductor.CompactInstructions}) {
		t.Fatalf("compactions sent = %+v, want one with the conductor's keep and drop text", w.sent)
	}
	pc, ok := compactPending(agentsBlockA, time.Now())
	if !ok {
		t.Fatal("the compaction is not pending, so nothing waits for it")
	}
	if pc.then != agentsleep.SleepAfterNone || pc.force || pc.sent.Before(before) {
		t.Errorf("pending = %+v, want one sent now that sleeps nothing after it", pc)
	}
	if !conductorCompacted[agentsBlockA] {
		t.Error("the compaction is not marked as the conductor's, so the next ask cannot tell it from the sleep loop's")
	}
}

func TestCompactConductorFirstAnyPromptOnlyFromTheHigherShare(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(39.9)
	if w.ask(false) || len(w.sent) != 0 {
		t.Fatalf("a send that is no boundary compacted at 39.9%%: held, sent %+v", w.sent)
	}
	w.share(40)
	if !w.ask(false) || len(w.sent) != 1 {
		t.Fatalf("a send that is no boundary was not held at 40%%: sent %+v", w.sent)
	}
}

func TestCompactConductorFirstLeavesAConductorBelowTheThresholdAlone(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(29.9)
	if w.ask(true) || len(w.sent) != 0 {
		t.Fatalf("a conductor at 29.9%% was compacted at a boundary: sent %+v", w.sent)
	}
	if _, pending := compactPending(agentsBlockA, time.Now()); pending || conductorCompacted[agentsBlockA] {
		t.Error("a compaction was recorded that was never sent")
	}
}

func TestCompactConductorFirstCompactsNothingWhenTheShareIsUnknown(t *testing.T) {
	w := newConductorCompactWorld(t) // no share reported: after a restart, or before the first statusline
	if w.ask(true) || w.ask(false) || len(w.sent) != 0 {
		t.Fatalf("a conductor with an unknown share was compacted: sent %+v", w.sent)
	}
}

func TestCompactConductorFirstClaudeWithAStreamOnly(t *testing.T) {
	for name, edit := range map[string]func(*agentRow){
		"another harness": func(r *agentRow) { r.Harness = "pi" },
		"no stream":       func(r *agentRow) { r.hasStream = false },
	} {
		t.Run(name, func(t *testing.T) {
			w := newConductorCompactWorld(t)
			w.share(90)
			edit(w.conducts)
			if w.ask(true) || len(w.sent) != 0 {
				t.Fatalf("%s: held for a compaction it cannot take: sent %+v", name, w.sent)
			}
		})
	}
}

func TestCompactConductorFirstHoldsWhileItsCompactionIsPending(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(55)
	if !w.ask(true) {
		t.Fatal("the first ask did not hold")
	}
	for range 3 {
		if !w.ask(true) || !w.ask(false) {
			t.Fatal("an ask while the compaction is pending did not hold")
		}
	}
	if len(w.sent) != 1 {
		t.Fatalf("compactions sent = %d, want the one: a held send must not send a second", len(w.sent))
	}
}

func TestCompactConductorFirstLetsTheSendGoOnceTheCompactionLanded(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(55)
	if !w.ask(true) {
		t.Fatal("the first ask did not hold")
	}
	// the sleep loop reads the landing in the transcript and drops the pending compaction
	dropCompactPending(agentsBlockA)
	// the statusline has not reported the new, smaller share yet: the send still goes, whatever the share is
	if w.ask(true) {
		t.Fatal("a landed compaction still held the send")
	}
	if len(w.sent) != 1 || conductorCompacted[agentsBlockA] {
		t.Fatalf("sent %+v, marked %v: the landed compaction's mark must clear without a second compaction", w.sent, conductorCompacted[agentsBlockA])
	}
	// the next send reads the share anew: still high, so it is held for another compaction
	if !w.ask(true) || len(w.sent) != 2 {
		t.Fatalf("the send after the landing did not read the share anew: sent %+v", w.sent)
	}
	// and below the threshold it goes
	dropCompactPending(agentsBlockA)
	w.ask(true) // clears the mark
	w.share(12)
	if w.ask(true) || len(w.sent) != 2 {
		t.Fatalf("a compacted conductor at 12%% was held: sent %+v", w.sent)
	}
}

func TestCompactConductorFirstLetsTheSendGoWhenTheCompactionGaveUp(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(55)
	if !w.ask(true) {
		t.Fatal("the first ask did not hold")
	}
	// a compaction that never lands is dropped by compactPending once it is older than agentsleep.CompactGiveUp
	setCompactPending(agentsBlockA, pendingCompact{sent: time.Now().Add(-agentsleep.CompactGiveUp - time.Minute), then: agentsleep.SleepAfterNone})
	if w.ask(true) {
		t.Fatal("a compaction that gave up held the send for ever")
	}
	if len(w.sent) != 1 || conductorCompacted[agentsBlockA] {
		t.Fatalf("sent %+v, marked %v: giving up clears the mark and sends nothing more", w.sent, conductorCompacted[agentsBlockA])
	}
}

func TestCompactConductorFirstHoldsNothingWhenTheCompactionIsNotTaken(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(55)
	w.sendOK = false // the mod took no compaction over its stream
	if w.ask(true) {
		t.Fatal("a compaction that was not taken held the send")
	}
	if len(w.sent) != 1 {
		t.Fatalf("sent %+v, want the one attempt", w.sent)
	}
	if _, pending := compactPending(agentsBlockA, time.Now()); pending || conductorCompacted[agentsBlockA] {
		t.Error("a compaction that was not taken is recorded as pending")
	}
	// the next ask tries again
	w.sendOK = true
	if !w.ask(true) || len(w.sent) != 2 {
		t.Fatalf("the next ask did not retry: sent %+v", w.sent)
	}
}

func TestCompactConductorFirstTracksEachConductorByItsBlock(t *testing.T) {
	w := newConductorCompactWorld(t)
	w.share(55)
	other := *w.conducts
	other.blockId = agentsBlockB
	if !w.ask(true) {
		t.Fatal("the first conductor was not held")
	}
	// a second conductor below the threshold is not held by the first one's compaction
	if compactConductorFirst(context.Background(), &other, true) {
		t.Fatal("a conductor with no share was held by another's compaction")
	}
	w.pct[blockORef(agentsBlockB)] = 60
	if !compactConductorFirst(context.Background(), &other, true) || len(w.sent) != 2 || w.sent[1].blockId != agentsBlockB {
		t.Fatalf("the second conductor's own compaction: sent %+v", w.sent)
	}
}
