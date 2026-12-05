// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// The lines Arc owes an initiative's conductor (pkg/conductor, spec "Lines Arc owes the conductor"): a line that cannot be
// sent yet waits in the record's Pending, and one pass in the run queue's loop sends what is owed.

// notifyConductors sends each conductor the lines it is owed, beside notifyOrigins and notifyWorkerParents in the run
// queue's loop. Task 6 fills it.
func notifyConductors(ctx context.Context) {}

// errLineQueued ends an update whose line is already queued, so the initiative is not rewritten (a write would bump its
// UpdatedTs and reorder "most recent" for nothing).
var errLineQueued = errors.New("conductor line already queued")

// queueConductorLine owes the initiative's conductor one line. It is added once: a line already queued stays where it
// is. The initiative must have a conductor: a line for a person-driven initiative has no one to be sent to.
func queueConductorLine(ctx context.Context, effortOID, line string) error {
	if line == "" {
		return fmt.Errorf("EC-CONDUCTOR-LINE: the line to queue for the conductor of %s is empty", effortOID)
	}
	err := effortstore.Update(ctx, effortOID, func(e *waveobj.Effort) error {
		if e.Conductor == nil {
			return fmt.Errorf("EC-NO-CONDUCTOR: initiative %s has no conductor, so there is no one to send %q to; run it autonomously first (wsh effort auto %s)",
				e.OID, line, e.OID)
		}
		if slices.Contains(e.Conductor.Pending, line) {
			return errLineQueued
		}
		e.Conductor.Pending = append(e.Conductor.Pending, line)
		return nil
	})
	if errors.Is(err, errLineQueued) {
		return nil
	}
	return err
}
