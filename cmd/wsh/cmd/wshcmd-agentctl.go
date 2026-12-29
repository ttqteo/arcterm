// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// agentCtlTimeout is the stream's RPC ceiling: it lives as long as the agent session that holds it.
const agentCtlTimeout = 30 * 24 * time.Hour

var agentCtlCmd = &cobra.Command{
	Use:                   "agentctl",
	Short:                 "stream the cockpit's prompts for this block's agent session, one JSON line each (the Claude mod)",
	Args:                  cobra.NoArgs,
	RunE:                  agentCtlRun,
	PreRunE:               preRunSetupRpcClient,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

// agentCtlDropped is the reason the session gave for refusing the prompt on stdin
var agentCtlDropped string

func init() {
	agentCtlCmd.Flags().StringVar(&agentCtlDropped, "dropped", "", "report that the session refused the prompt on stdin, for this reason")
	rootCmd.AddCommand(agentCtlCmd)
}

func agentCtlRun(cmd *cobra.Command, args []string) error {
	// a claude nested in the block's agent would replace the agent's stream, and take it away when it ends
	if agentobserve.NestedSession() {
		return nil
	}
	oref, err := resolveBlockArg()
	if err != nil {
		return fmt.Errorf("resolving block: %w", err)
	}
	if agentCtlDropped != "" {
		text, err := io.ReadAll(os.Stdin)
		if err != nil {
			return fmt.Errorf("reading the refused prompt: %w", err)
		}
		data := wshrpc.CommandAgentPromptDroppedData{ORef: oref.String(), Text: string(text), Reason: agentCtlDropped}
		return wshclient.AgentPromptDroppedCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: 5000})
	}
	msgs := wshclient.AgentControlCommand(RpcClient, wshrpc.CommandAgentControlData{ORef: oref.String()}, &wshrpc.RpcOpts{Timeout: agentCtlTimeout.Milliseconds()})
	out := json.NewEncoder(os.Stdout)
	for msg := range msgs {
		if msg.Error != nil {
			return msg.Error
		}
		if err := out.Encode(msg.Response); err != nil {
			return fmt.Errorf("writing a prompt: %w", err)
		}
	}
	return nil
}
