// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"fmt"
	"slices"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// routineKind: Arc applies these after each check without asking. The judge only runs on a folder the
// project owns, so they never touch a shared memory or a checked-in file. A move into a repo doc, the
// split's changes and a Review still wait for the user.
func routineKind(kind string) bool {
	switch kind {
	case judgeKindTrim, judgeKindDelete, judgeKindMerge, judgeKindAddToIndex:
		return true
	}
	return false
}

// autoKind is a routine change the check proposed. An agent's proposal and a delete made from a Review
// are the user's own call, so they are left to the user.
func autoKind(c wshrpc.MemChange) bool {
	return routineKind(c.Kind) && c.Source != checkSourceAgent && c.FromReview == ""
}

// autoRoutine is one Arc applies after the next check.
func autoRoutine(c wshrpc.MemChange) bool {
	return autoKind(c) && (c.Status == "" || c.Status == splitStatusOpen)
}

// autoApplyState applies every open routine change in the project, not only this check's, and records
// what it applied as one batch: the ids in apply order, the changes it left for the user and why, and
// the index they edit before and after. Nothing applied records no batch.
func autoApplyState(st *State, now time.Time) error {
	folder := autoIndexFolder(st)
	before, err := checkMeasureIndex(folder)
	if err != nil {
		return err
	}
	// the id is made before anything is written, so nothing but the index's re-measure can fail after
	id, err := applyNewID(now)
	if err != nil {
		return err
	}
	b := wshrpc.MemBatch{Id: id, At: now.UnixMilli(), ChangeIds: []string{}, Skipped: []wshrpc.MemSkip{}, IndexBefore: before}
	written := map[string]bool{}
	for i := range st.Changes {
		c := &st.Changes[i]
		if !autoRoutine(*c) {
			continue
		}
		skip := wshrpc.MemSkip{ChangeId: c.Id, Kind: c.Kind, Title: c.Title}
		paths := checkMemoryPaths(*c)
		if hit := slices.IndexFunc(paths, func(p string) bool { return written[p] }); hit >= 0 {
			// it can't apply over the earlier change, and blaming the user's edit would be false
			c.Status, c.ConflictFile, c.DecidedAt = splitStatusConflict, paths[hit], now.UnixMilli()
			skip.Reason = wshrpc.MemSkip_Overlap
			b.Skipped = append(b.Skipped, skip)
			continue
		}
		if err := entryApply(st, c, now); err != nil {
			skip.Reason, skip.Error = wshrpc.MemSkip_Failed, err.Error()
			b.Skipped = append(b.Skipped, skip)
			continue
		}
		if c.Status == splitStatusConflict {
			skip.Reason = wshrpc.MemSkip_Changed
			b.Skipped = append(b.Skipped, skip)
			continue
		}
		b.ChangeIds = append(b.ChangeIds, c.Id)
		for _, p := range paths {
			written[p] = true
		}
	}
	if len(b.ChangeIds) == 0 {
		return nil
	}
	if b.IndexAfter, err = checkMeasureIndex(folder); err != nil {
		return err
	}
	st.Batches = append([]wshrpc.MemBatch{b}, st.Batches...)
	return nil
}

// autoIndexFolder is the index routine changes edit: the own folder's during a split that hasn't
// switched over, else the project's folder.
func autoIndexFolder(st *State) string {
	if len(st.SharedWith) > 0 && st.OwnFolder != "" {
		return st.OwnFolder
	}
	return st.Folder
}

// pruneBatches drops every batch none of whose changes is still applied: undone, or gone with its
// expired backup.
func pruneBatches(st *State) {
	applied := map[string]bool{}
	for _, c := range st.Changes {
		if c.Status == checkStatusApplied {
			applied[c.Id] = true
		}
	}
	st.Batches = slices.DeleteFunc(st.Batches, func(b wshrpc.MemBatch) bool {
		return !slices.ContainsFunc(b.ChangeIds, func(id string) bool { return applied[id] })
	})
}

// UndoBatch undoes a batch in reverse apply order, skipping a change already undone on its own. It
// stops at the first change it can't undo, keeps every undo before it, and says how far it got. Each
// undone change reads as kept, so the next check does not apply it again. An undone Fix all change is not kept: it
// leaves the list, and a pass over the lint Reviews follows, since the findings it fixed are back.
func UndoBatch(project, batchID string) (*wshrpc.MemHygieneProject, error) {
	var stopped error
	undoneFix := false
	st, err := Update(project, func(st *State) error {
		i := slices.IndexFunc(st.Batches, func(b wshrpc.MemBatch) bool { return b.Id == batchID })
		if i < 0 {
			return fmt.Errorf("memory hygiene: %s has no batch %s", project, batchID)
		}
		b := st.Batches[i]
		now := time.Now()
		undone := 0
		for _, id := range slices.Backward(b.ChangeIds) {
			j := entryFind(st, id)
			if j < 0 || st.Changes[j].Status != checkStatusApplied {
				continue
			}
			if err := entryUndo(st, &st.Changes[j], now); err != nil {
				stopped = fmt.Errorf("%w (undid %d of the batch's %d changes before it)", err, undone, len(b.ChangeIds))
				break
			}
			undone++
			if st.Changes[j].Kind == fixKind {
				st.Changes = slices.Delete(st.Changes, j, j+1)
				undoneFix = true
			}
		}
		pruneBatches(st)
		return checkRemeasure(st)
	})
	if err != nil {
		return nil, err
	}
	if undoneFix {
		fixAfterUndo(project)
	}
	return &st.MemHygieneProject, stopped
}
