// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// peerFileMax bounds one file's text sent to another machine.
const peerFileMax = 512 << 10

// PeerFiles is peer.FilesHook: another machine reads, never writes, the folder a live agent here works in. The folder is
// the one this machine has for the agent, so a request cannot name another.
func PeerFiles(ctx context.Context, req peer.FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), req.Tab)
	if err != nil {
		return nil, err
	}
	if target.Cwd == "" {
		return nil, errors.New("its folder is not known yet")
	}
	out := &wshrpc.CommandPeerAgentsFilesRtnData{Cwd: target.Cwd}
	switch req.What {
	case wshrpc.PeerFiles_Changes:
		out.Changes, out.Patch, err = peerChanges(ctx, target)
	case wshrpc.PeerFiles_List:
		out.List, err = WshServerImpl.GitListFilesCommand(ctx, wshrpc.CommandGitListFilesData{Cwd: target.Cwd, AllowPlain: true})
		if err == nil {
			out.List.Ignored = nil // the page lists what git tracks or would
		}
	case wshrpc.PeerFiles_File:
		out.File, err = peerFile(ctx, target.Cwd, req.Path)
	default:
		return nil, fmt.Errorf("unknown read %q", req.What)
	}
	if err != nil {
		return nil, err
	}
	return out, nil
}

// peerChanges is what the agent's own rail lists here: a Claude agent's own edits, any other agent's uncommitted changes.
func peerChanges(ctx context.Context, row *agentRow) (*wshrpc.CommandGitChangesRtnData, *wshrpc.CommandGitPatchRtnData, error) {
	read := wshrpc.CommandGitChangesData{Cwd: row.Cwd}
	if row.Harness == "claude" {
		tpath, err := agentTranscriptPath(ctx, row)
		if err != nil {
			return nil, nil, err
		}
		edits, err := WshServerImpl.GitAgentEditsCommand(ctx, wshrpc.CommandGitAgentEditsData{Cwd: row.Cwd, TranscriptPath: tpath})
		if err != nil {
			return nil, nil, err
		}
		if edits.Base == "" {
			ch, err := WshServerImpl.GitChangesCommand(ctx, read)
			if err != nil {
				return nil, nil, err
			}
			ch.StatusZ, ch.Numstat, ch.NumstatError = "", "", "" // the checkout's changes are not the agent's
			return ch, &wshrpc.CommandGitPatchRtnData{IsRepo: ch.IsRepo}, nil
		}
		read.Ref, read.End = edits.Base, edits.End
	}
	ch, err := WshServerImpl.GitChangesCommand(ctx, read)
	if err != nil {
		return nil, nil, err
	}
	patch, err := WshServerImpl.GitPatchCommand(ctx, wshrpc.CommandGitPatchData{Cwd: row.Cwd, Ref: read.Ref, End: read.End})
	if err != nil {
		return nil, nil, err
	}
	return ch, patch, nil
}

// peerFile reads one file under cwd. A path that leaves it, by .. or through a link, reads as missing.
func peerFile(ctx context.Context, cwd, path string) (*wshrpc.CommandGitFileAtRefRtnData, error) {
	missing := &wshrpc.CommandGitFileAtRefRtnData{IsRepo: true, Missing: true}
	local := filepath.FromSlash(path)
	if !filepath.IsLocal(local) {
		return missing, nil
	}
	root, err := filepath.EvalSymlinks(cwd)
	if err != nil {
		return nil, err
	}
	real, err := filepath.EvalSymlinks(filepath.Join(root, local))
	if err != nil {
		return missing, nil
	}
	if rel, err := filepath.Rel(root, real); err != nil || !filepath.IsLocal(rel) {
		return missing, nil
	}
	fc, err := gitinfo.ReadLocalFile(real, peerFileMax)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitFileAtRefRtnData{Content: fc.Content, Binary: fc.Binary, Missing: fc.Missing,
		TooLarge: fc.TooLarge, Size: fc.Size, IsRepo: true}, nil
}

func (ws *WshServer) PeerAgentsFilesCommand(ctx context.Context, data wshrpc.CommandPeerAgentsFilesData) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
	return peer.FilesFn(ctx, data.Machine, peer.FilesRequest{Tab: data.Tab, What: data.What, Path: data.Path})
}
