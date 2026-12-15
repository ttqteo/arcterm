// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

const boardSetTextFile = `{
  "arc": {"name": "Plan", "version": 1},
  "type": "excalidraw",
  "elements": [
    {"id":"rect0001aaaa","type":"rectangle","x":10,"y":20,"width":200,"height":80,"strokeColor":"#1e1e1e","boundElements":[{"type":"text","id":"text0001aaaa"},{"type":"arrow","id":"arro0001aaaa"}],"version":3},
    {"id":"text0001aaaa","type":"text","x":20,"y":40,"width":180,"height":25,"text":"Retyr\npath","originalText":"Retyr path","containerId":"rect0001aaaa","version":5,"updated":1},
    {"id":"arro0001aaaa","type":"arrow","startBinding":{"elementId":"rect0001aaaa"},"version":2},
    {"id":"frame001aaaa","type":"frame","name":"Part 1","version":7},
    {"id":"text0002aaaa","type":"text","text":"loose","originalText":"loose","version":1},
    {"id":"text0003aaaa","type":"text","text":"gone","isDeleted":true}
  ],
  "appState": {"viewBackgroundColor": "#ffffff"},
  "files": {}
}`

func boardSetTextElements(t *testing.T, data string) map[string]map[string]any {
	t.Helper()
	var file struct {
		Elements []map[string]any `json:"elements"`
	}
	if err := json.Unmarshal([]byte(data), &file); err != nil {
		t.Fatal(err)
	}
	out := map[string]map[string]any{}
	for _, e := range file.Elements {
		out[e["id"].(string)] = e
	}
	return out
}

// the label in a box is set by the box's short id as `wsh board shapes` lists it, and nothing else on the board moves
func TestBoardSetTextsSetsOneLabelAndLeavesTheRest(t *testing.T) {
	lines, _, _ := boardShapeLines(boardSetTextFile, 10)
	if lines[1] != "rect0001 Retyr path" {
		t.Fatalf("list: %q", lines)
	}
	out, err := boardSetTexts(boardSetTextFile, []boardTextEdit{{"rect0001", "Retry <path> & back"}}, "", 99)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(out, "{\n  \"arc\": {") {
		t.Fatalf("the arc record is no longer the first key:\n%s", out)
	}
	before, after := boardSetTextElements(t, boardSetTextFile), boardSetTextElements(t, out)
	got := after["text0001aaaa"]
	if got["text"] != "Retry <path> & back" || got["originalText"] != "Retry <path> & back" {
		t.Fatalf("text not set: %v", got)
	}
	if got["version"] != float64(6) || got["updated"] != float64(99) {
		t.Fatalf("version/updated: %v %v", got["version"], got["updated"])
	}
	for _, k := range []string{"text", "originalText", "version", "updated"} {
		delete(got, k)
		delete(before["text0001aaaa"], k)
	}
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("something besides the text changed:\nbefore %v\nafter  %v", before, after)
	}
	if !strings.Contains(out, "Retry <path> & back") {
		t.Fatal("the text was escaped as HTML")
	}
	var file, was map[string]any
	_ = json.Unmarshal([]byte(out), &file)
	_ = json.Unmarshal([]byte(boardSetTextFile), &was)
	for _, k := range []string{"arc", "type", "appState", "files"} {
		if !reflect.DeepEqual(file[k], was[k]) {
			t.Fatalf("%s changed: %v", k, file[k])
		}
	}
	lines, _, _ = boardShapeLines(out, 10)
	want := []string{"frame001 [drawing] Part 1", "rect0001 Retry <path> & back", "text0002 loose"}
	if !reflect.DeepEqual(lines, want) {
		t.Fatalf("list after: %q, want %q", lines, want)
	}
}

func TestBoardSetTextsSetsSeveralAndADrawingTitle(t *testing.T) {
	out, err := boardSetTexts(boardSetTextFile, []boardTextEdit{{"frame001aaaa", "Part one"}, {"text0002", "tight"}}, "", 5)
	if err != nil {
		t.Fatal(err)
	}
	lines, _, _ := boardShapeLines(out, 10)
	want := []string{"frame001 [drawing] Part one", "rect0001 Retyr path", "text0002 tight"}
	if !reflect.DeepEqual(lines, want) {
		t.Fatalf("got %q, want %q", lines, want)
	}
}

// an id the board does not list, or one that names two shapes, writes nothing and names the id
func TestBoardSetTextsRefusesAnIdItCannotPlace(t *testing.T) {
	for _, tc := range []struct {
		edits []boardTextEdit
		want  string
	}{
		{[]boardTextEdit{{"rect0001", "ok"}, {"nope1234", "x"}}, "no shape nope1234"},
		{[]boardTextEdit{{"text0003", "x"}}, "no shape text0003"}, // deleted
		{[]boardTextEdit{{"arro0001", "x"}}, "no shape arro0001"}, // holds no text
		{[]boardTextEdit{{"text0001", "x"}}, "no shape text0001"}, // a label is listed under its box's id
		{[]boardTextEdit{{"rect0001", "a"}, {"rect0001aaaa", "b"}}, "two ids"},
	} {
		out, err := boardSetTexts(boardSetTextFile, tc.edits, "", 1)
		if err == nil || !strings.Contains(err.Error(), tc.want) || out != "" {
			t.Errorf("%v: got %q err %v, want an error with %q", tc.edits, out, err, tc.want)
		}
	}
	twins := `{"arc":{"name":"x"},"elements":[{"id":"abcd1111","type":"text","text":"a"},{"id":"abcd2222","type":"text","text":"b"}]}`
	if _, err := boardSetTexts(twins, []boardTextEdit{{"abcd", "x"}}, "", 1); err == nil || !strings.Contains(err.Error(), "more than one shape") {
		t.Errorf("a prefix of two ids: got %v", err)
	}
	if _, err := boardSetTexts("not json", []boardTextEdit{{"a", "b"}}, "", 1); err == nil {
		t.Fatal("want an error for a file that is no board")
	}
}

func TestBoardSetTextArgsReadsTheBoardAndPairs(t *testing.T) {
	board, edits, err := boardSetTextArgs("board:4e0f9655", "", []string{"rect0001", "A", "text0002", "B"})
	if err != nil || board != "board:4e0f9655" || !reflect.DeepEqual(edits, []boardTextEdit{{"rect0001", "A"}, {"text0002", "B"}}) {
		t.Fatalf("got %q %v %v", board, edits, err)
	}
	board, edits, err = boardSetTextArgs("", "", []string{"board:4e0f9655", "rect0001", "A"})
	if err != nil || board != "board:4e0f9655" || len(edits) != 1 {
		t.Fatalf("positional board: got %q %v %v", board, edits, err)
	}
	for _, args := range [][]string{
		{"rect0001", "A"},                    // no board
		{"board:4e0f9655"},                   // no pairs
		{"board:4e0f9655", "rect0001"},       // no text
		{"board:4e0f9655", "rect0001", "  "}, // empty text
		{"board:4e0f9655", "rect0001", "A", "rect0001", "B"},
	} {
		if _, _, err := boardSetTextArgs("", "", args); err == nil {
			t.Errorf("%q: want an error", args)
		}
	}
}

// a board holding two lane boards (group g1: a lane, two cards, g2: one card with the same lane and card numbers as g1's
// first), an answer box with its bound text and question (g3), a loose text and a drawing. Ids differ in their first 8
// characters, as `wsh board shapes` cuts them.
const boardGridFile = `{
  "arc": {"name": "Status", "version": 1},
  "type": "excalidraw",
  "elements": [
    {"id":"holder01aaaa","type":"rectangle","groupIds":["g1"],"customData":{"role":"lanes","columns":2},"version":1},
    {"id":"lane0001aaaa","type":"rectangle","groupIds":["g1"],"customData":{"role":"lane","lane":1},"version":1},
    {"id":"laneti01aaaa","type":"text","text":"RQ1 · baseline","originalText":"RQ1 · baseline","groupIds":["g1"],"customData":{"role":"lane-title","lane":1},"version":1},
    {"id":"c1box001aaaa","type":"rectangle","backgroundColor":"transparent","groupIds":["g1"],"customData":{"role":"card","lane":1,"card":1},"version":4,"updated":1},
    {"id":"c1title1aaaa","type":"text","text":"Run 1","originalText":"Run 1","groupIds":["g1"],"customData":{"role":"card-title","lane":1,"card":1},"version":2},
    {"id":"c1status1aaa","type":"text","text":"Chạy","originalText":"Chạy","groupIds":["g1"],"customData":{"role":"card-status","lane":1,"card":1},"version":2},
    {"id":"c2box001aaaa","type":"rectangle","backgroundColor":"#74c0fc","groupIds":["g1"],"customData":{"role":"card","lane":1,"card":2,"kind":"active"},"version":7},
    {"id":"c2title1aaaa","type":"text","text":"Run 2","originalText":"Run 2","groupIds":["g1"],"customData":{"role":"card-title","lane":1,"card":2},"version":2},
    {"id":"c2detail1aaa","type":"text","text":"42%","originalText":"42%","groupIds":["g1"],"customData":{"role":"card-detail","lane":1,"card":2},"version":2},
    {"id":"other001aaaa","type":"rectangle","backgroundColor":"transparent","groupIds":["g2"],"customData":{"role":"card","lane":1,"card":1},"version":1},
    {"id":"othertitaaaa","type":"text","text":"Other","originalText":"Other","groupIds":["g2"],"customData":{"role":"card-title","lane":1,"card":1},"version":1},
    {"id":"answerbox001","type":"rectangle","groupIds":["g3"],"customData":{"role":"answer","question":"How many runs a day?","hint":"A number","sent":""},"boundElements":[{"type":"text","id":"answertext01"}],"version":2},
    {"id":"answertext01","type":"text","text":"A number","originalText":"A number","containerId":"answerbox001","groupIds":["g3"],"version":1},
    {"id":"answerquest1","type":"text","text":"How many runs\na day?","originalText":"How many runs\na day?","groupIds":["g3"],"customData":{"role":"answer-question"},"version":1},
    {"id":"loose001aaaa","type":"text","text":"loose","originalText":"loose","version":1},
    {"id":"frame001aaaa","type":"frame","name":"Status","version":1}
  ],
  "appState": {},
  "files": {}
}`

// the keys of an element's customData, in the order the file holds them
func boardSetTextCustomKeys(t *testing.T, data, id string) []string {
	t.Helper()
	var file struct {
		Elements []json.RawMessage `json:"elements"`
	}
	if err := json.Unmarshal([]byte(data), &file); err != nil {
		t.Fatal(err)
	}
	for _, raw := range file.Elements {
		el, err := decodeJSONObject(raw)
		if err != nil {
			t.Fatal(err)
		}
		if string(jsonField(el, "id")) != `"`+id+`"` {
			continue
		}
		custom, err := decodeJSONObject(jsonField(el, "customData"))
		if err != nil {
			t.Fatal(err)
		}
		var keys []string
		for _, f := range custom {
			keys = append(keys, f.key)
		}
		return keys
	}
	t.Fatalf("no element %s", id)
	return nil
}

// --kind refills the box of the card each named text is in: its fill and customData.kind, version bumped, nothing else
// on the board touched, not even the card of another lane board that has the same lane and card numbers
func TestBoardSetTextsKindFillsTheCardBoxOfTheText(t *testing.T) {
	out, err := boardSetTexts(boardGridFile, []boardTextEdit{{"c1status", "Xong"}}, "done", 99)
	if err != nil {
		t.Fatal(err)
	}
	before, after := boardSetTextElements(t, boardGridFile), boardSetTextElements(t, out)
	status := after["c1status1aaa"]
	if status["text"] != "Xong" || status["originalText"] != "Xong" || status["version"] != float64(3) || status["updated"] != float64(99) {
		t.Fatalf("the status text: %v", status)
	}
	box := after["c1box001aaaa"]
	if box["backgroundColor"] != "#8ce99a" || box["version"] != float64(5) || box["updated"] != float64(99) {
		t.Fatalf("the card box: %v", box)
	}
	custom, _ := box["customData"].(map[string]any)
	if custom["kind"] != "done" || custom["role"] != "card" || custom["lane"] != float64(1) || custom["card"] != float64(1) {
		t.Fatalf("the card box's customData: %v", custom)
	}
	if got, want := boardSetTextCustomKeys(t, out, "c1box001aaaa"), []string{"role", "lane", "card", "kind"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("customData keys %v, want %v", got, want)
	}
	for _, id := range []string{"c1status1aaa", "c1box001aaaa"} {
		delete(before, id)
		delete(after, id)
	}
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("something besides the status text and its card changed:\nbefore %v\nafter  %v", before, after)
	}
}

// a card that has a kind takes the new one in place (the key keeps its slot); two texts of one card bump its box once
func TestBoardSetTextsKindReplacesAKindAndBumpsTheBoxOnce(t *testing.T) {
	out, err := boardSetTexts(boardGridFile, []boardTextEdit{{"c2title1", "Run 2b"}, {"c2detail", "7%"}}, "bad", 5)
	if err != nil {
		t.Fatal(err)
	}
	after := boardSetTextElements(t, out)
	box := after["c2box001aaaa"]
	if box["backgroundColor"] != "#ffa8a8" || box["version"] != float64(8) {
		t.Fatalf("the card box: %v", box)
	}
	if custom, _ := box["customData"].(map[string]any); custom["kind"] != "bad" {
		t.Fatalf("customData: %v", custom)
	}
	if got, want := boardSetTextCustomKeys(t, out, "c2box001aaaa"), []string{"role", "lane", "card", "kind"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("customData keys %v, want %v", got, want)
	}
	if after["c2title1aaaa"]["text"] != "Run 2b" || after["c2detail1aaa"]["text"] != "7%" {
		t.Fatalf("texts: %v %v", after["c2title1aaaa"], after["c2detail1aaa"])
	}
	if after["c1box001aaaa"]["backgroundColor"] != "transparent" || after["other001aaaa"]["backgroundColor"] != "transparent" {
		t.Fatal("another card was refilled")
	}
}

// a text in no card, or a card with no box, fails the whole call and writes nothing
func TestBoardSetTextsKindRefusesATextInNoCard(t *testing.T) {
	for _, tc := range []struct {
		edits []boardTextEdit
		want  string
	}{
		{[]boardTextEdit{{"laneti01", "x"}}, "laneti01"},                                                 // a lane's title
		{[]boardTextEdit{{"loose001", "x"}}, "loose001"},                                                 // a text in no group
		{[]boardTextEdit{{"frame001", "x"}}, "frame001"},                                                 // a drawing's title
		{[]boardTextEdit{{"c1status", "Xong"}, {"laneti01", "x"}}, "laneti01"},                           // one good pair does not carry a bad one
		{[]boardTextEdit{{"c1title1", "a"}, {"loose001", "b"}, {"frame001", "c"}}, "loose001, frame001"}, // every shape is named
	} {
		out, err := boardSetTexts(boardGridFile, tc.edits, "done", 1)
		if err == nil || !strings.Contains(err.Error(), tc.want) || !strings.Contains(err.Error(), "card") || out != "" {
			t.Errorf("%v: got %q err %v, want an error naming %q", tc.edits, out, err, tc.want)
		}
	}
	noBox := `{"arc":{"name":"x"},"elements":[{"id":"title001aaaa","type":"text","text":"a","originalText":"a","groupIds":["g"],"customData":{"role":"card-title","lane":1,"card":1}}]}`
	out, err := boardSetTexts(noBox, []boardTextEdit{{"title001", "b"}}, "done", 1)
	if err == nil || !strings.Contains(err.Error(), "no box") || out != "" {
		t.Errorf("a card with no box: got %q err %v", out, err)
	}
	if _, err := boardSetTexts(boardGridFile, []boardTextEdit{{"laneti01", "ok"}}, "", 1); err != nil {
		t.Errorf("without a kind a lane's title is set as before: %v", err)
	}
}

// an answer box's words are the person's: set-text leaves them alone, with a kind or without, and writes nothing
func TestBoardSetTextsRefusesAnAnswerBox(t *testing.T) {
	for _, tc := range []struct {
		edits []boardTextEdit
		kind  string
	}{
		{[]boardTextEdit{{"answerbo", "12"}}, ""},
		{[]boardTextEdit{{"answerbox001", "12"}}, ""},
		{[]boardTextEdit{{"answerbo", "12"}}, "done"},
		{[]boardTextEdit{{"loose001", "fine"}, {"answerbo", "12"}}, ""},
	} {
		out, err := boardSetTexts(boardGridFile, tc.edits, tc.kind, 1)
		if err == nil || !strings.Contains(err.Error(), "answer box") || !strings.Contains(err.Error(), "answerbo") || out != "" {
			t.Errorf("%v %q: got %q err %v, want an error naming the answer box", tc.edits, tc.kind, out, err)
		}
	}
	// its question is no row of its own, so no id of it names a shape
	if _, err := boardSetTexts(boardGridFile, []boardTextEdit{{"answerqu", "x"}}, "", 1); err == nil || !strings.Contains(err.Error(), "no shape answerqu") {
		t.Errorf("the question text: got %v", err)
	}
}

func TestBoardSetTextArgsChecksTheKind(t *testing.T) {
	for _, kind := range []string{"", "done", "bad", "active", "waiting"} {
		if _, _, err := boardSetTextArgs("board:4e0f9655", kind, []string{"c1status", "Xong"}); err != nil {
			t.Errorf("kind %q: %v", kind, err)
		}
	}
	for _, kind := range []string{"green", "Done", " done", "ok"} {
		_, _, err := boardSetTextArgs("board:4e0f9655", kind, []string{"c1status", "Xong"})
		if err == nil || !strings.Contains(err.Error(), kind) {
			t.Errorf("kind %q: got %v, want an error naming it", kind, err)
			continue
		}
		for _, name := range boardkind.Kinds {
			if !strings.Contains(err.Error(), name) {
				t.Errorf("kind %q: the error %q does not name %s", kind, err, name)
			}
		}
	}
}

// --kind "" is a kind that is wrong, not a flag left off: it must not quietly set only the text
func TestBoardSetTextArgsRefuseAnEmptyKindFlag(t *testing.T) {
	read := func(set ...string) error {
		c := &cobra.Command{}
		c.Flags().String("board", "", "")
		c.Flags().String("kind", "", "")
		for _, s := range set {
			if err := c.Flags().Set(strings.SplitN(s, "=", 2)[0], strings.SplitN(s, "=", 2)[1]); err != nil {
				t.Fatal(err)
			}
		}
		_, _, _, err := boardSetTextRead(c, []string{"board:4e0f9655", "c1status", "Xong"})
		return err
	}
	if err := read(); err != nil {
		t.Errorf("no --kind: %v", err)
	}
	if err := read("kind=done"); err != nil {
		t.Errorf("--kind done: %v", err)
	}
	for _, flag := range []string{"kind=", "kind=nope"} {
		if err := read(flag); err == nil || !strings.Contains(err.Error(), "done, bad, active or waiting") {
			t.Errorf("--%s: got %v, want an error naming the four kinds", flag, err)
		}
	}
}

func TestBoardSetTextsHelpNamesTheKinds(t *testing.T) {
	for _, kind := range boardkind.Kinds {
		if !strings.Contains(boardSetTextCmd.Long, kind) || !strings.Contains(boardSetTextCmd.Flag("kind").Usage, kind) {
			t.Errorf("the help of --kind does not name %s", kind)
		}
	}
	if !strings.Contains(boardSetTextCmd.Long, "--kind done") {
		t.Error("the long help has no example with --kind")
	}
}
