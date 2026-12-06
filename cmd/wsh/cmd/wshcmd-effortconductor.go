// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// the server opens the conductor's tab and waits for it, which takes longer than a read
const effortAutoTimeoutMs = 60_000

// the hook runs before a compacted conductor's next turn: it must not hold the turn up
const effortRegroundTimeoutMs = 5_000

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
		goal, _ := cmd.Flags().GetString("goal")
		return effortAutoDo(os.Stdout, args[0], goal)
	},
}

// what `wsh effort auto` reaches outside itself, so the tests script it
var effortAutoRPC = func(data wshrpc.CommandEffortAutoData) (*wshrpc.CommandEffortAutoRtnData, error) {
	return wshclient.EffortAutoCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: effortAutoTimeoutMs})
}

// effortAutoDo starts (or reopens) the initiative's conductor and names its tab. A refusal from the server is the
// returned error, so the command exits non-zero and the caller reads why.
func effortAutoDo(out io.Writer, effort, goal string) error {
	rtn, err := effortAutoRPC(wshrpc.CommandEffortAutoData{EffortOID: effort, Goal: goal})
	if err != nil {
		return err
	}
	verb := "started"
	if rtn.Reopened {
		verb = "reopened"
	}
	fmt.Fprintf(out, "%s the conductor in tab %s\n", verb, tab8(rtn.TabId))
	return nil
}

// tab8 is the first 8 characters of a tab id, as `wsh agents` takes them; a shorter id stays whole.
func tab8(tab string) string {
	if len(tab) > 8 {
		return tab[:8]
	}
	return tab
}

// effortShowKickoffDo prints what the conductor's kickoff settled: the done line, the non-goals, the failure criteria
// and the landing. The conductor's briefs name this command, since the record is the one place that does not drift.
// With asJSON it prints the Conductor object as it is, `null` for an initiative that has none. Before the hand-off it
// says so and returns nil: the caller is not wrong to ask.
func effortShowKickoffDo(out io.Writer, e *waveobj.Effort, asJSON bool) error {
	if asJSON {
		b, err := json.MarshalIndent(e.Conductor, "", "  ")
		if err != nil {
			return err
		}
		fmt.Fprintln(out, string(b))
		return nil
	}
	c := e.Conductor
	if c == nil || c.HandoffTs == 0 {
		fmt.Fprintln(out, "no kickoff handed off yet")
		return nil
	}
	fmt.Fprintf(out, "done: %s\n", kickoffAnswer(c.Done))
	fmt.Fprintf(out, "not doing: %s\n", kickoffAnswer(c.NotDoing))
	fmt.Fprintf(out, "failed if: %s\n", kickoffAnswer(c.FailedIf))
	fmt.Fprintf(out, "landing: %s\n", kickoffAnswer(c.Landing))
	return nil
}

// kickoffAnswer is an answer, or "(none)" for one left empty: a label with nothing after it reads as cut off.
func kickoffAnswer(s string) string {
	if s == "" {
		return "(none)"
	}
	return s
}

// effortRegroundCmd is the SessionStart hook arcterm installs for a compacted conductor: it prints what the conductor
// needs to read again. It runs in every Claude session, so like `jarvis dag rules` it is silent and succeeds
// everywhere else: outside arcterm, outside a conductor's tab, before the hand-off, and when the RPC fails.
var effortRegroundCmd = &cobra.Command{
	Use:           "reground",
	Short:         "print what a compacted conductor re-reads (a hook; arcterm installs it)",
	Hidden:        true,
	Args:          cobra.NoArgs,
	SilenceErrors: true,
	SilenceUsage:  true,
	RunE: func(cmd *cobra.Command, args []string) error {
		jwt := os.Getenv(wshutil.WaveJwtTokenVarName)
		if jwt == "" || setupRpcClient(nil, jwt) != nil {
			return nil
		}
		inject, _ := cmd.Flags().GetBool("inject")
		effortRegroundDo(os.Stdout, inject)
		return nil
	},
}

// the re-ground text of the caller's terminal, "" for a terminal that is no handed-off conductor's
var effortRegroundRPC = func() (string, error) {
	if RpcContext.BlockId == "" {
		return "", nil
	}
	return wshclient.EffortRegroundCommand(RpcClient, wshrpc.CommandEffortRegroundData{SourceBlock: "block:" + RpcContext.BlockId},
		&wshrpc.RpcOpts{Timeout: effortRegroundTimeoutMs})
}

// effortRegroundDo prints the re-ground text, wrapped as a SessionStart hook's added context under inject. It never
// fails the hook: an RPC error, an empty text and an unwrappable one all print nothing.
func effortRegroundDo(out io.Writer, inject bool) {
	text, err := effortRegroundRPC()
	if err != nil || text == "" {
		return
	}
	if !inject {
		fmt.Fprintln(out, text)
		return
	}
	payload, err := sessionStartPayload(text)
	if err != nil {
		return
	}
	fmt.Fprintln(out, string(payload))
}

// effortConductorCmd is the person's brake on a conductor (pause, resume, the check-in's answers, the done item's
// acknowledgement). Not implemented yet: the command is registered so the CLI surface is whole while the brakes are built.
var effortConductorCmd = &cobra.Command{
	Use:     "conductor <effort> <pause|resume|keep-going|stop|ack>",
	Short:   "pause, resume or answer the check-in of an initiative's conductor",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		return errors.New("not implemented")
	},
}

// effortFinishCmd is how a conductor ends: it hands in its final report. Not implemented yet, as effortConductorCmd.
var effortFinishCmd = &cobra.Command{
	Use:     "finish <effort> --report <file>",
	Short:   "finish an initiative's conductor with its final report (a conductor runs it)",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		return errors.New("not implemented")
	},
}

func init() {
	effortAutoCmd.Flags().String("goal", "", "what the conductor should achieve, in a sentence")
	effortRegroundCmd.Flags().Bool("inject", false, "wrap the text as a hook injection")
	effortFinishCmd.Flags().String("report", "", "the file holding the final report")
	effortCmd.AddCommand(effortAutoCmd, effortRegroundCmd, effortConductorCmd, effortFinishCmd)
}
