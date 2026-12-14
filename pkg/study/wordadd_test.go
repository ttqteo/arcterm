// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The add path (WordAdd) and the backfill of English definitions (Words), on a Service whose model is a stub. Their helpers
// carry the prefix wa, so they cannot collide with the other internal test files'.

import (
	"bytes"
	"context"
	"fmt"
	"log"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// waClock is the Service's clock; the background work reads it while a test moves it.
type waClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *waClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *waClock) advance(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

// waRunner is the model: it records every call (system, then a line, then the prompt) and answers with answer. A gated
// runner holds each call after it has arrived until the test releases them.
type waRunner struct {
	mu      sync.Mutex
	log     []string
	answer  func(system, prompt string) (string, error)
	hold    chan struct{}
	arrived chan struct{}
}

func (r *waRunner) run(ctx context.Context, system, prompt string) (string, error) {
	r.mu.Lock()
	r.log = append(r.log, system+"\n---\n"+prompt)
	r.mu.Unlock()
	if r.hold != nil {
		r.arrived <- struct{}{}
		select {
		case <-r.hold:
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	return r.answer(system, prompt)
}

func (r *waRunner) calls() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string(nil), r.log...)
}

type waEvents struct {
	mu   sync.Mutex
	list []wshrpc.StudyChangedData
}

func (e *waEvents) add(d wshrpc.StudyChangedData) {
	e.mu.Lock()
	e.list = append(e.list, d)
	e.mu.Unlock()
}

func (e *waEvents) words() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, d := range e.list {
		if d.Part == wshrpc.StudyPart_Words {
			n++
		}
	}
	return n
}

type waEnv struct {
	svc     *Service
	run     *waRunner
	events  *waEvents
	clock   *waClock
	release func() // lets the held calls of a gated runner go
}

// newWaSvc is a Service on temp dirs at Wednesday 2026-12-09 10:00 UTC, with no word lists. The background work of the
// test is waited for before its temp dirs go.
func newWaSvc(t *testing.T, gated bool, answer func(system, prompt string) (string, error)) *waEnv {
	t.Helper()
	e := &waEnv{
		run:    &waRunner{answer: answer},
		events: &waEvents{},
		clock:  &waClock{t: time.Date(2026, time.December, 9, 10, 0, 0, 0, time.UTC)},
	}
	e.svc = New(Config{
		VaultDir:   t.TempDir(),
		MachineDir: t.TempDir(),
		Decks:      func() []Deck { return nil },
		Run:        e.run.run,
		Publish:    e.events.add,
		Now:        e.clock.Now,
	})
	t.Cleanup(e.svc.words.wg.Wait)
	if gated {
		e.run.hold, e.run.arrived = make(chan struct{}), make(chan struct{}, 16)
		var once sync.Once
		t.Cleanup(func() { once.Do(func() { close(e.run.hold) }) })
		e.release = func() { once.Do(func() { close(e.run.hold) }) }
	}
	return e
}

// the fill the stub model gives for any word
func waFill(system, prompt string) (string, error) {
	return "DEF: the one slow part that slows down the whole system\nSYN: choke point\nVI: điểm nghẽn\nPOS: noun\nIPA: /ˈbɑːtlnek/", nil
}

func waWord(t *testing.T, s *Service, word string) wshrpc.StudyWordEntry {
	t.Helper()
	for _, e := range s.vault.Words() {
		if normWord(e.Word) == normWord(word) {
			return e
		}
	}
	t.Fatalf("the notebook has no %q: %+v", word, s.vault.Words())
	return wshrpc.StudyWordEntry{}
}

func TestWordAddRefusesMoreThanSixWords(t *testing.T) {
	e := newWaSvc(t, false, waFill)
	ctx := context.Background()
	const refusal = "Pick a word or a short phrase (6 words at most)"
	_, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "this is far too long to learn", Source: wshrpc.StudySource_Hand})
	if err == nil || err.Error() != refusal {
		t.Errorf("seven words = %v, want %q", err, refusal)
	}
	// words split by any white space and counted after the text is tidied: a line break and runs of spaces are no extra words
	_, err = e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "  one\ttwo\nthree   four five six seven ", Source: wshrpc.StudySource_Chat})
	if err == nil || err.Error() != refusal {
		t.Errorf("seven words with odd spacing = %v, want %q", err, refusal)
	}
	if n := len(e.svc.vault.Words()); n != 0 || len(e.run.calls()) != 0 || e.events.words() != 0 {
		t.Errorf("a refused add left %d words, %d calls, %d events", n, len(e.run.calls()), e.events.words())
	}
	// six words are a phrase
	got, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "one two three four five six", Source: wshrpc.StudySource_Hand})
	if err != nil || got.Word.Word != "one two three four five six" {
		t.Errorf("six words = %+v, %v, want them added", got, err)
	}
	// a blank word and a source that is none
	if _, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: " \n "}); err == nil {
		t.Error("a blank word was added")
	}
	if _, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "flaky", Source: "nope"}); err == nil {
		t.Error("a source that is none was accepted")
	}
	e.svc.words.wg.Wait()
	if n := len(e.svc.vault.Words()); n != 1 {
		t.Errorf("%d words in the notebook, want only the phrase", n)
	}
}

func TestWordAddAWordTheNotebookHasIsExistedAndChangesNothing(t *testing.T) {
	e := newWaSvc(t, false, waFill)
	ctx := context.Background()
	first, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "flaky", Sentence: "The test is flaky.", Source: wshrpc.StudySource_Hand})
	if err != nil || first.Existed {
		t.Fatalf("the first add = %+v, %v", first, err)
	}
	e.svc.words.wg.Wait()
	before := waWord(t, e.svc, "flaky")
	calls, events := len(e.run.calls()), e.events.words()

	for _, src := range []string{wshrpc.StudySource_Hand, wshrpc.StudySource_Chat, wshrpc.StudySource_Lookup, ""} {
		again, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "  FLAKY ", Sentence: "Another sentence.", Vi: "khác", Source: src})
		if err != nil || !again.Existed {
			t.Fatalf("source %q: the second add = %+v, %v, want Existed", src, again, err)
		}
		if again.Word.Word != "flaky" || again.Word.Def == "" || again.Word.Sentence != "The test is flaky." {
			t.Errorf("source %q: the entry = %+v, want the one the notebook has", src, again.Word)
		}
	}
	e.svc.words.wg.Wait()
	if got := waWord(t, e.svc, "flaky"); !reflect.DeepEqual(got, before) || len(e.svc.vault.Words()) != 1 {
		t.Errorf("an existing word changed: %+v, was %+v", got, before)
	}
	if n := len(e.run.calls()); n != calls {
		t.Errorf("%d calls, want no second call for a word the notebook has (had %d)", n, calls)
	}
	if n := e.events.words(); n != events {
		t.Errorf("%d words events, want none for a word the notebook has (had %d)", n, events)
	}
}

func TestWordAddAHandOrChatWordIsTaggedYouAddedNotWaitingAndDueTomorrow(t *testing.T) {
	e := newWaSvc(t, false, waFill)
	ctx := context.Background()
	// today has a list that holds one word; a New word that is not on it waits, a word the person added does not
	if err := e.svc.vault.AddWords([]wshrpc.StudyWord{
		{Word: "alpha", Def: "d", Source: wshrpc.StudySource_Reply},
		{Word: "beta", Def: "d", Source: wshrpc.StudySource_Reply},
	}); err != nil {
		t.Fatal(err)
	}
	if err := writeJSON(e.svc.vault.dailyPath("2026-12-09"), dailyList{Date: "2026-12-09", Words: []string{"alpha"}}); err != nil {
		t.Fatal(err)
	}
	tomorrow := time.Date(2026, time.December, 10, 0, 0, 0, 0, time.UTC).UnixMilli()
	for _, src := range []string{wshrpc.StudySource_Hand, wshrpc.StudySource_Chat} {
		word := "word-" + src
		got, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: word, Sentence: "We run a " + word + " here.", Source: src})
		if err != nil || got.Existed {
			t.Fatalf("%s: %+v, %v", src, got, err)
		}
		w := got.Word
		if w.Source != src || w.Sentence != "We run a "+word+" here." || fmt.Sprint(w.Tags) != "[you added]" || w.Waiting || w.Due != tomorrow {
			t.Errorf("%s: the card = %+v, want source %s, tag \"you added\", not waiting, due %d", src, w, src, tomorrow)
		}
		if w.Added != e.clock.Now().UnixMilli() {
			t.Errorf("%s: added = %d, want now", src, w.Added)
		}
	}
	waits := map[string]bool{}
	for _, w := range e.svc.vault.Words() {
		waits[w.Word] = w.Waiting
	}
	if !waits["beta"] || waits["alpha"] || waits["word-hand"] || waits["word-chat"] {
		t.Errorf("waiting = %v, want only beta (a New word that is not on the list) to wait", waits)
	}
	// the review queue today is alpha alone: beta waits behind the list and the two added words are due tomorrow
	if st, err := e.svc.State(ctx); err != nil || st.Due != 1 {
		t.Errorf("due today = %d, %v, want 1 (alpha)", st.Due, err)
	}
}

// a word picked in the Read tab's text (source read) is stored as a hand or a chat word is: it is the person's own pick, so
// it carries the tag "you added", is never held back behind the day's list and is due from the start of the next day
func TestWordAddAReadWordIsTaggedYouAdded(t *testing.T) {
	e := newWaSvc(t, false, waFill)
	ctx := context.Background()
	// today has a list that holds one word, so a New word that is not on it waits
	if err := e.svc.vault.AddWords([]wshrpc.StudyWord{{Word: "alpha", Def: "d", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if err := writeJSON(e.svc.vault.dailyPath("2026-12-09"), dailyList{Date: "2026-12-09", Words: []string{"alpha"}}); err != nil {
		t.Fatal(err)
	}
	tomorrow := time.Date(2026, time.December, 10, 0, 0, 0, 0, time.UTC).UnixMilli()

	sentence := "The cache is rebuilt only when a file changes."
	got, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "rebuilt", Sentence: sentence, Source: wshrpc.StudySource_Read})
	if err != nil || got.Existed {
		t.Fatalf("WordAdd = %+v, %v, want a new word", got, err)
	}
	w := got.Word
	if w.Source != wshrpc.StudySource_Read || w.Sentence != sentence || fmt.Sprint(w.Tags) != "["+TagYouAdded+"]" || w.Waiting || w.Due != tomorrow {
		t.Errorf("the card = %+v, want source read, its sentence, the tag %q, not waiting, due %d", w, TagYouAdded, tomorrow)
	}
	if stored := waWord(t, e.svc, "rebuilt"); stored.Source != wshrpc.StudySource_Read || fmt.Sprint(stored.Tags) != "["+TagYouAdded+"]" {
		t.Errorf("the notebook holds %+v, want source read and the tag %q", stored, TagYouAdded)
	}
	if e.events.words() < 1 {
		t.Error("the add published no words event")
	}
	// the same word again is the word the notebook has
	if again, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "Rebuilt", Source: wshrpc.StudySource_Read}); err != nil || !again.Existed {
		t.Errorf("a second add = %+v, %v, want Existed", again, err)
	}
	// a source nobody knows is still refused
	if _, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "x", Source: "listen"}); err == nil {
		t.Error("a word with source listen was added")
	}
}

func TestWordAddSavesAtOnceAndFillsInTheBackground(t *testing.T) {
	e := newWaSvc(t, true, waFill)
	ctx := context.Background()
	got, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "bottleneck", Sentence: "The database is the bottleneck.", Source: wshrpc.StudySource_Hand})
	if err != nil || got.Existed || got.Word.Word != "bottleneck" {
		t.Fatalf("WordAdd = %+v, %v", got, err)
	}
	// the call has not answered: the word is in the notebook with no definition, and the person was told once
	<-e.run.arrived
	if got.Word.Def != "" || waWord(t, e.svc, "bottleneck").Def != "" || e.events.words() != 1 {
		t.Errorf("before the fill: %+v, %d events, want no definition and one event", waWord(t, e.svc, "bottleneck"), e.events.words())
	}
	e.release()
	e.svc.words.wg.Wait()

	w := waWord(t, e.svc, "bottleneck")
	if w.Def != "the one slow part that slows down the whole system" || w.Syn != "choke point" || w.Vi != "điểm nghẽn" || w.Pos != "noun" || w.Ipa != "/ˈbɑːtlnek/" {
		t.Errorf("after the fill: %+v", w)
	}
	if w.Sentence != "The database is the bottleneck." || w.Source != wshrpc.StudySource_Hand || fmt.Sprint(w.Tags) != "[you added]" {
		t.Errorf("the fill changed what the add set: %+v", w)
	}
	if e.events.words() != 2 {
		t.Errorf("%d words events, want the add and then the fill", e.events.words())
	}
	calls := e.run.calls()
	if len(calls) != 1 || !strings.Contains(calls[0], "<word>\nbottleneck\n</word>") || !strings.Contains(calls[0], "<sentence>\nThe database is the bottleneck.\n</sentence>") {
		t.Errorf("calls = %q, want one fill call that holds the word and the sentence it came from", calls)
	}
}

type waLogBuf struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *waLogBuf) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *waLogBuf) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func TestWordAddAFailedFillLeavesTheDefEmptyAndIsLogged(t *testing.T) {
	var out waLogBuf
	prev := log.Writer()
	log.SetOutput(&out)
	defer log.SetOutput(prev)

	e := newWaSvc(t, false, func(string, string) (string, error) { return "", fmt.Errorf("claude is not signed in") })
	got, err := e.svc.WordAdd(context.Background(), wshrpc.CommandStudyWordAddData{Word: "bottleneck", Source: wshrpc.StudySource_Chat})
	if err != nil || got.Word.Word != "bottleneck" {
		t.Fatalf("a failed fill failed the add: %+v, %v", got, err)
	}
	e.svc.words.wg.Wait()
	w := waWord(t, e.svc, "bottleneck")
	if w.Def != "" || w.Syn != "" || fmt.Sprint(w.Tags) != "[you added]" {
		t.Errorf("after a failed fill: %+v", w)
	}
	if e.events.words() != 1 {
		t.Errorf("%d words events, want only the add's", e.events.words())
	}
	if s := out.String(); !strings.Contains(s, "[study]") || !strings.Contains(s, "bottleneck") || !strings.Contains(s, "claude is not signed in") {
		t.Errorf("the log = %q, want a [study] line with the word and the reason", s)
	}

	// an answer with no definition is a failed fill as well
	e2 := newWaSvc(t, false, func(string, string) (string, error) { return "Sorry, I cannot.", nil })
	if _, err := e2.svc.WordAdd(context.Background(), wshrpc.CommandStudyWordAddData{Word: "blocker", Source: wshrpc.StudySource_Hand}); err != nil {
		t.Fatal(err)
	}
	e2.svc.words.wg.Wait()
	if w := waWord(t, e2.svc, "blocker"); w.Def != "" || e2.events.words() != 1 {
		t.Errorf("an answer with no definition = %+v, %d events", w, e2.events.words())
	}
}

func TestWordAddTheFillKeepsWhatTheCallerGave(t *testing.T) {
	e := newWaSvc(t, false, waFill)
	// Quick translate's lookup comes with the Vietnamese it already has: the fill does not replace it, it adds the rest
	got, err := e.svc.WordAdd(context.Background(), wshrpc.CommandStudyWordAddData{Word: "bottleneck", Vi: "nút thắt cổ chai", Sentence: "It is a bottleneck.", Source: wshrpc.StudySource_Lookup})
	if err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(got.Word.Tags) != "[looked up]" || got.Word.Source != wshrpc.StudySource_Lookup || got.Word.Due != e.clock.Now().UnixMilli() {
		t.Errorf("a lookup card = %+v, want the tag \"looked up\" and due at once, as before", got.Word)
	}
	e.svc.words.wg.Wait()
	w := waWord(t, e.svc, "bottleneck")
	if w.Vi != "nút thắt cổ chai" || w.Def == "" || w.Syn != "choke point" || w.Pos != "noun" || w.Ipa == "" || w.Sentence != "It is a bottleneck." {
		t.Errorf("the filled lookup = %+v, want its Vietnamese kept and the rest filled", w)
	}
	if calls := e.run.calls(); len(calls) != 1 {
		t.Errorf("%d calls, want the one fill", len(calls))
	}
}

// a word whose old words have no definition is read by the Words tab: a backfill fills them, 20 to a call
func waBatchWords(prompt string) []string {
	_, rest, _ := strings.Cut(prompt, "<words>\n")
	body, _, _ := strings.Cut(rest, "\n</words>")
	var words []string
	for line := range strings.SplitSeq(body, "\n") {
		w, _, _ := strings.Cut(line, " | ")
		if w = strings.TrimSpace(w); w != "" {
			words = append(words, w)
		}
	}
	return words
}

// the model's answer to a batch call: a line for each word it was asked for, except those in skip
func waBatchAnswer(skip ...string) func(system, prompt string) (string, error) {
	return func(system, prompt string) (string, error) {
		var lines []string
		for _, w := range waBatchWords(prompt) {
			if !slices.Contains(skip, w) {
				lines = append(lines, "WORD: "+w+" | the meaning of "+w+" | close"+w+" | nghĩa "+w)
			}
		}
		return strings.Join(lines, "\n"), nil
	}
}

func waAddOld(t *testing.T, s *Service, n int) []string {
	t.Helper()
	var names []string
	var words []wshrpc.StudyWord
	for i := 1; i <= n; i++ {
		name := fmt.Sprintf("w%02d", i)
		names = append(names, name)
		words = append(words, wshrpc.StudyWord{Word: name, Vi: "nghĩa " + name, Source: wshrpc.StudySource_Reply})
	}
	if err := s.vault.AddWords(words); err != nil {
		t.Fatal(err)
	}
	return names
}

func waDefs(s *Service) (with, without int) {
	for _, w := range s.vault.Words() {
		if w.Def != "" {
			with++
		} else {
			without++
		}
	}
	return with, without
}

func TestBackfillOfFortyFiveWordsMakesThreeCallsInOrder(t *testing.T) {
	e := newWaSvc(t, false, waBatchAnswer())
	names := waAddOld(t, e.svc, 45)
	e.svc.ensureDaily() // the day's list is made by the first read: its events are not the backfill's
	base := e.events.words()
	got := e.svc.Words()
	if len(got.Words) != 45 {
		t.Fatalf("Words = %d words", len(got.Words))
	}
	e.svc.words.wg.Wait()
	calls := e.run.calls()
	if len(calls) != 3 {
		t.Fatalf("%d calls, want 3 (20 + 20 + 5)", len(calls))
	}
	for i, want := range [][]string{names[:20], names[20:40], names[40:]} {
		if got := waBatchWords(calls[i]); fmt.Sprint(got) != fmt.Sprint(want) {
			t.Errorf("call %d asked for %v, want %v", i+1, got, want)
		}
	}
	if with, without := waDefs(e.svc); with != 45 || without != 0 {
		t.Errorf("%d words with a definition, %d without, want all 45 filled", with, without)
	}
	w := waWord(t, e.svc, "w30")
	if w.Def != "the meaning of w30" || w.Syn != "closew30" || w.Vi != "nghĩa w30" {
		t.Errorf("a filled word = %+v, want its own Vietnamese kept", w)
	}
	// the cockpit is told after each batch, not once at the end
	if n := e.events.words() - base; n != 3 {
		t.Errorf("%d words events, want one for each of the 3 batches", n)
	}
	// every word has one: nothing more to ask for
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 3 {
		t.Errorf("a second read made %d calls in all, want still 3", n)
	}
}

func TestBackfillStopsAfterAFailedBatchAndStartsAgainAfterTenMinutes(t *testing.T) {
	var mu sync.Mutex
	var calls int
	e := newWaSvc(t, false, func(system, prompt string) (string, error) {
		mu.Lock()
		calls++
		n := calls
		mu.Unlock()
		if n == 2 {
			return "", fmt.Errorf("claude is not signed in")
		}
		return waBatchAnswer()(system, prompt)
	})
	waAddOld(t, e.svc, 45)
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 2 {
		t.Fatalf("%d calls, want 2: the first batch worked, the second failed and ended the backfill", n)
	}
	if with, without := waDefs(e.svc); with != 20 || without != 25 {
		t.Errorf("%d words with a definition, %d without, want the first 20 filled", with, without)
	}

	// a read at once, and one nine minutes later, start nothing
	e.svc.Words()
	e.clock.advance(9 * time.Minute)
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 2 {
		t.Fatalf("%d calls, want no new start within 10 minutes of the failure", n)
	}
	// 10 minutes after the failure it starts again, with the 25 that are left
	e.clock.advance(time.Minute)
	e.svc.Words()
	e.svc.words.wg.Wait()
	calls2 := e.run.calls()
	if len(calls2) != 4 {
		t.Fatalf("%d calls, want 2 more (20 + 5 of the 25 left)", len(calls2))
	}
	if got := waBatchWords(calls2[2]); len(got) != 20 || got[0] != "w21" {
		t.Errorf("the restart asked for %v, want w21 on", got)
	}
	if with, without := waDefs(e.svc); with != 45 || without != 0 {
		t.Errorf("%d words with a definition, %d without, want all 45 filled", with, without)
	}
}

func TestBackfillOfABatchThatSavesNothingIsAFailureToo(t *testing.T) {
	e := newWaSvc(t, false, func(string, string) (string, error) { return "Sorry, I cannot.", nil })
	waAddOld(t, e.svc, 45)
	e.svc.Words()
	e.svc.words.wg.Wait()
	// not three calls for the same words one after the other: an answer with nothing in it ends the run
	if n := len(e.run.calls()); n != 1 {
		t.Errorf("%d calls, want 1: a batch with no line in its answer is a failed batch", n)
	}
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 1 {
		t.Errorf("%d calls after a second read, want it to wait 10 minutes", n)
	}
}

func TestBackfillAsksOnceForAWordTheModelLeftOut(t *testing.T) {
	skipOnce := true
	var mu sync.Mutex
	e := newWaSvc(t, false, func(system, prompt string) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		if skipOnce {
			skipOnce = false
			return waBatchAnswer("w02")(system, prompt)
		}
		return waBatchAnswer()(system, prompt)
	})
	waAddOld(t, e.svc, 3)
	e.svc.Words()
	e.svc.words.wg.Wait()
	// w02 got no line: this run does not ask for it again, and the rest of the reads wait like after a failure, so the
	// words events the backfill itself makes do not start a new run for ever
	if n := len(e.run.calls()); n != 1 {
		t.Fatalf("%d calls, want 1", n)
	}
	if w := waWord(t, e.svc, "w02"); w.Def != "" {
		t.Errorf("w02 = %+v, want no definition yet", w)
	}
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 1 {
		t.Errorf("%d calls, want the second read to wait", n)
	}
	e.clock.advance(11 * time.Minute)
	e.svc.Words()
	e.svc.words.wg.Wait()
	calls := e.run.calls()
	if len(calls) != 2 || fmt.Sprint(waBatchWords(calls[1])) != "[w02]" {
		t.Fatalf("calls = %d, want a second one for w02 alone", len(calls))
	}
	if with, without := waDefs(e.svc); with != 3 || without != 0 {
		t.Errorf("%d with, %d without a definition", with, without)
	}
}

func TestBackfillRunsOneAtATime(t *testing.T) {
	e := newWaSvc(t, true, waBatchAnswer())
	waAddOld(t, e.svc, 5)
	e.svc.Words()
	<-e.run.arrived
	for range 3 {
		e.svc.Words()
	}
	if n := len(e.run.calls()); n != 1 {
		t.Errorf("%d calls while the first batch is out, want 1", n)
	}
	e.release()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 1 {
		t.Errorf("%d calls in all for 5 words, want 1", n)
	}
	if with, _ := waDefs(e.svc); with != 5 {
		t.Errorf("%d words with a definition, want 5", with)
	}
}

func TestBackfillLeavesAWordBeingFilledAlone(t *testing.T) {
	e := newWaSvc(t, true, func(system, prompt string) (string, error) {
		if strings.Contains(system, "<words>") || strings.Contains(prompt, "<words>") {
			return waBatchAnswer()(system, prompt)
		}
		return waFill(system, prompt)
	})
	waAddOld(t, e.svc, 1) // w01
	if _, err := e.svc.WordAdd(context.Background(), wshrpc.CommandStudyWordAddData{Word: "alpha", Source: wshrpc.StudySource_Hand}); err != nil {
		t.Fatal(err)
	}
	<-e.run.arrived // alpha's own fill is out
	e.svc.Words()   // the backfill starts for w01 and not for alpha
	<-e.run.arrived
	e.release()
	e.svc.words.wg.Wait()
	var batch string
	for _, c := range e.run.calls() {
		if strings.Contains(c, "<words>") {
			batch = c
		}
	}
	if batch == "" || strings.Contains(batch, "alpha") || !strings.Contains(batch, "w01") {
		t.Errorf("the batch call = %q, want w01 and not alpha, whose fill is on its way", batch)
	}
	if n := len(e.run.calls()); n != 2 {
		t.Errorf("%d calls, want alpha's fill and one batch", n)
	}
	if with, without := waDefs(e.svc); with != 2 || without != 0 {
		t.Errorf("%d with, %d without a definition", with, without)
	}
}

func TestBackfillWhenNoWordLacksADefinitionMakesNoCall(t *testing.T) {
	e := newWaSvc(t, false, waBatchAnswer())
	if err := e.svc.vault.AddWords([]wshrpc.StudyWord{{Word: "flaky", Def: "sometimes fails", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	e.svc.Words()
	e.svc.words.wg.Wait()
	if n := len(e.run.calls()); n != 0 {
		t.Errorf("%d calls for a notebook whose words all have a definition", n)
	}
	// an empty notebook is the same
	empty := newWaSvc(t, false, waBatchAnswer())
	empty.svc.Words()
	empty.svc.words.wg.Wait()
	if n := len(empty.run.calls()); n != 0 {
		t.Errorf("%d calls for an empty notebook", n)
	}
}
