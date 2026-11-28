// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// claudeTurn is an assistant line of a claude transcript: a text answer at ts, from a request that carried the context
// tokens it names (input 10, 90000 read from the cache and 5000 written to it: 95,010).
const claudeTurn = `{"type":"assistant","timestamp":"2026-10-06T10:00:00.000Z","message":{"content":[{"type":"text","text":"ship it"}],"usage":{"input_tokens":10,"cache_read_input_tokens":90000,"cache_creation_input_tokens":5000}}}`

// claudeSmallTurn is claudeTurn from a smaller conversation: 40,010 tokens of context.
const claudeSmallTurn = `{"type":"assistant","timestamp":"2026-10-06T10:00:00.000Z","message":{"content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":10,"cache_read_input_tokens":40000,"cache_creation_input_tokens":0}}}`

func TestLiveAgentLinkSeatStates(t *testing.T) {
	asking := agentFacts(agentsTabA, "asker", agentsBlockA, "claude", baseds.AgentState_Working)
	asking.OpenAsk = true
	cases := []struct {
		name  string
		facts agentTabFacts
		want  string
	}{
		{"idle", agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Idle), council.SeatIdle},
		// a permission prompt or another dialog: a typed turn would land in it, so the seat is not sent into
		{"waiting in a dialog reads asking", agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Waiting), council.SeatAsking},
		{"working", agentFacts(agentsTabA, "a", agentsBlockA, "pi", baseds.AgentState_Working), council.SeatWorking},
		{"asking by its status", agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Asking), council.SeatAsking},
		{"asking by an open question", asking, council.SeatAsking},
		{"sleeping", sleepingClaude(time.Now()), council.SeatSleeping},
		{"a state it does not know is working", agentFacts(agentsTabA, "a", agentsBlockA, "claude", "compacting"), council.SeatWorking},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{c.facts}})
			got, err := liveAgentLink{}.Seat(context.Background(), agentsTabA)
			if err != nil || got.State != c.want {
				t.Errorf("Seat = %+v, %v, want state %q", got, err, c.want)
			}
		})
	}
}

func TestLiveAgentLinkSeatGone(t *testing.T) {
	exited := agentFacts(agentsTabB, "exited", agentsBlockB, "claude", baseds.AgentState_Idle)
	exited.ShellRunning = false
	codex := agentFacts(agentsTabC, "codex", agentsBlockC, "codex", baseds.AgentState_Idle)
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{
		agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Idle), exited, codex,
	}})
	for _, tab := range []string{"no-such-tab", agentsTabB, agentsTabC} {
		got, err := liveAgentLink{}.Seat(context.Background(), tab)
		if err != nil || got.State != council.SeatGone {
			t.Errorf("Seat(%s) = %+v, %v, want a gone seat and no error", tab, got, err)
		}
	}
	// the other two calls cannot act on a gone seat
	if err := (liveAgentLink{}).Send(context.Background(), "no-such-tab", "hi"); !errors.Is(err, errNoSeat) {
		t.Errorf("Send to a gone seat = %v, want errNoSeat", err)
	}
	if _, _, err := (liveAgentLink{}).LastAnswer(context.Background(), "no-such-tab"); !errors.Is(err, errNoSeat) {
		t.Errorf("LastAnswer of a gone seat = %v, want errNoSeat", err)
	}
	// a read of the roster that fails is not a gone seat
	boom := errors.New("store down")
	swap(t, &loadAgentRosterFacts, func(context.Context) (*agentRosterFacts, error) { return nil, boom })
	if _, err := (liveAgentLink{}).Seat(context.Background(), agentsTabA); !errors.Is(err, boom) {
		t.Errorf("Seat with the roster unreadable = %v, want the failure", err)
	}
}

func TestLiveAgentLinkOnlyClaudeAndPiSit(t *testing.T) {
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{
		agentFacts(agentsTabA, "antigravity", agentsBlockA, "agy", baseds.AgentState_Idle),
		agentFacts(agentsTabB, "claude", agentsBlockB, "claude", baseds.AgentState_Idle),
		agentFacts(agentsTabC, "pi", agentsBlockC, "pi", baseds.AgentState_Idle),
	}})
	ctx := context.Background()
	link := liveAgentLink{}
	if st, err := link.Seat(ctx, agentsTabA); err == nil || errors.Is(err, errNoSeat) || !strings.Contains(err.Error(), "only claude and pi") {
		t.Errorf("Seat of an agy tab = %+v, %v, want a refusal that is not a gone seat", st, err)
	}
	if err := link.Send(ctx, agentsTabA, "hi"); err == nil || !strings.Contains(err.Error(), "only claude and pi") {
		t.Errorf("Send to an agy tab = %v, want the refusal", err)
	}
	if _, _, err := link.LastAnswer(ctx, agentsTabA); err == nil || !strings.Contains(err.Error(), "only claude and pi") {
		t.Errorf("LastAnswer of an agy tab = %v, want the refusal", err)
	}
	for _, tab := range []string{agentsTabB, agentsTabC} {
		if st, err := link.Seat(ctx, tab); err != nil || st.State != council.SeatIdle {
			t.Errorf("Seat(%s) = %+v, %v, want it seated", tab, st, err)
		}
	}
}

func TestLiveAgentLinkSeatContext(t *testing.T) {
	tpath := writeTranscript(t, "session", claudeTurn)
	claude := agentFacts(agentsTabA, "claude", agentsBlockA, "claude", baseds.AgentState_Idle)
	claude.Status.TranscriptPath = tpath
	busy := agentFacts(agentsTabB, "busy", agentsBlockB, "claude", baseds.AgentState_Working)
	busy.Status.TranscriptPath = tpath
	pi := agentFacts(agentsTabC, "pi", agentsBlockC, "pi", baseds.AgentState_Idle)
	pi.Status.TranscriptPath = tpath
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{claude, busy, pi}})

	reads := 0
	real := readTranscriptEnd
	swap(t, &readTranscriptEnd, func(path string, max int64) ([]string, error) { reads++; return real(path, max) })

	ctx := context.Background()
	if st, _ := (liveAgentLink{}).Seat(ctx, agentsTabA); st.Context != 95_010 {
		t.Errorf("idle claude seat context = %d, want the 95,010 tokens its last request carried", st.Context)
	}
	if reads != 1 {
		t.Errorf("transcript reads = %d, want one", reads)
	}
	if st, _ := (liveAgentLink{}).Seat(ctx, agentsTabB); st.Context != 0 || reads != 1 {
		t.Errorf("working seat context = %d after %d reads, want it left unread", st.Context, reads)
	}
	if st, _ := (liveAgentLink{}).Seat(ctx, agentsTabC); st.Context != 0 || reads != 1 {
		t.Errorf("pi seat context = %d after %d reads, want 0: its transcript carries no such figure here", st.Context, reads)
	}

	// no transcript, or one that cannot be read, is an unknown context and no failure
	claude.Status.TranscriptPath = ""
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{claude}})
	if st, err := (liveAgentLink{}).Seat(ctx, agentsTabA); err != nil || st.Context != 0 || st.State != council.SeatIdle {
		t.Errorf("seat with no transcript = %+v, %v, want idle and an unknown context", st, err)
	}
	claude.Status.TranscriptPath = "no-such-file.jsonl"
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{claude}})
	if st, err := (liveAgentLink{}).Seat(ctx, agentsTabA); err != nil || st.Context != 0 {
		t.Errorf("seat with an unreadable transcript = %+v, %v, want an unknown context and no failure", st, err)
	}
}

// a seat reports the directory its agent works in (the session's own, not its project's) and, while the agent is on a
// tool, the roster's tool line
func TestCouncilAgentLinkSeatCwdAndActivity(t *testing.T) {
	worktree := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Working)
	worktree.ProjectPath = "/work/main-checkout"
	worktree.Status.Cwd = "/work/main-checkout/.claude/worktrees/t-3"
	worktree.Status.Detail = "reading seat.go"

	between := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Working) // PostToolUse: working, no tool
	idleStale := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Idle)
	idleStale.Status.Detail = "reading seat.go"
	asking := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Asking)
	asking.Status.Detail = "AskUserQuestion"
	unknownCwd := agentFacts(agentsTabA, "a", agentsBlockA, "pi", baseds.AgentState_Working)
	unknownCwd.Status.Cwd = ""
	unknownCwd.Status.Detail = "running go test ./pkg/council"
	spread := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Working)
	spread.Status.Detail = "  running go test\n\t./pkg/council  "
	long := agentFacts(agentsTabA, "a", agentsBlockA, "claude", baseds.AgentState_Working)
	long.Status.Detail = "running " + strings.Repeat("é", 200)
	slept := sleepingClaude(time.Now())
	slept.Status.Cwd = ""
	slept.Status.Detail = "reading seat.go"
	applySleepMeta(&slept, waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_AgentSleeping: float64(slept.Sleeping), waveobj.MetaKey_CmdCwd: "/work/slept"})

	cases := []struct {
		name          string
		facts         agentTabFacts
		cwd, activity string
	}{
		{"the session's own directory and its tool", worktree, "/work/main-checkout/.claude/worktrees/t-3", "reading seat.go"},
		{"between two tools, none", between, "/work/a", ""},
		{"a seat at rest has no tool", idleStale, "/work/a", ""},
		{"a seat with a question open has no tool", asking, "/work/a", ""},
		{"a directory nobody reported is empty", unknownCwd, "", "running go test ./pkg/council"},
		{"the tool line is one line", spread, "/work/a", "running go test ./pkg/council"},
		{"a long tool line is cut", long, "/work/a", "running " + strings.Repeat("é", seatActivityMax-len([]rune("running "))-1) + "…"},
		{"a sleeping seat keeps its block's directory", slept, "/work/slept", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{c.facts}})
			got, err := liveAgentLink{}.Seat(context.Background(), agentsTabA)
			if err != nil || got.Cwd != c.cwd || got.Activity != c.activity {
				t.Errorf("Seat = %+v, %v, want cwd %q and activity %q", got, err, c.cwd, c.activity)
			}
		})
	}

	// a gone seat reports neither
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{worktree}})
	if got, err := (liveAgentLink{}).Seat(context.Background(), "no-such-tab"); err != nil || got != (council.AgentSeatState{State: council.SeatGone}) {
		t.Errorf("Seat of a gone tab = %+v, %v, want only the state", got, err)
	}
}

func TestCouncilAgentSeatsResolve(t *testing.T) {
	lead := agentFacts(agentsTabA, "review lead", agentsBlockA, "claude", baseds.AgentState_Idle)
	lead.Status.TranscriptPath = writeTranscript(t, "lead", claudeTurn)
	design := agentFacts(agentsTabB, "design", agentsBlockB, "claude", baseds.AgentState_Idle)
	design.Status.TranscriptPath = writeTranscript(t, "design", claudeSmallTurn)
	design.ProjectPath = "/work/website" // a tab from another project than its neighbours is seated like any other
	scout := agentFacts(agentsTabC, "scout", agentsBlockC, "pi", baseds.AgentState_Idle)
	scout.Status.TranscriptPath = writeTranscript(t, "scout", claudeTurn)
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{lead, design, scout}})

	loads, reads := 0, 0
	loadScripted, readReal := loadAgentRosterFacts, readTranscriptEnd
	swap(t, &loadAgentRosterFacts, func(ctx context.Context) (*agentRosterFacts, error) { loads++; return loadScripted(ctx) })
	swap(t, &readTranscriptEnd, func(path string, max int64) ([]string, error) { reads++; return readReal(path, max) })

	// a unique prefix, an id, the same tab by its prefix and by its id again, and one more tab
	got, err := councilAgentSeats(context.Background(), []string{"bbbb3", agentsTabA, "aaaa", " " + agentsTabB + " ", agentsTabA})
	if err != nil {
		t.Fatal(err)
	}
	want := []council.CouncilExpert{
		{Id: "agent-" + agentsTabC, Name: "scout", Agent: agentsTabC, Harness: "pi", Transcript: scout.Status.TranscriptPath},
		{Id: "agent-" + agentsTabA, Name: "review lead", Agent: agentsTabA, Harness: "claude", Context: 95_010, Transcript: lead.Status.TranscriptPath},
		{Id: "agent-" + agentsTabB, Name: "design", Agent: agentsTabB, Harness: "claude", Context: 40_010, Transcript: design.Status.TranscriptPath},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("seats = %+v, want %+v: in the order named, a tab named twice once, with the name, harness, context and session of each", got, want)
	}
	if loads != 1 {
		t.Errorf("roster reads = %d, want one for all the names", loads)
	}
	if reads != 2 {
		t.Errorf("transcript reads = %d, want one for each claude seat (a pi seat's figure is not read, a tab named twice once)", reads)
	}

	// no tab named, no seat and no read of the roster
	if got, err := councilAgentSeats(context.Background(), nil); err != nil || got != nil || loads != 1 {
		t.Errorf("seats of no tabs = %+v, %v after %d roster reads, want none and no read", got, err, loads)
	}
}

func TestCouncilAgentSeatsRefuseAndList(t *testing.T) {
	lead := agentFacts(agentsTabA, "review lead", agentsBlockA, "claude", baseds.AgentState_Idle)
	lead.Status.Title = "Build the shaper"
	design := agentFacts(agentsTabB, "design", agentsBlockB, "claude", baseds.AgentState_Idle)
	design.Status.Title = strings.Repeat("w", 100)
	scout := agentFacts(agentsTabC, "scout", agentsBlockC, "pi", baseds.AgentState_Idle)
	agy := agentFacts("dddd4444-tab", "antigravity", "d0000000-0000-4000-8000-000000000004", "agy", baseds.AgentState_Idle)
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{lead, design, scout, agy}})

	cases := []struct {
		name string
		tabs []string
		want []string
	}{
		{"an id that is no tab", []string{"zzzz"}, []string{`"zzzz"`, "not a live agent session"}},
		{"a prefix that matches two tabs", []string{"bbbb"}, []string{`"bbbb"`, "matches several", agentsTabB, agentsTabC}},
		{"a harness a council cannot seat", []string{"dddd4444"}, []string{"dddd4444-tab", "runs agy", "only claude and pi"}},
		{"one bad name fails the others too", []string{agentsTabA, "zzzz", agentsTabB}, []string{`"zzzz"`}},
		{"a blank name", []string{agentsTabA, " "}, []string{"a tab id is required"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			seats, err := councilAgentSeats(context.Background(), c.tabs)
			if err == nil {
				t.Fatalf("seats = %+v, want the call to fail", seats)
			}
			if seats != nil {
				t.Errorf("seats = %+v with the failure, want none", seats)
			}
			for _, part := range c.want {
				if !strings.Contains(err.Error(), part) {
					t.Errorf("error %q lacks %q", err, part)
				}
			}
			// after the reason, the live claude and pi tabs: short id, project and title, in tab id order
			_, list, ok := strings.Cut(err.Error(), "live claude and pi tabs:\n")
			if !ok {
				t.Fatalf("error %q does not list the live tabs", err)
			}
			lines := strings.Split(list, "\n")
			if len(lines) != 3 {
				t.Fatalf("listed %d tabs %q, want the three claude and pi ones, not the agy tab", len(lines), lines)
			}
			for i, short := range []string{"aaaa1111", "bbbb2222", "bbbb3333"} {
				if !strings.HasPrefix(lines[i], "  "+short) {
					t.Errorf("line %d = %q, want the tab %s", i, lines[i], short)
				}
			}
			if !strings.Contains(lines[0], "review lead") || !strings.HasSuffix(lines[0], "Build the shaper") {
				t.Errorf("first line = %q, want the project and the title after the id", lines[0])
			}
			// a title is cut to a row, as wsh agents list cuts it
			if strings.Count(lines[1], "w") != seatTitleMax-1 || !strings.HasSuffix(lines[1], "…") {
				t.Errorf("second line = %q, want its title cut to %d characters", lines[1], seatTitleMax)
			}
		})
	}

	// a roster that cannot be read is that failure, not a tab that is not live
	boom := errors.New("store down")
	swap(t, &loadAgentRosterFacts, func(context.Context) (*agentRosterFacts, error) { return nil, boom })
	if _, err := councilAgentSeats(context.Background(), []string{agentsTabA}); !errors.Is(err, boom) || strings.Contains(err.Error(), "live claude and pi tabs") {
		t.Errorf("seats with the roster unreadable = %v, want the failure alone", err)
	}

	// with no live claude or pi tab, the list says so
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{agy}})
	if _, err := councilAgentSeats(context.Background(), []string{agentsTabA}); err == nil || !strings.HasSuffix(err.Error(), "live claude and pi tabs:\n  none") {
		t.Errorf("seats with only an agy tab live = %v, want the list to say none", err)
	}
}

func TestLiveAgentLinkSendDeliversTheCouncilsEnvelope(t *testing.T) {
	sent := scriptAgents(t, threeAgents())
	ctx := context.Background()
	if err := (liveAgentLink{}).Send(ctx, agentsTabB, "  Round 2: what do you think?\n"); err != nil {
		t.Fatal(err)
	}
	if len(*sent) != 1 || (*sent)[0].blockId != agentsBlockB {
		t.Fatalf("deliveries = %+v, want one to block %s", *sent, agentsBlockB)
	}
	text := (*sent)[0].text
	if !agentmsg.IsAgentMessage(text) || !strings.Contains(text, `"council"`) || !strings.HasSuffix(text, "\nRound 2: what do you think?") {
		t.Errorf("delivered %q, want an agent message from the council that carries the trimmed turn", text)
	}
	// nobody sent it, so no agent is locked out of answering by message
	for _, block := range []string{agentsBlockA, agentsBlockB, agentsBlockC} {
		for _, other := range []string{agentsBlockA, agentsBlockB, agentsBlockC} {
			if agentmsg.SendBackLocked(block, other) {
				t.Errorf("block %s is locked from messaging %s after a council turn", block, other)
			}
		}
	}

	if err := (liveAgentLink{}).Send(ctx, agentsTabB, " \n"); err == nil {
		t.Error("an empty turn was sent")
	}
	asking := threeAgents()
	asking.Tabs[1].OpenAsk = true
	sent = scriptAgents(t, asking)
	if err := (liveAgentLink{}).Send(ctx, agentsTabB, "hi"); err == nil || !strings.Contains(err.Error(), "question open") {
		t.Errorf("Send into a question with no stream = %v, want the refusal agents send gives", err)
	}
	if len(*sent) != 0 {
		t.Errorf("a refused turn delivered %+v", *sent)
	}
}

func TestLiveAgentLinkSendWakesASleepingSeat(t *testing.T) {
	w := newSleepWorld(t, sleepingMeta(time.Now()))
	w.install(&agentRosterFacts{Tabs: []agentTabFacts{sleepingClaude(time.Now())}})
	w.status = func(int) baseds.AgentStatusData { return readyStatus() }

	if err := (liveAgentLink{}).Send(context.Background(), agentsTabA, "tabs, not spaces"); err != nil {
		t.Fatal(err)
	}
	if w.resyncs != 1 {
		t.Errorf("restarts = %d, want the turn to wake the agent", w.resyncs)
	}
	got := w.deliveries()
	if len(got) != 1 || got[0].blockId != agentsBlockA || !strings.Contains(got[0].text, "tabs, not spaces") {
		t.Fatalf("delivered %+v, want the envelope to the woken agent once", got)
	}

	// an agent that does not come back fails the turn
	dead := newSleepWorld(t, sleepingMeta(time.Now()))
	dead.install(&agentRosterFacts{Tabs: []agentTabFacts{sleepingClaude(time.Now())}})
	dead.exited = func() (bool, int) { return true, 1 }
	if err := (liveAgentLink{}).Send(context.Background(), agentsTabA, "hi"); err == nil {
		t.Error("a turn sent to an agent that did not wake reported success")
	}
	if len(dead.deliveries()) != 0 {
		t.Errorf("delivered %+v, want nothing", dead.deliveries())
	}
}

func TestLiveAgentLinkLastAnswer(t *testing.T) {
	tpath := writeTranscript(t, "session", claudeTurn)
	answered := agentFacts(agentsTabA, "answered", agentsBlockA, "claude", baseds.AgentState_Idle)
	answered.Status.TranscriptPath = tpath
	fresh := agentFacts(agentsTabB, "fresh", agentsBlockB, "claude", baseds.AgentState_Idle)
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{answered, fresh}})

	text, ts, err := (liveAgentLink{}).LastAnswer(context.Background(), agentsTabA)
	wantTs := time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC).UnixMilli()
	if err != nil || text != "ship it" || ts != wantTs {
		t.Errorf("LastAnswer = %q, %d, %v, want the transcript's last answer at %d", text, ts, err, wantTs)
	}
	// no transcript path says nothing yet: no answer, and no failure
	if text, ts, err = (liveAgentLink{}).LastAnswer(context.Background(), agentsTabB); err != nil || text != "" || ts != 0 {
		t.Errorf("LastAnswer with no transcript = %q, %d, %v, want none", text, ts, err)
	}
}

// a seat reads idle at its Claude Stop before the turn's last reply may be in the transcript (wshserver_turnend.go): the
// council takes the answer once the turn's end is there, not the line the agent wrote before its last tool call
func TestLiveAgentLinkLastAnswerWaitsForTheStopFlush(t *testing.T) {
	swap(t, &stopFlushPoll, time.Millisecond)
	hook := time.Now()
	early := "Final residual + structure check:"
	final := "Verified clean: tags balanced, no residual of the problem strings."
	tpath := writeTranscript(t, "session", claudeLine(t, "agent", early, hook.Add(-2*time.Second).UnixMilli()))
	seat := agentFacts(agentsTabA, "seat", agentsBlockA, "claude", baseds.AgentState_Idle)
	seat.Status.TranscriptPath, seat.Status.Hook, seat.Status.Ts = tpath, baseds.AgentHook_Stop, hook.UnixMilli()
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{seat}})

	real, reads := readTranscriptEnd, 0
	swap(t, &readTranscriptEnd, func(p string, max int64) ([]string, error) {
		lines, err := real(p, max)
		if reads++; reads == 1 {
			f, ferr := os.OpenFile(tpath, os.O_APPEND|os.O_WRONLY, 0)
			if ferr != nil {
				t.Fatal(ferr)
			}
			f.WriteString(claudeLine(t, "agent", final, hook.Add(-30*time.Millisecond).UnixMilli()) + "\n" +
				tsLine("system", "turn_duration", hook.Add(300*time.Millisecond)) + "\n")
			f.Close()
		}
		return lines, err
	})

	text, _, err := (liveAgentLink{}).LastAnswer(context.Background(), agentsTabA)
	if err != nil || text != final {
		t.Fatalf("LastAnswer at the Stop = %q, %v, want the turn's last reply %q", text, err, final)
	}
}

// Transcript is the session a live seat's tab runs; Holder finds the tab that runs a session (its path cleaned), among
// the tabs a council can seat, for a seat whose own tab closed
func TestLiveAgentLinkTranscriptAndHolder(t *testing.T) {
	reopened := agentFacts(agentsTabA, "notes", agentsBlockA, "claude", baseds.AgentState_Idle)
	reopened.Status.TranscriptPath = writeTranscript(t, "notes", claudeTurn)
	codex := agentFacts(agentsTabC, "codex", agentsBlockC, "codex", baseds.AgentState_Idle)
	codex.Status.TranscriptPath = writeTranscript(t, "codex", claudeTurn)
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{reopened, codex}})
	ctx := context.Background()

	if got, err := (liveAgentLink{}).Transcript(ctx, agentsTabA); err != nil || got != reopened.Status.TranscriptPath {
		t.Errorf("Transcript = %q, %v, want the tab's session %q", got, err, reopened.Status.TranscriptPath)
	}
	if got, err := (liveAgentLink{}).Transcript(ctx, agentsTabB); err != nil || got != "" {
		t.Errorf("Transcript of a gone tab = %q, %v, want none and no failure", got, err)
	}
	dir, base := filepath.Split(reopened.Status.TranscriptPath)
	uncleaned := filepath.Join(dir, "sub") + string(filepath.Separator) + ".." + string(filepath.Separator) + base
	// a council synced from another computer names the session by that machine's path; the file name is the same here
	otherMachine := "/Users/me/.claude/projects/-Users-me-notes/" + base
	for _, tpath := range []string{reopened.Status.TranscriptPath, uncleaned, otherMachine} {
		if got, err := (liveAgentLink{}).Holder(ctx, tpath); err != nil || got != agentsTabA {
			t.Errorf("Holder(%q) = %q, %v, want the tab that runs it", tpath, got, err)
		}
	}
	for _, tpath := range []string{codex.Status.TranscriptPath, "/no/such/session.jsonl", ""} {
		if got, err := (liveAgentLink{}).Holder(ctx, tpath); err != nil || got != "" {
			t.Errorf("Holder(%q) = %q, %v, want no tab: a codex tab cannot sit, an unknown session has none", tpath, got, err)
		}
	}
}

// the AgentCaller over the real link: the turn is delivered, the agent works on it, and its transcript gains the answer
func TestLiveAgentLinkCarriesAnAgentCallerTurn(t *testing.T) {
	tpath := writeTranscript(t, "session", claudeTurn)
	scriptAgents(t, &agentRosterFacts{})
	var mu sync.Mutex
	state, delivered := baseds.AgentState_Idle, ""
	swap(t, &loadAgentRosterFacts, func(context.Context) (*agentRosterFacts, error) {
		mu.Lock()
		defer mu.Unlock()
		tf := agentFacts(agentsTabA, "Witness", agentsBlockA, "claude", state)
		tf.Status.TranscriptPath = tpath
		return &agentRosterFacts{Tabs: []agentTabFacts{tf}}, nil
	})
	swap(t, &deliverAgentMessage, func(blockId, text string) {
		mu.Lock()
		delivered, state = text, baseds.AgentState_Working
		mu.Unlock()
		go func() {
			time.Sleep(15 * time.Millisecond)
			answer := `{"type":"assistant","timestamp":"` + time.Now().UTC().Format("2006-01-02T15:04:05.000Z") +
				`","message":{"content":[{"type":"text","text":"the turn's answer"}],"usage":{"input_tokens":10,"cache_read_input_tokens":95000,"cache_creation_input_tokens":5000}}}` + "\n"
			f, err := os.OpenFile(tpath, os.O_APPEND|os.O_WRONLY, 0)
			if err == nil {
				_, err = f.WriteString(answer)
				f.Close()
			}
			if err != nil {
				t.Errorf("appending the agent's answer: %v", err)
			}
			mu.Lock()
			state = baseds.AgentState_Idle
			mu.Unlock()
		}()
	})

	caller := council.AgentCaller{Link: liveAgentLink{}, BusyCap: time.Second, TurnCap: 5 * time.Second, Poll: time.Millisecond}
	res, err := caller.Call(context.Background(), council.CallReq{Expert: council.CouncilExpert{Name: "Witness", Agent: agentsTabA}, Prompt: "Round 1"})
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if res.Text != "the turn's answer" {
		t.Errorf("text = %q, want the answer the agent gave to the turn, not the one from before it", res.Text)
	}
	if res.Tokens != 5_000 {
		t.Errorf("tokens = %d, want the 5,000 its context grew over the turn", res.Tokens)
	}
	if !strings.Contains(delivered, "Round 1") {
		t.Errorf("delivered %q, want the prompt", delivered)
	}
}
