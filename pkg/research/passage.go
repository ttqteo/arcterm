// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Finding the passage of a file that a pointer names.
package research

import (
	"fmt"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// passageWholeMax is the largest file a pointer may take whole.
const passageWholeMax = 40 << 10

// passageSpan is a passage and the lines of its file it covers, from 1.
type passageSpan struct {
	text      string
	line, end int
}

var (
	passageHeadingRe = regexp.MustCompile(`^ {0,3}(#{1,6})\s+(.*)$`)
	passageBoldRe    = regexp.MustCompile(`^\*\*([0-9]+[a-z]?)[.)](\s|\*|$)`)
	// a fence may open after a list marker; only the mark itself may close one
	passageListRe   = regexp.MustCompile(`^(?:(?:[-*+]|[0-9]{1,9}[.)])[ \t]+)*`)
	passageFenceRe  = regexp.MustCompile("^(`{3,}|~{3,})(.*)$")
	passageNumberRe = regexp.MustCompile(`^([^\p{L}\p{N}.,]|[.,]([^\p{N}]|$)|$)`) // what may follow a section or part number
)

// passageWhere names a pointer for the person.
func passageWhere(p ledgerPointer) string {
	if p.Commit != "" {
		return "commit " + p.Commit
	}
	name := path.Base(filepath.ToSlash(p.File))
	switch {
	case p.Quote != "":
		quote := []rune(p.Quote)
		if len(quote) > 40 {
			quote = append(quote[:40], '…')
		}
		return fmt.Sprintf("%s, the paragraph with %q", name, string(quote))
	case p.Part != "":
		return fmt.Sprintf("%s %s, part %s", name, p.Section, p.Part)
	case p.Section != "":
		return name + " " + p.Section
	}
	return name
}

// passageLines splits a file into lines and marks those of a code fence, its fences included.
func passageLines(src string) (lines []string, code []bool) {
	src = strings.TrimPrefix(strings.ReplaceAll(src, "\r\n", "\n"), "\ufeff")
	lines = strings.Split(strings.TrimRight(src, "\n"), "\n")
	code = make([]bool, len(lines))
	fence := "" // the mark that opened the fence, at its full length
	for i, line := range lines {
		rest := strings.TrimLeft(line, " \t>")
		if fence == "" {
			m := passageFenceRe.FindStringSubmatch(passageListRe.ReplaceAllString(rest, ""))
			// backticks with another backtick after them are inline code
			if m != nil && (m[1][0] != '`' || !strings.Contains(m[2], "`")) {
				fence, code[i] = m[1], true
			}
			continue
		}
		code[i] = true
		// closed by the same mark, at least as long, with nothing after it
		if m := passageFenceRe.FindStringSubmatch(rest); m != nil && strings.HasPrefix(m[1], fence) && strings.TrimSpace(m[2]) == "" {
			fence = ""
		}
	}
	return lines, code
}

// passageNumbered says whether a heading's title starts with number: "12.4" starts "12.4 Signature", never "12.41".
func passageNumbered(title, number string) bool {
	rest, ok := strings.CutPrefix(strings.TrimLeft(title, "*"), number)
	return ok && passageNumberRe.MatchString(rest)
}

// passageSpanOf is lines [from, to) without the blank lines at the end.
func passageSpanOf(lines []string, from, to int) passageSpan {
	for to > from+1 && strings.TrimSpace(lines[to-1]) == "" {
		to--
	}
	return passageSpan{text: strings.Join(lines[from:to], "\n"), line: from + 1, end: to}
}

// passageFind finds the passage of src, the text of p.File, that p names. Nothing and two places are errors.
func passageFind(src string, p ledgerPointer) (passageSpan, error) {
	span, err := passageLookup(src, p)
	if err != nil {
		return passageSpan{}, fmt.Errorf("%s: %w", passageWhere(p), err)
	}
	return span, nil
}

func passageLookup(src string, p ledgerPointer) (passageSpan, error) {
	lines, code := passageLines(src)
	switch {
	case p.Quote != "":
		return passageQuoted(src, lines, p)
	case p.Section == "":
		if len(src) > passageWholeMax {
			return passageSpan{}, fmt.Errorf("the file is %d KB, too long to take whole: name a section or a quote", len(src)>>10)
		}
		return passageSpanOf(lines, 0, len(lines)), nil
	}

	// level is 0 for a line that is no heading
	heading := func(i int) (level int, title string) {
		if m := passageHeadingRe.FindStringSubmatch(lines[i]); m != nil && !code[i] {
			return len(m[1]), m[2]
		}
		return 0, ""
	}
	var found []int
	for i := range lines {
		if level, title := heading(i); level > 0 && passageNumbered(title, p.Section) {
			found = append(found, i)
		}
	}
	switch {
	case len(found) == 0:
		return passageSpan{}, fmt.Errorf("no heading starts with %q", p.Section)
	case len(found) > 1:
		return passageSpan{}, fmt.Errorf("%d headings start with %q", len(found), p.Section)
	}
	from := found[0]
	top, _ := heading(from)
	to := from + 1
	for ; to < len(lines); to++ {
		if level, _ := heading(to); level > 0 && level <= top {
			break
		}
	}
	if p.Part == "" {
		return passageSpanOf(lines, from, to), nil
	}

	bold := func(i int) string {
		if m := passageBoldRe.FindStringSubmatch(lines[i]); m != nil && !code[i] {
			return m[1]
		}
		return ""
	}
	var parts []int
	for i := from + 1; i < to; i++ {
		level, title := heading(i)
		if bold(i) == p.Part || (level > 0 && passageNumbered(title, p.Part)) {
			parts = append(parts, i)
		}
	}
	switch {
	case len(parts) == 0:
		return passageSpan{}, fmt.Errorf("the section has no part %s", p.Part)
	case len(parts) > 1:
		return passageSpan{}, fmt.Errorf("part %s is at %d places of the section", p.Part, len(parts))
	}
	end := parts[0] + 1
	for ; end < to; end++ {
		if level, _ := heading(end); level > 0 || bold(end) != "" {
			break
		}
	}
	return passageSpanOf(lines, parts[0], end), nil
}

// passageQuoted finds the paragraph that holds p.Quote. A paragraph of HTML is a block of its plain text, since its
// source may hold many on one line; elsewhere it is the source's lines between blank ones.
func passageQuoted(src string, lines []string, p ledgerPointer) (passageSpan, error) {
	kind, _ := KindOf(p.File)
	var found []passageSpan
	if kind == KindHTML {
		plain := StripMarkup(kind, src)
		from := 0
		for to := 0; to <= len(plain.text); to++ {
			if to < len(plain.text) && plain.text[to] != '\n' {
				continue
			}
			if to > from {
				block := &Plain{kind: kind, text: plain.text[from:to], lines: plain.lines[from:to]}
				if _, ok := block.Find(p.Quote); ok {
					found = append(found, passageSpan{text: string(block.text), line: block.lines[0], end: block.lines[len(block.lines)-1]})
				}
			}
			from = to + 1
		}
	} else {
		blank := func(line string) bool { return strings.TrimSpace(line) == "" }
		for from := 0; from < len(lines); {
			to := slices.IndexFunc(lines[from:], blank)
			if to < 0 {
				to = len(lines) - from
			}
			if to > 0 {
				span := passageSpanOf(lines, from, from+to)
				if _, ok := StripMarkup(kind, span.text).Find(p.Quote); ok {
					found = append(found, span)
				}
			}
			from += to + 1
		}
	}
	switch {
	case len(found) == 0:
		return passageSpan{}, fmt.Errorf("no paragraph holds these words")
	case len(found) > 1:
		return passageSpan{}, fmt.Errorf("%d paragraphs hold these words", len(found))
	}
	return found[0], nil
}
