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
		"lab-report":                  "lab-report",
		"  LAB-Report ":               "lab-report",
		`D:\work\mit\lab-report\`: "lab-report",
		"/Users/q/lab-report/":        "lab-report",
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
	off := []string{"lab-report"}
	for dir, want := range map[string]string{
		`D:\work\mit\lab-report`:                   "lab-report",
		`d:\work\mit\LAB-report\paper\meeting2027`: "lab-report",
		"/Users/q/lab-report/obsidian":                 "lab-report",
		`D:\work\arcterm`:                          "",
		`D:\work\mit\lab-report-old`:               "",
		`D:\work\mit\mit-obsidian\IT2041`:          "",
		"":                                             "",
	} {
		if got := study.OffProject(dir, off); got != want {
			t.Errorf("OffProject(%q) = %q, want %q", dir, got, want)
		}
	}
	if got := study.OffProject(`D:\lab-report`, nil); got != "" {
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
	if got := set(wshrpc.CommandStudySetData{ProjectOff: `D:\work\mit\lab-report`}); !slices.Equal(got, []string{"lab-report"}) {
		t.Fatalf("after off = %v, want [lab-report]", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOff: "LAB-report"}); !slices.Equal(got, []string{"lab-report"}) {
		t.Fatalf("a second off = %v, want it listed once", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOff: "arcterm"}); !slices.Equal(got, []string{"arcterm", "lab-report"}) {
		t.Fatalf("two projects = %v, want both, sorted", got)
	}
	if got := set(wshrpc.CommandStudySetData{ProjectOn: "lab-report"}); !slices.Equal(got, []string{"arcterm"}) {
		t.Fatalf("after on = %v, want [arcterm]", got)
	}
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{ProjectOff: "/"}); err == nil {
		t.Error("a name with no folder in it was taken")
	}
}

func TestAnAgentInAnOffProjectGetsNoStudy(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{ProjectOff: "lab-report"}); err != nil {
		t.Fatal(err)
	}
	e.blockDir = `D:\work\mit\lab-report\paper`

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
