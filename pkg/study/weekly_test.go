// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// seedDay writes one day's counters.
func seedDay(t *testing.T, v Vault, day time.Time, c Day) {
	t.Helper()
	for field, n := range map[string]int{
		FieldMessages: c.Messages, FieldEnglish: c.English, FieldMistakes: c.Mistakes, FieldReplies: c.Replies,
		FieldViOpened: c.ViOpened, FieldShortOpened: c.ShortOpened, FieldLookups: c.Lookups, FieldPractice: c.Practice,
		FieldReads: c.Reads,
	} {
		if err := v.Count(day, field, n); err != nil {
			t.Fatal(err)
		}
	}
}

func readRecap(t *testing.T, v Vault, week string) wshrpc.StudyRecap {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(v.Dir, "recaps", week+".json"))
	if err != nil {
		t.Fatalf("recap %s: %v", week, err)
	}
	var r wshrpc.StudyRecap
	if err := json.Unmarshal(data, &r); err != nil {
		t.Fatalf("recap %s is not JSON: %v", week, err)
	}
	return r
}

func writeRecap(t *testing.T, v Vault, r wshrpc.StudyRecap) {
	t.Helper()
	data, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(v.Dir, "recaps"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "recaps", r.Week+".json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
}

var (
	monday14 = at(2026, time.December, 14, 9, 0) // ISO week 2026-W51; the week before it is Dec 7 to Dec 13 (W50)
	tue8     = at(2026, time.December, 8, 10, 0)
)

func TestWeeklyMondayMovesTheLevelAndWritesTheRecap(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1)) // 0.4 mistakes per message, 0.1 and 0.1 per reply: up

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil {
		t.Fatal(err)
	}
	if recap == nil {
		t.Fatal("RunWeekly did nothing on a Monday whose week has no recap")
	}
	if recap.Week != "2026-W51" || recap.From != "2026-12-07" || recap.To != "2026-12-13" {
		t.Errorf("recap covers %s %s..%s, want 2026-W51 (made that week) over 2026-12-07..2026-12-13", recap.Week, recap.From, recap.To)
	}
	if recap.OldLevel != wshrpc.StudyLevel_Easy || recap.NewLevel != wshrpc.StudyLevel_Medium || recap.Reason == "" {
		t.Errorf("recap = %+v, want Easy to Medium with a reason", recap)
	}

	st := v.State()
	if st.Level != wshrpc.StudyLevel_Medium {
		t.Errorf("Level = %s, want Medium", st.Level)
	}
	if st.LevelSince != monday14.UnixMilli() {
		t.Errorf("LevelSince = %d, want the Monday's %d", st.LevelSince, monday14.UnixMilli())
	}
	if st.LastRecapWeek != "2026-W51" {
		t.Errorf("LastRecapWeek = %q", st.LastRecapWeek)
	}
	if st.ChangedAt != monday14.UnixMilli() {
		t.Errorf("ChangedAt = %d, want the level change's time", st.ChangedAt)
	}
	stored := readRecap(t, v, "2026-W51")
	if stored.Week != recap.Week || stored.NewLevel != recap.NewLevel || stored.Reason != recap.Reason {
		t.Errorf("the recap file = %+v, want what RunWeekly returned %+v", stored, recap)
	}
}

func TestWeeklyMovesDown(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetLevel(wshrpc.StudyLevel_Medium); err != nil {
		t.Fatal(err)
	}
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 40, 10, 0, 0)) // 2 mistakes per message

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if recap.OldLevel != wshrpc.StudyLevel_Medium || recap.NewLevel != wshrpc.StudyLevel_Easy {
		t.Errorf("recap = %+v, want Medium to Easy", recap)
	}
	if v.State().Level != wshrpc.StudyLevel_Easy {
		t.Errorf("Level = %s, want Easy", v.State().Level)
	}
}

func TestWeeklyKeepsOnTooFewMessagesAndStillMakesARecap(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(9, 9, 0, 9, 0, 0)) // perfect, but only nine messages

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if recap.OldLevel != recap.NewLevel || recap.NewLevel != wshrpc.StudyLevel_Easy {
		t.Errorf("recap = %+v, want Easy kept", recap)
	}
	if st := v.State(); st.LevelSince != 0 {
		t.Errorf("LevelSince = %d after a level that did not move, want it untouched", st.LevelSince)
	}
	readRecap(t, v, "2026-W51")
}

func TestWeeklyOnlyReadsLastWeeksCounters(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(5, 5, 0, 5, 0, 0)) // last week: too few messages
	seedDay(t, v, monday14, week(40, 40, 0, 20, 0, 0))
	seedDay(t, v, at(2026, time.December, 6, 23, 0), week(40, 40, 0, 20, 0, 0)) // the Sunday before: also not last week

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if recap.NewLevel != wshrpc.StudyLevel_Easy {
		t.Errorf("recap = %+v: this week's and the earlier week's messages must not count", recap)
	}
}

func TestWeeklyRunsOncePerWeek(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))

	clock.t = monday14
	if recap, err := v.RunWeekly(); err != nil || recap == nil {
		t.Fatalf("first run = %v, %v", recap, err)
	}
	clock.t = monday14.Add(3 * time.Hour)
	recap, err := v.RunWeekly()
	if err != nil || recap != nil {
		t.Errorf("second run the same day = %v, %v, want nothing", recap, err)
	}
	clock.t = at(2026, time.December, 18, 9, 0)
	if recap, err := v.RunWeekly(); err != nil || recap != nil {
		t.Errorf("run on Friday of the same week = %v, %v, want nothing", recap, err)
	}
	if got := v.State().Level; got != wshrpc.StudyLevel_Medium {
		t.Errorf("Level = %s, the same week must not move it twice", got)
	}
}

func TestWeeklyRunsOnALaterDayWhenMondayWasMissed(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))

	clock.t = at(2026, time.December, 17, 16, 30) // Thursday of W51, the first open that week
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly on a Thursday = %v, %v, want it to run", recap, err)
	}
	if recap.Week != "2026-W51" || recap.From != "2026-12-07" || recap.To != "2026-12-13" {
		t.Errorf("recap = %+v, want the same week it would have been on Monday", recap)
	}
}

func TestWeeklyTheNextWeekRunsAgain(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))
	clock.t = monday14
	if recap, err := v.RunWeekly(); err != nil || recap == nil {
		t.Fatalf("first run = %v, %v", recap, err)
	}

	tue15 := at(2026, time.December, 15, 10, 0)
	clock.t = tue15
	seedDay(t, v, tue15, week(20, 20, 40, 10, 0, 0)) // a bad week

	clock.t = at(2026, time.December, 21, 9, 0)
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("next Monday = %v, %v", recap, err)
	}
	if recap.Week != "2026-W52" || recap.From != "2026-12-14" || recap.To != "2026-12-20" {
		t.Errorf("recap = %+v, want W52 over Dec 14..20", recap)
	}
	if recap.OldLevel != wshrpc.StudyLevel_Medium || recap.NewLevel != wshrpc.StudyLevel_Easy {
		t.Errorf("recap = %+v, want Medium back to Easy", recap)
	}
}

func TestWeeklyDoesNothingWhenThatWeeksRecapFileExists(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))

	// another machine ran it and the vault synced the recap, but not yet state.json
	theirs := wshrpc.StudyRecap{Week: "2026-W51", From: "2026-12-07", To: "2026-12-13", OldLevel: "Easy", NewLevel: "Medium", Reason: "theirs"}
	writeRecap(t, v, theirs)
	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap != nil {
		t.Fatalf("RunWeekly = %v, %v, want nothing", recap, err)
	}
	if got := v.State().Level; got != wshrpc.StudyLevel_Easy {
		t.Errorf("Level = %s, the level must not move a second time", got)
	}
	if got := readRecap(t, v, "2026-W51"); got.Reason != "theirs" {
		t.Errorf("the other machine's recap was overwritten: %+v", got)
	}
}

func TestWeeklyDoesNothingWhenLastRecapWeekNamesTheWeek(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))
	state := `{"englishOnly":true,"level":"Easy","lastRecapWeek":"2026-W51"}`
	if err := os.WriteFile(filepath.Join(v.Dir, "state.json"), []byte(state), 0o644); err != nil {
		t.Fatal(err)
	}
	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap != nil {
		t.Fatalf("RunWeekly = %v, %v, want nothing", recap, err)
	}
	if _, err := os.Stat(filepath.Join(v.Dir, "recaps", "2026-W51.json")); err == nil {
		t.Error("a recap was written for a week lastRecapWeek already names")
	}
}

func TestWeeklyDoesNotTouchTheToggle(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.SetEnglish(true); err != nil {
		t.Fatal(err)
	}
	if err := v.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	off := v.State().OffSince
	clock.t = monday14
	if recap, err := v.RunWeekly(); err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if st := v.State(); st.EnglishOnly || st.OffSince != off {
		t.Errorf("the Monday run changed the toggle: %+v", st)
	}
}

func TestWeeklyAcrossTheNewYear(t *testing.T) {
	v, clock := newTestVault(t)
	dec31 := at(2026, time.December, 31, 10, 0)
	clock.t = dec31
	seedDay(t, v, dec31, week(20, 20, 8, 10, 1, 1))
	clock.t = at(2027, time.January, 4, 9, 0) // Monday of 2027-W01
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if recap.Week != "2027-W01" || recap.From != "2026-12-28" || recap.To != "2027-01-03" {
		t.Errorf("recap = %+v, want 2027-W01 over 2026-12-28..2027-01-03", recap)
	}
	if recap.NewLevel != wshrpc.StudyLevel_Medium {
		t.Errorf("recap = %+v: Dec 31 sits in the week before and must count", recap)
	}
}

func TestWeeklyRecapNamesTheTopMistakesOfThatWeek(t *testing.T) {
	v, clock := newTestVault(t)
	log := func(when time.Time, kind string, n int) {
		t.Helper()
		clock.t = when
		var fixes []wshrpc.StudyFix
		for i := 0; i < n; i++ {
			fixes = append(fixes, wshrpc.StudyFix{Wrong: "w" + kind, Right: "r" + kind, Kind: kind})
		}
		if err := v.LogMistakes(fixes); err != nil {
			t.Fatal(err)
		}
	}
	log(at(2026, time.December, 1, 9, 0), "missing the", 2) // the week before the covered one
	log(tue8, "is + verb", 3)                               // free text from before the fixed kinds: it groups as literal
	log(tue8, "missing the", 2)
	log(tue8, "plural", 1)
	log(tue8, "tense", 1)
	log(tue8, "preposition", 1)
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if len(recap.Top) != 3 {
		t.Fatalf("Top = %+v, want the 3 most repeated", recap.Top)
	}
	if top := recap.Top[0]; top.Kind != "literal" || top.Week != 3 || top.Total != 3 {
		t.Errorf("Top[0] = %+v, want literal (was is + verb) 3 times that week", top)
	}
	if second := recap.Top[1]; second.Kind != "article" || second.Week != 2 || second.Total != 4 {
		t.Errorf("Top[1] = %+v, want article (was missing the): 2 that week, 4 in all", second)
	}
	if third := recap.Top[2]; third.Kind != "plural" || third.Week != 1 {
		t.Errorf("Top[2] = %+v, want plural: the three kinds met once tie, and the first by name wins", third)
	}
	if recap.Top[0].Example == "" || recap.Top[0].Wrong == "" || recap.Top[0].Right == "" {
		t.Errorf("a top mistake has no example or no wrong and right: %+v", recap.Top[0])
	}
}

func TestWeeklyRecapKeepsTenWordsAddedThatWeekLookedUpFirst(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = at(2026, time.December, 1, 9, 0)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "ancient"}}); err != nil { // the week before: not a candidate
		t.Fatal(err)
	}
	clock.t = tue8
	var words []wshrpc.StudyWord
	for i := 0; i < 12; i++ {
		words = append(words, wshrpc.StudyWord{Word: fmt.Sprintf("word%02d", i)})
	}
	if err := v.AddWords(words); err != nil {
		t.Fatal(err)
	}
	if err := v.AddLookup(wshrpc.StudyWord{Word: "trade-off", Vi: "đánh đổi"}); err != nil {
		t.Fatal(err)
	}
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))

	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if len(recap.Words) != 10 {
		t.Fatalf("Words = %v, want 10", recap.Words)
	}
	if recap.Words[0] != "trade-off" {
		t.Errorf("Words[0] = %q, want the looked-up word first", recap.Words[0])
	}
	for _, w := range recap.Words {
		if w == "ancient" {
			t.Error("a word added the week before the covered one was kept")
		}
	}
}

func TestWeeklyOfAnEmptyWeekKeepsTheLevelWithAReason(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = monday14
	recap, err := v.RunWeekly()
	if err != nil || recap == nil {
		t.Fatalf("RunWeekly = %v, %v", recap, err)
	}
	if recap.NewLevel != wshrpc.StudyLevel_Easy || recap.Reason == "" {
		t.Errorf("recap = %+v", recap)
	}
}

func TestWeeklyOverviewOfAnEmptyVault(t *testing.T) {
	v, _ := newTestVault(t)
	ov := v.Overview(4)
	if ov.Recap != nil {
		t.Errorf("Recap = %+v, want nil", ov.Recap)
	}
	if ov.Weeks == nil || ov.Mistakes == nil || ov.Recaps == nil {
		t.Errorf("Overview lists must be empty, not nil (JSON null): weeks %v, mistakes %v, recaps %v", ov.Weeks, ov.Mistakes, ov.Recaps)
	}
	if len(ov.Weeks) != 4 {
		t.Errorf("Overview(4) has %d week points, want 4 even when empty", len(ov.Weeks))
	}
	if ov.EnglishPct != 0 || ov.MistakesPerMsg != 0 || ov.Learned != 0 || ov.Due != 0 {
		t.Errorf("Overview = %+v, want zeroes", ov)
	}
	if all := v.Overview(0); all.Weeks == nil {
		t.Error("Overview(0) of an empty vault has nil Weeks")
	}
}

func TestWeeklyOverviewNumbersAndCharts(t *testing.T) {
	v, clock := newTestVault(t)
	// last week (W50): 8 of 10 messages in English, 4 mistakes, 5 replies
	clock.t = tue8
	seedDay(t, v, tue8, Day{Messages: 10, English: 8, Mistakes: 4, Replies: 5, ViOpened: 1, Practice: 1})
	// the Monday run: M/E 0.5 and V/R 0.2 sit on the bounds, so Easy moves up to Medium
	clock.t = monday14
	if recap, err := v.RunWeekly(); err != nil || recap == nil || recap.NewLevel != wshrpc.StudyLevel_Medium {
		t.Fatalf("RunWeekly = %+v, %v", recap, err)
	}
	// this week (W51): 5 of 10 in English, 10 mistakes, 6 replies, 2 opened; practice on two days
	seedDay(t, v, monday14, Day{Messages: 10, English: 5, Mistakes: 10, Replies: 6, ViOpened: 2, Practice: 3})
	tue15 := at(2026, time.December, 15, 9, 0)
	seedDay(t, v, tue15, Day{Practice: 1})
	clock.t = at(2026, time.December, 16, 10, 0)

	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}, {Word: "blocker"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Review("flaky", wshrpc.StudyGrade_Easy); err != nil { // Known, due in 10 days
		t.Fatal(err)
	}

	ov := v.Overview(4)
	if ov.Recap == nil || ov.Recap.Week != "2026-W51" || ov.Recap.NewLevel != wshrpc.StudyLevel_Medium {
		t.Errorf("Recap = %+v, want the Monday's", ov.Recap)
	}
	if ov.EnglishPct != 50 || ov.EnglishPctLast != 80 {
		t.Errorf("EnglishPct = %d (last %d), want 50 (last 80)", ov.EnglishPct, ov.EnglishPctLast)
	}
	if !near(ov.MistakesPerMsg, 2) || !near(ov.MistakesPerMsgLast, 0.5) {
		t.Errorf("MistakesPerMsg = %v (last %v), want 2 (last 0.5)", ov.MistakesPerMsg, ov.MistakesPerMsgLast)
	}
	if ov.ViOpened != 2 || ov.Replies != 6 {
		t.Errorf("ViOpened %d of %d replies, want 2 of 6 (this week only)", ov.ViOpened, ov.Replies)
	}
	if ov.PracticeDays != 2 {
		t.Errorf("PracticeDays = %d, want the 2 days this week with practice", ov.PracticeDays)
	}
	if ov.Learned != 1 || ov.Due != 2 {
		t.Errorf("Learned %d, Due %d; want 1 Known word and the 2 new ones due", ov.Learned, ov.Due)
	}

	if len(ov.Weeks) != 4 {
		t.Fatalf("Weeks = %+v, want 4 points, oldest first", ov.Weeks)
	}
	wantWeeks := []wshrpc.StudyWeekPoint{
		{Week: "2026-W48", MistakesPerMsg: 0, Level: wshrpc.StudyLevel_Easy},
		{Week: "2026-W49", MistakesPerMsg: 0, Level: wshrpc.StudyLevel_Easy},
		{Week: "2026-W50", MistakesPerMsg: 0.5, Level: wshrpc.StudyLevel_Easy},
		{Week: "2026-W51", MistakesPerMsg: 2, Level: wshrpc.StudyLevel_Medium},
	}
	for i, want := range wantWeeks {
		got := ov.Weeks[i]
		if got.Week != want.Week || !near(got.MistakesPerMsg, want.MistakesPerMsg) || got.Level != want.Level {
			t.Errorf("Weeks[%d] = %+v, want %+v", i, got, want)
		}
	}

	all := v.Overview(0)
	if len(all.Weeks) != 2 || all.Weeks[0].Week != "2026-W50" || all.Weeks[1].Week != "2026-W51" {
		t.Errorf("Overview(0).Weeks = %+v, want W50 (the first counted day) to W51", all.Weeks)
	}
}

// the slow read's counter: a day counts once for the Overview's "<n> of 7", however many reads it holds, and it sums like the
// others
func TestOverviewReadDays(t *testing.T) {
	v, _ := newTestVault(t) // Wednesday 2026-12-09, in the week that starts on Monday the 7th
	mon7 := at(2026, time.December, 7, 9, 0)
	sun6 := at(2026, time.December, 6, 9, 0)
	seedDay(t, v, mon7, Day{Reads: 1})
	seedDay(t, v, tue8, Day{Reads: 2})
	seedDay(t, v, sun6, Day{Reads: 1}) // last week's
	seedDay(t, v, at(2026, time.December, 9, 9, 0), Day{Practice: 1})

	ov := v.Overview(4)
	if ov.ReadDays != 2 {
		t.Errorf("ReadDays = %d, want the 2 days this week with a slow read", ov.ReadDays)
	}
	if ov.PracticeDays != 1 {
		t.Errorf("PracticeDays = %d, want the slow read to leave it alone", ov.PracticeDays)
	}
	if got := v.Sum(mon7, tue8).Reads; got != 3 {
		t.Errorf("Sum(Mon, Tue).Reads = %d, want 1 + 2", got)
	}
	if got := v.Day(tue8).Reads; got != 2 {
		t.Errorf("Day(Tue).Reads = %d, want 2", got)
	}
	// a day file with no reads key (every file before this counter) reads as 0
	if got := v.Day(at(2026, time.December, 9, 9, 0)).Reads; got != 0 {
		t.Errorf("Day(Wed).Reads = %d, want 0", got)
	}
}

func TestWeeklyOverviewListsOlderRecapsNewestFirst(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = tue8
	seedDay(t, v, tue8, week(20, 20, 8, 10, 1, 1))
	clock.t = monday14
	if r, err := v.RunWeekly(); err != nil || r == nil { // W51: Easy to Medium
		t.Fatalf("W51 = %v, %v", r, err)
	}
	tue15 := at(2026, time.December, 15, 10, 0)
	clock.t = tue15
	seedDay(t, v, tue15, week(20, 20, 40, 10, 0, 0))
	clock.t = at(2026, time.December, 21, 9, 0)
	if r, err := v.RunWeekly(); err != nil || r == nil { // W52: Medium to Easy
		t.Fatalf("W52 = %v, %v", r, err)
	}
	clock.t = at(2026, time.December, 22, 9, 0)

	ov := v.Overview(12)
	if ov.Recap == nil || ov.Recap.Week != "2026-W52" {
		t.Fatalf("Recap = %+v, want the latest, W52", ov.Recap)
	}
	if len(ov.Recaps) != 1 || ov.Recaps[0].Week != "2026-W51" {
		t.Errorf("Recaps = %+v, want only the older W51", ov.Recaps)
	}
	// the level chart follows the recaps: Easy until W51's move to Medium, Easy again from W52's move back
	levels := map[string]string{}
	for _, p := range ov.Weeks {
		levels[p.Week] = p.Level
	}
	if levels["2026-W50"] != "Easy" || levels["2026-W51"] != "Medium" || levels["2026-W52"] != "Easy" {
		t.Errorf("levels by week = %v, want W50 Easy, W51 Medium, W52 Easy", levels)
	}
}

func TestWeeklyOverviewMistakesFollowTheRange(t *testing.T) {
	v, clock := newTestVault(t)
	clock.t = at(2026, time.October, 5, 9, 0)
	if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: "a", Right: "b", Kind: "article"}}); err != nil {
		t.Fatal(err)
	}
	clock.t = at(2026, time.December, 9, 9, 0)
	if err := v.LogMistakes([]wshrpc.StudyFix{{Wrong: "c", Right: "d", Kind: "tense"}}); err != nil {
		t.Fatal(err)
	}
	if got := v.Overview(4).Mistakes; len(got) != 1 || got[0].Kind != "tense" {
		t.Errorf("Overview(4).Mistakes = %+v, want only the recent kind", got)
	}
	if got := v.Overview(0).Mistakes; len(got) != 2 {
		t.Errorf("Overview(0).Mistakes = %+v, want both kinds", got)
	}
}

func TestWeeklyOverviewDueLeavesWaitingWordsOut(t *testing.T) {
	v, clock := newTestVault(t)
	if err := v.AddWords([]wshrpc.StudyWord{{Word: "flaky"}, {Word: "rollback"}, {Word: "blocker"}, {Word: "regress"}}); err != nil {
		t.Fatal(err)
	}
	if ov := v.Overview(4); ov.Due != 4 {
		t.Fatalf("Overview Due = %d with no list for today, want all 4 New words due", ov.Due)
	}
	if _, err := v.Review("regress", wshrpc.StudyGrade_Good); err != nil { // due in 4 days
		t.Fatal(err)
	}
	// today's list has one of the three New words that are left
	writeDailyList(t, v, "2026-12-09", "rollback")
	if ov := v.Overview(4); ov.Due != 1 {
		t.Errorf("Overview Due = %d, want 1: the list's word, not the two that wait and not the one due in 4 days", ov.Due)
	}
	// five days on, the reviewed word is due and counts; the new day's list has the same one word
	clock.t = clock.t.Add(5 * 24 * time.Hour)
	writeDailyList(t, v, "2026-12-14", "rollback")
	if ov := v.Overview(4); ov.Due != 2 {
		t.Errorf("Overview Due = %d after the review came due, want 2: it and the list's word, the other two New words wait", ov.Due)
	}
	// with no list for the new day nothing waits: every New word is due again, and the reviewed one
	clock.t = clock.t.Add(24 * time.Hour)
	if ov := v.Overview(4); ov.Due != 4 {
		t.Errorf("Overview Due = %d on a day with no list, want all 4", ov.Due)
	}
}

// The monthly test's results: every done month, oldest first, whatever range the charts show; an unfinished test of any
// month is left out, since that month counts as not taken.
func TestOverviewTestsListsEveryDoneMonthOldestFirst(t *testing.T) {
	v, _ := newTestVault(t)
	if ov := v.Overview(4); len(ov.Tests) != 0 {
		t.Fatalf("Overview.Tests of an empty vault = %+v, want none", ov.Tests)
	}
	putMonthTest(t, v, "2026-11", wshrpc.StudyTestState_Done)
	putMonthTest(t, v, "2026-09", wshrpc.StudyTestState_Done)
	putMonthTest(t, v, "2026-10", wshrpc.StudyTestState_InProgress) // not taken
	putMonthTest(t, v, "2026-12", wshrpc.StudyTestState_InProgress) // this month, not handed in yet
	putMonthTest(t, v, "2025-12", wshrpc.StudyTestState_Done)       // a year ago: older than any chart range
	// files that are no month's test
	if err := os.WriteFile(filepath.Join(v.Dir, "tests", "notes.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(v.Dir, "tests", "2026-08.json"), []byte("???"), 0o644); err != nil {
		t.Fatal(err)
	}

	for _, weeks := range []int{4, 12, 0} {
		ov := v.Overview(weeks)
		var months []string
		for _, r := range ov.Tests {
			months = append(months, r.Month)
		}
		if got := fmt.Sprint(months); got != "[2025-12 2026-09 2026-11]" {
			t.Errorf("Overview(%d).Tests = %s, want the done months oldest first", weeks, got)
		}
	}
	first := v.Overview(0).Tests[1]
	if first.Overall != wshrpc.StudyCefr_B1 || first.Reading != wshrpc.StudyCefr_B2 || first.ReadingRight != 4 || first.ReadingTotal != 5 || first.Submitted != 99 {
		t.Errorf("a result = %+v, want the file's", first)
	}
}

func TestOverviewTestsNamesAResultFromItsFileWhenTheResultHasNoMonth(t *testing.T) {
	v, _ := newTestVault(t)
	putMonthTest(t, v, "2026-11", wshrpc.StudyTestState_Done)
	path := filepath.Join(v.Dir, "tests", "2026-11.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var test wshrpc.StudyTest
	if err := json.Unmarshal(raw, &test); err != nil {
		t.Fatal(err)
	}
	test.Result.Month = ""
	raw, _ = json.Marshal(test)
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	if ov := v.Overview(4); len(ov.Tests) != 1 || ov.Tests[0].Month != "2026-11" {
		t.Errorf("Overview.Tests = %+v, want the month of the file's name", ov.Tests)
	}
}

func TestOverviewTestsLeavesADoneFileWithNoResultOut(t *testing.T) {
	v, _ := newTestVault(t)
	putMonthTest(t, v, "2026-11", wshrpc.StudyTestState_Done)
	path := filepath.Join(v.Dir, "tests", "2026-11.json")
	raw, _ := os.ReadFile(path)
	var test wshrpc.StudyTest
	_ = json.Unmarshal(raw, &test)
	test.Result = nil
	raw, _ = json.Marshal(test)
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	if ov := v.Overview(4); len(ov.Tests) != 0 {
		t.Errorf("Overview.Tests = %+v, want a done file with no result left out", ov.Tests)
	}
}
