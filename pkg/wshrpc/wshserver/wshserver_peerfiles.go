// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// peerFileMax bounds one file's text sent to another machine, and peerRawMax a file sent whole for a download: base64 in
// the answer, it has to stay under the 16 MB a peer reads (pkg/peer maxAnswer).
const (
	peerFileMax = 512 << 10
	peerRawMax  = 10 << 20
)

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
	case wshrpc.PeerFiles_Dir:
		out.Dir, err = peerDir(target.Cwd, req.Path)
	case wshrpc.PeerFiles_File:
		out.File, err = peerFile(target.Cwd, req.Path)
	case wshrpc.PeerFiles_Raw:
		out.Raw, err = peerRaw(target.Cwd, req.Path)
	default:
		return nil, peer.UnknownRead(req.What)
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

// peerDir lists one level of a folder under cwd. Like a file, one that leaves cwd is not there.
func peerDir(cwd, dir string) ([]string, error) {
	if _, ok, err := gitinfo.ResolveUnder(cwd, dir); err != nil {
		return nil, err
	} else if !ok || dir == "" {
		return nil, fmt.Errorf("there is no folder %q", dir)
	}
	return gitinfo.ListIgnoredDir(cwd, dir)
}

// readPeerFile reads one file under cwd. A path that leaves it, by .. or through a link, reads as missing.
func readPeerFile(cwd, file string, maxBytes int64) (*gitinfo.FileContent, error) {
	real, ok, err := gitinfo.ResolveUnder(cwd, file)
	if err != nil {
		return nil, err
	}
	if !ok {
		return &gitinfo.FileContent{IsRepo: true, Missing: true}, nil
	}
	return gitinfo.ReadLocalFile(real, maxBytes)
}

func peerFile(cwd, file string) (*wshrpc.CommandGitFileAtRefRtnData, error) {
	fc, err := readPeerFile(cwd, file, peerFileMax)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitFileAtRefRtnData{Content: fc.Content, Binary: fc.Binary, Missing: fc.Missing,
		TooLarge: fc.TooLarge, Size: fc.Size, IsRepo: true}, nil
}

// peerRaw is a file's bytes, whatever it holds.
func peerRaw(cwd, file string) ([]byte, error) {
	fc, err := readPeerFile(cwd, file, peerRawMax)
	switch {
	case err != nil:
		return nil, err
	case fc.Missing:
		return nil, fmt.Errorf("there is no file %q in the agent's folder", file)
	case fc.TooLarge:
		return nil, fmt.Errorf("the file is %.1f MB, and a download takes at most %d MB", float64(fc.Size)/(1<<20), peerRawMax>>20)
	case fc.Binary:
		return fc.Data, nil
	}
	return []byte(fc.Content), nil
}

func (ws *WshServer) PeerAgentsFilesCommand(ctx context.Context, data wshrpc.CommandPeerAgentsFilesData) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
	return peer.FilesFn(ctx, data.Machine, peer.FilesRequest{Tab: data.Tab, What: data.What, Path: data.Path})
}

// downloadsDir is where a file of another machine is saved (a var for tests).
var downloadsDir = func() string { return filepath.Join(wavebase.GetHomeDir(), "Downloads") }

// PeerAgentsDownloadCommand copies a file of another machine's agent into Downloads. Nothing there is overwritten: a name
// taken gets " (1)", as a browser's download does.
func (ws *WshServer) PeerAgentsDownloadCommand(ctx context.Context, data wshrpc.CommandPeerAgentsDownloadData) (*wshrpc.CommandPeerAgentsDownloadRtnData, error) {
	name := downloadName(data.Path)
	if name == "" {
		return nil, fmt.Errorf("%q names no file", data.Path)
	}
	got, err := peer.FilesFn(ctx, data.Machine, peer.FilesRequest{Tab: data.Tab, What: wshrpc.PeerFiles_Raw, Path: data.Path})
	if err != nil {
		return nil, err
	}
	dir := downloadsDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	saved, err := saveNew(dir, name, got.Raw)
	if err != nil {
		return nil, fmt.Errorf("could not save to Downloads: %w", err)
	}
	return &wshrpc.CommandPeerAgentsDownloadRtnData{Path: saved}, nil
}

// downloadName is the file's own name in a path written with forward slashes, without what Windows takes in no name; ""
// for a path that ends in none.
func downloadName(file string) string {
	name := path.Base(file)
	if name == "." || name == ".." || name == "/" {
		return ""
	}
	return strings.Map(func(r rune) rune {
		if r < ' ' || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, name)
}

// saveNew writes a file that was not there before, under the first free name.
func saveNew(dir, name string, data []byte) (string, error) {
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	if stem == "" { // a dot file is all name
		stem, ext = name, ""
	}
	for n := 0; ; n++ {
		if n > 0 {
			name = fmt.Sprintf("%s (%d)%s", stem, n, ext)
		}
		abs := filepath.Join(dir, name)
		f, err := os.OpenFile(abs, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if errors.Is(err, os.ErrExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		_, err = f.Write(data)
		if err = errors.Join(err, f.Close()); err != nil {
			os.Remove(abs)
			return "", err
		}
		return abs, nil
	}
}
