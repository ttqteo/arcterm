// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	hooksAppear = 100 * time.Millisecond
	hooksMax    = 800 * time.Millisecond
	// what an Await that must return at once may take on a loaded machine: well under hooksMax, so a wait that ran to
	// its end would still be seen
	hooksSlack = 400 * time.Millisecond
	// the ceiling of an Await that must get its answer: it returns the moment the answer lands, so a long one costs a
	// passing test nothing and keeps a stalled goroutine on a loaded machine from failing it
	hooksPatience = 15 * time.Second
)

func TestHooksEndThenAwaitTakesTheAnswerAtOnce(t *testing.T) {
	h := NewHooks()
	call := h.Begin("s1", "user", "k1", "system", "prompt")
	session, key, ok := h.End(call, "BETTER: x", false)
	if !ok || session != "s1" || key != "k1" {
		t.Fatalf("End = %q %q %v, want s1 k1 true", session, key, ok)
	}
	start := time.Now()
	text, ok := h.Await(context.Background(), "s1", "k1", hooksAppear, hooksMax)
	if !ok || text != "BETTER: x" {
		t.Fatalf("Await = %q %v", text, ok)
	}
	if time.Since(start) > hooksSlack {
		t.Fatalf("an answer already there took %v", time.Since(start))
	}
}

func TestHooksAwaitBeforeEndWaitsForIt(t *testing.T) {
	h := NewHooks()
	call := h.Begin("s1", "user", "k1", "system", "prompt")
	go func() {
		time.Sleep(30 * time.Millisecond)
		h.End(call, "late answer", false)
	}()
	text, ok := h.Await(context.Background(), "s1", "k1", hooksAppear, hooksPatience)
	if !ok || text != "late answer" {
		t.Fatalf("Await = %q %v", text, ok)
	}
}

func TestHooksAwaitBeforeBeginWaitsForTheBegin(t *testing.T) {
	h := NewHooks()
	go func() {
		time.Sleep(30 * time.Millisecond)
		call := h.Begin("s1", "reply", "k1", "system", "prompt")
		time.Sleep(20 * time.Millisecond)
		h.End(call, "answer", false)
	}()
	text, ok := h.Await(context.Background(), "s1", "k1", hooksPatience, hooksPatience)
	if !ok || text != "answer" {
		t.Fatalf("Await = %q %v", text, ok)
	}
}

func TestHooksAwaitGivesUp(t *testing.T) {
	cases := []struct {
		name   string
		appear time.Duration
		begin  bool
		end    string // "" none, "failed"
		within time.Duration
	}{
		{"no begin within the wait", hooksAppear, false, "", hooksAppear + hooksSlack},
		{"no mod: no wait at all", 0, false, "", hooksSlack},
		{"begun but never ended", hooksAppear, true, "", hooksMax + hooksSlack},
		{"the mod got no answer", hooksAppear, true, "failed", hooksSlack},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			h := NewHooks()
			if c.begin {
				call := h.Begin("s1", "user", "k1", "system", "prompt")
				if c.end == "failed" {
					h.End(call, "", true)
				}
			}
			start := time.Now()
			if text, ok := h.Await(context.Background(), "s1", "k1", c.appear, hooksMax); ok || text != "" {
				t.Fatalf("Await = %q %v, want no answer", text, ok)
			}
			if took := time.Since(start); took > c.within {
				t.Fatalf("waited %v, want at most %v", took, c.within)
			}
		})
	}
}

// the wait for End runs from the begin, not from the ask: a call that began long ago and never ended is given up at once
func TestHooksTheMaxWaitCountsFromTheBegin(t *testing.T) {
	h := NewHooks()
	h.Begin("s1", "user", "k1", "system", "prompt")
	time.Sleep(hooksMax + 20*time.Millisecond)
	start := time.Now()
	if _, ok := h.Await(context.Background(), "s1", "k1", hooksAppear, hooksMax); ok {
		t.Fatal("Await took an answer that never came")
	}
	if took := time.Since(start); took > hooksSlack {
		t.Fatalf("waited %v for a call that began %v ago", took, hooksMax)
	}
}

func TestHooksAwaitEndsWithItsContext(t *testing.T) {
	h := NewHooks()
	h.Begin("s1", "user", "k1", "system", "prompt")
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, ok := h.Await(ctx, "s1", "k1", time.Second, time.Minute); ok {
		t.Fatal("Await took an answer")
	}
	if took := time.Since(start); took > hooksSlack {
		t.Fatalf("an ask that gave up waited %v", took)
	}
	// and before a begin
	ctx2, cancel2 := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel2()
	start = time.Now()
	if _, ok := h.Await(ctx2, "s2", "k2", time.Minute, time.Minute); ok {
		t.Fatal("Await took an answer")
	}
	if took := time.Since(start); took > hooksSlack {
		t.Fatalf("an ask that gave up before a begin waited %v", took)
	}
}

func TestHooksACallIsOfItsSessionAndItsMessage(t *testing.T) {
	h := NewHooks()
	a := h.Begin("sA", "user", "k1", "system", "prompt")
	b := h.Begin("sB", "user", "k1", "system", "prompt")
	other := h.Begin("sA", "user", "k2", "system", "prompt")
	if a == b || a == other {
		t.Fatalf("call keys must differ: %q %q %q", a, b, other)
	}
	h.End(a, "answer of A", false)
	h.End(other, "answer of k2", false)
	if text, ok := h.Await(context.Background(), "sA", "k1", 0, hooksMax); !ok || text != "answer of A" {
		t.Errorf("session A, k1 = %q %v", text, ok)
	}
	if text, ok := h.Await(context.Background(), "sA", "k2", 0, hooksMax); !ok || text != "answer of k2" {
		t.Errorf("session A, k2 = %q %v", text, ok)
	}
	// session B's call has not ended: it must not take A's answer
	if text, ok := h.Await(context.Background(), "sB", "k1", 0, 30*time.Millisecond); ok {
		t.Errorf("session B took %q", text)
	}
	session, key, ok := h.End(b, "answer of B", false)
	if !ok || session != "sB" || key != "k1" {
		t.Errorf("End of B = %q %q %v", session, key, ok)
	}
}

func TestHooksAnEndThatIsDroppedSaysSo(t *testing.T) {
	h := NewHooks()
	if _, _, ok := h.End("nope.0000", "text", false); ok {
		t.Error("an End for a call never begun was taken")
	}
	call := h.Begin("s1", "user", "k1", "system", "prompt")
	if _, _, ok := h.End(call, "first", false); !ok {
		t.Fatal("the first End was dropped")
	}
	if _, _, ok := h.End(call, "second", false); ok {
		t.Error("a second End of the same call was taken")
	}
	if text, _ := h.Await(context.Background(), "s1", "k1", 0, hooksMax); text != "first" {
		t.Errorf("the answer = %q, want the first", text)
	}
}

func TestHooksANewerBeginReplacesAnOlderCall(t *testing.T) {
	h := NewHooks()
	first := h.Begin("s1", "user", "k1", "system", "prompt")
	got := make(chan string, 1)
	go func() {
		text, _ := h.Await(context.Background(), "s1", "k1", hooksPatience, hooksPatience)
		got <- text
	}()
	time.Sleep(30 * time.Millisecond)
	second := h.Begin("s1", "user", "k1", "system", "prompt")
	if first == second {
		t.Fatalf("two begins of one message share the key %q", first)
	}
	// the older call's End is dropped; the ask moves on to the newer call
	if _, _, ok := h.End(first, "old", false); ok {
		t.Error("the End of a replaced call was taken")
	}
	h.End(second, "new", false)
	select {
	case text := <-got:
		if text != "new" {
			t.Fatalf("Await = %q, want the newer call's answer", text)
		}
	case <-time.After(hooksPatience):
		t.Fatal("Await never woke after the newer begin")
	}
}

// the key comes back as a process argument (`wsh study end --key`), which holds no NUL or other control byte or space
func TestHooksKeyIsAProcessArgument(t *testing.T) {
	call := NewHooks().Begin("session with spaces\x00and a nul", "user", "5fc69d406541256e014eb640", "system", "prompt")
	if strings.IndexFunc(call, func(r rune) bool { return r < 0x21 || r == 0x7f }) >= 0 {
		t.Fatalf("call key %q holds a control byte or a space", call)
	}
	if !strings.HasPrefix(call, "5fc69d406541256e014eb640"+hookKeySep) {
		t.Fatalf("call key %q does not start with the message key", call)
	}
}

func TestHooksForgetsCallsPastHookKeep(t *testing.T) {
	h := NewHooks()
	old := h.Begin("s1", "user", "k1", "system", "prompt")
	h.mu.Lock()
	h.byCall[old].started = time.Now().Add(-hookKeep - time.Minute)
	h.mu.Unlock()
	h.Begin("s2", "user", "k2", "system", "prompt")
	if _, _, ok := h.End(old, "text", false); ok {
		t.Error("a call past its keep time was still taken")
	}
	h.mu.Lock()
	n, slots := len(h.byCall), len(h.bySlot)
	h.mu.Unlock()
	if n != 1 || slots != 1 {
		t.Errorf("tables hold %d calls and %d slots, want 1 and 1", n, slots)
	}
}

func TestHooksManyAsksAndEndsAtOnce(t *testing.T) {
	h := NewHooks()
	const n = 40
	var wg sync.WaitGroup
	for i := range n {
		key := string(rune('a'+i%26)) + string(rune('a'+i/26))
		wg.Add(2)
		go func() {
			defer wg.Done()
			text, ok := h.Await(context.Background(), "s", key, hooksPatience, hooksPatience)
			if !ok || text != "ans-"+key {
				t.Errorf("Await %s = %q %v", key, text, ok)
			}
		}()
		go func() {
			defer wg.Done()
			call := h.Begin("s", "user", key, "system", "prompt")
			h.End(call, "ans-"+key, false)
		}()
	}
	wg.Wait()
}
