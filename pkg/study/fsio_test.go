// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"bufio"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type fsioRow struct {
	Word string `json:"word"`
	Vi   string `json:"vi,omitempty"`
	N    int    `json:"n"`
}

func TestFSIOReadMissingIsNotExist(t *testing.T) {
	var got fsioRow
	err := readJSON(filepath.Join(t.TempDir(), "nope.json"), &got)
	if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("readJSON of a missing file = %v, want os.ErrNotExist", err)
	}
}

func TestFSIOReadUnparsableNamesTheFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "words.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	var got fsioRow
	err := readJSON(path, &got)
	if err == nil {
		t.Fatal("readJSON of an unparsable file returned nil")
	}
	if errors.Is(err, os.ErrNotExist) {
		t.Errorf("an unparsable file must not read as missing: %v", err)
	}
	if !strings.Contains(err.Error(), "words.json") {
		t.Errorf("the error should name the file: %v", err)
	}
	var syn *json.SyntaxError
	if !errors.As(err, &syn) {
		t.Errorf("the error should wrap the parse error: %v", err)
	}
}

func TestFSIOWriteThenReadMakesTheFolders(t *testing.T) {
	path := filepath.Join(t.TempDir(), "days", "2026", "state.json")
	want := fsioRow{Word: "flaky", Vi: "không ổn định", N: 3}
	if err := writeJSON(path, want); err != nil {
		t.Fatalf("writeJSON: %v", err)
	}
	var got fsioRow
	if err := readJSON(path, &got); err != nil {
		t.Fatalf("readJSON: %v", err)
	}
	if got != want {
		t.Errorf("round trip = %+v, want %+v", got, want)
	}
}

func TestFSIOWriteReplacesAndLeavesNoTempFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "state.json")
	for _, n := range []int{1, 2} {
		if err := writeJSON(path, fsioRow{Word: "w", N: n}); err != nil {
			t.Fatalf("writeJSON %d: %v", n, err)
		}
	}
	var got fsioRow
	if err := readJSON(path, &got); err != nil || got.N != 2 {
		t.Fatalf("after two writes = %+v, %v; want the second", got, err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "state.json" {
		names := make([]string, 0, len(entries))
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Errorf("the folder holds %v, want state.json alone (no temp file left)", names)
	}
}

func TestFSIOWriteThatCannotMarshalLeavesTheFileAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	if err := writeJSON(path, fsioRow{Word: "keep", N: 1}); err != nil {
		t.Fatal(err)
	}
	if err := writeJSON(path, make(chan int)); err == nil {
		t.Fatal("writeJSON of a channel returned nil")
	}
	var got fsioRow
	if err := readJSON(path, &got); err != nil || got.Word != "keep" {
		t.Errorf("the failed write changed the file: %+v, %v", got, err)
	}
}

func TestFSIOAppendLineWritesOneJSONObjectPerLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mistakes", "2026-12.jsonl")
	rows := []fsioRow{{Word: "a", N: 1}, {Word: "line\nbreak", Vi: "đ", N: 2}}
	for _, r := range rows {
		if err := appendLine(path, r); err != nil {
			t.Fatalf("appendLine: %v", err)
		}
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var got []fsioRow
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var r fsioRow
		if err := json.Unmarshal(sc.Bytes(), &r); err != nil {
			t.Fatalf("line %q is not one JSON object: %v", sc.Text(), err)
		}
		got = append(got, r)
	}
	if len(got) != len(rows) || got[0] != rows[0] || got[1] != rows[1] {
		t.Errorf("lines = %+v, want %+v", got, rows)
	}
	raw, _ := os.ReadFile(path)
	if !strings.HasSuffix(string(raw), "\n") {
		t.Error("the file should end with a newline so the next append starts a line")
	}
}

func TestFSIOAppendLineThatCannotMarshalWritesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "a.jsonl")
	if err := appendLine(path, make(chan int)); err == nil {
		t.Fatal("appendLine of a channel returned nil")
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("a failed append should not create the file: %v", err)
	}
}
