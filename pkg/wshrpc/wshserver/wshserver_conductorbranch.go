// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// initiativeTree is an initiative's branch as the land machinery reads it, built off the record the hand-off wrote: the
// project's folder, the key of its tree and branch, the tree, the base branch and commit, and the initiative's title. An
// initiative with no conductor yet has a key and a project and no tree. git and the store stay here and in
// pkg/orchestrate: pkg/conductor, which holds the decisions, is pure.
func initiativeTree(e *waveobj.Effort) orchestrate.InitiativeTree {
	t := orchestrate.InitiativeTree{
		Project: conductorProjectPath(e.Project),
		Key:     orchestrate.InitiativeKey(e.OID),
		Title:   e.Title,
	}
	if c := e.Conductor; c != nil {
		t.Tree, t.BaseBranch, t.BaseCommit = c.Worktree, c.BaseBranch, c.BaseCommit
	}
	return t
}
