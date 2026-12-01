// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	agentsTestTabA = "aaaaaaaa-1111-4111-8111-111111111111"
	agentsTestTabB = "bbbbbbbb-2222-4222-8222-222222222222"
	agentsTestTabC = "cccccccc-3333-4333-8333-333333333333"
	agentsTestRun  = "0f9e8d7c-6b5a-4433-8221-100000000000"
)

func agentsTestRoster() []wshrpc.AgentInfo {
	return []wshrpc.AgentInfo{
		{TabId: agentsTestTabA, Name: "design lead", ProjectPath: `C:\work\arc`, Project: "arc", RunId: agentsTestRun, Harness: "claude", State: wshrpc.AgentsState_Idle},
		{TabId: agentsTestTabB, Name: "scratch", ProjectPath: `C:\work\arc\pkg`, Project: "arc", Harness: "pi", State: wshrpc.AgentsState_Working},
		{TabId: agentsTestTabC, Name: "siem", ProjectPath: `C:\work\arc-siem`, Project: "arc-siem", Harness: "claude", State: wshrpc.AgentsState_Asking},
	}
}

// the projects wsh knows in these tests: every roster row above is in one
var agentsTestProjects = []string{`C:\work\arc`, `C:\work\arc-siem`}

func agentsTabIds(rows []wshrpc.AgentInfo) []string {
	ids := []string{}
	for _, r := range rows {
		ids = append(ids, r.TabId)
	}
	return ids
}

func TestAgentsListLines(t *testing.T) {
	lines := agentsListLines(agentsTestRoster(), false, "", 0, agentsTestProjects)
	want := [][]string{
		{"aaaaaaaa", "design", "lead", "arc", "0f9e8d7c", "claude", "idle", "-"},
		{"bbbbbbbb", "scratch", "arc", "-", "pi", "working", "-"},
		{"cccccccc", "siem", "arc-siem", "-", "claude", "asking", "-"},
	}
	if len(lines) != len(want) {
		t.Fatalf("got %d lines, want %d: %q", len(lines), len(want), lines)
	}
	for i, line := range lines {
		if got := strings.Fields(line); !reflect.DeepEqual(got, want[i]) {
			t.Errorf("line %d = %q, want fields %q", i, line, want[i])
		}
	}
}

func TestAgentsListEmptyRoster(t *testing.T) {
	if got := agentsListLines(nil, false, "", 0, agentsTestProjects); !reflect.DeepEqual(got, []string{"no live agents"}) {
		t.Errorf("unfiltered empty roster = %q", got)
	}
	got := agentsListLines(nil, true, "", 0, agentsTestProjects)
	if len(got) != 1 || !strings.Contains(got[0], "no live agents") || !strings.Contains(got[0], "wsh agents list --all") {
		t.Errorf("filtered empty roster = %q, want one line naming --all", got)
	}
}

// two sessions of one project once read as the same row ("waveterm waveterm - claude"), and a message for a
// worktree's session went to the human's own session in the main checkout
func TestAgentsListLinesTellSessionsOfOneProjectApart(t *testing.T) {
	long := strings.Repeat("word ", 30)
	rows := []wshrpc.AgentInfo{
		{TabId: agentsTestTabA, Name: "waveterm", ProjectPath: `C:\work\arc`, Project: "arc", Harness: "claude", State: wshrpc.AgentsState_Working, Cwd: `C:\work\arc`, Title: "Explore improvement areas"},
		{TabId: agentsTestTabB, Name: "waveterm", ProjectPath: `C:\work\arc`, Project: "arc", Harness: "claude", State: wshrpc.AgentsState_Idle, Cwd: `C:\work\arc\.claude\worktrees\bench`, Title: "Benchmark\nsonnet workers"},
		{TabId: agentsTestTabC, Name: "waveterm", ProjectPath: `C:\work\arc`, Project: "arc", RunId: agentsTestRun, Harness: "claude", State: wshrpc.AgentsState_Working, Cwd: `C:\wt\0f9e8d7c-t-1`, Title: long},
	}
	lines := agentsListLines(rows, true, agentsTestTabA, 0, agentsTestProjects)
	if len(lines) != 3 {
		t.Fatalf("got %d lines, want 3: %q", len(lines), lines)
	}
	want := []string{
		"working  -  " + agentsSelfMark + " Explore improvement areas",
		"idle     .claude/worktrees/bench  Benchmark sonnet workers",
		`working  C:\wt\0f9e8d7c-t-1`,
	}
	for i, w := range want {
		if norm := strings.Join(strings.Fields(lines[i]), " "); !strings.Contains(norm, strings.Join(strings.Fields(w), " ")) {
			t.Errorf("line %d = %q, want it to hold %q", i, lines[i], w)
		}
	}
	if strings.Contains(lines[1], agentsSelfMark) || strings.Contains(lines[2], agentsSelfMark) {
		t.Errorf("only the caller's own row is marked: %q", lines)
	}
	if !strings.HasSuffix(lines[2], "…") || len([]rune(lines[2])) > 200 {
		t.Errorf("a long title is cut to one short row: %q", lines[2])
	}
}

func TestAgentsListProjectFilter(t *testing.T) {
	roster := agentsTestRoster()
	cases := []struct {
		name    string
		project string
		want    []string
	}{
		// the registry and git spell the same path differently; arc-siem shares a name prefix and is outside
		{"inside the caller's project", "C:/work/arc", []string{agentsTestTabA, agentsTestTabB}},
		{"no agent in the caller's project", `C:\work\other`, []string{}},
		{"caller in no project", "", []string{agentsTestTabA, agentsTestTabB, agentsTestTabC}},
	}
	for _, tc := range cases {
		if got, _ := agentsInProject(roster, tc.project, agentsTestProjects); !reflect.DeepEqual(agentsTabIds(got), tc.want) {
			t.Errorf("%s: kept %q, want %q", tc.name, agentsTabIds(got), tc.want)
		}
	}
}

// A session in a folder that is no project (a person's agent opened in a scratch folder) is in every project's list,
// marked, since no project's list would show it otherwise; another project's agents are left out and counted, and the
// list ends with how to see them.
func TestAgentsListKeepsAgentsInNoProject(t *testing.T) {
	scratchTab := "dddddddd-4444-4444-8444-444444444444"
	roster := append(agentsTestRoster(), wshrpc.AgentInfo{
		TabId: scratchTab, Name: "probe", ProjectPath: `C:\tmp\teamprobe`, Project: "teamprobe", Harness: "claude", State: wshrpc.AgentsState_Idle,
	})
	kept, hidden := agentsInProject(roster, "C:/work/arc", agentsTestProjects)
	if got := agentsTabIds(kept); !reflect.DeepEqual(got, []string{agentsTestTabA, agentsTestTabB, scratchTab}) || hidden != 1 {
		t.Fatalf("kept %q, hidden %d; want arc's two and the scratch one, arc-siem's hidden", got, hidden)
	}
	lines := agentsListLines(kept, true, "", hidden, agentsTestProjects)
	if len(lines) != 4 {
		t.Fatalf("got %d lines, want 3 rows and the hint: %q", len(lines), lines)
	}
	if !strings.Contains(lines[2], "teamprobe "+agentsNoProjectMark) || strings.Contains(lines[0], agentsNoProjectMark) {
		t.Errorf("only the scratch row is marked as in no project: %q", lines)
	}
	if want := "1 more in other projects; " + agentsAllProjectsTip; lines[3] != want {
		t.Errorf("last line = %q, want %q", lines[3], want)
	}
	// none of the caller's own: still the scratch agent, and the hint
	kept, hidden = agentsInProject(roster, `C:\work\other`, append(agentsTestProjects, `C:\work\other`))
	if got := agentsTabIds(kept); !reflect.DeepEqual(got, []string{scratchTab}) || hidden != 3 {
		t.Errorf("from another project: kept %q, hidden %d; want the scratch agent and 3 hidden", got, hidden)
	}
	if got := agentsListLines(nil, true, "", 2, agentsTestProjects); len(got) != 1 || !strings.Contains(got[0], "2 more in other projects") {
		t.Errorf("an empty filtered list with hidden agents = %q, want the count", got)
	}
	// --all with the projects unread marks nothing
	if got := agentsListLines(roster, false, "", 0, nil); strings.Contains(strings.Join(got, "\n"), agentsNoProjectMark) {
		t.Errorf("unknown projects mark no row: %q", got)
	}
}

func TestAgentsListJSON(t *testing.T) {
	none, _ := agentsInProject(nil, "C:/work/arc", agentsTestProjects)
	empty, err := json.Marshal(none)
	if err != nil || string(empty) != "[]" {
		t.Fatalf("no rows marshals to %s (%v), want []", empty, err)
	}
	kept, _ := agentsInProject(agentsTestRoster(), "C:/work/arc", agentsTestProjects)
	b, err := json.Marshal(kept)
	if err != nil {
		t.Fatal(err)
	}
	var rows []map[string]any
	if err := json.Unmarshal(b, &rows); err != nil {
		t.Fatalf("not a JSON array: %v", err)
	}
	if len(rows) != 2 {
		t.Fatalf("got %d rows, want 2", len(rows))
	}
	want := map[string]any{
		"tabid": agentsTestTabA, "name": "design lead", "projectpath": `C:\work\arc`, "project": "arc",
		"runid": agentsTestRun, "harness": "claude", "state": "idle",
	}
	if !reflect.DeepEqual(rows[0], want) {
		t.Errorf("row = %v, want %v", rows[0], want)
	}
}

func TestAgentsSendText(t *testing.T) {
	dir := t.TempDir()
	write := func(name, body string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	filled, blank := write("msg.md", "from the file\n"), write("blank.md", " \n\t\n")
	cases := []struct {
		name    string
		args    []string
		file    string
		want    string
		wantErr string
	}{
		{name: "argument only", args: []string{"do the thing"}, want: "do the thing"},
		{name: "file only", file: filled, want: "from the file\n"},
		{name: "both", args: []string{"do the thing"}, file: filled, wantErr: "one of them"},
		{name: "neither", wantErr: "one of them"},
		{name: "blank argument", args: []string{"  "}, wantErr: "empty"},
		{name: "blank file", file: blank, wantErr: "empty"},
		{name: "missing file", file: filepath.Join(dir, "nope.md"), wantErr: "reading --file"},
	}
	for _, tc := range cases {
		got, err := agentsSendText(tc.args, tc.file)
		if tc.wantErr != "" {
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Errorf("%s: err = %v, want one containing %q", tc.name, err, tc.wantErr)
			}
			continue
		}
		if err != nil || got != tc.want {
			t.Errorf("%s: got %q, %v; want %q", tc.name, got, err, tc.want)
		}
	}
}

func TestAgentsSendTextLines(t *testing.T) {
	started := agentsSendLines(&wshrpc.CommandAgentsSendRtnData{TabId: agentsTestTabA})
	joined := agentsSendLines(&wshrpc.CommandAgentsSendRtnData{TabId: agentsTestTabA, MidTurn: true})
	if !strings.Contains(started[0], "aaaaaaaa") || !strings.Contains(started[0], "started a turn") {
		t.Errorf("idle target: %q", started)
	}
	if !strings.Contains(joined[0], "joined") {
		t.Errorf("mid-turn target: %q", joined)
	}
	if started[len(started)-1] != "read the answer with: wsh agents read aaaaaaaa" {
		t.Errorf("read line: %q", started)
	}
}

const agentsTestSentTs = int64(1_000_000)

// agentsWaitScript runs agentsWait over scripted reads (the last one repeats) with a clock that only
// sleeping moves, and reports how many reads it took
func agentsWaitScript(t *testing.T, timeout time.Duration, reads ...wshrpc.CommandAgentsReadRtnData) (*wshrpc.CommandAgentsReadRtnData, int, error) {
	t.Helper()
	return agentsWaitScriptSent(t, &wshrpc.CommandAgentsSendRtnData{TabId: agentsTestTabA, SentTs: agentsTestSentTs}, timeout, reads...)
}

func agentsWaitScriptSent(t *testing.T, sent *wshrpc.CommandAgentsSendRtnData, timeout time.Duration, reads ...wshrpc.CommandAgentsReadRtnData) (*wshrpc.CommandAgentsReadRtnData, int, error) {
	t.Helper()
	clock := time.UnixMilli(agentsTestSentTs)
	n := 0
	read := func() (*wshrpc.CommandAgentsReadRtnData, error) {
		r := reads[min(n, len(reads)-1)]
		r.TabId = agentsTestTabA
		n++
		return &r, nil
	}
	sleep := func(d time.Duration) {
		if d != agentsWaitPoll {
			t.Fatalf("slept %s, want the poll interval %s", d, agentsWaitPoll)
		}
		clock = clock.Add(d)
	}
	r, err := agentsWait(read, sleep, func() time.Time { return clock }, sent, timeout)
	return r, n, err
}

func TestAgentsWaitReturnsTheNewAnswer(t *testing.T) {
	r, n, err := agentsWaitScript(t, time.Minute,
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Working, Answer: "old", AnswerTs: agentsTestSentTs - 5},
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Working, Answer: "partial", AnswerTs: agentsTestSentTs + 5},
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Idle, Answer: "done", AnswerTs: agentsTestSentTs + 9},
	)
	if err != nil || n != 3 {
		t.Fatalf("reads = %d, err = %v; want 3 reads and no error", n, err)
	}
	if got := agentsWaitLines(r); !reflect.DeepEqual(got, []string{"done"}) {
		t.Errorf("printed %q, want the answer", got)
	}
}

func TestAgentsWaitKeepsWaitingOnAnOlderAnswer(t *testing.T) {
	// the target reads idle until it picks the message up, and its last answer is from before the send
	stale := wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Idle, Answer: "old", AnswerTs: agentsTestSentTs}
	r, n, err := agentsWaitScript(t, time.Minute, stale, stale,
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Idle, Answer: "new", AnswerTs: agentsTestSentTs + 1})
	if err != nil || n != 3 || r.Answer != "new" {
		t.Fatalf("reads = %d, answer = %+v, err = %v; want the third read's answer", n, r, err)
	}
}

func TestAgentsWaitEndsOnAsking(t *testing.T) {
	r, n, err := agentsWaitScript(t, time.Minute,
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Working},
		wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Asking, Answer: "old", AnswerTs: agentsTestSentTs - 5},
	)
	if err != nil || n != 2 {
		t.Fatalf("reads = %d, err = %v; want the wait to end on the second read", n, err)
	}
	lines := agentsWaitLines(r)
	if len(lines) != 1 || !strings.Contains(lines[0], "waiting on the user") || strings.Contains(lines[0], "old") {
		t.Errorf("printed %q, want one line saying the target waits on the user", lines)
	}
}

func TestAgentsWaitTimesOut(t *testing.T) {
	timeout := 3 * agentsWaitPoll
	r, n, err := agentsWaitScript(t, timeout, wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Working})
	if r != nil || err == nil {
		t.Fatalf("got %+v, %v; want a timeout error", r, err)
	}
	if !strings.Contains(err.Error(), "still working") || !strings.Contains(err.Error(), "wsh agents read aaaaaaaa") {
		t.Errorf("err = %v, want it to say the target is still working and how to read later", err)
	}
	if n != 4 {
		t.Errorf("reads = %d, want 4 (one at the start, one per poll until the timeout)", n)
	}
}

// a send that never started a turn left the target idle on its older answer, and --wait sat out the full
// timeout before saying anything
func TestAgentsWaitFailsFastWhenNoTurnStarts(t *testing.T) {
	stale := wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Idle, Answer: "old", AnswerTs: agentsTestSentTs}
	r, n, err := agentsWaitScript(t, 10*time.Minute, stale)
	if r != nil || err == nil || !strings.Contains(err.Error(), "did not start a turn") {
		t.Fatalf("got %+v, %v; want an error saying no turn started", r, err)
	}
	if want := int(orchestrate.WakeConfirmTimeout/agentsWaitPoll) + 1; n != want {
		t.Errorf("reads = %d, want %d (the gate is the engine's wake-confirm window, not the timeout)", n, want)
	}
}

func TestAgentsWaitStallGateOnlyBeforeATurnStarts(t *testing.T) {
	stale := wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Idle, Answer: "old", AnswerTs: agentsTestSentTs}
	// a send that joined a running turn: the target may read idle briefly between turns, and a timeout there
	// names the idle state it ended in
	joined := &wshrpc.CommandAgentsSendRtnData{TabId: agentsTestTabA, SentTs: agentsTestSentTs, MidTurn: true}
	if _, _, err := agentsWaitScriptSent(t, joined, 2*time.Minute, stale); err == nil || !strings.Contains(err.Error(), "is idle after") ||
		strings.Contains(err.Error(), "working") || !strings.Contains(err.Error(), "wsh agents read aaaaaaaa") {
		t.Errorf("mid-turn send: err = %v, want the plain timeout naming the idle state", err)
	}
	// a turn that started and is slow is not a stall
	working := wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Working, Answer: "old", AnswerTs: agentsTestSentTs}
	if _, _, err := agentsWaitScript(t, 2*time.Minute, stale, working); err == nil || !strings.Contains(err.Error(), "still working after") {
		t.Errorf("started turn: err = %v, want the plain timeout", err)
	}
	// a woken agent reads asleep until it reports in, which takes up to a minute: that is not a stall either
	asleep := wshrpc.CommandAgentsReadRtnData{State: wshrpc.AgentsState_Sleeping, Answer: "old", AnswerTs: agentsTestSentTs}
	if _, _, err := agentsWaitScript(t, 2*time.Minute, asleep, stale); err == nil || !strings.Contains(err.Error(), "is idle after") {
		t.Errorf("woken target: err = %v, want the plain timeout naming the idle state", err)
	}
}

// a permission prompt reads as asking (the server folds it in), so the printed line has to name it
func TestAgentsWaitNamesAPermissionPrompt(t *testing.T) {
	lines := agentsWaitLines(&wshrpc.CommandAgentsReadRtnData{TabId: agentsTestTabA, State: wshrpc.AgentsState_Asking})
	if len(lines) != 1 || !strings.Contains(lines[0], "a question or a permission prompt open") {
		t.Errorf("agentsWaitLines = %q, want the question or permission prompt named", lines)
	}
	list := func() ([]wshrpc.AgentInfo, error) {
		return []wshrpc.AgentInfo{{TabId: agentsTestTabA, Name: "design", State: wshrpc.AgentsState_Asking}}, nil
	}
	line, err := agentsWaitFor(list, func(time.Duration) { t.Fatal("slept on an asking agent") }, time.Now, agentsTestTabA, time.Minute)
	if err != nil || !strings.Contains(line, "a question or a permission prompt open") {
		t.Errorf("agentsWaitFor = %q, %v, want the question or permission prompt named", line, err)
	}
}

func TestAgentsWaitReturnsAReadError(t *testing.T) {
	boom := errors.New("is not a live agent session")
	read := func() (*wshrpc.CommandAgentsReadRtnData, error) { return nil, boom }
	sleep := func(time.Duration) { t.Fatal("slept after a failed read") }
	_, err := agentsWait(read, sleep, time.Now, &wshrpc.CommandAgentsSendRtnData{TabId: agentsTestTabA}, time.Minute)
	if !errors.Is(err, boom) {
		t.Errorf("err = %v, want the read's error as it came", err)
	}
}

func TestAgentsReadLines(t *testing.T) {
	answered := agentsReadLines(&wshrpc.CommandAgentsReadRtnData{TabId: agentsTestTabA, State: wshrpc.AgentsState_Idle, Answer: "line one\nline two", AnswerTs: 5})
	if !reflect.DeepEqual(answered, []string{"line one\nline two"}) {
		t.Errorf("with an answer: %q", answered)
	}
	none := agentsReadLines(&wshrpc.CommandAgentsReadRtnData{TabId: agentsTestTabA, State: wshrpc.AgentsState_Working})
	if len(none) != 1 || !strings.Contains(none[0], "has not answered yet") || !strings.Contains(none[0], "working") || !strings.Contains(none[0], "aaaaaaaa") {
		t.Errorf("without an answer: %q", none)
	}
}

// agentsWaitForScript runs agentsWaitFor over scripted rosters, one per poll, the last repeating; a nil roster is a
// failed list. It returns what it printed, how many lists it made, and its error.
func agentsWaitForScript(t *testing.T, tab string, timeout time.Duration, rosters ...[]wshrpc.AgentInfo) (string, int, error) {
	t.Helper()
	clock := time.UnixMilli(agentsTestSentTs)
	n := 0
	list := func() ([]wshrpc.AgentInfo, error) {
		r := rosters[min(n, len(rosters)-1)]
		n++
		if r == nil {
			return nil, errors.New("list failed")
		}
		return r, nil
	}
	sleep := func(d time.Duration) {
		if d != agentsWaitAgentPoll {
			t.Fatalf("slept %s, want the poll interval %s", d, agentsWaitAgentPoll)
		}
		clock = clock.Add(d)
	}
	line, err := agentsWaitFor(list, sleep, func() time.Time { return clock }, tab, timeout)
	return line, n, err
}

// agentsWithState is the test roster with tab's state set to state
func agentsWithState(tab, state string) []wshrpc.AgentInfo {
	rows := agentsTestRoster()
	for i := range rows {
		if rows[i].TabId == tab {
			rows[i].State = state
		}
	}
	return rows
}

func TestAgentsWaitForWaitsUntilTheTargetStopsWorking(t *testing.T) {
	line, n, err := agentsWaitForScript(t, "bbbbbbbb", 0, agentsTestRoster(), agentsTestRoster(),
		agentsWithState(agentsTestTabB, wshrpc.AgentsState_Idle))
	if err != nil || n != 3 {
		t.Fatalf("lists = %d, err = %v; want 3 lists and no error", n, err)
	}
	if line != "bbbbbbbb (scratch) stopped working: it is idle" {
		t.Errorf("printed %q", line)
	}
}

func TestAgentsWaitForEndsAtOnceOnATargetNotWorking(t *testing.T) {
	line, n, err := agentsWaitForScript(t, agentsTestTabA, 0, agentsTestRoster())
	if err != nil || n != 1 || !strings.Contains(line, "aaaaaaaa (design lead) stopped working") {
		t.Fatalf("line = %q, lists = %d, err = %v; want one list and the idle line", line, n, err)
	}
	line, _, _ = agentsWaitForScript(t, "cccc", 0, agentsTestRoster())
	if !strings.Contains(line, "waiting on the user") {
		t.Errorf("an asking target printed %q, want it to say it waits on the user", line)
	}
	line, _, _ = agentsWaitForScript(t, "bbbb", 0, agentsWithState(agentsTestTabB, wshrpc.AgentsState_Sleeping))
	if !strings.Contains(line, "asleep") {
		t.Errorf("a sleeping target printed %q, want it to say it is asleep", line)
	}
}

func TestAgentsWaitForEndsWhenTheTargetCloses(t *testing.T) {
	gone := agentsTestRoster()[:1]
	line, n, err := agentsWaitForScript(t, "bbbbbbbb", 0, agentsTestRoster(), gone)
	if err != nil || n != 2 || line != "bbbbbbbb (scratch) closed" {
		t.Fatalf("line = %q, lists = %d, err = %v; want the closed line on the second list", line, n, err)
	}
}

func TestAgentsWaitForNamesATabItCannotFind(t *testing.T) {
	if _, _, err := agentsWaitForScript(t, "ffff", 0, agentsTestRoster()); err == nil || !strings.Contains(err.Error(), "not a live agent") {
		t.Errorf("err = %v, want it to say the tab is not a live agent", err)
	}
	twins := append(agentsTestRoster(), wshrpc.AgentInfo{TabId: "bbbbbbbb-9999", Name: "twin", State: wshrpc.AgentsState_Working})
	if _, _, err := agentsWaitForScript(t, "bbbb", 0, twins); err == nil || !strings.Contains(err.Error(), "several") {
		t.Errorf("err = %v, want it to say the prefix matches several agents", err)
	}
	if _, _, err := agentsWaitForScript(t, "bbbb", 0, nil); err == nil {
		t.Error("a failed list returned no error")
	}
}

func TestAgentsWaitForTimesOut(t *testing.T) {
	line, n, err := agentsWaitForScript(t, "bbbbbbbb", 3*agentsWaitAgentPoll, agentsTestRoster())
	if err == nil || line != "" || !strings.Contains(err.Error(), "still working after") {
		t.Fatalf("line = %q, err = %v; want a timeout error", line, err)
	}
	if n != 4 {
		t.Errorf("lists = %d, want 4 (one at the start, one per poll until the timeout)", n)
	}
}

func TestAgentsUnparkLine(t *testing.T) {
	cases := []struct {
		asked            bool
		unparked, parked int
		want             string
	}{
		{false, 0, 0, "no sessions are parked"},
		{false, 0, 1517, "1517 sessions of ended runs are parked (--run <oid> or --all brings them back)"},
		{true, 12, 1505, "brought back 12 sessions, 1505 still parked"},
		{true, 0, 0, "brought back 0 sessions, 0 still parked"},
	}
	for _, c := range cases {
		if got := agentsUnparkLine(c.asked, c.unparked, c.parked); got != c.want {
			t.Errorf("agentsUnparkLine(%v, %d, %d) = %q, want %q", c.asked, c.unparked, c.parked, got, c.want)
		}
	}
}
