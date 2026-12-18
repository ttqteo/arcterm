// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"
	"encoding/json"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

// AgentPermCommands is the wire of the chat view's permission card (pkg/agentperm holds the queue).
type AgentPermCommands interface {
	// AgentPermissionRaiseCommand queues one permission prompt Claude Code is showing: `wsh agent-hook` sends it
	// from the PermissionRequest hook.
	AgentPermissionRaiseCommand(ctx context.Context, data CommandAgentPermissionRaiseData) error
	// AgentPermissionAnswerCommand answers the head of the queue, Allow (types `1`, or `2` with Choice 2: the
	// prompt's second option, "Yes, and don't ask again") or Deny (types Esc). It
	// refuses a request that is not the head with agentperm.ErrNotPending, and an Allow on a head the chat cannot
	// answer (its choices are not known: ExitPlanMode's plan menu, an MCP tool's) with its own error, "this prompt
	// is answered in the terminal"; Deny on that head still types Esc.
	AgentPermissionAnswerCommand(ctx context.Context, data CommandAgentPermissionAnswerData) error
	// AgentPermissionPendingCommand is the current queue of a block, for a pane that mounts after a reload.
	AgentPermissionPendingCommand(ctx context.Context, oref string) (baseds.AgentPermissionData, error)
}

// ScreenDialogCommands carries what the cockpit reads off an agent's screen that no hook reports.
type ScreenDialogCommands interface {
	// AgentScreenDialogCommand says the cockpit read a dialog on the screen of a Claude agent whose last report is a
	// Notification wavesrv rewrote to working over a safeguards retry: the retry was flagged too and Claude Code shows
	// its "Session paused" menu. wavesrv then reports the agent waiting, until a key that answers the menu reports it
	// working again (wshserver_promptanswer.go). Any other last report is left as it is.
	AgentScreenDialogCommand(ctx context.Context, data CommandAgentScreenDialogData) error
}

type CommandAgentScreenDialogData struct {
	ORef string `json:"oref"`
	// Title is the dialog's first row ("Session paused"), the waiting report's Detail
	Title string `json:"title,omitempty"`
}

type CommandAgentPermissionRaiseData struct {
	ORef      string          `json:"oref"`
	ToolName  string          `json:"toolname"`
	ToolInput json.RawMessage `json:"toolinput"`
}

type CommandAgentPermissionAnswerData struct {
	ORef  string `json:"oref"`
	Id    string `json:"id"`
	Allow bool   `json:"allow"`
	// Choice picks which option an Allow types: 0 or 1 the first (`1`), 2 the second (`2`). Any value but 0, 1 or 2 is an
	// error, Allow or Deny; a Deny types no option.
	Choice int `json:"choice,omitempty"`
	// Screen answers a ScreenPick request (the Artifact tool's No/Yes list): an Allow moves the cursor Moves rows (down
	// when positive, up when negative, at most 8) to the Yes the chat read off the terminal, then presses Enter. A
	// ScreenPick request takes an Allow only this way, and only it takes one; Choice stays 0.
	Screen bool `json:"screen,omitempty"`
	Moves  int  `json:"moves,omitempty"`
}
