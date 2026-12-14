// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// depsStampName is the file a landing tree's git admin dir holds once the plan's Setup passed there: the state of the
// dependency manifests it installed (manifestsState). Empty while an install is owed: Setup failed or was cut off
// after it was written, or the tree was checked out again (restoreLandingTree). It goes with the tree's registration.
const depsStampName = "arc-deps-installed"

// errLandingSetup is a merge's Verify that never ran: refreshLandingDeps' Setup failed first.
var errLandingSetup = errors.New("Setup failed in the landing tree")

// manifestsState sums the dependency manifests tracked in wt (dependencyManifests, at any depth, outside
// node_modules) as its index holds them: two states are equal when no manifest or lockfile changed between them.
func manifestsState(ctx context.Context, wt string) (string, error) {
	args := []string{"ls-files", "-s", "-z", "--"}
	for _, name := range dependencyManifests {
		args = append(args, "*"+name)
	}
	out, err := git(ctx, wt, args...)
	if err != nil {
		return "", fmt.Errorf("listing the dependency manifests in %s: %w", wt, err)
	}
	sum := sha256.New()
	for rec := range strings.SplitSeq(out, "\x00") {
		// "<mode> <blob> <stage>\t<path>"; the glob also matches names that only end in a manifest's
		_, file, ok := strings.Cut(rec, "\t")
		if !ok || !slices.Contains(dependencyManifests, path.Base(file)) || slices.Contains(strings.Split(file, "/"), dependencyDir) {
			continue
		}
		sum.Write([]byte(rec + "\x00"))
	}
	return hex.EncodeToString(sum.Sum(nil)), nil
}

// writeDepsStamp records state as what wt's install holds; "" marks the install owed. A failure only costs an
// install the next refresh runs again, or skips.
func writeDepsStamp(ctx context.Context, wt, state string) {
	stamp := treeAdminFile(ctx, wt, depsStampName)
	if stamp == "" {
		return
	}
	if err := os.WriteFile(stamp, []byte(state), 0o644); err != nil {
		log.Printf("recording the install in %s: %v", wt, err)
	}
}

// PrepareLandingTree is PrepareTree for a run's landing tree. With a Setup it also records the dependency manifests
// Setup installed, so a merge that changes them gets Setup run again before the next command the engine runs there
// (refreshLandingDeps).
func PrepareLandingTree(ctx context.Context, wt, setup string) (tail string, notLinked []string, err error) {
	if setup == "" {
		return PrepareTree(ctx, wt, setup)
	}
	// first: a Setup that fails or is cut off leaves the install owed
	writeDepsStamp(ctx, wt, "")
	tail, notLinked, err = PrepareTree(ctx, wt, setup)
	if err != nil {
		return tail, notLinked, err
	}
	state, serr := manifestsState(ctx, wt)
	if serr != nil {
		log.Printf("recording the install in %s: %v", wt, serr)
		return tail, notLinked, nil
	}
	writeDepsStamp(ctx, wt, state)
	return tail, notLinked, nil
}

// refreshLandingDeps runs setup again in a run's landing tree wt when its dependency manifests changed since Setup
// last passed there, or when an install is owed, and says why it ran ("" when it did not). A merged lane that adds a
// package changes them: run 205ba859's Verify failed with 'vitest is not recognized' after t-1 added vitest, until its
// lead ran `npm ci` there by hand. A tree with no record (its Setup ran before the record existed) takes its
// manifests as installed. A plan with no Setup has no install to run: plan review tells its lead that a task changing
// a manifest needs a Setup line that installs (planReviewManifestItem).
func refreshLandingDeps(ctx context.Context, wt, setup string) (why, tail string, err error) {
	if setup == "" {
		return "", "", nil
	}
	stamp := treeAdminFile(ctx, wt, depsStampName)
	if stamp == "" {
		return "", "", nil
	}
	now, err := manifestsState(ctx, wt)
	if err != nil {
		// the command after it meets the same git, and says so
		log.Printf("checking the install in %s: %v", wt, err)
		return "", "", nil
	}
	installed, err := os.ReadFile(stamp)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		writeDepsStamp(ctx, wt, now)
		return "", "", nil
	case err != nil:
		log.Printf("checking the install in %s: %v", wt, err)
		return "", "", nil
	case string(installed) == now:
		return "", "", nil
	case len(installed) == 0:
		why = "its install was owed: the tree was checked out again, or its last Setup did not pass"
	default:
		why = "its dependency manifests changed since its last install"
	}
	tail, _, err = PrepareLandingTree(ctx, wt, setup)
	return why, tail, err
}

// restoreLandingTree checks a run's landing tree out again from wave/<run> when it is gone: its directory deleted, or
// left empty and no longer registered. Run 8db60250's was emptied and unregistered twice mid-run, and every merge
// failed until a human re-added it by hand, which skipped its Setup. It acts only where nothing can be lost: a
// directory that still holds files git no longer knows as the branch's tree is refused as before (landingTreeLost),
// for a human to look at. The tree gets the default dependency links at once, or, with a Setup, an owed install
// that the next Verify or final stage runs (refreshLandingDeps) off the dag lock its caller may hold.
func restoreLandingTree(ctx context.Context, owner *waveobj.Run, setup string) error {
	if owner.LandPath == "" || worktreeOnBranch(ctx, owner.LandPath, owner.ID) {
		return nil
	}
	wt := owner.LandPath
	lost := landingTreeLost(owner)
	entries, err := os.ReadDir(wt)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%w (reading it: %v)", lost, err)
	}
	if len(entries) > 0 {
		return fmt.Errorf("%w; it still holds files, so the engine leaves it for you to look at", lost)
	}
	// a registration whose directory is gone makes the add refuse
	if _, err := gitLocked(ctx, owner.ProjectPath, "worktree", "prune"); err != nil {
		return fmt.Errorf("%w (pruning worktrees: %v)", lost, err)
	}
	if _, err := addWorktree(ctx, owner.ProjectPath, wt, nil, "wave/"+owner.ID); err != nil {
		return fmt.Errorf("%w (checking it out again: %v)", lost, err)
	}
	if setup != "" {
		writeDepsStamp(ctx, wt, "")
	} else if _, notLinked, err := PrepareTree(ctx, wt, ""); err != nil || len(notLinked) > 0 {
		log.Printf("run %s: linking the dependencies of its restored landing tree %s: %v; not linked: %v", owner.ID, wt, err, notLinked)
	}
	log.Printf("run %s: its landing tree %s was gone; checked it out again from wave/%s", owner.ID, wt, owner.ID)
	line := fmt.Sprintf("the landing tree %s was gone (deleted, or emptied and unregistered by something outside the engine): the engine checked it out again from wave/%s", wt, owner.ID)
	if setup != "" {
		line += ", and the plan's Setup runs there again before the next Verify or final stage"
	}
	PostQuiet(ctx, owner.ChannelOID, owner.ID, line)
	return nil
}
