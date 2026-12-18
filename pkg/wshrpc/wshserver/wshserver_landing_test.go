// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/harness"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// newLandingRepo is a git project with one commit on main.
func newLandingRepo(t *testing.T) (string, func(args ...string) string) {
	t.Helper()
	// resolved: on macOS the temp dir is under /var, a link to /private/var, and git prints the resolved path
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	useTestWorktreeRoot(t)
	execGit := func(args ...string) string {
		t.Helper()
		out, err := exec.Command("git", append([]string{"-C", dir}, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	execGit("init", "-b", "main")
	execGit("config", "user.email", "t@test")
	execGit("config", "user.name", "t")
	if err := os.WriteFile(filepath.Join(dir, "base.txt"), []byte("base\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	execGit("add", ".")
	execGit("commit", "-m", "base")
	return dir, execGit
}

// a lead's bare `wsh jarvis complete` records the landing branch's tip, not the checkout's head, which is
// the human's work
func TestLeadCompletingABranchRunRecordsTheLandingTip(t *testing.T) {
	f := newLeadCompleteFixture(t)
	ctx := context.Background()
	tree, err := orchestrate.CreateRunWorktree(ctx, f.projectDir, f.owner.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tree, "landed.txt"), []byte("lane\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	f.git(t, "-C", tree, "add", "landed.txt")
	f.git(t, "-C", tree, "commit", "-m", "run t-1: landed")
	if err := wstore.UpdateRun(ctx, f.channelId, f.owner.ID, func(r *waveobj.Run) error {
		r.LandPath = tree
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	run := f.complete(t, f.owner.ID)
	if tip := f.git(t, "rev-parse", "wave/"+f.owner.ID); run.EndCommit != tip {
		t.Fatalf("EndCommit = %q, want the landing tip %s", run.EndCommit, tip)
	}
}

// writeProjectSetup checks body in as dir's .arc/setup.
func writeProjectSetup(t *testing.T, dir, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(dir, ".arc"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".arc", "setup"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestDagSubmitRunsSetupInTheLandingTree(t *testing.T) {
	ctx := context.Background()
	// newRun returns the run's project, a submit of the plan whose Setup is setup (no Setup line when empty) in
	// the given context, and a read of the dag that submit stored
	newRun := func(t *testing.T, landPath, setup string) (string, func(context.Context) error, func() *waveobj.TaskGroup) {
		t.Helper()
		ch, err := wstore.CreateChannel(ctx, "landing-setup", t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		run := jarvis.NewRun("g", "ws", ch.ProjectPath, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
		run.Status = jarvis.RunStatus_Planning
		run.LandPath = landPath
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatal(err)
		}
		// a branch-landed submit commits its plan in the landing tree, so the plan is written there
		planDir := t.TempDir()
		if landPath != "" {
			planDir = landPath
		}
		plan := filepath.Join(planDir, "plan.md")
		body := "### Task 1: input\n"
		if setup != "" {
			body = "**Setup:** `" + setup + "`\n\n" + body
		}
		if err := os.WriteFile(plan, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		do := func(c context.Context) error {
			_, err := (&WshServer{}).DagSubmitCommand(c, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan})
			return err
		}
		dag := func() *waveobj.TaskGroup {
			t.Helper()
			stored, err := wstore.GetRun(ctx, ch.OID, run.ID)
			if err != nil {
				t.Fatal(err)
			}
			g, err := wstore.GetDag(ctx, stored.DagORef)
			if err != nil {
				t.Fatal(err)
			}
			return g
		}
		return ch.ProjectPath, do, dag
	}
	submit := func(t *testing.T, landPath, setup string) (string, error) {
		t.Helper()
		project, do, _ := newRun(t, landPath, setup)
		return project, do(ctx)
	}
	// c84aa179: a plan with no Setup line left the landing tree without node_modules
	t.Run("a plan with no Setup line runs the project's default", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		writeProjectSetup(t, tree, "echo ok > default.txt")
		_, do, dag := newRun(t, tree, "")
		if err := do(ctx); err != nil {
			t.Fatalf("submit: %v", err)
		}
		if _, err := os.Stat(filepath.Join(tree, "default.txt")); err != nil {
			t.Fatalf("the default Setup did not run in the landing tree: %v", err)
		}
		// and the dag carries it, so worker, bisect, base-check and final trees run it too
		if g := dag(); g.Setup != "echo ok > default.txt" {
			t.Fatalf("dag Setup = %q, want the project default", g.Setup)
		}
	})

	t.Run("the plan's Setup line wins over the project default", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		writeProjectSetup(t, tree, "echo ok > default.txt")
		_, do, dag := newRun(t, tree, "echo ok > plan.txt")
		if err := do(ctx); err != nil {
			t.Fatalf("submit: %v", err)
		}
		if _, err := os.Stat(filepath.Join(tree, "plan.txt")); err != nil {
			t.Fatalf("the plan's Setup did not run: %v", err)
		}
		if _, err := os.Stat(filepath.Join(tree, "default.txt")); err == nil {
			t.Fatal("the project default ran although the plan names a Setup")
		}
		if g := dag(); g.Setup != "echo ok > plan.txt" {
			t.Fatalf("dag Setup = %q, want the plan's", g.Setup)
		}
	})

	t.Run("a malformed default fails the submit", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		writeProjectSetup(t, tree, "a\nb\n")
		_, do, _ := newRun(t, tree, "")
		if err := do(ctx); err == nil || !strings.Contains(err.Error(), "must hold one command") {
			t.Fatalf("submit err = %v, want the one-command refusal", err)
		}
	})

	// a lead's `dag submit` carries a short RPC deadline; a Setup such as a fresh install outlives it
	t.Run("setup is not bound by the submit's deadline", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		_, do, _ := newRun(t, tree, "echo > started && until [ -f release ]; do sleep 0.05; done && echo ok > prepared.txt")
		// the deadline passes while setup runs, not on a timer: the work before setup is still bound by it,
		// and on a loaded machine a fixed 500ms expired there (loading run: context deadline exceeded)
		short, cancel := context.WithCancel(ctx)
		defer cancel()
		submitted := make(chan struct{})
		go func() {
			for {
				select {
				case <-submitted:
					return
				case <-time.After(20 * time.Millisecond):
				}
				if _, err := os.Stat(filepath.Join(tree, "started")); err == nil {
					break
				}
			}
			cancel()
			if err := os.WriteFile(filepath.Join(tree, "release"), nil, 0o644); err != nil {
				t.Errorf("releasing setup: %v", err)
			}
		}()
		err := do(short)
		close(submitted)
		if err != nil {
			t.Fatalf("submit: %v", err)
		}
		if short.Err() == nil {
			t.Fatal("the submit returned before its context ended, so setup never outlived it")
		}
		if _, err := os.Stat(filepath.Join(tree, "prepared.txt")); err != nil {
			t.Fatalf("setup did not finish: %v", err)
		}
	})

	// a resubmit after a client timeout finds the dag stored and merges possibly running in the tree
	t.Run("a resubmit does not run setup again", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		_, do, _ := newRun(t, tree, "echo run >> setup.log")
		if err := do(ctx); err != nil {
			t.Fatal(err)
		}
		_ = do(ctx)
		out, err := os.ReadFile(filepath.Join(tree, "setup.log"))
		if err != nil {
			t.Fatal(err)
		}
		if n := strings.Count(string(out), "run"); n != 1 {
			t.Fatalf("setup ran %d times, want once", n)
		}
	})

	t.Run("setup prepares the landing tree, not the checkout", func(t *testing.T) {
		tree, _ := newLandingRepo(t)
		project, err := submit(t, tree, "echo ok > prepared.txt")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(tree, "prepared.txt")); err != nil {
			t.Fatalf("setup did not run in the landing tree: %v", err)
		}
		if _, err := os.Stat(filepath.Join(project, "prepared.txt")); err == nil {
			t.Fatal("setup ran in the project checkout")
		}
	})

	t.Run("a failing setup refuses the submit", func(t *testing.T) {
		if _, err := submit(t, t.TempDir(), "exit 3"); err == nil || !strings.Contains(err.Error(), "setup") {
			t.Fatalf("error %v should refuse the submit over setup", err)
		}
	})

	t.Run("a run landing in the checkout runs no setup at submit", func(t *testing.T) {
		project, err := submit(t, "", "echo ok > prepared.txt")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(project, "prepared.txt")); err == nil {
			t.Fatal("setup ran at submit for a run with no landing tree")
		}
	})
}

// a branch-landed submit commits the spec and plan on the run's branch before any lane is cut, and keeps
// their repo-relative paths; a retried submit with the same docs commits nothing and still succeeds
// a plan started from + Run or `wsh runs start --plan` passes no --spec: the plan's own **Spec:** line names it
func TestDagSubmitTakesTheSpecFromThePlansSpecLine(t *testing.T) {
	ctx := context.Background()
	projectDir, execGit := newLandingRepo(t)
	ch, err := wstore.CreateChannel(ctx, "landing-plan-spec", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	newRun := func() waveobj.Run {
		run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
		run.Status = jarvis.RunStatus_Planning
		tree, err := orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, "")
		if err != nil {
			t.Fatal(err)
		}
		run.LandPath = tree
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatal(err)
		}
		return run
	}
	write := func(path, text string) {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(projectDir, "docs", "specs", "coupons.md"), "# spec\n")
	plan := filepath.Join(projectDir, "docs", "plans", "coupons.md")
	write(plan, "# Coupons\n\n**Spec:** `docs/specs/coupons.md` — read it first.\n\n### Task 1: input\n")

	run := newRun()
	g, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan})
	if err != nil {
		t.Fatal(err)
	}
	if g.SpecPath != "docs/specs/coupons.md" {
		t.Fatalf("specpath %q; want the plan's Spec line, repo-relative", g.SpecPath)
	}
	if got := execGit("show", "wave/"+run.ID+":docs/specs/coupons.md"); got != "# spec" {
		t.Fatalf("the branch holds spec %q", got)
	}

	// a Spec line naming no file is prose: the plan still runs, without a spec
	write(plan, "# Coupons\n\n**Spec:** `docs/specs/missing.md`\n\n### Task 1: input\n")
	run = newRun()
	g, err = (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan})
	if err != nil {
		t.Fatalf("a Spec line naming a missing file must not refuse the plan: %v", err)
	}
	if g.SpecPath != "" {
		t.Fatalf("specpath %q for a spec that does not exist", g.SpecPath)
	}
}

// fork 09d6aef7c (backend F1): a replaceable dag whose review rounds are spent refuses a revised plan, and must
// refuse it before the revision is committed onto the run's branch, or accepting the old proposal would cut its
// tasks from a branch holding the refused, unreviewed plan
func TestDagSubmitPastTheLastReviewRoundCommitsNothing(t *testing.T) {
	ctx := context.Background()
	for _, c := range []struct {
		name       string
		autonomous bool
		spec       bool
	}{
		{name: "an asking run with no spec"},
		{name: "an autonomous run", autonomous: true},
		{name: "an asking run whose plan answers to a spec", spec: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			projectDir, execGit := newLandingRepo(t)
			ch, err := wstore.CreateChannel(ctx, "landing-spent-rounds", projectDir)
			if err != nil {
				t.Fatal(err)
			}
			run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
			run.Status = jarvis.RunStatus_Planning
			run.Autonomous = c.autonomous
			tree, err := orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, "")
			if err != nil {
				t.Fatal(err)
			}
			run.LandPath = tree
			if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
				t.Fatal(err)
			}
			plan := filepath.Join(tree, "docs", "plans", "coupons.md")
			write := func(path, text string) {
				t.Helper()
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			spec := ""
			if c.spec {
				spec = filepath.Join(projectDir, "docs", "specs", "coupons.md")
				write(spec, "# spec\n")
			}
			// past the fast track, whose light rounds do not count toward the limit
			write(plan, planOfTasks(jarvis.FastTrackMaxTasks+1))
			submit := func() error {
				_, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan, SpecPath: spec})
				return err
			}
			if err := submit(); err != nil {
				t.Fatal(err)
			}
			stored, err := wstore.GetRun(ctx, ch.OID, run.ID)
			if err != nil {
				t.Fatal(err)
			}
			if err := wstore.UpdateDag(ctx, stored.DagORef, func(g *waveobj.TaskGroup) error {
				g.PlanReview = &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Failed, Round: orchestrate.MaxPlanReviewRounds}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			branch := "wave/" + run.ID
			tip := execGit("rev-parse", branch)

			write(plan, planOfTasks(jarvis.FastTrackMaxTasks+2))
			if err := submit(); err == nil || !strings.Contains(err.Error(), "the most it gets") {
				t.Fatalf("resubmit err = %v, want the round limit", err)
			}
			if got := execGit("rev-parse", branch); got != tip {
				t.Fatalf("the refused revision committed on %s: %s -> %s", branch, tip, got)
			}
			if g, err := wstore.GetDag(ctx, stored.DagORef); err != nil || len(g.Tasks) != jarvis.FastTrackMaxTasks+1 {
				t.Fatalf("the refused revision must leave the stored plan alone, got %v, %v", g, err)
			}
		})
	}
}

func TestDagSubmitCommitsTheSpecAndPlanOnTheRunsBranch(t *testing.T) {
	ctx := context.Background()
	projectDir, execGit := newLandingRepo(t)
	ch, err := wstore.CreateChannel(ctx, "landing-snapshot", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
	run.Status = jarvis.RunStatus_Planning
	tree, err := orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	run.LandPath = tree
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatal(err)
	}
	// the spec in the project checkout, the plan in the landing tree where the lead wrote it
	spec := filepath.Join(projectDir, "docs", "specs", "coupons.md")
	plan := filepath.Join(tree, "docs", "plans", "coupons.md")
	for path, text := range map[string]string{spec: "# spec\n", plan: "# Coupons\n\n### Task 1: input\n"} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	submit := func() (*waveobj.TaskGroup, error) {
		return (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan, SpecPath: spec})
	}

	g, err := submit()
	if err != nil {
		t.Fatal(err)
	}
	if g.PlanPath != "docs/plans/coupons.md" || g.SpecPath != "docs/specs/coupons.md" {
		t.Fatalf("planpath %q, specpath %q; want repo-relative", g.PlanPath, g.SpecPath)
	}
	branch := "wave/" + run.ID
	if msg := execGit("log", "-1", "--format=%B", branch); !strings.HasPrefix(msg, "docs: spec and plan for ") || !strings.HasSuffix(msg, "Arc-Run: "+run.ID) {
		t.Fatalf("branch tip message = %q", msg)
	}
	if got := execGit("show", branch+":docs/specs/coupons.md"); got != "# spec" {
		t.Fatalf("the branch holds spec %q", got)
	}
	tip := execGit("rev-parse", branch)
	if _, err := submit(); err != nil {
		t.Fatalf("a retried submit with the same docs must succeed: %v", err)
	}
	if got := execGit("rev-parse", branch); got != tip {
		t.Fatalf("a retried submit moved the branch from %s to %s", tip, got)
	}
}

// newSpecPlanRun is a branch-landed channel on a fresh repository with a spec (relative path specRel, text
// "# spec") and a plan naming it, both untracked in the project checkout the way a human leaves them.
func newSpecPlanRun(t *testing.T, specRel string) (ch *waveobj.Channel, projectDir, spec, plan string, execGit func(args ...string) string) {
	t.Helper()
	ctx := context.Background()
	projectDir, execGit = newLandingRepo(t)
	stubRunServer(t, "pi", nil)
	ch, err := wstore.CreateChannel(ctx, "landing-spec", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	seedProfileMeta(t, ctx, ch.OID, &waveobj.ProfileOverride{Landing: strPtr(jarvis.Landing_Branch)})
	spec = filepath.Join(projectDir, filepath.FromSlash(specRel))
	plan = filepath.Join(projectDir, "docs", "superpowers", "plans", "coupons.md")
	for path, text := range map[string]string{
		spec: "# spec\n",
		plan: "# Coupons\n\n**Spec:** `" + specRel + "`\n\n### Task 1: input\n",
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return ch, projectDir, spec, plan, execGit
}

// the plan's spec is untracked in the checkout. Left there it is a second copy the lead's tree never sees, and
// the land later finds a draft in the checkout that matches nothing the run's branch held. A plan start moves it
// into the landing tree, so the checkout keeps none and the branch holds the version the run implements.
func TestCreateRunMovesThePlansSpecIntoTheLandingTree(t *testing.T) {
	ctx := context.Background()
	const specRel = "docs/superpowers/specs/coupons.md"
	ch, _, spec, plan, execGit := newSpecPlanRun(t, specRel)

	rtn, err := startPlanRun(ctx, ch, plan)
	if err != nil {
		t.Fatalf("CreateRunCommand: %v", err)
	}
	run, err := wstore.GetRun(ctx, ch.OID, rtn.Run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(spec); !os.IsNotExist(err) {
		t.Fatalf("the checkout still holds the spec: %v", err)
	}
	inTree := filepath.Join(run.LandPath, filepath.FromSlash(specRel))
	if got, err := os.ReadFile(inTree); err != nil || string(got) != "# spec\n" {
		t.Fatalf("the landing tree's spec = %q, %v", got, err)
	}
	g, err := wstore.GetDag(ctx, run.DagORef)
	if err != nil {
		t.Fatal(err)
	}
	if g.SpecPath != specRel {
		t.Fatalf("the dag's specpath = %q, want %q", g.SpecPath, specRel)
	}
	if got := execGit("show", "wave/"+run.ID+":"+specRel); got != "# spec" {
		t.Fatalf("the branch holds spec %q", got)
	}
	if status := execGit("status", "--porcelain", "--", filepath.ToSlash(filepath.Join("docs", "superpowers", "specs"))); status != "" {
		t.Fatalf("the checkout has a spec left to hold the land: %q", status)
	}
}

// a spec the checkout tracks is not the run's to move: the landing tree already holds it
func TestCreateRunLeavesATrackedSpecInTheCheckout(t *testing.T) {
	ctx := context.Background()
	const specRel = "docs/superpowers/specs/coupons.md"
	ch, _, spec, plan, execGit := newSpecPlanRun(t, specRel)
	execGit("add", "--", specRel)
	execGit("commit", "-m", "spec")

	rtn, err := startPlanRun(ctx, ch, plan)
	if err != nil {
		t.Fatalf("CreateRunCommand: %v", err)
	}
	if _, err := os.Stat(spec); err != nil {
		t.Fatalf("a tracked spec was moved out of the checkout: %v", err)
	}
	run, err := wstore.GetRun(ctx, ch.OID, rtn.Run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if g, err := wstore.GetDag(ctx, run.DagORef); err != nil || g.SpecPath != specRel {
		t.Fatalf("the dag's specpath = %+v, %v; want %q", g, err, specRel)
	}
}

// the human's draft must outlive a plan the engine refuses: the run's tree goes, and the spec goes back
func TestCreateRunReturnsTheSpecWhenThePlanIsRefused(t *testing.T) {
	ctx := context.Background()
	ch, projectDir, spec, plan, execGit := newSpecPlanRun(t, "docs/superpowers/specs/coupons.md")
	oldValidate := validateHarness
	validateHarness = func(runtime string, op harness.Operation) (harness.Spec, error) {
		if runs, _ := wstore.GetChannelRuns(ctx, ch.OID); len(runs) > 0 {
			return harness.Spec{}, fmt.Errorf("harness %q cannot run workers here", runtime)
		}
		s, _ := harness.Lookup(runtime)
		return s, nil
	}
	t.Cleanup(func() { validateHarness = oldValidate })

	if _, err := startPlanRun(ctx, ch, plan); err == nil || !strings.Contains(err.Error(), "submitting plan") {
		t.Fatalf("the refused plan must be reported, got %v", err)
	}
	assertRunTornDown(t, ch, projectDir, execGit)
	if got, err := os.ReadFile(spec); err != nil || string(got) != "# spec\n" {
		t.Fatalf("the spec is not back in the checkout: %q, %v", got, err)
	}
}

// a failed Setup keeps the run for its lead, whose resubmit resolves the plan's Spec line in the checkout
func TestCreateRunReturnsTheSpecWhenSetupFailsForTheLead(t *testing.T) {
	ctx := context.Background()
	ch, _, spec, plan, _ := newSpecPlanRun(t, "docs/superpowers/specs/coupons.md")
	body, err := os.ReadFile(plan)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(plan, append([]byte("**Setup:** `exit 3`\n\n"), body...), 0o644); err != nil {
		t.Fatal(err)
	}
	stubLeadSpawn(t, nil)

	if _, err := startPlanRun(ctx, ch, plan); err != nil {
		t.Fatalf("a failed Setup goes to the lead: %v", err)
	}
	if _, err := os.Stat(spec); err != nil {
		t.Fatalf("the spec is not where the lead's resubmit finds it: %v", err)
	}
}

// an ignored spec can never be committed with the plan, so it is refused with the fix named, not at the snapshot
func TestIgnoredSpecIsRefusedBeforePlanning(t *testing.T) {
	ctx := context.Background()
	const specRel = ".superpowers/brainstorm/auth/spec.md"
	ignore := func(t *testing.T, projectDir string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(projectDir, ".gitignore"), []byte(".superpowers\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	t.Run("plan start", func(t *testing.T) {
		ch, projectDir, spec, plan, execGit := newSpecPlanRun(t, specRel)
		ignore(t, projectDir)
		_, err := startPlanRun(ctx, ch, plan)
		if err == nil || !strings.Contains(err.Error(), "ignored by git") || !strings.Contains(err.Error(), "docs/superpowers/specs/") {
			t.Fatalf("an ignored spec at plan start: %v", err)
		}
		assertRunTornDown(t, ch, projectDir, execGit)
		if _, err := os.Stat(spec); err != nil {
			t.Fatalf("the refused spec moved: %v", err)
		}
	})
	t.Run("dag submit --spec", func(t *testing.T) {
		ch, projectDir, spec, plan, _ := newSpecPlanRun(t, specRel)
		ignore(t, projectDir)
		run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
		run.Status = jarvis.RunStatus_Planning
		tree, err := orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, "")
		if err != nil {
			t.Fatal(err)
		}
		run.LandPath = tree
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatal(err)
		}
		_, err = (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan, SpecPath: spec})
		if err == nil || !strings.Contains(err.Error(), "ignored by git") || !strings.Contains(err.Error(), "docs/superpowers/specs/") {
			t.Fatalf("an ignored spec at dag submit: %v", err)
		}
		if got, err := wstore.GetRun(ctx, ch.OID, run.ID); err != nil || got.DagORef != "" {
			t.Fatalf("a refused submit left a dag behind: %+v, %v", got, err)
		}
	})
	// a run landing in the checkout commits nothing, so an ignored spec is read in place as before
	t.Run("a run landing in the checkout", func(t *testing.T) {
		ch, projectDir, spec, plan, _ := newSpecPlanRun(t, specRel)
		ignore(t, projectDir)
		run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
		run.Status = jarvis.RunStatus_Planning
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatal(err)
		}
		if _, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: ch.OID, RunId: run.ID, PlanPath: plan, SpecPath: spec}); err != nil {
			t.Fatalf("an ignored spec on a checkout-landed run is not refused: %v", err)
		}
	})
}

// a submit is decided before it touches the landing tree, where engine merges may be running: a refused one
// commits no docs there and runs no Setup. A checkout-landed run has no tree to touch, and is refused with the same
// errors.
func TestDagSubmitRefusedLeavesTheLandingTreeAlone(t *testing.T) {
	ctx := context.Background()
	newRun := func(t *testing.T, status string, checkout bool) (waveobj.Run, string, string, func(...string) string) {
		t.Helper()
		projectDir, execGit := newLandingRepo(t)
		ch, err := wstore.CreateChannel(ctx, "landing-refused", projectDir)
		if err != nil {
			t.Fatal(err)
		}
		run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
		run.Status = status
		tree := projectDir
		if !checkout {
			if tree, err = orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, ""); err != nil {
				t.Fatal(err)
			}
			run.LandPath = tree
		}
		if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
			t.Fatal(err)
		}
		return run, ch.OID, tree, execGit
	}
	writePlanIn := func(t *testing.T, tree, body string) string {
		t.Helper()
		plan := filepath.Join(tree, "docs", "plans", "p.md")
		if err := os.MkdirAll(filepath.Dir(plan), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(plan, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		return plan
	}

	t.Run("a conflicting resubmit commits nothing", func(t *testing.T) {
		run, channelId, tree, execGit := newRun(t, jarvis.RunStatus_Planning, false)
		plan := writePlanIn(t, tree, "### Task 1: input\n")
		submit := func() error {
			_, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: channelId, RunId: run.ID, PlanPath: plan})
			return err
		}
		if err := submit(); err != nil {
			t.Fatal(err)
		}
		branch := "wave/" + run.ID
		tip := execGit("rev-parse", branch)

		writePlanIn(t, tree, "### Task 1: input\n\n### Task 2: output\n")
		if err := submit(); err == nil || !strings.Contains(err.Error(), "dag conflict") {
			t.Fatalf("resubmit err = %v, want a dag conflict", err)
		}
		if got := execGit("rev-parse", branch); got != tip {
			t.Fatalf("the refused resubmit committed on %s: %s -> %s", branch, tip, got)
		}
	})

	t.Run("an identical resubmit is a retry that commits nothing and keeps the docs' paths", func(t *testing.T) {
		run, channelId, tree, execGit := newRun(t, jarvis.RunStatus_Planning, false)
		plan := writePlanIn(t, tree, "### Task 1: input\n")
		submit := func() (*waveobj.TaskGroup, error) {
			return (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: channelId, RunId: run.ID, PlanPath: plan})
		}
		first, err := submit()
		if err != nil {
			t.Fatal(err)
		}
		branch := "wave/" + run.ID
		tip := execGit("rev-parse", branch)
		second, err := submit()
		if err != nil {
			t.Fatalf("retry err = %v, want the same proposal accepted", err)
		}
		if second.OID != first.OID || second.PlanPath != first.PlanPath || second.PlanPath != "docs/plans/p.md" {
			t.Fatalf("retry dag %s plan %q, want dag %s plan %q at its repo-relative path", second.OID, second.PlanPath, first.OID, first.PlanPath)
		}
		if got := execGit("rev-parse", branch); got != tip {
			t.Fatalf("the retry committed on %s: %s -> %s", branch, tip, got)
		}
	})

	t.Run("a run that cannot take a dag runs no setup", func(t *testing.T) {
		run, channelId, tree, execGit := newRun(t, jarvis.RunStatus_Done, false)
		plan := writePlanIn(t, tree, "**Setup:** `echo ok > prepared.txt`\n\n### Task 1: input\n")
		tip := execGit("rev-parse", "wave/"+run.ID)
		_, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: channelId, RunId: run.ID, PlanPath: plan})
		if err == nil || !strings.Contains(err.Error(), "want planning or executing") {
			t.Fatalf("submit err = %v, want the status refusal", err)
		}
		if _, err := os.Stat(filepath.Join(tree, "prepared.txt")); err == nil {
			t.Fatal("setup ran for a submit that was refused")
		}
		if got := execGit("rev-parse", "wave/"+run.ID); got != tip {
			t.Fatalf("the refused submit committed its docs: %s -> %s", tip, got)
		}
	})

	t.Run("a checkout run that cannot take a dag is refused with the status error", func(t *testing.T) {
		run, channelId, tree, execGit := newRun(t, jarvis.RunStatus_Done, true)
		plan := writePlanIn(t, tree, "**Setup:** `echo ok > prepared.txt`\n\n### Task 1: input\n")
		head := execGit("rev-parse", "HEAD")
		_, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: channelId, RunId: run.ID, PlanPath: plan})
		if err == nil || !strings.Contains(err.Error(), "want planning or executing") {
			t.Fatalf("submit err = %v, want the status refusal", err)
		}
		if _, err := os.Stat(filepath.Join(tree, "prepared.txt")); err == nil {
			t.Fatal("setup ran for a submit that was refused")
		}
		if got := execGit("rev-parse", "HEAD"); got != head {
			t.Fatalf("the checkout moved: %s -> %s", head, got)
		}
		if stored, err := wstore.GetRun(ctx, channelId, run.ID); err != nil || stored.DagORef != "" {
			t.Fatalf("run = %+v, %v, want no dag", stored, err)
		}
	})

	t.Run("a checkout run's conflicting resubmit is still a dag conflict", func(t *testing.T) {
		run, channelId, tree, execGit := newRun(t, jarvis.RunStatus_Planning, true)
		plan := writePlanIn(t, tree, "### Task 1: input\n")
		submit := func() error {
			_, err := (&WshServer{}).DagSubmitCommand(ctx, wshrpc.CommandDagSubmitData{ChannelId: channelId, RunId: run.ID, PlanPath: plan})
			return err
		}
		if err := submit(); err != nil {
			t.Fatal(err)
		}
		head := execGit("rev-parse", "HEAD")

		writePlanIn(t, tree, "### Task 1: input\n\n### Task 2: output\n")
		if err := submit(); err == nil || !strings.Contains(err.Error(), "dag conflict") {
			t.Fatalf("resubmit err = %v, want a dag conflict", err)
		}
		if got := execGit("rev-parse", "HEAD"); got != head {
			t.Fatalf("the checkout moved: %s -> %s", head, got)
		}
	})
}

// roundLandingRun is a branch-landed run with its dag submitted from docs/plans/board.md in the run's tree, one task
// not yet landed. submit sends a dag submit for the run; failFinal lands the task and fails the final stage's round 1,
// and failFinalRound does the same for the given round.
type roundLandingRun struct {
	tree, branch   string
	execGit        func(args ...string) string
	submit         func(data wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error)
	failFinal      func()
	failFinalRound func(round int)
}

func newRoundLandingRun(t *testing.T) roundLandingRun {
	t.Helper()
	ctx := context.Background()
	projectDir, execGit := newLandingRepo(t)
	ch, err := wstore.CreateChannel(ctx, "landing-round", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	run := jarvis.NewRun("g", "ws", projectDir, nil, jarvis.RunMode_Orchestrator, jarvis.DefaultOrchestratorPlaybook(), 1)
	run.Status = jarvis.RunStatus_Planning
	tree, err := orchestrate.CreateRunWorktree(ctx, projectDir, run.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	run.LandPath = tree
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatal(err)
	}
	plan := filepath.Join(tree, "docs", "plans", "board.md")
	writeRoundDoc(t, plan, "# Board\n\n### Task 1: layout\n")
	submit := func(data wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) {
		data.ChannelId, data.RunId = ch.OID, run.ID
		return (&WshServer{}).DagSubmitCommand(ctx, data)
	}
	g, err := submit(wshrpc.CommandDagSubmitData{PlanPath: plan})
	if err != nil {
		t.Fatal(err)
	}
	failFinalRound := func(round int) {
		if err := wstore.UpdateDag(ctx, g.OID, func(cur *waveobj.TaskGroup) error {
			cur.Tasks[0].State, cur.Tasks[0].Merged = orchestrate.TaskState_Done, true
			cur.PlanReview = &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Passed, Round: 1}
			cur.Final = &waveobj.FinalStage{State: orchestrate.FinalState_Failed, Round: round, Detail: "FAIL"}
			orchestrate.RecomputeDagStatus(cur)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	return roundLandingRun{
		tree: tree, branch: "wave/" + run.ID, execGit: execGit, submit: submit,
		failFinal: func() { failFinalRound(1) }, failFinalRound: failFinalRound,
	}
}

func writeRoundDoc(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// a fix round's plan is committed on the run's branch like the run's own, but only once the round is accepted:
// the landing tree may be running the final stage
func TestDagSubmitRoundCommitsTheFixPlanOnTheRunsBranch(t *testing.T) {
	r := newRoundLandingRun(t)
	fix := filepath.Join(r.tree, "docs", "plans", "board-fix.md")
	writeRoundDoc(t, fix, "# Board fix\n\n### Task 1: widen\n")
	tip := r.execGit("rev-parse", r.branch)
	if _, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Round: true}); err == nil || !strings.Contains(err.Error(), "the final stage has not finished") {
		t.Fatalf("want the round refused, got %v", err)
	}
	if got := r.execGit("rev-parse", r.branch); got != tip {
		t.Fatalf("a refused round moved the branch from %s to %s", tip, got)
	}
	r.failFinal()

	got, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Round: true})
	if err != nil {
		t.Fatal(err)
	}
	if msg := r.execGit("log", "-1", "--format=%B", r.branch); !strings.HasPrefix(msg, "docs: spec and plan for Board fix") || !strings.HasSuffix(msg, "Arc-Run: "+strings.TrimPrefix(r.branch, "wave/")) {
		t.Fatalf("branch tip message = %q", msg)
	}
	if !strings.HasPrefix(got.Tasks[1].Description, "Fix round 2: this is task 1 of the fix plan at docs/plans/board-fix.md;") || got.PlanPath != "docs/plans/board.md" {
		t.Fatalf("the fix task names the repo-relative fix plan and the dag keeps its plan, got %q / %q", got.Tasks[1].Description, got.PlanPath)
	}
}

// a fix plan written outside the repository was refused, so the lead wrote it again inside (run 69a69bfc): it is now
// copied beside the run's plan under the failed round's name and committed like any other
func TestDagSubmitRoundTakesAFixPlanWrittenOutsideTheRepository(t *testing.T) {
	r := newRoundLandingRun(t)
	r.failFinal()
	outside := filepath.Join(t.TempDir(), "fix.md")
	writeRoundDoc(t, outside, "# Board fix\n\n### Task 1: widen\n")

	got, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: outside, Round: true})
	if err != nil {
		t.Fatalf("a fix plan outside the repository is taken, got %v", err)
	}
	if !strings.HasPrefix(got.Tasks[1].Description, "Fix round 2: this is task 1 of the fix plan at docs/plans/board-fix-1.md;") {
		t.Fatalf("the fix task names the copy beside the run's plan, got %q", got.Tasks[1].Description)
	}
	if text := r.execGit("show", r.branch+":docs/plans/board-fix-1.md"); text != "# Board fix\n\n### Task 1: widen" {
		t.Fatalf("the branch holds the fix plan's copy, got %q", text)
	}
	if text := r.execGit("show", r.branch+":docs/plans/board.md"); !strings.HasPrefix(text, "# Board\n") {
		t.Fatalf("the run's own plan is untouched, got %q", text)
	}
}

// after a failed last round the engine takes no fix plan unless the human granted one more: the grant rides with the
// round, and a grant with no round is refused rather than dropped
func TestDagSubmitRoundPastTheLastNeedsTheHumansGrant(t *testing.T) {
	r := newRoundLandingRun(t)
	r.failFinalRound(orchestrate.MaxFinalRounds)
	fix := filepath.Join(r.tree, "docs", "plans", "board-fix.md")
	writeRoundDoc(t, fix, "# Board fix\n\n### Task 1: widen\n")
	tip := r.execGit("rev-parse", r.branch)

	if _, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Round: true}); err == nil || !strings.Contains(err.Error(), "put it to the human, who can grant one more") {
		t.Fatalf("a fix plan past the last round with no grant: want it put to the human, got %v", err)
	}
	if _, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Granted: "one more, it is one step"}); err == nil || !strings.Contains(err.Error(), "granted goes with round") {
		t.Fatalf("a grant with no round: want a refusal, got %v", err)
	}
	if _, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Round: true, Granted: strings.Repeat("x", orchestrate.MaxReviewNoteLen+1)}); err == nil || !strings.Contains(err.Error(), "the limit is") {
		t.Fatalf("a grant over the note limit: want a refusal, got %v", err)
	}
	if got := r.execGit("rev-parse", r.branch); got != tip {
		t.Fatalf("a refused round moved the branch from %s to %s", tip, got)
	}

	got, err := r.submit(wshrpc.CommandDagSubmitData{PlanPath: fix, Round: true, Granted: "one more, it is one step"})
	if err != nil {
		t.Fatalf("the human's grant takes a round past the last, got %v", err)
	}
	if got.Final == nil || got.Final.Round != orchestrate.MaxFinalRounds+1 || len(got.PastFinals) != 1 || got.PastFinals[0].State != orchestrate.FinalState_Failed {
		t.Fatalf("round %d is set up beside the failed last one, got %+v / %+v", orchestrate.MaxFinalRounds+1, got.Final, got.PastFinals)
	}
	want := fmt.Sprintf("Fix round %d: this is task 1 of the fix plan at docs/plans/board-fix.md;", orchestrate.MaxFinalRounds+1)
	if !strings.HasPrefix(got.Tasks[1].Description, want) {
		t.Fatalf("the fix task names the round past the last, got %q", got.Tasks[1].Description)
	}
}

func createLandingRun(t *testing.T, ctx context.Context, projectDir, mode string, landing *string) (*waveobj.Channel, *waveobj.Run, error) {
	t.Helper()
	stubRunServer(t, "pi", nil)
	ch, err := wstore.CreateChannel(ctx, "landing", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	if landing != nil {
		seedProfileMeta(t, ctx, ch.OID, &waveobj.ProfileOverride{Landing: landing})
	}
	rtn, err := (&WshServer{}).CreateRunCommand(ctx, wshrpc.CommandCreateRunData{
		ChannelId: ch.OID, WorkspaceId: "ws", Goal: "g", Runtime: "pi", Mode: mode, DeferStart: true,
	})
	if err != nil {
		return ch, nil, err
	}
	return ch, rtn.Run, nil
}

// newSetupPlanRun is a branch-landed channel on a fresh repository and a plan whose Setup line is setup
func newSetupPlanRun(t *testing.T, setup string) (ch *waveobj.Channel, projectDir, plan string, execGit func(args ...string) string) {
	t.Helper()
	ctx := context.Background()
	projectDir, execGit = newLandingRepo(t)
	stubRunServer(t, "pi", nil)
	ch, err := wstore.CreateChannel(ctx, "landing", projectDir)
	if err != nil {
		t.Fatal(err)
	}
	seedProfileMeta(t, ctx, ch.OID, &waveobj.ProfileOverride{Landing: strPtr(jarvis.Landing_Branch)})
	plan = filepath.Join(t.TempDir(), "plan.md")
	if err := os.WriteFile(plan, []byte("**Setup:** `"+setup+"`\n\n### Task 1: input\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return ch, projectDir, plan, execGit
}

// stubLeadSpawn replaces the lead's spawn: it records the prompt, and fails when fail is set
func stubLeadSpawn(t *testing.T, fail error) *string {
	t.Helper()
	prompt := new(string)
	stubbed := jarvis.SpawnRunWorker
	jarvis.SpawnRunWorker = func(_ context.Context, _ runroute.Capability, _, _, _, p string, _ jarvis.RunWorkerOptions) (string, error) {
		*prompt = p
		if fail != nil {
			return "", fail
		}
		return waveobj.MakeORef(waveobj.OType_Tab, "lead-tab").String(), nil
	}
	t.Cleanup(func() { jarvis.SpawnRunWorker = stubbed })
	return prompt
}

func startPlanRun(ctx context.Context, ch *waveobj.Channel, plan string) (*wshrpc.CommandCreateRunRtnData, error) {
	return (&WshServer{}).CreateRunCommand(ctx, wshrpc.CommandCreateRunData{
		ChannelId: ch.OID, WorkspaceId: "ws", Goal: "g", Runtime: "pi", Mode: jarvis.RunMode_Orchestrator, PlanPath: plan,
	})
}

// assertRunTornDown checks the one run is cancelled, with its landing tree and branch gone: they would
// otherwise pile up with every retry
func assertRunTornDown(t *testing.T, ch *waveobj.Channel, projectDir string, execGit func(args ...string) string) {
	t.Helper()
	runs, err := wstore.GetChannelRuns(context.Background(), ch.OID)
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs = %+v, %v; want the one cancelled run", runs, err)
	}
	if runs[0].Status != jarvis.RunStatus_Cancelled {
		t.Fatalf("status = %q, want cancelled", runs[0].Status)
	}
	if _, err := os.Stat(orchestrate.WorktreeDir(projectDir, runs[0].ID)); !os.IsNotExist(err) {
		t.Fatalf("the landing tree is still there: %v", err)
	}
	if branches := execGit("branch", "--list", "wave/*"); branches != "" {
		t.Fatalf("branches left behind: %q", branches)
	}
}

// a plan the engine refused leaves a cancelled run with no dag and no work. The refusal is a task pin the
// harness rejects once the run exists, the one refusal that lands only after the landing tree is made.
func TestCreateRunRemovesTheLandingTreeOfARefusedPlan(t *testing.T) {
	ctx := context.Background()
	ch, projectDir, plan, execGit := newSetupPlanRun(t, "echo ok")
	oldValidate := validateHarness
	validateHarness = func(runtime string, op harness.Operation) (harness.Spec, error) {
		if runs, _ := wstore.GetChannelRuns(ctx, ch.OID); len(runs) > 0 {
			return harness.Spec{}, fmt.Errorf("harness %q cannot run workers here", runtime)
		}
		spec, _ := harness.Lookup(runtime)
		return spec, nil
	}
	t.Cleanup(func() { validateHarness = oldValidate })

	if _, err := startPlanRun(ctx, ch, plan); err == nil || !strings.Contains(err.Error(), "submitting plan") {
		t.Fatalf("the refused plan must be reported, got %v", err)
	}
	assertRunTornDown(t, ch, projectDir, execGit)
}

// A Setup that fails in the landing tree is a judgment, not a refusal: a new project's Setup line is often
// wrong for it (a stale lockfile, a missing tool), and a run that vanished with one error line showed the
// user nothing to act on. The run stays, its landing tree stays for the retry, and its lead starts on the
// failure: it can fix the Setup line and resubmit, or ask the user.
func TestCreateRunHandsAFailedSetupToTheLead(t *testing.T) {
	ctx := context.Background()
	setup := "echo lockfile is stale && exit 3"
	ch, _, plan, execGit := newSetupPlanRun(t, setup)
	prompt := stubLeadSpawn(t, nil)

	rtn, err := startPlanRun(ctx, ch, plan)
	if err != nil {
		t.Fatalf("a failed Setup goes to the lead, not back to the launcher as a failed start: %v", err)
	}
	run, err := wstore.GetRun(ctx, ch.OID, rtn.Run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status == jarvis.RunStatus_Cancelled || run.DagORef != "" {
		t.Fatalf("the run waits on its lead with no dag yet: status %q dag %q", run.Status, run.DagORef)
	}
	if leadORef(run) != "tab:lead-tab" {
		t.Fatalf("the lead is attached to the run, got %q", leadORef(run))
	}
	for _, want := range []string{setup, "lockfile is stale", run.LandPath, "wsh jarvis dag submit --plan " + plan} {
		if !strings.Contains(*prompt, want) {
			t.Fatalf("the lead's prompt must name %q:\n%s", want, *prompt)
		}
	}
	if _, err := os.Stat(run.LandPath); err != nil {
		t.Fatalf("the landing tree is kept for the retry: %v", err)
	}
	if got := execGit("branch", "--list", "wave/"+run.ID); got == "" {
		t.Fatal("the landing branch is kept for the retry")
	}
}

// with no lead to judge it, a failed Setup is the refusal it was before
func TestCreateRunCancelsAFailedSetupWhenNoLeadStarts(t *testing.T) {
	ctx := context.Background()
	ch, projectDir, plan, execGit := newSetupPlanRun(t, "exit 3")
	stubLeadSpawn(t, fmt.Errorf("no harness"))

	_, err := startPlanRun(ctx, ch, plan)
	if err == nil || !strings.Contains(err.Error(), "running setup") {
		t.Fatalf("the Setup failure must be reported, got %v", err)
	}
	assertRunTornDown(t, ch, projectDir, execGit)
}

func TestCreateRunLandsOnItsOwnBranch(t *testing.T) {
	ctx := context.Background()
	projectDir, execGit := newLandingRepo(t)
	base := execGit("rev-parse", "HEAD")
	_, run, err := createLandingRun(t, ctx, projectDir, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Branch))
	if err != nil {
		t.Fatalf("CreateRunCommand: %v", err)
	}
	want := orchestrate.WorktreeDir(projectDir, run.ID)
	if run.LandPath != want {
		t.Fatalf("landpath = %q, want %q", run.LandPath, want)
	}
	if got := execGit("-C", run.LandPath, "rev-parse", "--abbrev-ref", "HEAD"); got != "wave/"+run.ID {
		t.Fatalf("landing tree is on %q, want wave/%s", got, run.ID)
	}
	if got := execGit("rev-parse", "wave/"+run.ID); got != base {
		t.Fatalf("landing branch starts at %s, want the run's base %s", got, base)
	}
	if got := execGit("rev-parse", "--abbrev-ref", "HEAD"); got != "main" {
		t.Fatalf("the project checkout moved to %q", got)
	}
}

// an agent fanning out from its own worktree gets a run that branches from that worktree's branch and lands
// back into it, while the project's main checkout is left alone
func TestCreateRunFromAWorktree(t *testing.T) {
	ctx := context.Background()
	create := func(t *testing.T, projectDir, worktree string) (*waveobj.Channel, *waveobj.Run, error) {
		t.Helper()
		stubRunServer(t, "pi", nil)
		ch, err := wstore.CreateChannel(ctx, "worktree-run", projectDir)
		if err != nil {
			t.Fatal(err)
		}
		rtn, err := (&WshServer{}).CreateRunCommand(ctx, wshrpc.CommandCreateRunData{
			ChannelId: ch.OID, WorkspaceId: "ws", Goal: "g", Runtime: "pi", Mode: jarvis.RunMode_Orchestrator,
			DeferStart: true, Worktree: worktree,
		})
		if err != nil {
			return ch, nil, err
		}
		return ch, rtn.Run, nil
	}

	t.Run("the run works in the worktree and lands on its branch", func(t *testing.T) {
		projectDir, execGit := newLandingRepo(t)
		mainHead := execGit("rev-parse", "HEAD")
		wt := filepath.Join(t.TempDir(), "wt")
		execGit("worktree", "add", "-b", "feat", wt)
		if err := os.WriteFile(filepath.Join(wt, "feat.txt"), []byte("feat\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		execGit("-C", wt, "add", ".")
		execGit("-C", wt, "commit", "-m", "feat work")
		featHead := execGit("-C", wt, "rev-parse", "HEAD")

		_, run, err := create(t, projectDir, wt)
		if err != nil {
			t.Fatalf("CreateRunCommand: %v", err)
		}
		if a, aerr := os.Stat(run.ProjectPath); aerr != nil || !os.SameFile(a, mustStat(t, wt)) {
			t.Fatalf("projectpath = %q, want the worktree %s", run.ProjectPath, wt)
		}
		if run.BaseBranch != "feat" || run.BaseCommit != featHead {
			t.Fatalf("base = %s@%s, want feat@%s", run.BaseBranch, run.BaseCommit, featHead)
		}
		if got := execGit("rev-parse", "wave/"+run.ID); got != featHead {
			t.Fatalf("landing branch starts at %s, want the worktree's head %s", got, featHead)
		}
		if got := execGit("rev-parse", "--abbrev-ref", "HEAD"); got != "main" || execGit("rev-parse", "HEAD") != mainHead {
			t.Fatalf("the main checkout moved to %s", got)
		}
	})

	t.Run("a worktree of another repository is refused before anything persists", func(t *testing.T) {
		projectDir, _ := newLandingRepo(t)
		other, _ := newLandingRepo(t)
		ch, _, err := create(t, projectDir, other)
		if err == nil || !strings.Contains(err.Error(), "not a checkout of") {
			t.Fatalf("error %v should refuse the worktree", err)
		}
		if runs, _ := wstore.GetChannelRuns(ctx, ch.OID); len(runs) != 0 {
			t.Fatalf("a refused worktree left runs behind: %+v", runs)
		}
	})
}

func mustStat(t *testing.T, path string) os.FileInfo {
	t.Helper()
	fi, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return fi
}

// the run's own --landing wins over the profile, a landing no one chose is a branch, and the run records
// the branch it will merge back into
func TestCreateRunLandingRequest(t *testing.T) {
	ctx := context.Background()
	create := func(t *testing.T, projectDir, requested string, profile *string) (*waveobj.Channel, *waveobj.Run, error) {
		t.Helper()
		stubRunServer(t, "pi", nil)
		ch, err := wstore.CreateChannel(ctx, "landing-request", projectDir)
		if err != nil {
			t.Fatal(err)
		}
		if profile != nil {
			seedProfileMeta(t, ctx, ch.OID, &waveobj.ProfileOverride{Landing: profile})
		}
		rtn, err := (&WshServer{}).CreateRunCommand(ctx, wshrpc.CommandCreateRunData{
			ChannelId: ch.OID, WorkspaceId: "ws", Goal: "g", Runtime: "pi", Mode: jarvis.RunMode_Orchestrator,
			DeferStart: true, Landing: requested,
		})
		if err != nil {
			return ch, nil, err
		}
		return ch, rtn.Run, nil
	}

	t.Run("an unknown landing is refused before anything persists", func(t *testing.T) {
		projectDir, _ := newLandingRepo(t)
		ch, _, err := create(t, projectDir, "sideways", nil)
		if err == nil || !strings.Contains(err.Error(), "unknown landing") {
			t.Fatalf("error %v should refuse the landing", err)
		}
		if runs, _ := wstore.GetChannelRuns(ctx, ch.OID); len(runs) != 0 {
			t.Fatalf("a refused landing left runs behind: %+v", runs)
		}
	})

	t.Run("no landing anywhere lands on a branch", func(t *testing.T) {
		projectDir, _ := newLandingRepo(t)
		_, run, err := create(t, projectDir, "", nil)
		if err != nil {
			t.Fatal(err)
		}
		if run.LandPath != orchestrate.WorktreeDir(projectDir, run.ID) {
			t.Fatalf("landpath = %q, want the run's own tree", run.LandPath)
		}
		if run.BaseBranch != "main" {
			t.Fatalf("basebranch = %q, want main", run.BaseBranch)
		}
	})

	t.Run("a requested checkout wins over a branch profile", func(t *testing.T) {
		projectDir, _ := newLandingRepo(t)
		_, run, err := create(t, projectDir, jarvis.Landing_Checkout, strPtr(jarvis.Landing_Branch))
		if err != nil {
			t.Fatal(err)
		}
		if run.LandPath != "" {
			t.Fatalf("landpath = %q, want the checkout", run.LandPath)
		}
	})

	t.Run("a detached head records no base branch", func(t *testing.T) {
		projectDir, execGit := newLandingRepo(t)
		execGit("checkout", "--detach")
		_, run, err := create(t, projectDir, "", nil)
		if err != nil {
			t.Fatal(err)
		}
		if run.BaseBranch != "" {
			t.Fatalf("basebranch = %q, want empty on a detached head", run.BaseBranch)
		}
		if run.LandPath == "" {
			t.Fatal("a detached run still lands on its own branch")
		}
	})
}

func TestCreateRunLandingLeavesLandPathEmpty(t *testing.T) {
	ctx := context.Background()
	cases := []struct {
		name    string
		git     bool
		mode    string
		landing *string
	}{
		{"checkout landing", true, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Checkout)},
		{"quick run", true, jarvis.RunMode_Quick, strPtr(jarvis.Landing_Branch)},
		{"not a git project", false, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Branch)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			projectDir := t.TempDir()
			if c.git {
				projectDir, _ = newLandingRepo(t)
			}
			_, run, err := createLandingRun(t, ctx, projectDir, c.mode, c.landing)
			if err != nil {
				t.Fatalf("CreateRunCommand: %v", err)
			}
			if run.LandPath != "" {
				t.Fatalf("landpath = %q, want empty", run.LandPath)
			}
			if _, err := os.Stat(orchestrate.WorktreeDir(projectDir, run.ID)); !os.IsNotExist(err) {
				t.Fatalf("no landing tree should be created, stat err %v", err)
			}
		})
	}
}

// A run that asked for its own branch and cannot have one must not land in the checkout instead.
func TestCreateRunCancelsWhenTheLandingTreeFails(t *testing.T) {
	ctx := context.Background()
	projectDir, _ := newLandingRepo(t)
	// a file where the worktree root belongs makes the tree's creation fail
	root := filepath.Join(t.TempDir(), "arc-wt")
	if err := os.WriteFile(root, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(orchestrate.UseWorktreeRootForTest(root))
	ch, _, err := createLandingRun(t, ctx, projectDir, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Branch))
	if err == nil || !strings.Contains(err.Error(), "landing") {
		t.Fatalf("error %v should name the landing tree", err)
	}
	runs, gerr := wstore.GetChannelRuns(ctx, ch.OID)
	if gerr != nil {
		t.Fatal(gerr)
	}
	if len(runs) != 1 || runs[0].Status != jarvis.RunStatus_Cancelled {
		t.Fatalf("the failed launch leaves one cancelled run, got %+v", runs)
	}
}

// slowLandingTree makes the landing tree wait for release, then fail with fail (nil makes the real tree), and
// shortens CreateRun's wait on it.
func slowLandingTree(t *testing.T, fail error) (release func()) {
	t.Helper()
	gate := make(chan struct{})
	oldCreate, oldWait := createRunWorktree, landingTreeWait
	createRunWorktree = func(ctx context.Context, projectPath, runID, baseCommit string) (string, error) {
		<-gate
		if fail != nil {
			return "", fail
		}
		return oldCreate(ctx, projectPath, runID, baseCommit)
	}
	landingTreeWait = 20 * time.Millisecond
	var once sync.Once
	release = func() { once.Do(func() { close(gate) }) }
	t.Cleanup(func() {
		release()
		createRunWorktree, landingTreeWait = oldCreate, oldWait
	})
	return release
}

// waitForRun polls the stored run until done reports true. What it waits for is CreateRun's background start (a real
// git worktree add, then the run's write), which under a merge Verify's load ran past a 10 s clock (run b1bd5733): the
// wait gives up only at the test's hang deadline.
func waitForRun(t *testing.T, ctx context.Context, channelId, runId string, done func(*waveobj.Run) bool) *waveobj.Run {
	t.Helper()
	deadline := hangDeadline(t)
	for {
		run, err := wstore.GetRun(ctx, channelId, runId)
		if err == nil && done(run) {
			return run
		}
		if time.Now().After(deadline) {
			t.Fatalf("run %s never got there: %+v (err %v)", runId, run, err)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// A slow checkout (a monorepo under memory pressure took five minutes) outlasts the launcher's deadline: CreateRun
// replies with the run and makes its tree in the background instead of cancelling it.
func TestCreateRunFinishesASlowLandingTreeInTheBackground(t *testing.T) {
	ctx := context.Background()
	projectDir, _ := newLandingRepo(t)
	release := slowLandingTree(t, nil)
	ch, run, err := createLandingRun(t, ctx, projectDir, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Branch))
	if err != nil {
		t.Fatalf("a slow tree is not a failed launch: %v", err)
	}
	if run.Status == jarvis.RunStatus_Cancelled || run.LandPath != "" {
		t.Fatalf("the reply comes before the tree: status %s landpath %q", run.Status, run.LandPath)
	}
	release()
	got := waitForRun(t, ctx, ch.OID, run.ID, func(r *waveobj.Run) bool { return r.LandPath != "" })
	if got.LandPath != orchestrate.WorktreeDir(projectDir, run.ID) || got.Status == jarvis.RunStatus_Cancelled {
		t.Fatalf("the background start lands the tree and keeps the run: %+v", got)
	}
}

// A slow tree that then fails still cancels its run, as a quick failure does.
func TestCreateRunCancelsWhenASlowLandingTreeFails(t *testing.T) {
	ctx := context.Background()
	projectDir, _ := newLandingRepo(t)
	release := slowLandingTree(t, errors.New("checkout failed"))
	ch, run, err := createLandingRun(t, ctx, projectDir, jarvis.RunMode_Orchestrator, strPtr(jarvis.Landing_Branch))
	if err != nil {
		t.Fatalf("the reply comes before the failure: %v", err)
	}
	release()
	waitForRun(t, ctx, ch.OID, run.ID, func(r *waveobj.Run) bool { return r.Status == jarvis.RunStatus_Cancelled })
}

func TestSetChannelProfileRejectsUnknownLanding(t *testing.T) {
	ctx := context.Background()
	ch, err := wstore.CreateChannel(ctx, "profile-landing", "/repo")
	if err != nil {
		t.Fatalf("CreateChannel: %v", err)
	}
	// an empty override would read as inheriting in the modal and as branch on the server
	for _, landing := range []string{"elsewhere", ""} {
		if err := (&WshServer{}).SetChannelProfileCommand(ctx, wshrpc.CommandSetChannelProfileData{
			ChannelId: ch.OID, Override: &waveobj.ProfileOverride{Landing: strPtr(landing)},
		}); err == nil {
			t.Fatalf("expected landing %q to be rejected", landing)
		}
		if channelHasProfileMeta(t, ctx, ch.OID) {
			t.Fatalf("a rejected landing %q must not write channel meta", landing)
		}
	}
}

// A held land had no way off the attention list short of landing: dismissing it drops the item and leaves
// the land held, and a run with no held land refuses rather than marking nothing.
func TestAckRunDismissesAHeldLand(t *testing.T) {
	ctx := context.Background()
	ch, run := newEngineRun(t, ctx, "land-dismiss", jarvis.Orchestration_Engine)
	dismiss := wshrpc.CommandAckRunData{ChannelId: ch.OID, RunId: run.ID, Land: true}
	if err := (&WshServer{}).AckRunCommand(ctx, dismiss); err == nil {
		t.Fatalf("dismissing a run with no held land succeeded")
	}
	if err := wstore.UpdateRun(ctx, ch.OID, run.ID, func(r *waveobj.Run) error {
		r.Land = &waveobj.RunLand{State: orchestrate.LandState_Held, Reason: "the merge conflicts with main"}
		return nil
	}); err != nil {
		t.Fatalf("UpdateRun: %v", err)
	}
	if err := (&WshServer{}).AckRunCommand(ctx, dismiss); err != nil {
		t.Fatalf("AckRunCommand: %v", err)
	}
	got := mustRun(t, ctx, ch.OID, run.ID)
	if got.Land == nil || !got.Land.Dismissed || got.Land.State != orchestrate.LandState_Held || got.VerificationAckTs != 0 {
		t.Fatalf("land = %+v, ackts = %d; want a dismissed held land and the unverified outcome untouched", got.Land, got.VerificationAckTs)
	}
}

// A carry names the files whose unsaved edits one Land anyway press keeps, and only a forced land reads it: a land
// with no force would drop the list without a word, so the request is refused before it reaches the engine.
func TestLandRunCommandRefusesCarryWithoutForce(t *testing.T) {
	ctx := context.Background()
	ch, run := newEngineRun(t, ctx, "land-carry-no-force", jarvis.Orchestration_Engine)
	seeded := &waveobj.RunLand{State: orchestrate.LandState_Held, Reason: "the checkout has unstaged edits to files the run changes: src/app.ts", Dirty: true, Overlap: []string{"src/app.ts"}}
	if err := wstore.UpdateRun(ctx, ch.OID, run.ID, func(r *waveobj.Run) error {
		r.Land = seeded
		return nil
	}); err != nil {
		t.Fatalf("UpdateRun: %v", err)
	}

	_, err := (&WshServer{}).LandRunCommand(ctx, wshrpc.CommandLandRunData{ChannelId: ch.OID, RunId: run.ID, Carry: []string{"src/app.ts"}})
	if err == nil || !strings.Contains(err.Error(), "force") {
		t.Fatalf("LandRunCommand with a carry and no force: err = %v, want a refusal that names force", err)
	}
	if got := mustRun(t, ctx, ch.OID, run.ID); got.Land == nil || got.Land.State != orchestrate.LandState_Held || got.Land.Reason != seeded.Reason {
		t.Fatalf("land = %+v, want the refused request to leave the held land as it was", got.Land)
	}
}
