// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// peerFilesAgent puts agent A at work in repo with a transcript that names one edit of a.txt.
func peerFilesAgent(t *testing.T, repo, harness string) {
	t.Helper()
	facts := threeAgents()
	st := &facts.Tabs[0].Status // agent A
	st.Cwd, st.Agent, st.TranscriptPath = repo, harness, editsTranscript(t)
	appendTranscript(t, st.TranscriptPath, transcriptLines(t, repo, []transcriptCall{
		{"Edit", map[string]any{"file_path": filepath.Join(repo, "a.txt"), "old_string": "one", "new_string": "two"}},
	}))
	scriptAgents(t, facts)
}

func writeIn(t *testing.T, dir, name, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestPeerFilesChangesAreTheAgentsOwn(t *testing.T) {
	repo := editsRepo(t, map[string]string{"a.txt": "one\n", "b.txt": "b\n"})
	writeIn(t, repo, "a.txt", "two\n")
	writeIn(t, repo, "b.txt", "someone else\n")
	peerFilesAgent(t, repo, "claude")
	out, err := PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: wshrpc.PeerFiles_Changes})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.Changes.StatusZ, "a.txt") || strings.Contains(out.Changes.StatusZ, "b.txt") {
		t.Errorf("status %q, want a.txt alone", out.Changes.StatusZ)
	}
	if !strings.Contains(out.Patch.Patch, "+two") || strings.Contains(out.Patch.Patch, "someone else") {
		t.Errorf("patch %q, want a.txt's edit alone", out.Patch.Patch)
	}

	peerFilesAgent(t, repo, "pi")
	out, err = PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: wshrpc.PeerFiles_Changes})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.Changes.StatusZ, "b.txt") {
		t.Errorf("another harness reads the checkout's changes, got %q", out.Changes.StatusZ)
	}
}

func TestPeerFilesStayInsideTheFolder(t *testing.T) {
	repo := editsRepo(t, map[string]string{"a.txt": "one\n"})
	outside := t.TempDir()
	writeIn(t, outside, "secret.txt", "secret")
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(repo, "link.txt")); err != nil {
		t.Skip("no symlinks here:", err)
	}
	peerFilesAgent(t, repo, "claude")
	list, err := PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: wshrpc.PeerFiles_List})
	if err != nil || !slices.Contains(list.List.Files, "a.txt") {
		t.Fatalf("list %+v, %v", list, err)
	}
	read := func(path string) *wshrpc.CommandGitFileAtRefRtnData {
		out, err := PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: wshrpc.PeerFiles_File, Path: path})
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		return out.File
	}
	if f := read("a.txt"); f.Content != "one\n" {
		t.Errorf("a.txt = %+v", f)
	}
	for _, path := range []string{"link.txt", "../" + filepath.Base(outside) + "/secret.txt", filepath.Join(outside, "secret.txt"), "", "gone.txt"} {
		if f := read(path); !f.Missing || f.Content != "" {
			t.Errorf("%q = %+v, want missing", path, f)
		}
	}
	if _, err := PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: "write"}); err == nil {
		t.Error("an unknown read was answered")
	}
}

func TestPeerFilesListIgnoredEntriesAndOpenThem(t *testing.T) {
	repo := editsRepo(t, map[string]string{"a.txt": "one\n", ".gitignore": "local/\n*.log\n"})
	if err := os.MkdirAll(filepath.Join(repo, "local", "deep"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeIn(t, repo, "run.log", "log")
	writeIn(t, repo, "local/page.html", "<p>hi</p>")
	writeIn(t, repo, "local/deep/b.txt", "b")
	peerFilesAgent(t, repo, "claude")
	ask := func(what, path string) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
		return PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: what, Path: path})
	}
	list, err := ask(wshrpc.PeerFiles_List, "")
	if err != nil {
		t.Fatal(err)
	}
	// a folder ignored as a whole is one entry, whatever it holds
	if want := []string{"local/", "run.log"}; !slices.Equal(list.List.Ignored, want) {
		t.Errorf("ignored %v, want %v", list.List.Ignored, want)
	}
	dir, err := ask(wshrpc.PeerFiles_Dir, "local")
	if want := []string{"local/deep/", "local/page.html"}; err != nil || !slices.Equal(dir.Dir, want) {
		t.Errorf("dir %+v, %v, want %v", dir, err, want)
	}
	for _, path := range []string{"", "..", "gone", "a.txt", t.TempDir()} {
		if out, err := ask(wshrpc.PeerFiles_Dir, path); err == nil {
			t.Errorf("dir %q = %v, want an error", path, out.Dir)
		}
	}
}

func TestPeerFilesSendAWholeFile(t *testing.T) {
	repo := editsRepo(t, map[string]string{"a.txt": "one\n"})
	big := strings.Repeat("x", peerFileMax+1)
	writeIn(t, repo, "big.html", big)
	writeIn(t, repo, "bin", "a\x00b")
	writeIn(t, repo, "empty", "")
	peerFilesAgent(t, repo, "claude")
	raw := func(path string) ([]byte, error) {
		out, err := PeerFiles(context.Background(), peer.FilesRequest{Tab: agentsTabA, What: wshrpc.PeerFiles_Raw, Path: path})
		if err != nil {
			return nil, err
		}
		return out.Raw, nil
	}
	for path, want := range map[string]string{"big.html": big, "bin": "a\x00b", "empty": ""} {
		if got, err := raw(path); err != nil || string(got) != want {
			t.Errorf("%s: %d bytes, %v, want %d", path, len(got), err, len(want))
		}
	}
	for _, path := range []string{"gone", "../x", ""} {
		if _, err := raw(path); err == nil {
			t.Errorf("%q was sent", path)
		}
	}
	if err := os.Truncate(filepath.Join(repo, "big.html"), peerRawMax+1); err != nil {
		t.Fatal(err)
	}
	if _, err := raw("big.html"); err == nil || !strings.Contains(err.Error(), "10 MB") {
		t.Errorf("a file past the cap: %v", err)
	}
}

func TestPeerDownloadKeepsWhatIsThere(t *testing.T) {
	home := t.TempDir()
	prevFiles, prevDir := peer.FilesFn, downloadsDir
	t.Cleanup(func() { peer.FilesFn, downloadsDir = prevFiles, prevDir })
	downloadsDir = func() string { return filepath.Join(home, "Downloads") }
	var got peer.FilesRequest
	peer.FilesFn = func(_ context.Context, machine string, req peer.FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
		got = req
		return &wshrpc.CommandPeerAgentsFilesRtnData{Raw: []byte("from " + machine)}, nil
	}
	get := func(path string) string {
		out, err := WshServerImpl.PeerAgentsDownloadCommand(context.Background(), wshrpc.CommandPeerAgentsDownloadData{Machine: "mac", Tab: "t1", Path: path})
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		if text, err := os.ReadFile(out.Path); err != nil || string(text) != "from mac" {
			t.Errorf("%s holds %q, %v", out.Path, text, err)
		}
		rel, _ := filepath.Rel(home, out.Path)
		return filepath.ToSlash(rel)
	}
	for _, c := range [][2]string{
		{"local/page.html", "Downloads/page.html"},
		{"other/page.html", "Downloads/page (1).html"},
		{"page.html", "Downloads/page (2).html"},
		{".env", "Downloads/.env"},
		{"x/.env", "Downloads/.env (1)"},
		{"a/b:c?.txt", "Downloads/b_c_.txt"},
	} {
		if name := get(c[0]); name != c[1] {
			t.Errorf("%s was saved as %s, want %s", c[0], name, c[1])
		}
	}
	if want := (peer.FilesRequest{Tab: "t1", What: wshrpc.PeerFiles_Raw, Path: "a/b:c?.txt"}); got != want {
		t.Errorf("asked %+v, want %+v", got, want)
	}
	for _, path := range []string{"", "..", "a/..", "/"} {
		if _, err := WshServerImpl.PeerAgentsDownloadCommand(context.Background(), wshrpc.CommandPeerAgentsDownloadData{Machine: "mac", Tab: "t1", Path: path}); err == nil {
			t.Errorf("%q was saved", path)
		}
	}
}
