// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/boarddrawer"
	"github.com/wavetermdev/waveterm/pkg/boardstore"
	"github.com/wavetermdev/waveterm/pkg/sessiontrash"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// nothing but this line checks that the wshserver implements every board command
var _ wshrpc.BoardCommands = (*WshServer)(nil)

const (
	errAgentEnded       = "the agent ended, so you can't ask here"
	errNoChat           = "no chat reads this board: pick one, or drag an agent onto it"
	boardAnsweringState = "answering" // BoardInfo.State while the drawer runs a turn on the board
)

// boardDrawer runs every board's turns. A var so tests swap in one with its own state.
var boardDrawer = newBoardDrawer()

// newBoardDrawer wires the drawer to the store, the roster and the board:update event. The model run is looked up at
// each call, so a test replaces boarddrawer.RunModel without making a drawer of its own.
func newBoardDrawer() *boarddrawer.Drawer {
	dirOf := func(b boarddrawer.Board) string { return boardstore.ProjectDir(b.Project) }
	// a board made before its talk was written has no talk file, and ReadTalk fills only its id
	withProject := func(b boarddrawer.Board, talk *wshrpc.BoardTalk) {
		if talk.Project == "" {
			talk.Project = b.Project
		}
	}
	return boarddrawer.New(boarddrawer.Deps{
		LoadTalk: func(b boarddrawer.Board) (wshrpc.BoardTalk, error) {
			talk, err := boardstore.ReadTalk(dirOf(b), b.BoardId)
			withProject(b, &talk)
			return talk, err
		},
		UpdateTalk: func(b boarddrawer.Board, fn func(*wshrpc.BoardTalk) error) (wshrpc.BoardTalk, error) {
			return boardstore.UpdateTalk(dirOf(b), b.BoardId, func(talk *wshrpc.BoardTalk) error {
				withProject(b, talk)
				return fn(talk)
			})
		},
		ReadBoard: func(b boarddrawer.Board) ([]byte, error) {
			rtn, err := boardstore.Read(dirOf(b), b.Project, b.BoardId)
			if err != nil {
				return nil, err
			}
			return []byte(rtn.Data), nil
		},
		ReadAgent: readBoardAgent,
		Deliver:   func(a wshrpc.BoardAnswer) error { return boardstore.PutAnswer(boardstore.ProjectDir(a.Project), a) },
		Inbox: func(b boarddrawer.Board) (int, error) {
			answers, err := boardstore.Answers(dirOf(b), b.BoardId)
			return len(answers), err
		},
		Publish: publishBoardUpdate,
		Forward: func(b boarddrawer.Board, turnId string) { forwardBoardTurn(b, turnId) },
		Run: func(ctx context.Context, cwd string, c boarddrawer.Call) (boarddrawer.Reply, error) {
			return boarddrawer.RunModel(ctx, cwd, c)
		},
	})
}

func publishBoardUpdate(u wshrpc.BoardUpdateData) {
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_BoardUpdate, Data: u})
}

// publishBoardList tells the frontend a board came, or its file changed. The drawer publishes the talk's changes.
func publishBoardList(project, boardId string) {
	publishBoardUpdate(wshrpc.BoardUpdateData{Project: project, BoardId: boardId, What: boarddrawer.UpdateList})
}

func publishBoardTurn(b boarddrawer.Board, t wshrpc.BoardTurn) {
	publishBoardUpdate(wshrpc.BoardUpdateData{Project: b.Project, BoardId: b.BoardId, What: boarddrawer.UpdateTalk, TurnId: t.ID, State: t.State, Reason: t.Reason})
}

// boardDir is a project's board folder.
func boardDir(project string) (string, error) {
	if strings.TrimSpace(project) == "" {
		return "", errors.New("project is required")
	}
	return boardstore.ProjectDir(project), nil
}

// boardOf resolves a board for the drawer, without the folder its drawer runs in. A board whose file will not parse
// still resolves, with its LoadError, so its talk shows; a missing one does not.
func boardOf(project, boardId string) (boarddrawer.Board, wshrpc.BoardInfo, error) {
	if !boardstore.ValidID(boardId) {
		return boarddrawer.Board{}, wshrpc.BoardInfo{}, fmt.Errorf("invalid board id %q", boardId)
	}
	dir, err := boardDir(project)
	if err != nil {
		return boarddrawer.Board{}, wshrpc.BoardInfo{}, err
	}
	rtn, err := boardstore.Read(dir, project, boardId)
	if rtn.Info.ID == "" {
		return boarddrawer.Board{}, wshrpc.BoardInfo{}, err
	}
	return boarddrawer.Board{Project: project, BoardId: boardId, Name: rtn.Info.Name}, rtn.Info, nil
}

// boardRoster is the live agents and what the roster read about them.
func boardRoster(ctx context.Context) (*agentRosterFacts, []agentRow, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, nil, err
	}
	return facts, buildAgentRoster(facts), nil
}

func agentRowByTab(rows []agentRow, tabId string) *agentRow {
	for i := range rows {
		if rows[i].TabId == tabId {
			return &rows[i]
		}
	}
	return nil
}

// boardAgentRow is the roster row of the agent a board is tied to, nil when it has none or its tab is gone.
func boardAgentRow(rows []agentRow, agent *wshrpc.BoardAgent) *agentRow {
	if agent == nil {
		return nil
	}
	return agentRowByTab(rows, agent.TabId)
}

// boardFolder is where a board's drawer runs: the project folder its live agent works in, else the folder of the
// registered project of that name, which is what an ended agent's board has left.
func boardFolder(facts *agentRosterFacts, rows []agentRow, project string, agent *wshrpc.BoardAgent) (string, error) {
	if row := boardAgentRow(rows, agent); row != nil && row.ProjectPath != "" {
		return row.ProjectPath, nil
	}
	for _, ch := range facts.Channels {
		if strings.EqualFold(ch.Name, project) && ch.ProjectPath != "" {
			return ch.ProjectPath, nil
		}
	}
	return "", fmt.Errorf("the folder of project %q is not known: its agent ended and no registered project has that name", project)
}

// boardToRun is a board ready for a command that starts a drawer turn: its file opens, and it carries the folder its
// drawer runs in. With needLiveAgent, a board whose agent's tab is gone is refused before anything else.
func boardToRun(ctx context.Context, project, boardId string, needLiveAgent bool) (boarddrawer.Board, error) {
	b, info, err := boardOf(project, boardId)
	if err != nil {
		return b, err
	}
	if info.LoadError != "" {
		return b, fmt.Errorf("the board's file won't open: %s", info.LoadError)
	}
	talk, err := boardstore.ReadTalk(boardstore.ProjectDir(project), boardId)
	if err != nil {
		return b, err
	}
	facts, rows, err := boardRoster(ctx)
	if err != nil {
		return b, err
	}
	if needLiveAgent && talk.Agent == nil {
		return b, errors.New(errNoChat)
	}
	if needLiveAgent && boardAgentRow(rows, talk.Agent) == nil {
		return b, errors.New(errAgentEnded)
	}
	b.ProjectPath, err = boardFolder(facts, rows, project, talk.Agent)
	return b, err
}

func (ws *WshServer) BoardListCommand(ctx context.Context, data wshrpc.CommandBoardListData) (*wshrpc.BoardListRtnData, error) {
	var boards []wshrpc.BoardInfo
	if project := strings.TrimSpace(data.Project); project != "" {
		var err error
		if boards, err = boardstore.List(boardstore.ProjectDir(project), project, nil); err != nil {
			return nil, err
		}
	} else {
		dirs, err := boardstore.ProjectDirs()
		if err != nil {
			return nil, err
		}
		boards = []wshrpc.BoardInfo{}
		for _, dir := range dirs {
			more, err := boardstore.List(dir, "", nil)
			if err != nil {
				return nil, err
			}
			boards = append(boards, more...)
		}
		sort.SliceStable(boards, func(i, j int) bool {
			if boards[i].ActiveTs != boards[j].ActiveTs {
				return boards[i].ActiveTs > boards[j].ActiveTs
			}
			return boards[i].ID < boards[j].ID
		})
	}
	// the store knows only the talk: a board the drawer is busy on lists answering, not failed (which is what a turn
	// left answering reads as when nothing runs it). The row's project is known here however the list was asked for,
	// which the store's per-board callback does not get.
	for i := range boards {
		if boardDrawer.Busy(boarddrawer.Board{Project: boards[i].Project, BoardId: boards[i].ID}) {
			boards[i].State = boardAnsweringState
		}
	}
	return &wshrpc.BoardListRtnData{Boards: boards}, nil
}

func (ws *WshServer) BoardReadCommand(ctx context.Context, data wshrpc.CommandBoardRefData) (*wshrpc.BoardReadRtnData, error) {
	if !boardstore.ValidID(data.BoardId) {
		return nil, fmt.Errorf("invalid board id %q", data.BoardId)
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return nil, err
	}
	rtn, err := boardstore.Read(dir, data.Project, data.BoardId)
	if err != nil {
		return nil, err
	}
	return &rtn, nil
}

func (ws *WshServer) BoardSaveCommand(ctx context.Context, data wshrpc.CommandBoardSaveData) (*wshrpc.BoardSaveRtnData, error) {
	if !boardstore.ValidID(data.BoardId) {
		return nil, fmt.Errorf("invalid board id %q", data.BoardId)
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return nil, err
	}
	rtn, err := boardstore.Save(dir, data.BoardId, data.Data, data.BaseRev)
	if err != nil {
		return nil, err
	}
	if !rtn.Conflict {
		publishBoardList(data.Project, data.BoardId)
	}
	return &rtn, nil
}

// BoardDeleteCommand moves a board (file, talk, answers) into ~/.arc/trash, purged after 7 days. It is refused while
// a turn is drawing on it: the drawer would land its answer in an inbox that is gone.
func (ws *WshServer) BoardDeleteCommand(ctx context.Context, data wshrpc.CommandBoardRefData) error {
	if !boardstore.ValidID(data.BoardId) {
		return fmt.Errorf("invalid board id %q", data.BoardId)
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return err
	}
	if boardDrawer.Busy(boarddrawer.Board{Project: data.Project, BoardId: data.BoardId}) {
		return errors.New("a turn is drawing on this board: stop it first")
	}
	if _, err := boardstore.Trash(dir, data.Project, data.BoardId, sessiontrash.TrashDir(), time.Now()); err != nil {
		return err
	}
	publishBoardList(data.Project, data.BoardId)
	return nil
}

// BoardRenameCommand gives a board a new name in its file (boardstore.Rename). A turn drawing on it is no bar: the
// name is Rename's alone, so the answer's save keeps it.
func (ws *WshServer) BoardRenameCommand(ctx context.Context, data wshrpc.CommandBoardRenameData) (*wshrpc.BoardInfo, error) {
	if !boardstore.ValidID(data.BoardId) {
		return nil, fmt.Errorf("invalid board id %q", data.BoardId)
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return nil, err
	}
	info, err := boardstore.Rename(dir, data.Project, data.BoardId, data.Name)
	if err != nil {
		return nil, err
	}
	publishBoardList(data.Project, data.BoardId)
	return &info, nil
}

func (ws *WshServer) BoardTalkCommand(ctx context.Context, data wshrpc.CommandBoardRefData) (*wshrpc.BoardTalk, error) {
	b, _, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		return nil, err
	}
	talk, err := boardDrawer.Talk(b)
	if err != nil {
		return nil, err
	}
	return &talk, nil
}

// BoardAskCommand is the person's line on the board: drawn, or flagged and forwarded to the board's agent. It is
// refused once that agent's tab is gone.
func (ws *WshServer) BoardAskCommand(ctx context.Context, data wshrpc.CommandBoardAskData) error {
	question := strings.TrimSpace(data.Question)
	if question == "" {
		return errors.New("type a question first")
	}
	b, err := boardToRun(ctx, data.Project, data.BoardId, true)
	if err != nil {
		return err
	}
	_, err = boardDrawer.Ask(b, wshrpc.BoardTurn{
		Kind: boarddrawer.KindAsk, Question: question, On: data.On, SelectedIds: data.SelectedIds, DrawingId: data.DrawingId,
	})
	return err
}

func (ws *WshServer) BoardAskStopCommand(ctx context.Context, data wshrpc.CommandBoardRefData) error {
	b, _, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		return err
	}
	return boardDrawer.Stop(b)
}

func (ws *WshServer) BoardAskRetryCommand(ctx context.Context, data wshrpc.CommandBoardTurnData) error {
	b, err := boardToRun(ctx, data.Project, data.BoardId, false)
	if err != nil {
		return err
	}
	return boardDrawer.Retry(b, data.TurnId)
}

// BoardRerouteCommand sends a turn the other way as a new turn naming it, leaving it as it was: a drawn turn of yours
// goes to the agent at once, a forwarded one goes to the drawer to be drawn. An agent's own request and an answer are
// refused: neither has another way to go.
func (ws *WshServer) BoardRerouteCommand(ctx context.Context, data wshrpc.CommandBoardTurnData) error {
	b, _, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		return err
	}
	_, t, ok := readBoardTalkTurn(b, data.TurnId)
	switch {
	case !ok:
		return errNoSuchTurn
	case t.Kind == boarddrawer.KindRequest:
		return errors.New("an agent's own request is not sent the other way")
	case t.Kind == boarddrawer.KindAnswer:
		// the person's words to the agent: drawing them would answer nothing, and the agent is who they are for
		return errors.New("an answer is not sent the other way")
	case t.State == boarddrawer.StateForwarded:
		// drawn instead, as a line the drawer may not flag back; the forward stays as it was, and an ended agent
		// does not stop it
		if b, err = boardToRun(ctx, data.Project, data.BoardId, false); err != nil {
			return err
		}
		_, err = boardDrawer.Ask(b, wshrpc.BoardTurn{
			Kind: boarddrawer.KindAsk, Question: t.Question, On: t.On, SelectedIds: t.SelectedIds, DrawingId: t.DrawingId, From: t.ID,
		})
		return err
	case t.State == boarddrawer.StateAnswered:
		return rerouteToAgent(b, t)
	}
	return fmt.Errorf("only a drawn or forwarded turn can be sent the other way, and this one is %s", t.State)
}

// rerouteToAgent sends a drawn line to the agent instead: a new forwarded turn, which no drawer run is part of.
func rerouteToAgent(b boarddrawer.Board, t wshrpc.BoardTurn) error {
	now := time.Now().UnixMilli()
	return forwardNewTurn(b, wshrpc.BoardTurn{
		ID: uuid.NewString(), Ts: now, Kind: boarddrawer.KindAsk, Question: t.Question, On: t.On, SelectedIds: t.SelectedIds,
		DrawingId: t.DrawingId, State: boarddrawer.StateForwarded, AnsweredTs: now, From: t.ID,
		Forward: &wshrpc.BoardForward{State: boarddrawer.ForwardWaiting},
	})
}

// forwardNewTurn appends a turn that is born forwarded (forward waiting) to the board's talk, publishes it and hands it
// to the forwarder, which returns at once. No drawer run is part of it, so it needs the board neither idle nor free.
func forwardNewTurn(b boarddrawer.Board, sent wshrpc.BoardTurn) error {
	_, err := boardstore.UpdateTalk(boardstore.ProjectDir(b.Project), b.BoardId, func(talk *wshrpc.BoardTalk) error {
		// a board made before its talk was written has no talk file, and the forwarder's index of a restart skips a
		// talk that names no project
		if talk.Project == "" {
			talk.Project = b.Project
		}
		talk.Turns = append(talk.Turns, sent)
		return nil
	})
	if err != nil {
		return err
	}
	publishBoardTurn(b, sent)
	forwardBoardTurn(b, sent.ID)
	return nil
}

func (ws *WshServer) BoardAnswerInboxCommand(ctx context.Context, data wshrpc.CommandBoardRefData) ([]wshrpc.BoardAnswer, error) {
	if !boardstore.ValidID(data.BoardId) {
		return nil, fmt.Errorf("invalid board id %q", data.BoardId)
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return nil, err
	}
	return boardstore.Answers(dir, data.BoardId)
}

// BoardAnswerAckCommand is the frontend's word that a drawing landed on the board, or could not: the answer leaves the
// inbox either way, and the turn ends answered, or failed with the error. The board stays busy until this arrives, so
// it asks nothing of the board's file: an answer for a board whose file is gone fails its turn all the same.
func (ws *WshServer) BoardAnswerAckCommand(ctx context.Context, data wshrpc.CommandBoardAnswerAckData) error {
	if !boardstore.ValidID(data.BoardId) {
		return fmt.Errorf("invalid board id %q", data.BoardId)
	}
	if data.TurnId == "" {
		return errors.New("turnid is required")
	}
	dir, err := boardDir(data.Project)
	if err != nil {
		return err
	}
	if err := boardstore.AckAnswer(dir, data.BoardId, data.AnswerId); err != nil {
		return err
	}
	b := boarddrawer.Board{Project: data.Project, BoardId: data.BoardId}
	if data.Error != "" {
		return boardDrawer.LandFailed(b, data.TurnId, data.Error)
	}
	return boardDrawer.Answered(b, data.TurnId, boarddrawer.Landing{
		ShapeIds: data.ShapeIds, Undo: data.Undo, Spread: data.Spread, Overlaps: data.Overlaps, Marks: data.Marks,
	})
}

// BoardAnswerSendCommand is an answer the person typed into an answer box on the board, sent to the board's agent as a
// board turn of its own (Kind answer): the words are the turn's Question, the box's question is its AnswerTo, and it is
// born forwarded and waiting, as a reroute to the agent is. No drawer turn runs and the board need not be idle. The board
// may have no agent, or one whose tab is gone: the forwarder then ends the turn agentgone and the answer stays on the
// board, so only the answer itself and the board are checked here. Refused with no words, no question, an invalid board
// id, no project or a board whose file won't open.
func (ws *WshServer) BoardAnswerSendCommand(ctx context.Context, data wshrpc.CommandBoardAnswerSendData) error {
	words := strings.TrimSpace(data.Words)
	if words == "" {
		return errors.New("the answer has no words")
	}
	question := strings.TrimSpace(data.Question)
	if question == "" {
		return errors.New("the answer box has no question")
	}
	b, info, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		return err
	}
	if info.LoadError != "" {
		return fmt.Errorf("the board's file won't open: %s", info.LoadError)
	}
	now := time.Now().UnixMilli()
	turn := wshrpc.BoardTurn{
		ID: uuid.NewString(), Ts: now, Kind: boarddrawer.KindAnswer, Question: words, AnswerTo: question,
		DrawingId: data.DrawingId, State: boarddrawer.StateForwarded, AnsweredTs: now,
		Forward: &wshrpc.BoardForward{State: boarddrawer.ForwardWaiting},
	}
	if data.ShapeId != "" {
		turn.SelectedIds = []string{data.ShapeId}
	}
	return forwardNewTurn(b, turn)
}

// BoardUndoBeginCommand starts an Undo: it takes the board from the drawer and returns the snapshot to undo from, read
// under that hold, so no drawing can land and replace it before the undo is over. The frontend takes the turn back from
// this snapshot, then ends the hold with BoardUndoDoneCommand (the drawer lets go by itself after a minute). Refused,
// with nothing held, while a turn runs on the board or an answer waits in its inbox, and when it has nothing to undo.
func (ws *WshServer) BoardUndoBeginCommand(ctx context.Context, data wshrpc.CommandBoardRefData) (*wshrpc.BoardUndo, error) {
	b, _, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		return nil, err
	}
	snapshot, err := boardDrawer.UndoBegin(b)
	if err != nil {
		return nil, err
	}
	return &snapshot, nil
}

// BoardUndoDoneCommand is the frontend's word that its undo is over, and it hands the board back to the drawer. When it
// took a drawn turn's drawing back off the board, the snapshot is dropped and the turn is stamped UndoneTs and
// published, so History and the Chat card stop offering it; only the turn the snapshot belongs to, the board's latest
// drawn one, can be undone. When it could not (data.Error), the board is as it was and the snapshot stays. The board is
// handed back whatever the outcome, a refusal included and a board that can no longer be read (deleted meanwhile) too,
// but only from the hold data.HoldId names: a done that arrives after its hold ran out frees no newer one.
func (ws *WshServer) BoardUndoDoneCommand(ctx context.Context, data wshrpc.CommandBoardUndoDoneData) error {
	b, _, err := boardOf(data.Project, data.BoardId)
	if err != nil {
		boardDrawer.ReleaseUndo(boarddrawer.Board{Project: data.Project, BoardId: data.BoardId}, data.HoldId)
		return err
	}
	return boardDrawer.UndoDone(b, data.HoldId, data.TurnId, data.Error)
}
