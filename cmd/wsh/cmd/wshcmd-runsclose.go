// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// the server closes each tab in turn, stopping its process, for up to two minutes (wshserver runCloseTimeout)
const runsCloseTimeoutMs = 130_000

var runsCloseCmd = &cobra.Command{
	Use:   "close [run-id...]",
	Short: "close the open sessions of finished runs, as the ✓ Close run on a landed row does",
	Long: `Close every session a finished run still holds in the Agent tree: its lead, workers, plan reviewers,
end reviewers and verifier. Each conversation stays in Library. Parked sessions and the session that started
the run stay. Closing a run also acknowledges its outcome, as 'wsh runs ack' does (a held land stays).

Name runs by id (a unique prefix works); a task, reviewer or verifier run closes its lead's whole run. Or pass
--landed to close every landed run of this project (or --project) that still has a session open: a run whose
branch landed, or a done run with no land at all. Cancelled runs and runs that did not land close only by name.

A run that is not over (still working, paused, or with its land pending, queued or resolving) is refused whole,
even with --yes. Inside an ended run, a session whose agent still works or waits on a question is left open
unless --yes. Exits non-zero when anything was refused.`,
	PreRunE: preRunSetupRpcClient,
	RunE:    runsCloseRun,
}

func init() {
	f := runsCloseCmd.Flags()
	f.Bool("landed", false, "close every landed run of the project that still has a session open")
	f.Bool("yes", false, "also close sessions whose agent still works or waits on a question")
	f.String("project", "", "project directory for --landed (default: the current directory)")
	f.String("channel", "", "channel id for --landed, instead of resolving the project")
	runsCmd.AddCommand(runsCloseCmd)
}

func runsCloseRun(cmd *cobra.Command, args []string) error {
	landed, _ := cmd.Flags().GetBool("landed")
	yes, _ := cmd.Flags().GetBool("yes")
	if landed == (len(args) > 0) {
		return errors.New("name the runs to close, or pass --landed: not both")
	}
	data := wshrpc.CommandCloseRunsData{Landed: landed, Yes: yes}
	var lines []string
	failed := false
	project := ""
	if landed {
		ch, err := runsChannel(cmd, false)
		if errors.Is(err, errRunsNoChannel) {
			fmt.Println(err.Error() + ": nothing to close")
			return nil
		}
		if err != nil {
			return err
		}
		data.ChannelId, project = ch.OID, ch.Name
	} else {
		for _, id := range args {
			runId, refusal := runsCloseResolve(id)
			if refusal != "" {
				lines = append(lines, refusal)
				failed = true
				continue
			}
			if !slices.Contains(data.RunIds, runId) {
				data.RunIds = append(data.RunIds, runId)
			}
		}
	}
	if landed || len(data.RunIds) > 0 {
		rtn, err := wshclient.CloseRunsCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: runsCloseTimeoutMs})
		if err != nil {
			return fmt.Errorf("closing runs: %w", err)
		}
		closeLines, closeFailed := runsCloseLines(rtn.Runs)
		lines, failed = append(lines, closeLines...), failed || closeFailed
		if landed && len(rtn.Runs) == 0 {
			lines = append(lines, fmt.Sprintf("no landed run of %s has a session open", project))
		}
	}
	for _, line := range lines {
		fmt.Println(line)
	}
	if failed {
		return errors.New("some runs or sessions were not closed")
	}
	return nil
}

// runsCloseResolve is the whole run id a named id stands for, or the line that refuses it: a queue entry has not
// started, so it has no sessions.
func runsCloseResolve(id string) (runId string, refusal string) {
	if strings.HasPrefix(id, "q-") {
		return "", fmt.Sprintf("%s: not closed: a queued run has not started ('wsh runs dequeue' removes it)", id)
	}
	_, run, err := runsLookup(id)
	if err != nil {
		return "", fmt.Sprintf("%s: not closed: %v", id, err)
	}
	if run == nil {
		return "", fmt.Sprintf("%s: not closed: no such run in any project", id)
	}
	return run.ID, ""
}

// runsCloseLines are the lines a close prints, one per run and one per session it left open, and whether anything
// was refused.
func runsCloseLines(results []wshrpc.RunCloseResult) (lines []string, failed bool) {
	for _, r := range results {
		head := strings.TrimSpace("run " + r.RunId + " " + runsClip(r.Title, runsGoalWidth))
		if r.NamedId != "" {
			head += fmt.Sprintf(" (the lead of %s)", r.NamedId)
		}
		switch {
		case r.Refusal != "":
			lines = append(lines, head+": not closed: "+r.Refusal)
			failed = true
			continue
		case r.Closed > 0:
			lines = append(lines, fmt.Sprintf("closed %s: %s", head, runsSessions(r.Closed)))
		case len(r.Refused) == 0:
			lines = append(lines, head+": nothing open")
		default:
			lines = append(lines, head+": closed no session")
		}
		for _, t := range r.Refused {
			lines = append(lines, "  "+strings.TrimSpace("left open "+t.TabId+" "+runsClip(t.Name, runsGoalWidth))+": "+t.Reason)
			failed = true
		}
		if r.AckError != "" {
			lines = append(lines, "  could not acknowledge it: "+r.AckError)
			failed = true
		}
	}
	return lines, failed
}

func runsSessions(n int) string {
	if n == 1 {
		return "1 session"
	}
	return fmt.Sprintf("%d sessions", n)
}
