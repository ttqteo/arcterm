// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func singleSelect(nOptions int) []baseds.AgentAskQuestion {
	opts := make([]baseds.AgentAskOption, nOptions)
	for i := range opts {
		opts[i] = baseds.AgentAskOption{Label: "opt"}
	}
	return []baseds.AgentAskQuestion{{Question: "q", Options: opts}}
}

// seedGatekeeperChannel creates a gatekeeper-enabled channel with a dispatched concierge worker tab
// (dispatch post stamps the worker's channeloref), so ResolveAskOwner resolves handleAsk's ask.
func seedGatekeeperChannel(t *testing.T, ctx context.Context, task string) (*waveobj.Channel, string) {
	t.Helper()
	ch, err := wstore.CreateChannel(ctx, "gk-delivery", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Channel, ch.OID),
		waveobj.MetaMapType{MetaKey_GatekeeperEnabled: true}, false); err != nil {
		t.Fatalf("enable gatekeeper: %v", err)
	}
	workerTabOID := uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: workerTabOID, Name: "w", Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatalf("seed worker tab: %v", err)
	}
	worker := waveobj.MakeORef(waveobj.OType_Tab, workerTabOID).String()
	dm := wstore.NewChannelMessage("dispatch", "claude", task, worker, 10)
	if _, err := wstore.PostChannelMessage(ctx, ch.OID, dm); err != nil {
		t.Fatalf("post dispatch: %v", err)
	}
	return ch, worker
}

func channelMessages(t *testing.T, ctx context.Context, channelId string) []*waveobj.ChannelMessage {
	t.Helper()
	msgs, err := wstore.GetChannelMessages(ctx, channelId, 0, 0)
	if err != nil {
		t.Fatalf("get messages: %v", err)
	}
	return msgs
}

// stubClassifier pins the classifier seam to a routine auto-answer so delivery behavior is the only
// variable under test.
func stubClassifier(t *testing.T) {
	t.Helper()
	oldRun := runFn
	runFn = func(_ context.Context, _ consult.RuntimeSpec, _ string, _ string, _ func(string)) (string, error) {
		return `{"action":"answer","answers":[{"picks":[0]}],"reason":"routine"}`, nil
	}
	t.Cleanup(func() { runFn = oldRun })
}

// Guards J1: when the classifier answers but DeliverAnswer fails or reports not-delivered, the ask
// must escalate into the channel trail — never vanish silently.
func TestHandleAsk_DeliveryFailureEscalates(t *testing.T) {
	ctx := context.Background()
	origDeliver := deliverFn
	defer func() { deliverFn = origDeliver }()

	cases := []struct {
		name      string
		delivered bool
		derr      error
	}{
		{"delivery error", false, fmt.Errorf("actuator gone")},
		{"not delivered (raced clear)", false, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ch, workerORef := seedGatekeeperChannel(t, ctx, "task")
			stubClassifier(t)
			deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) {
				return tc.delivered, tc.derr
			}
			data := baseds.AgentAskData{
				ORef:  workerORef,
				AskId: uuid.NewString(),
				Questions: []baseds.AgentAskQuestion{
					{Question: "ship?", Options: []baseds.AgentAskOption{{Label: "yes"}, {Label: "no"}}},
				},
			}
			handleAsk(ctx, data)
			msgs := channelMessages(t, ctx, ch.OID)
			if len(msgs) == 0 || msgs[len(msgs)-1].Kind != "jarvis-escalation" {
				t.Fatalf("want escalation posted, got %+v", msgs)
			}
			if !strings.Contains(msgs[len(msgs)-1].Text, "answer delivery failed") {
				t.Fatalf("escalation should name the failure: %q", msgs[len(msgs)-1].Text)
			}
		})
	}
}

// The success path still posts the answered card.
func TestHandleAsk_DeliverySuccessPostsAnswered(t *testing.T) {
	ctx := context.Background()
	origDeliver := deliverFn
	defer func() { deliverFn = origDeliver }()
	ch, workerORef := seedGatekeeperChannel(t, ctx, "task")
	stubClassifier(t)
	deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) {
		return true, nil
	}
	handleAsk(ctx, baseds.AgentAskData{
		ORef:  workerORef,
		AskId: uuid.NewString(),
		Questions: []baseds.AgentAskQuestion{
			{Question: "ship?", Options: []baseds.AgentAskOption{{Label: "yes"}, {Label: "no"}}},
		},
	})
	msgs := channelMessages(t, ctx, ch.OID)
	if len(msgs) == 0 || msgs[len(msgs)-1].Kind != "jarvis-answered" {
		t.Fatalf("want answered card, got %+v", msgs)
	}
}

var (
	shipQ   = baseds.AgentAskQuestion{Question: "ship?", Options: []baseds.AgentAskOption{{Label: "yes"}, {Label: "no"}}}
	checksQ = baseds.AgentAskQuestion{Question: "which checks?", MultiSelect: true, Options: []baseds.AgentAskOption{{Label: "lint"}, {Label: "vet"}, {Label: "test"}}}
)

// judgeAsk runs handleAsk on a gatekeeper channel with the classifier replying reply, and returns what was handed to
// delivery (nil when delivery was never called) and the last message posted to the channel.
func judgeAsk(t *testing.T, questions []baseds.AgentAskQuestion, reply string) ([]baseds.AgentAnswerItem, *waveobj.ChannelMessage) {
	t.Helper()
	ctx := context.Background()
	ch, workerORef := seedGatekeeperChannel(t, ctx, "task")
	oldRun := runFn
	runFn = func(_ context.Context, _ consult.RuntimeSpec, _ string, _ string, _ func(string)) (string, error) {
		return reply, nil
	}
	t.Cleanup(func() { runFn = oldRun })
	origDeliver := deliverFn
	t.Cleanup(func() { deliverFn = origDeliver })
	var delivered []baseds.AgentAnswerItem
	deliverFn = func(_ string, _ string, answers []baseds.AgentAnswerItem) (bool, error) {
		delivered = answers
		return true, nil
	}
	handleAsk(ctx, baseds.AgentAskData{ORef: workerORef, AskId: uuid.NewString(), Questions: questions})
	msgs := channelMessages(t, ctx, ch.OID)
	if len(msgs) == 0 {
		t.Fatalf("handleAsk posted nothing")
	}
	return delivered, msgs[len(msgs)-1]
}

// Multi-question and multi-select asks reach the judge, and its answers — several picks or a line of text — are
// delivered whole and recorded on the answered card.
func TestHandleAsk_JudgesAndDeliversEveryAnswerShape(t *testing.T) {
	cases := []struct {
		name      string
		questions []baseds.AgentAskQuestion
		reply     string
		want      []baseds.AgentAnswerItem
		wantText  string
	}{
		{
			"two questions answered in full",
			[]baseds.AgentAskQuestion{shipQ, checksQ},
			`{"action":"answer","answers":[{"picks":[1]},{"picks":[2]}],"reason":"routine"}`,
			[]baseds.AgentAnswerItem{{SelectedIndexes: []int{1}}, {SelectedIndexes: []int{2}}},
			`Answered → "no"; "test" — routine`,
		},
		{
			"multi-select with several picks",
			[]baseds.AgentAskQuestion{checksQ},
			`{"action":"answer","answers":[{"picks":[0,2]}],"reason":"routine"}`,
			[]baseds.AgentAnswerItem{{SelectedIndexes: []int{0, 2}}},
			`Answered → "lint", "test" — routine`,
		},
		{
			"free-text answer",
			[]baseds.AgentAskQuestion{shipQ},
			`{"action":"answer","answers":[{"text":"after the tests pass"}],"reason":"no option fits"}`,
			[]baseds.AgentAnswerItem{{Text: "after the tests pass"}},
			`Answered → "after the tests pass" — no option fits`,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			delivered, msg := judgeAsk(t, tc.questions, tc.reply)
			if !reflect.DeepEqual(delivered, tc.want) {
				t.Fatalf("delivered %+v, want %+v", delivered, tc.want)
			}
			if msg.Kind != "jarvis-answered" || msg.Text != tc.wantText {
				t.Fatalf("want answered card %q, got %s %q", tc.wantText, msg.Kind, msg.Text)
			}
			var card JarvisCardData
			if err := json.Unmarshal([]byte(msg.Data), &card); err != nil {
				t.Fatalf("card data: %v", err)
			}
			if !reflect.DeepEqual(card.Answers, tc.want) || len(card.Questions) != len(tc.questions) {
				t.Fatalf("card should carry the whole ask and its answers, got %+v", card)
			}
			if card.Question != tc.questions[0].Question || len(card.Options) != len(tc.questions[0].Options) {
				t.Fatalf("card's legacy question/options should describe question 0, got %+v", card)
			}
		})
	}
}

// All or nothing: one question needing the human escalates the whole ask with nothing delivered, even when the judge
// answered the rest, and the escalation shows the human every question.
func TestHandleAsk_OneHumanQuestionEscalatesTheWholeAsk(t *testing.T) {
	delivered, msg := judgeAsk(t, []baseds.AgentAskQuestion{shipQ, checksQ},
		`{"action":"answer","answers":[{"picks":[0]},{"human":true}],"reason":"which checks is a scope call"}`)
	if delivered != nil {
		t.Fatalf("nothing may be delivered, got %+v", delivered)
	}
	if msg.Kind != "jarvis-escalation" || !strings.Contains(msg.Text, "which checks is a scope call") {
		t.Fatalf("want an escalation carrying the judge's reason, got %s %q", msg.Kind, msg.Text)
	}
	if !strings.Contains(msg.Text, "ship?") || !strings.Contains(msg.Text, "which checks?") {
		t.Fatalf("the escalation should show every question, got %q", msg.Text)
	}
}

// A judge answer the encoder would refuse escalates before delivery: DeliverAnswer claims the ask before encoding, so
// a bad answer reaching it would drop the ask with nothing typed.
func TestHandleAsk_InvalidAnswerEscalatesWithoutDelivery(t *testing.T) {
	cases := []struct {
		name      string
		questions []baseds.AgentAskQuestion
		reply     string
	}{
		{"wrong answer count", []baseds.AgentAskQuestion{shipQ, checksQ}, `{"action":"answer","answers":[{"picks":[0]}]}`},
		{"out-of-range index", []baseds.AgentAskQuestion{shipQ}, `{"action":"answer","answers":[{"picks":[2]}]}`},
		{"picks and text together", []baseds.AgentAskQuestion{shipQ}, `{"action":"answer","answers":[{"picks":[0],"text":"yes"}]}`},
		{"several picks on a single-select", []baseds.AgentAskQuestion{shipQ}, `{"action":"answer","answers":[{"picks":[0,1]}]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			delivered, msg := judgeAsk(t, tc.questions, tc.reply)
			if delivered != nil {
				t.Fatalf("an invalid answer must never reach delivery, got %+v", delivered)
			}
			if msg.Kind != "jarvis-escalation" || !strings.Contains(msg.Text, "invalid classifier answer") {
				t.Fatalf("want an escalation naming the invalid answer, got %s %q", msg.Kind, msg.Text)
			}
		})
	}
}

// seedOrchestratorRunWorker files a worker tab under an orchestrator run and returns the channel and the
// worker's block oref. Before submit the lead has no dag; after it, a child worker belongs to a run the
// dag's lead spawned, otherwise the worker is the lead's own.
func seedOrchestratorRunWorker(t *testing.T, ctx context.Context, submitted, child bool) (*waveobj.Channel, string) {
	t.Helper()
	ch, err := wstore.CreateChannel(ctx, "gk-dag", t.TempDir())
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Channel, ch.OID),
		waveobj.MetaMapType{MetaKey_GatekeeperEnabled: true}, false); err != nil {
		t.Fatalf("enable gatekeeper: %v", err)
	}
	tabId, blockId := uuid.NewString(), uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, BlockIds: []string{blockId}, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatalf("seed worker tab: %v", err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blockId, ParentORef: "tab:" + tabId, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatalf("seed worker block: %v", err)
	}
	lead := NewRun("lead", "ws-1", ch.ProjectPath, nil, RunMode_Orchestrator, DefaultOrchestratorPlaybook(), 1)
	lead.ID = uuid.NewString()
	runs := []waveobj.Run{lead}
	if submitted {
		dagId := uuid.NewString()
		runs[0].DagORef = dagId
		if err := wstore.AppendDag(ctx, &waveobj.TaskGroup{OID: dagId, ID: dagId, RunID: lead.ID, ChannelId: ch.OID, Meta: waveobj.MetaMapType{}}); err != nil {
			t.Fatalf("seed dag: %v", err)
		}
		if child {
			task := NewRun("task", "ws-1", ch.ProjectPath, nil, RunMode_Quick, QuickPlaybook(), 1)
			task.ID, task.DagORef = uuid.NewString(), dagId
			runs = append(runs, task)
		}
	}
	worker := &runs[len(runs)-1]
	worker.Phases[0].WorkerOrefs = []string{waveobj.MakeORef(waveobj.OType_Tab, tabId).String()}
	for _, r := range runs {
		if err := wstore.AppendRun(ctx, ch.OID, r); err != nil {
			t.Fatalf("append run: %v", err)
		}
	}
	return ch, waveobj.MakeORef(waveobj.OType_Block, blockId).String()
}

// An orchestrator run's questions are never the Gatekeeper's: the lead asks only for decisions the lead
// protocol reserves for you (spec review, plan approval, plan review, a failed final stage), before and
// after it submits its dag, and a dag child's question waits in its lead's queue, where an auto-answer
// would race the lead's and an escalation would put a second card in front of you. A quick run's worker
// in the same gatekeeper project is still judged.
func TestHandleAskLeavesOrchestratorRunsAlone(t *testing.T) {
	ctx := context.Background()
	origDeliver := deliverFn
	defer func() { deliverFn = origDeliver }()
	gatekeeperOn := waveobj.MetaMapType{MetaKey_GatekeeperEnabled: true}
	cases := []struct {
		name        string
		seed        func(t *testing.T) (*waveobj.Channel, string)
		wantHandled bool
	}{
		{"lead before dag submit", func(t *testing.T) (*waveobj.Channel, string) { return seedOrchestratorRunWorker(t, ctx, false, false) }, false},
		{"lead after dag submit", func(t *testing.T) (*waveobj.Channel, string) { return seedOrchestratorRunWorker(t, ctx, true, false) }, false},
		{"dag child", func(t *testing.T) (*waveobj.Channel, string) { return seedOrchestratorRunWorker(t, ctx, true, true) }, false},
		{"quick run worker", func(t *testing.T) (*waveobj.Channel, string) { return seedQuickRunWorker(t, ctx, gatekeeperOn) }, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			classified := 0
			oldRun := runFn
			runFn = func(_ context.Context, _ consult.RuntimeSpec, _ string, _ string, _ func(string)) (string, error) {
				classified++
				return `{"action":"answer","answers":[{"picks":[0]}],"reason":"routine"}`, nil
			}
			t.Cleanup(func() { runFn = oldRun })
			delivered := 0
			deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) {
				delivered++
				return true, nil
			}
			ch, blockORef := tc.seed(t)
			handleAsk(ctx, baseds.AgentAskData{ORef: blockORef, AskId: uuid.NewString(), Questions: singleSelect(2)})
			// an answer posts an answered card and an escalation posts its own, so either leaves a message
			handled := classified > 0 || delivered > 0 || len(channelMessages(t, ctx, ch.OID)) > 0
			if handled != tc.wantHandled {
				t.Fatalf("gatekeeper handled = %v (classified %d, delivered %d), want %v", handled, classified, delivered, tc.wantHandled)
			}
		})
	}
}

// seedQuickRunWorker files a quick run's worker under a channel with the given gatekeeper meta (nil
// leaves the flag unset) and returns the channel and the worker's block oref.
func seedQuickRunWorker(t *testing.T, ctx context.Context, meta waveobj.MetaMapType) (*waveobj.Channel, string) {
	t.Helper()
	ch, err := wstore.CreateChannel(ctx, "gk-tier", t.TempDir())
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	if meta != nil {
		if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Channel, ch.OID), meta, false); err != nil {
			t.Fatalf("set tier: %v", err)
		}
	}
	tabId, blockId := uuid.NewString(), uuid.NewString()
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, BlockIds: []string{blockId}, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatalf("seed worker tab: %v", err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blockId, ParentORef: "tab:" + tabId, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatalf("seed worker block: %v", err)
	}
	run := NewRun("quick", "ws-1", ch.ProjectPath, nil, RunMode_Quick, QuickPlaybook(), 1)
	run.ID = uuid.NewString()
	run.Phases[0].WorkerOrefs = []string{waveobj.MakeORef(waveobj.OType_Tab, tabId).String()}
	if err := wstore.AppendRun(ctx, ch.OID, run); err != nil {
		t.Fatalf("append run: %v", err)
	}
	return ch, waveobj.MakeORef(waveobj.OType_Block, blockId).String()
}

// conductorAsk scripts the two hooks wshserver sets for a conductor's workers: the owner resolution names channel for
// the ask of worker, and an escalation of that worker's ask is taken by the conductor when takes is set. Everything it
// is asked is recorded.
type conductorAsk struct {
	escalated []baseds.AgentAskData
	classify  int
}

func useConductorAsk(t *testing.T, channel *waveobj.Channel, worker string, takes bool) *conductorAsk {
	t.Helper()
	s := &conductorAsk{}
	oldOwner, oldEscalate, oldRun := ConductorAskOwner, ConductorEscalate, runFn
	t.Cleanup(func() { ConductorAskOwner, ConductorEscalate, runFn = oldOwner, oldEscalate, oldRun })
	ConductorAskOwner = func(_ context.Context, ownerORef string) (*waveobj.Channel, string, string) {
		if ownerORef != worker || channel == nil {
			return nil, "", ""
		}
		return channel, "Initiative X. Done when: Y. Not doing: Z.", "Conductor's worker"
	}
	ConductorEscalate = func(_ context.Context, ownerORef string, data baseds.AgentAskData) bool {
		if ownerORef != worker {
			return false
		}
		s.escalated = append(s.escalated, data)
		return takes
	}
	runFn = func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
		s.classify++
		return `{"action":"answer","answers":[{"human":true}],"reason":"a scope call"}`, nil
	}
	return s
}

// A fork the Gatekeeper escalates for a conductor's worker goes to the conductor, and posts nothing to the project's
// channel: not when the judge says it is the person's call, not when its answer is invalid, not when delivery fails.
func TestHandleAskConductorWorkerEscalationGoesToTheConductor(t *testing.T) {
	ctx := context.Background()
	origDeliver := deliverFn
	t.Cleanup(func() { deliverFn = origDeliver })
	cases := []struct {
		name    string
		reply   string
		deliver func(string, string, []baseds.AgentAnswerItem) (bool, error)
	}{
		{"the judge says it is the person's call", `{"action":"answer","answers":[{"human":true}],"reason":"a scope call"}`, nil},
		{"the judge's answer is invalid", `{"action":"answer","answers":[{"picks":[7]}]}`, nil},
		{"the answer cannot be delivered", `{"action":"answer","answers":[{"picks":[0]}],"reason":"routine"}`,
			func(string, string, []baseds.AgentAnswerItem) (bool, error) {
				return false, fmt.Errorf("actuator gone")
			}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ch, worker := seedGatekeeperChannel(t, ctx, "task")
			before := len(channelMessages(t, ctx, ch.OID))
			s := useConductorAsk(t, ch, worker, true)
			runFn = func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
				s.classify++
				return tc.reply, nil
			}
			deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) { return true, nil }
			if tc.deliver != nil {
				deliverFn = tc.deliver
			}
			data := baseds.AgentAskData{ORef: worker, AskId: uuid.NewString(), Questions: []baseds.AgentAskQuestion{shipQ}}
			handleAsk(ctx, data)
			if s.classify != 1 {
				t.Fatalf("the judge ran %d times, want once", s.classify)
			}
			if len(s.escalated) != 1 || s.escalated[0].AskId != data.AskId || len(s.escalated[0].Questions) != 1 {
				t.Fatalf("the conductor was handed %+v, want the ask once", s.escalated)
			}
			if after := channelMessages(t, ctx, ch.OID); len(after) != before {
				t.Fatalf("the channel got %d new messages, want none: %+v", len(after)-before, after[before:])
			}
		})
	}
}

// A conductor's worker's ask that the conductor does not take (the hook answers false) posts as any ask does, and a
// routine ask the Gatekeeper answers never asks the hook at all.
func TestHandleAskConductorHookDecliningPostsAsBefore(t *testing.T) {
	ctx := context.Background()
	ch, worker := seedGatekeeperChannel(t, ctx, "task")
	s := useConductorAsk(t, ch, worker, false)
	handleAsk(ctx, baseds.AgentAskData{ORef: worker, AskId: uuid.NewString(), Questions: []baseds.AgentAskQuestion{shipQ}})
	msgs := channelMessages(t, ctx, ch.OID)
	if len(s.escalated) != 1 || msgs[len(msgs)-1].Kind != "jarvis-escalation" {
		t.Fatalf("escalated to the hook %d times, last message %+v; want the hook asked once and the escalation posted", len(s.escalated), msgs[len(msgs)-1])
	}

	origDeliver := deliverFn
	t.Cleanup(func() { deliverFn = origDeliver })
	deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) { return true, nil }
	runFn = func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
		return `{"action":"answer","answers":[{"picks":[0]}],"reason":"routine"}`, nil
	}
	s.escalated = nil
	handleAsk(ctx, baseds.AgentAskData{ORef: worker, AskId: uuid.NewString(), Questions: []baseds.AgentAskQuestion{shipQ}})
	msgs = channelMessages(t, ctx, ch.OID)
	if len(s.escalated) != 0 || msgs[len(msgs)-1].Kind != "jarvis-answered" {
		t.Fatalf("a routine ask: the hook was asked %d times, last message %s; want the answer posted and the hook not asked", len(s.escalated), msgs[len(msgs)-1].Kind)
	}
}

// With the project's Gatekeeper off (or no channel at all) nothing would judge a conductor's worker's ask, so it goes
// straight to the conductor. Any other ask keeps what it did: nothing posted, nothing judged.
func TestHandleAskConductorWorkerWithTheGatekeeperOff(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		name         string
		gatekeeper   bool // false turns the channel's Gatekeeper off
		noChannel    bool // the worker's ask resolves to no channel at all
		conductors   bool // the ask is a conductor's worker's
		wantHandedOn int
	}{
		{"a conductor's worker, Gatekeeper off", false, false, true, 1},
		{"a conductor's worker, no channel", true, true, true, 1},
		{"another ask, Gatekeeper off", false, false, false, 0},
		{"another ask, no channel", true, true, false, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ch, worker := seedGatekeeperChannel(t, ctx, "task")
			resolved := ch
			if !tc.gatekeeper {
				if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Channel, ch.OID),
					waveobj.MetaMapType{MetaKey_GatekeeperEnabled: false}, false); err != nil {
					t.Fatal(err)
				}
				// the hook hands back the channel as the store has it now
				off := *ch
				off.Meta = waveobj.MetaMapType{MetaKey_GatekeeperEnabled: false}
				resolved = &off
			}
			if tc.noChannel {
				// a worker nobody dispatched: its tab is in no channel
				tab := uuid.NewString()
				if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tab, Name: "w", Meta: waveobj.MetaMapType{}}); err != nil {
					t.Fatal(err)
				}
				worker, resolved = waveobj.MakeORef(waveobj.OType_Tab, tab).String(), nil
			}
			hookWorker := worker
			if !tc.conductors {
				hookWorker = "tab:someone-else"
			}
			s := useConductorAsk(t, resolved, hookWorker, true)
			before := len(channelMessages(t, ctx, ch.OID))
			handleAsk(ctx, baseds.AgentAskData{ORef: worker, AskId: uuid.NewString(), Questions: []baseds.AgentAskQuestion{shipQ}})
			if len(s.escalated) != tc.wantHandedOn {
				t.Fatalf("the conductor was handed %d asks, want %d", len(s.escalated), tc.wantHandedOn)
			}
			if s.classify != 0 {
				t.Fatalf("the judge ran %d times, want never: the Gatekeeper is off", s.classify)
			}
			if after := channelMessages(t, ctx, ch.OID); len(after) != before {
				t.Fatalf("the channel got new messages: %+v", after[before:])
			}
		})
	}
}

// ResolveAskOwner asks the conductor hook after the run path and before the concierge path: a conductor's worker
// resolves to its initiative's channel, a run's worker keeps its run, and an ask the hook does not claim falls through.
func TestHandleAskConductorOwnerResolution(t *testing.T) {
	ctx := context.Background()

	ch, worker := seedGatekeeperChannel(t, ctx, "task")
	other, err := wstore.CreateChannel(ctx, "initiative-project", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	useConductorAsk(t, other, worker, true)
	got, task, source := ResolveAskOwner(ctx, worker)
	if got == nil || got.OID != other.OID || task != "Initiative X. Done when: Y. Not doing: Z." || source != "Conductor's worker" {
		t.Fatalf("a conductor's worker resolved to %+v, %q, %q; want the initiative's channel, its task and its source", got, task, source)
	}

	// a hook that does not claim the worker falls through to the concierge path
	useConductorAsk(t, other, "tab:someone-else", true)
	got, task, _ = ResolveAskOwner(ctx, worker)
	if got == nil || got.OID != ch.OID || task != "task" {
		t.Fatalf("an unclaimed worker resolved to %+v, %q; want its dispatching channel", got, task)
	}

	// a run's worker takes the run path even when the hook would claim it
	runCh, blockORef := seedQuickRunWorker(t, ctx, nil)
	runWorker := ChannelOwnerORef(ctx, blockORef) // handleAsk resolves the owner by its tab
	useConductorAsk(t, other, runWorker, true)
	got, _, _ = ResolveAskOwner(ctx, runWorker)
	if got == nil || got.OID != runCh.OID {
		t.Fatalf("a run's worker resolved to %+v, want its run's channel %s", got, runCh.OID)
	}

	// no hook set (a process that never registers one) is the old behaviour
	ConductorAskOwner = nil
	got, _, _ = ResolveAskOwner(ctx, worker)
	if got == nil || got.OID != ch.OID {
		t.Fatalf("with no hook the worker resolved to %+v, want its dispatching channel", got)
	}
}

// The tier governs run workers too: a project set to concierge leaves a quick run's routine question
// for you (no classifier, no answer, no card), and a gatekeeper or never-configured project judges it.
func TestHandleAskHonoursTheTierForRunWorkers(t *testing.T) {
	ctx := context.Background()
	origDeliver := deliverFn
	defer func() { deliverFn = origDeliver }()
	cases := []struct {
		name        string
		meta        waveobj.MetaMapType
		wantHandled bool
	}{
		{"concierge", waveobj.MetaMapType{MetaKey_GatekeeperEnabled: false}, false},
		{"gatekeeper", waveobj.MetaMapType{MetaKey_GatekeeperEnabled: true}, true},
		{"never configured", nil, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			classified := 0
			oldRun := runFn
			runFn = func(_ context.Context, _ consult.RuntimeSpec, _ string, _ string, _ func(string)) (string, error) {
				classified++
				return `{"action":"answer","answers":[{"picks":[0]}],"reason":"routine"}`, nil
			}
			t.Cleanup(func() { runFn = oldRun })
			delivered := 0
			deliverFn = func(string, string, []baseds.AgentAnswerItem) (bool, error) {
				delivered++
				return true, nil
			}
			ch, blockORef := seedQuickRunWorker(t, ctx, tc.meta)
			handleAsk(ctx, baseds.AgentAskData{ORef: blockORef, AskId: uuid.NewString(), Questions: singleSelect(2)})
			handled := classified > 0 || delivered > 0 || len(channelMessages(t, ctx, ch.OID)) > 0
			if handled != tc.wantHandled {
				t.Fatalf("gatekeeper handled = %v (classified %d, delivered %d), want %v", handled, classified, delivered, tc.wantHandled)
			}
		})
	}
}
