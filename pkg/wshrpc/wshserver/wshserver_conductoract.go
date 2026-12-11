// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/gitexec"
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

// callerUnderConductor reports whether a call came from an initiative's conductor tab or from a tab under one (a worker,
// at most conductorWalkMax tabs up, as the start check walks); a call with no source block (the app's) is not. A caller
// that cannot be placed is an error carrying refusal (the EC-… prefix of the command asking), never let through.
func callerUnderConductor(ctx context.Context, sourceBlock, refusal string) (bool, error) {
	tabId, err := conductorSourceTab(ctx, sourceBlock, refusal)
	if err != nil || tabId == "" {
		return false, err
	}
	_, under, err := conductorAbove(ctx, tabId)
	if err != nil {
		return false, fmt.Errorf("%s: reading the tabs above %s to see who is calling: %w", refusal, tabId, err)
	}
	return under, nil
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
	under, err := callerUnderConductor(ctx, data.SourceBlock, "EC-CONDUCTOR-ACT")
	if err != nil {
		return err
	}
	if under {
		return fmt.Errorf("EC-CONDUCTOR-ACT: the brakes are the person's; a conductor or its worker cannot %s them", data.Action)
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

// conductorDiffStat reads `git diff --shortstat <base>...<branch>` in the project, as git prints it: how big the
// initiative's branch is against the base it forked from (" 4 files changed, 90 insertions(+)\n"), and nothing when
// there is no difference. A var so the tests need no repo.
var conductorDiffStat = func(ctx context.Context, project, base, branch string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	cmd := gitexec.Command(ctx, "-C", project, "diff", "--shortstat", base+"..."+branch)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("git diff --shortstat %s...%s in %s: %w: %s", base, branch, project, err, strings.TrimSpace(stderr.String()))
	}
	return string(out), nil
}

// branchDiffStat is the size of an initiative's branch for its review item, without git's padding and newline. A
// failure (a project with no folder, git failing) leaves it "" and is logged: the size is a figure to show, and never a
// reason to refuse the finish.
func branchDiffStat(ctx context.Context, e *waveobj.Effort) string {
	t := initiativeTree(e)
	if t.Project == "" {
		log.Printf("initiative %s: its project has no folder, so the branch's size is left out of its review item", e.OID)
		return ""
	}
	stat, err := conductorDiffStat(ctx, t.Project, t.BaseBranch, e.Conductor.Branch)
	if err != nil {
		log.Printf("initiative %s: reading the branch's size for its review item: %v", e.OID, err)
		return ""
	}
	return strings.TrimSpace(stat)
}

// EffortFinishCommand is how a conductor ends: it records the final report and marks the conductor finished
// (conductor.Finish). Only a terminal in the conductor's own tab may call it; a worker's terminal, another
// initiative's conductor and the app are refused. On the branch landing it also records how big the branch is against
// its base (DiffStat), for the review item.
func (ws *WshServer) EffortFinishCommand(ctx context.Context, data wshrpc.CommandEffortFinishData) error {
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return errors.New("EC-CONDUCTOR-EFFORT: name the initiative to finish: wsh effort finish <effort> --report <file>")
	}
	tabId, err := conductorSourceTab(ctx, data.SourceBlock, "EC-CONDUCTOR-FINISH")
	if err != nil {
		return err
	}
	// git is slow, so the size is read from the initiative as it stands, before the update and outside it; the update
	// below checks the caller and Finish's refusals against the record it holds, and writes the size only past them. A
	// caller the update would refuse (not the conductor's tab, already finished) costs no git.
	e, err := effortstore.Get(ctx, oid)
	if err != nil {
		return conductorEffortErr(err)
	}
	var diffStat string
	if c := e.Conductor; c != nil && tabId != "" && c.Tab == tabId && !c.Finished && c.Landing == conductor.LandingBranch && c.Branch != "" {
		diffStat = branchDiffStat(ctx, e)
	}
	err = effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
		// an initiative with no conductor is refused by Finish, in words that say so; the tab is checked against the record
		// the update holds, so a conductor reopened in another tab between the lookup and here is not finished by the old one
		if c := e.Conductor; c != nil && (tabId == "" || c.Tab != tabId) {
			return errors.New("EC-CONDUCTOR-FINISH: only the initiative's conductor finishes it, from its own terminal")
		}
		if err := conductor.Finish(e.Conductor, data.Report); err != nil {
			return err
		}
		e.Conductor.DiffStat = diffStat
		return nil
	})
	return conductorEffortErr(err)
}
