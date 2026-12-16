// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/util/keyedmutex"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var dagMutationLocks = keyedmutex.New()

// WithDagMutation serializes every read-modify-write of one DAG. The engine's scheduling write is a
// whole-object replace of a snapshot loaded under this lock, so any writer that skips it has its
// changes silently reverted by an overlapping tick. Exported because the merge handlers live in
// wshserver (which imports this package) and are dag writers too. Not reentrant. Work on a tree or a process runs
// outside it, and only its result is recorded under it: a hold of tens of seconds makes every exit it causes wait. A
// task's tree and Setup are made outside it (prepareTaskTree); two Setups still run under it, the final stage's
// (finalTree) and the one that makes again a prepared tree a removal took between two passes (dispatchTasks).
func WithDagMutation(dagID string, fn func() error) error {
	if dagID == "" {
		return fmt.Errorf("dag id is required")
	}
	start := time.Now()
	dagMutationLocks.Lock(dagID)
	acquired := time.Now()
	beginLockPhases(dagID)
	defer func() {
		// taken before the unlock: the next holder starts its own entry the moment the lock is free
		phases := takeLockPhases(dagID)
		dagMutationLocks.Unlock(dagID)
		logSlowDagLock(dagID, acquired.Sub(start), time.Since(acquired), phases)
	}()
	return fn()
}

// slowDagLock is a wait or hold worth logging: past it, a wsh caller blocked on the lock has outlived its rpc budget.
// A var so a test can lower it.
var slowDagLock = time.Duration(wshutil.DefaultTimeoutMs) * time.Millisecond

// slowPhaseCount is how many of a slow holder's phases the log line names
const slowPhaseCount = 3

// logSlowDagLock names the caller, so a long holder can be told apart from a caller that only waited behind one, and
// the holder's longest phases, so a long hold says which part of the tick took it. phases is nil for a holder that
// timed none.
func logSlowDagLock(dagID string, wait, hold time.Duration, phases []phaseTiming) {
	if wait < slowDagLock && hold < slowDagLock {
		return
	}
	slowest := ""
	if s := slowPhases(phases, slowPhaseCount); s != "" {
		slowest = ", slowest: " + s
	}
	log.Printf("dag %s lock: waited %v, held %v, by %s%s\n", dagID, wait.Round(time.Millisecond), hold.Round(time.Millisecond), dagLockCaller(), slowest)
}

// phaseTiming is how long one block of a lock holder's work took
type phaseTiming struct {
	name string
	took time.Duration
}

// slowPhases names the n longest of timings, longest first, as "review 12.1s, liveness 9.8s, merge 3.0s". The
// string is built from the caller's slice without reordering it.
func slowPhases(timings []phaseTiming, n int) string {
	if len(timings) == 0 || n <= 0 {
		return ""
	}
	longest := slices.Clone(timings)
	slices.SortStableFunc(longest, func(a, b phaseTiming) int { return cmp.Compare(b.took, a.took) })
	if len(longest) > n {
		longest = longest[:n]
	}
	parts := make([]string, len(longest))
	for i, p := range longest {
		parts[i] = fmt.Sprintf("%s %.1fs", p.name, p.took.Seconds())
	}
	return strings.Join(parts, ", ")
}

// lockPhases holds the phases of the current holder of each dag's lock, for the slow-lock log. An entry exists only
// while its dag's lock is held (WithDagMutation begins it after the lock is taken and takes it before the lock is
// released), so one holder's timings never reach the next; the map's own mutex covers the map, not the dag.
var lockPhases = struct {
	mu sync.Mutex
	m  map[string][]phaseTiming
}{m: map[string][]phaseTiming{}}

func beginLockPhases(dagID string) {
	lockPhases.mu.Lock()
	defer lockPhases.mu.Unlock()
	lockPhases.m[dagID] = nil
}

// recordLockPhase adds a phase to the dag's current holder; a call with no holder is dropped.
func recordLockPhase(dagID, name string, took time.Duration) {
	lockPhases.mu.Lock()
	defer lockPhases.mu.Unlock()
	if phases, held := lockPhases.m[dagID]; held {
		lockPhases.m[dagID] = append(phases, phaseTiming{name: name, took: took})
	}
}

// takeLockPhases returns the dag's current holder's phases and clears them.
func takeLockPhases(dagID string) []phaseTiming {
	lockPhases.mu.Lock()
	defer lockPhases.mu.Unlock()
	phases := lockPhases.m[dagID]
	delete(lockPhases.m, dagID)
	return phases
}

// phaseClock times the consecutive blocks of one lock holder's work: each enter ends the block before it, and end,
// which a defer calls, ends the last, so a block cut short by an early return is still counted. The cost of a block is
// one time.Now and one append; the log line is built only for a lock that was slow.
type phaseClock struct {
	dagID string
	name  string
	since time.Time
}

func (c *phaseClock) enter(name string) {
	c.end()
	c.name, c.since = name, time.Now()
}

func (c *phaseClock) end() {
	if c.name == "" {
		return
	}
	recordLockPhase(c.dagID, c.name, time.Since(c.since))
	c.name = ""
}

func dagLockCaller() string {
	pcs := make([]uintptr, 16)
	// skip runtime.Callers, this function and logSlowDagLock
	frames := runtime.CallersFrames(pcs[:runtime.Callers(3, pcs)])
	for {
		f, more := frames.Next()
		fn := f.Function[strings.LastIndex(f.Function, "/")+1:]
		if !strings.Contains(fn, "DagMutation") {
			return fmt.Sprintf("%s (%s:%d)", fn, filepath.Base(f.File), f.Line)
		}
		if !more {
			return "unknown"
		}
	}
}

// TryWithDagMutation runs fn only if the dag's lock is free, reporting whether it ran. For a write with
// nothing to gain by waiting: the final stage's Setup command holds this lock for up to SetupTimeout, and a
// cosmetic write that queues behind it delays whatever its own caller does next.
func TryWithDagMutation(dagID string, fn func() error) (bool, error) {
	if dagID == "" {
		return false, fmt.Errorf("dag id is required")
	}
	if !dagMutationLocks.TryLock(dagID) {
		return false, nil
	}
	acquired := time.Now()
	beginLockPhases(dagID)
	defer func() {
		phases := takeLockPhases(dagID)
		dagMutationLocks.Unlock(dagID)
		logSlowDagLock(dagID, 0, time.Since(acquired), phases)
	}()
	return true, fn()
}

func withDagMutation(dagID string, fn func() error) error {
	return WithDagMutation(dagID, fn)
}

var stopRunWorkers = jarvis.StopRunWorkers
var withMutationTx = wstore.WithTx

const cancelCleanupTimeout = 10 * time.Second

func childRunIDs(g *waveobj.TaskGroup) []string {
	var out []string
	for i := range g.Tasks {
		if g.Tasks[i].RunID != "" {
			out = append(out, g.Tasks[i].RunID)
		}
		// a live reviewer is a child too: cancelling the dag must stop it
		if g.Tasks[i].ReviewRunID != "" {
			out = append(out, g.Tasks[i].ReviewRunID)
		}
	}
	if g.PlanReview != nil {
		for _, r := range g.PlanReview.Reviewers {
			if r.RunID != "" {
				out = append(out, r.RunID)
			}
		}
	}
	if g.Final != nil && g.Final.VerifierRunID != "" {
		out = append(out, g.Final.VerifierRunID)
	}
	if g.Final != nil && g.Final.EndReview != nil && g.Final.EndReview.RunID != "" {
		out = append(out, g.Final.EndReview.RunID)
	}
	return out
}

// taskActions serializes the actions on one dag's tasks and holds its ticks off while an action works outside
// the dag lock. Such an action has cancelled a worker's run and not yet recorded why: a tick in that gap would
// derive the task cancelled, or dispatch into the lane being rewound. Taken before the dag lock, never under it;
// a tick, which runs under the dag lock, only tries it.
var taskActions = keyedmutex.New()

// the actor of a retry, skip or escalate, as its run event names it
const (
	ActionByLead  = wshrpc.DagActionBy_Lead
	ActionByHuman = ForwardedByHuman
)

// ActionByFromWire is the actor a dag action's By names: only the lead's CLI names itself, so the cockpit, `wsh runs`
// and anything else that sends no By is the human.
func ActionByFromWire(by string) string {
	if by == wshrpc.DagActionBy_Lead {
		return ActionByLead
	}
	return ActionByHuman
}

// ApplyAction records the human's action on a task; ApplyActionBy takes the actor.
func ApplyAction(ctx context.Context, dagID, taskID, action string, target waveobj.RoutePin) error {
	return ApplyActionBy(ctx, dagID, taskID, action, ActionByHuman, target)
}

// ApplyActionBy records by's action on a task; by is ActionByLead or ActionByHuman.
func ApplyActionBy(ctx context.Context, dagID, taskID, action, by string, target waveobj.RoutePin) error {
	recorded, err := applyAction(ctx, dagID, taskID, action, by, target)
	if !recorded {
		return err
	}
	// the action is recorded even when its stopped worker's tab would not close: tick for the ticks it turned away
	return errors.Join(err, Schedule(ctx, dagID))
}

// afterActionPrep runs once an action's slow half is done, before the action is recorded. A test holds an action
// there, with its taskActions lock taken, to see what a tick does meanwhile.
var afterActionPrep = func() {}

// applyAction reports whether the action was recorded on the task, which is what lets a tick follow it: an action
// refused or cut short before that changed nothing a tick should act on.
func applyAction(ctx context.Context, dagID, taskID, action, by string, target waveobj.RoutePin) (recorded bool, err error) {
	taskActions.Lock(dagID)
	defer taskActions.Unlock(dagID)
	var prep *taskPrep
	if err := withDagMutation(dagID, func() error {
		var err error
		prep, err = prepareActionLocked(ctx, dagID, taskID, action, target)
		return err
	}); err != nil {
		return false, err
	}
	if prep != nil {
		// the worker's run is cancelled by now, so the action finishes whether or not its caller still waits
		ctx = context.WithoutCancel(ctx)
		if err := prep.run(ctx); err != nil {
			return false, err
		}
		afterActionPrep()
	}
	if err := withDagMutation(dagID, func() error {
		if err := prep.checkUnmoved(ctx, dagID, taskID); err != nil {
			return err
		}
		return applyActionLockedBy(ctx, dagID, taskID, action, by, target)
	}); err != nil {
		return false, err
	}
	return true, prep.closeWorkerTab(ctx, taskID)
}

// taskPrep is the slow half of a skip, retry or escalate: stopping the task's worker and rewinding its lane. It is
// decided under the dag lock and run outside it, because each stopped worker exits into HandleChildOutcome, which
// takes that lock, and removing a lane's tree takes tens of seconds.
type taskPrep struct {
	// the task as the locked half found it; the action is not recorded on a task that moved since
	state, runID string
	// the task's cancelled worker run, nil when it has none to stop
	stop *waveobj.Run
	// takes the task's commits off its lane, after the stop so the worker cannot commit behind it
	rewind func(context.Context) error
	// stop only: close the stopped worker's tab, once the task is recorded
	closeTab bool
}

func (p *taskPrep) run(ctx context.Context) error {
	if p.stop != nil {
		if err := stopRunWorkers(ctx, p.stop); err != nil {
			return fmt.Errorf("stopping old run %s: %w", p.stop.ID, err)
		}
	}
	if p.rewind != nil {
		return p.rewind(ctx)
	}
	return nil
}

// checkUnmoved refuses to record an action on a task that changed while its worker was stopped. A cancelled dag is
// left for applyActionLocked to name. The caller holds the dag lock.
func (p *taskPrep) checkUnmoved(ctx context.Context, dagID, taskID string) error {
	if p == nil {
		return nil
	}
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	if task := taskByID(g, taskID); g.Status != DagStatus_Cancelled && (task == nil || task.State != p.state || task.RunID != p.runID) {
		return fmt.Errorf("task %q changed while its worker was being stopped; try again", taskID)
	}
	return nil
}

// closeWorkerTab closes a stopped worker's tab, the one runTabID names, in its run's workspace. It runs after the
// task is recorded Failed, so a tab that will not close leaves no task a tick would relaunch, only an error saying so.
func (p *taskPrep) closeWorkerTab(ctx context.Context, taskID string) error {
	if p == nil || !p.closeTab || p.stop == nil {
		return nil
	}
	if _, err := closeLeadTab(ctx, p.stop); err != nil {
		return fmt.Errorf("task %q is stopped, but its worker's tab did not close: %w", taskID, err)
	}
	return nil
}

// prepareActionLocked validates a skip, retry, escalate or stop, cancels the run of the worker it will stop and returns
// the work left to do outside the lock. Nil for an action that stops and rewinds nothing; applyActionLocked
// rejects what this leaves unjudged.
func prepareActionLocked(ctx context.Context, dagID, taskID, action string, target waveobj.RoutePin) (*taskPrep, error) {
	if action != "skip" && action != "retry" && action != "escalate" && action != "stop" {
		return nil, nil
	}
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return nil, fmt.Errorf("loading dag: %w", err)
	}
	if g.Status == DagStatus_Cancelled {
		return nil, fmt.Errorf("dag %s is cancelled", dagID)
	}
	task := taskByID(g, taskID)
	if task == nil {
		return nil, fmt.Errorf("no task %q", taskID)
	}
	prep := &taskPrep{state: task.State, runID: task.RunID}
	switch action {
	case "skip":
		if !skippable(task.State) {
			return nil, fmt.Errorf("task %q cannot be skipped from state %q", taskID, task.State)
		}
		// a reviewed task's worker already finished: cancelling its run would rewrite a done run. Its commit is
		// still on the lane branch, which lands by squashing, so the branch goes back to before the task. A reviewer
		// still at work in the lane is stopped before that reset; a failed review's reviewer has ended.
		if reviewState(task.State) {
			if task.State == TaskState_Reviewing {
				if prep.stop, err = cancelReviewRun(ctx, g, task); err != nil {
					return nil, err
				}
			}
			prep.rewind = func(ctx context.Context) error { return dropRejectedCommit(ctx, g, task) }
			return prep, nil
		}
		prep.rewind = func(ctx context.Context) error { return dropSkippedAttempt(ctx, g, taskID) }
	case "stop":
		// only a task with a live worker has something to stop; a reviewing task's worker already finished
		if !taskActive(task.State) {
			return nil, fmt.Errorf("task %q cannot be stopped from state %q: only a running or stalled task has a worker", taskID, task.State)
		}
		prep.closeTab = true
	case "retry":
		// a reviewing task is refused, and a failed review's worker already finished
		if reviewState(task.State) {
			return nil, nil
		}
		// before the worker's run is cancelled: a refused retry leaves the task and its run as they were
		if !retryable(task.State) {
			return nil, retryRefusal(task, HeldBack(dagID)[taskID])
		}
	case "escalate":
		owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
		if err != nil {
			return nil, fmt.Errorf("loading owner run: %w", err)
		}
		if _, err := escalationTarget(task, owner, g, target); err != nil {
			return nil, err
		}
		if task.State == TaskState_ReviewFailed {
			return nil, nil
		}
	}
	if prep.stop, err = cancelTaskRun(ctx, g, task); err != nil {
		return nil, err
	}
	return prep, nil
}

// cancelTaskRun cancels the run of a task's worker and returns it for the caller to stop outside the dag lock; nil
// for a task with no run. The cancelled run is how the worker's exit knows the stop was asked for.
func cancelTaskRun(ctx context.Context, g *waveobj.TaskGroup, task *waveobj.TaskNode) (*waveobj.Run, error) {
	if task.RunID == "" {
		return nil, nil
	}
	if err := wstore.UpdateRun(ctx, g.ChannelId, task.RunID, func(r *waveobj.Run) error {
		*r = jarvis.CancelRun(*r)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("cancelling old run %s: %w", task.RunID, err)
	}
	run, err := wstore.GetRun(ctx, g.ChannelId, task.RunID)
	if err != nil {
		return nil, fmt.Errorf("loading old run %s after cancellation: %w", task.RunID, err)
	}
	return run, nil
}

// cancelReviewRun is cancelTaskRun for a task's reviewer: nil when it has none. A reviewer that already finished
// keeps the status it finished with (cancelOpenRun).
func cancelReviewRun(ctx context.Context, g *waveobj.TaskGroup, task *waveobj.TaskNode) (*waveobj.Run, error) {
	if task.ReviewRunID == "" {
		return nil, nil
	}
	if err := wstore.UpdateRun(ctx, g.ChannelId, task.ReviewRunID, func(r *waveobj.Run) error {
		cancelOpenRun(r)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("cancelling reviewer run %s: %w", task.ReviewRunID, err)
	}
	run, err := wstore.GetRun(ctx, g.ChannelId, task.ReviewRunID)
	if err != nil {
		return nil, fmt.Errorf("loading reviewer run %s after cancellation: %w", task.ReviewRunID, err)
	}
	return run, nil
}

// retryRefusal is the error of a retry from a state it would lose work from, saying what to do there instead. held is
// why the last dispatch held the task back (HeldBack), "" when it did not.
//
// A task the worker cap or the memory gate holds stays refused, with the hold named, rather than forced past it (run
// ebf318c1): it has not started, so a retry has nothing to start over, and either gate holds it only while other
// workers run. The cap lets each run its share; the memory gate holds a task only beside a live worker of its own run
// (workerGrant, since d561ef671, the fix for the run's 1h20m starve), and forcing it would put a worker on a machine
// the gate judged short of memory. A skip drops a held task like any pending one (skippable, since 078afd010).
func retryRefusal(task *waveobj.TaskNode, held string) error {
	id := task.ID
	var instead string
	switch task.State {
	case TaskState_Done:
		if task.Gate && !task.Released {
			instead = fmt.Sprintf("a gate waits for you: `wsh jarvis dag approve %s` releases it, `wsh jarvis dag sendback %s` runs it again", id, id)
		} else {
			instead = "its worker finished, and its commit has merged or waits to merge, which a new attempt would not replace; tell a task that has not run yet what is wrong with `wsh jarvis dag amend <task> \"<note>\"`"
		}
	case TaskState_BlockedMerge:
		instead = fmt.Sprintf("its merge conflicted, and the conflicted squash waits in the project tree; resolve it there, `git add` it without committing, then `wsh jarvis dag merge %s --continue`", id)
	case TaskState_Verifying:
		instead = "its commit has merged and the plan's Verify is running; wait for it to finish"
	case TaskState_VerifyFailed:
		instead = fmt.Sprintf("its commit has merged and Verify failed on it; fix that in the project tree, commit, then `wsh jarvis dag merge %s --continue`", id)
	case TaskState_Skipped:
		instead = "it was skipped, and a skipped task stays skipped"
	case TaskState_Pending, TaskState_Ready:
		instead = "it has not started: the engine dispatches it when a slot is free"
		if held != "" {
			instead = fmt.Sprintf("it has not started: the engine holds it back because %s, and starts it once a worker of its run or another run ends; nothing starts it sooner. `wsh jarvis dag skip %s` drops it", held, task.ID)
		}
	default:
		instead = "only a running, stalled, failed or review-failed task can start over"
	}
	return fmt.Errorf("task %q cannot be retried from state %q: %s", id, task.State, instead)
}

func escalationTarget(task *waveobj.TaskNode, owner *waveobj.Run, group *waveobj.TaskGroup, target waveobj.RoutePin) (waveobj.RoutePin, error) {
	if task == nil {
		return waveobj.RoutePin{}, fmt.Errorf("task is required")
	}
	// not blocked-merge: its worker finished, and a fresh one would leave the conflicted squash holding later merges
	if task.State == TaskState_BlockedMerge {
		return waveobj.RoutePin{}, fmt.Errorf("task %q cannot be escalated from state %q: its worker finished, and a fresh one would leave the conflicted squash in the project tree; resolve the conflict there, then `wsh jarvis dag merge %s --continue`", task.ID, task.State, task.ID)
	}
	if task.State != TaskState_Failed && task.State != TaskState_Stalled && task.State != TaskState_ReviewFailed {
		return waveobj.RoutePin{}, fmt.Errorf("task %q cannot be escalated from state %q", task.ID, task.State)
	}
	if task.Escalations >= 1 {
		return waveobj.RoutePin{}, fmt.Errorf("task %q is already escalated; it is blocked for the human", task.ID)
	}
	if target.Model == "" {
		return waveobj.RoutePin{}, fmt.Errorf("escalating %q: a target model is required", task.ID)
	}
	if target.Runtime == "" {
		target.Runtime = effectiveTaskRoute(task, owner, group).Runtime
	}
	target = waveobj.RoutePin{Runtime: target.Runtime, Model: target.Model}
	if _, err := runroute.Resolve(target); err != nil {
		return waveobj.RoutePin{}, fmt.Errorf("escalating %q: %w", task.ID, err)
	}
	return target, nil
}

// applyEscalation repins a task to a chosen model and returns it to pending so the next tick
// dispatches it fresh.
func applyEscalation(task *waveobj.TaskNode, target waveobj.RoutePin) {
	task.RunSpec.Runtime = target.Runtime
	task.RunSpec.Model = target.Model
	task.Attempts = 0
	task.LastFailureKind = ""
	task.Escalations++
	task.ModelSource = waveobj.TaskModelSource_Escalation
	task.State = TaskState_Pending
	task.RunID = ""
}

// applyActionLocked records an action on the dag. For a skip, retry or escalate the caller has run the action's
// taskPrep: nothing here stops a worker or touches a tree.
func applyActionLocked(ctx context.Context, dagID, taskID, action string, target waveobj.RoutePin) error {
	return applyActionLockedBy(ctx, dagID, taskID, action, ActionByHuman, target)
}

// applyActionLockedBy is applyActionLocked for an action by by: after the persist a retry, skip or escalate writes
// the run event that names who made it.
func applyActionLockedBy(ctx context.Context, dagID, taskID, action, by string, target waveobj.RoutePin) error {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	if g.Status == DagStatus_Cancelled {
		return fmt.Errorf("dag %s is cancelled", dagID)
	}
	if action == "setmodel" || action == "leadmodels" {
		return applyModelActionLocked(ctx, g, taskID, action, target)
	}
	var emit []func()
	switch action {
	case "approve":
		if reviewFailed(g, taskID) {
			// the lead overrules the reviewer: the worker's commit lands as it is
			taskByID(g, taskID).State = TaskState_Done
			emit = append(emit, func() {
				appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindReviewOverruled, nil, map[string]any{"taskid": taskID})
			})
		} else {
			g2, err := ApproveGate(g, taskID)
			if err != nil {
				return err
			}
			g = g2
		}
	case "sendback":
		g2, err := SendBackGate(g, taskID)
		if err != nil {
			return err
		}
		g = g2
	case "skip":
		if err := SkipTask(g, taskID); err != nil {
			return err
		}
		emit = append(emit, func() {
			appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindTaskSkipped, nil, map[string]any{"taskid": taskID, "by": by})
		})
	case "retry":
		if task := taskByID(g, taskID); task != nil && task.State == TaskState_Reviewing {
			// its worker finished and a reviewer is judging it; the review's own guards end a stuck reviewer
			return fmt.Errorf("task %q is under review; wait for the verdict (a reviewer silent past %s is replaced)", taskID, ReviewTimeout)
		}
		if reviewFailed(g, taskID) {
			// the rounds start over from the findings; the worker's run already finished
			taskByID(g, taskID).ReviewRound = 0
		}
		if err := RetryTask(g, taskID); err != nil {
			return err
		}
		// the human's retry is the answer to the failures so far, as an escalation is: the engine's own retries start over
		taskByID(g, taskID).Attempts = 0
		emit = append(emit, func() {
			appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindTaskRetried, nil, map[string]any{"taskid": taskID, "auto": false, "by": by})
		})
	case "escalate":
		task := taskByID(g, taskID)
		if task == nil {
			return fmt.Errorf("no task %q", taskID)
		}
		owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
		if err != nil {
			return fmt.Errorf("loading owner run: %w", err)
		}
		target, err := escalationTarget(task, owner, g, target)
		if err != nil {
			return err
		}
		if task.State == TaskState_ReviewFailed {
			task.ReviewRound = 0
		}
		applyEscalation(task, target)
		RecomputeDagStatus(g)
		emit = append(emit, func() {
			appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindTaskEscalated, nil, map[string]any{
				"taskid": taskID, "model": target.Model, "runtime": target.Runtime, "by": by,
			})
		})
	case "stop":
		task := taskByID(g, taskID)
		if task == nil {
			return fmt.Errorf("no task %q", taskID)
		}
		// Failed, not Cancelled: only CancelGroup moves a task to cancelled, for the whole dag. The run is dropped
		// so DeriveTaskStates cannot map its cancellation back onto the task as a worker-stopped failure.
		task.State = TaskState_Failed
		task.LastFailureKind = FailureKindStopped
		task.RunID = ""
	default:
		return fmt.Errorf("unknown dag action %q", action)
	}
	// the circuit-break's contract is "stop and ask a human", and this action is the answer — so the
	// streak is spent. Without this the dispatch guard deadlocks: nothing spawns, so no fresh success
	// can ever arrive to clear the counter that is stopping the spawns. Terminal task state still
	// blocks the dag on its own, so this only forgives the counter, never a real failure.
	g.Failures = 0
	RecomputeDagStatus(g)
	g.UpdatedTs = time.Now().UnixMilli()
	if err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		*cur = *g
		return nil
	}); err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, g.OID))
	for _, fn := range emit {
		fn()
	}
	return nil
}

func MarkBlockedMerge(ctx context.Context, dagID, childRunID string) error {
	return withDagMutation(dagID, func() error {
		return markBlockedMergeLocked(ctx, dagID, childRunID, nil)
	})
}

// markBlockedMergeLocked is the body of MarkBlockedMerge for callers already holding the dag
// mutation lock (the merge path takes it before running git, so it cannot re-enter). files are the conflicted
// paths the lead's wake names, nil when the caller could not read them.
func markBlockedMergeLocked(ctx context.Context, dagID, childRunID string, files []string) error {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	if g.Status == DagStatus_Cancelled {
		return fmt.Errorf("dag %s is cancelled", dagID)
	}
	found := false
	taskID := ""
	for i := range g.Tasks {
		if g.Tasks[i].RunID == childRunID {
			g.Tasks[i].State = TaskState_BlockedMerge
			taskID = g.Tasks[i].ID
			found = true
			break
		}
	}
	if !found {
		return fmt.Errorf("no task owns run %s", childRunID)
	}
	RecomputeDagStatus(g)
	g.UpdatedTs = time.Now().UnixMilli()
	if err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		*cur = *g
		return nil
	}); err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, g.OID))
	PostWake(ctx, g.ChannelId, g.RunID, mergeConflictWake(taskID, files))
	return nil
}

// recordMergeFailureLocked stamps a squash git refused outright — not a conflict, which leaves the tree
// mid-merge and has its own state. The automatic path re-claims a merge-ready lane every tick, so a
// refusal that is only returned to the caller is a loop nobody can see: the S5b live check spent five
// minutes retrying a squash an untracked file was blocking, with ten identical task-merge-started rows
// and a healthy-looking run. The count is what ends it. Up to the limit the refusal stays retryable,
// because the refusals worth retrying are exactly the ones a human clears out from under the run; at the
// limit the task blocks, which takes it out of autoMergeable and puts it in front of the lead.
// The caller holds the dag mutation lock.
func recordMergeFailureLocked(ctx context.Context, dagID, taskID, errText string, limit int) error {
	g, err := wstore.GetDag(ctx, dagID)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	task := taskByID(g, taskID)
	if task == nil {
		return fmt.Errorf("no task %q", taskID)
	}
	task.MergeFailures++
	task.MergeError = errText
	blocked := task.MergeFailures >= limit
	if blocked {
		task.State = TaskState_BlockedMerge
	}
	RecomputeDagStatus(g)
	g.UpdatedTs = time.Now().UnixMilli()
	if err := wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		*cur = *g
		return nil
	}); err != nil {
		return err
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, g.OID))
	appendRunEvent(ctx, g.ChannelId, g.RunID, waveobj.RunEventKindTaskMergeFailed, nil, map[string]any{
		"taskid":  taskID,
		"error":   errText,
		"attempt": task.MergeFailures,
		"blocked": blocked,
	})
	if blocked {
		PostWake(ctx, g.ChannelId, g.RunID, mergeFailedWake(taskID, errText))
	}
	return nil
}

// clearMergeFailureLocked gives a task its full retry budget back, for the human's explicit
// `dag merge --continue` after they cleared whatever git was refusing over. Without it a retry starts
// already at the limit and blocks again on its first refusal. The caller holds the dag mutation lock.
func clearMergeFailureLocked(ctx context.Context, dagID, taskID string) error {
	return wstore.UpdateDag(ctx, dagID, func(cur *waveobj.TaskGroup) error {
		task := taskByID(cur, taskID)
		if task == nil {
			return fmt.Errorf("no task %q", taskID)
		}
		task.MergeFailures, task.MergeError = 0, ""
		return nil
	})
}

// cancelledDag is what the locked half of Cancel leaves for the tree removals that run after it.
type cancelledDag struct {
	g           *waveobj.TaskGroup
	runIDs      []string
	projectPath string
	landOwner   *waveobj.Run
	errs        []error
}

func Cancel(ctx context.Context, dagID string) error {
	_, err := cancelDag(ctx, dagID, false)
	return err
}

// endedRunSettles reports whether g must be cancelled because its owner run ended. Nothing else moves such a dag:
// its lead is gone, and a landed run deleted the branch every tick reads. Cancelled, not done, for a done run too:
// done is the final stage's verdict, which a failed or unfinished final never gave; the run records that it was
// completed anyway, and g.Final keeps what the stage found. A done run's finalizing dag is left to finish until the
// run lands, since the held land waits on its verdict; so is a blocked one whose failed final holds the land, for the
// human's rerun (awaitsFinalRerun). A running one keeps its children (ShouldCloseOrchestratorLead).
func endedRunSettles(g *waveobj.TaskGroup, owner *waveobj.Run) bool {
	if g.Status == DagStatus_Done || g.Status == DagStatus_Cancelled || awaitsFinalRerun(g, owner) {
		return false
	}
	switch owner.Status {
	case jarvis.RunStatus_Cancelled:
		return true
	case jarvis.RunStatus_Done:
		landed := owner.Land != nil && owner.Land.State == LandState_Landed
		return g.Status == DagStatus_Blocked || (g.Status == DagStatus_Finalizing && landed)
	}
	return false
}

// ownerEndedSettles is endedRunSettles for a stored dag, read without the dag lock. A run that cannot be read
// answers false: the tick reads the same run and reports the error.
func ownerEndedSettles(ctx context.Context, g *waveobj.TaskGroup) bool {
	owner, err := wstore.GetRun(ctx, g.ChannelId, g.RunID)
	return err == nil && endedRunSettles(g, owner)
}

// settleEndedRun cancels a dag endedRunSettles still holds once the dag lock is taken, and reports whether it did.
func settleEndedRun(ctx context.Context, dagID string) (bool, error) {
	return cancelDag(ctx, dagID, true)
}

// cancelDag is Cancel, or settleEndedRun with runEnded, and reports whether it cancelled the dag.
func cancelDag(ctx context.Context, dagID string, runEnded bool) (bool, error) {
	// the lock can be held for minutes (the final stage's Setup) and the wait spends the caller's rpc budget; a cancel
	// must still land after its caller stops waiting, or the run keeps going
	ctx = context.WithoutCancel(ctx)
	// a Setup waits for a heavy-job slot with no bound on the wait (its timeout starts once the slot is granted), and
	// the final stage's holds this lock while it waits: cut every Setup off, as a pause does. A task's own Setup runs
	// outside the lock, and the cancel finds its task preparing: the cancel drops its entry (cancelLocked), and the prepare
	// ends with nothing to spawn and removes the tree it made if this cancel's removal ran before the tree existed.
	endStopping := stopDagSetup(dagID)
	defer endStopping()
	var c *cancelledDag
	if err := withDagMutation(dagID, func() error {
		var err error
		c, err = cancelLocked(ctx, dagID, runEnded)
		return err
	}); err != nil {
		return false, err
	}
	if c == nil {
		return false, nil
	}
	// cancelled work is abandoned, so every task's tree goes through the same durable cleanup path, outside the
	// lock: each removal takes tens of seconds and the workers stopped above exit into that lock.
	// dump dirty state first; each cleanup outcome persists and publishes before the next task.
	errs := c.errs
	if IsGitRepo(c.projectPath) {
		removeCtx := context.WithoutCancel(ctx)
		// unreadable leaves it empty, and the patch falls back to the checkout's head
		landHead, _ := landingHead(removeCtx, c.landOwner)
		for i := range c.g.Tasks {
			taskID := c.g.Tasks[i].ID
			// a lane's tasks share one key: the first removes the tree, the rest find nothing left to do
			key := LaneWorktreeKey(c.g, taskID)
			// a merged task's work is the ended run's, not abandoned
			if !runEnded || !c.g.Tasks[i].Merged {
				DumpRecoveryPatch(removeCtx, c.projectPath, key, landHead) // best effort
			}
			if err := removeTaskTree(removeCtx, dagID, taskID, true); err != nil {
				errs = append(errs, fmt.Errorf("worktree %s: %w", key, err))
			}
		}
	}
	for _, runID := range c.runIDs {
		if runID != "" {
			wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Run, runID))
			wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, c.g.ChannelId))
		}
	}
	return true, errors.Join(errs...)
}

// cancelLocked writes the cancelled state and stops every worker; its error is only the state write's, and the
// worker stops' errors ride on the result for Cancel to return. With runEnded it cancels only a dag endedRunSettles
// holds, returning nil otherwise, and leaves the owner's own worker alone: its run ended by itself, and a done lead
// may still be in its complete, waiting on the land.
func cancelLocked(ctx context.Context, dagID string, runEnded bool) (*cancelledDag, error) {
	var gCopy *waveobj.TaskGroup
	var runIDs []string
	var projectPath string
	var landOwner *waveobj.Run
	if err := withMutationTx(ctx, func(tx *wstore.TxWrap) error {
		txCtx := tx.Context()
		g, err := wstore.GetDag(txCtx, dagID)
		if err != nil {
			return err
		}
		owner, err := wstore.GetRun(txCtx, g.ChannelId, g.RunID)
		if err != nil {
			return err
		}
		if runEnded && !endedRunSettles(g, owner) {
			return nil
		}
		projectPath, landOwner = owner.ProjectPath, owner
		CancelGroup(g)
		if IsGitRepo(projectPath) {
			for i := range g.Tasks {
				g.Tasks[i].CleanupPending = true
				g.Tasks[i].CleanupError = ""
				g.Tasks[i].CleanupAttempts = 0
			}
		}
		if err := wstore.UpdateDag(txCtx, dagID, func(cur *waveobj.TaskGroup) error {
			*cur = *g
			return nil
		}); err != nil {
			return err
		}
		gCopy = g
		runIDs = append([]string{g.RunID}, childRunIDs(g)...)
		for _, runID := range runIDs {
			if runID == "" {
				continue
			}
			if err := wstore.UpdateRun(txCtx, g.ChannelId, runID, func(r *waveobj.Run) error {
				// a landed task's run keeps its outcome, as CancelGroup keeps the done task; its worker is still stopped below
				if r.Status != jarvis.RunStatus_Done {
					*r = jarvis.CancelRun(*r)
				}
				return nil
			}); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	if gCopy == nil {
		return nil, nil
	}
	// no tick comes to drop them: a cancelled dag's pass returns before it settles any. A prepare still running finds its
	// entry gone and removes its own tree (prepareTaskTree)
	dropTreePreps(dagID, nil)

	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Dag, dagID))
	source := "cancel"
	if runEnded {
		source = "run-ended"
	}
	// dag-cancelled: the terminal lifecycle boundary, recorded only after the cancelled state persists.
	appendRunEvent(ctx, gCopy.ChannelId, gCopy.RunID, waveobj.RunEventKindDagCancelled, nil, map[string]any{"source": source})
	stopDagVerify(dagID)
	stopDagFinal(dagID)
	cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cancelCleanupTimeout)
	defer cancel()
	var errs []error
	for _, runID := range runIDs {
		if runID == "" || (runEnded && runID == gCopy.RunID) {
			continue
		}
		run, err := wstore.GetRun(cleanupCtx, gCopy.ChannelId, runID)
		if err != nil {
			errs = append(errs, fmt.Errorf("loading run %s: %w", runID, err))
			continue
		}
		if err := stopRunWorkers(cleanupCtx, run); err != nil {
			errs = append(errs, fmt.Errorf("run %s: %w", runID, err))
		}
		// stopping ends the process and leaves the tab: a plan reviewer or verifier cancelled before its verdict is
		// queued nowhere else, and its row stayed under the cancelled run for good
		if run.StageRole != "" {
			queueFinishedSession(gCopy.ChannelId, runID)
		}
	}
	// a verifying stage's detached tree outlived its commands; the verifier stopped above was its last user
	if gCopy.Final != nil && gCopy.Final.State == FinalState_Verifying {
		var release []func()
		releaseFinalTree(gCopy, landOwner, &release)
		for _, fn := range release {
			fn()
		}
	}
	return &cancelledDag{g: gCopy, runIDs: runIDs, projectPath: projectPath, landOwner: landOwner, errs: errs}, nil
}
