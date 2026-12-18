// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitexec

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeRun stands in for git: it counts the runs of each command line and, while gate is open (non-nil and not yet
// closed), holds every run until the test closes it.
type fakeRun struct {
	mu      sync.Mutex
	runs    map[string]int
	started chan string
	gate    chan struct{}
	reply   func(args []string) (string, error)
}

func newFake(t *testing.T) *fakeRun {
	f := &fakeRun{runs: map[string]int{}, started: make(chan string, 64)}
	f.reply = func(args []string) (string, error) { return "out:" + strings.Join(args, " "), nil }
	prevRun, prevNow := runFn, nowFn
	runFn = func(ctx context.Context, args []string) (string, error) {
		key := strings.Join(args, " ")
		f.mu.Lock()
		f.runs[key]++
		gate := f.gate
		f.mu.Unlock()
		f.started <- key
		if gate != nil {
			select {
			case <-gate:
			case <-ctx.Done():
				return "", ctx.Err()
			}
		}
		return f.reply(args)
	}
	reset()
	t.Cleanup(func() {
		runFn, nowFn = prevRun, prevNow
		reset()
	})
	return f
}

func (f *fakeRun) count(args ...string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.runs[strings.Join(args, " ")]
}

func (f *fakeRun) hold() {
	f.mu.Lock()
	f.gate = make(chan struct{})
	f.mu.Unlock()
}

func (f *fakeRun) letGo() {
	f.mu.Lock()
	close(f.gate)
	f.gate = nil
	f.mu.Unlock()
}

// waitJoined waits until n callers have joined a run that was already going.
func waitJoined(t *testing.T, n int64) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for joined.Load() < n {
		if time.Now().After(deadline) {
			t.Fatalf("only %d callers joined, want %d", joined.Load(), n)
		}
		time.Sleep(time.Millisecond)
	}
}

func waitStarted(t *testing.T, f *fakeRun) string {
	t.Helper()
	select {
	case k := <-f.started:
		return k
	case <-time.After(5 * time.Second):
		t.Fatal("no run started")
		return ""
	}
}

var revParse = []string{"-c", "core.quotePath=false", "-C", "/repo", "rev-parse", "--show-toplevel"}
var status = []string{"-c", "core.quotePath=false", "-C", "/repo", "status", "--porcelain", "-z"}

func TestClassify(t *testing.T) {
	cases := []struct {
		args []string
		want kind
	}{
		{revParse, kindReusable},
		{status, kindShared},
		{[]string{"--no-optional-locks", "status", "--porcelain"}, kindShared},
		{[]string{"-C", "/r", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"}, kindReusable},
		{[]string{"-C", "/r", "symbolic-ref", "HEAD", "refs/heads/x"}, kindWrite},
		{[]string{"-C", "/r", "symbolic-ref", "--delete", "refs/remotes/origin/HEAD"}, kindWrite},
		{[]string{"-C", "/r", "merge-base", "main", "HEAD"}, kindReusable},
		{[]string{"-C", "/r", "rev-list", "--left-right", "--count", "@{u}...HEAD"}, kindReusable},
		{[]string{"--literal-pathspecs", "-c", "k=v", "-C", "/r", "diff", "--name-only"}, kindShared},
		{[]string{"--git-dir", "/r/.git", "log", "-1"}, kindShared},
		{[]string{"--git-dir=/r/.git", "ls-files", "-z"}, kindShared},
		{[]string{"-C", "/r", "worktree", "list", "--porcelain"}, kindShared},
		{[]string{"-C", "/r", "worktree", "add", "../wt", "-b", "x"}, kindWrite},
		{[]string{"-C", "/r", "remote", "get-url", "origin"}, kindShared},
		{[]string{"-C", "/r", "remote", "add", "o", "u"}, kindWrite},
		{[]string{"-C", "/r", "config", "--get", "user.name"}, kindShared},
		{[]string{"-C", "/r", "config", "user.name", "x"}, kindWrite},
		{[]string{"-C", "/r", "write-tree"}, kindNeutral},
		{[]string{"-C", "/r", "commit-tree", "abc", "-p", "def", "-m", "edits"}, kindNeutral},
		{[]string{"-C", "/r", "commit", "-m", "x"}, kindWrite},
		{[]string{"-C", "/r", "add", "--", "a.txt"}, kindWrite},
		{[]string{"-C", "/r", "fetch"}, kindWrite},
		{[]string{"-C", "/r"}, kindWrite},
		{nil, kindWrite},
	}
	for _, c := range cases {
		if got := classify(c.args); got != c.want {
			t.Errorf("classify(%q) = %v, want %v", c.args, got, c.want)
		}
	}
}

func TestConcurrentIdenticalReadsShareOneRun(t *testing.T) {
	f := newFake(t)
	f.hold()
	results := make(chan string, 3)
	for i := 0; i < 3; i++ {
		go func() {
			out, err := Output(context.Background(), status...)
			if err != nil {
				results <- "err: " + err.Error()
				return
			}
			results <- out
		}()
	}
	waitStarted(t, f)
	waitJoined(t, 2)
	f.letGo()
	for i := 0; i < 3; i++ {
		if got := <-results; got != "out:"+strings.Join(status, " ") {
			t.Fatalf("caller %d got %q", i, got)
		}
	}
	if n := f.count(status...); n != 1 {
		t.Fatalf("three identical reads at once ran git %d times, want 1", n)
	}
}

func TestDifferentReadsRunApart(t *testing.T) {
	f := newFake(t)
	other := append(append([]string{}, status[:len(status)-1]...), "--untracked-files=all")
	if _, err := Output(context.Background(), status...); err != nil {
		t.Fatal(err)
	}
	if _, err := Output(context.Background(), other...); err != nil {
		t.Fatal(err)
	}
	if f.count(status...) != 1 || f.count(other...) != 1 {
		t.Fatalf("runs: %v", f.runs)
	}
}

// display is a context marked for reuse, as a read that only shows its answer marks its own.
var display = AllowReuse(context.Background())

func TestRefReadReusedWithinWindow(t *testing.T) {
	f := newFake(t)
	now := time.Unix(1000, 0)
	nowFn = func() time.Time { return now }
	SetReuseWindow(3 * time.Second)
	for i := 0; i < 3; i++ {
		if _, err := Output(display, revParse...); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.count(revParse...); n != 1 {
		t.Fatalf("a ref read asked 3 times within the window ran %d times, want 1", n)
	}
	now = now.Add(3 * time.Second)
	if _, err := Output(display, revParse...); err != nil {
		t.Fatal(err)
	}
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("a ref read asked once the window was over ran %d times in all, want 2", n)
	}
}

func TestUnmarkedReadNeverReused(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	// a marked read leaves its answer kept; a read that decides something must not take it
	if _, err := Output(display, revParse...); err != nil {
		t.Fatal(err)
	}
	if _, err := Output(context.Background(), revParse...); err != nil {
		t.Fatal(err)
	}
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("an unmarked ref read took a kept answer: %d runs, want 2", n)
	}
	// and what it read is kept for the marked reads after it
	if _, err := Output(display, revParse...); err != nil {
		t.Fatal(err)
	}
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("a marked read after an unmarked one ran again: %d runs, want 2", n)
	}
}

func TestWorkingTreeReadNeverReused(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	for i := 0; i < 2; i++ {
		if _, err := Output(display, status...); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.count(status...); n != 2 {
		t.Fatalf("status asked twice in turn ran %d times, want 2: the working tree can change between", n)
	}
}

func TestNoReuseWithoutAWindow(t *testing.T) {
	f := newFake(t)
	for i := 0; i < 2; i++ {
		if _, err := Output(display, revParse...); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("with no window a ref read asked twice ran %d times, want 2", n)
	}
}

func TestWriteEndsReuse(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	read := func() {
		t.Helper()
		if _, err := Output(display, revParse...); err != nil {
			t.Fatal(err)
		}
	}
	read()
	if _, err := Output(context.Background(), "-C", "/repo", "commit", "-m", "x"); err != nil {
		t.Fatal(err)
	}
	read()
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("a ref read after a commit through Output ran %d times in all, want 2", n)
	}
	// a write run through Command and reported with Ran ends reuse too
	Ran([]string{"-C", "/repo", "checkout", "main"})
	read()
	if n := f.count(revParse...); n != 3 {
		t.Fatalf("a ref read after a reported checkout ran %d times in all, want 3", n)
	}
	// an object write leaves it be
	Ran([]string{"-C", "/repo", "write-tree"})
	if _, err := Output(context.Background(), "-C", "/repo", "commit-tree", "abc", "-m", "edits"); err != nil {
		t.Fatal(err)
	}
	read()
	if n := f.count(revParse...); n != 3 {
		t.Fatalf("a ref read after object writes only ran %d times in all, want 3 (reused)", n)
	}
}

func TestReadAfterWriteDoesNotJoinAnOlderRun(t *testing.T) {
	f := newFake(t)
	f.hold()
	first := make(chan error, 1)
	go func() {
		_, err := Output(context.Background(), status...)
		first <- err
	}()
	waitStarted(t, f)
	Ran([]string{"-C", "/repo", "commit", "-m", "x"})
	second := make(chan error, 1)
	go func() {
		_, err := Output(context.Background(), status...)
		second <- err
	}()
	waitStarted(t, f)
	f.letGo()
	if err := <-first; err != nil {
		t.Fatal(err)
	}
	if err := <-second; err != nil {
		t.Fatal(err)
	}
	if n := f.count(status...); n != 2 {
		t.Fatalf("a read asked after a commit joined the run that began before it: %d runs, want 2", n)
	}
}

func TestCallerThatGivesUpReturnsItsContextError(t *testing.T) {
	f := newFake(t)
	f.hold()
	leader := make(chan string, 1)
	go func() {
		out, _ := Output(context.Background(), status...)
		leader <- out
	}()
	waitStarted(t, f)
	ctx, cancel := context.WithCancel(context.Background())
	follower := make(chan error, 1)
	go func() {
		_, err := Output(ctx, status...)
		follower <- err
	}()
	waitJoined(t, 1)
	cancel()
	select {
	case err := <-follower:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("the caller that gave up got %v, want context.Canceled", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the caller that gave up still waits on the shared run")
	}
	f.letGo()
	if got := <-leader; got != "out:"+strings.Join(status, " ") {
		t.Fatalf("the caller still waiting got %q", got)
	}
}

func TestSharedRunOutlivesTheCallerThatStartedIt(t *testing.T) {
	f := newFake(t)
	f.hold()
	ctx, cancel := context.WithCancel(context.Background())
	leader := make(chan error, 1)
	go func() {
		_, err := Output(ctx, status...)
		leader <- err
	}()
	waitStarted(t, f)
	follower := make(chan string, 1)
	go func() {
		out, _ := Output(context.Background(), status...)
		follower <- out
	}()
	waitJoined(t, 1)
	cancel()
	if err := <-leader; !errors.Is(err, context.Canceled) {
		t.Fatalf("the caller that started the run and gave up got %v", err)
	}
	f.letGo()
	if got := <-follower; got != "out:"+strings.Join(status, " ") {
		t.Fatalf("the caller that joined got %q after the starter gave up", got)
	}
}

func TestDoneContextRunsNothing(t *testing.T) {
	f := newFake(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Output(ctx, status...); !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v, want context.Canceled", err)
	}
	if n := f.count(status...); n != 0 {
		t.Fatalf("a call with a done context ran git %d times", n)
	}
}

func TestFailureThatIsNotGitsAnswerIsNotReused(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	f.reply = func([]string) (string, error) { return "", context.DeadlineExceeded }
	for i := 0; i < 2; i++ {
		_, _ = Output(display, revParse...)
	}
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("a timed-out ref read was reused: %d runs, want 2", n)
	}
}

func TestGitsOwnNonZeroAnswerIsReused(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	exitErr := helperExitError(t)
	f.reply = func([]string) (string, error) { return "", exitErr }
	upstream := []string{"-C", "/repo", "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"}
	for i := 0; i < 2; i++ {
		if _, err := Output(display, upstream...); !errors.Is(err, exitErr) {
			t.Fatalf("call %d got %v, want git's exit status", i, err)
		}
	}
	if n := f.count(upstream...); n != 1 {
		t.Fatalf("a branch with no upstream asked twice ran git %d times, want 1", n)
	}
}

// A git killed at its run's deadline exits 1 on Windows. On 2026-12-18 a log read killed so reached the Diff surface as
// "exit status 1": the caller that joined the run still had time, so nothing above gitexec could tell it was a kill.
func TestReadKilledAtTheDeadlineIsNotAnExitStatus(t *testing.T) {
	f := newFake(t)
	SetReuseWindow(time.Minute)
	exitErr := helperExitError(t)
	runFn = func(ctx context.Context, args []string) (string, error) {
		f.mu.Lock()
		f.runs[strings.Join(args, " ")]++
		f.mu.Unlock()
		f.started <- strings.Join(args, " ")
		<-ctx.Done()
		return "", exitErr // what Windows gives a git killed at the deadline
	}
	short, cancel := context.WithTimeout(display, 500*time.Millisecond)
	defer cancel()
	go func() { _, _ = Output(short, revParse...) }()
	waitStarted(t, f)
	joiner := make(chan error, 1)
	go func() {
		_, err := Output(display, revParse...) // joins with no deadline of its own
		joiner <- err
	}()
	waitJoined(t, 1)
	err := <-joiner
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		t.Fatalf("a read killed at the deadline came back as git's exit status %d", ee.ExitCode())
	}
	if !errors.Is(err, context.DeadlineExceeded) || !strings.Contains(err.Error(), "did not answer in time") {
		t.Fatalf("got %v, want it to say git did not answer in time", err)
	}
	again, cancelAgain := context.WithTimeout(display, 50*time.Millisecond)
	defer cancelAgain()
	_, _ = Output(again, revParse...)
	if n := f.count(revParse...); n != 2 {
		t.Fatalf("a killed ref read was reused: %d runs, want 2", n)
	}
}

// helperExitError is a real *exec.ExitError: this test binary run again as a child that exits 1.
func helperExitError(t *testing.T) error {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=^TestHelperExit$")
	cmd.Env = append(os.Environ(), "GITEXEC_HELPER_EXIT=1")
	err := cmd.Run()
	var ee *exec.ExitError
	if !errors.As(err, &ee) {
		t.Fatalf("helper process: %v, want an exit status", err)
	}
	return ee
}

func TestHelperExit(t *testing.T) {
	if os.Getenv("GITEXEC_HELPER_EXIT") == "1" {
		os.Exit(1)
	}
}

func TestDirectGit(t *testing.T) {
	root := filepath.Join(string(filepath.Separator)+"Program Files", "Git")
	launcher := filepath.Join(root, "cmd", "git.exe")
	mingw := filepath.Join(root, "mingw64", "bin", "git.exe")
	arm := filepath.Join(root, "clangarm64", "bin", "git.exe")
	has := func(paths ...string) func(string) bool {
		return func(p string) bool {
			for _, q := range paths {
				if p == q {
					return true
				}
			}
			return false
		}
	}
	cases := []struct {
		name, found string
		exists      func(string) bool
		want        string
	}{
		{"the launcher maps to the real git beside it", launcher, has(mingw), mingw},
		{"an ARM64 install maps to clangarm64", launcher, has(arm), arm},
		{"a launcher with no real git beside it stays", launcher, has(), launcher},
		{"the real git found first stays", mingw, has(mingw), mingw},
		{"a git of another install stays", filepath.Join(string(filepath.Separator)+"scoop", "shims", "git.exe"), has(mingw), filepath.Join(string(filepath.Separator)+"scoop", "shims", "git.exe")},
		{"the folder name is matched in any case", filepath.Join(root, "Cmd", "git.exe"), has(mingw), mingw},
	}
	for _, c := range cases {
		if got := directGit(c.found, c.exists); got != c.want {
			t.Errorf("%s: directGit(%q) = %q, want %q", c.name, c.found, got, c.want)
		}
	}
}

// Path follows PATH: a test (or a git installed while wavesrv runs) puts another git first, and Path names it.
func TestPathFollowsPATH(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Path names the real git.exe on Windows only")
	}
	touch := func(p string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	plain := filepath.Join(t.TempDir(), "git.exe")
	touch(plain)
	t.Setenv("PATH", filepath.Dir(plain))
	if got := Path(); got != plain {
		t.Fatalf("Path() = %q, want the git first on PATH %q", got, plain)
	}
	root := filepath.Join(t.TempDir(), "Git")
	touch(filepath.Join(root, "cmd", "git.exe"))
	real := filepath.Join(root, "mingw64", "bin", "git.exe")
	touch(real)
	t.Setenv("PATH", filepath.Join(root, "cmd"))
	if got := Path(); got != real {
		t.Fatalf("after PATH changed to a launcher, Path() = %q, want %q", got, real)
	}
}

func (k kind) String() string {
	switch k {
	case kindWrite:
		return "write"
	case kindNeutral:
		return "neutral"
	case kindShared:
		return "shared"
	case kindReusable:
		return "reusable"
	}
	return fmt.Sprintf("kind(%d)", int(k))
}

func TestOutputCappedStopsAtTheCap(t *testing.T) {
	full, err := Command(context.Background(), "--version").Output()
	if err != nil {
		t.Fatalf("git --version: %v", err)
	}
	out, cut, err := OutputCapped(context.Background(), 5, "--version")
	if err != nil || !cut || out != string(full[:5]) {
		t.Fatalf("OutputCapped(5) = (%q, %v, %v), want (%q, true, nil)", out, cut, err, full[:5])
	}
	out, cut, err = OutputCapped(context.Background(), len(full), "--version")
	if err != nil || cut || out != string(full) {
		t.Fatalf("OutputCapped(len) = (%q, %v, %v), want the whole output, not cut", out, cut, err)
	}
}

func TestOutputCappedCarriesGitsStderr(t *testing.T) {
	_, cut, err := OutputCapped(context.Background(), 1<<20, "-C", t.TempDir(), "rev-parse", "HEAD")
	var ee *exec.ExitError
	if cut || !errors.As(err, &ee) || !strings.Contains(string(ee.Stderr), "not a git repository") {
		t.Fatalf("want git's exit error with its stderr, got cut=%v err=%v", cut, err)
	}
}
