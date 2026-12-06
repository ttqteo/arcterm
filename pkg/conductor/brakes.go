// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// checkInFactor is the multiple of the hand-off's chunk count at which the doubling check-in is raised.
const checkInFactor = 2

// usageTimeLayout is how EC-CONDUCTOR-USAGE names the reset, in the machine's local time.
const usageTimeLayout = "Mon 2 Jan 15:04"

// Report is capped at reportMax bytes; a longer one is cut on a rune boundary and ends with reportCut, so the cut
// text and its mark together stay within the cap.
const (
	reportMax = 20 * 1024
	reportCut = "… (cut at 20 kB)"
)

// StartBlocked is the brake on starts: it refuses a new run or worker from the conductor of initiative effortOID or
// from one of its workers while the person paused it, while it waits at its check-in, once the person chose Stop at
// it, and until the usage limit it hit resets. Live runs and workers are not touched. A conductor still in its
// kickoff or already finished, and an initiative with no conductor (c nil), are not braked. A refusal is an
// EC-CONDUCTOR-… string that says why and what to do; when more than one brake holds, the first of these names it.
func StartBlocked(effortOID string, c *waveobj.EffortConductor, nowMs int64) error {
	if c == nil || c.HandoffTs == 0 || c.Finished {
		return nil
	}
	switch {
	case c.PausedTs > 0:
		return fmt.Errorf("EC-CONDUCTOR-PAUSED: initiative %s is paused, so nothing new starts; live runs and workers finish. The person resumes it (Resume on the initiative or in Waiting)", effortOID)
	case c.CheckIn:
		return fmt.Errorf("EC-CONDUCTOR-CHECKIN: the initiative has grown to twice the chunks planned; it waits for the person's check-in (Keep going or Stop) before anything new starts")
	case c.Stopped:
		return fmt.Errorf("EC-CONDUCTOR-STOPPED: the person chose Stop at the check-in; start nothing, let live work finish, then finish (wsh effort finish)")
	case c.UsageUntil > nowMs:
		return fmt.Errorf("EC-CONDUCTOR-USAGE: the account's usage limit is reached; starts resume after %s", time.UnixMilli(c.UsageUntil).Local().Format(usageTimeLayout))
	}
	return nil
}

// NoteChunks raises the doubling check-in on c, in place, and reports whether it did: the conductor is handed off,
// not finished, not Stopped, not already at its check-in, and the chunks that count (ChunkTotal) reached twice its
// Baseline. The count is code's, not the conductor's; the caller stores c when this is true. A pause does not
// prevent it: the check-in waits behind the pause.
func NoteChunks(c *waveobj.EffortConductor, chunks []waveobj.EffortChunk) bool {
	if c == nil || c.HandoffTs == 0 || c.Finished || c.Stopped || c.CheckIn || c.Baseline <= 0 {
		return false
	}
	if len(ChunkTotal(chunks)) < checkInFactor*c.Baseline {
		return false
	}
	c.CheckIn = true
	return true
}

// Act applies the person's action (ActPause, ActResume, ActKeepGoing, ActStop, ActAck) to c in place and returns the
// line Arc owes the conductor for it ("" for none). A refusal is an EC-CONDUCTOR-ACT: string naming the state it
// found, leaves c as it was and owes no line. chunks are the initiative's, for Keep going's new baseline; nowMs
// stamps a pause. Acknowledge only clears the brakes: the caller sets the initiative done.
func Act(c *waveobj.EffortConductor, action string, chunks []waveobj.EffortChunk, nowMs int64) (line string, err error) {
	if c == nil {
		return "", fmt.Errorf("EC-CONDUCTOR-ACT: the initiative has no conductor; run it autonomously first (wsh effort auto <effort>)")
	}
	switch action {
	case ActPause:
		switch {
		case c.HandoffTs == 0:
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot pause: the conductor is still in its kickoff and starts nothing yet; pause it after the hand-off")
		case c.Finished:
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot pause: the conductor is finished; there is nothing left to hold back")
		case c.PausedTs > 0:
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot pause: the conductor is already paused; resume it to let starts through again")
		}
		c.PausedTs = nowMs
		return "", nil
	case ActResume:
		if c.PausedTs == 0 {
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot resume: the conductor is %s, not paused", describe(c))
		}
		c.PausedTs = 0
		return Resumed(), nil
	case ActKeepGoing:
		if !c.CheckIn {
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot keep going: the conductor is %s, not at its check-in", describe(c))
		}
		c.Planned = ChunkTotal(chunks)
		c.Baseline = len(c.Planned)
		c.CheckIn = false
		return CheckInKeepGoing(), nil
	case ActStop:
		if !c.CheckIn {
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot stop: the conductor is %s, not at its check-in", describe(c))
		}
		c.CheckIn = false
		c.Stopped = true
		return CheckInStop(), nil
	case ActAck:
		if !c.Finished {
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot acknowledge: the conductor is %s, not finished", describe(c))
		}
		if c.Landing != "main" {
			return "", fmt.Errorf("EC-CONDUCTOR-ACT: cannot acknowledge: the conductor finished with landing %q; only a finish on the main landing is acknowledged (a branch landing is reviewed and merged)", c.Landing)
		}
		c.PausedTs, c.CheckIn, c.Stopped, c.UsageUntil = 0, false, false, 0
		return "", nil
	}
	return "", fmt.Errorf("EC-CONDUCTOR-ACT: unknown action %q; use %s, %s, %s, %s or %s", action, ActPause, ActResume, ActKeepGoing, ActStop, ActAck)
}

// Finish marks c finished, in place, with the conductor's final report (`wsh effort finish --report`), and clears the
// pause, the check-in and Stop: the work is over, so there is nothing left to hold. It is refused before the hand-off
// and when the conductor already finished. The report is kept whole up to 20 kB; a longer one is cut on a rune
// boundary and says so.
func Finish(c *waveobj.EffortConductor, report string) error {
	switch {
	case c == nil:
		return fmt.Errorf("EC-CONDUCTOR-FINISH: the initiative has no conductor, so there is nothing to finish")
	case c.HandoffTs == 0:
		return fmt.Errorf("EC-CONDUCTOR-FINISH: the conductor is still in its kickoff; hand it off first (wsh effort handoff), then finish")
	case c.Finished:
		return fmt.Errorf("EC-CONDUCTOR-FINISH: the conductor already finished; nothing was changed")
	}
	if len(report) > reportMax {
		end := reportMax - len(reportCut)
		for end > 0 && !utf8.RuneStart(report[end]) {
			end--
		}
		report = report[:end] + reportCut
	}
	c.Finished, c.Report = true, report
	c.PausedTs, c.CheckIn, c.Stopped = 0, false, false
	return nil
}

// describe says what the conductor is doing, for a refusal to name the state it found.
func describe(c *waveobj.EffortConductor) string {
	switch Phase(c) {
	case PhaseKickoff:
		return "still in its kickoff"
	case PhasePaused:
		return "paused"
	case PhaseCheckIn:
		return "at its check-in"
	case PhaseFinished:
		return "finished"
	case PhaseStopping:
		return "stopping (the person chose Stop)"
	}
	return "driving"
}
