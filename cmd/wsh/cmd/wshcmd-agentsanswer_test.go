// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	answerConductorTab = "c0000000-0000-4000-8000-000000000001"
	answerWorkerTab    = "bbbb2222-0000-4000-8000-000000000002"
	answerWorkerBlock  = "b0000000-0000-4000-8000-0000000000b2"
)

// scriptAgentsAnswer scripts the caller's tab, the roster, the worker's block and the RPC, and records what it was sent.
func scriptAgentsAnswer(t *testing.T, caller string, roster []wshrpc.AgentInfo, rpcErr error) *[]wshrpc.CommandAnswerAgentData {
	t.Helper()
	oldCaller, oldRoster, oldBlock, oldRPC := agentsAnswerCaller, agentsAnswerRoster, agentsAnswerBlockOf, agentsAnswerRPC
	t.Cleanup(func() {
		agentsAnswerCaller, agentsAnswerRoster, agentsAnswerBlockOf, agentsAnswerRPC = oldCaller, oldRoster, oldBlock, oldRPC
	})
	sent := &[]wshrpc.CommandAnswerAgentData{}
	agentsAnswerCaller = func() string { return caller }
	agentsAnswerRoster = func() ([]wshrpc.AgentInfo, error) { return roster, nil }
	agentsAnswerBlockOf = func(tab string) (string, error) {
		if tab != answerWorkerTab {
			t.Errorf("block asked for tab %q, want %q", tab, answerWorkerTab)
		}
		return answerWorkerBlock, nil
	}
	agentsAnswerRPC = func(data wshrpc.CommandAnswerAgentData) error {
		*sent = append(*sent, data)
		return rpcErr
	}
	return sent
}

func answerRoster(workerParent string) []wshrpc.AgentInfo {
	return []wshrpc.AgentInfo{
		{TabId: answerConductorTab, Name: "conductor"},
		{TabId: answerWorkerTab, Name: "worker", ParentTab: workerParent},
		{TabId: "dddd4444-0000-4000-8000-000000000004", Name: "other"},
	}
}

func TestAgentsAnswerPicksOptionsAndPrintsTheTab(t *testing.T) {
	sent := scriptAgentsAnswer(t, answerConductorTab, answerRoster(answerConductorTab), nil)
	var out bytes.Buffer
	if err := agentsAnswerDo(&out, "bbbb2222", `[{"selectedindexes":[0]}]`); err != nil {
		t.Fatal(err)
	}
	if want := "answered bbbb2222\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
	want := wshrpc.CommandAnswerAgentData{
		ORef:    "block:" + answerWorkerBlock,
		Answers: []baseds.AgentAnswerItem{{SelectedIndexes: []int{0}}},
	}
	if len(*sent) != 1 || !reflect.DeepEqual((*sent)[0], want) {
		t.Errorf("sent %+v, want [%+v]", *sent, want)
	}
}

// the full tab id and a free-text answer, one item per question
func TestAgentsAnswerTakesAFullTabIdAndTextAnswers(t *testing.T) {
	sent := scriptAgentsAnswer(t, answerConductorTab, answerRoster(answerConductorTab), nil)
	var out bytes.Buffer
	if err := agentsAnswerDo(&out, answerWorkerTab, `[{"text":"use the second schema"},{"selectedindexes":[1,2]}]`); err != nil {
		t.Fatal(err)
	}
	if want := "answered bbbb2222\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
	want := []baseds.AgentAnswerItem{{Text: "use the second schema"}, {SelectedIndexes: []int{1, 2}}}
	if len(*sent) != 1 || !reflect.DeepEqual((*sent)[0].Answers, want) {
		t.Errorf("sent %+v, want answers %+v", *sent, want)
	}
}

func TestAgentsAnswerRefusesAWorkerItsCallerDidNotStart(t *testing.T) {
	for name, parent := range map[string]string{
		"started by another agent": "eeee5555-0000-4000-8000-000000000005",
		"not a worker at all":      "",
	} {
		sent := scriptAgentsAnswer(t, answerConductorTab, answerRoster(parent), nil)
		var out bytes.Buffer
		err := agentsAnswerDo(&out, "bbbb2222", `[{"selectedindexes":[0]}]`)
		if err == nil || !strings.Contains(err.Error(), "only the agent that started a worker answers its asks") {
			t.Fatalf("%s: err = %v, want the refusal", name, err)
		}
		if out.Len() != 0 || len(*sent) != 0 {
			t.Errorf("%s: printed %q and sent %v after a refusal", name, out.String(), *sent)
		}
	}
}

// outside a terminal with a tab, the caller is nobody: a worker with no parent must not read as its child
func TestAgentsAnswerNeedsACallerTab(t *testing.T) {
	sent := scriptAgentsAnswer(t, "", answerRoster(""), nil)
	var out bytes.Buffer
	err := agentsAnswerDo(&out, "bbbb2222", `[{"selectedindexes":[0]}]`)
	if err == nil || len(*sent) != 0 {
		t.Fatalf("err = %v, sent %v: want an error and no call", err, *sent)
	}
}

func TestAgentsAnswerNamesAnUnknownTab(t *testing.T) {
	sent := scriptAgentsAnswer(t, answerConductorTab, answerRoster(answerConductorTab), nil)
	var out bytes.Buffer
	err := agentsAnswerDo(&out, "ffff", `[{"selectedindexes":[0]}]`)
	if err == nil || !strings.Contains(err.Error(), `"ffff"`) || len(*sent) != 0 {
		t.Fatalf("err = %v, sent %v: want the unknown tab named and no call", err, *sent)
	}
}

// a refusal from the server is the command's error, and nothing is printed as answered
func TestAgentsAnswerReturnsTheServersRefusal(t *testing.T) {
	scriptAgentsAnswer(t, answerConductorTab, answerRoster(answerConductorTab), errors.New("no ask is open on block"))
	var out bytes.Buffer
	err := agentsAnswerDo(&out, "bbbb2222", `[{"selectedindexes":[0]}]`)
	if err == nil || !strings.Contains(err.Error(), "no ask is open") {
		t.Fatalf("err = %v, want the server's refusal", err)
	}
	if out.Len() != 0 {
		t.Errorf("printed %q after a refusal", out.String())
	}
}

func TestAgentsAnswerParse(t *testing.T) {
	good := map[string][]baseds.AgentAnswerItem{
		`[{"selectedindexes":[0]}]`:                {{SelectedIndexes: []int{0}}},
		`[{"text":"yes"}]`:                         {{Text: "yes"}},
		`[{"text":"a"},{"selectedindexes":[2,3]}]`: {{Text: "a"}, {SelectedIndexes: []int{2, 3}}},
		"  [ {\"text\" : \"padded\"} ]\n":          {{Text: "padded"}},
	}
	for in, want := range good {
		got, err := parseAgentAnswers(in)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("parse(%q) = %+v, %v; want %+v", in, got, err, want)
		}
	}
	bad := map[string]string{
		"not json":                             "not valid JSON",
		`{"text":"not a list"}`:                "a list",
		`[]`:                                   "at least one",
		`[{}]`:                                 "item 1",
		`[{"text":""}]`:                        "item 1",
		`[{"selectedindexes":[]}]`:             "item 1",
		`[{"text":"a","selectedindexes":[0]}]`: "item 1",
		`[{"text":"ok"},{"selectedindexes":[-1]}]`: "item 2",
		`[{"selectedindexes":[0]}] trailing`:       "not valid JSON",
	}
	for in, want := range bad {
		if _, err := parseAgentAnswers(in); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("parse(%q) err = %v, want one saying %q", in, err, want)
		}
	}
}

// the line Arc sends the conductor shows an answer in this form: it must parse
func TestAgentsAnswerParsesWhatTheConductorsLineShows(t *testing.T) {
	for _, shown := range []string{`[{"selectedindexes":[0]}]`, `[{"text":"..."}]`} {
		if _, err := parseAgentAnswers(shown); err != nil {
			t.Errorf("the example answer %s does not parse: %v", shown, err)
		}
	}
}

// a worker's agent block is the first block of its tab, as the roster's tabAgentBlock reads it
func TestAgentsAnswerBlockIn(t *testing.T) {
	entries := []wshrpc.BlocksListEntry{
		{TabId: "other", BlockId: "b-other"},
		{TabId: answerWorkerTab, BlockId: "b-first"},
		{TabId: answerWorkerTab, BlockId: "b-second"},
	}
	got, err := agentsAnswerBlockIn(entries, answerWorkerTab)
	if err != nil || got != "b-first" {
		t.Fatalf("got (%q, %v), want b-first", got, err)
	}
	if _, err := agentsAnswerBlockIn(entries[:1], answerWorkerTab); err == nil || !strings.Contains(err.Error(), answerWorkerTab) {
		t.Errorf("a tab with no block: err = %v, want one naming the tab", err)
	}
}

func TestAgentsAnswerCommandShape(t *testing.T) {
	if !hasSub(agentsCmd, "answer") {
		t.Fatal("`agents answer` is not registered")
	}
	if err := agentsAnswerCmd.Args(agentsAnswerCmd, []string{"tab"}); err == nil {
		t.Error("`agents answer` with one argument must be refused")
	}
	if err := agentsAnswerCmd.Args(agentsAnswerCmd, []string{"tab", "[]"}); err != nil {
		t.Errorf("`agents answer tab []` refused: %v", err)
	}
}
