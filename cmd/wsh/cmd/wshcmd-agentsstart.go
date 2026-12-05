// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"

	"github.com/spf13/cobra"
)

// `wsh agents start` (spec 2026-12-05-kael-sync-agent-workers-design): the calling agent starts a worker, a new agent
// tab it owns. wshcmd-agents.go registers the command; the start task fills in its Long text and its run.

var agentsStartCmd = &cobra.Command{
	Use:     "start [prompt]",
	Short:   "start a worker: a new agent tab that takes your prompt as its first turn and tells you when it is idle",
	Args:    cobra.MaximumNArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsStartRun,
}

func init() {
	agentsStartCmd.Flags().String("file", "", "read the prompt from this file instead of the argument")
	agentsStartCmd.Flags().String("harness", "", "claude or pi (default: yours)")
	agentsStartCmd.Flags().String("model", "", "the worker's model (default: yours)")
	agentsStartCmd.Flags().String("effort", "", "the harness's effort level")
	agentsStartCmd.Flags().String("permission-mode", "", "skip or ask; never looser than yours (default: yours)")
	agentsStartCmd.Flags().String("cwd", "", "the worker's directory (default: yours)")
	agentsStartCmd.Flags().Bool("worktree", false, "give the worker a new branch in a worktree off your HEAD")
}

func agentsStartRun(cmd *cobra.Command, args []string) error {
	return errors.New("not implemented")
}
