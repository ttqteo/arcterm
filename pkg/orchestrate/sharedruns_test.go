// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// seedSharedRunsChannel is a channel holding runs in createdts order, each with enough fields that a write into one
// shows against a fresh read of its row.
func seedSharedRunsChannel(t *testing.T, name string, runs []waveobj.Run) *waveobj.Channel {
	t.Helper()
	ctx := context.Background()
	ch, err := wstore.CreateChannel(ctx, name, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for i, r := range runs {
		r.CreatedTs = int64(i + 1)
		r.Goal = "goal of " + r.ID
		r.Report = "report of " + r.ID
		r.Evidence = &waveobj.RunEvidence{Summary: "summary of " + r.ID}
		if err := wstore.AppendRun(ctx, ch.OID, r); err != nil {
			t.Fatal(err)
		}
	}
	return ch
}

// requireSharedRunsUnchanged checks the runs GetChannelRunsShared holds for the channel against a fresh decode of their
// rows, and returns them by id: a caller that wrote into a run it was handed would show here.
func requireSharedRunsUnchanged(t *testing.T, channelID string) map[string]*waveobj.Run {
	t.Helper()
	ctx := context.Background()
	shared, err := wstore.GetChannelRunsShared(ctx, channelID)
	if err != nil {
		t.Fatal(err)
	}
	fresh, err := wstore.GetChannelRuns(ctx, channelID)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(shared, fresh) {
		t.Fatalf("a shared run differs from its row after the call:\nshared %+v\nfresh  %+v", shared, fresh)
	}
	byID := map[string]*waveobj.Run{}
	for _, r := range shared {
		byID[r.ID] = r
	}
	return byID
}

// The tree-holder reap reads every run of the channel once per task tree of a cancel, so it takes the shared list:
// the runs it stops are the objects the store already holds, and it writes into none of them.
func TestReapTreeHoldersLeavesSharedRunsUnmodified(t *testing.T) {
	ctx := context.Background()
	projectDir := realTempDir(t)
	tree := filepath.Join(projectDir, "tree")
	otherTree := filepath.Join(projectDir, "other-tree")
	g, err := NewTaskGroup("run-1", "", "shared reap", 1, false, []waveobj.TaskNode{{ID: "t-1", Label: "one"}}, time.Now().UnixMilli(), nil)
	if err != nil {
		t.Fatal(err)
	}
	ch := seedSharedRunsChannel(t, "shared-reap", []waveobj.Run{
		{ID: "shared-reap-holder", DagORef: g.OID, ProjectPath: tree},
		{ID: "shared-reap-nested", DagORef: g.OID, ProjectPath: filepath.Join(tree, "frontend")},
		{ID: "shared-reap-elsewhere", DagORef: g.OID, ProjectPath: otherTree},
		{ID: "shared-reap-other-dag", DagORef: "some-other-dag", ProjectPath: tree},
	})
	g.ChannelId = ch.OID

	var stopped []*waveobj.Run
	oldStop, oldTab := stopRunWorkers, stopWorkerTab
	stopRunWorkers = func(_ context.Context, run *waveobj.Run) error {
		stopped = append(stopped, run)
		return nil
	}
	stopWorkerTab = func(context.Context, string) error { return nil }
	restoreAfterStages(t, func() { stopRunWorkers, stopWorkerTab = oldStop, oldTab })

	reapTreeHolders(ctx, &g, []string{tree}, map[string]bool{})

	var gotIDs []string
	for _, r := range stopped {
		gotIDs = append(gotIDs, r.ID)
	}
	slices.Sort(gotIDs)
	if want := []string{"shared-reap-holder", "shared-reap-nested"}; !slices.Equal(gotIDs, want) {
		t.Fatalf("reap stopped %v, want %v (never another tree's run or another dag's)", gotIDs, want)
	}
	shared := requireSharedRunsUnchanged(t, ch.OID)
	for _, r := range stopped {
		if shared[r.ID] != r {
			t.Errorf("run %s reached the stop as a copy: the reap read the runs with GetChannelRuns, a full decode, not the shared list", r.ID)
		}
	}
}

// taskStartBase runs once per task start and per skip, so it reads the shared list: the test's stand-in for the read is
// the one it goes through, and the runs it reads are left as they were.
func TestTaskStartBaseUsesSharedRuns(t *testing.T) {
	ctx := context.Background()
	g, err := NewTaskGroup("run-1", "", "shared base", 1, false, []waveobj.TaskNode{{ID: "t-1", Label: "one"}, {ID: "t-2", Label: "two"}}, time.Now().UnixMilli(), nil)
	if err != nil {
		t.Fatal(err)
	}
	ch := seedSharedRunsChannel(t, "shared-base", []waveobj.Run{
		// each of these is skipped for one reason: not this dag, not this task, a reviewer, a stage session, no branch,
		// no base commit
		{ID: "shared-base-other-dag", DagORef: "some-other-dag", TaskId: "t-1", Branch: "b0", BaseCommit: "c0"},
		{ID: "shared-base-other-task", DagORef: g.OID, TaskId: "t-2", Branch: "b1", BaseCommit: "c1"},
		{ID: "shared-base-reviewer", DagORef: g.OID, TaskId: "t-1", Review: true, Branch: "b2", BaseCommit: "c2"},
		{ID: "shared-base-stage", DagORef: g.OID, TaskId: "t-1", StageRole: "verifier", Branch: "b3", BaseCommit: "c3"},
		{ID: "shared-base-no-branch", DagORef: g.OID, TaskId: "t-1", BaseCommit: "c4"},
		{ID: "shared-base-no-base", DagORef: g.OID, TaskId: "t-1", Branch: "b5"},
		// the task's first attempt, then its retry: the oldest is the start
		{ID: "shared-base-first", DagORef: g.OID, TaskId: "t-1", Branch: "b6", BaseCommit: "first-commit"},
		{ID: "shared-base-retry", DagORef: g.OID, TaskId: "t-1", Branch: "b7", BaseCommit: "retry-commit"},
	})
	g.ChannelId = ch.OID

	if reflect.ValueOf(channelRuns).Pointer() != reflect.ValueOf(wstore.GetChannelRunsShared).Pointer() {
		t.Fatal("taskStartBase's default read is not wstore.GetChannelRunsShared")
	}
	var calls int
	var handed []*waveobj.Run
	old := channelRuns
	channelRuns = func(ctx context.Context, channelID string) ([]*waveobj.Run, error) {
		calls++
		runs, err := old(ctx, channelID)
		handed = runs
		return runs, err
	}
	t.Cleanup(func() { channelRuns = old })

	base, err := taskStartBase(ctx, &g, "t-1")
	if err != nil || base != "first-commit" {
		t.Fatalf("taskStartBase = %q, %v; want the oldest attempt's first-commit", base, err)
	}
	if calls != 1 {
		t.Fatalf("taskStartBase read the channel's runs %d times through the shared read, want 1", calls)
	}
	shared := requireSharedRunsUnchanged(t, ch.OID)
	for _, r := range handed {
		if shared[r.ID] != r {
			t.Errorf("run %s was a copy: the read was not the shared list", r.ID)
		}
	}
	if base, err := taskStartBase(ctx, &g, "t-3"); err != nil || base != "" {
		t.Fatalf("a task no run worked: taskStartBase = %q, %v; want empty", base, err)
	}
}
