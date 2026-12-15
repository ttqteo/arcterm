// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// compactScope sends reports into one scope in order, each a moment after the last, as a session's hooks do.
type compactScope struct {
	t    *testing.T
	oref string
	ts   int64
	path string
}

func newCompactScope(t *testing.T) *compactScope {
	oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
	// a working report arms the turn-end check: stop it so no timer outlives the test
	t.Cleanup(func() { armTurnEnd(oref, 0, false) })
	return &compactScope{t: t, oref: oref, ts: time.Now().UnixMilli(), path: "C:\\proj\\session-a.jsonl"}
}

func (s *compactScope) send(state, hook string, compactTokens int) baseds.AgentStatusData {
	return s.sendOn(s.path, state, hook, compactTokens)
}

func (s *compactScope) sendOn(path, state, hook string, compactTokens int) baseds.AgentStatusData {
	s.t.Helper()
	s.ts += 10
	publishEventStatus(baseds.AgentStatusData{
		ORef: s.oref, State: state, Agent: "claude", Hook: hook, TranscriptPath: path,
		Ts: s.ts, CompactTokens: compactTokens,
	})
	return lastStatus(s.oref)
}

func (s *compactScope) wantTokens(got baseds.AgentStatusData, want int) {
	s.t.Helper()
	if got.CompactTokens != want {
		s.t.Fatalf("after hook %s (%s) CompactTokens = %d, want %d", got.Hook, got.State, got.CompactTokens, want)
	}
}

func TestPublishEventCompactTokens(t *testing.T) {
	const idle, working = baseds.AgentState_Idle, baseds.AgentState_Working

	t.Run("an idle_prompt and a prompt keep what the compaction left", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(idle, baseds.AgentHook_Notification, 0), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		// the mod's working carries no hook
		s.wantTokens(s.send(working, "", 0), 14000)
	})

	t.Run("a tool call means Claude Code has measured again", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_PreToolUse, 0), 0)
		// and it stays cleared
		s.wantTokens(s.send(working, baseds.AgentHook_PostToolUse, 0), 0)
		s.wantTokens(s.send(working, "", 0), 0)
	})

	t.Run("a PostToolUse clears it", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_PostToolUse, 0), 0)
	})

	t.Run("a Stop clears it", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		s.wantTokens(s.send(idle, baseds.AgentHook_Stop, 0), 0)
		s.wantTokens(s.send(idle, baseds.AgentHook_Notification, 0), 0)
	})

	t.Run("a StopFailure clears it", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		s.wantTokens(s.send(idle, baseds.AgentHook_StopFailure, 0), 0)
	})

	t.Run("a turn end read off the transcript clears it", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(working, baseds.AgentHook_UserPromptSubmit, 0), 14000)
		s.wantTokens(s.send(idle, AgentHook_TranscriptTurnEnd, 0), 0)
	})

	t.Run("a report naming another transcript clears it", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.sendOn("C:\\proj\\session-b.jsonl", idle, baseds.AgentHook_Notification, 0), 0)
		// the first session is not the retained one any more
		s.wantTokens(s.send(idle, baseds.AgentHook_Notification, 0), 0)
	})

	t.Run("the same transcript spelled in another case is the same", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.sendOn("c:\\PROJ\\Session-A.jsonl", idle, baseds.AgentHook_Notification, 0), 14000)
	})

	t.Run("a report that carries its own keeps its own", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 9000), 9000)
		s.wantTokens(s.send(idle, baseds.AgentHook_Notification, 0), 9000)
	})

	t.Run("a report with no state carries nothing in", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.wantTokens(s.send("", baseds.AgentHook_Notification, 0), 0)
	})

	t.Run("another agent's report is left as reported", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_SessionStart, 14000), 14000)
		s.ts += 10
		publishEventStatus(baseds.AgentStatusData{
			ORef: s.oref, State: idle, Agent: "codex", Hook: baseds.AgentHook_Notification,
			TranscriptPath: s.path, Ts: s.ts,
		})
		s.wantTokens(lastStatus(s.oref), 0)
	})

	t.Run("nothing retained, nothing to carry", func(t *testing.T) {
		s := newCompactScope(t)
		s.wantTokens(s.send(idle, baseds.AgentHook_Notification, 0), 0)
	})
}
