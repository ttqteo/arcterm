// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func useFollowHook(t *testing.T, hook func(context.Context, string, func(wshrpc.PeerTurn) error) error) {
	t.Helper()
	prev := FollowHook
	FollowHook = hook
	t.Cleanup(func() { FollowHook = prev })
}

func TestFollowTurn(t *testing.T) {
	env, _ := followEnv(t)
	defer stopFollowing()
	serverTestHooks(t)
	var calls atomic.Int32
	ended := make(chan struct{}, 8)
	useFollowHook(t, func(ctx context.Context, tab string, send func(wshrpc.PeerTurn) error) error {
		defer func() { ended <- struct{}{} }()
		if tab != "2e6f935f" {
			return errors.New("no such agent")
		}
		if calls.Add(1) == 1 {
			// the first connection breaks after one line
			return send(wshrpc.PeerTurn{Live: "one"})
		}
		if err := send(wshrpc.PeerTurn{Live: "two"}); err != nil {
			return err
		}
		<-ctx.Done()
		return nil
	})
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	got := make(chan string, 8)
	done := make(chan error, 1)
	go func() {
		done <- Follow(ctx, "desktop-winbox1", "2e6f935f", func(turn wshrpc.PeerTurn) error { got <- turn.Live; return nil })
	}()
	for _, want := range []string{"one", "two"} {
		select {
		case g := <-got:
			if g != want {
				t.Fatalf("got %q, want %q", g, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("no %q", want)
		}
	}
	<-ended
	// the page closes: the far side's hook ends too, past the beats that kept the line open
	time.Sleep(3 * liveBeat)
	cancel()
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		t.Fatal("the machine still follows the turn of a closed page")
	}
	if err := <-done; err != nil {
		t.Errorf("Follow = %v", err)
	}
}

// Only a build that asks for the tasks' ends gets them: an older one would draw them as replies.
func TestFollowTurnTasks(t *testing.T) {
	serverTestHooks(t)
	useFollowHook(t, func(_ context.Context, _ string, send func(wshrpc.PeerTurn) error) error {
		return send(wshrpc.PeerTurn{Messages: []wshrpc.SessionPeekMessage{{Role: "user", Text: "go"}, {Role: "task", Text: "Build", Status: "completed"}}})
	})
	for query, want := range map[string]int{"?tab=x": 1, "?tasks=1&tab=x": 2} {
		w := serverRequest(Handler(testOwner, "mac"), http.MethodGet, PathFollow+query, testOwner, "")
		var turn wshrpc.PeerTurn
		if err := json.Unmarshal(w.Body.Bytes(), &turn); err != nil || len(turn.Messages) != want {
			t.Errorf("%s: %v, %d messages, want %d: %s", query, err, len(turn.Messages), want, w.Body)
		}
	}
}

func TestFollowTurnOfAnOlderBuild(t *testing.T) {
	env, _ := followEnv(t)
	defer stopFollowing()
	srv := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(srv.Close)
	env.urls["desktop-winbox1"] = srv.URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if err := Follow(context.Background(), "desktop-winbox1", "x", nil); !errors.Is(err, errNoLive) {
		t.Errorf("Follow = %v, want errNoLive", err)
	}
}
