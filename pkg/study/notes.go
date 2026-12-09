// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The notes of one session live on this machine, never in the vault: notes/<session>.json under the machine study dir. A
// note is named by (key, kind) inside its session; the file also remembers the session's last toggle state, which is how
// the "English only on · Easy" and "off" lines are placed (spec "The flow of one message").

// Notes is the machine's study folder.  Now is the clock (time.Now when nil).
type Notes struct {
	Dir string
	Now func() time.Time
}

// notesMu serialises every read-modify-write of a notes file in this process.
var notesMu sync.Mutex

// sessionMark is what a session's file remembers of the toggle: whether its last study message was sent with the toggle
// on, and at which level.
type sessionMark struct {
	On    bool   `json:"on"`
	Level string `json:"level,omitempty"`
}

type notesFile struct {
	Mark  sessionMark        `json:"mark"`
	Notes []wshrpc.StudyNote `json:"notes"`
}

func (n Notes) now() time.Time {
	if n.Now != nil {
		return n.Now()
	}
	return time.Now()
}

// sessionFileName makes a session id into a file name that stays inside the notes folder. An id that is plain (letters,
// digits, dot, dash, underscore, not starting with a dot) is the name itself; any other gets its unsafe characters
// replaced and a hash of the original, so two odd ids never share a file.
func sessionFileName(session string) string {
	plain := session != "" && len(session) <= 100 && session[0] != '.'
	if plain {
		for _, r := range session {
			if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '-' || r == '_') {
				plain = false
				break
			}
		}
	}
	if plain {
		return session
	}
	var b strings.Builder
	for _, r := range session {
		if b.Len() >= 40 {
			break
		}
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	sum := sha256.Sum256([]byte(session))
	return fmt.Sprintf("_%s-%s", b.String(), hex.EncodeToString(sum[:6]))
}

func (n Notes) path(session string) string {
	return filepath.Join(n.Dir, "notes", sessionFileName(session)+".json")
}

func (n Notes) load(session string) notesFile {
	f, _ := readStore[notesFile](n.path(session))
	return f
}

func (n Notes) save(session string, f notesFile) error {
	return writeJSON(n.path(session), f)
}

func (f notesFile) find(key, kind string) int {
	for i, note := range f.Notes {
		if note.Key == key && note.Kind == kind {
			return i
		}
	}
	return -1
}

func (n Notes) newNote(session, key, kind, mark string) wshrpc.StudyNote {
	return wshrpc.StudyNote{
		Session: session,
		Key:     key,
		Kind:    kind,
		Ts:      n.now().UnixMilli(),
		Mark:    mark,
		State:   wshrpc.StudyNoteState_Pending,
	}
}

// Ensure makes the pending note of (session, key, kind) with mark, unless one is already there, and says whether it made
// it. It is the "ensure the record" call both the hook's StudyPrompt and the mod's begin make, in either order, so a
// second call changes nothing. A write that fails is logged and the note is returned all the same.
func (n Notes) Ensure(session, key, kind, mark string) (wshrpc.StudyNote, bool) {
	notesMu.Lock()
	defer notesMu.Unlock()
	f := n.load(session)
	if i := f.find(key, kind); i >= 0 {
		return f.Notes[i], false
	}
	note := n.newNote(session, key, kind, mark)
	f.Notes = append(f.Notes, note)
	if err := n.save(session, f); err != nil {
		log.Printf("[study] %v", err)
	}
	return note, true
}

// EnsureMarked is Ensure for a message sent with the toggle on or off at level: the toggle line of the note is worked out
// (MarkFor) only when the note is new, and in the same locked step, so of the hook and the mod racing to make the record
// the one that wins carries the mark and the other cannot use it up.
func (n Notes) EnsureMarked(session, key, kind string, on bool, level string) (wshrpc.StudyNote, bool) {
	notesMu.Lock()
	defer notesMu.Unlock()
	f := n.load(session)
	if i := f.find(key, kind); i >= 0 {
		return f.Notes[i], false
	}
	mark := f.Mark.next(on, level)
	note := n.newNote(session, key, kind, mark)
	f.Notes = append(f.Notes, note)
	if err := n.save(session, f); err != nil {
		log.Printf("[study] %v", err)
	}
	return note, true
}

// Put stores a note: it replaces the one under the same (Session, Key, Kind), keeping that note's time and mark when the
// new one has none, or appends it with the time filled in. The session's remembered toggle state is untouched.
func (n Notes) Put(note wshrpc.StudyNote) error {
	notesMu.Lock()
	defer notesMu.Unlock()
	f := n.load(note.Session)
	if i := f.find(note.Key, note.Kind); i >= 0 {
		if note.Ts == 0 {
			note.Ts = f.Notes[i].Ts
		}
		if note.Mark == "" {
			note.Mark = f.Notes[i].Mark
		}
		f.Notes[i] = note
	} else {
		if note.Ts == 0 {
			note.Ts = n.now().UnixMilli()
		}
		f.Notes = append(f.Notes, note)
	}
	return n.save(note.Session, f)
}

// List is a session's notes, oldest first; never nil, so it goes out as JSON [].
func (n Notes) List(session string) []wshrpc.StudyNote {
	f := n.load(session)
	out := make([]wshrpc.StudyNote, len(f.Notes))
	copy(out, f.Notes)
	return out
}

// Get is the note of (session, key, kind); without a kind, the oldest note under the key.
func (n Notes) Get(session, key string, kind ...string) (wshrpc.StudyNote, bool) {
	f := n.load(session)
	for _, note := range f.Notes {
		if note.Key != key {
			continue
		}
		if len(kind) > 0 && note.Kind != kind[0] {
			continue
		}
		return note, true
	}
	return wshrpc.StudyNote{}, false
}

// MarkFor says which toggle line rides on the next study message of a session, from the toggle (on) and level now and
// what the session last saw: "on:<Level>" on the first message after the toggle went on or the level changed, "off" once
// on the first message sent while off in a session that had study messages, and "" after that. It remembers the answer in
// the session's file, so a reload does not repeat a line.
func (n Notes) MarkFor(session string, on bool, level string) string {
	notesMu.Lock()
	defer notesMu.Unlock()
	f := n.load(session)
	before := f.Mark
	mark := f.Mark.next(on, level)
	if f.Mark != before {
		if err := n.save(session, f); err != nil {
			log.Printf("[study] %v", err)
		}
	}
	return mark
}

// next advances the remembered state to a message sent with the toggle on or off at level, and returns the line for it.
func (m *sessionMark) next(on bool, level string) string {
	if on {
		if m.On && m.Level == level {
			return ""
		}
		m.On = true
		m.Level = level
		return "on:" + level
	}
	if !m.On {
		return ""
	}
	m.On = false
	return "off"
}
