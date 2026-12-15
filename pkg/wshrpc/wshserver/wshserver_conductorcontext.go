// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// The conductor's context (spec "Compaction at a chunk boundary"): before a send to a conductor whose context share has
// passed its threshold, Arc compacts it, holds the send while the compaction is pending, and sends once it has landed
// or given up. The compaction is agentsleep's own send and wait (sendCompact, compactPending), asked with the
// conductor's keep and drop text.

// conductorContextPct is the context share, in percent, the block's statusline last reported. A var so tests script it.
var conductorContextPct = orchestrate.WorkerContextPct

// conductorCompacted marks, by block, a conductor whose compaction this file sent: the next ask holds while it is
// pending, and clears the mark once it has landed or given up, so one compaction holds one send and the next send
// reads the share anew.
var (
	conductorCompactedMu sync.Mutex
	conductorCompacted   = map[string]bool{}
)

// compactConductorFirst is asked before a send to a conductor (an owed line, a run's outcome, a worker's notice): when
// the conductor's context share passes its threshold (conductor.CompactDue; boundary says the send closes a chunk's
// work, a run's outcome) it sends the compaction and answers true, meaning hold the send while the compaction is
// pending. A conductor with no known share, a session that is not claude or has no control stream (nothing is typed
// over a draft), and a compaction that was not taken all answer false: the send goes ahead.
func compactConductorFirst(_ context.Context, row *agentRow, boundary bool) bool {
	if row.Harness != "claude" || !row.hasStream {
		return false
	}
	now := time.Now()
	conductorCompactedMu.Lock()
	defer conductorCompactedMu.Unlock()
	if conductorCompacted[row.blockId] {
		if _, pending := compactPending(row.blockId, now); pending {
			return true
		}
		// landed, or given up after agentsleep.CompactGiveUp: the send goes whatever the share is
		delete(conductorCompacted, row.blockId)
		return false
	}
	pct, known := conductorContextPct(waveobj.MakeORef(waveobj.OType_Block, row.blockId).String())
	if !conductor.CompactDue(pct, known, boundary) {
		return false
	}
	if !sendCompact(row.blockId, conductor.CompactInstructions, false) {
		log.Printf("conductor: %q (block %s) took no compaction over its stream at %.0f%% of its context; its send goes ahead\n", row.Name, row.blockId, pct)
		return false
	}
	setCompactPending(row.blockId, pendingCompact{sent: now, then: agentsleep.SleepAfterNone})
	conductorCompacted[row.blockId] = true
	log.Printf("conductor: compacting %q (block %s) at %.0f%% of its context before it is told more\n", row.Name, row.blockId, pct)
	return true
}
