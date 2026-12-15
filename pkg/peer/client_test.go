// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// closedServerURL is the address of a server that was up and is not: connections to it are refused.
func closedServerURL(t *testing.T) string {
	t.Helper()
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close()
	return url
}

// peerServer serves the real Handler for owner, the way tailscale serve fronts it: it adds the login header.
func peerServer(t *testing.T, machine string) *httptest.Server {
	t.Helper()
	h := Handler(testOwner, machine)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set("Tailscale-User-Login", testOwner)
		h.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestListAllUnreachable(t *testing.T) {
	env := newTestEnv(t)
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	env.urls["desktop-winbox1"] = closedServerURL(t)
	env.urls["iphone"] = closedServerURL(t)
	if _, err := On(); err != nil {
		t.Fatal(err)
	}

	start := time.Now()
	got := ListAll(context.Background())
	if time.Since(start) > 5*time.Second {
		t.Errorf("ListAll took %v", time.Since(start))
	}
	if len(got) != 1 || got[0].Machine != "desktop-winbox1" || len(got[0].Agents) != 0 {
		t.Fatalf("want one line for the known peer, got %+v", got)
	}
	if want := "desktop-winbox1 could not be reached ("; !strings.HasPrefix(got[0].Err, want) ||
		!strings.HasSuffix(got[0].Err, "): it may be asleep, off, or have its peer port off") {
		t.Errorf("err %q", got[0].Err)
	}
}

func TestListAllKnownOfflineInTailscale(t *testing.T) {
	env := newTestEnv(t)
	env.writeFile(t, peerFile{Known: []string{"iphone"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	env.urls["desktop-winbox1"] = closedServerURL(t)
	got := ListAll(context.Background())
	if len(got) != 1 || got[0].Machine != "iphone" || !strings.Contains(got[0].Err, "offline in tailscale") {
		t.Errorf("a known peer tailscale says is offline keeps its line: %+v", got)
	}
}

func TestListAllUnknownSkipped(t *testing.T) {
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = closedServerURL(t)
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	// the phone is offline too: neither is known, so neither is named
	if got := ListAll(context.Background()); len(got) != 0 {
		t.Errorf("an unknown device that does not answer must be left out: %+v", got)
	}
}

func TestListAllAnswersAreRemembered(t *testing.T) {
	env := newTestEnv(t)
	srv := peerServer(t, "desktop-winbox1")
	env.urls["desktop-winbox1"] = srv.URL
	serverTestHooks(t)
	ListHook = func(context.Context) ([]wshrpc.AgentInfo, error) {
		return []wshrpc.AgentInfo{{TabId: "2e6f935f", Name: "notes"}}, nil
	}
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	got := ListAll(context.Background())
	if len(got) != 1 || got[0].Err != "" || len(got[0].Agents) != 1 || got[0].Agents[0].Machine != "desktop-winbox1" {
		t.Fatalf("an answering peer: %+v", got)
	}
	if !slices.Contains(env.readFile(t).Known, "desktop-winbox1") {
		t.Errorf("an answering peer is not saved as known: %+v", env.readFile(t))
	}

	// now it is known: once it stops answering it is named, not dropped
	srv.Close()
	got = ListAll(context.Background())
	if len(got) != 1 || !strings.Contains(got[0].Err, "could not be reached") {
		t.Errorf("a known peer that stopped answering: %+v", got)
	}
}

func TestClientTargetError(t *testing.T) {
	env := newTestEnv(t)
	const refusal = `tab "x" is not a live agent session: run wsh agents list`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		json.NewEncoder(w).Encode(map[string]string{"error": refusal})
	}))
	defer srv.Close()
	env.urls["desktop-winbox1"] = srv.URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}

	_, err := Read(context.Background(), "desktop-winbox1", "x", nil)
	if err == nil || err.Error() != refusal {
		t.Errorf("read error %v, want the target's own text", err)
	}
	_, err = Send(context.Background(), "DESKTOP-WINBOX1.tail1.ts.net", SendRequest{Tab: "x", Text: "hi"})
	if err == nil || err.Error() != refusal {
		t.Errorf("send error %v, want the target's own text", err)
	}
	var un *unreachable
	if errors.As(err, &un) {
		t.Error("a target's refusal was reported as unreachable")
	}
}

func TestClientSendUnreachable(t *testing.T) {
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = closedServerURL(t)
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	_, err := Send(context.Background(), "desktop-winbox1", SendRequest{Tab: "x", Text: "hi"})
	var un *unreachable
	if !errors.As(err, &un) || !strings.Contains(err.Error(), "could not be reached") {
		t.Errorf("a send to a machine that is down must say so: %v", err)
	}
	// a peer tailscale says is offline is not dialled
	if _, err := Read(context.Background(), "iphone", "x", nil); !errors.As(err, &un) || !strings.Contains(err.Error(), "offline in tailscale") {
		t.Errorf("read to an offline peer: %v", err)
	}
}

func TestClientRoundTrip(t *testing.T) {
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	serverTestHooks(t)
	var got SendRequest
	ReceiveHook = func(ctx context.Context, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
		got = req
		return &wshrpc.CommandAgentsSendRtnData{TabId: "2e6f935f", SentTs: 5}, nil
	}
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if rd, err := Read(ctx, "desktop-winbox1", "2e6f", nil); err != nil || rd.Answer != "42" {
		t.Errorf("read: %+v, %v", rd, err)
	}
	req := SendRequest{Tab: "2e6f", Text: "go", From: Sender{Machine: "mac", Tab: "abc", Name: "notes"}}
	if out, err := Send(ctx, "desktop-winbox1", req); err != nil || out.SentTs != 5 || got != req {
		t.Errorf("send: %+v, %v, hook got %+v", out, err, got)
	}
	one, err := List(ctx, "desktop-winbox1")
	if err != nil || one.Err != "" || len(one.Agents) != 1 || one.Agents[0].Machine != "desktop-winbox1" {
		t.Errorf("list one: %+v, %v", one, err)
	}
	if _, err := List(ctx, "no-such-machine"); err == nil || !strings.Contains(err.Error(), "desktop-winbox1") {
		t.Errorf("an unknown machine must list the names found: %v", err)
	}
}

func TestClientOff(t *testing.T) {
	newTestEnv(t)
	ctx := context.Background()
	if _, err := List(ctx, "desktop-winbox1"); !errors.Is(err, ErrOff) {
		t.Errorf("List while off: %v", err)
	}
	if _, err := Read(ctx, "desktop-winbox1", "x", nil); !errors.Is(err, ErrOff) {
		t.Errorf("Read while off: %v", err)
	}
	if _, err := Send(ctx, "desktop-winbox1", SendRequest{Tab: "x"}); !errors.Is(err, ErrOff) {
		t.Errorf("Send while off: %v", err)
	}
	if got := ListAll(ctx); got != nil {
		t.Errorf("ListAll while off: %+v", got)
	}
}

// A call to one named machine reads `tailscale status` once and then trusts that list; a call that gets no answer
// drops it, so the next call reads tailscale again.
func TestNamedCallsKeepThePeerList(t *testing.T) {
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	serverTestHooks(t)
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	reads := 0
	readStatusJSON = func(string) ([]byte, error) {
		reads++
		return []byte(testStatusJSON), nil
	}
	ctx := context.Background()
	for range 3 {
		if one, err := List(ctx, "desktop-winbox1"); err != nil || one.Err != "" {
			t.Fatalf("list: %+v, %v", one, err)
		}
	}
	if reads != 1 {
		t.Errorf("three lists read tailscale status %d times, want 1", reads)
	}
	env.urls["desktop-winbox1"] = closedServerURL(t)
	if one, _ := List(ctx, "desktop-winbox1"); one.Err == "" {
		t.Errorf("a machine that went down must say so: %+v", one)
	}
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if one, err := List(ctx, "desktop-winbox1"); err != nil || one.Err != "" {
		t.Errorf("list once it is back: %+v, %v", one, err)
	}
	if reads != 2 {
		t.Errorf("a call after one with no answer must read tailscale again: %d reads, want 2", reads)
	}
}
