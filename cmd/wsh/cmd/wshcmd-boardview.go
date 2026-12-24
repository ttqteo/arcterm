// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"os"
	"slices"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

const (
	// a prompt waits on this, and the cockpit answers from memory
	boardViewTimeoutMs = 1500
	// most shapes and selected shapes one note carries
	boardViewMax         = 120
	boardViewSelectedMax = 20
)

var boardViewCmd = &cobra.Command{
	Use:   "view",
	Short: "print the board open beside your chat, the drawing in view and its text, as JSON; nothing when no board is",
	Long: `Print what the person sees on the board beside this agent's chat, as JSON: the board, the drawing in view, the shapes
selected in Edit and the drawing's text as "<id> <text>" lines (as 'wsh board shapes' lists them). Prints nothing when no
board is on screen beside the chat. The arc mod runs it with each prompt the person sends.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    boardViewRun,
}

func init() {
	boardCmd.AddCommand(boardViewCmd)
}

type boardViewDrawing struct {
	ID    string `json:"id"`
	N     int    `json:"n"`
	Title string `json:"title"`
}

type boardViewOut struct {
	BoardId  string            `json:"boardid"`
	Name     string            `json:"name"`
	Drawings int               `json:"drawings"`
	Drawing  *boardViewDrawing `json:"drawing,omitempty"`
	Selected []string          `json:"selected,omitempty"`
	Shapes   []string          `json:"shapes,omitempty"`
	More     int               `json:"more,omitempty"` // shapes left out of Shapes
}

func boardViewRun(cmd *cobra.Command, args []string) error {
	view, err := wshclient.UiBoardViewCommand(RpcClient, wshrpc.CommandUiBoardViewData{
		CallerBlockId: os.Getenv("WAVETERM_BLOCKID"),
	}, &wshrpc.RpcOpts{Route: wshutil.RouteId_Cockpit, Timeout: boardViewTimeoutMs})
	if err != nil {
		return uiErr(err)
	}
	if view == nil || view.BoardId == "" {
		return nil
	}
	read, err := wshclient.BoardReadCommand(RpcClient, wshrpc.CommandBoardRefData{Project: view.Project, BoardId: view.BoardId},
		&wshrpc.RpcOpts{Timeout: boardViewTimeoutMs})
	if err != nil {
		return err
	}
	out, err := boardViewFrom(*view, read.Data)
	if err != nil {
		return err
	}
	return jsonOut(out)
}

// boardViewFrom is the cockpit's view with the words the board file holds for it: the text in the drawing in view (the
// whole board's when it has no drawings), and the selected shapes'. Ids are cut as `wsh board shapes` cuts them.
func boardViewFrom(view wshrpc.UiBoardView, data string) (boardViewOut, error) {
	var file struct {
		Arc struct {
			Name string `json:"name"`
		} `json:"arc"`
	}
	if err := json.Unmarshal([]byte(data), &file); err != nil {
		return boardViewOut{}, errors.New("the board file does not read as a board")
	}
	live, rows, err := boardShapeRows(data)
	if err != nil {
		return boardViewOut{}, err
	}
	frameOf := map[string]string{}
	for _, e := range live {
		if e.FrameID != nil {
			frameOf[e.ID] = *e.FrameID
		}
	}
	out := boardViewOut{BoardId: view.BoardId, Name: oneLine(file.Arc.Name), Drawings: view.Drawings}
	short := boardRowShortIds(rows)
	if view.DrawingId != "" {
		out.Drawing = &boardViewDrawing{ID: view.DrawingId, N: view.DrawingN, Title: oneLine(view.DrawingTitle)}
	}
	for i, r := range rows {
		line := short[i] + " " + r.text
		if r.frame {
			if r.id == view.DrawingId {
				out.Drawing.ID = short[i]
			}
			continue
		}
		if len(out.Selected) < boardViewSelectedMax && (slices.Contains(view.Selected, r.id) || slices.Contains(view.Selected, r.elem)) {
			out.Selected = append(out.Selected, line)
		}
		inView := frameOf[r.id] == view.DrawingId || frameOf[r.elem] == view.DrawingId
		if view.DrawingId == "" {
			inView = view.Drawings == 0
		}
		if !inView {
			continue
		}
		if len(out.Shapes) == boardViewMax {
			out.More++
			continue
		}
		out.Shapes = append(out.Shapes, line)
	}
	return out, nil
}
