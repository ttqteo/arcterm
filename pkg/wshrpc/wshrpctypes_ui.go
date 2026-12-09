// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// UiCommands is the cockpit UI API behind `wsh ui`. The frontend serves it on wshutil.RouteId_Cockpit and
// wavesrv never does: workers each run in their own tab, and only the cockpit window can read or move
// its own view.
type UiCommands interface {
	UiStateCommand(ctx context.Context) (*UiState, error)
	UiRevealCommand(ctx context.Context, data CommandUiRevealData) (string, error)
	UiInvokeCommand(ctx context.Context, data CommandUiInvokeData) (string, error)
	UiBrainstormCloseCommand(ctx context.Context, data CommandUiBrainstormCloseData) (string, error)
	UiAgentCloseSelfCommand(ctx context.Context, data CommandUiAgentCloseSelfData) (string, error)
}

type UiState struct {
	Surface   string     `json:"surface"`
	Busy      bool       `json:"busy"`
	ModalOpen bool       `json:"modalopen"`
	Selection []string   `json:"selection"` // cockpit addresses, the same dialect reveal accepts
	Actions   []UiAction `json:"actions"`
}

type UiAction struct {
	Id          string `json:"id"`
	Label       string `json:"label"`
	Group       string `json:"group"`
	Destructive bool   `json:"destructive,omitempty"`
}

type CommandUiRevealData struct {
	Address       string `json:"address"`
	Anchor        string `json:"anchor,omitempty"`
	CallerBlockId string `json:"callerblockid,omitempty"`
	CallerCwd     string `json:"callercwd,omitempty"` // the wsh caller's working dir; a canvas address resolves against it
}

type CommandUiInvokeData struct {
	ActionId      string `json:"actionid"`
	CallerBlockId string `json:"callerblockid,omitempty"`
}

// CommandUiBrainstormCloseData closes the brainstorm the caller's agent has attached: its pane and Chat card go,
// the file stays, and the agent's next write of it brings the pane back.
type CommandUiBrainstormCloseData struct {
	File          string `json:"file"` // the brainstorm.json, absolute
	CallerBlockId string `json:"callerblockid"`
}

// CommandUiAgentCloseSelfData closes the tab of the agent whose terminal is CallerBlockId, as the person's own close
// does, with no confirm: the agent asked after the person told it to (`wsh agents close --self`), or it ended the
// conversation (Claude's EndConversation tool, through the agent-hook --end-conversation hook). The conversation goes
// on the reopen stack (Mod+Shift+T). Via names the route, for the toast and the [close] log line.
type CommandUiAgentCloseSelfData struct {
	CallerBlockId string `json:"callerblockid"`
	Via           string `json:"via"` // "command" | "endconversation"
}

const (
	UiAgentCloseSelfViaCommand         = "command"
	UiAgentCloseSelfViaEndConversation = "endconversation"
)
