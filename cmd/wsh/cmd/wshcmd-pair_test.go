// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// the line an agent's offer quotes: median and p25–p90 with the cap, or the cap alone under three pairs measured
func TestPairEstimateLine(t *testing.T) {
	measured := pairEstimateLine(&wshrpc.CommandPairEstimateRtnData{
		Samples: 20, Mean: 1_300_000, P25: 800_000, P50: 1_100_000, P90: 1_900_000, Cap: 3_000_000,
	})
	if want := "~1.1M tokens (800k–1.9M, from the last 20 pairs), up to 3M"; measured != want {
		t.Errorf("measured = %q\nwant %q", measured, want)
	}
	thin := pairEstimateLine(&wshrpc.CommandPairEstimateRtnData{Samples: 2, Cap: 3_000_000})
	if want := "not enough pairs measured yet (2 finished); a judge is capped at 3M tokens"; thin != want {
		t.Errorf("thin = %q\nwant %q", thin, want)
	}
}
