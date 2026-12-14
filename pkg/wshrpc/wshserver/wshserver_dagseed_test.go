// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The final-rerun CDP scenario (scripts/cdp/scenarios.mjs) seeds a failed final stage with seedDag, whose
// object.UpdateObject writes outside the dag lock, and then settles the seed with a resubmit of the same dag. This
// replays the race and pins what the settle rests on: a resubmit's tick runs before the RPC answers, so it queues behind
// any tick that loaded the dag before the seed. If that tick were made asynchronous the scenario would race again, with
// nothing else to say so.
func TestASameDagResubmitSettlesASeedWrittenOutsideTheDagLock(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, runroute.DefaultRuntime(""), nil)
	ch, err := wstore.CreateChannel(ctx, "dag-seed", t.TempDir())
	if err != nil {
		t.Fatalf("CreateChannel: %v", err)
	}
	run := jarvis.NewRun("do the thing", "ws-1", ch.ProjectPath, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
	run.Status = jarvis.RunStatus_Planning
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatalf("AppendRun: %v", err)
	}
	ws := &WshServer{}
	// the fixture's shape: t-1 is at work, so the dag is never finalizing and the engine leaves its final stage alone
	submit := wshrpc.CommandDagSubmitData{
		ChannelId: ch.OID, RunId: run.ID, Title: "t", Parallelism: 1,
		Tasks: []waveobj.TaskNode{
			{ID: "t-1", Label: "a"},
			{ID: "t-2", Label: "b", Deps: []string{"t-1"}},
		},
	}
	g, err := ws.DagSubmitCommand(ctx, submit)
	if err != nil {
		t.Fatal(err)
	}
	if g.Tasks[0].State != orchestrate.TaskState_Running {
		t.Fatalf("t-1 must be at work for the stage to be left alone, got %+v", g.Tasks[0])
	}

	// what seedDag's object.UpdateObject ends in: a whole-object write with no dag lock
	seedFailed := func() {
		t.Helper()
		dag, err := wstore.GetDag(ctx, g.OID)
		if err != nil {
			t.Fatal(err)
		}
		dag.Final = &waveobj.FinalStage{State: orchestrate.FinalState_Failed, Round: 1, Detail: "Check `docker info` failed (exit 1):\ndocker is not running"}
		if err := wstore.DBUpdate(ctx, dag); err != nil {
			t.Fatal(err)
		}
	}
	storedFinal := func() *waveobj.FinalStage {
		t.Helper()
		dag, err := wstore.GetDag(ctx, g.OID)
		if err != nil {
			t.Fatal(err)
		}
		return dag.Final
	}
	type resubmitted struct {
		dag *waveobj.TaskGroup
		err error
	}
	resubmit := func() <-chan resubmitted {
		done := make(chan resubmitted, 1)
		go func() {
			dag, err := ws.DagSubmitCommand(ctx, submit)
			done <- resubmitted{dag, err}
		}()
		return done
	}
	awaitResubmit := func(done <-chan resubmitted) {
		t.Helper()
		select {
		case r := <-done:
			if r.err != nil {
				t.Fatalf("a resubmit of the same dag must be taken as a retry: %v", r.err)
			}
		case <-time.After(10 * time.Second):
			t.Fatal("the resubmit did not return once the lock was released")
		}
	}

	// round 2's failure: a tick loaded the dag before the seed and holds the lock while the seed is written
	var snapshot *waveobj.TaskGroup
	holding := make(chan struct{})
	release := make(chan struct{})
	committed := make(chan error, 1)
	var releaseOnce sync.Once
	unblock := func() { releaseOnce.Do(func() { close(release) }) }
	// a failed step must not leave the lock held
	defer unblock()
	go func() {
		committed <- orchestrate.WithDagMutation(g.OID, func() error {
			loaded, err := wstore.GetDag(ctx, g.OID)
			if err != nil {
				return err
			}
			snapshot = loaded
			close(holding)
			<-release
			return wstore.DBUpdate(ctx, snapshot)
		})
	}()
	select {
	case <-holding:
	case err := <-committed:
		t.Fatalf("the tick stopped before it held the lock with its snapshot: %v", err)
	case <-time.After(10 * time.Second):
		t.Fatal("the tick never took the lock")
	}
	if snapshot.Final != nil {
		t.Fatalf("the snapshot loaded before the seed must hold no final, got %+v", snapshot.Final)
	}
	seedFailed()
	if f := storedFinal(); f == nil || f.State != orchestrate.FinalState_Failed {
		t.Fatalf("the seed is written outside the lock and must read back at once, got %+v", f)
	}

	done := resubmit()
	select {
	case r := <-done:
		t.Fatalf("the resubmit returned while a tick held the dag lock: dag %v, err %v", r.dag != nil, r.err)
	case <-time.After(300 * time.Millisecond):
	}

	// the tick commits its snapshot, which has no final, and the resubmit's own tick follows it
	unblock()
	select {
	case err := <-committed:
		if err != nil {
			t.Fatalf("the tick's commit: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the tick never released the lock")
	}
	awaitResubmit(done)
	if got := storedFinal(); !reflect.DeepEqual(got, snapshot.Final) {
		t.Fatalf("the stale snapshot's final must be what is stored (round 2's lost seed), want %+v, got %+v", snapshot.Final, got)
	}

	// the scenario's answer to the loss: seed again, then resubmit, and the seed is what the next read finds
	seedFailed()
	awaitResubmit(resubmit())
	if f := storedFinal(); f == nil || f.State != orchestrate.FinalState_Failed || f.Round != 1 {
		t.Fatalf("a seed followed by a resubmit must keep the failed stage, got %+v", f)
	}
}
