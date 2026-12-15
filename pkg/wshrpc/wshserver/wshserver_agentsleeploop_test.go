// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/shirou/gopsutil/v4/mem"
	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const mib = 1 << 20

// loopWorld scripts what one sleep-loop check reads and does: the roster, the clock, free RAM, each tree's CPU
// total, the frontend's viewing push, and which agents the loop put to sleep.
type loopWorld struct {
	t       *testing.T
	facts   *agentRosterFacts
	start   time.Time
	loop    *sleepLoop
	enabled bool
	after   time.Duration

	freeBytes  uint64
	cpuMs      func(blockId string, minute int) float64 // the commands' cumulative CPU time at a minute of the run
	agentMs    func(blockId string, minute int) float64 // the agent's own process's, likewise
	agentBytes map[string]uint64                        // what each agent's own process holds
	written    map[string]time.Time                     // when each transcript was last written, by path
	freed      map[string]uint64
	sleepErr   map[string]error
	background map[string][]string // what sleepAgent says still runs, per block

	minute  int
	started bool     // a check has run
	slept   []string // block ids, in order
	notices []wshrpc.NotifyCommandData
}

func newLoopWorld(t *testing.T, tabs ...agentTabFacts) *loopWorld {
	t.Helper()
	w := &loopWorld{
		t:          t,
		facts:      &agentRosterFacts{Tabs: tabs},
		start:      time.Date(2026, 10, 9, 9, 0, 0, 0, time.UTC),
		enabled:    true,
		after:      30 * time.Minute,
		freeBytes:  8 << 30,
		cpuMs:      func(string, int) float64 { return 1000 }, // flat: the trees do no work
		agentMs:    func(string, int) float64 { return 500 },  // flat: the agents' own processes do none either
		agentBytes: map[string]uint64{},
		written:    map[string]time.Time{},
		freed:      map[string]uint64{},
		sleepErr:   map[string]error{},
		background: map[string][]string{},
	}
	scriptAgents(t, w.facts)
	swap(t, &viewing, viewingPush{})
	swap(t, &lastSubmit, func(string) time.Time { return time.Time{} }) // no prompt reached any agent
	swap(t, &virtualMemory, func(context.Context) (*mem.VirtualMemoryStat, error) {
		return &mem.VirtualMemoryStat{Total: 16 << 30, Available: w.freeBytes}, nil
	})
	swap(t, &readAgentTree, func(blockId string) (agentTree, bool) {
		cmds := w.cpuMs(blockId, w.minute)
		return agentTree{wholeMs: cmds + w.agentMs(blockId, w.minute), commandsMs: cmds, agentBytes: w.agentBytes[blockId]}, true
	})
	swap(t, &transcriptModTime, func(path string) (time.Time, bool) {
		if at, ok := w.written[path]; ok {
			return at, true
		}
		return w.start.Add(-time.Hour), true // written before the run began
	})
	w.loop = &sleepLoop{
		idle:     agentsleep.NewIdleTracker(),
		cpu:      agentsleep.NewCPURing(),
		now:      func() time.Time { return w.start.Add(time.Duration(w.minute) * time.Minute) },
		settings: func() agentsleep.Settings { return agentsleep.Settings{Enabled: w.enabled, After: w.after} },
		notify:   func(n wshrpc.NotifyCommandData) { w.notices = append(w.notices, n) },
		sleep: func(_ context.Context, row *agentRow, force bool) (*wshrpc.CommandAgentsSleepRtnData, error) {
			if force {
				t.Errorf("the loop slept %s forced; only a person's confirmed Sleep forces", row.Name)
			}
			if err := w.sleepErr[row.blockId]; err != nil {
				return nil, err
			}
			if bg := w.background[row.blockId]; len(bg) > 0 {
				return &wshrpc.CommandAgentsSleepRtnData{Background: bg}, nil
			}
			w.slept = append(w.slept, row.blockId)
			return &wshrpc.CommandAgentsSleepRtnData{FreedBytes: w.freed[row.blockId]}, nil
		},
	}
	return w
}

// tickAt runs one check at the given minute of the run.
func (w *loopWorld) tickAt(minute int) {
	w.t.Helper()
	w.minute = minute
	w.started = true
	w.loop.tick(context.Background())
}

// tickTo runs a check every minute through minute, beginning with minute 0 on the first call.
func (w *loopWorld) tickTo(minute int) {
	w.t.Helper()
	if !w.started {
		w.tickAt(0)
	}
	for w.minute < minute {
		w.tickAt(w.minute + 1)
	}
}

func claudeTab(t *testing.T, tabId, name, blockId, state string) agentTabFacts {
	t.Helper()
	tf := agentFacts(tabId, name, blockId, "claude", state)
	tf.Status.TranscriptPath = writeTranscript(t, "session-"+name)
	return tf
}

func TestSleepTickSleepsAnAgentIdleFor30Minutes(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.freed[agentsBlockA] = 300 * mib

	w.tickAt(0) // first seen idle
	for minute := 1; minute < 30; minute++ {
		w.tickAt(minute)
		if len(w.slept) != 0 {
			t.Fatalf("slept at minute %d, want no sleep before 30 minutes idle", minute)
		}
	}
	w.tickAt(30)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept = %v at minute 30, want the agent put to sleep once", w.slept)
	}

	// the roster now holds it asleep: later checks leave it alone, and its idle clock is gone for its next wake
	w.facts.Tabs[0] = sleepingClaude(w.loop.now())
	w.tickTo(34)
	if len(w.slept) != 1 {
		t.Errorf("slept = %v, want a sleeping agent left alone", w.slept)
	}
	if got := w.loop.idle.Observe(agentsBlockA, true, w.loop.now()); !got.Equal(w.loop.now()) {
		t.Errorf("idle since %v after waking, want a fresh stretch from %v", got, w.loop.now())
	}
}

func TestSleepTickLeavesAViewedAgentAlone(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	push := func() { viewing = viewingPush{tabs: []string{agentsTabA}, at: w.loop.now()} }

	for minute := 0; minute <= 40; minute++ {
		w.minute = minute
		push() // the frontend repeats its push while the window is up
		w.loop.tick(context.Background())
	}
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v, want an agent on screen left awake", w.slept)
	}

	// the window closes: the push goes stale after 3 minutes and the long-idle agent sleeps
	w.tickAt(42)
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v at minute 42, want the push to still count within 3 minutes", w.slept)
	}
	w.tickAt(44)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Errorf("slept = %v, want the agent to sleep once the push expired", w.slept)
	}
}

func TestSleepTickRAMTriggerSleepsOneEarly(t *testing.T) {
	// B has been idle since minute 0, A since minute 3
	a := claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Working)
	b := claudeTab(t, agentsTabB, "api", agentsBlockB, baseds.AgentState_Idle)
	w := newLoopWorld(t, a, b)

	w.tickTo(2)
	w.facts.Tabs[0].Status.State = baseds.AgentState_Idle
	w.tickTo(8)
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v with plenty of RAM free, want nothing before 30 minutes", w.slept)
	}
	w.freeBytes = 800 * mib // under 1 GiB
	w.tickAt(9)             // A has been idle 6 minutes, B 9
	if !slices.Equal(w.slept, []string{agentsBlockB}) {
		t.Fatalf("slept = %v, want only the longest-idle agent", w.slept)
	}
}

func TestSleepTickSleepsAClaudeThatSpinsWhileIdle(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	// claude.exe itself burns a core; nothing under it runs
	w.agentMs = func(_ string, minute int) float64 { return float64(minute) * 60_000 }

	w.tickTo(29)
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v before 30 minutes, want none", w.slept)
	}
	w.tickAt(30)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept = %v, want the spinning agent put to sleep at 30 minutes", w.slept)
	}
}

func TestSleepTickSleepsABloatedClaudeEarly(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.agentMs = func(_ string, minute int) float64 { return float64(minute) * 60_000 }
	w.agentBytes[agentsBlockA] = 2 << 30

	// its commands' CPU needs a full window of samples before it counts as quiet
	w.tickTo(4)
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v at minute 4, want none before a full CPU window", w.slept)
	}
	w.tickAt(5)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept = %v at minute 5, want the bloated agent asleep", w.slept)
	}
}

func TestSleepTickOffWhenTheSettingIsOff(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.enabled = false
	w.freeBytes = 100 * mib // even the RAM trigger is the setting's to switch off

	w.tickTo(45)
	if len(w.slept) != 0 || len(w.notices) != 0 {
		t.Fatalf("slept %v and noticed %v with the setting off, want nothing", w.slept, w.notices)
	}

	// switched back on, the idle clock starts then, not from before it was off
	w.enabled = true
	w.freeBytes = 8 << 30
	w.tickAt(46)
	w.tickTo(75)
	if len(w.slept) != 0 {
		t.Fatalf("slept = %v 29 minutes after the setting came back on, want the clock to have restarted", w.slept)
	}
	w.tickAt(76)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Errorf("slept = %v, want a sleep 30 minutes after the setting came back on", w.slept)
	}
}

func TestSleepTickNotifiesOncePerTick(t *testing.T) {
	a := claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle)
	b := claudeTab(t, agentsTabB, "api", agentsBlockB, baseds.AgentState_Idle)
	w := newLoopWorld(t, a, b)
	w.freed[agentsBlockA] = 200 * mib
	w.freed[agentsBlockB] = 320 * mib

	w.tickTo(29)
	if len(w.notices) != 0 {
		t.Fatalf("notices = %v before anything slept, want none", w.notices)
	}
	w.tickAt(30)
	if len(w.slept) != 2 {
		t.Fatalf("slept = %v, want both", w.slept)
	}
	want := wshrpc.NotifyCommandData{Title: "Put 2 agents to sleep", Message: "freed 520 MB", Level: "info"}
	if len(w.notices) != 1 || w.notices[0] != want {
		t.Fatalf("notices = %+v, want the one %+v", w.notices, want)
	}
}

func TestSleepTickCountsOnlyTheAgentsThatSlept(t *testing.T) {
	a := claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle)
	b := claudeTab(t, agentsTabB, "api", agentsBlockB, baseds.AgentState_Idle)
	c := claudeTab(t, agentsTabC, "docs", agentsBlockC, baseds.AgentState_Idle)
	w := newLoopWorld(t, a, b, c)
	w.freed[agentsBlockC] = 330 * mib
	w.sleepErr[agentsBlockA] = errors.New("did not stop")
	w.background[agentsBlockB] = []string{"dev server"} // started after the loop looked

	w.tickTo(30)
	if !slices.Equal(w.slept, []string{agentsBlockC}) {
		t.Fatalf("slept = %v, want only the agent that did", w.slept)
	}
	want := wshrpc.NotifyCommandData{Title: "Put 1 agent to sleep", Message: "freed 330 MB", Level: "info"}
	if len(w.notices) != 1 || w.notices[0] != want {
		t.Errorf("notices = %+v, want the one %+v", w.notices, want)
	}
}

func TestSleepTickNoticeFreedInGB(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.freed[agentsBlockA] = 1536 * mib
	w.tickTo(30)
	if len(w.notices) != 1 || w.notices[0].Message != "freed 1.5 GB" {
		t.Errorf("notices = %+v, want the freed RAM in GB", w.notices)
	}
}

func TestSleepTickSpares(t *testing.T) {
	cases := []struct {
		name  string
		setup func(t *testing.T, w *loopWorld)
	}{
		{"an agent working", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].Status.State = baseds.AgentState_Working
		}},
		{"an agent waiting on a permission", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].Status.State = baseds.AgentState_Waiting
		}},
		{"an agent with a question open", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].OpenAsk = true
			w.facts.Tabs[0].Status.State = baseds.AgentState_Asking
		}},
		{"an agent with a question open whose status reads idle", func(t *testing.T, w *loopWorld) {
			// the arc mod's card skips agent-hook's PreToolUse asking report, and Claude's idle_prompt reports idle
			// a minute into the open dialog: only the open ask says it waits on the person
			w.facts.Tabs[0].OpenAsk = true
		}},
		{"a run's worker", func(t *testing.T, w *loopWorld) {
			run := &waveobj.Run{OID: "run-a", Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + agentsTabA}}}}
			w.facts.Runs = append(w.facts.Runs, run)
		}},
		{"an agent with no session yet", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].Status.TranscriptPath = ""
		}},
		{"an agent whose tree is doing work", func(t *testing.T, w *loopWorld) {
			// 60% of one core, climbing
			w.cpuMs = func(_ string, minute int) float64 { return float64(minute) * 36_000 }
		}},
		{"an agent with a background task running", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "bg", backgroundTaskLine)
		}},
		{"a harness that cannot resume", func(t *testing.T, w *loopWorld) {
			w.facts.Tabs[0].Status.Agent = "codex"
		}},
		{"a claude whose transcript is still being written", func(t *testing.T, w *loopWorld) {
			// a status stuck at idle while it works: its own CPU is not read, its transcript says so
			path := w.facts.Tabs[0].Status.TranscriptPath
			w.loop.now = func() time.Time {
				now := w.start.Add(time.Duration(w.minute) * time.Minute)
				w.written[path] = now.Add(-time.Minute)
				return now
			}
		}},
		{"a pi whose own process is busy", func(t *testing.T, w *loopWorld) {
			// only claude has its own CPU left out
			w.facts.Tabs[0] = agentFacts(agentsTabA, "design", agentsBlockA, "pi", baseds.AgentState_Idle)
			w.facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "session-pi")
			w.agentMs = func(_ string, minute int) float64 { return float64(minute) * 36_000 }
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
			tc.setup(t, w)
			w.freeBytes = 100 * mib // the RAM trigger spares them too
			w.tickTo(60)
			if len(w.slept) != 0 {
				t.Errorf("slept = %v, want %s left awake", w.slept, tc.name)
			}
		})
	}
}

func TestSleepTickSurvivesARosterError(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.tickTo(10)
	loaded := loadAgentRosterFacts
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) { return nil, errors.New("store busy") }
	w.tickAt(11)
	loadAgentRosterFacts = loaded
	// the failed check forgot nothing: the idle stretch that began at minute 0 still counts
	w.tickTo(30)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Errorf("slept = %v, want the agent slept 30 minutes after it went idle", w.slept)
	}
}

// usageLine is a main-thread request at ts that carried tokens of context and wrote an hour-long cache.
func usageLine(ts time.Time, tokens int) string {
	return fmt.Sprintf(`{"type":"assistant","isSidechain":false,"timestamp":%q,"message":{"usage":{"input_tokens":1,"cache_read_input_tokens":%d,"cache_creation_input_tokens":1000,"cache_creation":{"ephemeral_1h_input_tokens":1000}}}}`,
		ts.Format(time.RFC3339Nano), tokens-1001)
}

const compactBoundaryLine = `{"type":"system","subtype":"compact_boundary","content":"Conversation compacted","isSidechain":false}`

// compactWorld is a loop world whose one agent is a Claude session with a stream and 150k of context, its last turn at
// minute 0, with compaction on; it records the compactions the loop sends.
func compactWorld(t *testing.T) (*loopWorld, *[]string) {
	t.Helper()
	tf := agentFacts(agentsTabA, "design", agentsBlockA, "claude", baseds.AgentState_Idle)
	tf.HasStream = true
	w := newLoopWorld(t, tf)
	w.facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "session-design", usageLine(w.start, 150_000))
	w.loop.settings = func() agentsleep.Settings {
		return agentsleep.Settings{Enabled: w.enabled, After: w.after, Compact: true, CompactAt: 100_000}
	}
	swap(t, &compacts, map[string]pendingCompact{})
	swap(t, &compactsGaveUp, map[string]time.Time{})
	sent := &[]string{}
	swap(t, &sendCompact, func(blockId, instructions string, now bool) bool {
		if instructions != agentsleep.CompactInstructions {
			t.Errorf("the idle sleep's compaction kept %q, want agentsleep.CompactInstructions", instructions)
		}
		if !now {
			t.Errorf("the idle sleep's compaction may wait in the session's queue, want it now or not at all")
		}
		*sent = append(*sent, blockId)
		return true
	})
	return w, sent
}

// scriptSubmits makes the loop read each block's last prompt from the map it returns.
func scriptSubmits(t *testing.T) map[string]time.Time {
	t.Helper()
	submits := map[string]time.Time{}
	swap(t, &lastSubmit, func(blockId string) time.Time { return submits[blockId] })
	return submits
}

// 2026-12-15: the loop asked an idle brainstorm's compaction at 11:17. Claude Code held it in its queue until the
// person's answer came at 11:25:49, ran it in the answer's place, and the loop slept the agent 5 s after it landed. A
// prompt after the compaction was asked for calls that sleep off, and the agent's idle stretch starts over from it.
func TestSleepTickStaysAwakeForAPromptAfterItsCompactionWasAsked(t *testing.T) {
	w, sent := compactWorld(t)
	submits := scriptSubmits(t)
	w.tickTo(30)
	if len(*sent) != 1 || len(w.slept) != 0 {
		t.Fatalf("at 30 min sent %v, slept %v; want a compaction and no sleep yet", *sent, w.slept)
	}
	w.tickTo(38)
	// the answer comes and the compaction lands in its place: the status never leaves idle
	submits[agentsBlockA] = w.loop.now()
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath, compactBoundaryLine)
	w.tickAt(39)
	if len(w.slept) != 0 {
		t.Fatalf("slept %v the check after a prompt came, want the agent awake", w.slept)
	}
	if compactsWaiting() {
		t.Errorf("the landed compaction still waits: %v", compacts)
	}
	w.tickTo(67)
	if len(w.slept) != 0 || len(*sent) != 1 {
		t.Fatalf("by minute 67 sent %v, slept %v; want no new compaction and no sleep before 30 minutes past the prompt", *sent, w.slept)
	}
	w.tickAt(68)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v at 30 minutes past the prompt, want the agent asleep", w.slept)
	}
}

// a prompt that came before the compaction was asked for changes nothing: the sleep follows it as before
func TestSleepTickSleepsAfterACompactionAskedPastTheLastPrompt(t *testing.T) {
	w, sent := compactWorld(t)
	submits := scriptSubmits(t)
	submits[agentsBlockA] = w.start.Add(-time.Minute)
	w.tickTo(30)
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath, compactBoundaryLine)
	w.tickAt(31)
	if len(*sent) != 1 || !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("sent %v, slept %v; want one compaction, then the agent asleep", *sent, w.slept)
	}
}

// a prompt Claude Code dropped never moves the status off idle, and one answered between two checks never shows the
// loop working: either way the agent was used then, and its idle stretch starts there
func TestSleepTickStartsTheIdleStretchOverAtAPrompt(t *testing.T) {
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	submits := scriptSubmits(t)
	w.tickTo(20)
	submits[agentsBlockA] = w.loop.now()
	w.tickTo(49)
	if len(w.slept) != 0 {
		t.Fatalf("slept %v by minute 49, want no sleep before 30 minutes past the prompt at 20", w.slept)
	}
	w.tickAt(50)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v at minute 50, want the agent asleep", w.slept)
	}
}

func appendLine(t *testing.T, path, line string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(line + "\n"); err != nil {
		t.Fatal(err)
	}
}

func TestSleepTickCompactsThenSleeps(t *testing.T) {
	w, sent := compactWorld(t)
	w.tickTo(30)
	if !slices.Equal(*sent, []string{agentsBlockA}) || len(w.slept) != 0 {
		t.Fatalf("at 30 min sent %v, slept %v; want a compaction and no sleep yet", *sent, w.slept)
	}
	// the compaction runs: the session reads working, then idle once the summary lands
	w.facts.Tabs[0].Status.State = baseds.AgentState_Working
	w.tickAt(31)
	if len(*sent) != 1 || len(w.slept) != 0 {
		t.Fatalf("while compacting sent %v, slept %v; want no second compaction and no sleep", *sent, w.slept)
	}
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath, compactBoundaryLine)
	w.facts.Tabs[0].Status.State = baseds.AgentState_Idle
	w.tickAt(32)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("after the summary landed slept %v, want the agent asleep without another 30 minutes", w.slept)
	}
	if compactsWaiting() {
		t.Errorf("compactions still waiting after the sleep: %v", compacts)
	}
}

// 2026-11-16: the transcript the loop read never showed the compaction land (it landed in another session's), and the
// loop sent another every CompactGiveUp until the cache went cold. One that gave up is not sent again at that turn.
func TestSleepTickSleepsAfterACompactionThatNeverLands(t *testing.T) {
	w, sent := compactWorld(t)
	w.tickTo(30)
	if len(*sent) != 1 {
		t.Fatalf("at 30 min sent %v, want one compaction", *sent)
	}
	// nothing lands in the transcript the loop reads; past the give-up it sleeps instead of compacting again
	// the first check past it (the world's sleep leaves the agent awake, so a later check would sleep it again)
	w.tickTo(30 + int(agentsleep.CompactGiveUp/time.Minute) + 1)
	if len(*sent) != 1 || !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("after the give-up sent %v, slept %v; want no second compaction and the agent asleep", *sent, w.slept)
	}
}

func TestSleepTickSleepsWhenNothingWasLeftToCompact(t *testing.T) {
	w, sent := compactWorld(t)
	w.tickTo(30)
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath,
		`{"type":"system","subtype":"local_command","content":"<local-command-stdout>Not enough messages to compact.</local-command-stdout>","isSidechain":false}`)
	w.tickAt(31)
	if len(*sent) != 1 || !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("after nothing to compact sent %v, slept %v; want the agent asleep at once", *sent, w.slept)
	}
}

func TestSleepTickLeavesAViewedAgentsCacheToClaudeCode(t *testing.T) {
	w, sent := compactWorld(t)
	swap(t, &viewing, viewingPush{tabs: []string{agentsTabA}, at: w.start.Add(2 * time.Hour)}) // on screen all along
	w.tickTo(70)
	if len(*sent) != 0 || len(w.slept) != 0 {
		t.Fatalf("an awake agent past its cache: sent %v, slept %v; want nothing (Claude Code compacts it itself)", *sent, w.slept)
	}
}

// compactAwake makes w's settings those of a person whose Claude Code cannot compact an idle agent itself.
func compactAwake(w *loopWorld) {
	w.loop.settings = func() agentsleep.Settings {
		return agentsleep.Settings{Enabled: w.enabled, After: w.after, Compact: true, CompactAt: 100_000, CompactAwake: true}
	}
}

func TestSleepTickCompactsAViewedAgentWhenClaudeCodeCannot(t *testing.T) {
	w, sent := compactWorld(t)
	compactAwake(w)
	swap(t, &viewing, viewingPush{tabs: []string{agentsTabA}, at: w.start.Add(2 * time.Hour)}) // on screen all along
	w.tickTo(54)
	if len(*sent) != 0 {
		t.Fatalf("sent %v with 6 min of cache left, want nothing yet", *sent)
	}
	w.tickTo(56)
	if !slices.Equal(*sent, []string{agentsBlockA}) || len(w.slept) != 0 {
		t.Fatalf("5 min of cache left: sent %v, slept %v; want one compaction and no sleep", *sent, w.slept)
	}
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath, compactBoundaryLine)
	w.tickTo(70)
	if len(*sent) != 1 || len(w.slept) != 0 {
		t.Fatalf("after it landed: sent %v, slept %v; want no second compaction and no sleep", *sent, w.slept)
	}
}

func TestSleepTickCompactsWithSleepOffWhenClaudeCodeCannot(t *testing.T) {
	w, sent := compactWorld(t)
	compactAwake(w)
	w.enabled = false
	w.tickTo(56)
	if !slices.Equal(*sent, []string{agentsBlockA}) || len(w.slept) != 0 {
		t.Fatalf("sleep off: sent %v, slept %v; want the awake agent compacted, not slept", *sent, w.slept)
	}
}

func TestSleepTickSendsNothingWithSleepOff(t *testing.T) {
	w, sent := compactWorld(t)
	w.enabled = false
	w.tickTo(70)
	if len(*sent) != 0 || len(w.slept) != 0 {
		t.Fatalf("sleep off: sent %v, slept %v; want nothing", *sent, w.slept)
	}
}

func TestSleepTickSleepsASmallContextWithoutCompacting(t *testing.T) {
	w, sent := compactWorld(t)
	w.facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "session-small", usageLine(w.start, 60_000))
	w.tickTo(30)
	if len(*sent) != 0 || !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("60k of context: sent %v, slept %v; want it asleep with no compaction", *sent, w.slept)
	}
}

func TestPersonSleepCompactsFirst(t *testing.T) {
	now := time.Now()
	swap(t, &compacts, map[string]pendingCompact{})
	sent := 0
	swap(t, &sendCompact, func(_, instructions string, now bool) bool {
		if instructions != agentsleep.CompactInstructions {
			t.Errorf("the person's Sleep compaction kept %q, want agentsleep.CompactInstructions", instructions)
		}
		if !now {
			t.Errorf("the person's Sleep compaction may wait in the session's queue, want it now or not at all")
		}
		sent++
		return true
	})
	swap(t, &currentSleepSettings, func() agentsleep.Settings {
		return agentsleep.Settings{Enabled: true, After: 30 * time.Minute, Compact: true, CompactAt: 100_000}
	})
	tf := idleClaude(writeTranscript(t, "abc", usageLine(now.Add(-2*time.Minute), 150_000)))
	tf.HasStream = true
	row := rowOf(t, tf)

	rtn := sleepAfterCompaction(context.Background(), row, false, now)
	if rtn == nil || !rtn.Compacting || sent != 1 {
		t.Fatalf("got %+v after %d sends, want Compacting after one", rtn, sent)
	}
	if pc, ok := compactPending(agentsBlockA, now); !ok || pc.then != agentsleep.SleepAfterPerson {
		t.Fatalf("pending %+v (%v), want a sleep for the person once it lands", pc, ok)
	}
	// a second click waits on the same compaction
	if rtn := sleepAfterCompaction(context.Background(), row, true, now); rtn == nil || !rtn.Compacting || sent != 1 {
		t.Fatalf("second click got %+v after %d sends, want Compacting and no new send", rtn, sent)
	}
	if pc, _ := compactPending(agentsBlockA, now); !pc.force {
		t.Error("the confirmed second click did not carry its force")
	}
}

func TestPersonSleepAsksAboutBackgroundWorkBeforeCompacting(t *testing.T) {
	now := time.Now()
	swap(t, &compacts, map[string]pendingCompact{})
	sent := 0
	swap(t, &sendCompact, func(string, string, bool) bool { sent++; return true })
	swap(t, &currentSleepSettings, func() agentsleep.Settings {
		return agentsleep.Settings{Enabled: true, After: 30 * time.Minute, Compact: true, CompactAt: 100_000}
	})
	tf := idleClaude(writeTranscript(t, "abc", backgroundTaskLine, usageLine(now.Add(-2*time.Minute), 150_000)))
	tf.HasStream = true
	rtn := sleepAfterCompaction(context.Background(), rowOf(t, tf), false, now)
	if rtn == nil || len(rtn.Background) == 0 || rtn.Compacting || sent != 0 {
		t.Fatalf("got %+v after %d sends, want the background work asked about and nothing sent", rtn, sent)
	}
}

func TestPersonSleepGoesStraightToSleepWithoutAPayingCompaction(t *testing.T) {
	now := time.Now()
	swap(t, &compacts, map[string]pendingCompact{})
	swap(t, &sendCompact, func(string, string, bool) bool { t.Error("sent a compaction"); return true })
	swap(t, &currentSleepSettings, func() agentsleep.Settings {
		return agentsleep.Settings{Enabled: true, After: 30 * time.Minute, Compact: true, CompactAt: 100_000}
	})
	for name, line := range map[string]string{
		"small": usageLine(now.Add(-2*time.Minute), 60_000),
		"cold":  usageLine(now.Add(-61*time.Minute), 150_000),
	} {
		tf := idleClaude(writeTranscript(t, "abc", line))
		tf.HasStream = true
		if rtn := sleepAfterCompaction(context.Background(), rowOf(t, tf), false, now); rtn != nil {
			t.Errorf("%s: got %+v, want the Sleep to go ahead", name, rtn)
		}
	}
	tf := idleClaude(writeTranscript(t, "abc", usageLine(now.Add(-2*time.Minute), 150_000)))
	if rtn := sleepAfterCompaction(context.Background(), rowOf(t, tf), false, now); rtn != nil {
		t.Errorf("no stream: got %+v, want the Sleep to go ahead", rtn)
	}
}

func TestRunOwnedForSleep(t *testing.T) {
	cases := []struct {
		name      string
		taskState string
		isLead    bool
		owned     bool
	}{
		{"an agent that works no dag task", "", false, true},
		{"a worker whose task is done", orchestrate.TaskState_Done, false, false},
		{"a worker whose task is verifying", orchestrate.TaskState_Verifying, false, false},
		{"a worker whose task failed verify", orchestrate.TaskState_VerifyFailed, false, false},
		{"a worker whose task is pending", orchestrate.TaskState_Pending, false, true},
		{"a worker whose task is ready", orchestrate.TaskState_Ready, false, true},
		{"a worker whose task is running", orchestrate.TaskState_Running, false, true},
		{"a worker whose task is stalled", orchestrate.TaskState_Stalled, false, true},
		{"a worker whose task is reviewing", orchestrate.TaskState_Reviewing, false, true},
		{"a worker whose task failed review", orchestrate.TaskState_ReviewFailed, false, true},
		{"a worker whose task is blocked on a merge", orchestrate.TaskState_BlockedMerge, false, true},
		{"a worker whose task failed", orchestrate.TaskState_Failed, false, true},
		{"a lead", "", true, true},
		{"a lead, whatever state a task reads", orchestrate.TaskState_Done, true, true},
		{"a lead over a verifying task", orchestrate.TaskState_Verifying, true, true},
	}
	for _, c := range cases {
		if got := runOwnedForSleep(c.taskState, c.isLead); got != c.owned {
			t.Errorf("%s: runOwnedForSleep(%q, %v) = %v, want %v", c.name, c.taskState, c.isLead, got, c.owned)
		}
	}
}

func leadRun(leadTab string) *waveobj.Run {
	return &waveobj.Run{OID: "run-lead", ID: "run-lead", DagORef: "dag-1", CreatedTs: 1,
		Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + leadTab}}}}
}

// taskRun is the child run a dag task's worker works in.
func taskRun(taskId, workerTab string) *waveobj.Run {
	return &waveobj.Run{OID: "run-" + taskId, ID: "run-" + taskId, DagORef: "dag-1", TaskId: taskId, CreatedTs: 2,
		Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + workerTab}}}}
}

// scriptDag scripts the dag the sleep loop reads for the run's tasks and returns how many times it read it.
func scriptDag(t *testing.T, tasks ...waveobj.TaskNode) *int {
	t.Helper()
	reads := new(int)
	swap(t, &loadSleepDag, func(_ context.Context, dagId string) (*waveobj.TaskGroup, error) {
		*reads++
		if dagId != "dag-1" {
			return nil, errors.New("no such dag " + dagId)
		}
		return &waveobj.TaskGroup{OID: "dag-1", ID: "dag-1", RunID: "run-lead", Tasks: tasks}, nil
	})
	return reads
}

// workerOfTask makes the world's tab A the worker of task t-1 in the state given, under a lead in tab B.
func workerOfTask(t *testing.T, w *loopWorld, state string) {
	t.Helper()
	w.facts.Runs = []*waveobj.Run{leadRun(agentsTabB), taskRun("t-1", agentsTabA)}
	scriptDag(t, waveobj.TaskNode{ID: "t-1", State: state, RunID: "run-t-1"})
}

func TestSleepTickSleepsAWorkerWhoseTaskPassedReview(t *testing.T) {
	for _, state := range []string{orchestrate.TaskState_Done, orchestrate.TaskState_Verifying, orchestrate.TaskState_VerifyFailed} {
		t.Run(state, func(t *testing.T) {
			worker := claudeTab(t, agentsTabA, "worker", agentsBlockA, baseds.AgentState_Idle)
			lead := claudeTab(t, agentsTabB, "lead", agentsBlockB, baseds.AgentState_Idle)
			w := newLoopWorld(t, worker, lead)
			workerOfTask(t, w, state)

			w.tickTo(29)
			if len(w.slept) != 0 {
				t.Fatalf("slept = %v before 30 minutes idle, want the usual wait kept", w.slept)
			}
			w.tickAt(30)
			if !slices.Equal(w.slept, []string{agentsBlockA}) {
				t.Fatalf("slept = %v, want the finished task's worker asleep and its lead awake", w.slept)
			}
		})
	}
}

func TestSleepTickSparesTheWorkerOfAnUnfinishedTask(t *testing.T) {
	for _, state := range []string{
		orchestrate.TaskState_Pending, orchestrate.TaskState_Ready, orchestrate.TaskState_Running, orchestrate.TaskState_Stalled,
		orchestrate.TaskState_Reviewing, orchestrate.TaskState_ReviewFailed, orchestrate.TaskState_BlockedMerge, orchestrate.TaskState_Failed,
	} {
		t.Run(state, func(t *testing.T) {
			w := newLoopWorld(t, claudeTab(t, agentsTabA, "worker", agentsBlockA, baseds.AgentState_Idle))
			workerOfTask(t, w, state)
			w.freeBytes = 100 * mib // the RAM trigger spares it too
			w.tickTo(60)
			if len(w.slept) != 0 {
				t.Errorf("slept = %v, want the worker of a %s task left awake", w.slept, state)
			}
		})
	}
}

func TestSleepTickSparesTheOtherAgentsOfARun(t *testing.T) {
	cases := []struct {
		name  string
		setup func(w *loopWorld)
	}{
		{"the lead, with every task done", func(w *loopWorld) {
			w.facts.Runs = []*waveobj.Run{leadRun(agentsTabA)}
			scriptDag(w.t, waveobj.TaskNode{ID: "t-1", State: orchestrate.TaskState_Done, RunID: "run-t-1"})
		}},
		{"a task's reviewer", func(w *loopWorld) {
			workerOfTask(w.t, w, orchestrate.TaskState_Done)
			w.facts.Runs[1].Review = true
		}},
		{"a stage session", func(w *loopWorld) {
			workerOfTask(w.t, w, orchestrate.TaskState_Done)
			w.facts.Runs[1].TaskId, w.facts.Runs[1].StageRole = "", "verifier"
		}},
		{"a worker whose dag cannot be read", func(w *loopWorld) {
			workerOfTask(w.t, w, orchestrate.TaskState_Done)
			swap(w.t, &loadSleepDag, func(context.Context, string) (*waveobj.TaskGroup, error) { return nil, errors.New("store busy") })
		}},
		{"a worker whose task the dag no longer lists", func(w *loopWorld) {
			workerOfTask(w.t, w, orchestrate.TaskState_Done)
			w.facts.Runs[1].TaskId = "t-9"
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newLoopWorld(t, claudeTab(t, agentsTabA, "agent", agentsBlockA, baseds.AgentState_Idle))
			c.setup(w)
			w.freeBytes = 100 * mib
			w.tickTo(60)
			if len(w.slept) != 0 {
				t.Errorf("slept = %v, want %s left awake", w.slept, c.name)
			}
		})
	}
}

// quickRun is a quick run (no dag) whose lead works in leadTab.
func quickRun(leadTab, status string) *waveobj.Run {
	return &waveobj.Run{OID: "run-quick", ID: "run-quick", Status: status, CreatedTs: 1,
		Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + leadTab}}}}
}

// A finished run keeps its lead's tab open, idle, for the person to read: the engine has nothing left for it, so it
// sleeps like any idle agent. On 2026-11-29 eleven such leads held about 8 GB and the run regulator paused live runs.
func TestSleepTickSleepsTheLeadOfAFinishedRun(t *testing.T) {
	for _, status := range []string{"done", "cancelled"} {
		t.Run(status, func(t *testing.T) {
			w := newLoopWorld(t, claudeTab(t, agentsTabA, "lead", agentsBlockA, baseds.AgentState_Idle))
			w.facts.Runs = []*waveobj.Run{quickRun(agentsTabA, status)}
			w.tickTo(29)
			if len(w.slept) != 0 {
				t.Fatalf("slept = %v before 30 minutes idle, want the usual wait kept", w.slept)
			}
			w.tickAt(30)
			if !slices.Equal(w.slept, []string{agentsBlockA}) {
				t.Fatalf("slept = %v, want the %s run's lead asleep", w.slept, status)
			}
		})
	}
}

func TestSleepTickSparesTheLeadOfALiveRun(t *testing.T) {
	for _, status := range []string{"planning", "awaiting-review", "executing", "blocked", ""} {
		t.Run(status, func(t *testing.T) {
			w := newLoopWorld(t, claudeTab(t, agentsTabA, "lead", agentsBlockA, baseds.AgentState_Idle))
			w.facts.Runs = []*waveobj.Run{quickRun(agentsTabA, status)}
			w.freeBytes = 100 * mib
			w.tickTo(60)
			if len(w.slept) != 0 {
				t.Errorf("slept = %v, want the lead of a %q run left awake", w.slept, status)
			}
		})
	}
}

func TestSleepTickReadsTheDagOncePerCheck(t *testing.T) {
	a := claudeTab(t, agentsTabA, "one", agentsBlockA, baseds.AgentState_Idle)
	b := claudeTab(t, agentsTabB, "lead", agentsBlockB, baseds.AgentState_Idle)
	c := claudeTab(t, agentsTabC, "two", agentsBlockC, baseds.AgentState_Idle)
	w := newLoopWorld(t, a, b, c)
	w.facts.Runs = []*waveobj.Run{leadRun(agentsTabB), taskRun("t-1", agentsTabA), taskRun("t-2", agentsTabC)}
	reads := scriptDag(t,
		waveobj.TaskNode{ID: "t-1", State: orchestrate.TaskState_Done, RunID: "run-t-1"},
		waveobj.TaskNode{ID: "t-2", State: orchestrate.TaskState_Running, RunID: "run-t-2"})

	w.tickAt(0)
	if *reads != 1 {
		t.Fatalf("dag read %d times in one check of two workers and a lead, want once", *reads)
	}
	w.tickAt(1)
	if *reads != 2 {
		t.Errorf("dag read %d times in two checks, want once each", *reads)
	}
}

// a finished worker that sleeps is the same sleep a person's idle agent gets: its block holds `--resume <session>`, so
// a Wake reopens that conversation instead of starting a fresh one
func TestSleepTickLeavesAFinishedWorkerResumable(t *testing.T) {
	sw := newSleepWorld(t, claudeMeta())
	worker := claudeTab(t, agentsTabA, "worker", agentsBlockA, baseds.AgentState_Idle)
	w := newLoopWorld(t, worker)
	workerOfTask(t, w, orchestrate.TaskState_Done)
	w.loop.sleep = sleepAgent // the real sleep, over the world sw scripts

	w.tickTo(30)
	session := strings.TrimSuffix(filepath.Base(worker.Status.TranscriptPath), ".jsonl")
	wantArgs := []string{"--resume", session, "--model", "opus"}
	if got, _ := sw.metaValue(waveobj.MetaKey_CmdArgs).([]string); !slices.Equal(got, wantArgs) {
		t.Fatalf("cmd:args = %v after the loop's sleep, want %v", sw.metaValue(waveobj.MetaKey_CmdArgs), wantArgs)
	}
	slept, _ := sw.metaValue(waveobj.MetaKey_AgentSleeping).(int64)
	if slept == 0 || !slices.Equal(sw.eventLog(), []string{"meta", "destroy"}) {
		t.Fatalf("agent:sleeping = %v, events = %v, want the worker's block marked asleep and its process ended", sw.metaValue(waveobj.MetaKey_AgentSleeping), sw.eventLog())
	}

	// the roster now reads the tab asleep, still a run's worker; a person's Wake restarts it on the same session
	asleep := worker
	asleep.ShellRunning, asleep.Cmd, asleep.Sleeping, asleep.SleepFreed = false, "claude", slept, 21000
	w.facts.Tabs[0] = asleep
	sw.status = func(int) baseds.AgentStatusData { return readyStatus() }
	if err := (&WshServer{}).AgentsWakeCommand(context.Background(), wshrpc.CommandAgentsWakeData{Tab: agentsTabA}); err != nil {
		t.Fatal(err)
	}
	if sw.resyncs != 1 {
		t.Fatalf("restarts = %d, want the wake to restart the worker once", sw.resyncs)
	}
	if got, _ := sw.argsAtResync.([]string); !slices.Equal(got, wantArgs) {
		t.Errorf("cmd:args at the restart = %v, want %v: the same conversation, not a fresh one", sw.argsAtResync, wantArgs)
	}
}

// workerLoopTab is a claude agent tab another agent started: its tab names the parent.
func workerLoopTab(t *testing.T, tabId, name, blockId, state, parentTab string) agentTabFacts {
	t.Helper()
	tf := claudeTab(t, tabId, name, blockId, state)
	tf.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: parentTab}
	return tf
}

// noWorkerBlocks gives the test an empty set of worker blocks the seed will not refill from the store.
func noWorkerBlocks(t *testing.T) {
	t.Helper()
	resetWorkerBlocks(t)
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) { return nil, nil }
}

// a worker sleeps after 5 minutes idle whatever the person's setting says; an agent that is no worker waits for the
// setting, and with it off never sleeps
func TestSleepLoopWorkerSleepsAfterFiveMinutesWithTheSettingOff(t *testing.T) {
	noWorkerBlocks(t)
	w := newLoopWorld(t,
		workerLoopTab(t, agentsTabA, "scout", agentsBlockA, baseds.AgentState_Idle, "parent-tab"),
		claudeTab(t, agentsTabB, "design", agentsBlockB, baseds.AgentState_Idle))
	workerBlocksAdd(agentsBlockA)
	w.enabled = false
	w.freed[agentsBlockA] = 300 * mib

	w.tickTo(4)
	if len(w.slept) != 0 {
		t.Fatalf("slept %v after 4 minutes, want a worker idle 5 minutes first", w.slept)
	}
	w.tickAt(5)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v at 5 minutes with the setting off, want the worker alone", w.slept)
	}
	// the plain agent stays up for as long as the setting is off, and nothing else happens
	w.facts.Tabs[0] = asSleeping(w.facts.Tabs[0])
	w.tickTo(90)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v by 90 minutes, want the plain agent never slept with the setting off", w.slept)
	}
	if len(w.notices) != 1 {
		t.Errorf("notices = %v, want the one for the worker's sleep", w.notices)
	}
}

// the worker's rule replaces the person's delay: it applies with the setting on too, and a longer delay does not hold it
func TestSleepLoopWorkerIgnoresThePersonsDelayWithTheSettingOn(t *testing.T) {
	noWorkerBlocks(t)
	w := newLoopWorld(t,
		workerLoopTab(t, agentsTabA, "scout", agentsBlockA, baseds.AgentState_Idle, "parent-tab"),
		claudeTab(t, agentsTabB, "design", agentsBlockB, baseds.AgentState_Idle))
	workerBlocksAdd(agentsBlockA)
	w.after = 2 * time.Hour
	w.tickTo(5)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v at 5 minutes, want the worker alone under a 2 hour delay", w.slept)
	}
}

func TestSleepLoopWorkerWithoutWorkersReadsNoRosterWithTheSettingOff(t *testing.T) {
	noWorkerBlocks(t)
	w := newLoopWorld(t, claudeTab(t, agentsTabA, "design", agentsBlockA, baseds.AgentState_Idle))
	w.enabled = false
	reads := 0
	loaded := loadAgentRosterFacts
	swap(t, &loadAgentRosterFacts, func(ctx context.Context) (*agentRosterFacts, error) {
		reads++
		return loaded(ctx)
	})
	w.tickTo(10)
	if reads != 0 {
		t.Fatalf("a check with the setting off and no worker read the roster %d times", reads)
	}
	// a worker appears: the roster is read for it, and only it is looked at
	workerBlocksAdd(agentsBlockB)
	w.tickAt(11)
	if reads != 1 {
		t.Fatalf("roster reads = %d with a worker block, want 1", reads)
	}
}

// an agent whose workers are running is not slept, and sleeps once they are not
func TestSleepLoopWorkerWithWorkersRunningStaysAwake(t *testing.T) {
	noWorkerBlocks(t)
	w := newLoopWorld(t,
		claudeTab(t, agentsTabA, "lead", agentsBlockA, baseds.AgentState_Idle),
		workerLoopTab(t, agentsTabB, "scout", agentsBlockB, baseds.AgentState_Working, agentsTabA))
	workerBlocksAdd(agentsBlockB)
	w.tickTo(40)
	if len(w.slept) != 0 {
		t.Fatalf("slept %v while the lead's worker was working, want nothing", w.slept)
	}
	w.facts.Tabs[1].Status.State = baseds.AgentState_Asking
	w.tickAt(41)
	if len(w.slept) != 0 {
		t.Fatalf("slept %v while the lead's worker was asking, want nothing", w.slept)
	}
	w.facts.Tabs[1].Status.State = baseds.AgentState_Idle
	w.tickAt(42)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v once the worker was idle, want the lead (idle since minute 0) asleep", w.slept)
	}
	w.facts.Tabs[0] = asSleeping(w.facts.Tabs[0])
	w.tickTo(46)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("slept %v at minute 46, want the worker still up: it went idle at minute 42", w.slept)
	}
	w.tickAt(47)
	if !slices.Equal(w.slept, []string{agentsBlockA, agentsBlockB}) {
		t.Fatalf("slept %v, want the worker asleep 5 minutes after it went idle at minute 42", w.slept)
	}
}

// a builder check or judge still reading keeps its agent awake, worker or not: its line lands later, and an agent slept
// under it wakes cold to it
func TestSleepLoopWorkerBrainstormReadKeepsAnyAgentAwake(t *testing.T) {
	for _, tc := range []struct {
		name    string
		worker  bool
		enabled bool
		sleepAt int // the minute the agent is idle long enough
	}{
		{"a worker with the setting off", true, false, 5},
		{"an agent that is no worker", false, true, 30},
	} {
		t.Run(tc.name, func(t *testing.T) {
			noWorkerBlocks(t)
			tf := claudeTab(t, agentsTabA, "scout", agentsBlockA, baseds.AgentState_Idle)
			if tc.worker {
				tf = workerLoopTab(t, agentsTabA, "scout", agentsBlockA, baseds.AgentState_Idle, "parent-tab")
				workerBlocksAdd(agentsBlockA)
			}
			tf.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_BrainstormJudgeState: "reading"}
			if tc.worker {
				tf.Tab.Meta[waveobj.MetaKey_AgentParentTab] = "parent-tab"
			}
			w := newLoopWorld(t, tf)
			w.enabled = tc.enabled
			w.tickTo(tc.sleepAt + 25)
			if len(w.slept) != 0 {
				t.Fatalf("slept %v while a judge was reading, want nothing", w.slept)
			}
			delete(w.facts.Tabs[0].Tab.Meta, waveobj.MetaKey_BrainstormJudgeState)
			w.tickAt(tc.sleepAt + 26)
			if !slices.Equal(w.slept, []string{agentsBlockA}) {
				t.Fatalf("slept %v once the judge answered, want the agent asleep at once", w.slept)
			}
		})
	}
}

// the 5-minute rule keeps compact-before-sleep: a worker whose compaction pays off is compacted, and slept once the summary lands
func TestSleepLoopWorkerCompactsThenSleepsWithTheSettingOff(t *testing.T) {
	noWorkerBlocks(t)
	w, sent := compactWorld(t)
	w.facts.Tabs[0].Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "parent-tab"}
	workerBlocksAdd(agentsBlockA)
	w.enabled = false
	w.tickTo(5)
	if !slices.Equal(*sent, []string{agentsBlockA}) || len(w.slept) != 0 {
		t.Fatalf("at 5 min sent %v, slept %v; want a compaction and no sleep yet", *sent, w.slept)
	}
	w.facts.Tabs[0].Status.State = baseds.AgentState_Working
	w.tickAt(6)
	appendLine(t, w.facts.Tabs[0].Status.TranscriptPath, compactBoundaryLine)
	w.facts.Tabs[0].Status.State = baseds.AgentState_Idle
	w.tickAt(7)
	if !slices.Equal(w.slept, []string{agentsBlockA}) {
		t.Fatalf("after the summary landed slept %v, want the worker asleep", w.slept)
	}
}

// asSleeping is a roster tab whose agent was put to sleep: no process, the sleep mark on its block.
func asSleeping(tf agentTabFacts) agentTabFacts {
	tf.ShellRunning, tf.Sleeping, tf.Cmd = false, 1, "claude"
	return tf
}
