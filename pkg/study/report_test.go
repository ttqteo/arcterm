// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const reportNote = "You asked clear questions today. Watch \"the\" before a name. Tomorrow, try two short sentences."

// a working day with English: Wednesday 2026-12-09, 3 English messages, 2 mistakes of one kind, one new word
func reportDay(t *testing.T) *svcEnv {
	t.Helper()
	e := newSvcEnv(t)
	e.run.report = reportNote
	now := e.clock.Now()
	for _, c := range []struct {
		field string
		n     int
	}{{study.FieldMessages, 3}, {study.FieldEnglish, 3}, {study.FieldMistakes, 2}} {
		if err := e.vault.Count(now, c.field, c.n); err != nil {
			t.Fatal(err)
		}
	}
	if err := e.vault.LogMistakes([]wshrpc.StudyFix{
		{Wrong: "is fail", Right: "is failing", Kind: "verb tense"},
		{Wrong: "is break", Right: "is broken", Kind: "verb tense"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := e.vault.AddLookup(wshrpc.StudyWord{Word: "anecdote", Vi: "giai thoại"}); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *svcEnv) report(t *testing.T) *wshrpc.StudyReport {
	t.Helper()
	st, err := e.svc.State(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return st.Report
}

// waitNote waits for the report's note to leave pending
func (e *svcEnv) waitNote(t *testing.T) *wshrpc.StudyReport {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if r := e.report(t); r != nil && r.NoteState != wshrpc.StudyReportNote_Pending {
			return r
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the note stayed pending")
	return nil
}

func TestReportWaitsFor1730(t *testing.T) {
	e := reportDay(t)
	e.clock.t = at(2026, time.December, 9, 17, 29)
	e.svc.ReportTick(e.clock.Now())
	if e.report(t) != nil || e.run.calls() != 0 {
		t.Fatal("a report was made before 17:30")
	}
}

func TestReportAt1730HasTheDaysNumbersAndANote(t *testing.T) {
	e := reportDay(t)
	e.clock.t = at(2026, time.December, 9, 17, 30)
	e.svc.ReportTick(e.clock.Now())
	if !e.vault.ReportFileExists("2026-12-09") {
		t.Fatal("no report file in the vault")
	}
	if n := e.events.count(wshrpc.StudyPart_Report, ""); n != 1 {
		t.Fatalf("%d report events, want 1", n)
	}
	r := e.waitNote(t)
	if r.Day != "2026-12-09" || r.Messages != 3 || r.Mistakes != 2 || r.NewWords != 1 || len(r.Words) != 1 || r.Words[0] != "anecdote" {
		t.Fatalf("the numbers are wrong: %+v", r)
	}
	if len(r.Top) != 1 || r.Top[0].Week != 2 {
		t.Fatalf("the top mistakes are wrong: %+v", r.Top)
	}
	if r.NoteState != wshrpc.StudyReportNote_Done || r.Note != reportNote {
		t.Fatalf("note %q state %s", r.Note, r.NoteState)
	}
}

func TestReportIsMadeOnceADay(t *testing.T) {
	e := reportDay(t)
	e.clock.t = at(2026, time.December, 9, 17, 30)
	e.svc.ReportTick(e.clock.Now())
	e.waitNote(t)
	calls := e.run.calls()
	e.clock.t = at(2026, time.December, 9, 18, 10)
	e.svc.ReportTick(e.clock.Now())
	// a wavesrv restart finds the file
	e.svc = e.service()
	e.svc.ReportTick(e.clock.Now())
	if e.run.calls() != calls || e.events.count(wshrpc.StudyPart_Report, "") != 1 {
		t.Fatalf("a second report was made: %d calls (was %d)", e.run.calls(), calls)
	}
}

func TestReportSkipsADayWithNoEnglish(t *testing.T) {
	e := newSvcEnv(t)
	e.run.report = reportNote
	e.clock.t = at(2026, time.December, 9, 17, 30)
	e.svc.ReportTick(e.clock.Now())
	if e.report(t) != nil || e.run.calls() != 0 {
		t.Fatal("a day with no English got a report")
	}
	// an English message later that evening makes it at the next tick
	if err := e.vault.Count(e.clock.Now(), study.FieldEnglish, 1); err != nil {
		t.Fatal(err)
	}
	e.clock.t = at(2026, time.December, 9, 17, 45)
	e.svc.ReportTick(e.clock.Now())
	if r := e.waitNote(t); r.Messages != 1 {
		t.Fatalf("the later report has %d messages", r.Messages)
	}
}

func TestReportSkipsADayOutsideTheHours(t *testing.T) {
	e := reportDay(t)
	// Saturday: the default hours are Monday to Friday
	e.clock.t = at(2026, time.December, 12, 17, 30)
	if err := e.vault.Count(e.clock.Now(), study.FieldEnglish, 5); err != nil {
		t.Fatal(err)
	}
	e.svc.ReportTick(e.clock.Now())
	if e.vault.ReportFileExists("2026-12-12") || e.run.calls() != 0 {
		t.Fatal("a Saturday got a report")
	}
}

func TestReportNoteFailsAndIsWrittenAgain(t *testing.T) {
	e := reportDay(t)
	e.run.err = errors.New("haiku is down")
	e.clock.t = at(2026, time.December, 9, 17, 30)
	e.svc.ReportTick(e.clock.Now())
	if r := e.waitNote(t); r.NoteState != wshrpc.StudyReportNote_Failed || r.Messages != 3 {
		t.Fatalf("a failed note: %+v", r)
	}
	e.run.mu.Lock()
	e.run.err = nil
	e.run.mu.Unlock()
	if err := e.svc.ReportRetry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r := e.waitNote(t); r.NoteState != wshrpc.StudyReportNote_Done || r.Note != reportNote {
		t.Fatalf("after Try again: %+v", r)
	}
}

func TestReportStaysAWeek(t *testing.T) {
	e := reportDay(t)
	e.clock.t = at(2026, time.December, 9, 17, 30)
	e.svc.ReportTick(e.clock.Now())
	e.waitNote(t)
	e.clock.t = at(2026, time.December, 15, 9, 0)
	if r := e.report(t); r == nil || r.Day != "2026-12-09" {
		t.Fatalf("six days on the report is %+v, want the one of 2026-12-09", r)
	}
	e.clock.t = at(2026, time.December, 16, 9, 0)
	if r := e.report(t); r != nil {
		t.Fatalf("a week on the report still shows: %+v", r)
	}
}

func TestReportNoteCallHoldsTheNumbersAndNoMessage(t *testing.T) {
	r := wshrpc.StudyReport{
		Messages: 14, Mistakes: 6, NewWords: 2, Words: []string{"anecdote", "write-ups"},
		Top: []wshrpc.StudyMistakeCount{{Kind: "articles", Week: 3, Wrong: "an oracle", Right: "the oracle"}},
	}
	system, prompt := study.BuildReportNoteCall(r, "Easy")
	if !strings.Contains(system, "2 or 3 sentences") {
		t.Errorf("system: %q", system)
	}
	for _, want := range []string{"Level: Easy", "14 messages", "6 mistakes", "articles, 3 times", `"an oracle" -> "the oracle"`, "anecdote, write-ups"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("the prompt lacks %q:\n%s", want, prompt)
		}
	}
}
