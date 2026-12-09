// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// fixKind is the change Fix all stores: one all-or-nothing write of every file the model changed. It is stored
	// applied (never pending), so it counts as no Review and no open change.
	fixKind  = "fix"
	fixTitle = "Fix all"
)

// fixWG counts the Fix all runs and the passes that follow an undo of one. Production never waits on it; tests do.
var fixWG sync.WaitGroup

// StartFix starts Fix all on a project and returns at once, because the model call can't fit the rpc budget. It
// refuses, here and not later, a project that isn't registered, that discovery skips, that shares its memory folder
// (its check proposes the split first, so it has no lint Review yet), that is being checked, asked about or fixed
// already, or that has no open lint Review to fix. The run itself (fixRun) lands in the state: the applied change and
// its batch, or LastError.
func StartFix(project string) error {
	registry := registryFn()
	if _, ok := registry[project]; !ok {
		return fmt.Errorf("memory hygiene: %s is not a registered project", project)
	}
	// Skip and SharedWith come from discovery, not the state: the state's copy is as old as the last check
	var r Resolved
	for _, res := range Discover(registry, claudeHomeFn()) {
		if res.Project == project {
			r = res
		}
	}
	switch {
	case r.Project == "":
		return fmt.Errorf("memory hygiene: discovery found no memory folder for %s", project)
	case r.Skip != "":
		return fmt.Errorf("memory hygiene: nothing to fix in %s: %s", project, r.Skip)
	case len(r.SharedWith) > 0:
		return fmt.Errorf("memory hygiene: %s shares its memory folder with %s; Fix all waits until the split is done", project, strings.Join(r.SharedWith, ", "))
	}
	now := time.Now()
	if _, err := Update(project, func(st *State) error {
		switch {
		case st.Checking:
			return fmt.Errorf("memory hygiene: %s is being checked; fix it once the check is done", project)
		case st.Fixing != nil:
			return fmt.Errorf("memory hygiene: Fix all is already running in %s", project)
		case askLive(st, now):
			return fmt.Errorf("memory hygiene: %s is asking an agent; fix it once the ask is done", project)
		case len(fixCandidates(st.Changes, r.Folder)) == 0:
			return fmt.Errorf("memory hygiene: %s has no lint finding for Fix all to fix", project)
		}
		st.Fixing = &wshrpc.MemAsk{StartedAt: now.UnixMilli(), Runtime: askRuntimeFn()}
		return nil
	}); err != nil {
		return err
	}
	fixWG.Go(func() { fixRun(project, r) })
	return nil
}

// fixCandidates is the open lint Reviews of folder whose memory no other pending change takes: what Fix all repairs.
// A memory a judge change or an agent proposal acts on is left alone, as ReviewChanges leaves it without a Review.
func fixCandidates(changes []wshrpc.MemChange, folder string) []wshrpc.MemChange {
	taken := map[string]bool{}
	for _, c := range changes {
		if c.Kind == reviewKind || !Pending(c) || !checkSameFolder(c.Op.Folder, folder) {
			continue
		}
		for _, name := range c.Op.Memories {
			taken[strings.ToLower(name)] = true
		}
	}
	var out []wshrpc.MemChange
	for _, c := range changes {
		if c.Kind != reviewKind || !c.Lint || !Pending(c) || len(c.Op.Memories) != 1 || !checkSameFolder(c.Op.Folder, folder) {
			continue
		}
		if !taken[strings.ToLower(c.Op.Memories[0])] {
			out = append(out, c)
		}
	}
	return out
}

// fixRun runs the Fix all StartFix marked, off the rpc context. Whatever happens, the project stops reading as
// fixing; a panic is recorded as the failure, as for a check.
func fixRun(project string, r Resolved) {
	defer func() {
		if perr := panichandler.PanicHandler("memhygiene.fix", recover()); perr != nil {
			fixFail(project, fmt.Errorf("Fix all failed: %w", perr))
		}
	}()
	ctx, cancel := context.WithTimeout(context.Background(), checkTimeout)
	defer cancel()
	refresh, err := fixDo(ctx, project, r)
	if err != nil {
		// the tab shows LastError as a failed check's reason, so it has to say which of them failed
		err = fmt.Errorf("Fix all failed: %w", err)
		log.Printf("memhygiene: %v (%s)\n", err, project)
		fixFail(project, err)
	}
	// the files changed, or may have: bring the lint Reviews and the count up to date, once Fixing is clear
	if refresh {
		if err := QuickCheck(project); err != nil {
			log.Printf("memhygiene: the pass after Fix all in %s: %v\n", project, err)
		}
	}
}

// fixAfterUndo refreshes a project's lint Reviews after a fix was undone: the files are back as they were, so the
// findings are too.
func fixAfterUndo(project string) {
	fixWG.Go(func() {
		defer func() { panichandler.PanicHandler("memhygiene.fix-undo", recover()) }()
		if err := QuickCheck(project); err != nil {
			log.Printf("memhygiene: the pass after undoing Fix all in %s: %v\n", project, err)
		}
	})
}

// fixFail ends a Fix all that wrote nothing: Fixing clears and the reason lands in LastError, which the tab shows.
func fixFail(project string, cause error) {
	if _, err := Update(project, func(st *State) error {
		st.Fixing, st.LastError = nil, cause.Error()
		return nil
	}); err != nil {
		log.Printf("memhygiene: recording the failed Fix all of %s: %v\n", project, err)
	}
}

// fixMemory is one memory Fix all sends: its whole text and the hash of those bytes, which the write is held to,
// and the lint warnings the model is asked to fix.
type fixMemory struct {
	name, text, hash string
	warns            []wshrpc.MemEvidence
}

// fixDo is one Fix all: pick the memories, ask the model once, check its reply, and apply it as one change in the
// same Update that clears Fixing. It returns an error for everything that wrote nothing and left Fixing set, and
// refresh true once the files were, or may have been, written or found changed.
func fixDo(ctx context.Context, project string, r Resolved) (refresh bool, err error) {
	st, err := Load(project)
	if err != nil {
		return false, err
	}
	inv, err := checkInventory(r.Folder, r, DefaultBranch(r.Path))
	if err != nil {
		return false, err
	}
	todo, err := fixSelect(st.Changes, inv)
	if errors.Is(err, errFixNothingLeft) {
		// the Reviews are stale (the files were fixed since the pass that raised them): refresh, or the next press
		// would fail the same way
		return true, err
	}
	if err != nil {
		return false, err
	}
	index, indexHash, err := fixReadFile(inv.IndexPath)
	if err != nil {
		return false, err
	}
	var tasks []string
	if slices.ContainsFunc(todo, func(m fixMemory) bool {
		return slices.ContainsFunc(m.warns, func(ev wshrpc.MemEvidence) bool { return ev.Rule == wshrpc.MemRule_TaskGone })
	}) {
		names, err := evidenceTaskfile(r.Path)
		if err != nil {
			return false, err
		}
		for name := range names {
			tasks = append(tasks, name)
		}
		slices.Sort(tasks)
	}

	reply, err := runModel(ctx, fixPrompt(inv, todo, index, tasks))
	if err != nil {
		return false, err
	}
	plan, err := fixParse(reply, todo)
	if err != nil {
		return false, fmt.Errorf("the model's reply can't be used, so nothing was written: %w", err)
	}
	change := fixBuild(inv.Folder, todo, plan, index, indexHash)

	now := time.Now()
	_, err = Update(project, func(st *State) error {
		before, err := checkMeasureIndex(inv.Folder)
		if err != nil {
			return err
		}
		// the batch's id is made before anything is written, so nothing after the apply can fail the state's write
		batchID, err := applyNewID(now)
		if err != nil {
			return err
		}
		st.Fixing = nil
		applyID, conflict, aerr := Apply(change, entryBackupRoot(), now)
		switch {
		case aerr != nil:
			// it may have stopped part way, with the originals in its backup dir
			st.LastError, refresh = aerr.Error(), true
			return nil
		case conflict != "":
			// stored as nothing: a conflict on a stale reply would stay pending and keep the badge lit, and the only
			// way out would be to apply that stale reply
			st.LastError = fmt.Sprintf("Fix all wrote nothing: %s changed while the model ran; press Fix all again", filepath.Base(conflict))
			refresh = true
			return nil
		}
		change.Status, change.DecidedAt, change.ApplyId = checkStatusApplied, now.UnixMilli(), applyID
		change.BackupUntil = now.Add(entryBackupKeep).UnixMilli()
		b := wshrpc.MemBatch{
			Id: batchID, Kind: wshrpc.MemBatch_Fix, At: now.UnixMilli(), ChangeIds: []string{change.Id},
			Skipped: []wshrpc.MemSkip{}, IndexBefore: before,
		}
		if b.IndexAfter, err = checkMeasureIndex(inv.Folder); err != nil {
			log.Printf("memhygiene: measuring the index of %s after Fix all: %v\n", project, err)
		}
		// the same files at the same hashes would be the same id: an older record of that is no longer undoable
		st.Changes = slices.DeleteFunc(st.Changes, func(c wshrpc.MemChange) bool { return c.Id == change.Id })
		st.Changes = append(st.Changes, change)
		st.Batches = append([]wshrpc.MemBatch{b}, st.Batches...)
		st.LastError, refresh = "", true
		// a project the code-only pass raised Reviews for before any check has no folder yet, so no index to measure
		if st.Folder == "" {
			st.Folder = inv.Folder
		}
		if err := checkRemeasure(st); err != nil {
			log.Printf("memhygiene: measuring the index of %s after Fix all: %v\n", project, err)
		}
		return nil
	})
	return refresh, err
}

// fixSelect is the memories Fix all sends: those of the open lint Reviews no other pending change takes that still
// have a lint warning on disk now, in the inventory's order, with their whole text.
func fixSelect(changes []wshrpc.MemChange, inv *Inventory) ([]fixMemory, error) {
	want := map[string]bool{}
	for _, c := range fixCandidates(changes, inv.Folder) {
		want[c.Op.Memories[0]] = true
	}
	var out []fixMemory
	for _, m := range inv.Memories {
		if !want[m.Name] {
			continue
		}
		var warns []wshrpc.MemEvidence
		for _, ev := range m.Evidence {
			if ev.Tone == evidenceToneWarn && ev.Rule != "" {
				warns = append(warns, ev)
			}
		}
		if len(warns) == 0 {
			continue
		}
		text, hash, err := fixReadFile(m.Path)
		if err != nil {
			return nil, err
		}
		out = append(out, fixMemory{name: m.Name, text: text, hash: hash, warns: warns})
	}
	if len(out) == 0 {
		return nil, errFixNothingLeft
	}
	return out, nil
}

// errFixNothingLeft: the open lint Reviews name no memory that still has a lint finding on disk.
var errFixNothingLeft = errors.New("memory hygiene: no memory with a lint finding is left to fix")

// fixReadFile is a file's text as the model reads it (line endings LF, no BOM) and the hash of its bytes, the one
// HashFile gives. A missing file is "" with the hash "".
func fixReadFile(path string) (text, hash string, err error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", "", nil
	}
	if err != nil {
		return "", "", fmt.Errorf("reading %s: %w", path, err)
	}
	sum := sha256.Sum256(data)
	return applyNormalize(strings.TrimPrefix(string(data), string(utf8BOM))), hex.EncodeToString(sum[:]), nil
}

// fixPrompt is the one call Fix all makes: the problems, the memories that have them, the index, and what the model
// must give back. The model has no tools; everything it needs is here, and Arc writes the result.
func fixPrompt(inv *Inventory, todo []fixMemory, index string, tasks []string) string {
	var b strings.Builder
	b.WriteString(`You repair a project's Claude Code auto memory. Sessions load the index, MEMORY.md, and read a topic file only when its index line looks relevant. A check found the problems listed under each memory below.

Rules:
- Fix only the listed problems. Change nothing else in a memory or in the index.
- Keep each memory's meaning. Keep its other frontmatter keys and its body as they are.
- A missing "name:": add a "name:" line to the frontmatter, taken from the file name without ".md". If the file has no frontmatter, add one with that name.
- A memory the index doesn't link: add one line for it to the index, in the index's own line format.
- An index line that links a file that is gone: drop the link, and drop the whole line when it links nothing else.
- A path or a task that is gone: reword the sentence to say so, or drop it. Never invent a path or a task.
- Delete a memory only when it is a clear duplicate of another one, and drop its index line too.
- An index line is one line: "- [short title](file-name.md) — the hook that tells a session when to read it".

Reply with one JSON object and nothing else: no prose, no code fence.
{"files": [{"name": "memory-file.md", "body": "<the whole new file>"}], "delete": ["memory-file.md"], "index": "<the whole new MEMORY.md>"}
"files" lists each memory you rewrite, with its whole new content. "delete" lists each memory you delete. Both name only the memories under "Memories to fix", by file name with no path. A file is never in both. "index" is the whole new MEMORY.md, or null when the index needs no change. Leave out nothing you want to keep: a file or an index you give replaces the old one entirely.
`)
	b.WriteString("\n## The index (MEMORY.md)\n\n")
	b.WriteString(fixFence("MEMORY.md", index, len(inv.IndexLines) == 0 && index == ""))
	if len(inv.DeadLinks) > 0 {
		b.WriteString("\nIndex links to files that don't exist: " + strings.Join(inv.DeadLinks, ", ") + "\n")
	}
	if len(tasks) > 0 {
		b.WriteString("\n## The tasks the project's Taskfile.yml has\n\n" + strings.Join(tasks, ", ") + "\n")
	}
	b.WriteString("\n## Memories to fix\n")
	for _, m := range todo {
		b.WriteString("\n### " + m.name + "\n\nProblems:\n")
		for _, ev := range m.warns {
			b.WriteString("- " + ev.Text + ev.Code + "\n")
		}
		b.WriteString("\n" + fixFence(m.name, m.text, false))
	}
	return b.String()
}

// fixFence shows a file's whole text between two marker lines, so text that holds a code fence can't end it early.
func fixFence(name, text string, none bool) string {
	if none {
		return "(no index)\n"
	}
	return "----- begin " + name + " -----\n" + strings.TrimSuffix(text, "\n") + "\n----- end " + name + " -----\n"
}

// fixPlan is what a Fix all reply asks for, checked: the memories it rewrites with their whole new text, the ones it
// deletes, and the new index (nil when it leaves the index alone).
type fixPlan struct {
	files  []fixFile
	remove []string
	index  *string
}

type fixFile struct{ name, body string }

// fixReply is the reply's shape. A key it doesn't name, or a value of another type, fails the fix.
type fixReply struct {
	Files []struct {
		Name string `json:"name"`
		Body string `json:"body"`
	} `json:"files"`
	Delete []string `json:"delete"`
	Index  *string  `json:"index"`
}

// fixParse reads a Fix all reply strictly. It accepts one JSON object, alone or in one code fence, and nothing
// else. A name that isn't one of the memories sent, a name with a path separator, an empty body, a file given twice
// or both written and deleted, or a reply that changes nothing, fails it, so that nothing is written.
func fixParse(reply string, sent []fixMemory) (fixPlan, error) {
	dec := json.NewDecoder(strings.NewReader(fixUnfence(reply)))
	dec.DisallowUnknownFields()
	var rep fixReply
	if err := dec.Decode(&rep); err != nil {
		return fixPlan{}, fmt.Errorf("not the JSON object asked for (%d bytes): %w", len(reply), err)
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return fixPlan{}, errors.New("not the JSON object asked for: there is more after the object")
	}
	allowed := map[string]bool{}
	for _, m := range sent {
		allowed[m.name] = true
	}
	named := map[string]string{} // name -> "writes" or "deletes"
	name := func(verb, n string) error {
		switch {
		case n == "" || strings.ContainsAny(n, `/\`) || n == "." || n == "..":
			return fmt.Errorf("it %s %q, which is not a plain file name (no path separator)", verb, n)
		case !allowed[n]:
			return fmt.Errorf("it %s %q, which is not one of the memories it was sent", verb, n)
		case named[n] == verb:
			return fmt.Errorf("it %s %q twice", verb, n)
		case named[n] != "":
			return fmt.Errorf("it both %s and %s %q", named[n], verb, n)
		}
		named[n] = verb
		return nil
	}
	var plan fixPlan
	for _, f := range rep.Files {
		if err := name("writes", f.Name); err != nil {
			return fixPlan{}, err
		}
		if strings.TrimSpace(f.Body) == "" {
			return fixPlan{}, fmt.Errorf("it gives %q an empty body", f.Name)
		}
		plan.files = append(plan.files, fixFile{name: f.Name, body: f.Body})
	}
	for _, n := range rep.Delete {
		if err := name("deletes", n); err != nil {
			return fixPlan{}, err
		}
		plan.remove = append(plan.remove, n)
	}
	if rep.Index != nil {
		if strings.TrimSpace(*rep.Index) == "" {
			return fixPlan{}, errors.New("it gives MEMORY.md an empty body")
		}
		plan.index = rep.Index
	}
	if len(plan.files) == 0 && len(plan.remove) == 0 && plan.index == nil {
		return fixPlan{}, errors.New("it changes nothing")
	}
	return plan, nil
}

// fixUnfence is the reply without surrounding whitespace and without one code fence around it, if it has one.
func fixUnfence(reply string) string {
	s := strings.TrimSpace(reply)
	if len(s) < 6 || !strings.HasPrefix(s, "```") || !strings.HasSuffix(s, "```") {
		return s
	}
	s = strings.TrimSuffix(strings.TrimPrefix(s, "```"), "```")
	// an info string such as "json" is the fence line's own text, not the object's
	if i := strings.IndexByte(s, '\n'); i >= 0 && !strings.Contains(s[:i], "{") {
		s = s[i+1:]
	}
	return strings.TrimSpace(s)
}

// fixBuild is the one change a Fix all reply makes. Files holds each file it writes or deletes, MEMORY.md last when
// it rewrites it, with the hash the prompt's text had, so a file edited since then makes Apply write nothing.
func fixBuild(folder string, sent []fixMemory, plan fixPlan, index, indexHash string) wshrpc.MemChange {
	byName := map[string]fixMemory{}
	for _, m := range sent {
		byName[m.name] = m
	}
	op := wshrpc.MemOp{Folder: folder, Memories: []string{}, IndexRemove: []string{}}
	files := []wshrpc.MemFileRef{}
	diffs := []wshrpc.MemDiff{}
	add := func(name, hash string) {
		files = append(files, wshrpc.MemFileRef{Path: filepath.Join(folder, name), Sha256: hash})
	}
	for _, f := range plan.files {
		m := byName[f.name]
		op.Memories = append(op.Memories, f.name)
		op.Writes = append(op.Writes, wshrpc.MemWrite{Name: f.name, Body: f.body})
		add(f.name, m.hash)
		lines, removed, added := fixDiffLines(m.text, f.body)
		diffs = append(diffs, wshrpc.MemDiff{Path: f.name, Note: judgeLinesNote(removed, added), Lines: lines})
	}
	for _, name := range plan.remove {
		m := byName[name]
		op.Memories = append(op.Memories, name)
		op.Writes = append(op.Writes, wshrpc.MemWrite{Name: name, Remove: true})
		add(name, m.hash)
		diffs = append(diffs, wshrpc.MemDiff{Path: name, Note: "deleted · " + judgeBytes(len(m.text))})
	}
	if plan.index != nil {
		op.Writes = append(op.Writes, wshrpc.MemWrite{Name: inventoryIndexName, Body: *plan.index})
		add(inventoryIndexName, indexHash)
		lines, removed, added := fixDiffLines(index, *plan.index)
		diffs = append(diffs, wshrpc.MemDiff{Path: inventoryIndexName, Note: judgeLinesNote(removed, added), Lines: lines})
	}
	var parts []string
	if n := len(plan.files); n > 0 {
		parts = append(parts, fmt.Sprintf("rewrote %s", fixCount(n, "memory", "memories")))
	}
	if n := len(plan.remove); n > 0 {
		parts = append(parts, fmt.Sprintf("deleted %s", fixCount(n, "memory", "memories")))
	}
	if plan.index != nil {
		parts = append(parts, "rewrote MEMORY.md")
	}
	return wshrpc.MemChange{
		Id:         ChangeID(fixKind, files),
		Kind:       fixKind,
		Title:      fixTitle,
		Note:       "Fix all " + strings.Join(parts, ", ") + ". Undo puts every file back.",
		ApplyLabel: fixTitle,
		Effect:     fixCount(len(files), "file", "files"),
		Files:      files,
		Evidence:   []wshrpc.MemEvidence{},
		Diffs:      diffs,
		DocLines:   []wshrpc.MemDocLine{},
		Op:         op,
	}
}

func fixCount(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

// fixDiffLines is the lines that differ between two texts: what is left once the lines both begin and end with are
// set aside, as removed ("-") then added ("+").
func fixDiffLines(oldText, newText string) (lines []wshrpc.MemDiffLine, removed, added int) {
	a, b := fixSplit(oldText), fixSplit(newText)
	start := 0
	for start < len(a) && start < len(b) && a[start] == b[start] {
		start++
	}
	endA, endB := len(a), len(b)
	for endA > start && endB > start && a[endA-1] == b[endB-1] {
		endA--
		endB--
	}
	for _, l := range a[start:endA] {
		lines = append(lines, wshrpc.MemDiffLine{Sign: "-", Text: l})
	}
	for _, l := range b[start:endB] {
		lines = append(lines, wshrpc.MemDiffLine{Sign: "+", Text: l})
	}
	return lines, endA - start, endB - start
}

func fixSplit(s string) []string {
	s = strings.TrimSuffix(applyNormalize(s), "\n")
	if s == "" {
		return nil
	}
	return strings.Split(s, "\n")
}
