// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The tip counter's tests are an external package (study_test) like the other store tests: a Vault on a temp dir.
package study_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
)

func tipcountVault(t *testing.T) (Vault, string) {
	t.Helper()
	dir := t.TempDir()
	clock := &testClock{t: at(2026, time.December, 9, 10, 0)}
	return Vault{Dir: dir, Now: clock.Now}, dir
}

// tipcountShown is the counts tips.json holds, read as the file is written.
func tipcountShown(t *testing.T, dir string) map[string]int {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(dir, "tips.json"))
	if err != nil {
		t.Fatalf("tips.json: %v", err)
	}
	var f struct {
		Shown map[string]int `json:"shown"`
	}
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatalf("tips.json = %q: %v", data, err)
	}
	return f.Shown
}

func tipcountMode(t *testing.T, v Vault, kinds ...string) map[string]string {
	t.Helper()
	modes, err := v.TipModes(kinds)
	if err != nil {
		t.Fatalf("TipModes(%q): %v", kinds, err)
	}
	return modes
}

func TestTipcountTheFirstThreeMessagesOfAKindAreFullThenChip(t *testing.T) {
	v, dir := tipcountVault(t)
	for i, want := range []string{"full", "full", "full", "chip", "chip"} {
		modes := tipcountMode(t, v, "article")
		if len(modes) != 1 || modes["article"] != want {
			t.Fatalf("message %d: modes = %v, want article %s", i+1, modes, want)
		}
	}
	if got := tipcountShown(t, dir); len(got) != 1 || got["article"] != 5 {
		t.Errorf("tips.json = %v, want article 5", got)
	}
}

func TestTipcountCountsOncePerKindPerMessage(t *testing.T) {
	v, dir := tipcountVault(t)
	// two article fixes in one message (the second spelled as free text) and a plural one: one count each
	modes := tipcountMode(t, v, "article", "missing the", "plural")
	if len(modes) != 2 || modes["article"] != "full" || modes["plural"] != "full" {
		t.Errorf("modes = %v, want article and plural, full", modes)
	}
	if got := tipcountShown(t, dir); len(got) != 2 || got["article"] != 1 || got["plural"] != 1 {
		t.Errorf("tips.json = %v, want article 1 and plural 1", got)
	}
	// three more messages with two article fixes each: the fourth message is the first chip
	tipcountMode(t, v, "article", "article")
	tipcountMode(t, v, "article", "article")
	if m := tipcountMode(t, v, "article", "article"); m["article"] != "chip" {
		t.Errorf("the 4th message with an article fix = %v, want chip", m)
	}
	// the kinds are counted apart: plural has been shown once
	if m := tipcountMode(t, v, "plural"); m["plural"] != "full" {
		t.Errorf("the 2nd message with a plural fix = %v, want full", m)
	}
}

func TestTipcountSortsFreeTextIntoItsKindAndAnswersByTheID(t *testing.T) {
	v, dir := tipcountVault(t)
	modes := tipcountMode(t, v, "is + verb", "Subject-Verb Agreement")
	if len(modes) != 2 || modes["literal"] != "full" || modes["third-s"] != "full" {
		t.Errorf("modes = %v, want the ids literal and third-s", modes)
	}
	if got := tipcountShown(t, dir); got["literal"] != 1 || got["third-s"] != 1 || len(got) != 2 {
		t.Errorf("tips.json = %v", got)
	}
}

func TestTipcountOtherHasNoTipAndNoCount(t *testing.T) {
	v, dir := tipcountVault(t)
	for _, kinds := range [][]string{nil, {}, {"other"}, {""}, {"  "}, {"modal verbs", "other"}} {
		modes, err := v.TipModes(kinds)
		if err != nil || modes == nil || len(modes) != 0 {
			t.Errorf("TipModes(%q) = %v, %v, want an empty map that is not nil", kinds, modes, err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "tips.json")); !os.IsNotExist(err) {
		t.Errorf("a message with only other fixes wrote tips.json: %v", err)
	}
	// other beside a kind with a tip: only the kind with the tip is counted
	modes := tipcountMode(t, v, "other", "tense")
	if len(modes) != 1 || modes["tense"] != "full" {
		t.Errorf("modes = %v, want tense only", modes)
	}
	if got := tipcountShown(t, dir); len(got) != 1 || got["tense"] != 1 {
		t.Errorf("tips.json = %v, want tense 1 and no other", got)
	}
}

func TestTipcountIsKeptInTheVaultAndSurvivesARestart(t *testing.T) {
	v, dir := tipcountVault(t)
	tipcountMode(t, v, "preposition")
	tipcountMode(t, v, "preposition")
	// a second Vault on the same folder is the other machine, or a restart: it reads what was counted
	other := Vault{Dir: dir}
	if m := tipcountMode(t, other, "preposition"); m["preposition"] != "full" {
		t.Errorf("the 3rd message = %v, want full", m)
	}
	if m := tipcountMode(t, other, "preposition"); m["preposition"] != "chip" {
		t.Errorf("the 4th message = %v, want chip", m)
	}
	// the file is `{"shown": {"<kind>": n}}`, in the vault's study folder beside the mistake log
	data, err := os.ReadFile(filepath.Join(dir, "tips.json"))
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]map[string]int
	if err := json.Unmarshal(data, &raw); err != nil || len(raw) != 1 || raw["shown"]["preposition"] != 4 {
		t.Errorf("tips.json = %q (%v), want {\"shown\": {\"preposition\": 4}}", data, err)
	}
}

func TestTipcountADamagedFileStartsOverAndIsReplaced(t *testing.T) {
	v, dir := tipcountVault(t)
	if err := os.WriteFile(filepath.Join(dir, "tips.json"), []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	if m := tipcountMode(t, v, "word-order"); m["word-order"] != "full" {
		t.Errorf("a damaged counter = %v, want it read as empty", m)
	}
	if got := tipcountShown(t, dir); got["word-order"] != 1 {
		t.Errorf("tips.json after the write = %v", got)
	}
	// a file with a null or a missing map reads as empty too
	if err := os.WriteFile(filepath.Join(dir, "tips.json"), []byte(`{"shown": null}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if m := tipcountMode(t, v, "word-order"); m["word-order"] != "full" {
		t.Errorf("a null map = %v", m)
	}
}

func TestTipcountConcurrentMessagesAreAllCounted(t *testing.T) {
	v, dir := tipcountVault(t)
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			if _, err := v.TipModes([]string{"article"}); err != nil {
				t.Errorf("TipModes: %v", err)
			}
		})
	}
	wg.Wait()
	if got := tipcountShown(t, dir); got["article"] != 12 {
		t.Errorf("tips.json = %v, want article 12 (no count lost to a race)", got)
	}
}
