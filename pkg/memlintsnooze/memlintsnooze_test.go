// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memlintsnooze

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	dirA = `C:\Users\someone\.claude\projects\C--work-a\memory`
	dirB = `C:\Users\someone\.claude\projects\C--work-b\memory`
	now  = int64(1_800_000_000_000)
	day  = int64(24 * 60 * 60 * 1000)
)

func tmpFile(t *testing.T) string {
	t.Helper()
	return filepath.Join(t.TempDir(), ".arc", "memlint-snooze.json")
}

func ptr(v int64) *int64 { return &v }

func mustRead(t *testing.T, path, dir string, at int64) []wshrpc.MemlintSnooze {
	t.Helper()
	recs, err := Read(path, dir, at)
	if err != nil {
		t.Fatalf("Read: %v", err)
	}
	return recs
}

func mustAdd(t *testing.T, path, dir string, problems []string, until *int64, at int64) []wshrpc.MemlintSnooze {
	t.Helper()
	recs, err := Add(path, dir, problems, until, at)
	if err != nil {
		t.Fatalf("Add: %v", err)
	}
	return recs
}

func TestPath(t *testing.T) {
	got := Path(filepath.Join("home", "me"))
	want := filepath.Join("home", "me", ".arc", "memlint-snooze.json")
	if got != want {
		t.Fatalf("Path = %q, want %q", got, want)
	}
}

func TestAddThenRead(t *testing.T) {
	path := tmpFile(t)
	problems := []string{"`a.md` is not in MEMORY.md", "`b.md` has no frontmatter"}

	added := mustAdd(t, path, dirA, problems, ptr(now+day), now)
	if len(added) != 1 {
		t.Fatalf("Add returned %d records, want 1", len(added))
	}
	rec := added[0]
	if rec.Id == "" {
		t.Fatal("Add assigned no id")
	}
	if !slices.Equal(rec.Problems, problems) {
		t.Fatalf("problems = %q, want %q", rec.Problems, problems)
	}
	if rec.Until == nil || *rec.Until != now+day {
		t.Fatalf("until = %v, want %d", rec.Until, now+day)
	}
	if rec.At != now {
		t.Fatalf("at = %d, want %d", rec.At, now)
	}

	read := mustRead(t, path, dirA, now+1)
	if len(read) != 1 || read[0].Id != rec.Id || !slices.Equal(read[0].Problems, problems) {
		t.Fatalf("Read = %+v, want the record Add returned (%+v)", read, rec)
	}
}

func TestAddKeepsEveryRecordOfADir(t *testing.T) {
	path := tmpFile(t)
	first := mustAdd(t, path, dirA, []string{"old issue"}, nil, now)
	second := mustAdd(t, path, dirA, []string{"new issue"}, ptr(now+7*day), now+1)
	if len(second) != 2 {
		t.Fatalf("a second Add left %d records, want 2: %+v", len(second), second)
	}
	if second[0].Id != first[0].Id {
		t.Fatalf("the first record changed: %+v", second)
	}
	if second[0].Id == second[1].Id {
		t.Fatalf("two records share the id %q", second[0].Id)
	}
}

func TestAddKeepsOtherDirsApart(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"in a"}, nil, now)
	mustAdd(t, path, dirB, []string{"in b"}, nil, now)

	a := mustRead(t, path, dirA, now)
	b := mustRead(t, path, dirB, now)
	if len(a) != 1 || a[0].Problems[0] != "in a" {
		t.Fatalf("dir a = %+v", a)
	}
	if len(b) != 1 || b[0].Problems[0] != "in b" {
		t.Fatalf("dir b = %+v", b)
	}
}

func TestAddForeverRoundTripsNull(t *testing.T) {
	path := tmpFile(t)
	added := mustAdd(t, path, dirA, []string{"x"}, nil, now)
	if added[0].Until != nil {
		t.Fatalf("Add(until nil) returned until %v", *added[0].Until)
	}

	// in the file, Don't remind again is a JSON null, not a missing key and not 0
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string][]map[string]any
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("the file is not the dir -> records map: %v\n%s", err, raw)
	}
	until, has := file[dirA][0]["until"]
	if !has || until != nil {
		t.Fatalf("file until = %v (present %v), want an explicit null\n%s", until, has, raw)
	}

	// and so is it on the wire
	read := mustRead(t, path, dirA, now+1000*day)
	if len(read) != 1 || read[0].Until != nil {
		t.Fatalf("a forever record read back as %+v", read)
	}
	wire, err := json.Marshal(read)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(wire), `"until":null`) {
		t.Fatalf("wire JSON = %s, want until null", wire)
	}
}

func TestAddWritesTheDocumentedShape(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"p1", "p2"}, ptr(now+day), now)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string][]struct {
		Id       string   `json:"id"`
		Problems []string `json:"problems"`
		Until    *int64   `json:"until"`
		At       int64    `json:"at"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	recs := file[dirA]
	if len(recs) != 1 || recs[0].Id == "" || !slices.Equal(recs[0].Problems, []string{"p1", "p2"}) ||
		recs[0].Until == nil || *recs[0].Until != now+day || recs[0].At != now {
		t.Fatalf("file = %s", raw)
	}
}

func TestAddNeedsProblemsAndDir(t *testing.T) {
	path := tmpFile(t)
	if _, err := Add(path, dirA, nil, nil, now); err == nil {
		t.Fatal("Add with no problems did not fail")
	}
	if _, err := Add(path, "", []string{"x"}, nil, now); err == nil {
		t.Fatal("Add with no dir did not fail")
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("a refused Add still wrote the file")
	}
}

func TestAddConcurrentKeepsEveryRecord(t *testing.T) {
	path := tmpFile(t)
	const n = 24
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			if _, err := Add(path, dirA, []string{fmt.Sprintf("issue %d", i)}, nil, now); err != nil {
				t.Errorf("Add %d: %v", i, err)
			}
		})
	}
	wg.Wait()
	recs := mustRead(t, path, dirA, now)
	if len(recs) != n {
		t.Fatalf("%d concurrent Adds left %d records", n, len(recs))
	}
	ids := map[string]bool{}
	for _, rec := range recs {
		ids[rec.Id] = true
	}
	if len(ids) != n {
		t.Fatalf("ids are not unique: %d distinct of %d", len(ids), n)
	}
}

func TestRemoveLeavesTheOtherRecord(t *testing.T) {
	path := tmpFile(t)
	keep := mustAdd(t, path, dirA, []string{"kept"}, nil, now)[0]
	both := mustAdd(t, path, dirA, []string{"undone"}, ptr(now+day), now+1)
	undone := both[1]
	other := mustAdd(t, path, dirB, []string{"other dir"}, nil, now)[0]

	left, err := Remove(path, dirA, undone.Id, now+2)
	if err != nil {
		t.Fatalf("Remove: %v", err)
	}
	if len(left) != 1 || left[0].Id != keep.Id {
		t.Fatalf("Remove left %+v, want only %q", left, keep.Id)
	}
	if got := mustRead(t, path, dirA, now+2); len(got) != 1 || got[0].Id != keep.Id {
		t.Fatalf("Read after Remove = %+v", got)
	}
	if got := mustRead(t, path, dirB, now+2); len(got) != 1 || got[0].Id != other.Id {
		t.Fatalf("Remove touched another dir: %+v", got)
	}
}

func TestRemoveOnlyInTheGivenDir(t *testing.T) {
	path := tmpFile(t)
	rec := mustAdd(t, path, dirA, []string{"in a"}, nil, now)[0]
	left, err := Remove(path, dirB, rec.Id, now)
	if err != nil {
		t.Fatalf("Remove: %v", err)
	}
	if len(left) != 0 {
		t.Fatalf("dir b holds %+v", left)
	}
	if got := mustRead(t, path, dirA, now); len(got) != 1 {
		t.Fatalf("a Remove in dir b took dir a's record: %+v", got)
	}
}

func TestRemoveUnknownIdIsNotAnError(t *testing.T) {
	path := tmpFile(t)
	rec := mustAdd(t, path, dirA, []string{"x"}, nil, now)[0]
	left, err := Remove(path, dirA, "nope", now)
	if err != nil {
		t.Fatalf("Remove of an unknown id: %v", err)
	}
	if len(left) != 1 || left[0].Id != rec.Id {
		t.Fatalf("left = %+v", left)
	}
	// a second undo (another session already took it) answers the same way
	if _, err := Remove(path, dirA, rec.Id, now); err != nil {
		t.Fatal(err)
	}
	left, err = Remove(path, dirA, rec.Id, now)
	if err != nil || len(left) != 0 {
		t.Fatalf("second Remove = %+v, %v", left, err)
	}
}

func TestRemoveNeedsAnId(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"x"}, nil, now)
	if _, err := Remove(path, dirA, "", now); err == nil {
		t.Fatal("Remove with no id did not fail")
	}
}

func TestExpiredDroppedOnRead(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"one day"}, ptr(now+day), now)
	mustAdd(t, path, dirA, []string{"forever"}, nil, now)
	mustAdd(t, path, dirA, []string{"seven days"}, ptr(now+7*day), now)

	if got := mustRead(t, path, dirA, now+day-1); len(got) != 3 {
		t.Fatalf("a record read just before its until is gone: %+v", got)
	}
	// until <= now is expired: the boundary itself counts as expired
	got := mustRead(t, path, dirA, now+day)
	if len(got) != 2 || got[0].Problems[0] != "forever" || got[1].Problems[0] != "seven days" {
		t.Fatalf("at until, Read = %+v, want forever + seven days", got)
	}
	got = mustRead(t, path, dirA, now+30*day)
	if len(got) != 1 || got[0].Problems[0] != "forever" {
		t.Fatalf("a month on, Read = %+v, want only forever", got)
	}
}

func TestExpiredDroppedOnWrite(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"gone in a day"}, ptr(now+day), now)
	mustAdd(t, path, dirB, []string{"other dir, gone too"}, ptr(now+day), now)
	mustAdd(t, path, dirB, []string{"other dir, stays"}, nil, now)

	later := now + 2*day
	added := mustAdd(t, path, dirA, []string{"fresh"}, ptr(later+day), later)
	if len(added) != 1 || added[0].Problems[0] != "fresh" {
		t.Fatalf("Add answered %+v, want only the fresh record", added)
	}

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string][]wshrpc.MemlintSnooze
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if len(file[dirA]) != 1 || file[dirA][0].Problems[0] != "fresh" {
		t.Fatalf("dir a on disk = %+v", file[dirA])
	}
	if len(file[dirB]) != 1 || file[dirB][0].Problems[0] != "other dir, stays" {
		t.Fatalf("an expired record of another dir stayed on disk: %+v", file[dirB])
	}

	// a Remove prunes too, and a dir left with nothing leaves no key behind
	rec := file[dirA][0]
	if _, err := Remove(path, dirA, rec.Id, later); err != nil {
		t.Fatal(err)
	}
	raw, _ = os.ReadFile(path)
	file = nil
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if _, has := file[dirA]; has {
		t.Fatalf("an emptied dir kept its key: %s", raw)
	}
}

func TestMissingFileReadsEmpty(t *testing.T) {
	path := tmpFile(t)
	got, err := Read(path, dirA, now)
	if err != nil {
		t.Fatalf("Read of a missing file: %v", err)
	}
	if got == nil || len(got) != 0 {
		t.Fatalf("Read = %#v, want an empty non-nil slice", got)
	}
	wire, _ := json.Marshal(got)
	if string(wire) != "[]" {
		t.Fatalf("an empty read marshals as %s, want []", wire)
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("Read created the file")
	}
}

func TestMissingFileAndFolderAreCreatedByAdd(t *testing.T) {
	path := tmpFile(t) // its .arc folder does not exist yet
	mustAdd(t, path, dirA, []string{"x"}, nil, now)
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("Add did not create the file: %v", err)
	}
	// no temp file left beside it
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Fatalf("the folder holds %d entries, want only the file: %v", len(entries), entries)
	}
}

func TestMissingDirKeyReadsEmpty(t *testing.T) {
	path := tmpFile(t)
	mustAdd(t, path, dirA, []string{"x"}, nil, now)
	got := mustRead(t, path, dirB, now)
	if got == nil || len(got) != 0 {
		t.Fatalf("Read of a dir with no records = %#v", got)
	}
}

func TestCorruptFileReadsEmpty(t *testing.T) {
	key, err := json.Marshal(dirA) // the dir's backslashes escaped, so only the shape below is wrong
	if err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"not json":      "{ this is not json",
		"wrong shape":   `["a", "b"]`,
		"truncated":     `{` + string(key) + `: [{"id": "a1", "problems": ["x"]`,
		"empty file":    "",
		"wrong records": `{` + string(key) + `: "nope"}`,
		"wrong field":   `{` + string(key) + `: [{"id": "a1", "problems": "x", "until": null, "at": 1}]}`,
	} {
		t.Run(name, func(t *testing.T) {
			path := tmpFile(t)
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
			got, err := Read(path, dirA, now)
			if err != nil {
				t.Fatalf("Read of a corrupt file: %v", err)
			}
			if got == nil || len(got) != 0 {
				t.Fatalf("Read = %#v, want an empty non-nil slice", got)
			}
		})
	}
}

func TestCorruptFileReplacedByNextWrite(t *testing.T) {
	path := tmpFile(t)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{ broken"), 0o644); err != nil {
		t.Fatal(err)
	}

	added := mustAdd(t, path, dirA, []string{"after the corruption"}, nil, now)
	if len(added) != 1 {
		t.Fatalf("Add on a corrupt file answered %+v", added)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string][]wshrpc.MemlintSnooze
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("the file is still broken after a write: %v\n%s", err, raw)
	}
	if got := mustRead(t, path, dirA, now); len(got) != 1 || got[0].Id != added[0].Id {
		t.Fatalf("Read after the replacing write = %+v", got)
	}
}

func TestCorruptFileReplacedByRemove(t *testing.T) {
	path := tmpFile(t)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("garbage"), 0o644); err != nil {
		t.Fatal(err)
	}
	left, err := Remove(path, dirA, "any", now)
	if err != nil || len(left) != 0 {
		t.Fatalf("Remove on a corrupt file = %+v, %v", left, err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string][]wshrpc.MemlintSnooze
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("a write left the file broken: %v\n%s", err, raw)
	}
}
