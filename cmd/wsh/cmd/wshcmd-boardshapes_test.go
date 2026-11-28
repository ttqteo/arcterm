// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"reflect"
	"strings"
	"testing"
)

func TestBoardShapeLinesListsDrawingsThenTextsUnderTheirBox(t *testing.T) {
	data := `{"elements":[
		{"id":"rect0001aaaa","type":"rectangle"},
		{"id":"text0001aaaa","type":"text","text":"23/10 M4: vòng\nthích nghi","originalText":"23/10 M4: vòng thích nghi","containerId":"rect0001aaaa"},
		{"id":"frame001aaaa","type":"frame","name":"Thiết kế 21/10"},
		{"id":"text0002aaaa","type":"text","text":"  loose  label ","containerId":null},
		{"id":"text0003aaaa","type":"text","text":"gone","isDeleted":true},
		{"id":"text0004aaaa","type":"text","text":"   "},
		{"id":"frame002aaaa","type":"frame","name":""}
	]}`
	lines, more, err := boardShapeLines(data, 10)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"frame001 [drawing] Thiết kế 21/10",
		"rect0001 23/10 M4: vòng thích nghi",
		"text0002 loose label",
	}
	if !reflect.DeepEqual(lines, want) || more != 0 {
		t.Fatalf("got %q more=%d, want %q", lines, more, want)
	}
}

func TestBoardShapeLinesCapsAndCountsTheRest(t *testing.T) {
	data := `{"elements":[
		{"id":"a1","type":"text","text":"one"},
		{"id":"a2","type":"text","text":"two"},
		{"id":"a3","type":"text","text":"three"}
	]}`
	lines, more, err := boardShapeLines(data, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 2 || more != 1 {
		t.Fatalf("got %q more=%d", lines, more)
	}
}

func TestBoardShapeLinesRefusesAFileThatIsNoBoard(t *testing.T) {
	if _, _, err := boardShapeLines("not json", 10); err == nil {
		t.Fatal("want an error")
	}
}

func TestShortIdsLengthenWhereTwoShareThePrefix(t *testing.T) {
	got := shortIds([]string{"abcdefgh111", "abcdefgh222", "zzzzzzzzzz", "abcdefgh111", "xy"}, 8)
	want := []string{"abcdefgh1", "abcdefgh2", "zzzzzzzz", "abcdefgh1", "xy"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestBoardRefIDReadsTheReference(t *testing.T) {
	for in, want := range map[string]string{"board:4e0f9655": "4e0f9655", " BOARD:4E0F9655 ": "4e0f9655"} {
		if got, ok := boardRefID(in); !ok || got != want {
			t.Fatalf("%q: got %q %v", in, got, ok)
		}
	}
	for _, in := range []string{"board:", "4e0f9655", "board:xyz", "run:4e0f9655"} {
		if _, ok := boardRefID(in); ok {
			t.Fatalf("%q read as a board reference", in)
		}
	}
}

// after a draw, the drawings its shapes landed in, by the id `wsh board shapes` lists them under, so the agent links the
// drawing it just drew and not one from the list its prompt carried before the drawing existed
func TestBoardDrawnLinesNameTheDrawingsTheShapesLandedIn(t *testing.T) {
	data := `{"elements":[
		{"id":"frame001aaaa","type":"frame","name":"Phương pháp"},
		{"id":"rect0001aaaa","type":"rectangle","frameId":"frame001aaaa"},
		{"id":"frame002aaaa","type":"frame","name":"28/11 Rollback\n(3)"},
		{"id":"frame002bbbb","type":"frame","name":"near twin"},
		{"id":"rect0002aaaa","type":"rectangle","frameId":"frame002aaaa"},
		{"id":"arro0002aaaa","type":"arrow","frameId":"frame002aaaa"},
		{"id":"loose001aaaa","type":"rectangle"},
		{"id":"frame003aaaa","type":"frame","name":""},
		{"id":"rect0003aaaa","type":"rectangle","frameId":"frame003aaaa"}
	]}`
	got := boardDrawnLines(data, "4e0f9655", []string{"rect0002aaaa", "arro0002aaaa", "loose001aaaa", "rect0003aaaa", "gone"})
	want := []string{
		`Drawing frame002a "28/11 Rollback (3)": link it in your reply as [the words](#shape-frame002a).`,
		"Its boxes, to link them too: wsh board shapes board:4e0f9655",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	// a move names the frames it moved: each is its own drawing, in the board's order
	got = boardDrawnLines(data, "4e0f9655", []string{"frame002aaaa", "frame001aaaa"})
	if len(got) != 3 || !strings.HasPrefix(got[0], `Drawing frame001 "Phương pháp"`) || !strings.HasPrefix(got[1], "Drawing frame002a ") {
		t.Fatalf("move: got %q", got)
	}
	for _, ids := range [][]string{nil, {"loose001aaaa"}, {"rect0003aaaa"}} {
		if got := boardDrawnLines(data, "4e0f9655", ids); got != nil {
			t.Errorf("%q: got %q, want none", ids, got)
		}
	}
	if got := boardDrawnLines("not json", "4e0f9655", []string{"x"}); got != nil {
		t.Errorf("bad file: got %q", got)
	}
}
