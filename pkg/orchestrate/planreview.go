// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Plan review states (TaskGroup.PlanReview.State).
const (
	PlanReviewState_Reviewing = "reviewing"
	PlanReviewState_Passed    = "passed"
	PlanReviewState_Failed    = "failed"
	PlanReviewState_Accepted  = "accepted" // failed, and the lead proceeded: on the human's word, or its own call on an autonomous or spec run
)

// Plan reviewer lenses (PlanReviewer.Lens): round 1 runs full, the reviewer that picks models, beside second, an
// independent pass over the same checklist; followup is round 2's one reviewer. Spec, order, tests and final split
// the checklist in an older round 1: stored rounds carry them, so they keep their titles.
const (
	PlanReviewLens_Full     = "full"
	PlanReviewLens_Second   = "second"
	PlanReviewLens_Spec     = "spec"
	PlanReviewLens_Order    = "order"
	PlanReviewLens_Tests    = "tests"
	PlanReviewLens_Final    = "final"
	PlanReviewLens_Followup = "followup"
	PlanReviewLens_Light    = "light" // a fast-track dag's one reviewer
)

// Plan reviewer states (PlanReviewer.State).
const (
	PlanReviewerState_Reviewing = "reviewing"
	PlanReviewerState_Passed    = "passed"
	PlanReviewerState_Failed    = "failed"
	PlanReviewerState_Lost      = "lost" // ended twice without a verdict
)

var planReviewLensTitles = map[string]string{
	PlanReviewLens_Full:     "Full review",
	PlanReviewLens_Second:   "Second pass",
	PlanReviewLens_Spec:     "Spec coverage",
	PlanReviewLens_Order:    "Task order and files",
	PlanReviewLens_Tests:    "Tests and commands",
	PlanReviewLens_Final:    "Final coverage",
	PlanReviewLens_Followup: "Round-2 follow-up",
	PlanReviewLens_Light:    "Light review",
}

// PlanReviewLensTitle is a lens's title, or the key itself for one this build does not know.
func PlanReviewLensTitle(lens string) string {
	if title, ok := planReviewLensTitles[lens]; ok {
		return title
	}
	return lens
}

// planRoundOneLenses are round 1's reviewers, in the order the merged findings list them. The gain is in the
// independent pass, not in splitting the checklist (docs/superpowers/specs/2026-10-14-wider-plan-review-design.md).
var planRoundOneLenses = []string{PlanReviewLens_Full, PlanReviewLens_Second}

// planReviewerPicks reports the reviewer whose verdict carries the model picks and whose loss fails the round.
func planReviewerPicks(lens string) bool {
	return lens == PlanReviewLens_Full || lens == PlanReviewLens_Followup || lens == PlanReviewLens_Light
}

// MaxLightReviewers caps the light reviewers one round starts. A lost one is replaced, since the light round is the
// plan's only check, but a broken route must not spawn a session on every tick.
const MaxLightReviewers = 3

// planReviewRoundLight reports a round of the fast track's light reviewers; the lens is the only record of it.
func planReviewRoundLight(reviewers []waveobj.PlanReviewer) bool {
	return len(reviewers) > 0 && reviewers[0].Lens == PlanReviewLens_Light
}

// PlanReviewRoundLight reports a plan review whose current round is a light one.
func PlanReviewRoundLight(pr *waveobj.PlanReviewStage) bool {
	return pr != nil && planReviewRoundLight(pr.Reviewers)
}

// PlanReviewLastRound reports a round after which the plan review gets no other: a full round that brought the
// full rounds to MaxPlanReviewRounds. Light rounds do not count. Counting down from Round keeps a dag stored before
// PastRounds existed on its full count.
func PlanReviewLastRound(pr *waveobj.PlanReviewStage) bool {
	if pr == nil || planReviewRoundLight(pr.Reviewers) {
		return false
	}
	full := pr.Round
	for _, past := range pr.PastRounds {
		if planReviewRoundLight(past.Reviewers) {
			full--
		}
	}
	return full >= MaxPlanReviewRounds
}

// planReviewBoardItem applies only with a Prototype; %s is the canvas path. A screen of a clickable prototype is a
// file of the folder that is not a board: canvas.json lists it with a part_of, and the prototype's own step shows it.
const planReviewBoardItem = "every `.dc.html` board in the folder of %s has a step in a scenario Final runs that renders what the board shows; each board without one is a finding. A file whose entry in that folder's `project/canvas.json` has a `part_of` is a screen of the prototype it names, not a board: the step for that prototype covers it, so it is no finding."

// planReviewManifestItem applies only to a plan on the default task environment: no Setup line and no .arc/setup.
const planReviewManifestItem = "the plan has no Setup, so each tree the engine makes gets the main checkout's installed `node_modules` linked in wherever its manifests match main's: a task that changes a `package.json` or lockfile needs a Setup line that installs, or the merged trees that Verify and Final run in get main's stale `node_modules`;"

// planReviewDependsReasonItem judges the reasons submit only checks are present (jarvis.checkPlanDependsReasons):
// run dfba1693's lead linked two tasks only because one scenario's screenshot showed both.
const planReviewDependsReasonItem = "each reason a Depends line gives in parentheses holds: the dependent task really uses what the reason names from the task it waits on. A reason that does not hold, such as a screenshot or scenario both tasks appear in (that belongs in each task's acceptance as the scenario step), is a finding: the edge only makes one task wait for the other's review, so drop it;"

const planReviewSameFileItem = "no two tasks edit the same file without a Depends between them, since tasks with nothing between them run at the same time. Submit already refused any path two such tasks both list on their Files lines, so look for what those lines leave out: a task with no Files line, and a file a task's text edits that its Files line omits;"

// false plan claims about callers and tests reached workers, who stopped to ask the lead (workflow scan p7, 2026-11-03)
const planReviewCallersItem = "each claim the plan makes about existing code (what a function calls, who calls it, what a test asserts) holds in the tree: grep the callers of what a task changes or removes; a claim that does not hold is a finding;"

const planReviewScenarioItem = "the Final command checks the running app: every task that adds or changes a rendered view, a visual state (loading, empty, error, gone) or an interaction names in its acceptance the scenario step that shows that view or performs that interaction, and Final runs that scenario. A scenario that only opens the surface or panel the view sits in does not count. A check left to a person has no owner in a run, so a plan that leaves one is a finding."

// planReviewFilesCoverageItem is the light checklist's own: with no per-task review, a file missing from a Files
// line is caught here or only at the end review.
const planReviewFilesCoverageItem = "every file a task changes, and every caller of what it changes, is on that task's Files line; each one missing is a finding naming the task and the file;"

// planReviewSpecGap closes the checklist as a sentence of its own, not a bullet.
const planReviewSpecGap = "Also report gaps in the spec, and places where the spec and the plan contradict each other."

// planReviewChecklist is the one source of the checklist every plan reviewer's brief lists, in this order.
var planReviewChecklist = []string{
	"every requirement in the spec has a task;",
	planReviewSameFileItem,
	"types, functions and flags have the same names in every task that mentions them;",
	planReviewCallersItem,
	"no task waits for another's long implementation when it needs only that task's interface (a type, a wire field, a table, a function's signature): the interface can land first as its own small task, so the implementation and the tasks that use it run beside each other;",
	planReviewDependsReasonItem,
	"each task states its acceptance criteria and names the tests that prove them;",
	"the commands the plan names (its Verify, Setup, Check and Final lines, and those in its tasks) exist;",
	// run 2678342f's check command vetted ./pkg/brainstormcheck/..., which its Task 3 created: 7 of 10 workers hit it on the base
	"no Setup, Check or Verify command, and no task step, names a path a task of this plan creates (a package pattern, a test file) unless that task is among the step's Depends: a task's tree holds only what its Depends landed, so the command fails there and every worker works around it. Final runs on the merged result, so it may name them;",
	// SIEM's leads wrapped every vitest call in a fresh worktree plus pnpm install: 109 s a call against vitest's 11 s (run 313fb392)
	"no Verify, Check or Final command, and no task step, rebuilds the environment on every call (a scratch worktree, or a package install per call): the engine already prepares each tree, with the plan's Setup or, with none, the main checkout's linked `node_modules`;",
	planReviewManifestItem,
	planReviewScenarioItem,
	// the final verifier judges only screenshots, so a board no scenario renders ends the run unverified
	planReviewBoardItem,
}

// planLightChecklist is the light review's checklist: the four checks small-run plan reviews find most (scenario
// steps, order and Depends, spec contradictions in the spec-gap sentence, Files coverage), from the full one's items.
var planLightChecklist = []string{
	planReviewScenarioItem,
	planReviewBoardItem,
	planReviewSameFileItem,
	planReviewDependsReasonItem,
	planReviewCallersItem,
	planReviewFilesCoverageItem,
}

// writeChecklist writes the full checklist, as writeChecklistItems does.
func writeChecklist(b *strings.Builder, g *waveobj.TaskGroup, tree string) {
	writeChecklistItems(b, g, tree, planReviewChecklist)
}

// writeChecklistItems writes "Check that:", the items that apply to g, and the spec-gap sentence last.
func writeChecklistItems(b *strings.Builder, g *waveobj.TaskGroup, tree string, items []string) {
	b.WriteString("Check that:\n")
	for _, it := range items {
		switch {
		case it == planReviewBoardItem:
			if g.Prototype != "" {
				fmt.Fprintf(b, "- "+planReviewBoardItem+"\n", DocPath(g, tree, g.Prototype))
			}
		case it == planReviewManifestItem:
			if g.Setup == "" {
				b.WriteString("- " + it + "\n")
			}
		default:
			b.WriteString("- " + it + "\n")
		}
	}
	b.WriteString(planReviewSpecGap + "\n")
}

// The plan reviewer's model picks (DagModelPick.Model) on a Reviewer picks run: sonnet puts a task on
// LightPickRoute, lead leaves it on the lead's route.
const (
	PickModel_Sonnet = "sonnet"
	PickModel_Lead   = "lead"
)

// MaxPickReasonLen caps a pick's reason, the one line the panel shows beside the task.
const MaxPickReasonLen = 200

// MaxPlanReviewRounds is how many reviews a plan gets before the lead must put it to the human: the first, and
// one after the lead revised it.
const MaxPlanReviewRounds = 2

// proceedPastPlanReview is what the lead does when the human says to go on after the last round. Every task waits
// while the review holds, so an amend made before accept reaches them all; after it, accept may already have
// spawned the task (run 6c7652be).
const proceedPastPlanReview = "as one ask with the header `Plan review`, the plan's absolute path as the question's first line, one line saying what you propose, then one `- ` line per finding you would accept, and the options `Accept all and proceed` and `Request changes`; the human can quote passages of the plan with a note on each, so an answer that starts with `Accept all and proceed` is an approval, and its `> ` quoted notes are applied before proceeding, while any other text is a change request; if they say to proceed, carry each finding you accept into the pending tasks it affects with `wsh jarvis dag amend <task> \"<note>\"` first, then run `wsh jarvis dag planreview accept \"<the human's reason>\"`"

// autonomousPastPlanReview is what an autonomous run's lead does after the last round instead of putting it to the
// human: the same amend-then-accept, on its own call.
const autonomousPastPlanReview = "The run is autonomous and nobody is at the cockpit, so the call is yours: carry each finding into the pending tasks it affects with `wsh jarvis dag amend <task> \"<note>\"` first, then run `wsh jarvis dag planreview accept \"autonomous run\"`, and record in your report that you proceeded and why; a finding no pending task can take is an open issue in your report"

// specDecidesPlanReview reports an asking run whose plan answers to a spec: after the last round the spec, which
// holds the human's decisions, settles every finding that leaves them standing, so the lead proceeds on those
// itself. An autonomous run decides every finding alone anyway.
func specDecidesPlanReview(g *waveobj.TaskGroup) bool {
	return !g.Autonomous && g.SpecPath != ""
}

// NewPlanReview is the review a plan-file submit starts with.
func NewPlanReview() *waveobj.PlanReviewStage {
	return &waveobj.PlanReviewStage{State: PlanReviewState_Reviewing, Round: 1}
}

// planReviewHolds reports a plan the engine has not cleared yet. Workers would build on a plan whose gaps a
// reviewer is about to report, so nothing dispatches until the review passed or the lead accepted it.
func planReviewHolds(g *waveobj.TaskGroup) bool {
	pr := g.PlanReview
	return pr != nil && pr.State != PlanReviewState_Passed && pr.State != PlanReviewState_Accepted
}

// advancePlanReview keeps the round's reviewers going while the review is open. The round's first tick reads
// the docs its reviewers judge and starts them; a reviewer that could not finish twice is lost. The round
// settles once none is still reviewing.
func advancePlanReview(ctx, spawnCtx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, now int64, afterCommit *[]func()) {
	pr := g.PlanReview
	if pr == nil || pr.State != PlanReviewState_Reviewing {
		return
	}
	tree := jarvis.LandPath(owner)
	// a stage stored before reviewers existed has none either, and starts its round afresh
	if len(pr.Reviewers) == 0 {
		pr.PlanText, pr.SpecText = readPlanReviewDoc(g, tree, g.PlanPath), readPlanReviewDoc(g, tree, g.SpecPath)
		lenses := planRoundOneLenses
		switch {
		case g.FastTrack:
			lenses = []string{PlanReviewLens_Light}
		case pr.Prior != nil:
			lenses = []string{PlanReviewLens_Followup}
		}
		for _, lens := range lenses {
			pr.Reviewers = append(pr.Reviewers, waveobj.PlanReviewer{Lens: lens, State: PlanReviewerState_Reviewing})
		}
	}
	// by index, as a lost light reviewer's replacement joins the round and starts in this tick
	for i := 0; i < len(pr.Reviewers); i++ {
		r := &pr.Reviewers[i]
		if r.State != PlanReviewerState_Reviewing {
			continue
		}
		session := func() (StageSession, error) { return planReviewSession(ctx, g, tree, r.Lens) }
		if reason := tendStageSession(ctx, spawnCtx, g, owner, session, &r.RunID, &r.StartedTs, &r.Respawns, now, afterCommit); reason != "" {
			r.State, r.Text = PlanReviewerState_Lost, reason
			replaceLostLightReviewer(pr)
		}
	}
	settlePlanReviewRound(ctx, g, pr, afterCommit)
}

// replaceLostLightReviewer adds a fresh light reviewer to a round whose last one was lost, up to MaxLightReviewers:
// with no second round, the plan never dispatches without a verdict. The lost rows stay for the Agent tree.
func replaceLostLightReviewer(pr *waveobj.PlanReviewStage) {
	n := len(pr.Reviewers)
	if n == 0 || n >= MaxLightReviewers {
		return
	}
	if last := pr.Reviewers[n-1]; last.Lens == PlanReviewLens_Light && last.State == PlanReviewerState_Lost {
		pr.Reviewers = append(pr.Reviewers, waveobj.PlanReviewer{Lens: PlanReviewLens_Light, State: PlanReviewerState_Reviewing})
	}
}

// readPlanReviewDoc is a doc's text as the round's reviewers read it, or "" with no doc. A read error leaves it
// empty: the reviewers meet the same missing file and report it.
func readPlanReviewDoc(g *waveobj.TaskGroup, tree, p string) string {
	if p == "" {
		return ""
	}
	data, err := os.ReadFile(DocPath(g, tree, p))
	if err != nil {
		log.Printf("dag %s: reading %s for the plan review: %v", g.OID, p, err)
		return ""
	}
	return string(data)
}

// planReviewSession is the session of the reviewer with lens: the full reviewer on the reviewer route, the second
// pass and the follow-up on the Light reviewers route. The light reviewer runs on the Light reviewers route, or on
// a Reviewer picks run on the reviewer route, since picking models is that route's call.
func planReviewSession(ctx context.Context, g *waveobj.TaskGroup, tree, lens string) (StageSession, error) {
	s := StageSession{Role: jarvis.UsageRole_PlanReviewer, Label: "plan review", Tree: tree, Lens: lens}
	if lens == PlanReviewLens_Full {
		s.Prompt = planReviewPrompt(g, tree)
		return s, nil
	}
	s.Label += ": " + PlanReviewLensTitle(lens)
	if lens == PlanReviewLens_Light {
		if !g.ReviewerPicks {
			s.Route = lightReviewerRoute(g)
		}
		s.Prompt = planLightPrompt(g, tree)
		return s, nil
	}
	s.Route = lightReviewerRoute(g)
	if lens != PlanReviewLens_Followup {
		s.Prompt = planSecondPassPrompt(g, tree)
		return s, nil
	}
	prompt, err := planFollowupPrompt(ctx, g, tree)
	if err != nil {
		return StageSession{}, err
	}
	s.Prompt = prompt
	return s, nil
}

// writePlanReviewOpening is the opening and doc lines every plan reviewer's brief starts with. It reads the docs
// in tree, the landing tree, where a branch-landed dag committed them at submit.
func writePlanReviewOpening(b *strings.Builder, g *waveobj.TaskGroup, tree string) {
	fmt.Fprintf(b, "%s%s. Before any worker starts, judge whether the plan can be run as written.\n", planReviewerOpener, g.RunID)
	switch {
	case g.SpecPath != "":
		fmt.Fprintf(b, "Read the spec at %s, ", DocPath(g, tree, g.SpecPath))
	case g.Prototype != "":
		// a mockup-driven lead writes no spec (leadprompt.go): the canvas is the design the plan answers to
		fmt.Fprintf(b, "There is no spec file: the design canvas at %s is the spec. Read it, ", DocPath(g, tree, g.Prototype))
	default:
		b.WriteString("There is no spec file. Read ")
	}
	fmt.Fprintf(b, "the plan at %s, and the files they name.\n", DocPath(g, tree, g.PlanPath))
	writeDependsEdges(b, g)
}

// writeDependsEdges lists the edges the engine runs the plan by, one line per task, for a plan that has any. Reviewers
// read a task with no Depends line as running beside the one before it, when it waits for it (runs 957d9a1f,
// 690cc20a, 8028cea5, f537df33). A plan whose tasks wait for nothing has no default edge to misread, and its brief
// stays as it was.
func writeDependsEdges(b *strings.Builder, g *waveobj.TaskGroup) {
	hasEdge := false
	for _, t := range g.Tasks {
		if len(t.Deps) > 0 {
			hasEdge = true
			break
		}
	}
	if !hasEdge {
		return
	}
	implicit := implicitDeps(g)
	b.WriteString("The engine parsed these dependency edges from the plan (t-N is its Task N); a task starts only after each task it waits for, a task with no Depends line waits for the one before it, and tasks with no chain of edges between them run at the same time:\n")
	for _, t := range g.Tasks {
		switch {
		case len(t.Deps) == 0:
			fmt.Fprintf(b, "- %s waits for nothing\n", t.ID)
		case slices.Contains(implicit, t.ID):
			fmt.Fprintf(b, "- %s waits for %s (implicit: no Depends line)\n", t.ID, strings.Join(t.Deps, ", "))
		default:
			fmt.Fprintf(b, "- %s waits for %s\n", t.ID, strings.Join(t.Deps, ", "))
		}
	}
}

// implicitDeps is the ids of the tasks the round's plan text gives no Depends line. The tasks carry only their
// edges, so the text is parsed again; a text that no longer parses marks none implicit, and the edges stand.
func implicitDeps(g *waveobj.TaskGroup) []string {
	if g.PlanReview == nil || g.PlanReview.PlanText == "" {
		return nil
	}
	plan, err := jarvis.ParsePlan(g.PlanReview.PlanText)
	if err != nil {
		log.Printf("dag %s: parsing the plan for its reviewer's dependency edges: %v", g.OID, err)
		return nil
	}
	return plan.ImplicitDeps
}

// planReviewReadOnly is the line every plan reviewer's brief ends its checks with.
const planReviewReadOnly = "Only read: never edit, stage or commit, and ask no questions, since nobody answers a reviewer.\n"

// writePlanReviewVerdict is the verdict command a brief finishes with; pickArgs is the --pick tail, "" for none.
func writePlanReviewVerdict(b *strings.Builder, pickArgs string) {
	b.WriteString("Finish with exactly one command, which ends your session:\n")
	fmt.Fprintf(b, "- `wsh jarvis dag planreview pass \"<summary>\"%s`;\n", pickArgs)
	fmt.Fprintf(b, "- `wsh jarvis dag planreview fail \"<findings: each problem, where it is, and the fix>\"%s`.\n", pickArgs)
	fmt.Fprintf(b, "Keep the text within %d characters; a longer one is refused.", MaxReviewNoteLen)
}

// planSecondPassPrompt is the second pass's brief: the full reviewer's whole checklist, and the verdict without
// picks, which are the full reviewer's.
func planSecondPassPrompt(g *waveobj.TaskGroup, tree string) string {
	var b strings.Builder
	writePlanReviewOpening(&b, g, tree)
	b.WriteString("You are one of two plan reviewers working independently at the same time, so judge the whole plan yourself. ")
	writeChecklist(&b, g, tree)
	b.WriteString(planReviewReadOnly)
	writePlanReviewVerdict(&b, "")
	return b.String()
}

// planReviewPrompt is the full plan reviewer's brief: the whole checklist, and the model picks on a Reviewer
// picks run.
func planReviewPrompt(g *waveobj.TaskGroup, tree string) string {
	var b strings.Builder
	writePlanReviewOpening(&b, g, tree)
	writeChecklist(&b, g, tree)
	b.WriteString(planReviewReadOnly)
	writePlanReviewVerdict(&b, writePlanReviewPicks(&b, g, nil))
	return b.String()
}

// The light pack's caps, in lines: a file's, and the whole pack's. They bound the brief without a token count.
const (
	lightPackFileLines = 1000
	lightPackLines     = 5000
)

// lightPackNewFile marks a Files-line path that is not in the tree yet; lightPackCut, with the lines left out and
// the path, ends a file the caps cut.
const (
	lightPackNewFile = "(new: it does not exist yet)"
	lightPackCut     = "[%d more lines left out: read the rest of %s from the tree]"
)

// planLightPrompt is the fast track's one reviewer's brief. Code builds its pack (the plan's commands, each task's
// text, the parsed edges, the spec and the files the tasks name) and leaves out the plan's path and header, so the
// lead's reasoning stays out. A reviewer otherwise spends its time reading these same files.
func planLightPrompt(g *waveobj.TaskGroup, tree string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "%s%s. Before any worker starts, judge whether the plan can be run as written. It is a small plan: you are its only reviewer, and there is no second round. Below is what the engine packed for you; you can still read the repository in your working directory for anything the pack leaves out.\n\n", planReviewerOpener, g.RunID)
	b.WriteString("The plan's commands:\n")
	for _, c := range []struct{ name, value string }{{"Setup", g.Setup}, {"Verify", g.Verify}, {"Check", g.Check}, {"Final", g.FinalCmd}} {
		if c.value == "" {
			c.value = "none"
		}
		fmt.Fprintf(&b, "- %s: %s\n", c.name, c.value)
	}
	b.WriteString("\nThe tasks:\n\n")
	var files []string
	for _, t := range g.Tasks {
		fmt.Fprintf(&b, "### %s: %s\n%s\n\n", t.ID, flatLine(t.Label), strings.TrimSpace(t.Description))
		for _, f := range jarvis.TaskFiles(t.Description) {
			if !slices.Contains(files, f) {
				files = append(files, f)
			}
		}
	}
	writeDependsEdges(&b, g)
	writeLightDesign(&b, g, tree)
	b.WriteString("\nThe files the tasks' Files lines name, as they are in the tree now:\n")
	writeLightFiles(&b, tree, files, lightPackLines-strings.Count(b.String(), "\n"))
	b.WriteString("\n")
	writeChecklistItems(&b, g, tree, planLightChecklist)
	b.WriteString(planReviewReadOnly)
	writePlanReviewVerdict(&b, writePlanReviewPicks(&b, g, nil))
	return b.String()
}

// writeLightDesign writes the spec inline, or with none the prototype's path, which is the design the plan answers to.
func writeLightDesign(b *strings.Builder, g *waveobj.TaskGroup, tree string) {
	switch {
	case g.SpecPath != "" && g.PlanReview != nil && g.PlanReview.SpecText != "":
		fmt.Fprintf(b, "\nThe spec:\n\n%s\n", strings.TrimRight(g.PlanReview.SpecText, "\n"))
	case g.SpecPath != "":
		b.WriteString("\nThe spec could not be read; report that as a finding.\n")
	case g.Prototype != "":
		fmt.Fprintf(b, "\nThere is no spec file: the design canvas at %s is the spec. Read it.\n", DocPath(g, tree, g.Prototype))
	default:
		b.WriteString("\nThere is no spec file.\n")
	}
}

// writeLightFiles writes each path's content from tree, at most lightPackFileLines lines a file and budget lines in
// all; past a cap the path is named with how much was left out. A path not in the tree is listed as new, and one
// that cannot be read says why, so the reviewer reads it itself.
func writeLightFiles(b *strings.Builder, tree string, paths []string, budget int) {
	if len(paths) == 0 {
		b.WriteString("(none)\n")
		return
	}
	for _, p := range paths {
		full := filepath.Join(tree, filepath.FromSlash(p))
		data, err := os.ReadFile(full)
		switch {
		case errors.Is(err, os.ErrNotExist):
			fmt.Fprintf(b, "--- %s %s\n", p, lightPackNewFile)
			continue
		case err != nil:
			if info, serr := os.Stat(full); serr == nil && info.IsDir() {
				fmt.Fprintf(b, "--- %s (a directory: list it in the tree)\n", p)
				continue
			}
			log.Printf("reading %s for the light plan review pack: %v", p, err)
			fmt.Fprintf(b, "--- %s (could not be read: %v)\n", p, err)
			continue
		}
		lines := strings.Split(strings.TrimRight(string(data), "\n"), "\n")
		keep := min(len(lines), lightPackFileLines, max(budget, 0))
		fmt.Fprintf(b, "--- %s\n", p)
		for _, l := range lines[:keep] {
			b.WriteString(l)
			b.WriteByte('\n')
		}
		budget -= keep
		if keep < len(lines) {
			fmt.Fprintf(b, lightPackCut+"\n", len(lines)-keep, p)
		}
	}
}

// writePlanReviewPicks writes the pick block on a Reviewer picks run and returns the verdict's --pick tail. With
// prior, round 1's pick is listed beside each task it picked.
func writePlanReviewPicks(b *strings.Builder, g *waveobj.TaskGroup, prior []waveobj.PlanReviewPriorPick) string {
	pickFor := pickableTasks(g)
	if len(pickFor) == 0 {
		return ""
	}
	pickArgs := ""
	b.WriteString("Whatever your verdict, also pick the model for each task the plan gives no Model line:\n")
	for _, t := range pickFor {
		fmt.Fprintf(b, "- %s: %s%s\n", t.ID, flatLine(t.Label), priorPickNote(prior, t))
		pickArgs += fmt.Sprintf(" --pick \"%s=<sonnet|lead>: <one-line reason>\"", t.ID)
	}
	if prior != nil {
		b.WriteString("Beside a task is round 1's pick for it: keep it unless the diff changed that task; a task round 1 did not pick needs a fresh pick.\n")
	}
	b.WriteString("Pick `sonnet` only for a mechanical, tightly specified task (a copy of an existing pattern, a field threaded through, prose against written code); pick `lead` for anything with a design choice. Give one line on why.\n")
	b.WriteString("A pass needs a pick for every listed task. A fail takes the ones you can judge: they hold if the human proceeds on the plan as it stands.\n")
	return pickArgs
}

// priorPickNote is round 1's pick for t's id, naming round 1's task when the lead retitled it, or "".
func priorPickNote(prior []waveobj.PlanReviewPriorPick, t *waveobj.TaskNode) string {
	for _, p := range prior {
		if p.TaskId != t.ID {
			continue
		}
		if flatLine(p.Title) != flatLine(t.Label) {
			return fmt.Sprintf(" (round 1 picked %s for %q: %s)", p.Model, flatLine(p.Title), p.Reason)
		}
		return fmt.Sprintf(" (round 1 picked %s: %s)", p.Model, p.Reason)
	}
	return ""
}

// planFollowupPrompt is round 2's one reviewer's brief: confirm round 1's findings against the lead's changes,
// and check only the changed lines against the whole checklist.
func planFollowupPrompt(ctx context.Context, g *waveobj.TaskGroup, tree string) (string, error) {
	pr := g.PlanReview
	prior := pr.Prior
	if prior == nil {
		prior = &waveobj.PlanReviewPrior{}
	}
	planDiff, err := docDiff(ctx, prior.PlanText, pr.PlanText, path.Base(filepath.ToSlash(g.PlanPath)))
	if err != nil {
		return "", fmt.Errorf("diffing the plan: %w", err)
	}
	specDiff, err := docDiff(ctx, prior.SpecText, pr.SpecText, specDiffName(g))
	if err != nil {
		return "", fmt.Errorf("diffing the spec: %w", err)
	}
	var b strings.Builder
	writePlanReviewOpening(&b, g, tree)
	if findings := strings.TrimSpace(prior.Findings); findings != "" {
		fmt.Fprintf(&b, "This is round %d. Round 1 failed with these findings, and the lead revised the plan to answer them:\n\n%s\n\n", pr.Round, findings)
	} else {
		fmt.Fprintf(&b, "This is round %d. Round 1 failed, and the lead revised the plan; round 1's findings were not kept, so there are none to confirm.\n\n", pr.Round)
	}
	writeDocDiff(&b, "plan", planDiff)
	writeDocDiff(&b, "spec", specDiff)
	b.WriteString("Do two things, and do not re-review text the diffs leave unchanged:\n")
	b.WriteString("1. For each round-1 finding, confirm the revised plan fixes it, or explicitly and soundly declines it. A finding that is neither is a finding again.\n")
	b.WriteString("2. Check only the changed lines against the round-1 checklist, and report any problem they introduce or still carry. ")
	writeChecklist(&b, g, tree)
	b.WriteString(planReviewReadOnly)
	pickArgs := writePlanReviewPicks(&b, g, prior.Picks)
	b.WriteString("Write the verdict's text as one line per round-1 finding (fixed, declined or not fixed, and why), then any new findings: each problem, where it is, and the fix.\n")
	writePlanReviewVerdict(&b, pickArgs)
	return b.String(), nil
}

// specDiffName names the spec in its diff; a round 2 with no spec file may still drop round 1's.
func specDiffName(g *waveobj.TaskGroup) string {
	if g.SpecPath == "" {
		return "spec.md"
	}
	return path.Base(filepath.ToSlash(g.SpecPath))
}

// writeDocDiff writes a doc's changes since round 1 as a diff block, or that it did not change.
func writeDocDiff(b *strings.Builder, doc, diff string) {
	if diff == "" {
		fmt.Fprintf(b, "The %s did not change.\n\n", doc)
		return
	}
	fmt.Fprintf(b, "The lead's changes to the %s since round 1, as a diff:\n\n```diff\n%s\n```\n\n", doc, strings.TrimRight(diff, "\n"))
}

// docDiff is the unified diff from oldText to newText, as round1/<name> and round2/<name>, or "" when they match.
// git is the engine's existing dependency, and --no-index diffs two files outside any repo.
func docDiff(ctx context.Context, oldText, newText, name string) (string, error) {
	if oldText == newText {
		return "", nil
	}
	dir, err := os.MkdirTemp("", "arc-plandiff-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)
	for round, text := range map[string]string{"round1": oldText, "round2": newText} {
		if err := os.MkdirAll(filepath.Join(dir, round), 0o755); err != nil {
			return "", err
		}
		if err := os.WriteFile(filepath.Join(dir, round, name), []byte(text), 0o644); err != nil {
			return "", err
		}
	}
	// relative paths keep the temp dir out of the headers
	cmd := gitexec.Command(ctx, "diff", "--no-index", "--no-color", "--no-ext-diff", "round1/"+name, "round2/"+name)
	cmd.Dir, cmd.WaitDelay = dir, gitWaitDelay
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	err = cmd.Run()
	var exit *exec.ExitError
	switch {
	case err == nil:
		return "", nil
	case errors.As(err, &exit) && exit.ExitCode() == 1:
		out := strings.ReplaceAll(stdout.String(), filepath.ToSlash(dir)+"/", "")
		return strings.ReplaceAll(out, dir+string(filepath.Separator), ""), nil
	}
	return "", fmt.Errorf("git diff --no-index: %w: %s", err, strings.TrimSpace(stderr.String()))
}

// pickableTasks are the tasks the plan reviewer picks a model for: none off Reviewer picks, and never one the
// plan pinned with a Model line.
func pickableTasks(g *waveobj.TaskGroup) []*waveobj.TaskNode {
	if !g.ReviewerPicks {
		return nil
	}
	var out []*waveobj.TaskNode
	for i := range g.Tasks {
		if g.Tasks[i].ModelSource != waveobj.TaskModelSource_Plan {
			out = append(out, &g.Tasks[i])
		}
	}
	return out
}

// validatePicks refuses picks that are not sound, naming the task and the problem so the reviewer can resend. A
// pass needs exactly one per pickable task (complete); a fail may leave tasks out, and those stay on the lead.
func validatePicks(g *waveobj.TaskGroup, picks []wshrpc.DagModelPick, complete bool) error {
	if !g.ReviewerPicks {
		if len(picks) > 0 {
			return fmt.Errorf("run %s is not on Reviewer picks; send the verdict without --pick", g.RunID)
		}
		return nil
	}
	want := map[string]bool{}
	var ids []string
	for _, t := range pickableTasks(g) {
		want[t.ID] = true
		ids = append(ids, t.ID)
	}
	seen := map[string]bool{}
	sonnetChecked := false
	for _, p := range picks {
		task := taskByID(g, p.TaskId)
		switch {
		case task == nil:
			return fmt.Errorf("--pick names %q, which is no task in this dag; pick for %s", p.TaskId, strings.Join(ids, ", "))
		case !want[p.TaskId]:
			return fmt.Errorf("%s has a Model line in the plan; send no --pick for it", p.TaskId)
		case seen[p.TaskId]:
			return fmt.Errorf("%s is picked twice; send one --pick per task", p.TaskId)
		case p.Model != PickModel_Sonnet && p.Model != PickModel_Lead:
			return fmt.Errorf("%s: the model must be %s or %s, got %q", p.TaskId, PickModel_Sonnet, PickModel_Lead, p.Model)
		}
		seen[p.TaskId] = true
		reason := strings.TrimSpace(p.Reason)
		switch {
		case reason == "":
			return fmt.Errorf("%s: the pick needs a one-line reason", p.TaskId)
		case strings.ContainsAny(reason, "\r\n"):
			return fmt.Errorf("%s: the reason must be one line", p.TaskId)
		case utf8.RuneCountInString(reason) > MaxPickReasonLen:
			return fmt.Errorf("%s: the reason is %d characters; the limit is %d", p.TaskId, utf8.RuneCountInString(reason), MaxPickReasonLen)
		}
		if p.Model == PickModel_Sonnet && !sonnetChecked {
			if err := validateWorkerHarness(LightPickRoute.Runtime); err != nil {
				return fmt.Errorf("%s: sonnet cannot run a worker on this machine (%v); pick lead", p.TaskId, err)
			}
			sonnetChecked = true
		}
	}
	var missing []string
	for _, id := range ids {
		if complete && !seen[id] {
			missing = append(missing, id)
		}
	}
	if len(missing) > 0 {
		return fmt.Errorf("no pick for %s; send one --pick per task without a Model line", strings.Join(missing, ", "))
	}
	return nil
}

// applyPicks sets each picked task's route; validatePicks passed them.
func applyPicks(g *waveobj.TaskGroup, picks []wshrpc.DagModelPick) []wshrpc.DagModelPick {
	applied := make([]wshrpc.DagModelPick, 0, len(picks))
	for _, p := range picks {
		task := taskByID(g, p.TaskId)
		task.RunSpec.Runtime, task.RunSpec.Model = "", ""
		if p.Model == PickModel_Sonnet {
			task.RunSpec.Runtime, task.RunSpec.Model = LightPickRoute.Runtime, LightPickRoute.Model
		}
		task.ModelSource, task.PickReason = waveobj.TaskModelSource_Reviewer, strings.TrimSpace(p.Reason)
		applied = append(applied, wshrpc.DagModelPick{TaskId: p.TaskId, Model: p.Model, Reason: task.PickReason})
	}
	return applied
}

// RecordPlanReviewVerdict records one reviewer's verdict, and settles the round when it was the last one out. It
// does not schedule: the caller does, off the reviewer's RPC. On a Reviewer picks run the full reviewer's pass
// carries a model pick per task without a Model line, applied in the same write, so no worker starts without its
// pick. A fail's picks are applied too: every task waits while the review holds, a resubmit replaces the tasks and
// so drops them, and an accept dispatches on them instead of putting every worker on the lead's model.
func RecordPlanReviewVerdict(ctx context.Context, dagID, reviewerRunID, verdict, text string, picks []wshrpc.DagModelPick) error {
	text = strings.TrimSpace(text)
	switch {
	case verdict != ReviewVerdict_Pass && verdict != ReviewVerdict_Fail:
		return fmt.Errorf("verdict must be %s or %s, got %q", ReviewVerdict_Pass, ReviewVerdict_Fail, verdict)
	case text == "":
		return fmt.Errorf("a %s verdict needs its text: the summary for a pass, the findings for a fail", verdict)
	}
	// refused rather than clipped: the lead revises the plan from these findings
	if count := utf8.RuneCountInString(text); count > MaxReviewNoteLen {
		return fmt.Errorf("the text is %d characters; the limit is %d. Shorten it and send the verdict again", count, MaxReviewNoteLen)
	}
	return mutatePlanReview(ctx, dagID, func(g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) error {
		r := reviewingReviewer(pr, reviewerRunID)
		if r == nil {
			return fmt.Errorf("run %s is not reviewing this dag's plan", reviewerRunID)
		}
		if !planReviewerPicks(r.Lens) {
			if len(picks) > 0 {
				return fmt.Errorf("only the full reviewer picks models; send the verdict without --pick")
			}
		} else if err := validatePicks(g, picks, verdict == ReviewVerdict_Pass); err != nil {
			return err
		}
		// its session ends with this verdict, but its process stays at the prompt: the watchdog closes it
		channelID := g.ChannelId
		*afterCommit = append(*afterCommit, func() { queueFinishedSession(channelID, reviewerRunID) })
		applyPicks(g, picks)
		r.State, r.Text = PlanReviewerState_Failed, text
		if verdict == ReviewVerdict_Pass {
			r.State = PlanReviewerState_Passed
		}
		settlePlanReviewRound(ctx, g, pr, afterCommit)
		return nil
	})
}

// reviewingReviewer is the round's reviewer with runID that has no verdict yet, or nil.
func reviewingReviewer(pr *waveobj.PlanReviewStage, runID string) *waveobj.PlanReviewer {
	if pr.State != PlanReviewState_Reviewing || runID == "" {
		return nil
	}
	for i := range pr.Reviewers {
		if r := &pr.Reviewers[i]; r.RunID == runID && r.State == PlanReviewerState_Reviewing {
			return r
		}
	}
	return nil
}

// settlePlanReviewRound ends the round once no reviewer is still reviewing; it is the only place a round ends, so
// the round's event, wake and handoff go out once. The round passes when the reviewer that picks passed and every
// other passed or was lost: a lost second pass leaves the full reviewer's verdict on the same checklist. Otherwise
// it fails with the attributed findings of every reviewer, whole, for the lead to revise from.
func settlePlanReviewRound(ctx context.Context, g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) {
	if pr.State != PlanReviewState_Reviewing || len(pr.Reviewers) == 0 {
		return
	}
	var required *waveobj.PlanReviewer
	failed := false
	reviewers := make([]map[string]any, 0, len(pr.Reviewers))
	for i := range pr.Reviewers {
		r := &pr.Reviewers[i]
		switch {
		case r.State == PlanReviewerState_Reviewing:
			return
		case planReviewerPicks(r.Lens):
			required = r
		}
		failed = failed || r.State == PlanReviewerState_Failed
		reviewers = append(reviewers, map[string]any{"lens": r.Lens, "state": r.State, "text": r.Text})
	}
	passed := required != nil && required.State == PlanReviewerState_Passed && !failed
	pr.State, pr.Findings = PlanReviewState_Failed, mergedPlanReviewFindings(pr.Reviewers)
	if passed {
		pr.State, pr.Findings = PlanReviewState_Passed, passedPlanReviewSummary(required, pr.Reviewers)
		pr.PlanText, pr.SpecText, pr.Prior = "", "", nil
	}
	detail := map[string]any{"state": pr.State, "round": pr.Round, "findings": pr.Findings, "reviewers": reviewers}
	if picks := reviewerPicks(g); len(picks) > 0 {
		detail["picks"] = picks
	}
	round, findings, last, light := pr.Round, pr.Findings, PlanReviewLastRound(pr), planReviewRoundLight(pr.Reviewers)
	*afterCommit = append(*afterCommit, func() {
		appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindPlanReviewed, nil, detail)
		switch {
		case passed:
			PostQuiet(ctx, g.ChannelId, g.RunID, "plan review passed; workers are starting: "+flatLine(findings))
			handOffLead(ctx, g)
		case failed && light:
			PostWake(ctx, g.ChannelId, g.RunID, lightReviewFailedWake(findings, g.Autonomous))
		case failed && last && specDecidesPlanReview(g):
			PostWake(ctx, g.ChannelId, g.RunID, specPlanReviewFailedWake(round, findings))
		case failed:
			PostWake(ctx, g.ChannelId, g.RunID, planReviewFailedWake(round, findings, last, g.Autonomous))
		default:
			// no reviewer failed, so only the required one was lost: there are no findings, and the same plan goes again
			why := ""
			if required != nil {
				why = required.Text
			}
			if light {
				PostWake(ctx, g.ChannelId, g.RunID, lightReviewLostWake(why))
				return
			}
			PostWake(ctx, g.ChannelId, g.RunID, planReviewLostWake(round, why, last, g.Autonomous))
		}
	})
}

// passedPlanReviewSummary is a passed round's text: the required reviewer's summary, and each other reviewer that
// did not finish.
func passedPlanReviewSummary(required *waveobj.PlanReviewer, reviewers []waveobj.PlanReviewer) string {
	lines := []string{required.Text}
	for _, r := range reviewers {
		if r.State == PlanReviewerState_Lost {
			lines = append(lines, fmt.Sprintf("Did not finish: %s (%s).", PlanReviewLensTitle(r.Lens), r.Text))
		}
	}
	return strings.Join(lines, "\n")
}

// mergedPlanReviewFindings is a failed round's text: each failing reviewer's findings as a block attributed to its
// title, then a block naming the required reviewer if it was lost, the reviewers that passed, and the others that
// did not finish. Nothing is clipped or merged across reviewers: the lead dedups.
func mergedPlanReviewFindings(reviewers []waveobj.PlanReviewer) string {
	var blocks, tail, passed, lost []string
	for _, r := range reviewers {
		title := PlanReviewLensTitle(r.Lens)
		switch r.State {
		case PlanReviewerState_Failed:
			blocks = append(blocks, fmt.Sprintf("[%s] %s", title, r.Text))
		case PlanReviewerState_Passed:
			passed = append(passed, title)
		case PlanReviewerState_Lost:
			if planReviewerPicks(r.Lens) {
				tail = append(tail, fmt.Sprintf("[%s] did not finish: %s", title, r.Text))
			} else {
				lost = append(lost, fmt.Sprintf("Did not finish: %s (%s).", title, r.Text))
			}
		}
	}
	if len(passed) > 0 {
		tail = append(tail, "Passed: "+strings.Join(passed, ", ")+".")
	}
	tail = append(tail, lost...)
	if len(tail) > 0 {
		blocks = append(blocks, strings.Join(tail, "\n"))
	}
	return strings.Join(blocks, "\n\n")
}

// reviewerPicks are the models the plan reviewer set, read off the tasks, for the round's event.
func reviewerPicks(g *waveobj.TaskGroup) []wshrpc.DagModelPick {
	var out []wshrpc.DagModelPick
	for i := range g.Tasks {
		t := &g.Tasks[i]
		if t.ModelSource != waveobj.TaskModelSource_Reviewer {
			continue
		}
		model := PickModel_Lead
		if t.RunSpec.Runtime == LightPickRoute.Runtime && t.RunSpec.Model == LightPickRoute.Model {
			model = PickModel_Sonnet
		}
		out = append(out, wshrpc.DagModelPick{TaskId: t.ID, Model: model, Reason: t.PickReason})
	}
	return out
}

// postHandoffFn is PostHandoff, a var so tests can see which plan reviews hand the lead its compaction.
var postHandoffFn = PostHandoff

// SetPostHandoffForTest stubs the plan review's lead handoff for tests in other packages.
func SetPostHandoffForTest(fn func(ctx context.Context, channelId, runId string)) (restore func()) {
	old := postHandoffFn
	postHandoffFn = fn
	return func() { postHandoffFn = old }
}

// LeadWorkerORef is the tab oref of the worker driving the run's running phase, or "" when there is none.
// An orchestrator run has exactly one phase, so this is the lead. Empty is a normal answer (the lead
// exited, or the run is deferred).
func LeadWorkerORef(run *waveobj.Run) string {
	for i := range run.Phases {
		p := &run.Phases[i]
		if p.State == jarvis.PhaseState_Running && len(p.WorkerOrefs) > 0 {
			return p.WorkerOrefs[0]
		}
	}
	return ""
}

// handOffLead hands the dag's lead its compaction once the plan review cleared the plan. A run with no lead
// worker, a human-planned one, has nobody to compact, and a handoff queued for it would launch a lead.
func handOffLead(ctx context.Context, g *waveobj.TaskGroup) {
	owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
	if err != nil {
		log.Printf("dag %s: handoff after plan review: loading run %s: %v", g.OID, g.RunID, err)
		return
	}
	if LeadWorkerORef(owner) != "" {
		postHandoffFn(ctx, g.ChannelId, owner.ID)
	}
}

// AcceptPlanReview proceeds past a failed plan review on the human's word, or the lead's own call on an
// autonomous or spec run (specDecidesPlanReview), which reason records.
func AcceptPlanReview(ctx context.Context, dagID, reason string) error {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return fmt.Errorf("accept needs the human's reason for proceeding")
	}
	return mutatePlanReview(ctx, dagID, func(g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) error {
		if pr.State != PlanReviewState_Failed {
			return fmt.Errorf("the plan review is %s; accept proceeds past a failed one only", pr.State)
		}
		pr.State = PlanReviewState_Accepted
		// the docs serve only a next round, which an accept rules out
		pr.PlanText, pr.SpecText, pr.Prior = "", "", nil
		round := pr.Round
		*afterCommit = append(*afterCommit, func() {
			appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindPlanReviewed, nil, map[string]any{"state": PlanReviewState_Accepted, "round": round, "reason": reason})
			handOffLead(ctx, g)
		})
		return nil
	})
}

// PlanReviewReplaceable reports a dag whose proposal a resubmit replaces: its plan review failed and no task
// ever dispatched, so nothing has been built on the plan being revised.
func PlanReviewReplaceable(g *waveobj.TaskGroup) bool {
	if g.PlanReview == nil || g.PlanReview.State != PlanReviewState_Failed {
		return false
	}
	for i := range g.Tasks {
		if g.Tasks[i].RunID != "" || g.Tasks[i].State != TaskState_Pending || g.Tasks[i].Attempts != 0 {
			return false
		}
	}
	return true
}

// PlanReviewRoundsSpent is ReplacePlanReviewProposal's refusal of a replaceable dag whose review has run its last
// round, asked on its own so a submit can refuse before it touches the landing tree.
func PlanReviewRoundsSpent(g *waveobj.TaskGroup) error {
	pr := g.PlanReview
	if !PlanReviewLastRound(pr) {
		return nil
	}
	if g.Autonomous {
		return fmt.Errorf("the plan review failed %d rounds, the most it gets. %s", pr.Round, autonomousPastPlanReview)
	}
	if specDecidesPlanReview(g) {
		return fmt.Errorf("the plan review failed %d rounds, the most it gets. %s. When a finding does need the human, put it to them %s", pr.Round, jarvis.SpecPastPlanReview, proceedPastPlanReview)
	}
	return fmt.Errorf("the plan review failed %d rounds, the most it gets; put it to the human, and %s", pr.Round, proceedPastPlanReview)
}

// ReplacePlanReviewProposal puts a revised plan in place of one whose review failed, and opens the next
// review round on it. The run keeps its one dag; only the proposal changes. On the fast track there is no second
// round: a revision of jarvis.FastTrackMaxTasks tasks or fewer after a light reviewer's findings dispatches as the
// lead's amendment, after a lost light round it gets a fresh light round, and a larger one leaves the fast track
// for the full review's first round.
func ReplacePlanReviewProposal(ctx context.Context, dagID string, proposed *waveobj.TaskGroup) (*waveobj.TaskGroup, error) {
	if proposed.PlanPath == "" {
		return nil, fmt.Errorf("resubmit the revised plan as a plan file, so it is reviewed again")
	}
	var out *waveobj.TaskGroup
	err := mutatePlanReview(ctx, dagID, func(g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) error {
		if !PlanReviewReplaceable(g) {
			return fmt.Errorf("dag conflict: run %s's plan review is %s, so its dag can no longer be replaced", g.RunID, pr.State)
		}
		if err := PlanReviewRoundsSpent(g); err != nil {
			return err
		}
		// round 2's reviewer confirms round 1's findings against the lead's changes, and sees its picks
		prior := &waveobj.PlanReviewPrior{Findings: pr.Findings, PlanText: pr.PlanText, SpecText: pr.SpecText}
		for _, p := range reviewerPicks(g) {
			prior.Picks = append(prior.Picks, waveobj.PlanReviewPriorPick{TaskId: p.TaskId, Title: taskByID(g, p.TaskId).Label, Model: p.Model, Reason: p.Reason})
		}
		// the group keeps its workers setting and reviewer routes: the run sheet edits them on the group only, and the
		// proposal carries the run's launch snapshot
		g.Title, g.Parallelism, g.Tasks = proposed.Title, proposed.Parallelism, proposed.Tasks
		// the base was checked with the old commands; nothing has started, so the next tick checks it again
		if proposed.Check != g.Check || proposed.Setup != g.Setup {
			g.BaseCheck = nil
		}
		g.Verify, g.Setup, g.Check, g.Preamble = proposed.Verify, proposed.Setup, proposed.Check, proposed.Preamble
		g.FinalCmd, g.Prototype = proposed.FinalCmd, proposed.Prototype
		g.EffortOID, g.PlanPath, g.SpecPath = proposed.EffortOID, proposed.PlanPath, proposed.SpecPath
		wasFast := g.FastTrack
		g.FastTrack = wasFast && len(proposed.Tasks) <= jarvis.FastTrackMaxTasks
		if g.FastTrack && planReviewerFailed(pr.Reviewers) {
			keepPicksOnKeptTasks(g, prior.Picks)
			amendPastLightReview(ctx, g, pr, afterCommit)
			out = g
			return nil
		}
		// a fresh light round, or the full review's first: neither follows up on the light round
		if wasFast {
			prior = nil
		}
		// the finished round's reviewers stay on the dag for the Agent tree; every one has ended
		past := append(append([]waveobj.PlanReviewRound(nil), pr.PastRounds...), waveobj.PlanReviewRound{Round: pr.Round, Reviewers: pr.Reviewers})
		g.PlanReview = &waveobj.PlanReviewStage{State: PlanReviewState_Reviewing, Round: pr.Round + 1, Prior: prior, PastRounds: past}
		out = g
		return nil
	})
	return out, err
}

// keepPicksOnKeptTasks puts the failed light round's picks back on the amended plan's tasks that the lead kept: the
// same id and the same title, still with no Model line. The amendment dispatches with no further round, so without
// them every task would run on the lead's model. A renamed or new task is not the one picked, and keeps that default.
func keepPicksOnKeptTasks(g *waveobj.TaskGroup, picks []waveobj.PlanReviewPriorPick) {
	if !g.ReviewerPicks {
		return
	}
	var kept []wshrpc.DagModelPick
	for _, p := range picks {
		task := taskByID(g, p.TaskId)
		if task == nil || task.Label != p.Title || task.ModelSource == waveobj.TaskModelSource_Plan {
			continue
		}
		kept = append(kept, wshrpc.DagModelPick{TaskId: p.TaskId, Model: p.Model, Reason: p.Reason})
	}
	applyPicks(g, kept)
}

// planReviewerFailed reports a round in which a reviewer gave findings, as against one whose reviewers were lost.
func planReviewerFailed(reviewers []waveobj.PlanReviewer) bool {
	return slices.ContainsFunc(reviewers, func(r waveobj.PlanReviewer) bool { return r.State == PlanReviewerState_Failed })
}

// amendPastLightReview clears the plan to dispatch on the lead's amendment of a failed light round: the review
// reads accepted, marked Amended so no surface reads it as the human's word, and the round's reviewers stay.
func amendPastLightReview(ctx context.Context, g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) {
	pr.State, pr.Amended = PlanReviewState_Accepted, true
	// the docs serve only a next round, which the amendment rules out
	pr.PlanText, pr.SpecText, pr.Prior = "", "", nil
	round := pr.Round
	*afterCommit = append(*afterCommit, func() {
		appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindPlanReviewed, nil, map[string]any{"state": PlanReviewState_Accepted, "round": round, "amended": true})
		handOffLead(ctx, g)
	})
}

// mutatePlanReview changes a dag's plan review under the dag mutation lock, persists it, and then runs what
// fn queued for after the write.
func mutatePlanReview(ctx context.Context, dagID string, fn func(g *waveobj.TaskGroup, pr *waveobj.PlanReviewStage, afterCommit *[]func()) error) error {
	var afterCommit []func()
	err := withDagMutation(dagID, func() error {
		g, err := wstore.GetDag(ctx, dagID)
		if err != nil {
			return fmt.Errorf("loading dag: %w", err)
		}
		if g.PlanReview == nil {
			return fmt.Errorf("dag %s has no plan review", dagID)
		}
		if g.Status == DagStatus_Cancelled {
			return fmt.Errorf("dag %s is cancelled", dagID)
		}
		if err := fn(g, g.PlanReview, &afterCommit); err != nil {
			return err
		}
		RecomputeDagStatus(g)
		g.UpdatedTs = time.Now().UnixMilli()
		if err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
			*cur = *g
			return nil
		}); err != nil {
			return err
		}
		wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, g.OID))
		return nil
	})
	if err != nil {
		return err
	}
	for _, f := range afterCommit {
		f()
	}
	return nil
}

// planReviewOpen reports a plan review whose reviewer is still at work.
func planReviewOpen(g *waveobj.TaskGroup) bool {
	return g.PlanReview != nil && g.PlanReview.State == PlanReviewState_Reviewing
}
