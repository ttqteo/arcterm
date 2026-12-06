//go:build !windows

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellexec

// letShellsTakeCtrlC is Windows-only (ctrlc_windows.go): a pty's ^C is the line discipline's SIGINT elsewhere.
func letShellsTakeCtrlC() error {
	return nil
}
