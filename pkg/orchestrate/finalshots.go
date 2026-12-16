// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// shotsManifestName is the optional manifest a Final command writes into ARC_FINAL_OUT: a JSON array of
// waveobj.FinalShot.
const shotsManifestName = "shots.json"

// maxShotsManifestBytes bounds shots.json: the manifest is stored on the dag, which every update rewrites.
const maxShotsManifestBytes = 1 << 20

// FinalShotsRetention is how long a round's ARC_FINAL_OUT stays on disk.
const FinalShotsRetention = 30 * 24 * time.Hour

// finalShotsRoot holds every dag's ARC_FINAL_OUT dirs, as <root>/<dag>/<round>. A var so tests can move it.
var finalShotsRoot = func() string {
	return filepath.Join(wavebase.GetWaveDataDir(), "final-shots")
}

var shotStepStates = []string{"pass", "fail", "skip"}

var driveLetterRe = regexp.MustCompile(`^[A-Za-z]:`)

// readFinalShots reads what the Final command left in outDir: its shots.json when it wrote a valid one
// (manifest true), else every PNG under outDir as one shot each. A manifest that cannot be used falls back to the
// listing, with the reason logged, so a bad manifest never changes the stage's outcome.
func readFinalShots(dagID, outDir string) ([]waveobj.FinalShot, bool) {
	shots, err := readShotsManifest(dagID, outDir)
	if err == nil {
		return shots, true
	}
	if !errors.Is(err, fs.ErrNotExist) {
		log.Printf("dag %s: reading %s: %v", dagID, shotsManifestName, err)
	}
	return listFinalShots(dagID, outDir), false
}

func readShotsManifest(dagID, outDir string) ([]waveobj.FinalShot, error) {
	file, err := os.Open(filepath.Join(outDir, shotsManifestName))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxShotsManifestBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxShotsManifestBytes {
		return nil, fmt.Errorf("it is over %d bytes", maxShotsManifestBytes)
	}
	var shots []waveobj.FinalShot
	if err := json.Unmarshal(data, &shots); err != nil {
		return nil, err
	}
	for i := range shots {
		for _, st := range shots[i].Steps {
			if !slices.Contains(shotStepStates, st.State) {
				return nil, fmt.Errorf("%q step %q has state %q, want pass, fail or skip", shots[i].Name, st.Step, st.State)
			}
		}
		files := make([]string, 0, len(shots[i].Files))
		for _, f := range shots[i].Files {
			rel, ok := shotPathInside(f)
			if !ok {
				log.Printf("dag %s: reading %s: dropping %q's file %q, which is not inside %s", dagID, shotsManifestName, shots[i].Name, f, finalOutEnv)
				continue
			}
			files = append(files, rel)
		}
		shots[i].Files = files
	}
	return shots, nil
}

// shotPathInside cleans a manifest file path, and reports false for one that could name a file outside
// ARC_FINAL_OUT: absolute, on a drive, or climbing out with "..".
func shotPathInside(p string) (string, bool) {
	p = strings.ReplaceAll(p, `\`, "/")
	if p == "" || strings.HasPrefix(p, "/") || driveLetterRe.MatchString(p) || filepath.IsAbs(p) || filepath.VolumeName(p) != "" {
		return "", false
	}
	p = path.Clean(p)
	if p == "." || p == ".." || strings.HasPrefix(p, "../") {
		return "", false
	}
	return p, true
}

// failingStepTextLen clips each line of a failing step's entry: a scenario step can run to a paragraph, and a check's
// got to a whole JSON state.
const failingStepTextLen = 240

// failingFinalSteps names every step the Final's manifest marks failed, each with the checks that broke, or else the
// first line of its detail, within MaxFailureBlocksLen. The stage keeps only its output's tail, which a long Final
// pushes its FAIL lines out of, so naming the failing steps took a rerun (run 69a69bfc); the manifest keeps every
// step. "" when it marks none.
func failingFinalSteps(shots []waveobj.FinalShot) string {
	var entries []string
	for _, s := range shots {
		for _, st := range s.Steps {
			if st.State != "fail" {
				continue
			}
			var entry strings.Builder
			entry.WriteString("- " + clipStepText(s.Name+": "+st.Step))
			broke := false
			for _, c := range st.Checks {
				if !c.Ok {
					broke = true
					entry.WriteString("\n    ✗ " + clipStepText(shotCheckLine(c)))
				}
			}
			if detail, _, _ := strings.Cut(strings.TrimSpace(st.Detail), "\n"); !broke && detail != "" {
				entry.WriteString("\n    " + clipStepText(detail))
			}
			entries = append(entries, entry.String())
		}
	}
	if len(entries) == 0 {
		return ""
	}
	var b strings.Builder
	if len(entries) == 1 {
		fmt.Fprintf(&b, "1 step failed in %s:", shotsManifestName)
	} else {
		fmt.Fprintf(&b, "%d steps failed in %s:", len(entries), shotsManifestName)
	}
	for i, entry := range entries {
		if b.Len()+1+len(entry) > MaxFailureBlocksLen {
			fmt.Fprintf(&b, "\n… and %d more in %s", len(entries)-i, shotsManifestName)
			break
		}
		b.WriteString("\n" + entry)
	}
	return b.String()
}

// shotCheckLine is a failed check as the CDP report prints it: `count: want 3, got null`, or its name alone.
func shotCheckLine(c waveobj.FinalShotCheck) string {
	var parts []string
	if c.Want != "" {
		parts = append(parts, "want "+c.Want)
	}
	if c.Got != "" {
		parts = append(parts, "got "+c.Got)
	}
	if len(parts) == 0 {
		return c.Name
	}
	return c.Name + ": " + strings.Join(parts, ", ")
}

func clipStepText(s string) string {
	s = strings.TrimSpace(s)
	if len(s) <= failingStepTextLen {
		return s
	}
	return strings.ToValidUTF8(s[:failingStepTextLen], "") + "…"
}

// The steps scripts/cdp/report.mjs (NOT_REACHED_STEP, STOPPED_WHILE_RUNNING_STEP) gives a scenario a run had not
// reached when it stopped, and the one it was running then. verify.mjs saves its manifest that way before and after
// each scenario, so a Final the engine stops still says how far it got.
const (
	finalNotReachedStep = "not reached"
	finalRunningStep    = "was running when the run stopped"
)

// finalStopNamesShown is how many scenario names a list of finalStopSummary names before "and N more".
const finalStopNamesShown = 8

// finalStopSummary says how far a Final that was stopped (timed out or killed) got, from the manifest it saved as it
// ran: which scenarios passed, which failed, the one it was in and those it never reached. Run 0b3a8217's round 2 Final
// timed out with no result for any scenario, though half of them had run. "" when the manifest lists no scenario.
func finalStopSummary(shots []waveobj.FinalShot) string {
	var passed, failed, notReached []string
	running := ""
	for _, s := range shots {
		reached, ok := true, true
		for _, st := range s.Steps {
			switch {
			case st.Step == finalRunningStep:
				running = s.Name
			case st.Step == finalNotReachedStep:
				reached = false
			case st.State == "fail":
				ok = false
			}
		}
		switch {
		case s.Name == running:
		case !reached:
			notReached = append(notReached, s.Name)
		case ok:
			passed = append(passed, s.Name)
		default:
			failed = append(failed, s.Name)
		}
	}
	ran := len(passed) + len(failed)
	total := ran + len(notReached)
	if running != "" {
		total++
	}
	if total == 0 {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Before it was stopped, the Final finished %d of %d scenarios: %d passed", ran, total, len(passed))
	if len(failed) > 0 {
		fmt.Fprintf(&b, ", %d failed (%s)", len(failed), scenarioNames(failed))
	}
	b.WriteString(".")
	if running != "" {
		fmt.Fprintf(&b, " It was running %s.", running)
	}
	if len(notReached) > 0 {
		fmt.Fprintf(&b, " Not reached: %s.", scenarioNames(notReached))
	}
	return b.String()
}

func scenarioNames(names []string) string {
	if len(names) <= finalStopNamesShown {
		return strings.Join(names, ", ")
	}
	return strings.Join(names[:finalStopNamesShown], ", ") + fmt.Sprintf(" and %d more", len(names)-finalStopNamesShown)
}

// listFinalShots is every PNG under outDir, sorted by path, as one shot each with no steps.
func listFinalShots(dagID, outDir string) []waveobj.FinalShot {
	var files []string
	err := filepath.WalkDir(outDir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == outDir {
				return err
			}
			log.Printf("dag %s: listing %s: %v", dagID, p, err)
			return nil
		}
		if d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".png") {
			return nil
		}
		rel, err := filepath.Rel(outDir, p)
		if err != nil {
			return nil
		}
		files = append(files, filepath.ToSlash(rel))
		return nil
	})
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		log.Printf("dag %s: listing %s: %v", dagID, outDir, err)
	}
	slices.Sort(files)
	var shots []waveobj.FinalShot
	for _, f := range files {
		name := path.Base(f)
		shots = append(shots, waveobj.FinalShot{Name: name[:len(name)-len(path.Ext(name))], Files: []string{f}})
	}
	return shots
}

// SweepFinalShots removes the round dirs under finalShotsRoot last changed more than FinalShotsRetention before
// now, then the dag dirs that leaves empty. A dir it cannot remove is logged and left for the next sweep.
func SweepFinalShots(now time.Time) {
	root := finalShotsRoot()
	dags, err := os.ReadDir(root)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			log.Printf("sweeping final shots: %v", err)
		}
		return
	}
	cutoff := now.Add(-FinalShotsRetention)
	for _, d := range dags {
		if !d.IsDir() {
			continue
		}
		dagDir := filepath.Join(root, d.Name())
		rounds, err := os.ReadDir(dagDir)
		if err != nil {
			log.Printf("sweeping final shots: %v", err)
			continue
		}
		left := 0
		for _, r := range rounds {
			if sweepFinalRound(filepath.Join(dagDir, r.Name()), r, cutoff) {
				continue
			}
			left++
		}
		if left == 0 {
			if err := os.Remove(dagDir); err != nil {
				log.Printf("sweeping final shots: %v", err)
			}
		}
	}
}

// sweepFinalRound removes one round dir changed before cutoff, and reports whether it is gone.
func sweepFinalRound(dir string, e fs.DirEntry, cutoff time.Time) bool {
	if !e.IsDir() {
		return false
	}
	info, err := e.Info()
	if err != nil {
		log.Printf("sweeping final shots: %v", err)
		return false
	}
	if !info.ModTime().Before(cutoff) {
		return false
	}
	if err := os.RemoveAll(dir); err != nil {
		log.Printf("sweeping final shots: removing %s: %v", dir, err)
		return false
	}
	return true
}
