// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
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

func TestStoreAppendGetAndReopen(t *testing.T) {
	s, path := openStore(t)
	if _, ok := s.Get("blk-1"); ok {
		t.Fatal("an empty store has a thread")
	}
	th, err := s.Append("blk-1", answeredQuestion("m1", 100))
	if err != nil {
		t.Fatalf("Append: %v", err)
	}
	if th.BlockId != "blk-1" || len(th.Messages) != 1 || th.Messages[0].Id != "m1" || th.Ts != 100 {
		t.Fatalf("Append answered %+v", th)
	}
	th2, err := s.Append("blk-1", answeredQuestion("m2", 250))
	if err != nil {
		t.Fatalf("second Append: %v", err)
	}
	if len(th2.Messages) != 2 || th2.Messages[1].Id != "m2" || th2.Ts != 250 {
		t.Fatalf("the second question goes after the first, in the same thread: %+v", th2)
	}
	if len(th.Messages) != 1 {
		t.Error("a thread returned earlier grew when a question was appended: a returned thread is a value")
	}

	got, ok := s.Get("blk-1")
	if !ok || !reflect.DeepEqual(got, th2) {
		t.Errorf("Get = %+v, %v, want %+v", got, ok, th2)
	}

	reopened, err := OpenStore(path)
	if err != nil {
		t.Fatalf("reopening: %v", err)
	}
	again, ok := reopened.Get("blk-1")
	if !ok || !reflect.DeepEqual(again, th2) {
		t.Errorf("the reopened store holds %+v, %v, want %+v", again, ok, th2)
	}
}

func TestStoreAppendRefusesWhatCannotBeKept(t *testing.T) {
	s, _ := openStore(t)
	if _, err := s.Append("", question("m1", 1)); err == nil {
		t.Error("Append with no block id is not an error")
	}
	if _, err := s.Append("blk", wshrpc.SideChatMessage{Question: "no id"}); err == nil {
		t.Error("Append of a message with no id is not an error")
	}
}

func TestStoreUpdate(t *testing.T) {
	s, _ := openStore(t)
	before, _ := s.Append("blk", question("m1", 100))
	th, err := s.Update("blk", "m1", func(m *wshrpc.SideChatMessage) {
		m.State, m.Answer, m.EndTs = wshrpc.SideChatState_Done, "because", 900
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	if m := th.Messages[0]; m.State != wshrpc.SideChatState_Done || m.Answer != "because" || m.Question != "why m1" {
		t.Errorf("Update left %+v", m)
	}
	if th.Ts != 900 {
		t.Errorf("the thread's last activity is %d, want 900: the answer's end", th.Ts)
	}
	if before.Messages[0].State != wshrpc.SideChatState_Queued || before.Messages[0].Answer != "" {
		t.Errorf("Update changed a thread returned before it: %+v", before.Messages[0])
	}
	if got, _ := s.Get("blk"); !reflect.DeepEqual(got, th) {
		t.Errorf("Get after Update = %+v, want %+v", got, th)
	}
	if _, err := s.Update("blk", "nope", func(*wshrpc.SideChatMessage) {}); err == nil {
		t.Error("Update of a message that is not there is not an error")
	}
	if _, err := s.Update("nope", "m1", func(*wshrpc.SideChatMessage) {}); err == nil {
		t.Error("Update in a thread that is not there is not an error")
	}
}

func TestStoreReadsAMessageLeftRunningAsFailed(t *testing.T) {
	s, path := openStore(t)
	for _, id := range []string{"queued", "answering", "done"} {
		if _, err := s.Append("blk", question(id, 10)); err != nil {
			t.Fatal(err)
		}
	}
	set := func(id, state, answer string) {
		if _, err := s.Update("blk", id, func(m *wshrpc.SideChatMessage) { m.State, m.Answer = state, answer }); err != nil {
			t.Fatal(err)
		}
	}
	set("answering", wshrpc.SideChatState_Answering, "half an answ")
	set("done", wshrpc.SideChatState_Done, "a whole answer")

	reopened, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	th, _ := reopened.Get("blk")
	byID := map[string]wshrpc.SideChatMessage{}
	for _, m := range th.Messages {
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

func TestStoreKeepsAtMostMaxThreads(t *testing.T) {
	s, path := openStore(t)
	for i := 0; i <= MaxThreads; i++ {
		// thread 7 has the oldest last activity though it was not the first appended: it is the one to go
		ts := int64(1000 + i)
		if i == 7 {
			ts = 1
		}
		if _, err := s.Append(fmt.Sprintf("blk-%03d", i), question("m", ts)); err != nil {
			t.Fatalf("Append %d: %v", i, err)
		}
	}
	if _, ok := s.Get("blk-007"); ok {
		t.Error("the thread with the oldest last activity is still there past MaxThreads")
	}
	for _, id := range []string{"blk-000", "blk-006", "blk-008", fmt.Sprintf("blk-%03d", MaxThreads)} {
		if _, ok := s.Get(id); !ok {
			t.Errorf("thread %s was dropped, only the oldest goes", id)
		}
	}
	reopened, _ := OpenStore(path)
	if _, ok := reopened.Get("blk-007"); ok {
		t.Error("the dropped thread came back from the file")
	}
	if got := len(reopened.threads); got != MaxThreads {
		t.Errorf("the file holds %d threads, want %d", got, MaxThreads)
	}
}

func TestStorePrune(t *testing.T) {
	s, path := openStore(t)
	for _, id := range []string{"live", "gone", "also-gone"} {
		if _, err := s.Append(id, question("m", 5)); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Prune(func(id string) bool { return id == "live" }); err != nil {
		t.Fatalf("Prune: %v", err)
	}
	if _, ok := s.Get("live"); !ok {
		t.Error("Prune dropped a thread whose block is alive")
	}
	for _, id := range []string{"gone", "also-gone"} {
		if _, ok := s.Get(id); ok {
			t.Errorf("Prune kept %s, whose block is not alive", id)
		}
	}
	reopened, _ := OpenStore(path)
	if _, ok := reopened.Get("gone"); ok {
		t.Error("the pruned thread came back from the file")
	}
	if _, ok := reopened.Get("live"); !ok {
		t.Error("the live thread did not reach the file")
	}
}

func TestStorePruneMayAskTheStore(t *testing.T) {
	// alive reads a thread's block from the database in production; nothing says it never reads the store
	s, _ := openStore(t)
	if _, err := s.Append("blk", question("m", 5)); err != nil {
		t.Fatal(err)
	}
	if err := s.Prune(func(id string) bool { _, ok := s.Get(id); return ok }); err != nil {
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
	if _, err := s.Append("blk", question("m", 1)); err != nil {
		t.Errorf("a store that started empty cannot take a question: %v", err)
	}
}
