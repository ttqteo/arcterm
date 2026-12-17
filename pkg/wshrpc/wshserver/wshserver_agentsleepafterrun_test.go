// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bytes"
	"context"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// afterRunTimerFake is one countdown the fake clock holds.
type afterRunTimerFake struct {
	d       time.Duration
	f       func()
	stopped bool
}

// runSleepWorld scripts one brainstorm agent armed to sleep after its run: the roster, the clock, the timers, its
// brainstorm.json, and what was slept and announced.
type runSleepWorld struct {
	t          *testing.T
	facts      *agentRosterFacts
	path       string
	now        time.Time
	enabled    bool
	timers     []*afterRunTimerFake
	background []string
	slept      []string
	notices    []wshrpc.NotifyCommandData
}

func newRunSleepWorld(t *testing.T) *runSleepWorld {
	t.Helper()
	w := &runSleepWorld{
		t:       t,
		facts:   &agentRosterFacts{Tabs: []agentTabFacts{agentFacts(agentsTabA, "design", agentsBlockA, "claude", baseds.AgentState_Idle)}},
		path:    filepath.Join(t.TempDir(), "brainstorm.json"),
		now:     time.Date(2026, 11, 2, 9, 0, 0, 0, time.UTC),
		enabled: true,
	}
	scriptAgents(t, w.facts)
	w.writeRun("")
	swap(t, &runSleeps, map[string]*runSleep{})
	swap(t, &runSleepNotify, func(n wshrpc.NotifyCommandData) { w.notices = append(w.notices, n) })
	swap(t, &currentSleepSettings, func() agentsleep.Settings { return agentsleep.Settings{Enabled: w.enabled} })
	swap(t, &afterRunNow, func() time.Time { return w.now })
	swap(t, &afterRunTimer, func(d time.Duration, f func()) func() bool {
		ft := &afterRunTimerFake{d: d, f: f}
		w.timers = append(w.timers, ft)
		return func() bool { ft.stopped = true; return true }
	})
	swap(t, &sleepAfterRunAgent, func(_ context.Context, row *agentRow, force bool) (*wshrpc.CommandAgentsSleepRtnData, error) {
		if force {
			t.Errorf("slept %s forced; this sleep never forces", row.Name)
		}
		if len(w.background) > 0 {
			return &wshrpc.CommandAgentsSleepRtnData{Background: w.background}, nil
		}
		w.slept = append(w.slept, row.blockId)
		return &wshrpc.CommandAgentsSleepRtnData{FreedBytes: 300 * mib}, nil
	})
	return w
}

// writeRun writes the brainstorm.json with run set to runId, null when it is "".
func (w *runSleepWorld) writeRun(runId string) {
	w.t.Helper()
	run := "null"
	if runId != "" {
		run = `"` + runId + `"`
	}
	if err := os.WriteFile(w.path, []byte(`{"v":1,"title":"t","run":`+run+`}`), 0o644); err != nil {
		w.t.Fatal(err)
	}
}

func (w *runSleepWorld) arm(runId string) {
	w.t.Helper()
	err := (&WshServer{}).AgentsSleepAfterRunCommand(context.Background(), wshrpc.CommandAgentsSleepAfterRunData{Tab: agentsTabA, RunId: runId, Path: w.path})
	if err != nil {
		w.t.Fatal(err)
	}
}

// report is one agent:status the agent sends.
func (w *runSleepWorld) report(state, hook string) {
	w.t.Helper()
	w.facts.Tabs[0].Status.State, w.facts.Tabs[0].Status.Hook = state, hook
	oref := blockORef(agentsBlockA)
	noteRunSleepStatus(context.Background(), &wps.WaveEvent{
		Event: wps.Event_AgentStatus,
		Data:  baseds.AgentStatusData{ORef: oref, State: state, Hook: hook, Agent: "claude"},
	})
}

// running is the countdowns not stopped.
func (w *runSleepWorld) running() []*afterRunTimerFake {
	var live []*afterRunTimerFake
	for _, ft := range w.timers {
		if !ft.stopped {
			live = append(live, ft)
		}
	}
	return live
}

// fireAll runs every countdown, stopped ones included: a stopped timer's callback that raced its stop still must not
// sleep anything.
func (w *runSleepWorld) fireAll() {
	for _, ft := range w.timers {
		ft.f()
	}
}

func (w *runSleepWorld) armed() bool {
	_, ok := runSleeps[agentsBlockA]
	return ok
}

func TestSleepAfterRunWaitsForTheTurnThatRecordsTheRun(t *testing.T) {
	w := newRunSleepWorld(t)
	w.facts.Tabs[0].Status.State = baseds.AgentState_Working // the approved turn is still going
	w.arm("run-42")
	if len(w.timers) != 0 {
		t.Fatalf("a countdown started at the arm, before the run was recorded")
	}

	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop) // the approved turn ends without the run
	if len(w.timers) != 0 {
		t.Fatalf("a turn that did not record the run started the countdown")
	}

	w.report(baseds.AgentState_Working, "")
	w.writeRun("run-42")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	live := w.running()
	if len(live) != 1 || live[0].d != sleepAfterRunWait {
		t.Fatalf("countdowns = %+v, want one of %v once the run is recorded", w.timers, sleepAfterRunWait)
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop) // a second idle does not start another
	if len(w.timers) != 1 {
		t.Fatalf("countdowns = %d, want the one", len(w.timers))
	}

	w.fireAll()
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept = %v, want the agent", w.slept)
	}
	if len(w.notices) != 1 || w.notices[0].Title != "Put design to sleep" || w.notices[0].Message != "freed 300 MB" {
		t.Errorf("notices = %+v, want one naming the agent and the RAM freed", w.notices)
	}
	if w.armed() {
		t.Errorf("the entry stays after the sleep")
	}
}

func TestSleepAfterRunStartsAtOnceWhenTheRunIsAlreadyRecorded(t *testing.T) {
	w := newRunSleepWorld(t)
	w.writeRun("run-42")
	w.arm("run-42")
	if len(w.running()) != 1 {
		t.Fatalf("countdowns = %d, want one started at the arm", len(w.running()))
	}
	w.fireAll()
	if len(w.slept) != 1 {
		t.Errorf("slept = %v, want the agent", w.slept)
	}
}

func TestSleepAfterRunIgnoresAnotherRunsId(t *testing.T) {
	w := newRunSleepWorld(t)
	w.writeRun("run-old")
	w.arm("run-42")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.timers) != 0 {
		t.Errorf("a file naming another run started the countdown")
	}
}

func TestSleepAfterRunWorkingCancelsTheCountdown(t *testing.T) {
	w := newRunSleepWorld(t)
	w.arm("run-42")
	w.writeRun("run-42")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	w.report(baseds.AgentState_Working, "") // the person typed to it
	if len(w.running()) != 0 || w.armed() {
		t.Fatalf("running = %d, armed = %v, want the countdown stopped and the entry dropped", len(w.running()), w.armed())
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	w.fireAll()
	if len(w.slept) != 0 || len(w.notices) != 0 {
		t.Errorf("slept = %v, notices = %v, want the agent left to the 30-minute rule", w.slept, w.notices)
	}
}

func TestSleepAfterRunDropsAnEntryNotRecordedIn10Minutes(t *testing.T) {
	w := newRunSleepWorld(t)
	w.arm("run-42")
	w.now = w.now.Add(sleepAfterRunGiveUp + time.Second)
	w.writeRun("run-42")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.timers) != 0 || w.armed() {
		t.Errorf("timers = %d, armed = %v, want the late entry dropped", len(w.timers), w.armed())
	}
}

func TestSleepAfterRunIgnoresASessionStartIdle(t *testing.T) {
	w := newRunSleepWorld(t)
	w.arm("run-42")
	w.writeRun("run-42")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_SessionStart)
	if len(w.timers) != 0 {
		t.Errorf("a SessionStart idle started the countdown")
	}
}

func TestSleepAfterRunFollowsTheSetting(t *testing.T) {
	t.Run("off at the arm", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.enabled = false
		w.writeRun("run-42")
		w.arm("run-42")
		if w.armed() || len(w.timers) != 0 {
			t.Errorf("armed with Sleep idle agents off")
		}
	})
	t.Run("off at the fire", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.writeRun("run-42")
		w.arm("run-42")
		w.enabled = false
		w.fireAll()
		if len(w.slept) != 0 {
			t.Errorf("slept = %v with Sleep idle agents off", w.slept)
		}
	})
}

func TestSleepAfterRunSkipsWhatAPersonsSleepWould(t *testing.T) {
	t.Run("background work", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.background = []string{"npm run dev"}
		w.writeRun("run-42")
		w.arm("run-42")
		w.fireAll()
		if len(w.slept) != 0 || len(w.notices) != 0 || w.armed() {
			t.Errorf("slept = %v, notices = %v, armed = %v, want nothing slept and the entry dropped", w.slept, w.notices, w.armed())
		}
	})
	// the person's Sleep puts an agent that waits on the person to sleep; this one nobody asked for, and it refuses it,
	// naming what it waits on
	for name, setup := range map[string]func(w *runSleepWorld){
		"waiting on a permission": func(w *runSleepWorld) { w.facts.Tabs[0].Status.State = baseds.AgentState_Waiting },
		"a question open":         func(w *runSleepWorld) { w.facts.Tabs[0].OpenAsk = true },
		"asking by its status":    func(w *runSleepWorld) { w.facts.Tabs[0].Status.State = baseds.AgentState_Asking },
	} {
		t.Run(name, func(t *testing.T) {
			w := newRunSleepWorld(t)
			w.writeRun("run-42")
			w.arm("run-42")
			setup(w)
			var logged bytes.Buffer
			prevLog := log.Writer()
			log.SetOutput(&logged)
			t.Cleanup(func() { log.SetOutput(prevLog) })
			w.fireAll()
			if len(w.slept) != 0 || len(w.notices) != 0 {
				t.Errorf("slept = %v, want an agent %s left awake", w.slept, name)
			}
			if !strings.Contains(logged.String(), "waiting on the person") {
				t.Errorf("log = %q, want the refusal to say the agent is waiting on the person", logged.String())
			}
		})
	}
}

func TestSleepAfterRunRefusesAPathThatIsNoBrainstorm(t *testing.T) {
	newRunSleepWorld(t)
	err := (&WshServer{}).AgentsSleepAfterRunCommand(context.Background(), wshrpc.CommandAgentsSleepAfterRunData{Tab: agentsTabA, RunId: "run-42", Path: "/etc/passwd"})
	if err == nil {
		t.Errorf("armed on a file that is not a brainstorm.json")
	}
}

// ---- the sleep after a Save for later: AgentsSleepAfterSaveCommand ----

func (w *runSleepWorld) armSave() {
	w.t.Helper()
	if err := (&WshServer{}).AgentsSleepAfterSaveCommand(context.Background(), wshrpc.CommandAgentsSleepAfterSaveData{Tab: agentsTabA}); err != nil {
		w.t.Fatal(err)
	}
}

func (w *runSleepWorld) cancelSave() {
	w.t.Helper()
	if err := (&WshServer{}).AgentsSleepAfterSaveCommand(context.Background(), wshrpc.CommandAgentsSleepAfterSaveData{Tab: agentsTabA, Cancel: true}); err != nil {
		w.t.Fatal(err)
	}
}

// the 15 seconds start at the end of the first turn that began after the arming: the line the save sends starts it. An
// agent already idle at the arming, and an idle report that no working one came before, start nothing.
func TestSleepAfterSaveCountsFromTheEndOfTheTurnItsLineStarts(t *testing.T) {
	w := newRunSleepWorld(t)
	w.armSave() // the agent is idle, waiting on the card the person pressed
	if len(w.timers) != 0 || !w.armed() {
		t.Fatalf("timers = %d, armed = %v, want an entry and no countdown at the arming itself", len(w.timers), w.armed())
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop) // a late report of the turn before the arming
	if len(w.timers) != 0 {
		t.Fatalf("an idle report with no turn begun after the arming started the countdown")
	}
	w.report(baseds.AgentState_Working, "") // the line the save sent
	if len(w.timers) != 0 {
		t.Fatalf("a turn that has begun started the countdown before it ended")
	}
	w.report(baseds.AgentState_Working, "") // a tool call of the same turn
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	live := w.running()
	if len(live) != 1 || live[0].d != sleepAfterRunWait {
		t.Fatalf("countdowns = %+v, want one of %v once the turn has ended", w.timers, sleepAfterRunWait)
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop) // a second idle does not start another
	if len(w.timers) != 1 {
		t.Fatalf("countdowns = %d, want the one", len(w.timers))
	}
	w.fireAll()
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept = %v, want the agent", w.slept)
	}
	if len(w.notices) != 1 || w.notices[0].Title != "Put design to sleep" {
		t.Errorf("notices = %+v, want one naming the agent", w.notices)
	}
	if w.armed() {
		t.Errorf("the entry stays after the sleep")
	}
}

// a turn that was running when the save armed began before it: its end starts nothing, and the next turn's does
func TestSleepAfterSaveIgnoresTheTurnThatWasRunningAtTheArming(t *testing.T) {
	w := newRunSleepWorld(t)
	w.facts.Tabs[0].Status.State = baseds.AgentState_Working
	w.armSave()
	w.report(baseds.AgentState_Working, "") // the old turn goes on
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.timers) != 0 {
		t.Fatalf("the end of a turn that began before the arming started the countdown")
	}
	w.report(baseds.AgentState_Working, "")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.running()) != 1 {
		t.Fatalf("countdowns = %d, want one at the end of the first turn after the arming", len(w.running()))
	}
}

func TestSleepAfterSaveIgnoresASessionStartIdle(t *testing.T) {
	w := newRunSleepWorld(t)
	w.armSave()
	w.report(baseds.AgentState_Working, "")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_SessionStart)
	if len(w.timers) != 0 {
		t.Errorf("a SessionStart idle ended the turn")
	}
}

// the rest is the run sleep's own path: the person typing drops it, the setting turns it off, an agent that waits on the
// person is refused, and an entry whose turn never comes is dropped after 10 minutes
func TestSleepAfterSaveWorkingCancelsTheCountdown(t *testing.T) {
	w := newRunSleepWorld(t)
	w.armSave()
	w.report(baseds.AgentState_Working, "")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	w.report(baseds.AgentState_Working, "") // the person typed to it
	if len(w.running()) != 0 || w.armed() {
		t.Fatalf("running = %d, armed = %v, want the countdown stopped and the entry dropped", len(w.running()), w.armed())
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	w.fireAll()
	if len(w.slept) != 0 || len(w.notices) != 0 {
		t.Errorf("slept = %v, notices = %v, want the agent left to the 30-minute rule", w.slept, w.notices)
	}
}

func TestSleepAfterSaveDropsAnEntryWhoseTurnNeverCameIn10Minutes(t *testing.T) {
	w := newRunSleepWorld(t)
	w.armSave()
	w.now = w.now.Add(sleepAfterRunGiveUp + time.Second)
	w.report(baseds.AgentState_Working, "")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.timers) != 0 || w.armed() {
		t.Errorf("timers = %d, armed = %v, want the late entry dropped", len(w.timers), w.armed())
	}
}

func TestSleepAfterSaveFollowsTheSetting(t *testing.T) {
	t.Run("off at the arm", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.enabled = false
		w.armSave()
		if w.armed() || len(w.timers) != 0 {
			t.Errorf("armed with Sleep idle agents off")
		}
	})
	t.Run("off at the fire", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.armSave()
		w.report(baseds.AgentState_Working, "")
		w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
		w.enabled = false
		w.fireAll()
		if len(w.slept) != 0 {
			t.Errorf("slept = %v with Sleep idle agents off", w.slept)
		}
	})
}

func TestSleepAfterSaveSkipsWhatAPersonsSleepWould(t *testing.T) {
	t.Run("background work", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.background = []string{"npm run dev"}
		w.armSave()
		w.report(baseds.AgentState_Working, "")
		w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
		w.fireAll()
		if len(w.slept) != 0 || len(w.notices) != 0 || w.armed() {
			t.Errorf("slept = %v, notices = %v, armed = %v, want nothing slept and the entry dropped", w.slept, w.notices, w.armed())
		}
	})
	for name, setup := range map[string]func(w *runSleepWorld){
		"waiting on a permission": func(w *runSleepWorld) { w.facts.Tabs[0].Status.State = baseds.AgentState_Waiting },
		"a question open":         func(w *runSleepWorld) { w.facts.Tabs[0].OpenAsk = true },
		"asking by its status":    func(w *runSleepWorld) { w.facts.Tabs[0].Status.State = baseds.AgentState_Asking },
	} {
		t.Run(name, func(t *testing.T) {
			w := newRunSleepWorld(t)
			w.armSave()
			w.report(baseds.AgentState_Working, "")
			w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
			setup(w)
			var logged bytes.Buffer
			prevLog := log.Writer()
			log.SetOutput(&logged)
			t.Cleanup(func() { log.SetOutput(prevLog) })
			w.fireAll()
			if len(w.slept) != 0 || len(w.notices) != 0 {
				t.Errorf("slept = %v, want an agent %s left awake", w.slept, name)
			}
			if !strings.Contains(logged.String(), "waiting on the person") {
				t.Errorf("log = %q, want the refusal to say the agent is waiting on the person", logged.String())
			}
		})
	}
}

// Cancel (Undo of the save) drops the save's entry, a countdown already running included, and never a run's
func TestSleepAfterSaveCancelDropsTheSavesEntryAndNeverARuns(t *testing.T) {
	t.Run("a save not yet counting", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.armSave()
		w.cancelSave()
		if w.armed() {
			t.Fatalf("the entry stays after Cancel")
		}
		w.report(baseds.AgentState_Working, "")
		w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
		if len(w.timers) != 0 {
			t.Errorf("a turn after Cancel started a countdown")
		}
	})
	t.Run("a save already counting", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.armSave()
		w.report(baseds.AgentState_Working, "")
		w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
		if len(w.running()) != 1 {
			t.Fatalf("countdowns = %d, want one", len(w.running()))
		}
		w.cancelSave()
		if len(w.running()) != 0 || w.armed() {
			t.Errorf("running = %d, armed = %v, want the countdown stopped and the entry dropped", len(w.running()), w.armed())
		}
		w.fireAll()
		if len(w.slept) != 0 {
			t.Errorf("slept = %v after Cancel, want none even if the stopped timer's callback raced its stop", w.slept)
		}
	})
	t.Run("a run's entry", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.arm("run-42")
		w.cancelSave()
		if !w.armed() {
			t.Fatalf("Cancel dropped the sleep a run armed")
		}
		w.writeRun("run-42")
		w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
		if len(w.running()) != 1 {
			t.Errorf("countdowns = %d, want the run's sleep to go on", len(w.running()))
		}
	})
	t.Run("nothing armed", func(t *testing.T) {
		w := newRunSleepWorld(t)
		w.cancelSave() // a save that armed nothing (the setting was off): no error
	})
}

// a second save re-arms: the new entry takes the place of the old, stopping a countdown the old one had
func TestSleepAfterSaveArmedAgainReplacesTheEntry(t *testing.T) {
	w := newRunSleepWorld(t)
	w.armSave()
	w.report(baseds.AgentState_Working, "")
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop)
	if len(w.running()) != 1 {
		t.Fatalf("countdowns = %d, want one", len(w.running()))
	}
	w.armSave()
	if len(w.running()) != 0 || !w.armed() {
		t.Fatalf("running = %d, armed = %v, want the old countdown stopped and a fresh entry", len(w.running()), w.armed())
	}
	w.report(baseds.AgentState_Idle, baseds.AgentHook_Stop) // no turn began since the new arming
	if len(w.running()) != 0 {
		t.Errorf("the new entry counted from a turn that began before it")
	}
}

func TestSleepAfterSaveRefusesATabThatIsNoAgent(t *testing.T) {
	newRunSleepWorld(t)
	err := (&WshServer{}).AgentsSleepAfterSaveCommand(context.Background(), wshrpc.CommandAgentsSleepAfterSaveData{Tab: "no-such-tab"})
	if err == nil {
		t.Errorf("armed an agent that does not exist")
	}
}
