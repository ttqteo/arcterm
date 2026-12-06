// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// ClaudeCmdsCommands is the wire of the chat view's `/` menu (pkg/claudecmds reads the files).
type ClaudeCmdsCommands interface {
	// ListClaudeCommandsCommand lists the skills and slash commands Claude Code offers in a folder: the project's,
	// the user's and the enabled plugins'. It never fails for a missing or malformed file.
	ListClaudeCommandsCommand(ctx context.Context, data CommandListClaudeCommandsData) ([]ClaudeCommandInfo, error)
	// SetClaudeLiveCommandsCommand keeps the list a running Claude session offers (the arc mod publishes it through
	// `wsh claudecmds set`) as the newest for the agent's block, replacing the one before. It lives in wavesrv's
	// memory only and is refused for an empty block id or a list over 2,000 entries.
	SetClaudeLiveCommandsCommand(ctx context.Context, data CommandSetClaudeLiveCommandsData) error
	// GetClaudeLiveCommandsCommand is the newest live list of a block, or nil when the block has none (an agent that
	// started before the mod published, a sleeping agent, wavesrv just restarted): the chat view then falls back to
	// ListClaudeCommandsCommand.
	GetClaudeLiveCommandsCommand(ctx context.Context, data CommandGetClaudeLiveCommandsData) ([]ClaudeCommandInfo, error)
	// RequestClaudeSessionCommand asks a block's Claude session (its arc mod, over the agentctl stream) to publish a
	// snapshot of its skills and MCP servers; false, not an error, when the mod has no open stream or a full one.
	RequestClaudeSessionCommand(ctx context.Context, data CommandRequestClaudeSessionData) (bool, error)
	// SetClaudeSessionCommand keeps the snapshot a block's Claude session publishes (`wsh claudesession set`), in
	// wavesrv's memory only, stamped with wavesrv's clock.
	SetClaudeSessionCommand(ctx context.Context, data CommandSetClaudeSessionData) error
	// GetClaudeSessionCommand is a block's newest snapshot and its stamp; ts 0 and an empty snapshot when it has none.
	GetClaudeSessionCommand(ctx context.Context, data CommandGetClaudeSessionData) (ClaudeSessionSnapshot, error)
	// SetClaudeMcpServerCommand asks a block's Claude session to run /mcp enable|disable <server>; false when its mod
	// has no open stream. The mod answers with the snapshot it publishes next.
	SetClaudeMcpServerCommand(ctx context.Context, data CommandSetClaudeMcpServerData) (bool, error)
	// SetClaudeSkillOverrideCommand turns a skill on or off in a session's project (its local settings) or in every
	// project (the user settings), as /skills does: a skill has no command form, and the mod cannot write settings.
	SetClaudeSkillOverrideCommand(ctx context.Context, data CommandSetClaudeSkillOverrideData) error
}

type CommandRequestClaudeSessionData struct {
	BlockId string `json:"blockid"`
}

// CommandSetClaudeSessionData carries the snapshot as JSON object text: its shape is the frontend's
// (frontend/app/view/agents/sessiontoggles.ts), opaque to wavesrv.
type CommandSetClaudeSessionData struct {
	BlockId  string `json:"blockid"`
	Snapshot string `json:"snapshot"`
}

type CommandGetClaudeSessionData struct {
	BlockId string `json:"blockid"`
}

// ClaudeSessionSnapshot is a block's newest session snapshot, stamped with wavesrv's clock in unix ms when it arrived.
type ClaudeSessionSnapshot struct {
	Ts       int64  `json:"ts"`
	Snapshot string `json:"snapshot"`
}

type CommandSetClaudeMcpServerData struct {
	BlockId string `json:"blockid"`
	Server  string `json:"server"` // the name /mcp enable|disable takes
	Enable  bool   `json:"enable"`
}

// CommandSetClaudeSkillOverrideData names the session's working directory as Cwd: its project's local settings are
// the project scope's file. Scope is "project" or "user".
type CommandSetClaudeSkillOverrideData struct {
	Cwd   string `json:"cwd"`
	Skill string `json:"skill"`
	Scope string `json:"scope"`
	On    bool   `json:"on"`
}

type CommandListClaudeCommandsData struct {
	Cwd string `json:"cwd"`
}

type CommandSetClaudeLiveCommandsData struct {
	BlockId  string              `json:"blockid"`
	Commands []ClaudeCommandInfo `json:"commands"`
}

type CommandGetClaudeLiveCommandsData struct {
	BlockId string `json:"blockid"`
}

// ClaudeCommandInfo is one entry of the menu: Name has no leading slash (a plugin's is `<plugin>:<name>`). From the
// disk (ListClaudeCommandsCommand) Source is "skill" or "command"; from a live list (the Get/Set commands above) it
// is Claude Code's own, "builtin", "plugin", "user" or "mcp", and Plugin names the plugin of a "plugin" entry.
type ClaudeCommandInfo struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Source      string `json:"source"`
	Plugin      string `json:"plugin,omitempty"`
}
