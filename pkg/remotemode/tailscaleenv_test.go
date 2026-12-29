// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package remotemode

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestTailscaleRunsAsTheCLI(t *testing.T) {
	t.Setenv("TAILSCALE_BE_CLI", "")
	path := filepath.Join(t.TempDir(), "tailscale")
	if err := os.WriteFile(path, []byte("#!/bin/sh\nprintf '%s %s' \"$TAILSCALE_BE_CLI\" \"$*\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	out, err := TailscaleStatus(context.Background(), path)
	if err != nil || string(out) != "1 status --json" {
		t.Errorf("got %q, %v", out, err)
	}
	if !slices.Contains(serveKind(443, 1).env, TailscaleCLIEnv) {
		t.Error("tailscale serve runs without the CLI mark")
	}
}
