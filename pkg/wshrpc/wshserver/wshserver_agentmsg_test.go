// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/brainstormcheck"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	agentsBlockA = "a0000000-0000-4000-8000-000000000001"
	agentsBlockB = "b0000000-0000-4000-8000-000000000002"
	agentsBlockC = "c0000000-0000-4000-8000-000000000003"
	agentsTabA   = "aaaa1111-tab"
	agentsTabB   = "bbbb2222-tab"
	agentsTabC   = "bbbb3333-tab"
)

type agentsDelivery struct{ blockId, text string }

// agentFacts is a live agent tab as the loader would report it.
func agentFacts(tabId, name, blockId, harness, state string) agentTabFacts {
	return agentTabFacts{
		Tab:          &waveobj.Tab{OID: tabId, Name: name, BlockIds: []string{blockId}},
		BlockId:      blockId,
		ShellRunning: true,
		ProjectPath:  "/work/" + name,
		Status:       baseds.AgentStatusData{Agent: harness, State: state, Cwd: "/work/" + name},
	}
}

// scriptAgents scripts the roster, with each roster block stored and as live as its facts say, and returns what
// the delivery seam was handed.
func scriptAgents(t *testing.T, facts *agentRosterFacts) *[]agentsDelivery {
	t.Helper()
	oldLoad, oldDeliver, oldMeta, oldTabBlock, oldPrompt := loadAgentRosterFacts, deliverAgentMessage, blockTranscriptMeta, tabAgentBlock, readPromptBlock
	oldStart := awaitTurnStart
	awaitTurnStart = func(context.Context, string, int64, <-chan string) (bool, string) { return true, "" }
	sent := &[]agentsDelivery{}
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) { return facts, nil }
	deliverAgentMessage = func(blockId, text string) { *sent = append(*sent, agentsDelivery{blockId, text}) }
	blockTranscriptMeta = func(context.Context, string) (string, error) { return "", nil }
	tabAgentBlock = func(_ context.Context, tabId string) string {
		for _, tf := range facts.Tabs {
			if tf.Tab.OID == tabId {
				return tf.BlockId
			}
		}
		return ""
	}
	readPromptBlock = func(_ context.Context, blockId string) (promptBlock, error) {
		for _, tf := range facts.Tabs {
			if tf.BlockId == blockId {
				return promptBlock{Stored: true, ShellRunning: tf.ShellRunning, HasStream: tf.HasStream}, nil
			}
		}
		return promptBlock{}, nil
	}
	t.Cleanup(func() {
		awaitTurnStart = oldStart
		loadAgentRosterFacts, deliverAgentMessage, blockTranscriptMeta, tabAgentBlock, readPromptBlock = oldLoad, oldDeliver, oldMeta, oldTabBlock, oldPrompt
		for _, b := range []string{agentsBlockA, agentsBlockB, agentsBlockC} {
			agentmsg.TurnEnded(b)
		}
	})
	return sent
}

func threeAgents() *agentRosterFacts {
	return &agentRosterFacts{Tabs: []agentTabFacts{
		agentFacts(agentsTabA, "review lead", agentsBlockA, "claude", baseds.AgentState_Working),
		agentFacts(agentsTabB, "design", agentsBlockB, "claude", baseds.AgentState_Idle),
		agentFacts(agentsTabC, "scout", agentsBlockC, "pi", baseds.AgentState_Idle),
	}}
}

func blockORef(blockId string) string {
	return waveobj.MakeORef(waveobj.OType_Block, blockId).String()
}

func TestAgentsRosterRows(t *testing.T) {
	owned := agentFacts(agentsTabA, "worker", agentsBlockA, "claude", baseds.AgentState_Working)
	owned.ProjectPath = `C:\elsewhere\t-1`
	owned.Status.Title = "Build the shaper"
	loose := agentFacts(agentsTabB, "scout", agentsBlockB, "pi", baseds.AgentState_Idle)
	loose.ProjectPath = `C:\src\widgets\`
	codex := agentFacts("cccc-tab", "codex", agentsBlockC, "codex", baseds.AgentState_Idle)
	exited := agentFacts("dddd-tab", "exited", "d0000000-0000-4000-8000-000000000004", "claude", baseds.AgentState_Idle)
	exited.ShellRunning = false
	scriptAgents(t, &agentRosterFacts{
		Tabs: []agentTabFacts{loose, codex, exited, owned},
		Runs: []*waveobj.Run{
			{OID: "run-other", ProjectPath: `C:\elsewhere`, Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:someone-else"}}}},
			{OID: "run-1", ProjectPath: `C:\proj\arc`, Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + agentsTabA}}}},
		},
		Channels: []*waveobj.Channel{{OID: "ch-1", Name: "Arc", ProjectPath: "C:/proj/arc"}},
	})
	rtn, err := (&WshServer{}).AgentsListCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := []wshrpc.AgentInfo{
		{TabId: agentsTabA, Name: "worker", ProjectPath: `C:\proj\arc`, Project: "Arc", RunId: "run-1", Harness: "claude", State: wshrpc.AgentsState_Working, Cwd: "/work/worker", Title: "Build the shaper"},
		{TabId: agentsTabB, Name: "scout", ProjectPath: `C:\src\widgets\`, Project: "widgets", Harness: "pi", State: wshrpc.AgentsState_Idle, Cwd: "/work/scout"},
	}
	if len(rtn.Agents) != len(want) {
		t.Fatalf("rows = %+v, want %+v", rtn.Agents, want)
	}
	for i := range want {
		if rtn.Agents[i] != want[i] {
			t.Errorf("row %d = %+v, want %+v", i, rtn.Agents[i], want[i])
		}
	}
}

func TestAgentHarnesses(t *testing.T) {
	for _, h := range []string{"claude", "pi", "agy"} {
		if !agentHarnesses[h] {
			t.Errorf("%s sessions are agents and must be messageable", h)
		}
	}
	for _, h := range []string{"codex", "opencode", ""} {
		if agentHarnesses[h] {
			t.Errorf("%q cannot be messaged", h)
		}
	}
	tf := agentFacts(agentsTabA, "antigravity", agentsBlockA, "agy", baseds.AgentState_Idle)
	rows := buildAgentRoster(&agentRosterFacts{Tabs: []agentTabFacts{tf}})
	if len(rows) != 1 || rows[0].Harness != "agy" {
		t.Fatalf("an agy tab is a roster row, got %+v", rows)
	}
	// delivery reaches the agy block as the enveloped message every harness gets
	sent := scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{
		agentFacts(agentsTabA, "antigravity", agentsBlockA, "agy", baseds.AgentState_Idle),
		agentFacts(agentsTabB, "lead", agentsBlockB, "claude", baseds.AgentState_Working),
	}})
	if _, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "tabs, not spaces", FromORef: blockORef(agentsBlockB)}); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockA || !strings.Contains((*sent)[0].text, "tabs, not spaces") {
		t.Fatalf("deliveries = %+v", *sent)
	}
}

func TestAgentsRosterStates(t *testing.T) {
	cases := []struct {
		status  string
		openAsk bool
		want    string
	}{
		{baseds.AgentState_Idle, false, wshrpc.AgentsState_Idle},
		// a permission prompt or another dialog: a typed message would land in it
		{baseds.AgentState_Waiting, false, wshrpc.AgentsState_Asking},
		{baseds.AgentState_Working, false, wshrpc.AgentsState_Working},
		{baseds.AgentState_Asking, false, wshrpc.AgentsState_Asking},
		// a Notification mid-question reports waiting, so the open ask alone has to say asking
		{baseds.AgentState_Waiting, true, wshrpc.AgentsState_Asking},
		{baseds.AgentState_Working, true, wshrpc.AgentsState_Asking},
	}
	for _, c := range cases {
		tf := agentFacts(agentsTabA, "a", agentsBlockA, "claude", c.status)
		tf.OpenAsk = c.openAsk
		rows := buildAgentRoster(&agentRosterFacts{Tabs: []agentTabFacts{tf}})
		if len(rows) != 1 || rows[0].State != c.want {
			t.Errorf("status %q, open ask %v: rows = %+v, want state %q", c.status, c.openAsk, rows, c.want)
		}
	}
}

// a worker `wsh agents start` made carries its parent's tab on its own tab's meta, and its row says so
func TestBuildAgentRosterParentTab(t *testing.T) {
	worker := agentFacts(agentsTabB, "scout", agentsBlockB, "pi", baseds.AgentState_Idle)
	worker.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}
	loose := agentFacts(agentsTabC, "design", agentsBlockC, "claude", baseds.AgentState_Idle)
	parent := agentFacts(agentsTabA, "lead", agentsBlockA, "claude", baseds.AgentState_Working)
	rows := buildAgentRoster(&agentRosterFacts{Tabs: []agentTabFacts{worker, loose, parent}})
	got := map[string]string{}
	for _, r := range rows {
		got[r.TabId] = r.ParentTab
	}
	want := map[string]string{agentsTabA: "", agentsTabB: agentsTabA, agentsTabC: ""}
	if len(got) != len(want) {
		t.Fatalf("rows = %+v, want one per tab", rows)
	}
	for tab, parentTab := range want {
		if got[tab] != parentTab {
			t.Errorf("tab %s: ParentTab = %q, want %q", tab, got[tab], parentTab)
		}
	}
}

// an agent that exited back to its shell reported ended, and still read as live: a send was typed into the shell
func TestAgentsRosterDropsAnEndedSession(t *testing.T) {
	facts := threeAgents()
	facts.Tabs[1].Status.Ended = true
	facts.Tabs[2].Status.Ended = true
	sent := scriptAgents(t, facts)
	rtn, err := (&WshServer{}).AgentsListCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(rtn.Agents) != 1 || rtn.Agents[0].TabId != agentsTabA {
		t.Fatalf("rows = %+v, want only the session still running", rtn.Agents)
	}
	_, err = (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
	if err == nil || !strings.Contains(err.Error(), "not a live agent session") {
		t.Fatalf("send to an ended session: err = %v", err)
	}
	if len(*sent) != 0 {
		t.Errorf("a send to an ended session delivered %+v", *sent)
	}
}

// a slept agent's process was stopped, which fires claude's SessionEnd: the sleep marks decide its row, not that
// report, or the agent could not be woken from the roster
func TestAgentsRosterKeepsASleepingAgentWhoseSessionEnded(t *testing.T) {
	tf := sleepingClaude(time.Now())
	tf.Status.Ended = true
	row := rowOf(t, tf)
	if row.State != wshrpc.AgentsState_Sleeping {
		t.Errorf("state = %q, want %q", row.State, wshrpc.AgentsState_Sleeping)
	}
}

func TestAgentsResolve(t *testing.T) {
	facts := threeAgents()
	// an id that is also the prefix of another's: the exact one wins
	facts.Tabs = append(facts.Tabs, agentFacts(agentsTabA+"-2", "longer", "e0000000-0000-4000-8000-000000000005", "claude", baseds.AgentState_Idle))
	rows := buildAgentRoster(facts)

	for tab, want := range map[string]string{agentsTabA: agentsTabA, "bbbb2": agentsTabB, " bbbb3 ": agentsTabC} {
		row, err := resolveAgentTab(rows, tab)
		if err != nil || row.TabId != want {
			t.Errorf("resolve %q = %+v, %v; want %s", tab, row, err, want)
		}
	}

	_, err := resolveAgentTab(rows, "zzzz")
	if err == nil || !strings.Contains(err.Error(), "not a live agent session") || !strings.Contains(err.Error(), "wsh agents list") {
		t.Errorf("unknown tab: err = %v", err)
	}

	_, err = resolveAgentTab(rows, "bbbb")
	if err == nil {
		t.Fatal("ambiguous prefix resolved")
	}
	for _, part := range []string{agentsTabB, "design", agentsTabC, "scout"} {
		if !strings.Contains(err.Error(), part) {
			t.Errorf("ambiguous prefix: err %q does not name %q", err, part)
		}
	}
	if strings.Contains(err.Error(), agentsTabA) {
		t.Errorf("ambiguous prefix: err %q names a tab that does not match", err)
	}
}

func TestSlashCommand(t *testing.T) {
	cases := []struct{ text, want string }{
		{"/effort max", "effort"},
		{"/clear", "clear"},
		{"/compact keep the plan\nand the tests", "compact"},
		{"/arc:council what next", "arc:council"},
		{"/code-review", "code-review"},
		// a path, a word after the slash that is no name, and a slash further in are no command
		{"/d/work/cache.md has the stale cache", ""},
		{"/tmp/x.log", ""},
		{"// a comment", ""},
		{"/ effort", ""},
		{"/2fa code", ""},
		{"set /effort max", ""},
		{"", ""},
	}
	for _, c := range cases {
		if got := slashCommand(c.text); got != c.want {
			t.Errorf("slashCommand(%q) = %q, want %q", c.text, got, c.want)
		}
	}
	// the refusal says what to do instead, for effort above all
	effort := slashRefusalText("worker", "effort")
	for _, want := range []string{"EC-SLASH-COMMAND", `"worker"`, "/effort", "nothing was sent", "--effort", "--reasoning"} {
		if !strings.Contains(effort, want) {
			t.Errorf("the effort refusal %q lacks %q", effort, want)
		}
	}
	if other := slashRefusalText("worker", "clear"); strings.Contains(other, "--effort") || !strings.Contains(other, "/clear") {
		t.Errorf("the refusal for /clear: %q", other)
	}
}

func TestAgentsSendRefusals(t *testing.T) {
	asking := threeAgents()
	asking.Tabs[1].OpenAsk = true
	permission := threeAgents()
	permission.Tabs[1].Status.State = baseds.AgentState_Waiting
	cases := []struct {
		name    string
		facts   *agentRosterFacts
		data    wshrpc.CommandAgentsSendData
		arrange func()
		want    string
	}{
		{name: "unknown target", data: wshrpc.CommandAgentsSendData{Tab: "zzzz", Text: "hi", FromORef: blockORef(agentsBlockA)}, want: "not a live agent session"},
		{name: "ambiguous target", data: wshrpc.CommandAgentsSendData{Tab: "bbbb", Text: "hi", FromORef: blockORef(agentsBlockA)}, want: "matches several"},
		{name: "sender is not a block", data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: "tab:" + agentsBlockA}, want: "is not a block"},
		{name: "sender block in no tab", data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef("f0000000-0000-4000-8000-00000000000f")}, want: "is in no tab"},
		{name: "own tab", data: wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "hi", FromORef: blockORef(agentsBlockA)}, want: "your own session"},
		{name: "send back in the same turn", data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)},
			arrange: func() { agentmsg.NoteSent(agentsBlockB, agentsBlockA) }, want: "wsh agents read"},
		{name: "empty text", data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: " \n\t", FromORef: blockORef(agentsBlockA)}, want: "message is empty"},
		// on 2026-12-12 a lead sent its worker "/effort max": it arrived as text and the worker stayed on high
		{name: "a slash command", data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "  /effort max\n", FromORef: blockORef(agentsBlockA)}, want: "EC-SLASH-COMMAND"},
		{name: "asking with no stream", facts: asking, data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)}, want: "question open"},
		{name: "permission prompt with no stream", facts: permission, data: wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)}, want: "permission prompt open"},
	}
	seen := map[string]string{}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			facts := c.facts
			if facts == nil {
				facts = threeAgents()
			}
			sent := scriptAgents(t, facts)
			if c.arrange != nil {
				c.arrange()
			}
			_, err := (&WshServer{}).AgentsSendCommand(context.Background(), c.data)
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("err = %v, want one containing %q", err, c.want)
			}
			if len(*sent) != 0 {
				t.Errorf("a refused send delivered %+v", *sent)
			}
			if other, dup := seen[err.Error()]; dup {
				t.Errorf("same error as %q: %v", other, err)
			}
			seen[err.Error()] = c.name
		})
	}
}

// a killed agent fires no end hook, so the roster still lists it; its shell, back at the prompt with nothing under it,
// is read at send time, and the message is refused rather than typed into the shell (kael t-8)
func TestASendToAKilledAgentIsRefused(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	scripted := readPromptBlock
	readPromptBlock = func(ctx context.Context, blockId string) (promptBlock, error) {
		pb, err := scripted(ctx, blockId)
		pb.AgentGone = blockId == agentsBlockB
		return pb, err
	}
	oldShell := shellHoldsNothing
	t.Cleanup(func() { shellHoldsNothing = oldShell })
	shellHoldsNothing = func(blockId string) bool { return blockId == agentsBlockB }
	ws := &WshServer{}
	_, err := ws.AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
	if err == nil || !strings.Contains(err.Error(), "back at its shell prompt") || !strings.Contains(err.Error(), "nothing was sent") {
		t.Fatalf("agents send: err = %v, want a shell-prompt refusal", err)
	}
	// a refused send leaves no send-back lock, so B's next message to A is not taken for an answer
	if err := ws.AgentPromptCommand(context.Background(), wshrpc.CommandAgentPromptData{BlockId: agentsBlockB, Text: "go on"}); err == nil || !strings.Contains(err.Error(), "back at its shell prompt") {
		t.Fatalf("agent prompt: err = %v, want a shell-prompt refusal", err)
	}
	if len(*sent) != 0 {
		t.Fatalf("a refused send delivered %+v", *sent)
	}
	if _, err := ws.AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockC)}); err == nil {
		t.Fatal("the second send was not refused")
	}
	if _, err := ws.AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "hi", FromORef: blockORef(agentsBlockC)}); err != nil || len(*sent) != 1 {
		t.Fatalf("a send to a live agent: err = %v, deliveries %+v", err, *sent)
	}
}

// the shell reading runs only for a typed delivery: a block with a stream, or none running, is never read
func TestLoadPromptBlockReadsTheShellOnlyForATypedDelivery(t *testing.T) {
	ctx := context.Background()
	_, stored := insertLeadTab(t, ctx)
	old := shellHoldsNothing
	t.Cleanup(func() { shellHoldsNothing = old })
	shellHoldsNothing = func(string) bool { t.Error("read the shell of a block with no running controller"); return true }
	if pb, err := loadPromptBlock(ctx, stored); err != nil || pb.AgentGone {
		t.Fatalf("stored block with no controller: %+v, %v; want no shell reading", pb, err)
	}
}

// what an asking agent waits on the user for: an open ask is a question, a waiting status with no ask is a question or
// a permission prompt (the status does not say which)
func TestAgentOpenPromptNamesWhatTheAgentWaitsOn(t *testing.T) {
	cases := []struct {
		name    string
		state   string
		openAsk bool
		want    string
	}{
		{"an open ask", baseds.AgentState_Asking, true, "question"},
		{"an open ask over a Notification", baseds.AgentState_Waiting, true, "question"},
		{"an asking status", baseds.AgentState_Asking, false, "question"},
		{"a dialog with no ask", baseds.AgentState_Waiting, false, "question or a permission prompt"},
	}
	for _, c := range cases {
		tf := agentFacts(agentsTabA, "a", agentsBlockA, "claude", c.state)
		tf.OpenAsk = c.openAsk
		rows := buildAgentRoster(&agentRosterFacts{Tabs: []agentTabFacts{tf}})
		if len(rows) != 1 {
			t.Fatalf("%s: rows = %+v", c.name, rows)
		}
		if got := agentOpenPrompt(&rows[0]); got != c.want {
			t.Errorf("%s: agentOpenPrompt = %q, want %q", c.name, got, c.want)
		}
	}
}

// a send into an agent showing a permission prompt goes over the control stream like one into a question, and
// counts as joining its turn: the target was not at its prompt
func TestAgentsSendToAPermissionPromptOverAStream(t *testing.T) {
	facts := threeAgents()
	facts.Tabs[1].Status.State = baseds.AgentState_Waiting
	facts.Tabs[1].HasStream = true
	sent := scriptAgents(t, facts)
	rtn, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
	if err != nil || !rtn.MidTurn || len(*sent) != 1 {
		t.Fatalf("rtn = %+v, err = %v, deliveries = %d; want a mid-turn send delivered once", rtn, err, len(*sent))
	}
}

func TestAgentPromptDeliversTheTextBare(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	ws := &WshServer{}
	if err := ws.AgentPromptCommand(context.Background(), wshrpc.CommandAgentPromptData{BlockId: agentsBlockB, Text: "  look at x.png\r\n"}); err != nil {
		t.Fatal(err)
	}
	want := []agentsDelivery{{agentsBlockB, "look at x.png"}}
	if len(*sent) != 1 || (*sent)[0] != want[0] {
		t.Fatalf("delivered %+v, want %+v", *sent, want)
	}
	for _, data := range []wshrpc.CommandAgentPromptData{{BlockId: agentsBlockB, Text: " \n"}, {Text: "hi"}} {
		if err := ws.AgentPromptCommand(context.Background(), data); err == nil {
			t.Errorf("%+v: want a refusal", data)
		}
	}
	if len(*sent) != 1 {
		t.Errorf("a refused prompt delivered %+v", (*sent)[1:])
	}
}

func TestAgentPromptRefusesABlockNoTerminalCanTake(t *testing.T) {
	const missing = "d0000000-0000-4000-8000-000000000004"
	facts := threeAgents()
	facts.Tabs[1].ShellRunning = false // design: stored, no controller, no stream
	facts.Tabs[2].ShellRunning, facts.Tabs[2].HasStream = false, true
	sent := scriptAgents(t, facts)
	ws := &WshServer{}
	for _, tc := range []struct {
		blockId, want string
	}{
		{missing, "no longer exists"},
		{agentsBlockB, "no live terminal"},
	} {
		err := ws.AgentPromptCommand(context.Background(), wshrpc.CommandAgentPromptData{BlockId: tc.blockId, Text: "go on"})
		if err == nil || !strings.Contains(err.Error(), tc.blockId) || !strings.Contains(err.Error(), tc.want) || !strings.Contains(err.Error(), "nothing was sent") {
			t.Errorf("block %s: err = %v, want a %q refusal naming it and saying nothing was sent", tc.blockId, err, tc.want)
		}
	}
	if len(*sent) != 0 {
		t.Fatalf("a refused prompt delivered %+v", *sent)
	}
	for _, blockId := range []string{agentsBlockA, agentsBlockC} { // running controller; stream only
		if err := ws.AgentPromptCommand(context.Background(), wshrpc.CommandAgentPromptData{BlockId: blockId, Text: "go on"}); err != nil {
			t.Errorf("block %s: %v", blockId, err)
		}
	}
	want := []agentsDelivery{{agentsBlockA, "go on"}, {agentsBlockC, "go on"}}
	if len(*sent) != 2 || (*sent)[0] != want[0] || (*sent)[1] != want[1] {
		t.Errorf("delivered %+v, want %+v", *sent, want)
	}
}

func TestLoadPromptBlockReadsTheStore(t *testing.T) {
	ctx := context.Background()
	_, stored := insertLeadTab(t, ctx)
	if pb, err := loadPromptBlock(ctx, stored); err != nil || pb != (promptBlock{Stored: true}) {
		t.Errorf("stored block with no controller: %+v, %v; want stored and not live", pb, err)
	}
	if pb, err := loadPromptBlock(ctx, "d0000000-0000-4000-8000-000000000005"); err != nil || pb.Stored {
		t.Errorf("missing block: %+v, %v; want not stored", pb, err)
	}
}

func TestAgentsSendDeliversAndLocksSendBack(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	ws := &WshServer{}
	ctx := context.Background()
	before := time.Now().UnixMilli()

	// a path opens with a slash and is no command: it goes, inside the envelope
	rtn, err := ws.AgentsSendCommand(ctx, wshrpc.CommandAgentsSendData{Tab: "bbbb2", Text: "  /d/work/cache.md has the stale cache  ", FromORef: blockORef(agentsBlockA)})
	if err != nil {
		t.Fatal(err)
	}
	if rtn.TabId != agentsTabB || rtn.SentTs < before {
		t.Errorf("reply = %+v", rtn)
	}
	if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockB {
		t.Fatalf("deliveries = %+v, want one to block %s", *sent, agentsBlockB)
	}
	text := (*sent)[0].text
	if !agentmsg.IsAgentMessage(text) || strings.HasPrefix(text, "/") {
		t.Errorf("delivered text is not an enveloped agent message: %q", text)
	}
	for _, part := range []string{"review lead", agentsTabA, "/d/work/cache.md has the stale cache"} {
		if !strings.Contains(text, part) {
			t.Errorf("delivered text %q lacks %q", text, part)
		}
	}

	back := wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "thanks", FromORef: blockORef(agentsBlockB)}
	if _, err := ws.AgentsSendCommand(ctx, back); err == nil || !strings.Contains(err.Error(), "wsh agents read") {
		t.Fatalf("send back in the same turn: err = %v", err)
	}
	// a third agent is not locked out of either
	if _, err := ws.AgentsSendCommand(ctx, wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "fyi", FromORef: blockORef(agentsBlockC)}); err != nil {
		t.Errorf("send from an uninvolved agent: %v", err)
	}
	if len(*sent) != 2 {
		t.Fatalf("deliveries = %d, want 2", len(*sent))
	}

	// a working report does not end the turn; the idle one does
	for _, state := range []string{baseds.AgentState_Working, baseds.AgentState_Idle} {
		oref := blockORef(agentsBlockB)
		publishEvent(ctx, wps.WaveEvent{
			Event:  wps.Event_AgentStatus,
			Scopes: []string{oref},
			Data:   baseds.AgentStatusData{ORef: oref, State: state, Agent: "claude", Ts: time.Now().UnixMilli()},
		})
		_, err := ws.AgentsSendCommand(ctx, back)
		if state == baseds.AgentState_Working && err == nil {
			t.Fatal("send back accepted while the turn is still running")
		}
		if state == baseds.AgentState_Idle && err != nil {
			t.Fatalf("send back after the turn ended: %v", err)
		}
	}
	if len(*sent) != 3 || (*sent)[2].blockId != agentsBlockA {
		t.Errorf("deliveries = %+v, want a third to block %s", *sent, agentsBlockA)
	}
}

func TestAgentsSendMidTurn(t *testing.T) {
	cases := []struct {
		name    string
		state   string
		openAsk bool
		midTurn bool
	}{
		{"idle", baseds.AgentState_Idle, false, false},
		{"working", baseds.AgentState_Working, false, true},
		// over the stream the message joins the turn and leaves the question's dialog alone
		{"asking with a stream", baseds.AgentState_Asking, true, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			facts := threeAgents()
			facts.Tabs[1].Status.State = c.state
			facts.Tabs[1].OpenAsk = c.openAsk
			facts.Tabs[1].HasStream = true
			sent := scriptAgents(t, facts)
			rtn, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)})
			if err != nil {
				t.Fatal(err)
			}
			if rtn.MidTurn != c.midTurn || len(*sent) != 1 {
				t.Errorf("midturn = %v, deliveries = %d; want %v and 1", rtn.MidTurn, len(*sent), c.midTurn)
			}
		})
	}
}

// the send-back lock is recorded before an awake agent is handed the message, so its answer cannot beat the record
func TestAgentsSendLocksBeforeDelivering(t *testing.T) {
	scriptAgents(t, threeAgents())
	var lockedAtDelivery []bool
	swap(t, &deliverAgentMessage, func(blockId, text string) {
		lockedAtDelivery = append(lockedAtDelivery, agentmsg.SendBackLocked(blockId, agentsBlockA))
	})
	if _, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "hi", FromORef: blockORef(agentsBlockA)}); err != nil {
		t.Fatal(err)
	}
	if len(lockedAtDelivery) != 1 || !lockedAtDelivery[0] {
		t.Errorf("send-back locked at delivery = %v, want the one delivery to find it set", lockedAtDelivery)
	}
}

func TestAgentsRead(t *testing.T) {
	tpath := filepath.Join(t.TempDir(), "session.jsonl")
	lines := []string{
		`{"type":"user","timestamp":"2026-10-06T09:59:00.000Z","message":{"content":"do it"}}`,
		`{"type":"assistant","timestamp":"2026-10-06T10:00:00.000Z","message":{"content":[{"type":"text","text":"first"}]}}`,
		`{"type":"assistant","timestamp":"2026-10-06T10:05:00.000Z","message":{"content":[{"type":"text","text":"all done"}]}}`,
	}
	if err := os.WriteFile(tpath, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	facts := threeAgents()
	facts.Tabs[0].Status.TranscriptPath = tpath
	// no status path and no session id: nothing says where this one's transcript is
	facts.Tabs[1].Status.State = baseds.AgentState_Working
	scriptAgents(t, facts)
	ws := &WshServer{}

	rtn, err := ws.AgentsReadCommand(context.Background(), wshrpc.CommandAgentsReadData{Tab: "aaaa"})
	if err != nil {
		t.Fatal(err)
	}
	wantTs := time.Date(2026, 10, 6, 10, 5, 0, 0, time.UTC).UnixMilli()
	if rtn.TabId != agentsTabA || rtn.State != wshrpc.AgentsState_Working || rtn.Answer != "all done" || rtn.AnswerTs != wantTs {
		t.Errorf("read = %+v, want the last answer at %d", rtn, wantTs)
	}

	rtn, err = ws.AgentsReadCommand(context.Background(), wshrpc.CommandAgentsReadData{Tab: agentsTabB})
	if err != nil {
		t.Fatalf("read with no transcript path: %v", err)
	}
	if rtn.TabId != agentsTabB || rtn.State != wshrpc.AgentsState_Working || rtn.Answer != "" || rtn.AnswerTs != 0 {
		t.Errorf("read with no transcript path = %+v, want an empty answer with the state", rtn)
	}

	// the block's recorded path is used when the status carries none
	blockTranscriptMeta = func(_ context.Context, blockId string) (string, error) {
		if blockId != agentsBlockB {
			t.Errorf("transcript meta read for block %s", blockId)
		}
		return tpath, nil
	}
	if rtn, err = ws.AgentsReadCommand(context.Background(), wshrpc.CommandAgentsReadData{Tab: agentsTabB}); err != nil || rtn.Answer != "all done" {
		t.Errorf("read through the block's meta = %+v, %v", rtn, err)
	}

	if _, err = ws.AgentsReadCommand(context.Background(), wshrpc.CommandAgentsReadData{Tab: "bbbb"}); err == nil || !strings.Contains(err.Error(), "matches several") {
		t.Errorf("ambiguous read: err = %v", err)
	}
}

// an agent's side pane is the same agent: wsh run there is locked as the tab's agent block is
func TestAgentsSendBackLockCoversEveryBlockOfTheTab(t *testing.T) {
	const sideBlock = "a0000000-0000-4000-8000-0000000000aa"
	facts := threeAgents()
	facts.Tabs[0].Tab.BlockIds = append(facts.Tabs[0].Tab.BlockIds, sideBlock)
	sent := scriptAgents(t, facts)
	ws := &WshServer{}
	ctx := context.Background()

	if _, err := ws.AgentsSendCommand(ctx, wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "hi", FromORef: blockORef(agentsBlockB)}); err != nil {
		t.Fatal(err)
	}
	back := wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: "thanks", FromORef: blockORef(sideBlock)}
	if _, err := ws.AgentsSendCommand(ctx, back); err == nil || !strings.Contains(err.Error(), "wsh agents read") {
		t.Fatalf("send back from the tab's second block: err = %v", err)
	}
	// and a send from the side pane locks its target against the agent block
	agentmsg.TurnEnded(agentsBlockA)
	if _, err := ws.AgentsSendCommand(ctx, wshrpc.CommandAgentsSendData{Tab: agentsTabC, Text: "hi", FromORef: blockORef(sideBlock)}); err != nil {
		t.Fatal(err)
	}
	if !agentmsg.SendBackLocked(agentsBlockC, agentsBlockA) {
		t.Error("a send from the second block did not lock its target against the tab's agent block")
	}
	if len(*sent) != 2 {
		t.Errorf("deliveries = %d, want 2", len(*sent))
	}
}

// a reporter that scopes its status to the tab ends the turn as a block-scoped one does
func TestAgentsTabScopedStatusOpensSendBack(t *testing.T) {
	// an oref only parses with a uuid in it
	const piTab = "c0000000-0000-4000-8000-0000000000cc"
	facts := threeAgents()
	facts.Tabs[2].Tab.OID = piTab
	scriptAgents(t, facts)
	ws := &WshServer{}
	ctx := context.Background()
	if _, err := ws.AgentsSendCommand(ctx, wshrpc.CommandAgentsSendData{Tab: piTab, Text: "hi", FromORef: blockORef(agentsBlockA)}); err != nil {
		t.Fatal(err)
	}
	back := wshrpc.CommandAgentsSendData{Tab: agentsTabA, Text: "thanks", FromORef: blockORef(agentsBlockC)}
	if _, err := ws.AgentsSendCommand(ctx, back); err == nil {
		t.Fatal("send back accepted while the turn is still running")
	}
	oref := waveobj.MakeORef(waveobj.OType_Tab, piTab).String()
	publishEvent(ctx, wps.WaveEvent{
		Event:  wps.Event_AgentStatus,
		Scopes: []string{oref},
		Data:   baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Idle, Agent: "pi", Ts: time.Now().UnixMilli()},
	})
	if _, err := ws.AgentsSendCommand(ctx, back); err != nil {
		t.Fatalf("send back after a tab-scoped idle: %v", err)
	}
}

func TestPublishEventDropsAnOvertakenStatus(t *testing.T) {
	ctx := context.Background()
	oref := blockORef("b0000000-0000-4000-8000-00000000057a")
	publish := func(state string, ts int64) string {
		publishEvent(ctx, wps.WaveEvent{
			Event:   wps.Event_AgentStatus,
			Scopes:  []string{oref},
			Persist: 1,
			Data:    baseds.AgentStatusData{ORef: oref, State: state, Agent: "claude", Ts: ts},
		})
		var last baseds.AgentStatusData
		for _, ev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, oref, 1) {
			if err := utilfn.ReUnmarshal(&last, ev.Data); err != nil {
				t.Fatal(err)
			}
		}
		return last.State
	}
	now := time.Now().UnixMilli()
	if got := publish(baseds.AgentState_Idle, now); got != baseds.AgentState_Idle {
		t.Fatalf("retained = %q, want idle", got)
	}
	// a background hook that started before the turn ended and got through after it
	if got := publish(baseds.AgentState_Working, now-500); got != baseds.AgentState_Idle {
		t.Fatalf("a late working replaced the idle after it: retained = %q", got)
	}
	// the same instant is not older: two reports in one millisecond both land
	if got := publish(baseds.AgentState_Waiting, now); got != baseds.AgentState_Waiting {
		t.Fatalf("retained = %q, want waiting", got)
	}
	// far older than any hook can lag is a clock that stepped back, and status must not freeze on it
	if got := publish(baseds.AgentState_Working, now-staleStatusWindowMs-1); got != baseds.AgentState_Working {
		t.Fatalf("a report after a clock step was dropped: retained = %q", got)
	}
}

// run dca34385: a tool hook that started after the lead's Stop reported working, and the engine held the
// run-finished wake for 15 minutes, until the human's next turn ended
func TestPublishEventDropsAToolReportAfterItsTurnEnded(t *testing.T) {
	ctx := context.Background()
	const block = "b0000000-0000-4000-8000-00000000057b"
	oref := blockORef(block)
	now := time.Now().UnixMilli()
	publish := func(state, hook string, ts int64) string {
		publishEvent(ctx, wps.WaveEvent{
			Event:   wps.Event_AgentStatus,
			Scopes:  []string{oref},
			Persist: 1,
			Data:    baseds.AgentStatusData{ORef: oref, State: state, Hook: hook, Agent: "claude", Ts: ts},
		})
		// what the wake adapter reads for the lead
		return orchestrate.LatestAgentStatus(block, "").State
	}
	publish(baseds.AgentState_Idle, baseds.AgentHook_Stop, now)
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PostToolUse, now+2500); got != baseds.AgentState_Idle {
		t.Fatalf("a tool report after the turn's Stop reopened it: state = %q, want idle", got)
	}
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PreToolUse, now+2600); got != baseds.AgentState_Idle {
		t.Fatalf("a tool report after the turn's Stop reopened it: state = %q, want idle", got)
	}
	// a prompt opens the next turn, and its tools report working again
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_UserPromptSubmit, now+3000); got != baseds.AgentState_Working {
		t.Fatalf("state = %q after a prompt, want working", got)
	}
	// an auto-compaction mid-turn reads idle, and the turn's next tool takes it back to working
	publish(baseds.AgentState_Idle, baseds.AgentHook_SessionStart, now+4000)
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PostToolUse, now+5000); got != baseds.AgentState_Working {
		t.Fatalf("a tool after a mid-turn compaction: state = %q, want working", got)
	}
	// a permission prompt is not the turn's end: the tool runs once it is granted
	publish(baseds.AgentState_Waiting, baseds.AgentHook_Notification, now+6000)
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PostToolUse, now+7000); got != baseds.AgentState_Working {
		t.Fatalf("a tool after a permission prompt: state = %q, want working", got)
	}
	// an idle from a reporter that names no hook (the mod's turn end, a process exit) ends the turn too
	publish(baseds.AgentState_Idle, "", now+8000)
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PreToolUse, now+9000); got != baseds.AgentState_Idle {
		t.Fatalf("a tool report after an unnamed idle: state = %q, want idle", got)
	}
}

// 2026-11-16: a session forked off the tab's (moved to the background) worked on while the first session's Stop was the
// tab's last report. Its tool reports were dropped as out of turn, so the tab's status stayed on the first session's
// transcript: the sleep loop read that one's cache and sent a compaction every 10 minutes, and the Sleep resumed it.
func TestPublishEventTakesAnotherSessionsToolReportAfterAStop(t *testing.T) {
	ctx := context.Background()
	const block = "b0000000-0000-4000-8000-00000000057c"
	oref := blockORef(block)
	now := time.Now().UnixMilli()
	first, fork := `C:\p\0cc4f466.jsonl`, `C:\p\37f08c74.jsonl`
	publish := func(state, hook, transcript string, ts int64) baseds.AgentStatusData {
		publishEvent(ctx, wps.WaveEvent{
			Event:   wps.Event_AgentStatus,
			Scopes:  []string{oref},
			Persist: 1,
			Data: baseds.AgentStatusData{
				ORef: oref, State: state, Hook: hook, Agent: "claude", TranscriptPath: transcript, Ts: ts,
			},
		})
		return orchestrate.LatestAgentStatus(block, "")
	}
	publish(baseds.AgentState_Idle, baseds.AgentHook_Stop, first, now)
	// the same session's late tool report is still out of turn
	if got := publish(baseds.AgentState_Working, baseds.AgentHook_PreToolUse, first, now+1000); got.State != baseds.AgentState_Idle {
		t.Fatalf("the first session's tool report after its Stop: state = %q, want idle", got.State)
	}
	// the fork's is a turn of its own, and the status follows its transcript
	got := publish(baseds.AgentState_Working, baseds.AgentHook_PreToolUse, fork, now+2000)
	if got.State != baseds.AgentState_Working || got.TranscriptPath != fork {
		t.Fatalf("the fork's tool report: state %q on %q, want working on the fork's transcript", got.State, got.TranscriptPath)
	}
}

func TestAgentsSendMarksNoticeOwed(t *testing.T) {
	type write struct {
		blockId string
		meta    waveobj.MetaMapType
	}
	// a parent (working: it sends from inside its own turn), its worker (idle) and an agent that is neither
	world := func(t *testing.T, workerState string) (*[]agentsDelivery, *[]write, *error) {
		t.Helper()
		parent := agentFacts(agentsTabA, "parent", agentsBlockA, "claude", baseds.AgentState_Working)
		worker := agentFacts(agentsTabB, "scout", agentsBlockB, "claude", workerState)
		worker.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}
		stranger := agentFacts(agentsTabC, "other", agentsBlockC, "claude", baseds.AgentState_Working)
		sent := scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{parent, worker, stranger}})
		var writes []write
		var failWith error
		swap(t, &updateBlockMeta, func(_ context.Context, blockId string, meta waveobj.MetaMapType) error {
			if failWith != nil {
				return failWith
			}
			writes = append(writes, write{blockId, meta})
			return nil
		})
		return sent, &writes, &failWith
	}
	send := func(from, to string) (*wshrpc.CommandAgentsSendRtnData, error) {
		return (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: to, Text: "check the flaky test", FromORef: blockORef(from)})
	}

	t.Run("the parent's send marks the turn", func(t *testing.T) {
		sent, writes, _ := world(t, baseds.AgentState_Idle)
		before := time.Now().UnixMilli()
		if _, err := send(agentsBlockA, agentsTabB); err != nil {
			t.Fatal(err)
		}
		after := time.Now().UnixMilli()
		if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockB {
			t.Fatalf("deliveries = %+v, want one to the worker's block", *sent)
		}
		if len(*writes) != 1 || (*writes)[0].blockId != agentsBlockB || len((*writes)[0].meta) != 1 {
			t.Fatalf("writes = %+v, want agent:noticeowed alone on the worker's block", *writes)
		}
		at, ok := (*writes)[0].meta[waveobj.MetaKey_AgentNoticeOwed].(int64)
		if !ok || at < before || at > after {
			t.Fatalf("agent:noticeowed = %v, want the send's time in [%d, %d]", (*writes)[0].meta[waveobj.MetaKey_AgentNoticeOwed], before, after)
		}
	})

	t.Run("a send from anyone else marks nothing", func(t *testing.T) {
		sent, writes, _ := world(t, baseds.AgentState_Idle)
		if _, err := send(agentsBlockC, agentsTabB); err != nil {
			t.Fatal(err)
		}
		if len(*sent) != 1 || len(*writes) != 0 {
			t.Fatalf("a stranger's send: deliveries %+v, writes %+v, want a delivery and no mark", *sent, *writes)
		}
	})

	t.Run("a worker's send to its parent marks nothing", func(t *testing.T) {
		sent, writes, _ := world(t, baseds.AgentState_Idle)
		if _, err := send(agentsBlockB, agentsTabA); err != nil {
			t.Fatal(err)
		}
		if len(*sent) != 1 || len(*writes) != 0 {
			t.Fatalf("the worker's send up: deliveries %+v, writes %+v, want a delivery and no mark", *sent, *writes)
		}
	})

	t.Run("a turn the person types marks nothing", func(t *testing.T) {
		sent, writes, _ := world(t, baseds.AgentState_Idle)
		if _, err := (&WshServer{}).AgentsAssignCommand(context.Background(), wshrpc.CommandAgentsAssignData{Tab: agentsTabB, Text: "do the other thing"}); err != nil {
			t.Fatal(err)
		}
		if len(*sent) != 1 || len(*writes) != 0 {
			t.Fatalf("a typed job: deliveries %+v, writes %+v, want a delivery and no mark", *sent, *writes)
		}
	})

	t.Run("a send that was refused marks nothing", func(t *testing.T) {
		sent, writes, _ := world(t, baseds.AgentState_Asking) // a question open, and no stream to carry the answer
		if _, err := send(agentsBlockA, agentsTabB); err == nil {
			t.Fatal("a send to an asking worker went through")
		}
		if len(*sent) != 0 || len(*writes) != 0 {
			t.Fatalf("a refused send: deliveries %+v, writes %+v, want neither", *sent, *writes)
		}
	})

	t.Run("a mark that cannot be written is said, and says not to send again", func(t *testing.T) {
		sent, writes, failWith := world(t, baseds.AgentState_Idle)
		*failWith = errors.New("the store is down")
		_, err := send(agentsBlockA, agentsTabB)
		if err == nil || !strings.Contains(err.Error(), "do not send it again") || !strings.Contains(err.Error(), "wsh agents wait bbbb2222") ||
			!strings.Contains(err.Error(), "the store is down") {
			t.Fatalf("err = %v, want one naming the store's error, not to resend, and wsh agents wait <tab>", err)
		}
		if len(*sent) != 1 || len(*writes) != 0 {
			t.Fatalf("deliveries %+v, writes %+v, want the message delivered once", *sent, *writes)
		}
	})
}

const (
	// a design with one guess left: the pane's Approve says "Confirm 1 guess"
	unsettledDesign = `{"v":1,"title":"Lag alerts","parts":[{"id":"a","title":"A","state":"yours"},{"id":"b","title":"B","state":"guess"}]}`
	settledDesign   = `{"v":1,"title":"Lag alerts","parts":[{"id":"a","title":"A","state":"yours"},{"id":"b","title":"B","state":"yours"}]}`
)

// approveWorld is the three agents with the design agent's tab (agentsTabB) attached to a brainstorm.json holding
// design, or to no file when design is "".
func approveWorld(t *testing.T, design string) (sent *[]agentsDelivery, file string) {
	t.Helper()
	facts := threeAgents()
	if design != "" {
		file = filepath.Join(t.TempDir(), "brainstorm.json")
		if err := os.WriteFile(file, []byte(design), 0o644); err != nil {
			t.Fatal(err)
		}
		facts.Tabs[1].Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_SessionBrainstorm: file}
	}
	return scriptAgents(t, facts), file
}

func sendApprove(text string) error {
	_, err := (&WshServer{}).AgentsSendCommand(context.Background(), wshrpc.CommandAgentsSendData{Tab: agentsTabB, Text: text, FromORef: blockORef(agentsBlockA)})
	return err
}

func TestAgentsSendRefusesAnUnsettledApprove(t *testing.T) {
	sent, file := approveWorld(t, unsettledDesign)
	err := sendApprove(brainstormcheck.LineApproved)
	if err == nil {
		t.Fatal("an approve to a design with a guess left went through")
	}
	for _, want := range []string{"EC-NOT-SETTLED", `"design"`, file, "Confirm 1 guess", `send "brainstorm: approved" again`, "nothing was sent"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("err = %q, want it to contain %q", err, want)
		}
	}
	if len(*sent) != 0 {
		t.Errorf("deliveries = %+v, want none", *sent)
	}
	// a refused send records nothing, so the design agent's answer is not shut out
	if agentmsg.SendBackLocked(agentsBlockB, agentsBlockA) {
		t.Error("the refused send locked the design agent's reply")
	}
	// the line is what is held, not how it is typed
	if err := sendApprove("  brainstorm: approved \n"); err == nil || !strings.Contains(err.Error(), "EC-NOT-SETTLED") {
		t.Errorf("an approve with spaces around it: err = %v, want EC-NOT-SETTLED", err)
	}
}

func TestAgentsSendDeliversASettledApprove(t *testing.T) {
	sent, _ := approveWorld(t, settledDesign)
	if err := sendApprove(brainstormcheck.LineApproved); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockB || !strings.Contains((*sent)[0].text, brainstormcheck.LineApproved) {
		t.Errorf("deliveries = %+v, want the approve line delivered once to block %s", *sent, agentsBlockB)
	}
}

// the pane's own rule ran for a tab it could check; the line passes where Arc has nothing to check it against
func TestAgentsSendApproveSendsAsTodayWhenThereIsNoDesignToCheck(t *testing.T) {
	t.Run("a tab with no brainstorm attached", func(t *testing.T) {
		sent, _ := approveWorld(t, "")
		if err := sendApprove(brainstormcheck.LineApproved); err != nil || len(*sent) != 1 {
			t.Errorf("err = %v, deliveries = %d, want the line delivered", err, len(*sent))
		}
	})
	t.Run("a brainstorm file that cannot be read", func(t *testing.T) {
		sent, file := approveWorld(t, unsettledDesign)
		if err := os.Remove(file); err != nil {
			t.Fatal(err)
		}
		if err := sendApprove(brainstormcheck.LineApproved); err != nil || len(*sent) != 1 {
			t.Errorf("err = %v, deliveries = %d, want the line delivered", err, len(*sent))
		}
	})
	t.Run("any other message", func(t *testing.T) {
		sent, _ := approveWorld(t, unsettledDesign)
		if err := sendApprove("brainstorm: approved, but look at part b first"); err != nil || len(*sent) != 1 {
			t.Errorf("err = %v, deliveries = %d, want the message delivered", err, len(*sent))
		}
	})
}

// a design the pane would show an error for is no design to approve: the refusal says what is wrong with it
func TestAgentsSendApproveRefusesADesignThePaneCannotParse(t *testing.T) {
	sent, file := approveWorld(t, `{"v":1,"title":"Lag alerts"`)
	err := sendApprove(brainstormcheck.LineApproved)
	if err == nil {
		t.Fatal("an approve to an unparseable design went through")
	}
	for _, want := range []string{"EC-NOT-SETTLED", file, "not valid JSON", "nothing was sent"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("err = %q, want it to contain %q", err, want)
		}
	}
	if len(*sent) != 0 {
		t.Errorf("deliveries = %+v, want none", *sent)
	}
}
