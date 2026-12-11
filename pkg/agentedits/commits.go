// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentedits

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
)

// a fixed identity and session-start dates make identical inputs rebuild identical shas, and let a machine
// with no user.email build at all
const (
	synthName  = "Arc agent edits"
	synthEmail = "agent-edits@arc.invalid"
	baseMsg    = "Session start, as the agent's edits saw it"
	endMsg     = "The agent's edits"
)

var (
	ErrNotRepo   = errors.New("not a git repository")
	ErrNoCommits = errors.New("no commits yet")
)

// Checkout is the repository holding a directory.
type Checkout struct {
	Root   string // the work tree's top
	Prefix string // the directory's path below Root, forward slashes, "" or ending in "/"
	Head   string
}

// git runs git in dir; env nil inherits wavesrv's environment. The error carries git's stderr. A plain call (no env,
// no stdin) goes through gitexec.Output, so a read shares an identical one under way; the others (a private index, a
// path list on stdin) run on their own.
func git(ctx context.Context, dir string, env []string, stdin io.Reader, args ...string) (string, error) {
	full := append([]string{"-C", dir}, args...)
	var out string
	var err error
	if env == nil && stdin == nil {
		out, err = gitexec.Output(ctx, full...)
	} else {
		cmd := gitexec.Command(ctx, full...)
		cmd.Env = env
		cmd.Stdin = stdin
		var b []byte
		b, err = cmd.Output()
		out = string(b)
		// the builds of B and H write a private index only (GIT_INDEX_FILE): no ref and no work tree moves, so the
		// reads the rail and the cards keep stay good
		if !privateIndex(env) {
			gitexec.Ran(full)
		}
	}
	if err != nil {
		name := strings.Join(args, " ")
		var ee *exec.ExitError
		if errors.As(err, &ee) && len(bytes.TrimSpace(ee.Stderr)) > 0 {
			return "", fmt.Errorf("git %s: %w: %s", name, err, bytes.TrimSpace(ee.Stderr))
		}
		return "", fmt.Errorf("git %s: %w", name, err)
	}
	return out, nil
}

func privateIndex(env []string) bool {
	for _, kv := range env {
		if strings.HasPrefix(kv, "GIT_INDEX_FILE=") {
			return true
		}
	}
	return false
}

// CheckoutOf reads dir's repository: ErrNotRepo outside one, ErrNoCommits on an unborn HEAD.
func CheckoutOf(ctx context.Context, dir string) (Checkout, error) {
	out, err := git(ctx, dir, nil, nil, "rev-parse", "--show-toplevel", "--show-prefix", "HEAD")
	if err != nil {
		inside, ierr := git(ctx, dir, nil, nil, "rev-parse", "--is-inside-work-tree")
		if ierr == nil && strings.TrimSpace(inside) == "true" {
			return Checkout{}, ErrNoCommits
		}
		return Checkout{}, ErrNotRepo
	}
	// one line per flag; the prefix line is empty at the root, so the output is not trimmed first
	ln := strings.Split(strings.ReplaceAll(out, "\r\n", "\n"), "\n")
	if len(ln) < 3 {
		return Checkout{}, fmt.Errorf("unexpected git rev-parse output %q", out)
	}
	return Checkout{Root: filepath.FromSlash(ln[0]), Prefix: ln[1], Head: strings.TrimSpace(ln[2])}, nil
}

// HeadState reads, without starting git, a key that changes whenever CheckoutOf(dir) may answer differently:
// the git dir found above dir, HEAD's content, and the branch's loose ref, or packed-refs' size and mtime when
// the ref is packed. ok is false where it cannot tell: no .git above dir, HEAD on a ref outside refs/heads, or
// a ref in neither place (an unborn branch, or a reftable repository).
func HeadState(dir string) (key string, ok bool) {
	top := repoRootOf(dir)
	if top == "" {
		return "", false
	}
	gitDir, ok := gitDirOf(top)
	if !ok {
		return "", false
	}
	head, err := os.ReadFile(filepath.Join(gitDir, "HEAD"))
	if err != nil {
		return "", false
	}
	key = gitDir + "\x00" + string(head)
	ref, symbolic := strings.CutPrefix(strings.TrimSpace(string(head)), "ref: ")
	if !symbolic {
		return key, true
	}
	if !strings.HasPrefix(ref, "refs/heads/") {
		return "", false
	}
	common := commonDirOf(gitDir)
	if loose, err := os.ReadFile(filepath.Join(common, filepath.FromSlash(ref))); err == nil {
		return key + "\x00" + string(loose), true
	}
	fi, err := os.Stat(filepath.Join(common, "packed-refs"))
	if err != nil {
		return "", false
	}
	return fmt.Sprintf("%s\x00packed|%d|%d", key, fi.Size(), fi.ModTime().UnixNano()), true
}

// gitDirOf is top's .git directory, or the one its .git file names (a linked worktree's or a submodule's).
func gitDirOf(top string) (string, bool) {
	dotGit := filepath.Join(top, ".git")
	fi, err := os.Stat(dotGit)
	if err != nil {
		return "", false
	}
	if fi.IsDir() {
		return dotGit, true
	}
	raw, err := os.ReadFile(dotGit)
	if err != nil {
		return "", false
	}
	p, ok := strings.CutPrefix(strings.TrimSpace(string(raw)), "gitdir:")
	if !ok {
		return "", false
	}
	return resolveFrom(top, strings.TrimSpace(p)), true
}

// commonDirOf is where a git dir's branches live: its commondir file's target in a linked worktree, else itself.
func commonDirOf(gitDir string) string {
	raw, err := os.ReadFile(filepath.Join(gitDir, "commondir"))
	if err != nil {
		return gitDir
	}
	return resolveFrom(gitDir, strings.TrimSpace(string(raw)))
}

func resolveFrom(base, p string) string {
	p = filepath.FromSlash(p)
	if filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(base, p)
}

// repoRootOf walks up from dir to the nearest folder with a .git entry: a directory, or a linked worktree's file.
func repoRootOf(dir string) string {
	for {
		if _, err := os.Stat(filepath.Join(dir, ".git")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir || !filepath.IsAbs(parent) {
			return ""
		}
		dir = parent
	}
}

// WorktreeReader reads files from the working tree at repoRoot.
func WorktreeReader(repoRoot string) Reader {
	return func(p string) ([]byte, bool, error) {
		content, err := os.ReadFile(filepath.Join(repoRoot, filepath.FromSlash(p)))
		if errors.Is(err, os.ErrNotExist) {
			return nil, false, nil
		}
		return content, err == nil, err
	}
}

// TreeSpelling maps a repo-relative path onto the spelling rev's tree holds when the repository's
// core.ignorecase is true, so a path the agent spelled in another case reads, commits and reports as git's
// own entry. A path the tree lacks, or any path with core.ignorecase false or unset, stays as spelled.
func TreeSpelling(ctx context.Context, repoRoot, rev string) (func(string) string, error) {
	asSpelled := func(p string) string { return p }
	ic, err := git(ctx, repoRoot, nil, nil, "config", "--type=bool", "--default=false", "core.ignorecase")
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(ic) != "true" {
		return asSpelled, nil
	}
	out, err := git(ctx, repoRoot, nil, nil, "ls-tree", "-r", "-z", "--name-only", rev)
	if err != nil {
		return nil, err
	}
	tree := map[string]string{}
	for p := range strings.SplitSeq(out, "\x00") {
		if p != "" {
			tree[strings.ToLower(p)] = p
		}
	}
	return func(p string) string {
		if t, ok := tree[strings.ToLower(p)]; ok {
			return t
		}
		return p
	}, nil
}

// BaseReader reads files at rev through one `cat-file --batch`, started on the first read. close ends it.
func BaseReader(ctx context.Context, repoRoot, rev string) (r Reader, close func() error) {
	c := &catFile{ctx: ctx, root: repoRoot, rev: rev}
	return c.read, c.close
}

type catFile struct {
	ctx       context.Context
	root, rev string
	cmd       *exec.Cmd
	in        io.WriteCloser
	out       *bufio.Reader
}

func (c *catFile) start() error {
	c.cmd = gitexec.Command(c.ctx, "-C", c.root, "cat-file", "--batch")
	in, err := c.cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := c.cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := c.cmd.Start(); err != nil {
		return fmt.Errorf("git cat-file: %w", err)
	}
	c.in, c.out = in, bufio.NewReader(out)
	return nil
}

func (c *catFile) read(p string) ([]byte, bool, error) {
	if c.cmd == nil {
		if err := c.start(); err != nil {
			return nil, false, err
		}
	}
	if _, err := fmt.Fprintf(c.in, "%s:%s\n", c.rev, p); err != nil {
		return nil, false, fmt.Errorf("git cat-file: %w", err)
	}
	header, err := c.out.ReadString('\n')
	if err != nil {
		return nil, false, fmt.Errorf("git cat-file: %w", err)
	}
	// "<sha> <type> <size>", or "<name> missing" (and other two-field answers) when there is no object
	fields := strings.Fields(header)
	if len(fields) != 3 {
		return nil, false, nil
	}
	size, err := strconv.Atoi(fields[2])
	if err != nil {
		return nil, false, fmt.Errorf("git cat-file: bad header %q", header)
	}
	content := make([]byte, size+1) // the object plus its trailing newline
	if _, err := io.ReadFull(c.out, content); err != nil {
		return nil, false, fmt.Errorf("git cat-file: %w", err)
	}
	if fields[1] != "blob" {
		return nil, false, nil
	}
	return content[:size], true, nil
}

func (c *catFile) close() error {
	if c.cmd == nil {
		return nil
	}
	c.in.Close()
	if err := c.cmd.Wait(); err != nil {
		return fmt.Errorf("git cat-file: %w", err)
	}
	return nil
}

// BuildCommits commits the files' pre-images as B (parent: parent) and their post-images as H (parent: B),
// in a temporary index so the repository's own index and tree are untouched. The images are written to a
// temporary work tree and staged with update-index, so each blob is what `git add` would store at its path.
func BuildCommits(ctx context.Context, repoRoot, parent string, sessionStart int64, files []File) (base, end string, err error) {
	tmp, err := os.MkdirTemp("", "agentedits-*")
	if err != nil {
		return "", "", fmt.Errorf("creating the temporary index: %w", err)
	}
	defer func() {
		if rerr := os.RemoveAll(tmp); rerr != nil {
			log.Printf("agentedits: removing %s: %v", tmp, rerr)
		}
	}()
	date := fmt.Sprintf("@%d +0000", sessionStart)
	env := append(os.Environ(),
		"GIT_INDEX_FILE="+filepath.Join(tmp, "index"),
		"GIT_AUTHOR_NAME="+synthName, "GIT_AUTHOR_EMAIL="+synthEmail, "GIT_AUTHOR_DATE="+date,
		"GIT_COMMITTER_NAME="+synthName, "GIT_COMMITTER_EMAIL="+synthEmail, "GIT_COMMITTER_DATE="+date,
	)
	if _, err := git(ctx, repoRoot, env, nil, "read-tree", parent); err != nil {
		return "", "", err
	}
	// update-index refuses a work tree that does not exist, which B's step leaves when every file is new
	wt := filepath.Join(tmp, "wt")
	if err := os.Mkdir(wt, 0o755); err != nil {
		return "", "", fmt.Errorf("creating the temporary work tree: %w", err)
	}
	if base, err = commitImages(ctx, repoRoot, wt, env, files, false, parent, baseMsg); err != nil {
		return "", "", err
	}
	if end, err = commitImages(ctx, repoRoot, wt, env, files, true, base, endMsg); err != nil {
		return "", "", err
	}
	return base, end, nil
}

// commitImages writes each file's pre- or post-image into wt (removing absent ones), stages them all in one
// update-index, and commits the tree.
func commitImages(ctx context.Context, repoRoot, wt string, env []string, files []File, post bool, parent, msg string) (string, error) {
	var paths bytes.Buffer
	for _, f := range files {
		content, exists := f.Pre, f.PreExists
		if post {
			content, exists = f.Post, f.PostExists
		}
		abs := filepath.Join(wt, filepath.FromSlash(f.Path))
		if err := placeImage(abs, content, exists); err != nil {
			return "", fmt.Errorf("writing %s: %w", f.Path, err)
		}
		paths.WriteString(f.Path)
		paths.WriteByte(0)
	}
	// safecrlf would refuse an irreversible conversion; this is hashing, not a checkout to protect
	if _, err := git(ctx, repoRoot, env, &paths, "-c", "core.safecrlf=false", "--work-tree="+wt,
		"update-index", "--add", "--remove", "--replace", "-z", "--stdin"); err != nil {
		return "", err
	}
	tree, err := git(ctx, repoRoot, env, nil, "write-tree")
	if err != nil {
		return "", err
	}
	sha, err := git(ctx, repoRoot, env, nil, "commit-tree", "--no-gpg-sign", strings.TrimSpace(tree), "-p", parent, "-m", msg)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(sha), nil
}

func placeImage(abs string, content []byte, exists bool) error {
	if !exists {
		if err := os.Remove(abs); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	return os.WriteFile(abs, content, 0o644)
}
