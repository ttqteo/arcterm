// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// conductorWalkMax is the most tabs conductorAbove reads: the tab asked about and the parents above it.
const conductorWalkMax = 8

// conductorTabRead reads one tab for conductorAbove (nil, nil when it is gone, as wstore.DBGet answers); the tests
// replace it.
var conductorTabRead = func(ctx context.Context, tabId string) (*waveobj.Tab, error) {
	return wstore.DBGet[*waveobj.Tab](ctx, tabId)
}

// conductorAbove finds the conductor a tab belongs to: the tab itself when it is an initiative's conductor
// (conductor.IsConductorTab), else the first tab up its agent:parenttab chain that is, reading at most
// conductorWalkMax tabs. It answers that conductor's initiative (the oid IsConductorTab reads off the tab, "" for a
// conductor flagged with no initiative named) and ok true. A tab that is gone, a chain that loops or runs past the
// limit, and a tab with no conductor above it are not under one: ok false, and no error. Only a store error is
// returned, and then with no answer.
func conductorAbove(ctx context.Context, tabId string) (effortOID string, ok bool, err error) {
	seen := make(map[string]bool, conductorWalkMax)
	for id := tabId; id != "" && !seen[id] && len(seen) < conductorWalkMax; {
		seen[id] = true
		tab, err := conductorTabRead(ctx, id)
		if err != nil {
			return "", false, err
		}
		if tab == nil {
			return "", false, nil
		}
		if oid, isConductor := conductor.IsConductorTab(tab.Meta); isConductor {
			return oid, true, nil
		}
		id = agentworker.ParentOf(tab.Meta)
	}
	return "", false, nil
}

// brakeNow is the clock the usage brake is read against; the tests replace it.
var brakeNow = time.Now

// refuseBrakedStart is the brake on starts: it refuses a run or a worker started from tabId when that tab is an
// initiative's conductor, or is under one (conductorAbove), and the conductor's record holds a brake
// (conductor.StartBlocked: paused, at its check-in, stopped, or before its usage limit resets). The refusal is the
// EC-CONDUCTOR-… string StartBlocked words. A tab with no conductor above it, a conductor flagged with no initiative
// named and an initiative that is gone refuse nothing. A tab or an initiative that cannot be read is an error: a start
// that cannot tell whether it is braked does not go through.
func refuseBrakedStart(ctx context.Context, tabId string) error {
	effortOID, under, err := conductorAbove(ctx, tabId)
	if err != nil {
		return fmt.Errorf("checking the brakes of the conductor above tab %s: %w", tabId, err)
	}
	if !under || effortOID == "" {
		return nil
	}
	e, err := effortstore.Get(ctx, effortOID)
	if errors.Is(err, wstore.ErrNotFound) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("reading initiative %s for its brakes: %w", effortOID, err)
	}
	return conductor.StartBlocked(effortOID, e.Conductor, brakeNow().UnixMilli())
}
