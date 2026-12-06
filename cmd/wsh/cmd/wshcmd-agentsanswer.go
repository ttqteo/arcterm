// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// `wsh agents answer` (core spec 2026-12-05-kael-sync-conductor-core-design): a conductor answers the structured
// question (AskUserQuestion, `wsh ask`) of a worker it started, the way the person's panel does. The line Arc sends the
// conductor when a worker asks shows the command (conductor.AskFromWorker). The server delivers the answer as it does
// the panel's (AnswerAgentCommand); this command decides only whose worker it is.

// the answer is typed into the worker's terminal, which can take a moment
const agentsAnswerTimeoutMs = 30_000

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
		return agentsAnswerDo(os.Stdout, args[0], args[1])
	},
}

// what `wsh agents answer` reaches outside itself, so the tests script each: the caller's tab, the roster, the block a
// worker's agent runs in, and the RPC
var (
	agentsAnswerCaller = getTabIdFromEnv
	agentsAnswerRoster = func() ([]wshrpc.AgentInfo, error) {
		rtn, err := wshclient.AgentsListCommand(RpcClient, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
		if err != nil {
			return nil, err
		}
		return rtn.Agents, nil
	}
	// a worker opens in its parent's workspace, so that is the one to look in
	agentsAnswerBlockOf = func(tab string) (string, error) {
		workspaceId, err := runsWorkspaceId()
		if err != nil {
			return "", err
		}
		entries, err := wshclient.BlocksListCommand(RpcClient, wshrpc.BlocksListRequest{WorkspaceId: workspaceId}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
		if err != nil {
			return "", fmt.Errorf("listing blocks: %w", err)
		}
		return agentsAnswerBlockIn(entries, tab)
	}
	agentsAnswerRPC = func(data wshrpc.CommandAnswerAgentData) error {
		return wshclient.AnswerAgentCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: agentsAnswerTimeoutMs})
	}
)

// agentsAnswerDo answers the open question of one of the caller's workers. A refusal, here or from the server, is the
// returned error, so the command exits non-zero and the caller reads why; nothing is printed as answered.
func agentsAnswerDo(out io.Writer, tab, answersJSON string) error {
	answers, err := parseAgentAnswers(answersJSON)
	if err != nil {
		return err
	}
	caller := agentsAnswerCaller()
	if caller == "" {
		return errors.New("wsh agents answer runs from an agent's own terminal: this one has no tab")
	}
	rows, err := agentsAnswerRoster()
	if err != nil {
		return err
	}
	worker, err := agentsResolveTab(rows, tab)
	if err != nil {
		return err
	}
	if worker.ParentTab != caller {
		return fmt.Errorf("agent %s is not your worker: only the agent that started a worker answers its asks (wsh agents start)", tab8(worker.TabId))
	}
	blockId, err := agentsAnswerBlockOf(worker.TabId)
	if err != nil {
		return err
	}
	if err := agentsAnswerRPC(wshrpc.CommandAnswerAgentData{ORef: "block:" + blockId, Answers: answers}); err != nil {
		return err
	}
	fmt.Fprintf(out, "answered %s\n", tab8(worker.TabId))
	return nil
}

// parseAgentAnswers reads the answers argument: a list with one item per question, each either the options picked
// (selectedindexes) or words (text), never both and never neither: the server types exactly one of them.
func parseAgentAnswers(s string) ([]baseds.AgentAnswerItem, error) {
	dec := json.NewDecoder(bytes.NewReader([]byte(s)))
	dec.DisallowUnknownFields()
	var items []baseds.AgentAnswerItem
	if err := dec.Decode(&items); err != nil {
		return nil, fmt.Errorf(`<answers-json> is not valid JSON for a list of answers: %v (for example '[{"selectedindexes":[0]}]' or '[{"text":"..."}]')`, err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errors.New(`<answers-json> is not valid JSON for a list of answers: text after the list`)
	}
	if len(items) == 0 {
		return nil, errors.New(`<answers-json> needs at least one answer, one per question (for example '[{"selectedindexes":[0]}]')`)
	}
	for i, it := range items {
		hasText, hasIdx := it.Text != "", len(it.SelectedIndexes) > 0
		if hasText == hasIdx {
			return nil, fmt.Errorf(`answer item %d must hold either "selectedindexes" (the options picked) or "text" (an answer in words), not both and not neither`, i+1)
		}
		for _, idx := range it.SelectedIndexes {
			if idx < 0 {
				return nil, fmt.Errorf(`answer item %d: "selectedindexes" counts from 0, got %d`, i+1, idx)
			}
		}
	}
	return items, nil
}

// agentsAnswerBlockIn is the block a tab's agent runs in: the tab's first block, as the roster reads it. The list
// holds the blocks of the caller's workspace only, and a worker opens in its parent's.
func agentsAnswerBlockIn(entries []wshrpc.BlocksListEntry, tab string) (string, error) {
	for _, e := range entries {
		if e.TabId == tab {
			return e.BlockId, nil
		}
	}
	return "", fmt.Errorf("found no block in tab %s, in this workspace: the worker's tab may have closed", tab)
}

func init() {
	agentsCmd.AddCommand(agentsAnswerCmd)
}
