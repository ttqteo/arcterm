// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"io"
	"log"
	"math"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/process"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/memgate"
	"github.com/wavetermdev/waveterm/pkg/memusage"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The once-a-minute check that puts idle agents to sleep. agentsleep decides who may; sleepAgent does it.

const (
	sleepLoopEvery = time.Minute
	// cacheTailBytes is how much of a transcript's end the cache read takes: the last request and any compaction after
	// it sit there, while a whole transcript runs to tens of MB
	cacheTailBytes = 4 << 20
)

// pendingCompact is a compaction the loop or a person's Sleep asked for that has not landed yet.
type pendingCompact struct {
	sent  time.Time
	then  agentsleep.SleepAfter
	force bool      // the person confirmed the Sleep over running background work
	turn  time.Time // the last turn the transcript read showed when it was sent (CacheState.LastTurn)
}

// compacts holds the compactions waiting to land, by block id. The loop and a person's Sleep both write it.
// compactsGaveUp holds, by block id, the last turn of a compaction that gave up without landing.
var (
	compactsMu     sync.Mutex
	compacts       = map[string]pendingCompact{}
	compactsGaveUp = map[string]time.Time{}
)

// compactPending is blockId's compaction that has not landed, dropping one older than agentsleep.CompactGiveUp: a
// compaction that never lands holds nothing up for longer, and none is sent again at that turn (compactFailed).
func compactPending(blockId string, now time.Time) (pendingCompact, bool) {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	pc, ok := compacts[blockId]
	if ok && now.Sub(pc.sent) > agentsleep.CompactGiveUp {
		delete(compacts, blockId)
		if !pc.turn.IsZero() {
			compactsGaveUp[blockId] = pc.turn
		}
		return pendingCompact{}, false
	}
	return pc, ok
}

// compactFailed is whether a compaction sent to blockId at last turn lastTurn gave up: the transcript read has not
// moved since, so another would only fail the same way.
func compactFailed(blockId string, lastTurn time.Time) bool {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	turn, ok := compactsGaveUp[blockId]
	return ok && !lastTurn.IsZero() && turn.Equal(lastTurn)
}

func setCompactPending(blockId string, pc pendingCompact) {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	compacts[blockId] = pc
}

func dropCompactPending(blockId string) {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	delete(compacts, blockId)
}

// forgetCompacts drops the compactions of blocks no longer live, and reports whether any still wait.
func forgetCompacts(keep map[string]bool) bool {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	for id := range compacts {
		if !keep[id] {
			delete(compacts, id)
		}
	}
	for id := range compactsGaveUp {
		if !keep[id] {
			delete(compactsGaveUp, id)
		}
	}
	return len(compacts) > 0
}

func compactsWaiting() bool {
	compactsMu.Lock()
	defer compactsMu.Unlock()
	return len(compacts) > 0
}

// sendCompact asks a session's mod for a compaction that keeps what instructions say, over its control stream, which
// leaves the composer and any draft in it alone; false when the session has no stream. The typed text is for a mod
// older than the Compact field. The idle sleep and the person's Sleep pass agentsleep.CompactInstructions and now: a
// session that refuses the compaction (Claude Code says a turn runs) drops it, and after agentsleep.CompactGiveUp the
// loop sleeps the agent without one once it is due. Queued behind the turn instead, it ran 8 minutes later ahead of the
// next prompt typed, and Claude Code dropped that prompt (2026-12-15). A conductor's compaction passes its own
// (conductor.CompactInstructions), queued: the send it holds waits on it. A var so tests need no stream.
var sendCompact = func(blockId, instructions string, now bool) bool {
	return agentctl.Send(blockId, agentctl.Msg{
		Text:       "/compact " + instructions,
		Compact:    instructions,
		CompactNow: now,
	})
}

// lastSubmit is when a block's session last took a prompt (agentctl.LastSubmit). A var so tests script it.
var lastSubmit = agentctl.LastSubmit

// readTranscriptEnd is the lines in the last maxBytes of a transcript, the first one dropped when the read starts inside
// it. A var so tests script it.
var readTranscriptEnd = func(path string, maxBytes int64) ([]string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	start := max(0, info.Size()-maxBytes)
	buf := make([]byte, info.Size()-start)
	if _, err := f.ReadAt(buf, start); err != nil && err != io.EOF {
		return nil, err
	}
	lines := strings.Split(string(buf), "\n")
	if start > 0 {
		lines = lines[1:]
	}
	return lines, nil
}

// agentTree is what one check reads of a block's process tree: the CPU time (ms, user plus system) the whole tree
// has used so far, the part of it the commands under the agent used (the agent's own process left out), and what
// the agent's own process holds (0 when it could not be read).
type agentTree struct {
	wholeMs, commandsMs float64
	agentBytes          uint64
}

// readAgentTree reads a block's process tree, and whether there is one. A var so tests script it.
var readAgentTree = func(blockId string) (agentTree, bool) {
	pid := blockcontroller.GetBlockControllerPid(blockId)
	if pid <= 0 {
		return agentTree{}, false
	}
	root, err := process.NewProcess(int32(pid))
	if err != nil {
		return agentTree{}, false
	}
	table, procs := memusage.ProcessTreeTable(root)
	cpuMs := func(pid int32) (float64, bool) {
		times, err := procs[pid].Times()
		if err != nil {
			return 0, false
		}
		return (times.User + times.System) * 1000, true
	}
	return agentTreeOf(table, root.Pid, procOf, cpuMs, memusage.Live().Footprint), true
}

// agentTreeOf measures the tree under root. The agent is the process memusage.AgentPid walks to past its wrappers
// (a shell that did not exec it, cmd.exe, npx, the node launcher npm-installed codex spawns its native binary from),
// as the Consumers panel and Stop process find it: stepping past one shell only, npm codex's node launcher counted as
// the agent, so the native binary's CPU counted as a command's and its RAM read the launcher's. The commands are
// the agent's descendants; the wrappers above it count only in the whole tree. A process whose CPU time cannot be
// read counts nowhere.
func agentTreeOf(t memusage.Table, root int32, proc func(int32) memusage.Proc, cpuMs func(int32) (float64, bool), footprint func(int32) (uint64, bool)) agentTree {
	agent := memusage.AgentPid(t, root, proc)
	ms := map[int32]float64{}
	var tree agentTree
	for _, p := range t.Tree(root) {
		if v, ok := cpuMs(p); ok {
			ms[p] = v
			tree.wholeMs += v
		}
	}
	for _, p := range t.Tree(agent) {
		if p != agent {
			tree.commandsMs += ms[p]
		}
	}
	if b, ok := footprint(agent); ok {
		tree.agentBytes = b
	}
	return tree
}

// transcriptModTime is when a transcript was last written. A var so tests script it.
var transcriptModTime = func(path string) (time.Time, bool) {
	info, err := os.Stat(path)
	if err != nil {
		return time.Time{}, false
	}
	return info.ModTime(), true
}

// ownCPUSpins is the harnesses whose own process can spin while idle (Claude Code: ~1 core and ~100 MB a minute,
// 2026-11-13), so the CPU check reads only the commands under them, and their transcript stands in for the rest.
// The others keep the whole tree's CPU, and need no transcript.
var ownCPUSpins = map[string]bool{"claude": true}

// loadSleepDag is the dag behind a run, read for the state of the task a worker works. A var so tests need no store.
var loadSleepDag = func(ctx context.Context, dagId string) (*waveobj.TaskGroup, error) {
	return wstore.GetDagShared(ctx, dagId) // only read here: the group is the store's own
}

// runOwnedForSleep is whether the engine still owns a run's agent, which keeps the sleep loop off it. It owns all of
// them but a dag task's worker whose task has passed review (done) or merged since (verifying, verify-failed): that
// worker has no more to do, and its session stays resumable. taskState is "" for an agent whose task is not known;
// isLead is true for every agent of a run that is not a task's worker: the lead, a task's reviewer, a stage session.
func runOwnedForSleep(taskState string, isLead bool) bool {
	if isLead {
		return true
	}
	switch taskState {
	case orchestrate.TaskState_Done, orchestrate.TaskState_Verifying, orchestrate.TaskState_VerifyFailed:
		return false
	}
	return true
}

// runOwnership answers runOwnedForSleep for each row of one check. It reads a dag once however many of its workers
// the roster holds.
type runOwnership struct {
	ctx  context.Context
	runs map[string]*waveobj.Run       // by run id
	dags map[string]*waveobj.TaskGroup // by dag id; nil for one that could not be read
}

func newRunOwnership(ctx context.Context, runs []*waveobj.Run) *runOwnership {
	byID := make(map[string]*waveobj.Run, len(runs))
	for _, run := range runs {
		byID[run.OID] = run
	}
	return &runOwnership{ctx: ctx, runs: byID, dags: map[string]*waveobj.TaskGroup{}}
}

// owned is whether the engine owns the agent of run runId. A run the roster does not know, a dag that cannot be read
// and a task the dag no longer lists all leave the agent owned. A run that is done or cancelled owns none: a quick
// run's lead keeps its tab open, idle, for the person to read, and awake it held its RAM until the tab closed.
func (o *runOwnership) owned(runId string) bool {
	run := o.runs[runId]
	if run == nil {
		return true
	}
	if run.Status == jarvis.RunStatus_Done || run.Status == jarvis.RunStatus_Cancelled {
		return false
	}
	// the same test rewind.go uses to place a task's worker among a dag's runs
	if run.DagORef == "" || run.TaskId == "" || run.Review || run.StageRole != "" {
		return runOwnedForSleep("", true)
	}
	return runOwnedForSleep(o.taskState(run), false)
}

func (o *runOwnership) taskState(run *waveobj.Run) string {
	g, read := o.dags[run.DagORef]
	if !read {
		var err error
		if g, err = loadSleepDag(o.ctx, run.DagORef); err != nil {
			log.Printf("agent sleep: reading dag %s for run %s: %v\n", run.DagORef, run.OID, err)
			g = nil
		}
		o.dags[run.DagORef] = g
	}
	if g == nil {
		return ""
	}
	for i := range g.Tasks {
		if g.Tasks[i].ID == run.TaskId {
			return g.Tasks[i].State
		}
	}
	return ""
}

// sleepLoop holds what the check keeps between ticks. Its trackers are not safe for concurrent use: tick runs
// on the one goroutine StartAgentSleepLoop starts.
type sleepLoop struct {
	idle     *agentsleep.IdleTracker
	cpu      *agentsleep.CPURing
	now      func() time.Time
	settings func() agentsleep.Settings
	notify   func(wshrpc.NotifyCommandData)
	// sleep puts one agent to sleep: sleepAgent, a seam so a test needs no controller
	sleep func(ctx context.Context, row *agentRow, force bool) (*wshrpc.CommandAgentsSleepRtnData, error)
	// skipLogged is, by block, the compaction skip last logged (reason and last turn), so each is logged once
	skipLogged map[string]string
}

// logCompactSkips logs, once per agent and reason, why an idle agent a compaction would be worth was not compacted this
// check (agentsleep.CompactSkip): idle 100k+ agents went cold with nothing in the log to say why (2026-11-25).
func (l *sleepLoop) logCompactSkips(cands []agentsleep.Candidate, rows map[string]*agentRow, plan agentsleep.Plan, now time.Time, s agentsleep.Settings, live map[string]bool) {
	if l.skipLogged == nil {
		l.skipLogged = map[string]string{}
	}
	for id := range l.skipLogged {
		if !live[id] {
			delete(l.skipLogged, id)
		}
	}
	compacting := map[string]bool{}
	for _, cp := range plan.Compact {
		compacting[cp.TabId] = true
	}
	for _, c := range cands {
		reason := ""
		if !compacting[c.TabId] && c.CompactSent.IsZero() {
			reason = agentsleep.CompactSkip(c, now, s)
		}
		if reason == "" {
			delete(l.skipLogged, c.BlockId)
			continue
		}
		key := reason + "@" + c.Cache.LastTurn.Format(time.RFC3339)
		if l.skipLogged[c.BlockId] == key {
			continue
		}
		l.skipLogged[c.BlockId] = key
		name := c.TabId
		if row := rows[c.TabId]; row != nil {
			name = row.Name
			if c.RunOwned && row.RunId != "" {
				reason += " (run " + row.RunId + ")"
			}
		}
		ctxNote := ""
		if c.Cache.Tokens > 0 {
			ctxNote = fmt.Sprintf(" at %dk", c.Cache.Tokens/1000)
		}
		log.Printf("agent sleep: not compacting %q (block %s)%s: %s\n", name, c.BlockId, ctxNote, reason)
	}
}

func newSleepLoop(notify func(wshrpc.NotifyCommandData)) *sleepLoop {
	return &sleepLoop{
		idle:     agentsleep.NewIdleTracker(),
		cpu:      agentsleep.NewCPURing(),
		now:      time.Now,
		settings: func() agentsleep.Settings { return currentSleepSettings() },
		notify:   notify,
		sleep:    sleepAgent,
	}
}

// pairRelaying is whether tab is a member of a pair that relays (agentpair.Manager.Relaying). A var so tests set it.
var pairRelaying = func(tab string) bool { return getPairManager().Relaying(tab) }

// currentSleepSettings is the person's settings in force (agentsleep.FromConfig). A var so tests set them.
var currentSleepSettings = func() agentsleep.Settings {
	s := agentsleep.FromConfig(wconfig.GetWatcher().GetFullConfig().Settings)
	s.CompactAwake = !agentsleep.ReadClaudeIdleCompacts(wavebase.GetHomeDir(), os.LookupEnv)
	return s
}

// tick is one check: it watches every live agent's idleness and CPU, and puts to sleep the ones agentsleep.Pick
// names.
func (l *sleepLoop) tick(ctx context.Context) {
	s := l.settings()
	now := l.now()
	workersOnly := false // the setting is off and only a worker's sleep is left to do
	if !s.Enabled {
		// the clocks start over when it is switched back on: an agent that worked while it was off was not idle
		// for that stretch, whatever the trackers last saw. A worker's keep running: it sleeps whatever the setting says
		workerBlocksSeed(ctx)
		workers := map[string]bool{}
		for _, blockId := range workerBlocksList() {
			workers[blockId] = true
		}
		l.idle.Forget(workers)
		l.cpu.Forget(workers)
		// a person's Sleep waiting on a compaction still ends in a sleep, and an awake agent is still compacted when
		// Claude Code's own idle compaction cannot run (agentsleep.Settings.CompactAwake)
		if !(s.Compact && s.CompactAwake) && !compactsWaiting() {
			if !workerBlocksAny() {
				return
			}
			workersOnly = true
		}
	}
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		log.Printf("agent sleep: loading the roster: %v\n", err)
		return
	}
	viewing := viewingTabs(now)
	live := map[string]bool{}    // blocks the idle clock keeps
	sampled := map[string]bool{} // blocks whose CPU was read this check
	var cands []agentsleep.Candidate
	rows := map[string]*agentRow{} // by tab id
	roster := buildAgentRoster(facts)
	owners := newRunOwnership(ctx, facts.Runs)
	// the tabs of agents that have workers of their own working or asking: ending their process would leave the notice
	// of those workers with nobody to read it
	workersRunning := map[string]bool{}
	for i := range roster {
		if r := &roster[i]; r.ParentTab != "" && (r.State == wshrpc.AgentsState_Working || r.State == wshrpc.AgentsState_Asking) {
			workersRunning[r.ParentTab] = true
		}
	}
	for i := range roster {
		row := &roster[i]
		// a sleeping agent has no clock to keep: when it wakes its idle stretch and its CPU start over
		if row.State == wshrpc.AgentsState_Sleeping || !agentsleep.Harnesses[row.Harness] {
			continue
		}
		isWorker := row.ParentTab != ""
		if workersOnly && !isWorker {
			continue
		}
		live[row.blockId] = true
		rows[row.TabId] = row
		// raw state: agentsState folds a permission prompt into idle, and an agent waiting on one is not idle. An
		// open question is no idle either, whatever its status reads: the arc mod's card skips agent-hook's asking
		// report, and Claude's idle_prompt reports idle a minute into the open dialog. Slept, the card went and
		// the question stood unanswerable in the terminal
		idle := row.status.State == baseds.AgentState_Idle && row.State != wshrpc.AgentsState_Asking
		idleSince := l.idle.Observe(row.blockId, idle, now)
		submitted := lastSubmit(row.blockId)
		if idle && submitted.After(idleSince) {
			// a prompt it took starts its idle stretch over: one answered between two checks never showed it working,
			// and one Claude Code dropped never moved its status off idle
			idleSince = submitted
		}
		c := agentsleep.Candidate{
			TabId:     row.TabId,
			BlockId:   row.blockId,
			Harness:   row.Harness,
			Idle:      idle,
			IdleSince: idleSince,
			RunOwned:  row.RunId != "" && owners.owned(row.RunId),
			InPair:    pairRelaying(row.TabId),
			Viewing:   viewing[row.TabId],
			HasStream: row.hasStream,

			Worker:            isWorker,
			WorkersRunning:    workersRunning[row.TabId],
			BrainstormReading: row.brainstormReading,
		}
		pc, pending := compactPending(row.blockId, now)
		if pending && pc.then == agentsleep.SleepAfterLoop && submitted.After(pc.sent) {
			// it took a prompt after the check asked for its compaction: it is in use, and the sleep waiting on the
			// compaction is off. The person's own Sleep stands: Chat holds their messages while it compacts
			pc.then = agentsleep.SleepAfterNone
			setCompactPending(row.blockId, pc)
			log.Printf("agent sleep: %q (block %s) took a prompt after its compaction was asked for; it stays awake\n", row.Name, row.blockId)
		}
		if pending {
			c.CompactSent, c.AfterCompact = pc.sent, pc.then
		}
		// every live agent, idle or not: a quiet tree is one whose last 5 minutes were quiet, which an agent that
		// only just stopped working has not had yet
		if tree, ok := readAgentTree(row.blockId); ok {
			sampled[row.blockId] = true
			ms := tree.wholeMs
			if ownCPUSpins[row.Harness] {
				ms = tree.commandsMs
			}
			l.cpu.Add(row.blockId, now, ms)
			c.CPUIdle = l.cpu.Idle(row.blockId, now)
			c.AgentBytes = tree.agentBytes
		}
		c.TranscriptQuiet = !ownCPUSpins[row.Harness] // read with the transcript facts below
		// the transcript reads are the costly facts; an agent that fails a cheap rule is spared whatever they say
		// a worker's sleep is its own: the setting does not turn it off
		sleepFacts := (s.Enabled || isWorker) && idle && !c.RunOwned && !c.InPair && !c.Viewing && c.CPUIdle &&
			!c.WorkersRunning && !c.BrainstormReading
		cacheFacts := idle && !c.RunOwned && c.HasStream && row.Harness == "claude" && (s.Compact || pending)
		if sleepFacts || cacheFacts {
			l.readTranscriptFacts(ctx, row, &c, sleepFacts, cacheFacts)
		}
		c.CompactFailed = compactFailed(row.blockId, c.Cache.LastTurn)
		if pending && pc.then == agentsleep.SleepAfterNone && c.Cache.Compacted {
			// an awake agent's compaction landed, and no sleep waits on it
			dropCompactPending(row.blockId)
			c.CompactSent = time.Time{}
		}
		cands = append(cands, c)
	}
	l.idle.Forget(live)
	l.cpu.Forget(sampled)
	forgetCompacts(live)
	agentctl.ForgetSubmits(live) // a plain shell's Enter is noted too; the record is only the loop's

	free := uint64(math.MaxUint64) // free RAM that could not be read does not trigger the RAM path
	if vm, err := virtualMemory(ctx); err != nil {
		log.Printf("agent sleep: reading free RAM: %v\n", err)
	} else {
		free = vm.Available
	}

	plan := agentsleep.Decide(cands, now, s, free)
	l.logCompactSkips(cands, rows, plan, now, s, live)
	lastTurn := map[string]time.Time{} // by tab id
	for _, c := range cands {
		lastTurn[c.TabId] = c.Cache.LastTurn
	}
	for _, cp := range plan.Compact {
		row := rows[cp.TabId]
		if !sendCompact(row.blockId, agentsleep.CompactInstructions, true) {
			log.Printf("agent sleep: %q (block %s) took no compaction over its stream\n", row.Name, row.blockId)
			continue
		}
		pc := pendingCompact{sent: now, turn: lastTurn[cp.TabId]}
		why := "its cache is about to go cold"
		if cp.ThenSleep {
			pc.then, why = agentsleep.SleepAfterLoop, "it sleeps"
		}
		setCompactPending(row.blockId, pc)
		log.Printf("agent sleep: compacting %q (block %s) before %s\n", row.Name, row.blockId, why)
	}

	var slept int
	var freed uint64
	for _, tabId := range plan.Sleep {
		if ctx.Err() != nil {
			break
		}
		row := rows[tabId]
		pc, _ := compactPending(row.blockId, now)
		dropCompactPending(row.blockId)
		rtn, err := l.sleep(ctx, row, pc.force)
		switch {
		case err != nil:
			log.Printf("agent sleep: %q (block %s): %v\n", row.Name, row.blockId, err)
		case len(rtn.Background) > 0:
			// background work started since the check read the transcript: the agent stays up and is looked at
			// again next check
		default:
			slept++
			freed += rtn.FreedBytes
		}
	}
	if slept > 0 {
		l.notify(wshrpc.NotifyCommandData{
			Title:   fmt.Sprintf("Put %s to sleep", plural(slept, "agent", "agents")),
			Message: "freed " + formatFreed(freed),
			Level:   "info",
		})
	}
}

// readTranscriptFacts fills in what only the agent's transcript says. For sleep: whether there is a session to resume,
// and whether background tasks or subagents still run under it. For compaction: the state of its prompt cache.
func (l *sleepLoop) readTranscriptFacts(ctx context.Context, row *agentRow, c *agentsleep.Candidate, sleep, cache bool) {
	tpath, err := agentTranscriptPath(ctx, row)
	if err != nil {
		log.Printf("agent sleep: reading the transcript path of %q: %v\n", row.Name, err)
		return
	}
	if sleep {
		c.SessionKnown = sessionKey(row.Harness, tpath, row.status.SessionID) != ""
		if ownCPUSpins[row.Harness] && tpath != "" {
			if at, ok := transcriptModTime(tpath); ok {
				c.TranscriptQuiet = l.now().Sub(at) >= agentsleep.CPUWindow
			}
		}
		background, subagents := runningWork(tpath)
		c.BackgroundRunning = len(background) > 0
		c.SubagentsRunning = len(subagents) > 0
	}
	if cache && tpath != "" {
		if lines, err := readTranscriptEnd(tpath, cacheTailBytes); err == nil {
			c.Cache = agentsleep.ReadCacheState(lines)
		}
	}
}

func plural(n int, one, many string) string {
	if n == 1 {
		return fmt.Sprintf("%d %s", n, one)
	}
	return fmt.Sprintf("%d %s", n, many)
}

// formatFreed is the RAM a sleep freed as the Consumers panel prints it: whole MB, GB from 1 GiB up.
func formatFreed(bytes uint64) string {
	if bytes < 1<<30 {
		return fmt.Sprintf("%d MB", (bytes+1<<19)>>20)
	}
	return memgate.FormatGB(bytes)
}

// StartAgentSleepLoop starts the sleep check, once a minute for the life of ctx. notify raises the one notice a
// check that slept anything makes, and the notice of a brainstorm's agent slept after its run started.
func StartAgentSleepLoop(ctx context.Context, notify func(wshrpc.NotifyCommandData)) {
	loop := newSleepLoop(notify)
	setRunSleepNotify(notify)
	go func() {
		ticker := time.NewTicker(sleepLoopEvery)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
			// one bad check must not end the loop
			func() {
				defer func() { panichandler.PanicHandler("agentsleep:loop", recover()) }()
				loop.tick(ctx)
			}()
		}
	}()
}
