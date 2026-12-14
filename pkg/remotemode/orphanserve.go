// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"strconv"
	"strings"
)

// A foreground `tailscale serve` outlives an Arc that crashed or was killed on a Mac (Windows ties it to Arc with a job
// object): it is reparented to launchd and keeps its HTTPS port, so the next serve on that port fails with "listener
// already exists for port N" until someone kills it. Before a serve starts, the ones left that way are ended.

// orphanServePids reads `ps -axo pid=,ppid=,command=` output and returns the pids of tailscale serve processes on the
// HTTPS port httpsPort whose parent is gone (ppid 1): no live Arc owns them.
func orphanServePids(psOut string, httpsPort int) []int {
	flag := "--https=" + strconv.Itoa(httpsPort)
	var pids []int
	for _, line := range strings.Split(psOut, "\n") {
		f := strings.Fields(line)
		if len(f) < 4 || f[1] != "1" {
			continue
		}
		if !strings.Contains(strings.ToLower(f[2]), "tailscale") || f[3] != "serve" || !containsField(f[4:], flag) {
			continue
		}
		if pid, err := strconv.Atoi(f[0]); err == nil {
			pids = append(pids, pid)
		}
	}
	return pids
}

func containsField(fields []string, want string) bool {
	for _, f := range fields {
		if f == want {
			return true
		}
	}
	return false
}
