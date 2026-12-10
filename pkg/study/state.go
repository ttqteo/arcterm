// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The vault half of the study facts (`<vault>/study/`, which syncs between machines): the toggle and the level here,
// the notebook in words.go, the counters in days.go, the mistake log in mistakes.go, the Monday recaps in weekly.go and
// the day's practice in todaystore.go. Every store takes its root dir, so a test runs on t.TempDir().

const dateLayout = "2006-01-02"

const (
	nudgeAfter = 72 * time.Hour     // the toggle off for more than this brings the nudge
	snoozeFor  = 7 * 24 * time.Hour // "Not this week"
)

// vaultMu serialises every read-modify-write of the vault files in this process. Reads need no lock: a write replaces
// the whole file through a rename, so a reader sees the old file or the new one, never half of either.
var vaultMu sync.Mutex

// VaultState is state.json: the toggle, the level and where the weekly rule stands. Times are Unix ms, 0 for "never".
type VaultState struct {
	EnglishOnly   bool   `json:"englishOnly"`
	Level         string `json:"level"`         // Levels
	LevelSince    int64  `json:"levelSince"`    // when the level last changed (the first turn-on starts Easy's clock)
	ChangedAt     int64  `json:"changedAt"`     // when the toggle or the level last changed
	OffSince      int64  `json:"offSince"`      // when the toggle went off; 0 while on or never on
	SnoozeUntil   int64  `json:"snoozeUntil"`   // the nudge stays off until then
	LastRecapWeek string `json:"lastRecapWeek"` // the ISO week (YYYY-Www) of the newest Monday recap this machine made
	// OffUntil is a date (YYYY-MM-DD): a turn-off inside the English hours keeps the schedule from turning the toggle on
	// again before that day, on every machine (spec decision 16). Empty while on or when the off was not inside the hours.
	OffUntil string `json:"offUntil"`
	// OffProjects is the projects English only leaves alone, by folder name in lower case (projects.go)
	OffProjects []string `json:"offProjects,omitempty"`
}

// Vault is the study folder in the vault. Now is the clock (time.Now when nil), which a test moves by hand.
type Vault struct {
	Dir string
	Now func() time.Time
}

func (v Vault) now() time.Time {
	if v.Now != nil {
		return v.Now()
	}
	return time.Now()
}

func (v Vault) path(parts ...string) string {
	return filepath.Join(append([]string{v.Dir}, parts...)...)
}

// warned remembers the files a parse failure was already logged for, so a corrupt file read on every poll does not fill
// the log.
var warned sync.Map

// readStore reads the JSON file at path. A file that is not there, or does not parse, reads as the zero T with ok false;
// a damaged file is logged once and left alone until the next write replaces it.
func readStore[T any](path string) (value T, ok bool) {
	var v T
	err := readJSON(path, &v)
	if err == nil {
		warned.Delete(path)
		return v, true
	}
	if !errors.Is(err, os.ErrNotExist) {
		if _, seen := warned.LoadOrStore(path, true); !seen {
			log.Printf("[study] %v: reading it as empty until the next write", err)
		}
	}
	var zero T
	return zero, false
}

func (v Vault) loadState() VaultState {
	st, _ := readStore[VaultState](v.path("state.json"))
	if LevelIndex(st.Level) < 0 {
		st.Level = wshrpc.StudyLevel_Easy
	}
	return st
}

func (v Vault) saveState(st VaultState) error {
	return writeJSON(v.path("state.json"), st)
}

// State is the toggle and the level as stored. A missing or damaged file is off at Easy; a level this build does not
// know reads as Easy.
func (v Vault) State() VaultState {
	return v.loadState()
}

// SetEnglish turns the toggle on or off. Setting the value it already has changes nothing, so a second "off" does not
// restart the off clock. Turning on clears the nudge, the off-until day and starts Easy's clock the first time. Turning
// off leaves an off-until day as it is: only TurnOffUntil writes one.
func (v Vault) SetEnglish(on bool) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	_, err := v.setEnglishLocked(v.loadState(), on)
	return err
}

// setEnglishLocked is SetEnglish on a state read under vaultMu. It says whether it wrote state.json. A turn-on that finds
// the toggle already on still clears an off-until day, which has no meaning while on.
func (v Vault) setEnglishLocked(st VaultState, on bool) (wrote bool, err error) {
	if st.EnglishOnly == on {
		if on && st.OffUntil != "" {
			st.OffUntil = ""
			return true, v.saveState(st)
		}
		return false, nil
	}
	nowMs := v.now().UnixMilli()
	st.EnglishOnly = on
	st.ChangedAt = nowMs
	if on {
		st.OffSince = 0
		st.SnoozeUntil = 0
		st.OffUntil = ""
		if st.LevelSince == 0 {
			st.LevelSince = nowMs
		}
	} else {
		st.OffSince = nowMs
	}
	return true, v.saveState(st)
}

// TurnOffUntil is a manual turn-off inside the English hours: the toggle goes off, and the schedule will not turn it on
// again before the date until (the next working day). It is for every machine, since state.json syncs. A toggle that is
// off already keeps its off clock and only gains the day.
func (v Vault) TurnOffUntil(until string) error {
	if _, err := time.Parse(dateLayout, until); err != nil {
		return fmt.Errorf("study: %q is not a date to stay off until", until)
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	st := v.loadState()
	if !st.EnglishOnly && st.OffUntil == until {
		return nil
	}
	if st.EnglishOnly {
		nowMs := v.now().UnixMilli()
		st.EnglishOnly = false
		st.ChangedAt = nowMs
		st.OffSince = nowMs
	}
	st.OffUntil = until
	return v.saveState(st)
}

// offUntilAfter says whether the off-until day is a real date later than today (both YYYY-MM-DD, which order as text).
func offUntilAfter(offUntil, today string) bool {
	if _, err := time.Parse(dateLayout, offUntil); err != nil {
		return false
	}
	return offUntil > today
}

// applySchedule is the schedule's start (on) or end (off) of the hours, as one step under vaultMu so a manual turn-off
// that lands between the read and the write is not undone. A start before the off-until day changes nothing. It says
// whether it wrote state.json.
func (v Vault) applySchedule(on bool, today string) (wrote bool, err error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	st := v.loadState()
	if on && offUntilAfter(st.OffUntil, today) {
		return false, nil
	}
	return v.setEnglishLocked(st, on)
}

// SetLevel is the manual change (Keep / Change level) and what the Monday run uses: a level that is not one of Levels is
// refused. Setting the level it already has changes nothing.
func (v Vault) SetLevel(level string) error {
	if LevelIndex(level) < 0 {
		return fmt.Errorf("study: %q is not a level", level)
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	st := v.loadState()
	if st.Level == level {
		return nil
	}
	nowMs := v.now().UnixMilli()
	st.Level = level
	st.LevelSince = nowMs
	st.ChangedAt = nowMs
	return v.saveState(st)
}

// Snooze is "Not this week": the nudge stays off for 7 days.
func (v Vault) Snooze() error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	st := v.loadState()
	st.SnoozeUntil = v.now().Add(snoozeFor).UnixMilli()
	return v.saveState(st)
}

// StateView is what StudyState returns: the stored toggle and level, how long it has been off, whether to nudge (off for
// more than 3 days and not snoozed), the notebook's size and due count, and how many of today's three practice items are
// done. TestDue is the Study rail's dot: this month's test is waiting (monthtest.go). machineNotesDir is the per-machine
// interview notes folder, which is not a vault fact.
func (v Vault) StateView(machineNotesDir string) wshrpc.StudyState {
	st := v.loadState()
	now := v.now()
	view := wshrpc.StudyState{
		EnglishOnly: st.EnglishOnly,
		Level:       st.Level,
		LevelSince:  st.LevelSince,
		NotesDir:    machineNotesDir,
		OffProjects: st.OffProjects,
	}
	if !st.EnglishOnly && st.OffSince > 0 {
		off := now.Sub(time.UnixMilli(st.OffSince))
		if off > 0 {
			view.OffDays = int(off / (24 * time.Hour))
		}
		view.Nudge = off > nudgeAfter && now.UnixMilli() >= st.SnoozeUntil
	}
	view.TestDue = v.testDue(now)
	nowMs := now.UnixMilli()
	words := v.readWords()
	view.Words = len(words)
	for _, w := range words {
		if w.Due <= nowMs {
			view.Due++
		}
	}
	if today, ok := v.Today(now.Format(dateLayout)); ok {
		for _, item := range today.Items {
			if item.Done {
				view.TodayDone++
			}
		}
	}
	return view
}
