// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// ⏸ stops a relaying pair with a pause message of its own, and lifts the hold on heavy commands
func TestPausePausesARelayingPair(t *testing.T) {
	r := newRig(t)
	v := r.paired(workerPlan)
	if _, held := r.m.Hold("w", "go build ./..."); !held {
		t.Fatal("setup: a relaying pair whose judge owes should hold a heavy command")
	}
	if err := r.m.Pause(ctx, v.Id, true); err != nil {
		t.Fatalf("Pause: %v", err)
	}
	view := r.view(v.Id)
	if view.State != StateStopped || view.StopReason != StopPaused {
		t.Fatalf("state %s / %q: want stopped, paused", view.State, view.StopReason)
	}
	if last := lastLine(view); last.From != FromSystem || last.Text != "Paused: you paused the judge" {
		t.Fatalf("last message %+v: want the pause line", last)
	}
	if _, held := r.m.Hold("w", "npm run build"); held {
		t.Fatal("a paused pair held a heavy command")
	}
	if err := r.m.Pause(ctx, v.Id, true); err == nil {
		t.Fatal("a stopped pair was paused again")
	}
}

// ▶ resumes a stopped pair even with nothing queued, and the next reply goes to the judge
func TestPauseResumesWithNothingQueued(t *testing.T) {
	r := newRig(t)
	v := r.stoppedFor(StopNoNewPoints, true)
	if err := r.m.Pause(ctx, v.Id, false); err != nil {
		t.Fatalf("resume: %v", err)
	}
	if view := r.view(v.Id); view.State != StateRelaying || view.StopReason != "" {
		t.Fatalf("state %s / %q: want relaying again", view.State, view.StopReason)
	}
	judgeSent := len(r.link.sent("j1"))
	r.reply("w", "Plan v2.\n"+pairBlock("O1 b"))
	view := r.view(v.Id)
	if !hasMessage(view, FromWorker, "Plan v2.") {
		t.Fatal("the reply after the resume was not recorded")
	}
	// queued for the judge, or sent to it already when it was idle
	queued := slices.Contains(r.internal(v.Id).Pending["j1"], lastWorkerMsg(view).Id)
	if !queued && len(r.link.sent("j1")) == judgeSent {
		t.Fatal("the reply did not go to the judge")
	}
	if err := r.m.Pause(ctx, v.Id, false); err == nil {
		t.Fatal("a relaying pair was resumed")
	}
}

// a message to the working agent of a stopped pair ends the round at once, before the agent replies: the line says why,
// the launched judge sleeps, and the reply that comes later is no business of the pair's
func TestWorkerMessageEndsAStoppedRoundNow(t *testing.T) {
	r := newRig(t)
	v := r.stoppedFor(StopNoNewPoints, true)
	messages := len(r.internal(v.Id).Messages)

	if err := r.m.WorkerMessage(ctx, "w"); err != nil {
		t.Fatalf("WorkerMessage: %v", err)
	}
	if r.m.Paired("w") || len(r.m.List()) != 0 {
		t.Fatal("the pair is still the manager's")
	}
	got := r.stored(v.Id)
	if got.State != StateEnded || len(got.Messages) != messages+1 || got.Messages[messages].Raw != RoundEndedLine {
		t.Fatalf("stored %s with %d messages (had %d): want ended, the round's end the one line added", got.State, len(got.Messages), messages)
	}
	if r.link.slept("j1") != 1 {
		t.Fatalf("the launched judge slept %d times, want once", r.link.slept("j1"))
	}
	r.reply("w", "Board drawn.")
	if hasRaw(r.stored(v.Id), "Board drawn.") {
		t.Fatal("the reply after the round ended is in the conversation")
	}
}

// a relaying pair is left alone by a message; a judge and an agent in no pair are refused
func TestWorkerMessageRelayingAndRefusals(t *testing.T) {
	r := newRig(t)
	if err := r.m.WorkerMessage(ctx, "w"); err == nil {
		t.Fatal("an agent in no pair was taken")
	}
	v := r.start(wshrpc.CommandPairStartData{Launched: true})
	if err := r.m.WorkerMessage(ctx, "j1"); err == nil {
		t.Fatal("a judge was taken as the working agent")
	}
	if err := r.m.WorkerMessage(ctx, "w"); err != nil {
		t.Fatalf("relaying: %v", err)
	}
	if in := r.internal(v.Id); in.State != StateRelaying {
		t.Fatalf("state %s: a message leaves a relaying pair alone", in.State)
	}
}
