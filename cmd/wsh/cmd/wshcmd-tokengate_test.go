// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestTokengateDecideReturnsPromptlyOnADoneContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	start := time.Now()
	_, err := tokengateDecide(ctx, tokengate.Spawn{Tool: "Agent", Agents: 2}, "", func(any) { t.Fatal("held a spawn on a done context") })
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	if time.Since(start) > time.Second {
		t.Fatalf("took %s", time.Since(start))
	}
}

func TestTokengateAnsweredMapsTheCardsOutcome(t *testing.T) {
	s := tokengate.Spawn{Tool: "Agent", Agents: 3}
	if v, err := tokengateAnswered(s, 8_400_000, wshrpc.AskRtnData{}, context.DeadlineExceeded); err != nil || v.Run || v.Reason == "" {
		t.Fatalf("no answer before the deadline = %+v, %v; want the deny verdict", v, err)
	}
	if v, err := tokengateAnswered(s, 8_400_000, wshrpc.AskRtnData{Cancelled: true}, nil); err != nil || v.Run {
		t.Fatalf("a dismissed card = %+v, %v; want a deny", v, err)
	}
	pick := []baseds.AgentAnswerItem{{SelectedIndexes: []int{tokengate.OptionAllowTurn}}}
	if v, err := tokengateAnswered(s, 8_400_000, wshrpc.AskRtnData{Answers: pick}, nil); err != nil || !v.Run || v.Scope != tokengate.ScopeTurn {
		t.Fatalf("Allow this turn = %+v, %v", v, err)
	}
	broken := errors.New("no route to the cockpit")
	if _, err := tokengateAnswered(s, 8_400_000, wshrpc.AskRtnData{}, broken); !errors.Is(err, broken) {
		t.Fatalf("a broken card's error = %v, want it passed on", err)
	}
}

func TestParseCalls(t *testing.T) {
	if got := parseCalls(""); got != nil {
		t.Fatalf("no flag = %v", got)
	}
	if got := parseCalls("not json"); got != nil {
		t.Fatalf("unreadable = %v", got)
	}
	got := parseCalls(`[{"type":"Explore","model":"haiku","description":"Find, then read","background":true},{"type":"general-purpose"}]`)
	want := []tokengate.Call{{Type: "Explore", Model: "haiku", Description: "Find, then read", Background: true}, {Type: "general-purpose"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("calls = %+v", got)
	}
}

func TestSplitTypes(t *testing.T) {
	if got := splitTypes(""); got != nil {
		t.Fatalf("no flag = %v", got)
	}
	if got := splitTypes("general-purpose,,Explore"); !reflect.DeepEqual(got, []string{"general-purpose", "", "Explore"}) {
		t.Fatalf("types = %v", got)
	}
}

func TestTokengateFlagsAndReview(t *testing.T) {
	for _, name := range []string{"transcript", "types"} {
		if f := tokengateCmd.Flags().Lookup(name); f == nil || f.DefValue != "" {
			t.Errorf("--%s flag = %+v", name, f)
		}
	}
	if f := tokengateReviewCmd.Flags().Lookup("days"); f == nil || f.DefValue != "7" {
		t.Errorf("review --days flag = %+v", f)
	}
	if tokengateReviewCmd.Parent() != tokengateCmd {
		t.Errorf("review is not under tokengate")
	}
}

func TestTokengateReviewText(t *testing.T) {
	got := tokengateReviewText(&wshrpc.CommandReviewTokenEstimatesRtnData{
		Days: 7, Logged: 4, Run: 3, Matched: 2, MedianRatio: 1.5, TotalRatio: 1.2, WithRange: 1, InRange: 0,
		ByType: []wshrpc.TokenEstimateTypeReview{{Type: "Explore", Matched: 1, MedianRatio: 1}, {Type: "general-purpose", Matched: 1, MedianRatio: 2}},
		Costs: []wshrpc.SubagentCostData{
			{Type: "general-purpose", Samples: 14, Mean: 2_800_000, P25: 300_000, P50: 900_000, P90: 6_100_000},
			{Type: "all", Samples: 31, Mean: 4_800_000, P25: 130_000, P50: 300_000, P90: 11_700_000},
		},
	})
	want := "Token burn estimates, last 7 days: 4 logged, 3 ran, 2 matched to the subagents that ran.\n" +
		"Actual ÷ the card's figure: median 1.50×.\n" +
		"Their total ÷ the mean estimates' total: 1.20× (the window shares go by the mean).\n" +
		"Inside the card's range: 0 of 1 (0%).\n" +
		"  Explore: 1 matched, median 1.00×\n" +
		"  general-purpose: 1 matched, median 2.00×\n" +
		"Subagent costs now (finished, last 30 days):\n" +
		"  general-purpose: 14 samples, median 900k, avg 2.8M, range 300k–6.1M\n" +
		"  all: 31 samples, median 300k, avg 4.8M, range 130k–11.7M\n"
	if got != want {
		t.Fatalf("review\n%s\nwant\n%s", got, want)
	}
	empty := tokengateReviewText(&wshrpc.CommandReviewTokenEstimatesRtnData{Days: 7})
	if empty != "Token burn estimates, last 7 days: 0 logged, 0 ran, 0 matched to the subagents that ran.\nSubagent costs now (finished, last 30 days):\n  none yet\n" {
		t.Fatalf("empty review %q", empty)
	}
}

// a session that has dispatched every subagent the cap allows is refused before any card: agent-hook would refuse
// the spawn after the person said yes to it (seen live 2026-10-15)
func TestTokengateCappedRefusesBeforeTheCard(t *testing.T) {
	dir := t.TempDir()
	transcript := filepath.Join("projects", "p", "s1.jsonl")
	for i := 0; i < jarvis.MaxSubagents-1; i++ {
		subagentCallAllowed(dir, "s1", fmt.Sprintf("t%d", i), jarvis.MaxSubagents)
	}
	if _, capped := tokengateCapped(dir, transcript, "Agent"); capped {
		t.Fatal("one subagent is left under the cap")
	}
	subagentCallAllowed(dir, "s1", "last", jarvis.MaxSubagents)
	v, capped := tokengateCapped(dir, transcript, "Agent")
	if !capped || v.Run || !strings.Contains(v.Reason, fmt.Sprintf("%d subagents", jarvis.MaxSubagents)) {
		t.Fatalf("capped %v verdict %+v", capped, v)
	}
	if _, capped := tokengateCapped(dir, transcript, "Workflow"); capped {
		t.Fatal("the cap counts Agent calls; a workflow is not refused by it")
	}
	if _, capped := tokengateCapped(dir, transcript, "Worker"); capped {
		t.Fatal("a worker is an agent tab of its own, no Agent call: the cap leaves it")
	}
	if _, capped := tokengateCapped(dir, "", "Agent"); capped {
		t.Fatal("no transcript, no session to count")
	}
}

// a spawn's cost rows come from wavesrv's burn reply: in time it brings the windows too; late it brings the last
// finished read's rows and no windows; failed or empty, the reason the spawn falls to the flat price
func TestTokengateBurnReading(t *testing.T) {
	rows := []wshrpc.SubagentCostData{{Type: "all", Samples: 9, Mean: 400, P50: 300}}
	var r tokengate.Reading
	costs, session, unread := tokengateBurnReading(&r, &wshrpc.CommandGetSessionBurnRtnData{Session: "s1", WindowFiveHour: 70, Costs: rows}, nil)
	if !r.Counted || r.WindowFiveHour != 70 || session != "s1" || unread != "" || len(costs) != 1 || costs[0].P50 != 300 {
		t.Fatalf("in time: reading %+v costs %+v session %q unread %q", r, costs, session, unread)
	}

	r = tokengate.Reading{}
	costs, session, unread = tokengateBurnReading(&r, &wshrpc.CommandGetSessionBurnRtnData{Session: "s1", Late: true, Costs: rows}, nil)
	if r.Counted || session != "s1" || unread != "" || len(costs) != 1 {
		t.Fatalf("late with rows: reading %+v costs %+v session %q unread %q; want the rows and no windows", r, costs, session, unread)
	}

	r = tokengate.Reading{}
	costs, session, unread = tokengateBurnReading(&r, &wshrpc.CommandGetSessionBurnRtnData{Session: "s1", Late: true}, nil)
	if r.Counted || session != "s1" || costs != nil || !strings.Contains(unread, "first read") {
		t.Fatalf("late before any read: reading %+v session %q unread %q", r, session, unread)
	}

	r = tokengate.Reading{}
	costs, session, unread = tokengateBurnReading(&r, nil, errors.New("EC-TIME: timeout waiting for response"))
	if r.Counted || session != "" || costs != nil || !strings.Contains(unread, "EC-TIME: timeout waiting for response") {
		t.Fatalf("failed: reading %+v session %q unread %q", r, session, unread)
	}
}
