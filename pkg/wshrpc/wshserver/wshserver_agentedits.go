// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentedits"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	reasonNoCwd        = "No working directory for this agent"
	reasonNoTranscript = "No transcript for this agent yet"
	reasonNotRepo      = "Not a git repository"
	reasonNoCommits    = "No commits yet"
	reasonNoEdits      = "No file edits by this agent in this repository yet"
)

type agentEditsEntry struct {
	key       string // agentEditsKey: the transcripts' sizes and mtimes
	build     string // agentEditsBuild: what B and H were built from
	editCalls int
	rtn       wshrpc.CommandGitAgentEditsRtnData
}

// How a call was answered, as its log line's cache= field.
const (
	cacheHit   = "hit"   // no transcript changed since the last answer
	cacheReuse = "reuse" // a transcript grew but its edit calls and HEAD did not: parsed again, B and H kept
	cacheMiss  = "miss"  // built B and H
)

// both maps are keyed by agentEditsSlot (cwd plus transcript path). m holds one answer per slot, so the Diff surface's
// poll rebuilds only when a transcript has grown, and two cwds asking about one transcript keep an answer each;
// building holds a lock per slot while anyone holds or waits on it, so overlapping asks (the card, the rail and the
// Cockpit at page load) wait for one build instead of each writing B and H's loose objects at once
var agentEditsCache = struct {
	sync.Mutex
	m        map[string]agentEditsEntry
	building map[string]*buildLock
}{m: map[string]agentEditsEntry{}, building: map[string]*buildLock{}}

type buildLock struct {
	sync.Mutex
	users int // holders and waiters; the last to unlock drops the lock from building
}

func agentEditsSlot(cwd, transcript string) string {
	return cwd + "\x00" + transcript
}

// lockAgentEdits takes the build lock of one slot; the caller releases it with the returned func.
func lockAgentEdits(slot string) (unlock func()) {
	agentEditsCache.Lock()
	bl := agentEditsCache.building[slot]
	if bl == nil {
		bl = &buildLock{}
		agentEditsCache.building[slot] = bl
	}
	bl.users++
	agentEditsCache.Unlock()
	bl.Lock()
	return func() {
		bl.Unlock()
		agentEditsCache.Lock()
		if bl.users--; bl.users == 0 {
			delete(agentEditsCache.building, slot)
		}
		agentEditsCache.Unlock()
	}
}

func (ws *WshServer) GitAgentEditsCommand(ctx context.Context, data wshrpc.CommandGitAgentEditsData) (*wshrpc.CommandGitAgentEditsRtnData, error) {
	start := time.Now()
	rtn, calls, cache, err := readAgentEdits(ctx, data)
	files := 0
	if rtn != nil {
		files = len(rtn.Files)
	}
	line := fmt.Sprintf("agentedits: transcript=%q calls=%d files=%d cache=%s ms=%d", data.TranscriptPath, calls, files, cache, time.Since(start).Milliseconds())
	if err != nil {
		line += fmt.Sprintf(" err=%q", err.Error())
	}
	log.Print(line)
	return rtn, err
}

func nothingToShow(reason string) *wshrpc.CommandGitAgentEditsRtnData {
	return &wshrpc.CommandGitAgentEditsRtnData{Files: []wshrpc.GitAgentEditFile{}, Reason: reason}
}

func readAgentEdits(ctx context.Context, data wshrpc.CommandGitAgentEditsData) (rtn *wshrpc.CommandGitAgentEditsRtnData, calls int, cache string, err error) {
	if data.Cwd == "" {
		return nothingToShow(reasonNoCwd), 0, cacheMiss, nil
	}
	if data.TranscriptPath == "" {
		return nothingToShow(reasonNoTranscript), 0, cacheMiss, nil
	}
	// held through the cache check, the parse and the build: a caller that waited finds the cache filled, and reads
	// the transcript's size and mtime after the build that ran ahead of it
	slot := agentEditsSlot(data.Cwd, data.TranscriptPath)
	defer lockAgentEdits(slot)()
	co, err := agentedits.CheckoutOf(ctx, data.Cwd)
	switch {
	case errors.Is(err, agentedits.ErrNotRepo):
		return nothingToShow(reasonNotRepo), 0, cacheMiss, nil
	case errors.Is(err, agentedits.ErrNoCommits):
		return nothingToShow(reasonNoCommits), 0, cacheMiss, nil
	case err != nil:
		return nil, 0, cacheMiss, err
	}
	key, err := agentEditsKey(data.Cwd, data.TranscriptPath)
	if errors.Is(err, os.ErrNotExist) {
		return nothingToShow(reasonNoTranscript), 0, cacheMiss, nil
	}
	if err != nil {
		return nil, 0, cacheMiss, err
	}
	agentEditsCache.Lock()
	e, ok := agentEditsCache.m[slot]
	agentEditsCache.Unlock()
	if ok && e.key == key {
		r := e.rtn
		return &r, e.editCalls, cacheHit, nil
	}
	l, err := agentedits.Parse(data.TranscriptPath, agentedits.FileHistoryDir(data.TranscriptPath))
	if err != nil {
		return nil, 0, cacheMiss, err
	}
	// a working agent's transcript grows every few seconds, mostly by text, reads and Bash calls: B and H only change
	// with its edit calls or with HEAD (which moves the session-start anchor), and a build spawns a dozen git
	// processes plus a full ls-tree on a case-insensitive checkout, so a grown transcript with the same build inputs
	// keeps B and H and only takes the new Bash count
	build := agentEditsBuild(co, l)
	if ok && e.build != "" && e.build == build {
		r := e.rtn
		r.BashCalls = l.BashCalls
		agentEditsCache.Lock()
		agentEditsCache.m[slot] = agentEditsEntry{key: key, build: build, editCalls: l.EditCalls, rtn: r}
		agentEditsCache.Unlock()
		return &r, l.EditCalls, cacheReuse, nil
	}
	rtn, outside, err := buildAgentEdits(ctx, data.Cwd, co, l)
	if err != nil {
		return nil, l.EditCalls, cacheMiss, err
	}
	if outside {
		// an Outside file's post-image is the working tree as it was during the build, which moves without the
		// transcript: such a build is redone whenever the transcript grows, as before
		build = ""
	}
	agentEditsCache.Lock()
	agentEditsCache.m[slot] = agentEditsEntry{key: key, build: build, editCalls: l.EditCalls, rtn: *rtn}
	agentEditsCache.Unlock()
	return rtn, l.EditCalls, cacheMiss, nil
}

// agentEditsBuild is what B and H are built from: HEAD (the anchor is the commit before the session start, or HEAD
// itself) and the log's edit calls and pre-images. The cwd is in the slot already.
func agentEditsBuild(co agentedits.Checkout, l *agentedits.Log) string {
	return co.Root + "\x00" + co.Head + "\x00" + l.Fingerprint()
}

// agentEditsKey is the request cwd plus the size and mtime of the transcript and each subagent transcript.
func agentEditsKey(cwd, transcript string) (string, error) {
	subs, err := agentedits.SubagentTranscripts(transcript)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString(cwd)
	for _, p := range append([]string{transcript}, subs...) {
		fi, err := os.Stat(p)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "\x00%s|%d|%d", p, fi.Size(), fi.ModTime().UnixNano())
	}
	return b.String(), nil
}

// buildAgentEdits replays the log and builds B and H. outside reports a file whose post-image was read from the
// working tree (an edit that could not apply), net no-ops included: the working tree can move them into the diff.
func buildAgentEdits(ctx context.Context, cwd string, co agentedits.Checkout, l *agentedits.Log) (rtn *wshrpc.CommandGitAgentEditsRtnData, outside bool, err error) {
	// CommitBefore answers "" for no anchor; HEAD then stands in for the session start
	anchor, _ := gitinfo.CommitBefore(ctx, cwd, l.SessionStart)
	if anchor == "" {
		anchor = co.Head
	}
	spell, err := agentedits.TreeSpelling(ctx, co.Root, anchor)
	if err != nil {
		return nil, false, err
	}
	base, closeBase := agentedits.BaseReader(ctx, co.Root, anchor)
	files, err := agentedits.Replay(l, co.Root, spell, base, agentedits.WorktreeReader(co.Root))
	if cerr := closeBase(); err == nil && cerr != nil {
		err = cerr
	}
	if err != nil {
		return nil, false, err
	}
	// a net no-op is in no diff of B..H, so it gets no row to flag
	var changed []agentedits.File
	for _, f := range files {
		if f.Flag == agentedits.Outside {
			outside = true
		}
		if f.PreExists != f.PostExists || string(f.Pre) != string(f.Post) {
			changed = append(changed, f)
		}
	}
	if len(changed) == 0 {
		rtn = nothingToShow(reasonNoEdits)
		rtn.BashCalls = l.BashCalls
		return rtn, outside, nil
	}
	b, h, err := agentedits.BuildCommits(ctx, co.Root, anchor, l.SessionStart, changed)
	if err != nil {
		return nil, false, err
	}
	rtn = &wshrpc.CommandGitAgentEditsRtnData{Base: b, End: h, Files: []wshrpc.GitAgentEditFile{}, BashCalls: l.BashCalls}
	for _, f := range changed {
		// the change list lists paths below the cwd only, relative to it
		if rel, ok := cutPathPrefix(f.Path, co.Prefix); ok {
			rtn.Files = append(rtn.Files, wshrpc.GitAgentEditFile{Path: rel, Flag: string(f.Flag)})
		}
	}
	return rtn, outside, nil
}

// cutPathPrefix strips a repo-relative directory prefix, case-insensitively where the filesystem is.
func cutPathPrefix(p, prefix string) (string, bool) {
	if len(p) < len(prefix) {
		return "", false
	}
	head := p[:len(prefix)]
	if head == prefix || (runtime.GOOS == "windows" && strings.EqualFold(head, prefix)) {
		return p[len(prefix):], true
	}
	return "", false
}
