// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// recorder is the publish callback of a test: every update, in the order it was published.
type recorder struct {
	mu  sync.Mutex
	ups []wshrpc.SideChatUpdateData
}

func (r *recorder) publish(u wshrpc.SideChatUpdateData) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.ups = append(r.ups, u)
}

// updates is what was published for one message, in order.
func (r *recorder) updates(msgID string) []wshrpc.SideChatUpdateData {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []wshrpc.SideChatUpdateData
	for _, u := range r.ups {
		if u.MsgId == msgID {
			out = append(out, u)
		}
	}
	return out
}

// states is the states one message went through, a repeat of the same state (a stream step) read as one.
func (r *recorder) states(msgID string) []string {
	var out []string
	for _, u := range r.updates(msgID) {
		if len(out) == 0 || out[len(out)-1] != u.State {
			out = append(out, u.State)
		}
	}
	return out
}

func (r *recorder) last(msgID string) (wshrpc.SideChatUpdateData, bool) {
	ups := r.updates(msgID)
	if len(ups) == 0 {
		return wshrpc.SideChatUpdateData{}, false
	}
	return ups[len(ups)-1], true
}

func waitUntil(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

// waitEnd waits until the message's last published state is done or failed.
func waitEnd(t *testing.T, r *recorder, msgID string) wshrpc.SideChatUpdateData {
	t.Helper()
	waitUntil(t, "message "+msgID+" to end", func() bool {
		u, ok := r.last(msgID)
		return ok && (u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed)
	})
	u, _ := r.last(msgID)
	return u
}

func newChats(t *testing.T, run Runner, timeout time.Duration) (*Chats, *recorder, *Store) {
	t.Helper()
	store, _ := openStore(t)
	rec := &recorder{}
	c := NewChats(store, run, timeout, rec.publish)
	c.every = 20 * time.Millisecond
	return c, rec, store
}

func stored(t *testing.T, s *Store, blockID, msgID string) wshrpc.SideChatMessage {
	t.Helper()
	th, ok := s.Get(blockID)
	if !ok {
		t.Fatalf("no thread for %s", blockID)
	}
	for _, m := range th.Messages {
		if m.Id == msgID {
			return m
		}
	}
	t.Fatalf("no message %s in %+v", msgID, th)
	return wshrpc.SideChatMessage{}
}

func TestAskPublishesQueuedAnsweringDone(t *testing.T) {
	var mu sync.Mutex
	var gotPrompt string
	var gotEnv []string
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		gotPrompt, gotEnv = prompt, env
		mu.Unlock()
		onText("The ")
		onText("answer.")
		return "The answer.", 321, nil
	}
	c, rec, store := newChats(t, run, time.Minute)
	env := []string{"CLAUDE_CONFIG_DIR=/acct"}

	th, err := c.Ask("blk-12345678-abcd", "a passage", "why?", []string{"turn one"}, env)
	if err != nil {
		t.Fatalf("Ask: %v", err)
	}
	if len(th.Messages) != 1 {
		t.Fatalf("Ask answered %+v, want a thread with the one question", th)
	}
	m := th.Messages[0]
	if m.State != wshrpc.SideChatState_Queued || m.Id == "" || m.Question != "why?" || m.Quote != "a passage" || m.Model != Model || m.Ts <= 0 {
		t.Errorf("the returned message is %+v, want the question queued at once", m)
	}

	end := waitEnd(t, rec, m.Id)
	if want := []string{wshrpc.SideChatState_Queued, wshrpc.SideChatState_Answering, wshrpc.SideChatState_Done}; !reflect.DeepEqual(rec.states(m.Id), want) {
		t.Errorf("states published %v, want %v", rec.states(m.Id), want)
	}
	for _, u := range rec.updates(m.Id) {
		if u.BlockId != "blk-12345678-abcd" {
			t.Errorf("update for block %q", u.BlockId)
		}
		if u.State != wshrpc.SideChatState_Done && !strings.HasPrefix("The answer.", u.Answer) {
			t.Errorf("an update carries %q, which is not the answer so far", u.Answer)
		}
	}
	if end.Answer != "The answer." || end.StartTs <= 0 || end.EndTs < end.StartTs || end.Error != "" {
		t.Errorf("the final update is %+v, want the whole answer with both timestamps", end)
	}
	if first := rec.updates(m.Id)[0]; first.Answer != "" || first.StartTs != 0 {
		t.Errorf("the queued update is %+v, want no answer and no start", first)
	}

	got := stored(t, store, "blk-12345678-abcd", m.Id)
	if got.State != wshrpc.SideChatState_Done || got.Answer != "The answer." || got.Tokens != 321 || got.StartTs <= 0 || got.EndTs < got.StartTs {
		t.Errorf("the stored message is %+v", got)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, want := range []string{"a passage", "why?", "turn one"} {
		if !strings.Contains(gotPrompt, want) {
			t.Errorf("the runner's prompt lacks %q:\n%s", want, gotPrompt)
		}
	}
	if !reflect.DeepEqual(gotEnv, env) {
		t.Errorf("the runner got env %v, want the call's own %v", gotEnv, env)
	}
}

func TestAskStoresAndSendsTheCutPassage(t *testing.T) {
	var mu sync.Mutex
	var gotPrompt string
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		gotPrompt = prompt
		mu.Unlock()
		return "ok", 1, nil
	}
	c, rec, store := newChats(t, run, time.Minute)
	th, err := c.Ask("blk", strings.Repeat("p", MaxQuoteChars*3), "why?", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	m := th.Messages[0]
	if n := utf8.RuneCountInString(m.Quote); n != MaxQuoteChars || !strings.HasSuffix(m.Quote, "…") {
		t.Errorf("the thread holds a passage of %d characters, want it cut to %d with an ellipsis", n, MaxQuoteChars)
	}
	waitEnd(t, rec, m.Id)
	if got := stored(t, store, "blk", m.Id); got.Quote != m.Quote {
		t.Error("the stored passage changed after the ask")
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(gotPrompt, m.Quote) {
		t.Error("the prompt does not carry the passage the pane shows")
	}
}

func TestAskCarriesTheThreadSoFar(t *testing.T) {
	var mu sync.Mutex
	var prompts []string
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		prompts = append(prompts, prompt)
		n := len(prompts)
		mu.Unlock()
		return fmt.Sprintf("ANSWER%d", n), 1, nil
	}
	c, rec, _ := newChats(t, run, time.Minute)
	first, _ := c.Ask("blk", "FIRSTPASSAGE", "FIRSTQUESTION", nil, nil)
	waitEnd(t, rec, first.Messages[0].Id)
	second, err := c.Ask("blk", "SECONDPASSAGE", "SECONDQUESTION", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(second.Messages) != 2 {
		t.Fatalf("the second ask answered %d messages, want the thread's 2", len(second.Messages))
	}
	waitEnd(t, rec, second.Messages[1].Id)

	mu.Lock()
	defer mu.Unlock()
	p := prompts[1]
	last := -1
	for _, s := range []string{"SECONDPASSAGE", "FIRSTPASSAGE", "FIRSTQUESTION", "ANSWER1", "SECONDQUESTION"} {
		i := strings.Index(p, s)
		if i <= last {
			t.Fatalf("%q is missing or out of order in the second prompt:\n%s", s, p)
		}
		last = i
	}
	if strings.Contains(prompts[0], "FIRSTQUESTION") && strings.Count(prompts[0], "FIRSTQUESTION") != 1 {
		t.Errorf("the first prompt holds its own question more than once:\n%s", prompts[0])
	}
}

func TestAskStreamsWhileTheCallRuns(t *testing.T) {
	release := make(chan struct{})
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		onText("first ")
		<-release
		onText("second")
		return "first second", 9, nil
	}
	c, rec, _ := newChats(t, run, time.Minute)
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	id := th.Messages[0].Id
	waitUntil(t, "the first words to be published while the call still runs", func() bool {
		u, ok := rec.last(id)
		return ok && u.State == wshrpc.SideChatState_Answering && u.Answer == "first "
	})
	close(release)
	end := waitEnd(t, rec, id)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "first second" {
		t.Errorf("the final update is %+v", end)
	}
}

func TestAskCoalescesABurstOfDeltas(t *testing.T) {
	const burst = 10
	var full strings.Builder
	for i := range burst {
		fmt.Fprintf(&full, "w%d ", i)
	}
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		for i := range burst {
			onText(fmt.Sprintf("w%d ", i))
		}
		return full.String(), 4, nil
	}
	c, rec, _ := newChats(t, run, time.Minute)
	c.every = 200 * time.Millisecond
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	id := th.Messages[0].Id
	end := waitEnd(t, rec, id)

	steps, prev := 0, 0
	for _, u := range rec.updates(id) {
		if u.State != wshrpc.SideChatState_Answering || u.Answer == "" {
			continue
		}
		steps++
		if !strings.HasPrefix(full.String(), u.Answer) {
			t.Errorf("a stream step carries %q, which is not the answer so far (a delta alone?)", u.Answer)
		}
		if len(u.Answer) < prev {
			t.Errorf("a stream step went back from %d to %d characters", prev, len(u.Answer))
		}
		prev = len(u.Answer)
	}
	if steps >= burst {
		t.Errorf("%d stream publishes for a burst of %d deltas, want fewer", steps, burst)
	}
	// the call's own text, trimmed: what the deltas added up to is only what the pane showed while it streamed
	if want := strings.TrimSpace(full.String()); end.State != wshrpc.SideChatState_Done || end.Answer != want {
		t.Errorf("the burst ended on %+v, want the full text %q", end, want)
	}
}

func TestAskThirdQuestionWaitsForASlot(t *testing.T) {
	started := make(chan string, 3)
	release := make(chan struct{}, 3)
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		started <- prompt
		<-release
		return "answer", 1, nil
	}
	c, rec, store := newChats(t, run, time.Minute)
	ids := map[string]string{}
	for _, blk := range []string{"blk-a", "blk-b", "blk-c"} {
		th, err := c.Ask(blk, "p", "q "+blk, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		ids[blk] = th.Messages[0].Id
	}
	for i := range Parallel {
		select {
		case <-started:
		case <-time.After(5 * time.Second):
			t.Fatalf("only %d calls started, want %d at once", i, Parallel)
		}
	}
	select {
	case <-started:
		t.Fatal("a third call started while two were running")
	case <-time.After(150 * time.Millisecond):
	}
	// The turns take their slots in whatever order the scheduler runs them, not the order asked, so the question left
	// waiting is whichever one has not started: exactly one of the three.
	var waiting string
	for _, blk := range []string{"blk-a", "blk-b", "blk-c"} {
		m := stored(t, store, blk, ids[blk])
		if m.State != wshrpc.SideChatState_Queued {
			continue
		}
		if waiting != "" {
			t.Fatalf("%s and %s are both queued while only one slot of %d is taken", waiting, blk, Parallel)
		}
		waiting = blk
		if m.StartTs != 0 {
			t.Errorf("the waiting question is %+v, want no start", m)
		}
		if got := rec.states(ids[blk]); !reflect.DeepEqual(got, []string{wshrpc.SideChatState_Queued}) {
			t.Errorf("states published for the waiting question: %v, want only queued", got)
		}
	}
	if waiting == "" {
		t.Fatal("no question is queued, want one waiting for a slot")
	}

	release <- struct{}{}
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("the waiting call never started after a slot freed")
	}
	release <- struct{}{}
	release <- struct{}{}
	for _, id := range ids {
		waitEnd(t, rec, id)
	}
	if got := rec.states(ids[waiting]); !reflect.DeepEqual(got, []string{wshrpc.SideChatState_Queued, wshrpc.SideChatState_Answering, wshrpc.SideChatState_Done}) {
		t.Errorf("states published for the waiting question: %v", got)
	}
}

func TestAskErrorLeavesTheMessageFailedWithNoAnswer(t *testing.T) {
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		onText("a half ")
		time.Sleep(60 * time.Millisecond) // long enough for the half answer to be published and stored
		return "", 55, errors.New("claude exited with code 1")
	}
	c, rec, store := newChats(t, run, time.Minute)
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	id := th.Messages[0].Id
	end := waitEnd(t, rec, id)
	if end.State != wshrpc.SideChatState_Failed || !strings.Contains(end.Error, "claude exited with code 1") || end.Answer != "" || end.EndTs <= 0 {
		t.Errorf("the final update is %+v, want failed with the error's text and no answer", end)
	}
	m := stored(t, store, "blk", id)
	if m.State != wshrpc.SideChatState_Failed || !strings.Contains(m.Error, "claude exited with code 1") || m.Answer != "" || m.Tokens != 55 {
		t.Errorf("the stored message is %+v, want failed with the error's text, no answer and the tokens spent", m)
	}
}

func TestAskCallThatRunsPastTheTimeoutFails(t *testing.T) {
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		<-ctx.Done()
		return "", 0, ctx.Err()
	}
	c, rec, _ := newChats(t, run, 40*time.Millisecond)
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	end := waitEnd(t, rec, th.Messages[0].Id)
	if end.State != wshrpc.SideChatState_Failed || !strings.Contains(end.Error, "timed out") {
		t.Errorf("the final update is %+v, want failed, and the error to say it timed out", end)
	}
}

func TestAskCallWithNoAnswerFails(t *testing.T) {
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		return "  \n", 12, nil
	}
	c, rec, store := newChats(t, run, time.Minute)
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	end := waitEnd(t, rec, th.Messages[0].Id)
	if end.State != wshrpc.SideChatState_Failed || end.Error == "" {
		t.Errorf("a call that returned nothing ended %+v, want failed with a reason", end)
	}
	if m := stored(t, store, "blk", th.Messages[0].Id); m.Tokens != 12 {
		t.Errorf("the tokens of a call with no answer are %d, want the 12 it spent", m.Tokens)
	}
}

func TestAskRefusesWhatItCannotAnswer(t *testing.T) {
	c, _, _ := newChats(t, func(context.Context, string, []string, func(string)) (string, int, error) { return "x", 1, nil }, time.Minute)
	if _, err := c.Ask("", "p", "q", nil, nil); err == nil {
		t.Error("an ask with no block id is not an error")
	}
	if _, err := c.Ask("blk", "p", "  \n", nil, nil); err == nil {
		t.Error("an ask with a blank question is not an error")
	}
}

func TestAskSurvivesTheThreadBeingPrunedMidTurn(t *testing.T) {
	var store *Store
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		onText("an answer ")
		if err := store.Prune(func(string) bool { return false }); err != nil {
			t.Errorf("Prune: %v", err)
		}
		return "an answer", 2, nil
	}
	c, rec, s := newChats(t, run, time.Minute)
	store = s
	th, _ := c.Ask("blk", "p", "q", nil, nil)
	waitUntil(t, "the turn to end", func() bool {
		_, ok := s.Get("blk")
		return !ok
	})
	time.Sleep(100 * time.Millisecond) // the turn's last step runs after the prune
	if u, _ := rec.last(th.Messages[0].Id); u.State == wshrpc.SideChatState_Done {
		t.Errorf("a done update went out for a thread that is gone: %+v", u)
	}
	if _, ok := s.Get("blk"); ok {
		t.Error("the end of the turn brought the pruned thread back")
	}
}

func TestLogLine(t *testing.T) {
	got := logLine("blk-12345678-abcd", wshrpc.SideChatState_Done, 321, 4231*time.Millisecond)
	want := "sidechat: block=blk-1234 role=side-chat state=done model=sonnet tokens=321 took=4.2s"
	if got != want {
		t.Errorf("logLine = %q, want %q", got, want)
	}
	if got := logLine("ab", wshrpc.SideChatState_Failed, 0, 0); !strings.Contains(got, "block=ab ") {
		t.Errorf("a short block id is cut: %q", got)
	}
}
