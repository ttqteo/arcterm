// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	checkInterval = 7 * 24 * time.Hour
	// a check runs one model call per batch, so it gets far more than an rpc budget
	checkTimeout = 30 * time.Minute

	checkGroupOwn      = "own"
	checkStatusApplied = "applied"
	checkStatusKept    = "kept"
	checkSourceAgent   = "agent" // MemChange.Source of an Ask an agent proposal

	checkSettingsDir  = ".claude"
	checkSettingsFile = "settings.local.json"
)

// checkOutcome is what a successful check stores. inv is nil when the project had nothing to check.
type checkOutcome struct {
	r       Resolved
	inv     *Inventory
	own     *Inventory // the own folder, during a split
	changes []wshrpc.MemChange
	seen    map[string]string
	sort    map[string]SortEntry
	err     error // the model failed: the result holds only what code found, and this is the reason
	// judgedBy is the pane header's judged-by note for the runtime the model calls ran on ("" unless
	// the claude fallback was taken); stored only when the check got as far as the model (inv set)
	judgedBy string
}

// runCheck checks one project and stores the result. A failure records its reason and keeps the last
// good result; either way the project stops reading as checking.
func runCheck(ctx context.Context, project, claudeHome string, auto bool) error {
	startedAt := time.Now()
	err := checkRun(ctx, project, claudeHome, startedAt, auto)
	if err == nil {
		return nil
	}
	log.Printf("memhygiene: check of %s failed: %v\n", project, err)
	if _, uerr := Update(project, func(st *State) error {
		st.Checking = false
		st.LastError = err.Error()
		return nil
	}); uerr != nil {
		return errors.Join(err, uerr)
	}
	return err
}

func checkRun(ctx context.Context, project, claudeHome string, startedAt time.Time, auto bool) error {
	registry := registryFn()
	if _, ok := registry[project]; !ok {
		return fmt.Errorf("%s is not a registered project", project)
	}
	resolved := Discover(registry, claudeHome)
	idx := slices.IndexFunc(resolved, func(r Resolved) bool { return r.Project == project })
	r := resolved[idx]
	if r.Skip != "" {
		log.Printf("memhygiene: nothing to check in %s: %s\n", project, r.Skip)
		return checkStore(project, startedAt, auto, checkOutcome{r: r})
	}
	prev, err := Load(project)
	if err != nil {
		return err
	}
	branch := DefaultBranch(r.Path)
	inv, err := checkInventory(r.Folder, r, branch)
	if err != nil {
		return err
	}
	out := checkOutcome{r: r, inv: inv, seen: map[string]string{}, sort: map[string]SortEntry{}}
	_, out.judgedBy = modelRuntime()
	docs := InstructionDocs(r.Path, claudeHome)
	docTarget := DocTarget(r.Path)

	if len(r.SharedWith) == 0 {
		judged, jerr := checkJudge(ctx, prev, inv, docs, docTarget, out.seen)
		if jerr != nil {
			if ctx.Err() != nil {
				return jerr
			}
			// the model failed: store what code found (the index's size and the reviews) with the
			// reason, and keep the last fingerprints so the next check judges the same memories again
			log.Printf("memhygiene: judge of %s failed, storing what code found: %v\n", project, jerr)
			out.err, out.seen = jerr, prev.Seen
			out.changes = ReviewChanges(inv, prev.Changes, false, startedAt, docs, nil, prev.LintKept)
			return checkStore(project, startedAt, auto, out)
		}
		out.changes = append(judged, ReviewChanges(inv, append(judged, prev.Changes...), true, startedAt, docs, out.seen, prev.LintKept)...)
		if prev.FormerShared != "" {
			removals, err := checkRemoveShared(ctx, project, prev, registry, resolved, out.sort)
			if err != nil {
				return err
			}
			out.changes = append(out.changes, removals...)
		}
		return checkStore(project, startedAt, auto, out)
	}

	if out.own, err = checkInventory(r.OwnFolder, r, branch); err != nil {
		return err
	}
	switched, err := checkSwitchedFrom(registry, r.Folder)
	if err != nil {
		return err
	}
	projects := checkUnion(append([]string{project}, r.SharedWith...), switched)
	sorted, err := checkSort(ctx, prev.Sort, inv, projects, out.sort)
	if err != nil {
		return err
	}
	settingsPath := filepath.Join(r.Path, checkSettingsDir, checkSettingsFile)
	split := SplitChanges(project, inv, out.own, sorted, r.OwnFolder, settingsPath)
	if err := checkSplitCovers(project, inv, out.own, sorted, split); err != nil {
		return err
	}
	ownChanges, err := checkJudge(ctx, prev, out.own, docs, docTarget, out.seen)
	if err != nil {
		return err
	}
	for i := range ownChanges {
		// the judge measured these against the own folder's index, which is OwnIndex during a split
		ownChanges[i].Group = checkGroupOwn
		ownChanges[i].OwnIndexDelta, ownChanges[i].IndexDelta = ownChanges[i].IndexDelta, wshrpc.MemIndexDelta{}
	}
	out.changes = append(split, ownChanges...)
	return checkStore(project, startedAt, auto, out)
}

// checkInventory reads a folder with its evidence. A folder that doesn't exist yet (a split's own
// folder before anything moves in) is an empty inventory.
func checkInventory(folder string, r Resolved, branch string) (*Inventory, error) {
	if !discoverIsDir(folder) {
		return &Inventory{Folder: folder, IndexPath: filepath.Join(folder, inventoryIndexName)}, nil
	}
	inv, err := ReadInventory(folder)
	if err != nil {
		return nil, err
	}
	if err := GatherEvidence(inv, r.Path, branch, r.TranscriptDirs); err != nil {
		return nil, err
	}
	return inv, nil
}

// checkJudge runs the judge over the memories the hash gate lets through, and records every
// memory's fingerprint in seen. An index over its budget opens the gate: the cut has to weigh every
// memory, not only the ones that changed since they were last judged fine.
func checkJudge(ctx context.Context, prev *State, inv *Inventory, docs map[string]string, docTarget string, seen map[string]string) ([]wshrpc.MemChange, error) {
	inPlay := checkInPlay(prev.Changes, inv.Folder)
	open := OverBudget(inv)
	var todo []Memory
	for _, m := range inv.Memories {
		fp := checkFingerprint(m)
		seen[m.Name] = fp
		if !open && prev.Seen[m.Name] == fp && !inPlay[m.Path] {
			continue
		}
		todo = append(todo, m)
	}
	var changes []wshrpc.MemChange
	for _, batch := range Batches(todo) {
		reply, err := runModel(ctx, JudgePrompt(inv, batch, docs, docTarget))
		if err != nil {
			return nil, err
		}
		parsed, err := ParseJudge(reply, inv, docTarget)
		if err != nil {
			return nil, err
		}
		changes = append(changes, parsed...)
	}
	kept, _ := Validate(changes, map[string]*Inventory{inv.Folder: inv}, docs)
	return kept, nil
}

// checkInPlay is the memory paths in folder that must be judged again whatever their fingerprint:
// those with an open change, and those whose kept change no longer matches its files.
func checkInPlay(changes []wshrpc.MemChange, folder string) map[string]bool {
	out := map[string]bool{}
	for _, c := range changes {
		if !checkSameFolder(c.Op.Folder, folder) {
			continue
		}
		switch c.Status {
		case checkStatusApplied:
			continue
		case checkStatusKept:
			if checkFilesUnchanged(c) {
				continue
			}
		}
		for _, p := range checkMemoryPaths(c) {
			out[p] = true
		}
	}
	return out
}

// checkFingerprint is what the hash gate compares: the file's bytes and its findings. Read counts
// and ages are left out, since they move every week without the memory changing.
func checkFingerprint(m Memory) string {
	h := sha256.New()
	h.Write([]byte(m.Sha256))
	for _, ev := range m.Evidence {
		if ev.Tone == evidenceToneWarn {
			h.Write([]byte("\x00" + ev.Text + "\x00" + ev.Code))
		}
	}
	return hex.EncodeToString(h.Sum(nil))
}

// checkSort sorts a shared folder's memories by the projects they apply to, asking the model only
// about memories that are new or changed since the last sort. It writes every current memory's entry
// into into, so entries for memories that are gone drop out.
func checkSort(ctx context.Context, prevSort map[string]SortEntry, shared *Inventory, projects []string, into map[string]SortEntry) (map[string][]string, error) {
	var todo []Memory
	for _, m := range shared.Memories {
		if e, ok := prevSort[m.Name]; ok && e.Sha256 == m.Sha256 {
			into[m.Name] = e
			continue
		}
		todo = append(todo, m)
	}
	if len(todo) > 0 {
		sub := *shared
		sub.Memories = todo
		reply, err := runModel(ctx, SortPrompt(&sub, projects))
		if err != nil {
			return nil, err
		}
		got, err := ParseSort(reply)
		if err != nil {
			return nil, err
		}
		for _, m := range todo {
			ps, ok := got[m.Name]
			if !ok {
				// a memory left out of the sort gets no split change, which would open the switch-over gate
				return nil, fmt.Errorf("the sort reply left out %s, so the split can't be planned", m.Name)
			}
			into[m.Name] = SortEntry{Sha256: m.Sha256, Projects: ps}
		}
	}
	sorted := make(map[string][]string, len(into))
	for name, e := range into {
		sorted[name] = e.Projects
	}
	return sorted, nil
}

// checkSplitCovers fails the check when a shared memory that applies to project got no shared
// change and isn't already in the own folder: SplitChanges skips a group it can't build, and a missing
// change would let the switch-over drop that memory from the project's sessions.
func checkSplitCovers(project string, shared, own *Inventory, sorted map[string][]string, changes []wshrpc.MemChange) error {
	covered := map[string]bool{}
	for _, c := range changes {
		if c.Group == splitGroupShared {
			for _, name := range c.Op.Memories {
				covered[name] = true
			}
		}
	}
	ownHash := map[string]string{}
	for _, m := range own.Memories {
		ownHash[m.Name] = m.Sha256
	}
	for _, m := range shared.Memories {
		if slices.Contains(sorted[m.Name], project) && !covered[m.Name] && ownHash[m.Name] != m.Sha256 {
			return fmt.Errorf("the split has no change for %s, which applies to %s", m.Name, project)
		}
	}
	return nil
}

// checkRemoveShared proposes deleting the former shared folder's memories once every project they
// apply to has switched away, listed under the last project to switch.
func checkRemoveShared(ctx context.Context, project string, prev *State, registry map[string]string, resolved []Resolved, into map[string]SortEntry) ([]wshrpc.MemChange, error) {
	folder := prev.FormerShared
	if !discoverIsDir(folder) {
		return nil, nil
	}
	shared, err := ReadInventory(folder)
	if err != nil {
		return nil, err
	}
	switched, err := checkSwitchedFrom(registry, folder)
	if err != nil {
		return nil, err
	}
	var stillLoading []string
	for _, r := range resolved {
		if r.Skip == "" && checkSameFolder(r.Folder, folder) {
			stillLoading = append(stillLoading, r.Project)
		}
	}
	sorted, err := checkSort(ctx, prev.Sort, shared, checkUnion(stillLoading, switched), into)
	if err != nil {
		return nil, err
	}
	changes := RemoveShared(project, shared, sorted, stillLoading, switched)
	for i := range changes {
		// it edits the shared index, which this project no longer loads
		changes[i].IndexDelta = wshrpc.MemIndexDelta{}
	}
	return changes, nil
}

// checkSwitchedFrom is every registered project that switched away from folder, with when.
func checkSwitchedFrom(registry map[string]string, folder string) (map[string]int64, error) {
	out := map[string]int64{}
	for name := range registry {
		st, err := Load(name)
		if err != nil {
			return nil, err
		}
		if st.FormerShared != "" && checkSameFolder(st.FormerShared, folder) {
			out[name] = st.SwitchedAt
		}
	}
	return out, nil
}

// checkStore writes a successful check, merging it with every decision already in the state. With auto
// (every check but a test's) it then applies the routine changes in the same write, so the check never
// reads as ended with them still waiting.
func checkStore(project string, startedAt time.Time, auto bool, out checkOutcome) error {
	now := time.Now()
	_, err := Update(project, func(st *State) error {
		r := out.r
		st.Changes = checkMerge(st.Changes, out.changes, startedAt.UnixMilli(), now)
		pruneBatches(st)
		st.Checking = false
		st.LastError = ""
		if out.err != nil {
			st.LastError = out.err.Error()
		}
		st.CheckedAt = now.UnixMilli()
		st.NextCheckAt = now.Add(checkInterval).UnixMilli()
		st.Folder = r.Folder
		st.SharedWith = r.SharedWith
		switch {
		case r.OwnFolder != "":
			st.OwnFolder = r.OwnFolder
		case st.FormerShared != "":
			st.OwnFolder = r.Folder
		default:
			st.OwnFolder = ""
		}
		st.Memories, st.Sessions = 0, 0
		if out.inv != nil {
			st.Memories, st.Sessions = len(out.inv.Memories), out.inv.Sessions
			st.Seen, st.Sort = out.seen, out.sort
			st.JudgedBy = out.judgedBy
		}
		if auto {
			if err := autoApplyState(st, now); err != nil {
				return fmt.Errorf("memory hygiene: applying the routine changes of %s: %w", project, err)
			}
		}
		// measured now, not from the inventory: an apply during the check moved the index
		return checkRemeasure(st)
	})
	return err
}

// checkRemeasure sets Index and OwnIndex from the index files as they are now.
func checkRemeasure(st *State) error {
	st.Index = wshrpc.MemIndexStats{}
	st.OwnIndex = nil
	if st.Folder != "" {
		stats, err := checkMeasureIndex(st.Folder)
		if err != nil {
			return err
		}
		st.Index = stats
	}
	if len(st.SharedWith) > 0 && st.OwnFolder != "" {
		stats, err := checkMeasureIndex(st.OwnFolder)
		if err != nil {
			return err
		}
		st.OwnIndex = &stats
	}
	return nil
}

func checkMeasureIndex(folder string) (wshrpc.MemIndexStats, error) {
	inv := &Inventory{IndexPath: filepath.Join(folder, inventoryIndexName)}
	if err := inventoryReadIndex(inv); err != nil {
		return wshrpc.MemIndexStats{}, err
	}
	return inv.Index, nil
}

// checkMerge combines a check's proposals with the changes in the state as it is now. A verdict on a
// proposal survives the re-check, and a decision made while the check ran wins over its proposal for
// the same memories. An earlier change no proposal replaces stays while its files are unchanged, and
// an applied one stays until its backup expires. An open agent proposal (Ask an agent) whose files are
// unchanged stays, and the check's own changes on its memories are dropped in its favour. A superseded
// Review stays exactly as long as the change that superseded it. An open lint Review the check no longer
// raises goes whether or not its file changed.
func checkMerge(cur, fresh []wshrpc.MemChange, startedAt int64, now time.Time) []wshrpc.MemChange {
	byID := map[string]wshrpc.MemChange{}
	decided := map[string]bool{}
	agentPaths := map[string]bool{}
	agentIDs := map[string]bool{}
	for _, c := range cur {
		byID[c.Id] = c
		if (c.Status == checkStatusApplied || c.Status == checkStatusKept) && c.DecidedAt >= startedAt {
			for _, p := range checkMemoryPaths(c) {
				decided[p] = true
			}
		}
		if c.Source == checkSourceAgent && c.Status == splitStatusOpen && checkFilesUnchanged(c) {
			agentIDs[c.Id] = true
			for _, p := range checkMemoryPaths(c) {
				agentPaths[p] = true
			}
		}
	}
	freshPaths := map[string]bool{}
	var out []wshrpc.MemChange
	listed := map[string]bool{}
	for _, c := range fresh {
		if agentIDs[c.Id] {
			// the check proposed the agent's change again: keep the agent's, which the loop below lists
			continue
		}
		if old, ok := byID[c.Id]; ok && old.Status != splitStatusOpen && old.Status != "" {
			c = old
		} else if checkAnyIn(checkMemoryPaths(c), decided) || checkAnyIn(checkMemoryPaths(c), agentPaths) {
			continue
		}
		out = append(out, c)
		listed[c.Id] = true
		for _, p := range checkMemoryPaths(c) {
			freshPaths[p] = true
		}
	}
	for _, c := range cur {
		if listed[c.Id] {
			continue
		}
		keep := false
		switch {
		case c.Status == checkStatusApplied:
			keep = c.BackupUntil > now.UnixMilli()
		case agentIDs[c.Id]:
			keep = true
		case c.Status == wshrpc.MemStatus_Superseded:
			// decided below, once it is known whether the change that superseded it stays
			keep = true
		case c.Kind == reviewKind && c.Lint && Pending(c):
			// the fresh set lacks it, so its warning is gone, which an unchanged file doesn't show: unindexed and
			// dead-index-link clear when MEMORY.md changes, and a Review's Files don't cover MEMORY.md
			keep = false
		default:
			keep = !checkAnyIn(checkMemoryPaths(c), freshPaths) && checkFilesUnchanged(c)
		}
		if keep {
			out = append(out, c)
			listed[c.Id] = true
		}
	}
	// a superseded Review goes with the change that took its place
	return slices.DeleteFunc(out, func(c wshrpc.MemChange) bool {
		return c.Status == wshrpc.MemStatus_Superseded && !listed[c.SupersededBy]
	})
}

// checkMemoryPaths is what a change acts on, for telling which changes are about the same thing.
func checkMemoryPaths(c wshrpc.MemChange) []string {
	var out []string
	for _, name := range c.Op.Memories {
		out = append(out, filepath.Join(c.Op.Folder, name))
	}
	if c.Op.SettingsPath != "" {
		out = append(out, c.Op.SettingsPath)
	}
	return out
}

func checkFilesUnchanged(c wshrpc.MemChange) bool {
	for _, f := range c.Files {
		hash, err := HashFile(f.Path)
		if err != nil {
			log.Printf("memhygiene: %v\n", err)
			return false
		}
		if hash != f.Sha256 {
			return false
		}
	}
	return true
}

func checkAnyIn(paths []string, set map[string]bool) bool {
	return slices.ContainsFunc(paths, func(p string) bool { return set[p] })
}

// checkSameFolder compares folders as discovery does: cleaned, and case-insensitively.
func checkSameFolder(a, b string) bool {
	return a != "" && strings.EqualFold(filepath.Clean(a), filepath.Clean(b))
}

// checkUnion is list plus the keys of more, sorted, without repeats.
func checkUnion(list []string, more map[string]int64) []string {
	out := slices.Clone(list)
	for name := range more {
		out = append(out, name)
	}
	slices.Sort(out)
	return slices.Compact(out)
}
