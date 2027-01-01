// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestElsewhereOf(t *testing.T) {
	mac := ThisMachine{ID: "mac1", GOOS: "darwin", HasProject: func(name string) bool { return name == "arcterm" }}
	win := ThisMachine{ID: "win1", GOOS: "windows", HasProject: func(string) bool { return true }}
	noID := ThisMachine{GOOS: "darwin", HasProject: func(string) bool { return true }}
	cases := []struct {
		name    string
		self    ThisMachine
		project string
		c       *waveobj.EffortConductor
		want    string
	}{
		{"no conductor belongs to no machine", mac, "SIEM", nil, ""},
		{"recorded here", mac, "arcterm", &waveobj.EffortConductor{Machine: "mac1", MachineOS: "darwin"}, ""},
		{"recorded here beats an unregistered project", mac, "SIEM", &waveobj.EffortConductor{Machine: "mac1", MachineOS: "darwin"}, ""},
		{"recorded on Windows", mac, "arcterm", &waveobj.EffortConductor{Machine: "win1", MachineOS: "windows"}, "Windows"},
		{"recorded on the Mac, read on Windows", win, "arcterm", &waveobj.EffortConductor{Machine: "mac1", MachineOS: "darwin"}, "Mac"},
		{"recorded on a second Mac", mac, "arcterm", &waveobj.EffortConductor{Machine: "mac2", MachineOS: "darwin"}, otherMachine},
		{"this machine's id unread: the OS decides", noID, "arcterm", &waveobj.EffortConductor{Machine: "win1", MachineOS: "windows"}, "Windows"},
		{"this machine's id unread, same OS", noID, "arcterm", &waveobj.EffortConductor{Machine: "mac2", MachineOS: "darwin"}, ""},
		{"old record, a Windows worktree", mac, "arcterm", &waveobj.EffortConductor{Worktree: `C:\Users\x\arc-wt\init-1`}, "Windows"},
		{"old record, a POSIX worktree read on Windows", win, "arcterm", &waveobj.EffortConductor{Worktree: "/Users/x/arc-wt/init-1"}, otherMachine},
		{"old record, a worktree of this OS", mac, "arcterm", &waveobj.EffortConductor{Worktree: "/Users/x/arc-wt/init-1"}, ""},
		{"old record, project not registered here", mac, "SIEM", &waveobj.EffortConductor{}, otherMachine},
		{"old record, nothing says", mac, "arcterm", &waveobj.EffortConductor{}, ""},
		{"machine not read", ThisMachine{}, "SIEM", &waveobj.EffortConductor{Machine: "win1", MachineOS: "windows"}, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ElsewhereOf(&waveobj.Effort{OID: "e1", Project: tc.project, Conductor: tc.c}, tc.self); got != tc.want {
				t.Fatalf("ElsewhereOf = %q, want %q", got, tc.want)
			}
		})
	}
	if got := ElsewhereOf(nil, mac); got != "" {
		t.Fatalf("a nil initiative = %q", got)
	}
}

// what the Mac of 2027-01-01 showed: a finished report and a due chunk, both of initiatives that run on the PC
func TestBuildAttentionMarksAnotherMachinesItems(t *testing.T) {
	done := condEffort("e1", "active", &waveobj.EffortConductor{Finished: true, Landing: "main", Report: "# Report"})
	done.Project = "SIEM"
	due := condEffort("e2", "active", &waveobj.EffortConductor{Worktree: `C:\arc-wt\init-e2`}, waveobj.EffortChunk{Label: "Re-measure", Status: "pending", Due: "2026-12-31"})
	due.Project = "arcterm"
	here := condEffort("e3", "active", nil, waveobj.EffortChunk{Label: "Decide", Status: "pending", Due: "2026-12-31"})
	here.Project = "arcterm"
	items := BuildAttention(AttentionInput{
		Efforts: []*waveobj.Effort{done, due, here},
		Today:   "2027-01-01",
		Machine: ThisMachine{ID: "mac1", GOOS: "darwin", HasProject: func(name string) bool { return name == "arcterm" }},
	})
	got := map[string]string{}
	for _, it := range items {
		got[it.EffortOID] = it.Elsewhere
	}
	want := map[string]string{"e1": otherMachine, "e2": "Windows", "e3": ""}
	if len(items) != 3 {
		t.Fatalf("items = %+v, want one per initiative", items)
	}
	for oid, label := range want {
		if got[oid] != label {
			t.Errorf("%s: elsewhere = %q, want %q", oid, got[oid], label)
		}
	}
}
