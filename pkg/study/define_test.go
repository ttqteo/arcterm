// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// the sentence is what picks the sense of a word like "run", so the call carries it
func TestBuildCallForAWordFillHoldsTheWordAndItsSentence(t *testing.T) {
	system, prompt := buildDefineWordCall("run", "We run the migration on Friday.")
	for _, want := range []string{"DEF:", "SYN:", "VI:", "POS:", "IPA:", "in that sentence", "never the word itself"} {
		if !strings.Contains(system, want) {
			t.Errorf("the system prompt lacks %q:\n%s", want, system)
		}
	}
	for _, want := range []string{"<word>\nrun\n</word>", "<sentence>\nWe run the migration on Friday.\n</sentence>"} {
		if !strings.Contains(prompt, want) {
			t.Errorf("the prompt lacks %q:\n%s", want, prompt)
		}
	}
	// no sentence: no empty block, and the call says there is none
	_, prompt = buildDefineWordCall("flaky", "  ")
	if strings.Contains(prompt, "<sentence>") || !strings.Contains(prompt, "<word>\nflaky\n</word>") || !strings.Contains(prompt, "no sentence") {
		t.Errorf("a fill with no sentence = %q", prompt)
	}
	// the prompt never opens with the person's own text, so a word that starts with "-" is no flag
	if _, p := buildDefineWordCall("-rf", ""); !strings.HasPrefix(p, "The word") {
		t.Errorf("the prompt opens with %q", p[:10])
	}
	// a very long sentence is cut
	_, prompt = buildDefineWordCall("run", strings.Repeat("word ", 400))
	if n := len([]rune(prompt)); n > 1200 {
		t.Errorf("a fill prompt of %d runes: the sentence is not cut", n)
	}
}

func TestDefineWordReadsTheTaggedLines(t *testing.T) {
	answer := "Sure! Here you go:\n" +
		"**DEF:** the one slow part that slows down the whole system\n" +
		"- SYN: choke point\n" +
		"VI: điểm nghẽn\n" +
		"POS: noun\n" +
		"IPA: /ˈbɑːtlnek/\n" +
		"Hope this helps."
	got, ok := parseDefineWord(answer)
	want := wshrpc.StudyWord{Def: "the one slow part that slows down the whole system", Syn: "choke point", Vi: "điểm nghẽn", Pos: "noun", Ipa: "/ˈbɑːtlnek/"}
	if !ok || got != want {
		t.Errorf("parseDefineWord = %#v %v, want %#v", got, ok, want)
	}

	// the definition is the one thing a fill needs: the rest may be missing
	got, ok = parseDefineWord("DEF: sometimes works and sometimes fails\nIPA: ˈfleɪki")
	if !ok || got.Def != "sometimes works and sometimes fails" || got.Syn != "" || got.Vi != "" || got.Ipa != "" {
		t.Errorf("a partial answer = %#v %v (an IPA with no slashes is not kept)", got, ok)
	}
	// no definition, no fill
	for _, answer := range []string{"", "I cannot define that.", "VI: điểm nghẽn\nPOS: noun", "DEF:\n"} {
		if got, ok := parseDefineWord(answer); ok {
			t.Errorf("parseDefineWord(%q) = %#v, want not ok", answer, got)
		}
	}
}

func TestDefineWordMakesOneCallAndAnswersTheFilledWord(t *testing.T) {
	var calls []string
	run := practiceStub("DEF: a test that fails at random\nSYN: flaky\nVI: không ổn định\nPOS: adjective\nIPA: /ˈfleɪki/", nil, &calls)
	got, err := DefineWord(context.Background(), run, "Flaky", "This test is flaky.")
	if err != nil {
		t.Fatal(err)
	}
	if len(calls) != 1 || !strings.Contains(calls[0], "This test is flaky.") {
		t.Errorf("calls = %q, want one that holds the sentence", calls)
	}
	// the word comes back as it was asked for; a close word that is the word itself is dropped
	if got.Word != "Flaky" || got.Def != "a test that fails at random" || got.Syn != "" || got.Vi != "không ổn định" || got.Pos != "adjective" || got.Ipa != "/ˈfleɪki/" {
		t.Errorf("DefineWord = %#v", got)
	}

	if _, err := DefineWord(context.Background(), practiceStub("I cannot do that.", nil, nil), "Flaky", ""); err == nil {
		t.Error("an answer with no definition was a fill")
	}
	boom := errors.New("claude is not signed in")
	if _, err := DefineWord(context.Background(), practiceStub("", boom, nil), "Flaky", ""); !errors.Is(err, boom) {
		t.Errorf("a failed call = %v, want its error", err)
	}
}

func TestBuildCallForABatchListsTheWordsWithTheirSentences(t *testing.T) {
	system, prompt := buildDefineBatchCall([]defineItem{
		{Word: "flaky", Sentence: "The test is flaky."},
		{Word: "rollback"},
	})
	for _, want := range []string{"WORD: word | short English definition | one close word | meaning in Vietnamese", "one line for each word", "never the word itself"} {
		if !strings.Contains(system, want) {
			t.Errorf("the system prompt lacks %q:\n%s", want, system)
		}
	}
	if !strings.Contains(prompt, "<words>\nflaky | The test is flaky.\nrollback\n</words>") {
		t.Errorf("the prompt = %q", prompt)
	}
}

func TestDefineBatchMatchesTheAnswerBackByWord(t *testing.T) {
	items := []defineItem{{Word: "flaky"}, {Word: "Rollback"}, {Word: "heads-up"}, {Word: "blocker"}}
	answer := "Here are the words:\n" +
		"WORD: rollback | going back to the version before | revert | hoàn tác\n" + // another case than the request's
		"WORD: **flaky** | sometimes works and sometimes fails | unreliable | không ổn định\n" + // marks around the word
		"WORD: stranger | a word nobody asked for | alien | người lạ\n" + // not asked for
		"WORD: heads-up | an early warning\n" + // no close word and no Vietnamese
		"WORD: flaky | a second line for the same word | x | y\n" + // the first one counts
		"WORD: blocker | | | \n" + // no definition: skipped
		"WORD: no pipes at all\n"
	got := parseDefineBatch(answer, items)
	if len(got) != 3 {
		t.Fatalf("parseDefineBatch = %#v, want 3 words", got)
	}
	// in the order they were asked for, spelled as asked for
	want := []wshrpc.StudyWord{
		{Word: "flaky", Def: "sometimes works and sometimes fails", Syn: "unreliable", Vi: "không ổn định"},
		{Word: "Rollback", Def: "going back to the version before", Syn: "revert", Vi: "hoàn tác"},
		{Word: "heads-up", Def: "an early warning"},
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("word %d = %#v, want %#v", i, got[i], want[i])
		}
	}
}

func TestDefineBatchIsOneCallAndKeepsALongDefinitionWithAPipeInIt(t *testing.T) {
	var calls []string
	run := practiceStub("WORD: flaky | fails | at random | sometimes | không ổn định\nWORD: stale | cũ", nil, &calls)
	got, err := DefineBatch(context.Background(), run, []defineItem{{Word: "flaky"}, {Word: "stale"}})
	if err != nil || len(calls) != 1 {
		t.Fatalf("DefineBatch = %#v, %v after %d calls", got, err, len(calls))
	}
	// more than four parts: the last is the Vietnamese, the one before it the close word, the rest the definition
	if len(got) != 2 || got[0].Def != "fails | at random" || got[0].Syn != "sometimes" || got[0].Vi != "không ổn định" {
		t.Errorf("a line with an extra pipe = %#v", got)
	}
	// "stale | cũ" has only one more part: that is the definition, there is nothing to take it for the Vietnamese
	if got[1].Word != "stale" || got[1].Def != "cũ" || got[1].Vi != "" {
		t.Errorf("a two-part line = %#v", got[1])
	}

	if _, err := DefineBatch(context.Background(), practiceStub("", errors.New("offline"), nil), []defineItem{{Word: "flaky"}}); err == nil {
		t.Error("a failed call was not an error")
	}
	// an answer that holds no line for any word is an error too: the caller must not treat it as a batch that worked
	if _, err := DefineBatch(context.Background(), practiceStub("Sorry, I cannot.", nil, nil), []defineItem{{Word: "flaky"}}); err == nil {
		t.Error("an answer with no line for any word was not an error")
	}
	if got, err := DefineBatch(context.Background(), practiceStub("", nil, &calls), nil); err != nil || len(got) != 0 {
		t.Errorf("no words = %#v, %v", got, err)
	}
}

func TestDefineBatchSendsTwentyWordsAtMost(t *testing.T) {
	var items []defineItem
	var lines []string
	for i := range 25 {
		w := fmt.Sprintf("word%02d", i)
		items = append(items, defineItem{Word: w})
		lines = append(lines, "WORD: "+w+" | a def | a syn | một nghĩa")
	}
	var calls []string
	got, err := DefineBatch(context.Background(), practiceStub(strings.Join(lines, "\n"), nil, &calls), items)
	if err != nil || len(got) != defineBatchSize {
		t.Fatalf("DefineBatch = %d words, %v, want %d", len(got), err, defineBatchSize)
	}
	if strings.Contains(calls[0], "word20") || !strings.Contains(calls[0], "word19") {
		t.Errorf("the call holds more than the first %d words", defineBatchSize)
	}
}
