// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"cmp"
	"context"
	"net/http"
)

// The person's other machines on the phone page. The page's own machine forwards what the phone asks of another one to
// that machine's arcterm, which answers with the same API the page has here (MachineAPI): so a chat, its files and the
// History of an agent over there are the ones it has on its own page.

// Machine is one of the person's computers: Name is its tailnet name, OS a runtime.GOOS value, "" while not known.
type Machine struct {
	Name string `json:"name"`
	OS   string `json:"os,omitempty"`
}

// MachineList is the machine the page runs on and the others it can ask.
type MachineList struct {
	Self   Machine   `json:"self"`
	Others []Machine `json:"others"`
}

// The hooks below are set from pkg/peer, which knows the tailnet's machines and imports this package.
var (
	// MachinesHook must answer at once: the phone asks every 10 seconds.
	MachinesHook func() MachineList
	// MachineProxyHook serves r from the API of another machine, path being what follows "/api/" there.
	MachineProxyHook func(w http.ResponseWriter, r *http.Request, machine, path string)
)

// MachineOrigin is the Origin of a POST one machine forwards to another. No web page can send it, so a page open in the
// person's browser cannot post to a machine's peer port with their login.
const MachineOrigin = "arcterm:peer"

// machinePrefix is where the page finds the API of another machine: machinePrefix + "<machine>/<path after /api/>".
const machinePrefix = "/api/m/"

func remoteMachines() *MachineList {
	if MachinesHook == nil {
		return nil
	}
	if list := MachinesHook(); len(list.Others) > 0 {
		return &list
	}
	return nil
}

func remoteMachineProxy(w http.ResponseWriter, r *http.Request, machine, path string) {
	if MachineProxyHook == nil {
		handlerUnsupportedResult(w)
		return
	}
	MachineProxyHook(w, r, machine, path)
}

// MachineAPI is what another machine's phone page is served here: the agents, their chats and files, and the past
// conversations. The page itself, its pushes, turning remote mode off and the computer's own controls are not in it, and
// neither is a third machine. It runs whether remote mode is on here or not; the caller has checked who is asking.
func MachineAPI() http.Handler {
	return NewMachineHandler(remoteAgentDeps(context.Background()))
}

// NewMachineHandler is MachineAPI over d, for a preview and tests with fakes.
func NewMachineHandler(d Deps) http.Handler {
	d.Origin = cmp.Or(d.Origin, MachineOrigin)
	mux := http.NewServeMux()
	d.agentRoutes(mux)
	return mux
}

// machineRoutes adds the way to the other machines: a POST passes the page's own checks here first.
func (d Deps) machineRoutes(mux *http.ServeMux) {
	forward := func(w http.ResponseWriter, r *http.Request) {
		if d.Machine == nil {
			handlerUnsupportedResult(w)
			return
		}
		d.Machine(w, r, r.PathValue("machine"), r.PathValue("path"))
	}
	mux.HandleFunc("GET "+machinePrefix+"{machine}/{path...}", forward)
	mux.Handle("POST "+machinePrefix+"{machine}/{path...}", d.handlerPost(forward))
}
