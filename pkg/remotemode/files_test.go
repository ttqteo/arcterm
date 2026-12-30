// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// filesTestRepo is a repository with a.txt and sub/b.txt committed, then a.txt edited and new.txt added.
func filesTestRepo(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	write := func(name, text string) {
		full := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) {
		args = append([]string{"-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false"}, args...)
		if out, err := exec.Command("git", args...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v: %s", args, err, out)
		}
	}
	write("a.txt", "one\n")
	write("sub/b.txt", "b\n")
	git("init", "-q", "-b", "main")
	git("add", ".")
	git("commit", "-q", "-m", "first")
	write("a.txt", "two\n")
	write("new.txt", "new\n")
	return root
}

func TestRemoteFilesReadTheAgentsFolder(t *testing.T) {
	repo := filesTestRepo(t)
	a, asleep, nowhere := handTestClaude("tab-a"), agentsTestAsleep("tab-s"), handTestClaude("tab-n")
	a.Cwd, asleep.Cwd = repo, filepath.Join(repo, "sub")
	handTestEnv(t, a, asleep, nowhere)
	ctx := context.Background()

	ch, err := remoteChanges(ctx, "tab-a")
	if err != nil {
		t.Fatal(err)
	}
	if !ch.IsRepo || ch.Branch != "main" || !strings.Contains(ch.StatusZ, "a.txt") || !strings.Contains(ch.StatusZ, "new.txt") || strings.Contains(ch.StatusZ, "b.txt") {
		t.Errorf("changes %+v, want a.txt and new.txt on main", ch)
	}
	d, err := remoteDiff(ctx, "tab-a", "a.txt")
	if err != nil || !strings.Contains(d.Patch, "+two") || strings.Contains(d.Patch, "new.txt") {
		t.Errorf("diff %+v, %v, want a.txt's alone", d, err)
	}
	if d, err := remoteDiff(ctx, "tab-a", "new.txt"); err != nil || !strings.Contains(d.Patch, "+new") {
		t.Errorf("diff of an untracked file %+v, %v", d, err)
	}
	f, err := remoteFolder(ctx, "tab-a", "")
	if err != nil || !slices.Equal(f.Folders, []string{"sub"}) || !slices.Equal(f.Files, []string{"a.txt", "new.txt"}) {
		t.Errorf("folder %+v, %v", f, err)
	}
	if file, err := remoteFile(ctx, "tab-a", "sub/b.txt"); err != nil || file.Text != "b\n" || file.Missing {
		t.Errorf("file %+v, %v", file, err)
	}

	// a sleeping agent's folder is read too, and nothing outside it: the repository above holds a.txt
	if f, err := remoteFolder(ctx, "tab-s", ""); err != nil || !slices.Equal(f.Files, []string{"b.txt"}) {
		t.Errorf("a sleeping agent's folder %+v, %v", f, err)
	}
	if file, err := remoteFile(ctx, "tab-s", "../a.txt"); err != nil || !file.Missing || file.Text != "" {
		t.Errorf("a file above the folder: %+v, %v, want missing", file, err)
	}
	if f, err := remoteFolder(ctx, "tab-s", ".."); err != nil || !f.Missing {
		t.Errorf("the folder above: %+v, %v, want missing", f, err)
	}
	if d, err := remoteDiff(ctx, "tab-s", "../a.txt"); err != nil || d.Patch != "" {
		t.Errorf("a diff above the folder: %+v, %v, want none", d, err)
	}

	if _, err := remoteChanges(ctx, "tab-n"); !errors.Is(err, ErrWrongState) {
		t.Errorf("an agent with no folder known: %v, want ErrWrongState", err)
	}
	var gone *GoneError
	if _, err := remoteFolder(ctx, "tab-none", ""); !errors.As(err, &gone) {
		t.Errorf("a tab with no agent: %v, want a *GoneError", err)
	}
}

func TestHandlerFiles(t *testing.T) {
	f := handlerNewFake()
	var asked []string
	var failed error
	note := func(kind string) func(context.Context, string, string) error {
		return func(_ context.Context, tab, path string) error {
			asked = append(asked, kind+" "+tab+" "+path)
			return failed
		}
	}
	deps := f.deps()
	deps.Changes = func(ctx context.Context, tab string) (AgentChanges, error) {
		return AgentChanges{IsRepo: true, Branch: "main", StatusZ: " M a.txt\x00"}, note("changes")(ctx, tab, "")
	}
	deps.Diff = func(ctx context.Context, tab, path string) (AgentDiff, error) {
		return AgentDiff{Patch: "p"}, note("diff")(ctx, tab, path)
	}
	deps.Folder = func(ctx context.Context, tab, path string) (AgentFolder, error) {
		return AgentFolder{Folders: []string{}, Files: []string{"a.txt"}}, note("folder")(ctx, tab, path)
	}
	deps.File = func(ctx context.Context, tab, path string) (AgentFile, error) {
		return AgentFile{Text: "one\n", Size: 4}, note("file")(ctx, tab, path)
	}
	h := NewHandler(deps)
	get := func(h http.Handler, path string) *httptest.ResponseRecorder {
		return handlerDo(t, h, http.MethodGet, "/api/agents/tab-a/"+path, "", nil)
	}
	for path, want := range map[string]string{
		"changes":            `{"isrepo":true,"branch":"main","statusz":" M a.txt\u0000","numstat":""}`,
		"diff?path=a+b.txt":  `{"patch":"p"}`,
		"folder":             `{"folders":[],"files":["a.txt"]}`,
		"file?path=s%2Fa.go": `{"text":"one\n","size":4}`,
	} {
		if rec := get(h, path); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != want {
			t.Errorf("%s: got %d %s, want %s", path, rec.Code, rec.Body.String(), want)
		}
	}
	slices.Sort(asked)
	if want := []string{"changes tab-a ", "diff tab-a a b.txt", "file tab-a s/a.go", "folder tab-a "}; !slices.Equal(asked, want) {
		t.Errorf("deps got %q, want %q", asked, want)
	}
	for _, path := range []string{"diff", "file?path="} {
		if rec := get(h, path); rec.Code != http.StatusBadRequest {
			t.Errorf("%s with no path: got %d, want 400", path, rec.Code)
		}
	}
	failed = &GoneError{Reason: EndExited}
	for _, path := range []string{"changes", "folder"} {
		if rec := get(h, path); rec.Code != http.StatusGone {
			t.Errorf("%s of an agent that is gone: got %d, want 410", path, rec.Code)
		}
	}
	bare := NewHandler(f.deps())
	for _, path := range []string{"changes", "diff?path=a", "folder", "file?path=a"} {
		if rec := get(bare, path); rec.Code != http.StatusNotImplemented {
			t.Errorf("%s with no dep: got %d, want 501", path, rec.Code)
		}
	}
}
