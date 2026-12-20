// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"golang.org/x/text/unicode/norm"
)

// The notebook: words.json, one array, because a review rewrites a word anyway. A word is named by its trimmed,
// lower-cased spelling, so Flaky and " flaky " are one card; the first spelling stays.
const (
	TagLookedUp   = "looked up"    // the person looked the word up in Quick translate
	TagYouWroteIt = "you wrote it" // the person used the word right in a message of their own
	TagWordList   = "word list"    // the word came from a word list (decks.go) when a day's list of new words needed it
	TagYouAdded   = "you added"    // the person added the word by hand or from Chat; it is never held back behind the day's list
)

// wordRec is a notebook entry as the file keeps it: the entry the RPC returns, plus the day a use of it was last credited
// as a review, which stays in the file so a restart does not credit the same word twice in a day.
type wordRec struct {
	wshrpc.StudyWordEntry
	CreditedDay string `json:"credited,omitempty"`
}

func (v Vault) readWords() []wordRec {
	recs, _ := readStore[[]wordRec](v.path("words.json"))
	return recs
}

func (v Vault) writeWords(recs []wordRec) error {
	return writeJSON(v.path("words.json"), recs)
}

// Words is the notebook in the order words were added; never nil, so it goes out as JSON []. A New word that is not on
// today's list of new words (daily.go) comes out Waiting; the mark is made here on each read and is never in words.json,
// and with no list for today nothing waits.
func (v Vault) Words() []wshrpc.StudyWordEntry {
	recs := v.readWords()
	waits := v.waiting()
	out := make([]wshrpc.StudyWordEntry, 0, len(recs))
	for _, r := range recs {
		e := r.StudyWordEntry
		e.Waiting = waits(e)
		out = append(out, e)
	}
	return out
}

func normWord(w string) string {
	return strings.ToLower(strings.Join(strings.Fields(w), " "))
}

// foldWord is normWord with the accents taken off, so résumé reads as resume. Only a day's list compares by it, to skip a
// word list's word the notebook has spelled the other way (pickDaily). No card is found, merged or keyed by it: two
// notebook words that differ only in their accents stay two cards with two due dates.
func foldWord(w string) string {
	var b strings.Builder
	for _, r := range norm.NFD.String(normWord(w)) {
		if !unicode.Is(unicode.Mn, r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func hasTag(tags []string, tag string) bool {
	return slices.Contains(tags, tag)
}

func addTag(tags []string, tag string) []string {
	if hasTag(tags, tag) {
		return tags
	}
	return append(tags, tag)
}

// fill copies into dst each field of src that dst has none of, and says whether it copied any. A word the notebook has
// keeps its meaning, its source and the sentence it already had; it only gains what it lacked.
func fill(dst *wshrpc.StudyWord, src wshrpc.StudyWord) bool {
	changed := false
	for _, f := range []struct {
		dst *string
		src string
	}{
		{&dst.Vi, src.Vi}, {&dst.Pos, src.Pos}, {&dst.Ipa, src.Ipa}, {&dst.Also, src.Also},
		{&dst.Def, src.Def}, {&dst.Syn, src.Syn},
		{&dst.Sentence, src.Sentence}, {&dst.Source, src.Source},
	} {
		if *f.dst == "" && f.src != "" {
			*f.dst = f.src
			changed = true
		}
	}
	return changed
}

// AddWords puts words into the notebook as new cards, due at once. A blank word is skipped; a word the notebook already
// has only gains what it lacked (the newer sentence, say), keeps its review state and counts as seen once more (Seen),
// however many times the call names it.
func (v Vault) AddWords(words []wshrpc.StudyWord) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	return v.addWords(words, false)
}

// AddYouAdded adds one word the person chose themselves, in the Words tab's box, with Chat's Add to words or with w on
// the Read tab (source hand, chat or read, as w says): a new card with the tag "you added", due from the start of the
// next local day (the person met it today; review begins tomorrow) and never held back behind the day's list
// (waitFunc). A word the notebook already has is left exactly as it is: existed says so, and nothing is written.
func (v Vault) AddYouAdded(w wshrpc.StudyWord) (existed bool, err error) {
	w.Word = strings.Join(strings.Fields(w.Word), " ")
	key := normWord(w.Word)
	if key == "" {
		return false, errors.New("study: there is no word to add")
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	recs := v.readWords()
	for _, r := range recs {
		if normWord(r.Word) == key {
			return true, nil
		}
	}
	now := v.now()
	year, month, day := now.Date()
	nextDay := time.Date(year, month, day+1, 0, 0, 0, 0, now.Location())
	recs = append(recs, wordRec{StudyWordEntry: wshrpc.StudyWordEntry{
		StudyWord: w, Added: now.UnixMilli(), Due: nextDay.UnixMilli(), Tags: []string{TagYouAdded},
	}})
	return false, v.writeWords(recs)
}

// SaveFills puts the meaning a call found (define.go) onto the cards the notebook has: each fill's definition, close word,
// Vietnamese, part of speech and pronunciation, but only into the fields the card has none of, so what the person or an
// earlier fill set stays. A fill for a word the notebook does not have is skipped. It answers how many cards changed and
// writes the notebook once.
func (v Vault) SaveFills(fills []wshrpc.StudyWord) (int, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	recs := v.readWords()
	at := make(map[string]int, len(recs))
	for i, r := range recs {
		at[normWord(r.Word)] = i
	}
	saved := 0
	for _, f := range fills {
		if i, have := at[normWord(f.Word)]; have && fill(&recs[i].StudyWord, f) {
			saved++
		}
	}
	if saved == 0 {
		return 0, nil
	}
	return saved, v.writeWords(recs)
}

// AddLookup adds one word the person looked up in Quick translate: a new card with source lookup and the tag "looked
// up", or the tag on the card the notebook already has (which keeps its own source).
func (v Vault) AddLookup(w wshrpc.StudyWord) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	return v.addWords([]wshrpc.StudyWord{w}, true)
}

func (v Vault) addWords(words []wshrpc.StudyWord, lookup bool) error {
	recs := v.readWords()
	at := make(map[string]int, len(recs))
	had := make(map[string]bool, len(recs)) // the words the notebook had before this call: only those come "again"
	for i, r := range recs {
		at[normWord(r.Word)] = i
		had[normWord(r.Word)] = true
	}
	counted := make(map[string]bool) // the words already counted seen in this call: a repeat in one call counts once
	nowMs := v.now().UnixMilli()
	changed := false
	for _, w := range words {
		w.Word = strings.Join(strings.Fields(w.Word), " ")
		key := normWord(w.Word)
		if key == "" {
			continue
		}
		if lookup {
			w.Source = wshrpc.StudySource_Lookup
		}
		i, have := at[key]
		if !have {
			rec := wordRec{StudyWordEntry: wshrpc.StudyWordEntry{StudyWord: w, Added: nowMs, Due: nowMs}}
			if lookup {
				rec.Tags = []string{TagLookedUp}
			}
			recs = append(recs, rec)
			at[key] = len(recs) - 1
			changed = true
			continue
		}
		if fill(&recs[i].StudyWord, w) {
			changed = true
		}
		if lookup && !hasTag(recs[i].Tags, TagLookedUp) {
			recs[i].Tags = append(recs[i].Tags, TagLookedUp)
			changed = true
		}
		if had[key] && !counted[key] { // it came again (the same word twice in one call is one message, not two)
			recs[i].Seen++
			counted[key] = true
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return v.writeWords(recs)
}

// addListWords puts words from a word list into the notebook as new cards with source list and the tag "word list", due
// at once. A word the notebook has is left alone (it neither gains the tag nor counts as seen again). The caller holds
// vaultMu: the day's list is made under it (makeDaily).
func (v Vault) addListWords(words []wshrpc.StudyWord) error {
	recs := v.readWords()
	at := make(map[string]bool, len(recs))
	for _, r := range recs {
		at[normWord(r.Word)] = true
	}
	nowMs := v.now().UnixMilli()
	changed := false
	for _, w := range words {
		w.Word = strings.Join(strings.Fields(w.Word), " ")
		key := normWord(w.Word)
		if key == "" || at[key] {
			continue
		}
		w.Source = wshrpc.StudySource_List
		recs = append(recs, wordRec{StudyWordEntry: wshrpc.StudyWordEntry{StudyWord: w, Added: nowMs, Due: nowMs, Tags: []string{TagWordList}}})
		at[key] = true
		changed = true
	}
	if !changed {
		return nil
	}
	return v.writeWords(recs)
}

// Review grades one review of a word (the Words tab's Again / Hard / Good / Easy) and returns the card as it is now. A
// word the notebook does not have, or a grade that is not one, is an error and changes nothing.
func (v Vault) Review(word, grade string) (wshrpc.StudyWordEntry, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	recs := v.readWords()
	key := normWord(word)
	for i := range recs {
		if normWord(recs[i].Word) != key {
			continue
		}
		next, err := Schedule(recs[i].StudyWordEntry, grade, v.now())
		if err != nil {
			return recs[i].StudyWordEntry, err
		}
		recs[i].StudyWordEntry = next
		if err := v.writeWords(recs); err != nil {
			return recs[i].StudyWordEntry, err
		}
		return next, nil
	}
	return wshrpc.StudyWordEntry{}, fmt.Errorf("study: %q is not in the notebook", word)
}

// CreditUse counts the notebook words the person just wrote right in a message of their own as a Good review: a word
// that appears in text as a whole word or phrase and sits in none of the fixes' wrong spans, at most once a day per word,
// with the tag "you wrote it".
func (v Vault) CreditUse(text string, fixes []wshrpc.StudyFix) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	recs := v.readWords()
	if len(recs) == 0 {
		return nil
	}
	now := v.now()
	today := now.Format(dateLayout)
	hay := strings.ToLower(text)
	var wrongSpans []string
	for _, f := range fixes {
		if span := strings.ToLower(f.Wrong); strings.TrimSpace(span) != "" {
			wrongSpans = append(wrongSpans, span)
		}
	}
	changed := false
	for i := range recs {
		if recs[i].CreditedDay == today {
			continue
		}
		key := normWord(recs[i].Word)
		if !containsWord(hay, key) {
			continue
		}
		wrong := false
		for _, span := range wrongSpans {
			if containsWord(span, key) {
				wrong = true
				break
			}
		}
		if wrong {
			continue
		}
		next, err := Schedule(recs[i].StudyWordEntry, wshrpc.StudyGrade_Good, now)
		if err != nil {
			return err
		}
		next.Tags = addTag(next.Tags, TagYouWroteIt)
		recs[i].StudyWordEntry = next
		recs[i].CreditedDay = today
		changed = true
	}
	if !changed {
		return nil
	}
	return v.writeWords(recs)
}

// containsWord says whether needle (already lower-cased) is in hay (already lower-cased) as a whole word or phrase: not
// glued to a letter or digit on either side, so "case" is not found in "suitcase" and "flak" not in "flaky".
func containsWord(hay, needle string) bool {
	if needle == "" {
		return false
	}
	for from := 0; from < len(hay); {
		i := strings.Index(hay[from:], needle)
		if i < 0 {
			return false
		}
		start := from + i
		end := start + len(needle)
		before, _ := utf8.DecodeLastRuneInString(hay[:start])
		after, _ := utf8.DecodeRuneInString(hay[end:])
		if (start == 0 || !isWordRune(before)) && (end == len(hay) || !isWordRune(after)) {
			return true
		}
		_, size := utf8.DecodeRuneInString(hay[start:])
		from = start + size
	}
	return false
}

func isWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}
