// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package boardstore

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"golang.org/x/sys/windows"
)

// holdAsAReplaceDoes opens path the way a replace holds the file it has just moved onto the name (fileutil's POSIX
// rename keeps a DELETE handle on it until the call returns), or the way a scanner or indexer opens a file that
// just changed: DELETE access, sharing everything. Go opens files without delete sharing, so Windows refuses a plain
// os.Open of a file held like this with "being used by another process".
func holdAsAReplaceDoes(t *testing.T, path string) {
	t.Helper()
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	share := uint32(windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE | windows.FILE_SHARE_DELETE)
	h, err := windows.CreateFile(name, windows.DELETE|windows.SYNCHRONIZE, share, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { windows.CloseHandle(h) })
	// the hold must bite, or what is read through it proves nothing
	if _, err := os.ReadFile(path); !errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
		t.Fatalf("a plain read of the held file: %v, want a sharing violation: this test's hold does not hold", err)
	}
}

// A board's files are replaced by fileutil.AtomicWriteFile while the board list, the drawer and the frontend read them,
// and a read that opens a file in the moment its replace holds it fails: the board list errored out, a drawer turn failed
// with "the board's file won't open", and an answer waiting in the inbox was left out of the inbox. Every read of these
// files goes through fileutil.ReadFileShared, which asks for delete sharing and so opens a file a replace holds.
func TestReadsSucceedWhileAReplaceHoldsTheFile(t *testing.T) {
	dir := t.TempDir()
	info := mustCreate(t, dir, "Auth flow", 1000)
	answer := newAnswer(info.ID, 2000)
	if err := PutAnswer(dir, answer); err != nil {
		t.Fatal(err)
	}
	boardFile, talkFile := boardPath(dir, info.ID), talkPath(dir, info.ID)
	answerFile := filepath.Join(answersDir(dir, info.ID), answer.ID+answerExt)

	// each case holds the files its call reads, and a call that replaces a file (a write) ends that file's hold, so
	// the holds are taken per case
	t.Run("List", func(t *testing.T) {
		holdAsAReplaceDoes(t, boardFile)
		holdAsAReplaceDoes(t, talkFile)
		boards, err := List(dir, testProject, nil)
		if err != nil || len(boards) != 1 || boards[0].ID != info.ID {
			t.Fatalf("List: %+v %v", boards, err)
		}
		// the talk is read for the row's facts: a talk that would not read leaves the row without them
		if boards[0].AgentTabId != testAgent.TabId {
			t.Errorf("the row lacks its talk's facts: %+v", boards[0])
		}
	})
	t.Run("Read", func(t *testing.T) {
		holdAsAReplaceDoes(t, boardFile)
		holdAsAReplaceDoes(t, talkFile)
		read, err := Read(dir, testProject, info.ID)
		if err != nil || read.Info.ID != info.ID || read.Info.LoadError != "" || read.Rev == "" {
			t.Fatalf("Read: %+v %v", read.Info, err)
		}
	})
	t.Run("ReadTalk", func(t *testing.T) {
		holdAsAReplaceDoes(t, talkFile)
		talk, err := ReadTalk(dir, info.ID)
		if err != nil || talk.Agent == nil || talk.Agent.TabId != testAgent.TabId {
			t.Fatalf("ReadTalk: %+v %v", talk, err)
		}
	})
	t.Run("Answers", func(t *testing.T) {
		holdAsAReplaceDoes(t, answerFile)
		got, err := Answers(dir, info.ID)
		if err != nil || len(got) != 1 || got[0].ID != answer.ID {
			t.Fatalf("Answers: %+v %v: the answer waiting in the inbox must be listed, not left out", got, err)
		}
	})
	t.Run("UpdateTalk", func(t *testing.T) {
		holdAsAReplaceDoes(t, talkFile)
		if _, err := UpdateTalk(dir, info.ID, func(*wshrpc.BoardTalk) error { return nil }); err != nil {
			t.Fatalf("UpdateTalk: %v", err)
		}
	})
	t.Run("Save", func(t *testing.T) {
		read, err := Read(dir, testProject, info.ID)
		if err != nil {
			t.Fatal(err)
		}
		holdAsAReplaceDoes(t, boardFile)
		if rtn, err := Save(dir, info.ID, read.Data, read.Rev); err != nil || rtn.Conflict {
			t.Fatalf("Save: %+v %v", rtn, err)
		}
	})
	t.Run("Rename", func(t *testing.T) {
		holdAsAReplaceDoes(t, boardFile)
		holdAsAReplaceDoes(t, talkFile)
		if _, err := Rename(dir, testProject, info.ID, "Login flow"); err != nil {
			t.Fatalf("Rename: %v", err)
		}
	})
}
