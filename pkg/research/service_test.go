// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// serviceUnder is a Service over a temp data dir, with the count of its reads.
func serviceUnder(t *testing.T) (svc *Service, dataDir string, reads *atomic.Int32) {
	t.Helper()
	dataDir = t.TempDir()
	svc, err := OpenService(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	reads = &atomic.Int32{}
	read := svc.read
	svc.read = func(ctx context.Context, root string) (*wshrpc.ResearchLedger, []string, error) {
		reads.Add(1)
		return read(ctx, root)
	}
	return svc, dataDir, reads
}

func serviceAsk(t *testing.T, svc *Service, root, since string) *wshrpc.ResearchLedger {
	t.Helper()
	ledger, err := svc.Ledger(context.Background(), root, since)
	if err != nil {
		t.Fatal(err)
	}
	return ledger
}

func setDevApp(t *testing.T, on bool) {
	t.Helper()
	prev := wavebase.DevApp_VarCache
	wavebase.DevApp_VarCache = on
	t.Cleanup(func() { wavebase.DevApp_VarCache = prev })
}

func TestServiceUnchanged(t *testing.T) {
	root, _, _ := ledgerFixture(t)
	svc, _, reads := serviceUnder(t)
	// without the entry errors an answer is held for good
	first := serviceAsk(t, svc, root, "")
	if first.Stamp == "" || first.Unchanged || len(first.Experiments) != 3 {
		t.Fatalf("first = %+v", first)
	}
	seen := reads.Load()
	again := serviceAsk(t, svc, root, first.Stamp)
	if !again.Unchanged || again.Stamp != first.Stamp || again.Root != root || again.File != first.File || again.Experiments != nil {
		t.Errorf("again = %+v", again)
	}
	other := serviceAsk(t, svc, root, "")
	if other.Unchanged || len(other.Experiments) != 3 || other.Stamp != first.Stamp {
		t.Errorf("a new viewer = %+v", other)
	}
	if reads.Load() != seen {
		t.Errorf("read %d more times", reads.Load()-seen)
	}
}

func TestServiceSeesChanges(t *testing.T) {
	root, _, _ := ledgerFixture(t)
	svc, _, _ := serviceUnder(t)
	stamp := serviceAsk(t, svc, root, "").Stamp
	next := func(what string) *wshrpc.ResearchLedger {
		t.Helper()
		ledger := serviceAsk(t, svc, root, stamp)
		if ledger.Unchanged {
			t.Fatalf("%s was not seen", what)
		}
		stamp = ledger.Stamp
		return ledger
	}

	ledgerWrite(t, root, "study/PREREG.md", ledgerRule+"\n**22. Result.** Not met at all.\n")
	if got := next("an edit to a pointed file").Experiments[0].Conclusion[0].Text; got != "**22. Result.** Not met at all." {
		t.Errorf("conclusion = %q", got)
	}
	ledgerWrite(t, root, "local/labels.json", "[]")
	if labels := next("a label file that appeared").Experiments[0].Labels; labels == nil || labels.Missing {
		t.Errorf("labels = %+v", labels)
	}
	ledgerWrite(t, root, "paper/absent.tex", "x")
	next("a paper that appeared")
}

func TestServiceMissingLedger(t *testing.T) {
	root := t.TempDir()
	svc, _, reads := serviceUnder(t)
	first := serviceAsk(t, svc, root, "")
	if !first.Missing || first.Stamp == "" {
		t.Fatalf("first = %+v", first)
	}
	seen := reads.Load()
	if !serviceAsk(t, svc, root, first.Stamp).Unchanged || reads.Load() != seen {
		t.Error("a missing ledger was read again")
	}
	ledgerWrite(t, root, ".arc/research.yaml", "experiments: []\n")
	if after := serviceAsk(t, svc, root, first.Stamp); after.Unchanged || after.Missing {
		t.Errorf("after = %+v", after)
	}
}

// A file that cannot be read as text is an error, and the ledger comes back with the file.
func TestServiceUnreadableLedger(t *testing.T) {
	root := t.TempDir()
	ledgerWrite(t, root, ".arc/research.yaml", "experiments: []\n")
	svc, _, _ := serviceUnder(t)
	stamp := serviceAsk(t, svc, root, "").Stamp
	ledgerWrite(t, root, ".arc/research.yaml", "\xff\xfe\x00bad")
	for range 2 {
		if _, err := svc.Ledger(context.Background(), root, stamp); err == nil {
			t.Fatal("no error")
		}
	}
	ledgerWrite(t, root, ".arc/research.yaml", "experiments: []\n")
	if after := serviceAsk(t, svc, root, stamp); after.Error != "" || after.Missing {
		t.Errorf("after = %+v", after)
	}
}

// An entry in error may be a git call that failed, which no file change follows.
func TestServiceAsksAgainAfterAnError(t *testing.T) {
	root := t.TempDir()
	ledgerWrite(t, root, ".arc/research.yaml", "experiments: []\n")
	svc, _, reads := serviceUnder(t)
	msg := "commit 4f1c2a9be cannot be read: timeout"
	svc.read = func(context.Context, string) (*wshrpc.ResearchLedger, []string, error) {
		reads.Add(1)
		e := wshrpc.ResearchExperiment{Id: "12.31", Errors: []string{}}
		if msg != "" {
			e.Errors = []string{msg}
		}
		return &wshrpc.ResearchLedger{Root: root, Experiments: []wshrpc.ResearchExperiment{e}},
			[]string{filepath.Join(root, ".arc", "research.yaml")}, nil
	}
	first := serviceAsk(t, svc, root, "")
	if !serviceAsk(t, svc, root, first.Stamp).Unchanged || reads.Load() != 1 {
		t.Fatalf("asked again at once: %d reads", reads.Load())
	}
	svc.retryAfter = 0
	if !serviceAsk(t, svc, root, first.Stamp).Unchanged || reads.Load() != 2 {
		t.Fatalf("the same answer: %d reads", reads.Load())
	}
	msg = ""
	fixed := serviceAsk(t, svc, root, first.Stamp)
	if fixed.Unchanged || len(fixed.Experiments[0].Errors) != 0 {
		t.Fatalf("fixed = %+v", fixed)
	}
	if !serviceAsk(t, svc, root, fixed.Stamp).Unchanged || reads.Load() != 3 {
		t.Errorf("a sound answer was read again: %d reads", reads.Load())
	}
}

func TestServiceRootsDoNotWaitForEachOther(t *testing.T) {
	slow, fast := t.TempDir(), t.TempDir()
	svc, _, _ := serviceUnder(t)
	read := svc.read
	entered, release := make(chan struct{}), make(chan struct{})
	svc.read = func(ctx context.Context, root string) (*wshrpc.ResearchLedger, []string, error) {
		if root == slow {
			close(entered)
			<-release
		}
		return read(ctx, root)
	}
	done := make(chan error, 1)
	go func() {
		_, err := svc.Ledger(context.Background(), slow, "")
		done <- err
	}()
	<-entered
	serviceAsk(t, svc, fast, "") // would hang behind the slow one
	close(release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestServiceStartRefuses(t *testing.T) {
	svc, _, _ := serviceUnder(t)
	entry := "experiments:\n  - id: \"1\"\n    title: T\n    questions: [{ ask: Q, result: pending }]\n"
	for _, tc := range []struct{ name, ledger, paper, want string }{
		{"no ledger", "", "p.md", "there is no ledger"},
		{"does not parse", "experiments: [\n", "p.md", "does not parse, fix it first: line 1: "},
		{"not listed", entry + "papers: [p.md]\n", "q.md", "not listed under `papers`"},
		{"missing paper", entry + "papers: [gone.md]\n", "gone.md", "the file is missing"},
		{"no entry fit", "experiments:\n  - id: \"1\"\npapers: [p.md]\n", "p.md", "no entry to check against"},
	} {
		root := t.TempDir()
		ledgerWrite(t, root, "p.md", "text\n")
		if tc.ledger != "" {
			ledgerWrite(t, root, ".arc/research.yaml", tc.ledger)
		}
		if err := svc.Start(context.Background(), root, tc.paper); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: err = %v, want %q", tc.name, err, tc.want)
		}
	}
}

// serviceChecked is a project with one paper, and a stub in the data dir.
func serviceChecked(t *testing.T, dataDir, stub string) string {
	t.Helper()
	root := t.TempDir()
	ledgerWrite(t, root, "p.md", "The set wins.\n")
	ledgerWrite(t, root, ".arc/research.yaml",
		"experiments:\n  - id: \"1\"\n    title: T\n    questions: [{ ask: Q, result: pending }]\npapers: [p.md]\n")
	ledgerWrite(t, dataDir, stubFile, stub)
	return root
}

const stubReported = `{"reply": "{\"reported\":[{\"quote\":\"The set wins.\",\"entry\":\"1\",\"breaks\":\"t1\",\"missing\":\"m\"}],\"fine\":[]}"}`

func TestServiceStubInADevApp(t *testing.T) {
	setDevApp(t, true)
	svc, dataDir, reads := serviceUnder(t)
	root := serviceChecked(t, dataDir, stubReported)
	before := serviceAsk(t, svc, root, "")
	if err := svc.Start(context.Background(), root, "p.md"); err != nil {
		t.Fatal(err)
	}
	waitCheck(svc.checks, root, "p.md")
	seen := reads.Load()
	done := serviceAsk(t, svc, root, before.Stamp)
	if done.Unchanged || done.Papers[0].Result == nil || len(done.Papers[0].Result.Sentences) != 1 {
		t.Fatalf("done = %+v", done.Papers)
	}
	sentence := done.Papers[0].Result.Sentences[0]
	if err := svc.Ignore(root, "p.md", sentence.Key, true); err != nil {
		t.Fatal(err)
	}
	ignored := serviceAsk(t, svc, root, done.Stamp)
	if ignored.Unchanged || !ignored.Papers[0].Result.Sentences[0].Ignored {
		t.Errorf("ignored = %+v", ignored.Papers)
	}
	if done.Papers[0].Result.Sentences[0].Ignored || reads.Load() != seen {
		t.Errorf("a check moving on read the ledger again, or changed an earlier answer: %d reads", reads.Load()-seen)
	}

	ledgerWrite(t, dataDir, stubFile, `{"error": "no model"}`)
	if err := svc.Start(context.Background(), root, "p.md"); err != nil {
		t.Fatal(err)
	}
	waitCheck(svc.checks, root, "p.md")
	if p := serviceAsk(t, svc, root, "").Papers[0]; p.LastEnd != checkEndFailed || p.LastError != "no model" || p.Result == nil {
		t.Errorf("failed = %+v", p)
	}
}

func TestServiceStubDelayEndsOnStop(t *testing.T) {
	setDevApp(t, true)
	svc, dataDir, _ := serviceUnder(t)
	root := serviceChecked(t, dataDir, `{"delayms": 600000}`)
	if err := svc.Start(context.Background(), root, "p.md"); err != nil {
		t.Fatal(err)
	}
	svc.checks.mu.Lock()
	flight := svc.checks.flights[checkKey(root, "p.md")]
	svc.checks.mu.Unlock()
	svc.Stop(root, "p.md")
	select {
	case <-flight.done:
	case <-time.After(time.Minute):
		t.Fatal("the stub did not end")
	}
	if p := serviceAsk(t, svc, root, "").Papers[0]; p.Running || p.LastEnd != checkEndStopped {
		t.Errorf("stopped = %+v", p)
	}
}

func TestServiceStubDoesNothingOutsideADevApp(t *testing.T) {
	setDevApp(t, false)
	dataDir := t.TempDir()
	ledgerWrite(t, dataDir, stubFile, `{"reply": "from the stub"}`)
	run := checkRunner(dataDir, func(context.Context, string, string) (string, error) { return "from the session", nil })
	if got, err := run(context.Background(), "", ""); err != nil || got != "from the session" {
		t.Errorf("got %q, %v", got, err)
	}
	wavebase.DevApp_VarCache = true
	if got, err := run(context.Background(), "", ""); err != nil || got != "from the stub" {
		t.Errorf("in a dev app got %q, %v", got, err)
	}
}

func TestServiceIgnoreNotWritten(t *testing.T) {
	setDevApp(t, true)
	svc, dataDir, _ := serviceUnder(t)
	root := serviceChecked(t, dataDir, stubReported)
	if err := svc.Start(context.Background(), root, "p.md"); err != nil {
		t.Fatal(err)
	}
	waitCheck(svc.checks, root, "p.md")
	done := serviceAsk(t, svc, root, "")
	// a folder where the temp file goes: the checks file cannot be written
	if err := os.Mkdir(filepath.Join(dataDir, checksFile+".tmp"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := svc.Ignore(root, "p.md", done.Papers[0].Result.Sentences[0].Key, true); err == nil {
		t.Fatal("no error")
	}
	after := serviceAsk(t, svc, root, done.Stamp)
	if after.Unchanged || after.Papers[0].Result.Sentences[0].Ignored {
		t.Errorf("after = %+v", after.Papers)
	}
}
