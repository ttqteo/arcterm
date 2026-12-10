// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func practiceStub(answer string, err error, calls *[]string) Runner {
	return func(_ context.Context, system, prompt string) (string, error) {
		if calls != nil {
			*calls = append(*calls, system+"\n---\n"+prompt)
		}
		return answer, err
	}
}

func TestPracticeFallbackQuestionsHaveTenOfEach(t *testing.T) {
	for name, list := range map[string][]string{"star": fallbackStar, "technical": fallbackTechnical} {
		if len(list) != 10 {
			t.Errorf("%s fallback list has %d questions, want 10", name, len(list))
		}
		seen := map[string]bool{}
		for _, q := range list {
			if strings.TrimSpace(q) == "" || seen[q] || !strings.HasSuffix(q, "?") && !strings.HasSuffix(q, ".") {
				t.Errorf("%s fallback question %q is empty, repeated or unfinished", name, q)
			}
			seen[q] = true
		}
	}
	// ten days in a row: ten different questions of each kind, and a pair that is not the same pair on any two days
	day := time.Date(2026, 12, 9, 12, 0, 0, 0, time.Local)
	stars, techs, pairs := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for i := range 10 {
		s, tq := FallbackQuestions(day.AddDate(0, 0, i))
		stars[s], techs[tq], pairs[s+"|"+tq] = true, true, true
	}
	if len(stars) != 10 || len(techs) != 10 || len(pairs) != 10 {
		t.Errorf("ten days gave %d star, %d technical and %d pairs, want 10 of each", len(stars), len(techs), len(pairs))
	}
	// the same day, the same questions
	a1, b1 := FallbackQuestions(day)
	a2, b2 := FallbackQuestions(day.Add(5 * time.Hour))
	if a1 != a2 || b1 != b2 {
		t.Error("one day gave two pairs of questions")
	}
}

func TestPracticeNoNotesFolderNeedsNoUnitAndNoCall(t *testing.T) {
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	star, okS := ix.Pick(UnitStar)
	tech, okT := ix.Pick(UnitTechnical)
	if okS || okT {
		t.Fatalf("an index with no folder picked a unit: %v %v", okS, okT)
	}
	var calls []string
	s, tq, err := GenerateQuestions(context.Background(), practiceStub("STAR: x", nil, &calls), star, tech)
	if err != nil || s != "" || tq != "" || len(calls) != 0 {
		t.Fatalf("GenerateQuestions with no unit = %q %q %v after %d calls, want empty and no call", s, tq, err, len(calls))
	}
	// the caller's built-in questions come from the day
	if fs, ft := FallbackQuestions(time.Now()); fs == "" || ft == "" {
		t.Fatal("no fallback questions")
	}
}

func TestPracticeGenerateQuestionsFromTwoUnits(t *testing.T) {
	star := Unit{ID: "stories/star.md#Led the migration", File: "stories/star.md", Heading: "Led the migration", Text: "Situation: logs on forty servers. I wrote the plan."}
	tech := Unit{ID: "siem/cards.tex#Correlation", File: "siem/cards.tex", Heading: "Correlation", Text: "A correlation rule joins events from several sources."}
	var calls []string
	answer := "Sure, here they are:\n- **STAR:** Tell me about a time you led a migration.\n2. TECH: How does a SIEM correlation rule work?\nGood luck!"
	s, tq, err := GenerateQuestions(context.Background(), practiceStub(answer, nil, &calls), star, tech)
	if err != nil || s != "Tell me about a time you led a migration." || tq != "How does a SIEM correlation rule work?" {
		t.Fatalf("GenerateQuestions = %q %q %v", s, tq, err)
	}
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1 for both questions", len(calls))
	}
	for _, want := range []string{"STAR section (from stories/star.md › Led the migration)", "logs on forty servers", "TECH section (from siem/cards.tex › Correlation)", "joins events from several sources"} {
		if !strings.Contains(calls[0], want) {
			t.Errorf("the call lacks %q:\n%s", want, calls[0])
		}
	}
}

func TestPracticeGenerateQuestionsWithOneUnitOrOneLineMissing(t *testing.T) {
	star := Unit{ID: "a.md#A", File: "a.md", Heading: "A", Text: "Situation: a story with enough words in it."}
	tech := Unit{ID: "b.md#B", File: "b.md", Heading: "B", Text: "A topic with enough words in it to ask about."}
	var calls []string
	// only a technical unit: the star question is the caller's built-in one, and the star section is not in the call
	s, tq, err := GenerateQuestions(context.Background(), practiceStub("TECH: Explain the topic.", nil, &calls), Unit{}, tech)
	if err != nil || s != "" || tq != "Explain the topic." || strings.Contains(calls[0], "STAR section (from") {
		t.Errorf("tech only = %q %q %v\n%s", s, tq, err, calls[0])
	}
	// the answer leaves one line out
	s, tq, err = GenerateQuestions(context.Background(), practiceStub("STAR: Tell me about it.", nil, nil), star, tech)
	if err != nil || s != "Tell me about it." || tq != "" {
		t.Errorf("one line missing = %q %q %v", s, tq, err)
	}
	// TECHNICAL: is a TECH line too
	if _, tq, _ = GenerateQuestions(context.Background(), practiceStub("STAR: s?\nTECHNICAL: t?", nil, nil), star, tech); tq != "t?" {
		t.Errorf("TECHNICAL line = %q", tq)
	}
	// a line for a section that was not given is not taken
	if s, _, _ = GenerateQuestions(context.Background(), practiceStub("STAR: s?\nTECH: t?", nil, nil), Unit{}, tech); s != "" {
		t.Errorf("a STAR line for no STAR unit = %q", s)
	}
	// neither line: an error, and so is a failed call
	if _, _, err = GenerateQuestions(context.Background(), practiceStub("I cannot do that.", nil, nil), star, tech); err == nil {
		t.Error("an answer with no line was no error")
	}
	sentinel := errors.New("no claude")
	if _, _, err = GenerateQuestions(context.Background(), practiceStub("", sentinel, nil), star, tech); !errors.Is(err, sentinel) {
		t.Errorf("a failed call = %v, want the runner's error", err)
	}
}

func TestPracticeCheckAnswer(t *testing.T) {
	var calls []string
	answer := `FIX: I am work at => I work at | Sau "I" dùng động từ nguyên mẫu. | is + verb
FIX: since three year => for three years | Dùng "for" với khoảng thời gian. | wrong preposition
ALOUD: I work at a bank, and I have been there for three years. I build the systems that watch the logs.`
	fixes, aloud, err := CheckAnswer(context.Background(), practiceStub(answer, nil, &calls), "Introduce yourself in about one minute.", "I am work at a bank since three year.")
	if err != nil {
		t.Fatal(err)
	}
	// the free-text kinds the stub's model wrote come back as the fixed ids
	want := []wshrpc.StudyFix{
		{Wrong: "I am work at", Right: "I work at", Why: `Sau "I" dùng động từ nguyên mẫu.`, Kind: "literal"},
		{Wrong: "since three year", Right: "for three years", Why: `Dùng "for" với khoảng thời gian.`, Kind: "preposition"},
	}
	if !reflect.DeepEqual(fixes, want) {
		t.Errorf("fixes = %#v\nwant   %#v", fixes, want)
	}
	if aloud != "I work at a bank, and I have been there for three years. I build the systems that watch the logs." {
		t.Errorf("aloud = %q", aloud)
	}
	for _, w := range []string{"Introduce yourself in about one minute.", "I am work at a bank since three year.", "<answer>", "ALOUD:", "60 words", "Vietnamese"} {
		if !strings.Contains(calls[0], w) {
			t.Errorf("the check call lacks %q", w)
		}
	}
}

func TestPracticeCheckAnswerCategorizesTheKindAndAsksForTheIDs(t *testing.T) {
	var calls []string
	answer := strings.Join([]string{
		"FIX: a engineer => an engineer | Trước nguyên âm dùng an. | missing the",        // free text, a row of the table
		"FIX: two test fails => two tests fail | Số nhiều. | plural",                     // an id stays
		"FIX: he work => he works | Thêm -s. | Subject-Verb Agreement",                   // free text in another case
		"FIX: it have a lot of problem => there are a lot of problems | x | modal verbs", // no row knows it
		"FIX: a => b | x", // no kind written: none made up
		"ALOUD: Fine.",
	}, "\n")
	fixes, _, err := CheckAnswer(context.Background(), practiceStub(answer, nil, &calls), "q?", "an answer")
	if err != nil {
		t.Fatal(err)
	}
	var kinds []string
	for _, f := range fixes {
		kinds = append(kinds, f.Kind)
	}
	if want := []string{"article", "plural", "third-s", "other", ""}; !reflect.DeepEqual(kinds, want) {
		t.Errorf("kinds = %q, want %q", kinds, want)
	}
	// what the check call asks for is the list of the ids, in the system prompt it sent
	for _, id := range KindIDs() {
		if !strings.Contains(calls[0], "\n- "+id+": ") {
			t.Errorf("the check call lacks the kind id %q", id)
		}
	}
	// a check sets no tip mode: the Today practice shows no tip under a fix
	for _, f := range fixes {
		if f.Tip != "" {
			t.Errorf("fix %#v has a tip mode", f)
		}
	}
}

func TestPracticeCheckAnswerOfFineEnglishHasNoFixes(t *testing.T) {
	fixes, aloud, err := CheckAnswer(context.Background(), practiceStub("ALOUD: I led the move to one log pipeline.", nil, nil), "q?", "I led the move to one log pipeline.")
	if err != nil || fixes == nil || len(fixes) != 0 || aloud != "I led the move to one log pipeline." {
		t.Fatalf("CheckAnswer = %#v %q %v, want an empty, non-nil fix list", fixes, aloud, err)
	}
	// FIX lines with no ALOUD line are still a check
	fixes, aloud, err = CheckAnswer(context.Background(), practiceStub("FIX: a => b | vì | kind", nil, nil), "q?", "an answer")
	if err != nil || len(fixes) != 1 || aloud != "" {
		t.Fatalf("CheckAnswer with no ALOUD = %#v %q %v", fixes, aloud, err)
	}
}

func TestPracticeCheckAnswerKeepsFiveFixesAndSixtyWords(t *testing.T) {
	var b strings.Builder
	for i := range 8 {
		b.WriteString("FIX: wrong" + string(rune('a'+i)) + " => right" + string(rune('a'+i)) + " | vì | kind\n")
	}
	// a first sentence of 40 words, a second of 40
	sentence := strings.TrimSpace(strings.Repeat("word ", 39)) + " end."
	b.WriteString("ALOUD: " + sentence + " " + sentence + "\n")
	fixes, aloud, err := CheckAnswer(context.Background(), practiceStub(b.String(), nil, nil), "q?", "an answer")
	if err != nil || len(fixes) != 5 {
		t.Fatalf("fixes = %d, err = %v, want 5", len(fixes), err)
	}
	if n := len(strings.Fields(aloud)); n > 60 || n < 40 || !strings.HasSuffix(aloud, "end.") {
		t.Errorf("aloud has %d words and ends %q, want at most 60, cut at the first sentence", n, aloud[len(aloud)-10:])
	}
}

func TestPracticeCheckAnswerErrors(t *testing.T) {
	var calls []string
	if _, _, err := CheckAnswer(context.Background(), practiceStub("ALOUD: x", nil, &calls), "q?", "   \n"); err == nil || len(calls) != 0 {
		t.Errorf("an empty answer: err = %v after %d calls, want an error and no call", err, len(calls))
	}
	if _, _, err := CheckAnswer(context.Background(), practiceStub("Your answer is great!", nil, nil), "q?", "an answer"); err == nil {
		t.Error("a garbled check was no error")
	}
	sentinel := errors.New("no claude")
	if _, _, err := CheckAnswer(context.Background(), practiceStub("", sentinel, nil), "q?", "an answer"); !errors.Is(err, sentinel) {
		t.Errorf("a failed call = %v, want the runner's error", err)
	}
}

func TestPracticeLimitWords(t *testing.T) {
	long := strings.Repeat("alpha ", 70)
	cases := []struct{ name, in, want string }{
		{"short", "A few words.", "A few words."},
		{"spacing folded", "  A   few\nwords ", "A few words"},
		{"exactly the limit", strings.TrimSpace(strings.Repeat("w ", 60)), strings.TrimSpace(strings.Repeat("w ", 60))},
		{"cut at the last sentence in the second half", strings.Repeat("a ", 35) + "end. " + strings.Repeat("b ", 40), strings.TrimSpace(strings.Repeat("a ", 35)) + " end."},
		{"no sentence end: cut and closed", long, strings.TrimSpace(strings.Repeat("alpha ", 60)) + "."},
		{"an early sentence end does not count", "Hi. " + strings.Repeat("b ", 70), "Hi. " + strings.TrimSpace(strings.Repeat("b ", 59)) + "."},
		{"empty", "", ""},
	}
	for _, c := range cases {
		if got := limitWords(c.in, aloudMaxWords); got != c.want {
			t.Errorf("%s: limitWords = %q, want %q", c.name, got, c.want)
		}
	}
}

// RunHeadless holds two claude processes at most, however many ask at once
func TestPracticeHeadlessRunsTwoAtOnce(t *testing.T) {
	var running, peak atomic.Int32
	release := make(chan struct{})
	old := execHeadless
	execHeadless = func(ctx context.Context, model, system, prompt string) (string, error) {
		n := running.Add(1)
		for {
			p := peak.Load()
			if n <= p || peak.CompareAndSwap(p, n) {
				break
			}
		}
		defer running.Add(-1)
		select {
		case <-release:
		case <-ctx.Done():
			return "", ctx.Err()
		}
		return "answer to " + prompt, nil
	}
	t.Cleanup(func() { execHeadless = old })

	var wg sync.WaitGroup
	results := make([]string, 5)
	for i := range results {
		wg.Go(func() {
			out, err := RunHeadless(context.Background(), "system", "p"+string(rune('0'+i)))
			if err != nil {
				t.Errorf("RunHeadless %d: %v", i, err)
			}
			results[i] = out
		})
	}
	// let two start and the rest queue, then let them all through
	deadline := time.Now().Add(2 * time.Second)
	for running.Load() < 2 && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	time.Sleep(60 * time.Millisecond)
	if n := running.Load(); n != 2 {
		t.Errorf("%d calls running with 5 asking, want 2", n)
	}
	close(release)
	wg.Wait()
	if peak.Load() != 2 {
		t.Errorf("peak = %d calls at once, want 2", peak.Load())
	}
	for i, out := range results {
		if out != "answer to p"+string(rune('0'+i)) {
			t.Errorf("result %d = %q", i, out)
		}
	}
}

// RunHeadless is haiku and RunHeadlessSonnet is sonnet, and both hold one of the same two slots
func TestPracticeHeadlessSonnetRunsTheSonnetModelInTheSameSlots(t *testing.T) {
	var models []string
	var held int
	old := execHeadless
	execHeadless = func(ctx context.Context, model, system, prompt string) (string, error) {
		models = append(models, model)
		held = len(headlessSlots)
		return "ok", nil
	}
	t.Cleanup(func() { execHeadless = old })

	if _, err := RunHeadless(context.Background(), "system", "prompt"); err != nil {
		t.Fatal(err)
	}
	if held != 1 {
		t.Errorf("RunHeadless held %d slots, want 1", held)
	}
	if _, err := RunHeadlessSonnet(context.Background(), "system", "prompt"); err != nil {
		t.Fatal(err)
	}
	if held != 1 {
		t.Errorf("RunHeadlessSonnet held %d slots, want the same shared 1", held)
	}
	if len(models) != 2 || models[0] != "haiku" || models[1] != "sonnet" {
		t.Errorf("models = %v, want haiku then sonnet", models)
	}
	if len(headlessSlots) != 0 {
		t.Errorf("%d slots still held", len(headlessSlots))
	}
}

func TestPracticeHeadlessAnAskThatGivesUpWhileQueuedFreesNothingAndTakesNothing(t *testing.T) {
	release := make(chan struct{})
	old := execHeadless
	execHeadless = func(ctx context.Context, model, system, prompt string) (string, error) {
		select {
		case <-release:
		case <-ctx.Done():
		}
		return "ok", nil
	}
	t.Cleanup(func() { execHeadless = old })

	var wg sync.WaitGroup
	for range headlessParallel {
		wg.Go(func() {
			RunHeadless(context.Background(), "system", "prompt")
		})
	}
	time.Sleep(50 * time.Millisecond)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, err := RunHeadless(ctx, "system", "prompt"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("a queued ask that gave up = %v, want the context's error", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("waited %v", took)
	}
	close(release)
	wg.Wait()
	// both slots are free again
	if len(headlessSlots) != 0 {
		t.Errorf("%d slots still held", len(headlessSlots))
	}
}
