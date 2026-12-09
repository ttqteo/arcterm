// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"embed"
	"encoding/json"
	"log"
	"sync"
)

// The word lists (spec 2026-12-09-study-tips-design.md, decision 21): data files that ship inside wavesrv, which a day's
// list of new words falls back on when the notebook has too few New words. No model is called to make them. Each is a
// pkg/study/decks/<name>.json of {"name", "title", "words": [{"word", "vi", "pos", "ipa", "sentence"}]}: the sentence holds
// the word as written (case aside) so the review card can bold it, the IPA is between slashes, and no word is in two lists.
// TestDecksWellFormed holds every file to that.

//go:embed decks/*.json
var decksFS embed.FS

// deckNames are the lists in the order a day's list takes from them (the list picked by the day number first, the others
// after it, each in file order): the office and technical words, the academic ones (IELTS), the interview ones.
var deckNames = []string{"office", "academic", "interview"}

// DeckWord is one word of a word list.
type DeckWord struct {
	Word     string `json:"word"`
	Vi       string `json:"vi"`
	Pos      string `json:"pos"`
	Ipa      string `json:"ipa"`
	Sentence string `json:"sentence"`
}

// Deck is one word list: Name is its file's name, Title what it is called.
type Deck struct {
	Name  string     `json:"name"`
	Title string     `json:"title"`
	Words []DeckWord `json:"words"`
}

// loadDecks reads the embedded lists once. A file that does not parse is logged and left out, so one bad list costs the
// day's list its fallback words and nothing else; TestDecksWellFormed is what keeps that from shipping.
var loadDecks = sync.OnceValue(func() []Deck {
	var decks []Deck
	for _, name := range deckNames {
		raw, err := decksFS.ReadFile("decks/" + name + ".json")
		if err != nil {
			log.Printf("[study] the %s word list: %v", name, err)
			continue
		}
		var d Deck
		if err := json.Unmarshal(raw, &d); err != nil {
			log.Printf("[study] the %s word list does not parse: %v", name, err)
			continue
		}
		decks = append(decks, d)
	}
	return decks
})

// Decks is the embedded word lists, office then academic then interview. The lists are shared: a caller does not change
// them.
func Decks() []Deck {
	return loadDecks()
}
