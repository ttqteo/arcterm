// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/binary"
	"errors"
	"os"
	"strings"
	"testing"
	"unicode/utf16"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const boardTestBlock = "cccccccc-3333-4333-8333-333333333333"

func TestBoardDrawNeedsABoardAndSomethingToSay(t *testing.T) {
	sent := 0
	send := func(wshrpc.CommandBoardAgentDrawData) (*wshrpc.BoardAgentDrawRtnData, error) {
		sent++
		return &wshrpc.BoardAgentDrawRtnData{}, nil
	}
	for _, board := range []string{"", "   "} {
		if _, _, _, err := boardDrawStart(boardTestBlock, board, "the briefing", "the steps", false, send); err == nil {
			t.Errorf("board %q: no error", board)
		}
	}
	for _, blank := range []string{"", "  "} {
		_, _, _, err := boardDrawStart(boardTestBlock, "Auth flow", blank, blank, false, send)
		if err == nil || !strings.Contains(err.Error(), "--ask") || !strings.Contains(err.Error(), "--context") {
			t.Errorf("blank %q: err = %v", blank, err)
		}
	}
	if sent != 0 {
		t.Errorf("sent %d requests with no board name, or neither --context nor --ask", sent)
	}
}

func TestBoardDrawSendsTheTrimmedRequest(t *testing.T) {
	cases := []struct {
		name, board, brief, ask string
		want                    wshrpc.CommandBoardAgentDrawData
	}{
		{"ask alone", "Auth flow", " ", " add the retry path ",
			wshrpc.CommandBoardAgentDrawData{BlockId: boardTestBlock, Board: "Auth flow", Ask: "add the retry path"}},
		{"context alone", " auth flow ", " the briefing ", "",
			wshrpc.CommandBoardAgentDrawData{BlockId: boardTestBlock, Board: "auth flow", Context: "the briefing"}},
		{"both", "Auth flow", " the briefing ", " the steps ",
			wshrpc.CommandBoardAgentDrawData{BlockId: boardTestBlock, Board: "Auth flow", Context: "the briefing", Ask: "the steps"}},
	}
	for _, c := range cases {
		var got []wshrpc.CommandBoardAgentDrawData
		send := func(d wshrpc.CommandBoardAgentDrawData) (*wshrpc.BoardAgentDrawRtnData, error) {
			got = append(got, d)
			return &wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered"}, nil
		}
		if _, _, _, err := boardDrawStart(boardTestBlock, c.board, c.brief, c.ask, false, send); err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if len(got) != 1 || got[0] != c.want {
			t.Errorf("%s: sent %+v, want %+v", c.name, got, c.want)
		}
	}
}

// --model reaches the request's RPC data, and an ordinary draw leaves it off
func TestBoardDrawModelFlagIsSent(t *testing.T) {
	for _, model := range []bool{true, false} {
		var got []wshrpc.CommandBoardAgentDrawData
		send := func(d wshrpc.CommandBoardAgentDrawData) (*wshrpc.BoardAgentDrawRtnData, error) {
			got = append(got, d)
			return &wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered"}, nil
		}
		if _, _, _, err := boardDrawStart(boardTestBlock, "Auth flow", " the briefing ", "", model, send); err != nil {
			t.Fatal(err)
		}
		want := wshrpc.CommandBoardAgentDrawData{BlockId: boardTestBlock, Board: "Auth flow", Context: "the briefing", Model: model}
		if len(got) != 1 || got[0] != want {
			t.Errorf("model=%v: sent %+v, want %+v", model, got, want)
		}
	}
}

// the flag is parsed on the command and the long help says what it does
func TestBoardDrawModelFlagIsParsedAndDocumented(t *testing.T) {
	flag := boardDrawCmd.Flags().Lookup("model")
	if flag == nil {
		t.Fatal("wsh board draw has no --model")
	}
	t.Cleanup(func() { flag.Value.Set("false"); flag.Changed = false })
	if flag.DefValue != "false" {
		t.Errorf("--model defaults to %q, want false", flag.DefValue)
	}
	if err := boardDrawCmd.Flags().Set("model", "true"); err != nil {
		t.Fatal(err)
	}
	if on, err := boardDrawCmd.Flags().GetBool("model"); err != nil || !on {
		t.Errorf("--model parsed as (%v, %v), want true", on, err)
	}
	for _, want := range []string{"--model", "model frame", "without naming it"} {
		if !strings.Contains(boardDrawLong, want) {
			t.Errorf("the long help does not say %q", want)
		}
	}
}

func TestBoardDrawCmdMissingBoardFailsBeforeRpcSetup(t *testing.T) {
	err := boardDrawCmd.PreRunE(boardDrawCmd, nil)
	if err == nil || !strings.Contains(err.Error(), `"board"`) {
		t.Errorf("err = %v, want the missing --board error", err)
	}
}

func TestBoardDrawCmdNeitherContextNorAskFailsBeforeRpcSetup(t *testing.T) {
	flag := boardDrawCmd.Flags().Lookup("board")
	t.Cleanup(func() { flag.Value.Set(""); flag.Changed = false })
	if err := boardDrawCmd.Flags().Set("board", "Auth flow"); err != nil {
		t.Fatal(err)
	}
	err := boardDrawCmd.PreRunE(boardDrawCmd, nil)
	if err == nil || !strings.Contains(err.Error(), "--context") || !strings.Contains(err.Error(), "--ask") {
		t.Errorf("err = %v, want the neither --context nor --ask error", err)
	}
}

// each line is the one the cockpit skill quotes, so a change here changes what an agent is told to expect
func TestBoardDrawPrintsTheLine(t *testing.T) {
	cases := []struct {
		name       string
		rtn        wshrpc.BoardAgentDrawRtnData
		wantLine   string
		wantFailed bool
	}{
		{"answered", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered", Added: 7, Changed: 2, Removed: 1},
			`Drawn on board "Auth flow": +7 shapes, 2 changed, 1 removed.`, false},
		{"answered, a shape moved apart", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered", Changed: 1, Spread: 1},
			`Drawn on board "Auth flow": +0 shapes, 1 changed, 0 removed. Moved 1 shape apart so none overlaps.`, false},
		{"answered, overlaps left", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered", Added: 3, Spread: 2,
			Overlaps: []string{`"Login" on "Token"`, `"Note" on "Login"`}},
			`Drawn on board "Auth flow": +3 shapes, 0 changed, 0 removed. Moved 2 shapes apart so none overlaps.` +
				` Still overlapping: "Login" on "Token"; "Note" on "Login": ask the board to move them apart.`, false},
		{"answered with nothing changed", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answered"},
			`Drawn on board "Auth flow": +0 shapes, 0 changed, 0 removed.`, false},
		{"still answering", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "answering"},
			`Still drawing on board "Auth flow"; its card in Chat shows when it lands.`, false},
		{"failed", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "failed", Reason: "the drawer timed out"},
			`Couldn't draw on board "Auth flow": the drawer timed out`, true},
		{"failed with no reason", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "failed"},
			`Couldn't draw on board "Auth flow": no reason given`, true},
		{"a state wavesrv does not send", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth flow", State: "stopped"},
			`Couldn't draw on board "Auth flow": the drawer answered with an unknown state "stopped"`, true},
		{"the name the board has wins over the one typed", wshrpc.BoardAgentDrawRtnData{BoardName: "Auth Flow", State: "answered"},
			`Drawn on board "Auth Flow": +0 shapes, 0 changed, 0 removed.`, false},
		{"no name back: the one typed", wshrpc.BoardAgentDrawRtnData{State: "failed", Reason: "x"},
			`Couldn't draw on board "auth flow": x`, true},
	}
	for _, c := range cases {
		send := func(wshrpc.CommandBoardAgentDrawData) (*wshrpc.BoardAgentDrawRtnData, error) {
			rtn := c.rtn
			return &rtn, nil
		}
		line, _, failed, err := boardDrawStart(boardTestBlock, " auth flow ", "the briefing", "", false, send)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if line != c.wantLine || failed != c.wantFailed {
			t.Errorf("%s: got (%q, failed=%v), want (%q, failed=%v)", c.name, line, failed, c.wantLine, c.wantFailed)
		}
	}
}

func TestBoardDrawContextFileDecodes(t *testing.T) {
	const brief = "Vẽ luồng \"retry\"\nhai dòng"
	utf16le := []byte{0xFF, 0xFE}
	utf16be := []byte{0xFE, 0xFF}
	for _, u := range utf16.Encode([]rune(brief)) {
		utf16le = binary.LittleEndian.AppendUint16(utf16le, u)
		utf16be = binary.BigEndian.AppendUint16(utf16be, u)
	}
	cases := []struct {
		name string
		data []byte
	}{
		{"utf-8", []byte(brief)},
		{"utf-8 with a bom", append([]byte{0xEF, 0xBB, 0xBF}, brief...)},
		{"utf-16 le", utf16le},
		{"utf-16 be", utf16be},
	}
	for _, c := range cases {
		readFile := func(p string) ([]byte, error) {
			if p != "brief.txt" {
				t.Fatalf("%s: read %q", c.name, p)
			}
			return c.data, nil
		}
		got, err := readBoardContext("brief.txt", nil, readFile)
		if err != nil || got != brief {
			t.Errorf("%s: got (%q, %v), want %q", c.name, got, err, brief)
		}
	}
	got, err := readBoardContext("-", strings.NewReader(brief), nil)
	if err != nil || got != brief {
		t.Errorf("stdin: got (%q, %v), want %q", got, err, brief)
	}
}

func TestBoardDrawContextFileRefuses(t *testing.T) {
	missing := func(string) ([]byte, error) { return nil, os.ErrNotExist }
	if _, err := readBoardContext("nope.txt", nil, missing); err == nil || !strings.Contains(err.Error(), "--context-file") {
		t.Errorf("missing file: err = %v", err)
	}
	if _, err := readBoardContext("-", strings.NewReader(strings.Repeat("x", maxBoardContextBytes+1)), nil); err == nil {
		t.Error("an oversized stdin: no error")
	}
	if _, err := decodeBoardContext([]byte{0xC3, 0x28}); err == nil {
		t.Error("invalid utf-8: no error")
	}
	if _, err := decodeBoardContext([]byte{0xFF, 0xFE, 0x41}); err == nil {
		t.Error("odd utf-16: no error")
	}
}

func TestBoardDrawCmdContextAndContextFileRefused(t *testing.T) {
	flags := boardDrawCmd.Flags()
	t.Cleanup(func() {
		for _, name := range []string{"board", "context", "context-file"} {
			f := flags.Lookup(name)
			f.Value.Set("")
			f.Changed = false
		}
	})
	flags.Set("board", "Auth flow")
	flags.Set("context", "the briefing")
	flags.Set("context-file", "brief.txt")
	err := boardDrawCmd.PreRunE(boardDrawCmd, nil)
	if err == nil || !strings.Contains(err.Error(), "not both") {
		t.Errorf("err = %v, want the not-both error", err)
	}
}

func TestBoardDrawRpcErrorIsReturned(t *testing.T) {
	boom := errors.New("boards are for Claude agents")
	send := func(wshrpc.CommandBoardAgentDrawData) (*wshrpc.BoardAgentDrawRtnData, error) { return nil, boom }
	line, _, failed, err := boardDrawStart(boardTestBlock, "Auth flow", "the briefing", "", false, send)
	if !errors.Is(err, boom) || line != "" || failed {
		t.Errorf("got (%q, failed=%v, %v), want the rpc error alone", line, failed, err)
	}
}
