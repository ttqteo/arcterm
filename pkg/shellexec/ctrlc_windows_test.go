//go:build windows

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// setIgnoreCtrlC sets this process's "ignore Ctrl+C" flag, the one a child inherits: SetConsoleCtrlHandler(NULL, on).
func setIgnoreCtrlC(t *testing.T, on bool) {
	t.Helper()
	var arg uintptr
	if on {
		arg = 1
	}
	r, _, err := windows.NewLazySystemDLL("kernel32.dll").NewProc("SetConsoleCtrlHandler").Call(0, arg)
	if r == 0 {
		t.Fatalf("SetConsoleCtrlHandler(NULL, %v): %v", on, err)
	}
}

// A process started in a new process group ignores Ctrl+C, and so does every process under it: an agent's shell tool,
// so a `task dev` or a Final it starts, so wavesrv and the terminal shells it starts. Ctrl+C typed into such a terminal
// reached Windows PowerShell as nothing (project-overview step 7, 2026-12-05). StartLocalShellProc clears the flag
// before it starts a shell, so a shell takes Ctrl+C however wavesrv was started.
func TestShellTakesCtrlCWhenWavesrvInheritedIgnoringIt(t *testing.T) {
	ps, err := exec.LookPath("powershell.exe")
	if err != nil {
		t.Skip("no powershell.exe")
	}
	// as if inherited from whatever started wavesrv
	setIgnoreCtrlC(t, true)
	t.Cleanup(func() { setIgnoreCtrlC(t, false) })

	// SaveNothing: what the test types stays out of the person's PSReadLine history
	argv := []string{ps, "-NoLogo", "-NoProfile", "-NoExit", "-Command",
		"Set-PSReadLineOption -HistorySaveStyle SaveNothing; function prompt { 'PRB> ' }"}
	// startForTest closes it the way wavesrv does: on Windows the pty closes itself (ShellProc.Close), a second close
	// corrupts the heap
	cw := startForTest(t, strings.Join(argv, " "), argv)
	var mu sync.Mutex
	var out strings.Builder
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := cw.Pty.Read(buf)
			if n > 0 {
				mu.Lock()
				out.Write(buf[:n])
				mu.Unlock()
			}
			if err != nil {
				return
			}
		}
	}()
	prompts := func(n int, within time.Duration) bool {
		for end := time.Now().Add(within); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
			mu.Lock()
			got := strings.Count(out.String(), "PRB> ")
			mu.Unlock()
			if got >= n {
				return true
			}
		}
		return false
	}
	tail := func() string {
		mu.Lock()
		defer mu.Unlock()
		s := out.String()
		return s[max(0, len(s)-300):]
	}
	if !prompts(1, 20*time.Second) {
		t.Fatalf("no prompt from powershell; output ends %q", tail())
	}
	cw.Pty.Write([]byte("Start-Sleep 30\r"))
	time.Sleep(1500 * time.Millisecond)
	cw.Pty.Write([]byte{0x03})
	if !prompts(2, 10*time.Second) {
		t.Fatalf("Ctrl+C did not stop Start-Sleep 30 within 10s; output ends %q", tail())
	}
}
