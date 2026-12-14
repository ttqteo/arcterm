// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidebarreview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// useTempStore points the package's store at a file in a temp dir for the test, and gives back that file's path.
func useTempStore(t *testing.T) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), storeFileName)
	oldPath, oldStore := storePath, theStore
	storePath = func() string { return file }
	theStore = &store{}
	t.Cleanup(func() { storePath, theStore = oldPath, oldStore })
	return file
}

// useClock stops the store's clock at start for the test, and gives back the function that moves it.
func useClock(t *testing.T, start time.Time) (set func(time.Time)) {
	t.Helper()
	cur := start
	old := now
	now = func() time.Time { return cur }
	t.Cleanup(func() { now = old })
	return func(at time.Time) { cur = at }
}

// the transcript records a read looks at, in the shape Claude Code writes them
func userRecord(t *testing.T, text string) string {
	t.Helper()
	b, err := json.Marshal(text)
	if err != nil {
		t.Fatal(err)
	}
	return `{"type":"user","timestamp":"2026-12-14T10:00:00.000Z","origin":{"kind":"human"},"message":{"role":"user","content":` + string(b) + `}}`
}

func assistantRecord(t *testing.T, text string) string {
	t.Helper()
	b, err := json.Marshal(text)
	if err != nil {
		t.Fatal(err)
	}
	return `{"type":"assistant","timestamp":"2026-12-14T10:00:01.000Z","message":{"role":"assistant","content":[{"type":"text","text":` + string(b) + `}]}}`
}

const toolUseRecord = `{"type":"assistant","timestamp":"2026-12-14T10:00:01.000Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}`

// writeTranscript writes a transcript of one turn (a prompt and its answer) and gives its path.
func writeTranscript(t *testing.T, dir, name string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	body := userRecord(t, "Fix the login race in "+name) + "\n" + assistantRecord(t, "Fixed it in "+name) + "\n"
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

// appendTurn adds one more turn, so the file grows.
func appendTurn(t *testing.T, path string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(userRecord(t, "And one more thing") + "\n" + assistantRecord(t, "Done that too") + "\n"); err != nil {
		t.Fatal(err)
	}
}

func fileSize(t *testing.T, path string) int64 {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Size()
}

func claudeAgent(id, path string) wshrpc.SidebarReviewAgent {
	return wshrpc.SidebarReviewAgent{Id: id, TranscriptPath: path, Harness: "claude", Title: "agent " + id, State: "idle", AgeMs: 3_600_000}
}

// collector keeps what a review emits, safe to read while the review runs.
type collector struct {
	mu  sync.Mutex
	res []wshrpc.SidebarReviewResult
}

func (c *collector) emit(r wshrpc.SidebarReviewResult) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.res = append(c.res, r)
}

func (c *collector) all() []wshrpc.SidebarReviewResult {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.res)
}

func (c *collector) ids() []string {
	var ids []string
	for _, r := range c.all() {
		ids = append(ids, r.Id)
	}
	return ids
}

func (c *collector) byID(t *testing.T, id string) wshrpc.SidebarReviewResult {
	t.Helper()
	for _, r := range c.all() {
		if r.Id == id {
			return r
		}
	}
	t.Fatalf("no result for %q in %v", id, c.ids())
	return wshrpc.SidebarReviewResult{}
}

// stubRunner stands in for study.RunHeadless: it counts calls and how many ran at once, and answers through fn.
type stubRunner struct {
	mu          sync.Mutex
	calls       int
	inFlight    int
	maxInFlight int
	// fn answers the n-th call (from 1); nil answers a close with a numbered summary
	fn func(ctx context.Context, n int, prompt string) (string, error)
}

func (s *stubRunner) run(ctx context.Context, system, prompt string) (string, error) {
	s.mu.Lock()
	s.calls++
	n := s.calls
	s.inFlight++
	s.maxInFlight = max(s.maxInFlight, s.inFlight)
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.inFlight--
		s.mu.Unlock()
	}()
	if s.fn != nil {
		return s.fn(ctx, n, prompt)
	}
	return fmt.Sprintf("SUMMARY: answer %d\nSUGGEST: close", n), nil
}

func (s *stubRunner) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.calls
}

func review(t *testing.T, agents []wshrpc.SidebarReviewAgent, s *stubRunner) (*collector, Stats) {
	t.Helper()
	c := &collector{}
	stats := Review(context.Background(), agents, s.run, c.emit)
	return c, stats
}

func TestReviewAnswersWithoutACallFirst(t *testing.T) {
	useTempStore(t)
	dir := t.TempDir()
	pathA := writeTranscript(t, dir, "a.jsonl")
	pathB := writeTranscript(t, dir, "b.jsonl")
	pathKept := writeTranscript(t, dir, "kept.jsonl")
	pathCached := writeTranscript(t, dir, "cached.jsonl")
	pathCodex := writeTranscript(t, dir, "codex.jsonl")
	if err := Keep([]string{pathKept}); err != nil {
		t.Fatal(err)
	}
	if err := theStore.putRead(pathCached, fileSize(t, pathCached), "cached summary", "close"); err != nil {
		t.Fatal(err)
	}
	codex := claudeAgent("codex", pathCodex)
	codex.Harness = "codex"
	noTranscript := claudeAgent("none", "")
	missingFile := claudeAgent("gone", filepath.Join(dir, "gone.jsonl"))
	// the two reads are the first and the last agent, so "before any read" is more than the input order
	agents := []wshrpc.SidebarReviewAgent{
		claudeAgent("a", pathA), noTranscript, claudeAgent("kept", pathKept), codex, claudeAgent("cached", pathCached),
		missingFile, claudeAgent("b", pathB),
	}

	c := &collector{}
	var mu sync.Mutex
	var emittedAtCall []int
	s := &stubRunner{fn: func(ctx context.Context, n int, prompt string) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		emittedAtCall = append(emittedAtCall, len(c.all()))
		return "SUMMARY: read now\nSUGGEST: keep", nil
	}}
	stats := Review(context.Background(), agents, s.run, c.emit)

	ids := c.ids()
	if want := []string{"none", "kept", "codex", "cached", "gone"}; !slices.Equal(ids[:5], want) {
		t.Fatalf("the agents that need no call come first, in input order: got %v, want %v then the reads", ids[:5], want)
	}
	rest := slices.Clone(ids[5:])
	slices.Sort(rest)
	if !slices.Equal(rest, []string{"a", "b"}) {
		t.Fatalf("after them, the two reads: got %v", ids[5:])
	}
	if len(emittedAtCall) != 2 || emittedAtCall[0] != 5 || emittedAtCall[1] != 5 {
		t.Fatalf("a read started before the five answers were out: emitted at each call = %v", emittedAtCall)
	}
	if r := c.byID(t, "none"); r.Status != wshrpc.SidebarReview_Empty || r.Suggest != "keep" {
		t.Fatalf("no transcript: %+v", r)
	}
	if r := c.byID(t, "gone"); r.Status != wshrpc.SidebarReview_Empty {
		t.Fatalf("transcript file missing: %+v", r)
	}
	if r := c.byID(t, "kept"); r.Status != wshrpc.SidebarReview_Kept || r.Summary != "" {
		t.Fatalf("kept with nothing cached: %+v", r)
	}
	if r := c.byID(t, "codex"); r.Status != wshrpc.SidebarReview_Skipped || r.Suggest != "keep" || r.Summary != "" {
		t.Fatalf("not a Claude agent: %+v", r)
	}
	if r := c.byID(t, "cached"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "cached summary" || r.Suggest != "close" {
		t.Fatalf("a cache hit: %+v", r)
	}
	for _, id := range []string{"a", "b"} {
		if r := c.byID(t, id); r.Status != wshrpc.SidebarReview_Read || r.Summary != "read now" || r.Suggest != "keep" {
			t.Fatalf("read %s: %+v", id, r)
		}
	}
	if s.count() != 2 {
		t.Fatalf("calls: %d, want 2", s.count())
	}
	want := Stats{Agents: 7, Kept: 1, Skipped: 1, Empty: 2, Cached: 1, Read: 2}
	if stats != want {
		t.Fatalf("stats: got %+v, want %+v", stats, want)
	}
}

func TestReviewRunsAtMostTwoCalls(t *testing.T) {
	useTempStore(t)
	dir := t.TempDir()
	var agents []wshrpc.SidebarReviewAgent
	for i := range 5 {
		id := fmt.Sprintf("agent-%d", i)
		agents = append(agents, claudeAgent(id, writeTranscript(t, dir, id+".jsonl")))
	}
	// the first two calls wait for each other, so a review that ran them one at a time fails here, not by luck
	var arrived atomic.Int32
	both := make(chan struct{})
	s := &stubRunner{fn: func(ctx context.Context, n int, prompt string) (string, error) {
		if arrived.Add(1) == 2 {
			close(both)
		}
		select {
		case <-both:
		case <-time.After(5 * time.Second):
			return "", errors.New("the second call never started")
		}
		time.Sleep(10 * time.Millisecond)
		return "SUMMARY: ok\nSUGGEST: keep", nil
	}}
	c, stats := review(t, agents, s)
	if s.maxInFlight != 2 {
		t.Fatalf("most calls at once: %d, want exactly 2", s.maxInFlight)
	}
	if s.count() != 5 || stats.Read != 5 {
		t.Fatalf("calls: %d, read: %d, want 5 and 5 (results %+v)", s.count(), stats.Read, c.all())
	}
	for _, r := range c.all() {
		if r.Status != wshrpc.SidebarReview_Read {
			t.Fatalf("result: %+v", r)
		}
	}
}

func TestReviewCachesBySize(t *testing.T) {
	useTempStore(t)
	path := writeTranscript(t, t.TempDir(), "s.jsonl")
	agents := []wshrpc.SidebarReviewAgent{claudeAgent("a", path)}
	s := &stubRunner{}

	c, _ := review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "answer 1" || s.count() != 1 {
		t.Fatalf("first review: %+v after %d calls", r, s.count())
	}
	c, stats := review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "answer 1" || r.Suggest != "close" {
		t.Fatalf("unchanged transcript: %+v", r)
	}
	if s.count() != 1 || stats.Cached != 1 || stats.Read != 0 {
		t.Fatalf("an unchanged transcript made a call: %d calls, stats %+v", s.count(), stats)
	}

	appendTurn(t, path)
	c, _ = review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "answer 2" || s.count() != 2 {
		t.Fatalf("after a line was appended: %+v after %d calls", r, s.count())
	}
	// the cache survives a restart: a store loaded from the file answers the same
	theStore = &store{}
	c, _ = review(t, agents, s)
	if r := c.byID(t, "a"); r.Summary != "answer 2" || s.count() != 2 {
		t.Fatalf("after a restart: %+v after %d calls", r, s.count())
	}
}

func TestReviewKeptUntilTheTranscriptGrows(t *testing.T) {
	useTempStore(t)
	path := writeTranscript(t, t.TempDir(), "s.jsonl")
	agents := []wshrpc.SidebarReviewAgent{claudeAgent("a", path)}
	s := &stubRunner{}

	// kept with a read cached for this size: the kept answer carries its summary
	review(t, agents, s)
	if err := Keep([]string{path}); err != nil {
		t.Fatal(err)
	}
	c, stats := review(t, agents, s)
	r := c.byID(t, "a")
	if r.Status != wshrpc.SidebarReview_Kept || r.Summary != "answer 1" || s.count() != 1 || stats.Kept != 1 {
		t.Fatalf("kept, transcript unchanged: %+v after %d calls, stats %+v", r, s.count(), stats)
	}

	// the transcript grew: a new turn, so it is read and judged like any agent
	appendTurn(t, path)
	c, _ = review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "answer 2" || s.count() != 2 {
		t.Fatalf("kept, then the transcript grew: %+v after %d calls", r, s.count())
	}

	// kept with nothing cached for its size: kept, and no summary
	other := writeTranscript(t, t.TempDir(), "o.jsonl")
	if err := Keep([]string{other}); err != nil {
		t.Fatal(err)
	}
	c, _ = review(t, []wshrpc.SidebarReviewAgent{claudeAgent("o", other)}, s)
	if r := c.byID(t, "o"); r.Status != wshrpc.SidebarReview_Kept || r.Summary != "" || s.count() != 2 {
		t.Fatalf("kept, nothing cached: %+v after %d calls", r, s.count())
	}
}

func TestReviewFailedReadIsNotCached(t *testing.T) {
	useTempStore(t)
	path := writeTranscript(t, t.TempDir(), "s.jsonl")
	agents := []wshrpc.SidebarReviewAgent{claudeAgent("a", path)}
	s := &stubRunner{fn: func(ctx context.Context, n int, prompt string) (string, error) {
		switch n {
		case 1:
			return "", errors.New("claude exited with code 1: boom")
		case 2:
			return "I think this one is done.", nil // no SUMMARY tag
		}
		return "SUMMARY: fine now\nSUGGEST: close", nil
	}}

	c, stats := review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Failed || !strings.Contains(r.Error, "boom") || r.Summary != "" {
		t.Fatalf("a stub error: %+v", r)
	}
	if stats.Failed != 1 || stats.Read != 0 {
		t.Fatalf("stats: %+v", stats)
	}
	c, _ = review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Failed || r.Error == "" || s.count() != 2 {
		t.Fatalf("an answer with no summary, read again after the first failure: %+v after %d calls", r, s.count())
	}
	c, _ = review(t, agents, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Read || r.Summary != "fine now" || s.count() != 3 {
		t.Fatalf("third review: %+v after %d calls", r, s.count())
	}
}

func TestReviewCancelDropsQueuedReads(t *testing.T) {
	useTempStore(t)
	dir := t.TempDir()
	var agents []wshrpc.SidebarReviewAgent
	for i := range 5 {
		id := fmt.Sprintf("agent-%d", i)
		agents = append(agents, claudeAgent(id, writeTranscript(t, dir, id+".jsonl")))
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s := &stubRunner{fn: func(ctx context.Context, n int, prompt string) (string, error) {
		if n == 1 {
			cancel()
		}
		<-ctx.Done()
		return "", ctx.Err()
	}}
	c := &collector{}
	done := make(chan Stats)
	go func() { done <- Review(ctx, agents, s.run, c.emit) }()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("Review did not return after its context was cancelled")
	}
	// the two workers each started one call before the cancel could reach them; the three queued behind never start
	if n := s.count(); n < 1 || n > readWorkers {
		t.Fatalf("calls: %d, want at most %d", n, readWorkers)
	}
	if got := c.all(); len(got) != 0 {
		t.Fatalf("a read cut short by the cancel emitted %+v", got)
	}
}

func TestReviewTranscriptWithNoMessagesIsEmpty(t *testing.T) {
	useTempStore(t)
	path := filepath.Join(t.TempDir(), "s.jsonl")
	// a session that has only made a tool call: there is nothing yet to summarize
	if err := os.WriteFile(path, []byte(toolUseRecord+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := &stubRunner{}
	c, stats := review(t, []wshrpc.SidebarReviewAgent{claudeAgent("a", path)}, s)
	if r := c.byID(t, "a"); r.Status != wshrpc.SidebarReview_Empty || r.Suggest != "keep" || s.count() != 0 {
		t.Fatalf("no messages: %+v after %d calls", r, s.count())
	}
	if stats.Empty != 1 {
		t.Fatalf("stats: %+v", stats)
	}
}
