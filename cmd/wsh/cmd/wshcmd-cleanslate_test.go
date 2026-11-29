// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestCleanSlateReportListsWhatStoppedTreesLeftAndFailed(t *testing.T) {
	d := &wshrpc.CleanSlateData{
		StoppedTs: time.Date(2026, 11, 29, 22, 5, 0, 0, time.Local).UnixMilli(),
		Runs: []wshrpc.CleanSlateRun{
			{RunId: "0123456789abcdef", Goal: "Ship the card", HeldBytes: 1 << 30},
			{RunId: "fedcba98", Goal: "Night run", WasPausedBy: "auto"},
		},
		Agents: []wshrpc.CleanSlateAgent{
			{Name: "worker", Interrupted: true, FreedBytes: 512 << 20, Background: []string{"npm run watch"}},
			{Name: "asker", Asking: true},
		},
		HeldQueue:  true,
		QueuedJobs: 2,
		Trees:      []wshrpc.CleanSlateTree{{Path: "D:\\w\\arc", Branch: "main", Changed: 3, Owners: []string{"worker", "Ship the card"}}},
		Left:       []wshrpc.CleanSlateItem{{Kind: "service", Name: "vite", Reason: "services keep running"}},
		Failed:     []wshrpc.CleanSlateItem{{Kind: "agent", Name: "codex one", Reason: "runs codex, which cannot resume a conversation"}},
	}
	got := cleanSlateReport(d)
	for _, want := range []string{
		"Clean Slate since 11-29 22:05",
		"2 runs paused, 2 agents asleep (1 with a question kept), 1.5 GB freed",
		"run 01234567  Ship the card\n",
		"run fedcba98  Night run  (already paused by auto; now kept paused for you)",
		"agent worker  (turn cancelled)  ended: npm run watch",
		"agent asker  (question kept)",
		"job queue held: 2 jobs waiting",
		"Uncommitted files\n  D:\\w\\arc  [main]  3 files  (worker, Ship the card)",
		"Left running\n  service vite  (services keep running)",
		"Failed to stop\n  agent codex one: runs codex, which cannot resume a conversation",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("report lacks %q:\n%s", want, got)
		}
	}

	// nothing to say about trees, leftovers or failures: no empty sections
	quiet := cleanSlateReport(&wshrpc.CleanSlateData{StoppedTs: d.StoppedTs, Agents: []wshrpc.CleanSlateAgent{{Name: "a", FreedBytes: 3 << 20}}})
	for _, absent := range []string{"Uncommitted", "Left running", "Failed", "job queue"} {
		if strings.Contains(quiet, absent) {
			t.Errorf("quiet report has %q:\n%s", absent, quiet)
		}
	}
	if !strings.Contains(quiet, "0 runs paused, 1 agent asleep, 3 MB freed") || !strings.Contains(quiet, "wsh cleanslate resume") {
		t.Errorf("quiet report:\n%s", quiet)
	}
}

func TestCleanSlateResumeReportSaysWhatCameBackAndWhetherItIsOver(t *testing.T) {
	d := &wshrpc.CleanSlateResumeData{
		Runs:          []wshrpc.CleanSlateRun{{RunId: "0123456789", Goal: "Ship"}},
		Agents:        []wshrpc.CleanSlateAgent{{Name: "worker"}, {Name: "asker"}},
		ReleasedQueue: true,
		Skipped:       []wshrpc.CleanSlateItem{{Kind: "agent", Name: "idler", Reason: "it is awake already"}},
		Failed:        []wshrpc.CleanSlateItem{{Kind: "run", Name: "Bad", Reason: "its dag failed to resume"}},
		Kept:          true,
	}
	got := cleanSlateResumeReport(d)
	for _, want := range []string{
		"Resumed 1 run, woke 2 agents, released the job queue",
		"run 01234567  Ship",
		"agent asker",
		"Skipped\n  agent idler  (it is awake already)",
		"Could not resume\n  run Bad: its dag failed to resume",
		"run 'wsh cleanslate resume' again",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("resume report lacks %q:\n%s", want, got)
		}
	}
	if over := cleanSlateResumeReport(&wshrpc.CleanSlateResumeData{}); !strings.Contains(over, "The Clean Slate is over.") || strings.Contains(over, "Skipped") {
		t.Errorf("an empty resume:\n%s", over)
	}
}

func TestCleanSlateStopNeedsYesWithoutATerminal(t *testing.T) {
	if r := cleanSlateStopRefusal(true, false); r != "" {
		t.Errorf("a person at a terminal: refused %q", r)
	}
	if r := cleanSlateStopRefusal(false, true); r != "" {
		t.Errorf("--yes: refused %q", r)
	}
	if r := cleanSlateStopRefusal(false, false); !strings.Contains(r, "--yes") {
		t.Errorf("an agent's shell without --yes: %q, want a refusal naming --yes", r)
	}
}
