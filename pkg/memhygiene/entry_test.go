// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// entryTestReview registers p with a.md and b.md, b.md untouched for 40 days, and runs a check, which
// proposes a Review of b.md.
func entryTestReview(t *testing.T) (env *checkTestEnv, folder string, review wshrpc.MemChange) {
	t.Helper()
	env = checkTestSetup(t)
	folder = checkTestSimple(t, env, "p")
	old := time.Now().Add(-40 * 24 * time.Hour)
	if err := os.Chtimes(filepath.Join(folder, "b.md"), old, old); err != nil {
		t.Fatal(err)
	}
	checkTestRun(t, env, "p")
	review = checkTestFind(t, checkTestLoad(t, "p"), reviewKind)
	if review.Op.Memories[0] != "b.md" {
		t.Fatalf("want a review of b.md: %+v", review)
	}
	return env, folder, review
}

func entryTestByID(t *testing.T, changes []wshrpc.MemChange, id string) (wshrpc.MemChange, bool) {
	t.Helper()
	for _, c := range changes {
		if c.Id == id {
			return c, true
		}
	}
	return wshrpc.MemChange{}, false
}

func entryTestFromReview(t *testing.T, changes []wshrpc.MemChange, reviewID string) wshrpc.MemChange {
	t.Helper()
	for _, c := range changes {
		if c.FromReview == reviewID {
			return c
		}
	}
	t.Fatalf("no change from review %s in %+v", reviewID, changes)
	return wshrpc.MemChange{}
}

func entryTestRead(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

// entryTestLintReview registers p with a.md and b.md and a named loose.md the index doesn't list, and runs a
// check, which raises a lint Review of loose.md.
func entryTestLintReview(t *testing.T) (env *checkTestEnv, folder string, review wshrpc.MemChange) {
	t.Helper()
	env = checkTestSetup(t)
	folder = checkTestSimple(t, env, "p")
	writeFile(t, filepath.Join(folder, "loose.md"), "---\nname: loose\n---\nnot linked\n")
	checkTestRun(t, env, "p")
	st := checkTestLoad(t, "p")
	pending := checkTestPendingLint(st)
	if len(pending) != 1 || pending[0].Op.Memories[0] != "loose.md" {
		t.Fatalf("want one lint Review, of loose.md: %+v", st.Changes)
	}
	return env, folder, pending[0]
}

func TestDecideLintStillTrueHoldsTheFindingsUntilTheFileChanges(t *testing.T) {
	env, folder, review := entryTestLintReview(t)
	path := filepath.Join(folder, "loose.md")

	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Apply)
	if got, ok := entryTestByID(t, p.Changes, review.Id); !ok || got.Status != checkStatusApplied {
		t.Fatalf("Still true didn't apply the Review: %+v", got)
	}
	st := checkTestLoad(t, "p")
	hash, err := HashFile(path)
	if err != nil {
		t.Fatal(err)
	}
	keep, ok := st.LintKept[lintKeepKey(path)]
	if !ok || keep.Sha256 != hash || !slices.Equal(keep.Warns, []string{wshrpc.MemRule_Unindexed + "\x00"}) {
		t.Fatalf("Still true recorded %+v (found %v), want the hash after the apply %s and its one warning: %+v", keep, ok, hash, st.LintKept)
	}

	checkTestRun(t, env, "p")
	if got := checkTestPendingLint(checkTestLoad(t, "p")); len(got) != 0 {
		t.Fatalf("the findings came back although the file is as Still true left it: %+v", got)
	}

	writeFile(t, path, "---\nname: loose\n---\nnot linked, edited\n")
	checkTestRun(t, env, "p")
	again := checkTestPendingLint(checkTestLoad(t, "p"))
	if len(again) != 1 || again[0].Id == review.Id {
		t.Fatalf("an edited file didn't raise the findings again as a new Review: %+v", again)
	}
}

func TestDecideLintStillTrueWritesIntoAnOldStatesNilRecord(t *testing.T) {
	_, folder, review := entryTestLintReview(t)
	// a state file from before this field loads it nil
	if _, err := Update("p", func(st *State) error {
		st.LintKept = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Apply)
	if st := checkTestLoad(t, "p"); len(st.LintKept) != 1 {
		t.Fatalf("lint kept = %+v for %s, want one entry", st.LintKept, folder)
	}
}

func TestDecideLintUndoClearsTheRecord(t *testing.T) {
	env, folder, review := entryTestLintReview(t)
	path := filepath.Join(folder, "loose.md")
	before := entryTestRead(t, path)
	checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Apply)

	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Undo)
	if got, ok := entryTestByID(t, p.Changes, review.Id); !ok || got.Status != splitStatusOpen {
		t.Fatalf("undo didn't reopen the Review: %+v", got)
	}
	if st := checkTestLoad(t, "p"); len(st.LintKept) != 0 {
		t.Fatalf("undo left the Still true record: %+v", st.LintKept)
	}
	if entryTestRead(t, path) != before {
		t.Fatal("undo didn't restore the file")
	}
	checkTestRun(t, env, "p")
	if got := checkTestPendingLint(checkTestLoad(t, "p")); len(got) != 1 {
		t.Fatalf("after undo the findings aren't back: %+v", got)
	}
}

func TestDecideAReviewNoLintRuleRaisedRecordsNothing(t *testing.T) {
	_, _, review := entryTestReview(t)
	if review.Lint {
		t.Fatalf("a stale Review of a clean memory is marked lint: %+v", review)
	}
	checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Apply)
	if st := checkTestLoad(t, "p"); len(st.LintKept) != 0 {
		t.Fatalf("Still true on an age Review recorded a lint hold: %+v", st.LintKept)
	}
}

func TestDecideDelete_appliesWithBackup(t *testing.T) {
	_, folder, review := entryTestReview(t)

	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Delete)

	if _, err := os.Stat(filepath.Join(folder, "b.md")); !os.IsNotExist(err) {
		t.Fatalf("delete left b.md: %v", err)
	}
	if got := entryTestRead(t, filepath.Join(folder, "MEMORY.md")); got != "- [A](a.md) — alpha\n" {
		t.Fatalf("delete left the index as %q", got)
	}
	del := entryTestFromReview(t, p.Changes, review.Id)
	if del.Kind != judgeKindDelete || del.Status != checkStatusApplied || del.ApplyId == "" || del.BackupUntil == 0 {
		t.Fatalf("delete change = kind %q status %q applyid %q backupuntil %d", del.Kind, del.Status, del.ApplyId, del.BackupUntil)
	}
	if del.DocLines == nil {
		t.Fatal("a delete change's doclines must be an empty slice, not null on the wire")
	}
	got, ok := entryTestByID(t, p.Changes, review.Id)
	if !ok || got.Status != wshrpc.MemStatus_Superseded || got.SupersededBy != del.Id {
		t.Fatalf("review after delete = %+v (found %v), want superseded by %s", got, ok, del.Id)
	}
	if Pending(got) {
		t.Fatal("a superseded review still reads as pending")
	}
	if p.Index.Lines != 1 {
		t.Fatalf("index not remeasured after delete: %+v", p.Index)
	}
}

func TestDecideDelete_undoReopensReview(t *testing.T) {
	_, folder, review := entryTestReview(t)
	memPath, indexPath := filepath.Join(folder, "b.md"), filepath.Join(folder, "MEMORY.md")
	memBefore, indexBefore := entryTestRead(t, memPath), entryTestRead(t, indexPath)
	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Delete)
	del := entryTestFromReview(t, p.Changes, review.Id)

	p = checkTestDecide(t, "p", del.Id, wshrpc.MemVerdict_Undo)

	if entryTestRead(t, memPath) != memBefore || entryTestRead(t, indexPath) != indexBefore {
		t.Fatal("undo didn't restore b.md and MEMORY.md byte for byte")
	}
	if _, ok := entryTestByID(t, p.Changes, del.Id); ok {
		t.Fatalf("undo kept the delete change: %+v", p.Changes)
	}
	got, ok := entryTestByID(t, p.Changes, review.Id)
	if !ok || got.Status != splitStatusOpen || got.SupersededBy != "" {
		t.Fatalf("review after undo = %+v (found %v), want open with no supersededby", got, ok)
	}
}

func TestDecideDelete_undoAfterReviewDropped(t *testing.T) {
	_, folder, review := entryTestReview(t)
	memPath := filepath.Join(folder, "b.md")
	memBefore := entryTestRead(t, memPath)
	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Delete)
	del := entryTestFromReview(t, p.Changes, review.Id)
	if _, err := Update("p", func(st *State) error {
		var kept []wshrpc.MemChange
		for _, c := range st.Changes {
			if c.Id != review.Id {
				kept = append(kept, c)
			}
		}
		st.Changes = kept
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	p = checkTestDecide(t, "p", del.Id, wshrpc.MemVerdict_Undo)

	if entryTestRead(t, memPath) != memBefore {
		t.Fatal("undo didn't restore b.md")
	}
	got, ok := entryTestByID(t, p.Changes, del.Id)
	if !ok || got.Status != splitStatusOpen || got.ApplyId != "" {
		t.Fatalf("with its review gone the undone delete should stay, open: %+v (found %v)", got, ok)
	}
}

func TestDecideDelete_conflict(t *testing.T) {
	_, folder, review := entryTestReview(t)
	memPath, indexPath := filepath.Join(folder, "b.md"), filepath.Join(folder, "MEMORY.md")
	writeFile(t, memPath, "edited by hand\n")
	indexBefore := entryTestRead(t, indexPath)

	p := checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Delete)

	del := entryTestFromReview(t, p.Changes, review.Id)
	if del.Status != splitStatusConflict || del.ConflictFile != memPath || del.ApplyId != "" {
		t.Fatalf("delete change = status %q conflictfile %q applyid %q", del.Status, del.ConflictFile, del.ApplyId)
	}
	if entryTestRead(t, memPath) != "edited by hand\n" || entryTestRead(t, indexPath) != indexBefore {
		t.Fatal("a conflicted delete touched the files")
	}
	if got, _ := entryTestByID(t, p.Changes, review.Id); got.Status != wshrpc.MemStatus_Superseded || got.SupersededBy != del.Id {
		t.Fatalf("review behind a conflicted delete = %+v, want superseded by it", got)
	}
}

func TestDecideDelete_refusedOnNonReview(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	env.setReply(func(string) (string, error) { return checkTestDelete("a.md"), nil })
	checkTestRun(t, env, "p")
	c := checkTestFind(t, checkTestLoad(t, "p"), judgeKindDelete)

	if _, err := Decide("p", c.Id, wshrpc.MemVerdict_Delete); err == nil {
		t.Fatal("delete of a judge change (not a review) must be refused")
	}
	if _, err := os.Stat(filepath.Join(folder, "a.md")); err != nil {
		t.Fatalf("a refused delete touched a.md: %v", err)
	}
	if st := checkTestLoad(t, "p"); len(st.Changes) != 1 || st.Changes[0].Status != splitStatusOpen {
		t.Fatalf("a refused delete changed the state: %+v", st.Changes)
	}
}

func TestDecide_refusesSuperseded(t *testing.T) {
	_, folder, review := entryTestReview(t)
	writeFile(t, filepath.Join(folder, "b.md"), "edited by hand\n")
	checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Delete)

	for _, verdict := range []string{wshrpc.MemVerdict_Apply, wshrpc.MemVerdict_Keep, wshrpc.MemVerdict_Delete} {
		if _, err := Decide("p", review.Id, verdict); err == nil {
			t.Fatalf("%s on a superseded review must be refused", verdict)
		}
	}
	if got, _ := entryTestByID(t, checkTestLoad(t, "p").Changes, review.Id); got.Status != wshrpc.MemStatus_Superseded {
		t.Fatalf("a refused verdict moved the superseded review to %q", got.Status)
	}
	if entryTestRead(t, filepath.Join(folder, "b.md")) != "edited by hand\n" {
		t.Fatal("a refused verdict touched b.md")
	}
}

func TestDecideKeepFromReview_restoresReview(t *testing.T) {
	_, folder, review := entryTestReview(t)
	proposal := wshrpc.MemChange{
		Id: "agent-proposal", Kind: judgeKindTrim, Title: "trim b", Source: "agent",
		Op:     wshrpc.MemOp{Folder: folder, Memories: []string{"b.md"}},
		Status: splitStatusOpen, DocLines: []wshrpc.MemDocLine{},
	}
	if _, err := Update("p", func(st *State) error {
		i := entryFind(st, review.Id)
		if i < 0 {
			t.Fatal("review missing")
		}
		st.Changes = append(st.Changes, proposal)
		entrySupersede(st, &st.Changes[i], &st.Changes[len(st.Changes)-1])
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	p := checkTestDecide(t, "p", proposal.Id, wshrpc.MemVerdict_Keep)

	if got, _ := entryTestByID(t, p.Changes, proposal.Id); got.Status != checkStatusKept {
		t.Fatalf("the agent proposal after Back to review is %q, want kept", got.Status)
	}
	got, ok := entryTestByID(t, p.Changes, review.Id)
	if !ok || got.Status != splitStatusOpen || got.SupersededBy != "" {
		t.Fatalf("review after Back to review = %+v (found %v), want open", got, ok)
	}
}
