// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// the reply to a message the person sent with the judge off is kept from the judge, and the one after it is judged again
func TestSkipNextKeepsOneReplyFromTheJudge(t *testing.T) {
	r := newRig(t)
	v := r.start(wshrpc.CommandPairStartData{Launched: true})
	r.link.setState("j1", "working") // on the brief: what the worker says waits in its queue

	if err := r.m.SkipNext(ctx, "w"); err != nil {
		t.Fatalf("SkipNext: %v", err)
	}
	r.link.mu.Lock()
	r.link.clock = 3_000_000 // past the manager's clock: the reply comes after the message went
	r.link.mu.Unlock()
	r.reply("w", "Only for the person.")
	view := r.view(v.Id)
	if view.State != StateRelaying {
		t.Fatalf("state %s: a skip keeps the pair relaying", view.State)
	}
	if hasMessage(view, FromWorker, "Only for the person.") {
		t.Fatal("the skipped reply was recorded")
	}
	last := lastLine(view)
	if last.From != FromSystem || !strings.HasPrefix(last.Text, "Not judged:") {
		t.Fatalf("last message %+v: want the not-judged line", last)
	}
	in := r.internal(v.Id)
	if len(in.Pending["j1"]) != 0 || in.SkipAfter != 0 {
		t.Fatalf("pending %v, skip %d: nothing queued and the skip used up", in.Pending, in.SkipAfter)
	}

	r.reply("w", "Back to the plan.\n"+pairBlock("O1 a"))
	view = r.view(v.Id)
	if !hasMessage(view, FromWorker, "Back to the plan.") {
		t.Fatal("the reply after the skipped one was not judged")
	}
	if in := r.internal(v.Id); !slices.Contains(in.Pending["j1"], lastWorkerMsg(view).Id) {
		t.Fatalf("pending = %v: the next reply goes to the judge", in.Pending)
	}
}

// a reply older than the skip (the one the agent was writing when the message went) still goes to the judge
func TestSkipNextLeavesAnOlderReplyToTheJudge(t *testing.T) {
	r := newRig(t)
	v := r.start(wshrpc.CommandPairStartData{Launched: true})
	r.link.setState("j1", "working")
	if err := r.m.SkipNext(ctx, "w"); err != nil {
		t.Fatalf("SkipNext: %v", err)
	}
	// the fake link's clock is behind the manager's: this answer was written before the skip
	r.reply("w", "Answer to the judge.\n"+pairBlock("O1 a"))
	if !hasMessage(r.view(v.Id), FromWorker, "Answer to the judge.") {
		t.Fatal("a reply older than the skip was kept from the judge")
	}
	if in := r.internal(v.Id); in.SkipAfter == 0 {
		t.Fatal("an older reply used up the skip")
	}
}

// only the working agent of a relaying pair takes a skip
func TestSkipNextRefusals(t *testing.T) {
	r := newRig(t)
	if err := r.m.SkipNext(ctx, "w"); err == nil {
		t.Fatal("an agent in no pair took a skip")
	}
	r.start(wshrpc.CommandPairStartData{Launched: true})
	if err := r.m.SkipNext(ctx, "j1"); err == nil {
		t.Fatal("a judge took a skip")
	}

	s := newRig(t)
	s.stoppedFor(StopNoNewPoints, true)
	if err := s.m.SkipNext(ctx, "w"); err == nil {
		t.Fatal("a stopped pair took a skip")
	}
}
