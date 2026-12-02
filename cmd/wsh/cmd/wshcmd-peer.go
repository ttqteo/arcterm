// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

const (
	// turning the port on starts tailscale serve, which can take a few seconds
	peerRpcTimeoutMs = 30_000
	// the tailnet HTTPS port the peer port is served on (peer.TailnetPort)
	peerTailnetPort = 47822
)

var peerCmd = &cobra.Command{
	Use:   "peer",
	Short: "let your other machines list, read and message this machine's agents, over Tailscale",
	Args:  cobra.NoArgs,
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

var peerOnCmd = &cobra.Command{
	Use:   "on",
	Short: "open the peer port on your tailnet (run it on each machine)",
	Long: `Open the peer port: this machine's live agents become visible to your other machines on the same tailnet,
and theirs to this one, through 'wsh agents list', 'send', 'read' and 'wait' with a <machine>:<tab> id. Only
devices logged in as the same Tailscale user get in. The setting is kept across launches.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		st, err := wshclient.PeerOnCommand(RpcClient, &wshrpc.RpcOpts{Timeout: peerRpcTimeoutMs})
		if err != nil {
			return fmt.Errorf("peer on: %w", err)
		}
		printLines(peerOnLines(st))
		return nil
	},
}

var peerOffCmd = &cobra.Command{
	Use:     "off",
	Short:   "close the peer port",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		st, err := wshclient.PeerOffCommand(RpcClient, &wshrpc.RpcOpts{Timeout: peerRpcTimeoutMs})
		if err != nil {
			return fmt.Errorf("peer off: %w", err)
		}
		printLines(peerStatusLines(st))
		return nil
	},
}

var peerStatusCmd = &cobra.Command{
	Use:     "status",
	Short:   "print whether the peer port is on, how tailscale serve is doing, and the machines it knows",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE: func(cmd *cobra.Command, args []string) error {
		st, err := wshclient.PeerStatusCommand(RpcClient, &wshrpc.RpcOpts{Timeout: peerRpcTimeoutMs})
		if err != nil {
			return fmt.Errorf("peer status: %w", err)
		}
		printLines(peerStatusLines(st))
		return nil
	},
}

func init() {
	peerCmd.AddCommand(peerOnCmd, peerOffCmd, peerStatusCmd)
	rootCmd.AddCommand(peerCmd)
}

func printLines(lines []string) {
	for _, line := range lines {
		fmt.Println(line)
	}
}

// peerStatusLines is one line per field of the status: on or off, this machine's name, serve's state, serve's last
// line verbatim when it has one, and the machines that once answered.
func peerStatusLines(st *wshrpc.PeerStatusData) []string {
	port := "off"
	if st.On {
		port = "on"
	}
	machine := st.Machine
	if machine == "" {
		machine = "(unknown)"
	}
	known := "none"
	if len(st.Known) > 0 {
		known = strings.Join(st.Known, ", ")
	}
	lines := []string{"peer port: " + port, "machine: " + machine, "serve: " + st.Serve}
	if st.LastErr != "" {
		lines = append(lines, "serve error: "+st.LastErr)
	}
	return append(lines, "known peers: "+known)
}

// peerOnLines is the status, and what turning the port on opened, unless serve failed to open it
func peerOnLines(st *wshrpc.PeerStatusData) []string {
	lines := peerStatusLines(st)
	if st.Serve != "down" {
		lines = append(lines, fmt.Sprintf("opened tailnet port %d, owner login only: your other machines can list, read and message this machine's agents", peerTailnetPort))
	}
	return lines
}
