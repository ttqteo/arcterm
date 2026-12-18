// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package gitexec is how wavesrv starts git. Two things make that cheaper than exec.Command("git"):
//
// Path names the git binary once. On Windows the git on PATH is Git for Windows' launcher, <Git>\cmd\git.exe, which
// only sets a few environment variables and starts <Git>\mingw64\bin\git.exe as a second process; Path names that one
// instead (Git for Windows supports starting it directly since 2.26, and it sets the variables itself). Every git
// call is then one process, not two. On 2026-12-11 wavesrv started 3 to 4 git calls a second while agents worked, and
// Windows 11 26H2 leaks kernel memory with process launches (git-for-windows#6499), so each process counts.
//
// Output lets identical read-only calls share one run. A read started while the same command line is already
// running waits for that run instead of starting its own. A read of refs only (rev-parse, merge-base, rev-list, a
// symbolic-ref lookup) under a context marked with AllowReuse also takes an answer read within SetReuseWindow, which
// wavesrv turns on: agents in one checkout, the rail, the cards, the Diff surface and the Verify tile all ask the same
// repo for the same facts. Only reads that show their answer are marked: a read that decides something (a run's base
// commit, the Verify gate) always runs. A read of the working tree (status, diff, ls-files) is never reused, only
// shared while it runs, and any call that may change refs or the working tree (a commit, a checkout, a fetch) runs on
// its own and ends the reuse of every answer read before it.
package gitexec

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Path is the git binary to start: on Windows the real git.exe beside the cmd\git.exe launcher when PATH names the
// launcher, else whatever PATH names, and "git" when it names none (exec then fails as it would have). A lookup is
// kept while PATH stays the same, so a git put first on PATH (a test's fake, a new install) is found; one that finds
// no git is not kept.
func Path() string {
	if runtime.GOOS != "windows" {
		return "git"
	}
	envPath := os.Getenv("PATH")
	pathMu.Lock()
	defer pathMu.Unlock()
	if gitPath != "" && gitPathFor == envPath {
		return gitPath
	}
	found, err := exec.LookPath("git")
	if err != nil {
		return "git"
	}
	gitPath, gitPathFor = directGit(found, fileExists), envPath
	return gitPath
}

var (
	pathMu     sync.Mutex
	gitPath    string
	gitPathFor string // the PATH gitPath was looked up on
)

// realGitDirs are where Git for Windows keeps the real git.exe, by architecture, relative to its install folder.
var realGitDirs = []string{"mingw64", "clangarm64", "mingw32"}

// directGit maps Git for Windows' launcher (<Git>\cmd\git.exe) to the real git.exe of the same install, when there
// is one. Any other path comes back as it is.
func directGit(found string, exists func(string) bool) string {
	dir := filepath.Dir(found)
	if !strings.EqualFold(filepath.Base(dir), "cmd") {
		return found
	}
	root := filepath.Dir(dir)
	for _, sub := range realGitDirs {
		if real := filepath.Join(root, sub, "bin", "git.exe"); exists(real) {
			return real
		}
	}
	return found
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// Command is exec.CommandContext for git, with the binary Path names. A caller that runs a command that may change
// refs or the working tree through it reports it with Ran.
func Command(ctx context.Context, args ...string) *exec.Cmd {
	return exec.CommandContext(ctx, Path(), args...)
}

// kind is what a git command line may change, which decides whether a call may share another's run.
type kind int

const (
	// kindWrite may change refs or the working tree: it runs on its own and ends the reuse of earlier reads.
	kindWrite kind = iota
	// kindNeutral writes objects or a private index only (write-tree, commit-tree): it runs on its own and leaves
	// earlier reads reusable.
	kindNeutral
	// kindShared reads the working tree or history: it joins an identical run under way, and is never reused after.
	kindShared
	// kindReusable reads refs and the repository's layout only: it joins, and is reused within the window.
	kindReusable
)

// subcommand is git's subcommand in args and what follows it, past the global options git takes before it.
func subcommand(args []string) (string, []string) {
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "-c" || a == "-C" || a == "--git-dir" || a == "--work-tree" || a == "--namespace" || a == "--config-env":
			i++ // the option's value
		case strings.HasPrefix(a, "-"):
			// a flag (--no-optional-locks, --literal-pathspecs, --no-pager) or an --option=value
		default:
			return a, args[i+1:]
		}
	}
	return "", nil
}

func positionals(rest []string) int {
	n := 0
	for _, a := range rest {
		if !strings.HasPrefix(a, "-") {
			n++
		}
	}
	return n
}

func hasAny(rest []string, flags ...string) bool {
	for _, a := range rest {
		for _, f := range flags {
			if a == f {
				return true
			}
		}
	}
	return false
}

func classify(args []string) kind {
	sub, rest := subcommand(args)
	switch sub {
	case "rev-parse", "merge-base", "rev-list", "for-each-ref", "show-ref", "cat-file", "ls-tree", "describe", "name-rev":
		return kindReusable
	case "symbolic-ref":
		// one name reads the ref; a second sets it, and -d deletes it
		if positionals(rest) == 1 && !hasAny(rest, "-d", "--delete") {
			return kindReusable
		}
	case "status", "diff", "diff-index", "diff-files", "diff-tree", "ls-files", "log", "show", "blame", "grep",
		"check-ignore", "check-attr", "shortlog":
		return kindShared
	case "worktree":
		if len(rest) > 0 && rest[0] == "list" {
			return kindShared
		}
	case "remote":
		if len(rest) == 0 || rest[0] == "get-url" || rest[0] == "-v" || rest[0] == "--verbose" {
			return kindShared
		}
	case "config":
		if hasAny(rest, "--get", "--get-all", "--get-regexp", "--get-urlmatch", "--list", "-l") {
			return kindShared
		}
	case "write-tree", "commit-tree", "hash-object", "mktree", "mktag":
		return kindNeutral
	}
	return kindWrite
}

// flight is one run of a command line that callers asking for the same one while it runs share.
type flight struct {
	done chan struct{}
	gen  uint64
	out  string
	err  error
}

// kept is a finished ref read, reusable while the window lasts and no write came after it.
type kept struct {
	out string
	err error
	gen uint64
	at  time.Time
}

// keptMax bounds the kept reads. A bound, not an eviction policy: each repo asks a handful of distinct ref reads.
const keptMax = 1024

// detachedRunCap bounds a shared run whose starter gave it no deadline.
const detachedRunCap = 2 * time.Minute

var (
	mu      sync.Mutex
	gen     uint64 // bumped by each write: a read never joins or reuses a run from before it
	flights = map[string]*flight{}
	reused  = map[string]kept{}
	window  time.Duration

	// joined counts the calls that joined a run under way (tests wait on it).
	joined atomic.Int64

	runFn = func(ctx context.Context, args []string) (string, error) {
		out, err := Command(ctx, args...).Output()
		return string(out), err
	}
	nowFn = time.Now
)

type reuseKey struct{}

// AllowReuse marks ctx for reads that only show their answer: a ref read under it may take an answer read within the
// window instead of running git. A read that decides something leaves its context unmarked, and always runs (sharing
// only a run already under way, which began moments before it asked).
func AllowReuse(ctx context.Context) context.Context {
	return context.WithValue(ctx, reuseKey{}, true)
}

func reuseAllowed(ctx context.Context) bool {
	v, _ := ctx.Value(reuseKey{}).(bool)
	return v
}

// SetReuseWindow sets how long a ref read is reused after it ran; 0, the default, turns reuse off. wavesrv sets it
// at start; tests and short-lived tools leave it off, so a read always sees a write made just before it.
func SetReuseWindow(d time.Duration) {
	mu.Lock()
	defer mu.Unlock()
	window = d
	clear(reused)
}

// Ran reports a git call that ran through Command: one that may change refs or the working tree ends the reuse of
// the reads before it, as Output does for the calls it runs itself.
func Ran(args []string) {
	if classify(args) == kindWrite {
		changed()
	}
}

func changed() {
	mu.Lock()
	defer mu.Unlock()
	gen++
	clear(reused)
}

// Output runs git with args and returns its stdout, as Command(ctx, args...).Output() would: on a failure the error
// is git's *exec.ExitError (stderr in it) or why git did not run. A read joins an identical run under way, and a ref
// read under AllowReuse takes an answer read within the window (see the package doc). A caller whose ctx ends while
// it waits on a shared run gets ctx.Err(); the run goes on for the callers still waiting, until the deadline of the
// caller that started it.
func Output(ctx context.Context, args ...string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	k := classify(args)
	if k == kindWrite || k == kindNeutral {
		out, err := runFn(ctx, args)
		if k == kindWrite {
			changed()
		}
		return out, err
	}
	key := strings.Join(args, "\x00")
	mu.Lock()
	if k == kindReusable && window > 0 && reuseAllowed(ctx) {
		if r, ok := reused[key]; ok && r.gen == gen && nowFn().Sub(r.at) < window {
			mu.Unlock()
			return r.out, r.err
		}
	}
	f, ok := flights[key]
	if ok && f.gen == gen {
		mu.Unlock()
		joined.Add(1)
	} else {
		f = &flight{done: make(chan struct{}), gen: gen}
		flights[key] = f
		mu.Unlock()
		go f.run(ctx, key, k, args)
	}
	select {
	case <-f.done:
		return f.out, f.err
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

// OutputCapped runs git with args and returns at most max bytes of its stdout. Past max it stops git and says cut, so a
// read whose answer is cut anyway never waits for, or holds, the rest: a branch off an old base made `git diff` write
// 213 MB over 30 s, of which the Changes tab keeps 2 MB. It never joins or shares a run, since its answer is a prefix
// no other caller asked for. A failure is git's *exec.ExitError with stderr in it, as Output's is; git stopped by the
// cap is no failure.
func OutputCapped(ctx context.Context, max int, args ...string) (out string, cut bool, err error) {
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	cmd := Command(ctx, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return "", false, err
	}
	if err := cmd.Start(); err != nil {
		return "", false, err
	}
	var b bytes.Buffer
	n, rerr := io.Copy(&b, io.LimitReader(stdout, int64(max)+1))
	cut = n > int64(max)
	if cut {
		_ = cmd.Process.Kill()
	}
	werr := killed(ctx, cmd.Wait())
	if cut {
		return b.String()[:max], true, nil
	}
	if werr != nil {
		var ee *exec.ExitError
		if errors.As(werr, &ee) {
			ee.Stderr = stderr.Bytes()
		}
		return b.String(), false, werr
	}
	if rerr != nil {
		return b.String(), false, rerr
	}
	return b.String(), false, nil
}

// run runs the flight's command line on a context that outlives its starter's cancel (others may be waiting) but
// keeps its deadline, then hands the result to every waiter and keeps a ref read that git answered.
func (f *flight) run(ctx context.Context, key string, k kind, args []string) {
	runCtx, cancel := detach(ctx)
	defer cancel()
	out, err := runFn(runCtx, args)
	err = killed(runCtx, err)
	mu.Lock()
	f.out, f.err = out, err
	if flights[key] == f {
		delete(flights, key)
	}
	if k == kindReusable && window > 0 && f.gen == gen && answered(err) {
		if len(reused) >= keptMax {
			clear(reused)
		}
		reused[key] = kept{out: out, err: err, gen: f.gen, at: nowFn()}
	}
	mu.Unlock()
	close(f.done)
}

func detach(ctx context.Context) (context.Context, context.CancelFunc) {
	base := context.WithoutCancel(ctx)
	if d, ok := ctx.Deadline(); ok {
		return context.WithDeadline(base, d)
	}
	return context.WithTimeout(base, detachedRunCap)
}

// killed names a read git did not finish. A git stopped at the run's deadline exits 1 on Windows, the code git uses
// for "no such ref", so the kill would pass for git's own answer: to the caller, to a caller that joined the run with
// time left on its own context, and to the reuse window. On 2026-12-18 the Diff surface's commits list showed a
// killed log read as "exit status 1". Past the deadline a failed run is the context's error, never an exit status.
func killed(ctx context.Context, err error) error {
	var ee *exec.ExitError
	if err == nil || ctx.Err() == nil || !errors.As(err, &ee) {
		return err
	}
	return fmt.Errorf("git did not answer in time: %w", ctx.Err())
}

// answered reports whether git gave an answer: its output, or its own non-zero exit status ("no upstream" is an
// answer). A timeout, a kill or a failure to start is not one, and is never reused.
func answered(err error) bool {
	var ee *exec.ExitError
	return err == nil || errors.As(err, &ee)
}

// reset forgets every run, kept read and setting (tests).
func reset() {
	mu.Lock()
	defer mu.Unlock()
	gen = 0
	clear(flights)
	clear(reused)
	window = 0
	joined.Store(0)
}
