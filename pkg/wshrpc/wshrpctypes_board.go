// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// BoardCommands is the boards: named Excalidraw files per project, each a talk with a read-only drawer. wavesrv
// owns the talk and the drawer; the frontend owns the scene and saves with the rev it read. A board belongs to a
// project by name (the registered project's name, the key the app bar's project picker uses).
type BoardCommands interface {
	BoardListCommand(ctx context.Context, data CommandBoardListData) (*BoardListRtnData, error)
	BoardReadCommand(ctx context.Context, data CommandBoardRefData) (*BoardReadRtnData, error)
	BoardSaveCommand(ctx context.Context, data CommandBoardSaveData) (*BoardSaveRtnData, error)
	BoardTalkCommand(ctx context.Context, data CommandBoardRefData) (*BoardTalk, error)
	BoardAskCommand(ctx context.Context, data CommandBoardAskData) error
	BoardAskStopCommand(ctx context.Context, data CommandBoardRefData) error
	BoardAskRetryCommand(ctx context.Context, data CommandBoardTurnData) error
	BoardRerouteCommand(ctx context.Context, data CommandBoardTurnData) error
	BoardAnswerInboxCommand(ctx context.Context, data CommandBoardRefData) ([]BoardAnswer, error)
	BoardAnswerAckCommand(ctx context.Context, data CommandBoardAnswerAckData) error
	BoardAnswerSendCommand(ctx context.Context, data CommandBoardAnswerSendData) error
	BoardUndoBeginCommand(ctx context.Context, data CommandBoardRefData) (*BoardUndo, error)
	BoardUndoDoneCommand(ctx context.Context, data CommandBoardUndoDoneData) error
	BoardAgentDrawCommand(ctx context.Context, data CommandBoardAgentDrawData) (*BoardAgentDrawRtnData, error)
	BoardTakeOverCommand(ctx context.Context, data CommandBoardTakeOverData) (*BoardInfo, error)
	BoardUntieCommand(ctx context.Context, data CommandBoardTakeOverData) error
	BoardDeleteCommand(ctx context.Context, data CommandBoardRefData) error
	BoardRenameCommand(ctx context.Context, data CommandBoardRenameData) (*BoardInfo, error)
}

type CommandBoardListData struct {
	Project string `json:"project,omitempty"` // empty: every project
}

type BoardListRtnData struct {
	Boards []BoardInfo `json:"boards"` // most recently active first
}

type BoardInfo struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Project    string `json:"project"`
	Path       string `json:"path"` // the .excalidraw file, absolute
	CreatedTs  int64  `json:"createdts"`
	ActiveTs   int64  `json:"activets"`          // last turn or answer, else created
	DrawnTs    int64  `json:"drawnts,omitempty"` // when the last drawing still on the board landed (undone turns not counted); 0: none
	State      string `json:"state,omitempty"`   // "answering" while a turn runs, "failed" when the last turn failed
	LoadError  string `json:"loaderror,omitempty"`
	Turns      int    `json:"turns,omitempty"`
	Shapes     int    `json:"shapes,omitempty"`     // live elements, bound text not counted
	AgentTabId string `json:"agenttabid,omitempty"` // the agent the board is tied to
	AgentTitle string `json:"agenttitle,omitempty"` // as the roster titled it: "claude · waveterm"
}

type CommandBoardRefData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
}

// CommandBoardRenameData gives a board a new name (BoardRenameCommand): Library's rename, `wsh board rename`.
type CommandBoardRenameData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
	Name    string `json:"name"`
}

type CommandBoardTurnData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
	TurnId  string `json:"turnid"`
}

// CommandBoardUndoDoneData ends an Undo (BoardUndoDoneCommand): TurnId is the turn whose drawing the frontend took back,
// HoldId the hold its begin returned (BoardUndo.HoldId). Error says why it could not (the board was left as it was), so
// the snapshot stays. The board is released either way, but only from that hold: a done that comes after its hold ran
// out releases nothing, not even a newer hold another window began.
type CommandBoardUndoDoneData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
	TurnId  string `json:"turnid"`
	HoldId  string `json:"holdid,omitempty"`
	Error   string `json:"error,omitempty"`
}

type BoardReadRtnData struct {
	Info BoardInfo `json:"info"`
	Data string    `json:"data"` // the file's JSON text
	Rev  string    `json:"rev"`
}

type CommandBoardSaveData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
	Data    string `json:"data"`
	BaseRev string `json:"baserev"`
}

type BoardSaveRtnData struct {
	Rev      string `json:"rev,omitempty"`
	Conflict bool   `json:"conflict,omitempty"` // the file changed since BaseRev; nothing was written
}

type CommandBoardAskData struct {
	Project     string   `json:"project"`
	BoardId     string   `json:"boardid"`
	Question    string   `json:"question"`
	On          string   `json:"on,omitempty"` // the selected shapes' labels
	SelectedIds []string `json:"selectedids,omitempty"`
	DrawingId   string   `json:"drawingid,omitempty"` // the drawing in view when the line was asked
}

// CommandBoardAnswerSendData is an answer the person typed into an answer box on the board (BoardAnswerSendCommand): the
// box (ShapeId) in its drawing (DrawingId), the question it asked and the person's words. It goes to the board's agent as a
// board turn; no drawer turn runs.
type CommandBoardAnswerSendData struct {
	Project   string `json:"project"`
	BoardId   string `json:"boardid"`
	ShapeId   string `json:"shapeid"`
	DrawingId string `json:"drawingid,omitempty"`
	Question  string `json:"question"`
	Words     string `json:"words"`
}

type CommandBoardAnswerAckData struct {
	Project  string   `json:"project"`
	BoardId  string   `json:"boardid"`
	AnswerId string   `json:"answerid"`
	TurnId   string   `json:"turnid"`
	ShapeIds []string `json:"shapeids,omitempty"`
	Error    string   `json:"error,omitempty"` // the landing failed: the turn fails and nothing changed
	// Undo is the landing's undo snapshot: JSON text only the frontend reads, kept on the talk for the board's latest
	// drawn turn. Empty: the turn has nothing to undo, and the snapshot of the turn before is dropped.
	Undo string `json:"undo,omitempty"`
	// the landing's last check: how many shapes it moved so none sits on another, and the pairs it could not move apart,
	// by label (`"A" on "B"`)
	Spread   int      `json:"spread,omitempty"`
	Overlaps []string `json:"overlaps,omitempty"`
	// Marks is what the landing marks as new or changed on the board: always sent, `{}` when it marks nothing (a new
	// drawing, a move, a redraw that changed nothing).
	Marks *BoardShapeMarks `json:"marks,omitempty"`
}

// BoardShapeMarks is what a drawing's landing marks on the board, by shape id: Added the shapes it added that are still
// on the board (bound text left out), less the redrawn shapes that matched a shape the redraw replaced; Changed the
// shapes it updated that are still on the board and not added. A redrawn shape that matched a replaced one is in
// neither. A move and a new drawing mark nothing. A landing that marks nothing carries an empty one (`"marks":{}`),
// which a turn from before this field existed does not have.
type BoardShapeMarks struct {
	Added   []string `json:"added,omitempty"`
	Changed []string `json:"changed,omitempty"`
}

// CommandBoardTakeOverData ties a board to a chat (BoardTakeOverCommand), or unties it from one (BoardUntieCommand): TabId, a live Claude agent of the board's project, takes the board
// over, whether its chat ended (Library's Open beside Chat) or is still running (the board cell's Chat picker).
type CommandBoardTakeOverData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid"`
	TabId   string `json:"tabid"`
}

// CommandBoardAgentDrawData is `wsh board draw`: the agent's block, the board's name, its one-line request and, when the
// board is new, the briefing that tells the drawer what it is about. Model (--model) makes this request's drawing the
// board's model frame when the board has none.
type CommandBoardAgentDrawData struct {
	BlockId string `json:"blockid"`
	Board   string `json:"board"`
	Ask     string `json:"ask,omitempty"`
	Context string `json:"context,omitempty"`
	Model   bool   `json:"model,omitempty"`
}

// BoardAgentDrawRtnData is what happened to the agent's request. State is the turn's end state: answered | failed |
// answering (the wait ran out while the drawer was still drawing).
type BoardAgentDrawRtnData struct {
	BoardId   string `json:"boardid"`
	BoardName string `json:"boardname"`
	Project   string `json:"project"`
	Created   bool   `json:"created,omitempty"`
	State     string `json:"state"`
	Added     int    `json:"added,omitempty"`
	Changed   int    `json:"changed,omitempty"`
	Removed   int    `json:"removed,omitempty"`
	Reason    string `json:"reason,omitempty"` // failed: why
	// answered: the shapes the drawing added or changed (a move: the frames it moved), for wsh to name their drawing
	ShapeIds []string `json:"shapeids,omitempty"`
	Spread   int      `json:"spread,omitempty"`   // answered: shapes the landing moved so none sits on another
	Overlaps []string `json:"overlaps,omitempty"` // answered: pairs still on one another, by label
}

// BoardArcRecord is the board file's "arc" key (its first key). Go reads it; the frontend writes it.
type BoardArcRecord struct {
	Name      string `json:"name"`
	CreatedTs int64  `json:"createdts"`
}

// BoardUpdateData is board:update's payload. What: list | talk | answer.
type BoardUpdateData struct {
	Project string `json:"project"`
	BoardId string `json:"boardid,omitempty"`
	What    string `json:"what"`
	TurnId  string `json:"turnid,omitempty"`
	State   string `json:"state,omitempty"`
	Reason  string `json:"reason,omitempty"`
}

// BoardAgent is the agent a board is tied to: the cockpit agent id (its tab), which survives sleep and an app restart.
type BoardAgent struct {
	TabId     string `json:"tabid"`
	Title     string `json:"title"`               // "claude · waveterm", as the roster titled it
	SessionId string `json:"sessionid,omitempty"` // the agent's latest claude session, refreshed at every drawer read
	ReadTs    int64  `json:"readts,omitempty"`    // the drawer has read the agent's turns up to here
}

// BoardForward is a turn sent to the board's agent instead of drawn. State: waiting | sent | replied | agentgone.
type BoardForward struct {
	State   string `json:"state"`
	Reason  string `json:"reason,omitempty"` // agentgone: the agent's tab is closed
	SentTs  int64  `json:"sentts,omitempty"`
	Reply   string `json:"reply,omitempty"` // the agent's reply, copied from the transcript
	ReplyTs int64  `json:"replyts,omitempty"`
}

// BoardTalk is a board's conversation with its drawer, kept in the <id>.talk.json sidecar that only wavesrv writes.
type BoardTalk struct {
	Project   string `json:"project"`
	BoardId   string `json:"boardid"`
	SessionId string `json:"sessionid,omitempty"` // the drawer's claude session
	// ContextTokens is SessionId's context after its last turn; past boarddrawer.MaxResumeTokens the next turn starts a
	// new session instead of resuming this one.
	ContextTokens int         `json:"contexttokens,omitempty"`
	Agent         *BoardAgent `json:"agent,omitempty"`
	Turns         []BoardTurn `json:"turns"`
	// Undo takes back the board's latest drawn turn: replaced by each drawn turn's ack, dropped once used.
	Undo *BoardUndo `json:"undo,omitempty"`
}

// BoardUndo is the undo snapshot of one drawn turn. Data is JSON text that only the frontend reads (what the landing
// added, and a copy of what it changed or removed, as it was); Go keeps it opaque. BoardUndoBeginCommand returns it,
// read as the board is taken for the undo, with HoldId naming that hold for the done to hand back; the talk's own
// snapshot never carries one.
type BoardUndo struct {
	TurnId string `json:"turnid"`
	Data   string `json:"data"`
	HoldId string `json:"holdid,omitempty"`
}

// BoardTurn is one line and what became of it. Kind: ask (yours: drawn or forwarded) | request (the agent's
// wsh board draw: drawn or failed) | answer (yours, typed into an answer box: forwarded to the agent, never drawn).
// State: waiting | answering | answered | forwarded | failed | stopped.
type BoardTurn struct {
	ID          string        `json:"id"`
	Ts          int64         `json:"ts"`
	Kind        string        `json:"kind"`
	Question    string        `json:"question,omitempty"` // an answer turn: the person's words
	AnswerTo    string        `json:"answerto,omitempty"` // an answer turn: the question its answer box asked; empty on every other turn
	On          string        `json:"on,omitempty"`
	SelectedIds []string      `json:"selectedids,omitempty"`
	DrawingId   string        `json:"drawingid,omitempty"` // kept for Retry, Draw instead and Send to agent
	Context     string        `json:"context,omitempty"`   // a request's briefing
	State       string        `json:"state"`
	Title       string        `json:"title,omitempty"`
	Added       int           `json:"added,omitempty"`
	Changed     int           `json:"changed,omitempty"`
	Removed     int           `json:"removed,omitempty"`
	ShapeIds    []string      `json:"shapeids,omitempty"`
	StartedTs   int64         `json:"startedts,omitempty"` // when it began answering: the UI's seconds and slow come from it
	AnsweredTs  int64         `json:"answeredts,omitempty"`
	Reason      string        `json:"reason,omitempty"`
	From        string        `json:"from,omitempty"` // the turn a send-the-other-way redoes
	Forward     *BoardForward `json:"forward,omitempty"`
	Model       bool          `json:"model,omitempty"`    // a request made with --model: its drawing becomes the board's model frame
	UndoneTs    int64         `json:"undonets,omitempty"` // when the person took this turn's drawing back
	Spread      int           `json:"spread,omitempty"`   // shapes the landing moved so none sits on another
	Overlaps    []string      `json:"overlaps,omitempty"` // pairs still on one another after it, by label
	// Marks is what the turn's landing marked as new or changed, kept apart from ShapeIds (which lists every shape the
	// drawing added or changed). Present on every landed turn from now on, `{}` when it marked nothing; absent on a turn
	// from before, and on one that has not landed or was retried.
	Marks *BoardShapeMarks `json:"marks,omitempty"`
}

// BoardAnswer is one drawer answer waiting in a board's answers inbox until the frontend applies it.
type BoardAnswer struct {
	ID      string   `json:"id"`
	Project string   `json:"project"`
	BoardId string   `json:"boardid"`
	TurnId  string   `json:"turnid"`
	Add     string   `json:"add,omitempty"`    // JSON array text of Excalidraw element skeletons
	Update  string   `json:"update,omitempty"` // JSON array text of element patches
	Remove  []string `json:"remove,omitempty"`
	// Move is JSON array text of {drawing, x, y}: drawings moved whole, each frame's new top-left. An answer that moves
	// adds, updates and removes nothing.
	Move string `json:"move,omitempty"`
	// Graph is JSON object text of boxes and arrows the board lays out itself (boarddrawer/graph.go); on an edit it
	// draws the drawing again from it.
	Graph string `json:"graph,omitempty"`
	// Title is a new drawing's frame name; DrawingId is the frame an edit changes, empty for a new drawing.
	Title     string `json:"title,omitempty"`
	DrawingId string `json:"drawingid,omitempty"`
	// Style is the look the drawing lands in: "clean" | "hand-drawn". Empty: a new drawing is hand-drawn, an edit keeps its
	// frame's.
	Style string `json:"style,omitempty"`
	// Model marks the frame this answer lands in (new or edited) as the board's model frame: set when the turn asked for
	// it and the board has none.
	Model bool  `json:"model,omitempty"`
	Ts    int64 `json:"ts"`
}
