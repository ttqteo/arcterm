// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The day's practice: today/YYYY-MM-DD.json holds that day's three questions, the answers checked so far and their fixes.
// This is only the store; the questions come from interview.go and a check is a model call (practice.go).

// validDate says whether date is a YYYY-MM-DD calendar date; it is also the file's name, so nothing else may reach disk.
func validDate(date string) bool {
	if len(date) != len(dateLayout) {
		return false
	}
	_, err := time.Parse(dateLayout, date)
	return err == nil
}

func (v Vault) todayPath(date string) string {
	return v.path("today", date+".json")
}

// Today is the practice of date, or false when that day has none yet, the date is not a date, or the file is damaged.
// Items is never nil.
func (v Vault) Today(date string) (wshrpc.StudyToday, bool) {
	if !validDate(date) {
		return wshrpc.StudyToday{}, false
	}
	t, ok := readStore[wshrpc.StudyToday](v.todayPath(date))
	if !ok {
		return wshrpc.StudyToday{}, false
	}
	if t.Items == nil {
		t.Items = []wshrpc.StudyTodayItem{}
	}
	return t, true
}

// PutToday replaces the practice of t.Date. A date that is not a YYYY-MM-DD calendar date is refused.
func (v Vault) PutToday(t wshrpc.StudyToday) error {
	if !validDate(t.Date) {
		return fmt.Errorf("study: %q is not a date (YYYY-MM-DD)", t.Date)
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	return writeJSON(v.todayPath(t.Date), t)
}
