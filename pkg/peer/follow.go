// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Following one agent's turn while its page is open on another machine: one GET held open, a line with the turn as it
// stands after each change, and an empty line in between as serveLive's. It ends when the page closes.

func serveFollow(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		wrongMethod(w, http.MethodGet)
		return
	}
	tab := r.URL.Query().Get("tab")
	if tab == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab named"))
		return
	}
	if FollowHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	var mu sync.Mutex
	sent := false
	flush := http.NewResponseController(w)
	write := func(line []byte) error {
		mu.Lock()
		defer mu.Unlock()
		if !sent {
			w.Header().Set("Content-Type", "application/x-ndjson")
			w.Header().Set("Cache-Control", "no-store")
			sent = true
		}
		if _, err := w.Write(append(line, '\n')); err != nil {
			return err
		}
		return flush.Flush()
	}
	beaten := make(chan struct{})
	go func() {
		defer close(beaten)
		beat := time.NewTicker(liveBeat)
		defer beat.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-beat.C:
				if write(nil) != nil {
					cancel()
					return
				}
			}
		}
	}()
	tasks := r.URL.Query().Get("tasks") != ""
	err := FollowHook(ctx, tab, func(turn wshrpc.PeerTurn) error {
		if !tasks {
			// a build that does not ask for them would draw one as a reply
			turn.Messages = slices.DeleteFunc(slices.Clone(turn.Messages), func(m wshrpc.SessionPeekMessage) bool {
				return m.Role == agentsessions.RoleTask
			})
		}
		raw, err := json.Marshal(turn)
		if err != nil {
			return err
		}
		return write(raw)
	})
	// the beat writes to w, which is gone once this returns
	cancel()
	<-beaten
	if err != nil && !sent {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
	}
}

// Follow gives emit the turn of an agent on machine as it stands, again after each change, until ctx ends or emit
// fails. A connection that breaks is made again. It returns errNoLive's text for a build that sends no turns.
func Follow(ctx context.Context, machine, tab string, emit func(wshrpc.PeerTurn) error) error {
	retry := liveRetryMin
	for {
		heard, err := followTurnOnce(ctx, machine, tab, emit)
		if ctx.Err() != nil {
			return nil
		}
		var stop *emitFailed
		if errors.Is(err, errNoLive) || errors.Is(err, ErrOff) {
			return err
		} else if errors.As(err, &stop) {
			return stop.err
		}
		if heard {
			retry = liveRetryMin
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(retry):
		}
		if !heard {
			retry = min(retry*2, liveRetryMax)
		}
	}
}

type emitFailed struct{ err error }

func (e *emitFailed) Error() string { return e.err.Error() }

func followTurnOnce(ctx context.Context, machine, tab string, emit func(wshrpc.PeerTurn) error) (heard bool, err error) {
	p, err := target(machine)
	if err != nil {
		return false, err
	}
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	quiet := time.AfterFunc(liveFirst, func() { cancel(errSilent) })
	defer quiet.Stop()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL(p)+PathFollow+"?tasks=1&tab="+url.QueryEscape(tab), nil)
	if err != nil {
		return false, err
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return false, unanswered(&unreachable{machine, liveReason(ctx, err)})
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return false, errNoLive
	default:
		io.Copy(io.Discard, io.LimitReader(resp.Body, maxBody))
		return false, fmt.Errorf("%s answered %s", machine, resp.Status)
	}
	lines := bufio.NewScanner(resp.Body)
	lines.Buffer(make([]byte, 0, 64<<10), maxAnswer)
	for lines.Scan() {
		quiet.Reset(liveQuiet)
		if len(lines.Bytes()) == 0 {
			continue
		}
		var turn wshrpc.PeerTurn
		if err := json.Unmarshal(lines.Bytes(), &turn); err != nil {
			return heard, fmt.Errorf("%s sent a line that is not valid json: %w", machine, err)
		}
		heard = true
		if err := emit(turn); err != nil {
			return heard, &emitFailed{err}
		}
	}
	return heard, lines.Err()
}
