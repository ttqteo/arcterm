// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// MemlintSnoozeCommands is the snooze behind Chat's memory lint card (pkg/memlintsnooze): the card reads a memory
// dir's snoozes to know it is already snoozed, and writes one when the person presses 1 day, 7 days or Don't remind
// again, and removes it on Undo. Both answer the dir's records that are still live after the call, so every card of the
// project can take the answer as the new state. The arc mod reads the same file itself at session start, with no call.
// MemlintSnooze is also the stored shape of a record in that file.
type MemlintSnoozeCommands interface {
	ReadMemlintSnoozeCommand(ctx context.Context, data CommandReadMemlintSnoozeData) ([]MemlintSnooze, error)
	WriteMemlintSnoozeCommand(ctx context.Context, data CommandWriteMemlintSnoozeData) ([]MemlintSnooze, error)
}

// the ops of CommandWriteMemlintSnoozeData
const (
	MemlintSnoozeOp_Add    = "add"
	MemlintSnoozeOp_Remove = "remove"
)

// MemlintSnooze is one press of a snooze button: the issues the card listed then (the strings of the mod's lintMemory,
// which a record matches by equality) and until when they stay quiet.
type MemlintSnooze struct {
	Id       string   `json:"id"`       // assigned by wavesrv, what Undo removes
	Problems []string `json:"problems"` // the card's issues when the button was pressed
	Until    *int64   `json:"until"`    // unix ms; null (nil) = Don't remind again, kept as an explicit null, never left out
	At       int64    `json:"at"`       // unix ms the button was pressed
}

// CommandReadMemlintSnoozeData names the memory dir, in the spelling the mod's notice carries.
type CommandReadMemlintSnoozeData struct {
	Dir string `json:"dir"`
}

// CommandWriteMemlintSnoozeData is one write to a memory dir's snoozes. Add keeps a record of Problems, quiet until Until
// (unix ms; left out = Don't remind again); wavesrv assigns its id. Remove takes the record Id out (Undo).
type CommandWriteMemlintSnoozeData struct {
	Dir      string   `json:"dir"`
	Op       string   `json:"op"` // add|remove (MemlintSnoozeOp_*)
	Problems []string `json:"problems,omitempty"`
	Until    *int64   `json:"until,omitempty"`
	Id       string   `json:"id,omitempty"`
}
