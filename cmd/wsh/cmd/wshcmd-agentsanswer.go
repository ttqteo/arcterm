// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"

	"github.com/spf13/cobra"
)

var agentsAnswerCmd = &cobra.Command{
	Use:   "answer <tab> <answers-json>",
	Short: "answer the question a worker you started has open",
	Long: `Answer the structured question (AskUserQuestion, wsh ask) that a worker you started with 'wsh agents start' has
open. <tab> is the worker's tab id or a unique prefix of one, as 'wsh agents list' prints it. <answers-json> is a list
with one item per question: {"selectedindexes":[0]} picks the options at those places, {"text":"..."} answers in words.

Only the agent that started a worker answers its questions.`,
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		return errors.New("not implemented")
	},
}

func init() {
	agentsCmd.AddCommand(agentsAnswerCmd)
}
