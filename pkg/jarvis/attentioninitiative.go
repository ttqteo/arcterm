// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the waiting cards of an initiative with a conductor (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md,
// "Cards: attention items"). Each thing that stops on the person is one card, read off the conductor's record and the
// initiative's chunks: the doubling check-in, a conductor that finished on main, a paused conductor and, from spec 3
// (docs/superpowers/specs/2026-12-05-kael-sync-conductor-landing-design.md, "The review item"), a conductor that
// finished on its own branch and waits for the person's Merge. A conductor in its kickoff or driving waits on nobody
// and raises nothing.

package jarvis

import (
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	AttentionInitiativeCheckIn = "initiative-checkin"
	AttentionInitiativeDone    = "initiative-done"
	AttentionInitiativePaused  = "initiative-paused"
	AttentionInitiativeReview  = "initiative-review"
)

// initiativeItems are the cards of the initiatives that have a conductor. An archived initiative raises none, and
// neither does a done one: Acknowledge on the done card, or the Merge on the review card, is what sets it done. channels
// hold the runs the paused card counts as still live; nowMs (unix ms, passed in so the builder stays pure) is the clock
// the review card's age is read against.
func initiativeItems(efforts []*waveobj.Effort, channels []AttentionChannel, nowMs int64) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, e := range efforts {
		if e == nil || e.Conductor == nil || e.Status == "archived" || e.Status == "done" {
			continue
		}
		c := e.Conductor
		card := func(kind, key, action, text, why string, since int64) wshrpc.AttentionItem {
			return wshrpc.AttentionItem{
				Kind:         kind,
				Key:          key,
				Source:       e.Title,
				Text:         text,
				Action:       action,
				ORef:         waveobj.MakeORef(waveobj.OType_Effort, e.OID).String(),
				EffortOID:    e.OID,
				Project:      e.Project,
				WaitingSince: since,
				Why:          why,
			}
		}
		if c.CheckIn {
			total := len(conductor.ChunkTotal(e.Chunks))
			why := fmt.Sprintf("Keep going plans on from %d; Stop has the conductor finish.", total)
			if added := conductor.Added(c, e.Chunks); len(added) > 0 {
				why = "Added since the hand-off: " + strings.Join(added, ", ") + ". " + why
			}
			out = append(out, card(AttentionInitiativeCheckIn, fmt.Sprintf("%s:%s:%d", AttentionInitiativeCheckIn, e.OID, c.Baseline),
				"Decide", fmt.Sprintf("%d chunks, twice the %d planned", total, c.Baseline), why, newestChunkTs(e)))
		}
		if c.Finished && c.Landing == "main" {
			text := conductor.FirstLine(c.Report)
			if text == "" {
				text = "The conductor finished"
			}
			out = append(out, card(AttentionInitiativeDone, AttentionInitiativeDone+":"+e.OID, "Acknowledge", text,
				"Acknowledge closes the initiative; Report opens it, where the report is.", e.UpdatedTs))
		}
		if conductor.Reviewing(c, e.Status) {
			out = append(out, card(AttentionInitiativeReview, AttentionInitiativeReview+":"+e.OID, "Review", reviewText(e),
				reviewWhy(c, nowMs), newestChunkTs(e)))
		}
		if c.PausedTs > 0 {
			out = append(out, card(AttentionInitiativePaused, AttentionInitiativePaused+":"+e.OID, "Resume", "Paused",
				liveRunsWhy(channels, c.Tab), c.PausedTs))
		}
	}
	return out
}

// reviewText is what the review card says: the branch and where it lands, how many chunks are done on it and, when git
// found a difference, how big it is.
func reviewText(e *waveobj.Effort) string {
	done := 0
	for _, ch := range e.Chunks {
		if ch.Status == "done" && !ch.Later {
			done++
		}
	}
	noun := "chunks"
	if done == 1 {
		noun = "chunk"
	}
	text := fmt.Sprintf("%s → %s · %d %s", e.Conductor.Branch, e.Conductor.BaseBranch, done, noun)
	if e.Conductor.DiffStat != "" {
		text += " · " + e.Conductor.DiffStat
	}
	return text
}

// reviewWhy is how stale the branch is and why the last Merge did not land: when main was last merged into it, and the
// first line of the hold the last Merge was left with (a failed Verify's tail is not a card's text).
func reviewWhy(c *waveobj.EffortConductor, nowMs int64) string {
	why := "Main has not been merged in yet."
	if c.SyncedTs > 0 {
		why = "Main last merged in " + agoText(nowMs-c.SyncedTs) + "."
	}
	if hold := strings.TrimRight(conductor.FirstLine(c.MergeHold), "."); hold != "" {
		why += " Last Merge held: " + hold + "."
	}
	return why
}

// agoText words an age in ms as the card shows it: the largest of minutes, hours and days it fills. An age below zero
// (a record written by a clock that ran ahead) is none.
func agoText(ageMs int64) string {
	const minute, hour, day = int64(60_000), int64(3_600_000), int64(86_400_000)
	ageMs = max(ageMs, 0)
	n, unit := int64(0), ""
	switch {
	case ageMs < minute:
		return "under a minute ago"
	case ageMs < hour:
		n, unit = ageMs/minute, "minute"
	case ageMs < day:
		n, unit = ageMs/hour, "hour"
	default:
		n, unit = ageMs/day, "day"
	}
	if n != 1 {
		unit += "s"
	}
	return fmt.Sprintf("%d %s ago", n, unit)
}

// newestChunkTs is when the initiative's newest chunk changed: what a check-in has waited since, as the chunk that
// took the count over twice the baseline is the newest. An initiative whose chunks carry no time waits since itself.
func newestChunkTs(e *waveobj.Effort) int64 {
	var newest int64
	for _, ch := range e.Chunks {
		newest = max(newest, ch.UpdatedTs)
	}
	if newest == 0 {
		return e.UpdatedTs
	}
	return newest
}

// liveRunsWhy is what a pause leaves running: the runs still working that the conductor's tab started. A paused
// conductor starts no more, so these are what the person waits on or can stop.
func liveRunsWhy(channels []AttentionChannel, conductorTab string) string {
	n := 0
	if conductorTab != "" {
		for _, ch := range channels {
			for _, run := range ch.Runs {
				if run.OriginTabId == conductorTab && RunWorking(run.Status) {
					n++
				}
			}
		}
	}
	switch n {
	case 0:
		return "nothing live"
	case 1:
		return "1 run still working"
	}
	return fmt.Sprintf("%d runs still working", n)
}
