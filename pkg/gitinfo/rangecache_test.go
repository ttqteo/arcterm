// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitinfo

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// twoCommits is a repo whose second commit adds b.txt, with both commits' full ids.
func twoCommits(t *testing.T) (dir, base, end string) {
	dir = t.TempDir()
	gitRun(t, dir, "init", "-q", "-b", "main")
	writeFile(t, dir, "a.txt", "one\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "base")
	base = gitRun(t, dir, "rev-parse", "HEAD")
	writeFile(t, dir, "b.txt", "two\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "end")
	end = gitRun(t, dir, "rev-parse", "HEAD")
	return dir, base, end
}

// A range between two full commit ids never changes, so the agent pills' and the Diff surface's repeated asks for the
// same B..H run git once: with the repository gone the second ask still answers what the first read.
func TestGetRangeChangesReadsAFixedRangeOnce(t *testing.T) {
	dir, base, end := twoCommits(t)
	first, err := GetRangeChanges(context.Background(), dir, base, end)
	if err != nil || !first.IsRepo || !strings.Contains(first.StatusZ, "b.txt") {
		t.Fatalf("first read: %+v, %v", first, err)
	}
	if err := os.RemoveAll(filepath.Join(dir, ".git")); err != nil {
		t.Fatal(err)
	}
	again, err := GetRangeChanges(context.Background(), dir, base, end)
	if err != nil {
		t.Fatalf("second read ran git: %v", err)
	}
	if *again != *first {
		t.Errorf("second read = %+v, want %+v", again, first)
	}
	// a caller that changes what it was handed (GetChangesTo sets Branch) does not change what the next one gets
	again.Branch = "changed"
	third, _ := GetRangeChanges(context.Background(), dir, base, end)
	if third.Branch != "" {
		t.Errorf("the kept list was changed through a returned copy: Branch %q", third.Branch)
	}
}

// A range named by a ref or an abbreviated id can move: it is read every time.
func TestGetRangeChangesRereadsARangeThatCanMove(t *testing.T) {
	dir, base, _ := twoCommits(t)
	short := base[:12]
	first, err := GetRangeChanges(context.Background(), dir, short, "main")
	if err != nil || !strings.Contains(first.StatusZ, "b.txt") {
		t.Fatalf("first read: %+v, %v", first, err)
	}
	writeFile(t, dir, "c.txt", "three\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "later")
	again, err := GetRangeChanges(context.Background(), dir, short, "main")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(again.StatusZ, "c.txt") {
		t.Errorf("main moved but the old list came back: %q", again.StatusZ)
	}
}

// The same range in another folder of the repo lists folder-relative paths (--relative), so it is not the root's list.
func TestGetRangeChangesKeepsEachFolderApart(t *testing.T) {
	dir := t.TempDir()
	gitRun(t, dir, "init", "-q", "-b", "main")
	writeFile(t, dir, "a.txt", "one\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "base")
	base := gitRun(t, dir, "rev-parse", "HEAD")
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, dir, "sub/s.txt", "s\n")
	writeFile(t, dir, "top.txt", "t\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "end")
	end := gitRun(t, dir, "rev-parse", "HEAD")
	root, err := GetRangeChanges(context.Background(), dir, base, end)
	if err != nil || !strings.Contains(root.StatusZ, "top.txt") {
		t.Fatalf("root read: %+v, %v", root, err)
	}
	sub, err := GetRangeChanges(context.Background(), filepath.Join(dir, "sub"), base, end)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sub.StatusZ, "top.txt") || !strings.Contains(sub.StatusZ, "s.txt") {
		t.Errorf("sub folder's list = %q, want only s.txt", sub.StatusZ)
	}
}
