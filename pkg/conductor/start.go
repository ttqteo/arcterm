// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// LaunchPrompt is the first message of a conductor's tab: it names the initiative and its goal, says whether the
// kickoff is done, fresh or for what is left (the chunks not done), and points the agent at its skill. extra are the
// lines Arc already owes it (a reopened conductor's owed lines and "initiative: restarted"), added after a blank line.
func LaunchPrompt(e *waveobj.Effort, extra []string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "You are the conductor of the autonomous initiative %q (effort %s).\n", e.Title, e.OID)
	var c waveobj.EffortConductor
	if e.Conductor != nil {
		c = *e.Conductor
	}
	if goal := strings.TrimSpace(c.Goal); goal != "" {
		fmt.Fprintf(&b, "What it should achieve: %s\n", goal)
	}
	var open []string
	for _, ch := range e.Chunks {
		if ch.Status != "done" && ch.Status != "skipped" {
			open = append(open, ch.Label)
		}
	}
	switch {
	case c.HandoffTs > 0:
		// a conductor reopened after its tab was closed: the kickoff is done and must not run again
		fmt.Fprintf(&b, "Its kickoff is done: read it with `wsh effort show %s --kickoff`.\n", e.OID)
	case len(open) > 0:
		fmt.Fprintf(&b, "It already has a plan: run the kickoff for what is left, the chunks not done: %s.\n", strings.Join(open, ", "))
	case len(e.Chunks) > 0:
		b.WriteString("Every chunk of its plan is done: run the kickoff for what is left, if anything.\n")
	default:
		b.WriteString("Nothing is planned yet: run a fresh kickoff.\n")
	}
	fmt.Fprintf(&b, "Load the %s skill now and follow it.", Skill)
	if len(extra) > 0 {
		b.WriteString("\n\n" + Join(extra))
	}
	return b.String()
}
