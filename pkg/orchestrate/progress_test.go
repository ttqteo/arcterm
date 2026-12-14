// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// initRepoWithIgnore is a repo with a.txt and a .gitignore holding out/, both committed.
func initRepoWithIgnore(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	useTestWorktreeRoot(t)
	gitCmd(t, dir, "init", "-b", "main")
	gitCmd(t, dir, "config", "user.email", "t@test")
	gitCmd(t, dir, "config", "user.name", "t")
	writeFile(t, filepath.Join(dir, "a.txt"), "zero\n")
	writeFile(t, filepath.Join(dir, ".gitignore"), "out/\n")
	gitCmd(t, dir, "add", ".")
	gitCmd(t, dir, "commit", "-qm", "base")
	return dir
}

func TestFingerprintSeesCommitsEditsAndNewFiles(t *testing.T) {
	dir := initRepoWithIgnore(t)
	ctx := context.Background()
	fp := func() string {
		s, err := worktreeFingerprint(ctx, dir)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	base := fp()
	writeFile(t, filepath.Join(dir, "a.txt"), "one")
	edited := fp()
	if edited == base {
		t.Fatal("an edit is progress")
	}
	// already modified: status text alone would not change; a different length changes the size within the same second
	writeFile(t, filepath.Join(dir, "a.txt"), "one two")
	if fp() == edited {
		t.Fatal("a further edit to a modified file is progress")
	}
	before := fp()
	writeFile(t, filepath.Join(dir, "out", "log.txt"), "artifact")
	if fp() != before {
		t.Fatal("an ignored file is not progress")
	}
	writeFile(t, filepath.Join(dir, "new.txt"), "x")
	withNew := fp()
	if withNew == before {
		t.Fatal("a new untracked file is progress")
	}
	gitCmd(t, dir, "add", "-A")
	gitCmd(t, dir, "commit", "-qm", "c")
	if fp() == withNew {
		t.Fatal("a commit is progress")
	}
}

func TestFingerprintErrorsOutsideARepo(t *testing.T) {
	if _, err := worktreeFingerprint(context.Background(), filepath.Join(t.TempDir(), "gone")); err == nil {
		t.Fatal("an unreadable tree is an error, not a fingerprint")
	}
}

// A task in a project that is not a git repo has no lane tree (its child run's Branch stays empty), so the probe's git
// status there can only fail: the check must not run it, once a minute per task, under the dag lock.
func TestProgressCheckSkipsATaskWithNoTree(t *testing.T) {
	calls := 0
	prevFP, prevBlock := progressFingerprint, workerBlockFn
	progressFingerprint = func(context.Context, string) (string, error) {
		calls++
		return "", errors.New("not a git repository")
	}
	workerBlockFn = func(context.Context, *waveobj.Run) (string, bool) { return "", false }
	t.Cleanup(func() { progressFingerprint, workerBlockFn = prevFP, prevBlock })

	now := time.Now().UnixMilli()
	task := &waveobj.TaskNode{ID: "t-0", State: TaskState_Running}
	run := &waveobj.Run{ID: "r-1", ProjectPath: t.TempDir()}
	if reason, _, flagged := checkProgress(context.Background(), task, run, now); flagged || reason != "" {
		t.Fatalf("a task with no tree is never flagged, got %q", reason)
	}
	if calls != 0 || task.ProgressCheckTs != 0 {
		t.Fatalf("no lane tree means no probe, got %d calls and check ts %d", calls, task.ProgressCheckTs)
	}

	// the same run with a lane tree is probed, so the zero above is the guard's doing and not the stub's
	run.Branch = "wave/t-0"
	checkProgress(context.Background(), task, run, now)
	if calls != 1 {
		t.Fatalf("a task with a lane tree is probed once, got %d calls", calls)
	}
}

func TestSuspectReasonNamesWhatFired(t *testing.T) {
	got := suspectReason(22*60_000, "running go test ./pkg/x")
	want := "worktree unchanged 22m while active; now: running go test ./pkg/x"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
	if got := suspectReason(22*60_000, ""); got != "worktree unchanged 22m while active" {
		t.Fatalf("with no tool running, got %q", got)
	}
}

// stagnantClaudeTask is a running claude task whose tree has not changed for a minute past StagnationThreshold while
// its worker stays active, its transcript holding records: the state checkProgress flags. It returns the task, its run
// and the check's now.
func stagnantClaudeTask(t *testing.T, records ...string) (*waveobj.TaskNode, *waveobj.Run, int64) {
	t.Helper()
	root := t.TempDir()
	stubSessionsRoot(t, root)
	stubBackgroundWatch(t)
	project := t.TempDir()
	path := writeClaudeSession(t, root, project, liveSession, time.Now())
	if err := os.WriteFile(path, []byte(strings.Join(records, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	prevFP, prevBlock := progressFingerprint, workerBlockFn
	progressFingerprint = func(context.Context, string) (string, error) { return "unchanged", nil }
	workerBlockFn = func(context.Context, *waveobj.Run) (string, bool) { return "", false }
	t.Cleanup(func() { progressFingerprint, workerBlockFn = prevFP, prevBlock })

	now := time.Now().UnixMilli()
	task := &waveobj.TaskNode{ID: "t-6", State: TaskState_Running, ProgressHash: "unchanged",
		ProgressTs: now - (StagnationThreshold + time.Minute).Milliseconds(), LastActivity: now - time.Minute.Milliseconds()}
	run := &waveobj.Run{ID: "r-6", ProjectPath: project, Branch: "wave/t-6", SessionId: liveSession, Runtime: "claude"}
	return task, run, now
}

// claudeRecord is a transcript record of one tool call, at ts.
func claudeRecord(ts time.Time, id, name, input string) string {
	return `{"type":"assistant","timestamp":"` + ts.UTC().Format(time.RFC3339Nano) + `","message":{"content":[{"type":"tool_use","id":"` +
		id + `","name":"` + name + `","input":` + input + `}]}}`
}

// a 30-minute council wait run in the background, as run b742c35c's t-6 ran it
const (
	councilWaitUse    = `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_cw","name":"Bash","input":{"command":"wsh council wait 0f82910c --timeout 30m","description":"wait for the council","run_in_background":true}}]}}`
	councilWaitResult = `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_cw","content":"Command running in background with ID: bgcw"}]},"toolUseResult":{"backgroundTaskId":"bgcw"}}`
	councilWaitDone   = `{"type":"queue-operation","operation":"enqueue","content":"<task-notification>\n<task-id>bgcw</task-id>\n<tool-use-id>toolu_cw</tool-use-id>\n<status>completed</status>\n</task-notification>"}`
)

// Run b742c35c's t-6 (2026-10-23): its worker waited on a 30-minute `wsh council wait` in the background, polling it now
// and then, so it read active with an unchanged tree and the lead was woken with "may be stuck". The wait is the work.
func TestProgressCheckLeavesAWorkerWaitingOnItsBackgroundShell(t *testing.T) {
	task, run, now := stagnantClaudeTask(t, councilWaitUse, councilWaitResult)
	if reason, _, flagged := checkProgress(context.Background(), task, run, now); flagged {
		t.Fatalf("a worker waiting on its background shell is not stuck, got %q", reason)
	}
	if task.ProgressTs != now || task.SuspectTs != 0 {
		t.Fatalf("the wait restarts the unchanged-tree clock, got progress ts %d (now %d), suspect ts %d", task.ProgressTs, now, task.SuspectTs)
	}
}

// Run b742c35c's t-2 (2026-10-22): its worker wrote the benchmark harness into the app's data dir, by design outside the
// repo, so its tree never changed while it worked and the lead was woken with "may be stuck".
func TestProgressCheckCountsAFileWrittenOutsideTheTree(t *testing.T) {
	written := time.Now().Add(-5 * time.Minute)
	task, run, now := stagnantClaudeTask(t,
		claudeRecord(written, "toolu_w", "Write", `{"file_path":"C:/Users/me/AppData/Local/dev.arc.app/data/council-bench/work/run.sh","content":"#!/bin/sh"}`))
	if reason, _, flagged := checkProgress(context.Background(), task, run, now); flagged {
		t.Fatalf("a worker writing its outputs outside the tree is not stuck, got %q", reason)
	}
	if task.ProgressTs != now {
		t.Fatalf("the write restarts the unchanged-tree clock, got %d (now %d)", task.ProgressTs, now)
	}
}

// what the two cases above do not cover is still flagged: no shell running, no write since the tree last changed
func TestProgressCheckStillFlagsAWorkerThatNeitherWaitsNorWrites(t *testing.T) {
	for _, tc := range []struct {
		name    string
		records func(sinceMs int64) []string
	}{
		{"its background shell finished", func(int64) []string { return []string{councilWaitUse, councilWaitResult, councilWaitDone} }},
		{"it wrote only before the tree last changed", func(since int64) []string {
			return []string{claudeRecord(time.UnixMilli(since-time.Minute.Milliseconds()), "toolu_w", "Write", `{"file_path":"C:/out/a.txt","content":"x"}`)}
		}},
		{"it only reads and runs commands", func(since int64) []string {
			later := time.UnixMilli(since + time.Minute.Milliseconds())
			return []string{claudeRecord(later, "toolu_r", "Read", `{"file_path":"C:/out/a.txt"}`), claudeRecord(later, "toolu_b", "Bash", `{"command":"go test ./pkg/x"}`)}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			since := time.Now().UnixMilli() - (StagnationThreshold + time.Minute).Milliseconds()
			task, run, now := stagnantClaudeTask(t, tc.records(since)...)
			task.ProgressTs = since
			reason, _, flagged := checkProgress(context.Background(), task, run, now)
			if !flagged || !strings.HasPrefix(reason, "worktree unchanged 21m while active") {
				t.Fatalf("want the stagnation flag, got flagged=%v reason=%q", flagged, reason)
			}
		})
	}
}
