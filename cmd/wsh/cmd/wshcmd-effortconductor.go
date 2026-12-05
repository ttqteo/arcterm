// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"

	"github.com/spf13/cobra"
)

var effortAutoCmd = &cobra.Command{
	Use:   "auto <effort>",
	Short: "run an initiative autonomously: start its conductor",
	Long: `Run an initiative autonomously. Arc starts one long-lived agent, the initiative's conductor, which asks you a
short kickoff, splits the initiative into chunks and works each one with workers and orchestrator runs.

The initiative needs a project (wsh effort project <effort> <name>) and must not have a live conductor. If you closed
its conductor's tab, this opens it again with its record kept. --goal says in a sentence what it should achieve.`,
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		return errors.New("not implemented")
	},
}

// effortRegroundCmd is the SessionStart hook arcterm installs for a compacted conductor: it prints what the conductor
// needs to read again.
var effortRegroundCmd = &cobra.Command{
	Use:    "reground",
	Short:  "print what a compacted conductor re-reads (a hook; arcterm installs it)",
	Hidden: true,
	Args:   cobra.NoArgs,
	RunE: func(cmd *cobra.Command, args []string) error {
		return errors.New("not implemented")
	},
}

func init() {
	effortAutoCmd.Flags().String("goal", "", "what the conductor should achieve, in a sentence")
	effortRegroundCmd.Flags().Bool("inject", false, "wrap the text as a hook injection")
	effortCmd.AddCommand(effortAutoCmd, effortRegroundCmd)
}
