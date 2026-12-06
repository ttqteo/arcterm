// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// InitiativeTree is an autonomous initiative's branch as the land machinery reads it: the project's checkout, the key
// of its tree and branch (InitiativeKey), the tree, the branch the project was on at the hand-off (where main merges
// come from and the final Merge lands) and its HEAD then, and the initiative's title, which names the merge commit.
// wshserver builds it off the initiative's record (initiativeTree); this package holds no record.
type InitiativeTree struct {
	Project, Key, Tree, BaseBranch, BaseCommit, Title string
}

// run is the initiative as a run the land helpers read: its id is the key, so wave/<Key> and the tree are its branch
// and landing tree, as for a run. It has no channel, no dag and no stored land: nothing here saves to it.
func (t InitiativeTree) run() *waveobj.Run {
	return &waveobj.Run{ID: t.Key, ProjectPath: t.Project, LandPath: t.Tree, BaseBranch: t.BaseBranch, BaseCommit: t.BaseCommit, Goal: t.Title}
}

// incomplete is why the initiative has no branch to merge in or out of: git run in an empty dir would act on the
// server's own checkout, so a record that never got a project, a tree or a base branch is refused before any of it.
func (t InitiativeTree) incomplete() string {
	switch {
	case t.Project == "":
		return "the initiative's project is not a registered project, so it has no checkout to merge in"
	case t.Tree == "" || t.BaseBranch == "":
		return "the initiative has no branch yet: its tree and branch are made when the conductor takes over"
	}
	return ""
}

// SyncInitiative merges the base branch into the initiative's branch, in its tree, before each chunk's run. It takes
// the land turn of the path a chunk's run lands under (a chunk's ProjectPath, which for a project in a subfolder of
// its repo is the same subfolder of the tree), so it never races a chunk run landing there: a busy turn or a claimed
// tree is a reason, not a conflict. It runs syncBase on a synthetic run built from t, so the union-merge files resolve
// as a run's land resolves them. A non-empty conflicts means the merge was aborted and the tree is clean: the files it
// conflicted in. A reason says why nothing was merged.
func SyncInitiative(ctx context.Context, t InitiativeTree) (conflicts []string, reason string) {
	if reason := t.incomplete(); reason != "" {
		return nil, reason
	}
	landsAt, err := gitinfo.ProjectInCheckout(ctx, t.Project, t.Tree)
	if err != nil {
		return nil, fmt.Sprintf("finding where a chunk's run lands in the initiative's tree %s: %v", t.Tree, err)
	}
	if !tryTakeTurn(landsAt, t.Key) {
		return nil, busyTreeReason(t)
	}
	defer func() {
		releaseTurn(landsAt, t.Key)
		// a chunk's land that asked for the turn meanwhile is queued, and only this release lets it start
		driveLandLine(context.Background())
	}()
	if projectClaimed(landsAt) {
		return nil, busyTreeReason(t)
	}
	return syncBase(ctx, t.run())
}

func busyTreeReason(t InitiativeTree) string {
	return "a run is landing in the initiative's tree " + t.Tree + "; start this run again once it has"
}

// LandInitiative is the final Merge: it lands the initiative's branch into the project's checkout through landRun with
// a synthetic run and plan, so Check and Verify re-run on the merged result, --no-ff, and the tree and branch are
// removed once it lands. It takes the project's land turn and does not queue: a busy turn or a claimed checkout is a
// hold. It holds when no run has landed on the branch, which leaves it no plan to re-run. It runs to its end under its
// own timeout, not the caller's, so a merge is never cut halfway. A landed result carries the merge commit; a held one
// carries why.
func LandInitiative(ctx context.Context, t InitiativeTree) *waveobj.RunLand {
	if reason := t.incomplete(); reason != "" {
		return heldLand(reason)
	}
	lctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), LandTimeout)
	defer cancel()
	branch := "wave/" + t.Key
	newest, err := newestLandedRun(lctx, branch)
	if err != nil {
		return heldLand(err.Error())
	}
	if newest == nil {
		return heldLand("nothing has landed on " + branch + " yet; Merge once a chunk's run has landed there")
	}
	// the plan of the newest run to land on the branch: a run with no dag had no plan commands, and lands as it did
	g := &waveobj.TaskGroup{OID: t.Key}
	if newest.DagORef != "" {
		plan, err := wstore.GetDag(lctx, newest.DagORef)
		if err != nil {
			return heldLand(fmt.Sprintf("loading the plan of run %s, the newest to land on %s: %v", newest.ID, branch, err))
		}
		g.Setup, g.Check, g.Verify = plan.Setup, plan.Check, plan.Verify
	}
	// the initiative as one plan whose final stage passed at the hand-off, so reverifyHold runs Check and Verify scoped
	// to everything the initiative changed since
	g.Title = t.Title
	g.Final = &waveobj.FinalStage{State: FinalState_Passed, Commit: t.BaseCommit}

	run := t.run()
	busy := heldLand("a run is landing in " + t.Project + "; Merge again once it has")
	if !takeLineTurn(lctx, run) {
		return busy
	}
	defer func() {
		releaseTurn(run.ProjectPath, run.ID)
		driveLandLine(context.Background())
	}()
	if projectClaimed(run.ProjectPath) {
		return busy
	}
	// failureDetail carries the tail of the Setup's output
	if _, _, err := PrepareTree(lctx, t.Tree, g.Setup); err != nil {
		return heldLand(fmt.Sprintf("the plan's Setup `%s` failed in the initiative's tree %s (%s); Merge again once it is fixed", g.Setup, t.Tree, failureDetail(err)))
	}
	land := landRun(lctx, run, g, false)
	if land.State == LandState_Queued {
		// the checkout was taken since the land began; a run waits in line for it, but the initiative has no queue
		return busy
	}
	return land
}

// newestLandedRun is the last run to land on branch, nil when none has.
func newestLandedRun(ctx context.Context, branch string) (*waveobj.Run, error) {
	runs, err := wstore.GetRunsByLandState(ctx, LandState_Landed)
	if err != nil {
		return nil, fmt.Errorf("listing the runs that landed: %w", err)
	}
	var newest *waveobj.Run
	for _, r := range runs {
		if r.BaseBranch == branch && (newest == nil || r.CompletedTs > newest.CompletedTs) {
			newest = r
		}
	}
	return newest, nil
}
