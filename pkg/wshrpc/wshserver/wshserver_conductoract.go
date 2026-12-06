// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// conductorBlockTab is the tab a terminal block sits in, for the calls that must know who is asking; a var so the
// tests need no store.
var conductorBlockTab = wstore.DBFindTabForBlockId

// conductorSourceTab is the tab of the terminal a call came from: "" for a call with no source block (the app's). A
// source that is no block oref, or whose tab cannot be found, is refused (refusal is the EC-… prefix of the command
// asking): a caller that cannot be placed is not let through.
func conductorSourceTab(ctx context.Context, sourceBlock, refusal string) (string, error) {
	if sourceBlock == "" {
		return "", nil
	}
	oref, err := waveobj.ParseORef(sourceBlock)
	if err != nil || oref.OType != waveobj.OType_Block {
		return "", fmt.Errorf("%s: sourceblock must be a block oref (block:<id>), got %q", refusal, sourceBlock)
	}
	tabId, err := conductorBlockTab(ctx, oref.OID)
	if err != nil {
		return "", fmt.Errorf("%s: finding the tab of block %s to see who is calling: %w", refusal, oref.OID, err)
	}
	return tabId, nil
}

// conductorEffortErr names an initiative that is not there as the refusal it is; any other error is returned as it is.
func conductorEffortErr(err error) error {
	if errors.Is(err, wstore.ErrNotFound) {
		return fmt.Errorf("EC-CONDUCTOR-EFFORT: %w", err)
	}
	return err
}

// EffortConductorActCommand is the person's brake on an initiative's conductor: pause, resume, keep going or stop at
// the check-in, or acknowledge the done item (conductor.Act). The brakes are the person's: a call from the conductor's
// tab or from a tab under it (a worker, at most 8 parents up, as the start check walks) is refused, so the conductor
// cannot lift its own pause.
//
// The act, the line it owes the conductor and, for an acknowledgement, the initiative's status are one store update: a
// failed write leaves the brake where it was, and no brake is lifted without the line that wakes the idle conductor.
func (ws *WshServer) EffortConductorActCommand(ctx context.Context, data wshrpc.CommandEffortConductorActData) error {
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return errors.New("EC-CONDUCTOR-EFFORT: name the initiative: wsh effort conductor <effort> <pause|resume|keep-going|stop|ack>")
	}
	tabId, err := conductorSourceTab(ctx, data.SourceBlock, "EC-CONDUCTOR-ACT")
	if err != nil {
		return err
	}
	if tabId != "" {
		_, under, err := conductorAbove(ctx, tabId)
		if err != nil {
			return fmt.Errorf("EC-CONDUCTOR-ACT: reading the tabs above %s to see who is calling: %w", tabId, err)
		}
		if under {
			return fmt.Errorf("EC-CONDUCTOR-ACT: the brakes are the person's; a conductor or its worker cannot %s them", data.Action)
		}
	}
	err = effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
		if e.Conductor == nil {
			return fmt.Errorf("EC-NO-CONDUCTOR: initiative %s has no conductor, so %q has nothing to act on; run it autonomously first (wsh effort auto %s)", e.OID, data.Action, e.OID)
		}
		now := time.Now().UnixMilli()
		line, err := conductor.Act(e.Conductor, data.Action, e.Chunks, now)
		if err != nil {
			return err
		}
		if line != "" && !slices.Contains(e.Conductor.Pending, line) {
			e.Conductor.Pending = append(e.Conductor.Pending, line)
		}
		// as main closes any initiative: through the op, so the status note and the effort-status event are written. A
		// second acknowledgement finds it done already and writes nothing.
		if data.Action == conductor.ActAck && e.Status != "done" {
			ops := []wshrpc.EffortOp{{Op: "setStatus", Status: "done"}}
			return jarvis.ApplyEffortOpsAs(e, ops, "acknowledged", now, jarvis.NoteAuthor{Who: "you"})
		}
		return nil
	})
	return conductorEffortErr(err)
}

// EffortFinishCommand is how a conductor ends: it records the final report and marks the conductor finished
// (conductor.Finish). Only a terminal in the conductor's own tab may call it; a worker's terminal, another
// initiative's conductor and the app are refused.
func (ws *WshServer) EffortFinishCommand(ctx context.Context, data wshrpc.CommandEffortFinishData) error {
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return errors.New("EC-CONDUCTOR-EFFORT: name the initiative to finish: wsh effort finish <effort> --report <file>")
	}
	tabId, err := conductorSourceTab(ctx, data.SourceBlock, "EC-CONDUCTOR-FINISH")
	if err != nil {
		return err
	}
	err = effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
		// an initiative with no conductor is refused by Finish, in words that say so; the tab is checked against the record
		// the update holds, so a conductor reopened in another tab between the lookup and here is not finished by the old one
		if c := e.Conductor; c != nil && (tabId == "" || c.Tab != tabId) {
			return errors.New("EC-CONDUCTOR-FINISH: only the initiative's conductor finishes it, from its own terminal")
		}
		return conductor.Finish(e.Conductor, data.Report)
	})
	return conductorEffortErr(err)
}
