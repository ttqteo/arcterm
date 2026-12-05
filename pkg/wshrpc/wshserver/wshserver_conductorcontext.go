// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import "context"

// compactConductorFirst is asked before a send to a conductor (an owed line, a run's outcome, a worker's notice): when
// the conductor's context share passes its threshold at a boundary, it sends the compaction and answers true, meaning
// hold the send while the compaction is pending. Task 7 fills it.
func compactConductorFirst(ctx context.Context, row *agentRow, boundary bool) bool {
	return false
}
