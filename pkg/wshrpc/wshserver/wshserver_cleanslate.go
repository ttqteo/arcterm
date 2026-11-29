// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/cleanslate"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runpause"
	"github.com/wavetermdev/waveterm/pkg/runqueue"
	"github.com/wavetermdev/waveterm/pkg/services"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Clean Slate: the one switch that stops every agent. In order: the heavy-job queue is held, so nothing queued starts
// while the rest stops; every active top-level run is paused by the person (never cancelled), and a run Arc had paused
// is kept paused for the person; every agent outside a run is put to sleep, a working turn cancelled with Esc first and
// one waiting on the person slept with its question kept, without Esc. Services keep running. What it stopped is kept
// (pkg/cleanslate) for one Resume, with the report: what stopped, the trees left with uncommitted files, and what is
// left running or failed to stop.

// the side effects, as vars so tests script them without a store, a queue, a controller or git
var (
	cleanSlateRoster = func(ctx context.Context) ([]agentRow, error) {
		facts, err := loadAgentRosterFacts(ctx)
		if err != nil {
			return nil, err
		}
		return buildAgentRoster(facts), nil
	}
	// cleanSlateLiveRuns is every run that has not ended, a paused one's included (the regulator's list)
	cleanSlateLiveRuns = func(ctx context.Context) ([]*waveobj.Run, error) {
		return wstore.GetRunsByStatus(ctx, jarvis.RunStatus_Planning, jarvis.RunStatus_AwaitingReview, jarvis.RunStatus_Executing,
			jarvis.RunStatus_Blocked, jarvis.RunStatus_Paused)
	}
	cleanSlatePauseRun = func(ctx context.Context, channelId, runId string) error {
		return runpause.Pause(ctx, channelId, runId, runpause.By_Manual)
	}
	cleanSlateKeepPaused = runpause.KeepPaused
	cleanSlateTreeRunIDs = runpause.TreeRunIDs
	// cleanSlateRunHeld is the RAM a paused run's pause recorded it held
	cleanSlateRunHeld = func(ctx context.Context, channelId, runId string) uint64 {
		r, err := wstore.GetRun(ctx, channelId, runId)
		if err != nil || r == nil || r.Pause == nil {
			return 0
		}
		return r.Pause.HeldBytes
	}
	cleanSlateQueueHeld = func() bool { return wconfig.GetWatcher().GetFullConfig().Settings.JobsHold }
	cleanSlateHoldQueue = func() error {
		return wconfig.SetBaseConfigValue(waveobj.MetaMapType{wconfig.ConfigKey_JobsHold: true})
	}
	cleanSlateJobs = func() []jobqueue.Job {
		if jobqueue.Default == nil {
			return nil
		}
		return jobqueue.Default.Snapshot().Jobs
	}
	cleanSlateServices = func() []wshrpc.ServiceStatus {
		if sup := services.Current(); sup != nil {
			return sup.Status()
		}
		return nil
	}
	// cleanSlateEsc cancels a working turn: Esc typed into the agent's terminal, as the composer's Stop does
	cleanSlateEsc = func(blockId string) error {
		return blockcontroller.SendInput(blockId, &blockcontroller.BlockInputUnion{InputData: []byte{0x1b}})
	}
	cleanSlateSleep = sleepAgent
	// cleanSlateBackground is the background work a sleep will end, read before it does
	cleanSlateBackground = func(ctx context.Context, row *agentRow) []string {
		tpath, err := agentTranscriptPath(ctx, row)
		if err != nil || tpath == "" {
			return nil
		}
		return backgroundWork(tpath)
	}
	cleanSlateIsService = func(ctx context.Context, blockId string) bool {
		meta, err := readBlockMeta(ctx, blockId)
		return err == nil && meta.GetBool(waveobj.MetaKey_ToolService, false)
	}
	cleanSlateCheckout = gitinfo.CheckoutChanges
	// cleanSlateRunTrees is the engine's worktrees of the runs ids in the repo at projectPath
	cleanSlateRunTrees = func(ctx context.Context, projectPath string, ids []string) []string {
		wts, err := gitinfo.ListWorktrees(ctx, projectPath)
		if err != nil {
			return nil
		}
		var out []string
		for _, wt := range wts {
			if id, ok := orchestrate.RunOfWorktree(wt.Path); ok && slices.Contains(ids, id) {
				out = append(out, wt.Path)
			}
		}
		return out
	}
	cleanSlateRecord = cleanslate.Record
)

// how long a Clean Slate waits for the agents it sent Esc to to leave their turn, and how often it looks; the sleep
// goes ahead either way (forced: a turn that did not stop ends with its process). Vars so tests shorten them.
var (
	cleanSlateEscWait = 8 * time.Second
	cleanSlateEscPoll = 250 * time.Millisecond
)

// cleanSlateMu keeps a stop and a Resume (or two of either) from running at once: a stop during a Resume would sleep
// what the Resume just woke and record it in a file the Resume is about to clear.
var cleanSlateMu sync.Mutex

func (ws *WshServer) CleanSlateStopCommand(ctx context.Context, data wshrpc.CommandCleanSlateStopData) (*wshrpc.CleanSlateData, error) {
	// a stop cut off when its caller stops waiting would leave runs paused and agents asleep with no record to resume
	// them from: it finishes, and records, whatever the caller does
	ctx = context.WithoutCancel(ctx)
	cleanSlateMu.Lock()
	defer cleanSlateMu.Unlock()
	stop := cleanSlateStop(ctx, data.CallerORef, time.Now())
	rec, err := cleanSlateRecord(stop)
	if err != nil {
		return nil, fmt.Errorf("clean slate: everything was stopped, but keeping the record for Resume failed: %w", err)
	}
	return rec, nil
}

func (ws *WshServer) CleanSlateGetCommand(ctx context.Context) (*wshrpc.CleanSlateData, error) {
	return cleanslate.Load()
}

func (ws *WshServer) CleanSlatePreviewCommand(ctx context.Context, data wshrpc.CommandCleanSlateStopData) (*wshrpc.CleanSlatePreviewData, error) {
	out := cleanSlatePreview(ctx, data.CallerORef)
	if rec, err := cleanSlateLoad(); err == nil && rec != nil {
		out.InForce = true
	}
	return out, nil
}

// cleanSlatePreview counts what a stop would stop now, without stopping anything: the runs it would pause (or keep
// paused for the person), and the agents outside a run cleanSlatePick would put to sleep. An agent working for a run is
// left out: the run's pause ends it. A list that cannot be read counts as nothing; the stop reports it.
func cleanSlatePreview(ctx context.Context, callerORef string) *wshrpc.CleanSlatePreviewData {
	out := &wshrpc.CleanSlatePreviewData{}
	if runs, err := cleanSlateLiveRuns(ctx); err == nil {
		for _, r := range runs {
			if r == nil || !runqueue.TopLevel(r) {
				continue
			}
			if r.Status != jarvis.RunStatus_Paused || (r.Pause != nil && r.Pause.By != runpause.By_Manual) {
				out.Runs++
			}
		}
	}
	rows, err := cleanSlateRoster(ctx)
	if err != nil {
		return out
	}
	callerBlock := callerBlockOf(callerORef)
	for i := range rows {
		row := &rows[i]
		if row.RunId != "" {
			continue
		}
		if pick, _ := cleanSlatePick(ctx, row, callerBlock); pick != pickSleep {
			continue
		}
		out.Agents++
		switch {
		case awaitsPerson(row):
			out.Asking++
		case row.State == wshrpc.AgentsState_Working || row.status.State == baseds.AgentState_Working:
			out.Working++
		}
	}
	return out
}

// cleanSlateStop stops everything and says what it did. It never gives up part way: each run or agent that cannot be
// stopped is reported in Failed and the rest go on.
func cleanSlateStop(ctx context.Context, callerORef string, now time.Time) wshrpc.CleanSlateData {
	out := wshrpc.CleanSlateData{StoppedTs: now.UnixMilli()}
	trees := treeOwners{}

	// the queue first: a job queued now would start while the agents that queued it are stopping
	if !cleanSlateQueueHeld() {
		if err := cleanSlateHoldQueue(); err != nil {
			out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "job", Name: "the heavy-job queue", Reason: "holding it: " + err.Error()})
		} else {
			out.HeldQueue = true
		}
	}

	cleanSlateRuns(ctx, &out, trees)
	cleanSlateAgents(ctx, &out, trees, callerORef)

	out.Trees = trees.dirty(ctx, &out)
	for _, j := range cleanSlateJobs() {
		if j.Running {
			out.Left = append(out.Left, wshrpc.CleanSlateItem{Kind: "job", Id: j.Id, Name: j.Name, Reason: "already running; it finishes"})
		} else {
			out.QueuedJobs++
		}
	}
	for _, s := range cleanSlateServices() {
		switch s.State {
		case services.StateStarting, services.StateRunning, services.StateNoPage, services.StateRetrying:
			out.Left = append(out.Left, wshrpc.CleanSlateItem{Kind: "service", Id: s.Id, Name: s.Name, Reason: "services keep running"})
		}
	}
	log.Printf("clean slate: paused %d runs, slept %d agents, %d failed, queue held %v\n", len(out.Runs), len(out.Agents), len(out.Failed), out.HeldQueue)
	return out
}

// cleanSlateRuns pauses every active top-level run by the person, and keeps paused for the person a run Arc paused. A
// run the person paused before is theirs already and not the Clean Slate's to resume, so it is not listed.
func cleanSlateRuns(ctx context.Context, out *wshrpc.CleanSlateData, trees treeOwners) {
	runs, err := cleanSlateLiveRuns(ctx)
	if err != nil {
		out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "run", Name: "the runs", Reason: "listing them: " + err.Error()})
		return
	}
	for _, r := range runs {
		if r == nil || !runqueue.TopLevel(r) {
			continue
		}
		entry := wshrpc.CleanSlateRun{ChannelId: r.ChannelOID, RunId: r.ID, Goal: runGoalLine(r.Goal)}
		if r.Status == jarvis.RunStatus_Paused {
			was, err := cleanSlateKeepPaused(ctx, r.ChannelOID, r.ID)
			if err != nil {
				out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "run", Id: r.ID, Name: entry.Goal, Reason: err.Error()})
				continue
			}
			if was == "" {
				continue
			}
			entry.WasPausedBy = was
		} else if err := cleanSlatePauseRun(ctx, r.ChannelOID, r.ID); err != nil {
			out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "run", Id: r.ID, Name: entry.Goal, Reason: err.Error()})
			continue
		}
		entry.HeldBytes = cleanSlateRunHeld(ctx, r.ChannelOID, r.ID)
		out.Runs = append(out.Runs, entry)
		trees.add(r.LandPath, entry.Goal)
		if r.LandPath == "" {
			trees.add(r.ProjectPath, entry.Goal)
		}
		if r.ProjectPath != "" {
			ids, err := cleanSlateTreeRunIDs(ctx, r.ChannelOID, r.ID)
			if err != nil {
				ids = []string{r.ID}
			}
			for _, p := range cleanSlateRunTrees(ctx, r.ProjectPath, ids) {
				trees.add(p, entry.Goal)
			}
		}
	}
}

// runGoalLine is a run's goal as the report names it: its first line, cut to a line's length.
func runGoalLine(goal string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(goal), "\n")
	if r := []rune(line); len(r) > 80 {
		return string(r[:79]) + "…"
	}
	return line
}

// cleanSlateAgents sleeps every agent outside a run, in roster order: each working one gets Esc first and a moment to
// leave its turn; one waiting on the person gets no Esc (it would dismiss the question) and sleeps with its question
// kept. The agent that asked for the Clean Slate stays awake: it is waiting on this call.
func cleanSlateAgents(ctx context.Context, out *wshrpc.CleanSlateData, trees treeOwners, callerORef string) {
	rows, err := cleanSlateRoster(ctx)
	if err != nil {
		out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "agent", Name: "the agents", Reason: "listing them: " + err.Error()})
		return
	}
	callerBlock := callerBlockOf(callerORef)
	var toSleep []*agentRow
	interrupted := map[string]bool{}
	for i := range rows {
		row := &rows[i]
		switch pick, reason := cleanSlatePick(ctx, row, callerBlock); pick {
		case pickSkip:
			continue
		case pickCaller:
			out.Left = append(out.Left, wshrpc.CleanSlateItem{Kind: "agent", Id: row.TabId, Name: row.Name, Reason: reason})
			continue
		case pickFail:
			out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "agent", Id: row.TabId, Name: row.Name, Reason: reason})
			continue
		}
		if !awaitsPerson(row) && (row.State == wshrpc.AgentsState_Working || row.status.State == baseds.AgentState_Working) {
			if err := cleanSlateEsc(row.blockId); err != nil {
				log.Printf("clean slate: Esc to %q (block %s): %v\n", row.Name, row.blockId, err)
			} else {
				interrupted[row.blockId] = true
			}
		}
		toSleep = append(toSleep, row)
	}
	awaitTurnsEnd(toSleep, interrupted)
	for _, row := range toSleep {
		asking := awaitsPerson(row)
		background := cleanSlateBackground(ctx, row)
		rtn, err := cleanSlateSleep(ctx, row, true)
		if err != nil {
			out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "agent", Id: row.TabId, Name: row.Name, Reason: err.Error()})
			continue
		}
		a := wshrpc.CleanSlateAgent{
			TabId: row.TabId, BlockId: row.blockId, Name: row.Name, Harness: row.Harness, Project: row.Project,
			Asking: asking, Interrupted: interrupted[row.blockId], Background: background,
		}
		if rtn != nil {
			a.FreedBytes = rtn.FreedBytes
		}
		out.Agents = append(out.Agents, a)
		dir := row.Cwd
		if dir == "" {
			dir = row.ProjectPath
		}
		trees.add(dir, row.Name)
	}
}

// callerBlockOf is the block id in a block oref, "" for anything else.
func callerBlockOf(oref string) string {
	id, ok := strings.CutPrefix(oref, waveobj.OType_Block+":")
	if !ok {
		return ""
	}
	return id
}

// What a Clean Slate does with one roster row: sleep it, leave it out without a word, keep it awake as the caller, or
// report it as one it cannot stop.
const (
	pickSleep = iota
	pickSkip
	pickCaller
	pickFail
)

// cleanSlatePick is what a Clean Slate does with row, and the reason it reports for the caller and a failure. The stop
// and its preview (the confirm's counts) both decide through it, so the confirm counts what the stop will do.
func cleanSlatePick(ctx context.Context, row *agentRow, callerBlock string) (int, string) {
	switch {
	case row.State == wshrpc.AgentsState_Sleeping:
		return pickSkip, ""
	case callerBlock != "" && row.blockId == callerBlock:
		return pickCaller, "it asked for the Clean Slate"
	case cleanSlateIsService(ctx, row.blockId):
		return pickSkip, "" // a service's block: services keep running, and the report lists them
	case row.RunId != "":
		// the runs are paused first, which ends their agents: one still here works for a run that is not active
		return pickFail, fmt.Sprintf("works for run %s, which the engine owns", row.RunId)
	case !agentsleep.Harnesses[row.Harness]:
		return pickFail, fmt.Sprintf("runs %s, which cannot resume a conversation, so it cannot sleep", row.Harness)
	}
	return pickSleep, ""
}

// awaitTurnsEnd waits, up to cleanSlateEscWait in all, for each agent sent Esc to report it left its turn.
func awaitTurnsEnd(rows []*agentRow, interrupted map[string]bool) {
	if len(interrupted) == 0 {
		return
	}
	deadline := time.Now().Add(cleanSlateEscWait)
	for {
		working := 0
		for _, row := range rows {
			if interrupted[row.blockId] && latestStatus(row.blockId, row.TabId).State == baseds.AgentState_Working {
				working++
			}
		}
		if working == 0 || !time.Now().Before(deadline) {
			return
		}
		time.Sleep(cleanSlateEscPoll)
	}
}

// treeOwners is the directories stopped agents and runs worked in, each with who worked there.
type treeOwners map[string][]string

func (t treeOwners) add(dir, owner string) {
	if dir == "" {
		return
	}
	if !slices.Contains(t[dir], owner) {
		t[dir] = append(t[dir], owner)
	}
}

// dirty is the checkouts holding those directories that have uncommitted files, each once (two directories in one
// checkout merge their owners), in path order. A checkout that cannot be read is reported in out.Failed; a directory
// in no checkout is skipped.
func (t treeOwners) dirty(ctx context.Context, out *wshrpc.CleanSlateData) []wshrpc.CleanSlateTree {
	byPath := map[string]*wshrpc.CleanSlateTree{}
	unreadable := map[string]bool{}
	dirs := make([]string, 0, len(t))
	for dir := range t {
		dirs = append(dirs, dir)
	}
	slices.Sort(dirs)
	for _, dir := range dirs {
		wt, err := cleanSlateCheckout(ctx, dir)
		if err != nil {
			continue
		}
		key := strings.ToLower(wt.Path)
		if wt.Error != "" {
			if unreadable[key] {
				continue
			}
			unreadable[key] = true
			out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: "tree", Id: wt.Path, Name: wt.Path, Reason: "reading its uncommitted files: " + wt.Error})
			continue
		}
		if wt.Changed == 0 {
			continue
		}
		cur, ok := byPath[key]
		if !ok {
			cur = &wshrpc.CleanSlateTree{Path: wt.Path, Branch: wt.Branch, Changed: wt.Changed}
			byPath[key] = cur
		}
		for _, o := range t[dir] {
			if !slices.Contains(cur.Owners, o) {
				cur.Owners = append(cur.Owners, o)
			}
		}
	}
	var res []wshrpc.CleanSlateTree
	for _, tr := range byPath {
		res = append(res, *tr)
	}
	slices.SortFunc(res, func(a, b wshrpc.CleanSlateTree) int { return strings.Compare(a.Path, b.Path) })
	return res
}
