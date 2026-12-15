// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	_ "embed"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

//go:embed sidechat-prompt.md
var systemPromptFile string

//go:embed fork-prompt.md
var forkRulesFile string

// SystemPrompt is sonnet's system prompt (sidechat-prompt.md, without the file's trailing newline: it is one
// command-line argument): it answers from what it is given and nothing else (about the passage, when the person selected
// one), proposes no edits, answers in the question's language, stays short for a 300px pane, reads the "person:",
// "agent:" and "ran:" labels of the turns, and says so when what it was given does not show enough.
var SystemPrompt = strings.TrimSpace(systemPromptFile)

// ForkRules are the rules a session's fork is told (fork-prompt.md): Claude Code's own /btw rules (one answer from the
// conversation, no tools, the main work goes on unaware), adapted to a side chat whose text may open with a passage and
// hold earlier exchanges. They moved here from the arc mod's btwPrompt, so the mod's fork and the resumed fork of a
// sleeping agent's session file share one copy.
var ForkRules = strings.TrimSpace(forkRulesFile)

// ForkPrompt is the whole text a session's fork answers, which the mod forks verbatim: the rules in a system-reminder
// (the fork copies the turn still running too, whose request has no answer yet: told nothing, it would answer that
// request as well), then BuildPrompt with no turns (the fork reads the whole session already): the passage, this chat's
// earlier answered exchanges, and the question last.
func ForkPrompt(earlier []wshrpc.SideChatMessage, quote, question string) string {
	return "<system-reminder>" + ForkRules + "</system-reminder>\n\n" + BuildPrompt(nil, earlier, quote, question)
}

// CapTurns is the agent's turns that are sent: the last MaxTurns, then whole lines dropped from the front until the
// lines joined with newlines are within MaxTurnChars characters (runes, not bytes). A line is never kept in part,
// except the one left when it alone is past the cap (the frontend does not cap one line, and a long agent message
// would otherwise empty the conversation): that one is cut at its tail, which keeps its "agent: " label, with an
// ellipsis. The input is not changed; the result is never nil.
func CapTurns(turns []string) []string {
	if len(turns) > MaxTurns {
		turns = turns[len(turns)-MaxTurns:]
	}
	out := append([]string{}, turns...)
	total := max(len(out)-1, 0) // the newlines between the lines
	for _, t := range out {
		total += utf8.RuneCountInString(t)
	}
	for len(out) > 1 && total > MaxTurnChars {
		total -= utf8.RuneCountInString(out[0]) + 1
		out = out[1:]
	}
	if len(out) == 1 {
		out[0] = cutTail(out[0], MaxTurnChars)
	}
	return out
}

// CapQuote is the passage that is sent and kept: the head of it when it is past MaxQuoteChars, MaxQuoteChars
// characters in all with an ellipsis at the end, and the passage as it is when it is not. The cut of a cut passage is
// itself, so a passage the thread already stores can be cut again.
func CapQuote(quote string) string {
	return cutTail(quote, MaxQuoteChars)
}

// cutTail is s cut to max characters, the last of them an ellipsis, when it is longer; s when it is not.
func cutTail(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max-1]) + "…"
}

// BuildPrompt is the call's message, in this order: the passage the person selected (it stands at the head), the
// agent's recent turns capped by CapTurns, every earlier exchange of the thread with its own passage and its answer in
// thread order, and the new question last with a line that ties it to the passage at the top. thread is the messages
// before the new question; one that was never answered (queued, answering or failed) is left out, passage and all, as
// the model never gave an answer to put beside it. A blank passage leaves its section and the tie line out, and a
// section with nothing in it is not written.
func BuildPrompt(turns []string, thread []wshrpc.SideChatMessage, quote, question string) string {
	var b strings.Builder
	quote = strings.TrimSpace(quote)
	if quote != "" {
		b.WriteString("The passage the person selected in the agent's chat. Their question is about it:\n\n")
		fmt.Fprintf(&b, "<passage>\n%s\n</passage>\n\n", CapQuote(quote))
	}
	if capped := CapTurns(turns); len(capped) > 0 {
		b.WriteString("The agent's recent turns, oldest first. Each line starts with who spoke: person, agent, or ran (a tool the agent ran, as a one-line summary):\n\n")
		fmt.Fprintf(&b, "<conversation>\n%s\n</conversation>\n\n", strings.Join(capped, "\n"))
	}
	var earlier []string
	for _, m := range thread {
		if !answered(m) {
			continue
		}
		var ex strings.Builder
		if q := strings.TrimSpace(m.Quote); q != "" {
			fmt.Fprintf(&ex, "Passage: %s\n", q)
		}
		fmt.Fprintf(&ex, "Question: %s\nAnswer: %s", strings.TrimSpace(m.Question), strings.TrimSpace(m.Answer))
		earlier = append(earlier, ex.String())
	}
	if len(earlier) > 0 {
		b.WriteString("Earlier in this side chat, oldest first:\n\n")
		fmt.Fprintf(&b, "<earlier>\n%s\n</earlier>\n\n", strings.Join(earlier, "\n\n"))
	}
	if quote != "" {
		b.WriteString("The person's question, about the passage at the top:\n\n")
	} else {
		b.WriteString("The person's question:\n\n")
	}
	b.WriteString(strings.TrimSpace(question))
	return b.String()
}

// answered reports whether an earlier message has an answer to show the model: one still queued, answering or failed
// has none worth keeping (a failed one has its answer cleared).
func answered(m wshrpc.SideChatMessage) bool {
	switch m.State {
	case wshrpc.SideChatState_Queued, wshrpc.SideChatState_Answering, wshrpc.SideChatState_Failed:
		return false
	}
	return strings.TrimSpace(m.Answer) != ""
}
