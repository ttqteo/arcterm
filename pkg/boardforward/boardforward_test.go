// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boardforward

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
)

func TestMarker(t *testing.T) {
	cases := []struct {
		name                   string
		board, on, turnId, ask string
		want                   string
	}{
		{
			name:  "with a selection",
			board: "Auth flow", on: "Login box, Token store", turnId: "t-1", ask: "why two stores?",
			want: "[From board \"Auth flow\" · on Login box, Token store · turn t-1]\nwhy two stores?",
		},
		{
			name:  "nothing selected leaves the on part out",
			board: "Auth flow", on: "", turnId: "t-2", ask: "what is this?",
			want: "[From board \"Auth flow\" · turn t-2]\nwhat is this?",
		},
		{
			name:  "multi-line name and labels collapse to one line each",
			board: "Auth\n flow\r\n", on: "Login\nbox,  Token\n\nstore", turnId: "t-3", ask: "line one\nline two",
			want: "[From board \"Auth flow\" · on Login box, Token store · turn t-3]\nline one\nline two",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := Marker(tc.board, tc.on, tc.turnId, tc.ask)
			if got != tc.want {
				t.Errorf("Marker:\n got %q\nwant %q", got, tc.want)
			}
			if strings.HasPrefix(got, "/") {
				t.Errorf("the typed message must not start with a slash: %q", got)
			}
		})
	}
}

func TestMarkerNeverStartsWithSlash(t *testing.T) {
	got := Marker("/clear", "/etc", "t-4", "/compact")
	if strings.HasPrefix(got, "/") {
		t.Errorf("a board named like a command made a slash command: %q", got)
	}
}

func TestAnswerMarker(t *testing.T) {
	cases := []struct {
		name                          string
		board, question, turnId, said string
		want                          string
	}{
		{
			name:  "the head names the board, the question and the turn, then the words",
			board: "Survey", question: "How many runs a day?", turnId: "t-1", said: "12",
			want: "[Answer on board \"Survey\" · How many runs a day? · turn t-1]\n12",
		},
		{
			name:  "a multi-line board name and question collapse to one line each",
			board: "Survey\n 2", question: "How many\r\nruns  a\n\nday?", turnId: "t-2", said: "about\ntwelve",
			want: "[Answer on board \"Survey 2\" · How many runs a day? · turn t-2]\nabout\ntwelve",
		},
		{
			name:  "Vietnamese stays as typed",
			board: "Khảo sát", question: "Mỗi ngày chạy mấy lần?", turnId: "t-3", said: "Khoảng mười hai",
			want: "[Answer on board \"Khảo sát\" · Mỗi ngày chạy mấy lần? · turn t-3]\nKhoảng mười hai",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := AnswerMarker(tc.board, tc.question, tc.turnId, tc.said)
			if got != tc.want {
				t.Errorf("AnswerMarker:\n got %q\nwant %q", got, tc.want)
			}
			if strings.HasPrefix(got, "/") {
				t.Errorf("the typed message must not start with a slash: %q", got)
			}
		})
	}
	if got := AnswerMarker("/clear", "/etc", "t-4", "/compact"); strings.HasPrefix(got, "/") {
		t.Errorf("a board named like a command made a slash command: %q", got)
	}
}

func TestReplyAfterAnswer(t *testing.T) {
	user := func(text string, ts int64) agentsessions.Turn {
		return agentsessions.Turn{Speaker: "user", Text: text, Ts: ts}
	}
	agent := func(text string, ts int64) agentsessions.Turn {
		return agentsessions.Turn{Speaker: "agent", Text: text, Ts: ts}
	}
	answered := AnswerMarker("Survey", "How many runs a day?", "t-7", "12")
	cases := []struct {
		name      string
		turns     []agentsessions.Turn
		wantReply string
		wantTs    int64
		wantOK    bool
	}{
		{
			name:      "the last agent text after the answer's marker, before the next user entry",
			turns:     []agentsessions.Turn{agent("an earlier answer", 1), user(answered, 2), agent("noted", 3), agent("then 12 a day it is", 4), user("next", 5), agent("later", 6)},
			wantReply: "then 12 a day it is", wantTs: 4, wantOK: true,
		},
		{
			name:      "up to the end when no user entry follows",
			turns:     []agentsessions.Turn{user(answered, 2), agent("noted", 3)},
			wantReply: "noted", wantTs: 3, wantOK: true,
		},
		{
			name:  "another turn's answer marker",
			turns: []agentsessions.Turn{user(AnswerMarker("Survey", "How many runs a day?", "t-1", "12"), 2), agent("noted", 3)},
		},
		{
			name:  "a turn id that only starts the same",
			turns: []agentsessions.Turn{user(AnswerMarker("Survey", "How many runs a day?", "t-77", "12"), 2), agent("noted", 3)},
		},
		{
			name:  "no agent text yet after the answer",
			turns: []agentsessions.Turn{agent("an earlier answer", 1), user(answered, 2)},
		},
		{
			name:  "a marker quoted in an agent's text is not the forward",
			turns: []agentsessions.Turn{agent(answered, 1), agent("noted", 2)},
		},
		{
			name:  "a board question's marker of another turn",
			turns: []agentsessions.Turn{user(Marker("Survey", "", "t-8", "why?"), 2), agent("because", 3)},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			reply, ts, ok := ReplyAfter(tc.turns, "t-7")
			if reply != tc.wantReply || ts != tc.wantTs || ok != tc.wantOK {
				t.Errorf("ReplyAfter = (%q, %d, %v), want (%q, %d, %v)", reply, ts, ok, tc.wantReply, tc.wantTs, tc.wantOK)
			}
		})
	}

	// a question and an answer in one transcript each find their own reply
	both := []agentsessions.Turn{
		user(Marker("Survey", "", "t-1", "why?"), 1), agent("because", 2),
		user(AnswerMarker("Survey", "How many?", "t-2", "12"), 3), agent("noted", 4),
	}
	if reply, _, ok := ReplyAfter(both, "t-1"); !ok || reply != "because" {
		t.Errorf("the question's reply = (%q, %v), want (\"because\", true)", reply, ok)
	}
	if reply, _, ok := ReplyAfter(both, "t-2"); !ok || reply != "noted" {
		t.Errorf("the answer's reply = (%q, %v), want (\"noted\", true)", reply, ok)
	}
}

func TestReplyAfter(t *testing.T) {
	asked := Marker("Auth flow", "", "t-9", "why two stores?")
	user := func(text string, ts int64) agentsessions.Turn {
		return agentsessions.Turn{Speaker: "user", Text: text, Ts: ts}
	}
	agent := func(text string, ts int64) agentsessions.Turn {
		return agentsessions.Turn{Speaker: "agent", Text: text, Ts: ts}
	}
	cases := []struct {
		name      string
		turns     []agentsessions.Turn
		wantReply string
		wantTs    int64
		wantOK    bool
	}{
		{
			name:      "the last agent text between the marked entry and the next user entry",
			turns:     []agentsessions.Turn{agent("an earlier answer", 1), user(asked, 2), agent("looking", 3), agent("one store caches", 4), user("next", 5), agent("later", 6)},
			wantReply: "one store caches", wantTs: 4, wantOK: true,
		},
		{
			name:      "up to the end when no user entry follows",
			turns:     []agentsessions.Turn{user(asked, 2), agent("one store caches", 4)},
			wantReply: "one store caches", wantTs: 4, wantOK: true,
		},
		{
			name:  "no marked entry",
			turns: []agentsessions.Turn{user("why two stores?", 2), agent("one store caches", 4)},
		},
		{
			name:  "another turn's marker",
			turns: []agentsessions.Turn{user(Marker("Auth flow", "", "t-1", "why two stores?"), 2), agent("one store caches", 4)},
		},
		{
			name:  "a turn id that only starts the same",
			turns: []agentsessions.Turn{user(Marker("Auth flow", "", "t-99", "why two stores?"), 2), agent("one store caches", 4)},
		},
		{
			name:  "no agent text yet, with an earlier answer before the marked entry",
			turns: []agentsessions.Turn{agent("an earlier answer", 1), user(asked, 2)},
		},
		{
			name:  "the next user entry came before any answer",
			turns: []agentsessions.Turn{user(asked, 2), user("never mind", 3), agent("ok", 4)},
		},
		{
			name:  "a marker quoted in an agent's text is not the forward",
			turns: []agentsessions.Turn{agent(asked, 1), agent("one store caches", 2)},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			reply, ts, ok := ReplyAfter(tc.turns, "t-9")
			if reply != tc.wantReply || ts != tc.wantTs || ok != tc.wantOK {
				t.Errorf("ReplyAfter = (%q, %d, %v), want (%q, %d, %v)", reply, ts, ok, tc.wantReply, tc.wantTs, tc.wantOK)
			}
		})
	}
}
