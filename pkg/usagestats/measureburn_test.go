// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package usagestats

import (
	"os"
	"testing"
	"time"
)

// TestMeasureSessionBurnCold times the Token burn read on this machine's real transcripts the way the first spawn after
// a wavesrv restart makes it (empty parse cache), then once more warm. Opt in (on Windows prefix CGO_ENABLED=1
// CC="zig cc -target x86_64-windows-gnu"; the package opens a store):
// ARC_BURN_MEASURE=1 go test ./pkg/usagestats -run '^TestMeasureSessionBurnCold$' -v -count=1 -timeout 30m
func TestMeasureSessionBurnCold(t *testing.T) {
	if os.Getenv("ARC_BURN_MEASURE") != "1" {
		t.Skip("set ARC_BURN_MEASURE=1 to time the session burn read on this machine's transcripts")
	}
	for _, pass := range []string{"cold", "warm"} {
		start := time.Now()
		b := sessionBurn(claudeProjectsRoot(), "", time.Time{}, time.Time{}, time.Now())
		t.Logf("%s read: %s, window 5h/week %d/%d, %d cost rows", pass, time.Since(start).Round(time.Millisecond),
			b.WindowFiveHour, b.WindowWeek, len(b.Costs))
	}
}
