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
	"regexp"
	"slices"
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
	// PhaseStopping is a conductor the person told to stop at its check-in: it is winding up toward its final report
	// and is started no more.
	PhaseStopping = "stopping"
	PhaseDriving  = "driving"
)

// The kickoff's landing answers (waveobj.EffortConductor.Landing): where the finished work lands.
const (
	// LandingBranch is every chunk's run landing on one initiative branch, merged once at the end by the person.
	LandingBranch = "branch"
	// LandingMain is each run landing on the project's checkout, as runs do.
	LandingMain = "main"
)

// The actions of EffortConductorActCommand (`wsh effort conductor <effort> <action>`): the person's brakes.
const (
	ActPause     = "pause"
	ActResume    = "resume"
	ActKeepGoing = "keep-going"
	ActStop      = "stop"
	ActAck       = "ack"
)

// Phase reads what the conductor is doing off its record, in this order: in its kickoff while HandoffTs is 0, paused
// while PausedTs is set, at its check-in while CheckIn, finished while Finished, stopping while Stopped, otherwise
// driving. There is no state field to keep in step: the fields are what Arc enforces. An initiative with no conductor
// (nil) has no phase: "".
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
	case c.Stopped:
		return PhaseStopping
	}
	return PhaseDriving
}

// Reviewing reports whether an initiative is waiting for its Merge: its conductor finished, it landed on the initiative
// branch, the record still holds that branch, and the initiative (status) is not done. A Merge that lands clears Branch
// and sets the initiative done, so the answer turns false the moment the work is merged. It reads the Finished flag, not
// Phase, as the done card does.
func Reviewing(c *waveobj.EffortConductor, status string) bool {
	return c != nil && c.Finished && c.Landing == LandingBranch && c.Branch != "" && status != "done"
}

// ChunkTotal is the labels of the chunks that count toward the doubling check-in, in plan order: those that are not
// skipped, not proposed and not saved for later (Later). The hand-off's Baseline and the check-in's threshold both
// read this one count; the effort summary's Total includes skipped chunks and is a different number.
func ChunkTotal(chunks []waveobj.EffortChunk) (labels []string) {
	for _, ch := range chunks {
		if ch.Status == "skipped" || ch.Status == "proposed" || ch.Later {
			continue
		}
		labels = append(labels, ch.Label)
	}
	return labels
}

// Added is the counted labels (ChunkTotal) that the hand-off did not plan, for the check-in to name. It is nil when the
// record kept no Planned: a hand-off made before they were kept has nothing to compare with.
func Added(c *waveobj.EffortConductor, chunks []waveobj.EffortChunk) []string {
	if c == nil || c.Planned == nil {
		return nil
	}
	var added []string
	for _, label := range ChunkTotal(chunks) {
		if !slices.Contains(c.Planned, label) {
			added = append(added, label)
		}
	}
	return added
}

// firstLineMax is the most runes FirstLine keeps.
const firstLineMax = 200

// headingMark is a markdown heading's marker ("# ", "## "), which a card, drawing plain text, would show as it is.
var headingMark = regexp.MustCompile(`^#{1,6}\s+`)

// FirstLine is the first non-empty line of a report, trimmed, without a heading's marker, at most 200 runes: what a card
// shows of it.
func FirstLine(report string) string {
	for _, line := range strings.Split(report, "\n") {
		line = headingMark.ReplaceAllString(strings.TrimSpace(line), "")
		if line == "" {
			continue
		}
		if r := []rune(line); len(r) > firstLineMax {
			line = string(r[:firstLineMax])
		}
		return line
	}
	return ""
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

// Resumed is the line owed when the person resumes a paused conductor.
func Resumed() string {
	return LinePrefix + "resumed"
}

// CheckInKeepGoing is the line owed when the person answers the check-in with Keep going.
func CheckInKeepGoing() string {
	return LinePrefix + "check-in: keep going"
}

// CheckInStop is the line owed when the person answers the check-in with Stop: the conductor winds up and finishes.
func CheckInStop() string {
	return LinePrefix + "check-in: stop"
}

// UsageLimitReset is the line owed when the usage limit that held the conductor has reset.
func UsageLimitReset() string {
	return LinePrefix + "usage limit reset"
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
