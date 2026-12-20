// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavebase

import (
	"path/filepath"
	"testing"
)

// A final stage's dev app sets CLAUDE_CONFIG_DIR to its store: every reader of Claude Code's dir then reads the store,
// never the user's ~/.claude, whose sessions a scenario could otherwise list and resume.
func TestClaudeDirTakesCLAUDE_CONFIG_DIROverTheHome(t *testing.T) {
	home := filepath.Join(t.TempDir(), "home")
	store := filepath.Join(t.TempDir(), "store", "claude")

	t.Setenv(ClaudeConfigEnvVar, "")
	if got, want := ClaudeDir(home), filepath.Join(home, ".claude"); got != want {
		t.Fatalf("unset: ClaudeDir = %q, want %q", got, want)
	}

	t.Setenv(ClaudeConfigEnvVar, store)
	if got := ClaudeDir(home); got != store {
		t.Fatalf("set: ClaudeDir = %q, want %q", got, store)
	}
	if got := ClaudeConfigDir(); got != store {
		t.Fatalf("set: ClaudeConfigDir = %q, want %q", got, store)
	}
}
