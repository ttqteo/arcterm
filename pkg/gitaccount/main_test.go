// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitaccount

import (
	"fmt"
	"os"
	"testing"
)

// askpassMarkerEnv, when set, makes the test binary act as an askpass program: it appends a line to the file the
// variable names and answers a password, so a test can see whether git asked.
const askpassMarkerEnv = "ARC_TEST_ASKPASS_MARKER"

func TestMain(m *testing.M) {
	if marker := os.Getenv(askpassMarkerEnv); marker != "" {
		if f, err := os.OpenFile(marker, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
			fmt.Fprintln(f, os.Args[1:])
			f.Close()
		}
		fmt.Println("not-a-password")
		os.Exit(0)
	}
	os.Exit(m.Run())
}
