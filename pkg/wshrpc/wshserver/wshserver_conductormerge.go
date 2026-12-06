// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// landInitiative is the initiative's final land (orchestrate.LandInitiative); a var so the tests script its outcome
// without a repo.
var landInitiative = orchestrate.LandInitiative

// EffortMergeCommand is the final Merge of an initiative that finished on its own branch (see
// wshrpc.WshRpcInterface.EffortMergeCommand): it lands the branch into the project's checkout through
// orchestrate.LandInitiative, which re-runs Check and Verify on the merged result.
//
// The Merge is the person's, as the brakes are: a call from the conductor's tab or from a tab under it (a worker) is
// refused. It is refused too unless the initiative is waiting for it (conductor.Reviewing).
//
// A landed result is one store update: the initiative is set done through the setStatus op, as the acknowledgement
// closes one, and the record drops its branch, tree, hold and brakes, so the review item leaves. A held result is not an
// error: one update keeps why on the record (MergeHold) for the review item and the band, the branch stays, and the
// result carries the reason for the caller to show.
//
// The land runs, and its result is saved, on a context the caller leaving does not cancel: it re-runs Check and
// Verify, and a merge cut off halfway would leave the checkout mid-merge. LandInitiative bounds it with its own timeout.
func (ws *WshServer) EffortMergeCommand(ctx context.Context, data wshrpc.CommandEffortMergeData) (*wshrpc.CommandEffortMergeRtnData, error) {
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return nil, errors.New("EC-CONDUCTOR-EFFORT: name the initiative to merge")
	}
	under, err := callerUnderConductor(ctx, data.SourceBlock, "EC-CONDUCTOR-MERGE")
	if err != nil {
		return nil, err
	}
	if under {
		return nil, errors.New("EC-CONDUCTOR-MERGE: the Merge is the person's; a conductor or its worker cannot land its own work")
	}
	e, err := effortstore.Get(ctx, oid)
	if err != nil {
		return nil, conductorEffortErr(err)
	}
	if !conductor.Reviewing(e.Conductor, e.Status) {
		return nil, fmt.Errorf("EC-CONDUCTOR-MERGE: initiative %s is not finished on its branch; nothing to merge", oid)
	}

	lctx := context.WithoutCancel(ctx)
	land := landInitiative(lctx, initiativeTree(e))
	landed := land.State == orchestrate.LandState_Landed
	err = effortstore.Update(lctx, oid, func(cur *waveobj.Effort) error {
		// a second Merge may have landed it while this one ran: its result must not be written over that
		if !conductor.Reviewing(cur.Conductor, cur.Status) {
			return fmt.Errorf("EC-CONDUCTOR-MERGE: initiative %s left review while it merged, so this Merge's result (%s) was not saved", oid, land.State)
		}
		c := cur.Conductor
		if !landed {
			c.MergeHold = land.Reason
			return nil
		}
		c.Branch, c.Worktree, c.MergeHold = "", "", ""
		c.PausedTs, c.CheckIn, c.Stopped, c.UsageUntil = 0, false, false, 0
		ops := []wshrpc.EffortOp{{Op: "setStatus", Status: "done"}}
		return jarvis.ApplyEffortOpsAs(cur, ops, "merged into "+c.BaseBranch, time.Now().UnixMilli(), jarvis.NoteAuthor{Who: "you"})
	})
	if err != nil {
		return nil, conductorEffortErr(err)
	}
	if landed {
		return &wshrpc.CommandEffortMergeRtnData{State: orchestrate.LandState_Landed, Commit: land.Commit}, nil
	}
	return &wshrpc.CommandEffortMergeRtnData{State: orchestrate.LandState_Held, Reason: land.Reason}, nil
}
