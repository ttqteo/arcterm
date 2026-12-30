// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

// The machines fixture: this computer, a Mac, is the input fixture, and the other one, winbox, is main. The first ask
// for winbox's list finds nobody there, as if it were asleep, so the page's Try again can be pressed. What reaches winbox
// is recorded as "winbox:<what>".

const (
	fixtureMachines = "machines"
	otherMachine    = "winbox"
	otherDownAsks   = 1
	machineListPath = "waiting"
)

func newMachinesPreview(now time.Time, out io.Writer) (*preview, error) {
	p, err := newPreview(fixtureInput, now, out)
	if err != nil {
		return nil, err
	}
	other, err := newPreview(fixtureMain, now, out)
	if err != nil {
		return nil, err
	}
	other.on = otherMachine + ":"
	d := other.deps()
	d.PCLock, d.PCVolume, d.PCLocked = nil, nil, nil
	p.other, p.otherDown = remotemode.NewMachineHandler(d), otherDownAsks
	return p, nil
}

func (p *preview) machines() *remotemode.MachineList {
	if p.other == nil {
		return nil
	}
	return &remotemode.MachineList{
		Self:   remotemode.Machine{Name: "mbp", OS: "darwin"},
		Others: []remotemode.Machine{{Name: otherMachine, OS: "windows"}},
	}
}

// machine is the way to the other computer, as peer.ServePhone is.
func (p *preview) machine(w http.ResponseWriter, r *http.Request, name, path string) {
	if p.other == nil || name != otherMachine || (path == machineListPath && p.otherAsleep()) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		json.NewEncoder(w).Encode(map[string]string{"error": "unreachable", "reason": name + " could not be reached"})
		return
	}
	r = r.Clone(r.Context())
	r.URL.Path, r.URL.RawPath = "/api/"+path, ""
	r.Header.Set("Origin", remotemode.MachineOrigin)
	p.other.ServeHTTP(w, r)
}

func (p *preview) otherAsleep() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.otherDown--
	return p.otherDown >= 0
}
