// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"reflect"
	"testing"
)

func TestStripMarkup(t *testing.T) {
	cases := []struct {
		name string
		kind Kind
		src  string
		want string
	}{
		{"html tags, inline join and block end", KindHTML, "<div><p>a <b>bo</b>ld word</p><p>next<br>line</p></div>", "a bold word\nnext line"},
		{"html comment, script, style and head", KindHTML, "<html><head><title>T</title></head><body><!-- no\n<p>no</p> --><script>var a = '<p>';</script><STYLE>p{}</STYLE><header>yes</header></body></html>", "yes"},
		{"html entities", KindHTML, "<p>a &amp; b &lt; c&#8239;d&nbsp;e R&D &zzz;</p>", "a & b < c d e R&D &zzz;"},
		{"html table cells and lists", KindHTML, "<table><tr><td>one</td><td>two</td></tr></table><ul><li>three</li></ul>", "one\ntwo\nthree"},
		{"html bare less-than and quoted attribute", KindHTML, `<p title="a>b">p < 0.05 and a<b</p>`, "p < 0.05 and a<b"},

		{"tex comments but not escaped percent", KindTex, "a 50\\% gain % gone\nnext fo%\n  o\n% all gone\nend", "a 50% gain next foo end"},
		{"tex comment before a blank line", KindTex, "a % x\n\nb", "a\nb"},
		{"tex tilde and text commands", KindTex, "Table~3 is \\emph{very \\textbf{good}}.", "Table 3 is very good."},
		{"tex headings and paragraphs", KindTex, "\\section{The \\emph{Set}}\\label{s}\nBody one.\n\nBody two.\\par Three.", "The Set\nBody one.\nBody two.\nThree."},
		{"tex cite, ref and label go with their argument", KindTex, "as shown~\\citep[p.~3]{a,b} in Table \\ref{t}\\label{x} here", "as shown in Table here"},
		{"tex inline math keeps its content", KindTex, "with $p = 0.02$ and \\(n=3\\).", "with p = 0.02 and n=3."},
		{"tex unknown macro keeps its name", KindTex, "all \\NanaTotal{} cases, \\NanaTotal more", "all \\NanaTotal cases, \\NanaTotal more"},
		{"tex environments, items and table cells", KindTex, "\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}\n\\begin{tabular}{ll}\nA & B \\\\\nC & D\n\\end{tabular}", "one\ntwo\nA\nB\nC\nD"},
		{"tex quotes, dashes and preamble commands", KindTex, "\\usepackage[x]{y}\n\\newcommand{\\n}[1]{52}\n``yes'' 3--5 --- \\href{http://x}{link}", "“yes” 3–5 — link"},

		{"markdown emphasis and code", KindMarkdown, "A **bold** _it_ ~~old~~ `a_b*c` snake_case 2 * 3", "A bold it old a_b*c snake_case 2 * 3"},
		{"markdown links and images", KindMarkdown, "see [the\nplan](a/b.md) and ![a chart](c.png) [x][ref] [12]", "see the plan and a chart x [12]"},
		{"markdown headings, quotes and lists", KindMarkdown, "## Title ##\n> quoted\n> more\n- [ ] one\n  wrapped\n2. two", "Title\nquoted more\none wrapped\ntwo"},
		{"markdown wrapped number is not a list", KindMarkdown, "the run of\n2026. It ended.", "the run of 2026. It ended."},
		{"markdown table", KindMarkdown, "| set | p |\n|---|:-:|\n| four | 0,31 |\n\nafter", "set\np\nfour\n0,31\nafter"},
		{"markdown fence and rule", KindMarkdown, "a\n\n---\n\n```sh\n**raw**\n```\n\\*kept\\*", "a\n**raw**\n*kept*"},

		{"plain", KindPlain, "one\nline\n\ntwo **x**", "one line\ntwo **x**"},
	}
	for _, c := range cases {
		if got := StripMarkup(c.kind, c.src).Text(); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

func TestStripKindOf(t *testing.T) {
	for path, want := range map[string]Kind{"a.html": KindHTML, "b/A.HTM": KindHTML, "main.tex": KindTex, "n.md": KindMarkdown} {
		if got, ok := KindOf(path); !ok || got != want {
			t.Errorf("KindOf(%q) = %v, %v", path, got, ok)
		}
	}
	for _, path := range []string{"a.pdf", "a.txt", "tex"} {
		if _, ok := KindOf(path); ok {
			t.Errorf("KindOf(%q) read as a paper", path)
		}
	}
}

func TestFind(t *testing.T) {
	cases := []struct {
		name     string
		kind     Kind
		src      string
		quote    string
		sentence string // "" means not found
		line     int
	}{
		{"entity space over two source lines", KindHTML, "<p>Intro. The set solves 52&#8239;cases\nand the baseline fewer. Next.</p>",
			"52 cases and the", "The set solves 52 cases and the baseline fewer.", 1},
		{"line after a multi-line tag, comment and entity", KindHTML, "<p\n class=x\n>One.</p><!--\n\n--><p>&nbsp;\nTwo here.</p>",
			"Two here", "Two here.", 6},
		{"line of the match start, not the sentence", KindTex, "First part of a sentence\nthat goes on to\nthe end.", "the end", "First part of a sentence that goes on to the end.", 3},
		{"vietnamese NFD in the paper, NFC quote", KindMarkdown, "Bo\u0302\u0323 9 mẫu.", "B\u1ed9 9 mẫu", "B\u1ed9 9 mẫu.", 1},
		{"vietnamese NFC in the paper, NFD quote", KindMarkdown, "B\u1ed9 9 mẫu.", "Bo\u0302\u0323 9", "B\u1ed9 9 mẫu.", 1},
		{"bold rule quoted without its marks", KindMarkdown, "**Một câu đạt** khi p không quá 0,05.", "Một câu đạt khi p", "Một câu đạt khi p không quá 0,05.", 1},
		{"quote copied with its markup", KindMarkdown, "A bold claim.", "A **bold** claim", "A bold claim.", 1},
		{"tex quote copied with its markup", KindTex, "We gain 5\\% on \\emph{all} cases.", "5\\% on \\emph{all}", "We gain 5% on all cases.", 1},
		{"tex quote copied from the plain text", KindTex, "We gain 5\\% on all cases.", "5% on all", "We gain 5% on all cases.", 1},
		{"a percent sign does not cut a tex quote short", KindTex, "We gain 5\\% on all cases.", "5% on every case", "", 0},
		{"table cell", KindMarkdown, "| a | b |\n|---|---|\n| first cell | 0,31 |", "0,31", "0,31", 3},
		{"quote and dash forms", KindHTML, "<p>He said “it’s 3–5” today.</p>", `"it's 3-5"`, "He said “it’s 3–5” today.", 1},
		{"decimal and e.g. do not end a sentence", KindMarkdown, "Before. With p = 0.02, e.g. set A, it holds. After.",
			"set A", "With p = 0.02, e.g. set A, it holds.", 1},
		{"two sentences", KindMarkdown, "A one. B two. C three. D four.", "two. C", "B two. C three.", 1},
		{"a block bounds the sentence", KindHTML, "<h2>Results</h2><p>they hold</p><p>other</p>", "they hold", "they hold", 1},
		{"a closing quote belongs to its sentence", KindMarkdown, `He wrote "it holds." Then more.`, "it holds", `He wrote "it holds."`, 1},
		{"case counts", KindMarkdown, "The Set wins.", "the set", "", 0},
		{"not there", KindMarkdown, "The set wins.", "the set loses", "", 0},
		{"empty", KindMarkdown, "The set wins.", "  \n", "", 0},
		{"nothing but marks", KindMarkdown, "A **b** - c.", "** - .", "", 0},
		{"nothing but a citation", KindTex, "A~\\cite{x}.", "\\cite{x}", "", 0},
	}
	for _, c := range cases {
		got, ok := StripMarkup(c.kind, c.src).Find(c.quote)
		if c.sentence == "" {
			if ok {
				t.Errorf("%s: found %+v", c.name, got)
			}
			continue
		}
		if want := (Match{Sentence: c.sentence, Line: c.line}); !ok || got != want {
			t.Errorf("%s: got %+v, %v\nwant %+v", c.name, got, ok, want)
		}
	}
}

func TestTexLoads(t *testing.T) {
	src := "\\input{numbers}\n% \\input{old}\n50\\% \\include{chapters/one} \\input{ numbers }\n" +
		"\\includegraphics{fig} \\includeonly{x}\n\\input tail.tex\n"
	want := []string{"numbers", "chapters/one", "tail.tex"}
	if got := TexLoads(src); !reflect.DeepEqual(got, want) {
		t.Errorf("TexLoads = %q, want %q", got, want)
	}
	if got := TexLoads("plain"); len(got) != 0 {
		t.Errorf("TexLoads = %q", got)
	}
}
