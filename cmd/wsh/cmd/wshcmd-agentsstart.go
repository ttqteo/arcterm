// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// `wsh agents start` (spec 2026-12-05-kael-sync-agent-workers-design): the calling agent starts a worker, a new agent
// tab it owns. wshcmd-agents.go registers the command. Every start asks the Token burn gate first, as `wsh council
// start` does, and nothing opens when the person says no.

// the start opens a tab, may make a worktree and links its tools, then starts a process
const agentsStartTimeoutMs = 120_000

var agentsStartCmd = &cobra.Command{
	Use:   "start [prompt]",
	Short: "start a worker: a new agent tab that takes your prompt as its first turn and tells you when it is idle",
	Long: `Start a worker: an agent of your own in a tab of its own, which the person can watch, type into, stop or
close. It takes the prompt as its first turn, and you hear one line when it goes idle after a turn you gave it:

  Worker <tab> ("<name>") is idle after the turn you gave it. Read its answer: wsh agents read <tab>

Read its answer with 'wsh agents read <tab>', or wait for it with 'wsh agents wait <tab>'. Hand it the next turn with
'wsh agents send <tab> "<text>"'; a worker that went to sleep wakes for it. Close one you are done with using
'wsh agents close <tab>'. A worker is no run: it has no branch, review or report, and it never counts toward the run limit.

The prompt is the argument or the contents of --file, never both. The worker runs your harness and model unless you
pass --harness (claude or pi), --model or --effort, and works in your directory unless you pass --cwd. It never runs
looser than you: --permission-mode is skip or ask, and defaults to yours. --worktree gives it a new branch, off your
HEAD, in a worktree of its own; Arc merges nothing, so you merge or delete that branch yourself.

Every start asks the person's Token burn gate first: a start the person declines prints the reason and opens nothing.
A start is refused at once, saying why, when memory is short or when you are an agent of a run: a run delegates
through its plan. On success it prints the worker's tab id.`,
	Args:    cobra.MaximumNArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsStartRun,
}

func init() {
	agentsStartCmd.Flags().String("file", "", "read the prompt from this file instead of the argument")
	agentsStartCmd.Flags().String("harness", "", "claude or pi (default: yours)")
	agentsStartCmd.Flags().String("model", "", "the worker's model (default: yours)")
	agentsStartCmd.Flags().String("effort", "", "the harness's effort level")
	agentsStartCmd.Flags().String("permission-mode", "", "skip or ask; never looser than yours (default: yours)")
	agentsStartCmd.Flags().String("cwd", "", "the worker's directory (default: yours)")
	agentsStartCmd.Flags().Bool("worktree", false, "give the worker a new branch in a worktree off your HEAD")
}

// what `wsh agents start` reaches outside itself, so the tests script each: the gate, the RPC, the ledger's place and
// clock, and who is calling.
var (
	agentsStartGate      = tokengateDecide
	agentsStartLedgerDir = subagentLedgerDir
	agentsStartNow       = time.Now
	agentsStartTab       = getTabIdFromEnv
	agentsStartFrom      = resolveBlockArg
	agentsStartRPC       = func(data wshrpc.CommandAgentsStartData) (*wshrpc.CommandAgentsStartRtnData, error) {
		return wshclient.AgentsStartCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: agentsStartTimeoutMs})
	}
)

// agentsStartOpts is one `wsh agents start`, flags read.
type agentsStartOpts struct {
	prompt, harness, model, effort, permissionMode, cwd string
	worktree                                            bool
}

func agentsStartRun(cmd *cobra.Command, args []string) error {
	file, _ := cmd.Flags().GetString("file")
	prompt, err := agentsStartPrompt(args, file)
	if err != nil {
		return err
	}
	opts := agentsStartOpts{prompt: prompt}
	opts.harness, _ = cmd.Flags().GetString("harness")
	opts.model, _ = cmd.Flags().GetString("model")
	opts.effort, _ = cmd.Flags().GetString("effort")
	opts.permissionMode, _ = cmd.Flags().GetString("permission-mode")
	opts.cwd, _ = cmd.Flags().GetString("cwd")
	opts.worktree, _ = cmd.Flags().GetBool("worktree")
	return agentsStartDo(os.Stdout, os.Stderr, opts)
}

// agentsStartPrompt is the prompt: the argument or the file's contents, exactly one of them, not blank.
func agentsStartPrompt(args []string, file string) (string, error) {
	if (len(args) > 0) == (file != "") {
		return "", errors.New("pass the prompt as an argument or with --file, one of them")
	}
	prompt := ""
	if file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			return "", fmt.Errorf("reading --file: %w", err)
		}
		prompt = string(b)
	} else {
		prompt = args[0]
	}
	if strings.TrimSpace(prompt) == "" {
		return "", errors.New("the prompt is empty")
	}
	return prompt, nil
}

// agentsStartDo is the start: the gate, then the server. A verdict of not run, or a server refusal, is the returned
// error, so the command exits non-zero and the parent reads why; a broken gate is told on errOut and the start goes on.
func agentsStartDo(out, errOut io.Writer, opts agentsStartOpts) error {
	from, err := agentsStartFrom()
	if err != nil {
		return err
	}
	cwd := strings.TrimSpace(opts.cwd)
	if cwd != "" {
		// relative to where the parent typed it, not to the server
		if cwd, err = filepath.Abs(cwd); err != nil {
			return fmt.Errorf("--cwd: %w", err)
		}
	}
	tab := agentsStartTab()
	earlier := agentsStartEarlier(agentsStartLedgerDir(), tab, agentsStartNow())
	spawn := tokengate.Spawn{Tool: "Worker", Agents: 1, Earlier: earlier}
	verdict, gateErr := agentsStartGate(context.Background(), spawn, "", func(hold any) {
		if h, ok := hold.(tokengate.Hold); ok {
			fmt.Fprintln(out, h.Hold)
		}
	})
	switch {
	case gateErr != nil:
		// a broken gate never blocks an agent, here as in the Claude mod and for the council: the worker is wanted, only
		// its price is unknown
		fmt.Fprintf(errOut, "token gate unavailable (%v); starting the worker anyway\n", gateErr)
	case !verdict.Run:
		return errors.New(verdict.Reason)
	}
	rtn, err := agentsStartRPC(wshrpc.CommandAgentsStartData{
		Prompt:         opts.prompt,
		Harness:        opts.harness,
		Model:          opts.model,
		Effort:         opts.effort,
		PermissionMode: opts.permissionMode,
		Cwd:            cwd,
		Worktree:       opts.worktree,
		FromORef:       from.String(),
	})
	if err != nil {
		return err
	}
	agentsStartRecord(agentsStartLedgerDir(), tab, agentsStartNow())
	fmt.Fprintln(out, rtn.TabId)
	if rtn.Branch != "" {
		fmt.Fprintf(out, "worktree %s on branch %s\n", rtn.Cwd, rtn.Branch)
	}
	return nil
}

// The starts one parent made in the last agentworker.BurstWindow are the gate's Earlier, so a burst of workers meets the
// "Agents started together" rule as subagents do. The ledger is a file beside the subagent one, one unix-ms line per
// start that went through, and per caller tab: wsh is a new process each time and holds nothing between starts. Any
// trouble with it counts 0 and never blocks the start.

// agentsStartLedger is the ledger's path, "" when the caller or its tab id is unusable as a file name.
func agentsStartLedger(dir, tab string) string {
	if tab == "" || filepath.Base(tab) != tab {
		return ""
	}
	return filepath.Join(dir, "workers-"+tab)
}

// agentsStartStamps are the ledger's lines that are numbers, oldest first, unread lines left out.
func agentsStartStamps(path string) []int64 {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var stamps []int64
	for line := range strings.SplitSeq(string(data), "\n") {
		if ms, err := strconv.ParseInt(strings.TrimSpace(line), 10, 64); err == nil {
			stamps = append(stamps, ms)
		}
	}
	return stamps
}

// agentsStartEarlier is how many starts of the caller fall inside the burst window before now.
func agentsStartEarlier(dir, tab string, now time.Time) int {
	path := agentsStartLedger(dir, tab)
	if path == "" {
		return 0
	}
	n := 0
	for _, ms := range agentsStartStamps(path) {
		if now.UnixMilli()-ms <= agentworker.BurstWindow.Milliseconds() {
			n++
		}
	}
	return n
}

// agentsStartRecord adds a start made at now to the ledger and drops the lines older than the window. A failure is
// dropped: the worker is already open, and only a later count of its burst is lost.
func agentsStartRecord(dir, tab string, now time.Time) {
	path := agentsStartLedger(dir, tab)
	if path == "" || os.MkdirAll(dir, 0o755) != nil {
		return
	}
	var kept strings.Builder
	for _, ms := range agentsStartStamps(path) {
		if now.UnixMilli()-ms <= agentworker.BurstWindow.Milliseconds() {
			fmt.Fprintf(&kept, "%d\n", ms)
		}
	}
	fmt.Fprintf(&kept, "%d\n", now.UnixMilli())
	_ = os.WriteFile(path, []byte(kept.String()), 0o644)
}
