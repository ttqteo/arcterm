// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The Monday recap (spec "Levels and the Monday rule") and the Study surface's Overview, both read from the counters, the
// mistake log and the notebook. recaps/YYYY-Www.json is named for the ISO week the recap was MADE in; it covers the week
// before (Monday to Sunday).

const (
	recapTopMistakes = 3
	recapWords       = 10
)

// RunWeekly is the Monday re-evaluation, idempotent per ISO week. It runs at the first call on or after Monday 00:00
// whose week has no recap yet (so a Monday the app was closed runs at the next open) and does nothing, returning nil,
// when that week's recap file already exists (another machine ran it and the vault synced) or state.json's
// lastRecapWeek names the week. Otherwise it applies the rule to last week's counters (MoveLevel), writes the recap,
// moves the level and returns the recap. It never touches the toggle.
func (v Vault) RunWeekly() (*wshrpc.StudyRecap, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	now := v.now()
	key := isoKey(now)
	st := v.loadState()
	if st.LastRecapWeek == key {
		return nil, nil
	}
	recapPath := v.path("recaps", key+".json")
	if _, err := os.Stat(recapPath); err == nil {
		return nil, nil
	}

	thisStart := weekStart(now)
	from := addDays(thisStart, -7)
	to := addDays(thisStart, -1)
	newLevel, reason := MoveLevel(st.Level, v.Sum(from, to))
	recap := wshrpc.StudyRecap{
		Week:     key,
		From:     from.Format(dateLayout),
		To:       to.Format(dateLayout),
		OldLevel: st.Level,
		NewLevel: newLevel,
		Reason:   reason,
		Top:      v.topOfWeek(from, thisStart, recapTopMistakes, now.Location()),
		Words:    v.recapWords(from, thisStart),
	}
	if err := writeJSON(recapPath, recap); err != nil {
		return nil, err
	}
	st.LastRecapWeek = key
	if newLevel != st.Level {
		nowMs := now.UnixMilli()
		st.Level = newLevel
		st.LevelSince = nowMs
		st.ChangedAt = nowMs
	}
	if err := v.saveState(st); err != nil {
		return nil, err
	}
	return &recap, nil
}

// recapWords is up to 10 notebook words added in [from, to), the ones the person looked up first: they chose those.
func (v Vault) recapWords(from, to time.Time) []string {
	var looked, rest []string
	for _, r := range v.readWords() {
		added := time.UnixMilli(r.Added)
		if added.Before(from) || !added.Before(to) {
			continue
		}
		if hasTag(r.Tags, TagLookedUp) {
			looked = append(looked, r.Word)
		} else {
			rest = append(rest, r.Word)
		}
	}
	words := append(looked, rest...)
	if len(words) > recapWords {
		words = words[:recapWords]
	}
	return words
}

// recaps is every recap in the vault, oldest week first. A recap that does not parse is logged and left out.
func (v Vault) recaps() []wshrpc.StudyRecap {
	dir := v.path("recaps")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []wshrpc.StudyRecap
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".json") {
			continue
		}
		r, ok := readStore[wshrpc.StudyRecap](filepath.Join(dir, name))
		if !ok {
			continue
		}
		if r.Week == "" {
			r.Week = strings.TrimSuffix(name, ".json")
		}
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Week < out[j].Week })
	return out
}

func (v Vault) sumWeek(start time.Time) Day {
	return v.Sum(start, addDays(start, 6))
}

func ratio(num, den int) float64 {
	if den <= 0 {
		return 0
	}
	return float64(num) / float64(den)
}

func percent(num, den int) int {
	return int(math.Round(100 * ratio(num, den)))
}

// firstCountedWeek is the Monday of the oldest day with counters, false when nothing was ever counted.
func (v Vault) firstCountedWeek(loc *time.Location) (time.Time, bool) {
	entries, err := os.ReadDir(v.path("days"))
	if err != nil {
		return time.Time{}, false
	}
	var first time.Time
	for _, e := range entries {
		date := strings.TrimSuffix(e.Name(), ".json")
		if e.IsDir() || date == e.Name() {
			continue
		}
		d, err := time.ParseInLocation(dateLayout, date, loc)
		if err != nil {
			continue
		}
		if first.IsZero() || d.Before(first) {
			first = d
		}
	}
	if first.IsZero() {
		return time.Time{}, false
	}
	return weekStart(first), true
}

// levelOfWeek is the level the person was on in the week starting start (key its ISO name): the stored level from the
// week it last changed on; before that the level the latest earlier recap moved to, or, with none, the one the first
// later recap moved from.
func levelOfWeek(start time.Time, key string, st VaultState, recaps []wshrpc.StudyRecap) string {
	if st.LevelSince > 0 && !weekStart(time.UnixMilli(st.LevelSince).In(start.Location())).After(start) {
		return st.Level
	}
	level := ""
	for _, r := range recaps {
		if r.Week <= key {
			level = r.NewLevel
		}
	}
	if level != "" {
		return level
	}
	for _, r := range recaps {
		if r.Week > key && r.OldLevel != "" {
			return r.OldLevel
		}
	}
	return st.Level
}

// Overview is the Study surface's Overview over the last weeks ISO weeks, this one included (4, 12; 0 for all since the
// first counted day). The four numbers are this ISO week and the one before it; the charts have one point per week,
// oldest first, even for a week nobody counted in; Recap is the newest Monday recap and Recaps the older ones in range,
// newest first. Every list is non-nil.
func (v Vault) Overview(weeks int) wshrpc.StudyOverview {
	now := v.now()
	loc := now.Location()
	thisStart := weekStart(now)
	ov := wshrpc.StudyOverview{
		Weeks:    []wshrpc.StudyWeekPoint{},
		Mistakes: v.MistakeCounts(weeks),
		Recaps:   []wshrpc.StudyRecap{},
	}

	this := v.sumWeek(thisStart)
	last := v.sumWeek(addDays(thisStart, -7))
	ov.EnglishPct = percent(this.English, this.Messages)
	ov.EnglishPctLast = percent(last.English, last.Messages)
	ov.MistakesPerMsg = ratio(this.Mistakes, this.English)
	ov.MistakesPerMsgLast = ratio(last.Mistakes, last.English)
	ov.ViOpened = this.ViOpened
	ov.Replies = this.Replies
	for d := range 7 {
		day := v.Day(addDays(thisStart, d))
		if day.Practice > 0 {
			ov.PracticeDays++
		}
		if day.Reads > 0 {
			ov.ReadDays++
		}
	}

	nowMs := now.UnixMilli()
	waits := v.waiting() // a New word that is not on today's list of new words is not due yet
	for _, w := range v.readWords() {
		if Stage(w.StudyWordEntry) == StageKnown {
			ov.Learned++
		}
		if w.Due <= nowMs && !waits(w.StudyWordEntry) {
			ov.Due++
		}
	}

	st := v.loadState()
	recaps := v.recaps()
	first, counted := thisStart, true
	if weeks > 0 {
		first = addDays(thisStart, -7*(weeks-1))
	} else {
		first, counted = v.firstCountedWeek(loc)
	}
	if counted {
		for w := first; !w.After(thisStart); w = addDays(w, 7) {
			c := v.sumWeek(w)
			key := isoKey(w)
			ov.Weeks = append(ov.Weeks, wshrpc.StudyWeekPoint{
				Week:           key,
				MistakesPerMsg: ratio(c.Mistakes, c.English),
				Level:          levelOfWeek(w, key, st, recaps),
			})
		}
	}

	if n := len(recaps); n > 0 {
		latest := recaps[n-1]
		ov.Recap = &latest
		oldest := ""
		if weeks > 0 {
			oldest = isoKey(first)
		}
		for i := n - 2; i >= 0; i-- {
			if recaps[i].Week >= oldest {
				ov.Recaps = append(ov.Recaps, recaps[i])
			}
		}
	}
	ov.Tests = v.testResults()
	return ov
}
