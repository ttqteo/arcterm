// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import "testing"

// The Config's two seams a later piece of study mode reads through the Service: the English hours setting and the word
// lists. They are unexported on the Service, so these tests are in the package itself.

func TestConfigHoursReadsTheSetting(t *testing.T) {
	setting := "mon-sat 08:30-17:30"
	s := New(Config{VaultDir: t.TempDir(), MachineDir: t.TempDir(), Hours: func() string { return setting }})
	if got := s.hours(); got != "mon-sat 08:30-17:30" {
		t.Errorf("hours() = %q, want the setting", got)
	}
	setting = "off" // read again on each call, so a change of the setting needs no restart
	if got := s.hours(); got != "off" {
		t.Errorf("hours() after the setting changed = %q, want off", got)
	}
}

func TestConfigHoursWithNoSettingFuncReadsEmpty(t *testing.T) {
	s := New(Config{VaultDir: t.TempDir(), MachineDir: t.TempDir()})
	if s.hours == nil {
		t.Fatal("a Service with no Hours func has a nil hours: its readers would need a nil check")
	}
	if got := s.hours(); got != "" {
		t.Errorf("hours() = %q, want empty (the default hours)", got)
	}
}

func TestConfigDecksNilMeansTheEmbeddedLists(t *testing.T) {
	s := New(Config{VaultDir: t.TempDir(), MachineDir: t.TempDir()})
	got := s.decks()
	if len(got) != 3 || got[0].Name != "office" || got[1].Name != "academic" || got[2].Name != "interview" {
		t.Errorf("decks() = %+v, want the embedded lists office, academic, interview", got)
	}
}

func TestConfigDecksFuncIsUsedAsItIs(t *testing.T) {
	mine := []Deck{{Name: "mine", Title: "Mine", Words: []DeckWord{{Word: "borrow"}}}}
	s := New(Config{VaultDir: t.TempDir(), MachineDir: t.TempDir(), Decks: func() []Deck { return mine }})
	if got := s.decks(); len(got) != 1 || got[0].Name != "mine" {
		t.Errorf("decks() = %+v, want the Config's own list", got)
	}
	// a Decks func that answers nothing is no lists, not the embedded ones: this is how a test keeps the lists' words out
	none := New(Config{VaultDir: t.TempDir(), MachineDir: t.TempDir(), Decks: func() []Deck { return nil }})
	if got := none.decks(); len(got) != 0 {
		t.Errorf("decks() = %+v, want none", got)
	}
}
