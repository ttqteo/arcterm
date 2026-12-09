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

var agentsCloseSelf bool

var agentsCloseCmd = &cobra.Command{
	Use:   "close <tab> | close --self",
	Short: "close one of your workers that is idle or asleep, or with --self your own tab",
	Long: `Close a worker you started with 'wsh agents start': its process ends and its tab closes. Its conversation stays in
Library. <tab> is a tab id or a unique prefix of one, as 'wsh agents list' prints it.

Only your own workers close, and only when they are idle or asleep. One that is working is refused (wait for it with
'wsh agents wait <tab>'), so is one stopped on a question or a permission prompt, and so is any agent you did not
start. A worker that slept for an hour after you were told it was idle, with no message since, closes on its own.

Prints 'closed worker <tab>' once the tab is gone.

--self closes your own tab, as the person's Close does, with no dialog: run it only when the person told you to close
this agent, and as the last thing you do, since your process ends a moment after it prints. The conversation goes on
the cockpit's reopen stack (Mod+Shift+T) and stays in Library.`,
	Args: func(cmd *cobra.Command, args []string) error {
		if agentsCloseSelf {
			return cobra.NoArgs(cmd, args)
		}
		return cobra.ExactArgs(1)(cmd, args)
	},
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsCloseRun,
}

func init() {
	agentsCloseCmd.Flags().BoolVar(&agentsCloseSelf, "self", false, "close your own tab (only when the person told you to)")
}

// what `wsh agents close` reaches outside itself, so the tests script each: who is calling and the RPC
var (
	agentsCloseFrom = resolveBlockArg
	agentsCloseRPC  = func(data wshrpc.CommandAgentsCloseData) error {
		return wshclient.AgentsCloseCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: agentsCloseTimeoutMs})
	}
	// the cockpit closes the caller's own tab: only it puts the conversation on the reopen stack
	agentsCloseSelfRPC = func(data wshrpc.CommandUiAgentCloseSelfData) (string, error) {
		return wshclient.UiAgentCloseSelfCommand(RpcClient, data, uiOpts())
	}
)

func agentsCloseRun(cmd *cobra.Command, args []string) error {
	if agentsCloseSelf {
		return agentsCloseSelfDo(os.Stdout, os.Getenv("WAVETERM_BLOCKID"), wshrpc.UiAgentCloseSelfViaCommand)
	}
	return agentsCloseDo(os.Stdout, args[0])
}

// agentsCloseSelfDo asks the cockpit to close the tab of the agent whose terminal is blockId. The cockpit answers before
// it closes the tab, so the answer is printed while the process still runs.
func agentsCloseSelfDo(out io.Writer, blockId, via string) error {
	if blockId == "" {
		return fmt.Errorf("wsh agents close --self runs inside an agent's terminal: WAVETERM_BLOCKID is not set")
	}
	notice, err := agentsCloseSelfRPC(wshrpc.CommandUiAgentCloseSelfData{CallerBlockId: blockId, Via: via})
	if err != nil {
		return uiErr(err)
	}
	if notice != "" {
		fmt.Fprintln(out, notice)
	}
	return nil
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
