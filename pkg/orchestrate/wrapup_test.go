// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// stubWrapUpRun scripts the run the wrap-up check reads; its status is what the test sets on the returned run.
func stubWrapUpRun(t *testing.T) *waveobj.Run {
	t.Helper()
	run := &waveobj.Run{OID: wakeRun, ID: wakeRun, Status: jarvis.RunStatus_Executing}
	old := wrapUpRunFn
	wrapUpRunFn = func(context.Context, string, string) (*waveobj.Run, error) { return run, nil }
	restoreAfterStages(t, func() { wrapUpRunFn = old })
	return run
}

// finishedAndTaken sends the run-finished wake and has the lead take it and end its turn at its prompt.
func finishedAndTaken(t *testing.T, f *fakeLead) {
	t.Helper()
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	if len(f.sends) != 1 {
		t.Fatalf("the run-finished wake goes to the idle lead, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
}

func reminders(f *fakeLead) []string {
	var out []string
	for _, s := range f.sends {
		if strings.HasPrefix(s, wrapUpReminderHead) {
			out = append(out, s)
		}
	}
	return out
}

func TestWrapUpRemindsLeadThatSitsWithoutCompleting(t *testing.T) {
	f := newFakeLead(t)
	stubWrapUpRun(t)
	finishedAndTaken(t, f)
	ctx := context.Background()
	tickWakes(ctx) // starts the idle clock
	f.now += LeadWrapUpGrace.Milliseconds() - 1
	tickWakes(ctx)
	if got := reminders(f); len(got) != 0 {
		t.Fatalf("no reminder before the grace is up, got %q", got)
	}
	f.now += 1
	tickWakes(ctx)
	got := reminders(f)
	if len(got) != 1 || !strings.Contains(got[0], "wsh jarvis complete --report") {
		t.Fatalf("a lead idle past the grace with its run open is reminded once to complete, got %q", got)
	}
}

func TestWrapUpHandsLeadToPersonAfterUnheededReminder(t *testing.T) {
	f := newFakeLead(t)
	stubWrapUpRun(t)
	finishedAndTaken(t, f)
	ctx := context.Background()
	tickWakes(ctx)
	f.now += LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx) // the reminder
	// the lead takes the reminder, works a turn and stops again without completing
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	tickWakes(ctx)
	f.now += LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx)
	if n := len(reminders(f)); n != 1 {
		t.Fatalf("the lead is reminded once, not again, got %d reminders", n)
	}
	if f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 {
		t.Fatalf("an unheeded reminder writes one lead-wake-failed row for Relaunch lead, got %+v", f.rows)
	}
	f.now += 3 * LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx)
	if f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 || len(reminders(f)) != 1 {
		t.Fatalf("after the hand-over the engine says nothing more, got rows %+v sends %q", f.rows, f.sends)
	}
}

func TestWrapUpLeavesCompletedRunAlone(t *testing.T) {
	f := newFakeLead(t)
	run := stubWrapUpRun(t)
	finishedAndTaken(t, f)
	run.Status = jarvis.RunStatus_Done
	ctx := context.Background()
	tickWakes(ctx)
	f.now += 2 * LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx)
	if got := reminders(f); len(got) != 0 {
		t.Fatalf("a completed run's lead is never reminded, got %q", got)
	}
}

func TestWrapUpClockRestartsWhileLeadWorks(t *testing.T) {
	f := newFakeLead(t)
	stubWrapUpRun(t)
	finishedAndTaken(t, f)
	ctx := context.Background()
	tickWakes(ctx)
	f.now += LeadWrapUpGrace.Milliseconds() / 2
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	tickWakes(ctx)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	tickWakes(ctx) // the clock starts again here
	f.now += LeadWrapUpGrace.Milliseconds() - 1
	tickWakes(ctx)
	if got := reminders(f); len(got) != 0 {
		t.Fatalf("a lead that worked in between gets its full grace again, got %q", got)
	}
}

func TestWrapUpOnlyAfterRunFinishedWake(t *testing.T) {
	f := newFakeLead(t)
	stubWrapUpRun(t)
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	tickWakes(ctx)
	f.now += 2 * LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx)
	if got := reminders(f); len(got) != 0 {
		t.Fatalf("a lead idle after a task wake is not the wrap-up's to remind, got %q", got)
	}
}

func TestWrapUpWaitsOnLeadAskingTheHuman(t *testing.T) {
	f := newFakeLead(t)
	stubWrapUpRun(t)
	finishedAndTaken(t, f)
	seedLeadAsk(waveobj.MakeORef(waveobj.OType_Block, wakeLeadBlock).String(), "ask-1", 1)
	ctx := context.Background()
	tickWakes(ctx)
	f.now += 2 * LeadWrapUpGrace.Milliseconds()
	tickWakes(ctx)
	if got := reminders(f); len(got) != 0 {
		t.Fatalf("a lead waiting on the person's answer is not reminded, got %q", got)
	}
}
