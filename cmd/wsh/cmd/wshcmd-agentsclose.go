// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"

	"github.com/spf13/cobra"
)

// `wsh agents close` (spec 2026-12-05-kael-sync-agent-workers-design): the calling agent closes a worker of its own
// that is idle or asleep. wshcmd-agents.go registers the command; the closing task fills in its Long text and its run.

var agentsCloseCmd = &cobra.Command{
	Use:     "close <tab>",
	Short:   "close one of your workers that is idle or asleep",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsCloseRun,
}

func agentsCloseRun(cmd *cobra.Command, args []string) error {
	return errors.New("not implemented")
}
