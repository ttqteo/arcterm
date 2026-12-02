// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package memlintsnooze keeps the snoozes of Chat's memory lint card in one file, ~/.arc/memlint-snooze.json. The file
// is shared: wavesrv reads and writes it for Chat (the Read and Write wshrpc commands), and the arc mod reads it at
// session start with its own fs, so a snooze pressed in one session holds in the next.
//
// The file is a JSON object from a memory dir (the string the mod and the card carry, verbatim) to that dir's records.
// A dir holds several records: a "Don't remind again" on today's issues and a later "7 days" on new ones must both
// hold.
package memlintsnooze

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// snoozeFile is the file's shape: memory dir -> its records (wshrpc.MemlintSnooze), oldest first.
type snoozeFile map[string][]wshrpc.MemlintSnooze

// one lock for the read-modify-write of every write; wavesrv is the only writer of the file
var mu sync.Mutex

// Path is <home>/.arc/memlint-snooze.json.
func Path(home string) string {
	return filepath.Join(home, ".arc", "memlint-snooze.json")
}

// Read is dir's records that are still live at now (unix ms). A missing file reads as no records, and so does a corrupt
// one (it is logged, and the next write replaces it). The result is never nil, so it marshals as [], not null. An error
// is a file that exists but cannot be read.
func Read(path, dir string, now int64) ([]wshrpc.MemlintSnooze, error) {
	mu.Lock()
	defer mu.Unlock()
	file, err := load(path)
	if err != nil {
		return nil, err
	}
	return live(file[dir], now), nil
}

// Add keeps a record of problems under dir, quiet until `until` (unix ms; nil = for good), with a new id, and answers
// dir's live records after the write. Expired records of every dir are dropped from the file on the way.
func Add(path, dir string, problems []string, until *int64, now int64) ([]wshrpc.MemlintSnooze, error) {
	if dir == "" {
		return nil, errors.New("memlintsnooze: no memory dir")
	}
	if len(problems) == 0 {
		return nil, errors.New("memlintsnooze: no problems to snooze")
	}
	id, err := newId()
	if err != nil {
		return nil, err
	}
	rec := wshrpc.MemlintSnooze{Id: id, Problems: slices.Clone(problems), At: now}
	if until != nil {
		u := *until
		rec.Until = &u
	}
	return update(path, dir, now, func(file snoozeFile) {
		file[dir] = append(file[dir], rec)
	})
}

// Remove takes dir's record with this id out (Undo) and answers dir's live records after the write. An id that is not
// there (another session already undid it) is not an error. Expired records of every dir are dropped on the way.
func Remove(path, dir, id string, now int64) ([]wshrpc.MemlintSnooze, error) {
	if dir == "" {
		return nil, errors.New("memlintsnooze: no memory dir")
	}
	if id == "" {
		return nil, errors.New("memlintsnooze: no record id to remove")
	}
	return update(path, dir, now, func(file snoozeFile) {
		file[dir] = slices.DeleteFunc(file[dir], func(rec wshrpc.MemlintSnooze) bool { return rec.Id == id })
	})
}

// update loads the file, drops the expired records, applies change, writes the file and answers dir's live records.
func update(path, dir string, now int64, change func(file snoozeFile)) ([]wshrpc.MemlintSnooze, error) {
	mu.Lock()
	defer mu.Unlock()
	file, err := load(path)
	if err != nil {
		return nil, err
	}
	for key, recs := range file {
		file[key] = live(recs, now)
	}
	change(file)
	for key, recs := range file {
		if len(recs) == 0 {
			delete(file, key) // a dir with nothing left leaves no key behind
		}
	}
	if err := write(path, file); err != nil {
		return nil, err
	}
	return live(file[dir], now), nil
}

// load reads the file. A missing one is empty; so is a corrupt one, which is logged and left for the next write to
// replace: a snooze is a convenience, and a broken file must not stop the card from being snoozed again.
func load(path string) (snoozeFile, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return snoozeFile{}, nil
	}
	if err != nil {
		return nil, err
	}
	var file snoozeFile
	if err := json.Unmarshal(data, &file); err != nil {
		log.Printf("memlintsnooze: %s is not valid, starting from an empty file: %v", path, err)
		return snoozeFile{}, nil
	}
	if file == nil { // the file holds `null`
		file = snoozeFile{}
	}
	return file, nil
}

// live is the records not yet expired at now: a record whose until is at or before now is expired, a null one never is.
// The result is a new, non-nil slice whose records all have a non-nil Problems.
func live(recs []wshrpc.MemlintSnooze, now int64) []wshrpc.MemlintSnooze {
	out := make([]wshrpc.MemlintSnooze, 0, len(recs))
	for _, rec := range recs {
		if rec.Until != nil && *rec.Until <= now {
			continue
		}
		if rec.Problems == nil {
			rec.Problems = []string{}
		}
		out = append(out, rec)
	}
	return out
}

func newId() (string, error) {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

// write puts the file in a temp file in path's directory (created if missing), then renames it over path, so a reader
// sees the old file or the new one, never half of either.
func write(path string, file snoozeFile) error {
	data, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	_, err = tmp.Write(data)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmpName, path)
	}
	if err != nil {
		os.Remove(tmpName)
		return err
	}
	return nil
}
