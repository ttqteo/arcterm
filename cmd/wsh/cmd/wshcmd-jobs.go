// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var jobsCmd = &cobra.Command{
	Use:   "jobs",
	Short: "hold or release arcterm's heavy-job queue",
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

var jobsHoldCmd = &cobra.Command{
	Use:   "hold",
	Short: "hold the heavy-job queue: nothing queued starts until it is released",
	Long: `Hold arcterm's heavy-job queue on this machine. No queued job starts until the queue is released: agent
commands, engine steps (Setup, Verify, Final), wsh protect and council calls all wait, each showing that the queue is
held. Jobs already running finish; none is killed. Run now in the Jobs popover still starts one waiting job.

The hold is the jobs:hold setting, kept for this machine only, so it outlasts an arcterm restart. It wins over a pause
and over jobs:mode off. Release it with 'wsh jobs release' or Release in the Jobs popover.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    func(cmd *cobra.Command, args []string) error { return jobsSetHold(true) },
}

var jobsReleaseCmd = &cobra.Command{
	Use:     "release",
	Short:   "release a held heavy-job queue, so its queued jobs start again",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    func(cmd *cobra.Command, args []string) error { return jobsSetHold(false) },
}

func init() {
	jobsCmd.AddCommand(jobsHoldCmd)
	jobsCmd.AddCommand(jobsReleaseCmd)
	rootCmd.AddCommand(jobsCmd)
}

// jobsHoldPatch is the setting a hold or a release writes. A release writes false rather than deleting the key, as
// Resume writes jobs:pauseuntil 0.
func jobsHoldPatch(hold bool) wshrpc.MetaSettingsType {
	return wshrpc.MetaSettingsType{MetaMapType: waveobj.MetaMapType{wconfig.ConfigKey_JobsHold: hold}}
}

func jobsSetHold(hold bool) error {
	if err := wshclient.SetConfigCommand(RpcClient, jobsHoldPatch(hold), &wshrpc.RpcOpts{Timeout: 5000}); err != nil {
		return fmt.Errorf("writing %s: %w", wconfig.ConfigKey_JobsHold, err)
	}
	if hold {
		WriteStdout("heavy-job queue held: nothing queued starts until 'wsh jobs release'\n")
	} else {
		WriteStdout("heavy-job queue released\n")
	}
	return nil
}
