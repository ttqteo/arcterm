// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/boarddrawer"
	"github.com/wavetermdev/waveterm/pkg/boardstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// a drawing the drawer accepts: one text shape
	boardDrawing  = `{"title":"Auth flow","add":[{"type":"text","id":"s1","x":0,"y":0,"text":"login"}]}`
	boardQuestion = `{"question":true}`
)

// boardModel is the drawer's model, stubbed: it answers each run with reply and records what it was asked in.
type boardModel struct {
	mu    sync.Mutex
	calls []boarddrawer.Call
	cwds  []string
	reply func(c boarddrawer.Call) (string, error)
}

func (m *boardModel) run(ctx context.Context, cwd string, c boarddrawer.Call) (boarddrawer.Reply, error) {
	m.mu.Lock()
	m.calls = append(m.calls, c)
	m.cwds = append(m.cwds, cwd)
	reply := m.reply
	m.mu.Unlock()
	if reply == nil {
		return boarddrawer.Reply{Text: boardDrawing}, nil
	}
	text, err := reply(c)
	return boarddrawer.Reply{Text: text}, err
}

func (m *boardModel) prompts() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []string
	for _, c := range m.calls {
		out = append(out, c.Prompt)
	}
	return out
}

// boardWorld is a project with one live claude agent in it, a drawer whose model is stubbed, and what was typed into
// agents. Its project and ids are its own, so what other tests leave in the shared data dir never reaches it.
type boardWorld struct {
	t          *testing.T
	ctx        context.Context
	ws         *WshServer
	project    string
	path       string
	tab, block string
	transcript string
	facts      *agentRosterFacts
	typed      *[]agentsDelivery
	model      *boardModel
}

func newBoardWorld(t *testing.T) *boardWorld {
	t.Helper()
	w := &boardWorld{
		t: t, ctx: context.Background(), ws: &WshServer{},
		project: "board-" + uuid.NewString()[:8], path: t.TempDir(),
		tab: uuid.NewString(), block: uuid.NewString(), model: &boardModel{},
	}
	w.transcript = filepath.Join(t.TempDir(), "session.jsonl")
	tf := agentFacts(w.tab, "lead", w.block, "claude", baseds.AgentState_Idle)
	tf.ProjectPath, tf.Status.Cwd, tf.Status.TranscriptPath, tf.Status.SessionID = w.path, w.path, w.transcript, "sess-1"
	w.facts = &agentRosterFacts{
		Tabs:     []agentTabFacts{tf},
		Channels: []*waveobj.Channel{{OID: uuid.NewString(), Name: w.project, ProjectPath: w.path}},
	}
	w.typed = scriptAgents(t, w.facts)

	oldDrawer, oldForwards, oldRun, oldWait, oldTabOf := boardDrawer, boardForwards, boarddrawer.RunModel, boardDrawWait, findTabForBlock
	// `wsh board draw` waits for its turn to end, which the test's own ack ends: a 10 s wait can run out first on a
	// loaded machine, and the draw then comes back answering (TestBoardAgentDrawModelFlagReachesTheTurn, run e0dd0e5c)
	boardDrawer, boardForwards, boarddrawer.RunModel, boardDrawWait = newBoardDrawer(), &boardForwarder{}, w.model.run, time.Until(hangDeadline(t))
	// the world's one block sits in its one tab; any other block is not in the store
	findTabForBlock = func(_ context.Context, blockId string) (string, error) {
		for _, tf := range w.facts.Tabs {
			if tf.BlockId == blockId {
				return tf.Tab.OID, nil
			}
		}
		return "", errors.New("no such block")
	}
	t.Cleanup(func() {
		w.endTurns()
		boardForwards.work.Wait()
		boardDrawer, boardForwards, boarddrawer.RunModel, boardDrawWait, findTabForBlock = oldDrawer, oldForwards, oldRun, oldWait, oldTabOf
	})
	return w
}

// endTurns ends every turn the drawer still has on the world's boards, so none outlives the test: a turn's goroutine
// calls boarddrawer.RunModel, which the next test has pointed at its own model by then. A turn still in the model is
// stopped, a drawing nobody acked is acked as failed, and a request that waited behind either runs next and is ended
// the same way. It runs before the globals are put back, while the world's roster is still scripted.
func (w *boardWorld) endTurns() {
	w.t.Helper()
	boards, err := boardstore.List(w.dir(), w.project, nil)
	if err != nil {
		w.t.Errorf("listing the boards to end their turns: %v", err)
		return
	}
	deadline := hangDeadline(w.t)
	for _, info := range boards {
		b := boarddrawer.Board{Project: w.project, BoardId: info.ID}
		for boardDrawer.Busy(b) {
			// Stop refuses once the drawing is delivered or when nothing answers: the ack below covers the first, and
			// the loop's Busy check the second
			_ = boardDrawer.Stop(b)
			answers, err := boardstore.Answers(w.dir(), info.ID)
			if err != nil {
				w.t.Errorf("reading the inbox of board %s: %v", info.ID, err)
				return
			}
			for _, a := range answers {
				// not w.ack, which fails the test: a cleanup goes on to put the globals back
				err := w.ws.BoardAnswerAckCommand(w.ctx, wshrpc.CommandBoardAnswerAckData{
					Project: w.project, BoardId: a.BoardId, AnswerId: a.ID, TurnId: a.TurnId, Error: "the test ended",
				})
				if err != nil {
					w.t.Logf("ending the answer %s of board %s: %v", a.ID, info.ID, err)
				}
			}
			// checked after the stop and the acks, so a test whose own wait spent the deadline still ends its turns once
			if time.Now().After(deadline) {
				w.t.Errorf("the drawer still runs a turn on board %s after the test", info.ID)
				return
			}
			time.Sleep(time.Millisecond)
		}
	}
}

// agent is the tied agent's facts, which a test edits to change what the roster says of it.
func (w *boardWorld) agent() *agentTabFacts { return &w.facts.Tabs[0] }

func (w *boardWorld) dir() string { return boardstore.ProjectDir(w.project) }

// makeBoard writes a board tied to the world's agent, as `wsh board draw --context` would.
func (w *boardWorld) makeBoard(name string) wshrpc.BoardInfo {
	w.t.Helper()
	info, err := boardstore.Create(w.dir(), w.project, name, wshrpc.BoardAgent{TabId: w.tab, Title: "lead"}, time.Now().UnixMilli())
	if err != nil {
		w.t.Fatal(err)
	}
	return info
}

func (w *boardWorld) ref(boardId string) wshrpc.CommandBoardRefData {
	return wshrpc.CommandBoardRefData{Project: w.project, BoardId: boardId}
}

func (w *boardWorld) turnRef(boardId, turnId string) wshrpc.CommandBoardTurnData {
	return wshrpc.CommandBoardTurnData{Project: w.project, BoardId: boardId, TurnId: turnId}
}

func (w *boardWorld) ask(boardId, question string) error {
	return w.ws.BoardAskCommand(w.ctx, wshrpc.CommandBoardAskData{Project: w.project, BoardId: boardId, Question: question})
}

func (w *boardWorld) talk(boardId string) wshrpc.BoardTalk {
	w.t.Helper()
	talk, err := boardstore.ReadTalk(w.dir(), boardId)
	if err != nil {
		w.t.Fatal(err)
	}
	return talk
}

func (w *boardWorld) lastTurn(boardId string) wshrpc.BoardTurn {
	w.t.Helper()
	talk := w.talk(boardId)
	if len(talk.Turns) == 0 {
		w.t.Fatal("the board has no turns")
	}
	return talk.Turns[len(talk.Turns)-1]
}

// waitTurn waits for a turn to reach a state, the forwarder's and the drawer's work being goroutines.
func (w *boardWorld) waitTurn(boardId, turnId, state string) wshrpc.BoardTurn {
	w.t.Helper()
	var t wshrpc.BoardTurn
	waitFor(w.t, func() bool {
		for _, turn := range w.talk(boardId).Turns {
			if turn.ID == turnId {
				t = turn
			}
		}
		return t.State == state
	}, "turn "+turnId+" to be "+state)
	return t
}

// waitFor polls until ok. What it waits for is the drawer's goroutine at work (talk writes, the inbox write, dropping
// the board's run once its drawing landed), which a loaded merge Verify can stretch past any fixed clock (run
// 42892a14): the wait gives up only at the test's hang deadline.
func waitFor(t *testing.T, ok func() bool, what string) {
	t.Helper()
	deadline := hangDeadline(t)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// land plays the frontend's applier: it takes the next answer waiting in the inbox of the project's boards and acks it,
// with an error when errText is set. It returns the answer it took.
func (w *boardWorld) land(errText string) wshrpc.BoardAnswer {
	w.t.Helper()
	taken := w.waitAnswer()
	w.ack(taken, errText)
	return taken
}

func (w *boardWorld) ack(taken wshrpc.BoardAnswer, errText string) {
	w.t.Helper()
	err := w.ws.BoardAnswerAckCommand(w.ctx, wshrpc.CommandBoardAnswerAckData{
		Project: w.project, BoardId: taken.BoardId, AnswerId: taken.ID, TurnId: taken.TurnId, ShapeIds: []string{"s1"}, Error: errText,
	})
	if err != nil {
		w.t.Fatalf("ack: %v", err)
	}
}

// waitAnswer is the next answer waiting in the inbox of the project's boards, not acked.
func (w *boardWorld) waitAnswer() wshrpc.BoardAnswer {
	w.t.Helper()
	var taken wshrpc.BoardAnswer
	waitFor(w.t, func() bool {
		list, err := w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{Project: w.project})
		if err != nil {
			w.t.Fatal(err)
		}
		for _, b := range list.Boards {
			answers, err := w.ws.BoardAnswerInboxCommand(w.ctx, w.ref(b.ID))
			if err != nil {
				w.t.Fatal(err)
			}
			if len(answers) > 0 {
				taken = answers[0]
				return true
			}
		}
		return false
	}, "an answer in the inbox")
	return taken
}

// claudeLine is one record of a claude transcript: the person's typed prompt or the agent's reply, at ts.
func claudeLine(t *testing.T, speaker, text string, ts int64) string {
	t.Helper()
	when := time.UnixMilli(ts).UTC().Format("2006-01-02T15:04:05.000Z")
	body, err := json.Marshal(text)
	if err != nil {
		t.Fatal(err)
	}
	if speaker == "user" {
		return `{"type":"user","timestamp":"` + when + `","origin":{"kind":"human"},"message":{"role":"user","content":` + string(body) + `}}`
	}
	return `{"type":"assistant","timestamp":"` + when + `","message":{"content":[{"type":"text","text":` + string(body) + `}]}}`
}

func (w *boardWorld) writeTranscript(lines ...string) {
	w.t.Helper()
	if err := os.WriteFile(w.transcript, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		w.t.Fatal(err)
	}
}

// a world's turns must not outlive its test: a turn that goes on calls boarddrawer.RunModel, which by then is the next
// test's model, so that test sees a call it never made (its prompts and folders are another world's), and a turn waiting
// for an ack nobody sends is parked for good
func TestBoardWorldLeavesNoTurnRunning(t *testing.T) {
	for _, tc := range []struct {
		name    string
		inModel bool
	}{
		{"a drawing nobody acked", false},
		{"a turn still in the model", true},
	} {
		var drawer *boarddrawer.Drawer
		var b boarddrawer.Board
		t.Run(tc.name, func(t *testing.T) {
			w := newBoardWorld(t)
			drawer = boardDrawer
			if tc.inModel {
				started := make(chan struct{})
				// a run that ends only when the drawer's Stop cancels it
				boarddrawer.RunModel = func(ctx context.Context, _ string, _ boarddrawer.Call) (boarddrawer.Reply, error) {
					close(started)
					<-ctx.Done()
					return boarddrawer.Reply{}, ctx.Err()
				}
				w.draw(w.block, "Auth flow", "how login works", "draw the login")
				select {
				case <-started:
				case <-time.After(5 * time.Second):
					t.Fatal("the drawer never ran the model")
				}
			} else {
				w.draw(w.block, "Auth flow", "how login works", "draw the login")
				w.waitAnswer() // the drawing waits in the inbox for an ack this test never sends
			}
			b = boarddrawer.Board{Project: w.project, BoardId: w.boards()[0].ID}
		})
		if drawer.Busy(b) {
			t.Errorf("%s: the drawer still runs the turn once its test has ended", tc.name)
		}
	}
}

func TestBoardListReadSaveAcrossProjects(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")

	list, err := w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{Project: w.project})
	if err != nil || len(list.Boards) != 1 || list.Boards[0].ID != info.ID || list.Boards[0].Project != w.project {
		t.Fatalf("list: %+v %v", list, err)
	}
	if b := list.Boards[0]; b.AgentTabId != w.tab || b.AgentTitle != "lead" || b.State != "" {
		t.Errorf("row: %+v", b)
	}

	// an empty project lists every project's boards, newest first, each naming its project
	other := newBoardWorld(t)
	newer, err := boardstore.Create(other.dir(), other.project, "Newer", wshrpc.BoardAgent{TabId: other.tab, Title: "lead"}, time.Now().Add(time.Hour).UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	all, err := w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{})
	if err != nil {
		t.Fatal(err)
	}
	var seen []string
	for _, b := range all.Boards {
		switch b.ID {
		case info.ID:
			seen = append(seen, "older")
			if b.Project != w.project {
				t.Errorf("a row of the all-projects list names project %q, want %q", b.Project, w.project)
			}
		case newer.ID:
			seen = append(seen, "newer")
			if b.Project != other.project {
				t.Errorf("a row of the all-projects list names project %q, want %q", b.Project, other.project)
			}
		}
	}
	if strings.Join(seen, ",") != "newer,older" {
		t.Errorf("the all-projects list holds %v, want newer then older", seen)
	}

	read, err := w.ws.BoardReadCommand(w.ctx, w.ref(info.ID))
	if err != nil || read.Rev == "" || !strings.Contains(read.Data, `"elements":[]`) {
		t.Fatalf("read: %+v %v", read, err)
	}
	next := strings.Replace(read.Data, `"elements":[]`, `"elements":[{"id":"a","type":"rectangle"}]`, 1)
	saved, err := w.ws.BoardSaveCommand(w.ctx, wshrpc.CommandBoardSaveData{Project: w.project, BoardId: info.ID, Data: next, BaseRev: read.Rev})
	if err != nil || saved.Conflict || saved.Rev == "" {
		t.Fatalf("save: %+v %v", saved, err)
	}
	// the base rev again is stale now: nothing is written
	stale, err := w.ws.BoardSaveCommand(w.ctx, wshrpc.CommandBoardSaveData{Project: w.project, BoardId: info.ID, Data: read.Data, BaseRev: read.Rev})
	if err != nil || !stale.Conflict {
		t.Fatalf("stale save: %+v %v", stale, err)
	}
	if again, err := w.ws.BoardReadCommand(w.ctx, w.ref(info.ID)); err != nil || again.Rev != saved.Rev {
		t.Fatalf("a conflict wrote the file: %+v %v", again, err)
	}
}

func TestBoardCommandsRefuseBadIdsAndNoProject(t *testing.T) {
	w := newBoardWorld(t)
	for _, bad := range []string{"", "..", "../x", "ABCDEF12", "abc", `..\..\x`} {
		if _, err := w.ws.BoardReadCommand(w.ctx, w.ref(bad)); err == nil {
			t.Errorf("read accepted board id %q", bad)
		}
		if _, err := w.ws.BoardSaveCommand(w.ctx, wshrpc.CommandBoardSaveData{Project: w.project, BoardId: bad, Data: "{}"}); err == nil {
			t.Errorf("save accepted board id %q", bad)
		}
		if _, err := w.ws.BoardAnswerInboxCommand(w.ctx, w.ref(bad)); err == nil {
			t.Errorf("inbox accepted board id %q", bad)
		}
		if err := w.ws.BoardAnswerAckCommand(w.ctx, wshrpc.CommandBoardAnswerAckData{Project: w.project, BoardId: bad, TurnId: "t", AnswerId: uuid.NewString()}); err == nil {
			t.Errorf("ack accepted board id %q", bad)
		}
		if err := w.ask(bad, "q"); err == nil {
			t.Errorf("ask accepted board id %q", bad)
		}
		if err := w.sendAnswer(bad, "a1", "", "how many?", "12"); err == nil {
			t.Errorf("answer send accepted board id %q", bad)
		}
	}
	info := w.makeBoard("Auth flow")
	if _, err := w.ws.BoardReadCommand(w.ctx, wshrpc.CommandBoardRefData{BoardId: info.ID}); err == nil {
		t.Error("read accepted no project")
	}
	if _, err := w.ws.BoardTalkCommand(w.ctx, wshrpc.CommandBoardRefData{Project: "  ", BoardId: info.ID}); err == nil {
		t.Error("talk accepted a blank project")
	}
	if err := w.ask(info.ID, "  "); err == nil {
		t.Error("ask accepted a blank question")
	}
	noProject := wshrpc.CommandBoardAnswerSendData{BoardId: info.ID, ShapeId: "a1", Question: "how many?", Words: "12"}
	if err := w.ws.BoardAnswerSendCommand(w.ctx, noProject); err == nil {
		t.Error("answer send accepted no project")
	}
	noProject.Project = "  "
	if err := w.ws.BoardAnswerSendCommand(w.ctx, noProject); err == nil {
		t.Error("answer send accepted a blank project")
	}
	if got := w.talk(info.ID).Turns; len(got) != 0 {
		t.Errorf("a refused answer left turns on the board: %+v", got)
	}
}

// sendAnswer is the person's answer typed into an answer box, as the canvas sends it.
func (w *boardWorld) sendAnswer(boardId, shapeId, drawingId, question, words string) error {
	return w.ws.BoardAnswerSendCommand(w.ctx, wshrpc.CommandBoardAnswerSendData{
		Project: w.project, BoardId: boardId, ShapeId: shapeId, DrawingId: drawingId, Question: question, Words: words,
	})
}

// an answer typed into an answer box is a board turn of its own: saved with the words and the question, published, and
// handed to the forwarder, which types it into the agent. The drawer never runs.
func TestBoardAnswerSendSavesPublishesAndForwards(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	cc := &wsCaptureClient{}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(cc)
	wps.Broker.Subscribe("board-answer-events", wps.SubscriptionRequest{Event: wps.Event_BoardUpdate, AllScopes: true})
	t.Cleanup(func() {
		wps.Broker.Unsubscribe("board-answer-events", wps.Event_BoardUpdate)
		wps.Broker.SetClient(prevClient)
	})

	before := time.Now().UnixMilli()
	// the box and the person's words come with their edges as typed: the turn keeps them trimmed
	if err := w.sendAnswer(info.ID, "box1", "f1", "  How many stores?  ", "  12\n"); err != nil {
		t.Fatal(err)
	}
	boardForwards.work.Wait()

	talk := w.talk(info.ID)
	if len(talk.Turns) != 1 {
		t.Fatalf("the board's turns: %+v", talk.Turns)
	}
	turn := talk.Turns[0]
	if turn.ID == "" || turn.Ts < before || turn.AnsweredTs < before {
		t.Errorf("the turn has no id or stamps: %+v", turn)
	}
	if turn.Kind != boarddrawer.KindAnswer || turn.Question != "12" || turn.AnswerTo != "How many stores?" ||
		!slices.Equal(turn.SelectedIds, []string{"box1"}) || turn.DrawingId != "f1" || turn.State != boarddrawer.StateForwarded {
		t.Errorf("the answer turn: %+v", turn)
	}
	if turn.On != "" || turn.From != "" {
		t.Errorf("an answer turn names what it was not asked on: %+v", turn)
	}
	// the agent is free, so the forwarder sent it at once
	if turn.Forward == nil || turn.Forward.State != boarddrawer.ForwardSent {
		t.Errorf("the forward: %+v", turn.Forward)
	}

	cc.mu.Lock()
	var states []string
	for _, e := range cc.events {
		if u, ok := e.Data.(wshrpc.BoardUpdateData); ok && e.Event == wps.Event_BoardUpdate && u.What == boarddrawer.UpdateTalk && u.BoardId == info.ID && u.TurnId == turn.ID {
			states = append(states, u.State)
		}
	}
	cc.mu.Unlock()
	if len(states) == 0 || states[0] != boarddrawer.StateForwarded {
		t.Errorf("the turn was published as %v, want it published forwarded first", states)
	}

	if n := len(w.model.prompts()); n != 0 {
		t.Errorf("an answer ran the drawer %d times", n)
	}
	if boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) {
		t.Error("an answer left the drawer busy on the board")
	}
	if got := w.typedNow(); len(got) != 1 || got[0].blockId != w.block {
		t.Errorf("typed into the agent: %+v", got)
	}
}

// an answer is refused with nothing saved and nothing sent: no words, no question, a board that is not there or whose
// file will not open
func TestBoardAnswerSendRefusals(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	broken := w.makeBoard("Broken")
	if err := os.WriteFile(broken.Path, []byte(`{"type":"excalidraw","elem`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name                  string
		boardId, question, in string
		want                  string
	}{
		{"no words", info.ID, "how many?", "", "words"},
		{"blank words", info.ID, "how many?", " \n\t ", "words"},
		{"no question", info.ID, "", "12", "question"},
		{"blank question", info.ID, "  ", "12", "question"},
		{"a board that is not there", "abcdef12", "how many?", "12", ""},
		{"a board whose file will not open", broken.ID, "how many?", "12", "won't open"},
	} {
		err := w.sendAnswer(tc.boardId, "box1", "", tc.question, tc.in)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: %v, want a refusal that says %q", tc.name, err, tc.want)
		}
	}
	for _, id := range []string{info.ID, broken.ID} {
		if turns := w.talk(id).Turns; len(turns) != 0 {
			t.Errorf("a refused answer left turns on board %s: %+v", id, turns)
		}
	}
	boardForwards.work.Wait()
	if len(w.typedNow()) != 0 || len(w.model.prompts()) != 0 {
		t.Errorf("a refused answer reached the agent (%+v) or the drawer (%d runs)", w.typedNow(), len(w.model.prompts()))
	}
}

// the board need not be idle: an answer typed while the drawer draws goes to the agent at once and leaves that drawing be
func TestBoardAnswerSendWhileTheDrawerRuns(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	release := make(chan struct{})
	w.model.reply = func(boarddrawer.Call) (string, error) {
		<-release
		return boardDrawing, nil
	}
	if err := w.ask(info.ID, "draw the login"); err != nil {
		t.Fatal(err)
	}
	drawing := w.lastTurn(info.ID)

	if err := w.sendAnswer(info.ID, "box1", "", "how many?", "12"); err != nil {
		t.Fatalf("an answer while the drawer runs: %v", err)
	}
	boardForwards.work.Wait()
	if got := w.typedNow(); len(got) != 1 || !strings.HasPrefix(got[0].text, `[Answer on board "Auth flow"`) {
		t.Errorf("typed into the agent: %+v", got)
	}
	if !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) {
		t.Error("the answer ended the drawer's turn")
	}

	close(release)
	w.land("")
	if turn := w.waitTurn(info.ID, drawing.ID, boarddrawer.StateAnswered); turn.Added != 1 {
		t.Errorf("the drawing turn: %+v", turn)
	}
	if n := len(w.model.prompts()); n != 1 {
		t.Errorf("the drawer ran %d times, want only the drawing's one", n)
	}
}

// the person's ask runs in the project's folder, lists the board as answering while it runs, is refused while it does,
// and ends answered once the frontend lands the drawing
func TestBoardAskDrawsAndListsAnswering(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	release := make(chan struct{})
	w.model.reply = func(boarddrawer.Call) (string, error) {
		<-release
		return boardDrawing, nil
	}

	if err := w.ask(info.ID, "draw the login"); err != nil {
		t.Fatal(err)
	}
	list, err := w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{Project: w.project})
	if err != nil || list.Boards[0].State != "answering" {
		t.Fatalf("a board the drawer is busy on lists %+v %v, want answering", list.Boards, err)
	}
	// the all-projects list reads it the same
	all, err := w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{})
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range all.Boards {
		if b.ID == info.ID && b.State != "answering" {
			t.Errorf("the all-projects list reads the busy board as %q", b.State)
		}
	}
	if err := w.ask(info.ID, "and the logout"); err == nil || !strings.Contains(err.Error(), boarddrawer.BusyReason) {
		t.Errorf("a second ask while the drawer answers: %v, want the busy refusal", err)
	}
	close(release)

	w.land("")
	turn := w.waitTurn(info.ID, w.lastTurn(info.ID).ID, boarddrawer.StateAnswered)
	if turn.Kind != boarddrawer.KindAsk || turn.Added != 1 || len(turn.ShapeIds) != 1 {
		t.Errorf("turn: %+v", turn)
	}
	if got := w.model.cwds; len(got) != 1 || got[0] != w.path {
		t.Errorf("the drawer ran in %v, want the project folder %q", got, w.path)
	}
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
	if list, _ = w.ws.BoardListCommand(w.ctx, wshrpc.CommandBoardListData{Project: w.project}); list.Boards[0].State != "" || list.Boards[0].DrawnTs == 0 {
		t.Errorf("a drawn board lists %+v", list.Boards[0])
	}
}

const (
	// a board with one drawing: the frame f1, "Login", around the rectangle s0
	loginDrawingElements = `[{"id":"s0","type":"rectangle","x":0,"y":0,"width":10,"height":10,"frameId":"f1"},` +
		`{"id":"f1","type":"frame","x":-10,"y":-10,"width":30,"height":30,"name":"Login"}]`
	// an edit of that drawing
	boardEdit = `{"title":"Login, simpler","edit":true,"update":[{"id":"s0","label":"login"}]}`
	// the line the turn prompt names the drawing in view with
	loginInView = `The drawing in view: "Login" (id f1)`
)

// putLoginDrawing saves a board file holding the Login drawing, as the canvas would have saved it.
func (w *boardWorld) putLoginDrawing(info wshrpc.BoardInfo) {
	w.t.Helper()
	read, err := w.ws.BoardReadCommand(w.ctx, w.ref(info.ID))
	if err != nil {
		w.t.Fatal(err)
	}
	data := strings.Replace(read.Data, `"elements":[]`, `"elements":`+loginDrawingElements, 1)
	if saved, err := w.ws.BoardSaveCommand(w.ctx, wshrpc.CommandBoardSaveData{Project: w.project, BoardId: info.ID, Data: data, BaseRev: read.Rev}); err != nil || saved.Conflict {
		w.t.Fatalf("save: %+v %v", saved, err)
	}
}

// the drawing in view comes with the ask: the turn keeps it, the drawer's prompt names it, and an edit lands with it
func TestBoardAskKeepsTheDrawingInView(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	w.putLoginDrawing(info)
	w.model.reply = func(boarddrawer.Call) (string, error) { return boardEdit, nil }

	err := w.ws.BoardAskCommand(w.ctx, wshrpc.CommandBoardAskData{Project: w.project, BoardId: info.ID, Question: "simpler", DrawingId: "f1"})
	if err != nil {
		t.Fatal(err)
	}
	if turn := w.lastTurn(info.ID); turn.DrawingId != "f1" {
		t.Errorf("the turn lost the drawing in view: %+v", turn)
	}
	answer := w.land("")
	if answer.DrawingId != "f1" || answer.Title != "Login, simpler" || answer.Update == "" {
		t.Errorf("the edit is delivered with its frame and title: %+v", answer)
	}
	w.waitTurn(info.ID, answer.TurnId, boarddrawer.StateAnswered)
	if prompts := w.model.prompts(); len(prompts) != 1 || !strings.Contains(prompts[0], loginInView) {
		t.Errorf("the drawer's prompt must name the drawing in view: %q", prompts)
	}
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")

	// a new drawing, with the same one in view, is delivered with its title and no frame to join
	w.model.reply = nil
	if err := w.ws.BoardAskCommand(w.ctx, wshrpc.CommandBoardAskData{Project: w.project, BoardId: info.ID, Question: "and logout", DrawingId: "f1"}); err != nil {
		t.Fatal(err)
	}
	if fresh := w.land(""); fresh.DrawingId != "" || fresh.Title != "Auth flow" {
		t.Errorf("a new drawing is delivered with its title and no frame: %+v", fresh)
	}
}

func TestBoardAskRefusedOnAnEndedAgent(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	w.facts.Tabs = nil // the agent's tab is gone from the roster

	err := w.ask(info.ID, "draw the login")
	if err == nil || err.Error() != "the agent ended, so you can't ask here" {
		t.Fatalf("ask on an ended agent: %v", err)
	}
	if turns := w.talk(info.ID).Turns; len(turns) != 0 || len(w.model.prompts()) != 0 {
		t.Errorf("a refused ask left turns %+v and %d model runs", turns, len(w.model.prompts()))
	}
}

// the ack of a drawing the frontend could not land fails the turn and frees the board: it is the only thing that ends
// a drawing's turn, so a board whose file is gone must fail it as well
func TestBoardAckWithErrorFailsTheTurn(t *testing.T) {
	for _, tc := range []struct {
		name    string
		prepare func(t *testing.T, info wshrpc.BoardInfo)
	}{
		{"the board is there", func(*testing.T, wshrpc.BoardInfo) {}},
		{"the board's file is gone", func(t *testing.T, info wshrpc.BoardInfo) {
			if err := os.Remove(info.Path); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := newBoardWorld(t)
			info := w.makeBoard("Auth flow")
			if err := w.ask(info.ID, "draw the login"); err != nil {
				t.Fatal(err)
			}
			answer := w.waitAnswer()
			tc.prepare(t, info)
			w.ack(answer, "Excalidraw would not load the shapes")

			turn := w.waitTurn(info.ID, answer.TurnId, boarddrawer.StateFailed)
			if !strings.Contains(turn.Reason, "Excalidraw would not load the shapes") || turn.Added != 0 || len(turn.ShapeIds) != 0 {
				t.Errorf("a landing that failed leaves %+v, want it failed with the error and no drawing", turn)
			}
			waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
			if answers, err := w.ws.BoardAnswerInboxCommand(w.ctx, w.ref(info.ID)); err != nil || len(answers) != 0 {
				t.Errorf("the failed answer stays in the inbox: %+v %v", answers, err)
			}
			// the ack twice changes nothing
			w.ack(answer, "Excalidraw would not load the shapes")
		})
	}
}

// ackWithUndo is the applier's ack of a taken answer that carries the landing's undo snapshot.
func (w *boardWorld) ackWithUndo(taken wshrpc.BoardAnswer, undo string) {
	w.t.Helper()
	err := w.ws.BoardAnswerAckCommand(w.ctx, wshrpc.CommandBoardAnswerAckData{
		Project: w.project, BoardId: taken.BoardId, AnswerId: taken.ID, TurnId: taken.TurnId, ShapeIds: []string{"s1"}, Undo: undo,
	})
	if err != nil {
		w.t.Fatalf("ack: %v", err)
	}
}

// drawTurn asks one line and lands its drawing with undo, returning the turn once answered and the board free.
func (w *boardWorld) drawTurn(boardId, question, undo string) wshrpc.BoardTurn {
	w.t.Helper()
	if err := w.ask(boardId, question); err != nil {
		w.t.Fatal(err)
	}
	taken := w.waitAnswer()
	w.ackWithUndo(taken, undo)
	turn := w.waitTurn(boardId, taken.TurnId, boarddrawer.StateAnswered)
	waitFor(w.t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: boardId}) }, "the board to be free")
	return turn
}

// the ack's undo is kept on the talk with the turn it belongs to; the next drawn turn's ack replaces it, and an ack with
// none drops it
func TestBoardAnswerAckStoresTheUndo(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")

	first := w.drawTurn(info.ID, "draw the login", `{"added":[{"id":"s1","version":2}]}`)
	talk, err := w.ws.BoardTalkCommand(w.ctx, w.ref(info.ID))
	if err != nil {
		t.Fatal(err)
	}
	if talk.Undo == nil || talk.Undo.TurnId != first.ID || talk.Undo.Data != `{"added":[{"id":"s1","version":2}]}` {
		t.Fatalf("the talk's undo after the first turn: %+v", talk.Undo)
	}

	second := w.drawTurn(info.ID, "and the logout", `{"added":[{"id":"s2","version":2}]}`)
	if got := w.talk(info.ID).Undo; got == nil || got.TurnId != second.ID || got.Data != `{"added":[{"id":"s2","version":2}]}` {
		t.Errorf("the later turn's undo must replace the first's: %+v", got)
	}

	w.drawTurn(info.ID, "and the token", "")
	if got := w.talk(info.ID).Undo; got != nil {
		t.Errorf("an ack with no undo must drop the snapshot: %+v", got)
	}
}

// what the ack says the landing marked is kept on the turn: its added and changed ids, an empty non-nil marks as
// `"marks":{}`, and nothing when the ack carries none (a turn from before this change)
func TestBoardAnswerAckKeepsTheMarks(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	drawWith := func(question string, marks *wshrpc.BoardShapeMarks) wshrpc.BoardTurn {
		t.Helper()
		if err := w.ask(info.ID, question); err != nil {
			t.Fatal(err)
		}
		taken := w.waitAnswer()
		err := w.ws.BoardAnswerAckCommand(w.ctx, wshrpc.CommandBoardAnswerAckData{
			Project: w.project, BoardId: taken.BoardId, AnswerId: taken.ID, TurnId: taken.TurnId, ShapeIds: []string{"s1"}, Marks: marks,
		})
		if err != nil {
			t.Fatalf("ack: %v", err)
		}
		turn := w.waitTurn(info.ID, taken.TurnId, boarddrawer.StateAnswered)
		waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
		return turn
	}
	stored := func(turnId string) wshrpc.BoardTurn {
		t.Helper()
		for _, turn := range w.talk(info.ID).Turns {
			if turn.ID == turnId {
				return turn
			}
		}
		t.Fatalf("turn %s is not on the talk", turnId)
		return wshrpc.BoardTurn{}
	}

	marked := drawWith("draw the login", &wshrpc.BoardShapeMarks{Added: []string{"n1"}, Changed: []string{"b"}})
	if got := stored(marked.ID); got.Marks == nil || !slices.Equal(got.Marks.Added, []string{"n1"}) || !slices.Equal(got.Marks.Changed, []string{"b"}) {
		t.Errorf("an ack with marks left the turn with %+v, want added [n1] changed [b]", got.Marks)
	}

	nothing := drawWith("and the logout", &wshrpc.BoardShapeMarks{})
	got := stored(nothing.ID)
	if got.Marks == nil {
		t.Fatalf("an ack with empty marks left the turn with none: %+v", got)
	}
	if blob, err := json.Marshal(got); err != nil || !strings.Contains(string(blob), `"marks":{}`) {
		t.Errorf("an ack with empty marks stored the turn as %s (%v), want it to carry \"marks\":{}", blob, err)
	}

	unmarked := drawWith("and the token", nil)
	if got := stored(unmarked.ID); got.Marks != nil {
		t.Errorf("an ack without marks left the turn with %+v, want none", got.Marks)
	}
}

// UndoDone clears the snapshot, stamps the turn UndoneTs and publishes it; only the snapshot's own turn can be undone
func TestBoardUndoDoneClearsTheSnapshotAndStampsTheTurn(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	first := w.drawTurn(info.ID, "draw the login", `{"added":[{"id":"s1","version":2}]}`)
	second := w.drawTurn(info.ID, "and the logout", `{"added":[{"id":"s2","version":2}]}`)

	// the first turn is no longer the latest drawn one
	err := w.undoDone(info.ID, "", first.ID, "")
	if err == nil || !strings.Contains(err.Error(), "latest drawn turn") {
		t.Fatalf("undoing a turn that is not the snapshot's: %v, want a refusal that says only the latest drawn turn can be undone", err)
	}
	if got := w.talk(info.ID); got.Undo == nil || got.Undo.TurnId != second.ID {
		t.Errorf("a refused undo must keep the snapshot: %+v", got.Undo)
	}
	if err := w.undoDone(info.ID, "", "nope", ""); err == nil {
		t.Error("an unknown turn was undone")
	}

	cc := &wsCaptureClient{}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(cc)
	wps.Broker.Subscribe("board-undo-events", wps.SubscriptionRequest{Event: wps.Event_BoardUpdate, AllScopes: true})
	t.Cleanup(func() {
		wps.Broker.Unsubscribe("board-undo-events", wps.Event_BoardUpdate)
		wps.Broker.SetClient(prevClient)
	})
	if err := w.undoDone(info.ID, "", second.ID, ""); err != nil {
		t.Fatal(err)
	}
	cc.mu.Lock()
	published := false
	for _, e := range cc.events {
		if u, ok := e.Data.(wshrpc.BoardUpdateData); ok && e.Event == wps.Event_BoardUpdate && u.What == boarddrawer.UpdateTalk && u.BoardId == info.ID && u.TurnId == second.ID {
			published = true
		}
	}
	cc.mu.Unlock()
	if !published {
		t.Error("the undone turn must be published, so History and the Chat card learn of it")
	}
	talk := w.talk(info.ID)
	if talk.Undo != nil {
		t.Errorf("a used snapshot must be dropped: %+v", talk.Undo)
	}
	for _, turn := range talk.Turns {
		switch turn.ID {
		case second.ID:
			if turn.UndoneTs == 0 {
				t.Errorf("the undone turn carries no UndoneTs: %+v", turn)
			}
		case first.ID:
			if turn.UndoneTs != 0 {
				t.Errorf("a turn that was not undone has UndoneTs: %+v", turn)
			}
		}
	}
	// the snapshot is gone, so the same turn cannot be undone twice
	if err := w.undoDone(info.ID, "", second.ID, ""); err == nil {
		t.Error("a turn was undone twice")
	}
}

// undoDone is the frontend's word that its undo is over: holdId is the hold its begin returned ("" for none), errText
// why it could not take the turn back, "" when it did.
func (w *boardWorld) undoDone(boardId, holdId, turnId, errText string) error {
	return w.ws.BoardUndoDoneCommand(w.ctx, wshrpc.CommandBoardUndoDoneData{Project: w.project, BoardId: boardId, HoldId: holdId, TurnId: turnId, Error: errText})
}

// An Undo begins by taking the board and reading the snapshot under that hold. While it holds, the person's ask and Retry
// are refused, and a done ends it, with the error the frontend could not undo with as well.
func TestBoardUndoBeginHoldsTheBoardUntilDone(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	first := w.drawTurn(info.ID, "draw the login", "")
	drawn := w.drawTurn(info.ID, "and the logout", `{"added":[{"id":"s2","version":2}]}`)

	snap, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID))
	if err != nil || snap == nil || snap.TurnId != drawn.ID || snap.Data != `{"added":[{"id":"s2","version":2}]}` || snap.HoldId == "" {
		t.Fatalf("begin: %+v %v, want the snapshot of the latest drawn turn and its hold's id", snap, err)
	}
	if err := w.ask(info.ID, "draw the token"); err == nil || err.Error() != boarddrawer.UndoingReason {
		t.Errorf("an ask during the undo: %v, want %q", err, boarddrawer.UndoingReason)
	}
	if err := w.ws.BoardAskRetryCommand(w.ctx, w.turnRef(info.ID, first.ID)); err == nil || err.Error() != boarddrawer.UndoingReason {
		t.Errorf("Retry during the undo: %v, want %q", err, boarddrawer.UndoingReason)
	}
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID)); err == nil || err.Error() != boarddrawer.UndoingReason {
		t.Errorf("a second begin: %v, want %q", err, boarddrawer.UndoingReason)
	}
	if n := len(w.talk(info.ID).Turns); n != 2 || len(w.model.prompts()) != 2 {
		t.Errorf("a refused ask left %d turns and %d model runs", n, len(w.model.prompts()))
	}

	// the frontend could not undo: nothing changed, so the snapshot stays and the board is free
	if err := w.undoDone(info.ID, snap.HoldId, drawn.ID, "the canvas is gone"); err != nil {
		t.Fatal(err)
	}
	if got := w.talk(info.ID); got.Undo == nil || got.Undo.TurnId != drawn.ID {
		t.Errorf("a failed undo must keep the snapshot: %+v", got.Undo)
	}
	again, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID))
	if err != nil {
		t.Fatalf("begin after a failed undo: %v", err)
	}
	if err := w.undoDone(info.ID, again.HoldId, drawn.ID, ""); err != nil {
		t.Fatal(err)
	}
	// the board is the person's again
	w.drawTurn(info.ID, "draw the token", "")
}

// a begin is refused while a turn answers, and holds nothing: the turn goes on to land
func TestBoardUndoBeginRefusedWhileATurnAnswers(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	w.drawTurn(info.ID, "draw the login", `{"added":[{"id":"s1","version":2}]}`)
	release := make(chan struct{})
	w.model.reply = func(boarddrawer.Call) (string, error) {
		<-release
		return boardDrawing, nil
	}
	if err := w.ask(info.ID, "and the logout"); err != nil {
		t.Fatal(err)
	}
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID)); err == nil || err.Error() != boarddrawer.UndoBusyReason {
		t.Fatalf("begin while a turn answers: %v, want %q", err, boarddrawer.UndoBusyReason)
	}
	close(release)
	taken := w.waitAnswer()
	// its drawing is delivered and not landed: the board is still the turn's
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID)); err == nil || err.Error() != boarddrawer.UndoBusyReason {
		t.Fatalf("begin while a drawing is landing: %v, want %q", err, boarddrawer.UndoBusyReason)
	}
	w.ackWithUndo(taken, `{"added":[{"id":"s2","version":2}]}`)
	w.waitTurn(info.ID, taken.TurnId, boarddrawer.StateAnswered)
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
	snap, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID))
	if err != nil || snap.TurnId != taken.TurnId {
		t.Fatalf("begin once the drawing landed: %+v %v, want the landed turn's snapshot", snap, err)
	}
}

// a begin is refused when the board has no snapshot, and while its inbox holds an answer: after a restart that answer
// can still land, and landing replaces the snapshot
func TestBoardUndoBeginRefusedWithNoSnapshotOrAnAnswerWaiting(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID)); err == nil || err.Error() != boarddrawer.NoUndoReason {
		t.Fatalf("begin with no snapshot: %v, want %q", err, boarddrawer.NoUndoReason)
	}
	for _, bad := range []string{"", "..", "ABCDEF12"} {
		if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(bad)); err == nil {
			t.Errorf("begin accepted board id %q", bad)
		}
	}
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, wshrpc.CommandBoardRefData{BoardId: info.ID}); err == nil {
		t.Error("begin accepted no project")
	}

	w.drawTurn(info.ID, "draw the login", `{"added":[{"id":"s1","version":2}]}`)
	if err := w.ask(info.ID, "and the logout"); err != nil {
		t.Fatal(err)
	}
	taken := w.waitAnswer()
	// a restart: the drawer's memory is gone, the delivered answer stays in the inbox
	boardDrawer = newBoardDrawer()
	if _, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID)); err == nil || err.Error() != boarddrawer.UndoInboxReason {
		t.Fatalf("begin with an answer waiting: %v, want %q", err, boarddrawer.UndoInboxReason)
	}
	if got := w.talk(info.ID).Undo; got == nil {
		t.Errorf("a refused begin changed the snapshot: %+v", got)
	}
	// it lands after the reload and the snapshot is the new turn's: only then can it be undone
	w.ackWithUndo(taken, `{"added":[{"id":"s2","version":2}]}`)
	snap, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID))
	if err != nil || snap.TurnId != taken.TurnId {
		t.Fatalf("begin once the inbox is empty: %+v %v", snap, err)
	}
}

// a board deleted mid-undo can no longer be read, and its done must free the hold all the same
func TestBoardUndoDoneForABoardWhoseFileIsGoneStillReleasesTheHold(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	drawn := w.drawTurn(info.ID, "draw the login", `{"added":[{"id":"s1","version":2}]}`)
	snap, err := w.ws.BoardUndoBeginCommand(w.ctx, w.ref(info.ID))
	if err != nil {
		t.Fatal(err)
	}
	b := boarddrawer.Board{Project: w.project, BoardId: info.ID}
	if _, err := boardDrawer.UndoBegin(b); err == nil || err.Error() != boarddrawer.UndoingReason {
		t.Fatalf("the board is not held: %v", err)
	}
	if err := os.Remove(info.Path); err != nil {
		t.Fatal(err)
	}
	// a done that names another hold (one that ran out) frees nothing, the board gone or not
	if err := w.undoDone(info.ID, "a-hold-that-ran-out", drawn.ID, ""); err == nil {
		t.Error("a done for a board that is gone was accepted")
	}
	if _, err := boardDrawer.UndoBegin(b); err == nil || err.Error() != boarddrawer.UndoingReason {
		t.Fatalf("a done naming another hold released this one: %v", err)
	}
	if err := w.undoDone(info.ID, snap.HoldId, drawn.ID, ""); err == nil {
		t.Error("a done for a board that is gone was accepted")
	}
	if _, err := boardDrawer.UndoBegin(b); err != nil {
		t.Errorf("the done of a board that is gone left its hold: %v", err)
	}
}

// a turn left answering when wavesrv restarted fails when its talk is read, and its drawing, still in the inbox, lands
// anyway when the frontend applies it after a reload
func TestBoardTalkFailsTurnsARestartLeft(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	if err := w.ask(info.ID, "draw the login"); err != nil {
		t.Fatal(err)
	}
	answer := w.waitAnswer()

	// a restart: the drawer's memory is gone, the files stay
	boardDrawer = newBoardDrawer()
	talk, err := w.ws.BoardTalkCommand(w.ctx, w.ref(info.ID))
	if err != nil || len(talk.Turns) != 1 || talk.Turns[0].State != boarddrawer.StateFailed || talk.Turns[0].Reason != boarddrawer.RestartedReason {
		t.Fatalf("talk after a restart: %+v %v", talk, err)
	}
	w.ack(answer, "")
	if turn := w.lastTurn(info.ID); turn.State != boarddrawer.StateAnswered {
		t.Errorf("the drawing landed after the restart, so the turn is %q, want answered", turn.State)
	}
}

func TestBoardStopAndRetry(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	started := make(chan struct{})
	// a run that ends only when the drawer's Stop cancels it
	boarddrawer.RunModel = func(ctx context.Context, cwd string, c boarddrawer.Call) (boarddrawer.Reply, error) {
		close(started)
		<-ctx.Done()
		return boarddrawer.Reply{}, ctx.Err()
	}
	if err := w.ask(info.ID, "draw the login"); err != nil {
		t.Fatal(err)
	}
	<-started
	turnId := w.lastTurn(info.ID).ID
	if err := w.ws.BoardAskStopCommand(w.ctx, w.ref(info.ID)); err != nil {
		t.Fatal(err)
	}
	w.waitTurn(info.ID, turnId, boarddrawer.StateStopped)
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")

	// retried, it runs again, in the project's folder
	boarddrawer.RunModel = w.model.run
	if err := w.ws.BoardAskRetryCommand(w.ctx, w.turnRef(info.ID, turnId)); err != nil {
		t.Fatal(err)
	}
	w.land("")
	if turn := w.waitTurn(info.ID, turnId, boarddrawer.StateAnswered); turn.Added != 1 {
		t.Errorf("retried turn: %+v", turn)
	}
	if got := w.model.cwds; len(got) != 1 || got[0] != w.path {
		t.Errorf("the retry ran in %v, want %q", got, w.path)
	}
}

// send the other way: a drawn turn goes to the agent as a new turn naming it, a forwarded one is drawn as a new turn
// the drawer may not flag back, and the original turn stays as it was
func TestBoardRerouteBothWays(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")

	// a drawn ask goes to the agent
	if err := w.ask(info.ID, "why two stores?"); err != nil {
		t.Fatal(err)
	}
	w.land("")
	drawn := w.waitTurn(info.ID, w.lastTurn(info.ID).ID, boarddrawer.StateAnswered)
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
	if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, drawn.ID)); err != nil {
		t.Fatal(err)
	}
	boardForwards.work.Wait()
	sent := w.lastTurn(info.ID)
	if sent.ID == drawn.ID || sent.From != drawn.ID || sent.Kind != boarddrawer.KindAsk || sent.State != boarddrawer.StateForwarded ||
		sent.Question != "why two stores?" || sent.Forward == nil || sent.Forward.State != boarddrawer.ForwardSent {
		t.Fatalf("the turn sent to the agent: %+v", sent)
	}
	if len(*w.typed) != 1 || (*w.typed)[0].blockId != w.block || !strings.HasPrefix((*w.typed)[0].text, `[From board "Auth flow"`) {
		t.Errorf("typed into the agent: %+v", *w.typed)
	}
	if again := w.talk(info.ID).Turns[0]; again.State != boarddrawer.StateAnswered || again.Forward != nil || again.Added != 1 {
		t.Errorf("the original drawn turn changed: %+v", again)
	}
	if len(w.model.prompts()) != 1 {
		t.Errorf("sending a drawn turn to the agent ran the drawer: %d runs", len(w.model.prompts()))
	}

	// a forwarded ask is drawn instead
	w.model.reply = func(boarddrawer.Call) (string, error) { return boardQuestion, nil }
	if err := w.ask(info.ID, "why two stores?"); err != nil {
		t.Fatal(err)
	}
	forwarded := w.waitTurn(info.ID, w.lastTurn(info.ID).ID, boarddrawer.StateForwarded)
	boardForwards.work.Wait()
	waitFor(t, func() bool { return !boardDrawer.Busy(boarddrawer.Board{Project: w.project, BoardId: info.ID}) }, "the board to be free")
	w.model.reply = nil
	if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, forwarded.ID)); err != nil {
		t.Fatal(err)
	}
	w.land("")
	redone := w.lastTurn(info.ID)
	if redone.ID == forwarded.ID || redone.From != forwarded.ID || redone.Kind != boarddrawer.KindAsk {
		t.Fatalf("the turn drawn instead: %+v", redone)
	}
	if turn := w.waitTurn(info.ID, redone.ID, boarddrawer.StateAnswered); turn.Added != 1 {
		t.Errorf("drawn instead: %+v", turn)
	}
	// the drawer was told it may not flag this line back
	if last := w.model.prompts(); !strings.Contains(last[len(last)-1], "Never flag it") {
		t.Errorf("the line sent to be drawn reached the drawer as a line it may flag: %q", last[len(last)-1])
	}
	for _, turn := range w.talk(info.ID).Turns {
		if turn.ID == forwarded.ID && (turn.State != boarddrawer.StateForwarded || turn.Forward == nil) {
			t.Errorf("the original forwarded turn changed: %+v", turn)
		}
	}
}

// both ways of sending a line the other way keep the drawing it was asked in
func TestBoardRerouteKeepsTheDrawingInView(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	w.putLoginDrawing(info)
	seed := func(turn wshrpc.BoardTurn) {
		t.Helper()
		_, err := boardstore.UpdateTalk(w.dir(), info.ID, func(talk *wshrpc.BoardTalk) error {
			talk.Turns = append(talk.Turns, turn)
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}

	// a drawn turn goes to the agent: the turn sent keeps the drawing
	seed(wshrpc.BoardTurn{ID: "drawn", Kind: boarddrawer.KindAsk, Question: "why two stores?", DrawingId: "f1", State: boarddrawer.StateAnswered, Added: 1})
	if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, "drawn")); err != nil {
		t.Fatal(err)
	}
	boardForwards.work.Wait()
	if sent := w.lastTurn(info.ID); sent.From != "drawn" || sent.State != boarddrawer.StateForwarded || sent.DrawingId != "f1" {
		t.Errorf("the turn sent to the agent: %+v", sent)
	}

	// a forwarded turn is drawn instead: the new turn is asked in the drawing, and the drawer is told so
	seed(wshrpc.BoardTurn{ID: "fwd", Kind: boarddrawer.KindAsk, Question: "show the cache", DrawingId: "f1", State: boarddrawer.StateForwarded,
		Forward: &wshrpc.BoardForward{State: boarddrawer.ForwardSent}})
	if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, "fwd")); err != nil {
		t.Fatal(err)
	}
	redone := w.lastTurn(info.ID)
	if redone.From != "fwd" || redone.DrawingId != "f1" {
		t.Errorf("the turn drawn instead: %+v", redone)
	}
	w.land("")
	w.waitTurn(info.ID, redone.ID, boarddrawer.StateAnswered)
	if prompts := w.model.prompts(); len(prompts) != 1 || !strings.Contains(prompts[0], loginInView) {
		t.Errorf("the drawer must be told the drawing in view: %q", prompts)
	}
}

func TestBoardRerouteRefusals(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	seed := func(turn wshrpc.BoardTurn) {
		t.Helper()
		_, err := boardstore.UpdateTalk(w.dir(), info.ID, func(talk *wshrpc.BoardTalk) error {
			talk.Turns = append(talk.Turns, turn)
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	seed(wshrpc.BoardTurn{ID: "req", Kind: boarddrawer.KindRequest, Question: "draw", State: boarddrawer.StateAnswered})
	seed(wshrpc.BoardTurn{ID: "bad", Kind: boarddrawer.KindAsk, Question: "q", State: boarddrawer.StateFailed})
	for id, want := range map[string]string{"req": "an agent's own request", "bad": "failed", "nope": "no such turn"} {
		if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, id)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("reroute of %s: %v, want it to say %q", id, err, want)
		}
	}
	if len(*w.typed) != 0 || len(w.model.prompts()) != 0 {
		t.Error("a refused reroute reached the agent or the drawer")
	}
}

// an answer is the person's words to the agent: there is no other way to send it, and Retry has no failed or stopped
// turn to ask again
func TestBoardRerouteRefusesAnswer(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	if err := w.sendAnswer(info.ID, "box1", "", "how many?", "12"); err != nil {
		t.Fatal(err)
	}
	boardForwards.work.Wait()
	answer := w.lastTurn(info.ID)
	typed := len(w.typedNow())

	if err := w.ws.BoardRerouteCommand(w.ctx, w.turnRef(info.ID, answer.ID)); err == nil || !strings.Contains(err.Error(), "an answer is not sent the other way") {
		t.Errorf("reroute of an answer: %v, want it to say an answer is not sent the other way", err)
	}
	if err := w.ws.BoardAskRetryCommand(w.ctx, w.turnRef(info.ID, answer.ID)); err == nil {
		t.Error("retry accepted an answer turn")
	}
	// the answer is as it was, and nothing was typed or drawn
	talk := w.talk(info.ID)
	if len(talk.Turns) != 1 || talk.Turns[0].ID != answer.ID || talk.Turns[0].State != boarddrawer.StateForwarded || talk.Turns[0].Kind != boarddrawer.KindAnswer {
		t.Errorf("a refused reroute changed the board's turns: %+v", talk.Turns)
	}
	boardForwards.work.Wait()
	if len(w.typedNow()) != typed || len(w.model.prompts()) != 0 {
		t.Errorf("a refused reroute reached the agent (%d typed, was %d) or the drawer (%d runs)", len(w.typedNow()), typed, len(w.model.prompts()))
	}
}

// Remove from board on a board's last reader: the tie goes, the list no longer names the chat, and an ask is refused
// with the line that says to pick a chat. A tie that moved to another chat meanwhile is left alone.
func TestBoardUntie(t *testing.T) {
	w := newBoardWorld(t)
	info := w.makeBoard("Auth flow")
	untie := func(tab string) error {
		return w.ws.BoardUntieCommand(w.ctx, wshrpc.CommandBoardTakeOverData{Project: w.project, BoardId: info.ID, TabId: tab})
	}

	if err := untie(uuid.NewString()); err != nil {
		t.Fatalf("untie from a chat the board is not tied to: %v", err)
	}
	if talk := w.talk(info.ID); talk.Agent == nil || talk.Agent.TabId != w.tab {
		t.Fatalf("another chat's untie cut the tie: %+v", talk.Agent)
	}

	if err := untie(w.tab); err != nil {
		t.Fatal(err)
	}
	if talk := w.talk(info.ID); talk.Agent != nil {
		t.Errorf("after the untie the board reads %+v", talk.Agent)
	}
	if boards := w.boards(); len(boards) != 1 || boards[0].AgentTabId != "" {
		t.Errorf("the list still names a chat: %+v", boards)
	}
	err := w.ask(info.ID, "draw the login")
	if err == nil || err.Error() != errNoChat {
		t.Errorf("ask on an untied board: %v", err)
	}
	if err := untie(w.tab); err != nil {
		t.Errorf("a second untie: %v", err)
	}
}
