// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// carryLines is a ten-line file whose first and last lines are given: an edit to one end and the run's change to the
// other merge cleanly, since git keeps changes apart by an unchanged line or more.
func carryLines(first, last string) string {
	return strings.Join([]string{first, "two", "three", "four", "five", "six", "seven", "eight", "nine", last}, "\n") + "\n"
}

var (
	carryBase  = carryLines("one", "ten")
	carryRun   = carryLines("one, by the run", "ten")                         // what the run's branch holds
	carryEdit  = carryLines("one", "ten, by the agent")                       // another agent's unsaved edit, apart from the run's
	carryBoth  = carryLines("one, by the run", "ten, by the agent")           // the run's version with the edit on top
	carryClash = carryLines("one, by the agent", "ten")                       // an unsaved edit to the line the run changed
	carryTail  = carryBase + "added by the agent\n"                           // an unsaved edit that adds a line at the end
	carryAdds  = carryBase + "added by the run\n"                             // the run's branch adds a line at the same place
	carryWrote = "written by the agent while the land was reading its edit\n" // a write the guards must leave alone
)

// carryFixture is a landable run whose branch changes the top of each file (code.go unless others are named), files
// .arc/union-merge does not list, with the checkout on the base and clean.
func carryFixture(t *testing.T, files ...string) (*mergeFixture, string) {
	t.Helper()
	return carryFixtureOf(t, carryRun, files...)
}

// carryFixtureOf is carryFixture with the content the run's branch holds for each file given.
func carryFixtureOf(t *testing.T, run string, files ...string) (*mergeFixture, string) {
	t.Helper()
	if len(files) == 0 {
		files = []string{"code.go"}
	}
	f := newMergeFixture(t, []waveobj.TaskNode{{ID: "t-0", Label: "first"}})
	for _, file := range files {
		commitOnBase(t, f.project, file, carryBase)
	}
	base := gitCmd(t, f.project, "rev-parse", "HEAD")
	tree := f.land(t)
	for _, file := range files {
		commitOnBranch(t, tree, file, run)
	}
	f.markLandable(t, base, gitCmd(t, tree, "rev-parse", "HEAD"))
	return f, tree
}

// writeEdit is another agent's unsaved edit to file in the checkout.
func (f *mergeFixture) writeEdit(t *testing.T, file, content string) {
	t.Helper()
	writeFile(t, filepath.Join(f.project, file), content)
}

// checkoutText is the checkout's file with its line endings read as git stores them: a land's merge writes the
// platform's.
func (f *mergeFixture) checkoutText(t *testing.T, file string) string {
	t.Helper()
	return strings.ReplaceAll(readFile(t, filepath.Join(f.project, file)), "\r\n", "\n")
}

// assertNoAside checks that no set-aside copy of the run's carried edits is left under the checkout's git dir.
func (f *mergeFixture) assertNoAside(t *testing.T) {
	t.Helper()
	aside := gitCmd(t, f.project, "rev-parse", "--git-path", "arc-carried/"+f.ownerID)
	if !filepath.IsAbs(aside) {
		aside = filepath.Join(f.project, aside)
	}
	if _, err := os.Stat(aside); !os.IsNotExist(err) {
		t.Fatalf("the set-aside copies were left in %s: %v", aside, err)
	}
}

func (f *mergeFixture) press(t *testing.T, carry ...string) *waveobj.RunLand {
	t.Helper()
	land, err := LandRunCarrying(f.ctx, f.channel, f.ownerID, carry)
	if err != nil {
		t.Fatal(err)
	}
	return land
}

func TestCarryLandsACleanEditToACodeFile(t *testing.T) {
	for _, c := range []struct {
		name     string
		baseMove bool
	}{
		{"the branch holds the checkout's base", false},
		{"the base moved on since the fork", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			f, _ := carryFixture(t)
			if c.baseMove {
				commitOnBase(t, f.project, "upstream.txt", "upstream\n")
			}
			f.writeEdit(t, "code.go", carryEdit)

			land := f.press(t, "code.go")
			if land == nil || land.State != LandState_Landed {
				t.Fatalf("land = %+v, want landed with the edit carried", land)
			}
			if got := f.checkoutText(t, "code.go"); got != carryBoth {
				t.Fatalf("code.go = %q, want the run's version with the edit on top: %q", got, carryBoth)
			}
			if committed := gitCmd(t, f.project, "show", "HEAD:code.go"); committed != strings.TrimSpace(carryRun) {
				t.Fatalf("the edit went into the land's commit:\n%s", committed)
			}
			if status := gitCmd(t, f.project, "status", "--porcelain"); status != "M code.go" {
				t.Fatalf("status = %q, want only the edit, unstaged", status)
			}
			// a base that moved adds the land's own note about the commits it merged onto
			if kept := slices.Index(land.Notes, keptEditNote("code.go")); kept < 0 || (!c.baseMove && len(land.Notes) != 1) {
				t.Fatalf("notes = %q, want one that names code.go", land.Notes)
			}
			f.assertNoAside(t)
			if got := f.owner(t).Land; !reflect.DeepEqual(got, land) {
				t.Fatalf("stored land = %+v, want %+v", got, land)
			}
			if got := queuedPressCarry(f.ownerID); got != nil {
				t.Fatalf("the press's list = %q after the land, want none", got)
			}
		})
	}
}

func TestCarryHoldsOnAClashAndLeavesTheFile(t *testing.T) {
	f, _ := carryFixture(t)
	f.writeEdit(t, "code.go", carryClash)
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := f.press(t, "code.go")
	f.assertHeld(t, land, head, "code.go (does not merge cleanly)")
	if !land.Dirty || !slices.Equal(land.Overlap, []string{"code.go"}) {
		t.Fatalf("land = %+v, want a dirty hold whose overlap lists code.go", land)
	}
	if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryClash {
		t.Fatalf("code.go = %q, want the edit byte for byte as it was", got)
	}
	f.assertNoAside(t)
	if status := gitCmd(t, f.project, "status", "--porcelain"); status != "M code.go" {
		t.Fatalf("status = %q, want only the edit", status)
	}
}

// the agent's write between the land's read of its edit and the reset that sets it aside would be lost by the reset
func TestCarryHoldsWhenTheEditChangesBeforeTheReset(t *testing.T) {
	f, _ := carryFixture(t)
	f.writeEdit(t, "code.go", carryEdit)
	old := beforeCarryReset
	beforeCarryReset = func(project string, carried []*carriedEdit) {
		writeFile(t, filepath.Join(project, "code.go"), carryWrote)
	}
	restoreAfterStages(t, func() { beforeCarryReset = old })
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := f.press(t, "code.go")
	f.assertHeld(t, land, head, "code.go")
	if !land.Dirty || !slices.Equal(land.Overlap, []string{"code.go"}) {
		t.Fatalf("land = %+v, want a dirty hold whose overlap names the file that changed", land)
	}
	if !strings.Contains(land.Reason, "changed") {
		t.Fatalf("reason = %q, want it to say the edit changed", land.Reason)
	}
	if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryWrote {
		t.Fatalf("code.go = %q, want the agent's write, which the land must not reset", got)
	}
	f.assertNoAside(t)
}

func TestCarryHoldsAnAddOnlyOverlapInACodeFile(t *testing.T) {
	t.Run("a file .arc/union-merge does not list", func(t *testing.T) {
		f, _ := carryFixtureOf(t, carryAdds)
		f.writeEdit(t, "code.go", carryTail)
		head := gitCmd(t, f.project, "rev-parse", "main")

		land := f.press(t, "code.go")
		f.assertHeld(t, land, head, "code.go (does not merge cleanly)")
		if !land.Dirty || !slices.Equal(land.Overlap, []string{"code.go"}) {
			t.Fatalf("land = %+v, want a dirty hold whose overlap lists code.go", land)
		}
		if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryTail {
			t.Fatalf("code.go = %q, want the edit byte for byte as it was", got)
		}
	})
	// the add-only resolve stays for listed files: the same two added lines carry
	t.Run("the same edit to a listed file carries", func(t *testing.T) {
		f, _ := carryFixtureOf(t, carryAdds)
		commitOnBase(t, f.project, ".arc/union-merge", "code.go\n")
		f.writeEdit(t, "code.go", carryTail)

		land := f.press(t, "code.go")
		if land == nil || land.State != LandState_Landed {
			t.Fatalf("land = %+v, want landed", land)
		}
		if got, want := f.checkoutText(t, "code.go"), carryBase+"added by the run\nadded by the agent\n"; got != want {
			t.Fatalf("code.go = %q, want the run's line first, then the edit's: %q", got, want)
		}
	})
}

func TestOverlapHoldWithoutCarryIsUnchanged(t *testing.T) {
	for _, force := range []bool{false, true} {
		name := "a press with no list"
		if force {
			name = "a forced press with no list"
		}
		t.Run(name, func(t *testing.T) {
			f, _ := carryFixture(t)
			f.writeEdit(t, "code.go", carryEdit)
			head := gitCmd(t, f.project, "rev-parse", "main")

			land := f.landRun(t, force)
			f.assertHeld(t, land, head, "unstaged edits to files the run changes: code.go")
			if strings.Contains(land.Reason, "does not merge cleanly") {
				t.Fatalf("reason = %q, want a bare file name for a file no press named", land.Reason)
			}
			if !land.Dirty || !slices.Equal(land.Overlap, []string{"code.go"}) {
				t.Fatalf("land = %+v, want a dirty hold whose overlap lists code.go", land)
			}
			if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryEdit {
				t.Fatalf("code.go = %q, want the edit untouched", got)
			}
		})
	}
	t.Run("staged changes set no overlap", func(t *testing.T) {
		f, _ := carryFixture(t)
		writeFile(t, filepath.Join(f.project, "other.txt"), "another session's work\n")
		gitCmd(t, f.project, "add", "other.txt")
		// an overlapping edit beside them: the staged hold comes first, and it is no hold a Land anyway can carry
		f.writeEdit(t, "code.go", carryEdit)
		head := gitCmd(t, f.project, "rev-parse", "main")

		land := f.landRun(t, false)
		f.assertHeld(t, land, head, "staged changes")
		if !land.Dirty || len(land.Overlap) > 0 {
			t.Fatalf("land = %+v, want a dirty hold with no overlap", land)
		}
	})
	t.Run("another branch sets no overlap", func(t *testing.T) {
		f, _ := carryFixture(t)
		gitCmd(t, f.project, "checkout", "-b", "x")
		head := gitCmd(t, f.project, "rev-parse", "main")

		land := f.landRun(t, false)
		f.assertHeld(t, land, head, "the checkout is on x, not main")
		if len(land.Overlap) > 0 {
			t.Fatalf("land = %+v, want no overlap", land)
		}
	})
}

func TestCarryHoldsAnOverlapThePressDidNotName(t *testing.T) {
	f, _ := carryFixture(t, "code.go", "second.go")
	f.writeEdit(t, "code.go", carryEdit)
	f.writeEdit(t, "second.go", carryEdit)
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := f.press(t, "code.go")
	f.assertHeld(t, land, head, "files the run changes: second.go")
	if strings.Contains(land.Reason, "code.go") || strings.Contains(land.Reason, "does not merge cleanly") {
		t.Fatalf("reason = %q, want only the file the press did not name, by its bare name", land.Reason)
	}
	if !land.Dirty || !slices.Equal(land.Overlap, []string{"second.go"}) {
		t.Fatalf("land = %+v, want a dirty hold whose overlap lists second.go", land)
	}
	for _, file := range []string{"code.go", "second.go"} {
		if got := readFile(t, filepath.Join(f.project, file)); got != carryEdit {
			t.Fatalf("%s = %q, want the edit untouched", file, got)
		}
	}
	f.assertNoAside(t)
}

func TestCarryDoesNotSurviveARetry(t *testing.T) {
	t.Run("a land held on a clash, requeued once the checkout is clean", func(t *testing.T) {
		f, _ := carryFixture(t)
		f.writeEdit(t, "code.go", carryClash)
		head := gitCmd(t, f.project, "rev-parse", "main")
		f.assertHeld(t, f.press(t, "code.go"), head, "code.go (does not merge cleanly)")
		if got := queuedPressCarry(f.ownerID); got != nil {
			t.Fatalf("a held land kept its press's list %q", got)
		}

		// the agent reworks its edit, which now carries cleanly: the retry has no list, so it still holds
		f.writeEdit(t, "code.go", carryEdit)
		retryHeldLands(f.ctx)
		waitLandStages(t)
		if got := f.owner(t).Land; got == nil || got.State != LandState_Held || !got.Dirty {
			t.Fatalf("land = %+v, want it still held: a retry carries nothing", got)
		}
		if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit untouched", got)
		}
		if got := gitCmd(t, f.project, "rev-parse", "main"); got != head {
			t.Fatalf("main moved from %s to %s", head, got)
		}

		// the edit is gone: the retry lands the run, with nothing carried
		gitCmd(t, f.project, "checkout", "--", "code.go")
		retryHeldLands(f.ctx)
		waitLandStages(t)
		f.driveLandLineUntil(t, f.ownerID)
		got := f.landOf(t, f.ownerID)
		if got == nil || got.State != LandState_Landed {
			t.Fatalf("land = %+v, want landed once the checkout is clean", got)
		}
		for _, note := range got.Notes {
			if strings.Contains(note, "unsaved edit") {
				t.Fatalf("notes = %q, want none about a carried edit", got.Notes)
			}
		}
		if text := f.checkoutText(t, "code.go"); text != carryRun {
			t.Fatalf("code.go = %q, want the run's version", text)
		}
	})
	t.Run("a failed final stage's forced land", func(t *testing.T) {
		f, _ := carryFixture(t)
		f.setFinal(t, &waveobj.FinalStage{State: FinalState_Failed, Round: 2, Detail: "Check failed"})
		f.writeEdit(t, "code.go", carryEdit)
		head := gitCmd(t, f.project, "rev-parse", "main")

		land := f.landRun(t, true)
		f.assertHeld(t, land, head, "unstaged edits to files the run changes: code.go")
		if !land.Dirty || !land.Force || !slices.Equal(land.Overlap, []string{"code.go"}) {
			t.Fatalf("land = %+v, want a forced dirty hold on the overlap: force alone carries nothing", land)
		}
		if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit untouched", got)
		}
	})
}

func TestQueuedPressCarriesInItsTurn(t *testing.T) {
	t.Run("the list is used when the land driver gives the land its turn, and dropped after", func(t *testing.T) {
		f, _ := carryFixture(t)
		f.writeEdit(t, "code.go", carryEdit)
		project := f.projectPath(t)
		if !tryTakeTurn(project, "someone-else") {
			t.Fatal("the turn was not free")
		}

		land := f.press(t, "code.go")
		if land == nil || land.State != LandState_Queued || !land.Force {
			t.Fatalf("land = %+v, want a forced land queued behind the land in its turn", land)
		}
		if got := queuedPressCarry(f.ownerID); !slices.Equal(got, []string{"code.go"}) {
			t.Fatalf("the press's list = %q while queued, want code.go", got)
		}
		if stored := f.landOf(t, f.ownerID); stored.State != LandState_Queued || len(stored.Overlap) > 0 {
			t.Fatalf("stored land = %+v, want queued, with the list kept off it", stored)
		}
		if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit untouched while the land waits", got)
		}

		releaseTurn(project, "someone-else")
		f.driveLandLineUntil(t, f.ownerID)
		got := f.landOf(t, f.ownerID)
		if got == nil || got.State != LandState_Landed || len(got.Notes) != 1 || got.Notes[0] != keptEditNote("code.go") {
			t.Fatalf("land = %+v, want landed with the carried file noted", got)
		}
		if text := f.checkoutText(t, "code.go"); text != carryBoth {
			t.Fatalf("code.go = %q, want the run's version with the edit on top: %q", text, carryBoth)
		}
		if list := queuedPressCarry(f.ownerID); list != nil {
			t.Fatalf("the press's list = %q after the land, want it dropped", list)
		}
	})
	t.Run("the list is dropped when the land's turn ends in a hold", func(t *testing.T) {
		f, _ := carryFixture(t)
		f.writeEdit(t, "code.go", carryClash)
		project := f.projectPath(t)
		if !tryTakeTurn(project, "someone-else") {
			t.Fatal("the turn was not free")
		}
		if land := f.press(t, "code.go"); land.State != LandState_Queued {
			t.Fatalf("land = %+v, want queued", land)
		}

		releaseTurn(project, "someone-else")
		f.driveLandLineUntil(t, f.ownerID)
		head := gitCmd(t, f.project, "rev-parse", "main")
		f.assertHeld(t, f.landOf(t, f.ownerID), head, "code.go (does not merge cleanly)")
		if list := queuedPressCarry(f.ownerID); list != nil {
			t.Fatalf("the press's list = %q after a hold, want it dropped", list)
		}
	})
	t.Run("a later press with no list clears it", func(t *testing.T) {
		f, _ := carryFixture(t)
		f.writeEdit(t, "code.go", carryEdit)
		project := f.projectPath(t)
		if !tryTakeTurn(project, "someone-else") {
			t.Fatal("the turn was not free")
		}
		if land := f.press(t, "code.go"); land.State != LandState_Queued {
			t.Fatalf("land = %+v, want queued", land)
		}
		if land := f.landRun(t, true); land.State != LandState_Queued {
			t.Fatalf("land = %+v, want it still queued", land)
		}
		if list := queuedPressCarry(f.ownerID); list != nil {
			t.Fatalf("the press's list = %q after a press with none, want it cleared", list)
		}

		releaseTurn(project, "someone-else")
		f.driveLandLineUntil(t, f.ownerID)
		head := gitCmd(t, f.project, "rev-parse", "main")
		f.assertHeld(t, f.landOf(t, f.ownerID), head, "files the run changes: code.go")
		if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit untouched", got)
		}
	})
}

// carriedRepo is a repo whose main holds code.go, whose wave/run changes the top of it, with the checkout's unsaved
// edit to its end carried: set aside under the git dir, the checkout's file back at HEAD, ready for a merge.
func carriedRepo(t *testing.T) (dir, pre, aside string, carried []*carriedEdit) {
	t.Helper()
	ctx := context.Background()
	dir = newGitRepo(t)
	commitOnBase(t, dir, "code.go", carryBase)
	gitCmd(t, dir, "checkout", "-b", "wave/run")
	commitOnBranch(t, dir, "code.go", carryRun)
	gitCmd(t, dir, "checkout", "main")
	writeFile(t, filepath.Join(dir, "code.go"), carryEdit)
	c, err := carryableEdit(ctx, dir, "wave/run", "code.go", true)
	if err != nil || c == nil {
		t.Fatalf("carryableEdit = %+v, %v, want the edit", c, err)
	}
	pre = gitCmd(t, dir, "rev-parse", "HEAD")
	carried = []*carriedEdit{c}
	aside, changed, err := setAsideEdits(ctx, dir, "run", carried)
	if err != nil || len(changed) > 0 {
		t.Fatalf("setAsideEdits = %q, %q, %v", aside, changed, err)
	}
	return dir, pre, aside, carried
}

// a file the agent wrote after the land reset it stays: the land puts nothing over a write it did not read
func TestPutBackLeavesAFileWrittenDuringTheMerge(t *testing.T) {
	ctx := context.Background()
	t.Run("putBackEdits leaves the write and keeps the saved copy", func(t *testing.T) {
		dir, pre, aside, carried := carriedRepo(t)
		gitCmd(t, dir, "merge", "--no-ff", "-m", "land", "wave/run")
		writeFile(t, filepath.Join(dir, "code.go"), carryWrote)

		notes := putBackEdits(ctx, dir, pre, aside, carried)
		saved := filepath.Join(aside, "code.go")
		if len(notes) != 1 || !strings.Contains(notes[0], "code.go") || !strings.Contains(notes[0], saved) {
			t.Fatalf("notes = %q, want one that names code.go and %s", notes, saved)
		}
		if got := readFile(t, filepath.Join(dir, "code.go")); got != carryWrote {
			t.Fatalf("code.go = %q, want the agent's write left as it is", got)
		}
		if got := readFile(t, saved); got != carryEdit {
			t.Fatalf("the saved copy = %q, want the edit", got)
		}
	})
	t.Run("putBackEdits puts the edit back while the file holds the merged version", func(t *testing.T) {
		dir, pre, aside, carried := carriedRepo(t)
		gitCmd(t, dir, "merge", "--no-ff", "-m", "land", "wave/run")

		if notes := putBackEdits(ctx, dir, pre, aside, carried); len(notes) != 0 {
			t.Fatalf("notes = %q, want none for an edit nobody named", notes)
		}
		if got := strings.ReplaceAll(readFile(t, filepath.Join(dir, "code.go")), "\r\n", "\n"); got != carryBoth {
			t.Fatalf("code.go = %q, want the run's version with the edit on top: %q", got, carryBoth)
		}
		if _, err := os.Stat(aside); !os.IsNotExist(err) {
			t.Fatalf("the set-aside copies were left in %s: %v", aside, err)
		}
	})
	t.Run("restoreEdits leaves the write and keeps the saved copy", func(t *testing.T) {
		dir, pre, aside, carried := carriedRepo(t)
		writeFile(t, filepath.Join(dir, "code.go"), carryWrote)

		notes := restoreEdits(ctx, carried, dir, aside, pre)
		saved := filepath.Join(aside, "code.go")
		if len(notes) != 1 || !strings.Contains(notes[0], "code.go") || !strings.Contains(notes[0], saved) {
			t.Fatalf("notes = %q, want one that names code.go and %s", notes, saved)
		}
		if got := readFile(t, filepath.Join(dir, "code.go")); got != carryWrote {
			t.Fatalf("code.go = %q, want the agent's write left as it is", got)
		}
		if got := readFile(t, saved); got != carryEdit {
			t.Fatalf("the saved copy = %q, want the edit", got)
		}
	})
	t.Run("restoreEdits puts the edit back while the file holds the version before the merge", func(t *testing.T) {
		dir, pre, aside, carried := carriedRepo(t)

		if notes := restoreEdits(ctx, carried, dir, aside, pre); len(notes) != 0 {
			t.Fatalf("notes = %q, want none", notes)
		}
		if got := readFile(t, filepath.Join(dir, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit back byte for byte", got)
		}
		if _, err := os.Stat(aside); !os.IsNotExist(err) {
			t.Fatalf("the set-aside copies were left in %s: %v", aside, err)
		}
	})
	t.Run("restoreEdits keeps a file that already holds the edit", func(t *testing.T) {
		dir, pre, aside, carried := carriedRepo(t)
		writeFile(t, filepath.Join(dir, "code.go"), carryEdit) // a reset that never happened

		if notes := restoreEdits(ctx, carried, dir, aside, pre); len(notes) != 0 {
			t.Fatalf("notes = %q, want none", notes)
		}
		if got := readFile(t, filepath.Join(dir, "code.go")); got != carryEdit {
			t.Fatalf("code.go = %q, want the edit", got)
		}
	})
}

// refuseCommitsWriting is refuseCommits with a hook that also writes content over file, as another agent does while
// the merge runs: commit-msg runs after git has written the merge's result to the checkout and staged it. The hook
// unstages file first, so the write is a change to a file the merge left at HEAD in the index: git merge --abort
// (reset --merge) then keeps the write, as it keeps any unstaged edit outside the merge, instead of failing on the
// file with "not uptodate" and leaving the checkout mid-merge.
func refuseCommitsWriting(t *testing.T, dir, file, content string) {
	t.Helper()
	if strings.Contains(file+content, "'") {
		t.Fatalf("the hook script single-quotes %q and %q", file, content)
	}
	hook := filepath.Join(gitCmd(t, dir, "rev-parse", "--git-common-dir"), "hooks", "commit-msg")
	if !filepath.IsAbs(hook) {
		hook = filepath.Join(dir, hook)
	}
	script := "#!/bin/sh\necho refused by hook >&2\ngit reset -q -- '" + file + "'\nprintf '%s' '" + content + "' > '" + file + "'\nexit 1\n"
	writeFile(t, hook, script)
	if err := os.Chmod(hook, 0o755); err != nil {
		t.Fatal(err)
	}
}

// a merge git refuses after the land reset a carried file, with the file written in the meantime: the land leaves the
// write alone, and the hold's reason carries restoreEdits' note after the merge refusal, so the person finds the saved
// edit
func TestCarryNotesAPutBackOnAFailedMerge(t *testing.T) {
	f, _ := carryFixture(t)
	f.writeEdit(t, "code.go", carryEdit)
	refuseCommitsWriting(t, f.project, "code.go", carryWrote)
	head := gitCmd(t, f.project, "rev-parse", "main")

	land := f.press(t, "code.go")
	f.assertHeld(t, land, head, "git refused the merge")
	refusal, note, ok := strings.Cut(land.Reason, "; the uncommitted edit to code.go was not put back")
	if !ok || !strings.Contains(refusal, "refused by hook") {
		t.Fatalf("reason = %q, want the merge's refusal, then %q", land.Reason, "; the uncommitted edit to code.go was not put back")
	}
	if mergeInProgress(f.project) {
		t.Fatal("the refused merge was left in progress")
	}
	if got := readFile(t, filepath.Join(f.project, "code.go")); got != carryWrote {
		t.Fatalf("code.go = %q, want what was written during the merge", got)
	}
	// the note names the copy the person recovers the edit from
	_, saved, ok := strings.Cut(note, "the edit is saved at ")
	if !ok {
		t.Fatalf("reason = %q, want its note to say where the edit is saved", land.Reason)
	}
	if got := readFile(t, saved); got != carryEdit {
		t.Fatalf("the saved copy %s = %q, want the press's edit %q", saved, got, carryEdit)
	}
}

func TestWatchdogSavesTheCurrentOverlap(t *testing.T) {
	f, _ := carryFixture(t, "code.go", "second.go")
	// a fixture's hold is a seeded page, not a land: a retry must not rewrite it, or requeue it
	other := f.addLandRun(t, "x.txt")
	fixture := &waveobj.RunLand{State: LandState_Held, Reason: "the checkout has unstaged edits to files the run changes: stale.txt", Dirty: true, Overlap: []string{"stale.txt"}, Fixture: true}
	f.seedLand(t, other, fixture)

	f.writeEdit(t, "code.go", carryEdit)
	land := f.landRun(t, false)
	if land.State != LandState_Held || !slices.Equal(land.Overlap, []string{"code.go"}) {
		t.Fatalf("land = %+v, want a hold that lists code.go", land)
	}

	// a second file joins the overlap
	f.writeEdit(t, "second.go", carryEdit)
	retryHeldLands(f.ctx)
	waitLandStages(t)
	got := f.owner(t).Land
	if got == nil || got.State != LandState_Held || !got.Dirty || got.Force {
		t.Fatalf("land = %+v, want the same dirty hold", got)
	}
	if want := []string{"code.go", "second.go"}; !slices.Equal(got.Overlap, want) || got.Reason != overlapReason(want, nil) {
		t.Fatalf("land = %+v, want the overlap %q and its reason", got, want)
	}

	// the first file goes
	gitCmd(t, f.project, "checkout", "--", "code.go")
	retryHeldLands(f.ctx)
	waitLandStages(t)
	got = f.owner(t).Land
	if want := []string{"second.go"}; got == nil || got.State != LandState_Held || !slices.Equal(got.Overlap, want) || got.Reason != overlapReason(want, nil) {
		t.Fatalf("land = %+v, want the overlap %q and its reason", got, want)
	}

	// a hold made before the overlap was saved gets it on the next tick
	f.seedLand(t, f.ownerID, &waveobj.RunLand{State: LandState_Held, Reason: "the checkout has unstaged edits to files the run changes: second.go", Dirty: true})
	retryHeldLands(f.ctx)
	waitLandStages(t)
	if got = f.owner(t).Land; got == nil || got.State != LandState_Held || !slices.Equal(got.Overlap, []string{"second.go"}) {
		t.Fatalf("land = %+v, want the overlap saved on an older hold", got)
	}

	if got := f.landOf(t, other); !reflect.DeepEqual(got, fixture) {
		t.Fatalf("fixture land = %+v, want it left as written: %+v", got, fixture)
	}
}
