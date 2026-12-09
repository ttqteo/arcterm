// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/council/bench"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// useCouncilStore points the council store and the config dir (councilroles.json) at temp dirs, so a test never
// reads or writes the person's own.
func useCouncilStore(t *testing.T) {
	t.Helper()
	t.Cleanup(council.UseRootForTest(t.TempDir()))
	prev := wavebase.ConfigHome_VarCache
	wavebase.ConfigHome_VarCache = t.TempDir()
	t.Cleanup(func() { wavebase.ConfigHome_VarCache = prev })
	// no project's instruction file may be rewritten by the live doc sync: its 3 s timer would fire in a later test,
	// against that test's store, or write into this test's temp folders as they are removed (the councildoc tests
	// drive a councilDocSync of their own)
	prevNote, prevDocs := noteCouncilDoc, startCouncilDocs
	noteCouncilDoc, startCouncilDocs = func(*council.Council) {}, func() {}
	t.Cleanup(func() { noteCouncilDoc, startCouncilDocs = prevNote, prevDocs })
}

func saveCouncil(t *testing.T, c *council.Council) *council.Council {
	t.Helper()
	if err := council.Save(c); err != nil {
		t.Fatalf("save council %s: %v", c.Id, err)
	}
	return c
}

func councilIds(cs []*council.Council) []string {
	ids := make([]string, len(cs))
	for i, c := range cs {
		ids[i] = c.Id
	}
	sort.Strings(ids)
	return ids
}

func writeCouncilFile(t *testing.T, path string, size int) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.Repeat("x", size)), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestCouncilGetAndListByProject(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	p1, p2 := t.TempDir(), t.TempDir()
	saveCouncil(t, &council.Council{Id: "a", Project: p1, Feature: "Idle sleep", State: council.StateDone})
	saveCouncil(t, &council.Council{Id: "b", Project: p2, Feature: "Dark mode", State: council.StateRunning, Round: 1})
	saveCouncil(t, &council.Council{Id: "c", Project: p1, Feature: "Palette row", State: council.StateNotRun})

	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "a"})
	if err != nil {
		t.Fatalf("CouncilGetCommand: %v", err)
	}
	if got.Id != "a" || got.Feature != "Idle sleep" || got.Project != p1 || got.State != council.StateDone {
		t.Errorf("get a = %+v", got)
	}
	if _, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "missing"}); err == nil {
		t.Error("get of a council that does not exist should fail")
	}
	if _, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{}); err == nil {
		t.Error("get with no id should fail")
	}

	for _, tc := range []struct {
		project string
		want    []string
	}{
		{p1, []string{"a", "c"}},
		{p2, []string{"b"}},
		{t.TempDir(), []string{}},
		{"", []string{"a", "b", "c"}},
	} {
		list, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: tc.project})
		if err != nil {
			t.Fatalf("CouncilListCommand(%q): %v", tc.project, err)
		}
		if list == nil {
			t.Errorf("list(%q) = nil, want an empty list the frontend can map over", tc.project)
		}
		if ids := councilIds(list); !reflect.DeepEqual(ids, tc.want) {
			t.Errorf("list(%q) = %v, want %v", tc.project, ids, tc.want)
		}
	}
}

func TestCouncilListHidesBenchCouncils(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	p := t.TempDir()
	saveCouncil(t, &council.Council{Id: "real", Project: p, Feature: "Idle sleep", State: council.StateDone})
	saveCouncil(t, &council.Council{Id: "bench-done", Project: p, Feature: "Idle sleep", State: council.StateDone, Bench: true})
	saveCouncil(t, &council.Council{Id: "bench-queued", Project: p, Feature: "Idle sleep", State: council.StateQueued, Bench: true})

	for _, project := range []string{p, ""} {
		list, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: project})
		if err != nil {
			t.Fatalf("CouncilListCommand(%q): %v", project, err)
		}
		if ids := councilIds(list); !reflect.DeepEqual(ids, []string{"real"}) {
			t.Errorf("list(%q) = %v, want only the council the person started", project, ids)
		}
	}

	// the filter is the cockpit's list only: a bench council loads by id, and the queue, which reads the store, still sees it
	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "bench-done"})
	if err != nil || !got.Bench {
		t.Errorf("CouncilGetCommand of a bench council = %+v, %v, want it loaded", got, err)
	}
	all, err := council.List("")
	if err != nil || !reflect.DeepEqual(councilIds(all), []string{"bench-done", "bench-queued", "real"}) {
		t.Errorf("council.List(\"\") = %v, %v, want the store to hold all three", councilIds(all), err)
	}
}

// With brief the list answers each council through council.Brief (the bodies cut); without it, the whole councils as
// before; a bench council stays out of both, and CouncilGet still loads a whole one.
func TestCouncilListBrief(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	p := t.TempDir()
	text := strings.Repeat("a long body of text. ", 200)
	saveCouncil(t, &council.Council{
		Id: "real", Project: p, Feature: "Idle sleep", State: council.StateDone, Round: 3, Created: 1, Updated: 5,
		Experts:   []council.CouncilExpert{{Id: "ux", Name: "UX"}},
		Proposals: []council.CouncilProposal{{Id: "P1", Author: "ux", Title: "Idea", Argument: text, Ts: 7}},
		Replies:   []council.CouncilReply{{Id: "r1", ProposalId: "P1", Author: "ux", Text: text, Ts: 9, Round: 2}},
		Summary:   &council.CouncilSummary{Text: text, Answer: "Do it.", At: 11},
		Timeline:  map[string][]council.CouncilStep{"ux": {{Ts: 1, Kind: council.StepRead, Target: text}}},
	})
	saveCouncil(t, &council.Council{Id: "bench", Project: p, Feature: "Idle sleep", State: council.StateDone, Bench: true,
		Proposals: []council.CouncilProposal{{Id: "P1", Argument: text}}})
	stored, err := council.Load("real") // Save stamps Updated: the brief carries the stored value
	if err != nil {
		t.Fatalf("load the saved council: %v", err)
	}

	for _, project := range []string{p, ""} {
		briefList, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: project, Brief: true})
		if err != nil {
			t.Fatalf("CouncilListCommand(%q, brief): %v", project, err)
		}
		if ids := councilIds(briefList); !reflect.DeepEqual(ids, []string{"real"}) {
			t.Fatalf("brief list(%q) = %v, want only the council the person started", project, ids)
		}
		b := briefList[0]
		if b.Feature != "Idle sleep" || b.State != council.StateDone || b.Updated != stored.Updated || len(b.Experts) != 1 ||
			b.Summary == nil || b.Summary.Answer != "Do it." || b.Summary.At != 11 || b.Proposals[0].Ts != 7 || b.Replies[0].Ts != 9 {
			t.Fatalf("brief row(%q): feature %q, state %q, updated %d (stored %d), %d experts, summary %v: want the list fields kept",
				project, b.Feature, b.State, b.Updated, stored.Updated, len(b.Experts), b.Summary)
		}
		if b.Proposals[0].Argument != "" || b.Replies[0].Text != "" || len(b.Summary.Text) >= len(text) || len(b.Timeline) != 0 {
			t.Errorf("brief row(%q) still holds bodies: argument %d bytes, reply %d, summary %d, timeline %d",
				project, len(b.Proposals[0].Argument), len(b.Replies[0].Text), len(b.Summary.Text), len(b.Timeline))
		}
		raw, _ := json.Marshal(briefList)
		if len(raw) > 4*1024 {
			t.Errorf("the brief list(%q) is %d bytes, want a few KB for a council with %d bytes of text", project, len(raw), 3*len(text))
		}

		wholeList, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: project})
		if err != nil {
			t.Fatalf("CouncilListCommand(%q): %v", project, err)
		}
		if len(wholeList) != 1 || wholeList[0].Proposals[0].Argument != text || wholeList[0].Replies[0].Text != text ||
			wholeList[0].Summary.Text != text || len(wholeList[0].Timeline) != 1 {
			t.Errorf("list(%q) with no brief holds %d councils, want one whole council (every body, the timeline)", project, len(wholeList))
		}
	}

	// asking brief leaves the stored council whole: the next whole read still carries every body
	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "real"})
	if err != nil || got.Proposals[0].Argument != text || got.Summary.Text != text {
		t.Errorf("CouncilGetCommand after a brief list: error %v, want the whole council", err)
	}
}

func TestCouncilEstimateWholeCouncil(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}

	est, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Experts: experts})
	if err != nil {
		t.Fatalf("CouncilEstimateCommand: %v", err)
	}
	// four seats and the coordinator: the round 1 and reply pass calls, the round check, and the summary
	if want := (wshrpc.CouncilEstimateRtnData{Calls: 10, Tokens: 820_000 + 18_000, Minutes: 6}); *est != want {
		t.Errorf("UI group with no files = %+v, want %+v", *est, want)
	}

	// a path is under the project, a folder counts its files but not .git or node_modules, and a path that is not
	// there counts for nothing
	project := t.TempDir()
	writeCouncilFile(t, filepath.Join(project, "a.txt"), 4000)
	writeCouncilFile(t, filepath.Join(project, "src", "b.txt"), 300)
	writeCouncilFile(t, filepath.Join(project, "src", "deep", "c.txt"), 100)
	writeCouncilFile(t, filepath.Join(project, "src", "node_modules", "x.txt"), 10_000)
	writeCouncilFile(t, filepath.Join(project, "src", ".git", "y"), 10_000)
	outside := filepath.Join(t.TempDir(), "abs.txt")
	writeCouncilFile(t, outside, 400)
	est, err = ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{
		Project: project, Files: []string{"a.txt", "src", "missing.txt", outside}, Experts: experts,
	})
	if err != nil {
		t.Fatalf("estimate with files: %v", err)
	}
	// 4800 bytes are 1200 tokens read by each of the four experts
	if want := (wshrpc.CouncilEstimateRtnData{Calls: 10, Tokens: 820_000 + 18_000 + 4*1200, Minutes: 6}); *est != want {
		t.Errorf("with files = %+v, want %+v", *est, want)
	}
}

// TestCouncilEstimateIsCalibratedByFinishedCouncils: a start of role experts only is priced from the finished councils the
// store holds (council.Calibration), and says how many in Measured; a start that seats a chat keeps the formula, which
// prices each chat at its own context.
func TestCouncilEstimateIsCalibratedByFinishedCouncils(t *testing.T) {
	useCouncilStore(t)
	facts := threeAgents()
	facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "lead", claudeTurn)        // 95,010 tokens of context
	facts.Tabs[1].Status.TranscriptPath = writeTranscript(t, "design", claudeSmallTurn) // 40,010
	scriptAgents(t, facts)
	ws := &WshServer{}
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	// Save stamps Updated itself; two councils are inside the newest five whatever their order
	var saved []*council.Council
	for id, tokens := range map[string]int64{"d1": 4_000_000, "d2": 6_000_000} {
		saved = append(saved, saveCouncil(t, &council.Council{
			Id: id, Project: t.TempDir(), Feature: "Idle sleep", Experts: experts, State: council.StateDone, Calls: 20, Tokens: tokens,
		}))
	}

	formula := council.Estimate(experts, 0, 0)
	want := council.CalibrationFrom(saved).Calibrated(formula)
	if want.Measured != 2 || want.Tokens <= formula.Tokens {
		t.Fatalf("the two councils do not calibrate above the formula: %+v from %+v", want, formula)
	}
	got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Experts: experts})
	if err != nil {
		t.Fatalf("CouncilEstimateCommand: %v", err)
	}
	if wantRtn := (wshrpc.CouncilEstimateRtnData{Calls: want.Calls, Tokens: want.Tokens, Minutes: want.Minutes, Measured: 2}); *got != wantRtn {
		t.Errorf("expert-only start = %+v, want %+v", *got, wantRtn)
	}

	// the same estimate with chats seated keeps the formula and measures nothing
	panel := []council.CouncilExpert{experts[3], experts[4]} // the Skeptic and the coordinator
	got, err = ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Experts: panel, Agents: []string{agentsTabA, agentsTabB}})
	if err != nil {
		t.Fatalf("estimate with chats: %v", err)
	}
	if wantRtn := (wshrpc.CouncilEstimateRtnData{Calls: 8, Tokens: 140_000 + 45_000 + 2*135_020 + 18_000 + 80_000, Minutes: 6, AgentTokens: 2 * 135_020}); *got != wantRtn {
		t.Errorf("start with chats = %+v, want the formula %+v and Measured 0", *got, wantRtn)
	}
}

// TestCouncilEstimatePricesAgentSeats: an estimate that names tabs prices each seat as its context a round, as
// council.Estimate does for a seat with Context, so the gate counts what the chats cost.
func TestCouncilEstimatePricesAgentSeats(t *testing.T) {
	useCouncilStore(t)
	facts := threeAgents()
	facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "lead", claudeTurn)        // 95,010 tokens of context
	facts.Tabs[1].Status.TranscriptPath = writeTranscript(t, "design", claudeSmallTurn) // 40,010
	scriptAgents(t, facts)
	ws := &WshServer{}
	ctx := context.Background()
	roles, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	panel := []council.CouncilExpert{roles[3], roles[4]} // the Skeptic and the coordinator

	for _, tc := range []struct {
		name   string
		rounds int
		want   wshrpc.CouncilEstimateRtnData
	}{
		// the Skeptic's 140k and 45k, two chats' 135,020 a round, an 18k round check after each reply pass, the summary's
		// 80k; 3 calls a round, a check a reply pass, and the summary
		{"two rounds, the default", 0, wshrpc.CouncilEstimateRtnData{Calls: 8, Tokens: 140_000 + 45_000 + 2*135_020 + 18_000 + 80_000, Minutes: 6, AgentTokens: 2 * 135_020}},
		{"three rounds", 3, wshrpc.CouncilEstimateRtnData{Calls: 12, Tokens: 140_000 + 2*45_000 + 3*135_020 + 2*18_000 + 80_000, Minutes: 8, AgentTokens: 3 * 135_020}},
	} {
		got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{
			Experts: panel, Agents: []string{agentsTabA, agentsTabB}, Rounds: tc.rounds,
		})
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if *got != tc.want {
			t.Errorf("%s = %+v, want %+v", tc.name, *got, tc.want)
		}
	}

	// the same panel with no tabs named is priced as it always was: the Skeptic and the summary
	got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Experts: panel})
	if want := (wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 140_000 + 45_000 + 18_000 + 80_000, Minutes: 6}); err != nil || *got != want {
		t.Errorf("no tabs named = %+v, %v, want %+v", got, err, want)
	}

	// a tab that cannot be seated fails the estimate, before the gate asks anyone
	if got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Experts: panel, Agents: []string{"zzzz"}}); err == nil || !strings.Contains(err.Error(), `"zzzz"`) {
		t.Errorf("estimate with a bad tab id = %+v, %v, want an error naming the id", got, err)
	}
}

func TestCouncilEstimateOfASavedCouncil(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	saveCouncil(t, &council.Council{
		Id: "c1", Project: t.TempDir(), Feature: "Idle sleep", Experts: experts, State: council.StateAwaiting, Round: 1,
		Failed: map[string]council.CouncilFailure{"ux": {Round: 1, Error: "timeout"}},
	})

	for _, tc := range []struct {
		name string
		data wshrpc.CommandCouncilEstimateData
		want wshrpc.CouncilEstimateRtnData
	}{
		{"remaining skips the expert whose round 1 failed", wshrpc.CommandCouncilEstimateData{Id: "c1"},
			wshrpc.CouncilEstimateRtnData{Calls: 5, Tokens: 3*45_000 + 18_000 + 80_000, Minutes: 3}},
		{"a follow-up of two experts", wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 40_000 + 2*18_000, Minutes: 1}},
		{"a follow-up that reads code", wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2, Tools: true},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 220_000 + 2*18_000, Minutes: 2}},
	} {
		got, err := ws.CouncilEstimateCommand(ctx, tc.data)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if *got != tc.want {
			t.Errorf("%s = %+v, want %+v", tc.name, *got, tc.want)
		}
	}
	if _, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Id: "missing"}); err == nil {
		t.Error("the remaining estimate of a council that does not exist should fail")
	}
}

// TestCouncilEstimateFollowupWithChats: a follow-up estimate that names live tabs prices each at the context the roster
// reads for it, beside the role experts at the flat price; a pi chat, whose context is unknown, takes the flat price; a
// tab that cannot be seated fails the estimate.
func TestCouncilEstimateFollowupWithChats(t *testing.T) {
	useCouncilStore(t)
	facts := threeAgents()
	facts.Tabs[0].Status.TranscriptPath = writeTranscript(t, "lead", claudeTurn)        // 95,010 tokens of context
	facts.Tabs[1].Status.TranscriptPath = writeTranscript(t, "design", claudeSmallTurn) // 40,010
	scriptAgents(t, facts)
	ws := &WshServer{}
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	saveCouncil(t, &council.Council{Id: "c1", Project: t.TempDir(), Feature: "Idle sleep", Experts: experts, State: council.StateDone, Round: 2})

	for _, tc := range []struct {
		name string
		data wshrpc.CommandCouncilEstimateData
		want wshrpc.CouncilEstimateRtnData
	}{
		{"two role experts and a chat",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2, Agents: []string{agentsTabA}},
			wshrpc.CouncilEstimateRtnData{Calls: 5, Tokens: 2*20_000 + 95_010 + 2*18_000, Minutes: 1, AgentTokens: 95_010}},
		{"a chat named by a prefix, with the experts reading code",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2, Tools: true, Agents: []string{"bbbb2"}},
			wshrpc.CouncilEstimateRtnData{Calls: 5, Tokens: 2*110_000 + 40_010 + 2*18_000, Minutes: 2, AgentTokens: 40_010}},
		{"chats alone, a tab named twice sits once",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Agents: []string{agentsTabA, agentsTabB, agentsTabA}},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 95_010 + 40_010 + 2*18_000, Minutes: 1, AgentTokens: 95_010 + 40_010}},
		{"a pi chat is flat",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 1, Agents: []string{agentsTabC}},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 2*20_000 + 2*18_000, Minutes: 1, AgentTokens: 20_000}},
		{"no chats is as it was, and a round check per batch",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 40_000 + 2*18_000, Minutes: 1}},
	} {
		got, err := ws.CouncilEstimateCommand(ctx, tc.data)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if *got != tc.want {
			t.Errorf("%s = %+v, want %+v", tc.name, *got, tc.want)
		}
	}

	if got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2, Agents: []string{"zzzz"}}); err == nil || !strings.Contains(err.Error(), `"zzzz"`) {
		t.Errorf("a follow-up estimate naming an unknown tab = %+v, %v, want an error naming it", got, err)
	}
}

// TestCouncilEstimateRouted: Routed with an Id prices a whole-council message the router would take, from the saved
// council's own seats, and sends the range (callsmax, tokensmax) on the wire; the router's call is the 15k of
// council.routerTokens and the round check on each batch of answers 18k (council.roundCheckTokens; two seats are two batches). Without Routed the
// old cases answer as they did, with no range.
func TestCouncilEstimateRouted(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature") // four role seats and the coordinator
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	saveCouncil(t, &council.Council{Id: "c1", Project: t.TempDir(), Feature: "Idle sleep", Experts: experts, State: council.StateDone, Round: 2})
	withChat := append([]council.CouncilExpert{{Id: "agent-tab-1", Agent: "tab-1", Harness: "claude", Context: 300_000}}, experts...)
	saveCouncil(t, &council.Council{Id: "c2", Project: t.TempDir(), Feature: "Idle sleep", Experts: withChat, State: council.StateDone, Round: 2,
		Failed: map[string]council.CouncilFailure{experts[0].Id: {Round: 1, Error: "timeout"}}})

	const routerAndCheck = 15_000 + 18_000 // the router's call and the round check's, which a routed message pays besides its seats
	for _, tc := range []struct {
		name string
		data wshrpc.CommandCouncilEstimateData
		want wshrpc.CouncilEstimateRtnData
	}{
		{"files off: router, one seat and its check to router, two seats and their two checks",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Routed: true},
			wshrpc.CouncilEstimateRtnData{Calls: 3, CallsMax: 5, Tokens: routerAndCheck + 20_000, TokensMax: routerAndCheck + 18_000 + 40_000, Minutes: 1}},
		{"files on",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Routed: true, Tools: true},
			wshrpc.CouncilEstimateRtnData{Calls: 3, CallsMax: 5, Tokens: routerAndCheck + 110_000, TokensMax: routerAndCheck + 18_000 + 220_000, Minutes: 2}},
		{"Auto spans both branches",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Routed: true, ToolsAuto: true},
			wshrpc.CouncilEstimateRtnData{Calls: 3, CallsMax: 5, Tokens: routerAndCheck + 20_000, TokensMax: routerAndCheck + 18_000 + 220_000, Minutes: 2}},
		{"the council's own chat is priced at its context, and the seat whose call failed is left out",
			wshrpc.CommandCouncilEstimateData{Id: "c2", Routed: true},
			wshrpc.CouncilEstimateRtnData{Calls: 3, CallsMax: 5, Tokens: routerAndCheck + 20_000, TokensMax: routerAndCheck + 18_000 + 300_000 + 20_000, Minutes: 1, AgentTokens: 300_000}},
		{"Routed is read before a follow-up count",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Routed: true, Followup: 2},
			wshrpc.CouncilEstimateRtnData{Calls: 3, CallsMax: 5, Tokens: routerAndCheck + 20_000, TokensMax: routerAndCheck + 18_000 + 40_000, Minutes: 1}},

		// no Routed: the follow-up and remaining cases answer as before (each with its round check), with no range, and
		// ToolsAuto changes nothing
		{"a follow-up of two experts, no range",
			wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2, ToolsAuto: true},
			wshrpc.CouncilEstimateRtnData{Calls: 4, Tokens: 40_000 + 2*18_000, Minutes: 1}},
		{"what the council has left, no range",
			wshrpc.CommandCouncilEstimateData{Id: "c1", ToolsAuto: true},
			wshrpc.CouncilEstimateRtnData{Calls: 6, Tokens: 4*45_000 + 18_000 + 80_000, Minutes: 3}},
	} {
		got, err := ws.CouncilEstimateCommand(ctx, tc.data)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if *got != tc.want {
			t.Errorf("%s = %+v, want %+v", tc.name, *got, tc.want)
		}
	}

	// the range crosses the wire as tokensmax and callsmax, and a plain estimate leaves both off
	got, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Id: "c1", Routed: true})
	if err != nil {
		t.Fatalf("routed estimate: %v", err)
	}
	raw, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if !strings.Contains(string(raw), `"callsmax":5`) || !strings.Contains(string(raw), `"tokensmax":91000`) {
		t.Errorf("the routed estimate on the wire = %s, want callsmax and tokensmax", raw)
	}
	got, err = ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Id: "c1", Followup: 2})
	if err != nil {
		t.Fatalf("follow-up estimate: %v", err)
	}
	if raw, _ := json.Marshal(got); strings.Contains(string(raw), "max") {
		t.Errorf("a plain estimate on the wire = %s, want no range", raw)
	}

	if _, err := ws.CouncilEstimateCommand(ctx, wshrpc.CommandCouncilEstimateData{Id: "missing", Routed: true}); err == nil {
		t.Error("the routed estimate of a council that does not exist should fail")
	}
}

// TestCouncilSaveDocWritesTheDocument: the command writes the whole document (report, discussion, run facts) at the
// default path and keeps that path on the council, so a second save rewrites the same file. The path rules themselves
// are council.DocPath's tests.
func TestCouncilSaveDocWritesTheDocument(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	prevDay := council.DocDay
	t.Cleanup(func() { council.DocDay = prevDay })
	council.DocDay = func() time.Time { return time.Date(2026, 10, 21, 9, 0, 0, 0, time.Local) }
	ws := &WshServer{}
	ctx := context.Background()
	project := t.TempDir()
	c := saveCouncil(t, &council.Council{
		Id: "c1", Project: project, Feature: "Idle sleep for services!", State: council.StateDone,
		Experts:   []council.CouncilExpert{{Id: "ux", Name: "UX", Model: "sonnet"}, {Id: "lead", Name: "Lead", Model: "opus", Coordinator: true}},
		Proposals: []council.CouncilProposal{{Id: "P1", Author: "ux", Title: "Sleep after a minute", Argument: "It saves RAM.", Ts: 1}},
		Summary: &council.CouncilSummary{
			Text:       "Sleep an idle service after a minute.",
			Directions: []council.CouncilDirection{{Rank: 1, Title: "Sleep after a minute", Reasoning: "It saves RAM.", Agreed: true}},
		},
	})

	got, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c1"})
	if err != nil {
		t.Fatalf("CouncilSaveDocCommand: %v", err)
	}
	want := filepath.Join(project, "docs", "council", "2026-10-21-idle-sleep-for-services.md")
	if got.Path != want {
		t.Errorf("default path = %q, want %q", got.Path, want)
	}
	body, err := os.ReadFile(want)
	if err != nil {
		t.Fatalf("the doc was not written: %v", err)
	}
	// the file is the main report and its side file sits beside it: together they are council.Document
	side, err := os.ReadFile(council.SidePath(want))
	if err != nil {
		t.Fatalf("the side file was not written: %v", err)
	}
	if string(body)+"\n"+string(side) != council.Document(c) {
		t.Errorf("the two files are not council.Document:\n%s\n---\n%s", body, side)
	}
	if !strings.Contains(string(body), "# Council: Idle sleep for services!") {
		t.Errorf("the report lacks its title:\n%s", body)
	}
	for _, w := range []string{"## The discussion", "**UX** proposes", "## Run facts"} {
		if !strings.Contains(string(side), w) || strings.Contains(string(body), w) {
			t.Errorf("%q should be in the side file only:\n%s\n---\n%s", w, body, side)
		}
	}

	// the default path is kept on the council and announced, and a second save writes the same file
	saved, err := council.Load("c1")
	if err != nil || saved.DocPath != want {
		t.Fatalf("DocPath after the save = %q, %v, want %q", saved.DocPath, err, want)
	}
	if evs := events.all(); len(evs) != 1 || evs[0].Id != "c1" {
		t.Errorf("events = %+v, want one change for c1", evs)
	}
	if again, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c1"}); err != nil || again.Path != want {
		t.Errorf("second save = %+v, %v, want the same file %q", again, err, want)
	}
	files, _ := os.ReadDir(filepath.Dir(want))
	if len(files) != 2 {
		t.Errorf("docs/council holds %d files after two saves, want the report and its side file", len(files))
	}
}

func TestCouncilSaveDocPickedPathAndRefusals(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()
	project, elsewhere := t.TempDir(), t.TempDir()
	saveCouncil(t, &council.Council{Id: "c1", Project: project, Feature: "Idle sleep", State: council.StateDone})

	// a relative path is under the project, an absolute one inside it is kept as it is
	got, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c1", Path: "notes/out.md"})
	if err != nil {
		t.Fatalf("relative path: %v", err)
	}
	if want := filepath.Join(project, "notes", "out.md"); got.Path != want {
		t.Errorf("relative path = %q, want %q", got.Path, want)
	}
	inside := filepath.Join(project, "abs.md")
	if got, err = ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c1", Path: inside}); err != nil || got.Path != inside {
		t.Fatalf("absolute path inside the project = %+v, %v", got, err)
	}
	if saved, err := council.Load("c1"); err != nil || saved.DocPath != inside {
		t.Errorf("DocPath after a save by hand = %q, %v, want the path it was saved at", saved.DocPath, err)
	}

	outside := filepath.Join(elsewhere, "x.md")
	for _, path := range []string{outside, filepath.Join("..", filepath.Base(elsewhere), "x.md"), "../x.md", "docs/../../x.md", "..", "."} {
		if got, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c1", Path: path}); err == nil {
			t.Errorf("path %q was written to %q, want a refusal", path, got.Path)
		}
	}
	if _, err := os.Stat(outside); err == nil {
		t.Errorf("%s was written", outside)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(project), "x.md")); err == nil {
		t.Error("a file was written next to the project")
	}

	if _, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "missing"}); err == nil {
		t.Error("saving a doc of a council that does not exist should fail")
	}
	saveCouncil(t, &council.Council{Id: "c2", Feature: "No project", State: council.StateDone})
	if _, err := ws.CouncilSaveDocCommand(ctx, wshrpc.CommandCouncilSaveDocData{Id: "c2"}); err == nil {
		t.Error("a council with no project has nowhere to save a doc")
	}
}

func TestCouncilRolesAndSaveGroup(t *testing.T) {
	useCouncilStore(t)
	ws := &WshServer{}
	ctx := context.Background()

	roles, err := ws.CouncilRolesCommand(ctx)
	if err != nil {
		t.Fatalf("CouncilRolesCommand: %v", err)
	}
	hasRole, hasGroup := map[string]bool{}, map[string]bool{}
	for _, r := range roles.Roles {
		hasRole[r.Id] = true
	}
	for _, g := range roles.Groups {
		hasGroup[g.Id] = true
	}
	for _, id := range []string{"ux", "ram", "newuser", "skeptic", "coordinator"} {
		if !hasRole[id] {
			t.Errorf("role %q missing from %v", id, roles.Roles)
		}
	}
	if !hasGroup["ui-feature"] || hasGroup["mine"] {
		t.Errorf("groups = %v, want ui-feature and no mine yet", roles.Groups)
	}

	mine := council.CouncilGroup{Id: "mine", Name: "Mine", Roles: []string{"ux", "skeptic"}, Coordinator: "coordinator"}
	if err := ws.CouncilSaveGroupCommand(ctx, mine); err != nil {
		t.Fatalf("CouncilSaveGroupCommand: %v", err)
	}
	roles, err = ws.CouncilRolesCommand(ctx)
	if err != nil {
		t.Fatalf("CouncilRolesCommand after save: %v", err)
	}
	var found *council.CouncilGroup
	for i := range roles.Groups {
		if roles.Groups[i].Id == "mine" {
			found = &roles.Groups[i]
		}
	}
	if found == nil || !reflect.DeepEqual(*found, mine) {
		t.Errorf("saved group came back as %+v, want %+v", found, mine)
	}
	if err := ws.CouncilSaveGroupCommand(ctx, council.CouncilGroup{Name: "No id"}); err == nil {
		t.Error("a group with no id should be refused")
	}
}

// ---- the runner ----

// councilFake is the council.Caller of these tests. It answers every call with canned JSON for its round and records
// the requests. A call is keyed "<expert id>/<kind>", kind being r1, r2, r3, ans, suggest, precheck or roundcheck: a
// test can make a key fail, or hold it until the council is stopped.
type councilFake struct {
	mu      sync.Mutex
	reqs    []council.CallReq
	failure map[string]error
	held    map[string]chan struct{} // closed when the held call starts
}

func newCouncilFake() *councilFake {
	return &councilFake{failure: map[string]error{}, held: map[string]chan struct{}{}}
}

func councilCallKind(prompt string) string {
	switch {
	// the two checks first, as kindOf in pkg/council/runner_test.go does: they quote the discussion, so no phrase below
	// may be read out of their body
	case strings.HasPrefix(prompt, "You check one direction the person wants to set"):
		return "precheck"
	case strings.HasPrefix(prompt, "You read one round of a council discussion"):
		return "roundcheck"
	case strings.Contains(prompt, "This is round 1 of 3"):
		return "r1"
	case strings.Contains(prompt, "This is round 2 of 3"):
		return "r2"
	case strings.Contains(prompt, "This is round 3 of 3"):
		return "r3"
	case strings.Contains(prompt, "The council has already met"):
		return "ans"
	case strings.Contains(prompt, "about to review one feature"):
		return "suggest"
	}
	return "?"
}

var (
	councilProposalHead = regexp.MustCompile(`(?m)^### (P\d+) · `)
	councilAskLine      = regexp.MustCompile(`(?m)^- \[(r\d+)\]`)
	councilReplyHead    = regexp.MustCompile(`(?m)^## Reply (r\d+)$`)
)

// councilSection is the body of a "## heading" section of a prompt, or "" when it has none.
func councilSection(prompt, heading string) string {
	_, rest, ok := strings.Cut(prompt, heading+"\n")
	if !ok {
		return ""
	}
	body, _, _ := strings.Cut(rest, "\n## ")
	return body
}

func councilIdsIn(re *regexp.Regexp, text string) []string {
	var out []string
	for _, m := range re.FindAllStringSubmatch(text, -1) {
		out = append(out, m[1])
	}
	return out
}

func councilFenced(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return "My answer follows.\n\n```json\n" + string(b) + "\n```\n"
}

func councilAnswers(expert string, ids []string) []map[string]any {
	answers := []map[string]any{}
	for _, id := range ids {
		answers = append(answers, map[string]any{"replyid": id, "text": "Answer from " + expert})
	}
	return answers
}

func councilCanned(req council.CallReq, kind string) string {
	switch kind {
	case "r1":
		return councilFenced(map[string]any{
			"overview": "Looks fine.",
			"proposals": []map[string]any{{
				"title": "Title from " + req.Expert.Id, "argument": "Argument from " + req.Expert.Id,
				"evidence": []map[string]string{{"ref": "pkg/" + req.Expert.Id + ".go:1"}},
			}},
		})
	case "r2":
		stances := []map[string]any{}
		for _, pid := range councilIdsIn(councilProposalHead, councilSection(req.Prompt, "## Proposals to review")) {
			stances = append(stances, map[string]any{"proposalid": pid, "stance": "accept", "reason": "Reason from " + req.Expert.Id + " on " + pid})
		}
		asks := councilIdsIn(councilAskLine, councilSection(req.Prompt, "## What the person asks you"))
		return councilFenced(map[string]any{"stances": stances, "revisions": []any{}, "answers": councilAnswers(req.Expert.Id, asks)})
	case "r3":
		return councilFenced(map[string]any{
			"text": "The panel prefers showing the state.",
			"directions": []map[string]any{{
				"rank": 1, "title": "Show the sleep state", "reasoning": "Cheap and clear. It also helps new users.",
				"from": []string{"P1", "P2"}, "stances": map[string]string{"newuser": "accept"}, "agreed": true,
			}},
			"outcomes": map[string]string{"P1": "Direction 1", "P2": "Merged into direction 1"},
			"weak":     []any{},
		})
	case "ans":
		return councilFenced(map[string]any{"answers": councilAnswers(req.Expert.Id, councilIdsIn(councilReplyHead, req.Prompt))})
	case "suggest":
		return councilFenced(map[string]any{"files": []string{"pkg/a.go", "pkg/a.go", " "}, "roles": []any{}, "group": "ui-feature"})
	case "precheck": // the check before a direction is set: it fits
		return councilFenced(map[string]any{"verdict": "fits", "reason": ""})
	case "roundcheck": // the check after a pass: nothing to change
		return councilFenced(map[string]any{"change": false})
	}
	return "no canned reply for " + kind
}

func (f *councilFake) Call(ctx context.Context, req council.CallReq) (council.CallRes, error) {
	kind := councilCallKind(req.Prompt)
	key := req.Expert.Id + "/" + kind
	f.mu.Lock()
	f.reqs = append(f.reqs, req)
	failure, started := f.failure[key], f.held[key]
	delete(f.held, key)
	f.mu.Unlock()
	if started != nil {
		close(started)
		<-ctx.Done()
		return council.CallRes{}, ctx.Err()
	}
	if failure != nil {
		return council.CallRes{}, failure
	}
	return council.CallRes{Text: councilCanned(req, kind), Tokens: 10}, nil
}

func (f *councilFake) setFailure(key string, err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err == nil {
		delete(f.failure, key)
		return
	}
	f.failure[key] = err
}

// hold makes the next call under key wait until its council is stopped; the returned channel closes once it did start.
func (f *councilFake) hold(key string) <-chan struct{} {
	f.mu.Lock()
	defer f.mu.Unlock()
	ch := make(chan struct{})
	f.held[key] = ch
	return ch
}

func (f *councilFake) calls(kind string) []council.CallReq {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []council.CallReq
	for _, r := range f.reqs {
		if councilCallKind(r.Prompt) == kind {
			out = append(out, r)
		}
	}
	return out
}

func (f *councilFake) total() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.reqs)
}

// councilEvents is the wps client of a test: it keeps every council:changed event the broker sends.
type councilEvents struct {
	mu  sync.Mutex
	got []wshrpc.CouncilChangedData
}

func (e *councilEvents) SendEvent(_ string, event wps.WaveEvent) {
	data, ok := event.Data.(wshrpc.CouncilChangedData)
	if !ok || event.Event != wps.Event_CouncilChanged {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.got = append(e.got, data)
}

func (e *councilEvents) all() []wshrpc.CouncilChangedData {
	e.mu.Lock()
	defer e.mu.Unlock()
	return append([]wshrpc.CouncilChangedData(nil), e.got...)
}

// useCouncilRig runs the council commands of a test through fake: the store and the config dir are temp dirs, the
// runner is a fresh one, and its council:changed events reach the returned recorder. At the end every council is
// stopped and waited for, so no run is still writing when the temp dirs go.
func useCouncilRig(t *testing.T, fake *councilFake) *councilEvents {
	t.Helper()
	useCouncilStore(t)
	prevRunner := councilRunner
	councilRunner = newCouncilRunner(fake)
	runner := councilRunner
	t.Cleanup(func() { councilRunner = prevRunner })
	// a folder watch would add its own events to the ones the tests count, and outlive the test's temp store
	prevWatch := startCouncilWatch
	startCouncilWatch = func() {}
	t.Cleanup(func() { startCouncilWatch = prevWatch })
	events := &councilEvents{}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(events)
	wps.Broker.Subscribe("council-test", wps.SubscriptionRequest{Event: wps.Event_CouncilChanged, AllScopes: true})
	t.Cleanup(func() {
		wps.Broker.UnsubscribeAll("council-test")
		wps.Broker.SetClient(prevClient)
	})

	t.Cleanup(func() {
		list, _ := council.List("")
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		for _, c := range list {
			runner.Stop(c.Id)
			runner.Wait(ctx, c.Id)
		}
	})
	return events
}

// waitCouncil returns the council once nothing is running on it.
func waitCouncil(t *testing.T, id string) *council.Council {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	c, err := councilRunner.Wait(ctx, id)
	if err != nil {
		t.Fatalf("waiting for council %s: %v", id, err)
	}
	return c
}

// councilStartData is the start of a council of the UI group's panel, as the app's Setup sends it.
func councilStartData(t *testing.T) wshrpc.CommandCouncilStartData {
	t.Helper()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	// the fake's proposals cite pkg/<expert>.go:1: give each a file there, so the cite check reads them (Read code) and
	// a Review's evidence gate keeps their direction in the top instead of folding it as a guess
	project := t.TempDir()
	if err := os.MkdirAll(filepath.Join(project, "pkg"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, e := range experts {
		if err := os.WriteFile(filepath.Join(project, "pkg", e.Id+".go"), []byte("package pkg\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return wshrpc.CommandCouncilStartData{Project: project, Feature: "Idle sleep for services", Experts: experts}
}

// startDoneCouncil starts a council and waits for its three rounds.
func startDoneCouncil(t *testing.T, ws *WshServer) *council.Council {
	t.Helper()
	started, err := ws.CouncilStartCommand(context.Background(), councilStartData(t))
	if err != nil {
		t.Fatalf("CouncilStartCommand: %v", err)
	}
	done := waitCouncil(t, started.Id)
	if done.State != council.StateDone {
		t.Fatalf("council ended %s (%s), want done", done.State, done.Error)
	}
	return done
}

func findCouncilReply(c *council.Council, match func(r council.CouncilReply) bool) *council.CouncilReply {
	for i := range c.Replies {
		if match(c.Replies[i]) {
			return &c.Replies[i]
		}
	}
	return nil
}

func TestCouncilStartRunsTheRoundsToDone(t *testing.T) {
	fake := newCouncilFake()
	events := useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	data := councilStartData(t)

	started, err := ws.CouncilStartCommand(ctx, data)
	if err != nil {
		t.Fatalf("CouncilStartCommand: %v", err)
	}
	// the RPC answers at once with the council running its first round; the rest happens in the background
	if started.Id == "" || started.State != council.StateRunning || started.Round != 1 {
		t.Errorf("started = id %q, %s at round %d, want an id and running at round 1", started.Id, started.State, started.Round)
	}
	if started.Project != data.Project || started.Feature != data.Feature || started.Created == 0 {
		t.Errorf("started council lost its request: %+v", started)
	}

	done := waitCouncil(t, started.Id)
	if done.State != council.StateDone || done.Summary == nil || len(done.Summary.Directions) != 1 {
		t.Fatalf("the council ended %s (%s) with summary %+v, want done with one direction", done.State, done.Error, done.Summary)
	}
	if len(done.Proposals) != 4 {
		t.Errorf("proposals = %d, want one per expert (4)", len(done.Proposals))
	}
	for kind, want := range map[string]int{"r1": 4, "r3": 1} {
		if got := len(fake.calls(kind)); got != want {
			t.Errorf("%s calls = %d, want %d", kind, got, want)
		}
	}
	// round 2 runs early: each seat makes an early pass over the ideas already checked and a catch-up after the
	// barrier, or the catch-up alone when nothing was ready for it early, so it makes one or two reply calls
	r2 := map[string]int{}
	for _, req := range fake.calls("r2") {
		r2[req.Expert.Id]++
	}
	if len(r2) != 4 {
		t.Errorf("round 2 heard from %d seats (%v), want all 4", len(r2), r2)
	}
	for seat, n := range r2 {
		if n < 1 || n > 2 {
			t.Errorf("%s made %d round 2 calls, want an early pass and a catch-up, or the catch-up alone", seat, n)
		}
	}

	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: started.Id})
	if err != nil || got.State != council.StateDone {
		t.Errorf("get after the run = %+v, %v, want done", got, err)
	}
	list, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: data.Project})
	if err != nil || !reflect.DeepEqual(councilIds(list), []string{started.Id}) {
		t.Errorf("list for the project = %v, %v, want just %s", councilIds(list), err, started.Id)
	}

	// every save told the cockpit, with the council's id and project; the last one is in before Wait returns
	evs := events.all()
	if len(evs) < 3 {
		t.Fatalf("events = %d, want one per save (the start, each call's result, the end)", len(evs))
	}
	for i, ev := range evs {
		if ev.Id != started.Id || ev.Project != data.Project {
			t.Errorf("event %d = %+v, want id %s and project %s", i, ev, started.Id, data.Project)
		}
	}
}

func TestCouncilPublishesOneEventPerChange(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	publishCouncilChanged(&council.Council{Id: "c1", Project: "D:/proj"})
	if got, want := events.all(), []wshrpc.CouncilChangedData{{Id: "c1", Project: "D:/proj"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("events = %+v, want %+v", got, want)
	}
}

func TestCouncilDeleteRemovesItAndSaysSo(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)
	if err := ws.CouncilDeleteCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); err != nil {
		t.Fatalf("CouncilDeleteCommand: %v", err)
	}
	list, err := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{Project: done.Project})
	if err != nil || len(list) != 0 {
		t.Errorf("list after delete = %v, %v, want empty", councilIds(list), err)
	}
	evs := events.all()
	if last, want := evs[len(evs)-1], (wshrpc.CouncilChangedData{Id: done.Id, Project: done.Project, Deleted: true}); last != want {
		t.Errorf("last event = %+v, want %+v", last, want)
	}
}

func TestCouncilStartNotRunThenStartById(t *testing.T) {
	fake := newCouncilFake()
	events := useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	data := councilStartData(t)
	data.NotRun = true

	saved, err := ws.CouncilStartCommand(ctx, data)
	if err != nil {
		t.Fatalf("start with NotRun: %v", err)
	}
	if saved.State != council.StateNotRun || saved.Round != 0 || saved.Id == "" {
		t.Errorf("not-run council = %s at round %d with id %q", saved.State, saved.Round, saved.Id)
	}
	if fake.total() != 0 {
		t.Errorf("a not-run council made %d calls, want none", fake.total())
	}
	if evs := events.all(); len(evs) != 1 || evs[0].Id != saved.Id || evs[0].Project != data.Project {
		t.Errorf("events after the save = %+v, want one for %s", evs, saved.Id)
	}
	if got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: saved.Id}); err != nil || got.State != council.StateNotRun {
		t.Fatalf("get of the saved council = %+v, %v, want not-run", got, err)
	}

	// Id alone starts it: the fields of the request are ignored
	started, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{Id: saved.Id, Feature: "ignored"})
	if err != nil {
		t.Fatalf("start by id: %v", err)
	}
	if started.Id != saved.Id || started.State != council.StateRunning || started.Feature != data.Feature {
		t.Errorf("started by id = %s %s %q, want the saved council running", started.Id, started.State, started.Feature)
	}
	if done := waitCouncil(t, saved.Id); done.State != council.StateDone || fake.total() == 0 {
		t.Errorf("after the start the council is %s with %d calls, want done", done.State, fake.total())
	}
	list, _ := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{})
	if !reflect.DeepEqual(councilIds(list), []string{saved.Id}) {
		t.Errorf("councils = %v, want the one saved council", councilIds(list))
	}

	if _, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{Id: saved.Id}); err == nil {
		t.Error("a council that already ran should not start again")
	}
	if _, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{Id: "missing"}); err == nil {
		t.Error("starting a council that does not exist should fail")
	}
}

func TestCouncilStartWhileAnotherRunsIsQueued(t *testing.T) {
	fake := newCouncilFake()
	events := useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()

	held := fake.hold("ux/r1")
	first, err := ws.CouncilStartCommand(ctx, councilStartData(t))
	if err != nil {
		t.Fatalf("first start: %v", err)
	}
	<-held

	// one council runs at a time across all projects: the second start (another project) is saved queued, and says so
	second, err := ws.CouncilStartCommand(ctx, councilStartData(t))
	if err != nil {
		t.Fatalf("second start: %v", err)
	}
	if second.State != council.StateQueued || second.QueuedAfter != first.Id || second.Id == "" {
		t.Fatalf("second start = %s after %q, want queued after %s", second.State, second.QueuedAfter, first.Id)
	}
	found := false
	for _, ev := range events.all() {
		found = found || (ev.Id == second.Id && ev.Project == second.Project)
	}
	if !found {
		t.Errorf("no council:changed event for the queued council: %+v", events.all())
	}

	// a council that is saved as not run is not queued: the gate refused it, and nothing runs for it
	data := councilStartData(t)
	data.NotRun = true
	if saved, err := ws.CouncilStartCommand(ctx, data); err != nil || saved.State != council.StateNotRun || saved.QueuedAfter != "" {
		t.Errorf("a not-run save while another runs = %+v, %v, want it not-run and not queued", saved, err)
	}

	// Stop on the queued one removes it; the one running ends, and nothing starts behind it
	removed, err := ws.CouncilStartCommand(ctx, councilStartData(t))
	if err != nil || removed.State != council.StateQueued {
		t.Fatalf("third start = %+v, %v", removed, err)
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: removed.Id}); err != nil {
		t.Fatalf("stop of a queued council: %v", err)
	}
	if got, _ := council.Load(removed.Id); got.State != council.StateStopped {
		t.Errorf("the removed council is %s, want stopped", got.State)
	}

	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: first.Id}); err != nil {
		t.Fatalf("stop of the running council: %v", err)
	}
	if done := waitCouncil(t, second.Id); done.State != council.StateDone || done.DocPath == "" {
		t.Errorf("the queued council ended %s with the document at %q, want it to have run by itself and saved", done.State, done.DocPath)
	}
	if got, _ := council.Load(removed.Id); got.State != council.StateStopped || got.Round != 0 {
		t.Errorf("the removed council is %s at round %d, want it still stopped and never run", got.State, got.Round)
	}
}

func TestStartCouncilRunnerStartsACouncilLeftQueued(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	saveCouncil(t, &council.Council{
		Id: "queued1", Project: t.TempDir(), Feature: "Left queued", Experts: experts, State: council.StateQueued, QueuedAfter: "gone", Created: 1,
	})
	saveCouncil(t, &council.Council{
		Id: "stale1", Project: t.TempDir(), Feature: "Left running", Experts: experts, State: council.StateRunning, Round: 2, Created: 1,
	})

	StartCouncilRunner()

	if got, err := council.Load("stale1"); err != nil || got.State != council.StateStopped {
		t.Errorf("the council left running = %+v, %v, want it stopped", got, err)
	}
	if done := waitCouncil(t, "queued1"); done.State != council.StateDone || done.QueuedAfter != "" {
		t.Errorf("the council left queued ended %s after %q (%s), want it started by StartCouncilRunner and done", done.State, done.QueuedAfter, done.Error)
	}
}

func TestCouncilStartTakesTheGroupsPanelWhenNoExperts(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	want, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}

	// `wsh council start --group ui-feature` sends no experts
	started, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
		Project: t.TempDir(), Feature: "Idle sleep for services", Group: "ui-feature",
	})
	if err != nil {
		t.Fatalf("start with a group: %v", err)
	}
	if len(started.Experts) != 5 || !started.Experts[4].Coordinator || !reflect.DeepEqual(started.Experts, want) {
		t.Errorf("experts = %+v, want the five of the ui-feature group with the coordinator last", started.Experts)
	}
	for _, e := range started.Experts[:4] {
		if e.Coordinator {
			t.Errorf("expert %s is marked the coordinator, only the last should be", e.Id)
		}
	}
	if started.Group != "ui-feature" {
		t.Errorf("group = %q, want ui-feature", started.Group)
	}
	if done := waitCouncil(t, started.Id); done.State != council.StateDone || len(fake.calls("r1")) != 4 {
		t.Errorf("the council ended %s with %d round 1 calls, want done with 4", done.State, len(fake.calls("r1")))
	}

	// experts that are named win over the group
	two := []council.CouncilExpert{want[0], want[4]}
	saved, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
		Project: t.TempDir(), Feature: "Dark mode", Group: "ui-feature", Experts: two, NotRun: true,
	})
	if err != nil {
		t.Fatalf("start with experts and a group: %v", err)
	}
	if !reflect.DeepEqual(saved.Experts, two) {
		t.Errorf("experts = %+v, want the two named", saved.Experts)
	}
}

func TestCouncilStartCopiesMode(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()

	// a not-run council keeps the mode and the reason it was picked
	data := councilStartData(t)
	data.Mode, data.ModeWhy, data.NotRun = council.ModeBrainstorm, "a goal", true
	saved, err := ws.CouncilStartCommand(ctx, data)
	if err != nil {
		t.Fatalf("start with a mode: %v", err)
	}
	if saved.Mode != council.ModeBrainstorm || saved.ModeWhy != "a goal" {
		t.Errorf("saved mode = %q (%q), want brainstorm (a goal)", saved.Mode, saved.ModeWhy)
	}
	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: saved.Id})
	if err != nil || got.Mode != council.ModeBrainstorm || got.ModeWhy != "a goal" {
		t.Errorf("get after the save = %+v, %v, want the mode on disk", got, err)
	}

	// a started council carries them too
	data = councilStartData(t)
	data.Mode, data.ModeWhy = council.ModeBrainstorm, "picked by hand"
	started, err := ws.CouncilStartCommand(ctx, data)
	if err != nil {
		t.Fatalf("start a running council with a mode: %v", err)
	}
	if started.Mode != council.ModeBrainstorm || started.ModeWhy != "picked by hand" {
		t.Errorf("started mode = %q (%q), want brainstorm (picked by hand)", started.Mode, started.ModeWhy)
	}
	waitCouncil(t, started.Id)

	// no mode on the wire is no mode on the council: it reads as review
	plain := councilStartData(t)
	plain.NotRun = true
	review, err := ws.CouncilStartCommand(ctx, plain)
	if err != nil {
		t.Fatalf("start without a mode: %v", err)
	}
	if review.Mode != "" || council.ModeOf(review) != council.ModeReview {
		t.Errorf("a start with no mode saved %q, want none, read as review", review.Mode)
	}
	data = councilStartData(t)
	data.Mode, data.NotRun = council.ModeReview, true
	if explicit, err := ws.CouncilStartCommand(ctx, data); err != nil || council.ModeOf(explicit) != council.ModeReview {
		t.Errorf("a start with mode review = %+v, %v, want a review council", explicit, err)
	}
}

func TestCouncilStartRefusesAnUnknownMode(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()

	data := councilStartData(t)
	data.Mode = "debate"
	if c, err := ws.CouncilStartCommand(ctx, data); err == nil {
		t.Errorf("start with mode debate = %+v, want an error", c)
	}
	data.NotRun = true
	if c, err := ws.CouncilStartCommand(ctx, data); err == nil {
		t.Errorf("not-run start with mode debate = %+v, want an error", c)
	}
	if list, _ := council.List(""); len(list) != 0 || fake.total() != 0 {
		t.Errorf("a refused start left %d councils and %d calls", len(list), fake.total())
	}
}

// TestCouncilStartSeatsAgentsAndRecordsByAgent: the tabs a start names sit in front of the panel it sends, the
// coordinator stays last, and ByAgent rides on the saved council whether it runs or is saved not-run.
func TestCouncilStartSeatsAgentsAndRecordsByAgent(t *testing.T) {
	scriptAgents(t, threeAgents()) // before the rig: its cleanup stops the council while the roster is still scripted
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	roles, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	panel := []council.CouncilExpert{roles[3], roles[4]} // the Skeptic and the coordinator
	ids := func(c *council.Council) []string {
		out := make([]string, len(c.Experts))
		for i, e := range c.Experts {
			out[i] = e.Id
		}
		return out
	}
	wantIds := []string{"agent-" + agentsTabB, "agent-" + agentsTabC, "skeptic", "coordinator"}

	// a bad id saves nothing and calls nothing, run or not-run, and names the id and the tabs to choose from
	for _, notRun := range []bool{false, true} {
		c, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
			Project: t.TempDir(), Feature: "Idle sleep", Experts: panel, Agents: []string{"bbbb2", "zzzz"}, ByAgent: true, NotRun: notRun,
		})
		if err == nil || !strings.Contains(err.Error(), `"zzzz"`) || !strings.Contains(err.Error(), "aaaa1111") {
			t.Errorf("start (not run %v) with a bad tab id = %+v, %v, want an error naming the id and listing the live tabs", notRun, c, err)
		}
	}
	if list, _ := council.List(""); len(list) != 0 || fake.total() != 0 {
		t.Fatalf("a refused start left %d councils and %d calls", len(list), fake.total())
	}

	// saved not-run: the seats first (an id and a prefix), the coordinator last, ByAgent kept
	saved, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
		Project: t.TempDir(), Feature: "Idle sleep", Experts: panel, Agents: []string{"bbbb2", agentsTabC, agentsTabB}, ByAgent: true, NotRun: true,
	})
	if err != nil {
		t.Fatalf("not-run start with agents: %v", err)
	}
	if !reflect.DeepEqual(ids(saved), wantIds) || !saved.ByAgent || saved.State != council.StateNotRun {
		t.Errorf("not-run start = %v by agent %v (%s), want %v by agent, not run", ids(saved), saved.ByAgent, saved.State, wantIds)
	}
	if seat := saved.Experts[0]; seat.Agent != agentsTabB || seat.Name != "design" || seat.Harness != "claude" || council.IsAgent(saved.Experts[2]) {
		t.Errorf("first seat = %+v, want the design tab's, and the Skeptic a role expert", seat)
	}
	if got, err := council.Load(saved.Id); err != nil || !got.ByAgent || !reflect.DeepEqual(ids(got), wantIds) {
		t.Errorf("the saved council = %+v, %v, want the seats and ByAgent on disk", got, err)
	}

	// the same start from Setup's route sets no ByAgent, and it stays unset
	setup, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
		Project: t.TempDir(), Feature: "Idle sleep", Experts: panel, Agents: []string{agentsTabB}, NotRun: true,
	})
	if err != nil || setup.ByAgent {
		t.Errorf("a start without ByAgent = %+v, %v, want ByAgent false", setup, err)
	}

	// run: the council returned is running with the same panel and ByAgent; stop it before a seat is waited on
	started, err := ws.CouncilStartCommand(ctx, wshrpc.CommandCouncilStartData{
		Project: t.TempDir(), Feature: "Idle sleep", Experts: panel, Agents: []string{"bbbb2", agentsTabC}, ByAgent: true,
	})
	if err != nil {
		t.Fatalf("start with agents: %v", err)
	}
	if !reflect.DeepEqual(ids(started), wantIds) || !started.ByAgent || started.Experts[3].Id != "coordinator" || !started.Experts[3].Coordinator {
		t.Errorf("start = %v by agent %v, want %v by agent, the coordinator last", ids(started), started.ByAgent, wantIds)
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: started.Id}); err != nil {
		t.Fatalf("stop: %v", err)
	}
	if got := waitCouncil(t, started.Id); !got.ByAgent || got.State != council.StateStopped {
		t.Errorf("the stopped council = %s by agent %v, want stopped and still by agent", got.State, got.ByAgent)
	}
}

func TestCouncilStartRefusesWhatCannotRun(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	good := councilStartData(t)

	for _, tc := range []struct {
		name string
		edit func(d *wshrpc.CommandCouncilStartData)
	}{
		{"an unknown group", func(d *wshrpc.CommandCouncilStartData) { d.Experts, d.Group = nil, "nope" }},
		{"neither a group nor experts", func(d *wshrpc.CommandCouncilStartData) { d.Experts, d.Group = nil, "" }},
		{"no feature", func(d *wshrpc.CommandCouncilStartData) { d.Feature = "  " }},
		{"no project", func(d *wshrpc.CommandCouncilStartData) { d.Project = "" }},
		{"only a coordinator", func(d *wshrpc.CommandCouncilStartData) { d.Experts = d.Experts[len(d.Experts)-1:] }},
	} {
		data := good
		tc.edit(&data)
		if c, err := ws.CouncilStartCommand(ctx, data); err == nil {
			t.Errorf("start with %s = %+v, want an error", tc.name, c)
		}
		data.NotRun = true
		if c, err := ws.CouncilStartCommand(ctx, data); err == nil {
			t.Errorf("not-run start with %s = %+v, want an error", tc.name, c)
		}
	}
	if list, _ := council.List(""); len(list) != 0 || fake.total() != 0 {
		t.Errorf("a refused start left %d councils and %d calls", len(list), fake.total())
	}
}

func TestCouncilPauseThenContinueWithCutAndQuestion(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	data := councilStartData(t)
	data.Pause = true

	started, err := ws.CouncilStartCommand(ctx, data)
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	paused := waitCouncil(t, started.Id)
	if paused.State != council.StateAwaiting || len(paused.Proposals) != 4 || paused.Summary != nil {
		t.Fatalf("paused = %s with %d proposals and summary %v, want awaiting-you after round 1", paused.State, len(paused.Proposals), paused.Summary)
	}
	if len(fake.calls("r2")) != 0 {
		t.Fatalf("round 2 ran before Continue")
	}

	if err := ws.CouncilContinueCommand(ctx, wshrpc.CommandCouncilContinueData{Id: started.Id, Cut: []string{"P99"}}); err == nil {
		t.Error("cutting a proposal that does not exist should fail")
	}
	if err := ws.CouncilContinueCommand(ctx, wshrpc.CommandCouncilContinueData{Id: started.Id, Cut: []string{"P1"}, Question: "Which first?"}); err != nil {
		t.Fatalf("CouncilContinueCommand: %v", err)
	}
	done := waitCouncil(t, started.Id)
	if done.State != council.StateDone || done.Summary == nil {
		t.Fatalf("after Continue the council is %s (%s), want done with a summary", done.State, done.Error)
	}
	if !done.Proposals[0].Cut || done.Proposals[1].Cut {
		t.Errorf("cut flags = %v %v, want only P1 cut", done.Proposals[0].Cut, done.Proposals[1].Cut)
	}
	ask := findCouncilReply(done, func(r council.CouncilReply) bool { return r.Author == council.YouId })
	if ask == nil || ask.Text != "Which first?" || ask.ProposalId != "" || !ask.Answered {
		t.Errorf("the person's question = %+v, want a whole-council reply that was answered", ask)
	}
	if err := ws.CouncilContinueCommand(ctx, wshrpc.CommandCouncilContinueData{Id: started.Id}); err == nil {
		t.Error("a council that is done is not waiting on the person")
	}
}

func TestCouncilReplyValidatesAndAnswers(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)
	before := len(done.Replies)

	for _, tc := range []struct {
		name string
		data wshrpc.CommandCouncilReplyData
	}{
		{"an unknown proposal", wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P99", Text: "why?"}},
		{"an unknown parent", wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P1", ParentId: "r99", Text: "why?"}},
		{"no text", wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P1", Text: "  "}},
		{"an unknown council", wshrpc.CommandCouncilReplyData{Id: "missing", ProposalId: "P1", Text: "why?"}},
	} {
		if err := ws.CouncilReplyCommand(ctx, tc.data); err == nil {
			t.Errorf("reply with %s should be refused", tc.name)
		}
	}
	if got, _ := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); len(got.Replies) != before || got.State != council.StateDone {
		t.Fatalf("a refused reply changed the council: %d replies (was %d), state %s", len(got.Replies), before, got.State)
	}

	// a reply to a proposal: the council answers it in a follow-up and returns to done
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P1", Text: "why does it break?"}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	after := waitCouncil(t, done.Id)
	if after.State != council.StateDone {
		t.Fatalf("after the follow-up the council is %s (%s), want done", after.State, after.Error)
	}
	mine := findCouncilReply(after, func(r council.CouncilReply) bool { return r.Author == council.YouId })
	if mine == nil || mine.ProposalId != "P1" || !mine.Answered || len(mine.To) == 0 {
		t.Fatalf("the person's reply = %+v, want one on P1 that was answered by someone", mine)
	}
	if findCouncilReply(after, func(r council.CouncilReply) bool { return r.ParentId == mine.Id && r.Author != council.YouId }) == nil {
		t.Errorf("nobody answered the reply %s: %+v", mine.Id, after.Replies)
	}
	if len(fake.calls("ans")) == 0 {
		t.Error("the follow-up made no answer call")
	}

	// a reply to a reply takes its parent's proposal; a parent on another proposal is refused
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, ParentId: mine.Id, Text: "and then?"}); err != nil {
		t.Errorf("reply to a reply: %v", err)
	}
	waitCouncil(t, done.Id)
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P2", ParentId: mine.Id, Text: "wrong thread"}); err == nil {
		t.Error("a parent that belongs to another proposal should be refused")
	}
}

// TestCouncilReplyCommandCarriesToolsAuto: the composer's Auto switch (toolsauto) reaches the runner's ReplyWith with
// ToolsAuto set, Tools holding its guess; a reply sent without it reaches it with ToolsAuto off. The runner stores
// ToolsAuto nowhere until the router reads it, so the test reads what the command hands ReplyWith through its seam.
func TestCouncilReplyCommandCarriesToolsAuto(t *testing.T) {
	var (
		got []council.ReplyIn
		ids []string
	)
	prev := councilReplyWith
	councilReplyWith = func(r *council.Runner, id string, in council.ReplyIn) (*council.Council, error) {
		ids = append(ids, id)
		got = append(got, in)
		return nil, nil
	}
	t.Cleanup(func() { councilReplyWith = prev })
	ws := &WshServer{}
	ctx := context.Background()

	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{
		Id: "c1", ProposalId: "P1", ParentId: "r2", Text: "what about Mac?", Tools: true, ToolsAuto: true,
	}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: "c2", Text: "and Linux?", Tools: true}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("ReplyWith ran %d times, want 2", len(got))
	}
	if want := (council.ReplyIn{ProposalId: "P1", ParentId: "r2", Text: "what about Mac?", Tools: true, ToolsAuto: true}); ids[0] != "c1" || !reflect.DeepEqual(got[0], want) {
		t.Errorf("auto reply reached ReplyWith(%q, %+v), want c1 and %+v", ids[0], got[0], want)
	}
	if want := (council.ReplyIn{Text: "and Linux?", Tools: true}); ids[1] != "c2" || !reflect.DeepEqual(got[1], want) {
		t.Errorf("plain reply reached ReplyWith(%q, %+v), want c2 and %+v", ids[1], got[1], want)
	}
}

// TestCouncilAskTooCommandReturnsRefusal: Ask <seat> too on a reply the router never took up (no Routed) is refused with
// an error and changes nothing. A reply on a proposal is never routed, so the same input is refused whatever the router
// does to a whole-council message.
func TestCouncilAskTooCommandReturnsRefusal(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)

	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, ProposalId: "P1", Text: "why does it break?"}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	after := waitCouncil(t, done.Id)
	mine := findCouncilReply(after, func(r council.CouncilReply) bool { return r.Author == council.YouId })
	if mine == nil || mine.Routed != nil {
		t.Fatalf("the person's reply = %+v, want one with no Routed", mine)
	}
	var experts []string
	for _, e := range after.Experts {
		if !e.Coordinator {
			experts = append(experts, e.Id)
		}
	}
	if len(experts) < 2 {
		t.Fatalf("panel of %v is too small to ask a seat too", experts)
	}

	err := ws.CouncilAskTooCommand(ctx, wshrpc.CommandCouncilAskTooData{Id: done.Id, ReplyId: mine.Id, ExpertId: experts[1]})
	if err == nil {
		t.Fatal("Ask seat too on a reply the router never took up should be refused")
	}
	if got, _ := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); got == nil || len(got.Replies) != len(after.Replies) || got.State != council.StateDone {
		t.Errorf("a refused Ask seat too changed the council: %+v", got)
	}
}

// deliveryLog keeps what the delivery seam is handed, safe to read while a council's run writes it.
type deliveryLog struct {
	mu  sync.Mutex
	got []agentsDelivery
}

// logDeliveries replaces the delivery seam scriptAgents installed (its cleanup puts the real one back).
func logDeliveries() *deliveryLog {
	l := &deliveryLog{}
	deliverAgentMessage = func(blockId, text string) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.got = append(l.got, agentsDelivery{blockId, text})
	}
	return l
}

// to is what was delivered to a block.
func (l *deliveryLog) to(blockId string) []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	var out []string
	for _, d := range l.got {
		if d.blockId == blockId {
			out = append(out, d.text)
		}
	}
	return out
}

// waitDelivery returns what was delivered to the block once something was.
func (l *deliveryLog) waitDelivery(t *testing.T, blockId string) []string {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		if got := l.to(blockId); len(got) > 0 {
			return got
		}
		if time.Now().After(deadline) {
			t.Fatalf("nothing was delivered to block %s", blockId)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func seatsByAgent(c *council.Council, tab string) []council.CouncilExpert {
	var out []council.CouncilExpert
	for _, e := range c.Experts {
		if e.Agent == tab {
			out = append(out, e)
		}
	}
	return out
}

// TestCouncilReplySeatsAChat: a reply that names a live claude tab seats it in front of the coordinator, makes it a target
// of the message, and posts the message to its session.
func TestCouncilReplySeatsAChat(t *testing.T) {
	scriptAgents(t, threeAgents()) // before the rig: its cleanup stops the council while the roster is still scripted
	log := logDeliveries()
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)
	if council.HasAgents(done) {
		t.Fatalf("the council began with a chat: %+v", done.Experts)
	}

	const text = "What do you make of the idle sleep?"
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, Text: text, Agents: []string{"bbbb2"}}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	// the chat's turn is sent to its session; it has no transcript here, so the round waits for an answer until the stop
	sent := log.waitDelivery(t, agentsBlockB)
	if !strings.Contains(sent[0], text) {
		t.Errorf("what the chat was sent = %q, want the message in it", sent[0])
	}
	if other := log.to(agentsBlockA); len(other) != 0 {
		t.Errorf("a chat that was not named was sent %q", other)
	}

	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id})
	if err != nil {
		t.Fatalf("CouncilGetCommand: %v", err)
	}
	n := len(done.Experts)
	if len(got.Experts) != n+1 || !got.Experts[n].Coordinator || got.Experts[n-1].Agent != agentsTabB {
		t.Fatalf("seats = %v, want the chat in front of the coordinator, which stays last", got.Experts)
	}
	if seat := got.Experts[n-1]; seat.Id != "agent-"+agentsTabB || seat.Name != "design" || seat.Harness != "claude" {
		t.Errorf("the new seat = %+v, want the design tab's, as a start seats it", seat)
	}
	if got.DraftMode != council.DraftModeFree || council.HoldsDrafts(got) {
		t.Errorf("draft mode = %q (holds %v), want a council that began free to stay free", got.DraftMode, council.HoldsDrafts(got))
	}
	mine := findCouncilReply(got, func(r council.CouncilReply) bool { return r.Author == council.YouId && r.Text == text })
	if mine == nil || len(mine.To) != n || mine.To[n-1] != "agent-"+agentsTabB {
		t.Fatalf("the person's reply = %+v, want it addressed to the panel and the new chat", mine)
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); err != nil {
		t.Fatalf("stop: %v", err)
	}
	waitCouncil(t, done.Id)
}

// TestCouncilReplyRefusesAnUnknownChat: a tab that is gone, ambiguous or not a chat a council can seat fails the command
// with the live tabs listed, and the council is as it was: no reply, no seat, no call.
func TestCouncilReplyRefusesAnUnknownChat(t *testing.T) {
	scriptAgents(t, threeAgents())
	log := logDeliveries()
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)
	calls := fake.total()

	for _, tc := range []struct {
		name   string
		agents []string
		want   string
	}{
		{"an unknown tab", []string{"zzzz"}, `"zzzz"`},
		{"a prefix of several tabs", []string{"bbbb"}, "matches several"},
		{"a good tab and a bad one", []string{agentsTabB, "zzzz"}, `"zzzz"`},
		{"a blank id", []string{" "}, "a tab id is required"},
	} {
		err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, Text: "Join us?", Agents: tc.agents})
		if err == nil || !strings.Contains(err.Error(), tc.want) || !strings.Contains(err.Error(), "live claude and pi tabs") || !strings.Contains(err.Error(), "aaaa1111") {
			t.Errorf("%s: CouncilReplyCommand = %v, want an error that says %q and lists the live tabs", tc.name, err, tc.want)
		}
	}
	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id})
	if err != nil {
		t.Fatalf("CouncilGetCommand: %v", err)
	}
	if got.State != council.StateDone || len(got.Replies) != len(done.Replies) || !reflect.DeepEqual(got.Experts, done.Experts) {
		t.Errorf("the refused replies changed the council: %s with %d replies and %d seats, was %d and %d", got.State, len(got.Replies), len(got.Experts), len(done.Replies), len(done.Experts))
	}
	if fake.total() != calls || len(log.to(agentsBlockB)) != 0 {
		t.Errorf("a refused reply started a round: %d new calls, %d deliveries to the chat", fake.total()-calls, len(log.to(agentsBlockB)))
	}
}

// TestCouncilReplySeatsARepeatedIdOnce: a tab named twice (by id, by prefix, or both) sits once, and so does one that
// already sits when a later reply names it again.
func TestCouncilReplySeatsARepeatedIdOnce(t *testing.T) {
	scriptAgents(t, threeAgents())
	log := logDeliveries()
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)

	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, Text: "Join us?", Agents: []string{agentsTabB, "bbbb2", agentsTabB}}); err != nil {
		t.Fatalf("CouncilReplyCommand: %v", err)
	}
	log.waitDelivery(t, agentsBlockB)
	got, _ := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id})
	if seats := seatsByAgent(got, agentsTabB); len(seats) != 1 || len(got.Experts) != len(done.Experts)+1 {
		t.Fatalf("seats of the tab named three times = %v of %d, want one new seat", seats, len(got.Experts))
	}

	// the chat is working its turn, so the council still runs: a second reply names it again, and a new one beside it
	if err := ws.CouncilReplyCommand(ctx, wshrpc.CommandCouncilReplyData{Id: done.Id, Text: "And you two?", Agents: []string{"bbbb2", agentsTabC}}); err != nil {
		t.Fatalf("second CouncilReplyCommand: %v", err)
	}
	got, _ = ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id})
	if b, c := seatsByAgent(got, agentsTabB), seatsByAgent(got, agentsTabC); len(b) != 1 || len(c) != 1 || len(got.Experts) != len(done.Experts)+2 {
		t.Errorf("after the second reply: %d seats of the first chat, %d of the second, %d in all, want one each and %d", len(b), len(c), len(got.Experts), len(done.Experts)+2)
	}
	last := got.Experts[len(got.Experts)-1]
	if !last.Coordinator {
		t.Errorf("the last seat = %+v, want the coordinator", last)
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); err != nil {
		t.Fatalf("stop: %v", err)
	}
	waitCouncil(t, done.Id)
}

func TestCouncilRetryOfAFailedExpert(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	fake.setFailure("ux/r1", errors.New("claude exited 1: overloaded"))

	started, err := ws.CouncilStartCommand(ctx, councilStartData(t))
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	ended := waitCouncil(t, started.Id)
	if f, ok := ended.Failed["ux"]; !ok || f.Round != 1 || !strings.Contains(f.Error, "overloaded") {
		t.Fatalf("failed = %+v, want ux failed in round 1 with the error", ended.Failed)
	}
	if len(ended.Proposals) != 3 {
		t.Fatalf("proposals = %d, want the 3 experts that worked", len(ended.Proposals))
	}

	if err := ws.CouncilRetryCommand(ctx, wshrpc.CommandCouncilRetryData{Id: started.Id, ExpertId: "skeptic"}); err == nil || !strings.Contains(err.Error(), "no failed call") {
		t.Errorf("retry of an expert with no failure = %v, want a 'no failed call' error", err)
	}
	if err := ws.CouncilRetryCommand(ctx, wshrpc.CommandCouncilRetryData{Id: "missing", ExpertId: "ux"}); err == nil {
		t.Error("retry on a council that does not exist should fail")
	}

	if err := ws.CouncilRetryCommand(ctx, wshrpc.CommandCouncilRetryData{Id: started.Id, ExpertId: "ux", Model: "not a model"}); err == nil {
		t.Error("a retry on a name that is not a model should be refused")
	}

	fake.setFailure("ux/r1", nil)
	if err := ws.CouncilRetryCommand(ctx, wshrpc.CommandCouncilRetryData{Id: started.Id, ExpertId: "ux", Model: "fable"}); err != nil {
		t.Fatalf("CouncilRetryCommand: %v", err)
	}
	retried := waitCouncil(t, started.Id)
	if _, still := retried.Failed["ux"]; still || len(retried.Proposals) != 4 || retried.State != ended.State {
		t.Errorf("after the retry: failed %+v, %d proposals, state %s (was %s), want the failure cleared and ux's proposal in",
			retried.Failed, len(retried.Proposals), retried.State, ended.State)
	}
	r1 := fake.calls("r1")
	if last := r1[len(r1)-1]; last.Expert.Id != "ux" || last.Expert.Model != "fable" {
		t.Errorf("the retry ran %s on %q, want ux on fable", last.Expert.Id, last.Expert.Model)
	}
	if len(retried.Retries) != 1 || retried.Retries[0].Model != "fable" {
		t.Errorf("retries = %+v, want the retry on fable kept", retried.Retries)
	}
}

func TestCouncilSummarizeRerunsTheSynthesis(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	done := startDoneCouncil(t, ws)

	if err := ws.CouncilSummarizeCommand(ctx, wshrpc.CommandCouncilIdData{Id: done.Id}); err != nil {
		t.Fatalf("CouncilSummarizeCommand: %v", err)
	}
	again := waitCouncil(t, done.Id)
	if again.State != council.StateDone || again.Summary == nil {
		t.Errorf("after Summarize the council is %s with summary %v, want done", again.State, again.Summary)
	}
	if got := len(fake.calls("r3")); got != 2 {
		t.Errorf("synthesis calls = %d, want 2 (the run's, and Summarize's)", got)
	}
	if err := ws.CouncilSummarizeCommand(ctx, wshrpc.CommandCouncilIdData{Id: "missing"}); err == nil {
		t.Error("summarizing a council that does not exist should fail")
	}
}

func TestCouncilStopEndsARunningCouncil(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	entered := fake.hold("ux/r1")

	started, err := ws.CouncilStartCommand(ctx, councilStartData(t))
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the held call never started")
	}

	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: started.Id}); err != nil {
		t.Fatalf("CouncilStopCommand: %v", err)
	}
	// Stop returns once the run saved the council stopped, so no wait is needed to read it
	got, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: started.Id})
	if err != nil || got.State != council.StateStopped {
		t.Fatalf("after Stop the council is %+v, %v, want stopped", got, err)
	}
	if len(fake.calls("r2")) != 0 {
		t.Error("round 2 ran after the stop")
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: started.Id}); err != nil {
		t.Errorf("stopping a stopped council = %v, want no error", err)
	}
	if err := ws.CouncilStopCommand(ctx, wshrpc.CommandCouncilIdData{Id: "missing"}); err == nil {
		t.Error("stopping a council that does not exist should fail")
	}
}

func TestCouncilSuggestReadsTheProjectOnce(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ws := &WshServer{}
	ctx := context.Background()
	project := t.TempDir()

	got, err := ws.CouncilSuggestCommand(ctx, wshrpc.CommandCouncilSuggestData{Project: project, Feature: "Idle sleep for services"})
	if err != nil {
		t.Fatalf("CouncilSuggestCommand: %v", err)
	}
	if !reflect.DeepEqual(got.Files, []string{"pkg/a.go"}) || got.Group != "ui-feature" || got.Roles == nil || len(got.Roles) != 0 {
		t.Errorf("suggestion = %+v, want pkg/a.go once, no roles and the ui-feature group", got)
	}
	reqs := fake.calls("suggest")
	if len(reqs) != 1 || !reqs[0].Tools || reqs[0].Cwd != project {
		t.Errorf("suggest calls = %+v, want one with tools in the project", reqs)
	}
	if _, err := ws.CouncilSuggestCommand(ctx, wshrpc.CommandCouncilSuggestData{Project: project}); err == nil {
		t.Error("a suggestion without a feature should fail")
	}
}

func TestStartCouncilRunnerMarksCouncilsLeftRunningAsStopped(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	ws := &WshServer{}
	ctx := context.Background()
	project := t.TempDir()
	saveCouncil(t, &council.Council{Id: "left", Project: project, Feature: "Idle sleep", State: council.StateRunning, Round: 2})
	saveCouncil(t, &council.Council{Id: "fine", Project: project, Feature: "Dark mode", State: council.StateDone, Round: 3})

	StartCouncilRunner()

	left, err := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "left"})
	if err != nil || left.State != council.StateStopped || !strings.Contains(left.Error, "round 2") {
		t.Errorf("the council left running = %+v, %v, want stopped with an error naming round 2", left, err)
	}
	if fine, _ := ws.CouncilGetCommand(ctx, wshrpc.CommandCouncilIdData{Id: "fine"}); fine.State != council.StateDone {
		t.Errorf("a finished council is %s after startup, want done", fine.State)
	}
	// marking it stopped publishes once, and saving its report (which records DocPath) publishes again
	got := events.all()
	want := wshrpc.CouncilChangedData{Id: "left", Project: project}
	if len(got) == 0 {
		t.Errorf("no events, want the council that was marked stopped")
	}
	for _, ev := range got {
		if ev != want {
			t.Errorf("events = %+v, want only the council that was marked stopped", got)
			break
		}
	}
}

// ---- the benchmark ----

// writeBenchCases writes cases.json under dataDir with one usable case per id (a project folder, a key file with two
// key lines), and one case named "gamma" whose project folder is gone, which the plan skips.
func writeBenchCases(t *testing.T, dataDir string, withGone bool, ids ...string) {
	t.Helper()
	benchDir := filepath.Join(dataDir, bench.BenchDir)
	if err := os.MkdirAll(benchDir, 0o755); err != nil {
		t.Fatal(err)
	}
	var cases []map[string]string
	for _, id := range ids {
		key := filepath.Join(benchDir, id+"-key.md")
		if err := os.WriteFile(key, []byte("K1: The retry loop never backs off.\nK2: The cache is never cleared.\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		cases = append(cases, map[string]string{
			"id": id, "mode": council.ModeReview, "project": t.TempDir(), "group": "ui-feature", "solo_group": "ui-feature",
			"feature": "Idle sleep for " + id, "question": "What breaks?", "files": "a.go", "key": key,
		})
	}
	if withGone {
		cases = append(cases, map[string]string{
			"id": "gamma", "mode": council.ModeReview, "project": filepath.Join(dataDir, "gone"), "group": "ui-feature",
			"solo_group": "ui-feature", "feature": "Gone", "key": filepath.Join(benchDir, ids[0]+"-key.md"),
		})
	}
	data, err := json.Marshal(cases)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(benchDir, bench.CasesFile), data, 0o644); err != nil {
		t.Fatal(err)
	}
}

// useCouncilBench points the data dir at a temp dir and the bench's wiring at wire (nil: any call of it fails the
// test). At the end a bench still running is stopped and waited for, so nothing writes when the temp dirs go.
func useCouncilBench(t *testing.T, wire func() bench.Funcs) string {
	t.Helper()
	dataDir := t.TempDir()
	prevDir, prevWire := wavebase.DataHome_VarCache, councilBenchWire
	wavebase.DataHome_VarCache = dataDir
	if wire == nil {
		wire = func() bench.Funcs {
			return bench.Funcs{
				Start: func(context.Context, *council.Council) (*council.Council, error) {
					t.Error("the bench started a council")
					return nil, errors.New("not wired")
				},
				Wait: func(context.Context, string) (*council.Council, error) {
					t.Error("the bench waited")
					return nil, errors.New("not wired")
				},
				Judge: func(context.Context, bench.Case, *council.Council) (bench.Verdict, error) {
					t.Error("the bench judged")
					return bench.Verdict{}, errors.New("not wired")
				},
				Remind: func(context.Context) error { t.Error("the bench reminded"); return errors.New("not wired") },
				Team: func(context.Context, bench.Case) (bench.TeamOutcome, error) {
					t.Error("the bench ran a team")
					return bench.TeamOutcome{}, errors.New("not wired")
				},
			}
		}
	}
	councilBenchWire = wire
	t.Cleanup(func() {
		(&WshServer{}).CouncilBenchStopCommand(context.Background())
		councilBenchWire, wavebase.DataHome_VarCache = prevWire, prevDir
	})
	return dataDir
}

// waitBenchIdle waits until no bench runs in this wavesrv.
func waitBenchIdle(t *testing.T) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for {
		councilBenchMu.Lock()
		idle := councilBenchCur == nil
		councilBenchMu.Unlock()
		if idle {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the bench never ended")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// benchFake is the bench's wiring with no council behind it: start numbers the councils it is given, wait ends them done,
// team ends done with a report, the judge finds K1, and the hooks let a test hold the bench at its first council.
type benchFake struct {
	mu      sync.Mutex
	started []*council.Council
	teamed  []string // the case ids team was given
	reminds int

	entered chan struct{} // receives once for each council start is given
	release chan struct{} // start waits for it to close; nil does not wait
}

func newBenchFake() *benchFake { return &benchFake{entered: make(chan struct{}, 16)} }

func (f *benchFake) wiring() bench.Funcs {
	return bench.Funcs{
		Start: func(ctx context.Context, c *council.Council) (*council.Council, error) {
			f.mu.Lock()
			f.started = append(f.started, c)
			id := fmt.Sprintf("fake%d", len(f.started))
			f.mu.Unlock()
			f.entered <- struct{}{}
			if f.release != nil {
				select {
				case <-f.release:
				case <-ctx.Done():
					return nil, ctx.Err()
				}
			}
			return &council.Council{Id: id, State: council.StateRunning, Bench: true}, nil
		},
		Wait: func(ctx context.Context, id string) (*council.Council, error) {
			return &council.Council{Id: id, State: council.StateDone, Harness: "test.1", Tokens: 100}, nil
		},
		Judge: func(context.Context, bench.Case, *council.Council) (bench.Verdict, error) {
			return bench.Verdict{Matches: map[string]int{"K1": 1}, Tokens: 10}, nil
		},
		Remind: func(context.Context) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.reminds++
			return nil
		},
		Team: func(ctx context.Context, c bench.Case) (bench.TeamOutcome, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.teamed = append(f.teamed, c.Id)
			return bench.TeamOutcome{Session: "lead-" + c.Id, State: bench.TeamDone, Summary: &council.CouncilSummary{Answer: "team"}, Tokens: 200}, nil
		},
	}
}

func (f *benchFake) startCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.started)
}

func TestCouncilBenchDryRunStartsNothing(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil) // any call of the wiring fails the test
	writeBenchCases(t, dataDir, true, "alpha")
	ws := &WshServer{}
	ctx := context.Background()

	got, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true})
	if err != nil {
		t.Fatalf("CouncilBenchCommand dry run: %v", err)
	}
	wantItems := []bench.CouncilBenchPlanItem{{Case: "alpha", Variant: bench.VariantCouncil, Run: 1}, {Case: "alpha", Variant: bench.VariantTeam, Run: 1}}
	if !reflect.DeepEqual(got.Items, wantItems) {
		t.Errorf("items = %+v, want %+v", got.Items, wantItems)
	}
	if got.Estimate != 8_800_000+4_500_000 {
		t.Errorf("estimate = %d, want Phase 0b's council and team means summed (13300000)", got.Estimate)
	}
	if len(got.Skipped) != 1 || !strings.Contains(got.Skipped[0], "gamma") {
		t.Errorf("skipped = %v, want the one case whose project folder is gone, named", got.Skipped)
	}

	// --runs multiplies the plan, a variant narrows it
	got, err = ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true, Variants: []string{bench.VariantCouncil}, Runs: 3})
	if err != nil || len(got.Items) != 3 || got.Estimate != 3*8_800_000 {
		t.Errorf("3 runs of the council variant = %+v, %v, want 3 items at 26.4M", got, err)
	}

	// a case named with --case that was skipped is unknown, and the error says why it was left out
	if _, err = ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true, Cases: []string{"gamma"}}); err == nil ||
		!strings.Contains(err.Error(), `unknown case "gamma"`) || !strings.Contains(err.Error(), "skipped case gamma") {
		t.Errorf("--case gamma = %v, want an unknown-case error with the skipped case beside it", err)
	}
	if _, err = ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true, Variants: []string{"v1"}}); err == nil {
		t.Error("an unknown variant should be refused")
	}

	// nothing started: no council saved, no line in the results file, nothing running
	if list, _ := council.List(""); len(list) != 0 {
		t.Errorf("a dry run saved %d councils", len(list))
	}
	if _, err := os.Stat(bench.ResultsPath(dataDir)); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a dry run left a results file (%v)", err)
	}
	if stopped, _ := ws.CouncilBenchStopCommand(ctx); stopped.Stopped {
		t.Error("a dry run started a bench")
	}
}

func TestCouncilBenchRefusesWithoutCases(t *testing.T) {
	useCouncilStore(t)
	useCouncilBench(t, nil)
	ws := &WshServer{}
	for _, dry := range []bool{true, false} {
		if got, err := ws.CouncilBenchCommand(context.Background(), wshrpc.CommandCouncilBenchData{DryRun: dry}); err == nil || !strings.Contains(err.Error(), "no benchmark cases") {
			t.Errorf("a bench (dry run %v) with no cases.json = %+v, %v, want an error naming the missing cases", dry, got, err)
		}
	}
	waitBenchIdle(t)
}

func TestCouncilBenchOneAtATime(t *testing.T) {
	useCouncilStore(t)
	fake := newBenchFake()
	fake.release = make(chan struct{})
	dataDir := useCouncilBench(t, fake.wiring)
	writeBenchCases(t, dataDir, false, "alpha")
	ws := &WshServer{}
	ctx := context.Background()

	first, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{})
	if err != nil {
		t.Fatalf("first bench: %v", err)
	}
	if len(first.Items) != 2 {
		t.Errorf("the plan the start returned = %+v, want 2 items", first.Items)
	}
	select {
	case <-fake.entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the bench never started its first council")
	}

	// a second bench is refused and starts nothing; a dry run still answers
	if _, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{}); err == nil || !strings.Contains(err.Error(), "a bench is already running") {
		t.Errorf("second bench = %v, want 'a bench is already running'", err)
	}
	if dry, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true}); err != nil || len(dry.Items) != 2 {
		t.Errorf("dry run while a bench runs = %+v, %v, want the plan", dry, err)
	}
	if got := fake.startCount(); got != 1 {
		t.Errorf("councils started = %d, want only the first bench's one in flight", got)
	}

	// the first bench goes on to the end: both councils scored, the reminder added (a full bench), and the slot is free
	close(fake.release)
	waitBenchIdle(t)
	runs, _, err := bench.LoadResults(dataDir)
	if err != nil || len(runs) != 2 {
		t.Fatalf("results = %+v, %v, want one line per council", runs, err)
	}
	for _, r := range runs {
		// a council row carries the harness version its council was saved with; a team has no council to save one
		wantHarness := "test.1"
		if r.Variant == bench.VariantTeam {
			wantHarness = council.HarnessVersion
		}
		if r.State != "done" || r.Case != "alpha" || r.Recall != 1 || r.Keys != 2 || r.Harness != wantHarness || r.JudgeTokens != 10 {
			t.Errorf("result line = %+v, want a done alpha run with recall 1 of 2 under %s and the judge's 10 tokens", r, wantHarness)
		}
	}
	if len(runs) == 2 && (runs[0].Variant != bench.VariantCouncil || runs[1].Variant != bench.VariantTeam || runs[1].Council != "lead-alpha" || runs[1].Tokens != 200) {
		t.Errorf("result lines = %+v, want the council's, then the team's with its lead's session and tokens", runs)
	}
	fake.mu.Lock()
	reminds := fake.reminds
	fake.mu.Unlock()
	if reminds != 1 {
		t.Errorf("reminders = %d, want 1 after a full bench", reminds)
	}
	if stopped, _ := ws.CouncilBenchStopCommand(ctx); stopped.Stopped {
		t.Error("a bench is still running after it finished")
	}
	if _, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{DryRun: true}); err != nil {
		t.Errorf("dry run after the bench: %v", err)
	}
}

func TestCouncilBenchOfOneCaseAddsNoReminder(t *testing.T) {
	useCouncilStore(t)
	fake := newBenchFake()
	dataDir := useCouncilBench(t, fake.wiring)
	writeBenchCases(t, dataDir, false, "alpha", "beta")
	ws := &WshServer{}

	if _, err := ws.CouncilBenchCommand(context.Background(), wshrpc.CommandCouncilBenchData{Cases: []string{"beta"}, Variants: []string{bench.VariantSolo}}); err != nil {
		t.Fatalf("bench of one case: %v", err)
	}
	waitBenchIdle(t)
	runs, _, _ := bench.LoadResults(dataDir)
	if len(runs) != 1 || runs[0].Case != "beta" || runs[0].Variant != bench.VariantSolo {
		t.Errorf("results = %+v, want one solo run of beta", runs)
	}
	if fake.reminds != 0 {
		t.Errorf("reminders = %d, want none: only a full bench is a measurement worth a monthly reminder", fake.reminds)
	}
}

func TestCouncilBenchStop(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	project := t.TempDir()
	entered := make(chan struct{}, 1)
	councilBenchWire = func() bench.Funcs {
		return bench.Funcs{
			// the council in flight is really saved, as the runner would have: Stop must end it, not just the bench
			Start: func(ctx context.Context, c *council.Council) (*council.Council, error) {
				saved := &council.Council{Id: "inflight", Project: project, Feature: c.Feature, State: council.StateRunning, Round: 1, Bench: true}
				return saved, council.Save(saved)
			},
			Wait: func(ctx context.Context, id string) (*council.Council, error) {
				entered <- struct{}{}
				<-ctx.Done()
				return nil, ctx.Err()
			},
			Judge: func(context.Context, bench.Case, *council.Council) (bench.Verdict, error) {
				t.Error("the stopped council was judged")
				return bench.Verdict{}, nil
			},
			Remind: func(context.Context) error { t.Error("a stopped bench reminded"); return nil },
		}
	}
	writeBenchCases(t, dataDir, false, "alpha")
	ws := &WshServer{}
	ctx := context.Background()

	if stopped, err := ws.CouncilBenchStopCommand(ctx); err != nil || stopped.Stopped {
		t.Fatalf("stop with no bench = %+v, %v, want Stopped false", stopped, err)
	}
	if _, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{}); err != nil {
		t.Fatalf("bench: %v", err)
	}
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the bench never began waiting on its first council")
	}

	stopped, err := ws.CouncilBenchStopCommand(ctx)
	if err != nil || !stopped.Stopped {
		t.Fatalf("stop = %+v, %v, want Stopped true", stopped, err)
	}
	// Stop returns once the bench ended: the slot is free, the council in flight is stopped and left no document in the
	// project, and the interrupted item has no line in the results
	councilBenchMu.Lock()
	running := councilBenchCur != nil
	councilBenchMu.Unlock()
	if running {
		t.Error("the bench still holds its slot after Stop returned")
	}
	if got, err := council.Load("inflight"); err != nil || got.State != council.StateStopped {
		t.Errorf("the council in flight = %+v, %v, want stopped", got, err)
	}
	if entries, _ := os.ReadDir(project); len(entries) != 0 {
		t.Errorf("the project holds %d entries after a stopped bench council, want none (no document)", len(entries))
	}
	if runs, _, _ := bench.LoadResults(dataDir); len(runs) != 0 {
		t.Errorf("results = %+v, want no line for the interrupted council", runs)
	}
	if again, _ := ws.CouncilBenchStopCommand(ctx); again.Stopped {
		t.Error("a second stop found a bench to stop")
	}
}

// TestCouncilBenchWireHasEveryCall: the real wiring gives the bench its team and brainstorm runners beside the council
// calls, so a bare bench's team and brainstorm cells run instead of failing for want of one, and the tracking wrapper
// keeps them.
func TestCouncilBenchWireHasEveryCall(t *testing.T) {
	f := councilBenchWire()
	if f.Start == nil || f.Wait == nil || f.Judge == nil || f.Remind == nil || f.Team == nil || f.Brainstorm == nil {
		t.Errorf("wiring = %+v, want every call set, the team and brainstorm runners included", f)
	}
	tracked := (&councilBenchRun{}).tracking(f)
	if tracked.Team == nil || tracked.Brainstorm == nil || tracked.Judge == nil || tracked.Remind == nil {
		t.Errorf("tracked wiring = %+v, want the calls tracking does not wrap passed through", tracked)
	}
}

// TestCouncilBenchStopEndsATeamCell: a team cell has no council to stop, so Stop ends it by cancelling the run's context.
func TestCouncilBenchStopEndsATeamCell(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	entered := make(chan struct{}, 1)
	councilBenchWire = func() bench.Funcs {
		return bench.Funcs{
			Team: func(ctx context.Context, c bench.Case) (bench.TeamOutcome, error) {
				entered <- struct{}{}
				<-ctx.Done()
				return bench.TeamOutcome{}, ctx.Err()
			},
			Judge: func(context.Context, bench.Case, *council.Council) (bench.Verdict, error) {
				t.Error("the stopped team was judged")
				return bench.Verdict{}, nil
			},
			Remind: func(context.Context) error { t.Error("a stopped bench reminded"); return nil },
		}
	}
	writeBenchCases(t, dataDir, false, "alpha")
	ws := &WshServer{}
	ctx := context.Background()

	if _, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{Variants: []string{bench.VariantTeam}}); err != nil {
		t.Fatalf("bench: %v", err)
	}
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the bench never began its team cell")
	}

	stopped, err := ws.CouncilBenchStopCommand(ctx)
	if err != nil || !stopped.Stopped {
		t.Fatalf("stop = %+v, %v, want Stopped true", stopped, err)
	}
	councilBenchMu.Lock()
	running := councilBenchCur != nil
	councilBenchMu.Unlock()
	if running {
		t.Error("the bench still holds its slot after Stop returned")
	}
	if runs, _, _ := bench.LoadResults(dataDir); len(runs) != 0 {
		t.Errorf("results = %+v, want no line for the interrupted team cell", runs)
	}
}

// TestCouncilBenchRunsCouncilsThroughTheRunner wires the real start and wait to a runner with a fake caller: the panel
// is filled from the case's group, the council is a bench one (not listed, no document), and its row carries the harness
// version and the tokens it spent.
func TestCouncilBenchRunsCouncilsThroughTheRunner(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	dataDir := useCouncilBench(t, nil)
	reminds := 0
	councilBenchWire = func() bench.Funcs {
		return bench.Funcs{
			Start: benchStartCouncil,
			Wait:  benchWaitCouncil,
			Judge: func(context.Context, bench.Case, *council.Council) (bench.Verdict, error) {
				return bench.Verdict{Matches: map[string]int{"K1": 1}}, nil
			},
			Remind: func(context.Context) error { reminds++; return nil },
		}
	}
	writeBenchCases(t, dataDir, false, "alpha")
	ws := &WshServer{}
	ctx := context.Background()

	if _, err := ws.CouncilBenchCommand(ctx, wshrpc.CommandCouncilBenchData{Variants: []string{bench.VariantCouncil}}); err != nil {
		t.Fatalf("bench: %v", err)
	}
	waitBenchIdle(t)

	runs, _, err := bench.LoadResults(dataDir)
	if err != nil || len(runs) != 1 {
		t.Fatalf("results = %+v, %v, want one line", runs, err)
	}
	row := runs[0]
	if row.State != "done" || row.Recall != 1 || row.Keys != 2 || row.Harness != council.HarnessVersion || row.Tokens == 0 || row.Council == "" {
		t.Errorf("result line = %+v, want a done run under harness %s with the council's spend", row, council.HarnessVersion)
	}
	c, err := council.Load(row.Council)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Bench || c.State != council.StateDone || len(c.Experts) != 5 || !c.Experts[4].Coordinator || c.Group != "ui-feature" {
		t.Errorf("bench council = bench %v, %s, %d experts, group %q, want a done bench council on the 5-expert ui-feature panel", c.Bench, c.State, len(c.Experts), c.Group)
	}
	if c.PauseAfterRound1 {
		t.Error("a bench council must never pause: it would wait on a person who is not there")
	}
	if c.DocPath != "" {
		if _, err := os.Stat(c.DocPath); err == nil {
			t.Errorf("a bench council wrote its document at %s", c.DocPath)
		}
	}
	if entries, _ := os.ReadDir(c.Project); len(entries) != 0 {
		t.Errorf("the case's project holds %d entries after the bench, want none", len(entries))
	}
	if list, _ := ws.CouncilListCommand(ctx, wshrpc.CommandCouncilListData{}); len(list) != 0 {
		t.Errorf("the cockpit's list holds %v, want no bench council", councilIds(list))
	}
	if reminds != 1 {
		t.Errorf("reminders = %d, want 1: the bench named no case, so it ran them all", reminds)
	}
}

// TestStartCouncilRunnerStopsBenchCouncilsLeftQueued: the bench that queued a council ended with wavesrv, so the
// council must not start by itself at the next launch; the person's own council left queued behind it still does.
func TestStartCouncilRunnerStopsBenchCouncilsLeftQueued(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatalf("ExpertsFor: %v", err)
	}
	saveCouncil(t, &council.Council{
		Id: "bench1", Project: t.TempDir(), Feature: "Bench case", Experts: experts, State: council.StateQueued, QueuedAfter: "gone", Created: 1, Bench: true,
	})
	saveCouncil(t, &council.Council{
		Id: "mine", Project: t.TempDir(), Feature: "Left queued", Experts: experts, State: council.StateQueued, QueuedAfter: "gone", Created: 2,
	})

	StartCouncilRunner()

	if done := waitCouncil(t, "mine"); done.State != council.StateDone {
		t.Errorf("the person's council left queued ended %s (%s), want it started by StartCouncilRunner and done", done.State, done.Error)
	}
	if got, err := council.Load("bench1"); err != nil || got.State != council.StateStopped || got.Round != 0 {
		t.Errorf("the bench council left queued = %+v, %v, want it stopped and never run", got, err)
	}
	if got := len(fake.calls("r1")); got != 4 {
		t.Errorf("round 1 calls = %d, want only the person's council's 4", got)
	}
}

// TestBenchWaitStopsWhatNobodyReads covers the two councils the bench must not leave alone: one that paused for a
// person who is not there, and one still queued when the bench is cancelled (a queued council starts on a background
// context, so it would run later with nobody reading it).
func TestBenchWaitStopsWhatNobodyReads(t *testing.T) {
	fake := newCouncilFake()
	useCouncilRig(t, fake)
	ctx := context.Background()
	experts, err := council.ExpertsFor("ui-feature")
	if err != nil {
		t.Fatal(err)
	}
	newBench := func(pause bool) *council.Council {
		return &council.Council{Project: t.TempDir(), Feature: "Idle sleep", Experts: experts, Bench: true, PauseAfterRound1: pause}
	}

	paused, err := councilRunner.Start(ctx, newBench(true))
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	got, err := benchWaitCouncil(ctx, paused.Id)
	if err != nil || got.State != council.StateStopped {
		t.Fatalf("a bench council paused after round 1 = %+v, %v, want it stopped", got, err)
	}

	held := fake.hold("ux/r1")
	running, err := councilRunner.Start(ctx, newBench(false))
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	<-held
	queued, err := councilRunner.Start(ctx, newBench(false))
	if err != nil || queued.State != council.StateQueued {
		t.Fatalf("second start = %+v, %v, want it queued behind %s", queued, err, running.Id)
	}
	waitCtx, cancel := context.WithCancel(ctx)
	done := make(chan error, 1)
	go func() {
		_, err := benchWaitCouncil(waitCtx, queued.Id)
		done <- err
	}()
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("wait after the bench was cancelled = %v, want the cancellation", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("wait never returned after its context ended")
	}
	if got, _ := council.Load(queued.Id); got.State != council.StateStopped || got.Round != 0 {
		t.Errorf("the queued bench council = %s at round %d, want it stopped and never run", got.State, got.Round)
	}
}

func TestCouncilBenchResultsGroupsByHarness(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	ws := &WshServer{}
	ctx := context.Background()

	empty, err := ws.CouncilBenchResultsCommand(ctx)
	if err != nil || empty.Runs == nil || empty.Results == nil || empty.Ratings == nil || len(empty.Runs)+len(empty.Results)+len(empty.Ratings) != 0 {
		t.Fatalf("results with no file = %+v, %v, want empty lists the frontend can map over", empty, err)
	}
	if empty.Harness != council.HarnessVersion {
		t.Errorf("results with no file: harness = %q, want this wavesrv's %q", empty.Harness, council.HarnessVersion)
	}

	lines := []bench.CouncilBenchResult{
		{Date: "2026-10-22T10:00:00Z", Harness: "2026-10-22.1", Case: "alpha", Variant: bench.VariantSolo, Run: 1, State: "done", Recall: 1, Keys: 2, Tokens: 500_000,
			Matches: map[string]int{"K2": 1}},
		{Date: "2026-10-23T10:00:00Z", Harness: "2026-10-23.1", Case: "alpha", Variant: bench.VariantSolo, Run: 1, State: "done", Recall: 2, Keys: 2, Tokens: 500_000,
			Matches: map[string]int{"K1": 2, "K2": 1}, KeptMatches: map[string]int{"K3": 1}},
		{Date: "2026-10-23T11:00:00Z", Harness: "2026-10-23.1", Case: "alpha", Variant: bench.VariantCouncil, Run: 1, State: "stopped", Tokens: 200_000},
	}
	for _, r := range lines {
		if err := bench.AppendResult(dataDir, r); err != nil {
			t.Fatal(err)
		}
	}
	// a council rated twice counts once, by its later rating
	for _, r := range []bench.CouncilBenchRating{
		{RatedAt: "2026-10-22T10:00:00Z", Harness: "2026-10-23.1", Mode: council.ModeReview, Council: "c1", Rating: bench.RatingNot},
		{RatedAt: "2026-10-22T11:00:00Z", Harness: "2026-10-23.1", Mode: council.ModeReview, Council: "c1", Rating: bench.RatingUseful},
	} {
		if err := bench.AppendRating(dataDir, r); err != nil {
			t.Fatal(err)
		}
	}

	got, err := ws.CouncilBenchResultsCommand(ctx)
	if err != nil {
		t.Fatalf("CouncilBenchResultsCommand: %v", err)
	}
	type key struct{ harness, variant string }
	var order []key
	for _, row := range got.Runs {
		order = append(order, key{row.Harness, row.Variant})
	}
	if want := []key{{"2026-10-23.1", bench.VariantSolo}, {"2026-10-23.1", bench.VariantCouncil}, {"2026-10-22.1", bench.VariantSolo}}; !reflect.DeepEqual(order, want) {
		t.Errorf("rows = %v, want one per harness × variant, the newest harness first", order)
	}
	if stoppedRow := got.Runs[1]; stoppedRow.Runs != 1 || stoppedRow.Scored != 0 || stoppedRow.Tokens != 200_000 {
		t.Errorf("the stopped council's row = %+v, want it counted in runs and tokens but not scored", stoppedRow)
	}
	// every run line comes back as it was written, matches included, in file order
	for i := range lines {
		lines[i].Kind = bench.KindRun
	}
	if !reflect.DeepEqual(got.Results, lines) {
		t.Errorf("results\n got %+v\nwant %+v", got.Results, lines)
	}
	if want := []bench.CouncilBenchRatingRow{{Harness: "2026-10-23.1", Mode: council.ModeReview, Useful: 1}}; !reflect.DeepEqual(got.Ratings, want) {
		t.Errorf("ratings = %+v, want %+v", got.Ratings, want)
	}
	if got.Verdict != nil {
		t.Errorf("verdict = %+v, want none: no case in this results file is built for the team pass", got.Verdict)
	}
	// the answering wavesrv's own version, not any line's: the driver reads it to know which harness a run it starts is
	if got.Harness != council.HarnessVersion {
		t.Errorf("harness = %q, want this wavesrv's %q (the lines carry other versions)", got.Harness, council.HarnessVersion)
	}
}

// A line written before a run line carried its case's mode takes it from cases.json, retired cases included; a line whose
// case is gone, or any line when cases.json cannot be read, groups under no mode. Every line still comes back as written.
func TestCouncilBenchRejudgeCommand(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	writeBenchCases(t, dataDir, false, "alpha")
	report := &council.Council{Id: "c-old", Project: t.TempDir(), Feature: "Idle sleep", State: council.StateDone, Bench: true,
		Summary: &council.CouncilSummary{Directions: []council.CouncilDirection{{Rank: 1, Title: "One"}}}}
	if err := council.Save(report); err != nil {
		t.Fatal(err)
	}
	lines := []bench.CouncilBenchResult{
		// cut at 5: waits to be judged again
		{Harness: "h", Case: "alpha", Variant: bench.VariantCouncil, Run: 1, Council: "c-old", State: "done", Recall: 0, Keys: 2, JudgeTokens: 30_000},
		// already judged whole, a team with no saved report, a failed run, and a case no longer in cases.json: none waits
		{Harness: "h", Case: "alpha", Variant: bench.VariantCouncil, Run: 2, Council: "c-new", State: "done", Recall: 1, Recall5: 1, Judged: 6, Keys: 2},
		{Harness: "h", Case: "alpha", Variant: bench.VariantTeam, Run: 1, Council: "lead-1", State: "done", Recall: 1, Keys: 2},
		{Harness: "h", Case: "alpha", Variant: bench.VariantCouncil, Run: 3, Council: "c-failed", State: "failed"},
		{Harness: "h", Case: "gone", Variant: bench.VariantCouncil, Run: 1, Council: "c-gone", State: "done", Keys: 3},
	}
	for _, r := range lines {
		if err := bench.AppendResult(dataDir, r); err != nil {
			t.Fatal(err)
		}
	}
	prevJudge := councilBenchRejudgeJudge
	t.Cleanup(func() { councilBenchRejudgeJudge = prevJudge })
	var judged []string
	councilBenchRejudgeJudge = func(ctx context.Context, c bench.Case, r *council.Council) (bench.Verdict, error) {
		judged = append(judged, c.Id+"/"+r.Id)
		return bench.Verdict{Matches: map[string]int{"K2": 7}, Judged: 9, Items: []bench.ItemVerdict{{Rank: 1, Verdict: "wrong"}}, Tokens: 20_000}, nil
	}
	ws := &WshServer{}

	list, err := ws.CouncilBenchRejudgeCommand(context.Background(), wshrpc.CommandCouncilBenchRejudgeData{})
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Pending) != 1 || list.Pending[0].Council != "c-old" || len(judged) != 0 {
		t.Fatalf("pending = %+v, judged %v; want c-old alone and nothing judged", list.Pending, judged)
	}

	if _, err := ws.CouncilBenchRejudgeCommand(context.Background(), wshrpc.CommandCouncilBenchRejudgeData{Council: "c-new"}); err == nil {
		t.Error("a report already judged whole was judged again")
	}
	got, err := ws.CouncilBenchRejudgeCommand(context.Background(), wshrpc.CommandCouncilBenchRejudgeData{Council: "c-old"})
	if err != nil {
		t.Fatal(err)
	}
	if l := got.Line; l == nil || l.Recall != 1 || l.Recall5 != 0 || l.Judged != 9 || l.Wrong != 1 || l.Keys != 2 || !reflect.DeepEqual(judged, []string{"alpha/c-old"}) {
		t.Fatalf("line = %+v, judged %v; want recall@all 1, recall@5 0, 9 judged, 1 wrong, c-old judged against alpha", got.Line, judged)
	}

	runs, _, err := bench.LoadResults(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	if r := runs[0]; r.Recall != 1 || r.Judged != 9 || r.JudgeTokens != 50_000 {
		t.Errorf("c-old's run line read back = %+v, want the rejudge's scores and both judgings' tokens", r)
	}
	if again, _ := ws.CouncilBenchRejudgeCommand(context.Background(), wshrpc.CommandCouncilBenchRejudgeData{}); len(again.Pending) != 0 {
		t.Errorf("pending after the rejudge = %+v, want none", again.Pending)
	}

	councilBenchMu.Lock()
	councilBenchCur = &councilBenchRun{}
	councilBenchMu.Unlock()
	t.Cleanup(func() { councilBenchMu.Lock(); councilBenchCur = nil; councilBenchMu.Unlock() })
	if _, err := ws.CouncilBenchRejudgeCommand(context.Background(), wshrpc.CommandCouncilBenchRejudgeData{}); err == nil {
		t.Error("a rejudge ran while a bench was running")
	}
}

func TestCouncilBenchResultsFillsAnOldLinesModeFromCases(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	writeBenchCases(t, dataDir, false, "alpha", "beta")
	markBenchCases(t, dataDir, map[string]any{"mode": council.ModeBrainstorm, "retired": true}, "beta")
	lines := []bench.CouncilBenchResult{
		{Date: "2026-11-09T10:00:00Z", Harness: "2026-11-09.1", Case: "alpha", Variant: bench.VariantCouncil, Run: 1, State: "done", Recall: 1, Keys: 2, Tokens: 1_000_000},
		{Date: "2026-11-09T10:10:00Z", Harness: "2026-11-09.1", Case: "beta", Variant: bench.VariantCouncil, Run: 1, State: "done", Recall: 2, Keys: 2, Tokens: 1_200_000},
		{Date: "2026-11-09T10:20:00Z", Harness: "2026-11-09.1", Case: "gone", Variant: bench.VariantCouncil, Run: 1, State: "done", Recall: 1, Keys: 3, Tokens: 900_000},
		// a new line carries its own mode, and keeps it whatever the case says
		{Date: "2026-11-10T10:00:00Z", Harness: "2026-11-09.1", Case: "alpha", Mode: council.ModeBrainstorm, Variant: bench.VariantBrainstorm, Skill: "3f9a01bc superpowers@4.0.3",
			Run: 1, State: "done", Recall: 2, Keys: 2, RecallDone: 1, Decisions: 6, Questions: 8, Tokens: 4_000_000},
	}
	for _, r := range lines {
		if err := bench.AppendResult(dataDir, r); err != nil {
			t.Fatal(err)
		}
	}
	ws := &WshServer{}

	rowKeys := func(rows []bench.CouncilBenchRow) []string {
		var got []string
		for _, r := range rows {
			got = append(got, r.Mode+"/"+r.Variant)
		}
		return got
	}
	got, err := ws.CouncilBenchResultsCommand(context.Background())
	if err != nil {
		t.Fatalf("CouncilBenchResultsCommand: %v", err)
	}
	if want := []string{"review/council", "brainstorm/council", "brainstorm/brainstorm", "/council"}; !reflect.DeepEqual(rowKeys(got.Runs), want) {
		t.Fatalf("rows = %v, want the review case's council, the retired brainstorm case's council, the brainstorm run and the gone case's council (no mode)", rowKeys(got.Runs))
	}
	if r := got.Runs[2]; r.Skill != "3f9a01bc superpowers@4.0.3" || r.RecallDone != 1 || r.Decisions != 6 || r.Questions != 8 || r.Recall != 2 {
		t.Errorf("brainstorm row = %+v, want its skill, done recall, decisions and questions", r)
	}
	// the run lines are as written: only the rows are grouped by the filled-in mode
	for i := range lines {
		lines[i].Kind = bench.KindRun
	}
	if !reflect.DeepEqual(got.Results, lines) {
		t.Errorf("results\n got %+v\nwant %+v", got.Results, lines)
	}

	// cases.json that cannot be read: the table still comes back, every old line under no mode
	if err := os.WriteFile(bench.CasesPath(dataDir), []byte("not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	var logged strings.Builder
	prev := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(prev) })
	got, err = ws.CouncilBenchResultsCommand(context.Background())
	log.SetOutput(prev)
	if err != nil {
		t.Fatalf("CouncilBenchResultsCommand with unreadable cases: %v", err)
	}
	if want := []string{"brainstorm/brainstorm", "/council"}; !reflect.DeepEqual(rowKeys(got.Runs), want) {
		t.Errorf("rows = %v, want the brainstorm run (it has its own mode) and one council row of no mode", rowKeys(got.Runs))
	}
	if !strings.Contains(logged.String(), "[council-bench]") || !strings.Contains(logged.String(), "not a JSON list of cases") {
		t.Errorf("log = %q, want the cases error logged", logged.String())
	}
}

// markBenchCases sets fields on the cases of cases.json with these ids, as the builder script does when it tags a case
// for a pass or retires it.
func markBenchCases(t *testing.T, dataDir string, fields map[string]any, ids ...string) {
	t.Helper()
	path := bench.CasesPath(dataDir)
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var cases []map[string]any
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if slices.Contains(ids, c["id"].(string)) {
			maps.Copy(c, fields)
		}
	}
	if data, err = json.Marshal(cases); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}
}

// benchTwoRuns appends a cell's two scored runs of the current harness, each with these recall and token figures.
func benchTwoRuns(t *testing.T, dataDir, caseId, variant string, recall int, tokens int64) {
	t.Helper()
	for run := 1; run <= 2; run++ {
		err := bench.AppendResult(dataDir, bench.CouncilBenchResult{
			Date: fmt.Sprintf("2026-11-04T1%d:00:00Z", run), Harness: council.HarnessVersion, Case: caseId, Variant: variant, Run: run,
			State: "done", Recall: recall, Keys: 2, Tokens: tokens,
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestCouncilBenchResultsSetsTheVerdictForTaggedCases(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	writeBenchCases(t, dataDir, false, "alpha", "beta", "other", "older")
	// beta is retired and still part of the pass; "older" is tagged for another pass and "other" for none
	markBenchCases(t, dataDir, map[string]any{"tag": bench.TeamPassTag}, "alpha")
	markBenchCases(t, dataDir, map[string]any{"tag": bench.TeamPassTag, "retired": true}, "beta")
	markBenchCases(t, dataDir, map[string]any{"tag": "an-older-pass"}, "older")
	// the team keeps both keys of each case at 0.4× the council's tokens
	for _, id := range []string{"alpha", "beta"} {
		benchTwoRuns(t, dataDir, id, bench.VariantCouncil, 2, 1_000_000)
		benchTwoRuns(t, dataDir, id, bench.VariantTeam, 2, 400_000)
	}
	// the untagged cases have no runs: reading them would make the verdict "incomplete"
	ws := &WshServer{}

	got, err := ws.CouncilBenchResultsCommand(context.Background())
	if err != nil {
		t.Fatalf("CouncilBenchResultsCommand: %v", err)
	}
	want := bench.CouncilBenchDecision{
		Outcome: bench.DecisionGo, CouncilRecall: 4, TeamRecall: 4, Keys: 4, CouncilTokens: 2_000_000, TeamTokens: 800_000,
	}
	if got.Verdict == nil {
		t.Fatal("verdict is missing, want one for the two cases tagged with the team pass")
	}
	want.Reason = got.Verdict.Reason
	if *got.Verdict != want || want.Reason == "" {
		t.Errorf("verdict = %+v, want %+v with a reason", *got.Verdict, want)
	}
	if len(got.Runs) != 2 {
		t.Errorf("rows = %+v, want the council and team rows beside the verdict", got.Runs)
	}

	// a tagged case with no rows yet is a verdict too, naming what is missing
	markBenchCases(t, dataDir, map[string]any{"tag": bench.TeamPassTag}, "other")
	got, err = ws.CouncilBenchResultsCommand(context.Background())
	if err != nil || got.Verdict == nil || got.Verdict.Outcome != bench.DecisionNotDecided || !strings.Contains(got.Verdict.Reason, "other council has 0 of 2") {
		t.Errorf("with a third tagged case that has no runs: verdict = %+v, %v, want not decided naming other", got.Verdict, err)
	}
}

func TestCouncilBenchResultsLeavesTheVerdictOut(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	ws := &WshServer{}
	ctx := context.Background()

	// cases that carry no tag of the pass
	writeBenchCases(t, dataDir, false, "alpha")
	benchTwoRuns(t, dataDir, "alpha", bench.VariantCouncil, 1, 1_000_000)
	got, err := ws.CouncilBenchResultsCommand(ctx)
	if err != nil || got.Verdict != nil || len(got.Runs) != 1 {
		t.Errorf("an untagged case: results = %+v, %v, want the row and no verdict", got, err)
	}

	// cases.json that cannot be read: the table still comes back, the verdict is left out and the reason is logged
	if err := os.WriteFile(bench.CasesPath(dataDir), []byte("not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	var logged strings.Builder
	prev := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(prev) })
	got, err = ws.CouncilBenchResultsCommand(ctx)
	log.SetOutput(prev)
	if err != nil || got.Verdict != nil || len(got.Runs) != 1 {
		t.Errorf("unreadable cases.json: results = %+v, %v, want the row, no verdict and no error", got, err)
	}
	if got.Harness != council.HarnessVersion {
		t.Errorf("unreadable cases.json: harness = %q, want this wavesrv's %q on this path too", got.Harness, council.HarnessVersion)
	}
	if !strings.Contains(logged.String(), "[council-bench]") || !strings.Contains(logged.String(), "not a JSON list of cases") {
		t.Errorf("log = %q, want the cases error logged", logged.String())
	}
}

// A data dir with no cases.json (someone who only rates councils) has no verdict, and that is not worth a log line on
// every results call.
func TestCouncilBenchResultsWithNoCasesFileLogsNothing(t *testing.T) {
	useCouncilStore(t)
	dataDir := useCouncilBench(t, nil)
	benchTwoRuns(t, dataDir, "alpha", bench.VariantCouncil, 1, 1_000_000)
	if _, err := os.Stat(bench.CasesPath(dataDir)); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("the data dir has a cases.json (%v), want none", err)
	}
	var logged strings.Builder
	prev := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(prev) })
	got, err := (&WshServer{}).CouncilBenchResultsCommand(context.Background())
	log.SetOutput(prev)
	if err != nil || got.Verdict != nil || len(got.Runs) != 1 {
		t.Errorf("no cases.json: results = %+v, %v, want the row, no verdict and no error", got, err)
	}
	if got.Harness != council.HarnessVersion {
		t.Errorf("no cases.json: harness = %q, want this wavesrv's %q on this path too", got.Harness, council.HarnessVersion)
	}
	if logged.Len() != 0 {
		t.Errorf("log = %q, want nothing for a missing cases.json", logged.String())
	}
}

// ---- "Was this useful?" ----

func TestCouncilRateKeepsTheRatingAndFeedsTheBenchFile(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	dataDir := useCouncilBench(t, nil)
	ws := &WshServer{}
	ctx := context.Background()
	saveCouncil(t, &council.Council{
		Id: "rate-1", Project: `D:\p`, Feature: "Rail apps", Mode: council.ModeBrainstorm, Harness: "2026-10-22.1",
		State: council.StateDone, Summary: &council.CouncilSummary{Text: "one direction"},
	})

	if err := ws.CouncilRateCommand(ctx, wshrpc.CommandCouncilRateData{Id: "rate-1", Rating: council.RatingUseful}); err != nil {
		t.Fatalf("CouncilRateCommand: %v", err)
	}
	c, err := council.Load("rate-1")
	if err != nil {
		t.Fatal(err)
	}
	if c.Rating != council.RatingUseful || c.RatedAt == 0 {
		t.Fatalf("council kept rating %q at %d, want useful with its time", c.Rating, c.RatedAt)
	}
	_, ratings, err := bench.LoadResults(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(ratings) != 1 {
		t.Fatalf("results file has %d rating lines, want 1: %+v", len(ratings), ratings)
	}
	want := bench.CouncilBenchRating{
		Kind: bench.KindRating, RatedAt: time.UnixMilli(c.RatedAt).UTC().Format(time.RFC3339),
		Harness: "2026-10-22.1", Mode: council.ModeBrainstorm, Council: "rate-1", Rating: bench.RatingUseful,
	}
	if ratings[0] != want {
		t.Errorf("rating line = %+v, want %+v", ratings[0], want)
	}
	if got := events.all(); len(got) == 0 || got[len(got)-1].Id != "rate-1" {
		t.Errorf("council:changed events = %+v, want one for rate-1 so other views pick the rating up", got)
	}

	// a changed mind: both lines stay in the file, and the council counts once, by its later rating
	if err := ws.CouncilRateCommand(ctx, wshrpc.CommandCouncilRateData{Id: "rate-1", Rating: council.RatingNot}); err != nil {
		t.Fatalf("CouncilRateCommand again: %v", err)
	}
	if c, _ = council.Load("rate-1"); c.Rating != council.RatingNot {
		t.Errorf("council kept rating %q after the change, want not", c.Rating)
	}
	_, ratings, _ = bench.LoadResults(dataDir)
	if len(ratings) != 2 {
		t.Fatalf("results file has %d rating lines after a change, want both kept", len(ratings))
	}
	rows := bench.SummarizeRatings(ratings)
	if wantRows := []bench.CouncilBenchRatingRow{{Harness: "2026-10-22.1", Mode: council.ModeBrainstorm, Not: 1}}; !reflect.DeepEqual(rows, wantRows) {
		t.Errorf("ratings table = %+v, want %+v", rows, wantRows)
	}
}

func TestCouncilRateRefusalsWriteNothing(t *testing.T) {
	useCouncilRig(t, newCouncilFake())
	dataDir := useCouncilBench(t, nil)
	ws := &WshServer{}
	ctx := context.Background()
	saveCouncil(t, &council.Council{Id: "rate-2", Project: `D:\p`, Feature: "x", State: council.StateDone})

	for name, data := range map[string]wshrpc.CommandCouncilRateData{
		"no id":               {Rating: council.RatingUseful},
		"a rating of its own": {Id: "rate-2", Rating: "great"},
		"no rating":           {Id: "rate-2"},
		"a missing council":   {Id: "gone", Rating: council.RatingUseful},
	} {
		if err := ws.CouncilRateCommand(ctx, data); err == nil {
			t.Errorf("%s: CouncilRateCommand = nil, want a refusal", name)
		}
	}
	if c, _ := council.Load("rate-2"); c.Rating != "" || c.RatedAt != 0 {
		t.Errorf("a refused rating left %q at %d on the council", c.Rating, c.RatedAt)
	}
	if _, ratings, _ := bench.LoadResults(dataDir); len(ratings) != 0 {
		t.Errorf("a refused rating wrote %d lines to the results file: %+v", len(ratings), ratings)
	}

	// a council from before harness versions rates under the unknown version, as a Review
	if err := ws.CouncilRateCommand(ctx, wshrpc.CommandCouncilRateData{Id: "rate-2", Rating: council.RatingNot}); err != nil {
		t.Fatalf("CouncilRateCommand of an old council: %v", err)
	}
	_, ratings, _ := bench.LoadResults(dataDir)
	if len(ratings) != 1 || ratings[0].Harness != "" || ratings[0].Mode != council.ModeReview {
		t.Errorf("an old council's rating line = %+v, want harness \"\" and mode review", ratings)
	}
}

// ---- the monthly reminder ----

// fakeEfforts is the initiative store of a test: create makes an effort, mutate applies the three ops the reminder uses.
type fakeEfforts struct {
	efforts []*waveobj.Effort
	creates int
	mutates []wshrpc.CommandEffortMutateData

	listErr, mutateErr error
}

func (f *fakeEfforts) api() councilBenchEfforts {
	return councilBenchEfforts{
		list: func(context.Context) ([]*waveobj.Effort, error) { return f.efforts, f.listErr },
		create: func(_ context.Context, d wshrpc.CommandEffortCreateData) (*wshrpc.CommandEffortCreateRtnData, error) {
			f.creates++
			e := &waveobj.Effort{OID: fmt.Sprintf("e%d", f.creates), Title: d.Title, Status: "active"}
			f.efforts = append(f.efforts, e)
			return &wshrpc.CommandEffortCreateRtnData{EffortOID: e.OID}, nil
		},
		mutate: func(_ context.Context, d wshrpc.CommandEffortMutateData) (*wshrpc.CommandEffortMutateRtnData, error) {
			if f.mutateErr != nil {
				return nil, f.mutateErr
			}
			f.mutates = append(f.mutates, d)
			for _, e := range f.efforts {
				if e.OID != d.EffortOID {
					continue
				}
				for _, op := range d.Ops {
					switch op.Op {
					case "addChunk":
						e.Chunks = append(e.Chunks, waveobj.EffortChunk{Label: op.Label, Status: "pending", Due: op.Due})
					case "setChunkDue", "setChunkStatus":
						for i := range e.Chunks {
							if e.Chunks[i].Label != op.Chunk {
								continue
							}
							if op.Op == "setChunkDue" {
								e.Chunks[i].Due = op.Due
							} else {
								e.Chunks[i].Status = op.Status
							}
						}
					}
				}
				return &wshrpc.CommandEffortMutateRtnData{Effort: e}, nil
			}
			return nil, errors.New("no such effort " + d.EffortOID)
		},
	}
}

func TestBenchReminderAddsOneChunk(t *testing.T) {
	f := &fakeEfforts{}
	ctx := context.Background()
	now := time.Date(2026, 10, 22, 15, 0, 0, 0, time.Local)

	if err := addBenchReminder(ctx, f.api(), now); err != nil {
		t.Fatalf("addBenchReminder: %v", err)
	}
	if f.creates != 1 || len(f.efforts) != 1 || f.efforts[0].Title != "Council benchmark" {
		t.Fatalf("efforts = %+v after %d creates, want the Council benchmark initiative made once", f.efforts, f.creates)
	}
	wantChunk := waveobj.EffortChunk{Label: "Re-measure the council: wsh council bench", Status: "pending", Due: "2026-11-21"}
	if !reflect.DeepEqual(f.efforts[0].Chunks, []waveobj.EffortChunk{wantChunk}) {
		t.Errorf("chunks = %+v, want %+v (due 30 days later)", f.efforts[0].Chunks, []waveobj.EffortChunk{wantChunk})
	}
	if len(f.mutates) != 1 || f.mutates[0].EffortOID != "e1" || f.mutates[0].Note == "" {
		t.Errorf("mutates = %+v, want one batch on the new initiative with a note saying what decides it", f.mutates)
	}

	// a second bench finds the initiative by its title and moves the one chunk's due date: it adds no second chunk and
	// makes no second initiative
	later := now.AddDate(0, 0, 3)
	if err := addBenchReminder(ctx, f.api(), later); err != nil {
		t.Fatalf("second addBenchReminder: %v", err)
	}
	if f.creates != 1 || len(f.efforts) != 1 {
		t.Errorf("the second call made another initiative: %d creates, %d efforts", f.creates, len(f.efforts))
	}
	if got := f.efforts[0].Chunks; len(got) != 1 || got[0].Due != "2026-11-24" || got[0].Status != "pending" {
		t.Errorf("chunks after the second call = %+v, want the one chunk due 2026-11-24", got)
	}

	// the person closed the reminder when they re-measured: the next bench reopens it with a new date
	f.efforts[0].Chunks[0].Status = "done"
	if err := addBenchReminder(ctx, f.api(), later.AddDate(0, 1, 0)); err != nil {
		t.Fatalf("third addBenchReminder: %v", err)
	}
	if got := f.efforts[0].Chunks; len(got) != 1 || got[0].Status != "pending" || got[0].Due != "2026-12-25" {
		t.Errorf("chunks after the closed one was found = %+v, want it pending again, due 2026-12-25", got)
	}
}

func TestBenchReminderIgnoresArchivedAndReportsFailures(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 10, 22, 15, 0, 0, 0, time.Local)

	// an archived initiative of that title takes no new work: a live one is made
	f := &fakeEfforts{efforts: []*waveobj.Effort{{OID: "old", Title: "Council benchmark", Status: "archived"}}}
	if err := addBenchReminder(ctx, f.api(), now); err != nil {
		t.Fatalf("addBenchReminder: %v", err)
	}
	if f.creates != 1 || len(f.mutates) != 1 || f.mutates[0].EffortOID == "old" {
		t.Errorf("creates %d, mutates %+v, want a new initiative and nothing written to the archived one", f.creates, f.mutates)
	}

	// a failure comes back, so the bench can say its reminder was not added
	f = &fakeEfforts{listErr: errors.New("vault locked")}
	if err := addBenchReminder(ctx, f.api(), now); err == nil || !strings.Contains(err.Error(), "vault locked") {
		t.Errorf("list failure = %v, want it returned", err)
	}
	f = &fakeEfforts{mutateErr: errors.New("EC-INVALID-DUE")}
	if err := addBenchReminder(ctx, f.api(), now); err == nil || !strings.Contains(err.Error(), "EC-INVALID-DUE") {
		t.Errorf("mutate failure = %v, want it returned", err)
	}
}

// A reply may attach only what the composer kept: an existing file directly inside one upload folder under the kept
// root (<root>/<folder>/<name>). The whole reply is refused for any other path, and the error names it.
func TestCheckCouncilAttachments(t *testing.T) {
	root := t.TempDir()
	write := func(path string) string {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("png"), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	kept := write(filepath.Join(root, "2026-11-02-a1b2", "shot.png"))
	other := write(filepath.Join(root, "2026-11-02-c3d4", "diagram.png"))
	direct := write(filepath.Join(root, "loose.png"))
	deep := write(filepath.Join(root, "2026-11-02-a1b2", "sub", "shot.png"))
	outside := write(filepath.Join(t.TempDir(), "2026-11-02-a1b2", "shot.png"))
	folder := filepath.Join(root, "2026-11-02-a1b2")
	missing := filepath.Join(root, "2026-11-02-a1b2", "gone.png")
	newline := write(filepath.Join(root, "2026-11-02-e5f6", "a.png")) + "\n- /etc/passwd"

	if err := checkCouncilAttachments(root, nil); err != nil {
		t.Errorf("no attachments = %v, want none to check", err)
	}
	if err := checkCouncilAttachments(root, []string{kept, other}); err != nil {
		t.Errorf("two kept files in two folders = %v, want them accepted", err)
	}
	if runtime.GOOS == "windows" { // paths compare without regard to case there
		if err := checkCouncilAttachments(strings.ToUpper(root), []string{kept}); err != nil {
			t.Errorf("the same folder in another case = %v, want it accepted on Windows", err)
		}
	}

	refused := []struct {
		name, path string
	}{
		{"a path outside the root", outside},
		{"a file directly in the root", direct},
		{"a file two folders deep", deep},
		{"a folder", folder},
		{"a missing file", missing},
		{"a relative path", filepath.Join("2026-11-02-a1b2", "shot.png")},
		{"an empty path", ""},
		{"a path that breaks the one-line block", newline},
	}
	for _, tc := range refused {
		t.Run(tc.name, func(t *testing.T) {
			err := checkCouncilAttachments(root, []string{kept, tc.path})
			if err == nil {
				t.Fatalf("checkCouncilAttachments accepted %q", tc.path)
			}
			if tc.path != "" && !strings.Contains(err.Error(), fmt.Sprintf("%q", tc.path)) {
				t.Errorf("error = %v, want it to name %q", err, tc.path)
			}
		})
	}

	// a kept root that does not exist yet holds nothing
	if err := checkCouncilAttachments(filepath.Join(root, "nope"), []string{kept}); err == nil {
		t.Errorf("a missing root accepted a path")
	}

	// a link inside the root that leads outside it is the file it leads to
	if link := filepath.Join(root, "2026-11-02-link", "shot.png"); os.MkdirAll(filepath.Dir(link), 0o755) == nil {
		if err := os.Symlink(outside, link); err != nil {
			t.Logf("no symlinks here (%v): skipping the link check", err)
		} else if err := checkCouncilAttachments(root, []string{link}); err == nil {
			t.Errorf("a link out of the root was accepted")
		}
	}
}

// The command refuses the reply before it posts or seats anything when an attachment is not a kept file.
func TestCouncilReplyRefusesAnAttachmentThatIsNotKept(t *testing.T) {
	useCouncilStore(t)
	stray := filepath.Join(t.TempDir(), "shot.png")
	if err := os.WriteFile(stray, []byte("png"), 0o600); err != nil {
		t.Fatal(err)
	}
	err := (&WshServer{}).CouncilReplyCommand(context.Background(), wshrpc.CommandCouncilReplyData{
		Id: "c1", Text: "look at this", Attachments: []string{stray},
	})
	if err == nil || !strings.Contains(err.Error(), fmt.Sprintf("%q", stray)) {
		t.Errorf("CouncilReplyCommand = %v, want the refusal naming %q", err, stray)
	}
}

// A direction the command refuses (no council id, an unknown council, an unknown action) names the refusal and publishes
// nothing: the cockpit never reloads a council that did not change.
func TestCouncilDirectionRefusesWhatItCannotDo(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	saveCouncil(t, &council.Council{Id: "dir-1", Project: `D:\p`, Feature: "x", State: council.StateDone})
	ws := &WshServer{}
	ctx := context.Background()

	for name, tc := range map[string]struct {
		data wshrpc.CommandCouncilDirectionData
		want string
	}{
		"no council id":     {wshrpc.CommandCouncilDirectionData{Action: council.ActionSet, Text: "ship it"}, "council id"},
		"a missing council": {wshrpc.CommandCouncilDirectionData{Id: "gone", Action: council.ActionSet, Text: "ship it"}, ""},
		"an unknown action": {wshrpc.CommandCouncilDirectionData{Id: "dir-1", Action: "chot", Text: "ship it"}, `"chot"`},
		"no action at all":  {wshrpc.CommandCouncilDirectionData{Id: "dir-1", Text: "ship it"}, "direction action"},
	} {
		err := ws.CouncilDirectionCommand(ctx, tc.data)
		if err == nil {
			t.Errorf("%s: CouncilDirectionCommand = nil, want a refusal", name)
			continue
		}
		if !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: error %q should mention %q", name, err, tc.want)
		}
	}
	if got := events.all(); len(got) != 0 {
		t.Errorf("a refused direction published %d council:changed events: %+v", len(got), got)
	}
	if c, _ := council.Load("dir-1"); c.Memory != nil {
		t.Errorf("a refused direction left a memory on the council: %+v", c.Memory)
	}
}

// TestCouncilDirectionPublishesOncePerMove: the command is the one that announces a direction move. Runner.Direction does
// not call the runner's own OnChange (publishCouncilChanged), so a move announces exactly one council:changed, and a move
// that is refused none.
func TestCouncilDirectionPublishesOncePerMove(t *testing.T) {
	events := useCouncilRig(t, newCouncilFake())
	c := &council.Council{Id: "dir-2", Project: `D:\p`, Feature: "x", State: council.StateDone}
	council.MemoryOf(c).Raise(council.CouncilMemoryCard{Text: "Poll less", Source: council.SourceCheck, Round: 2, At: 5})
	saveCouncil(t, c)
	ws := &WshServer{}
	ctx := context.Background()

	if err := ws.CouncilDirectionCommand(ctx, wshrpc.CommandCouncilDirectionData{Id: "dir-2", Action: council.ActionAccept}); err != nil {
		t.Fatalf("accept: %v", err)
	}
	if got := events.all(); len(got) != 1 || got[0].Id != "dir-2" || got[0].Project != `D:\p` {
		t.Fatalf("accept published %+v, want exactly one council:changed for dir-2", got)
	}
	if got, _ := council.Load("dir-2"); got.Memory == nil || got.Memory.Chosen == nil || got.Memory.Chosen.Text != "Poll less" || got.Memory.Suggestion != nil {
		t.Errorf("memory after accept = %+v, want the suggestion chosen", got.Memory)
	}

	if err := ws.CouncilDirectionCommand(ctx, wshrpc.CommandCouncilDirectionData{Id: "dir-2", Action: council.ActionUnpin}); err != nil {
		t.Fatalf("unpin: %v", err)
	}
	if got := events.all(); len(got) != 2 {
		t.Errorf("after unpin %d events in all, want one more (2)", len(got))
	}

	err := ws.CouncilDirectionCommand(ctx, wshrpc.CommandCouncilDirectionData{Id: "dir-2", Action: council.ActionDiscard})
	if err == nil || !strings.Contains(err.Error(), "no direction is held") {
		t.Errorf("discard with nothing held = %v, want an error saying so", err)
	}
	if got := events.all(); len(got) != 2 {
		t.Errorf("a refused discard published: %d events in all, want still 2", len(got))
	}
}
