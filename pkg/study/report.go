// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The day's English report (canvas study-daily-report). At ReportAt (17:30, local time) on a working day of the English
// hours that had English study messages, wavesrv writes reports/YYYY-MM-DD.json in the vault with the day's numbers, read
// from the counters, the mistake log and the notebook (no model call), then asks haiku for a short note for tomorrow and
// saves it into the same file. A day the app was closed at 17:30 gets its report at the first minute tick after it opens
// that day; a day with no English message by then is checked again each minute and gets none if it never has one. The
// file is in the vault, so a second machine finds it and makes none. The newest report of the last reportKeepDays rides
// on StudyState for the Study rail's Today card, until the next one replaces it; StudyPart_Report tells the cockpit to
// toast a new one.

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// ReportAt is when the day's report is made, in minutes after local midnight: 17:30, before the default hours end
	ReportAt = 17*60 + 30

	reportTopMistakes = 2
	reportWords       = 10
	// how long a report stays on the Today card with no newer one
	reportKeepDays = 7
	// the haiku call of the note
	reportNoteTimeout = 2 * time.Minute
	// the longest note kept; a longer answer is cut at a word
	reportNoteMax = 500
)

func (v Vault) reportPath(day string) string { return v.path("reports", day+".json") }

// readReport is the report of day (YYYY-MM-DD); false when there is none or it does not parse.
func (v Vault) readReport(day string) (wshrpc.StudyReport, bool) {
	r, ok := readStore[wshrpc.StudyReport](v.reportPath(day))
	if !ok || r.Day == "" {
		return wshrpc.StudyReport{}, false
	}
	return r, true
}

func (v Vault) writeReport(r wshrpc.StudyReport) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	return writeJSON(v.reportPath(r.Day), r)
}

// LatestReport is the newest report of the reportKeepDays days up to now's, nil for none.
func (v Vault) LatestReport(now time.Time) *wshrpc.StudyReport {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	for i := 0; i < reportKeepDays; i++ {
		if r, ok := v.readReport(addDays(today, -i).Format(dateLayout)); ok {
			return &r
		}
	}
	return nil
}

// BuildReport is the numbers of now's day, with no note yet: English study messages and their mistakes from the
// counters, the reportTopMistakes kinds repeated most that day (each with its newest example), the words added that day
// and how many reviewed words fall due by the end of tomorrow (a word never reviewed waits for the day's list, so it is
// not counted).
func (v Vault) BuildReport(now time.Time) wshrpc.StudyReport {
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	end := addDays(start, 1)
	dueBy := addDays(start, 2).UnixMilli()
	d := v.Day(now)
	r := wshrpc.StudyReport{
		Day:       start.Format(dateLayout),
		MadeAt:    now.UnixMilli(),
		Messages:  d.English,
		Mistakes:  d.Mistakes,
		Top:       v.topOfWeek(start, end, reportTopMistakes, now.Location()),
		NoteState: wshrpc.StudyReportNote_Pending,
	}
	for _, w := range v.readWords() {
		added := time.UnixMilli(w.Added)
		if !added.Before(start) && added.Before(end) {
			r.NewWords++
			if len(r.Words) < reportWords {
				r.Words = append(r.Words, w.Word)
			}
		}
		if w.Reps > 0 && w.Due < dueBy {
			r.DueTomorrow++
		}
	}
	return r
}

// ReportTick makes the day's report when it is due: at or after ReportAt, on a working day of the English hours, with
// English study messages that day, and no report of the day in the vault yet. It writes the numbers at once, publishes
// them and writes the note in the background. A day it made or found a report is not looked at again by this wavesrv.
func (s *Service) ReportTick(now time.Time) {
	if now.Hour()*60+now.Minute() < ReportAt || !s.scheduleHours().worksOn(now.Weekday()) {
		return
	}
	day := now.Format(dateLayout)
	s.reportMu.Lock()
	if s.reportDay == day {
		s.reportMu.Unlock()
		return
	}
	if _, ok := s.vault.readReport(day); ok {
		s.reportDay = day
		s.reportMu.Unlock()
		return
	}
	r := s.vault.BuildReport(now)
	if r.Messages == 0 {
		s.reportMu.Unlock()
		return
	}
	if err := s.vault.writeReport(r); err != nil {
		s.reportMu.Unlock()
		log.Printf("[study] writing the report of %s: %v", day, err)
		return
	}
	s.reportDay = day
	s.reportMu.Unlock()
	log.Printf("[study] report %s: %d messages, %d mistakes, %d new words", day, r.Messages, r.Mistakes, r.NewWords)
	s.dropStateCache()
	s.emit(wshrpc.StudyPart_Report, "")
	s.emit(wshrpc.StudyPart_State, "")
	go s.writeReportNote(day)
}

// ReportRetry writes the note again for the newest report whose note failed.
func (s *Service) ReportRetry(ctx context.Context) error {
	r := s.vault.LatestReport(s.now())
	if r == nil {
		return errors.New("study: there is no report to write a note for")
	}
	if r.NoteState != wshrpc.StudyReportNote_Failed {
		return nil
	}
	r.NoteState = wshrpc.StudyReportNote_Pending
	if err := s.vault.writeReport(*r); err != nil {
		return err
	}
	s.dropStateCache()
	s.emit(wshrpc.StudyPart_State, "")
	go s.writeReportNote(r.Day)
	return nil
}

// writeReportNote asks haiku for the note of day's report and saves it, done or failed, publishing the state either way.
func (s *Service) writeReportNote(day string) {
	defer func() { panichandler.PanicHandler("study:reportNote", recover()) }()
	r, ok := s.vault.readReport(day)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), reportNoteTimeout)
	defer cancel()
	system, prompt := BuildReportNoteCall(r, s.vaultState().Level)
	answer, err := s.run(ctx, system, prompt)
	note := cleanReportNote(answer)
	s.reportMu.Lock()
	// the file again: a retry or another machine may have written it meanwhile
	if cur, ok := s.vault.readReport(day); ok {
		r = cur
	}
	if err != nil || note == "" {
		if err == nil {
			err = errors.New("the answer was empty")
		}
		log.Printf("[study] the note of report %s: %v", day, err)
		r.NoteState = wshrpc.StudyReportNote_Failed
	} else {
		r.Note = note
		r.NoteState = wshrpc.StudyReportNote_Done
	}
	werr := s.vault.writeReport(r)
	s.reportMu.Unlock()
	if werr != nil {
		log.Printf("[study] saving the note of report %s: %v", day, werr)
		return
	}
	s.dropStateCache()
	s.emit(wshrpc.StudyPart_State, "")
}

// reportNoteSystem leads the note's call; its first line is what a test's stub runner matches.
const reportNoteSystem = `You write the note at the end of a day's English report for a Vietnamese software engineer who practises English while working with coding agents.
Write 2 or 3 sentences, 60 words at most, in plain English at the level given: short sentences, common words, no idioms at Easy.
Say one thing that went well today, the one mistake to watch, with a short example from today when one is given, and one small thing to try tomorrow.
No greeting, no list, no heading, no quotes around the note. Write only the note.`

// BuildReportNoteCall is the system and prompt of the note's haiku call: the day's numbers and its common mistakes with
// their examples, never the person's messages.
func BuildReportNoteCall(r wshrpc.StudyReport, level string) (system, prompt string) {
	var b strings.Builder
	fmt.Fprintf(&b, "Level: %s\n", level)
	fmt.Fprintf(&b, "Today: %d messages in English, %d mistakes, %d new words.\n", r.Messages, r.Mistakes, r.NewWords)
	if len(r.Top) > 0 {
		b.WriteString("Most common mistakes today:\n")
		for _, m := range r.Top {
			kind := strings.ReplaceAll(m.Kind, "-", " ")
			if m.Wrong != "" || m.Right != "" {
				fmt.Fprintf(&b, "- %s, %d times, for example %q -> %q\n", kind, m.Week, m.Wrong, m.Right)
			} else {
				fmt.Fprintf(&b, "- %s, %d times\n", kind, m.Week)
			}
		}
	} else {
		b.WriteString("No mistakes were found today.\n")
	}
	if len(r.Words) > 0 {
		fmt.Fprintf(&b, "New words: %s\n", strings.Join(r.Words, ", "))
	}
	return reportNoteSystem, b.String()
}

// cleanReportNote is the model's answer as one paragraph: its spacing folded, wrapping quotes taken off, and cut at a
// word past reportNoteMax characters.
func cleanReportNote(answer string) string {
	note := strings.Join(strings.Fields(answer), " ")
	note = strings.Trim(note, "\"“” ")
	if r := []rune(note); len(r) > reportNoteMax {
		cut := string(r[:reportNoteMax])
		if i := strings.LastIndex(cut, " "); i > 0 {
			cut = cut[:i]
		}
		note = cut + "…"
	}
	return note
}

// ReportFileExists says whether day's report file is in the vault.
func (v Vault) ReportFileExists(day string) bool {
	_, err := os.Stat(v.reportPath(day))
	return err == nil
}
