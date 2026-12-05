// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import "github.com/wavetermdev/waveterm/pkg/wshrpc"

// NoticeAction is what the notice pass does about one worker (spec "The notice" and "Orphans").
type NoticeAction string

const (
	// NoticeNone: nothing is owed, or the worker has not finished a turn since its parent handed it one.
	NoticeNone NoticeAction = "none"
	// NoticeWait: a notice is owed but not yet: the next pass asks again. The mark stays.
	NoticeWait NoticeAction = "wait"
	// NoticeSend: the parent is awake and idle; type the notice into it.
	NoticeSend NoticeAction = "send"
	// NoticeWake: the parent is asleep and may be woken; wake it with the notice.
	NoticeWake NoticeAction = "wake"
	// NoticeOrphan: the parent's tab no longer exists; the worker's answer becomes an attention item.
	NoticeOrphan NoticeAction = "orphan"
)

// NoticeFacts is what DecideNotice reads of one worker and of the parent it owes a notice. The states are the
// wshrpc.AgentsState_* values of the roster rows.
type NoticeFacts struct {
	// the worker
	WorkerState       string // its row's state: working, asking, idle or sleeping
	NoticeOwed        int64  // agent:noticeowed: when its parent handed it the turn the notice is owed for; 0 when none is
	TurnEnd           int64  // agent:turnend: when its last finished turn ended
	BrainstormReading bool   // a builder check or judge Arc runs for it is still reading (brainstormcheck.SessionReading)
	OwnWorkersWorking bool   // a worker it started is working or asking

	// the parent
	ParentTabExists bool   // its tab exists, whether or not the roster lists it
	ParentInRoster  bool   // the roster has a row for it (a tab whose shell is not running yet has none)
	ParentState     string // that row's state; read only with ParentInRoster
	WakeOrigin      bool   // runs:wakeorigin: a sleeping parent may be woken for a notice
}

// DecideNotice is the whole rule of when a worker's parent hears that the turn it gave ended. The worker's own side
// comes first: a worker still working, stopped on a question or a permission (it shows in the cockpit like any agent
// and sends nothing for that stop), reading a brainstorm check, or running workers of its own has not finished, and a
// worker with no turn finished since the hand-over (a new one at its prompt, whose SessionStart idle stamps no turn
// end) owes nothing yet. Only then the parent decides: a tab that no longer exists orphans the worker, a tab with no
// roster row (a shell not running yet, an agent relaunching) is waited on and never orphans, a parent working or asking
// is waited on, one asleep is woken only while wakeorigin is on, and one awake and idle is sent the notice.
func DecideNotice(f NoticeFacts) NoticeAction {
	if f.NoticeOwed <= 0 {
		return NoticeNone
	}
	if f.WorkerState == wshrpc.AgentsState_Working || f.WorkerState == wshrpc.AgentsState_Asking ||
		f.BrainstormReading || f.OwnWorkersWorking {
		return NoticeWait
	}
	if f.TurnEnd <= f.NoticeOwed {
		return NoticeNone
	}
	if !f.ParentTabExists {
		return NoticeOrphan
	}
	if !f.ParentInRoster {
		return NoticeWait
	}
	switch f.ParentState {
	case wshrpc.AgentsState_Working, wshrpc.AgentsState_Asking:
		return NoticeWait
	case wshrpc.AgentsState_Sleeping:
		if f.WakeOrigin {
			return NoticeWake
		}
		return NoticeWait
	}
	return NoticeSend
}
