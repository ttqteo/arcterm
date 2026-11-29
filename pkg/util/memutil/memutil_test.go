// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memutil

import "testing"

func TestWorkersFor(t *testing.T) {
	const gb = 1 << 30
	cases := []struct {
		name  string
		limit int
		avail uint64
		want  int
	}{
		{"plenty of memory hits the limit", 8, 16 * gb, 8},
		{"2 GB available holds four", 8, 2 * gb, 4},
		{"1 GB available holds two", 8, 1 * gb, 2},
		{"almost nothing available keeps the floor", 8, 100 << 20, 2},
		{"a limit below the floor wins", 1, 16 * gb, 1},
		{"a zero limit still runs one", 0, 16 * gb, 1},
	}
	for _, c := range cases {
		if got := workersFor(c.limit, c.avail); got != c.want {
			t.Errorf("%s: workersFor(%d, %d) = %d, want %d", c.name, c.limit, c.avail, got, c.want)
		}
	}
}

func TestWorkers_unreadableMemoryReturnsLimit(t *testing.T) {
	orig := availableMem
	t.Cleanup(func() { availableMem = orig })
	availableMem = func() (uint64, bool) { return 0, false }
	if got := Workers(6); got != 6 {
		t.Fatalf("Workers(6) = %d, want 6", got)
	}
}
