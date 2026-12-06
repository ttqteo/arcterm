// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"
	"fmt"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

const boardRenameLong = `Give a board a new name. Name the board by board:<id>, as Chat's @ picker writes it, or by its current name (any
case), looked up in every project; a name several boards share is refused with their ids to pick from.

The new name is written into the board's file through arcterm, so a board open beside a Chat keeps it when it saves.
A name another board of the same project has is refused: "wsh board draw --board <name>" finds a board by it.

  wsh board rename auth-flow-draft auth-flow
  wsh board rename board:3f2a1b9c "Auth flow, v2"`

var boardRenameCmd = &cobra.Command{
	Use:   `rename <board:id | name> "<new name>"`,
	Short: "give a board a new name",
	Long:  boardRenameLong,
	Args:  cobra.ExactArgs(2),
	PreRunE: func(cmd *cobra.Command, args []string) error {
		if strings.TrimSpace(args[0]) == "" {
			return errors.New("name the board to rename")
		}
		if strings.TrimSpace(args[1]) == "" {
			return errors.New("the new name is blank")
		}
		return preRunSetupRpcClient(cmd, args)
	},
	RunE: boardRenameRun,
}

func init() {
	boardCmd.AddCommand(boardRenameCmd)
}

func boardRenameRun(cmd *cobra.Command, args []string) error {
	list, err := wshclient.BoardListCommand(RpcClient, wshrpc.CommandBoardListData{}, nil)
	if err != nil {
		return err
	}
	board, err := boardByRefOrName(list.Boards, args[0])
	if err != nil {
		return err
	}
	info, err := wshclient.BoardRenameCommand(RpcClient, wshrpc.CommandBoardRenameData{
		Project: board.Project, BoardId: board.ID, Name: args[1],
	}, nil)
	if err != nil {
		return err
	}
	fmt.Printf("Renamed board %q to %q (board:%s, %s).\n", board.Name, info.Name, info.ID, board.Project)
	return nil
}

// boardByRefOrName is the board arg names among every project's boards: by board:<id>, else by its name (trimmed, any
// case). A name no board has, or one several share, is an error; the latter lists their ids to pick from.
func boardByRefOrName(boards []wshrpc.BoardInfo, arg string) (wshrpc.BoardInfo, error) {
	if id, ok := boardRefID(arg); ok {
		for _, b := range boards {
			if b.ID == id {
				return b, nil
			}
		}
		return wshrpc.BoardInfo{}, fmt.Errorf("no board has the id %s", id)
	}
	name := strings.TrimSpace(arg)
	var found []wshrpc.BoardInfo
	for _, b := range boards {
		if strings.EqualFold(strings.TrimSpace(b.Name), name) {
			found = append(found, b)
		}
	}
	switch len(found) {
	case 0:
		return wshrpc.BoardInfo{}, fmt.Errorf("no board is named %q", name)
	case 1:
		return found[0], nil
	}
	lines := make([]string, len(found))
	for i, b := range found {
		lines[i] = fmt.Sprintf("  board:%s (%s)", b.ID, b.Project)
	}
	return wshrpc.BoardInfo{}, fmt.Errorf("%d boards are named %q; pass one by its id:\n%s", len(found), name, strings.Join(lines, "\n"))
}
