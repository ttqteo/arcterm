// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memusage

import (
	"maps"
	"slices"
	"testing"
)

// an orphan names its dead parent's pid, and Windows hands that pid to a new process: the new one must not take the
// orphan's tree. Here 900 (the person's arcterm, started at 100) lost its parent 50; a git bash then started as pid
// 50 at 500, and its own git child 60 at 510.
func TestLiveParentsCutsALinkToAParentYoungerThanItsChild(t *testing.T) {
	got := liveParents([]procLink{
		{pid: 50, ppid: 7, created: 500},
		{pid: 60, ppid: 50, created: 510},
		{pid: 900, ppid: 50, created: 100},
		{pid: 901, ppid: 900, created: 120},
	})
	want := map[int32]int32{50: 7, 60: 50, 900: 0, 901: 900}
	if !maps.Equal(got, want) {
		t.Fatalf("liveParents = %v, want %v", got, want)
	}
	if tree := NewTable(got).Tree(50); !slices.Equal(tree, []int32{50, 60}) {
		t.Fatalf("Tree(50) = %v, want [50 60]: the bash and its git, not the orphan 900 and its child", tree)
	}
}

func TestLiveParentsKeepsAChildStartedInTheSameTickAsItsParent(t *testing.T) {
	got := liveParents([]procLink{{pid: 10, ppid: 1, created: 300}, {pid: 11, ppid: 10, created: 300}})
	if got[11] != 10 {
		t.Fatalf("parent of 11 = %d, want 10", got[11])
	}
}

// a start time Windows did not give (0) proves nothing either way, so the link stays as listed
func TestLiveParentsKeepsALinkWhenAStartTimeIsUnknown(t *testing.T) {
	got := liveParents([]procLink{
		{pid: 4, ppid: 0, created: 0},
		{pid: 100, ppid: 4, created: 200},
		{pid: 20, ppid: 30, created: 0},
		{pid: 30, ppid: 1, created: 400},
	})
	if got[100] != 4 || got[20] != 30 {
		t.Fatalf("liveParents = %v: a link with an unknown start time was cut", got)
	}
}

// the parent pid of a process whose parent is gone and not reused points at no one: it is kept as listed
func TestLiveParentsKeepsADeadParentsPid(t *testing.T) {
	got := liveParents([]procLink{{pid: 70, ppid: 69, created: 100}})
	if got[70] != 69 {
		t.Fatalf("parent of 70 = %d, want 69", got[70])
	}
}
