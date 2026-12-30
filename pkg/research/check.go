// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The paper check: a fresh, read-only claude session holds a paper against the ledger. This file is the session, the
// prompt and the reading of the answer; checkstore.go runs the checks and keeps them.
package research

import (
	"cmp"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// Tried 2026-12-30 (trial_test.go) on one draft before and after its author narrowed a claim, one session each. sonnet
	// at low effort: 41k tokens, 32 s, 6 sentences reported (none wrongly) before; 122k tokens, 3 min 29 s, 4 (1 wrongly)
	// after, and the narrowed claim did not come back. Until the prompt was reworded it did: 41k and 44k tokens, 31 s and
	// 36 s, 7 sentences (2 wrongly) and 7 (4 wrongly). haiku, on that earlier prompt only, took 70k and 71k tokens and
	// 2 minutes each, reported 11 and 6 sentences, and held some against whole rule passages.
	checkModel  = "sonnet"
	checkEffort = "low"
	// CheckTimeout is how long one check may read.
	CheckTimeout = 10 * time.Minute
)

// What a sentence can be held against (wshrpc.ResearchSentence.AgainstKind).
const (
	againstRule      = "rule"
	againstAllowed   = "allowed"
	againstForbidden = "forbidden"
	againstLimit     = "limit"
	againstPending   = "pending"
)

//go:embed check-prompt.md
var checkPromptTemplate string

// Runner is one check's session: the prompt in, the model's final text out. It stops when ctx ends.
type Runner func(ctx context.Context, cwd, prompt string) (text string, err error)

// runCheckClaude is the production Runner, with chatjudge's options: Read, Grep and Glob only, no settings sources (so no
// hooks or plugins), no slash commands, and no session left in the project's history. "--setting-sources=" is one
// argument: an empty one is lost through cmd on Windows and the next flag would become its value.
func runCheckClaude(ctx context.Context, cwd, prompt string) (string, error) {
	return claudeSession(ctx, checkModel, checkEffort, cwd, prompt)
}

// claudeSession is one check session with a model and effort of its own, for the trial that chooses them.
func claudeSession(ctx context.Context, model, effort, cwd, prompt string) (string, error) {
	opts := consult.CallOpts{
		Model:     model,
		Tools:     []string{"Read", "Grep", "Glob"},
		ExtraArgs: []string{"--setting-sources=", "--no-session-persistence", "--disable-slash-commands"},
	}
	if effort != "" {
		opts.ExtraArgs = append(opts.ExtraArgs, "--effort", effort)
	}
	start := time.Now()
	text, usage, err := consult.RunClaude(ctx, cwd, prompt, opts, nil)
	log.Printf("research: check model=%s effort=%s tokens=%d took=%s", model, effort, usage.TotalTokens,
		time.Since(start).Round(100*time.Millisecond))
	return text, err
}

// checkTarget is one text of an entry that a sentence can break, as the answer names it by id.
type checkTarget struct {
	entry string // the entry whose text it is
	kind  string
	text  string
}

// checkGiven is what one prompt was built from: the entries in it, the texts by id, and the entries left out.
type checkGiven struct {
	entries map[string]bool
	targets map[string]checkTarget
	ids     map[checkTarget]string
	skipped []string
}

// id numbers a text once, so a limit shown on two entries keeps one id.
func (g *checkGiven) id(t checkTarget) string {
	if id, ok := g.ids[t]; ok {
		return id
	}
	id := fmt.Sprintf("t%d", len(g.ids)+1)
	g.ids[t] = id
	g.targets[id] = t
	return id
}

// entryInError says whether anything is wrong with an entry. Such an entry is not held against a paper.
func entryInError(e wshrpc.ResearchExperiment) bool {
	if len(e.Errors) > 0 {
		return true
	}
	for _, q := range e.Questions {
		if len(q.Errors) > 0 {
			return true
		}
	}
	return slices.ContainsFunc(slices.Concat(e.Conclusion, e.Rule, e.Forbidden), func(p wshrpc.ResearchPassage) bool {
		return p.Error != ""
	})
}

// asSigned is a rule passage's text at the signing commit.
func asSigned(p wshrpc.ResearchPassage) string {
	return cmp.Or(p.SignedText, p.Text)
}

// checkPrompt writes the ledger and the paper's plain text into the prompt.
func checkPrompt(ledger *wshrpc.ResearchLedger, paperPath, paperText string) (string, *checkGiven) {
	g := &checkGiven{entries: map[string]bool{}, targets: map[string]checkTarget{}, ids: map[checkTarget]string{}, skipped: []string{}}
	var b strings.Builder
	for _, e := range ledger.Experiments {
		if entryInError(e) {
			g.skipped = append(g.skipped, e.Id)
			continue
		}
		g.entries[e.Id] = true
		// target writes one text that can be broken, after its id.
		target := func(owner, kind, label, text string) {
			fmt.Fprintf(&b, "[%s] %s: %s\n", g.id(checkTarget{owner, kind, text}), label, text)
		}
		fmt.Fprintf(&b, "## Experiment %s: %s\n", e.Id, e.Title)
		for _, q := range e.Questions {
			fmt.Fprintf(&b, "Question: %s\nResult: %s\n", q.Ask, q.Result)
			if q.Numbers != "" {
				fmt.Fprintf(&b, "Numbers: %s\n", q.Numbers)
			}
			if q.Result == "pending" {
				target(e.Id, againstPending, "no result, so nothing may be stated about it", fmt.Sprintf("%q has no result yet", q.Ask))
			}
			if q.Rule != "" {
				target(e.Id, againstRule, "rule", q.Rule)
			}
			if q.Allowed != "" {
				target(e.Id, againstAllowed, "allowed sentence", q.Allowed)
			}
		}
		for _, p := range e.Conclusion {
			fmt.Fprintf(&b, "Conclusion (%s):\n%s\n", p.Where, p.Text)
		}
		for _, l := range e.Limits {
			owner := cmp.Or(l.From, e.Id)
			label := "limit"
			if l.From != "" {
				label = "limit set by experiment " + l.From
			}
			target(owner, againstLimit, label, l.Text)
		}
		for _, p := range e.Rule {
			target(e.Id, againstRule, "the whole rule as signed ("+p.Where+")", asSigned(p))
		}
		for _, p := range e.Forbidden {
			target(e.Id, againstForbidden, "must not be written ("+p.Where+")", p.Text)
		}
		b.WriteByte('\n')
	}
	prompt := strings.NewReplacer(
		"[LEDGER]", strings.TrimSpace(b.String()),
		"[PAPER_PATH]", paperPath,
		"[PAPER]", paperText,
	).Replace(checkPromptTemplate)
	return prompt, g
}

type checkAnswerItem struct {
	Quote   string `json:"quote"`
	Entry   string `json:"entry"`
	Breaks  string `json:"breaks"`
	Missing string `json:"missing"`
}

// parseCheck reads the answer against what was given. An item naming an entry or a text that was not given, or quoting
// what the paper does not hold, is left out and counted.
func parseCheck(reply, paperPath string, paper *Plain, g *checkGiven) (sentences []wshrpc.ResearchSentence, leftOut int, err error) {
	var answer struct {
		Reported []checkAnswerItem `json:"reported"`
		Fine     []checkAnswerItem `json:"fine"`
	}
	if err := council.DecodeReply(reply, "the check's", &answer); err != nil {
		return nil, 0, err
	}
	if answer.Reported == nil {
		return nil, 0, errors.New("the check's reply holds no list of reported sentences")
	}
	sentences = []wshrpc.ResearchSentence{}
	seen := map[string]bool{} // reported keys, and fine ones by entry
	reported := map[string]bool{}
	add := func(item checkAnswerItem, fine bool) {
		match, found := paper.Find(item.Quote)
		entry := strings.TrimSpace(item.Entry)
		s := wshrpc.ResearchSentence{Quote: match.Sentence, Line: match.Line, Fine: fine, RestsOn: entry}
		if !fine {
			target, ok := g.targets[strings.Trim(strings.TrimSpace(item.Breaks), "[]")]
			if !ok {
				leftOut++
				return
			}
			s.Breaks, s.AgainstKind, s.Against = target.entry, target.kind, target.text
			s.Missing = strings.TrimSpace(item.Missing)
		}
		if !found || !g.entries[entry] {
			leftOut++
			return
		}
		s.Key = sentenceKey(paperPath, s.Quote, s.Breaks, s.Against)
		dedup := s.Key
		if fine {
			if reported[s.Quote] {
				return
			}
			dedup += "\x00" + entry
		} else {
			reported[s.Quote] = true
		}
		if !seen[dedup] {
			seen[dedup] = true
			sentences = append(sentences, s)
		}
	}
	for _, item := range answer.Reported {
		add(item, false)
	}
	for _, item := range answer.Fine {
		add(item, true)
	}
	slices.SortStableFunc(sentences, func(a, b wshrpc.ResearchSentence) int { return cmp.Compare(a.Line, b.Line) })
	return sentences, leftOut, nil
}

// sentenceKey names a sentence of a paper together with what it was held against, so an Ignore holds until one changes.
func sentenceKey(paperPath, sentence, breaks, against string) string {
	return checkHash(strings.Join([]string{paperPath, sentence, breaks, against}, "\x00"))[:16]
}

// checkHash is the hash of a text with its line ends folded.
func checkHash(text string) string {
	sum := sha256.Sum256([]byte(strings.ReplaceAll(text, "\r\n", "\n")))
	return hex.EncodeToString(sum[:])
}

// passageHashes is the hash of each passage a check is given, under its Where.
func passageHashes(ledger *wshrpc.ResearchLedger) map[string][]string {
	out := map[string][]string{}
	for _, e := range ledger.Experiments {
		if entryInError(e) {
			continue
		}
		for _, p := range slices.Concat(e.Conclusion, e.Rule, e.Forbidden) {
			out[p.Where] = append(out[p.Where], checkHash(p.Text+"\x00"+p.SignedText))
		}
	}
	for where, hashes := range out {
		slices.Sort(hashes)
		out[where] = slices.Compact(hashes)
	}
	return out
}
