// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentsleep decides which idle agents may be put to sleep: their process ended to free RAM, their
// tab and conversation kept, resumed on demand. Pure; wshserver gathers the facts and does the sleeping.
//
// Nothing here reads a clock or looks at a process: the caller passes the time, free RAM and the facts about
// each agent in, so every rule is a plain function of its inputs.
package agentsleep

import (
	"cmp"
	"slices"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
)

const (
	// below this much free RAM, the longest-idle agent sleeps early
	LowRAM uint64 = 1 << 30
	// the RAM trigger still never sleeps an agent that just finished
	RAMTriggerMinIdle = time.Minute
	// an idle agent whose own process holds this much sleeps after RAMTriggerMinIdle, not After. Claude Code can spin
	// while idle and grow by ~100 MB a minute (2026-11-13: seven idle sessions at 1.2 to 2.7 GB each, ~1 core apiece);
	// a working one holds 300 to 800 MB
	BloatedAgent uint64 = 1536 << 20
	// how long a process tree's CPU must stay quiet before the agent counts as truly idle; also how long its
	// transcript must go unwritten
	CPUWindow = 5 * time.Minute
	// the share of one core under which a tree counts as idle
	IdleCPUShare = 0.05
)

// Harnesses are the agents that can sleep: those the roster lists that resume a conversation. codex cannot
// resume; opencode resumes but is not in the roster, so there is none to sleep.
var Harnesses = map[string]bool{"claude": true, "pi": true, "agy": true}

// Candidate is what the loop knows about one live agent.
type Candidate struct {
	TabId, BlockId, Harness string
	Idle                    bool      // raw status idle (not waiting for a permission, not asking)
	IdleSince               time.Time // from IdleTracker; zero when not idle
	RunOwned                bool      // the lead or a worker of a run: the engine owns it
	// the working agent or a judge of a pair that relays: the pair hands it the other side's reply at any moment, and a
	// worker slept while its judge reads woke cold to that reply (2026-11-30)
	InPair            bool
	SessionKnown      bool // --resume has a session to reopen
	Viewing           bool // the focused agent, or a pane showing in the Agent grid
	BackgroundRunning bool // a Claude background shell task or Monitor is alive under it
	SubagentsRunning  bool // a subagent is alive under it
	// Worker is an agent another agent started (it has a parent): it sleeps after agentworker.WorkerIdle idle, in
	// place of Settings.After, and whether or not the person's Sleep idle agents setting is on
	Worker bool
	// WorkersRunning is a worker of its own, started by this agent, working or asking: ending this agent's process
	// would leave its notice with nobody to read it
	WorkersRunning bool
	// BrainstormReading is a builder check or judge Arc runs for this agent still reading (brainstormcheck.SessionReading):
	// its result reaches the agent later as a line that opens a turn, and one slept under it wakes cold to it
	BrainstormReading bool
	// CPURing.Idle over CPUWindow. For claude it reads only the commands under the agent, its own process left out:
	// an idle Claude Code can spin a core on its own, which kept it awake, and growing, for good (2026-11-13)
	CPUIdle bool
	// claude's transcript went unwritten for CPUWindow: what still catches it working under a status stuck at idle
	// now that its own CPU is not read. Always true for the other harnesses, whose whole tree's CPU is read
	TranscriptQuiet bool
	// what the agent's own process holds (memusage's footprint); 0 when not read
	AgentBytes uint64

	// what Decide's compaction rules read (compact.go)
	Cache        CacheState // from the transcript's tail; zero when it was not read
	HasStream    bool       // its session's mod takes a compaction over the control stream, leaving the composer alone
	CompactSent  time.Time  // when a compaction asked for earlier was sent; zero when none waits to land
	AfterCompact SleepAfter // who wants it asleep once that compaction lands
	// a compaction sent at this same last turn gave up without landing: another would fail the same way, so it sleeps
	// as it is (a cache read off another session's transcript sent one every CompactGiveUp until the cache went cold)
	CompactFailed bool
}

// Settings are the person's settings: Sleep idle agents and After idle for, then Compact before the cache goes
// cold and the least context worth it.
type Settings struct {
	Enabled   bool
	After     time.Duration
	Compact   bool
	CompactAt int // tokens
	// CompactAwake is whether arcterm compacts an idle agent no sleep takes as its cache runs out: only when Claude
	// Code's own idle compaction cannot run (ClaudeIdleCompacts)
	CompactAwake bool
}

// canSleep is the whole eligibility rule: every condition holds.
func canSleep(c Candidate) bool {
	return Harnesses[c.Harness] && c.Idle && !c.IdleSince.IsZero() && !c.RunOwned && !c.InPair && c.SessionKnown &&
		!c.Viewing && !c.BackgroundRunning && !c.SubagentsRunning && !c.WorkersRunning && !c.BrainstormReading &&
		c.CPUIdle && c.TranscriptQuiet
}

// due is whether an eligible agent has been idle long enough: Settings.After (agentworker.WorkerIdle for a worker),
// or RAMTriggerMinIdle when its own process holds BloatedAgent or more.
func due(c Candidate, now time.Time, s Settings) bool {
	idle := now.Sub(c.IdleSince)
	after := s.After
	if c.Worker {
		after = agentworker.WorkerIdle
	}
	return idle >= after || c.AgentBytes >= BloatedAgent && idle >= RAMTriggerMinIdle
}

// Pick returns the tab ids to sleep this check: every eligible agent idle for Settings.After (or bloated, idle
// RAMTriggerMinIdle), or, when none is and free RAM is under LowRAM, the one eligible agent idle longest (at least
// RAMTriggerMinIdle). The RAM trigger sleeps one agent a check so a drop never sleeps more agents than it needs.
// A worker is due after agentworker.WorkerIdle instead. With the setting off only workers are candidates, and the RAM
// trigger does not run: the setting is the person's for the agents they run themselves.
// Ids come back longest idle first, ties by tab id. Pass math.MaxUint64 as freeBytes when free RAM could not be read.
func Pick(cands []Candidate, now time.Time, s Settings, freeBytes uint64) []string {
	var ok []Candidate
	for _, c := range cands {
		if canSleep(c) && (s.Enabled || c.Worker) {
			ok = append(ok, c)
		}
	}
	slices.SortFunc(ok, func(a, b Candidate) int {
		if d := a.IdleSince.Compare(b.IdleSince); d != 0 {
			return d
		}
		return cmp.Compare(a.TabId, b.TabId)
	})
	var picked []string
	for _, c := range ok {
		if due(c, now, s) {
			picked = append(picked, c.TabId)
		}
	}
	if len(picked) > 0 {
		return picked
	}
	if !s.Enabled || freeBytes >= LowRAM || len(ok) == 0 {
		return nil
	}
	if longest := ok[0]; now.Sub(longest.IdleSince) >= RAMTriggerMinIdle {
		return []string{longest.TabId}
	}
	return nil
}

// Blocker says why the person's own Sleep must ask first ("" when nothing stands in the way): background
// tasks or subagents still running, which ending the agent's process would end too, workers it started that are
// still running, or a brainstorm check still reading for it. It ignores idle time, state, CPU and Viewing; the person
// chose this agent.
func Blocker(c Candidate) string {
	switch {
	case c.BackgroundRunning && c.SubagentsRunning:
		return "background tasks and subagents are still running"
	case c.BackgroundRunning:
		return "background tasks are still running"
	case c.SubagentsRunning:
		return "subagents are still running"
	case c.WorkersRunning:
		return "workers it started are still running"
	case c.BrainstormReading:
		return "a brainstorm check is still reading"
	}
	return ""
}

// IdleTracker remembers when each block's current idle stretch began. status.Ts is not that time: Claude's
// idle_prompt re-reports idle about a minute after Stop, and a destroyed controller's exit publishes a bare
// idle. Not safe for concurrent use; the sleep loop owns it.
type IdleTracker struct{ since map[string]time.Time }

func NewIdleTracker() *IdleTracker {
	return &IdleTracker{since: map[string]time.Time{}}
}

// Observe records this check's state for a block and returns the first idle time of the current idle
// stretch; zero when the block is not idle. A block that works resets its stretch.
func (t *IdleTracker) Observe(blockId string, idle bool, now time.Time) time.Time {
	if !idle {
		delete(t.since, blockId)
		return time.Time{}
	}
	since, ok := t.since[blockId]
	if !ok {
		since = now
		t.since[blockId] = since
	}
	return since
}

// Forget drops blocks no longer in the roster.
func (t *IdleTracker) Forget(keep map[string]bool) {
	for id := range t.since {
		if !keep[id] {
			delete(t.since, id)
		}
	}
}

type cpuSample struct {
	at time.Time
	ms float64 // cumulative CPU time of the agent's process tree
}

// CPURing keeps each block's recent cumulative-CPU samples, enough to tell whether its process tree did any
// work over the last CPUWindow. Not safe for concurrent use; the sleep loop owns it.
type CPURing struct{ samples map[string][]cpuSample }

func NewCPURing() *CPURing {
	return &CPURing{samples: map[string][]cpuSample{}}
}

// Add records the tree's cumulative CPU milliseconds at a time. It keeps the samples inside the window plus
// the newest one at or before the window's start, which Idle measures from.
func (r *CPURing) Add(blockId string, now time.Time, cumulativeMs float64) {
	ss := append(r.samples[blockId], cpuSample{at: now, ms: cumulativeMs})
	cut := now.Add(-CPUWindow)
	drop := 0
	for drop+1 < len(ss) && !ss[drop+1].at.After(cut) {
		drop++
	}
	n := copy(ss, ss[drop:])
	r.samples[blockId] = ss[:n]
}

// Idle reports whether the tree's CPU stayed near zero over a full CPUWindow ending at now: true only with
// samples that span the window and a delta share under IdleCPUShare of one core. A cumulative total that
// ever falls inside the window is busy: a child process ran and exited, taking its CPU time out of the sum.
func (r *CPURing) Idle(blockId string, now time.Time) bool {
	ss := r.samples[blockId]
	cut := now.Add(-CPUWindow)
	base := -1
	for i := len(ss) - 1; i >= 0; i-- {
		if !ss[i].at.After(cut) {
			base = i
			break
		}
	}
	if base < 0 {
		return false
	}
	for i := base + 1; i < len(ss); i++ {
		if ss[i].ms < ss[i-1].ms {
			return false
		}
	}
	end := ss[len(ss)-1]
	span := end.at.Sub(ss[base].at)
	if span < CPUWindow {
		return false
	}
	return (end.ms-ss[base].ms)/float64(span.Milliseconds()) < IdleCPUShare
}

// Forget drops blocks no longer in the roster.
func (r *CPURing) Forget(keep map[string]bool) {
	for id := range r.samples {
		if !keep[id] {
			delete(r.samples, id)
		}
	}
}
