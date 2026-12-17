// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package sidechat is the side chat on Chat's right rail: a /btw typed in Chat, or a question about a passage the person
// selected (`a`), starts a chat of its own in the rail's Ask tab, and a follow-up adds to it. The main agent is sent
// nothing. A block keeps several chats, in one JSON file.
//
// Who answers a question is picked per ask. The block's live session answers through its arc mod's fork, which reads the
// whole session from the cache: wavesrv sends the mod the prompt (ForkPrompt) over the control stream and the mod hands
// the answer back (Chats.End, `wsh sidechat end`); the fork's answer lands whole. Where the block has no mod stream, or
// the fork fails or does not answer in time, one fresh `claude -p` call on sonnet answers instead, with no tools, no MCP
// servers, no settings and no session, in an empty working folder, carrying the passage, the chat so far and a capped
// tail of the agent's own turns; that answer streams (consult reads claude's partial-message deltas). A third engine,
// a headless fork of a sleeping agent's session file, is the "Ask the whole session" button's.
//
// The package owns no rpc and no events: wshserver gives it a publish callback, the fork's stream and the call's env, so
// the question's cost lands on the agent's own Claude account (the call runs outside the agent's cwd, so the account
// cannot come from the cwd). wshrpctypes_sidechat.go has the wire types.
package sidechat

import (
	"time"

	"github.com/wavetermdev/waveterm/pkg/consult"
)

const (
	// Role is what the one waveapp.log line each turn writes is counted by, as chatjudge's and chatsuggest's roles are
	Role = "side-chat"
	// Model is the alias the call runs on: it reasons over a passage and a conversation ("why did it choose that"),
	// which a haiku pick is too thin for
	Model = consult.MidModel
	// a call that has not answered by then is dropped. A turn takes 5-7 s, so this is a ceiling for a claude that hangs
	// (chatsuggest's is 60 s for a shorter answer), not a budget
	Timeout = 120 * time.Second
	// the agent's own turns that are sent, and the characters they are cut to, whole lines from the front: consult's own
	// numbers for the context it hands a headless call (MaxContextMessages, maxContextChars)
	MaxTurns     = 20
	MaxTurnChars = 4000
	// one selected passage, cut at the head with an ellipsis; the thread stores the cut passage, so the pane shows what
	// was actually sent. A passage past this is a whole message, and the question is about part of it
	MaxQuoteChars = 2000
	// the calls let run at once, shared by every side chat: a claude holds ~60 MB private (~185 MB working set) while it
	// runs, the whole-session fork ~85 MB (measured 2026-12-18, docs/open-issues.md RAM watch), and a third question
	// waits as "queued" rather than adding another
	Parallel = 2
	// the chats kept (all blocks together), the oldest by last activity first to go, as chatjudge keeps MaxRecords. A
	// block's chats are dropped sooner, with the block, by the server's prune
	MaxThreads = 200
	// a streaming answer is published at most this often, whole each time: claude sends a few words per delta, and a
	// publish per delta would flood the event bus for a pane that cannot draw faster than this
	PublishEvery = 200 * time.Millisecond
)
