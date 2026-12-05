// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package conductor holds the pure decisions of an initiative's conductor: the one long-lived agent that drives an
// initiative on its own (spec docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md). It reads the
// record on waveobj.Effort.Conductor and builds the lines Arc owes the agent; it writes nothing and starts nothing.
// Side effects (the store, the roster, wake, compaction, the tab) live in pkg/wshrpc/wshserver behind seams its tests
// replace.
package conductor

import (
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// LinePrefix starts every line Arc sends the conductor, so its skill can tell them from the person's messages.
const LinePrefix = "initiative: "

// Skill is the skill the conductor's launch prompt names.
const Skill = "arc:conductor"

// What a conductor is doing (see Phase).
const (
	PhaseKickoff  = "kickoff"
	PhasePaused   = "paused"
	PhaseCheckIn  = "checkin"
	PhaseFinished = "finished"
	PhaseDriving  = "driving"
)

// Phase reads what the conductor is doing off its record, in this order: in its kickoff while HandoffTs is 0, paused
// while PausedTs is set, at its check-in while CheckIn, finished while Finished, otherwise driving. There is no state
// field to keep in step: the fields are what Arc enforces. An initiative with no conductor (nil) has no phase: "".
func Phase(c *waveobj.EffortConductor) string {
	switch {
	case c == nil:
		return ""
	case c.HandoffTs == 0:
		return PhaseKickoff
	case c.PausedTs > 0:
		return PhasePaused
	case c.CheckIn:
		return PhaseCheckIn
	case c.Finished:
		return PhaseFinished
	}
	return PhaseDriving
}

// IsConductorTab reports whether a tab's meta marks it as an initiative's conductor, and which initiative: the oid is
// session:effort without its "effort:" prefix. A conductor flagged with no initiative named answers ("", true).
func IsConductorTab(meta waveobj.MetaMapType) (effortOID string, ok bool) {
	if !meta.GetBool(waveobj.MetaKey_SessionConductor, false) {
		return "", false
	}
	return strings.TrimPrefix(meta.GetString(waveobj.MetaKey_SessionEffort, ""), waveobj.OType_Effort+":"), true
}

// ChunkUnblocked is the line owed when the person moves a blocked chunk back to work.
func ChunkUnblocked(label string) string {
	return LinePrefix + "chunk unblocked: " + label
}

// ChunkDue is the line owed when a chunk's due day has come.
func ChunkDue(label string) string {
	return LinePrefix + "chunk due: " + label
}

// Restarted is the line a reopened conductor's first turn carries after its owed lines: the person closed its tab
// and ran the initiative autonomously again.
func Restarted() string {
	return LinePrefix + "restarted"
}

// AskFromWorker is the line for a structured question (AskUserQuestion, `wsh ask`) one of the conductor's workers
// raised, with its options and the command that answers it. tab is the worker's tab id; only its first 8 characters
// are shown, as `wsh agents` takes them. The line stays one line: whitespace in the question and options collapses.
func AskFromWorker(tab, question string, options []string) string {
	tab8 := tab
	if len(tab8) > 8 {
		tab8 = tab8[:8]
	}
	var b strings.Builder
	b.WriteString(LinePrefix + "ask from worker " + tab8 + ": " + oneLine(question))
	for i, o := range options {
		sep := ", "
		if i == 0 {
			sep = " ("
		}
		fmt.Fprintf(&b, "%s%d) %s", sep, i, oneLine(o))
	}
	if len(options) > 0 {
		b.WriteString(").")
	}
	answer := `'[{"text":"..."}]'`
	if len(options) > 0 {
		answer = `'[{"selectedindexes":[0]}]'`
	}
	b.WriteString(" Answer: wsh agents answer " + tab8 + " " + answer)
	return b.String()
}

// Join is the lines as one message, one per line.
func Join(lines []string) string {
	return strings.Join(lines, "\n")
}

func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}
