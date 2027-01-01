// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package waveobj

import (
	"encoding/json"
	"fmt"
	"reflect"
)

type UpdatesRtnType = []WaveObjUpdate

type UIContext struct {
	WindowId    string `json:"windowid"`
	ActiveTabId string `json:"activetabid"`
}

const (
	UpdateType_Update = "update"
	UpdateType_Delete = "delete"
)

const (
	OType_Client         = "client"
	OType_Window         = "window"
	OType_Workspace      = "workspace"
	OType_Tab            = "tab"
	OType_Channel        = "channel"
	OType_Block          = "block"
	OType_MainServer     = "mainserver"
	OType_Temp           = "temp"
	OType_Run            = "run"
	OType_ChannelMessage = "channelmessage"
	OType_Effort         = "effort"
	OType_Dag            = "dag"
)

var ValidOTypes = map[string]bool{
	OType_Client:         true,
	OType_Window:         true,
	OType_Workspace:      true,
	OType_Tab:            true,
	OType_Channel:        true,
	OType_Block:          true,
	OType_MainServer:     true,
	OType_Temp:           true,
	OType_Run:            true,
	OType_ChannelMessage: true,
	OType_Effort:         true,
	OType_Dag:            true,
}

type WaveObjUpdate struct {
	UpdateType string  `json:"updatetype"`
	OType      string  `json:"otype"`
	OID        string  `json:"oid"`
	Obj        WaveObj `json:"obj,omitempty"`
}

func (update WaveObjUpdate) MarshalJSON() ([]byte, error) {
	rtn := make(map[string]any)
	rtn["updatetype"] = update.UpdateType
	rtn["otype"] = update.OType
	rtn["oid"] = update.OID
	if update.Obj != nil {
		var err error
		rtn["obj"], err = ToJsonMap(update.Obj)
		if err != nil {
			return nil, err
		}
	}
	return json.Marshal(rtn)
}

func (update *WaveObjUpdate) UnmarshalJSON(data []byte) error {
	var objMap map[string]any
	err := json.Unmarshal(data, &objMap)
	if err != nil {
		return err
	}
	var ok1, ok2, ok3 bool
	if _, found := objMap["updatetype"]; !found {
		return fmt.Errorf("missing updatetype (in WaveObjUpdate)")
	}
	update.UpdateType, ok1 = objMap["updatetype"].(string)
	if !ok1 {
		return fmt.Errorf("in WaveObjUpdate bad updatetype type %T", objMap["updatetype"])
	}
	if _, found := objMap["otype"]; !found {
		return fmt.Errorf("missing otype (in WaveObjUpdate)")
	}
	update.OType, ok2 = objMap["otype"].(string)
	if !ok2 {
		return fmt.Errorf("in WaveObjUpdate bad otype type %T", objMap["otype"])
	}
	if _, found := objMap["oid"]; !found {
		return fmt.Errorf("missing oid (in WaveObjUpdate)")
	}
	update.OID, ok3 = objMap["oid"].(string)
	if !ok3 {
		return fmt.Errorf("in WaveObjUpdate bad oid type %T", objMap["oid"])
	}
	if _, found := objMap["obj"]; found {
		objMap, ok := objMap["obj"].(map[string]any)
		if !ok {
			return fmt.Errorf("in WaveObjUpdate bad obj type %T", objMap["obj"])
		}
		waveObj, err := FromJsonMap(objMap)
		if err != nil {
			return fmt.Errorf("in WaveObjUpdate error decoding obj: %w", err)
		}
		update.Obj = waveObj
	}
	return nil
}

type Client struct {
	OID           string      `json:"oid"`
	Version       int         `json:"version"`
	WindowIds     []string    `json:"windowids"`
	Meta          MetaMapType `json:"meta"`
	HasOldHistory bool        `json:"hasoldhistory,omitempty"`
	TempOID       string      `json:"tempoid,omitempty"`
	InstallId     string      `json:"installid,omitempty"`
}

func (*Client) GetOType() string {
	return OType_Client
}

// stores the ui-context of the window, points to a workspace containing the actual data being displayed in the window
type Window struct {
	OID         string      `json:"oid"`
	Version     int         `json:"version"`
	WorkspaceId string      `json:"workspaceid"`
	IsNew       bool        `json:"isnew,omitempty"` // set when a window is created on the backend so the FE can size it properly.  cleared on first resize
	Pos         Point       `json:"pos"`
	WinSize     WinSize     `json:"winsize"`
	LastFocusTs int64       `json:"lastfocusts"`
	Meta        MetaMapType `json:"meta"`
}

func (*Window) GetOType() string {
	return OType_Window
}

type WorkspaceListEntry struct {
	WorkspaceId string `json:"workspaceid"`
	WindowId    string `json:"windowid"`
}

type WorkspaceList []*WorkspaceListEntry

type Workspace struct {
	OID     string   `json:"oid"`
	Version int      `json:"version"`
	Name    string   `json:"name,omitempty"`
	Icon    string   `json:"icon,omitempty"`
	Color   string   `json:"color,omitempty"`
	TabIds  []string `json:"tabids"`
	// the sessions of runs that ended, kept in the store and out of the cockpit's roster (wcore/parktabs.go)
	ParkedTabIds []string    `json:"parkedtabids,omitempty"`
	ActiveTabId  string      `json:"activetabid"`
	Meta         MetaMapType `json:"meta"`
}

func (*Workspace) GetOType() string {
	return OType_Workspace
}

type Tab struct {
	OID      string      `json:"oid"`
	Version  int         `json:"version"`
	Name     string      `json:"name"`
	BlockIds []string    `json:"blockids"`
	Meta     MetaMapType `json:"meta"`
}

func (*Tab) GetOType() string {
	return OType_Tab
}

type ChannelMessage struct {
	OID        string      `json:"oid"`
	Version    int         `json:"version"`
	ChannelOID string      `json:"channeloid,omitempty"` // parent channel oid; indexed for per-channel list queries
	ID         string      `json:"id"`                   // == OID
	Kind       string      `json:"kind"`
	Author     string      `json:"author"`
	Text       string      `json:"text"`
	RefORef    string      `json:"reforef,omitempty"`
	Ts         int64       `json:"ts"`
	Data       string      `json:"data,omitempty"` // optional JSON payload for rich rendering (e.g. JarvisCardData)
	Meta       MetaMapType `json:"meta"`
}

func (*ChannelMessage) GetOType() string {
	return OType_ChannelMessage
}

// PhaseTriage is an adaptive orchestrator lead's self-reported sizing of the goal: quick (do it
// directly) vs plan (plan first). Recorded on the orchestrate phase, non-blocking — informational.
type PhaseTriage struct {
	Verdict string `json:"verdict"`        // quick | plan
	Note    string `json:"note,omitempty"` // one-line reason
}

type RoutePin struct {
	Runtime string `json:"runtime"`
	Model   string `json:"model,omitempty"` // exact model id; empty means the runtime's own default
	// Tier is read only by the startup pin migration (runroute.MigrateTierPin), which clears it.
	Tier string `json:"tier,omitempty"`
}

type RunPhase struct {
	Kind        string       `json:"kind"`               // brainstorm | plan | execute | orchestrate | custom
	Skill       string       `json:"skill,omitempty"`    // e.g. "superpowers:writing-plans"
	State       string       `json:"state"`              // pending | running | blocked | done | failed | skipped
	Gate        bool         `json:"gate,omitempty"`     // pipeline: halt after this phase; orchestrator: the lead was told to hold
	FreshCtx    bool         `json:"freshctx,omitempty"` // this phase runs in its own fresh worker (clear-context boundary)
	Held        bool         `json:"held,omitempty"`     // orchestrator: the lead paused itself at the plan gate (runtime)
	Triage      *PhaseTriage `json:"triage,omitempty"`   // orchestrator (adaptive): the lead's quick-vs-plan call (runtime)
	WorkerOrefs []string     `json:"workerorefs,omitempty"`
	Artifacts   []string     `json:"artifacts,omitempty"`
	StartedTs   int64        `json:"startedts,omitempty"` // set when the phase enters running
	DoneTs      int64        `json:"donets,omitempty"`    // set when the phase completes
}

type Run struct {
	OID        string `json:"oid"`
	Version    int    `json:"version"`
	ChannelOID string `json:"channeloid,omitempty"` // parent channel oid; indexed for per-channel run queries
	ID         string `json:"id"`                   // == OID
	Goal       string `json:"goal"`
	Runtime    string `json:"runtime,omitempty"` // the harness running every phase and child; empty means legacy Claude-only
	Model      string `json:"model,omitempty"`   // exact model id override (flat route); empty means the runtime default
	// Reasoning is the run's own claude agent's --effort level (an orchestrator's lead, a quick run's agent); empty =
	// the person's own default. Workers and reviewers keep the person's default.
	Reasoning   string        `json:"reasoning,omitempty"`
	PlaybookId  string        `json:"playbookid,omitempty"`
	Mode        string        `json:"mode,omitempty"`       // pipeline | orchestrator (empty = pipeline, legacy-safe)
	WorkspaceId string        `json:"workspaceid"`          // where phase-worker tabs are created (frontend supplies at CreateRun)
	ProjectPath string        `json:"projectpath"`          // worker cwd (copied from the channel)
	LandPath    string        `json:"landpath,omitempty"`   // tree the engine lands lanes in (a wave/<runId> worktree); empty = ProjectPath
	BaseBranch  string        `json:"basebranch,omitempty"` // branch ProjectPath had checked out at run creation, which the run merges back into; empty = detached HEAD
	BaseCommit  string        `json:"basecommit,omitempty"` // HEAD of ProjectPath at run creation; anchors the evidence diff
	EndCommit   string        `json:"endcommit,omitempty"`  // commit the worker reported as its finished work; scopes the evidence diff to BaseCommit..EndCommit (else falls back to the working-tree diff)
	Report      string        `json:"report,omitempty"`     // lead's final report, sent with `wsh jarvis complete --report <file>`; the only way it survives the engine closing the lead's tab mid-turn on complete
	Principles  PrincipleList `json:"principles,omitempty"` // resolved at CreateRun; fed to every phase worker prompt
	Status      string        `json:"status"`               // planning | awaiting-review | executing | blocked | done | cancelled
	Phases      []RunPhase    `json:"phases"`
	CreatedTs   int64         `json:"createdts"`
	StatusTs    int64         `json:"statusts,omitempty"`    // when Status last changed (ms), written only by jarvis.SetRunStatus; 0 on a run stored before the field
	CompletedTs int64         `json:"completedts,omitempty"` // set at seal, when Status becomes done
	CancelledTs int64         `json:"cancelledts,omitempty"` // set by CancelRun; 0 on a run cancelled before it was recorded
	// SleptMs is how long the machine slept while the run was open (pkg/sleepwatch), so a duration read from its
	// timestamps can leave the sleep out (wstore.AddSleepToRuns)
	SleptMs  int64        `json:"sleptms,omitempty"`
	Evidence *RunEvidence `json:"evidence,omitempty"` // sealed once at completion; immutable
	// Land is the merge of a branch-landed run's wave/<runId> back into BaseBranch, which runs after the seal.
	// It lives beside the evidence, not in it, because a held land is retried after the seal is frozen.
	Land *RunLand `json:"land,omitempty"`
	// Reported is set only on a run list's cut row (wshserver cutRun), and only when the report it left out was not
	// blank: a cut row has no Report, so this says the run had one. A stored or whole run never has it.
	Reported bool `json:"reported,omitempty"`
	// VerificationAckTs is when the human acknowledged an unverified outcome, which clears its attention item.
	VerificationAckTs int64 `json:"verificationackts,omitempty"`
	// ParentLeadORef is the tab oref ("tab:<id>") of the orchestrator lead that spawned this child run
	// via `wsh jarvis run`. Empty for human-started runs. Drives the terminal-status notify-back.
	ParentLeadORef string `json:"parentleadoref,omitempty"`
	// OriginTabId is the tab of the session that started this run with `wsh runs start`, so the cockpit can
	// list the run beside it. Empty for a run started from the cockpit, or outside a Wave tab.
	OriginTabId string `json:"origintabid,omitempty"`
	// OriginTranscript is that session's transcript path when the run started, so the run still lists beside
	// the session once both have ended and the tab is gone.
	OriginTranscript string `json:"origintranscript,omitempty"`
	// SpecPath is the absolute path of the spec this run was started to build (CommandCreateRunData.SpecPath): a run
	// from a brainstorm's Approve has no plan for a while, and its spec is what names its files for another launcher's
	// overlap check. Empty for a run started with no spec.
	SpecPath string `json:"specpath,omitempty"`
	// AfterRunId is the run this one was queued After (`wsh runs start --after`), so its sheet can say what it
	// waited on once the queue entry is gone. Empty for a run that did not come from the queue with a run After.
	AfterRunId string `json:"afterrunid,omitempty"`
	// OriginNotify is set at create when the origin session is to be told how this run ended; a run from before the
	// message existed never has it, so none is sent for one.
	OriginNotify bool `json:"originnotify,omitempty"`
	// OriginNotifiedTs is when that message was sent (Unix ms): a run with it is never messaged twice.
	OriginNotifiedTs int64 `json:"originnotifiedts,omitempty"`
	// EffortRef links a run to the effort chunk it executes (set by the composer's effort picker or
	// `wsh effort chunk attach --run`). Advisory: the run never ticks the chunk automatically.
	EffortRef *RunEffortRef `json:"effortref,omitempty"`
	// ConductorEffort is the bare oid of the autonomous initiative whose conductor, or a worker under it, started the
	// run; empty for any other run. Set once at creation and never changed; the Agent tree nests the run under that
	// conductor by it.
	ConductorEffort string `json:"conductoreffort,omitempty"`
	// DagORef links an orchestrator run to its TaskGroup by the group's bare OID (no "dag:" prefix); set by
	// DagSubmitCommand (wstore.CreateDagForRun), copied onto child runs and stage sessions so the engine can
	// resolve the group from any run in the DAG.
	DagORef string `json:"dagoref,omitempty"`
	// SessionId is the session id the engine launched a dag child's worker with (--session-id). The
	// worker's transcript is named by it, so liveness and evidence open that file. Empty for runs the
	// engine did not launch.
	SessionId string `json:"sessionid,omitempty"`
	// LeadSessionIds is every session a lead was launched under, oldest first. A relaunched lead replaces
	// SessionId and its dead predecessor's tab is dropped from the phase, so this is the only record that
	// the earlier sessions spent tokens on the run.
	LeadSessionIds []string `json:"leadsessionids,omitempty"`
	// TaskId is the dag task a child run works, and Review marks the child that reviews it. The task's own
	// links (TaskNode.RunID, ReviewRunID) move on at a retry or a verdict, so an earlier attempt or a finished
	// reviewer is placed only by these. Empty for runs the engine did not launch.
	TaskId string `json:"taskid,omitempty"`
	Review bool   `json:"review,omitempty"`
	// StageRole marks a dag-level session that works no task: "plan-reviewer" or "verifier" (judging), or
	// "land-resolver" (merging the base into the run's branch).
	StageRole string `json:"stagerole,omitempty"`
	// Branch is the git branch a dag child's worker committed on: its lane's wave/<key>. Cleanup deletes the
	// branch and the worktree, so a finished worker's branch is known only from here. Empty outside a repo.
	Branch string `json:"branch,omitempty"`
	// WorkerRoute is the default worker route for orchestrator children (nil = inherit lead); stored here at CreateRun so a submit can carry it onto the group.
	WorkerRoute *RoutePin `json:"workerroute,omitempty"`
	// ReviewerPicks is the Reviewer picks workers setting, carried onto the group at submit like WorkerRoute:
	// the plan reviewer picks each task's model. false = the WorkerRoute rule stands. Never set with WorkerRoute.
	ReviewerPicks bool `json:"reviewerpicks,omitempty"`
	// ReviewerRoute is the route task reviewers and stage sessions run on (nil = the lead's route). Only the
	// human sets it; a submit carries it onto the group.
	ReviewerRoute *RoutePin `json:"reviewerroute,omitempty"`
	// LightReviewerRoute is the route the plan review's second pass and follow-up reviewers run on (nil = claude/sonnet).
	// Only the human sets it; a submit carries it onto the group.
	LightReviewerRoute *RoutePin `json:"lightreviewerroute,omitempty"`
	// Autonomous is the Approvals setting: the lead answers what would otherwise reach the human. Pending
	// here before a dag exists; a submit carries it onto the group, which owns it after.
	Autonomous bool `json:"autonomous,omitempty"`
	// Orchestration selects which machine an orchestrator lead drives: "engine" publishes a TaskGroup
	// that pkg/orchestrate schedules; "adaptive" dispatches the lead's own subagents with no TaskGroup.
	// Empty preserves the pre-2026-09 fork, where runtime alone decided (pi engine, others adaptive).
	Orchestration string `json:"orchestration,omitempty"`
	// Parallelism is how many DAG children the engine may run at once, chosen by the user in the Run
	// rail before launch. It is a resource dial (N concurrent worktrees and token streams), not a
	// planning decision, so DagSubmit prefers it over the width the lead asks for. 0 = unset: the lead's
	// own width stands, which is what every pre-rail run has.
	Parallelism int `json:"parallelism,omitempty"`
	// Prototype is the design canvas the run was started with (Build this… on a canvas). It wins over the
	// plan's **Prototype:** line at DagSubmit; empty = the plan's stands.
	Prototype string `json:"prototype,omitempty"`
	// historical: slice 5c removed the plan gate; kept so a stored run still decodes as it was written.
	PlanGatePending *bool `json:"plangatepending,omitempty"`
	// historical: what the human wrote when they sent this run's gated plan back. Slice 5c removed the
	// plan gate, so nothing writes or reads this any more; kept so a stored run still decodes as it was
	// written.
	PlanFeedback string `json:"planfeedback,omitempty"`
	// WorkflowScan marks a run as a workflow scan and holds every part of the scan's state.
	WorkflowScan *WorkflowScan `json:"workflowscan,omitempty"`
	// ConsultSessions are sessions the run started outside its own agent (a one-shot model call), each with the
	// usage role it played, so the usage linker can place their tokens on this run.
	ConsultSessions []ConsultSession `json:"consultsessions,omitempty"`
	// BrainstormLead is "<harness>:<session id>" of the agent a brainstorm builder check or judge was started
	// for, so the usage linker can place that run's tokens under the brainstorming session.
	BrainstormLead string `json:"brainstormlead,omitempty"`
	// Pause is a top-level run's pause record, set only while the run is paused and nil after a resume. The run's
	// Status reads paused while it is set (derived by jarvis's recomputeStatus), unless the run is done or cancelled.
	Pause *RunPause `json:"pause,omitempty"`
	// PausedUnder is the top-level run whose pause covers this child run (a task worker, a reviewer, a stage session,
	// a run its lead spawned). The child keeps its own Status; this mark alone says it is paused, and
	// pkg/runpause clears it on resume. Empty on a top-level run, and on any child while its tree runs.
	PausedUnder string `json:"pausedunder,omitempty"`
	// LastResumedTs is when the run was last resumed (Unix ms). It outlives Pause: the regulator reads it to hold a
	// run it paused again soon after a resume.
	LastResumedTs int64 `json:"lastresumedts,omitempty"`
	// NoAutoPauseUntil is when the RAM regulator may pause this run again (Unix ms), set when the person resumes it:
	// their resume says the run goes on, and a pause a minute later would undo it and kill its shells again.
	NoAutoPauseUntil int64       `json:"noautopauseuntil,omitempty"`
	Meta             MetaMapType `json:"meta"`
}

func (*Run) GetOType() string {
	return OType_Run
}

// RunPause is what a paused run keeps so Resume can carry on from where it stopped.
type RunPause struct {
	PausedTs  int64  `json:"pausedts"`
	By        string `json:"by"`                  // auto | manual | boot (pkg/runpause's By_* constants)
	HeldBytes uint64 `json:"heldbytes,omitempty"` // the RAM the run's agents and commands held when it paused
	// Sessions are the agent sessions the pause suspended, so a resume reopens each in its own session.
	Sessions []PausedSession `json:"sessions,omitempty"`
	// NoAutoResumeUntil (Unix ms) holds the regulator off a run it paused again soon after a resume; a manual
	// Resume ignores it.
	NoAutoResumeUntil int64 `json:"noautoresumeuntil,omitempty"`
}

// PausedSession is one agent session a pause suspended: the tab it ran in, and what it takes to reopen it.
type PausedSession struct {
	RunId      string `json:"runid"`
	WorkerORef string `json:"workeroref"` // the tab oref ("tab:<id>") the session ran in
	Runtime    string `json:"runtime"`
	SessionId  string `json:"sessionid"`
}

type ConsultSession struct {
	SessionId string `json:"sessionid"`
	Role      string `json:"role"`
}

const (
	WorkflowScanState_Scanning = "scanning"
	WorkflowScanState_Picking  = "picking"
	WorkflowScanState_Failed   = "failed"

	WorkflowScanStage_Read     = "read"
	WorkflowScanStage_Patterns = "patterns"
	WorkflowScanStage_Recount  = "recount"
	WorkflowScanStage_Checking = "checking"

	WorkflowScanVerdict_Suggest  = "suggest"
	WorkflowScanVerdict_Covered  = "covered"
	WorkflowScanVerdict_Declined = "declined"
)

// WorkflowScan is a scan run's state. Done and cancelled are the run's own Status, not copied here. The owner's
// picks never reach it: the scan agent asks them itself and applies them, so `picking` lasts while it asks.
type WorkflowScan struct {
	State      string `json:"state"`   // scanning | picking | failed
	Stage      string `json:"stage"`   // while scanning: read | patterns | recount | checking
	Project    string `json:"project"` // the scan's own project name
	WindowDays int    `json:"windowdays"`
	FromTs     int64  `json:"fromts"`
	ToTs       int64  `json:"tots"`
	Runs       int    `json:"runs"`       // runs read
	Projects   int    `json:"projects"`   // projects those runs span
	Candidates int    `json:"candidates"` // the patterns Sonnet named
	Kept       int    `json:"kept"`       // survivors of the recount
	Dropped    int    `json:"dropped"`    // run blocks cut for the corpus size cap
	// Survivors and UnderFloor are written by code from the recount, so every number and quote the agent is
	// given is never a model's.
	Survivors  []WorkflowScanPattern `json:"survivors,omitempty"`
	UnderFloor []WorkflowScanPattern `json:"underfloor,omitempty"`
	Verdicts   []WorkflowScanVerdict `json:"verdicts,omitempty"` // the Opus agent's judgement per survivor
	Error      string                `json:"error,omitempty"`    // why the scan failed
}

type WorkflowScanPattern struct {
	Id        string                `json:"id"`
	Title     string                `json:"title"`
	FixTarget string                `json:"fixtarget"` // <file> · <symbol or section>
	Runs      int                   `json:"runs"`      // verified runs
	Days      int                   `json:"days"`      // distinct UTC dates of those runs
	Projects  []WorkflowScanProject `json:"projects"`
	Quotes    []WorkflowScanQuote   `json:"quotes"`
}

type WorkflowScanProject struct {
	Name string `json:"name"`
	Runs int    `json:"runs"`
}

type WorkflowScanQuote struct {
	RunId   string `json:"runid"` // the full id
	Project string `json:"project"`
	Date    string `json:"date"` // YYYY-MM-DD
	Text    string `json:"text"`
}

type WorkflowScanVerdict struct {
	Id         string `json:"id"`
	Verdict    string `json:"verdict"` // suggest | covered | declined
	Note       string `json:"note,omitempty"`
	File       string `json:"file,omitempty"`
	Where      string `json:"where,omitempty"`
	FixProject string `json:"fixproject,omitempty"`
	Edit       string `json:"edit,omitempty"` // the drafted change as +/- lines
	DeclinedAt int    `json:"declinedat,omitempty"`
}

// RunLand is where a run's branch stands on its way back into the branch it started from.
type RunLand struct {
	State  string   `json:"state"`            // pending | queued | resolving | landed | held
	Reason string   `json:"reason,omitempty"` // why it is held
	Commit string   `json:"commit,omitempty"` // the merge commit
	Notes  []string `json:"notes,omitempty"`  // what the landed result was not verified against, e.g. a moved base
	// Tip is the wave/<runId> commit the land merged, kept because the land deletes the branch: the evidence seal
	// proves Commit is the run's merge by it.
	Tip string `json:"tip,omitempty"`
	// Dismissed is the human dropping a held land's attention item. A retry writes a fresh RunLand, so a new
	// hold shows again.
	Dismissed bool `json:"dismissed,omitempty"`
	// Dirty is a hold made only by another session's or the human's work in the checkout (uncommitted changes, or a
	// merge, rebase or cherry-pick stopped in the middle): the engine lands the run by itself once it is gone.
	Dirty bool `json:"dirty,omitempty"`
	// Force is a held land that was asked to go past a failed final stage, so the engine's retry of it does too. It
	// says nothing about carrying edits: a carry is one press's own list (CommandLandRunData.Carry) and is never
	// saved here, so a retry never carries.
	Force bool `json:"force,omitempty"`
	// Overlap is the files whose unsaved edits in the checkout hold the land: unstaged edits to files the run also
	// changes. Set only on a hold made by those edits (the checkout's precheck, a clash under a carrying press, and
	// the re-read guard that finds a file changed while the land carried it); empty on every other hold. The UI
	// shows Land anyway exactly when it is non-empty, and the confirm names these files.
	Overlap []string `json:"overlap,omitempty"`
	// QueuedTs is when a queued land asked for its project's turn; the line is in this order. A land that goes back
	// in line (its turn found the checkout claimed, or its resolver finished) keeps its first QueuedTs.
	QueuedTs int64 `json:"queuedts,omitempty"`
	// Resolver is the run id of the session merging the base into wave/<run> while State is resolving, and
	// ResolverTs when it started. ResolverTried stays set on every later RunLand of the run: one resolver per land.
	Resolver      string   `json:"resolver,omitempty"`
	ResolverTs    int64    `json:"resolverts,omitempty"`
	ResolverTried bool     `json:"resolvertried,omitempty"`
	Conflicts     []string `json:"conflicts,omitempty"` // the files the base merge conflicted in
	// Fixture marks a land a CDP scenario seeded to draw its state: the land driver never tends it. Only
	// scripts/cdp/scenarios.mjs writes it, through object.UpdateObject.
	Fixture bool `json:"fixture,omitempty"`
}

// TaskNode.ModelSource values: who set the task's RunSpec model.
const (
	TaskModelSource_Plan       = "plan"
	TaskModelSource_Reviewer   = "reviewer"
	TaskModelSource_Owner      = "owner"
	TaskModelSource_Escalation = "escalation"
)

// TaskNode is one unit of work in a TaskGroup DAG. State is derived by the engine
// (pkg/orchestrate), never hand-set — mirrors the RunStatus discipline.
type TaskNode struct {
	ID          string   `json:"id"` // "t-1", unique within the group
	Label       string   `json:"label,omitempty"`
	Description string   `json:"description,omitempty"` // plan context for the child (pins decisions the child must not re-ask)
	Deps        []string `json:"deps,omitempty"`
	Chunks      []string `json:"chunks,omitempty"`    // labels of the dag's effort chunks this task closes when it lands
	Gate        bool     `json:"gate,omitempty"`      // halt the DAG at completion for review
	State       string   `json:"state"`               // pending|ready|running|stalled|reviewing|review-failed|done|failed|cancelled|skipped|blocked-merge|verifying|verify-failed
	RunID       string   `json:"runid,omitempty"`     // child run once spawned
	SpawnedTs   int64    `json:"spawnedts,omitempty"` // when RunID's worker was spawned (UnixMilli), restamped each attempt
	Released    bool     `json:"released,omitempty"`  // gate released by human approval
	Merged      bool     `json:"merged,omitempty"`    // successful squash-merge back into the project branch
	RunSpec     RunSpec  `json:"runspec,omitempty"`
	// ModelSource is who set RunSpec's model: plan | reviewer | owner | escalation (TaskModelSource_*). Empty is
	// a typed-JSON RunSpec pin, or no pin at all. On a group not on Reviewer picks, a plan or reviewer pin is ignored.
	ModelSource string `json:"modelsource,omitempty"`
	// PickReason is the plan reviewer's one-line reason for its pick. Kept after the owner changes the pick, so
	// the panel can still say why the reviewer chose it.
	PickReason string `json:"pickreason,omitempty"`
	// LastActivity is the newest observed child transcript write (UnixMilli). The watchdog flags a
	// running task stalled when this goes quiet past the stall threshold; 0 = never observed.
	LastActivity int64 `json:"lastactivity,omitempty"`
	// CPUSample is the child's process-tree CPU time (ms), read on every tick while the task runs (throttled),
	// and CPUSampleTs when (UnixMilli). The next reading compares against it: a worker sitting in a
	// foreground test run writes nothing but its tree is busy.
	CPUSample   int64 `json:"cpusample,omitempty"`
	CPUSampleTs int64 `json:"cpusamplets,omitempty"`
	// BusyTs is the last CPU sample that showed the worker's tree working (UnixMilli). It is kept apart from
	// LastActivity, which is the transcript's, so status can tell a long command from silence.
	BusyTs int64 `json:"busyts,omitempty"`
	// AskTs is the last tick that found the worker waiting on an ask (UnixMilli). The wait is quiet by design,
	// so every stall clock runs from here: an answered worker gets a whole threshold, not what the wait left.
	AskTs int64 `json:"askts,omitempty"`
	// LatestTool is the worker's in-progress tool call from its status hook, "" between calls.
	LatestTool string `json:"latesttool,omitempty"`
	// ProgressHash is the worktree's last fingerprint and ProgressTs when it last changed (seeded at spawn): a
	// worker can write its transcript for an hour while its tree stays put, and liveness alone calls that healthy.
	// ProgressCheckTs throttles the git probe to once per check interval.
	ProgressHash    string `json:"progresshash,omitempty"`
	ProgressTs      int64  `json:"progressts,omitempty"`
	ProgressCheckTs int64  `json:"progresscheckts,omitempty"`
	// SuspectTs is when the task was last flagged as busy but not progressing, 0 while the stagnation flag is
	// armed, so one stuck stretch wakes the lead once; a tree change re-arms it. SuspectReason is the flag's text.
	SuspectTs     int64  `json:"suspectts,omitempty"`
	SuspectReason string `json:"suspectreason,omitempty"`
	// StallRetries counts the times the engine retried this task itself after it stalled with no live
	// lead to judge it; MaxAutoStallRetries in orchestrate caps it.
	StallRetries int `json:"stallretries,omitempty"`
	// FirstActivity is the FIRST observed child transcript write (UnixMilli), stamped once and never
	// revised. Against the task-spawned row it measures how long a child took to produce anything at
	// all, which is the span that separates environment setup from cold orientation; 0 = not yet
	// observed. It is an upper bound, not the true first token: the watchdog samples an mtime.
	FirstActivity int64 `json:"firstactivity,omitempty"`
	// ToldTs is the transcript time of the newest message the human typed into the child's own session that
	// the owning run already records as task-told, so each message is recorded once; 0 = none yet.
	ToldTs int64 `json:"toldts,omitempty"`
	// Attempts counts the failures in a row, of any kind, since the task last succeeded or a human retried or
	// escalated it.
	Attempts int `json:"attempts,omitempty"`
	// LastFailureKind is the classifier output for the latest failed attempt.
	LastFailureKind string `json:"lastfailurekind,omitempty"`
	// Escalations is the judged-hop count; one is the terminal cap for this phase.
	Escalations    int    `json:"escalations,omitempty"`
	CleanupPending bool   `json:"cleanuppending,omitempty"`
	CleanupError   string `json:"cleanuperror,omitempty"`
	// CleanupAttempts counts consecutive failed worktree removals; past the cap the debt stops blocking
	// the dag from finishing. Reset on success and when a merge lands.
	CleanupAttempts int `json:"cleanupattempts,omitempty"`
	// VerifyError is why the plan's Verify failed after this task merged: the exit code or the timeout,
	// then the tail of the command's output. Cleared when Verify passes.
	VerifyError string `json:"verifyerror,omitempty"`
	// VerifyOutput is the tail of the plan's Verify output, kept on a pass as well as a failure so a human
	// can read the gate. Cleared when the task's Verify is re-run.
	VerifyOutput string `json:"verifyoutput,omitempty"`
	// VerifyStartedTs is when the task last moved to verifying (UnixMilli); the UI ticks elapsed from it.
	VerifyStartedTs int64 `json:"verifystartedts,omitempty"`
	// VerifyDeferred marks a lane tip whose merge ran no Verify of its own because it was the last to land: the
	// final stage's Verify judges that same tree. Cleared when that Verify passes, which is when the lane's
	// chunks close.
	VerifyDeferred bool `json:"verifydeferred,omitempty"`
	// MergeError is why git refused this lane's squash merge, for a refusal that is not a conflict (a
	// conflict leaves the tree mid-merge and is its own state). MergeFailures is the consecutive count
	// of those refusals; the automatic path stops retrying and blocks at the limit. Both are cleared
	// when the merge lands.
	MergeError    string `json:"mergeerror,omitempty"`
	MergeFailures int    `json:"mergefailures,omitempty"`
	// The review loop (spec 2026-09-23-orchestrator-review-and-lead-link): a worker's finished commit is judged
	// by a reviewer before the task counts as done. ReviewRunID is the reviewer's child run while the task is
	// reviewing, ReviewSpawnedTs when it was spawned (UnixMilli; the review timeout runs from it), and
	// ReviewRespawns how many of this round's reviewers were replaced after ending without a verdict.
	ReviewRunID     string `json:"reviewrunid,omitempty"`
	ReviewSpawnedTs int64  `json:"reviewspawnedts,omitempty"`
	ReviewRespawns  int    `json:"reviewrespawns,omitempty"`
	// ReviewRound counts failed reviews; at the limit the lead judges the task.
	ReviewRound int `json:"reviewround,omitempty"`
	// ReviewVerdict (pass | fail), ReviewNote (the summary, the findings, or why the review itself failed),
	// ReviewDownstream (what later tasks must know, from a pass) and ReviewDownstreamFor (the tasks the reviewer
	// named for it, which the engine delivers it to) are the latest review's outcome. ReviewUnverified is a
	// pass's caveat: a check the task asked for that was not done, printed whole to the lead.
	ReviewVerdict       string   `json:"reviewverdict,omitempty"`
	ReviewNote          string   `json:"reviewnote,omitempty"`
	ReviewDownstream    string   `json:"reviewdownstream,omitempty"`
	ReviewUnverified    string   `json:"reviewunverified,omitempty"`
	ReviewDownstreamFor []string `json:"reviewdownstreamfor,omitempty"`
	// ReviewBase is the commit the task's first reviewed attempt started from, so a fix after a failed round
	// is judged together with the work it fixes; ReviewCommit is the worker commit the latest verdict judged.
	ReviewBase   string `json:"reviewbase,omitempty"`
	ReviewCommit string `json:"reviewcommit,omitempty"`
	// LeadGuidance is the lead's note for the attempt after a sendback, LeadNotes what the lead added with
	// `dag amend` before the task started, and LeadTold what the lead typed with `dag tell` that the scan
	// for the human's messages has not matched yet.
	LeadGuidance string   `json:"leadguidance,omitempty"`
	LeadNotes    []string `json:"leadnotes,omitempty"`
	LeadTold     []string `json:"leadtold,omitempty"`
}

// RunSpec is the child-run launch form a task wants (runtime/mode/goal override).
type RunSpec struct {
	Runtime string `json:"runtime,omitempty"` // harness; empty = run default
	Model   string `json:"model,omitempty"`   // exact model id; empty = runtime default
	Mode    string `json:"mode,omitempty"`    // quick | pipeline | orchestrator
	Goal    string `json:"goal,omitempty"`    // per-task goal; empty = task label
}

// TaskGroup is the persisted DAG attached to an orchestrator run (oref dag:<id>).
type TaskGroup struct {
	OID           string     `json:"oid"`
	Version       int        `json:"version"`
	ID            string     `json:"id"`        // == OID
	RunID         string     `json:"runid"`     // owning orchestrator run
	ChannelId     string     `json:"channelid"` // owning run's channel (run lookups are channel-scoped)
	Title         string     `json:"title,omitempty"`
	Parallelism   int        `json:"parallelism"`
	Tasks         []TaskNode `json:"tasks"`
	Status        string     `json:"status"`                  // awaiting-plan|running|awaiting-review|blocked|paused|done|cancelled (derived)
	Failures      int        `json:"failures"`                // consecutive task failures; circuit-break at 3
	WorkerRoute   *RoutePin  `json:"workerroute,omitempty"`   // default worker route (nil = inherit owner); task RunSpec wins
	ReviewerPicks bool       `json:"reviewerpicks,omitempty"` // the plan reviewer picks task models (false = the WorkerRoute rule stands)
	ReviewerRoute *RoutePin  `json:"reviewerroute,omitempty"` // route for task reviewers and stage sessions (nil = the lead's route)
	// route for the plan review's second pass and follow-up reviewers (nil = claude/sonnet)
	LightReviewerRoute *RoutePin   `json:"lightreviewerroute,omitempty"`
	Autonomous         bool        `json:"autonomous,omitempty"` // the lead answers what would otherwise reach the human
	MergeRequired      bool        `json:"mergerequired,omitempty"`
	CreatedTs          int64       `json:"createdts"`
	UpdatedTs          int64       `json:"updatedts"`
	Meta               MetaMapType `json:"meta"`

	// historical: slice 5c removed the plan gate; kept so a stored dag still decodes as it was written.
	PlanGate       bool  `json:"plangate,omitempty"`
	PlanApprovedTs int64 `json:"planapprovedts,omitempty"`

	// NotifiedCondition is the condition the lead was last woken about (the status, plus the gate task
	// or blocking kind it is about). Engine bookkeeping: it is what keeps a re-entered Schedule from
	// re-announcing a condition that has not changed. Kept in its own block so its name does not
	// rewiden the alignment of every field above it.
	NotifiedCondition string `json:"notifiedcondition,omitempty"`

	// PausedTs is when the dag was paused with its run (Unix ms); 0 while it runs. Status reads paused while it is
	// set, unless the dag is done or cancelled. It is set in the same write that marks the dag's runs, before any
	// of its agents or commands is stopped, so every exit a stop causes already finds the dag paused.
	PausedTs int64 `json:"pausedts,omitempty"`

	// Usage is the run's tokens per session and model (jarvis.RunUsage), totalled once when the dag is done.
	Usage []UsageRow `json:"usage,omitempty"`

	// Verify, Setup and Check are the plan's commands (jarvis.PlanFormat). Setup runs in each new task
	// worktree before its worker spawns; Verify runs where lanes land after each squash merge, scoped by
	// ARC_VERIFY_CHANGED (but not after the last one, which the final stage judges), and once unscoped in the
	// final stage; Check
	// is a fast whole-project static check each worker runs itself instead of Verify. All three are empty
	// for a dag submitted as JSON, which is then prepared by nobody and reported unverified.
	Verify string `json:"verify,omitempty"`
	Setup  string `json:"setup,omitempty"`
	Check  string `json:"check,omitempty"`
	// BaseCheck is the plan's Check run once on the commit the lanes start from, at submit, before any task.
	// A failure there is the base's, not a task's. Nil for a dag with no Check.
	BaseCheck *BaseCheck `json:"basecheck,omitempty"`

	// FinalCmd is the plan's Final command, run once on the merged result by the final stage; Prototype is the
	// design canvas path the final verifier compares against. Both empty when the plan names none.
	FinalCmd  string `json:"finalcmd,omitempty"`
	Prototype string `json:"prototype,omitempty"`

	// Preamble is the plan's header prose (jarvis.Plan.Preamble): everything before the first task other
	// than the title and the Verify/Setup/Check lines. Every worker's prompt carries it, so a rule stated
	// once in the header reaches every task instead of only whichever task happens to read the plan file.
	Preamble string `json:"preamble,omitempty"`

	// EffortOID is the effort tracker (jarvis.Plan.EffortOID) whose chunks the tasks' Chunks name. When a
	// task's merge passes Verify the engine marks those chunks done there.
	EffortOID string `json:"effortoid,omitempty"`

	// PlanPath and SpecPath are the plan a dag was submitted from and the spec it implements. A branch-landed
	// dag commits both on its branch at submit and keeps them repo-relative, so each reader resolves them in
	// its own tree. A checkout-landed dag keeps them absolute and uncommitted in the project checkout until
	// its first squash merge, which stages both so the docs land with the work they describe. Empty for a dag
	// submitted as JSON.
	PlanPath string `json:"planpath,omitempty"`
	SpecPath string `json:"specpath,omitempty"`

	// PlanReview is the engine's review of the spec and plan at submit. Nothing dispatches until it has
	// passed or the lead accepted it on the human's word. Nil for a dag submitted as JSON.
	PlanReview *PlanReviewStage `json:"planreview,omitempty"`

	// Final is the stage that judges the merged result once every task landed: the plan's Check, its Final
	// command, then a verifier session. The dag is done only once it passed or came out unverified. Nil
	// until the stage first starts.
	Final *FinalStage `json:"final,omitempty"`

	// PastFinals are the finished earlier rounds of the final stage, oldest first: a fix round keeps the round it
	// fixes here instead of overwriting it.
	PastFinals []FinalStage `json:"pastfinals,omitempty"`

	// FastTrack is set once, at the first plan-file submit, when the plan has jarvis.FastTrackMaxTasks tasks or
	// fewer: a light plan review, no per-task review, and one end review of the merged diff. A fix round's added
	// tasks do not change it. Never set for a dag submitted as JSON.
	FastTrack bool `json:"fasttrack,omitempty"`
}

// PlanReviewStage is one dag's plan review: its round, the reviewer sessions judging it, and the round's merged text.
type PlanReviewStage struct {
	State     string           `json:"state"` // reviewing | passed | failed | accepted
	Round     int              `json:"round"`
	Findings  string           `json:"findings,omitempty"`  // the round's merged text: findings on a fail, summary on a pass, whole
	Reviewers []PlanReviewer   `json:"reviewers,omitempty"` // this round's sessions; empty until the round's first tick
	PlanText  string           `json:"plantext,omitempty"`  // the plan as this round's reviewers read it
	SpecText  string           `json:"spectext,omitempty"`  // the spec likewise (empty with no spec file)
	Prior     *PlanReviewPrior `json:"prior,omitempty"`     // round 2: what round 1 found, read and picked

	// Amended is set with state accepted when the light review failed and the lead's amended resubmit dispatched,
	// as against the lead proceeding on the human's word.
	Amended bool `json:"amended,omitempty"`

	// PastRounds are the earlier rounds' reviewers, oldest first; a dag stored before this field reads as one round.
	PastRounds []PlanReviewRound `json:"pastrounds,omitempty"`
}

// PlanReviewRound is a finished plan review round's reviewer sessions.
type PlanReviewRound struct {
	Round     int            `json:"round"`
	Reviewers []PlanReviewer `json:"reviewers,omitempty"`
}

// PlanReviewer is one reviewer session of a plan review round.
type PlanReviewer struct {
	Lens      string `json:"lens"`           // full | second | followup; spec | order | tests | final in stored older rounds
	State     string `json:"state"`          // reviewing | passed | failed | lost
	Text      string `json:"text,omitempty"` // its verdict text, or why it was lost
	RunID     string `json:"runid,omitempty"`
	StartedTs int64  `json:"startedts,omitempty"`
	Respawns  int    `json:"respawns,omitempty"`
}

// PlanReviewPrior is what round 1 of a plan review found, read and picked, carried into round 2.
type PlanReviewPrior struct {
	Findings string                `json:"findings"` // round 1's merged findings
	PlanText string                `json:"plantext,omitempty"`
	SpecText string                `json:"spectext,omitempty"`
	Picks    []PlanReviewPriorPick `json:"picks,omitempty"` // round 1's picks, by task id and title
}

// PlanReviewPriorPick is one round-1 model pick (not PlanReviewPick: runtimeline.ts exports that name).
type PlanReviewPriorPick struct {
	TaskId string `json:"taskid"`
	Title  string `json:"title"`
	Model  string `json:"model"`
	Reason string `json:"reason"`
}

// BaseCheck is one dag's Check on its base commit.
type BaseCheck struct {
	State  string `json:"state"`            // running | passed | failed | skipped (it could not run; Detail says why)
	Commit string `json:"commit,omitempty"` // the commit it checked
	Detail string `json:"detail,omitempty"` // the failure's reason and first failing lines
}

// FinalStage is one dag's final stage: the round it is in, where it runs, and what it found.
type FinalStage struct {
	State         string   `json:"state"`                   // checking | final | verifying | passed | unverified | failed; empty is a round not started yet
	Round         int      `json:"round"`                   // 1-based; a fix round increments it
	Tree          string   `json:"tree,omitempty"`          // where it runs
	Commit        string   `json:"commit,omitempty"`        // the tree HEAD it verified
	OutDir        string   `json:"outdir,omitempty"`        // ARC_FINAL_OUT
	Detail        string   `json:"detail,omitempty"`        // the failure's output tail or defects, whole
	VerdictText   string   `json:"verdicttext,omitempty"`   // the verifier's verdict text, whole: a pass's summary or a fail's defects
	Killed        bool     `json:"killed,omitempty"`        // the failed step was killed from outside: it judged nothing, so a rerun, not a fix round, is next
	Unverified    []string `json:"unverified,omitempty"`    // what could not be verified, and why
	VerifierRunID string   `json:"verifierrunid,omitempty"` // the verifier session's child run
	Respawns      int      `json:"respawns,omitempty"`
	StartedTs     int64    `json:"startedts,omitempty"` // when the verifier session started
	Step          string   `json:"step,omitempty"`      // the command running: tree | check | verify | final; empty when none is
	StepTs        int64    `json:"stepts,omitempty"`    // when Step started
	Output        string   `json:"output,omitempty"`    // the running command's output tail
	// StepsPassed is the round's Check and Verify that passed, so a stage a restart or a pause cut off runs neither again
	StepsPassed []FinalStepPass `json:"stepspassed,omitempty"`
	// Shots is what the Final command wrote into OutDir, read once it exited
	Shots         []FinalShot `json:"shots,omitempty"`
	ShotsManifest bool        `json:"shotsmanifest,omitempty"` // Shots came from shots.json (verdicts and steps); false is a plain PNG listing

	// EndReview is a fast-track dag's review of the whole merged diff, beside the commands. Nil on the full path.
	EndReview *FinalEndReview `json:"endreview,omitempty"`
}

// FinalStepPass is a Check or Verify that passed in a final stage: it stands for that command on that commit only.
type FinalStepPass struct {
	Step   string   `json:"step"` // check | verify
	Cmd    string   `json:"cmd"`
	Commit string   `json:"commit"`
	Flaky  []string `json:"flaky,omitempty"` // the tests that Verify reported flaky
}

// FinalEndReview is a fast-track dag's review of the whole merged diff, beside the final stage's commands.
type FinalEndReview struct {
	State      string `json:"state"` // reviewing | passed | failed | lost | stopped (the human ended the stage)
	RunID      string `json:"runid,omitempty"`
	StartedTs  int64  `json:"startedts,omitempty"`
	Respawns   int    `json:"respawns,omitempty"`
	Text       string `json:"text,omitempty"`       // the summary, the findings, or why it was lost
	Unverified string `json:"unverified,omitempty"` // a pass's --unverified note
	Waiting    bool   `json:"waiting,omitempty"`    // the rest of the stage ended and its outcome waits on this verdict
	Judged     bool   `json:"judged,omitempty"`     // with Waiting: the verifier gave the rest of the stage its verdict
}

// FinalShot is one scenario of a Final command's screenshots: its files, and the steps it ran when the command
// wrote a shots.json manifest.
type FinalShot struct {
	Name  string          `json:"name"`
	Files []string        `json:"files"` // relative to FinalStage.OutDir, forward slashes
	Steps []FinalShotStep `json:"steps,omitempty"`
}

// FinalShotStep is one step of a FinalShot's scenario. Checks, when the scenario named them, are the conditions the
// step's verdict is made of: the viewer leads with the ones that failed instead of the whole state in Detail.
type FinalShotStep struct {
	Step   string           `json:"step"`
	State  string           `json:"state"` // pass | fail | skip
	Detail string           `json:"detail,omitempty"`
	Checks []FinalShotCheck `json:"checks,omitempty"`
}

// FinalShotCheck is one condition of a step: what it is about, whether it held, and what the scenario wanted and saw,
// each already written as text (a JSON value, or a phrase such as `contains "2 agreed"`).
type FinalShotCheck struct {
	Name string `json:"name"`
	Ok   bool   `json:"ok"`
	Want string `json:"want,omitempty"`
	Got  string `json:"got,omitempty"`
}

func (*TaskGroup) GetOType() string {
	return OType_Dag
}

// RunEvidence is the sealed, immutable snapshot of what a run produced, derived server-side and frozen at
// completion (SealEvidence). Presence gates the frontend completion view; it is never recomputed once set.
type RunEvidence struct {
	CapturedTs int64              `json:"capturedts"`
	Hash       string             `json:"hash"`
	Summary    string             `json:"summary,omitempty"`
	Files      []EvidenceFile     `json:"files,omitempty"`
	AddTotal   int                `json:"addtotal"`
	DelTotal   int                `json:"deltotal"`
	Verifs     []EvidenceVerif    `json:"verifs,omitempty"`
	Artifacts  []EvidenceArtifact `json:"artifacts,omitempty"`
	RuntimeMs  int64              `json:"runtimems"`         // Σ phase active spans (active compute)
	DurationMs int64              `json:"durationms"`        // wall clock (CompletedTs - CreatedTs)
	Harness    string             `json:"harness,omitempty"` // the runtime that ran the work
	Model      string             `json:"model,omitempty"`   // the model the transcript reports, else the route's pin; empty when neither is known
	Usage      []UsageRow         `json:"usage,omitempty"`   // a dag owner's tokens per session and model, the lead's wrap-up included

	// Verification is a dag owner's final-stage outcome, sealed from TaskGroup.Final.
	Verification *RunVerification `json:"verification,omitempty"`

	// Dag is a dag owner's account of its tasks, snapshotted at the seal.
	Dag *EvidenceDag `json:"dag,omitempty"`
}

// EvidenceDag is what a dag's workers reported, by task, sealed with the lead's run. Sections are whole: this is
// the record, not a prompt.
type EvidenceDag struct {
	Tasks      []EvidenceDagTask `json:"tasks,omitempty"` // dag order; done, skipped and failed tasks
	Answered   int               `json:"answered"`
	Forwarded  int               `json:"forwarded"`
	Told       []string          `json:"told,omitempty"`       // what the human typed to workers
	LeftBehind []string          `json:"leftbehind,omitempty"` // task ids whose tree is retry-cleanup
}

// EvidenceDagTask is one task's row of EvidenceDag. Done is left out; `wsh jarvis dag report` reads it.
type EvidenceDagTask struct {
	TaskId             string `json:"taskid"`
	Label              string `json:"label,omitempty"`
	State              string `json:"state"`
	Commit             string `json:"commit,omitempty"`
	ReviewRounds       int    `json:"reviewrounds,omitempty"`
	Differs            string `json:"differs,omitempty"`
	NotVerified        string `json:"notverified,omitempty"`
	ReviewerUnverified string `json:"reviewerunverified,omitempty"`
	FoundNotFixed      string `json:"foundnotfixed,omitempty"`
	ForLead            string `json:"forlead,omitempty"`      // For later tasks, only where it went to the lead
	Unstructured       string `json:"unstructured,omitempty"` // a legacy report, whole
}

// RunVerification is how the final stage judged a run's merged result.
type RunVerification struct {
	State   string   `json:"state"` // passed | unverified | failed
	Reasons []string `json:"reasons,omitempty"`
}

// UsageRow is one session's tokens on one model, for a run's per-role totals. Tokens only: prices stay in
// the frontend's single price table.
type UsageRow struct {
	Role         string `json:"role"` // lead | worker | reviewer | plan-reviewer | verifier | land-resolver
	TaskId       string `json:"taskid,omitempty"`
	Model        string `json:"model,omitempty"`
	Input        int    `json:"input"`
	Output       int    `json:"output"`
	CacheRead    int    `json:"cacheread"`
	CacheWrite   int    `json:"cachewrite"` // 5-minute writes
	CacheWrite1h int    `json:"cachewrite1h"`
	Msgs         int    `json:"msgs"`
	Missing      bool   `json:"missing,omitempty"` // the transcript could not be read
}

type EvidenceFile struct {
	Path string `json:"path"`
	Stat string `json:"stat"` // "A" | "M" | "D"
	Add  int    `json:"add"`
	Del  int    `json:"del"`
}

type EvidenceVerif struct {
	Cmd    string `json:"cmd"`
	Result string `json:"result"` // "pass" | "fail": the engine's Verify; "ran": a worker's transcript; "unknown": older evidence
	Detail string `json:"detail,omitempty"`
}

type EvidenceArtifact struct {
	Path string `json:"path"`
	Kind string `json:"kind"` // "doc" | "report" | "image" | "file"
	Size int64  `json:"size"`
}

// RunEffortRef links a Run to the Effort chunk it executes.
type RunEffortRef struct {
	EffortOID  string `json:"effortoid"`
	ChunkLabel string `json:"chunklabel"`
}

// Effort is a Wave-owned tracker for work too big for one Run: ordered chunks with statuses,
// owners, an append-only note trail, and a lightweight event log that drives ledger delta events.
// The trail is the record; Events are the delta source — never the reverse.
type Effort struct {
	OID       string        `json:"oid"`
	Version   int           `json:"version"`
	Title     string        `json:"title"`
	Project   string        `json:"project,omitempty"` // free string; "" = unscoped
	Ticket    string        `json:"ticket,omitempty"`
	Status    string        `json:"status"` // active | paused | done | archived
	ParentOID string        `json:"parentoid,omitempty"`
	Chunks    []EffortChunk `json:"chunks"` // ordered; may be empty (agents create first, plan chunks after)
	Notes     []EffortNote  `json:"notes,omitempty"`
	Events    []EffortEvent `json:"events,omitempty"` // delta-source event log (six kinds)
	CreatedTs int64         `json:"createdts"`
	UpdatedTs int64         `json:"updatedts"`
	// PinnedTs is when the effort was pinned to the Brief's cards (0 = not pinned). A pin is a view
	// preference: setting it writes no event or note and keeps UpdatedTs.
	PinnedTs int64 `json:"pinnedts,omitempty"`
	// Conductor is set while the initiative is autonomous: one long-lived agent drives it (see pkg/conductor and the
	// conductor spec). Nil for an initiative the person drives. What the conductor is doing reads off its fields.
	Conductor *EffortConductor `json:"conductor,omitempty"`
	Meta      MetaMapType      `json:"meta"`
}

func (*Effort) GetOType() string { return OType_Effort }

// EffortConductor is the record of an initiative's conductor. There is no state field: conductor.Phase reads the
// phase off HandoffTs, PausedTs, CheckIn and Finished, and Arc refuses what those say no to.
type EffortConductor struct {
	Tab     string `json:"tab"`               // the conductor's tab id
	Harness string `json:"harness,omitempty"` // the agent harness it runs on; "claude" for now
	// Machine and MachineOS are the machine its tab is on (machineid.Self and runtime.GOOS), written with Tab: the vault
	// carries the initiative to the person's other machines, where the tab does not exist. Empty on a record older than
	// the fields.
	Machine   string `json:"machine,omitempty"`
	MachineOS string `json:"machineos,omitempty"`
	Goal      string `json:"goal,omitempty"` // what `wsh effort auto --goal` said it should achieve, kept so a reopened conductor's launch prompt has it
	// the kickoff's answers, filled by the hand-off
	Done     string `json:"done,omitempty"`     // the done line
	NotDoing string `json:"notdoing,omitempty"` // the non-goals
	FailedIf string `json:"failedif,omitempty"` // the failure criteria
	Landing  string `json:"landing,omitempty"`  // "branch" | "main": where the finished work lands
	// Baseline is the initiative's chunk count at the hand-off (spec 2's doubling check-in measures against it).
	Baseline int `json:"baseline,omitempty"`
	// HandoffTs is when the kickoff was handed off, UnixMilli; 0 while the conductor is still in its kickoff.
	HandoffTs int64 `json:"handoffts,omitempty"`
	// Pending are the lines Arc owes the conductor, each starting "initiative: ", that it could not take yet. They are
	// taken off the record before they are sent and put back when the send fails, so a line goes once.
	Pending []string `json:"pending,omitempty"`
	// DueTold lists each "label|due" of a due chunk whose line is already sent, so a due chunk is told once.
	DueTold []string `json:"duetold,omitempty"`
	// PausedTs, CheckIn, Finished, Stopped, UsageUntil, Report and Planned are the brakes (spec 2): the person's pause,
	// the doubling check-in and its Stop, the usage-limit wait, and the end. conductor.Phase reads what the conductor is
	// doing off them.
	PausedTs int64 `json:"pausedts,omitempty"` // when the conductor was paused, UnixMilli; 0 when it is not. Starts are refused while it is set.
	CheckIn  bool  `json:"checkin,omitempty"`  // the conductor is stopped at its check-in (twice its Baseline in chunks), waiting for the person
	Finished bool  `json:"finished,omitempty"` // the conductor reported the initiative done (`wsh effort finish`)
	// Stopped is set when the person chose Stop at the check-in: starts stay refused until the conductor finishes, so a
	// Stop cannot be overlooked mid-turn any more than a pause can.
	Stopped bool `json:"stopped,omitempty"`
	// UsageUntil is when the usage limit the conductor (or one of its workers, or a run it started) hit resets, UnixMilli;
	// starts are refused before it. 0 when no limit is in the way.
	UsageUntil int64 `json:"usageuntil,omitempty"`
	// Report is the text of the final report the conductor finished with (`wsh effort finish --report`), capped at 20 kB.
	Report string `json:"report,omitempty"`
	// Planned are the labels of the chunks Baseline counted at the hand-off, so the check-in can name what was added
	// since (conductor.Added). Nil for a hand-off made before they were kept.
	Planned []string `json:"planned,omitempty"`
	// Branch, Worktree, BaseBranch, BaseCommit, SyncedTs, MergeHold and DiffStat are the initiative branch (spec 3):
	// set by the hand-off when the landing is "branch", cleared when the final Merge lands. Branch is the git branch
	// every chunk's run lands on, wave/init-<oid8> (orchestrate.InitiativeKey).
	Branch string `json:"branch,omitempty"`
	// Worktree is the branch's checked-out tree; each chunk's run starts in it. "" when the branch is gone.
	Worktree string `json:"worktree,omitempty"`
	// BaseBranch is the project checkout's branch at the hand-off: main merges come from it and the final Merge lands
	// into it.
	BaseBranch string `json:"basebranch,omitempty"`
	// BaseCommit is the project's HEAD at the hand-off.
	BaseCommit string `json:"basecommit,omitempty"`
	// SyncedTs is when the base was last merged into the branch, UnixMilli; 0 before the first merge.
	SyncedTs int64 `json:"syncedts,omitempty"`
	// MergeHold is why the last Merge was held, "" when it was not (or none was tried).
	MergeHold string `json:"mergehold,omitempty"`
	// DiffStat is `git diff --shortstat` of the base against the branch, written when the conductor finishes.
	DiffStat string `json:"diffstat,omitempty"`
}

type EffortChunk struct {
	Label  string `json:"label"`  // unique within the effort; reference key
	Status string `json:"status"` // pending | active | done | deferred | blocked | skipped | proposed
	// Stage is a grouping label, not a container: consecutive chunks sharing one stage render under
	// a single header. Every chunk keeps its own status and its own right to block, so nothing about
	// counts, ordering or the attention queue changes when a stage is set.
	Stage string `json:"stage,omitempty"`
	Owner string `json:"owner,omitempty"`
	// Due is a local date, "YYYY-MM-DD": from that day on, while the chunk is still open, it waits in
	// Needs you (a re-measure, a decision to revisit). A day, not a time, because that is what such a
	// decision names. Nothing fires at the date; the attention list sees it on its next read.
	Due string `json:"due,omitempty"`
	// Later marks a chunk saved for later: a passage or task kept on Jarvis until someone resolves it, not part of
	// the initiative's work. A later chunk is left out of the initiative's done/total, is never the next chunk
	// (advance, Work on, an engine run), and never enters Needs you; the Brief's Later section lists it while its
	// status is pending, active or blocked. The mark is not a status: ticking the chunk done ends it, and "Not later"
	// drops it without finishing the chunk.
	Later bool `json:"later,omitempty"`
	// Priority is how soon the chunk should open: critical | high | medium | low | information ("" when no one has
	// set it, which ranks as medium). It decides which open chunk is next (see ChunkOrderOfWork) and changes
	// nothing about the chunk's position or number. The server refuses any other value.
	Priority string `json:"priority,omitempty"`
	// BaseCommit is the project's HEAD when the chunk's text was last written against the code: when it was
	// added, renamed, or marked checked. A chunk not yet done can go stale while the code moves under it; the
	// commits since this one are what the chunk card and `wsh effort show` count. "" when the initiative had no
	// project with a git checkout at the time, or the chunk predates the field.
	BaseCommit string         `json:"basecommit,omitempty"`
	WorkRefs   []ChunkWorkRef `json:"workrefs,omitempty"` // runs/agent sessions currently working this chunk (populated by Task 9+)
	Notes      []EffortNote   `json:"notes,omitempty"`    // append-only trail
	// Design is the approved design or plan this chunk keeps (Save for later on an Approve or a Handoff card): the paths
	// New run starts from. Nil on every chunk that holds none. Only the ops addChunk and setChunkDesign write it; renaming,
	// moving or editing the chunk leaves it as it was.
	Design    *SavedDesign `json:"design,omitempty"`
	UpdatedTs int64        `json:"updatedts"`
}

// DesignBrainstorm is the brainstorm a saved design came from: the agent tab that ran it and its brainstorm.json. New
// run hands the run's id back to that tab, and a second save of the same brainstorm finds the chunk by the path.
type DesignBrainstorm struct {
	Tab  string `json:"tab"`  // the brainstorming agent's tab id
	Path string `json:"path"` // the absolute path of its brainstorm.json
}

// SavedDesign is what an approved design keeps on a chunk (EffortChunk.Design). Only paths are kept, never the files'
// text, and saving commits nothing to git. Paths are absolute; every part but SavedTs is optional, since a plan from a
// Handoff card may have no brainstorm and a design may have no plan.
type SavedDesign struct {
	Title      string            `json:"title,omitempty"`   // the design's or the plan's own title: the chunk's label may be cut, numbered or renamed
	Project    string            `json:"project,omitempty"` // the agent's project name: the initiative may be another project's
	Spec       string            `json:"spec,omitempty"`
	Plan       string            `json:"plan,omitempty"`
	Board      string            `json:"board,omitempty"`
	Shape      string            `json:"shape,omitempty"` // quick | orchestrator
	Brainstorm *DesignBrainstorm `json:"brainstorm,omitempty"`
	SavedTs    int64             `json:"savedts"` // UnixMilli
}

// Clone is a copy that shares nothing with d (nil for nil): the stores copy a chunk's design so a caller's change never
// reaches the cache or the other side of a merge.
func (d *SavedDesign) Clone() *SavedDesign {
	if d == nil {
		return nil
	}
	c := *d
	if d.Brainstorm != nil {
		b := *d.Brainstorm
		c.Brainstorm = &b
	}
	return &c
}

// ChunkWorkRef links live work to a chunk. Advisory, never causal: nothing auto-ticks on detach.
type ChunkWorkRef struct {
	Kind string `json:"kind"` // "run" | "agent"
	ORef string `json:"oref"` // "run:<oid>" | "agent:<tabid>"
	Ts   int64  `json:"ts"`
}

type EffortNote struct {
	Ts     int64  `json:"ts"`
	Text   string `json:"text"`
	Edited bool   `json:"edited,omitempty"`
	// Author is who wrote the note: "you" from the cockpit, "agent" from `wsh effort` in a terminal.
	// Empty on notes written before authorship was recorded; those render without one.
	Author string `json:"author,omitempty"`
	// Session and Run are the agent session ("agent:<tabid>") and the run ("run:<oid>") an agent note
	// came from, when they resolve. They back "open agent session ↗" and the run report on the card.
	Session string `json:"session,omitempty"`
	Run     string `json:"run,omitempty"`
	// Conversation is the id of the conversation the note came from (the stem of the transcript file, the
	// SessionActivity.id that reopening a past session takes). Unlike Session it survives the tab: Ask agent on a
	// later chunk finds the live agent by it, and resumes the session by it once the tab is gone. Empty on notes
	// written before the field, and on notes with no conversation behind them.
	Conversation string `json:"conversation,omitempty"`
}

type EffortEvent struct {
	Ts    int64  `json:"ts"`
	Kind  string `json:"kind"`            // effort-created | chunk-done | chunk-added | chunk-status | effort-status | effort-note
	Label string `json:"label,omitempty"` // chunk label for chunk-level events, "" for effort-level
	Text  string `json:"text,omitempty"`
}

// JarvisProfile is a resolved (or the global) Jarvis profile: the principles (free-text judgment;
// injected into worker/orchestrator/quick prompts and the Gatekeeper) plus the engine's launch defaults.
type JarvisProfile struct {
	Principles  PrincipleList `json:"principles,omitempty"`
	DefaultMode string        `json:"defaultmode,omitempty"` // pipeline | orchestrator (empty = pipeline)
	// Parallelism is the engine width a new run defaults to. 0 = let the lead choose, which is what
	// every profile written before this field has.
	Parallelism int `json:"parallelism,omitempty"`
	// WorkerRoute is the default route for engine children of a new run (nil = inherit the lead).
	WorkerRoute *RoutePin `json:"workerroute,omitempty"`
	// ReviewerPicks defaults a new run to Reviewer picks: the plan reviewer picks each task's model. false = the
	// WorkerRoute rule stands. Never set with WorkerRoute.
	ReviewerPicks bool `json:"reviewerpicks,omitempty"`
	// ReviewerRoute is the default route for a new run's task reviewers and stage sessions (nil = the lead's route).
	ReviewerRoute *RoutePin `json:"reviewerroute,omitempty"`
	// LightReviewerRoute is the default route for a new run's plan review second pass and follow-up reviewers (nil = claude/sonnet).
	LightReviewerRoute *RoutePin `json:"lightreviewerroute,omitempty"`
	// Landing is where an engine run's lanes land: checkout | branch (empty = branch).
	Landing string `json:"landing,omitempty"`
	// Autonomous defaults a new orchestrator run's Approvals to Autonomous (false = Ask me).
	Autonomous bool `json:"autonomous,omitempty"`
}

// ProfileOverride is a channel's per-project override, stored as JSON on channel meta. Pointer fields:
// nil = inherit the global section, non-nil = replace it (section-level resolution).
type ProfileOverride struct {
	Principles  *PrinciplePatch `json:"principles,omitempty"`
	Route       *RoutePin       `json:"route,omitempty"`
	DefaultMode *string         `json:"defaultmode,omitempty"`
	Parallelism *int            `json:"parallelism,omitempty"`
	WorkerRoute *RoutePin       `json:"workerroute,omitempty"`
	// ReviewerPicks is one section with WorkerRoute: when either is non-nil, both come from the override, and
	// nil here then reads as false.
	ReviewerPicks *bool     `json:"reviewerpicks,omitempty"`
	ReviewerRoute *RoutePin `json:"reviewerroute,omitempty"`
	// LightReviewerRoute: nil = inherit the global section (whose nil = claude/sonnet).
	LightReviewerRoute *RoutePin `json:"lightreviewerroute,omitempty"`
	Landing            *string   `json:"landing,omitempty"`
	Autonomous         *bool     `json:"autonomous,omitempty"`
}

type Channel struct {
	OID         string      `json:"oid"`
	Version     int         `json:"version"`
	Name        string      `json:"name"`
	ProjectPath string      `json:"projectpath,omitempty"`
	CreatedTs   int64       `json:"createdts"`
	Meta        MetaMapType `json:"meta"`
}

func (*Channel) GetOType() string {
	return OType_Channel
}

// UserNote is a note an agent or the user wrote for the user to read later: a notes/<id>.md file in the
// vault (pkg/notestore), not a stored object.
type UserNote struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Body  string `json:"body,omitempty"` // markdown
	Day   string `json:"day"`            // the day it was added, YYYY-MM-DD
	// where it was written, from the file's frontmatter: the project's name and the agent conversation's id (the
	// Claude session id a `session:<id>` address reopens). Empty for a note written by hand or by `wsh note add`.
	Project string `json:"project,omitempty"`
	Session string `json:"session,omitempty"`
}

func (t *Tab) GetBlockORefs() []ORef {
	rtn := make([]ORef, 0, len(t.BlockIds))
	for _, blockId := range t.BlockIds {
		rtn = append(rtn, ORef{OType: OType_Block, OID: blockId})
	}
	return rtn
}

type FileDef struct {
	Content string         `json:"content,omitempty"`
	Meta    map[string]any `json:"meta,omitempty"`
}

type BlockDef struct {
	Files map[string]*FileDef `json:"files,omitempty"`
	Meta  MetaMapType         `json:"meta,omitempty"`
}

type RuntimeOpts struct {
	TermSize TermSize `json:"termsize,omitempty"`
	WinSize  WinSize  `json:"winsize,omitempty"`
}

type Point struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type WinSize struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

type Block struct {
	OID         string       `json:"oid"`
	ParentORef  string       `json:"parentoref,omitempty"`
	Version     int          `json:"version"`
	RuntimeOpts *RuntimeOpts `json:"runtimeopts,omitempty"`
	Meta        MetaMapType  `json:"meta"`
	SubBlockIds []string     `json:"subblockids,omitempty"`
}

func (*Block) GetOType() string {
	return OType_Block
}

type MainServer struct {
	OID           string      `json:"oid"`
	Version       int         `json:"version"`
	Meta          MetaMapType `json:"meta"`
	JwtPrivateKey string      `json:"jwtprivatekey"` // base64
	JwtPublicKey  string      `json:"jwtpublickey"`  // base64
}

func (*MainServer) GetOType() string {
	return OType_MainServer
}

func AllWaveObjTypes() []reflect.Type {
	return []reflect.Type{
		reflect.TypeOf(&Client{}),
		reflect.TypeOf(&Window{}),
		reflect.TypeOf(&Workspace{}),
		reflect.TypeOf(&Tab{}),
		reflect.TypeOf(&Channel{}),
		reflect.TypeOf(&Block{}),
		reflect.TypeOf(&MainServer{}),
		reflect.TypeOf(&Run{}),
		reflect.TypeOf(&ChannelMessage{}),
		reflect.TypeOf(&Effort{}),
		reflect.TypeOf(&TaskGroup{}),
	}
}

type TermSize struct {
	Rows int `json:"rows"`
	Cols int `json:"cols"`
}
