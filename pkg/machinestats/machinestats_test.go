// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package machinestats

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jobqueue"
)

func TestPressureWord(t *testing.T) {
	cases := map[jobqueue.Pressure]string{
		jobqueue.PressureUnknown:  "",
		jobqueue.PressureNormal:   "normal",
		jobqueue.PressureWarn:     "high",
		jobqueue.PressureCritical: "critical",
	}
	for p, want := range cases {
		if got := PressureWord(p); got != want {
			t.Errorf("PressureWord(%d) = %q, want %q", p, got, want)
		}
	}
}

func TestWatchCPUDropsTheFirstReading(t *testing.T) {
	var mu sync.Mutex
	n := 0.0
	read := func() float64 { mu.Lock(); defer mu.Unlock(); n++; return n }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	got := make(chan float64, 10)
	go WatchCPU(ctx, read, 2*time.Millisecond, func(v float64) { got <- v })
	for _, want := range []float64{2, 3} {
		select {
		case v := <-got:
			// the first call covers the time since the one before it, not the last interval
			if v != want {
				t.Fatalf("stored %v, want %v", v, want)
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("nothing stored, want %v", want)
		}
	}
}

func TestLatestHasNoReadingUntilSet(t *testing.T) {
	var l Latest
	if _, ok := l.Get(); ok {
		t.Fatal("a reading before any was set")
	}
	l.Set(42)
	if v, ok := l.Get(); !ok || v != 42 {
		t.Fatalf("Get() = %v, %v; want 42, true", v, ok)
	}
}

func TestWatchMemoryPublishesOnChange(t *testing.T) {
	const gib = 1 << 30
	seq := []MemReading{
		{"normal", 2 * gib},
		{"normal", 2*gib + 10<<20}, // 2.0 GB still: not published
		{"normal", 1 * gib},
		{"high", 1 * gib},
		{"high", 1*gib + 20<<20}, // 1.0 GB still
		{"critical", 1 * gib},
	}
	var mu sync.Mutex
	i := 0
	read := func(context.Context) MemReading {
		mu.Lock()
		defer mu.Unlock()
		r := seq[min(i, len(seq)-1)]
		i++
		return r
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	got := make(chan MemReading, 10)
	go WatchMemory(ctx, read, 2*time.Millisecond, func(r MemReading) { got <- r })
	var readings []MemReading
	for len(readings) < 4 {
		select {
		case r := <-got:
			readings = append(readings, r)
		case <-time.After(2 * time.Second):
			t.Fatalf("published %v, want four changes", readings)
		}
	}
	want := []MemReading{seq[0], seq[2], seq[3], seq[5]}
	for k := range want {
		if readings[k] != want[k] {
			t.Fatalf("published %v, want %v", readings, want)
		}
	}
	select {
	case r := <-got:
		t.Fatalf("published %v after the last change", r)
	case <-time.After(20 * time.Millisecond):
	}
}

func TestWatchCPUFigurePublishesEachNewWholePercent(t *testing.T) {
	type reading struct {
		v  float64
		ok bool
	}
	seq := []reading{{0, false}, {38.2, true}, {37.9, true}, {100, true}, {0.3, true}}
	var mu sync.Mutex
	i := 0
	read := func() (float64, bool) {
		mu.Lock()
		defer mu.Unlock()
		r := seq[min(i, len(seq)-1)]
		i++
		return r.v, r.ok
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	got := make(chan int, 10)
	go WatchCPUFigure(ctx, read, 2*time.Millisecond, func(pct int) { got <- pct })
	for _, want := range []int{38, 100, 0} { // no reading yet publishes nothing, and 37.9 is 38 still
		select {
		case pct := <-got:
			if pct != want {
				t.Fatalf("published %d, want %d", pct, want)
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("nothing published, want %d", want)
		}
	}
	select {
	case pct := <-got:
		t.Fatalf("published %d after the last change", pct)
	case <-time.After(20 * time.Millisecond):
	}
}

func TestReadMemory(t *testing.T) {
	if r := ReadMemory(context.Background()); r.Available == 0 {
		t.Fatalf("no memory available in %+v", r)
	}
}

func TestReadReturnsMemoryAndDisk(t *testing.T) {
	st, err := Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if st.MemTotal == 0 || st.MemAvailable == 0 || st.MemAvailable > st.MemTotal {
		t.Fatalf("memory %d of %d", st.MemAvailable, st.MemTotal)
	}
	// a Mac with no swap file yet has none of either
	if st.SwapUsed > st.SwapTotal {
		t.Fatalf("swap %d used of %d", st.SwapUsed, st.SwapTotal)
	}
	if len(st.Disks) == 0 {
		t.Fatal("no disk")
	}
	for _, d := range st.Disks {
		if d.Total == 0 || d.Free > d.Total || d.Name == "" || d.Root == "" {
			t.Fatalf("disk %+v", d)
		}
		t.Logf("disk %s at %s: %d free of %d", d.Name, d.Root, d.Free, d.Total)
	}
}
