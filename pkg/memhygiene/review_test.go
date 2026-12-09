// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestReviewReadsModifiedDateAndMovesIt(t *testing.T) {
	folder := t.TempDir()
	path := filepath.Join(folder, "a.md")
	writeFile(t, path, "---\nname: a\nmodified: 2026-01-02\n---\nrule\n")
	inv, err := ReadInventory(folder)
	if err != nil {
		t.Fatal(err)
	}
	want, _ := time.ParseInLocation(reviewDateFmt, "2026-01-02", time.Local)
	if inv.Memories[0].Touched != want.UnixMilli() {
		t.Fatalf("touched %d, want the modified date %d", inv.Memories[0].Touched, want.UnixMilli())
	}

	now := want.Add(60 * 24 * time.Hour)
	changes := ReviewChanges(inv, nil, true, now, nil, nil, nil)
	if len(changes) != 1 || len(changes[0].Diffs) != 1 {
		t.Fatalf("want one review with the date's diff: %+v", changes)
	}
	if _, conflict, err := Apply(changes[0], t.TempDir(), now); err != nil || conflict != "" {
		t.Fatalf("apply: %v %q", err, conflict)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(got), "modified: "+now.Format(reviewDateFmt)+"\n") || !strings.HasSuffix(string(got), "---\nrule\n") {
		t.Fatalf("Still true didn't move only the date: %q", got)
	}
}

func TestReviewSkipsFreshAndTakenMemories(t *testing.T) {
	now := time.Now()
	old := now.Add(-31 * 24 * time.Hour).UnixMilli()
	inv := &Inventory{Folder: "f", Memories: []Memory{
		{Name: "fresh.md", Touched: now.UnixMilli()},
		{Name: "old.md", Touched: old},
		{Name: "taken.md", Touched: old},
		{Name: "warned.md", Touched: now.UnixMilli(), Evidence: []wshrpc.MemEvidence{{Tone: evidenceToneWarn, Text: "gone"}}},
	}}
	taken := []wshrpc.MemChange{{Kind: "trim", Status: splitStatusOpen, Op: wshrpc.MemOp{Folder: "f", Memories: []string{"taken.md"}}}}

	names := func(cs []wshrpc.MemChange) string {
		var out []string
		for _, c := range cs {
			out = append(out, c.Op.Memories[0])
		}
		return strings.Join(out, ",")
	}
	if got := names(ReviewChanges(inv, taken, true, now, nil, nil, nil)); got != "old.md" {
		t.Fatalf("judged: reviews for %q, want old.md", got)
	}
	if got := names(ReviewChanges(inv, taken, false, now, nil, nil, nil)); got != "old.md,warned.md" {
		t.Fatalf("not judged: reviews for %q, want old.md,warned.md", got)
	}
}

// reviewTestLintEv is a warning a lint rule raised.
func reviewTestLintEv(rule, text, code string) wshrpc.MemEvidence {
	return wshrpc.MemEvidence{Tone: evidenceToneWarn, Text: text, Code: code, Rule: rule}
}

func reviewTestNames(cs []wshrpc.MemChange) string {
	var out []string
	for _, c := range cs {
		out = append(out, c.Op.Memories[0])
	}
	return strings.Join(out, ",")
}

// reviewTestInv has a fresh memory with a lint warning, one with a warning no lint rule raises, and a clean one.
func reviewTestInv(t *testing.T, now time.Time) *Inventory {
	t.Helper()
	dir := t.TempDir()
	fresh := now.UnixMilli()
	return &Inventory{Folder: dir, Memories: []Memory{
		{Name: "lint.md", Path: filepath.Join(dir, "lint.md"), Sha256: "h-lint", Touched: fresh,
			Evidence: []wshrpc.MemEvidence{reviewTestLintEv(wshrpc.MemRule_NoName, "Has no name: in its frontmatter", "")}},
		{Name: "other.md", Path: filepath.Join(dir, "other.md"), Sha256: "h-other", Touched: fresh,
			Evidence: []wshrpc.MemEvidence{{Tone: evidenceToneWarn, Text: "Names a commit that isn't on main: ", Code: "abc1234"}}},
		{Name: "clean.md", Path: filepath.Join(dir, "clean.md"), Sha256: "h-clean", Touched: fresh},
	}}
}

func TestReviewLintRaisedWhetherOrNotJudged(t *testing.T) {
	now := time.Now()
	inv := reviewTestInv(t, now)

	judged := ReviewChanges(inv, nil, true, now, nil, nil, nil)
	if got := reviewTestNames(judged); got != "lint.md" || !judged[0].Lint {
		t.Fatalf("judged: reviews for %q (lint %v), want a lint Review of lint.md only", got, judged[0].Lint)
	}
	notJudged := ReviewChanges(inv, nil, false, now, nil, nil, nil)
	if got := reviewTestNames(notJudged); got != "lint.md,other.md" {
		t.Fatalf("not judged: reviews for %q, want lint.md,other.md", got)
	}
	if !notJudged[0].Lint || notJudged[1].Lint {
		t.Fatalf("lint flags %v %v, want true for lint.md and false for other.md", notJudged[0].Lint, notJudged[1].Lint)
	}
}

func TestReviewLintSkipsAMemoryAnotherChangeTook(t *testing.T) {
	now := time.Now()
	inv := reviewTestInv(t, now)
	taken := []wshrpc.MemChange{{Kind: "trim", Status: splitStatusOpen, Op: wshrpc.MemOp{Folder: inv.Folder, Memories: []string{"lint.md"}}}}
	for _, judged := range []bool{true, false} {
		if got := ReviewChanges(inv, taken, judged, now, nil, nil, nil); reviewTestNames(got) == "lint.md" || (judged && len(got) != 0) {
			t.Fatalf("judged %v: a memory a pending trim took got a Review: %+v", judged, got)
		}
	}
	// a kept trim no longer takes it
	taken[0].Status = checkStatusKept
	if got := ReviewChanges(inv, taken, true, now, nil, nil, nil); reviewTestNames(got) != "lint.md" {
		t.Fatalf("a kept change still took the memory: %+v", got)
	}
}

func TestReviewLintNoteSaysStillTrueHoldsUntilTheFileChanges(t *testing.T) {
	now := time.Now()
	inv := reviewTestInv(t, now)
	got := ReviewChanges(inv, nil, false, now, nil, nil, nil)
	lint, other := got[0], got[1]
	for _, want := range []string{"Still true", "until the file changes"} {
		if !strings.Contains(lint.Note, want) {
			t.Fatalf("a lint Review's note lacks %q: %q", want, lint.Note)
		}
	}
	if strings.Contains(other.Note, "until the file changes") {
		t.Fatalf("a Review no lint rule raised promises to hold: %q", other.Note)
	}
}

func TestReviewLintStaleAndLintShareAnId(t *testing.T) {
	now := time.Now()
	dir := t.TempDir()
	stale := Memory{Name: "s.md", Path: filepath.Join(dir, "s.md"), Sha256: "h", Touched: now.Add(-40 * 24 * time.Hour).UnixMilli()}
	inv := &Inventory{Folder: dir, Memories: []Memory{stale}}
	before := ReviewChanges(inv, nil, true, now, nil, nil, nil)
	inv.Memories[0].Evidence = []wshrpc.MemEvidence{reviewTestLintEv(wshrpc.MemRule_Unindexed, "Not in the index, so no session loads it", "")}
	after := ReviewChanges(inv, nil, true, now, nil, nil, nil)
	if len(before) != 1 || len(after) != 1 || before[0].Lint || !after[0].Lint || before[0].Id != after[0].Id {
		t.Fatalf("a stale Review that gains a lint warning is the same change, now lint:\nbefore %+v\nafter %+v", before, after)
	}
}

func TestReviewLintWarnKeys(t *testing.T) {
	m := Memory{Evidence: []wshrpc.MemEvidence{
		reviewTestLintEv(wshrpc.MemRule_TaskGone, "Names a task Taskfile.yml no longer has: ", "task x"),
		reviewTestLintEv(wshrpc.MemRule_NoName, "Has no name: in its frontmatter", ""),
		reviewTestLintEv(wshrpc.MemRule_NoName, "Has no name: in its frontmatter", ""),
		{Tone: evidenceToneWarn, Text: "Names a commit that isn't on main: ", Code: "abc1234"},
		{Tone: evidenceToneOK, Text: "What it names still exists: ", Code: "a.go"},
	}}
	want := []string{"no-name\x00", "task-gone\x00task x"}
	if got := LintWarnKeys(m); !slices.Equal(got, want) {
		t.Fatalf("LintWarnKeys = %q, want %q (sorted, no repeats, lint rules only)", got, want)
	}
}

func TestReviewLintStillTrueHoldsWhileTheFileAndWarningsStand(t *testing.T) {
	now := time.Now()
	inv := reviewTestInv(t, now)
	lint := &inv.Memories[0]
	kept := map[string]LintKeep{lintKeepKey(lint.Path): {Sha256: lint.Sha256, Warns: LintWarnKeys(*lint)}}

	if got := ReviewChanges(inv, nil, true, now, nil, nil, kept); len(got) != 0 {
		t.Fatalf("Still true didn't hold the findings: %+v", got)
	}
	// not judged: the held warning doesn't bring the memory back through the unjudged rule either
	if got := ReviewChanges(inv, nil, false, now, nil, nil, kept); reviewTestNames(got) != "other.md" {
		t.Fatalf("not judged: reviews for %q, want only other.md", reviewTestNames(got))
	}
	// the key is the lowercased path
	upper := map[string]LintKeep{strings.ToUpper(lintKeepKey(lint.Path)): kept[lintKeepKey(lint.Path)]}
	if got := ReviewChanges(inv, nil, true, now, nil, nil, upper); len(got) != 1 {
		t.Fatalf("a key that isn't the lowercased path held a memory: %+v", got)
	}

	// a new warning on the same content raises it again
	inv.Memories[0].Evidence = append(inv.Memories[0].Evidence, reviewTestLintEv(wshrpc.MemRule_FileGone, "Names a file that is gone: ", "pkg/x.go"))
	if got := ReviewChanges(inv, nil, true, now, nil, nil, kept); reviewTestNames(got) != "lint.md" {
		t.Fatalf("a new warning didn't raise the Review: %+v", got)
	}
	// so does an edited file
	inv.Memories[0].Evidence = inv.Memories[0].Evidence[:1]
	inv.Memories[0].Sha256 = "edited"
	if got := ReviewChanges(inv, nil, true, now, nil, nil, kept); reviewTestNames(got) != "lint.md" {
		t.Fatalf("an edited file didn't raise the Review: %+v", got)
	}
}

func TestReviewLintHeldStaleMemoryKeepsItsAgeReview(t *testing.T) {
	now := time.Now()
	dir := t.TempDir()
	m := Memory{Name: "s.md", Path: filepath.Join(dir, "s.md"), Sha256: "h", Touched: now.Add(-40 * 24 * time.Hour).UnixMilli(),
		Evidence: []wshrpc.MemEvidence{reviewTestLintEv(wshrpc.MemRule_NoName, "Has no name: in its frontmatter", "")}}
	inv := &Inventory{Folder: dir, Memories: []Memory{m}}
	kept := map[string]LintKeep{lintKeepKey(m.Path): {Sha256: m.Sha256, Warns: LintWarnKeys(m)}}
	got := ReviewChanges(inv, nil, true, now, nil, nil, kept)
	if len(got) != 1 || got[0].Lint {
		t.Fatalf("a held lint warning on a stale memory: want its age Review with Lint false, got %+v", got)
	}
}
