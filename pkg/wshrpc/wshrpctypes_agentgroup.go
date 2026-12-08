// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// AgentGroupCommands is the Agent rail's By work mode: one cheap model turn reads the titles and activity lines of
// the agents no initiative or run anchors, and puts each into a labelled block (pkg/agentgroup).
type AgentGroupCommands interface {
	// answers at once with an empty map when the turn can't run or fails: the rail leaves those agents unplaced and never waits
	AgentGroupCommand(ctx context.Context, data CommandAgentGroupData) (*AgentGroupRtnData, error)
}

type AgentGroupSession struct {
	SessionID string `json:"sessionid"`
	Title     string `json:"title"`
	Activity  string `json:"activity"`
}

// CommandAgentGroupData is one batch for one call. Known are the labels the rail is drawing now, so a new session joins
// an existing block when it fits.
type CommandAgentGroupData struct {
	Sessions []AgentGroupSession `json:"sessions"`
	Known    []string            `json:"known,omitempty"`
}

// AgentGroupRtnData: Labels is session id -> block label, holding only the sessions the model placed. Unavailable is
// "nokey" when the headless runtime is openrouter and no key is stored: the rail says the feature is off rather than
// dropping every session into Other in silence. "" when the turn ran.
type AgentGroupRtnData struct {
	Labels      map[string]string `json:"labels"`
	Unavailable string            `json:"unavailable,omitempty"`
}
