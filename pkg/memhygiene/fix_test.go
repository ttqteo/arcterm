// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	fixTestDup        = "---\nname: dup\n---\nalpha rule, again\n"
	fixTestIndex      = "- [A](a.md) — alpha\n- [B](b.md) — beta\n"
	fixTestIndexFixed = fixTestIndex + "- [Loose](loose.md) — not linked\n"
	fixTestLooseFixed = "---\nname: loose\n---\nnot linked\n"
)

// fixTestProject registers name with two memories that have lint findings besides the two clean ones of
// checkTestSimple: loose.md has no name and no index line, dup.md has a name and no index line. The code-only pass
// has raised their two lint Reviews.
func fixTestProject(t *testing.T, env *checkTestEnv, name string) string {
	t.Helper()
	old := askRuntimeFn
	askRuntimeFn = func() string { return "claude" }
	t.Cleanup(func() { askRuntimeFn = old })
	// the runs a test starts finish before the seams above are put back
	t.Cleanup(fixWG.Wait)
	folder := checkTestSimple(t, env, name)
	writeFile(t, filepath.Join(folder, "loose.md"), checkTestLoose)
	writeFile(t, filepath.Join(folder, "dup.md"), fixTestDup)
	quickTestRun(t, name)
	if got := checkTestPendingLint(checkTestLoad(t, name)); len(got) != 2 {
		t.Fatalf("want the lint Reviews of loose.md and dup.md: %+v", got)
	}
	return folder
}

// fixTestJSON is a Fix all reply. index is a string, or nil for null.
func fixTestJSON(t *testing.T, files [][2]string, del []string, index any) string {
	t.Helper()
	list := []map[string]string{}
	for _, f := range files {
		list = append(list, map[string]string{"name": f[0], "body": f[1]})
	}
	if del == nil {
		del = []string{}
	}
	data, err := json.Marshal(map[string]any{"files": list, "delete": del, "index": index})
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

// fixTestGood rewrites loose.md with a name, deletes dup.md and links loose.md in the index.
func fixTestGood(t *testing.T) string {
	t.Helper()
	return fixTestJSON(t, [][2]string{{"loose.md", fixTestLooseFixed}}, []string{"dup.md"}, fixTestIndexFixed)
}

// fixTestRun starts Fix all and waits for the run to end.
func fixTestRun(t *testing.T, project string) *State {
	t.Helper()
	if err := StartFix(project); err != nil {
		t.Fatalf("StartFix(%s): %v", project, err)
	}
	fixWG.Wait()
	return checkTestLoad(t, project)
}

func fixTestSnapshot(t *testing.T, folder string) map[string]string {
	t.Helper()
	entries, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(folder, e.Name()))
		if err != nil {
			t.Fatal(err)
		}
		out[e.Name()] = string(data)
	}
	return out
}

func fixTestChange(st *State) (wshrpc.MemChange, bool) {
	for _, c := range st.Changes {
		if c.Kind == fixKind {
			return c, true
		}
	}
	return wshrpc.MemChange{}, false
}

func fixTestNoFix(t *testing.T, st *State) {
	t.Helper()
	if c, ok := fixTestChange(st); ok {
		t.Fatalf("a fix change was stored: %+v", c)
	}
	if len(st.Batches) != 0 {
		t.Fatalf("a batch was recorded: %+v", st.Batches)
	}
}

func TestFixAppliesTheModelsReplyAsOneChange(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	loose, dup, index := filepath.Join(folder, "loose.md"), filepath.Join(folder, "dup.md"), filepath.Join(folder, "MEMORY.md")
	hashes := map[string]string{}
	for _, p := range []string{loose, dup, index} {
		h, err := HashFile(p)
		if err != nil || h == "" {
			t.Fatalf("hash of %s: %q, %v", p, h, err)
		}
		hashes[p] = h
	}
	aBefore := autoTestRead(t, filepath.Join(folder, "a.md"))
	if _, err := Update("p", func(st *State) error { st.LastError = "an earlier failure"; return nil }); err != nil {
		t.Fatal(err)
	}
	env.setReply(func(string) (string, error) { return fixTestGood(t), nil })
	published := quickTestPublishes(t)

	st := fixTestRun(t, "p")

	// the one call: the two memories with their findings and whole text, the index, and no clean memory
	if len(env.prompts) != 1 {
		t.Fatalf("want one model call, got %d", len(env.prompts))
	}
	for _, want := range []string{
		"### loose.md", "### dup.md", "Has no name: in its frontmatter", "Not in the index, so no session loads it",
		"not linked", "alpha rule, again", "- [A](a.md) — alpha", "----- begin MEMORY.md -----", "----- begin loose.md -----",
	} {
		if !strings.Contains(env.prompts[0], want) {
			t.Errorf("the prompt lacks %q:\n%s", want, env.prompts[0])
		}
	}
	for _, unwanted := range []string{"### a.md", "### b.md", "Taskfile.yml has"} {
		if strings.Contains(env.prompts[0], unwanted) {
			t.Errorf("the prompt holds %q", unwanted)
		}
	}

	// on disk: loose.md rewritten, dup.md gone, the index rewritten, the clean memory untouched
	disk := fixTestSnapshot(t, folder)
	if disk["loose.md"] != fixTestLooseFixed || disk["MEMORY.md"] != fixTestIndexFixed || disk["a.md"] != aBefore {
		t.Fatalf("the folder after Fix all: %q", disk)
	}
	if _, ok := disk["dup.md"]; ok {
		t.Fatal("dup.md is still there")
	}

	// in the state: one applied fix change, one fix batch, no pending lint Review, no error, not fixing
	if st.Fixing != nil || st.LastError != "" || st.Checking {
		t.Fatalf("fixing/lasterror/checking = %v/%q/%v after a fix that applied", st.Fixing, st.LastError, st.Checking)
	}
	fix, ok := fixTestChange(st)
	if !ok || len(st.Changes) != 1 {
		t.Fatalf("want the fix as the only change: %+v", st.Changes)
	}
	if fix.Title != "Fix all" || fix.Status != checkStatusApplied || fix.ApplyId == "" || fix.BackupUntil <= time.Now().UnixMilli() || fix.DecidedAt == 0 {
		t.Fatalf("the fix change is not applied with a backup: %+v", fix)
	}
	if Pending(fix) {
		t.Fatal("an applied fix counts as pending")
	}
	if !slices.Equal(fix.Op.Memories, []string{"loose.md", "dup.md"}) || fix.Op.Folder != folder {
		t.Fatalf("op = %+v, want the memory files written or deleted in the folder", fix.Op)
	}
	wantWrites := []wshrpc.MemWrite{{Name: "loose.md", Body: fixTestLooseFixed}, {Name: "dup.md", Remove: true}, {Name: "MEMORY.md", Body: fixTestIndexFixed}}
	if !slices.Equal(fix.Op.Writes, wantWrites) {
		t.Fatalf("writes = %+v, want %+v", fix.Op.Writes, wantWrites)
	}
	wantFiles := []wshrpc.MemFileRef{{Path: loose, Sha256: hashes[loose]}, {Path: dup, Sha256: hashes[dup]}, {Path: index, Sha256: hashes[index]}}
	if !slices.Equal(fix.Files, wantFiles) {
		t.Fatalf("files = %+v, want the hashes the prompt was built from: %+v", fix.Files, wantFiles)
	}
	if len(fix.Diffs) != 3 || fix.Diffs[0].Path != "loose.md" || fix.Diffs[1].Path != "dup.md" || fix.Diffs[2].Path != "MEMORY.md" {
		t.Fatalf("diffs = %+v, want one per file", fix.Diffs)
	}
	if !slices.Contains(fix.Diffs[0].Lines, wshrpc.MemDiffLine{Sign: "+", Text: "name: loose"}) {
		t.Fatalf("the diff of loose.md doesn't show the added name: %+v", fix.Diffs[0])
	}
	if fix.Diffs[1].Note != "deleted · "+judgeBytes(len(fixTestDup)) {
		t.Fatalf("the diff of dup.md = %+v", fix.Diffs[1])
	}
	if fix.Evidence == nil || fix.DocLines == nil || fix.Files == nil || fix.Diffs == nil {
		t.Fatalf("a nil list the frontend reads as an array: %+v", fix)
	}
	if len(st.Batches) != 1 {
		t.Fatalf("want one batch: %+v", st.Batches)
	}
	b := st.Batches[0]
	if b.Kind != wshrpc.MemBatch_Fix || b.Id == "" || !slices.Equal(b.ChangeIds, []string{fix.Id}) || b.Skipped == nil || len(b.Skipped) != 0 {
		t.Fatalf("batch = %+v, want one fix batch of the change", b)
	}
	if b.IndexBefore.Lines != 2 || b.IndexAfter.Lines != 3 || st.Index.Lines != 3 {
		t.Fatalf("index before/after/now = %d/%d/%d lines, want 2/3/3", b.IndexBefore.Lines, b.IndexAfter.Lines, st.Index.Lines)
	}
	if got := checkTestPendingLint(st); len(got) != 0 {
		t.Fatalf("the lint Reviews of what was fixed stayed: %+v", got)
	}
	// the backup is on disk, so Undo has something to restore
	if _, err := os.Stat(filepath.Join(entryBackupRoot(), fix.ApplyId, applyManifestName)); err != nil {
		t.Fatalf("no backup manifest: %v", err)
	}
	if published.Load() == 0 {
		t.Fatal("no update event was published")
	}
	quickTestIDs(t, st)
}

func TestFixDecideUndoRemovesTheChangeAndRestoresEveryByte(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	before := fixTestSnapshot(t, folder)
	env.setReply(func(string) (string, error) { return fixTestGood(t), nil })
	fix, _ := fixTestChange(fixTestRun(t, "p"))

	p := checkTestDecide(t, "p", fix.Id, "undo")
	fixWG.Wait()

	if after := fixTestSnapshot(t, folder); !maps.Equal(after, before) {
		t.Fatalf("the folder after the undo:\n got %q\nwant %q", after, before)
	}
	if _, ok := fixTestChange(&State{MemHygieneProject: *p}); ok || len(p.Batches) != 0 {
		t.Fatalf("the undone fix stayed in the answer: changes %+v, batches %+v", p.Changes, p.Batches)
	}
	st := checkTestLoad(t, "p")
	fixTestNoFix(t, st)
	// the pass that follows the undo raises what the fix had fixed
	if got := checkTestPendingLint(st); len(got) != 2 {
		t.Fatalf("want the two lint Reviews back: %+v", st.Changes)
	}
	if st.Index.Lines != 2 {
		t.Fatalf("index = %+v after the undo, want 2 lines", st.Index)
	}
	// a fix that was undone is not applied again by a later press of Undo
	if _, err := Decide("p", fix.Id, "undo"); err == nil {
		t.Fatal("undoing a fix that is gone succeeded")
	}
}

func TestFixFileChangedWhileTheModelRanWritesNothing(t *testing.T) {
	for _, edited := range []string{"loose.md", "dup.md", "MEMORY.md"} {
		t.Run(edited, func(t *testing.T) {
			env := checkTestSetup(t)
			folder := fixTestProject(t, env, "p")
			var editErr error
			env.setReply(func(string) (string, error) {
				editErr = os.WriteFile(filepath.Join(folder, edited), []byte("edited by hand\n"), 0o644)
				return fixTestGood(t), nil
			})
			before := fixTestSnapshot(t, folder)

			st := fixTestRun(t, "p")

			if editErr != nil {
				t.Fatal(editErr)
			}
			// nothing written but the person's own edit
			want := maps.Clone(before)
			want[edited] = "edited by hand\n"
			if after := fixTestSnapshot(t, folder); !maps.Equal(after, want) {
				t.Fatalf("the folder after a conflicted fix:\n got %q\nwant %q", after, want)
			}
			fixTestNoFix(t, st)
			if st.Fixing != nil {
				t.Fatal("still fixing")
			}
			if want := "Fix all wrote nothing: " + edited + " changed while the model ran; press Fix all again"; st.LastError != want {
				t.Fatalf("lasterror = %q, want %q", st.LastError, want)
			}
			// the lint Reviews are still open, so the badge still counts them (a replaced index also leaves a.md and
			// b.md unlisted, so there can be more)
			for _, name := range []string{"loose.md", "dup.md"} {
				if r, ok := checkTestReviewOf(st, name); !ok || !r.Lint {
					t.Fatalf("the lint Review of %s is gone: %+v", name, st.Changes)
				}
			}
			if _, err := os.Stat(entryBackupRoot()); err == nil {
				entries, _ := os.ReadDir(entryBackupRoot())
				if len(entries) != 0 {
					t.Fatalf("a conflicted fix left a backup: %v", entries)
				}
			}
		})
	}
}

func TestFixRefusesAnotherStartWhileOneRuns(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	review := checkTestPendingLint(checkTestLoad(t, "p"))[0]
	before := fixTestSnapshot(t, folder)
	started, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	unblock := func() { once.Do(func() { close(release) }) }
	t.Cleanup(func() { unblock(); fixWG.Wait() })
	env.setReply(func(string) (string, error) {
		close(started)
		<-release
		return fixTestGood(t), nil
	})

	if err := StartFix("p"); err != nil {
		t.Fatal(err)
	}
	<-started
	st := checkTestLoad(t, "p")
	if st.Fixing == nil || st.Fixing.ChangeId != "" || st.Fixing.StartedAt == 0 || st.Fixing.Runtime != "claude" {
		t.Fatalf("fixing = %+v while the model runs", st.Fixing)
	}
	for what, err := range map[string]error{
		"a second Fix all": StartFix("p"),
		"a check":          StartCheck("p"),
		"an ask":           StartAsk("p", review.Id),
	} {
		if err == nil {
			t.Errorf("%s was started while Fix all runs", what)
		}
	}
	st = checkTestLoad(t, "p")
	if st.Checking || st.Asking != nil || len(st.AskWaiting) != 0 || st.Fixing == nil {
		t.Fatalf("a refused call changed the state: checking %v, asking %+v, waiting %v, fixing %+v", st.Checking, st.Asking, st.AskWaiting, st.Fixing)
	}
	if got := fixTestSnapshot(t, folder); !maps.Equal(got, before) {
		t.Fatal("a file was written before the model answered")
	}

	unblock()
	fixWG.Wait()
	st = checkTestLoad(t, "p")
	if st.Fixing != nil {
		t.Fatalf("still fixing after the run ended: %+v", st.Fixing)
	}
	if _, ok := fixTestChange(st); !ok {
		t.Fatalf("the run that was started did not apply: %+v", st.Changes)
	}
	if n := len(env.prompts); n != 1 {
		t.Fatalf("%d model calls, want the one", n)
	}
}

func TestFixRefusesBeforeItStarts(t *testing.T) {
	lintReview := func(folder, memory string) wshrpc.MemChange {
		return wshrpc.MemChange{
			Id: "lint-" + memory, Kind: reviewKind, Lint: true, Status: splitStatusOpen,
			Op: wshrpc.MemOp{Folder: folder, Memories: []string{memory}},
		}
	}
	update := func(t *testing.T, project string, fn func(st *State)) {
		t.Helper()
		if _, err := Update(project, func(st *State) error { fn(st); return nil }); err != nil {
			t.Fatal(err)
		}
	}
	cases := []struct {
		name  string
		setup func(t *testing.T, env *checkTestEnv) string
		want  string
	}{
		{"unregistered", func(t *testing.T, env *checkTestEnv) string { return "nope" }, "not a registered project"},
		{"no lint finding", func(t *testing.T, env *checkTestEnv) string {
			checkTestSimple(t, env, "p")
			quickTestRun(t, "p")
			return "p"
		}, "no lint finding"},
		{"only a Review that is not lint", func(t *testing.T, env *checkTestEnv) string {
			folder := checkTestSimple(t, env, "p")
			r := lintReview(folder, "a.md")
			r.Lint = false
			update(t, "p", func(st *State) { st.Changes = append(st.Changes, r) })
			return "p"
		}, "no lint finding"},
		{"shares its folder", func(t *testing.T, env *checkTestEnv) string {
			_, shared, _ := checkTestSharing(t, env)
			update(t, "ca", func(st *State) { st.Changes = append(st.Changes, lintReview(shared, "hk.md")) })
			return "ca"
		}, "shares its memory folder"},
		{"skipped by discovery", func(t *testing.T, env *checkTestEnv) string {
			missing := filepath.Join(t.TempDir(), "missing")
			env.mu.Lock()
			env.registry["gone"] = missing
			env.mu.Unlock()
			update(t, "gone", func(st *State) { st.Changes = append(st.Changes, lintReview(missing, "x.md")) })
			return "gone"
		}, "nothing to fix"},
		{"being checked", func(t *testing.T, env *checkTestEnv) string {
			fixTestProject(t, env, "p")
			update(t, "p", func(st *State) { st.Checking = true })
			return "p"
		}, "being checked"},
		{"asking an agent", func(t *testing.T, env *checkTestEnv) string {
			fixTestProject(t, env, "p")
			update(t, "p", func(st *State) {
				st.Asking = &wshrpc.MemAsk{ChangeId: "x", StartedAt: time.Now().UnixMilli(), Runtime: "claude"}
			})
			return "p"
		}, "asking an agent"},
		{"already fixing", func(t *testing.T, env *checkTestEnv) string {
			fixTestProject(t, env, "p")
			update(t, "p", func(st *State) { st.Fixing = &wshrpc.MemAsk{StartedAt: time.Now().UnixMilli(), Runtime: "claude"} })
			return "p"
		}, "already running"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			env := checkTestSetup(t)
			project := tc.setup(t, env)
			before := checkTestLoad(t, project)

			err := StartFix(project)

			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("StartFix = %v, want an error with %q", err, tc.want)
			}
			fixWG.Wait()
			if len(env.prompts) != 0 {
				t.Fatalf("a refused Fix all made %d model calls", len(env.prompts))
			}
			after := checkTestLoad(t, project)
			if (before.Fixing == nil) != (after.Fixing == nil) || after.LastError != before.LastError {
				t.Fatalf("a refusal changed the state: fixing %+v -> %+v, lasterror %q -> %q", before.Fixing, after.Fixing, before.LastError, after.LastError)
			}
		})
	}
}

func TestFixBadRepliesWriteNothing(t *testing.T) {
	good := func(t *testing.T) string { return fixTestGood(t) }
	cases := []struct {
		name  string
		reply func(t *testing.T) string
		want  string
	}{
		{"not json", func(t *testing.T) string { return "I fixed the memories." }, "not the JSON object asked for"},
		{"truncated", func(t *testing.T) string { return good(t)[:len(good(t))/2] }, "not the JSON object asked for"},
		{"prose around the object", func(t *testing.T) string { return "Here you go: " + good(t) }, "not the JSON object asked for"},
		{"more after the object", func(t *testing.T) string { return good(t) + " done" }, "more after the object"},
		{"an unknown key", func(t *testing.T) string {
			return `{"files": [], "delete": [], "index": null, "note": "hi"}`
		}, `unknown field "note"`},
		{"a body that is not text", func(t *testing.T) string {
			return `{"files": [{"name": "loose.md", "body": 5}], "delete": [], "index": null}`
		}, "not the JSON object asked for"},
		{"a name it wasn't sent", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"zzz.md", "x\n"}}, nil, nil)
		}, "not one of the memories it was sent"},
		{"a memory that has no finding", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"a.md", "x\n"}}, nil, nil)
		}, "not one of the memories it was sent"},
		{"the index as a file", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"MEMORY.md", "x\n"}}, nil, nil)
		}, "not one of the memories it was sent"},
		{"a deleted name it wasn't sent", func(t *testing.T) string {
			return fixTestJSON(t, nil, []string{"b.md"}, nil)
		}, "not one of the memories it was sent"},
		{"a slash in a name", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"sub/loose.md", "x\n"}}, nil, nil)
		}, "path separator"},
		{"a backslash in a name", func(t *testing.T) string {
			return fixTestJSON(t, nil, []string{`..\loose.md`}, nil)
		}, "path separator"},
		{"a file written and deleted", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"loose.md", fixTestLooseFixed}}, []string{"loose.md"}, nil)
		}, "both writes and deletes"},
		{"a file written twice", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"loose.md", fixTestLooseFixed}, {"loose.md", fixTestLooseFixed}}, nil, nil)
		}, "twice"},
		{"an empty body", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"loose.md", "  \n"}}, nil, nil)
		}, "an empty body"},
		{"an empty index", func(t *testing.T) string {
			return fixTestJSON(t, [][2]string{{"loose.md", fixTestLooseFixed}}, nil, "")
		}, "an empty body"},
		{"a reply that changes nothing", func(t *testing.T) string { return fixTestJSON(t, nil, nil, nil) }, "changes nothing"},
	}
	// one project for every case: a reply that fails leaves the disk and the changes as they were, which each case checks
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	before := fixTestSnapshot(t, folder)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := Update("p", func(st *State) error { st.LastError = ""; return nil }); err != nil {
				t.Fatal(err)
			}
			calls := len(env.prompts)
			env.setReply(func(string) (string, error) { return tc.reply(t), nil })

			st := fixTestRun(t, "p")

			if after := fixTestSnapshot(t, folder); !maps.Equal(after, before) {
				t.Fatalf("the folder changed:\n got %q\nwant %q", after, before)
			}
			fixTestNoFix(t, st)
			if st.Fixing != nil {
				t.Fatal("still fixing")
			}
			if !strings.HasPrefix(st.LastError, "Fix all failed: ") || !strings.Contains(st.LastError, tc.want) {
				t.Fatalf("lasterror = %q, want one naming Fix all and holding %q", st.LastError, tc.want)
			}
			if got := checkTestPendingLint(st); len(got) != 2 {
				t.Fatalf("want the two lint Reviews still open: %+v", st.Changes)
			}
			if len(env.prompts) != calls+1 {
				t.Fatalf("%d model calls, want 1", len(env.prompts)-calls)
			}
		})
	}
}

func TestFixModelErrorWritesNothing(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	before := fixTestSnapshot(t, folder)
	env.setReply(func(string) (string, error) { return "", errors.New("model down") })

	st := fixTestRun(t, "p")

	if after := fixTestSnapshot(t, folder); !maps.Equal(after, before) {
		t.Fatalf("the folder changed: %q", after)
	}
	fixTestNoFix(t, st)
	if st.Fixing != nil || st.LastError != "Fix all failed: model down" {
		t.Fatalf("fixing/lasterror = %+v/%q", st.Fixing, st.LastError)
	}
}

func TestFixWithNothingLeftToFixDropsTheStaleReviews(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	// the person fixed both memories by hand after the pass that raised their Reviews, so no model call is due
	writeFile(t, filepath.Join(folder, "loose.md"), fixTestLooseFixed)
	writeFile(t, filepath.Join(folder, "MEMORY.md"), fixTestIndexFixed+"- [Dup](dup.md) — dup\n")
	env.setReply(func(string) (string, error) { return fixTestGood(t), nil })

	st := fixTestRun(t, "p")

	if len(env.prompts) != 0 {
		t.Fatalf("a Fix all with nothing left made %d model calls", len(env.prompts))
	}
	fixTestNoFix(t, st)
	if st.Fixing != nil || !strings.HasPrefix(st.LastError, "Fix all failed: ") || !strings.Contains(st.LastError, "is left to fix") {
		t.Fatalf("fixing/lasterror = %+v/%q", st.Fixing, st.LastError)
	}
	// the pass that follows drops the Reviews the person's edit made stale, so Fix all does not fail again and again
	if got := checkTestPendingLint(st); len(got) != 0 {
		t.Fatalf("the stale lint Reviews stayed: %+v", got)
	}
}

func TestFixPanicIsRecorded(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	before := fixTestSnapshot(t, folder)
	env.setReply(func(string) (string, error) { panic("boom") })

	st := fixTestRun(t, "p")

	if st.Fixing != nil || !strings.HasPrefix(st.LastError, "Fix all failed: ") || !strings.Contains(st.LastError, "boom") {
		t.Fatalf("fixing/lasterror = %+v/%q, want the panic recorded and the project free", st.Fixing, st.LastError)
	}
	if after := fixTestSnapshot(t, folder); !maps.Equal(after, before) {
		t.Fatalf("the folder changed: %q", after)
	}
	// the project is free again: another Fix all starts
	env.setReply(func(string) (string, error) { return fixTestGood(t), nil })
	if st = fixTestRun(t, "p"); st.LastError != "" {
		t.Fatalf("a fix after the panic: %q", st.LastError)
	}
}

func TestFixLeavesAMemoryAnotherChangeTakes(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	dup := filepath.Join(folder, "dup.md")
	dupHash, err := HashFile(dup)
	if err != nil {
		t.Fatal(err)
	}
	// a judge change on dup.md is waiting for the person
	judge := wshrpc.MemChange{
		Id: "judge-trim", Kind: judgeKindTrim, Title: "trim dup", Status: splitStatusOpen,
		Files: []wshrpc.MemFileRef{{Path: dup, Sha256: dupHash}},
		Op:    wshrpc.MemOp{Folder: folder, Memories: []string{"dup.md"}, Old: "alpha rule, again\n", New: "again\n"},
	}
	if _, err := Update("p", func(st *State) error { st.Changes = append(st.Changes, judge); return nil }); err != nil {
		t.Fatal(err)
	}
	wantJudge, _ := json.Marshal(judge)
	env.setReply(func(string) (string, error) {
		return fixTestJSON(t, [][2]string{{"loose.md", fixTestLooseFixed}}, nil, fixTestIndexFixed), nil
	})

	st := fixTestRun(t, "p")

	if len(env.prompts) != 1 || !strings.Contains(env.prompts[0], "### loose.md") {
		t.Fatalf("want one prompt that holds loose.md: %q", env.prompts)
	}
	if strings.Contains(env.prompts[0], "### dup.md") || strings.Contains(env.prompts[0], "alpha rule, again") {
		t.Fatalf("a memory another change takes was sent:\n%s", env.prompts[0])
	}
	i := slices.IndexFunc(st.Changes, func(c wshrpc.MemChange) bool { return c.Id == judge.Id })
	if i < 0 {
		t.Fatalf("the judge's change is gone: %+v", st.Changes)
	}
	if got, _ := json.Marshal(st.Changes[i]); string(got) != string(wantJudge) {
		t.Fatalf("the judge's change moved:\nwas %s\nnow %s", wantJudge, got)
	}
	if autoTestRead(t, dup) != fixTestDup {
		t.Fatal("dup.md was written")
	}
	if _, ok := fixTestChange(st); !ok || st.LastError != "" {
		t.Fatalf("the fix of the other memory did not apply: %q", st.LastError)
	}

	// and a reply that touches it fails, whatever it is
	if _, err := Update("p", func(st *State) error {
		st.Changes = slices.DeleteFunc(st.Changes, func(c wshrpc.MemChange) bool { return c.Kind == fixKind })
		st.Batches = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	// a second lint memory, so Fix all has something to send
	writeFile(t, filepath.Join(folder, "loose2.md"), checkTestLoose)
	quickTestRun(t, "p")
	env.setReply(func(string) (string, error) { return fixTestJSON(t, nil, []string{"dup.md"}, nil), nil })
	st = fixTestRun(t, "p")
	if !strings.Contains(st.LastError, "not one of the memories it was sent") || autoTestRead(t, dup) != fixTestDup {
		t.Fatalf("a reply that deletes a memory another change takes: lasterror %q", st.LastError)
	}
}

func TestFixPromptNamesTheTaskfileTasksForATaskFinding(t *testing.T) {
	env := checkTestSetup(t)
	folder := fixTestProject(t, env, "p")
	repo := env.registry["p"]
	writeFile(t, filepath.Join(repo, "Taskfile.yml"), "version: '3'\ntasks:\n    build:\n        cmds: []\n    dev:\n        aliases: [d]\n        cmds: []\n")
	// a named, listed memory that runs a task the Taskfile doesn't have: only the task rule has something to say
	writeFile(t, filepath.Join(folder, "MEMORY.md"), fixTestIndex+"- [Run](run.md) — how to run\n")
	writeFile(t, filepath.Join(folder, "run.md"), "---\nname: run\n---\nStart it with `task serve`.\n")
	quickTestRun(t, "p")
	env.setReply(func(string) (string, error) {
		return fixTestJSON(t, [][2]string{{"run.md", "---\nname: run\n---\nStart it with `task dev`.\n"}}, nil, nil), nil
	})

	st := fixTestRun(t, "p")

	p := env.prompts[0]
	for _, want := range []string{"## The tasks the project's Taskfile.yml has", "build, d, dev", "Names a task Taskfile.yml no longer has: task serve", "### run.md"} {
		if !strings.Contains(p, want) {
			t.Errorf("the prompt lacks %q:\n%s", want, p)
		}
	}
	if st.LastError != "" || autoTestRead(t, filepath.Join(folder, "run.md")) != "---\nname: run\n---\nStart it with `task dev`.\n" {
		t.Fatalf("the task fix did not apply: %q", st.LastError)
	}
}

func TestFixParseAcceptsOneObjectInAFence(t *testing.T) {
	sent := []fixMemory{{name: "loose.md"}}
	obj := `{"files": [{"name": "loose.md", "body": "x\n"}], "delete": [], "index": null}`
	for name, reply := range map[string]string{
		"alone":             obj,
		"with whitespace":   "\n  " + obj + "\n\n",
		"in a json fence":   "```json\n" + obj + "\n```",
		"in a bare fence":   "```\n" + obj + "\n```\n",
		"in a one-line one": "```" + obj + "```",
	} {
		plan, err := fixParse(reply, sent)
		if err != nil || len(plan.files) != 1 || plan.files[0].name != "loose.md" || plan.index != nil {
			t.Errorf("%s: plan %+v, err %v", name, plan, err)
		}
	}
	// a delete-only reply and an index-only reply are changes
	if plan, err := fixParse(`{"delete": ["loose.md"]}`, sent); err != nil || len(plan.remove) != 1 {
		t.Errorf("delete only: %+v, %v", plan, err)
	}
	if plan, err := fixParse(`{"index": "- [L](loose.md) — l\n"}`, sent); err != nil || plan.index == nil {
		t.Errorf("index only: %+v, %v", plan, err)
	}
}

func TestFixDiffLinesShowsWhatDiffers(t *testing.T) {
	lines, removed, added := fixDiffLines("a\r\nb\nc\n", "a\nB\nB2\nc")
	want := []wshrpc.MemDiffLine{{Sign: "-", Text: "b"}, {Sign: "+", Text: "B"}, {Sign: "+", Text: "B2"}}
	if !slices.Equal(lines, want) || removed != 1 || added != 2 {
		t.Fatalf("lines %+v, removed %d, added %d", lines, removed, added)
	}
	if lines, removed, added = fixDiffLines("same\n", "same\n"); len(lines) != 0 || removed != 0 || added != 0 {
		t.Fatalf("equal texts differ: %+v", lines)
	}
	if lines, _, added = fixDiffLines("", "new\n"); len(lines) != 1 || added != 1 {
		t.Fatalf("a new file: %+v", lines)
	}
}
