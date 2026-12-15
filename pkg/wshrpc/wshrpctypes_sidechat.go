// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// SideChatCommands is the side chat on Chat's right rail (pkg/sidechat): a /btw typed in Chat, or a question about a
// passage the person selected, starts a chat of its own in the rail's Ask tab, and a follow-up adds to it. wavesrv
// answers each question with the arc mod's fork of the live session, or with one fresh no-tools sonnet call where there
// is no fork (and, for a sleeping agent, a headless fork of its session file on request); the agent itself is sent no
// prompt. A block keeps several chats. The answer arrives through Event_SideChatUpdate: an ask returns at once with the
// question queued, and the event carries the whole answer so far (a fork's answer lands whole) until the message is done
// or failed.
type SideChatCommands interface {
	// SideChatAskCommand puts a question in a chat (a new one when data.ChatId is empty) and answers that chat, the
	// question queued or answering.
	SideChatAskCommand(ctx context.Context, data CommandSideChatAskData) (*SideChatThread, error)
	// SideChatListCommand answers a block's chats, newest first by when each started; never nil.
	SideChatListCommand(ctx context.Context, data CommandSideChatListData) ([]SideChatThread, error)
	// SideChatEndCommand is the arc mod handing back a fork's answer (`wsh sidechat end`), or why there is none.
	SideChatEndCommand(ctx context.Context, data CommandSideChatEndData) error
}

// the states of a SideChatMessage (and of a SideChatUpdateData)
const (
	SideChatState_Queued    = "queued"    // waiting for one of the shared call slots
	SideChatState_Answering = "answering" // the call is running; Answer holds what has streamed so far
	SideChatState_Done      = "done"
	SideChatState_Failed    = "failed"
)

// who answered a message (SideChatMessage.Model): the live session's fork through its arc mod, one sonnet call with no
// tools, or a headless fork of the sleeping agent's session file (the "Ask the whole session" button's)
const (
	SideChatEngine_Session = "session"
	SideChatEngine_Sonnet  = "sonnet"
	SideChatEngine_Resumed = "resumed"
)

// why a message was answered by sonnet where the session's fork was wanted (SideChatMessage.Fallback): the agent
// sleeps, the block has no session mod stream (a pi or codex agent, a mod that is not running), or the fork failed or ran
// out its wait, written "fork: <why>"
const (
	SideChatFallback_Asleep = "asleep"
	SideChatFallback_NoMod  = "nomod"
	SideChatFallback_Fork   = "fork"
)

// CommandSideChatAskData is one question. ChatId names the chat it goes into; "" starts a new one. Quote is the passage
// the person selected, which a new chat carries at its top. Turns is the agent's recent turns as Chat draws them,
// oldest first (the frontend sends them the way chatsuggest sends Recent), for the sonnet call; the server caps them.
// Btw says a /btw typed in Chat started the chat, and Anchor is then the uuid of the last Chat entry that has one at the
// time, where Chat draws the chat's link. Engine "" lets wavesrv pick who answers; "resumed" is the "Ask the whole
// session" button's.
type CommandSideChatAskData struct {
	BlockId  string   `json:"blockid"`
	ChatId   string   `json:"chatid,omitempty"` // "" starts a new chat
	Btw      bool     `json:"btw,omitempty"`
	Anchor   string   `json:"anchor,omitempty"`
	Engine   string   `json:"engine,omitempty"` // "" lets wavesrv pick; SideChatEngine_Resumed is the button's
	Quote    string   `json:"quote,omitempty"`  // the selected passage; the server caps it
	Question string   `json:"question"`
	Turns    []string `json:"turns,omitempty"`
}

// CommandSideChatListData asks for one agent block's chats.
type CommandSideChatListData struct {
	BlockId string `json:"blockid"`
}

// CommandSideChatEndData is the arc mod handing back a fork's answer: the side message Key (the SideKey wavesrv sent it)
// ends with Text, or, when the fork gave none, with Error. Tokens is the fork's input + cache read + cache write + output.
type CommandSideChatEndData struct {
	BlockId string `json:"blockid"`
	Key     string `json:"key"`
	Text    string `json:"text,omitempty"`
	Error   string `json:"error,omitempty"`
	Tokens  int    `json:"tokens,omitempty"`
}

// SideChatThread is one chat: the questions asked in it, oldest first. Id names it (a thread kept from before the block
// held several has its block id for its id). Btw is whether a /btw started it and Anchor, for one that was, the uuid of
// the last Chat entry that had one when the /btw was sent. A chat is named by its first question. Ts is the last activity
// (UnixMilli).
type SideChatThread struct {
	Id       string            `json:"id"`
	BlockId  string            `json:"blockid"`
	Btw      bool              `json:"btw,omitempty"`
	Anchor   string            `json:"anchor,omitempty"`
	Messages []SideChatMessage `json:"messages"`
	Ts       int64             `json:"ts"`
}

// SideChatMessage is one question and its answer. Quote is the passage as it was sent (after the server's cap), so the
// pane shows what the model was given. Answer is what has streamed so far while State is "answering". StartTs is when
// the call began and EndTs when it ended (UnixMilli); Ts is when the question was asked. Model is the engine that
// answered (SideChatEngine_*) and Fallback, for a sonnet answer where the fork was wanted, why (SideChatFallback_*).
type SideChatMessage struct {
	Id       string `json:"id"`
	Question string `json:"question"`
	Quote    string `json:"quote,omitempty"`
	Answer   string `json:"answer,omitempty"`
	Error    string `json:"error,omitempty"`
	Model    string `json:"model,omitempty"`    // the engine: SideChatEngine_*
	Fallback string `json:"fallback,omitempty"` // SideChatFallback_*; "fork: <why>" for a fork that failed
	State    string `json:"state"`              // SideChatState_*
	Ts       int64  `json:"ts"`
	StartTs  int64  `json:"startts,omitempty"`
	EndTs    int64  `json:"endts,omitempty"`
	Tokens   int    `json:"tokens,omitempty"` // the call's token total, once it ended
}

// SideChatUpdateData is the payload of wps.Event_SideChatUpdate: one message's state change or stream step. Answer is
// the whole answer so far, never a delta, so a subscriber that missed an event is still right at the next one. Model and
// Fallback say who is answering, which can change on the same message (a fork that fails becomes a sonnet call), and
// Tokens comes with the end.
type SideChatUpdateData struct {
	BlockId  string `json:"blockid"`
	ChatId   string `json:"chatid"`
	MsgId    string `json:"msgid"`
	State    string `json:"state"` // SideChatState_*
	Answer   string `json:"answer,omitempty"`
	Error    string `json:"error,omitempty"`
	Model    string `json:"model,omitempty"`
	Fallback string `json:"fallback,omitempty"`
	StartTs  int64  `json:"startts,omitempty"`
	EndTs    int64  `json:"endts,omitempty"`
	Tokens   int    `json:"tokens,omitempty"`
}
