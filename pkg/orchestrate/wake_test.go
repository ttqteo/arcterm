// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"bytes"
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	wakeChannel   = "ch-1"
	wakeRun       = "run-1"
	wakeLeadBlock = "5b1e0a52-2d5c-4c3b-9d8e-0f3b7c1a9e01"
	wakeLeadTab   = "7c2f1b63-3e6d-4d4c-8e9f-1a4c8d2b0f12"
	finishedLine  = "wake: run finished. wsh jarvis dag status"
)

// the engine and merge fixtures build store-backed runs with a dag and no lead worker; each of their
// judgment events would otherwise start a real launch goroutine that outlives its test
func init() {
	launchLeadFn = func(context.Context, string, string, string) {}
}

// stubLaunch records the wakes each started lead was launched with. The launch stays open until the test
// settles it with leadLaunched.
func stubLaunch(t *testing.T) *[]string {
	t.Helper()
	var launched []string
	old := launchLeadFn
	launchLeadFn = func(_ context.Context, _, _, wake string) { launched = append(launched, wake) }
	restoreAfterStages(t, func() { launchLeadFn = old })
	return &launched
}

const failedLine = "wake: task t-1 failed (tests), retry spent. wsh jarvis dag status"

// fakeLead scripts the lead's block and records what the adapter typed and appended.
type fakeLead struct {
	state leadState
	sends []string // "" is Enter alone
	rows  []map[string]any
	now   int64
}

func newFakeLead(t *testing.T) *fakeLead {
	t.Helper()
	f := &fakeLead{
		state: leadState{BlockId: wakeLeadBlock, TabId: wakeLeadTab, Alive: true, State: baseds.AgentState_Idle},
		now:   1_000_000,
	}
	origWakes, origState, origSend, origType, origNow, origAppend, origReg := wakes, leadStateFn, sendWakeFn, typeWakeFn, wakeNow, appendRunEvent, agentask.GlobalRegistry
	wakes = newWaker()
	agentask.GlobalRegistry = agentask.MakeRegistry()
	leadStateFn = func(context.Context, string, string) leadState { return f.state }
	sendWakeFn = func(_ string, text string) { f.sends = append(f.sends, text) }
	typeWakeFn = sendWakeFn
	wakeNow = func() int64 { return f.now }
	appendRunEvent = func(_ context.Context, _, _, kind string, _ *int, detail any) {
		row := map[string]any{"eventkind": kind}
		if d, ok := detail.(map[string]any); ok {
			for k, v := range d {
				row[k] = v
			}
		}
		f.rows = append(f.rows, row)
	}
	restoreAfterStages(t, func() {
		wakes, leadStateFn, sendWakeFn, typeWakeFn, wakeNow, appendRunEvent, agentask.GlobalRegistry = origWakes, origState, origSend, origType, origNow, origAppend, origReg
	})
	return f
}

// status moves the scripted lead to state and returns the event its hook would publish.
func (f *fakeLead) status(state string) *wps.WaveEvent {
	f.state.State = state
	oref := waveobj.MakeORef(waveobj.OType_Block, wakeLeadBlock).String()
	return &wps.WaveEvent{Event: wps.Event_AgentStatus, Data: baseds.AgentStatusData{ORef: oref, State: state}}
}

func (f *fakeLead) countKind(kind string) int {
	n := 0
	for _, r := range f.rows {
		if r["eventkind"] == kind {
			n++
		}
	}
	return n
}

func seedLeadAsk(oref, askId string, questions int) {
	qs := make([]baseds.AgentAskQuestion, questions)
	for i := range qs {
		qs[i] = baseds.AgentAskQuestion{Question: "which way?", Options: []baseds.AgentAskOption{{Label: "A"}, {Label: "B"}}}
	}
	agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{
		AskId: askId, BlockId: "child", Questions: qs,
		Owner: agentask.AskOwner_Lead, ChannelId: wakeChannel, RunId: wakeRun, TaskId: "t-0", DagOID: "dag-1",
	})
}

func TestWakeSendsToIdleLead(t *testing.T) {
	f := newFakeLead(t)
	PostWake(context.Background(), wakeChannel, wakeRun, finishedLine)
	if len(f.sends) != 1 || f.sends[0] != finishedLine {
		t.Fatalf("an idle lead gets the wake at once, got %q", f.sends)
	}
	if f.countKind(waveobj.RunEventKindLeadWoken) != 1 {
		t.Fatalf("a sent wake records one lead-woken row, got %+v", f.rows)
	}
}

func TestWakeTreatsWaitingAsAtPrompt(t *testing.T) {
	f := newFakeLead(t)
	f.state.State = baseds.AgentState_Waiting
	PostWake(context.Background(), wakeChannel, wakeRun, finishedLine)
	if len(f.sends) != 1 {
		t.Fatalf("a Claude lead idle past a minute reports waiting and must still be woken, got %q", f.sends)
	}
}

// run dca34385: a lead read working after its turn ended held the run-finished wake for 15 minutes, and
// waveapp.log said nothing of what the engine saw
func TestHeldWakeLogsWhatHoldsItOnce(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	f.state.State, f.state.Hook = baseds.AgentState_Working, baseds.AgentHook_PostToolUse
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	tickWakes(ctx)
	tickWakes(ctx)
	if len(f.sends) != 0 {
		t.Fatalf("a lead reading working is not at its prompt, got %q", f.sends)
	}
	if n := strings.Count(logged.String(), "holds its lead's wake"); n != 1 {
		t.Fatalf("held-wake lines = %d, want 1:\n%s", n, logged.String())
	}
	if !strings.Contains(logged.String(), `state "working" from PostToolUse, asking false`) {
		t.Fatalf("the line must name the state, the hook that reported it and the ask, got:\n%s", logged.String())
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 || f.sends[0] != finishedLine {
		t.Fatalf("the held wake goes out at the idle, got %q", f.sends)
	}
	// a later hold is a new case, and is logged again
	f.state.State, f.state.Hook = baseds.AgentState_Working, baseds.AgentHook_PreToolUse
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	if n := strings.Count(logged.String(), "holds its lead's wake"); n != 2 {
		t.Fatalf("held-wake lines = %d after a second hold, want 2:\n%s", n, logged.String())
	}
}

func TestWakeHeldWhileLeadsOwnQuestionIsOpen(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	leadOref := waveobj.MakeORef(waveobj.OType_Block, wakeLeadBlock).String()
	agentask.GlobalRegistry.Set(leadOref, agentask.PendingAsk{AskId: "lead-ask", BlockId: wakeLeadBlock})
	f.state.State = baseds.AgentState_Asking
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Waiting))
	tickWakes(ctx)
	if len(f.sends) != 0 {
		t.Fatalf("a Notification's waiting must not open the lead's question to typed input, got %q", f.sends)
	}
	agentask.GlobalRegistry.Drop(leadOref)
	tickWakes(ctx)
	if len(f.sends) != 1 || f.sends[0] != finishedLine {
		t.Fatalf("the held wake goes out once the question is answered, got %q", f.sends)
	}
}

// DeliverAnswer claims the ask before its first key, so a wake held for the question must keep waiting
// through the typing and on until the lead clears the ask, or it is typed into the open picker.
func TestWakeHeldWhileAnswerIsTypedUntilClear(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	leadOref := waveobj.MakeORef(waveobj.OType_Block, wakeLeadBlock).String()
	agentask.GlobalRegistry.Set(leadOref, agentask.PendingAsk{AskId: "lead-ask", BlockId: wakeLeadBlock, Questions: []baseds.AgentAskQuestion{singleSelect()}})
	f.state.State = baseds.AgentState_Waiting
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)

	typing, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	t.Cleanup(agentask.SetSendInputForTest(func(string, []byte) error {
		once.Do(func() { close(typing); <-release })
		return nil
	}))
	delivered := make(chan error, 1)
	go func() {
		_, err := agentask.DeliverAnswer(leadOref, "lead-ask", []baseds.AgentAnswerItem{{SelectedIndexes: []int{1}}})
		delivered <- err
	}()
	<-typing
	tickWakes(ctx)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Waiting))
	if len(f.sends) != 0 {
		t.Fatalf("a wake typed while the answer is typed corrupts it, got %q", f.sends)
	}
	close(release)
	if err := <-delivered; err != nil {
		t.Fatalf("deliver: %v", err)
	}
	tickWakes(ctx)
	if len(f.sends) != 0 {
		t.Fatalf("the picker is open until the lead clears the ask, got %q", f.sends)
	}
	agentask.GlobalRegistry.ConfirmClear(leadOref)
	tickWakes(ctx)
	if len(f.sends) != 1 || f.sends[0] != finishedLine {
		t.Fatalf("the held wake goes out once the lead clears the ask, got %q", f.sends)
	}
}

func TestWakeJoinsEventsHeldForBusyLead(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	for _, state := range []string{baseds.AgentState_Working, baseds.AgentState_Asking} {
		f.state.State = state
		PostWake(ctx, wakeChannel, wakeRun, "wake: task t-1 failed (tests), retry spent. wsh jarvis dag status")
		if len(f.sends) != 0 {
			t.Fatalf("a %s lead gets nothing yet, got %q", state, f.sends)
		}
	}
	PostWake(ctx, wakeChannel, wakeRun, "wake: merge conflict landing task t-2. git status")
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	want := "wake: task t-1 failed (tests), retry spent. wsh jarvis dag status\n" +
		"wake: task t-1 failed (tests), retry spent. wsh jarvis dag status\n" +
		"wake: merge conflict landing task t-2. git status"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("held events go out as one message when the lead goes idle, got %q", f.sends)
	}
}

func TestWakeConfirmedByWorkingIsNotRetried(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	PostWake(ctx, wakeChannel, wakeRun, "wake: second")
	if len(f.sends) != 1 {
		t.Fatalf("no second wake while one is outstanding, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	f.now += 3 * WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	if len(f.sends) != 1 {
		t.Fatalf("a confirmed wake is never retried, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 2 || f.sends[1] != "wake: second" {
		t.Fatalf("the held event goes out when the lead is idle again, got %q", f.sends)
	}
}

func TestWakeRetriesOnceThenLeadIsDead(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)

	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	if len(f.sends) != 2 || f.sends[1] != "" {
		t.Fatalf("the single retry presses Enter alone, got %q", f.sends)
	}
	if LeadDead(wakeRun) {
		t.Fatal("one unconfirmed wake is not a dead lead")
	}

	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	if !LeadDead(wakeRun) || len(f.sends) != 2 {
		t.Fatalf("an unconfirmed retry makes the lead dead with no further sends, dead=%v sends=%q", LeadDead(wakeRun), f.sends)
	}
	if f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 {
		t.Fatalf("want one lead-wake-failed row, got %+v", f.rows)
	}

	PostWake(ctx, wakeChannel, wakeRun, "wake: merge conflict landing task t-2. git status")
	if len(f.sends) != 2 || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 2 {
		t.Fatalf("a dead lead's events go on the timeline, not into its terminal: sends=%q rows=%+v", f.sends, f.rows)
	}

	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	if LeadDead(wakeRun) {
		t.Fatal("a lead that reports working is taking wakes again")
	}
}

func TestWakeToExitedLeadMovesQuestionsToUser(t *testing.T) {
	f := newFakeLead(t)
	f.state.Alive = false
	seedLeadAsk("block:child-1", "a1", 1)

	PokeWake(context.Background(), wakeChannel, wakeRun)

	if len(f.sends) != 0 || !LeadDead(wakeRun) {
		t.Fatalf("an exited lead is dead and gets nothing typed, dead=%v sends=%q", LeadDead(wakeRun), f.sends)
	}
	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Note != leadNotRunningNote {
		t.Fatalf("a dead lead's questions move to the user with the reason, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 {
		t.Fatalf("want one task-forwarded row, got %+v", f.rows)
	}
}

func TestWakeAnnouncesEachQuestionOnce(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	seedLeadAsk("block:child-1", "a1", 1)
	PokeWake(ctx, wakeChannel, wakeRun)
	if len(f.sends) != 1 || f.sends[0] != "wake: 1 question waiting. wsh jarvis dag asks" {
		t.Fatalf("want the one-question line, got %q", f.sends)
	}

	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 {
		t.Fatalf("an announced question does not wake the lead again, got %q", f.sends)
	}

	seedLeadAsk("block:child-2", "a2", 2)
	PokeWake(ctx, wakeChannel, wakeRun)
	if len(f.sends) != 2 || f.sends[1] != "wake: 3 questions waiting. wsh jarvis dag asks" {
		t.Fatalf("a new ask wakes the lead with the queue's question count, got %q", f.sends)
	}
}

func TestWakeReannouncesRestoredQuestion(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	seedLeadAsk("block:child-1", "a1", 1)
	PokeWake(ctx, wakeChannel, wakeRun)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	agentask.GlobalRegistry.Update("block:child-1", "a1", func(p *agentask.PendingAsk) { p.Misses = 1 })

	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))

	if len(f.sends) != 2 {
		t.Fatalf("a question back after a failed delivery is announced again, got %q", f.sends)
	}
}

func TestHandoffTypedAloneOnceTheLeadIsAtItsPrompt(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	// the lead is still in the turn that ran `dag submit`
	f.state.State = baseds.AgentState_Working
	PostHandoff(ctx, wakeChannel, wakeRun)
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	if len(f.sends) != 0 {
		t.Fatalf("a working lead gets nothing yet, got %q", f.sends)
	}

	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 || f.sends[0] != HandoffCompact {
		t.Fatalf("the handoff compaction goes out first and alone, got %q", f.sends)
	}
	if f.countKind(waveobj.RunEventKindLeadWoken) != 1 {
		t.Fatalf("the handoff records one lead-woken row, got %+v", f.rows)
	}

	// PreCompact reports working, and the SessionStart after the compaction reports idle
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 2 || f.sends[1] != finishedLine {
		t.Fatalf("the held wake follows once the compaction is over, got %q", f.sends)
	}
}

func TestHandoffUnconfirmedIsRetriedLikeAWake(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostHandoff(ctx, wakeChannel, wakeRun)
	if len(f.sends) != 1 || f.sends[0] != HandoffCompact {
		t.Fatalf("an idle lead gets the handoff at once, got %q", f.sends)
	}
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	if len(f.sends) != 2 || f.sends[1] != "" {
		t.Fatalf("an unconfirmed handoff is retried with Enter alone, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	f.now += 3 * WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	if len(f.sends) != 2 || LeadDead(wakeRun) {
		t.Fatalf("a confirmed handoff is done, sends=%q dead=%v", f.sends, LeadDead(wakeRun))
	}
}

func TestNoLeadRunLaunchesItsLeadAtTheFirstJudgmentEvent(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)

	PostWake(context.Background(), wakeChannel, wakeRun, failedLine)

	if len(*launched) != 1 || (*launched)[0] != failedLine {
		t.Fatalf("the first judgment event launches the lead with the wake as its first message, got %q", *launched)
	}
	if len(f.sends) != 0 || LeadDead(wakeRun) {
		t.Fatalf("a lead never launched is not dead and gets nothing typed, dead=%v sends=%q", LeadDead(wakeRun), f.sends)
	}
	if f.countKind(waveobj.RunEventKindLeadLaunched) != 1 || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 0 {
		t.Fatalf("want one lead-launched row and no lead-wake-failed row, got %+v", f.rows)
	}
}

func TestNoLeadQuestionLaunchesTheLeadAndStaysItsQuestion(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	seedLeadAsk("block:child-1", "a1", 1)

	PokeWake(context.Background(), wakeChannel, wakeRun)

	if len(*launched) != 1 || (*launched)[0] != "wake: 1 question waiting. wsh jarvis dag asks" {
		t.Fatalf("a question launches the lead with the question line, got %q", *launched)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("a question raised before the lead exists is still the lead's, got %+v", p)
	}
}

// decision 1: nobody has a judgment to make about a clean finish, and the engine closes the run itself
func TestCleanFinishWithNoLeadLaunchesNothing(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)

	PostWake(context.Background(), wakeChannel, wakeRun, finishedLine)

	if len(*launched) != 0 || len(f.rows) != 0 || LeadDead(wakeRun) {
		t.Fatalf("a clean finish starts no lead and records nothing: launched=%q rows=%+v dead=%v", *launched, f.rows, LeadDead(wakeRun))
	}
}

func TestEventsDuringALaunchWaitForTheLead(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	ctx := context.Background()

	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	tickWakes(ctx)
	if len(*launched) != 1 {
		t.Fatalf("one launch per lead while it starts, got %q", *launched)
	}

	f.state = leadState{BlockId: wakeLeadBlock, TabId: wakeLeadTab, Alive: true, State: baseds.AgentState_Idle}
	leadLaunched(ctx, wakeChannel, wakeRun, nil)
	tickWakes(ctx)

	if len(f.sends) != 1 || f.sends[0] != finishedLine {
		t.Fatalf("an event held while the lead started is typed once it is at its prompt, got %q", f.sends)
	}
}

// the spawn returns with the lead's tab in place before its process is running. Acceptance 4's second
// question arrived in that gap, the lead was judged dead three seconds after its launch, and every question
// went to the human.
func TestAQuestionWhileTheLaunchedLeadStartsWaitsForIt(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	stubLaunch(t)
	ctx := context.Background()
	seedLeadAsk("block:child-1", "a1", 1)
	PokeWake(ctx, wakeChannel, wakeRun)

	f.state = leadState{BlockId: wakeLeadBlock, TabId: wakeLeadTab, Starting: true}
	leadLaunched(ctx, wakeChannel, wakeRun, nil)
	seedLeadAsk("block:child-2", "a2", 2)
	PokeWake(ctx, wakeChannel, wakeRun)
	tickWakes(ctx)

	if LeadDead(wakeRun) {
		t.Fatal("a lead whose process is still starting is not dead")
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-2"); p.Owner == agentask.AskOwner_User {
		t.Fatalf("the question stays with the starting lead, got %+v", p)
	}
	f.state = leadState{BlockId: wakeLeadBlock, TabId: wakeLeadTab, Alive: true, State: baseds.AgentState_Idle}
	tickWakes(ctx)
	if len(f.sends) != 1 {
		t.Fatalf("the waiting question is typed once the lead is at its prompt, got %q", f.sends)
	}
}

func TestALaunchedLeadThatNeverStartsIsDead(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	stubLaunch(t)
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, failedLine)

	f.state = leadState{BlockId: wakeLeadBlock, TabId: wakeLeadTab, Starting: true}
	leadLaunched(ctx, wakeChannel, wakeRun, nil)
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)

	if !LeadDead(wakeRun) {
		t.Fatal("a lead still not running a wake-confirm timeout after its launch takes no wakes")
	}
}

func TestFailedLaunchHandsJudgmentToTheUser(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	stubLaunch(t)
	ctx := context.Background()
	seedLeadAsk("block:child-1", "a1", 1)
	PokeWake(ctx, wakeChannel, wakeRun)

	leadLaunched(ctx, wakeChannel, wakeRun, errors.New("no route for pi"))

	if !LeadDead(wakeRun) {
		t.Fatal("a lead that could not be started takes no wakes")
	}
	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || !strings.Contains(p.Note, leadLaunchFailedNote) || !strings.Contains(p.Note, "no route for pi") {
		t.Fatalf("its questions go to the user with why, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 {
		t.Fatalf("want one lead-wake-failed row, got %+v", f.rows)
	}
}

// seedDeadLeadRun is a stored owner run with a submitted dag, its lead not running, and one question its lead owns.
func seedDeadLeadRun(t *testing.T, autonomous bool) (*fakeLead, context.Context, *waveobj.TaskGroup) {
	t.Helper()
	f := newFakeLead(t)
	f.state.Alive = false
	ctx, dag := seedPendingDag(t)
	if err := wstore.UpdateRun(ctx, dag.ChannelId, dag.RunID, func(r *waveobj.Run) error {
		r.DagORef = dag.OID
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.UpdateDag(ctx, dag.OID, func(g *waveobj.TaskGroup) error {
		g.Autonomous = autonomous
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	seedRunAsk(dag, "block:child-1", "a1")
	return f, ctx, dag
}

func seedRunAsk(dag *waveobj.TaskGroup, oref, askId string) {
	agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{
		AskId: askId, BlockId: "child", Questions: []baseds.AgentAskQuestion{{Question: "which way?"}},
		Owner: agentask.AskOwner_Lead, ChannelId: dag.ChannelId, RunId: dag.RunID, TaskId: "t-0", DagOID: dag.OID,
	})
}

// stubRelaunch records the engine's automatic relaunches and answers each with fn's error.
func stubRelaunch(t *testing.T, fn func() error) *int {
	t.Helper()
	calls := 0
	old := relaunchLeadFn
	relaunchLeadFn = func(context.Context, string, string) error {
		calls++
		return fn()
	}
	restoreAfterStages(t, func() { relaunchLeadFn = old })
	return &calls
}

func killLead(ctx context.Context, dag *waveobj.TaskGroup) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	wakes.leadDiedLocked(ctx, dag.RunID, wakes.runLocked(dag.ChannelId, dag.RunID), leadNotRunningNote)
}

func TestLeadDiedRelaunchesAnAutonomousLead(t *testing.T) {
	_, ctx, dag := seedDeadLeadRun(t, true)
	calls := stubRelaunch(t, func() error { return nil })

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	waitStages(t)

	if *calls != 1 {
		t.Fatalf("a dead autonomous lead is relaunched once, got %d", *calls)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("its question stays with the lead, got %+v", p)
	}
}

func TestLeadDiedAutonomousRelaunchFailureMovesQuestionsToTheHuman(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	release := make(chan struct{})
	calls := stubRelaunch(t, func() error {
		<-release
		return errors.New("no route for pi")
	})

	killLead(ctx, dag)
	seedRunAsk(dag, "block:child-2", "a2")
	PokeWake(ctx, dag.ChannelId, dag.RunID)
	for _, oref := range []string{"block:child-1", "block:child-2"} {
		if p, _ := agentask.GlobalRegistry.Get(oref); p.Owner != agentask.AskOwner_Lead {
			t.Fatalf("while the relaunch runs, questions stay with the lead, got %+v", p)
		}
	}
	close(release)
	waitStages(t)

	if *calls != 1 {
		t.Fatalf("want one relaunch, got %d", *calls)
	}
	for _, oref := range []string{"block:child-1", "block:child-2"} {
		p, _ := agentask.GlobalRegistry.Get(oref)
		if p.Owner != agentask.AskOwner_User || !strings.Contains(p.Note, leadLaunchFailedNote) || !strings.Contains(p.Note, "no route for pi") {
			t.Fatalf("a failed relaunch moves the questions to the human with why, got %+v", p)
		}
	}
	if n := f.countKind(waveobj.RunEventKindTaskForwarded); n != 2 {
		t.Fatalf("want two task-forwarded rows, got %d", n)
	}
}

func TestLeadDiedPastTheRelaunchCapAutonomous(t *testing.T) {
	_, ctx, dag := seedDeadLeadRun(t, true)
	calls := stubRelaunch(t, func() error { return nil })

	for i := 1; i <= MaxAutoRelaunches; i++ {
		killLead(ctx, dag)
		waitStages(t)
		if p, _ := agentask.GlobalRegistry.Get("block:child-1"); *calls != i || p.Owner != agentask.AskOwner_Lead {
			t.Fatalf("death %d: want %d relaunches and the question with the lead, got %d, %+v", i, i, *calls, p)
		}
	}
	killLead(ctx, dag)
	waitStages(t)

	if *calls != MaxAutoRelaunches {
		t.Fatalf("a death past the cap relaunches nothing, got %d relaunches", *calls)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_User || p.Note != leadNotRunningNote {
		t.Fatalf("past the cap the question goes to the human as before, got %+v", p)
	}
}

func TestLeadDiedNonAutonomousIsUnchanged(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, false)
	calls := stubRelaunch(t, func() error { return nil })

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	waitStages(t)

	if *calls != 0 {
		t.Fatalf("a run that asks the human is never relaunched by the engine, got %d", *calls)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_User || p.Note != leadNotRunningNote {
		t.Fatalf("its question goes to the human as before, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 {
		t.Fatalf("want one task-forwarded and one lead-wake-failed row, got %+v", f.rows)
	}
}

// relaunchFixture is an owner run whose lead tab is stale, with the lead's spawn stubbed the way
// spawnRunWorkersWithPrompt does it: EnsureWorkers over jarvis.SpawnRunWorker, then the new oref persisted.
type relaunchFixture struct {
	*mergeFixture
	fake    *fakeLead
	spawns  int
	prompts []string
}

func newRelaunchFixture(t *testing.T) *relaunchFixture {
	t.Helper()
	f := &relaunchFixture{mergeFixture: newMergeFixture(t, []waveobj.TaskNode{{ID: "t-0", Label: "only"}}), fake: newFakeLead(t)}
	stampLeadTab(t, f.mergeFixture)
	f.fake.state = leadState{BlockId: wakeLeadBlock, TabId: "lead-tab"}
	oldSpawn, oldHook := jarvis.SpawnRunWorker, LaunchLeadHook
	jarvis.SpawnRunWorker = func(_ context.Context, _ runroute.Capability, _, _, _, prompt string, _ jarvis.RunWorkerOptions) (string, error) {
		f.spawns++
		f.prompts = append(f.prompts, prompt)
		return "tab:new-tab", nil
	}
	LaunchLeadHook = func(ctx context.Context, channelId, runId, prompt string) error {
		run, err := wstore.GetRun(ctx, channelId, runId)
		if err != nil {
			return err
		}
		spawned, err := jarvis.EnsureWorkers(ctx, run, runroute.Capability{}, "proj", prompt)
		if err != nil {
			return err
		}
		return wstore.UpdateRun(ctx, channelId, runId, func(r *waveobj.Run) error {
			for i, w := range spawned {
				r.Phases[i].WorkerOrefs = append(r.Phases[i].WorkerOrefs, w.ORef)
			}
			return nil
		})
	}
	restoreAfterStages(t, func() { jarvis.SpawnRunWorker, LaunchLeadHook = oldSpawn, oldHook })
	return f
}

func TestRelaunchLeadRefusesWhileTheLeadIsAlive(t *testing.T) {
	f := newRelaunchFixture(t)
	f.fake.state.Alive = true
	err := RelaunchLead(f.ctx, f.channel, f.ownerID)
	if err == nil || !strings.Contains(err.Error(), "still running") {
		t.Fatalf("a live lead must not be replaced, got %v", err)
	}
	if f.spawns != 0 || runTabID(f.owner(t)) != "lead-tab" {
		t.Fatalf("a refused relaunch changes nothing, got %d spawns, tab %q", f.spawns, runTabID(f.owner(t)))
	}
}

func TestRelaunchLeadReplacesTheStaleTabOref(t *testing.T) {
	f := newRelaunchFixture(t)
	if err := RelaunchLead(f.ctx, f.channel, f.ownerID); err != nil {
		t.Fatal(err)
	}
	if f.spawns != 1 {
		t.Fatalf("want one replacement lead spawned, got %d", f.spawns)
	}
	if got := f.owner(t).Phases[0].WorkerOrefs; len(got) != 1 || got[0] != "tab:new-tab" {
		t.Fatalf("the phase must name only the new tab, got %v", got)
	}
}

func TestRelaunchLeadResumesWakes(t *testing.T) {
	f := newRelaunchFixture(t)
	wakes.lock.Lock()
	wakes.leadDiedLocked(f.ctx, f.ownerID, wakes.runLocked(f.channel, f.ownerID), leadNotRunningNote)
	wakes.lock.Unlock()
	PostWake(f.ctx, f.channel, f.ownerID, failedLine)
	if len(f.fake.sends) != 0 || f.fake.countKind(waveobj.RunEventKindLeadWakeFailed) != 2 {
		t.Fatalf("a dead lead records the wake as failed, got sends %q rows %+v", f.fake.sends, f.fake.rows)
	}
	if err := RelaunchLead(f.ctx, f.channel, f.ownerID); err != nil {
		t.Fatal(err)
	}
	f.fake.state = leadState{BlockId: wakeLeadBlock, TabId: "new-tab", Alive: true, State: baseds.AgentState_Idle}
	PostWake(f.ctx, f.channel, f.ownerID, finishedLine)
	if len(f.fake.sends) != 1 || f.fake.sends[0] != finishedLine {
		t.Fatalf("a wake after the relaunch is delivered, got %q", f.fake.sends)
	}
	if f.fake.countKind(waveobj.RunEventKindLeadWakeFailed) != 2 {
		t.Fatalf("the wake must not be recorded as failed, got %+v", f.fake.rows)
	}
}

func TestRelaunchLeadCarriesTheHeldLines(t *testing.T) {
	f := newRelaunchFixture(t)
	wakes.lock.Lock()
	rw := wakes.runLocked(f.channel, f.ownerID)
	rw.lines = []wakeLine{{text: failedLine}}
	wakes.leadDiedLocked(f.ctx, f.ownerID, rw, leadNotRunningNote)
	wakes.lock.Unlock()
	PostWake(f.ctx, f.channel, f.ownerID, finishedLine)
	if err := RelaunchLead(f.ctx, f.channel, f.ownerID); err != nil {
		t.Fatal(err)
	}
	if len(f.prompts) != 1 {
		t.Fatalf("want one prompt, got %q", f.prompts)
	}
	p := f.prompts[0]
	for _, want := range []string{"replacement lead", "do not resubmit the plan", failedLine, finishedLine} {
		if !strings.Contains(p, want) {
			t.Errorf("prompt lacks %q:\n%s", want, p)
		}
	}
}

func TestQuietLinesWaitForAWake(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: adds fmtDate")
	if len(f.sends) != 0 {
		t.Fatalf("a quiet line must not wake the lead: %q", f.sends)
	}
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	want := failedLine + "\nSince your last wake:\nt-1 passed review: adds fmtDate"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("the wake must carry the quiet lines last, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 2 || f.sends[1] != finishedLine {
		t.Fatalf("delivered quiet lines must not repeat, got %q", f.sends)
	}
}

func TestQuietLinesAloneLaunchNoLead(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: adds fmtDate")
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	if len(*launched) != 0 {
		t.Fatalf("a clean finish with only quiet lines needs no lead, launched %q", *launched)
	}
}

// a launch that fails puts back what it carried: its recaps and caveats ride the next launch, not only its wake lines
// (run 1631c0ed t-10: launchLocked cleared rw.quiet and rw.caveats, and leadLaunched restored only the lines)
func TestAFailedLaunchKeepsItsQuietAndCaveatLines(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	stubRelaunch(t, func() error { return nil })

	PostQuiet(ctx, dag.ChannelId, dag.RunID, "t-1 passed review: adds fmtDate")
	PostCaveat(ctx, dag.ChannelId, dag.RunID, "t-1: the CDP screenshot was not taken")
	PostWake(ctx, dag.ChannelId, dag.RunID, failedLine)
	if len(*launched) != 1 {
		t.Fatalf("the judgment event launches the lead once, got %q", *launched)
	}
	setRunPaused(t, ctx, dag, true)
	leadLaunched(ctx, dag.ChannelId, dag.RunID, errors.New("no route for pi"))
	waitStages(t)
	setRunPaused(t, ctx, dag, false)
	tickWakes(ctx)
	if len(*launched) != 2 {
		t.Fatalf("the next flush after the resume launches the lead again, got %q", *launched)
	}
	for _, want := range []string{failedLine, "Since your last wake:", "t-1 passed review: adds fmtDate",
		"Unverified:", "t-1: the CDP screenshot was not taken"} {
		if !strings.Contains((*launched)[1], want) {
			t.Fatalf("the new launch carries %q, got:\n%s", want, (*launched)[1])
		}
	}
}

func TestLaunchedLeadGetsTheQuietLines(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: adds fmtDate")
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	want := failedLine + "\nSince your last wake:\nt-1 passed review: adds fmtDate"
	if len(*launched) != 1 || (*launched)[0] != want {
		t.Fatalf("the first lead must learn what landed before it, got %q", *launched)
	}
}

func TestWakeLeadsWithTheActionThenCaveatsThenRecaps(t *testing.T) {
	f := newFakeLead(t)
	f.state.State = baseds.AgentState_Working // hold everything until the lead is back at its prompt
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: recap one")
	PostCaveat(ctx, wakeChannel, wakeRun, "t-2: the CDP screenshot was not taken")
	PostQuiet(ctx, wakeChannel, wakeRun, "t-2 passed review: recap two")
	PostWake(ctx, wakeChannel, wakeRun, "wake: merge conflict in t-3")
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 {
		t.Fatalf("want one wake, got %q", f.sends)
	}
	want := strings.Join([]string{
		"wake: merge conflict in t-3",
		"Unverified:",
		"t-2: the CDP screenshot was not taken",
		"Since your last wake:",
		"t-1 passed review: recap one",
		"t-2 passed review: recap two",
	}, "\n")
	if f.sends[0] != want {
		t.Fatalf("wake order:\n%s\nwant:\n%s", f.sends[0], want)
	}
}

func TestWakePutsTheQuestionsLineRightAfterTheAction(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: recap")
	seedLeadAsk("block:child", "ask-1", 1)
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	want := finishedLine + "\nwake: 1 question waiting. wsh jarvis dag asks\nSince your last wake:\nt-1 passed review: recap"
	if len(f.sends) != 1 || f.sends[0] != want {
		t.Fatalf("action first, then questions, recaps last: %q", f.sends)
	}
}

func TestRunFinishedUnverifiedBlockComesBeforeTheRecaps(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: recap")
	finished := RunFinishedWake(&waveobj.FinalStage{State: FinalState_Unverified, Unverified: []string{"no screenshot: port taken"}})
	PostWake(ctx, wakeChannel, wakeRun, finished)
	if len(f.sends) != 1 || !strings.HasPrefix(f.sends[0], finished+"\n") {
		t.Fatalf("the finished block, with its unverified list, leads the wake: %q", f.sends)
	}
	if !strings.HasSuffix(f.sends[0], "Since your last wake:\nt-1 passed review: recap") {
		t.Fatalf("recaps come last: %q", f.sends[0])
	}
}

func TestACaveatAloneStartsNoWake(t *testing.T) {
	f := newFakeLead(t)
	PostCaveat(context.Background(), wakeChannel, wakeRun, "t-1: not verified")
	tickWakes(context.Background())
	if len(f.sends) != 0 {
		t.Fatalf("a caveat rides on the next wake, got %q", f.sends)
	}
}

func TestLaunchedLeadGetsTheActionFirst(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	ctx := context.Background()
	PostQuiet(ctx, wakeChannel, wakeRun, "t-1 passed review: adds fmtDate")
	PostCaveat(ctx, wakeChannel, wakeRun, "t-1: the CDP screenshot was not taken")
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	want := failedLine + "\nUnverified:\nt-1: the CDP screenshot was not taken\nSince your last wake:\nt-1 passed review: adds fmtDate"
	if len(*launched) != 1 || (*launched)[0] != want {
		t.Fatalf("the launch prompt leads with the action, got %q", *launched)
	}
}

func TestCaveatsAloneLaunchNoLead(t *testing.T) {
	f := newFakeLead(t)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	ctx := context.Background()
	PostCaveat(ctx, wakeChannel, wakeRun, "t-1: not verified")
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	want := failedLine
	if len(*launched) != 1 || (*launched)[0] != want {
		t.Fatalf("a clean finish drops its caveats with it, got %q", *launched)
	}
}

// LeadDead reports that runId's lead stopped taking wakes, so its judgment belongs to the human (G8).
func LeadDead(runId string) bool {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runs[runId]
	return rw != nil && rw.dead
}

func TestWakeGoesOverAnIdleSessionsStream(t *testing.T) {
	msgs, done := agentctl.Register("stream-idle")
	defer done()
	if !overStream("stream-idle", "wake: task 1 done", baseds.AgentState_Idle) {
		t.Fatalf("an idle session with a stream was left to be typed into")
	}
	if got := <-msgs; got.Text != "wake: task 1 done" || got.Compact != "" || got.MidTurn {
		t.Fatalf("stream got %+v", got)
	}
}

// typed, the handoff is the slash command; over a stream the mod is asked for the compaction itself.
func TestHandoffGoesOverAStreamAsACompaction(t *testing.T) {
	msgs, done := agentctl.Register("stream-handoff")
	defer done()
	if !overStream("stream-handoff", HandoffCompact, baseds.AgentState_Idle) {
		t.Fatalf("an idle session with a stream was left to be typed into")
	}
	if got := <-msgs; got.Text != HandoffCompact || got.Compact != handoffInstructions {
		t.Fatalf("stream got %+v", got)
	}
}

// a prompt would wait for the running turn to end; a tell is for the turn itself.
func TestTextForABusySessionJoinsItsTurnOverTheStream(t *testing.T) {
	msgs, done := agentctl.Register("stream-busy")
	defer done()
	if !overStream("stream-busy", "stop and rebase", baseds.AgentState_Working) {
		t.Fatalf("a working session with a stream was left to be typed into")
	}
	if got := <-msgs; got.Text != "stop and rebase" || !got.MidTurn {
		t.Fatalf("stream got %+v", got)
	}
}

// Enter alone would submit whatever the human is typing in the composer.
func TestRetryEnterIsNotTypedIntoASessionWithAStream(t *testing.T) {
	msgs, done := agentctl.Register("stream-retry")
	defer done()
	if !overStream("stream-retry", "", baseds.AgentState_Working) {
		t.Fatalf("the retry's Enter was left to be typed")
	}
	if len(msgs) != 0 {
		t.Fatalf("the retry sent %d messages over the stream", len(msgs))
	}
}

func TestSessionWithNoStreamIsTyped(t *testing.T) {
	if overStream("no-stream", "wake", baseds.AgentState_Idle) || overStream("no-stream", "", baseds.AgentState_Idle) {
		t.Fatalf("a session with no stream was not left to be typed into")
	}
}

// a mod handed the wake and never ran it: nothing is in the composer for Enter to submit.
func TestUnconfirmedStreamWakeIsRetypedWhole(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	_, done := agentctl.Register(wakeLeadBlock)
	defer done()
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)

	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)

	if len(f.sends) != 2 || f.sends[1] != finishedLine {
		t.Fatalf("the retry types the whole wake into a session with a stream, got %q", f.sends)
	}
}

func TestUnconfirmedHandoffIsDroppedAndTheLeadKeepsItsWakes(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostHandoff(ctx, wakeChannel, wakeRun)
	PostWake(ctx, wakeChannel, wakeRun, failedLine)

	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)

	if LeadDead(wakeRun) || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 0 {
		t.Fatalf("a compaction that never ran is not a dead lead, dead=%v rows=%+v", LeadDead(wakeRun), f.rows)
	}
	if got := f.sends[len(f.sends)-1]; got != failedLine {
		t.Fatalf("the held wake goes out once the handoff is given up on, got %q", f.sends)
	}
}

func TestLeadBackAtWorkGetsWhatItMissed(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	sent := len(f.sends)

	// the human typed into the lead's terminal
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	if f.countKind(waveobj.RunEventKindLeadRevived) != 1 {
		t.Fatalf("a lead back at work records one lead-revived row, got %+v", f.rows)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))

	if len(f.sends) != sent+1 || f.sends[sent] != failedLine {
		t.Fatalf("the event that arrived while the lead was given up on is its next wake, got %q", f.sends[sent:])
	}
}

func TestRelaunchRevivesALeadGivenUpOnWhoseProcessStillRuns(t *testing.T) {
	f := newRelaunchFixture(t)
	wakes.lock.Lock()
	wakes.leadDiedLocked(f.ctx, f.ownerID, wakes.runLocked(f.channel, f.ownerID), wakeUnconfirmedNote)
	wakes.lock.Unlock()
	PostWake(f.ctx, f.channel, f.ownerID, failedLine)
	f.fake.state = leadState{BlockId: wakeLeadBlock, TabId: "lead-tab", Alive: true, State: baseds.AgentState_Idle}

	if err := RelaunchLead(f.ctx, f.channel, f.ownerID); err != nil {
		t.Fatalf("a live lead given up on is taken back, got %v", err)
	}

	if f.spawns != 0 || runTabID(f.owner(t)) != "lead-tab" {
		t.Fatalf("a live lead is not replaced, got %d spawns, tab %q", f.spawns, runTabID(f.owner(t)))
	}
	if len(f.fake.sends) != 1 || f.fake.sends[0] != failedLine {
		t.Fatalf("the lead is woken with what it missed, got %q", f.fake.sends)
	}
	if f.fake.countKind(waveobj.RunEventKindLeadRevived) != 1 {
		t.Fatalf("want one lead-revived row, got %+v", f.fake.rows)
	}
}

// hangScript scripts what a hung lead's hold reads and does: the lead's process-tree CPU, which a test moves, and a
// stop that takes the lead's process down the way DestroyBlockController does.
type hangScript struct {
	cpu   int64
	known bool
	stops []string
}

func scriptHang(t *testing.T, f *fakeLead) *hangScript {
	t.Helper()
	h := &hangScript{cpu: 1000, known: true}
	prevTree, prevStop := childTreeSample, stopLeadFn
	childTreeSample = func(string) (treeSample, bool) { return treeSample{CPUMs: h.cpu}, h.known }
	stopLeadFn = func(blockId string) {
		h.stops = append(h.stops, blockId)
		f.state.Alive = false
	}
	restoreAfterStages(t, func() { childTreeSample, stopLeadFn = prevTree, prevStop })
	return h
}

// workingLead moves the scripted lead to the state a lead hung in one tool call reads: working, from PreToolUse.
func workingLead(f *fakeLead) {
	f.state.Alive, f.state.State, f.state.Hook = true, baseds.AgentState_Working, baseds.AgentHook_PreToolUse
}

// heldClock reads runId's hold clock.
func heldClock(runId string) (since, cpu int64) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runs[runId]
	if rw == nil {
		return 0, 0
	}
	return rw.heldSince, rw.heldCPUMs
}

// run 1cad2fd0: the lead's `dag merge` call never returned, and every wake after it waited behind the working state
// for 2h30m. A lead stuck that long with an idle process tree is stopped and its work handed over; RelaunchLead
// refuses nothing here because the process is gone by then, where a live lead would only be revived and hold again.
func TestHungLeadIsStoppedAndReplaced(t *testing.T) {
	f := newRelaunchFixture(t)
	if err := wstore.UpdateDag(f.ctx, f.dagID, func(g *waveobj.TaskGroup) error {
		g.Autonomous = true
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	f.fake.state = leadState{BlockId: wakeLeadBlock, TabId: "lead-tab"}
	workingLead(f.fake)
	h := scriptHang(t, f.fake)

	PostWake(f.ctx, f.channel, f.ownerID, failedLine)
	f.fake.now += LeadHungAfter.Milliseconds() - 1
	tickWakes(f.ctx)
	waitStages(t)
	if len(h.stops) != 0 || f.spawns != 0 {
		t.Fatalf("a lead held for less than %v is left alone, got stops %q, %d spawns", LeadHungAfter, h.stops, f.spawns)
	}

	f.fake.now++
	tickWakes(f.ctx)
	waitStages(t)

	if len(h.stops) != 1 || h.stops[0] != wakeLeadBlock {
		t.Fatalf("the hung lead's process is stopped once, got %q", h.stops)
	}
	var reasons []any
	for _, r := range f.fake.rows {
		if r["eventkind"] == waveobj.RunEventKindLeadWakeFailed {
			reasons = append(reasons, r["reason"])
		}
	}
	if len(reasons) != 1 || reasons[0] != leadHungNote {
		t.Fatalf("want one lead-wake-failed row saying %q, got %v", leadHungNote, reasons)
	}
	if f.spawns != 1 || len(f.prompts) != 1 {
		t.Fatalf("a replacement lead is started, not the old one revived, got %d spawns", f.spawns)
	}
	if !strings.Contains(f.prompts[0], "replacement lead") || !strings.Contains(f.prompts[0], failedLine) {
		t.Fatalf("the replacement is told what the hung lead never read:\n%s", f.prompts[0])
	}
	if got := f.owner(t).Phases[0].WorkerOrefs; len(got) != 1 || got[0] != "tab:new-tab" {
		t.Fatalf("the phase must name only the new tab, got %v", got)
	}
	if since, _ := heldClock(f.ownerID); since != 0 {
		t.Fatalf("the hand-over clears the hold clock, got %d", since)
	}

	// the replacement is not the hung lead: a later tick must not stop it for the old hold
	f.fake.state = leadState{BlockId: "new-block", TabId: "new-tab"}
	workingLead(f.fake)
	f.fake.now += 2 * LeadHungAfter.Milliseconds()
	tickWakes(f.ctx)
	waitStages(t)
	if len(h.stops) != 1 {
		t.Fatalf("the replacement lead was stopped for the old lead's hold: %q", h.stops)
	}
}

func TestHungLeadNonAutonomousHandsQuestionsToThePerson(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, false)
	workingLead(f)
	h := scriptHang(t, f)
	calls := stubRelaunch(t, func() error { return nil })

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	f.now += LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	waitStages(t)

	if len(h.stops) != 1 || h.stops[0] != wakeLeadBlock {
		t.Fatalf("the hung lead is stopped, got %q", h.stops)
	}
	if *calls != 0 {
		t.Fatalf("a run that asks the person is never relaunched by the engine, got %d", *calls)
	}
	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || p.Note != leadHungNote {
		t.Fatalf("the question goes to the person with the hang as its reason, got %+v", p)
	}
	if f.countKind(waveobj.RunEventKindTaskForwarded) != 1 || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 1 {
		t.Fatalf("want one task-forwarded and one lead-wake-failed row, got %+v", f.rows)
	}
}

// a lead running a long command uses CPU: it is judged again one window later, not stopped
func TestHeldWakeOnBusyLeadWaits(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	workingLead(f)
	h := scriptHang(t, f)
	window := LeadHungAfter.Milliseconds()

	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	started := f.now
	h.cpu += int64(float64(window) * IdleCPUShare * 2)
	f.now += window
	tickWakes(ctx)
	waitStages(t)

	if len(h.stops) != 0 || LeadDead(wakeRun) {
		t.Fatalf("a lead whose tree used CPU is busy, not hung: stops %q, dead %v", h.stops, LeadDead(wakeRun))
	}
	if since, cpu := heldClock(wakeRun); since != started+window || cpu != h.cpu {
		t.Fatalf("the clock restarts at now with the new reading, got since %d (want %d), cpu %d (want %d)", since, started+window, cpu, h.cpu)
	}

	f.now += window - 1
	tickWakes(ctx)
	waitStages(t)
	if len(h.stops) != 0 {
		t.Fatalf("the next judgment comes a whole window after the restart, got stops %q", h.stops)
	}
	f.now++
	tickWakes(ctx)
	waitStages(t)
	if len(h.stops) != 1 {
		t.Fatalf("an idle tree one window later is hung, got stops %q", h.stops)
	}
}

// a falling total is a child that exited, which is activity (sampleWorkerCPU counts it the same way)
func TestHeldWakeCountsAFallingCPUTotalAsBusy(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	workingLead(f)
	h := scriptHang(t, f)

	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	h.cpu -= 500
	f.now += LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	waitStages(t)

	if len(h.stops) != 0 {
		t.Fatalf("a tree whose CPU total fell had a child exit: busy, got stops %q", h.stops)
	}
}

// a tree with no reading (the process is gone, or the controller has no pid) is not judged hung from nothing
func TestHeldWakeWithoutACPUReadingStartsNoClock(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	workingLead(f)
	h := scriptHang(t, f)
	h.known = false

	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	f.now += 2 * LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	waitStages(t)
	if since, _ := heldClock(wakeRun); since != 0 || len(h.stops) != 0 {
		t.Fatalf("no reading, no clock: got since %d, stops %q", since, h.stops)
	}

	h.known = true
	tickWakes(ctx)
	if since, _ := heldClock(wakeRun); since != f.now {
		t.Fatalf("the clock starts at the first reading, got %d want %d", since, f.now)
	}
}

// a lead waiting on a person's answer is never counted, however long
func TestHeldWakeWhileAskingNeverHangs(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	h := scriptHang(t, f)
	leadOref := waveobj.MakeORef(waveobj.OType_Block, wakeLeadBlock).String()
	window := LeadHungAfter.Milliseconds()

	// held for the lead's own question from the start
	agentask.GlobalRegistry.Set(leadOref, agentask.PendingAsk{AskId: "lead-ask", BlockId: wakeLeadBlock})
	f.state.State, f.state.Hook = baseds.AgentState_Asking, baseds.AgentHook_PreToolUse
	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	f.now += 2 * window
	tickWakes(ctx)
	waitStages(t)
	if since, _ := heldClock(wakeRun); since != 0 || len(h.stops) != 0 {
		t.Fatalf("a hold for the lead's question never starts the clock: since %d, stops %q", since, h.stops)
	}

	// working first, then asking: the question ends the count
	agentask.GlobalRegistry.Drop(leadOref)
	workingLead(f)
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	tickWakes(ctx)
	if since, _ := heldClock(wakeRun); since != f.now {
		t.Fatalf("a lead working again starts the clock, got %d want %d", since, f.now)
	}
	agentask.GlobalRegistry.Set(leadOref, agentask.PendingAsk{AskId: "lead-ask-2", BlockId: wakeLeadBlock})
	f.state.State = baseds.AgentState_Asking
	f.now += 2 * window
	tickWakes(ctx)
	waitStages(t)
	if since, _ := heldClock(wakeRun); since != 0 || len(h.stops) != 0 {
		t.Fatalf("a lead that started asking is not hung: since %d, stops %q", since, h.stops)
	}
}

func TestHeldSinceResetsOnPrompt(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	workingLead(f)
	scriptHang(t, f)

	PostWake(ctx, wakeChannel, wakeRun, finishedLine)
	if since, cpu := heldClock(wakeRun); since != f.now || cpu != 1000 {
		t.Fatalf("a held wake starts the clock with the lead's CPU, got since %d, cpu %d", since, cpu)
	}
	f.now += 5_000
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 {
		t.Fatalf("the lead at its prompt gets the wake, got %q", f.sends)
	}
	if since, _ := heldClock(wakeRun); since != 0 {
		t.Fatalf("a delivered wake clears the clock, got %d", since)
	}

	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	f.now += 5_000
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	if since, _ := heldClock(wakeRun); since != f.now {
		t.Fatalf("a later hold is timed from its own start, got %d want %d", since, f.now)
	}
}

// the stop takes seconds, and the lead's process is gone before it returns: a tick in that stretch must not read the
// death as an ordinary one, or the run's row says the lead was not running instead of hung
func TestHungLeadStopInFlightPausesTheHold(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, false)
	workingLead(f)
	h := scriptHang(t, f)
	entered, release := make(chan struct{}), make(chan struct{})
	stopLeadFn = func(blockId string) {
		h.stops = append(h.stops, blockId)
		f.state.Alive = false
		close(entered)
		<-release
	}
	// a failed assertion below must not leave the stop blocked, or its stage outlives the test
	var releaseOnce sync.Once
	releaseStop := func() { releaseOnce.Do(func() { close(release) }) }
	t.Cleanup(releaseStop)

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	f.now += LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	<-entered
	tickWakes(ctx)
	PostWake(ctx, dag.ChannelId, dag.RunID, failedLine)

	if LeadDead(dag.RunID) || f.countKind(waveobj.RunEventKindLeadWakeFailed) != 0 {
		t.Fatalf("a lead mid-stop is not handed over as an ordinary death yet, got %+v", f.rows)
	}
	releaseStop()
	waitStages(t)

	if len(h.stops) != 1 || !LeadDead(dag.RunID) {
		t.Fatalf("one stop, then the lead is handed over, got stops %q, dead %v", h.stops, LeadDead(dag.RunID))
	}
	var reasons []any
	for _, r := range f.rows {
		if r["eventkind"] == waveobj.RunEventKindLeadWakeFailed {
			reasons = append(reasons, r["reason"])
		}
	}
	if len(reasons) != 1 || reasons[0] != leadHungNote {
		t.Fatalf("the hand-over names the hang, got %v", reasons)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_User || p.Note != leadHungNote {
		t.Fatalf("the question goes to the person with the hang as its reason, got %+v", p)
	}
}

// DestroyBlockController waits on the process with no timeout of its own, so a stop that never returns must not
// strand the run: the lead's questions go to the person, and the lead is not replaced beside a process still running.
func TestHungLeadStopThatNeverReturnsHandsQuestionsToThePerson(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	workingLead(f)
	scriptHang(t, f)
	calls := stubRelaunch(t, func() error { return nil })
	block := make(chan struct{})
	stopLeadFn = func(string) { <-block }
	t.Cleanup(func() { close(block) })
	oldWait := leadStopWait
	leadStopWait = 20 * time.Millisecond
	restoreAfterStages(t, func() { leadStopWait = oldWait })

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	f.now += LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	waitStages(t)

	p, _ := agentask.GlobalRegistry.Get("block:child-1")
	if p.Owner != agentask.AskOwner_User || !strings.Contains(p.Note, leadHungNote) {
		t.Fatalf("a stop that does not finish hands the question to the person with the hang as its reason, got %+v", p)
	}
	if *calls != 0 || LeadDead(dag.RunID) {
		t.Fatalf("a lead whose process still runs is not replaced: %d relaunches, dead %v", *calls, LeadDead(dag.RunID))
	}
	if since, _ := heldClock(dag.RunID); since != 0 {
		t.Fatalf("the clock is cleared so the next flush restarts it, got %d", since)
	}
}

// The next flush restarts a hung lead's clock, so a lead whose stop never returns is judged hung again every
// LeadHungAfter. Each judgment started another DestroyBlockController that never returned either: one more stranded
// goroutine per retry. A stop already under way for the block is waited on instead.
func TestStopLeadBoundedJoinsAStopStillUnderWay(t *testing.T) {
	prevStop, prevWait := stopLeadFn, leadStopWait
	t.Cleanup(func() { stopLeadFn, leadStopWait = prevStop, prevWait })
	var mu sync.Mutex
	calls := map[string]int{}
	block := make(chan struct{})
	stopLeadFn = func(blockId string) {
		mu.Lock()
		calls[blockId]++
		mu.Unlock()
		if blockId == "hung" {
			<-block
		}
	}
	leadStopWait = 20 * time.Millisecond

	for i := range 2 {
		if stopLeadBounded("hung") {
			t.Fatalf("stop %d: a stop that never returns reports done", i+1)
		}
	}
	if !stopLeadBounded("other") {
		t.Fatal("another block's stop waits on its own process, not the hung one")
	}
	mu.Lock()
	if calls["hung"] != 1 || calls["other"] != 1 {
		t.Fatalf("stops started = %v, want one per block while the first still runs", calls)
	}
	mu.Unlock()

	close(block)
	deadline := time.Now().Add(2 * time.Second)
	for {
		stopLeadsMu.Lock()
		_, inFlight := stopLeadsInFlight["hung"]
		stopLeadsMu.Unlock()
		if !inFlight {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the finished stop is still recorded as under way")
		}
		time.Sleep(time.Millisecond)
	}
	if !stopLeadBounded("hung") {
		t.Fatal("a stop after the last one returned waits on its own call")
	}
	mu.Lock()
	defer mu.Unlock()
	if calls["hung"] != 2 {
		t.Fatalf("stops of the hung block = %d, want a new one once the first returned", calls["hung"])
	}
}

// setRunPaused marks the dag's owner run paused, as a pause leaves the top-level run, or clears the mark as the resume does.
func setRunPaused(t *testing.T, ctx context.Context, dag *waveobj.TaskGroup, paused bool) {
	t.Helper()
	if err := wstore.UpdateRun(ctx, dag.ChannelId, dag.RunID, func(r *waveobj.Run) error {
		if paused {
			jarvis.SetRunPause(r, &waveobj.RunPause{PausedTs: 1, By: "manual"})
		} else {
			jarvis.ClearRunPause(r, 2)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

// A pause ends the lead's process by design (jarvis.SuspendRunWorker). Judging that lead dead started a replacement lead
// two seconds after the pause of run 1cad2fd0, and the replacement took the run's lead tab: the lead the resume then
// reopened, in the old tab, had no run context.
func TestAPausedRunsLeadIsNotDeclaredDeadOrReplaced(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	calls := stubRelaunch(t, func() error { return nil })
	setRunPaused(t, ctx, dag, true)

	PostWake(ctx, dag.ChannelId, dag.RunID, failedLine)
	PokeWake(ctx, dag.ChannelId, dag.RunID)
	f.now += WakeConfirmTimeout.Milliseconds()
	tickWakes(ctx)
	waitStages(t)

	if *calls != 0 || LeadDead(dag.RunID) {
		t.Fatalf("a lead its own pause stopped is not replaced: %d relaunches, dead %v", *calls, LeadDead(dag.RunID))
	}
	if n := f.countKind(waveobj.RunEventKindLeadWakeFailed); n != 0 {
		t.Fatalf("a paused lead is not handed over as dead, got %d lead-wake-failed rows", n)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("its question stays with the lead through the pause, got %+v", p)
	}

	// the resume reopens the lead; the next tick hands it what was held while it was away
	setRunPaused(t, ctx, dag, false)
	f.state.Alive, f.state.State = true, baseds.AgentState_Idle
	tickWakes(ctx)
	if len(f.sends) != 1 || !strings.Contains(f.sends[0], failedLine) {
		t.Fatalf("the wake held through the pause is typed once the lead is back at its prompt, got %q", f.sends)
	}
}

func TestAPausedRunsDeadLeadIsNotReplacedByAQuestion(t *testing.T) {
	_, ctx, dag := seedDeadLeadRun(t, true)
	calls := stubRelaunch(t, func() error { return nil })
	wakes.lock.Lock()
	wakes.runLocked(dag.ChannelId, dag.RunID).dead = true
	wakes.lock.Unlock()
	setRunPaused(t, ctx, dag, true)

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	waitStages(t)

	if *calls != 0 {
		t.Fatalf("a question raised during a pause relaunches no lead, got %d relaunches", *calls)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("the question stays where it is, got %+v", p)
	}
}

// a wake typed just before the pause went to a process the pause ended: it is neither retried into the reopened lead as
// a bare Enter nor held against that lead as unconfirmed, it is simply to be sent again
func TestAWakeTypedBeforeAPauseIsSentAgainAfterTheResume(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	f.state.Alive, f.state.State = true, baseds.AgentState_Idle
	calls := stubRelaunch(t, func() error { return nil })

	PostWake(ctx, dag.ChannelId, dag.RunID, finishedLine)
	if len(f.sends) != 1 {
		t.Fatalf("the idle lead takes the wake at once, got %q", f.sends)
	}
	setRunPaused(t, ctx, dag, true)
	f.state.Alive = false
	for range 3 {
		f.now += WakeConfirmTimeout.Milliseconds()
		tickWakes(ctx)
	}
	waitStages(t)
	if *calls != 0 || LeadDead(dag.RunID) || len(f.sends) != 1 {
		t.Fatalf("an unconfirmed wake does not count against a paused lead: %d relaunches, dead %v, sends %q", *calls, LeadDead(dag.RunID), f.sends)
	}

	setRunPaused(t, ctx, dag, false)
	f.state.Alive, f.state.State = true, baseds.AgentState_Idle
	tickWakes(ctx)
	if len(f.sends) != 2 || !strings.Contains(f.sends[1], finishedLine) {
		t.Fatalf("the reopened lead is sent the wake again, whole, got %q", f.sends)
	}
}

// the hang stop takes seconds, and a pause can land in them: the pause ends the lead's process on purpose, so the stop
// finding it gone is not a hang to hand over. Handing it over replaced the lead under the pause (run 1cad2fd0).
func TestAPauseDuringAHangStopKeepsTheLeadForTheResume(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	workingLead(f)
	h := scriptHang(t, f)
	calls := stubRelaunch(t, func() error { return nil })
	entered, release := make(chan struct{}), make(chan struct{})
	stopLeadFn = func(blockId string) {
		h.stops = append(h.stops, blockId)
		f.state.Alive = false
		close(entered)
		<-release
	}
	// a failed assertion below must not leave the stop blocked, or its stage outlives the test
	var releaseOnce sync.Once
	releaseStop := func() { releaseOnce.Do(func() { close(release) }) }
	t.Cleanup(releaseStop)

	PokeWake(ctx, dag.ChannelId, dag.RunID)
	PostWake(ctx, dag.ChannelId, dag.RunID, failedLine)
	f.now += LeadHungAfter.Milliseconds()
	tickWakes(ctx)
	<-entered
	setRunPaused(t, ctx, dag, true)
	releaseStop()
	waitStages(t)

	if len(h.stops) != 1 {
		t.Fatalf("the hung lead is stopped once, got %q", h.stops)
	}
	if *calls != 0 || LeadDead(dag.RunID) {
		t.Fatalf("a lead the pause ended is not replaced: %d relaunches, dead %v", *calls, LeadDead(dag.RunID))
	}
	if n := f.countKind(waveobj.RunEventKindLeadWakeFailed); n != 0 {
		t.Fatalf("a paused lead is not handed over as hung, got %d lead-wake-failed rows", n)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("its question stays with the lead through the pause, got %+v", p)
	}
	if since, _ := heldClock(dag.RunID); since != 0 || len(f.sends) != 0 {
		t.Fatalf("the clock is cleared and nothing is typed under the pause, got since %d, sends %q", since, f.sends)
	}

	// the resume reopens the lead; the next tick hands it what was held while it was away
	setRunPaused(t, ctx, dag, false)
	f.state.Alive, f.state.State = true, baseds.AgentState_Idle
	tickWakes(ctx)
	if len(f.sends) != 1 || !strings.Contains(f.sends[0], failedLine) {
		t.Fatalf("the wake held through the pause is typed to the reopened lead, got %q", f.sends)
	}
}

// the same for a launch: one that fails while the run is paused leaves the lead to the resume, with everything the
// launch carried back on the queue, the question line included
func TestAPauseDuringALeadLaunchKeepsItsLinesWhenTheLaunchFails(t *testing.T) {
	f, ctx, dag := seedDeadLeadRun(t, true)
	f.state = leadState{NoLead: true}
	launched := stubLaunch(t)
	calls := stubRelaunch(t, func() error { return nil })

	PostWake(ctx, dag.ChannelId, dag.RunID, failedLine)
	PostWake(ctx, dag.ChannelId, dag.RunID, finishedLine)
	if len(*launched) != 1 {
		t.Fatalf("the first judgment event launches the lead once, got %q", *launched)
	}
	setRunPaused(t, ctx, dag, true)
	leadLaunched(ctx, dag.ChannelId, dag.RunID, errors.New("no route for pi"))
	waitStages(t)

	if *calls != 0 || LeadDead(dag.RunID) {
		t.Fatalf("a launch that failed under a pause hands nothing over: %d relaunches, dead %v", *calls, LeadDead(dag.RunID))
	}
	if n := f.countKind(waveobj.RunEventKindLeadWakeFailed); n != 0 {
		t.Fatalf("want no lead-wake-failed row, got %d", n)
	}
	if p, _ := agentask.GlobalRegistry.Get("block:child-1"); p.Owner != agentask.AskOwner_Lead {
		t.Fatalf("its question stays with the lead, got %+v", p)
	}
	tickWakes(ctx)
	if len(*launched) != 1 {
		t.Fatalf("no lead is launched again under the pause, got %q", *launched)
	}

	setRunPaused(t, ctx, dag, false)
	tickWakes(ctx)
	if len(*launched) != 2 {
		t.Fatalf("the next flush after the resume launches the lead again, got %q", *launched)
	}
	for _, want := range []string{failedLine, finishedLine, "question waiting"} {
		if !strings.Contains((*launched)[1], want) {
			t.Fatalf("the new launch carries %q, got:\n%s", want, (*launched)[1])
		}
	}
}

// stubTaskRun has the waker read dag-1 with task t-1 on the worker run *cur.
func stubTaskRun(t *testing.T, cur *string) {
	t.Helper()
	old := wakeDagFn
	wakeDagFn = func(context.Context, string) (*waveobj.TaskGroup, error) {
		return &waveobj.TaskGroup{OID: "dag-1", Tasks: []waveobj.TaskNode{{ID: "t-1", RunID: *cur}}}, nil
	}
	restoreAfterStages(t, func() { wakeDagFn = old })
}

var wakeDag = &waveobj.TaskGroup{OID: "dag-1", ChannelId: wakeChannel, RunID: wakeRun}

// a wake about one attempt of a task, held while the lead works, is dropped once the task moves off that attempt: the
// retry was the answer, and typed after it the line reads as if the new attempt failed
func TestAHeldWakeAboutARetriedAttemptIsDropped(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	cur := "run-old"
	stubTaskRun(t, &cur)
	f.state.State = baseds.AgentState_Working
	PostTaskWake(ctx, wakeDag, "t-1", "run-old", taskWorkerGoneWake("t-1"))
	PostWake(ctx, wakeChannel, wakeRun, "wake: merge conflict landing task t-2. git status")
	cur = "run-new"
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 1 || f.sends[0] != "wake: merge conflict landing task t-2. git status" {
		t.Fatalf("the line about the attempt the retry replaced is dropped and the rest goes, got %q", f.sends)
	}
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	PostTaskWake(ctx, wakeDag, "t-1", "run-new", taskWorkerGoneWake("t-1"))
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 2 || f.sends[1] != taskWorkerGoneWake("t-1") {
		t.Fatalf("a line about the task's current attempt goes, got %q", f.sends)
	}
}

// run fb1b4a93: the app restarted, the engine resumed the lead with its nudge, and a stall's "worker exited" wake was
// typed 10 s later into the lead's input, which read idle from the resumed session's SessionStart. The lead's first
// turn retried the task (20:31:54) and started a new worker (20:32:19); it then read the wake as if that worker had
// died. Wakes now wait for a just-started lead's first turn, and the stall's line is gone by the time it ends.
func TestAStallWakeForAResumedLeadIsNotReadAfterItsRetry(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	cur := "run-old"
	stubTaskRun(t, &cur)
	wakes.leadRestarted(wakeChannel, wakeRun)
	f.state.State, f.state.Hook = baseds.AgentState_Idle, sessionStartHook
	f.now += 10_000
	PostTaskWake(ctx, wakeDag, "t-1", "run-old", taskWorkerGoneWake("t-1"))
	tickWakes(ctx)
	if len(f.sends) != 0 {
		t.Fatalf("a resumed lead idle from SessionStart has not begun its first message; nothing is typed, got %q", f.sends)
	}
	// the nudge's turn: the lead reads dag status and retries the stalled task, which starts a new worker
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Working))
	f.now += 25_000
	cur = "run-new"
	f.state.Hook = "Stop"
	NoteLeadStatus(ctx, f.status(baseds.AgentState_Idle))
	if len(f.sends) != 0 {
		t.Fatalf("the stall's wake is about the attempt the lead's retry replaced, got %q", f.sends)
	}
	if f.countKind(waveobj.RunEventKindLeadWoken) != 0 {
		t.Fatalf("no wake was typed, got %+v", f.rows)
	}
}

// a lead that never begins its first message (its prompt was lost) still gets its wakes once the wait is over
func TestAJustStartedLeadsWakesWaitNoLongerThanTheFirstTurnWait(t *testing.T) {
	f := newFakeLead(t)
	ctx := context.Background()
	wakes.leadRestarted(wakeChannel, wakeRun)
	f.state.State, f.state.Hook = baseds.AgentState_Idle, sessionStartHook
	PostWake(ctx, wakeChannel, wakeRun, failedLine)
	if len(f.sends) != 0 {
		t.Fatalf("held while the first message may still begin, got %q", f.sends)
	}
	f.now += LeadFirstTurnWait.Milliseconds()
	tickWakes(ctx)
	if len(f.sends) != 1 || f.sends[0] != failedLine {
		t.Fatalf("typed once the wait is over, got %q", f.sends)
	}
}
