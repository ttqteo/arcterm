// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestShouldPark(t *testing.T) {
	now := time.UnixMilli(1_800_000_000_000)
	old := now.Add(-ParkAfter - time.Minute).UnixMilli()
	fresh := now.Add(-time.Hour).UnixMilli()
	ended := ParkTab{TabId: "t", RunOid: "r", RunFound: true, RunStatus: "done", RunEndTs: old}
	with := func(edit func(*ParkTab)) ParkTab {
		c := ended
		edit(&c)
		return c
	}
	cases := []struct {
		name string
		tab  ParkTab
		want bool
	}{
		{"a done run's session a day on", ended, true},
		{"a cancelled run's", with(func(p *ParkTab) { p.RunStatus = "cancelled" }), true},
		{"a run that ended an hour ago", with(func(p *ParkTab) { p.RunEndTs = fresh }), false},
		{"a run still executing", with(func(p *ParkTab) { p.RunStatus = "executing" }), false},
		{"a paused run", with(func(p *ParkTab) { p.RunStatus = "paused" }), false},
		{"a blocked run", with(func(p *ParkTab) { p.RunStatus = "blocked" }), false},
		{"a session of no run", with(func(p *ParkTab) { p.RunOid = "" }), false},
		{"the active tab", with(func(p *ParkTab) { p.Active = true }), false},
		{"a live or sleeping agent", with(func(p *ParkTab) { p.Held = true }), false},
		{"a run gone from the store", ParkTab{TabId: "t", RunOid: "r"}, true},
		{"a held session of a run gone from the store", ParkTab{TabId: "t", RunOid: "r", Held: true}, false},
	}
	for _, c := range cases {
		if got := ShouldPark(c.tab, now); got != c.want {
			t.Errorf("%s: ShouldPark = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestSplitParkedKeepsBothOrders(t *testing.T) {
	keep, parked := SplitParked([]string{"a", "b", "c", "d", "e"}, func(id string) bool { return id == "b" || id == "d" })
	if !slices.Equal(keep, []string{"a", "c", "e"}) || !slices.Equal(parked, []string{"b", "d"}) {
		t.Fatalf("keep %v parked %v", keep, parked)
	}
	keep, parked = SplitParked(nil, func(string) bool { return true })
	if keep == nil || len(keep) != 0 || parked != nil {
		t.Fatalf("an empty list: keep %#v parked %#v (keep must stay a list, the workspace's tabids is never null)", keep, parked)
	}
}

func TestTakeTabId(t *testing.T) {
	ws := &waveobj.Workspace{TabIds: []string{"a", "b"}, ParkedTabIds: []string{"p", "q"}}
	if idx, ok := takeTabId(ws, "b"); !ok || idx != 1 || !slices.Equal(ws.TabIds, []string{"a"}) {
		t.Fatalf("a roster tab: idx %d ok %v tabids %v", idx, ok, ws.TabIds)
	}
	if idx, ok := takeTabId(ws, "p"); !ok || idx != -1 || !slices.Equal(ws.ParkedTabIds, []string{"q"}) {
		t.Fatalf("a parked tab: idx %d ok %v parked %v", idx, ok, ws.ParkedTabIds)
	}
	if _, ok := takeTabId(ws, "nope"); ok {
		t.Fatal("a tab of neither list was found")
	}
}

func TestMetaSet(t *testing.T) {
	for _, v := range []any{nil, "", false, float64(0), int64(0), 0} {
		if metaSet(v) {
			t.Errorf("metaSet(%#v) = true", v)
		}
	}
	for _, v := range []any{"tok", true, float64(1796118306175), int64(5)} {
		if !metaSet(v) {
			t.Errorf("metaSet(%#v) = false", v)
		}
	}
}
