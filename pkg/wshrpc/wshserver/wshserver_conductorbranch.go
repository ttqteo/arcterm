// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The two seams the hand-off and a conductor's run call for the initiative's branch, replaced by the tests: the git of
// both is pkg/orchestrate's.
var (
	// openInitiativeBranch makes an initiative's branch and its tree at the hand-off, on the branch landing: wave/init-<oid8>
	// in <worktree root>/init-<oid8>, at the project's HEAD. It returns the branch, the tree, the project's branch (the
	// base: main merges come from it and the final Merge lands into it) and the commit the branch was cut at. A refusal
	// is an EC-CONDUCTOR-… string that says why and what to do, and leaves no tree or branch behind. The project's
	// folder is the registry's (conductorProjectPath); a project on a detached HEAD has nothing to merge back into.
	openInitiativeBranch = func(ctx context.Context, e *waveobj.Effort) (branch, tree, baseBranch, baseCommit string, err error) {
		project := conductorProjectPath(e.Project)
		if project == "" {
			return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-PROJECT: project %q of initiative %s is not registered at a folder, so its branch has no repository to be made in; register it, or name another with `wsh effort project %s <name>`", e.Project, e.OID, e.OID)
		}
		if !orchestrate.IsGitRepo(project) {
			return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: the project at %s is not a git repository, so the initiative has no branch to land on; choose main", project)
		}
		baseBranch, err = gitinfo.CurrentBranch(ctx, project)
		if err != nil {
			return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: reading the branch the project at %s is on: %w; make a first commit there, or choose main", project, err)
		}
		if baseBranch == "" {
			return "", "", "", "", errors.New("EC-CONDUCTOR-LANDING: the project is on a detached HEAD, so the initiative branch has nothing to merge into; check out a branch, or choose main")
		}
		baseCommit, err = gitinfo.HeadCommit(ctx, project)
		if err != nil {
			return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: reading the head of the project at %s: %w; choose main", project, err)
		}
		key := orchestrate.InitiativeKey(e.OID)
		// a branch already there is an earlier open's, and its add refuses it untouched; one that was not is this add's
		_, headErr := orchestrate.WorktreeHeadCommit(ctx, project, key)
		tree, err = createInitiativeWorktree(ctx, project, key, baseCommit)
		if err != nil {
			if ctx.Err() != nil {
				err = fmt.Errorf("%w (the hand-off ran out of time before git finished the checkout: %v)", err, ctx.Err())
			}
			// an add cut off mid-checkout leaves its branch and a locked, half-written tree, which refused every retry
			if headErr != nil {
				if rerr := orchestrate.RemoveRunWorktree(context.WithoutCancel(ctx), project, key); rerr != nil {
					log.Printf("effort %s: removing what the failed open of wave/%s left: %v", e.OID, key, rerr)
					return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: making branch wave/%s in the project at %s: %w; what it left could not be removed (%v): remove it (git worktree remove -f -f <tree>, git branch -D wave/%s), or choose main", key, project, err, rerr, key)
				}
				return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: making branch wave/%s in the project at %s: %w; nothing was left behind, so Hand off can be pressed again, or choose main", key, project, err)
			}
			return "", "", "", "", fmt.Errorf("EC-CONDUCTOR-LANDING: making branch wave/%s in the project at %s: %w; if a branch or tree of that name is left from an earlier try, remove it (git worktree prune, git branch -D wave/%s), or choose main", key, project, err, key)
		}
		return "wave/" + key, tree, baseBranch, baseCommit, nil
	}
	// createInitiativeWorktree is the git that makes the initiative's branch and tree; a test cuts it off midway.
	createInitiativeWorktree = orchestrate.CreateRunWorktree
	// syncInitiative merges the base into an initiative's branch before a conductor's run (orchestrate.SyncInitiative).
	syncInitiative = orchestrate.SyncInitiative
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

// applyInitiativeBranch shapes a run a conductor starts on the branch landing, before createRun reads its worktree and
// its landing: the run starts in the initiative's tree (data.Worktree), where main branches it off the initiative's
// branch and lands it back, and it lands on its own branch (data.Landing becomes "branch" when empty, over a profile
// that says checkout: a run that landed on the checkout would leave no Land record on the branch, and the Merge would
// find no landed run). It answers the initiative's record, which createRun then merges the base into, and nil when the
// run is not on the branch: no initiative named, one that is gone, a conductor still in its kickoff or on the main
// landing, or one whose Merge already cleared the branch. An explicit checkout landing is refused, and so is a tree
// that is gone from the disk. effortOID is the conductor's own initiative.
func applyInitiativeBranch(ctx context.Context, data *wshrpc.CommandCreateRunData, effortOID string) (*waveobj.Effort, error) {
	if effortOID == "" {
		return nil, nil
	}
	e, err := effortstore.Get(ctx, effortOID)
	if errors.Is(err, wstore.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading initiative %s for its branch: %w", effortOID, err)
	}
	c := e.Conductor
	if c == nil || c.HandoffTs == 0 || c.Landing != conductor.LandingBranch || c.Branch == "" {
		return nil, nil
	}
	if data.Landing == jarvis.Landing_Checkout {
		return nil, fmt.Errorf("EC-CONDUCTOR-LANDING: a run of initiative %s lands on its branch %s, which is merged once at the end, so it cannot land on the checkout (--landing checkout); leave --landing out, or use --landing branch", e.OID, c.Branch)
	}
	if _, err := os.Stat(c.Worktree); c.Worktree == "" || errors.Is(err, fs.ErrNotExist) {
		project := conductorProjectPath(e.Project)
		return nil, fmt.Errorf("EC-CONDUCTOR-SYNC: the initiative's tree %s is gone; its work is still on branch %s, so bring the tree back (git -C %s worktree prune, then git -C %s worktree add %s %s) and start the run again", c.Worktree, c.Branch, project, project, c.Worktree, c.Branch)
	} else if err != nil {
		return nil, fmt.Errorf("EC-CONDUCTOR-SYNC: reading the initiative's tree %s: %w", c.Worktree, err)
	}
	data.Worktree = c.Worktree
	if data.Landing == "" {
		data.Landing = jarvis.Landing_Branch
	}
	return e, nil
}

// syncInitiativeBeforeRun merges the base into the initiative's branch, in its tree, before a conductor's run is made
// (createRun, after every refusal of the start that needs no merge), so the run branches off the merged tree. A reason
// refuses the run as orchestrate worded it, and conflicts refuse it naming the files and where to resolve them; the
// merge was aborted, so the tree is clean. Otherwise the record's SyncedTs is the time of the merge.
func syncInitiativeBeforeRun(ctx context.Context, e *waveobj.Effort) error {
	t := initiativeTree(e)
	conflicts, reason := syncInitiative(ctx, t)
	switch {
	case reason != "":
		return fmt.Errorf("EC-CONDUCTOR-SYNC: %s", reason)
	case len(conflicts) > 0:
		return fmt.Errorf("EC-CONDUCTOR-SYNC: merging %s into %s conflicts in %s; resolve it in %s (git merge %s), or park the chunk", t.BaseBranch, e.Conductor.Branch, strings.Join(conflicts, ", "), t.Tree, t.BaseBranch)
	}
	err := effortstore.Update(ctx, e.OID, func(s *waveobj.Effort) error {
		if s.Conductor == nil {
			return errors.New("the initiative lost its conductor record while its base was merged in")
		}
		s.Conductor.SyncedTs = time.Now().UnixMilli()
		return nil
	})
	if err != nil {
		return fmt.Errorf("EC-CONDUCTOR-RECORD: %s was merged into %s but the time could not be stored on initiative %s: %w", t.BaseBranch, e.Conductor.Branch, e.OID, err)
	}
	return nil
}
