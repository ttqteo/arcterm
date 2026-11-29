// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// CleanSlateCommands is Clean Slate, the one switch that stops every agent: it pauses every active top-level run by
// the person, sleeps every agent outside a run and holds the heavy-job queue, and keeps what it stopped for one Resume.
type CleanSlateCommands interface {
	CleanSlateStopCommand(ctx context.Context, data CommandCleanSlateStopData) (*CleanSlateData, error)           // stop everything and return the report
	CleanSlateGetCommand(ctx context.Context) (*CleanSlateData, error)                                            // what the Clean Slate in force stopped; nil when none is
	CleanSlateResumeCommand(ctx context.Context) (*CleanSlateResumeData, error)                                   // bring back what it stopped, in stop order, and end it
	CleanSlatePreviewCommand(ctx context.Context, data CommandCleanSlateStopData) (*CleanSlatePreviewData, error) // what a stop would stop now, for its confirm
}

// CleanSlatePreviewData is what a Clean Slate stop would stop now, counted by the stop's own rules: the confirm's
// numbers. Runs counts the runs it would pause or keep paused; Agents the agents outside a run it would put to sleep,
// of which Asking wait on the person (a question or a permission) and Working are mid-turn (they get Esc).
type CleanSlatePreviewData struct {
	Runs    int `json:"runs"`
	Agents  int `json:"agents"`
	Asking  int `json:"asking"`
	Working int `json:"working"`
	// InForce is set when a Clean Slate is in force already: this stop adds to it
	InForce bool `json:"inforce,omitempty"`
}

// CleanSlateResumeData is what a Resume did. Skipped is what had come back or gone already (resumed or woken by hand, a
// tab closed, a run that ended); Failed is what it could not bring back, with why, and stays in the Clean Slate (Kept)
// for the next Resume.
type CleanSlateResumeData struct {
	Runs          []CleanSlateRun   `json:"runs,omitempty"`   // resumed
	Agents        []CleanSlateAgent `json:"agents,omitempty"` // woken
	ReleasedQueue bool              `json:"releasedqueue,omitempty"`
	Skipped       []CleanSlateItem  `json:"skipped,omitempty"`
	Failed        []CleanSlateItem  `json:"failed,omitempty"`
	Kept          bool              `json:"kept,omitempty"` // the Clean Slate is still in force, holding what failed
}

// CommandCleanSlateStopData is a Clean Slate stop. CallerORef is the block of the agent that asked for it (`wsh
// cleanslate stop` in an agent's shell), which is left awake: it is waiting on this call.
type CommandCleanSlateStopData struct {
	CallerORef string `json:"calleroref,omitempty"`
}

// CleanSlateRun is a top-level run a Clean Slate paused, or found already paused by Arc and kept paused for the person.
type CleanSlateRun struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
	Goal      string `json:"goal,omitempty"`
	HeldBytes uint64 `json:"heldbytes,omitempty"` // the RAM its agents and commands held when it paused
	// WasPausedBy is who had paused it before (the regulator "auto", the usage limit "limit", the boot "boot"): it was
	// not running, and the Clean Slate made the pause the person's, so nothing resumes it on its own. "" when the Clean
	// Slate paused it.
	WasPausedBy string `json:"waspausedby,omitempty"`
}

// CleanSlateAgent is an agent outside a run a Clean Slate put to sleep, in the order it slept.
type CleanSlateAgent struct {
	TabId       string   `json:"tabid"`
	BlockId     string   `json:"blockid"`
	Name        string   `json:"name"`
	Harness     string   `json:"harness"`
	Project     string   `json:"project,omitempty"`
	Asking      bool     `json:"asking,omitempty"`      // it was waiting on the person (a question or a permission) and slept with it kept
	Interrupted bool     `json:"interrupted,omitempty"` // it was working and its turn was cancelled (Esc) before it slept
	FreedBytes  uint64   `json:"freedbytes,omitempty"`
	Background  []string `json:"background,omitempty"` // the background work its sleep ended
}

// CleanSlateTree is a checkout or worktree of a stopped agent or run that still has uncommitted files.
type CleanSlateTree struct {
	Path    string   `json:"path"`
	Branch  string   `json:"branch,omitempty"` // "" for a detached head
	Changed int      `json:"changed"`          // uncommitted files, untracked included
	Owners  []string `json:"owners"`           // the agent names and run goals that worked in it
}

// CleanSlateItem is a thing a Clean Slate left running or failed to stop. Kind is "service", "job", "agent" or "run".
type CleanSlateItem struct {
	Kind   string `json:"kind"`
	Id     string `json:"id,omitempty"`
	Name   string `json:"name"`
	Reason string `json:"reason,omitempty"`
}

// CleanSlateData is what a Clean Slate stopped, kept until its Resume: the report the card and `wsh cleanslate` show.
// A second stop before the Resume adds what it stopped to the first's lists, and replaces Trees, Left and Failed with
// what it found.
type CleanSlateData struct {
	StoppedTs int64             `json:"stoppedts"` // the first stop's time (Unix ms)
	Runs      []CleanSlateRun   `json:"runs,omitempty"`
	Agents    []CleanSlateAgent `json:"agents,omitempty"`
	// HeldQueue is set when the Clean Slate held the heavy-job queue; false when it was held already, so the Resume
	// leaves that hold alone. QueuedJobs is how many jobs waited in it.
	HeldQueue  bool             `json:"heldqueue,omitempty"`
	QueuedJobs int              `json:"queuedjobs,omitempty"`
	Trees      []CleanSlateTree `json:"trees,omitempty"`
	Left       []CleanSlateItem `json:"left,omitempty"`   // left running by design: services, jobs already running, the caller
	Failed     []CleanSlateItem `json:"failed,omitempty"` // what it tried to stop and could not, each with why
}
