// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func wordsOf(t *testing.T, v Vault) map[string]wshrpc.StudyWordEntry {
	t.Helper()
	out := map[string]wshrpc.StudyWordEntry{}
	for _, e := range v.Words() {
		out[e.Word] = e
	}
	return out
}

func TestWordsEmptyNotebookIsAnEmptyListNotNil(t *testing.T) {
	v, _ := newTestVault(t)
	if got := v.Words(); got == nil || len(got) != 0 {
		t.Errorf("a fresh notebook = %#v, want an empty non-nil slice (it goes out as JSON [])", got)
	}
}

func TestWordsAddWordsMakesNewDueCards(t *testing.T) {
	v, clock := newTestVault(t)
	err := v.AddWords([]wshrpc.StudyWord{
		{Word: "flaky", Vi: "không ổn định", Pos: "adj", Ipa: "/ˈfleɪki/", Sentence: "This test is flaky.", Source: wshrpc.StudySource_Reply},
		{Word: "rollback", Source: wshrpc.StudySource_Paste},
	})
	if err != nil {
		t.Fatal(err)
	}
	got := wordsOf(t, v)
	if len(got) != 2 {
		t.Fatalf("notebook = %+v, want 2 words", got)
	}
	f := got["flaky"]
	if f.Vi != "không ổn định" || f.Pos != "adj" || f.Ipa != "/ˈfleɪki/" || f.Sentence != "This test is flaky." || f.Source != wshrpc.StudySource_Reply {
		t.Errorf("flaky lost fields: %+v", f)
	}
	now := clock.t.UnixMilli()
	if f.Added != now || f.Due != now || f.Interval != 0 || f.Strength != 0 || f.Reps != 0 || f.Lapses != 0 {
		t.Errorf("a new card should be added and due now, never reviewed: %+v", f)
	}
	if Stage(f) != StageNew {
		t.Errorf("Stage = %s, want new", Stage(f))
	}
	if got["rollback"].Source != wshrpc.StudySource_Paste {
		t.Errorf("rollback Source = %q", got["rollback"].Source)
	}
}

func TestWordsSurviveAReload(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Sentence: "s"}}); err != nil {
		t.Fatal(err)
	}
	again := Vault{Dir: v.Dir, Now: clock.Now}
	if got := wordsOf(t, again); got["flaky"].Sentence != "s" {
		t.Errorf("notebook after reload = %+v", got)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "words.json")); err != nil {
		t.Errorf("the notebook is not at words.json: %v", err)
	}
}

func TestWordsAddWordsSkipsBlanksAndDuplicates(t *testing.T) {
	v, _ := newTestVault(t)
	err := v.AddWords([]wshrpc.StudyWord{
		{Word: "  "}, {Word: ""}, {Word: "Flaky", Vi: "a"}, {Word: "flaky", Vi: "b"}, {Word: " FLAKY ", Vi: "c"},
	})
	if err != nil {
		t.Fatal(err)
	}
	words := v.Words()
	if len(words) != 1 {
		t.Fatalf("notebook = %+v, want one flaky", words)
	}
	if words[0].Word != "Flaky" || words[0].Vi != "a" {
		t.Errorf("the first spelling and meaning stay: %+v", words[0])
	}
}

func TestWordsAnExistingWordOnlyGainsWhatItLacked(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Vi: "không ổn định", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	clock.t = clock.t.Add(time.Hour)
	err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Vi: "khác", Sentence: "The suite is flaky.", Source: wshrpc.StudySource_Paste}})
	if err != nil {
		t.Fatal(err)
	}
	f := wordsOf(t, v)["flaky"]
	if f.Sentence != "The suite is flaky." {
		t.Errorf("Sentence = %q, want the newer sentence since it had none", f.Sentence)
	}
	if f.Vi != "không ổn định" || f.Source != wshrpc.StudySource_Reply {
		t.Errorf("an existing meaning and source must stay: %+v", f)
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Sentence: "A third one."}}); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Sentence; got != "The suite is flaky." {
		t.Errorf("Sentence = %q, a sentence it already had must stay", got)
	}
}

func TestWordsAddingAgainKeepsTheReviewState(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	before, err := v.Review("flaky", wshrpc.StudyGrade_Good)
	if err != nil {
		t.Fatal(err)
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Sentence: "s"}}); err != nil {
		t.Fatal(err)
	}
	after := wordsOf(t, v)["flaky"]
	if after.Due != before.Due || after.Strength != before.Strength || after.Reps != before.Reps {
		t.Errorf("adding a word again reset its review: before %+v, after %+v", before, after)
	}
}

func TestWordsAddLookupTagsItLookedUp(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddLookup(wshrpc.StudyWord{Word: "trade-off", Vi: "sự đánh đổi"}); err != nil {
		t.Fatal(err)
	}
	f := wordsOf(t, v)["trade-off"]
	if f.Source != wshrpc.StudySource_Lookup {
		t.Errorf("Source = %q, want lookup", f.Source)
	}
	if TagLookedUp != "looked up" || len(f.Tags) != 1 || f.Tags[0] != TagLookedUp {
		t.Errorf("Tags = %v, want [looked up]", f.Tags)
	}
	if f.Vi != "sự đánh đổi" {
		t.Errorf("Vi = %q", f.Vi)
	}
}

func TestWordsAddLookupOnAWordFromAReplyTagsItAndFillsTheMeaning(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Sentence: "This test is flaky.", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if err := v.AddLookup(wshrpc.StudyWord{Word: "Flaky", Vi: "không ổn định"}); err != nil {
		t.Fatal(err)
	}
	if err := v.AddLookup(wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định"}); err != nil {
		t.Fatal(err)
	}
	words := v.Words()
	if len(words) != 1 {
		t.Fatalf("notebook = %+v, want one flaky", words)
	}
	f := words[0]
	if f.Vi != "không ổn định" || f.Sentence != "This test is flaky." || f.Source != wshrpc.StudySource_Reply {
		t.Errorf("flaky = %+v", f)
	}
	if len(f.Tags) != 1 || f.Tags[0] != TagLookedUp {
		t.Errorf("Tags = %v, want looked up once", f.Tags)
	}
}

func TestWordsReview(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	got, err := v.Review("FLAKY", wshrpc.StudyGrade_Good)
	if err != nil {
		t.Fatal(err)
	}
	wantDue := clock.t.Add(4 * oneDay).UnixMilli()
	if got.Word != "flaky" || got.Due != wantDue || got.Strength != 1 || got.Reps != 1 {
		t.Errorf("Review returned %+v, want flaky due in 4 days, strength 1, 1 rep", got)
	}
	if stored := wordsOf(t, v)["flaky"]; stored.Due != wantDue || stored.Reps != 1 {
		t.Errorf("the review was not stored: %+v", stored)
	}

	clock.t = clock.t.Add(4 * oneDay)
	got, err = v.Review("flaky", wshrpc.StudyGrade_Good)
	if err != nil {
		t.Fatal(err)
	}
	if !near(got.Interval, 10) || got.Strength != 2 || got.Reps != 2 {
		t.Errorf("second Good = %+v, want interval 10 days, strength 2, 2 reps", got)
	}
}

func TestWordsReviewErrors(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Review("nothing", wshrpc.StudyGrade_Good); err == nil {
		t.Error("Review of a word not in the notebook succeeded")
	}
	if _, err := v.Review("flaky", "perfect"); err == nil {
		t.Error("Review with an unknown grade succeeded")
	}
	if got := wordsOf(t, v)["flaky"]; got.Reps != 0 {
		t.Errorf("a refused review changed the card: %+v", got)
	}
}

func TestWordsCorruptNotebookReadsAsEmptyAndTheNextWriteReplacesIt(t *testing.T) {
	v, _ := newTestVault(t)
	path := filepath.Join(v.Dir, "words.json")
	if err := os.WriteFile(path, []byte("[{broken"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := v.Words(); len(got) != 0 {
		t.Fatalf("a corrupt notebook read as %+v, want empty", got)
	}
	if data, _ := os.ReadFile(path); string(data) != "[{broken" {
		t.Fatal("reading a corrupt notebook rewrote it before any write")
	}
	if _, err := v.Review("flaky", wshrpc.StudyGrade_Good); err == nil {
		t.Error("Review on a corrupt notebook should fail as the word is not found")
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	if got := v.Words(); len(got) != 1 {
		t.Errorf("the write after a corrupt notebook did not take: %+v", got)
	}
}

func TestWordsCreditUseCountsAGoodReviewTaggedYouWroteIt(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "edge case"}, {Word: "rollback"}}); err != nil {
		t.Fatal(err)
	}
	if err := v.CreditUse("The Flaky test hit an edge case, so I will keep going.", nil); err != nil {
		t.Fatal(err)
	}
	got := wordsOf(t, v)
	for _, w := range []string{"flaky", "edge case"} {
		e := got[w]
		if e.Reps != 1 || e.Strength != 1 || e.Due != clock.t.Add(4*oneDay).UnixMilli() {
			t.Errorf("%s was not credited a Good review: %+v", w, e)
		}
		if TagYouWroteIt != "you wrote it" || len(e.Tags) != 1 || e.Tags[0] != TagYouWroteIt {
			t.Errorf("%s Tags = %v, want [you wrote it]", w, e.Tags)
		}
	}
	if e := got["rollback"]; e.Reps != 0 || len(e.Tags) != 0 {
		t.Errorf("rollback was not written but changed: %+v", e)
	}
}

func TestWordsCreditUseOncePerWordPerDay(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		if err := v.CreditUse("flaky again", nil); err != nil {
			t.Fatal(err)
		}
	}
	e := wordsOf(t, v)["flaky"]
	if e.Reps != 1 {
		t.Fatalf("three messages in one day gave %d reviews, want 1", e.Reps)
	}
	if len(e.Tags) != 1 {
		t.Errorf("the tag was added more than once: %v", e.Tags)
	}
	clock.t = clock.t.Add(24 * time.Hour)
	if err := v.CreditUse("flaky once more", nil); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Reps; got != 2 {
		t.Errorf("the next day gave %d reviews in all, want 2", got)
	}
}

func TestWordsCreditUseSkipsAWordAFixMarksWrong(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "regression"}}); err != nil {
		t.Fatal(err)
	}
	fixes := []wshrpc.StudyFix{{Wrong: "is flaky", Right: "was flaky", Kind: "past tense"}}
	if err := v.CreditUse("The build is flaky and I found a regression.", fixes); err != nil {
		t.Fatal(err)
	}
	got := wordsOf(t, v)
	if got["flaky"].Reps != 0 {
		t.Errorf("flaky sits inside a FIX's wrong span but was credited: %+v", got["flaky"])
	}
	if got["regression"].Reps != 1 {
		t.Errorf("regression was written right but not credited: %+v", got["regression"])
	}
}

func TestWordsCreditUseMatchesWholeWordsOnly(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flak"}, {Word: "case"}, {Word: "edge case"}}); err != nil {
		t.Fatal(err)
	}
	if err := v.CreditUse("It is flaky, and a suitcase is not a case study.", nil); err != nil {
		t.Fatal(err)
	}
	got := wordsOf(t, v)
	if got["flak"].Reps != 0 {
		t.Errorf("flak was credited by flaky: %+v", got["flak"])
	}
	if got["case"].Reps != 1 {
		t.Errorf("case was written as a whole word: %+v", got["case"])
	}
	if got["edge case"].Reps != 0 {
		t.Errorf("edge case was never written: %+v", got["edge case"])
	}
}

func TestWordsCreditedDayStaysInTheFileAndOutOfTheWireEntry(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	if err := v.CreditUse("flaky", nil); err != nil {
		t.Fatal(err)
	}
	file, err := os.ReadFile(filepath.Join(v.Dir, "words.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(file), "2026-12-09") {
		t.Errorf("words.json does not remember the day a word was credited, so a restart would credit it twice:\n%s", file)
	}
	wire, err := json.Marshal(v.Words()[0])
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(wire), "2026-12-09") || strings.Contains(strings.ToLower(string(wire)), "credit") {
		t.Errorf("the credited day leaked into the entry the RPC returns: %s", wire)
	}
	// a restart (a fresh Vault on the same dir) must not credit the same word again that day
	again := Vault{Dir: v.Dir, Now: clock.Now}
	if err := again.CreditUse("flaky", nil); err != nil {
		t.Fatal(err)
	}
	if got := again.Words()[0].Reps; got != 1 {
		t.Errorf("Reps = %d after a reload on the same day, want 1", got)
	}
}

func TestWordsCreditUseWithAnEmptyNotebookDoesNothing(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.CreditUse("anything at all", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "words.json")); err == nil {
		t.Error("crediting against no notebook wrote a words.json")
	}
}

// writeDailyList puts a day's list of new words on disk the way another machine's wavesrv would have made it.
func writeDailyList(t *testing.T, v Vault, date string, words ...string) {
	t.Helper()
	data, err := json.Marshal(map[string]any{"date": date, "words": words})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(v.Dir, "daily"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "daily", date+".json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestWordsAddingAWordAgainCountsItSeen(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}}); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Seen; got != 0 {
		t.Errorf("Seen = %d the first time, want 0: it has not come again", got)
	}
	// the same word in another reply, then in a paste (case and spaces aside), then looked up
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "  Flaky "}}); err != nil {
		t.Fatal(err)
	}
	if err := v.AddLookup(wshrpc.StudyWord{Word: "flaky"}); err != nil {
		t.Fatal(err)
	}
	got := wordsOf(t, v)
	if got["flaky"].Seen != 3 {
		t.Errorf("Seen = %d after three more times, want 3", got["flaky"].Seen)
	}
	if got["rollback"].Seen != 0 {
		t.Errorf("rollback Seen = %d, want 0: only the word that came again counts", got["rollback"].Seen)
	}
}

func TestWordsTheSameWordTwiceInOneCallIsNotSeenAgain(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "FLAKY", Vi: "không ổn định"}}); err != nil {
		t.Fatal(err)
	}
	f := wordsOf(t, v)["flaky"]
	if f.Seen != 0 || f.Vi != "không ổn định" {
		t.Errorf("flaky = %+v, want Seen 0 (one message) and the meaning the second line had", f)
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "blank"}, {Word: "  "}}); err != nil {
		t.Fatal(err)
	}
	if got := len(v.Words()); got != 2 {
		t.Errorf("%d words, want flaky and blank", got)
	}
}

func TestWordsANotebookWordTwiceInOneCallIsSeenOnce(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	// the notebook has flaky: two lines of one paste (case and spaces aside) are one message, so Seen goes up by one
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "  Flaky "}}); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Seen; got != 1 {
		t.Errorf("Seen = %d after a notebook word came twice in one call, want 1", got)
	}
	// the next call is another message: one more
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}}); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Seen; got != 2 {
		t.Errorf("Seen = %d after one more call, want 2", got)
	}
	// a lookup is a call of its own: the same rule
	if err := v.AddLookup(wshrpc.StudyWord{Word: "flaky"}); err != nil {
		t.Fatal(err)
	}
	if got := wordsOf(t, v)["flaky"].Seen; got != 3 {
		t.Errorf("Seen = %d after a lookup, want 3", got)
	}
}

func TestWordsWithNoListForTodayNothingIsWaiting(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}, {Word: "blocker"}}); err != nil {
		t.Fatal(err)
	}
	// a list of another day does not count as today's
	writeDailyList(t, v, "2026-12-08", "flaky")
	for _, w := range v.Words() {
		if w.Waiting {
			t.Errorf("%s waits with no list for today", w.Word)
		}
	}
	if ov := v.Overview(4); ov.Due != 3 {
		t.Errorf("Overview Due = %d, want all 3 New words due", ov.Due)
	}
	// a list that does not parse reads as none, so a damaged file never hides words
	if err := os.MkdirAll(filepath.Join(v.Dir, "daily"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "daily", clock.t.Format("2006-01-02")+".json"), []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, w := range v.Words() {
		if w.Waiting {
			t.Errorf("%s waits behind a damaged list", w.Word)
		}
	}
}

func TestWordsWaitingIsANewWordNotOnTodaysList(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}, {Word: "blocker"}, {Word: "regress"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Review("regress", wshrpc.StudyGrade_Again); err != nil { // Learning, not New
		t.Fatal(err)
	}
	writeDailyList(t, v, "2026-12-09", "Flaky ")
	got := wordsOf(t, v)
	for word, want := range map[string]bool{"flaky": false, "rollback": true, "blocker": true, "regress": false} {
		if got[word].Waiting != want {
			t.Errorf("%s Waiting = %v, want %v (on the list, or not New, never waits)", word, got[word].Waiting, want)
		}
	}
	raw, err := os.ReadFile(filepath.Join(v.Dir, "words.json"))
	if err != nil || strings.Contains(string(raw), "waiting") {
		t.Errorf("the notebook file holds the waiting mark (err %v): it is made when the words are read, never stored", err)
	}
	// a write after the read keeps it out of the file too
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "rollback", Sentence: "We did a rollback."}}); err != nil {
		t.Fatal(err)
	}
	raw, _ = os.ReadFile(filepath.Join(v.Dir, "words.json"))
	if strings.Contains(string(raw), "waiting") {
		t.Error("a write after the read stored the waiting mark")
	}
	// the list is today's: tomorrow it is not read
	clockNext := Vault{Dir: v.Dir, Now: func() time.Time { return at(2026, time.December, 10, 9, 0) }}
	for _, w := range clockNext.Words() {
		if w.Waiting {
			t.Errorf("%s waits on a day that has no list yet", w.Word)
		}
	}
}

// a word the person adds (the Words tab's box, Chat's Add to words) is tagged "you added" and is due from the start of the
// next local day; a word the notebook has is left exactly as it is
func TestWordsAddYouAddedTagsTheCardAndDuesItTomorrow(t *testing.T) {
	v, clock := newTestVault(t)
	existed, err := v.AddYouAdded(wshrpc.StudyWord{Word: "  Bottle   neck ", Sentence: "The database is the bottleneck.", Source: wshrpc.StudySource_Hand})
	if err != nil || existed {
		t.Fatalf("AddYouAdded = %v, %v", existed, err)
	}
	e := wordsOf(t, v)["Bottle neck"]
	tomorrow := at(2026, time.December, 10, 0, 0).UnixMilli()
	if strings.Join(e.Tags, ",") != TagYouAdded || e.Source != wshrpc.StudySource_Hand || e.Sentence != "The database is the bottleneck." ||
		e.Due != tomorrow || e.Added != clock.Now().UnixMilli() || e.Reps != 0 || e.Seen != 0 {
		t.Errorf("the card = %+v, want the tag %q, source hand, added now and due %d", e, TagYouAdded, tomorrow)
	}
	if Stage(e) != StageNew {
		t.Errorf("stage = %v, want New", Stage(e))
	}

	// late in the evening it is still the next day's start, in the clock's own zone
	clock.t = time.Date(2026, time.December, 9, 23, 59, 0, 0, time.FixedZone("ICT", 7*3600))
	if _, err := v.AddYouAdded(wshrpc.StudyWord{Word: "late", Source: wshrpc.StudySource_Chat}); err != nil {
		t.Fatal(err)
	}
	if got, want := wordsOf(t, v)["late"].Due, time.Date(2026, time.December, 10, 0, 0, 0, 0, time.FixedZone("ICT", 7*3600)).UnixMilli(); got != want {
		t.Errorf("a word added at 23:59 is due %d, want the start of the next day %d", got, want)
	}

	// a word the notebook has (any spelling) changes nothing: not its sentence, its tags, its count of sightings
	before := wordsOf(t, v)["Bottle neck"]
	existed, err = v.AddYouAdded(wshrpc.StudyWord{Word: "bottle NECK", Sentence: "Another sentence.", Vi: "x", Source: wshrpc.StudySource_Chat})
	if err != nil || !existed {
		t.Fatalf("a second AddYouAdded = %v, %v, want existed", existed, err)
	}
	if !reflect.DeepEqual(wordsOf(t, v)["Bottle neck"], before) || len(v.Words()) != 2 {
		t.Errorf("an existing word changed: %+v, was %+v", wordsOf(t, v)["Bottle neck"], before)
	}
	// even a word that came from a reply, that the notebook already holds, is left alone and gets no tag
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if existed, err = v.AddYouAdded(wshrpc.StudyWord{Word: "flaky", Source: wshrpc.StudySource_Hand}); err != nil || !existed {
		t.Fatalf("AddYouAdded of a reply word = %v, %v", existed, err)
	}
	if f := wordsOf(t, v)["flaky"]; len(f.Tags) != 0 || f.Source != wshrpc.StudySource_Reply {
		t.Errorf("flaky = %+v, want it untouched", f)
	}
	// a blank word is an error and writes nothing
	if _, err := v.AddYouAdded(wshrpc.StudyWord{Word: "  "}); err == nil {
		t.Error("a blank word was added")
	}
}

func TestWordsAddYouAddedNeverWaitsBehindTheDaysList(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "rollback", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.AddYouAdded(wshrpc.StudyWord{Word: "runbook", Source: wshrpc.StudySource_Hand}); err != nil {
		t.Fatal(err)
	}
	writeDailyList(t, v, "2026-12-09", "something else")
	got := wordsOf(t, v)
	if !got["rollback"].Waiting || got["runbook"].Waiting {
		t.Errorf("waiting: rollback %v, runbook %v, want only the word that came from a reply to wait", got["rollback"].Waiting, got["runbook"].Waiting)
	}
}

// the fields a fill returned go onto the word the notebook has, and only into the ones it left empty
func TestWordsSaveFillsOnlyFillsWhatIsEmpty(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{
		{Word: "bottleneck", Vi: "điểm nghẽn", Sentence: "It is a bottleneck.", Source: wshrpc.StudySource_Reply},
		{Word: "stale", Def: "old and no longer good", Source: wshrpc.StudySource_Reply},
		{Word: "other", Source: wshrpc.StudySource_Reply},
	}); err != nil {
		t.Fatal(err)
	}
	saved, err := v.SaveFills([]wshrpc.StudyWord{
		{Word: " BOTTLENECK ", Def: "the slow part", Syn: "choke point", Vi: "nút thắt", Pos: "noun", Ipa: "/ˈbɑːtlnek/", Sentence: "A different sentence.", Source: wshrpc.StudySource_Hand},
		{Word: "stale", Def: "a second definition", Syn: "old"},
		{Word: "nothing-here", Def: "a word the notebook does not have"},
		{Word: "other"}, // nothing to save
	})
	if err != nil || saved != 2 {
		t.Fatalf("SaveFills = %d, %v, want 2 words changed", saved, err)
	}
	got := wordsOf(t, v)
	b := got["bottleneck"]
	if b.Def != "the slow part" || b.Syn != "choke point" || b.Pos != "noun" || b.Ipa != "/ˈbɑːtlnek/" {
		t.Errorf("bottleneck = %+v, want the empty fields filled", b)
	}
	if b.Vi != "điểm nghẽn" || b.Sentence != "It is a bottleneck." || b.Source != wshrpc.StudySource_Reply {
		t.Errorf("bottleneck = %+v, want its meaning, sentence and source kept", b)
	}
	if s := got["stale"]; s.Def != "old and no longer good" || s.Syn != "old" {
		t.Errorf("stale = %+v, want the definition it had and the close word it lacked", s)
	}
	if _, ok := got["nothing-here"]; ok || len(got) != 3 {
		t.Errorf("SaveFills added a word the notebook did not have: %v", got)
	}
	// the same fills again change nothing
	if saved, err := v.SaveFills([]wshrpc.StudyWord{{Word: "bottleneck", Def: "x", Syn: "y"}}); err != nil || saved != 0 {
		t.Errorf("a second SaveFills = %d, %v, want 0", saved, err)
	}
}

// AddWords of a word the notebook has gains a definition it lacked, as it gains a sentence
func TestWordsAddWordsFillsTheDefinitionOfACardThatLacksOne(t *testing.T) {
	v, _ := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Vi: "không ổn định", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky", Def: "sometimes fails", Syn: "unreliable", Vi: "khác", Source: wshrpc.StudySource_Paste}}); err != nil {
		t.Fatal(err)
	}
	f := wordsOf(t, v)["flaky"]
	if f.Def != "sometimes fails" || f.Syn != "unreliable" || f.Vi != "không ổn định" || f.Source != wshrpc.StudySource_Reply {
		t.Errorf("flaky = %+v, want the definition and the close word added and the rest kept", f)
	}
	// and a word that arrives with a definition is kept with it
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "bottleneck", Def: "the slow part", Syn: "choke point", Source: wshrpc.StudySource_Paste}}); err != nil {
		t.Fatal(err)
	}
	if b := wordsOf(t, v)["bottleneck"]; b.Def != "the slow part" || b.Syn != "choke point" {
		t.Errorf("a new word's definition = %+v", b)
	}
}
