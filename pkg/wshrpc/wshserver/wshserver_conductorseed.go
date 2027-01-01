// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"runtime"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EffortConductorSeedCommand is the dev app's fixture door: it replaces an initiative's conductor record with a copy of
// the data's, or clears it when the data has none, so a scenario can stage a pause or a check-in on a real initiative
// and read the server's record back. A record with a tab and no machine gets this one's, as a started conductor's does:
// without one, an initiative of a project that is not registered is guessed another machine's (jarvis.ElsewhereOf). It
// is refused outside the dev app, as SessionIdeasSeedCommand is.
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
		if c := e.Conductor; c != nil && c.Tab != "" && c.Machine == "" && c.MachineOS == "" {
			c.Machine, c.MachineOS = machineid.Self(), runtime.GOOS
		}
		return nil
	}); err != nil {
		return fmt.Errorf("seeding the conductor of initiative %s: %w", oid, err)
	}
	return nil
}
