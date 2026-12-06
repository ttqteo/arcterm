// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"io"
	"os"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// wavesrv keeps at most 1 MiB; reading one byte past that lets the server name the limit instead of the json parser
const claudeSessionMaxStdinBytes = 1<<20 + 1

// the mod does not wait on this command, so a wavesrv that does not answer must not hold its process for long
const claudeSessionSetTimeoutMs = 5000

var claudeSessionCmd = &cobra.Command{
	Use:    "claudesession",
	Short:  "the session snapshot of the Claude agent in this block (the Claude mod)",
	Hidden: true,
}

var claudeSessionSetCmd = &cobra.Command{
	Use:                   "set",
	Short:                 "read this Claude session's JSON snapshot from stdin and keep it for this block",
	Args:                  cobra.NoArgs,
	PreRunE:               preRunSetupRpcClient,
	RunE:                  claudeSessionSetRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

func init() {
	claudeSessionCmd.AddCommand(claudeSessionSetCmd)
	rootCmd.AddCommand(claudeSessionCmd)
}

func claudeSessionSetRun(cmd *cobra.Command, args []string) error {
	blockId := RpcContext.BlockId
	// the snapshot belongs to the agent's block; a wsh run outside a block has no agent to attach it to
	if blockId == "" {
		return fmt.Errorf("claudesession set needs a block: run it from an arcterm terminal block")
	}
	// stdin, not argv: a snapshot runs past Windows' 32 K command line
	raw, err := io.ReadAll(io.LimitReader(os.Stdin, claudeSessionMaxStdinBytes))
	if err != nil {
		return fmt.Errorf("claudesession set for block %s: reading the snapshot from stdin: %w", blockId, err)
	}
	err = wshclient.SetClaudeSessionCommand(RpcClient, wshrpc.CommandSetClaudeSessionData{
		BlockId:  blockId,
		Snapshot: string(raw),
	}, &wshrpc.RpcOpts{Timeout: claudeSessionSetTimeoutMs})
	if err != nil {
		return fmt.Errorf("claudesession set for block %s: %w", blockId, err)
	}
	return nil
}
