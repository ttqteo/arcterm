// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
)

// the package's shared test helpers: every task's tests use these and define no git or temp-repo
// helper of their own.

// fakeGitEnv makes the test binary act as a git outside any repo whose messages follow the locale, as
// a translated git's do, so a test needn't find a translated git installed.
const fakeGitEnv = "MEMHYGIENE_FAKE_GIT"

func TestMain(m *testing.M) {
	if os.Getenv(fakeGitEnv) != "" {
		msg := "fatal: kein Git-Repository (oder irgendeines der Elternverzeichnisse): .git"
		if os.Getenv("LC_ALL") == "C" {
			msg = "fatal: not a git repository (or any of the parent directories): .git"
		}
		fmt.Fprintln(os.Stderr, msg)
		os.Exit(128)
	}
	// no test reads the real config watcher or secret store: the judge runs on claude unless a test
	// pins another runtime (model_test.go's modelTestRuntime)
	headlessRuntimeFn = func() string { return "claude" }
	openRouterKeyFn = func() (bool, error) { return false, nil }
	// the template repo initRepo copies lives here; nothing is created in it until a test asks for a repo
	root, err := os.MkdirTemp("", "memhygiene-template-")
	if err != nil {
		fmt.Fprintln(os.Stderr, "memhygiene tests:", err)
		os.Exit(1)
	}
	repoTemplateRoot = root
	code := m.Run()
	if err := os.RemoveAll(root); err != nil {
		fmt.Fprintln(os.Stderr, "memhygiene tests: removing the template repo:", err)
	}
	os.Exit(code)
}

// useLocalizedGit puts a copy of the test binary first on PATH as git, run as the fake above, with a
// German locale set.
func useLocalizedGit(t *testing.T) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir()
	name := "git"
	if runtime.GOOS == "windows" {
		name = "git.exe"
	}
	src, err := os.Open(self)
	if err != nil {
		t.Fatal(err)
	}
	defer src.Close()
	dst, err := os.OpenFile(filepath.Join(bin, name), os.O_CREATE|os.O_WRONLY, 0o755)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(dst, src); err != nil {
		dst.Close()
		t.Fatal(err)
	}
	if err := dst.Close(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv(fakeGitEnv, "1")
	t.Setenv("LC_ALL", "de_DE.UTF-8")
	t.Setenv("LANGUAGE", "de")
}

// the template repo: built once per test binary, with whatever git is on PATH at the first initRepo,
// then copied by every initRepo, so a test's repo costs file copies and no git process. All of it is
// only read after the build, so copies don't need a lock.
var (
	repoTemplateRoot string // made by TestMain, removed after the run
	repoTemplateOnce sync.Once
	repoTemplateDir  string
	repoTemplateErr  error
)

// buildRepoTemplate makes the repo initRepo copies: branch main, hermetic against the user's git
// config, with one initial commit of README.md.
func buildRepoTemplate() (string, error) {
	dir := filepath.Join(repoTemplateRoot, "repo")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	for _, args := range [][]string{
		{"init", "-q", "--initial-branch=main"},
		{"config", "user.name", "dana k"},
		{"config", "user.email", "dana@example.com"},
		{"config", "commit.gpgsign", "false"},
		// git for windows defaults core.autocrlf=true, which would rewrite line endings the tests assert
		{"config", "core.autocrlf", "false"},
	} {
		if _, err := runGit(dir, args...); err != nil {
			return "", err
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "README.md"), []byte("init\n"), 0o644); err != nil {
		return "", err
	}
	for _, args := range [][]string{
		{"add", "-A"},
		{"commit", "-q", "--allow-empty", "-m", "initial"},
	} {
		if _, err := runGit(dir, args...); err != nil {
			return "", err
		}
	}
	return dir, nil
}

// copyTree copies the directory tree src into the existing directory dst: plain file copies, each
// keeping its mode. It spawns no process.
func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		info, err := d.Info()
		if err != nil {
			return err
		}
		if d.IsDir() {
			return os.MkdirAll(target, info.Mode().Perm())
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("copy %s: not a regular file or directory (%s)", path, info.Mode())
		}
		in, err := os.Open(path)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, info.Mode().Perm())
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, in); err != nil {
			out.Close()
			return err
		}
		return out.Close()
	})
}

// initRepo makes a temp repo on branch main, hermetic against the user's git config, with one
// initial commit. It is a copy of the template repo, so every repo shares that one initial commit.
func initRepo(t *testing.T) string {
	t.Helper()
	repoTemplateOnce.Do(func() { repoTemplateDir, repoTemplateErr = buildRepoTemplate() })
	if repoTemplateErr != nil {
		t.Fatalf("building the template repo: %v", repoTemplateErr)
	}
	dir := t.TempDir()
	if err := copyTree(repoTemplateDir, dir); err != nil {
		t.Fatal(err)
	}
	return dir
}

// commit writes files (paths relative to dir), commits them, and returns the commit hash.
func commit(t *testing.T, dir, msg string, files map[string]string) string {
	t.Helper()
	for rel, content := range files {
		writeFile(t, filepath.Join(dir, rel), content)
	}
	if _, err := runGit(dir, "add", "-A"); err != nil {
		t.Fatal(err)
	}
	if _, err := runGit(dir, "commit", "-q", "--allow-empty", "-m", msg); err != nil {
		t.Fatal(err)
	}
	if hash, ok := readHeadHash(dir); ok {
		return hash
	}
	hash, err := runGit(dir, "rev-parse", "HEAD")
	if err != nil {
		t.Fatal(err)
	}
	return hash
}

// readHeadHash reads the commit HEAD names from dir's .git, with no process: HEAD is either a hash or
// a ref whose loose file holds one. It reports false for anything else (a packed ref, a .git file),
// and the caller asks git.
func readHeadHash(dir string) (string, bool) {
	gitDir := filepath.Join(dir, ".git")
	head, err := os.ReadFile(filepath.Join(gitDir, "HEAD"))
	if err != nil {
		return "", false
	}
	hash := strings.TrimSpace(string(head))
	if ref, ok := strings.CutPrefix(hash, "ref: "); ok {
		b, err := os.ReadFile(filepath.Join(gitDir, filepath.FromSlash(ref)))
		if err != nil {
			return "", false
		}
		hash = strings.TrimSpace(string(b))
	}
	if len(hash) != 40 && len(hash) != 64 {
		return "", false
	}
	for _, c := range hash {
		if !strings.ContainsRune("0123456789abcdef", c) {
			return "", false
		}
	}
	return hash, true
}

// writeFile writes content to path, creating its parent dirs.
func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}
