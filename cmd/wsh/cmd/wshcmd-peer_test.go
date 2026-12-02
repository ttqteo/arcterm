// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestPeerStatusLines(t *testing.T) {
	down := peerStatusLines(&wshrpc.PeerStatusData{
		On: true, Machine: "macbook", Serve: "down",
		LastErr: "Access denied: serve config denied, use 'sudo tailscale serve'",
		Known:   []string{"desktop-winbox1", "nas"},
	})
	text := strings.Join(down, "\n")
	for _, want := range []string{
		"peer port: on",
		"machine: macbook",
		"serve: down",
		"serve error: Access denied: serve config denied, use 'sudo tailscale serve'",
		"known peers: desktop-winbox1, nas",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("status lines %q do not hold %q", down, want)
		}
	}

	off := strings.Join(peerStatusLines(&wshrpc.PeerStatusData{Serve: "off"}), "\n")
	if !strings.Contains(off, "peer port: off") || !strings.Contains(off, "known peers: none") || strings.Contains(off, "serve error") {
		t.Errorf("off status = %q, want off, no known peers and no serve error line", off)
	}
}

func TestPeerOnLines(t *testing.T) {
	up := strings.Join(peerOnLines(&wshrpc.PeerStatusData{On: true, Machine: "macbook", Serve: "up"}), "\n")
	if !strings.Contains(up, "47822") || !strings.Contains(up, "owner login only") {
		t.Errorf("on = %q, want it to name the tailnet port 47822 and the owner login", up)
	}
	failed := strings.Join(peerOnLines(&wshrpc.PeerStatusData{On: true, Serve: "down", LastErr: "boom"}), "\n")
	if strings.Contains(failed, "owner login only") || !strings.Contains(failed, "serve error: boom") {
		t.Errorf("on with serve down = %q, want serve's error and no claim that the port is open", failed)
	}
}
