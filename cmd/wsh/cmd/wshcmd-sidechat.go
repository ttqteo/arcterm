// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"
	"io"
	"os"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// end only hands a finished answer to wavesrv, which keeps it and publishes it
const sideChatEndTimeoutMs = 5000

var sideChatCmd = &cobra.Command{
	Use:    "sidechat",
	Short:  "The side chat on Chat's right rail, answered by the Claude agent's fork in this block (the Claude mod)",
	Hidden: true,
}

var sideChatEndCmd = &cobra.Command{
	Use:                   "end",
	Short:                 "read the fork's answer from stdin and end the side question --key names (or give --error when there is none)",
	Args:                  cobra.NoArgs,
	PreRunE:               preRunSetupRpcClient,
	RunE:                  sideChatEndRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

var (
	sideChatEndKey    string
	sideChatEndError  string
	sideChatEndTokens int
)

func init() {
	sideChatEndCmd.Flags().StringVar(&sideChatEndKey, "key", "", "the key wavesrv sent with the question (the control line's sidekey)")
	sideChatEndCmd.Flags().StringVar(&sideChatEndError, "error", "", "why the fork gave no answer; stdin is not read")
	sideChatEndCmd.Flags().IntVar(&sideChatEndTokens, "tokens", 0, "the fork's input + cache read + cache write + output tokens")
	sideChatCmd.AddCommand(sideChatEndCmd)
	rootCmd.AddCommand(sideChatCmd)
}

// buildSideChatEndData is end's RPC data for the block's side question key. errText is why the fork gave no answer: stdin
// is then not read (it may never close), and wavesrv hands the question to sonnet. Otherwise the answer is stdin, whole
// and capped at 1 MiB: it comes on stdin, not argv, since a long answer runs past Windows' 32 K command line. Pure over
// its reader.
func buildSideChatEndData(blockID, key, errText string, tokens int, stdin io.Reader) (wshrpc.CommandSideChatEndData, error) {
	// the question belongs to the agent's block; a wsh run outside a block has no side chat to answer
	if blockID == "" {
		return wshrpc.CommandSideChatEndData{}, errors.New("sidechat end needs a block: run it from an arcterm terminal block")
	}
	if key == "" {
		return wshrpc.CommandSideChatEndData{}, errors.New("sidechat end needs --key, as the side question carried it")
	}
	if tokens < 0 {
		return wshrpc.CommandSideChatEndData{}, errors.New("sidechat end: --tokens cannot be negative")
	}
	data := wshrpc.CommandSideChatEndData{BlockId: blockID, Key: key, Tokens: tokens}
	if errText != "" {
		data.Error = errText
		return data, nil
	}
	raw, err := readChatSuggestStdin(stdin)
	if err != nil {
		return wshrpc.CommandSideChatEndData{}, err
	}
	data.Text = string(raw)
	return data, nil
}

func sideChatEndRun(cmd *cobra.Command, args []string) error {
	data, err := buildSideChatEndData(RpcContext.BlockId, sideChatEndKey, sideChatEndError, sideChatEndTokens, os.Stdin)
	if err != nil {
		return err
	}
	return wshclient.SideChatEndCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: sideChatEndTimeoutMs})
}
