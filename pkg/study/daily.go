// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"log"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The words of the day (spec 2026-12-09-study-tips-design.md, decisions 18 to 20): ten new words a day, chosen from the
// notebook's New words and the word lists (decks.go). The list is a file in the vault, `<vault>/study/daily/<YYYY-MM-DD>.json`
// ({"date", "words"}, the spellings), so two machines on one vault read one list. A New word that is not on today's list
// waits (Waiting on the wire): it is not due, not in Due and not in the review queue until a day's list takes it.

const dailySize = 10 // the most new words a day's list holds, carried ones included

// dailyList is a day's file. Words are the notebook spellings, in the order the list shows them.
type dailyList struct {
	Date  string   `json:"date"`
	Words []string `json:"words"`
}

func (v Vault) dailyPath(date string) string { return v.path("daily", date+".json") }

// readDaily is the list file of date. A day with no file, and a file that does not parse, both read as no list: a missing
// or damaged list never hides a word (decision 19).
func (v Vault) readDaily(date string) (dailyList, bool) {
	return readStore[dailyList](v.dailyPath(date))
}

// newestListBefore is the list of the latest day before date that has one that reads, the one whose unfinished words
// carry over.
func (v Vault) newestListBefore(date string) (dailyList, bool) {
	entries, err := os.ReadDir(v.path("daily"))
	if err != nil {
		return dailyList{}, false
	}
	var days []string
	for _, e := range entries {
		day := strings.TrimSuffix(e.Name(), ".json")
		if e.IsDir() || day == e.Name() {
			continue
		}
		if _, err := time.Parse(dateLayout, day); err != nil || day >= date {
			continue
		}
		days = append(days, day)
	}
	sort.Sort(sort.Reverse(sort.StringSlice(days)))
	for _, day := range days {
		if l, ok := v.readDaily(day); ok {
			return l, true
		}
	}
	return dailyList{}, false
}

// waitFunc says whether a notebook word waits behind the list: it is New and the list does not have it. With no list
// (ok false) nothing waits, and a word tagged "you added" never waits: the person chose it, so it goes to review on its
// due day whatever the day's list holds.
func waitFunc(list dailyList, ok bool) func(wshrpc.StudyWordEntry) bool {
	if !ok {
		return func(wshrpc.StudyWordEntry) bool { return false }
	}
	on := make(map[string]bool, len(list.Words))
	for _, w := range list.Words {
		on[normWord(w)] = true
	}
	return func(e wshrpc.StudyWordEntry) bool {
		return Stage(e) == StageNew && !on[normWord(e.Word)] && !hasTag(e.Tags, TagYouAdded)
	}
}

// waiting is waitFunc of today's list. The mark is made on every read and never written to words.json.
func (v Vault) waiting() func(wshrpc.StudyWordEntry) bool {
	return waitFunc(v.readDaily(v.now().Format(dateLayout)))
}

// dayNumber is the whole days from the epoch to a YYYY-MM-DD (the same count the frontend's day tip uses); 0 for text that
// is not a date.
func dayNumber(date string) int {
	d, err := time.Parse(dateLayout, date)
	if err != nil {
		return 0
	}
	return int(d.Unix() / 86400)
}

// pickDaily chooses a day's list (decision 18) and says which of its words are not in the notebook yet. First the words of
// the newest earlier list that are still New (carry, in that list's order); then the notebook's other New words, the ones
// seen most often first (a word never seen again reads as seen once) and the oldest added among equals; then the word
// lists, the one the day number picks first and the others after it, each in file order, skipping words the notebook or
// the list has, accents aside (a list's "résumé" is the notebook's "resume"). It never returns more than dailySize words.
func pickDaily(carry []string, recs []wordRec, decks []Deck, day int) (names []string, fresh []wshrpc.StudyWord) {
	at := make(map[string]int, len(recs))
	known := make(map[string]bool, len(recs)) // the notebook's words and the list's, folded: only the word lists' skip reads it
	for i, r := range recs {
		at[normWord(r.Word)] = i
		known[foldWord(r.Word)] = true
	}
	chosen := map[string]bool{}
	take := func(word string) {
		names = append(names, word)
		chosen[normWord(word)] = true
		known[foldWord(word)] = true
	}

	for _, name := range carry {
		i, have := at[normWord(name)]
		if len(names) >= dailySize || !have || chosen[normWord(name)] || Stage(recs[i].StudyWordEntry) != StageNew {
			continue
		}
		take(recs[i].Word)
	}

	var pool []int
	for i, r := range recs {
		if Stage(r.StudyWordEntry) == StageNew && !chosen[normWord(r.Word)] {
			pool = append(pool, i)
		}
	}
	sort.SliceStable(pool, func(a, b int) bool {
		ra, rb := recs[pool[a]], recs[pool[b]]
		if sa, sb := max(ra.Seen, 1), max(rb.Seen, 1); sa != sb {
			return sa > sb
		}
		return ra.Added < rb.Added
	})
	for _, i := range pool {
		if len(names) >= dailySize {
			break
		}
		take(recs[i].Word)
	}

	if n := len(decks); n > 0 {
		first := (day%n + n) % n
		for k := 0; k < n && len(names) < dailySize; k++ {
			for _, dw := range decks[(first+k)%n].Words {
				if len(names) >= dailySize {
					break
				}
				word := strings.Join(strings.Fields(dw.Word), " ")
				if key := foldWord(word); key == "" || known[key] {
					continue
				}
				fresh = append(fresh, wshrpc.StudyWord{
					Word: word, Vi: dw.Vi, Def: dw.Def, Syn: dw.Syn, Pos: dw.Pos, Ipa: dw.Ipa, Sentence: dw.Sentence,
					Source: wshrpc.StudySource_List,
				})
				take(word)
			}
		}
	}
	return names, fresh
}

// makeDaily makes the list of date when the vault has none for it, under the vault lock, and puts the list's words that
// the notebook lacks into it first (so a crash between the two leaves New words a later list picks up, never a list of
// words nobody has). have says whether the day has a list file now, made here or by another machine; made, that this call
// wrote it. A day with nothing to choose (no New words, no word lists) writes no file, so a word added a moment later is
// not held back for the day.
func (v Vault) makeDaily(decks []Deck, date string) (have, made bool, err error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if _, ok := v.readDaily(date); ok {
		return true, false, nil
	}
	var carry []string
	if prev, ok := v.newestListBefore(date); ok {
		carry = prev.Words
	}
	names, fresh := pickDaily(carry, v.readWords(), decks, dayNumber(date))
	if len(names) == 0 {
		return false, false, nil
	}
	if err := v.addListWords(fresh); err != nil {
		return false, false, err
	}
	if err := writeJSON(v.dailyPath(date), dailyList{Date: date, Words: names}); err != nil {
		return false, false, err
	}
	return true, true, nil
}

// dailyKnown holds the (vault, day) pairs whose list file is known to exist, so the rest of the day a read of the state
// costs no stat: wavesrv polls it. The file is made only once it is there, which is also why a failed or empty attempt is
// tried again on the next read.
var dailyKnown sync.Map

// ensureDaily makes today's list when this is the first read of the day to need it. It runs before a read of the state,
// the notebook or the Overview, and publishes them once when it made the list (a list another machine made, or one made
// earlier, publishes nothing).
func (s *Service) ensureDaily() {
	date := s.now().Format(dateLayout)
	key := s.vault.Dir + "|" + date
	if _, done := dailyKnown.Load(key); done {
		return
	}
	have, made, err := s.vault.makeDaily(s.decks(), date)
	if err != nil {
		if _, seen := warned.LoadOrStore("daily|"+key, true); !seen {
			log.Printf("[study] making the words of the day: %v", err)
		}
		return
	}
	if have {
		dailyKnown.Store(key, struct{}{})
	}
	if made {
		s.emit(wshrpc.StudyPart_State, "")
		s.emit(wshrpc.StudyPart_Words, "")
		s.emit(wshrpc.StudyPart_Overview, "")
	}
}

// dailyView adds today's list (Daily) to the state view and takes the New words that are not in it out of Due. A word is
// done for the day once it has left New, that is once it is first graded.
func (s *Service) dailyView(v *wshrpc.StudyState) {
	date := s.now().Format(dateLayout)
	list, ok := s.vault.readDaily(date)
	recs := s.vault.readWords()
	waits := waitFunc(list, ok)
	nowMs := s.now().UnixMilli()
	byWord := make(map[string]wshrpc.StudyWordEntry, len(recs))
	v.Due = 0
	for _, r := range recs {
		byWord[normWord(r.Word)] = r.StudyWordEntry
		if r.Due <= nowMs && !waits(r.StudyWordEntry) {
			v.Due++
		}
	}
	v.Daily = nil
	if !ok {
		return
	}
	for _, name := range list.Words {
		e, have := byWord[normWord(name)]
		word := name
		if have {
			word = e.Word
		}
		v.Daily = append(v.Daily, wshrpc.StudyDailyWord{Word: word, Vi: e.Vi, Def: e.Def, Done: have && Stage(e) != StageNew})
	}
}
