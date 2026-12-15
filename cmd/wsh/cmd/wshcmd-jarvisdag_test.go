// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

func TestTaskSignalTellsBusyFromIdle(t *testing.T) {
	now := int64(10_000_000)
	quiet := now - 4*60_000
	cases := []struct {
		td   wshrpc.DagTaskDigest
		want string
	}{
		{wshrpc.DagTaskDigest{FreshnessTs: quiet, Busy: true, LatestTool: "running go test ./pkg/x"}, "running a command 4m · running go test ./pkg/x"},
		{wshrpc.DagTaskDigest{FreshnessTs: quiet}, "idle 4m"},
		{wshrpc.DagTaskDigest{FreshnessTs: quiet, LatestTool: "editing a.go"}, "idle 4m · editing a.go"},
		{wshrpc.DagTaskDigest{FreshnessTs: quiet, Busy: true, Suspect: "worktree unchanged 22m while active"}, "stuck? worktree unchanged 22m while active"},
	}
	for _, c := range cases {
		if got := taskSignal(orchestrate.TaskState_Running, c.td, now); got != c.want {
			t.Fatalf("taskSignal = %q, want %q", got, c.want)
		}
	}
}

func newDagEscalateTestCmd(t *testing.T, flags map[string]string) *cobra.Command {
	t.Helper()
	cmd := &cobra.Command{}
	for _, name := range []string{"channel", "runid", "model", "runtime"} {
		cmd.Flags().String(name, "", "")
	}
	for name, value := range flags {
		if err := cmd.Flags().Set(name, value); err != nil {
			t.Fatal(err)
		}
	}
	return cmd
}

func TestDagEscalateData(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "run", "model": "sonnet", "runtime": "claude"})
	got, err := dagEscalateData(cmd, []string{"t-1"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{
		ChannelId: "ch",
		RunId:     "run",
		TaskId:    "t-1",
		Action:    "escalate",
		Model:     "sonnet",
		Runtime:   "claude",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("dagEscalateData = %+v, want %+v", got, want)
	}
	if dagEscalateCmd.PreRunE == nil {
		t.Fatal("escalate command must initialize the RPC client")
	}
	if dagEscalateCmd.Flags().Lookup("tier") != nil {
		t.Fatal("escalate must not offer a tier flag")
	}
}

// Kael c3a7aa5fa: every action the lead's CLI sends is stamped by:lead, so the engine can tell it from the
// human's own retry, skip or escalate in the cockpit. The data builders stay unstamped (TestDagEscalateData).
func TestDagActionPayloadsByLead(t *testing.T) {
	var sent []wshrpc.CommandDagActionData
	prev := dagActionRpc
	dagActionRpc = func(data wshrpc.CommandDagActionData, _ int64) error {
		sent = append(sent, data)
		return nil
	}
	defer func() { dagActionRpc = prev }()

	flags := map[string]string{"channel": "ch", "runid": "run", "model": "sonnet", "runtime": "claude"}
	for _, c := range []*cobra.Command{dagAction("retry"), dagSkipCmd(), dagCancelCmd(), dagEscalateCmd} {
		cmd := newDagEscalateTestCmd(t, flags)
		if err := c.RunE(cmd, []string{"t-1"}); err != nil {
			t.Fatalf("%s: %v", c.Use, err)
		}
	}
	forward := newDagEscalateTestCmd(t, flags)
	if err := dagForwardCmd.RunE(forward, []string{"t-1", "checked it, recommend option A"}); err != nil {
		t.Fatalf("forward: %v", err)
	}
	if len(sent) != 5 {
		t.Fatalf("sent %d actions, want 5", len(sent))
	}
	for i, action := range []string{"retry", "skip", "cancel", "escalate", "forward"} {
		if sent[i].Action != action || sent[i].By != wshrpc.DagActionBy_Lead {
			t.Fatalf("payload %d = %+v, want action %q by %q", i, sent[i], action, wshrpc.DagActionBy_Lead)
		}
	}
	raw, err := json.Marshal(sent[0])
	if err != nil || !strings.Contains(string(raw), `"by":"lead"`) {
		t.Fatalf("wire form = %s (%v), want by:lead", raw, err)
	}
}

// wavesrv runs a lead's retry, skip, stop, approve, escalate, amend and sendback on a context of its own, so one whose
// reply timed out behind a long tick still finishes: the error must say so, or the lead re-runs it. tell, cancel,
// retry-cleanup and forward stay on the call's context, so their timeout reads as the bare one.
func TestDagActionTimeoutSaysItStillLands(t *testing.T) {
	prev := dagActionRpc
	dagActionRpc = func(wshrpc.CommandDagActionData, int64) error { return errors.New(rpcTimeoutText) }
	defer func() { dagActionRpc = prev }()

	flags := map[string]string{"channel": "ch", "runid": "run", "model": "sonnet", "runtime": "claude"}
	cases := []struct {
		name string
		run  func(*cobra.Command) error
		late bool
	}{
		{"retry", func(c *cobra.Command) error { return dagAction("retry").RunE(c, []string{"t-1"}) }, true},
		{"stop", func(c *cobra.Command) error { return dagActionWithin("stop", 60_000).RunE(c, []string{"t-1"}) }, true},
		{"escalate", func(c *cobra.Command) error { return dagEscalateCmd.RunE(c, []string{"t-1"}) }, true},
		{"amend", func(c *cobra.Command) error { return dagAmendCmd.RunE(c, []string{"t-1", "a note"}) }, true},
		{"sendback", func(c *cobra.Command) error { return dagSendbackCmd.RunE(c, []string{"t-1", "a hint"}) }, true},
		{"tell", func(c *cobra.Command) error { return dagTellCmd.RunE(c, []string{"t-1", "hello"}) }, false},
		{"retry-cleanup", func(c *cobra.Command) error { return dagActionWithin("retry-cleanup", 60_000).RunE(c, []string{"t-1"}) }, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.run(newDagEscalateTestCmd(t, flags))
			if err == nil {
				t.Fatal("a timed out action is an error")
			}
			if !tc.late {
				if err.Error() != rpcTimeoutText {
					t.Fatalf("%s stays on the call's context, so its timeout reads bare, got %q", tc.name, err)
				}
				return
			}
			for _, want := range []string{"dag " + tc.name + " t-1 got no reply within", rpcTimeoutText, "once the engine frees the dag", "wakes you if it fails", "`wsh jarvis dag status t-1`", "rather than re-running it"} {
				if !strings.Contains(err.Error(), want) {
					t.Fatalf("want %q in:\n%s", want, err)
				}
			}
		})
	}

	// the budget named is the command's own
	err := dagLateError("stop", "t-1", 60_000, errors.New(rpcTimeoutText))
	if !strings.Contains(err.Error(), "within 1m ") {
		t.Fatalf("a stop's budget is a minute, got %q", err)
	}
	// an error that is not a timeout is the server's own answer and stays as it came
	refused := errors.New("task t-1 is merged: it cannot be retried")
	if got := dagLateError("retry", "t-1", dagRpcTimeoutMs, refused); got != refused {
		t.Fatalf("a refusal must come back unchanged, got %q", got)
	}
}

func TestDagEscalateDataRequiresModel(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "run", "runtime": "claude"})
	if _, err := dagEscalateData(cmd, []string{"t-1"}); err == nil || !strings.Contains(err.Error(), "--model is required") {
		t.Fatalf("missing model error = %v", err)
	}
}

func TestDagStatusLinesUsesDigest(t *testing.T) {
	g := &waveobj.TaskGroup{
		ID: "dag-1", Status: "running", Failures: 2, Parallelism: 3,
		Tasks: []waveobj.TaskNode{
			{ID: "t-0", Label: "a", State: "running", LastActivity: 9000},
			{ID: "t-1", Label: "b", State: "stalled", LastActivity: 1000},
		},
	}
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: g,
		Digest: wshrpc.DagStatusDigest{
			DagVersion: 4,
			Counts:     wshrpc.DagStatusCounts{Total: 2, Done: 0},
			Tasks: []wshrpc.DagTaskDigest{
				{TaskId: "t-0", FreshnessTs: 9000, HumanActions: nil},
				{TaskId: "t-1", FreshnessTs: 1000, HumanActions: []string{"retry", "skip"}},
			},
		},
	}
	lines := dagStatusLines(rtn, 10_000)
	joined := strings.Join(lines, "\n")
	// header counts come from the digest
	if !strings.Contains(joined, "tasks=0/2  failures=2") {
		t.Fatalf("header must use digest counts, got:\n%s", joined)
	}
	// per-task actions come from the digest, never locally reconstructed
	if !strings.Contains(joined, "retry,skip") {
		t.Fatalf("stalled task must show digest actions, got:\n%s", joined)
	}
	if !strings.Contains(joined, "idle ") {
		t.Fatalf("running task must show idle signal, got:\n%s", joined)
	}
	// a needs-you digest surfaces the ask action for the asked task
	g.Tasks = append(g.Tasks, waveobj.TaskNode{ID: "t-2", Label: "c", State: "running"})
	rtn.Digest.Tasks = append(rtn.Digest.Tasks, wshrpc.DagTaskDigest{
		TaskId: "t-2", HumanActions: []string{"answer"}, AskSummary: "which approach?", AskTs: 500,
	})
	lines = dagStatusLines(rtn, 10_000)
	joined = strings.Join(lines, "\n")
	if !strings.Contains(joined, "answer") || !strings.Contains(joined, "ask: which approach?") {
		t.Fatalf("needs-you task must show the digest ask action, got:\n%s", joined)
	}
}

func TestDagAskLinesShowsEveryQuestion(t *testing.T) {
	asks := []wshrpc.DagAskItem{
		{TaskId: "t-3", Owner: agentask.AskOwner_Lead, Ts: 9_000, Deadline: 609_000, Questions: []baseds.AgentAskQuestion{{Question: "later?"}}},
		{TaskId: "t-2", Owner: agentask.AskOwner_Lead, Ts: 1_000, Deadline: 601_000, Note: agentask.AnswerUnconfirmedNote, Questions: []baseds.AgentAskQuestion{
			{Header: "Cache", Question: "which ttl?", Options: []baseds.AgentAskOption{{Label: "24h", Description: "matches prod"}, {Label: "7d"}}},
			{Question: "which regions?", MultiSelect: true, Options: []baseds.AgentAskOption{{Label: "eu"}, {Label: "us"}}},
		}},
		{TaskId: "t-4", Owner: agentask.AskOwner_User, Ts: 500, Questions: []baseds.AgentAskQuestion{{Question: "the human's call?"}}},
	}
	joined := strings.Join(dagAskLines(asks, 61_000), "\n")
	for _, want := range []string{
		"t-2  asked 1m ago  deadline in 9m",
		"note: " + agentask.AnswerUnconfirmedNote,
		"[Cache] which ttl?",
		"0) 24h - matches prod",
		"1) 7d",
		"which regions? (multi-select)",
		"wsh jarvis dag answer",
		"wsh jarvis dag forward",
		"1 held by the human in the run cockpit",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in:\n%s", want, joined)
		}
	}
	if strings.Contains(joined, "the human's call?") {
		t.Fatalf("a question the human holds is not the lead's to answer:\n%s", joined)
	}
	if strings.Index(joined, "t-2") > strings.Index(joined, "t-3") {
		t.Fatalf("the oldest question comes first:\n%s", joined)
	}
}

func TestDagAskLinesWithNothingForTheLead(t *testing.T) {
	if got := dagAskLines(nil, 1_000); !reflect.DeepEqual(got, []string{"no questions waiting"}) {
		t.Fatalf("empty queue = %q", got)
	}
	held := []wshrpc.DagAskItem{{TaskId: "t-1", Owner: agentask.AskOwner_User, Ts: 1, Questions: []baseds.AgentAskQuestion{{Question: "q?"}}}}
	want := []string{"no questions waiting", "1 held by the human in the run cockpit"}
	if got := dagAskLines(held, 1_000); !reflect.DeepEqual(got, want) {
		t.Fatalf("human-held queue = %q, want %q", got, want)
	}
}

func TestDagForwardData(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "run"})
	got, err := dagForwardData(cmd, []string{"t-1", "scope call: B drops the export"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "run", TaskId: "t-1", Action: "forward", Notes: "scope call: B drops the export"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("forward data = %+v, want %+v", got, want)
	}
}

func TestCompactDur(t *testing.T) {
	cases := []struct {
		ms   int64
		want string
	}{
		{0, ""},
		{-5, ""},
		{45_000, "45s"},
		{2*60_000 + 3_000, "2m3s"},
		{2 * 60_000, "2m"},
		{60*60_000 + 2*60_000, "1h2m"},
		{60 * 60_000, "1h"},
		{25*24*3600_000 + 2*3600_000, "25d2h"},
	}
	for _, c := range cases {
		if got := compactDur(c.ms); got != c.want {
			t.Errorf("compactDur(%d) = %q, want %q", c.ms, got, c.want)
		}
	}
}

func TestCompactText(t *testing.T) {
	if got := compactText("short", 10); got != "short" {
		t.Errorf("short string must pass through, got %q", got)
	}
	got := compactText("questions about the merge strategy for chunk C", 12)
	r := []rune(got)
	if len(r) != 12 || r[len(r)-1] != '…' {
		t.Errorf("must truncate to 12 runes with trailing ellipsis, got %q", got)
	}
}

func TestDagMergeExposesContinueFlag(t *testing.T) {
	f := dagMergeCmd.Flags().Lookup("continue")
	if f == nil {
		t.Fatal("dag merge must expose --continue for finishing a blocked squash merge")
	}
}

func TestDagSubmitExposesPlanFlag(t *testing.T) {
	if dagSubmitCmd.Flags().Lookup("plan") == nil {
		t.Fatal("dag submit must expose --plan for submitting a plan file")
	}
}

func TestDagSubmitRoundSendsRound(t *testing.T) {
	flags := dagSubmitCmd.Flags()
	t.Cleanup(func() {
		for _, name := range []string{"plan", "round", "granted", "channel", "runid"} {
			f := flags.Lookup(name)
			f.Value.Set(f.DefValue)
			f.Changed = false
		}
	})
	for name, value := range map[string]string{"plan": "f.md", "round": "true", "channel": "ch-1", "runid": "run-1"} {
		if err := flags.Set(name, value); err != nil {
			t.Fatal(err)
		}
	}
	data, err := dagSubmitData(dagSubmitCmd)
	if err != nil {
		t.Fatal(err)
	}
	if !data.Round || !filepath.IsAbs(data.PlanPath) || !strings.HasSuffix(data.PlanPath, "f.md") || data.ChannelId != "ch-1" || data.RunId != "run-1" || data.Granted != "" {
		t.Fatalf("`dag submit --round --plan f.md` sends %+v", data)
	}
	// the human's words ride with the round
	if err := flags.Set("granted", "one more"); err != nil {
		t.Fatal(err)
	}
	if data, err := dagSubmitData(dagSubmitCmd); err != nil || !data.Round || data.Granted != "one more" {
		t.Fatalf("`dag submit --round --granted` sends the human's words, got %+v, %v", data, err)
	}
	if err := flags.Set("round", "false"); err != nil {
		t.Fatal(err)
	}
	// a grant with no round would be dropped without a word
	if _, err := dagSubmitData(dagSubmitCmd); err == nil || !strings.Contains(err.Error(), "--granted goes with --round") {
		t.Fatalf("--granted without --round is refused, got %v", err)
	}
	if err := flags.Set("granted", ""); err != nil {
		t.Fatal(err)
	}
	if data, err := dagSubmitData(dagSubmitCmd); err != nil || data.Round {
		t.Fatalf("without --round the submit is no round, got %+v, %v", data, err)
	}
}

func TestDagSpecPath(t *testing.T) {
	if dagSubmitCmd.Flags().Lookup("spec") == nil {
		t.Fatal("dag submit must expose --spec")
	}
	if got, err := dagSpecPath("", ""); err != nil || got != "" {
		t.Fatalf("no --spec = %q, %v", got, err)
	}
	if _, err := dagSpecPath("", "spec.md"); err == nil {
		t.Fatal("--spec without --plan must be rejected")
	}
	// wavesrv does not share the lead's cwd, so a relative --spec has to be resolved here
	got, err := dagSpecPath(filepath.Join(string(filepath.Separator), "plan.md"), filepath.Join("docs", "spec.md"))
	if err != nil || !filepath.IsAbs(got) || !strings.HasSuffix(got, filepath.Join("docs", "spec.md")) {
		t.Fatalf("relative --spec = %q, %v", got, err)
	}
}

func TestDagStatusLinesCarriesTheReportAndVerifyFailure(t *testing.T) {
	g := &waveobj.TaskGroup{
		ID: "dag-1", Status: "blocked", Parallelism: 1,
		Tasks: []waveobj.TaskNode{{ID: "t-0", Label: "a", State: "verify-failed", VerifyError: "exit 1: FAIL pkg/orchestrate"}},
	}
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: g,
		Digest: wshrpc.DagStatusDigest{
			Counts:    wshrpc.DagStatusCounts{Total: 1},
			Tasks:     []wshrpc.DagTaskDigest{{TaskId: "t-0", HumanActions: []string{"resolve-merge"}}},
			Durations: wshrpc.DagDurationDigest{ElapsedMs: 12 * 60_000},
			Report: wshrpc.DagReportDigest{
				WorkerMs: 34 * 60_000, Answered: 1, Forwarded: 2, Unverified: true,
				Commits: []wshrpc.DagLandedCommit{{TaskId: "t-0", Commit: "0123456789abcdef"}},
			},
		},
	}
	joined := strings.Join(dagStatusLines(rtn, 0), "\n")
	for _, want := range []string{
		"report  elapsed=12m  workers=34m  commits=1  answered=1  forwarded=2  unverified",
		"landed  t-0 0123456",
		"t-0 verify failed: exit 1: FAIL pkg/orchestrate",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("status must show %q, got:\n%s", want, joined)
		}
	}
}

// Run 40bd8364's t-1: its worker died mid-command, and status said only "failed"; the lead retried it blind and its
// report could give no reason. The task-failed row's detail is printed under the task, as a failed Verify's is.
func TestDagTaskStatusLinesSayWhyAWorkerExitFailedTheTask(t *testing.T) {
	const why = "exited with code 1 without reporting complete; its terminal ended: ⎿ $ docker run --rm python:3.11 sh -c 'sh tools.sh kind'"
	g := &waveobj.TaskGroup{
		ID: "dag-1", Status: "blocked", Parallelism: 1,
		Tasks: []waveobj.TaskNode{
			{ID: "t-1", Label: "Test harness", State: "failed", LastFailureKind: "worker-exit-unreported"},
			{ID: "t-2", Label: "Charts", State: "pending"},
		},
	}
	rtn := &wshrpc.CommandDagStatusRtnData{Group: g, Digest: wshrpc.DagStatusDigest{Tasks: []wshrpc.DagTaskDigest{
		{TaskId: "t-1", FailureDetail: why}, {TaskId: "t-2", FailureDetail: "stale"},
	}}}
	lines, err := dagTaskStatusLines(rtn, 0, "t-1")
	if err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(lines, "\n")
	if want := "t-1 failed (worker-exit-unreported): " + why; !strings.Contains(joined, want) {
		t.Fatalf("status must show %q, got:\n%s", want, joined)
	}
	// a task that is not failed shows no failure line, whatever its digest carries
	all := strings.Join(dagStatusLines(rtn, 0), "\n")
	if strings.Contains(all, "t-2 failed") {
		t.Fatalf("a pending task shows no failure line, got:\n%s", all)
	}
}

// the lead's report names what the run cost in tokens: per role, then per task, and how many transcripts it
// could not read
func TestDagStatusLinesCarriesUsage(t *testing.T) {
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "dag-1", Status: "done", Parallelism: 1},
		Digest: wshrpc.DagStatusDigest{Report: wshrpc.DagReportDigest{Usage: []waveobj.UsageRow{
			{Role: "lead", Input: 1_000_000, CacheRead: 200_000},
			{Role: "lead", Output: 40_000},
			{Role: "worker", TaskId: "t-1", Model: "a", Input: 3_000_000},
			{Role: "worker", TaskId: "t-1", Model: "b", CacheWrite: 400_000, CacheWrite1h: 49_600},
			{Role: "reviewer", TaskId: "t-1", CacheRead: 500_000},
			{Role: "worker", TaskId: "t-2", Missing: true},
		}}},
	}
	lines := dagStatusLines(rtn, 0)
	want := []string{
		"usage   lead 1.2M · workers 3.4M · reviewers 500k  (1 unreadable)",
		"t-1 usage: worker 3.4M · reviewer 500k",
		"t-2 usage: worker 0  (1 unreadable)",
	}
	if len(lines) < 5 || !reflect.DeepEqual(lines[2:5], want) {
		t.Fatalf("usage lines = %q, want %q after the report line", lines, want)
	}
	rtn.Digest.Report.Usage = nil
	if joined := strings.Join(dagStatusLines(rtn, 0), "\n"); strings.Contains(joined, "usage") {
		t.Fatalf("a dag with no total yet prints none:\n%s", joined)
	}
}

func TestCompactTokens(t *testing.T) {
	for n, want := range map[int]string{0: "0", 999: "999", 1_000: "1k", 38_499: "38k", 142_500: "143k", 1_000_000: "1.0M", 3_449_600: "3.4M"} {
		if got := compactTokens(n); got != want {
			t.Errorf("compactTokens(%d) = %q, want %q", n, got, want)
		}
	}
}

func TestDagRulesTextOnlyForTheLead(t *testing.T) {
	st := &wshrpc.CommandDagStatusRtnData{Group: &waveobj.TaskGroup{RunID: "lead-run", PlanPath: "C:/p/plan.md", SpecPath: "C:/p/spec.md", EffortOID: "eff-1"}}
	lead := &wshrpc.CommandJarvisCtxRtnData{ChannelId: "ch", RunId: "lead-run", DagOID: "dag-1"}
	if got, want := dagRulesText(lead, st, ""), jarvis.OrchestrationRules("lead-run", "C:/p/spec.md", "C:/p/plan.md", "eff-1", false); got != want {
		t.Fatalf("lead rules = %q, want %q", got, want)
	}
	// a dag child resolves to its own run, which the dag does not name
	child := &wshrpc.CommandJarvisCtxRtnData{ChannelId: "ch", RunId: "child-run", DagOID: "dag-1"}
	if got := dagRulesText(child, st, ""); got != "" {
		t.Fatalf("a dag child gets no lead rules, got %q", got)
	}
	if got := dagRulesText(lead, &wshrpc.CommandDagStatusRtnData{}, ""); got != "" {
		t.Fatalf("no dag, no rules, got %q", got)
	}
}

// a branch-landed dag stores its docs repo-relative; the lead reads its live copy in its own tree
func TestDagRulesTextNamesTheLeadsOwnDocs(t *testing.T) {
	tree := t.TempDir()
	st := &wshrpc.CommandDagStatusRtnData{Group: &waveobj.TaskGroup{RunID: "lead-run", PlanPath: "docs/plans/p.md", SpecPath: "docs/specs/s.md"}}
	lead := &wshrpc.CommandJarvisCtxRtnData{ChannelId: "ch", RunId: "lead-run", DagOID: "dag-1"}
	want := jarvis.OrchestrationRules("lead-run", filepath.Join(tree, "docs/specs/s.md"), filepath.Join(tree, "docs/plans/p.md"), "", false)
	if got := dagRulesText(lead, st, tree); got != want {
		t.Fatalf("lead rules = %q, want %q", got, want)
	}
}

// the rules come back after every compaction, so they follow the group's Approvals, which a mid-run switch changes
func TestDagRulesTextFollowsTheGroupsApprovals(t *testing.T) {
	st := &wshrpc.CommandDagStatusRtnData{Group: &waveobj.TaskGroup{RunID: "lead-run", PlanPath: "C:/p/plan.md", Autonomous: true}}
	lead := &wshrpc.CommandJarvisCtxRtnData{ChannelId: "ch", RunId: "lead-run", DagOID: "dag-1"}
	if got, want := dagRulesText(lead, st, ""), jarvis.OrchestrationRules("lead-run", "", "C:/p/plan.md", "", true); got != want {
		t.Fatalf("autonomous group's rules = %q, want %q", got, want)
	}
}

func TestDagRulesIsHiddenWithInjectFlag(t *testing.T) {
	if !dagRulesCmd.Hidden {
		t.Fatal("dag rules is plumbing for hooks and must stay out of help")
	}
	if dagRulesCmd.Flags().Lookup("inject") == nil {
		t.Fatal("dag rules needs --inject for the SessionStart hook")
	}
}

func TestSessionStartPayloadShape(t *testing.T) {
	out, err := sessionStartPayload("rules text")
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		HookSpecificOutput struct {
			HookEventName     string `json:"hookEventName"`
			AdditionalContext string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatal(err)
	}
	if got.HookSpecificOutput.HookEventName != "SessionStart" || got.HookSpecificOutput.AdditionalContext != "rules text" {
		t.Fatalf("payload = %s", out)
	}
	if strings.Contains(string(out), "additional_context") {
		t.Fatalf("exactly one context key may be emitted: %s", out)
	}
}

// the lead reads what the human typed to a worker in its status, one line per message, however many lines it was
func TestDagStatusLinesCarriesWhatTheHumanToldWorkers(t *testing.T) {
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "dag-1", Status: "running", Tasks: []waveobj.TaskNode{{ID: "t-3", Label: "a", State: "running"}}},
		Digest: wshrpc.DagStatusDigest{
			Tasks: []wshrpc.DagTaskDigest{{TaskId: "t-3"}},
			Told:  []wshrpc.DagTold{{TaskId: "t-3", Ts: 60_000, Text: "keep closed-session links\nclickable"}},
		},
	}
	joined := strings.Join(dagStatusLines(rtn, 5*60_000), "\n")
	if want := "t-3 the human told this worker 4m ago: keep closed-session links clickable"; !strings.Contains(joined, want) {
		t.Fatalf("status must show %q, got:\n%s", want, joined)
	}
}

func TestDagStatusShowsARunningVerifysAgeAndLatestLine(t *testing.T) {
	g := &waveobj.TaskGroup{ID: "d-1", Status: "running", Parallelism: 2, Tasks: []waveobj.TaskNode{
		{ID: "t-0", Label: "first", State: "verifying"},
		{ID: "t-1", Label: "second", State: "verifying"},
	}}
	// the signal is the digest's: the row formats it and never re-derives it from the task
	rtn := &wshrpc.CommandDagStatusRtnData{Group: g, Digest: wshrpc.DagStatusDigest{
		Tasks: []wshrpc.DagTaskDigest{
			{TaskId: "t-0", VerifyStartedTs: 100_000, VerifyLastLine: "running pkg/two"},
			{TaskId: "t-1", VerifyStartedTs: 340_000},
		},
	}}
	joined := strings.Join(dagStatusLines(rtn, 400_000), "\n")
	// the lead can tell a Verify five minutes in from one it is about to lose to the timeout
	if !strings.Contains(joined, "5m · running pkg/two") {
		t.Fatalf("a running Verify must show its age and latest output line, got:\n%s", joined)
	}
	// nothing written yet is the age alone, never a fabricated line
	if !strings.Contains(joined, "t-1  verifying  1m") {
		t.Fatalf("a Verify with no output yet shows its age alone, got:\n%s", joined)
	}
}

// a merge gate open past its threshold turns health to needs-you; this row is where the lead reads how long
// it has sat. A gate whose done event was pruned has no clock and shows no age, never one from the epoch.
func TestDagStatusShowsHowLongAMergeGateHasSat(t *testing.T) {
	g := &waveobj.TaskGroup{ID: "d-1", Status: "running", Parallelism: 2, Tasks: []waveobj.TaskNode{
		{ID: "t-0", Label: "first", State: "done"},
		{ID: "t-1", Label: "second", State: "done"},
		{ID: "t-2", Label: "third", State: "done"},
	}}
	now := int64(40 * 60_000)
	rtn := &wshrpc.CommandDagStatusRtnData{Group: g, Digest: wshrpc.DagStatusDigest{
		Tasks: []wshrpc.DagTaskDigest{
			{TaskId: "t-0", MergeState: "ready", MergeGateTs: now - 34*60_000},
			{TaskId: "t-1", MergeState: "ready"},
			{TaskId: "t-2", MergeState: "merged"},
		},
	}}
	lines := dagStatusLines(rtn, now)
	joined := strings.Join(lines, "\n")
	if !strings.Contains(joined, "t-0  done  merge waiting 34m") {
		t.Fatalf("an open gate shows its age, got:\n%s", joined)
	}
	for _, l := range lines {
		if strings.HasPrefix(l, "t-1 ") && !strings.Contains(l, "merge waiting") {
			t.Fatalf("a gate with no clock still shows it is waiting, got %q", l)
		}
		if strings.HasPrefix(l, "t-2 ") && strings.Contains(l, "merge waiting") {
			t.Fatalf("a merged task is not waiting, got %q", l)
		}
	}
}

// the signal alone, because tabwriter pads the column and a row cannot show where the signal text ends
func TestMergeGateSignalShowsNoAgeWithoutAClock(t *testing.T) {
	now := int64(40 * 60_000)
	for name, ts := range map[string]int64{"pruned": 0, "skewed ahead of this clock": now + 5_000} {
		if got := mergeGateSignal(wshrpc.DagTaskDigest{MergeState: "ready", MergeGateTs: ts}, now); got != "merge waiting" {
			t.Fatalf("%s gate must show no age, got %q", name, got)
		}
	}
}

// a tip held behind another task's Verify says what it waits on, where a ready one says it waits for a merge
func TestDagStatusShowsAHeldMergeGate(t *testing.T) {
	g := &waveobj.TaskGroup{ID: "d-1", Status: "running", Parallelism: 2, Tasks: []waveobj.TaskNode{
		{ID: "t-2", Label: "held", State: "done"},
		{ID: "t-4", Label: "holder", State: "verifying"},
	}}
	now := int64(40 * 60_000)
	rtn := &wshrpc.CommandDagStatusRtnData{Group: g, Digest: wshrpc.DagStatusDigest{
		Tasks: []wshrpc.DagTaskDigest{
			{TaskId: "t-2", MergeState: "held", MergeHeldBy: "t-4", MergeGateTs: now - 5*60_000},
			{TaskId: "t-4", MergeState: "merged"},
		},
	}}
	lines := dagStatusLines(rtn, now)
	for _, l := range lines {
		if strings.HasPrefix(l, "t-2 ") {
			if !strings.Contains(l, "merge held: waits on t-4's Verify") || strings.Contains(l, "merge waiting") {
				t.Fatalf("a held tip names its holder and is not waiting on a merge, got %q", l)
			}
			return
		}
	}
	t.Fatalf("no t-2 row in:\n%s", strings.Join(lines, "\n"))
}

func TestTaskSignalNamesWhyAHeldTipWaits(t *testing.T) {
	td := wshrpc.DagTaskDigest{MergeState: "held", MergeHeldBy: "t-2"}
	cases := []struct{ holderState, want string }{
		{orchestrate.TaskState_Verifying, "merge held: waits on t-2's Verify"},
		{orchestrate.TaskState_VerifyFailed, "merge held: waits on t-2's failed Verify"},
		{orchestrate.TaskState_BlockedMerge, "merge held: waits on t-2's merge conflict"},
		{"", "merge held"},
		{orchestrate.TaskState_Running, "merge held"},
	}
	for _, c := range cases {
		if got := taskSignalWithHolder(orchestrate.TaskState_Done, td, c.holderState, 0); got != c.want {
			t.Fatalf("holder state %q: taskSignalWithHolder = %q, want %q", c.holderState, got, c.want)
		}
	}
}

// 65ce3ef3: a --continue that timed out left the lead unable to tell whether it registered, so it re-ran it
func TestDagMergeTimedOutSaysWhetherItTookEffect(t *testing.T) {
	task := func(state string, merged bool) *waveobj.TaskGroup {
		return &waveobj.TaskGroup{Tasks: []waveobj.TaskNode{{ID: "t-20", State: state, Merged: merged}}}
	}
	for _, tc := range []struct {
		name    string
		cont    bool
		dag     *waveobj.TaskGroup
		readErr error
		wantErr bool
		want    []string
	}{
		{name: "a continue that took effect", cont: true, dag: task(orchestrate.TaskState_Verifying, true),
			want: []string{"took effect: task t-20 is verifying", "do not re-run"}},
		{name: "a continue still waiting", cont: true, dag: task(orchestrate.TaskState_VerifyFailed, true), wantErr: true,
			want: []string{"still verify-failed", "finishes the request then", "waking you if it fails", "wsh jarvis dag status t-20"}},
		{name: "a merge that took effect", dag: task(orchestrate.TaskState_Verifying, true),
			want: []string{"dag merge t-20 got no reply", "took effect"}},
		{name: "a merge still waiting", dag: task(orchestrate.TaskState_Done, false), wantErr: true,
			want: []string{"still done", "rather than re-running it"}},
		{name: "a re-read that failed", cont: true, readErr: errors.New(rpcTimeoutText), wantErr: true,
			want: []string{"reading task t-20 again failed", "wakes you if it fails", "wsh jarvis dag status t-20"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			stubWavesrv(t)
			readRunDag = func(string, string) (*waveobj.TaskGroup, error) { return tc.dag, tc.readErr }
			out, err := dagMergeTimedOut(wshrpc.CommandDagMergeData{ChannelId: "ch", RunId: "r", TaskId: "t-20"}, tc.cont, errors.New(rpcTimeoutText))
			if (err != nil) != tc.wantErr {
				t.Fatalf("want error %v, got out %q err %v", tc.wantErr, out, err)
			}
			if err != nil {
				out = err.Error()
			}
			for _, w := range tc.want {
				if !strings.Contains(out, w) {
					t.Fatalf("want %q in:\n%s", w, out)
				}
			}
		})
	}
}

func TestDagReviewData(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "reviewer-run"})
	cmd.Flags().String("downstream", "", "")
	cmd.Flags().StringSlice("for", nil, "")
	if err := cmd.Flags().Set("downstream", "fmtDate moved"); err != nil {
		t.Fatal(err)
	}
	if err := cmd.Flags().Set("for", "t-1,3"); err != nil {
		t.Fatal(err)
	}
	got, err := dagReviewData(cmd, []string{"pass", "adds fmtDate"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "reviewer-run", Action: "review-pass", Notes: "adds fmtDate", Downstream: "fmtDate moved", DownstreamFor: []string{"t-1", "3"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review data = %+v, want %+v", got, want)
	}
	if _, err := dagReviewData(cmd, []string{"maybe", "x"}); err == nil {
		t.Fatal("an unknown verdict must be refused before it is sent")
	}
}

func TestDagPlanReviewData(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "plan-reviewer-run"})
	for _, verb := range []string{"pass", "fail", "accept"} {
		got, err := dagPlanReviewData(cmd, []string{verb, "the text"})
		if err != nil {
			t.Fatal(err)
		}
		want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "plan-reviewer-run", Action: "planreview-" + verb, Notes: "the text"}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("planreview %s data = %+v, want %+v", verb, got, want)
		}
	}
	if _, err := dagPlanReviewData(cmd, []string{"approve", "x"}); err == nil {
		t.Fatal("an unknown verb must be refused before it is sent")
	}
}

func TestDagFinalData(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "verifier-run"})
	cmd.Flags().String("unverified", "", "")
	got, err := dagFinalData(cmd, []string{"fail", "the defects"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "verifier-run", Action: "final-fail", Notes: "the defects"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("final fail data = %+v, want %+v", got, want)
	}
	if err := cmd.Flags().Set("unverified", "u"); err != nil {
		t.Fatal(err)
	}
	got, err = dagFinalData(cmd, []string{"pass", "the summary"})
	if err != nil {
		t.Fatal(err)
	}
	want = wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "verifier-run", Action: "final-pass", Notes: "the summary", Unverified: "u"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("final pass data = %+v, want %+v", got, want)
	}
	if _, err := dagFinalData(cmd, []string{"accept", "x"}); err == nil {
		t.Fatal("an unknown verdict must be refused before it is sent")
	}
	if dagFinalCmd.Flags().Lookup("unverified") == nil {
		t.Fatal("dag final must take --unverified")
	}
}

func TestDagReviewDataCarriesTheUnverifiedCaveat(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "reviewer-run"})
	cmd.Flags().String("downstream", "", "")
	cmd.Flags().StringSlice("for", nil, "")
	cmd.Flags().String("unverified", "", "")
	if err := cmd.Flags().Set("unverified", "u"); err != nil {
		t.Fatal(err)
	}
	got, err := dagReviewData(cmd, []string{"pass", "n"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "reviewer-run", Action: "review-pass", Notes: "n", Unverified: "u", DownstreamFor: []string{}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("review data = %+v, want %+v", got, want)
	}
}

func TestDagReviewExposesUnverifiedFlag(t *testing.T) {
	if dagReviewCmd.Flags().Lookup("unverified") == nil {
		t.Fatal("dag review must take --unverified")
	}
}

func TestDagNoteDataSendbackWithoutGuidance(t *testing.T) {
	cmd := newDagEscalateTestCmd(t, map[string]string{"channel": "ch", "runid": "run"})
	got, err := dagNoteData(cmd, "sendback", []string{"t-2"})
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandDagActionData{ChannelId: "ch", RunId: "run", TaskId: "t-2", Action: "sendback"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("sendback data = %+v, want %+v", got, want)
	}
}

func TestDagStatusLinesPrintTheUnverifiedCaveatWhole(t *testing.T) {
	caveat := strings.Repeat("u", 1500)
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "d", Tasks: []waveobj.TaskNode{{ID: "t-7", Label: "a", State: "done"}}},
		Digest: wshrpc.DagStatusDigest{
			Tasks:  []wshrpc.DagTaskDigest{{TaskId: "t-7", ReviewVerdict: "pass", ReviewNote: "adds fmtDate", ReviewUnverified: caveat}},
			Report: wshrpc.DagReportDigest{UnverifiedNotes: []wshrpc.DagUnverifiedNote{{TaskId: "t-7", Text: caveat}}},
		},
	}
	lines := dagStatusLines(rtn, 0)
	var task, report bool
	for _, l := range lines {
		task = task || l == "t-7 unverified: "+caveat
		report = report || l == "unverified  t-7: "+caveat
	}
	if !task || !report {
		t.Fatalf("status must print the caveat whole under the task and in the report, got:\n%s", strings.Join(lines, "\n"))
	}
}

func TestDagStatusLinesPrintResultAndReview(t *testing.T) {
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "d", Tasks: []waveobj.TaskNode{{ID: "t-1", Label: "a", State: "done"}, {ID: "t-2", Label: "b", State: "review-failed"}}},
		Digest: wshrpc.DagStatusDigest{Tasks: []wshrpc.DagTaskDigest{
			{TaskId: "t-1", ReportSections: []string{"differs", "not-verified", "found-not-fixed"}, ReviewVerdict: "pass", ReviewNote: "adds fmtDate", ReviewDownstream: "fmtDate is in util"},
			{TaskId: "t-2", ReviewVerdict: "fail", ReviewRound: 2, ReviewNote: "misses\nempty input"},
		}},
	}
	out := strings.Join(dagStatusLines(rtn, 0), "\n")
	for _, want := range []string{
		"t-1 report: differs, not verified, found not fixed (wsh jarvis dag report t-1)",
		"t-1 review pass: adds fmtDate · later tasks: fmtDate is in util",
		"t-2 review fail (failed rounds 2): misses empty input",
	} {
		if !strings.Contains(out, want) {
			t.Fatalf("status missing %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "result:") {
		t.Fatalf("status must not print a worker's result, got:\n%s", out)
	}
}

func TestReportPresenceLine(t *testing.T) {
	cases := map[string][]string{
		"t-3 report: done only (wsh jarvis dag report t-3)":    {"done"},
		"t-3 report: unstructured (wsh jarvis dag report t-3)": {"unstructured"},
		"t-3 report: for later (wsh jarvis dag report t-3)":    {"for-later"},
	}
	for want, sections := range cases {
		if got := reportPresenceLine("t-3", sections); got != want {
			t.Errorf("want %q, got %q", want, got)
		}
	}
}

const reportTestSummary = "## Done\nAdded it.\n\n## Differs from plan\nMoved the file.\n\n## Not verified\nNone\n\n## For later tasks\nNone\n\n## Found not fixed\nNone"

func TestDagReportText(t *testing.T) {
	legacy := "Added it, all good."
	cases := []struct {
		name, summary, section, want, wantErr string
	}{
		{name: "whole report", summary: reportTestSummary, want: reportTestSummary},
		{name: "one section", summary: reportTestSummary, section: "differs", want: "Moved the file."},
		{name: "an empty section", summary: reportTestSummary, section: "not-verified", want: "None"},
		{name: "unknown section", summary: reportTestSummary, section: "nope", wantErr: "done, differs, not-verified, for-later, found-not-fixed"},
		{name: "legacy whole", summary: legacy, want: legacy},
		{name: "legacy with a section", summary: legacy, section: "differs", wantErr: "predates sections; run without a section"},
	}
	for _, c := range cases {
		got, err := dagReportText(c.summary, c.section)
		if c.wantErr != "" {
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Errorf("%s: want error containing %q, got %v", c.name, c.wantErr, err)
			}
			continue
		}
		if err != nil || got != c.want {
			t.Errorf("%s: want %q, got %q (%v)", c.name, c.want, got, err)
		}
	}
}

func TestDagReportSummary(t *testing.T) {
	g := &waveobj.TaskGroup{Tasks: []waveobj.TaskNode{{ID: "t-1", RunID: "r1"}, {ID: "t-2"}, {ID: "t-3", RunID: "r3"}, {ID: "t-4", RunID: "r4"}}}
	runs := []*waveobj.Run{
		{ID: "r1", Evidence: &waveobj.RunEvidence{Summary: "x"}},
		{ID: "r3"},
	}
	if got, err := dagReportSummary(g, runs, "1"); err != nil || got != "x" {
		t.Fatalf("a bare number must read as t-N, got %q, %v", got, err)
	}
	for arg, want := range map[string]string{
		"t-9": "no task t-9", "t-2": "no worker run yet", "t-3": "not sealed a report", "t-4": "not in this run's channel",
	} {
		if _, err := dagReportSummary(g, runs, arg); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: want error containing %q, got %v", arg, want, err)
		}
	}
}

func TestDagStatusLinesPrintTheFinalStage(t *testing.T) {
	detail := "Final `node scripts/cdp/final-verify.mjs` failed (exit 1):\nFAIL board-layout\n" + strings.Repeat("x", 1500)
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "d", Status: "blocked"},
		Digest: wshrpc.DagStatusDigest{Final: &waveobj.FinalStage{
			State: "failed", Round: 1, Commit: "0123456789abcdef", OutDir: "/tmp/arc-final/d/1",
			Unverified: []string{"t-2: the timeout path has no test"}, Detail: detail,
		}},
	}
	out := strings.Join(dagStatusLines(rtn, 0), "\n")
	for _, want := range []string{
		"final   failed  round=1  commit=0123456  out=/tmp/arc-final/d/1",
		"final unverified: t-2: the timeout path has no test",
		"final failed: " + detail,
	} {
		if !strings.Contains(out, want) {
			t.Fatalf("status must print %q, got:\n%s", want, out)
		}
	}
}

func TestDagStatusLinesPrintTheRunningFinalStep(t *testing.T) {
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: &waveobj.TaskGroup{ID: "d", Status: "finalizing"},
		Digest: wshrpc.DagStatusDigest{Final: &waveobj.FinalStage{
			State: "checking", Round: 1, Step: "verify", StepTs: time.Now().Add(-72 * time.Second).UnixMilli(),
		}},
	}
	out := strings.Join(dagStatusLines(rtn, 0), "\n")
	if !strings.Contains(out, "final   checking  round=1  step=verify (1m12s)") {
		t.Fatalf("status must name the running step and how long it has run, got:\n%s", out)
	}
}

// a state-changing dag command that prints nothing on success cannot be told from one that did nothing (run
// 6c7652be's plan reviewer guessed): every action a dag command sends has its line
func TestDagDoneLineCoversEveryAction(t *testing.T) {
	for _, action := range []string{"approve", "retry", "escalate", "skip", "stop", "retry-cleanup", "forward", "amend", "tell", "sendback", "answer", "merge"} {
		if got := dagDoneLine(action, "t-3"); !strings.Contains(got, "task t-3") {
			t.Errorf("%s: line must name the task, got %q", action, got)
		}
	}
	if dagDoneLine("cancel", "t-3") == "" {
		t.Error("cancel has no line")
	}
	for _, action := range []string{"review-pass", "review-fail", "planreview-pass", "planreview-fail", "final-pass", "final-fail"} {
		if got := dagDoneLine(action, ""); !strings.HasSuffix(got, "Ending this session") {
			t.Errorf("%s ends the caller's session and must say so, got %q", action, got)
		}
	}
	if got := dagDoneLine("planreview-accept", ""); got == "" || strings.Contains(got, "Ending") {
		t.Errorf("accept keeps the lead's session, got %q", got)
	}
}

// run e5c81d8f: `dag cancel t-6` read as cancelling one task and ended the whole run, every worker and reviewer with
// it. The command still takes the task id it always did, and says in its help and its done line that it ends the run
// and that skip is how one task is dropped.
func TestDagCancelSaysItEndsTheWholeRun(t *testing.T) {
	c := dagCancelCmd()
	if c.Use != "cancel <task-id>" {
		t.Fatalf("cancel keeps its argument, got %q", c.Use)
	}
	if err := c.Args(c, []string{"t-6"}); err != nil {
		t.Fatalf("cancel still accepts one task id: %v", err)
	}
	for _, want := range []string{"whole run", "ignored", "wsh jarvis dag skip <task-id>"} {
		if !strings.Contains(c.Short+"\n"+c.Long, want) {
			t.Errorf("cancel's help must say %q, got:\n%s\n%s", want, c.Short, c.Long)
		}
	}
	if got := dagDoneLine("cancel", "t-6"); !strings.Contains(got, "whole run") || !strings.Contains(got, "dag skip") {
		t.Errorf("cancel's done line must say it ended the whole run and point at skip, got %q", got)
	}
}

func TestDagSkipSaysItDropsOneTaskAndTheRunGoesOn(t *testing.T) {
	c := dagSkipCmd()
	if c.Use != "skip <task-id>" {
		t.Fatalf("skip keeps its argument, got %q", c.Use)
	}
	if err := c.Args(c, []string{"t-6"}); err != nil {
		t.Fatalf("skip takes one task id: %v", err)
	}
	for _, want := range []string{"one task", "under review", "dag stop", "dag cancel"} {
		if !strings.Contains(c.Short+"\n"+c.Long, want) {
			t.Errorf("skip's help must say %q, got:\n%s\n%s", want, c.Short, c.Long)
		}
	}
	if got := dagDoneLine("skip", "t-6"); !strings.Contains(got, "task t-6") || !strings.Contains(got, "rest of the run goes on") {
		t.Errorf("skip's done line must name the task and say the run goes on, got %q", got)
	}
}

// stubWavesrv stands in for wavesrv's run lookup, dag read and submit for one test.
func stubWavesrv(t *testing.T) {
	t.Helper()
	rpc, lookup, read, send := RpcClient, lookupRunCtx, readRunDag, sendDagSubmit
	t.Cleanup(func() { RpcClient, lookupRunCtx, readRunDag, sendDagSubmit = rpc, lookup, read, send })
	RpcClient = &wshutil.WshRpc{}
}

const rpcTimeoutText = "EC-TIME: timeout waiting for response"

func TestDagIdsNamesTheLookupStepAndUsesTheCommandsBudget(t *testing.T) {
	stubWavesrv(t)
	var budget int64
	lookupRunCtx = func(timeoutMs int64) (*wshrpc.CommandJarvisCtxRtnData, error) {
		budget = timeoutMs
		return nil, errors.New(rpcTimeoutText)
	}
	_, _, err := dagIds(dagStatusCmd, dagSubmitTimeoutMs)
	if err == nil || err.Error() != "resolving this session's run (nothing was sent): "+rpcTimeoutText {
		t.Fatalf("a lookup timeout must name its step and say nothing was sent, got %v", err)
	}
	if budget != dagSubmitTimeoutMs {
		t.Fatalf("the lookup must get the budget of the call it serves, got %dms", budget)
	}
}

func failedPlanReviewDag(round int) *waveobj.TaskGroup {
	return &waveobj.TaskGroup{
		ID: "d", Status: orchestrate.DagStatus_PlanReview,
		Tasks:      []waveobj.TaskNode{{ID: "t-1", State: orchestrate.TaskState_Pending}},
		PlanReview: &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Failed, Round: round, Findings: "spec 4.1 has no task"},
	}
}

// amendedDag is a fast-track dag whose light review failed and whose lead's amended resubmit dispatched.
func amendedDag() *waveobj.TaskGroup {
	g := failedPlanReviewDag(1)
	g.Status = orchestrate.DagStatus_Running
	g.PlanReview.State, g.PlanReview.Amended = orchestrate.PlanReviewState_Accepted, true
	return g
}

func reviewingDag(round int) *waveobj.TaskGroup {
	g := failedPlanReviewDag(round)
	g.PlanReview = &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Reviewing, Round: round}
	return g
}

func TestDagSubmitTimeoutRereadsTheDag(t *testing.T) {
	passed := reviewingDag(1)
	passed.PlanReview.State, passed.Status = orchestrate.PlanReviewState_Passed, orchestrate.DagStatus_Running
	for _, tc := range []struct {
		name          string
		before, after *waveobj.TaskGroup
		rereadErr     error
		round         bool
		wantErr       bool
		want          []string
	}{
		{name: "a resubmit that landed", before: failedPlanReviewDag(1), after: reviewingDag(2),
			want: []string{"got no reply within", rpcTimeoutText, "but the plan landed; do not resend", "plan review  reviewing  round=2"}},
		{name: "an amended resubmit that dispatched", before: failedPlanReviewDag(1), after: amendedDag(),
			want: []string{"but the plan landed; do not resend", "plan review  accepted  round=1"}},
		{name: "a resubmit that did not land", before: failedPlanReviewDag(1), after: failedPlanReviewDag(1), wantErr: true,
			want: []string{"the plan did not land: its plan review is still round 1, failed", "resending the same command is safe"}},
		{name: "a first submit that landed", before: nil, after: reviewingDag(1),
			want: []string{"but the plan landed", "plan review  reviewing  round=1"}},
		{name: "a first submit that did not land", before: nil, after: nil, wantErr: true,
			want: []string{"the plan did not land: the run still holds no dag", "safe"}},
		{name: "a fix round that did not land", before: passed, after: passed, round: true, wantErr: true,
			want: []string{"the plan did not land: the dag still has its 1 tasks"}},
		{name: "a re-read that failed", before: failedPlanReviewDag(1), rereadErr: errors.New(rpcTimeoutText), wantErr: true,
			want: []string{"reading the dag again failed", "cannot tell whether the plan landed", "wsh jarvis dag status"}},
		{name: "a dag that already held a plan", before: passed, after: passed, wantErr: true,
			want: []string{"cannot tell whether the plan landed: the dag already held a plan"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			stubWavesrv(t)
			reads := 0
			readRunDag = func(string, string) (*waveobj.TaskGroup, error) {
				reads++
				if reads == 1 {
					return tc.before, nil
				}
				return tc.after, tc.rereadErr
			}
			sendDagSubmit = func(wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) {
				return nil, errors.New(rpcTimeoutText)
			}
			out, err := runDagSubmit(wshrpc.CommandDagSubmitData{ChannelId: "ch", RunId: "r", Round: tc.round})
			if reads != 2 {
				t.Fatalf("a timed-out submit must read the dag before and after, read %d times", reads)
			}
			if (err != nil) != tc.wantErr {
				t.Fatalf("want error %v, got out %q err %v", tc.wantErr, out, err)
			}
			if err != nil {
				out = err.Error()
			}
			for _, w := range tc.want {
				if !strings.Contains(out, w) {
					t.Fatalf("want %q in:\n%s", w, out)
				}
			}
		})
	}
}

func TestDagSubmitReportsThePlanReviewItStarted(t *testing.T) {
	stubWavesrv(t)
	readRunDag = func(string, string) (*waveobj.TaskGroup, error) { return failedPlanReviewDag(1), nil }
	sendDagSubmit = func(wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) { return reviewingDag(2), nil }
	out, err := runDagSubmit(wshrpc.CommandDagSubmitData{ChannelId: "ch", RunId: "r"})
	if err != nil || !strings.Contains(out, "dag d submitted (1 tasks") || !strings.Contains(out, "plan review  reviewing  round=2") {
		t.Fatalf("a landed submit must print the review round it opened, got %q, %v", out, err)
	}
}

func TestDagSubmitPassesOtherErrorsThroughWithoutRereading(t *testing.T) {
	stubWavesrv(t)
	reads := 0
	readRunDag = func(string, string) (*waveobj.TaskGroup, error) { reads++; return nil, nil }
	sendDagSubmit = func(wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) {
		return nil, errors.New("dag conflict: run r already holds a different dag")
	}
	_, err := runDagSubmit(wshrpc.CommandDagSubmitData{ChannelId: "ch", RunId: "r"})
	if err == nil || err.Error() != "dag conflict: run r already holds a different dag" || reads != 1 {
		t.Fatalf("a refused submit is reported as wavesrv said it, got %v after %d reads", err, reads)
	}
}

func TestDagSubmitStopsWhenTheFirstReadFails(t *testing.T) {
	stubWavesrv(t)
	readRunDag = func(string, string) (*waveobj.TaskGroup, error) { return nil, errors.New(rpcTimeoutText) }
	sendDagSubmit = func(wshrpc.CommandDagSubmitData) (*waveobj.TaskGroup, error) {
		t.Fatal("nothing may be sent when the dag could not be read first")
		return nil, nil
	}
	_, err := runDagSubmit(wshrpc.CommandDagSubmitData{ChannelId: "ch", RunId: "r"})
	if err == nil || !strings.HasPrefix(err.Error(), "reading the dag before submitting (nothing was sent): EC-TIME") {
		t.Fatalf("got %v", err)
	}
}

func TestDagStatusTellsAFailedPlanReviewFromOneInProgress(t *testing.T) {
	now := time.Now().UnixMilli()
	status := func(g *waveobj.TaskGroup) string {
		return strings.Join(dagStatusLines(&wshrpc.CommandDagStatusRtnData{Group: g}, now), "\n")
	}
	reviewing := reviewingDag(2)
	reviewing.PlanReview.Reviewers = []waveobj.PlanReviewer{{Lens: orchestrate.PlanReviewLens_Followup, State: orchestrate.PlanReviewerState_Reviewing, StartedTs: now - 90_000}}
	failed := failedPlanReviewDag(1)
	last := failedPlanReviewDag(orchestrate.MaxPlanReviewRounds)
	for _, tc := range []struct {
		g    *waveobj.TaskGroup
		want string
	}{
		{reviewing, "plan review  reviewing  round=2  for 1m30s  reviewers: Round-2 follow-up reviewing  the reviewers are at work; the round's verdict wakes the lead"},
		{failed, "plan review  failed  round=1  waiting on the lead's revised submit: spec 4.1 has no task"},
		{last, "the last round; waiting on the lead to put it to the human: spec 4.1 has no task"},
	} {
		if out := status(tc.g); !strings.Contains(out, tc.want) {
			t.Fatalf("want %q in:\n%s", tc.want, out)
		}
	}
	if strings.Contains(status(failed), "at work") || strings.Contains(status(reviewing), "waiting on the lead") {
		t.Fatal("a failed plan review must not read like one in progress")
	}
}

func TestPlanReviewLineTellsTheLightReview(t *testing.T) {
	now := time.Now().UnixMilli()
	// the human's accept and the lead's amendment read differently
	accepted := amendedDag().PlanReview
	accepted.Amended = false
	if amended := planReviewLine(amendedDag().PlanReview, now); amended == planReviewLine(accepted, now) ||
		!strings.Contains(amended, "the light review failed, then the lead amended the plan and it dispatched") {
		t.Fatalf("an amended review must not read as the human's accept, it reads %q", amended)
	}
	// a failed light round waits on an amendment that dispatches
	failedLight := func(round int, past []waveobj.PlanReviewRound, state string) *waveobj.PlanReviewStage {
		pr := failedPlanReviewDag(round).PlanReview
		pr.Reviewers = []waveobj.PlanReviewer{{Lens: orchestrate.PlanReviewLens_Light, State: state}}
		pr.PastRounds = past
		return pr
	}
	if got := planReviewLine(failedLight(1, nil, orchestrate.PlanReviewerState_Failed), now); !strings.Contains(got, "the light review; waiting on the lead's amended submit, which dispatches: spec 4.1 has no task") {
		t.Fatalf("a failed light round must say its amended submit dispatches, got %q", got)
	}
	// a light round is never the last: two light rounds still leave the full review its rounds
	past := []waveobj.PlanReviewRound{{Round: 1, Reviewers: []waveobj.PlanReviewer{{Lens: orchestrate.PlanReviewLens_Light, State: orchestrate.PlanReviewerState_Lost}}}}
	light := failedLight(orchestrate.MaxPlanReviewRounds, past, orchestrate.PlanReviewerState_Failed)
	if got, last := planReviewLine(light, now), planReviewLine(failedPlanReviewDag(orchestrate.MaxPlanReviewRounds).PlanReview, now); got == last || strings.Contains(got, "the last round") {
		t.Fatalf("a failed light round must not read as the last round, got %q", got)
	}
	// a lost light round has no findings to amend: its resubmit opens a fresh light review, so no amendment is promised
	lost := planReviewLine(failedLight(1, nil, orchestrate.PlanReviewerState_Lost), now)
	if strings.Contains(lost, "amended submit") || !strings.Contains(lost, "waiting on the lead's revised submit") {
		t.Fatalf("a lost light round must wait on a revised submit that is reviewed again, got %q", lost)
	}
}

func TestPlanReviewLineListsReviewers(t *testing.T) {
	now := time.Now().UnixMilli()
	live := &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Reviewing, Round: 1, Reviewers: []waveobj.PlanReviewer{
		{Lens: orchestrate.PlanReviewLens_Full, State: orchestrate.PlanReviewerState_Reviewing, StartedTs: now - 60_000},
		{Lens: orchestrate.PlanReviewLens_Second, State: orchestrate.PlanReviewerState_Passed, StartedTs: now - 120_000},
	}}
	// a round stored by a build that split the checklist into lenses still names them
	stored := &waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Reviewing, Round: 1, Reviewers: []waveobj.PlanReviewer{
		{Lens: orchestrate.PlanReviewLens_Full, State: orchestrate.PlanReviewerState_Reviewing, StartedTs: now - 60_000},
		{Lens: orchestrate.PlanReviewLens_Spec, State: orchestrate.PlanReviewerState_Passed, StartedTs: now - 120_000},
		{Lens: orchestrate.PlanReviewLens_Order, State: orchestrate.PlanReviewerState_Failed, StartedTs: now - 90_000},
		{Lens: orchestrate.PlanReviewLens_Tests, State: orchestrate.PlanReviewerState_Lost},
		{Lens: orchestrate.PlanReviewLens_Final, State: orchestrate.PlanReviewerState_Reviewing, StartedTs: now - 30_000},
	}}
	for _, tc := range []struct {
		pr   *waveobj.PlanReviewStage
		want string
	}{
		{live, "plan review  reviewing  round=1  for 2m  reviewers: Full review reviewing · Second pass passed"},
		{stored, "plan review  reviewing  round=1  for 2m  reviewers: Full review reviewing · Spec coverage passed · Task order and files failed · Tests and commands lost · Final coverage reviewing"},
	} {
		if got := planReviewLine(tc.pr, now); !strings.HasPrefix(got, tc.want) {
			t.Fatalf("got  %q\nwant %q...", got, tc.want)
		}
	}
	live.State = orchestrate.PlanReviewState_Failed
	if got := planReviewLine(live, now); strings.Contains(got, "reviewers:") {
		t.Fatalf("a settled round lists no reviewers, got %q", got)
	}
}

func TestPlanReviewFindingsTextIsTheFailedRoundsWholeFindings(t *testing.T) {
	// longer than the status line's quote and the wake's cap: the command is how the lead reads all of it
	findings := "[Spec coverage] no task for 4.1\n\n[Plan format] Task 3 has no Depends line\n\n[Tests] " + strings.Repeat("a long finding ", 400)
	got, err := planReviewFindingsText(&waveobj.PlanReviewStage{State: orchestrate.PlanReviewState_Failed, Round: 1, Findings: findings})
	if err != nil || got != findings {
		t.Fatalf("got %q, %v; want the findings with their block breaks", got, err)
	}
	for _, pr := range []*waveobj.PlanReviewStage{nil, {State: orchestrate.PlanReviewState_Reviewing, Round: 1}} {
		if _, err := planReviewFindingsText(pr); err == nil {
			t.Fatalf("no failed round: want an error, plan review %+v", pr)
		}
	}
}

// the wake names `dag planreview findings`, so the command has to be reachable under planreview and take the same
// run flags as its siblings
func TestPlanReviewFindingsIsASubcommandOfPlanReview(t *testing.T) {
	sub, _, err := dagPlanReviewCmd.Find([]string{"findings"})
	if err != nil || sub != dagPlanReviewFindingsCmd {
		t.Fatalf("planreview findings must resolve to its own command, got %v, %v", sub, err)
	}
	for _, flag := range []string{"runid", "channel"} {
		if dagPlanReviewFindingsCmd.Flags().Lookup(flag) == nil {
			t.Fatalf("planreview findings has no --%s flag", flag)
		}
	}
	if err := dagStatusCmd.Args(dagStatusCmd, []string{"t-1"}); err != nil {
		t.Fatalf("dag status takes one task id: %v", err)
	}
	if err := dagStatusCmd.Args(dagStatusCmd, []string{"t-1", "t-2"}); err == nil {
		t.Fatal("dag status takes at most one task id")
	}
}

// dag status <task> prints the dag's own line and that one task's part: its row, the failure the lead fixes from,
// its review and what the human told it, and nothing of any other task.
func TestDagTaskStatusLinesShowOnlyThatTask(t *testing.T) {
	g := &waveobj.TaskGroup{
		ID: "dag-1", Status: "blocked",
		Tasks: []waveobj.TaskNode{
			{ID: "t-0", Label: "a", State: orchestrate.TaskState_VerifyFailed, VerifyError: "exit 1: FAIL pkg/a"},
			{ID: "t-1", Label: "b", State: orchestrate.TaskState_ReviewFailed},
		},
	}
	rtn := &wshrpc.CommandDagStatusRtnData{
		Group: g,
		Digest: wshrpc.DagStatusDigest{
			Tasks: []wshrpc.DagTaskDigest{
				{TaskId: "t-0", HumanActions: []string{"resolve-merge"}},
				{TaskId: "t-1", HumanActions: []string{"approve", "sendback"}, ReviewVerdict: "fail", ReviewNote: "misses the empty case"},
			},
			Told: []wshrpc.DagTold{{TaskId: "t-0", Ts: 1, Text: "stop"}, {TaskId: "t-1", Ts: 1, Text: "use parseDate"}},
		},
	}
	lines, err := dagTaskStatusLines(rtn, 1000, "t-1")
	if err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(lines, "\n")
	for _, want := range []string{"dag dag-1  status=blocked", "approve,sendback", "misses the empty case", "use parseDate"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in:\n%s", want, joined)
		}
	}
	for _, other := range []string{"t-0", "FAIL pkg/a", "stop"} {
		if strings.Contains(joined, other) {
			t.Fatalf("t-1's status shows %q of another task:\n%s", other, joined)
		}
	}
	if _, err := dagTaskStatusLines(rtn, 1000, "t-9"); err == nil || !strings.Contains(err.Error(), "t-9") {
		t.Fatalf("an unknown task must error naming it, got %v", err)
	}
	// the dag-wide status still lists every task, so nothing of the whole-dag view moved
	all := strings.Join(dagStatusLines(rtn, 1000), "\n")
	for _, want := range []string{"t-0", "t-1", "FAIL pkg/a", "stop", "use parseDate"} {
		if !strings.Contains(all, want) {
			t.Fatalf("dag status without a task lost %q:\n%s", want, all)
		}
	}
}

// a pending task the engine holds back says why on its row: the worker cap or memory, once only in waveapp.log
func TestTaskSignalSaysWhyAReadyTaskIsHeldBack(t *testing.T) {
	td := wshrpc.DagTaskDigest{TaskId: "t-2", HeldReason: "the machine's memory is short"}
	if got := taskSignalWithHolder(orchestrate.TaskState_Pending, td, "", 0); got != "held: the machine's memory is short" {
		t.Fatalf("signal = %q", got)
	}
}
