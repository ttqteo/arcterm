// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestDaysCountAddsUpAndPersists(t *testing.T) {
	v, clock := newTestVault(t)
	today := clock.t
	mustCount(t, v, today, FieldMessages, 1)
	mustCount(t, v, today, FieldMessages, 2)
	mustCount(t, v, today, FieldEnglish, 2)
	mustCount(t, v, today, FieldMistakes, 5)
	mustCount(t, v, today, FieldReplies, 3)
	mustCount(t, v, today, FieldViOpened, 1)
	mustCount(t, v, today, FieldShortOpened, 2)
	mustCount(t, v, today, FieldLookups, 4)
	mustCount(t, v, today, FieldPractice, 3)

	again := Vault{Dir: v.Dir, Now: clock.Now}
	got := again.Day(today)
	want := Day{Messages: 3, English: 2, Mistakes: 5, Replies: 3, ViOpened: 1, ShortOpened: 2, Lookups: 4, Practice: 3}
	if got != want {
		t.Errorf("Day = %+v, want %+v", got, want)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "days", "2026-12-09.json")); err != nil {
		t.Errorf("the day's counters are not at days/2026-12-09.json: %v", err)
	}
}

func mustCount(t *testing.T, v Vault, day time.Time, field string, n int) {
	t.Helper()
	if err := v.Count(day, field, n); err != nil {
		t.Fatalf("Count(%s, %d): %v", field, n, err)
	}
}

func TestDaysCountKeepsDaysApart(t *testing.T) {
	v, clock := newTestVault(t)
	mustCount(t, v, clock.t, FieldMessages, 1)
	mustCount(t, v, clock.t.Add(24*time.Hour), FieldMessages, 7)
	if got := v.Day(clock.t).Messages; got != 1 {
		t.Errorf("today = %d, want 1", got)
	}
	if got := v.Day(clock.t.Add(24 * time.Hour)).Messages; got != 7 {
		t.Errorf("tomorrow = %d, want 7", got)
	}
	if got := v.Day(clock.t.Add(48 * time.Hour)); got != (Day{}) {
		t.Errorf("a day nobody counted on = %+v, want zeroes", got)
	}
}

func TestDaysCountRefusesAnUnknownFieldAndIgnoresZero(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.Count(clock.t, "nonsense", 1); err == nil {
		t.Error("Count accepted a field that does not exist")
	}
	if err := v.Count(clock.t, FieldMessages, 0); err != nil {
		t.Errorf("Count of 0 = %v, want a no-op", err)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "days")); err == nil {
		t.Error("a refused or zero count wrote a file")
	}
}

func TestDaysCountNeverGoesBelowZero(t *testing.T) {
	v, clock := newTestVault(t)
	mustCount(t, v, clock.t, FieldMessages, 2)
	mustCount(t, v, clock.t, FieldMessages, -5)
	if got := v.Day(clock.t).Messages; got != 0 {
		t.Errorf("Messages = %d, want the floor 0", got)
	}
}

func TestDaysSumCoversTheRangeInclusive(t *testing.T) {
	v, clock := newTestVault(t)
	for i := 0; i < 10; i++ {
		mustCount(t, v, clock.t.Add(time.Duration(i)*24*time.Hour), FieldReplies, i+1)
	}
	// Dec 9 + 2 .. Dec 9 + 4 = replies 3 + 4 + 5
	got := v.Sum(clock.t.Add(2*24*time.Hour), clock.t.Add(4*24*time.Hour))
	if got.Replies != 12 {
		t.Errorf("Sum = %+v, want Replies 12", got)
	}
	if got := v.Sum(clock.t.Add(24*time.Hour), clock.t.Add(24*time.Hour)); got.Replies != 2 {
		t.Errorf("a one-day range = %+v, want Replies 2", got)
	}
	if got := v.Sum(clock.t.Add(5*24*time.Hour), clock.t); got != (Day{}) {
		t.Errorf("a backwards range = %+v, want zeroes", got)
	}
}

func TestDaysCorruptDayFileReadsAsEmptyAndTheNextCountReplacesIt(t *testing.T) {
	v, clock := newTestVault(t)
	path := filepath.Join(v.Dir, "days", "2026-12-09.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("nope"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := v.Day(clock.t); got != (Day{}) {
		t.Fatalf("a corrupt day read as %+v, want zeroes", got)
	}
	if data, _ := os.ReadFile(path); string(data) != "nope" {
		t.Fatal("reading a corrupt day rewrote it before any write")
	}
	mustCount(t, v, clock.t, FieldReplies, 2)
	if got := v.Day(clock.t).Replies; got != 2 {
		t.Errorf("Replies = %d after the write over a corrupt file, want 2", got)
	}
}

func TestDaysDayFileUsesTheDaysOwnZone(t *testing.T) {
	v, _ := newTestVault(t)
	// 23:30 on Dec 9 in a zone one hour east of UTC is still Dec 9 there, though it is 22:30 UTC
	zone := time.FixedZone("UTC+1", 3600)
	late := time.Date(2026, time.December, 9, 23, 30, 0, 0, zone)
	mustCount(t, v, late, FieldMessages, 1)
	if _, err := os.Stat(filepath.Join(v.Dir, "days", "2026-12-09.json")); err != nil {
		t.Errorf("the counter did not land on the local date: %v", err)
	}
}

func readLines(t *testing.T, path string) []map[string]any {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var out []map[string]any
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var row map[string]any
		if err := json.Unmarshal(sc.Bytes(), &row); err != nil {
			t.Fatalf("a line of %s is not JSON: %v", path, err)
		}
		out = append(out, row)
	}
	return out
}

func TestDaysLogMistakesAppendsOneLinePerFixToTheMonthFile(t *testing.T) {
	v, clock := newTestVault(t)
	err := v.LogMistakes([]wshrpc.StudyFix{
		{Wrong: "is fail", Right: "is failing", Why: "vì sao", Kind: "is + verb"},
		{Wrong: "check log", Right: "check the logs", Kind: "missing the"},
		{Wrong: "", Right: ""},
	})
	if err != nil {
		t.Fatal(err)
	}
	clock.t = at(2027, time.January, 3, 9, 0)
	if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: "he go", Right: "he goes", Kind: "subject-verb agreement"}}); err != nil {
		t.Fatal(err)
	}

	dec := readLines(t, filepath.Join(v.Dir, "mistakes", "2026-12.jsonl"))
	if len(dec) != 2 {
		t.Fatalf("December has %d lines, want 2 (the empty fix is skipped)", len(dec))
	}
	// the log keeps the fixed kind, not the free text the model wrote
	if dec[0]["kind"] != "literal" || dec[0]["wrong"] != "is fail" || dec[0]["right"] != "is failing" {
		t.Errorf("first line = %v", dec[0])
	}
	if dec[1]["kind"] != "article" {
		t.Errorf("second line = %v, want the kind article for missing the", dec[1])
	}
	if _, has := dec[0]["ts"]; !has {
		t.Errorf("a line has no ts: %v", dec[0])
	}
	jan := readLines(t, filepath.Join(v.Dir, "mistakes", "2027-01.jsonl"))
	if len(jan) != 1 || jan[0]["wrong"] != "he go" || jan[0]["kind"] != "third-s" {
		t.Errorf("January = %v", jan)
	}
}

func TestDaysLogMistakesWithNothingToLogWritesNothing(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.LogMistakes(nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "mistakes")); err == nil {
		t.Error("an empty fix list made a mistakes folder")
	}
}

func TestDaysMistakeCountsGroupByKind(t *testing.T) {
	v, clock := newTestVault(t) // Wed 2026-12-09, ISO week 2026-W50 (Mon Dec 7)
	log := func(when time.Time, kind, wrong, right string) {
		t.Helper()
		clock.t = when
		if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: wrong, Right: right, Kind: kind}}); err != nil {
			t.Fatal(err)
		}
	}
	log(at(2026, time.November, 2, 9, 0), "Is + verb", "is run", "is running") // 5+ weeks ago
	log(at(2026, time.December, 1, 9, 0), "is + verb", "is fail", "is failing")
	log(at(2026, time.December, 8, 9, 0), "is + verb", "is down", "is going down")
	log(at(2026, time.December, 9, 8, 0), "missing the", "check log", "check the logs")
	log(at(2026, time.December, 9, 9, 0), "", "he go", "he goes")
	clock.t = at(2026, time.December, 9, 10, 0)

	all := v.MistakeCounts(0)
	if len(all) != 3 {
		t.Fatalf("MistakeCounts(0) = %+v, want 3 kinds", all)
	}
	// the free text of before the fixed kinds groups under the ids: "is + verb" (in either case) is literal, "missing the" article
	first := all[0]
	if first.Kind != "literal" || first.Total != 3 || first.Week != 1 {
		t.Errorf("top = %+v, want literal: total 3, this week 1 (Dec 8 is in this ISO week, Dec 1 is not)", first)
	}
	if first.Example == "" || first.Wrong != "is down" || first.Right != "is going down" {
		t.Errorf("the top mistake's example = %q, wrong %q, right %q, want the newest, split", first.Example, first.Wrong, first.Right)
	}
	byKind := map[string]wshrpc.StudyMistakeCount{}
	for _, c := range all {
		byKind[c.Kind] = c
	}
	if byKind["article"].Total != 1 || byKind["article"].Week != 1 {
		t.Errorf("article = %+v", byKind["article"])
	}
	if other, ok := byKind["other"]; !ok || other.Total != 1 {
		t.Errorf("a fix with no kind should group as other: %+v", byKind)
	}

	// a 2-week window: this ISO week (W50) and last (W49), so Dec 1's mistake counts but November's does not
	two := v.MistakeCounts(2)
	for _, c := range two {
		if c.Kind == "literal" && c.Total != 2 {
			t.Errorf("literal over 2 weeks = %+v, want total 2", c)
		}
	}
	one := v.MistakeCounts(1)
	for _, c := range one {
		if c.Kind == "literal" && c.Total != 1 {
			t.Errorf("literal over 1 week = %+v, want total 1", c)
		}
	}
}

func TestDaysMistakeCountsSortedMostRepeatedFirstAndNeverNil(t *testing.T) {
	v, _ := newTestVault(t)
	if got := v.MistakeCounts(0); got == nil || len(got) != 0 {
		t.Errorf("no mistakes = %#v, want an empty non-nil slice", got)
	}
	var fixes []wshrpc.StudyFix
	for i := 0; i < 3; i++ {
		fixes = append(fixes, wshrpc.StudyFix{Wrong: "a", Right: "b", Kind: "plural"})
	}
	for i := 0; i < 5; i++ {
		fixes = append(fixes, wshrpc.StudyFix{Wrong: "c", Right: "d", Kind: "tense"})
	}
	if err := v.LogMistakes(fixes); err != nil {
		t.Fatal(err)
	}
	got := v.MistakeCounts(0)
	if len(got) != 2 || got[0].Kind != "tense" || got[0].Total != 5 || got[1].Kind != "plural" {
		t.Errorf("MistakeCounts = %+v, want tense (5) before plural (3)", got)
	}
}

func TestDaysMistakeCountsSkipACorruptLine(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: "a", Right: "b", Kind: "k"}}); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(v.Dir, "mistakes", "2026-12.jsonl")
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteString("{torn line\n"); err != nil {
		t.Fatal(err)
	}
	f.Close()
	if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: "c", Right: "d", Kind: "k"}}); err != nil {
		t.Fatal(err)
	}
	got := v.MistakeCounts(0)
	if len(got) != 1 || got[0].Total != 2 {
		t.Errorf("MistakeCounts = %+v, want k counted twice around the torn line", got)
	}
}
