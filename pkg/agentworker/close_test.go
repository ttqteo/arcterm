// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestCloseBlocker(t *testing.T) {
	const tab, parent = "bbbb2222-tab", "aaaa1111-tab"
	cases := []struct {
		name           string
		workerParent   string
		caller, state  string
		wantRefused    bool
		wantInRefusal  string // what the refusal must tell the caller
		wantNotInReply string
	}{
		{"its own idle worker", parent, parent, wshrpc.AgentsState_Idle, false, "", ""},
		{"its own sleeping worker", parent, parent, wshrpc.AgentsState_Sleeping, false, "", ""},
		{"another agent's worker", parent, "cccc3333-tab", wshrpc.AgentsState_Idle, true, "not a worker you started", ""},
		{"a tab no agent started", "", parent, wshrpc.AgentsState_Idle, true, "not a worker you started", ""},
		{"a caller with no tab", parent, "", wshrpc.AgentsState_Idle, true, "not a worker you started", ""},
		{"a working worker", parent, parent, wshrpc.AgentsState_Working, true, "wsh agents wait bbbb2222", ""},
		{"a worker stopped on a question", parent, parent, wshrpc.AgentsState_Asking, true, "question or a permission", ""},
		// whose it is is told first: a caller must not learn another agent's worker is busy
		{"another agent's working worker", parent, "cccc3333-tab", wshrpc.AgentsState_Working, true, "not a worker you started", "working"},
	}
	for _, c := range cases {
		got := CloseBlocker(tab, c.workerParent, c.caller, c.state)
		if (got != "") != c.wantRefused {
			t.Errorf("%s: CloseBlocker = %q, refused want %v", c.name, got, c.wantRefused)
			continue
		}
		if c.wantInRefusal != "" && !strings.Contains(got, c.wantInRefusal) {
			t.Errorf("%s: refusal %q does not say %q", c.name, got, c.wantInRefusal)
		}
		if c.wantNotInReply != "" && strings.Contains(got, c.wantNotInReply) {
			t.Errorf("%s: refusal %q says %q", c.name, got, c.wantNotInReply)
		}
	}
}

func TestDueClose(t *testing.T) {
	const minute = int64(60_000)
	notice := int64(1_000_000_000_000)
	// a worker put to sleep at once after its notice, resting an hour
	rested := CloseFacts{Sleeping: notice + 1_000, NoticeTs: notice, TurnEnd: notice - 5_000}
	at := func(sleeping int64, plus time.Duration) time.Time {
		return time.UnixMilli(sleeping).Add(plus)
	}
	with := func(f CloseFacts, edit func(*CloseFacts)) CloseFacts {
		edit(&f)
		return f
	}

	cases := []struct {
		name  string
		facts CloseFacts
		now   time.Time
		want  bool
	}{
		{"a fresh at-once sleep, an hour on", rested, at(rested.Sleeping, CloseAfter), true},
		{"a fresh at-once sleep, a minute short", rested, at(rested.Sleeping, CloseAfter-time.Minute), false},
		{"a fresh at-once sleep, long past", rested, at(rested.Sleeping, 30*time.Hour), true},
		{"awake", with(rested, func(f *CloseFacts) { f.Sleeping = 0 }), at(rested.Sleeping, 2*CloseAfter), false},
		{"no notice was ever delivered", with(rested, func(f *CloseFacts) { f.NoticeTs = 0 }), at(rested.Sleeping, 2*CloseAfter), false},
		{"its process runs: a wake the person made, not yet reported in",
			with(rested, func(f *CloseFacts) { f.ProcessRunning = true }), at(rested.Sleeping, 2*CloseAfter), false},
		{"asleep from before the notice", with(rested, func(f *CloseFacts) { f.Sleeping = notice - 1 }), at(notice, 2*CloseAfter), false},
		{"asleep from the very moment of the notice", with(rested, func(f *CloseFacts) { f.Sleeping = notice }), at(notice, CloseAfter), true},
		{"a new turn is owed again", with(rested, func(f *CloseFacts) { f.NoticeOwed = notice + 2_000 }), at(rested.Sleeping, 2*CloseAfter), false},
		{"its parent ended", with(rested, func(f *CloseFacts) { f.OrphanTs = notice + 2_000 }), at(rested.Sleeping, 2*CloseAfter), false},

		// the person woke it at +55 min and it went back to sleep with no turn: an hour from the new sleep, not from +60
		{"re-slept at +55 min, at +60 min",
			with(rested, func(f *CloseFacts) { f.Sleeping = notice + 55*minute }), at(notice, CloseAfter+time.Second), false},
		{"re-slept at +55 min, an hour after the new sleep",
			with(rested, func(f *CloseFacts) { f.Sleeping = notice + 55*minute }), at(notice+55*minute, CloseAfter), true},
		{"re-slept at +55 min, a second short of an hour after it",
			with(rested, func(f *CloseFacts) { f.Sleeping = notice + 55*minute }), at(notice+55*minute, CloseAfter-time.Second), false},

		// a turn the person (or the composer) typed since the notice ended: the worker is theirs now, never closed on its own
		{"a typed turn ended after the notice",
			with(rested, func(f *CloseFacts) { f.TurnEnd = notice + 30*minute; f.Sleeping = notice + 31*minute }), at(notice+31*minute, 24*time.Hour), false},
		{"the turn ended with the notice itself",
			with(rested, func(f *CloseFacts) { f.TurnEnd = notice }), at(rested.Sleeping, CloseAfter), true},
	}
	for _, c := range cases {
		if got := DueClose(c.facts, c.now); got != c.want {
			t.Errorf("%s: DueClose = %v, want %v", c.name, got, c.want)
		}
	}
}

// An orphan has no notice: its answer reached the person, whose Acknowledge (agent:orphanack) stands in for the notice.
// It was put to sleep when it became an orphan, before the Acknowledge, so its hour counts from the later of the two.
func TestDueCloseAnAcknowledgedOrphan(t *testing.T) {
	const minute = int64(60_000)
	orphaned := int64(1_000_000_000_000)
	ack := orphaned + 30*minute
	// asleep since it became an orphan, its marks cleared by the Acknowledge, never told a parent
	acked := CloseFacts{Sleeping: orphaned + 1_000, TurnEnd: orphaned - 5_000, OrphanAck: ack}
	with := func(f CloseFacts, edit func(*CloseFacts)) CloseFacts {
		edit(&f)
		return f
	}

	cases := []struct {
		name  string
		facts CloseFacts
		now   time.Time
		want  bool
	}{
		{"an hour after the Acknowledge", acked, time.UnixMilli(ack).Add(CloseAfter), true},
		{"a minute short of an hour after the Acknowledge, though asleep longer", acked, time.UnixMilli(ack).Add(CloseAfter - time.Minute), false},
		{"re-slept after the Acknowledge: an hour from the new sleep",
			with(acked, func(f *CloseFacts) { f.Sleeping = ack + 10*minute }), time.UnixMilli(ack + 10*minute).Add(CloseAfter), true},
		{"re-slept after the Acknowledge, an hour from the Acknowledge only",
			with(acked, func(f *CloseFacts) { f.Sleeping = ack + 10*minute }), time.UnixMilli(ack).Add(CloseAfter), false},
		{"awake", with(acked, func(f *CloseFacts) { f.Sleeping = 0 }), time.UnixMilli(ack).Add(2 * CloseAfter), false},
		{"its process runs", with(acked, func(f *CloseFacts) { f.ProcessRunning = true }), time.UnixMilli(ack).Add(2 * CloseAfter), false},
		{"the person typed a turn into it after the Acknowledge",
			with(acked, func(f *CloseFacts) { f.TurnEnd = ack + minute; f.Sleeping = ack + 2*minute }), time.UnixMilli(ack).Add(24 * time.Hour), false},
		{"a new turn is owed", with(acked, func(f *CloseFacts) { f.NoticeOwed = ack + minute }), time.UnixMilli(ack).Add(2 * CloseAfter), false},
		{"orphaned again and not yet acknowledged",
			with(acked, func(f *CloseFacts) { f.OrphanTs = ack + minute }), time.UnixMilli(ack).Add(2 * CloseAfter), false},
		// a notice delivered after the Acknowledge (a turn handed and told since) is the newer: the worker's own rule reads it
		{"a notice newer than the Acknowledge, the sleep before it",
			with(acked, func(f *CloseFacts) { f.NoticeTs = ack + minute }), time.UnixMilli(ack).Add(2 * CloseAfter), false},
	}
	for _, c := range cases {
		if got := DueClose(c.facts, c.now); got != c.want {
			t.Errorf("%s: DueClose = %v, want %v", c.name, got, c.want)
		}
	}
}
