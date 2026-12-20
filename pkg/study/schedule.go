// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The English hours (spec 2026-12-09-study-tips-design.md, decisions 14 to 17): the schedule that turns English only on
// and off by itself. The setting is the machine-local key study:hours; the toggle it moves is the shared one in the vault.

// Hours is the setting study:hours, parsed: a range of days, and a stretch of the day, in the machine's local time.
type Hours struct {
	// Off is the schedule turned off ("off"): the other fields mean nothing.
	Off bool
	// From and To are the first and last working day, 0 for Monday to 6 for Sunday. The range runs on from From and wraps
	// past Sunday, so "sat-mon" is Saturday, Sunday and Monday.
	From, To int
	// Start and End are minutes after midnight; the hours are [Start, End), and End is at most 1440 (24:00).
	Start, End int
}

// DefaultHours is what an empty setting means: Monday to Friday, 9:00 to 18:00.
func DefaultHours() Hours {
	return Hours{From: 0, To: 4, Start: 9 * 60, End: 18 * 60}
}

var dayNames = [7]string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}

// ParseHours reads the setting: "" is the default hours, "off" the schedule turned off, otherwise `<day>-<day> HH:MM-HH:MM`
// with days from mon to sun (case aside), the hours at most 23:59 (24:00 as the end), and the end after the start. A
// setting that is none of these is an error; the Service reads it as the default and logs it once (scheduleHours).
func ParseHours(s string) (Hours, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	switch s {
	case "":
		return DefaultHours(), nil
	case "off":
		return Hours{Off: true}, nil
	}
	bad := func(why string) (Hours, error) {
		return Hours{}, fmt.Errorf("study: the hours %q are not `<day>-<day> HH:MM-HH:MM` or off: %s", s, why)
	}
	fields := strings.Fields(s)
	if len(fields) != 2 {
		return bad("want the days, then the times")
	}
	days := strings.Split(fields[0], "-")
	times := strings.Split(fields[1], "-")
	if len(days) != 2 || len(times) != 2 {
		return bad("want two days and two times, each pair joined by a dash")
	}
	var h Hours
	var ok bool
	if h.From, ok = dayIndex(days[0]); !ok {
		return bad(fmt.Sprintf("%q is not a day (mon to sun)", days[0]))
	}
	if h.To, ok = dayIndex(days[1]); !ok {
		return bad(fmt.Sprintf("%q is not a day (mon to sun)", days[1]))
	}
	if h.Start, ok = parseClock(times[0], false); !ok {
		return bad(fmt.Sprintf("%q is not a time", times[0]))
	}
	if h.End, ok = parseClock(times[1], true); !ok {
		return bad(fmt.Sprintf("%q is not a time", times[1]))
	}
	if h.End <= h.Start {
		return bad("the hours end before they start")
	}
	return h, nil
}

func dayIndex(name string) (int, bool) {
	for i, n := range dayNames {
		if n == name {
			return i, true
		}
	}
	return 0, false
}

// parseClock reads H:MM or HH:MM as minutes after midnight; 24:00 only as an end.
func parseClock(s string, isEnd bool) (int, bool) {
	hh, mm, found := strings.Cut(s, ":")
	if !found || len(hh) < 1 || len(hh) > 2 || len(mm) != 2 || !allDigits(hh) || !allDigits(mm) {
		return 0, false
	}
	h, _ := strconv.Atoi(hh)
	m, _ := strconv.Atoi(mm)
	if m > 59 || h > 24 || (h == 24 && (m != 0 || !isEnd)) {
		return 0, false
	}
	return h*60 + m, true
}

func allDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

func clockLabel(minutes int) string {
	return fmt.Sprintf("%02d:%02d", minutes/60, minutes%60)
}

// String is the setting spelled out: "off", or the form ParseHours reads, as `mon-fri 09:00-18:00`. It is what the state
// view's Hours holds.
func (h Hours) String() string {
	if h.Off {
		return "off"
	}
	return fmt.Sprintf("%s-%s %s-%s", dayNames[h.From], dayNames[h.To], clockLabel(h.Start), clockLabel(h.End))
}

// EndLabel is the end of the hours as the label shows it, "18:00".
func (h Hours) EndLabel() string {
	return clockLabel(h.End)
}

// worksOn says whether the weekday is one of the working days.
func (h Hours) worksOn(wd time.Weekday) bool {
	day := (int(wd) + 6) % 7 // time.Weekday counts from Sunday
	return (day-h.From+7)%7 <= (h.To-h.From+7)%7
}

// Inside says whether t falls in the hours: a working day, from the start up to (not including) the end. The schedule
// turned off is never inside.
func (h Hours) Inside(t time.Time) bool {
	if h.Off || !h.worksOn(t.Weekday()) {
		return false
	}
	m := t.Hour()*60 + t.Minute()
	return m >= h.Start && m < h.End
}

// NextWorkingDay is the first working day after the date of t, as YYYY-MM-DD; "" when the schedule is off. On a Friday
// of Monday to Friday it is the Monday.
func (h Hours) NextWorkingDay(t time.Time) string {
	if h.Off {
		return ""
	}
	for i := 1; i <= 7; i++ {
		if d := t.AddDate(0, 0, i); h.worksOn(d.Weekday()) {
			return d.Format(dateLayout)
		}
	}
	return ""
}

// Boundary is a start or an end of the hours: the moment, and whether it opens (Start) or closes them.
type Boundary struct {
	At    time.Time
	Start bool
}

// LastBoundary is the newest start or end of the hours at or before t; false when the schedule is off. It looks as far
// back as a week, which covers the longest gap a schedule of one working day leaves.
func (h Hours) LastBoundary(t time.Time) (Boundary, bool) {
	if h.Off {
		return Boundary{}, false
	}
	loc := t.Location()
	for back := 0; back <= 8; back++ {
		day := t.AddDate(0, 0, -back)
		if !h.worksOn(day.Weekday()) {
			continue
		}
		y, mo, d := day.Date()
		// time.Date carries minutes past 59 into the hours and days, so an end of 24:00 is midnight of the next day
		if end := time.Date(y, mo, d, 0, h.End, 0, 0, loc); !end.After(t) {
			return Boundary{At: end}, true
		}
		if start := time.Date(y, mo, d, 0, h.Start, 0, 0, loc); !start.After(t) {
			return Boundary{At: start, Start: true}, true
		}
	}
	return Boundary{}, false
}

// warnedHours remembers the settings a parse failure was logged for, so a setting read every minute logs once.
var warnedHours sync.Map

// scheduleHours is the hours of the setting study:hours, read each time so a change needs no restart: the default when
// it is empty, and also when it does not parse (logged once per setting).
func (s *Service) scheduleHours() Hours {
	setting := s.hours()
	h, err := ParseHours(setting)
	if err != nil {
		if _, seen := warnedHours.LoadOrStore(setting, true); !seen {
			log.Printf("[study] %v: reading it as the default hours (%s)", err, DefaultHours())
		}
		return DefaultHours()
	}
	return h
}

// setEnglish is a manual turn of the toggle (StudySet). A turn-on clears the off-until day (the vault does it). A turn-off
// inside this machine's hours also writes the off-until day, the next working day, so no machine's schedule turns it on
// again before then; outside the hours it is a plain turn-off, which the schedule never undoes (decision 16).
func (s *Service) setEnglish(on bool) error {
	if !on {
		if now, h := s.now(), s.scheduleHours(); h.Inside(now) {
			return s.vault.TurnOffUntil(h.NextWorkingDay(now))
		}
	}
	return s.vault.SetEnglish(on)
}

// scheduleView adds the schedule's fields to the state view (decision 17): Hours, the setting as resolved; Until, the end
// of the hours, while on inside them; OffToday, while off with an off-until day after today and the schedule on.
func (s *Service) scheduleView(v *wshrpc.StudyState) {
	h := s.scheduleHours()
	v.Hours = h.String()
	if h.Off {
		return
	}
	now := s.now()
	if v.EnglishOnly {
		if h.Inside(now) {
			v.Until = h.EndLabel()
		}
		return
	}
	v.OffToday = offUntilAfter(s.vaultState().OffUntil, now.Format(dateLayout))
}

// scheduleFile is `<MachineDir>/schedule.json`: the newest boundary this machine applied, as Unix ms. It is a machine
// fact: each machine's own hours decide what it applies, and the vault carries the result.
type scheduleFile struct {
	Applied int64 `json:"applied"`
}

// scheduleMu lets one tick run at a time in this process.
var scheduleMu sync.Mutex

// scheduleTick applies the newest start or end of the hours at or before now, once (decision 15): at the start it turns
// English only on unless today is before the off-until day, at the end it turns it off. A boundary at or before the one
// applied already is not applied again, so a manual turn at 20:00 stays until the next end, and a machine that slept
// through the start and the end applies only the end. It says whether it wrote the toggle's file; when it did, the state
// cache is dropped and the state published.
//
// A machine with no schedule.json (its first launch, or hours that were off until now) only records the newest boundary,
// so the first one it applies is the next: a launch inside the hours does not turn English only on for someone who never
// chose it, and a launch after them does not turn off what another machine turned on. A schedule.json that does not parse
// is not a first launch: it reads as no boundary applied, as before.
//
// The boundary is recorded before it is applied: a record that cannot be written means no change this minute, never a
// change repeated every minute over a manual turn. An apply that fails gives the record back, to be tried again.
func (s *Service) scheduleTick(now time.Time) bool {
	h := s.scheduleHours()
	b, ok := h.LastBoundary(now)
	if !ok {
		return false
	}
	scheduleMu.Lock()
	defer scheduleMu.Unlock()
	path := filepath.Join(s.machineDir, "schedule.json")
	prev, had := readStore[scheduleFile](path)
	if b.At.UnixMilli() <= prev.Applied {
		return false
	}
	firstLaunch := false
	if !had {
		_, err := os.Stat(path)
		firstLaunch = errors.Is(err, os.ErrNotExist)
	}
	if err := writeJSON(path, scheduleFile{Applied: b.At.UnixMilli()}); err != nil {
		log.Printf("[study] the English hours cannot be recorded, so none is applied: %v", err)
		return false
	}
	if firstLaunch {
		log.Printf("[study] the English hours start on this machine: the boundary of %s is recorded, the next one is the first applied",
			b.At.Format("Mon 2006-01-02 15:04"))
		return false
	}
	wrote, err := s.vault.applySchedule(b.Start, now.Format(dateLayout))
	if err != nil {
		log.Printf("[study] applying the English hours: %v", err)
		if rerr := writeJSON(path, prev); rerr != nil {
			log.Printf("[study] %v", rerr)
		}
		return false
	}
	if wrote {
		s.dropStateCache()
		s.emit(wshrpc.StudyPart_State, "")
	}
	return wrote
}

// StartSchedule starts the loop that applies the newest start or end of the hours to the toggle, and makes the day's
// report when it is due (ReportTick). It returns at once. The
// loop ticks when it starts (so a boundary passed while the app was closed is applied at launch, not a minute later) and
// then on each whole minute, until ctx ends. A panic in a tick is logged and the loop goes on.
func (s *Service) StartSchedule(ctx context.Context) {
	go func() {
		defer func() { panichandler.PanicHandler("study:schedule", recover()) }()
		s.safeScheduleTick()
		for {
			now := time.Now()
			wait := now.Truncate(time.Minute).Add(time.Minute).Sub(now)
			timer := time.NewTimer(wait)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
				s.safeScheduleTick()
			}
		}
	}()
}

func (s *Service) safeScheduleTick() {
	defer func() { panichandler.PanicHandler("study:scheduleTick", recover()) }()
	s.scheduleTick(s.now())
	// the day's report rides on the same minute (report.go)
	s.ReportTick(s.now())
}
