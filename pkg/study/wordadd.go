// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// Reading the notebook and adding a word to it by hand: the Words tab's + Add word box, Chat's Add to words and Quick
// translate's Add to notebook (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decisions 1 to 3).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// wordsBg is the state of the background work the notebook starts on its own (the English definitions of the words that
// have none, and the fill of a word just added). Nothing is in it yet; a later task fills it, under mu.
type wordsBg struct {
	mu sync.Mutex
}

// Words is the notebook and the mistakes the person keeps making (all of them, most repeated first; the Notebook tab shows
// the ones met more than once).
func (s *Service) Words() wshrpc.CommandStudyWordsRtnData {
	s.ensureDaily()
	return wshrpc.CommandStudyWordsRtnData{Words: s.vault.Words(), Mistakes: s.vault.MistakeCounts(0)}
}

// WordAdd adds a word by hand: Quick translate's Add to notebook (source lookup, the default, gives the card the tag
// looked up), the Words tab's box (hand) and Chat's Add to words (chat). It answers the card as the notebook has it, which
// keeps what an earlier card of the word had, and Existed when the notebook already had the word before this call.
func (s *Service) WordAdd(ctx context.Context, d wshrpc.CommandStudyWordAddData) (wshrpc.CommandStudyWordAddRtnData, error) {
	word := strings.Join(strings.Fields(d.Word), " ")
	if word == "" {
		return wshrpc.CommandStudyWordAddRtnData{}, errors.New("study: there is no word to add")
	}
	existed := false
	for _, e := range s.vault.Words() {
		if normWord(e.Word) == normWord(word) {
			existed = true
			break
		}
	}
	w := wshrpc.StudyWord{Word: word, Vi: strings.TrimSpace(d.Vi), Sentence: strings.TrimSpace(d.Sentence), Source: d.Source}
	var err error
	switch d.Source {
	case "", wshrpc.StudySource_Lookup:
		err = s.vault.AddLookup(w)
	case wshrpc.StudySource_Reply, wshrpc.StudySource_Paste, wshrpc.StudySource_Hand, wshrpc.StudySource_Chat:
		err = s.vault.AddWords([]wshrpc.StudyWord{w})
	default:
		err = fmt.Errorf("study: %q is not a source of a word", d.Source)
	}
	if err != nil {
		return wshrpc.CommandStudyWordAddRtnData{}, err
	}
	s.emit(wshrpc.StudyPart_Words, "")
	for _, e := range s.vault.Words() {
		if normWord(e.Word) == normWord(word) {
			return wshrpc.CommandStudyWordAddRtnData{Word: e, Existed: existed}, nil
		}
	}
	return wshrpc.CommandStudyWordAddRtnData{}, fmt.Errorf("study: %q is not in the notebook after adding it", word)
}
