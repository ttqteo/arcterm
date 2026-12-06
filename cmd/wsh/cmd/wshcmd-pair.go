// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"os"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var pairCmd = &cobra.Command{
	Use:   "pair",
	Short: "a judge for this agent's reply, from inside the agent (docs/guide/agent-pair.md)",
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

// pairStartCmd is an agent asking for a judge on the reply it offered one on, once the person typed their yes. The
// judge opens when the agent's turn ends (pkg/agentpair/request.go), so the command returns at once.
var pairStartCmd = &cobra.Command{
	Use:   "start",
	Short: "open a new judge on the reply your person's newest typed message answers, when this turn ends",
	Long: `Asks arcterm for a new judge (claude on opus, in this agent's folder) on the reply the person's newest
typed message answers: the reply you offered the judge in. Run it only after the person typed their yes.
The judge opens when this turn ends, as ⚖ Judge this reply opens one; end the turn with a short line.
Refused for an agent already in a pair, a pi agent, and with no reply before the person's message.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    pairStartRun,
}

// pairEstimateCmd prices a judge for an agent's offer line, from the pairs that finished on this machine.
var pairEstimateCmd = &cobra.Command{
	Use:     "estimate",
	Short:   "what a judge has cost here: median and p25–p90 of the newest finished pairs, and the cap",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    pairEstimateRun,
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
	pairCmd.AddCommand(pairStartCmd)
	pairCmd.AddCommand(pairEstimateCmd)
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

func pairStartRun(cmd *cobra.Command, args []string) error {
	oref, err := resolveBlockArg()
	if err != nil {
		return err
	}
	rtn, err := wshclient.PairJudgeRequestCommand(RpcClient, wshrpc.CommandPairJudgeRequestData{BlockId: oref.OID}, &wshrpc.RpcOpts{Timeout: 10_000})
	if err != nil {
		return err
	}
	fmt.Println(pairStartLine(rtn))
	return nil
}

// pairStartLine says which reply the judge reads and that it opens at the turn end.
func pairStartLine(r *wshrpc.CommandPairJudgeRequestRtnData) string {
	at := ""
	if r.ReplyTs > 0 {
		at = " (" + time.UnixMilli(r.ReplyTs).Format("15:04") + ")"
	}
	return fmt.Sprintf("Judge queued on your reply%s: %q\nIt opens when this turn ends: end it now, with one short line.", at, r.Reply)
}

func pairEstimateRun(cmd *cobra.Command, args []string) error {
	est, err := wshclient.PairEstimateCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 10_000})
	if err != nil {
		return err
	}
	fmt.Println(pairEstimateLine(est))
	return nil
}

// pairEstimateLine is what an agent's offer quotes: "~1.1M tokens (0.8M–1.9M, from the last 20 pairs), up to 3M", or
// with under three pairs measured, the cap alone.
func pairEstimateLine(e *wshrpc.CommandPairEstimateRtnData) string {
	limit := tokengate.FormatTokens(e.Cap)
	if e.P50 == 0 {
		return fmt.Sprintf("not enough pairs measured yet (%d finished); a judge is capped at %s tokens", e.Samples, limit)
	}
	return fmt.Sprintf("~%s tokens (%s–%s, from the last %d pairs), up to %s", tokengate.FormatTokens(e.P50),
		tokengate.FormatTokens(e.P25), tokengate.FormatTokens(e.P90), e.Samples, limit)
}
