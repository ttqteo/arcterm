// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/peerid"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

const statusTimeout = 10 * time.Second

// tailPeer is a device on the tailnet under this machine's own login.
type tailPeer struct {
	DNSName string // without the trailing "." tailscale puts on it
	Online  bool
	OS      string // a runtime.GOOS value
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
		OS      string `json:"OS"`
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
		peers = append(peers, tailPeer{DNSName: name, Online: p.Online, OS: systemOf(p.OS)})
	}
	sort.Slice(peers, func(i, j int) bool { return peers[i].DNSName < peers[j].DNSName })
	return peers, nil
}

// readStatusJSON runs `tailscale status --json`; a package var so tests feed a fixture.
var readStatusJSON = func(path string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), statusTimeout)
	defer cancel()
	return remotemode.TailscaleStatus(ctx, path)
}

// peersTTL is how long resolveMachine trusts the last peer list: a device's name and address do not move, and a peer
// that went offline meanwhile fails its call, which drops the list.
const peersTTL = 5 * time.Minute

// discoverPeers lists the devices on the tailnet logged in as the same person as this machine, and keeps the list
// for resolveMachine.
func discoverPeers() ([]tailPeer, error) {
	path, err := findTailscale()
	if err != nil {
		return nil, err
	}
	raw, err := readStatusJSON(path)
	if err != nil {
		return nil, err
	}
	peers, err := parsePeers(raw)
	if err != nil {
		return nil, err
	}
	cur.peersMu.Lock()
	cur.peers, cur.peersAt = peers, time.Now()
	if cur.systems == nil {
		cur.systems = map[string]string{}
	}
	for _, p := range peers {
		cur.systems[p.Machine()] = p.OS
	}
	cur.peersMu.Unlock()
	return peers, nil
}

// cachedPeer is the online peer the last list names machine by, while that list is fresh.
func cachedPeer(machine string) (tailPeer, bool) {
	cur.peersMu.Lock()
	defer cur.peersMu.Unlock()
	if cur.peers == nil || time.Since(cur.peersAt) >= peersTTL {
		return tailPeer{}, false
	}
	for _, p := range cur.peers {
		if p.Online && peerid.MatchMachine(machine, p.DNSName) {
			return p, true
		}
	}
	return tailPeer{}, false
}

// forgetPeers drops the kept list, so the next call reads tailscale again: a call got no answer.
func forgetPeers() {
	cur.peersMu.Lock()
	cur.peers = nil
	cur.peersMu.Unlock()
}

// resolveMachine finds the peer a machine argument names (short or full name), from the kept list when it names it
// online, else from a fresh `tailscale status`. An unknown name errors, listing the names found.
func resolveMachine(machine string) (tailPeer, error) {
	if p, ok := cachedPeer(machine); ok {
		return p, nil
	}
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
