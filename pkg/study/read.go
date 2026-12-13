// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2): one long reply of the
// person's own agents a day, read one part at a time on the Study surface's Read tab, then a one- or two-sentence summary
// that haiku checks for the main idea. This file holds the day's text, its pick, its parts and its check; the cockpit asks
// for them through StudyReadCommand and StudyReadCheckCommand.
//
// A reply is kept at StudyHookBegin (captureRead) when its prose is long enough, in <MachineDir>/reads/<date>.json: the
// candidates of the day, the pick (the text the day's read is, made the first time the day asks) and the result of the
// check. Reads stay on this machine and never go into the vault (VaultDir): an agent's reply holds work text (code, paths,
// names of customers), and the vault is pushed to a remote. Only the counter of a day's checked read goes to the vault.

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// a reply is kept when its prose has this many words or more, cut to readMaxWords at a block boundary; the day's read is
	// the candidate nearest readTargetWords; at most readMaxPerDay are kept a day, and a day's file is kept readKeepDays
	readMinWords    = 150
	readMaxWords    = 600
	readTargetWords = 350
	readMaxPerDay   = 20
	readKeepDays    = 14
	// the pick looks at the newest earlier day of the last readLookbackDays that has a candidate
	readLookbackDays = 7
	// what the check keeps of the model's answer: the FIX lines, and the words of MAIN
	readMaxFix       = 3
	readMainMaxWords = 25
	// the parts: a text block of fewer than readShortBlock words joins the next one, a text block of more than readSplitOver
	// words is cut after the first sentence that brings a part to readSplitAt words, and a remainder of fewer than
	// readRemainderMin words joins the part before it
	readShortBlock   = 6
	readSplitOver    = 120
	readSplitAt      = 100
	readRemainderMin = 30
)

// the model's values of a check's GOT line, as wshrpc names them
var readGots = map[string]bool{wshrpc.StudyReadGot_Yes: true, wshrpc.StudyReadGot_Partly: true, wshrpc.StudyReadGot_No: true}

// readCand is a reply kept as a candidate: when it was kept (Unix ms), the session and the project (the base name of its
// agent's folder, "" for none) it came from, the words of its prose and the text, cut to readMaxWords.
type readCand struct {
	Ts      int64  `json:"ts"`
	Session string `json:"session"`
	Project string `json:"project"`
	Words   int    `json:"words"`
	Text    string `json:"text"`
}

// readPick is the day's text: the day it was kept (From), its project, the words of its prose and the text.
type readPick struct {
	From    string `json:"from"`
	Project string `json:"project"`
	Words   int    `json:"words"`
	Text    string `json:"text"`
}

// readResult is the check of the summary the person wrote.
type readResult struct {
	Answer string            `json:"answer"`
	Got    string            `json:"got"`
	Main   string            `json:"main"`
	Missed string            `json:"missed,omitempty"`
	Fixes  []wshrpc.StudyFix `json:"fixes,omitempty"`
}

// readsFile is one day's file, <MachineDir>/reads/<date>.json.
type readsFile struct {
	Cands  []readCand  `json:"cands,omitempty"`
	Pick   *readPick   `json:"pick,omitempty"`
	Result *readResult `json:"result,omitempty"`
}

// readsMu guards every reads file: a capture, a pick and a check each read a day's file, change it and write it whole.
var readsMu sync.Mutex

func (s *Service) readsDir() string { return filepath.Join(s.machineDir, "reads") }

func (s *Service) readsPath(date string) string { return filepath.Join(s.readsDir(), date+".json") }

// loadReads is the file of a day, empty when it has none (or a damaged one, which readStore logs once).
func (s *Service) loadReads(date string) readsFile {
	f, _ := readStore[readsFile](s.readsPath(date))
	return f
}

// saveReads writes the file of a day and, since a write is when the folder grows, deletes the files older than readKeepDays.
func (s *Service) saveReads(date string, f readsFile, now time.Time) error {
	if err := writeJSON(s.readsPath(date), f); err != nil {
		return err
	}
	s.pruneReads(now)
	return nil
}

func (s *Service) pruneReads(now time.Time) {
	dir := s.readsDir()
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	cutoff := addDays(now, -readKeepDays)
	for _, e := range entries {
		name := e.Name()
		date := strings.TrimSuffix(name, ".json")
		if e.IsDir() || date == name {
			continue
		}
		day, err := time.ParseInLocation(dateLayout, date, now.Location())
		if err != nil || !day.Before(cutoff) {
			continue
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil {
			log.Printf("[study] deleting the old read %s: %v", name, err)
		}
	}
}

// readProject is the base name of the folder the block's agent works in, "" when it has none.
func (s *Service) readProject(blockId string) string {
	if s.blockDir == nil || blockId == "" {
		return ""
	}
	dir := strings.TrimSpace(s.blockDir(blockId))
	if dir == "" {
		return ""
	}
	if base := filepath.Base(dir); base != "." && base != string(filepath.Separator) {
		return base
	}
	return ""
}

// captureRead keeps a study reply as a candidate for a slow read when its prose has readMinWords or more. A reply already
// kept that day is not kept twice and the day keeps readMaxPerDay at most. A kept candidate tells the cockpit (read and
// state), so the Today card and the Study tab's dot show it at once; one that is not kept publishes nothing. A failure is
// logged and never fails the hook that called it.
func (s *Service) captureRead(blockId, session, text string) {
	if proseWords(text) < readMinWords {
		return
	}
	kept, err := s.keepRead(blockId, session, clipRead(text, readMaxWords))
	if err != nil {
		log.Printf("[study] keeping a reply for the slow read: %v", err)
		return
	}
	if kept {
		s.emit(wshrpc.StudyPart_Read, "")
		s.emit(wshrpc.StudyPart_State, "")
	}
}

func (s *Service) keepRead(blockId, session, text string) (bool, error) {
	readsMu.Lock()
	defer readsMu.Unlock()
	now := s.now()
	date := now.Format(dateLayout)
	f := s.loadReads(date)
	if len(f.Cands) >= readMaxPerDay {
		return false, nil
	}
	for _, c := range f.Cands {
		if c.Text == text {
			return false, nil
		}
	}
	f.Cands = append(f.Cands, readCand{Ts: now.UnixMilli(), Session: session, Project: s.readProject(blockId), Words: proseWords(text), Text: text})
	if err := s.saveReads(date, f, now); err != nil {
		return false, err
	}
	return true, nil
}

// bestCand is the candidate whose prose is nearest readTargetWords, the newer one on a tie, leaving out the texts in used.
func bestCand(cands []readCand, used map[string]bool) (best readCand, found bool) {
	bestDist := 0
	for _, c := range cands {
		if used[c.Text] {
			continue
		}
		dist := c.Words - readTargetWords
		if dist < 0 {
			dist = -dist
		}
		if !found || dist < bestDist || (dist == bestDist && c.Ts >= best.Ts) {
			best, bestDist, found = c, dist, true
		}
	}
	return best, found
}

// pickRead is the text the day's read would be: the best candidate of the newest earlier day of the last readLookbackDays
// that has one, else of the day's own candidates so far (today). A text that was the pick of a day since it was kept is
// left out, so the person never reads one text twice. The caller holds readsMu.
func (s *Service) pickRead(now time.Time, today readsFile) (readPick, bool) {
	used := map[string]bool{}
	for d := 1; d <= readLookbackDays; d++ {
		date := addDays(now, -d).Format(dateLayout)
		f := s.loadReads(date)
		if f.Pick != nil {
			used[f.Pick.Text] = true
		}
		if c, ok := bestCand(f.Cands, used); ok {
			return readPick{From: date, Project: c.Project, Words: c.Words, Text: c.Text}, true
		}
	}
	if c, ok := bestCand(today.Cands, used); ok {
		return readPick{From: now.Format(dateLayout), Project: c.Project, Words: c.Words, Text: c.Text}, true
	}
	return readPick{}, false
}

// readView is a day's read as the cockpit sees it: the pick with its parts, and the result once the summary is checked.
func readView(date string, f readsFile) wshrpc.StudyRead {
	v := wshrpc.StudyRead{Date: date}
	if f.Pick != nil {
		v.From, v.Project, v.Words, v.Blocks = f.Pick.From, f.Pick.Project, f.Pick.Words, splitBlocks(f.Pick.Text)
	}
	if r := f.Result; r != nil {
		v.Answer, v.Got, v.Main, v.Missed, v.Fixes, v.Done = r.Answer, r.Got, r.Main, r.Missed, r.Fixes, true
	}
	return v
}

// Read is the day's slow read: the day with its parts, or just the day while it has nothing to read yet. The first time a
// day asks, it makes the pick and stores it, and it does not change that day; a day with no candidate writes nothing and
// picks once one exists.
func (s *Service) Read(ctx context.Context) (wshrpc.StudyRead, error) {
	now := s.now()
	date := now.Format(dateLayout)
	view, picked, err := s.readToday(now, date)
	if err != nil {
		return wshrpc.StudyRead{}, err
	}
	if picked {
		s.emit(wshrpc.StudyPart_Read, "")
	}
	return view, nil
}

func (s *Service) readToday(now time.Time, date string) (view wshrpc.StudyRead, picked bool, err error) {
	readsMu.Lock()
	defer readsMu.Unlock()
	f := s.loadReads(date)
	if f.Pick == nil {
		if p, ok := s.pickRead(now, f); ok {
			f.Pick = &p
			if err := s.saveReads(date, f, now); err != nil {
				return wshrpc.StudyRead{}, false, err
			}
			picked = true
		}
	}
	return readView(date, f), picked, nil
}

// readDue says today's read waits: the day has a text (picked, or a candidate it would pick) and no check yet.
func (s *Service) readDue(now time.Time) bool {
	readsMu.Lock()
	defer readsMu.Unlock()
	f := s.loadReads(now.Format(dateLayout))
	if f.Result != nil {
		return false
	}
	if f.Pick != nil {
		return true
	}
	_, ok := s.pickRead(now, f)
	return ok
}

// normGot is the value of a GOT line as one of StudyReadGot_*, "" for any other: the whole value must be one of the three
// (a model that echoes "yes | partly | no" answered nothing), in any case and with a mark around it or after it.
func normGot(v string) string {
	v = strings.ToLower(strings.Trim(strings.TrimSpace(v), " .!*_`\"'"))
	if readGots[v] {
		return v
	}
	return ""
}

// ReadCheck checks the summary the person wrote after the last part of the read of d.Date (today, or the day before for a
// read finished after midnight; no date is today) with one haiku call. The result is stored in that day's own file and the
// first check of a read counts 1 in that day's reads counter; a second check replaces the result and counts nothing more.
// An empty summary is refused without a call, and so is a day with no read; an answer with no GOT line, or another value
// than yes, partly or no, is a failed call that stores and counts nothing.
func (s *Service) ReadCheck(ctx context.Context, d wshrpc.CommandStudyReadCheckData) (wshrpc.StudyRead, error) {
	answer := strings.TrimSpace(d.Answer)
	if answer == "" {
		return wshrpc.StudyRead{}, errors.New("study: there is no summary to check")
	}
	now := s.now()
	date := d.Date
	if date == "" {
		date = now.Format(dateLayout)
	}
	if date != now.Format(dateLayout) && date != addDays(now, -1).Format(dateLayout) {
		return wshrpc.StudyRead{}, fmt.Errorf("study: the read of %q cannot be checked now: only today's, or yesterday's after midnight", date)
	}
	answer = clipRunes(answer, practiceAnswerRunes)

	readsMu.Lock()
	pick := s.loadReads(date).Pick
	readsMu.Unlock()
	if pick == nil {
		return wshrpc.StudyRead{}, fmt.Errorf("study: there is no read of %s to check", date)
	}

	system, prompt := BuildReadCheckCall(pick.Text, answer, s.vaultState().Level)
	out, err := s.run(ctx, system, prompt)
	if err != nil {
		return wshrpc.StudyRead{}, fmt.Errorf("study: checking the summary: %w", err)
	}
	lines := scanTagged(out, tagSet("GOT", "MAIN", "MISSED", "FIX"))
	got := normGot(firstTagged(lines, "GOT"))
	if got == "" {
		return wshrpc.StudyRead{}, errors.New("study: the check call returned no GOT line of yes, partly or no")
	}
	result := readResult{
		Answer: answer,
		Got:    got,
		Main:   limitWords(firstTagged(lines, "MAIN"), readMainMaxWords),
		Fixes:  parseFixes(lines, readMaxFix),
	}
	if got != wshrpc.StudyReadGot_Yes {
		result.Missed = firstTagged(lines, "MISSED")
	}

	readsMu.Lock()
	f := s.loadReads(date)
	if f.Pick == nil {
		readsMu.Unlock()
		return wshrpc.StudyRead{}, fmt.Errorf("study: the read of %s is gone", date)
	}
	first := f.Result == nil
	f.Result = &result
	err = s.saveReads(date, f, now)
	view := readView(date, f)
	readsMu.Unlock()
	if err != nil {
		return wshrpc.StudyRead{}, err
	}

	if first {
		// the read's own day, which is not today's after midnight
		if day, perr := time.ParseInLocation(dateLayout, date, now.Location()); perr != nil {
			log.Printf("[study] counting a slow read: %v", perr)
		} else if cerr := s.vault.Count(day, FieldReads, 1); cerr != nil {
			log.Printf("[study] counting a slow read: %v", cerr)
		}
	}
	s.emit(wshrpc.StudyPart_Read, "")
	s.emit(wshrpc.StudyPart_State, "")
	s.emit(wshrpc.StudyPart_Overview, "")
	return view, nil
}

// ---- the text: prose words, the cut and the parts ----

// readUnit is one block of a reply, as its blank lines and its fences make them: a fenced code block (code), a run of table
// rows (table), or lines of text.
type readUnit struct {
	text  string
	code  bool
	table bool
}

// atomic says the unit is never cut in two: a code block holds its blank lines, and a table is not a paragraph.
func (u readUnit) atomic() bool { return u.code || u.table }

// readUnits splits text at its blank lines. A fenced code block (``` or ~~~, closed by the same fence, or running to the end
// when it never closes) is one unit whatever it holds, blank lines included, and a fence that follows a line of text with no
// blank line between them starts a unit of its own.
func readUnits(text string) []readUnit {
	var units []readUnit
	var cur, code []string
	fence := ""
	flush := func() {
		if len(cur) == 0 {
			return
		}
		t := strings.TrimRight(strings.Join(cur, "\n"), " \t")
		cur = nil
		if t != "" {
			units = append(units, readUnit{text: t, table: isTable(t)})
		}
	}
	flushCode := func() {
		units = append(units, readUnit{text: strings.TrimRight(strings.Join(code, "\n"), " \t"), code: true})
		code, fence = nil, ""
	}
	for line := range strings.SplitSeq(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		if fence != "" {
			code = append(code, line)
			if m := mdFenceLineRe.FindStringSubmatch(line); m != nil && strings.HasPrefix(m[1], fence) && strings.TrimSpace(m[2]) == "" {
				flushCode()
			}
			continue
		}
		if m := mdFenceLineRe.FindStringSubmatch(line); m != nil {
			flush()
			fence, code = m[1], []string{line}
			continue
		}
		if strings.TrimSpace(line) == "" {
			flush()
			continue
		}
		cur = append(cur, line)
	}
	if fence != "" {
		flushCode()
	}
	flush()
	return units
}

// isTable says every line of the block is a Markdown table row.
func isTable(block string) bool {
	for line := range strings.SplitSeq(block, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "|") {
			return false
		}
	}
	return true
}

func isWordToken(tok string) bool {
	for _, r := range tok {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return true
		}
	}
	return false
}

// wordCount is the words of s: the pieces between spaces that hold a letter or a digit, so a list's "-", a heading's "##" and
// a rule's "---" are no words.
func wordCount(s string) int {
	n := 0
	for tok := range strings.FieldsSeq(s) {
		if isWordToken(tok) {
			n++
		}
	}
	return n
}

// unitProseWords is the prose words of a unit: none for a code block, and none for a table row wherever it stands.
func unitProseWords(u readUnit) int {
	if u.code {
		return 0
	}
	n := 0
	for line := range strings.SplitSeq(u.text, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "|") {
			n += wordCount(line)
		}
	}
	return n
}

// proseWords is the words of the text that are prose: the text without its fenced code blocks and its Markdown table rows.
func proseWords(text string) int {
	n := 0
	for _, u := range readUnits(text) {
		n += unitProseWords(u)
	}
	return n
}

var fieldRe = regexp.MustCompile(`\S+`)

// endsSentence says a piece of text ends a sentence: a full stop, a question mark or an exclamation mark, with any closing
// quote, bracket or emphasis mark after it.
func endsSentence(tok string) bool {
	t := strings.TrimRight(tok, "\"')]}*_`”’")
	return t != "" && strings.IndexByte(".!?", t[len(t)-1]) >= 0
}

// cutAtSentence is s cut to at most max words: at the last sentence end that falls in its second half, else after the last
// whole word. A text of max words or fewer comes back whole.
func cutAtSentence(s string, max int) string {
	n, end, lastEnd := 0, 0, 0
	for _, m := range fieldRe.FindAllStringIndex(s, -1) {
		tok := s[m[0]:m[1]]
		word := isWordToken(tok)
		if word {
			n++
			if n > max {
				if lastEnd > 0 {
					return strings.TrimSpace(s[:lastEnd])
				}
				return strings.TrimSpace(s[:end])
			}
		}
		end = m[1]
		if word && n >= max/2 && endsSentence(tok) {
			lastEnd = m[1]
		}
	}
	return s
}

// clipRead is text cut to at most max prose words: whole blocks, from the top, while they fit. When the first block with
// prose in it is longer than max by itself, it is cut at a sentence end (cutAtSentence). A text that fits comes back whole.
func clipRead(text string, max int) string {
	text = strings.TrimRight(strings.Trim(text, "\r\n"), " \t\r\n")
	if proseWords(text) <= max {
		return text
	}
	var kept []string
	words := 0
	for _, u := range readUnits(text) {
		w := unitProseWords(u)
		if words+w > max {
			if words == 0 {
				kept = append(kept, cutAtSentence(u.text, max))
			}
			break
		}
		words += w
		kept = append(kept, u.text)
	}
	return strings.Join(kept, "\n\n")
}

var (
	// the end of a sentence: . ! or ? with any closing mark, then the space after it
	sentenceEndRe = regexp.MustCompile(`[.!?]["')\]}*_` + "`" + `”’]*\s+`)
	// the line break before a list item
	listBreakRe = regexp.MustCompile(`\n[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]`)
	// "1." or "12)" alone: a list item's number, which ends no sentence
	listNumberRe = regexp.MustCompile(`^\d{1,3}[.)]$`)
)

// sentences is text cut where a sentence ends and before each item of a list; the pieces joined are text again.
func sentences(text string) []string {
	cuts := []int{}
	for _, m := range sentenceEndRe.FindAllStringIndex(text, -1) {
		lineStart := strings.LastIndexByte(text[:m[0]], '\n') + 1
		if listNumberRe.MatchString(strings.TrimSpace(text[lineStart : m[0]+1])) {
			continue
		}
		cuts = append(cuts, m[1])
	}
	for _, m := range listBreakRe.FindAllStringIndex(text, -1) {
		cuts = append(cuts, m[0]+1)
	}
	sort.Ints(cuts)
	var out []string
	last := 0
	for _, c := range cuts {
		if c > last && c < len(text) {
			out = append(out, text[last:c])
			last = c
		}
	}
	return append(out, text[last:])
}

// splitText cuts a text block of more than readSplitOver words into parts: each ends at the first sentence that brings it to
// readSplitAt words, and a remainder of fewer than readRemainderMin words joins the part before it.
func splitText(text string) []string {
	if wordCount(text) <= readSplitOver {
		return []string{text}
	}
	var parts []string
	var cur strings.Builder
	words := 0
	for _, sen := range sentences(text) {
		cur.WriteString(sen)
		words += wordCount(sen)
		if words >= readSplitAt {
			parts = append(parts, cur.String())
			cur.Reset()
			words = 0
		}
	}
	if rest := cur.String(); strings.TrimSpace(rest) != "" {
		if words < readRemainderMin && len(parts) > 0 {
			parts[len(parts)-1] += rest
		} else {
			parts = append(parts, rest)
		}
	}
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
	}
	return parts
}

// splitBlocks is the parts of a text, the ones the Read tab shows one at a time: its blocks at the blank lines, a fenced code
// block one block whatever it holds, a text block of fewer than readShortBlock words (a heading such as "## Why") joined
// to the next block, and a text block of more than readSplitOver words cut into parts (splitText). A code block or a table
// is never cut.
func splitBlocks(text string) []string {
	units := readUnits(text)
	var blocks []string
	for i := 0; i < len(units); i++ {
		u := units[i]
		for !u.atomic() && wordCount(u.text) < readShortBlock && i+1 < len(units) {
			i++
			u = readUnit{text: u.text + "\n\n" + units[i].text, code: units[i].code, table: units[i].table}
		}
		if u.atomic() {
			blocks = append(blocks, u.text)
		} else {
			blocks = append(blocks, splitText(u.text)...)
		}
	}
	return blocks
}
