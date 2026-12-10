// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// These store tests are an external package (study_test) with a dot import of pkg/study: they run against the exported
// API the RPC layer will use, and their helpers (at, week, near, ...) cannot collide with the internal tests of the
// package's other files. The dot import keeps them reading like the package's own code.
package study_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// at is a UTC wall-clock time: the tests pin days and ISO weeks, so they run in one zone whatever the machine's is.
func at(y int, m time.Month, d, h, min int) time.Time {
	return time.Date(y, m, d, h, min, 0, 0, time.UTC)
}

// testClock is a Vault's clock the test moves by hand.
type testClock struct{ t time.Time }

func (c *testClock) Now() time.Time { return c.t }

// newTestVault is a Vault on a temp dir whose clock starts on Wednesday 2026-12-09 10:00 (ISO week 2026-W50).
func newTestVault(t *testing.T) (Vault, *testClock) {
	t.Helper()
	clock := &testClock{t: at(2026, time.December, 9, 10, 0)}
	return Vault{Dir: t.TempDir(), Now: clock.Now}, clock
}

func TestStateDefaultsToEasyAndOff(t *testing.T) {
	v, _ := newTestVault(t)
	st := v.State()
	if st.EnglishOnly || st.Level != wshrpc.StudyLevel_Easy {
		t.Fatalf("a fresh vault's state = %+v, want off at Easy", st)
	}
	view := v.StateView("/notes")
	// a Wednesday of a month whose test nobody took: the Study rail's dot is on
	want := wshrpc.StudyState{Level: wshrpc.StudyLevel_Easy, NotesDir: "/notes", TestDue: true}
	if !reflect.DeepEqual(view, want) {
		t.Fatalf("a fresh StateView = %+v, want %+v", view, want)
	}
}

func TestStateSetEnglishPersistsAcrossVaults(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	again := Vault{Dir: v.Dir, Now: clock.Now}
	st := again.State()
	if !st.EnglishOnly {
		t.Fatal("the toggle did not survive a reload")
	}
	if st.ChangedAt != clock.t.UnixMilli() {
		t.Errorf("ChangedAt = %d, want the moment of the change %d", st.ChangedAt, clock.t.UnixMilli())
	}
	if st.OffSince != 0 {
		t.Errorf("OffSince = %d while on, want 0", st.OffSince)
	}
	if st.LevelSince != clock.t.UnixMilli() {
		t.Errorf("LevelSince = %d, want the first turn-on %d (Easy starts counting then)", st.LevelSince, clock.t.UnixMilli())
	}
	if view := again.StateView(""); !view.EnglishOnly || view.OffDays != 0 || view.Nudge {
		t.Errorf("StateView while on = %+v", view)
	}
}

// The off-until day (spec decision 16): TurnOffUntil writes it with the turn-off, a turn-on clears it, a plain turn-off
// leaves it alone.

func TestStateSetEnglishTurnOnClearsOffUntil(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	clock.t = at(2026, time.December, 9, 11, 0)
	if err := v.TurnOffUntil("2026-12-10"); err != nil {
		t.Fatal(err)
	}
	st := v.State()
	if st.EnglishOnly || st.OffUntil != "2026-12-10" || st.OffSince != clock.t.UnixMilli() || st.ChangedAt != clock.t.UnixMilli() {
		t.Fatalf("after TurnOffUntil = %+v, want off since now with the day", st)
	}
	again := Vault{Dir: v.Dir, Now: clock.Now}
	if got := again.State().OffUntil; got != "2026-12-10" {
		t.Errorf("OffUntil after a reload = %q", got)
	}
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if st := v.State(); !st.EnglishOnly || st.OffUntil != "" || st.OffSince != 0 {
		t.Errorf("after the turn-on = %+v, want on with the day cleared", st)
	}
}

func TestStateSetEnglishOffLeavesAnOffUntilDay(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.TurnOffUntil("2026-12-10"); err != nil {
		t.Fatal(err)
	}
	off := v.State().OffSince
	clock.t = clock.t.Add(2 * time.Hour)
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	if st := v.State(); st.OffUntil != "2026-12-10" || st.OffSince != off {
		t.Errorf("after a second turn-off = %+v, want the day and the off clock kept", st)
	}
}

func TestStateTurnOffUntilOnAnOffToggleKeepsTheOffClock(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	off := clock.t.UnixMilli()
	clock.t = clock.t.Add(5 * time.Hour)
	if err := v.TurnOffUntil("2026-12-10"); err != nil {
		t.Fatal(err)
	}
	if st := v.State(); st.OffSince != off || st.ChangedAt != off || st.OffUntil != "2026-12-10" {
		t.Errorf("TurnOffUntil on an off toggle = %+v, want the day added and OffSince and ChangedAt as they were", st)
	}
}

func TestStateTurnOffUntilTakesOnlyADate(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "tomorrow", "2026-12-9", "2026-13-01"} {
		if err := v.TurnOffUntil(bad); err == nil {
			t.Errorf("TurnOffUntil(%q) was accepted", bad)
		}
	}
	if st := v.State(); !st.EnglishOnly || st.OffUntil != "" {
		t.Errorf("a refused day changed the state: %+v", st)
	}
}

func TestStateAnOffUntilDayOnDiskIsRead(t *testing.T) {
	v, _ := newTestVault(t)
	if err := os.WriteFile(filepath.Join(v.Dir, "state.json"), []byte(`{"englishOnly":false,"level":"Easy","offUntil":"2026-12-14"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := v.State().OffUntil; got != "2026-12-14" {
		t.Errorf("OffUntil = %q, want the day on disk", got)
	}
	// a state.json from before the schedule has none
	if err := os.WriteFile(filepath.Join(v.Dir, "state.json"), []byte(`{"englishOnly":true,"level":"Easy"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := v.State().OffUntil; got != "" {
		t.Errorf("OffUntil = %q for an old file, want none", got)
	}
}

func TestStateStateFileIsTheSpecsKeys(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(v.Dir, "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{`"englishOnly"`, `"level"`, `"levelSince"`, `"changedAt"`, `"offSince"`, `"snoozeUntil"`, `"lastRecapWeek"`, `"offUntil"`} {
		if !strings.Contains(string(data), key) {
			t.Errorf("state.json lacks the key %s:\n%s", key, data)
		}
	}
}

func TestStateNudgeAfterThreeDaysOff(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	off := clock.t.Add(time.Hour)
	clock.t = off
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}

	clock.t = off.Add(24 * time.Hour)
	if view := v.StateView(""); view.OffDays != 1 || view.Nudge {
		t.Errorf("one day off = %+v, want OffDays 1 and no nudge", view)
	}
	clock.t = off.Add(72 * time.Hour)
	if view := v.StateView(""); view.OffDays != 3 || view.Nudge {
		t.Errorf("exactly three days off = %+v, want OffDays 3 and no nudge (the spec says more than 3 days)", view)
	}
	clock.t = off.Add(72*time.Hour + time.Minute)
	if view := v.StateView(""); view.OffDays != 3 || !view.Nudge {
		t.Errorf("three days and a minute off = %+v, want the nudge on", view)
	}
	clock.t = off.Add(4*24*time.Hour + time.Hour)
	if view := v.StateView(""); view.OffDays != 4 || !view.Nudge {
		t.Errorf("four days off = %+v, want OffDays 4 and the nudge on", view)
	}
}

func TestStateNeverTurnedOnNeverNudges(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = clock.t.Add(30 * 24 * time.Hour)
	if view := v.StateView(""); view.OffDays != 0 || view.Nudge {
		t.Errorf("a person who never turned study on = %+v, want no OffDays and no nudge", view)
	}
}

func TestStateSnoozeHidesTheNudgeForSevenDays(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	clock.t = clock.t.Add(5 * 24 * time.Hour)
	if !v.StateView("").Nudge {
		t.Fatal("five days off should nudge")
	}
	if err := v.Snooze(); err != nil {
		t.Fatal(err)
	}
	if v.StateView("").Nudge {
		t.Error("the nudge stayed on right after Not this week")
	}
	snoozed := clock.t
	clock.t = snoozed.Add(7*24*time.Hour - time.Minute)
	if v.StateView("").Nudge {
		t.Error("the nudge came back before the 7 days were up")
	}
	clock.t = snoozed.Add(7*24*time.Hour + time.Minute)
	if !v.StateView("").Nudge {
		t.Error("the nudge did not come back after the 7 days")
	}
}

func TestStateTurningOnClearsTheNudge(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	clock.t = clock.t.Add(5 * 24 * time.Hour)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if view := v.StateView(""); !view.EnglishOnly || view.OffDays != 0 || view.Nudge {
		t.Errorf("turned back on = %+v, want on with no OffDays and no nudge", view)
	}
}

func TestStateSettingTheSameValueKeepsOffSince(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	off := clock.t
	clock.t = off.Add(2 * 24 * time.Hour)
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	clock.t = off.Add(3*24*time.Hour + time.Minute)
	if !v.StateView("").Nudge {
		t.Error("turning off twice restarted the off clock")
	}
}

func TestStateSetLevel(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetLevel(wshrpc.StudyLevel_Hard); err != nil {
		t.Fatal(err)
	}
	st := v.State()
	if st.Level != wshrpc.StudyLevel_Hard || st.LevelSince != clock.t.UnixMilli() {
		t.Fatalf("after SetLevel(Hard) = %+v", st)
	}
	if err := v.SetLevel("Expert"); err == nil {
		t.Error("a level that does not exist was accepted")
	}
	if got := v.State().Level; got != wshrpc.StudyLevel_Hard {
		t.Errorf("a refused level changed the level to %s", got)
	}
}

func TestStateCorruptFileReadsAsDefaultAndTheNextWriteReplacesIt(t *testing.T) {
	v, _ := newTestVault(t)
	path := filepath.Join(v.Dir, "state.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	st := v.State()
	if st.EnglishOnly || st.Level != wshrpc.StudyLevel_Easy {
		t.Fatalf("a corrupt state.json read as %+v, want the default", st)
	}
	data, _ := os.ReadFile(path)
	if string(data) != "{not json" {
		t.Fatal("reading a corrupt state.json rewrote it before any write")
	}
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if !v.State().EnglishOnly {
		t.Error("the write after a corrupt file did not take")
	}
}

func TestStateAnUnknownLevelOnDiskReadsAsEasy(t *testing.T) {
	v, _ := newTestVault(t)
	if err := os.WriteFile(filepath.Join(v.Dir, "state.json"), []byte(`{"englishOnly":true,"level":"Expert"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if st := v.State(); st.Level != wshrpc.StudyLevel_Easy || !st.EnglishOnly {
		t.Errorf("an unknown level on disk read as %+v, want Easy and the toggle kept", st)
	}
}

func TestStateViewCountsTheNotebookAndTodaysPractice(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}}); err != nil {
		t.Fatal(err)
	}
	if view := v.StateView(""); view.Words != 2 || view.Due != 2 {
		t.Fatalf("two new words = %+v, want Words 2 and Due 2 (a new word is due at once)", view)
	}
	if _, err := v.Review("flaky", wshrpc.StudyGrade_Good); err != nil {
		t.Fatal(err)
	}
	if view := v.StateView(""); view.Words != 2 || view.Due != 1 {
		t.Errorf("after reviewing one = %+v, want Due 1", view)
	}

	today := wshrpc.StudyToday{Date: "2026-12-09", Items: []wshrpc.StudyTodayItem{
		{Kind: "intro", Question: "a", Done: true},
		{Kind: "star", Question: "b", Done: true},
		{Kind: "technical", Question: "c"},
	}}
	if err := v.PutToday(today); err != nil {
		t.Fatal(err)
	}
	yesterday := wshrpc.StudyToday{Date: "2026-12-08", Items: []wshrpc.StudyTodayItem{{Kind: "intro", Done: true}}}
	if err := v.PutToday(yesterday); err != nil {
		t.Fatal(err)
	}
	if view := v.StateView(""); view.TodayDone != 2 {
		t.Errorf("TodayDone = %d, want today's 2 done items and not yesterday's", view.TodayDone)
	}
	clock.t = at(2026, time.December, 10, 9, 0)
	if view := v.StateView(""); view.TodayDone != 0 {
		t.Errorf("TodayDone on the next day = %d, want 0", view.TodayDone)
	}
}

func TestStateTodayStoreRoundTrip(t *testing.T) {
	v, _ := newTestVault(t)
	if _, ok := v.Today("2026-12-09"); ok {
		t.Fatal("Today found a file that is not there")
	}
	want := wshrpc.StudyToday{Date: "2026-12-09", NotesDir: "/n", Items: []wshrpc.StudyTodayItem{
		{Kind: "star", Question: "Tell me about a bug.", File: "star.md", Heading: "Bug", Answer: "I fixed it.", Done: true,
			Fixes: []wshrpc.StudyFix{{Wrong: "fix", Right: "fixed", Kind: "past tense"}}},
	}}
	if err := v.PutToday(want); err != nil {
		t.Fatal(err)
	}
	got, ok := v.Today("2026-12-09")
	if !ok || got.Date != want.Date || len(got.Items) != 1 || got.Items[0].Answer != "I fixed it." || got.Items[0].Fixes[0].Right != "fixed" {
		t.Fatalf("Today = %+v, %v", got, ok)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "today", "2026-12-09.json")); err != nil {
		t.Errorf("the day's file is not at today/2026-12-09.json: %v", err)
	}
	for _, bad := range []string{"", "../state", "2026-12-9", "2026-13-01"} {
		if err := v.PutToday(wshrpc.StudyToday{Date: bad}); err == nil {
			t.Errorf("PutToday accepted the date %q", bad)
		}
		if _, ok := v.Today(bad); ok {
			t.Errorf("Today found something for the date %q", bad)
		}
	}
}

func TestStateCorruptTodayFileReadsAsMissing(t *testing.T) {
	v, _ := newTestVault(t)
	if err := os.MkdirAll(filepath.Join(v.Dir, "today"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "today", "2026-12-09.json"), []byte("???"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, ok := v.Today("2026-12-09"); ok {
		t.Error("a corrupt today file read as a day's practice")
	}
	if view := v.StateView(""); view.TodayDone != 0 {
		t.Errorf("TodayDone = %d from a corrupt file", view.TodayDone)
	}
}

// putMonthTest writes a month's test file the way the Service keeps it (study/tests/YYYY-MM.json): the whole test, with
// the right answers. A done one carries a result.
func putMonthTest(t *testing.T, v Vault, month, state string) {
	t.Helper()
	q := wshrpc.StudyTestQuestion{Question: "Which?", Choices: []string{"a", "b", "c", "d"}, Answer: 1, Picked: -1}
	test := wshrpc.StudyTest{
		Month: month, State: state, Started: 1, WritingPrompt: "Write an email.",
		Reading:   &wshrpc.StudyTestPart{Text: "A text.", Questions: []wshrpc.StudyTestQuestion{q}},
		Listening: &wshrpc.StudyTestPart{Text: "A passage.", Questions: []wshrpc.StudyTestQuestion{q}},
	}
	if state == wshrpc.StudyTestState_Done {
		test.Result = &wshrpc.StudyTestResult{
			Month: month, Writing: wshrpc.StudyCefr_B1, Reading: wshrpc.StudyCefr_B2, Listening: wshrpc.StudyCefr_B1, Overall: wshrpc.StudyCefr_B1,
			ReadingRight: 4, ReadingTotal: 5, ListeningRight: 1, ListeningTotal: 3, Level: wshrpc.StudyLevel_Medium, Submitted: 99,
		}
	}
	raw, err := json.MarshalIndent(test, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(v.Dir, "tests"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "tests", month+".json"), raw, 0o644); err != nil {
		t.Fatal(err)
	}
}

// The Study rail's dot: from the first Monday-Friday day of the month, until that month's test is done (spec "Builder's
// decisions", Monthly test).
func TestStateViewTestDueFromTheFirstWorkingDay(t *testing.T) {
	v, clock := newTestVault(t)
	for _, c := range []struct {
		name string
		when time.Time
		want bool
	}{
		{"a month starting on a Saturday, the 1st", at(2026, time.August, 1, 23, 59), false},
		{"its Sunday", at(2026, time.August, 2, 12, 0), false},
		{"its first Monday, at midnight", at(2026, time.August, 3, 0, 0), true},
		{"its last day", at(2026, time.August, 31, 23, 59), true},
		{"a month starting on a Sunday, the 1st", at(2026, time.November, 1, 12, 0), false},
		{"its Monday", at(2026, time.November, 2, 8, 0), true},
		{"a month starting on a Friday, the 1st", at(2026, time.May, 1, 8, 0), true},
		{"a month starting on a Tuesday, the 1st", at(2026, time.December, 1, 0, 0), true},
		{"a Saturday later in the month", at(2026, time.December, 12, 12, 0), true}, // the dot does not wait for a weekday
	} {
		clock.t = c.when
		if got := v.StateView("").TestDue; got != c.want {
			t.Errorf("%s (%s %s): testdue = %v, want %v", c.name, c.when.Weekday(), c.when.Format(dateLayoutForTests), got, c.want)
		}
	}
	// what the table assumes about the calendar
	for date, wd := range map[time.Time]time.Weekday{
		at(2026, time.August, 1, 0, 0): time.Saturday, at(2026, time.November, 1, 0, 0): time.Sunday,
		at(2026, time.May, 1, 0, 0): time.Friday, at(2026, time.December, 1, 0, 0): time.Tuesday,
	} {
		if date.Weekday() != wd {
			t.Fatalf("%s is a %s, the table says %s", date.Format(dateLayoutForTests), date.Weekday(), wd)
		}
	}
}

const dateLayoutForTests = "2006-01-02"

func TestStateViewTestDueStopsOnceThisMonthsTestIsDone(t *testing.T) {
	v, clock := newTestVault(t) // 2026-12-09
	if !v.StateView("").TestDue {
		t.Fatal("the dot is off with no test taken")
	}

	// last month's tests, done or not, are not this month's
	putMonthTest(t, v, "2026-11", wshrpc.StudyTestState_Done)
	putMonthTest(t, v, "2026-10", wshrpc.StudyTestState_InProgress)
	if !v.StateView("").TestDue {
		t.Error("the dot went off for a test of an earlier month")
	}

	putMonthTest(t, v, "2026-12", wshrpc.StudyTestState_InProgress)
	if !v.StateView("").TestDue {
		t.Error("the dot went off with the test only in progress")
	}

	putMonthTest(t, v, "2026-12", wshrpc.StudyTestState_Done)
	if v.StateView("").TestDue {
		t.Error("the dot is on after the test was done")
	}

	clock.t = at(2027, time.January, 4, 9, 0) // a Monday; the new month has no test
	if !v.StateView("").TestDue {
		t.Error("the dot is off in the next month before its test")
	}
}

func TestStateViewTestDueReadsADamagedTestFileAsNoTest(t *testing.T) {
	v, _ := newTestVault(t)
	if err := os.MkdirAll(filepath.Join(v.Dir, "tests"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "tests", "2026-12.json"), []byte("???"), 0o644); err != nil {
		t.Fatal(err)
	}
	if !v.StateView("").TestDue {
		t.Error("a damaged test file turned the dot off")
	}
}
