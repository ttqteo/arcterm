// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/peerid"
)

const statusTimeout = 10 * time.Second

// tailPeer is a device on the tailnet under this machine's own login.
type tailPeer struct {
	DNSName string // without the trailing "." tailscale puts on it
	Online  bool
}

// Machine is the name the person types for it.
func (p tailPeer) Machine() string { return peerid.MachineName(p.DNSName) }

type tailStatus struct {
	BackendState string `json:"BackendState"`
	Self         *struct {
		UserID int64 `json:"UserID"`
	} `json:"Self"`
	Peer map[string]struct {
		DNSName string `json:"DNSName"`
		Online  bool   `json:"Online"`
		UserID  int64  `json:"UserID"`
	} `json:"Peer"`
}

// parsePeers keeps the peers that belong to Self's own login (same UserID), sorted by name.
func parsePeers(raw []byte) ([]tailPeer, error) {
	var st tailStatus
	if err := json.Unmarshal(raw, &st); err != nil {
		return nil, fmt.Errorf("tailscale status is not valid json: %w", err)
	}
	if st.BackendState != "Running" || st.Self == nil {
		return nil, fmt.Errorf("tailscale is %s, not running: log in and connect it first", strings.ToLower(st.BackendState))
	}
	var peers []tailPeer
	for _, p := range st.Peer {
		name := strings.TrimSuffix(p.DNSName, ".")
		if p.UserID != st.Self.UserID || name == "" {
			continue
		}
		peers = append(peers, tailPeer{DNSName: name, Online: p.Online})
	}
	sort.Slice(peers, func(i, j int) bool { return peers[i].DNSName < peers[j].DNSName })
	return peers, nil
}

// readStatusJSON runs `tailscale status --json`; a package var so tests feed a fixture.
var readStatusJSON = func(path string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), statusTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, path, "status", "--json").Output()
	if err != nil {
		return nil, fmt.Errorf("tailscale status: %w", err)
	}
	return out, nil
}

// discoverPeers lists the devices on the tailnet logged in as the same person as this machine.
func discoverPeers() ([]tailPeer, error) {
	path, err := findTailscale()
	if err != nil {
		return nil, err
	}
	raw, err := readStatusJSON(path)
	if err != nil {
		return nil, err
	}
	return parsePeers(raw)
}

// resolveMachine finds the peer a machine argument names (short or full name). An unknown name errors, listing the
// names found.
func resolveMachine(machine string) (tailPeer, error) {
	peers, err := discoverPeers()
	if err != nil {
		return tailPeer{}, err
	}
	for _, p := range peers {
		if peerid.MatchMachine(machine, p.DNSName) {
			return p, nil
		}
	}
	names := make([]string, len(peers))
	for i, p := range peers {
		names[i] = p.Machine()
	}
	if len(names) == 0 {
		return tailPeer{}, fmt.Errorf("no machine %q: no other machine is logged in to this tailnet as you", machine)
	}
	return tailPeer{}, fmt.Errorf("no machine %q on your tailnet: found %s", machine, strings.Join(names, ", "))
}
