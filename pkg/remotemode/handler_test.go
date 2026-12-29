// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

const (
	handlerTestOrigin = "https://arc.example.com"
	handlerTestVapid  = "BPubKey"
)

type handlerFake struct {
	mu         sync.Mutex
	verifyErr  error
	answerErr  error
	answered   []handlerAnswerBody
	subscribed []PushSubscription
	offCalls   chan struct{}
	stream     func(ctx context.Context, tab string, from int64, sink StreamSink) error
	actErr     error
	acted      []handlerActCall
	managed    []handlerManageCall
	manageRes  ManageResult
	manageErr  error
	sessions   SessionsPage
	sessionErr error
	sessionReq []string // "list <q> <cursor>", "lines <id> <before>" or "resume <id> <text>"
	agents     []ListedAgent
	runs       []ListedRun
	agentsErr  error
	// transcript answers a page read; nil answers an empty page
	transcript      func(tab string, before int64) (TranscriptChunk, error)
	transcriptCalls []handlerTranscriptCall
	pcLockErr       error
	pcVolumeErr     error
	pcCalls         []string // "lock", or "volume <step>"
	// the New agent sheet's deps: projects answers GET /api/projects, newAgent answers a create
	projects      NewAgentOptions
	projectsErr   error
	projectsCalls int
	newAgent      NewAgentResult
	newAgentErr   error
	newAgentReqs  []NewAgentRequest
}

type handlerActCall struct {
	tab string
	act AgentAction
}

type handlerManageCall struct {
	tab string
	req ManageRequest
}

type handlerTranscriptCall struct {
	tab    string
	before int64
}

func handlerNewFake() *handlerFake {
	return &handlerFake{offCalls: make(chan struct{}, 4)}
}

func (f *handlerFake) handler() http.Handler {
	return NewHandler(f.deps())
}

// deps wires every dep to the fake; a test clears one to see its route answer 501.
func (f *handlerFake) deps() Deps {
	return Deps{
		Static: fstest.MapFS{
			"index.html":           {Data: []byte("<html>phone</html>")},
			"phone.js":             {Data: []byte("export {}")},
			"manifest.webmanifest": {Data: []byte(`{"name":"Arc"}`)},
			"fonts/a.woff2":        {Data: []byte("not really a font")},
		},
		Verify:      func(*http.Request) error { return f.verifyErr },
		Origin:      handlerTestOrigin,
		VapidPublic: handlerTestVapid,
		Waiting: func(context.Context) (WaitingList, error) {
			return WaitingList{Questions: []WaitingQuestion{{Key: "ask:b", ORef: "b", AskId: "a1"}}}, nil
		},
		Answer: func(_ context.Context, oref, askID string, answers []baseds.AgentAnswerItem) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.answered = append(f.answered, handlerAnswerBody{ORef: oref, AskId: askID, Answers: answers})
			return f.answerErr
		},
		Off: func(context.Context) error {
			f.offCalls <- struct{}{}
			return nil
		},
		Subscribe: func(_ context.Context, sub PushSubscription) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.subscribed = append(f.subscribed, sub)
			return nil
		},
		Agents: func(context.Context) ([]ListedAgent, []ListedRun, error) { return f.agents, f.runs, f.agentsErr },
		Stream: func(ctx context.Context, tab string, from int64, sink StreamSink) error {
			return f.stream(ctx, tab, from, sink)
		},
		Act: func(_ context.Context, tab string, act AgentAction) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.acted = append(f.acted, handlerActCall{tab, act})
			return f.actErr
		},
		Manage: func(_ context.Context, tab string, req ManageRequest) (ManageResult, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.managed = append(f.managed, handlerManageCall{tab, req})
			return f.manageRes, f.manageErr
		},
		Sessions: func(_ context.Context, query, cursor string) (SessionsPage, error) {
			f.sessionReq = append(f.sessionReq, fmt.Sprintf("list %q %q", query, cursor))
			return f.sessions, f.sessionErr
		},
		SessionLines: func(_ context.Context, id string, before int64) (TranscriptChunk, error) {
			f.sessionReq = append(f.sessionReq, fmt.Sprintf("lines %s %d", id, before))
			return TranscriptChunk{Cursor: 9}, f.sessionErr
		},
		SessionResume: func(_ context.Context, id, text string) (SessionResumeResult, error) {
			f.sessionReq = append(f.sessionReq, fmt.Sprintf("resume %s %q", id, text))
			return SessionResumeResult{Tab: "t-back"}, f.sessionErr
		},
		Transcript: func(_ context.Context, tab string, before int64) (TranscriptChunk, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.transcriptCalls = append(f.transcriptCalls, handlerTranscriptCall{tab, before})
			if f.transcript == nil {
				return TranscriptChunk{}, nil
			}
			return f.transcript(tab, before)
		},
		PCLock: func(context.Context) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.pcCalls = append(f.pcCalls, "lock")
			return f.pcLockErr
		},
		PCVolume: func(_ context.Context, step string) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.pcCalls = append(f.pcCalls, "volume "+step)
			return f.pcVolumeErr
		},
		Projects: func(context.Context) (NewAgentOptions, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.projectsCalls++
			return f.projects, f.projectsErr
		},
		NewAgent: func(_ context.Context, req NewAgentRequest) (NewAgentResult, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.newAgentReqs = append(f.newAgentReqs, req)
			return f.newAgent, f.newAgentErr
		},
	}
}

func handlerDo(t *testing.T, h http.Handler, method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func handlerPostJSON(t *testing.T, h http.Handler, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	return handlerDo(t, h, http.MethodPost, path, body, map[string]string{"Content-Type": "application/json", "Origin": handlerTestOrigin})
}

const handlerTestAnswer = `{"oref":"block:1","askid":"a1","answers":[{"selectedindexes":[0,2]},{"text":"own words"}]}`

const handlerTestNewAgent = `{"path":"D:\\work\\arcterm","goal":"fix the flaky test","model":"opus"}`

const handlerTestSub = `{"endpoint":"https://push.example.com/sub/1","expirationTime":null,"keys":{"p256dh":"P","auth":"A"}}`

func TestHandlerRefusesEveryRouteWithoutAccess(t *testing.T) {
	f := handlerNewFake()
	f.verifyErr = errors.New("missing header")
	h := f.handler()
	for _, rt := range []struct{ method, path, body string }{
		{http.MethodGet, "/", ""},
		{http.MethodGet, "/index.html", ""},
		{http.MethodGet, "/phone.js", ""},
		{http.MethodGet, "/no-such-file", ""},
		{http.MethodGet, "/api/waiting", ""},
		{http.MethodPost, "/api/answer", handlerTestAnswer},
		{http.MethodPost, "/api/off", "{}"},
		{http.MethodPost, "/api/subscribe", handlerTestSub},
		{http.MethodPost, "/api/agents/tab-a/rename", "{}"},
		{http.MethodPost, "/api/agents/tab-a/wake", "{}"},
		{http.MethodPost, "/api/agents/tab-a/sleep", "{}"},
		{http.MethodPost, "/api/agents/tab-a/close", "{}"},
		{http.MethodGet, "/api/sessions", ""},
		{http.MethodGet, "/api/sessions/s1/transcript", ""},
		{http.MethodPost, "/api/sessions/s1/resume", "{}"},
		{http.MethodGet, "/api/agents/tab-a/transcript?before=0", ""},
		{http.MethodPost, "/api/pc/lock", "{}"},
		{http.MethodPost, "/api/pc/volume", `{"step":"up"}`},
		{http.MethodGet, "/api/projects", ""},
		{http.MethodPost, "/api/agents/new", handlerTestNewAgent},
	} {
		rec := handlerDo(t, h, rt.method, rt.path, rt.body, map[string]string{"Content-Type": "application/json", "Origin": handlerTestOrigin})
		if rec.Code != http.StatusForbidden {
			t.Errorf("%s %s: got %d, want 403", rt.method, rt.path, rec.Code)
		}
		if rec.Body.Len() != 0 {
			t.Errorf("%s %s: 403 body should be bare, got %q", rt.method, rt.path, rec.Body.String())
		}
	}
	if len(f.answered) != 0 || len(f.subscribed) != 0 || len(f.offCalls) != 0 ||
		len(f.managed) != 0 || len(f.sessionReq) != 0 || len(f.transcriptCalls) != 0 || len(f.pcCalls) != 0 ||
		f.projectsCalls != 0 || len(f.newAgentReqs) != 0 {
		t.Fatalf("a refused request reached a dep: %+v", f)
	}
}

func TestHandlerServesStatic(t *testing.T) {
	h := handlerNewFake().handler()
	for path, want := range map[string]string{"/": "<html>phone</html>", "/phone.js": "export {}"} {
		rec := handlerDo(t, h, http.MethodGet, path, "", nil)
		if rec.Code != http.StatusOK || rec.Body.String() != want {
			t.Errorf("GET %s: got %d %q", path, rec.Code, rec.Body.String())
		}
		// a phone must not keep an old page across an update
		if cc := rec.Header().Get("Cache-Control"); cc != "no-cache" {
			t.Errorf("GET %s: Cache-Control %q, want no-cache", path, cc)
		}
	}
}

func TestHandlerWaitingBuild(t *testing.T) {
	d := handlerNewFake().deps()
	d.Build = "1.6.2+1763540000"
	if got := handlerWaitingFields(t, d)["build"]; got != `"1.6.2+1763540000"` {
		t.Errorf("build = %s, want the deps' build", got)
	}
}

func TestHandlerStaticContentTypes(t *testing.T) {
	h := handlerNewFake().handler()
	for path, want := range map[string]string{
		"/manifest.webmanifest": "application/manifest+json",
		"/fonts/a.woff2":        "font/woff2",
		"/phone.js":             "text/javascript; charset=utf-8",
	} {
		rec := handlerDo(t, h, http.MethodGet, path, "", nil)
		if got := rec.Header().Get("Content-Type"); rec.Code != http.StatusOK || got != want {
			t.Errorf("GET %s: got %d %q, want %q", path, rec.Code, got, want)
		}
	}
}

func TestHandlerPostRefusesNonJSON(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	for _, path := range []string{"/api/answer", "/api/off", "/api/subscribe"} {
		rec := handlerDo(t, h, http.MethodPost, path, handlerTestAnswer, map[string]string{"Content-Type": "text/plain", "Origin": handlerTestOrigin})
		if rec.Code != http.StatusUnsupportedMediaType {
			t.Errorf("POST %s text/plain: got %d, want 415", path, rec.Code)
		}
	}
	if len(f.answered) != 0 || len(f.offCalls) != 0 {
		t.Fatalf("a non-json post reached a dep")
	}
}

func TestHandlerPostChecksOrigin(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	for _, origin := range []string{"https://evil.example", "", "http://arc.example.com", handlerTestOrigin + ".evil.example"} {
		rec := handlerDo(t, h, http.MethodPost, "/api/answer", handlerTestAnswer, map[string]string{"Content-Type": "application/json", "Origin": origin})
		if rec.Code != http.StatusForbidden {
			t.Errorf("origin %q: got %d, want 403", origin, rec.Code)
		}
	}
	if len(f.answered) != 0 {
		t.Fatalf("a cross-origin post reached Answer")
	}
	rec := handlerDo(t, h, http.MethodPost, "/api/answer", handlerTestAnswer, map[string]string{"Content-Type": "application/json; charset=utf-8", "Origin": handlerTestOrigin})
	if rec.Code != http.StatusOK {
		t.Fatalf("own origin: got %d %s", rec.Code, rec.Body.String())
	}
}

func TestHandlerAnswer(t *testing.T) {
	f := handlerNewFake()
	rec := handlerPostJSON(t, f.handler(), "/api/answer", handlerTestAnswer)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
		t.Fatalf("got %d %s", rec.Code, rec.Body.String())
	}
	want := []handlerAnswerBody{{ORef: "block:1", AskId: "a1", Answers: []baseds.AgentAnswerItem{{SelectedIndexes: []int{0, 2}}, {Text: "own words"}}}}
	if !reflect.DeepEqual(f.answered, want) {
		t.Fatalf("Answer got %+v, want %+v", f.answered, want)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control %q", cc)
	}
}

func TestHandlerAnswerGone(t *testing.T) {
	f := handlerNewFake()
	f.answerErr = ErrAskGone
	rec := handlerPostJSON(t, f.handler(), "/api/answer", handlerTestAnswer)
	if rec.Code != http.StatusConflict || strings.TrimSpace(rec.Body.String()) != `{"error":"gone"}` {
		t.Fatalf("got %d %s", rec.Code, rec.Body.String())
	}
}

func TestHandlerAnswerMalformed(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	for _, body := range []string{
		`not json`,
		`{"askid":"a1","answers":[{"text":"x"}]}`,
		`{"oref":"block:1","answers":[{"text":"x"}]}`,
		`{"oref":"block:1","askid":"a1","answers":[]}`,
		`{"oref":"block:1","askid":"a1"}`,
	} {
		if rec := handlerPostJSON(t, h, "/api/answer", body); rec.Code != http.StatusBadRequest {
			t.Errorf("body %s: got %d, want 400", body, rec.Code)
		}
	}
	if len(f.answered) != 0 {
		t.Fatalf("a malformed answer reached Answer: %+v", f.answered)
	}
}

func TestHandlerWaiting(t *testing.T) {
	rec := handlerDo(t, handlerNewFake().handler(), http.MethodGet, "/api/waiting", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control %q", cc)
	}
	var got map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if string(got["vapidpublic"]) != `"`+handlerTestVapid+`"` {
		t.Errorf("vapidpublic %s", got["vapidpublic"])
	}
	if string(got["shown"]) != "[]" {
		t.Errorf("shown should be [] when the list has none, got %s", got["shown"])
	}
	if !strings.Contains(string(got["questions"]), `"askid":"a1"`) {
		t.Errorf("questions %s", got["questions"])
	}
}

func TestHandlerOff(t *testing.T) {
	f := handlerNewFake()
	rec := handlerPostJSON(t, f.handler(), "/api/off", "{}")
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
		t.Fatalf("got %d %s", rec.Code, rec.Body.String())
	}
	select {
	case <-f.offCalls:
	case <-time.After(2 * time.Second):
		t.Fatal("Off was not called")
	}
	select {
	case <-f.offCalls:
		t.Fatal("Off was called twice")
	case <-time.After(50 * time.Millisecond):
	}
}

func TestHandlerSubscribe(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	rec := handlerPostJSON(t, h, "/api/subscribe", handlerTestSub)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d %s", rec.Code, rec.Body.String())
	}
	var want PushSubscription
	want.Endpoint = "https://push.example.com/sub/1"
	want.Keys.P256dh = "P"
	want.Keys.Auth = "A"
	if !reflect.DeepEqual(f.subscribed, []PushSubscription{want}) {
		t.Fatalf("Subscribe got %+v", f.subscribed)
	}
	for _, body := range []string{
		`{"endpoint":"http://push.example.com/x","keys":{"p256dh":"P","auth":"A"}}`,
		`{"endpoint":"https://push.example.com/x","keys":{"auth":"A"}}`,
		`{"keys":{"p256dh":"P","auth":"A"}}`,
	} {
		if rec := handlerPostJSON(t, h, "/api/subscribe", body); rec.Code != http.StatusBadRequest {
			t.Errorf("body %s: got %d, want 400", body, rec.Code)
		}
	}
	if len(f.subscribed) != 1 {
		t.Fatalf("an invalid subscription reached Subscribe: %+v", f.subscribed)
	}
}

// handlerSSEEvent is one SSE frame; a comment frame has only comment set.
type handlerSSEEvent struct{ name, id, data, comment string }

func handlerReadEvent(br *bufio.Reader) (handlerSSEEvent, error) {
	var ev handlerSSEEvent
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			return ev, err
		}
		line = strings.TrimSuffix(line, "\n")
		switch {
		case line == "":
			return ev, nil
		case strings.HasPrefix(line, ":"):
			ev.comment = strings.TrimSpace(line[1:])
		case strings.HasPrefix(line, "event: "):
			ev.name = line[len("event: "):]
		case strings.HasPrefix(line, "id: "):
			ev.id = line[len("id: "):]
		case strings.HasPrefix(line, "data: "):
			ev.data = line[len("data: "):]
		}
	}
}

func handlerOpenStream(t *testing.T, h http.Handler, tab string) (*http.Response, *bufio.Reader) {
	t.Helper()
	return handlerOpenStreamFrom(t, h, tab, "")
}

// handlerOpenStreamFrom opens the stream as a reconnecting EventSource does: with its Last-Event-ID when it
// has one.
func handlerOpenStreamFrom(t *testing.T, h http.Handler, tab, lastEventID string) (*http.Response, *bufio.Reader) {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	req, err := http.NewRequest(http.MethodGet, srv.URL+"/api/agents/"+tab+"/stream", nil)
	if err != nil {
		t.Fatal(err)
	}
	if lastEventID != "" {
		req.Header.Set("Last-Event-ID", lastEventID)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("open stream: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp, bufio.NewReader(resp.Body)
}

func TestStreamFramesAgentLinesAndEnded(t *testing.T) {
	f := handlerNewFake()
	var gotTab string
	f.stream = func(_ context.Context, tab string, _ int64, sink StreamSink) error {
		gotTab = tab
		if err := sink.Agent(ChatAgent{Tab: tab, Name: "phone-chat", State: PhoneWorking}); err != nil {
			return err
		}
		if err := sink.Lines(TranscriptChunk{Lines: []string{`{"type":"user"}`, `{"type":"assistant"}`}, Cursor: 12, End: 57, Backlog: true}); err != nil {
			return err
		}
		if err := sink.Lines(TranscriptChunk{Lines: []string{`{"type":"user"}`}, End: 80}); err != nil {
			return err
		}
		return &GoneError{Reason: EndExited}
	}
	resp, br := handlerOpenStream(t, f.handler(), "tab-a")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %d", resp.StatusCode)
	}
	for k, want := range map[string]string{"Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no"} {
		if got := resp.Header.Get(k); got != want {
			t.Errorf("header %s = %q, want %q", k, got, want)
		}
	}
	want := []handlerSSEEvent{
		{name: "agent", data: `{"tab":"tab-a","name":"phone-chat","project":"","runtime":"","state":"working","since":0,"line":"","oref":""}`},
		// a lines event carries the chunk and an id that is the byte offset after its last line; End itself
		// stays out of the data
		{name: "lines", id: "57", data: `{"lines":["{\"type\":\"user\"}","{\"type\":\"assistant\"}"],"cursor":12,"backlog":true}`},
		{name: "lines", id: "80", data: `{"lines":["{\"type\":\"user\"}"],"cursor":0,"backlog":false}`},
		{name: "ended", data: `{"reason":"exited"}`},
	}
	for i, w := range want {
		ev, err := handlerReadEvent(br)
		if err != nil || ev != w {
			t.Fatalf("event %d = %+v (err %v), want %+v", i, ev, err, w)
		}
	}
	if _, err := handlerReadEvent(br); !errors.Is(err, io.EOF) {
		t.Errorf("the stream must close after ended, got %v", err)
	}
	if gotTab != "tab-a" {
		t.Errorf("Stream got tab %q", gotTab)
	}
}

func TestStreamHeartbeat(t *testing.T) {
	prev := remoteStreamHeartbeat
	remoteStreamHeartbeat = 50 * time.Millisecond
	t.Cleanup(func() { remoteStreamHeartbeat = prev })
	f := handlerNewFake()
	returned := make(chan error, 1)
	f.stream = func(ctx context.Context, _ string, _ int64, _ StreamSink) error {
		<-ctx.Done()
		returned <- nil
		return nil
	}
	resp, br := handlerOpenStream(t, f.handler(), "tab-a")
	ev, err := handlerReadEvent(br)
	if err != nil || ev != (handlerSSEEvent{comment: "ping"}) {
		t.Fatalf("first frame = %+v (err %v), want a ping comment", ev, err)
	}
	resp.Body.Close()
	select {
	case <-returned:
	case <-time.After(remoteTestTimeout):
		t.Fatal("Stream did not end when the phone disconnected")
	}
}

func TestStreamGoneIsOneEndedEvent(t *testing.T) {
	f := handlerNewFake()
	f.stream = func(context.Context, string, int64, StreamSink) error { return &GoneError{Reason: EndExited} }
	resp, br := handlerOpenStream(t, f.handler(), "tab-a")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("a gone tab must still answer 200 so EventSource can read why, got %d", resp.StatusCode)
	}
	ev, err := handlerReadEvent(br)
	if err != nil || ev != (handlerSSEEvent{name: "ended", data: `{"reason":"exited"}`}) {
		t.Fatalf("event = %+v (err %v), want one ended exited", ev, err)
	}
	if _, err := handlerReadEvent(br); !errors.Is(err, io.EOF) {
		t.Errorf("want EOF after the one ended event, got %v", err)
	}
}

var handlerAgentPosts = []string{
	"/api/agents/tab-a/send",
	"/api/agents/tab-a/stop",
	"/api/agents/tab-a/approve",
	"/api/agents/tab-a/deny",
}

func TestAgentPostsNeedOriginAndJSON(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	const body = `{"text":"hi"}`
	for _, path := range handlerAgentPosts {
		if rec := handlerDo(t, h, http.MethodPost, path, body, map[string]string{"Content-Type": "application/json"}); rec.Code != http.StatusForbidden {
			t.Errorf("POST %s without Origin: got %d, want 403", path, rec.Code)
		}
		form := map[string]string{"Content-Type": "application/x-www-form-urlencoded", "Origin": handlerTestOrigin}
		if rec := handlerDo(t, h, http.MethodPost, path, "text=hi", form); rec.Code != http.StatusUnsupportedMediaType {
			t.Errorf("POST %s as a form: got %d, want 415", path, rec.Code)
		}
	}
	if len(f.acted) != 0 {
		t.Fatalf("a refused post reached a dep: %+v", f.acted)
	}
}

func TestActStatusCodes(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()

	if rec := handlerPostJSON(t, h, "/api/agents/tab-a/send", `{"text":"  run the tests\n"}`); rec.Code != http.StatusOK {
		t.Fatalf("ok send: got %d %s", rec.Code, rec.Body.String())
	}
	handlerPostJSON(t, h, "/api/agents/tab-a/stop", `{}`)
	handlerPostJSON(t, h, "/api/agents/tab-a/approve", `{"permid":"p1"}`)
	handlerPostJSON(t, h, "/api/agents/tab-a/deny", `{"text":"use staging","permid":"p1"}`)
	want := []handlerActCall{
		{"tab-a", AgentAction{Kind: ActionSend, Text: "run the tests"}},
		{"tab-a", AgentAction{Kind: ActionStop}},
		{"tab-a", AgentAction{Kind: ActionApprove, PermId: "p1"}},
		{"tab-a", AgentAction{Kind: ActionDeny, Text: "use staging", PermId: "p1"}},
	}
	if !reflect.DeepEqual(f.acted, want) {
		t.Fatalf("Act got %+v, want %+v", f.acted, want)
	}

	for _, body := range []string{`{"text":"   "}`, `{}`, `not json`} {
		if rec := handlerPostJSON(t, h, "/api/agents/tab-a/send", body); rec.Code != http.StatusBadRequest {
			t.Errorf("send %s: got %d, want 400", body, rec.Code)
		}
	}
	if len(f.acted) != len(want) {
		t.Fatalf("a refused send reached Act: %+v", f.acted[len(want):])
	}

	f.actErr = fmt.Errorf("%w: it is working", ErrWrongState)
	if rec := handlerPostJSON(t, h, "/api/agents/tab-a/approve", `{}`); rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"reason":"it is working"`) {
		t.Errorf("wrong state: got %d %s, want 409 with the reason", rec.Code, rec.Body.String())
	}

	f.actErr = &GoneError{Reason: EndExited}
	for _, path := range handlerAgentPosts {
		rec := handlerPostJSON(t, h, path, `{"text":"hi"}`)
		if rec.Code != http.StatusGone || strings.TrimSpace(rec.Body.String()) != `{"error":"gone","reason":"exited"}` {
			t.Errorf("POST %s gone: got %d %s, want 410 with the reason", path, rec.Code, rec.Body.String())
		}
	}
}

func TestHandlerWaitingAgents(t *testing.T) {
	decode := func(f *handlerFake) string {
		t.Helper()
		rec := handlerDo(t, f.handler(), http.MethodGet, "/api/waiting", "", nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		var got map[string]json.RawMessage
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return string(got["agents"])
	}
	f := handlerNewFake()
	if got := decode(f); got != "[]" {
		t.Errorf("no agents should send [], got %s", got)
	}
	f.agents = []ListedAgent{{Tab: "t1", Name: "docs", State: PhoneWorking, Openable: true}}
	if got := decode(f); !strings.Contains(got, `"tab":"t1"`) || !strings.Contains(got, `"openable":true`) {
		t.Errorf("agents %s", got)
	}
	// a roster that cannot be read must not take the questions down with it
	f.agentsErr = errors.New("roster down")
	if got := decode(f); got != "[]" {
		t.Errorf("a failed roster read should send [], got %s", got)
	}
}

// /api/waiting carries the project groups and the orphan questions beside the lists the chat reads, always as arrays
func TestHandlerWaitingCarriesProjects(t *testing.T) {
	f := handlerNewFake()
	empty := f.deps()
	empty.Waiting = func(context.Context) (WaitingList, error) { return WaitingList{}, nil }
	got := handlerWaitingFields(t, empty)
	if got["projects"] != "[]" || got["orphans"] != "[]" {
		t.Errorf("an empty list sent projects %s and orphans %s, want [] and []", got["projects"], got["orphans"])
	}

	joined := WaitingQuestion{Key: "ask:block:blk-t1", ORef: "block:blk-t1", AskId: "a1", Project: "channel"}
	orphan := WaitingQuestion{Key: "ask:block:blk-run", ORef: "block:blk-run", AskId: "a2", Project: "run"}
	d := f.deps()
	d.Waiting = func(context.Context) (WaitingList, error) {
		return WaitingList{Questions: []WaitingQuestion{joined, orphan}}, nil
	}
	f.agents = []ListedAgent{{Tab: "t1", Name: "docs", Project: "alpha", State: PhoneAsking, Since: 5, ORef: "block:blk-t1", Openable: true},
		{Tab: "t2", Name: "siem", Project: "beta", State: PhoneWorking, ORef: "block:blk-t2"}}
	rec := handlerDo(t, NewHandler(d), http.MethodGet, "/api/waiting", "", nil)
	var body struct {
		Questions []WaitingQuestion `json:"questions"`
		Orphans   []WaitingQuestion `json:"orphans"`
		Projects  []struct {
			Project string                       `json:"project"`
			Rows    []map[string]json.RawMessage `json:"rows"`
		} `json:"projects"`
	}
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &body) != nil {
		t.Fatalf("GET /api/waiting = %d %s", rec.Code, rec.Body.String())
	}
	// questions keeps every question, joined or not: the chat's inline ask reads it
	if len(body.Questions) != 2 || body.Questions[0].Project != "channel" {
		t.Errorf("questions %+v, want both, as they were", body.Questions)
	}
	if len(body.Orphans) != 1 || body.Orphans[0].AskId != "a2" {
		t.Errorf("orphans %+v, want the question no agent owns", body.Orphans)
	}
	if len(body.Projects) != 2 || body.Projects[0].Project != "alpha" || body.Projects[1].Project != "beta" {
		t.Fatalf("projects %+v, want alpha (asking) then beta", body.Projects)
	}
	row := body.Projects[0].Rows[0]
	if row["agent"] == nil || row["question"] == nil {
		t.Errorf("alpha row %v, want its agent and question", row)
	}
	if !strings.Contains(string(row["question"]), `"project":"alpha"`) {
		t.Errorf("the joined question %s, want the agent's project", row["question"])
	}
	row = body.Projects[1].Rows[0]
	if row["agent"] == nil {
		t.Errorf("beta row %v, want its agent", row)
	}
	if _, ok := row["question"]; ok {
		t.Errorf("a row with no question carries question: %s", row["question"])
	}

	// a roster that cannot be read leaves no group, and every question is an orphan: none is lost
	f.agentsErr = errors.New("roster down")
	got = handlerWaitingFields(t, d)
	if got["projects"] != "[]" || !strings.Contains(got["orphans"], `"askid":"a1"`) || !strings.Contains(got["orphans"], `"askid":"a2"`) {
		t.Errorf("a failed roster read sent projects %s and orphans %s, want [] and both questions", got["projects"], got["orphans"])
	}
}

func TestHandlerWaitingOpenableFlag(t *testing.T) {
	f := handlerNewFake()
	f.agents = []ListedAgent{{Tab: "t1", Name: "docs", State: PhoneIdle, Openable: true}, {Tab: "t2", Name: "scan", State: PhoneIdle}}
	rec := handlerDo(t, f.handler(), http.MethodGet, "/api/waiting", "", nil)
	var got struct {
		Agents []map[string]any `json:"agents"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || len(got.Agents) != 2 {
		t.Fatalf("GET /api/waiting = %d %s (err %v)", rec.Code, rec.Body.String(), err)
	}
	if got.Agents[0]["openable"] != true || got.Agents[1]["openable"] != false {
		t.Errorf("openable = %v and %v, want true and false", got.Agents[0]["openable"], got.Agents[1]["openable"])
	}
}

func handlerWaitingFields(t *testing.T, d Deps) map[string]string {
	t.Helper()
	rec := handlerDo(t, NewHandler(d), http.MethodGet, "/api/waiting", "", nil)
	var raw map[string]json.RawMessage
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &raw) != nil {
		t.Fatalf("GET /api/waiting = %d %s", rec.Code, rec.Body.String())
	}
	got := map[string]string{}
	for k, v := range raw {
		got[k] = string(v)
	}
	return got
}

func TestHandlerWaitingRuns(t *testing.T) {
	f := handlerNewFake()
	if got := handlerWaitingFields(t, f.deps())["runs"]; got != "[]" {
		t.Errorf("no runs should send [], got %s", got)
	}
	f.runs = []ListedRun{{
		Key: "dag-1", Name: "Phone agent list", NeedsYou: true,
		Workers: []RunWorkerRow{{Tab: "w1", Label: "Review: Roster", State: PhonePermission, Line: "Wants approval", Since: 9}},
	}}
	want := `[{"key":"dag-1","name":"Phone agent list","needsyou":true,"workers":[{"tab":"w1","label":"Review: Roster","state":"permission","line":"Wants approval","since":9}]}]`
	if got := handlerWaitingFields(t, f.deps())["runs"]; got != want {
		t.Errorf("runs = %s, want %s", got, want)
	}
	// a roster that cannot be read leaves the runs empty too
	f.agentsErr = errors.New("roster down")
	if got := handlerWaitingFields(t, f.deps())["runs"]; got != "[]" {
		t.Errorf("a failed roster read should send [] runs, got %s", got)
	}
	d := f.deps()
	d.Agents = nil
	if got := handlerWaitingFields(t, d)["runs"]; got != "[]" {
		t.Errorf("a handler with no roster dep should send [] runs, got %s", got)
	}
}

func TestHandlerWaitingPCFlag(t *testing.T) {
	f := handlerNewFake()
	both := f.deps()
	lockOnly, volumeOnly, neither := f.deps(), f.deps(), f.deps()
	lockOnly.PCVolume = nil
	volumeOnly.PCLock = nil
	neither.PCLock, neither.PCVolume = nil, nil
	for name, c := range map[string]struct {
		d    Deps
		want string
	}{"both": {both, "true"}, "lock only": {lockOnly, "false"}, "volume only": {volumeOnly, "false"}, "neither": {neither, "false"}} {
		if got := handlerWaitingFields(t, c.d)["pc"]; got != c.want {
			t.Errorf("%s: pc = %s, want %s", name, got, c.want)
		}
	}
}

// locked is the dep's answer, and null when there is no dep or its read fails, so the page says nothing then
func TestHandlerWaitingLocked(t *testing.T) {
	f := handlerNewFake()
	read := func(locked bool, err error) func(context.Context) (bool, error) {
		return func(context.Context) (bool, error) { return locked, err }
	}
	for name, c := range map[string]struct {
		dep  func(context.Context) (bool, error)
		want string
	}{
		"locked":    {read(true, nil), "true"},
		"unlocked":  {read(false, nil), "false"},
		"read fail": {read(true, errors.New("no session")), "null"},
		"no dep":    {nil, "null"},
	} {
		d := f.deps()
		d.PCLocked = c.dep
		if got := handlerWaitingFields(t, d)["locked"]; got != c.want {
			t.Errorf("%s: locked = %s, want %s", name, got, c.want)
		}
	}
}

// only a lines event carries an id, the byte offset after its last line; an id of 0 is still sent, and the
// agent and ended events leave the browser's last id alone
func TestHandlerStreamLinesCarryID(t *testing.T) {
	f := handlerNewFake()
	f.stream = func(_ context.Context, tab string, _ int64, sink StreamSink) error {
		if err := sink.Agent(ChatAgent{Tab: tab}); err != nil {
			return err
		}
		if err := sink.Lines(TranscriptChunk{Backlog: true}); err != nil {
			return err
		}
		if err := sink.Lines(TranscriptChunk{Lines: []string{"a"}, End: 1234567890123}); err != nil {
			return err
		}
		return &GoneError{Reason: EndExited}
	}
	_, br := handlerOpenStream(t, f.handler(), "tab-a")
	for i, want := range []struct{ name, id string }{{"agent", ""}, {"lines", "0"}, {"lines", "1234567890123"}, {"ended", ""}} {
		ev, err := handlerReadEvent(br)
		if err != nil || ev.name != want.name || ev.id != want.id {
			t.Fatalf("event %d = %+v (err %v), want %s with id %q", i, ev, err, want.name, want.id)
		}
	}
}

func TestHandlerStreamResumesFromLastEventID(t *testing.T) {
	for _, c := range []struct {
		header string
		want   int64
	}{
		{"", -1}, {"57", 57}, {"0", 0},
		// malformed or negative reads as no id: the backlog is then the last 200 lines
		{"abc", -1}, {"-3", -1}, {"12x", -1}, {"1.5", -1},
	} {
		f := handlerNewFake()
		froms := make(chan int64, 1)
		f.stream = func(_ context.Context, _ string, from int64, _ StreamSink) error {
			froms <- from
			return &GoneError{Reason: EndExited}
		}
		_, br := handlerOpenStreamFrom(t, f.handler(), "tab-a", c.header)
		if _, err := handlerReadEvent(br); err != nil {
			t.Fatalf("Last-Event-ID %q: %v", c.header, err)
		}
		select {
		case got := <-froms:
			if got != c.want {
				t.Errorf("Last-Event-ID %q: Stream got from %d, want %d", c.header, got, c.want)
			}
		case <-time.After(remoteTestTimeout):
			t.Fatalf("Last-Event-ID %q: Stream was not called", c.header)
		}
	}
}

// the routes this plan adds, with a body each takes
var handlerNewPosts = []struct{ path, body string }{
	{"/api/agents/tab-a/rename", `{"name":"x"}`},
	{"/api/agents/tab-a/wake", `{}`},
	{"/api/agents/tab-a/sleep", `{}`},
	{"/api/agents/tab-a/close", `{}`},
	{"/api/sessions/s1/resume", `{}`},
	{"/api/pc/lock", `{}`},
	{"/api/pc/volume", `{"step":"up"}`},
	{"/api/agents/new", handlerTestNewAgent},
}

func TestHandlerNewPostsNeedOriginAndJSON(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	for _, p := range handlerNewPosts {
		if rec := handlerDo(t, h, http.MethodPost, p.path, p.body, map[string]string{"Content-Type": "application/json"}); rec.Code != http.StatusForbidden {
			t.Errorf("POST %s without Origin: got %d, want 403", p.path, rec.Code)
		}
		form := map[string]string{"Content-Type": "application/x-www-form-urlencoded", "Origin": handlerTestOrigin}
		if rec := handlerDo(t, h, http.MethodPost, p.path, "step=up", form); rec.Code != http.StatusUnsupportedMediaType {
			t.Errorf("POST %s as a form: got %d, want 415", p.path, rec.Code)
		}
	}
	if len(f.managed) != 0 || len(f.sessionReq) != 0 || len(f.pcCalls) != 0 || len(f.newAgentReqs) != 0 {
		t.Fatalf("a refused post reached a dep: %+v", f)
	}
}

func TestHandlerManage(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	for _, c := range []struct{ act, body string }{{"rename", `{"name":"deploy"}`}, {"wake", `{}`}, {"sleep", `{"force":true}`}, {"close", ""}} {
		if rec := handlerPostJSON(t, h, "/api/agents/tab-a/"+c.act, c.body); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{}` {
			t.Errorf("%s: got %d %s, want 200 {}", c.act, rec.Code, rec.Body.String())
		}
	}
	want := []handlerManageCall{
		{"tab-a", ManageRequest{Act: ManageRename, Name: "deploy"}},
		{"tab-a", ManageRequest{Act: ManageWake}},
		{"tab-a", ManageRequest{Act: ManageSleep, Force: true}},
		{"tab-a", ManageRequest{Act: ManageClose}},
	}
	if !reflect.DeepEqual(f.managed, want) {
		t.Fatalf("Manage got %+v, want %+v", f.managed, want)
	}
	if rec := handlerPostJSON(t, h, "/api/agents/tab-a/rename", `not json`); rec.Code != http.StatusBadRequest || len(f.managed) != len(want) {
		t.Errorf("a malformed body: got %d, %d calls", rec.Code, len(f.managed))
	}

	f.manageRes = ManageResult{Background: []string{"npm run dev"}}
	if rec := handlerPostJSON(t, h, "/api/agents/tab-a/sleep", `{}`); strings.TrimSpace(rec.Body.String()) != `{"background":["npm run dev"]}` {
		t.Errorf("a sleep that asks first: got %s", rec.Body.String())
	}
	reason := `its session "a: b" did not come back`
	f.manageErr = fmt.Errorf("%w: %s", ErrWrongState, reason)
	rec := handlerPostJSON(t, h, "/api/agents/tab-a/wake", `{}`)
	var body map[string]string
	if rec.Code != http.StatusConflict || json.Unmarshal(rec.Body.Bytes(), &body) != nil || body["reason"] != reason {
		t.Errorf("a refusal: got %d %s, want 409 with the reason", rec.Code, rec.Body.String())
	}
	f.manageErr = &GoneError{Reason: EndExited}
	if rec := handlerPostJSON(t, h, "/api/agents/tab-a/close", `{}`); rec.Code != http.StatusGone {
		t.Errorf("a gone tab: got %d, want 410", rec.Code)
	}
}

func TestHandlerSessions(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	get := func(path string) *httptest.ResponseRecorder { return handlerDo(t, h, http.MethodGet, path, "", nil) }
	if rec := get("/api/sessions?q=+push+&cursor=c1"); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"sessions":[]}` {
		t.Errorf("no conversations: got %d %s, want an empty array", rec.Code, rec.Body.String())
	}
	if rec := get("/api/sessions/s1/transcript"); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"lines":[],"cursor":9}` {
		t.Errorf("lines: got %d %s", rec.Code, rec.Body.String())
	}
	get("/api/sessions/s1/transcript?before=40")
	for _, before := range []string{"-1", "x"} {
		if rec := get("/api/sessions/s1/transcript?before=" + before); rec.Code != http.StatusBadRequest {
			t.Errorf("before %s: got %d, want 400", before, rec.Code)
		}
	}
	if rec := handlerPostJSON(t, h, "/api/sessions/s1/resume", `{"text":" go on \n"}`); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"tab":"t-back"}` {
		t.Errorf("resume: got %d %s", rec.Code, rec.Body.String())
	}
	want := []string{`list "push" "c1"`, "lines s1 -1", "lines s1 40", `resume s1 "go on"`}
	if !slices.Equal(f.sessionReq, want) {
		t.Errorf("deps got %q, want %q", f.sessionReq, want)
	}
	f.sessionErr = &GoneError{Reason: EndExited}
	if rec := get("/api/sessions/s1/transcript"); rec.Code != http.StatusGone {
		t.Errorf("a conversation that is gone: got %d, want 410", rec.Code)
	}
}

func TestHandlerTranscript(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	get := func(query string) *httptest.ResponseRecorder {
		return handlerDo(t, h, http.MethodGet, "/api/agents/tab-a/transcript"+query, "", nil)
	}
	f.transcript = func(string, int64) (TranscriptChunk, error) {
		return TranscriptChunk{Lines: []string{`{"a":1}`, `{"b":2}`}, Cursor: 120, End: 999, Backlog: true}, nil
	}
	rec := get("?before=300")
	// only the lines and the cursor: End is internal and a page is never the stream's backlog
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"lines":["{\"a\":1}","{\"b\":2}"],"cursor":120}` {
		t.Fatalf("page: got %d %s", rec.Code, rec.Body.String())
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Errorf("Cache-Control %q", cc)
	}
	if want := []handlerTranscriptCall{{"tab-a", 300}}; !reflect.DeepEqual(f.transcriptCalls, want) {
		t.Fatalf("Transcript got %+v, want %+v", f.transcriptCalls, want)
	}

	// before 0 is a valid ask; an empty page sends [] and not null
	f.transcript = nil
	rec = get("?before=0")
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"lines":[],"cursor":0}` {
		t.Errorf("before=0: got %d %s", rec.Code, rec.Body.String())
	}

	calls := len(f.transcriptCalls)
	for _, query := range []string{"", "?before=", "?before=abc", "?before=-1", "?before=1.5", "?before=99999999999999999999", "?after=5"} {
		if rec := get(query); rec.Code != http.StatusBadRequest {
			t.Errorf("GET transcript%s: got %d %s, want 400", query, rec.Code, rec.Body.String())
		}
	}
	if len(f.transcriptCalls) != calls {
		t.Fatalf("a malformed ask reached Transcript: %+v", f.transcriptCalls[calls:])
	}

	f.transcript = func(string, int64) (TranscriptChunk, error) { return TranscriptChunk{}, &GoneError{Reason: EndExited} }
	if rec := get("?before=10"); rec.Code != http.StatusGone || strings.TrimSpace(rec.Body.String()) != `{"error":"gone","reason":"exited"}` {
		t.Errorf("gone: got %d %s, want 410 with the reason", rec.Code, rec.Body.String())
	}
	f.transcript = func(string, int64) (TranscriptChunk, error) { return TranscriptChunk{}, errors.New("read failed") }
	if rec := get("?before=10"); rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != `{"error":"read failed"}` {
		t.Errorf("failed read: got %d %s, want 500 with the error", rec.Code, rec.Body.String())
	}
}

func TestHandlerPC(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	if rec := handlerPostJSON(t, h, "/api/pc/lock", `{}`); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
		t.Fatalf("lock: got %d %s", rec.Code, rec.Body.String())
	}
	for _, step := range []string{"down", "mute", "up"} {
		if rec := handlerPostJSON(t, h, "/api/pc/volume", `{"step":"`+step+`"}`); rec.Code != http.StatusOK {
			t.Errorf("volume %s: got %d %s", step, rec.Code, rec.Body.String())
		}
	}
	if want := []string{"lock", "volume down", "volume mute", "volume up"}; !slices.Equal(f.pcCalls, want) {
		t.Fatalf("PC got %v, want %v", f.pcCalls, want)
	}

	// a step the page never sends is the page's bug: 400, and nothing presses a key
	for _, body := range []string{`{"step":"louder"}`, `{"step":"DOWN"}`, `{"step":""}`, `{}`, `not json`} {
		if rec := handlerPostJSON(t, h, "/api/pc/volume", body); rec.Code != http.StatusBadRequest {
			t.Errorf("volume %s: got %d %s, want 400", body, rec.Code, rec.Body.String())
		}
	}
	if len(f.pcCalls) != 4 {
		t.Fatalf("a bad step reached PCVolume: %v", f.pcCalls[4:])
	}

	f.pcLockErr = errors.New("LockWorkStation failed: access denied")
	if rec := handlerPostJSON(t, h, "/api/pc/lock", `{}`); rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != `{"error":"LockWorkStation failed: access denied"}` {
		t.Errorf("failed lock: got %d %s, want 500 with the error", rec.Code, rec.Body.String())
	}
	f.pcVolumeErr = errors.New("volume key refused")
	if rec := handlerPostJSON(t, h, "/api/pc/volume", `{"step":"mute"}`); rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != `{"error":"volume key refused"}` {
		t.Errorf("failed volume: got %d %s, want 500 with the error", rec.Code, rec.Body.String())
	}
}

// a handler built without one of the new deps answers 501 on its route instead of panicking
func TestHandlerNilDepsAnswer501(t *testing.T) {
	for _, c := range []struct {
		name, method, path, body string
		clear                    func(*Deps)
	}{
		{"Manage", http.MethodPost, "/api/agents/tab-a/sleep", `{}`, func(d *Deps) { d.Manage = nil }},
		{"Sessions", http.MethodGet, "/api/sessions", "", func(d *Deps) { d.Sessions = nil }},
		{"SessionLines", http.MethodGet, "/api/sessions/s1/transcript", "", func(d *Deps) { d.SessionLines = nil }},
		{"SessionResume", http.MethodPost, "/api/sessions/s1/resume", `{}`, func(d *Deps) { d.SessionResume = nil }},
		{"Transcript", http.MethodGet, "/api/agents/tab-a/transcript?before=0", "", func(d *Deps) { d.Transcript = nil }},
		{"PCLock", http.MethodPost, "/api/pc/lock", `{}`, func(d *Deps) { d.PCLock = nil }},
		{"PCVolume", http.MethodPost, "/api/pc/volume", `{"step":"up"}`, func(d *Deps) { d.PCVolume = nil }},
		// the nil dep wins over a bad step: the computer cannot do any of it
		{"PCVolume with a bad step", http.MethodPost, "/api/pc/volume", `{"step":"louder"}`, func(d *Deps) { d.PCVolume = nil }},
		{"Projects", http.MethodGet, "/api/projects", "", func(d *Deps) { d.Projects = nil }},
		{"NewAgent", http.MethodPost, "/api/agents/new", handlerTestNewAgent, func(d *Deps) { d.NewAgent = nil }},
		// the nil dep wins over a blank goal
		{"NewAgent with a blank goal", http.MethodPost, "/api/agents/new", `{"path":"p","goal":"","model":""}`, func(d *Deps) { d.NewAgent = nil }},
	} {
		d := handlerNewFake().deps()
		c.clear(&d)
		rec := handlerDo(t, NewHandler(d), c.method, c.path, c.body, map[string]string{"Content-Type": "application/json", "Origin": handlerTestOrigin})
		if rec.Code != http.StatusNotImplemented || strings.TrimSpace(rec.Body.String()) != `{"error":"Not supported on this computer"}` {
			t.Errorf("nil %s: got %d %s, want 501", c.name, rec.Code, rec.Body.String())
		}
	}
}

// remoteDeps is what the running phone listener is built from: every route needs its dep, and the PC ones
// are wired only where the platform supports them.
func TestRemoteDepsWiresEveryRoute(t *testing.T) {
	d := remoteDeps(Config{Provider: ProviderTailscale}, context.Background())
	for name, wired := range map[string]bool{
		"Static": d.Static != nil, "Verify": d.Verify != nil, "Waiting": d.Waiting != nil, "Answer": d.Answer != nil,
		"Off": d.Off != nil, "Subscribe": d.Subscribe != nil, "Agents": d.Agents != nil,
		"Stream": d.Stream != nil, "Act": d.Act != nil, "Manage": d.Manage != nil,
		"Sessions": d.Sessions != nil, "SessionLines": d.SessionLines != nil, "SessionResume": d.SessionResume != nil, "Transcript": d.Transcript != nil,
		"Projects": d.Projects != nil, "NewAgent": d.NewAgent != nil,
	} {
		if !wired {
			t.Errorf("remoteDeps leaves %s unset", name)
		}
	}
	if (d.PCLock != nil) != pcSupported || (d.PCVolume != nil) != pcSupported {
		t.Errorf("PCLock set %v, PCVolume set %v, want both %v (pcSupported)", d.PCLock != nil, d.PCVolume != nil, pcSupported)
	}
}

func TestHandlerProjects(t *testing.T) {
	f := handlerNewFake()
	h := f.handler()
	get := func() *httptest.ResponseRecorder { return handlerDo(t, h, http.MethodGet, "/api/projects", "", nil) }

	f.projects = NewAgentOptions{
		Projects: []ProjectChoice{{Name: "arcterm", Path: `D:\work\arcterm`, LastActive: 1764400000000, Model: "opus"}},
		Models:   []ModelChoice{{Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}},
		Quota:    "5-hour window 72% used, resets at 18:40. This agent starts anyway.",
	}
	rec := get()
	want := `{"projects":[{"name":"arcterm","path":"D:\\work\\arcterm","lastactive":1764400000000,"model":"opus"}],` +
		`"models":[{"id":"opus","label":"Opus"},{"id":"sonnet","label":"Sonnet"}],` +
		`"quota":"5-hour window 72% used, resets at 18:40. This agent starts anyway."}`
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != want {
		t.Fatalf("projects: got %d %s, want 200 %s", rec.Code, rec.Body.String(), want)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Errorf("Cache-Control %q, want no-store: the list changes as the desk is used", cc)
	}

	// empty lists are arrays, never null, so the page can map them
	f.projects = NewAgentOptions{}
	rec = get()
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"projects":[],"models":[],"quota":""}` {
		t.Errorf("empty projects: got %d %s, want 200 with [] lists", rec.Code, rec.Body.String())
	}

	f.projectsErr = errors.New("project list unreadable")
	rec = get()
	if rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != `{"error":"project list unreadable"}` {
		t.Errorf("failing hook: got %d %s, want 500 with the error", rec.Code, rec.Body.String())
	}
}

func TestHandlerNewAgent(t *testing.T) {
	post := func(f *handlerFake, body string) *httptest.ResponseRecorder {
		return handlerPostJSON(t, f.handler(), "/api/agents/new", body)
	}

	t.Run("a ready agent answers 200 with its tab", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgent = NewAgentResult{Tab: "t-new", Ready: true}
		rec := post(f, handlerTestNewAgent)
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"tab":"t-new","ready":true}` {
			t.Fatalf("got %d %s, want 200 with the tab ready", rec.Code, rec.Body.String())
		}
		if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
			t.Errorf("Cache-Control %q", cc)
		}
		if want := []NewAgentRequest{{Path: `D:\work\arcterm`, Goal: "fix the flaky test", Model: "opus"}}; !reflect.DeepEqual(f.newAgentReqs, want) {
			t.Errorf("NewAgent got %+v, want %+v", f.newAgentReqs, want)
		}
	})

	t.Run("a tab made but not ready is still 200", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgent = NewAgentResult{Tab: "t-late", Reason: "it is still starting"}
		rec := post(f, handlerTestNewAgent)
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"tab":"t-late","ready":false,"reason":"it is still starting"}` {
			t.Errorf("got %d %s, want 200 with ready false and the reason", rec.Code, rec.Body.String())
		}
	})

	t.Run("the goal is trimmed before the dep sees it", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgent = NewAgentResult{Tab: "t-new", Ready: true}
		post(f, `{"path":"p","goal":"  fix it \n\n","model":""}`)
		if len(f.newAgentReqs) != 1 || f.newAgentReqs[0].Goal != "fix it" {
			t.Errorf("NewAgent got %+v, want the trimmed goal", f.newAgentReqs)
		}
	})

	t.Run("the goal's limit is 16 KiB of the trimmed goal", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgent = NewAgentResult{Tab: "t-new", Ready: true}
		atLimit := strings.Repeat("a", 16*1024)
		if rec := post(f, `{"path":"p","goal":" `+atLimit+` ","model":""}`); rec.Code != http.StatusOK {
			t.Errorf("a goal of exactly 16 KiB: got %d %s, want 200", rec.Code, rec.Body.String())
		}
		rec := post(f, `{"path":"p","goal":"`+atLimit+`a","model":""}`)
		if rec.Code != http.StatusBadRequest || strings.TrimSpace(rec.Body.String()) != `{"error":"goal is too long: 16385 bytes, at most 16384"}` {
			t.Errorf("a goal over 16 KiB: got %d %s, want 400 naming the sizes", rec.Code, rec.Body.String())
		}
		if len(f.newAgentReqs) != 1 {
			t.Errorf("an over-long goal reached the dep: %d calls", len(f.newAgentReqs))
		}
	})

	t.Run("a bad body is 400 and the dep never runs", func(t *testing.T) {
		for _, c := range []struct{ name, body, want string }{
			{"an empty goal", `{"path":"p","goal":"","model":""}`, "goal is required"},
			{"no goal", `{"path":"p","model":""}`, "goal is required"},
			{"a goal of whitespace", `{"path":"p","goal":" \n\t ","model":""}`, "goal is required"},
			{"not json", `not json`, "malformed body"},
			{"a cut-off body", `{"path":"p","goal":"x"`, "malformed body"},
			{"a goal that is not text", `{"path":"p","goal":5}`, "malformed body"},
			{"an empty body", ``, "malformed body"},
		} {
			f := handlerNewFake()
			rec := post(f, c.body)
			if rec.Code != http.StatusBadRequest || strings.TrimSpace(rec.Body.String()) != `{"error":"`+c.want+`"}` {
				t.Errorf("%s: got %d %s, want 400 %q", c.name, rec.Code, rec.Body.String(), c.want)
			}
			if len(f.newAgentReqs) != 0 {
				t.Errorf("%s reached the dep: %+v", c.name, f.newAgentReqs)
			}
		}
	})

	t.Run("a request the dep refuses as wrong is 400 with its reason", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgentErr = fmt.Errorf("%w: %q is not one of the listed projects", ErrNewAgentInput, `D:\other`)
		rec := post(f, handlerTestNewAgent)
		var body map[string]string
		if rec.Code != http.StatusBadRequest || json.Unmarshal(rec.Body.Bytes(), &body) != nil ||
			!reflect.DeepEqual(body, map[string]string{"error": `"D:\\other" is not one of the listed projects`}) {
			t.Errorf("got %d %s, want 400 with the reason after the sentinel", rec.Code, rec.Body.String())
		}
	})

	t.Run("a failed create is 500 with the reason", func(t *testing.T) {
		f := handlerNewFake()
		f.newAgentErr = errors.New("arcterm has no window open on the PC. Open a window there, then press Start agent again.")
		rec := post(f, handlerTestNewAgent)
		var body map[string]string
		if rec.Code != http.StatusInternalServerError || json.Unmarshal(rec.Body.Bytes(), &body) != nil ||
			!reflect.DeepEqual(body, map[string]string{"error": "not started", "reason": f.newAgentErr.Error()}) {
			t.Errorf("got %d %s, want 500 not started with the reason", rec.Code, rec.Body.String())
		}
	})
}
