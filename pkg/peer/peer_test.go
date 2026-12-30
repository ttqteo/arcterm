// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

const (
	testOwner = "me@example.com"
	// Self is "mac" (UserID 42). desktop-winbox1 and the phone are the same login; "guest-laptop" is another user's.
	testStatusJSON = `{"BackendState":"Running","Self":{"DNSName":"Mac.tail1.ts.net.","UserID":42},
		"User":{"42":{"LoginName":"me@example.com"},"7":{"LoginName":"other@example.com"}},
		"Peer":{
			"nodekey:aaa":{"DNSName":"desktop-winbox1.tail1.ts.net.","OS":"windows","Online":true,"UserID":42},
			"nodekey:bbb":{"DNSName":"iphone.tail1.ts.net.","Online":false,"UserID":42},
			"nodekey:ccc":{"DNSName":"guest-laptop.tail1.ts.net.","Online":true,"UserID":7}}}`
)

// fakeTunnel records the serve a test asked for.
type fakeTunnel struct {
	httpsPort, port int
	stopped         bool
	onState         func(state, lastErr string)
}

func (f *fakeTunnel) Stop() {
	f.stopped = true
	f.onState(remotemode.TunnelOff, "")
}

type testEnv struct {
	dir     string
	tunnels []*fakeTunnel
	// serveErr, when set, is what the first serve launch fails with
	serveErr error
	// serveState is where the fake serve settles: "up" by default
	serveState string
	serveLast  string
	// urls maps a machine to the base URL its fake peer port answers on
	urls map[string]string
}

// newTestEnv fakes tailscale, serve and the data dir, and resets the peer port state; it undoes all of it at cleanup.
func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	env := &testEnv{dir: t.TempDir(), serveState: remotemode.TunnelUp, urls: map[string]string{}}
	prevFind, prevSelf, prevServe, prevDir := findTailscale, readSelf, startServe, dataDir
	prevStatus, prevBase, prevCur := readStatusJSON, baseURL, cur
	prevList, prevRead, prevSend := listTimeout, readTimeout, sendTimeout
	findTailscale = func() (string, error) { return "tailscale", nil }
	readSelf = func(string) (remotemode.TailscaleSelf, error) {
		return remotemode.TailscaleSelf{Hostname: "mac.tail1.ts.net", Login: testOwner}, nil
	}
	startServe = func(path string, httpsPort, port int, onState func(state, lastErr string)) (serveTunnel, error) {
		if env.serveErr != nil {
			return nil, env.serveErr
		}
		tun := &fakeTunnel{httpsPort: httpsPort, port: port, onState: onState}
		env.tunnels = append(env.tunnels, tun)
		onState(remotemode.TunnelStarting, "")
		onState(env.serveState, env.serveLast)
		return tun, nil
	}
	dataDir = func() string { return env.dir }
	readStatusJSON = func(string) ([]byte, error) { return []byte(testStatusJSON), nil }
	baseURL = func(p tailPeer) string { return env.urls[p.Machine()] }
	cur = &portState{}
	t.Cleanup(func() {
		Off()
		findTailscale, readSelf, startServe, dataDir = prevFind, prevSelf, prevServe, prevDir
		readStatusJSON, baseURL, cur = prevStatus, prevBase, prevCur
		listTimeout, readTimeout, sendTimeout = prevList, prevRead, prevSend
	})
	return env
}

func (e *testEnv) writeFile(t *testing.T, f peerFile) {
	t.Helper()
	raw, _ := json.Marshal(f)
	if err := os.WriteFile(filepath.Join(e.dir, peerFileName), raw, 0o644); err != nil {
		t.Fatal(err)
	}
}

func (e *testEnv) readFile(t *testing.T) peerFile {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(e.dir, peerFileName))
	if err != nil {
		t.Fatal(err)
	}
	var f peerFile
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

func listening(port int) bool {
	c, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		return false
	}
	c.Close()
	return true
}

func TestOnOffPersist(t *testing.T) {
	env := newTestEnv(t)
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})

	// the file says off: Restore leaves the port off
	Restore()
	if len(env.tunnels) != 0 || Status().On {
		t.Fatalf("Restore with no peer.json started %d serves, status %+v", len(env.tunnels), Status())
	}

	st, err := On()
	if err != nil {
		t.Fatal(err)
	}
	if !st.On || st.Serve != remotemode.TunnelUp || st.Machine != "mac" {
		t.Errorf("status after On: %+v", st)
	}
	if len(env.tunnels) != 1 || env.tunnels[0].httpsPort != TailnetPort {
		t.Fatalf("serve launches: %+v", env.tunnels)
	}
	port := env.tunnels[0].port
	if !listening(port) {
		t.Errorf("nothing listens on the local port %d serve was pointed at", port)
	}
	if !env.readFile(t).On {
		t.Error("peer.json does not say on after On")
	}

	// turning it on twice is a no-op
	if _, err := On(); err != nil || len(env.tunnels) != 1 {
		t.Errorf("second On: err %v, %d serves", err, len(env.tunnels))
	}

	st, err = Off()
	if err != nil {
		t.Fatal(err)
	}
	if st.On || st.Serve != remotemode.TunnelOff {
		t.Errorf("status after Off: %+v", st)
	}
	if !env.tunnels[0].stopped || listening(port) {
		t.Errorf("Off left serve stopped=%v, listener up=%v", env.tunnels[0].stopped, listening(port))
	}
	if f := env.readFile(t); f.On || len(f.Known) != 1 {
		t.Errorf("peer.json after Off: %+v (known must survive)", f)
	}

	// a relaunch: the file says off, Restore stays off; says on, Restore starts
	cur = &portState{}
	Restore()
	if len(env.tunnels) != 1 {
		t.Errorf("Restore of an off file started a serve")
	}
	env.writeFile(t, peerFile{On: true})
	cur = &portState{}
	Restore()
	if len(env.tunnels) != 2 || !Status().On {
		t.Errorf("Restore of an on file: %d serves, status %+v", len(env.tunnels), Status())
	}
}

func TestOnServeDown(t *testing.T) {
	env := newTestEnv(t)
	env.serveState, env.serveLast = remotemode.TunnelDown, "access denied"
	st, err := On()
	if err != nil {
		t.Fatal(err)
	}
	if !st.On || st.Serve != remotemode.TunnelDown || st.LastErr != "access denied" {
		t.Errorf("serve's own last line must show: %+v", st)
	}
}

func TestOnStartFails(t *testing.T) {
	env := newTestEnv(t)
	env.serveErr = errors.New("starting tailscale serve: not found")
	if _, err := On(); err == nil {
		t.Fatal("On hid a serve that would not start")
	}
	if st := Status(); st.On {
		t.Errorf("status after a failed On: %+v", st)
	}
	if _, err := os.Stat(filepath.Join(env.dir, peerFileName)); err == nil && env.readFile(t).On {
		t.Error("a failed On saved on")
	}
	// the failed listener is closed: serve got a port, and a retry works once serve starts
	env.serveErr = nil
	if st, err := On(); err != nil || !st.On {
		t.Errorf("retry: %+v, %v", st, err)
	}
}

func TestRestoreFailureShowsInStatus(t *testing.T) {
	env := newTestEnv(t)
	env.writeFile(t, peerFile{On: true})
	env.serveErr = errors.New("starting tailscale serve: not found")
	Restore()
	st := Status()
	if !st.On || st.Serve != remotemode.TunnelDown || st.LastErr == "" {
		t.Errorf("a Restore that failed must show in Status: %+v", st)
	}
}
