// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"reflect"
	"strings"
	"testing"
)

func TestDiscoverSameLogin(t *testing.T) {
	peers, err := parsePeers([]byte(testStatusJSON))
	if err != nil {
		t.Fatal(err)
	}
	// the same-login desktop and phone stay (the phone though offline); another user's laptop goes; the trailing "." goes
	want := []tailPeer{{DNSName: "desktop-winbox1.tail1.ts.net", Online: true, OS: "windows"}, {DNSName: "iphone.tail1.ts.net", Online: false}}
	if !reflect.DeepEqual(peers, want) {
		t.Errorf("peers %+v, want %+v", peers, want)
	}
	if peers[0].Machine() != "desktop-winbox1" {
		t.Errorf("machine name %q", peers[0].Machine())
	}

	if _, err := parsePeers([]byte(`{"BackendState":"NeedsLogin"}`)); err == nil || !strings.Contains(err.Error(), "needslogin") {
		t.Errorf("a logged-out tailscale: %v", err)
	}
	if _, err := parsePeers([]byte(`nope`)); err == nil {
		t.Error("invalid json was accepted")
	}
}

func TestResolveMachine(t *testing.T) {
	newTestEnv(t)
	for _, name := range []string{"desktop-winbox1", "DESKTOP-WINBOX1", "desktop-winbox1.tail1.ts.net", "desktop-winbox1.tail1.ts.net."} {
		p, err := resolveMachine(name)
		if err != nil || p.Machine() != "desktop-winbox1" {
			t.Errorf("resolve %q: %+v, %v", name, p, err)
		}
	}
	// another user's device is not a candidate, and an unknown name lists what was found
	_, err := resolveMachine("guest-laptop")
	if err == nil || !strings.Contains(err.Error(), "desktop-winbox1") || !strings.Contains(err.Error(), "iphone") || strings.Contains(err.Error(), "found guest") {
		t.Errorf("unknown machine error: %v", err)
	}
	if _, err := resolveMachine(""); err == nil {
		t.Error("an empty machine resolved")
	}
}
