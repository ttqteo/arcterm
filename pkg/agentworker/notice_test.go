// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// finished is a worker whose turn ended after the parent handed it, with its parent awake and idle: every row below
// changes one fact of it.
func finished() NoticeFacts {
	return NoticeFacts{
		WorkerState:     wshrpc.AgentsState_Idle,
		NoticeOwed:      1000,
		TurnEnd:         2000,
		ParentTabExists: true,
		ParentInRoster:  true,
		ParentState:     wshrpc.AgentsState_Idle,
		WakeOrigin:      true,
	}
}

func TestDecideNotice(t *testing.T) {
	cases := []struct {
		name string
		edit func(f *NoticeFacts)
		want NoticeAction
	}{
		{"a finished turn and an idle parent: send", func(f *NoticeFacts) {}, NoticeSend},
		{"a worker asleep after its turn still sends", func(f *NoticeFacts) { f.WorkerState = wshrpc.AgentsState_Sleeping }, NoticeSend},

		// nothing owed, or no finished turn since the hand-over
		{"nothing owed", func(f *NoticeFacts) { f.NoticeOwed = 0 }, NoticeNone},
		{"nothing owed beats a gone parent", func(f *NoticeFacts) { f.NoticeOwed = 0; f.ParentTabExists = false; f.ParentInRoster = false }, NoticeNone},
		{"a new worker at its prompt after SessionStart (turnend 0)", func(f *NoticeFacts) { f.TurnEnd = 0 }, NoticeNone},
		{"the turn ended before the hand-over", func(f *NoticeFacts) { f.TurnEnd = 999 }, NoticeNone},
		{"the turn ended at the hand-over's own instant", func(f *NoticeFacts) { f.TurnEnd = 1000 }, NoticeNone},
		{"a turn the person typed after the notice went (owed cleared)", func(f *NoticeFacts) { f.NoticeOwed = 0; f.TurnEnd = 3000 }, NoticeNone},

		// the worker's own state
		{"worker still working", func(f *NoticeFacts) { f.WorkerState = wshrpc.AgentsState_Working }, NoticeWait},
		{"worker working on a turn the person typed after its first", func(f *NoticeFacts) { f.WorkerState = wshrpc.AgentsState_Working; f.TurnEnd = 2000 }, NoticeWait},
		{"worker stopped on a question or a permission", func(f *NoticeFacts) { f.WorkerState = wshrpc.AgentsState_Asking }, NoticeWait},
		{"a brainstorm check still reading", func(f *NoticeFacts) { f.BrainstormReading = true }, NoticeWait},
		{"a brainstorm check reading beats a gone parent", func(f *NoticeFacts) { f.BrainstormReading = true; f.ParentTabExists = false; f.ParentInRoster = false }, NoticeWait},
		{"its own workers still running", func(f *NoticeFacts) { f.OwnWorkersWorking = true }, NoticeWait},
		{"its own workers running beat a gone parent", func(f *NoticeFacts) { f.OwnWorkersWorking = true; f.ParentTabExists = false; f.ParentInRoster = false }, NoticeWait},

		// the parent
		{"parent working", func(f *NoticeFacts) { f.ParentState = wshrpc.AgentsState_Working }, NoticeWait},
		{"parent asking", func(f *NoticeFacts) { f.ParentState = wshrpc.AgentsState_Asking }, NoticeWait},
		{"parent asleep, wakeorigin on", func(f *NoticeFacts) { f.ParentState = wshrpc.AgentsState_Sleeping }, NoticeWake},
		{"parent asleep, wakeorigin off", func(f *NoticeFacts) { f.ParentState = wshrpc.AgentsState_Sleeping; f.WakeOrigin = false }, NoticeWait},
		{"wakeorigin off does not hold an awake idle parent", func(f *NoticeFacts) { f.WakeOrigin = false }, NoticeSend},
		{"parent's tab exists with no roster row: wait, never orphan", func(f *NoticeFacts) { f.ParentInRoster = false; f.ParentState = "" }, NoticeWait},
		{"parent's tab no longer exists", func(f *NoticeFacts) { f.ParentTabExists = false; f.ParentInRoster = false; f.ParentState = "" }, NoticeOrphan},
		{"an orphan asleep after its turn", func(f *NoticeFacts) {
			f.WorkerState = wshrpc.AgentsState_Sleeping
			f.ParentTabExists = false
			f.ParentInRoster = false
		}, NoticeOrphan},
		{"an orphan still working waits for its turn to end", func(f *NoticeFacts) {
			f.WorkerState = wshrpc.AgentsState_Working
			f.ParentTabExists = false
			f.ParentInRoster = false
		}, NoticeWait},
		{"an orphan with no finished turn yet", func(f *NoticeFacts) {
			f.TurnEnd = 0
			f.ParentTabExists = false
			f.ParentInRoster = false
		}, NoticeNone},
	}
	for _, c := range cases {
		f := finished()
		c.edit(&f)
		if got := DecideNotice(f); got != c.want {
			t.Errorf("%s: DecideNotice = %q, want %q", c.name, got, c.want)
		}
	}
}
