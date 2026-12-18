// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package usagestats

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// writeMeta writes the .meta.json Claude Code keeps beside a subagent transcript
func writeMeta(t *testing.T, jsonlPath, agentType string) {
	t.Helper()
	data := fmt.Sprintf(`{"agentType":%q,"model":"inherit"}`, agentType)
	if err := os.WriteFile(strings.TrimSuffix(jsonlPath, ".jsonl")+".meta.json", []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestSubagentCostsByType(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	sub := filepath.Join(root, "proj", "s1", "subagents")
	agent := func(name, agentType string, ts time.Time, tokens int) {
		path := filepath.Join(sub, name+".jsonl")
		writeJSONL(t, path, asstLine(name, ts, testSonnet, "/w", tokens, 0, 0, 0, 0))
		if agentType != "" {
			writeMeta(t, path, agentType)
		}
	}
	agent("agent-g1", "general-purpose", now.Add(-time.Hour), 100)
	agent("agent-g2", "general-purpose", now.Add(-2*time.Hour), 200)
	agent("agent-g3", "general-purpose", now.Add(-3*24*time.Hour), 900)
	agent("agent-e1", "Explore", now.Add(-time.Hour), 5000)
	agent("agent-u1", "", now.Add(-time.Hour), 50)                          // no meta file: unknown
	agent("agent-run", "general-purpose", now.Add(-10*time.Second), 99999)  // still running
	agent("agent-old", "general-purpose", now.Add(-40*24*time.Hour), 77777) // finished before the 30 days
	got := subagentCostsIn(root, now)
	want := []SubagentCost{
		{Type: "general-purpose", Samples: 3, Mean: 400, P25: 100, P50: 200, P90: 900},
		{Type: "Explore", Samples: 1, Mean: 5000, P25: 5000, P50: 5000, P90: 5000},
		{Type: SubagentTypeUnknown, Samples: 1, Mean: 50, P25: 50, P50: 50, P90: 50},
		{Type: SubagentTypeAll, Samples: 5, Mean: 1250, P25: 100, P50: 200, P90: 5000},
	}
	if !slices.Equal(got, want) {
		t.Fatalf("costs\n%+v\nwant\n%+v", got, want)
	}
}

func TestNearestRank(t *testing.T) {
	sorted := []int64{10, 20, 30, 40}
	if p25, p90 := nearestRank(sorted, 25), nearestRank(sorted, 90); p25 != 10 || p90 != 40 {
		t.Fatalf("p25 %d p90 %d", p25, p90)
	}
	if got := nearestRank([]int64{7}, 90); got != 7 {
		t.Fatalf("one sample = %d", got)
	}
}

func TestSessionBurnCountsTheSessionAndItsSubagentsInEachWindow(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	fiveHour, week := now.Add(-5*time.Hour), now.Add(-7*24*time.Hour)
	proj := filepath.Join(root, "proj")
	// the session: a turn in the 5h window, one in the week before it, one before the week
	writeJSONL(t, filepath.Join(proj, "s1.jsonl"),
		asstLine("a1", now.Add(-time.Hour), testOpus, "/w", 100, 0, 0, 0, 0),
		asstLine("a2", now.Add(-24*time.Hour), testOpus, "/w", 10, 0, 0, 0, 0),
		asstLine("a3", now.Add(-10*24*time.Hour), testOpus, "/w", 1, 0, 0, 0, 0),
	)
	// a subagent, and one it spawned, both finished inside the 5h window
	writeJSONL(t, filepath.Join(proj, "s1", "subagents", "agent-a.jsonl"),
		asstLine("b1", now.Add(-2*time.Hour), testSonnet, "/w", 1000, 0, 0, 0, 0))
	writeJSONL(t, filepath.Join(proj, "s1", "subagents", "agent-a", "subagents", "agent-b.jsonl"),
		asstLine("c1", now.Add(-2*time.Hour), testSonnet, "/w", 3000, 0, 0, 0, 0))
	// another session in the same windows
	writeJSONL(t, filepath.Join(proj, "s2.jsonl"),
		asstLine("d1", now.Add(-time.Hour), testOpus, "/w", 50000, 0, 0, 0, 0))

	for _, path := range []string{
		filepath.Join(proj, "s1.jsonl"),
		filepath.Join(proj, "s1", "subagents", "agent-a.jsonl"), // a spawn from inside a subagent counts the whole session
	} {
		b := sessionBurn(root, path, fiveHour, week, now)
		if b.Session != "s1" {
			t.Errorf("%s: session %q", path, b.Session)
		}
		if b.SessionFiveHour != 4100 || b.SessionWeek != 4110 {
			t.Errorf("%s: session 5h/week = %d/%d, want 4100/4110", path, b.SessionFiveHour, b.SessionWeek)
		}
		if b.WindowFiveHour != 54100 || b.WindowWeek != 54110 {
			t.Errorf("%s: window 5h/week = %d/%d, want 54100/54110", path, b.WindowFiveHour, b.WindowWeek)
		}
		if b.Subagents != 2 {
			t.Errorf("%s: subagents = %d, want 2", path, b.Subagents)
		}
		// neither subagent has a meta file: two unknown samples, and the every-type row
		if len(b.Costs) != 2 || b.Costs[0].Type != SubagentTypeUnknown || b.Costs[0].Samples != 2 || b.Costs[1].Type != SubagentTypeAll {
			t.Errorf("%s: costs %+v", path, b.Costs)
		}
	}
}

func TestSessionBurnWithNoPathCountsOnlyTheWindows(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	proj := filepath.Join(root, "proj")
	writeJSONL(t, filepath.Join(proj, "s1.jsonl"), asstLine("a1", now.Add(-time.Hour), testOpus, "/w", 100, 0, 0, 0, 0))
	writeJSONL(t, filepath.Join(proj, "s1", "subagents", "agent-a.jsonl"),
		asstLine("b1", now.Add(-time.Hour), testSonnet, "/w", 1000, 0, 0, 0, 0))
	b := sessionBurn(root, "", time.Time{}, time.Time{}, now)
	if b.Session != "" || b.SessionFiveHour != 0 || b.SessionWeek != 0 || b.Subagents != 0 {
		t.Fatalf("no path = %+v, want no session numbers", b)
	}
	if b.WindowFiveHour != 1100 || b.WindowWeek != 1100 {
		t.Fatalf("window 5h/week = %d/%d, want 1100/1100 (zero cutoffs are the trailing windows)", b.WindowFiveHour, b.WindowWeek)
	}
}

// a read past its spawn's budget answers at once with the last finished read's cost rows and no window counts, and goes
// on: on 2026-11-29 a stale parse cache took a read from 0.7 s to past wsh's 5 s, and the spawn fell to the flat price
func TestSessionBurnPastItsBudgetPricesFromTheLastFinishedRead(t *testing.T) {
	freshBurnState(t, filepath.Join(t.TempDir(), "subagent-costs.json"))
	now := time.Now()
	path := filepath.Join("proj", "s1.jsonl")
	costs := []SubagentCost{{Type: SubagentTypeAll, Samples: 9, Mean: 400}}

	release := make(chan struct{})
	sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn {
		<-release
		return Burn{Session: "s1", WindowFiveHour: 7, Costs: costs}
	}
	late, cancel := context.WithCancel(context.Background())
	cancel()
	// no read has finished yet: the late answer has the session and nothing to price from
	b := SessionBurn(late, path, time.Time{}, time.Time{}, now)
	if !b.Late || b.Session != "s1" || b.Costs != nil || b.WindowFiveHour != 0 {
		t.Fatalf("late before any read = %+v, want Late, the session, no costs, no windows", b)
	}
	// the late read goes on and its costs serve the next spawn
	close(release)
	for deadline := time.Now().Add(5 * time.Second); lastFinishedCosts() == nil; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the late read never stored its costs")
		}
	}

	sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn { select {} }
	b = SessionBurn(late, path, time.Time{}, time.Time{}, now)
	if !b.Late || b.Session != "s1" || !slices.Equal(b.Costs, costs) || b.WindowFiveHour != 0 {
		t.Fatalf("late after a read = %+v, want Late with the finished read's costs and no windows", b)
	}

	sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn { return Burn{Session: "s1", WindowFiveHour: 9} }
	if b = SessionBurn(context.Background(), path, time.Time{}, time.Time{}, now); b.Late || b.WindowFiveHour != 9 {
		t.Fatalf("in time = %+v, want the read itself", b)
	}
}

// freshBurnState is a wavesrv that has just started, with its saved cost rows at savedPath, and leaves the package's
// burn state as it found it
func freshBurnState(t *testing.T, savedPath string) {
	t.Helper()
	prevScan, prevPath := sessionBurnScan, savedCostsPath
	lastCostsMu.Lock()
	prevCosts, prevLoaded := lastCosts, lastCostsLoaded
	lastCosts, lastCostsLoaded = nil, false
	lastCostsMu.Unlock()
	savedCostsPath = func() string { return savedPath }
	t.Cleanup(func() {
		sessionBurnScan, savedCostsPath = prevScan, prevPath
		lastCostsMu.Lock()
		lastCosts, lastCostsLoaded = prevCosts, prevLoaded
		lastCostsMu.Unlock()
	})
}

// the first spawn after a wavesrv restart came before the cold read (55 s on 2026-11-29) and fell to the flat price:
// a finished read's cost rows are saved, and a restarted wavesrv's late answer prices from them
func TestSessionBurnAfterARestartPricesFromTheSavedRows(t *testing.T) {
	saved := filepath.Join(t.TempDir(), "subagent-costs.json")
	freshBurnState(t, saved)
	now := time.Now()
	path := filepath.Join("proj", "s1.jsonl")
	costs := []SubagentCost{{Type: "general-purpose", Samples: 12, Mean: 300, P25: 100, P50: 250, P90: 900}, {Type: SubagentTypeAll, Samples: 12, Mean: 300, P25: 100, P50: 250, P90: 900}}
	sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn { return Burn{Session: "s1", Costs: costs} }
	if b := SessionBurn(context.Background(), path, time.Time{}, time.Time{}, now); b.Late {
		t.Fatalf("in time = %+v, want the read itself", b)
	}

	// restart: nothing in memory, and the read is cold
	freshBurnState(t, saved)
	sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn { select {} }
	late, cancel := context.WithCancel(context.Background())
	cancel()
	b := SessionBurn(late, path, time.Time{}, time.Time{}, now)
	if !b.Late || b.Session != "s1" || !slices.Equal(b.Costs, costs) {
		t.Fatalf("late after a restart = %+v, want Late with the saved rows %+v", b, costs)
	}

	// no saved rows (a first start, or a file that does not read): the late answer has nothing to price from
	for _, data := range []string{"", "not json"} {
		missing := filepath.Join(t.TempDir(), "subagent-costs.json")
		if data != "" {
			if err := os.WriteFile(missing, []byte(data), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		freshBurnState(t, missing)
		sessionBurnScan = func(string, time.Time, time.Time, time.Time) Burn { select {} }
		if b := SessionBurn(late, path, time.Time{}, time.Time{}, now); !b.Late || b.Costs != nil {
			t.Fatalf("late with saved file %q = %+v, want Late and no costs", data, b)
		}
	}
}

// the read walked every main transcript of the last 30 days, though only subagent files price a spawn that far back
// and the windows reach back a week: main transcripts last written before the week are not read
func TestSessionBurnReadsMainTranscriptsOnlyBackToTheWeek(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	week := now.Add(-7 * 24 * time.Hour)
	proj := filepath.Join(root, "proj")
	old := now.Add(-20 * 24 * time.Hour)
	written := func(path string, at time.Time, lines ...string) string {
		writeJSONL(t, path, lines...)
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
		return path
	}
	oldMain := written(filepath.Join(proj, "s-old.jsonl"), old, asstLine("o1", old, testOpus, "/w", 100, 0, 0, 0, 0))
	oldSub := written(filepath.Join(proj, "s-old", "subagents", "agent-o.jsonl"), old,
		asstLine("o2", old, testSonnet, "/w", 700, 0, 0, 0, 0))
	recent := written(filepath.Join(proj, "s1.jsonl"), now, asstLine("a1", now.Add(-time.Hour), testOpus, "/w", 50, 0, 0, 0, 0))

	var mu sync.Mutex
	parsed := map[string]bool{}
	prevRead := readFileParse
	readFileParse = func(f scanFile) fileParse {
		mu.Lock()
		parsed[f.path] = true
		mu.Unlock()
		return prevRead(f)
	}
	t.Cleanup(func() { readFileParse = prevRead })

	b := sessionBurn(root, recent, time.Time{}, week, now)
	if parsed[oldMain] {
		t.Errorf("read %s, a main transcript last written before the week", oldMain)
	}
	if !parsed[oldSub] || !parsed[recent] {
		t.Errorf("parsed %v, want the 20-day-old subagent file and the recent transcript", parsed)
	}
	// the old subagent still prices; the windows are what they were
	if len(b.Costs) != 2 || b.Costs[1].Type != SubagentTypeAll || b.Costs[1].Samples != 1 || b.Costs[1].Mean != 700 {
		t.Errorf("costs %+v, want the old subagent's one sample", b.Costs)
	}
	if b.WindowFiveHour != 50 || b.WindowWeek != 50 || b.SessionWeek != 50 {
		t.Errorf("window 5h/week %d/%d session week %d, want 50/50/50", b.WindowFiveHour, b.WindowWeek, b.SessionWeek)
	}
}
