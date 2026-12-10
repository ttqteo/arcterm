// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"bufio"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The mistake log: mistakes/YYYY-MM.jsonl, one line per FIX of a corrected message (ts, kind, wrong, right). A month a
// file keeps two machines off one growing file. A line that does not parse (a torn write) is skipped.

type mistakeRow struct {
	Ts    int64  `json:"ts"`
	Kind  string `json:"kind"`
	Wrong string `json:"wrong"`
	Right string `json:"right"`
}

// normKind is the kind mistakes are grouped by: one of the fixed kinds (kinds.go). A row written before the fixed list
// holds free text and is sorted into a kind each time it is read; a fix with no kind is "other".
func normKind(kind string) string {
	return CategorizeKind(kind)
}

// LogMistakes appends one line per fix to this month's file. A fix with neither a wrong nor a right span is skipped, and
// a list with nothing to log writes nothing, not even the folder.
func (v Vault) LogMistakes(fixes []wshrpc.StudyFix) error {
	now := v.now()
	var rows []mistakeRow
	for _, f := range fixes {
		if strings.TrimSpace(f.Wrong) == "" && strings.TrimSpace(f.Right) == "" {
			continue
		}
		rows = append(rows, mistakeRow{Ts: now.UnixMilli(), Kind: normKind(f.Kind), Wrong: f.Wrong, Right: f.Right})
	}
	if len(rows) == 0 {
		return nil
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	path := v.path("mistakes", now.Format("2006-01")+".jsonl")
	for _, r := range rows {
		if err := appendLine(path, r); err != nil {
			return err
		}
	}
	return nil
}

// readMistakes is every logged fix of the month files from sinceMonth (YYYY-MM, "" for all) on, in no particular order.
func (v Vault) readMistakes(sinceMonth string) []mistakeRow {
	dir := v.path("mistakes")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var rows []mistakeRow
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".jsonl") || strings.TrimSuffix(name, ".jsonl") < sinceMonth {
			continue
		}
		f, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			log.Printf("[study] reading %s: %v", name, err)
			continue
		}
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
		for sc.Scan() {
			var row mistakeRow
			if err := json.Unmarshal(sc.Bytes(), &row); err != nil {
				continue
			}
			rows = append(rows, row)
		}
		f.Close()
	}
	return rows
}

// aggregate groups rows by kind. Total counts the rows at or after winFrom (all of them when winFrom is zero), Week the
// ones in [weekFrom, weekTo); Example is the newest fix of the kind as "wrong → right", with Wrong and Right the same two
// spans apart. The most repeated come first.
func aggregate(rows []mistakeRow, loc *time.Location, winFrom, weekFrom, weekTo time.Time) []wshrpc.StudyMistakeCount {
	type group struct {
		count  wshrpc.StudyMistakeCount
		newest int64
		hasEg  bool
	}
	groups := map[string]*group{}
	for _, r := range rows {
		t := time.UnixMilli(r.Ts).In(loc)
		if !winFrom.IsZero() && t.Before(winFrom) {
			continue
		}
		kind := normKind(r.Kind)
		g := groups[kind]
		if g == nil {
			g = &group{count: wshrpc.StudyMistakeCount{Kind: kind}}
			groups[kind] = g
		}
		g.count.Total++
		if !t.Before(weekFrom) && t.Before(weekTo) {
			g.count.Week++
		}
		if !g.hasEg || r.Ts >= g.newest {
			g.newest = r.Ts
			g.hasEg = true
			g.count.Wrong = strings.TrimSpace(r.Wrong)
			g.count.Right = strings.TrimSpace(r.Right)
			g.count.Example = g.count.Wrong + " → " + g.count.Right
		}
	}
	out := make([]wshrpc.StudyMistakeCount, 0, len(groups))
	for _, g := range groups {
		out = append(out, g.count)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		if a.Week != b.Week {
			return a.Week > b.Week
		}
		return a.Kind < b.Kind
	})
	return out
}

// MistakeCounts is the repeated mistakes of the last weeks ISO weeks, this one included (0 for all of them): per kind how
// often in the window (Total) and in the current ISO week (Week), most repeated first. Never nil.
func (v Vault) MistakeCounts(weeks int) []wshrpc.StudyMistakeCount {
	now := v.now()
	thisStart := weekStart(now)
	var winFrom time.Time
	since := ""
	if weeks > 0 {
		winFrom = addDays(thisStart, -7*(weeks-1))
		since = winFrom.AddDate(0, -1, 0).Format("2006-01")
	}
	return aggregate(v.readMistakes(since), now.Location(), winFrom, thisStart, addDays(thisStart, 7))
}

// topOfWeek is the n kinds repeated most in [from, to), with their count in that week and in all, for a Monday recap.
func (v Vault) topOfWeek(from, to time.Time, n int, loc *time.Location) []wshrpc.StudyMistakeCount {
	var inWeek []wshrpc.StudyMistakeCount
	for _, c := range aggregate(v.readMistakes(""), loc, time.Time{}, from, to) {
		if c.Week > 0 {
			inWeek = append(inWeek, c)
		}
	}
	sort.SliceStable(inWeek, func(i, j int) bool {
		a, b := inWeek[i], inWeek[j]
		if a.Week != b.Week {
			return a.Week > b.Week
		}
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		return a.Kind < b.Kind
	})
	if len(inWeek) > n {
		inWeek = inWeek[:n]
	}
	return inWeek
}
