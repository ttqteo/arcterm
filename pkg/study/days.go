// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"fmt"
	"time"
)

// The daily counters: days/YYYY-MM-DD.json, one small file a day so two machines never fight over one growing file. The
// Monday rule and the Overview are sums over these.

// Day is one day's counters.
type Day struct {
	Messages    int `json:"messages"`    // study messages sent
	English     int `json:"english"`     // of those, the ones written in English
	Mistakes    int `json:"mistakes"`    // FIX lines found in them
	Replies     int `json:"replies"`     // study replies the agent wrote
	ViOpened    int `json:"viOpened"`    // Tóm tắt tiếng Việt rows opened
	ShortOpened int `json:"shortOpened"` // In short rows opened
	Lookups     int `json:"lookups"`     // Quick translate lookups of an English word or phrase
	Practice    int `json:"practice"`    // daily practice items done
	Reads       int `json:"reads"`       // slow reads checked (the first check of a day's read counts)
}

// the names Count takes
const (
	FieldMessages    = "messages"
	FieldEnglish     = "english"
	FieldMistakes    = "mistakes"
	FieldReplies     = "replies"
	FieldViOpened    = "viOpened"
	FieldShortOpened = "shortOpened"
	FieldLookups     = "lookups"
	FieldPractice    = "practice"
	FieldReads       = "reads"
)

func (d *Day) field(name string) *int {
	switch name {
	case FieldMessages:
		return &d.Messages
	case FieldEnglish:
		return &d.English
	case FieldMistakes:
		return &d.Mistakes
	case FieldReplies:
		return &d.Replies
	case FieldViOpened:
		return &d.ViOpened
	case FieldShortOpened:
		return &d.ShortOpened
	case FieldLookups:
		return &d.Lookups
	case FieldPractice:
		return &d.Practice
	case FieldReads:
		return &d.Reads
	}
	return nil
}

func (d *Day) add(o Day) {
	d.Messages += o.Messages
	d.English += o.English
	d.Mistakes += o.Mistakes
	d.Replies += o.Replies
	d.ViOpened += o.ViOpened
	d.ShortOpened += o.ShortOpened
	d.Lookups += o.Lookups
	d.Practice += o.Practice
	d.Reads += o.Reads
}

func (v Vault) dayPath(date string) string {
	return v.path("days", date+".json")
}

func (v Vault) readDay(date string) Day {
	d, _ := readStore[Day](v.dayPath(date))
	return d
}

// Count adds n to one counter of day (the calendar date in day's own zone). A counter never goes below 0; a count of 0
// writes nothing; a field that is not one of the Field names is an error.
func (v Vault) Count(day time.Time, field string, n int) error {
	var probe Day
	if probe.field(field) == nil {
		return fmt.Errorf("study: %q is not a counter", field)
	}
	if n == 0 {
		return nil
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	date := day.Format(dateLayout)
	d := v.readDay(date)
	p := d.field(field)
	*p = max(0, *p+n)
	return writeJSON(v.dayPath(date), d)
}

// Day is the counters of the calendar date of day, all zero when nobody counted on it.
func (v Vault) Day(day time.Time) Day {
	return v.readDay(day.Format(dateLayout))
}

// maxSumDays bounds Sum so a careless range cannot read the disk for years.
const maxSumDays = 3700

// Sum adds the counters of every date from from to to, both included. A range that runs backwards is zeroes.
func (v Vault) Sum(from, to time.Time) Day {
	var total Day
	end := civil(to)
	n := 0
	for d := civil(from); !d.After(end) && n < maxSumDays; d = d.AddDate(0, 0, 1) {
		total.add(v.readDay(d.Format(dateLayout)))
		n++
	}
	return total
}

// civil is the calendar date of t as midnight UTC, so a loop over dates steps whole days whatever the zone does.
func civil(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// weekStart is the Monday (midnight, in t's zone) of the ISO week t falls in: the study week runs Monday to Sunday.
func weekStart(t time.Time) time.Time {
	off := (int(t.Weekday()) + 6) % 7
	y, m, d := t.Date()
	return time.Date(y, m, d-off, 0, 0, 0, 0, t.Location())
}

// addDays moves a midnight by whole calendar days, keeping the zone's midnight across a daylight saving change.
func addDays(t time.Time, n int) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d+n, 0, 0, 0, 0, t.Location())
}

// isoKey names the ISO week t falls in: 2026-W50.
func isoKey(t time.Time) string {
	y, w := t.ISOWeek()
	return fmt.Sprintf("%04d-W%02d", y, w)
}
