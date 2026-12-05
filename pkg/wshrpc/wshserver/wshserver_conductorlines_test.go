// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func conductorTestEffort(t *testing.T, c *waveobj.EffortConductor) string {
	t.Helper()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	e := &waveobj.Effort{Title: "initiative", Conductor: c}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e.OID
}

func pendingOf(t *testing.T, oid string) []string {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	if e.Conductor == nil {
		t.Fatal("the conductor record is gone")
	}
	return e.Conductor.Pending
}

func TestQueueConductorLine(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, &waveobj.EffortConductor{Tab: "t1", Harness: "claude"})

	if err := queueConductorLine(ctx, oid, "initiative: chunk due: a"); err != nil {
		t.Fatal(err)
	}
	if err := queueConductorLine(ctx, oid, "initiative: chunk unblocked: b"); err != nil {
		t.Fatal(err)
	}
	want := []string{"initiative: chunk due: a", "initiative: chunk unblocked: b"}
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}

	// the same line twice is queued once, and the order of the others is kept
	if err := queueConductorLine(ctx, oid, "initiative: chunk due: a"); err != nil {
		t.Fatal(err)
	}
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("a line already queued was added again: Pending = %q, want %q", got, want)
	}

	// the oref form of the id is taken, as the store takes it
	if err := queueConductorLine(ctx, "effort:"+oid, "initiative: restarted"); err != nil {
		t.Fatal(err)
	}
	want = append(want, "initiative: restarted")
	if got := pendingOf(t, oid); !slices.Equal(got, want) {
		t.Fatalf("Pending = %q, want %q", got, want)
	}
}

func TestQueueConductorLineRefusals(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, nil)

	err := queueConductorLine(ctx, oid, "initiative: chunk due: a")
	if err == nil || !strings.HasPrefix(err.Error(), "EC-") {
		t.Fatalf("an initiative with no conductor must refuse with an EC- error, got %v", err)
	}
	e, gerr := effortstore.Get(ctx, oid)
	if gerr != nil {
		t.Fatal(gerr)
	}
	if e.Conductor != nil {
		t.Fatalf("a refused line must not create a conductor: %+v", e.Conductor)
	}

	if err := queueConductorLine(ctx, "no-such-effort", "initiative: restarted"); err == nil {
		t.Fatal("an initiative that does not exist must be an error")
	}
	if err := queueConductorLine(ctx, oid, ""); err == nil {
		t.Fatal("an empty line must be an error")
	}
}

// two passes queueing at once must lose neither line
func TestQueueConductorLineConcurrent(t *testing.T) {
	ctx := context.Background()
	oid := conductorTestEffort(t, &waveobj.EffortConductor{Tab: "t1"})
	lines := []string{"initiative: a", "initiative: b", "initiative: c", "initiative: d", "initiative: e"}
	var wg sync.WaitGroup
	for _, l := range lines {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := queueConductorLine(ctx, oid, l); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	got := slices.Clone(pendingOf(t, oid))
	slices.Sort(got)
	if !slices.Equal(got, lines) {
		t.Fatalf("Pending = %q, want every line once: %q", got, lines)
	}
}
