// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// types and methods for wsh rpc calls
package wshrpc

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

type RespOrErrorUnion[T any] struct {
	Response T
	Error    error
}

type MultiArg struct {
	Args []any `json:"args"`
}

// Instructions for adding a new RPC call
// * methods must end with Command
// * methods must take context as their first parameter
// * methods may take additional typed parameters, and may return either just an error, or one return value plus an error
// * after modifying WshRpcInterface, run `task generate` to regnerate bindings

type WshRpcInterface interface {
	CoreCommands
	BlockCommands
	ProjectCommands
	GitCommands
	DevServerCommands
	AgentCommands
	AgentSyncCommands
	LearnCommands
	ToolsCommands
	ServicesCommands
	VerifyCommands
	XmasTreeCommands
	SessionCommands
	StorageCommands
	ChannelCommands
	RunCommands
	RunQueueCommands
	RunStartCommands
	DumeCommands
	DagCommands
	JobQueueCommands
	CleanSlateCommands
	MachineCommands
	JarvisCommands
	EffortCommands
	SessionIdeasCommands
	NoteCommands
	CouncilCommands
	SecretCommands
	ClaudeAccountCommands
	GitAccountCommands
	AskCommands
	AgentPermCommands
	ScreenDialogCommands
	ClaudeCmdsCommands
	ShellCompleteCommands
	NotifyCommands
	TelegramCommands
	RemoteCommands
	PeerCommands
	VaultCommands
	UiCommands
	StreamCommands
	DocCommands
	ResMonCommands
	MemHygieneCommands
	WorkflowScanCommands
	TranslateCommands
	ChatSuggestCommands
	StudyCommands
	SideChatCommands
	BugReportCommands
	BoardCommands
	PairCommands
	AgentGroupCommands
	ResearchCommands
	WshRpcRemoteFileInterface
	WshRpcFileInterface
}

type CoreCommands interface {
	AuthenticateCommand(ctx context.Context, data string) (CommandAuthenticateRtnData, error)
	AuthenticateTokenCommand(ctx context.Context, data CommandAuthenticateTokenData) (CommandAuthenticateRtnData, error)
	AuthenticateTokenVerifyCommand(ctx context.Context, data CommandAuthenticateTokenData) (CommandAuthenticateRtnData, error) // (special) validates token without binding, root router only
	RouteAnnounceCommand(ctx context.Context) error                                                                            // (special) announces a new route to the main router
	RouteUnannounceCommand(ctx context.Context) error                                                                          // (special) unannounces a route to the main router
	SetPeerInfoCommand(ctx context.Context, peerInfo string) error
	MessageCommand(ctx context.Context, data CommandMessageData) error
	GetMetaCommand(ctx context.Context, data CommandGetMetaData) (waveobj.MetaMapType, error)
	SetMetaCommand(ctx context.Context, data CommandSetMetaData) error
	ResolveIdsCommand(ctx context.Context, data CommandResolveIdsData) (CommandResolveIdsRtnData, error)
	EventPublishCommand(ctx context.Context, data wps.WaveEvent) error
	EventSubCommand(ctx context.Context, data wps.SubscriptionRequest) error
	EventUnsubCommand(ctx context.Context, data string) error
	EventReadHistoryCommand(ctx context.Context, data CommandEventReadHistoryData) ([]*wps.WaveEvent, error)
	WriteTempFileCommand(ctx context.Context, data CommandWriteTempFileData) (string, error)
	SetConfigCommand(ctx context.Context, data MetaSettingsType) error
	GetFullConfigCommand(ctx context.Context) (wconfig.FullConfigType, error)
	WaveInfoCommand(ctx context.Context) (*WaveInfoData, error)
	PathCommand(ctx context.Context, data PathCommandData) (string, error)
	UpdateWorkspaceTabIdsCommand(ctx context.Context, workspaceId string, tabIds []string) error
	GetAllBadgesCommand(ctx context.Context) ([]baseds.BadgeEvent, error)
	// eventrecv is special, it's handled internally by WshRpc with EventListener
	EventRecvCommand(ctx context.Context, data wps.WaveEvent) error
	// emain
	// ai
	// rtinfo
	GetRTInfoCommand(ctx context.Context, data CommandGetRTInfoData) (*waveobj.ObjRTInfo, error)
	SetRTInfoCommand(ctx context.Context, data CommandSetRTInfoData) error
	// jobs
}

// for frontend
type WshServerCommandMeta struct {
	CommandType string `json:"commandtype"`
}

type RpcOpts struct {
	Timeout    int64  `json:"timeout,omitempty"`
	NoResponse bool   `json:"noresponse,omitempty"`
	Route      string `json:"route,omitempty"`

	StreamCancelFn func(context.Context) error `json:"-"` // this is an *output* parameter, set by the handler
}

type RpcContext struct {
	SockName  string `json:"sockname,omitempty"`  // the domain socket name
	RouteId   string `json:"routeid"`             // the routeid from the jwt
	ProcRoute bool   `json:"procroute,omitempty"` // use a random procid for route
	BlockId   string `json:"blockid,omitempty"`   // blockid for this rpc
	Conn      string `json:"conn,omitempty"`      // the conn name
	IsRouter  bool   `json:"isrouter,omitempty"`  // if this is for a sub-router
}

func (rc RpcContext) GenerateRouteId() string {
	if rc.RouteId != "" {
		return rc.RouteId
	}
	return "proc:" + uuid.New().String()
}

type CommandAuthenticateRtnData struct {
	RouteId string `json:"routeid"`

	// these fields are only set when doing a token swap
	Env            map[string]string `json:"env,omitempty"`
	InitScriptText string            `json:"initscripttext,omitempty"`
	RpcContext     *RpcContext       `json:"rpccontext,omitempty"`
}

type CommandAuthenticateTokenData struct {
	Token string `json:"token"`
}

type CommandMessageData struct {
	Message string `json:"message"`
}

type CommandGetMetaData struct {
	ORef waveobj.ORef `json:"oref"`
}

type CommandSetMetaData struct {
	ORef waveobj.ORef        `json:"oref"`
	Meta waveobj.MetaMapType `json:"meta"`
}

type CommandResolveIdsData struct {
	BlockId string   `json:"blockid"`
	Ids     []string `json:"ids"`
}

type CommandResolveIdsRtnData struct {
	ResolvedIds map[string]waveobj.ORef `json:"resolvedids"`
}

type CommandEventReadHistoryData struct {
	Event    string `json:"event"`
	Scope    string `json:"scope"`
	MaxItems int    `json:"maxitems"`
}

type CommandWriteTempFileData struct {
	FileName string `json:"filename"`
	Data64   string `json:"data64"`
	// Keep writes it under ~/.arc/attachments instead of the OS temp dir: no sweep removes it, so a transcript that
	// names it still shows it later; Settings → Storage cleans them
	Keep bool `json:"keep,omitempty"`
}

const (
	TimeSeries_Cpu = "cpu"
)

type MetaSettingsType struct {
	waveobj.MetaMapType
}

func (m *MetaSettingsType) UnmarshalJSON(data []byte) error {
	var metaMap waveobj.MetaMapType
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&metaMap); err != nil {
		return err
	}
	*m = MetaSettingsType{MetaMapType: metaMap}
	return nil
}

func (m MetaSettingsType) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.MetaMapType)
}

type BranchInfo struct {
	Name string `json:"name"`
	Age  string `json:"age"`
	// True for a refs/remotes ref. The picker groups on this; the New Agent launcher never sees one.
	Remote bool `json:"remote,omitempty"`
}

type WaveInfoData struct {
	Version   string `json:"version"`
	ClientId  string `json:"clientid"`
	BuildTime string `json:"buildtime"`
	ConfigDir string `json:"configdir"`
	DataDir   string `json:"datadir"`
}

type SubagentFileInfo struct {
	AgentId        string `json:"agentid"`
	TranscriptPath string `json:"transcriptpath"`
	FirstPrompt    string `json:"firstprompt"`
	StartedAtMs    int64  `json:"startedatms"`     // its first record's time, else its file's last write
	LastWriteMs    int64  `json:"lastwritems"`     // its file's last write: for a finished child, about when it ended
	Done           bool   `json:"done"`            // finished: its own last record ends it, or EndStatus does
	Model          string `json:"model,omitempty"` // the model of the child's latest assistant turn; "" before its first
	// how the parent's <task-notification> for this child (task id = AgentId) says it ended: completed, failed, killed
	// or stopped; "" when the child ended on its own record first, or no notification ends it
	EndStatus string `json:"endstatus,omitempty"`
	// Stopped: the person's interrupt marker ended it, or its meta says stoppedByUser. Done stays true too, so every
	// reader of Done is unchanged.
	Stopped bool `json:"stopped,omitempty"`
	// EndedAtMs is the time of its last user or assistant record, once Done; 0 before.
	EndedAtMs int64 `json:"endedatms,omitempty"`
	// From the child's agent-<id>.meta.json: the Agent / Task call that spawned it, its subagent type and description,
	// and whether it was spawned to run in the background.
	ToolUseId   string `json:"tooluseid,omitempty"`
	AgentType   string `json:"agenttype,omitempty"`
	Description string `json:"description,omitempty"`
	Background  bool   `json:"background,omitempty"`
	// ToolCount is the distinct tool calls the child made, leaving out the handback; nil unless the listing asked for
	// Counts.
	ToolCount *int `json:"toolcount,omitempty"`
	// CurrentCall is the latest call still waiting on its result, only while the child is not Done; never the handback.
	CurrentCall *SubagentLiveCall `json:"currentcall,omitempty"`
}

// SubagentLiveCall is the call a running subagent waits on a result for. Input keeps only the keys that step naming
// reads, each cut short, so a running Write does not ship its file body on every poll.
type SubagentLiveCall struct {
	Name        string            `json:"name,omitempty"`
	Input       map[string]string `json:"input,omitempty"`
	StartedAtMs int64             `json:"startedatms,omitempty"`
}

type UsageBucket struct {
	Harness         string   `json:"harness"`
	Provider        string   `json:"provider"`
	Model           string   `json:"model"`
	Day             string   `json:"day"`
	Session         string   `json:"session,omitempty"`
	Input           int      `json:"input"`
	Output          int      `json:"output"`
	Reasoning       int      `json:"reasoning"`
	CacheRead       int      `json:"cacheread"`
	CacheCreate     int      `json:"cachecreate"`
	CacheCreate1h   int      `json:"cachecreate1h"`
	ReportedCostUsd *float64 `json:"reportedcostusd,omitempty"`
	Msgs            int      `json:"msgs"`
}

type SessionInfo struct {
	ID             string   `json:"id"`
	Runtime        string   `json:"runtime"`
	ProjectPath    string   `json:"projectpath"`
	ProjectName    string   `json:"projectname"`
	Branch         string   `json:"branch"`
	Task           string   `json:"task"`
	Model          string   `json:"model"`
	TokensTotal    int      `json:"tokenstotal"`
	LastActiveTs   int64    `json:"lastactivets"`
	ResumeCommand  string   `json:"resumecommand"`
	TranscriptPath string   `json:"transcriptpath"`
	ResumeArgs     []string `json:"resumeargs,omitempty"`
}

type SessionEvent struct {
	Type string `json:"type"`
	Ts   int64  `json:"ts"`
	Text string `json:"text"`
}

type SessionActivity struct {
	ID             string         `json:"id"`
	Runtime        string         `json:"runtime"`
	ProjectPath    string         `json:"projectpath"`
	ProjectName    string         `json:"projectname"`
	Branch         string         `json:"branch"`
	Task           string         `json:"task"`
	Model          string         `json:"model"`
	TokensTotal    int            `json:"tokenstotal"`
	LastActiveTs   int64          `json:"lastactivets"`
	ResumeCommand  string         `json:"resumecommand"`
	ResumeArgs     []string       `json:"resumeargs,omitempty"`
	TranscriptPath string         `json:"transcriptpath"`
	Status         string         `json:"status"`
	StartedTs      int64          `json:"startedts"`
	DurationMs     int64          `json:"durationms"`
	Events         []SessionEvent `json:"events"`
	// set for a session an orchestrator run launched: the lead's run and channel, and for a child the task
	// it works. Role is lead | worker | review, or a stage session's plan-reviewer | verifier | land-resolver, and a
	// stage session's StageRunId is its own run, which the dag's stage names its sessions by.
	RunId      string `json:"runid,omitempty"`
	ChannelId  string `json:"channelid,omitempty"`
	TaskId     string `json:"taskid,omitempty"`
	Role       string `json:"role,omitempty"`
	StageRunId string `json:"stagerunid,omitempty"`
	// ProjectRoot is set for a run's session whose cwd is one of the engine's trees: the checkout of the run's
	// project, which the sidebar files it under. ProjectPath stays the tree, where its transcript lives.
	ProjectRoot string `json:"projectroot,omitempty"`
}

type PathCommandData struct {
	PathType     string `json:"pathtype"`
	OpenExternal bool   `json:"openexternal"`
}

type CommandGetRTInfoData struct {
	ORef waveobj.ORef `json:"oref"`
}

type CommandSetRTInfoData struct {
	ORef   waveobj.ORef   `json:"oref"`
	Data   map[string]any `json:"data" tstype:"ObjRTInfo"`
	Delete bool           `json:"delete,omitempty"`
}

type StreamMeta struct {
	Id            string `json:"id"`   // streamid
	RWnd          int64  `json:"rwnd"` // initial receive window size
	ReaderRouteId string `json:"readerrouteid"`
	WriterRouteId string `json:"writerrouteid"`
}

// ProcessInfo holds per-process information for the Resource Manager (a row of a ResMonGroup).
// Mem, MemPct, Cpu, and NumThreads are set to -1 when the data is unavailable
// (e.g. access denied opening an elevated process).
type ProcessInfo struct {
	Pid        int32   `json:"pid"`
	Ppid       int32   `json:"ppid,omitempty"`
	Name       string  `json:"name,omitempty"`     // image name, e.g. claude.exe
	Command    string  `json:"command,omitempty"`  // full command line
	CreateTs   int64   `json:"createts,omitempty"` // epoch ms
	Depth      int     `json:"depth"`              // tree depth in its group, 0 = root
	Role       string  `json:"role,omitempty"`     // Arc role name
	Tag        string  `json:"tag,omitempty"`      // agent | launcher | console | shell
	Status     string  `json:"status,omitempty"`
	User       string  `json:"user,omitempty"`
	Mem        int64   `json:"mem"`             // working set (resident set size) in bytes; -1 if unavailable
	Gpu        float64 `json:"gpu,omitempty"`   // percent of its busiest GPU engine (Windows, read only while the others are asked for)
	MemPct     float64 `json:"mempct"`          // memory percent; -1 if unavailable
	Cpu        float64 `json:"cpu"`             // % of the whole machine; -1 if unavailable
	NumThreads int32   `json:"numthreads"`      // -1 if unavailable
	Ports      []int   `json:"ports,omitempty"` // tcp ports it listens on (resmon only); empty where it is not sampled
	Gone       bool    `json:"gone,omitempty"`
}
