// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import "github.com/wavetermdev/waveterm/pkg/waveobj"

// RegroundText is what a compacted conductor reads again: who it is, that its kickoff is done, and what to re-read
// before its next call. A compaction drops the launch prompt and the chunk plan from its context; the hook
// `wsh effort reground --inject` puts this text in their place. "" for no initiative.
func RegroundText(e *waveobj.Effort) string {
	if e == nil {
		return ""
	}
	return `You are the conductor of the autonomous initiative "` + e.Title + `" (effort ` + e.OID + `).` + "\n" +
		"Its kickoff is done. You work by the " + Skill + " skill.\n" +
		"A compaction just dropped the chunk plan from your context: before your next call, re-read " +
		"`wsh effort show " + e.OID + " --kickoff` and `wsh effort show " + e.OID + "`."
}
