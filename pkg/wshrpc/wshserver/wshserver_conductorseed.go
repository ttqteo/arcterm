// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortConductorSeedCommand is the dev app's fixture door: it replaces an initiative's conductor record with a copy of
// the data's, or clears it when the data has none, so a scenario can stage a pause or a check-in on a real initiative
// and read the server's record back. It is refused outside the dev app, as SessionIdeasSeedCommand is.
func (ws *WshServer) EffortConductorSeedCommand(ctx context.Context, data wshrpc.CommandEffortConductorSeedData) error {
	if !wavebase.IsDevMode() && !wavebase.IsDevApp() {
		return errors.New("effortconductorseed is for the dev app only")
	}
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return errors.New("EC-CONDUCTOR-EFFORT: name the initiative to seed")
	}
	if err := effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
		e.Conductor = cloneConductor(data.Conductor)
		return nil
	}); err != nil {
		return fmt.Errorf("seeding the conductor of initiative %s: %w", oid, err)
	}
	return nil
}
