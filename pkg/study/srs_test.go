// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"math"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const oneDay = 24 * time.Hour

func newCard(word string, interval float64, strength, reps int) wshrpc.StudyWordEntry {
	return wshrpc.StudyWordEntry{
		StudyWord: wshrpc.StudyWord{Word: word},
		Interval:  interval,
		Strength:  strength,
		Reps:      reps,
	}
}

// dueIn is how far past now the card falls due, in days.
func dueIn(e wshrpc.StudyWordEntry, now time.Time) float64 {
	return float64(e.Due-now.UnixMilli()) / float64(oneDay.Milliseconds())
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6 }

func TestSRSNewCardIntervals(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	cases := []struct {
		grade    string
		wantDays float64
		strength int
	}{
		{wshrpc.StudyGrade_Again, 10.0 / (24 * 60), 0},
		{wshrpc.StudyGrade_Hard, 1, 0},
		{wshrpc.StudyGrade_Good, 4, 1},
		{wshrpc.StudyGrade_Easy, 10, 3},
	}
	for _, c := range cases {
		got, err := Schedule(newCard("flaky", 0, 0, 0), c.grade, now)
		if err != nil {
			t.Fatalf("%s: %v", c.grade, err)
		}
		if d := dueIn(got, now); !near(d, c.wantDays) {
			t.Errorf("%s: due in %.6f days, want %.6f", c.grade, d, c.wantDays)
		}
		if got.Strength != c.strength {
			t.Errorf("%s: strength %d, want %d", c.grade, got.Strength, c.strength)
		}
		if got.Reps != 1 {
			t.Errorf("%s: Reps = %d, want 1", c.grade, got.Reps)
		}
	}
}

func TestSRSAgainIsTenMinutes(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	got, err := Schedule(newCard("flaky", 4, 2, 2), wshrpc.StudyGrade_Again, now)
	if err != nil {
		t.Fatal(err)
	}
	if got.Due != now.Add(10*time.Minute).UnixMilli() {
		t.Errorf("Again is due %d, want now + 10 minutes %d", got.Due, now.Add(10*time.Minute).UnixMilli())
	}
	if got.Interval != 0 {
		t.Errorf("Again left Interval %v, want 0 so the next Good starts over at 4 days", got.Interval)
	}
	if got.Strength != 1 {
		t.Errorf("Again from strength 2 = %d, want 1", got.Strength)
	}
}

func TestSRSIntervalsGrowFromAReviewedCard(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	cases := []struct {
		grade    string
		wantIv   float64
		strength int
	}{
		{wshrpc.StudyGrade_Hard, 4.8, 1}, // iv x 1.2, strength kept
		{wshrpc.StudyGrade_Good, 10, 2},  // iv x 2.5
		{wshrpc.StudyGrade_Easy, 16, 3},  // iv x 4
	}
	for _, c := range cases {
		got, err := Schedule(newCard("flaky", 4, 1, 1), c.grade, now)
		if err != nil {
			t.Fatalf("%s: %v", c.grade, err)
		}
		if !near(got.Interval, c.wantIv) {
			t.Errorf("%s: Interval = %v, want %v", c.grade, got.Interval, c.wantIv)
		}
		if d := dueIn(got, now); !near(d, c.wantIv) {
			t.Errorf("%s: due in %v days, want the interval %v", c.grade, d, c.wantIv)
		}
		if got.Strength != c.strength {
			t.Errorf("%s: strength %d, want %d", c.grade, got.Strength, c.strength)
		}
		if got.Reps != 2 {
			t.Errorf("%s: Reps = %d, want 2", c.grade, got.Reps)
		}
	}
}

func TestSRSHardNeverShrinksBelowADay(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	got, err := Schedule(newCard("flaky", 0.5, 1, 1), wshrpc.StudyGrade_Hard, now)
	if err != nil {
		t.Fatal(err)
	}
	if !near(got.Interval, 1) {
		t.Errorf("Hard from half a day = %v, want max(1, 0.6) = 1", got.Interval)
	}
}

func TestSRSStrengthCaps(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	if got, _ := Schedule(newCard("w", 10, 3, 5), wshrpc.StudyGrade_Good, now); got.Strength != 3 {
		t.Errorf("Good from Known = strength %d, want the cap 3", got.Strength)
	}
	if got, _ := Schedule(newCard("w", 0, 0, 1), wshrpc.StudyGrade_Again, now); got.Strength != 0 {
		t.Errorf("Again from strength 0 = %d, want the floor 0", got.Strength)
	}
	if got, _ := Schedule(newCard("w", 4, 3, 5), wshrpc.StudyGrade_Hard, now); got.Strength != 3 {
		t.Errorf("Hard from Known = strength %d, want it kept at 3", got.Strength)
	}
}

func TestSRSLapsesCountAnAgainOnAReviewedCardOnly(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	if got, _ := Schedule(newCard("w", 0, 0, 0), wshrpc.StudyGrade_Again, now); got.Lapses != 0 {
		t.Errorf("Again on a card never reviewed = %d lapses, want 0 (it was never learned)", got.Lapses)
	}
	if got, _ := Schedule(newCard("w", 4, 2, 3), wshrpc.StudyGrade_Again, now); got.Lapses != 1 {
		t.Errorf("Again on a reviewed card = %d lapses, want 1", got.Lapses)
	}
	if got, _ := Schedule(newCard("w", 4, 2, 3), wshrpc.StudyGrade_Good, now); got.Lapses != 0 {
		t.Errorf("Good = %d lapses, want 0", got.Lapses)
	}
}

func TestSRSUnknownGradeIsAnError(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	card := newCard("w", 4, 2, 3)
	got, err := Schedule(card, "perfect", now)
	if err == nil {
		t.Fatal("an unknown grade was accepted")
	}
	if got.Due != card.Due || got.Reps != card.Reps {
		t.Error("a refused grade changed the card")
	}
}

func TestSRSStageFollowsTheSpec(t *testing.T) {
	cases := []struct {
		e    wshrpc.StudyWordEntry
		want string
	}{
		{newCard("w", 0, 0, 0), StageNew},
		{newCard("w", 0, 0, 2), StageLearning}, // reviewed, then Again took it back to 0
		{newCard("w", 4, 2, 2), StageLearning},
		{newCard("w", 10, 3, 3), StageKnown},
	}
	for _, c := range cases {
		if got := Stage(c.e); got != c.want {
			t.Errorf("Stage(%+v) = %s, want %s", c.e, got, c.want)
		}
	}
}

func TestSRSReviewKeepsTheWordsOtherFields(t *testing.T) {
	now := at(2026, time.December, 9, 10, 0)
	card := newCard("flaky", 0, 0, 0)
	card.Vi = "không ổn định"
	card.Sentence = "This test is flaky."
	card.Tags = []string{TagLookedUp}
	got, err := Schedule(card, wshrpc.StudyGrade_Good, now)
	if err != nil {
		t.Fatal(err)
	}
	if got.Vi != card.Vi || got.Sentence != card.Sentence || len(got.Tags) != 1 {
		t.Errorf("Schedule dropped fields: %+v", got)
	}
}
