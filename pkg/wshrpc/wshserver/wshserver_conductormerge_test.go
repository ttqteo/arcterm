// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// reviewing is an initiative's conductor that finished on its branch and waits for the person's Merge.
func reviewing() *waveobj.EffortConductor {
	return &waveobj.EffortConductor{
		Tab: actCondTab, HandoffTs: 1700000000000, Landing: conductor.LandingBranch, Baseline: 2,
		Finished: true, Report: "every chunk landed on the branch",
		Branch: "wave/init-deadbeef", Worktree: "/trees/init-deadbeef", BaseBranch: "main", BaseCommit: "c0ffee",
		SyncedTs: 1700000005000, DiffStat: "4 files changed, 90 insertions(+)",
	}
}

// landFake stands in for orchestrate.LandInitiative: it answers land, and keeps what it was called with.
type landFake struct {
	land  *waveobj.RunLand
	calls int
	trees []orchestrate.InitiativeTree
	// ctxErr is the land context's error as the land saw it, after hook ran
	ctxErr error
	hook   func()
}

func fakeLand(t *testing.T, land *waveobj.RunLand) *landFake {
	t.Helper()
	f := &landFake{land: land}
	swap(t, &landInitiative, func(ctx context.Context, tree orchestrate.InitiativeTree) *waveobj.RunLand {
		f.calls++
		f.trees = append(f.trees, tree)
		if f.hook != nil {
			f.hook()
		}
		f.ctxErr = ctx.Err()
		return f.land
	})
	return f
}

// merge calls the final Merge from source ("" is the app, else a block id).
func (w *actWorld) merge(source string) (*wshrpc.CommandEffortMergeRtnData, error) {
	w.t.Helper()
	return w.mergeCtx(context.Background(), source)
}

func (w *actWorld) mergeCtx(ctx context.Context, source string) (*wshrpc.CommandEffortMergeRtnData, error) {
	w.t.Helper()
	data := wshrpc.CommandEffortMergeData{EffortOID: w.oid}
	if source != "" {
		data.SourceBlock = "block:" + source
	}
	return (&WshServer{}).EffortMergeCommand(ctx, data)
}

func TestEffortMergeLandedFinishesTheInitiativeAndClearsTheBranch(t *testing.T) {
	c := reviewing()
	// a hold from an earlier try, and every brake the person or a limit could still have standing
	c.MergeHold = "a run is landing in the project; Merge again once it has"
	c.PausedTs, c.CheckIn, c.Stopped, c.UsageUntil = 5, true, true, 9_000_000_000_000
	w := newActWorld(t, c)
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed, Commit: "abc1234"})
	before := w.effort()

	got, err := w.merge("")
	if err != nil {
		t.Fatal(err)
	}
	if want := (&wshrpc.CommandEffortMergeRtnData{State: "landed", Commit: "abc1234"}); *got != *want {
		t.Errorf("result = %+v, want %+v", got, want)
	}

	if f.calls != 1 {
		t.Fatalf("land called %d times, want 1", f.calls)
	}
	want := orchestrate.InitiativeTree{
		Key: orchestrate.InitiativeKey(w.oid), Tree: "/trees/init-deadbeef", BaseBranch: "main", BaseCommit: "c0ffee", Title: "initiative",
	}
	if f.trees[0] != want {
		t.Errorf("land was handed %+v, want %+v", f.trees[0], want)
	}

	e := w.effort()
	if e.Status != "done" {
		t.Errorf("Status = %q, want done", e.Status)
	}
	got2 := e.Conductor
	if got2.Branch != "" || got2.Worktree != "" || got2.MergeHold != "" {
		t.Errorf("branch fields left on the record: Branch %q Worktree %q MergeHold %q", got2.Branch, got2.Worktree, got2.MergeHold)
	}
	if got2.PausedTs != 0 || got2.CheckIn || got2.Stopped || got2.UsageUntil != 0 {
		t.Errorf("a brake is left standing: %+v", got2)
	}
	if !got2.Finished || got2.Report != c.Report || got2.BaseBranch != "main" || got2.DiffStat != c.DiffStat {
		t.Errorf("the Merge changed what the conductor finished with: %+v", got2)
	}
	if conductor.Reviewing(got2, e.Status) {
		t.Error("the initiative still reads as reviewing after its Merge landed")
	}
	if e.Version != before.Version+1 {
		t.Errorf("Version = %d, want %d: the done status and the cleared record are one update", e.Version, before.Version+1)
	}

	// done as the acknowledgement closes it: through the setStatus op, so the note and the event are written
	var statusEvents []string
	for _, ev := range e.Events {
		if ev.Kind == "effort-status" {
			statusEvents = append(statusEvents, ev.Text)
		}
	}
	if len(statusEvents) != 1 || statusEvents[0] != "done" {
		t.Errorf("effort-status events = %q, want [done]", statusEvents)
	}
	if n := len(e.Notes); n == 0 || !strings.HasPrefix(e.Notes[n-1].Text, "effort done") {
		t.Errorf("notes = %+v, want the status note %q last", e.Notes, "effort done")
	}

	// nothing is left to merge: a second Merge is refused and lands nothing
	_, err = w.merge("")
	wantRefusal(t, err, "EC-CONDUCTOR-MERGE:")
	if f.calls != 1 {
		t.Errorf("a second Merge called the land again (%d calls)", f.calls)
	}
}

// a held merge is a result, not an error: the card shows the reason, and the branch stays for another Merge
func TestEffortMergeHeldIsKeptOnTheRecordAndStaysInReview(t *testing.T) {
	w := newActWorld(t, reviewing())
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Held, Reason: "Verify failed on the merged result: 2 tests failed"})
	before := w.effort()

	got, err := w.merge("")
	if err != nil {
		t.Fatalf("a held merge is not an error: %v", err)
	}
	if want := (&wshrpc.CommandEffortMergeRtnData{State: "held", Reason: "Verify failed on the merged result: 2 tests failed"}); *got != *want {
		t.Errorf("result = %+v, want %+v", got, want)
	}
	e := w.effort()
	if e.Conductor.MergeHold != "Verify failed on the merged result: 2 tests failed" {
		t.Errorf("MergeHold = %q, want the land's reason", e.Conductor.MergeHold)
	}
	if e.Status == "done" || e.Conductor.Branch != before.Conductor.Branch || e.Conductor.Worktree != before.Conductor.Worktree {
		t.Errorf("a held merge touched the branch or the status: status %q, record %+v", e.Status, e.Conductor)
	}
	if !conductor.Reviewing(e.Conductor, e.Status) {
		t.Error("a held merge left review: it must stay, so the person can Merge again")
	}
	if e.Version != before.Version+1 {
		t.Errorf("Version = %d, want %d: the hold is one update", e.Version, before.Version+1)
	}

	// the next Merge lands, and takes the hold off the record
	f.land = &waveobj.RunLand{State: orchestrate.LandState_Landed, Commit: "f00d"}
	got, err = w.merge("")
	if err != nil || got.State != "landed" || got.Commit != "f00d" {
		t.Fatalf("second merge = %+v, %v, want landed f00d", got, err)
	}
	if e := w.effort(); e.Status != "done" || e.Conductor.MergeHold != "" {
		t.Errorf("after the landed merge: status %q, MergeHold %q", e.Status, e.Conductor.MergeHold)
	}
}

// a state that is not landed is held, whatever the land named it: the card knows two answers
func TestEffortMergeAnythingButLandedIsHeld(t *testing.T) {
	w := newActWorld(t, reviewing())
	fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Queued, Reason: "queued behind another land"})
	got, err := w.merge("")
	if err != nil {
		t.Fatal(err)
	}
	if got.State != "held" || got.Reason != "queued behind another land" || got.Commit != "" {
		t.Errorf("result = %+v, want held with the reason", got)
	}
	if hold := w.effort().Conductor.MergeHold; hold != "queued behind another land" {
		t.Errorf("MergeHold = %q", hold)
	}
}

func TestEffortMergeRefusesWhatIsNotWaitingForIt(t *testing.T) {
	cases := []struct {
		name   string
		c      *waveobj.EffortConductor
		status string // set on the initiative after it is created; "" keeps it active
	}{
		{"a conductor that is still driving", driving(), ""},
		{"a conductor that finished on main", finishedMain(), ""},
		{"a branch the conductor has not finished on", func() *waveobj.EffortConductor { c := reviewing(); c.Finished = false; return c }(), ""},
		{"a branch that was already merged", func() *waveobj.EffortConductor { c := reviewing(); c.Branch, c.Worktree = "", ""; return c }(), ""},
		{"an initiative already done", reviewing(), "done"},
		{"an initiative with no conductor", nil, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newActWorld(t, tc.c)
			if tc.status != "" {
				if err := effortstore.Update(context.Background(), w.oid, func(e *waveobj.Effort) error { e.Status = tc.status; return nil }); err != nil {
					t.Fatal(err)
				}
			}
			f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed})
			before := w.effort0()
			_, err := w.merge("")
			want := fmt.Sprintf("EC-CONDUCTOR-MERGE: initiative %s is not finished on its branch; nothing to merge", w.oid)
			if err == nil || !strings.HasPrefix(err.Error(), want) {
				t.Fatalf("err = %v, want a refusal starting %q", err, want)
			}
			if f.calls != 0 {
				t.Error("the land was called for an initiative that is not waiting for it")
			}
			if after := w.effort0(); after.Version != before.Version {
				t.Errorf("a refused Merge wrote: version %d→%d", before.Version, after.Version)
			}
		})
	}
}

// effort0 reads the initiative whether or not it still has a conductor
func (w *actWorld) effort0() *waveobj.Effort {
	w.t.Helper()
	e, err := effortstore.Get(context.Background(), w.oid)
	if err != nil {
		w.t.Fatal(err)
	}
	return e
}

// the Merge is the person's, as the brakes are: the conductor, its workers and their workers cannot land their own work
func TestEffortMergeIsRefusedFromTheConductorAndItsWorkers(t *testing.T) {
	for name, block := range map[string]string{
		"the conductor's own tab": actCondBlock,
		"a worker it started":     actWorkerBlock,
		"a worker's worker":       actDeepBlock,
	} {
		t.Run(name, func(t *testing.T) {
			w := newActWorld(t, reviewing())
			f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed})
			before := w.effort()
			_, err := w.merge(block)
			wantRefusal(t, err, "EC-CONDUCTOR-MERGE: the Merge is the person's")
			if f.calls != 0 {
				t.Error("the land was called for a refused Merge")
			}
			if after := w.effort(); after.Version != before.Version || after.Status == "done" {
				t.Errorf("the refused Merge wrote: version %d→%d, status %q", before.Version, after.Version, after.Status)
			}
		})
	}
}

// the person's own terminal and the app both reach it
func TestEffortMergeIsAllowedFromAnOrdinaryTerminalAndTheApp(t *testing.T) {
	for name, block := range map[string]string{"an ordinary agent's terminal": actPlainBlock, "the app (no source block)": ""} {
		t.Run(name, func(t *testing.T) {
			w := newActWorld(t, reviewing())
			fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed, Commit: "abc"})
			got, err := w.merge(block)
			if err != nil || got.State != "landed" {
				t.Fatalf("merge = %+v, %v, want landed", got, err)
			}
		})
	}
}

// a caller whose tab cannot be told is refused, not let through
func TestEffortMergeFailsClosedOnACallerItCannotPlace(t *testing.T) {
	w := newActWorld(t, reviewing())
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed})
	for name, source := range map[string]string{
		"a block that is gone":      "block:a0000000-0000-4000-8000-00000000dead",
		"not an oref":               "not-an-oref",
		"a tab oref, not a block's": "tab:" + actCondBlock,
	} {
		t.Run(name, func(t *testing.T) {
			_, err := (&WshServer{}).EffortMergeCommand(context.Background(), wshrpc.CommandEffortMergeData{EffortOID: w.oid, SourceBlock: source})
			wantRefusal(t, err, "EC-CONDUCTOR-MERGE:")
		})
	}
	t.Run("a store error up the tabs", func(t *testing.T) {
		swap(t, &conductorTabRead, func(context.Context, string) (*waveobj.Tab, error) { return nil, errors.New("the store is down") })
		_, err := w.merge(actPlainBlock)
		if err == nil || !strings.Contains(err.Error(), "the store is down") || !strings.HasPrefix(err.Error(), "EC-CONDUCTOR-MERGE:") {
			t.Fatalf("err = %v, want an EC-CONDUCTOR-MERGE refusal naming the store's failure", err)
		}
	})
	if f.calls != 0 || w.effort().Status == "done" {
		t.Error("a Merge from a caller that could not be placed went through")
	}
}

func TestEffortMergeNamesAnInitiativeThatIsNotThere(t *testing.T) {
	newActWorld(t, reviewing())
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed})
	_, err := (&WshServer{}).EffortMergeCommand(context.Background(), wshrpc.CommandEffortMergeData{EffortOID: "no-such-effort"})
	wantRefusal(t, err, "EC-CONDUCTOR-EFFORT:")
	_, err = (&WshServer{}).EffortMergeCommand(context.Background(), wshrpc.CommandEffortMergeData{})
	wantRefusal(t, err, "EC-CONDUCTOR-EFFORT:")
	if f.calls != 0 {
		t.Error("the land was called with no initiative")
	}
}

// the land re-runs Check and Verify and a merge cut off halfway leaves the checkout mid-merge: the land runs on a
// context the caller leaving does not cancel, and its result is saved even so
func TestEffortMergeRunsAndSavesPastTheCallerLeaving(t *testing.T) {
	w := newActWorld(t, reviewing())
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Landed, Commit: "abc"})
	ctx, cancel := context.WithCancel(context.Background())
	f.hook = cancel // the caller gives up while the land runs
	got, err := w.mergeCtx(ctx, "")
	if err != nil {
		t.Fatalf("merge = %+v, %v", got, err)
	}
	if f.ctxErr != nil {
		t.Errorf("the land's context was cancelled with the caller's: %v", f.ctxErr)
	}
	if e := w.effort(); e.Status != "done" || e.Conductor.Branch != "" {
		t.Errorf("the landed result was not saved: status %q, record %+v", e.Status, e.Conductor)
	}
}

// the initiative left review while the land ran (a second Merge landed it first): the result is not written over it
func TestEffortMergeDoesNotWriteOverAnInitiativeThatLeftReview(t *testing.T) {
	w := newActWorld(t, reviewing())
	f := fakeLand(t, &waveobj.RunLand{State: orchestrate.LandState_Held, Reason: "a run is landing in the project; Merge again once it has"})
	f.hook = func() {
		if err := effortstore.Update(context.Background(), w.oid, func(e *waveobj.Effort) error {
			e.Status, e.Conductor.Branch, e.Conductor.Worktree = "done", "", ""
			return nil
		}); err != nil {
			t.Error(err)
		}
	}
	_, err := w.merge("")
	wantRefusal(t, err, "EC-CONDUCTOR-MERGE:")
	if hold := w.effort().Conductor.MergeHold; hold != "" {
		t.Errorf("a hold was written on an initiative that is already merged: %q", hold)
	}
}
