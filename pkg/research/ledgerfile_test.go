// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestLedgerFileParse(t *testing.T) {
	doc, perr := parseLedger([]byte(`
experiments:
  - id: 12.40
    title: One
    extra: ignored
    read_on: 2026-12-26
    signed: 1234567
    questions:
      - { ask: Q, result: met, numbers: 79, other: x }
    limits:
      - a plain limit
      - { text: for both, applies_to: [12.30] }
    conclusion: { commit: 4f1c2a9be }
    rule:
      - { file: a.md, section: 12.10, part: 1 }
      - { file: a.md, quote: words }
    forbidden: { file: b.md }
  - id: "12.41"
    title: [wrong]
    questions: { ask: not a list }
  - just a string
  - id: x
    title: T
    questions: [{ ask: Q, result: maybe }, { result: pending }]
    conclusion: { section: "1" }
    rule: { file: a.md, part: "1" }
    forbidden: { commit: abc, file: a.md }
papers: [p.html]
registers: [{ file: a.md, heading: '^### (\d+)', ignore: [12.9, 12.10] }]
watch: { keywords: [] }
`))
	if perr != nil {
		t.Fatal(perr)
	}
	if len(doc.entries) != 4 || !reflect.DeepEqual(doc.papers, []string{"p.html"}) {
		t.Fatalf("doc = %+v", doc)
	}
	first := doc.entries[0]
	want := ledgerEntry{
		ID: "12.40", Title: "One", Signed: "1234567", HasSigned: true, ReadOn: "2026-12-26",
		Questions:  []ledgerQuestion{{Ask: "Q", Result: "met", Numbers: "79"}},
		Limits:     []ledgerLimit{{Text: "a plain limit"}, {Text: "for both", AppliesTo: []string{"12.30"}}},
		Conclusion: []ledgerPointer{{Commit: "4f1c2a9be"}},
		Rule:       []ledgerPointer{{File: "a.md", Section: "12.10", Part: "1"}, {File: "a.md", Quote: "words"}},
		Forbidden:  []ledgerPointer{{File: "b.md"}},
	}
	if !reflect.DeepEqual(first, want) {
		t.Errorf("entry 1:\n got %+v\nwant %+v", first, want)
	}
	if !reflect.DeepEqual(doc.registers, []ledgerRegister{{File: "a.md", Heading: `^### (\d+)`, Ignore: []string{"12.9", "12.10"}}}) {
		t.Errorf("registers = %+v", doc.registers)
	}
	// a wrong type is that entry's error, and what did read is kept
	second := doc.entries[1]
	if second.ID != "12.41" || len(second.Errors) == 0 || !strings.Contains(strings.Join(second.Errors, " "), "line ") {
		t.Errorf("entry 2 = %+v", second)
	}
	if len(doc.entries[2].Errors) == 0 {
		t.Errorf("entry 3 = %+v", doc.entries[2])
	}
	last := doc.entries[3]
	if len(last.Questions) != 2 || last.Questions[0].Result != "" || len(last.Questions[0].Errors) != 1 || len(last.Questions[1].Errors) != 1 {
		t.Errorf("questions = %+v", last.Questions)
	}
	// each of the three pointers is refused
	if len(last.Conclusion)+len(last.Rule)+len(last.Forbidden) != 0 || len(last.Errors) < 3 {
		t.Errorf("entry 4 = %+v", last)
	}
}

// namesNoLine: the line is the caller's to say, from the number beside the message.
func namesNoLine(msg string) bool {
	return msg != "" && !strings.HasPrefix(msg, "line ") && !strings.Contains(msg, "yaml: ")
}

func TestLedgerFileMalformed(t *testing.T) {
	// ten good entries, so the mistake is well below the start of the block that encloses it
	var good strings.Builder
	good.WriteString("experiments:\n")
	for i := range 10 {
		fmt.Fprintf(&good, "  - id: e%d\n    title: T\n    questions: [{ ask: q, result: pending }]\n", i)
	}
	const mistake = 33 // the second line after the 31 good ones
	for name, bad := range map[string]string{
		"a title one space short":    "  - id: bad\n   title: T\n",
		"text after a quoted string": "  - id: bad\n    title: \"T\" more\n",
		"an unclosed brace":          "  - id: bad\n    questions: [{ ask: q, result: pending ]\n",
		"a tab indent":               "  - id: bad\n\ttitle: T\n",
	} {
		_, perr := parseLedger([]byte(good.String() + bad + "  - id: after\n    title: T\npapers: []\n"))
		if perr == nil || perr.line != mistake || !namesNoLine(perr.msg) {
			t.Errorf("%s: %+v, want line %d", name, perr, mistake)
		}
	}
	// a type error
	_, perr := parseLedger([]byte("experiments:\n  id: a\n"))
	if perr == nil || perr.line != 2 || !namesNoLine(perr.msg) {
		t.Fatalf("experiments not a list: %+v", perr)
	}
	_, perr = parseLedger([]byte("- a\n- b\n"))
	if perr == nil || perr.line != 1 || !namesNoLine(perr.msg) {
		t.Fatalf("a list at the top: %+v", perr)
	}
	for _, src := range []string{"", "# only a comment\n", "experiments:\n"} {
		doc, perr := parseLedger([]byte(src))
		if perr != nil || len(doc.entries) != 0 {
			t.Errorf("%q: %+v, %v", src, doc, perr)
		}
	}
}

func TestLedgerFileRepeatedKey(t *testing.T) {
	_, perr := parseLedger([]byte("experiments:\n  - id: a\npapers: []\nexperiments:\n  - id: b\n"))
	if perr == nil || perr.line != 4 || !strings.Contains(perr.msg, "experiments") || !namesNoLine(perr.msg) {
		t.Fatalf("perr = %+v", perr)
	}
}

// A key written twice is that entry's error alone: the first one stands, and the rest of the entry reads.
func TestLedgerFileRepeatedKeyInAnEntry(t *testing.T) {
	doc, perr := parseLedger([]byte(`
experiments:
  - id: a
    title: A
    questions:
      - ask: q
        result: met
        result: not_met
    conclusion: { file: a.md, file: b.md }
    limits:
      - { text: first, text: second }
`))
	if perr != nil {
		t.Fatal(perr)
	}
	e := doc.entries[0]
	if e.ID != "a" || e.Title != "A" {
		t.Fatalf("entry = %+v", e)
	}
	q := e.Questions[0]
	if q.Result != "met" || !reflect.DeepEqual(q.Errors, []string{`line 8: "result" is written twice`}) {
		t.Errorf("question = %+v", q)
	}
	want := []string{`line 11: "text" is written twice`, `conclusion, line 9: "file" is written twice`}
	if !reflect.DeepEqual(e.Errors, want) || !reflect.DeepEqual(e.Limits, []ledgerLimit{{Text: "first"}}) ||
		!reflect.DeepEqual(e.Conclusion, []ledgerPointer{{File: "a.md"}}) {
		t.Errorf("entry: errors %q, limits %+v, conclusion %+v", e.Errors, e.Limits, e.Conclusion)
	}
}
