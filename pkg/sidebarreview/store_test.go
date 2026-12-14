// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidebarreview

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeFile(t *testing.T, dir, name, content string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestStorePrunesAfter30Days(t *testing.T) {
	file := useTempStore(t)
	t0 := time.Date(2026, 11, 1, 9, 0, 0, 0, time.UTC)
	setNow := useClock(t, t0)
	transcript := writeFile(t, t.TempDir(), "old.jsonl", "12345")

	if err := theStore.putRead("old-read", 10, "old summary", "keep"); err != nil {
		t.Fatal(err)
	}
	if err := theStore.keep([]string{transcript}); err != nil {
		t.Fatal(err)
	}

	// 29 days later nothing is old enough to go
	setNow(t0.Add(29 * 24 * time.Hour))
	if err := theStore.putRead("mid-read", 20, "mid summary", "close"); err != nil {
		t.Fatal(err)
	}
	if _, ok := theStore.cachedRead("old-read", 10); !ok {
		t.Fatal("a read 29 days old was pruned")
	}
	if _, ok := theStore.keptSize(transcript); !ok {
		t.Fatal("a kept mark 29 days old was pruned")
	}

	// 31 days after the first writes, the next write drops what was not touched since; what is 2 days old stays
	setNow(t0.Add(31 * 24 * time.Hour))
	if err := theStore.putRead("new-read", 30, "new summary", "keep"); err != nil {
		t.Fatal(err)
	}
	if _, ok := theStore.cachedRead("old-read", 10); ok {
		t.Fatal("a read 31 days untouched was kept")
	}
	if _, ok := theStore.keptSize(transcript); ok {
		t.Fatal("a kept mark 31 days untouched was kept")
	}
	for name, size := range map[string]int64{"mid-read": 20, "new-read": 30} {
		if _, ok := theStore.cachedRead(name, size); !ok {
			t.Fatalf("%s was pruned", name)
		}
	}

	// what is on disk is the pruned store, in the D9 shape
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var onDisk map[string]map[string]map[string]any
	if err := json.Unmarshal(raw, &onDisk); err != nil {
		t.Fatalf("%v in %s", err, raw)
	}
	if len(onDisk["reads"]) != 2 || len(onDisk["kept"]) != 0 {
		t.Fatalf("file: %s", raw)
	}
	e := onDisk["reads"]["mid-read"]
	if e["size"] != float64(20) || e["summary"] != "mid summary" || e["suggest"] != "close" || e["at"] != float64(t0.Add(29*24*time.Hour).Unix()) {
		t.Fatalf("a read entry on disk: %v", e)
	}
	fresh := &store{}
	if _, ok := fresh.cachedRead("mid-read", 20); !ok {
		t.Fatal("a store loaded from the file lost a live read")
	}
	if _, ok := fresh.cachedRead("old-read", 10); ok {
		t.Fatal("a store loaded from the file has the pruned read")
	}
}

func TestStoreKeepNamesPathsItCannotStat(t *testing.T) {
	file := useTempStore(t)
	dir := t.TempDir()
	a := writeFile(t, dir, "a.jsonl", "12345")
	b := writeFile(t, dir, "b.jsonl", "1234567")
	missing := filepath.Join(dir, "gone.jsonl")

	err := theStore.keep([]string{a, missing, b, dir, ""})
	if err == nil {
		t.Fatal("no error for a path that cannot be stat'd")
	}
	if !strings.Contains(err.Error(), missing) || !strings.Contains(err.Error(), `""`) {
		t.Fatalf("the error does not name the paths it skipped: %v", err)
	}
	if strings.Contains(err.Error(), a) || strings.Contains(err.Error(), b) {
		t.Fatalf("the error names a path that was marked: %v", err)
	}
	// the others are marked, and the file holds them
	fresh := &store{}
	for path, want := range map[string]int64{a: 5, b: 7} {
		if got, ok := theStore.keptSize(path); !ok || got != want {
			t.Fatalf("kept size of %s: %d, %v, want %d", path, got, ok, want)
		}
		if got, ok := fresh.keptSize(path); !ok || got != want {
			t.Fatalf("kept size of %s in %s: %d, %v, want %d", path, file, got, ok, want)
		}
	}
	for _, path := range []string{missing, dir, ""} {
		if _, ok := theStore.keptSize(path); ok {
			t.Fatalf("%q was marked", path)
		}
	}
}

func TestStoreKeepRefreshesAnOldMark(t *testing.T) {
	useTempStore(t)
	t0 := time.Date(2026, 11, 1, 9, 0, 0, 0, time.UTC)
	setNow := useClock(t, t0)
	dir := t.TempDir()
	path := writeFile(t, dir, "s.jsonl", "12345")

	if err := theStore.keep([]string{path}); err != nil {
		t.Fatal(err)
	}
	// 20 days on it is kept again at the same size, spelled another way: the mark gets a fresh date
	t20 := t0.Add(20 * 24 * time.Hour)
	setNow(t20)
	if err := theStore.keep([]string{filepath.Join(dir, ".", "s.jsonl")}); err != nil {
		t.Fatal(err)
	}
	if e := theStore.data.Kept[cleanKey(path)]; e.Size != 5 || e.At != t20.Unix() {
		t.Fatalf("mark after the second keep: %+v, want size 5 at %d", e, t20.Unix())
	}
	if len(theStore.data.Kept) != 1 {
		t.Fatalf("one transcript, %d marks: %v", len(theStore.data.Kept), theStore.data.Kept)
	}
	// 40 days after the first keep, a write prunes: the refreshed mark is 20 days old and stays
	setNow(t0.Add(40 * 24 * time.Hour))
	if err := theStore.putRead("x", 1, "s", "keep"); err != nil {
		t.Fatal(err)
	}
	if size, ok := theStore.keptSize(path); !ok || size != 5 {
		t.Fatalf("the refreshed mark was pruned: %d, %v", size, ok)
	}
	// and a mark of an agent that has grown since is rewritten at the new size
	if err := os.WriteFile(path, []byte("1234567890"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := theStore.keep([]string{path}); err != nil {
		t.Fatal(err)
	}
	if size, _ := theStore.keptSize(path); size != 10 {
		t.Fatalf("mark after the file grew: %d, want 10", size)
	}
}
