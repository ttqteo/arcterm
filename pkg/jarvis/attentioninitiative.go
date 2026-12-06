// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the waiting cards of an initiative with a conductor (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md,
// "Cards: attention items"). Each thing that stops on the person is one card, read off the conductor's record and the
// initiative's chunks: the doubling check-in, a conductor that finished on main, and a paused conductor. A conductor in
// its kickoff or driving waits on nobody and raises nothing. The branch landing's review card is spec 3's.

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
)

// initiativeItems are the cards of the initiatives that have a conductor. An archived initiative raises none, and
// neither does a done one: Acknowledge on the done card is what sets it done. channels hold the runs the paused card
// counts as still live.
func initiativeItems(efforts []*waveobj.Effort, channels []AttentionChannel) []wshrpc.AttentionItem {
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
		if c.PausedTs > 0 {
			out = append(out, card(AttentionInitiativePaused, AttentionInitiativePaused+":"+e.OID, "Resume", "Paused",
				liveRunsWhy(channels, c.Tab), c.PausedTs))
		}
	}
	return out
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
