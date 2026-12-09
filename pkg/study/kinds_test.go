// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"slices"
	"testing"
	"time"
)

func TestKindsIDsAreTheEightOfTheSpec(t *testing.T) {
	want := []string{"article", "plural", "third-s", "tense", "literal", "preposition", "word-order", "other"}
	if got := KindIDs(); !slices.Equal(got, want) {
		t.Errorf("KindIDs() = %v, want %v", got, want)
	}
	// the list handed out is a copy: a caller that sorts or edits it does not change the next caller's
	ids := KindIDs()
	ids[0] = "changed"
	if KindIDs()[0] != "article" {
		t.Error("KindIDs() hands out its own backing array")
	}
}

func TestKindsCategorize(t *testing.T) {
	// each id maps to itself
	for _, id := range KindIDs() {
		if got := CategorizeKind(id); got != id {
			t.Errorf("CategorizeKind(%q) = %q, want itself", id, got)
		}
	}
	cases := []struct{ in, want string }{
		// the examples of the spec's decision 2
		{"missing the", "article"},
		{"past tense in stories", "tense"},
		{"is + verb", "literal"},
		{"subject-verb agreement", "third-s"},
		// the labels haiku wrote before the fixed list, in other spellings
		{"Missing the", "article"},
		{"  missing   THE  ", "article"},
		{"articles", "article"},
		{"a/an", "article"},
		{"a vs the", "article"},
		{"plural nouns", "plural"},
		{"countable vs uncountable", "plural"},
		{"third-person -s", "third-s"},
		{"3rd person singular", "third-s"},
		{"subject verb agreement", "third-s"},
		{"verb tense", "tense"},
		{"present perfect", "tense"},
		{"irregular verbs", "tense"},
		{"Is + Verb", "literal"},
		{"am + verb", "literal"},
		{"word-for-word translation", "literal"},
		{"literal translation from Vietnamese", "literal"},
		{"there is / has", "literal"},
		{"wrong preposition", "preposition"},
		{"in/on/at", "preposition"},
		{"in vs on", "preposition"},
		{"prepositions", "preposition"},
		{"word order", "word-order"},
		{"adjective order", "word-order"},
		// no keyword, so other
		{"modal verbs", "other"},
		{"politeness", "other"},
		{"banana", "other"},
		{"", "other"},
		{"   ", "other"},
	}
	for _, c := range cases {
		if got := CategorizeKind(c.in); got != c.want {
			t.Errorf("CategorizeKind(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestKindsCategorizeIsStable(t *testing.T) {
	// a kind already categorized, or categorized twice, stays where it is: the log is categorized on write and again on read
	for _, in := range []string{"missing the", "past tense in stories", "is + verb", "subject-verb agreement", "modal verbs", ""} {
		once := CategorizeKind(in)
		if twice := CategorizeKind(once); twice != once {
			t.Errorf("CategorizeKind(CategorizeKind(%q)) = %q, want %q", in, twice, once)
		}
	}
}

func TestKindsLabel(t *testing.T) {
	want := map[string]string{
		"article":     "Articles (a/the)",
		"plural":      "Plurals",
		"third-s":     "Third-person -s",
		"tense":       "Tense",
		"literal":     "Word-for-word translation",
		"preposition": "Prepositions",
		"word-order":  "Word order",
		"other":       "Other",
	}
	for id, label := range want {
		if got := KindLabel(id); got != label {
			t.Errorf("KindLabel(%q) = %q, want %q", id, got, label)
		}
	}
	// free text is categorized first, so an old row still reads as a label; text no kind claims reads as Other
	if got := KindLabel("missing the"); got != "Articles (a/the)" {
		t.Errorf("KindLabel(%q) = %q, want the article label", "missing the", got)
	}
	if got := KindLabel("banana"); got != "Other" {
		t.Errorf("KindLabel(%q) = %q, want Other", "banana", got)
	}
}

func TestKindsNormKindIsCategorizeKind(t *testing.T) {
	for _, in := range []string{"Missing the", "past tense", "", "something else", "third-s"} {
		if got, want := normKind(in), CategorizeKind(in); got != want {
			t.Errorf("normKind(%q) = %q, want CategorizeKind's %q", in, got, want)
		}
	}
}

func TestKindsAggregateGroupsOldFreeTextUnderTheIds(t *testing.T) {
	loc := time.UTC
	base := time.Date(2026, time.December, 8, 9, 0, 0, 0, loc)
	rows := []mistakeRow{
		{Ts: base.UnixMilli(), Kind: "missing the", Wrong: "fix bug", Right: "fix the bug"},
		{Ts: base.Add(time.Minute).UnixMilli(), Kind: "Missing the", Wrong: "run test", Right: "run the test"},
		{Ts: base.Add(2 * time.Minute).UnixMilli(), Kind: "article", Wrong: "have error", Right: "have an error"},
		{Ts: base.Add(3 * time.Minute).UnixMilli(), Kind: "is + verb", Wrong: "is fail", Right: "is failing"},
		{Ts: base.Add(4 * time.Minute).UnixMilli(), Kind: "politeness", Wrong: "give me", Right: "could you give me"},
	}
	weekFrom := time.Date(2026, time.December, 7, 0, 0, 0, 0, loc)
	got := aggregate(rows, loc, time.Time{}, weekFrom, weekFrom.AddDate(0, 0, 7))
	if len(got) != 3 {
		t.Fatalf("aggregate = %+v, want 3 groups (article, literal, other)", got)
	}
	if got[0].Kind != "article" || got[0].Total != 3 || got[0].Week != 3 {
		t.Errorf("first group = %+v, want article 3 times", got[0])
	}
	byKind := map[string]int{}
	for _, c := range got {
		byKind[c.Kind] = c.Total
	}
	if byKind["literal"] != 1 || byKind["other"] != 1 {
		t.Errorf("groups = %v, want literal 1 and other 1", byKind)
	}
}

func TestKindsAggregateKeepsTheNewestWrongAndRight(t *testing.T) {
	loc := time.UTC
	base := time.Date(2026, time.December, 8, 9, 0, 0, 0, loc)
	rows := []mistakeRow{
		{Ts: base.Add(time.Hour).UnixMilli(), Kind: "tense", Wrong: " it crash ", Right: " it crashed "}, // the newest, padded
		{Ts: base.UnixMilli(), Kind: "tense", Wrong: "it fail", Right: "it failed"},
	}
	got := aggregate(rows, loc, time.Time{}, base, base.AddDate(0, 0, 7))
	if len(got) != 1 {
		t.Fatalf("aggregate = %+v, want one group", got)
	}
	g := got[0]
	if g.Wrong != "it crash" || g.Right != "it crashed" {
		t.Errorf("Wrong/Right = %q / %q, want the newest row's, trimmed", g.Wrong, g.Right)
	}
	if g.Example != "it crash → it crashed" {
		t.Errorf("Example = %q, want the newest row as wrong → right", g.Example)
	}
}
