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

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/runpause"
	"github.com/wavetermdev/waveterm/pkg/services"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// slateWorld scripts every side effect of a Clean Slate and records, in order, what it did.
type slateWorld struct {
	calls    []string
	held     bool
	runs     []*waveobj.Run
	rows     []agentRow
	working  map[string]int // block id -> status reads that still say working after its Esc
	pauseErr map[string]error
	sleepErr map[string]error
	trees    map[string]gitinfo.Worktree // dir -> the checkout holding it
}

func newSlateWorld(t *testing.T) *slateWorld {
	w := &slateWorld{working: map[string]int{}, pauseErr: map[string]error{}, sleepErr: map[string]error{}, trees: map[string]gitinfo.Worktree{}}
	swap(t, &cleanSlateQueueHeld, func() bool { return w.held })
	swap(t, &cleanSlateHoldQueue, func() error { w.calls = append(w.calls, "hold"); w.held = true; return nil })
	swap(t, &cleanSlateLiveRuns, func(context.Context) ([]*waveobj.Run, error) { return w.runs, nil })
	swap(t, &cleanSlatePauseRun, func(_ context.Context, _, id string) error {
		w.calls = append(w.calls, "pause "+id)
		return w.pauseErr[id]
	})
	swap(t, &cleanSlateKeepPaused, func(_ context.Context, _, id string) (string, error) {
		w.calls = append(w.calls, "keep "+id)
		for _, r := range w.runs {
			if r.ID == id && r.Pause.By != runpause.By_Manual {
				return r.Pause.By, nil
			}
		}
		return "", nil
	})
	swap(t, &cleanSlateTreeRunIDs, func(_ context.Context, _, id string) ([]string, error) { return []string{id}, nil })
	swap(t, &cleanSlateRunHeld, func(context.Context, string, string) uint64 { return 100 })
	swap(t, &cleanSlateRunTrees, func(context.Context, string, []string) []string { return nil })
	swap(t, &cleanSlateRoster, func(context.Context) ([]agentRow, error) { return w.rows, nil })
	swap(t, &cleanSlateIsService, func(_ context.Context, blockId string) bool { return blockId == "b-service" })
	swap(t, &cleanSlateEsc, func(blockId string) error { w.calls = append(w.calls, "esc "+blockId); return nil })
	swap(t, &latestStatus, func(blockId, _ string) baseds.AgentStatusData {
		if w.working[blockId] > 0 {
			w.working[blockId]--
			return baseds.AgentStatusData{State: baseds.AgentState_Working}
		}
		return baseds.AgentStatusData{State: baseds.AgentState_Idle}
	})
	swap(t, &cleanSlateEscPoll, time.Millisecond)
	swap(t, &cleanSlateBackground, func(_ context.Context, row *agentRow) []string {
		if row.blockId == "b-work" {
			return []string{"npm run watch"}
		}
		return nil
	})
	swap(t, &cleanSlateSleep, func(_ context.Context, row *agentRow, force bool) (*wshrpc.CommandAgentsSleepRtnData, error) {
		if !force {
			t.Errorf("sleep of %s not forced", row.Name)
		}
		// a working agent sleeps only once its turn has ended, or the wait for it ran out
		if w.working[row.blockId] > 0 {
			t.Errorf("%s slept while its status still said working", row.Name)
		}
		w.calls = append(w.calls, "sleep "+row.blockId)
		if err := w.sleepErr[row.blockId]; err != nil {
			return nil, err
		}
		return &wshrpc.CommandAgentsSleepRtnData{FreedBytes: 10}, nil
	})
	swap(t, &cleanSlateCheckout, func(_ context.Context, dir string) (gitinfo.Worktree, error) {
		wt, ok := w.trees[dir]
		if !ok {
			return gitinfo.Worktree{}, errors.New("not a git repository")
		}
		return wt, nil
	})
	swap(t, &cleanSlateJobs, func() []jobqueue.Job {
		return []jobqueue.Job{
			{Id: "j1", Request: jobqueue.Request{Name: "go test"}, Running: true},
			{Id: "j2", Request: jobqueue.Request{Name: "vitest"}},
			{Id: "j3", Request: jobqueue.Request{Name: "tsc"}},
		}
	})
	swap(t, &cleanSlateServices, func() []wshrpc.ServiceStatus {
		return []wshrpc.ServiceStatus{{Id: "s1", Name: "vite", State: services.StateRunning}, {Id: "s2", Name: "db", State: services.StateSleeping}}
	})
	return w
}

func slateRow(tab, block, name, harness, state string, status string) agentRow {
	return agentRow{
		AgentInfo: wshrpc.AgentInfo{TabId: tab, Name: name, Harness: harness, State: state, Cwd: "/w/" + name},
		blockId:   block,
		status:    baseds.AgentStatusData{State: status},
	}
}

func itemNames(items []wshrpc.CleanSlateItem) []string {
	var out []string
	for _, it := range items {
		out = append(out, it.Kind+":"+it.Name)
	}
	return out
}

func TestCleanSlateStopHoldsTheQueueThenPausesRunsThenSleepsAgents(t *testing.T) {
	w := newSlateWorld(t)
	w.runs = []*waveobj.Run{
		{ID: "r-exec", ChannelOID: "c", Goal: "Ship the thing\nmore detail", Status: jarvis.RunStatus_Executing},
		{ID: "r-auto", ChannelOID: "c", Goal: "Auto paused", Status: jarvis.RunStatus_Paused, Pause: &waveobj.RunPause{By: runpause.By_Auto}},
		{ID: "r-mine", ChannelOID: "c", Goal: "Person paused", Status: jarvis.RunStatus_Paused, Pause: &waveobj.RunPause{By: runpause.By_Manual}},
		{ID: "r-child", ChannelOID: "c", Goal: "child", Status: jarvis.RunStatus_Executing, ParentLeadORef: "tab:lead"},
		{ID: "r-merge", ChannelOID: "c", Goal: "Merging", Status: jarvis.RunStatus_Executing},
	}
	w.pauseErr["r-merge"] = errors.New("run r-merge is landing")
	w.rows = []agentRow{
		slateRow("t1", "b-work", "worker", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working),
		slateRow("t2", "b-ask", "asker", "claude", wshrpc.AgentsState_Asking, baseds.AgentState_Asking),
		slateRow("t3", "b-perm", "permission", "pi", wshrpc.AgentsState_Working, baseds.AgentState_Waiting),
		slateRow("t4", "b-idle", "idler", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t5", "b-sleep", "sleeper", "claude", wshrpc.AgentsState_Sleeping, ""),
		slateRow("t6", "b-me", "caller", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working),
		slateRow("t7", "b-codex", "codex one", "codex", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t8", "b-run", "run worker", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t9", "b-service", "vite", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t10", "b-fail", "no session", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
	}
	w.rows[7].RunId = "r-done"
	w.working["b-work"] = 3
	w.sleepErr["b-fail"] = errors.New(`agent "no session" has no session to resume yet; it cannot sleep`)

	got := cleanSlateStop(context.Background(), "block:b-me", time.UnixMilli(5000))

	want := []string{"hold", "pause r-exec", "keep r-auto", "keep r-mine", "pause r-merge", "esc b-work",
		"sleep b-work", "sleep b-ask", "sleep b-perm", "sleep b-idle", "sleep b-fail"}
	if !slices.Equal(w.calls, want) {
		t.Errorf("calls\n got %v\nwant %v", w.calls, want)
	}
	if !got.HeldQueue || got.StoppedTs != 5000 || got.QueuedJobs != 2 {
		t.Errorf("heldqueue %v stoppedts %d queuedjobs %d, want held, 5000, 2", got.HeldQueue, got.StoppedTs, got.QueuedJobs)
	}
	if len(got.Runs) != 2 || got.Runs[0].RunId != "r-exec" || got.Runs[0].Goal != "Ship the thing" || got.Runs[0].WasPausedBy != "" ||
		got.Runs[1].RunId != "r-auto" || got.Runs[1].WasPausedBy != runpause.By_Auto || got.Runs[0].HeldBytes != 100 {
		t.Errorf("runs %+v, want r-exec paused and r-auto kept paused (was auto)", got.Runs)
	}
	var slept []string
	for _, a := range got.Agents {
		slept = append(slept, a.Name)
	}
	if !slices.Equal(slept, []string{"worker", "asker", "permission", "idler"}) {
		t.Fatalf("slept %v, want worker asker permission idler in roster order", slept)
	}
	if a := got.Agents[0]; !a.Interrupted || a.Asking || a.FreedBytes != 10 || !slices.Equal(a.Background, []string{"npm run watch"}) {
		t.Errorf("worker %+v, want interrupted, not asking, freed 10, its background work listed", a)
	}
	if !got.Agents[1].Asking || got.Agents[1].Interrupted || !got.Agents[2].Asking || got.Agents[2].Interrupted {
		t.Errorf("asker %+v permission %+v: want both slept asking, with no Esc", got.Agents[1], got.Agents[2])
	}
	wantLeft := []string{"agent:caller", "job:go test", "service:vite"}
	if !slices.Equal(itemNames(got.Left), wantLeft) {
		t.Errorf("left %v, want %v", itemNames(got.Left), wantLeft)
	}
	wantFailed := []string{"run:Merging", "agent:codex one", "agent:run worker", "agent:no session"}
	if !slices.Equal(itemNames(got.Failed), wantFailed) {
		t.Errorf("failed %v, want %v", itemNames(got.Failed), wantFailed)
	}
	for _, f := range got.Failed {
		if f.Reason == "" {
			t.Errorf("failed %s:%s carries no reason", f.Kind, f.Name)
		}
	}
	if !strings.Contains(got.Failed[0].Reason, "landing") || !strings.Contains(got.Failed[1].Reason, "cannot resume") {
		t.Errorf("failed reasons %+v: want the pause's and the harness's", got.Failed)
	}
}

func TestCleanSlateStopLeavesAHeldQueueAloneAndSleepsWhenEscIsNotHeard(t *testing.T) {
	w := newSlateWorld(t)
	w.held = true
	w.rows = []agentRow{slateRow("t1", "b-stuck", "stuck", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working)}
	swap(t, &cleanSlateEscWait, 20*time.Millisecond)
	// the turn never reports its end: the sleep goes ahead once the wait runs out
	w.working["b-stuck"] = 1 << 30
	swap(t, &cleanSlateSleep, func(_ context.Context, row *agentRow, _ bool) (*wshrpc.CommandAgentsSleepRtnData, error) {
		w.calls = append(w.calls, "sleep "+row.blockId)
		return &wshrpc.CommandAgentsSleepRtnData{}, nil
	})

	got := cleanSlateStop(context.Background(), "", time.Now())

	if got.HeldQueue || slices.Contains(w.calls, "hold") {
		t.Errorf("a queue already held: heldqueue %v calls %v; want it left alone and not counted as the Clean Slate's", got.HeldQueue, w.calls)
	}
	if !slices.Equal(w.calls, []string{"esc b-stuck", "sleep b-stuck"}) || len(got.Agents) != 1 || !got.Agents[0].Interrupted {
		t.Errorf("calls %v agents %+v, want Esc then a sleep once the wait ran out", w.calls, got.Agents)
	}
}

func TestCleanSlateStopReportsEachDirtyCheckoutOnceWithItsOwners(t *testing.T) {
	w := newSlateWorld(t)
	w.held = true
	w.runs = []*waveobj.Run{{ID: "r1", ChannelOID: "c", Goal: "Lane work", Status: jarvis.RunStatus_Executing, ProjectPath: "/repo", LandPath: "/repo/.wt/r1"}}
	swap(t, &cleanSlateRunTrees, func(_ context.Context, project string, ids []string) []string {
		if project == "/repo" && slices.Contains(ids, "r1") {
			return []string{"/repo/.wt/r1-t1"}
		}
		return nil
	})
	w.rows = []agentRow{
		slateRow("t1", "b1", "alpha", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t2", "b2", "beta", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t3", "b3", "gamma", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
	}
	// alpha and beta work in two folders of one checkout; gamma's is clean; the run's land tree is dirty, its lane's
	// tree cannot be read
	w.trees["/w/alpha"] = gitinfo.Worktree{Path: "/w", Branch: "main", Changed: 3}
	w.trees["/w/beta"] = gitinfo.Worktree{Path: "/w", Branch: "main", Changed: 3}
	w.trees["/w/gamma"] = gitinfo.Worktree{Path: "/g", Branch: "main"}
	w.trees["/repo/.wt/r1"] = gitinfo.Worktree{Path: "/repo/.wt/r1", Branch: "wave/r1", Changed: 1}
	w.trees["/repo/.wt/r1-t1"] = gitinfo.Worktree{Path: "/repo/.wt/r1-t1", Error: "git status: index locked"}

	got := cleanSlateStop(context.Background(), "", time.Now())

	if len(got.Trees) != 2 {
		t.Fatalf("trees %+v, want the run's land tree and alpha and beta's checkout", got.Trees)
	}
	if tr := got.Trees[0]; tr.Path != "/repo/.wt/r1" || tr.Branch != "wave/r1" || tr.Changed != 1 || !slices.Equal(tr.Owners, []string{"Lane work"}) {
		t.Errorf("run tree %+v", tr)
	}
	if tr := got.Trees[1]; tr.Path != "/w" || tr.Changed != 3 || !slices.Equal(tr.Owners, []string{"alpha", "beta"}) {
		t.Errorf("agents' tree %+v, want /w once with alpha and beta", tr)
	}
	if !slices.Equal(itemNames(got.Failed), []string{"tree:/repo/.wt/r1-t1"}) {
		t.Errorf("failed %v, want the unreadable lane tree", itemNames(got.Failed))
	}
}

func TestCleanSlatePreviewCountsWhatTheStopWouldStopAndStopsNothing(t *testing.T) {
	w := newSlateWorld(t)
	w.runs = []*waveobj.Run{
		{ID: "r-exec", ChannelOID: "c", Status: jarvis.RunStatus_Executing},
		{ID: "r-auto", ChannelOID: "c", Status: jarvis.RunStatus_Paused, Pause: &waveobj.RunPause{By: runpause.By_Auto}},
		{ID: "r-mine", ChannelOID: "c", Status: jarvis.RunStatus_Paused, Pause: &waveobj.RunPause{By: runpause.By_Manual}},
		{ID: "r-child", ChannelOID: "c", Status: jarvis.RunStatus_Executing, ParentLeadORef: "tab:lead"},
	}
	w.rows = []agentRow{
		slateRow("t1", "b-work", "worker", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working),
		slateRow("t2", "b-ask", "asker", "claude", wshrpc.AgentsState_Asking, baseds.AgentState_Asking),
		slateRow("t3", "b-idle", "idler", "pi", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t4", "b-sleep", "sleeper", "claude", wshrpc.AgentsState_Sleeping, ""),
		slateRow("t5", "b-me", "caller", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working),
		slateRow("t6", "b-codex", "codex", "codex", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
		slateRow("t7", "b-run", "run worker", "claude", wshrpc.AgentsState_Working, baseds.AgentState_Working),
		slateRow("t8", "b-service", "vite", "claude", wshrpc.AgentsState_Idle, baseds.AgentState_Idle),
	}
	w.rows[6].RunId = "r-exec"

	got := cleanSlatePreview(context.Background(), "block:b-me")

	want := wshrpc.CleanSlatePreviewData{Runs: 2, Agents: 3, Asking: 1, Working: 1}
	if *got != want {
		t.Errorf("preview %+v, want %+v", *got, want)
	}
	if len(w.calls) != 0 {
		t.Errorf("a preview stopped something: %v", w.calls)
	}
}
