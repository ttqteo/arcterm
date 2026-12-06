// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// askRig is an initiative with a handed-off conductor, the channel of its project, and a worker the conductor started.
type askRig struct {
	channel      *waveobj.Channel
	effort       *waveobj.Effort
	conductorTab string
	workerTab    string
}

func insertAskTab(t *testing.T, meta waveobj.MetaMapType) string {
	t.Helper()
	id := uuid.NewString()
	if err := wstore.DBInsert(context.Background(), &waveobj.Tab{OID: id, Name: "t", Meta: meta}); err != nil {
		t.Fatal(err)
	}
	return id
}

// newAskRig builds the rig; change, when set, edits the initiative before it is stored.
func newAskRig(t *testing.T, change func(e *waveobj.Effort)) *askRig {
	t.Helper()
	ctx := context.Background()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	project := t.TempDir()
	ch, err := wstore.CreateChannel(ctx, "initiative-project", project)
	if err != nil {
		t.Fatal(err)
	}
	e := &waveobj.Effort{
		OID: uuid.NewString(), Title: "Ship the shaper", Status: "active", Project: project,
		Conductor: &waveobj.EffortConductor{Harness: "claude", HandoffTs: 1, Done: "the shaper is released", NotDoing: "the rewrite"},
	}
	rig := &askRig{channel: ch, effort: e}
	rig.conductorTab = insertAskTab(t, waveobj.MetaMapType{
		waveobj.MetaKey_SessionConductor: true,
		waveobj.MetaKey_SessionEffort:    waveobj.OType_Effort + ":" + e.OID,
	})
	e.Conductor.Tab = rig.conductorTab
	rig.workerTab = insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: rig.conductorTab})
	if change != nil {
		change(e)
	}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	return rig
}

func (r *askRig) workerORef() string {
	return waveobj.MakeORef(waveobj.OType_Tab, r.workerTab).String()
}

func (r *askRig) pending(t *testing.T) []string {
	t.Helper()
	e, err := effortstore.Get(context.Background(), r.effort.OID)
	if err != nil {
		t.Fatal(err)
	}
	if e.Conductor == nil {
		return nil
	}
	return e.Conductor.Pending
}

func TestConductorAskOwner(t *testing.T) {
	ctx := context.Background()
	rig := newAskRig(t, nil)

	ch, task, source := conductorAskOwner(ctx, rig.workerORef())
	if ch == nil || ch.OID != rig.channel.OID {
		t.Fatalf("channel = %+v, want the initiative's project's channel %s", ch, rig.channel.OID)
	}
	if want := "Initiative Ship the shaper. Done when: the shaper is released. Not doing: the rewrite."; task != want {
		t.Fatalf("task = %q, want %q", task, want)
	}
	if source != "Conductor's worker" {
		t.Fatalf("source = %q", source)
	}

	// both hooks are installed where the ask watcher reads them
	if jarvis.ConductorAskOwner == nil || jarvis.ConductorEscalate == nil {
		t.Fatal("wshserver did not set the ask watcher's conductor hooks")
	}
}

func TestConductorAskOwnerLeavesOutWhatTheKickoffLeftEmpty(t *testing.T) {
	rig := newAskRig(t, func(e *waveobj.Effort) { e.Conductor.NotDoing = "  " })
	_, task, _ := conductorAskOwner(context.Background(), rig.workerORef())
	if want := "Initiative Ship the shaper. Done when: the shaper is released."; task != want {
		t.Fatalf("task = %q, want %q", task, want)
	}
}

func TestConductorAskOwnerIsNilForEveryoneElse(t *testing.T) {
	ctx := context.Background()
	rig := newAskRig(t, nil)

	// a worker whose parent is an ordinary agent
	agent := insertAskTab(t, waveobj.MetaMapType{})
	ordinaryWorker := insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agent})
	// a tab nobody started, an unknown tab, and an ask from a block the tab lookup did not resolve
	plain := insertAskTab(t, waveobj.MetaMapType{})
	// a worker of a tab flagged as a conductor whose initiative is gone, and one whose initiative has no conductor
	orphanConductor := insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true, waveobj.MetaKey_SessionEffort: "effort:" + uuid.NewString()})
	orphanWorker := insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: orphanConductor})
	flagged := insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true})
	flaggedWorker := insertAskTab(t, waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: flagged})

	for name, oref := range map[string]string{
		"an ordinary agent's worker":                   "tab:" + ordinaryWorker,
		"a tab nobody started":                         "tab:" + plain,
		"an unknown tab":                               "tab:" + uuid.NewString(),
		"a block":                                      "block:" + uuid.NewString(),
		"not an oref":                                  "nonsense",
		"a conductor whose initiative is gone":         "tab:" + orphanWorker,
		"a conductor flagged with no initiative named": "tab:" + flaggedWorker,
	} {
		if ch, task, source := conductorAskOwner(ctx, oref); ch != nil || task != "" || source != "" {
			t.Errorf("%s: owner = %+v, %q, %q; want none", name, ch, task, source)
		}
		if conductorEscalate(ctx, oref, baseds.AgentAskData{Questions: []baseds.AgentAskQuestion{{Question: "q"}}}) {
			t.Errorf("%s: the ask was taken for a conductor", name)
		}
	}
	if got := rig.pending(t); len(got) != 0 {
		t.Fatalf("a stranger's ask queued %q for the conductor", got)
	}

	// an initiative with no conductor record, and one whose project has no channel
	bare := newAskRig(t, func(e *waveobj.Effort) { e.Conductor = nil })
	if ch, _, _ := conductorAskOwner(ctx, bare.workerORef()); ch != nil {
		t.Errorf("an initiative with no conductor resolved to %+v", ch)
	}
	noChannel := newAskRig(t, func(e *waveobj.Effort) { e.Project = t.TempDir() })
	if ch, _, _ := conductorAskOwner(ctx, noChannel.workerORef()); ch != nil {
		t.Errorf("a project with no channel resolved to %+v", ch)
	}
}

func TestConductorEscalate(t *testing.T) {
	ctx := context.Background()
	rig := newAskRig(t, nil)
	tab8 := rig.workerTab[:8]
	pick := baseds.AgentAskQuestion{Question: "Which database?", Options: []baseds.AgentAskOption{{Label: "postgres"}, {Label: "sqlite"}}}
	free := baseds.AgentAskQuestion{Question: "What should the file be called?"}

	if !conductorEscalate(ctx, rig.workerORef(), baseds.AgentAskData{AskId: "a1", Questions: []baseds.AgentAskQuestion{pick}}) {
		t.Fatal("a conductor's worker's ask was not taken")
	}
	want := []string{conductor.AskFromWorker(rig.workerTab, "Which database?", []string{"postgres", "sqlite"})}
	if got := rig.pending(t); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}
	if line := want[0]; line[:len("initiative: ask from worker "+tab8)] != "initiative: ask from worker "+tab8 {
		t.Fatalf("the line names the worker by its first 8 characters: %q", line)
	}

	// the same ask raised again is not queued twice, and is still taken
	if !conductorEscalate(ctx, rig.workerORef(), baseds.AgentAskData{AskId: "a1", Questions: []baseds.AgentAskQuestion{pick}}) {
		t.Fatal("an ask raised again was not taken")
	}
	if got := rig.pending(t); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want the line once", got)
	}

	// no options: the free-text form of the answer; more than one question: the first, and the count of the rest
	if !conductorEscalate(ctx, rig.workerORef(), baseds.AgentAskData{Questions: []baseds.AgentAskQuestion{free}}) {
		t.Fatal("a free-text ask was not taken")
	}
	want = append(want, conductor.AskFromWorker(rig.workerTab, "What should the file be called?", []string{}))
	if got := rig.pending(t); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}
	if !conductorEscalate(ctx, rig.workerORef(), baseds.AgentAskData{Questions: []baseds.AgentAskQuestion{free, pick, pick}}) {
		t.Fatal("a three-question ask was not taken")
	}
	want = append(want, conductor.AskFromWorker(rig.workerTab, "What should the file be called? [and 2 more]", []string{}))
	if got := rig.pending(t); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}

	// an ask with no question has nothing to say
	if conductorEscalate(ctx, rig.workerORef(), baseds.AgentAskData{}) {
		t.Fatal("an ask with no questions was taken")
	}
}

// An ask that cannot be queued is not taken, so it is posted to the person as before.
func TestConductorEscalateIsNotTakenWhenTheLineCannotBeQueued(t *testing.T) {
	rig := newAskRig(t, nil)
	// the initiative loses its conductor record between the ask's resolution and its queueing: queueConductorLine refuses
	if err := effortstore.Update(context.Background(), rig.effort.OID, func(e *waveobj.Effort) error { e.Conductor = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	if conductorEscalate(context.Background(), rig.workerORef(), baseds.AgentAskData{Questions: []baseds.AgentAskQuestion{{Question: "q"}}}) {
		t.Fatal("an ask for an initiative with no conductor was taken")
	}
}
