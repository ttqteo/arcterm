// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// used for shared datastructures
package baseds

import "slices"

type LinkId int32

const NoLinkId = 0

type RpcInputChType struct {
	MsgBytes      []byte
	IngressLinkId LinkId
}

type Badge struct {
	BadgeId   string  `json:"badgeid"` // must be a uuidv7
	Icon      string  `json:"icon"`
	Color     string  `json:"color,omitempty"`
	Priority  float64 `json:"priority"`
	PidLinked bool    `json:"pidlinked,omitempty"`
}

type BadgeEvent struct {
	ORef      string `json:"oref"`
	Clear     bool   `json:"clear,omitempty"`
	ClearAll  bool   `json:"clearall,omitempty"`
	ClearById string `json:"clearbyid,omitempty"`
	Badge     *Badge `json:"badge,omitempty"`
}

const (
	AgentState_Working = "working"
	AgentState_Waiting = "waiting"
	// AgentState_Asking is a pending question (AskUserQuestion) — distinct from Waiting
	// (a generic Notification nudge) so the cockpit can surface it as "asking", not "working".
	AgentState_Asking = "asking"
	AgentState_Idle   = "idle"
)

// Claude Code hook events, as AgentStatusData.Hook names the one behind a report.
const (
	AgentHook_UserPromptSubmit = "UserPromptSubmit"
	AgentHook_PreToolUse       = "PreToolUse"
	AgentHook_PostToolUse      = "PostToolUse"
	AgentHook_Stop             = "Stop"
	AgentHook_Notification     = "Notification"
	AgentHook_SessionStart     = "SessionStart"
	// AgentHook_StopFailure ends a turn an API error cut off, in place of Stop: a usage limit, an auth failure
	AgentHook_StopFailure = "StopFailure"
)

// Report kinds that are no Claude Code hook, carried in AgentStatusData.Hook for the reports a turn's end must tell
// apart from a Stop.
const (
	// AgentHook_Compaction marks the reports of a compaction from a reporter that has no SessionStart for it (pi's
	// session_before_compact, session_compact and session_compact_failed, through `wsh agentstatus --compaction`):
	// its idle ends the compaction, not a turn.
	AgentHook_Compaction = "Compaction"
	// AgentHook_ProcessExit marks the idle the block controller publishes when an agent's process exits: the agent
	// stopped, whether or not its turn had ended.
	AgentHook_ProcessExit = "ProcessExit"
	// AgentHook_ScreenDialog marks the waiting wavesrv publishes when the cockpit reads a dialog on the screen of a Claude
	// agent it read as working over a safeguards retry: the retry was flagged too, and Claude Code's "Session paused"
	// menu waits on the person (wshserver_safeguards.go).
	AgentHook_ScreenDialog = "ScreenDialog"
)

// EffortLevels are the reasoning effort levels Claude Code takes (its --effort and /effort), lowest first: the levels
// a hook reports (AgentStatusData.Effort) and `wsh agents start --effort` accepts.
var EffortLevels = []string{"low", "medium", "high", "xhigh", "max"}

// IsEffortLevel says level is one of EffortLevels, as written (lowercase, no spaces).
func IsEffortLevel(level string) bool {
	return slices.Contains(EffortLevels, level)
}

// AgentDetail_Compacting is the Detail of a typed /compact's PreCompact report, which Chat reads as "Compacting…"
// (COMPACTING_ACTIVITY in frontend/app/view/agents/chatmodel.ts); the SessionStart after the compaction clears it
const AgentDetail_Compacting = "compacting"

// StopFailureDetail_UsageLimit is the Detail of a StopFailure report whose error is the rate limit: the account hit
// its usage limit. pkg/runpause pauses the run such a worker belongs to until the limit resets.
const StopFailureDetail_UsageLimit = "Stopped at the usage limit"

// AgentUsage is an optional usage snapshot carried on AgentStatusData, sourced from the Claude
// Code statusLine JSON. Like the usage delta it rides a stateless (State-empty) Persist:0 event.
// The rate-limit fields are pointers because they are populated only for Claude.ai Pro/Max sessions
// and may be independently absent — nil means "unknown", which must render differently from 0%.
type AgentUsage struct {
	ContextPct    float64  `json:"contextpct,omitempty"`    // context_window.used_percentage
	ContextMax    int      `json:"contextmax,omitempty"`    // context_window_size (200000 | 1000000)
	CostUSD       float64  `json:"costusd,omitempty"`       // cost.total_cost_usd
	FiveHourPct   *float64 `json:"fivehourpct,omitempty"`   // rate_limits.five_hour.used_percentage
	FiveHourReset *int64   `json:"fivehourreset,omitempty"` // rate_limits.five_hour.resets_at (epoch seconds)
	WeekPct       *float64 `json:"weekpct,omitempty"`       // rate_limits.seven_day.used_percentage
	WeekReset     *int64   `json:"weekreset,omitempty"`     // rate_limits.seven_day.resets_at (epoch seconds)
	Account       string   `json:"account,omitempty"`       // the Claude account the reporting session runs on (ARC_CLAUDE_ACCOUNT); "" = Default
}

// AgentStatusData is the payload of Event_AgentStatus. ORef is the block (or tab)
// the status applies to; State is one of the AgentState_* constants. When Usage is
// non-nil the event carries a usage snapshot, in which case State may be empty.
type AgentStatusData struct {
	ORef      string `json:"oref"`
	State     string `json:"state"`
	Detail    string `json:"detail,omitempty"`
	Agent     string `json:"agent,omitempty"`
	Model     string `json:"model,omitempty"`
	Cwd       string `json:"cwd,omitempty"`
	SessionID string `json:"sessionid,omitempty"`
	Provider  string `json:"provider,omitempty"`
	Title     string `json:"title,omitempty"`     // agent's ai-title (task summary), used as the sidebar label
	Step      string `json:"step,omitempty"`      // idle: the "n/m" part its last message stopped on, e.g. "1/3"
	Committed bool   `json:"committed,omitempty"` // idle: its last turn ended on a git commit (offers Close)
	Edited    bool   `json:"edited,omitempty"`    // idle: its last turn changed files no later commit took (offers Ship)
	// Question (idle): its last message ends on a question written in prose, not asked through a tool, so it waits on
	// a reply all the same (chatsuggest.EndsWithQuestion, as Chat reads it). The rail's "asking" jump counts it.
	Question bool `json:"question,omitempty"`
	// Woken (idle): a background task's <task-notification> started its last turn, not a message from you or arcterm.
	// One after a turn already unread adds nothing to the agent's unread count (unreadagents.ts nextUnread).
	Woken bool `json:"woken,omitempty"`
	// Notice (idle): Arc's notice of a brainstorm's run (`brainstorm: run <id>`, `brainstorm: queued <id>`) or of its Save
	// for later (`brainstorm: saved <initiative>`) started its last turn, which the agent only writes down or stops on.
	// Such a turn never adds to the agent's unread count.
	Notice         bool        `json:"notice,omitempty"`
	TranscriptPath string      `json:"transcriptpath,omitempty"`
	Ts             int64       `json:"ts"`
	Usage          *AgentUsage `json:"usage,omitempty"`
	// Hook is the Claude Code hook event behind a report (AgentHook_*); from any other reporter it is empty, or one of
	// the kinds that are no hook (AgentHook_Compaction, AgentHook_ProcessExit)
	Hook string `json:"hook,omitempty"`
	// ToolKey is set only on a PostToolUse report: agentperm.ToolKey of the tool that ran, which retires the
	// permission request that granted it (the PermissionRequest payload has no tool_use_id to match on)
	ToolKey string `json:"toolkey,omitempty"`
	// Effort is the reasoning effort (low, medium, high, xhigh, max) a Claude hook inside a turn reports; empty when
	// the event carries none, which leaves the last one known standing (Chat's model chip names it)
	Effort string `json:"effort,omitempty"`
	// Ended marks the report of a session's end: the agent exited and its shell keeps running, so the roster stops
	// listing it. Idle, and set only by a Claude SessionEnd; the next prompt of a relaunched agent reports without it.
	Ended bool `json:"ended,omitempty"`
	// NotificationType is the notification_type of Claude Code's Notification hook; only that hook sets it
	NotificationType string `json:"notificationtype,omitempty"`
	// Safeguard is set while the session runs on the model Claude's safeguards moved it to. Only a report that names
	// the model carries it, so one with a Model and no Safeguard says the session is off that model again.
	Safeguard *AgentSafeguardSwitch `json:"safeguard,omitempty"`
	// CompactTokens is what a compaction left in the context window, in tokens: agent-hook sets it on the SessionStart of
	// a compaction (source compact), from the transcript's compact_boundary record, and wavesrv carries it on the reports
	// that follow until the session's next tool call or turn end (wshserver_compacttokens.go). Claude Code's own measure
	// still reads the size from before the compaction until then, so every context meter prefers this one while it is set.
	CompactTokens int `json:"compacttokens,omitempty"`
}

// AgentSafeguardSwitch is a switch Claude's safeguards made to a whole Claude session: after flagging it, Claude Code
// moved it from the model From to To at Ts (UnixMilli), and every turn since runs on To.
type AgentSafeguardSwitch struct {
	From string `json:"from"`
	To   string `json:"to"`
	Ts   int64  `json:"ts"`
}

// AgentPermissionRequest is one permission prompt Claude Code is showing in an agent's terminal.
// Summary is the one line the chat card shows (Bash: the command; file tools: the path; ...). Answerable says
// whether the chat may answer it with Allow (`1`); a prompt that is not (ExitPlanMode, MCP tools...) is
// answered in the terminal.
type AgentPermissionRequest struct {
	Id         string `json:"id"`
	ToolName   string `json:"toolname"`
	Summary    string `json:"summary"`
	Answerable bool   `json:"answerable"`
	// ScreenPick: the prompt is a list whose order the chat reads off the terminal (the Artifact tool's No/Yes), so
	// an Allow moves the cursor to its Yes and presses Enter instead of typing `1`
	ScreenPick bool  `json:"screenpick,omitempty"`
	Ts         int64 `json:"ts"` // UnixMilli the request was raised
}

// AgentPermissionData is the payload of Event_AgentPermission: the whole pending queue of one agent block,
// head first. Requests is always serialized: an empty queue is how the card clears.
type AgentPermissionData struct {
	ORef     string                   `json:"oref"`
	Requests []AgentPermissionRequest `json:"requests"`
}

// VolunteerData is the payload of Event_JarvisVolunteer: one thing Jarvis chose to say unprompted.
// Id and At are stamped from the FACT (a run's end time, a dossier's last-touched time), never from
// the moment of emission — the frontend watermark compares At first and breaks ties on Id, so a
// re-emitted identical fact must carry an identical pair or the creature repeats itself forever.
// Ref/Anchor are frontend navigation addresses only; they carry vault node ids and must never be
// passed to waveobj.ParseORef.
// SleptData is the payload of Event_Slept: the machine slept from From to To (UnixMilli), each within the
// watcher's tick of the real moment (pkg/sleepwatch).
type SleptData struct {
	From int64 `json:"from"`
	To   int64 `json:"to"`
}

type VolunteerData struct {
	Class      string `json:"class"` // recall | connection | loose-end
	Id         string `json:"id"`
	At         int64  `json:"at"` // UnixMilli
	Title      string `json:"title"`
	Text       string `json:"text"`
	SourceType string `json:"sourcetype,omitempty"` // dossier | decision | memory | run
	Ref        string `json:"ref,omitempty"`
	Anchor     string `json:"anchor,omitempty"`
}

type AgentAskOption struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	// Preview is a markdown string rendered beside the option list (pi's rpiv-shaped
	// preview panels, and CC's AskUserQuestion preview field); the cockpit ask UI renders it when present.
	Preview string `json:"preview,omitempty"`
}

type AgentAskQuestion struct {
	Question    string           `json:"question"`
	Header      string           `json:"header,omitempty"`
	MultiSelect bool             `json:"multiselect,omitempty"`
	Options     []AgentAskOption `json:"options,omitempty"`
}

// AgentAskData is the payload of Event_AgentAsk. ORef is the block the ask applies to;
// AskId keys the pending request in the agentask registry (for routing the answer back).
// A Cleared event (same ORef+AskId, Cleared=true, no questions) removes a resolved/cancelled ask.
type AgentAskData struct {
	ORef      string             `json:"oref"`
	AskId     string             `json:"askid"`
	Questions []AgentAskQuestion `json:"questions,omitempty"`
	Ts        int64              `json:"ts,omitempty"` // UnixMilli the ask was raised (for the "asking · 4m" age)
	Cleared   bool               `json:"cleared,omitempty"`
	// Prose marks a projected bare-prose question (pi prose bridge); the FE submits chip
	// labels as text answers instead of picker indexes.
	Prose bool `json:"prose,omitempty"`
	// Note says why the ask is back in front of the human (e.g. a typed answer that never cleared).
	Note string `json:"note,omitempty"`
	// Hold marks a held command's card (`wsh memgate`): its question is on arcterm's card, not in the
	// agent's terminal, so the cockpit offers the answer beside the terminal.
	Hold bool `json:"hold,omitempty"`
}

// AgentAnswerItem is one question's answer in a panel-submitted reply. Exactly one of Text or
// SelectedIndexes is set: SelectedIndexes indexes into that question's Options (single-select uses
// one); Text is a free-text answer delivered to Claude Code's "Type something" row.
type AgentAnswerItem struct {
	SelectedIndexes []int  `json:"selectedindexes,omitempty"`
	Text            string `json:"text,omitempty"`
}
