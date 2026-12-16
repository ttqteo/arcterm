// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// seedPlanReviewDag is a one-task dag submitted from a plan file: its plan review is open and nothing has run.
func seedPlanReviewDag(t *testing.T) (context.Context, *waveobj.TaskGroup) {
	t.Helper()
	ctx, dag := seedPendingDag(t)
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.PlanPath, g.SpecPath = "docs/superpowers/plans/p.md", "docs/superpowers/specs/s.md"
		g.PlanReview = NewPlanReview()
		RecomputeDagStatus(g)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return ctx, dag
}

// the review dialog sends an approval with quoted notes as text, which a lead not told otherwise takes for a
// change request.
func TestPlanReviewAskMentionsQuotedNotes(t *testing.T) {
	for _, want := range []string{
		"the human can quote passages of the plan with a note on each",
		"an answer that starts with `Accept all and proceed` is an approval",
		"its `> ` quoted notes are applied before proceeding",
		"any other text is a change request",
	} {
		if !strings.Contains(proceedPastPlanReview, want) {
			t.Fatalf("plan review ask missing %q:\n%s", want, proceedPastPlanReview)
		}
	}
}

func loadDag(t *testing.T, ctx context.Context, dagID string) *waveobj.TaskGroup {
	t.Helper()
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

// reviewerOf is the round's reviewer with lens.
func reviewerOf(t *testing.T, ctx context.Context, dagID, lens string) waveobj.PlanReviewer {
	t.Helper()
	for _, r := range loadDag(t, ctx, dagID).PlanReview.Reviewers {
		if r.Lens == lens {
			return r
		}
	}
	t.Fatalf("the round has no %s reviewer", lens)
	return waveobj.PlanReviewer{}
}

// passLenses records a pass from every reviewer still reviewing but the full one: the second pass.
func passLenses(t *testing.T, ctx context.Context, dagID string) {
	t.Helper()
	for _, r := range loadDag(t, ctx, dagID).PlanReview.Reviewers {
		if r.Lens != PlanReviewLens_Full && r.State == PlanReviewerState_Reviewing {
			if err := RecordPlanReviewVerdict(ctx, dagID, r.RunID, ReviewVerdict_Pass, r.Lens+" is fine", nil); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// startPlanReview runs the first tick, which spawns the round's reviewers, passes the second pass, and returns the
// full reviewer's run id: the round then settles on its verdict alone.
func startPlanReview(t *testing.T, ctx context.Context, dagID string) string {
	t.Helper()
	schedule(t, ctx, dagID)
	passLenses(t, ctx, dagID)
	runID := reviewerOf(t, ctx, dagID, PlanReviewLens_Full).RunID
	if runID == "" {
		t.Fatal("the first tick must spawn the plan reviewer")
	}
	return runID
}

func TestPlanReviewHoldsDispatchAndSpawnsTheReviewersInTheLandingTree(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	calls := captureSpawns(t)
	newFakeLead(t)
	schedule(t, ctx, dag.OID)
	schedule(t, ctx, dag.OID)
	g := loadDag(t, ctx, dag.OID)
	if g.Status != DagStatus_PlanReview || g.Tasks[0].State != TaskState_Pending || g.Tasks[0].RunID != "" {
		t.Fatalf("nothing may dispatch during plan review, got status %s task %s run %q", g.Status, g.Tasks[0].State, g.Tasks[0].RunID)
	}
	if len(*calls) != len(planRoundOneLenses) {
		t.Fatalf("want the round's %d reviewers across two ticks, got %d spawns", len(planRoundOneLenses), len(*calls))
	}
	owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range *calls {
		if c.cwd != owner.ProjectPath || c.opts.TaskId != "" {
			t.Fatalf("every reviewer runs in the landing tree with no task, got cwd %q task %q", c.cwd, c.opts.TaskId)
		}
	}
	c := (*calls)[0]
	if c.cwd != owner.ProjectPath || c.opts.TaskId != "" {
		t.Fatalf("the reviewer runs in the landing tree with no task, got cwd %q task %q", c.cwd, c.opts.TaskId)
	}
	for _, want := range []string{
		"plan reviewer for run " + g.RunID,
		filepath.Join(owner.ProjectPath, "docs/superpowers/specs/s.md"),
		filepath.Join(owner.ProjectPath, "docs/superpowers/plans/p.md"),
		"every requirement in the spec has a task",
		"no two tasks edit the same file without a Depends",
		"the same names in every task",
		"each task states its acceptance criteria and names the tests that prove them",
		"the commands the plan names",
		"Only read: never edit, stage or commit, and ask no questions",
		"`wsh jarvis dag planreview pass \"<summary>\"`",
		"`wsh jarvis dag planreview fail \"<findings",
	} {
		if !strings.Contains(c.prompt, want) {
			t.Errorf("the brief must contain %q:\n%s", want, c.prompt)
		}
	}
	reviewer, err := wstore.GetRun(ctx, g.ChannelId, reviewerOf(t, ctx, dag.OID, PlanReviewLens_Full).RunID)
	if err != nil {
		t.Fatal(err)
	}
	if reviewer.StageRole != jarvis.UsageRole_PlanReviewer || reviewer.SessionId == "" || reviewer.DagORef != g.OID || reviewer.TaskId != "" {
		t.Fatalf("the reviewer's run must carry its role, session and dag and no task, got %+v", reviewer)
	}
}

func TestPlanReviewPassStartsDispatch(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	calls := captureSpawns(t)
	newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Pass, "every requirement has a task", nil); err != nil {
		t.Fatal(err)
	}
	if pr := loadDag(t, ctx, dag.OID).PlanReview; pr.State != PlanReviewState_Passed || pr.Findings != "every requirement has a task" {
		t.Fatalf("want passed with the summary, got %+v", pr)
	}
	schedule(t, ctx, dag.OID)
	g := loadDag(t, ctx, dag.OID)
	if n := len(*calls); g.Tasks[0].State != TaskState_Running || n != len(planRoundOneLenses)+1 || (*calls)[n-1].opts.TaskId != "t-0" {
		t.Fatalf("a pass dispatches the first layer, got task %s after %d spawns", g.Tasks[0].State, len(*calls))
	}
	if g.Status != DagStatus_Running {
		t.Fatalf("status = %s, want running", g.Status)
	}
}

func TestPlanReviewFailWakesTheLeadWithTheFindingsWhole(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	calls := captureSpawns(t)
	f := newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	findings := "Task 2 and Task 3 both edit engine.go with no Depends between them; add Depends on: Task 2 to Task 3. " +
		strings.Repeat("The spec's section 4.1 has no task. ", 20)
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, findings, nil); err != nil {
		t.Fatal(err)
	}
	pr := loadDag(t, ctx, dag.OID).PlanReview
	if pr.State != PlanReviewState_Failed || !strings.HasPrefix(pr.Findings, "[Full review] "+strings.TrimSpace(findings)+"\n\nPassed: ") {
		t.Fatalf("want failed with the findings whole, got %+v", pr)
	}
	joined := strings.Join(f.sends, "\n")
	if !strings.Contains(joined, flatLine(findings)) || !strings.Contains(joined, "run `wsh jarvis dag submit` again") {
		t.Fatalf("the wake must carry the findings whole and the resubmit, got %q", f.sends)
	}
	schedule(t, ctx, dag.OID)
	if g := loadDag(t, ctx, dag.OID); g.Status != DagStatus_PlanReview || g.Tasks[0].RunID != "" || len(*calls) != len(planRoundOneLenses) {
		t.Fatalf("a failed review dispatches nothing, got status %s after %d spawns", g.Status, len(*calls))
	}
}

// a plan with no spec has no record of the human's decisions to judge findings by, so the last round is theirs
func TestPlanReviewAfterTheLastRoundGoesToTheHuman(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.PlanReview.Round, g.SpecPath = MaxPlanReviewRounds, ""
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	calls := captureSpawns(t)
	f := newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	if err := AcceptPlanReview(ctx, dag.OID, "the human said go"); err == nil || !strings.Contains(err.Error(), "reviewing") {
		t.Fatalf("accept while the reviewer works must be refused, got %v", err)
	}
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, "still no task for 4.1", nil); err != nil {
		t.Fatal(err)
	}
	if want := "Put it to the human; " + proceedPastPlanReview; !strings.Contains(strings.Join(f.sends, "\n"), want) {
		t.Fatalf("after the last round the wake must say to forward, got %q", f.sends)
	}
	// the lead carries the accepted findings in while every task still waits: accept spawns the first ones (run 6c7652be)
	taskID := loadDag(t, ctx, dag.OID).Tasks[0].ID
	if err := AmendTask(ctx, dag.OID, taskID, "also cover 4.1"); err != nil {
		t.Fatalf("amend must reach a task while the plan review holds: %v", err)
	}
	if _, err := ReplacePlanReviewProposal(ctx, dag.OID, &waveobj.TaskGroup{PlanPath: "p.md", Tasks: []waveobj.TaskNode{{ID: "t-0", Label: "a", State: TaskState_Pending}}}); err == nil || !strings.Contains(err.Error(), "put it to the human") {
		t.Fatalf("a resubmit past the last round must be refused, got %v", err)
	}
	if err := AcceptPlanReview(ctx, dag.OID, " "); err == nil {
		t.Fatal("accept needs the human's reason")
	}
	if err := AcceptPlanReview(ctx, dag.OID, "the human said 4.1 is out of scope"); err != nil {
		t.Fatal(err)
	}
	schedule(t, ctx, dag.OID)
	g := loadDag(t, ctx, dag.OID)
	if g.PlanReview.State != PlanReviewState_Accepted || g.Tasks[0].State != TaskState_Running || len(*calls) != len(planRoundOneLenses)+1 {
		t.Fatalf("accept starts dispatch, got review %s task %s after %d spawns", g.PlanReview.State, g.Tasks[0].State, len(*calls))
	}
	if len(g.Tasks[0].LeadNotes) != 1 || g.Tasks[0].LeadNotes[0] != "also cover 4.1" {
		t.Fatalf("the spawned task must carry the note amended before accept, got %q", g.Tasks[0].LeadNotes)
	}
	if err := AcceptPlanReview(ctx, dag.OID, "again"); err == nil {
		t.Fatal("an accepted review cannot be accepted again")
	}
}

// a plan that answers to a spec: after the last round the lead takes the findings that leave the spec's decisions
// standing itself, and puts only the rest to the human; the refusal of a resubmit past it says the same
func TestPlanReviewLastRoundOnASpecIsTheLeadsCall(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.PlanReview.Round = MaxPlanReviewRounds
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	captureSpawns(t)
	f := newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, "still no task for 4.1", nil); err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(f.sends, "\n")
	if !strings.Contains(joined, "the last: ") || !strings.Contains(joined, jarvis.SpecPastPlanReview) {
		t.Fatalf("the last round on a spec wakes the lead to decide, got %q", f.sends)
	}
	if strings.Contains(joined, "Put it to the human;") {
		t.Fatalf("the last round on a spec does not send every finding to the human, got %q", f.sends)
	}
	_, err := ReplacePlanReviewProposal(ctx, dag.OID, &waveobj.TaskGroup{PlanPath: "p.md", Tasks: []waveobj.TaskNode{{ID: "t-0", Label: "a", State: TaskState_Pending}}})
	if err == nil || !strings.Contains(err.Error(), jarvis.SpecPastPlanReview) {
		t.Fatalf("a resubmit past the last round on a spec is refused with the lead's call, got %v", err)
	}
	if err := AcceptPlanReview(ctx, dag.OID, "carried 4.1 into t-0; the spec decides the rest"); err != nil {
		t.Fatal(err)
	}
	if pr := loadDag(t, ctx, dag.OID).PlanReview; pr.State != PlanReviewState_Accepted {
		t.Fatalf("the lead's accept proceeds, got %s", pr.State)
	}
}

func TestSpecPlanReviewWake(t *testing.T) {
	w := specPlanReviewFailedWake(2, "no task for 4.1")
	for _, want := range []string{
		"wake: plan review failed in round 2, the last: no task for 4.1.",
		"would change what the spec decided",
		"`wsh jarvis dag amend <task> \"<note>\"` first, then run `wsh jarvis dag planreview accept",
		// the findings that do need the human still go as the one Plan review ask
		"put it to them " + proceedPastPlanReview,
	} {
		if !strings.Contains(w, want) {
			t.Fatalf("the spec wake must hold %q, got %q", want, w)
		}
	}
	if strings.Index(w, "dag amend") > strings.Index(w, "dag planreview accept") {
		t.Fatalf("amend comes before accept, which spawns the first tasks: %q", w)
	}
	for _, g := range []*waveobj.TaskGroup{{SpecPath: ""}, {SpecPath: "s.md", Autonomous: true}} {
		if specDecidesPlanReview(g) {
			t.Fatalf("only an asking run with a spec decides by it, got true for %+v", g)
		}
	}
	if !specDecidesPlanReview(&waveobj.TaskGroup{SpecPath: "s.md"}) {
		t.Fatal("an asking run with a spec decides by it")
	}
}

const autonomousAccept = "`wsh jarvis dag planreview accept \"autonomous run\"`"

func TestPlanReviewWakesAutonomous(t *testing.T) {
	for _, w := range []string{planReviewFailedWake(2, "no task for 4.1", true, true), planReviewLostWake(2, "exited", true, true)} {
		if !strings.Contains(w, "`wsh jarvis dag amend <task> \"<note>\"`") || !strings.Contains(w, autonomousAccept) || !strings.Contains(w, "record in your report") {
			t.Fatalf("an autonomous last round amends, accepts and records, got %q", w)
		}
		if strings.Contains(strings.ToLower(w), "put it to the human") {
			t.Fatalf("an autonomous last round never goes to the human, got %q", w)
		}
	}
	if w := planReviewFailedWake(1, "no task for 4.1", false, true); strings.Contains(w, "to the human") || !strings.Contains(w, "run `wsh jarvis dag submit` again") {
		t.Fatalf("an autonomous earlier round revises and makes spec changes itself, got %q", w)
	}
	if planReviewLostWake(1, "exited", false, true) != planReviewLostWake(1, "exited", false, false) {
		t.Fatal("a lost reviewer before the last round is resubmitted either way")
	}

	// off, the texts are what they were before the setting existed
	for _, c := range []struct{ got, want string }{
		{planReviewFailedWake(2, "no task for 4.1", true, false), "wake: plan review failed in round 2, the last: no task for 4.1. Put it to the human; " + proceedPastPlanReview + "."},
		{planReviewFailedWake(1, "no task for 4.1", false, false), "wake: plan review failed in round 1: no task for 4.1. Revise the plan (put spec changes to the human) and run `wsh jarvis dag submit` again."},
		{planReviewLostWake(2, "exited", true, false), "wake: the plan reviewer did not finish in round 2, the last (exited). Put it to the human; " + proceedPastPlanReview + "."},
		{planReviewLostWake(1, "exited", false, false), "wake: the plan reviewer did not finish in round 1 (exited). Run `wsh jarvis dag submit` again to review the plan once more."},
	} {
		if c.got != c.want {
			t.Fatalf("off:\n got %q\nwant %q", c.got, c.want)
		}
	}
}

// the verdict's caller reads the group's setting: an autonomous last round never reaches the human, and the refusal
// of a resubmit past it names the accept
func TestPlanReviewLastRoundAutonomous(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.PlanReview.Round, g.Autonomous = MaxPlanReviewRounds, true
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	captureSpawns(t)
	f := newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, "still no task for 4.1", nil); err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(f.sends, "\n")
	if !strings.Contains(joined, autonomousPastPlanReview) || strings.Contains(joined, "Put it to the human") {
		t.Fatalf("an autonomous last round wakes the lead to amend and accept, got %q", f.sends)
	}
	_, err := ReplacePlanReviewProposal(ctx, dag.OID, &waveobj.TaskGroup{PlanPath: "p.md", Tasks: []waveobj.TaskNode{{ID: "t-0", Label: "a", State: TaskState_Pending}}})
	if err == nil || !strings.Contains(err.Error(), autonomousAccept) || strings.Contains(err.Error(), "put it to the human") {
		t.Fatalf("a resubmit past the last round on an autonomous run is refused with the accept, got %v", err)
	}
}

func TestResubmitReplacesAFailedPlanAndOpensTheNextRound(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	captureSpawns(t)
	newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	if PlanReviewReplaceable(loadDag(t, ctx, dag.OID)) {
		t.Fatal("a plan under review is not replaceable")
	}
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, "no task for 4.1", nil); err != nil {
		t.Fatal(err)
	}
	if !PlanReviewReplaceable(loadDag(t, ctx, dag.OID)) {
		t.Fatal("a failed review with nothing dispatched is replaceable")
	}
	revised := &waveobj.TaskGroup{Title: "revised", Parallelism: 1, PlanPath: "docs/superpowers/plans/p2.md", Verify: "go test ./...",
		Tasks: []waveobj.TaskNode{{ID: "t-1", Label: "a", State: TaskState_Pending}, {ID: "t-2", Label: "b", State: TaskState_Pending, Deps: []string{"t-1"}}}}
	if _, err := ReplacePlanReviewProposal(ctx, dag.OID, &waveobj.TaskGroup{Tasks: revised.Tasks}); err == nil {
		t.Fatal("a resubmit with no plan file would skip the review")
	}
	g, err := ReplacePlanReviewProposal(ctx, dag.OID, revised)
	if err != nil {
		t.Fatal(err)
	}
	if g.Title != "revised" || len(g.Tasks) != 2 || g.PlanPath != revised.PlanPath || g.Verify != "go test ./..." {
		t.Fatalf("the revision must replace the proposal, got %+v", g)
	}
	if pr := g.PlanReview; pr.State != PlanReviewState_Reviewing || pr.Round != 2 || len(pr.Reviewers) != 0 || pr.Findings != "" {
		t.Fatalf("want round 2 reviewing afresh, got %+v", pr)
	}
	if prior := g.PlanReview.Prior; prior == nil || !strings.HasPrefix(prior.Findings, "[Full review] no task for 4.1") {
		t.Fatalf("round 2 carries round 1's findings, got %+v", prior)
	}
	if stored := loadDag(t, ctx, dag.OID); stored.Status != DagStatus_PlanReview || len(stored.Tasks) != 2 {
		t.Fatalf("the replacement must be stored, got status %s with %d tasks", stored.Status, len(stored.Tasks))
	}
}

func TestPlanReviewerThatEndsWithoutAVerdictIsReplacedOnceThenFails(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	calls := captureSpawns(t)
	stubStopRunWorkers(t)
	f := newFakeLead(t)
	first := startPlanReview(t, ctx, dag.OID)
	endRun(t, ctx, dag.ChannelId, first)
	schedule(t, ctx, dag.OID)
	spawned := len(planRoundOneLenses) + 1
	full := reviewerOf(t, ctx, dag.OID, PlanReviewLens_Full)
	if pr := loadDag(t, ctx, dag.OID).PlanReview; len(*calls) != spawned || full.RunID == "" || full.RunID == first || full.Respawns != 1 || pr.State != PlanReviewState_Reviewing {
		t.Fatalf("want one replacement reviewer, got %d spawns and %+v", len(*calls), pr)
	}
	// the second one goes silent past the timeout
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.PlanReview.Reviewers[0].StartedTs = time.Now().Add(-ReviewTimeout - time.Minute).UnixMilli()
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	schedule(t, ctx, dag.OID)
	pr := loadDag(t, ctx, dag.OID).PlanReview
	if len(*calls) != spawned || pr.State != PlanReviewState_Failed || !strings.Contains(pr.Findings, "[Full review] did not finish: it gave no verdict") {
		t.Fatalf("the second loss fails the review, got %d spawns and %+v", len(*calls), pr)
	}
	if !strings.Contains(strings.Join(f.sends, "\n"), "wake: the plan reviewer did not finish in round 1 (it gave no verdict within") {
		t.Fatalf("the lead must be woken, got %q", f.sends)
	}
}

func TestPlanReviewVerdictsAreRefusedWhenTheyCannotApply(t *testing.T) {
	ctx, dag := seedPlanReviewDag(t)
	captureSpawns(t)
	newFakeLead(t)
	reviewer := startPlanReview(t, ctx, dag.OID)
	cases := []struct{ name, run, verdict, text string }{
		{"not the reviewer", "some-other-run", ReviewVerdict_Pass, "ok"},
		{"unknown verdict", reviewer, "maybe", "ok"},
		{"no text", reviewer, ReviewVerdict_Fail, "  "},
		{"too long", reviewer, ReviewVerdict_Fail, strings.Repeat("x", MaxReviewNoteLen+1)},
	}
	for _, c := range cases {
		if err := RecordPlanReviewVerdict(ctx, dag.OID, c.run, c.verdict, c.text, nil); err == nil {
			t.Errorf("%s: want refused", c.name)
		}
	}
	if pr := loadDag(t, ctx, dag.OID).PlanReview; pr.State != PlanReviewState_Reviewing {
		t.Fatalf("a refused verdict changes nothing, got %+v", pr)
	}
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Pass, "fine", nil); err != nil {
		t.Fatal(err)
	}
	if err := RecordPlanReviewVerdict(ctx, dag.OID, reviewer, ReviewVerdict_Fail, "second thoughts", nil); err == nil {
		t.Fatal("a second verdict must be refused")
	}
}

// the watchdog never ticks a cancelled dag, so cancel itself must stop every live plan reviewer
func TestCancelStopsEveryPlanReviewer(t *testing.T) {
	resetFinishedSessions(t)
	ctx, dag := seedPlanReviewDag(t)
	captureSpawns(t)
	newFakeLead(t)
	schedule(t, ctx, dag.OID)
	reviewers := loadDag(t, ctx, dag.OID).PlanReview.Reviewers
	var stopped []string
	old := stopRunWorkers
	stopRunWorkers = func(_ context.Context, r *waveobj.Run) error {
		stopped = append(stopped, r.ID)
		return nil
	}
	restoreAfterStages(t, func() { stopRunWorkers = old })
	if err := Cancel(ctx, dag.OID); err != nil {
		t.Fatal(err)
	}
	if len(reviewers) != len(planRoundOneLenses) {
		t.Fatalf("want the round's reviewers running, got %+v", reviewers)
	}
	for _, r := range reviewers {
		run, err := wstore.GetRun(ctx, dag.ChannelId, r.RunID)
		if err != nil {
			t.Fatal(err)
		}
		if run.Status != jarvis.RunStatus_Cancelled {
			t.Fatalf("the %s reviewer's run must be cancelled, got %q", r.Lens, run.Status)
		}
		if !strings.Contains(strings.Join(stopped, ","), r.RunID) {
			t.Fatalf("the %s reviewer's session must be stopped, stopped %q", r.Lens, stopped)
		}
		if !queuedSession(r.RunID) {
			t.Fatalf("the %s reviewer's tab must be queued to close", r.Lens)
		}
	}
}

// a dag submitted as JSON has no plan to review, so it dispatches on its first tick as before
func TestADagWithNoPlanReviewDispatchesAtOnce(t *testing.T) {
	ctx, dag := seedPendingDag(t)
	calls := captureSpawns(t)
	schedule(t, ctx, dag.OID)
	if g := loadDag(t, ctx, dag.OID); g.PlanReview != nil || g.Tasks[0].State != TaskState_Running || len(*calls) != 1 {
		t.Fatalf("want the task dispatched, got review %+v task %s", g.PlanReview, g.Tasks[0].State)
	}
}

// five failing lenses at their note cap would put ~10k characters in the lead's composer: the wake keeps whole
// findings up to the cap and names the command that prints the rest
func TestAPlanReviewFailedWakeCapsLongFindings(t *testing.T) {
	var blocks []string
	for i := 0; i < 5; i++ {
		blocks = append(blocks, fmt.Sprintf("[Lens %d] %s", i, strings.Repeat("x ", MaxReviewNoteLen/2)))
	}
	findings := strings.Join(blocks, "\n\n")
	wakes := map[string]string{
		"full, not last":       planReviewFailedWake(1, findings, false, false),
		"full, last":           planReviewFailedWake(1, findings, true, false),
		"autonomous, not last": planReviewFailedWake(1, findings, false, true),
		"autonomous, last":     planReviewFailedWake(1, findings, true, true),
		"spec decides, last":   specPlanReviewFailedWake(1, findings),
	}
	for name, w := range wakes {
		if !strings.Contains(w, "[Lens 0]") || strings.Contains(w, "[Lens 4]") {
			t.Fatalf("%s: the wake keeps the first findings and drops the rest, got %d chars", name, len(w))
		}
		if !strings.Contains(w, "more characters: "+planReviewFindingsCmd) || strings.Contains(w, "\n") {
			t.Fatalf("%s: the wake is one line naming %q for the rest, got %q", name, planReviewFindingsCmd, w[len(w)-200:])
		}
		if n := len([]rune(w)); n > reportSectionMaxLen+len(proceedPastPlanReview)+len(jarvis.SpecPastPlanReview)+300 {
			t.Fatalf("%s: the wake is capped, got %d runes", name, n)
		}
	}
}

// findings under the cap reach the lead whole, with no pointer to a command
func TestAPlanReviewFailedWakeKeepsShortFindingsWhole(t *testing.T) {
	findings := "[Spec coverage] no task for 4.1\n\n[Plan format] Task 3 has no Depends line"
	for _, w := range []string{planReviewFailedWake(1, findings, false, false), specPlanReviewFailedWake(2, findings)} {
		if !strings.Contains(w, flatLine(findings)) || strings.Contains(w, planReviewFindingsCmd) {
			t.Fatalf("short findings go whole and name no command, got %q", w)
		}
	}
}
