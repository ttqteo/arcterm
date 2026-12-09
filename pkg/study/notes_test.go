// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"os"
	"path/filepath"
	"testing"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestNotesEnsureMakesAPendingNoteOnce(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	got, created := n.Ensure("sess-1", "k1", wshrpc.StudyKind_User, "on:Easy")
	if !created {
		t.Fatal("the first Ensure should report it made the note")
	}
	if got.Session != "sess-1" || got.Key != "k1" || got.Kind != wshrpc.StudyKind_User ||
		got.State != wshrpc.StudyNoteState_Pending || got.Mark != "on:Easy" || got.Ts == 0 {
		t.Errorf("Ensure = %+v, want a pending user note with the mark and a timestamp", got)
	}

	again, created := n.Ensure("sess-1", "k1", wshrpc.StudyKind_User, "")
	if created {
		t.Error("a second Ensure for the same note made another")
	}
	if again.Mark != "on:Easy" || again.Ts != got.Ts {
		t.Errorf("the second Ensure changed the note: %+v", again)
	}
	if list := n.List("sess-1"); len(list) != 1 {
		t.Errorf("List = %+v, want the one note", list)
	}
}

func TestNotesTwoKindsUnderOneKeyAreTwoNotes(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	n.Ensure("s", "ok", wshrpc.StudyKind_User, "")
	n.Ensure("s", "ok", wshrpc.StudyKind_Reply, "")
	if list := n.List("s"); len(list) != 2 {
		t.Fatalf("List = %+v, want a user note and a reply note", list)
	}
	user, ok := n.Get("s", "ok", wshrpc.StudyKind_User)
	if !ok || user.Kind != wshrpc.StudyKind_User {
		t.Errorf("Get(user) = %+v, %v", user, ok)
	}
	reply, ok := n.Get("s", "ok", wshrpc.StudyKind_Reply)
	if !ok || reply.Kind != wshrpc.StudyKind_Reply {
		t.Errorf("Get(reply) = %+v, %v", reply, ok)
	}
	if _, ok := n.Get("s", "ok", wshrpc.StudyKind_Reading); ok {
		t.Error("Get found a reading note nobody made")
	}
	// without a kind, the oldest note under the key
	first, ok := n.Get("s", "ok")
	if !ok || first.Kind != wshrpc.StudyKind_User {
		t.Errorf("Get without a kind = %+v, %v, want the oldest (user)", first, ok)
	}
	if _, ok := n.Get("s", "nothing"); ok {
		t.Error("Get found a key nobody made")
	}
	if _, ok := n.Get("other-session", "ok"); ok {
		t.Error("Get found another session's note")
	}
}

func TestNotesPutReplacesAndKeepsTheTimeAndMark(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	made, _ := n.Ensure("s", "k", wshrpc.StudyKind_User, "on:Easy")
	err := n.Put(wshrpc.StudyNote{
		Session: "s", Key: "k", Kind: wshrpc.StudyKind_User, State: wshrpc.StudyNoteState_Done,
		Verdict: wshrpc.StudyVerdict_Fix, Better: "Why does the build fail?",
		Fixes: []wshrpc.StudyFix{{Wrong: "is fail", Right: "is failing", Why: "vì", Kind: "is + verb"}},
		Also:  "Any idea why CI is red?",
	})
	if err != nil {
		t.Fatal(err)
	}
	list := n.List("s")
	if len(list) != 1 {
		t.Fatalf("Put made a second note instead of replacing: %+v", list)
	}
	got := list[0]
	if got.State != wshrpc.StudyNoteState_Done || got.Better != "Why does the build fail?" || len(got.Fixes) != 1 {
		t.Errorf("Put did not store the answer: %+v", got)
	}
	if got.Mark != "on:Easy" || got.Ts != made.Ts {
		t.Errorf("Put lost the mark or the time the note was made with: %+v (made %+v)", got, made)
	}
}

func TestNotesPutOfANewNoteAppends(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	if err := n.Put(wshrpc.StudyNote{Session: "s", Key: "a", Kind: wshrpc.StudyKind_Reply, State: wshrpc.StudyNoteState_Failed}); err != nil {
		t.Fatal(err)
	}
	list := n.List("s")
	if len(list) != 1 || list[0].Ts == 0 {
		t.Errorf("List = %+v, want the note with a timestamp filled in", list)
	}
}

func TestNotesListIsOldestFirstAndNeverNil(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	if got := n.List("nobody"); got == nil || len(got) != 0 {
		t.Errorf("List of an unknown session = %#v, want an empty non-nil slice", got)
	}
	for _, k := range []string{"a", "b", "c"} {
		n.Ensure("s", k, wshrpc.StudyKind_User, "")
	}
	list := n.List("s")
	if len(list) != 3 || list[0].Key != "a" || list[1].Key != "b" || list[2].Key != "c" {
		t.Errorf("List = %+v, want a, b, c in the order made", list)
	}
}

func TestNotesSurviveAReloadAndSessionsStayApart(t *testing.T) {
	dir := t.TempDir()
	first := Notes{Dir: dir}
	first.Ensure("s1", "k", wshrpc.StudyKind_User, "")
	first.Ensure("s2", "k", wshrpc.StudyKind_User, "")
	if err := first.Put(wshrpc.StudyNote{Session: "s1", Key: "k", Kind: wshrpc.StudyKind_User, State: wshrpc.StudyNoteState_Done, Better: "x"}); err != nil {
		t.Fatal(err)
	}

	again := Notes{Dir: dir}
	s1 := again.List("s1")
	if len(s1) != 1 || s1[0].Better != "x" || s1[0].State != wshrpc.StudyNoteState_Done {
		t.Errorf("s1 after reload = %+v", s1)
	}
	s2 := again.List("s2")
	if len(s2) != 1 || s2[0].State != wshrpc.StudyNoteState_Pending {
		t.Errorf("s2 after reload = %+v", s2)
	}
	for _, name := range []string{"s1.json", "s2.json"} {
		if _, err := os.Stat(filepath.Join(dir, "notes", name)); err != nil {
			t.Errorf("a session's notes are not at notes/%s: %v", name, err)
		}
	}
}

func TestNotesASessionIdCannotEscapeTheFolder(t *testing.T) {
	dir := t.TempDir()
	n := Notes{Dir: dir}
	n.Ensure("../../evil", "k", wshrpc.StudyKind_User, "")
	n.Ensure(`a/b\c:d`, "k", wshrpc.StudyKind_User, "")
	n.Ensure("", "k", wshrpc.StudyKind_User, "")
	n.Ensure("..", "k", wshrpc.StudyKind_User, "")
	err := filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(dir, path)
		if rel == "." || rel == "notes" || filepath.Dir(rel) == "notes" {
			return nil
		}
		t.Errorf("a file landed outside notes/: %s", rel)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(dir), "evil.json")); err == nil {
		t.Error("a session id climbed out of the folder")
	}
	if got := n.List("../../evil"); len(got) != 1 {
		t.Errorf("the note for an odd session id cannot be read back: %+v", got)
	}
	if got := n.List("a/b\\c:d"); len(got) != 1 {
		t.Errorf("the note for a session id with separators cannot be read back: %+v", got)
	}
}

func TestNotesCorruptFileReadsAsEmptyAndTheNextWriteReplacesIt(t *testing.T) {
	dir := t.TempDir()
	n := Notes{Dir: dir}
	path := filepath.Join(dir, "notes", "s.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{{{"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := n.List("s"); len(got) != 0 {
		t.Fatalf("a corrupt notes file read as %+v, want empty", got)
	}
	if _, ok := n.Get("s", "k"); ok {
		t.Error("Get found a note in a corrupt file")
	}
	if data, _ := os.ReadFile(path); string(data) != "{{{" {
		t.Fatal("reading a corrupt notes file rewrote it before any write")
	}
	if got := n.MarkFor("s", true, wshrpc.StudyLevel_Easy); got != "on:Easy" {
		t.Errorf("MarkFor on a corrupt file = %q, want it to start over", got)
	}
	if _, created := n.Ensure("s", "k", wshrpc.StudyKind_User, ""); !created {
		t.Error("Ensure on a corrupt file did not make the note")
	}
	if got := n.List("s"); len(got) != 1 {
		t.Errorf("the write after a corrupt file did not take: %+v", got)
	}
}

func TestNotesMarkForFollowsTheSpecsRule(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	easy, medium := wshrpc.StudyLevel_Easy, wshrpc.StudyLevel_Medium

	// off and never studied in this session: nothing to mark, now or later
	if got := n.MarkFor("s", false, easy); got != "" {
		t.Errorf("off in a session with no study messages = %q, want nothing", got)
	}
	if got := n.MarkFor("s", false, easy); got != "" {
		t.Errorf("off again = %q, want nothing", got)
	}

	// the first message after turning on, then nothing
	if got := n.MarkFor("s", true, easy); got != "on:Easy" {
		t.Errorf("first message after turning on = %q, want on:Easy", got)
	}
	if got := n.MarkFor("s", true, easy); got != "" {
		t.Errorf("second message while on = %q, want nothing", got)
	}
	if got := n.MarkFor("s", true, easy); got != "" {
		t.Errorf("third message while on = %q, want nothing", got)
	}

	// the level changed (the Monday move or a manual change): a new line
	if got := n.MarkFor("s", true, medium); got != "on:Medium" {
		t.Errorf("first message after the level changed = %q, want on:Medium", got)
	}
	if got := n.MarkFor("s", true, medium); got != "" {
		t.Errorf("next message at the new level = %q, want nothing", got)
	}

	// off once, then nothing
	if got := n.MarkFor("s", false, medium); got != "off" {
		t.Errorf("first message sent while off = %q, want off", got)
	}
	if got := n.MarkFor("s", false, medium); got != "" {
		t.Errorf("second message while off = %q, want nothing", got)
	}

	// and on again is a fresh on-line even at the level it had
	if got := n.MarkFor("s", true, medium); got != "on:Medium" {
		t.Errorf("first message after turning back on = %q, want on:Medium", got)
	}
}

func TestNotesMarkForRemembersPerSessionAcrossReloads(t *testing.T) {
	dir := t.TempDir()
	first := Notes{Dir: dir}
	if got := first.MarkFor("s1", true, wshrpc.StudyLevel_Easy); got != "on:Easy" {
		t.Fatalf("first = %q", got)
	}
	again := Notes{Dir: dir}
	if got := again.MarkFor("s1", true, wshrpc.StudyLevel_Easy); got != "" {
		t.Errorf("s1 after a reload = %q, want nothing (it was marked already)", got)
	}
	if got := again.MarkFor("s2", true, wshrpc.StudyLevel_Easy); got != "on:Easy" {
		t.Errorf("another session's first message = %q, want its own on:Easy", got)
	}
}

func TestNotesMarkForAndNotesShareTheFileWithoutTramplingEachOther(t *testing.T) {
	n := Notes{Dir: t.TempDir()}
	n.Ensure("s", "k", wshrpc.StudyKind_User, "on:Easy")
	n.MarkFor("s", true, wshrpc.StudyLevel_Easy)
	if err := n.Put(wshrpc.StudyNote{Session: "s", Key: "k", Kind: wshrpc.StudyKind_User, State: wshrpc.StudyNoteState_Done}); err != nil {
		t.Fatal(err)
	}
	if got := n.MarkFor("s", true, wshrpc.StudyLevel_Easy); got != "" {
		t.Errorf("a Put forgot the session's mark state: MarkFor = %q", got)
	}
	if got := n.List("s"); len(got) != 1 {
		t.Errorf("MarkFor dropped the notes: %+v", got)
	}
}
