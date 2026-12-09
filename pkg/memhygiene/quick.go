// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// errQuickNothing ends a pass's Update that found nothing to change, so it writes and publishes nothing.
var errQuickNothing = errors.New("memhygiene: the code-only pass changed nothing")

// QuickCheck is the code-only pass: it re-reads a project's memory and evidence, with no model call, and brings the
// open Reviews up to date, the lint Reviews above all, so the Setup badge counts what is wrong now. It leaves what
// the judge proposed and everything else a check stores (decided changes, agent proposals, Seen, NextCheckAt,
// CheckedAt) as they are. It does nothing, and returns nil, for a project that isn't registered, that discovery
// skips, that shares its memory folder with another project (its check proposes the split first), or that is being
// checked or fixed. A session start runs it (NoteSessionStart), as does the end of a Fix all.
func QuickCheck(project string) error {
	registry := registryFn()
	if _, ok := registry[project]; !ok {
		return nil
	}
	claudeHome := claudeHomeFn()
	var r Resolved
	for _, res := range Discover(registry, claudeHome) {
		if res.Project == project {
			r = res
		}
	}
	// Skip and SharedWith come from discovery, not the state: the state's copy is as old as the last check
	if r.Project == "" || r.Skip != "" || len(r.SharedWith) > 0 {
		return nil
	}
	prev, err := Load(project)
	if err != nil {
		return err
	}
	if quickBusy(prev) {
		return nil
	}
	inv, err := checkInventory(r.Folder, r, DefaultBranch(r.Path))
	if err != nil {
		return err
	}
	docs := InstructionDocs(r.Path, claudeHome)
	now := time.Now()
	_, err = Update(project, func(st *State) error {
		// a check or a fix may have started while the inventory was read
		if quickBusy(st) {
			return errQuickNothing
		}
		fresh := ReviewChanges(inv, st.Changes, true, now, docs, st.Seen, st.LintKept)
		merged := quickMerge(st.Changes, fresh, inv.Folder)
		same, err := quickSame(st.Changes, merged)
		if err != nil {
			return err
		}
		if same {
			return errQuickNothing
		}
		st.Changes = merged
		return nil
	})
	if errors.Is(err, errQuickNothing) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("memory hygiene: code-only pass on %s: %w", project, err)
	}
	return nil
}

func quickBusy(st *State) bool {
	return st.Checking || st.Fixing != nil
}

// quickSame reports whether two change lists store the same: compared as the state file writes them, where a nil
// slice and an empty one are not two different lists.
func quickSame(a, b []wshrpc.MemChange) (bool, error) {
	if len(a) == 0 && len(b) == 0 {
		return true, nil
	}
	ja, err := json.Marshal(a)
	if err != nil {
		return false, fmt.Errorf("memory hygiene: comparing changes: %w", err)
	}
	jb, err := json.Marshal(b)
	if err != nil {
		return false, fmt.Errorf("memory hygiene: comparing changes: %w", err)
	}
	return bytes.Equal(ja, jb), nil
}

// quickReviewPath is the memory path of a Review, "" for one that doesn't name exactly one memory.
func quickReviewPath(c wshrpc.MemChange) string {
	if len(c.Op.Memories) != 1 {
		return ""
	}
	return strings.ToLower(filepath.Join(c.Op.Folder, c.Op.Memories[0]))
}

// quickMerge brings the open Reviews of folder up to date with the fresh ones, matching by memory, and touches no
// other change. Open means Pending: open or conflict. For each open Review:
//   - the fresh Review has its Id (the memory's file is unchanged): it is updated in place and keeps its AskReason,
//     AskError and AskedAt;
//   - the fresh Review has another Id (the file changed): it takes the Review's place;
//   - there is none: a lint Review goes, since its warning is gone, and any other stays only while its files are
//     unchanged, as in a full check.
//
// A fresh Review for a memory with no open one is added. One whose Id a decided change (kept, applied, superseded)
// already has is dropped, never appended: a kept lint Review stays kept. No two changes end with one Id.
func quickMerge(cur, fresh []wshrpc.MemChange, folder string) []wshrpc.MemChange {
	freshBy := map[string]wshrpc.MemChange{}
	for _, f := range fresh {
		freshBy[quickReviewPath(f)] = f
	}
	decided := map[string]bool{}
	for _, c := range cur {
		if !Pending(c) {
			decided[c.Id] = true
		}
	}
	// every Id that stays, so a fresh Review is never added beside the change that has its Id
	ids := map[string]bool{}
	used := map[string]bool{}
	out := make([]wshrpc.MemChange, 0, len(cur)+len(fresh))
	add := func(c wshrpc.MemChange) {
		if !ids[c.Id] {
			ids[c.Id] = true
			out = append(out, c)
		}
	}
	for _, c := range cur {
		path := quickReviewPath(c)
		if c.Kind != reviewKind || !Pending(c) || path == "" || !checkSameFolder(c.Op.Folder, folder) {
			add(c)
			continue
		}
		f, ok := freshBy[path]
		switch {
		case !ok:
			if !c.Lint && checkFilesUnchanged(c) {
				add(c)
			}
		case f.Id == c.Id:
			used[path] = true
			c.Lint, c.Evidence, c.Effect, c.Note, c.Verdict, c.DocLines = f.Lint, f.Evidence, f.Effect, f.Note, f.Verdict, f.DocLines
			add(c)
		case decided[f.Id]:
			// the memory changed, and its new version already has a decision: the old Review has nothing left to ask
			used[path] = true
		default:
			used[path] = true
			add(f)
		}
	}
	for _, f := range fresh {
		if path := quickReviewPath(f); !used[path] && !decided[f.Id] {
			add(f)
		}
	}
	return out
}
