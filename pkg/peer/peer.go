// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/peerid"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	peerFileName = "peer.json"
	// On waits this long for serve to come up or fail before it reports "starting".
	settleTimeout = 15 * time.Second
)

// serveTunnel is the part of a remotemode.Tunnel the peer port uses.
type serveTunnel interface{ Stop() }

// Package vars so tests fake tailscale and the data dir, as remotemode does.
var (
	findTailscale = remotemode.FindTailscale
	readSelf      = remotemode.ReadTailscaleSelf
	startServe    = func(path string, httpsPort, port int, onState func(state, lastErr string)) (serveTunnel, error) {
		t, err := remotemode.StartServeHTTPS(path, httpsPort, port, onState)
		if err != nil {
			return nil, err
		}
		return t, nil
	}
	dataDir = wavebase.GetWaveDataDir
)

// peerFile is peer.json: whether the peer port is on, and the machines that once answered on it. It holds no secret.
type peerFile struct {
	On    bool     `json:"on"`
	Known []string `json:"known,omitempty"`
}

// portState is everything the peer port holds. mu guards the fields below it; serveMu guards the serve state alone,
// because a tunnel reports it from its own goroutine, and from inside startServe while mu is held.
type portState struct {
	mu      sync.Mutex
	file    peerFile
	loaded  bool
	running bool
	machine string
	srv     *http.Server
	tunnel  serveTunnel
	// startErr is why the last start (Restore, or On) failed, shown by Status
	startErr string

	serveMu  sync.Mutex
	serve    string
	lastErr  string
	settled  chan struct{}
	settledB bool

	// the last tailnet peer list (discoverPeers), so a call to one named machine does not run `tailscale status`
	// each time; resolveMachine reads it fresh when it misses, and a call that gets no answer drops it
	live liveState

	peersMu sync.Mutex
	peers   []tailPeer
	peersAt time.Time
	// systems is each machine's OS (a runtime.GOOS value) as tailscale last said it, and lookedAt when PhoneMachines
	// last looked for one it lacked; both under peersMu
	systems  map[string]string
	lookedAt time.Time
}

var cur = &portState{}

func peerFilePath() string { return filepath.Join(dataDir(), peerFileName) }

// loadLocked reads peer.json once. A missing file is the default (off); an unreadable one is logged and treated as off.
func (s *portState) loadLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	raw, err := os.ReadFile(peerFilePath())
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("peer: reading %s: %v", peerFilePath(), err)
		}
		return
	}
	if err := json.Unmarshal(raw, &s.file); err != nil {
		log.Printf("peer: %s is not valid json, treating the peer port as off: %v", peerFilePath(), err)
		s.file = peerFile{}
	}
}

func (s *portState) saveLocked() error {
	raw, err := json.Marshal(s.file)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dataDir(), 0o755); err != nil {
		return err
	}
	return fileutil.AtomicWriteFile(peerFilePath(), raw, 0o644)
}

// noteKnown remembers a machine that answered on the peer port.
func (s *portState) noteKnown(machine string) {
	if s.addKnown(machine) {
		s.syncLive()
	}
}

// addKnown saves a machine's name and reports whether it was new.
func (s *portState) addKnown(machine string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	if slices.Contains(s.file.Known, machine) {
		return false
	}
	s.file.Known = append(s.file.Known, machine)
	slices.Sort(s.file.Known)
	if err := s.saveLocked(); err != nil {
		log.Printf("peer: saving %s: %v", peerFilePath(), err)
	}
	return true
}

func (s *portState) isKnown(machine string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	return slices.Contains(s.file.Known, machine)
}

func (s *portState) knownMachines() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	return slices.Clone(s.file.Known)
}

func (s *portState) isOn() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.running
}

// onServeState is the tunnel's callback. It takes serveMu only, never mu: Stop and the first launch call it while On
// and Off hold mu.
func (s *portState) onServeState(state, lastErr string) {
	s.serveMu.Lock()
	defer s.serveMu.Unlock()
	s.serve, s.lastErr = state, lastErr
	if (state == remotemode.TunnelUp || state == remotemode.TunnelDown) && !s.settledB {
		s.settledB = true
		close(s.settled)
	}
}

// start opens the listener and the serve. persist saves the on flag (On does, Restore finds it already saved).
func (s *portState) start(persist bool) error {
	if err := s.startPort(persist); err != nil {
		return err
	}
	s.syncLive()
	return nil
}

func (s *portState) startPort(persist bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	if s.running {
		return nil
	}
	err := s.startLocked()
	s.startErr = ""
	if err != nil {
		s.startErr = err.Error()
		return err
	}
	if persist && !s.file.On {
		s.file.On = true
		if err := s.saveLocked(); err != nil {
			log.Printf("peer: saving %s: %v", peerFilePath(), err)
		}
	}
	return nil
}

func (s *portState) startLocked() error {
	path, err := findTailscale()
	if err != nil {
		return err
	}
	self, err := readSelf(path)
	if err != nil {
		return err
	}
	machine := peerid.MachineName(self.Hostname)
	if self.Login == "" {
		return fmt.Errorf("tailscale does not say which login %s belongs to: log in again", machine)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("opening the peer listener: %w", err)
	}
	srv := &http.Server{Handler: Handler(self.Login, machine)}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Printf("peer: listener ended: %v", err)
		}
	}()

	s.serveMu.Lock()
	s.serve, s.lastErr = remotemode.TunnelStarting, ""
	s.settled, s.settledB = make(chan struct{}), false
	s.serveMu.Unlock()

	tunnel, err := startServe(path, TailnetPort, ln.Addr().(*net.TCPAddr).Port, s.onServeState)
	if err != nil {
		srv.Close()
		return err
	}
	s.running, s.machine, s.srv, s.tunnel = true, machine, srv, tunnel
	return nil
}

// Restore turns the peer port on again at launch when peer.json says it was on. It returns nothing: a failure shows in
// Status. It does not wait for serve to come up, so it is cheap to call at start.
func Restore() {
	cur.mu.Lock()
	cur.loadLocked()
	on := cur.file.On
	cur.mu.Unlock()
	if !on {
		return
	}
	if err := cur.start(false); err != nil {
		log.Printf("peer: could not turn the peer port back on: %v", err)
	}
}

// On turns the peer port on, saves that to peer.json and returns the status once serve is up or down, or after 15
// seconds (the status then says starting). Turning it on twice is a no-op.
func On() (*wshrpc.PeerStatusData, error) {
	if err := cur.start(true); err != nil {
		return Status(), err
	}
	cur.serveMu.Lock()
	settled := cur.settled
	cur.serveMu.Unlock()
	select {
	case <-settled:
	case <-time.After(settleTimeout):
	}
	return Status(), nil
}

// Off stops serve and the listener, saves that and returns the status.
func Off() (*wshrpc.PeerStatusData, error) {
	cur.mu.Lock()
	cur.loadLocked()
	if cur.running {
		cur.tunnel.Stop()
		cur.srv.Close()
		cur.running, cur.tunnel, cur.srv = false, nil, nil
	}
	cur.startErr = ""
	var saveErr error
	if cur.file.On {
		cur.file.On = false
		saveErr = cur.saveLocked()
	}
	cur.mu.Unlock()
	cur.syncLive()
	cur.serveMu.Lock()
	cur.serve, cur.lastErr = remotemode.TunnelOff, ""
	cur.serveMu.Unlock()
	if saveErr != nil {
		return Status(), fmt.Errorf("the peer port is off, but saving that failed: %w", saveErr)
	}
	return Status(), nil
}

// Status is the peer port's state now. After a start that failed (a Restore at launch, say) it says on, with the
// reason, so the failure is seen.
func Status() *wshrpc.PeerStatusData {
	cur.mu.Lock()
	cur.loadLocked()
	st := &wshrpc.PeerStatusData{On: cur.running, Machine: cur.machine, Known: slices.Clone(cur.file.Known)}
	startErr, wanted := cur.startErr, cur.file.On
	cur.mu.Unlock()
	cur.serveMu.Lock()
	st.Serve, st.LastErr = cur.serve, cur.lastErr
	cur.serveMu.Unlock()
	switch {
	case !st.On && wanted && startErr != "":
		st.On, st.Serve, st.LastErr = true, remotemode.TunnelDown, startErr
	case !st.On:
		st.Serve, st.LastErr = remotemode.TunnelOff, ""
	}
	return st
}

// SelfMachine is this machine's name as peers see it (MachineName of its tailnet DNS name), or an error when
// tailscale does not say.
func SelfMachine() (string, error) {
	cur.mu.Lock()
	if cur.running {
		defer cur.mu.Unlock()
		return cur.machine, nil
	}
	cur.mu.Unlock()
	path, err := findTailscale()
	if err != nil {
		return "", err
	}
	self, err := readSelf(path)
	if err != nil {
		return "", err
	}
	return peerid.MachineName(self.Hostname), nil
}
