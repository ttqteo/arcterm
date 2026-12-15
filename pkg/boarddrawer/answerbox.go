// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"strings"
)

// An answer box is an add entry the board lays out itself (boardgrid.ts): a question line and, under it, an empty box that
// holds a grey hint until the person types their words in it. Go checks the entry, trims it and fills in the defaults, and
// leaves it in add. The person's words reach the board's agent as a board turn, never through the drawer.

const (
	typeAnswer = "answer"

	answerMinWidth    = 160
	answerMaxWidth    = 640
	answerDefaultW    = 320
	answerDefaultHint = "Type here"
)

// answerEntry is an answer box as Go leaves it in add: every key set.
type answerEntry struct {
	Type     string  `json:"type"`
	Id       string  `json:"id"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Question string  `json:"question"`
	Hint     string  `json:"hint"`
	Width    float64 `json:"width"`
}

// normalizeAnswerBox checks an answer box entry and returns it normalized. An answer box is never replaced (its words are
// the person's), so x and y are always required.
func normalizeAnswerBox(raw json.RawMessage) (json.RawMessage, error) {
	var in struct {
		Id       string   `json:"id"`
		Question string   `json:"question"`
		Hint     string   `json:"hint"`
		Width    *float64 `json:"width"`
	}
	if json.Unmarshal(raw, &in) != nil {
		return nil, unusable("the answer box %q's fields have the wrong types", entryId(raw))
	}
	x, y, err := entryPlace(raw, in.Id, "answer box", nil)
	if err != nil {
		return nil, err
	}
	out := answerEntry{Type: typeAnswer, Id: in.Id, X: x, Y: y, Question: strings.TrimSpace(in.Question), Hint: strings.TrimSpace(in.Hint), Width: answerDefaultW}
	if out.Question == "" {
		return nil, unusable("the answer box %q has no question: give the words that ask it", in.Id)
	}
	if out.Hint == "" {
		out.Hint = answerDefaultHint
	}
	if in.Width != nil {
		if *in.Width < answerMinWidth || *in.Width > answerMaxWidth {
			return nil, unusable("the answer box %q has width %v, not %d to %d", in.Id, *in.Width, answerMinWidth, answerMaxWidth)
		}
		out.Width = *in.Width
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, unusable("%s", err)
	}
	return b, nil
}
