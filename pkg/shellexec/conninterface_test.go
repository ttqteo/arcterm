// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"errors"
	"os"
	"os/exec"
	"sync"
	"testing"
	"time"
)

const exitHelperEnv = "SHELLEXEC_TEST_EXIT"

// TestHelperExitThree is not a test: it is a child that exits with code 3, or sleeps first when asked to.
func TestHelperExitThree(t *testing.T) {
	switch os.Getenv(exitHelperEnv) {
	case "now":
		os.Exit(3)
	case "sleep":
		time.Sleep(30 * time.Second)
		os.Exit(3)
	}
}

func startExitHelper(t *testing.T, mode string) *exec.Cmd {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(exe, "-test.run=^TestHelperExitThree$")
	cmd.Env = append(os.Environ(), exitHelperEnv+"="+mode)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	return cmd
}

// CmdWrap has value receivers, so the wait's result has to live behind a pointer: a second Wait used to answer nil
// for a process that had exited 3, because the first one stored its error in its own copy
func TestCmdWrapWaitAnswersTheSameErrorEveryTime(t *testing.T) {
	cw := MakeCmdWrap(startExitHelper(t, "now"), nil, false, "")
	for i := range 2 {
		var exit *exec.ExitError
		if err := cw.Wait(); !errors.As(err, &exit) || exit.ExitCode() != 3 {
			t.Fatalf("Wait #%d = %v, want exit status 3", i+1, err)
		}
	}
	if code := cw.ExitCode(); code != 3 {
		t.Fatalf("ExitCode = %d, want 3", code)
	}
}

// a stop (KillGraceful) while another goroutine waits on the process reads whether it exited from the wait, not from
// Cmd.ProcessState, which Cmd.Wait writes: go test -race flagged that read on the services' Stop path
func TestCmdWrapKillGracefulWhileWaiting(t *testing.T) {
	cw := MakeCmdWrap(startExitHelper(t, "sleep"), nil, false, "")
	var wg sync.WaitGroup
	var waitErr error
	wg.Go(func() { waitErr = cw.Wait() })
	cw.KillGraceful(100 * time.Millisecond)
	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("the process outlived KillGraceful")
	}
	if waitErr == nil {
		t.Fatal("Wait = nil for a killed process")
	}
	// once the wait has ended a stop does nothing, and says nothing
	cw.KillGraceful(time.Millisecond)
}
