// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"text/tabwriter"
	"time"
	"unicode/utf8"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var jarvisDagCmd = &cobra.Command{
	Use:   "dag",
	Short: "orchestration engine: submit/steer a task DAG",
	Args:  cobra.NoArgs,
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

// dagOneDagPerRunNote states the constraint a lead hits at the moment it submits — after the
// planning cost is already spent. Stating it in help is the cheap half of the fix: a lead that
// reads it while planning never proposes the two-phase import the engine refuses.
const dagOneDagPerRunNote = `

A run holds exactly one dag for its whole lifetime: the first submission wins and a later,
differing one is rejected as a dag conflict. There is no multi-phase import, so a plan that
does not fit in one dag must be split across two runs. A round after the final stage finishes (a fix
for a failure, or a finished run's in-goal leftovers) extends the same dag instead: --round appends
the fix plan's tasks.`

// dagSubmitReplyNote says what a submit prints, so a lead never reads silence as a review in progress.
const dagSubmitReplyNote = `

A submit that lands prints the dag and, for a reviewed plan, its plan review line (state and round). When
wavesrv's reply does not come back in time, the submit reads the dag again and says whether the plan landed (do
not resend), did not land (resending is safe), or that it cannot tell (check ` + "`wsh jarvis dag status`" + ` first).`

// dagSpecPath resolves --spec to an absolute path. A spec is committed with the plan it produced, so it is
// only accepted beside --plan.
func dagSpecPath(planPath, spec string) (string, error) {
	if spec == "" {
		return "", nil
	}
	if planPath == "" {
		return "", fmt.Errorf("pass --spec with --plan")
	}
	return filepath.Abs(spec)
}

// dagSubmitData is what `dag submit` sends for its flags.
func dagSubmitData(cmd *cobra.Command) (wshrpc.CommandDagSubmitData, error) {
	plan, _ := cmd.Flags().GetString("plan")
	if plan == "" {
		return wshrpc.CommandDagSubmitData{}, fmt.Errorf("--plan <plan.md> is required")
	}
	// wavesrv parses the file and does not share this process's cwd
	planPath, err := filepath.Abs(plan)
	if err != nil {
		return wshrpc.CommandDagSubmitData{}, err
	}
	spec, _ := cmd.Flags().GetString("spec")
	specPath, err := dagSpecPath(planPath, spec)
	if err != nil {
		return wshrpc.CommandDagSubmitData{}, err
	}
	round, _ := cmd.Flags().GetBool("round")
	granted, _ := cmd.Flags().GetString("granted")
	if granted != "" && !round {
		return wshrpc.CommandDagSubmitData{}, fmt.Errorf("--granted goes with --round")
	}
	channelId, runId, err := dagIds(cmd, dagSubmitTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagSubmitData{}, err
	}
	return wshrpc.CommandDagSubmitData{
		ChannelId: channelId, RunId: runId, PlanPath: planPath, SpecPath: specPath, Round: round, Granted: granted,
	}, nil
}

// a submit for a run landing on its own branch runs the plan's Setup in that tree before it answers
var dagSubmitTimeoutMs = int64((orchestrate.SetupTimeout + 20*time.Second) / time.Millisecond)

var dagSubmitCmd = &cobra.Command{
	Use:     "submit --plan <plan.md>",
	Short:   "validate and submit a plan file as this run's DAG",
	Long:    "Validate and submit a plan file as this run's DAG.\n\n" + jarvis.PlanFormat + dagOneDagPerRunNote + dagSubmitReplyNote,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagSubmitData(cmd)
		if err != nil {
			return err
		}
		out, err := runDagSubmit(data)
		if err != nil {
			return err
		}
		fmt.Println(out)
		return nil
	},
}

// readRunDag returns the run's dag, nil while it has none. A var so a test can stand in for wavesrv.
var readRunDag = func(channelId, runId string) (*waveobj.TaskGroup, error) {
	rtn, err := wshclient.DagStatusCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: channelId, RunId: runId}, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
	if err != nil {
		if strings.Contains(err.Error(), wshrpc.DagErrRunHasNoDag) {
			return nil, nil
		}
		return nil, err
	}
	return rtn.Group, nil
}

// sendDagSubmit is the submit call. A var so a test can stand in for wavesrv.
var sendDagSubmit = func(data wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) {
	return wshclient.DagSubmitCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagSubmitTimeoutMs})
}

// runDagSubmit sends the submit and returns what to print. The dag is read first, so that a submit whose reply never
// came back can be told apart from one that never landed by reading it again: a bare timeout left a lead believing a
// resubmit was under review when nothing had been sent (run 1409ee43).
func runDagSubmit(data wshrpc.CommandDagSubmitData) (string, error) {
	before, err := readRunDag(data.ChannelId, data.RunId)
	if err != nil {
		return "", fmt.Errorf("reading the dag before submitting (nothing was sent): %w", err)
	}
	g, err := sendDagSubmit(data)
	if err == nil {
		return dagSubmittedLines(g, data.Round), nil
	}
	if !submitOutcomeUnknown(err) {
		return "", err
	}
	after, rerr := readRunDag(data.ChannelId, data.RunId)
	waited := fmt.Sprintf("dag submit got no reply within %s (%v)", compactDur(dagSubmitTimeoutMs), err)
	if rerr != nil {
		return "", fmt.Errorf("%s, and reading the dag again failed (%v), so wsh cannot tell whether the plan landed; run `wsh jarvis dag status` before resending", waited, rerr)
	}
	landed, known, state := dagSubmitLanded(before, after, data.Round)
	switch {
	case !known:
		return "", fmt.Errorf("%s, and wsh cannot tell whether the plan landed: %s; run `wsh jarvis dag status` before resending", waited, state)
	case landed:
		return fmt.Sprintf("%s, but the plan landed; do not resend\n%s", waited, dagSubmittedLines(after, data.Round)), nil
	}
	return "", fmt.Errorf("%s, and the plan did not land: %s. Nothing changed, so resending the same command is safe", waited, state)
}

// submitOutcomeUnknown is a submit error after which the plan may or may not have landed: the reply did not come back
// in time, or wavesrv's own deadline cut the submit off partway.
func submitOutcomeUnknown(err error) bool {
	return wshutil.IsTimeoutErr(err) || strings.Contains(err.Error(), context.DeadlineExceeded.Error())
}

// dagSubmitLanded compares the run's dag before and after a submit whose reply never came, by what that submit
// changes: a first submit creates the dag, a resubmit after a failed plan review opens the next review round, or on
// the fast track dispatches as the lead's amendment, and a fix round adds tasks. known is false when the dag already
// held a plan the submit could not replace, which a resend either matches (and changes nothing) or conflicts with.
// state says what the dag shows.
func dagSubmitLanded(before, after *waveobj.TaskGroup, round bool) (landed, known bool, state string) {
	switch {
	case after == nil:
		return false, true, "the run still holds no dag"
	case before == nil:
		return true, true, ""
	case round:
		return len(after.Tasks) > len(before.Tasks), true, fmt.Sprintf("the dag still has its %d tasks", len(before.Tasks))
	case orchestrate.PlanReviewReplaceable(before):
		if apr := after.PlanReview; apr != nil && (apr.Round > before.PlanReview.Round || apr.Amended) {
			return true, true, ""
		}
		return false, true, fmt.Sprintf("its plan review is still round %d, failed", before.PlanReview.Round)
	}
	return false, false, fmt.Sprintf("the dag already held a plan before this submit (status %s)", after.Status)
}

// dagSubmittedLines is what a submit that landed prints: the dag's shape and, for a reviewed plan, where its review
// stands, so the lead knows a reviewer is at work before it waits on one. A fix round is not plan-reviewed.
func dagSubmittedLines(g *waveobj.TaskGroup, round bool) string {
	out := fmt.Sprintf("dag %s submitted (%d tasks, %d lanes, longest chain %d, parallelism %d)", g.ID, len(g.Tasks), len(jarvis.Lanes(g.Tasks)), jarvis.LongestChain(g.Tasks), g.Parallelism)
	if pr := planReviewLine(g.PlanReview, time.Now().UnixMilli()); pr != "" && !round {
		out += "\n" + pr
	}
	return out
}

var dagStatusCmd = &cobra.Command{
	Use:     "status [task-id]",
	Short:   "print a per-task status digest (state, stall/ask signal, next action); with a task id, that task only",
	Args:    cobra.MaximumNArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
		if err != nil {
			return err
		}
		rtn, err := wshclient.DagStatusCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: channelId, RunId: runId}, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
		if err != nil {
			return err
		}
		lines := dagStatusLines(rtn, time.Now().UnixMilli())
		if len(args) == 1 {
			if lines, err = dagTaskStatusLines(rtn, time.Now().UnixMilli(), args[0]); err != nil {
				return err
			}
		}
		for _, line := range lines {
			fmt.Println(line)
		}
		return nil
	},
}

// dagStatusLines renders the shared digest: header counts and per-task action/signal come from the
// backend's typed digest, never re-derived from task state locally.
func dagStatusLines(rtn *wshrpc.CommandDagStatusRtnData, now int64) []string {
	g := rtn.Group
	d := rtn.Digest
	if g == nil {
		return []string{"dag status unavailable"}
	}
	line := fmt.Sprintf("dag %s  status=%s  tasks=%d/%d  failures=%d  parallelism=%d",
		g.ID, g.Status, d.Counts.Done, d.Counts.Total, g.Failures, g.Parallelism)
	lines := []string{line}
	if pr := planReviewLine(g.PlanReview, now); pr != "" {
		lines = append(lines, pr)
	}
	lines = append(append(lines, reportLine(d)), usageLines(d.Report.Usage)...)
	if len(d.Report.Commits) > 0 {
		landed := make([]string, len(d.Report.Commits))
		for i, c := range d.Report.Commits {
			landed[i] = c.TaskId + " " + c.Commit[:min(7, len(c.Commit))]
		}
		lines = append(lines, "landed  "+strings.Join(landed, ", "))
	}
	// the run-end report is written from this section, so each reviewer's caveat is here whole
	for _, n := range d.Report.UnverifiedNotes {
		lines = append(lines, fmt.Sprintf("unverified  %s: %s", n.TaskId, flatText(n.Text)))
	}
	lines = append(lines, finalLines(d.Final)...)
	if len(g.Tasks) == 0 {
		return lines
	}
	return append(lines, taskLines(rtn, now, g.Tasks)...)
}

// dagTaskStatusLines is one task's part of dag status, under the dag's own line: a wake names one task, so the lead
// reads that task, not every task's output again.
func dagTaskStatusLines(rtn *wshrpc.CommandDagStatusRtnData, now int64, taskID string) ([]string, error) {
	g := rtn.Group
	if g == nil {
		return nil, fmt.Errorf("dag status unavailable")
	}
	for _, t := range g.Tasks {
		if t.ID == taskID {
			head := fmt.Sprintf("dag %s  status=%s", g.ID, g.Status)
			return append([]string{head}, taskLines(rtn, now, []waveobj.TaskNode{t})...), nil
		}
	}
	return nil, fmt.Errorf("no task %q in dag %s", taskID, g.ID)
}

// taskLines renders tasks from the digest: a row each, then the failures the lead fixes from, then its account of
// the work, then what the human typed to a worker.
func taskLines(rtn *wshrpc.CommandDagStatusRtnData, now int64, tasks []waveobj.TaskNode) []string {
	d := rtn.Digest
	taskDigestByID := map[string]wshrpc.DagTaskDigest{}
	for _, td := range d.Tasks {
		taskDigestByID[td.TaskId] = td
	}
	stateByID := map[string]string{}
	if rtn.Group != nil {
		for _, gt := range rtn.Group.Tasks {
			stateByID[gt.ID] = gt.State
		}
	}
	var lines []string
	var buf strings.Builder
	w := tabwriter.NewWriter(&buf, 0, 4, 2, ' ', 0)
	for _, t := range tasks {
		td, ok := taskDigestByID[t.ID]
		if !ok {
			continue
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n", t.ID, t.State, taskSignalWithHolder(t.State, td, stateByID[td.MergeHeldBy], now), strings.Join(td.HumanActions, ","), t.Label)
	}
	w.Flush()
	if rows := strings.TrimSuffix(buf.String(), "\n"); rows != "" {
		lines = append(lines, strings.Split(rows, "\n")...)
	}
	// the lead fixes a failed Verify from its output, so the whole kept tail is printed
	for _, t := range tasks {
		if t.State == orchestrate.TaskState_VerifyFailed && t.VerifyError != "" {
			lines = append(lines, fmt.Sprintf("%s verify failed: %s", t.ID, t.VerifyError))
		}
		// why the task failed, a worker's exit code and last terminal lines among it: the lead retries or forwards from this
		if td := taskDigestByID[t.ID]; t.State == orchestrate.TaskState_Failed && td.FailureDetail != "" {
			lines = append(lines, fmt.Sprintf("%s failed (%s): %s", t.ID, t.LastFailureKind, td.FailureDetail))
		}
		// a refused merge wakes the lead here, so git's own words have to be here too
		if t.MergeError != "" {
			lines = append(lines, fmt.Sprintf("%s merge refused (attempt %d): %s", t.ID, t.MergeFailures, t.MergeError))
		}
	}
	// what each task did and how its review went: the lead's account of the work, not just its state
	shown := map[string]bool{}
	for _, t := range tasks {
		shown[t.ID] = true
		td, ok := taskDigestByID[t.ID]
		if !ok {
			continue
		}
		if len(td.ReportSections) > 0 {
			lines = append(lines, reportPresenceLine(t.ID, td.ReportSections))
		}
		if td.ReviewNote != "" {
			lines = append(lines, reviewLine(t.ID, td))
		}
		if td.ReviewUnverified != "" {
			lines = append(lines, fmt.Sprintf("%s unverified: %s", t.ID, flatText(td.ReviewUnverified)))
		}
	}
	// nothing wakes the lead for what the human typed to a worker, so this is where it learns of it
	for _, told := range d.Told {
		if shown[told.TaskId] {
			lines = append(lines, fmt.Sprintf("%s the human told this worker %s ago: %s", told.TaskId, durOrZero(now-told.Ts), strings.Join(strings.Fields(told.Text), " ")))
		}
	}
	return lines
}

// reportPresenceLine tells the lead which parts of a worker's report have something in them and how to read
// them. The sections themselves are pulled, never printed here.
func reportPresenceLine(taskID string, sections []string) string {
	what := "done only"
	if sections[0] == jarvis.ReportKeyUnstructured {
		what = jarvis.ReportKeyUnstructured
	} else if sections[0] != jarvis.ReportKeyDone {
		what = strings.ReplaceAll(strings.Join(sections, ", "), "-", " ")
	}
	return fmt.Sprintf("%s report: %s (wsh jarvis dag report %s)", taskID, what, taskID)
}

// planReviewFindingsRunes is how much of a failed review's findings the status line quotes; `dag planreview findings`
// prints them whole.
const planReviewFindingsRunes = 240

// planReviewLine says where the dag's plan review stands. The dag's status reads plan-review both while a reviewer
// works and after it failed, so this line is what tells a failed review, waiting on the lead, from one in progress.
func planReviewLine(pr *waveobj.PlanReviewStage, now int64) string {
	if pr == nil {
		return ""
	}
	head := fmt.Sprintf("plan review  %s  round=%d", pr.State, pr.Round)
	switch pr.State {
	case orchestrate.PlanReviewState_Reviewing:
		var started int64
		var reviewers []string
		for _, r := range pr.Reviewers {
			if r.StartedTs > 0 && (started == 0 || r.StartedTs < started) {
				started = r.StartedTs
			}
			reviewers = append(reviewers, orchestrate.PlanReviewLensTitle(r.Lens)+" "+r.State)
		}
		if started > 0 {
			head += "  for " + durOrZero(now-started)
		}
		if len(reviewers) > 0 {
			head += "  reviewers: " + strings.Join(reviewers, " · ")
		}
		return head + "  the reviewers are at work; the round's verdict wakes the lead"
	case orchestrate.PlanReviewState_Failed:
		next := "waiting on the lead's revised submit"
		switch {
		case orchestrate.PlanReviewRoundLight(pr) && slices.ContainsFunc(pr.Reviewers, func(r waveobj.PlanReviewer) bool { return r.State == orchestrate.PlanReviewerState_Failed }):
			// a lost light round has no failed reviewer: its resubmit opens a fresh light review, so it keeps the default
			next = "the light review; waiting on the lead's amended submit, which dispatches"
		case orchestrate.PlanReviewLastRound(pr):
			next = "the last round; waiting on the lead to put it to the human"
		}
		return head + "  " + next + ": " + compactText(flatText(pr.Findings), planReviewFindingsRunes)
	case orchestrate.PlanReviewState_Accepted:
		if pr.Amended {
			return head + "  the light review failed, then the lead amended the plan and it dispatched"
		}
		// on a spec's run the lead may accept on its own call (jarvis.SpecPastPlanReview); the run's events hold the reason
		return head + "  failed, then accepted by the lead"
	}
	return head
}

// finalLines is the final stage: its state and round, where its output went, and what it found. The lead's fix
// plan and its report are written from these, so each reason and a failure's output are printed whole.
func finalLines(f *waveobj.FinalStage) []string {
	if f == nil {
		return nil
	}
	state := f.State
	if state == "" {
		state = "pending"
	}
	head := fmt.Sprintf("final   %s  round=%d", state, f.Round)
	if f.Step != "" {
		head += fmt.Sprintf("  step=%s (%s)", f.Step, time.Since(time.UnixMilli(f.StepTs)).Round(time.Second))
	}
	if f.Commit != "" {
		head += "  commit=" + f.Commit[:min(7, len(f.Commit))]
	}
	if f.OutDir != "" {
		head += "  out=" + f.OutDir
	}
	lines := []string{head}
	for _, r := range f.Unverified {
		lines = append(lines, "final unverified: "+r)
	}
	if f.Detail != "" {
		lines = append(lines, "final failed: "+f.Detail)
	}
	return lines
}

// reviewLine is a task's latest review as one line: verdict, failed rounds, and what the reviewer said.
func reviewLine(taskID string, td wshrpc.DagTaskDigest) string {
	head := "review"
	if td.ReviewVerdict != "" {
		head += " " + td.ReviewVerdict
	}
	if td.ReviewRound > 0 {
		head += fmt.Sprintf(" (failed rounds %d)", td.ReviewRound)
	}
	line := fmt.Sprintf("%s %s: %s", taskID, head, flatText(td.ReviewNote))
	if td.ReviewDownstream != "" {
		line += " · later tasks: " + flatText(td.ReviewDownstream)
	}
	return line
}

func flatText(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// taskSignal is a task row's "what is happening here" column: its pending question, a running Verify's
// age and latest line, or how long a worker has been silent. Every value is the digest's, formatted here
// and never re-derived from task state.
func taskSignal(state string, td wshrpc.DagTaskDigest, now int64) string {
	return taskSignalWithHolder(state, td, "", now)
}

// taskSignalWithHolder is taskSignal for a row that may be a held merge tip: holderState is the state of the task
// the tip waits on, "" if unknown.
func taskSignalWithHolder(state string, td wshrpc.DagTaskDigest, holderState string, now int64) string {
	switch {
	case td.AskSummary != "":
		return "ask: " + compactText(td.AskSummary, 60)
	case td.VerifyStartedTs > 0:
		return verifySignal(td, now)
	case td.Suspect != "":
		return "stuck? " + compactText(td.Suspect, 80)
	case td.FreshnessTs > 0 && (state == orchestrate.TaskState_Running || state == orchestrate.TaskState_Stalled):
		return workerSignal(td, now)
	case td.MergeState == "ready":
		return mergeGateSignal(td, now)
	case td.MergeState == "held":
		return mergeHeldSignal(td.MergeHeldBy, holderState)
	case td.HeldReason != "":
		// a ready task the worker cap or memory holds back reads pending; the reason was only in the server log
		return "held: " + td.HeldReason
	}
	return ""
}

// mergeHoldReason words why a held tip waits, by the holder's state (the cockpit's MERGE_HOLD_REASON).
var mergeHoldReason = map[string]string{
	orchestrate.TaskState_Verifying:    "Verify",
	orchestrate.TaskState_VerifyFailed: "failed Verify",
	orchestrate.TaskState_BlockedMerge: "merge conflict",
}

func mergeHeldSignal(holder, holderState string) string {
	reason, ok := mergeHoldReason[holderState]
	if !ok {
		return "merge held"
	}
	return "merge held: waits on " + holder + "'s " + reason
}

// workerSignal is how long the worker has been silent, and whether it is running a command meanwhile: a foreground
// test writes no transcript, so silence alone read as "idle" while the worker was busy.
func workerSignal(td wshrpc.DagTaskDigest, now int64) string {
	head := "idle " + compactDur(now-td.FreshnessTs)
	if td.Busy {
		head = "running a command " + compactDur(now-td.FreshnessTs)
	}
	if td.LatestTool != "" {
		head += " · " + compactText(td.LatestTool, 60)
	}
	return head
}

// verifySignal is a running Verify's age and its latest output line. Verify runs outside a block, so
// there is no terminal to watch: this row is the only progress it reports.
func verifySignal(td wshrpc.DagTaskDigest, now int64) string {
	var parts []string
	if age := compactDur(now - td.VerifyStartedTs); age != "" {
		parts = append(parts, age)
	}
	if td.VerifyLastLine != "" {
		parts = append(parts, compactText(td.VerifyLastLine, 60))
	}
	return strings.Join(parts, " · ")
}

// mergeGateSignal is how long a finished lane has waited to land. The digest carries the gate's clock, so this
// row and the cockpit's agree; a gate whose done event was pruned has none and shows no age.
func mergeGateSignal(td wshrpc.DagTaskDigest, now int64) string {
	if td.MergeGateTs > 0 {
		if age := compactDur(now - td.MergeGateTs); age != "" {
			return "merge waiting " + age
		}
	}
	return "merge waiting"
}

// reportLine carries what the lead's run-end report is written from.
func reportLine(d wshrpc.DagStatusDigest) string {
	line := fmt.Sprintf("report  elapsed=%s  workers=%s  commits=%d  answered=%d  forwarded=%d",
		durOrZero(d.Durations.ElapsedMs), durOrZero(d.Report.WorkerMs), len(d.Report.Commits), d.Report.Answered, d.Report.Forwarded)
	if d.Report.Unverified {
		line += "  unverified"
	}
	return line
}

// usageLabels names a role's total where the plain role name reads wrong: there is one lead but many workers.
var usageLabels = map[string]string{jarvis.UsageRole_Worker: "workers", jarvis.UsageRole_Reviewer: "reviewers"}

// usageLines is the dag's token total per role, then each task's per role, in the order the rows came.
func usageLines(rows []waveobj.UsageRow) []string {
	if len(rows) == 0 {
		return nil
	}
	lines := []string{"usage   " + usageTotals(rows, usageLabels)}
	var tasks []string
	byTask := map[string][]waveobj.UsageRow{}
	for _, r := range rows {
		if r.TaskId == "" {
			continue
		}
		if _, ok := byTask[r.TaskId]; !ok {
			tasks = append(tasks, r.TaskId)
		}
		byTask[r.TaskId] = append(byTask[r.TaskId], r)
	}
	for _, id := range tasks {
		lines = append(lines, fmt.Sprintf("%s usage: %s", id, usageTotals(byTask[id], nil)))
	}
	return lines
}

// usageTotals is "lead 1.2M · workers 3.4M", roles in the order they first appear. An unreadable transcript
// is counted rather than read as zero tokens spent.
func usageTotals(rows []waveobj.UsageRow, labels map[string]string) string {
	var roles []string
	totals := map[string]int{}
	missing := 0
	for _, r := range rows {
		if _, ok := totals[r.Role]; !ok {
			roles = append(roles, r.Role)
		}
		totals[r.Role] += jarvis.UsageTokens(r)
		if r.Missing {
			missing++
		}
	}
	parts := make([]string, len(roles))
	for i, role := range roles {
		label := role
		if l, ok := labels[role]; ok {
			label = l
		}
		parts[i] = label + " " + compactTokens(totals[role])
	}
	line := strings.Join(parts, " · ")
	if missing > 0 {
		line += fmt.Sprintf("  (%d unreadable)", missing)
	}
	return line
}

// compactTokens renders a token count the way the cockpit does (formatTokens in agentsviewmodel.ts).
func compactTokens(n int) string {
	switch {
	case n >= 1_000_000:
		return fmt.Sprintf("%.1fM", float64(n)/1_000_000)
	case n >= 1_000:
		return fmt.Sprintf("%dk", (n+500)/1_000)
	}
	return strconv.Itoa(n)
}

func durOrZero(ms int64) string {
	if s := compactDur(ms); s != "" {
		return s
	}
	return "0s"
}

// compactDur renders a millisecond span as the shortest readable form ("45s", "2m3s", "1h2m").
func compactDur(ms int64) string {
	if ms <= 0 {
		return ""
	}
	d := time.Duration(ms) * time.Millisecond
	switch {
	case d < time.Minute:
		return fmt.Sprintf("%ds", int(d/time.Second))
	case d < time.Hour:
		m := int(d / time.Minute)
		if s := int((d % time.Minute) / time.Second); s > 0 {
			return fmt.Sprintf("%dm%ds", m, s)
		}
		return fmt.Sprintf("%dm", m)
	case d < 24*time.Hour:
		h := int(d / time.Hour)
		if m := int((d % time.Hour) / time.Minute); m > 0 {
			return fmt.Sprintf("%dh%dm", h, m)
		}
		return fmt.Sprintf("%dh", h)
	default:
		return fmt.Sprintf("%dd%dh", int(d/(24*time.Hour)), int((d%(24*time.Hour))/time.Hour))
	}
}

// compactText truncates rune-wise with an ellipsis to n runes.
func compactText(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n-1]) + "…"
}

// dagRpcTimeoutMs is a dag command's budget for its own call to wavesrv.
const dagRpcTimeoutMs = 10_000

// dagMergeTimeoutMs covers a merge, which runs git in the landing tree before it answers.
const dagMergeTimeoutMs = 60_000

// dagIds returns the --channel/--runid flags, falling back to the caller's own run context when the
// lead runs the command from its own session (the engine never injects the ids, so the lead must not
// need to know them). A fallback that resolves nothing is an error — the command cannot target a dag.
// timeoutMs is the budget of the call the ids are for: a lookup on a tighter one failed a submit before it
// was sent (run 1409ee43), so a lookup failure names its step and says nothing was sent.
func dagIds(cmd *cobra.Command, timeoutMs int64) (string, string, error) {
	channelId, _ := cmd.Flags().GetString("channel")
	runId, _ := cmd.Flags().GetString("runid")
	if channelId != "" && runId != "" {
		return channelId, runId, nil
	}
	if RpcClient == nil {
		return "", "", fmt.Errorf("--channel/--runid required outside a wave session")
	}
	rtn, err := lookupRunCtx(timeoutMs)
	if err != nil {
		return "", "", fmt.Errorf("resolving this session's run (nothing was sent): %w", err)
	}
	if rtn.RunId == "" {
		return "", "", fmt.Errorf("no run context for this block; pass --channel/--runid explicitly")
	}
	return rtn.ChannelId, rtn.RunId, nil
}

// lookupRunCtx asks wavesrv for the run owning the caller's block. A var so a test can stand in for wavesrv.
var lookupRunCtx = func(timeoutMs int64) (*wshrpc.CommandJarvisCtxRtnData, error) {
	oref, err := callerBlockORef()
	if err != nil {
		return nil, fmt.Errorf("resolving block: %w", err)
	}
	return wshclient.JarvisCtxCommand(RpcClient, wshrpc.CommandJarvisCtxData{BlockORef: oref.String()}, &wshrpc.RpcOpts{Timeout: timeoutMs})
}

// callerBlockORef is the --block arg, or else the caller's own block. That one comes from the env: wavesrv resolves
// "this" to the same block, and asking it was one more call, on a 2s budget.
func callerBlockORef() (*waveobj.ORef, error) {
	if blockId := os.Getenv("WAVETERM_BLOCKID"); blockArg == "" && blockId != "" {
		oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
		return &oref, nil
	}
	return resolveBlockArg()
}

// dagDoneLines is the one line a dag command prints on success: what it recorded and what happens next. A silent
// success reads the same as doing nothing, and a caller that resends a verdict or an answer is not harmless (run
// 6c7652be). {task} is the command's task id.
var dagDoneLines = map[string]string{
	"approve":           "task {task} approved; the engine lands or dispatches it on its next tick",
	"retry":             "task {task} re-queued; a fresh worker starts when a slot is free",
	"escalate":          "task {task} re-queued on the chosen model; a fresh worker starts when a slot is free",
	"skip":              "task {task} skipped; a reviewer or stalled worker it had is stopped, its work never lands, and the rest of the run goes on",
	"stop":              "task {task} stopped; its worker's tab is closed and nothing retries it until you retry, escalate or skip it",
	"cancel":            "the whole run is cancelled, not just the task named: every worker and reviewer stops and their worktrees are cleaned up (to drop one task and let the run go on, use `wsh jarvis dag skip <task>`)",
	"retry-cleanup":     "task {task}'s worktree cleanup retried; `wsh jarvis dag status` shows whether it cleared",
	"forward":           "task {task} forwarded; it waits on the human in the cockpit",
	"amend":             "note added to task {task}; its worker's prompt carries it",
	"tell":              "message typed into task {task}'s terminal",
	"sendback":          "task {task} sent back; a worker takes it again",
	"answer":            "answer delivered to task {task}",
	"merge":             "task {task} merge requested; `wsh jarvis dag status` shows whether it landed or is blocked on a conflict",
	"review-pass":       "review pass recorded; the engine merges the task. Ending this session",
	"review-fail":       "review fail recorded; the lead gets the findings. Ending this session",
	"planreview-pass":   "plan review pass recorded; the round passes once every reviewer has. Ending this session",
	"planreview-fail":   "plan review fail recorded; the lead revises the plan. Ending this session",
	"planreview-accept": "plan review accepted; the engine dispatches the first tasks",
	"final-pass":        "final pass recorded; the run completes. Ending this session",
	"final-fail":        "final fail recorded; the lead gets the defects. Ending this session",
}

func dagDoneLine(action, taskID string) string {
	return strings.ReplaceAll(dagDoneLines[action], "{task}", taskID)
}

// dagActionRpc sends one dag action. A var so a test can stand in for wavesrv.
var dagActionRpc = func(data wshrpc.CommandDagActionData, timeoutMs int64) error {
	return wshclient.DagActionCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: timeoutMs})
}

// sendLeadAction sends an action the lead's CLI issues, stamped as the lead's so the run's events tell it
// from the human's own retry, skip or escalate in the cockpit.
func sendLeadAction(data wshrpc.CommandDagActionData, timeoutMs int64) error {
	data.By = wshrpc.DagActionBy_Lead
	return dagActionRpc(data, timeoutMs)
}

// detachedDagActions are the actions wavesrv runs on a context of its own (orchestrate.ActForCaller): one it received
// finishes after its caller timed out. tell, cancel, retry-cleanup and forward stay on the call's context.
var detachedDagActions = map[string]bool{
	"approve": true, "retry": true, "skip": true, "stop": true, "escalate": true, "amend": true, "sendback": true,
}

// dagLateError is the error of a lead's task action whose reply never came, when the action is one wavesrv still
// finishes. It waits on the dag lock, which a tick can hold past the call's budget, and wakes the lead if it then
// fails; a bare timeout read as "did not happen" and the lead re-ran it. Any other error stays as it came.
func dagLateError(action, taskID string, timeoutMs int64, err error) error {
	if err == nil || !detachedDagActions[action] || !submitOutcomeUnknown(err) {
		return err
	}
	return fmt.Errorf("dag %s %s got no reply within %s (%v); wavesrv finishes a request it received once the engine frees the dag, and wakes you if it fails: check with `wsh jarvis dag status %s` rather than re-running it", action, taskID, compactDur(timeoutMs), err, taskID)
}

func dagAction(action string) *cobra.Command {
	return dagActionWithin(action, dagRpcTimeoutMs)
}

func dagActionWithin(action string, timeoutMs int64) *cobra.Command {
	return &cobra.Command{
		Use:     fmt.Sprintf("%s <task-id>", action),
		Short:   fmt.Sprintf("dag action: %s", action),
		Args:    cobra.ExactArgs(1),
		PreRunE: preRunSetupRpcClient,
		RunE: func(cmd *cobra.Command, args []string) error {
			channelId, runId, err := dagIds(cmd, timeoutMs)
			if err != nil {
				return err
			}
			if err := sendLeadAction(wshrpc.CommandDagActionData{
				ChannelId: channelId, RunId: runId, TaskId: args[0], Action: action,
			}, timeoutMs); err != nil {
				return dagLateError(action, args[0], timeoutMs, err)
			}
			fmt.Println(dagDoneLine(action, args[0]))
			return nil
		},
	}
}

// dagSkipCmd is how a lead drops one task and lets the run go on; cancel ends the whole run.
func dagSkipCmd() *cobra.Command {
	c := dagAction("skip")
	c.Short = "drop one task and let the run go on: a reviewer or stalled worker stops and the task's work never lands"
	c.Long = "Drop one task that has not landed: pending, ready, stalled, under review, review-failed or failed. Its\n" +
		"reviewer or stalled worker stops, its commits come off its lane (saved to a recovery patch), and the rest of\n" +
		"the run goes on as for any skipped task; the final stage still runs. A running task is stopped first with\n" +
		"`wsh jarvis dag stop <task-id>`, then skipped. A task that is done, merging or blocked on a merge cannot be\n" +
		"skipped. To end the whole run, use `wsh jarvis dag cancel`."
	return c
}

// dagCancelCmd cancels the whole run whichever task id it is given (run e5c81d8f: `dag cancel t-6` cancelled every
// worker and reviewer, not t-6). The id stays a required argument, so no existing call changes; the help says what
// it does with it.
func dagCancelCmd() *cobra.Command {
	c := dagAction("cancel")
	c.Short = "cancel the whole run, not one task: every worker and reviewer stops (to drop one task, use skip)"
	c.Long = "Cancel the whole run: every worker and reviewer stops, their worktrees are cleaned up and the final stage\n" +
		"never runs. The task id is required but ignored: it does not cancel only that task. To drop one task and\n" +
		"let the run go on, use `wsh jarvis dag skip <task-id>`."
	return c
}

func dagEscalateData(cmd *cobra.Command, args []string) (wshrpc.CommandDagActionData, error) {
	channelID, runID, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	model, _ := cmd.Flags().GetString("model")
	if model == "" {
		return wshrpc.CommandDagActionData{}, fmt.Errorf("--model is required")
	}
	runtime, _ := cmd.Flags().GetString("runtime")
	return wshrpc.CommandDagActionData{
		ChannelId: channelID,
		RunId:     runID,
		TaskId:    args[0],
		Action:    "escalate",
		Model:     model,
		Runtime:   runtime,
	}, nil
}

var dagEscalateCmd = &cobra.Command{
	Use:     "escalate <task-id>",
	Short:   "re-queue a failed or stalled task on a chosen model (one judged hop)",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagEscalateData(cmd, args)
		if err != nil {
			return err
		}
		if err := sendLeadAction(data, dagRpcTimeoutMs); err != nil {
			return dagLateError(data.Action, data.TaskId, dagRpcTimeoutMs, err)
		}
		fmt.Println(dagDoneLine(data.Action, data.TaskId))
		return nil
	},
}

var dagMergeCmd = &cobra.Command{
	Use:   "merge <task-id>",
	Short: "squash-merge a finished task's worktree back into the project branch",
	Long: "Squash-merge a finished task's worktree back into the project branch. On a squash\n" +
		"conflict the task enters blocked-merge: resolve the conflicts in the project tree and\n" +
		"`git add` them without committing, then re-run with --continue so the engine commits the\n" +
		"squash with its trailers (a resolution you committed yourself is refused: undo it with\n" +
		"`git reset --soft HEAD~1`). When the plan's Verify\n" +
		"fails after a merge the task enters verify-failed: fix it in the project tree, commit, then\n" +
		"re-run with --continue so the engine runs Verify again.",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		channelId, runId, err := dagIds(cmd, dagMergeTimeoutMs)
		if err != nil {
			return err
		}
		cont, err := cmd.Flags().GetBool("continue")
		if err != nil {
			return err
		}
		data := wshrpc.CommandDagMergeData{ChannelId: channelId, RunId: runId, TaskId: args[0]}
		send, done := wshclient.DagMergeCommand, dagDoneLine("merge", args[0])
		if cont {
			send = wshclient.DagMergeContinueCommand
			done = fmt.Sprintf("task %s continued; the plan's Verify, if it has one, runs next and a failure wakes you", args[0])
		}
		if err := send(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagMergeTimeoutMs}); err != nil {
			if !submitOutcomeUnknown(err) {
				return err
			}
			out, terr := dagMergeTimedOut(data, cont, err)
			if terr != nil {
				return terr
			}
			done = out
		}
		fmt.Println(done)
		return nil
	},
}

// dagMergeTimedOut says what became of a merge or --continue whose reply never came. wavesrv finishes a request it
// received after its caller stops waiting (it waits on the dag lock, which a tick can hold for minutes) and wakes the
// lead if it then fails, so the answer is to check the task, never to re-run the command.
func dagMergeTimedOut(data wshrpc.CommandDagMergeData, cont bool, err error) (string, error) {
	command := "dag merge"
	if cont {
		command += " --continue"
	}
	waited := fmt.Sprintf("%s %s got no reply within %s (%v)", command, data.TaskId, compactDur(dagMergeTimeoutMs), err)
	check := fmt.Sprintf("check with `wsh jarvis dag status %s` rather than re-running it", data.TaskId)
	g, rerr := readRunDag(data.ChannelId, data.RunId)
	var task *waveobj.TaskNode
	if g != nil {
		for i := range g.Tasks {
			if g.Tasks[i].ID == data.TaskId {
				task = &g.Tasks[i]
			}
		}
	}
	if rerr != nil || task == nil {
		return "", fmt.Errorf("%s, and reading task %s again failed (%v). A request wavesrv received still finishes, and wakes you if it fails: %s", waited, data.TaskId, rerr, check)
	}
	tookEffect := task.Merged
	if cont {
		tookEffect = task.State != orchestrate.TaskState_VerifyFailed && task.State != orchestrate.TaskState_BlockedMerge
	}
	if tookEffect {
		return fmt.Sprintf("%s, but it took effect: task %s is %s; do not re-run it", waited, data.TaskId, task.State), nil
	}
	return "", fmt.Errorf("%s, and task %s is still %s: wavesrv is waiting for the engine to release the dag and finishes the request then (a continued Verify shows verifying), waking you if it fails; %s", waited, data.TaskId, task.State, check)
}

var dagAsksCmd = &cobra.Command{
	Use:     "asks",
	Short:   "list the questions waiting on the lead, oldest first, with every option",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
		if err != nil {
			return err
		}
		rtn, err := wshclient.DagAsksCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: channelId, RunId: runId}, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
		if err != nil {
			return err
		}
		for _, line := range dagAskLines(rtn.Asks, time.Now().UnixMilli()) {
			fmt.Println(line)
		}
		return nil
	},
}

// dagAskLines renders the lead's question queue, oldest first: every question of every entry the lead
// holds, with the option indexes `dag answer` takes. Entries the human holds are only counted: the lead
// handed them on or the human took them over, and the server refuses the lead's answer to them.
func dagAskLines(asks []wshrpc.DagAskItem, now int64) []string {
	sorted := append([]wshrpc.DagAskItem(nil), asks...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Ts < sorted[j].Ts })
	var lines []string
	held := 0
	for _, a := range sorted {
		if a.Owner == agentask.AskOwner_User {
			held++
			continue
		}
		lines = append(lines, dagAskHeading(a, now))
		if a.Note != "" {
			lines = append(lines, "  note: "+a.Note)
		}
		for _, q := range a.Questions {
			lines = append(lines, dagQuestionLines(q)...)
		}
	}
	if len(lines) == 0 {
		lines = append(lines, "no questions waiting")
	} else {
		lines = append(lines,
			`answer:  wsh jarvis dag answer <task-id> '[{"selectedindexes":[0]}]'  (one item per question, in order; {"text":"..."} for free text)`,
			`forward: wsh jarvis dag forward <task-id> "<what you checked, what you recommend>"`)
	}
	if held > 0 {
		lines = append(lines, fmt.Sprintf("%d held by the human in the run cockpit", held))
	}
	return lines
}

func dagAskHeading(a wshrpc.DagAskItem, now int64) string {
	age := compactDur(now - a.Ts)
	if age == "" {
		age = "0s"
	}
	line := fmt.Sprintf("%s  asked %s ago", a.TaskId, age)
	if a.Deadline == 0 {
		return line
	}
	if left := a.Deadline - now; left > 0 {
		return line + "  deadline in " + compactDur(left)
	}
	return line + "  deadline passed"
}

func dagQuestionLines(q baseds.AgentAskQuestion) []string {
	head := "  " + q.Question
	if q.Header != "" {
		head = fmt.Sprintf("  [%s] %s", q.Header, q.Question)
	}
	if q.MultiSelect {
		head += " (multi-select)"
	}
	lines := []string{head}
	for i, o := range q.Options {
		opt := fmt.Sprintf("    %d) %s", i, o.Label)
		if o.Description != "" {
			opt += " - " + o.Description
		}
		lines = append(lines, opt)
	}
	return lines
}

var dagAnswerCmd = &cobra.Command{
	Use:     "answer <task-id> <answers-json>",
	Short:   "deliver an answer to a child's pending ask (answers-json: [{\"selectedindexes\":[0]}] or [{\"text\":\"...\"}])",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		var answers []baseds.AgentAnswerItem
		if err := json.Unmarshal([]byte(args[1]), &answers); err != nil {
			return fmt.Errorf("answers json: %w", err)
		}
		channelId, runId, err := dagIds(cmd, dagAnswerTimeoutMs(answers))
		if err != nil {
			return err
		}
		if err := wshclient.DagAnswerCommand(RpcClient, wshrpc.CommandDagAnswerData{
			ChannelId: channelId, RunId: runId, TaskId: args[0], Answers: answers, Lead: true,
		}, &wshrpc.RpcOpts{Timeout: dagAnswerTimeoutMs(answers)}); err != nil {
			return err
		}
		fmt.Println(dagDoneLine("answer", args[0]))
		return nil
	},
}

// dagAnswerBaseTimeoutMs is the answer's budget before any typing.
const dagAnswerBaseTimeoutMs = 10_000

// dagAnswerTimeoutMs covers the server typing a free-text answer one key per character, KeystrokeDelay apart,
// twice over for a loaded machine: a fixed budget expired on long answers that then landed anyway.
func dagAnswerTimeoutMs(answers []baseds.AgentAnswerItem) int64 {
	runes := 0
	for _, a := range answers {
		runes += utf8.RuneCountInString(a.Text)
	}
	return dagAnswerBaseTimeoutMs + int64(runes)*agentask.KeystrokeDelay.Milliseconds()*2
}

// dagForwardData is the forward action's payload. The note is not checked here: the server owns what
// a forward needs.
func dagForwardData(cmd *cobra.Command, args []string) (wshrpc.CommandDagActionData, error) {
	channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	return wshrpc.CommandDagActionData{ChannelId: channelId, RunId: runId, TaskId: args[0], Action: "forward", Notes: args[1]}, nil
}

var dagForwardCmd = &cobra.Command{
	Use:     "forward <task-id> <note>",
	Short:   "hand a task's question, failure, stall or merge conflict to the human, with what you checked and recommend",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagForwardData(cmd, args)
		if err != nil {
			return err
		}
		if err := sendLeadAction(data, dagRpcTimeoutMs); err != nil {
			return err
		}
		fmt.Println(dagDoneLine(data.Action, data.TaskId))
		return nil
	},
}

// dagReviewData is a reviewer's verdict payload. RunId resolves to the reviewer's own run, which is how the
// server finds the task it reviews.
func dagReviewData(cmd *cobra.Command, args []string) (wshrpc.CommandDagActionData, error) {
	verdict := args[0]
	if verdict != "pass" && verdict != "fail" {
		return wshrpc.CommandDagActionData{}, fmt.Errorf("verdict must be pass or fail, got %q", verdict)
	}
	channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	downstream, _ := cmd.Flags().GetString("downstream")
	downstreamFor, _ := cmd.Flags().GetStringSlice("for")
	unverified, _ := cmd.Flags().GetString("unverified")
	return wshrpc.CommandDagActionData{ChannelId: channelId, RunId: runId, Action: "review-" + verdict, Notes: args[1], Downstream: downstream, Unverified: unverified, DownstreamFor: downstreamFor}, nil
}

var dagReviewCmd = &cobra.Command{
	Use:     "review <pass|fail> <note>",
	Short:   "as a task's reviewer: record your verdict (a pass's summary, or a fail's findings), then end your session",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagReviewData(cmd, args)
		if err != nil {
			return err
		}
		if err := wshclient.DagActionCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs}); err != nil {
			return err
		}
		// the server ended this session's run with the verdict
		fmt.Println(dagDoneLine(data.Action, ""))
		return nil
	},
}

// what `dag goalpost` prints: arc-mod reads the line to pick the note it gives Claude
const (
	goalpostRecorded      = "recorded"
	goalpostNotTaskWorker = "not a task worker"
)

// parseGoalposts reads `dag goalpost`'s one argument, a JSON array of arc-mod's findings.
func parseGoalposts(raw string) ([]wshrpc.GoalpostFinding, error) {
	var findings []wshrpc.GoalpostFinding
	if err := json.Unmarshal([]byte(raw), &findings); err != nil {
		return nil, fmt.Errorf("findings must be a JSON array of {rule, file, title, before, after}: %w", err)
	}
	if len(findings) == 0 {
		return nil, fmt.Errorf("no findings")
	}
	for i, f := range findings {
		if f.Rule == "" || f.Title == "" {
			return nil, fmt.Errorf("finding %d has no rule or title", i+1)
		}
	}
	return findings, nil
}

// sendDagGoalpost is the goalpost call. A var so a test can stand in for wavesrv.
var sendDagGoalpost = func(data wshrpc.CommandDagGoalpostData) (*wshrpc.CommandDagGoalpostRtnData, error) {
	return wshclient.DagGoalpostCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
}

// dagGoalpostLine records the findings against the caller's own run and returns the line to print. Unlike
// dagIds, a caller with no run context is an answer, not an error: arc-mod reports from any session.
func dagGoalpostLine(cmd *cobra.Command, raw string) (string, error) {
	findings, err := parseGoalposts(raw)
	if err != nil {
		return "", err
	}
	channelId, _ := cmd.Flags().GetString("channel")
	runId, _ := cmd.Flags().GetString("runid")
	if channelId == "" || runId == "" {
		if RpcClient == nil {
			return "", fmt.Errorf("--channel/--runid required outside a wave session")
		}
		rtn, err := lookupRunCtx(dagRpcTimeoutMs)
		if err != nil {
			return "", fmt.Errorf("resolving this session's run (nothing was sent): %w", err)
		}
		if rtn.RunId == "" {
			return goalpostNotTaskWorker, nil
		}
		channelId, runId = rtn.ChannelId, rtn.RunId
	}
	rtn, err := sendDagGoalpost(wshrpc.CommandDagGoalpostData{ChannelId: channelId, RunId: runId, Findings: findings})
	if err != nil {
		return "", err
	}
	if rtn == nil || !rtn.Recorded {
		return goalpostNotTaskWorker, nil
	}
	return goalpostRecorded, nil
}

var dagGoalpostCmd = &cobra.Command{
	Use:     "goalpost <findings-json>",
	Short:   "for arc-mod: record check-lowering edits a task worker made, for its reviewer; prints recorded or not a task worker",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		line, err := dagGoalpostLine(cmd, args[0])
		if err != nil {
			return err
		}
		fmt.Println(line)
		return nil
	},
}

// dagPlanReviewData is the payload of a plan review verdict, or of the lead's accept. RunId resolves to the
// caller's own run: the plan reviewer's for pass and fail, which is how the server knows the verdict is its.
func dagPlanReviewData(cmd *cobra.Command, args []string) (wshrpc.CommandDagActionData, error) {
	verb := args[0]
	if verb != "pass" && verb != "fail" && verb != "accept" {
		return wshrpc.CommandDagActionData{}, fmt.Errorf("planreview takes pass, fail or accept, got %q", verb)
	}
	rawPicks, _ := cmd.Flags().GetStringArray("pick")
	if len(rawPicks) > 0 && verb == "accept" {
		return wshrpc.CommandDagActionData{}, fmt.Errorf("--pick goes with the reviewer's pass or fail, not accept")
	}
	var picks []wshrpc.DagModelPick
	for _, raw := range rawPicks {
		pick, err := parsePick(raw)
		if err != nil {
			return wshrpc.CommandDagActionData{}, err
		}
		picks = append(picks, pick)
	}
	channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	return wshrpc.CommandDagActionData{ChannelId: channelId, RunId: runId, Action: "planreview-" + verb, Notes: args[1], Picks: picks}, nil
}

var pickTaskRe = regexp.MustCompile(`^t-\d+$`)

// parsePick reads one --pick, `t-N=<sonnet|lead>: <reason>`. The server checks the task and the reason's length;
// this refuses what cannot be a pick at all, so it never reaches the dag under a task id that matches nothing.
func parsePick(s string) (wshrpc.DagModelPick, error) {
	bad := fmt.Errorf("--pick wants \"t-N=<sonnet|lead>: <reason>\", got %q", s)
	taskID, rest, ok := strings.Cut(s, "=")
	if !ok {
		return wshrpc.DagModelPick{}, bad
	}
	model, reason, ok := strings.Cut(rest, ":")
	if !ok {
		return wshrpc.DagModelPick{}, bad
	}
	pick := wshrpc.DagModelPick{TaskId: strings.TrimSpace(taskID), Model: strings.TrimSpace(model), Reason: strings.TrimSpace(reason)}
	if !pickTaskRe.MatchString(pick.TaskId) || (pick.Model != "sonnet" && pick.Model != "lead") || pick.Reason == "" {
		return wshrpc.DagModelPick{}, bad
	}
	return pick, nil
}

var dagPlanReviewCmd = &cobra.Command{
	Use:     "planreview <pass|fail|accept> <text>",
	Short:   "as the plan reviewer: record your verdict (a pass's summary, or a fail's findings), then end your session; as the lead: accept a failed plan review with the human's reason",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagPlanReviewData(cmd, args)
		if err != nil {
			return err
		}
		if err := wshclient.DagActionCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs}); err != nil {
			return err
		}
		// the server ended a reviewer's run with its verdict
		fmt.Println(dagDoneLine(data.Action, ""))
		return nil
	},
}

var dagPlanReviewFindingsCmd = &cobra.Command{
	Use:     "findings",
	Short:   "print the failed plan review's findings whole, one block per reviewer",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
		if err != nil {
			return err
		}
		st, err := wshclient.DagStatusCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: channelId, RunId: runId}, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
		if err != nil {
			return err
		}
		if st.Group == nil {
			return fmt.Errorf("this run holds no dag")
		}
		text, err := planReviewFindingsText(st.Group.PlanReview)
		if err != nil {
			return err
		}
		fmt.Println(text)
		return nil
	},
}

// planReviewFindingsText is a failed plan review round's findings as the engine merged them.
func planReviewFindingsText(pr *waveobj.PlanReviewStage) (string, error) {
	if pr == nil || pr.State != orchestrate.PlanReviewState_Failed {
		return "", fmt.Errorf("the plan review has no failed round to read findings from")
	}
	return pr.Findings, nil
}

// dagFinalData is the final verifier's verdict payload. RunId resolves to the verifier's own run, which is
// how the server knows the verdict is its.
func dagFinalData(cmd *cobra.Command, args []string) (wshrpc.CommandDagActionData, error) {
	verdict := args[0]
	if verdict != "pass" && verdict != "fail" {
		return wshrpc.CommandDagActionData{}, fmt.Errorf("final takes pass or fail, got %q", verdict)
	}
	channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	unverified, _ := cmd.Flags().GetString("unverified")
	return wshrpc.CommandDagActionData{ChannelId: channelId, RunId: runId, Action: "final-" + verdict, Notes: args[1], Unverified: unverified}, nil
}

var dagFinalCmd = &cobra.Command{
	Use:     "final <pass|fail> <text>",
	Short:   "as the final verifier: record your verdict on the merged result (a pass's summary, or a fail's defects), then end your session",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		data, err := dagFinalData(cmd, args)
		if err != nil {
			return err
		}
		if err := wshclient.DagActionCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs}); err != nil {
			return err
		}
		// the server ended this session's run with the verdict
		fmt.Println(dagDoneLine(data.Action, ""))
		return nil
	},
}

// dagNoteData is the payload of a lead action that carries text for a task: amend's note, tell's message,
// sendback's optional guidance.
func dagNoteData(cmd *cobra.Command, action string, args []string) (wshrpc.CommandDagActionData, error) {
	channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
	if err != nil {
		return wshrpc.CommandDagActionData{}, err
	}
	data := wshrpc.CommandDagActionData{ChannelId: channelId, RunId: runId, TaskId: args[0], Action: action}
	if len(args) > 1 {
		data.Notes = args[1]
	}
	return data, nil
}

func dagNoteCmd(use, action, short string, args cobra.PositionalArgs) *cobra.Command {
	return &cobra.Command{
		Use:     use,
		Short:   short,
		Args:    args,
		PreRunE: preRunSetupRpcClient,
		RunE: func(cmd *cobra.Command, a []string) error {
			data, err := dagNoteData(cmd, action, a)
			if err != nil {
				return err
			}
			if err := sendLeadAction(data, dagRpcTimeoutMs); err != nil {
				return dagLateError(action, data.TaskId, dagRpcTimeoutMs, err)
			}
			fmt.Println(dagDoneLine(action, data.TaskId))
			return nil
		},
	}
}

var (
	dagAmendCmd    = dagNoteCmd("amend <task-id> <note>", "amend", "add a note to a task that has not started; its worker's prompt carries it", cobra.ExactArgs(2))
	dagTellCmd     = dagNoteCmd("tell <task-id> <text>", "tell", "type a message into a running worker's (or reviewer's) terminal", cobra.ExactArgs(2))
	dagSendbackCmd = dagNoteCmd("sendback <task-id> [guidance]", "sendback", "send a task whose review failed back for one more round, with your guidance beside the findings", cobra.RangeArgs(1, 2))
)

// dagReportText is what `dag report` prints: the whole sealed report, or one section of it ("None" when the
// worker wrote None). A report written before the format has no sections to ask for.
func dagReportText(summary, section string) (string, error) {
	if section == "" {
		return summary, nil
	}
	keys := reportSectionKeyNames()
	rep, unstructured := jarvis.ReadWorkerReport(summary)
	if !slices.Contains(keys, section) {
		return "", fmt.Errorf("unknown section %q; sections are %s", section, strings.Join(keys, ", "))
	}
	if unstructured != "" {
		return "", fmt.Errorf("this report predates sections; run without a section")
	}
	body, _ := rep.Section(section)
	if body == "" {
		return "None", nil
	}
	return body, nil
}

// dagReportSummary finds the sealed report of a task's worker among the channel's runs. taskArg is `3` or `t-3`.
// dagReportTask is the task a `dag report` argument names, with or without its t- prefix, or nil.
func dagReportTask(g *waveobj.TaskGroup, taskArg string) *waveobj.TaskNode {
	id := strings.TrimSpace(taskArg)
	if !strings.HasPrefix(id, "t-") {
		id = "t-" + id
	}
	var task *waveobj.TaskNode
	for i := range g.Tasks {
		if g.Tasks[i].ID == id {
			task = &g.Tasks[i]
		}
	}
	return task
}

func dagReportSummary(g *waveobj.TaskGroup, runs []*waveobj.Run, taskArg string) (string, error) {
	id := strings.TrimSpace(taskArg)
	if !strings.HasPrefix(id, "t-") {
		id = "t-" + id
	}
	task := dagReportTask(g, taskArg)
	if task == nil {
		return "", fmt.Errorf("the dag has no task %s", id)
	}
	if task.RunID == "" {
		return "", fmt.Errorf("task %s has no worker run yet", id)
	}
	for _, r := range runs {
		if r != nil && r.ID == task.RunID {
			if r.Evidence == nil {
				return "", fmt.Errorf("task %s's worker has not sealed a report yet", id)
			}
			return r.Evidence.Summary, nil
		}
	}
	return "", fmt.Errorf("task %s's worker run %s is not in this run's channel", id, task.RunID)
}

var dagReportCmd = &cobra.Command{
	Use:   "report <task-id> [section]",
	Short: "print a task's worker report, whole or one section",
	Long: "Print a task's sealed worker report, whole or one section: " + strings.Join(reportSectionKeyNames(), ", ") + ".\n" +
		"A section the worker left as None prints None.",
	Args:    cobra.RangeArgs(1, 2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		channelId, runId, err := dagIds(cmd, dagRpcTimeoutMs)
		if err != nil {
			return err
		}
		st, err := wshclient.DagStatusCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: channelId, RunId: runId}, &wshrpc.RpcOpts{Timeout: dagRpcTimeoutMs})
		if err != nil {
			return err
		}
		if st.Group == nil {
			return fmt.Errorf("this run holds no dag")
		}
		// the task's worker run alone, not the channel's whole run list
		var runs []*waveobj.Run
		if task := dagReportTask(st.Group, args[0]); task != nil && task.RunID != "" {
			rtn, err := wshclient.GetRunCommand(RpcClient, wshrpc.CommandGetRunData{RunId: task.RunID}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
			if err != nil {
				return fmt.Errorf("reading task %s's worker run: %w", task.ID, err)
			}
			if rtn.Run != nil {
				runs = []*waveobj.Run{rtn.Run}
			}
		}
		summary, err := dagReportSummary(st.Group, runs, args[0])
		if err != nil {
			return err
		}
		section := ""
		if len(args) > 1 {
			section = args[1]
		}
		text, err := dagReportText(summary, section)
		if err != nil {
			return err
		}
		fmt.Println(text)
		return nil
	},
}

func reportSectionKeyNames() []string {
	keys := make([]string, len(jarvis.WorkerReportSections))
	for i, sec := range jarvis.WorkerReportSections {
		keys[i] = sec.Key
	}
	return keys
}

var dagRulesInject bool

// dagRulesCmd prints the orchestration rules for the caller's lead session (spec §7). It runs from a
// SessionStart hook in every Claude session and from pi after every compaction, so it is silent and
// succeeds everywhere else: outside Wave, outside a lead, and before the lead holds a dag.
var dagRulesCmd = &cobra.Command{
	Use:           "rules",
	Short:         "print the orchestration rules for this lead's run (nothing outside a lead holding a dag)",
	Args:          cobra.NoArgs,
	Hidden:        true,
	SilenceErrors: true,
	SilenceUsage:  true,
	RunE:          dagRulesRun,
}

func dagRulesRun(cmd *cobra.Command, args []string) error {
	jwt := os.Getenv(wshutil.WaveJwtTokenVarName)
	if jwt == "" || setupRpcClient(nil, jwt) != nil {
		return nil
	}
	oref, err := resolveBlockArg()
	if err != nil {
		return nil
	}
	ctxRtn, err := wshclient.JarvisCtxCommand(RpcClient, wshrpc.CommandJarvisCtxData{BlockORef: oref.String()}, &wshrpc.RpcOpts{Timeout: 5000})
	if err != nil || ctxRtn.DagOID == "" {
		return nil
	}
	st, err := wshclient.DagStatusCommand(RpcClient, wshrpc.CommandDagStatusData{ChannelId: ctxRtn.ChannelId, RunId: ctxRtn.RunId}, &wshrpc.RpcOpts{Timeout: 5000})
	if err != nil {
		return nil
	}
	text := dagRulesText(ctxRtn, st, leadTree())
	if text == "" {
		return nil
	}
	if !dagRulesInject {
		fmt.Println(text)
		return nil
	}
	out, err := sessionStartPayload(text)
	if err != nil {
		return nil
	}
	fmt.Println(string(out))
	return nil
}

// sessionStartPayload wraps text as a SessionStart hook's added context. Claude Code reads both
// additional_context and hookSpecificOutput without deduplication, so exactly one of them may be emitted.
func sessionStartPayload(text string) ([]byte, error) {
	return json.Marshal(map[string]any{
		"hookSpecificOutput": map[string]any{
			"hookEventName":     "SessionStart",
			"additionalContext": text,
		},
	})
}

// dagRulesText is the rules for a caller whose run the dag names, and "" for anyone else: a dag child
// resolves to its own run. tree is the lead's own tree, where a branch-landed dag's repo-relative docs are
// its live copy.
func dagRulesText(ctx *wshrpc.CommandJarvisCtxRtnData, st *wshrpc.CommandDagStatusRtnData, tree string) string {
	if ctx == nil || st == nil || st.Group == nil || ctx.RunId == "" || st.Group.RunID != ctx.RunId {
		return ""
	}
	g := st.Group
	return jarvis.OrchestrationRules(ctx.RunId, orchestrate.DocPath(g, tree, g.SpecPath), orchestrate.DocPath(g, tree, g.PlanPath), g.EffortOID, g.Autonomous)
}

// leadTree is the root of the repository tree the caller runs in, which for a lead is its landing tree,
// and "" outside one.
func leadTree() string {
	out, err := exec.Command("git", "rev-parse", "--show-toplevel").Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

func init() {
	dagPlanReviewCmd.AddCommand(dagPlanReviewFindingsCmd)
	jarvisDagCmd.AddCommand(dagSubmitCmd, dagStatusCmd, dagMergeCmd, dagAsksCmd, dagAnswerCmd, dagForwardCmd, dagRulesCmd, dagReportCmd, dagReviewCmd, dagPlanReviewCmd, dagFinalCmd, dagAmendCmd, dagTellCmd, dagGoalpostCmd)
	jarvisDagCmd.AddCommand(dagAction("approve"), dagSendbackCmd, dagAction("retry"), dagSkipCmd(), dagActionWithin("stop", 60_000), dagEscalateCmd, dagCancelCmd(), dagActionWithin("retry-cleanup", 60_000))
	for _, c := range append(jarvisDagCmd.Commands(), dagPlanReviewFindingsCmd) {
		c.Flags().String("runid", "", "run id")
		c.Flags().String("channel", "", "channel id")
	}
	dagSubmitCmd.Flags().String("plan", "", "the plan file to submit, in the plan format below; its tasks become the dag")
	dagSubmitCmd.Flags().String("spec", "", "the spec the plan implements; committed with the plan in the run's first merge")
	dagSubmitCmd.Flags().Bool("round", false, "after the final stage failed: append the fix plan's tasks to this run's dag as a fix round; the dag keeps its Verify, Setup, Check and Final")
	dagSubmitCmd.Flags().String("granted", "", "with --round, after the last round failed: the human's words granting one more round, only on their answer")
	dagEscalateCmd.Flags().String("model", "", "exact model id to retry on (e.g. sonnet, or opencode/deepseek-v4-pro for pi)")
	dagEscalateCmd.Flags().String("runtime", "", "runtime to retry on; empty keeps the task's current runtime")
	dagReviewCmd.Flags().String("downstream", "", "with pass: what a later task must know that the worker's report omits or gets wrong (a renamed API, a plan assumption that turned out wrong); the engine hands it to the tasks that depend on this one")
	dagReviewCmd.Flags().StringSlice("for", nil, "with pass: more tasks to reach (t-3,t-5); alone, it forwards the worker's report section for later tasks. The engine adds it to a task not started and types it to a running one")
	dagReviewCmd.Flags().String("unverified", "", "with pass: a check the task asked for (a test, a screenshot, a live run) that was not done, and why; the lead reads it whole")
	dagPlanReviewCmd.Flags().StringArray("pick", nil, "with pass or fail, on a Reviewer picks run: one per task without a Model line (a fail may leave tasks out), as \"t-N=<sonnet|lead>: <one-line reason>\"")
	dagFinalCmd.Flags().String("unverified", "", "with pass: what you could not verify on the merged result, and why; the lead and the human read it whole")
	dagMergeCmd.Flags().Bool("continue", false, "finish a resolved squash merge, or re-run a failed Verify after committing the fix")
	dagRulesCmd.Flags().BoolVar(&dagRulesInject, "inject", false, "emit the rules as a Claude Code SessionStart hook's added context")
	jarvisCmd.AddCommand(jarvisDagCmd)
}
