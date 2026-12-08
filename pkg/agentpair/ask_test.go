// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// testAsk is a two-question card: a pick-one and a pick-any.
func testAsk() *Ask {
	return &Ask{Id: "ask-1", Questions: []baseds.AgentAskQuestion{
		{Header: "Threshold", Question: "Lock the proxy or measure p95 first?", Options: []baseds.AgentAskOption{
			{Label: "Lock proxy (Recommended)", Description: "600 s, log elapsed"},
			{Label: "Measure first", Description: "one short pass"},
		}},
		{Question: "Which stores?", MultiSelect: true, Options: []baseds.AgentAskOption{{Label: "old"}, {Label: "new"}, {Label: "both"}}},
	}}
}

func TestAskSectionNumbersTheQuestionsAndOptions(t *testing.T) {
	sec := AskSection(testAsk())
	contains(t, "the section", sec,
		"Q1 (Threshold): Lock the proxy or measure p95 first? [pick one]",
		"  1. Lock proxy (Recommended) — 600 s, log elapsed",
		"  2. Measure first — one short pass",
		"Q2: Which stores? [pick any]",
		"  3. both",
		"```arc-answer",
	)
	if AskSection(nil) != "" || AskSection(&Ask{Id: "x"}) != "" {
		t.Fatal("no card, or a card with no questions, adds nothing")
	}
}

func TestAskAnswersReadsTheLastArcAnswerFence(t *testing.T) {
	raw := "> the line\nThe pilot overlaps.\n\n```arc-judge\nnew: overlap\n```\n\n```arc-answer\n" +
		"Q1: 2 — the proxy hides the tail\n" +
		"Q2: 1, 3 - both stores are read\n" +
		"```"
	got := AskAnswers(raw, testAsk())
	want := []wshrpc.PairAskAnswer{
		{Question: 0, Options: []int{1}, Why: "the proxy hides the tail"},
		{Question: 1, Options: []int{0, 2}, Why: "both stores are read"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("answers = %+v, want %+v", got, want)
	}
}

func TestAskAnswersTakesOwnWordsAndLeavesToThePerson(t *testing.T) {
	raw := "```arc-answer\nQ2: person — it is a budget call\n1: other: measure on ten cases — neither fits\n```"
	got := AskAnswers(raw, testAsk())
	want := []wshrpc.PairAskAnswer{
		{Question: 0, Text: "measure on ten cases", Why: "neither fits"},
		{Question: 1, Person: true, Why: "it is a budget call"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("answers = %+v, want %+v: in card order", got, want)
	}
}

func TestAskAnswersSkipsWhatTheCardDoesNotOffer(t *testing.T) {
	for _, line := range []string{
		"Q1: 3 — no third option",
		"Q1: 1, 2 — two on a pick-one",
		"Q3: 1 — no third question",
		"Q1: maybe — not an answer",
		"Q1: other: — empty words",
	} {
		if got := AskAnswers("```arc-answer\n"+line+"\n```", testAsk()); got != nil {
			t.Fatalf("%q gave %+v, want nothing", line, got)
		}
	}
	if AskAnswers("no fence here", testAsk()) != nil || AskAnswers("```arc-answer\nQ1: 1\n```", nil) != nil {
		t.Fatal("no fence, or no card, gives nothing")
	}
	// the last line for a question counts
	got := AskAnswers("```arc-answer\nQ1: 1 — first\nQ1: 2 — second thoughts\n```", testAsk())
	if len(got) != 1 || got[0].Options[0] != 1 || got[0].Why != "second thoughts" {
		t.Fatalf("answers = %+v", got)
	}
}

func TestBodyTakesTheArcAnswerFenceOut(t *testing.T) {
	text, _ := Body("Shown.\n\n```arc-answer\nQ1: 1 — why\n```")
	if text != "Shown." {
		t.Fatalf("body = %q", text)
	}
}

// a pair started on a reply whose card is open shows the judge the card; the judge's arc-answer becomes the pair's pick,
// which the list carries for the card to pre-fill
func TestManagerJudgeAnswersTheWorkersOpenCard(t *testing.T) {
	r := newRig(t)
	r.link.give("w", "Two things to settle first:")
	r.link.setAsk("w", testAsk())
	r.link.setState("w", "asking")
	v := r.start(wshrpc.CommandPairStartData{})
	r.link.setState("j1", "idle")

	brief := r.link.sent("j1")
	if len(brief) != 1 {
		t.Fatalf("the judge was sent %d prompts", len(brief))
	}
	contains(t, "the brief", brief[0], "Two things to settle first:", "Q1 (Threshold)", "  2. Measure first", "```arc-answer")
	if in := r.internal(v.Id); in.Ask == nil || in.Ask.Id != "ask-1" {
		t.Fatalf("ask = %+v: want the card the judge was shown", in.Ask)
	}

	r.reply("j1", "> Two things\nMeasure first.\n```arc-judge\nnew: proxy hides the tail\n```\n```arc-answer\nQ1: 2 — the proxy hides the tail\nQ2: person — budget\n```")
	list := r.m.List()
	if len(list) != 1 || list[0].AskPick == nil {
		t.Fatalf("list = %+v: want the judge's pick", list)
	}
	pick := list[0].AskPick
	if pick.AskId != "ask-1" || pick.JudgeTab != "j1" || pick.JudgeName != "Judge one" || len(pick.Answers) != 2 ||
		pick.Answers[0].Options[0] != 1 || !pick.Answers[1].Person {
		t.Fatalf("pick = %+v", pick)
	}
	if got := r.link.sent("w"); len(got) != 0 {
		t.Fatalf("the asking worker was sent %q: the judge's reply waits for its turn end", got)
	}
	if m := lastLine(r.view(v.Id)); strings.Contains(m.Text, "arc-answer") {
		t.Fatalf("the judge's message shows its arc-answer fence: %q", m.Text)
	}

	// the person answers the card, the turn ends, and the judge's reply reaches the worker without its picks: they went
	// through the card
	r.link.setState("w", "idle")
	r.m.TurnEnded(ctx, "w")
	got := r.link.sent("w")
	if len(got) != 1 {
		t.Fatalf("the worker was sent %d prompts: want the judge's reply", len(got))
	}
	contains(t, "the relay", got[0], "Measure first.", "```arc-judge")
	if strings.Contains(got[0], "arc-answer") || strings.Contains(got[0], "Q1: 2") {
		t.Fatalf("the relay carries the judge's arc-answer fence: %q", got[0])
	}
}

func TestWithoutAnswerTakesTheLastFenceOut(t *testing.T) {
	for _, c := range []struct{ name, raw, want string }{
		{"no fence", "Just text.", "Just text."},
		{"the fence after the judge's", "Pick 2.\n\n```arc-judge\nno new points\n```\n\n```arc-answer\nQ1: 2 — why\n```\n",
			"Pick 2.\n\n```arc-judge\nno new points\n```"},
		{"text after the fence stays", "A\n```arc-answer\nQ1: 1\n```\nB", "A\nB"},
		{"shown inside a longer fence", "````text\n```arc-answer\nQ1: 1\n```\n````", "````text\n```arc-answer\nQ1: 1\n```\n````"},
	} {
		if got := withoutAnswer(c.raw); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

// a worker of a relaying pair that raises a card mid-turn has the reply before it taken at once, and the judge is shown
// the card with it
func TestManagerWorkerAskedRelaysTheReplyWithTheCard(t *testing.T) {
	r := newRig(t)
	v := r.paired(workerPlan)
	r.reply("j1", "> Plan v1.\nFine.\n"+judgeBlock("new: a"))

	r.link.give("w", "Settle this before I code:")
	r.link.setAsk("w", testAsk())
	r.link.setState("w", "asking")
	r.m.WorkerAsked(ctx, "w")

	j := r.link.sent("j1")
	if len(j) != 2 {
		t.Fatalf("the judge was sent %d prompts: want its brief and the reply before the card", len(j))
	}
	contains(t, "the judge's prompt", j[1], "Settle this before I code:", "Q2: Which stores? [pick any]", "```arc-answer")
	if in := r.internal(v.Id); in.Ask == nil || in.Ask.Id != "ask-1" {
		t.Fatalf("ask = %+v", in.Ask)
	}

	// a judge prompt with no reply of the worker's in it shows no card
	r.link.setAsk("w", nil)
	r.reply("j1", "> Settle\nPick 2.\n```arc-answer\nQ1: 2 — why\n```")
	if r.m.List()[0].AskPick == nil {
		t.Fatal("the judge's pick was not kept")
	}
}

// a pick for an older card is dropped when the judge is shown a new one
func TestSetAskDropsAPickForAnotherCard(t *testing.T) {
	p := &Pair{AskPick: &wshrpc.PairAskPick{AskId: "old"}}
	setAsk(p, &Ask{Id: "old"})
	if p.AskPick == nil {
		t.Fatal("the same card kept its pick")
	}
	setAsk(p, &Ask{Id: "new"})
	if p.AskPick != nil {
		t.Fatal("a new card kept the old card's pick")
	}
}
