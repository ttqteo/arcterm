// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func writeShotFile(t *testing.T, dir, rel, content string) {
	t.Helper()
	p := filepath.Join(dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func writeShotsManifest(t *testing.T, dir string, shots []waveobj.FinalShot) {
	t.Helper()
	data, err := json.Marshal(shots)
	if err != nil {
		t.Fatal(err)
	}
	writeShotFile(t, dir, shotsManifestName, string(data))
}

// pngsOutDir is an out dir with nested PNGs and a file that is not one.
func pngsOutDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for _, rel := range []string{"cdp-shots/b-board.png", "cdp-shots/a-agents.png", "top.PNG", "cdp-shots/index.html"} {
		writeShotFile(t, dir, rel, "x")
	}
	return dir
}

var pngsListing = []waveobj.FinalShot{
	{Name: "a-agents", Files: []string{"cdp-shots/a-agents.png"}},
	{Name: "b-board", Files: []string{"cdp-shots/b-board.png"}},
	{Name: "top", Files: []string{"top.PNG"}},
}

var sampleShots = []waveobj.FinalShot{
	{Name: "board", Files: []string{"cdp-shots/board-1.png", "cdp-shots/board-2.png"}, Steps: []waveobj.FinalShotStep{
		{Step: "open the board", State: "pass"},
		{Step: "filter by failed", State: "fail", Detail: "the count is missing", Checks: []waveobj.FinalShotCheck{
			{Name: "count", Ok: false, Want: "3", Got: "null"},
			{Name: "filter", Ok: true, Want: `"failed"`, Got: `"failed"`},
		}},
		{Step: "close", State: "skip"},
	}},
	{Name: "threw", Files: []string{}, Steps: []waveobj.FinalShotStep{{Step: "scenario", State: "fail", Detail: "TypeError: x is undefined"}}},
}

func TestReadFinalShotsManifest(t *testing.T) {
	dir := pngsOutDir(t)
	writeShotsManifest(t, dir, sampleShots)

	shots, manifest := readFinalShots("dag-m", dir)

	if !manifest || !reflect.DeepEqual(shots, sampleShots) {
		t.Fatalf("a valid manifest is used as-is, got manifest=%v %+v", manifest, shots)
	}
}

func TestReadFinalShotsPlainListing(t *testing.T) {
	shots, manifest := readFinalShots("dag-p", pngsOutDir(t))

	if manifest || !reflect.DeepEqual(shots, pngsListing) {
		t.Fatalf("with no manifest every PNG is one shot, sorted by path, got manifest=%v %+v", manifest, shots)
	}
	if shots, manifest := readFinalShots("dag-p", filepath.Join(t.TempDir(), "never-made")); manifest || len(shots) != 0 {
		t.Fatalf("a missing out dir has no shots, got manifest=%v %+v", manifest, shots)
	}
}

func TestReadFinalShotsBadManifestFallsBack(t *testing.T) {
	badState := []waveobj.FinalShot{{Name: "board", Files: []string{"cdp-shots/b-board.png"}, Steps: []waveobj.FinalShotStep{{Step: "open", State: "passed"}}}}
	badStateJSON, err := json.Marshal(badState)
	if err != nil {
		t.Fatal(err)
	}
	oversized, err := json.Marshal([]waveobj.FinalShot{{Name: strings.Repeat("x", maxShotsManifestBytes), Files: []string{"top.PNG"}}})
	if err != nil {
		t.Fatal(err)
	}
	cases := map[string]string{
		"malformed":  `[{"name": "board", "files": [`,
		"not a list": `{"name": "board"}`,
		"oversized":  string(oversized),
		"bad state":  string(badStateJSON),
	}
	for name, content := range cases {
		t.Run(name, func(t *testing.T) {
			dir := pngsOutDir(t)
			writeShotFile(t, dir, shotsManifestName, content)

			shots, manifest := readFinalShots("dag-b", dir)

			if manifest || !reflect.DeepEqual(shots, pngsListing) {
				t.Fatalf("an unusable manifest falls back to the PNG listing, got manifest=%v %+v", manifest, shots)
			}
		})
	}
}

func TestReadFinalShotsDropsEscapingPaths(t *testing.T) {
	dir := t.TempDir()
	writeShotsManifest(t, dir, []waveobj.FinalShot{
		{Name: "board", Files: []string{"../x.png", "C:/x.png", "/x.png", `c:\x.png`, `..\x.png`, "a/../../x.png", "cdp-shots/./board.png"}},
		{Name: "gone", Files: []string{"../../etc/passwd"}, Steps: []waveobj.FinalShotStep{{Step: "open", State: "pass"}}},
	})

	shots, manifest := readFinalShots("dag-e", dir)

	want := []waveobj.FinalShot{
		{Name: "board", Files: []string{"cdp-shots/board.png"}},
		{Name: "gone", Files: []string{}, Steps: []waveobj.FinalShotStep{{Step: "open", State: "pass"}}},
	}
	if !manifest || !reflect.DeepEqual(shots, want) {
		t.Fatalf("paths outside the out dir are dropped and a scenario left with none keeps its steps, got manifest=%v %+v", manifest, shots)
	}
}

func TestFinalStageRecordsShots(t *testing.T) {
	data, err := json.Marshal(sampleShots)
	if err != nil {
		t.Fatal(err)
	}
	write := `printf '%s' '` + string(data) + `' > "$ARC_FINAL_OUT/shots.json"`
	cases := []struct {
		name  string
		exit  string
		state string
	}{
		{"passing", "exit 0", FinalState_Passed},
		{"failing", "exit 1", FinalState_Failed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := finalFixture(t, passVerify, "", write+"; "+c.exit)

			g := runFinal(t, f)

			if g.Final.State != c.state {
				t.Fatalf("want %s, got %s %q", c.state, g.Final.State, g.Final.Detail)
			}
			if !g.Final.ShotsManifest || !reflect.DeepEqual(g.Final.Shots, sampleShots) {
				t.Fatalf("the manifest is stored on the stage whatever the exit, got manifest=%v %+v", g.Final.ShotsManifest, g.Final.Shots)
			}
			if want := filepath.ToSlash(filepath.Join(finalShotsRoot(), f.dagID, "1")); g.Final.OutDir != want {
				t.Fatalf("ARC_FINAL_OUT is under the data dir, want %s got %s", want, g.Final.OutDir)
			}
		})
	}
}

func TestFailingFinalStepsNamesEachWithWhatBroke(t *testing.T) {
	want := "2 steps failed in shots.json:\n" +
		"- board: filter by failed\n    ✗ count: want 3, got null\n" +
		"- threw: scenario\n    TypeError: x is undefined"
	if got := failingFinalSteps(sampleShots); got != want {
		t.Fatalf("want\n%s\ngot\n%s", want, got)
	}
	passing := []waveobj.FinalShot{{Name: "board", Steps: []waveobj.FinalShotStep{{Step: "open", State: "pass"}, {Step: "close", State: "skip"}}}}
	if got := failingFinalSteps(passing); got != "" {
		t.Fatalf("a manifest with no failed step names nothing, got %q", got)
	}

	var many []waveobj.FinalShotStep
	for range 100 {
		many = append(many, waveobj.FinalShotStep{Step: strings.Repeat("a long step ", 40), State: "fail", Detail: "x" + strings.Repeat("é", 300)})
	}
	got := failingFinalSteps([]waveobj.FinalShot{{Name: "long", Steps: many}})
	head, rest, _ := strings.Cut(got, "\n… and ")
	if len(head) > MaxFailureBlocksLen || !strings.HasSuffix(rest, " more in shots.json") || !strings.HasPrefix(got, "100 steps failed in shots.json:\n- long: a long step") {
		t.Fatalf("100 long steps stay within %d bytes and say how many more, got %d bytes ending %q", MaxFailureBlocksLen, len(head), rest)
	}
	if !strings.Contains(got, "…\n") || strings.ContainsRune(got, '\uFFFD') {
		t.Fatalf("each line is clipped on a character boundary, got %q", got[:300])
	}
}

func TestFinalStopSummary(t *testing.T) {
	step := func(name, state string) []waveobj.FinalShotStep {
		return []waveobj.FinalShotStep{{Step: name, State: state}}
	}
	shots := []waveobj.FinalShot{
		{Name: "a", Steps: step("open", "pass")},
		{Name: "b", Steps: append(step("open", "pass"), waveobj.FinalShotStep{Step: "close", State: "fail"})},
		{Name: "c", Steps: step("open", "skip")},
		{Name: "d", Steps: step(finalRunningStep, "fail")},
		{Name: "e", Steps: step(finalNotReachedStep, "skip")},
	}
	want := "Before it was stopped, the Final finished 3 of 5 scenarios: 2 passed, 1 failed (b). It was running d. Not reached: e."
	if got := finalStopSummary(shots); got != want {
		t.Fatalf("want\n%s\ngot\n%s", want, got)
	}
	if got := finalStopSummary(nil); got != "" {
		t.Fatalf("no manifest entry says nothing, got %q", got)
	}
	var many []waveobj.FinalShot
	for i := range 10 {
		many = append(many, waveobj.FinalShot{Name: string(rune('a' + i)), Steps: step(finalNotReachedStep, "skip")})
	}
	if got := finalStopSummary(many); !strings.HasSuffix(got, "Not reached: a, b, c, d, e, f, g, h and 2 more.") {
		t.Fatalf("a long list names the first %d and counts the rest, got %q", finalStopNamesShown, got)
	}
}

// run 69a69bfc's Final failed 5 steps early in a long scenario, and the stage kept only the passing ones at its end:
// naming the failing steps took a rerun
func TestAFailedFinalNamesItsFailingStepsPastTheTail(t *testing.T) {
	data, err := json.Marshal(sampleShots)
	if err != nil {
		t.Fatal(err)
	}
	write := `printf '%s' '` + string(data) + `' > "$ARC_FINAL_OUT/shots.json"`
	// the FAIL line built from a variable, since the detail's first line quotes the command
	noise := `F=FAIL; echo "  $F  filter by failed"; for i in $(seq 1 400); do echo "  PASS  $i. a later step"; done; echo "398/400 steps passed"`
	f := finalFixture(t, passVerify, "", write+"; "+noise+"; exit 1")

	g := runFinal(t, f)

	steps := "2 steps failed in shots.json:\n- board: filter by failed\n    ✗ count: want 3, got null\n- threw: scenario\n    TypeError: x is undefined\n…\n"
	if g.Final.State != FinalState_Failed || !strings.Contains(g.Final.Detail, steps) || !strings.HasSuffix(g.Final.Detail, "398/400 steps passed") {
		t.Fatalf("the failed stage's detail leads with the failing steps, then the output's tail, got %s:\n%s", g.Final.State, g.Final.Detail)
	}
	if strings.Contains(g.Final.Detail, "  FAIL  filter by failed") {
		t.Fatal("the test needs the FAIL line pushed out of the tail")
	}
	kept, err := os.ReadFile(filepath.Join(finalStepsDir(g.Final.OutDir), FinalStep_Final+".txt"))
	if err != nil || !strings.HasPrefix(string(kept), steps) {
		t.Fatalf("the kept output leads with them too, got %q (%v)", kept, err)
	}
}

func TestAPassingFinalKeepsItsOutputAsItIs(t *testing.T) {
	data, err := json.Marshal(sampleShots)
	if err != nil {
		t.Fatal(err)
	}
	f := finalFixture(t, passVerify, "", `printf '%s' '`+string(data)+`' > "$ARC_FINAL_OUT/shots.json"; echo all good`)

	g := runFinal(t, f)

	kept, err := os.ReadFile(filepath.Join(finalStepsDir(g.Final.OutDir), FinalStep_Final+".txt"))
	if err != nil || string(kept) != "all good" {
		t.Fatalf("a Final that exits 0 keeps its output alone, whatever its manifest says, got %q (%v)", kept, err)
	}
}

func TestAppendRoundKeepsThePastFinal(t *testing.T) {
	f, _ := failedFinalFixture(t, 1)
	if err := wstore.UpdateDag(f.ctx, f.dagID, func(cur *waveobj.TaskGroup) error {
		cur.Final.Shots, cur.Final.ShotsManifest = sampleShots, true
		cur.Final.VerdictText = "board-layout: the Diff surface lists files before the summary"
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	if _, err := AppendRound(f.ctx, f.dagID, "docs/fix.md", fixPlanTasks(t), ""); err != nil {
		t.Fatal(err)
	}

	g := f.dag(t)
	if len(g.PastFinals) != 1 {
		t.Fatalf("the failed round is kept, got %d past finals", len(g.PastFinals))
	}
	past := g.PastFinals[0]
	if past.Round != 1 || past.State != FinalState_Failed || past.Detail != "FAIL board-layout" || !past.ShotsManifest || !reflect.DeepEqual(past.Shots, sampleShots) {
		t.Fatalf("past final is round 1 as it finished, with its shots, got %+v", past)
	}
	if past.VerdictText != "board-layout: the Diff surface lists files before the summary" {
		t.Fatalf("the past round keeps its verdict's text, got %q", past.VerdictText)
	}
	if g.Final.Round != 2 || len(g.Final.Shots) != 0 || g.Final.VerdictText != "" {
		t.Fatalf("the new round starts clean, got %+v", g.Final)
	}
}

func TestSweepFinalShotsDropsOldRounds(t *testing.T) {
	root := t.TempDir()
	orig := finalShotsRoot
	finalShotsRoot = func() string { return root }
	t.Cleanup(func() { finalShotsRoot = orig })
	now := time.Now()
	age := func(rel string, d time.Duration) {
		t.Helper()
		writeShotFile(t, root, rel+"/cdp-shots/board.png", "x")
		p := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.Chtimes(p, now.Add(-d), now.Add(-d)); err != nil {
			t.Fatal(err)
		}
	}
	day := 24 * time.Hour
	age("dag-old/1", 31*day)
	age("dag-old/2", 40*day)
	age("dag-mixed/1", 31*day)
	age("dag-mixed/2", day)

	SweepFinalShots(now)

	for rel, want := range map[string]bool{"dag-old": false, "dag-mixed/1": false, "dag-mixed/2": true} {
		_, err := os.Stat(filepath.Join(root, filepath.FromSlash(rel)))
		if exists := err == nil; exists != want {
			t.Errorf("%s: want exists=%v, stat err %v", rel, want, err)
		}
	}
}
