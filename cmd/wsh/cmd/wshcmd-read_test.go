// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// readReqData is a request's data as the type the command sent it as
func readReqData[T any](t *testing.T, req wshutil.RpcMessage) T {
	t.Helper()
	var d T
	b, err := json.Marshal(req.Data)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &d); err != nil {
		t.Fatalf("%s's data is not the expected type: %v", req.Command, err)
	}
	return d
}

// readCommands is the names of the commands a fake server was sent, in order
func readCommands(reqs []wshutil.RpcMessage) []string {
	names := make([]string, len(reqs))
	for i, r := range reqs {
		names[i] = r.Command
	}
	return names
}

const readTestRunID = "8e33269b-0000-4000-8000-000000000001"

// readTestRunServer holds the run readTestRunID whole, queued in ch-1 behind r-ahead, and refuses a run list that is not
// the land line's (the whole channel's is what `wsh read` used to list for one id)
func readTestRunServer(t *testing.T) func(req wshutil.RpcMessage) (any, string) {
	return func(req wshutil.RpcMessage) (any, string) {
		switch req.Command {
		case "getrun":
			return wshrpc.CommandGetRunRtnData{
				Run: &waveobj.Run{ID: readTestRunID, Status: "done", Goal: "the whole goal", ProjectPath: "C:/p",
					Land: &waveobj.RunLand{State: "queued", QueuedTs: 20}},
				Channel: &waveobj.Channel{OID: "ch-1", Name: "arcterm"},
			}, ""
		case "getchannelruns":
			if !readReqData[wshrpc.CommandGetChannelRunsData](t, req).LandLine {
				return nil, "the whole list of a channel's runs was asked"
			}
			return wshrpc.CommandGetChannelRunsRtnData{Runs: []*waveobj.Run{
				{ID: "r-ahead-0001", Goal: "the land ahead", ProjectPath: "C:/p", Land: &waveobj.RunLand{State: "queued", QueuedTs: 10}},
			}}, ""
		case "runasks":
			return wshrpc.CommandDagAsksRtnData{}, ""
		}
		return nil, "unexpected command " + req.Command
	}
}

// an id of 8 characters or more is one run: wavesrv reads it (getrun), no channel's run list is read to find it, and
// printing it reads only the runs in line, with the run whole among them
func TestReadRunByLongIdAsksGetRunOnly(t *testing.T) {
	cmd, _ := runsActionCmd(t, "")
	var hits []readHit
	reqs, err := fakeRunsServer(t, func() error {
		var err error
		hits, err = readCandidates(cmd, readKindRun, "8e33269b")
		return err
	}, readTestRunServer(t))
	if err != nil {
		t.Fatal(err)
	}
	if got := readCommands(reqs); len(got) != 1 || got[0] != "getrun" {
		t.Fatalf("the lookup sent %v, want getrun alone", got)
	}
	if d := readReqData[wshrpc.CommandGetRunData](t, reqs[0]); d.RunId != "8e33269b" {
		t.Errorf("getrun asked for %q, want the id given", d.RunId)
	}
	if len(hits) != 1 || hits[0].Kind != readKindRun || hits[0].Id != readTestRunID || !strings.Contains(hits[0].Label, "arcterm · done · the whole goal") {
		t.Fatalf("hits = %+v, want the one run, by its full id", hits)
	}
	if got := pickReadHits("8e33269b", hits); len(got) != 1 {
		t.Fatalf("the id does not pick its own hit: %+v", got)
	}

	var text string
	reqs, err = fakeRunsServer(t, func() error {
		var err error
		text, err = readText(cmd, hits[0], readDefaultTurns)
		return err
	}, readTestRunServer(t))
	if err != nil {
		t.Fatal(err)
	}
	var lineAsks []wshrpc.CommandGetChannelRunsData
	for _, r := range reqs {
		switch r.Command {
		case "getchannelruns":
			lineAsks = append(lineAsks, readReqData[wshrpc.CommandGetChannelRunsData](t, r))
		case "runasks":
		default:
			t.Errorf("printing the run sent %s, want only runasks and the land line", r.Command)
		}
	}
	if len(lineAsks) != 1 || lineAsks[0] != (wshrpc.CommandGetChannelRunsData{ChannelId: "ch-1", GoalMax: runsListGoalMax, LandLine: true}) {
		t.Errorf("run lists asked %+v, want ch-1's land line once, goals cut to %d", lineAsks, runsListGoalMax)
	}
	// the run is not in the line the server answered: it was put in, so its place behind r-ahead is read
	if !strings.Contains(text, "the whole goal") || !strings.Contains(text, "#2 in line") {
		t.Errorf("text = %q, want the whole run and its place in line", text)
	}
}

func TestReadRunByLongIdWithNoRunOrAnAmbiguousOne(t *testing.T) {
	cmd, _ := runsActionCmd(t, "")
	// wavesrv answers nothing for an id it finds no run by, or finds a brainstorm session's: no hit and no error
	var hits []readHit
	if _, err := fakeRunsServer(t, func() error {
		var err error
		hits, err = readCandidates(cmd, readKindRun, "ffffffff")
		return err
	}, func(req wshutil.RpcMessage) (any, string) { return wshrpc.CommandGetRunRtnData{}, "" }); err != nil || len(hits) != 0 {
		t.Fatalf("an unknown id gave hits %+v, err %v; want none", hits, err)
	}
	// an id that starts several runs is wavesrv's error, which is the lookup's
	_, err := fakeRunsServer(t, func() error {
		_, err := readCandidates(cmd, readKindRun, "8e33269b")
		return err
	}, func(req wshutil.RpcMessage) (any, string) {
		return nil, "reading run: run id 8e33269b matches more than one run: give more of it"
	})
	if err == nil || !strings.Contains(err.Error(), "matches more than one run") {
		t.Fatalf("err = %v, want wavesrv's ambiguity error", err)
	}
}

// an id shorter than 8 characters is the one wavesrv cannot look up by its start: it lists every channel's cut runs
func TestReadShortRunIdStillLists(t *testing.T) {
	serve := func(req wshutil.RpcMessage) (any, string) {
		switch req.Command {
		case "getchannels":
			return wshrpc.CommandGetChannelsRtnData{Channels: []*waveobj.Channel{{OID: "ch-1", Name: "arcterm"}}}, ""
		case "getchannelruns":
			return wshrpc.CommandGetChannelRunsRtnData{Runs: []*waveobj.Run{{ID: "8e33aaaa-0000"}, {ID: "ffff0000-0000"}}}, ""
		}
		return nil, "unexpected command " + req.Command
	}
	cmd, _ := runsActionCmd(t, "")
	var hits []readHit
	reqs, err := fakeRunsServer(t, func() error {
		var err error
		hits, err = readCandidates(cmd, readKindRun, "8e33")
		return err
	}, serve)
	if err != nil {
		t.Fatal(err)
	}
	if got := readCommands(reqs); len(got) != 2 || got[0] != "getchannels" || got[1] != "getchannelruns" {
		t.Fatalf("sent %v, want getchannels then one getchannelruns", got)
	}
	if d := readReqData[wshrpc.CommandGetChannelRunsData](t, reqs[1]); d != (wshrpc.CommandGetChannelRunsData{ChannelId: "ch-1", GoalMax: runsListGoalMax}) {
		t.Errorf("getchannelruns asked %+v, want ch-1 with goals cut to %d", d, runsListGoalMax)
	}
	if got := pickReadHits("8e33", hits); len(hits) != 2 || len(got) != 1 || got[0].Id != "8e33aaaa-0000" {
		t.Errorf("hits = %+v, picked %+v, want both runs listed and the one the id starts picked", hits, got)
	}
}

// the match list of councils shows id, state and feature: the list is asked brief, without the councils' discussions
func TestReadAsksCouncilListBrief(t *testing.T) {
	cmd, _ := runsActionCmd(t, "")
	var hits []readHit
	reqs, err := fakeRunsServer(t, func() error {
		var err error
		hits, err = readCandidates(cmd, readKindCouncil, "0c28170c")
		return err
	}, func(req wshutil.RpcMessage) (any, string) {
		if req.Command != "councillist" {
			return nil, "unexpected command " + req.Command
		}
		return []*council.Council{{Id: "0c28170c368b5ab0", State: council.StateDone, Feature: "the sidecar"}}, ""
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(reqs) != 1 || !readReqData[wshrpc.CommandCouncilListData](t, reqs[0]).Brief {
		t.Fatalf("requests = %v, want one councillist asking brief", readCommands(reqs))
	}
	if len(hits) != 1 || hits[0].Id != "0c28170c368b5ab0" || hits[0].Label != "done · the sidecar" {
		t.Errorf("hits = %+v, want the council with its state and feature", hits)
	}
}

func TestParseReadRef(t *testing.T) {
	cases := []struct {
		arg, kind, id, err string
	}{
		{arg: "8e33269b", id: "8e33269b"},
		{arg: "  @8E33269B ", id: "8e33269b"},
		{arg: "council:0c28170c", kind: "council", id: "0c28170c"},
		{arg: "pair:3F9A1C2E", kind: "pair", id: "3f9a1c2e"},
		{arg: "tab:8e33", kind: "agent", id: "8e33"},
		{arg: "Agent:8e33269b", kind: "agent", id: "8e33269b"},
		{arg: "session:4b199176-37ab", kind: "session", id: "4b199176-37ab"},
		{arg: "abc", err: "too short"},
		{arg: "run:abc", err: "too short"},
		{arg: "council:", err: "needs an id"},
		{arg: "foo:12345678", err: "not a kind"},
	}
	for _, c := range cases {
		kind, id, err := parseReadRef(c.arg)
		if c.err != "" {
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Errorf("parseReadRef(%q) err = %v, want one with %q", c.arg, err, c.err)
			}
			continue
		}
		if err != nil || kind != c.kind || id != c.id {
			t.Errorf("parseReadRef(%q) = %q, %q, %v; want %q, %q", c.arg, kind, id, err, c.kind, c.id)
		}
	}
}

func TestPickReadHits(t *testing.T) {
	cands := []readHit{
		{Kind: readKindSession, Id: "8e33269b-aaaa"},
		{Kind: readKindRun, Id: "8E33269B-bbbb"},
		{Kind: readKindAgent, Id: "8e33269b-cccc"},
		{Kind: readKindCouncil, Id: "0c28170c368b5ab0"},
	}
	got := pickReadHits("8e33269b", cands)
	if len(got) != 3 || got[0].Kind != readKindAgent || got[1].Kind != readKindRun || got[2].Kind != readKindSession {
		t.Fatalf("prefix hits = %+v, want agent, run, session in that order", got)
	}
	// an exact id wins over the ids it starts
	exact := append(cands, readHit{Kind: readKindEffort, Id: "8e33269b"})
	if got := pickReadHits("8e33269b", exact); len(got) != 1 || got[0].Kind != readKindEffort {
		t.Fatalf("exact hits = %+v, want the effort alone", got)
	}
	if got := pickReadHits("ffffffff", cands); len(got) != 0 {
		t.Fatalf("no hit expected, got %+v", got)
	}
}

// a pair sorts after a council and before an initiative or a past conversation in a match list
func TestPickReadHitsPairSortsAfterCouncil(t *testing.T) {
	cands := []readHit{
		{Kind: readKindSession, Id: "8e33269b-aaaa"},
		{Kind: readKindPair, Id: "8e33269b-dddd"},
		{Kind: readKindEffort, Id: "8e33269b-ffff"},
		{Kind: readKindCouncil, Id: "8e33269b-eeee"},
	}
	got := pickReadHits("8e33269b", cands)
	want := []string{readKindCouncil, readKindPair, readKindEffort, readKindSession}
	if len(got) != len(want) {
		t.Fatalf("hits = %+v, want %v", got, want)
	}
	for i, k := range want {
		if got[i].Kind != k {
			t.Fatalf("hits = %+v, want %v in that order", got, want)
		}
	}
}

func TestReadAmbiguousListsKindIds(t *testing.T) {
	err := readAmbiguous("8e33", []readHit{{Kind: readKindAgent, Id: "8e33aa", Label: "arcterm · claude"}, {Kind: readKindRun, Id: "8e33bb", Label: "arcterm · done"}})
	for _, want := range []string{"names 2 things", "agent:8e33aa  arcterm · claude", "run:8e33bb  arcterm · done"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q lacks %q", err, want)
		}
	}
}

func TestReadPairLabel(t *testing.T) {
	info := wshrpc.PairInfo{
		Id:     "3f9a1c2e-0000",
		State:  "ended",
		Worker: wshrpc.PairSide{Tab: "w0w0w0w0-1", Name: "Plan oracle"},
		Judges: []wshrpc.PairSide{{Tab: "4c6ba858-aaaa"}},
	}
	if got, want := readPairLabel(info), "ended · Plan oracle · judge 4c6ba858"; got != want {
		t.Errorf("label = %q, want %q", got, want)
	}
	info.Synced = true
	info.Judges = append(info.Judges, wshrpc.PairSide{Tab: "9d1e0b77-bbbb"})
	if got, want := readPairLabel(info), "ended · Plan oracle · judge 4c6ba858, 9d1e0b77 · synced"; got != want {
		t.Errorf("synced label = %q, want %q", got, want)
	}
	info.Worker.Name = ""
	if got, want := readPairLabel(info), "ended · Working agent · judge 4c6ba858, 9d1e0b77 · synced"; got != want {
		t.Errorf("unnamed worker label = %q, want %q", got, want)
	}
}

func TestFormatReadTurns(t *testing.T) {
	msgs := []agentsessions.PeekMessage{
		{Role: "user", Text: "pick a retry limit?"},
		{Role: "assistant", Text: "Three retries, because… (clipped)"},
	}
	got := formatReadTurns(msgs, "Three retries, because the backoff doubles, in full")
	want := "## You\n\npick a retry limit?\n\n## Agent\n\nThree retries, because the backoff doubles, in full\n\n"
	if got != want {
		t.Fatalf("formatReadTurns = %q, want %q", got, want)
	}
	// a turn still open ends in the prompt: the last answer is an older one and is not put under it
	open := append(msgs, agentsessions.PeekMessage{Role: "user", Text: "next?"})
	if got := formatReadTurns(open, "full"); !strings.Contains(got, "(clipped)") || strings.Contains(got, "full") {
		t.Fatalf("an open turn kept its clipped answer: %q", got)
	}
	if got := formatReadTurns(nil, " only this "); got != "## Last answer\n\nonly this\n" {
		t.Fatalf("answer alone = %q", got)
	}
	if got := formatReadTurns(nil, ""); got != "_No answer yet._\n" {
		t.Fatalf("nothing = %q", got)
	}
}
