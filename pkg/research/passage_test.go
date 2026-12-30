// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"strings"
	"testing"
)

const passageDoc = "# Study\n" + // 1
	"\n" +
	"```\n" +
	"### 12.41 in a fence\n" +
	"```\n" +
	"### 12.410 Another\n" + // 6
	"no\n" +
	"### 12.41 Second model\n" + // 8
	"\n" +
	"> Signed.\n" +
	"\n" +
	"**1. Question.** one\n" + // 12
	"more of one\n" +
	"\n" +
	"| a | b |\n" +
	"|---|---|\n" +
	"\n" +
	"**2. Cases.** two\n" + // 18
	"~~~\n" +
	"**22. fenced**\n" +
	"# not a heading\n" +
	"~~~\n" +
	"still two\n" + // 23
	"\n" +
	"#### 22. Result\n" + // 25
	"the result\n" +
	"\n" +
	"### 12.4 Signature\n" + // 28
	"four\n" +
	"#### Sub\n" +
	"deeper\n" +
	"\n" +
	"## Next part\n" // 33

func TestPassageFind(t *testing.T) {
	cases := []struct {
		name      string
		p         ledgerPointer
		text      string
		line, end int
	}{
		{"section up to the next heading of its level, fences skipped", ledgerPointer{Section: "12.41"},
			"### 12.41 Second model\n\n> Signed.\n\n**1. Question.** one\nmore of one\n\n| a | b |\n|---|---|\n\n**2. Cases.** two\n~~~\n**22. fenced**\n# not a heading\n~~~\nstill two\n\n#### 22. Result\nthe result", 8, 26},
		{"12.4 is not 12.41, and keeps its sub-headings", ledgerPointer{Section: "12.4"},
			"### 12.4 Signature\nfour\n#### Sub\ndeeper", 28, 31},
		{"a bold numbered part", ledgerPointer{Section: "12.41", Part: "1"},
			"**1. Question.** one\nmore of one\n\n| a | b |\n|---|---|", 12, 16},
		{"a part runs over a fence", ledgerPointer{Section: "12.41", Part: "2"},
			"**2. Cases.** two\n~~~\n**22. fenced**\n# not a heading\n~~~\nstill two", 18, 23},
		{"a sub-heading part", ledgerPointer{Section: "12.41", Part: "22"}, "#### 22. Result\nthe result", 25, 26},
		{"the paragraph that holds the words", ledgerPointer{Quote: "more of one"},
			"**1. Question.** one\nmore of one", 12, 13},
		{"the words without their marks", ledgerPointer{Quote: "Cases. two"},
			"**2. Cases.** two\n~~~\n**22. fenced**\n# not a heading\n~~~\nstill two", 18, 23},
		{"the whole file", ledgerPointer{}, strings.TrimRight(passageDoc, "\n"), 1, 33},
	}
	for _, c := range cases {
		c.p.File = "study.md"
		// the same answer with Windows line ends
		for _, src := range []string{passageDoc, strings.ReplaceAll(passageDoc, "\n", "\r\n")} {
			got, err := passageFind(src, c.p)
			if err != nil {
				t.Errorf("%s: %v", c.name, err)
				continue
			}
			if want := (passageSpan{text: c.text, line: c.line, end: c.end}); got != want {
				t.Errorf("%s:\n got %+v\nwant %+v", c.name, got, want)
			}
		}
	}
}

func TestPassageNotFoundOrTwice(t *testing.T) {
	twice := "### 12.41 A\n**1. x** same words\n\n**1. y** same words\n### 12.41 B\n"
	cases := []struct {
		name string
		src  string
		p    ledgerPointer
		want string
	}{
		{"no section", passageDoc, ledgerPointer{Section: "12.9"}, `no heading starts with "12.9"`},
		{"two sections", twice, ledgerPointer{Section: "12.41"}, "2 headings"},
		{"no part", passageDoc, ledgerPointer{Section: "12.41", Part: "7"}, `no part 7`},
		{"two parts", "## 1 A\n**1. x**\n\n**1. y**\n", ledgerPointer{Section: "1", Part: "1"}, "2 places"},
		{"no quote", passageDoc, ledgerPointer{Quote: "absent words"}, "no paragraph holds"},
		{"two quotes", twice, ledgerPointer{Quote: "same words"}, "2 paragraphs"},
		{"a long whole file", strings.Repeat("a line of text\n", 3000), ledgerPointer{}, "name a section"},
	}
	for _, c := range cases {
		c.p.File = "study.md"
		_, err := passageFind(c.src, c.p)
		if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), "study.md") {
			t.Errorf("%s: err = %v, want one naming study.md and %q", c.name, err, c.want)
		}
	}
}

func TestPassageHTMLAndTex(t *testing.T) {
	html := "<html><body>\n<p>One &amp; two.</p><p>The set solves 52&#8239;cases\nand more.</p>\n</body></html>\n"
	got, err := passageFind(html, ledgerPointer{File: "a.html", Quote: "52 cases"})
	if err != nil || got != (passageSpan{text: "The set solves 52 cases and more.", line: 2, end: 3}) {
		t.Errorf("html: %+v, %v", got, err)
	}
	tex := "\\section{Results}\nWe solve \\emph{52} cases.\nMore.\n\nOther.\n"
	got, err = passageFind(tex, ledgerPointer{File: "a.tex", Quote: "solve 52 cases"})
	if err != nil || got != (passageSpan{text: "\\section{Results}\nWe solve \\emph{52} cases.\nMore.", line: 1, end: 3}) {
		t.Errorf("tex: %+v, %v", got, err)
	}
}

func TestPassageWhere(t *testing.T) {
	cases := map[string]ledgerPointer{
		"commit 4f1c2a9be":                     {Commit: "4f1c2a9be"},
		"PREREG.md 12.41, part 22":             {File: "study/PREREG.md", Section: "12.41", Part: "22"},
		"PREREG.md 12.41":                      {File: "PREREG.md", Section: "12.41"},
		`main.tex, the paragraph with "a b c"`: {File: "paper/main.tex", Quote: "a b c"},
		"notes.md":                             {File: "notes.md"},
	}
	for want, p := range cases {
		if got := passageWhere(p); got != want {
			t.Errorf("passageWhere(%+v) = %q, want %q", p, got, want)
		}
	}
}

// What a LaTeX command with a layout argument says is its text alone, so a table cell reads clean.
func TestPassageTexArguments(t *testing.T) {
	cases := map[string]string{
		"\\begin{tabular}{ll}\n\\multicolumn{2}{c}{Set of four} \\\\\n\\multirow{2}{*}{D} & x\n\\end{tabular}": "Set of four\nD\nx",
		"a\n\\cmidrule(lr){2-3}\nb":      "a b",
		"the word\\footnote{See x.} on.": "the word See x. on.",
	}
	for src, want := range cases {
		if got := StripMarkup(KindTex, src).Text(); got != want {
			t.Errorf("%q: got %q, want %q", src, got, want)
		}
	}
}

// A fence closes only on its own mark, at least as long, with nothing after it.
func TestPassageFences(t *testing.T) {
	cases := map[string]string{
		"a longer fence holds a shorter one":   "````\n```bash\n# comment\n```\n````\n",
		"a fence with info does not close":     "```\n```bash\n# comment\n```\n",
		"the other mark does not close":        "~~~\n```\n# comment\n~~~\n",
		"a fence opened after a list marker":   "- ```bash\n  # comment\n  ```\n",
		"a fence opened after a numbered item": "1. ```bash\n   # comment\n   ```\n",
		"backticks inline open nothing":        "```x``` is inline\n",
	}
	for name, fenced := range cases {
		src := "## 1 A\n" + fenced + "the rule\n## 2 B\nnext\n"
		got, err := passageFind(src, ledgerPointer{File: "a.md", Section: "1"})
		if want := "## 1 A\n" + fenced + "the rule"; err != nil || got.text != want {
			t.Errorf("%s: got %q, %v", name, got.text, err)
		}
	}
}
