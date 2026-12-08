// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// answerLang is the fence a judge answers the working agent's question card in.
const answerLang = "arc-answer"

// AskSection is what a judge's prompt adds when the reply it judges ends in a question card the working agent waits on:
// the card's questions with their options numbered, and how to answer them in an arc-answer block. The card pre-fills
// the judge's answers and the person submits them, so the judge is told it answers for the person to confirm.
func AskSection(ask *Ask) string {
	if ask == nil || len(ask.Questions) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("The agent's reply ends in a question card it put to the person, still unanswered. " +
		"Your answers are pre-filled on the card and the person confirms them, so answer each question as you would advise the person: " +
		"judge the options on the code and the facts, not on which one the agent recommends.\n\n")
	for qi, q := range ask.Questions {
		fmt.Fprintf(&b, "Q%d", qi+1)
		if h := strings.TrimSpace(q.Header); h != "" {
			fmt.Fprintf(&b, " (%s)", h)
		}
		kind := "pick one"
		if q.MultiSelect {
			kind = "pick any"
		}
		fmt.Fprintf(&b, ": %s [%s]\n", strings.TrimSpace(q.Question), kind)
		for oi, o := range q.Options {
			fmt.Fprintf(&b, "  %d. %s", oi+1, strings.TrimSpace(o.Label))
			if d := strings.TrimSpace(o.Description); d != "" {
				fmt.Fprintf(&b, " — %s", d)
			}
			b.WriteString("\n")
		}
	}
	b.WriteString("\nAfter your arc-judge block, end your reply with an `arc-answer` block, one line per question, " +
		"each with why in one sentence in the person's language:\n\n" +
		"```arc-answer\n" +
		"Q1: 2 — why this option\n" +
		"Q2: other: your own answer — why none of the options fits\n" +
		"Q3: person — why only the person can decide it\n" +
		"```\n\n" +
		"Give several numbers (`Q2: 1, 3 — why`) only for a question marked [pick any]. A question you leave out stays for the person.\n")
	return b.String()
}

// withoutAnswer is a judge's reply as the pair relays it: the last top-level arc-answer fence (the one AskAnswers reads)
// taken out. The answers reach the working agent only through the card, once the person submits them, so the fence is
// arcterm's alone; a reply without one comes back as it is.
func withoutAnswer(raw string) string {
	if !strings.Contains(raw, answerLang) {
		return raw
	}
	lines := splitLines(raw)
	fs := fencesOf(lines)
	for i := len(fs) - 1; i >= 0; i-- {
		if fs[i].lang != answerLang {
			continue
		}
		kept := append(append([]string{}, lines[:fs[i].start]...), lines[fs[i].end+1:]...)
		return strings.Join(trimBlankLines(kept), "\n")
	}
	return raw
}

var (
	answerLineRe = regexp.MustCompile(`(?i)^\s*(?:[-*+]\s+)?q?(\d+)\s*[:.)]\s*(.*?)\s*$`)
	// the why after the answer: an em or en dash, or a spaced hyphen
	answerWhyRe  = regexp.MustCompile(`\s+(?:—|–|-{1,2})\s+`)
	answerNumsRe = regexp.MustCompile(`^\d+(?:\s*,\s*\d+)*$`)
	answerTextRe = regexp.MustCompile(`(?i)^other\s*:\s*(.*)$`)
	answerUserRe = regexp.MustCompile(`(?i)^(?:person|user|you|người dùng|bạn)\b`)
)

// AskAnswers reads a judge's answers to the question card ask from the last top-level arc-answer fence of its reply. A
// line that does not parse, names a question the card does not have, or picks an option it does not offer (or several on
// a question that takes one) is skipped; the last line for a question counts. nil when the reply has no answer to give.
func AskAnswers(raw string, ask *Ask) []wshrpc.PairAskAnswer {
	if ask == nil {
		return nil
	}
	f, found := lastFence(raw, answerLang)
	if !found {
		return nil
	}
	byQ := map[int]wshrpc.PairAskAnswer{}
	for line := range strings.SplitSeq(f.body, "\n") {
		m := answerLineRe.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		qn, err := strconv.Atoi(m[1])
		if err != nil || qn < 1 || qn > len(ask.Questions) {
			continue
		}
		q := ask.Questions[qn-1]
		head, why := m[2], ""
		if loc := answerWhyRe.FindStringIndex(head); loc != nil {
			head, why = strings.TrimSpace(head[:loc[0]]), strings.TrimSpace(head[loc[1]:])
		}
		a := wshrpc.PairAskAnswer{Question: qn - 1, Why: why}
		switch {
		case answerNumsRe.MatchString(head):
			for n := range strings.SplitSeq(head, ",") {
				oi, _ := strconv.Atoi(strings.TrimSpace(n))
				if oi < 1 || oi > len(q.Options) {
					a.Options = nil
					break
				}
				a.Options = append(a.Options, oi-1)
			}
			if len(a.Options) == 0 || (len(a.Options) > 1 && !q.MultiSelect) {
				continue
			}
		case answerTextRe.MatchString(head):
			a.Text = strings.TrimSpace(answerTextRe.FindStringSubmatch(head)[1])
			if a.Text == "" {
				continue
			}
		case answerUserRe.MatchString(head):
			a.Person = true
		default:
			continue
		}
		byQ[a.Question] = a
	}
	if len(byQ) == 0 {
		return nil
	}
	out := make([]wshrpc.PairAskAnswer, 0, len(byQ))
	for qi := range ask.Questions {
		if a, ok := byQ[qi]; ok {
			out = append(out, a)
		}
	}
	return out
}
