// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// crTab stores a tab with the given meta and returns its id.
func crTab(t *testing.T, ctx context.Context, meta waveobj.MetaMapType) string {
	t.Helper()
	tab := &waveobj.Tab{OID: uuid.NewString(), Meta: meta}
	if err := wstore.DBInsert(ctx, tab); err != nil {
		t.Fatal(err)
	}
	return tab.OID
}

// crConductorTab is a conductor's tab for the initiative: flagged session:conductor, session:effort in oref form as the
// roster writes it.
func crConductorTab(t *testing.T, ctx context.Context, effortOID string) string {
	t.Helper()
	return crTab(t, ctx, waveobj.MetaMapType{
		waveobj.MetaKey_SessionConductor: true,
		waveobj.MetaKey_SessionEffort:    waveobj.OType_Effort + ":" + effortOID,
	})
}

// crConductor is a new initiative with a chunk "a1" and its conductor's tab: every case has its own, since a run
// working a1 holds it (EC-CHUNK-BUSY) and would refuse the next case's.
func crConductor(t *testing.T, ctx context.Context) (oid, tab string) {
	t.Helper()
	oid = rcEffort(t, "a1", "a2")
	return oid, crConductorTab(t, ctx, oid)
}

// crCreate starts a run in a fresh channel with the harness stubbed, DeferStart (a started run is not the point here),
// and, when override is set, a profile on the channel.
func crCreate(t *testing.T, ctx context.Context, override *waveobj.ProfileOverride, data wshrpc.CommandCreateRunData) (*waveobj.Channel, *waveobj.Run, error) {
	t.Helper()
	return crCreateAt(t, ctx, t.TempDir(), override, data)
}

// crCreateAt is crCreate in a channel whose project is dir.
func crCreateAt(t *testing.T, ctx context.Context, dir string, override *waveobj.ProfileOverride, data wshrpc.CommandCreateRunData) (*waveobj.Channel, *waveobj.Run, error) {
	t.Helper()
	ch, err := wstore.CreateChannel(ctx, "conductor-runs", dir)
	if err != nil {
		t.Fatal(err)
	}
	if override != nil {
		seedProfileMeta(t, ctx, ch.OID, override)
	}
	data.ChannelId, data.WorkspaceId, data.Goal, data.Runtime, data.DeferStart = ch.OID, "ws", "g", "pi", true
	rtn, err := (&WshServer{}).CreateRunCommand(ctx, data)
	if err != nil {
		return ch, nil, err
	}
	return ch, rtn.Run, nil
}

func crNoRuns(t *testing.T, ctx context.Context, ch *waveobj.Channel) {
	t.Helper()
	if runs, _ := wstore.GetChannelRuns(ctx, ch.OID); len(runs) != 0 {
		t.Fatalf("a refused run was persisted: %+v", runs)
	}
}

// a run whose origin tab is a conductor's takes the conductor's shape: its initiative, the orchestrator, autonomous
func TestCreateRunConductorOrigin(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)

	t.Run("an empty mode becomes orchestrator and the effort is its initiative", func(t *testing.T) {
		oid, tab := crConductor(t, ctx)
		ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: tab, ChunkLabel: "a1"})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.Mode != jarvis.RunMode_Orchestrator || got.Orchestration != jarvis.Orchestration_Engine {
			t.Fatalf("mode %q, orchestration %q; want an engine run in orchestrator mode", got.Mode, got.Orchestration)
		}
		if got.EffortRef == nil || effortstore.BareOID(got.EffortRef.EffortOID) != oid || got.EffortRef.ChunkLabel != "a1" {
			t.Fatalf("effortref = %+v, want %s / a1", got.EffortRef, oid)
		}
		if got.ConductorEffort != oid {
			t.Fatalf("conductoreffort = %q, want the conductor's initiative %q", got.ConductorEffort, oid)
		}
	})

	t.Run("an explicit orchestrator mode and effort pass as sent", func(t *testing.T) {
		oid, tab := crConductor(t, ctx)
		ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{
			OriginTabId: tab, Mode: jarvis.RunMode_Orchestrator, EffortOID: oid, ChunkLabel: "a2",
		})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.Mode != jarvis.RunMode_Orchestrator || got.EffortRef == nil || got.EffortRef.ChunkLabel != "a2" {
			t.Fatalf("run = mode %q, effortref %+v", got.Mode, got.EffortRef)
		}
	})

	for _, mode := range []string{jarvis.RunMode_Quick, jarvis.RunMode_Pipeline} {
		t.Run("a "+mode+" run is refused", func(t *testing.T) {
			_, tab := crConductor(t, ctx)
			ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: tab, Mode: mode, ChunkLabel: "a1"})
			if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-MODE") || !strings.Contains(err.Error(), "--mode orchestrator") {
				t.Fatalf("err = %v, want EC-CONDUCTOR-MODE naming --mode orchestrator", err)
			}
			crNoRuns(t, ctx, ch)
		})
	}

	t.Run("a run with no chunk is refused", func(t *testing.T) {
		_, tab := crConductor(t, ctx)
		ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: tab})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-CHUNK") || !strings.Contains(err.Error(), "--chunk") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-CHUNK naming --chunk", err)
		}
		crNoRuns(t, ctx, ch)
	})

	t.Run("autonomous is forced over a profile and a request that say false", func(t *testing.T) {
		off := &waveobj.ProfileOverride{Autonomous: boolPtr(false)}
		for name, sent := range map[string]*bool{"unset": nil, "false": boolPtr(false)} {
			_, tab := crConductor(t, ctx)
			ch, run, err := crCreate(t, ctx, off, wshrpc.CommandCreateRunData{OriginTabId: tab, ChunkLabel: "a1", Autonomous: sent})
			if err != nil {
				t.Fatalf("%s: CreateRunCommand: %v", name, err)
			}
			if !run.Autonomous || !mustRun(t, ctx, ch.OID, run.ID).Autonomous {
				t.Fatalf("%s: the conductor's run is not autonomous", name)
			}
		}
	})

	t.Run("a run from a worker below the conductor takes the same shape", func(t *testing.T) {
		oid, tab := crConductor(t, ctx)
		worker := crWorker(t, ctx, crWorker(t, ctx, tab))
		off := &waveobj.ProfileOverride{Autonomous: boolPtr(false)}
		ch, run, err := crCreate(t, ctx, off, wshrpc.CommandCreateRunData{OriginTabId: worker, ChunkLabel: "a1"})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.Mode != jarvis.RunMode_Orchestrator || !got.Autonomous {
			t.Fatalf("run = mode %q, autonomous %v; want an autonomous orchestrator run", got.Mode, got.Autonomous)
		}
		if got.EffortRef == nil || effortstore.BareOID(got.EffortRef.EffortOID) != oid || got.EffortRef.ChunkLabel != "a1" {
			t.Fatalf("effortref = %+v, want %s / a1", got.EffortRef, oid)
		}
		// two levels below the conductor, the stamp is still the conductor's initiative
		if got.ConductorEffort != oid {
			t.Fatalf("conductoreffort = %q, want the conductor's initiative %q", got.ConductorEffort, oid)
		}
		ch, _, err = crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: worker, Mode: jarvis.RunMode_Quick, ChunkLabel: "a2"})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-MODE") {
			t.Fatalf("a worker's quick run: err = %v, want EC-CONDUCTOR-MODE", err)
		}
		crNoRuns(t, ctx, ch)
		ch, _, err = crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: worker})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-CHUNK") {
			t.Fatalf("a worker's run with no chunk: err = %v, want EC-CONDUCTOR-CHUNK", err)
		}
		crNoRuns(t, ctx, ch)
	})

	t.Run("a conductor tab that names no initiative needs one sent", func(t *testing.T) {
		oid, _ := crConductor(t, ctx)
		bare := crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true})
		ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: bare, ChunkLabel: "a1"})
		if err == nil || !strings.Contains(err.Error(), "EC-UNKNOWN-EFFORT") {
			t.Fatalf("err = %v, want EC-UNKNOWN-EFFORT", err)
		}
		crNoRuns(t, ctx, ch)
		ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: bare, EffortOID: oid, ChunkLabel: "a1"})
		if err != nil {
			t.Fatalf("with the effort sent: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.Mode != jarvis.RunMode_Orchestrator || !got.Autonomous {
			t.Fatalf("run = mode %q, autonomous %v", got.Mode, got.Autonomous)
		}
		// the tab names no initiative, so the stamp is the sent effort's
		if got.ConductorEffort != oid {
			t.Fatalf("conductoreffort = %q, want the sent effort %q", got.ConductorEffort, oid)
		}
	})
}

// a run from any other origin is shaped as it always was
func TestCreateRunConductorOriginLeavesOthersAlone(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)
	oid := rcEffort(t, "a1")
	ordinary := crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + oid})

	for name, origin := range map[string]string{"an ordinary tab": ordinary, "no tab": "", "a tab that is gone": uuid.NewString()} {
		t.Run(name, func(t *testing.T) {
			ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: origin})
			if err != nil {
				t.Fatalf("CreateRunCommand: %v", err)
			}
			got := mustRun(t, ctx, ch.OID, run.ID)
			if got.Mode != jarvis.RunMode_Quick || got.Autonomous || got.EffortRef != nil {
				t.Fatalf("run = mode %q, autonomous %v, effortref %+v; want a plain quick run", got.Mode, got.Autonomous, got.EffortRef)
			}
		})
	}

	t.Run("an orchestrator run keeps what the profile says", func(t *testing.T) {
		ch, run, err := crCreate(t, ctx, &waveobj.ProfileOverride{Autonomous: boolPtr(false)}, wshrpc.CommandCreateRunData{
			OriginTabId: ordinary, Mode: jarvis.RunMode_Orchestrator,
		})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		if mustRun(t, ctx, ch.OID, run.ID).Autonomous {
			t.Fatal("an ordinary tab's run was made autonomous")
		}
	})

	// a person's own Autonomous run on an initiative is linked to it (effortref) but is not the conductor's: it carries
	// no conductoreffort, so it stays a top-level row in the Agent tree
	t.Run("a person's own autonomous run on an initiative is not stamped", func(t *testing.T) {
		rc := rcEffort(t, "a1") // its own initiative: a run holds its chunk (EC-CHUNK-BUSY)
		own := crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + rc})
		ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{
			OriginTabId: own, Mode: jarvis.RunMode_Orchestrator, EffortOID: rc, ChunkLabel: "a1", Autonomous: boolPtr(true),
		})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if !got.Autonomous || got.EffortRef == nil || effortstore.BareOID(got.EffortRef.EffortOID) != rc || got.EffortRef.ChunkLabel != "a1" {
			t.Fatalf("run = autonomous %v, effortref %+v; want an autonomous run linked to %s / a1", got.Autonomous, got.EffortRef, rc)
		}
		if got.ConductorEffort != "" {
			t.Fatalf("conductoreffort = %q on a person's own run, want it empty", got.ConductorEffort)
		}
	})

	t.Run("a quick run, an effort and no chunk keep their own refusals", func(t *testing.T) {
		ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: ordinary, Mode: jarvis.RunMode_Quick, EffortOID: oid})
		if err == nil || !strings.Contains(err.Error(), "EC-UNKNOWN-CHUNK") {
			t.Fatalf("err = %v, want EC-UNKNOWN-CHUNK", err)
		}
		crNoRuns(t, ctx, ch)
	})
}

// crBranchInit is an initiative whose conductor was handed off on the branch landing: a project repo, the initiative's
// tree in it as the hand-off makes it, and the record that names them. syncInitiative is stubbed (its git is
// orchestrate's own): syncs holds each tree it was asked to merge the base into, and afterSync, when set, runs inside
// the merge, as a commit the merge made would.
type crBranchInit struct {
	oid, tab, dir, tree, branch, head string
	git                               func(args ...string) string
	syncs                             []orchestrate.InitiativeTree
	afterSync                         func()
}

func crBranchInitiative(t *testing.T, ctx context.Context) *crBranchInit {
	t.Helper()
	dir, git := newLandingRepo(t)
	swap(t, &conductorProjectPath, func(p string) string {
		if p == "proj" {
			return dir
		}
		return ""
	})
	oid, tab := crConductor(t, ctx)
	b := &crBranchInit{oid: oid, tab: tab, dir: dir, git: git, head: git("rev-parse", "HEAD")}
	key := orchestrate.InitiativeKey(oid)
	b.branch = "wave/" + key
	tree, err := orchestrate.CreateRunWorktree(ctx, dir, key, b.head)
	if err != nil {
		t.Fatal(err)
	}
	b.tree = tree
	setEffort(t, oid, func(e *waveobj.Effort) {
		e.Project = "proj"
		e.Conductor = &waveobj.EffortConductor{
			Tab: tab, HandoffTs: 5, Landing: "branch", Branch: b.branch, Worktree: tree, BaseBranch: "main", BaseCommit: b.head,
		}
	})
	swap(t, &syncInitiative, func(_ context.Context, tr orchestrate.InitiativeTree) ([]string, string) {
		b.syncs = append(b.syncs, tr)
		if b.afterSync != nil {
			b.afterSync()
		}
		return nil, ""
	})
	return b
}

// start is a run of chunk a1 (unless data names another) from the conductor's tab, in a channel on the project.
func (b *crBranchInit) start(t *testing.T, ctx context.Context, override *waveobj.ProfileOverride, data wshrpc.CommandCreateRunData) (*waveobj.Channel, *waveobj.Run, error) {
	t.Helper()
	data.OriginTabId = b.tab
	if data.ChunkLabel == "" {
		data.ChunkLabel = "a1"
	}
	return crCreateAt(t, ctx, b.dir, override, data)
}

// a run a conductor on the branch landing starts is in the initiative's tree, with the base merged into it first, and
// lands on the branch; the main landing is left as it was
func TestCreateRunConductorBranch(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)
	checkout := &waveobj.ProfileOverride{Landing: strPtr(jarvis.Landing_Checkout)}

	t.Run("the run starts in the initiative's tree, off what the merge made", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		var merged string
		b.afterSync = func() {
			gitIn(t, b.tree, "commit", "--allow-empty", "-m", "Merge main into the initiative branch")
			merged = gitIn(t, b.tree, "rev-parse", "HEAD")
		}
		ch, run, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		want := orchestrate.InitiativeTree{
			Project: b.dir, Key: orchestrate.InitiativeKey(b.oid), Tree: b.tree,
			BaseBranch: "main", BaseCommit: b.head, Title: "follow-ups",
		}
		if len(b.syncs) != 1 || b.syncs[0] != want {
			t.Fatalf("the base was merged into %+v, want once into %+v", b.syncs, want)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.BaseBranch != b.branch {
			t.Errorf("BaseBranch = %q, want the initiative's branch %q: the run lands back into it", got.BaseBranch, b.branch)
		}
		if merged == "" || got.BaseCommit != merged {
			t.Errorf("BaseCommit = %q, want the commit the merge made, %q: the run branches off the merged tree", got.BaseCommit, merged)
		}
		if got.LandPath == "" {
			t.Error("the run has no landing tree: it does not land on a branch")
		}
		if c := conductorOf(t, b.oid); c.SyncedTs <= 0 {
			t.Errorf("SyncedTs = %d, want the time of the merge", c.SyncedTs)
		}
	})

	t.Run("a run a worker of the conductor starts is in the initiative's tree too, and lands on the branch", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		worker := crWorker(t, ctx, b.tab)
		ch, run, err := crCreateAt(t, ctx, b.dir, checkout, wshrpc.CommandCreateRunData{OriginTabId: worker, ChunkLabel: "a1"})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		if len(b.syncs) != 1 || b.syncs[0].Tree != b.tree {
			t.Fatalf("the base was merged into %+v, want once into %s", b.syncs, b.tree)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.BaseBranch != b.branch || got.LandPath == "" {
			t.Fatalf("run = base %q, landing tree %q; want the initiative's branch %q and a tree of its own: on the checkout the Merge never sees it", got.BaseBranch, got.LandPath, b.branch)
		}
	})

	t.Run("an empty landing becomes the branch over a profile that lands on the checkout", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		ch, run, err := b.start(t, ctx, checkout, wshrpc.CommandCreateRunData{})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		if got := mustRun(t, ctx, ch.OID, run.ID); got.LandPath == "" {
			t.Fatal("the run lands on the checkout: with no Land record on the branch, the Merge would find no landed run")
		}
	})

	t.Run("an explicit branch landing is accepted and an explicit checkout one is refused", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		ch, run, err := b.start(t, ctx, checkout, wshrpc.CommandCreateRunData{Landing: jarvis.Landing_Branch})
		if err != nil {
			t.Fatalf("--landing branch: %v", err)
		}
		if mustRun(t, ctx, ch.OID, run.ID).LandPath == "" {
			t.Error("--landing branch left the run with no landing tree")
		}
		b = crBranchInitiative(t, ctx)
		ch, _, err = b.start(t, ctx, nil, wshrpc.CommandCreateRunData{Landing: jarvis.Landing_Checkout})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), b.branch) {
			t.Fatalf("--landing checkout: err = %v, want EC-CONDUCTOR-LANDING naming %s", err, b.branch)
		}
		crNoRuns(t, ctx, ch)
		if len(b.syncs) != 0 {
			t.Errorf("a refused start merged %d times", len(b.syncs))
		}
	})

	t.Run("the main landing is untouched", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		setEffort(t, b.oid, func(e *waveobj.Effort) {
			e.Conductor.Landing, e.Conductor.Branch, e.Conductor.Worktree = "main", "", ""
		})
		ch, run, err := b.start(t, ctx, checkout, wshrpc.CommandCreateRunData{})
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		got := mustRun(t, ctx, ch.OID, run.ID)
		if got.ProjectPath != b.dir || got.BaseBranch != "main" || got.LandPath != "" {
			t.Errorf("run = project %q, base %q, landing tree %q; want the checkout, main and no tree", got.ProjectPath, got.BaseBranch, got.LandPath)
		}
		if len(b.syncs) != 0 {
			t.Errorf("the main landing merged %d times", len(b.syncs))
		}
	})

	t.Run("a conflict refuses the run, naming the files, the tree and what to do", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		swap(t, &syncInitiative, func(context.Context, orchestrate.InitiativeTree) ([]string, string) {
			return []string{"a.txt", "dir/b.txt"}, ""
		})
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err == nil {
			t.Fatal("want a refusal")
		}
		for _, w := range []string{"EC-CONDUCTOR-SYNC", "merging main into " + b.branch + " conflicts in a.txt, dir/b.txt", b.tree, "git merge main", "park the chunk"} {
			if !strings.Contains(err.Error(), w) {
				t.Errorf("refusal %q does not name %q", err, w)
			}
		}
		crNoRuns(t, ctx, ch)
		if c := conductorOf(t, b.oid); c.SyncedTs != 0 {
			t.Errorf("SyncedTs = %d after a merge that did not happen", c.SyncedTs)
		}
	})

	t.Run("a reason refuses the run as it is worded", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		swap(t, &syncInitiative, func(context.Context, orchestrate.InitiativeTree) ([]string, string) {
			return nil, "a run is landing in proj; start it again once it has"
		})
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-SYNC: a run is landing in proj; start it again once it has") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-SYNC with the reason", err)
		}
		crNoRuns(t, ctx, ch)
		if c := conductorOf(t, b.oid); c.SyncedTs != 0 {
			t.Errorf("SyncedTs = %d after a merge that did not happen", c.SyncedTs)
		}
	})

	t.Run("an initiative tree that is gone refuses the run before any merge", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		gone := filepath.Join(t.TempDir(), "init-gone")
		setEffort(t, b.oid, func(e *waveobj.Effort) { e.Conductor.Worktree = gone })
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-SYNC") || !strings.Contains(err.Error(), gone) || !strings.Contains(err.Error(), "is gone") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-SYNC saying %s is gone", err, gone)
		}
		crNoRuns(t, ctx, ch)
		if len(b.syncs) != 0 {
			t.Errorf("merged %d times into a tree that is gone", len(b.syncs))
		}
	})
}

// a start the brakes, the chunk or a busy chunk refuse merges nothing: the base is merged in only for a run that goes on
func TestCreateRunConductorBranchRefusedStartMergesNothing(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)
	now := time.Now()
	swap(t, &brakeNow, func() time.Time { return now })

	t.Run("braked", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		setEffort(t, b.oid, func(e *waveobj.Effort) { e.Conductor.PausedTs = now.UnixMilli() })
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-PAUSED") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-PAUSED", err)
		}
		crNoRuns(t, ctx, ch)
		if len(b.syncs) != 0 {
			t.Errorf("a braked start merged %d times", len(b.syncs))
		}
	})

	t.Run("a chunk the initiative does not have", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{ChunkLabel: "no-such-chunk"})
		if err == nil || !strings.Contains(err.Error(), "EC-UNKNOWN-CHUNK") {
			t.Fatalf("err = %v, want EC-UNKNOWN-CHUNK", err)
		}
		crNoRuns(t, ctx, ch)
		if len(b.syncs) != 0 {
			t.Errorf("a start on an unknown chunk merged %d times", len(b.syncs))
		}
	})

	t.Run("a chunk another run is working", func(t *testing.T) {
		b := crBranchInitiative(t, ctx)
		if _, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{}); err != nil {
			t.Fatalf("the first run: %v", err)
		}
		if len(b.syncs) != 1 {
			t.Fatalf("the first run merged %d times, want once", len(b.syncs))
		}
		ch, _, err := b.start(t, ctx, nil, wshrpc.CommandCreateRunData{})
		if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") {
			t.Fatalf("err = %v, want EC-CHUNK-BUSY", err)
		}
		crNoRuns(t, ctx, ch)
		if len(b.syncs) != 1 {
			t.Errorf("a start on a busy chunk merged again (%d merges)", len(b.syncs))
		}
	})
}

// crWorker is a worker tab under parent: its agent:parenttab names the tab that started it.
func crWorker(t *testing.T, ctx context.Context, parent string) string {
	t.Helper()
	return crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: parent})
}

// the brakes refuse a run started from the conductor's tab or from a worker below it, before anything persists; an
// origin outside the conductor's tree and a conductor that is let go are not braked
func TestCreateRunConductorBraked(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)
	now := time.Now()
	swap(t, &brakeNow, func() time.Time { return now })

	cases := []struct {
		name  string
		brake func(c *waveobj.EffortConductor)
		want  string
	}{
		{"paused", func(c *waveobj.EffortConductor) { c.PausedTs = now.UnixMilli() }, "EC-CONDUCTOR-PAUSED"},
		{"at the check-in", func(c *waveobj.EffortConductor) { c.CheckIn = true }, "EC-CONDUCTOR-CHECKIN"},
		{"stopped", func(c *waveobj.EffortConductor) { c.Stopped = true }, "EC-CONDUCTOR-STOPPED"},
		{"before the usage limit resets", func(c *waveobj.EffortConductor) { c.UsageUntil = now.Add(time.Hour).UnixMilli() }, "EC-CONDUCTOR-USAGE"},
	}
	for _, tc := range cases {
		for _, origin := range []string{"the conductor", "a worker two levels down"} {
			t.Run(tc.name+", from "+origin, func(t *testing.T) {
				oid, cond := crConductor(t, ctx)
				from := cond
				if origin != "the conductor" {
					from = crWorker(t, ctx, crWorker(t, ctx, cond))
				}
				c := &waveobj.EffortConductor{Tab: cond, HandoffTs: 5}
				tc.brake(c)
				setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor = c })

				ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: from, Mode: jarvis.RunMode_Orchestrator, EffortOID: oid, ChunkLabel: "a1"})
				if err == nil || !strings.Contains(err.Error(), tc.want) {
					t.Fatalf("err = %v, want %s", err, tc.want)
				}
				crNoRuns(t, ctx, ch)
			})
		}
	}

	t.Run("a run goes through after Resume and after the usage reset", func(t *testing.T) {
		oid, cond := crConductor(t, ctx)
		c := &waveobj.EffortConductor{Tab: cond, HandoffTs: 5, PausedTs: now.UnixMilli(), UsageUntil: now.Add(time.Hour).UnixMilli()}
		setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor = c })
		worker := crWorker(t, ctx, cond)

		setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor.PausedTs = 0 })
		if ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: worker, ChunkLabel: "a1", EffortOID: oid}); err == nil ||
			!strings.Contains(err.Error(), "EC-CONDUCTOR-USAGE") {
			t.Fatalf("after Resume but before the reset: err = %v, want EC-CONDUCTOR-USAGE", err)
		} else {
			crNoRuns(t, ctx, ch)
		}

		now = now.Add(2 * time.Hour) // the limit resets
		for _, from := range []string{cond, worker} {
			ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: from, ChunkLabel: "a2", EffortOID: oid})
			if err != nil {
				t.Fatalf("from %s, after the reset: %v", from, err)
			}
			if got := mustRun(t, ctx, ch.OID, run.ID); got.EffortRef == nil || got.EffortRef.ChunkLabel != "a2" {
				t.Fatalf("run = %+v, want one on chunk a2", got)
			}
			// a run on the chunk holds it (EC-CHUNK-BUSY): finish it so the next origin can start on it too
			if err := wstore.UpdateRun(ctx, ch.OID, run.ID, func(r *waveobj.Run) error { r.Status = jarvis.RunStatus_Done; return nil }); err != nil {
				t.Fatal(err)
			}
		}
	})

	t.Run("a conductor that is not braked, in its kickoff, or finished lets a run through", func(t *testing.T) {
		for name, c := range map[string]*waveobj.EffortConductor{
			"in its kickoff": {PausedTs: now.UnixMilli()},
			"finished":       {HandoffTs: 5, Finished: true, PausedTs: now.UnixMilli()},
			"driving":        {HandoffTs: 5},
		} {
			oid, cond := crConductor(t, ctx)
			c.Tab = cond
			setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor = c })
			if _, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: cond, ChunkLabel: "a1"}); err != nil {
				t.Errorf("%s: %v", name, err)
			}
		}
	})

	t.Run("a run from a tab outside the conductor's tree is not braked", func(t *testing.T) {
		for _, name := range []string{"an ordinary tab on the initiative", "a worker of that tab", "no origin"} {
			// a run holds its chunk, so each origin gets an initiative of its own
			oid, cond := crConductor(t, ctx)
			setEffort(t, oid, func(e *waveobj.Effort) {
				e.Conductor = &waveobj.EffortConductor{Tab: cond, HandoffTs: 5, PausedTs: now.UnixMilli()}
			})
			origin := ""
			switch name {
			case "an ordinary tab on the initiative":
				origin = crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + oid})
			case "a worker of that tab":
				origin = crWorker(t, ctx, crTab(t, ctx, waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + oid}))
			}
			if _, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: origin, Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: "a1"}); err != nil {
				t.Errorf("%s: %v", name, err)
			}
		}
	})
}

// crBusyCase is a chunk with a first run on it, started from one origin and left in the given status.
type crBusyCase struct {
	oid, tab, mode, firstId string
	first                   *waveobj.Channel
}

func crFirstRun(t *testing.T, ctx context.Context, conductor bool, status string) crBusyCase {
	t.Helper()
	c := crBusyCase{oid: rcEffort(t, "busy", "other"), mode: jarvis.RunMode_Quick}
	if conductor {
		c.tab, c.mode = crConductorTab(t, ctx, c.oid), ""
	}
	ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{OriginTabId: c.tab, Mode: c.mode, EffortOID: c.oid, ChunkLabel: "busy"})
	if err != nil {
		t.Fatalf("the first run: %v", err)
	}
	c.first, c.firstId = ch, run.ID
	if err := wstore.UpdateRun(ctx, ch.OID, run.ID, func(r *waveobj.Run) error { r.Status = status; return nil }); err != nil {
		t.Fatal(err)
	}
	return c
}

func (c crBusyCase) second(t *testing.T, ctx context.Context, data wshrpc.CommandCreateRunData) (*waveobj.Channel, error) {
	t.Helper()
	data.OriginTabId, data.Mode = c.tab, c.mode
	if data.Mode == "" && len(data.Chunks) > 0 {
		data.Mode = jarvis.RunMode_Quick
	}
	ch, _, err := crCreate(t, ctx, nil, data)
	return ch, err
}

// a chunk a run is working takes no second run, from a conductor or anyone else; a held run does not count
func TestCreateRunChunkBusy(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)

	for _, conductor := range []bool{false, true} {
		who := map[bool]string{false: "an ordinary caller", true: "a conductor"}[conductor]
		for status, busy := range map[string]bool{
			jarvis.RunStatus_Planning: true, jarvis.RunStatus_AwaitingReview: true, jarvis.RunStatus_Executing: true,
			jarvis.RunStatus_Blocked: false, jarvis.RunStatus_Paused: false, jarvis.RunStatus_Done: false, jarvis.RunStatus_Cancelled: false,
		} {
			t.Run(who+" with a "+status+" run", func(t *testing.T) {
				c := crFirstRun(t, ctx, conductor, status)
				same := wshrpc.CommandCreateRunData{EffortOID: c.oid, ChunkLabel: "busy"}
				ch, err := c.second(t, ctx, same)
				if !busy {
					if err != nil {
						t.Fatalf("a retry on the chunk of a %s run: %v", status, err)
					}
					return
				}
				if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") ||
					!strings.Contains(err.Error(), c.firstId) || !strings.Contains(err.Error(), "wsh runs cancel "+c.firstId+" --yes") {
					t.Fatalf("err = %v, want EC-CHUNK-BUSY naming run %s and wsh runs cancel", err, c.firstId)
				}
				crNoRuns(t, ctx, ch)
			})
		}
	}

	t.Run("the same chunk by number is refused, another chunk is free", func(t *testing.T) {
		c := crFirstRun(t, ctx, false, jarvis.RunStatus_Executing)
		ch, err := c.second(t, ctx, wshrpc.CommandCreateRunData{EffortOID: c.oid, ChunkLabel: "1"})
		if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") {
			t.Fatalf("err = %v, want EC-CHUNK-BUSY", err)
		}
		crNoRuns(t, ctx, ch)
		if _, err := c.second(t, ctx, wshrpc.CommandCreateRunData{EffortOID: c.oid, ChunkLabel: "other"}); err != nil {
			t.Fatalf("a different chunk: %v", err)
		}
	})

	t.Run("the same chunk in a To review tick is refused with the whole tick", func(t *testing.T) {
		c := crFirstRun(t, ctx, false, jarvis.RunStatus_Executing)
		ch, err := c.second(t, ctx, wshrpc.CommandCreateRunData{Chunks: []waveobj.RunEffortRef{
			{EffortOID: c.oid, ChunkLabel: "other"}, {EffortOID: c.oid, ChunkLabel: "busy"},
		}})
		if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") || !strings.Contains(err.Error(), c.firstId) {
			t.Fatalf("err = %v, want EC-CHUNK-BUSY naming run %s", err, c.firstId)
		}
		crNoRuns(t, ctx, ch)
	})
}

// busyChunkToReview starts a To review run on the labels of one initiative (a deferred start holds them), leaves it in
// status, and returns its id. The run's EffortRef names the first label; every other label is held only through its
// WorkRefs, which the test asserts so a case never passes by the EffortRef.
func busyChunkToReview(t *testing.T, ctx context.Context, oid, status string, labels ...string) string {
	t.Helper()
	var refs []waveobj.RunEffortRef
	for _, l := range labels {
		refs = append(refs, waveobj.RunEffortRef{EffortOID: oid, ChunkLabel: l})
	}
	ch, run, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, Chunks: refs})
	if err != nil {
		t.Fatalf("the To review run: %v", err)
	}
	got := mustRun(t, ctx, ch.OID, run.ID)
	if got.EffortRef == nil || got.EffortRef.ChunkLabel != labels[0] {
		t.Fatalf("effortref = %+v, want the first chunk %q", got.EffortRef, labels[0])
	}
	for _, l := range labels {
		if !rcHolds(rcChunk(t, oid, l), run.ID) {
			t.Fatalf("the run does not hold chunk %q through a workref", l)
		}
	}
	if err := wstore.UpdateRun(ctx, ch.OID, run.ID, func(r *waveobj.Run) error { r.Status = status; return nil }); err != nil {
		t.Fatal(err)
	}
	return run.ID
}

// a chunk a To review run holds only through its work refs is as busy as the chunk its EffortRef names
func TestCreateRunBusyChunkThroughWorkRefs(t *testing.T) {
	ctx := context.Background()
	stubRunServer(t, "pi", nil)

	for status, busy := range map[string]bool{
		jarvis.RunStatus_Planning: true, jarvis.RunStatus_AwaitingReview: true, jarvis.RunStatus_Executing: true,
		jarvis.RunStatus_Blocked: false, jarvis.RunStatus_Paused: false, jarvis.RunStatus_Done: false, jarvis.RunStatus_Cancelled: false,
	} {
		t.Run("a "+status+" run on several chunks", func(t *testing.T) {
			oid := rcEffort(t, "b1", "b2", "b3")
			id := busyChunkToReview(t, ctx, oid, status, "b1", "b2")
			// b2 is the chunk the run is on only through its workref; b1 is the one its EffortRef names
			for _, label := range []string{"b2", "b1"} {
				ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: label})
				if !busy {
					if err != nil {
						t.Fatalf("a run on chunk %s of a %s run: %v", label, status, err)
					}
					continue
				}
				if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") ||
					!strings.Contains(err.Error(), id) || !strings.Contains(err.Error(), "wsh runs cancel "+id+" --yes") ||
					!strings.Contains(err.Error(), `"`+label+`"`) {
					t.Fatalf("chunk %s: err = %v, want EC-CHUNK-BUSY naming run %s, chunk %q and wsh runs cancel", label, err, id, label)
				}
				crNoRuns(t, ctx, ch)
			}
			// a chunk the run does not hold is free whatever its status
			if _, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: "b3"}); err != nil {
				t.Fatalf("a chunk the run does not hold: %v", err)
			}
		})
	}

	t.Run("a To review tick that holds such a chunk is refused whole", func(t *testing.T) {
		oid := rcEffort(t, "b1", "b2", "b3")
		id := busyChunkToReview(t, ctx, oid, jarvis.RunStatus_Executing, "b1", "b2")
		ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, Chunks: []waveobj.RunEffortRef{
			{EffortOID: oid, ChunkLabel: "b3"}, {EffortOID: oid, ChunkLabel: "b2"},
		}})
		if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") || !strings.Contains(err.Error(), id) {
			t.Fatalf("err = %v, want EC-CHUNK-BUSY naming run %s", err, id)
		}
		crNoRuns(t, ctx, ch)
	})

	t.Run("the chunk by number is refused too", func(t *testing.T) {
		oid := rcEffort(t, "b1", "b2")
		id := busyChunkToReview(t, ctx, oid, jarvis.RunStatus_Executing, "b1", "b2")
		ch, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: "2"})
		if err == nil || !strings.Contains(err.Error(), "EC-CHUNK-BUSY") || !strings.Contains(err.Error(), id) {
			t.Fatalf("err = %v, want EC-CHUNK-BUSY naming run %s", err, id)
		}
		crNoRuns(t, ctx, ch)
	})

	t.Run("a ref to a run that is gone does not make the chunk busy", func(t *testing.T) {
		oid := rcEffort(t, "b1")
		err := effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
			e.Chunks[0].WorkRefs = append(e.Chunks[0].WorkRefs, waveobj.ChunkWorkRef{Kind: "run", ORef: "run:" + uuid.NewString()})
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: "b1"}); err != nil {
			t.Fatalf("a ref to a run that is gone: %v", err)
		}
	})

	t.Run("an agent's ref is not a run", func(t *testing.T) {
		oid := rcEffort(t, "b1")
		err := effortstore.Update(ctx, oid, func(e *waveobj.Effort) error {
			e.Chunks[0].WorkRefs = append(e.Chunks[0].WorkRefs, waveobj.ChunkWorkRef{Kind: "agent", ORef: "agent:" + uuid.NewString()})
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err := crCreate(t, ctx, nil, wshrpc.CommandCreateRunData{Mode: jarvis.RunMode_Quick, EffortOID: oid, ChunkLabel: "b1"}); err != nil {
			t.Fatalf("a chunk a plain agent holds: %v", err)
		}
	})
}
