// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/runqueue"
	"github.com/wavetermdev/waveterm/pkg/sysmsg"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The session that started a run hears once how it ended (spec 2026-10-14-run-handoff-lifecycle-design, section 6).
// The run queue's loop calls notifyOrigins on every evaluation, so a run's outcome, a session that went idle, and
// wavesrv starting up with an untold run all reach the same place.

const (
	// originWakeRetry is how long a run waits before another wake of its sleeping origin is tried after one failed:
	// every try relaunches the agent, and the loop would otherwise try on each 15s tick.
	originWakeRetry = 5 * time.Minute
	// originHoldForever keeps a run out of later passes for the life of the process.
	originHoldForever = 100 * 365 * 24 * time.Hour
	// originAbsentHold is how long a run waits after a pass found its origin tab with no agent the roster lists (not
	// started yet, relaunching, or its shell gone for good); each such pass doubles it, up to originAbsentHoldMax. The
	// message is never dropped while the tab exists, and the roster is not read every tick for a tab that never comes
	// back; an agent that does is told at most originAbsentHoldMax later.
	originAbsentHold    = 15 * time.Second
	originAbsentHoldMax = 2 * time.Minute
	// originGoalMax bounds the goal quoted in the message's first line.
	originGoalMax = 100
)

// seams the tests script: what notifyOrigins reads and calls outside the roster
var (
	// originNoticeRuns lists the runs with originnotify and no originnotifiedts, oldest first.
	originNoticeRuns = wstore.GetRunsAwaitingOriginNotice
	// originStamp records that the origin was dealt with (told, or nothing to tell) on the stored run.
	originStamp = stampOriginNotified
	// originDag is the dag a run was submitted with, nil when there is none or it cannot be read.
	originDag = loadOriginDag
	// originWakeEnabled reads runs:wakeorigin: unset is true. It never gates a conductor: a run's outcome and a worker's
	// notice always reach one (originIsConductorTab).
	originWakeEnabled = func() bool {
		v := wconfig.GetWatcher().GetFullConfig().Settings.RunsWakeOrigin
		return v == nil || *v
	}
	// originIsConductorTab says a tab is an initiative's conductor (session:conductor, conductor.IsConductorTab). A tab
	// that cannot be read is no conductor, and the failure is logged.
	originIsConductorTab = func(ctx context.Context, tabId string) bool {
		tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
		if err != nil {
			log.Printf("runs: reading tab %s to see whether it is a conductor: %v", tabId, err)
			return false
		}
		if tab == nil {
			return false
		}
		_, ok := conductor.IsConductorTab(tab.Meta)
		return ok
	}
	// originWake wakes a sleeping origin and delivers the message once it has reported in. The message is arcterm's own
	// (a run's outcome, a worker's notice, a conductor's lines), so the study check passes it over.
	originWake = func(ctx context.Context, row *agentRow, message string, fresh bool) error {
		sysmsg.Note(row.blockId, message)
		return wakeAgent(ctx, row, message, fresh)
	}
)

var (
	// originHeld keeps a run out of a pass until the time: a message that was sent but whose stamp failed (forever,
	// so it is never sent twice), a wake that failed (for originWakeRetry), or an origin tab with no agent
	// (originAbsentHold, doubled per absence counted in originAbsences).
	originHeldMu   sync.Mutex
	originHeld     = map[string]time.Time{}
	originAbsences = map[string]int{}
	// originNow is the clock the holds read; a test moves it.
	originNow = time.Now
)

func holdOrigin(runId string, d time.Duration) {
	originHeldMu.Lock()
	defer originHeldMu.Unlock()
	originHeld[runId] = originNow().Add(d)
}

// holdAbsentOrigin holds a run whose origin tab has no agent, a little longer at each absence in a row.
func holdAbsentOrigin(runId string) {
	originHeldMu.Lock()
	defer originHeldMu.Unlock()
	n := originAbsences[runId]
	originAbsences[runId] = n + 1
	d := originAbsentHoldMax
	if n < 4 { // 15 s << 4 is already past the cap
		d = min(originAbsentHold<<n, originAbsentHoldMax)
	}
	originHeld[runId] = originNow().Add(d)
}

func originIsHeld(runId string) bool {
	originHeldMu.Lock()
	defer originHeldMu.Unlock()
	return originNow().Before(originHeld[runId])
}

func stampOriginNotified(ctx context.Context, run *waveobj.Run) error {
	return wstore.UpdateRun(ctx, run.ChannelOID, run.ID, func(r *waveobj.Run) error {
		if r.OriginNotifiedTs == 0 {
			r.OriginNotifiedTs = time.Now().UnixMilli()
		}
		return nil
	})
}

func loadOriginDag(ctx context.Context, dagORef string) *waveobj.TaskGroup {
	if dagORef == "" {
		return nil
	}
	dag, err := wstore.GetDagShared(ctx, dagORef)
	if err != nil {
		log.Printf("runs: reading dag %s for an origin message: %v", dagORef, err)
		return nil
	}
	return dag
}

// notifyOrigins messages the origin session of each run that reached a final outcome, once. A run whose origin is
// working or asking waits for a later pass, and so does one whose tab exists but has no agent in the roster (not
// started yet, or relaunching); one whose tab is gone, and a cancelled run, is stamped without a message. A pass that
// finds nothing to tell reads no roster.
//
// With runs:wakeorigin off only a run whose origin is an initiative's conductor is told: a conductor that never heard a
// run end could not drive its initiative. Such a conductor is woken when it sleeps, and one at its prompt whose
// context has passed its threshold is compacted first (compactConductorFirst, at a chunk boundary), the run's notice
// waiting for the pass after the compaction has landed.
func notifyOrigins(ctx context.Context) {
	wakeOn := originWakeEnabled()
	runs, err := originNoticeRuns(ctx)
	if err != nil {
		log.Printf("runs: reading the runs whose origin is to hear of them: %v", err)
		return
	}
	var rows []agentRow
	rosterRead := false
	conductors := map[string]bool{} // origin tab ids read this pass
	isConductor := func(tabId string) bool {
		c, ok := conductors[tabId]
		if !ok {
			c = originIsConductorTab(ctx, tabId)
			conductors[tabId] = c
		}
		return c
	}
	for _, run := range runs {
		if ctx.Err() != nil {
			return
		}
		if !run.OriginNotify || run.OriginNotifiedTs != 0 || originIsHeld(run.ID) {
			continue
		}
		cancelled := run.Status == jarvis.RunStatus_Cancelled
		if final, _, _ := runqueue.Outcome(run); !final && !cancelled {
			continue
		}
		if !wakeOn && (run.OriginTabId == "" || !isConductor(run.OriginTabId)) {
			continue // the setting is off and this run's origin is no conductor: left for a pass with it on
		}
		if cancelled || run.OriginTabId == "" {
			stampOrigin(ctx, run)
			continue
		}
		if !rosterRead {
			facts, err := loadAgentRosterFacts(ctx)
			if err != nil {
				log.Printf("runs: reading the agent roster to tell an origin session: %v", err)
				return
			}
			rows, rosterRead = buildAgentRoster(facts), true
		}
		row := originRow(rows, run.OriginTabId)
		if row == nil {
			// The roster leaves out a tab whose shell is not running and that is not asleep: every agent tab for the
			// first moments after wavesrv starts (before the frontend restarts the block controllers), and an agent
			// that is relaunching. Only a tab that no longer exists has nobody to tell.
			if tabAgentBlock(ctx, run.OriginTabId) == "" {
				stampOrigin(ctx, run)
			} else {
				holdAbsentOrigin(run.ID)
			}
			continue
		}
		if row.State == wshrpc.AgentsState_Working || row.State == wshrpc.AgentsState_Asking {
			continue // never in the middle of a turn the person is having; the next pass asks again
		}
		msg := originMessage(run, originDag(ctx, run.DagORef), isConductor(run.OriginTabId))
		if row.State == wshrpc.AgentsState_Sleeping {
			if err := originWake(ctx, row, msg, false); err != nil {
				log.Printf("runs: waking %s to tell it how run %s ended: %v", row.Name, run.ID, err)
				holdOrigin(run.ID, originWakeRetry)
				continue
			}
		} else {
			if isConductor(run.OriginTabId) && compactConductorFirst(ctx, row, true) {
				continue // its compaction is on its way: the notice goes on a pass after it has landed
			}
			deliverSystemMessage(row.blockId, msg)
		}
		stampOrigin(ctx, run)
	}
}

// stampOrigin records that the run's origin is dealt with. When the write fails the run is held out of this
// process's later passes: the message may already have been sent, and it is never sent twice.
func stampOrigin(ctx context.Context, run *waveobj.Run) {
	if err := originStamp(ctx, run); err != nil {
		log.Printf("runs: stamping run %s as told to its origin: %v", run.ID, err)
		holdOrigin(run.ID, originHoldForever)
		return
	}
	originHeldMu.Lock()
	delete(originAbsences, run.ID)
	originHeldMu.Unlock()
}

// originRow finds the live agent whose tab started the run, by its exact id.
func originRow(rows []agentRow, tabId string) *agentRow {
	for i := range rows {
		if rows[i].TabId == tabId {
			return &rows[i]
		}
	}
	return nil
}

// originMessage is what the origin session is told when its run ends: plain text (never a slash command, and not an
// agent envelope: the run is no agent, and offers no reply channel) whose first line names the run. A run that
// landed asks the session to review the result; one that was held asks it to diagnose, not to force the land. A part
// whose data is missing is left out: no dag has no task count and no plan line, no evidence has no file count.
//
// A conductor's origin keeps the outcome and plan lines and ends with the conductor skill's row for the outcome
// (skills/conductor/SKILL.md, "The lines Arc sends") in place of that advice: it starts the next chunk's run without a
// person, so it is never told to report to the user, to stop starting runs, or to hand a held run to the user.
func originMessage(run *waveobj.Run, dag *waveobj.TaskGroup, conducted bool) string {
	id := run.ID[:min(8, len(run.ID))]
	head := "[arc] Run " + id
	if goal := originGoal(run.Goal); goal != "" {
		head += fmt.Sprintf(" %q", goal)
	}
	_, landed, reason := runqueue.Outcome(run)
	var lines []string
	if landed {
		target := "the checkout"
		if run.Land != nil && run.BaseBranch != "" {
			target = run.BaseBranch
		}
		lines = append(lines, head+" landed: merged into "+target+originDetail(run, dag)+".")
	} else if reason = strings.TrimRight(strings.Join(strings.Fields(reason), " "), "."); reason != "" {
		lines = append(lines, head+" held: "+reason+".")
	} else {
		lines = append(lines, head+" held.")
	}
	if dag != nil && dag.PlanPath != "" {
		lines = append(lines, "Plan: "+originPlanPath(dag.PlanPath, run.ProjectPath))
	}
	switch {
	case conducted && landed:
		lines = append(lines, "Read its report with wsh runs show "+id+", check the chunk against the kickoff, tick it if nothing it was for is left, re-plan the chunks that depended on it from what landed, and start what is now ready. Go on to the next open chunk without waiting for the person.")
	case conducted:
		lines = append(lines, "Diagnose with wsh runs show "+id+". Do not force the land. Retry the chunk once with a changed plan, and park it on a second failure, as arc:conductor says. Keep working the chunks that do not depend on it.")
	case landed:
		lines = append(lines, "Review it as the session that wrote the plan: check the result against the spec, record anything that still needs a hand check, make sure user-facing changes have their CHANGELOG line, tick the initiative chunk if one is linked, then report to the user in a few lines. Do not start another run.")
	default:
		lines = append(lines, "Diagnose with wsh runs show "+id+". Do not force the land; propose the fix to the user.")
	}
	return strings.Join(lines, "\n")
}

// originGoal is the goal's first line, cut to originGoalMax characters.
func originGoal(goal string) string {
	first, _, _ := strings.Cut(goal, "\n")
	first = strings.TrimSpace(first)
	if r := []rune(first); len(r) > originGoalMax {
		first = strings.TrimSpace(string(r[:originGoalMax-1])) + "…"
	}
	return first
}

// originDetail is the parenthesis after "merged into <target>": the tasks done, the final stage's verdict and the
// size of the diff, each left out when unknown; empty when none is known.
func originDetail(run *waveobj.Run, dag *waveobj.TaskGroup) string {
	var parts []string
	if dag != nil && len(dag.Tasks) > 0 {
		done := 0
		for _, t := range dag.Tasks {
			if t.State == "done" {
				done++
			}
		}
		parts = append(parts, fmt.Sprintf("%d/%d tasks", done, len(dag.Tasks)))
	}
	if ev := run.Evidence; ev != nil {
		if ev.Verification != nil && ev.Verification.State != "" {
			parts = append(parts, "Final "+ev.Verification.State)
		}
		if n := len(ev.Files); n > 0 {
			noun := "files"
			if n == 1 {
				noun = "file"
			}
			parts = append(parts, fmt.Sprintf("%d %s +%d/-%d", n, noun, ev.AddTotal, ev.DelTotal))
		}
	}
	if len(parts) == 0 {
		return ""
	}
	return " (" + strings.Join(parts, ", ") + ")"
}

// originPlanPath is the plan's path as the session knows it: relative to the project when it is inside it, in forward
// slashes either way. A branch-landed dag already keeps it repo-relative.
func originPlanPath(planPath, projectPath string) string {
	p := strings.ReplaceAll(planPath, `\`, "/")
	root := strings.TrimRight(strings.ReplaceAll(projectPath, `\`, "/"), "/")
	if root != "" && len(p) > len(root)+1 && p[len(root)] == '/' && strings.EqualFold(p[:len(root)], root) {
		return p[len(root)+1:]
	}
	return p
}
