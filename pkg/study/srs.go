// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"fmt"
	"math"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Spaced review (spec "Spaced review"). Strength runs 0-3: a card never reviewed is New, one reviewed with strength under
// 3 is Learning, strength 3 is Known. A grade, from the card's interval iv in days:
//
//	Again  due in 10 minutes, interval 0, strength -1 (floor 0)
//	Hard   interval max(1, iv x 1.2), strength kept
//	Good   interval iv == 0 ? 4 : iv x 2.5, strength +1 (cap 3)
//	Easy   interval iv == 0 ? 10 : iv x 4, strength 3
//
// so a new card offers "Again today, Hard 1 day, Good 4 days, Easy 10 days".
const (
	StageNew      = "new"
	StageLearning = "learning"
	StageKnown    = "known"
)

const (
	maxStrength = 3
	againDelay  = 10 * time.Minute
	dayMillis   = float64(24 * time.Hour / time.Millisecond)
	firstGood   = 4.0
	firstEasy   = 10.0
	hardFactor  = 1.2
	goodFactor  = 2.5
	easyFactor  = 4.0
	minHardDays = 1.0
)

// Stage is where a word stands: Known at strength 3, New while it was never reviewed, Learning in between (including a
// word an Again sent back to strength 0).
func Stage(e wshrpc.StudyWordEntry) string {
	switch {
	case e.Strength >= maxStrength:
		return StageKnown
	case e.Reps == 0:
		return StageNew
	}
	return StageLearning
}

// Schedule is the card after one review graded grade at now. A grade that is not one of again, hard, good, easy is an
// error and the card comes back as it was. The card's other fields (meaning, sentence, tags) are kept.
func Schedule(e wshrpc.StudyWordEntry, grade string, now time.Time) (wshrpc.StudyWordEntry, error) {
	out := e
	var days float64
	switch grade {
	case wshrpc.StudyGrade_Again:
		out.Interval = 0
		out.Strength = max(0, e.Strength-1)
		if e.Reps > 0 {
			out.Lapses++
		}
		out.Reps++
		out.Due = now.Add(againDelay).UnixMilli()
		return out, nil
	case wshrpc.StudyGrade_Hard:
		days = math.Max(minHardDays, e.Interval*hardFactor)
	case wshrpc.StudyGrade_Good:
		days = firstGood
		if e.Interval > 0 {
			days = e.Interval * goodFactor
		}
		out.Strength = min(maxStrength, e.Strength+1)
	case wshrpc.StudyGrade_Easy:
		days = firstEasy
		if e.Interval > 0 {
			days = e.Interval * easyFactor
		}
		out.Strength = maxStrength
	default:
		return e, fmt.Errorf("study: %q is not a grade (again, hard, good, easy)", grade)
	}
	out.Interval = days
	out.Reps++
	out.Due = now.UnixMilli() + int64(math.Round(days*dayMillis))
	return out, nil
}
