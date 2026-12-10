// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"strings"
	"testing"
)

// maxDefWords is the longest a list word's definition may be ("at most ~14 words", plus a little room for a word that
// needs one more).
const maxDefWords = 16

func TestDecksComeInTheOrderOfTheSpec(t *testing.T) {
	var names []string
	for _, d := range Decks() {
		names = append(names, d.Name)
	}
	if got := strings.Join(names, ","); got != "office,academic,interview" {
		t.Errorf("Decks() names = %q, want office,academic,interview", got)
	}
}

// TestDecksWellFormed is the check the word lists keep passing as they grow: every word has its seven fields, its IPA
// between slashes, its sentence holds the word (case aside, so the review card can bold it), its definition is short and
// does not hold the word itself, its synonym is not the word, and no word is in two lists.
func TestDecksWellFormed(t *testing.T) {
	decks := Decks()
	if len(decks) != 3 {
		t.Fatalf("Decks() has %d lists, want 3", len(decks))
	}
	seen := map[string]string{} // normalized word -> the list that has it
	for _, d := range decks {
		if strings.TrimSpace(d.Name) == "" || strings.TrimSpace(d.Title) == "" {
			t.Errorf("list %+v has no name or no title", d)
		}
		if len(d.Words) == 0 {
			t.Errorf("list %q has no words", d.Name)
		}
		for _, w := range d.Words {
			where := d.Name + ": " + w.Word
			for field, val := range map[string]string{"word": w.Word, "vi": w.Vi, "pos": w.Pos, "ipa": w.Ipa, "sentence": w.Sentence, "def": w.Def, "syn": w.Syn} {
				if strings.TrimSpace(val) == "" {
					t.Errorf("%s has no %s", where, field)
				}
			}
			if strings.EqualFold(strings.TrimSpace(w.Syn), strings.TrimSpace(w.Word)) {
				t.Errorf("%s: the synonym %q is the word itself", where, w.Syn)
			}
			if strings.TrimSpace(w.Def) != "" && strings.Contains(strings.ToLower(w.Def), strings.ToLower(strings.TrimSpace(w.Word))) {
				t.Errorf("%s: the definition %q holds the word itself", where, w.Def)
			}
			if n := len(strings.Fields(w.Def)); n > maxDefWords {
				t.Errorf("%s: the definition has %d words, want at most %d", where, n, maxDefWords)
			}
			if len(w.Ipa) < 3 || !strings.HasPrefix(w.Ipa, "/") || !strings.HasSuffix(w.Ipa, "/") {
				t.Errorf("%s: ipa %q is not between slashes", where, w.Ipa)
			}
			if !strings.Contains(strings.ToLower(w.Sentence), strings.ToLower(w.Word)) {
				t.Errorf("%s: the sentence %q does not hold the word", where, w.Sentence)
			}
			key := normWord(w.Word)
			if other, dup := seen[key]; dup {
				t.Errorf("%s is also in the %q list", where, other)
			}
			seen[key] = d.Name
		}
	}
}

// TestDecksSizes keeps each list at "about 150 words" (spec D21): a list that drifts under 140 is too thin to fill the
// days from, one over 160 is more than the person is meant to carry.
func TestDecksSizes(t *testing.T) {
	const minWords, maxWords = 140, 160
	for _, d := range Decks() {
		if n := len(d.Words); n < minWords || n > maxWords {
			t.Errorf("list %q has %d words, want %d to %d", d.Name, n, minWords, maxWords)
		}
	}
}

func TestDecksReturnsTheSameListsEachCall(t *testing.T) {
	a, b := Decks(), Decks()
	if len(a) != len(b) || a[0].Words[0] != b[0].Words[0] {
		t.Errorf("two calls of Decks() differ: %d lists then %d", len(a), len(b))
	}
}
