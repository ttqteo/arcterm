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

// `wsh agents close` (spec 2026-12-05-kael-sync-agent-workers-design): the calling agent closes a worker of its own
// that is idle or asleep. wshcmd-agents.go registers the command. The server decides (agentworker.CloseBlocker) and
// closes the tab as any agent tab closes.

// the close stops the worker's process and deletes its tab
const agentsCloseTimeoutMs = 30_000

var agentsCloseCmd = &cobra.Command{
	Use:   "close <tab>",
	Short: "close one of your workers that is idle or asleep",
	Long: `Close a worker you started with 'wsh agents start': its process ends and its tab closes. Its conversation stays in
Library. <tab> is a tab id or a unique prefix of one, as 'wsh agents list' prints it.

Only your own workers close, and only when they are idle or asleep. One that is working is refused (wait for it with
'wsh agents wait <tab>'), so is one stopped on a question or a permission prompt, and so is any agent you did not
start. A worker that slept for an hour after you were told it was idle, with no message since, closes on its own.

Prints 'closed worker <tab>' once the tab is gone.`,
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsCloseRun,
}

// what `wsh agents close` reaches outside itself, so the tests script each: who is calling and the RPC
var (
	agentsCloseFrom = resolveBlockArg
	agentsCloseRPC  = func(data wshrpc.CommandAgentsCloseData) error {
		return wshclient.AgentsCloseCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: agentsCloseTimeoutMs})
	}
)

func agentsCloseRun(cmd *cobra.Command, args []string) error {
	return agentsCloseDo(os.Stdout, args[0])
}

// agentsCloseDo closes the worker. A refusal from the server is the returned error, so the command exits non-zero and
// the caller reads why.
func agentsCloseDo(out io.Writer, tab string) error {
	from, err := agentsCloseFrom()
	if err != nil {
		return err
	}
	if err := agentsCloseRPC(wshrpc.CommandAgentsCloseData{Tab: tab, FromORef: from.String()}); err != nil {
		return err
	}
	fmt.Fprintf(out, "closed worker %s\n", tab)
	return nil
}
