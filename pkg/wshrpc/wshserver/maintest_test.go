// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/memroots"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var testVaultDir string

// realSpawnAgentSync is the sync TestMain stubs out, for the test that runs it against a temp home.
var realSpawnAgentSync func() error

// TestMain points the wave data dir at a throwaway temp dir and initializes the wstore SQLite DB
// (running the embedded migrations) so the resolver/dispatch tests can exercise routing to the
// DB-backed resolvers against a real, empty store. Mirrors pkg/wstore/wstore_maintest_test.go.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "wshserver-test-*")
	if err != nil {
		panic(err)
	}
	wavebase.DataHome_VarCache = dir
	// the transcript, session and usage readers all resolve under the home dir: against the real one a run
	// globbed ~/.claude/projects for 11 lookups and opened 229 of the user's transcripts
	home := filepath.Join(dir, "home")
	if err := os.MkdirAll(home, 0o755); err != nil {
		panic(err)
	}
	for _, key := range []string{"HOME", "USERPROFILE"} {
		if err := os.Setenv(key, home); err != nil {
			panic(err)
		}
	}
	if err := wavebase.EnsureWaveDBDir(); err != nil {
		panic(err)
	}
	configDir := filepath.Join(dir, "config")
	testVaultDir = filepath.Join(dir, "vault")
	if err := os.MkdirAll(configDir, 0o755); err != nil {
		panic(err)
	}
	settings, err := json.Marshal(map[string]any{wconfig.ConfigKey_MemoryVaultPath: testVaultDir})
	if err != nil {
		panic(err)
	}
	if err := os.WriteFile(filepath.Join(configDir, "settings.json"), settings, 0o644); err != nil {
		panic(err)
	}
	wavebase.ConfigHome_VarCache = configDir
	// the config is read only when the watcher starts; without it VaultRoot falls back to ~/.waveterm/vault
	wconfig.GetWatcher().Start()
	if err := wstore.InitWStore(); err != nil {
		panic(err)
	}
	// seal evidence inline in tests: deterministic, and no seal goroutine outlives a test to touch the
	// shared package-level store. Tests that assert on the dispatch itself override sealAsync locally.
	sealAsync = func(fn func()) { fn() }
	// Continuity capture opens the real vault + calls a model; keep it out of the package's run tests.
	// The dedicated wiring test overrides this locally to observe the dispatch.
	captureAsync = func(fn func()) {}
	// a background tick can merge, run Setup and add worktrees in a fixture's temp repo while the test removes it
	// (a2c2ca6e). Tests that need the tick run it themselves or record the poke.
	scheduleDag = func(string) {}
	// tests spawn workers through a stub that makes no tab, so there is nothing to start, and a missing tab
	// must not read as a worker that exited
	jarvis.StartRunWorker = func(context.Context, string) error { return nil }
	// a start's harness sync writes every harness's skills and steering under the home; tests that check it count it
	// with useSpawnSync, or run the real one against a temp home
	realSpawnAgentSync = spawnAgentSync
	spawnAgentSync = func() error { return nil }
	orchestrate.SetWorkerGoneForTest(func(context.Context, *waveobj.Run) bool { return false })
	// the cap counts the workers earlier tests left live in the shared store and reads the machine's memory pressure,
	// so a full package run stalled later dags' dispatch while each test passed alone
	orchestrate.UncapWorkersForTest()
	// a backstop for a test that makes trees without a repo fixture: none may land in the real user cache dir
	defer orchestrate.UseWorktreeRootForTest(filepath.Join(dir, "arc-wt"))()
	// each git read gets a minute, as in pkg/jarvis, instead of the app's 10 s (gitinfo's gitTimeout: one deadline over
	// every git call of a GetChanges read). Under a merge Verify's load a git status in a three-commit temp repo ran
	// past those 10 s, and the read failed on the app's budget, not on git (TestGitChangesCommandBoundedByEnd, run
	// b1bd5733). A git that hangs still fails its read in a minute.
	defer gitinfo.UseTimeoutForTest(time.Minute)()
	code := m.Run()
	// a test that repoints the config home without restoring it hands every later test the real vault
	// (fixture efforts and tasks landed in ~/.waveterm/vault that way); TestVaultIsTheTestsOwn runs too early to see it
	if root := memroots.VaultRoot(); !strings.HasPrefix(filepath.Clean(root), filepath.Clean(testVaultDir)) {
		fmt.Fprintf(os.Stderr, "FAIL: after the tests the vault root is %q, outside the test vault %q\n", root, testVaultDir)
		code = 1
	}
	os.RemoveAll(dir)
	os.Exit(code)
}

// hangGrace is how long before the test binary's alarm a wait gives up, so its failure and the cleanups after it run
// before the alarm's panic.
const hangGrace = 30 * time.Second

// hangDeadline is when a test's wait for something the code under test must do gives up: shortly before the test
// binary's own alarm (-test.timeout), so only a hang fails the wait, in its own words. A wait bound by a guess at the
// machine's speed runs out on a loaded machine while the work it waits for is still on its way: under a merge Verify
// the package took 776 s beside three working lanes, and 1 s and 10 s clocks ran out (runs 42892a14, b1bd5733).
// Within a minute of the alarm a wait gets half the time left, so a test that runs after a hung one in the same binary
// is not failed at once. With no alarm (-test.timeout 0) the wait lasts as long as the work.
func hangDeadline(t *testing.T) time.Time {
	alarm, ok := t.Deadline()
	if !ok {
		return time.Now().Add(100 * 365 * 24 * time.Hour)
	}
	return alarm.Add(-min(hangGrace, time.Until(alarm)/2))
}

// every run the package creates captures a dossier into the vault; a test must never write the user's
func TestVaultIsTheTestsOwn(t *testing.T) {
	if !strings.HasPrefix(filepath.Clean(memroots.VaultRoot()), filepath.Clean(testVaultDir)) {
		t.Fatalf("vault root %q is outside the test vault %q", memroots.VaultRoot(), testVaultDir)
	}
}

// testRootOwner is the test whose own worktree root is installed.
var testRootOwner *testing.T

// useTestWorktreeRoot gives the test an engine worktree root of its own, once, so a second repo in the test resolves
// its trees beside the first's and none outlives the test.
func useTestWorktreeRoot(t *testing.T) {
	t.Helper()
	if testRootOwner == t {
		return
	}
	prev := testRootOwner
	testRootOwner = t
	// resolved: on a Mac the temp dir is under /var, a symlink git lists as /private/var, and the engine compares the
	// trees it makes to git's list by text
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	restore := orchestrate.UseWorktreeRootForTest(root)
	t.Cleanup(func() {
		restore()
		testRootOwner = prev
	})
}
