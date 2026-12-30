// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitinfo

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

// folderTree writes files (by their slash path) under a new directory.
func folderTree(t *testing.T, files ...string) string {
	t.Helper()
	root := t.TempDir()
	for _, f := range files {
		full := filepath.Join(root, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func TestListFolderIsOneLevelWithoutWhatGitIgnores(t *testing.T) {
	root := folderTree(t, "b.txt", "A.txt", "src/deep/x.go", "docs/a.md", "node_modules/p/i.js", ".env")
	if err := os.WriteFile(filepath.Join(root, ".gitignore"), []byte("node_modules/\n.env\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("git", "-C", root, "init", "-q").CombinedOutput(); err != nil {
		t.Fatalf("git init: %v: %s", err, out)
	}
	f, err := ListFolder(context.Background(), root, "")
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"docs", "src"}; !slices.Equal(f.Folders, want) {
		t.Errorf("folders %q, want %q", f.Folders, want)
	}
	if want := []string{".gitignore", "A.txt", "b.txt"}; !slices.Equal(f.Files, want) {
		t.Errorf("files %q, want %q", f.Files, want)
	}
	if f.Ignored != 2 {
		t.Errorf("ignored %d, want 2", f.Ignored)
	}
	f, err = ListFolder(context.Background(), root, "src")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(f.Folders, []string{"deep"}) || len(f.Files) != 0 || f.Ignored != 0 {
		t.Errorf("src is %+v, want the folder deep alone", f)
	}
}

func TestListFolderOutsideARepository(t *testing.T) {
	root := folderTree(t, "a.txt", "sub/b.txt")
	f, err := ListFolder(context.Background(), root, "")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(f.Folders, []string{"sub"}) || !slices.Equal(f.Files, []string{"a.txt"}) {
		t.Errorf("got %+v", f)
	}
}

func TestListFolderStaysInside(t *testing.T) {
	root := folderTree(t, "in/a.txt", "out/secret.txt")
	cwd := filepath.Join(root, "in")
	for _, path := range []string{"..", "../out", "/", root, "a.txt", "nope"} {
		f, err := ListFolder(context.Background(), cwd, path)
		if err != nil || !f.Missing {
			t.Errorf("%q: %+v, %v, want missing", path, f, err)
		}
	}
	if err := os.Symlink(filepath.Join(root, "out"), filepath.Join(cwd, "link")); err != nil {
		t.Skipf("no symlinks here: %v", err)
	}
	if f, err := ListFolder(context.Background(), cwd, "link"); err != nil || !f.Missing {
		t.Errorf("a link out of the folder: %+v, %v, want missing", f, err)
	}
}
