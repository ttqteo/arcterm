// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"strings"
	"testing"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestLevelsAreTheFourInOrder(t *testing.T) {
	want := []string{wshrpc.StudyLevel_Easy, wshrpc.StudyLevel_Medium, wshrpc.StudyLevel_Hard, wshrpc.StudyLevel_Native}
	if len(Levels) != len(want) {
		t.Fatalf("Levels = %v, want %v", Levels, want)
	}
	for i := range want {
		if Levels[i] != want[i] {
			t.Fatalf("Levels = %v, want %v", Levels, want)
		}
	}
}

func TestLevelContextLineEasyIsTheSpecsText(t *testing.T) {
	want := "The person is practicing English (level Easy). Reply in plain English: short sentences (under 15 words), " +
		"common words, no idioms. Keep technical terms as they are. If they write Vietnamese, still reply in English. " +
		"Do not correct their English yourself; arcterm does that."
	if got := ContextLine(wshrpc.StudyLevel_Easy); got != want {
		t.Errorf("ContextLine(Easy) =\n%s\nwant\n%s", got, want)
	}
}

func TestLevelContextLineDiffersPerLevelAndKeepsTheFrame(t *testing.T) {
	seen := map[string]string{}
	for _, level := range Levels {
		line := ContextLine(level)
		if line == "" {
			t.Fatalf("ContextLine(%s) is empty", level)
		}
		if other, dup := seen[line]; dup {
			t.Errorf("%s and %s share one context line", level, other)
		}
		seen[line] = level
		for _, part := range []string{"(level " + level + ")", "Keep technical terms as they are", "arcterm does that", "still reply in English"} {
			if !strings.Contains(line, part) {
				t.Errorf("ContextLine(%s) lacks %q:\n%s", level, part, line)
			}
		}
		if strings.Contains(line, "\n") {
			t.Errorf("ContextLine(%s) spans lines; the hook prints it as one block", level)
		}
	}
	for level, parts := range map[string][]string{
		wshrpc.StudyLevel_Medium: {"about 20 words", "heads-up, trade-off, out of scope", "no rare idioms"},
		wshrpc.StudyLevel_Hard:   {"natural workplace English", "senior colleague", "idioms are fine"},
		wshrpc.StudyLevel_Native: {"fluent English speaker"},
	} {
		line := ContextLine(level)
		for _, part := range parts {
			if !strings.Contains(line, part) {
				t.Errorf("ContextLine(%s) lacks %q:\n%s", level, part, line)
			}
		}
	}
}

func TestLevelContextLineForAnUnknownLevelIsEmpty(t *testing.T) {
	for _, level := range []string{"", "Expert", "easy"} {
		if got := ContextLine(level); got != "" {
			t.Errorf("ContextLine(%q) = %q, want nothing", level, got)
		}
	}
}

func TestLevelIndex(t *testing.T) {
	for i, level := range Levels {
		if got := LevelIndex(level); got != i {
			t.Errorf("LevelIndex(%s) = %d, want %d", level, got, i)
		}
	}
	if LevelIndex("Expert") != -1 || LevelIndex("") != -1 {
		t.Error("an unknown level must index -1")
	}
}

// week builds one week's counters: M/E is the mistakes-per-English-message ratio, V/R the summaries opened per reply and
// L/R the lookups per reply, so a case reads as the spec's rule does.
func week(messages, english, mistakes, replies, vi, lookups int) Day {
	return Day{Messages: messages, English: english, Mistakes: mistakes, Replies: replies, ViOpened: vi, Lookups: lookups}
}

func TestLevelMoveUp(t *testing.T) {
	cases := []struct {
		name string
		c    Day
	}{
		{"well under every bound", week(20, 20, 8, 10, 1, 1)},
		{"exactly on the bounds (0.5, 0.2, 0.2)", week(20, 20, 10, 10, 2, 2)},
		{"no replies at all", week(12, 12, 2, 0, 0, 0)},
	}
	for _, c := range cases {
		got, reason := MoveLevel(wshrpc.StudyLevel_Easy, c.c)
		if got != wshrpc.StudyLevel_Medium {
			t.Errorf("%s: moved to %s, want Medium", c.name, got)
		}
		if !strings.Contains(reason, "Easy") || !strings.Contains(reason, "Medium") {
			t.Errorf("%s: reason %q should name both levels", c.name, reason)
		}
	}
	if got, _ := MoveLevel(wshrpc.StudyLevel_Hard, week(20, 20, 8, 10, 1, 1)); got != wshrpc.StudyLevel_Native {
		t.Errorf("Hard moved to %s, want Native", got)
	}
}

func TestLevelMoveUpNeedsEveryBound(t *testing.T) {
	cases := []struct {
		name string
		c    Day
	}{
		{"mistakes just over 0.5 per message", week(20, 20, 11, 10, 1, 1)},
		{"summaries just over 0.2 per reply", week(20, 20, 4, 10, 3, 1)},
		{"lookups just over 0.2 per reply", week(20, 20, 4, 10, 1, 3)},
	}
	for _, c := range cases {
		if got, _ := MoveLevel(wshrpc.StudyLevel_Easy, c.c); got != wshrpc.StudyLevel_Easy {
			t.Errorf("%s: moved to %s, want the level kept", c.name, got)
		}
	}
}

func TestLevelMoveDown(t *testing.T) {
	cases := []struct {
		name   string
		c      Day
		number string // the figure the reason must name
	}{
		{"mistakes exactly 1.5 per message", week(20, 20, 30, 10, 0, 0), "1,5"},
		{"mistakes well over 1.5 per message", week(20, 20, 50, 10, 0, 0), "2,5"},
		{"summaries exactly 0.6 per reply", week(20, 20, 4, 10, 6, 0), "6"},
	}
	for _, c := range cases {
		got, reason := MoveLevel(wshrpc.StudyLevel_Medium, c.c)
		if got != wshrpc.StudyLevel_Easy {
			t.Errorf("%s: moved to %s, want Easy", c.name, got)
		}
		if !strings.Contains(reason, c.number) {
			t.Errorf("%s: reason %q should name %s", c.name, reason, c.number)
		}
	}
	if got, _ := MoveLevel(wshrpc.StudyLevel_Native, week(20, 20, 30, 10, 0, 0)); got != wshrpc.StudyLevel_Hard {
		t.Errorf("Native moved to %s, want Hard", got)
	}
}

func TestLevelMoveKeepsInTheMiddle(t *testing.T) {
	got, reason := MoveLevel(wshrpc.StudyLevel_Medium, week(20, 20, 18, 10, 3, 2))
	if got != wshrpc.StudyLevel_Medium {
		t.Errorf("moved to %s, want Medium kept", got)
	}
	if !strings.Contains(reason, "Medium") {
		t.Errorf("reason %q should name the level it keeps", reason)
	}
}

func TestLevelMoveStopsAtTheEnds(t *testing.T) {
	if got, reason := MoveLevel(wshrpc.StudyLevel_Easy, week(20, 20, 40, 10, 0, 0)); got != wshrpc.StudyLevel_Easy || reason == "" {
		t.Errorf("Easy asked to go down = %s, %q; want Easy kept with a reason", got, reason)
	}
	if got, reason := MoveLevel(wshrpc.StudyLevel_Native, week(20, 20, 0, 10, 0, 0)); got != wshrpc.StudyLevel_Native || reason == "" {
		t.Errorf("Native asked to go up = %s, %q; want Native kept with a reason", got, reason)
	}
}

func TestLevelMoveTooFewMessagesKeeps(t *testing.T) {
	got, reason := MoveLevel(wshrpc.StudyLevel_Medium, week(9, 9, 0, 9, 0, 0))
	if got != wshrpc.StudyLevel_Medium {
		t.Errorf("nine messages moved to %s, want the level kept", got)
	}
	if !strings.Contains(reason, "9") || !strings.Contains(reason, "10") {
		t.Errorf("reason %q should name the 9 messages and the 10 needed", reason)
	}
	if got, _ := MoveLevel(wshrpc.StudyLevel_Medium, week(10, 10, 0, 10, 0, 0)); got != wshrpc.StudyLevel_Hard {
		t.Errorf("ten messages moved to %s, want the rule to apply (Hard)", got)
	}
}

func TestLevelMoveWithNoEnglishMessagesKeeps(t *testing.T) {
	got, reason := MoveLevel(wshrpc.StudyLevel_Easy, week(14, 0, 0, 12, 0, 0))
	if got != wshrpc.StudyLevel_Easy || reason == "" {
		t.Errorf("a week of only Vietnamese = %s, %q; want Easy kept with a reason", got, reason)
	}
}

// With no English message M/E is undefined, so neither the M/E clause of "down" nor the "up" rule can fire; the V/R
// clause does not need an English message and still moves the level down (spec "Levels and the Monday rule").
func TestLevelMoveNoEnglishStillMovesDownOnSummaries(t *testing.T) {
	got, reason := MoveLevel(wshrpc.StudyLevel_Medium, week(12, 0, 0, 10, 7, 0))
	if got != wshrpc.StudyLevel_Easy {
		t.Errorf("Medium with E=0 and V/R=0.7 moved to %s, want Easy", got)
	}
	if !strings.Contains(reason, "0,7") || !strings.Contains(reason, "Medium") || !strings.Contains(reason, "Easy") {
		t.Errorf("reason %q should name V/R (0,7) and both levels", reason)
	}
	if got, _ := MoveLevel(wshrpc.StudyLevel_Medium, week(12, 0, 0, 10, 6, 0)); got != wshrpc.StudyLevel_Easy {
		t.Errorf("Medium with E=0 and V/R exactly 0.6 moved to %s, want Easy", got)
	}
	if got, reason := MoveLevel(wshrpc.StudyLevel_Easy, week(12, 0, 0, 10, 7, 0)); got != wshrpc.StudyLevel_Easy || reason == "" {
		t.Errorf("Easy with E=0 and V/R=0.7 = %s, %q; want Easy kept with a reason", got, reason)
	}
	// Just under the bound, and with no replies at all, the week has nothing to judge: keep.
	if got, _ := MoveLevel(wshrpc.StudyLevel_Medium, week(12, 0, 0, 10, 5, 0)); got != wshrpc.StudyLevel_Medium {
		t.Errorf("Medium with E=0 and V/R=0.5 moved to %s, want kept", got)
	}
	if got, _ := MoveLevel(wshrpc.StudyLevel_Medium, week(12, 0, 0, 0, 3, 0)); got != wshrpc.StudyLevel_Medium {
		t.Errorf("Medium with E=0 and no replies moved to %s, want kept", got)
	}
	// No English message never moves the level up, however few lookups and summaries there are.
	if got, _ := MoveLevel(wshrpc.StudyLevel_Easy, week(12, 0, 0, 10, 0, 0)); got != wshrpc.StudyLevel_Easy {
		t.Errorf("Easy with E=0 moved to %s, want kept", got)
	}
}

func TestLevelMoveReasonIsVietnamese(t *testing.T) {
	_, reason := MoveLevel(wshrpc.StudyLevel_Easy, week(20, 20, 8, 10, 1, 1))
	if !strings.Contains(reason, "tuần") && !strings.Contains(reason, "Tuần") {
		t.Errorf("reason %q is not the Vietnamese template", reason)
	}
}
