// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// the grandchild of the world below: a worker of the worker
	agentsTabD   = "dddd4444-tab"
	agentsBlockD = "d0000000-0000-4000-8000-000000000004"

	noticeOwedAt = 1000 // what the parent's hand-over marked
	turnEndedAt  = 2000 // when the worker's turn ended
)

// noticeWorld scripts what notifyWorkerParents reads and calls outside the roster (scriptAgents scripts that): the
// blocks' meta, the wake, the parent's tab, the worker's answer and the sleep. The parent is agentsTabA, idle, and
// its worker agentsTabB, idle, with a notice owed for a turn that ended.
type noticeWorld struct {
	t            *testing.T
	facts        *agentRosterFacts
	sent         *[]agentsDelivery
	meta         map[string]waveobj.MetaMapType // block meta by block id
	updates      int
	updateErr    error
	rosterReads  int
	wakeOn       bool
	woken        []agentsDelivery
	wakeErr      error
	tabExists    map[string]bool
	existsCalls  int
	answer       string
	compacting   map[string]bool // blocks whose sleepAfterCompaction starts a compaction
	compactAsked []string
	slept        []string
	sleepErr     error
	settled      []string
	now          time.Time
}

func newNoticeWorld(t *testing.T) *noticeWorld {
	t.Helper()
	parent := agentFacts(agentsTabA, "parent", agentsBlockA, "claude", baseds.AgentState_Idle)
	worker := agentFacts(agentsTabB, "scout", agentsBlockB, "claude", baseds.AgentState_Idle)
	worker.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}
	w := &noticeWorld{
		t:     t,
		facts: &agentRosterFacts{Tabs: []agentTabFacts{parent, worker}},
		meta: map[string]waveobj.MetaMapType{
			agentsBlockA: {},
			agentsBlockB: {waveobj.MetaKey_AgentNoticeOwed: int64(noticeOwedAt), waveobj.MetaKey_AgentTurnEnd: int64(turnEndedAt)},
		},
		wakeOn:     true,
		tabExists:  map[string]bool{agentsTabA: true},
		answer:     "Found the flaky test: it sleeps 50 ms.\nSecond line.",
		compacting: map[string]bool{},
		now:        time.UnixMilli(5_000_000),
	}
	w.sent = scriptAgents(t, w.facts)
	swap(t, &loadAgentRosterFacts, func(context.Context) (*agentRosterFacts, error) {
		w.rosterReads++
		return w.facts, nil
	})
	resetWorkerBlocks(t)
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) { return nil, nil }
	workerBlocksAdd(agentsBlockB)
	swap(t, &readBlockMeta, func(_ context.Context, blockId string) (waveobj.MetaMapType, error) {
		out := waveobj.MetaMapType{}
		for k, v := range w.meta[blockId] {
			out[k] = v
		}
		return out, nil
	})
	swap(t, &updateBlockMeta, func(_ context.Context, blockId string, update waveobj.MetaMapType) error {
		if w.updateErr != nil {
			return w.updateErr
		}
		w.updates++
		if w.meta[blockId] == nil {
			w.meta[blockId] = waveobj.MetaMapType{}
		}
		for k, v := range update {
			if v == nil {
				delete(w.meta[blockId], k)
			} else {
				w.meta[blockId][k] = v
			}
		}
		return nil
	})
	swap(t, &originWakeEnabled, func() bool { return w.wakeOn })
	swap(t, &originWake, func(_ context.Context, row *agentRow, message string, fresh bool) error {
		if fresh {
			t.Errorf("a wake for a notice must resume the session, not start fresh")
		}
		w.woken = append(w.woken, agentsDelivery{row.blockId, message})
		return w.wakeErr
	})
	swap(t, &workerParentTabExists, func(_ context.Context, tabId string) (bool, error) {
		w.existsCalls++
		return w.tabExists[tabId], nil
	})
	swap(t, &workerAnswerLine, func(context.Context, *agentRow) string { return firstAnswerLine(w.answer) })
	swap(t, &workerSleepAfterCompaction, func(_ context.Context, row *agentRow, force bool, _ time.Time) *wshrpc.CommandAgentsSleepRtnData {
		if force {
			t.Errorf("the sleep after a notice is never forced")
		}
		w.compactAsked = append(w.compactAsked, row.blockId)
		if w.compacting[row.blockId] {
			return &wshrpc.CommandAgentsSleepRtnData{Compacting: true}
		}
		return nil
	})
	swap(t, &workerSleep, func(_ context.Context, row *agentRow, force bool) (*wshrpc.CommandAgentsSleepRtnData, error) {
		if force {
			t.Errorf("the sleep after a notice is never forced")
		}
		if w.sleepErr != nil {
			return nil, w.sleepErr
		}
		w.slept = append(w.slept, row.blockId)
		return &wshrpc.CommandAgentsSleepRtnData{}, nil
	})
	swap(t, &settleWorker, func(_ context.Context, tabId string) { w.settled = append(w.settled, tabId) })
	// one test's holds on a worker must not reach the next
	originHeldMu.Lock()
	clear(originHeld)
	clear(originAbsences)
	originHeldMu.Unlock()
	swap(t, &originNow, func() time.Time { return w.now })
	return w
}

func (w *noticeWorld) tab(tabId string) *agentTabFacts {
	w.t.Helper()
	for i := range w.facts.Tabs {
		if w.facts.Tabs[i].Tab.OID == tabId {
			return &w.facts.Tabs[i]
		}
	}
	w.t.Fatalf("no tab %s in the world", tabId)
	return nil
}

func (w *noticeWorld) setState(tabId, state string) { w.tab(tabId).Status.State = state }

// asleep makes a tab's agent a sleeping one: no process, the sleep marks on its block.
func (w *noticeWorld) asleep(tabId string) {
	tf := w.tab(tabId)
	tf.ShellRunning, tf.Sleeping, tf.Cmd = false, 1, "claude"
}

// noRosterRow makes a tab's shell not run and not sleep: the roster leaves such a tab out.
func (w *noticeWorld) noRosterRow(tabId string) {
	tf := w.tab(tabId)
	tf.ShellRunning, tf.Sleeping = false, 0
}

func (w *noticeWorld) pass() { notifyWorkerParents(context.Background()) }

func (w *noticeWorld) delivered() []agentsDelivery { return slices.Clone(*w.sent) }

func (w *noticeWorld) workerMeta() waveobj.MetaMapType { return w.meta[agentsBlockB] }

func (w *noticeWorld) wantNoMarksChanged(why string) {
	w.t.Helper()
	m := w.workerMeta()
	if metaMillis(m, waveobj.MetaKey_AgentNoticeOwed) != noticeOwedAt || m.HasKey(waveobj.MetaKey_AgentNoticeTs) || m.HasKey(waveobj.MetaKey_AgentOrphanTs) {
		w.t.Fatalf("%s: the worker's marks changed: %v", why, m)
	}
}

func TestNotifyWorkerParentsSendsOnceWhenTheTurnEnded(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabB).Status.Title = "Find the flaky test"

	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "Find the flaky test")
	if got := w.delivered(); len(got) != 1 || got[0] != (agentsDelivery{agentsBlockA, want}) {
		t.Fatalf("deliveries = %+v, want one notice %q to the parent's block", got, want)
	}
	if !strings.Contains(want, "wsh agents read "+shortTabId(agentsTabB)) {
		t.Errorf("notice %q does not name the worker's tab and the command that reads it", want)
	}
	m := w.workerMeta()
	if m.HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(m, waveobj.MetaKey_AgentNoticeTs) != w.now.UnixMilli() {
		t.Fatalf("worker marks = %v, want the notice cleared and its time %d recorded", m, w.now.UnixMilli())
	}
	if len(w.woken) != 0 {
		t.Errorf("an awake parent was woken: %+v", w.woken)
	}

	w.pass()
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("later passes sent again: %+v", got)
	}
}

func TestNotifyWorkerParentsNamesTheWorkerByNameWithNoTitle(t *testing.T) {
	w := newNoticeWorld(t)
	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if got := w.delivered(); len(got) != 1 || got[0].text != want {
		t.Fatalf("deliveries = %+v, want the notice %q", got, want)
	}
}

// a worker killed mid-turn: the idle its process exit published stamped the turn's end, so its parent is told it
// stopped, not that it is idle after the turn
func TestNotifyWorkerParentsSaysAWorkerKilledMidTurnStopped(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabB).Status.Hook = baseds.AgentHook_ProcessExit
	w.tab(agentsTabB).Status.Ts = turnEndedAt
	w.pass()
	want := agentworker.StoppedNoticeLine(agentsTabB, "scout")
	if got := w.delivered(); len(got) != 1 || got[0].text != want {
		t.Fatalf("deliveries = %+v, want the notice %q", got, want)
	}
}

// a worker that finished its turn (the Stop stamped it) and exited after: its parent hears the turn ended
func TestNotifyWorkerParentsSaysAWorkerThatExitedAfterItsTurnIsIdle(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabB).Status.Hook = baseds.AgentHook_ProcessExit
	w.tab(agentsTabB).Status.Ts = turnEndedAt + 2_000
	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if got := w.delivered(); len(got) != 1 || got[0].text != want {
		t.Fatalf("deliveries = %+v, want the notice %q", got, want)
	}
}

func TestNotifyWorkerParentsHoldsWhileTheParentWorksAndSendsOnTheNextPass(t *testing.T) {
	w := newNoticeWorld(t)
	for _, state := range []string{baseds.AgentState_Working, baseds.AgentState_Asking, baseds.AgentState_Waiting} {
		w.setState(agentsTabA, state)
		w.pass()
		if got := w.delivered(); len(got) != 0 {
			t.Fatalf("a parent that is %s was told: %+v", state, got)
		}
		w.wantNoMarksChanged("a parent that is " + state)
	}
	w.setState(agentsTabA, baseds.AgentState_Idle)
	w.pass()
	if got := w.delivered(); len(got) != 1 || got[0].blockId != agentsBlockA {
		t.Fatalf("the idle parent's notice: %+v", got)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) {
		t.Errorf("the notice is still owed after it was sent: %v", w.workerMeta())
	}
}

func TestNotifyWorkerParentsNeverSendsTwiceAfterAFailedClear(t *testing.T) {
	w := newNoticeWorld(t)
	w.updateErr = errors.New("the store is down")
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("first pass deliveries = %+v, want one", got)
	}
	if len(w.slept) != 0 || len(w.compactAsked) != 0 {
		t.Errorf("a worker whose marks could not be written was put to sleep anyway")
	}
	// the store comes back: the mark is still there, and the worker is held out of every later pass
	w.updateErr = nil
	w.pass()
	w.now = w.now.Add(30 * 24 * time.Hour)
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("a failed clear let the notice go twice: %+v", got)
	}
}

func TestNotifyWorkerParentsWakesASleepingParent(t *testing.T) {
	w := newNoticeWorld(t)
	w.asleep(agentsTabA)
	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if len(w.woken) != 1 || w.woken[0] != (agentsDelivery{agentsBlockA, want}) {
		t.Fatalf("wakes = %+v, want one wake of the parent with %q", w.woken, want)
	}
	if got := w.delivered(); len(got) != 0 {
		t.Errorf("a sleeping parent was also typed into: %+v", got)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(w.workerMeta(), waveobj.MetaKey_AgentNoticeTs) == 0 {
		t.Errorf("worker marks after the wake = %v, want the notice dealt with", w.workerMeta())
	}
}

func TestNotifyWorkerParentsLeavesASleepingParentAsleepWithWakeoriginOff(t *testing.T) {
	w := newNoticeWorld(t)
	w.asleep(agentsTabA)
	w.wakeOn = false
	w.pass()
	w.pass()
	if len(w.woken) != 0 || len(w.delivered()) != 0 {
		t.Fatalf("with wakeorigin off the parent was woken %+v or typed into %+v", w.woken, w.delivered())
	}
	w.wantNoMarksChanged("wakeorigin off")

	// an awake idle parent is still told with it off
	w.tab(agentsTabA).ShellRunning, w.tab(agentsTabA).Sleeping = true, 0
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("with wakeorigin off an awake idle parent was not told: %+v", got)
	}
}

// runs:wakeorigin off keeps a sleeping parent asleep through its workers' notices, except a conductor: it would never
// hear that a worker it started had finished.
func TestNotifyWorkerParentsWakesASleepingConductorWithWakeoriginOff(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabA).Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true, waveobj.MetaKey_SessionEffort: "effort:e1"}
	w.asleep(agentsTabA)
	w.wakeOn = false
	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if len(w.woken) != 1 || w.woken[0] != (agentsDelivery{agentsBlockA, want}) {
		t.Fatalf("wakes = %+v, want the sleeping conductor woken with %q whatever the setting says", w.woken, want)
	}
	if got := w.delivered(); len(got) != 0 {
		t.Errorf("a sleeping conductor was also typed into: %+v", got)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(w.workerMeta(), waveobj.MetaKey_AgentNoticeTs) == 0 {
		t.Errorf("worker marks after the wake = %v, want the notice dealt with", w.workerMeta())
	}
}

func TestNotifyWorkerParentsLeavesASleepingOrdinaryParentAsleepBesideAConductorWithWakeoriginOff(t *testing.T) {
	// the same world, the parent an ordinary agent: only the conductor's flag differs from the test above
	w := newNoticeWorld(t)
	w.tab(agentsTabA).Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: "effort:e1"} // an initiative's session, no conductor
	w.asleep(agentsTabA)
	w.wakeOn = false
	w.pass()
	if len(w.woken) != 0 || len(w.delivered()) != 0 {
		t.Fatalf("with wakeorigin off a non-conductor parent was woken %+v or typed into %+v", w.woken, w.delivered())
	}
	w.wantNoMarksChanged("a sleeping non-conductor parent with wakeorigin off")
}

// noticeConductorParent makes the world's parent (agentsTabA) an initiative's conductor: a claude session that takes a
// compaction over its control stream.
func noticeConductorParent(w *noticeWorld) {
	tf := w.tab(agentsTabA)
	tf.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true, waveobj.MetaKey_SessionEffort: "effort:e1"}
	tf.HasStream = true
}

// A conductor whose context has passed the share that compacts it before any prompt is compacted before it is told a
// worker's turn ended: the notice stays owed while the compaction is pending and goes once it has landed.
func TestNotifyWorkerParentsCompactsAConductorBeforeItsNotice(t *testing.T) {
	w := newNoticeWorld(t)
	noticeConductorParent(w)
	cw := newConductorCompactWorld(t)
	cw.share(45)

	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("the notice went with the conductor's compaction still to land: %+v", got)
	}
	w.wantNoMarksChanged("a conductor being compacted")
	if len(cw.sent) != 1 || cw.sent[0] != (compactSend{agentsBlockA, conductor.CompactInstructions}) {
		t.Fatalf("compactions = %+v, want one for the conductor (not its worker) with the conductor's keep and drop text", cw.sent)
	}
	if len(w.slept) != 0 || len(w.compactAsked) != 0 {
		t.Errorf("a worker whose notice is still owed was put to sleep: asked %v, slept %v", w.compactAsked, w.slept)
	}

	// while the compaction is pending the notice keeps waiting, and no second compaction is sent
	w.pass()
	w.pass()
	if got := w.delivered(); len(got) != 0 || len(cw.sent) != 1 {
		t.Fatalf("a pending compaction let the notice go or sent another: deliveries %+v, compactions %+v", got, cw.sent)
	}
	w.wantNoMarksChanged("a conductor whose compaction is pending")

	// it lands: the notice goes, once, whatever share the statusline has reported since
	dropCompactPending(agentsBlockA)
	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if got := w.delivered(); len(got) != 1 || got[0] != (agentsDelivery{agentsBlockA, want}) {
		t.Fatalf("deliveries = %+v, want the notice %q to the conductor after its compaction", got, want)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(w.workerMeta(), waveobj.MetaKey_AgentNoticeTs) == 0 {
		t.Errorf("worker marks after the notice = %v, want it dealt with", w.workerMeta())
	}
	if len(cw.sent) != 1 {
		t.Errorf("compactions = %+v: the notice sends no second compaction", cw.sent)
	}
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Errorf("a later pass told the conductor again: %+v", got)
	}
}

// A worker's notice is no chunk boundary: the lower share that compacts before a run's outcome does not hold it.
func TestNotifyWorkerParentsConductorUnderTheThresholdIsToldAtOnce(t *testing.T) {
	w := newNoticeWorld(t)
	noticeConductorParent(w)
	cw := newConductorCompactWorld(t)
	cw.share(35)

	w.pass()
	if got := w.delivered(); len(got) != 1 || got[0].blockId != agentsBlockA || len(cw.sent) != 0 {
		t.Fatalf("deliveries %+v, compactions %+v; want the notice at once and no compaction", got, cw.sent)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) {
		t.Errorf("the notice is still owed after it was sent: %v", w.workerMeta())
	}
}

func TestNotifyWorkerParentsOrdinaryParentIsNeverCompacted(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabA).HasStream = true // a claude that would take a compaction, but no conductor
	cw := newConductorCompactWorld(t)
	cw.share(90)

	w.pass()
	if got := w.delivered(); len(got) != 1 || got[0].blockId != agentsBlockA || len(cw.sent) != 0 {
		t.Fatalf("deliveries %+v, compactions %+v; a parent that is no conductor is told at once, whatever its context", got, cw.sent)
	}
}

// A sleeping conductor has no process to compact: it is woken with the notice.
func TestNotifyWorkerParentsSleepingConductorIsWokenNotCompacted(t *testing.T) {
	w := newNoticeWorld(t)
	noticeConductorParent(w)
	w.asleep(agentsTabA)
	cw := newConductorCompactWorld(t)
	cw.share(90)

	w.pass()
	want := agentworker.NoticeLine(agentsTabB, "scout")
	if len(w.woken) != 1 || w.woken[0] != (agentsDelivery{agentsBlockA, want}) || len(cw.sent) != 0 {
		t.Fatalf("wakes %+v, compactions %+v; want the conductor woken with its notice and nothing compacted", w.woken, cw.sent)
	}
}

func TestNotifyWorkerParentsDoesNotRetryAFailedWakeAtOnce(t *testing.T) {
	w := newNoticeWorld(t)
	w.asleep(agentsTabA)
	w.wakeErr = errors.New("claude would not start")
	w.pass()
	w.pass()
	if len(w.woken) != 1 {
		t.Fatalf("wakes = %d, want one try, then a hold", len(w.woken))
	}
	w.wantNoMarksChanged("a failed wake")
	w.wakeErr = nil
	w.now = w.now.Add(originWakeRetry + time.Second)
	w.pass()
	if len(w.woken) != 2 || w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) {
		t.Fatalf("after the hold: wakes %d, marks %v, want a second try that succeeds", len(w.woken), w.workerMeta())
	}
}

func TestNotifyWorkerParentsSendsNothingForATurnThePersonTyped(t *testing.T) {
	w := newNoticeWorld(t)
	// the notice for the parent's turn went; the person then typed a turn that ended later
	w.meta[agentsBlockB] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeTs: int64(1500), waveobj.MetaKey_AgentTurnEnd: int64(9000)}
	w.pass()
	if got := w.delivered(); len(got) != 0 || len(w.woken) != 0 {
		t.Fatalf("a turn the person typed sent %+v / woke %+v", got, w.woken)
	}
	if w.updates != 0 || len(w.slept) != 0 {
		t.Errorf("a worker with nothing owed was touched: %d writes, slept %v", w.updates, w.slept)
	}
}

func TestNotifyWorkerParentsSendsNothingForANewWorkerAtItsPrompt(t *testing.T) {
	w := newNoticeWorld(t)
	// SessionStart's idle stamps no turn end: the worker idles at its prompt before its first turn starts
	for _, turnEnd := range []int64{0, noticeOwedAt - 1, noticeOwedAt} {
		w.meta[agentsBlockB] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(noticeOwedAt), waveobj.MetaKey_AgentTurnEnd: turnEnd}
		if turnEnd == 0 {
			delete(w.meta[agentsBlockB], waveobj.MetaKey_AgentTurnEnd)
		}
		w.pass()
		if got := w.delivered(); len(got) != 0 {
			t.Fatalf("turnend %d: a worker with no finished turn sent %+v", turnEnd, got)
		}
		w.wantNoMarksChanged("a worker at its prompt")
	}
}

func TestNotifyWorkerParentsWaitsForAWorkerStillWorkingOrAsking(t *testing.T) {
	w := newNoticeWorld(t)
	for _, state := range []string{baseds.AgentState_Working, baseds.AgentState_Asking, baseds.AgentState_Waiting} {
		w.setState(agentsTabB, state)
		w.pass()
		if got := w.delivered(); len(got) != 0 {
			t.Fatalf("a worker that is %s sent %+v", state, got)
		}
		w.wantNoMarksChanged("a worker that is " + state)
	}
	// an open question reads as asking too, whatever the status says
	w.setState(agentsTabB, baseds.AgentState_Idle)
	w.tab(agentsTabB).OpenAsk = true
	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("a worker with a question open sent %+v", got)
	}
}

func TestNotifyWorkerParentsHoldsTheNoticeForAParentTabWithNoRosterRow(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA) // the tab exists, its shell is not running yet
	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("a notice went to a parent with no agent: %+v", got)
	}
	w.wantNoMarksChanged("a parent with no roster row")
	if w.existsCalls != 1 {
		t.Fatalf("the parent's tab was read %d times, want once", w.existsCalls)
	}
	// held with backoff: the next passes inside the hold do not read it again
	w.pass()
	if w.existsCalls != 1 {
		t.Errorf("a held worker's parent was read again: %d reads", w.existsCalls)
	}
	// its agent comes back: the held notice goes once the hold ends, and the worker was never an orphan
	w.tab(agentsTabA).ShellRunning = true
	w.now = w.now.Add(originAbsentHoldMax + time.Second)
	w.pass()
	if got := w.delivered(); len(got) != 1 || got[0].blockId != agentsBlockA {
		t.Fatalf("after the parent's agent came back: %+v, want the notice", got)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentOrphanTs) {
		t.Errorf("a worker whose parent had no roster row was marked an orphan: %v", w.workerMeta())
	}
}

func TestNotifyWorkerParentsHoldsAWorkerStillWorkingWithoutBackingOff(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA)
	w.setState(agentsTabB, baseds.AgentState_Working)
	w.pass()
	// the worker's own side is not done, so the missing parent costs it nothing: it finishes, and the next pass asks again
	w.setState(agentsTabB, baseds.AgentState_Idle)
	w.tab(agentsTabA).ShellRunning = true
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("a worker that finished right after was held back: %+v", got)
	}
}

func TestNotifyWorkerParentsMarksAnOrphanWhenItsParentTabIsGone(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA)
	w.tabExists[agentsTabA] = false

	w.pass()
	if got := w.delivered(); len(got) != 0 || len(w.woken) != 0 {
		t.Fatalf("a gone parent was told: %+v %+v", got, w.woken)
	}
	m := w.workerMeta()
	if m.HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(m, waveobj.MetaKey_AgentOrphanTs) != w.now.UnixMilli() ||
		m.GetString(waveobj.MetaKey_AgentOrphanLine, "") != "Found the flaky test: it sleeps 50 ms." {
		t.Fatalf("worker marks = %v, want the notice cleared, the orphan time and the first line of its answer", m)
	}
	if m.HasKey(waveobj.MetaKey_AgentNoticeTs) {
		t.Errorf("an orphan was recorded as told: %v", m)
	}
	if !slices.Equal(w.slept, []string{agentsBlockB}) {
		t.Errorf("the orphan was slept %v, want its block put to sleep once", w.slept)
	}
	// once is enough
	w.pass()
	if w.updates != 1 {
		t.Errorf("a second pass wrote again: %d writes", w.updates)
	}
}

func TestNotifyWorkerParentsOrphanWithNoAnswerGetsNoLine(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA)
	w.tabExists[agentsTabA] = false
	w.answer = ""
	w.pass()
	m := w.workerMeta()
	if metaMillis(m, waveobj.MetaKey_AgentOrphanTs) == 0 || m.HasKey(waveobj.MetaKey_AgentOrphanLine) {
		t.Fatalf("worker marks = %v, want the orphan time and no line", m)
	}
}

func TestNotifyWorkerParentsOrphanWaitsForItsTurnToEnd(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA)
	w.tabExists[agentsTabA] = false
	w.setState(agentsTabB, baseds.AgentState_Working)
	w.pass()
	w.wantNoMarksChanged("an orphan still working")
	w.setState(agentsTabB, baseds.AgentState_Idle)
	w.pass()
	if metaMillis(w.workerMeta(), waveobj.MetaKey_AgentOrphanTs) == 0 {
		t.Fatalf("an orphan idle after its turn was not marked: %v", w.workerMeta())
	}
}

func TestNotifyWorkerParentsLeavesAnOrphanThePersonResumedAlone(t *testing.T) {
	w := newNoticeWorld(t)
	w.noRosterRow(agentsTabA)
	w.tabExists[agentsTabA] = false
	// a turn the person typed into it raises nothing: no notice is owed
	w.meta[agentsBlockB] = waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(123), waveobj.MetaKey_AgentTurnEnd: int64(9000)}
	w.pass()
	if w.updates != 0 || w.existsCalls != 0 {
		t.Fatalf("a worker with nothing owed was examined: %d writes, %d tab reads", w.updates, w.existsCalls)
	}
}

func TestNotifyWorkerParentsWaitsOnABrainstormRead(t *testing.T) {
	w := newNoticeWorld(t)
	w.tab(agentsTabB).Tab.Meta[waveobj.MetaKey_BrainstormJudgeState] = "reading"
	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("a worker whose judge is reading sent %+v", got)
	}
	w.wantNoMarksChanged("a brainstorm read")
	// the reading state clears (the judge's line opened a turn, or its failure settled the worker): the notice goes
	delete(w.tab(agentsTabB).Tab.Meta, waveobj.MetaKey_BrainstormJudgeState)
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("after the read ended: %+v, want the notice", got)
	}
}

func TestNotifyWorkerParentsWaitsForTheWorkersOfAWorker(t *testing.T) {
	w := newNoticeWorld(t)
	child := agentFacts(agentsTabD, "grandchild", agentsBlockD, "claude", baseds.AgentState_Working)
	child.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabB}
	w.facts.Tabs = append(w.facts.Tabs, child)
	w.meta[agentsBlockD] = waveobj.MetaMapType{}
	workerBlocksAdd(agentsBlockD)

	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("a worker whose own worker still runs sent %+v", got)
	}
	w.wantNoMarksChanged("a worker with its own worker running")
	w.setState(agentsTabD, baseds.AgentState_Asking)
	w.pass()
	if got := w.delivered(); len(got) != 0 {
		t.Fatalf("a worker whose own worker is asking sent %+v", got)
	}
	w.setState(agentsTabD, baseds.AgentState_Idle)
	w.pass()
	if got := w.delivered(); len(got) != 1 || got[0].blockId != agentsBlockA {
		t.Fatalf("once its worker is idle: %+v, want the notice to the parent", got)
	}
}

func TestNotifyWorkerParentsTellsOneParentOneNoticePerPass(t *testing.T) {
	w := newNoticeWorld(t)
	second := agentFacts(agentsTabC, "second", agentsBlockC, "claude", baseds.AgentState_Idle)
	second.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}
	w.facts.Tabs = append(w.facts.Tabs, second)
	w.meta[agentsBlockC] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(noticeOwedAt), waveobj.MetaKey_AgentTurnEnd: int64(turnEndedAt)}
	workerBlocksAdd(agentsBlockC)

	// the first notice opens a turn in the parent: the second would land in it, so it waits for the next pass
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("one pass sent %d notices to one parent, want 1: %+v", len(got), got)
	}
	w.pass()
	if got := w.delivered(); len(got) != 2 || got[0].text == got[1].text {
		t.Fatalf("after the next pass: %+v, want both workers' notices", got)
	}
}

func TestNotifyWorkerParentsPutsTheWorkerToSleepTheWayThePersonsSleepDoes(t *testing.T) {
	w := newNoticeWorld(t)
	// a claude whose compaction pays off is compacted first: the sleep loop sleeps it once the summary lands
	w.compacting[agentsBlockB] = true
	w.pass()
	if !slices.Equal(w.compactAsked, []string{agentsBlockB}) || len(w.slept) != 0 {
		t.Fatalf("compaction asked for %v, slept %v, want the compaction asked and no sleep yet", w.compactAsked, w.slept)
	}

	// when none pays off it sleeps at once, after the compaction was asked about
	w = newNoticeWorld(t)
	w.pass()
	if !slices.Equal(w.compactAsked, []string{agentsBlockB}) || !slices.Equal(w.slept, []string{agentsBlockB}) {
		t.Fatalf("compaction asked for %v, slept %v, want both, in that order", w.compactAsked, w.slept)
	}
}

func TestNotifyWorkerParentsSleepRefusalIsLoggedAndTheNoticeStays(t *testing.T) {
	w := newNoticeWorld(t)
	w.sleepErr = errors.New("agent \"scout\" has no session to resume yet; it cannot sleep")
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("deliveries = %+v", got)
	}
	if w.workerMeta().HasKey(waveobj.MetaKey_AgentNoticeOwed) || metaMillis(w.workerMeta(), waveobj.MetaKey_AgentNoticeTs) == 0 {
		t.Errorf("a refused sleep undid the notice's marks: %v", w.workerMeta())
	}
}

func TestNotifyWorkerParentsDoesNotSleepAWorkerThatSleptAlready(t *testing.T) {
	w := newNoticeWorld(t)
	w.asleep(agentsTabB) // the 5-minute rule took it while its parent was busy
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("a sleeping worker's turn ended, its notice is still owed: %+v", got)
	}
	if len(w.compactAsked) != 0 || len(w.slept) != 0 {
		t.Errorf("a worker already asleep was slept again: asked %v, slept %v", w.compactAsked, w.slept)
	}
}

func TestNotifyWorkerParentsReadsNothingWithNoWorker(t *testing.T) {
	w := newNoticeWorld(t)
	workerBlocksRemove(agentsBlockB)
	w.pass()
	w.pass()
	if w.rosterReads != 0 || w.updates != 0 || len(w.delivered()) != 0 {
		t.Fatalf("with no worker block the pass read the roster %d times, wrote %d, sent %+v", w.rosterReads, w.updates, w.delivered())
	}
	workerBlocksAdd(agentsBlockB)
	w.pass()
	if w.rosterReads != 1 {
		t.Fatalf("with a worker the pass read the roster %d times, want once", w.rosterReads)
	}
}

func TestNotifyWorkerParentsSeedsBeforeItLooks(t *testing.T) {
	w := newNoticeWorld(t)
	workerBlocksRemove(agentsBlockB)
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) {
		return []*waveobj.Tab{{OID: agentsTabB, BlockIds: []string{agentsBlockB}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}}}, nil
	}
	w.pass()
	if got := w.delivered(); len(got) != 1 {
		t.Fatalf("a worker an earlier run left open was not told of: %+v", got)
	}
}

func TestFirstAnswerLine(t *testing.T) {
	cases := []struct{ name, answer, want string }{
		{"empty", "", ""},
		{"blank lines only", "\n  \n\t\n", ""},
		{"one line", "Done.", "Done."},
		{"the first line of several", "Found it.\nSecond.\nThird.", "Found it."},
		{"leading blank lines and indent", "\n\n   The answer.  \nrest", "The answer."},
		{"a long line is cut", strings.Repeat("x", 500), strings.Repeat("x", workerOrphanLineMax-1) + "…"},
	}
	for _, c := range cases {
		if got := firstAnswerLine(c.answer); got != c.want {
			t.Errorf("%s: firstAnswerLine = %q, want %q", c.name, got, c.want)
		}
	}
}
