// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package peer lets this machine's agents list, read and send to the agents on the person's other machines on the same
// tailnet. This file holds the names the parts share: the wire types, the hooks wavesrv fills, and the entry points.
// pkg/peer must not import pkg/wshrpc/wshserver (wshserver imports it): it reaches the roster through the hooks.
package peer

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// TailnetPort is the HTTPS port `tailscale serve` puts the peer listener on; remote mode's serve owns 443.
const TailnetPort = 47822

const (
	PathAgents = "/peer/v1/agents" // GET: ListResponse
	PathRead   = "/peer/v1/read"   // POST ReadRequest: wshrpc.CommandAgentsReadRtnData
	PathSend   = "/peer/v1/send"   // POST SendRequest: wshrpc.CommandAgentsSendRtnData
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

type ReadRequest struct {
	Tab string `json:"tab"`
}

// ListResponse is this machine's live agents, each row carrying its project's Origin.
type ListResponse struct {
	Machine string             `json:"machine"`
	Agents  []wshrpc.AgentInfo `json:"agents"`
}

// The hooks wavesrv sets at start; the peer listener serves from them.
var (
	// ListHook returns this machine's live agent roster.
	ListHook func(ctx context.Context) ([]wshrpc.AgentInfo, error)
	// ReadHook reads one live agent by tab id or unique prefix.
	ReadHook func(ctx context.Context, tab string) (*wshrpc.CommandAgentsReadRtnData, error)
	// ReceiveHook hands a prompt that arrived from another machine to the target agent.
	ReceiveHook func(ctx context.Context, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error)
)

// ErrOff is what an outgoing call returns while this machine's peer port is off.
var ErrOff = errors.New("the peer port is off on this machine: turn it on with wsh peer on")

var errNotImplemented = errors.New("not implemented")

// Callers outside pkg/peer go through these, so a test replaces them.
var (
	ListFn        = List
	ReadFn        = Read
	SendFn        = Send
	SelfMachineFn = SelfMachine
	ListAllFn     = ListAll
)

// Restore turns the peer port on again at launch when peer.json says it was on. It returns nothing: a failure shows in Status.
func Restore() {}

// On turns the peer port on, saves that to peer.json and returns the status.
func On() (*wshrpc.PeerStatusData, error) { return nil, errNotImplemented }

// Off turns the peer port off, saves that and returns the status.
func Off() (*wshrpc.PeerStatusData, error) { return nil, errNotImplemented }

// Status is the peer port's state now.
func Status() *wshrpc.PeerStatusData { return &wshrpc.PeerStatusData{Serve: "off"} }

// SelfMachine is this machine's name as peers see it (MachineName of its tailnet DNS name), or an error when
// tailscale does not say.
func SelfMachine() (string, error) { return "", errNotImplemented }

// ListAll asks every peer for its agents, concurrently. A known peer that fails comes back with Err set; an unknown
// device that does not answer is left out. It returns nothing when the peer port is off.
func ListAll(ctx context.Context) []wshrpc.PeerAgents { return nil }

// List asks one machine (short or full name) for its agents, with each row's Machine set. It returns ErrOff when the
// peer port is off, and an error when the machine is not on the tailnet.
func List(ctx context.Context, machine string) (wshrpc.PeerAgents, error) {
	return wshrpc.PeerAgents{}, errNotImplemented
}

// Read reads the agent tab on machine. The target's own refusal comes back as its error text.
func Read(ctx context.Context, machine, tab string) (*wshrpc.CommandAgentsReadRtnData, error) {
	return nil, errNotImplemented
}

// Send hands req to the agent req.Tab on machine and returns what it answered. A machine that cannot be reached is an error.
func Send(ctx context.Context, machine string, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
	return nil, errNotImplemented
}
