// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// tabWorld scripts conductorTabRead: the tabs' metas by id, the tab ids that fail to read, and how many reads were made.
type tabWorld struct {
	metas map[string]waveobj.MetaMapType
	fail  map[string]bool
	reads int
}

func newTabWorld(t *testing.T) *tabWorld {
	t.Helper()
	w := &tabWorld{metas: map[string]waveobj.MetaMapType{}, fail: map[string]bool{}}
	swap(t, &conductorTabRead, func(_ context.Context, tabId string) (*waveobj.Tab, error) {
		w.reads++
		if w.fail[tabId] {
			return nil, errors.New("the store is down")
		}
		meta, ok := w.metas[tabId]
		if !ok {
			return nil, nil // a tab that is gone reads as nil, as wstore.DBGet answers
		}
		return &waveobj.Tab{OID: tabId, Meta: meta}, nil
	})
	return w
}

func (w *tabWorld) conductor(id, effortOID string) {
	w.metas[id] = waveobj.MetaMapType{
		waveobj.MetaKey_SessionConductor: true,
		waveobj.MetaKey_SessionEffort:    waveobj.OType_Effort + ":" + effortOID,
	}
}

// worker is a tab an agent started: its agent:parenttab is parent.
func (w *tabWorld) worker(id, parent string) {
	w.metas[id] = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: parent}
}

// chain makes n tabs, "c0" the one that is asked about, each started by the next, and the last one the conductor.
func (w *tabWorld) chain(n int) {
	for i := 0; i < n-1; i++ {
		w.worker(fmt.Sprintf("c%d", i), fmt.Sprintf("c%d", i+1))
	}
	w.conductor(fmt.Sprintf("c%d", n-1), "eff-1")
}

func TestConductorAbove(t *testing.T) {
	cases := []struct {
		name      string
		build     func(w *tabWorld)
		tab       string
		wantOID   string
		wantOK    bool
		wantErr   string
		maxReads  int // 0: not checked
		wantReads int // 0: not checked
	}{
		{"the conductor's own tab", func(w *tabWorld) { w.conductor("cond", "eff-1") }, "cond", "eff-1", true, "", 0, 1},
		{"a worker the conductor started", func(w *tabWorld) {
			w.conductor("cond", "eff-1")
			w.worker("w1", "cond")
		}, "w1", "eff-1", true, "", 0, 2},
		{"a worker two levels down", func(w *tabWorld) {
			w.conductor("cond", "eff-1")
			w.worker("w1", "cond")
			w.worker("w2", "w1")
		}, "w2", "eff-1", true, "", 0, 3},
		{"a top-level agent with no parent", func(w *tabWorld) { w.metas["solo"] = waveobj.MetaMapType{} }, "solo", "", false, "", 0, 1},
		{"a tab with no meta at all", func(w *tabWorld) { w.metas["bare"] = nil }, "bare", "", false, "", 0, 1},
		{"a worker of an ordinary agent", func(w *tabWorld) {
			w.metas["agent"] = waveobj.MetaMapType{"session:effort": "effort:eff-1"} // on an initiative, but no conductor
			w.worker("w1", "agent")
		}, "w1", "", false, "", 0, 2},
		{"a loop", func(w *tabWorld) {
			w.worker("a", "b")
			w.worker("b", "a")
		}, "a", "", false, "", 0, 0},
		{"a tab that is its own parent", func(w *tabWorld) { w.worker("a", "a") }, "a", "", false, "", 0, 0},
		{"the conductor is the 8th tab read", func(w *tabWorld) { w.chain(8) }, "c0", "eff-1", true, "", 0, 8},
		{"a chain of 9 is past the limit", func(w *tabWorld) { w.chain(9) }, "c0", "", false, "", 8, 0},
		{"a chain of 20 stops reading at 8", func(w *tabWorld) { w.chain(20) }, "c0", "", false, "", 8, 0},
		{"the tab itself is gone", func(w *tabWorld) {}, "nowhere", "", false, "", 0, 1},
		{"a parent that is gone", func(w *tabWorld) { w.worker("w1", "gone") }, "w1", "", false, "", 0, 2},
		{"a conductor flagged with no initiative", func(w *tabWorld) {
			w.metas["cond"] = waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true}
			w.worker("w1", "cond")
		}, "w1", "", true, "", 0, 2},
		{"a store error on the tab", func(w *tabWorld) { w.fail["w1"] = true }, "w1", "", false, "the store is down", 0, 0},
		{"a store error on a parent", func(w *tabWorld) {
			w.worker("w1", "p")
			w.fail["p"] = true
		}, "w1", "", false, "the store is down", 0, 0},
		{"an empty tab id", func(w *tabWorld) {}, "", "", false, "", 0, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newTabWorld(t)
			tc.build(w)
			oid, ok, err := conductorAbove(context.Background(), tc.tab)
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("conductorAbove error = %v, want one containing %q", err, tc.wantErr)
				}
				if ok || oid != "" {
					t.Fatalf("conductorAbove with an error answered (%q, %v), want (\"\", false)", oid, ok)
				}
				return
			}
			if err != nil {
				t.Fatalf("conductorAbove error = %v, want none", err)
			}
			if oid != tc.wantOID || ok != tc.wantOK {
				t.Fatalf("conductorAbove = (%q, %v), want (%q, %v)", oid, ok, tc.wantOID, tc.wantOK)
			}
			if tc.maxReads > 0 && w.reads > tc.maxReads {
				t.Fatalf("conductorAbove read %d tabs, want at most %d", w.reads, tc.maxReads)
			}
			if tc.wantReads > 0 && w.reads != tc.wantReads {
				t.Fatalf("conductorAbove read %d tabs, want %d", w.reads, tc.wantReads)
			}
		})
	}
}

// brakeTestNow is the clock refuseBrakedStart reads in its tests (unix ms).
const brakeTestNow = int64(1_800_000_000_000)

func TestRefuseBrakedStart(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	swap(t, &brakeNow, func() time.Time { return time.UnixMilli(brakeTestNow) })

	cases := []struct {
		name   string
		record *waveobj.EffortConductor
		want   string // the refusal's code; "" for a start that goes through
	}{
		{"a conductor that is driving", &waveobj.EffortConductor{HandoffTs: 5}, ""},
		{"paused", &waveobj.EffortConductor{HandoffTs: 5, PausedTs: 9}, "EC-CONDUCTOR-PAUSED"},
		{"at its check-in", &waveobj.EffortConductor{HandoffTs: 5, CheckIn: true}, "EC-CONDUCTOR-CHECKIN"},
		{"stopped", &waveobj.EffortConductor{HandoffTs: 5, Stopped: true}, "EC-CONDUCTOR-STOPPED"},
		{"before the usage limit resets", &waveobj.EffortConductor{HandoffTs: 5, UsageUntil: brakeTestNow + 1}, "EC-CONDUCTOR-USAGE"},
		{"once the usage limit has reset", &waveobj.EffortConductor{HandoffTs: 5, UsageUntil: brakeTestNow}, ""},
		{"in its kickoff, whatever the pause says", &waveobj.EffortConductor{PausedTs: 9}, ""},
		{"finished, whatever the pause says", &waveobj.EffortConductor{HandoffTs: 5, Finished: true, PausedTs: 9}, ""},
		{"an initiative with no conductor record", nil, ""},
	}
	// a start from the conductor's tab and one from a worker started by a worker are the same start
	origins := []struct{ name, tab string }{{"the conductor's tab", "cond"}, {"its worker", "w1"}, {"a worker two levels down", "w2"}}
	for _, tc := range cases {
		for _, origin := range origins {
			t.Run(tc.name+" from "+origin.name, func(t *testing.T) {
				oid := newConductorEffort(t, tc.record)
				w := newTabWorld(t)
				w.conductor("cond", oid)
				w.worker("w1", "cond")
				w.worker("w2", "w1")
				err := refuseBrakedStart(ctx, origin.tab)
				if tc.want == "" {
					if err != nil {
						t.Fatalf("refuseBrakedStart = %v, want the start to go through", err)
					}
					return
				}
				if err == nil || !strings.Contains(err.Error(), tc.want) {
					t.Fatalf("refuseBrakedStart = %v, want %s", err, tc.want)
				}
			})
		}
	}

	t.Run("the paused refusal names the initiative", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{HandoffTs: 5, PausedTs: 9})
		w := newTabWorld(t)
		w.conductor("cond", oid)
		if err := refuseBrakedStart(ctx, "cond"); err == nil || !strings.Contains(err.Error(), oid) {
			t.Fatalf("refuseBrakedStart = %v, want one naming %s", err, oid)
		}
	})

	t.Run("a tab with no conductor above it is not braked, whatever its initiative's record says", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{HandoffTs: 5, PausedTs: 9})
		w := newTabWorld(t)
		w.conductor("cond", oid)
		w.metas["solo"] = waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + oid}
		w.worker("w1", "solo")
		for _, tab := range []string{"solo", "w1", "gone", ""} {
			if err := refuseBrakedStart(ctx, tab); err != nil {
				t.Errorf("refuseBrakedStart(%q) = %v, want none", tab, err)
			}
		}
	})

	t.Run("an initiative that is gone refuses nothing", func(t *testing.T) {
		w := newTabWorld(t)
		w.conductor("cond", "no-such-effort")
		if err := refuseBrakedStart(ctx, "cond"); err != nil {
			t.Fatalf("refuseBrakedStart = %v, want none", err)
		}
	})

	t.Run("a conductor flagged with no initiative refuses nothing", func(t *testing.T) {
		w := newTabWorld(t)
		w.metas["cond"] = waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true}
		w.worker("w1", "cond")
		if err := refuseBrakedStart(ctx, "w1"); err != nil {
			t.Fatalf("refuseBrakedStart = %v, want none", err)
		}
	})

	t.Run("a tab that cannot be read is an error, not a pass", func(t *testing.T) {
		w := newTabWorld(t)
		w.fail["w1"] = true
		err := refuseBrakedStart(ctx, "w1")
		if err == nil || !strings.Contains(err.Error(), "the store is down") {
			t.Fatalf("refuseBrakedStart = %v, want the store's error", err)
		}
	})

	t.Run("a conductor's initiative that cannot be read is an error, not a pass", func(t *testing.T) {
		w := newTabWorld(t)
		w.conductor("cond", "../escapes-the-vault")
		if err := refuseBrakedStart(ctx, "cond"); err == nil {
			t.Fatal("refuseBrakedStart = nil, want the read's error")
		}
	})
}
