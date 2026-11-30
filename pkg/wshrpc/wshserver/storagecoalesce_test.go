// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"sync"
	"testing"
	"time"
)

// a burst of values sends only its last, once; a value after the burst was sent starts a new one
func TestCoalescerSendsTheLastOfABurst(t *testing.T) {
	var mu sync.Mutex
	var got []int
	done := make(chan struct{}, 4)
	c := newCoalescer(30*time.Millisecond, func(v int) {
		mu.Lock()
		got = append(got, v)
		mu.Unlock()
		done <- struct{}{}
	})
	for i := 1; i <= 6; i++ {
		c.send(i)
	}
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("the burst was never sent")
	}
	c.send(7)
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("the value after the burst was never sent")
	}
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 2 || got[0] != 6 || got[1] != 7 {
		t.Fatalf("want [6 7], got %v", got)
	}
}
