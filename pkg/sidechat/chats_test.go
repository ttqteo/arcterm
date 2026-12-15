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
	"sync/atomic"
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

// fakeForker is the live session's mod: the blocks that have a stream, and every question it was sent.
type fakeForker struct {
	mu      sync.Mutex
	streams map[string]bool
	refuse  bool // a stream that is there but does not take the question
	sent    chan sentFork
}

type sentFork struct{ blockID, key, prompt string }

func newForker(blocks ...string) *fakeForker {
	f := &fakeForker{streams: map[string]bool{}, sent: make(chan sentFork, 16)}
	for _, b := range blocks {
		f.streams[b] = true
	}
	return f
}

func (f *fakeForker) Has(blockID string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.streams[blockID]
}

func (f *fakeForker) Send(blockID, key, prompt string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.streams[blockID] || f.refuse {
		return false
	}
	f.sent <- sentFork{blockID, key, prompt}
	return true
}

func (f *fakeForker) next(t *testing.T) sentFork {
	t.Helper()
	select {
	case s := <-f.sent:
		return s
	case <-time.After(5 * time.Second):
		t.Fatal("no side question was sent to the session's mod")
		return sentFork{}
	}
}

func newChats(t *testing.T, run Runner, timeout time.Duration) (*Chats, *recorder, *Store) {
	t.Helper()
	return newChatsWith(t, run, timeout, nil, nil)
}

func newChatsWith(t *testing.T, run Runner, timeout time.Duration, forker Forker, asleep func(string) bool) (*Chats, *recorder, *Store) {
	t.Helper()
	store, _ := openStore(t)
	rec := &recorder{}
	c := NewChats(store, run, timeout, rec.publish, forker, asleep)
	c.every = 20 * time.Millisecond
	return c, rec, store
}

// ask starts a new chat with the question; the way every test before the chats asked.
func ask(c *Chats, blockID, quote, question string, turns, env []string) (wshrpc.SideChatThread, error) {
	return c.Ask(wshrpc.CommandSideChatAskData{BlockId: blockID, Quote: quote, Question: question, Turns: turns}, env)
}

// followUp asks in an existing chat.
func followUp(c *Chats, blockID, chatID, question string) (wshrpc.SideChatThread, error) {
	return c.Ask(wshrpc.CommandSideChatAskData{BlockId: blockID, ChatId: chatID, Question: question}, nil)
}

func stored(t *testing.T, s *Store, chatID, msgID string) wshrpc.SideChatMessage {
	t.Helper()
	th, ok := s.Chat(chatID)
	if !ok {
		t.Fatalf("no chat %s", chatID)
	}
	for _, m := range th.Messages {
		if m.Id == msgID {
			return m
		}
	}
	t.Fatalf("no message %s in %+v", msgID, th)
	return wshrpc.SideChatMessage{}
}

// answerWith is a runner that answers every call with the text and notes it ran.
func answerWith(text string, ran *atomic.Int32) Runner {
	return func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		if ran != nil {
			ran.Add(1)
		}
		return text, 1, nil
	}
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

	th, err := ask(c, "blk-12345678-abcd", "a passage", "why?", []string{"turn one"}, env)
	if err != nil {
		t.Fatalf("Ask: %v", err)
	}
	if th.Id == "" || th.BlockId != "blk-12345678-abcd" || th.Btw || len(th.Messages) != 1 {
		t.Fatalf("Ask answered %+v, want a new chat with the one question", th)
	}
	m := th.Messages[0]
	if m.State != wshrpc.SideChatState_Queued || m.Id == "" || m.Question != "why?" || m.Quote != "a passage" || m.Model != wshrpc.SideChatEngine_Sonnet || m.Ts <= 0 {
		t.Errorf("the returned message is %+v, want the question queued at once", m)
	}
	if m.Fallback != wshrpc.SideChatFallback_NoMod {
		t.Errorf("fallback = %q, want %q: no mod stream and no way to tell it sleeps", m.Fallback, wshrpc.SideChatFallback_NoMod)
	}

	end := waitEnd(t, rec, m.Id)
	if want := []string{wshrpc.SideChatState_Queued, wshrpc.SideChatState_Answering, wshrpc.SideChatState_Done}; !reflect.DeepEqual(rec.states(m.Id), want) {
		t.Errorf("states published %v, want %v", rec.states(m.Id), want)
	}
	for _, u := range rec.updates(m.Id) {
		if u.BlockId != "blk-12345678-abcd" || u.ChatId != th.Id || u.Model != wshrpc.SideChatEngine_Sonnet || u.Fallback != wshrpc.SideChatFallback_NoMod {
			t.Errorf("update %+v does not name its block, chat, engine and fallback", u)
		}
		if u.State != wshrpc.SideChatState_Done && !strings.HasPrefix("The answer.", u.Answer) {
			t.Errorf("an update carries %q, which is not the answer so far", u.Answer)
		}
	}
	if end.Answer != "The answer." || end.StartTs <= 0 || end.EndTs < end.StartTs || end.Error != "" || end.Tokens != 321 {
		t.Errorf("the final update is %+v, want the whole answer with both timestamps and the tokens", end)
	}
	if first := rec.updates(m.Id)[0]; first.Answer != "" || first.StartTs != 0 {
		t.Errorf("the queued update is %+v, want no answer and no start", first)
	}

	got := stored(t, store, th.Id, m.Id)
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
	th, err := ask(c, "blk", strings.Repeat("p", MaxQuoteChars*3), "why?", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	m := th.Messages[0]
	if n := utf8.RuneCountInString(m.Quote); n != MaxQuoteChars || !strings.HasSuffix(m.Quote, "…") {
		t.Errorf("the chat holds a passage of %d characters, want it cut to %d with an ellipsis", n, MaxQuoteChars)
	}
	waitEnd(t, rec, m.Id)
	if got := stored(t, store, th.Id, m.Id); got.Quote != m.Quote {
		t.Error("the stored passage changed after the ask")
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(gotPrompt, m.Quote) {
		t.Error("the prompt does not carry the passage the pane shows")
	}
}

func TestAskStartsABtwChatWithItsAnchor(t *testing.T) {
	c, rec, store := newChats(t, answerWith("ok", nil), time.Minute)
	th, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", Question: "q", Btw: true, Anchor: "entry-uuid"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	waitEnd(t, rec, th.Messages[0].Id)
	got, _ := store.Chat(th.Id)
	if !th.Btw || th.Anchor != "entry-uuid" || !got.Btw || got.Anchor != "entry-uuid" {
		t.Errorf("chat = %+v / %+v, want the /btw flag and the anchor the ask carried", th, got)
	}
}

func TestAskTwoChatsOfOneBlockListNewestFirst(t *testing.T) {
	c, rec, store := newChats(t, answerWith("ok", nil), time.Minute)
	first, _ := ask(c, "blk", "", "first?", nil, nil)
	waitEnd(t, rec, first.Messages[0].Id)
	time.Sleep(3 * time.Millisecond) // the chats are ordered by the millisecond each started in
	second, _ := ask(c, "blk", "", "second?", nil, nil)
	waitEnd(t, rec, second.Messages[0].Id)
	if first.Id == second.Id {
		t.Fatal("a second question with no chat id went into the first chat")
	}
	var order []string
	for _, ch := range store.List("blk") {
		order = append(order, ch.Id)
	}
	if want := []string{second.Id, first.Id}; !reflect.DeepEqual(order, want) {
		t.Errorf("List = %v, want %v", order, want)
	}
}

func TestAskCarriesTheChatSoFarAndOnlyIt(t *testing.T) {
	var mu sync.Mutex
	var prompts []string
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		prompts = append(prompts, prompt)
		n := len(prompts)
		mu.Unlock()
		return fmt.Sprintf("ANSWER%d", n), 1, nil
	}
	c, rec, store := newChats(t, run, time.Minute)
	first, _ := ask(c, "blk", "FIRSTPASSAGE", "FIRSTQUESTION", nil, nil)
	waitEnd(t, rec, first.Messages[0].Id)
	other, _ := ask(c, "blk", "OTHERPASSAGE", "OTHERQUESTION", nil, nil) // a second chat of the same block
	waitEnd(t, rec, other.Messages[0].Id)

	second, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", ChatId: first.Id, Quote: "SECONDPASSAGE", Question: "SECONDQUESTION"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if second.Id != first.Id || len(second.Messages) != 2 {
		t.Fatalf("the follow-up answered chat %q with %d messages, want the first chat's 2", second.Id, len(second.Messages))
	}
	waitEnd(t, rec, second.Messages[1].Id)
	if got := stored(t, store, first.Id, second.Messages[1].Id); got.Question != "SECONDQUESTION" || got.Quote != "SECONDPASSAGE" {
		t.Errorf("the follow-up is stored as %+v", got)
	}
	if n := len(store.List("blk")); n != 2 {
		t.Errorf("the block holds %d chats, want the follow-up to have made none", n)
	}

	mu.Lock()
	defer mu.Unlock()
	p := prompts[2]
	last := -1
	for _, s := range []string{"SECONDPASSAGE", "FIRSTPASSAGE", "FIRSTQUESTION", "ANSWER1", "SECONDQUESTION"} {
		i := strings.Index(p, s)
		if i <= last {
			t.Fatalf("%q is missing or out of order in the follow-up's prompt:\n%s", s, p)
		}
		last = i
	}
	for _, s := range []string{"OTHERPASSAGE", "OTHERQUESTION", "ANSWER2"} {
		if strings.Contains(p, s) {
			t.Errorf("the follow-up's prompt holds %q, an exchange of another chat:\n%s", s, p)
		}
	}
}

func TestAskRefusesAChatItCannotFollowUp(t *testing.T) {
	c, rec, store := newChats(t, answerWith("ok", nil), time.Minute)
	th, _ := ask(c, "blk", "", "q", nil, nil)
	waitEnd(t, rec, th.Messages[0].Id)
	if _, err := followUp(c, "blk", "no-such-chat", "again?"); err == nil {
		t.Error("a follow-up in a chat that is not there is not an error")
	}
	if _, err := followUp(c, "another-block", th.Id, "again?"); err == nil {
		t.Error("a follow-up in another block's chat is not an error")
	}
	if got, _ := store.Chat(th.Id); len(got.Messages) != 1 {
		t.Errorf("a refused follow-up reached the chat: %+v", got)
	}
	if _, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", Question: "q", Engine: "opus"}, nil); err == nil || !strings.Contains(err.Error(), "engine") {
		t.Errorf("an engine that is neither empty nor resumed: error %v, want one naming the engine", err)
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
	th, _ := ask(c, "blk", "p", "q", nil, nil)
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
	th, _ := ask(c, "blk", "p", "q", nil, nil)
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
	chatOf := map[string]string{}
	for _, blk := range []string{"blk-a", "blk-b", "blk-c"} {
		th, err := ask(c, blk, "p", "q "+blk, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		ids[blk], chatOf[blk] = th.Messages[0].Id, th.Id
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
	// the three turns race for the two slots, so which question is left waiting is not fixed: find it
	var waiting string
	for blk := range ids {
		if stored(t, store, chatOf[blk], ids[blk]).State == wshrpc.SideChatState_Queued {
			if waiting != "" {
				t.Fatalf("two questions are queued (%s and %s) while two calls run, want only one", waiting, blk)
			}
			waiting = blk
		}
	}
	if waiting == "" {
		t.Fatal("no question is queued although a third waits for a slot")
	}
	if m := stored(t, store, chatOf[waiting], ids[waiting]); m.StartTs != 0 {
		t.Errorf("the queued question is %+v, want it queued with no start", m)
	}
	if got := rec.states(ids[waiting]); !reflect.DeepEqual(got, []string{wshrpc.SideChatState_Queued}) {
		t.Errorf("states published for the queued question: %v, want only queued", got)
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
		t.Errorf("states published for the queued question: %v", got)
	}
}

func TestAskErrorLeavesTheMessageFailedWithNoAnswer(t *testing.T) {
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		onText("a half ")
		time.Sleep(60 * time.Millisecond) // long enough for the half answer to be published and stored
		return "", 55, errors.New("claude exited with code 1")
	}
	c, rec, store := newChats(t, run, time.Minute)
	th, _ := ask(c, "blk", "p", "q", nil, nil)
	id := th.Messages[0].Id
	end := waitEnd(t, rec, id)
	if end.State != wshrpc.SideChatState_Failed || !strings.Contains(end.Error, "claude exited with code 1") || end.Answer != "" || end.EndTs <= 0 {
		t.Errorf("the final update is %+v, want failed with the error's text and no answer", end)
	}
	m := stored(t, store, th.Id, id)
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
	th, _ := ask(c, "blk", "p", "q", nil, nil)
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
	th, _ := ask(c, "blk", "p", "q", nil, nil)
	end := waitEnd(t, rec, th.Messages[0].Id)
	if end.State != wshrpc.SideChatState_Failed || end.Error == "" {
		t.Errorf("a call that returned nothing ended %+v, want failed with a reason", end)
	}
	if m := stored(t, store, th.Id, th.Messages[0].Id); m.Tokens != 12 {
		t.Errorf("the tokens of a call with no answer are %d, want the 12 it spent", m.Tokens)
	}
}

func TestAskRefusesWhatItCannotAnswer(t *testing.T) {
	c, _, store := newChats(t, answerWith("x", nil), time.Minute)
	if _, err := ask(c, "", "p", "q", nil, nil); err == nil {
		t.Error("an ask with no block id is not an error")
	}
	if _, err := ask(c, "blk", "p", "  \n", nil, nil); err == nil {
		t.Error("an ask with a blank question is not an error")
	}
	if n := len(store.List("blk")); n != 0 {
		t.Errorf("a refused ask left %d chats behind", n)
	}
}

func TestAskSurvivesTheChatBeingPrunedMidTurn(t *testing.T) {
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
	th, _ := ask(c, "blk", "p", "q", nil, nil)
	waitUntil(t, "the turn to end", func() bool {
		_, ok := s.Chat(th.Id)
		return !ok
	})
	time.Sleep(100 * time.Millisecond) // the turn's last step runs after the prune
	if u, _ := rec.last(th.Messages[0].Id); u.State == wshrpc.SideChatState_Done {
		t.Errorf("a done update went out for a chat that is gone: %+v", u)
	}
	if _, ok := s.Chat(th.Id); ok {
		t.Error("the end of the turn brought the pruned chat back")
	}
}

func TestAskSaysWhySonnetAnswersWhereThereIsNoFork(t *testing.T) {
	for _, tc := range []struct {
		name   string
		forker Forker
		asleep func(string) bool
		want   string
	}{
		{"no forker at all", nil, nil, wshrpc.SideChatFallback_NoMod},
		{"a block with no stream", newForker("another-block"), func(string) bool { return false }, wshrpc.SideChatFallback_NoMod},
		{"a block asleep", newForker(), func(id string) bool { return id == "blk" }, wshrpc.SideChatFallback_Asleep},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var ran atomic.Int32
			c, rec, store := newChatsWith(t, answerWith("sonnet says", &ran), time.Minute, tc.forker, tc.asleep)
			th, err := ask(c, "blk", "", "q", nil, nil)
			if err != nil {
				t.Fatal(err)
			}
			m := th.Messages[0]
			if m.Model != wshrpc.SideChatEngine_Sonnet || m.Fallback != tc.want || m.State != wshrpc.SideChatState_Queued {
				t.Fatalf("message = %+v, want sonnet, queued, fallback %q", m, tc.want)
			}
			end := waitEnd(t, rec, m.Id)
			if end.State != wshrpc.SideChatState_Done || end.Answer != "sonnet says" || end.Model != wshrpc.SideChatEngine_Sonnet || end.Fallback != tc.want {
				t.Errorf("final update = %+v", end)
			}
			if got := stored(t, store, th.Id, m.Id); got.Fallback != tc.want || got.Model != wshrpc.SideChatEngine_Sonnet {
				t.Errorf("stored message = %+v", got)
			}
			if ran.Load() != 1 {
				t.Errorf("sonnet ran %d times, want 1", ran.Load())
			}
		})
	}
}

func TestAskThroughTheForkAnswersWhenTheModHandsBack(t *testing.T) {
	fk := newForker("blk")
	var ran atomic.Int32
	c, rec, store := newChatsWith(t, answerWith("sonnet must not answer", &ran), time.Minute, fk, nil)

	th, err := c.Ask(wshrpc.CommandSideChatAskData{
		BlockId: "blk", Quote: "a passage", Question: "why?", Turns: []string{"person: hello there"}, Btw: true, Anchor: "u1",
	}, []string{"ACCOUNT=1"})
	if err != nil {
		t.Fatal(err)
	}
	m := th.Messages[0]
	if m.Model != wshrpc.SideChatEngine_Session || m.State != wshrpc.SideChatState_Answering || m.StartTs <= 0 || m.Fallback != "" {
		t.Fatalf("the returned message is %+v, want the session's fork, answering at once", m)
	}
	sent := fk.next(t)
	if sent.blockID != "blk" || sent.key != m.Id {
		t.Errorf("the mod was sent %+v, want the block and the message id as the key", sent)
	}
	for _, want := range []string{"<system-reminder>", "</system-reminder>", "a passage", "why?"} {
		if !strings.Contains(sent.prompt, want) {
			t.Errorf("the fork's prompt lacks %q:\n%s", want, sent.prompt)
		}
	}
	if strings.Contains(sent.prompt, "hello there") {
		t.Errorf("the fork's prompt carries Chat's turns, which the session already holds:\n%s", sent.prompt)
	}

	if err := c.End("blk", m.Id, "  the fork's answer  \n", "", 4321); err != nil {
		t.Fatalf("End: %v", err)
	}
	end := waitEnd(t, rec, m.Id)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "the fork's answer" || end.Model != wshrpc.SideChatEngine_Session ||
		end.Fallback != "" || end.Tokens != 4321 || end.ChatId != th.Id || end.EndTs < end.StartTs {
		t.Errorf("the final update is %+v", end)
	}
	if want := []string{wshrpc.SideChatState_Answering, wshrpc.SideChatState_Done}; !reflect.DeepEqual(rec.states(m.Id), want) {
		t.Errorf("states published %v, want %v: a fork's answer does not stream", rec.states(m.Id), want)
	}
	got := stored(t, store, th.Id, m.Id)
	if got.State != wshrpc.SideChatState_Done || got.Model != wshrpc.SideChatEngine_Session || got.Tokens != 4321 || got.Answer != "the fork's answer" {
		t.Errorf("the stored message is %+v", got)
	}
	if ran.Load() != 0 {
		t.Error("sonnet ran for a question the fork answered")
	}
	if !th.Btw || th.Anchor != "u1" {
		t.Errorf("chat = %+v, want the /btw flag and anchor kept", th)
	}
	if err := c.End("blk", m.Id, "again", "", 1); err == nil {
		t.Error("a second End of the same question is not an error")
	}
}

func TestAskForkErrorBecomesASonnetTurnOnTheSameMessage(t *testing.T) {
	fk := newForker("blk")
	var mu sync.Mutex
	var gotPrompt string
	run := func(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		gotPrompt = prompt
		mu.Unlock()
		return "sonnet's answer", 17, nil
	}
	c, rec, store := newChatsWith(t, run, time.Minute, fk, nil)
	th, _ := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", Question: "why?", Turns: []string{"person: hello there"}}, nil)
	id := th.Messages[0].Id
	fk.next(t)

	reason := "this session has not finished a turn since it started"
	if err := c.End("blk", id, "", reason, 0); err != nil {
		t.Fatalf("End with an error is the mod doing its job: %v", err)
	}
	end := waitEnd(t, rec, id)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "sonnet's answer" || end.Model != wshrpc.SideChatEngine_Sonnet ||
		end.Fallback != "fork: "+reason || end.Tokens != 17 {
		t.Errorf("the final update is %+v, want sonnet's answer on the same message with the fork's reason", end)
	}
	if want := []string{wshrpc.SideChatState_Answering, wshrpc.SideChatState_Queued, wshrpc.SideChatState_Answering, wshrpc.SideChatState_Done}; !reflect.DeepEqual(rec.states(id), want) {
		t.Errorf("states published %v, want %v", rec.states(id), want)
	}
	if n := len(store.List("blk")); n != 1 {
		t.Errorf("the block holds %d chats, want the fallback to have made none", n)
	}
	if got, _ := store.Chat(th.Id); len(got.Messages) != 1 || got.Messages[0].Id != id {
		t.Errorf("chat = %+v, want the one message", got)
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(gotPrompt, "hello there") || !strings.Contains(gotPrompt, "why?") || strings.Contains(gotPrompt, "system-reminder") {
		t.Errorf("sonnet's prompt is the fork's, want Chat's turns and the question without the fork's rules:\n%s", gotPrompt)
	}
}

func TestAskForkThatGivesNoAnswerFallsBackToo(t *testing.T) {
	fk := newForker("blk")
	c, rec, _ := newChatsWith(t, answerWith("sonnet's answer", nil), time.Minute, fk, nil)
	th, _ := ask(c, "blk", "", "why?", nil, nil)
	id := th.Messages[0].Id
	fk.next(t)
	if err := c.End("blk", id, "  \n", "", 0); err != nil {
		t.Fatal(err)
	}
	end := waitEnd(t, rec, id)
	if end.Model != wshrpc.SideChatEngine_Sonnet || !strings.HasPrefix(end.Fallback, "fork: ") || end.Answer != "sonnet's answer" {
		t.Errorf("an empty answer from the fork ended %+v, want sonnet with the fork's reason", end)
	}
}

func TestAskForkThatRunsOutItsWaitBecomesASonnetTurn(t *testing.T) {
	fk := newForker("blk")
	c, rec, store := newChatsWith(t, answerWith("sonnet's answer", nil), 60*time.Millisecond, fk, nil)
	th, _ := ask(c, "blk", "", "why?", nil, nil)
	id := th.Messages[0].Id
	fk.next(t)

	end := waitEnd(t, rec, id)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "sonnet's answer" || end.Model != wshrpc.SideChatEngine_Sonnet || !strings.HasPrefix(end.Fallback, "fork: no answer after") {
		t.Errorf("the final update is %+v, want sonnet's answer with the wait as the fork's reason", end)
	}
	// the mod's answer comes too late: it is refused and changes nothing
	if err := c.End("blk", id, "a late fork answer", "", 99); err == nil {
		t.Error("a late End, after sonnet took the question, is not an error")
	}
	got := stored(t, store, th.Id, id)
	if got.Answer != "sonnet's answer" || got.Model != wshrpc.SideChatEngine_Sonnet || got.Tokens != 1 {
		t.Errorf("a late End changed the stored message to %+v", got)
	}
	if u, _ := rec.last(id); u.Answer != "sonnet's answer" {
		t.Errorf("a late End published %+v", u)
	}
}

func TestAskForkThatTheStreamRefusesIsSonnetAtOnce(t *testing.T) {
	fk := newForker("blk")
	fk.refuse = true
	c, rec, _ := newChatsWith(t, answerWith("sonnet's answer", nil), time.Minute, fk, nil)
	th, err := ask(c, "blk", "", "why?", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	m := th.Messages[0]
	if m.Model != wshrpc.SideChatEngine_Sonnet || !strings.HasPrefix(m.Fallback, "fork: ") || m.State != wshrpc.SideChatState_Queued {
		t.Errorf("the returned message is %+v, want the fallback it already is, not a fork that was never sent", m)
	}
	end := waitEnd(t, rec, m.Id)
	if end.State != wshrpc.SideChatState_Done || end.Model != wshrpc.SideChatEngine_Sonnet {
		t.Errorf("the final update is %+v", end)
	}
}

func TestEndRefusesWhatNothingWaitsFor(t *testing.T) {
	fk := newForker("blk")
	c, rec, store := newChatsWith(t, answerWith("sonnet", nil), time.Minute, fk, nil)
	if err := c.End("blk", "never-asked", "text", "", 1); err == nil {
		t.Error("an End for a key that was never sent is not an error")
	}

	th, _ := ask(c, "blk", "", "why?", nil, nil)
	id := th.Messages[0].Id
	fk.next(t)
	if err := c.End("another-block", id, "text", "", 1); err == nil || !strings.Contains(err.Error(), "not block") {
		t.Errorf("an End from another block: error %v, want one that says the key is not its block's", err)
	}
	if m := stored(t, store, th.Id, id); m.State != wshrpc.SideChatState_Answering || m.Answer != "" {
		t.Errorf("a refused End changed the message to %+v", m)
	}
	// the refusal left the question waiting: its own block can still end it
	if err := c.End("blk", id, "the answer", "", 5); err != nil {
		t.Fatalf("End after a refused one: %v", err)
	}
	if end := waitEnd(t, rec, id); end.Answer != "the answer" || end.Model != wshrpc.SideChatEngine_Session {
		t.Errorf("the final update is %+v", end)
	}
}

func TestAskResumedIsRefusedWhileThereIsNoRunner(t *testing.T) {
	c, _, store := newChats(t, answerWith("x", nil), time.Minute)
	_, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", Question: "q", Engine: wshrpc.SideChatEngine_Resumed}, nil)
	if err == nil || !strings.Contains(err.Error(), "not available") {
		t.Fatalf("error = %v, want one that says the whole-session ask is not available", err)
	}
	if n := len(store.List("blk")); n != 0 {
		t.Errorf("the refused ask left %d chats behind", n)
	}
}

func TestAskResumedRunsTheStubRunnerOnASlot(t *testing.T) {
	var mu sync.Mutex
	var gotBlock, gotPrompt string
	var gotEnv []string
	var sonnetRan atomic.Int32
	c, rec, store := newChatsWith(t, answerWith("sonnet", &sonnetRan), time.Minute, nil, func(string) bool { return true })
	c.Resumed = func(ctx context.Context, blockID, prompt string, env []string, onText func(string)) (string, int, error) {
		mu.Lock()
		gotBlock, gotPrompt, gotEnv = blockID, prompt, env
		mu.Unlock()
		onText("whole ")
		return "whole session answer", 900, nil
	}

	first, _ := ask(c, "blk", "", "ALPHAQ", nil, nil) // sonnet answers a sleeping agent, with the button's way out
	waitEnd(t, rec, first.Messages[0].Id)
	if first.Messages[0].Fallback != wshrpc.SideChatFallback_Asleep {
		t.Fatalf("the first answer's fallback is %q, want asleep", first.Messages[0].Fallback)
	}
	env := []string{"ACCOUNT=2"}
	th, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", ChatId: first.Id, Question: "ALPHAQ", Engine: wshrpc.SideChatEngine_Resumed}, env)
	if err != nil {
		t.Fatal(err)
	}
	if th.Id != first.Id || len(th.Messages) != 2 {
		t.Fatalf("the resumed ask answered chat %q with %d messages, want the same chat's 2", th.Id, len(th.Messages))
	}
	m := th.Messages[1]
	if m.Model != wshrpc.SideChatEngine_Resumed || m.Fallback != "" || m.State != wshrpc.SideChatState_Queued {
		t.Errorf("the resumed message is %+v, want engine resumed, queued for a slot, no fallback", m)
	}
	end := waitEnd(t, rec, m.Id)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "whole session answer" || end.Model != wshrpc.SideChatEngine_Resumed || end.Tokens != 900 {
		t.Errorf("the final update is %+v", end)
	}
	if got := stored(t, store, th.Id, m.Id); got.Model != wshrpc.SideChatEngine_Resumed || got.Tokens != 900 {
		t.Errorf("the stored message is %+v", got)
	}
	if sonnetRan.Load() != 1 {
		t.Errorf("sonnet ran %d times, want only the first question's", sonnetRan.Load())
	}
	mu.Lock()
	defer mu.Unlock()
	if gotBlock != "blk" || !reflect.DeepEqual(gotEnv, env) {
		t.Errorf("the runner got block %q and env %v", gotBlock, gotEnv)
	}
	for _, want := range []string{"<system-reminder>", "ALPHAQ", "sonnet"} { // the fork's rules, and the chat's earlier exchange
		if !strings.Contains(gotPrompt, want) {
			t.Errorf("the resumed prompt lacks %q:\n%s", want, gotPrompt)
		}
	}
}

func TestAskResumedRunnerErrorFailsTheMessage(t *testing.T) {
	c, rec, _ := newChats(t, answerWith("x", nil), time.Minute)
	c.Resumed = func(context.Context, string, string, []string, func(string)) (string, int, error) {
		return "", 0, errors.New("claude --resume exited with code 1")
	}
	th, err := c.Ask(wshrpc.CommandSideChatAskData{BlockId: "blk", Question: "q", Engine: wshrpc.SideChatEngine_Resumed}, nil)
	if err != nil {
		t.Fatal(err)
	}
	end := waitEnd(t, rec, th.Messages[0].Id)
	if end.State != wshrpc.SideChatState_Failed || !strings.Contains(end.Error, "exited with code 1") || end.Model != wshrpc.SideChatEngine_Resumed {
		t.Errorf("the final update is %+v, want it failed like a sonnet error, still labelled resumed", end)
	}
}

func TestLogLine(t *testing.T) {
	got := logLine("blk-12345678-abcd", wshrpc.SideChatEngine_Sonnet, wshrpc.SideChatState_Done, 321, 4231*time.Millisecond)
	want := "sidechat: block=blk-1234 role=side-chat state=done engine=sonnet tokens=321 took=4.2s"
	if got != want {
		t.Errorf("logLine = %q, want %q", got, want)
	}
	if got := logLine("ab", wshrpc.SideChatEngine_Session, wshrpc.SideChatState_Failed, 0, 0); !strings.Contains(got, "block=ab ") || !strings.Contains(got, "engine=session") {
		t.Errorf("a short block id is cut, and the engine is named: %q", got)
	}
}
