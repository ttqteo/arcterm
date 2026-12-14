// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidebarreview

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// storeFileName is the one file the cache and the kept marks live in, under the wave data dir.
const storeFileName = "sidebar-review.json"

// storeMaxAge is how long an entry may go untouched before a write drops it. A read is touched when it is made again, a
// kept mark when Keep marks it again (Close N writes the marks of every row left on Keep, so a live mark stays fresh).
const storeMaxAge = 30 * 24 * time.Hour

// storePath is where the store's file lives, a variable so a test points it at a temp dir. It is read once, when the
// store first loads.
var storePath = func() string { return filepath.Join(wavebase.GetWaveDataDir(), storeFileName) }

// now is the clock of the entries' dates, a variable so a test moves it.
var now = time.Now

// readEntry is one cached read: the answer for the transcript at the size it had when it was read. At is unix seconds.
type readEntry struct {
	Size    int64  `json:"size"`
	Summary string `json:"summary"`
	Suggest string `json:"suggest"`
	At      int64  `json:"at"`
}

// keptEntry is one kept mark: the transcript's size when the person kept the agent. At is unix seconds.
type keptEntry struct {
	Size int64 `json:"size"`
	At   int64 `json:"at"`
}

// storeData is the file: {"reads": {path: {size, summary, suggest, at}}, "kept": {path: {size, at}}}, both keyed by the
// cleaned transcript path.
type storeData struct {
	Reads map[string]readEntry `json:"reads"`
	Kept  map[string]keptEntry `json:"kept"`
}

// store holds the file's content in memory behind a mutex. It loads the file on first use and writes it back, atomically,
// after every change.
type store struct {
	mu     sync.Mutex
	loaded bool
	path   string
	data   storeData
}

// theStore is the process's store, the one Review and Keep use.
var theStore = &store{}

// cleanKey is the key a transcript path is stored under.
func cleanKey(path string) string {
	return filepath.Clean(path)
}

// load reads the file once. A missing file is an empty store; one that does not parse is dropped (it holds nothing a read
// cannot make again) and the store starts empty. Callers hold s.mu.
func (s *store) load() {
	if s.loaded {
		return
	}
	s.loaded = true
	s.path = storePath()
	s.data = storeData{Reads: map[string]readEntry{}, Kept: map[string]keptEntry{}}
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("[sidebarreview] cannot read %s: %v\n", s.path, err)
		}
		return
	}
	var d storeData
	if err := json.Unmarshal(raw, &d); err != nil {
		log.Printf("[sidebarreview] %s does not parse, starting empty: %v\n", s.path, err)
		return
	}
	if d.Reads != nil {
		s.data.Reads = d.Reads
	}
	if d.Kept != nil {
		s.data.Kept = d.Kept
	}
}

// save drops the entries untouched for storeMaxAge and writes the file. Callers hold s.mu.
func (s *store) save() error {
	cutoff := now().Add(-storeMaxAge).Unix()
	for k, e := range s.data.Reads {
		if e.At < cutoff {
			delete(s.data.Reads, k)
		}
	}
	for k, e := range s.data.Kept {
		if e.At < cutoff {
			delete(s.data.Kept, k)
		}
	}
	raw, err := json.Marshal(s.data)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	return fileutil.AtomicWriteFile(s.path, raw, 0o644)
}

// cachedRead answers the read kept for path when it was made at exactly this size.
func (s *store) cachedRead(path string, size int64) (readEntry, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	e, ok := s.data.Reads[cleanKey(path)]
	if !ok || e.Size != size {
		return readEntry{}, false
	}
	return e, true
}

// putRead keeps a successful read, keyed by the path and the size the transcript had before it was read. A failed read
// never comes here, so asking again retries it.
func (s *store) putRead(path string, size int64, summary, suggest string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	s.data.Reads[cleanKey(path)] = readEntry{Size: size, Summary: summary, Suggest: suggest, At: now().Unix()}
	return s.save()
}

// keptSize answers the size marked at Keep for path.
func (s *store) keptSize(path string) (int64, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	e, ok := s.data.Kept[cleanKey(path)]
	return e.Size, ok
}

// keep marks each path with the size its transcript has now, an existing mark rewritten with a fresh date. A path that
// cannot be stat'd (or names a folder) is skipped and named in the error; the rest are still marked.
func (s *store) keep(paths []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	var bad []string
	marked := 0
	for _, p := range paths {
		info, err := os.Stat(p)
		if p == "" || err != nil || info.IsDir() {
			// quoted by hand: %q would double a Windows path's backslashes
			bad = append(bad, `"`+p+`"`)
			continue
		}
		s.data.Kept[cleanKey(p)] = keptEntry{Size: info.Size(), At: now().Unix()}
		marked++
	}
	var errs []error
	if marked > 0 {
		if err := s.save(); err != nil {
			errs = append(errs, err)
		}
	}
	if len(bad) > 0 {
		errs = append(errs, fmt.Errorf("sidebar review: could not mark %s: not a transcript file", strings.Join(bad, ", ")))
	}
	return errors.Join(errs...)
}

// Keep marks each transcript as kept at the size it has now. In the next review the agent sits in Kept earlier, and is
// not read again, until its transcript grows past that size. A path that cannot be stat'd is skipped and named in the
// returned error; the others are still marked.
func Keep(paths []string) error {
	return theStore.keep(paths)
}
