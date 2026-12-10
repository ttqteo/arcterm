// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// begin only records the message and builds the call; end stores the parsed note and the notebook words. Both are small
// reads and writes on wavesrv's vault, so neither waits as long as chatsuggest's begin, which reads transcripts.
const (
	studyBeginTimeoutMs = 5000
	studyEndTimeoutMs   = 5000
)

var studyCmd = &cobra.Command{
	Use:    "study",
	Short:  "English study mode's corrections and reply summaries, worked out by the Claude agent in this block (the Claude mod)",
	Hidden: true,
}

var studyBeginCmd = &cobra.Command{
	Use:                   "begin",
	Short:                 `read {"kind","session","text"} JSON from stdin, begin the call and print the completion to run as JSON; print nothing when there is nothing to do`,
	Args:                  cobra.NoArgs,
	PreRunE:               preRunSetupRpcClient,
	RunE:                  studyBeginRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

var studyEndCmd = &cobra.Command{
	Use:                   "end",
	Short:                 "read the model's answer from stdin and end the call --key names",
	Args:                  cobra.NoArgs,
	PreRunE:               preRunSetupRpcClient,
	RunE:                  studyEndRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

var studyProjectCmd = &cobra.Command{
	Use:   "project off|on|list [folder]",
	Short: "leave a project out of English only (off), put it back (on), or list the projects left out",
	Long: "English only is one toggle for every agent. A project turned off here is the exception: its agents get no English\n" +
		"replies and no corrections, as if the toggle were off. A project is named by its folder name (mit-thesis), so it\n" +
		"matches on every machine; an agent in any subfolder of it is in it too. With no folder, the current folder's name.",
	Args:                  cobra.RangeArgs(1, 2),
	PreRunE:               preRunSetupRpcClient,
	RunE:                  studyProjectRun,
	DisableFlagsInUseLine: true,
}

var (
	studyEndKey    string
	studyEndFailed bool
)

func init() {
	studyEndCmd.Flags().StringVar(&studyEndKey, "key", "", "the key begin printed")
	studyEndCmd.Flags().BoolVar(&studyEndFailed, "failed", false, "the mod got no answer; stdin is not read")
	studyCmd.AddCommand(studyBeginCmd, studyEndCmd, studyProjectCmd)
	rootCmd.AddCommand(studyCmd)
}

// studyBeginInput is what the mod writes to begin's stdin: the message (kind user) or the agent's reply (kind reply), and
// the session it belongs to. wavesrv decides whether a user message is a long paste (kind reading).
type studyBeginInput struct {
	Kind    string `json:"kind"`
	Session string `json:"session"`
	Text    string `json:"text"`
}

// studyBlockId is the agent's block: WAVETERM_BLOCKID, which the agent hook reads too, else the block id in the token.
func studyBlockId() string {
	if id := os.Getenv("WAVETERM_BLOCKID"); id != "" {
		return id
	}
	return RpcContext.BlockId
}

// parseStudyBeginInput turns begin's stdin into the RPC's data. The text goes through whole: wavesrv's study.Key and
// Classify read exactly what the person typed. Pure.
func parseStudyBeginInput(blockId string, raw []byte) (wshrpc.CommandStudyHookBeginData, error) {
	var in studyBeginInput
	if err := json.Unmarshal(raw, &in); err != nil {
		return wshrpc.CommandStudyHookBeginData{}, fmt.Errorf(`stdin is not {"kind","session","text"} JSON: %w`, err)
	}
	if blockId == "" {
		return wshrpc.CommandStudyHookBeginData{}, errors.New("study begin needs a block: run it from an arcterm terminal block")
	}
	if in.Kind != wshrpc.StudyKind_User && in.Kind != wshrpc.StudyKind_Reply {
		return wshrpc.CommandStudyHookBeginData{}, fmt.Errorf("kind must be %q or %q, got %q", wshrpc.StudyKind_User, wshrpc.StudyKind_Reply, in.Kind)
	}
	if in.Session == "" {
		return wshrpc.CommandStudyHookBeginData{}, errors.New("session is empty")
	}
	if strings.TrimSpace(in.Text) == "" {
		return wshrpc.CommandStudyHookBeginData{}, errors.New("text is empty")
	}
	return wshrpc.CommandStudyHookBeginData{BlockId: blockId, Session: in.Session, Kind: in.Kind, Text: in.Text}, nil
}

// studyBeginOutput is the one JSON line begin prints, {"key","system","prompt"}, or "" when wavesrv has nothing to do
// (study off, not eligible, too short, already done): an empty Key. A call with no key could not be ended, so it counts
// as nothing too. Pure.
func studyBeginOutput(rtn *wshrpc.CommandStudyHookBeginRtnData) string {
	if rtn == nil || rtn.Key == "" {
		return ""
	}
	out, err := json.Marshal(rtn)
	if err != nil {
		return ""
	}
	return string(out)
}

func studyBeginRun(cmd *cobra.Command, args []string) error {
	// refused before stdin is read: a run outside a block has no Chat to answer
	blockId := studyBlockId()
	if blockId == "" {
		return errors.New("study begin needs a block: run it from an arcterm terminal block")
	}
	raw, err := readChatSuggestStdin(os.Stdin)
	if err != nil {
		return err
	}
	data, err := parseStudyBeginInput(blockId, raw)
	if err != nil {
		return err
	}
	rtn, err := wshclient.StudyHookBeginCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: studyBeginTimeoutMs})
	if err != nil {
		return err
	}
	if out := studyBeginOutput(rtn); out != "" {
		fmt.Fprintln(cmd.OutOrStdout(), out)
	}
	return nil
}

// buildStudyEndData is end's RPC data. Failed means the mod got no answer, so stdin is not read (it may never close).
// The model's text comes on stdin, not argv: a long answer runs past Windows' 32 K command line. Pure over its reader.
func buildStudyEndData(key string, failed bool, stdin io.Reader) (wshrpc.CommandStudyHookEndData, error) {
	if key == "" {
		return wshrpc.CommandStudyHookEndData{}, errors.New("study end needs --key, as begin printed it")
	}
	if failed {
		return wshrpc.CommandStudyHookEndData{Key: key, Failed: true}, nil
	}
	raw, err := readChatSuggestStdin(stdin)
	if err != nil {
		return wshrpc.CommandStudyHookEndData{}, err
	}
	return wshrpc.CommandStudyHookEndData{Key: key, Text: string(raw)}, nil
}

func studyEndRun(cmd *cobra.Command, args []string) error {
	data, err := buildStudyEndData(studyEndKey, studyEndFailed, os.Stdin)
	if err != nil {
		return err
	}
	return wshclient.StudyHookEndCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: studyEndTimeoutMs})
}

// studyProjectRun is `wsh study project off|on|list [folder]`.
func studyProjectRun(cmd *cobra.Command, args []string) error {
	action := args[0]
	if action == "list" {
		if len(args) > 1 {
			return errors.New("list takes no folder")
		}
		st, err := wshclient.StudyStateCommand(RpcClient, nil)
		if err != nil {
			return fmt.Errorf("reading English only: %w", err)
		}
		printStudyOffProjects(cmd.OutOrStdout(), st.OffProjects)
		return nil
	}
	if action != "off" && action != "on" {
		return fmt.Errorf("%q is not off, on or list", action)
	}
	name := ""
	if len(args) > 1 {
		name = args[1]
	} else if wd, err := os.Getwd(); err == nil {
		name = wd
	}
	data := wshrpc.CommandStudySetData{ProjectOn: name}
	if action == "off" {
		data = wshrpc.CommandStudySetData{ProjectOff: name}
	}
	st, err := wshclient.StudySetCommand(RpcClient, data, nil)
	if err != nil {
		return fmt.Errorf("changing English only: %w", err)
	}
	printStudyOffProjects(cmd.OutOrStdout(), st.OffProjects)
	return nil
}

func printStudyOffProjects(w io.Writer, off []string) {
	if len(off) == 0 {
		fmt.Fprintln(w, "English only reaches every project.")
		return
	}
	fmt.Fprintf(w, "English only leaves out: %s\n", strings.Join(off, ", "))
}
