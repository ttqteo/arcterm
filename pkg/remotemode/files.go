// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"fmt"
	"path/filepath"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
)

// What the phone reads of the folder an agent works in, each piece when the page asks for it. Nothing here writes, and
// the folder is the one the roster has for the agent, so a request cannot name another.

// remoteFileMax bounds one file's text.
const remoteFileMax = 512 << 10

// AgentChanges is what is not committed in the agent's folder, as git prints it: StatusZ is `status --porcelain -z` and
// Numstat `diff --numstat`, which the page parses with the desk's own code. NoCounts is set when git could not count
// the lines.
type AgentChanges struct {
	IsRepo   bool   `json:"isrepo"`
	Branch   string `json:"branch"`
	StatusZ  string `json:"statusz"`
	Numstat  string `json:"numstat"`
	NoCounts bool   `json:"nocounts,omitempty"`
}

// AgentDiff is one file's unified patch. TooLarge is one over the cap, which has none.
type AgentDiff struct {
	Patch    string `json:"patch"`
	TooLarge bool   `json:"toolarge,omitempty"`
}

// AgentFolder is one level of the agent's folder: bare names, in order. Ignored counts the entries git ignores, which
// are left out.
type AgentFolder struct {
	Folders   []string `json:"folders"`
	Files     []string `json:"files"`
	Ignored   int      `json:"ignored,omitempty"`
	Truncated bool     `json:"truncated,omitempty"`
	Missing   bool     `json:"missing,omitempty"`
}

// AgentFile is one file's text, or why it has none.
type AgentFile struct {
	Text     string `json:"text"`
	Size     int64  `json:"size"`
	Binary   bool   `json:"binary,omitempty"`
	TooLarge bool   `json:"toolarge,omitempty"`
	Missing  bool   `json:"missing,omitempty"`
}

// agentCwd is the folder of the agent in tab, with lookupAgent's errors.
func agentCwd(ctx context.Context, tab string) (string, error) {
	a, _, err := lookupAgent(ctx, tab)
	if err != nil {
		return "", err
	}
	if a.Cwd == "" {
		return "", fmt.Errorf("%w: its folder is not known yet", ErrWrongState)
	}
	return a.Cwd, nil
}

func remoteChanges(ctx context.Context, tab string) (AgentChanges, error) {
	cwd, err := agentCwd(ctx, tab)
	if err != nil {
		return AgentChanges{}, err
	}
	ch, err := gitinfo.GetChanges(ctx, cwd, "")
	if err != nil {
		return AgentChanges{}, fmt.Errorf("read the changes: %w", err)
	}
	return AgentChanges{IsRepo: ch.IsRepo, Branch: ch.Branch, StatusZ: ch.StatusZ, Numstat: ch.Numstat, NoCounts: ch.NumstatError != ""}, nil
}

func remoteDiff(ctx context.Context, tab, path string) (AgentDiff, error) {
	cwd, err := agentCwd(ctx, tab)
	if err != nil {
		return AgentDiff{}, err
	}
	if !filepath.IsLocal(filepath.FromSlash(path)) {
		return AgentDiff{}, nil // a file outside the folder is no change of it
	}
	p, err := gitinfo.GetPatch(ctx, cwd, "", "", path, false)
	if err != nil {
		return AgentDiff{}, fmt.Errorf("read the diff: %w", err)
	}
	return AgentDiff{Patch: p.Patch, TooLarge: p.Truncated}, nil
}

func remoteFolder(ctx context.Context, tab, path string) (AgentFolder, error) {
	cwd, err := agentCwd(ctx, tab)
	if err != nil {
		return AgentFolder{}, err
	}
	f, err := gitinfo.ListFolder(ctx, cwd, path)
	if err != nil {
		return AgentFolder{}, fmt.Errorf("read the folder: %w", err)
	}
	return AgentFolder{Folders: f.Folders, Files: f.Files, Ignored: f.Ignored, Truncated: f.Truncated, Missing: f.Missing}, nil
}

func remoteFile(ctx context.Context, tab, path string) (AgentFile, error) {
	cwd, err := agentCwd(ctx, tab)
	if err != nil {
		return AgentFile{}, err
	}
	real, ok, err := gitinfo.ResolveUnder(cwd, path)
	if err != nil {
		return AgentFile{}, fmt.Errorf("read the file: %w", err)
	}
	if !ok {
		return AgentFile{Missing: true}, nil
	}
	f, err := gitinfo.ReadLocalFile(real, remoteFileMax)
	if err != nil {
		return AgentFile{}, fmt.Errorf("read the file: %w", err)
	}
	return AgentFile{Text: f.Content, Size: f.Size, Binary: f.Binary, TooLarge: f.TooLarge, Missing: f.Missing}, nil
}
