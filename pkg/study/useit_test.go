// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// useItEnv is a Service on temp dirs with a stub in the place of the model: one fixed answer, every call recorded. The
// toggle is never turned on, because the person asked for the correction by typing it (spec decision 13).
type useItEnv struct {
	svc   *Service
	vault Vault
	now   time.Time

	mu     sync.Mutex
	answer string
	err    error
	calls  []useItCall
	events []wshrpc.StudyChangedData
}

type useItCall struct {
	system, prompt string
	deadline       time.Time
	hasDeadline    bool
}

const useItSentence = "The flaky test failed again on CI."

// newUseItEnv is an env whose notebook holds the words, each reviewed once as Good so its review state is not the zero one.
func newUseItEnv(t *testing.T, words ...string) *useItEnv {
	t.Helper()
	e := &useItEnv{now: time.Date(2026, time.December, 10, 10, 0, 0, 0, time.UTC)}
	dir := t.TempDir()
	e.vault = Vault{Dir: dir, Now: func() time.Time { return e.now }}
	e.svc = New(Config{
		VaultDir:   dir,
		MachineDir: t.TempDir(),
		Decks:      func() []Deck { return nil },
		Run:        e.run,
		Publish:    e.publish,
		Now:        func() time.Time { return e.now },
	})
	for _, w := range words {
		if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: w, Vi: "nghĩa", Sentence: "A sentence with " + w + " in it."}}); err != nil {
			t.Fatal(err)
		}
		if _, err := e.vault.Review(w, wshrpc.StudyGrade_Good); err != nil {
			t.Fatal(err)
		}
	}
	return e
}

func (e *useItEnv) run(ctx context.Context, system, prompt string) (string, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	call := useItCall{system: system, prompt: prompt}
	call.deadline, call.hasDeadline = ctx.Deadline()
	e.calls = append(e.calls, call)
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return e.answer, e.err
}

func (e *useItEnv) publish(d wshrpc.StudyChangedData) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.events = append(e.events, d)
}

func (e *useItEnv) callCount() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return len(e.calls)
}

func (e *useItEnv) eventCount(part string) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, d := range e.events {
		if d.Part == part {
			n++
		}
	}
	return n
}

func (e *useItEnv) entry(t *testing.T, word string) wshrpc.StudyWordEntry {
	t.Helper()
	for _, w := range e.vault.Words() {
		if normWord(w.Word) == normWord(word) {
			return w
		}
	}
	t.Fatalf("the notebook has no %q: %+v", word, e.vault.Words())
	return wshrpc.StudyWordEntry{}
}

func (e *useItEnv) useIt(word, sentence string) (wshrpc.CommandStudyUseItRtnData, error) {
	return e.svc.UseIt(context.Background(), wshrpc.CommandStudyUseItData{Word: word, Sentence: sentence})
}

// useItReviewState is the entry with its tags dropped: what a use of the word must leave alone.
func useItReviewState(w wshrpc.StudyWordEntry) wshrpc.StudyWordEntry {
	w.Tags = nil
	return w
}

func TestUseItARightUseTagsTheWordAndLeavesTheReviewAlone(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "BETTER: " + useItSentence + "\nGOOD: \"flaky\" is the right word here. Dùng rất tự nhiên.\nALSO: FYI, the flaky test is red again."
	before := e.entry(t, "flaky")
	if before.Reps == 0 || before.Due == 0 || before.Interval == 0 {
		t.Fatalf("the seed card has no review state to keep: %+v", before)
	}

	got, err := e.useIt("flaky", useItSentence)
	if err != nil {
		t.Fatal(err)
	}
	if got.Verdict != wshrpc.StudyVerdict_Good || got.Good == "" || !got.Used {
		t.Errorf("UseIt = %+v, want verdict good with its line, and Used", got)
	}
	after := e.entry(t, "flaky")
	if !hasTag(after.Tags, TagYouWroteIt) {
		t.Errorf("the word's tags = %v, want %q", after.Tags, TagYouWroteIt)
	}
	if !reflect.DeepEqual(useItReviewState(before), useItReviewState(after)) {
		t.Errorf("a use of the word moved its review:\n before %+v\n after  %+v", before, after)
	}
	if e.callCount() != 1 {
		t.Errorf("%d model calls, want one", e.callCount())
	}
	if e.eventCount(wshrpc.StudyPart_Words) != 1 {
		t.Errorf("study:changed words was published %d times, want once", e.eventCount(wshrpc.StudyPart_Words))
	}
	if d := e.vault.Day(e.now); d != (Day{}) {
		t.Errorf("the day's counters moved: %+v", d)
	}
	if got := e.vault.MistakeCounts(0); len(got) != 0 {
		t.Errorf("a sentence with no fix logged mistakes: %+v", got)
	}
}

func TestUseItASecondRightUseStillCountsButTagsAndPublishesOnce(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "GOOD: \"flaky\" is the right word here. Dùng rất tự nhiên."
	for i := range 2 {
		got, err := e.useIt("flaky", useItSentence)
		if err != nil {
			t.Fatal(err)
		}
		if !got.Used {
			t.Errorf("use %d: Used = false, want true", i+1)
		}
	}
	if tags := e.entry(t, "flaky").Tags; len(tags) != 1 || tags[0] != TagYouWroteIt {
		t.Errorf("tags = %v, want the one tag %q", tags, TagYouWroteIt)
	}
	if e.eventCount(wshrpc.StudyPart_Words) != 1 {
		t.Errorf("study:changed words was published %d times, want once (the tag was added once)", e.eventCount(wshrpc.StudyPart_Words))
	}
}

func TestUseItTheWordInsideAFixsWrongSpanIsNotUsed(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "BETTER: Two flaky tests are failing.\nFIX: flaky test are => flaky tests are | Danh từ số nhiều. | plurals"
	got, err := e.useIt("flaky", "Two flaky test are failing.")
	if err != nil {
		t.Fatal(err)
	}
	if got.Verdict != wshrpc.StudyVerdict_Fix || len(got.Fixes) != 1 {
		t.Fatalf("UseIt = %+v, want verdict fix with its one fix", got)
	}
	if got.Used {
		t.Error("Used = true although the word is inside the fix's wrong span")
	}
	if tags := e.entry(t, "flaky").Tags; hasTag(tags, TagYouWroteIt) {
		t.Errorf("the word was tagged %v", tags)
	}
	if e.eventCount(wshrpc.StudyPart_Words) != 0 {
		t.Error("study:changed words was published although no tag was added")
	}
}

func TestUseItAFixElsewhereInTheSentenceStillCountsTheWord(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "BETTER: We fixed the flaky test yesterday and it failed again today.\n" +
		"FIX: it fail again => it failed again | Quá khứ. | past tense in stories"
	got, err := e.useIt("flaky", "We fixed the flaky test yesterday and it fail again today.")
	if err != nil {
		t.Fatal(err)
	}
	if got.Verdict != wshrpc.StudyVerdict_Fix || !got.Used {
		t.Errorf("UseIt = %+v, want verdict fix and Used (the mistake is not in the word)", got)
	}
	if !hasTag(e.entry(t, "flaky").Tags, TagYouWroteIt) {
		t.Error("the word was not tagged")
	}
}

func TestUseItAVietnameseAnswerIsNotUsed(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "INEN: This flaky test fails again on CI.\nALSO: The flaky test is red again."
	got, err := e.useIt("flaky", "test flaky này lại fail trên CI")
	if err != nil {
		t.Fatal(err)
	}
	if got.Verdict != wshrpc.StudyVerdict_Vi || got.Used {
		t.Errorf("UseIt = %+v, want verdict vi and not Used", got)
	}
	if tags := e.entry(t, "flaky").Tags; hasTag(tags, TagYouWroteIt) {
		t.Errorf("the word was tagged %v", tags)
	}
	if e.eventCount(wshrpc.StudyPart_Words) != 0 {
		t.Error("study:changed words was published although no tag was added")
	}
}

func TestUseItFixesReachTheMistakeLogAndNoDayCounterMoves(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "BETTER: We fixed the flaky test yesterday and it failed again today.\n" +
		"FIX: it fail again => it failed again | Quá khứ. | past tense in stories\n" +
		"FIX: fixed the flaky test => fixed that flaky test | Dùng that. | missing the"
	got, err := e.useIt("flaky", "We fixed the flaky test yesterday and it fail again today.")
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Fixes) != 2 {
		t.Fatalf("fixes = %+v, want the two the model gave", got.Fixes)
	}
	// the kinds come back as ids, the way the log and the Tips table hold them
	if got.Fixes[0].Kind != wshrpc.StudyMistakeKind_Tense || got.Fixes[1].Kind != wshrpc.StudyMistakeKind_Article {
		t.Errorf("fix kinds = %q and %q, want the ids %q and %q",
			got.Fixes[0].Kind, got.Fixes[1].Kind, wshrpc.StudyMistakeKind_Tense, wshrpc.StudyMistakeKind_Article)
	}
	counts := map[string]int{}
	for _, c := range e.vault.MistakeCounts(0) {
		counts[c.Kind] = c.Total
	}
	if len(counts) != 2 || counts[wshrpc.StudyMistakeKind_Tense] != 1 || counts[wshrpc.StudyMistakeKind_Article] != 1 {
		t.Errorf("the mistake log = %v, want one row of tense and one of article", counts)
	}
	if d := e.vault.Day(e.now); d != (Day{}) {
		t.Errorf("the day's counters moved: %+v (a sentence at a review card is no study message, no mistake of a message and no practice)", d)
	}
}

func TestUseItTheWordIsFoundAsAWholeWordOrPhraseInAnyCase(t *testing.T) {
	for _, c := range []struct {
		name, word, notebook, sentence string
		used                           bool
	}{
		{"glued to a letter", "case", "case", "I packed my suitcase for the trip.", false},
		{"a word of its own", "case", "case", "In that case, we roll back.", true},
		{"upper case", "heads-up", "heads-up", "Thanks for the HEADS-UP!", true},
		{"the typed word has other case and spaces", " Heads-Up ", "heads-up", "Thanks for the heads-up.", true},
		{"a phrase over two lines", "roll back", "roll back", "We will roll\n  back the release.", true},
		{"a phrase", "trade-off", "trade-off", "There is a trade-off here.", true},
		{"not in the sentence", "flaky", "flaky", "The test is unstable.", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			e := newUseItEnv(t, c.notebook)
			e.answer = "GOOD: Well said. Rất tự nhiên."
			got, err := e.useIt(c.word, c.sentence)
			if err != nil {
				t.Fatal(err)
			}
			if got.Used != c.used {
				t.Errorf("Used = %v, want %v", got.Used, c.used)
			}
			if tagged := hasTag(e.entry(t, c.notebook).Tags, TagYouWroteIt); tagged != c.used {
				t.Errorf("tagged = %v, want %v", tagged, c.used)
			}
		})
	}
}

func TestUseItNeedsAWordAndASentenceAndMakesNoCallWithoutThem(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "GOOD: Well said."
	for _, c := range []struct{ name, word, sentence string }{
		{"no word", "", useItSentence},
		{"a blank word", "   ", useItSentence},
		{"no sentence", "flaky", ""},
		{"a blank sentence", "flaky", " \n\t "},
		{"neither", "", ""},
	} {
		if _, err := e.useIt(c.word, c.sentence); err == nil {
			t.Errorf("%s: no error", c.name)
		}
	}
	if e.callCount() != 0 {
		t.Errorf("%d model calls for input that has nothing to correct", e.callCount())
	}
}

func TestUseItAWordNotInTheNotebookIsAnErrorWithoutACall(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "GOOD: Well said."
	if _, err := e.useIt("rollback", "We did a rollback."); err == nil || !strings.Contains(err.Error(), "rollback") {
		t.Errorf("err = %v, want an error that names the word", err)
	}
	if e.callCount() != 0 {
		t.Errorf("%d model calls for a word the notebook does not have", e.callCount())
	}
}

func TestUseItARunErrorComesBackAsAnErrorAndChangesNothing(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.err = errors.New("claude is not signed in")
	before := e.entry(t, "flaky")
	got, err := e.useIt("flaky", useItSentence)
	if err == nil || !strings.Contains(err.Error(), "claude is not signed in") {
		t.Fatalf("err = %v, want the run's error", err)
	}
	if !reflect.DeepEqual(got, wshrpc.CommandStudyUseItRtnData{}) {
		t.Errorf("UseIt = %+v alongside an error, want nothing", got)
	}
	if !reflect.DeepEqual(before, e.entry(t, "flaky")) {
		t.Error("the notebook changed")
	}
	if len(e.vault.MistakeCounts(0)) != 0 || e.eventCount(wshrpc.StudyPart_Words) != 0 {
		t.Error("a failed call logged mistakes or published an event")
	}
}

func TestUseItAnAnswerWithNothingToDrawIsAnError(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "Sorry, I cannot help with that."
	if _, err := e.useIt("flaky", useItSentence); err == nil {
		t.Fatal("no error for an answer with none of the tagged lines")
	}
	if hasTag(e.entry(t, "flaky").Tags, TagYouWroteIt) {
		t.Error("the word was tagged")
	}
}

func TestUseItACanceledCallerEndsTheCall(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "GOOD: Well said."
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := e.svc.UseIt(ctx, wshrpc.CommandStudyUseItData{Word: "flaky", Sentence: useItSentence}); !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v, want the caller's cancel", err)
	}
	if hasTag(e.entry(t, "flaky").Tags, TagYouWroteIt) {
		t.Error("the word was tagged")
	}
}

func TestUseItRunsOneCallOfTheUserPromptAtThePersonsLevelWithin30sWhateverTheToggle(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	e.answer = "GOOD: Well said."
	if st := e.vault.State(); st.EnglishOnly {
		t.Fatal("the toggle is on; the test wants it off")
	}
	if err := e.vault.SetLevel(wshrpc.StudyLevel_Hard); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if _, err := e.useIt("flaky", useItSentence); err != nil {
		t.Fatal(err)
	}
	if e.callCount() != 1 {
		t.Fatalf("%d model calls, want one", e.callCount())
	}
	call := e.calls[0]
	wantSystem, wantPrompt := BuildCall(wshrpc.StudyKind_User, useItSentence, wshrpc.StudyLevel_Hard)
	if call.system != wantSystem || call.prompt != wantPrompt {
		t.Errorf("the call is not BuildCall(user, sentence, Hard):\n system %q\n prompt %q", call.system, call.prompt)
	}
	if easySystem, _ := BuildCall(wshrpc.StudyKind_User, useItSentence, wshrpc.StudyLevel_Easy); easySystem == wantSystem {
		t.Error("the Easy and Hard system prompts are equal, so this test cannot tell the level used")
	}
	if !call.hasDeadline {
		t.Fatal("the call has no deadline")
	}
	if d := call.deadline.Sub(start); d < 29*time.Second || d > 31*time.Second {
		t.Errorf("the call's deadline is %v after the start, want 30s", d)
	}
}

func TestUseItTagWroteItAddsTheTagOnceAndTouchesNothingElse(t *testing.T) {
	e := newUseItEnv(t)
	if err := e.vault.AddLookup(wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định"}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.vault.Review("flaky", wshrpc.StudyGrade_Good); err != nil {
		t.Fatal(err)
	}
	before := e.entry(t, "flaky")
	if !reflect.DeepEqual(before.Tags, []string{TagLookedUp}) {
		t.Fatalf("the seed tags = %v", before.Tags)
	}

	added, err := e.vault.tagWroteIt(" Flaky ")
	if err != nil || !added {
		t.Fatalf("tagWroteIt = %v, %v, want true and no error", added, err)
	}
	after := e.entry(t, "flaky")
	if want := []string{TagLookedUp, TagYouWroteIt}; !reflect.DeepEqual(after.Tags, want) {
		t.Errorf("tags = %v, want %v", after.Tags, want)
	}
	if !reflect.DeepEqual(useItReviewState(before), useItReviewState(after)) {
		t.Errorf("the tag moved the card:\n before %+v\n after  %+v", before, after)
	}
	if recs := e.vault.readWords(); len(recs) != 1 || recs[0].CreditedDay != "" {
		t.Errorf("the file's records = %+v, want one with no credited day (a tag is no review credit)", recs)
	}

	added, err = e.vault.tagWroteIt("flaky")
	if err != nil || added {
		t.Errorf("tagWroteIt a second time = %v, %v, want false and no error", added, err)
	}
	if tags := e.entry(t, "flaky").Tags; len(tags) != 2 {
		t.Errorf("tags = %v after the second call, want still two", tags)
	}
}

func TestUseItTagWroteItForAWordTheNotebookLacksIsAnErrorAndWritesNothing(t *testing.T) {
	e := newUseItEnv(t, "flaky")
	before := e.vault.Words()
	if added, err := e.vault.tagWroteIt("rollback"); err == nil || added {
		t.Errorf("tagWroteIt = %v, %v, want false and an error", added, err)
	}
	if !reflect.DeepEqual(before, e.vault.Words()) {
		t.Error("the notebook changed")
	}
}
