// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// serverTestHooks sets the three hooks to fakes and restores them at cleanup.
func serverTestHooks(t *testing.T) {
	t.Helper()
	prevList, prevRead, prevRecv := ListHook, ReadHook, ReceiveHook
	t.Cleanup(func() { ListHook, ReadHook, ReceiveHook = prevList, prevRead, prevRecv })
	ListHook = func(ctx context.Context) ([]wshrpc.AgentInfo, error) {
		return []wshrpc.AgentInfo{{TabId: "2e6f935f", Name: "notes", Origin: "github.com/example/notes"}}, nil
	}
	ReadHook = func(ctx context.Context, tab string, _ *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
		return &wshrpc.CommandAgentsReadRtnData{TabId: tab, State: wshrpc.AgentsState_Idle, Answer: "42"}, nil
	}
	ReceiveHook = func(ctx context.Context, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
		return &wshrpc.CommandAgentsSendRtnData{TabId: req.Tab, SentTs: 7}, nil
	}
}

func serverRequest(h http.Handler, method, path, login, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if login != "" {
		r.Header.Set("Tailscale-User-Login", login)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestServerVerify(t *testing.T) {
	serverTestHooks(t)
	h := Handler(testOwner, "mac")
	for _, tc := range []struct {
		name, login string
		want        int
	}{
		{"no header", "", http.StatusForbidden},
		{"another login", "other@example.com", http.StatusForbidden},
		{"the owner", testOwner, http.StatusOK},
		{"the owner in another case", "Me@Example.COM", http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := serverRequest(h, http.MethodGet, PathAgents, tc.login, "")
			if w.Code != tc.want {
				t.Fatalf("status %d, want %d: %s", w.Code, tc.want, w.Body)
			}
			if tc.want == http.StatusForbidden {
				var e map[string]string
				if json.Unmarshal(w.Body.Bytes(), &e) != nil || e["error"] == "" {
					t.Errorf("a refusal must carry {\"error\": …}: %s", w.Body)
				}
			}
		})
	}
	// every path is behind the check, not only the list
	for _, path := range []string{PathRead, PathSend} {
		if w := serverRequest(h, http.MethodPost, path, "other@example.com", `{"tab":"x"}`); w.Code != http.StatusForbidden {
			t.Errorf("POST %s as another login: %d", path, w.Code)
		}
	}
	if w := serverRequest(Handler("", "mac"), http.MethodGet, PathAgents, "anyone@example.com", ""); w.Code != http.StatusForbidden {
		t.Errorf("an empty owner let a login in: %d", w.Code)
	}
}

func TestServerRoutes(t *testing.T) {
	serverTestHooks(t)
	h := Handler(testOwner, "mac")

	w := serverRequest(h, http.MethodGet, PathAgents, testOwner, "")
	var list ListResponse
	if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil || list.Machine != "mac" || len(list.Agents) != 1 || list.Agents[0].TabId != "2e6f935f" {
		t.Errorf("agents: %v %s", err, w.Body)
	}

	w = serverRequest(h, http.MethodPost, PathRead, testOwner, `{"tab":"2e6f"}`)
	var rd wshrpc.CommandAgentsReadRtnData
	if err := json.Unmarshal(w.Body.Bytes(), &rd); err != nil || rd.TabId != "2e6f" || rd.Answer != "42" {
		t.Errorf("read: %v %s", err, w.Body)
	}

	// a read asking for a page of messages hands the query to the hook, and the page comes back
	var gotMsgs *wshrpc.AgentsMessagesQuery
	ReadHook = func(ctx context.Context, tab string, msgs *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
		gotMsgs = msgs
		page := &wshrpc.CommandGetSessionPeekRtnData{Messages: []wshrpc.SessionPeekMessage{{Role: "user", Text: "hi", Ts: 1}}, Before: 77}
		return &wshrpc.CommandAgentsReadRtnData{TabId: tab, Messages: page}, nil
	}
	w = serverRequest(h, http.MethodPost, PathRead, testOwner, `{"tab":"2e6f","messages":{"count":5,"before":120,"answered":true}}`)
	rd = wshrpc.CommandAgentsReadRtnData{}
	if err := json.Unmarshal(w.Body.Bytes(), &rd); err != nil || rd.Messages == nil || len(rd.Messages.Messages) != 1 || rd.Messages.Before != 77 {
		t.Errorf("read with messages: %v %s", err, w.Body)
	}
	if want := (wshrpc.AgentsMessagesQuery{Count: 5, Before: 120, Answered: true}); gotMsgs == nil || *gotMsgs != want {
		t.Errorf("messages query: got %+v, want %+v", gotMsgs, want)
	}

	var got SendRequest
	ReceiveHook = func(ctx context.Context, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
		got = req
		return &wshrpc.CommandAgentsSendRtnData{TabId: "2e6f935f", SentTs: 9, MidTurn: true}, nil
	}
	w = serverRequest(h, http.MethodPost, PathSend, testOwner,
		`{"tab":"2e6f","text":"run it","from":{"machine":"mac","tab":"abc12345","name":"notes"}}`)
	want := SendRequest{Tab: "2e6f", Text: "run it", From: Sender{Machine: "mac", Tab: "abc12345", Name: "notes"}}
	if w.Code != http.StatusOK || !reflect.DeepEqual(got, want) {
		t.Errorf("send: %d, hook got %+v, want %+v", w.Code, got, want)
	}
	var sent wshrpc.CommandAgentsSendRtnData
	if json.Unmarshal(w.Body.Bytes(), &sent) != nil || sent.SentTs != 9 || !sent.MidTurn {
		t.Errorf("send answer: %s", w.Body)
	}

	// a hook error comes back as its text, not as a success and not as unreachable
	const refusal = `tab "x" is not a live agent session: run wsh agents list`
	ReadHook = func(context.Context, string, *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
		return nil, errors.New(refusal)
	}
	ReceiveHook = func(context.Context, SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
		return nil, errors.New(refusal)
	}
	ListHook = func(context.Context) ([]wshrpc.AgentInfo, error) { return nil, errors.New("roster down") }
	for _, tc := range []struct{ method, path, body, text string }{
		{http.MethodPost, PathRead, `{"tab":"x"}`, refusal},
		{http.MethodPost, PathSend, `{"tab":"x","text":"hi"}`, refusal},
		{http.MethodGet, PathAgents, "", "roster down"},
	} {
		w := serverRequest(h, tc.method, tc.path, testOwner, tc.body)
		var e map[string]string
		if w.Code < 400 || json.Unmarshal(w.Body.Bytes(), &e) != nil || e["error"] != tc.text {
			t.Errorf("%s %s: %d %s", tc.method, tc.path, w.Code, w.Body)
		}
	}
}

func TestServerMethodAndBody(t *testing.T) {
	serverTestHooks(t)
	h := Handler(testOwner, "mac")
	if w := serverRequest(h, http.MethodPost, PathAgents, testOwner, "{}"); w.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST agents: %d", w.Code)
	}
	for _, path := range []string{PathRead, PathSend} {
		if w := serverRequest(h, http.MethodGet, path, testOwner, ""); w.Code != http.StatusMethodNotAllowed {
			t.Errorf("GET %s: %d", path, w.Code)
		}
	}
	big := `{"tab":"x","text":"` + strings.Repeat("a", maxBody) + `"}`
	if w := serverRequest(h, http.MethodPost, PathSend, testOwner, big); w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("a body over 1 MiB: %d", w.Code)
	}
	if w := serverRequest(h, http.MethodPost, PathSend, testOwner, `{not json`); w.Code != http.StatusBadRequest {
		t.Errorf("a body that is not json: %d", w.Code)
	}
	if w := serverRequest(h, http.MethodPost, PathRead, testOwner, `{}`); w.Code != http.StatusBadRequest {
		t.Errorf("a read with no tab: %d", w.Code)
	}
}

func TestServerAct(t *testing.T) {
	prev := ActHook
	t.Cleanup(func() { ActHook = prev })
	var got ActRequest
	ActHook = func(_ context.Context, req ActRequest) (*wshrpc.CommandPeerAgentsActRtnData, error) {
		got = req
		return &wshrpc.CommandPeerAgentsActRtnData{Sleep: &wshrpc.CommandAgentsSleepRtnData{Background: []string{"make"}}}, nil
	}
	h := Handler(testOwner, "mac")
	if w := serverRequest(h, http.MethodPost, PathAct, "other@example.com", `{"tab":"x","act":"close"}`); w.Code != http.StatusForbidden || got.Act != "" {
		t.Errorf("another login: %d, hook got %+v", w.Code, got)
	}
	if w := serverRequest(h, http.MethodPost, PathAct, testOwner, `{"tab":"x"}`); w.Code != http.StatusBadRequest {
		t.Errorf("no action: %d", w.Code)
	}
	w := serverRequest(h, http.MethodPost, PathAct, testOwner, `{"tab":"x","act":"sleep","force":true}`)
	var out wshrpc.CommandPeerAgentsActRtnData
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.Sleep == nil || len(out.Sleep.Background) != 1 {
		t.Errorf("answer: %v %s", err, w.Body)
	}
	if want := (ActRequest{Tab: "x", Act: "sleep", Force: true}); got != want {
		t.Errorf("hook got %+v, want %+v", got, want)
	}
}
