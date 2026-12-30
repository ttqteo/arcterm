// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Text without its markup, and finding a quote in it. This is the one place that takes markup out, for the ledger's
// quoted rules (Markdown) and for a paper (HTML, LaTeX, Markdown).
package research

import (
	"html"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// Kind is the markup a source is written in.
type Kind int

const (
	KindPlain Kind = iota
	KindMarkdown
	KindHTML
	KindTex
)

// KindOf answers the kind of a paper by its name. false: not a kind of paper this reads.
func KindOf(path string) (Kind, bool) {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".md":
		return KindMarkdown, true
	case ".html", ".htm":
		return KindHTML, true
	case ".tex":
		return KindTex, true
	}
	return KindPlain, false
}

// Plain is a source without its markup: one block (paragraph, heading, list item, table cell) per line, in NFC, with
// runs of whitespace as one space.
type Plain struct {
	kind  Kind
	text  []rune
	lines []int // lines[i] is the line of the source text[i] came from, from 1
}

// Match is where a quote was found.
type Match struct {
	Sentence string // the whole sentence or sentences the quote sits in
	Line     int    // the line in the source where the quote starts
}

// StripMarkup takes the markup out of src.
func StripMarkup(kind Kind, src string) *Plain {
	return strip(kind, src, false)
}

// strip with quoted set reads a quote and not a source: a LaTeX `%` is then a percent sign, since a quote copied from
// the plain text has no backslash before it and reading it as a comment would cut the quote short.
func strip(kind Kind, src string, quoted bool) *Plain {
	s := &source{runes: []rune(src)}
	s.lines = make([]int, len(s.runes))
	line := 1
	for i, r := range s.runes {
		s.lines[i] = line
		if r == '\n' {
			line++
		}
	}
	b := &builder{}
	switch kind {
	case KindMarkdown:
		s.markdown(b)
	case KindHTML:
		s.html(b)
	case KindTex:
		s.tex(b, 0, len(s.runes), texState{quoted: quoted})
	default:
		s.plain(b)
	}
	return b.plain(kind)
}

// Text is the whole text, one block per line.
func (p *Plain) Text() string {
	return string(p.text)
}

// Find looks a quote up, first as it is written and then with the markup of this kind taken out, so one copied from the
// plain text and one copied from the source are both found. Whitespace, normal form, quote marks and dashes do not
// count; case does.
func (p *Plain) Find(quote string) (Match, bool) {
	hay := fold(p.text)
	for _, kind := range []Kind{KindPlain, p.kind} {
		needle := fold(strip(kind, quote, true).text)
		if !strings.ContainsFunc(needle, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) {
			continue
		}
		before, _, found := strings.Cut(hay, needle)
		if !found {
			continue
		}
		first := utf8.RuneCountInString(before)
		return Match{Sentence: p.sentence(first, first+utf8.RuneCountInString(needle)-1), Line: p.lines[first]}, true
	}
	return Match{}, false
}

// fold maps the forms that match each other onto one, rune for rune, so an index in the folded text is one in the text.
func fold(text []rune) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case '\n':
			return ' '
		case '‘', '’', '‚', '‛':
			return '\''
		case '“', '”', '„', '‟', '«', '»':
			return '"'
		case '‐', '‑', '‒', '–', '—', '―', '−':
			return '-'
		}
		return r
	}, string(text))
}

// sentence widens text[first..last] to the ends of its sentences, never past its block.
func (p *Plain) sentence(first, last int) string {
	for first > 0 && p.text[first-1] != '\n' && !(p.text[first-1] == ' ' && p.sentenceEnd(first-2)) {
		first--
	}
	for last < len(p.text)-1 && p.text[last+1] != '\n' && !p.sentenceEnd(last) {
		last++
	}
	return strings.ReplaceAll(string(p.text[first:last+1]), "\n", " ")
}

var abbreviations = []string{"e.g", "i.e", "vs", "cf", "al", "Fig", "fig", "Eq", "eq", "Sec", "sec", "Tab", "approx", "resp", "Dr"}

// sentenceEnd says whether a sentence ends at text[k]: its stop, or a quote mark or bracket closing after the stop.
func (p *Plain) sentenceEnd(k int) bool {
	if k < 0 || (k+1 < len(p.text) && p.text[k+1] != ' ' && p.text[k+1] != '\n') {
		return false
	}
	j := k
	for j >= 0 && strings.ContainsRune(`"'”’»)]}`, p.text[j]) {
		j--
	}
	if j < 0 {
		return false
	}
	switch p.text[j] {
	case '!', '?', '…':
		return true
	case '.':
	default:
		return false
	}
	start := j
	for start > 0 && (unicode.IsLetter(p.text[start-1]) || p.text[start-1] == '.') {
		start--
	}
	if slices.Contains(abbreviations, string(p.text[start:j])) {
		return false
	}
	return k+2 >= len(p.text) || !unicode.IsLower(p.text[k+2])
}

// builder collects the plain text: whitespace and block ends are held until the next rune that shows.
type builder struct {
	text       []rune
	lines      []int
	space, brk bool
}

func (b *builder) put(r rune, line int) {
	if unicode.IsSpace(r) {
		b.space = true
		return
	}
	if len(b.text) > 0 && (b.brk || b.space) {
		sep := ' '
		if b.brk {
			sep = '\n'
		}
		b.text = append(b.text, sep)
		b.lines = append(b.lines, line)
	}
	b.space, b.brk = false, false
	b.text = append(b.text, r)
	b.lines = append(b.lines, line)
}

func (b *builder) puts(s string, line int) {
	for _, r := range s {
		b.put(r, line)
	}
}

func (b *builder) block() {
	b.brk = true
}

// plain normalises what was collected to NFC, keeping the line of each normalised segment's start.
func (b *builder) plain(kind Kind) *Plain {
	p := &Plain{kind: kind}
	src := string(b.text)
	var it norm.Iter
	it.InitString(norm.NFC, src)
	pos, at := 0, 0 // the segment's start, in bytes and in runes
	for !it.Done() {
		seg := it.Next()
		for _, r := range string(seg) {
			p.text = append(p.text, r)
			p.lines = append(p.lines, b.lines[at])
		}
		at += utf8.RuneCountInString(src[pos:it.Pos()])
		pos = it.Pos()
	}
	return p
}

// source is the text being stripped, with the line of each rune.
type source struct {
	runes []rune
	lines []int
}

func (s *source) at(i int) rune {
	if i < 0 || i >= len(s.runes) {
		return 0
	}
	return s.runes[i]
}

// startsAt says whether prefix, which is ASCII, is at i, letters of either case.
func (s *source) startsAt(i int, prefix string) bool {
	end := i + len(prefix)
	return end <= len(s.runes) && strings.EqualFold(string(s.runes[i:end]), prefix)
}

// index is where needle first is at or after from, letters of either case; -1 when nowhere.
func (s *source) index(from int, needle string) int {
	for i := from; i < len(s.runes); i++ {
		if s.startsAt(i, needle) {
			return i
		}
	}
	return -1
}

// lineEmpty says whether the line starting at i holds only spaces.
func (s *source) lineEmpty(i int) bool {
	for s.at(i) == ' ' || s.at(i) == '\t' || s.at(i) == '\r' {
		i++
	}
	return i >= len(s.runes) || s.runes[i] == '\n'
}

var entityRe = regexp.MustCompile(`^&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);`)

// entity decodes a character reference at i into b, answering how many runes it took; 0 when there is none.
func (s *source) entity(b *builder, i int) int {
	ref := entityRe.FindString(string(s.runes[i:min(i+40, len(s.runes))]))
	decoded := html.UnescapeString(ref)
	if ref == "" || decoded == ref {
		return 0
	}
	b.puts(decoded, s.lines[i])
	return len(ref) // a reference is ASCII
}

func (s *source) plain(b *builder) {
	for i, r := range s.runes {
		if r == '\n' && s.lineEmpty(i+1) {
			b.block()
		}
		b.put(r, s.lines[i])
	}
}

var htmlBlocks = map[string]bool{
	"address": true, "article": true, "aside": true, "blockquote": true, "body": true, "caption": true, "center": true,
	"dd": true, "details": true, "div": true, "dl": true, "dt": true, "figcaption": true, "figure": true, "footer": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true, "header": true, "hr": true, "li": true,
	"main": true, "nav": true, "ol": true, "p": true, "pre": true, "section": true, "summary": true, "table": true,
	"tbody": true, "td": true, "tfoot": true, "th": true, "thead": true, "tr": true, "ul": true,
}

func (s *source) html(b *builder) {
	for i := 0; i < len(s.runes); {
		switch r := s.runes[i]; {
		case r == '<' && s.startsAt(i, "<!--"):
			end := s.index(i+4, "-->")
			if end < 0 {
				return
			}
			i = end + 3
			continue
		case r == '<':
			if next := s.tag(b, i); next > i {
				i = next
				continue
			}
		case r == '&':
			if n := s.entity(b, i); n > 0 {
				i += n
				continue
			}
		}
		b.put(s.runes[i], s.lines[i])
		i++
	}
}

// tag reads the tag at i and answers where the text goes on; i when this `<` is only a less-than sign.
func (s *source) tag(b *builder, i int) int {
	first := s.at(i + 1)
	if !unicode.IsLetter(first) && first != '/' && first != '!' && first != '?' {
		return i
	}
	end := i + 1
	for quote := rune(0); ; end++ {
		if end >= len(s.runes) {
			return i
		}
		r := s.runes[end]
		if quote != 0 {
			if r == quote {
				quote = 0
			}
		} else if (r == '"' || r == '\'') && s.at(end-1) == '=' {
			quote = r
		} else if r == '>' {
			break
		} else if r == '<' {
			return i
		}
	}
	from := i + 1
	if first == '/' {
		from++
	}
	to := from
	for unicode.IsLetter(s.at(to)) || unicode.IsDigit(s.at(to)) {
		to++
	}
	name := strings.ToLower(string(s.runes[from:to]))
	if htmlBlocks[name] {
		b.block()
	}
	if name == "br" {
		b.put(' ', s.lines[i])
	}
	if first == '/' || s.at(end-1) == '/' || (name != "script" && name != "style" && name != "head") {
		return end + 1
	}
	closing := s.index(end+1, "</"+name+">")
	if closing >= 0 {
		return closing + len(name) + 3
	}
	if name != "head" {
		return len(s.runes)
	}
	// </head> may be left out: the body ends the head.
	if body := s.index(end+1, "<body"); body >= 0 {
		return body
	}
	return end + 1
}

var (
	mdHeadingRe   = regexp.MustCompile(`^#{1,6}(\s+|$)`)
	mdClosingRe   = regexp.MustCompile(`\s+#+\s*$`)
	mdRuleRe      = regexp.MustCompile(`^([\s|:-]*-[\s|:-]*|=+|(\*\s*){3,}|(_\s*){3,})$`)
	mdListRe      = regexp.MustCompile(`^([-*+]|([0-9]{1,9})[.)])(\s+\[[ xX]\])?(\s+|$)`)
	mdSeparatorRe = regexp.MustCompile(`^\s*\|?[\s:-]*-[\s:-]*\|[\s|:-]*$`)
)

// markdown splits the source into blocks, taking the marks at the start of each line off, then reads each block inline.
func (s *source) markdown(b *builder) {
	var lines [][2]int // each line's first rune and end, without the newline
	start := 0
	for i := 0; i <= len(s.runes); i++ {
		if i == len(s.runes) || s.runes[i] == '\n' {
			lines = append(lines, [2]int{start, i})
			start = i + 1
		}
	}
	from, to := 0, 0 // the runes of the block being gathered
	flush := func() {
		if to > from {
			s.inline(b, from, to)
			b.block()
		}
		from, to = 0, 0
	}
	inList := false // the block being gathered is a list item
	// quoteMarks counts the runes of a line that are its indent and `>` marks.
	quoteMarks := func(line string) int {
		return len(line) - len(strings.TrimLeft(line, " \t>"))
	}
	fence, inTable, inQuote := "", false, false
	for n, l := range lines {
		line := strings.TrimRight(string(s.runes[l[0]:l[1]]), " \t\r")
		skip := quoteMarks(line) // all ASCII, so bytes are runes
		rest := line[skip:]
		at := l[0] + skip
		end := l[0] + utf8.RuneCountInString(line)
		if fence != "" || strings.HasPrefix(rest, "```") || strings.HasPrefix(rest, "~~~") {
			flush()
			switch {
			case fence == "":
				fence = rest[:3]
			case strings.HasPrefix(rest, fence):
				fence = ""
			default:
				for i := l[0]; i < end; i++ {
					b.put(s.runes[i], s.lines[i])
				}
				b.block()
			}
			continue
		}
		if quoted := strings.Contains(line[:skip], ">"); quoted != inQuote {
			flush()
			inQuote = quoted
		}
		if rest == "" || mdRuleRe.MatchString(rest) {
			flush()
			inTable = inTable && rest != ""
			continue
		}
		header := strings.Contains(rest, "|") && n+1 < len(lines) &&
			mdSeparatorRe.MatchString(string(s.runes[lines[n+1][0]:lines[n+1][1]]))
		inTable = (inTable || header) && strings.Contains(rest, "|")
		if inTable || strings.HasPrefix(rest, "|") {
			flush()
			cell := at
			for i := at; i <= end; i++ {
				if i == end || (s.runes[i] == '|' && s.at(i-1) != '\\') {
					s.inline(b, cell, i)
					b.block()
					cell = i + 1
				}
			}
			continue
		}
		if m := mdHeadingRe.FindString(rest); m != "" {
			flush()
			title := mdClosingRe.ReplaceAllString(rest[len(m):], "")
			first := at + len(m)
			s.inline(b, first, first+utf8.RuneCountInString(title))
			b.block()
			continue
		}
		// A number in the middle of a paragraph is a wrapped sentence, not a list, unless it is 1.
		if m := mdListRe.FindStringSubmatch(rest); m != nil && (to == 0 || inList || m[2] == "" || m[2] == "1") {
			flush()
			inList = true
			at += len(m[0])
		} else if to == 0 {
			inList = false
		}
		if to == 0 {
			from = at
		}
		to = end
	}
	flush()
}

// inline reads one block's runes: emphasis, code marks, links, escapes and entities.
func (s *source) inline(b *builder, from, to int) {
	for i := from; i < to; {
		r := s.runes[i]
		// A later line of a block may begin with quote marks.
		if r == '\n' {
			b.put(r, s.lines[i])
			for i++; i < to && (s.runes[i] == ' ' || s.runes[i] == '\t' || s.runes[i] == '>'); i++ {
			}
			continue
		}
		switch {
		case r == '\\' && i+1 < to && s.runes[i+1] < utf8.RuneSelf && unicode.In(s.runes[i+1], unicode.Punct, unicode.Symbol):
			b.put(s.runes[i+1], s.lines[i])
			i += 2
			continue
		case r == '&':
			if n := s.entity(b, i); n > 0 {
				i += n
				continue
			}
		case r == '[' || (r == '!' && i+1 < to && s.runes[i+1] == '['):
			open := i
			if r == '!' {
				open++
			}
			close := s.pair(open, to)
			if close > 0 && close+1 < to && (s.runes[close+1] == '(' || s.runes[close+1] == '[') {
				if end := s.pair(close+1, to); end > 0 {
					s.inline(b, open+1, close)
					i = end + 1
					continue
				}
			}
		case r == '`' || r == '*' || r == '_' || r == '~':
			n := 1
			for i+n < to && s.runes[i+n] == r {
				n++
			}
			if r == '`' {
				if end := s.closingTicks(i+n, to, n); end >= 0 {
					for j := i + n; j < end; j++ {
						b.put(s.runes[j], s.lines[j])
					}
					i = end + n
					continue
				}
			} else if s.isMark(r, n, i, from, to) {
				i += n
				continue
			}
			for j := i; j < i+n; j++ {
				b.put(r, s.lines[j])
			}
			i += n
			continue
		}
		b.put(r, s.lines[i])
		i++
	}
}

// isMark says whether a run of n emphasis runes at i is markup and not text.
func (s *source) isMark(r rune, n, i, from, to int) bool {
	prev, next := ' ', ' '
	if i > from {
		prev = s.runes[i-1]
	}
	if i+n < to {
		next = s.runes[i+n]
	}
	word := func(c rune) bool { return unicode.IsLetter(c) || unicode.IsDigit(c) }
	switch r {
	case '~':
		return n == 2
	case '_':
		if word(prev) && word(next) {
			return false
		}
	case '*':
		if unicode.IsDigit(prev) && unicode.IsDigit(next) {
			return false
		}
	}
	return !unicode.IsSpace(prev) || !unicode.IsSpace(next)
}

// closingTicks is where a run of exactly n backticks starts in [from, to); -1 when nowhere.
func (s *source) closingTicks(from, to, n int) int {
	run := 0
	for i := from; i <= to; i++ {
		if i < to && s.runes[i] == '`' {
			run++
			continue
		}
		if run == n {
			return i - n
		}
		run = 0
	}
	return -1
}

// pair is where the bracket opened at open closes before to, past nested and escaped ones; -1 when it does not.
func (s *source) pair(open, to int) int {
	left := s.runes[open]
	right := map[rune]rune{'[': ']', '(': ')', '{': '}'}[left]
	depth := 0
	for i := open; i < to; i++ {
		switch s.runes[i] {
		case '\\':
			i++
		case left:
			depth++
		case right:
			depth--
			if depth == 0 {
				return i
			}
		}
	}
	return -1
}

type texState struct {
	quoted bool // a `%` is a percent sign
	table  bool // inside a tabular, where `\\` ends a row
}

var (
	// texDropped go with their arguments, as do the names holding "cite".
	texDropped = map[string]bool{
		"ref": true, "eqref": true, "cref": true, "Cref": true, "autoref": true, "pageref": true, "nameref": true,
		"label": true, "input": true, "include": true, "includegraphics": true, "usepackage": true,
		"documentclass": true, "bibliography": true, "bibliographystyle": true, "vspace": true, "hspace": true,
		"setlength": true, "addtolength": true, "setcounter": true, "newcommand": true, "renewcommand": true,
		"providecommand": true, "newtheorem": true, "cmidrule": true,
	}
	// texSilent set a layout or a font and say nothing.
	texSilent = map[string]bool{
		"centering": true, "noindent": true, "small": true, "footnotesize": true, "scriptsize": true,
		"normalsize": true, "large": true, "Large": true, "bfseries": true, "itshape": true, "hline": true,
		"toprule": true, "midrule": true, "bottomrule": true, "maketitle": true, "newpage": true, "clearpage": true,
		"medskip": true, "smallskip": true, "bigskip": true, "left": true, "right": true,
	}
	texHeadings = map[string]bool{
		"title": true, "chapter": true, "section": true, "subsection": true, "subsubsection": true,
		"paragraph": true, "subparagraph": true, "caption": true,
	}
)

func (s *source) tex(b *builder, from, to int, st texState) {
	for i := from; i < to; {
		r, line := s.runes[i], s.lines[i]
		switch r {
		case '%':
			if st.quoted {
				break
			}
			// The comment takes its newline and the next line's indent, so a word broken by it joins.
			for i < to && s.runes[i] != '\n' {
				i++
			}
			if s.lineEmpty(i + 1) {
				b.block()
			}
			for i++; i < to && (s.runes[i] == ' ' || s.runes[i] == '\t'); i++ {
			}
			continue
		case '\n':
			if s.lineEmpty(i + 1) {
				b.block()
			}
		case '~':
			r = ' '
		case '{', '}', '$':
			i++
			continue
		case '&':
			b.block()
			i++
			continue
		case '`', '\'', '-':
			double := s.at(i+1) == r
			switch {
			case r == '-' && double && s.at(i+2) == '-':
				b.put('—', line)
				i += 3
				continue
			case r == '-' && double:
				b.put('–', line)
				i += 2
				continue
			case r == '`' && double:
				b.put('“', line)
				i += 2
				continue
			case r == '\'' && double:
				b.put('”', line)
				i += 2
				continue
			case r == '`':
				r = '‘'
			}
		case '\\':
			i = s.command(b, i, to, &st)
			continue
		}
		b.put(r, line)
		i++
	}
}

// command reads the command whose backslash is at i and answers where the text goes on.
func (s *source) command(b *builder, i, to int, st *texState) int {
	line := s.lines[i]
	end := i + 1
	for end < to && s.runes[end] < utf8.RuneSelf && unicode.IsLetter(s.runes[end]) {
		end++
	}
	if end == i+1 {
		// A control symbol.
		switch c := s.at(end); c {
		case '\\':
			if st.table {
				b.block()
			} else {
				b.put(' ', line)
			}
			if s.at(end+1) == '[' {
				if close := s.pair(end+1, to); close > 0 {
					return close + 1
				}
			}
		case '%', '&', '$', '_', '#', '{', '}':
			b.put(c, line)
		case ',', ';', ':', ' ', '\n':
			b.put(' ', line)
		case '!', '-', '(', ')', '[', ']':
		default:
			return end // an accent: the letter after it is read as text
		}
		return end + 1
	}
	name := string(s.runes[i+1 : end])
	if s.at(end) == '*' {
		end++
	}
	// group skips the bracketed argument that follows at once, if there is one.
	group := func(open rune) bool {
		if end >= to || s.runes[end] != open {
			return false
		}
		close := s.pair(end, to)
		if close < 0 {
			return false
		}
		end = close + 1
		return true
	}
	switch {
	case name == "begin" || name == "end":
		if s.at(end) == '{' {
			if close := s.pair(end, to); close > 0 && strings.HasPrefix(string(s.runes[end+1:close]), "tabular") {
				st.table = name == "begin"
			}
		}
		for group('{') || group('[') {
		}
		b.block()
	case texDropped[name] || strings.Contains(name, "cite"):
		// \cmidrule alone also takes a (lr)
		for group('{') || group('[') || (name == "cmidrule" && group('(')) {
		}
	case name == "multicolumn" || name == "multirow":
		// two layout arguments, then the text
		group('[')
		group('{')
		group('[')
		group('{')
	case name == "footnote":
		// the note must not run into the word it hangs on
		b.put(' ', line)
	case texHeadings[name]:
		group('[')
		b.block()
		start := end
		if group('{') {
			s.tex(b, start+1, end-1, *st)
			b.block()
		}
	case name == "item" || name == "par":
		b.block()
	case name == "href" || name == "textcolor":
		group('{')
	case name == "quad" || name == "qquad":
		b.put(' ', line)
	case texSilent[name]:
	case s.at(end) == '{' && s.at(end+1) != '}':
		// A command around text keeps the text.
	default:
		b.puts("\\"+name, line)
	}
	return end
}

var (
	texCommentRe = regexp.MustCompile(`(?m)^((?:[^\\%\n]|\\.)*)%.*$`)
	texLoadRe    = regexp.MustCompile(`\\(?:input|include)(?:\s*\{([^}]*)\}|[ \t]+([^\s\\{}]+))`)
)

// TexLoads is what \input and \include name, in order, once each, comments skipped.
func TexLoads(src string) []string {
	var names []string
	for _, m := range texLoadRe.FindAllStringSubmatch(texCommentRe.ReplaceAllString(src, "$1"), -1) {
		name := strings.TrimSpace(m[1] + m[2])
		if name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	return names
}
