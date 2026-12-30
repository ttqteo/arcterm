// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

const phoneTestOrigin = "https://pc.example.ts.net"

// phoneTestPage serves the phone page's handler of this machine, whose way to the others is ServePhone.
func phoneTestPage(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(remotemode.NewHandler(remotemode.Deps{
		Static:  fstest.MapFS{},
		Verify:  func(*http.Request) error { return nil },
		Origin:  phoneTestOrigin,
		Machine: ServePhone,
	}))
	t.Cleanup(srv.Close)
	return srv
}

// phoneTestAgents puts one idle claude agent on the other machine and records what the phone sends it.
func phoneTestAgents(t *testing.T) *[]string {
	t.Helper()
	agents, send, stream := remotemode.AgentsHook, remotemode.SendHook, remotemode.TranscriptHook
	t.Cleanup(func() { remotemode.AgentsHook, remotemode.SendHook, remotemode.TranscriptHook = agents, send, stream })
	remotemode.AgentsHook = func(context.Context) ([]remotemode.Agent, error) {
		return []remotemode.Agent{{
			TabId: "t1", BlockId: "b1", Name: "notes", Harness: "claude", HasStream: true, TranscriptPath: "t1.jsonl",
			Status: baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "claude", Ts: 1},
		}}, nil
	}
	sent := &[]string{}
	remotemode.SendHook = func(_ context.Context, tab, text string) error {
		*sent = append(*sent, tab+" "+text)
		return nil
	}
	remotemode.TranscriptHook = func(ctx context.Context, _ string, from int64, send func(remotemode.TranscriptChunk) error) error {
		if err := send(remotemode.TranscriptChunk{Lines: []string{`{"n":1}`}, End: from + 8, Backlog: true}); err != nil {
			return err
		}
		<-ctx.Done()
		return nil
	}
	return sent
}

func phoneTestDo(t *testing.T, method, url, body string, header map[string]string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return resp.StatusCode, string(raw)
}

func TestServePhoneReachesTheOtherMachinesAgents(t *testing.T) {
	env := newTestEnv(t)
	sent := phoneTestAgents(t)
	var seen http.Header
	other := Handler(testOwner, "desktop-winbox1")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = r.Header.Clone()
		r.Header.Set("Tailscale-User-Login", testOwner) // as its tailscale serve does
		other.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	env.urls["desktop-winbox1"] = srv.URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	base := phoneTestPage(t).URL + "/api/m/desktop-winbox1/"

	code, body := phoneTestDo(t, http.MethodGet, base+"agents/t1/folder?path=a%2Fb", "", nil)
	if code != http.StatusConflict || !strings.Contains(body, "its folder is not known yet") {
		t.Errorf("a refusal of the other machine: %d %s, want its own 409", code, body)
	}

	post := map[string]string{"Origin": phoneTestOrigin, "Content-Type": "application/json", "Cookie": "CF_Authorization=secret", "Cf-Access-Jwt-Assertion": "secret"}
	if code, body = phoneTestDo(t, http.MethodPost, base+"agents/t1/send", `{"text":"go on"}`, post); code != http.StatusOK {
		t.Errorf("send: %d %s", code, body)
	}
	if len(*sent) != 1 || (*sent)[0] != "t1 go on" {
		t.Errorf("the other machine's agent got %q", *sent)
	}
	if seen.Get("Cookie") != "" || seen.Get("Cf-Access-Jwt-Assertion") != "" {
		t.Errorf("the phone's own login went along: %v", seen)
	}
	post["Origin"] = "https://evil.example.com"
	if code, _ = phoneTestDo(t, http.MethodPost, base+"agents/t1/send", `{"text":"no"}`, post); code != http.StatusForbidden || len(*sent) != 1 {
		t.Errorf("a post from another page: %d, sent %q, want 403 and nothing sent", code, *sent)
	}

	// what the other machine serves is its agents, not its page, its switch or its controls
	for _, path := range []string{"off", "subscribe", "pc/lock"} {
		post["Origin"] = phoneTestOrigin
		if code, body = phoneTestDo(t, http.MethodPost, base+path, `{}`, post); code != http.StatusBadGateway {
			t.Errorf("%s: %d %s, want it refused", path, code, body)
		}
	}
}

func TestServePhoneStreamsAsItComes(t *testing.T) {
	env := newTestEnv(t)
	phoneTestAgents(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, phoneTestPage(t).URL+"/api/m/desktop-winbox1/agents/t1/stream", nil)
	req.Header.Set("Last-Event-ID", "40")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	// the stream stays open: both events must arrive while it is
	var got []string
	for sc := bufio.NewScanner(resp.Body); len(got) < 2 && sc.Scan(); {
		if line := sc.Text(); strings.HasPrefix(line, "event: ") || strings.HasPrefix(line, "id: ") {
			got = append(got, line)
		}
	}
	if len(got) != 2 || got[0] != "event: agent" || got[1] != "event: lines" {
		t.Fatalf("stream gave %q, want the agent, then its lines", got)
	}
}

func TestServePhoneSaysWhyNothingCame(t *testing.T) {
	env := newTestEnv(t)
	page := phoneTestPage(t)
	ask := func(machine string) map[string]string {
		t.Helper()
		code, body := phoneTestDo(t, http.MethodGet, page.URL+"/api/m/"+machine+"/waiting", "", nil)
		out := map[string]string{}
		if err := json.Unmarshal([]byte(body), &out); err != nil || code != http.StatusBadGateway {
			t.Fatalf("%s: %d %s, want a 502 with json", machine, code, body)
		}
		return out
	}
	if got := ask("desktop-winbox1"); got["error"] != "failed" {
		t.Errorf("with the peer port off: %v", got)
	}
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	env.urls["desktop-winbox1"] = closedServerURL(t)
	if got := ask("desktop-winbox1"); got["error"] != "unreachable" {
		t.Errorf("a machine that is closed: %v", got)
	}
	if got := ask("iphone"); got["error"] != "unreachable" {
		t.Errorf("a machine tailscale says is offline: %v", got)
	}
	if got := ask("nobody"); got["error"] != "failed" {
		t.Errorf("a machine that is not on the tailnet: %v", got)
	}
	old := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(old.Close)
	env.urls["desktop-winbox1"] = old.URL
	if got := ask("desktop-winbox1"); got["error"] != "failed" || got["reason"] != errOldPhone.Error() {
		t.Errorf("an older arcterm: %v", got)
	}
}

func TestPhoneMachines(t *testing.T) {
	env := newTestEnv(t)
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if got := PhoneMachines(); len(got.Others) != 0 {
		t.Errorf("with the peer port off: %+v, want none", got)
	}
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if _, err := discoverPeers(); err != nil {
		t.Fatal(err)
	}
	got := PhoneMachines()
	if len(got.Others) != 1 || got.Others[0].Name != "desktop-winbox1" || got.Others[0].OS != "windows" {
		t.Errorf("others %+v, want the known machine and its system", got.Others)
	}
	if got.Self.Name == "" || got.Self.OS != runtime.GOOS {
		t.Errorf("self %+v", got.Self)
	}
}
