// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

const sessionTestWindow = 120 * time.Millisecond

// sessionTestPasses replaces the code-only pass with one that records the projects it ran for, and
// shortens the window.
type sessionTestPasses struct {
	mu   sync.Mutex
	runs []string
	ch   chan string
}

func sessionTestSetup(t *testing.T) *sessionTestPasses {
	t.Helper()
	p := &sessionTestPasses{ch: make(chan string, 64)}
	sessionMu.Lock()
	oldQuick, oldWindow := quickFn, sessionWindow
	quickFn = func(project string) error {
		p.mu.Lock()
		p.runs = append(p.runs, project)
		p.mu.Unlock()
		p.ch <- project
		return nil
	}
	sessionWindow = sessionTestWindow
	sessionMu.Unlock()
	t.Cleanup(func() {
		// let a pass still in its window end before the next test shortens or restores the seams
		time.Sleep(2 * sessionTestWindow)
		sessionMu.Lock()
		quickFn, sessionWindow = oldQuick, oldWindow
		sessionMu.Unlock()
	})
	return p
}

func (p *sessionTestPasses) count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.runs)
}

// wait is the next pass's project, or "" when none comes in time.
func (p *sessionTestPasses) wait(d time.Duration) string {
	select {
	case project := <-p.ch:
		return project
	case <-time.After(d):
		return ""
	}
}

func TestNoteSessionStartMapsASubdirAndAWorktreeToTheParentProject(t *testing.T) {
	env := checkTestSetup(t)
	repo := initRepo(t)
	env.mu.Lock()
	env.registry["p"] = repo
	env.mu.Unlock()
	sub := filepath.Join(repo, "pkg", "deep")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	worktree := filepath.Join(t.TempDir(), "wt")
	if _, err := runGit(repo, "worktree", "add", "-q", worktree, "-b", "wt"); err != nil {
		t.Fatal(err)
	}
	worktreeSub := filepath.Join(worktree, "inner")
	if err := os.MkdirAll(worktreeSub, 0o755); err != nil {
		t.Fatal(err)
	}
	unregistered := initRepo(t)

	for name, c := range map[string]struct{ cwd, want string }{
		"the project itself":         {repo, "p"},
		"a subdir":                   {sub, "p"},
		"a worktree":                 {worktree, "p"},
		"a subdir of a worktree":     {worktreeSub, "p"},
		"a repo nobody registered":   {unregistered, ""},
		"a folder that isn't a repo": {t.TempDir(), ""},
		"a folder that is gone":      {filepath.Join(t.TempDir(), "missing"), ""},
	} {
		if got := sessionProject(c.cwd); got != c.want {
			t.Errorf("%s: project %q, want %q", name, got, c.want)
		}
	}
}

func TestSessionMatchPicksTheLongestParentAtASeparator(t *testing.T) {
	registry := map[string]string{
		"outer": filepath.FromSlash("/work/outer"),
		"inner": filepath.FromSlash("/work/outer/inner"),
		"proj":  filepath.FromSlash("/work/Proj"),
	}
	for cwd, want := range map[string]string{
		"/work/outer":                "outer",
		"/work/outer/src":            "outer",
		"/work/outer/inner":          "inner",
		"/work/outer/inner/src/deep": "inner",
		"/WORK/PROJ/sub":             "proj", // case-insensitive, as discovery is
		"/work/Project2":             "",     // a prefix that stops mid-name isn't a parent
		"/work/outer-other":          "",
		"/elsewhere":                 "",
		"/work/outer/inner/../src":   "outer",
		"/work/outer/inner/":         "inner",
	} {
		if got := sessionMatch(registry, filepath.FromSlash(cwd)); got != want {
			t.Errorf("sessionMatch(%q) = %q, want %q", cwd, got, want)
		}
	}
}

func TestNoteSessionStartRunsOnePassForStartsInsideTheWindow(t *testing.T) {
	env := checkTestSetup(t)
	passes := sessionTestSetup(t)
	repo, other := initRepo(t), initRepo(t)
	sub := filepath.Join(repo, "sub")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	env.mu.Lock()
	env.registry["p"], env.registry["q"] = repo, other
	env.mu.Unlock()

	NoteSessionStart(repo)
	NoteSessionStart(sub)
	NoteSessionStart(repo)
	NoteSessionStart(other)

	got := map[string]int{}
	for i := 0; i < 2; i++ {
		project := passes.wait(5 * time.Second)
		if project == "" {
			t.Fatalf("pass %d never ran: %v", i, got)
		}
		got[project]++
	}
	// room for a second pass of p that the window should have kept out
	time.Sleep(3 * sessionTestWindow)
	if passes.count() != 2 || got["p"] != 1 || got["q"] != 1 {
		t.Fatalf("passes %v, want one for p and one for q out of four starts", passes.runs)
	}

	// once the window is over the next start runs a pass of its own
	NoteSessionStart(sub)
	if project := passes.wait(5 * time.Second); project != "p" {
		t.Fatalf("a start after the window ran a pass for %q, want p", project)
	}
}

func TestNoteSessionStartIgnoresAnUnregisteredCwd(t *testing.T) {
	checkTestSetup(t)
	passes := sessionTestSetup(t)
	NoteSessionStart(initRepo(t))
	NoteSessionStart("")
	if project := passes.wait(4 * sessionTestWindow); project != "" {
		t.Fatalf("a start in an unregistered folder ran a pass for %q", project)
	}
}

func TestNoteSessionStartReturnsAtOnce(t *testing.T) {
	env := checkTestSetup(t)
	passes := sessionTestSetup(t)
	repo := initRepo(t)
	env.mu.Lock()
	env.registry["p"] = repo
	env.mu.Unlock()
	// the mapping reads the registry: held here, so a NoteSessionStart that did it on its caller's
	// goroutine would not return
	release := make(chan struct{})
	slow := registryFn
	registryFn = func() map[string]string {
		<-release
		return slow()
	}
	t.Cleanup(func() { registryFn = slow })

	returned := make(chan struct{})
	go func() {
		NoteSessionStart(repo)
		close(returned)
	}()
	select {
	case <-returned:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("NoteSessionStart waited on the mapping")
	}
	close(release)
	if project := passes.wait(5 * time.Second); project != "p" {
		t.Fatalf("the pass ran for %q, want p", project)
	}
}
