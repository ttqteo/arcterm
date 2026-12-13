// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The slow read in wavesrv (read.go, docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2): what a
// reply must hold to be kept, how the day's text is picked, how it is split into parts and how the summary is checked. The
// tests run on a Service on temp dirs, with a clock the test moves, a stub model and a stub publisher. Their helpers carry
// the prefix rd, so they cannot collide with the other internal test files'.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	rdBlock   = "block-1"
	rdSession = "sess-1"
	// the env's day: a Sunday
	rdDay = "2026-12-13"
	// a study message: more than three typed words
	rdMsg = "can you check why the build is fail"
	// what the stub model answers for a summary that names half of the text
	rdPartly = "GOT: partly\nMAIN: The cache is rebuilt only when a file changes.\nMISSED: It does not say why the old output was reused.\n" +
		"FIX: it have => it has | Chủ ngữ số ít dùng has. | third-s"
)

type rdClock struct{ t time.Time }

func (c *rdClock) Now() time.Time { return c.t }

// rdRunner is the model: it answers every call with answer (or err) and keeps what it was asked.
type rdRunner struct {
	mu      sync.Mutex
	answer  string
	err     error
	systems []string
	prompts []string
}

func (r *rdRunner) run(ctx context.Context, system, prompt string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.systems = append(r.systems, system)
	r.prompts = append(r.prompts, prompt)
	return r.answer, r.err
}

func (r *rdRunner) calls() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.systems)
}

func (r *rdRunner) last() (system, prompt string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.systems) == 0 {
		return "", ""
	}
	return r.systems[len(r.systems)-1], r.prompts[len(r.prompts)-1]
}

type rdEvents struct {
	mu   sync.Mutex
	list []wshrpc.StudyChangedData
}

func (e *rdEvents) add(d wshrpc.StudyChangedData) {
	e.mu.Lock()
	e.list = append(e.list, d)
	e.mu.Unlock()
}

func (e *rdEvents) count(part string) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, d := range e.list {
		if d.Part == part {
			n++
		}
	}
	return n
}

func (e *rdEvents) total() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return len(e.list)
}

func (e *rdEvents) reset() {
	e.mu.Lock()
	e.list = nil
	e.mu.Unlock()
}

type rdEnv struct {
	svc                  *Service
	clock                *rdClock
	run                  *rdRunner
	events               *rdEvents
	vaultDir, machineDir string
	blockDir             string // the working folder of every block's agent
}

// newRdEnv is a Service on temp dirs at Sunday 2026-12-13 10:00 UTC, with no word lists and a block that works in
// work/arcterm.
func newRdEnv(t *testing.T) *rdEnv {
	t.Helper()
	e := &rdEnv{
		clock:      &rdClock{t: time.Date(2026, time.December, 13, 10, 0, 0, 0, time.UTC)},
		run:        &rdRunner{},
		events:     &rdEvents{},
		vaultDir:   t.TempDir(),
		machineDir: t.TempDir(),
		blockDir:   filepath.Join("work", "arcterm"),
	}
	e.svc = New(Config{
		VaultDir:   e.vaultDir,
		MachineDir: e.machineDir,
		BlockDir:   func(string) string { return e.blockDir },
		Decks:      func() []Deck { return nil },
		Run:        e.run.run,
		Publish:    e.events.add,
		Now:        e.clock.Now,
	})
	t.Cleanup(e.svc.words.wg.Wait)
	return e
}

func (e *rdEnv) path(date string) string {
	return filepath.Join(e.machineDir, "reads", date+".json")
}

func (e *rdEnv) file(t *testing.T, date string) readsFile {
	t.Helper()
	var f readsFile
	if err := readJSON(e.path(date), &f); err != nil {
		t.Fatalf("the reads file of %s: %v", date, err)
	}
	return f
}

func (e *rdEnv) put(t *testing.T, date string, f readsFile) {
	t.Helper()
	if err := writeJSON(e.path(date), f); err != nil {
		t.Fatal(err)
	}
}

func (e *rdEnv) exists(date string) bool {
	_, err := os.Stat(e.path(date))
	return err == nil
}

// keepOn keeps a reply as the env's block would, with the clock daysAgo days back and minute minutes into the 10 o'clock
// hour, then puts the clock back. The events it made are dropped.
func (e *rdEnv) keepOn(daysAgo, minute int, text string) {
	saved := e.clock.t
	e.clock.t = saved.AddDate(0, 0, -daysAgo).Add(time.Duration(minute) * time.Minute)
	e.svc.captureRead(rdBlock, rdSession, text)
	e.clock.t = saved
	e.events.reset()
}

func (e *rdEnv) read(t *testing.T) wshrpc.StudyRead {
	t.Helper()
	r, err := e.svc.Read(context.Background())
	if err != nil {
		t.Fatalf("Read: %v", err)
	}
	return r
}

func (e *rdEnv) check(date, answer string) (wshrpc.StudyRead, error) {
	return e.svc.ReadCheck(context.Background(), wshrpc.CommandStudyReadCheckData{Date: date, Answer: answer})
}

func (e *rdEnv) reads(date string) int { return e.svc.vault.readDay(date).Reads }

// rdWords is n distinct words made of tag and a number, so two texts of different tags never match.
func rdWords(tag string, n int) []string {
	w := make([]string, n)
	for i := range w {
		w[i] = tag + strconv.Itoa(i)
	}
	return w
}

// rdPara is n words in sentences of ten (the last one shorter when n is not a multiple of ten), each ending in a full stop.
func rdPara(tag string, n int) string {
	w := rdWords(tag, n)
	for i := 9; i < n; i += 10 {
		w[i] += "."
	}
	if n%10 != 0 {
		w[n-1] += "."
	}
	return strings.Join(w, " ")
}

// rdParas is k paragraphs of each words.
func rdParas(tag string, k, each int) []string {
	out := make([]string, k)
	for i := range out {
		out[i] = rdPara(tag+strconv.Itoa(i)+"x", each)
	}
	return out
}

func rdFence(words int) string { return "```\n" + strings.Join(rdWords("c", words), " ") + "\n```" }

func rdCounts(blocks []string) []int {
	out := make([]int, len(blocks))
	for i, b := range blocks {
		out[i] = len(strings.Fields(b))
	}
	return out
}

func TestProseWords(t *testing.T) {
	table := "| a | b |\n|---|---|\n| c | d |"
	cases := []struct {
		name string
		text string
		want int
	}{
		{"nothing", "", 0},
		{"plain words", strings.Join(rdWords("p", 120), " "), 120},
		{"a fenced block is not prose", strings.Join(rdWords("p", 120), " ") + "\n\n" + rdFence(200), 120},
		{"a tilde fence too", "one two three\n\n~~~\n" + strings.Join(rdWords("c", 50), " ") + "\n~~~\n\nfour five", 5},
		{"a fence that never closes runs to the end", "one two three\n\n```\n" + strings.Join(rdWords("c", 50), " "), 3},
		{"table rows count nothing", table, 0},
		{"a table inside a paragraph", "Here is the data:\n" + table + "\nThat is all.", 7},
		{"a heading and a list count their words, not their marks", "## Why\n- one thing\n- another thing\n---", 5},
	}
	for _, c := range cases {
		if got := proseWords(c.text); got != c.want {
			t.Errorf("%s: proseWords = %d, want %d", c.name, got, c.want)
		}
	}
}

func TestCaptureRead(t *testing.T) {
	t.Run("a reply of 150 prose words is kept in the day's file and published", func(t *testing.T) {
		e := newRdEnv(t)
		text := rdPara("a", 150)
		e.svc.captureRead(rdBlock, rdSession, text)

		f := e.file(t, rdDay)
		if len(f.Cands) != 1 {
			t.Fatalf("the file holds %+v, want one candidate", f)
		}
		c := f.Cands[0]
		if c.Session != rdSession || c.Project != "arcterm" || c.Words != 150 || c.Text != text || c.Ts != e.clock.Now().UnixMilli() {
			t.Errorf("the candidate = %+v, want the session, the project arcterm, 150 words, the text and the time in Unix ms", c)
		}
		if f.Pick != nil || f.Result != nil {
			t.Errorf("a kept reply is no pick and no result: %+v", f)
		}
		if e.events.count(wshrpc.StudyPart_Read) != 1 || e.events.count(wshrpc.StudyPart_State) != 1 || e.events.total() != 2 {
			t.Errorf("events = %+v, want one read and one state", e.events.list)
		}

		// the file's keys are the ones the plan names
		raw, err := os.ReadFile(e.path(rdDay))
		if err != nil {
			t.Fatal(err)
		}
		var top map[string]json.RawMessage
		if err := json.Unmarshal(raw, &top); err != nil {
			t.Fatal(err)
		}
		var cands []map[string]any
		if err := json.Unmarshal(top["cands"], &cands); err != nil || len(cands) != 1 {
			t.Fatalf("cands = %s, %v", top["cands"], err)
		}
		for _, key := range []string{"ts", "session", "project", "words", "text"} {
			if _, ok := cands[0][key]; !ok {
				t.Errorf("a candidate has no %q: %v", key, cands[0])
			}
		}
	})

	t.Run("a block with no folder has no project", func(t *testing.T) {
		e := newRdEnv(t)
		e.blockDir = ""
		e.svc.captureRead(rdBlock, rdSession, rdPara("a", 150))
		if got := e.file(t, rdDay).Cands[0].Project; got != "" {
			t.Errorf("Project = %q, want none", got)
		}
	})

	t.Run("149 words is not kept and publishes nothing", func(t *testing.T) {
		e := newRdEnv(t)
		e.svc.captureRead(rdBlock, rdSession, rdPara("a", 149))
		if e.exists(rdDay) || e.events.total() != 0 {
			t.Errorf("a reply of 149 words was kept: file %v, events %+v", e.exists(rdDay), e.events.list)
		}
	})

	t.Run("the same text twice in a day is kept once", func(t *testing.T) {
		e := newRdEnv(t)
		text := rdPara("a", 160)
		e.svc.captureRead(rdBlock, rdSession, text)
		e.events.reset()
		e.svc.captureRead(rdBlock, "sess-2", text+"\n")
		if n := len(e.file(t, rdDay).Cands); n != 1 || e.events.total() != 0 {
			t.Errorf("%d candidates and %d events after the same reply twice, want 1 and 0", n, e.events.total())
		}
	})

	t.Run("the 21st reply of a day is not kept", func(t *testing.T) {
		e := newRdEnv(t)
		for i := 0; i < 25; i++ {
			e.svc.captureRead(rdBlock, rdSession, rdPara("r"+strconv.Itoa(i)+"x", 150))
		}
		if n := len(e.file(t, rdDay).Cands); n != readMaxPerDay {
			t.Errorf("%d candidates, want %d", n, readMaxPerDay)
		}
		if n := e.events.count(wshrpc.StudyPart_Read); n != readMaxPerDay {
			t.Errorf("%d read events, want one per kept reply (%d)", n, readMaxPerDay)
		}
	})

	t.Run("a write deletes the reads file of 15 days before and leaves 14 and 13", func(t *testing.T) {
		e := newRdEnv(t)
		for _, date := range []string{"2026-11-28", "2026-11-29", "2026-11-30"} { // 15, 14 and 13 days before
			e.put(t, date, readsFile{Cands: []readCand{{Ts: 1, Words: 200, Text: "old"}}})
		}
		if err := os.WriteFile(filepath.Join(e.machineDir, "reads", "notes.txt"), []byte("not a day"), 0o644); err != nil {
			t.Fatal(err)
		}
		e.svc.captureRead(rdBlock, rdSession, rdPara("a", 150))
		if e.exists("2026-11-28") {
			t.Error("the file of 15 days before was kept")
		}
		if !e.exists("2026-11-29") || !e.exists("2026-11-30") || !e.exists(rdDay) {
			t.Error("a file of 14 or 13 days before, or today's, was deleted")
		}
		if _, err := os.Stat(filepath.Join(e.machineDir, "reads", "notes.txt")); err != nil {
			t.Errorf("a file that is no day's was deleted: %v", err)
		}
	})

	t.Run("a reply that is mostly code is not kept, whatever its length", func(t *testing.T) {
		e := newRdEnv(t)
		e.svc.captureRead(rdBlock, rdSession, rdPara("p", 30)+"\n\n"+rdFence(200))
		if e.exists(rdDay) || e.events.total() != 0 {
			t.Errorf("a reply of 30 words of prose and 200 of code was kept: events %+v", e.events.list)
		}
	})

	t.Run("a reply of prose and code is kept with its code, counted by its prose", func(t *testing.T) {
		e := newRdEnv(t)
		text := rdPara("p", 150) + "\n\n" + rdFence(200)
		e.svc.captureRead(rdBlock, rdSession, text)
		c := e.file(t, rdDay).Cands[0]
		if c.Words != 150 || c.Text != text {
			t.Errorf("the candidate = %d words, text kept whole %v; want 150 words and the code kept", c.Words, c.Text == text)
		}
	})

	t.Run("a long reply is kept cut to 600 prose words at a block boundary", func(t *testing.T) {
		e := newRdEnv(t)
		blocks := rdParas("l", 14, 50) // 700 words
		e.svc.captureRead(rdBlock, rdSession, strings.Join(blocks, "\n\n"))
		c := e.file(t, rdDay).Cands[0]
		if c.Words != 600 || c.Text != strings.Join(blocks[:12], "\n\n") {
			t.Errorf("the candidate = %d words, %d blocks; want the first 12 blocks and 600 words", c.Words, strings.Count(c.Text, "\n\n")+1)
		}
	})

	t.Run("a file that cannot be written is logged and fails nothing", func(t *testing.T) {
		e := newRdEnv(t)
		// a file in the place of the folder, so the folder cannot be made
		if err := os.WriteFile(filepath.Join(e.machineDir, "reads"), []byte("in the way"), 0o644); err != nil {
			t.Fatal(err)
		}
		var buf bytes.Buffer
		log.SetOutput(&buf)
		t.Cleanup(func() { log.SetOutput(os.Stderr) })
		e.svc.captureRead(rdBlock, rdSession, rdPara("a", 150))
		if !strings.Contains(buf.String(), "[study]") {
			t.Errorf("the failure was not logged with [study]: %q", buf.String())
		}
		if e.events.total() != 0 {
			t.Errorf("a reply that was not kept published %+v", e.events.list)
		}
	})
}

func TestHookBeginKeepsALongReplyOfAStudyMessage(t *testing.T) {
	e := newRdEnv(t)
	ctx := context.Background()
	yes := true
	if _, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{EnglishOnly: &yes}); err != nil {
		t.Fatal(err)
	}
	reply := rdPara("a", 200)
	begin := func(text string) {
		t.Helper()
		if _, err := e.svc.HookBegin(ctx, wshrpc.CommandStudyHookBeginData{BlockId: rdBlock, Session: rdSession, Kind: wshrpc.StudyKind_Reply, Text: text}); err != nil {
			t.Fatal(err)
		}
	}

	// the session's last prompt was no study message (or none was seen): the reply is not kept
	begin(reply)
	if e.exists(rdDay) {
		t.Fatal("a reply to no study message was kept")
	}

	if _, err := e.svc.Prompt(ctx, wshrpc.CommandStudyPromptData{BlockId: rdBlock, Session: rdSession, Prompt: rdMsg}); err != nil {
		t.Fatal(err)
	}
	e.events.reset()
	begin(reply)
	f := e.file(t, rdDay)
	if len(f.Cands) != 1 || f.Cands[0].Session != rdSession || f.Cands[0].Project != "arcterm" || f.Cands[0].Text != reply {
		t.Fatalf("the file = %+v, want the reply kept once, with its session and project", f)
	}
	if e.events.count(wshrpc.StudyPart_Read) != 1 || e.events.count(wshrpc.StudyPart_State) < 1 {
		t.Errorf("events = %+v, want read and state", e.events.list)
	}

	// the mod begins the same reply again: kept once
	begin(reply)
	if n := len(e.file(t, rdDay).Cands); n != 1 {
		t.Errorf("%d candidates after the same reply twice, want 1", n)
	}

	// a reply of 100 words is no candidate
	begin(rdPara("s", 100))
	if n := len(e.file(t, rdDay).Cands); n != 1 {
		t.Errorf("%d candidates after a short reply, want 1", n)
	}

	// English mode off for the block: nothing is kept
	no := false
	if _, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{EnglishOnly: &no}); err != nil {
		t.Fatal(err)
	}
	begin(rdPara("z", 200))
	if n := len(e.file(t, rdDay).Cands); n != 1 {
		t.Errorf("%d candidates after a reply while English only was off, want 1", n)
	}
}

func TestClipRead(t *testing.T) {
	t.Run("whole blocks, 600 words or less", func(t *testing.T) {
		blocks := rdParas("b", 10, 90) // 900 words
		got := clipRead(strings.Join(blocks, "\n\n"), 600)
		if want := strings.Join(blocks[:6], "\n\n"); got != want {
			t.Errorf("clipRead kept %d words in %d blocks, want the first 6 blocks (540 words)", proseWords(got), strings.Count(got, "\n\n")+1)
		}
	})
	t.Run("a text that fits is whole", func(t *testing.T) {
		text := strings.Join(rdParas("b", 3, 90), "\n\n")
		if got := clipRead(text, 600); got != text {
			t.Errorf("a text of 270 words was changed")
		}
	})
	t.Run("a single block longer than that is cut at a sentence end", func(t *testing.T) {
		text := rdPara("s", 700) // sentences of ten words
		got := clipRead(text, 600)
		if n := len(strings.Fields(got)); n != 600 || !strings.HasSuffix(got, ".") || !strings.HasPrefix(text, got) {
			t.Errorf("clipRead = %d words ending %q, want 600 words cut at a full stop", n, got[len(got)-8:])
		}
	})
	t.Run("a block with no sentence end is cut after a whole word", func(t *testing.T) {
		text := strings.Join(rdWords("n", 700), " ")
		got := clipRead(text, 600)
		if n := len(strings.Fields(got)); n != 600 || !strings.HasPrefix(text, got) {
			t.Errorf("clipRead = %d words, want 600", n)
		}
	})
	t.Run("a sentence end in the first half is not a place to cut", func(t *testing.T) {
		text := "Yes. " + strings.Join(rdWords("n", 700), " ")
		if got := clipRead(text, 600); len(strings.Fields(got)) != 600 {
			t.Errorf("clipRead cut at the first sentence: %d words", len(strings.Fields(got)))
		}
	})
	t.Run("code does not count toward the words", func(t *testing.T) {
		blocks := append(rdParas("b", 5, 100), rdFence(300), rdPara("e", 100), rdPara("f", 100)) // 700 prose words, 300 of code
		got := clipRead(strings.Join(blocks, "\n\n"), 600)
		if !strings.Contains(got, "c299") || strings.Contains(got, "f0") || proseWords(got) != 600 {
			t.Errorf("clipRead = %d prose words, code kept %v, last block kept %v; want 600, the code kept and the last block cut",
				proseWords(got), strings.Contains(got, "c299"), strings.Contains(got, "f0"))
		}
	})
}

func TestSplitBlocks(t *testing.T) {
	t.Run("a fence holding blank lines is one block", func(t *testing.T) {
		code := "```go\nfunc a() {}\n\nfunc b() {}\n```"
		intro := "This first paragraph is long enough to stand alone."
		outro := "This closing paragraph is also long enough to stand."
		got := splitBlocks(intro + "\n\n" + code + "\n\n" + outro)
		if want := []string{intro, code, outro}; !reflect.DeepEqual(got, want) {
			t.Errorf("splitBlocks = %q, want %q", got, want)
		}
	})
	t.Run("a fence straight after a line of text is a block of its own", func(t *testing.T) {
		intro := "Run this to see the failing test in the output:"
		code := "```\nnpm test\n```"
		if got, want := splitBlocks(intro+"\n"+code), []string{intro, code}; !reflect.DeepEqual(got, want) {
			t.Errorf("splitBlocks = %q, want %q", got, want)
		}
	})
	t.Run("a heading and the paragraph after it are one block", func(t *testing.T) {
		para := "Because the cache is stale and the build keeps reusing old output."
		got := splitBlocks("## Why\n\n" + para)
		if len(got) != 1 || !strings.HasPrefix(got[0], "## Why\n\n") || !strings.HasSuffix(got[0], para) {
			t.Errorf("splitBlocks = %q, want one block starting ## Why", got)
		}
	})
	t.Run("a short block joins the next one, a code block too", func(t *testing.T) {
		long := rdPara("a", 40)
		code := "```\nnpm test\n```"
		got := splitBlocks(long + "\n\nSee below.\n\n" + long + "\n\n## Run it\n\n" + code)
		if want := []string{long, "See below.\n\n" + long, "## Run it\n\n" + code}; !reflect.DeepEqual(got, want) {
			t.Errorf("splitBlocks = %q, want %q", got, want)
		}
	})
	t.Run("a block of 6 words stands alone", func(t *testing.T) {
		got := splitBlocks("One two three four five six.\n\n" + rdPara("a", 40))
		if len(got) != 2 {
			t.Errorf("splitBlocks = %q, want 2 blocks", got)
		}
	})
	t.Run("a 250-word paragraph is parts of 100, 100 and 50 words", func(t *testing.T) {
		got := splitBlocks(rdPara("p", 250))
		if want := []int{100, 100, 50}; !reflect.DeepEqual(rdCounts(got), want) {
			t.Errorf("parts of %v words, want %v", rdCounts(got), want)
		}
		for _, b := range got {
			if !strings.HasSuffix(b, ".") {
				t.Errorf("a part does not end at a sentence end: %q", b[len(b)-10:])
			}
		}
	})
	t.Run("a remainder under 30 words joins the part before it", func(t *testing.T) {
		if got, want := rdCounts(splitBlocks(rdPara("p", 220))), []int{100, 120}; !reflect.DeepEqual(got, want) {
			t.Errorf("parts of %v words, want %v", got, want)
		}
		if got, want := rdCounts(splitBlocks(rdPara("p", 229))), []int{100, 129}; !reflect.DeepEqual(got, want) {
			t.Errorf("parts of %v words, want %v", got, want)
		}
		if got, want := rdCounts(splitBlocks(rdPara("p", 230))), []int{100, 100, 30}; !reflect.DeepEqual(got, want) {
			t.Errorf("parts of %v words, want %v", got, want)
		}
	})
	t.Run("a block of 120 words or fewer is not split", func(t *testing.T) {
		if got := splitBlocks(rdPara("p", 120)); len(got) != 1 {
			t.Errorf("a block of 120 words became %d parts", len(got))
		}
	})
	t.Run("a block with no sentence end is not split in the middle of a sentence", func(t *testing.T) {
		if got := splitBlocks(strings.Join(rdWords("n", 300), " ")); len(got) != 1 {
			t.Errorf("one 300-word sentence became %d parts", len(got))
		}
	})
	t.Run("a long list splits between its items", func(t *testing.T) {
		var items []string
		for i := 0; i < 20; i++ {
			items = append(items, "- "+strings.Join(rdWords("i"+strconv.Itoa(i)+"x", 10), " "))
		}
		got := splitBlocks(strings.Join(items, "\n"))
		if len(got) != 2 || !strings.HasPrefix(got[1], "- ") || len(strings.Fields(got[0])) != 110 {
			t.Errorf("a list of 20 items became %d parts: %v", len(got), rdCounts(got))
		}
	})
	t.Run("a code block or a table is never split", func(t *testing.T) {
		table := "| a | b |\n|---|---|\n" + strings.Repeat("| "+strings.Join(rdWords("t", 10), " ")+" | x |\n", 30)
		got := splitBlocks(rdFence(500) + "\n\n" + strings.TrimSpace(table))
		if len(got) != 2 {
			t.Errorf("a fence and a table became %d blocks, want 2", len(got))
		}
	})
	t.Run("nothing makes no block", func(t *testing.T) {
		if got := splitBlocks(" \n\n  \n"); len(got) != 0 {
			t.Errorf("splitBlocks of nothing = %q", got)
		}
	})
}

func TestReadPick(t *testing.T) {
	t.Run("yesterday's candidates win over today's", func(t *testing.T) {
		e := newRdEnv(t)
		yesterday := rdPara("y", 200)
		e.keepOn(1, 0, yesterday)
		e.keepOn(0, 5, rdPara("t", 350))
		got := e.read(t)
		if got.Date != rdDay || got.From != "2026-12-12" || got.Words != 200 || got.Project != "arcterm" {
			t.Errorf("Read = %+v, want yesterday's 200 words, in arcterm, for %s", got, rdDay)
		}
		if !reflect.DeepEqual(got.Blocks, splitBlocks(yesterday)) || got.Done {
			t.Errorf("the blocks are not the text's parts, or the read is done: %+v", got)
		}
		if e.events.count(wshrpc.StudyPart_Read) != 1 {
			t.Errorf("events = %+v, want one read for the pick", e.events.list)
		}
	})

	t.Run("the candidate nearest 350 words is picked", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(1, 0, rdPara("a", 200))
		e.keepOn(1, 1, rdPara("b", 340))
		e.keepOn(1, 2, rdPara("c", 500))
		if got := e.read(t); got.Words != 340 {
			t.Errorf("Read picked %d words, want 340", got.Words)
		}
	})

	t.Run("on a tie the newer is picked", func(t *testing.T) {
		for _, order := range [][2]int{{370, 330}, {330, 370}} {
			e := newRdEnv(t)
			e.keepOn(1, 0, rdPara("a", order[0]))
			e.keepOn(1, 1, rdPara("b", order[1]))
			if got := e.read(t); got.Words != order[1] {
				t.Errorf("kept %v in this order, Read picked %d words, want the newer, %d", order, got.Words, order[1])
			}
		}
	})

	t.Run("the newest earlier day wins, even over a nearer text", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(3, 0, rdPara("a", 350))
		e.keepOn(1, 0, rdPara("b", 200))
		if got := e.read(t); got.Words != 200 || got.From != "2026-12-12" {
			t.Errorf("Read = %d words from %s, want yesterday's 200", got.Words, got.From)
		}
	})

	t.Run("7 days back counts, 8 days back does not", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(7, 0, rdPara("a", 200))
		e.keepOn(0, 0, rdPara("t", 350))
		if got := e.read(t); got.From != "2026-12-06" || got.Words != 200 {
			t.Errorf("Read = %d words from %s, want the 200 of 7 days back", got.Words, got.From)
		}

		e = newRdEnv(t)
		e.keepOn(8, 0, rdPara("a", 350))
		e.keepOn(0, 0, rdPara("t", 200))
		if got := e.read(t); got.From != rdDay || got.Words != 200 {
			t.Errorf("Read = %d words from %s, want today's 200, since 8 days back is out of reach", got.Words, got.From)
		}
	})

	t.Run("the pick is written into today's file and does not change that day", func(t *testing.T) {
		e := newRdEnv(t)
		text := rdPara("y", 200)
		e.keepOn(1, 0, text)
		first := e.read(t)
		f := e.file(t, rdDay)
		if f.Pick == nil || f.Pick.From != "2026-12-12" || f.Pick.Project != "arcterm" || f.Pick.Words != 200 || f.Pick.Text != text {
			t.Fatalf("today's file = %+v, want the pick with its day, project, words and text", f)
		}
		// a better candidate arrives later the same day
		e.keepOn(0, 30, rdPara("t", 350))
		e.events.reset()
		second := e.read(t)
		if !reflect.DeepEqual(first, second) {
			t.Errorf("the pick changed: %+v, then %+v", first, second)
		}
		if e.events.total() != 0 {
			t.Errorf("a read that picked nothing published %+v", e.events.list)
		}
		if n := len(e.file(t, rdDay).Cands); n != 1 {
			t.Errorf("today's file holds %d candidates, want the one kept after the pick", n)
		}
	})

	t.Run("with no earlier candidate it picks from the day's own, and keeps that pick", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(0, 0, rdPara("a", 200))
		first := e.read(t)
		if first.From != rdDay || first.Words != 200 {
			t.Fatalf("Read = %+v, want today's 200 words", first)
		}
		e.keepOn(0, 5, rdPara("b", 350))
		if got := e.read(t); got.Words != 200 {
			t.Errorf("a better candidate changed the pick to %d words", got.Words)
		}
	})

	t.Run("a text read yesterday is not picked again", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(1, 0, rdPara("a", 300))
		if got := e.read(t); got.Words != 300 || got.From != "2026-12-12" {
			t.Fatalf("Read = %+v, want the 300 words of yesterday", got)
		}
		// the next day: nobody wrote a long reply on the 13th, and the 12th's only candidate was the 13th's read
		e.clock.t = e.clock.t.AddDate(0, 0, 1)
		got := e.read(t)
		if got.Date != "2026-12-14" || len(got.Blocks) != 0 || got.Words != 0 {
			t.Errorf("Read = %+v, want nothing to read: the only candidate was read the day before", got)
		}
		if e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is true for a day whose only candidate was read the day before")
		}
	})

	t.Run("with no candidate the day is only its date and writes no file", func(t *testing.T) {
		e := newRdEnv(t)
		got := e.read(t)
		if !reflect.DeepEqual(got, wshrpc.StudyRead{Date: rdDay}) {
			t.Errorf("Read = %+v, want only the date", got)
		}
		if e.exists(rdDay) || e.events.total() != 0 {
			t.Errorf("a read with nothing to read wrote a file (%v) or published %+v", e.exists(rdDay), e.events.list)
		}
		// it picks once one exists
		e.keepOn(0, 0, rdPara("a", 200))
		if got := e.read(t); len(got.Blocks) == 0 || got.Words != 200 {
			t.Errorf("Read = %+v, want the candidate kept after, picked", got)
		}
	})
}

func TestReadCheck(t *testing.T) {
	// an env with today's read picked, the model answering a summary that names half of the text
	picked := func(t *testing.T) (*rdEnv, string) {
		t.Helper()
		e := newRdEnv(t)
		text := rdPara("r", 350)
		e.keepOn(0, 0, text)
		e.read(t)
		e.run.answer = rdPartly
		e.events.reset()
		return e, text
	}
	const summary = "The text say that the cache is rebuilt."

	t.Run("it stores the result, publishes read, state and overview and counts once over two checks", func(t *testing.T) {
		e, text := picked(t)
		got, err := e.check(rdDay, "  "+summary+"  ")
		if err != nil {
			t.Fatal(err)
		}
		if !got.Done || got.Answer != summary || got.Got != wshrpc.StudyReadGot_Partly ||
			got.Main != "The cache is rebuilt only when a file changes." || got.Missed != "It does not say why the old output was reused." {
			t.Errorf("the result = %+v", got)
		}
		if len(got.Fixes) != 1 || got.Fixes[0].Wrong != "it have" || got.Fixes[0].Right != "it has" || got.Fixes[0].Kind != "third-s" {
			t.Errorf("Fixes = %+v, want the one FIX line", got.Fixes)
		}
		if got.Date != rdDay || got.Words != 350 || !reflect.DeepEqual(got.Blocks, splitBlocks(text)) {
			t.Errorf("the answer lost the read itself: %+v", got)
		}
		system, prompt := e.run.last()
		if want, _ := BuildReadCheckCall(text, summary, wshrpc.StudyLevel_Easy); system != want || !strings.Contains(prompt, "<summary>\n"+summary+"\n</summary>") {
			t.Errorf("the call was %q / %q", system, prompt)
		}
		if f := e.file(t, rdDay); f.Result == nil || f.Result.Got != "partly" || f.Result.Answer != summary || f.Pick == nil {
			t.Errorf("today's file = %+v, want the result stored beside the pick", f)
		}
		for _, part := range []string{wshrpc.StudyPart_Read, wshrpc.StudyPart_State, wshrpc.StudyPart_Overview} {
			if e.events.count(part) != 1 {
				t.Errorf("%d %s events, want 1: %+v", e.events.count(part), part, e.events.list)
			}
		}
		if e.reads(rdDay) != 1 {
			t.Errorf("Reads = %d, want the check counted", e.reads(rdDay))
		}
		if again := e.read(t); !again.Done || again.Got != "partly" || again.Answer != summary {
			t.Errorf("Read after the check = %+v, want the result with it", again)
		}

		// a second check replaces the result and counts nothing more
		e.run.answer = "GOT: yes\nMAIN: The cache is rebuilt only when a file changes.\nMISSED: nothing"
		got, err = e.check(rdDay, "The cache is rebuilt when a file changes.")
		if err != nil {
			t.Fatal(err)
		}
		if got.Got != wshrpc.StudyReadGot_Yes || got.Answer != "The cache is rebuilt when a file changes." || got.Missed != "" || len(got.Fixes) != 0 {
			t.Errorf("the second result = %+v, want yes with no missed line and no fix", got)
		}
		if e.reads(rdDay) != 1 {
			t.Errorf("Reads = %d after two checks, want 1", e.reads(rdDay))
		}
		if e.events.count(wshrpc.StudyPart_Overview) != 2 {
			t.Errorf("%d overview events, want one per check", e.events.count(wshrpc.StudyPart_Overview))
		}
	})

	t.Run("a check without a usable GOT line is an error that stores and counts nothing", func(t *testing.T) {
		for _, answer := range []string{"MAIN: x", "GOT: maybe\nMAIN: x", "GOT: yes | partly | no\nMAIN: x", "just some words", ""} {
			e, _ := picked(t)
			e.run.answer = answer
			if _, err := e.check(rdDay, summary); err == nil {
				t.Errorf("the answer %q was taken", answer)
			}
			if e.file(t, rdDay).Result != nil || e.reads(rdDay) != 0 || e.events.total() != 0 {
				t.Errorf("the answer %q left a result, a count or an event", answer)
			}
			if e.read(t).Done {
				t.Errorf("the answer %q left the read done", answer)
			}
		}
	})

	t.Run("a failed call is an error that stores and counts nothing", func(t *testing.T) {
		e, _ := picked(t)
		e.run.err = errors.New("the model is down")
		if _, err := e.check(rdDay, summary); err == nil || !strings.Contains(err.Error(), "the model is down") {
			t.Errorf("err = %v, want the call's error", err)
		}
		if e.file(t, rdDay).Result != nil || e.reads(rdDay) != 0 || e.events.total() != 0 {
			t.Error("a failed call left a result, a count or an event")
		}
	})

	t.Run("an empty summary is an error with no call", func(t *testing.T) {
		e, _ := picked(t)
		if _, err := e.check(rdDay, " \n\t "); err == nil {
			t.Error("an empty summary was checked")
		}
		if e.run.calls() != 0 {
			t.Errorf("%d calls for an empty summary", e.run.calls())
		}
	})

	t.Run("the answer is read as the model wrote it: a value in any case, a cut MAIN, 3 fixes, no missed line for yes", func(t *testing.T) {
		e, _ := picked(t)
		main := strings.Join(rdWords("m", 40), " ") + "."
		var fixes []string
		for i := 0; i < 5; i++ {
			fixes = append(fixes, fmt.Sprintf("FIX: wrong%d => right%d | vì sao | other", i, i))
		}
		e.run.answer = "GOT: Partly.\nMAIN: " + main + "\nMISSED: the cause\n" + strings.Join(fixes, "\n")
		got, err := e.check(rdDay, summary)
		if err != nil {
			t.Fatal(err)
		}
		if got.Got != "partly" || len(strings.Fields(got.Main)) > readMainMaxWords || got.Missed != "the cause" || len(got.Fixes) != readMaxFix {
			t.Errorf("the result = got %q, %d main words, missed %q, %d fixes; want partly, at most %d, the cause and %d fixes",
				got.Got, len(strings.Fields(got.Main)), got.Missed, len(got.Fixes), readMainMaxWords, readMaxFix)
		}
	})

	t.Run("a read finished after midnight is stored and counted in its own day", func(t *testing.T) {
		e, _ := picked(t)
		e.clock.t = time.Date(2026, time.December, 14, 0, 30, 0, 0, time.UTC)
		got, err := e.check(rdDay, summary)
		if err != nil || !got.Done || got.Date != rdDay {
			t.Fatalf("ReadCheck = %+v, %v", got, err)
		}
		if e.file(t, rdDay).Result == nil {
			t.Error("the result is not in the read's own file")
		}
		if e.exists("2026-12-14") {
			t.Error("the check made the new day's file")
		}
		if e.reads(rdDay) != 1 || e.reads("2026-12-14") != 0 {
			t.Errorf("Reads = %d on the read's day and %d on the new day, want 1 and 0", e.reads(rdDay), e.reads("2026-12-14"))
		}
	})

	t.Run("a date that is not today or yesterday is refused", func(t *testing.T) {
		e, _ := picked(t)
		e.clock.t = time.Date(2026, time.December, 15, 10, 0, 0, 0, time.UTC)
		for _, date := range []string{rdDay, "2026-12-16", "soon", "2026-12-15x"} {
			if _, err := e.check(date, summary); err == nil {
				t.Errorf("a check of %q was taken on 2026-12-15", date)
			}
		}
		if e.run.calls() != 0 || e.file(t, rdDay).Result != nil || e.reads(rdDay) != 0 {
			t.Errorf("a refused check made %d calls, a result or a count", e.run.calls())
		}
	})

	t.Run("no date means today", func(t *testing.T) {
		e, _ := picked(t)
		if got, err := e.check("", summary); err != nil || !got.Done || got.Date != rdDay {
			t.Errorf("ReadCheck with no date = %+v, %v", got, err)
		}
	})

	t.Run("a day with no read cannot be checked", func(t *testing.T) {
		e := newRdEnv(t)
		e.run.answer = rdPartly
		if _, err := e.check(rdDay, summary); err == nil {
			t.Error("a check of a day with no read was taken")
		}
		if e.run.calls() != 0 || e.exists(rdDay) {
			t.Errorf("%d calls, file %v for a day with no read", e.run.calls(), e.exists(rdDay))
		}
	})
}

func TestReadDue(t *testing.T) {
	t.Run("nothing to read is not due", func(t *testing.T) {
		e := newRdEnv(t)
		if e.svc.readDue(e.clock.Now()) {
			t.Error("readDue with nothing to read")
		}
		if st, err := e.svc.State(context.Background()); err != nil || st.ReadDue {
			t.Errorf("State.ReadDue = %v, %v", st.ReadDue, err)
		}
	})
	t.Run("a candidate it would pick is due, today's or an earlier day's", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(0, 0, rdPara("a", 200))
		if !e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is false with a candidate today")
		}
		e = newRdEnv(t)
		e.keepOn(7, 0, rdPara("a", 200))
		if !e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is false with a candidate 7 days back")
		}
		e = newRdEnv(t)
		e.keepOn(8, 0, rdPara("a", 200))
		if e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is true with only a candidate 8 days back")
		}
	})
	t.Run("a pick with no check is due, and a check ends it", func(t *testing.T) {
		e := newRdEnv(t)
		e.keepOn(0, 0, rdPara("a", 200))
		e.read(t)
		if st, err := e.svc.State(context.Background()); err != nil || !st.ReadDue {
			t.Errorf("State.ReadDue = %v, %v, want true while the read waits", st.ReadDue, err)
		}
		e.run.answer = rdPartly
		if _, err := e.check(rdDay, "The text is about a cache."); err != nil {
			t.Fatal(err)
		}
		if e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is true after the check")
		}
		// a candidate kept after the check does not bring the day's read back
		e.keepOn(0, 30, rdPara("b", 350))
		if e.svc.readDue(e.clock.Now()) {
			t.Error("readDue is true for a candidate kept after the day's check")
		}
		if st, err := e.svc.State(context.Background()); err != nil || st.ReadDue {
			t.Errorf("State.ReadDue = %v, %v, want false", st.ReadDue, err)
		}
	})
}
