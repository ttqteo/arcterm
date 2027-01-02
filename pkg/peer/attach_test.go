// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

func TestAttachKeepsTheFileThere(t *testing.T) {
	prev := AttachHook
	t.Cleanup(func() { AttachHook = prev })
	var got AttachRequest
	AttachHook = func(_ context.Context, req AttachRequest) (string, error) {
		got = req
		if req.Name == "full.png" {
			return "", errors.New("the disk is full")
		}
		return `C:\Users\me\.arc\attachments\` + req.Name, nil
	}
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	// bigger than any other request may be
	data := bytes.Repeat([]byte{0, 1, 2, 255}, maxBody/2)
	path, err := Attach(context.Background(), "desktop-winbox1", AttachRequest{Name: "shot.png", Data: data})
	if err != nil || path != `C:\Users\me\.arc\attachments\shot.png` {
		t.Fatalf("Attach = %q, %v", path, err)
	}
	if got.Name != "shot.png" || !bytes.Equal(got.Data, data) {
		t.Errorf("the other machine got %q with %d bytes, want %d", got.Name, len(got.Data), len(data))
	}
	if _, err = Attach(context.Background(), "desktop-winbox1", AttachRequest{Name: "full.png"}); err == nil || err.Error() != "the disk is full" {
		t.Errorf("a refusal there reads %v", err)
	}
	got = AttachRequest{}
	if _, err = Attach(context.Background(), "desktop-winbox1", AttachRequest{Name: "big.zip", Data: make([]byte, MaxAttachBytes+1)}); !errors.Is(err, ErrAttachTooBig) || got.Name != "" {
		t.Errorf("a file over the limit: %v, sent %q", err, got.Name)
	}
}

func TestServerAttachTakesTheBiggestFile(t *testing.T) {
	prev := AttachHook
	t.Cleanup(func() { AttachHook = prev })
	n := 0
	AttachHook = func(_ context.Context, req AttachRequest) (string, error) { n = len(req.Data); return "/x", nil }
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if _, err := Attach(context.Background(), "desktop-winbox1", AttachRequest{Name: strings.Repeat("n", 255), Data: make([]byte, MaxAttachBytes)}); err != nil || n != MaxAttachBytes {
		t.Errorf("a file of the limit: %v, %d bytes", err, n)
	}
	h := Handler(testOwner, "mac")
	if w := serverRequest(h, http.MethodPost, PathAttach, "other@example.com", `{"name":"a","data":""}`); w.Code != http.StatusForbidden {
		t.Errorf("another login: %d", w.Code)
	}
	if w := serverRequest(h, http.MethodPost, PathAttach, testOwner, `{"data":""}`); w.Code != http.StatusBadRequest {
		t.Errorf("no name: %d", w.Code)
	}
}

func TestAttachToAnOlderMachine(t *testing.T) {
	env := newTestEnv(t)
	srv := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(srv.Close)
	env.urls["desktop-winbox1"] = srv.URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if _, err := Attach(context.Background(), "desktop-winbox1", AttachRequest{Name: "a.png"}); err == nil || !strings.Contains(err.Error(), "update it there") {
		t.Errorf("err = %v", err)
	}
}

func TestStop(t *testing.T) {
	prev := remotemode.AgentsHook
	t.Cleanup(func() { remotemode.AgentsHook = prev })
	remotemode.AgentsHook = func(context.Context) ([]remotemode.Agent, error) {
		return []remotemode.Agent{{
			TabId: "t1", BlockId: "b1", Name: "notes", Harness: "claude", HasStream: true,
			Status: baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "claude", Ts: 1},
		}}, nil
	}
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	// it reached that machine's own stop, past its origin check, and its refusal comes back as a sentence
	err := Stop(context.Background(), "desktop-winbox1", "t1")
	if err == nil || err.Error() != "it is idle" {
		t.Errorf("stopping an idle agent: %v", err)
	}
}
