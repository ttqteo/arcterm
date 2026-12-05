// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

// The conductor's context (spec "Compaction at a chunk boundary"): it lives for the whole initiative, so Arc compacts it
// at a moment that costs it least, before a line that closes one chunk's work and opens the next.

const (
	// CompactAtBoundaryPct is the context share, in percent, from which a conductor is compacted before a send at a
	// chunk boundary (a run's outcome).
	CompactAtBoundaryPct = 30
	// CompactAnyPct is the share from which it is compacted before any send.
	CompactAnyPct = 40
)

// CompactInstructions is what the conductor's compaction keeps. Arc stores the chunks, their notes and the kickoff, and
// the compact-time hook re-grounds the conductor from them, so the summary needs only what Arc does not hold.
const CompactInstructions = "Keep: the initiative you conduct and its kickoff (re-read it with `wsh effort show <oid> --kickoff`), the runs and workers in flight (ids and chunks), the calls you made and why, and the turn in progress. Drop: file contents, run logs, tool output and reports you already acted on."

// CompactDue is whether a conductor whose context share is pct percent is compacted before a send: from
// CompactAnyPct always, from CompactAtBoundaryPct when the send is at a chunk boundary. A share that is not known
// compacts nothing.
func CompactDue(pct float64, known, boundary bool) bool {
	if !known {
		return false
	}
	return pct >= CompactAnyPct || (boundary && pct >= CompactAtBoundaryPct)
}
