// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"strings"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

// A compaction leaves the context window at its postTokens, but Claude Code's own measure (the mod's usage event) keeps
// reading the size from before it until the next reply, and can arrive after the compaction still carrying the old one.
// So the size rides the status: agent-hook sets AgentStatusData.CompactTokens on the SessionStart that reports the
// compaction, and wavesrv carries it on the session's reports that follow, until one that Claude Code has measured
// again replaces it. The retained event then always holds the current fact, a reload included, and every context meter
// reads it from one place (usageAfterCompaction in the frontend).

// endsCompactTokens says a report's hook comes after Claude Code measured the context again: a tool call, or the end
// of a turn (Stop, StopFailure, and the TranscriptTurnEnd wavesrv reports in place of a Stop that never came).
func endsCompactTokens(hook string) bool {
	switch hook {
	case baseds.AgentHook_PreToolUse, baseds.AgentHook_PostToolUse, baseds.AgentHook_Stop, baseds.AgentHook_StopFailure,
		AgentHook_TranscriptTurnEnd:
		return true
	}
	return false
}

// carryCompactTokens gives a Claude state report that carries no CompactTokens the one its scope retains, when the
// report is not one of the hooks that end it (endsCompactTokens) and names the same transcript. A report that names
// another transcript (a /clear, a resume) is another session's, and one with no transcript is not told apart from the
// retained one. A report with a CompactTokens of its own keeps it.
func carryCompactTokens(ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.Agent != "claude" || data.State == "" || data.CompactTokens != 0 ||
		endsCompactTokens(data.Hook) {
		return
	}
	prev, ok := previousAgentStatus(ev)
	if !ok || prev.CompactTokens <= 0 {
		return
	}
	if prev.TranscriptPath != "" && data.TranscriptPath != "" && !strings.EqualFold(prev.TranscriptPath, data.TranscriptPath) {
		return
	}
	data.CompactTokens = prev.CompactTokens
	ev.Data = data
}
