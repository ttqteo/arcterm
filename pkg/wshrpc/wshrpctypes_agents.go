// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

type AgentCommands interface {
	GetSessionGroupCommand(ctx context.Context, data CommandGetSessionGroupData) (*CommandGetSessionGroupRtnData, error)
	GetAgentTranscriptCommand(ctx context.Context, data CommandGetAgentTranscriptData) (*CommandGetAgentTranscriptRtnData, error)
	GetSessionPeekCommand(ctx context.Context, data CommandGetSessionPeekData) (*CommandGetSessionPeekRtnData, error) // a Claude session's last few prompts and answers, for the New dialog's Quick look
	GetSubagentsCommand(ctx context.Context, data CommandGetSubagentsData) (*CommandGetSubagentsRtnData, error)       // list a parent agent's on-disk subagent transcripts
	GetUsageStatsCommand(ctx context.Context, data CommandGetUsageStatsData) (*CommandGetUsageStatsRtnData, error)
	GetSessionUsageCommand(ctx context.Context, data CommandGetSessionUsageData) (*CommandGetSessionUsageRtnData, error) // Claude usage folded per session, for the Usage surface's By session table and digest
	AnalyzeUsageCommand(ctx context.Context, data CommandAnalyzeUsageData) (*UsageInsights, error)                       // have Claude (Sonnet, headless) read a usage digest and save what it says
	GetUsageInsightsCommand(ctx context.Context) (*UsageInsights, error)                                                 // the last saved usage analysis; the zero value when there is none
	GetRecentSessionsCommand(ctx context.Context, data CommandGetRecentSessionsData) (*CommandGetRecentSessionsRtnData, error)
	GetSessionsActivityCommand(ctx context.Context, data CommandGetSessionsActivityData) (*CommandGetSessionsActivityRtnData, error)
	SearchSessionsCommand(ctx context.Context, data CommandSearchSessionsData) (*CommandSearchSessionsRtnData, error)             // past claude and pi conversations that say the query, with the passages that match
	GetProjectActivityCommand(ctx context.Context, data CommandGetProjectActivityData) (*CommandGetProjectActivityRtnData, error) // a project's per-day tokens, sessions, runs and councils for the Overview's Activity card
	GetTranscriptUsageCommand(ctx context.Context, data CommandGetTranscriptUsageData) (*CommandGetTranscriptUsageRtnData, error)
	GetContextBreakdownCommand(ctx context.Context, data CommandGetContextBreakdownData) (*ContextBreakdown, error) // what /context reports loads in a fresh Claude session in a folder, for the Agent rail's breakdown
	GetWindowTokensCommand(ctx context.Context, data CommandGetWindowTokensData) (*CommandGetWindowTokensRtnData, error)
	GetSessionBurnCommand(ctx context.Context, data CommandGetSessionBurnData) (*CommandGetSessionBurnRtnData, error)                   // a spawn's weighing for the Token burn card
	GetSubagentCostsCommand(ctx context.Context) (*CommandGetSubagentCostsRtnData, error)                                               // what finished subagents cost, by type (Usage)
	ReviewTokenEstimatesCommand(ctx context.Context, data CommandReviewTokenEstimatesData) (*CommandReviewTokenEstimatesRtnData, error) // the logged Token burn estimates against what ran
	GetClaudeQuotaCommand(ctx context.Context) (*CommandGetClaudeQuotaRtnData, error)                                                   // the Claude account's 5-hour and weekly windows with no session running
	RefreshClaudeQuotaCommand(ctx context.Context) (*CommandGetClaudeQuotaRtnData, error)                                               // the same, asking the usage endpoint now (a 429 backoff still holds: RetryAt says until when)
	GetCacheStatusCommand(ctx context.Context, data CommandGetCacheStatusData) (*CommandGetCacheStatusRtnData, error)
	GetBackgroundAgentsCommand(ctx context.Context, data CommandGetBackgroundAgentsData) (*CommandGetBackgroundAgentsRtnData, error)
	// the folders Claude Code has sessions in, for the New project picker
	ScanClaudeProjectsCommand(ctx context.Context) (*CommandScanClaudeProjectsRtnData, error)
	// the project folders on disk near the given ones, for the New project picker's search
	FindProjectFoldersCommand(ctx context.Context, data CommandFindProjectFoldersData) (*CommandFindProjectFoldersRtnData, error)
	RemoveBackgroundAgentCommand(ctx context.Context, data CommandRemoveBackgroundAgentData) error                                        // dismiss a background agent: delete its ~/.claude/jobs record (transcript kept)
	StreamAgentTranscriptCommand(ctx context.Context, data CommandStreamAgentTranscriptData) chan RespOrErrorUnion[AgentTranscriptUpdate] // stream the transcript tail; new lines pushed as appended
	StreamAgentLiveReplyCommand(ctx context.Context, data CommandStreamAgentLiveReplyData) chan RespOrErrorUnion[AgentLiveReplyUpdate]    // stream the reply a Claude session is writing, as its arc mod keeps it beside the session
	AgentControlCommand(ctx context.Context, data CommandAgentControlData) chan RespOrErrorUnion[AgentControlMsg]                         // stream the cockpit's prompts for a block's agent session to its harness mod
	AgentsListCommand(ctx context.Context) (*CommandAgentsListRtnData, error)                                                             // the live claude and pi agent tabs
	AgentsSendCommand(ctx context.Context, data CommandAgentsSendData) (*CommandAgentsSendRtnData, error)                                 // hand a prompt from one agent to another's live session
	AgentsStartCommand(ctx context.Context, data CommandAgentsStartData) (*CommandAgentsStartRtnData, error)                              // start a worker: a new agent tab the calling agent owns, every start through the Token burn gate
	AgentsCloseCommand(ctx context.Context, data CommandAgentsCloseData) error                                                            // close an idle or sleeping worker of the caller's
	AgentsAckOrphanCommand(ctx context.Context, data CommandAgentsAckOrphanData) error                                                    // the person's Acknowledge of an orphaned worker's answer: its attention item goes
	AgentsAssignCommand(ctx context.Context, data CommandAgentsAssignData) (*CommandAgentsSendRtnData, error)                             // the person's own job to an agent: no envelope, a sleeping agent is woken
	AgentsReadCommand(ctx context.Context, data CommandAgentsReadData) (*CommandAgentsReadRtnData, error)                                 // a live agent's state and last answer
	AgentPromptCommand(ctx context.Context, data CommandAgentPromptData) error                                                            // the cockpit's own prompt to a block's agent session: its mod runs it, or it is typed
	AgentPromptDroppedCommand(ctx context.Context, data CommandAgentPromptDroppedData) error                                              // the mod: its session refused a prompt the cockpit sent over the stream
	BrainstormCheckCommand(ctx context.Context, data CommandBrainstormCheckData) error                                                    // run the builder check on a brainstorm.json as a one-shot judging session
	BrainstormJudgeCommand(ctx context.Context, data CommandBrainstormJudgeData) error                                                    // weigh a brainstorm.json's approach question with a one-shot blind judge
	BrainstormJudgeStopCommand(ctx context.Context, data CommandBrainstormJudgeStopData) error                                            // stop a reading judge: its run, and its record turns stopped
	BrainstormCheckTimesCommand(ctx context.Context) (*BrainstormCheckTimes, error)                                                       // how long this machine's past builder checks took, for the pane's clock
	AgentsSetModelCommand(ctx context.Context, data CommandAgentsSetModelData) (*CommandAgentsSetModelRtnData, error)                     // switch a live Claude session's model with its /model command
	AgentsSleepCommand(ctx context.Context, data CommandAgentsSleepData) (*CommandAgentsSleepRtnData, error)                              // put an idle agent to sleep: its process ends, its tab and conversation stay
	AgentsSleepAfterRunCommand(ctx context.Context, data CommandAgentsSleepAfterRunData) error                                            // sleep a brainstorm's agent 15s after it records the run its Approve started
	AgentsSleepAfterSaveCommand(ctx context.Context, data CommandAgentsSleepAfterSaveData) error                                          // sleep an agent 15s after the first turn that follows a Save for later (or drop that sleep with Cancel)
	AgentsWakeCommand(ctx context.Context, data CommandAgentsWakeData) error                                                              // relaunch a sleeping agent with --resume; with Message, deliver it once the agent reports in
	AgentsSetViewingCommand(ctx context.Context, data CommandAgentsSetViewingData) error                                                  // the frontend's agents on screen, which the sleep loop never sleeps
	AgentsUnparkCommand(ctx context.Context, data CommandAgentsUnparkData) (*CommandAgentsUnparkRtnData, error)                           // put the parked sessions of ended runs back on the roster, or count them
	StopProcessCommand(ctx context.Context, data CommandStopProcessData) error                                                            // end one of an agent's descendant processes and its subtree (the tray's Free up)
	GetConsumersCommand(ctx context.Context) (*CommandGetConsumersRtnData, error)                                                         // every live agent's RAM and last-10-minutes tokens, and arcterm's own processes' RAM
	ReviewSidebarCommand(ctx context.Context, data CommandReviewSidebarData) chan RespOrErrorUnion[SidebarReviewResult]                   // Review the sidebar: stream one result per agent (summary and close/keep suggestion) as it is known
	ReviewSidebarKeepCommand(ctx context.Context, data CommandReviewSidebarKeepData) error                                                // mark the agents the person kept with their transcript's size, so they sit in Kept earlier until it grows
}

// what a live agent session is doing, as AgentInfo.State and CommandAgentsReadRtnData.State carry it.
const (
	AgentsState_Idle     = "idle"
	AgentsState_Working  = "working"
	AgentsState_Asking   = "asking"
	AgentsState_Sleeping = "sleeping"
)

// AgentInfo is one live agent tab. RunId is the run that owns it, empty for a session no run started.
// SleptAt (unix ms) and FreedBytes are set only on a sleeping agent.
type AgentInfo struct {
	TabId       string `json:"tabid"`
	Name        string `json:"name"`
	ProjectPath string `json:"projectpath"`
	Project     string `json:"project"`
	RunId       string `json:"runid"`
	Harness     string `json:"harness"`
	State       string `json:"state"`
	SleptAt     int64  `json:"sleptat,omitempty"`
	FreedBytes  uint64 `json:"freedbytes,omitempty"`
	Cwd         string `json:"cwd,omitempty"`       // the session's own directory: a worktree's, when it works in one
	Title       string `json:"title,omitempty"`     // the harness's summary of the session's task, the cockpit's label
	Machine     string `json:"machine,omitempty"`   // the machine the agent runs on, set only on another machine's rows
	Origin      string `json:"origin,omitempty"`    // the project's normalized git origin, set by the peer that serves the row
	ParentTab   string `json:"parenttab,omitempty"` // a worker's: the tab id of the agent that started it with `wsh agents start`

	// set only on the rows a machine offers its peers (wshserver.PeerAgents)
	Label string               `json:"label,omitempty"` // the name the person gave it, shown ahead of its title
	Under string               `json:"under,omitempty"` // the tab id of the listed agent this one belongs under: its run's lead, its conductor, or who started it
	Line  string               `json:"line,omitempty"`  // a run's worker: its task's label or its stage's role
	Quiet bool                 `json:"quiet,omitempty"` // its finished turns are not the person's to read: a run's worker, a lead whose plan runs, a turn Arc's notice started
	Woken bool                 `json:"woken,omitempty"` // idle: a background task started its last turn (baseds.AgentStatusData.Woken)
	Ask   *baseds.AgentAskData `json:"ask,omitempty"`   // the question it waits on the person to answer, nil when none (or its lead owns it)
	// Perm is the permission prompt its terminal shows
	Perm *baseds.AgentPermissionRequest `json:"perm,omitempty"`
	// TurnTs (idle) is when its last turn ended, UnixMilli: it tells this idle from one before a turn nobody watched
	TurnTs int64 `json:"turnts,omitempty"`
	// PinnedTs and LaterTs are when the person pinned the agent and marked it for later, UnixMilli, 0 when they did not
	PinnedTs int64 `json:"pinnedts,omitempty"`
	LaterTs  int64 `json:"laterts,omitempty"`
}

type CommandAgentsListRtnData struct {
	Agents []AgentInfo `json:"agents"`
}

type CommandAgentsSendData struct {
	Tab      string `json:"tab"` // a tab id or a unique prefix of one
	Text     string `json:"text"`
	FromORef string `json:"fromoref"` // the sender's block oref
}

type CommandAgentsAssignData struct {
	Tab  string `json:"tab"` // a tab id or a unique prefix of one
	Text string `json:"text"`
}

// CommandAgentsStartData starts a worker for the agent that runs wsh: Prompt is its first turn. Harness ("claude" or
// "pi"), Model and PermissionMode ("skip" or "ask", stricter than or equal to the parent's) default to the parent's
// when empty; Effort is the harness's own scale. Cwd is the worker's directory, the parent's when empty; Worktree gives it
// a new branch off the parent's HEAD there instead.
type CommandAgentsStartData struct {
	Prompt         string `json:"prompt"`
	Harness        string `json:"harness,omitempty"`
	Model          string `json:"model,omitempty"`
	Effort         string `json:"effort,omitempty"`
	PermissionMode string `json:"permissionmode,omitempty"`
	Cwd            string `json:"cwd,omitempty"`
	Worktree       bool   `json:"worktree,omitempty"`
	FromORef       string `json:"fromoref"` // the caller's block oref, as in CommandAgentsSendData
}

// CommandAgentsStartRtnData names the worker started. Cwd is its directory; Branch is the new branch, set only with Worktree.
type CommandAgentsStartRtnData struct {
	TabId  string `json:"tabid"`
	Cwd    string `json:"cwd"`
	Branch string `json:"branch,omitempty"`
}

// CommandAgentsCloseData closes the worker Tab (a tab id or a unique prefix of one) of the agent whose block is FromORef.
type CommandAgentsCloseData struct {
	Tab      string `json:"tab"`
	FromORef string `json:"fromoref"`
}

// CommandAgentsAckOrphanData is the person's Acknowledge of the orphaned worker Tab's answer.
type CommandAgentsAckOrphanData struct {
	Tab string `json:"tab"`
}

// CommandBrainstormCheckData starts the builder check: File is the absolute path of the brainstorm.json, BlockId the
// brainstorming agent's block.
type CommandBrainstormCheckData struct {
	BlockId string `json:"blockid"`
	File    string `json:"file"`
}

// CommandBrainstormJudgeData starts the judge of the open approach question: File and BlockId as for the builder
// check, Line the user's pushback or "double check" as they typed it, on a rerun.
type CommandBrainstormJudgeData struct {
	BlockId string `json:"blockid"`
	File    string `json:"file"`
	Line    string `json:"line,omitempty"`
}

// CommandBrainstormJudgeStopData stops the judge reading on the agent's tab: BlockId is the brainstorming agent's block.
type CommandBrainstormJudgeStopData struct {
	BlockId string `json:"blockid"`
}

// BrainstormCheckTimes is how long this machine's finished builder checks took, in ms: the median and the longest,
// both 0 before the first.
type BrainstormCheckTimes struct {
	UsualMs   int64 `json:"usualms"`
	LongestMs int64 `json:"longestms"`
}

type CommandAgentPromptData struct {
	BlockId string `json:"blockid"`
	Text    string `json:"text"`
}

type CommandAgentsSendRtnData struct {
	TabId   string `json:"tabid"`
	SentTs  int64  `json:"sentts"`  // server unix ms the prompt was handed over
	MidTurn bool   `json:"midturn"` // the target was not at its prompt
	Started bool   `json:"started"` // the target was seen to start the turn (or was woken with the message)
}

type CommandAgentPromptDroppedData struct {
	ORef   string `json:"oref"`
	Text   string `json:"text"`
	Reason string `json:"reason"` // the session's own words
}

type CommandAgentsReadData struct {
	Tab string `json:"tab"` // a tab id or a unique prefix of one
}

type CommandAgentsReadRtnData struct {
	TabId    string `json:"tabid"`
	State    string `json:"state"`
	Answer   string `json:"answer"`   // empty when the session has not answered yet
	AnswerTs int64  `json:"answerts"` // transcript time of Answer, unix ms
	// the session's transcript and harness, "" while nothing says yet: `wsh read` reads its last turns from it
	TranscriptPath string `json:"transcriptpath,omitempty"`
	Harness        string `json:"harness,omitempty"`
	// a page of the session's prompts and answers, when the read asked for one (AgentsMessagesQuery) and the session is a
	// Claude one with a transcript; nil otherwise, and from a machine whose build predates it
	Messages *CommandGetSessionPeekRtnData `json:"messages,omitempty"`
}

// AgentsMessagesQuery asks a read for a page of the session's messages: the last Count, or with Before and Answered
// the page before the one that returned them, as CommandGetSessionPeekData pages. Tasks asks for the "task" messages too:
// a build that predates them would draw one as a reply.
type AgentsMessagesQuery struct {
	Count    int   `json:"count"`
	Before   int64 `json:"before,omitempty"`
	Answered bool  `json:"answered,omitempty"`
	Tasks    bool  `json:"tasks,omitempty"`
}

type CommandGetSessionGroupData struct {
	Cwd string `json:"cwd"`
}

type CommandGetSessionGroupRtnData struct {
	Root  string `json:"root"`
	Label string `json:"label"`
}

type CommandGetAgentTranscriptData struct {
	Path     string `json:"path"`
	MaxLines int    `json:"maxlines,omitempty"`
	// FromStart reads the first MaxLines lines (head) instead of the last (tail); used to resolve
	// Codex cwd, which lives only on the first-line session_meta record.
	FromStart bool `json:"fromstart,omitempty"`
	// Before > 0 reads the last MaxLines lines of [0, Before) by line index (the earlier chunk a tab scrolls back
	// to); a Before past the file's line count clamps to it. Lines are numbered from 0 over the non-empty ones.
	Before int `json:"before,omitempty"`
	// BeforeTurns > 0, with Before, starts the window at the BeforeTurns-th prompt a person typed before Before, so
	// it holds that many turns, still no more than MaxLines lines (Chat's Show earlier: a step of turns, where a step
	// of lines brought dozens of turns in a session heavy with tool calls). Only a Claude transcript (Runtime "claude")
	// knows its prompts; any other reads MaxLines lines as without it.
	BeforeTurns int    `json:"beforeturns,omitempty"`
	Runtime     string `json:"runtime,omitempty"`
	// FromByte > 0 reads only the bytes from that offset on (the End an earlier answer gave) and returns the complete
	// lines in them, so an append never re-reads the file. MaxLines is ignored; Start and Total come back 0.
	// Setting more than one of Before, FromByte and FromStart is an error, as is a negative Before or FromByte.
	FromByte int64 `json:"frombyte,omitempty"`
	// TasksDir asks for the folder Claude Code writes the session's background task and Monitor output to, in the
	// answer's TasksDir; it costs a stat or two, so only the background-task read sets it
	TasksDir bool `json:"tasksdir,omitempty"`
	// Brief sends each line as only what the Agent tree reads of it (briefLine): tool calls' ids, names and a few input
	// fields, the start of tool results, task notifications and compactions whole. Only the Agent tree's parent read
	// sets it (subagentsstore.ts); it never draws a line's text.
	Brief bool `json:"brief,omitempty"`
}

// CommandGetSessionPeekData asks for the last Count messages of a Claude transcript (a .jsonl path). Count outside
// 1..20 is clamped; 0 means 5. Before and Answered read an older page: the Before and Answered of the page after it
// (Before 0 reads from the file's end).
type CommandGetSessionPeekData struct {
	TranscriptPath string `json:"transcriptpath"`
	Count          int    `json:"count"`
	Before         int64  `json:"before,omitempty"`
	Answered       bool   `json:"answered,omitempty"`
}

// SessionPeekMessage is one message of a session peek: a prompt the person typed ("user"), the answer that closed
// its turn ("assistant"), or, for a reader that asked for them, the end of a background task that started a turn ("task":
// Text is its summary and Status how it ended). Ts is UnixMilli.
type SessionPeekMessage struct {
	Role   string `json:"role"`
	Text   string `json:"text"`
	Ts     int64  `json:"ts"`
	Status string `json:"status,omitempty"`
}

// CommandGetSessionPeekRtnData holds the messages oldest first. Capped says the read stopped at its scan limit before
// it found Count messages, so older ones may exist. Before and Answered are what to send for the page before this one;
// Before is 0 once the read reached the file's start, nothing older left.
type CommandGetSessionPeekRtnData struct {
	Messages []SessionPeekMessage `json:"messages"`
	Capped   bool                 `json:"capped"`
	Before   int64                `json:"before"`
	Answered bool                 `json:"answered"`
}

type CommandGetAgentTranscriptRtnData struct {
	Lines []string `json:"lines"`
	// Start is the file index of Lines[0]; Total is the file's non-empty line count. Both are 0 on a FromByte read.
	// A Before read's Total and End describe the file at that read, which may have grown since the tab's first read,
	// so the tab ignores them there: only tail and FromByte answers move the end of its window.
	Start int `json:"start"`
	Total int `json:"total"`
	// End is the byte offset just past the last newline-terminated line the file held at this read; send it back as
	// FromByte to read what was appended after it.
	End int64 `json:"end"`
	// Partial says the last line a tail, head or Before read returned has no newline yet (still being written). End
	// stays before it, so the next FromByte read returns it whole; a FromByte read itself leaves such a line out.
	Partial bool `json:"partial,omitempty"`
	// Reset says the file is now shorter than FromByte (replaced or truncated): no lines are returned and the caller
	// reads the tail again.
	Reset bool `json:"reset,omitempty"`
	// TasksDir, when asked for: the session's Claude Code tasks folder (agentsessions.ClaudeTasksDir), where a task
	// <id> writes <id>.output; empty when there is none
	TasksDir string `json:"tasksdir,omitempty"`
}

type CommandGetSubagentsData struct {
	Path string `json:"path"` // the PARENT agent transcript path; its subagents/ dir is derived from it
	// Counts asks for ToolCount on every child: the whole of each file is read once, then only what was appended.
	// Without it a listing reads each child's tail and ToolCount stays nil.
	Counts bool `json:"counts,omitempty"`
}

type CommandGetSubagentsRtnData struct {
	Subagents []SubagentFileInfo `json:"subagents"`
}

type CommandGetUsageStatsData struct {
	WindowDays int `json:"windowdays,omitempty"`
}

type CommandGetUsageStatsRtnData struct {
	Buckets  []UsageBucket      `json:"buckets"`
	Sessions []UsageSessionMeta `json:"sessions"`
	Efforts  []UsageEffort      `json:"efforts,omitempty"` // the title of every effort a session names
}

// UsageEffort names an effort a usage session belongs to.
type UsageEffort struct {
	OID   string `json:"oid"` // no "effort:" prefix
	Title string `json:"title"`
}

// UsageSessionMeta is the directory entry for one session that has usage in the window.
type UsageSessionMeta struct {
	Harness     string `json:"harness"`
	Session     string `json:"session"`
	Title       string `json:"title,omitempty"`
	Project     string `json:"project,omitempty"` // repo root path
	RunId       string `json:"runid,omitempty"`   // the owning top-level run
	ChannelId   string `json:"channelid,omitempty"`
	RunGoal     string `json:"rungoal,omitempty"` // first line
	RunMode     string `json:"runmode,omitempty"` // orchestrator | quick
	Role        string `json:"role,omitempty"`    // lead | worker | reviewer | a stage role
	TaskId      string `json:"taskid,omitempty"`
	TaskTitle   string `json:"tasktitle,omitempty"`   // the dag task's label for TaskId
	RunChunk    string `json:"runchunk,omitempty"`    // the owning run's effort chunk label
	Effort      string `json:"effort,omitempty"`      // effort oid (no "effort:" prefix) the session belongs to
	LeadHarness string `json:"leadharness,omitempty"` // harness of the brainstorming agent a builder check or judge served
	LeadSession string `json:"leadsession,omitempty"` // session id of that brainstorming agent
	ProjectName string `json:"projectname,omitempty"` // name of the registered project whose path is Project
}

// UsageSessionModel is one (model, subagent or not) slice of a session's tokens; CacheCreate1h is a
// subset of CacheCreate, as in UsageBucket.
type UsageSessionModel struct {
	Model         string `json:"model"`
	Sub           bool   `json:"sub,omitempty"`
	Input         int    `json:"input"`
	Output        int    `json:"output"`
	CacheRead     int    `json:"cacheread"`
	CacheCreate   int    `json:"cachecreate"`
	CacheCreate1h int    `json:"cachecreate1h"`
}

// UsageSession is one Claude session's usage. A session with Turns 0 has only subagent records in the
// window, so its Title and Project are empty. Times are unix ms.
type UsageSession struct {
	ID          string              `json:"id"`
	Title       string              `json:"title"`
	Project     string              `json:"project"`
	Models      []UsageSessionModel `json:"models"`
	Turns       int                 `json:"turns"`
	SubTurns    int                 `json:"subturns"`
	AvgCtx      int                 `json:"avgctx"`
	MaxCtx      int                 `json:"maxctx"`
	ColdResumes int                 `json:"coldresumes"`
	ColdTokens  int                 `json:"coldtokens"`
	FirstTs     int64               `json:"firstts"`
	LastTs      int64               `json:"lastts"`
	BigResults  []UsageBigResults   `json:"bigresults,omitempty"` // most characters first

	FiveHourTokens int `json:"fivehourtokens"` // this session's tokens since FiveHourCutoff, subagents included
	WeekTokens     int `json:"weektokens"`
}

// UsageBigResults is one tool's oversized results in a session: tool results over usagestats.BigResultChars
// characters, a subagent's apart from the main conversation's.
type UsageBigResults struct {
	Tool         string `json:"tool"`
	Sub          bool   `json:"sub,omitempty"`
	Count        int    `json:"count"`
	Chars        int    `json:"chars"`
	RereadTokens int    `json:"rereadtokens,omitempty"` // tokens of these results read back on later main turns, see usagestats.SessionBigResults
}

type CommandGetSessionUsageData struct {
	WindowDays     int   `json:"windowdays,omitempty"`
	FiveHourCutoff int64 `json:"fivehourcutoff,omitempty"` // epoch seconds; 0 = the trailing 5 hours
	WeekCutoff     int64 `json:"weekcutoff,omitempty"`     // epoch seconds; 0 = the trailing 7 days
}

type CommandGetSessionUsageRtnData struct {
	Sessions             []UsageSession `json:"sessions"`
	WindowFiveHourTokens int            `json:"windowfivehourtokens"` // every session's tokens since FiveHourCutoff
	WindowWeekTokens     int            `json:"windowweektokens"`
}

// UsageLeverSession is one session a usage lever could recover spend from; Ref ("S1") is how the digest and Claude name it.
type UsageLeverSession struct {
	Ref     string  `json:"ref"`
	ID      string  `json:"id"`
	Title   string  `json:"title"`
	SaveUsd float64 `json:"saveusd"` // the most this session's spend could drop by under this lever
}

// UsageLever is one fix the frontend priced (usagelevers.ts). Count and Tokens are the evidence the card shows; what
// they count depends on Key. Fix and Tabs are Claude's words, set only on a saved result.
type UsageLever struct {
	Key      string              `json:"key"`
	Count    int                 `json:"count,omitempty"`
	Tokens   int                 `json:"tokens,omitempty"`
	Sessions []UsageLeverSession `json:"sessions"`
	Fix      string              `json:"fix,omitempty"`
	Tabs     []string            `json:"tabs,omitempty"` // session refs, most telling first
}

type CommandAnalyzeUsageData struct {
	WindowDays int          `json:"windowdays"`
	Digest     string       `json:"digest"`             // the numbers-only digest the frontend builds (usagedigest.ts)
	Lang       string       `json:"lang,omitempty"`     // the language to answer in; "" falls back to the usage:insightslang setting
	Levers     []UsageLever `json:"levers,omitempty"`   // the candidates the frontend priced; Claude's answer is checked against them and they are saved with it
	SpendUsd   float64      `json:"spendusd,omitempty"` // the window's Claude spend, the levers' denominator
}

// UsageInsights is one saved usage analysis. The zero value (no headline and empty Markdown) means none has run yet;
// a result saved before the levers shipped has Markdown and no Headline.
type UsageInsights struct {
	Markdown   string       `json:"markdown"`
	Headline   string       `json:"headline,omitempty"`
	Levers     []UsageLever `json:"levers,omitempty"`
	OpusClear  []string     `json:"opusclear,omitempty"` // refs of the opus lever's sessions Claude judged clear work for Sonnet
	Tips       []string     `json:"tips,omitempty"`
	SpendUsd   float64      `json:"spendusd,omitempty"` // the window's Claude spend when it ran
	AnalyzedTs int64        `json:"analyzedts"`         // unix ms
	WindowDays int          `json:"windowdays"`         // the window the digest covered
	Model      string       `json:"model"`
	Lang       string       `json:"lang,omitempty"` // the language code it answered in; "" in one saved before this was kept
}

// A windowdays of 0 reads every transcript on disk; cursor is the nextcursor of the page before ("" starts at the
// newest); runtime, projectpath and query filter before the limit counts.
type CommandGetRecentSessionsData struct {
	WindowDays  int    `json:"windowdays,omitempty"`
	Limit       int    `json:"limit,omitempty"`
	Cursor      string `json:"cursor,omitempty"`
	Runtime     string `json:"runtime,omitempty"`
	ProjectPath string `json:"projectpath,omitempty"`
	Query       string `json:"query,omitempty"`
}

type CommandGetRecentSessionsRtnData struct {
	Sessions   []SessionInfo `json:"sessions"`
	NextCursor string        `json:"nextcursor,omitempty"` // "" when no older session is left
}

type CommandGetProjectActivityData struct {
	Path  string `json:"path"`  // the project folder
	Weeks int    `json:"weeks"` // the window starts this many weeks back from the start of the current Monday-first week; <= 0 means 53
}

type CommandGetProjectActivityRtnData struct {
	Days     []ProjectActivityDay `json:"days"`     // one entry per local day in the window with anything on it; a day with nothing is left out
	FirstDay string               `json:"firstday"` // the earliest local day (YYYY-MM-DD) the daily tally holds for any project; days before it have no record. "" when the tally is empty
	Sessions int                  `json:"sessions"` // the distinct (harness, session) pairs across the window; summing Days would count a session once per day it ran
}

type ProjectActivityDay struct {
	Day      string `json:"day"`      // the local day, YYYY-MM-DD
	Tokens   int64  `json:"tokens"`   // input + output + reasoning + cache-read + cache-create of the sessions whose cwd is at or under the project path
	Sessions int    `json:"sessions"` // the distinct (harness, session) pairs that ran that day
	Runs     int    `json:"runs"`     // the top-level runs (no TaskId, StageRole or ParentLeadORef) whose CreatedTs falls on that local day
	Councils int    `json:"councils"` // the councils without Bench whose Created falls on that local day
}

type CommandGetSessionsActivityData struct {
	WindowDays int      `json:"windowdays,omitempty"`
	Limit      int      `json:"limit,omitempty"`
	Cursor     string   `json:"cursor,omitempty"`
	Ids        []string `json:"ids,omitempty"` // only these sessions, by transcript stem, whatever their age (Jarvis's For later)
	// only the sessions of this project folder (a project's Overview), walked from its own transcript folder where it
	// has one; "" lists every project
	ProjectPath string `json:"projectpath,omitempty"`
}

type CommandGetSessionsActivityRtnData struct {
	Sessions   []SessionActivity `json:"sessions"`
	NextCursor string            `json:"nextcursor,omitempty"` // "" when no older session is left
}

type CommandSearchSessionsData struct {
	Query       string `json:"query"`                 // the person's words: terms and "quoted phrases"
	Runtime     string `json:"runtime,omitempty"`     // only this runtime's sessions ("claude" or "pi"); "" searches both
	ProjectPath string `json:"projectpath,omitempty"` // only the sessions of this project folder; "" searches every project
	RunAgents   bool   `json:"runagents,omitempty"`   // keep the sessions of a run's workers, reviewers and the like; off, only a run's lead shows
	MaxHits     int    `json:"maxhits,omitempty"`     // passages kept per session; 0 is the default (20)
	Limit       int    `json:"limit,omitempty"`       // sessions returned, newest first; 0 is the default (200)
}

type CommandSearchSessionsRtnData struct {
	Results    []SessionSearchResult `json:"results"`              // newest first
	Terms      []string              `json:"terms"`                // the query as parsed, so the view marks what the backend matched
	Incomplete bool                  `json:"incomplete,omitempty"` // some transcripts had no digest yet: the warm-up is building them, ask again
	Truncated  bool                  `json:"truncated,omitempty"`  // more sessions matched than Limit
}

// SessionSearchResult is one past session the query matches, with the passages that matched.
type SessionSearchResult struct {
	Session   SessionActivity `json:"session"`
	Hits      []SessionHit    `json:"hits"`      // at most MaxHits passages, in transcript order
	TurnHits  int             `json:"turnhits"`  // how many turns matched in all, however many Hits carry
	EventHits int             `json:"eventhits"` // how many events matched in all
}

// SessionHit is one matching passage: a turn of the conversation or an event of the session.
type SessionHit struct {
	Kind    string  `json:"kind"`    // "turn" or "event"
	Speaker string  `json:"speaker"` // a turn: "user" or "agent"; an event: the event's type
	Ord     int     `json:"ord"`     // a turn: its position among the session's turn hits; an event: its index in Session.Events
	Text    string  `json:"text"`    // the passage, clipped around the match
	Marks   [][]int `json:"marks"`   // [start, end) UTF-16 offsets into Text of each matched term
}

type CommandGetTranscriptUsageData struct {
	Path string `json:"path"`
}

type CommandGetTranscriptUsageRtnData struct {
	Buckets []UsageBucket `json:"buckets"`
}

type CommandGetContextBreakdownData struct {
	Cwd     string `json:"cwd"`
	Refresh bool   `json:"refresh,omitempty"` // read again even when a cached breakdown is fresh
}

// ContextBreakdown is what Claude Code's /context reports for a fresh session in a folder: what loads every turn
// there (pkg/ctxbreakdown). It is not the agent's own session: its Messages row is the /context call itself.
type ContextBreakdown struct {
	Model        string            `json:"model"`
	WindowTokens int               `json:"windowtokens"`
	Categories   []ContextCategory `json:"categories"`  // in /context's order
	MemoryFiles  []ContextItem     `json:"memoryfiles"` // Source is the Type column (User, AutoMem, Project, …)
	Skills       []ContextItem     `json:"skills"`
	Agents       []ContextItem     `json:"agents"`
	McpServers   []ContextMcp      `json:"mcpservers"` // the MCP Tools table summed per server, deferred tools included
	ReadAt       int64             `json:"readat"`     // unix ms
}

type ContextCategory struct {
	Name     string `json:"name"`
	Tokens   int    `json:"tokens"`
	Deferred bool   `json:"deferred,omitempty"` // "(deferred)" in its name: not in the context until a tool search
}

type ContextItem struct {
	Name   string `json:"name"`
	Source string `json:"source"`
	Path   string `json:"path,omitempty"` // the file to open; "" when there is none (built in, claude.ai sync, unresolved)
	Tokens int    `json:"tokens"`
}

type ContextMcp struct {
	Server string `json:"server"`
	Tools  int    `json:"tools"`
	Tokens int    `json:"tokens"`
}

type CommandGetWindowTokensData struct {
	FiveHourCutoff int64 `json:"fivehourcutoff,omitempty"` // epoch seconds; 0 = all-time
	WeekCutoff     int64 `json:"weekcutoff,omitempty"`     // epoch seconds; 0 = all-time
}

type CommandGetWindowTokensRtnData struct {
	FiveHourTokens int `json:"fivehourtokens"`
	WeekTokens     int `json:"weektokens"`
}

// what finished subagents of one type cost (usagestats.SubagentCost); type "all" is every type at once
type SubagentCostData struct {
	Type    string `json:"type"`
	Samples int    `json:"samples"`
	Mean    int64  `json:"mean"`
	P25     int64  `json:"p25"`
	P50     int64  `json:"p50"`
	P90     int64  `json:"p90"`
}

type CommandGetSessionBurnData struct {
	Path           string `json:"path,omitempty"`           // the session's transcript, or one of its subagents'; "" = no session
	FiveHourCutoff int64  `json:"fivehourcutoff,omitempty"` // epoch seconds; 0 = the trailing 5 hours (not all-time, unlike GetWindowTokens)
	WeekCutoff     int64  `json:"weekcutoff,omitempty"`     // epoch seconds; 0 = the trailing 7 days
}

// usagestats.Burn on the wire: WindowTokens' sums for both windows and for the session inside them (its subagents
// included), and what finished subagents cost by type
type CommandGetSessionBurnRtnData struct {
	Session         string             `json:"session"`
	WindowFiveHour  int                `json:"windowfivehour"`
	WindowWeek      int                `json:"windowweek"`
	SessionFiveHour int                `json:"sessionfivehour"`
	SessionWeek     int                `json:"sessionweek"`
	Subagents       int                `json:"subagents"`
	Costs           []SubagentCostData `json:"costs"`
	// the read did not finish before the request's deadline: Costs are the last finished read's, the counts unknown
	Late bool `json:"late,omitempty"`
}

type CommandGetSubagentCostsRtnData struct {
	Costs []SubagentCostData `json:"costs"`
}

type CommandReviewTokenEstimatesData struct {
	Days int `json:"days,omitempty"` // 0 = 7
}

type TokenEstimateTypeReview struct {
	Type        string  `json:"type"`
	Matched     int     `json:"matched"`
	MedianRatio float64 `json:"medianratio"`
}

// usagestats.EstimateReview on the wire, with the subagent costs as they stand now
type CommandReviewTokenEstimatesRtnData struct {
	Days        int                       `json:"days"`
	Logged      int                       `json:"logged"`
	Run         int                       `json:"run"`
	Matched     int                       `json:"matched"`
	MedianRatio float64                   `json:"medianratio"` // actual ÷ the figure the card said
	TotalRatio  float64                   `json:"totalratio"`  // the matched groups' actual over their mean estimates, both summed
	WithRange   int                       `json:"withrange"`
	InRange     int                       `json:"inrange"`
	ByType      []TokenEstimateTypeReview `json:"bytype"`
	Costs       []SubagentCostData        `json:"costs"`
}

// the windows as AgentUsage spells them, from Anthropic's usage endpoint or Claude Code's cache of it;
// empty when neither is known
type CommandGetClaudeQuotaRtnData struct {
	FiveHourPct   *float64 `json:"fivehourpct,omitempty"`
	FiveHourReset *int64   `json:"fivehourreset,omitempty"` // epoch seconds
	WeekPct       *float64 `json:"weekpct,omitempty"`
	WeekReset     *int64   `json:"weekreset,omitempty"`  // epoch seconds
	CapturedAt    int64    `json:"capturedat,omitempty"` // epoch ms the reading is as of
	Source        string   `json:"source,omitempty"`     // "live" or "cache"
	Email         string   `json:"email,omitempty"`      // the /login account these numbers belong to, lowercased
	RetryAt       int64    `json:"retryat,omitempty"`    // epoch ms the usage endpoint may be asked again, set when a 429 backoff holds it

	// one model's weekly window each (a Team Premium seat's Fable share), never the week itself; absent when
	// the answer has none
	ScopedWeeks []ClaudeScopedWeek `json:"scopedweeks,omitempty"`
}

// a weekly window that counts one model's use alone
type ClaudeScopedWeek struct {
	Model string  `json:"model"` // the model's display name, e.g. "Fable"
	Pct   float64 `json:"pct"`
	Reset *int64  `json:"reset,omitempty"` // epoch seconds
}

type CommandGetCacheStatusData struct {
	Path string `json:"path"`
}

type CommandGetCacheStatusRtnData struct {
	LastWriteTs int64 `json:"lastwritets,omitempty"` // epoch seconds; absent = no cache-write found
	OneHour     bool  `json:"onehour,omitempty"`
}

type CommandStreamAgentTranscriptData struct {
	Path      string `json:"path"`
	TailLines int    `json:"taillines,omitempty"`
}

type AgentTranscriptUpdate struct {
	Lines []string `json:"lines"`
}

// CommandStreamAgentLiveReplyData names a Claude session by its transcript path; the reply it is writing is kept in
// ~/.arc/live/<the transcript's base name>.json by the arc mod's turn.step hook.
type CommandStreamAgentLiveReplyData struct {
	Path string `json:"path"`
}

// AgentLiveReplyUpdate is the live reply file's whole content, JSON as the arc mod wrote it (live-core.ts LiveReply),
// sent each time it changes; "" when there is no file.
type AgentLiveReplyUpdate struct {
	Text string `json:"text"`
}

type CommandAgentControlData struct {
	ORef string `json:"oref"`
}

// AgentControlMsg is one thing for the session to do. Text is a prompt as it would be typed: a leading
// slash is a command. Compact asks for a compaction instead, with these instructions, and wins over Text.
// CompactNow asks for it now or not at all: a session that refuses it gets no /compact queued behind its turn.
// MidTurn asks for Text to join the turn the session is running instead of waiting for it to end.
// SideKey and SidePrompt are a side chat's question for the session's fork (pkg/sidechat; a /btw, a question on a
// passage, a follow-up): the mod forks SidePrompt as it stands and hands the answer back by SideKey
// (`wsh sidechat end`), writing nothing into the session. A session still running an older mod ignores the line.
// Measure asks the mod to publish a session snapshot at once, sending nothing into the session. McpServer asks the
// mod to run /mcp enable (McpEnable) or disable on that server at once, never as a prompt.
type AgentControlMsg struct {
	Text       string `json:"text,omitempty"`
	Compact    string `json:"compact,omitempty"`
	CompactNow bool   `json:"compactnow,omitempty"`
	MidTurn    bool   `json:"midturn,omitempty"`
	SideKey    string `json:"sidekey,omitempty"`
	SidePrompt string `json:"sideprompt,omitempty"`
	Measure    bool   `json:"measure,omitempty"`
	McpServer  string `json:"mcpserver,omitempty"`
	McpEnable  bool   `json:"mcpenable,omitempty"`
}

type CommandScanClaudeProjectsRtnData struct {
	Projects []ClaudeProjectData `json:"projects"`
}

// ClaudeProjectData is one project Claude Code has sessions in, read back from its transcripts' cwd: a session begun
// in a repo's subfolder counts for the repo. Run and agent worktrees, temp folders, folders that no longer exist, home,
// the filesystem root and folders with no project marker (a .git, a package.json…) are already left out.
type ClaudeProjectData struct {
	Path         string `json:"path"`
	Name         string `json:"name"`
	LastActiveTs int64  `json:"lastactivets"` // newest transcript's mtime, epoch ms
	Sessions     int    `json:"sessions"`
}

// CommandFindProjectFoldersData names the folders to search near: the search looks in each one's parent and
// grandparent ("~" expanded), never in home itself.
type CommandFindProjectFoldersData struct {
	Near []string `json:"near"`
}

type CommandFindProjectFoldersRtnData struct {
	Folders []ProjectFolderData `json:"folders"`
}

// ProjectFolderData is a project folder found on disk, newest first.
type ProjectFolderData struct {
	Path  string `json:"path"`
	Name  string `json:"name"`
	Kind  string `json:"kind"`  // what its marker says: "Node", "Maven", "Python"… or "git" for a bare repo
	ModTs int64  `json:"modts"` // its .git's mtime, else its own, epoch ms
}

type CommandGetBackgroundAgentsData struct{}

type CommandGetBackgroundAgentsRtnData struct {
	Agents []BackgroundAgentData `json:"agents"`
}

type CommandRemoveBackgroundAgentData struct {
	SessionId string `json:"sessionid"`
}

// BackgroundAgentData is one entry from `claude agents --json`, normalized. No PR/model/token
// fields — the listing carries none.
type BackgroundAgentData struct {
	Id        string `json:"id,omitempty"` // the short id `claude attach` takes; background entries only
	SessionId string `json:"sessionid"`
	Cwd       string `json:"cwd"`
	Kind      string `json:"kind"` // "background" | "interactive"
	Name      string `json:"name"`
	State     string `json:"state"`
	StartedTs int64  `json:"startedts"` // epoch ms
}

type CommandAgentsSetModelData struct {
	Tab   string `json:"tab"`   // a tab id or a unique prefix of one
	Model string `json:"model"` // one word `/model` takes: an alias ("sonnet") or a model id
}

type CommandAgentsSetModelRtnData struct {
	TabId      string `json:"tabid"`
	MidTurn    bool   `json:"midturn"`    // the session was not at its prompt
	OverStream bool   `json:"overstream"` // its mod took the command; else it was typed into the terminal
}

type CommandAgentsSleepData struct {
	Tab   string `json:"tab"`
	Force bool   `json:"force,omitempty"` // stop its background tasks too (the person confirmed)
}

// CommandAgentsSleepAfterRunData arms the sleep of the agent whose brainstorm started RunId: once the agent has written
// RunId into its brainstorm.json at Path and gone idle, it sleeps 15 seconds later.
type CommandAgentsSleepAfterRunData struct {
	Tab   string `json:"tab"`
	RunId string `json:"runid"`
	Path  string `json:"path"` // the brainstorm.json's absolute path
}

// CommandAgentsSleepAfterSaveData arms the sleep of the agent a Save for later was made on (an Approve card or a plan
// Handoff card): the agent hears one line, writes nothing and stops, and it sleeps 15 seconds after the end of the first
// turn that began after this arming. Cancel drops that entry instead (Undo of the save); it never drops the sleep a run
// armed (AgentsSleepAfterRunCommand).
type CommandAgentsSleepAfterSaveData struct {
	Tab    string `json:"tab"`
	Cancel bool   `json:"cancel,omitempty"`
}

type CommandAgentsSleepRtnData struct {
	FreedBytes uint64   `json:"freedbytes,omitempty"`
	Background []string `json:"background,omitempty"` // set, and nothing slept, when it has running background work and Force is false
	Compacting bool     `json:"compacting,omitempty"` // set, and nothing slept yet, when it compacts first: the sleep loop sleeps it once the summary lands
}

type CommandAgentsWakeData struct {
	Tab     string `json:"tab"`
	Message string `json:"message,omitempty"`
	Fresh   bool   `json:"fresh,omitempty"` // Start fresh: relaunch without --resume (the resume failed)
}

// CommandAgentsUnparkData names what to bring back: one run's sessions (RunOid), or every parked one (All). With
// neither, nothing moves and the answer is the count.
type CommandAgentsUnparkData struct {
	RunOid string `json:"runoid,omitempty"`
	All    bool   `json:"all,omitempty"`
}

type CommandAgentsUnparkRtnData struct {
	Unparked int `json:"unparked"` // tabs that came back
	Parked   int `json:"parked"`   // tabs still parked after it
}

type CommandAgentsSetViewingData struct {
	TabIds []string `json:"tabids"`
}

// ConsumerDag is where a run worker's task lives: the dag action that stops it takes these.
type ConsumerDag struct {
	ChannelId string `json:"channelid"`
	RunId     string `json:"runid"` // the owner (orchestrator) run
	TaskId    string `json:"taskid"`
}

// ConsumerAgent is one live agent in a GetConsumers reading. RamBytes is absent when its process tree could
// not be read; Tokens are its transcript's usage buckets inside the window, read only when TokensRead.
type ConsumerAgent struct {
	TabId      string           `json:"tabid"`
	BlockId    string           `json:"blockid"`
	RamBytes   *uint64          `json:"rambytes,omitempty"`
	TokensRead bool             `json:"tokensread"`
	Tokens     []UsageBucket    `json:"tokens,omitempty"`
	Dag        *ConsumerDag     `json:"dag,omitempty"`
	Heaviest   *ConsumerProcess `json:"heaviest,omitempty"` // its heaviest descendant; absent when it runs nothing but itself
	// the orchestrator run the agent works for, which the panel groups it under: a lead's own, a worker's, reviewer's or
	// stage agent's the run that owns its dag. Empty for every other agent; RunGoal is that run's goal.
	RunId   string `json:"runid,omitempty"`
	RunGoal string `json:"rungoal,omitempty"`
}

// ConsumerProcess is an agent's heaviest descendant process: what the tray's Free up offers to stop.
type ConsumerProcess struct {
	Pid     int32  `json:"pid"`
	Command string `json:"command"` // memusage.ShortCommand of its command line
	Bytes   uint64 `json:"bytes"`
}

type CommandStopProcessData struct {
	BlockId string `json:"blockid"` // the agent's block: the pid must still be under its process
	Pid     int32  `json:"pid"`
}

// CommandGetConsumersRtnData is one reading of the Consumers panel. A nil byte count is one that could not be read.
type CommandGetConsumersRtnData struct {
	TotalBytes     uint64          `json:"totalbytes"`
	AvailableBytes uint64          `json:"availablebytes"`
	WindowMs       int64           `json:"windowms"`
	Agents         []ConsumerAgent `json:"agents"`
	InterfaceBytes *uint64         `json:"interfacebytes,omitempty"`
	ServerBytes    *uint64         `json:"serverbytes,omitempty"`
	HostBytes      *uint64         `json:"hostbytes,omitempty"`
	TerminalsBytes *uint64         `json:"terminalsbytes,omitempty"` // what plain terminal tabs run: wavesrv's tree minus wavesrv and the agents
	// what all of the above holds in RAM now, the RAM bar's share: on macOS the footprints also count what was
	// compressed or swapped out, which under memory pressure sum past the RAM in use
	InRamBytes    *uint64 `json:"inrambytes,omitempty"`
	SwapUsedBytes uint64  `json:"swapusedbytes"` // every app's, swapped out to disk; 0 when it could not be read
}
