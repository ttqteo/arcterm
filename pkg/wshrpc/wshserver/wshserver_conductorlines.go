// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The lines Arc owes an initiative's conductor (pkg/conductor, spec "Lines Arc owes the conductor"): a line that cannot be
// sent yet waits in the record's Pending, and one pass in the run queue's loop sends what is owed.

// conductorHoldPrefix keys a conductor's holds in the origin holds (originHeld), beside the runs' and the workers'.
const conductorHoldPrefix = "conductor:"

// seams the tests script, besides the origin ones the pass shares (loadAgentRosterFacts, deliverAgentMessage,
// originWake, originNow)
var (
	// conductorToday is the local date a chunk's due day is compared with, as the attention list reads it.
	conductorToday = func() string { return time.Now().Format(jarvis.DueLayout) }
	// conductorCompactFirst is compactConductorFirst, the check before a typed send.
	conductorCompactFirst = compactConductorFirst
)

// notifyConductors sends each conductor the lines it is owed, beside notifyOrigins and notifyWorkerParents in the run
// queue's loop. A handed-off conductor that is not finished is owed its Pending lines and a line for each chunk of its
// initiative that came due and it was not told of (conductor.DueLines). A conductor held at the usage limit (UsageUntil,
// ahead) is sent nothing, its turn would hit the limit again; at the reset the pass clears it and queues `usage limit
// reset` with the rest (releaseUsageLimit). A pass with nothing owed reads no roster; one that finds something owed
// reads it once. The conductor's row is found by its tab: no row (its tab is gone, or its
// shell is not up yet) leaves the lines queued, and the conductor is not asked about again at once, as an origin tab
// with no agent is not. A conductor that is working or asking waits for a later pass; a sleeping one is woken with the
// lines; an idle one is typed into, unless its context asks to be compacted first (compactConductorFirst).
//
// The lines come off Pending, and the due days go into DueTold, before they are sent: a line is never sent twice. A
// send that fails (the wake) puts them back, at the front, so none is lost and none is out of order.
func notifyConductors(ctx context.Context) {
	efforts, err := effortstore.GetAll(ctx)
	if err != nil {
		log.Printf("conductor: reading the initiatives to send their conductors the lines owed: %v", err)
		return
	}
	today := conductorToday()
	var rows []agentRow
	rosterRead := false
	for _, e := range efforts {
		if ctx.Err() != nil {
			return
		}
		c := e.Conductor
		if c == nil || c.HandoffTs == 0 || c.Finished {
			continue
		}
		if c.UsageUntil != 0 {
			// a conductor held at the usage limit is sent nothing: its turn would hit the limit again
			nowMs := originNow().UnixMilli()
			if c.UsageUntil > nowMs {
				continue
			}
			pending, released, err := releaseUsageLimit(ctx, e.OID, nowMs)
			if err != nil {
				log.Printf("conductor: clearing the usage limit of %s, whose reset has passed: %v", e.OID, err)
				continue
			}
			if !released {
				continue // cleared by another pass, or a new limit came in since this one read the record
			}
			c.Pending = pending // the record this pass read lacks the line the update queued
		}
		dueLines, _ := conductor.DueLines(e, today)
		if len(c.Pending)+len(dueLines) == 0 {
			continue
		}
		key := conductorHoldKey(e.OID)
		if originIsHeld(key) {
			continue
		}
		if !rosterRead {
			facts, err := loadAgentRosterFacts(ctx)
			if err != nil {
				log.Printf("conductor: reading the agent roster to send the conductors their lines: %v", err)
				return
			}
			rows, rosterRead = buildAgentRoster(facts), true
		}
		row := originRow(rows, c.Tab)
		if row == nil {
			holdAbsentOrigin(key)
			continue
		}
		if row.State == wshrpc.AgentsState_Working || row.State == wshrpc.AgentsState_Asking {
			continue // never in the middle of a turn; the next pass asks again
		}
		asleep := row.State == wshrpc.AgentsState_Sleeping
		if !asleep && conductorCompactFirst(ctx, row, false) {
			continue // the send waits for the compaction it asked for
		}
		taken, err := takeConductorLines(ctx, e.OID, today)
		if err != nil {
			log.Printf("conductor: taking the lines owed to the conductor of %s: %v", e.OID, err)
			continue
		}
		if len(taken.lines()) == 0 {
			continue // sent by another pass since this one read the record
		}
		message := conductor.Join(taken.lines())
		if asleep {
			if err := originWake(ctx, row, message, false); err != nil {
				log.Printf("conductor: waking %s to send it the lines owed for %s: %v", row.Name, e.OID, err)
				restoreConductorLines(ctx, e.OID, taken)
				holdOrigin(key, originWakeRetry)
				continue
			}
		} else {
			deliverSystemMessage(row.blockId, message)
		}
		forgetWorkerAbsence(key)
	}
}

func conductorHoldKey(effortOID string) string { return conductorHoldPrefix + effortOID }

// releaseUsageLimit clears the usage limit of an initiative whose reset has passed (UsageUntil at or before nowMs) and
// queues the line that tells its conductor, in one store update: a failed write loses neither. A line already queued is
// not queued twice. It answers the conductor's Pending after the update, and released false when there was nothing to
// clear (another pass did, or a later limit has set UsageUntil ahead again).
func releaseUsageLimit(ctx context.Context, effortOID string, nowMs int64) (pending []string, released bool, err error) {
	err = effortstore.Update(ctx, effortOID, func(e *waveobj.Effort) error {
		if e.Conductor == nil || e.Conductor.UsageUntil == 0 || e.Conductor.UsageUntil > nowMs {
			return errNothingOwed
		}
		e.Conductor.UsageUntil = 0
		if line := conductor.UsageLimitReset(); !slices.Contains(e.Conductor.Pending, line) {
			e.Conductor.Pending = append(e.Conductor.Pending, line)
		}
		pending = slices.Clone(e.Conductor.Pending)
		return nil
	})
	if errors.Is(err, errNothingOwed) {
		return nil, false, nil
	}
	return pending, err == nil, err
}

// queueUnblockedLines owes the initiative's conductor a line for each chunk the mutation moved out of blocked. before is
// the initiative's chunks as the update found them. Only a conductor that has been handed off is told, and not of what
// its own session changed: a conductor that unblocks a chunk knows. A line that cannot be queued is logged and not
// returned: the mutation has already happened.
func queueUnblockedLines(ctx context.Context, updated *waveobj.Effort, before []waveobj.EffortChunk, author jarvis.NoteAuthor) {
	c := updated.Conductor
	if c == nil || c.HandoffTs == 0 || (c.Tab != "" && author.Session == "agent:"+c.Tab) {
		return
	}
	for _, label := range conductor.Unblocked(before, updated.Chunks) {
		if err := queueConductorLine(ctx, updated.OID, conductor.ChunkUnblocked(label)); err != nil {
			log.Printf("conductor: queueing the line that chunk %q of %s is unblocked: %v", label, updated.OID, err)
		}
	}
}

// takenLines is what one send claimed from a conductor's record: the queued lines it took off Pending, and the lines
// for due chunks with the keys that went into DueTold.
type takenLines struct {
	pending []string
	due     []string
	dueKeys []string
}

// lines is everything claimed, in the order it is sent: the queued lines, then the due ones.
func (t takenLines) lines() []string { return append(slices.Clone(t.pending), t.due...) }

// takeConductorLines claims what the conductor is owed in one store update, read fresh inside it: a line queued since
// the pass read the record is taken with the rest or stays queued for the next pass, never lost.
func takeConductorLines(ctx context.Context, effortOID, today string) (takenLines, error) {
	var taken takenLines
	err := effortstore.Update(ctx, effortOID, func(e *waveobj.Effort) error {
		taken = takenLines{}
		if e.Conductor == nil {
			return nil
		}
		taken.due, taken.dueKeys = conductor.DueLines(e, today)
		taken.pending = e.Conductor.Pending
		if len(taken.pending)+len(taken.due) == 0 {
			return errNothingOwed
		}
		e.Conductor.Pending = nil
		e.Conductor.DueTold = append(e.Conductor.DueTold, taken.dueKeys...)
		return nil
	})
	if errors.Is(err, errNothingOwed) {
		return takenLines{}, nil
	}
	return taken, err
}

// restoreConductorLines undoes takeConductorLines for a send that failed: the queued lines go back at the front of
// Pending (a line queued meanwhile keeps its place after them, and one that repeats a restored line is not kept twice),
// and the due keys leave DueTold, so the due chunks are owed again.
func restoreConductorLines(ctx context.Context, effortOID string, taken takenLines) {
	err := effortstore.Update(ctx, effortOID, func(e *waveobj.Effort) error {
		if e.Conductor == nil {
			return nil
		}
		restored := slices.Clone(taken.pending)
		for _, l := range e.Conductor.Pending {
			if !slices.Contains(restored, l) {
				restored = append(restored, l)
			}
		}
		e.Conductor.Pending = restored
		e.Conductor.DueTold = slices.DeleteFunc(e.Conductor.DueTold, func(k string) bool { return slices.Contains(taken.dueKeys, k) })
		return nil
	})
	if err != nil {
		// the lines were not sent, and could not be put back: the conductor's next `wsh effort show` is what covers them
		log.Printf("conductor: putting back the lines owed to the conductor of %s after a failed send: %v", effortOID, err)
	}
}

// errNothingOwed ends an update that found nothing to take, so the initiative is not rewritten for nothing.
var errNothingOwed = errors.New("nothing owed to the conductor")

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
