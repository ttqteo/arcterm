// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package remotemode

import (
	"log"
	"os/exec"
	"syscall"
)

// reapOrphanServes ends the tailscale serve processes on httpsPort that a dead Arc left behind (orphanServePids).
func reapOrphanServes(httpsPort int) {
	out, err := exec.Command("ps", "-axo", "pid=,ppid=,command=").Output()
	if err != nil {
		return
	}
	for _, pid := range orphanServePids(string(out), httpsPort) {
		log.Printf("remotemode: ending a tailscale serve on :%d left by an earlier Arc (pid %d)", httpsPort, pid)
		_ = syscall.Kill(pid, syscall.SIGTERM)
	}
}
