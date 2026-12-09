// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavevault

import (
	"fmt"
	"os"
	"testing"
)

// askpassMarkerEnv, when set, makes the test binary act as an askpass program: it appends a line to the file the
// variable names and answers a password, so a test can see whether git asked.
const askpassMarkerEnv = "ARC_TEST_ASKPASS_MARKER"

// TestMain isolates the git-backed tests from the developer's/CI machine's ambient git config so the
// vault's own fallback identity (Wave User) is deterministic regardless of any global user.name /
// user.email. It intentionally does NOT set GIT_AUTHOR_*/GIT_COMMITTER_* — those would override the
// `-c user.name=Jarvis` that Commit uses to author machine changes.
func TestMain(m *testing.M) {
	if marker := os.Getenv(askpassMarkerEnv); marker != "" {
		if f, err := os.OpenFile(marker, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
			fmt.Fprintln(f, os.Args[1:])
			f.Close()
		}
		fmt.Println("not-a-password")
		os.Exit(0)
	}
	os.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	os.Setenv("GIT_CONFIG_SYSTEM", os.DevNull)
	os.Exit(m.Run())
}
