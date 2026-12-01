// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build liveprobe

// Live probe: how many bytes getchannelruns answers for each channel of the real object store, measured on the
// server's own code (withoutBrainstormSessions, listedRuns, the reply's JSON) rather than estimated from the rows.
// Not part of the normal suite: it reads the live store, so it sits behind the `liveprobe` build tag.
//
//	go test -tags liveprobe -run TestRunListSizesProbe -v ./pkg/wshrpc/wshserver/
//
// Environment:
//
//	ARC_DB   object store to read (default: the packaged profile's waveterm.db)
//
// The store is opened read-only and never written. Columns, per channel and in all:
//
//	whole     a list that asks for no cut (`wsh runs list --json`, the palette, a channel's peek)
//	goal cut  the cut as it was before lists left out reports and evidence sections: the goal alone, to 300 runes
//	cut       what a cut list carries now (History, the `@` list, `wsh runs`): listedRuns(runs, false, 300)
//	origin    the run-origin index's read at launch: listedRuns(runs, true, 300)
package wshserver

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"unicode/utf8"

	_ "github.com/mattn/go-sqlite3"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// probeGoalMax is the cut the frontend's lists and `wsh runs` ask for (RUN_GOAL_MAX, runsListGoalMax)
const probeGoalMax = 300

func TestRunListSizesProbe(t *testing.T) {
	path := os.Getenv("ARC_DB")
	if path == "" {
		path = filepath.Join(os.Getenv("LOCALAPPDATA"), "dev.arc.app", "data", "db", "waveterm.db")
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("object store not found at %s (set ARC_DB): %v", path, err)
	}
	// read-only, and a busy timeout so a running wavesrv holding the write lock doesn't fail the probe
	db, err := sql.Open("sqlite3", "file:"+filepath.ToSlash(path)+"?mode=ro&_busy_timeout=5000")
	if err != nil {
		t.Fatalf("opening %s: %v", path, err)
	}
	defer db.Close()

	byChannel := map[string][]*waveobj.Run{}
	rows, err := db.Query("SELECT data FROM db_run")
	if err != nil {
		t.Fatalf("reading runs: %v", err)
	}
	for rows.Next() {
		var data []byte
		if err := rows.Scan(&data); err != nil {
			t.Fatalf("scanning a run: %v", err)
		}
		var r waveobj.Run
		if err := json.Unmarshal(data, &r); err != nil {
			t.Fatalf("decoding a run: %v", err)
		}
		byChannel[r.ChannelOID] = append(byChannel[r.ChannelOID], &r)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("reading runs: %v", err)
	}

	type sizes struct {
		channel                     string
		runs                        int
		whole, goalCut, cut, origin int
	}
	var all []sizes
	var total sizes
	for ch, runs := range byChannel {
		runs, _ = withoutBrainstormSessions(runs)
		s := sizes{
			channel: ch,
			runs:    len(runs),
			whole:   replySize(t, listedRuns(runs, false, 0)),
			goalCut: replySize(t, goalCutOnly(runs, probeGoalMax)),
			cut:     replySize(t, listedRuns(runs, false, probeGoalMax)),
			origin:  replySize(t, listedRuns(runs, true, probeGoalMax)),
		}
		all = append(all, s)
		total.runs += s.runs
		total.whole += s.whole
		total.goalCut += s.goalCut
		total.cut += s.cut
		total.origin += s.origin
	}
	sort.Slice(all, func(i, j int) bool { return all[i].whole > all[j].whole })

	var b strings.Builder
	fmt.Fprintf(&b, "%-10s %6s %10s %10s %10s %10s\n", "channel", "runs", "whole", "goal cut", "cut", "origin")
	line := func(name string, s sizes) {
		fmt.Fprintf(&b, "%-10s %6d %10s %10s %10s %10s\n", name, s.runs, mb(s.whole), mb(s.goalCut), mb(s.cut), mb(s.origin))
	}
	for i, s := range all {
		if i == 8 {
			fmt.Fprintf(&b, "… %d more channels\n", len(all)-8)
			break
		}
		line(s.channel[:min(8, len(s.channel))], s)
	}
	line(fmt.Sprintf("all (%d)", len(all)), total)
	t.Logf("getchannelruns reply sizes in %s\n%s", path, b.String())
}

// goalCutOnly is the cut a list carried before it left out reports and evidence sections: each goal to goalMax runes
func goalCutOnly(runs []*waveobj.Run, goalMax int) []*waveobj.Run {
	out := make([]*waveobj.Run, 0, len(runs))
	for _, r := range runs {
		if r == nil {
			continue
		}
		if utf8.RuneCountInString(r.Goal) > goalMax {
			cp := *r
			cp.Goal = string([]rune(r.Goal)[:goalMax])
			r = &cp
		}
		out = append(out, r)
	}
	return out
}

// replySize is the bytes of getchannelruns' reply for these runs, as the RPC encodes it
func replySize(t *testing.T, runs []*waveobj.Run) int {
	b, err := json.Marshal(&wshrpc.CommandGetChannelRunsRtnData{Runs: runs})
	if err != nil {
		t.Fatalf("encoding the reply: %v", err)
	}
	return len(b)
}

func mb(n int) string {
	return fmt.Sprintf("%.2f MB", float64(n)/1e6)
}
