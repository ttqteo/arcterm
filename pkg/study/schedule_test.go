// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The English hours: the parser and the Hours it makes, then the Service's three seams (setEnglish through Set,
// scheduleView through State, scheduleTick) on temp dirs with a clock the test moves. The tests are in the package itself
// because the tick is a method that takes its time. Helpers carry the prefix sch. Pinned days, in UTC: Mon 2026-12-07,
// Tue 12-08, Wed 12-09, Thu 12-10, Fri 12-11, Sat 12-12, Sun 12-13, Mon 12-14.

func schAt(day, hour, min int) time.Time {
	return time.Date(2026, time.December, day, hour, min, 0, 0, time.UTC)
}

func schHours(t *testing.T, setting string) Hours {
	t.Helper()
	h, err := ParseHours(setting)
	if err != nil {
		t.Fatalf("ParseHours(%q) = %v", setting, err)
	}
	return h
}

func TestScheduleParseHours(t *testing.T) {
	valid := []struct {
		in   string
		want string // String() of what it parses to
	}{
		{"", "mon-fri 09:00-18:00"},
		{"mon-fri 09:00-18:00", "mon-fri 09:00-18:00"},
		{"Mon-Sat 8:30-17:30", "mon-sat 08:30-17:30"},
		{"  TUE-thu   9:00-12:00 ", "tue-thu 09:00-12:00"},
		{"sat-mon 10:00-14:00", "sat-mon 10:00-14:00"},
		{"mon-sun 00:00-24:00", "mon-sun 00:00-24:00"},
		{"mon-mon 09:00-18:00", "mon-mon 09:00-18:00"},
		{"off", "off"},
		{" OFF ", "off"},
	}
	for _, c := range valid {
		h, err := ParseHours(c.in)
		if err != nil {
			t.Errorf("ParseHours(%q) = %v", c.in, err)
			continue
		}
		if got := h.String(); got != c.want {
			t.Errorf("ParseHours(%q).String() = %q, want %q", c.in, got, c.want)
		}
		if again, err := ParseHours(h.String()); err != nil || again != h {
			t.Errorf("the spelled-out %q does not read back as itself: %+v, %v", h.String(), again, err)
		}
	}
	invalid := []string{
		"mon-fri",                      // no times
		"09:00-18:00",                  // no days
		"mon-fri 9-18",                 // not HH:MM
		"mon-fri 18:00-09:00",          // ends before it starts
		"mon-fri 09:00-09:00",          // empty
		"mon-fri 09:00-25:00",          // no such hour
		"mon-fri 09:60-10:00",          // no such minute
		"mon-fri 09:0-10:00",           // the minutes are two digits
		"mon-fri +9:00-18:00",          // a sign is no digit
		"mon-fri 24:00-24:00",          // 24:00 only closes the hours
		"monday-friday 09:00-18:00",    // day names are three letters
		"mon–fri 09:00-18:00",          // an en dash is not a dash
		"mon fri 09:00-18:00",          // days joined by a space
		"mon-fri 09:00-18:00 and more", // extra words
		"funday-fri 09:00-18:00",       // not a day
		"every day",                    // words
	}
	for _, in := range invalid {
		if h, err := ParseHours(in); err == nil {
			t.Errorf("ParseHours(%q) = %+v, want an error", in, h)
		}
	}
}

func TestScheduleHoursInside(t *testing.T) {
	def := schHours(t, "")
	cases := []struct {
		name string
		when time.Time
		want bool
	}{
		{"Tuesday at the start", schAt(8, 9, 0), true},
		{"Tuesday a minute before", schAt(8, 8, 59), false},
		{"Tuesday a minute before the end", schAt(8, 17, 59), true},
		{"Tuesday at the end", schAt(8, 18, 0), false},
		{"Friday noon", schAt(11, 12, 0), true},
		{"Saturday noon", schAt(12, 12, 0), false},
		{"Sunday noon", schAt(13, 12, 0), false},
	}
	for _, c := range cases {
		if got := def.Inside(c.when); got != c.want {
			t.Errorf("default hours Inside(%s) = %v, want %v", c.name, got, c.want)
		}
	}
	if schHours(t, "off").Inside(schAt(8, 10, 0)) {
		t.Error("the schedule turned off was inside")
	}
	wrap := schHours(t, "sat-mon 10:00-14:00") // Saturday, Sunday, Monday
	for day, want := range map[int]bool{12: true, 13: true, 14: true, 8: false, 11: false} {
		if got := wrap.Inside(schAt(day, 11, 0)); got != want {
			t.Errorf("sat-mon Inside(Dec %d 11:00) = %v, want %v", day, got, want)
		}
	}
	allDay := schHours(t, "mon-sun 00:00-24:00")
	if !allDay.Inside(schAt(13, 23, 59)) || !allDay.Inside(schAt(8, 0, 0)) {
		t.Error("an all-day schedule was not inside at its edges")
	}
}

func TestScheduleHoursNextWorkingDay(t *testing.T) {
	cases := []struct {
		setting string
		from    time.Time
		want    string
	}{
		{"", schAt(8, 10, 0), "2026-12-09"},  // Tuesday -> Wednesday
		{"", schAt(11, 10, 0), "2026-12-14"}, // Friday -> Monday
		{"", schAt(12, 10, 0), "2026-12-14"}, // Saturday -> Monday
		{"", schAt(13, 10, 0), "2026-12-14"}, // Sunday -> Monday
		{"mon-sat 08:00-17:00", schAt(12, 10, 0), "2026-12-14"},
		{"mon-sat 08:00-17:00", schAt(11, 10, 0), "2026-12-12"},
		{"mon-sun 08:00-17:00", schAt(13, 10, 0), "2026-12-14"},
		{"mon-mon 09:00-18:00", schAt(14, 10, 0), "2026-12-21"}, // the only day comes round in a week
		{"off", schAt(8, 10, 0), ""},
	}
	for _, c := range cases {
		if got := schHours(t, c.setting).NextWorkingDay(c.from); got != c.want {
			t.Errorf("%q NextWorkingDay(%s) = %q, want %q", c.setting, c.from.Format("Mon 01-02 15:04"), got, c.want)
		}
	}
}

func TestScheduleHoursLastBoundary(t *testing.T) {
	def := schHours(t, "")
	cases := []struct {
		name      string
		h         Hours
		when      time.Time
		want      time.Time
		wantStart bool
	}{
		{"at the start", def, schAt(8, 9, 0), schAt(8, 9, 0), true},
		{"inside", def, schAt(8, 13, 0), schAt(8, 9, 0), true},
		{"a minute before the end", def, schAt(8, 17, 59), schAt(8, 9, 0), true},
		{"at the end", def, schAt(8, 18, 0), schAt(8, 18, 0), false},
		{"evening", def, schAt(8, 22, 0), schAt(8, 18, 0), false},
		{"before the start", def, schAt(8, 8, 59), schAt(7, 18, 0), false},
		{"Monday before the start", def, schAt(14, 8, 0), schAt(11, 18, 0), false},
		{"Saturday", def, schAt(12, 12, 0), schAt(11, 18, 0), false},
		{"Sunday night", def, schAt(13, 23, 0), schAt(11, 18, 0), false},
		{"one working day, a week on", schHours(t, "mon-mon 09:00-18:00"), schAt(14, 8, 0), schAt(7, 18, 0), false},
		{"an end of 24:00 is midnight", schHours(t, "mon-fri 09:00-24:00"), schAt(12, 0, 30), schAt(12, 0, 0), false},
	}
	for _, c := range cases {
		got, ok := c.h.LastBoundary(c.when)
		if !ok || !got.At.Equal(c.want) || got.Start != c.wantStart {
			t.Errorf("%s: LastBoundary(%s) = %+v, %v; want %s start=%v", c.name, c.when.Format("Mon 01-02 15:04"), got, ok, c.want.Format("Mon 01-02 15:04"), c.wantStart)
		}
	}
	if _, ok := schHours(t, "off").LastBoundary(schAt(8, 10, 0)); ok {
		t.Error("the schedule turned off has a boundary")
	}
}

func TestScheduleEndLabel(t *testing.T) {
	if got := schHours(t, "").EndLabel(); got != "18:00" {
		t.Errorf("EndLabel = %q, want 18:00", got)
	}
	if got := schHours(t, "mon-sat 8:30-17:30").EndLabel(); got != "17:30" {
		t.Errorf("EndLabel = %q, want 17:30", got)
	}
}

// schEnv is one vault with machines on it: each machine is a Service with a machine dir of its own, all on one clock.
type schEnv struct {
	t        *testing.T
	now      time.Time
	vaultDir string
	mu       sync.Mutex
	events   []wshrpc.StudyChangedData
}

func newSchEnv(t *testing.T) *schEnv {
	t.Helper()
	return &schEnv{t: t, now: schAt(7, 8, 0), vaultDir: t.TempDir()}
}

func (e *schEnv) publish(d wshrpc.StudyChangedData) {
	e.mu.Lock()
	e.events = append(e.events, d)
	e.mu.Unlock()
}

// stateEvents is how many state events were published since the last reset.
func (e *schEnv) stateEvents() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, d := range e.events {
		if d.Part == wshrpc.StudyPart_State {
			n++
		}
	}
	return n
}

func (e *schEnv) reset() {
	e.mu.Lock()
	e.events = nil
	e.mu.Unlock()
}

// machine is a Service with the given study:hours setting and a machine dir of its own that has run the hours before:
// its schedule.json holds an older boundary (schRanBefore), so its first tick applies the newest one.
func (e *schEnv) machine(hours string) *Service {
	s := e.firstLaunch(hours)
	schRanBefore(e.t, s)
	return s
}

// firstLaunch is a machine as machine makes it, but launched for the first time: no schedule.json in its machine dir.
func (e *schEnv) firstLaunch(hours string) *Service {
	return New(Config{
		VaultDir:   e.vaultDir,
		MachineDir: e.t.TempDir(),
		Hours:      func() string { return hours },
		Decks:      func() []Deck { return nil },
		Publish:    e.publish,
		Now:        func() time.Time { return e.now },
	})
}

// schRanBefore gives the machine the schedule.json of an earlier run: the end of the hours on Tuesday 2026-12-01, a week
// before any time a test ticks at.
func schRanBefore(t *testing.T, s *Service) {
	t.Helper()
	if err := writeJSON(filepath.Join(s.machineDir, "schedule.json"), scheduleFile{Applied: schAt(1, 18, 0).UnixMilli()}); err != nil {
		t.Fatal(err)
	}
}

// schApplied is the boundary the machine's schedule.json holds.
func schApplied(t *testing.T, s *Service) time.Time {
	t.Helper()
	var rec scheduleFile
	if err := readJSON(filepath.Join(s.machineDir, "schedule.json"), &rec); err != nil {
		t.Fatalf("reading schedule.json: %v", err)
	}
	return time.UnixMilli(rec.Applied).UTC()
}

// tick moves the clock to the day and time and runs one tick of the machine's schedule.
func (e *schEnv) tick(s *Service, day, hour, min int) bool {
	e.t.Helper()
	e.now = schAt(day, hour, min)
	return s.scheduleTick(e.now)
}

// set is a manual turn of the toggle on the machine at the day and time, answering the state as Set does.
func (e *schEnv) set(s *Service, on bool, day, hour, min int) wshrpc.StudyState {
	e.t.Helper()
	e.now = schAt(day, hour, min)
	st, err := s.Set(context.Background(), wshrpc.CommandStudySetData{EnglishOnly: &on})
	if err != nil {
		e.t.Fatal(err)
	}
	return st
}

func (e *schEnv) state() VaultState {
	return Vault{Dir: e.vaultDir}.State()
}

// view is the state the machine answers at the day and time.
func (e *schEnv) view(s *Service, day, hour, min int) wshrpc.StudyState {
	e.now = schAt(day, hour, min)
	return s.stateView()
}

func TestScheduleTuesdayTurnsOnAtNineAndOffAtSix(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	if e.tick(s, 8, 8, 59) || e.state().EnglishOnly {
		t.Fatal("the toggle changed before 9:00")
	}
	e.reset()
	if !e.tick(s, 8, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("9:00 on Tuesday did not turn English only on")
	}
	if e.stateEvents() != 1 {
		t.Errorf("state events = %d, want 1 for the change", e.stateEvents())
	}
	if v := e.view(s, 8, 10, 0); !v.EnglishOnly || v.Until != "18:00" || v.Hours != "mon-fri 09:00-18:00" || v.OffToday {
		t.Errorf("the view while on inside the hours = %+v, want Until 18:00 and the default Hours spelled out", v)
	}
	if e.tick(s, 8, 17, 59) || !e.state().EnglishOnly {
		t.Fatal("the toggle changed before 18:00")
	}
	if !e.tick(s, 8, 18, 0) || e.state().EnglishOnly {
		t.Fatal("18:00 did not turn English only off")
	}
	if st := e.state(); st.OffUntil != "" || st.OffSince != schAt(8, 18, 0).UnixMilli() {
		t.Errorf("after the end of the hours = %+v, want off since 18:00 and no off-until day (the schedule's own off never writes it)", st)
	}
	if v := e.view(s, 8, 18, 5); v.EnglishOnly || v.Until != "" || v.OffToday {
		t.Errorf("the view after the end = %+v, want off with no Until and no OffToday", v)
	}
	if e.stateEvents() != 2 {
		t.Errorf("state events = %d, want 2 (on, off)", e.stateEvents())
	}
}

// A first launch, with no schedule.json, inside the hours only records the 9:00 start: English only stays off for someone
// who never chose it, and the first boundary the machine applies is the next one.
func TestScheduleAFirstLaunchInsideTheHoursRecordsTheStartWithoutTurningItOn(t *testing.T) {
	e := newSchEnv(t)
	s := e.firstLaunch("")
	if e.tick(s, 8, 10, 0) || e.state().EnglishOnly {
		t.Fatal("a first launch at 10:00 on Tuesday turned English only on")
	}
	if got := schApplied(t, s); !got.Equal(schAt(8, 9, 0)) {
		t.Errorf("schedule.json holds %s, want the 9:00 start recorded", got.Format("Mon 01-02 15:04"))
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "state.json")); !os.IsNotExist(err) {
		t.Errorf("a first launch wrote the vault's state.json: %v", err)
	}
	if e.stateEvents() != 0 {
		t.Errorf("state events = %d, want none", e.stateEvents())
	}
	if v := e.view(s, 8, 10, 1); v.EnglishOnly || v.Until != "" || v.OffToday {
		t.Errorf("the view after a first launch = %+v, want off with no Until and no OffToday", v)
	}
	if e.tick(s, 8, 12, 0) || e.tick(s, 8, 18, 0) || e.state().EnglishOnly {
		t.Fatal("a later tick on Tuesday turned English only on")
	}
	if !e.tick(s, 9, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("Wednesday 9:00, the first start after the launch, did not turn English only on")
	}
}

// A first launch after the hours does not apply their end either: what another machine turned on stays on until the next
// end of the hours.
func TestScheduleAFirstLaunchAfterTheHoursLeavesAnotherMachinesTurnOn(t *testing.T) {
	e := newSchEnv(t)
	other := e.machine("")
	e.set(other, true, 8, 19, 0)
	s := e.firstLaunch("")
	e.reset()
	if e.tick(s, 8, 20, 0) || !e.state().EnglishOnly {
		t.Fatal("a first launch at 20:00 applied the 18:00 end over the other machine's turn-on")
	}
	if got := schApplied(t, s); !got.Equal(schAt(8, 18, 0)) {
		t.Errorf("schedule.json holds %s, want the 18:00 end recorded", got.Format("Mon 01-02 15:04"))
	}
	if e.stateEvents() != 0 {
		t.Errorf("state events = %d, want none", e.stateEvents())
	}
	if e.tick(s, 9, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("Wednesday 9:00 changed a toggle that was on already")
	}
	if !e.tick(s, 9, 18, 0) || e.state().EnglishOnly {
		t.Fatal("Wednesday 18:00 did not turn it off")
	}
}

// A schedule.json that does not parse is not a first launch: the machine has run the hours before, and it applies the
// newest boundary as it always did.
func TestScheduleADamagedRecordIsNotAFirstLaunch(t *testing.T) {
	e := newSchEnv(t)
	s := e.firstLaunch("")
	if err := os.WriteFile(filepath.Join(s.machineDir, "schedule.json"), []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	if !e.tick(s, 8, 10, 0) || !e.state().EnglishOnly {
		t.Fatal("a machine with a damaged schedule.json did not apply the 9:00 start")
	}
	if got := schApplied(t, s); !got.Equal(schAt(8, 9, 0)) {
		t.Errorf("schedule.json holds %s, want the 9:00 start written over the damaged record", got.Format("Mon 01-02 15:04"))
	}
}

func TestScheduleManualOffInHoursKeepsItOffUntilTheNextWorkingDay(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 8, 9, 0)
	st := e.set(s, false, 8, 10, 0)
	if st.EnglishOnly || !st.OffToday || st.Until != "" {
		t.Fatalf("the view after a manual off at 10:00 = %+v, want off with OffToday", st)
	}
	if got := e.state().OffUntil; got != "2026-12-09" {
		t.Fatalf("OffUntil = %q, want Wednesday 2026-12-09", got)
	}
	e.reset()
	if e.tick(s, 8, 18, 0) || e.tick(s, 8, 23, 0) || e.tick(s, 9, 8, 59) {
		t.Error("a tick changed the toggle while it was off for the day")
	}
	if v := e.view(s, 8, 23, 0); v.EnglishOnly || !v.OffToday {
		t.Errorf("Tuesday night = %+v, want still off with OffToday (the off-until day is after today)", v)
	}
	// on the off-until day itself it is no longer "off for today": the toggle is only waiting for 9:00 (decision 17)
	if v := e.view(s, 9, 8, 30); v.EnglishOnly || v.OffToday {
		t.Errorf("Wednesday morning before 9:00 = %+v, want off and no OffToday", v)
	}
	if !e.tick(s, 9, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("Wednesday 9:00 did not turn English only on")
	}
	if got := e.state().OffUntil; got != "" {
		t.Errorf("OffUntil = %q after the turn-on, want it cleared", got)
	}
	if v := e.view(s, 9, 9, 1); !v.EnglishOnly || v.OffToday || v.Until != "18:00" {
		t.Errorf("Wednesday after 9:00 = %+v", v)
	}
}

func TestScheduleManualOnClearsTheOffUntilDay(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 8, 9, 0)
	e.set(s, false, 8, 10, 0)
	if e.state().OffUntil == "" {
		t.Fatal("a manual off in the hours wrote no off-until day")
	}
	st := e.set(s, true, 8, 11, 0)
	if !st.EnglishOnly || st.OffToday || st.Until != "18:00" || e.state().OffUntil != "" {
		t.Fatalf("after a manual on = %+v, off-until %q; want on and the day cleared", st, e.state().OffUntil)
	}
	if !e.tick(s, 8, 18, 0) || e.state().EnglishOnly {
		t.Fatal("18:00 did not turn it off")
	}
	if !e.tick(s, 9, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("Wednesday 9:00 did not turn it on: the end of the hours must not leave an off-until day")
	}
}

func TestScheduleFridayOffInHoursWaitsUntilMonday(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 11, 9, 0)
	e.set(s, false, 11, 10, 0)
	if got := e.state().OffUntil; got != "2026-12-14" {
		t.Fatalf("OffUntil = %q, want Monday 2026-12-14", got)
	}
	for _, at := range []time.Time{schAt(11, 18, 0), schAt(12, 9, 0), schAt(13, 9, 0), schAt(14, 8, 59)} {
		if e.tick(s, at.Day(), at.Hour(), at.Minute()) || e.state().EnglishOnly {
			t.Fatalf("the toggle turned on at %s, before Monday 9:00", at.Format("Mon 15:04"))
		}
	}
	if !e.tick(s, 14, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("Monday 9:00 did not turn it on")
	}
}

func TestScheduleAnOffUntilDayFromOneMachineStopsTheOthers9am(t *testing.T) {
	e := newSchEnv(t)
	a, b := e.machine(""), e.machine("")
	e.tick(a, 7, 18, 0)
	e.tick(b, 7, 18, 0)
	// machine A runs through Tuesday morning and its person turns the toggle off at 10:00; machine B was asleep
	e.tick(a, 8, 9, 0)
	e.set(a, false, 8, 10, 0)
	if e.tick(b, 8, 14, 0) || e.state().EnglishOnly {
		t.Fatal("machine B woke at 14:00 and applied Tuesday's 9:00 over machine A's off")
	}
	if e.tick(b, 8, 14, 1) {
		t.Error("machine B applied the same boundary twice")
	}
	if !e.tick(b, 9, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("machine B did not turn it on on Wednesday at 9:00")
	}
}

func TestScheduleAMachineWakingAfterBothBoundariesAppliesOnlyTheEnd(t *testing.T) {
	// never on: the 9:00 start is not applied, or LevelSince would have been set and the file written
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 7, 18, 0)
	e.reset()
	if e.tick(s, 8, 19, 0) {
		t.Error("the tick wrote the toggle's file, so the 9:00 start was applied first")
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "state.json")); !os.IsNotExist(err) {
		t.Errorf("state.json exists after a wake at 19:00 that missed the whole day: %v", err)
	}
	if e.stateEvents() != 0 {
		t.Errorf("state events = %d, want none", e.stateEvents())
	}
	var rec scheduleFile
	if err := readJSON(filepath.Join(s.machineDir, "schedule.json"), &rec); err != nil || rec.Applied != schAt(8, 18, 0).UnixMilli() {
		t.Errorf("schedule.json = %+v, %v; want the 18:00 boundary remembered", rec, err)
	}

	// on from the evening before: one change, to off, at 19:00
	e = newSchEnv(t)
	s = e.machine("")
	e.tick(s, 7, 18, 0)
	e.set(s, true, 7, 20, 0)
	e.reset()
	if !e.tick(s, 8, 19, 0) || e.state().EnglishOnly {
		t.Fatal("a wake at 19:00 did not turn the toggle off")
	}
	if e.stateEvents() != 1 || e.state().ChangedAt != schAt(8, 19, 0).UnixMilli() {
		t.Errorf("events %d, ChangedAt %d: want one change, at 19:00", e.stateEvents(), e.state().ChangedAt)
	}
}

func TestScheduleASecondTickAtTheSameBoundaryChangesNothing(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 8, 9, 0)
	// turned off by hand without the off-until day (a person editing state.json, or another build), then ticked again
	if err := (Vault{Dir: e.vaultDir, Now: func() time.Time { return e.now }}).SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	e.reset()
	if e.tick(s, 8, 9, 0) || e.tick(s, 8, 9, 1) || e.tick(s, 8, 12, 0) {
		t.Error("a tick at the boundary that was applied already changed the toggle")
	}
	if e.state().EnglishOnly || e.stateEvents() != 0 {
		t.Errorf("EnglishOnly %v, events %d: the second tick must change nothing", e.state().EnglishOnly, e.stateEvents())
	}
}

func TestScheduleAManualOnAfterHoursStaysUntilTheNextEnd(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 8, 9, 0)
	e.tick(s, 8, 18, 0)
	st := e.set(s, true, 8, 20, 0)
	if !st.EnglishOnly || st.Until != "" || st.OffToday {
		t.Fatalf("the view after a manual on at 20:00 = %+v, want on with no Until (outside the hours)", st)
	}
	e.reset()
	for _, at := range []time.Time{schAt(8, 20, 1), schAt(9, 2, 0), schAt(9, 8, 59), schAt(9, 9, 0), schAt(9, 17, 59)} {
		if e.tick(s, at.Day(), at.Hour(), at.Minute()) || !e.state().EnglishOnly {
			t.Fatalf("the toggle changed at %s, before the next 18:00", at.Format("Mon 15:04"))
		}
	}
	if e.stateEvents() != 0 {
		t.Errorf("state events = %d, want none while nothing changed", e.stateEvents())
	}
	if v := e.view(s, 9, 12, 0); !v.EnglishOnly || v.Until != "18:00" {
		t.Errorf("Wednesday noon = %+v, want on until 18:00", v)
	}
	if !e.tick(s, 9, 18, 0) || e.state().EnglishOnly {
		t.Fatal("Wednesday 18:00 did not turn it off")
	}
}

func TestScheduleOffSettingTurnsTheScheduleOff(t *testing.T) {
	e := newSchEnv(t)
	s := e.firstLaunch("off")
	if e.tick(s, 8, 9, 0) || e.tick(s, 8, 18, 0) {
		t.Error("a schedule that is off applied a boundary")
	}
	if _, err := os.Stat(filepath.Join(s.machineDir, "schedule.json")); !os.IsNotExist(err) {
		t.Errorf("a schedule that is off remembered a boundary: %v", err)
	}
	if v := e.view(s, 8, 10, 0); v.Hours != "off" || v.Until != "" || v.OffToday || v.EnglishOnly {
		t.Errorf("the view with the schedule off = %+v, want Hours off and nothing else", v)
	}
	// a manual turn-off inside what would be the hours is a plain one
	e.set(s, true, 8, 10, 0)
	st := e.set(s, false, 8, 11, 0)
	if e.state().OffUntil != "" || st.OffToday || st.Hours != "off" {
		t.Errorf("a manual off with the schedule off: off-until %q, view %+v; want no off-until day", e.state().OffUntil, st)
	}
	// an off-until day another machine wrote does not show on this one as a label
	if err := (Vault{Dir: e.vaultDir}).TurnOffUntil("2026-12-30"); err != nil {
		t.Fatal(err)
	}
	if v := e.view(s, 8, 12, 0); v.OffToday {
		t.Errorf("OffToday with the schedule off = %+v", v)
	}
}

func TestScheduleAnUnparsableSettingIsTheDefaultAndIsLoggedOnce(t *testing.T) {
	var buf bytes.Buffer
	old := log.Writer()
	log.SetOutput(&buf)
	defer log.SetOutput(old)

	// the set of settings already logged lives as long as the process, so each run needs a setting of its own (-count=N)
	bad := "nonsense" + strconv.FormatInt(time.Now().UnixNano(), 10)
	e := newSchEnv(t)
	s := e.machine(bad)
	if !e.tick(s, 8, 9, 0) || !e.state().EnglishOnly {
		t.Fatal("an unparsable setting did not behave as the default hours at 9:00")
	}
	e.set(s, false, 8, 10, 0)
	if e.state().OffUntil != "2026-12-09" {
		t.Errorf("OffUntil = %q, want the default hours' next working day", e.state().OffUntil)
	}
	if v := e.view(s, 8, 11, 0); v.Hours != "mon-fri 09:00-18:00" {
		t.Errorf("Hours = %q, want the default spelled out", v.Hours)
	}
	if n := strings.Count(buf.String(), bad); n != 1 {
		t.Errorf("the bad setting was logged %d times, want once:\n%s", n, buf.String())
	}
}

func TestScheduleACustomSettingMovesTheBoundariesAndTheNextWorkingDay(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("mon-sat 08:30-17:30")
	if e.tick(s, 12, 8, 29) || e.state().EnglishOnly {
		t.Fatal("the toggle turned on before 8:30")
	}
	if !e.tick(s, 12, 8, 30) || !e.state().EnglishOnly {
		t.Fatal("Saturday 8:30 did not turn it on")
	}
	if v := e.view(s, 12, 9, 0); v.Until != "17:30" || v.Hours != "mon-sat 08:30-17:30" {
		t.Errorf("view = %+v, want Until 17:30", v)
	}
	e.set(s, false, 12, 10, 0)
	if got := e.state().OffUntil; got != "2026-12-14" {
		t.Errorf("OffUntil = %q, want Monday: Sunday is no working day", got)
	}
}

func TestScheduleTheSettingIsReadAgainOnEachTick(t *testing.T) {
	e := newSchEnv(t)
	setting := "off"
	s := New(Config{VaultDir: e.vaultDir, MachineDir: t.TempDir(), Hours: func() string { return setting },
		Decks: func() []Deck { return nil }, Publish: e.publish, Now: func() time.Time { return e.now }})
	schRanBefore(t, s)
	if e.tick(s, 8, 10, 0) {
		t.Fatal("applied with the schedule off")
	}
	setting = ""
	if !e.tick(s, 8, 10, 1) || !e.state().EnglishOnly {
		t.Error("turning the schedule on did not apply the day's start at the next tick")
	}
}

func TestScheduleAFailedApplyIsTriedAgain(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	// a file where the vault's state.json should be makes the write fail
	if err := os.MkdirAll(filepath.Join(e.vaultDir, "state.json"), 0o755); err != nil {
		t.Fatal(err)
	}
	if e.tick(s, 8, 9, 0) {
		t.Fatal("a write that cannot happen reported a change")
	}
	var rec scheduleFile
	_ = readJSON(filepath.Join(s.machineDir, "schedule.json"), &rec)
	if rec.Applied >= schAt(8, 9, 0).UnixMilli() {
		t.Errorf("the boundary stayed recorded after its apply failed: %+v", rec)
	}
	if err := os.RemoveAll(filepath.Join(e.vaultDir, "state.json")); err != nil {
		t.Fatal(err)
	}
	if !e.tick(s, 8, 9, 1) || !e.state().EnglishOnly {
		t.Error("the next tick did not apply the start that failed")
	}
}

func TestScheduleStartScheduleAppliesAtOnceAndStopsWithItsContext(t *testing.T) {
	e := newSchEnv(t)
	e.now = schAt(8, 10, 0)
	s := e.machine("")
	s.StartSchedule(t.Context()) // ends just before the test's cleanup
	deadline := time.Now().Add(5 * time.Second)
	for !e.state().EnglishOnly {
		if time.Now().After(deadline) {
			t.Fatal("StartSchedule did not apply the 9:00 start at once")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if e.stateEvents() != 1 {
		t.Errorf("state events = %d, want 1", e.stateEvents())
	}
}

func TestSchedulePanicInATickDoesNotEscape(t *testing.T) {
	e := newSchEnv(t)
	e.now = schAt(8, 10, 0)
	s := New(Config{VaultDir: e.vaultDir, MachineDir: t.TempDir(), Decks: func() []Deck { return nil },
		Publish: func(wshrpc.StudyChangedData) { panic("publisher blew up") }, Now: func() time.Time { return e.now }})
	schRanBefore(t, s) // so the tick applies the 9:00 start and publishes
	var buf bytes.Buffer
	old := log.Writer()
	log.SetOutput(&buf)
	defer log.SetOutput(old)
	s.safeScheduleTick() // would crash the test binary if the panic got out
	if !strings.Contains(buf.String(), "publisher blew up") {
		t.Errorf("the panic was not logged:\n%s", buf.String())
	}
}

func TestScheduleRecordIsTheNewestBoundaryInUnixMs(t *testing.T) {
	e := newSchEnv(t)
	s := e.machine("")
	e.tick(s, 8, 9, 0)
	data, err := os.ReadFile(filepath.Join(s.machineDir, "schedule.json"))
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]int64
	if err := json.Unmarshal(data, &raw); err != nil || raw["applied"] != schAt(8, 9, 0).UnixMilli() {
		t.Errorf("schedule.json = %s, want {applied: the 9:00 boundary in Unix ms}", data)
	}
}
