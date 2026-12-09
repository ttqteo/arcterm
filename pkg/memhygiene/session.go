// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
)

// sessionWindow is how long after the first session start in a project its code-only pass waits, so five agents
// opened together give one pass. A test shortens it.
var sessionWindow = 3 * time.Second

// quickFn is the pass a session start runs; a test replaces it.
var quickFn = QuickCheck

var (
	sessionMu      sync.Mutex
	sessionPending = map[string]bool{} // project -> a pass is waiting out its window
)

// NoteSessionStart tells memhygiene an agent session started in cwd. A cwd inside a registered project (a
// subdirectory, or a worktree of its repo) schedules that project's code-only pass (QuickCheck) once per window.
// It returns at once: the mapping, which can run git, and the timer are the goroutine's.
func NoteSessionStart(cwd string) {
	if cwd == "" {
		return
	}
	go func() {
		defer func() { panichandler.PanicHandler("memhygiene.session-start", recover()) }()
		if project := sessionProject(cwd); project != "" {
			sessionSchedule(project)
		}
	}()
}

// sessionSchedule runs project's pass after the window, unless one is already waiting.
func sessionSchedule(project string) {
	sessionMu.Lock()
	defer sessionMu.Unlock()
	if sessionPending[project] {
		return
	}
	sessionPending[project] = true
	// both seams are read under the lock, which is also what a test holds to swap them
	pass := quickFn
	time.AfterFunc(sessionWindow, func() {
		defer func() { panichandler.PanicHandler("memhygiene.session-pass", recover()) }()
		// cleared first: a start while the pass runs may have changed what it should see, and schedules the next
		sessionMu.Lock()
		delete(sessionPending, project)
		sessionMu.Unlock()
		if err := pass(project); err != nil {
			log.Printf("memhygiene: code-only pass on %s at a session start: %v\n", project, err)
		}
	})
}

// sessionProject maps a session's cwd to the registered project it belongs to: the registry path that is cwd or
// its longest parent, or failing that the registry path that is the parent of the repo's git common dir (a
// worktree's main checkout). "" when neither is a registered project.
func sessionProject(cwd string) string {
	registry := registryFn()
	if project := sessionMatch(registry, cwd); project != "" {
		return project
	}
	common, err := runGit(cwd, "rev-parse", "--git-common-dir")
	if err != nil || common == "" {
		return ""
	}
	common = filepath.FromSlash(common)
	if !filepath.IsAbs(common) {
		common = filepath.Join(cwd, common)
	}
	return sessionMatch(registry, filepath.Dir(filepath.Clean(common)))
}

// sessionMatch is the project whose path equals dir or is its longest parent, matching at a separator and
// ignoring case and a trailing separator, as discovery compares paths.
func sessionMatch(registry map[string]string, dir string) string {
	dir = sessionNorm(dir)
	best, bestLen := "", -1
	for project, path := range registry {
		p := sessionNorm(path)
		if p == "" || (dir != p && !strings.HasPrefix(dir, strings.TrimSuffix(p, "/")+"/")) {
			continue
		}
		if len(p) > bestLen || (len(p) == bestLen && project < best) {
			best, bestLen = project, len(p)
		}
	}
	return best
}

func sessionNorm(path string) string {
	if path == "" {
		return ""
	}
	return strings.ToLower(filepath.ToSlash(filepath.Clean(path)))
}
