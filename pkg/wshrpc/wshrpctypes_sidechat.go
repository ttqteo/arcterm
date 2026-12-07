// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// SideChatCommands is the side chat on Chat's right rail (pkg/sidechat): the person selects a passage in an agent's
// Chat, asks about it, and each question is one fresh no-tools sonnet call that wavesrv runs; the agent itself is sent
// nothing. The thread is kept per agent block. The answer streams: an ask returns at once with the question queued,
// and Event_SideChatUpdate carries the whole answer so far until the message is done or failed.
type SideChatCommands interface {
	SideChatAskCommand(ctx context.Context, data CommandSideChatAskData) (*SideChatThread, error)
	SideChatGetCommand(ctx context.Context, data CommandSideChatGetData) (*SideChatThread, error)
}

// the states of a SideChatMessage (and of a SideChatUpdateData)
const (
	SideChatState_Queued    = "queued"    // waiting for one of the shared call slots
	SideChatState_Answering = "answering" // the call is running; Answer holds what has streamed so far
	SideChatState_Done      = "done"
	SideChatState_Failed    = "failed"
)

// CommandSideChatAskData is one question about a passage. Turns is the agent's recent turns as Chat draws them, oldest
// first (the frontend sends them the way chatsuggest sends Recent); the server caps them.
type CommandSideChatAskData struct {
	BlockId  string   `json:"blockid"`
	Quote    string   `json:"quote,omitempty"` // the selected passage; the server caps it
	Question string   `json:"question"`
	Turns    []string `json:"turns,omitempty"`
}

// CommandSideChatGetData asks for one agent block's thread.
type CommandSideChatGetData struct {
	BlockId string `json:"blockid"`
}

// SideChatThread is the questions asked about one agent block, oldest first. Ts is the last activity (UnixMilli).
type SideChatThread struct {
	BlockId  string            `json:"blockid"`
	Messages []SideChatMessage `json:"messages"`
	Ts       int64             `json:"ts"`
}

// SideChatMessage is one question and its answer. Quote is the passage as it was sent (after the server's cap), so the
// pane shows what the model was given. Answer is what has streamed so far while State is "answering". StartTs is when
// the call began and EndTs when it ended (UnixMilli); Ts is when the question was asked.
type SideChatMessage struct {
	Id       string `json:"id"`
	Question string `json:"question"`
	Quote    string `json:"quote,omitempty"`
	Answer   string `json:"answer,omitempty"`
	Error    string `json:"error,omitempty"`
	Model    string `json:"model,omitempty"`
	State    string `json:"state"` // SideChatState_*
	Ts       int64  `json:"ts"`
	StartTs  int64  `json:"startts,omitempty"`
	EndTs    int64  `json:"endts,omitempty"`
	Tokens   int    `json:"tokens,omitempty"` // the call's token total, once it ended
}

// SideChatUpdateData is the payload of wps.Event_SideChatUpdate: one message's state change or stream step. Answer is
// the whole answer so far, never a delta, so a subscriber that missed an event is still right at the next one.
type SideChatUpdateData struct {
	BlockId string `json:"blockid"`
	MsgId   string `json:"msgid"`
	State   string `json:"state"` // SideChatState_*
	Answer  string `json:"answer,omitempty"`
	Error   string `json:"error,omitempty"`
	StartTs int64  `json:"startts,omitempty"`
	EndTs   int64  `json:"endts,omitempty"`
}
