// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func question(id string, ts int64) wshrpc.SideChatMessage {
	return wshrpc.SideChatMessage{Id: id, Question: "why " + id, Quote: "a passage", State: wshrpc.SideChatState_Queued, Ts: ts}
}

// answeredQuestion is a question that has its answer: a store reads it back as it is, where a queued one comes back failed.
func answeredQuestion(id string, ts int64) wshrpc.SideChatMessage {
	m := question(id, ts)
	m.State, m.Answer, m.EndTs = wshrpc.SideChatState_Done, "because", ts+10
	return m
}

func openStore(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "sub", "sidechat.json")
	s, err := OpenStore(path)
	if err != nil {
		t.Fatalf("a missing file is an empty store: %v", err)
	}
	return s, path
}

// start makes a chat of its own for blockID with one answered question and answers its id.
func start(t *testing.T, s *Store, blockID, msgID string, ts int64) string {
	t.Helper()
	th, err := s.Start(blockID, false, "", answeredQuestion(msgID, ts))
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	return th.Id
}

func TestStoreStartAppendChatAndReopen(t *testing.T) {
	s, path := openStore(t)
	if got := s.List("blk-1"); got == nil || len(got) != 0 {
		t.Fatalf("an empty store lists %#v, want an empty non-nil list", got)
	}
	th, err := s.Start("blk-1", true, "uuid-anchor", answeredQuestion("m1", 100))
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if th.Id == "" || th.BlockId != "blk-1" || !th.Btw || th.Anchor != "uuid-anchor" || len(th.Messages) != 1 || th.Messages[0].Id != "m1" || th.Ts != 100 {
		t.Fatalf("Start answered %+v", th)
	}
	th2, err := s.Append("blk-1", th.Id, answeredQuestion("m2", 250))
	if err != nil {
		t.Fatalf("Append: %v", err)
	}
	if th2.Id != th.Id || len(th2.Messages) != 2 || th2.Messages[1].Id != "m2" || th2.Ts != 250 || !th2.Btw || th2.Anchor != "uuid-anchor" {
		t.Fatalf("the follow-up goes after the first question, in the same chat: %+v", th2)
	}
	if len(th.Messages) != 1 {
		t.Error("a chat returned earlier grew when a question was appended: a returned chat is a value")
	}

	got, ok := s.Chat(th.Id)
	if !ok || !reflect.DeepEqual(got, th2) {
		t.Errorf("Chat = %+v, %v, want %+v", got, ok, th2)
	}
	if _, ok := s.Chat("nope"); ok {
		t.Error("Chat found a chat that was never started")
	}

	reopened, err := OpenStore(path)
	if err != nil {
		t.Fatalf("reopening: %v", err)
	}
	again, ok := reopened.Chat(th.Id)
	if !ok || !reflect.DeepEqual(again, th2) {
		t.Errorf("the reopened store holds %+v, %v, want %+v", again, ok, th2)
	}
}

func TestStoreListsAChatsOfOneBlockNewestFirst(t *testing.T) {
	s, _ := openStore(t)
	first := start(t, s, "blk", "m1", 100)
	second := start(t, s, "blk", "m2", 300)
	third := start(t, s, "blk", "m3", 200)
	other := start(t, s, "other", "m4", 999)

	var order []string
	for _, c := range s.List("blk") {
		order = append(order, c.Id)
	}
	if want := []string{second, third, first}; !reflect.DeepEqual(order, want) {
		t.Fatalf("List = %v, want %v: newest first by when each chat started", order, want)
	}
	for _, c := range s.List("blk") {
		if c.Id == other {
			t.Error("List holds another block's chat")
		}
	}

	// a chat that is answered late keeps its place: the order is by when it started, not by its last activity
	if _, err := s.Append("blk", first, answeredQuestion("m5", 5000)); err != nil {
		t.Fatal(err)
	}
	if got := s.List("blk"); got[len(got)-1].Id != first {
		t.Errorf("the oldest chat moved to %q after a follow-up, want it to stay last", got[len(got)-1].Id)
	}
}

func TestStoreListBreaksATieById(t *testing.T) {
	s, _ := openStore(t)
	for _, id := range []string{"m1", "m2", "m3"} {
		start(t, s, "blk", id, 100)
	}
	got := s.List("blk")
	if len(got) != 3 {
		t.Fatalf("List holds %d chats, want 3", len(got))
	}
	for i := 1; i < len(got); i++ {
		if got[i-1].Id >= got[i].Id {
			t.Errorf("chats that started together are not in id order: %q then %q", got[i-1].Id, got[i].Id)
		}
	}
}

func TestStoreAppendRefusesWhatCannotBeKept(t *testing.T) {
	s, _ := openStore(t)
	id := start(t, s, "blk", "m0", 1)
	otherBlock := start(t, s, "elsewhere", "m9", 1)
	if _, err := s.Start("", false, "", question("m1", 1)); err == nil {
		t.Error("Start with no block id is not an error")
	}
	if _, err := s.Start("blk", false, "", wshrpc.SideChatMessage{Question: "no id"}); err == nil {
		t.Error("Start of a message with no id is not an error")
	}
	if _, err := s.Append("", id, question("m1", 1)); err == nil {
		t.Error("Append with no block id is not an error")
	}
	if _, err := s.Append("blk", id, wshrpc.SideChatMessage{Question: "no id"}); err == nil {
		t.Error("Append of a message with no id is not an error")
	}
	if _, err := s.Append("blk", "nope", question("m1", 1)); err == nil {
		t.Error("Append to a chat that is not there is not an error")
	}
	if th, err := s.Append("blk", otherBlock, question("m1", 1)); err == nil || th.Id != "" {
		t.Errorf("Append to a chat of another block answered %+v, %v, want it refused", th, err)
	}
	if c, _ := s.Chat(otherBlock); len(c.Messages) != 1 {
		t.Errorf("the refused Append reached the other block's chat: %+v", c)
	}
}

func TestStoreUpdate(t *testing.T) {
	s, _ := openStore(t)
	before, _ := s.Start("blk", false, "", question("m1", 100))
	th, err := s.Update(before.Id, "m1", func(m *wshrpc.SideChatMessage) {
		m.State, m.Answer, m.EndTs = wshrpc.SideChatState_Done, "because", 900
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	if m := th.Messages[0]; m.State != wshrpc.SideChatState_Done || m.Answer != "because" || m.Question != "why m1" {
		t.Errorf("Update left %+v", m)
	}
	if th.Ts != 900 {
		t.Errorf("the chat's last activity is %d, want 900: the answer's end", th.Ts)
	}
	if before.Messages[0].State != wshrpc.SideChatState_Queued || before.Messages[0].Answer != "" {
		t.Errorf("Update changed a chat returned before it: %+v", before.Messages[0])
	}
	if got, _ := s.Chat(before.Id); !reflect.DeepEqual(got, th) {
		t.Errorf("Chat after Update = %+v, want %+v", got, th)
	}
	if _, err := s.Update(before.Id, "nope", func(*wshrpc.SideChatMessage) {}); err == nil {
		t.Error("Update of a message that is not there is not an error")
	}
	if _, err := s.Update("nope", "m1", func(*wshrpc.SideChatMessage) {}); err == nil {
		t.Error("Update in a chat that is not there is not an error")
	}
}

func TestStoreReadsAMessageLeftRunningAsFailed(t *testing.T) {
	s, path := openStore(t)
	th, err := s.Start("blk", false, "", question("queued", 10))
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"answering", "done"} {
		if _, err := s.Append("blk", th.Id, question(id, 10)); err != nil {
			t.Fatal(err)
		}
	}
	set := func(id, state, answer string) {
		if _, err := s.Update(th.Id, id, func(m *wshrpc.SideChatMessage) { m.State, m.Answer = state, answer }); err != nil {
			t.Fatal(err)
		}
	}
	set("answering", wshrpc.SideChatState_Answering, "half an answ")
	set("done", wshrpc.SideChatState_Done, "a whole answer")

	reopened, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := reopened.Chat(th.Id)
	byID := map[string]wshrpc.SideChatMessage{}
	for _, m := range got.Messages {
		byID[m.Id] = m
	}
	for _, id := range []string{"queued", "answering"} {
		m := byID[id]
		if m.State != wshrpc.SideChatState_Failed || m.Error != "Arc restarted while it answered" || m.Answer != "" {
			t.Errorf("%s message came back as %+v, want failed with the restart line and no answer", id, m)
		}
	}
	if m := byID["done"]; m.State != wshrpc.SideChatState_Done || m.Answer != "a whole answer" {
		t.Errorf("a finished message changed on reopening: %+v", m)
	}
}

// a file an earlier wavesrv wrote holds one thread per block and no chat id: each opens as one chat named by its block
func TestStoreOpensAnOldOneThreadFileAsOneChat(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	old := `[{"blockid":"blk-old","messages":[` +
		`{"id":"m1","question":"why?","answer":"because","model":"sonnet","state":"done","ts":100,"endts":110},` +
		`{"id":"m2","question":"and?","state":"queued","ts":120}],"ts":120}]`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := OpenStore(path)
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	chats := s.List("blk-old")
	if len(chats) != 1 {
		t.Fatalf("the old thread opens as %d chats, want 1", len(chats))
	}
	c := chats[0]
	if c.Id != "blk-old" || c.BlockId != "blk-old" || c.Btw || c.Anchor != "" || len(c.Messages) != 2 {
		t.Fatalf("the old thread opened as %+v, want a chat whose id is its block id", c)
	}
	if c.Messages[0].Answer != "because" || c.Messages[1].State != wshrpc.SideChatState_Failed {
		t.Errorf("the old thread's messages are %+v", c.Messages)
	}
	if got, ok := s.Chat("blk-old"); !ok || got.BlockId != "blk-old" {
		t.Errorf("Chat(block id) = %+v, %v, want the old thread", got, ok)
	}
	// a follow-up lands in the old chat, and a new one is a chat of its own
	if _, err := s.Append("blk-old", "blk-old", answeredQuestion("m3", 200)); err != nil {
		t.Errorf("a follow-up in the old chat: %v", err)
	}
	fresh := start(t, s, "blk-old", "m4", 300)
	if fresh == "blk-old" || len(s.List("blk-old")) != 2 {
		t.Errorf("a new question made chat %q, the block now lists %d chats, want a second chat of its own", fresh, len(s.List("blk-old")))
	}
}

func TestStoreKeepsAtMostMaxThreadsChats(t *testing.T) {
	s, path := openStore(t)
	ids := make([]string, MaxThreads+1)
	for i := 0; i <= MaxThreads; i++ {
		// chat 7 has the oldest last activity though it was not the first started: it is the one to go
		ts := int64(1000 + i)
		if i == 7 {
			ts = 1
		}
		ids[i] = start(t, s, fmt.Sprintf("blk-%03d", i), "m", ts)
	}
	if _, ok := s.Chat(ids[7]); ok {
		t.Error("the chat with the oldest last activity is still there past MaxThreads")
	}
	for _, i := range []int{0, 6, 8, MaxThreads} {
		if _, ok := s.Chat(ids[i]); !ok {
			t.Errorf("chat %d was dropped, only the oldest goes", i)
		}
	}
	reopened, _ := OpenStore(path)
	if _, ok := reopened.Chat(ids[7]); ok {
		t.Error("the dropped chat came back from the file")
	}
	if got := len(reopened.chats); got != MaxThreads {
		t.Errorf("the file holds %d chats, want %d", got, MaxThreads)
	}
}

// MaxThreads counts chats, not blocks: one block's many chats count each
func TestStoreCountsChatsNotBlocks(t *testing.T) {
	s, _ := openStore(t)
	var first string
	for i := 0; i <= MaxThreads; i++ {
		id := start(t, s, "one-block", fmt.Sprintf("m%03d", i), int64(100+i))
		if i == 0 {
			first = id
		}
	}
	if got := len(s.List("one-block")); got != MaxThreads {
		t.Errorf("one block holds %d chats, want %d", got, MaxThreads)
	}
	if _, ok := s.Chat(first); ok {
		t.Error("the oldest chat of the block survived the cap")
	}
}

func TestStoreNeverDropsTheChatJustStarted(t *testing.T) {
	s, _ := openStore(t)
	for i := range MaxThreads {
		start(t, s, fmt.Sprintf("blk-%03d", i), "m", int64(1000+i))
	}
	// a new chat with the oldest activity of all is still the one that was just started
	id := start(t, s, "latecomer", "m", 1)
	if _, ok := s.Chat(id); !ok {
		t.Error("the chat just started was the one dropped")
	}
}

func TestStorePrune(t *testing.T) {
	s, path := openStore(t)
	live := start(t, s, "live", "m1", 5)
	liveToo := start(t, s, "live", "m2", 6)
	gone := start(t, s, "gone", "m3", 5)
	alsoGone := start(t, s, "also-gone", "m4", 5)
	calls := map[string]int{}
	if err := s.Prune(func(id string) bool { calls[id]++; return id == "live" }); err != nil {
		t.Fatalf("Prune: %v", err)
	}
	for _, id := range []string{live, liveToo} {
		if _, ok := s.Chat(id); !ok {
			t.Error("Prune dropped a chat whose block is alive")
		}
	}
	for _, id := range []string{gone, alsoGone} {
		if _, ok := s.Chat(id); ok {
			t.Errorf("Prune kept chat %s, whose block is not alive", id)
		}
	}
	if calls["live"] != 1 {
		t.Errorf("alive was asked about the block %d times, want once however many chats it holds", calls["live"])
	}
	reopened, _ := OpenStore(path)
	if _, ok := reopened.Chat(gone); ok {
		t.Error("the pruned chat came back from the file")
	}
	if _, ok := reopened.Chat(live); !ok {
		t.Error("the live chat did not reach the file")
	}
}

func TestStorePruneMayAskTheStore(t *testing.T) {
	// alive reads a chat's block from the database in production; nothing says it never reads the store
	s, _ := openStore(t)
	start(t, s, "blk", "m", 5)
	if err := s.Prune(func(id string) bool { return len(s.List(id)) > 0 }); err != nil {
		t.Fatalf("Prune: %v", err)
	}
}

func TestOpenStoreOnAnUnreadableFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := OpenStore(path)
	if err == nil {
		t.Error("an unreadable file is not an error: the caller logs it")
	}
	if s == nil {
		t.Fatal("OpenStore returned no store: a broken file must not stop wavesrv")
	}
	if _, err := s.Start("blk", false, "", question("m", 1)); err != nil {
		t.Errorf("a store that started empty cannot take a question: %v", err)
	}
}

func TestStoreWritesChatsWithTheirIdBtwAndAnchor(t *testing.T) {
	s, path := openStore(t)
	th, _ := s.Start("blk", true, "anchor-1", question("m1", 5))
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"id":"` + th.Id + `"`, `"btw":true`, `"anchor":"anchor-1"`} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("the file lacks %s:\n%s", want, raw)
		}
	}
}
