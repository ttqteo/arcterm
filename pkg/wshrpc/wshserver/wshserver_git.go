// pkg/wshrpc/wshserver/wshserver_git.go
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"log"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func (ws *WshServer) GitHistoryCommand(ctx context.Context, data wshrpc.CommandGitHistoryData) (*wshrpc.CommandGitHistoryRtnData, error) {
	h, err := gitinfo.HistoryLog(ctx, data.Cwd, gitinfo.HistoryOpts{
		Ref:    data.Ref,
		Skip:   data.Skip,
		Limit:  data.Limit,
		Author: data.Author,
		Grep:   data.Grep,
		Path:   data.Path,
		Body:   data.Body,
	})
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitHistoryRtnData{Commits: h.Commits, Head: h.Head, IsRepo: h.IsRepo, Failure: h.Failure}, nil
}

func (ws *WshServer) GitDivergenceCommand(ctx context.Context, data wshrpc.CommandGitDivergenceData) (*wshrpc.CommandGitDivergenceRtnData, error) {
	d, err := gitinfo.GetDivergence(ctx, data.Cwd, data.Base, data.Head)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitDivergenceRtnData{
		Ahead: d.Ahead, Behind: d.Behind, MergeBase: d.MergeBase, MergeBaseTs: d.MergeBaseTs, IsRepo: d.IsRepo,
	}, nil
}

func (ws *WshServer) GitCommitChangesCommand(ctx context.Context, data wshrpc.CommandGitCommitChangesData) (*wshrpc.CommandGitCommitChangesRtnData, error) {
	ch, err := gitinfo.CommitChanges(ctx, data.Cwd, data.Hash)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitCommitChangesRtnData{StatusZ: ch.StatusZ, Numstat: ch.Numstat, IsRepo: ch.IsRepo}, nil
}

func (ws *WshServer) GitCompareChangesCommand(ctx context.Context, data wshrpc.CommandGitCompareChangesData) (*wshrpc.CommandGitCompareChangesRtnData, error) {
	ch, err := gitinfo.CompareChanges(ctx, data.Cwd, data.Base, data.Head, data.Tips)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitCompareChangesRtnData{StatusZ: ch.StatusZ, Numstat: ch.Numstat, IsRepo: ch.IsRepo}, nil
}

func (ws *WshServer) GitListFilesCommand(ctx context.Context, data wshrpc.CommandGitListFilesData) (*wshrpc.CommandGitListFilesRtnData, error) {
	if data.Cached {
		fl := gitinfo.KeptListing(listCacheDir(), data.Cwd)
		if fl == nil {
			return &wshrpc.CommandGitListFilesRtnData{}, nil
		}
		return &wshrpc.CommandGitListFilesRtnData{Files: fl.Paths, Ignored: fl.Ignored, IsRepo: true, Truncated: fl.Truncated, Cached: true}, nil
	}
	fl, err := gitinfo.ListFiles(ctx, data.Cwd)
	if err == nil && fl.IsRepo {
		gitinfo.KeepListing(listCacheDir(), data.Cwd, fl)
	}
	if err == nil && !fl.IsRepo && data.AllowPlain {
		fl, err = gitinfo.WalkFiles(ctx, data.Cwd)
	}
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitListFilesRtnData{Files: fl.Paths, Ignored: fl.Ignored, IsRepo: fl.IsRepo, Truncated: fl.Truncated}, nil
}

// where the last git listing of each folder is kept between launches
func listCacheDir() string {
	return filepath.Join(wavebase.GetWaveDataDir(), "listcache")
}

func (ws *WshServer) GitListIgnoredDirCommand(ctx context.Context, data wshrpc.CommandGitListIgnoredDirData) (*wshrpc.CommandGitListIgnoredDirRtnData, error) {
	entries, err := gitinfo.ListIgnoredDir(data.Cwd, data.Dir)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitListIgnoredDirRtnData{Entries: entries}, nil
}

func (ws *WshServer) GitListWorktreesCommand(ctx context.Context, data wshrpc.CommandGitListWorktreesData) (*wshrpc.CommandGitListWorktreesRtnData, error) {
	wts, err := gitinfo.ListWorktrees(ctx, data.Cwd)
	if err != nil {
		return nil, err
	}
	if data.Status {
		wts = gitinfo.WorktreeStatuses(ctx, wts)
	}
	out := make([]wshrpc.GitWorktree, 0, len(wts))
	for _, wt := range wts {
		out = append(out, wshrpc.GitWorktree{
			Path: wt.Path, Branch: wt.Branch, IsMain: wt.IsMain,
			Head: wt.Head, Changed: wt.Changed, Ahead: wt.Ahead, Behind: wt.Behind, HasBase: wt.HasBase, Error: wt.Error,
		})
	}
	return &wshrpc.CommandGitListWorktreesRtnData{Worktrees: out}, nil
}

func (ws *WshServer) GitGrepCommand(ctx context.Context, data wshrpc.CommandGitGrepData) (*wshrpc.CommandGitGrepRtnData, error) {
	opts := gitinfo.GrepOpts{
		Regex:         data.Regex,
		WholeWord:     data.WholeWord,
		CaseSensitive: data.CaseSensitive,
		Include:       data.Include,
		Exclude:       data.Exclude,
	}
	grep := gitinfo.Grep
	if data.AllowPlain && !gitinfo.IsWorkTree(ctx, data.Cwd) {
		grep = gitinfo.ScanGrep
	}
	res, err := grep(ctx, data.Cwd, data.Query, opts)
	if err != nil {
		return nil, err
	}
	matches := make([]wshrpc.GitGrepMatch, 0, len(res.Matches))
	for _, m := range res.Matches {
		matches = append(matches, wshrpc.GitGrepMatch{Path: m.Path, Line: m.Line, Text: m.Text})
	}
	return &wshrpc.CommandGitGrepRtnData{
		Matches: matches, Truncated: res.Truncated, InvalidPattern: res.InvalidPattern,
	}, nil
}

func (ws *WshServer) GitFileAtRefCommand(ctx context.Context, data wshrpc.CommandGitFileAtRefData) (*wshrpc.CommandGitFileAtRefRtnData, error) {
	read := gitinfo.FileAtRef
	if data.Worktree {
		// the "after" side of a live diff: the file on disk, Ref ignored
		read = func(ctx context.Context, cwd, _, path string, maxBytes int64) (*gitinfo.FileContent, error) {
			return gitinfo.FileInWorktree(ctx, cwd, path, maxBytes)
		}
	}
	ref := data.Ref
	var commit, subject string
	if data.LastChange && !data.Worktree {
		commit, subject, _ = gitinfo.LastChange(ctx, data.Cwd, data.Path)
		if commit == "" {
			// no commit changed it: nothing to show the side before of
			return &wshrpc.CommandGitFileAtRefRtnData{IsRepo: true}, nil
		}
		// the side before that commit; a file it added has none, which reads as Missing
		ref = commit + "^"
	}
	fc, err := read(ctx, data.Cwd, ref, data.Path, data.MaxBytes)
	if err != nil {
		return nil, err
	}
	rtn := &wshrpc.CommandGitFileAtRefRtnData{
		Content: fc.Content, Binary: fc.Binary, Missing: fc.Missing,
		TooLarge: fc.TooLarge, Size: fc.Size, IsRepo: fc.IsRepo,
		Commit: commit, Subject: subject,
	}
	if data.Raw && fc.Binary {
		rtn.Data64 = base64.StdEncoding.EncodeToString(fc.Data)
	}
	return rtn, nil
}

func (ws *WshServer) GitReviewPatchCommand(ctx context.Context, data wshrpc.CommandGitReviewPatchData) (*wshrpc.CommandGitReviewPatchRtnData, error) {
	review := gitinfo.ReviewPatch
	if data.End != "" && data.Hash == "" {
		end := data.End
		review = func(ctx context.Context, cwd, _, base string, maxBytes int64) (*gitinfo.ReviewPatchResult, error) {
			return gitinfo.ReviewPatchTo(ctx, cwd, base, end, maxBytes)
		}
	}
	r, err := review(ctx, data.Cwd, data.Hash, data.Base, data.MaxBytes)
	if err != nil {
		return nil, err
	}
	files := r.Files
	if files == nil {
		files = []gitinfo.ReviewPatchFile{} // `files` is never null on the wire: a clean tree is an empty list
	}
	return &wshrpc.CommandGitReviewPatchRtnData{IsRepo: r.IsRepo, Files: files}, nil
}

func (ws *WshServer) GitPatchCommand(ctx context.Context, data wshrpc.CommandGitPatchData) (*wshrpc.CommandGitPatchRtnData, error) {
	p, err := gitinfo.GetPatch(ctx, data.Cwd, data.Ref, data.End, data.Path, data.IgnoreWs)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitPatchRtnData{Patch: p.Patch, IsRepo: p.IsRepo, Truncated: p.Truncated}, nil
}

func (ws *WshServer) GitFetchCommand(ctx context.Context, data wshrpc.CommandGitFetchData) (*wshrpc.CommandGitFetchRtnData, error) {
	r, err := gitinfo.Fetch(ctx, data.Cwd, data.Remote)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitFetchRtnData{FetchedAt: r.FetchedAt, Failure: r.Failure, IsRepo: r.IsRepo}, nil
}

func (ws *WshServer) GitCommitCommand(ctx context.Context, data wshrpc.CommandGitCommitData) (*wshrpc.CommandGitCommitRtnData, error) {
	r, err := gitinfo.Commit(ctx, data.Cwd, data.Message, data.Paths, data.Amend)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitCommitRtnData{Hash: r.Hash, Failure: r.Failure}, nil
}

func (ws *WshServer) GitBranchCountsCommand(ctx context.Context, data wshrpc.CommandGitBranchCountsData) (*wshrpc.CommandGitBranchCountsRtnData, error) {
	numstat, err := gitinfo.BranchNumstat(ctx, data.Cwd, data.Ref)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitBranchCountsRtnData{Numstat: numstat}, nil
}

func (ws *WshServer) GitCommitMessageCommand(ctx context.Context, data wshrpc.CommandGitCommitMessageData) (*wshrpc.CommandGitCommitMessageRtnData, error) {
	msg, err := gitinfo.CommitMessage(ctx, data.Cwd, data.Ref)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitCommitMessageRtnData{Message: msg}, nil
}

func (ws *WshServer) GitPullCommand(ctx context.Context, data wshrpc.CommandGitSyncData) (*wshrpc.CommandGitSyncRtnData, error) {
	r, err := gitinfo.Pull(ctx, data.Cwd)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitSyncRtnData{Moved: r.Moved, Branch: r.Branch, Failure: r.Failure}, nil
}

func (ws *WshServer) GitPushCommand(ctx context.Context, data wshrpc.CommandGitSyncData) (*wshrpc.CommandGitSyncRtnData, error) {
	r, err := gitinfo.Push(ctx, data.Cwd)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGitSyncRtnData{Moved: r.Moved, Branch: r.Branch, Failure: r.Failure}, nil
}

func (ws *WshServer) GitBlameCommand(ctx context.Context, data wshrpc.CommandGitBlameData) (*wshrpc.CommandGitBlameRtnData, error) {
	b, err := gitinfo.Blame(ctx, data.Cwd, data.Path)
	if err != nil {
		return nil, err
	}
	hunks := make([]wshrpc.GitBlameHunk, 0, len(b.Hunks))
	var shas []string
	seen := map[string]bool{}
	for _, h := range b.Hunks {
		hunks = append(hunks, wshrpc.GitBlameHunk{
			Start: h.Start, Lines: h.Lines, Sha: h.Sha,
			Author: h.Author, AuthorTime: h.AuthorTime, Subject: h.Subject,
		})
		if !seen[h.Sha] && strings.Trim(h.Sha, "0") != "" {
			seen[h.Sha] = true
			shas = append(shas, h.Sha)
		}
	}
	rtn := &wshrpc.CommandGitBlameRtnData{Hunks: hunks, IsRepo: b.IsRepo, Untracked: b.Untracked}
	if len(shas) > 0 {
		// blame without a run link is still a full answer
		runs, err := runsForCommits(ctx, data.Cwd, shas)
		if err != nil {
			log.Printf("blame %s: crediting runs: %v", data.Path, err)
		}
		rtn.Runs = runs
	}
	return rtn, nil
}
