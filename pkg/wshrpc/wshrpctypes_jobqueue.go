// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// JobQueueCommands is the heavy-job queue (pkg/jobqueue): agents hold a slot through JobSlot, the cockpit reads
// and steers the queue.
type JobQueueCommands interface {
	JobSlotCommand(ctx context.Context, data CommandJobSlotData) chan RespOrErrorUnion[JobSlotUpdate]         // wait for a slot for one shell command and hold it while the stream lives
	GetJobQueueCommand(ctx context.Context) (*JobQueueData, error)                                            // the running and queued heavy jobs
	JobQueueRunNowCommand(ctx context.Context, data CommandJobQueueActData) error                             // start a queued job past both gates
	JobQueueSkipCommand(ctx context.Context, data CommandJobQueueActData) error                               // refuse a queued agent job
	JobSlotHoldCommand(ctx context.Context, data CommandJobSlotHoldData) error                                // keep a started slot for as long as a process runs (wsh protect's child)
	JobPeaksForgetCommand(ctx context.Context, data CommandJobPeaksForgetData) (*JobPeaksForgetResult, error) // drop a measured peak a command's queue figure rests on (wsh jobslot forget)
}

// CommandJobPeaksForgetData is `wsh jobslot forget`: the command (its pattern as the Jobs popover names it, or a
// command line that has that pattern), the directory whose project it was measured in, and whether to drop every
// kept peak rather than the largest.
type CommandJobPeaksForgetData struct {
	Command string `json:"command"`
	Cwd     string `json:"cwd"`
	All     bool   `json:"all,omitempty"`
}

// JobPeaksForgetResult says what was dropped and what the queue now asks for the command's next run.
type JobPeaksForgetResult struct {
	Pattern  string   `json:"pattern"`
	Project  string   `json:"project"`            // "" for the "no project" key
	Dropped  []uint64 `json:"dropped"`            // newest first
	Left     []uint64 `json:"left,omitempty"`     // newest first
	Bytes    uint64   `json:"bytes"`              // the figure the next run is admitted on
	Measured bool     `json:"measured,omitempty"` // Bytes rests on measured peaks, not memgate's table
}

type CommandJobSlotData struct {
	Command string `json:"command"`
	BlockId string `json:"blockid,omitempty"`
	// HoldPid, when set, keeps the slot past the stream for as long as that process runs: `wsh jobslot
	// --hold-parent` exits once its command may start and hands the slot to the shell that runs it
	HoldPid int32 `json:"holdpid,omitempty"`
	// GiveUpTs is when `wsh jobslot` stops waiting for a first word and runs the command without a slot (Unix ms):
	// a request read later takes no place and counts as a bypass
	GiveUpTs int64 `json:"giveupts,omitempty"`
	// Missed are commands earlier `wsh jobslot`s ran without a slot because they could not reach wavesrv at all
	// (a connect that failed or hung): wsh keeps them on disk and hands them over with the next request
	Missed []JobSlotMissed `json:"missed,omitempty"`
	// Protect asks for a Protect slot (`wsh protect`): it queues whatever memgate calls the command, goes ahead of
	// every queued job, and holds every other heavy job back while it runs
	Protect bool `json:"protect,omitempty"`
}

// CommandJobSlotHoldData hands a started slot to a process: wavesrv keeps it until that process exits, even past the
// stream. `wsh protect` sends it once its child has started.
type CommandJobSlotHoldData struct {
	Job string `json:"job"` // the id run true carried
	Pid int32  `json:"pid"`
}

type JobSlotMissed struct {
	Name    string `json:"name"` // memgate's job name
	Ts      int64  `json:"ts"`   // Unix ms when it ran
	BlockId string `json:"blockid,omitempty"`
}

// JobSlotUpdate is one line of `wsh jobslot`: a queued place while it waits (the job ahead and who it is
// for), then run true (held) or false with the reason the agent reads.
type JobSlotUpdate struct {
	Queued int    `json:"queued,omitempty"`
	Behind string `json:"behind,omitempty"`
	For    string `json:"for,omitempty"`
	Run    *bool  `json:"run,omitempty"`
	Reason string `json:"reason,omitempty"`
	// Job is the started job's id, with run true on a Protect request, for JobSlotHold
	Job string `json:"job,omitempty"`
}

type JobQueueJob struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	Bytes     uint64 `json:"bytes"`
	Running   bool   `json:"running,omitempty"`
	Forced    bool   `json:"forced,omitempty"`
	Engine    bool   `json:"engine,omitempty"`
	Position  int    `json:"position,omitempty"`
	Reason    string `json:"reason,omitempty"`
	QueuedTs  int64  `json:"queuedts"`
	StartedTs int64  `json:"startedts,omitempty"`
	BlockId   string `json:"blockid,omitempty"`
	TabId     string `json:"tabid,omitempty"`
	RunId     string `json:"runid,omitempty"`
	Label     string `json:"label,omitempty"`
	// Protected is a `wsh protect` job: listed first, every other heavy job waits on it while it runs
	Protected bool `json:"protected,omitempty"`
	// TaskIds are the run's tasks an engine step is for (a task's Setup or Verify, a merge batch's Verify); none for
	// a step of the whole run (Final, land) or an agent's command
	TaskIds []string `json:"taskids,omitempty"`
	// Measured is whether Bytes comes from peaks wavesrv measured for this command, not the memgate table's
	// estimate; Elsewhere, that they were measured only in another project; Peaks are the recent ones that figure
	// rests on, newest first (the non-zero ones); Capped, that their max × 1.2 was past the cap (a quarter of the RAM,
	// jobpeaks.RAMShare), so Bytes is the cap
	Measured  bool     `json:"measured,omitempty"`
	Elsewhere bool     `json:"elsewhere,omitempty"`
	Capped    bool     `json:"capped,omitempty"`
	Peaks     []uint64 `json:"peaks,omitempty"`
	// Durs are how long the command's last agent runs here held their slot, in seconds, newest first (the non-zero
	// ones): the popover's "usually ~1m" and "longer than usual"
	Durs []uint32 `json:"durs,omitempty"`
	// WaitsOnJob is a queued job whose reason ends when a running job finishes (jobqueue.WaitsOnJob), so its turn
	// can be told from the running jobs' usual times; false for a wait on memory, a hold or a Protect job
	WaitsOnJob bool `json:"waitsonjob,omitempty"`
}

type JobQueueData struct {
	Slots       int    `json:"slots"`
	Mode        string `json:"mode"`                  // jobqueue.ModeAuto, ModeSlots or ModeOff
	PausedUntil int64  `json:"pauseduntil,omitempty"` // Unix ms while a pause is on: every job starts at once
	// Held is jobs:hold: nothing queued starts until it is released (Run now still starts one); it wins over a pause
	Held bool          `json:"held,omitempty"`
	Jobs []JobQueueJob `json:"jobs"`
	// Bypassed counts the agent commands that ran without a slot since wavesrv started (the queue answered after
	// their `wsh jobslot` stopped waiting); LastBypass is the latest
	Bypassed   int             `json:"bypassed,omitempty"`
	LastBypass *JobQueueBypass `json:"lastbypass,omitempty"`
}

type JobQueueBypass struct {
	Name    string `json:"name"`
	Ts      int64  `json:"ts"`
	BlockId string `json:"blockid,omitempty"`
	TabId   string `json:"tabid,omitempty"`
}

type CommandJobQueueActData struct {
	Id string `json:"id"`
}
