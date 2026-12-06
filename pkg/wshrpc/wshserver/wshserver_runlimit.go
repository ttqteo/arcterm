// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/runpause"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// An agent of a run whose turn the usage limit ended pauses the whole top-level run until the limit resets
// (runpause.PauseForLimit), instead of the stall check retrying the worker into the same limit.
//
// An initiative's conductor is held the same way (spec "Usage limits"): the conductor's own turn, one of its workers'
// (agents it started, at any depth) or a run it started that the limit paused sets the initiative's UsageUntil, and its
// starts are refused until then (conductor.StartBlocked). notifyConductors clears it at the reset.

// the side effects, as vars so tests script them
var (
	limitOwnerRun = func(ctx context.Context, blockORef string) (runId, channelId string, ok bool) {
		run, ch, found := ownerRunForBlock(ctx, blockORef)
		if !found {
			return "", "", false
		}
		return run.ID, ch, true
	}
	limitTopRun = runpause.TopRunOf
	// limitBlockTab is the tab a block sits in.
	limitBlockTab = wstore.DBFindTabForBlockId
	// limitRunOrigin is the tab of the session that started a run (its OriginTabId, "" when it has none).
	limitRunOrigin = func(ctx context.Context, channelId, runId string) (string, error) {
		run, err := wstore.GetRun(ctx, channelId, runId)
		if err != nil {
			return "", err
		}
		return run.OriginTabId, nil
	}
	limitQuota    = func(ctx context.Context) *claudequota.Quota { q, _ := claudequota.Refresh(ctx); return q }
	limitPauseRun = runpause.PauseForLimit
	limitNow      = time.Now
	limitGo       = func(fn func()) { go fn() }
	// setConductorUsage holds an initiative's conductor until untilMs (unix ms): both ways a limit reaches it write here.
	setConductorUsage = setUsageUntil
)

// atUsageLimit is the block oref of an agent-status event that reports a turn the usage limit ended, "" otherwise.
func atUsageLimit(ev *wps.WaveEvent) string {
	var d baseds.AgentStatusData
	if utilfn.ReUnmarshal(&d, ev.Data) != nil {
		return ""
	}
	if d.Hook != baseds.AgentHook_StopFailure || d.Detail != baseds.StopFailureDetail_UsageLimit {
		return ""
	}
	oref, err := waveobj.ParseORef(d.ORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		return ""
	}
	return d.ORef
}

// noteUsageLimit pauses the top-level run of an agent that hit the usage limit, off the publishing goroutine: it asks
// the usage endpoint for the reset. An agent of no run (one the person runs) is left alone.
//
// An agent that is an initiative's conductor, or was started by one at any depth, holds that conductor's starts
// instead: it is in no run (a run's worker tabs carry no agent:parenttab). A run this pauses that was started from
// such an agent holds them too.
func noteUsageLimit(ctx context.Context, ev *wps.WaveEvent) {
	blockORef := atUsageLimit(ev)
	if blockORef == "" {
		return
	}
	ctx = context.WithoutCancel(ctx)
	limitGo(func() {
		if holdConductorOfBlock(ctx, blockORef) {
			return
		}
		runId, channelId, ok := limitOwnerRun(ctx, blockORef)
		if !ok {
			return
		}
		top, err := limitTopRun(ctx, channelId, runId)
		if err != nil {
			log.Printf("run limit: %s hit the usage limit, but its run has no top: %v\n", blockORef, err)
			return
		}
		resumeAt := runpause.LimitResumeAt(limitQuota(ctx), limitNow())
		if err := limitPauseRun(ctx, channelId, top, resumeAt); err != nil {
			// already paused: another of its agents got there first, or the person paused it
			log.Printf("run limit: not pausing run %s at the usage limit: %v\n", top, err)
			return
		}
		log.Printf("run limit: paused run %s at the usage limit (%s); it resumes after %s\n", top, blockORef, resumeAt.Format(time.RFC3339))
		holdConductorOfRun(ctx, channelId, top, resumeAt)
	})
}

// holdConductorOfBlock holds the starts of the initiative's conductor a block belongs to, until the reset the usage
// reading names, and reports whether it did belong to one (the conductor's own block, or one of its workers'). A tab
// that cannot be found or read is logged and reads as under no conductor: the run pausing goes on as before.
func holdConductorOfBlock(ctx context.Context, blockORef string) bool {
	oref, err := waveobj.ParseORef(blockORef)
	if err != nil {
		log.Printf("run limit: %s hit the usage limit, but is not a block: %v\n", blockORef, err)
		return false
	}
	tabId, err := limitBlockTab(ctx, oref.OID)
	if err != nil {
		log.Printf("run limit: finding the tab of %s, which hit the usage limit: %v\n", blockORef, err)
		return false
	}
	effortOID, ok := limitConductorOf(ctx, tabId)
	if !ok {
		return false
	}
	holdConductor(ctx, effortOID, runpause.LimitResumeAt(limitQuota(ctx), limitNow()), blockORef)
	return true
}

// holdConductorOfRun holds the starts of the conductor a run was started from, when its origin tab is under one.
// The run is already paused, until resumeAt.
func holdConductorOfRun(ctx context.Context, channelId, runId string, resumeAt time.Time) {
	origin, err := limitRunOrigin(ctx, channelId, runId)
	if err != nil {
		log.Printf("run limit: reading the origin of run %s, paused at the usage limit: %v\n", runId, err)
		return
	}
	if origin == "" {
		return
	}
	if effortOID, ok := limitConductorOf(ctx, origin); ok {
		holdConductor(ctx, effortOID, resumeAt, "run "+runId)
	}
}

// limitConductorOf is the initiative whose conductor a tab is, or is under (conductorAbove). A tab read that fails is
// logged and answers not under one. A conductor flagged with no initiative named has nothing to hold.
func limitConductorOf(ctx context.Context, tabId string) (effortOID string, ok bool) {
	effortOID, found, err := conductorAbove(ctx, tabId)
	if err != nil {
		log.Printf("run limit: looking for the conductor above tab %s: %v\n", tabId, err)
		return "", false
	}
	return effortOID, found && effortOID != ""
}

// holdConductor refuses the starts of an initiative's conductor until resumeAt; what hit the limit is named in the log.
func holdConductor(ctx context.Context, effortOID string, resumeAt time.Time, hit string) {
	if err := setConductorUsage(ctx, effortOID, resumeAt.UnixMilli()); err != nil {
		log.Printf("run limit: %s hit the usage limit, but the conductor of %s could not be held: %v\n", hit, effortOID, err)
		return
	}
	log.Printf("run limit: %s hit the usage limit; the conductor of %s starts nothing until the reset (%s)\n", hit, effortOID, resumeAt.Format(time.RFC3339))
}

// errUsageKept ends an update that finds the conductor already held at least as long, so the initiative is not rewritten.
var errUsageKept = errors.New("the conductor is already held at least that long")

// setUsageUntil is setConductorUsage: a later reset replaces an earlier one, an earlier one never replaces a later one.
func setUsageUntil(ctx context.Context, effortOID string, untilMs int64) error {
	err := effortstore.Update(ctx, effortOID, func(e *waveobj.Effort) error {
		if e.Conductor == nil {
			return fmt.Errorf("EC-NO-CONDUCTOR: initiative %s has no conductor, so there is nothing to hold at the usage limit", e.OID)
		}
		if untilMs <= e.Conductor.UsageUntil {
			return errUsageKept
		}
		e.Conductor.UsageUntil = untilMs
		return nil
	})
	if errors.Is(err, errUsageKept) {
		return nil
	}
	return err
}
