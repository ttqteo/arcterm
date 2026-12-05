// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package brainstormcheck

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// LineApproved is the line a brainstorming agent stops on when its design is approved, and the one `wsh agents send`
// holds back while ApproveBlocker names something.
const LineApproved = "brainstorm: approved"

const (
	approveFileVersion = 1
	approveWritingLine = "The agent is writing; this opens when it is done"
	approveLandingLine = "Answer the landing question"
)

// approveFile is what brainstorm.json holds that the pane's Approve reads.
type approveFile struct {
	run        bool // a run started from this design
	working    bool // the agent is writing
	question   *approveQuestion
	parts      []approvePart
	unanswered int  // the builder's questions with no answer
	kickoff    bool // an initiative's kickoff, which hands off to its conductor instead of starting a run
	landed     bool // the kickoff's landing is branch or main; any other reads as not chosen yet
}

type approveQuestion struct {
	n    string
	part string
}

type approvePart struct {
	id    string
	title string
	state string
	note  bool
	was   bool // a guess that was yours reads as changed
}

// ApproveBlocker is why the pane's Approve is off for a brainstorm.json, said as the pane says it (approveBlocker in
// frontend/app/view/agents/brainstormmodel.ts), or "" when it is on. Both read pkg/brainstormcheck/testdata/
// approve-cases.json, so the two cannot drift. It holds the parts of the rule the file decides: whether a run started,
// the agent writing, a kickoff's landing, the builder's questions, and the decisions that are not yours yet. A run Arc
// is starting or queuing from the design is the pane's own state and is not in the file. A file the pane cannot read is
// an error, with the pane's words for it.
func ApproveBlocker(raw []byte) (string, error) {
	f, err := parseApproveFile(raw)
	if err != nil {
		return "", err
	}
	if f.run {
		return "", nil
	}
	if f.working {
		return approveWritingLine, nil
	}
	if f.kickoff && !f.landed {
		return approveLandingLine, nil
	}
	asked := ""
	if f.question != nil {
		asked = "answer question " + f.question.n
	}
	if f.unanswered > 0 {
		answer := "Answer the builder’s " + plural(f.unanswered, "question, then review what it changes", "questions, then review what they change")
		if asked != "" {
			return answer + ", and " + asked, nil
		}
		return answer, nil
	}
	var changed, guesses int
	var open []approvePart
	for _, p := range decisionParts(f) {
		switch partView(f, p) {
		case "changed":
			changed++
		case "guess":
			guesses++
		}
		if (p.state == "asked" || p.state == "open") && (f.question == nil || p.id != f.question.part) {
			open = append(open, p)
		}
	}
	var items []string
	if changed > 0 {
		items = append(items, "review "+plural(changed, "change", "changes"))
	}
	if guesses > 0 {
		items = append(items, "confirm "+plural(guesses, "guess", "guesses"))
	}
	if asked != "" {
		items = append(items, asked)
	}
	// one open decision is named, since a bare count leaves the user hunting for it
	switch {
	case len(open) == 1:
		items = append(items, "“"+open[0].title+"” still open")
	case len(open) > 1:
		items = append(items, plural(len(open), "decision", "decisions")+" still open")
	}
	if len(items) == 0 {
		return "", nil
	}
	return capitalize(strings.Join(items, ", ")), nil
}

// decisionParts is what the run builds, each of which has to be yours: a note is background and never counts, whatever
// state it carries. The pane lists the builder's part last; the order does not change what ApproveBlocker says.
func decisionParts(f *approveFile) []approvePart {
	var parts []approvePart
	for _, p := range f.parts {
		if !p.note {
			parts = append(parts, p)
		}
	}
	return parts
}

// partView is how a part draws: a guess that was yours reads as changed, an asked part the agent is writing up as
// writing.
func partView(f *approveFile, p approvePart) string {
	if p.state == "guess" {
		if p.was {
			return "changed"
		}
		return "guess"
	}
	if p.state == "asked" && f.working && f.question == nil {
		return "writing"
	}
	return p.state
}

func plural(n int, one, many string) string {
	if n == 1 {
		return fmt.Sprintf("%d %s", n, one)
	}
	return fmt.Sprintf("%d %s", n, many)
}

func capitalize(s string) string {
	r, size := utf8.DecodeRuneInString(s)
	return string(unicode.ToUpper(r)) + s[size:]
}

// parseApproveFile reads brainstorm.json as the pane's parseBrainstorm does, down to what it refuses: a file the pane
// shows an error for is an error here, with the pane's words.
func parseApproveFile(raw []byte) (*approveFile, error) {
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("brainstorm.json is not valid JSON: %w", err)
	}
	j, ok := doc.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("brainstorm.json is not a JSON object")
	}
	if v, _ := j["v"].(float64); v != approveFileVersion {
		return nil, fmt.Errorf("unsupported brainstorm.json version %s; this Arc reads version %d", jsText(j["v"]), approveFileVersion)
	}
	if _, ok := j["title"].(string); !ok {
		return nil, fmt.Errorf("brainstorm.json has no title")
	}
	rawParts, ok := j["parts"].([]any)
	if !ok {
		return nil, fmt.Errorf("brainstorm.json has no parts array")
	}
	f := &approveFile{}
	seen := map[string]bool{}
	for i, rp := range rawParts {
		p, err := parseApprovePart(rp, i)
		if err != nil {
			return nil, err
		}
		if seen[p.id] {
			return nil, fmt.Errorf("duplicate part id %q", p.id)
		}
		seen[p.id] = true
		f.parts = append(f.parts, p)
	}
	_, f.run = j["run"].(string)
	_, f.working = j["working"].(string)
	var err error
	if f.question, err = parseApproveQuestion(j["question"]); err != nil {
		return nil, err
	}
	if f.unanswered, err = unansweredBuilderQuestions(j["check"]); err != nil {
		return nil, err
	}
	if f.kickoff, f.landed, err = parseApproveKickoff(j["kickoff"]); err != nil {
		return nil, err
	}
	return f, nil
}

// parseApproveKickoff reads the top-level kickoff record as the pane's parseKickoff does: none is none, anything but an
// object is refused, and without an effort there is no initiative to hand off to. A landing that is not "branch" or
// "main" reads as not chosen yet.
func parseApproveKickoff(raw any) (kickoff, landed bool, err error) {
	if raw == nil {
		return false, false, nil
	}
	rec, ok := raw.(map[string]any)
	if !ok {
		return false, false, fmt.Errorf("kickoff must be an object")
	}
	if effort, _ := rec["effort"].(string); strings.TrimSpace(effort) == "" {
		return false, false, fmt.Errorf("kickoff has no effort")
	}
	landing, _ := rec["landing"].(string)
	return true, landing == "branch" || landing == "main", nil
}

// jsText is a JSON value as the pane's error words print it: a missing one is "undefined".
func jsText(v any) string {
	if v == nil {
		return "undefined"
	}
	return fmt.Sprint(v)
}

func parseApprovePart(raw any, i int) (approvePart, error) {
	rec, _ := raw.(map[string]any)
	id, _ := rec["id"].(string)
	if rec == nil || id == "" {
		return approvePart{}, fmt.Errorf("parts[%d] has no id", i)
	}
	p := approvePart{id: id, title: id}
	p.note = rec["kind"] == "note"
	state, _ := rec["state"].(string)
	known := state == "yours" || state == "guess" || state == "asked" || state == "open"
	if !p.note && !known {
		return approvePart{}, fmt.Errorf("part %q has an unknown state \"%s\"", id, jsText(rec["state"]))
	}
	if known {
		p.state = state
	} else {
		p.state = "yours"
	}
	if title, ok := rec["title"].(string); ok {
		p.title = title
	}
	_, p.was = rec["was"].(string)
	return p, nil
}

func parseApproveQuestion(raw any) (*approveQuestion, error) {
	if raw == nil {
		return nil, nil
	}
	rec, _ := raw.(map[string]any)
	n, nOk := rec["n"].(float64)
	_, textOk := rec["text"].(string)
	if rec == nil || !nOk || !textOk {
		return nil, fmt.Errorf("question needs a numeric n and a text")
	}
	part, _ := rec["part"].(string)
	return &approveQuestion{n: strconv.FormatFloat(n, 'f', -1, 64), part: part}, nil
}

// unansweredBuilderQuestions counts the builder check's questions with no answer; an entry that is no object is no
// question.
func unansweredBuilderQuestions(raw any) (int, error) {
	if raw == nil {
		return 0, nil
	}
	check, ok := raw.(map[string]any)
	if !ok {
		return 0, fmt.Errorf("check must be an object")
	}
	yours, _ := check["yours"].([]any)
	unanswered := 0
	for _, y := range yours {
		rec, ok := y.(map[string]any)
		if !ok {
			continue
		}
		if _, answered := rec["a"].(string); !answered {
			unanswered++
		}
	}
	return unanswered, nil
}
