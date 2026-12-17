// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/memgate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Final stage states (TaskGroup.Final.State). Empty is a round set up but not started.
const (
	FinalState_Checking   = "checking"  // Check, Verify, then the Final command, are running; with no Final command the verifier works alongside
	FinalState_Final      = "final"     // Check and Verify are over; the Final command is running
	FinalState_Verifying  = "verifying" // the deterministic steps passed; the verifier session judges the result
	FinalState_Passed     = "passed"
	FinalState_Unverified = "unverified" // nothing failed, but something could not be verified
	FinalState_Failed     = "failed"
)

// Final stage steps (FinalStage.Step): the command running while the stage is checking or final.
const (
	FinalStep_Tree   = "tree" // making the stage's tree, with Setup when the stage makes its own
	FinalStep_Check  = "check"
	FinalStep_Verify = "verify"
	FinalStep_Final  = "final"
	// FinalStep_Review is the end review's settling, recorded as a final-step event; it is never FinalStage.Step.
	FinalStep_Review = "review"
)

// FinalExitUnverified is the final stage's exit code for "could not verify": its last output line says why. The
// Final command, Check and Verify may each use it there; any other non-zero exit is a failure.
const FinalExitUnverified = 3

// exitedUnverified says whether a plan command ended itself with FinalExitUnverified, rather than timing out or being
// killed. A Check or Verify that cannot reach a tool or service it needs is no defect a fix round could fix.
func exitedUnverified(err error) bool {
	var pe *planCommandError
	return errors.As(err, &pe) && pe.timeout == 0 && pe.killed == "" && pe.exitCode == FinalExitUnverified
}

// couldNotVerifyItem is the unverified reason of a Check or Verify that exited FinalExitUnverified.
func couldNotVerifyItem(label, cmd, out string) string {
	reason := lastOutputLine(out)
	if reason == "" {
		reason = "it gave no reason"
	}
	return fmt.Sprintf("%s `%s` could not verify: %s", label, cmd, reason)
}

// MaxFinalRounds is how many times the final stage runs on one dag without the human: the first, and two fix rounds.
// The human can grant one more round after each failed last round (CheckFixRound).
const MaxFinalRounds = 3

// FinalTimeout bounds the Final command. A dev-app check boots the app first (up to 10 minutes) and then
// runs its scenarios, so it is longer than Verify's.
const FinalTimeout = 30 * time.Minute

// finalOutEnv names the directory the Final command writes its screenshots and reports into.
const finalOutEnv = "ARC_FINAL_OUT"

// finalPrevEnv is set in a fix round's Final command to the shots.json the round before left (finalCommandEnv)
const finalPrevEnv = "ARC_FINAL_PREV"

// finalCommandTimeout is FinalTimeout, a var so a test can time a hanging command out in a second.
var finalCommandTimeout = FinalTimeout

// finalFinished is called once a final stage's commands have run and their result is recorded. A var so
// tests can wait for it.
var finalFinished = func(dagID string) {}

// finalRuns holds the cancel of each dag's running final commands, and the verdict of a verifier that finished
// before them. In memory only: a restart loses the commands and the verdict, and the next tick starts the
// commands over from the persisted state, past the steps it records as passed (StepsPassed), and replaces the verifier,
// whose session ended with its verdict.
var finalRuns = struct {
	sync.Mutex
	byDag    map[string]context.CancelFunc
	starts   map[string]*finalCommands
	verdicts map[string]finalVerdict
}{byDag: make(map[string]context.CancelFunc), starts: make(map[string]*finalCommands), verdicts: make(map[string]finalVerdict)}

// finalCommands is one start of a dag's final commands, kept beside the cancel in byDag. stopped is set by stopDagFinal:
// the stage they ran for was ended, so their result records nothing. Round and state cannot say so: a rerun restarts
// the same round, and its next tick can move it to checking before the stopped commands record. The commands' own
// context cannot either, since a stop that comes after they returned has cancelled nothing they read.
type finalCommands struct {
	stopped bool
}

// finalVerdict is a verifier's verdict on one round, held until the stage's commands finish.
type finalVerdict struct {
	round      int
	runID      string
	verdict    string
	text       string
	unverified string
}

// stopDagFinal kills a dag's running final commands and drops a held verdict: nothing will read either.
func stopDagFinal(dagID string) {
	finalRuns.Lock()
	defer finalRuns.Unlock()
	delete(finalRuns.verdicts, dagID)
	if c := finalRuns.starts[dagID]; c != nil {
		c.stopped = true
	}
	if cancel := finalRuns.byDag[dagID]; cancel != nil {
		cancel()
	}
}

// finalStopped reports whether stopDagFinal stopped c.
func finalStopped(c *finalCommands) bool {
	finalRuns.Lock()
	defer finalRuns.Unlock()
	return c.stopped
}

func holdFinalVerdict(dagID string, v finalVerdict) {
	finalRuns.Lock()
	defer finalRuns.Unlock()
	finalRuns.verdicts[dagID] = v
}

// heldFinalVerdict is the verdict f's verifier gave while the commands ran, if it gave one. take drops
// whatever the dag held.
func heldFinalVerdict(dagID string, f *waveobj.FinalStage, take bool) (finalVerdict, bool) {
	finalRuns.Lock()
	defer finalRuns.Unlock()
	v, ok := finalRuns.verdicts[dagID]
	if take {
		delete(finalRuns.verdicts, dagID)
	}
	return v, ok && v.round == f.Round && v.runID == f.VerifierRunID
}

// applyFinalVerdict writes a verdict onto the stage: its text whole, for the Final stage pane (a pass's was only posted
// to the channel); a fail's defects become its Detail whole too, since the lead writes its fix plan from them, and a
// pass's caveat an unverified reason.
func applyFinalVerdict(f *waveobj.FinalStage, v finalVerdict) {
	f.VerdictText = v.text
	if v.verdict == ReviewVerdict_Fail {
		f.Detail = v.text
	} else if v.unverified != "" {
		f.Unverified = append(f.Unverified, "verifier: "+v.unverified)
	}
}

// verifierGaveUp reports whether the stage's verifier was lost too often to be replaced again.
func verifierGaveUp(f *waveobj.FinalStage) bool {
	return slices.ContainsFunc(f.Unverified, func(s string) bool { return strings.HasPrefix(s, verifierDidNotFinish) })
}

// verifierAlongside reports whether g's verifier works while Check and Verify run. The verifier does not use
// their output, but it reads the Final command's, so a plan with one keeps the verifier after it.
func verifierAlongside(g *waveobj.TaskGroup) bool {
	return g.FinalCmd == ""
}

func finalTerminal(state string) bool {
	return state == FinalState_Passed || state == FinalState_Unverified || state == FinalState_Failed
}

// finalOutDir is ARC_FINAL_OUT for one round, in the app's data dir so the cockpit can show its screenshots until
// SweepFinalShots removes them, and outside every tree so nothing it writes can be committed. Forward slashes,
// because Git Bash eats the backslashes of an unquoted Windows path.
func finalOutDir(dagID string, round int) string {
	return filepath.ToSlash(filepath.Join(finalShotsRoot(), dagID, fmt.Sprint(round)))
}

// finalTreeFailed opens the unverified reason of a stage that could not make its tree.
const finalTreeFailed = "the final stage could not check the merged result: "

// notGitRepo is why a dag outside git gets no final checks: its tree is the shared checkout, where the stage
// never runs.
func notGitRepo(path string) error {
	return fmt.Errorf("%s is not a git repository, so the final stage has no tree of its own to run in", path)
}

// advanceFinal moves the final stage along once every task landed (RecomputeDagStatus says finalizing). It
// starts a round that has not started. With no Check and no Final command there is nothing to run, so the
// stage goes straight on to the verifier in this tick; otherwise the commands run off the tick, as Verify does,
// because they take minutes and hold no dag lock while they run. Each tick tends the verifier: while the
// commands run, when it works alongside them, and once they pass. The caller holds the dag mutation lock.
func advanceFinal(ctx, spawnCtx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, now int64, afterCommit *[]func()) {
	if g.Status != DagStatus_Finalizing {
		return
	}
	if g.Final == nil {
		g.Final = &waveobj.FinalStage{Round: 1}
	}
	f := g.Final
	if f.State == "" {
		*f = waveobj.FinalStage{State: FinalState_Checking, Round: f.Round, OutDir: finalOutDir(g.OID, f.Round), StartedTs: now}
		if g.Check == "" && g.Verify == "" && g.FinalCmd == "" {
			switch {
			case owner.LandPath != "":
				f.Tree = owner.LandPath
				head, err := landingHead(ctx, owner)
				if err != nil {
					log.Printf("dag %s: reading the landing head for the final stage: %v", g.OID, err)
				}
				f.Commit = head
			case !IsGitRepo(owner.ProjectPath):
				f.Unverified = append(f.Unverified, notGitRepo(owner.ProjectPath).Error())
			default:
				// the verifier reads a detached tree, never the shared checkout; releaseFinalTree removes it. This Setup
				// runs under the dag lock, so its wait for a heavy-job slot is bounded like a lane's
				tree, _, err := finalTree(withSlotWait(ctx, SetupSlotWait), g, owner)
				if errors.Is(err, errSetupPaused) || errors.Is(err, errSlotWaitOver) {
					// a pause cut the tree's Setup off, or it never got a slot: it judged nothing, and the round starts
					// over on a later tick (after the resume, for a pause)
					*f = waveobj.FinalStage{Round: f.Round}
					return
				}
				if err != nil {
					f.Unverified = append(f.Unverified, finalTreeFailed+err.Error())
					break
				}
				f.Tree = tree
				if f.Commit, err = git(ctx, tree, "rev-parse", "HEAD"); err != nil {
					log.Printf("dag %s: reading the final tree's head: %v", g.OID, err)
				}
			}
			f.State = FinalState_Verifying
			// first: a verifier that ends the stage at once must find the end review to wait on
			startEndReview(ctx, spawnCtx, g, owner, now, afterCommit)
			startVerifier(ctx, spawnCtx, g, owner, afterCommit)
			RecomputeDagStatus(g)
			return
		}
	}
	switch f.State {
	case FinalState_Checking, FinalState_Final:
		// the commands' goroutine sets the tree when it starts the sessions alongside them; until then there is none
		if f.State == FinalState_Checking && f.Tree != "" && verifierAlongside(g) && !verifierGaveUp(f) {
			if _, held := heldFinalVerdict(g.OID, f, false); !held {
				tendVerifier(ctx, spawnCtx, g, owner, now, afterCommit)
			}
		}
		tendEndReview(ctx, spawnCtx, g, owner, now, afterCommit)
		dagID, ownerCopy := g.OID, *owner
		*afterCommit = append(*afterCommit, func() { startFinalCommands(dagID, &ownerCopy) })
	case FinalState_Verifying:
		// a stage waiting on its end review is done with its verifier
		if !endReviewWaiting(f) {
			tendVerifier(ctx, spawnCtx, g, owner, now, afterCommit)
		}
		tendEndReview(ctx, spawnCtx, g, owner, now, afterCommit)
		RecomputeDagStatus(g)
	}
}

// startFinalCommands runs a dag's Check and Final command on their own goroutine, unless they are running
// already: every tick while the stage runs asks, and only a restart finds nothing running.
func startFinalCommands(dagID string, owner *waveobj.Run) {
	ctx, cancel := context.WithCancel(context.Background())
	finalRuns.Lock()
	if finalRuns.byDag[dagID] != nil {
		finalRuns.Unlock()
		cancel()
		return
	}
	finalRuns.byDag[dagID] = cancel
	run := &finalCommands{}
	finalRuns.starts[dagID] = run
	finalRuns.Unlock()
	goStage("final "+dagID, func() {
		defer finalFinished(dagID)
		res := runFinalSteps(ctx, dagID, owner)
		// nothing but stopDagFinal cancels the commands before this point: a cancel, the human ending the stage, or a
		// pause. The first two are decided before the record is read; for a pause the command judged nothing, and a
		// resume that came before this record must not read it as a failure
		res.cutOff = ctx.Err() != nil
		cancel()
		bg := context.Background()
		spawnCtx, spawnCancel := context.WithTimeout(bg, jarvis.RunWorkerSpawnTimeout)
		removeTree := !res.onStage
		if err := WithDagMutation(dagID, func() error {
			// read with the stage, under the lock: a stop that came after the commands returned counts too
			res.cutOff = res.cutOff || finalStopped(run)
			var rerr error
			removeTree, rerr = recordFinalLocked(bg, spawnCtx, dagID, owner, res)
			return rerr
		}); err != nil {
			log.Printf("dag %s: recording the final stage: %v", dagID, err)
		}
		spawnCancel()
		if removeTree {
			removeFinalTree(dagID, owner, res.tree)
		}
		finalRuns.Lock()
		delete(finalRuns.byDag, dagID)
		delete(finalRuns.starts, dagID)
		finalRuns.Unlock()
		// the outcome makes the dag done or blocked, which the tick announces
		if err := Schedule(bg, dagID); err != nil {
			log.Printf("dag %s: schedule after the final stage: %v", dagID, err)
		}
	})
}

// finalResult is what the deterministic steps found: a failure's Detail, or what they could not verify, and the
// screenshots the Final command wrote. onStage is set once the stage recorded the tree for the sessions working
// alongside the commands (a verifier, a fast-track dag's end review): from then on the stage releases it, not the
// commands' goroutine. It does not say the verifier is among them, which verifierAlongside does.
type finalResult struct {
	round         int
	tree          string
	commit        string
	detail        string
	unverified    []string
	onStage       bool
	killed        bool // the failed step was killed from outside
	cutOff        bool // stopDagFinal ended the commands, before they finished or before they recorded: nothing they found is a result
	shots         []waveobj.FinalShot
	shotsManifest bool
}

// runFinalSteps runs Check, Verify, then the Final command, in the final tree. A failed Verify does not keep the Final
// command from running, so one fix plan answers both: stopping there, the Final's failures came a round later (6 of the
// 7 runs whose first round failed at Verify, 2026-12-15 to 17). With no Final command it starts
// the verifier on the tree first, so it works while they run, and a fast-track dag's end review starts there
// whatever the commands. It reads the dag without the lock: the commands and the round it is for were fixed when
// the round started.
func runFinalSteps(ctx context.Context, dagID string, owner *waveobj.Run) finalResult {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil || g.Final == nil {
		return finalResult{round: -1}
	}
	res := finalResult{round: g.Final.Round}
	step := func(name string, run func(planProgress) (stepResult, string)) bool {
		return runFinalStep(ctx, g, res.round, name, run)
	}
	if g.Final.Tree != "" {
		// the server restarted mid-stage: the verifier alongside or the end review may still be reading the tree the
		// stage recorded
		res.tree, res.commit, res.onStage = g.Final.Tree, g.Final.Commit, true
	} else {
		var tree string
		if !step(FinalStep_Tree, func(planProgress) (stepResult, string) {
			tree, _, err = finalTree(ctx, g, owner)
			return stepResultOf(err), ""
		}) {
			res.unverified = []string{finalTreeFailed + err.Error()}
			return res
		}
		res.tree = tree
		if res.commit, err = git(ctx, tree, "rev-parse", "HEAD"); err != nil {
			log.Printf("dag %s: reading the final tree's head: %v", dagID, err)
		}
		if verifierAlongside(g) || g.FastTrack {
			spawnCtx, spawnCancel := context.WithTimeout(context.Background(), jarvis.RunWorkerSpawnTimeout)
			if err := WithDagMutation(dagID, func() error {
				var rerr error
				res.onStage, rerr = takeFinalTreeLocked(context.Background(), spawnCtx, dagID, owner, res)
				return rerr
			}); err != nil {
				log.Printf("dag %s: starting the sessions alongside the final commands: %v", dagID, err)
			}
			spawnCancel()
		}
	}
	tree := res.tree
	// the Check that passed on this tree, told to Verify so it can leave out what that Check already ran
	checkPassed := ""
	if passedFinalStep(g.Final, FinalStep_Check, g.Check, res.commit) != nil {
		log.Printf("dag %s: the final stage's Check already passed on %s, so it does not run again", dagID, shortSha(res.commit))
		checkPassed = g.Check
	} else if g.Check != "" {
		var out string
		if step(FinalStep_Check, func(progress planProgress) (stepResult, string) {
			out, err = runPlanCommand(withRunCmdOwner(jobqueue.WithSource(ctx, jobqueue.Source{RunId: owner.ID, Label: "Check"}), owner.ID, PlanCmd_Check, ""), tree, g.Check, nil, VerifyTimeout, progress)
			return stepResultOf(err), out
		}) {
			checkPassed = g.Check
			keepFinalStepPass(ctx, dagID, res.round, waveobj.FinalStepPass{Step: FinalStep_Check, Cmd: g.Check, Commit: res.commit})
		} else {
			switch {
			case exitedUnverified(err):
				res.unverified = append(res.unverified, couldNotVerifyItem("Check", g.Check, out))
			case !baseCheckFailed(g) || planCommandKilled(err):
				// a kill judged nothing about the base either, so a failing base does not excuse it as shared
				res.detail = fmt.Sprintf("Check `%s` failed (%s):\n%s", g.Check, commandReason(err), out)
				res.killed = planCommandKilled(err)
				return res
			default:
				// a fix round cannot fix someone else's commit, so it goes on as unverified
				res.unverified = append(res.unverified, sharedCheckFailure(g, "the merged result", failureDetail(err)))
			}
		}
	}
	// per merge Verify tested only what each merge changed; the whole suite runs once, here, on the merged result
	verifyFailed := ""
	if g.Verify != "" {
		var out string
		var flaky, shared []string
		var passed bool
		if before := passedFinalStep(g.Final, FinalStep_Verify, g.Verify, res.commit); before != nil {
			log.Printf("dag %s: the final stage's Verify already passed on %s, so it does not run again", dagID, shortSha(res.commit))
			passed, flaky = true, before.Flaky
		} else {
			base := verifyBaseOf(ctx, owner, tree, g.Setup)
			passed = step(FinalStep_Verify, func(progress planProgress) (stepResult, string) {
				var v baseVerified
				v, err = verifyOverBase(withRunCmdOwner(jobqueue.WithSource(ctx, jobqueue.Source{RunId: owner.ID, Label: "Verify", Always: true}), owner.ID, PlanCmd_Verify, ""), base, tree, g.Verify, finalVerifyEnv(checkPassed), progress)
				out, flaky, shared = v.output, v.flaky, v.shared
				if err == nil && len(shared) > 0 {
					return stepUnverified, out
				}
				return stepResultOf(err), out
			})
			if err == nil && len(shared) > 0 {
				res.unverified = append(res.unverified, sharedVerifyFailure(base.commit, shared))
			}
			if passed {
				keepFinalStepPass(ctx, dagID, res.round, waveobj.FinalStepPass{Step: FinalStep_Verify, Cmd: g.Verify, Commit: res.commit, Flaky: flaky})
			}
		}
		switch {
		case !passed && exitedUnverified(err):
			// the merges it stands for stay unclosed: it tested nothing
			res.unverified = append(res.unverified, couldNotVerifyItem("Verify", g.Verify, out))
		case !passed && err != nil:
			verifyFailed = fmt.Sprintf("Verify `%s` failed on the merged result (%s):\n%s", g.Verify, commandReason(err), out)
			res.detail = verifyFailed
			// what killed it may kill the Final too, and the rerun that answers it runs both
			if res.killed = planCommandKilled(err); res.killed {
				return res
			}
		default:
			for _, test := range flaky {
				res.unverified = append(res.unverified, flakyItem(test, finalVerifyWhere))
			}
			if err := WithDagMutation(dagID, func() error { return landDeferredVerifyLocked(ctx, dagID) }); err != nil {
				log.Printf("dag %s: closing the chunks of the merges this Verify stood for: %v", dagID, err)
			}
		}
	}
	if g.FinalCmd == "" {
		return res
	}
	var exit int
	var tail string
	step(FinalStep_Final, func(progress planProgress) (stepResult, string) {
		finalCtx := jobqueue.WithSource(ctx, jobqueue.Source{RunId: owner.ID, Label: "Final", Always: true, Peak: memgate.DevBytes})
		exit, tail, err = runFinalCommand(withRunCmdOwner(finalCtx, owner.ID, PlanCmd_Final, ""), tree, g.FinalCmd, g.Final.OutDir, finalCommandEnv(dagID, res.round), finalCommandTimeout, progress)
		// whatever the exit: a failing scenario's screenshots are the ones worth seeing
		res.shots, res.shotsManifest = readFinalShots(dagID, g.Final.OutDir)
		// a failure leads with the steps the manifest marks failed, which the tail may have lost: the kept output and
		// the stage's detail, which the lead's wake carries, both name them. The last line stays the command's own.
		if exit != 0 && exit != FinalExitUnverified {
			if failing := failingFinalSteps(res.shots); failing != "" {
				tail = failing + "\n…\n" + tail
			}
		}
		// a Final stopped at its time limit has no result of its own: the manifest it saved as it went says how far it got
		if err != nil && res.shotsManifest {
			if got := finalStopSummary(res.shots); got != "" {
				tail = got + "\n" + tail
			}
		}
		switch {
		case err != nil:
			return stepFailed, tail
		case exit == FinalExitUnverified:
			return stepUnverified, tail
		case exit != 0:
			return stepFailed, tail
		}
		return stepPassed, tail
	})
	switch {
	case err != nil:
		res.detail = fmt.Sprintf("Final `%s` failed (%s):\n%s", g.FinalCmd, commandReason(err), tail)
		res.killed = planCommandKilled(err)
	case exit == FinalExitUnverified:
		reason := lastOutputLine(tail)
		if reason == "" {
			reason = fmt.Sprintf("Final `%s` exited %d, could not verify, and gave no reason", g.FinalCmd, exit)
		}
		res.unverified = append(res.unverified, reason)
	case exit != 0:
		res.detail = fmt.Sprintf("Final `%s` failed (exit %d):\n%s", g.FinalCmd, exit, tail)
	}
	if verifyFailed != "" && res.detail != verifyFailed {
		// Verify judged the code and found a failure, so a Final killed after it still leaves a fix plan to write
		res.detail, res.killed = verifyFailed+"\n\n"+res.detail, false
	}
	return res
}

// stepResult is how a step ended. A step that could not verify is not a failure: the stage goes on past it.
type stepResult int

const (
	stepPassed stepResult = iota
	stepUnverified
	stepFailed
)

// stepResultOf reads a step's result from its plan command's error.
func stepResultOf(err error) stepResult {
	switch {
	case err == nil:
		return stepPassed
	case exitedUnverified(err):
		return stepUnverified
	}
	return stepFailed
}

// passedFinalStep is f's record that step already passed as cmd on commit, or nil. Only a stage cut off mid-round, by a
// restart or a pause, starts its commands with one; a fix round and a human's rerun start with none.
func passedFinalStep(f *waveobj.FinalStage, step, cmd, commit string) *waveobj.FinalStepPass {
	if cmd == "" || commit == "" {
		return nil
	}
	for i := range f.StepsPassed {
		if p := &f.StepsPassed[i]; p.Step == step && p.Cmd == cmd && p.Commit == commit {
			return p
		}
	}
	return nil
}

// keepFinalStepPass records a passed Check or Verify on the stage. A stage that ended meanwhile, or whose commands were
// stopped, takes none: a rerun of the same round must start clean. A pass it cannot record only runs again.
func keepFinalStepPass(ctx context.Context, dagID string, round int, pass waveobj.FinalStepPass) {
	if pass.Commit == "" {
		return
	}
	if err := WithDagMutation(dagID, func() error {
		if ctx.Err() != nil {
			return nil
		}
		return wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
			f := cur.Final
			if f == nil || f.Round != round || (f.State != FinalState_Checking && f.State != FinalState_Final) {
				return nil
			}
			f.StepsPassed = append(f.StepsPassed, pass)
			cur.UpdatedTs = time.Now().UnixMilli()
			return nil
		})
	}); err != nil {
		log.Printf("dag %s: recording that the final stage's %s passed: %v", dagID, pass.Step, err)
	}
}

// landDeferredVerifyLocked closes the chunks of every merge that ran no Verify of its own (VerifyDeferred), now
// that the final stage's Verify passed on their tree. A stage that fails leaves them marked, so the Verify of
// its fix round closes them. The caller holds the dag mutation lock.
func landDeferredVerifyLocked(ctx context.Context, dagID string) error {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return err
	}
	if g.Status == DagStatus_Cancelled {
		return nil
	}
	var tips []string
	for i := range g.Tasks {
		if g.Tasks[i].VerifyDeferred {
			tips = append(tips, g.Tasks[i].ID)
		}
	}
	if len(tips) == 0 {
		return nil
	}
	for _, id := range tips {
		closeLandedChunks(ctx, g, id)
	}
	if err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		for _, id := range tips {
			if t := taskByID(cur, id); t != nil {
				t.VerifyDeferred = false
			}
		}
		cur.UpdatedTs = time.Now().UnixMilli()
		return nil
	}); err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, dagID))
	return nil
}

// commandReason is a plan command's exit code or timeout, or the error that kept it from running.
func commandReason(err error) string {
	var pe *planCommandError
	if errors.As(err, &pe) {
		return pe.reason()
	}
	return err.Error()
}

// runFinalStep runs one step of the stage, which run does, reporting whether it passed and the step's output. The
// stage shows the step and its output tail while it runs, so the cockpit can say which of the stage's minutes this
// is; the output is kept once it ends, and a final-step event records how long it took and whether it failed, which
// the stage may go on past.
func runFinalStep(ctx context.Context, g *waveobj.TaskGroup, round int, step string, run func(planProgress) (stepResult, string)) bool {
	if err := WithDagMutation(g.OID, func() error { return markFinalStepLocked(ctx, g.OID, round, step) }); err != nil {
		log.Printf("dag %s: marking the final stage's %s step: %v", g.OID, step, err)
	}
	// a tail is cosmetic, so it skips a beat rather than waiting for the lock
	progress := func(tail string) bool {
		ran, err := TryWithDagMutation(g.OID, func() error { return recordFinalOutputLocked(ctx, g.OID, round, step, tail) })
		if err != nil {
			log.Printf("dag %s: publishing the final stage's %s output: %v", g.OID, step, err)
		}
		return ran && err == nil
	}
	start := time.Now()
	result, output := run(progress)
	ok := result == stepPassed
	// before the event: the cockpit reads the file once the event says the step ended
	keepFinalStepOutput(g.OID, g.Final.OutDir, step, output)
	detail := map[string]any{"round": round, "step": step, "ms": time.Since(start).Milliseconds(), "ok": ok}
	if result == stepFailed {
		detail["failed"] = true
	}
	appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindFinalStep, nil, detail)
	return ok
}

// finalStepsDir holds a round's finished step outputs, as <step>.txt. It sits beside ARC_FINAL_OUT, which the Final
// command clears, and SweepFinalShots removes it with the round's shots. The cockpit derives the same path from
// FinalStage.OutDir (finalStepOutputPath in finalstage.ts).
func finalStepsDir(outDir string) string {
	return outDir + "-steps"
}

// keepFinalStepOutput writes a finished command step's output, so the cockpit can show it after the stage moved on.
// The Tree step has none, and a write that fails costs only that view.
func keepFinalStepOutput(dagID, outDir, step, output string) {
	if outDir == "" || step == FinalStep_Tree {
		return
	}
	dir := finalStepsDir(outDir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		log.Printf("dag %s: keeping the final stage's %s output: %v", dagID, step, err)
		return
	}
	if err := os.WriteFile(filepath.Join(dir, step+".txt"), []byte(output), 0o644); err != nil {
		log.Printf("dag %s: keeping the final stage's %s output: %v", dagID, step, err)
	}
}

// clearFinalStep drops the step of a stage whose commands are no longer running.
func clearFinalStep(f *waveobj.FinalStage) {
	f.Step, f.StepTs, f.Output = "", 0, ""
}

// markFinalStepLocked shows step running, with no output yet. The Final command also moves the stage to final:
// Check and Verify are over.
func markFinalStepLocked(ctx context.Context, dagID string, round int, step string) error {
	err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		if cur.Status == DagStatus_Cancelled || cur.Final == nil || cur.Final.Round != round || cur.Final.State != FinalState_Checking {
			return errVerifyProgressStale
		}
		cur.Final.Step, cur.Final.StepTs, cur.Final.Output = step, time.Now().UnixMilli(), ""
		if step == FinalStep_Final {
			cur.Final.State = FinalState_Final
		}
		cur.UpdatedTs = time.Now().UnixMilli()
		return nil
	})
	if errors.Is(err, errVerifyProgressStale) {
		return nil
	}
	if err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, dagID))
	return nil
}

// recordFinalOutputLocked stores a running step's output tail. A step that is no longer the stage's (it finished,
// or the stage ended or moved on to another round) takes nothing, so a late tail cannot land on the next step.
func recordFinalOutputLocked(ctx context.Context, dagID string, round int, step, tail string) error {
	err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		f := cur.Final
		if cur.Status == DagStatus_Cancelled || f == nil || f.Round != round || f.Step != step || f.Output == tail {
			return errVerifyProgressStale
		}
		f.Output = tail
		cur.UpdatedTs = time.Now().UnixMilli()
		return nil
	})
	if errors.Is(err, errVerifyProgressStale) {
		return nil
	}
	if err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, dagID))
	return nil
}

// takeFinalTreeLocked records the stage's tree and starts on it, before Check and Verify run, the verifier when it
// works alongside them and a fast-track dag's end review. It reports whether the stage took the tree: a stage
// cancelled or ended meanwhile does not. The caller holds the dag mutation lock.
func takeFinalTreeLocked(ctx, spawnCtx context.Context, dagID string, owner *waveobj.Run, res finalResult) (bool, error) {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return false, err
	}
	f := g.Final
	if g.Status == DagStatus_Cancelled || f == nil || f.Round != res.round || f.State != FinalState_Checking || f.Tree != "" {
		return false, nil
	}
	f.Tree, f.Commit = res.tree, res.commit
	var afterCommit []func()
	startEndReview(ctx, spawnCtx, g, owner, time.Now().UnixMilli(), &afterCommit)
	if verifierAlongside(g) {
		startVerifier(ctx, spawnCtx, g, owner, &afterCommit)
	}
	if err := persistDag(ctx, g); err != nil {
		return false, err
	}
	for _, fn := range afterCommit {
		fn()
	}
	return true, nil
}

// recordFinalLocked writes what the deterministic steps found. A failure ends the stage, once an end review has
// its say, and stops a verifier working alongside whatever it said; otherwise the verifier's verdict, given already
// or still to come, judges the result. A dag that was cancelled, or moved to another round meanwhile, takes nothing. It reports whether
// the caller must remove the tree: one the stage never took, or any on a cancelled dag, whose stage stopped
// before it could release it. The caller holds the dag mutation lock.
func recordFinalLocked(ctx, spawnCtx context.Context, dagID string, owner *waveobj.Run, res finalResult) (bool, error) {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return !res.onStage, err
	}
	f := g.Final
	if g.Status == DagStatus_Cancelled {
		return true, nil
	}
	// a paused dag's commands were cut off by the pause: the stage stays as it was, and the resume starts them again.
	// A tree the stage took stays with it; one only the commands made is theirs to remove.
	if dagPaused(g) || res.cutOff {
		return !res.onStage, nil
	}
	if f == nil || f.Round != res.round || (f.State != FinalState_Checking && f.State != FinalState_Final) {
		return !res.onStage, nil
	}
	f.Tree, f.Commit = res.tree, res.commit
	f.Shots, f.ShotsManifest = res.shots, res.shotsManifest
	f.Unverified = append(f.Unverified, res.unverified...)
	clearFinalStep(f)
	var afterCommit []func()
	verdict, held := heldFinalVerdict(dagID, f, true)
	// the stage took the tree for more than the verifier when the dag is a fast-track one with a Final command
	alongside := res.onStage && verifierAlongside(g)
	switch {
	case res.detail != "":
		f.Detail, f.Killed = res.detail, res.killed
		if res.onStage && !held && f.VerifierRunID != "" {
			stopReviewer(ctx, g, f.VerifierRunID, &afterCommit)
		}
		finishAndRelease(ctx, g, owner, false, &afterCommit)
	case !alongside:
		f.State = FinalState_Verifying
		// a stage that could not take its tree before the commands still gets its end review
		startEndReview(ctx, spawnCtx, g, owner, time.Now().UnixMilli(), &afterCommit)
		startVerifier(ctx, spawnCtx, g, owner, &afterCommit)
	case held:
		applyFinalVerdict(f, verdict)
		finishAndRelease(ctx, g, owner, true, &afterCommit)
	case verifierGaveUp(f):
		finishAndRelease(ctx, g, owner, false, &afterCommit)
	default:
		// the verifier alongside has not given its verdict; RecordFinalVerdict ends the stage on it
		f.State = FinalState_Verifying
	}
	RecomputeDagStatus(g)
	if err := persistDag(ctx, g); err != nil {
		return false, err
	}
	for _, fn := range afterCommit {
		fn()
	}
	return false, nil
}

// startVerifier is startVerifierSession, a var so the tests of everything but the final stage can end the stage
// without a session.
var startVerifier = startVerifierSession

// startVerifierSession hands the merged result to the verifier session once the deterministic steps passed.
// With no tree there is nothing for it to read, and why is already an unverified reason, so the stage ends on it.
func startVerifierSession(ctx, spawnCtx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, afterCommit *[]func()) {
	if g.Final.Tree == "" {
		finishFinal(ctx, g, false, afterCommit)
		return
	}
	tendVerifier(ctx, spawnCtx, g, owner, time.Now().UnixMilli(), afterCommit)
}

// finalVerifyWhere names the final stage's Verify in a flaky item.
const finalVerifyWhere = "in the final stage's Verify on the merged result"

// finishFinal ends a stage whose commands and verifier are done: at once, or, while its end review still reviews,
// once that gives its verdict, which then joins the outcome (applyEndReview). It reports whether the stage ended.
func finishFinal(ctx context.Context, g *waveobj.TaskGroup, judged bool, afterCommit *[]func()) bool {
	f := g.Final
	clearFinalStep(f)
	if awaitEndReview(f, judged) {
		return false
	}
	applyEndReview(f)
	endFinal(ctx, g, judged, afterCommit)
	return true
}

// finishAndRelease is finishFinal, and releases the stage's tree once the stage ended. A stage waiting on its end
// review keeps the tree: that session still reads it.
func finishAndRelease(ctx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, judged bool, afterCommit *[]func()) {
	if finishFinal(ctx, g, judged, afterCommit) {
		releaseFinalTree(g, owner, afterCommit)
	}
}

// endFinal decides the stage's outcome: failed on a Detail, unverified when anything could not be verified,
// else passed. The tests a merge Verify reported flaky and a plan with no Verify are reasons too, since nothing
// checked them cleanly. The tasks' caveats (taskCaveats) are reasons only when no verifier judged the result: the
// verifier is briefed with them, so its verdict, and its own --unverified, already answer them. A done outcome wakes the
// lead from the tick that announces the dag done; a failure wakes it here, with the Detail whole, because the fix
// plan is written from it.
func endFinal(ctx context.Context, g *waveobj.TaskGroup, judged bool, afterCommit *[]func()) {
	f := g.Final
	// a human ending the stage stops its commands before they could clear their step
	clearFinalStep(f)
	// a batch's tips each keep the one Verify's output
	seen := map[string]bool{}
	for _, t := range g.Tasks {
		if t.State != TaskState_Done {
			continue
		}
		for _, item := range flakyItemsIn(t.VerifyOutput) {
			if !seen[item] {
				seen[item] = true
				f.Unverified = append(f.Unverified, item)
			}
		}
	}
	if !judged {
		f.Unverified = append(f.Unverified, dagCaveatLines(ctx, g)...)
	}
	if g.Verify == "" {
		f.Unverified = append(f.Unverified, "the plan has no Verify")
	}
	switch {
	case f.Detail != "":
		f.State = FinalState_Failed
	case len(f.Unverified) > 0:
		f.State = FinalState_Unverified
	default:
		f.State = FinalState_Passed
	}
	endedRound, outcome, endChannelID, endRunID := f.Round, f.State, g.ChannelId, g.RunID
	*afterCommit = append(*afterCommit, func() {
		appendRunEvent(context.Background(), endChannelID, endRunID, waveobj.RunEventKindFinalEnded, nil, map[string]any{
			"round": endedRound, "outcome": outcome,
		})
	})
	if f.State != FinalState_Failed {
		return
	}
	round, detail, last, autonomous := f.Round, f.Detail, f.Round >= MaxFinalRounds, g.Autonomous
	channelID, runID := g.ChannelId, g.RunID
	wake := finalFailedWake(round, runID, detail, last, autonomous)
	if f.Killed {
		wake = finalKilledWake(round, runID, detail, autonomous)
	}
	*afterCommit = append(*afterCommit, func() {
		PostWake(context.Background(), channelID, runID, wake)
	})
}

// settleFinalLocked ends a stage whose outcome is decided and persists the dag: the verifier's verdict (judged)
// and the end review's finish through it, the stage waiting on its end review (finishFinal) while that still reviews.
// The caller holds the dag mutation lock and runs afterCommit after it.
func settleFinalLocked(ctx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, judged bool, afterCommit *[]func()) error {
	finishAndRelease(ctx, g, owner, judged, afterCommit)
	RecomputeDagStatus(g)
	return persistDag(ctx, g)
}

// finalEndedByHuman opens the reason a human gave for ending a running final stage.
const finalEndedByHuman = "ended by the human: "

// EndFinalStage ends a running final stage on the human's word, as unverified or failed, with reason recorded
// where every final outcome is: failed is the stage's Detail and wakes the lead as a verifier's fail does. It
// stops what is running: the stage's commands, its verifier and its end review, whose verdict, given or not, the
// human's outcome overrides. The caller schedules the dag afterwards.
func EndFinalStage(ctx context.Context, dagID, outcome, reason string) error {
	reason = strings.TrimSpace(reason)
	switch {
	case outcome != FinalState_Unverified && outcome != FinalState_Failed:
		return fmt.Errorf("the outcome must be %s or %s, got %q", FinalState_Unverified, FinalState_Failed, outcome)
	case reason == "":
		return fmt.Errorf("ending the final stage needs the human's reason")
	}
	if count := utf8.RuneCountInString(reason); count > MaxReviewNoteLen {
		return fmt.Errorf("the reason is %d characters; the limit is %d", count, MaxReviewNoteLen)
	}
	var afterCommit []func()
	err := withDagMutation(dagID, func() error {
		g, err := wstore.GetDag(ctx, dagID)
		if err != nil {
			return fmt.Errorf("loading dag: %w", err)
		}
		f := g.Final
		switch {
		case g.Status == DagStatus_Cancelled:
			return fmt.Errorf("run %s is cancelled; its final stage is not running", g.RunID)
		case f == nil || f.State == "":
			return fmt.Errorf("run %s's final stage has not started; only a running one can be ended", g.RunID)
		case finalTerminal(f.State):
			return fmt.Errorf("run %s's final stage is %s; only a running one can be ended", g.RunID, f.State)
		}
		owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
		if err != nil {
			return fmt.Errorf("loading the dag's run: %w", err)
		}
		if f.State == FinalState_Checking || f.State == FinalState_Final {
			// the commands' goroutine finds the stage ended when it comes back, and records nothing
			afterCommit = append(afterCommit, func() { stopDagFinal(dagID) })
		}
		// a verifier works alongside the commands, or after them
		if f.VerifierRunID != "" {
			stopReviewer(ctx, g, f.VerifierRunID, &afterCommit)
		}
		stopEndReview(ctx, g, &afterCommit)
		if outcome == FinalState_Failed {
			f.Detail = finalEndedByHuman + reason
		} else {
			f.Unverified = append(f.Unverified, finalEndedByHuman+reason)
			channelID, runID := g.ChannelId, g.RunID
			afterCommit = append(afterCommit, func() {
				PostQuiet(ctx, channelID, runID, "the human ended the final stage unverified: "+flatLine(reason))
			})
		}
		// the human's outcome stands alone: no end review verdict, given or not, joins it, so it does not wait or apply
		endFinal(ctx, g, false, &afterCommit)
		releaseFinalTree(g, owner, &afterCommit)
		RecomputeDagStatus(g)
		return persistDag(ctx, g)
	})
	if err != nil {
		return err
	}
	for _, fn := range afterCommit {
		fn()
	}
	return nil
}

// RerunFinalStage starts a failed final stage over on the human's word, in the same round, so it spends no fix
// round: what failed was outside the code, a service that was down or a tool not installed, and the human fixed
// it. The lead, woken to plan a fix round, is told to drop it; the stage's outcome wakes it as before. A run whose
// land the failure held lands once the rerun passes (retryHeldLands). The caller schedules the dag afterwards.
func RerunFinalStage(ctx context.Context, dagID string) error {
	var afterCommit []func()
	err := withDagMutation(dagID, func() error {
		g, err := wstore.GetDag(ctx, dagID)
		if err != nil {
			return fmt.Errorf("loading dag: %w", err)
		}
		f := g.Final
		switch {
		case g.Status == DagStatus_Cancelled:
			return fmt.Errorf("run %s is cancelled; its final stage cannot run again", g.RunID)
		case f == nil || f.State == "":
			return fmt.Errorf("run %s's final stage has not started; only a failed one can be rerun", g.RunID)
		case f.State != FinalState_Failed:
			return fmt.Errorf("run %s's final stage is %s; only a failed one can be rerun", g.RunID, f.State)
		}
		round := f.Round
		// an empty State is a round not started: the next tick starts it, into the same round's directories
		g.Final = &waveobj.FinalStage{Round: round}
		RecomputeDagStatus(g)
		channelID, runID := g.ChannelId, g.RunID
		afterCommit = append(afterCommit, func() {
			appendRunEvent(ctx, channelID, runID, waveobj.RunEventKindFinalRerun, nil, map[string]any{"round": round})
			answerLeadWithRerun(ctx, channelID, runID, round)
		})
		return persistDag(ctx, g)
	})
	if err != nil {
		return err
	}
	for _, fn := range afterCommit {
		fn()
	}
	return nil
}

// answerLeadWithRerun tells the lead of a rerun. A question it holds then is about the failed stage, since every task
// settled before the stage ran, so the rerun answers it: the wake would be held until the lead acted on the human's
// answer. With no question to answer, or an answer that cannot be delivered, the lead gets the wake.
func answerLeadWithRerun(ctx context.Context, channelID, runID string, round int) {
	wake := func() { PostWake(context.WithoutCancel(ctx), channelID, runID, finalRerunWake(round)) }
	lead := leadStateFn(ctx, channelID, runID)
	answered, err := answerLeadQuestionWith(ctx, channelID, runID, lead.BlockId, finalRerunAnswer(round), anyQuestion, wake)
	if err != nil {
		log.Printf("orchestrate: run %s: answering the lead's question with the rerun: %v", runID, err)
	}
	if !answered {
		wake()
	}
}

// removeStaleFinalTree is removeWorktreeDir, a var so a test can leave a stale final tree in place on any platform.
var removeStaleFinalTree = removeWorktreeDir

// freeFinalTreeDir is the first directory beside a held final tree that nothing occupies: an earlier round's
// stand-in can still be held too.
func freeFinalTreeDir(held string) string {
	for n := 2; ; n++ {
		wt := fmt.Sprintf("%s-%d", held, n)
		if _, err := os.Stat(wt); err != nil {
			return wt
		}
	}
}

// finalTree is where the final stage runs: the landing tree for a dag landing on its own branch. A dag landing
// in the checkout gets a detached worktree at the checkout's HEAD, prepared with Setup, because the stage never
// runs in the shared checkout: <run>-final, or a directory beside it while a stale one cannot be removed.
// cleanup removes a tree the stage made.
func finalTree(ctx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run) (string, func(), error) {
	if owner.LandPath != "" {
		if err := restoreLandingTree(ctx, owner, g.Setup); err != nil {
			return "", nil, err
		}
		// the last merge skips its own Verify for this stage's, so a lane it landed that changed the dependency
		// manifests is installed here
		if err := finalSetup(ctx, g, owner, "landing tree", func(setupCtx context.Context) error {
			why, _, err := refreshLandingDeps(setupCtx, owner.LandPath, g.Setup)
			if why != "" {
				log.Printf("dag %s: ran Setup again in the landing tree %s before the final stage: %s", g.OID, owner.LandPath, why)
			}
			return err
		}); err != nil {
			return "", nil, err
		}
		return owner.LandPath, func() {}, nil
	}
	if !IsGitRepo(owner.ProjectPath) {
		return "", nil, notGitRepo(owner.ProjectPath)
	}
	key := FinalWorktreeKey(owner.ID)
	standIn := ""
	// a tree a lost stage left behind would refuse the add
	stale := worktreeDir(owner.ProjectPath, key)
	if _, err := os.Stat(stale); err == nil {
		if err := removeStaleFinalTree(ctx, owner.ProjectPath, stale); err != nil {
			// a verifier that outlived its stage holds the directory on Windows until it exits, and the round
			// must not wait for it
			log.Printf("dag %s: removing a stale final tree, so the stage runs beside it: %v", g.OID, err)
			removeFinalTree(g.OID, owner, stale)
			standIn = freeFinalTreeDir(stale)
		}
	}
	// claimed after the removal: a removed legacy tree comes back under the short root
	wt, err := claimWorktreeDir(owner.ProjectPath, key)
	if err != nil {
		return "", nil, fmt.Errorf("creating the final tree: %w", err)
	}
	if standIn != "" {
		wt = standIn
	}
	takeFinalTreeDir(wt)
	if _, err := addWorktree(ctx, owner.ProjectPath, wt, []string{"--detach"}, "HEAD"); err != nil {
		return "", nil, fmt.Errorf("creating the final tree: %w", err)
	}
	cleanup := func() {
		if err := removeWorktreeDir(context.Background(), owner.ProjectPath, wt); err != nil {
			log.Printf("dag %s: removing the final tree: %v", g.OID, err)
		}
	}
	if err := finalSetup(ctx, g, owner, "final tree", func(setupCtx context.Context) error {
		_, _, err := PrepareTree(setupCtx, wt, g.Setup)
		return err
	}); err != nil {
		cleanup()
		return "", nil, err
	}
	return wt, cleanup, nil
}

// finalSetup runs setup, the Setup of the stage's tree, and words its failure as the stage reports it. advanceFinal
// runs it under the dag lock, so a pause cuts the Setup off like a task's, and it bounds the Setup's slot wait
// (withSlotWait); runFinalSteps runs it off the lock and lets it wait.
func finalSetup(ctx context.Context, g *waveobj.TaskGroup, owner *waveobj.Run, tree string, setup func(context.Context) error) error {
	setupCtx, endSetup := dagSetupCtx(withRunCmdOwner(jobqueue.WithSource(ctx, jobqueue.Source{RunId: owner.ID, Label: "Setup · " + tree}), owner.ID, PlanCmd_Setup, ""), g.OID)
	err := setup(setupCtx)
	pausedMidSetup := setupCut(setupCtx)
	endSetup()
	switch {
	case err == nil:
		return nil
	case pausedMidSetup:
		return errSetupPaused
	case errors.Is(err, errSlotWaitOver):
		// Setup never started (the caller bounded its slot wait, withSlotWait), which says nothing about the tree
		return errSlotWaitOver
	}
	return fmt.Errorf("Setup failed in the %s: %s", tree, failureDetail(err))
}

// prevFinalManifest is the shots.json of the latest round before round that left one (outDir names a round's dir), or
// "" in the first round. A round whose Check failed ran no Final and left none, so the one before it counts.
func prevFinalManifest(outDir func(round int) string, round int) string {
	for r := round - 1; r >= 1; r-- {
		p := filepath.Join(outDir(r), shotsManifestName)
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
			return filepath.ToSlash(p)
		}
	}
	return ""
}

// finalCommandEnv is what a round's Final command gets beside ARC_FINAL_OUT: in a fix round, ARC_FINAL_PREV names the
// round before's shots.json, so the command can run what failed there first (this repo's scripts/cdp/final-verify.mjs).
func finalCommandEnv(dagID string, round int) []string {
	prev := prevFinalManifest(func(r int) string { return finalOutDir(dagID, r) }, round)
	if prev == "" {
		return nil
	}
	return []string{finalPrevEnv + "=" + prev}
}

// runFinalCommand runs the plan's Final command in tree with ARC_FINAL_OUT set to a fresh outDir and env beside it, and returns
// its exit code and output tail, handing progress the tail while it runs. err is set only when there is no exit
// code to judge: the command timed out, was killed from outside, or could not start.
func runFinalCommand(ctx context.Context, tree, cmd, outDir string, env []string, timeout time.Duration, progress planProgress) (int, string, error) {
	// a stage the server lost runs again into the same round's directory; the old screenshots would pass for new ones
	if err := os.RemoveAll(outDir); err != nil {
		return -1, "", fmt.Errorf("clearing %s %s: %w", finalOutEnv, outDir, err)
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return -1, "", fmt.Errorf("creating %s %s: %w", finalOutEnv, outDir, err)
	}
	out, err := runPlanCommand(ctx, tree, cmd, append([]string{finalOutEnv + "=" + outDir}, env...), timeout, progress)
	if err == nil {
		return 0, out, nil
	}
	var pe *planCommandError
	if !errors.As(err, &pe) {
		return -1, out, err
	}
	// a Windows kill exits with a status like any exit code, which would read as the command's verdict
	if pe.timeout == 0 && pe.killed == "" && pe.exitCode >= 0 {
		return pe.exitCode, out, nil
	}
	return -1, out, pe
}
