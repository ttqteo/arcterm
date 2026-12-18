// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package jobqueue holds the heavy shell jobs of every agent and engine run on this machine (builds, the
// typecheck, whole test suites) to a few at a time, so concurrent runs stop starving each other of CPU and
// disk. One FIFO; no job overtakes another, except a Protect request (`wsh protect`), which goes ahead of every
// queued job. By default (jobs:mode auto) the head starts as soon as its RAM peak fits, so a job waits only when
// running it would push the machine into swap, and never once no heavy job runs; jobs:mode slots also caps how many run at once, and off never makes
// one wait. Where the OS reads its own memory pressure (macOS) that decides instead of the free-RAM count, and
// jobs:pauseuntil turns the queue off for a while. jobs:hold (Clean Slate) holds it: nothing queued starts, Protect,
// engine steps and NoCPU calls included, until it is released; running jobs finish, and Run now still starts one.
//
// Protect holds the machine for one long job: its request starts once no heavy job runs, and while it is queued or
// running every other heavy job waits, engine steps included, even with the queue off or paused (the one exception
// to "off never makes one wait"). Run now still pushes a job through, a NoCPU call is exempt both ways, and MaxHold
// never reclaims a Protect slot.
package jobqueue

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/memgate"
)

const (
	DefaultSlots = 1
	MaxSlots     = 4
	// CPUsPerJob is how many CPUs ModeAuto gives each heavy job: a typecheck, a build or a test suite takes several
	// cores and the disk, so 3-4 at once on a 12-thread machine saturated it while the RAM still fit (2026-11-11)
	CPUsPerJob = 6
	// RampUp is how long a started job counts its whole peak against the free RAM: one just started has not
	// reached its peak, so the reading still shows that RAM as free.
	RampUp = 60 * time.Second
	// MaxHold is how long an agent's job may hold a slot: past it the slot is taken back (a wsh that outlived
	// its command). Engine jobs live by their ctx and are never reclaimed.
	MaxHold = 60 * time.Minute
	// Tick paces Run: a fresh RAM reading and the reclaim check.
	Tick = 5 * time.Second
	// AloneWait bounds how long an agent's job short of RAM waits while no heavy job runs (Config.Outside): only work
	// outside the queue can give RAM back then, and it may never. j415 waited 11 h on RAM nothing was going to free
	// (2026-12-06), so past this the job starts as it did before the wait existed.
	AloneWait = 5 * time.Minute
)

// Mode is how the queue starts its jobs, the jobs:mode setting.
const (
	ModeAuto  = "auto"  // no slot count: the head starts as soon as its peak fits the free RAM; the default
	ModeSlots = "slots" // the head starts while fewer than jobs:slots run and its peak fits the free RAM
	ModeOff   = "off"   // no wait: every job starts at once, and is still listed
	// modeHeld is jobs:hold, which wins over every mode and a pause: only a forced job starts. Never a setting value.
	modeHeld = "held"
)

// NormMode reads the jobs:mode setting: unset or unknown is ModeAuto.
func NormMode(m string) string {
	switch m {
	case ModeSlots, ModeOff:
		return m
	}
	return ModeAuto
}

// Pressure is the OS's own reading of memory pressure, where it has one (macOS, the one Activity Monitor draws).
// There it decides instead of the free-RAM count, which leaves out the compressor and swap and so reads low on a
// machine that still runs fine.
type Pressure int

const (
	PressureUnknown  Pressure = iota // no reading: the free-RAM rule decides
	PressureNormal                   // a job starts, beside one still ramping up only when the free RAM fits both
	PressureWarn                     // one at a time: a job starts once none runs
	PressureCritical                 // the machine is about to stall: one at a time, as warn, the head starting once none runs
)

// the log's word for each Pressure
var pressureNames = [...]string{PressureUnknown: "unknown", PressureNormal: "normal", PressureWarn: "warn", PressureCritical: "critical"}

// the reasons a queued job waits on the pressure, as the cockpit shows them
const (
	ReasonPressureHigh     = "memory pressure high, one at a time"
	ReasonPressureCritical = "memory pressure critical"
	// an e2e or smoke run waits on another (memgate.Solo): two at once saturate the CPU while the RAM still fits
	ReasonBrowserRunBusy = "an e2e or smoke run is running"
	// ModeSlots' slot count is full
	reasonSlotBusy = "slot busy"
	// ModeAuto's CPU cap is full (autoCap), "CPU busy, 2 at a time"
	reasonCPUBusy = "CPU busy, %d at a time"
	// a Protect job runs (its name): every other heavy job waits until it exits
	reasonProtected = "protected: %s is running"
	// a Protect job waits for the heavy jobs already running to finish, and every job behind it waits with it
	reasonProtectWaits = "protected: %s waits for %d running %s to finish"
	// jobs:hold is on (Clean Slate): nothing queued starts until it is released
	ReasonHeld = "the queue is held: Release in the Jobs popover"
	// no heavy job runs, the head's peak does not fit, and work outside its run may still give RAM back (AloneWait)
	reasonShortAlone = "needs %s, %s free; waits up to %d min for other agents' work to end"
)

// WaitsOnJob reports whether a queued job's reason ends when a running job finishes: a slot, the CPU cap or an
// e2e run is busy. The cockpit tells the head's turn from the running jobs' usual times only then; a wait on the
// memory pressure, on free RAM, on a hold or on a Protect job ends when something outside the queue changes.
func WaitsOnJob(reason string) bool {
	return reason == reasonSlotBusy || reason == ReasonBrowserRunBusy ||
		strings.HasPrefix(reason, strings.SplitN(reasonCPUBusy, "%", 2)[0])
}

// autoCap is how many heavy jobs ModeAuto runs at once on cpus CPUs: one per CPUsPerJob, and always one.
func autoCap(cpus int) int {
	return max(1, cpus/CPUsPerJob)
}

// PressureFromLevel reads macOS's kern.memorystatus_vm_pressure_level: 1 normal, 2 warn, 4 critical.
func PressureFromLevel(level uint32) Pressure {
	switch level {
	case 1:
		return PressureNormal
	case 2:
		return PressureWarn
	case 4:
		return PressureCritical
	}
	return PressureUnknown
}

// PressureFromCommit is Windows's reading: the commit charge against the physical RAM, and the RAM still free.
// Commit alone is not pressure: with a pagefile Windows commits memory nothing has touched yet, and a dev box often
// sits past its RAM with a quarter of it free, where reading warn started jobs one at a time for no reason. So under
// the RAM, or past it with a tenth or more free, there is no reading and the free-RAM rule decides; past it with
// under a tenth free the machine pages, so jobs start one at a time; past 130% with under a tenth free it is about to
// stall. Critical took under a fifth free until 2026-11-19, after the 2026-10-14 stall (46 GB on 32 GB, 5.2 GB free,
// paged to a hard disk until Postgres hung); the [paging] log of 11-16..11-19 (machinestats) showed no stall in 203
// such minutes on this SSD box, with pagefile reads faster than in no-pressure minutes, and 158 of them had a tenth
// or more free, so the fifth held jobs and runs for nothing. Pages in/s and read latency did not separate them.
func PressureFromCommit(commit, phys, availPhys uint64) Pressure {
	switch {
	case phys == 0 || commit < phys:
		return PressureUnknown
	case commit*10 >= phys*13 && availPhys*10 < phys:
		return PressureCritical
	case availPhys*10 < phys:
		return PressureWarn
	}
	return PressureUnknown
}

// ErrSkipped is Acquire's error when the person skipped the job from the cockpit.
var ErrSkipped = errors.New("skipped from the job queue")

// Source is who asked: an agent's block (and its tab, for the cockpit to open), or an engine run's step.
type Source struct {
	BlockId string
	TabId   string
	RunId   string
	Label   string // "Verify · Task 3"; empty for an agent
	// Tasks are the ids of the run's tasks an engine step is for, comma-joined ("t-3" or a merge batch's "t-3,t-4"),
	// so the cockpit tags those tasks' rows while the step waits; empty for a step of the whole run or an agent. A
	// string, not a slice, so Job stays comparable
	Tasks string
	// Always queues an engine step that memgate does not call heavy (Verify, Final)
	Always bool
	// Peak is the RAM an Always step claims when memgate does not know its command: memgate.DevBytes for
	// Final (it starts a dev app); 0 means verify.mjs's peak
	Peak uint64
}

// For names who the job is for, in a queued agent's transcript: "run 700db4" for an engine step, empty for an
// agent (wavesrv does not know its display name).
func (s Source) For() string {
	if s.RunId == "" {
		return ""
	}
	return "run " + s.RunId[:min(6, len(s.RunId))]
}

// Basis is what a job's Bytes figure rests on, for the cockpit to say so: the memgate table's estimate (the zero
// Basis), or the peaks wavesrv measured for the same command. It is a comparable value, so Job stays comparable
// (evaluate compares snapshots with slices.Equal), and is fixed at Acquire, like Bytes.
type Basis struct {
	Measured  bool
	Elsewhere bool // measured only in another project
	// Capped: the peaks × 1.2 came to more than jobpeaks' cap (a quarter of the RAM, never under the table's figure),
	// so Bytes is the cap
	Capped bool
	// Peaks are the kept peaks, newest first; 0 is none. The array's length is how many runs are kept, defined here
	// once: nothing else spells out the 5.
	Peaks [5]uint64
	// Durs are how long the command's last agent runs in this project held their slot, in seconds, newest first; 0
	// is none. The cockpit reads its "usually ~1m" from them; the queue itself never does.
	Durs [5]uint32
}

type Request struct {
	Name   string // memgate's job name, or the engine step
	Bytes  uint64 // rough RAM peak
	Engine bool   // an engine step: no Skip, never reclaimed
	// NoCPU is a call that waits on the network, not the CPU (a council expert's claude -p): Auto's CPU cap neither
	// counts it nor holds it
	NoCPU  bool
	Source Source
	// Basis is what Bytes rests on; the zero Basis is the table's estimate
	Basis Basis
	// Protect is a `wsh protect` job: it goes ahead of every queued job, starts once no heavy job runs, holds every
	// other heavy job back while it runs, and is never reclaimed
	Protect bool
}

// Job is one queued or running job as the cockpit sees it.
type Job struct {
	Id string
	Request
	Running   bool
	Forced    bool
	Position  int    // 1-based among the queued; 0 when running
	Reason    string // why a queued job waits
	QueuedAt  time.Time
	StartedAt time.Time
}

type Snapshot struct {
	Slots       int
	Mode        string
	PausedUntil time.Time // zero unless a pause is on: until then every job starts at once
	Held        bool      // jobs:hold is on: nothing queued starts until it is released
	Jobs        []Job     // running first, then the queue in order
	// Bypassed counts the agent commands that ran without a slot since wavesrv started: the queue answered after
	// their `wsh jobslot` had stopped waiting. LastBypass is the latest; zero when none did.
	Bypassed   int
	LastBypass Bypass
}

// Bypass is one agent command that ran without a slot.
type Bypass struct {
	Name   string
	Source Source
	At     time.Time
}

// Wait is a queued job's place, handed to Acquire's wait callback whenever it changes.
type Wait struct {
	Position int
	Behind   string // the job just ahead, or the running job for the head
	For      string // Behind's Source.For()
	Reason   string
}

// Config wires the queue to its surroundings. Wait callbacks and OnChange run one at a time, in the order the
// queue changed, so they must not block and must not call Acquire, Release, RunNow, Skip or Reclaim.
type Config struct {
	Slots func() int
	Mode  func() string // jobs:mode, read through NormMode; nil counts slots (tests), unlike an unset setting
	// PausedUntil is jobs:pauseuntil: before it the queue runs as ModeOff. nil or a past time is no pause.
	PausedUntil func() time.Time
	// Held is jobs:hold: while true only a forced job starts. nil is never held.
	Held func() bool
	// Pressure is the OS's memory pressure; nil or PressureUnknown leaves the decision to Available.
	Pressure  func(context.Context) Pressure
	Available func(context.Context) (uint64, error)
	OnChange  func(Snapshot) // when the snapshot differs from the last one handed out, outside the lock
	Now       func() time.Time
	// CPUs is the machine's CPU count, which caps ModeAuto (autoCap); nil reads runtime.NumCPU
	CPUs func() int
	// Outside says whether work is under way outside head's own run that can end and give RAM back: an agent of
	// another run, or of none, that is working and has no job among waiting. An agent's job short of RAM while no heavy
	// job runs waits only while it does, and at most AloneWait. Called outside the queue's lock, at most once per
	// evaluation; nil is never, and such a job starts at once.
	Outside func(ctx context.Context, head Source, waiting []Source) bool
}

// Slot is a started job's hold on the queue.
type Slot struct {
	q       *Queue
	e       *entry
	once    sync.Once
	reclaim chan struct{}
}

// Release frees the slot; twice is once.
func (s *Slot) Release() {
	s.once.Do(func() {
		// a reclaimed slot is already out of the queue and logged there
		if s.q.remove(s.e) {
			log.Printf("[jobqueue] finished %s (%s), held %s", s.e.Id, s.e.Name,
				s.q.cfg.Now().Sub(s.e.StartedAt).Round(time.Second))
		}
		s.q.evaluate(context.Background())
	})
}

// Id is the job's id, as the snapshot lists it.
func (s *Slot) Id() string { return s.e.Id }

// Reclaimed closes when the queue took the slot back (an agent job held past MaxHold).
func (s *Slot) Reclaimed() <-chan struct{} { return s.reclaim }

type entry struct {
	Job
	admitted chan struct{}
	skipped  chan struct{}
	reclaim  chan struct{}
	wait     func(Wait)
	lastWait Wait
	// loggedWait: the log has its first wait line
	loggedWait bool
}

type Queue struct {
	cfg Config
	// evalMu serializes evaluate, so a waiter's callbacks never reach it out of order or after it started.
	evalMu   sync.Mutex
	lastSnap Snapshot // under evalMu
	mu       sync.Mutex
	seq      int
	entries  []*entry // in the order they asked, running and queued together
	bypassed int
	last     Bypass
}

// Default is wavesrv's queue; nil (tests, wsh) means no queue: Hold runs at once.
var Default *Queue

func New(cfg Config) *Queue {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Slots == nil {
		cfg.Slots = func() int { return DefaultSlots }
	}
	if cfg.Mode == nil {
		cfg.Mode = func() string { return ModeSlots }
	}
	return &Queue{cfg: cfg}
}

// ClampSlots reads the jobs:slots setting: unset or out of range is the default or the bound.
func ClampSlots(v *int) int {
	if v == nil {
		return DefaultSlots
	}
	return clampSlots(*v)
}

func clampSlots(n int) int {
	switch {
	case n < 1:
		return DefaultSlots
	case n > MaxSlots:
		return MaxSlots
	}
	return n
}

// plan picks the queued jobs that start now, in queue order: a forced job always, and every job in ModeOff;
// otherwise the head while fewer than slots run (in ModeSlots), or fewer than autoCap(cpus) heavy jobs that take the
// CPU (in ModeAuto: a NoCPU call neither counts nor waits on it), and the RAM allows it. With a pressure reading
// that is the pressure: normal starts it, beside a job still ramping up only when the free RAM fits both (the
// pressure has not seen that job's peak yet); warn and critical only once no job runs. With none it is the free
// RAM less the peaks of jobs still ramping up, which must fit its peak, unless no job runs: then the head starts
// alone whatever its peak, except an agent's job that outside says work beyond its own run may still make room for
// (Config.Outside), which waits for that at most AloneWait after it asked. outside is asked only then; nil is no.
// It stops at the first job that cannot start, and returns why the rest wait.
//
// Protect is read first, before ModeOff: a Protect job (Acquire queues it at the front) starts once no CPU job runs,
// whatever the slots, RAM or pressure say, and while one is queued or running no other job starts unless it is
// forced or NoCPU. A NoCPU job past a Protect still meets the other gates.
func plan(jobs []Job, slots, cpus int, mode string, available uint64, pressure Pressure, now time.Time,
	outside func(Job) bool) ([]string, string) {
	running, rampingJobs, cpuJobs := 0, 0, 0
	soloRunning := false
	// protect names the Protect job running, or the one waiting at the head: while it is set, only forced and NoCPU
	// jobs start
	protect := ""
	var ramping uint64
	for _, j := range jobs {
		if j.Running {
			running++
			if !j.NoCPU {
				cpuJobs++
			}
			if j.Protect && protect == "" {
				protect = j.Name
			}
			soloRunning = soloRunning || memgate.Solo(j.Name)
			if now.Sub(j.StartedAt) < RampUp {
				ramping += j.Bytes
				rampingJobs++
			}
		}
	}
	free := sub(available, ramping)
	var start []string
	reason := ""
	// blocked: a gate other than Protect's stopped the queue, so nothing behind that job starts
	blocked := false
	admit := func(j Job) {
		start = append(start, j.Id)
		running++
		if !j.NoCPU {
			cpuJobs++
		}
		rampingJobs++
		free = sub(free, j.Bytes)
		soloRunning = soloRunning || memgate.Solo(j.Name)
	}
	for _, j := range jobs {
		if j.Running {
			continue
		}
		if j.Forced {
			admit(j)
			continue
		}
		if mode == modeHeld {
			reason = ReasonHeld
			continue
		}
		if !j.NoCPU && protect != "" {
			// a second Protect waits behind the first, like any job
			if reason == "" {
				reason = fmt.Sprintf(reasonProtected, protect)
			}
			continue
		}
		if j.Protect {
			protect = j.Name
			if cpuJobs > 0 {
				if reason == "" {
					reason = fmt.Sprintf(reasonProtectWaits, j.Name, cpuJobs, plural(cpuJobs, "job", "jobs"))
				}
				continue
			}
			admit(j)
			continue
		}
		if mode == ModeOff {
			admit(j)
			continue
		}
		if blocked {
			continue
		}
		why := ""
		switch {
		case mode == ModeSlots && running >= slots:
			why = reasonSlotBusy
		case mode == ModeAuto && !j.NoCPU && cpuJobs >= autoCap(cpus):
			why = fmt.Sprintf(reasonCPUBusy, autoCap(cpus))
		case soloRunning && memgate.Solo(j.Name):
			why = ReasonBrowserRunBusy
		// critical still starts one once nothing runs: holding every job left agents waiting with no end in sight,
		// until the person paused the queue and every job started at once (2026-11-04)
		case pressure == PressureCritical && running > 0:
			why = ReasonPressureCritical
		case pressure == PressureWarn && running > 0:
			why = ReasonPressureHigh
		// and short RAM, likewise: the RAM it waits for is held outside the queue, so with nothing running no finished
		// job frees it. j415 (verify.mjs, 12.3 GB) waited 11 h with 8-10 GB free and nothing running (2026-12-06)
		case running > 0 && (pressure == PressureUnknown || pressure == PressureNormal && rampingJobs > 0) &&
			!memgate.Fits(memgate.Job{Name: j.Name, Bytes: j.Bytes}, free):
			why = fmt.Sprintf("needs %s, %s free", memgate.FormatGB(j.Bytes), memgate.FormatGB(free))
		// but an agent's job started alone into RAM the machine does not have is where Claude Code stops a background
		// command for low memory (t-4 and t-10 of run 40bd8364, 2026-11-28). So it waits while work outside its own run
		// can still end and make room, and no longer than AloneWait: its own run's agents wait on it, so the RAM they
		// hold never comes back while it waits. An engine step runs under wavesrv, where that guard does not reach, and
		// holding it would hold the run's merges.
		case running == 0 && !j.Engine && pressure != PressureNormal &&
			!memgate.Fits(memgate.Job{Name: j.Name, Bytes: j.Bytes}, free) && now.Sub(j.QueuedAt) < AloneWait &&
			outside != nil && outside(j):
			why = fmt.Sprintf(reasonShortAlone, memgate.FormatGB(j.Bytes), memgate.FormatGB(free),
				int(AloneWait/time.Minute))
		}
		if why != "" {
			blocked = true
			if reason == "" {
				reason = why
			}
			continue
		}
		admit(j)
	}
	return start, reason
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

func sub(a, b uint64) uint64 {
	if a < b {
		return 0
	}
	return a - b
}

// Acquire queues the request and blocks until it starts, the person skips it (ErrSkipped) or ctx ends. wait,
// when set, hears the job's place each time it changes. The returned Slot must be released.
func (q *Queue) Acquire(ctx context.Context, req Request, wait func(Wait)) (*Slot, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	q.mu.Lock()
	q.seq++
	e := &entry{
		Job:      Job{Id: fmt.Sprintf("j%d", q.seq), Request: req, QueuedAt: q.cfg.Now()},
		admitted: make(chan struct{}),
		skipped:  make(chan struct{}),
		reclaim:  make(chan struct{}),
		wait:     wait,
	}
	if req.Protect {
		// ahead of every queued job, behind the Protect jobs queued before it
		at := slices.IndexFunc(q.entries, func(o *entry) bool { return !o.Running && !o.Protect })
		if at < 0 {
			at = len(q.entries)
		}
		q.entries = slices.Insert(q.entries, at, e)
	} else {
		q.entries = append(q.entries, e)
	}
	q.mu.Unlock()
	q.evaluate(ctx)
	select {
	case <-e.admitted:
		return &Slot{q: q, e: e, reclaim: e.reclaim}, nil
	case <-e.skipped:
		q.remove(e)
		q.evaluate(context.Background())
		return nil, ErrSkipped
	case <-ctx.Done():
		q.remove(e)
		q.evaluate(context.Background())
		return nil, ctx.Err()
	}
}

// evaluate starts what plan says can start, refreshes every waiter's place, and tells the waiters and
// OnChange what changed. A broken RAM reading reads as plenty: it never blocks a job. A pause on runs it as ModeOff.
func (q *Queue) evaluate(ctx context.Context) {
	q.evalMu.Lock()
	defer q.evalMu.Unlock()
	available := uint64(math.MaxUint64)
	if q.cfg.Available != nil {
		if v, err := q.cfg.Available(ctx); err == nil {
			available = v
		}
	}
	pressure := PressureUnknown
	if q.cfg.Pressure != nil {
		pressure = q.cfg.Pressure(ctx)
	}
	type notice struct {
		wait func(Wait)
		w    Wait
	}
	var notices []notice
	q.mu.Lock()
	now := q.cfg.Now()
	jobs := make([]Job, len(q.entries))
	for i, e := range q.entries {
		jobs[i] = e.Job
	}
	mode := NormMode(q.cfg.Mode())
	if q.held() {
		mode = modeHeld
	} else if !q.pausedUntil(now).IsZero() {
		mode = ModeOff
	}
	slots := clampSlots(q.cfg.Slots())
	q.mu.Unlock()
	// planned outside the lock: Outside reads the agent roster, which must not hold up Acquire, Release or Snapshot.
	// Whatever changes the queue meanwhile runs an evaluate of its own after this one (evalMu), which plans it
	start, reason := plan(jobs, slots, q.cpus(), mode, available, pressure, now, q.outside(ctx, jobs))
	q.mu.Lock()
	var started []*entry
	for _, id := range start {
		for _, e := range q.entries {
			// a job that left the queue since it was planned (skipped, given up) is not found
			if e.Id == id && !e.Running {
				e.Running = true
				e.StartedAt = now
				e.Position = 0
				e.Reason = ""
				close(e.admitted)
				started = append(started, e)
			}
		}
	}
	if len(started) > 0 {
		// the CPU count Auto caps, so the log alone shows how many heavy jobs ran at once
		cpuRunning := 0
		for _, e := range q.entries {
			if e.Running && !e.NoCPU {
				cpuRunning++
			}
		}
		for _, e := range started {
			log.Printf("[jobqueue] started %s (%s, block %q run %q), mode %s, pressure %s, %s free, %d heavy running",
				e.Id, e.Name, e.Source.BlockId, e.Source.RunId, mode, pressureNames[pressure],
				memgate.FormatGB(available), cpuRunning)
		}
	}
	var oldest *entry
	for _, e := range q.entries {
		if e.Running && (oldest == nil || e.StartedAt.Before(oldest.StartedAt)) {
			oldest = e
		}
	}
	ahead := oldest
	position := 0
	for _, e := range q.entries {
		if e.Running {
			continue
		}
		position++
		e.Position = position
		e.Reason = reason
		if !e.loggedWait && reason != "" {
			// once per job: a RAM reason's numbers change every tick
			e.loggedWait = true
			log.Printf("[jobqueue] %s (%s) waits #%d: %s", e.Id, e.Name, position, reason)
		}
		w := Wait{Position: position, Reason: reason}
		if ahead != nil {
			w.Behind = ahead.Name
			w.For = ahead.Source.For()
		}
		ahead = e
		if e.wait != nil && w != e.lastWait {
			e.lastWait = w
			notices = append(notices, notice{e.wait, w})
		}
	}
	snap := q.snapshotLocked()
	q.mu.Unlock()
	for _, n := range notices {
		n.wait(n.w)
	}
	if q.cfg.OnChange != nil && (q.lastSnap.Slots != snap.Slots || q.lastSnap.Mode != snap.Mode ||
		!q.lastSnap.PausedUntil.Equal(snap.PausedUntil) || q.lastSnap.Held != snap.Held || !slices.Equal(q.lastSnap.Jobs, snap.Jobs) ||
		q.lastSnap.Bypassed != snap.Bypassed) {
		q.lastSnap = snap
		q.cfg.OnChange(snap)
	}
}

// outside is plan's question to Config.Outside about a head short of RAM with no heavy job running, the sources of
// every job still queued beside it; nil with no Config.Outside.
func (q *Queue) outside(ctx context.Context, jobs []Job) func(Job) bool {
	if q.cfg.Outside == nil {
		return nil
	}
	return func(head Job) bool {
		var waiting []Source
		for _, j := range jobs {
			if !j.Running {
				waiting = append(waiting, j.Source)
			}
		}
		return q.cfg.Outside(ctx, head.Source, waiting)
	}
}

// cpus is the CPU count Auto's cap reads
func (q *Queue) cpus() int {
	if q.cfg.CPUs != nil {
		return q.cfg.CPUs()
	}
	return runtime.NumCPU()
}

// remove takes e out of the queue; false when it was already out.
func (q *Queue) remove(e *entry) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	n := len(q.entries)
	q.entries = slices.DeleteFunc(q.entries, func(o *entry) bool { return o == e })
	return len(q.entries) < n
}

// Snapshot is the running jobs, oldest first, then the queue in order.
func (q *Queue) Snapshot() Snapshot {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.snapshotLocked()
}

// pausedUntil is when the pause on at now ends, or zero when none is.
func (q *Queue) pausedUntil(now time.Time) time.Time {
	if q.cfg.PausedUntil == nil {
		return time.Time{}
	}
	if until := q.cfg.PausedUntil(); until.After(now) {
		return until
	}
	return time.Time{}
}

func (q *Queue) snapshotLocked() Snapshot {
	snap := Snapshot{
		Slots:       clampSlots(q.cfg.Slots()),
		Mode:        NormMode(q.cfg.Mode()),
		PausedUntil: q.pausedUntil(q.cfg.Now()),
		Held:        q.held(),
		Bypassed:    q.bypassed,
		LastBypass:  q.last,
	}
	var queued []Job
	for _, e := range q.entries {
		if e.Running {
			snap.Jobs = append(snap.Jobs, e.Job)
		} else {
			queued = append(queued, e.Job)
		}
	}
	sort.SliceStable(snap.Jobs, func(i, j int) bool { return snap.Jobs[i].StartedAt.Before(snap.Jobs[j].StartedAt) })
	snap.Jobs = append(snap.Jobs, queued...)
	return snap
}

// NoteBypass records an agent command that ran without a slot because its `wsh jobslot` stopped waiting before the
// queue answered, or could not reach wavesrv at all (then at is when it ran, reported by a later wsh; zero is now).
// The Jobs popover shows the count, so a queue too slow to answer is seen, not only logged.
func (q *Queue) NoteBypass(name string, src Source, at time.Time) {
	if at.IsZero() {
		at = q.cfg.Now()
	}
	q.mu.Lock()
	q.bypassed++
	if !at.Before(q.last.At) {
		q.last = Bypass{Name: name, Source: src, At: at}
	}
	q.mu.Unlock()
	log.Printf("[jobqueue] %s (block %q) ran without a slot at %s: wsh stopped waiting before the queue answered",
		name, src.BlockId, at.Format("15:04:05"))
	q.evaluate(context.Background())
}

// RunNow starts a queued job past every gate, Protect's included; false for an unknown or already running job.
func (q *Queue) RunNow(id string) bool {
	q.mu.Lock()
	var found bool
	for _, e := range q.entries {
		if e.Id == id && !e.Running {
			e.Forced = true
			found = true
		}
	}
	q.mu.Unlock()
	if found {
		q.evaluate(context.Background())
	}
	return found
}

// Skip drops a queued agent job: its Acquire returns ErrSkipped. False for a running job, an engine job (skipping
// Verify would break the merge) or an unknown one.
func (q *Queue) Skip(id string) bool {
	q.mu.Lock()
	var skipped *entry
	for _, e := range q.entries {
		if e.Id == id && !e.Running && !e.Engine {
			skipped = e
		}
	}
	if skipped != nil {
		// out of the queue here, under the lock, so an evaluate cannot start it before its Acquire wakes
		q.entries = slices.DeleteFunc(q.entries, func(o *entry) bool { return o == skipped })
		close(skipped.skipped)
	}
	q.mu.Unlock()
	if skipped != nil {
		q.evaluate(context.Background())
	}
	return skipped != nil
}

// Reclaim takes back the slot of every agent job that has held it past MaxHold. A Protect job holds its slot until
// its process exits, so it is never reclaimed.
func (q *Queue) Reclaim() {
	q.mu.Lock()
	now := q.cfg.Now()
	var taken []*entry
	for _, e := range q.entries {
		if e.Running && !e.Engine && !e.Protect && now.Sub(e.StartedAt) > MaxHold {
			taken = append(taken, e)
		}
	}
	for _, e := range taken {
		close(e.reclaim)
		q.entries = slices.DeleteFunc(q.entries, func(o *entry) bool { return o == e })
		log.Printf("[jobqueue] reclaimed %s (%s), held %s", e.Id, e.Name, now.Sub(e.StartedAt).Round(time.Second))
	}
	q.mu.Unlock()
	if len(taken) > 0 {
		q.evaluate(context.Background())
	}
}

// Run keeps the queue honest until ctx ends: every Tick it reclaims overdue slots and reads the RAM afresh, so
// a job waiting on RAM starts when it frees up.
func (q *Queue) Run(ctx context.Context) {
	ticker := time.NewTicker(Tick)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			q.Reclaim()
			q.evaluate(ctx)
		}
	}
}

// Hold takes a slot on the default queue for an in-process caller (the engine) and returns its release. With
// no default queue it runs at once.
func Hold(ctx context.Context, req Request) (release func(), err error) {
	if Default == nil {
		return func() {}, nil
	}
	slot, err := Default.Acquire(ctx, req, nil)
	if err != nil {
		return nil, err
	}
	return slot.Release, nil
}

// Off reports whether the default queue starts every job at once: jobs:mode off, or a jobs:pauseuntil still ahead.
// It is the person's "don't wait for memory", which the engine's worker gate obeys too. While a Protect job is
// queued or running, or the queue is held (jobs:hold), it is false: both hold whatever the mode. With no default queue
// it is false.
func Off() bool {
	q := Default
	if q == nil {
		return false
	}
	return q.off()
}

func (q *Queue) off() bool {
	if q.held() || q.protecting() {
		return false
	}
	return NormMode(q.cfg.Mode()) == ModeOff || !q.pausedUntil(q.cfg.Now()).IsZero()
}

// held says jobs:hold is on.
func (q *Queue) held() bool {
	return q.cfg.Held != nil && q.cfg.Held()
}

// protecting says a Protect job is queued or running.
func (q *Queue) protecting() bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	return slices.ContainsFunc(q.entries, func(e *entry) bool { return e.Protect })
}

// Poke has the default queue read its inputs again now: a changed jobs:slots or jobs:mode takes effect at once
// rather than at the next release or Tick. With no default queue it does nothing.
func Poke() {
	if Default != nil {
		Default.evaluate(context.Background())
	}
}

type sourceKey struct{}

// WithSource carries who a job is for down to the call that holds it.
func WithSource(ctx context.Context, s Source) context.Context {
	return context.WithValue(ctx, sourceKey{}, s)
}

// SourceFrom is what WithSource carried, or the zero Source.
func SourceFrom(ctx context.Context) Source {
	s, _ := ctx.Value(sourceKey{}).(Source)
	return s
}
