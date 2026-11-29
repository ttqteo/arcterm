// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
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
	out, err := boardSetTexts(boardSetTextFile, []boardTextEdit{{"rect0001", "Retry <path> & back"}}, 99)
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
	out, err := boardSetTexts(boardSetTextFile, []boardTextEdit{{"frame001aaaa", "Part one"}, {"text0002", "tight"}}, 5)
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
		out, err := boardSetTexts(boardSetTextFile, tc.edits, 1)
		if err == nil || !strings.Contains(err.Error(), tc.want) || out != "" {
			t.Errorf("%v: got %q err %v, want an error with %q", tc.edits, out, err, tc.want)
		}
	}
	twins := `{"arc":{"name":"x"},"elements":[{"id":"abcd1111","type":"text","text":"a"},{"id":"abcd2222","type":"text","text":"b"}]}`
	if _, err := boardSetTexts(twins, []boardTextEdit{{"abcd", "x"}}, 1); err == nil || !strings.Contains(err.Error(), "more than one shape") {
		t.Errorf("a prefix of two ids: got %v", err)
	}
	if _, err := boardSetTexts("not json", []boardTextEdit{{"a", "b"}}, 1); err == nil {
		t.Fatal("want an error for a file that is no board")
	}
}

func TestBoardSetTextArgsReadsTheBoardAndPairs(t *testing.T) {
	board, edits, err := boardSetTextArgs("board:4e0f9655", []string{"rect0001", "A", "text0002", "B"})
	if err != nil || board != "board:4e0f9655" || !reflect.DeepEqual(edits, []boardTextEdit{{"rect0001", "A"}, {"text0002", "B"}}) {
		t.Fatalf("got %q %v %v", board, edits, err)
	}
	board, edits, err = boardSetTextArgs("", []string{"board:4e0f9655", "rect0001", "A"})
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
		if _, _, err := boardSetTextArgs("", args); err == nil {
			t.Errorf("%q: want an error", args)
		}
	}
}
