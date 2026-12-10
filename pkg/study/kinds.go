// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"regexp"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The fixed kinds of a mistake (spec 2026-12-09-study-tips-design.md, decision 2). The prompts ask the model for one of the
// ids; CategorizeKind catches free text, which is also what every row of the mistake log written before the fixed list
// holds. It runs on write and on read (normKind), so old rows group under the new kinds without the files being rewritten:
// the log syncs between machines and only ever grows, and a migration would race the other machine.

// kindIDs are the fixed kinds, `other` last.
var kindIDs = []string{
	wshrpc.StudyMistakeKind_Article,
	wshrpc.StudyMistakeKind_Plural,
	wshrpc.StudyMistakeKind_ThirdS,
	wshrpc.StudyMistakeKind_Tense,
	wshrpc.StudyMistakeKind_Literal,
	wshrpc.StudyMistakeKind_Preposition,
	wshrpc.StudyMistakeKind_WordOrder,
	wshrpc.StudyMistakeKind_Other,
}

// kindLabels are the kinds' names in English UI text. The Study surface draws the same eight in
// frontend/app/view/study/studytips.ts (MISTAKE_KINDS); eight strings are cheaper than a generator across the two
// languages, so a label changed here is changed there too.
var kindLabels = map[string]string{
	wshrpc.StudyMistakeKind_Article:     "Articles (a/the)",
	wshrpc.StudyMistakeKind_Plural:      "Plurals",
	wshrpc.StudyMistakeKind_ThirdS:      "Third-person -s",
	wshrpc.StudyMistakeKind_Tense:       "Tense",
	wshrpc.StudyMistakeKind_Literal:     "Word-for-word translation",
	wshrpc.StudyMistakeKind_Preposition: "Prepositions",
	wshrpc.StudyMistakeKind_WordOrder:   "Word order",
	wshrpc.StudyMistakeKind_Other:       "Other",
}

// KindIDs are the fixed kinds in the order the prompts list them, `other` last. The slice is the caller's own.
func KindIDs() []string {
	return append([]string(nil), kindIDs...)
}

// prepWords is the prepositions a slash or a "vs" pair names ("in/on/at", "in vs on").
const prepWords = `(?:in|on|at|to|for|of|with|by|from|about)`

// kindKeywords is the table that sorts free text into a kind: the first row with a match wins, so a row whose words are
// the more specific stands above one with the more general (any "agreement" is the third-person -s before the plural row
// reads "plural"; word order is asked before the word-for-word row reads "translation"). The text is lower-cased with its
// spaces folded before it is matched.
var kindKeywords = []struct {
	id string
	re *regexp.Regexp
}{
	{wshrpc.StudyMistakeKind_ThirdS, regexp.MustCompile(
		`\bsubject[- ]?verb\b|\bverb agreement\b|\bagreement\b|\b(?:3rd|third)[- ]person\b|\b(?:3rd|third)[- ]s\b|\bhe/she/it\b|\bs/es\b|\bverb ending\b`)},
	{wshrpc.StudyMistakeKind_Plural, regexp.MustCompile(
		`\bplurals?\b|\bsingular\b|\bcountable\b|\buncountable\b|\bnoun number\b`)},
	{wshrpc.StudyMistakeKind_Article, regexp.MustCompile(
		`\barticles?\b|\bdeterminers?\b|\bmissing (?:the|an?)\b|\b(?:extra|unnecessary|wrong) (?:the|an?)\b|\b(?:a|an|the)\s*(?:/|vs\.?|or)\s*(?:a|an|the)\b`)},
	{wshrpc.StudyMistakeKind_Tense, regexp.MustCompile(
		`\btenses?\b|\bpast\b|\bpresent (?:perfect|simple|continuous)\b|\bfuture\b|\bperfect\b|\bprogressive\b|\bcontinuous\b|\birregular verbs?\b|\bverb forms?\b|\bv2\b|\bv3\b`)},
	{wshrpc.StudyMistakeKind_WordOrder, regexp.MustCompile(
		`\bword order\b|\border of words\b|\bsentence order\b|\badjective order\b|\bquestion order\b|\binversion\b|\badverb (?:placement|position)\b`)},
	{wshrpc.StudyMistakeKind_Preposition, regexp.MustCompile(
		`\bprepositions?\b|\bwrong ` + prepWords + `\b|\b` + prepWords + `\s*(?:/|vs\.?|or)\s*` + prepWords + `\b`)},
	{wshrpc.StudyMistakeKind_Literal, regexp.MustCompile(
		`\bword[- ]for[- ]word\b|\bliteral(?:ly)?\b|\btranslat(?:e|ed|es|ing|ion)\b|\bcalque\b|\bvietnamese\b|\b(?:is|am|are|was|were|be|been)\s*\+\s*(?:verb|v)\b|\bthere (?:is|are)\b`)},
}

// CategorizeKind is the kind (StudyMistakeKind_*) of what a fix's kind says: an id is itself, free text goes through the
// keyword table, and anything the table does not know, or nothing, is other.
func CategorizeKind(kind string) string {
	k := strings.ToLower(strings.Join(strings.Fields(kind), " "))
	if k == "" {
		return wshrpc.StudyMistakeKind_Other
	}
	if _, isID := kindLabels[k]; isID {
		return k
	}
	for _, row := range kindKeywords {
		if row.re.MatchString(k) {
			return row.id
		}
	}
	return wshrpc.StudyMistakeKind_Other
}

// KindLabel is the name of a kind in English UI text. Free text is categorized first, so an old row reads as a label too,
// and text no kind claims reads as "Other". The same labels are in frontend/app/view/study/studytips.ts.
func KindLabel(id string) string {
	return kindLabels[CategorizeKind(id)]
}
