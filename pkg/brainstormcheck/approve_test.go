// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package brainstormcheck

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// approve-cases.json is read by this test and by brainstormmodel.test.ts (describe "approveBlocker"), each against its
// own implementation, so the pane's rule and Arc's refusal cannot drift apart.
func TestApproveBlockerSharedCases(t *testing.T) {
	data, err := os.ReadFile("testdata/approve-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name string          `json:"name"`
		File json.RawMessage `json:"file"`
		Want string          `json:"want"`
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("approve-cases.json holds no cases")
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			got, err := ApproveBlocker(c.File)
			if err != nil {
				t.Fatal(err)
			}
			if got != c.Want {
				t.Errorf("ApproveBlocker = %q, want %q", got, c.Want)
			}
		})
	}
}

// a file the pane cannot read is no design to approve: the error names what is wrong with it, as the pane's own does
func TestApproveBlockerRefusesAFileThePaneCannotParse(t *testing.T) {
	part := `{"id":"a","title":"A","state":"yours","body":""}`
	cases := []struct{ name, file, err string }{
		{"not json", `{"v":1,`, "brainstorm.json is not valid JSON"},
		{"not an object", `[]`, "brainstorm.json is not a JSON object"},
		{"null", `null`, "brainstorm.json is not a JSON object"},
		{"other version", `{"v":2,"title":"T","parts":[]}`, "unsupported brainstorm.json version 2"},
		{"no version", `{"title":"T","parts":[]}`, "unsupported brainstorm.json version"},
		{"no title", `{"v":1,"parts":[]}`, "no title"},
		{"no parts", `{"v":1,"title":"T"}`, "no parts array"},
		{"a part with no id", `{"v":1,"title":"T","parts":[{"state":"yours"}]}`, "parts[0] has no id"},
		{"a part with an empty id", `{"v":1,"title":"T","parts":[{"id":"","state":"yours"}]}`, "parts[0] has no id"},
		{"an unknown state", `{"v":1,"title":"T","parts":[{"id":"a","state":"sure"}]}`, `part "a" has an unknown state "sure"`},
		{"a duplicate id", `{"v":1,"title":"T","parts":[` + part + `,` + part + `]}`, `duplicate part id "a"`},
		{"a question with no number", `{"v":1,"title":"T","parts":[],"question":{"text":"Q"}}`, "question needs a numeric n and a text"},
		{"a question with no text", `{"v":1,"title":"T","parts":[],"question":{"n":1}}`, "question needs a numeric n and a text"},
		{"a check that is no object", `{"v":1,"title":"T","parts":[],"check":[]}`, "check must be an object"},
		{"a kickoff that is no object", `{"v":1,"title":"T","parts":[],"kickoff":"e1"}`, "kickoff must be an object"},
		{"a kickoff that is a list", `{"v":1,"title":"T","parts":[],"kickoff":[]}`, "kickoff must be an object"},
		{"a kickoff with no effort", `{"v":1,"title":"T","parts":[],"kickoff":{"done":"D","landing":"main"}}`, "kickoff has no effort"},
		{"a kickoff with an empty effort", `{"v":1,"title":"T","parts":[],"kickoff":{"effort":"  ","landing":"main"}}`, "kickoff has no effort"},
		{"a kickoff whose effort is no string", `{"v":1,"title":"T","parts":[],"kickoff":{"effort":7}}`, "kickoff has no effort"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := ApproveBlocker([]byte(c.file))
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Fatalf("ApproveBlocker = %q, %v; want an error containing %q", got, err, c.err)
			}
		})
	}
}

// what the pane's parse tolerates, so does this one: a note of any state, an unknown state on a note, a null question
// or check, and an entry of check.yours that is no object
func TestApproveBlockerReadsWhatThePaneReads(t *testing.T) {
	cases := []struct{ name, file, want string }{
		{"a note with an unknown state", `{"v":1,"title":"T","parts":[{"id":"n","kind":"note","state":"sure"}]}`, ""},
		{"a null question and check", `{"v":1,"title":"T","parts":[],"question":null,"check":null}`, ""},
		{"a check entry that is no object is left out", `{"v":1,"title":"T","parts":[],"check":{"yours":["q1",{"q":"q2","a":"yes"}]}}`, ""},
		{"an answer that is no string is no answer", `{"v":1,"title":"T","parts":[],"check":{"yours":[{"q":"q1","a":3}]}}`, "Answer the builder’s 1 question, then review what it changes"},
		{"a part with no title reads by its id", `{"v":1,"title":"T","parts":[{"id":"a","state":"open"}]}`, "“a” still open"},
		{"a working that is no string is not writing", `{"v":1,"title":"T","parts":[],"working":5}`, ""},
		{"a run that is no string is no run", `{"v":1,"title":"T","parts":[],"run":5,"working":"w"}`, "The agent is writing; this opens when it is done"},
		{"a null kickoff is no kickoff", `{"v":1,"title":"T","parts":[],"kickoff":null}`, ""},
		{"a landing that is neither branch nor main is not chosen yet", `{"v":1,"title":"T","parts":[],"kickoff":{"effort":"e1","landing":"both"}}`, "Answer the landing question"},
		{"a landing that is no string is not chosen yet", `{"v":1,"title":"T","parts":[],"kickoff":{"effort":"e1","landing":3}}`, "Answer the landing question"},
		{"the branch landing is a landing", `{"v":1,"title":"T","parts":[],"kickoff":{"effort":"e1","landing":"branch"}}`, ""},
		{"the agent writing comes before the landing", `{"v":1,"title":"T","parts":[],"working":"w","kickoff":{"effort":"e1"}}`, "The agent is writing; this opens when it is done"},
		{"a run settles a kickoff with no landing", `{"v":1,"title":"T","parts":[],"run":"r1","kickoff":{"effort":"e1"}}`, ""},
		{"the landing comes before the builder's questions", `{"v":1,"title":"T","parts":[],"check":{"yours":[{"q":"q1"}]},"kickoff":{"effort":"e1"}}`, "Answer the landing question"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := ApproveBlocker([]byte(c.file))
			if err != nil {
				t.Fatal(err)
			}
			if got != c.want {
				t.Errorf("ApproveBlocker = %q, want %q", got, c.want)
			}
		})
	}
}
