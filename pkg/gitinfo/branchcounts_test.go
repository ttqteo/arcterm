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

// numstat rows by path, the later row standing, as the frontend reads them
func rowsByPath(numstat string) map[string]string {
	m := map[string]string{}
	for _, line := range strings.Split(numstat, "\n") {
		if f := strings.SplitN(line, "\t", 3); len(f) == 3 {
			m[f[2]] = f[0] + "/" + f[1]
		}
	}
	return m
}

func branchCountRepo(t *testing.T) (dir, base string) {
	dir = initRepo(t)
	writeFile(t, dir, "a.txt", "one\n")
	writeFile(t, dir, "old.txt", "1\n2\n3\n4\n5\n6\n7\n8\n")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "base")
	base = strings.TrimSpace(gitRun(t, dir, "rev-parse", "HEAD"))
	writeFile(t, dir, "a.txt", "one\ntwo\n")
	writeFile(t, dir, "b.txt", "b\n")
	gitRun(t, dir, "mv", "old.txt", "new.txt")
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "branch")
	return dir, base
}

func mustBranchNumstat(t *testing.T, dir, base string) map[string]string {
	t.Helper()
	out, err := BranchNumstat(context.Background(), dir, base)
	if err != nil {
		t.Fatalf("BranchNumstat: %v", err)
	}
	return rowsByPath(out)
}

func TestBranchNumstatCountsCommittedUncommittedAndUntracked(t *testing.T) {
	dir, base := branchCountRepo(t)
	if got := mustBranchNumstat(t, dir, base); got["a.txt"] != "1/0" || got["b.txt"] != "1/0" || got["old.txt => new.txt"] != "0/0" {
		t.Fatalf("clean tree: %v", got)
	}
	// the kept committed part must not hide what the working tree holds now
	writeFile(t, dir, "a.txt", "one\ntwo\nthree\n")
	writeFile(t, dir, "fresh.txt", "x\ny\n")
	if got := mustBranchNumstat(t, dir, base); got["a.txt"] != "2/0" || got["b.txt"] != "1/0" || got["fresh.txt"] != "2/0" {
		t.Fatalf("dirty tree: %v", got)
	}
	gitRun(t, dir, "add", ".")
	gitRun(t, dir, "commit", "-q", "-m", "more")
	writeFile(t, dir, "a.txt", "one\n")
	if err := os.Remove(filepath.Join(dir, "b.txt")); err != nil {
		t.Fatal(err)
	}
	gitRun(t, dir, "commit", "-q", "-a", "-m", "back")
	if got := mustBranchNumstat(t, dir, base); got["a.txt"] != "" || got["b.txt"] != "" || got["fresh.txt"] != "2/0" {
		t.Fatalf("after HEAD moved: %v", got)
	}
}

// an edit to a file the branch renamed counts against its old name, not as a whole new file
func TestBranchNumstatKeepsACommittedRenameWhole(t *testing.T) {
	dir, base := branchCountRepo(t)
	writeFile(t, dir, "new.txt", "1\n2\n3\n4\n5\n6\n7\n8\n9\n")
	got := mustBranchNumstat(t, dir, base)
	if got["old.txt => new.txt"] != "1/0" || got["new.txt"] != "" {
		t.Fatalf("got %v, want the rename with one added line", got)
	}
}

func TestBranchNumstatFailsRatherThanCountingNothing(t *testing.T) {
	dir, base := branchCountRepo(t)
	if _, err := BranchNumstat(context.Background(), dir, "main"); err == nil {
		t.Error("a ref that can move was accepted")
	}
	if _, err := BranchNumstat(context.Background(), dir, strings.Repeat("0", 40)); err == nil {
		t.Error("a base git does not have gave no error")
	}
	if _, err := BranchNumstat(context.Background(), t.TempDir(), base); err == nil {
		t.Error("a folder that is no repository gave no error")
	}
}

func TestGetChangesListListsWithoutCounting(t *testing.T) {
	dir, base := branchCountRepo(t)
	writeFile(t, dir, "fresh.txt", "x\n")
	full, err := GetChanges(context.Background(), dir, base)
	if err != nil {
		t.Fatal(err)
	}
	list, err := GetChangesList(context.Background(), dir, base)
	if err != nil {
		t.Fatal(err)
	}
	if list.StatusZ != full.StatusZ || list.Branch != full.Branch || list.Head != full.Head {
		t.Errorf("list = %+v, want the files of %+v", list, full)
	}
	if list.Numstat != "" || full.Numstat == "" {
		t.Errorf("numstat: list %q, full %q", list.Numstat, full.Numstat)
	}
}
