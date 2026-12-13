// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/storage"
)

type sentValues struct {
	mu   sync.Mutex
	got  []int
	done chan struct{}
}

func newSentValues() *sentValues { return &sentValues{done: make(chan struct{}, 8)} }

func (s *sentValues) out(v int) {
	s.mu.Lock()
	s.got = append(s.got, v)
	s.mu.Unlock()
	s.done <- struct{}{}
}

func (s *sentValues) all() []int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.got)
}

func (s *sentValues) wait(t *testing.T, what string) {
	t.Helper()
	select {
	case <-s.done:
	case <-time.After(2 * time.Second):
		t.Fatalf("%s was never sent", what)
	}
}

// a burst of values sends only its last, once; a value after the burst was sent starts a new one
func TestCoalescerSendsTheLastOfABurst(t *testing.T) {
	s := newSentValues()
	c := newCoalescer(30*time.Millisecond, s.out, nil)
	for i := 1; i <= 6; i++ {
		c.send(i)
	}
	s.wait(t, "the burst")
	c.send(7)
	s.wait(t, "the value after the burst")
	if got := s.all(); !slices.Equal(got, []int{6, 7}) {
		t.Fatalf("want [6 7], got %v", got)
	}
}

// a value `now` calls urgent goes out before send returns, in place of the burst held before it (it is newer), and the
// burst's timer then finds nothing to send; the values after it are held again
func TestCoalescerSendsAnUrgentValueAtOnceInPlaceOfTheHeldBurst(t *testing.T) {
	s := newSentValues()
	var lasts []int
	c := newCoalescer(40*time.Millisecond, s.out, func(last, next int) bool {
		lasts = append(lasts, last)
		return next < 0
	})
	c.send(1)
	c.send(2)
	c.send(-3)
	if got := s.all(); !slices.Equal(got, []int{-3}) {
		t.Fatalf("right after the urgent send, want [-3] sent, got %v", got)
	}
	if !slices.Equal(lasts, []int{0, 1, 2}) {
		t.Fatalf("now was given the previous value each time: want [0 1 2], got %v", lasts)
	}
	<-s.done
	time.Sleep(120 * time.Millisecond) // three of the burst's waits: its timer fired, and found nothing held
	if got := s.all(); !slices.Equal(got, []int{-3}) {
		t.Fatalf("the burst before the urgent value must not go out after it, got %v", got)
	}
	c.send(4)
	c.send(5)
	s.wait(t, "the burst after the urgent value")
	if got := s.all(); !slices.Equal(got, []int{-3, 5}) {
		t.Fatalf("want [-3 5], got %v", got)
	}
}

func TestSizingTurnedIsAPressOnTheCardNotProgress(t *testing.T) {
	sizing := func(walking string, done, total int) *storage.StorageSizing {
		return &storage.StorageSizing{Queued: []string{}, Walking: walking, Done: done, Total: total}
	}
	rep := func(z *storage.StorageSizing) storage.StorageReport {
		return storage.StorageReport{ScannedTs: 1, Sizing: z}
	}
	cases := []struct {
		name       string
		last, next *storage.StorageSizing
		want       bool
	}{
		{"idle stays idle (a category landed)", nil, nil, false},
		{"Size all or a row open started a queue", nil, sizing("/a", 0, 20), true},
		{"the queue ended", sizing("/a", 0, 1), nil, true},
		{"the next project of the queue", sizing("/a", 0, 20), sizing("/b", 1, 20), false},
		{"a project done, none walking yet", sizing("/a", 0, 20), sizing("", 1, 20), false},
		{"a row open joined a running queue", sizing("/a", 0, 20), sizing("/a", 0, 21), true},
		{"Stop sizing dropped the rest", sizing("/b", 1, 20), sizing("/b", 1, 2), true},
	}
	for _, c := range cases {
		if got := sizingTurned(rep(c.last), rep(c.next)); got != c.want {
			t.Errorf("%s: sizingTurned = %v, want %v", c.name, got, c.want)
		}
	}
}
