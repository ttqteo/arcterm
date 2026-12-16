// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// runLog is a file plan commands append a line to each time they run, and a reader of its lines.
func runLog(t *testing.T) (string, func() []string) {
	t.Helper()
	path := filepath.ToSlash(filepath.Join(t.TempDir(), "runs.txt"))
	return path, func() []string {
		t.Helper()
		b, err := os.ReadFile(path)
		if err != nil && !os.IsNotExist(err) {
			t.Fatal(err)
		}
		return strings.Split(strings.TrimSpace(string(b)), "\n")
	}
}

// restartAtStep runs f's final stage until step runs, cuts its commands off there as a server that stops does, and
// returns the dag once the commands the next tick starts are done. The commands wait for open at step, where the run log
// holds ran lines; meanwhile runs while the first ones still do.
func restartAtStep(t *testing.T, f *mergeFixture, step string, lines func() []string, ran int, open, meanwhile func()) *waveobj.TaskGroup {
	t.Helper()
	await := awaitFinal(t)
	if err := Schedule(f.ctx, f.dagID); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(30 * time.Second)
	for g := f.dag(t); g.Final == nil || g.Final.Step != step || len(lines()) < ran; g = f.dag(t) {
		if time.Now().After(deadline) {
			t.Fatalf("the stage never reached %s, got %+v after %v", step, g.Final, lines())
		}
		time.Sleep(20 * time.Millisecond)
	}
	meanwhile()
	stopDagFinal(f.dagID)
	await()
	open()
	await()
	return f.dag(t)
}

func TestARestartMidFinalDoesNotRunThePassedCheckAndVerifyAgain(t *testing.T) {
	runs, lines := runLog(t)
	wait, open := gate(t)
	f := finalFixture(t, "echo verify >> "+runs+"; echo TestFlaps > $ARC_VERIFY_FLAKY", "echo check >> "+runs, "echo final >> "+runs+"; "+wait)

	g := restartAtStep(t, f, FinalStep_Final, lines, 3, open, func() {})

	if got, want := lines(), []string{"check", "verify", "final", "final"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("only the Final command runs again, want %v, got %v", want, got)
	}
	// the skipped Verify's flaky test is still a reason
	if want := []string{flakyItem("TestFlaps", finalVerifyWhere)}; g.Final.State != FinalState_Unverified || !reflect.DeepEqual(g.Final.Unverified, want) {
		t.Fatalf("the stage ends on what the Verify before the restart found, want %v, got %s %v", want, g.Final.State, g.Final.Unverified)
	}
}

func TestARestartMidVerifyKeepsTheCheckAndTellsVerifyItPassed(t *testing.T) {
	runs, lines := runLog(t)
	wait, open := gate(t)
	check := "echo check >> " + runs
	f := finalFixture(t, fmt.Sprintf(`echo "verify after [$ARC_CHECK_PASSED]" >> %s; %s`, runs, wait), check, "true")

	g := restartAtStep(t, f, FinalStep_Verify, lines, 2, open, func() {})

	verify := "verify after [" + check + "]"
	if got, want := lines(), []string{"check", verify, verify}; !reflect.DeepEqual(got, want) {
		t.Fatalf("the cut-off Verify runs again and the Check does not, want %v, got %v", want, got)
	}
	if g.Final.State != FinalState_Passed {
		t.Fatalf("want passed, got %s %v", g.Final.State, g.Final.Unverified)
	}
}

func TestARestartOnANewCommitRunsCheckAndVerifyAgain(t *testing.T) {
	runs, lines := runLog(t)
	wait, open := gate(t)
	f := finalFixture(t, "echo verify >> "+runs, "echo check >> "+runs, wait)

	restartAtStep(t, f, FinalStep_Final, lines, 2, open, func() {
		gitCmd(t, f.project, "commit", "--allow-empty", "-m", "someone else's commit")
	})

	if got, want := lines(), []string{"check", "verify", "check", "verify"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("a pass stands only for its own commit, want %v, got %v", want, got)
	}
}

func TestAHumansRerunRunsEveryStepAgain(t *testing.T) {
	runs, lines := runLog(t)
	f := finalFixture(t, "echo verify >> "+runs, "echo check >> "+runs, "exit 1")
	if g := runFinal(t, f); g.Final.State != FinalState_Failed {
		t.Fatalf("want failed, got %s", g.Final.State)
	}
	if err := RerunFinalStage(f.ctx, f.dagID); err != nil {
		t.Fatal(err)
	}

	runFinal(t, f)

	if got, want := lines(), []string{"check", "verify", "check", "verify"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("a rerun starts the stage over, want %v, got %v", want, got)
	}
}
