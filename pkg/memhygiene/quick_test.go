// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const quickTestIndex = "- [A](a.md) — alpha\n- [B](b.md) — beta\n"

// quickTestPublishes counts the update events published from now on.
func quickTestPublishes(t *testing.T) *atomic.Int32 {
	t.Helper()
	var n atomic.Int32
	old := publishUpdate
	publishUpdate = func() { n.Add(1) }
	t.Cleanup(func() { publishUpdate = old })
	return &n
}

func quickTestRun(t *testing.T, project string) {
	t.Helper()
	if err := QuickCheck(project); err != nil {
		t.Fatalf("quick check of %s: %v", project, err)
	}
}

func quickTestIDs(t *testing.T, st *State) {
	t.Helper()
	seen := map[string]bool{}
	for _, c := range st.Changes {
		if seen[c.Id] {
			t.Fatalf("two changes share the id %s: %+v", c.Id, st.Changes)
		}
		seen[c.Id] = true
	}
}

// quickTestLoose writes a named memory the index doesn't list: one lint warning.
func quickTestLoose(t *testing.T, folder string) string {
	t.Helper()
	path := filepath.Join(folder, "loose.md")
	writeFile(t, path, "---\nname: loose\n---\nnot linked\n")
	return path
}

func TestQuickCheckKeepsTheJudgesChangesAndTheHashGate(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	env.setReply(func(string) (string, error) { return checkTestDelete("a.md"), nil })
	checkTestRun(t, env, "p")
	before := checkTestLoad(t, "p")
	if len(before.Changes) != 1 || before.Changes[0].Kind != judgeKindDelete {
		t.Fatalf("want the judge's one delete: %+v", before.Changes)
	}
	quickTestLoose(t, folder)
	calls := len(env.prompts)
	published := quickTestPublishes(t)

	quickTestRun(t, "p")

	after := checkTestLoad(t, "p")
	if len(env.prompts) != calls {
		t.Fatalf("the code-only pass made %d model calls", len(env.prompts)-calls)
	}
	if published.Load() != 1 {
		t.Fatalf("published %d update events, want 1", published.Load())
	}
	if len(after.Changes) != 2 {
		t.Fatalf("want the judge's delete and a lint Review: %+v", after.Changes)
	}
	want, _ := json.Marshal(before.Changes[0])
	got, _ := json.Marshal(after.Changes[0])
	if string(want) != string(got) {
		t.Fatalf("the judge's change moved:\nwas %s\nnow %s", want, got)
	}
	if review, ok := checkTestReviewOf(after, "loose.md"); !ok || !review.Lint {
		t.Fatalf("the unlisted memory got no lint Review: %+v", after.Changes)
	}
	if !maps.Equal(after.Seen, before.Seen) || after.NextCheckAt != before.NextCheckAt || after.CheckedAt != before.CheckedAt ||
		after.Checking || after.LastError != before.LastError || after.Memories != before.Memories {
		t.Fatalf("the pass moved the check's own record:\nwas %+v\nnow %+v", before.MemHygieneProject, after.MemHygieneProject)
	}
}

func TestQuickCheckAddsAndDropsLintReviews(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	quickTestLoose(t, folder)
	published := quickTestPublishes(t)

	quickTestRun(t, "p")
	st := checkTestLoad(t, "p")
	if got := checkTestPendingLint(st); len(got) != 1 || got[0].Op.Memories[0] != "loose.md" {
		t.Fatalf("want one lint Review, of loose.md: %+v", st.Changes)
	}

	// nothing changed: no write, no event
	n := published.Load()
	quickTestRun(t, "p")
	if published.Load() != n {
		t.Fatalf("a pass that found nothing new published an event")
	}

	// the index lists it now: loose.md's own bytes are the same, and the Review goes
	writeFile(t, filepath.Join(folder, "MEMORY.md"), quickTestIndex+"- [Loose](loose.md) — loose\n")
	quickTestRun(t, "p")
	if st = checkTestLoad(t, "p"); len(st.Changes) != 0 {
		t.Fatalf("a lint Review whose warning is gone stayed: %+v", st.Changes)
	}
}

func TestQuickCheckUpdatesAReviewInPlaceAndKeepsItsAsk(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	loose := filepath.Join(folder, "loose.md")
	writeFile(t, loose, checkTestLoose)
	quickTestRun(t, "p")
	review, ok := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")
	if !ok || len(LintWarnKeys(Memory{Evidence: review.Evidence})) != 2 {
		t.Fatalf("want a Review with the two lint warnings of a nameless, unlisted memory: %+v", review)
	}
	if _, err := Update("p", func(st *State) error {
		i := entryFind(st, review.Id)
		st.Changes[i].AskReason, st.Changes[i].AskError, st.Changes[i].AskedAt = "why", "boom", 42
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	// listing it clears one warning; the file, so the Review's id, is the same
	writeFile(t, filepath.Join(folder, "MEMORY.md"), quickTestIndex+"- [Loose](loose.md) — loose\n")
	quickTestRun(t, "p")

	st := checkTestLoad(t, "p")
	got, ok := checkTestReviewOf(st, "loose.md")
	if !ok || len(st.Changes) != 1 || got.Id != review.Id || !got.Lint {
		t.Fatalf("want the same Review, still lint: %+v", st.Changes)
	}
	if n := len(LintWarnKeys(Memory{Evidence: got.Evidence})); n != 1 {
		t.Fatalf("the Review wasn't updated to the one warning left: %+v", got.Evidence)
	}
	if got.AskReason != "why" || got.AskError != "boom" || got.AskedAt != 42 {
		t.Fatalf("the update lost the ask: %+v", got)
	}
}

func TestQuickCheckMovesAStaleReviewToLintAndBackInPlace(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	old := time.Now().Add(-40 * 24 * time.Hour)
	if err := os.Chtimes(filepath.Join(folder, "b.md"), old, old); err != nil {
		t.Fatal(err)
	}
	checkTestRun(t, env, "p")
	stale, ok := checkTestReviewOf(checkTestLoad(t, "p"), "b.md")
	if !ok || stale.Lint {
		t.Fatalf("want a stale Review of b.md that isn't lint: %+v", stale)
	}

	// the index drops b.md, whose own bytes stay: the memory gains a lint warning
	writeFile(t, filepath.Join(folder, "MEMORY.md"), "- [A](a.md) — alpha\n")
	quickTestRun(t, "p")
	st := checkTestLoad(t, "p")
	got, ok := checkTestReviewOf(st, "b.md")
	if !ok || len(st.Changes) != 1 || got.Id != stale.Id || !got.Lint {
		t.Fatalf("want the one Review upgraded in place to lint, same id: %+v", st.Changes)
	}

	// and when the warning goes the memory is still stale: one Review, not lint
	writeFile(t, filepath.Join(folder, "MEMORY.md"), quickTestIndex)
	quickTestRun(t, "p")
	st = checkTestLoad(t, "p")
	got, ok = checkTestReviewOf(st, "b.md")
	if !ok || len(st.Changes) != 1 || got.Id != stale.Id || got.Lint {
		t.Fatalf("want the stale Review kept with Lint false: %+v", st.Changes)
	}
}

func TestQuickCheckReplacesAReviewWhoseFileChanged(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	loose := quickTestLoose(t, folder)
	quickTestRun(t, "p")
	review, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")

	writeFile(t, loose, "---\nname: loose\n---\nnot linked, edited\n")
	quickTestRun(t, "p")

	st := checkTestLoad(t, "p")
	got, ok := checkTestReviewOf(st, "loose.md")
	if !ok || len(st.Changes) != 1 || got.Id == review.Id || !got.Lint {
		t.Fatalf("want the old Review replaced by one of the new content: %+v", st.Changes)
	}
}

func TestQuickCheckLeavesAProjectBeingCheckedOrFixed(t *testing.T) {
	for name, mark := range map[string]func(*State){
		"checking": func(st *State) { st.Checking = true },
		"fixing":   func(st *State) { st.Fixing = &wshrpc.MemAsk{} },
	} {
		t.Run(name, func(t *testing.T) {
			env := checkTestSetup(t)
			folder := checkTestSimple(t, env, "p")
			quickTestLoose(t, folder)
			if _, err := Update("p", func(st *State) error {
				mark(st)
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			before := checkTestLoad(t, "p")
			published := quickTestPublishes(t)

			quickTestRun(t, "p")

			if after := checkTestLoad(t, "p"); !reflect.DeepEqual(before, after) || published.Load() != 0 {
				t.Fatalf("a pass ran on a project that is %s:\nwas %+v\nnow %+v", name, before.MemHygieneProject, after.MemHygieneProject)
			}
		})
	}
}

func TestQuickCheckLeavesASharingProjectWhateverItsStateSays(t *testing.T) {
	env := checkTestSetup(t)
	_, shared, _ := checkTestSharing(t, env)
	writeFile(t, filepath.Join(shared, "loose.md"), checkTestLoose)
	// the state says ca shares nothing; discovery says it shares with det
	if _, err := Update("ca", func(st *State) error {
		st.Folder, st.SharedWith = shared, nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	before := checkTestLoad(t, "ca")

	quickTestRun(t, "ca")

	if after := checkTestLoad(t, "ca"); !reflect.DeepEqual(before, after) || len(after.Changes) != 0 {
		t.Fatalf("a pass raised Reviews on a project that shares its folder: %+v", after.Changes)
	}
}

func TestQuickCheckLeavesUnregisteredAndSkippedProjects(t *testing.T) {
	env := checkTestSetup(t)
	quickTestRun(t, "nobody")
	if _, err := os.Stat(statePath("nobody")); !os.IsNotExist(err) {
		t.Fatalf("a pass on an unregistered project wrote a state file: %v", err)
	}
	// registered, but its path is gone: discovery skips it
	env.mu.Lock()
	env.registry["gone"] = filepath.Join(t.TempDir(), "missing")
	env.mu.Unlock()
	quickTestRun(t, "gone")
	if _, err := os.Stat(statePath("gone")); !os.IsNotExist(err) {
		t.Fatalf("a pass on a skipped project wrote a state file: %v", err)
	}
}

func TestQuickCheckKeepsADecidedReviewDecided(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	quickTestLoose(t, folder)
	quickTestRun(t, "p")
	review, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")
	checkTestDecide(t, "p", review.Id, wshrpc.MemVerdict_Keep)

	quickTestRun(t, "p")

	st := checkTestLoad(t, "p")
	if len(st.Changes) != 1 || st.Changes[0].Id != review.Id || st.Changes[0].Status != checkStatusKept {
		t.Fatalf("a kept lint Review came back open or twice: %+v", st.Changes)
	}
	if got := checkTestPendingLint(st); len(got) != 0 {
		t.Fatalf("a kept Review counts as pending again: %+v", got)
	}
}

func TestQuickCheckDropsAnOldReviewWhoseNewVersionIsAlreadyDecided(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	loose := quickTestLoose(t, folder)
	quickTestRun(t, "p")
	old, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")

	// the file changed and its new Review was kept
	writeFile(t, loose, "---\nname: loose\n---\nnot linked, edited\n")
	quickTestRun(t, "p")
	current, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")
	if current.Id == old.Id {
		t.Fatalf("the edit didn't give the Review a new id")
	}
	checkTestDecide(t, "p", current.Id, wshrpc.MemVerdict_Keep)
	// an open Review of the old version, listed before the kept one
	if _, err := Update("p", func(st *State) error {
		st.Changes = append([]wshrpc.MemChange{old}, st.Changes...)
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	quickTestRun(t, "p")

	st := checkTestLoad(t, "p")
	quickTestIDs(t, st)
	if len(st.Changes) != 1 || st.Changes[0].Id != current.Id || st.Changes[0].Status != checkStatusKept {
		t.Fatalf("want only the kept Review of the current file, still kept: %+v", st.Changes)
	}
}

func TestQuickCheckDoesNotDuplicateASupersededReview(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	quickTestLoose(t, folder)
	quickTestRun(t, "p")
	review, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")
	if _, err := Update("p", func(st *State) error {
		i := entryFind(st, review.Id)
		st.Changes[i].Status, st.Changes[i].SupersededBy = wshrpc.MemStatus_Superseded, "elsewhere"
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	quickTestRun(t, "p")

	st := checkTestLoad(t, "p")
	quickTestIDs(t, st)
	if len(st.Changes) != 1 || st.Changes[0].Status != wshrpc.MemStatus_Superseded {
		t.Fatalf("a superseded Review was duplicated or reopened: %+v", st.Changes)
	}
}

func TestQuickCheckTreatsAConflictedReviewAsOpen(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	loose := filepath.Join(folder, "loose.md")
	writeFile(t, loose, checkTestLoose)
	quickTestRun(t, "p")
	review, _ := checkTestReviewOf(checkTestLoad(t, "p"), "loose.md")
	if _, err := Update("p", func(st *State) error {
		st.Changes[entryFind(st, review.Id)].Status = splitStatusConflict
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	// listing it clears one of its two warnings: the conflicted Review is updated in place, not added beside
	writeFile(t, filepath.Join(folder, "MEMORY.md"), quickTestIndex+"- [Loose](loose.md) — loose\n")
	quickTestRun(t, "p")
	st := checkTestLoad(t, "p")
	quickTestIDs(t, st)
	if len(st.Changes) != 1 || st.Changes[0].Id != review.Id || st.Changes[0].Status != splitStatusConflict ||
		len(LintWarnKeys(Memory{Evidence: st.Changes[0].Evidence})) != 1 {
		t.Fatalf("want the conflicted Review updated in place: %+v", st.Changes)
	}

	// a name clears the other warning (and changes the file): the conflicted lint Review goes
	writeFile(t, loose, "---\nname: loose\n---\nnot linked\n")
	quickTestRun(t, "p")
	if st = checkTestLoad(t, "p"); len(st.Changes) != 0 {
		t.Fatalf("a conflicted lint Review with no warning left stayed: %+v", st.Changes)
	}
}

func TestQuickCheckKeepsATakenReviewOnlyWhileItsFileIsUnchanged(t *testing.T) {
	env := checkTestSetup(t)
	folder := checkTestSimple(t, env, "p")
	bPath := filepath.Join(folder, "b.md")
	old := time.Now().Add(-40 * 24 * time.Hour)
	if err := os.Chtimes(bPath, old, old); err != nil {
		t.Fatal(err)
	}
	checkTestRun(t, env, "p")
	stale, ok := checkTestReviewOf(checkTestLoad(t, "p"), "b.md")
	if !ok {
		t.Fatalf("no stale Review of b.md")
	}
	// another change takes b.md: ReviewChanges raises no fresh Review for it
	if _, err := Update("p", func(st *State) error {
		st.Changes = append(st.Changes, wshrpc.MemChange{
			Id: "trim-b", Kind: judgeKindTrim, Status: splitStatusOpen,
			Op: wshrpc.MemOp{Folder: folder, Memories: []string{"b.md"}},
		})
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	quickTestRun(t, "p")
	st := checkTestLoad(t, "p")
	if _, ok := checkTestReviewOf(st, "b.md"); !ok || len(st.Changes) != 2 {
		t.Fatalf("a stale Review stayed gone while its file is unchanged: %+v", st.Changes)
	}

	writeFile(t, bPath, "---\nname: b\n---\nbeta rule, revised\n")
	quickTestRun(t, "p")
	st = checkTestLoad(t, "p")
	if review, ok := checkTestReviewOf(st, "b.md"); ok && review.Id == stale.Id {
		t.Fatalf("a Review of a memory that changed since stayed: %+v", st.Changes)
	}
	quickTestIDs(t, st)
}
