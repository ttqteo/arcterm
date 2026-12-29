// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"runtime"
	"time"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

// The phone page of this machine shows the agents of the others too (pkg/remotemode/machines.go): PhoneMachines names
// them, and ServePhone passes what the phone asks of one on to its peer port, where Handler serves
// remotemode.MachineAPI.

const (
	phoneDialTimeout = 5 * time.Second
	// a wake, a send or a new agent answers only once it is done, at most 90 seconds later
	phoneAnswerTimeout = 100 * time.Second
	// the list is asked for every 10 seconds, so a machine that does not answer it is told apart soon
	phoneListTimeout = 8 * time.Second
	phoneListPath    = "waiting"
)

// phoneTransport gives up on a machine that is asleep sooner than the default one does.
var phoneTransport = func() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.DialContext = (&net.Dialer{Timeout: phoneDialTimeout, KeepAlive: 30 * time.Second}).DialContext
	t.TLSHandshakeTimeout = phoneDialTimeout
	t.ResponseHeaderTimeout = phoneAnswerTimeout
	return t
}()

// phoneHeaders are the request's headers that go along. The phone's own login (a Cloudflare token, its tailnet login) is
// for this machine alone; the other one is told who asks by its own tailscale serve.
var phoneHeaders = []string{"Accept", "Content-Type", "Last-Event-ID"}

// errOldPhone is a machine whose arcterm has no phone API to ask.
var errOldPhone = errors.New("it runs an older arcterm: update it there")

// PhoneMachines is remotemode.MachinesHook: the machines that have answered on the peer port, none while this one's is
// off. It asks tailscale nothing itself; a system not known yet is looked up behind it.
func PhoneMachines() remotemode.MachineList {
	if !cur.isOn() {
		return remotemode.MachineList{}
	}
	names := cur.knownMachines()
	cur.mu.Lock()
	list := remotemode.MachineList{Self: remotemode.Machine{Name: cur.machine, OS: runtime.GOOS}}
	cur.mu.Unlock()
	cur.peersMu.Lock()
	unknown := false
	for _, name := range names {
		os := cur.systems[name]
		unknown = unknown || os == ""
		list.Others = append(list.Others, remotemode.Machine{Name: name, OS: os})
	}
	look := unknown && time.Since(cur.lookedAt) >= peersTTL
	if look {
		cur.lookedAt = time.Now()
	}
	cur.peersMu.Unlock()
	if look {
		go discoverPeers()
	}
	return list
}

// ServePhone is remotemode.MachineProxyHook: it answers r with what machine's phone API answers for path. A machine
// that gives no answer is a 502 with "unreachable" when it is asleep, off or closed, else with why.
func ServePhone(w http.ResponseWriter, r *http.Request, machine, path string) {
	p, err := target(machine)
	if err == nil && !p.Online {
		err = &unreachable{p.Machine(), "offline in tailscale"}
	}
	if err != nil {
		phoneFailed(w, err)
		return
	}
	base, err := url.Parse(baseURL(p) + PathPhone)
	if err != nil {
		phoneFailed(w, err)
		return
	}
	if path == phoneListPath {
		ctx, cancel := context.WithTimeout(r.Context(), phoneListTimeout)
		defer cancel()
		r = r.WithContext(ctx)
	}
	proxy := httputil.ReverseProxy{
		Transport: phoneTransport,
		Rewrite: func(pr *httputil.ProxyRequest) {
			out := pr.Out
			out.URL.Scheme, out.URL.Host, out.Host = base.Scheme, base.Host, base.Host
			out.URL.Path, out.URL.RawPath = base.Path+"api/"+path, ""
			out.Header = http.Header{}
			for _, key := range phoneHeaders {
				if v := pr.In.Header.Get(key); v != "" {
					out.Header.Set(key, v)
				}
			}
			if out.Method == http.MethodPost {
				out.Header.Set("Origin", remotemode.MachineOrigin)
			}
		},
		ModifyResponse: func(resp *http.Response) error {
			if resp.StatusCode == http.StatusNotFound {
				return errOldPhone
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			if !errors.Is(err, errOldPhone) {
				err = &unreachable{p.Machine(), err.Error()}
				// a connection to a machine that slept is dead without saying so: the next ask makes its own
				phoneTransport.CloseIdleConnections()
			}
			phoneFailed(w, err)
		},
	}
	proxy.ServeHTTP(w, r)
}

func phoneFailed(w http.ResponseWriter, err error) {
	body := map[string]string{"error": "failed", "reason": err.Error()}
	if u := (*unreachable)(nil); errors.As(unanswered(err), &u) {
		body["error"] = "unreachable"
	}
	writeJSON(w, http.StatusBadGateway, body)
}

// systemOf is a tailscale status OS as runtime.GOOS says it.
func systemOf(os string) string {
	if os == "macOS" {
		return "darwin"
	}
	return os
}
