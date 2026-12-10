// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

import (
	"bytes"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// readCounts counts, per file name, the reads List makes through the readCouncilFile seam.
type readCounts struct {
	mu sync.Mutex
	n  map[string]int
}

func (r *readCounts) of(name string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.n[name]
}

// spyReads counts the reads of the files in dir for the rest of the test.
func spyReads(t *testing.T, dir string) *readCounts {
	t.Helper()
	counts := &readCounts{n: map[string]int{}}
	prev := readCouncilFile
	readCouncilFile = func(path string) (*Council, error) {
		if filepath.Dir(path) == dir {
			counts.mu.Lock()
			counts.n[filepath.Base(path)]++
			counts.mu.Unlock()
		}
		return prev(path)
	}
	restoreAfterRuns(t, func() { readCouncilFile = prev })
	return counts
}

func listedIds(t *testing.T) []string {
	t.Helper()
	got, err := List("")
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	ids := []string{}
	for _, c := range got {
		ids = append(ids, c.Id)
	}
	return ids
}

func listedCouncil(t *testing.T, id string) *Council {
	t.Helper()
	got, err := List("")
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	for _, c := range got {
		if c.Id == id {
			return c
		}
	}
	t.Fatalf("List holds no council %q", id)
	return nil
}

func TestListReadsOnlyChangedCouncils(t *testing.T) {
	root := useTempRoot(t)
	tickClock(t)
	reads := spyReads(t, filepath.Join(root, CouncilsDir))
	for _, id := range []string{"a", "b", "c"} {
		if err := Save(sampleCouncil(id, `D:\p`)); err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		if ids := listedIds(t); len(ids) != 3 {
			t.Fatalf("List = %v, want the three councils", ids)
		}
	}
	for _, id := range []string{"a", "b", "c"} {
		if n := reads.of(id + ".json"); n != 1 {
			t.Errorf("%s was read %d times by two Lists of an unchanged folder, want once in all", id, n)
		}
	}

	// a Save that changes the size: that council is read again and comes back as saved, the others are not read
	b, err := Load("b")
	if err != nil {
		t.Fatal(err)
	}
	b.Feature = "Idle sleep for services, longer than it was"
	if err := Save(b); err != nil {
		t.Fatal(err)
	}
	if got := listedCouncil(t, "b"); got.Feature != b.Feature {
		t.Errorf("b after its Save lists Feature %q, want %q", got.Feature, b.Feature)
	}
	for id, want := range map[string]int{"a": 1, "b": 2, "c": 1} {
		if n := reads.of(id + ".json"); n != want {
			t.Errorf("after b's Save, %s has been read %d times, want %d", id, n, want)
		}
	}

	// a file changed from outside at the same size: its new modification time is enough to read it again
	path := filepath.Join(root, CouncilsDir, "c.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	edited := bytes.Replace(raw, []byte("Idle sleep for services"), []byte("Idle sleep for servicez"), 1)
	if len(edited) != len(raw) || bytes.Equal(edited, raw) {
		t.Fatalf("the edit must keep the size and change the bytes: %d -> %d", len(raw), len(edited))
	}
	if err := os.WriteFile(path, edited, 0o644); err != nil {
		t.Fatal(err)
	}
	later := before.ModTime().Add(time.Hour)
	if err := os.Chtimes(path, later, later); err != nil {
		t.Fatal(err)
	}
	if got := listedCouncil(t, "c"); got.Feature != "Idle sleep for servicez" {
		t.Errorf("c rewritten from outside lists Feature %q, want the new bytes", got.Feature)
	}
	if n := reads.of("c.json"); n != 2 {
		t.Errorf("c has been read %d times after a same-size rewrite with a new mtime, want 2", n)
	}
	if n := reads.of("a.json"); n != 1 {
		t.Errorf("a has been read %d times, want still once", n)
	}
}

func TestListDropsRemovedCouncils(t *testing.T) {
	root := useTempRoot(t)
	tickClock(t)
	reads := spyReads(t, filepath.Join(root, CouncilsDir))
	for _, id := range []string{"a", "b"} {
		if err := Save(sampleCouncil(id, `D:\p`)); err != nil {
			t.Fatal(err)
		}
	}
	if ids := listedIds(t); len(ids) != 2 {
		t.Fatalf("List = %v, want both", ids)
	}

	// a file that goes (here by hand, as a sync client or the person would) leaves the list
	path := filepath.Join(root, CouncilsDir, "b.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if ids := listedIds(t); len(ids) != 1 || ids[0] != "a" {
		t.Fatalf("after b's file went, List = %v, want [a]", ids)
	}

	// the entry went with the file: the same bytes put back with the same mtime are read again, not served from before
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if ids := listedIds(t); len(ids) != 2 {
		t.Fatalf("with b's file back, List = %v, want both", ids)
	}
	if n := reads.of("b.json"); n != 2 {
		t.Errorf("b has been read %d times, want 2: the entry for a removed file must go with it", n)
	}
	if n := reads.of("a.json"); n != 1 {
		t.Errorf("a has been read %d times, want once", n)
	}

	// and so does a council Remove moves to the trash
	if err := Remove("a"); err != nil {
		t.Fatal(err)
	}
	if ids := listedIds(t); len(ids) != 1 || ids[0] != "b" {
		t.Fatalf("after Remove(a), List = %v, want [b]", ids)
	}
}

func listHolds(path string) bool {
	listMu.Lock()
	defer listMu.Unlock()
	_, ok := listCache[path]
	return ok
}

// A Save or a Remove drops List's copy of its file at once, before the next List looks at the folder.
func TestWritesDropTheListedCopy(t *testing.T) {
	root := useTempRoot(t)
	tickClock(t)
	path := filepath.Join(root, CouncilsDir, "a.json")
	if err := Save(sampleCouncil("a", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	if ids := listedIds(t); len(ids) != 1 || !listHolds(path) {
		t.Fatalf("List = %v, holds a.json: %v; want it listed and held", ids, listHolds(path))
	}
	a, err := Load("a")
	if err != nil {
		t.Fatal(err)
	}
	if err := Save(a); err != nil {
		t.Fatal(err)
	}
	if listHolds(path) {
		t.Error("a Save left List's copy of the file")
	}
	listedIds(t)
	if _, err := Update("a", func(c *Council) error { c.Question = "Another?"; return nil }); err != nil {
		t.Fatal(err)
	}
	if listHolds(path) {
		t.Error("an Update left List's copy of the file")
	}
	listedIds(t)
	if !listHolds(path) {
		t.Fatal("List did not hold the file after reading it")
	}
	if err := Remove("a"); err != nil {
		t.Fatal(err)
	}
	if listHolds(path) {
		t.Error("a Remove left List's copy of the file")
	}
}

// lockedBuffer is a log sink that other goroutines' log lines can reach while the test reads it.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.Write(p)
}

func (l *lockedBuffer) linesNaming(name string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for line := range strings.SplitSeq(l.buf.String(), "\n") {
		if strings.Contains(line, name) {
			n++
		}
	}
	return n
}

func TestListLogsBrokenCouncilOnce(t *testing.T) {
	root := useTempRoot(t)
	tickClock(t)
	dir := filepath.Join(root, CouncilsDir)
	reads := spyReads(t, dir)
	var logged lockedBuffer
	prevOut := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(prevOut) })

	if err := Save(sampleCouncil("good", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	broken := filepath.Join(dir, "broken.json")
	if err := os.WriteFile(broken, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if ids := listedIds(t); len(ids) != 1 || ids[0] != "good" {
			t.Fatalf("List = %v, want [good]: a broken file is left out", ids)
		}
	}
	if n := reads.of("broken.json"); n != 1 {
		t.Errorf("the broken file was read %d times over three Lists while unchanged, want once", n)
	}
	if n := logged.linesNaming("broken.json"); n != 1 {
		t.Errorf("%d log lines name the broken file after three Lists, want exactly 1", n)
	}

	// changed, it is a new version: read again, and logged again while it still does not parse
	if err := os.WriteFile(broken, []byte("{{"), 0o644); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if ids := listedIds(t); len(ids) != 1 {
			t.Fatalf("List = %v, want [good]", ids)
		}
	}
	if n := reads.of("broken.json"); n != 2 {
		t.Errorf("the changed broken file has been read %d times, want 2", n)
	}
	if n := logged.linesNaming("broken.json"); n != 2 {
		t.Errorf("%d log lines name the broken file after it changed once, want 2 (one per version)", n)
	}

	// mended, it joins the list
	fixture := `{"id":"broken","project":"D:\\p","feature":"f","experts":[],"state":"done","round":3,"tokens":0,"calls":0,"created":1,"updated":2}`
	if err := os.WriteFile(broken, []byte(fixture), 0o644); err != nil {
		t.Fatal(err)
	}
	if ids := listedIds(t); len(ids) != 2 {
		t.Errorf("after the file was mended List = %v, want both councils", ids)
	}
}

// A file that cannot be read for a moment (Windows refusing it while a rename replaces it) is no verdict on the
// council: it is left out of that List only, and read again by the next.
func TestListRetriesAFileItCouldNotRead(t *testing.T) {
	useTempRoot(t)
	tickClock(t)
	for _, id := range []string{"a", "b"} {
		if err := Save(sampleCouncil(id, `D:\p`)); err != nil {
			t.Fatal(err)
		}
	}
	prev := readCouncilFile
	t.Cleanup(func() { readCouncilFile = prev })
	var failedOnce bool
	readCouncilFile = func(path string) (*Council, error) {
		if filepath.Base(path) == "a.json" && !failedOnce {
			failedOnce = true
			return nil, &fs.PathError{Op: "open", Path: path, Err: errors.New("the process cannot access the file")}
		}
		return prev(path)
	}
	if ids := listedIds(t); len(ids) != 1 || ids[0] != "b" {
		t.Fatalf("List with a unreadable = %v, want [b]", ids)
	}
	if ids := listedIds(t); len(ids) != 2 {
		t.Fatalf("the next List = %v, want both: a read error must not be remembered", ids)
	}
}

func TestListSeesSameSizeSave(t *testing.T) {
	// Saves of one council usually keep its size (fixed-width ids and millisecond stamps), and two can land in one
	// modification-time tick, so the size and mtime a List holds cannot tell them apart: the Save has to.
	t.Run("one after another", func(t *testing.T) {
		root := useTempRoot(t)
		tickClock(t)
		path := filepath.Join(root, CouncilsDir, "c1.json")
		c := sampleCouncil("c1", `D:\p`)
		features := []string{"Idle sleep for services", "Idle sleep for servicez"}
		var size int64
		for i := range 100 {
			c.Feature = features[i%2]
			if err := Save(c); err != nil {
				t.Fatal(err)
			}
			info, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if i == 0 {
				size = info.Size()
			} else if info.Size() != size {
				t.Fatalf("save %d is %d bytes, the first was %d: the test needs same-size saves", i, info.Size(), size)
			}
			if got := listedCouncil(t, "c1"); got.Feature != c.Feature {
				t.Fatalf("after save %d List shows Feature %q, want %q", i, got.Feature, c.Feature)
			}
		}
	})

	t.Run("same mtime", func(t *testing.T) {
		root := useTempRoot(t)
		tickClock(t)
		path := filepath.Join(root, CouncilsDir, "c1.json")
		c := sampleCouncil("c1", `D:\p`)
		if err := Save(c); err != nil {
			t.Fatal(err)
		}
		first, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if got := listedCouncil(t, "c1"); got.Feature != c.Feature {
			t.Fatalf("List shows Feature %q, want %q", got.Feature, c.Feature)
		}

		c.Feature = "Idle sleep for servicez"
		if err := Save(c); err != nil {
			t.Fatal(err)
		}
		// the second save lands in the same clock tick as the first
		if err := os.Chtimes(path, first.ModTime(), first.ModTime()); err != nil {
			t.Fatal(err)
		}
		second, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if second.Size() != first.Size() || !second.ModTime().Equal(first.ModTime()) {
			t.Fatalf("the saves must share a size and an mtime: %d %v, then %d %v", first.Size(), first.ModTime(), second.Size(), second.ModTime())
		}
		if got := listedCouncil(t, "c1"); got.Feature != c.Feature {
			t.Fatalf("after a same-size, same-mtime Save List shows Feature %q, want %q", got.Feature, c.Feature)
		}
	})
}

// A List that read a council before a Save replaced it must not keep what it read: the file's size and mtime it
// holds are the new file's when the Save shares them, and the entry would be served for good.
func TestListKeepsNothingAWriteOverlapped(t *testing.T) {
	root := useTempRoot(t)
	tickClock(t)
	path := filepath.Join(root, CouncilsDir, "c1.json")
	c := sampleCouncil("c1", `D:\p`)
	if err := Save(c); err != nil {
		t.Fatal(err)
	}
	first, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}

	prev := readCouncilFile
	t.Cleanup(func() { readCouncilFile = prev })
	var once sync.Once
	readCouncilFile = func(p string) (*Council, error) {
		old, err := prev(p)
		once.Do(func() {
			// a Save lands right after that read, with the same size, in the same mtime tick
			next := sampleCouncil("c1", `D:\p`)
			next.Feature = "Idle sleep for servicez"
			if err := Save(next); err != nil {
				t.Errorf("Save during the List: %v", err)
			}
			if err := os.Chtimes(path, first.ModTime(), first.ModTime()); err != nil {
				t.Errorf("Chtimes: %v", err)
			}
		})
		return old, err
	}

	if got := listedCouncil(t, "c1"); got.Feature != c.Feature {
		t.Fatalf("the overlapped List shows Feature %q, want what it read: %q", got.Feature, c.Feature)
	}
	if got := listedCouncil(t, "c1"); got.Feature != "Idle sleep for servicez" {
		t.Fatalf("the List after it shows Feature %q, want the saved one: the overlapped List kept a stale read", got.Feature)
	}
}
