// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study_test

import (
	"context"
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestProjectName(t *testing.T) {
	for in, want := range map[string]string{
		"mit-thesis":                  "mit-thesis",
		"  MIT-Thesis ":               "mit-thesis",
		`D:\work\mit\mit-thesis\`: "mit-thesis",
		"/Users/q/mit-thesis/":        "mit-thesis",
		"":                            "",
		"/":                           "",
		".":                           "",
	} {
		if got := study.ProjectName(in); got != want {
			t.Errorf("ProjectName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestOffProject(t *testing.T) {
	off := []string{"mit-thesis"}
	for dir, want := range map[string]string{
		`D:\work\mit\mit-thesis`:                   "mit-thesis",
		`d:\work\mit\MIT-thesis\paper\asiaccs2027`: "mit-thesis",
		"/Users/q/mit-thesis/obsidian":                 "mit-thesis",
		`D:\work\arcterm`:                          "",
		`D:\work\mit\mit-thesis-old`:               "",
		`D:\work\mit\mit-obsidian\IT2041`:          "",
		"":                                             "",
	} {
		if got := study.OffProject(dir, off); got != want {
			t.Errorf("OffProject(%q) = %q, want %q", dir, got, want)
		}
	}
	if got := study.OffProject(`D:\mit-thesis`, nil); got != "" {
		t.Errorf("an empty list left out %q", got)
	}
}

func TestSetProjectOffAddsOnceAndRemoves(t *testing.T) {
	e := newSvcEnv(t)
	set := func(d wshrpc.CommandStudySetData) []string {
		t.Helper()
		st, err := e.svc.Set(context.Background(), d)
		if err != nil {
			t.Fatal(err)
		}
		return st.OffProjects
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOff: `D:\work\mit\mit-thesis`}); !slices.Equal(got, []string{"mit-thesis"}) {
		t.Fatalf("after off = %v, want [mit-thesis]", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOff: "MIT-thesis"}); !slices.Equal(got, []string{"mit-thesis"}) {
		t.Fatalf("a second off = %v, want it listed once", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOff: "arcterm"}); !slices.Equal(got, []string{"arcterm", "mit-thesis"}) {
		t.Fatalf("two projects = %v, want both, sorted", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOn: "mit-thesis"}); !slices.Equal(got, []string{"arcterm"}) {
		t.Fatalf("after on = %v, want [arcterm]", got)
	}
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{ProjectOff: "/"}); err == nil {
		t.Error("a name with no folder in it was taken")
	}
}

func TestAnAgentInAnOffProjectGetsNoStudy(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{ProjectOff: "mit-thesis"}); err != nil {
		t.Fatal(err)
	}
	e.blockDir = `D:\work\mit\mit-thesis\paper`

	if line := e.prompt(t, svcMsg); line != "" {
		t.Errorf("Prompt = %q, want no context line in a project left out", line)
	}
	if got := e.day().Messages; got != 0 {
		t.Errorf("Messages = %d, want nothing counted", got)
	}
	begin, err := e.svc.HookBegin(context.Background(), wshrpc.CommandStudyHookBeginData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil || begin.Key != "" {
		t.Errorf("HookBegin = %+v, %v, want nothing to do", begin, err)
	}
	note, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil || note.State != wshrpc.StudyNoteState_Failed {
		t.Errorf("NoteAsk = %+v, %v, want failed with no call", note, err)
	}
	if len(e.run.systems) != 0 {
		t.Errorf("a headless call ran: %d", len(e.run.systems))
	}

	// an agent elsewhere still gets the line
	e.blockDir = `D:\work\arcterm`
	if line := e.prompt(t, "please run the tests again after the fix"); line == "" {
		t.Error("an agent outside the project lost the context line")
	}
}
