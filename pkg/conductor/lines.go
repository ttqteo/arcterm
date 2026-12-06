// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"slices"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// DueLines are the lines a conductor is owed for the chunks of its initiative whose due day has come and that it has
// not been told of yet, with each line's key ("<label>|<due>") for the caller to record in Conductor.DueTold once the
// line is on its way. A chunk is due when it is open (pending, active or blocked) and its Due is on or before today
// (a local "YYYY-MM-DD"); a chunk saved for later never is, and neither is a chunk of an initiative that is neither
// active nor paused. These are the attention list's rules (jarvis chunkDueItems), so a due chunk the person sees in
// Needs you is the one the conductor hears of. The date is in the key: a due day moved on comes due again. The record
// is read, never written.
func DueLines(e *waveobj.Effort, today string) (lines, keys []string) {
	if e == nil || e.Conductor == nil || today == "" || (e.Status != "active" && e.Status != "paused") {
		return nil, nil
	}
	for _, c := range e.Chunks {
		if c.Later || c.Due == "" || c.Due > today {
			continue
		}
		if c.Status != "pending" && c.Status != "active" && c.Status != "blocked" {
			continue
		}
		key := c.Label + "|" + c.Due
		if slices.Contains(e.Conductor.DueTold, key) {
			continue
		}
		lines = append(lines, ChunkDue(c.Label))
		keys = append(keys, key)
	}
	return lines, keys
}

// Unblocked are the labels, in the order of before, of the chunks that were blocked in before and are not blocked in
// after. A chunk is matched by label; one that is gone from after was removed, not moved back to work, and is left
// out.
func Unblocked(before, after []waveobj.EffortChunk) []string {
	var out []string
	for _, b := range before {
		if b.Status != "blocked" {
			continue
		}
		i := slices.IndexFunc(after, func(a waveobj.EffortChunk) bool { return a.Label == b.Label })
		if i >= 0 && after[i].Status != "blocked" {
			out = append(out, b.Label)
		}
	}
	return out
}
