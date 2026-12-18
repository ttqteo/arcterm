// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

type RunCommands interface {
	CreateRunCommand(ctx context.Context, data CommandCreateRunData) (*CommandCreateRunRtnData, error)                // create + start a goal Run (spawns phase 1's worker)
	AdvanceRunCommand(ctx context.Context, data CommandAdvanceRunData) error                                          // complete a phase / approve or send back a gate (spawns the next worker)
	CancelRunCommand(ctx context.Context, data CommandCancelRunData) error                                            // cancel a Run
	PauseRunCommand(ctx context.Context, data CommandPauseRunData) error                                              // pause a top-level run and everything under it, freeing the RAM it holds; keeps every session
	ResumeRunCommand(ctx context.Context, data CommandPauseRunData) error                                             // resume a paused top-level run: reopen each agent in its own session
	StopRunWorkerCommand(ctx context.Context, data CommandStopRunWorkerData) error                                    // stop one surviving worker of a cancelled run
	SealRunEvidenceCommand(ctx context.Context, data CommandSealRunEvidenceData) error                                // derive+seal a done run's evidence if absent (idempotent backfill)
	LandRunCommand(ctx context.Context, data CommandLandRunData) (*waveobj.RunLand, error)                            // merge a done branch-landed run's wave/<runId> back into its base, or hold it with the reason
	AckRunCommand(ctx context.Context, data CommandAckRunData) error                                                  // acknowledge a done run's unverified outcome, which clears its attention item
	CloseRunsCommand(ctx context.Context, data CommandCloseRunsData) (*CommandCloseRunsRtnData, error)                // close the open sessions of finished runs (named, or every landed one of a project) and ack them
	RunAsksCommand(ctx context.Context, data CommandRunAskData) (*CommandDagAsksRtnData, error)                       // the pending question on a run's own session (a lead's, or a quick run's)
	RunAnswerCommand(ctx context.Context, data CommandRunAnswerData) error                                            // answer a run's own pending question
	ReportRunPhaseCommand(ctx context.Context, data CommandReportRunPhaseData) (*CommandReportRunPhaseRtnData, error) // lead self-reports hold/complete; resolves run/phase from its own oref; an engine lead's complete returns its land
	CreateChildRunCommand(ctx context.Context, data CommandCreateChildRunData) (*CommandCreateChildRunRtnData, error) // orchestrator lead spawns a hands-off child run for one backlog unit; parent resolved from the caller's oref
	SetRunSettingsCommand(ctx context.Context, data CommandSetRunSettingsData) error                                  // change a live engine run's scheduler settings (pending on the Run before a DAG exists, live on its TaskGroup after)
	RunTranscriptPathCommand(ctx context.Context, data CommandRunTranscriptPathData) (string, error)                  // the transcript of a run launched under a session id, "" when none was written
	RunUsageCommand(ctx context.Context, data CommandRunUsageData) (*CommandRunUsageRtnData, error)                   // a run's tokens per role, task and model: sealed when the run has evidence, else read from its transcripts now
}

type CommandCreateRunData struct {
	ChannelId   string `json:"channelid"`
	WorkspaceId string `json:"workspaceid"` // where phase-worker tabs are created
	Goal        string `json:"goal"`
	Runtime     string `json:"runtime"`         // the harness that runs every phase and child run; immutable after Start
	Model       string `json:"model,omitempty"` // exact model id; empty = runtime default
	// Reasoning is the claude lead's --effort level (baseds.EffortLevels); empty = jarvis.LeadEffort for an
	// orchestrator's lead, the person's own default for a quick run's agent
	Reasoning     string            `json:"reasoning,omitempty"`
	WorkerRoute   *waveobj.RoutePin `json:"workerroute,omitempty"`   // B1b default worker route (nil = inherit lead)
	ReviewerPicks *bool             `json:"reviewerpicks,omitempty"` // Reviewer picks; nil = the profile's workers setting, non-nil = the caller owns it and a nil WorkerRoute means Same as lead
	ReviewerRoute *waveobj.RoutePin `json:"reviewerroute,omitempty"` // route for task reviewers and stage sessions (nil = the profile's, else the lead's)
	// route for the plan review's lens and follow-up reviewers (nil = the profile's, else claude/sonnet)
	LightReviewerRoute *waveobj.RoutePin `json:"lightreviewerroute,omitempty"`
	Orchestration      string            `json:"orchestration,omitempty"` // engine | adaptive (empty = legacy runtime fork)
	Parallelism        int               `json:"parallelism,omitempty"`   // engine width the user picked in the Run rail; 0 = let the lead choose
	PlaybookId         string            `json:"playbookid,omitempty"`
	Mode               string            `json:"mode,omitempty"`      // quick | pipeline | orchestrator (empty = resolved profile default)
	Landing            string            `json:"landing,omitempty"`   // branch | checkout for an engine run; wins over the profile (empty = the profile's, else branch)
	EffortOID          string            `json:"effortoid,omitempty"` // optional effort tracker link (composer picker)
	ChunkLabel         string            `json:"chunklabel,omitempty"`
	// DeferStart persists the run in planning without spawning phase workers; the caller (the
	// draft-first composer) submits the TaskGroup explicitly and DagSubmit transitions it to executing.
	DeferStart bool `json:"deferstart,omitempty"`
	// PlanPath starts an orchestrator run from a plan in jarvis.PlanFormat, absolute or relative to the
	// channel's project: the engine submits it at start and no lead runs until something needs judgment.
	// Goal defaults to the plan's name.
	PlanPath string `json:"planpath,omitempty"`
	// Prototype is the design canvas the run's final verifier compares against. It wins over the plan's
	// **Prototype:** line; an orchestrator run only.
	Prototype string `json:"prototype,omitempty"`
	// OriginTabId is the tab of the session that ran `wsh runs start`; empty from the cockpit.
	OriginTabId string `json:"origintabid,omitempty"`
	// SpecPath is the absolute path of the spec this run builds (a brainstorm's Approve sends it), which the run keeps
	// (Run.SpecPath) so the next launcher's overlap check can read the files it names. Empty for a start with no spec.
	SpecPath string `json:"specpath,omitempty"`
	// Brainstorm is the brainstorm a direct `wsh runs start` was for: once the run exists, wavesrv tells that agent
	// `brainstorm: run <id>` as it does when a brainstorm's queued entry starts. A queued start carries it on
	// CommandRunQueueAddData.Brainstorm instead. Nil for every other start.
	Brainstorm *RunQueueBrainstorm `json:"brainstorm,omitempty"`
	// AfterRunId is the run a queued start waited After, set by the run queue when it starts the entry; the run
	// keeps it (Run.AfterRunId). Empty for every other start.
	AfterRunId string `json:"afterrunid,omitempty"`
	// Autonomous is the Approvals setting; nil = the resolved profile's. An orchestrator run only: an explicit
	// true on a quick run is refused.
	Autonomous *bool `json:"autonomous,omitempty"`
	// Worktree is a directory in a linked worktree of the channel's repository: the run works in the project's
	// place in that checkout, branches from its head and lands back into its branch. Empty = the channel's project.
	Worktree string `json:"worktree,omitempty"`
	// Chunks are the chunks a run works, two kinds: the proposed chunks of a run started from To review, and the later
	// chunk a New run on a saved design starts (EffortChunk.Design). Each is validated up front like EffortOID; once the
	// run has started (a deferred start counts) the server flips a proposed one to pending, drops a later one's mark
	// (the chunk leaves the Later section and becomes the initiative's work) and attaches the run to each, and a start
	// that never persists the run leaves them as they were. A queued start touches no chunk until the queue starts it.
	// The first one is also the run's EffortRef unless EffortOID names another.
	Chunks []waveobj.RunEffortRef `json:"chunks,omitempty"`
}

type CommandCreateRunRtnData struct {
	Run *waveobj.Run `json:"run"`
}

type CommandAdvanceRunData struct {
	ChannelId string   `json:"channelid"`
	RunId     string   `json:"runid"`
	PhaseIdx  int      `json:"phaseidx"`            // the phase being completed (ignored for approve/sendback)
	Action    string   `json:"action"`              // complete | approve | sendback | hold | triage
	Artifacts []string `json:"artifacts,omitempty"` // artifacts to record on complete
	Verdict   string   `json:"verdict,omitempty"`   // triage: quick | plan
	Note      string   `json:"note,omitempty"`      // triage: one-line reason
	Commit    string   `json:"commit,omitempty"`    // reported result commit; stored on Run.EndCommit for the complete action
	Report    string   `json:"report,omitempty"`    // lead's final report; stored on Run.Report for the complete action
	HoldLand  bool     `json:"holdland,omitempty"`  // complete: finish even though the land would conflict, leaving it held
	ForceLand bool     `json:"forceland,omitempty"` // complete: land even though the final stage failed; the human's call, carried by the lead
}

type CommandCancelRunData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

// CommandPauseRunData names the top-level run PauseRunCommand pauses and ResumeRunCommand resumes.
type CommandPauseRunData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

type CommandStopRunWorkerData struct {
	ChannelId  string `json:"channelid"`
	RunId      string `json:"runid"`
	WorkerORef string `json:"workeroref"` // the worker tab oref ("tab:<id>") to stop
}

type CommandRunTranscriptPathData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

type CommandRunUsageData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

type CommandRunUsageRtnData struct {
	Usage  []waveobj.UsageRow `json:"usage,omitempty"`
	Sealed bool               `json:"sealed,omitempty"` // the total is the sealed one and will not change
}

type CommandSealRunEvidenceData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

type CommandLandRunData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
	Force     bool   `json:"force,omitempty"` // land even though the final stage failed; the human's call only
	// Carry is the files a Land anyway press carries across the land: their unsaved edits in the checkout are set
	// aside, the merge runs, and the edits are put back on top. Only with Force (the server refuses it otherwise);
	// never saved on the run, so it belongs to this one press.
	Carry []string `json:"carry,omitempty"`
}

type CommandAckRunData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
	Land      bool   `json:"land,omitempty"` // dismiss the run's held land instead of its unverified outcome
}

// CommandCloseRunsData names the runs whose sessions close: RunIds (whole ids; a child run closes its lead), or every
// landed run of ChannelId with Landed. Yes also closes sessions that still work or wait on a question.
type CommandCloseRunsData struct {
	RunIds    []string `json:"runids,omitempty"`
	ChannelId string   `json:"channelid,omitempty"`
	Landed    bool     `json:"landed,omitempty"`
	Yes       bool     `json:"yes,omitempty"`
}

type CommandCloseRunsRtnData struct {
	Runs []RunCloseResult `json:"runs"`
}

// RunCloseResult is what closing one run did. Refusal is set when nothing of the run closed (it is not over, or not
// found); Refused names each session left open and why. Acked is set once every session it held is closed.
type RunCloseResult struct {
	RunId    string        `json:"runid"`             // the run that closed: the lead, for a named child run
	NamedId  string        `json:"namedid,omitempty"` // the child run named, when it resolved to its lead RunId
	Title    string        `json:"title,omitempty"`   // the run's goal, its first line
	Closed   int           `json:"closed"`
	Refusal  string        `json:"refusal,omitempty"`
	Refused  []RunCloseTab `json:"refused,omitempty"`
	Acked    bool          `json:"acked,omitempty"`
	AckError string        `json:"ackerror,omitempty"`
}

type RunCloseTab struct {
	TabId  string `json:"tabid"`
	Name   string `json:"name,omitempty"`
	Reason string `json:"reason"`
}

type CommandRunAskData struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"`
}

type CommandRunAnswerData struct {
	ChannelId string                   `json:"channelid"`
	RunId     string                   `json:"runid"`
	Answers   []baseds.AgentAnswerItem `json:"answers"`
}

type CommandReportRunPhaseData struct {
	ORef      string   `json:"oref"`                // caller's tab oref ("tab:<id>")
	Action    string   `json:"action"`              // hold | complete | triage
	Artifacts []string `json:"artifacts,omitempty"` // recorded on complete
	Verdict   string   `json:"verdict,omitempty"`   // triage: quick | plan
	Note      string   `json:"note,omitempty"`      // triage: one-line reason
	Commit    string   `json:"commit,omitempty"`    // reported result commit; forwarded to AdvanceRun, stored on Run.EndCommit
	Report    string   `json:"report,omitempty"`    // lead's final report; forwarded to AdvanceRun, stored on Run.Report
	HoldLand  bool     `json:"holdland,omitempty"`  // forwarded to AdvanceRun
	ForceLand bool     `json:"forceland,omitempty"` // forwarded to AdvanceRun
}

// CommandReportRunPhaseRtnData is what a complete did past the phase: an engine lead's complete lands the run's
// branch before it returns, so the lead can report the outcome before its tab closes.
type CommandReportRunPhaseRtnData struct {
	Land      *waveobj.RunLand `json:"land,omitempty"`      // the land's outcome; nil when the complete made no land
	LandError string           `json:"landerror,omitempty"` // why the land could not be attempted at all
	// Error is why the complete failed after the run went done, beside the land it still made. It rides in the
	// reply because an rpc error reply carries no data.
	Error string `json:"error,omitempty"`
}

type CommandCreateChildRunData struct {
	ORef string `json:"oref"`           // caller = the orchestrator lead's tab oref ("tab:<id>")
	Goal string `json:"goal"`           // the unit of work for the child run
	Mode string `json:"mode,omitempty"` // quick|pipeline|orchestrator; empty = inherit the parent run's mode
}

type CommandCreateChildRunRtnData struct {
	RunId string `json:"runid"`
}

// CommandSetRunSettingsData is the session sheet's prospective engine configuration. Parallelism is a
// pointer because omission is how a caller says "leave the width alone": a supplied value is always a real
// width and must be inside 1..orchestrate.MaxParallelism. The
// launched shape, machine and lead route are absent on purpose: they are immutable after launch, so there
// is nothing to send.
type CommandSetRunSettingsData struct {
	ChannelId   string            `json:"channelid"`
	RunId       string            `json:"runid"`
	Parallelism *int              `json:"parallelism,omitempty"`
	WorkerRoute *waveobj.RoutePin `json:"workerroute,omitempty"`
	// ReviewerPicks, ReviewerRoute and LightReviewerRoute are always applied, like WorkerRoute: false = the
	// WorkerRoute rule stands, nil ReviewerRoute = the lead's route, nil LightReviewerRoute = claude/sonnet.
	ReviewerPicks      bool              `json:"reviewerpicks,omitempty"`
	ReviewerRoute      *waveobj.RoutePin `json:"reviewerroute,omitempty"`
	LightReviewerRoute *waveobj.RoutePin `json:"lightreviewerroute,omitempty"`
	// Autonomous is a pointer like Parallelism: nil leaves the Approvals setting unchanged.
	Autonomous *bool `json:"autonomous,omitempty"`
}
