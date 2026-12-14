// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const oneQuestionWake = "wake: 1 question waiting. wsh jarvis dag asks"

// settle has the scripted lead take the outstanding wake, so the next event is typed instead of held.
func (f *fakeLead) settle(ctx context.Context) {
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
}

func raiseOn(t *testing.T, oref, askId string) {
	t.Helper()
	agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{
		AskId: askId, BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "which way?"}},
	})
	g := &waveobj.TaskGroup{OID: "dag-1", ChannelId: wakeChannel, RunID: wakeRun}
	target := AskTarget{ChannelId: wakeChannel, RunID: wakeRun, TaskId: "t-2", AskId: askId}
	RaiseChildAsk(context.Background(), g, target, oref, "which way?")
}

// stubExpiredClears hands the sweep answers that never landed, putting them back in the registry the
// way ExpireClears does, once.
func stubExpiredClears(t *testing.T, restored map[string]agentask.PendingAsk) {
	t.Helper()
	orig := expireClearsFn
	expireClearsFn = func(int64) map[string]agentask.PendingAsk {
		for oref, p := range restored {
			agentask.GlobalRegistry.Set(oref, p)
		}
		out := restored
		restored = nil
		return out
	}
	t.Cleanup(func() { expireClearsFn = orig })
}

func unconfirmedAsk(owner string, misses int) agentask.PendingAsk {
	return agentask.PendingAsk{
		AskId: "a1", BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "which way?"}},
		Owner: owner, Deadline: 1, Note: agentask.AnswerUnconfirmedNote, Misses: misses,
		ChannelId: wakeChannel, RunId: wakeRun, TaskId: "t-2", DagOID: "dag-1",
	}
}

func TestRaisedAskIsLeadOwnedAndWakesLead(t *testing.T) {
	f := newFakeLead(t)
	raiseOn(t, "block:child-1", "a1")

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_Lead || p.Deadline != f.now+LeadAskDeadline.Milliseconds() ||
		p.RunId != wakeRun || p.TaskId != "t-2" || p.DagOID != "dag-1" {
		t.Fatalf("a raised ask belongs to the lead, with a deadline and its task, got %+v", p)
	}
	if len(f.sends) != 1 || f.sends[0] != oneQuestionWake {
		t.Fatalf("an idle lead is woken for the question, got %q", f.sends)
	}
	if f.countKind(waveobj.RunEventKindChildAsk) != 1 {
		t.Fatalf("want one child-ask row, got %+v", f.rows)
	}
}

// A held card (a spawn's Token burn card) raised in a worker is the human's from the start: it keeps its run and task,
// so the timeline and the run's question card name it, but the lead is not woken and has no deadline to wait out.
func TestRaisedHeldCardIsTheHumansAndWakesNoLead(t *testing.T) {
	f := newFakeLead(t)
	agentask.GlobalRegistry.Set("block:child-1", agentask.PendingAsk{
		AskId: "a1", BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "Start 4 agents?"}}, Hold: true,
	})
	g := &waveobj.TaskGroup{OID: "dag-1", ChannelId: wakeChannel, RunID: wakeRun}
	RaiseChildAsk(context.Background(), g, AskTarget{ChannelId: wakeChannel, RunID: wakeRun, TaskId: "t-2", AskId: "a1"}, "block:child-1", "Start 4 agents?")

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Deadline != 0 || p.RunId != wakeRun || p.TaskId != "t-2" || p.DagOID != "dag-1" {
		t.Fatalf("a held card is the human's, with its run and task and no lead deadline, got %+v", p)
	}
	if len(f.sends) != 0 {
		t.Fatalf("the lead is not woken for a held card, got %q", f.sends)
	}
	if f.countKind(waveobj.RunEventKindChildAsk) != 1 {
		t.Fatalf("want one child-ask row, got %+v", f.rows)
	}
	// the deadline sweep never hands it to the lead either
	f.now += 2 * LeadAskDeadline.Milliseconds()
	sweepAsks(context.Background())
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_User || len(f.sends) != 0 {
		t.Fatalf("after the sweep: owner %q, sends %q, want it still the human's and no wake", p.Owner, f.sends)
	}
}

func TestRaisedAskGoesToUserWhenLeadIsDead(t *testing.T) {
	f := newFakeLead(t)
	f.state.Alive = false
	PostWake(context.Background(), wakeChannel, wakeRun, finishedLine)

	raiseOn(t, "block:child-1", "a1")

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Note != leadDeadNote {
		t.Fatalf("a dead lead cannot own a new question, got %+v", p)
	}
	if len(f.sends) != 0 || f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("want no typing and one task-forwarded row, sends=%q rows=%+v", f.sends, f.rows)
	}
}

func TestLeadAskPastDeadlineMovesToUser(t *testing.T) {
	f := newFakeLead(t)
	f.state.State = baseds.AgentState_Working
	raiseOn(t, "block:child-1", "a1")
	ctx := context.Background()

	f.now += LeadAskDeadline.Milliseconds() - 1
	sweepAsks(ctx)
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("the lead keeps its question until the deadline, got %+v", p)
	}

	f.now++
	sweepAsks(ctx)
	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Note != askDeadlineNote {
		t.Fatalf("a question past its deadline moves to the user with why, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("want one task-forwarded row, got %+v", f.rows)
	}
}

func TestUnconfirmedAnswerComesBackToLead(t *testing.T) {
	f := newFakeLead(t)
	stubExpiredClears(t, map[string]agentask.PendingAsk{"block:child-1": unconfirmedAsk(agentask.AskOwner_Lead, 1)})

	sweepAsks(context.Background())

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_Lead || p.Deadline != f.now+LeadAskDeadline.Milliseconds() {
		t.Fatalf("an answer that never landed returns to the lead with a fresh deadline, got %+v", p)
	}
	if len(f.sends) != 1 || f.sends[0] != oneQuestionWake {
		t.Fatalf("the lead is told the question is back, got %q", f.sends)
	}
}

func TestSecondUnconfirmedAnswerIsForwardedToUser(t *testing.T) {
	f := newFakeLead(t)
	stubExpiredClears(t, map[string]agentask.PendingAsk{"block:child-1": unconfirmedAsk(agentask.AskOwner_User, 2)})

	sweepAsks(context.Background())

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Note != agentask.AnswerUnconfirmedNote {
		t.Fatalf("the second miss stays with the user, noted, got %+v", p)
	}
	if len(f.sends) != 0 || f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("want no typing and one task-forwarded row, sends=%q rows=%+v", f.sends, f.rows)
	}
}

// a restored session ask (no owning dag) is not a dag/lead concern: it goes straight back to the human
// through publishSessionAskFn, never through the dag's forward-to-user path.
func TestUnconfirmedSessionAnswerRepublishesToTheHuman(t *testing.T) {
	f := newFakeLead(t)
	var published []agentask.PendingAsk
	origPublish := publishSessionAskFn
	publishSessionAskFn = func(oref string, p agentask.PendingAsk) { published = append(published, p) }
	t.Cleanup(func() { publishSessionAskFn = origPublish })
	sessionAsk := agentask.PendingAsk{
		AskId: "a1", BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "which way?"}},
		Note: agentask.AnswerUnconfirmedNote,
	}
	stubExpiredClears(t, map[string]agentask.PendingAsk{"block:child-1": sessionAsk})

	sweepAsks(context.Background())

	if len(published) != 1 || published[0].AskId != "a1" || published[0].Note != agentask.AnswerUnconfirmedNote {
		t.Fatalf("want the session ask republished with its note, got %+v", published)
	}
	if len(f.sends) != 0 || f.countKind(waveobj.RunEventKindTaskForwarded) != 0 {
		t.Fatalf("a session ask is not the lead's or the dag's, sends=%q rows=%+v", f.sends, f.rows)
	}
}

func TestDispatchFailureWakesLeadAfterCommit(t *testing.T) {
	f := newFakeLead(t)
	g := &waveobj.TaskGroup{OID: "dag-1", ChannelId: wakeChannel, RunID: wakeRun, Tasks: []waveobj.TaskNode{{ID: "t-3", State: TaskState_Ready, Attempts: MaxAutoDispatchRetries, LastFailureKind: FailureKindSpawn}}}
	var afterCommit []func()

	failDispatch(context.Background(), g, "t-3", FailureKindSpawn, errors.New("pty refused"), &afterCommit)
	if len(f.sends) != 0 {
		t.Fatalf("nothing is typed before the failure persists, got %q", f.sends)
	}
	for _, fn := range afterCommit {
		fn()
	}

	want := "wake: task t-3 failed (spawn-failed): pty refused, retry spent. wsh jarvis dag status t-3"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("want %q, got %q", want, f.sends)
	}
}

func TestBlockedChildRunWakesLead(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})
	h.finishTask(t, "t-0", jarvis.RunStatus_Blocked)

	h.scheduleTimes(t, 1)

	want := "wake: task t-0 failed (unknown), retry spent. wsh jarvis dag status t-0"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("want %q, got %q", want, f.sends)
	}
}

// a worker whose run was cancelled while its dag went on reaches the lead as a stop nobody judged
func TestStoppedWorkerWakesLeadWithoutASpentRetry(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})
	h.finishTask(t, "t-0", jarvis.RunStatus_Cancelled)

	h.scheduleTimes(t, 1)

	want := taskFailedWake("t-0", FailureKindWorkerStopped, "")
	if len(f.sends) != 1 || f.sends[0] != want || strings.Contains(f.sends[0], "retry spent") {
		t.Fatalf("want one wake %q, got %q", want, f.sends)
	}
}

func TestChildFailureWakesLeadOnlyWhenRetryIsSpent(t *testing.T) {
	f := newFakeLead(t)
	h := newChildOutcomeHarness(t, 1)

	if err := HandleChildOutcome(h.ctx, h.workers[0], toolFlakeOutcome()); err != nil {
		t.Fatal(err)
	}
	if len(f.sends) != 0 {
		t.Fatalf("an automatically retried flake is not judgment, got %q", f.sends)
	}
	if err := HandleChildOutcome(h.ctx, h.workers[len(h.workers)-1], toolFlakeOutcome()); err != nil {
		t.Fatal(err)
	}

	want := "wake: task t-0 failed (tool_call_error): tool call errored: connection refused; exited with code 2 without reporting complete, retry spent. wsh jarvis dag status t-0"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("want %q, got %q", want, f.sends)
	}
}

func TestMergeConflictWakesLead(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})

	if err := MarkBlockedMerge(h.ctx, h.dagID, h.loadDag(t).Tasks[0].RunID); err != nil {
		t.Fatal(err)
	}

	want := "wake: merge conflict landing lane ending at task t-0. git status, then wsh jarvis dag status t-0"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("want %q, got %q", want, f.sends)
	}
}

func TestRunFinishedWakesLeadOnce(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})
	h.finishTask(t, "t-0", jarvis.RunStatus_Done)

	for i := 0; i < 3; i++ {
		h.scheduleTimes(t, 1)
		f.settle(h.ctx)
	}

	// the worker reported no commit, so the wake leads with the finished line and the final stage's outcome,
	// and carries that quiet line after them
	if len(f.sends) != 1 || !strings.HasPrefix(f.sends[0], runFinishedWake+"\n") || !strings.Contains(f.sends[0], "\nSince your last wake:\n") {
		t.Fatalf("the finished run wakes the lead once, got %q", f.sends)
	}
}

// The dag totals its tokens once it is done: the worker, whose transcript this harness never writes, is
// still a row, marked missing rather than dropped.
func TestRunFinishedTotalsUsageOnTheDag(t *testing.T) {
	newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})
	if got := h.loadDag(t).Usage; got != nil {
		t.Fatalf("usage before the dag is done = %+v, want none", got)
	}
	h.finishTask(t, "t-0", jarvis.RunStatus_Done)
	h.scheduleTimes(t, 1)

	want := []waveobj.UsageRow{{Role: "worker", TaskId: "t-0", Missing: true}}
	if got := h.loadDag(t).Usage; !reflect.DeepEqual(got, want) {
		t.Errorf("usage = %+v, want %+v", got, want)
	}
}

func TestDoneChildAndOpenGateDoNotWakeLead(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a", Gate: true}})
	h.finishTask(t, "t-0", jarvis.RunStatus_Done)

	h.scheduleTimes(t, 2)

	if got := h.loadDag(t).Status; got != DagStatus_AwaitingReview {
		t.Fatalf("setup: dag status = %q, want %q", got, DagStatus_AwaitingReview)
	}
	if len(f.sends) != 0 {
		t.Fatalf("a finished child and an open gate are not the lead's judgment, got %q", f.sends)
	}
}

func TestForwardTaskMovesPendingQuestionToUser(t *testing.T) {
	f := newFakeLead(t)
	h := newChildOutcomeHarness(t, 1)
	child, err := wstore.GetRun(h.ctx, h.channel, h.loadDag(t).Tasks[0].RunID)
	if err != nil {
		t.Fatal(err)
	}
	blocks := RunBlockORefs(h.ctx, child)
	if len(blocks) != 1 {
		t.Fatalf("setup: want the child's one worker block, got %q", blocks)
	}
	agentask.GlobalRegistry.Set(blocks[0], agentask.PendingAsk{
		AskId: "a1", Questions: []baseds.AgentAskQuestion{{Question: "which schema?"}}, Owner: agentask.AskOwner_Lead,
	})

	if err := ForwardTask(h.ctx, h.dagID, "t-0", "picking a schema is a product call"); err != nil {
		t.Fatal(err)
	}

	p, _ := agentask.GlobalRegistry.Get(blocks[0])
	if p.Owner != agentask.AskOwner_User || p.Note != "picking a schema is a product call" || p.RunId != h.runID || p.TaskId != "t-0" {
		t.Fatalf("the forwarded question belongs to the user, with the lead's note and its task, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("want one task-forwarded row, got %+v", f.rows)
	}
}

func setDagAutonomous(t *testing.T, ctx context.Context, dagID string, on bool) {
	t.Helper()
	if err := wstore.UpdateDag(ctx, dagID, func(g *waveobj.TaskGroup) error {
		g.Autonomous = on
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestForwardTaskRefusedWhenAutonomous(t *testing.T) {
	f := newFakeLead(t)
	h := newChildOutcomeHarness(t, 1)
	child, err := wstore.GetRun(h.ctx, h.channel, h.loadDag(t).Tasks[0].RunID)
	if err != nil {
		t.Fatal(err)
	}
	blocks := RunBlockORefs(h.ctx, child)
	if len(blocks) != 1 {
		t.Fatalf("setup: want the child's one worker block, got %q", blocks)
	}
	agentask.GlobalRegistry.Set(blocks[0], agentask.PendingAsk{
		AskId: "a1", Questions: []baseds.AgentAskQuestion{{Question: "which schema?"}}, Owner: agentask.AskOwner_Lead,
	})
	setDagAutonomous(t, h.ctx, h.dagID, true)

	err = ForwardTask(h.ctx, h.dagID, "t-0", "picking a schema is a product call")
	if err == nil || !strings.Contains(err.Error(), "autonomous") || !strings.Contains(err.Error(), "answer, retry, escalate, skip or send back") || !strings.Contains(err.Error(), "record the call and why in your report") {
		t.Fatalf("an autonomous run's lead decides itself, got %v", err)
	}
	if p, _ := agentask.GlobalRegistry.Get(blocks[0]); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("a refused forward moves no question, got %+v", p)
	}
	if n := f.countKind(waveobj.RunEventKindTaskForwarded); n != 0 {
		t.Fatalf("a refused forward records nothing, got %d task-forwarded rows", n)
	}

	setDagAutonomous(t, h.ctx, h.dagID, false)
	if err := ForwardTask(h.ctx, h.dagID, "t-0", "picking a schema is a product call"); err != nil {
		t.Fatal(err)
	}
	if p, _ := agentask.GlobalRegistry.Get(blocks[0]); p.Owner != agentask.AskOwner_User || f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("off, the question is forwarded as before, got %+v rows %+v", p, f.rows)
	}
}

func TestSweepAsksKeepsAnExpiredQuestionWithTheLeadWhenAutonomous(t *testing.T) {
	f := newFakeLead(t)
	ctx, dag := seedPendingDag(t)
	setDagAutonomous(t, ctx, dag.OID, true)
	agentask.GlobalRegistry.Set("block:child-1", agentask.PendingAsk{
		AskId: "a1", BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "which way?"}},
	})
	g := &waveobj.TaskGroup{OID: dag.OID, ChannelId: wakeChannel, RunID: wakeRun}
	RaiseChildAsk(ctx, g, AskTarget{ChannelId: wakeChannel, RunID: wakeRun, TaskId: "t-0", AskId: "a1"}, "block:child-1", "which way?")
	if len(f.sends) != 1 {
		t.Fatalf("setup: the raise wakes the lead, got %q", f.sends)
	}
	f.settle(ctx)

	f.now += LeadAskDeadline.Milliseconds()
	sweepAsks(ctx)

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_Lead || p.Deadline != f.now+LeadAskDeadline.Milliseconds() {
		t.Fatalf("an autonomous run's question stays with the lead with a fresh deadline, got %+v", p)
	}
	if len(f.sends) != 2 || f.sends[1] != oneQuestionWake {
		t.Fatalf("the lead is woken for the question again, got %q", f.sends)
	}
	if n := f.countKind(waveobj.RunEventKindTaskForwarded); n != 0 {
		t.Fatalf("nothing moves to the human, got %d task-forwarded rows", n)
	}
}

func TestTakeOverAskHandsLeadQuestionToHumanWithoutWakingLead(t *testing.T) {
	f := newFakeLead(t)
	h := newChildOutcomeHarness(t, 1)
	child, err := wstore.GetRun(h.ctx, h.channel, h.loadDag(t).Tasks[0].RunID)
	if err != nil {
		t.Fatal(err)
	}
	blocks := RunBlockORefs(h.ctx, child)
	if len(blocks) != 1 {
		t.Fatalf("setup: want the child's one worker block, got %q", blocks)
	}
	agentask.GlobalRegistry.Set(blocks[0], agentask.PendingAsk{
		AskId: "a1", Questions: []baseds.AgentAskQuestion{{Question: "which schema?"}}, Owner: agentask.AskOwner_Lead,
	})
	sendsBefore := len(f.sends)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatal(err)
	}

	p, _ := agentask.GlobalRegistry.Get(blocks[0])
	if p.Owner != agentask.AskOwner_User || p.Note != TakenOverNote || p.RunId != h.runID || p.TaskId != "t-0" {
		t.Fatalf("the taken question belongs to the user with the take-over note, got %+v", p)
	}
	var forwarded []map[string]any
	for _, row := range f.rows {
		if row["eventkind"] == waveobj.RunEventKindTaskForwarded {
			forwarded = append(forwarded, row)
		}
	}
	if len(forwarded) != 1 || forwarded[0]["by"] != ForwardedByHuman || forwarded[0]["taskid"] != "t-0" {
		t.Fatalf("want one task-forwarded row by the human for t-0, got %+v", forwarded)
	}
	if len(f.sends) != sendsBefore {
		t.Fatalf("a take-over must not type into the lead, got %q", f.sends[sendsBefore:])
	}
	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err == nil {
		t.Fatal("a question already waiting on the human cannot be taken over again")
	}
}

func TestTakeOverAskRejectsTaskWithNoQuestion(t *testing.T) {
	newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err == nil {
		t.Fatal("a task with no pending question has nothing to take over")
	}
	if err := TakeOverAsk(h.ctx, h.dagID, "t-9"); err == nil {
		t.Fatal("an unknown task has nothing to take over")
	}
}

// seedTakeOver gives task t-0 a worker question for the lead and the lead its own open ask, one question
// per header. It returns the worker question's oref. (Kael d977d702f)
func seedTakeOver(t *testing.T, leadHeaders ...string) (*fakeLead, *childOutcomeHarness, string) {
	t.Helper()
	f := newFakeLead(t)
	h := newChildOutcomeHarness(t, 1)
	child, err := wstore.GetRun(h.ctx, h.channel, h.loadDag(t).Tasks[0].RunID)
	if err != nil {
		t.Fatal(err)
	}
	blocks := RunBlockORefs(h.ctx, child)
	if len(blocks) != 1 {
		t.Fatalf("setup: want the child's one worker block, got %q", blocks)
	}
	agentask.GlobalRegistry.Set(blocks[0], agentask.PendingAsk{
		AskId: "a1", Questions: []baseds.AgentAskQuestion{{Question: "which schema?"}}, Owner: agentask.AskOwner_Lead,
	})
	if len(leadHeaders) > 0 {
		qs := make([]baseds.AgentAskQuestion, len(leadHeaders))
		for i, header := range leadHeaders {
			qs[i] = singleSelect()
			qs[i].Header = header
		}
		seedLeadOwnAsk(qs...)
	}
	return f, h, blocks[0]
}

func TestTakeOverAskAnswersLeadRelay(t *testing.T) {
	_, h, _ := seedTakeOver(t, "t-0")
	calls, release := stubLeadDelivery(t, nil)
	close(release)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-calls:
		if got.oref != leadAskOref() || got.askId != "lead-ask" {
			t.Fatalf("the answer goes to the lead's own ask, got %s/%s", got.oref, got.askId)
		}
		if len(got.answers) != 1 || got.answers[0].Text != jarvis.TakenOverRelayAnswer {
			t.Fatalf("the relay is answered with TakenOverRelayAnswer, got %+v", got.answers)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the lead's relay of the taken question was never answered")
	}
	select {
	case got := <-calls:
		t.Fatalf("the relay is answered once, got a second delivery %+v", got)
	case <-time.After(50 * time.Millisecond):
	}
}

func assertNoLeadDelivery(t *testing.T, calls chan deliveredAnswer) {
	t.Helper()
	select {
	case got := <-calls:
		t.Fatalf("the lead's question is not the relay and must not be answered, got %+v", got)
	case <-time.After(50 * time.Millisecond):
	}
	if _, ok := agentask.GlobalRegistry.Get(leadAskOref()); !ok {
		t.Fatal("the lead's own question stays pending")
	}
}

func TestTakeOverAskLeavesOtherLeadQuestion(t *testing.T) {
	_, h, _ := seedTakeOver(t, "Plan review")
	calls, release := stubLeadDelivery(t, nil)
	defer close(release)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatal(err)
	}
	assertNoLeadDelivery(t, calls)
}

func TestTakeOverAskLeavesMixedLeadAsk(t *testing.T) {
	_, h, _ := seedTakeOver(t, "t-0", "Plan review")
	calls, release := stubLeadDelivery(t, nil)
	defer close(release)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatal(err)
	}
	assertNoLeadDelivery(t, calls)
}

func TestTakeOverAskWithoutLeadQuestion(t *testing.T) {
	f, h, _ := seedTakeOver(t)
	calls, release := stubLeadDelivery(t, nil)
	defer close(release)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-calls:
		t.Fatalf("with no lead question nothing is answered, got %+v", got)
	case <-time.After(50 * time.Millisecond):
	}
	if n := f.countKind(waveobj.RunEventKindLeadWakeFailed); n != 0 {
		t.Fatalf("no lead question is not a failure, got %d lead-wake-failed rows", n)
	}
}

func TestTakeOverAskRelayDeliveryFailure(t *testing.T) {
	_, h, worker := seedTakeOver(t, "t-0")
	recorded := make(chan map[string]any, 1)
	appendRunEvent = func(_ context.Context, _, _, kind string, _ *int, detail any) {
		if kind == waveobj.RunEventKindLeadWakeFailed {
			recorded <- detail.(map[string]any)
		}
	}
	_, release := stubLeadDelivery(t, errors.New("pty closed"))
	close(release)

	if err := TakeOverAsk(h.ctx, h.dagID, "t-0"); err != nil {
		t.Fatalf("the take-over succeeds though the relay's answer fails: %v", err)
	}
	if p, _ := agentask.GlobalRegistry.Get(worker); p.Owner != agentask.AskOwner_User {
		t.Fatalf("the worker's question still moved to the human, got %+v", p)
	}
	select {
	case d := <-recorded:
		if reason, _ := d["reason"].(string); !strings.Contains(reason, "pty closed") {
			t.Fatalf("the row carries the delivery error, got %+v", d)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a failed relay answer is recorded as lead-wake-failed")
	}
}

func TestForwardTaskRecordsFailedTask(t *testing.T) {
	f := newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})
	h.finishTask(t, "t-0", jarvis.RunStatus_Blocked)
	h.scheduleTimes(t, 1)

	if err := ForwardTask(h.ctx, h.dagID, "t-0", "the test needs a staging key only the human has"); err != nil {
		t.Fatal(err)
	}

	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("a forwarded failure lands on the timeline, got %+v", f.rows)
	}
}

func TestForwardTaskRejectsNothingToForward(t *testing.T) {
	newFakeLead(t)
	h := newNotifyHarness(t, 1, []waveobj.TaskNode{{ID: "t-0", Label: "a"}})

	if err := ForwardTask(h.ctx, h.dagID, "t-0", "over to you"); err == nil {
		t.Fatal("a running task with no question has nothing to forward")
	}
	h.finishTask(t, "t-0", jarvis.RunStatus_Blocked)
	h.scheduleTimes(t, 1)
	if err := ForwardTask(h.ctx, h.dagID, "t-0", "  "); err == nil {
		t.Fatal("a forward without a note tells the human nothing")
	}
}

// the event is appended after the batch commits, so it carries the time the dispatch failed
func TestDispatchFailureEventKeepsItsOwnTime(t *testing.T) {
	newFakeLead(t)
	var stamped int64
	prev := appendRunEventAt
	appendRunEventAt = func(_ context.Context, ts int64, _, _, kind string, _ *int, _ any) {
		if kind == waveobj.RunEventKindTaskFailed {
			stamped = ts
		}
	}
	t.Cleanup(func() { appendRunEventAt = prev })
	g := &waveobj.TaskGroup{OID: "dag-1", ChannelId: wakeChannel, RunID: wakeRun, Tasks: []waveobj.TaskNode{{ID: "t-3", State: TaskState_Ready, Attempts: MaxAutoDispatchRetries, LastFailureKind: FailureKindSpawn}}}
	var afterCommit []func()

	failDispatch(context.Background(), g, "t-3", FailureKindSpawn, errors.New("pty refused"), &afterCommit)
	failed := time.Now().UnixMilli()
	time.Sleep(30 * time.Millisecond)
	for _, fn := range afterCommit {
		fn()
	}
	if stamped == 0 || stamped > failed {
		t.Fatalf("task-failed stamped %d, want the failure's time (at most %d)", stamped, failed)
	}
}

// timedEventsReachTheFakeLead sends an event appended with its own time to the fake lead's rows, which
// only capture the untimed seam. Call it after newFakeLead.
func timedEventsReachTheFakeLead(t *testing.T) {
	t.Helper()
	prev := appendRunEventAt
	appendRunEventAt = func(ctx context.Context, _ int64, channelId, runId, kind string, phaseIdx *int, detail any) {
		appendRunEvent(ctx, channelId, runId, kind, phaseIdx, detail)
	}
	restoreAfterStages(t, func() { appendRunEventAt = prev })
}

// A task wake carries the first fact the lead acts on, on one line, and names that task's status rather than the
// whole dag's; with no fact it says only what happened.
func TestTaskWakesCarryTheFactAndNameTheTasksStatus(t *testing.T) {
	cases := []struct{ name, got, want string }{
		{"review failed", reviewFailedWake("t-2", "1) misses the empty-input case.\n2) no test for the retry"),
			"wake: review failed for task t-2: 1) misses the empty-input case. wsh jarvis dag status t-2"},
		{"review failed, no note", reviewFailedWake("t-2", ""), "wake: review failed for task t-2. wsh jarvis dag status t-2"},
		{"task failed", taskFailedWake("t-1", FailureKindTimeout, "\nrequest timed out after 300s\nretrying"),
			"wake: task t-1 failed (timeout): request timed out after 300s, retry spent. wsh jarvis dag status t-1"},
		{"task failed, no detail", taskFailedWake("t-1", "", ""),
			"wake: task t-1 failed (unknown), retry spent. wsh jarvis dag status t-1"},
		{"verify failed", verifyFailedWake("t-0", "exit 1", "--- FAIL: TestLand (0.02s)\n    land_test.go:40: boom"),
			"wake: Verify failed after merging task t-0 (exit 1): --- FAIL: TestLand (0.02s). wsh jarvis dag status t-0"},
		{"verify timed out", verifyFailedWake("t-0", "timed out after 20m", ""),
			"wake: Verify failed after merging task t-0 (timed out after 20m). wsh jarvis dag status t-0"},
		{"merge conflict", mergeConflictWake("t-3", []string{"pkg/a.go", "pkg/b.go"}),
			"wake: merge conflict landing lane ending at task t-3 in pkg/a.go, pkg/b.go. wsh jarvis dag status t-3"},
		{"merge conflict, files unread", mergeConflictWake("t-3", nil),
			"wake: merge conflict landing lane ending at task t-3. git status, then wsh jarvis dag status t-3"},
		{"hung", taskHungWake("t-4", 7), "wake: task t-4 hung: silent 7m, process alive, no ask pending. wsh jarvis dag status t-4"},
		{"turn ended", taskTurnEndedWake("t-4"),
			"wake: task t-4's worker ended its turn without completing and is idle; its complete may not have landed or it stopped on a question. wsh jarvis dag status t-4"},
		{"turn failed", taskTurnFailedWake("t-4", "502 status code."), "wake: task t-4's worker is idle after its last turn failed: 502 status code. wsh jarvis dag status t-4"},
		{"worker gone", taskWorkerGoneWake("t-4"), "wake: task t-4's worker exited without reporting complete. wsh jarvis dag status t-4"},
		{"suspect", taskSuspectWake("t-4", "no progress"),
			"wake: task t-4 may be stuck: no progress. Tell it (`wsh jarvis dag tell t-4 \"…\"`), retry, escalate, or let it run. wsh jarvis dag status t-4"},
		{"merge refused", mergeFailedWake("t-4", "untracked file in the way\nmore"),
			"wake: git refused the merge landing lane ending at task t-4 (untracked file in the way). wsh jarvis dag status t-4"},
		{"note for later tasks", downstreamWake("t-5", "use  parseDate\nhere"),
			"wake: task t-5 passed review with a note for later tasks: use parseDate here. wsh jarvis dag status t-5"},
		{"note not delivered", downstreamMissedWake("t-5", "use parseDate", []string{"t-6, which is done"}),
			"wake: task t-5 passed review with a note for later tasks (not delivered to t-6, which is done): use parseDate. wsh jarvis dag status t-5"},
		{"for later not delivered", forLaterMissedWake("t-5", "For later tasks", "keep the flag", []string{"t-6, which is done"}),
			"wake: task t-5 passed review; its worker's For later tasks (not delivered to t-6, which is done): keep the flag. wsh jarvis dag status t-5"},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, c.got, c.want)
		}
	}
	long := taskFailedWake("t-1", FailureKindUnknown, strings.Repeat("x", 3*MaxFailureDetailLen))
	if len(long) > 2*MaxFailureDetailLen {
		t.Fatalf("a long detail must be cut, got %d chars", len(long))
	}
	// a worker's terminal tail is cut mid-rune at the byte limit: the wake is typed into the lead and must stay valid
	runes := taskFailedWake("t-1", FailureKindWorkerExit, "x"+strings.Repeat("⎿", MaxFailureDetailLen))
	if !utf8.ValidString(runes) {
		t.Fatalf("a cut through a multi-byte rune must not reach the lead, got %q", runes)
	}
}

// A worker whose run was cancelled while its dag went on was never retried and never judged: its wake says so and
// leaves the call to the lead, instead of claiming a retry was spent.
func TestWorkerStoppedWakeLeavesTheCallToTheLead(t *testing.T) {
	for _, detail := range []string{"", "worker stopped by a skip that could not finish"} {
		w := taskFailedWake("t-2", FailureKindWorkerStopped, detail)
		if strings.Contains(w, "retry spent") {
			t.Fatalf("a worker that was never retried must not read as a spent retry, got %q", w)
		}
		for _, want := range []string{"task t-2 failed (worker-stopped)", "not judged", "nothing retried it", "as you judge", "wsh jarvis dag status t-2"} {
			if !strings.Contains(w, want) {
				t.Fatalf("detail %q: want %q in %q", detail, want, w)
			}
		}
		if detail != "" && !strings.Contains(w, ": "+detail+".") {
			t.Fatalf("the first detail line rides along, got %q", w)
		}
	}
}
