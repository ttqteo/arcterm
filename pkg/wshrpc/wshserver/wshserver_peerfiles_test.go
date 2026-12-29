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
