// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// useItTimeout is how long the one correction call may take: the person waits at a card for it.
const useItTimeout = 30 * time.Second

// UseIt is the sentence a person writes at a Words review card with the word they just graded (spec
// 2026-12-09-study-tips-design.md, decision 13): one headless call corrects it with the prompt of a message of theirs, at
// their level and whatever the toggle says, since they asked for it by typing. A right use of the word is tagged "you
// wrote it" and the word's review is left as it is. The fixes go to the mistake log and carry the tip mode of their kind;
// no day counter moves, as a sentence at a card is no study message. An empty word or sentence, a word the notebook does
// not have, a failed call and an answer with nothing to draw are errors; the first two cost no call.
//
// A fix log, a tip counter or a tag that fails to write is logged and does not take the correction away from the person
// who waited for it; a failed tag only means Used is false, since Used says the word gained the tag.
func (s *Service) UseIt(ctx context.Context, d wshrpc.CommandStudyUseItData) (wshrpc.CommandStudyUseItRtnData, error) {
	var none wshrpc.CommandStudyUseItRtnData
	word, sentence := normWord(d.Word), strings.TrimSpace(d.Sentence)
	if word == "" || sentence == "" {
		return none, errors.New("study: a sentence needs the word and the sentence written with it")
	}
	if !s.vault.hasWord(word) {
		return none, fmt.Errorf("study: %q is not in the notebook", d.Word)
	}

	system, prompt := BuildCall(wshrpc.StudyKind_User, sentence, s.vaultState().Level)
	cctx, cancel := context.WithTimeout(ctx, useItTimeout)
	defer cancel()
	answer, err := s.run(cctx, system, prompt)
	if err != nil {
		return none, fmt.Errorf("study: correcting the sentence: %w", err)
	}
	note, ok := ParseNote(wshrpc.StudyKind_User, answer)
	if !ok {
		return none, errors.New("study: the correction call returned nothing to draw")
	}

	fixes := s.markFixes(note.Fixes)
	if err := s.vault.LogMistakes(fixes); err != nil {
		log.Printf("[study] logging the mistakes of a use-it sentence: %v", err)
	}
	used := note.Verdict != wshrpc.StudyVerdict_Vi && usedRight(word, sentence, fixes)
	if used {
		added, err := s.vault.tagWroteIt(word)
		switch {
		case err != nil:
			log.Printf("[study] tagging %q as written right: %v", word, err)
			used = false
		case added:
			s.emit(wshrpc.StudyPart_Words, "")
		}
	}
	return wshrpc.CommandStudyUseItRtnData{Verdict: note.Verdict, Better: note.Better, Good: note.Good, Fixes: fixes, Used: used}, nil
}

// markFixes is the fixes with their kinds as ids and the tip mode TipModes answers for each kind. A tip counter that fails
// leaves the fixes without a tip. A list with no fix is no call, since TipModes counts the kinds it is given.
func (s *Service) markFixes(fixes []wshrpc.StudyFix) []wshrpc.StudyFix {
	if len(fixes) == 0 {
		return fixes
	}
	out := make([]wshrpc.StudyFix, len(fixes))
	var kinds []string
	seen := map[string]bool{}
	for i, f := range fixes {
		f.Kind = normKind(f.Kind)
		out[i] = f
		if !seen[f.Kind] {
			seen[f.Kind] = true
			kinds = append(kinds, f.Kind)
		}
	}
	modes, err := s.vault.TipModes(kinds)
	if err != nil {
		log.Printf("[study] counting the tips of a use-it sentence: %v", err)
		return out
	}
	for i := range out {
		out[i].Tip = modes[out[i].Kind]
	}
	return out
}

// usedRight says whether the person wrote word right in sentence: it is there as a whole word or phrase, in any case and
// whatever the spaces between its words, and sits in none of the fixes' wrong spans. word is already normWord'ed.
func usedRight(word, sentence string, fixes []wshrpc.StudyFix) bool {
	if !containsWord(normWord(sentence), word) {
		return false
	}
	for _, f := range fixes {
		if containsWord(normWord(f.Wrong), word) {
			return false
		}
	}
	return true
}

// hasWord says whether the notebook has this word (already normWord'ed).
func (v Vault) hasWord(word string) bool {
	for _, r := range v.readWords() {
		if normWord(r.Word) == word {
			return true
		}
	}
	return false
}

// tagWroteIt gives the word the tag "you wrote it" and nothing else: no review, no credited day (that is CreditUse, which
// schedules a Good review a use at a card must not). It says whether it added the tag; a word that has it already, or
// the notebook lacks, writes nothing, and the latter is an error.
func (v Vault) tagWroteIt(word string) (bool, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	recs := v.readWords()
	key := normWord(word)
	for i := range recs {
		if normWord(recs[i].Word) != key {
			continue
		}
		if hasTag(recs[i].Tags, TagYouWroteIt) {
			return false, nil
		}
		recs[i].Tags = addTag(recs[i].Tags, TagYouWroteIt)
		if err := v.writeWords(recs); err != nil {
			return false, err
		}
		return true, nil
	}
	return false, fmt.Errorf("study: %q is not in the notebook", word)
}
