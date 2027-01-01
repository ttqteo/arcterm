// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// conductorHarness is the one harness a conductor runs on for now: the skip flag, the compaction and the re-ground
// hook are claude's.
const conductorHarness = "claude"

// The two seams the start reads and calls outside the store, replaced by the tests.
var (
	// conductorProjectPath is the folder of a registered project, "" when it has none.
	conductorProjectPath = effortProjectPath
	// startConductor opens the conductor's tab for the initiative as it is claimed, with extra (the lines it is owed)
	// after its launch prompt, and returns the tab's id.
	startConductor = startConductorTab
)

// conductorStartMu lets one EffortAutoCommand at a time claim and start: a second one then finds the first's tab
// stored, and refuses, instead of finding a claim with no tab yet and opening another.
var conductorStartMu sync.Mutex

// EffortAutoCommand runs an initiative autonomously: it claims the initiative's Conductor record and starts the
// conductor's tab. A conductor whose tab the person closed is reopened with its record kept, its owed lines and
// "initiative: restarted" as the first turn's last lines.
func (ws *WshServer) EffortAutoCommand(ctx context.Context, data wshrpc.CommandEffortAutoData) (*wshrpc.CommandEffortAutoRtnData, error) {
	oid := effortstore.BareOID(data.EffortOID)
	if oid == "" {
		return nil, errors.New("EC-CONDUCTOR-EFFORT: name the initiative to run autonomously: wsh effort auto <effort>")
	}
	conductorStartMu.Lock()
	defer conductorStartMu.Unlock()

	e, err := effortstore.Get(ctx, oid)
	if err != nil {
		return nil, fmt.Errorf("EC-CONDUCTOR-EFFORT: %w", err)
	}
	live, err := conductorTabLive(ctx, e.Conductor)
	if err != nil {
		return nil, err
	}
	if err := refuseConductorStart(e, live); err != nil {
		return nil, err
	}

	goal := strings.TrimSpace(data.Goal)
	var prev *waveobj.EffortConductor // the record before the claim; nil when there was none
	var extra []string
	kept := false
	err = effortstore.Update(ctx, oid, func(s *waveobj.Effort) error {
		if err := refuseConductorStart(s, live); err != nil {
			return err
		}
		prev = cloneConductor(s.Conductor)
		if c := s.Conductor; c != nil && !c.Finished {
			// its tab is gone: the person closed it. The record stays, and the lines it is owed leave it to be the new
			// tab's first turn.
			kept = true
			extra = append(slices.Clone(c.Pending), conductor.Restarted())
			c.Pending = nil
			if c.Harness == "" {
				c.Harness = conductorHarness
			}
			if goal != "" {
				c.Goal = goal
			}
			return nil
		}
		s.Conductor = &waveobj.EffortConductor{Harness: conductorHarness, Goal: goal}
		return nil
	})
	if err != nil {
		return nil, err
	}

	// claim what the start sees: the record as it now stands, with the owed lines out of it
	claimed, err := effortstore.Get(ctx, oid)
	if err != nil {
		return nil, undoConductorClaim(ctx, oid, prev, kept, fmt.Errorf("reading the initiative back: %w", err))
	}
	tabId, err := startConductor(ctx, claimed, extra)
	if err != nil {
		return nil, undoConductorClaim(ctx, oid, prev, kept, fmt.Errorf("starting the conductor: %w", err))
	}
	err = effortstore.Update(ctx, oid, func(s *waveobj.Effort) error {
		if s.Conductor == nil {
			return fmt.Errorf("the initiative lost its conductor record while its tab opened")
		}
		s.Conductor.Tab = tabId
		s.Conductor.Machine, s.Conductor.MachineOS = machineid.Self(), runtime.GOOS
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("EC-CONDUCTOR-RECORD: the conductor started in tab %s but its tab could not be stored on initiative %s: %w", tabId, oid, err)
	}
	return &wshrpc.CommandEffortAutoRtnData{TabId: tabId, Reopened: kept}, nil
}

// conductorTabLive reports whether the conductor's tab still exists. A conductor with no tab stored (a start that died
// between its claim and its tab) has none, as does a nil record.
func conductorTabLive(ctx context.Context, c *waveobj.EffortConductor) (bool, error) {
	if c == nil || c.Tab == "" {
		return false, nil
	}
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, c.Tab)
	if err != nil {
		return false, fmt.Errorf("reading the conductor's tab %s: %w", c.Tab, err)
	}
	return tab != nil, nil
}

// refuseConductorStart is what an initiative must be before it is run autonomously: not done or archived, in a project
// whose folder is registered, and without a conductor whose tab is open and not finished. live is whether the
// conductor's tab exists.
func refuseConductorStart(e *waveobj.Effort, live bool) error {
	if e.Status == "done" || e.Status == "archived" {
		return fmt.Errorf("EC-CONDUCTOR-STATUS: initiative %s is %s, so a conductor cannot run it; set it active first (wsh effort status %s active)", e.OID, e.Status, e.OID)
	}
	if e.Project == "" {
		return fmt.Errorf("EC-CONDUCTOR-PROJECT: initiative %s has no project, so its conductor has no folder to work in; name one with `wsh effort project %s <name>`", e.OID, e.OID)
	}
	if conductorProjectPath(e.Project) == "" {
		return fmt.Errorf("EC-CONDUCTOR-PROJECT: project %q of initiative %s is not registered at a folder, so its conductor has none to work in; register it, or name another with `wsh effort project %s <name>`", e.Project, e.OID, e.OID)
	}
	// a new conductor record would drop the branch and tree the finished one still holds, and the next hand-off could
	// not open them again
	if conductor.Reviewing(e.Conductor, e.Status) {
		return fmt.Errorf("EC-CONDUCTOR-REVIEW: initiative %s finished on its branch %s and waits for its Merge; Merge it from its review item or the band before running it again", e.OID, e.Conductor.Branch)
	}
	if c := e.Conductor; c != nil && !c.Finished && live {
		return fmt.Errorf("EC-CONDUCTOR-EXISTS: initiative %s already has a conductor, in tab %s; go to it. To start another, close that tab and run it autonomously again", e.OID, c.Tab)
	}
	return nil
}

// startConductorTab opens the conductor's tab in the first window's workspace, as a top-level agent in the
// initiative's project folder, and returns its id. It skips permissions: nobody is at its terminal between its kickoff
// and the end, as with a run's lead.
func startConductorTab(ctx context.Context, e *waveobj.Effort, extra []string) (string, error) {
	cwd := conductorProjectPath(e.Project)
	if cwd == "" {
		return "", fmt.Errorf("EC-CONDUCTOR-PROJECT: project %q of initiative %s has no registered folder", e.Project, e.OID)
	}
	workspaceId, err := remoteWorkspaceId(ctx)
	if errors.Is(err, errRemoteNoWindow) {
		return "", fmt.Errorf("EC-CONDUCTOR-WINDOW: arcterm has no window open to put the conductor's tab in; open one, then run `wsh effort auto %s` again", e.OID)
	}
	if err != nil {
		return "", err
	}
	// its first act is the arc:conductor skill, which a build ships: the sync puts this build's copy where claude reads it
	syncBeforeSpawn("conductor start")
	tab, _, err := jarvis.SpawnPlainAgent(ctx, jarvis.PlainAgentSpec{
		WorkspaceId:     workspaceId,
		ProjectName:     e.Project,
		Cwd:             cwd,
		Harness:         conductorHarness,
		SkipPermissions: true,
		Goal:            conductor.LaunchPrompt(e, extra),
		TabMeta: waveobj.MetaMapType{
			waveobj.MetaKey_SessionConductor: true,
			waveobj.MetaKey_SessionEffort:    waveobj.MakeORef(waveobj.OType_Effort, e.OID).String(),
			waveobj.MetaKey_SessionLabel:     "Conductor: " + e.Title,
		},
	})
	if err != nil {
		return "", err
	}
	return tab, nil
}

// undoConductorClaim puts the initiative back as it was before a start that failed: no record when there was none, the
// finished record that was replaced, or for a kept record its owed lines (and the goal a reopen replaced). It returns
// cause, with the undo's own failure added when that failed too. Uncancelled: an expired ctx is one way a start fails.
func undoConductorClaim(ctx context.Context, oid string, prev *waveobj.EffortConductor, kept bool, cause error) error {
	err := effortstore.Update(context.WithoutCancel(ctx), oid, func(s *waveobj.Effort) error {
		if !kept {
			s.Conductor = prev
			return nil
		}
		if s.Conductor == nil {
			return nil
		}
		s.Conductor.Goal = prev.Goal
		// lines queued while the start ran stay, after the ones it took
		pending := slices.Clone(prev.Pending)
		for _, l := range s.Conductor.Pending {
			if !slices.Contains(pending, l) {
				pending = append(pending, l)
			}
		}
		s.Conductor.Pending = pending
		return nil
	})
	if err != nil {
		log.Printf("effort %s: undoing the claim of a conductor that did not start: %v", oid, err)
		return fmt.Errorf("%w (and the initiative could not be put back as it was: %v)", cause, err)
	}
	return cause
}

func cloneConductor(c *waveobj.EffortConductor) *waveobj.EffortConductor {
	if c == nil {
		return nil
	}
	cc := *c
	cc.Pending = slices.Clone(c.Pending)
	cc.DueTold = slices.Clone(c.DueTold)
	cc.Planned = slices.Clone(c.Planned)
	return &cc
}

// EffortHandoffCommand ends the conductor's kickoff: the four answers, the count of chunks it planned and the time go
// on the record in one write, and the conductor goes on from there. On the branch landing the initiative's branch and
// tree are made first (openInitiativeBranch, outside the write: it runs git) and the write carries them too; a branch
// that cannot be made refuses the hand-off and leaves the kickoff as it was, and a write that fails after the branch
// opened takes the tree and the branch back.
func (ws *WshServer) EffortHandoffCommand(ctx context.Context, data wshrpc.CommandEffortHandoffData) error {
	oid := effortstore.BareOID(data.EffortOID)
	done, notDoing, failedIf, landing := strings.TrimSpace(data.Done), strings.TrimSpace(data.NotDoing), strings.TrimSpace(data.FailedIf), strings.TrimSpace(data.Landing)
	e, err := effortstore.Get(ctx, oid)
	if err != nil {
		return fmt.Errorf("EC-CONDUCTOR-EFFORT: %w", err)
	}
	// the refusals that need no git come before a branch is made
	if _, err := checkHandoff(e, done, landing); err != nil {
		return err
	}
	var branch, tree, baseBranch, baseCommit string
	if landing == conductor.LandingBranch {
		if branch, tree, baseBranch, baseCommit, err = openInitiativeBranch(ctx, e); err != nil {
			return err
		}
	}
	err = effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
		// the record is read again under the write: it may have changed while the branch opened
		planned, err := checkHandoff(e, done, landing)
		if err != nil {
			return err
		}
		c := e.Conductor
		c.Done, c.NotDoing, c.FailedIf, c.Landing = done, notDoing, failedIf, landing
		c.Planned, c.Baseline = planned, len(planned)
		c.Branch, c.Worktree, c.BaseBranch, c.BaseCommit = branch, tree, baseBranch, baseCommit
		c.HandoffTs = time.Now().UnixMilli()
		return nil
	})
	if err != nil && branch != "" {
		// uncancelled: an expired ctx is one way a write fails
		key := orchestrate.InitiativeKey(e.OID)
		if rerr := orchestrate.RemoveRunWorktree(context.WithoutCancel(ctx), initiativeTree(e).Project, key); rerr != nil {
			log.Printf("effort %s: removing branch %s after its hand-off failed: %v", oid, branch, rerr)
			return fmt.Errorf("%w (and its branch %s and tree %s could not be removed: %v)", err, branch, tree, rerr)
		}
	}
	return err
}

// checkHandoff is what a hand-off needs of the initiative and its answers, git aside: a conductor in its kickoff, the
// done line, a chunk that counts and a landing that is "branch" or "main". It returns the labels of the chunks that
// count. The hand-off runs it on the record it read, before any branch is made, and again inside its write.
func checkHandoff(e *waveobj.Effort, done, landing string) (planned []string, err error) {
	c := e.Conductor
	switch {
	case c == nil:
		return nil, fmt.Errorf("EC-CONDUCTOR-KICKOFF: initiative %s has no conductor, so there is no kickoff to hand off; run it autonomously first (wsh effort auto %s)", e.OID, e.OID)
	case c.HandoffTs > 0:
		return nil, fmt.Errorf("EC-CONDUCTOR-KICKOFF: initiative %s was already handed off to its conductor; nothing was changed", e.OID)
	case done == "":
		return nil, fmt.Errorf("EC-CONDUCTOR-KICKOFF: the done line is empty; say what done looks like for initiative %s, then hand it off again", e.OID)
	}
	// the chunks that count are the doubling check-in's too (conductor.ChunkTotal): the labels are kept so the
	// check-in can name what was added since
	planned = conductor.ChunkTotal(e.Chunks)
	if len(planned) == 0 {
		return nil, fmt.Errorf("EC-CONDUCTOR-KICKOFF: initiative %s has no chunk that counts (one that is not skipped, not proposed and not saved for later); plan its chunks first (wsh effort chunk add %s \"<label>\"), then hand it off again", e.OID, e.OID)
	}
	switch landing {
	case conductor.LandingMain, conductor.LandingBranch:
	default:
		return nil, fmt.Errorf("EC-CONDUCTOR-KICKOFF: the landing is %q; it must be \"branch\" or \"main\"", landing)
	}
	return planned, nil
}
