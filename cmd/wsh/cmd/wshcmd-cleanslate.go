// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// cleanSlateStopTimeoutMs bounds `wsh cleanslate stop`: a run's pause waits out a merge under way and each agent's
// sleep waits for its tree to end. The stop finishes on the server even if this wait runs out.
const cleanSlateStopTimeoutMs = 10 * 60 * 1000

var cleanSlateCmd = &cobra.Command{
	Use:   "cleanslate",
	Short: "stop every agent at once (Clean Slate), show what it stopped, or resume it all",
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

var cleanSlateStopCmd = &cobra.Command{
	Use:   "stop",
	Short: "stop every agent: pause every active run, sleep every agent outside a run, hold the job queue",
	Long: `Clean Slate: one switch that stops every agent, then prints what it stopped.

  - every active top-level run is paused by you, never cancelled; a run arcterm had paused (RAM, usage limit) is kept
    paused for you, so nothing resumes it on its own
  - every agent outside a run is put to sleep: a working turn is cancelled with Esc first; an agent asking a question
    or waiting for a permission is slept without Esc, its question kept for you to answer
  - the heavy-job queue is held: nothing queued starts, jobs already running finish
  - services (dev servers, databases) keep running

Run from a terminal you type in, it stops at once. Run without one (an agent's shell), it needs --yes, so an agent
cannot set it off on its own: --yes is for when you asked it to. The agent that runs this command stays awake. What was stopped is kept until 'wsh cleanslate resume', and listed
again by 'wsh cleanslate show'. The report lists every checkout of a stopped agent or run that still has uncommitted
files.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    cleanSlateStopRun,
}

var cleanSlateShowCmd = &cobra.Command{
	Use:     "show",
	Short:   "print what the Clean Slate in force stopped",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    cleanSlateShowRun,
}

var cleanSlateResumeCmd = &cobra.Command{
	Use:   "resume",
	Short: "bring back what the Clean Slate stopped, in the order it stopped it, and end it",
	Long: `Resume the Clean Slate in force: each run it paused resumes, then each agent it put to sleep wakes, in the
order they were stopped (an agent that slept with a question kept is told what you answered meanwhile). The heavy-job
queue is released if the Clean Slate held it. What you resumed or woke by hand meanwhile is skipped. What cannot be
brought back is listed with why and stays in the Clean Slate, so running resume again tries it again.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    cleanSlateResumeRun,
}

var cleanSlateStopYes bool

func init() {
	cleanSlateStopCmd.Flags().BoolVar(&cleanSlateStopYes, "yes", false, "stop without a terminal (an agent's shell): only when the person asked for it")
	cleanSlateCmd.AddCommand(cleanSlateStopCmd)
	cleanSlateCmd.AddCommand(cleanSlateShowCmd)
	cleanSlateCmd.AddCommand(cleanSlateResumeCmd)
	rootCmd.AddCommand(cleanSlateCmd)
}

func cleanSlateResumeRun(cmd *cobra.Command, args []string) error {
	d, err := wshclient.CleanSlateResumeCommand(RpcClient, &wshrpc.RpcOpts{Timeout: cleanSlateStopTimeoutMs})
	if err != nil {
		return err
	}
	WriteStdout("%s", cleanSlateResumeReport(d))
	return nil
}

// cleanSlateResumeReport is what a Resume did, as text.
func cleanSlateResumeReport(d *wshrpc.CleanSlateResumeData) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Resumed %s, woke %s", plural(len(d.Runs), "run"), plural(len(d.Agents), "agent"))
	if d.ReleasedQueue {
		b.WriteString(", released the job queue")
	}
	b.WriteString("\n")
	for _, r := range d.Runs {
		b.WriteString("  run " + shortId(r.RunId) + "  " + r.Goal + "\n")
	}
	for _, a := range d.Agents {
		b.WriteString("  agent " + a.Name + "\n")
	}
	if len(d.Skipped) > 0 {
		b.WriteString("\nSkipped\n")
		for _, it := range d.Skipped {
			fmt.Fprintf(&b, "  %s %s  (%s)\n", it.Kind, it.Name, it.Reason)
		}
	}
	if len(d.Failed) > 0 {
		b.WriteString("\nCould not resume\n")
		for _, it := range d.Failed {
			fmt.Fprintf(&b, "  %s %s: %s\n", it.Kind, it.Name, it.Reason)
		}
	}
	if d.Kept {
		b.WriteString("\nThe Clean Slate stays in force for what could not resume: run 'wsh cleanslate resume' again.\n")
	} else {
		b.WriteString("\nThe Clean Slate is over.\n")
	}
	return b.String()
}

// cleanSlateStopRefusal is why a stop must not go ahead, "" when it can: with no terminal on stdin (an agent's tool
// shell, a script) it needs --yes. A person at a terminal typed it, which is the intent.
func cleanSlateStopRefusal(terminal, yes bool) string {
	if terminal || yes {
		return ""
	}
	return "not run: Clean Slate stops every agent and run. From an agent or a script it needs --yes, given only when " +
		"the person asked for it; the person can also start it from the command palette or Mod+Shift+Backspace"
}

func cleanSlateStopRun(cmd *cobra.Command, args []string) error {
	if reason := cleanSlateStopRefusal(stdinIsTerminal(), cleanSlateStopYes); reason != "" {
		return fmt.Errorf("%s", reason)
	}
	// the caller's block, when it runs in one, stays awake; outside a block there is none to keep
	caller := ""
	if from, err := resolveBlockArg(); err == nil {
		caller = from.String()
	}
	d, err := wshclient.CleanSlateStopCommand(RpcClient, wshrpc.CommandCleanSlateStopData{CallerORef: caller},
		&wshrpc.RpcOpts{Timeout: cleanSlateStopTimeoutMs})
	if err != nil {
		return err
	}
	WriteStdout("%s", cleanSlateReport(d))
	return nil
}

func cleanSlateShowRun(cmd *cobra.Command, args []string) error {
	d, err := wshclient.CleanSlateGetCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 5000})
	if err != nil {
		return err
	}
	if d == nil {
		WriteStdout("no Clean Slate is in force\n")
		return nil
	}
	WriteStdout("%s", cleanSlateReport(d))
	return nil
}

// cleanSlateReport is the report as text: what stopped, the trees with uncommitted files, what is left running and
// what failed to stop. The card in the cockpit shows the same lists.
func cleanSlateReport(d *wshrpc.CleanSlateData) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Clean Slate since %s\n", time.UnixMilli(d.StoppedTs).Format("01-02 15:04"))

	var freed uint64
	for _, r := range d.Runs {
		freed += r.HeldBytes
	}
	asking := 0
	for _, a := range d.Agents {
		freed += a.FreedBytes
		if a.Asking {
			asking++
		}
	}
	b.WriteString("\nStopped\n")
	fmt.Fprintf(&b, "  %s paused, %s asleep", plural(len(d.Runs), "run"), plural(len(d.Agents), "agent"))
	if asking > 0 {
		fmt.Fprintf(&b, " (%d with a question kept)", asking)
	}
	if freed > 0 {
		fmt.Fprintf(&b, ", %s freed", gbText(freed))
	}
	b.WriteString("\n")
	for _, r := range d.Runs {
		line := "  run " + shortId(r.RunId) + "  " + r.Goal
		if r.WasPausedBy != "" {
			line += "  (already paused by " + r.WasPausedBy + "; now kept paused for you)"
		}
		b.WriteString(line + "\n")
	}
	for _, a := range d.Agents {
		line := "  agent " + a.Name
		switch {
		case a.Asking:
			line += "  (question kept)"
		case a.Interrupted:
			line += "  (turn cancelled)"
		}
		if len(a.Background) > 0 {
			line += "  ended: " + strings.Join(a.Background, ", ")
		}
		b.WriteString(line + "\n")
	}
	switch {
	case d.HeldQueue:
		fmt.Fprintf(&b, "  job queue held: %s waiting\n", plural(d.QueuedJobs, "job"))
	case d.QueuedJobs > 0:
		fmt.Fprintf(&b, "  job queue was already held: %s waiting\n", plural(d.QueuedJobs, "job"))
	}

	if len(d.Trees) > 0 {
		b.WriteString("\nUncommitted files\n")
		for _, t := range d.Trees {
			branch := t.Branch
			if branch == "" {
				branch = "detached"
			}
			fmt.Fprintf(&b, "  %s  [%s]  %s  (%s)\n", t.Path, branch, plural(t.Changed, "file"), strings.Join(t.Owners, ", "))
		}
	}
	if len(d.Left) > 0 {
		b.WriteString("\nLeft running\n")
		for _, it := range d.Left {
			fmt.Fprintf(&b, "  %s %s  (%s)\n", it.Kind, it.Name, it.Reason)
		}
	}
	if len(d.Failed) > 0 {
		b.WriteString("\nFailed to stop\n")
		for _, it := range d.Failed {
			fmt.Fprintf(&b, "  %s %s: %s\n", it.Kind, it.Name, it.Reason)
		}
	}
	b.WriteString("\nBring it all back: wsh cleanslate resume\n")
	return b.String()
}

func gbText(n uint64) string {
	const mb = 1 << 20
	if n >= 1<<30 {
		return fmt.Sprintf("%.1f GB", float64(n)/(1<<30))
	}
	return fmt.Sprintf("%d MB", (n+mb/2)/mb)
}

func shortId(id string) string {
	if len(id) > 8 {
		return id[:8]
	}
	return id
}
