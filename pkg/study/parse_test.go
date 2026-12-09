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
			{Wrong: "is fail", Right: "is failing", Why: `Sau "is" dùng V-ing cho việc đang xảy ra.`, Kind: "is + verb"},
			{Wrong: "zig is not found", Right: "it can't find zig", Why: "Câu chủ động nghe tự nhiên hơn.", Kind: "passive voice"},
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
		note.Fixes[1].Kind != "missing the" {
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
		{Wrong: "a", Right: "b", Why: "one | two | three", Kind: "kind"},
		{Wrong: "c", Right: "d", Why: "vì", Kind: "kind"},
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

func TestParseNoteCutsALongSentence(t *testing.T) {
	long := strings.Repeat("word ", 100)
	note, ok := ParseNote("reply", "SHORT: s\nWORD: stale | cũ | adjective | /x/ | "+long)
	if !ok || len([]rune(note.Words[0].Sentence)) > noteSentenceRunes+1 {
		t.Fatalf("sentence of %d runes", len([]rune(note.Words[0].Sentence)))
	}
}
