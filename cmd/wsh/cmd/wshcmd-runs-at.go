// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/runqueue"
)

// runsAtForms is how the --at error names the forms it takes.
const runsAtForms = `22:00, "sat 22:00", 2026-12-20T22:00 or +2h`

var runsWeekdays = []string{"sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"}

// runsParseAt reads `wsh runs start --at` on now's clock: "22:00" is the next 22:00 (today while it is still ahead, else
// tomorrow), "sat 22:00" the next Saturday at 22:00 (today when it is Saturday and 22:00 is ahead), "2026-12-20T22:00"
// (or with a space for the T) that time, and "+2h" or "+30m" that long from now. A time not ahead of now is refused,
// so a typo never queues a run that starts at once.
func runsParseAt(s string, now time.Time) (time.Time, error) {
	s = strings.TrimSpace(s)
	bad := fmt.Errorf("--at %q: use %s", s, runsAtForms)
	if rest, ok := strings.CutPrefix(s, "+"); ok {
		d, err := time.ParseDuration(rest)
		if err != nil || d <= 0 {
			return time.Time{}, bad
		}
		return now.Add(d), nil
	}
	loc := now.Location()
	for _, layout := range []string{"2006-01-02T15:04", "2006-01-02 15:04"} {
		if t, err := time.ParseInLocation(layout, s, loc); err == nil {
			if !t.After(now) {
				return time.Time{}, fmt.Errorf("--at %s is in the past: it is %s now", s, now.Format("Mon Jan 2 15:04"))
			}
			return t, nil
		}
	}
	fields := strings.Fields(s)
	day := -1 // the weekday named, or -1 for the next such time on any day
	switch len(fields) {
	case 1:
	case 2:
		if day = runsWeekday(fields[0]); day < 0 {
			return time.Time{}, bad
		}
	default:
		return time.Time{}, bad
	}
	hour, minute, ok := runsClock(fields[len(fields)-1])
	if !ok {
		return time.Time{}, bad
	}
	for add := 0; add <= 7; add++ {
		t := time.Date(now.Year(), now.Month(), now.Day()+add, hour, minute, 0, 0, loc)
		if t.After(now) && (day < 0 || int(t.Weekday()) == day) {
			return t, nil
		}
	}
	return time.Time{}, bad // unreachable: one of eight days is ahead and on the day named
}

// runsWeekday is the weekday a word names (three letters or more of its English name, any case), or -1.
func runsWeekday(word string) int {
	word = strings.ToLower(word)
	if len(word) < 3 {
		return -1
	}
	for i, name := range runsWeekdays {
		if strings.HasPrefix(name, word) {
			return i
		}
	}
	return -1
}

// runsClock reads "22:00" or "9:30": a 24-hour clock time.
func runsClock(s string) (hour, minute int, ok bool) {
	h, m, found := strings.Cut(s, ":")
	if !found || len(h) < 1 || len(h) > 2 || len(m) != 2 {
		return 0, 0, false
	}
	hour, herr := strconv.Atoi(h)
	minute, merr := strconv.Atoi(m)
	if herr != nil || merr != nil || hour < 0 || hour > 23 || minute < 0 || minute > 59 {
		return 0, 0, false
	}
	return hour, minute, true
}

// runsAtMark is how `wsh runs list` marks a waiting entry by what it still waits for: "at 22:00" while its time is ahead
// of now (unix ms), "after <ids>" while it has an After, both joined by " · ", and "" when it waits for room only.
func runsAtMark(at int64, after []string, now int64) string {
	var parts []string
	if at > now {
		parts = append(parts, "at "+runqueue.AtLabel(at, time.UnixMilli(now)))
	}
	if len(after) > 0 {
		parts = append(parts, "after "+strings.Join(after, ", "))
	}
	return strings.Join(parts, " · ")
}
