// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// The initiative's tree is read off its record: the project's folder from the registry, the key from the oid, and the
// rest as the hand-off stored it.
func TestInitiativeTree(t *testing.T) {
	old := conductorProjectPath
	t.Cleanup(func() { conductorProjectPath = old })
	conductorProjectPath = func(project string) string {
		if project == "proj" {
			return "/work/proj"
		}
		return ""
	}
	const oid = "e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2"

	t.Run("a handed-off initiative on the branch landing", func(t *testing.T) {
		e := &waveobj.Effort{OID: oid, Title: "Ship the thing", Project: "proj", Conductor: &waveobj.EffortConductor{
			Landing: "branch", Branch: "wave/init-e6cc6bed", Worktree: "/trees/init-e6cc6bed",
			BaseBranch: "develop", BaseCommit: "abc123",
		}}
		want := orchestrate.InitiativeTree{
			Project: "/work/proj", Key: "init-e6cc6bed", Tree: "/trees/init-e6cc6bed",
			BaseBranch: "develop", BaseCommit: "abc123", Title: "Ship the thing",
		}
		if got := initiativeTree(e); got != want {
			t.Fatalf("initiativeTree = %+v, want %+v", got, want)
		}
	})

	t.Run("a project that is not registered has no folder", func(t *testing.T) {
		e := &waveobj.Effort{OID: oid, Title: "t", Project: "gone", Conductor: &waveobj.EffortConductor{Worktree: "/trees/x"}}
		if got := initiativeTree(e); got.Project != "" || got.Tree != "/trees/x" {
			t.Fatalf("initiativeTree = %+v, want an empty Project and the record's tree", got)
		}
	})

	t.Run("an initiative with no conductor has a key and no tree", func(t *testing.T) {
		got := initiativeTree(&waveobj.Effort{OID: oid, Title: "t", Project: "proj"})
		want := orchestrate.InitiativeTree{Project: "/work/proj", Key: "init-e6cc6bed", Title: "t"}
		if got != want {
			t.Fatalf("initiativeTree = %+v, want %+v", got, want)
		}
	})
}
