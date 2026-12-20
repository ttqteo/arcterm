// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// dailyEnv is a Service over a temp vault whose word lists are the test's own, so what a day's list takes from them is
// known; a second Service over the same dirs is a restart or the other machine.
type dailyEnv struct {
	svc    *Service
	vault  Vault
	clock  *testClock
	events *svcEvents
	dir    string
}

func newDailyEnv(t *testing.T, decks []Deck) *dailyEnv {
	t.Helper()
	e := &dailyEnv{clock: &testClock{t: at(2026, time.December, 9, 10, 0)}, events: &svcEvents{}, dir: t.TempDir()}
	e.vault = Vault{Dir: e.dir, Now: e.clock.Now}
	e.svc = New(Config{
		VaultDir:   e.dir,
		MachineDir: t.TempDir(),
		Decks:      func() []Deck { return decks },
		Run: func(ctx context.Context, system, prompt string) (string, error) {
			// the English meaning of a word (the fill of a word just added, the notebook's backfill of the words that have
			// none) is asked of a learner's dictionary: it has no model here and the words stay as they are; any other
			// call is not the words of the day's
			if strings.Contains(system, "learner's dictionary") {
				return "", fmt.Errorf("no model in this test")
			}
			t.Error("a words-of-the-day test made a model call")
			return "", nil
		},
		Publish: e.events.add,
		Now:     e.clock.Now,
	})
	return e
}

func (e *dailyEnv) state(t *testing.T) wshrpc.StudyState {
	t.Helper()
	st, err := e.svc.State(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return st
}

func (e *dailyEnv) listPath(date string) string { return filepath.Join(e.dir, "daily", date+".json") }

func (e *dailyEnv) words(t *testing.T) map[string]wshrpc.StudyWordEntry {
	t.Helper()
	out := map[string]wshrpc.StudyWordEntry{}
	for _, w := range e.svc.Words().Words {
		out[w.Word] = w
	}
	return out
}

// seed puts n New words named <prefix>01 … into the notebook, one minute apart (so the older ones were added first).
func (e *dailyEnv) seed(t *testing.T, prefix string, n int) []string {
	t.Helper()
	var names []string
	for i := 1; i <= n; i++ {
		name := fmt.Sprintf("%s%02d", prefix, i)
		if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: name, Vi: "nghĩa " + name, Source: wshrpc.StudySource_Reply}}); err != nil {
			t.Fatal(err)
		}
		names = append(names, name)
		e.clock.t = e.clock.t.Add(time.Minute)
	}
	return names
}

// seenTimes brings a word back n times, the way a second reply that has it does.
func (e *dailyEnv) seenTimes(t *testing.T, word string, n int) {
	t.Helper()
	for range n {
		if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: word}}); err != nil {
			t.Fatal(err)
		}
	}
}

func dailyWords(st wshrpc.StudyState) []string {
	var out []string
	for _, d := range st.Daily {
		out = append(out, d.Word)
	}
	return out
}

// testDeck is a word list of n words named <name>-01 …, each with the five fields.
func testDeck(name string, n int) Deck {
	d := Deck{Name: name, Title: strings.ToUpper(name)}
	for i := 1; i <= n; i++ {
		w := fmt.Sprintf("%s-%02d", name, i)
		d.Words = append(d.Words, DeckWord{Word: w, Vi: "nghĩa " + w, Pos: "noun", Ipa: "/" + w + "/", Sentence: "We use " + w + " every day.",
			Def: "a thing the test calls " + w, Syn: "like " + w})
	}
	return d
}

// A list word that a day's list adds to the notebook brings its English definition and synonym with it, and the day's
// words on Today carry the definition: the list word's own, and a notebook word's once it has been filled.
func TestDailyListWordsCarryTheirEnglishMeaning(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	// a word the notebook already has, with its definition filled, is taken before the list words
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "runbook", Vi: "sổ tay xử lý sự cố", Def: "a guide for fixing a known problem", Syn: "playbook", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	// and one that has no definition yet shows none, rather than the Vietnamese in its place
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "flaky", Vi: "không ổn định", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}

	st := e.state(t)
	byWord := map[string]wshrpc.StudyDailyWord{}
	for _, d := range st.Daily {
		byWord[d.Word] = d
	}
	if got := byWord["office-01"]; got.Def != "a thing the test calls office-01" || got.Vi != "nghĩa office-01" {
		t.Errorf("Daily word office-01 = %+v, want the list word's definition and its Vietnamese", got)
	}
	if got := byWord["runbook"]; got.Def != "a guide for fixing a known problem" {
		t.Errorf("Daily word runbook = %+v, want the definition the notebook holds", got)
	}
	if got := byWord["flaky"]; got.Def != "" || got.Vi != "không ổn định" {
		t.Errorf("Daily word flaky = %+v, want no definition and its Vietnamese", got)
	}

	w := e.words(t)["office-01"]
	if w.Def != "a thing the test calls office-01" || w.Syn != "like office-01" || w.Source != wshrpc.StudySource_List {
		t.Errorf("office-01 in the notebook = %+v, want the deck's definition and synonym on a list word", w)
	}
	// the notebook words a list did not bring are left as they were
	if got := e.words(t)["runbook"]; got.Def != "a guide for fixing a known problem" || got.Syn != "playbook" {
		t.Errorf("runbook in the notebook = %+v, want its own definition and synonym untouched", got)
	}
}

// 2026-12-09 is day 20796 since the epoch, 20796 % 3 = 0: the first of three lists.
func TestDailyFillsAnEmptyNotebookFromTheDaysDeck(t *testing.T) {
	decks := []Deck{testDeck("office", 12), testDeck("academic", 12), testDeck("interview", 12)}
	e := newDailyEnv(t, decks)
	// a word of the day's deck the notebook already has (and has reviewed) is skipped
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "office-02"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.vault.Review("office-02", wshrpc.StudyGrade_Good); err != nil {
		t.Fatal(err)
	}

	st := e.state(t)
	want := []string{"office-01"}
	for i := 3; i <= 11; i++ {
		want = append(want, fmt.Sprintf("office-%02d", i))
	}
	if got := dailyWords(st); !reflect.DeepEqual(got, want) {
		t.Fatalf("Daily = %v, want the first ten of the day's deck without the word the notebook has: %v", got, want)
	}
	for _, d := range st.Daily {
		if d.Done || d.Vi != "nghĩa "+d.Word {
			t.Errorf("Daily word %+v: want its meaning and not done", d)
		}
	}
	w := e.words(t)["office-01"]
	if w.Source != wshrpc.StudySource_List || strings.Join(w.Tags, ",") != "word list" || w.Sentence != "We use office-01 every day." ||
		w.Vi != "nghĩa office-01" || w.Pos != "noun" || w.Ipa != "/office-01/" || w.Reps != 0 || w.Due != e.clock.t.UnixMilli() || w.Waiting {
		t.Errorf("office-01 in the notebook = %+v, want source list, tag word list, the deck's sentence, due now", w)
	}
	if got := len(e.vault.Words()); got != 11 {
		t.Errorf("the notebook has %d words, want the reviewed one and the 10 list words", got)
	}
	if got := e.words(t)["office-02"]; got.Source != "" || len(got.Tags) != 0 || got.Reps != 1 {
		t.Errorf("the reviewed deck word was touched: %+v", got)
	}
	if st.Due != 10 {
		t.Errorf("Due = %d, want the 10 list words (the reviewed word is due in 4 days)", st.Due)
	}
}

func TestDailyDecksRotateWithTheDayNumber(t *testing.T) {
	decks := []Deck{testDeck("office", 4), testDeck("academic", 4), testDeck("interview", 4)}
	order := func(first int) []string {
		var names []string
		for i := range 3 {
			names = append(names, decks[(first+i)%3].Name)
		}
		return names
	}
	for _, c := range []struct {
		day   time.Time
		first int
	}{
		{at(2026, time.December, 9, 10, 0), 0}, // day 20796
		{at(2026, time.December, 10, 10, 0), 1},
		{at(2026, time.December, 11, 10, 0), 2},
		{at(2026, time.December, 12, 10, 0), 0},
	} {
		e := newDailyEnv(t, decks)
		e.clock.t = c.day
		var want []string
		for k, name := range order(c.first) {
			take := 4
			if k == 2 {
				take = 2 // 4 + 4 + 2 = ten
			}
			for i := 1; i <= take; i++ {
				want = append(want, fmt.Sprintf("%s-%02d", name, i))
			}
		}
		if got := dailyWords(e.state(t)); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: Daily = %v, want the list picked by the day number first and the others after it: %v", c.day.Format("2006-01-02"), got, want)
		}
	}
}

func TestDailyChoosesTenNewWordsBySeenThenAge(t *testing.T) {
	e := newDailyEnv(t, nil)
	names := e.seed(t, "w", 30)
	// w25 came back 3 times, w28 twice; w10 once, which a word never brought back (0) ties with: a word reads as seen
	// at least once, so w10 goes by age and loses to the older w01 to w08
	e.seenTimes(t, "w25", 3)
	e.seenTimes(t, "w28", 2)
	e.seenTimes(t, "w10", 1)

	st := e.state(t)
	want := []string{"w25", "w28", "w01", "w02", "w03", "w04", "w05", "w06", "w07", "w08"}
	if got := dailyWords(st); !reflect.DeepEqual(got, want) {
		t.Fatalf("Daily = %v, want %v", got, want)
	}
	if st.Due != 10 || st.Words != 30 {
		t.Errorf("State Due = %d, Words = %d, want only the ten due of 30", st.Due, st.Words)
	}
	chosen := map[string]bool{}
	for _, w := range want {
		chosen[w] = true
	}
	waiting := 0
	for _, n := range names {
		w := e.words(t)[n]
		if w.Waiting == chosen[n] {
			t.Errorf("%s: Waiting = %v but chosen = %v", n, w.Waiting, chosen[n])
		}
		if w.Waiting {
			waiting++
		}
	}
	if waiting != 20 {
		t.Errorf("%d words wait, want 20", waiting)
	}
	if ov := e.svc.Overview(context.Background(), wshrpc.CommandStudyOverviewData{Weeks: 4}); ov.Due != 10 {
		t.Errorf("Overview Due = %d, want 10: a waiting word is not due", ov.Due)
	}
	// the wait is not written into the notebook file
	raw, err := os.ReadFile(filepath.Join(e.dir, "words.json"))
	if err != nil || bytes.Contains(raw, []byte("waiting")) {
		t.Errorf("words.json holds the waiting mark (err %v)", err)
	}
	if st.Daily[0].Vi != "nghĩa w25" {
		t.Errorf("Daily[0] = %+v, want the notebook's meaning", st.Daily[0])
	}
}

func TestDailyCarriesWhatIsStillNewFromYesterday(t *testing.T) {
	e := newDailyEnv(t, nil)
	yesterday := e.seed(t, "d", 10)
	st := e.state(t)
	if got := dailyWords(st); !reflect.DeepEqual(got, yesterday) {
		t.Fatalf("yesterday's list = %v, want the ten words", got)
	}
	before, err := os.ReadFile(e.listPath("2026-12-09"))
	if err != nil {
		t.Fatalf("yesterday's list file: %v", err)
	}
	// six are graded, four stay New
	for _, w := range yesterday[:6] {
		if _, err := e.svc.Review(context.Background(), wshrpc.CommandStudyReviewData{Word: w, Grade: wshrpc.StudyGrade_Good}); err != nil {
			t.Fatal(err)
		}
	}
	if got := e.state(t); got.Due != 4 {
		t.Fatalf("Due after six reviews = %d, want the four left", got.Due)
	}

	// the next day: more New words, two of them seen again, which would come before the four if nothing carried
	e.clock.t = at(2026, time.December, 10, 9, 0)
	fresh := e.seed(t, "n", 10)
	e.seenTimes(t, "n09", 2)
	e.seenTimes(t, "n07", 3)
	got := dailyWords(e.state(t))
	want := append(append([]string{}, yesterday[6:]...), "n07", "n09", "n01", "n02", "n03", "n04")
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("today's list = %v, want the four left New from yesterday and then six chosen: %v", got, want)
	}
	if len(got) != 10 {
		t.Errorf("today's list has %d words, never more than 10", len(got))
	}
	after, err := os.ReadFile(e.listPath("2026-12-09"))
	if err != nil || !bytes.Equal(before, after) {
		t.Errorf("yesterday's list changed (err %v)", err)
	}
	// the four fresh words that were not chosen wait; yesterday's graded words are not New and do not
	waiting := map[string]bool{}
	for name, w := range e.words(t) {
		if w.Waiting {
			waiting[name] = true
		}
	}
	for _, n := range []string{fresh[4], fresh[5], fresh[7], fresh[9]} {
		if !waiting[n] {
			t.Errorf("%s should wait for a day's list", n)
		}
	}
	if len(waiting) != 4 {
		t.Errorf("waiting = %v, want n05 n06 n08 n10 only", waiting)
	}
}

func TestDailyCarriesFromTheNewestEarlierListOnly(t *testing.T) {
	e := newDailyEnv(t, nil)
	// a list from a week ago and a newer one, each holding a word the person never graded
	e.seed(t, "x", 2)
	for date, words := range map[string][]string{"2026-12-01": {"x01"}, "2026-12-07": {"x02"}} {
		raw := fmt.Sprintf(`{"date":%q,"words":[%q]}`, date, words[0])
		if err := os.MkdirAll(filepath.Join(e.dir, "daily"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(e.listPath(date), []byte(raw), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// today's list has x02 first (it carries); x01 comes later only because it is a New notebook word
	if got := dailyWords(e.state(t)); !reflect.DeepEqual(got, []string{"x02", "x01"}) {
		t.Errorf("Daily = %v, want the newest earlier list's word first, then the other New word", got)
	}
}

func TestDailyReadsAListAlreadyOnDisk(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	// another machine made today's list: two words, and its own pick of them
	e.seed(t, "k", 5)
	raw := []byte(`{"date":"2026-12-09","words":["k04","k02"]}` + "\n")
	if err := os.MkdirAll(filepath.Join(e.dir, "daily"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(e.listPath("2026-12-09"), raw, 0o644); err != nil {
		t.Fatal(err)
	}
	words := len(e.vault.Words())

	st := e.state(t)
	if got := dailyWords(st); !reflect.DeepEqual(got, []string{"k04", "k02"}) {
		t.Errorf("Daily = %v, want the file's two words as they are", got)
	}
	if st.Due != 2 {
		t.Errorf("Due = %d, want the two on the list", st.Due)
	}
	after, err := os.ReadFile(e.listPath("2026-12-09"))
	if err != nil || !bytes.Equal(after, raw) {
		t.Errorf("the list on disk was rewritten: %q (err %v)", after, err)
	}
	if got := len(e.vault.Words()); got != words {
		t.Errorf("the notebook went from %d to %d words: nothing is added when the list is read", words, got)
	}
	// a restart reads it the same
	again := New(Config{VaultDir: e.dir, MachineDir: t.TempDir(), Decks: func() []Deck { return []Deck{testDeck("office", 12)} }, Now: e.clock.Now})
	if st2, err := again.State(context.Background()); err != nil || !reflect.DeepEqual(dailyWords(st2), []string{"k04", "k02"}) {
		t.Errorf("a second Service reads %v, %v", dailyWords(st2), err)
	}
}

func TestDailyGradingAListWordMarksItDone(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	st := e.state(t)
	if len(st.Daily) != 10 || st.Due != 10 {
		t.Fatalf("Daily %d, Due %d, want ten and ten", len(st.Daily), st.Due)
	}
	if _, err := e.svc.Review(context.Background(), wshrpc.CommandStudyReviewData{Word: "office-03", Grade: wshrpc.StudyGrade_Hard}); err != nil {
		t.Fatal(err)
	}
	st = e.state(t)
	done := 0
	for _, d := range st.Daily {
		if d.Done {
			done++
			if d.Word != "office-03" {
				t.Errorf("%s is done but only office-03 was graded", d.Word)
			}
		}
	}
	if done != 1 || len(st.Daily) != 10 {
		t.Errorf("Daily = %+v, want office-03 done of the same ten", st.Daily)
	}
	if st.Due != 9 {
		t.Errorf("Due = %d, want 9 (a graded word is due when its interval says)", st.Due)
	}
}

func TestDailyIsMadeOnceADayAndAWordAddedLaterWaits(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	first := dailyWords(e.state(t))
	raw, err := os.ReadFile(e.listPath("2026-12-09"))
	if err != nil {
		t.Fatalf("today's list file: %v", err)
	}
	events := len(e.events.list)

	// the person looks a word up later that day: it is New and not on the list, so it waits
	if _, err := e.svc.WordAdd(context.Background(), wshrpc.CommandStudyWordAddData{Word: "flaky", Vi: "không ổn định"}); err != nil {
		t.Fatal(err)
	}
	st := e.state(t)
	if got := dailyWords(st); !reflect.DeepEqual(got, first) {
		t.Errorf("the list changed during the day: %v then %v", first, got)
	}
	if !e.words(t)["flaky"].Waiting || st.Due != 10 || st.Words != 11 {
		t.Errorf("flaky = %+v, Due %d, Words %d: want it waiting and not due", e.words(t)["flaky"], st.Due, st.Words)
	}
	again, err := os.ReadFile(e.listPath("2026-12-09"))
	if err != nil || !bytes.Equal(raw, again) {
		t.Errorf("the list file was rewritten (err %v)", err)
	}
	for _, d := range e.events.list[events:] {
		if d.Part == wshrpc.StudyPart_State || d.Part == wshrpc.StudyPart_Overview {
			// only WordAdd's own words event is expected after the list exists
			t.Errorf("a second read of the day published %+v", d)
		}
	}

	// the ten are all graded by tomorrow, so nothing carries: flaky is a New notebook word and comes before the deck's words,
	// which then give what the notebook does not have (the one deck of twelve has office-11 and office-12 left)
	for _, w := range first {
		if _, err := e.svc.Review(context.Background(), wshrpc.CommandStudyReviewData{Word: w, Grade: wshrpc.StudyGrade_Good}); err != nil {
			t.Fatal(err)
		}
	}
	e.clock.t = at(2026, time.December, 10, 8, 0)
	if got, want := dailyWords(e.state(t)), []string{"flaky", "office-11", "office-12"}; !reflect.DeepEqual(got, want) {
		t.Errorf("tomorrow's list = %v, want %v", got, want)
	}
	if e.words(t)["flaky"].Waiting {
		t.Error("flaky still waits on the day it was chosen")
	}
}

// tagWord puts a tag on a notebook word by editing words.json, as the add path of a later task will when it makes one.
func (e *dailyEnv) tagWord(t *testing.T, word, tag string) {
	t.Helper()
	path := filepath.Join(e.dir, "words.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var recs []map[string]any
	if err := json.Unmarshal(raw, &recs); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range recs {
		if r["word"] == word {
			r["tags"] = []string{tag}
			found = true
		}
	}
	if !found {
		t.Fatalf("%q is not in words.json", word)
	}
	raw, err = json.Marshal(recs)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestDailyAWordYouAddedNeverWaitsBehindTheList(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	first := dailyWords(e.state(t))
	if len(first) != 10 {
		t.Fatalf("the day's list = %v, want ten", first)
	}
	// two New words the list does not have: one looked up (tag "looked up"), one the person added (tag "you added")
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "flaky", Source: wshrpc.StudySource_Reply}, {Word: "runbook", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	e.tagWord(t, "flaky", TagLookedUp)
	e.tagWord(t, "runbook", TagYouAdded)
	words := e.words(t)
	if !words["flaky"].Waiting {
		t.Errorf("flaky = %+v, want it waiting behind the list", words["flaky"])
	}
	if words["runbook"].Waiting {
		t.Errorf("runbook = %+v, a word tagged %q waits behind the list", words["runbook"], TagYouAdded)
	}
	if st := e.state(t); st.Due != 11 {
		t.Errorf("Due = %d, want the ten of the list and runbook, not flaky", st.Due)
	}
	if got := dailyWords(e.state(t)); !reflect.DeepEqual(got, first) {
		t.Errorf("the list changed during the day: %v then %v", first, got)
	}
}

func TestDailyMakesNoListWhenThereIsNothingToChoose(t *testing.T) {
	e := newDailyEnv(t, nil)
	st := e.state(t)
	if len(st.Daily) != 0 || st.Due != 0 {
		t.Errorf("an empty notebook and no lists gave Daily %v, Due %d", st.Daily, st.Due)
	}
	if _, err := os.Stat(e.listPath("2026-12-09")); err == nil {
		t.Error("an empty list was written; a word added a moment later would wait for tomorrow")
	}
	// so the first word is not held back, and the next read makes the list with it
	e.seed(t, "a", 1)
	if w := e.words(t)["a01"]; w.Waiting {
		t.Errorf("a01 = %+v, want it due with the list made from it", w)
	}
	if got := dailyWords(e.state(t)); !reflect.DeepEqual(got, []string{"a01"}) {
		t.Errorf("Daily = %v, want a01", got)
	}
}

// The word lists keep a loanword's accents (the interview list's "résumé"). A day's list skips a list word the notebook
// has spelled without them, or with them where the list has none, and one the day's list already took the other way,
// instead of adding it as a second card.
func TestDailySkipsAListWordTheNotebookHasAccentsAside(t *testing.T) {
	interview := testDeck("interview", 12)
	interview.Words = append([]DeckWord{{Word: "résumé", Vi: "sơ yếu lý lịch"}, {Word: "naive", Vi: "ngây thơ"},
		{Word: "café", Vi: "quán cà phê"}, {Word: "cafe", Vi: "quán cà phê"}}, interview.Words...)
	e := newDailyEnv(t, []Deck{interview})
	for _, w := range []string{"resume", "Naïve"} {
		if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: w}}); err != nil {
			t.Fatal(err)
		}
		if _, err := e.vault.Review(w, wshrpc.StudyGrade_Good); err != nil {
			t.Fatal(err)
		}
	}
	before := map[string]wshrpc.StudyWordEntry{}
	for _, w := range e.vault.Words() {
		before[w.Word] = w
	}

	want := []string{"café"}
	for i := 1; i <= 9; i++ {
		want = append(want, fmt.Sprintf("interview-%02d", i))
	}
	if got := dailyWords(e.state(t)); !reflect.DeepEqual(got, want) {
		t.Fatalf("Daily = %v, want the list's words without résumé and naive, which the notebook has, and cafe, "+
			"which the list took as café: %v", got, want)
	}
	words := e.words(t)
	if len(words) != 12 {
		t.Errorf("the notebook has %d words, want resume, Naïve and the 10 list words", len(words))
	}
	for _, w := range []string{"résumé", "naive", "cafe"} {
		if _, have := words[w]; have {
			t.Errorf("the list added %q beside the notebook's own spelling", w)
		}
	}
	for _, w := range []string{"resume", "Naïve"} {
		if got := words[w]; !reflect.DeepEqual(got, before[w]) {
			t.Errorf("%s = %+v after the list was made, want it as it was: %+v", w, got, before[w])
		}
	}
}

// Accents are folded for that skip only: two notebook words that differ in nothing else ("resume" and "résumé") stay two
// cards, each with its own place on a day's list, its own wait and its own due date.
func TestDailyKeepsTwoNotebookWordsThatDifferOnlyInAccentsApart(t *testing.T) {
	e := newDailyEnv(t, nil)
	names := e.seed(t, "w", 9)
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "resume"}}); err != nil {
		t.Fatal(err)
	}
	if got, want := dailyWords(e.state(t)), append(slices.Clone(names), "resume"); !reflect.DeepEqual(got, want) {
		t.Fatalf("Daily = %v, want %v", got, want)
	}
	// the other spelling comes in after the day's list was made: a card of its own, waiting behind the list
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "résumé"}}); err != nil {
		t.Fatal(err)
	}
	words := e.words(t)
	if len(words) != 11 {
		t.Fatalf("the notebook has %d words, want 11: resume and résumé are two cards", len(words))
	}
	if !words["résumé"].Waiting || words["resume"].Waiting {
		t.Errorf("résumé waiting %v, resume waiting %v: want only résumé, which the list does not have, waiting",
			words["résumé"].Waiting, words["resume"].Waiting)
	}
	if st := e.state(t); st.Due != 10 {
		t.Errorf("Due = %d, want the ten of the list and not résumé", st.Due)
	}
	accented := words["résumé"]
	if _, err := e.vault.Review("resume", wshrpc.StudyGrade_Good); err != nil {
		t.Fatal(err)
	}
	words = e.words(t)
	if got := words["resume"]; got.Reps != 1 {
		t.Errorf("resume = %+v, want it reviewed once", got)
	}
	if got := words["résumé"]; !reflect.DeepEqual(got, accented) {
		t.Errorf("résumé = %+v after a review of resume, want it untouched: %+v", got, accented)
	}
	// the next day's list takes résumé as the New notebook word it is, beside the carried words
	e.clock.t = e.clock.t.Add(24 * time.Hour)
	if got, want := dailyWords(e.state(t)), append(slices.Clone(names), "résumé"); !reflect.DeepEqual(got, want) {
		t.Errorf("the next day's Daily = %v, want %v", got, want)
	}
}

func TestDailyPublishesTheDayOnceWhenItIsMade(t *testing.T) {
	e := newDailyEnv(t, []Deck{testDeck("office", 12)})
	e.state(t)
	for _, part := range []string{wshrpc.StudyPart_State, wshrpc.StudyPart_Words, wshrpc.StudyPart_Overview} {
		if n := e.events.count(part, ""); n != 1 {
			t.Errorf("%s events after the list was made = %d, want 1", part, n)
		}
	}
	e.state(t)
	e.svc.Words()
	if n := len(e.events.list); n != 3 {
		t.Errorf("reading again published more: %+v", e.events.list)
	}
}
