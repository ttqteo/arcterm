// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Following a machine live: this machine holds one GET open to each known peer, which answers a line with its whole
// roster now and after each change (Changed), and an empty line in between so a dead connection is noticed. Nobody asks
// on a timer. The person chose this over a read on demand (2026-12-29), so they need not walk between two machines.
//
// A peer whose build has no live path answers 404: it is left to the reads on demand and tried again after liveOldRetry.

// Package vars so tests run in milliseconds.
var (
	// liveBeat is how often the serving side sends an empty line when nothing changed. It also reads its roster then, for
	// a change no event told of.
	liveBeat = 20 * time.Second
	// liveQuiet is how long the following side waits for a line before it drops the connection: a machine that slept, or
	// this one waking, leaves a connection open that says nothing.
	liveQuiet = 50 * time.Second
	// liveFirst is how long it waits for the first line: a machine that is there answers in about a second.
	liveFirst = 15 * time.Second
	// liveSettle gathers the events of one change into one line.
	liveSettle   = 500 * time.Millisecond
	liveRetryMin = 2 * time.Second
	liveRetryMax = time.Minute
	liveOldRetry = 10 * time.Minute
)

var errNoLive = errors.New("this machine's build does not send its agents live")

// errSilent ends a live request no line came on in time.
var errSilent = errors.New("no answer")

func liveReason(ctx context.Context, err error) string {
	if errors.Is(context.Cause(ctx), errSilent) {
		return errSilent.Error()
	}
	return transportReason(ctx, err, liveFirst)
}

// watchers are the live requests being served, each with a one-slot wake.
var watchers = struct {
	sync.Mutex
	m map[chan struct{}]bool
}{m: map[chan struct{}]bool{}}

// Changed says something the roster is made of may have changed. It only wakes whoever is following, so it is cheap to
// call often, and does nothing while no peer follows this machine.
func Changed() {
	watchers.Lock()
	defer watchers.Unlock()
	for ch := range watchers.m {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

func serveLive(w http.ResponseWriter, r *http.Request, machine string) {
	if r.Method != http.MethodGet {
		wrongMethod(w, http.MethodGet)
		return
	}
	if ListHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	ctx := r.Context()
	wake := make(chan struct{}, 1)
	watchers.Lock()
	watchers.m[wake] = true
	watchers.Unlock()
	defer func() {
		watchers.Lock()
		delete(watchers.m, wake)
		watchers.Unlock()
	}()

	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	flush := http.NewResponseController(w)
	beat := time.NewTicker(liveBeat)
	defer beat.Stop()
	var last []byte
	for {
		agents, err := ListHook(ctx)
		if err != nil && last == nil {
			writeJSON(w, http.StatusInternalServerError, errBody(err.Error()))
			return
		}
		line := []byte{}
		if err == nil {
			raw, merr := json.Marshal(ListResponse{Machine: machine, Agents: agents})
			if merr != nil {
				return
			}
			if !bytes.Equal(raw, last) {
				line, last = raw, raw
			}
		}
		if _, err := w.Write(append(slices.Clone(line), '\n')); err != nil {
			return
		}
		if err := flush.Flush(); err != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-beat.C:
			continue
		case <-wake:
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(liveSettle):
		}
		// what came while it settled is in the read that follows
		select {
		case <-wake:
		default:
		}
	}
}

// liveState is the machines being followed: a cancel for each, and what each last said.
type liveState struct {
	mu   sync.Mutex
	stop map[string]context.CancelFunc
	last map[string]wshrpc.PeerAgents
	// missed is the followed machines a read got no answer from: the next line says the roster again (sayAgain)
	missed map[string]bool
	done   sync.WaitGroup // the follows still running
}

// syncLive follows every known machine while the peer port is on, and none while it is off.
func (s *portState) syncLive() {
	if LiveHook == nil {
		return
	}
	var want []string
	if s.isOn() {
		want = s.knownMachines()
	}
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	if s.live.stop == nil {
		s.live.stop, s.live.last = map[string]context.CancelFunc{}, map[string]wshrpc.PeerAgents{}
		s.live.missed = map[string]bool{}
	}
	for m, stop := range s.live.stop {
		if !slices.Contains(want, m) {
			stop()
			delete(s.live.stop, m)
			delete(s.live.last, m)
			delete(s.live.missed, m)
		}
	}
	for _, m := range want {
		if s.live.stop[m] != nil {
			continue
		}
		ctx, cancel := context.WithCancel(context.Background())
		s.live.stop[m] = cancel
		s.live.done.Add(1)
		go func() {
			defer s.live.done.Done()
			defer func() {
				panichandler.PanicHandler("peer.follow", recover())
			}()
			s.follow(ctx, m)
		}()
	}
}

// follow keeps machine's live request open until ctx ends. A connection that breaks is made again at once; only one that
// cannot be made says the machine is out of reach, so a blip shows nothing.
func (s *portState) follow(ctx context.Context, machine string) {
	retry := liveRetryMin
	for ctx.Err() == nil {
		heard, err := s.followOnce(ctx, machine)
		if ctx.Err() != nil {
			return
		}
		wait := retry
		switch {
		case errors.Is(err, errNoLive):
			// the reads on demand serve this one
			s.forgetLive(machine)
			wait = liveOldRetry
		case heard:
			retry = liveRetryMin
			wait = retry
		default:
			unanswered(err)
			s.noteLive(ctx, wshrpc.PeerAgents{Machine: machine, Agents: []wshrpc.AgentInfo{}, Err: err.Error()})
			retry = min(retry*2, liveRetryMax)
		}
		select {
		case <-ctx.Done():
		case <-time.After(wait):
		}
	}
}

// followOnce holds one live request; heard says the machine sent its roster on it.
func (s *portState) followOnce(ctx context.Context, machine string) (heard bool, err error) {
	p, err := resolveMachine(machine)
	if err != nil {
		return false, err
	}
	if !p.Online {
		return false, &unreachable{machine, "offline in tailscale"}
	}
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	// every line, an empty one too, puts this off
	quiet := time.AfterFunc(liveFirst, func() { cancel(errSilent) })
	defer quiet.Stop()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL(p)+PathLive, nil)
	if err != nil {
		return false, err
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return false, &unreachable{machine, liveReason(ctx, err)}
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return false, errNoLive
	default:
		return false, fmt.Errorf("%s answered %s", machine, resp.Status)
	}
	lines := bufio.NewScanner(resp.Body)
	lines.Buffer(make([]byte, 0, 64<<10), maxAnswer)
	for lines.Scan() {
		quiet.Reset(liveQuiet)
		if len(lines.Bytes()) == 0 {
			s.sayAgain(ctx, machine)
			continue
		}
		var list ListResponse
		if err := json.Unmarshal(lines.Bytes(), &list); err != nil {
			return heard, fmt.Errorf("%s sent a line that is not valid json: %w", machine, err)
		}
		if list.Agents == nil {
			list.Agents = []wshrpc.AgentInfo{}
		}
		for i := range list.Agents {
			list.Agents[i].Machine = machine
		}
		heard = true
		s.noteLive(ctx, wshrpc.PeerAgents{Machine: machine, Agents: list.Agents, Live: true})
	}
	if err := lines.Err(); err != nil {
		return heard, &unreachable{machine, liveReason(ctx, err)}
	}
	return heard, &unreachable{machine, "it closed the connection"}
}

// noteLive keeps what a machine last said and tells LiveHook, unless the follow it came from ended or it says the same
// failure again.
func (s *portState) noteLive(ctx context.Context, p wshrpc.PeerAgents) {
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	if ctx.Err() != nil {
		return
	}
	if prev, ok := s.live.last[p.Machine]; ok && p.Err != "" && prev.Err == p.Err {
		return
	}
	s.live.last[p.Machine] = p
	if p.Live {
		delete(s.live.missed, p.Machine)
	}
	LiveHook(p)
}

// noteMissed remembers that a read of a followed machine got no answer. A path that stalls for less than liveQuiet
// leaves the live request up, and with no agent changed nothing would tell the page that shows the failure to read again.
func (s *portState) noteMissed(machine string) {
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	if s.live.stop[machine] != nil {
		s.live.missed[machine] = true
	}
}

// sayAgain tells LiveHook what machine last said once more, when a read of it got no answer since: it is heard from
// again. Once for each failed read, so a page whose read fails again is told on the next line.
func (s *portState) sayAgain(ctx context.Context, machine string) {
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	p, ok := s.live.last[machine]
	if ctx.Err() != nil || !s.live.missed[machine] || !ok || !p.Live {
		return
	}
	delete(s.live.missed, machine)
	LiveHook(p)
}

func (s *portState) forgetLive(machine string) {
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	delete(s.live.last, machine)
}

// Live is what each followed machine last said, sorted by name. A machine whose build cannot be followed is left out.
func Live() []wshrpc.PeerAgents {
	cur.live.mu.Lock()
	defer cur.live.mu.Unlock()
	out := make([]wshrpc.PeerAgents, 0, len(cur.live.last))
	for _, p := range cur.live.last {
		out = append(out, p)
	}
	slices.SortFunc(out, func(a, b wshrpc.PeerAgents) int {
		if a.Machine < b.Machine {
			return -1
		}
		return 1
	})
	return out
}
