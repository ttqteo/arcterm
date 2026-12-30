// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The ledger file's YAML, as written. Nothing here follows a pointer (ledger.go).
package research

import (
	"bytes"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

type ledgerDoc struct {
	entries   []ledgerEntry
	papers    []string
	registers []ledgerRegister
}

type ledgerEntry struct {
	ID, Title, Signed, ReadOn, Results, Labels string
	Questions                                  []ledgerQuestion
	Limits                                     []ledgerLimit
	Conclusion, Rule, Forbidden                []ledgerPointer
	HasSigned                                  bool     // the file has `signed`, whether or not it reads as a hash
	BadRule                                    bool     // a `rule` pointer could not be read, so the rule is not all there
	Errors                                     []string // what is wrong with the entry as written
}

type ledgerQuestion struct {
	Ask, Result, Numbers, Rule, Allowed string
	Errors                              []string
}

type ledgerLimit struct {
	Text      string
	AppliesTo []string
}

// ledgerPointer says where a passage is written: a commit's message, or a place in a file.
type ledgerPointer struct {
	Commit, File, Section, Part, Quote string
}

type ledgerRegister struct {
	File    string   `yaml:"file"`
	Heading string   `yaml:"heading"`
	Ignore  []string `yaml:"ignore"`
}

// ledgerParseError is a file that cannot be read at all; line is 0 when unknown, and msg does not repeat it.
type ledgerParseError struct {
	msg  string
	line int
}

func (e *ledgerParseError) Error() string {
	return e.msg
}

// newLedgerParseError strips what yaml.v3 puts before the reason: its name, and the line that `line` already holds.
func newLedgerParseError(msg string, line int) *ledgerParseError {
	msg = strings.TrimPrefix(msg, "yaml: ")
	if line > 0 {
		msg = ledgerYamlPrefixRe.ReplaceAllLiteralString(msg, "")
	}
	return &ledgerParseError{msg: msg, line: line}
}

var ledgerResults = []string{"pending", "met", "not_met", "described"}

var ledgerYamlLineRe = regexp.MustCompile(`line (\d+)`)
var ledgerYamlPrefixRe = regexp.MustCompile(`^line \d+: `)

const ledgerPointerForms = "a pointer is { commit }, { file }, { file, section }, { file, section, part } or { file, quote }"

// ledgerErrors are the lines of a decode error. yaml.v3 decodes what it can and reports the rest.
func ledgerErrors(err error) []string {
	var te *yaml.TypeError
	switch {
	case err == nil:
		return nil
	case errors.As(err, &te):
		return te.Errors
	}
	return []string{err.Error()}
}

func ledgerFileError(err error) *ledgerParseError {
	msg := ledgerErrors(err)[0]
	line := 0
	if m := ledgerYamlLineRe.FindStringSubmatch(msg); m != nil {
		line, _ = strconv.Atoi(m[1])
	}
	return newLedgerParseError(msg, line)
}

// ledgerSyntaxError is a file that is not YAML. A yaml.v3 parser error names the line its enclosing block starts on, so
// the mistake's line is the last one of the shortest run of lines that fails the same way.
func ledgerSyntaxError(src []byte, err error) *ledgerParseError {
	msg := err.Error()
	lines := bytes.SplitAfter(src, []byte("\n"))
	line := 1 + sort.Search(len(lines), func(i int) bool {
		var node yaml.Node
		prefixErr := yaml.Unmarshal(bytes.Join(lines[:i+1], nil), &node)
		return prefixErr != nil && prefixErr.Error() == msg
	})
	// the line yaml.v3 wrote is dropped with its prefix: it is not the mistake's
	return newLedgerParseError(msg, line)
}

// dropRepeatedKeys keeps the first of a key written twice in a mapping and answers a line for each other one: yaml.v3
// decodes nothing of a mapping that has one. Every mapping an entry decodes goes through here first.
func dropRepeatedKeys(node *yaml.Node) []string {
	if node.Kind != yaml.MappingNode {
		return nil
	}
	var errs []string
	var kept []*yaml.Node
	seen := map[string]bool{}
	for i := 0; i+1 < len(node.Content); i += 2 {
		key := node.Content[i]
		if key.Kind == yaml.ScalarNode {
			if seen[key.Value] {
				errs = append(errs, fmt.Sprintf("line %d: %q is written twice", key.Line, key.Value))
				continue
			}
			seen[key.Value] = true
		}
		kept = append(kept, key, node.Content[i+1])
	}
	node.Content = kept
	return errs
}

// parseLedger reads the file. Entries are decoded one at a time, so a mistake in one is that entry's alone.
func parseLedger(src []byte) (*ledgerDoc, *ledgerParseError) {
	var node yaml.Node
	if err := yaml.Unmarshal(src, &node); err != nil {
		return nil, ledgerSyntaxError(src, err)
	}
	doc := &ledgerDoc{}
	if len(node.Content) == 0 || node.Content[0].Tag == "!!null" {
		return doc, nil
	}
	top := node.Content[0]
	if top.Kind != yaml.MappingNode {
		return nil, newLedgerParseError("the file is a mapping with `experiments`, `papers` and `registers`", top.Line)
	}
	var entries []yaml.Node
	seen := map[string]bool{}
	for i := 0; i+1 < len(top.Content); i += 2 {
		key := top.Content[i]
		if seen[key.Value] {
			return nil, newLedgerParseError(fmt.Sprintf("%q is written twice", key.Value), key.Line)
		}
		seen[key.Value] = true
		var into any
		switch key.Value {
		case "experiments":
			into = &entries
		case "papers":
			into = &doc.papers
		case "registers":
			into = &doc.registers
		default:
			continue
		}
		if err := top.Content[i+1].Decode(into); err != nil {
			return nil, ledgerFileError(err)
		}
	}
	for i := range entries {
		doc.entries = append(doc.entries, parseLedgerEntry(&entries[i]))
	}
	return doc, nil
}

func parseLedgerEntry(node *yaml.Node) ledgerEntry {
	var e ledgerEntry
	if node.Kind != yaml.MappingNode {
		e.Errors = []string{fmt.Sprintf("line %d: an entry is a mapping with `id`, `title` and `questions`", node.Line)}
		return e
	}
	var raw struct {
		ID         string      `yaml:"id"`
		Title      string      `yaml:"title"`
		Signed     yaml.Node   `yaml:"signed"`
		ReadOn     string      `yaml:"read_on"`
		Results    string      `yaml:"results"`
		Labels     string      `yaml:"labels"`
		Questions  []yaml.Node `yaml:"questions"`
		Limits     []yaml.Node `yaml:"limits"`
		Conclusion yaml.Node   `yaml:"conclusion"`
		Rule       yaml.Node   `yaml:"rule"`
		Forbidden  yaml.Node   `yaml:"forbidden"`
	}
	e.Errors = dropRepeatedKeys(node)
	e.Errors = append(e.Errors, ledgerErrors(node.Decode(&raw))...)
	e.ID, e.Title, e.ReadOn = raw.ID, raw.Title, raw.ReadOn
	// one that is not a string leaves Signed empty, which ruleCheck reports
	e.HasSigned = raw.Signed.Kind != 0
	if raw.Signed.Kind == yaml.ScalarNode && raw.Signed.Tag != "!!null" {
		e.Signed = raw.Signed.Value
	}
	e.Results, e.Labels = raw.Results, raw.Labels
	for i := range raw.Questions {
		e.Questions = append(e.Questions, parseLedgerQuestion(&raw.Questions[i]))
	}
	for i := range raw.Limits {
		e.addLimit(&raw.Limits[i])
	}
	e.Conclusion, _ = e.pointers("conclusion", &raw.Conclusion)
	var ok bool
	e.Rule, ok = e.pointers("rule", &raw.Rule)
	e.BadRule = !ok
	e.Forbidden, _ = e.pointers("forbidden", &raw.Forbidden)
	return e
}

func parseLedgerQuestion(node *yaml.Node) ledgerQuestion {
	var raw struct {
		Ask     string `yaml:"ask"`
		Result  string `yaml:"result"`
		Numbers string `yaml:"numbers"`
		Rule    string `yaml:"rule"`
		Allowed string `yaml:"allowed"`
	}
	errs := dropRepeatedKeys(node)
	errs = append(errs, ledgerErrors(node.Decode(&raw))...)
	q := ledgerQuestion{Ask: raw.Ask, Result: raw.Result, Numbers: raw.Numbers, Rule: raw.Rule, Allowed: raw.Allowed, Errors: errs}
	if q.Ask == "" {
		q.Errors = append(q.Errors, fmt.Sprintf("line %d: the question has no `ask`", node.Line))
	}
	if !slices.Contains(ledgerResults, q.Result) {
		q.Errors = append(q.Errors, fmt.Sprintf("line %d: result %q is not pending, met, not_met or described", node.Line, q.Result))
		q.Result = ""
	}
	return q
}

func (e *ledgerEntry) addLimit(node *yaml.Node) {
	var raw struct {
		Text      string   `yaml:"text"`
		AppliesTo []string `yaml:"applies_to"`
	}
	e.Errors = append(e.Errors, dropRepeatedKeys(node)...)
	var err error
	if node.Kind == yaml.ScalarNode {
		err = node.Decode(&raw.Text)
	} else {
		err = node.Decode(&raw)
	}
	e.Errors = append(e.Errors, ledgerErrors(err)...)
	if raw.Text == "" {
		e.Errors = append(e.Errors, fmt.Sprintf("line %d: the limit has no text", node.Line))
		return
	}
	e.Limits = append(e.Limits, ledgerLimit{Text: raw.Text, AppliesTo: raw.AppliesTo})
}

// pointers reads a field that takes one pointer or a list. false: one of them could not be read, and is left out.
func (e *ledgerEntry) pointers(field string, node *yaml.Node) ([]ledgerPointer, bool) {
	if node.Kind == 0 || node.Tag == "!!null" {
		return nil, true
	}
	nodes := []*yaml.Node{node}
	if node.Kind == yaml.SequenceNode {
		nodes = node.Content
	}
	var out []ledgerPointer
	all := true
	for _, n := range nodes {
		var p ledgerPointer
		var errs []string
		if n.Kind == yaml.MappingNode {
			var raw struct {
				Commit  string `yaml:"commit"`
				File    string `yaml:"file"`
				Section string `yaml:"section"`
				Part    string `yaml:"part"`
				Quote   string `yaml:"quote"`
			}
			// the first of a repeated key still makes a pointer, so this is the entry's error and not a refusal
			for _, msg := range dropRepeatedKeys(n) {
				e.Errors = append(e.Errors, field+", "+msg)
			}
			errs = ledgerErrors(n.Decode(&raw))
			p = ledgerPointer{Commit: raw.Commit, File: raw.File, Section: raw.Section, Part: raw.Part, Quote: raw.Quote}
		}
		if len(errs) == 0 && !p.wellFormed() {
			errs = []string{ledgerPointerForms}
		}
		if len(errs) > 0 {
			all = false
			for _, msg := range errs {
				e.Errors = append(e.Errors, fmt.Sprintf("%s, line %d: %s", field, n.Line, msg))
			}
			continue
		}
		out = append(out, p)
	}
	return out, all
}

func (p ledgerPointer) wellFormed() bool {
	if p.Commit != "" {
		return p == ledgerPointer{Commit: p.Commit}
	}
	return p.File != "" && (p.Part == "" || p.Section != "") && (p.Quote == "" || p.Section == "")
}
