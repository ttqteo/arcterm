// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package peer lets this machine's agents list, read and send to the agents on the person's other machines on the same
// tailnet. This file holds the names the parts share: the wire types, the hooks wavesrv fills, and the entry points.
// pkg/peer must not import pkg/wshrpc/wshserver (wshserver imports it): it reaches the roster through the hooks.
package peer

import (
	"context"
	"errors"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// TailnetPort is the HTTPS port `tailscale serve` puts the peer listener on; remote mode's serve owns 443.
const TailnetPort = 47822

const (
	PathAgents = "/peer/v1/agents" // GET: ListResponse
	PathRead   = "/peer/v1/read"   // POST ReadRequest: wshrpc.CommandAgentsReadRtnData
	PathSend   = "/peer/v1/send"   // POST SendRequest: wshrpc.CommandAgentsSendRtnData
	PathLive   = "/peer/v1/live"   // GET: a ListResponse per line, one now and one after each change (live.go)
	PathAnswer = "/peer/v1/answer" // POST AnswerRequest: {}
	PathFiles  = "/peer/v1/files"  // POST FilesRequest: wshrpc.CommandPeerAgentsFilesRtnData
	PathPermit = "/peer/v1/permit" // POST PermitRequest: {}
	PathStart  = "/peer/v1/start"  // GET: wshrpc.PeerStartOptions; POST StartRequest: wshrpc.CommandPeerAgentsStartRtnData
	PathAct    = "/peer/v1/act"    // POST ActRequest: wshrpc.CommandPeerAgentsActRtnData
	PathFollow = "/peer/v1/follow" // GET ?tab=[&tasks=1]: a line of wshrpc.PeerTurn after each change, held open; tasks keeps its "task" messages
	PathAttach = "/peer/v1/attach" // POST AttachRequest: AttachResponse
	PathPhone  = "/peer/v1/phone/" // the phone page's own API below it (phone.go): remotemode.MachineAPI
)

// Sender is the agent a send came from: its machine's name, its tab, and its display name.
type Sender struct {
	Machine string `json:"machine"`
	Tab     string `json:"tab"`
	Name    string `json:"name"`
}

type SendRequest struct {
	Tab  string `json:"tab"`
	Text string `json:"text"`
	From Sender `json:"from"`
}

// ReadRequest's Messages asks for a page of the agent's prompts and answers too; a build that predates it ignores it and
// answers without them.
type ReadRequest struct {
	Tab      string                      `json:"tab"`
	Messages *wshrpc.AgentsMessagesQuery `json:"messages,omitempty"`
}

// AnswerRequest answers the ask AskId of the agent in Tab.
type AnswerRequest struct {
	Tab     string                   `json:"tab"`
	AskId   string                   `json:"askid"`
	Answers []baseds.AgentAnswerItem `json:"answers"`
}

// PermitRequest allows once, or denies, the permission request Id that the terminal of the agent in Tab shows.
type PermitRequest struct {
	Tab   string `json:"tab"`
	Id    string `json:"id"`
	Allow bool   `json:"allow"`
}

// ActRequest does one thing to the agent in Tab: Act is a wshrpc.PeerAct_ value, Name the new name of a rename ("" goes
// back to the agent's own), Force a sleep that stops its background tasks too, Ts when a later mark was made (0: now).
type ActRequest struct {
	Tab   string `json:"tab"`
	Act   string `json:"act"`
	Name  string `json:"name,omitempty"`
	Force bool   `json:"force,omitempty"`
	Ts    int64  `json:"ts,omitempty"`
}

// AttachRequest keeps a copy of a file here, for a prompt to an agent here to name.
type AttachRequest struct {
	Name string `json:"name"`
	Data []byte `json:"data"`
}

// AttachResponse: Path is the copy's absolute path on the machine that keeps it.
type AttachResponse struct {
	Path string `json:"path"`
}

// StartRequest starts an agent in one of the projects PathStart's GET listed, with Goal as its first prompt. Model is a
// listed model's id, "" for the project's default.
type StartRequest struct {
	Path  string `json:"path"`
	Goal  string `json:"goal"`
	Model string `json:"model,omitempty"`
}

// FilesRequest reads the folder the agent in Tab works in. It names no folder: the agent's machine knows it, and Path is
// inside it.
type FilesRequest struct {
	Tab  string `json:"tab"`
	What string `json:"what"` // a wshrpc.PeerFiles_ value
	Path string `json:"path,omitempty"`
}

// UnknownRead is FilesHook's answer to a What it does not know. Files tells an older machine by its text.
func UnknownRead(what string) error { return fmt.Errorf("unknown read %q", what) }

// ListResponse is this machine's live agents, each row carrying its project's Origin.
type ListResponse struct {
	Machine string             `json:"machine"`
	Agents  []wshrpc.AgentInfo `json:"agents"`
}

// The hooks wavesrv sets at start; the peer listener serves from them.
var (
	// ListHook returns this machine's live agent roster.
	ListHook func(ctx context.Context) ([]wshrpc.AgentInfo, error)
	// ReadHook reads one live agent by tab id or unique prefix, with a page of its messages when msgs asks for one.
	ReadHook func(ctx context.Context, tab string, msgs *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error)
	// ReceiveHook hands a prompt that arrived from another machine to the target agent.
	ReceiveHook func(ctx context.Context, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error)
	// AnswerHook answers the question a live agent is asking, as the person would here.
	AnswerHook func(ctx context.Context, req AnswerRequest) error
	// FilesHook reads the changes, the file list or one file of a live agent's folder.
	FilesHook func(ctx context.Context, req FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error)
	// PermitHook answers the permission prompt a live agent shows.
	PermitHook func(ctx context.Context, req PermitRequest) error
	// ActHook wakes, puts to sleep, renames, closes, pins or marks a live agent.
	ActHook func(ctx context.Context, req ActRequest) (*wshrpc.CommandPeerAgentsActRtnData, error)
	// AttachHook keeps a copy of a file a prompt from another machine names, and returns its path.
	AttachHook func(ctx context.Context, req AttachRequest) (string, error)
	// StartOptionsHook lists what a new agent here can be started with, and StartHook starts one.
	StartOptionsHook func(ctx context.Context) (*wshrpc.PeerStartOptions, error)
	StartHook        func(ctx context.Context, req StartRequest) (*wshrpc.CommandPeerAgentsStartRtnData, error)
	// FollowHook sends the turn a live agent is in, as it stands and after each change, until ctx ends.
	FollowHook func(ctx context.Context, tab string, send func(wshrpc.PeerTurn) error) error
	// LiveHook hears each change of a followed machine's agents. While it is nil no machine is followed.
	LiveHook func(p wshrpc.PeerAgents)
)

// ErrOff is what an outgoing call returns while this machine's peer port is off.
var ErrOff = errors.New("the peer port is off on this machine: turn it on with wsh peer on")

// Callers outside pkg/peer go through these, so a test replaces them.
var (
	ListFn        = List
	ReadFn        = Read
	SendFn        = Send
	AnswerFn      = Answer
	FilesFn       = Files
	PermitFn      = Permit
	ActFn         = Act
	StopFn        = Stop
	AttachFn      = Attach
	StartFn       = Start
	StartListFn   = StartOptions
	FollowFn      = Follow
	SelfMachineFn = SelfMachine
	ListAllFn     = ListAll
)
