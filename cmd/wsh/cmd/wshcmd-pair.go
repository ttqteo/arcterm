// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"os"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var pairCmd = &cobra.Command{
	Use:    "pair",
	Short:  "an agent pair, from inside one of its agents",
	Hidden: true,
	RunE:   func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

var pairContextInject bool

// pairContextCmd gives a paired agent its pair's list back after a compaction (docs/guide/agent-pair.md): the working
// agent writes only changes in its arc-pair blocks, so once the earlier replies are compacted away the list exists only
// in arcterm; an agent whose newest pair has ended is told so instead. It runs from a SessionStart hook in every Claude
// session, so it is silent and succeeds everywhere else: outside Wave, and in a tab that was never paired.
var pairContextCmd = &cobra.Command{
	Use:           "context",
	Short:         "print this agent's pair list and how to write or mark it, or that its pair ended (nothing if never paired)",
	Args:          cobra.NoArgs,
	SilenceErrors: true,
	SilenceUsage:  true,
	RunE:          pairContextRun,
}

func init() {
	pairContextCmd.Flags().BoolVar(&pairContextInject, "inject", false, "emit the text as a Claude Code SessionStart hook's added context")
	pairCmd.AddCommand(pairContextCmd)
	rootCmd.AddCommand(pairCmd)
}

func pairContextRun(cmd *cobra.Command, args []string) error {
	jwt := os.Getenv(wshutil.WaveJwtTokenVarName)
	if jwt == "" || setupRpcClient(nil, jwt) != nil {
		return nil
	}
	oref, err := resolveBlockArg()
	if err != nil {
		return nil
	}
	rtn, err := wshclient.PairContextCommand(RpcClient, wshrpc.CommandPairContextData{BlockId: oref.OID}, &wshrpc.RpcOpts{Timeout: 5000})
	if err != nil || rtn == nil || rtn.Text == "" {
		return nil
	}
	if !pairContextInject {
		fmt.Println(rtn.Text)
		return nil
	}
	out, err := sessionStartPayload(rtn.Text)
	if err != nil {
		return nil
	}
	fmt.Println(string(out))
	return nil
}
