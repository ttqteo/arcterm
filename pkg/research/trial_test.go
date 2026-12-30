// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

// TestTrialCheck runs the real check, model and all, on each paper of a project's ledger and prints what it reports:
// the way checkModel and checkEffort were chosen. It is skipped unless ARC_RESEARCH_TRIAL names a project root.
// ARC_RESEARCH_TRIAL_MODEL and ARC_RESEARCH_TRIAL_EFFORT try another pair, ARC_RESEARCH_TRIAL_PAPER one paper alone.
func TestTrialCheck(t *testing.T) {
	root := os.Getenv("ARC_RESEARCH_TRIAL")
	if root == "" {
		t.Skip("set ARC_RESEARCH_TRIAL to a project root; this calls a model")
	}
	model, effort := checkModel, checkEffort
	if v := os.Getenv("ARC_RESEARCH_TRIAL_MODEL"); v != "" {
		model, effort = v, os.Getenv("ARC_RESEARCH_TRIAL_EFFORT")
	}
	checks, err := OpenChecks(filepath.Join(t.TempDir(), checksFile), func(ctx context.Context, cwd, prompt string) (string, error) {
		return claudeSession(ctx, model, effort, cwd, prompt)
	}, 0)
	if err != nil {
		t.Fatal(err)
	}
	ledger, _, err := NewReader().Read(context.Background(), root)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range ledger.Experiments {
		if entryInError(e) {
			t.Errorf("entry %s is in error: %v", e.Id, e.Errors)
		}
	}
	for _, p := range ledger.Papers {
		if only := os.Getenv("ARC_RESEARCH_TRIAL_PAPER"); only != "" && only != p.Path {
			continue
		}
		if err := checks.Start(ledger, p.Path); err != nil {
			t.Fatal(err)
		}
		waitCheck(checks, ledger.Root, p.Path)
		checks.Fill(ledger)
		var paper = p
		for _, now := range ledger.Papers {
			if now.Path == p.Path {
				paper = now
			}
		}
		if paper.Result == nil {
			t.Fatalf("%s: %s %s", paper.Path, paper.LastEnd, paper.LastError)
		}
		t.Logf("%s with %s %s: %d left out", paper.Path, model, effort, paper.Result.LeftOut)
		for _, s := range paper.Result.Sentences {
			if !s.Fine {
				t.Logf("  line %d, rests on %s, breaks %s (%s)\n    %s\n    against: %s\n    missing: %s",
					s.Line, s.RestsOn, s.Breaks, s.AgainstKind, s.Quote, s.Against, s.Missing)
			}
		}
	}
}
