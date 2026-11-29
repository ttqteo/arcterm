// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// resumeWorld scripts the record, the runs, the roster and the queue a Resume reads, and records what it did.
type resumeWorld struct {
	rec       *wshrpc.CleanSlateData
	replaced  *wshrpc.CleanSlateData
	cleared   bool
	calls     []string
	runs      map[string]*waveobj.Run // run id -> the run now; missing = gone
	rows      []agentRow
	held      bool
	resumeErr map[string]error
	wakeErr   map[string]error
}

func newResumeWorld(t *testing.T, rec *wshrpc.CleanSlateData) *resumeWorld {
	w := &resumeWorld{rec: rec, runs: map[string]*waveobj.Run{}, held: true, resumeErr: map[string]error{}, wakeErr: map[string]error{}}
	swap(t, &cleanSlateLoad, func() (*wshrpc.CleanSlateData, error) { return w.rec, nil })
	swap(t, &cleanSlateReplace, func(d wshrpc.CleanSlateData) error { w.replaced = &d; return nil })
	swap(t, &cleanSlateClear, func() error { w.cleared = true; return nil })
	swap(t, &cleanSlateRunNow, func(_ context.Context, _, id string) (*waveobj.Run, error) { return w.runs[id], nil })
	swap(t, &cleanSlateResumeRun, func(_ context.Context, _, id string) error {
		w.calls = append(w.calls, "resume "+id)
		return w.resumeErr[id]
	})
	swap(t, &cleanSlateRoster, func(context.Context) ([]agentRow, error) { return w.rows, nil })
	swap(t, &cleanSlateWake, func(_ context.Context, row *agentRow) error {
		w.calls = append(w.calls, "wake "+row.TabId)
		return w.wakeErr[row.TabId]
	})
	swap(t, &cleanSlateQueueHeld, func() bool { return w.held })
	swap(t, &cleanSlateReleaseQueue, func() error { w.calls = append(w.calls, "release"); w.held = false; return nil })
	return w
}

func pausedRun(id string) *waveobj.Run {
	return &waveobj.Run{ID: id, Status: jarvis.RunStatus_Paused, Pause: &waveobj.RunPause{By: "manual"}}
}

func TestCleanSlateResumeBringsBackInStopOrderThenReleasesAndEnds(t *testing.T) {
	w := newResumeWorld(t, &wshrpc.CleanSlateData{
		StoppedTs: 7,
		Runs:      []wshrpc.CleanSlateRun{{RunId: "r2"}, {RunId: "r1"}, {RunId: "r-byhand"}, {RunId: "r-gone"}},
		Agents:    []wshrpc.CleanSlateAgent{{TabId: "t3"}, {TabId: "t1"}, {TabId: "t-awake"}, {TabId: "t-closed"}},
		HeldQueue: true,
	})
	w.runs["r1"], w.runs["r2"] = pausedRun("r1"), pausedRun("r2")
	w.runs["r-byhand"] = &waveobj.Run{ID: "r-byhand", Status: jarvis.RunStatus_Executing}
	w.rows = []agentRow{
		slateRow("t1", "b1", "one", "claude", wshrpc.AgentsState_Sleeping, ""),
		slateRow("t3", "b3", "three", "claude", wshrpc.AgentsState_Sleeping, ""),
		slateRow("t-awake", "b4", "awake", "claude", wshrpc.AgentsState_Idle, "idle"),
	}

	got, err := (&WshServer{}).CleanSlateResumeCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"resume r2", "resume r1", "wake t3", "wake t1", "release"}
	if !slices.Equal(w.calls, want) {
		t.Errorf("calls\n got %v\nwant %v (runs then agents, each in stop order, then the queue)", w.calls, want)
	}
	if !w.cleared || w.replaced != nil || got.Kept {
		t.Errorf("cleared %v replaced %+v kept %v: want the Clean Slate ended", w.cleared, w.replaced, got.Kept)
	}
	if len(got.Runs) != 2 || len(got.Agents) != 2 || !got.ReleasedQueue || len(got.Failed) != 0 {
		t.Errorf("got %+v, want 2 runs resumed, 2 agents woken, the queue released", got)
	}
	var skipped []string
	for _, s := range got.Skipped {
		skipped = append(skipped, s.Kind+":"+s.Id)
	}
	if !slices.Equal(skipped, []string{"run:r-byhand", "run:r-gone", "agent:t-awake", "agent:t-closed"}) {
		t.Errorf("skipped %v, want what came back or went by hand", skipped)
	}
}

func TestCleanSlateResumeKeepsOnlyWhatFailedForTheNextResume(t *testing.T) {
	w := newResumeWorld(t, &wshrpc.CleanSlateData{
		StoppedTs: 7,
		Runs:      []wshrpc.CleanSlateRun{{RunId: "r1"}, {RunId: "r-bad", Goal: "Bad run"}},
		Agents:    []wshrpc.CleanSlateAgent{{TabId: "t1"}, {TabId: "t-bad", Name: "bad"}},
		HeldQueue: true,
		Trees:     []wshrpc.CleanSlateTree{{Path: "/w", Changed: 1}},
	})
	w.runs["r1"], w.runs["r-bad"] = pausedRun("r1"), pausedRun("r-bad")
	w.resumeErr["r-bad"] = errors.New("run r-bad: its dag failed to resume")
	w.wakeErr["t-bad"] = errors.New(`agent "bad": the wake timed out`)
	w.rows = []agentRow{
		slateRow("t1", "b1", "one", "claude", wshrpc.AgentsState_Sleeping, ""),
		slateRow("t-bad", "b2", "bad", "claude", wshrpc.AgentsState_Sleeping, ""),
	}

	got, err := (&WshServer{}).CleanSlateResumeCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !got.Kept || w.cleared || w.replaced == nil {
		t.Fatalf("kept %v cleared %v replaced %v: want the Clean Slate kept", got.Kept, w.cleared, w.replaced)
	}
	left := w.replaced
	if len(left.Runs) != 1 || left.Runs[0].RunId != "r-bad" || len(left.Agents) != 1 || left.Agents[0].TabId != "t-bad" {
		t.Errorf("left %+v, want only r-bad and t-bad", left)
	}
	if left.HeldQueue || !got.ReleasedQueue || left.StoppedTs != 7 || len(left.Trees) != 1 {
		t.Errorf("left %+v: want the queue released and no longer the Clean Slate's, its time and trees kept", left)
	}
	if len(got.Failed) != 2 || !strings.Contains(got.Failed[0].Reason, "dag failed") || !strings.Contains(got.Failed[1].Reason, "timed out") ||
		len(left.Failed) != 2 {
		t.Errorf("failed %+v, left.failed %+v: want both, with why", got.Failed, left.Failed)
	}

	// the next Resume finds them fixed and ends it
	w.rec, w.replaced = left, nil
	delete(w.resumeErr, "r-bad")
	delete(w.wakeErr, "t-bad")
	w.calls = nil
	if _, err := (&WshServer{}).CleanSlateResumeCommand(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(w.calls, []string{"resume r-bad", "wake t-bad"}) || !w.cleared {
		t.Errorf("second resume calls %v cleared %v, want only what was left, then the end", w.calls, w.cleared)
	}
}

func TestCleanSlateResumeLeavesAQueueTheCleanSlateDidNotHoldAndRefusesWithNone(t *testing.T) {
	w := newResumeWorld(t, &wshrpc.CleanSlateData{Agents: []wshrpc.CleanSlateAgent{{TabId: "t1"}}})
	w.rows = []agentRow{slateRow("t1", "b1", "one", "claude", wshrpc.AgentsState_Sleeping, "")}
	got, err := (&WshServer{}).CleanSlateResumeCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(w.calls, "release") || got.ReleasedQueue {
		t.Errorf("calls %v: a hold the Clean Slate found already there is the person's, and stays", w.calls)
	}

	// it held the queue, and the person released it by hand since
	w = newResumeWorld(t, &wshrpc.CleanSlateData{HeldQueue: true})
	w.held = false
	got, err = (&WshServer{}).CleanSlateResumeCommand(context.Background())
	if err != nil || slices.Contains(w.calls, "release") || len(got.Skipped) != 1 || !w.cleared {
		t.Errorf("released by hand: got %+v, %v, calls %v; want it skipped and the Clean Slate ended", got, err, w.calls)
	}

	w = newResumeWorld(t, nil)
	if _, err := (&WshServer{}).CleanSlateResumeCommand(context.Background()); err == nil || !strings.Contains(err.Error(), "no Clean Slate") {
		t.Errorf("no record: err %v, want it refused", err)
	}
}
