// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package zed

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func noPath(string) (string, error) { return "", exec.ErrNotFound }

func TestFindPrefersPath(t *testing.T) {
	onPath := func(string) (string, error) { return `C:\tools\zed.exe`, nil }
	got := find("windows", onPath, func(string) bool { return true }, func(string) string { return `C:\Users\x\AppData\Local` })
	if got != `C:\tools\zed.exe` {
		t.Errorf("find = %q, want the PATH hit", got)
	}
}

func TestFindFallsBackToInstallFolder(t *testing.T) {
	want := filepath.Join(`C:\Users\x\AppData\Local`, "Programs", "Zed", "bin", "zed.exe")
	exists := func(p string) bool { return p == want }
	got := find("windows", noPath, exists, func(k string) string {
		if k == "LOCALAPPDATA" {
			return `C:\Users\x\AppData\Local`
		}
		return ""
	})
	if got != want {
		t.Errorf("find = %q, want %q", got, want)
	}
}

// a zed.cmd on PATH would run through cmd.exe: the install folder's zed.exe is taken instead
func TestFindSkipsScriptOnWindowsPath(t *testing.T) {
	cmdShim := func(string) (string, error) { return `C:\shims\zed.cmd`, nil }
	want := filepath.Join(`C:\la`, "Programs", "Zed", "bin", "zed.exe")
	got := find("windows", cmdShim, func(p string) bool { return p == want }, func(string) string { return `C:\la` })
	if got != want {
		t.Errorf("find = %q, want %q", got, want)
	}
}

func TestFindMacAppCLI(t *testing.T) {
	home := filepath.Join(string(filepath.Separator)+"Users", "x")
	want := filepath.Join(home, "Applications", "Zed.app", "Contents", "MacOS", "cli")
	got := find("darwin", noPath, func(p string) bool { return p == want }, func(k string) string {
		if k == "HOME" {
			return home
		}
		return ""
	})
	if got != want {
		t.Errorf("find = %q, want %q", got, want)
	}
	if got := find("darwin", noPath, func(p string) bool { return p == "/Applications/Zed.app/Contents/MacOS/cli" }, func(string) string { return home }); got != "/Applications/Zed.app/Contents/MacOS/cli" {
		t.Errorf("find = %q, want the /Applications CLI first", got)
	}
}

func TestFindNothing(t *testing.T) {
	if got := find("windows", noPath, func(string) bool { return false }, func(string) string { return `C:\la` }); got != "" {
		t.Errorf("find = %q, want \"\"", got)
	}
}

func TestArgs(t *testing.T) {
	cases := []struct {
		name string
		got  []string
		want []string
	}{
		{"file at its line with its folder", FileArgs(`C:\p`, `C:\p\a.go`, 12), []string{`C:\p`, `C:\p\a.go:12`}},
		{"file with no line", FileArgs(`C:\p`, `C:\p\a.go`, 0), []string{`C:\p`, `C:\p\a.go`}},
		{"file with no folder known", FileArgs("", `C:\p\a.go`, 3), []string{`C:\p\a.go:3`}},
		{"folder", FolderArgs(`C:\p`), []string{`C:\p`}},
		{"change", DiffArgs(`C:\t\HEAD-1\a.go`, `C:\p\a.go`), []string{"--diff", `C:\t\HEAD-1\a.go`, `C:\p\a.go`}},
	}
	for _, c := range cases {
		if !reflect.DeepEqual(c.got, c.want) {
			t.Errorf("%s: %q, want %q", c.name, c.got, c.want)
		}
	}
}

func TestArgsForCleansPaths(t *testing.T) {
	folder := t.TempDir()
	slashed := filepath.ToSlash(folder) + "/sub/../a.go"
	args, _, err := argsFor(context.Background(), Request{Kind: KindFile, Folder: filepath.ToSlash(folder), Path: slashed, Line: 2}, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{folder, filepath.Join(folder, "a.go") + ":2"}; !reflect.DeepEqual(args, want) {
		t.Errorf("args = %q, want %q", args, want)
	}
}

func TestArgsForRefusesRelativePaths(t *testing.T) {
	if _, _, err := argsFor(context.Background(), Request{Kind: KindFile, Path: "a.go"}, t.TempDir()); err == nil {
		t.Error("a relative path was taken")
	}
	if _, _, err := argsFor(context.Background(), Request{Kind: "edit", Path: filepath.Join(t.TempDir(), "a.go")}, t.TempDir()); err == nil {
		t.Error("an unknown kind was taken")
	}
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(),
		"GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@t", "GIT_COMMITTER_NAME=t", "GIT_COMMITTER_EMAIL=t@t",
		"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func write(t *testing.T, p, text string) {
	t.Helper()
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func commit(t *testing.T, dir, name, text, msg string) string {
	t.Helper()
	write(t, filepath.Join(dir, name), text)
	git(t, dir, "add", name)
	git(t, dir, "commit", "-q", "-m", msg)
	return git(t, dir, "rev-parse", "HEAD")
}

func repo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	git(t, dir, "init", "-q")
	return dir
}

func readOld(t *testing.T, abs string) *OldSide {
	t.Helper()
	old, err := ReadOldSide(context.Background(), abs)
	if err != nil {
		t.Fatalf("ReadOldSide(%s): %v", abs, err)
	}
	return old
}

func TestOldSideChangedSinceHead(t *testing.T) {
	dir := repo(t)
	commit(t, dir, "a.txt", "one\n", "first")
	commit(t, dir, "a.txt", "two\n", "second")
	write(t, filepath.Join(dir, "a.txt"), "three\n")
	old := readOld(t, filepath.Join(dir, "a.txt"))
	if old.NotRepo || old.Label != "HEAD" || string(old.Data) != "two\n" {
		t.Errorf("old side = %+v (%q), want HEAD's copy", old, old.Data)
	}
}

// the agent committed it: the newest commit's change, from the file before that commit
func TestOldSideMatchesHeadShowsLastCommit(t *testing.T) {
	dir := repo(t)
	commit(t, dir, "a.txt", "one\n", "first")
	last := commit(t, dir, "a.txt", "two\n", "second")
	commit(t, dir, "b.txt", "other\n", "third, not touching a")
	old := readOld(t, filepath.Join(dir, "a.txt"))
	if old.Label != last[:7]+"^" || string(old.Data) != "one\n" {
		t.Errorf("old side = %+v (%q), want the copy before %s", old, old.Data, last[:7])
	}
}

func TestOldSideCommitAddedFileIsEmpty(t *testing.T) {
	dir := repo(t)
	commit(t, dir, "a.txt", "one\n", "first")
	added := commit(t, dir, "b.txt", "new\n", "adds b")
	old := readOld(t, filepath.Join(dir, "b.txt"))
	if old.Label != added[:7]+"^" || len(old.Data) != 0 {
		t.Errorf("old side = %+v (%q), want empty before %s", old, old.Data, added[:7])
	}
	// the root commit added it too: it has no parent
	root := readOld(t, filepath.Join(dir, "a.txt"))
	if len(root.Data) != 0 || !strings.HasSuffix(root.Label, "^") {
		t.Errorf("root commit's file: old side = %+v (%q), want empty", root, root.Data)
	}
}

func TestOldSideUntrackedIsEmpty(t *testing.T) {
	dir := repo(t)
	commit(t, dir, "a.txt", "one\n", "first")
	write(t, filepath.Join(dir, "c.txt"), "fresh\n")
	old := readOld(t, filepath.Join(dir, "c.txt"))
	if old.NotRepo || old.Label != "new" || len(old.Data) != 0 {
		t.Errorf("old side = %+v, want an empty new side", old)
	}
}

func TestOldSideInSubfolder(t *testing.T) {
	dir := repo(t)
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	commit(t, dir, filepath.Join("sub", "a.txt"), "one\n", "first")
	write(t, filepath.Join(dir, "sub", "a.txt"), "two\n")
	old := readOld(t, filepath.Join(dir, "sub", "a.txt"))
	if old.Label != "HEAD" || string(old.Data) != "one\n" {
		t.Errorf("old side = %+v (%q), want HEAD's copy", old, old.Data)
	}
}

func TestOldSideOutsideRepo(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "a.txt"), "x\n")
	// GIT_CEILING_DIRECTORIES: the temp folder must not be found inside some repo above it
	t.Setenv("GIT_CEILING_DIRECTORIES", filepath.Dir(dir))
	old := readOld(t, filepath.Join(dir, "a.txt"))
	if !old.NotRepo {
		t.Errorf("old side = %+v, want NotRepo", old)
	}
}

// a change writes the old side under the file's own name, and Zed gets --diff old new
func TestArgsForChangeWritesOldSide(t *testing.T) {
	dir := repo(t)
	commit(t, dir, "main.go", "package a\n", "first")
	write(t, filepath.Join(dir, "main.go"), "package b\n")
	root := t.TempDir()
	file := filepath.Join(dir, "main.go")
	args, res, err := argsFor(context.Background(), Request{Kind: KindChange, Folder: dir, Path: file}, root)
	if err != nil || res != (Result{}) {
		t.Fatalf("argsFor = %v %+v", err, res)
	}
	if len(args) != 3 || args[0] != "--diff" || args[2] != file {
		t.Fatalf("args = %q", args)
	}
	if filepath.Base(args[1]) != "main.go" || !strings.HasPrefix(args[1], root) || !strings.HasPrefix(filepath.Base(filepath.Dir(args[1])), "HEAD-") {
		t.Errorf("old side at %s, want <root>/HEAD-*/main.go", args[1])
	}
	if b, err := os.ReadFile(args[1]); err != nil || string(b) != "package a\n" {
		t.Errorf("old side holds %q (%v), want HEAD's copy", b, err)
	}
}

func TestArgsForChangeOutsideRepo(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("GIT_CEILING_DIRECTORIES", filepath.Dir(dir))
	write(t, filepath.Join(dir, "a.txt"), "x\n")
	root := t.TempDir()
	args, res, err := argsFor(context.Background(), Request{Kind: KindChange, Path: filepath.Join(dir, "a.txt")}, root)
	if err != nil || !res.NotRepo || args != nil {
		t.Fatalf("argsFor = %q %+v %v, want NotRepo and nothing started", args, res, err)
	}
	if entries, _ := os.ReadDir(root); len(entries) != 0 {
		t.Errorf("wrote %d old sides for a file outside any repo", len(entries))
	}
}

func TestOpenStartsZedWithTheArgs(t *testing.T) {
	binOnce.Do(func() {})
	prevBin, prevStart := bin, start
	t.Cleanup(func() { bin, start = prevBin, prevStart })
	bin = `C:\zed\bin\zed.exe`
	var gotBin string
	var gotArgs []string
	start = func(b string, args []string) error {
		gotBin, gotArgs = b, args
		return nil
	}
	folder := t.TempDir()
	file := filepath.Join(folder, "a.go")
	if _, err := Open(context.Background(), Request{Kind: KindFile, Folder: folder, Path: file, Line: 7}); err != nil {
		t.Fatal(err)
	}
	if gotBin != bin || !reflect.DeepEqual(gotArgs, []string{folder, file + ":7"}) {
		t.Errorf("started %s %q", gotBin, gotArgs)
	}
}

func TestOpenWithoutZed(t *testing.T) {
	binOnce.Do(func() {})
	prevBin := bin
	t.Cleanup(func() { bin = prevBin })
	bin = ""
	if _, err := Open(context.Background(), Request{Kind: KindFolder, Folder: t.TempDir()}); !errors.Is(err, ErrNotFound) {
		t.Errorf("Open without Zed = %v, want ErrNotFound", err)
	}
}

func TestSweepOldSides(t *testing.T) {
	root := t.TempDir()
	stale := filepath.Join(root, "HEAD-1")
	fresh := filepath.Join(root, "HEAD-2")
	for _, d := range []string{stale, fresh} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(d, "a.go"), "x")
	}
	now := time.Now()
	old := now.Add(-2 * oldSideRetention)
	if err := os.Chtimes(stale, old, old); err != nil {
		t.Fatal(err)
	}
	sweepOldSides(root, now.Add(-oldSideRetention))
	if _, err := os.Stat(stale); !os.IsNotExist(err) {
		t.Errorf("stale old side kept: %v", err)
	}
	if _, err := os.Stat(fresh); err != nil {
		t.Errorf("fresh old side removed: %v", err)
	}
	sweepOldSides(filepath.Join(root, "missing"), now) // a folder never made is nothing to sweep
}
