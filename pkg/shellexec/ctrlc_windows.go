//go:build windows

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"golang.org/x/sys/windows"
)

var procSetConsoleCtrlHandler = windows.NewLazySystemDLL("kernel32.dll").NewProc("SetConsoleCtrlHandler")

// letShellsTakeCtrlC clears this process's "ignore Ctrl+C" flag, which a child inherits when it is created. A process
// started in a new process group has it set, and so does every process under it: an agent's shell tool (Node starts
// it detached), so a `task dev` or a Final it runs, so wavesrv, and so the shells wavesrv starts in a pseudoconsole,
// where Ctrl+C typed into the terminal then stopped nothing (Windows PowerShell's `sleep 30` ran on). Clearing it here
// lets each shell take Ctrl+C however wavesrv was started. wavesrv itself has no console (the host starts it
// CREATE_NO_WINDOW), so no Ctrl+C reaches it either way.
func letShellsTakeCtrlC() error {
	// SetConsoleCtrlHandler(NULL, FALSE): "restores normal processing of CTRL+C input"
	if r, _, err := procSetConsoleCtrlHandler.Call(0, 0); r == 0 {
		return err
	}
	return nil
}
