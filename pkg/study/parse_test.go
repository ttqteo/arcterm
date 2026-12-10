// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestParseNoteAUserMessageWithMistakes(t *testing.T) {
	answer := `BETTER: Can you check why the Windows build is failing? I think it can't find zig.
FIX: is fail => is failing | Sau "is" dùng V-ing cho việc đang xảy ra. | is + verb
FIX: zig is not found => it can't find zig | Câu chủ động nghe tự nhiên hơn. | passive voice
ALSO: Any idea why the Windows build keeps failing? Looks like zig isn't on PATH.`
	note, ok := ParseNote("user", answer)
	if !ok {
		t.Fatal("not ok")
	}
	want := wshrpc.StudyNote{
		Kind: "user", State: "done", Verdict: "fix",
		Better: "Can you check why the Windows build is failing? I think it can't find zig.",
		Also:   "Any idea why the Windows build keeps failing? Looks like zig isn't on PATH.",
		Fixes: []wshrpc.StudyFix{
			// the kinds the model wrote are the fixed ids by now: "is + verb" is literal, "passive voice" belongs to no kind
			{Wrong: "is fail", Right: "is failing", Why: `Sau "is" dùng V-ing cho việc đang xảy ra.`, Kind: "literal"},
			{Wrong: "zig is not found", Right: "it can't find zig", Why: "Câu chủ động nghe tự nhiên hơn.", Kind: "other"},
		},
	}
	if !reflect.DeepEqual(note, want) {
		t.Fatalf("note = %#v\nwant   %#v", note, want)
	}
}

func TestParseNoteAGoodMessage(t *testing.T) {
	note, ok := ParseNote("user", "GOOD: \"Roll back\" is exactly the phrasal verb devs use here. Đúng ngữ pháp, đúng văn phong.\nALSO: Let's revert the last commit and retry.")
	if !ok || note.Verdict != "good" || note.Good == "" || note.Also != "Let's revert the last commit and retry." || len(note.Fixes) != 0 ||
		note.Better != "" || note.State != "done" {
		t.Fatalf("note = %#v %v", note, ok)
	}
}

func TestParseNoteAVietnameseMessage(t *testing.T) {
	note, ok := ParseNote("user", "INEN: OK, go ahead and merge it into main. Run the tests first.\nALSO: Ship it to main, but make sure the tests pass first.")
	if !ok || note.Verdict != "vi" || note.InEN != "OK, go ahead and merge it into main. Run the tests first." ||
		note.Also != "Ship it to main, but make sure the tests pass first." {
		t.Fatalf("note = %#v %v", note, ok)
	}
}

func TestParseNoteIsTolerantOfProseBulletsAndCase(t *testing.T) {
	answer := "Sure! Here is the correction:\n\n" +
		"- **better:** Can you review the PR today?\n" +
		"1. `FIX`: can you reviewing => can you review | Sau \"can\" dùng động từ nguyên mẫu. | modal + verb\n" +
		"* Fix: PR today → the PR today | Thiếu mạo từ \"the\". | missing the\n" +
		"**Also:** Mind taking a look at the PR?\n" +
		"Hope this helps!"
	note, ok := ParseNote("user", answer)
	if !ok || note.Verdict != "fix" || note.Better != "Can you review the PR today?" || note.Also != "Mind taking a look at the PR?" {
		t.Fatalf("note = %#v %v", note, ok)
	}
	if len(note.Fixes) != 2 || note.Fixes[0].Right != "can you review" || note.Fixes[1].Wrong != "PR today" || note.Fixes[1].Right != "the PR today" ||
		note.Fixes[1].Kind != "article" || note.Fixes[0].Kind != "other" { // "modal + verb" is no kind
		t.Fatalf("fixes = %#v", note.Fixes)
	}
}

func TestParseNoteTakesAValueFromTheNextLine(t *testing.T) {
	note, ok := ParseNote("user", "**BETTER:**\n\"Can you check the build?\"\nFIX: check build => check the build | Thiếu \"the\". | missing the\nALSO:\nWant to look at the build?")
	if !ok || note.Better != "Can you check the build?" || note.Also != "Want to look at the build?" || len(note.Fixes) != 1 {
		t.Fatalf("note = %#v %v", note, ok)
	}
}

func TestParseNoteZeroFixesWithBetter(t *testing.T) {
	// BETTER and no FIX: a verdict good only when a GOOD line came with it
	note, ok := ParseNote("user", "BETTER: Looks good to me.\nGOOD: Nice natural phrasing. Tự nhiên đó.")
	if !ok || note.Verdict != "good" || note.Good == "" || note.Better != "" {
		t.Errorf("BETTER and GOOD = %#v %v, want verdict good", note, ok)
	}
	note, ok = ParseNote("user", "BETTER: Looks good to me.\nALSO: Sounds right to me.")
	if !ok || note.Verdict != "fix" || note.Better != "Looks good to me." || len(note.Fixes) != 0 {
		t.Errorf("BETTER alone = %#v %v, want verdict fix with Better and no Fixes", note, ok)
	}
	// FIX lines win over a GOOD line
	note, ok = ParseNote("user", "GOOD: nice\nFIX: a => b | vì | kind")
	if !ok || note.Verdict != "fix" || len(note.Fixes) != 1 || note.Good != "" {
		t.Errorf("FIX and GOOD = %#v %v, want verdict fix", note, ok)
	}
	// INEN wins over everything
	note, ok = ParseNote("user", "INEN: Merge it.\nBETTER: x\nFIX: a => b | vì | kind")
	if !ok || note.Verdict != "vi" || note.InEN != "Merge it." || len(note.Fixes) != 0 {
		t.Errorf("INEN = %#v %v, want verdict vi", note, ok)
	}
}

func TestParseNoteFixLinesNeedAnArrowAndTwoDifferentSides(t *testing.T) {
	answer := strings.Join([]string{
		"BETTER: Check the build.",
		"FIX: no arrow here | vì | kind",
		"FIX:  => right | vì | kind",
		"FIX: wrong =>  | vì | kind",
		"FIX: same => Same | vì | kind",
		"FIX: fix it => Fix it. | Bắt đầu câu bằng chữ hoa | other",
		"FIX: i think so => I think so! | vì | other",
		"FIX: build is fail => build is failing",
		"FIX: a => b | one | two | three | kind",
		"FIX: c => d | vì | kind",
		"FIX: e => f | vì | kind",
	}, "\n")
	note, ok := ParseNote("user", answer)
	if !ok {
		t.Fatal("not ok")
	}
	want := []wshrpc.StudyFix{
		{Wrong: "build is fail", Right: "build is failing"},
		{Wrong: "a", Right: "b", Why: "one | two | three", Kind: "other"},
		{Wrong: "c", Right: "d", Why: "vì", Kind: "other"},
	}
	if !reflect.DeepEqual(note.Fixes, want) {
		t.Fatalf("fixes = %#v, want %#v (3 at most)", note.Fixes, want)
	}
}

func TestParseNoteAKeepsQuotesThatArePartOfTheSentence(t *testing.T) {
	note, ok := ParseNote("user", `BETTER: "Roll back" is the verb, not "rollback".`+"\nFIX: \"is fail\" => \"is failing\" | vì | kind")
	if !ok || note.Better != `"Roll back" is the verb, not "rollback".` || note.Fixes[0].Wrong != "is fail" || note.Fixes[0].Right != "is failing" {
		t.Fatalf("note = %#v %v", note, ok)
	}
}

func TestParseNoteGarbledAnswersAreNotOk(t *testing.T) {
	for name, answer := range map[string]string{
		"empty":               "",
		"only space":          "  \n\n ",
		"prose":               "Your message is fine, nice work!",
		"unknown tags":        "CORRECTED: Check the build.\nNOTE: fine",
		"only ALSO":           "ALSO: Check the build.",
		"a tag with no value": "BETTER:\n",
		"a FIX with no arrow": "FIX: wrong right | why | kind",
		"JSON":                `{"better": "Check the build.", "fixes": []}`,
		"a tag in a sentence": "I would say BETTER: check the build",
	} {
		t.Run(name, func(t *testing.T) {
			if note, ok := ParseNote("user", answer); ok {
				t.Fatalf("ParseNote(%q) = %#v, want not ok", answer, note)
			}
		})
	}
	if note, ok := ParseNote("nonsense", "BETTER: x"); ok {
		t.Fatalf("an unknown kind = %#v, want not ok", note)
	}
	if note, ok := ParseNote("mark", "SHORT: x"); ok {
		t.Fatalf("a mark has no call = %#v", note)
	}
}

func TestParseNoteAReading(t *testing.T) {
	answer := `OWN: Read this and tell me if we need to change how we cache.
WORD: invalidation | sự vô hiệu hoá | noun | /ɪnˌvælɪˈdeɪʃən/ | Cache invalidation is one of the two hard things in computer science.
WORD: stale | cũ, hết hạn | adjective | /steɪl/ | Stale entries can linger until their TTL expires.
WORD: linger | nán lại | verb | /ˈlɪŋɡər/ | Stale entries can linger until their TTL expires.
WORD: write-through | ghi xuyên | adjective | /raɪt θruː/ | A write-through cache updates the store at once.
WORD: invalidation | duplicate | noun | /x/ | again
WORD: TTL | thời gian sống | noun | | Entries expire after their TTL.
SHORT: The text is about caches. Old data can stay in a cache too long. The fix is to clear it when data changes.
VI: Bài nói về cache. Dữ liệu cũ có thể ở lại quá lâu. Cách sửa là xoá nó khi dữ liệu đổi.`
	note, ok := ParseNote("reading", answer)
	if !ok {
		t.Fatal("not ok")
	}
	if note.Kind != "reading" || note.State != "done" || note.Own != "Read this and tell me if we need to change how we cache." {
		t.Errorf("note = %#v", note)
	}
	if !strings.HasPrefix(note.Short, "The text is about caches.") || !strings.HasPrefix(note.Vi, "Bài nói về cache.") {
		t.Errorf("short = %q, vi = %q", note.Short, note.Vi)
	}
	if len(note.Words) != 5 {
		t.Fatalf("words = %#v, want 5 (the repeated one dropped)", note.Words)
	}
	want := wshrpc.StudyWord{
		Word: "invalidation", Vi: "sự vô hiệu hoá", Pos: "noun", Ipa: "/ɪnˌvælɪˈdeɪʃən/", Source: "paste",
		Sentence: "Cache invalidation is one of the two hard things in computer science.",
	}
	if note.Words[0] != want {
		t.Errorf("first word = %#v, want %#v", note.Words[0], want)
	}
	if note.Words[4].Word != "TTL" || note.Words[4].Ipa != "" || note.Words[4].Sentence != "Entries expire after their TTL." {
		t.Errorf("a word with an empty IPA field = %#v", note.Words[4])
	}
	for _, w := range note.Words {
		if w.Source != "paste" {
			t.Errorf("word %q has source %q, want paste", w.Word, w.Source)
		}
	}
}

func TestParseNoteAReadingWithVietnameseTypedTextAndNone(t *testing.T) {
	note, ok := ParseNote("reading", "INEN: Read this and tell me if we need to change the cache.\nSHORT: s\nVI: v")
	if !ok || note.Own != "Read this and tell me if we need to change the cache." {
		t.Errorf("INEN in a reading = %#v %v", note, ok)
	}
	// they typed nothing: no OWN line is fine
	note, ok = ParseNote("reading", "WORD: stale | cũ | adjective | /steɪl/ | Stale entries linger.\nSHORT: s\nVI: v")
	if !ok || note.Own != "" || len(note.Words) != 1 {
		t.Errorf("a reading with no typed text = %#v %v", note, ok)
	}
	// words alone are a card to draw
	if _, ok := ParseNote("reading", "WORD: stale | cũ | adjective | /steɪl/ | Stale entries linger."); !ok {
		t.Error("a reading with only words is not ok")
	}
}

func TestParseNoteAReadingKeepsTenWordsAtMost(t *testing.T) {
	var b strings.Builder
	b.WriteString("SHORT: s\n")
	for i := 0; i < 14; i++ {
		b.WriteString("WORD: word" + string(rune('a'+i)) + " | nghĩa | noun | /x/ | A sentence.\n")
	}
	note, ok := ParseNote("reading", b.String())
	if !ok || len(note.Words) != 10 {
		t.Fatalf("words = %d, want 10", len(note.Words))
	}
}

func TestParseNoteAReply(t *testing.T) {
	answer := `SHORT: The build fails because zig is not on PATH. I added it to the Taskfile. Do you want to keep the debug symbols?
VI: Build lỗi vì zig không có trong PATH. Tôi đã thêm nó vào Taskfile. Bạn có muốn giữ debug symbols không?
WORD: flaky | không ổn định | adjective | /ˈfleɪki/ | The test is flaky on Windows.
WORD: heads-up | lời báo trước | noun | /ˈhedz ʌp/ | Just a heads-up: the installer is bigger now.`
	note, ok := ParseNote("reply", answer)
	if !ok || note.Kind != "reply" || note.State != "done" || !strings.HasPrefix(note.Short, "The build fails") || !strings.HasPrefix(note.Vi, "Build lỗi") {
		t.Fatalf("note = %#v %v", note, ok)
	}
	if len(note.Words) != 2 || note.Words[0].Word != "flaky" || note.Words[0].Source != "reply" || note.Words[1].Sentence != "Just a heads-up: the installer is bigger now." {
		t.Errorf("words = %#v", note.Words)
	}
}

func TestParseNoteAReplyWithNoWordLines(t *testing.T) {
	note, ok := ParseNote("reply", "SHORT: Done. The tests pass.\nVI: Xong. Test đã qua.")
	if !ok || len(note.Words) != 0 || note.Short != "Done. The tests pass." || note.Vi != "Xong. Test đã qua." {
		t.Fatalf("note = %#v %v", note, ok)
	}
}

func TestParseNoteAReplyKeepsFiveWordsAtMostAndNeedsASummary(t *testing.T) {
	var b strings.Builder
	b.WriteString("SHORT: s\nVI: v\n")
	for i := 0; i < 8; i++ {
		b.WriteString("WORD: word" + string(rune('a'+i)) + " | nghĩa | noun | /x/ | A sentence.\n")
	}
	if note, ok := ParseNote("reply", b.String()); !ok || len(note.Words) != 5 {
		t.Errorf("words = %d, want 5", len(note.Words))
	}
	if note, ok := ParseNote("reply", "WORD: stale | cũ | adjective | /steɪl/ | Stale entries linger."); ok {
		t.Errorf("words with no summary = %#v, want not ok", note)
	}
	// one of the two rows is enough to draw
	if _, ok := ParseNote("reply", "VI: v"); !ok {
		t.Error("a reply with only VI is not ok")
	}
}

func TestParseNoteWordLines(t *testing.T) {
	cases := []struct {
		val  string
		want wshrpc.StudyWord
		ok   bool
	}{
		{"flaky | không ổn định | adjective | /ˈfleɪki/ | The test is flaky.", wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "The test is flaky.", Source: "reply"}, true},
		{"flaky | không ổn định | adjective | The test is flaky.", wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Sentence: "The test is flaky.", Source: "reply"}, true},
		{"flaky | không ổn định | adjective | /ˈfleɪki/", wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Source: "reply"}, true},
		{"flaky | không ổn định | adjective | /ˈfleɪki/ | A | B sentence.", wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "A | B sentence.", Source: "reply"}, true},
		{"flaky", wshrpc.StudyWord{Word: "flaky", Source: "reply"}, true},
		{"`out of scope` | ngoài phạm vi | phrase | | It is out of scope.", wshrpc.StudyWord{Word: "out of scope", Vi: "ngoài phạm vi", Pos: "phrase", Sentence: "It is out of scope.", Source: "reply"}, true},
		{"this is a whole sentence not a word | x", wshrpc.StudyWord{}, false},
		{" | nghĩa | noun", wshrpc.StudyWord{}, false},
	}
	for _, c := range cases {
		got, ok := parseWordLine(c.val, "reply")
		if ok != c.ok || got != c.want {
			t.Errorf("parseWordLine(%q) = %#v %v, want %#v %v", c.val, got, ok, c.want, c.ok)
		}
	}
}

// the WORD line of the English-first notebook: word | definition | close word | vi | pos | ipa | sentence
func TestParseWordLineNewForm(t *testing.T) {
	cases := []struct {
		name string
		val  string
		want wshrpc.StudyWord
		ok   bool
	}{
		{
			"seven fields",
			"flaky | sometimes works and sometimes fails | unreliable | không ổn định | adjective | /ˈfleɪki/ | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Def: "sometimes works and sometimes fails", Syn: "unreliable", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "The test is flaky.", Source: "reply"},
			true,
		},
		{
			"the sentence holds a pipe",
			"flaky | sometimes fails | unreliable | không ổn định | adjective | /ˈfleɪki/ | A | B sentence.",
			wshrpc.StudyWord{Word: "flaky", Def: "sometimes fails", Syn: "unreliable", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "A | B sentence.", Source: "reply"},
			true,
		},
		{
			"the pronunciation in brackets",
			"flaky | sometimes fails | unreliable | không ổn định | adjective | [ˈfleɪki] | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Def: "sometimes fails", Syn: "unreliable", Vi: "không ổn định", Pos: "adjective", Ipa: "[ˈfleɪki]", Sentence: "The test is flaky.", Source: "reply"},
			true,
		},
		{
			"no pronunciation written is still the new form",
			"TTL | how long data may stay in a cache | expiry | thời gian sống | noun | | Entries expire after their TTL.",
			wshrpc.StudyWord{Word: "TTL", Def: "how long data may stay in a cache", Syn: "expiry", Vi: "thời gian sống", Pos: "noun", Sentence: "Entries expire after their TTL.", Source: "reply"},
			true,
		},
		{
			"a dash or none for the close word is no close word",
			"flaky | sometimes fails | — | không ổn định | adjective | /ˈfleɪki/ | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Def: "sometimes fails", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "The test is flaky.", Source: "reply"},
			true,
		},
		{
			"marks around the definition and the close word come off",
			"flaky | **sometimes fails** | `unreliable` | không ổn định | adjective | /ˈfleɪki/ | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Def: "sometimes fails", Syn: "unreliable", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "The test is flaky.", Source: "reply"},
			true,
		},
		{"a word that is a whole sentence is none", "this is a whole sentence not a word | d | s | v | noun | /x/ | S.", wshrpc.StudyWord{}, false},
	}
	for _, c := range cases {
		got, ok := parseWordLine(c.val, "reply")
		if ok != c.ok || got != c.want {
			t.Errorf("%s: parseWordLine(%q) = %#v %v, want %#v %v", c.name, c.val, got, ok, c.want, c.ok)
		}
	}
}

// an older model answer (the five-field line) still parses, with no definition; the new form is told from it by the sixth
// part reading as a pronunciation, so an old line whose sentence holds pipes stays an old line
func TestParseWordLineOldFormStillParses(t *testing.T) {
	cases := []struct {
		name string
		val  string
		want wshrpc.StudyWord
	}{
		{
			"five fields",
			"flaky | không ổn định | adjective | /ˈfleɪki/ | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "The test is flaky.", Source: "reply"},
		},
		{
			"a sentence with one pipe",
			"flaky | không ổn định | adjective | /ˈfleɪki/ | A | B sentence.",
			wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "A | B sentence.", Source: "reply"},
		},
		{
			"a sentence with two pipes makes seven parts and is still the old form",
			"flaky | không ổn định | adjective | /ˈfleɪki/ | A | B | C sentence.",
			wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Ipa: "/ˈfleɪki/", Sentence: "A | B | C sentence.", Source: "reply"},
		},
		{
			"four fields, a sentence in place of the pronunciation",
			"flaky | không ổn định | adjective | The test is flaky.",
			wshrpc.StudyWord{Word: "flaky", Vi: "không ổn định", Pos: "adjective", Sentence: "The test is flaky.", Source: "reply"},
		},
		{
			"an empty pronunciation in the old form",
			"TTL | thời gian sống | noun | | Entries expire after their TTL.",
			wshrpc.StudyWord{Word: "TTL", Vi: "thời gian sống", Pos: "noun", Sentence: "Entries expire after their TTL.", Source: "reply"},
		},
	}
	for _, c := range cases {
		got, ok := parseWordLine(c.val, "reply")
		if !ok || got != c.want {
			t.Errorf("%s: parseWordLine(%q) = %#v %v, want %#v", c.name, c.val, got, ok, c.want)
		}
	}
}

func TestParseWordLinesOfAReadingAndAReplyCarryTheDefinition(t *testing.T) {
	reading := `OWN: Please read this.
WORD: bottleneck | the slow part that slows down the whole system | choke point | điểm nghẽn | noun | /ˈbɑːtlnek/ | The database is the bottleneck.
WORD: stale | cũ, hết hạn | adjective | /steɪl/ | An older model wrote this one.
SHORT: s
VI: v`
	note, ok := ParseNote("reading", reading)
	if !ok || len(note.Words) != 2 {
		t.Fatalf("note = %#v %v", note, ok)
	}
	if w := note.Words[0]; w.Def != "the slow part that slows down the whole system" || w.Syn != "choke point" || w.Vi != "điểm nghẽn" ||
		w.Pos != "noun" || w.Ipa != "/ˈbɑːtlnek/" || w.Sentence != "The database is the bottleneck." || w.Source != "paste" {
		t.Errorf("the new line = %#v", w)
	}
	if w := note.Words[1]; w.Def != "" || w.Syn != "" || w.Vi != "cũ, hết hạn" || w.Ipa != "/steɪl/" {
		t.Errorf("the old line = %#v, want no definition", w)
	}

	reply := "SHORT: s\nVI: v\nWORD: flaky | sometimes fails | unreliable | không ổn định | adjective | /ˈfleɪki/ | The test is flaky."
	note, ok = ParseNote("reply", reply)
	if !ok || len(note.Words) != 1 || note.Words[0].Def != "sometimes fails" || note.Words[0].Syn != "unreliable" || note.Words[0].Source != "reply" {
		t.Errorf("a reply's words = %#v %v", note.Words, ok)
	}
}

func TestParseNoteCutsALongSentence(t *testing.T) {
	long := strings.Repeat("word ", 100)
	note, ok := ParseNote("reply", "SHORT: s\nWORD: stale | cũ | adjective | /x/ | "+long)
	if !ok || len([]rune(note.Words[0].Sentence)) > noteSentenceRunes+1 {
		t.Fatalf("sentence of %d runes", len([]rune(note.Words[0].Sentence)))
	}
}

func TestParseNoteKindsPassThroughCategorizeKind(t *testing.T) {
	cases := []struct{ line, kind string }{
		{"FIX: a => b | vì | article", "article"},                // an id is itself
		{"FIX: a => b | vì | third-s", "third-s"},                // an id with a dash
		{"FIX: a => b | vì | Word-Order", "word-order"},          // in any case
		{"FIX: a => b | vì | missing the", "article"},            // free text goes through the keyword table
		{"FIX: a => b | vì | past tense in stories", "tense"},    //
		{"FIX: a => b | vì | subject-verb agreement", "third-s"}, //
		{"FIX: a => b | vì | modal verbs", "other"},              // no row knows it
		{"FIX: a => b | vì |  ", ""},                             // no kind written: none made up
		{"FIX: a => b | vì", ""},
		{"FIX: a => b", ""},
	}
	for _, c := range cases {
		note, ok := ParseNote("user", "BETTER: x\n"+c.line)
		if !ok || len(note.Fixes) != 1 || note.Fixes[0].Kind != c.kind {
			t.Errorf("%q: fixes = %#v (ok %v), want the kind %q", c.line, note.Fixes, ok, c.kind)
		}
		if note.Fixes[0].Tip != "" {
			t.Errorf("%q: the parser set a tip mode %q: that is the service's call", c.line, note.Fixes[0].Tip)
		}
	}
}

func TestParseNoteAMixedMessageHasSaysAndVerdictFixWithNoFixes(t *testing.T) {
	answer := `BETTER: Please clean up this function: merge the two functions into one.
SAY: gộp 2 hàm lại => merge the two functions
ALSO: Could you tidy this up? I want the two functions merged.`
	note, ok := ParseNote("user", answer)
	if !ok {
		t.Fatal("not ok")
	}
	want := wshrpc.StudyNote{
		Kind: "user", State: "done", Verdict: "fix",
		Better: "Please clean up this function: merge the two functions into one.",
		Also:   "Could you tidy this up? I want the two functions merged.",
		Says:   []wshrpc.StudySay{{Vi: "gộp 2 hàm lại", En: "merge the two functions"}},
	}
	if !reflect.DeepEqual(note, want) {
		t.Fatalf("note = %#v\nwant   %#v", note, want)
	}
	// SAY alone, with no BETTER, still makes a fix: the phrase is the correction
	note, ok = ParseNote("user", "SAY: gộp 2 hàm lại => merge the two functions")
	if !ok || note.Verdict != "fix" || note.Better != "" || len(note.Says) != 1 {
		t.Errorf("SAY alone = %#v %v, want verdict fix with the say", note, ok)
	}
}

func TestParseNoteSayLines(t *testing.T) {
	answer := strings.Join([]string{
		"BETTER: Please clean up this function and merge the two functions. It should not break the build.",
		"SAY: “gộp 2 hàm lại” → “merge the two functions”", // the arrows and quotes a FIX line takes
		"- **SAY:** không làm hỏng build => `not break the build`",
		"SAY: no arrow here",
		"SAY:  => merge",
		"SAY: gộp =>  ",
		"SAY: same => Same",
		"say: chạy thử -> try it out",
		"FIX: it should not breaks => it should not break | Sau \"should not\" dùng động từ nguyên mẫu. | tense",
		"ALSO: Merge them, and keep the build green.",
	}, "\n")
	note, ok := ParseNote("user", answer)
	if !ok || note.Verdict != "fix" || len(note.Fixes) != 1 {
		t.Fatalf("note = %#v %v, want verdict fix with the one FIX", note, ok)
	}
	want := []wshrpc.StudySay{
		{Vi: "gộp 2 hàm lại", En: "merge the two functions"},
		{Vi: "không làm hỏng build", En: "not break the build"},
		{Vi: "chạy thử", En: "try it out"},
	}
	if !reflect.DeepEqual(note.Says, want) {
		t.Errorf("says = %#v\nwant  %#v (a line with no arrow, an empty side or two equal sides is dropped)", note.Says, want)
	}
	if note.Fixes[0].Kind != "tense" {
		t.Errorf("the FIX beside the SAY lines = %#v", note.Fixes[0])
	}
}

func TestParseNoteSayWinsOverGoodAndInenWinsOverSay(t *testing.T) {
	// a say is a correction: the message is no "good" one
	note, ok := ParseNote("user", "BETTER: Merge the two functions.\nGOOD: nice\nSAY: gộp 2 hàm => merge the two functions")
	if !ok || note.Verdict != "fix" || note.Good != "" || len(note.Says) != 1 || len(note.Fixes) != 0 {
		t.Errorf("SAY and GOOD = %#v %v, want verdict fix", note, ok)
	}
	// the answer of the Vietnamese shape holds no say
	note, ok = ParseNote("user", "INEN: Merge the two functions.\nSAY: gộp 2 hàm => merge the two functions")
	if !ok || note.Verdict != "vi" || note.InEN != "Merge the two functions." || note.Says != nil {
		t.Errorf("INEN and SAY = %#v %v, want verdict vi with no says", note, ok)
	}
	// SAY lines that name nothing make no fix
	if note, ok := ParseNote("user", "SAY: no arrow\nSAY: a => A"); ok {
		t.Errorf("SAY lines with nothing in them = %#v, want not ok", note)
	}
	// a note with no SAY has none, not an empty list
	if note, _ := ParseNote("user", "BETTER: x\nFIX: a => b | v | article"); note.Says != nil {
		t.Errorf("Says = %#v on a note with no SAY line, want nil", note.Says)
	}
}

func TestParseNoteAReadingTip(t *testing.T) {
	body := "OWN: Read this.\nSHORT: s\nVI: v\n"
	cases := []struct {
		name, line string
		want       *wshrpc.StudyReadTip
	}{
		{"skim", "TIP: skim", &wshrpc.StudyReadTip{Id: "read-skim"}},
		{"long sentence", "TIP: long-sentence | s | subj | verb",
			&wshrpc.StudyReadTip{Id: "read-long-sentence", Sentence: "s", Subject: "subj", Verb: "verb"}},
		{"the ids in full, any case", "**Tip:** READ-SKIM", &wshrpc.StudyReadTip{Id: "read-skim"}},
		{"spaces for dashes", "TIP: long sentence | The build, which we cache, fails. | The build | fails",
			&wshrpc.StudyReadTip{Id: "read-long-sentence", Sentence: "The build, which we cache, fails.", Subject: "The build", Verb: "fails"}},
		{"a sentence with a bar in it", "TIP: long-sentence | a | b sentence | subj | verb",
			&wshrpc.StudyReadTip{Id: "read-long-sentence", Sentence: "a | b sentence", Subject: "subj", Verb: "verb"}},
		{"no subject or verb", "TIP: long-sentence | A very long sentence.",
			&wshrpc.StudyReadTip{Id: "read-long-sentence", Sentence: "A very long sentence."}},
		{"skim with extra fields", "TIP: skim | ignored", &wshrpc.StudyReadTip{Id: "read-skim"}},
		{"an unknown tip", "TIP: banana", nil},
		{"a long sentence with no sentence", "TIP: long-sentence", nil},
		{"a long sentence with an empty sentence", "TIP: long-sentence |  | subj | verb", nil},
		{"no tip line", "ALSO: nothing", nil},
	}
	for _, c := range cases {
		note, ok := ParseNote("reading", body+c.line)
		if !ok || note.Own != "Read this." || note.Short != "s" || note.Vi != "v" {
			t.Errorf("%s: a bad or good TIP made the note %#v %v, want it ok and whole", c.name, note, ok)
			continue
		}
		if !reflect.DeepEqual(note.Tip, c.want) {
			t.Errorf("%s: tip = %#v, want %#v", c.name, note.Tip, c.want)
		}
	}
	// a bad TIP before a good one: the good one is taken
	note, _ := ParseNote("reading", body+"TIP: banana\nTIP: skim")
	if note.Tip == nil || note.Tip.Id != "read-skim" {
		t.Errorf("a bad TIP then a good one = %#v", note.Tip)
	}
	// the first good one wins
	note, _ = ParseNote("reading", body+"TIP: skim\nTIP: long-sentence | s | a | b")
	if note.Tip == nil || note.Tip.Id != "read-skim" {
		t.Errorf("two good TIP lines = %#v", note.Tip)
	}
	// a TIP is no reason for a note: with none of the four lines the note is still not ok
	if note, ok := ParseNote("reading", "TIP: skim"); ok {
		t.Errorf("a TIP alone = %#v, want not ok", note)
	}
	// the other kinds take no TIP
	if note, _ := ParseNote("reply", "SHORT: s\nTIP: skim"); note.Tip != nil {
		t.Errorf("a reply with a TIP line = %#v", note.Tip)
	}
}

func TestParseNoteATipsFieldsAreCut(t *testing.T) {
	long := strings.Repeat("word ", 300)
	note, ok := ParseNote("reading", "SHORT: s\nTIP: long-sentence | "+long+" | "+long+" | "+long)
	if !ok || note.Tip == nil {
		t.Fatalf("note = %#v %v", note, ok)
	}
	if n := len([]rune(note.Tip.Sentence)); n > noteTipSentenceRunes+1 {
		t.Errorf("the tip's sentence has %d runes, want at most %d", n, noteTipSentenceRunes)
	}
	if len([]rune(note.Tip.Subject)) > noteTipPartRunes+1 || len([]rune(note.Tip.Verb)) > noteTipPartRunes+1 {
		t.Errorf("the tip's subject and verb have %d and %d runes, want at most %d", len([]rune(note.Tip.Subject)), len([]rune(note.Tip.Verb)), noteTipPartRunes)
	}
}
