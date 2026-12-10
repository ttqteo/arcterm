// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The reader of the tagged lines haiku answers with (prompts.go says what it is asked for). It is tolerant: a tag may
// be in any case, in a bullet, a numbered line or bold; prose around the tagged lines is ignored; a tag with nothing
// after it takes the next line. What it cannot make a note of is "not ok", and the note is not stored.

import (
	"regexp"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// the FIX lines a message's note keeps (the box under a bubble has room for the main mistakes), and a practice
	// answer's, which is longer
	noteMaxFixes     = 3
	noteMaxTodayFix  = 5
	noteMaxPasteWord = 10
	noteMaxReplyWord = 5
	// a word is a word or a short phrase, and its sentence is cut so a note stays small
	noteWordRunes     = 40
	noteWordMaxTokens = 4
	noteSentenceRunes = 240
	// the definition and the close word of a word are a short line each, as a learner's dictionary writes them
	noteDefRunes = 200
	noteSynRunes = 60
	// a reading tip's long sentence is long by choice, so it is cut later than a word's sentence; its subject and verb are
	// a few words each
	noteTipSentenceRunes = 500
	noteTipPartRunes     = 80
)

// the reading tips a note may carry (StudyReadTip.Id), which are ids of the frontend's tips catalogue (studytips.ts); the
// model writes them without the "read-"
const (
	readTipSkim         = "read-skim"
	readTipLongSentence = "read-long-sentence"
)

var (
	// "- ", "* ", "1. " and the bold or code marks before a tag
	noteLeadRe = regexp.MustCompile("^(?:(?:[-*•>#]+|\\d+[.)])\\s+)*[*_`]*")
	// TAG: value, with the marks haiku wraps a tag in ("**BETTER:**", "`FIX`:") and a two-word tag ("IN EN")
	noteTagRe = regexp.MustCompile("^([A-Za-z]+(?:[ _-][A-Za-z]+)?)[*_`]*\\s*:[*_`]*\\s*(.*)$")
	// the arrow between the wrong span and the right one of a FIX line
	noteArrowRe = regexp.MustCompile(`\s*(?:=>|->|→|⇒|➔)\s*`)
)

type taggedLine struct {
	tag string // upper case, no separators
	val string
}

func normTag(tag string) string {
	return strings.ToUpper(strings.NewReplacer(" ", "", "_", "", "-", "").Replace(tag))
}

// stripWrap takes one pair of marks off the ends of v when they wrap it as a whole ("**x**", "`x`", a quoted sentence),
// and not when the same mark is inside too (`"Roll back" is the verb, not "rollback"` is no quote).
func stripWrap(v string) string {
	pairs := [][2]string{{"**", "**"}, {"__", "__"}, {"*", "*"}, {"`", "`"}, {`"`, `"`}, {"“", "”"}, {"'", "'"}}
	for pass := 0; pass < 2; pass++ {
		v = strings.TrimSpace(v)
		changed := false
		for _, p := range pairs {
			if len(v) > len(p[0])+len(p[1]) && strings.HasPrefix(v, p[0]) && strings.HasSuffix(v, p[1]) {
				inner := v[len(p[0]) : len(v)-len(p[1])]
				if !strings.Contains(inner, p[0]) && !strings.Contains(inner, p[1]) {
					v, changed = inner, true
					break
				}
			}
		}
		if !changed {
			break
		}
	}
	return strings.TrimSpace(v)
}

// scanTagged is the lines of answer that start with one of the known tags, in order. A tag line with no value takes the
// next line that is not a tag line; every other line is prose and is dropped.
func scanTagged(answer string, known map[string]bool) []taggedLine {
	var out []taggedLine
	open := -1 // the tag line still waiting for its value
	for _, raw := range strings.Split(strings.ReplaceAll(answer, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		body := noteLeadRe.ReplaceAllString(line, "")
		if m := noteTagRe.FindStringSubmatch(body); m != nil && known[normTag(m[1])] {
			out = append(out, taggedLine{tag: normTag(m[1]), val: stripWrap(m[2])})
			open = -1
			if out[len(out)-1].val == "" {
				open = len(out) - 1
			}
			continue
		}
		if open >= 0 {
			out[open].val = stripWrap(body)
			open = -1
		}
	}
	return out
}

func tagSet(tags ...string) map[string]bool {
	m := make(map[string]bool, len(tags))
	for _, t := range tags {
		m[t] = true
	}
	return m
}

// firstTagged is the value of the first line tagged tag that has one, "" when there is none.
func firstTagged(lines []taggedLine, tag string) string {
	for _, l := range lines {
		if l.tag == tag && l.val != "" {
			return l.val
		}
	}
	return ""
}

// parseFixLine reads `wrong => right | why | kind`. A line with no arrow, or with nothing on one side of it, or whose two
// sides are the same, names no mistake. The why and the kind may be missing; with more than three `|` parts the last is
// the kind and the ones between are the why. A kind the model wrote comes back as one of the fixed kinds (CategorizeKind:
// an id is itself, free text goes through the keyword table, and what no row knows is other); a line with no kind
// written keeps none, since there is nothing to categorize.
func parseFixLine(val string) (wshrpc.StudyFix, bool) {
	loc := noteArrowRe.FindStringIndex(val)
	if loc == nil {
		return wshrpc.StudyFix{}, false
	}
	wrong := stripWrap(val[:loc[0]])
	parts := strings.Split(val[loc[1]:], "|")
	right := stripWrap(parts[0])
	fix := wshrpc.StudyFix{Wrong: wrong, Right: right}
	switch {
	case len(parts) == 2:
		fix.Why = strings.TrimSpace(parts[1])
	case len(parts) >= 3:
		fix.Why = strings.TrimSpace(strings.Join(parts[1:len(parts)-1], "|"))
		if kind := stripWrap(parts[len(parts)-1]); kind != "" {
			fix.Kind = CategorizeKind(kind)
		}
	}
	if wrong == "" || right == "" || onlyCaseOrEndMark(wrong, right) {
		return wshrpc.StudyFix{}, false
	}
	return fix, true
}

// onlyCaseOrEndMark says whether a fix changes nothing but capital letters and the mark that ends the span (`fix it` =>
// `Fix it.`): the person types fast at a computer, so the prompts tell the model to skip those, and this drops the lines
// it writes anyway, before they reach the box or the Monday mistake count.
func onlyCaseOrEndMark(wrong, right string) bool {
	norm := func(s string) string {
		return strings.ToLower(strings.TrimRight(strings.TrimSpace(s), ".!? "))
	}
	return norm(wrong) == norm(right)
}

// parseFixes is the FIX lines of a scan, at most max.
func parseFixes(lines []taggedLine, max int) []wshrpc.StudyFix {
	var fixes []wshrpc.StudyFix
	for _, l := range lines {
		if l.tag != "FIX" || len(fixes) == max {
			continue
		}
		if fix, ok := parseFixLine(l.val); ok {
			fixes = append(fixes, fix)
		}
	}
	return fixes
}

// parseSayLine reads `<Vietnamese phrase as written> => <the English used for it>`, with the arrows a FIX line takes. A
// line with no arrow, with nothing on one side of it, or whose two sides are the same, names no phrase.
func parseSayLine(val string) (wshrpc.StudySay, bool) {
	loc := noteArrowRe.FindStringIndex(val)
	if loc == nil {
		return wshrpc.StudySay{}, false
	}
	say := wshrpc.StudySay{Vi: stripWrap(val[:loc[0]]), En: stripWrap(val[loc[1]:])}
	if say.Vi == "" || say.En == "" || strings.EqualFold(say.Vi, say.En) {
		return wshrpc.StudySay{}, false
	}
	return say, true
}

// parseSays is the SAY lines of a scan, in order, with no limit: each is one Vietnamese phrase of the message. Nil when
// there is none.
func parseSays(lines []taggedLine) []wshrpc.StudySay {
	var says []wshrpc.StudySay
	for _, l := range lines {
		if l.tag != "SAY" {
			continue
		}
		if say, ok := parseSayLine(l.val); ok {
			says = append(says, say)
		}
	}
	return says
}

// parseTipLine reads the value of a TIP line of a reading: `skim`, or `long-sentence | <the sentence> | <its subject> |
// <its main verb>` (the id may carry the "read-", any case, spaces for the dashes). An unknown tip, and a long-sentence tip
// with no sentence, are none. A sentence with a `|` in it is whole: the last two parts are the subject and the verb, and
// with only one part after the id it is the sentence.
func parseTipLine(val string) (wshrpc.StudyReadTip, bool) {
	parts := strings.Split(val, "|")
	id := strings.NewReplacer(" ", "-", "_", "-").Replace(strings.ToLower(stripWrap(parts[0])))
	switch strings.TrimPrefix(id, "read-") {
	case "skim":
		return wshrpc.StudyReadTip{Id: readTipSkim}, true
	case "long-sentence":
		var sentence, subject, verb string
		switch {
		case len(parts) >= 4:
			sentence, subject, verb = strings.Join(parts[1:len(parts)-2], "|"), parts[len(parts)-2], parts[len(parts)-1]
		case len(parts) == 3:
			sentence, subject = parts[1], parts[2]
		case len(parts) == 2:
			sentence = parts[1]
		}
		tip := wshrpc.StudyReadTip{
			Id:       readTipLongSentence,
			Sentence: clipRunes(stripWrap(sentence), noteTipSentenceRunes),
			Subject:  clipRunes(stripWrap(subject), noteTipPartRunes),
			Verb:     clipRunes(stripWrap(verb), noteTipPartRunes),
		}
		return tip, tip.Sentence != ""
	}
	return wshrpc.StudyReadTip{}, false
}

// parseReadTip is the first TIP line of a scan that names a tip, nil when none does: a bad TIP line is no reason to fail
// the note, nor to lose a good one after it.
func parseReadTip(lines []taggedLine) *wshrpc.StudyReadTip {
	for _, l := range lines {
		if l.tag != "TIP" {
			continue
		}
		if tip, ok := parseTipLine(l.val); ok {
			return &tip
		}
	}
	return nil
}

// looksLikeIPA says a field is a pronunciation: between slashes or brackets.
func looksLikeIPA(s string) bool {
	return len(s) >= 3 && ((s[0] == '/' && s[len(s)-1] == '/') || (s[0] == '[' && s[len(s)-1] == ']'))
}

// isNewWordLine says a WORD line is the English-first one (`word | def | syn | vi | pos | ipa | sentence`) and not the older
// five-field one (`word | vi | pos | ipa | sentence`). Seven parts or more, and the sixth reads as a pronunciation (or is
// empty: the model had none to give, as for an abbreviation): in the older line the sixth part is a piece of a sentence
// that holds `|`, which is neither. So an older answer still parses exactly as it did.
func isNewWordLine(parts []string) bool {
	if len(parts) < 7 {
		return false
	}
	ipa := strings.TrimSpace(parts[5])
	return ipa == "" || looksLikeIPA(ipa)
}

// noText says a field the model filled in holds nothing: it is empty, a dash or "none".
func noText(s string) bool {
	switch strings.ToLower(strings.Trim(strings.TrimSpace(s), ".")) {
	case "", "-", "–", "—", "none", "n/a", "no":
		return true
	}
	return false
}

// parseWordLine reads `word | def | syn | vi | pos | ipa | sentence`, the line the prompts ask for (isNewWordLine says
// which a line is), or the older `word | vi | pos | ipa | sentence`, which has no definition. The sentence may hold a `|`.
// An older line of four fields is word, vi, pos and a sentence unless the last reads as a pronunciation. A word that is
// empty, long, or a sentence itself is no word.
func parseWordLine(val, source string) (wshrpc.StudyWord, bool) {
	parts := strings.Split(val, "|")
	w := wshrpc.StudyWord{Word: stripWrap(parts[0]), Source: source}
	if w.Word == "" || len([]rune(w.Word)) > noteWordRunes || len(strings.Fields(w.Word)) > noteWordMaxTokens {
		return wshrpc.StudyWord{}, false
	}
	if isNewWordLine(parts) {
		if def := stripWrap(parts[1]); !noText(def) {
			w.Def = clipRunes(def, noteDefRunes)
		}
		if syn := stripWrap(parts[2]); !noText(syn) {
			w.Syn = clipRunes(syn, noteSynRunes)
		}
		w.Vi = strings.TrimSpace(parts[3])
		w.Pos = strings.TrimSpace(parts[4])
		if ipa := strings.TrimSpace(parts[5]); looksLikeIPA(ipa) {
			w.Ipa = ipa
		}
		w.Sentence = clipRunes(stripWrap(strings.Join(parts[6:], "|")), noteSentenceRunes)
		return w, true
	}
	if len(parts) > 1 {
		w.Vi = strings.TrimSpace(parts[1])
	}
	if len(parts) > 2 {
		w.Pos = strings.TrimSpace(parts[2])
	}
	switch {
	case len(parts) == 4 && !looksLikeIPA(strings.TrimSpace(parts[3])):
		w.Sentence = strings.TrimSpace(parts[3])
	case len(parts) >= 4:
		w.Ipa = strings.TrimSpace(parts[3])
		if len(parts) > 4 {
			w.Sentence = strings.TrimSpace(strings.Join(parts[4:], "|"))
		}
	}
	w.Sentence = clipRunes(stripWrap(w.Sentence), noteSentenceRunes)
	return w, true
}

// parseWords is the WORD lines of a scan, at most max, a word once however often (and in whatever case) it comes.
func parseWords(lines []taggedLine, source string, max int) []wshrpc.StudyWord {
	var words []wshrpc.StudyWord
	seen := map[string]bool{}
	for _, l := range lines {
		if l.tag != "WORD" || len(words) == max {
			continue
		}
		w, ok := parseWordLine(l.val, source)
		if !ok || seen[strings.ToLower(w.Word)] {
			continue
		}
		seen[strings.ToLower(w.Word)] = true
		words = append(words, w)
	}
	return words
}

// ParseNote reads the model's answer to a call of this kind (StudyKind_User, _Reading or _Reply) as the note it makes,
// in state done; the session, key and time are the caller's. ok is false when the answer holds nothing to draw (the
// model broke the format, or the kind is none of the three), so no note is stored.
//
//   - user: INEN is the Vietnamese shape (verdict vi, and no says). Else any FIX or SAY line makes verdict fix, with BETTER
//     if it came: the SAY lines are the Vietnamese phrases of a mostly English message with the English used for each
//     (Says), and a message of says with no mistake is a fix with no Fixes. With no FIX or SAY line, BETTER and a GOOD
//     line make verdict good (Good and Also), and BETTER alone is verdict fix. A GOOD line alone is verdict good. The
//     kind of each FIX is one of the fixed kinds.
//   - reading: Own is the OWN line, or the INEN line when they typed Vietnamese; Words (source paste, 10 at most), Short
//     and Vi, and Tip, the reading tip the TIP line names (nil when it names none, which never fails the note). Ok when
//     any of the four came.
//   - reply: Short, Vi and Words (source reply, 5 at most; none is fine). Ok when Short or Vi came: the words of an
//     answer with neither would fill the notebook with a summary nobody can open.
func ParseNote(kind, answer string) (wshrpc.StudyNote, bool) {
	note := wshrpc.StudyNote{Kind: kind, State: wshrpc.StudyNoteState_Done}
	switch kind {
	case wshrpc.StudyKind_User:
		lines := scanTagged(answer, tagSet("BETTER", "FIX", "GOOD", "INEN", "ALSO", "SAY"))
		note.Also = firstTagged(lines, "ALSO")
		inEN, better, good := firstTagged(lines, "INEN"), firstTagged(lines, "BETTER"), firstTagged(lines, "GOOD")
		fixes, says := parseFixes(lines, noteMaxFixes), parseSays(lines)
		switch {
		case inEN != "":
			note.Verdict, note.InEN = wshrpc.StudyVerdict_Vi, inEN
		case len(fixes) > 0 || len(says) > 0:
			note.Verdict, note.Better, note.Fixes, note.Says = wshrpc.StudyVerdict_Fix, better, fixes, says
		case better != "" && good != "":
			note.Verdict, note.Good = wshrpc.StudyVerdict_Good, good
		case better != "":
			note.Verdict, note.Better = wshrpc.StudyVerdict_Fix, better
		case good != "":
			note.Verdict, note.Good = wshrpc.StudyVerdict_Good, good
		default:
			return wshrpc.StudyNote{}, false
		}
		return note, true
	case wshrpc.StudyKind_Reading:
		lines := scanTagged(answer, tagSet("OWN", "INEN", "WORD", "SHORT", "VI", "TIP"))
		note.Own = firstTagged(lines, "OWN")
		if note.Own == "" {
			note.Own = firstTagged(lines, "INEN")
		}
		note.Short, note.Vi = firstTagged(lines, "SHORT"), firstTagged(lines, "VI")
		note.Words = parseWords(lines, wshrpc.StudySource_Paste, noteMaxPasteWord)
		if note.Own == "" && note.Short == "" && note.Vi == "" && len(note.Words) == 0 {
			return wshrpc.StudyNote{}, false
		}
		note.Tip = parseReadTip(lines)
		return note, true
	case wshrpc.StudyKind_Reply:
		lines := scanTagged(answer, tagSet("SHORT", "VI", "WORD"))
		note.Short, note.Vi = firstTagged(lines, "SHORT"), firstTagged(lines, "VI")
		note.Words = parseWords(lines, wshrpc.StudySource_Reply, noteMaxReplyWord)
		if note.Short == "" && note.Vi == "" {
			return wshrpc.StudyNote{}, false
		}
		return note, true
	}
	return wshrpc.StudyNote{}, false
}
