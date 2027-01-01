// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// followEnv follows machines with short waits and hands each thing they say to the returned channel. The follows are
// ended, and their goroutines waited out, before newTestEnv puts its fakes back.
func followEnv(t *testing.T) (*testEnv, chan wshrpc.PeerAgents) {
	t.Helper()
	env := newTestEnv(t)
	said := make(chan wshrpc.PeerAgents, 64)
	prev := []time.Duration{liveBeat, liveQuiet, liveFirst, liveSettle, liveRetryMin, liveRetryMax, liveOldRetry}
	liveBeat, liveQuiet, liveFirst, liveSettle = 30*time.Millisecond, 400*time.Millisecond, 400*time.Millisecond, 5*time.Millisecond
	liveRetryMin, liveRetryMax, liveOldRetry = 10*time.Millisecond, 20*time.Millisecond, 20*time.Millisecond
	LiveHook = func(p wshrpc.PeerAgents) { said <- p }
	t.Cleanup(func() {
		stopFollowing()
		LiveHook = nil
		liveBeat, liveQuiet, liveFirst, liveSettle = prev[0], prev[1], prev[2], prev[3]
		liveRetryMin, liveRetryMax, liveOldRetry = prev[4], prev[5], prev[6]
	})
	return env, said
}

// stopFollowing ends the follows. A test defers it: a httptest server's Close, a cleanup, waits for the live requests.
func stopFollowing() {
	Off()
	cur.live.done.Wait()
}

func nextSaid(t *testing.T, said chan wshrpc.PeerAgents) wshrpc.PeerAgents {
	t.Helper()
	select {
	case p := <-said:
		return p
	case <-time.After(5 * time.Second):
		t.Fatal("the machine said nothing")
		return wshrpc.PeerAgents{}
	}
}

func TestFollowSendsEachChange(t *testing.T) {
	env, said := followEnv(t)
	defer stopFollowing()
	serverTestHooks(t)
	var state atomic.Value
	state.Store(wshrpc.AgentsState_Working)
	ListHook = func(context.Context) ([]wshrpc.AgentInfo, error) {
		return []wshrpc.AgentInfo{{TabId: "2e6f935f", State: state.Load().(string)}}, nil
	}
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	first := nextSaid(t, said)
	if !first.Live || len(first.Agents) != 1 || first.Agents[0].State != "working" || first.Agents[0].Machine != "desktop-winbox1" {
		t.Fatalf("first: %+v", first)
	}
	// beats pass with nothing changed: nothing is said
	time.Sleep(4 * liveBeat)
	if len(said) != 0 {
		t.Fatalf("said %+v with nothing changed", <-said)
	}
	state.Store(wshrpc.AgentsState_Idle)
	Changed()
	if p := nextSaid(t, said); p.Agents[0].State != "idle" {
		t.Fatalf("after the change: %+v", p)
	}
	if got := Live(); len(got) != 1 || got[0].Agents[0].State != "idle" {
		t.Errorf("Live: %+v", got)
	}
	Off()
	if got := Live(); len(got) != 0 {
		t.Errorf("the port is off and still follows %+v", got)
	}
}

func TestFollowSaysOnceThatAMachineIsGoneAndComesBack(t *testing.T) {
	env, said := followEnv(t)
	defer stopFollowing()
	serverTestHooks(t)
	up := peerServer(t, "desktop-winbox1")
	var down atomic.Bool
	down.Store(true)
	front := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		r.Header.Set("Tailscale-User-Login", testOwner)
		up.Config.Handler.ServeHTTP(w, r)
	}))
	t.Cleanup(front.Close)
	env.urls["desktop-winbox1"] = front.URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if p := nextSaid(t, said); p.Live || !strings.Contains(p.Err, "502") {
		t.Fatalf("gone: %+v", p)
	}
	time.Sleep(5 * liveRetryMax)
	if len(said) != 0 {
		t.Fatalf("the same failure was said again: %+v", <-said)
	}
	down.Store(false)
	if p := nextSaid(t, said); !p.Live || p.Err != "" {
		t.Fatalf("back: %+v", p)
	}
}

// A read that got no answer leaves an open page on its failure, and a machine whose agents did not change has nothing
// new to say: its next line, an empty beat too, says its roster again, once, so the page reads again.
func TestFollowSaysItAgainAfterAReadGotNoAnswer(t *testing.T) {
	env, said := followEnv(t)
	defer stopFollowing()
	serverTestHooks(t)
	var stalled, refuses atomic.Bool
	ReadHook = func(ctx context.Context, tab string, _ *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
		if stalled.Load() {
			<-ctx.Done()
			return nil, ctx.Err()
		}
		if refuses.Load() {
			return nil, errors.New("no agent " + tab)
		}
		return &wshrpc.CommandAgentsReadRtnData{TabId: tab, Answer: "42"}, nil
	}
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	first := nextSaid(t, said)

	refuses.Store(true)
	if _, err := Read(context.Background(), "desktop-winbox1", "2e6f935f", nil); err == nil || !strings.Contains(err.Error(), "no agent") {
		t.Fatalf("a refusal: %v", err)
	}
	time.Sleep(4 * liveBeat)
	if len(said) != 0 {
		t.Fatalf("a refusal is an answer, and it said %+v again", <-said)
	}

	readTimeout = 20 * time.Millisecond
	stalled.Store(true)
	if _, err := Read(context.Background(), "desktop-winbox1", "2e6f935f", nil); err == nil || !strings.Contains(err.Error(), "could not be reached") {
		t.Fatalf("a read with no answer: %v", err)
	}
	if p := nextSaid(t, said); !p.Live || !reflect.DeepEqual(p, first) {
		t.Fatalf("after the read: %+v, want %+v", p, first)
	}
	time.Sleep(4 * liveBeat)
	if len(said) != 0 {
		t.Fatalf("one failed read, and it said %+v a second time", <-said)
	}
}

func TestFollowDropsASilentConnection(t *testing.T) {
	env, said := followEnv(t)
	defer stopFollowing()
	var calls atomic.Int32
	silent := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	t.Cleanup(silent.Close)
	liveFirst = 50 * time.Millisecond
	env.urls["desktop-winbox1"] = silent.URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	if p := nextSaid(t, said); !strings.Contains(p.Err, "no answer") {
		t.Fatalf("silent: %+v", p)
	}
	for deadline := time.Now().Add(5 * time.Second); calls.Load() < 2; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("it was not tried again")
		}
	}
}

func TestFollowLeavesAnOldBuildToTheReads(t *testing.T) {
	env, said := followEnv(t)
	defer stopFollowing()
	var calls atomic.Int32
	old := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		http.NotFound(w, r)
	}))
	t.Cleanup(old.Close)
	env.urls["desktop-winbox1"] = old.URL
	env.writeFile(t, peerFile{Known: []string{"desktop-winbox1"}})
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(5 * time.Second); calls.Load() < 2; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("it was not tried again")
		}
	}
	if len(said) != 0 || len(Live()) != 0 {
		t.Errorf("an old build is not offline: said %d, live %+v", len(said), Live())
	}
}

func TestServerAnswer(t *testing.T) {
	serverTestHooks(t)
	prev := AnswerHook
	t.Cleanup(func() { AnswerHook = prev })
	var got AnswerRequest
	AnswerHook = func(_ context.Context, req AnswerRequest) error { got = req; return nil }
	h := Handler(testOwner, "mac")
	w := serverRequest(h, http.MethodPost, PathAnswer, testOwner, `{"tab":"t1","askid":"a1","answers":[{"selectedindexes":[1]}]}`)
	if w.Code != http.StatusOK || got.Tab != "t1" || got.AskId != "a1" || len(got.Answers) != 1 || got.Answers[0].SelectedIndexes[0] != 1 {
		t.Errorf("answer: %d %+v", w.Code, got)
	}
	for _, path := range []string{PathAnswer, PathLive, PathFiles, PathPermit, PathStart, PathFollow} {
		if w := serverRequest(h, http.MethodPost, path, "other@example.com", `{"tab":"t1","askid":"a1"}`); w.Code != http.StatusForbidden {
			t.Errorf("%s as another login: %d", path, w.Code)
		}
	}
	if w := serverRequest(h, http.MethodPost, PathAnswer, testOwner, `{"tab":"t1"}`); w.Code != http.StatusBadRequest {
		t.Errorf("an answer that names no question: %d", w.Code)
	}
}

func TestServerFiles(t *testing.T) {
	serverTestHooks(t)
	prev := FilesHook
	t.Cleanup(func() { FilesHook = prev })
	var got FilesRequest
	FilesHook = func(_ context.Context, req FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
		got = req
		return &wshrpc.CommandPeerAgentsFilesRtnData{Cwd: "/w"}, nil
	}
	h := Handler(testOwner, "mac")
	w := serverRequest(h, http.MethodPost, PathFiles, testOwner, `{"tab":"t1","what":"file","path":"a.go"}`)
	if w.Code != http.StatusOK || got != (FilesRequest{Tab: "t1", What: "file", Path: "a.go"}) || !strings.Contains(w.Body.String(), `"/w"`) {
		t.Errorf("files: %d %+v %s", w.Code, got, w.Body)
	}
	if w := serverRequest(h, http.MethodPost, PathFiles, testOwner, `{"what":"list"}`); w.Code != http.StatusBadRequest {
		t.Errorf("a read that names no agent: %d", w.Code)
	}
}

// a machine from before a kind of read refuses it by name, which says nothing to the person
func TestFilesOfAnOlderMachine(t *testing.T) {
	serverTestHooks(t)
	prev := FilesHook
	t.Cleanup(func() { FilesHook = prev })
	FilesHook = func(_ context.Context, req FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
		if req.Path == "gone" {
			return nil, errors.New("there is no file")
		}
		return nil, UnknownRead(req.What)
	}
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	defer Off()
	_, err := Files(context.Background(), "desktop-winbox1", FilesRequest{Tab: "t1", What: wshrpc.PeerFiles_Raw})
	if err == nil || !strings.Contains(err.Error(), "older arcterm") {
		t.Errorf("an unknown read: %v", err)
	}
	_, err = Files(context.Background(), "desktop-winbox1", FilesRequest{Tab: "t1", What: wshrpc.PeerFiles_Raw, Path: "gone"})
	if err == nil || err.Error() != "there is no file" {
		t.Errorf("a refusal of its own: %v", err)
	}
}

func TestServerPermitAndStart(t *testing.T) {
	serverTestHooks(t)
	prevPermit, prevList, prevStart := PermitHook, StartOptionsHook, StartHook
	t.Cleanup(func() { PermitHook, StartOptionsHook, StartHook = prevPermit, prevList, prevStart })
	var permit PermitRequest
	var start StartRequest
	PermitHook = func(_ context.Context, req PermitRequest) error { permit = req; return nil }
	StartOptionsHook = func(context.Context) (*wshrpc.PeerStartOptions, error) {
		return &wshrpc.PeerStartOptions{Projects: []wshrpc.PeerStartProject{{Name: "arcterm", Path: "/a"}}}, nil
	}
	StartHook = func(_ context.Context, req StartRequest) (*wshrpc.CommandPeerAgentsStartRtnData, error) {
		start = req
		return &wshrpc.CommandPeerAgentsStartRtnData{Tab: "new"}, nil
	}
	h := Handler(testOwner, "mac")
	if w := serverRequest(h, http.MethodPost, PathPermit, testOwner, `{"tab":"t1","id":"p1","allow":true}`); w.Code != http.StatusOK || permit != (PermitRequest{Tab: "t1", Id: "p1", Allow: true}) {
		t.Errorf("permit: %d %+v", w.Code, permit)
	}
	if w := serverRequest(h, http.MethodPost, PathPermit, testOwner, `{"tab":"t1","allow":true}`); w.Code != http.StatusBadRequest {
		t.Errorf("an Allow that names no prompt: %d", w.Code)
	}
	if w := serverRequest(h, http.MethodGet, PathStart, testOwner, ""); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"arcterm"`) || start.Path != "" {
		t.Errorf("options: %d %s", w.Code, w.Body)
	}
	if w := serverRequest(h, http.MethodPost, PathStart, testOwner, `{"path":"/a","goal":"x"}`); w.Code != http.StatusOK || start != (StartRequest{Path: "/a", Goal: "x"}) || !strings.Contains(w.Body.String(), `"new"`) {
		t.Errorf("start: %d %+v %s", w.Code, start, w.Body)
	}
}

func TestServerFilesZipped(t *testing.T) {
	serverTestHooks(t)
	prev := FilesHook
	t.Cleanup(func() { FilesHook = prev })
	paths := make([]string, 5000)
	for i := range paths {
		paths[i] = fmt.Sprintf("src/some/folder/file-%d.ts", i)
	}
	FilesHook = func(context.Context, FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
		return &wshrpc.CommandPeerAgentsFilesRtnData{List: &wshrpc.CommandGitListFilesRtnData{Files: paths, IsRepo: true}}, nil
	}
	env := newTestEnv(t)
	env.urls["desktop-winbox1"] = peerServer(t, "desktop-winbox1").URL
	if _, err := On(); err != nil {
		t.Fatal(err)
	}
	defer Off()
	out, err := Files(context.Background(), "desktop-winbox1", FilesRequest{Tab: "t1", What: wshrpc.PeerFiles_List})
	if err != nil || len(out.List.Files) != len(paths) || out.List.Files[4999] != paths[4999] {
		t.Fatalf("list: %v", err)
	}
	h := Handler(testOwner, "mac")
	plain := serverRequest(h, http.MethodPost, PathFiles, testOwner, `{"tab":"t1","what":"list"}`)
	if plain.Header().Get("Content-Encoding") != "" || !strings.HasPrefix(plain.Body.String(), "{") {
		t.Error("a caller that takes no gzip got it")
	}
}
