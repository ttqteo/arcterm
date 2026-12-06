// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// InitiativeTree is an autonomous initiative's branch as the land machinery reads it: the project's checkout, the key
// of its tree and branch (InitiativeKey), the tree, the branch the project was on at the hand-off (where main merges
// come from and the final Merge lands) and its HEAD then, and the initiative's title, which names the merge commit.
// wshserver builds it off the initiative's record (initiativeTree); this package holds no record.
type InitiativeTree struct {
	Project, Key, Tree, BaseBranch, BaseCommit, Title string
}

// SyncInitiative merges the base branch into the initiative's branch, in its tree, before each chunk's run. Task 2
// makes it take the tree's land turn (so it never races a chunk run landing there; a busy turn or a claimed tree is a
// reason, not a conflict) and run syncBase on a synthetic run built from t, so the union-merge files resolve as a run's
// land resolves them. A non-empty conflicts means the merge was aborted and the tree is clean: the files it conflicted
// in. A reason says why nothing was merged. Until then it merges nothing and answers "not implemented".
func SyncInitiative(ctx context.Context, t InitiativeTree) (conflicts []string, reason string) {
	return nil, "not implemented"
}

// LandInitiative is the final Merge: it lands the initiative's branch into the project's checkout through landRun with
// a synthetic run and plan, so Check and Verify re-run on the merged result, --no-ff, and the tree and branch are
// removed once it lands. Task 2 makes it hold, never queue, when the project's turn is taken, and hold when no run has
// landed on the branch. A landed result carries the merge commit; a held one carries why. Until then it holds with
// "not implemented".
func LandInitiative(ctx context.Context, t InitiativeTree) *waveobj.RunLand {
	return heldLand("not implemented")
}
