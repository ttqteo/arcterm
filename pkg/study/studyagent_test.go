// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The study agent (spec 2026-12-10-study-five-features-design.md, decision 5): a block the Config's StudyAgent func marks is
// in English mode whatever the toggle says, in Prompt, HookBegin and NoteAsk, and the func is asked only while the toggle is
// off. External package, on the helpers of service_test.go.
package study_test

import (
	"context"
	"sync"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const saOtherBlock = "block-2"

// saMarks is the Config's StudyAgent: it marks the blocks it holds and remembers every block it was asked about.
type saMarks struct {
	mu     sync.Mutex
	marked map[string]bool
	asked  []string
}

func (m *saMarks) is(blockId string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.asked = append(m.asked, blockId)
	return m.marked[blockId]
}

func (m *saMarks) count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.asked)
}

// newStudyAgentEnv is a svcEnv whose Service asks the returned marks: only svcBlock is a study agent.
func newStudyAgentEnv(t *testing.T) (*svcEnv, *saMarks) {
	t.Helper()
	e := newSvcEnv(t)
	marks := &saMarks{marked: map[string]bool{svcBlock: true}}
	e.svc = New(Config{
		VaultDir:   e.vaultDir,
		MachineDir: e.machineDir,
		NotesDir:   func() string { return e.notesDir },
		Decks:      func() []Deck { return nil },
		Run:        e.run.run,
		StudyAgent: marks.is,
		Publish:    e.events.add,
		Now:        e.clock.Now,
		HookAppear: 20 * time.Millisecond,
		HookMax:    400 * time.Millisecond,
	})
	return e, marks
}

func (e *svcEnv) promptIn(t *testing.T, block, text string) string {
	t.Helper()
	line, err := e.svc.Prompt(context.Background(), wshrpc.CommandStudyPromptData{BlockId: block, Session: svcSession, Prompt: text})
	if err != nil {
		t.Fatal(err)
	}
	return line
}

func (e *svcEnv) beginIn(t *testing.T, block, kind, text string) wshrpc.CommandStudyHookBeginRtnData {
	t.Helper()
	call, err := e.svc.HookBegin(context.Background(), wshrpc.CommandStudyHookBeginData{BlockId: block, Session: svcSession, Kind: kind, Text: text})
	if err != nil {
		t.Fatal(err)
	}
	return call
}

func TestStudyAgentMarkedWhileOffGetsTheContextLineAndAPendingNote(t *testing.T) {
	e, marks := newStudyAgentEnv(t)

	line := e.promptIn(t, svcBlock, svcMsg)
	if line != ContextLine(wshrpc.StudyLevel_Easy) || line == "" {
		t.Fatalf("Prompt of the study agent while the toggle is off = %q, want the Easy context line", line)
	}
	note := e.note(t, wshrpc.StudyKind_User, svcMsg)
	if note.State != wshrpc.StudyNoteState_Pending || note.Mark != "on:Easy" {
		t.Errorf("the note = %+v, want pending and marked on:Easy", note)
	}
	if got := e.day().Messages; got != 1 {
		t.Errorf("Messages = %d, want the study agent's message counted as any agent's", got)
	}
	if marks.count() == 0 {
		t.Error("the func was never asked about the block while the toggle was off")
	}
}

func TestStudyAgentMarkedNeverGetsTheOffLine(t *testing.T) {
	e, _ := newStudyAgentEnv(t)
	e.on(t)
	e.promptIn(t, svcBlock, "first message with the toggle on")
	e.off(t)

	msg := "ok merge vào main đi"
	if line := e.promptIn(t, svcBlock, msg); line == "" {
		t.Fatal("the study agent got no context line after the toggle went off")
	}
	e.promptIn(t, svcBlock, "and one more message while the toggle is off")
	for _, n := range e.notes.List(svcSession) {
		if n.Kind == wshrpc.StudyKind_Mark || n.Mark == "off" {
			t.Errorf("the study agent's session holds an off record: %+v", n)
		}
	}
}

func TestStudyAgentMarkedGetsTheCallWhileOff(t *testing.T) {
	e, _ := newStudyAgentEnv(t)

	call := e.beginIn(t, svcBlock, wshrpc.StudyKind_User, svcMsg)
	if call.Key == "" || call.System == "" || call.Prompt == "" {
		t.Fatalf("HookBegin of the study agent while the toggle is off = %+v, want a call", call)
	}
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.State != wshrpc.StudyNoteState_Pending || n.Mark != "on:Easy" {
		t.Errorf("the note = %+v, want pending and marked on:Easy", n)
	}
	e.end(t, call.Key, svcUserFix)
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.State != wshrpc.StudyNoteState_Done || n.Verdict != wshrpc.StudyVerdict_Fix {
		t.Errorf("the note after the end = %+v, want the correction", n)
	}

	// its reply is read too: the message before it was a study message
	reply := e.beginIn(t, svcBlock, wshrpc.StudyKind_Reply, "The build failed. One test is flaky and fails at random.")
	if reply.Key == "" {
		t.Errorf("HookBegin of a reply of the study agent = %+v, want a call", reply)
	}
}

func TestStudyAgentMarkedNoteAskRunsTheHeadlessFallbackWhileOff(t *testing.T) {
	e, _ := newStudyAgentEnv(t)
	// the hook never ran, so the ask has no stored note to answer and no mod call to wait for
	note, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil {
		t.Fatal(err)
	}
	if note.State != wshrpc.StudyNoteState_Done || note.Verdict != wshrpc.StudyVerdict_Fix || note.Mark != "on:Easy" {
		t.Errorf("the ask of the study agent answered %+v, want the correction marked on:Easy", note)
	}
	if got := e.run.calls(); got != 1 {
		t.Errorf("the headless runner ran %d times, want once", got)
	}
}

func TestStudyAgentUnmarkedWhileOffGetsNothing(t *testing.T) {
	e, marks := newStudyAgentEnv(t)

	if line := e.promptIn(t, saOtherBlock, svcMsg); line != "" {
		t.Errorf("Prompt of another agent while the toggle is off = %q, want nothing", line)
	}
	if call := e.beginIn(t, saOtherBlock, wshrpc.StudyKind_User, svcMsg); call.Key != "" {
		t.Errorf("HookBegin of another agent while the toggle is off = %+v, want nothing to do", call)
	}
	note, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{BlockId: saOtherBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil {
		t.Fatal(err)
	}
	if note.State != wshrpc.StudyNoteState_Failed {
		t.Errorf("the ask of another agent answered %+v, want failed (Chat draws nothing)", note)
	}
	if got := e.run.calls(); got != 0 {
		t.Errorf("the model ran %d times for an agent that is no study agent", got)
	}
	if list := e.notes.List(svcSession); len(list) != 0 {
		t.Errorf("another agent made records while the toggle was off: %+v", list)
	}
	if got := e.day().Messages; got != 0 {
		t.Errorf("Messages = %d, want none counted", got)
	}
	if marks.count() == 0 {
		t.Error("the func was never asked while the toggle was off")
	}
}

func TestStudyAgentIsNotAskedWhileTheToggleIsOn(t *testing.T) {
	e, marks := newStudyAgentEnv(t)
	e.on(t)

	if line := e.promptIn(t, saOtherBlock, svcMsg); line != ContextLine(wshrpc.StudyLevel_Easy) {
		t.Errorf("Prompt while on = %q, want the Easy context line, as before", line)
	}
	if call := e.beginIn(t, saOtherBlock, wshrpc.StudyKind_User, "please run the tests again after the fix"); call.Key == "" {
		t.Errorf("HookBegin while on = %+v, want a call, as before", call)
	}
	if _, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg}); err != nil {
		t.Fatal(err)
	}
	if got := marks.count(); got != 0 {
		t.Errorf("the func was asked %d times while the toggle was on, want never", got)
	}
}
