// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

func limitEvent(hook, detail, oref string) *wps.WaveEvent {
	return &wps.WaveEvent{Event: wps.Event_AgentStatus, Data: baseds.AgentStatusData{
		ORef: oref, State: baseds.AgentState_Idle, Hook: hook, Detail: detail, Ts: 1,
	}}
}

// the blocks of these tests: a worker of a run, an agent of no run, a conductor, and two workers under the conductor
// (one started by the other)
const (
	limitRunBlock    = "5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"
	limitPlainBlock  = "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d"
	limitCondBlock   = "7b1c2d3e-4f50-4a61-8b72-93a4b5c6d7e8"
	limitWorkerBlock = "8c2d3e4f-5061-4b72-9c83-a4b5c6d7e8f9"
	limitDeepBlock   = "9d3e4f50-6172-4c83-8d94-b5c6d7e8f9a0"
)

type usageWrite struct {
	effortOID string
	untilMs   int64
}

type limitWorld struct {
	paused     []string
	err        error
	ownerAsked int
	now        time.Time
	tabs       *tabWorld
	blockTab   map[string]string // block id -> the id of its tab
	origin     map[string]string // run id -> the run's OriginTabId
	usage      []usageWrite
	usageErr   error
}

// newLimitWorld scripts what noteUsageLimit touches: the run of limitRunBlock (a top-level run "top-run" in "chan"), and
// every block's tab. The tabs are plain, no conductor above any, until a test says so with w.tabs.
func newLimitWorld(t *testing.T) *limitWorld {
	w := &limitWorld{
		now:  time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC),
		tabs: newTabWorld(t),
		blockTab: map[string]string{
			limitRunBlock:    "tab-run-worker",
			limitPlainBlock:  "tab-plain",
			limitCondBlock:   "tab-cond",
			limitWorkerBlock: "tab-worker",
			limitDeepBlock:   "tab-deep",
		},
		origin: map[string]string{},
	}
	for _, id := range []string{"tab-run-worker", "tab-plain", "tab-origin"} {
		w.tabs.metas[id] = waveobj.MetaMapType{}
	}
	swap(t, &limitGo, func(fn func()) { fn() })
	swap(t, &limitNow, func() time.Time { return w.now })
	swap(t, &limitOwnerRun, func(_ context.Context, blockORef string) (string, string, bool) {
		w.ownerAsked++
		if blockORef == "block:"+limitRunBlock {
			return "task-run", "chan", true
		}
		return "", "", false
	})
	swap(t, &limitBlockTab, func(_ context.Context, blockId string) (string, error) {
		tab, ok := w.blockTab[blockId]
		if !ok {
			return "", errors.New("block " + blockId + " is in no tab")
		}
		return tab, nil
	})
	swap(t, &limitTopRun, func(_ context.Context, channelId, runId string) (string, error) { return "top-run", nil })
	swap(t, &limitRunOrigin, func(_ context.Context, channelId, runId string) (string, error) { return w.origin[runId], nil })
	swap(t, &limitQuota, func(context.Context) *claudequota.Quota { return nil })
	swap(t, &limitPauseRun, func(_ context.Context, channelId, runId string, resumeAt time.Time) error {
		if w.err != nil {
			return w.err
		}
		w.paused = append(w.paused, channelId+"/"+runId)
		return nil
	})
	swap(t, &setConductorUsage, func(_ context.Context, effortOID string, untilMs int64) error {
		if w.usageErr != nil {
			return w.usageErr
		}
		w.usage = append(w.usage, usageWrite{effortOID, untilMs})
		return nil
	})
	return w
}

// resumeAt is the reset a pass with no quota reading waits for: runpause.LimitResumeAt's recheck, 30 minutes on.
func (w *limitWorld) resumeAt() int64 { return w.now.Add(30 * time.Minute).UnixMilli() }

// underConductor puts the conductor "cond" of initiative "eff-1" above tab-cond, tab-worker (started by it) and tab-deep
// (started by that worker).
func (w *limitWorld) underConductor() {
	w.tabs.conductor("tab-cond", "eff-1")
	w.tabs.worker("tab-worker", "tab-cond")
	w.tabs.worker("tab-deep", "tab-worker")
}

func TestUsageLimitPausesTheWorkersTopRun(t *testing.T) {
	w := newLimitWorld(t)
	noteUsageLimit(context.Background(), limitEvent(baseds.AgentHook_StopFailure, baseds.StopFailureDetail_UsageLimit, "block:5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"))
	if len(w.paused) != 1 || w.paused[0] != "chan/top-run" {
		t.Fatalf("paused %v, want the worker's top-level run", w.paused)
	}
}

func TestUsageLimitLeavesTheRestAlone(t *testing.T) {
	w := newLimitWorld(t)
	for name, ev := range map[string]*wps.WaveEvent{
		"another api error":     limitEvent(baseds.AgentHook_StopFailure, "", "block:5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"),
		"a plain stop":          limitEvent(baseds.AgentHook_Stop, "", "block:5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"),
		"an agent of no run":    limitEvent(baseds.AgentHook_StopFailure, baseds.StopFailureDetail_UsageLimit, "block:6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d"),
		"a tab-scoped report":   limitEvent(baseds.AgentHook_StopFailure, baseds.StopFailureDetail_UsageLimit, "tab:5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"),
		"an event with no data": {Event: wps.Event_AgentStatus},
	} {
		noteUsageLimit(context.Background(), ev)
		if len(w.paused) != 0 {
			t.Fatalf("%s: paused %v", name, w.paused)
		}
	}
	// a run already paused refuses, and nothing else happens
	w.err = errors.New("run top-run is already paused")
	noteUsageLimit(context.Background(), limitEvent(baseds.AgentHook_StopFailure, baseds.StopFailureDetail_UsageLimit, "block:5f3c1a2e-8b4d-4c6e-9a1f-2b3c4d5e6f70"))
	if len(w.paused) != 0 {
		t.Fatalf("paused %v on a refusal", w.paused)
	}
}

func hitLimit(block string) *wps.WaveEvent {
	return limitEvent(baseds.AgentHook_StopFailure, baseds.StopFailureDetail_UsageLimit, "block:"+block)
}

func TestUsageLimitConductorOwnStopHoldsItsStarts(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()

	noteUsageLimit(context.Background(), hitLimit(limitCondBlock))
	if want := []usageWrite{{"eff-1", w.resumeAt()}}; !slices.Equal(w.usage, want) {
		t.Fatalf("UsageUntil writes = %+v, want %+v", w.usage, want)
	}
	// the conductor's block is in no run: it is not looked up as one, and no run is paused
	if w.ownerAsked != 0 || len(w.paused) != 0 {
		t.Fatalf("a conductor's block was treated as a run's: owner asked %d times, paused %v", w.ownerAsked, w.paused)
	}
}

func TestUsageLimitConductorWorkerStopHoldsItsStarts(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()

	noteUsageLimit(context.Background(), hitLimit(limitWorkerBlock))
	noteUsageLimit(context.Background(), hitLimit(limitDeepBlock)) // started by the worker, two levels down
	want := []usageWrite{{"eff-1", w.resumeAt()}, {"eff-1", w.resumeAt()}}
	if !slices.Equal(w.usage, want) {
		t.Fatalf("UsageUntil writes = %+v, want %+v", w.usage, want)
	}
	if w.ownerAsked != 0 || len(w.paused) != 0 {
		t.Fatalf("a conductor's worker was treated as a run's: owner asked %d times, paused %v", w.ownerAsked, w.paused)
	}
}

// the reset the usage reading names is what the starts wait for, with the margin runpause.LimitResumeAt keeps
func TestUsageLimitConductorUntilIsTheReset(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()
	pct, reset := 100.0, w.now.Add(90*time.Minute).Unix()
	swap(t, &limitQuota, func(context.Context) *claudequota.Quota {
		return &claudequota.Quota{FiveHourPct: &pct, FiveHourReset: &reset}
	})

	noteUsageLimit(context.Background(), hitLimit(limitCondBlock))
	want := []usageWrite{{"eff-1", time.Unix(reset, 0).Add(2 * time.Minute).UnixMilli()}}
	if !slices.Equal(w.usage, want) {
		t.Fatalf("UsageUntil writes = %+v, want %+v", w.usage, want)
	}
}

func TestUsageLimitConductorRunPausedByLimitHoldsItsStarts(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()
	// "top-run" was started from a worker of the conductor, two levels down
	w.origin["top-run"] = "tab-deep"

	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if len(w.paused) != 1 || w.paused[0] != "chan/top-run" {
		t.Fatalf("paused %v, want the run to be paused as before", w.paused)
	}
	if want := []usageWrite{{"eff-1", w.resumeAt()}}; !slices.Equal(w.usage, want) {
		t.Fatalf("UsageUntil writes = %+v, want %+v", w.usage, want)
	}

	// started from the conductor's own tab
	w.usage = nil
	w.origin["top-run"] = "tab-cond"
	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if want := []usageWrite{{"eff-1", w.resumeAt()}}; !slices.Equal(w.usage, want) {
		t.Fatalf("a run of the conductor's own tab: UsageUntil writes = %+v, want %+v", w.usage, want)
	}
}

func TestUsageLimitConductorLeavesTheRestAlone(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()
	w.tabs.metas["tab-flagged"] = waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true} // a conductor naming no initiative
	w.blockTab[limitPlainBlock] = "tab-flagged"

	// a run whose origin has no conductor above, a run with no origin at all, a run with a gone origin tab
	for name, origin := range map[string]string{"an origin with no conductor": "tab-origin", "no origin": "", "an origin tab that is gone": "tab-gone"} {
		w.origin["top-run"] = origin
		noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
		if len(w.usage) != 0 {
			t.Fatalf("%s: UsageUntil writes = %+v, want none", name, w.usage)
		}
	}
	if len(w.paused) != 3 {
		t.Fatalf("paused %v, want the run paused each time", w.paused)
	}

	// an agent of no run and no conductor
	w.blockTab[limitPlainBlock] = "tab-plain"
	noteUsageLimit(context.Background(), hitLimit(limitPlainBlock))
	// a conductor flagged with no initiative: nothing to hold, and the block is no run's either
	w.blockTab[limitPlainBlock] = "tab-flagged"
	noteUsageLimit(context.Background(), hitLimit(limitPlainBlock))
	// reports that are not a usage limit
	noteUsageLimit(context.Background(), limitEvent(baseds.AgentHook_StopFailure, "", "block:"+limitCondBlock))
	noteUsageLimit(context.Background(), limitEvent(baseds.AgentHook_Stop, "", "block:"+limitCondBlock))
	if len(w.usage) != 0 {
		t.Fatalf("UsageUntil writes = %+v, want none", w.usage)
	}
}

// a run that was not paused by this report (another worker got there first, or the person paused it) does not hold
// the conductor's starts: the worker that paused it did
func TestUsageLimitConductorRunNotPausedHoldsNothing(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()
	w.origin["top-run"] = "tab-worker"
	w.err = errors.New("run top-run is already paused")

	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if len(w.usage) != 0 {
		t.Fatalf("UsageUntil writes = %+v, want none for a run this report did not pause", w.usage)
	}
}

// a store that cannot be read leaves the run pausing as it was, and holds nothing
func TestUsageLimitConductorUnreadableStoreDoesNotStopTheRun(t *testing.T) {
	w := newLimitWorld(t)
	w.underConductor()
	w.tabs.fail["tab-run-worker"] = true // the run worker's tab cannot be read
	w.origin["top-run"] = "tab-worker"

	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if len(w.paused) != 1 {
		t.Fatalf("paused %v, want the run paused though the block's tab could not be read", w.paused)
	}
	// the run's origin is read fine: that is what holds the conductor
	if want := []usageWrite{{"eff-1", w.resumeAt()}}; !slices.Equal(w.usage, want) {
		t.Fatalf("UsageUntil writes = %+v, want %+v", w.usage, want)
	}

	// a block that is in no tab at all
	w.usage, w.paused = nil, nil
	delete(w.blockTab, limitRunBlock)
	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if len(w.paused) != 1 {
		t.Fatalf("paused %v, want the run paused though the block's tab is unknown", w.paused)
	}

	// a write that fails is logged and nothing more: the run is paused either way
	w.blockTab[limitRunBlock] = "tab-run-worker"
	w.tabs.fail["tab-run-worker"] = false
	w.usageErr = errors.New("the vault is read-only")
	w.usage, w.paused = nil, nil
	noteUsageLimit(context.Background(), hitLimit(limitRunBlock))
	if len(w.paused) != 1 || len(w.usage) != 0 {
		t.Fatalf("paused %v, writes %+v; want the run paused and no write", w.paused, w.usage)
	}
}

// the write itself: a later reset replaces an earlier one, an earlier one never replaces a later one
func TestUsageLimitConductorWriteOnlyMovesTheResetLater(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	e := &waveobj.Effort{Title: "initiative", Conductor: &waveobj.EffortConductor{Tab: "t1", UsageUntil: 5000}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	until := func() int64 {
		got, err := effortstore.Get(ctx, e.OID)
		if err != nil {
			t.Fatal(err)
		}
		return got.Conductor.UsageUntil
	}

	for _, tc := range []struct{ set, want int64 }{{9000, 9000}, {7000, 9000}, {9000, 9000}, {12000, 12000}} {
		if err := setUsageUntil(ctx, e.OID, tc.set); err != nil {
			t.Fatalf("setUsageUntil(%d): %v", tc.set, err)
		}
		if got := until(); got != tc.want {
			t.Fatalf("after setUsageUntil(%d): UsageUntil = %d, want %d", tc.set, got, tc.want)
		}
	}

	// an initiative with no conductor, and one that is gone, are errors the caller logs
	bare := &waveobj.Effort{Title: "by hand"}
	if err := effortstore.Create(ctx, bare); err != nil {
		t.Fatal(err)
	}
	if err := setUsageUntil(ctx, bare.OID, 9000); err == nil || !strings.HasPrefix(err.Error(), "EC-NO-CONDUCTOR") {
		t.Fatalf("an initiative with no conductor must refuse with EC-NO-CONDUCTOR, got %v", err)
	}
	if err := setUsageUntil(ctx, "no-such-effort", 9000); err == nil {
		t.Fatal("an initiative that is gone must be an error")
	}
}
