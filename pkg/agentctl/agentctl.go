// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentctl holds the command streams of agent sessions whose harness mod can run a prompt itself,
// so the engine need not type into their terminals, and when each block's session last took a prompt.
package agentctl

import (
	"sync"
	"time"
)

// queueSize bounds what a stream holds unread; Send refuses past it, and the caller types instead.
const queueSize = 16

// Msg is one thing for a session to do: run Text as a prompt, or compact with Compact as the instructions,
// which wins when both are set. CompactNow asks for the compaction now or not at all: a session that refuses
// it (a turn runs) gets no /compact queued behind the turn, where it would run ahead of the next prompt typed.
// MidTurn asks for Text to join the turn the session is running, as typed
// text would, instead of waiting for it to end. Btw is a side question (Chat's /btw), which wins over both:
// the mod answers it from the session's own context and writes the answer as a notice the model never reads.
// SideKey is a side chat's question for the session's fork: the mod forks SidePrompt verbatim (wavesrv wrote the whole
// prompt) and hands the answer back keyed by SideKey (`wsh sidechat end`), writing nothing into the session; it too wins
// over Text. Measure asks the mod to publish a session snapshot (`wsh claudesession set`) at once, sending nothing into
// the session. McpServer asks the mod to run /mcp enable (McpEnable) or disable on that server at once, never as a prompt.
type Msg struct {
	Text       string
	Compact    string
	CompactNow bool
	MidTurn    bool
	Btw        string
	SideKey    string
	SidePrompt string
	Measure    bool
	McpServer  string
	McpEnable  bool
}

// isPrompt is whether msg runs Text as a prompt: what Msg's doc says wins over Text is absent.
func (msg Msg) isPrompt() bool {
	return msg.Text != "" && msg.Compact == "" && msg.Btw == "" && msg.SideKey == "" && !msg.Measure && msg.McpServer == ""
}

var (
	lock    sync.Mutex
	streams = make(map[string]chan Msg)

	// submits is, by block, when its session last took a prompt (NoteSubmit)
	submitsMu sync.Mutex
	submits   = map[string]time.Time{}
)

// NoteSubmit records that blockId's session took a prompt at: one typed and submitted into its terminal
// (blockcontroller.SendInput), or one its stream took (Send). The sleep loop reads it: an agent that took a prompt is in
// use whatever its status says, and Claude Code can drop a prompt, whose status then never leaves idle (2026-12-15).
func NoteSubmit(blockId string, at time.Time) {
	submitsMu.Lock()
	defer submitsMu.Unlock()
	if at.After(submits[blockId]) {
		submits[blockId] = at
	}
}

// LastSubmit is when blockId's session last took a prompt; zero when none was noted.
func LastSubmit(blockId string) time.Time {
	submitsMu.Lock()
	defer submitsMu.Unlock()
	return submits[blockId]
}

// ForgetSubmits drops the submits of every block keep does not hold.
func ForgetSubmits(keep map[string]bool) {
	submitsMu.Lock()
	defer submitsMu.Unlock()
	for id := range submits {
		if !keep[id] {
			delete(submits, id)
		}
	}
}

// Register opens blockId's stream and returns it with its close. A second stream for the block replaces
// the first: a mod reload starts its new stream while the old process is still going away.
func Register(blockId string) (<-chan Msg, func()) {
	ch := make(chan Msg, queueSize)
	lock.Lock()
	streams[blockId] = ch
	lock.Unlock()
	return ch, func() {
		lock.Lock()
		defer lock.Unlock()
		if streams[blockId] == ch {
			delete(streams, blockId)
		}
	}
}

// Has reports whether blockId's session has a stream open.
func Has(blockId string) bool {
	lock.Lock()
	defer lock.Unlock()
	return streams[blockId] != nil
}

// Send hands msg to blockId's session and reports whether its stream took it. A prompt it took is noted
// (NoteSubmit).
func Send(blockId string, msg Msg) bool {
	lock.Lock()
	defer lock.Unlock()
	ch := streams[blockId]
	if ch == nil {
		return false
	}
	select {
	case ch <- msg:
		if msg.isPrompt() {
			NoteSubmit(blockId, time.Now())
		}
		return true
	default:
		return false
	}
}
