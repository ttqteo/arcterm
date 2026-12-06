// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func conductorTestEffort(t *testing.T, c *waveobj.EffortConductor) string {
	t.Helper()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	e := &waveobj.Effort{Title: "initiative", Conductor: c}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e.OID
}

func pendingOf(t *testing.T, oid string) []string {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	if e.Conductor == nil {
		t.Fatal("the conductor record is gone")
	}
	return e.Conductor.Pending
}

func TestQueueConductorLine(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, &waveobj.EffortConductor{Tab: "t1", Harness: "claude"})

	if err := queueConductorLine(ctx, oid, "initiative: chunk due: a"); err != nil {
		t.Fatal(err)
	}
	if err := queueConductorLine(ctx, oid, "initiative: chunk unblocked: b"); err != nil {
		t.Fatal(err)
	}
	want := []string{"initiative: chunk due: a", "initiative: chunk unblocked: b"}
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}

	// the same line twice is queued once, and the order of the others is kept
	if err := queueConductorLine(ctx, oid, "initiative: chunk due: a"); err != nil {
		t.Fatal(err)
	}
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("a line already queued was added again: Pending = %q, want %q", got, want)
	}

	// the oref form of the id is taken, as the store takes it
	if err := queueConductorLine(ctx, "effort:"+oid, "initiative: restarted"); err != nil {
		t.Fatal(err)
	}
	want = append(want, "initiative: restarted")
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}
}

func TestQueueConductorLineRefusals(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, nil)

	err := queueConductorLine(ctx, oid, "initiative: chunk due: a")
	if err == nil || !strings.HasPrefix(err.Error(), "EC-") {
		t.Fatalf("an initiative with no conductor must refuse with an EC- error, got %v", err)
	}
	e, gerr := effortstore.Get(ctx, oid)
	if gerr != nil {
		t.Fatal(gerr)
	}
	if e.Conductor != nil {
		t.Fatalf("a refused line must not create a conductor: %+v", e.Conductor)
	}

	if err := queueConductorLine(ctx, "no-such-effort", "initiative: restarted"); err == nil {
		t.Fatal("an initiative that does not exist must be an error")
	}
	if err := queueConductorLine(ctx, oid, ""); err == nil {
		t.Fatal("an empty line must be an error")
	}
}

// two passes queueing at once must lose neither line
func TestQueueConductorLineConcurrent(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, &waveobj.EffortConductor{Tab: "t1"})
	lines := []string{"initiative: a", "initiative: b", "initiative: c", "initiative: d", "initiative: e"}
	var wg sync.WaitGroup
	for _, l := range lines {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := queueConductorLine(ctx, oid, l); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	got := slices.Clone(pendingOf(t, oid))
	slices.Sort(got)
	if !slices.Equal(got, lines) {
		t.Fatalf("Pending = %q, want every line once: %q", got, lines)
	}
}

// conductorWorld stands in for what notifyConductors reads and calls outside the store (scriptAgents scripts the
// roster and the typed delivery): the roster reads, the wake, the compaction check, today's date and the clock the
// holds read.
type conductorWorld struct {
	sent         *[]agentsDelivery
	rosterReads  int
	woken        []agentsDelivery
	wakeErr      error
	wakeHook     func() // runs inside the wake, before it answers
	compact      bool   // what the compaction check answers: true holds the send
	compactAsked []string
	now          time.Time
}

func useConductorWorld(t *testing.T, facts *agentRosterFacts) *conductorWorld {
	t.Helper()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	w := &conductorWorld{now: time.Now()}
	w.sent = scriptAgents(t, facts)
	scripted := loadAgentRosterFacts
	swap(t, &loadAgentRosterFacts, func(ctx context.Context) (*agentRosterFacts, error) {
		w.rosterReads++
		return scripted(ctx)
	})
	swap(t, &originWake, func(_ context.Context, row *agentRow, message string, fresh bool) error {
		if fresh {
			t.Errorf("a wake for a line must resume the session, not start fresh")
		}
		w.woken = append(w.woken, agentsDelivery{row.blockId, message})
		if w.wakeHook != nil {
			w.wakeHook()
		}
		return w.wakeErr
	})
	swap(t, &conductorToday, func() string { return "2026-12-06" })
	swap(t, &conductorCompactFirst, func(_ context.Context, row *agentRow, boundary bool) bool {
		if boundary {
			t.Errorf("an owed line is not a chunk boundary")
		}
		w.compactAsked = append(w.compactAsked, row.TabId)
		return w.compact
	})
	originHeldMu.Lock()
	clear(originHeld)
	clear(originAbsences)
	originHeldMu.Unlock()
	swap(t, &originNow, func() time.Time { return w.now })
	return w
}

func (w *conductorWorld) advance(d time.Duration) { w.now = w.now.Add(d) }

// addConductorEffort stores an active initiative whose conductor is the given record.
func addConductorEffort(t *testing.T, c *waveobj.EffortConductor, chunks ...waveobj.EffortChunk) string {
	t.Helper()
	e := &waveobj.Effort{Title: "initiative", Status: "active", Conductor: c, Chunks: chunks}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e.OID
}

func liveConductorOf(t *testing.T, oid string) *waveobj.EffortConductor {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	if e.Conductor == nil {
		t.Fatal("the conductor record is gone")
	}
	return e.Conductor
}

func sleepingAgent(tabId, name, blockId string) agentTabFacts {
	f := agentFacts(tabId, name, blockId, "claude", baseds.AgentState_Idle)
	f.ShellRunning, f.Sleeping, f.Cmd = false, 1000, "claude"
	return f
}

// the conductor in these tests is agentsTabB, in block agentsBlockB
func handedOff(pending ...string) *waveobj.EffortConductor {
	return &waveobj.EffortConductor{Tab: agentsTabB, Harness: "claude", HandoffTs: 1, Pending: pending}
}

func setAgentState(facts *agentRosterFacts, tabId, state string) {
	for i := range facts.Tabs {
		if facts.Tabs[i].Tab.OID == tabId {
			facts.Tabs[i].Status.State = state
		}
	}
}

func TestNotifyConductorsSendsTheLinesOnceJoined(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	oid := addConductorEffort(t, handedOff("initiative: chunk unblocked: a", "initiative: restarted"))

	notifyConductors(context.Background())
	want := []agentsDelivery{{agentsBlockB, "initiative: chunk unblocked: a\ninitiative: restarted"}}
	if !slices.Equal(*w.sent, want) {
		t.Fatalf("deliveries = %+v, want %+v", *w.sent, want)
	}
	if got := liveConductorOf(t, oid).Pending; len(got) != 0 {
		t.Fatalf("Pending after the send = %q, want none", got)
	}

	reads := w.rosterReads
	notifyConductors(context.Background())
	if len(*w.sent) != 1 || len(w.woken) != 0 {
		t.Fatalf("a second pass sent again: %+v, wakes %+v", *w.sent, w.woken)
	}
	if w.rosterReads != reads {
		t.Fatalf("a pass with nothing owed read the roster")
	}

	// a line queued afterwards goes alone, and the earlier ones are not repeated
	if err := queueConductorLine(context.Background(), oid, "initiative: chunk due: z"); err != nil {
		t.Fatal(err)
	}
	notifyConductors(context.Background())
	if len(*w.sent) != 2 || (*w.sent)[1].text != "initiative: chunk due: z" {
		t.Fatalf("deliveries = %+v, want the new line alone second", *w.sent)
	}
}

func TestNotifyConductorsReadsNoRosterWhenNothingIsOwed(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	// no conductor at all, a conductor still in its kickoff, a finished one, a handed-off one with nothing owed, and one
	// whose due chunk is not due yet
	addConductorEffort(t, nil)
	kickoff := handedOff("initiative: restarted")
	kickoff.HandoffTs = 0
	addConductorEffort(t, kickoff)
	finished := handedOff("initiative: restarted")
	finished.Finished = true
	addConductorEffort(t, finished)
	addConductorEffort(t, handedOff())
	addConductorEffort(t, handedOff(), waveobj.EffortChunk{Label: "later", Status: "pending", Due: "2026-12-07"})

	notifyConductors(context.Background())
	if w.rosterReads != 0 || len(*w.sent) != 0 || len(w.woken) != 0 {
		t.Fatalf("roster reads %d, deliveries %+v, wakes %+v; want none", w.rosterReads, *w.sent, w.woken)
	}
}

func TestNotifyConductorsReadsTheRosterOncePerPass(t *testing.T) {
	facts := threeAgents()
	w := useConductorWorld(t, facts)
	first := addConductorEffort(t, handedOff("initiative: restarted"))
	other := &waveobj.EffortConductor{Tab: agentsTabC, Harness: "claude", HandoffTs: 1, Pending: []string{"initiative: chunk due: q"}}
	second := addConductorEffort(t, other)
	setAgentState(facts, agentsTabC, baseds.AgentState_Working)

	notifyConductors(context.Background())
	if w.rosterReads != 1 {
		t.Fatalf("roster reads = %d, want one for the pass", w.rosterReads)
	}
	if len(*w.sent) != 1 || (*w.sent)[0].blockId != agentsBlockB {
		t.Fatalf("deliveries = %+v, want the idle conductor's alone", *w.sent)
	}
	if got := liveConductorOf(t, first).Pending; len(got) != 0 {
		t.Fatalf("first Pending = %q", got)
	}
	if got := liveConductorOf(t, second).Pending; !slices.Equal(got, []string{"initiative: chunk due: q"}) {
		t.Fatalf("a working conductor's lines must wait: Pending = %q", got)
	}
}

func TestNotifyConductorsHoldsWhileTheConductorWorksOrAsks(t *testing.T) {
	facts := threeAgents()
	w := useConductorWorld(t, facts)
	oid := addConductorEffort(t, handedOff("initiative: restarted"))

	for _, state := range []string{baseds.AgentState_Working, baseds.AgentState_Asking} {
		setAgentState(facts, agentsTabB, state)
		notifyConductors(context.Background())
		if len(*w.sent) != 0 || len(w.woken) != 0 {
			t.Fatalf("%s: a conductor mid-turn was sent %+v / woken %+v", state, *w.sent, w.woken)
		}
		if got := liveConductorOf(t, oid).Pending; !slices.Equal(got, []string{"initiative: restarted"}) {
			t.Fatalf("%s: Pending = %q, the line must wait", state, got)
		}
	}
	setAgentState(facts, agentsTabB, baseds.AgentState_Idle)
	notifyConductors(context.Background())
	if len(*w.sent) != 1 {
		t.Fatalf("the idle conductor was not sent the line: %+v", *w.sent)
	}
}

func TestNotifyConductorsWakesASleepingConductor(t *testing.T) {
	facts := threeAgents()
	for i := range facts.Tabs {
		if facts.Tabs[i].Tab.OID == agentsTabB {
			facts.Tabs[i] = sleepingAgent(agentsTabB, "design", agentsBlockB)
		}
	}
	w := useConductorWorld(t, facts)
	oid := addConductorEffort(t, handedOff("initiative: chunk unblocked: a", "initiative: restarted"))

	notifyConductors(context.Background())
	want := []agentsDelivery{{agentsBlockB, "initiative: chunk unblocked: a\ninitiative: restarted"}}
	if !slices.Equal(w.woken, want) {
		t.Fatalf("wakes = %+v, want %+v", w.woken, want)
	}
	if len(*w.sent) != 0 {
		t.Fatalf("a sleeping conductor was also typed into: %+v", *w.sent)
	}
	if got := liveConductorOf(t, oid).Pending; len(got) != 0 {
		t.Fatalf("Pending after the wake = %q", got)
	}
	if len(w.compactAsked) != 0 {
		t.Fatalf("a sleeping conductor has no context to compact: asked %q", w.compactAsked)
	}
}

func TestNotifyConductorsKeepsTheLinesInOrderWhenTheSendFails(t *testing.T) {
	facts := threeAgents()
	for i := range facts.Tabs {
		if facts.Tabs[i].Tab.OID == agentsTabB {
			facts.Tabs[i] = sleepingAgent(agentsTabB, "design", agentsBlockB)
		}
	}
	w := useConductorWorld(t, facts)
	due := waveobj.EffortChunk{Label: "re-measure", Status: "pending", Due: "2026-12-01"}
	oid := addConductorEffort(t, handedOff("initiative: chunk unblocked: a", "initiative: restarted"), due)
	w.wakeErr = errors.New("the agent did not start")
	// while the wake fails, one line is queued that is new and one that repeats a line taken
	w.wakeHook = func() {
		for _, l := range []string{"initiative: ask from worker t1: q", "initiative: restarted"} {
			if err := queueConductorLine(context.Background(), oid, l); err != nil {
				t.Error(err)
			}
		}
	}

	notifyConductors(context.Background())
	if len(w.woken) != 1 || w.woken[0].text != "initiative: chunk unblocked: a\ninitiative: restarted\ninitiative: chunk due: re-measure" {
		t.Fatalf("wakes = %+v, want pending then due, joined", w.woken)
	}
	c := liveConductorOf(t, oid)
	want := []string{"initiative: chunk unblocked: a", "initiative: restarted", "initiative: ask from worker t1: q"}
	if !slices.Equal(c.Pending, want) {
		t.Fatalf("Pending after a failed send = %q, want %q", c.Pending, want)
	}
	if len(c.DueTold) != 0 {
		t.Fatalf("a due chunk of a failed send must be told again: DueTold = %q", c.DueTold)
	}

	// the failed wake holds the conductor out of the next passes for a while, as an origin's is
	w.wakeHook = nil
	notifyConductors(context.Background())
	if len(w.woken) != 1 {
		t.Fatalf("the pass right after a failed wake tried again: %+v", w.woken)
	}
	w.advance(originWakeRetry + time.Second)
	w.wakeErr = nil
	notifyConductors(context.Background())
	if len(w.woken) != 2 || w.woken[1].text != strings.Join(append(want, "initiative: chunk due: re-measure"), "\n") {
		t.Fatalf("wakes = %+v, want the lines again in order, then the due one", w.woken)
	}
	c = liveConductorOf(t, oid)
	if len(c.Pending) != 0 || !slices.Equal(c.DueTold, []string{"re-measure|2026-12-01"}) {
		t.Fatalf("after the send: Pending %q, DueTold %q", c.Pending, c.DueTold)
	}
}

func TestNotifyConductorsTellsADueChunkOnce(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	oid := addConductorEffort(t, handedOff("initiative: restarted"),
		waveobj.EffortChunk{Label: "re-measure", Status: "blocked", Due: "2026-12-06"},
		waveobj.EffortChunk{Label: "later", Status: "pending", Due: "2026-12-07"})

	notifyConductors(context.Background())
	if len(*w.sent) != 1 || (*w.sent)[0].text != "initiative: restarted\ninitiative: chunk due: re-measure" {
		t.Fatalf("deliveries = %+v, want the pending line then the due one", *w.sent)
	}
	if got := liveConductorOf(t, oid).DueTold; !slices.Equal(got, []string{"re-measure|2026-12-06"}) {
		t.Fatalf("DueTold = %q", got)
	}
	notifyConductors(context.Background())
	notifyConductors(context.Background())
	if len(*w.sent) != 1 {
		t.Fatalf("a due chunk was told again: %+v", *w.sent)
	}

	// the day moves on: the chunk the conductor was told of stays told, and the next one's day comes
	swap(t, &conductorToday, func() string { return "2026-12-07" })
	notifyConductors(context.Background())
	if len(*w.sent) != 2 || (*w.sent)[1].text != "initiative: chunk due: later" {
		t.Fatalf("deliveries = %+v, want only the chunk that came due", *w.sent)
	}
}

func TestNotifyConductorsWaitsForAConductorWithNoAgent(t *testing.T) {
	facts := &agentRosterFacts{Tabs: []agentTabFacts{
		agentFacts(agentsTabA, "other", agentsBlockA, "claude", baseds.AgentState_Idle),
	}}
	w := useConductorWorld(t, facts)
	oid := addConductorEffort(t, handedOff("initiative: restarted"))

	notifyConductors(context.Background())
	if len(*w.sent) != 0 || len(w.woken) != 0 {
		t.Fatalf("a conductor with no agent was sent %+v / woken %+v", *w.sent, w.woken)
	}
	if got := liveConductorOf(t, oid).Pending; !slices.Equal(got, []string{"initiative: restarted"}) {
		t.Fatalf("Pending = %q, the line must wait", got)
	}
	// its tab is not asked about again at once
	notifyConductors(context.Background())
	if w.rosterReads != 1 {
		t.Fatalf("roster reads = %d, want one: an absent conductor backs off", w.rosterReads)
	}

	// the agent comes up: the line goes at the next pass after the back-off
	facts.Tabs = append(facts.Tabs, agentFacts(agentsTabB, "design", agentsBlockB, "claude", baseds.AgentState_Idle))
	w.advance(originAbsentHoldMax + time.Second)
	notifyConductors(context.Background())
	if len(*w.sent) != 1 || (*w.sent)[0].blockId != agentsBlockB {
		t.Fatalf("deliveries = %+v, want the line sent once the agent is up", *w.sent)
	}
}

func TestNotifyConductorsUsageClearsAPassedLimitAndQueuesTheLineOnce(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	c := handedOff()
	c.UsageUntil = w.now.Add(-time.Minute).UnixMilli()
	oid := addConductorEffort(t, c)

	notifyConductors(context.Background())
	want := []agentsDelivery{{agentsBlockB, conductor.UsageLimitReset()}}
	if !slices.Equal(*w.sent, want) {
		t.Fatalf("deliveries = %+v, want %+v", *w.sent, want)
	}
	got := liveConductorOf(t, oid)
	if got.UsageUntil != 0 || len(got.Pending) != 0 {
		t.Fatalf("after the send: UsageUntil %d, Pending %q; want the limit cleared and nothing owed", got.UsageUntil, got.Pending)
	}

	// a second pass has nothing to say: the limit is gone and the line was told once
	notifyConductors(context.Background())
	if len(*w.sent) != 1 {
		t.Fatalf("the reset was told again: %+v", *w.sent)
	}
}

// the line is queued in the same update that clears the limit, so a conductor that cannot be told yet (it works) still
// is, once, at a later pass; a line already queued is not queued twice
func TestNotifyConductorsUsageKeepsTheLineQueuedUntilTheConductorCanBeTold(t *testing.T) {
	facts := threeAgents()
	w := useConductorWorld(t, facts)
	setAgentState(facts, agentsTabB, baseds.AgentState_Working)
	c := handedOff("initiative: chunk unblocked: a")
	c.UsageUntil = w.now.Add(-time.Second).UnixMilli()
	oid := addConductorEffort(t, c)

	for pass := 0; pass < 3; pass++ {
		notifyConductors(context.Background())
		if len(*w.sent) != 0 {
			t.Fatalf("pass %d: a working conductor was sent %+v", pass, *w.sent)
		}
		got := liveConductorOf(t, oid)
		wantPending := []string{"initiative: chunk unblocked: a", conductor.UsageLimitReset()}
		if got.UsageUntil != 0 || !slices.Equal(got.Pending, wantPending) {
			t.Fatalf("pass %d: UsageUntil %d, Pending %q; want the limit cleared and %q queued once", pass, got.UsageUntil, got.Pending, wantPending)
		}
	}

	setAgentState(facts, agentsTabB, baseds.AgentState_Idle)
	notifyConductors(context.Background())
	want := []agentsDelivery{{agentsBlockB, "initiative: chunk unblocked: a\n" + conductor.UsageLimitReset()}}
	if !slices.Equal(*w.sent, want) {
		t.Fatalf("deliveries = %+v, want %+v", *w.sent, want)
	}
}

func TestNotifyConductorsUsageSendsNothingWhileTheLimitIsAhead(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	c := handedOff("initiative: chunk unblocked: a")
	c.UsageUntil = w.now.Add(10 * time.Minute).UnixMilli()
	oid := addConductorEffort(t, c, waveobj.EffortChunk{Label: "re-measure", Status: "pending", Due: "2026-12-06"})

	notifyConductors(context.Background())
	notifyConductors(context.Background())
	if len(*w.sent) != 0 || len(w.woken) != 0 || w.rosterReads != 0 {
		t.Fatalf("deliveries %+v, wakes %+v, roster reads %d; want nothing while the limit is ahead", *w.sent, w.woken, w.rosterReads)
	}
	got := liveConductorOf(t, oid)
	if got.UsageUntil != c.UsageUntil || !slices.Equal(got.Pending, []string{"initiative: chunk unblocked: a"}) || len(got.DueTold) != 0 {
		t.Fatalf("a held conductor's record changed: UsageUntil %d, Pending %q, DueTold %q", got.UsageUntil, got.Pending, got.DueTold)
	}

	// the reset passes: the lines owed go together, the reset last of the queued ones
	w.advance(10*time.Minute + time.Second)
	notifyConductors(context.Background())
	want := []agentsDelivery{{agentsBlockB, "initiative: chunk unblocked: a\n" + conductor.UsageLimitReset() + "\ninitiative: chunk due: re-measure"}}
	if !slices.Equal(*w.sent, want) {
		t.Fatalf("deliveries = %+v, want %+v", *w.sent, want)
	}
	if got := liveConductorOf(t, oid); got.UsageUntil != 0 || len(got.Pending) != 0 {
		t.Fatalf("after the send: UsageUntil %d, Pending %q", got.UsageUntil, got.Pending)
	}
}

// a conductor that is not handed off, or is finished, is not told of a limit: nothing is owed it
func TestNotifyConductorsUsageLeavesAKickoffAndAFinishedConductorAlone(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	passed := w.now.Add(-time.Minute).UnixMilli()
	kickoff := handedOff()
	kickoff.HandoffTs, kickoff.UsageUntil = 0, passed
	finished := handedOff()
	finished.Finished, finished.UsageUntil = true, passed
	a, b := addConductorEffort(t, kickoff), addConductorEffort(t, finished)

	notifyConductors(context.Background())
	if len(*w.sent) != 0 || len(w.woken) != 0 || w.rosterReads != 0 {
		t.Fatalf("deliveries %+v, wakes %+v, roster reads %d; want none", *w.sent, w.woken, w.rosterReads)
	}
	for _, oid := range []string{a, b} {
		if got := liveConductorOf(t, oid); len(got.Pending) != 0 {
			t.Fatalf("%s: Pending = %q, want none", oid, got.Pending)
		}
	}
}

func TestNotifyConductorsCompactsFirstWhenItsContextIsFull(t *testing.T) {
	w := useConductorWorld(t, threeAgents())
	oid := addConductorEffort(t, handedOff("initiative: restarted"))
	w.compact = true

	notifyConductors(context.Background())
	if len(*w.sent) != 0 || !slices.Equal(w.compactAsked, []string{agentsTabB}) {
		t.Fatalf("deliveries %+v, compaction asked of %q; want the send held after asking about the conductor", *w.sent, w.compactAsked)
	}
	if got := liveConductorOf(t, oid).Pending; !slices.Equal(got, []string{"initiative: restarted"}) {
		t.Fatalf("Pending = %q, a held line stays queued", got)
	}

	w.compact = false
	notifyConductors(context.Background())
	if len(*w.sent) != 1 {
		t.Fatalf("deliveries = %+v, want the line sent once the compaction no longer holds it", *w.sent)
	}
}
