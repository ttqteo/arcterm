// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// Reading the notebook and adding a word to it by hand: the Words tab's + Add word box, Chat's Add to words and Quick
// translate's Add to notebook (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decisions 1 to 3). An add
// saves the word at once and fills its English meaning in the background; Words starts the backfill of the words that have
// none yet. One path fills every missing definition: a fill that failed leaves the word for the backfill.

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// MaxAddWords is the most words a word to add may have: a longer selection is a sentence, not a word to learn. The
	// cockpit checks the same limit first (frontend/app/view/study/studyaddword.ts).
	MaxAddWords = 6
	// the line the person gets for a text that is too long
	addRefusal = "Pick a word or a short phrase (6 words at most)"
	// a fill or a batch that has not answered by then is dropped (RunHeadless drops one after a minute on its own)
	fillTimeout = 2 * time.Minute
	// a backfill that failed, or left a word without a meaning, is not started again before this long has passed
	backfillRetry = 10 * time.Minute
)

// wordsBg is the state of the background work the notebook starts on its own: the fill of a word just added, and the
// backfill of the English definitions of the words that have none. mu guards the fields.
type wordsBg struct {
	mu      sync.Mutex
	wg      sync.WaitGroup  // every goroutine of the two, so a test can wait for them
	running bool            // a backfill is running: at most one at a time
	retryAt time.Time       // no backfill starts before it (set by a failure, or by a run that left a word without a meaning)
	filling map[string]bool // the words (normWord) whose own fill is on its way: the backfill leaves them alone
}

// Words is the notebook and the mistakes the person keeps making (all of them, most repeated first; the Notebook tab shows
// the ones met more than once). It also starts the backfill of English definitions when some word has none.
func (s *Service) Words() wshrpc.CommandStudyWordsRtnData {
	s.ensureDaily()
	words := s.vault.Words()
	s.startBackfill(words)
	return wshrpc.CommandStudyWordsRtnData{Words: words, Mistakes: s.vault.MistakeCounts(0)}
}

// findWord is the card of the word in the notebook, as a read of it gives it (Waiting made).
func (s *Service) findWord(word string) (wshrpc.StudyWordEntry, bool) {
	key := normWord(word)
	for _, e := range s.vault.Words() {
		if normWord(e.Word) == key {
			return e, true
		}
	}
	return wshrpc.StudyWordEntry{}, false
}

// WordAdd adds a word by hand: Quick translate's Add to notebook (source lookup, the default, gives the card the tag
// looked up), the Words tab's box (hand), Chat's Add to words (chat) and the Read tab's text (read; all three give it the
// tag "you added", due from the start of the next local day). It refuses a text of more than MaxAddWords words. A word the notebook already has is not
// added again: it is answered as it is with Existed, and nothing changes and no call is made. A new word is saved and
// answered at once, with a words event; the call that fills its English meaning, Vietnamese, part of speech and
// pronunciation (using the sentence, when there is one, to pick the sense) runs after, saves what it found and emits
// words again. A fill that failed is logged and leaves the word with no definition, for the backfill.
func (s *Service) WordAdd(ctx context.Context, d wshrpc.CommandStudyWordAddData) (wshrpc.CommandStudyWordAddRtnData, error) {
	word := strings.Join(strings.Fields(d.Word), " ")
	if word == "" {
		return wshrpc.CommandStudyWordAddRtnData{}, errors.New("study: there is no word to add")
	}
	if len(strings.Fields(word)) > MaxAddWords {
		return wshrpc.CommandStudyWordAddRtnData{}, errors.New(addRefusal)
	}
	switch d.Source {
	case "", wshrpc.StudySource_Lookup, wshrpc.StudySource_Reply, wshrpc.StudySource_Paste, wshrpc.StudySource_Hand, wshrpc.StudySource_Chat,
		wshrpc.StudySource_Read:
	default:
		return wshrpc.CommandStudyWordAddRtnData{}, fmt.Errorf("study: %q is not a source of a word", d.Source)
	}
	if e, have := s.findWord(word); have {
		return wshrpc.CommandStudyWordAddRtnData{Word: e, Existed: true}, nil
	}
	w := wshrpc.StudyWord{Word: word, Vi: strings.TrimSpace(d.Vi), Sentence: strings.TrimSpace(d.Sentence), Source: d.Source}
	var err error
	switch d.Source {
	case "", wshrpc.StudySource_Lookup:
		err = s.vault.AddLookup(w)
	case wshrpc.StudySource_Hand, wshrpc.StudySource_Chat, wshrpc.StudySource_Read:
		var existed bool
		if existed, err = s.vault.AddYouAdded(w); err == nil && existed {
			// another add of the same word got in between: it is theirs to fill
			if e, have := s.findWord(word); have {
				return wshrpc.CommandStudyWordAddRtnData{Word: e, Existed: true}, nil
			}
		}
	default:
		err = s.vault.AddWords([]wshrpc.StudyWord{w})
	}
	if err != nil {
		return wshrpc.CommandStudyWordAddRtnData{}, err
	}
	s.emit(wshrpc.StudyPart_Words, "")
	e, have := s.findWord(word)
	if !have {
		return wshrpc.CommandStudyWordAddRtnData{}, fmt.Errorf("study: %q is not in the notebook after adding it", word)
	}
	if e.Def == "" {
		s.startFill(e.Word, e.Sentence)
	}
	return wshrpc.CommandStudyWordAddRtnData{Word: e}, nil
}

// startFill runs the fill of one word in the background, on a context of its own: the add's call has answered by then.
func (s *Service) startFill(word, sentence string) {
	key := normWord(word)
	s.words.mu.Lock()
	if s.words.filling == nil {
		s.words.filling = map[string]bool{}
	}
	s.words.filling[key] = true
	s.words.wg.Add(1)
	s.words.mu.Unlock()
	go func() {
		defer s.words.wg.Done()
		defer func() {
			s.words.mu.Lock()
			delete(s.words.filling, key)
			s.words.mu.Unlock()
		}()
		s.fillWord(word, sentence)
	}()
}

// fillWord asks the model for the meaning of a word just added and saves it. Nothing here fails the add: a failed call is
// logged, and the word keeps no definition until the backfill finds it.
func (s *Service) fillWord(word, sentence string) {
	ctx, cancel := context.WithTimeout(context.Background(), fillTimeout)
	defer cancel()
	got, err := DefineWord(ctx, s.run, word, sentence)
	if err != nil {
		log.Printf("[study] filling the meaning of %q: %v", word, err)
		return
	}
	saved, err := s.vault.SaveFills([]wshrpc.StudyWord{got})
	if err != nil {
		log.Printf("[study] saving the meaning of %q: %v", word, err)
		return
	}
	if saved > 0 {
		s.emit(wshrpc.StudyPart_Words, "")
	}
}

// pendingDefs are the words that have no definition and are not the backfill's to ask for now: not one whose own fill is
// on its way, and not one this run already asked for (tried). The caller holds s.words.mu.
func (s *Service) pendingDefs(words []wshrpc.StudyWordEntry, tried map[string]bool) []wshrpc.StudyWordEntry {
	var out []wshrpc.StudyWordEntry
	for _, w := range words {
		key := normWord(w.Word)
		if w.Def == "" && key != "" && !s.words.filling[key] && !tried[key] {
			out = append(out, w)
		}
	}
	return out
}

// startBackfill starts the backfill when none is running, the last one did not fail (or leave a word out) less than
// backfillRetry ago, and some word has no definition.
func (s *Service) startBackfill(words []wshrpc.StudyWordEntry) {
	s.words.mu.Lock()
	defer s.words.mu.Unlock()
	if s.words.running || s.now().Before(s.words.retryAt) || len(s.pendingDefs(words, nil)) == 0 {
		return
	}
	s.words.running = true
	s.words.wg.Add(1)
	go s.backfill()
}

// backfill fills the English definitions of the words that have none: batches of defineBatchSize, one call each, one batch
// at a time, each saved and published when it answers. A batch that fails ends it, and so does one with no usable line:
// the next start is backfillRetry later. A word the model left out of its answer is asked for once in a run, and a run
// that left one waits backfillRetry too, so the words events a run makes do not start the next one for ever.
func (s *Service) backfill() {
	defer s.words.wg.Done()
	defer func() {
		s.words.mu.Lock()
		s.words.running = false
		s.words.mu.Unlock()
	}()
	retryLater := func() {
		s.words.mu.Lock()
		s.words.retryAt = s.now().Add(backfillRetry)
		s.words.mu.Unlock()
	}
	tried := map[string]bool{}
	incomplete := false
	for {
		words := s.vault.Words() // read before the lock: it is a file read
		s.words.mu.Lock()
		pending := s.pendingDefs(words, tried)
		s.words.mu.Unlock()
		if len(pending) == 0 {
			break
		}
		if len(pending) > defineBatchSize {
			pending = pending[:defineBatchSize]
		}
		items := make([]defineItem, 0, len(pending))
		for _, w := range pending {
			tried[normWord(w.Word)] = true
			items = append(items, defineItem{Word: w.Word, Sentence: w.Sentence})
		}
		ctx, cancel := context.WithTimeout(context.Background(), fillTimeout)
		got, err := DefineBatch(ctx, s.run, items)
		cancel()
		var saved int
		if err == nil {
			saved, err = s.vault.SaveFills(got)
		}
		if err != nil {
			log.Printf("[study] filling the meanings of %d words: %v", len(items), err)
			retryLater()
			return
		}
		if saved > 0 {
			s.emit(wshrpc.StudyPart_Words, "")
		}
		if len(got) < len(items) {
			incomplete = true
		}
	}
	if incomplete {
		retryLater()
	}
}
