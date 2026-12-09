// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Levels are the four levels of the person's English, easiest first. A new person starts at Easy.
var Levels = []string{
	wshrpc.StudyLevel_Easy,
	wshrpc.StudyLevel_Medium,
	wshrpc.StudyLevel_Hard,
	wshrpc.StudyLevel_Native,
}

// LevelIndex is the place of level in Levels, or -1 for a name that is not a level.
func LevelIndex(level string) int {
	for i, l := range Levels {
		if l == level {
			return i
		}
	}
	return -1
}

// The frame every level's context line shares: what the person is doing, then the level's own style, then the rules that
// hold at every level. The hook prints the line as one block, so it has no line breaks.
const (
	contextHead = "The person is practicing English (level %s). "
	contextTail = " Keep technical terms as they are. If they write Vietnamese, still reply in English. " +
		"Do not correct their English yourself; arcterm does that."
)

var levelStyle = map[string]string{
	wshrpc.StudyLevel_Easy:   "Reply in plain English: short sentences (under 15 words), common words, no idioms.",
	wshrpc.StudyLevel_Medium: "Reply in plain English: sentences up to about 20 words; common office phrases (heads-up, trade-off, out of scope) are welcome; no rare idioms.",
	wshrpc.StudyLevel_Hard:   "Reply in natural workplace English, as a senior colleague writes on Slack; idioms are fine.",
	wshrpc.StudyLevel_Native: "Write as you would to a fluent English speaker.",
}

// ContextLine is the line the UserPromptSubmit hook adds to the agent's context while the toggle is on: the level's
// style and the rules every level shares. A name that is not a level has none.
func ContextLine(level string) string {
	style, ok := levelStyle[level]
	if !ok {
		return ""
	}
	return fmt.Sprintf(contextHead, level) + style + contextTail
}

// The Monday rule's bounds (spec "Levels and the Monday rule"), as integer cross-multiplications so a week that sits
// exactly on a bound is decided without float rounding:
//
//	up when M/E <= 0.5 and V/R <= 0.2 and L/R <= 0.2; down when M/E >= 1.5 or V/R >= 0.6; else keep
//
// where E = study messages in English, M = mistakes in them, R = study replies, V = Vietnamese summaries opened, L =
// lookups, all over last week.
const minMessagesForRule = 10

// MoveLevel decides, from one week's counters, the level for the week after and a Vietnamese sentence naming the numbers
// that decided it. It does not call a model: a rule is cheaper, testable and explains itself. A week of fewer than 10
// study messages keeps the level; so does a move past either end of Levels. A week with no message in English has no
// M/E, so it never moves up and only the V/R clause can move it down; otherwise it keeps the level.
func MoveLevel(level string, c Day) (string, string) {
	idx := LevelIndex(level)
	if idx < 0 {
		idx = 0
		level = Levels[0]
	}
	if c.Messages < minMessagesForRule {
		return level, fmt.Sprintf("Tuần trước chỉ có %d tin study (cần ít nhất %d tin mới đánh giá được), nên giữ mức %s.",
			c.Messages, minMessagesForRule, level)
	}
	downSummaries := c.Replies > 0 && 5*c.ViOpened >= 3*c.Replies
	// With no English message M/E is undefined: the M/E clause of "down" and the whole "up" rule have nothing to judge,
	// but V/R does not need an English message, so a week of only Vietnamese still goes down on summaries.
	if c.English == 0 && !downSummaries {
		return level, fmt.Sprintf("Tuần trước bạn không viết tin nào bằng tiếng Anh nên chưa có gì để đánh giá, giữ mức %s.", level)
	}
	var mPerE float64
	var up, downMistakes bool
	numbers := fmt.Sprintf("không có tin tiếng Anh nào, mở Tóm tắt tiếng Việt %d/%d reply, tra %d từ", c.ViOpened, c.Replies, c.Lookups)
	if c.English > 0 {
		mPerE = float64(c.Mistakes) / float64(c.English)
		numbers = fmt.Sprintf("%s lỗi mỗi tin tiếng Anh, mở Tóm tắt tiếng Việt %d/%d reply, tra %d từ",
			decimal(mPerE), c.ViOpened, c.Replies, c.Lookups)
		up = 2*c.Mistakes <= c.English && 5*c.ViOpened <= c.Replies && 5*c.Lookups <= c.Replies
		downMistakes = 2*c.Mistakes >= 3*c.English
	}
	switch {
	case up && idx == len(Levels)-1:
		return level, fmt.Sprintf("Tuần trước bạn có %s, đủ tốt để lên mức, nhưng %s đã là mức cao nhất nên giữ %s.", numbers, level, level)
	case up:
		next := Levels[idx+1]
		return next, fmt.Sprintf("Tuần trước bạn có %s, nên lên mức %s (từ %s).", numbers, next, level)
	case downMistakes || downSummaries:
		var why string
		if downMistakes {
			why = "lỗi nhiều (" + decimal(mPerE) + " mỗi tin tiếng Anh)"
		} else {
			why = "mở Tóm tắt tiếng Việt nhiều (" + decimal(float64(c.ViOpened)/float64(c.Replies)) + " mỗi reply)"
		}
		if idx == 0 {
			return level, fmt.Sprintf("Tuần trước bạn %s, cần hạ mức nhưng %s đã là mức thấp nhất nên giữ %s. (%s)", why, level, level, numbers)
		}
		prev := Levels[idx-1]
		return prev, fmt.Sprintf("Tuần trước bạn %s, nên hạ xuống mức %s (từ %s). (%s)", why, prev, level, numbers)
	}
	return level, fmt.Sprintf("Tuần trước bạn có %s, nằm giữa hai ngưỡng nên giữ mức %s.", numbers, level)
}

// decimal writes a ratio with one decimal digit and a comma, as the Vietnamese text of the recap does (1,5).
func decimal(x float64) string {
	return strings.Replace(fmt.Sprintf("%.1f", x), ".", ",", 1)
}
