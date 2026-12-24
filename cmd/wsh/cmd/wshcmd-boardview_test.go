// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const boardViewFile = `{"arc":{"name":"evopov"},"elements":[
	{"id":"frame001aaaa","type":"frame","name":"One"},
	{"id":"frame002aaaa","type":"frame","name":"Two"},
	{"id":"rect0001aaaa","type":"rectangle","frameId":"frame001aaaa"},
	{"id":"text0001aaaa","type":"text","text":"K1","containerId":"rect0001aaaa"},
	{"id":"text0002aaaa","type":"text","text":"H7","frameId":"frame002aaaa"},
	{"id":"text0003aaaa","type":"text","text":"loose"}
]}`

func TestBoardViewFromListsOnlyTheDrawingInView(t *testing.T) {
	got, err := boardViewFrom(wshrpc.UiBoardView{
		BoardId: "b1", DrawingId: "frame001aaaa", DrawingN: 1, DrawingTitle: "One", Drawings: 2, Selected: []string{"rect0001aaaa"},
	}, boardViewFile)
	if err != nil {
		t.Fatal(err)
	}
	want := boardViewOut{
		BoardId: "b1", Name: "evopov", Drawings: 2,
		Drawing:  &boardViewDrawing{ID: "frame001", N: 1, Title: "One"},
		Selected: []string{"rect0001 K1"},
		Shapes:   []string{"rect0001 K1"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestBoardViewFromWithNoDrawingInView(t *testing.T) {
	got, err := boardViewFrom(wshrpc.UiBoardView{BoardId: "b1", Drawings: 2}, boardViewFile)
	if err != nil || got.Drawing != nil || got.Shapes != nil {
		t.Fatalf("drawings, none in view: got %+v err=%v", got, err)
	}
	// a board with no drawings at all is its loose shapes
	got, err = boardViewFrom(wshrpc.UiBoardView{BoardId: "b1"}, `{"elements":[{"id":"text0003aaaa","type":"text","text":"loose"}]}`)
	if err != nil || !reflect.DeepEqual(got.Shapes, []string{"text0003 loose"}) {
		t.Fatalf("no drawings: got %+v err=%v", got, err)
	}
}

func TestBoardViewFromCapsTheText(t *testing.T) {
	var els []string
	for i := range boardViewMax + 5 {
		els = append(els, fmt.Sprintf(`{"id":"t%07d","type":"text","text":"x"}`, i))
	}
	got, err := boardViewFrom(wshrpc.UiBoardView{BoardId: "b1"}, `{"elements":[`+strings.Join(els, ",")+`]}`)
	if err != nil || len(got.Shapes) != boardViewMax || got.More != 5 {
		t.Fatalf("got %d shapes, more=%d, err=%v", len(got.Shapes), got.More, err)
	}
}
