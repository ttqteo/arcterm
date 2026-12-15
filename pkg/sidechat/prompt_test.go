// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func numbered(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("turn-%02d", i)
	}
	return out
}

func TestCapTurnsKeepsTheNewestTurns(t *testing.T) {
	turns := numbered(MaxTurns + 5)
	got := CapTurns(turns)
	want := turns[5:]
	if !reflect.DeepEqual(got, want) {
		t.Errorf("CapTurns kept %v, want the last %d in order: %v", got, MaxTurns, want)
	}
	if len(turns) != MaxTurns+5 || turns[0] != "turn-00" {
		t.Errorf("CapTurns changed its input: %v", turns)
	}
}

func TestCapTurnsLeavesAShortConversationAlone(t *testing.T) {
	turns := []string{"one", "two", "three"}
	if got := CapTurns(turns); !reflect.DeepEqual(got, turns) {
		t.Errorf("CapTurns(%v) = %v, want it unchanged", turns, got)
	}
	if got := CapTurns(nil); got == nil || len(got) != 0 {
		t.Errorf("CapTurns(nil) = %#v, want an empty non-nil slice", got)
	}
}

func TestCapTurnsCutsWholeLinesAtTheCharacterCap(t *testing.T) {
	// six turns of 1000 characters: 3 of them and their 2 newlines are 3002 characters, 4 are 4003, one past the cap
	turns := make([]string, 6)
	for i := range turns {
		turns[i] = strings.Repeat(string(rune('a'+i)), 1000)
	}
	got := CapTurns(turns)
	if want := turns[3:]; !reflect.DeepEqual(got, want) {
		t.Fatalf("CapTurns kept %d turns, want the newest 3 whole (the oldest lines go, never half of one)", len(got))
	}
	if n := utf8.RuneCountInString(strings.Join(got, "\n")); n > MaxTurnChars {
		t.Errorf("the kept conversation is %d characters, past the cap of %d", n, MaxTurnChars)
	}
}

func TestCapTurnsCountsCharactersNotBytes(t *testing.T) {
	// 1000 two-byte characters per turn: by bytes only one turn would fit, by characters three do
	turns := make([]string, 5)
	for i := range turns {
		turns[i] = strings.Repeat("đ", 1000)
	}
	if got := CapTurns(turns); len(got) != 3 {
		t.Errorf("CapTurns kept %d turns of 1000 characters, want 3 (the cap is %d characters)", len(got), MaxTurnChars)
	}
}

func TestCapTurnsCutsALastTurnThatAloneIsPastTheCap(t *testing.T) {
	// the frontend does not cap one line, and one long agent message would otherwise leave the conversation empty: the
	// line that is left is cut at its tail, which keeps its "agent: " label, and the older lines are gone
	long := "agent: " + strings.Repeat("đ", MaxTurnChars*2)
	got := CapTurns([]string{"person: short", long})
	if len(got) != 1 {
		t.Fatalf("CapTurns kept %d turns, want the one long turn cut", len(got))
	}
	if n := utf8.RuneCountInString(got[0]); n != MaxTurnChars {
		t.Errorf("the cut turn is %d characters, want %d", n, MaxTurnChars)
	}
	if !strings.HasPrefix(got[0], "agent: đđđ") || !strings.HasSuffix(got[0], "…") || !utf8.ValidString(got[0]) {
		t.Errorf("the cut turn is %q…, want the head of the line with an ellipsis", got[0][:min(len(got[0]), 20)])
	}
	if want := "person: short"; CapTurns([]string{want})[0] != want {
		t.Error("a turn within the cap was cut")
	}
}

func TestCapQuoteLeavesAShortQuoteAlone(t *testing.T) {
	for _, q := range []string{"", "  a short one ", "một đoạn ngắn", strings.Repeat("x", MaxQuoteChars)} {
		if got := CapQuote(q); got != q {
			t.Errorf("CapQuote(%d chars) changed it", utf8.RuneCountInString(q))
		}
	}
}

func TestCapQuoteCutsTheTailWithAnEllipsis(t *testing.T) {
	long := strings.Repeat("đoạn ", 1000) // 5000 characters, two-byte letters
	got := CapQuote(long)
	if n := utf8.RuneCountInString(got); n != MaxQuoteChars {
		t.Errorf("the cut quote is %d characters, want %d", n, MaxQuoteChars)
	}
	if !strings.HasSuffix(got, "…") {
		t.Errorf("the cut quote ends %q, want an ellipsis", got[max(0, len(got)-8):])
	}
	if !strings.HasPrefix(long, strings.TrimSuffix(got, "…")) {
		t.Error("the cut quote is not the head of the passage: the head is what is kept")
	}
	if !utf8.ValidString(got) {
		t.Error("the cut landed inside a character")
	}
	if again := CapQuote(got); again != got {
		t.Error("cutting a cut quote cut it again: the thread stores the cut passage and BuildPrompt cuts it once more")
	}
}

func TestBuildPromptOrder(t *testing.T) {
	thread := []wshrpc.SideChatMessage{
		{Id: "m1", Question: "EARLIERQ1", Quote: "EARLIERQUOTE1", Answer: "EARLIERA1", State: wshrpc.SideChatState_Done},
		{Id: "m2", Question: "EARLIERQ2", Quote: "EARLIERQUOTE2", Answer: "EARLIERA2", State: wshrpc.SideChatState_Done},
	}
	prompt := BuildPrompt([]string{"TURNONE", "TURNTWO"}, thread, "NEWPASSAGE", "NEWQUESTION")

	// the new passage stands at the head, then the conversation, then every earlier exchange in thread order, and the
	// question is the last thing in the prompt
	order := []string{"NEWPASSAGE", "TURNONE", "TURNTWO",
		"EARLIERQUOTE1", "EARLIERQ1", "EARLIERA1", "EARLIERQUOTE2", "EARLIERQ2", "EARLIERA2", "NEWQUESTION"}
	last := -1
	for _, s := range order {
		i := strings.Index(prompt, s)
		if i < 0 {
			t.Fatalf("the prompt lacks %q:\n%s", s, prompt)
		}
		if i <= last {
			t.Fatalf("%q comes out of order in the prompt:\n%s", s, prompt)
		}
		last = i
	}
	if strings.Count(prompt, "NEWPASSAGE") != 1 {
		t.Errorf("the new passage is in the prompt %d times, want once, at the head", strings.Count(prompt, "NEWPASSAGE"))
	}
	if !strings.HasSuffix(strings.TrimSpace(prompt), "NEWQUESTION") {
		t.Errorf("the prompt does not end on the question:\n%s", prompt)
	}
	if tie := strings.LastIndex(prompt[:strings.Index(prompt, "NEWQUESTION")], "passage at the top"); tie < 0 {
		t.Errorf("no line ties the question to the passage at the top:\n%s", prompt)
	}
}

func TestBuildPromptCapsTheConversation(t *testing.T) {
	prompt := BuildPrompt(numbered(MaxTurns+3), nil, "p", "q")
	if strings.Contains(prompt, "turn-00") || strings.Contains(prompt, "turn-02") {
		t.Errorf("a turn past the cap reached the prompt:\n%s", prompt)
	}
	if !strings.Contains(prompt, "turn-03") || !strings.Contains(prompt, fmt.Sprintf("turn-%02d", MaxTurns+2)) {
		t.Errorf("the newest turns are missing from the prompt:\n%s", prompt)
	}
}

func TestBuildPromptCutsALongPassage(t *testing.T) {
	prompt := BuildPrompt(nil, nil, strings.Repeat("p", MaxQuoteChars*3), "q")
	if n := strings.Count(prompt, "p"); n > MaxQuoteChars+50 {
		t.Errorf("the prompt holds %d letters of the passage, want at most %d", n, MaxQuoteChars)
	}
}

func TestBuildPromptLeavesOutWhatWasNeverAnswered(t *testing.T) {
	thread := []wshrpc.SideChatMessage{
		{Id: "m1", Question: "FAILEDQ", Quote: "FAILEDQUOTE", State: wshrpc.SideChatState_Failed, Error: "claude exited"},
		{Id: "m2", Question: "STREAMINGQ", Quote: "STREAMINGQUOTE", Answer: "half an ans", State: wshrpc.SideChatState_Answering},
		{Id: "m3", Question: "QUEUEDQ", Quote: "QUEUEDQUOTE", State: wshrpc.SideChatState_Queued},
		{Id: "m4", Question: "DONEQ", Quote: "DONEQUOTE", Answer: "DONEA", State: wshrpc.SideChatState_Done},
	}
	prompt := BuildPrompt(nil, thread, "p", "q")
	for _, s := range []string{"FAILEDQ", "FAILEDQUOTE", "STREAMINGQ", "half an ans", "QUEUEDQ", "QUEUEDQUOTE"} {
		if strings.Contains(prompt, s) {
			t.Errorf("the prompt holds %q, an exchange that has no final answer:\n%s", s, prompt)
		}
	}
	for _, s := range []string{"DONEQ", "DONEQUOTE", "DONEA"} {
		if !strings.Contains(prompt, s) {
			t.Errorf("the prompt lacks %q, an answered exchange:\n%s", s, prompt)
		}
	}
}

func TestBuildPromptWithoutAPassage(t *testing.T) {
	prompt := BuildPrompt([]string{"TURNONE"}, nil, "  ", "NEWQUESTION")
	if strings.Contains(prompt, "passage at the top") {
		t.Errorf("the question points at a passage that is not there:\n%s", prompt)
	}
	if !strings.HasSuffix(strings.TrimSpace(prompt), "NEWQUESTION") {
		t.Errorf("the prompt does not end on the question:\n%s", prompt)
	}
}

func TestSystemPromptIsEmbedded(t *testing.T) {
	if strings.TrimSpace(SystemPrompt) == "" {
		t.Fatal("SystemPrompt is empty: sidechat-prompt.md is not embedded")
	}
	if strings.TrimSpace(SystemPrompt) != SystemPrompt {
		t.Error("SystemPrompt has whitespace at its ends: it is one command-line argument")
	}
}

// a /btw chat has no passage, so sonnet's prompt must not tell it that one stands first in the message
func TestSystemPromptDoesNotAssumeAPassage(t *testing.T) {
	if strings.Contains(SystemPrompt, "They selected a passage") || strings.Contains(SystemPrompt, "Answer the question about the passage") {
		t.Errorf("the system prompt assumes the person selected a passage:\n%s", SystemPrompt)
	}
	if !strings.Contains(SystemPrompt, "may have selected a passage") {
		t.Errorf("the system prompt does not say a passage is optional:\n%s", SystemPrompt)
	}
}

func TestForkRulesAreEmbedded(t *testing.T) {
	if strings.TrimSpace(ForkRules) == "" || strings.TrimSpace(ForkRules) != ForkRules {
		t.Fatalf("ForkRules = %q, want fork-prompt.md embedded and trimmed", ForkRules)
	}
	// the rules of Claude Code's own /btw that the mod's btwPrompt held: a separate one-off instance, the main agent
	// unaware, an unanswered request is the main agent's, no tools, only what the conversation holds
	for _, want := range []string{"side question", "one-off instance", "never sees", "no answer yet", "no tools", "only from what the conversation already holds"} {
		if !strings.Contains(ForkRules, want) {
			t.Errorf("the fork rules lack %q:\n%s", want, ForkRules)
		}
	}
}

func TestForkPrompt(t *testing.T) {
	earlier := []wshrpc.SideChatMessage{
		{Id: "m1", Question: "EARLIERASKED", Quote: "EARLIERQUOTE", Answer: "EARLIERREPLY", State: wshrpc.SideChatState_Done},
		{Id: "m2", Question: "FAILEDASKED", State: wshrpc.SideChatState_Failed, Error: "x"},
	}
	prompt := ForkPrompt(earlier, "NEWPASSAGE", "NEWQUESTION")
	if !strings.HasPrefix(prompt, "<system-reminder>") {
		t.Errorf("the prompt does not open with the rules in a system-reminder:\n%s", prompt)
	}
	body := prompt[strings.Index(prompt, "</system-reminder>")+len("</system-reminder>"):]
	if !strings.Contains(prompt, "</system-reminder>") || strings.Contains(body, "one-off instance") {
		t.Errorf("the rules are not closed before the text:\n%s", prompt)
	}
	// the rules, the passage, the earlier exchange, the question last
	last := -1
	for _, s := range []string{ForkRules, "NEWPASSAGE", "EARLIERQUOTE", "EARLIERASKED", "EARLIERREPLY", "NEWQUESTION"} {
		i := strings.Index(prompt, s)
		if i <= last {
			t.Fatalf("%q is missing or out of order in the fork's prompt:\n%s", s, prompt)
		}
		last = i
	}
	if !strings.HasSuffix(strings.TrimSpace(prompt), "NEWQUESTION") {
		t.Errorf("the prompt does not end on the question:\n%s", prompt)
	}
	if strings.Contains(prompt, "FAILEDASKED") {
		t.Errorf("the prompt holds an exchange that was never answered:\n%s", prompt)
	}
	if strings.Contains(prompt, "recent turns") {
		t.Errorf("the prompt holds Chat's turns, which the session's fork already reads:\n%s", prompt)
	}
	if want := "<system-reminder>" + ForkRules + "</system-reminder>\n\n" + BuildPrompt(nil, earlier, "NEWPASSAGE", "NEWQUESTION"); prompt != want {
		t.Errorf("ForkPrompt is not the rules and BuildPrompt with no turns:\n%s", prompt)
	}
}

func TestForkPromptWithNothingBeforeTheQuestion(t *testing.T) {
	prompt := ForkPrompt(nil, "", "  just this  ")
	if strings.Contains(prompt, "passage at the top") || strings.Contains(prompt, "<earlier>") {
		t.Errorf("the prompt names a passage or earlier exchanges that are not there:\n%s", prompt)
	}
	if !strings.HasSuffix(prompt, "just this") {
		t.Errorf("the prompt does not end on the trimmed question:\n%s", prompt)
	}
}
