// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	// LeadAskDeadline is how long the lead owns a child's question before it moves to the human: above
	// the 155s worst compaction plus a Read/Grep answer, below the 15m stall threshold.
	LeadAskDeadline = 10 * time.Minute
	// WakeConfirmTimeout is how long a typed wake may go without the lead turning working.
	WakeConfirmTimeout = 30 * time.Second
	// MaxAutoRelaunches is how many times the engine brings back an autonomous run's dead lead by itself before
	// its questions go to the human: a lead that keeps dying is not a flake.
	MaxAutoRelaunches = 3
	// LeadHungAfter is how long a lead may hold the run's wakes while working, with its process tree idle, before the
	// engine calls it hung. Run 1cad2fd0's lead sat in one `dag merge` call for 2h30m with nothing under it, and every
	// wake after it waited behind the working state. A lead running a long command uses CPU, so it is left alone and
	// judged again one window later; a lead waiting on a person's answer is never counted.
	LeadHungAfter = 30 * time.Minute
	// LeadFirstTurnWait bounds how long wakes wait for a lead started with a first message to begin it. Claude Code
	// reports a new or resumed session idle from SessionStart before that message's UserPromptSubmit, seconds later on
	// a busy machine; a lead still idle from SessionStart past this never got its message, and a wake starts its turn.
	LeadFirstTurnWait = 2 * time.Minute
)

// sessionStartHook is the Claude Code hook a new or resumed session reports idle from, before its first message runs.
const sessionStartHook = "SessionStart"

// why a lead stopped getting wakes; each lands on the lead-wake-failed row and on every ask it hands over.
const (
	leadNotRunningNote   = "lead process is not running"
	wakeUnconfirmedNote  = "lead did not respond to a wake"
	leadDeadNote         = "lead is not taking wakes"
	leadLaunchFailedNote = "lead could not be started"
	leadHungNote         = "lead hung: working with an idle process for over 30 min"
	leadUnstoppedNote    = leadHungNote + ", and its process could not be stopped"
)

// handoffInstructions is what a lead's compaction keeps once its plan is handed over (spec §7): what the
// spec does not already hold.
const handoffInstructions = "Keep: what the human said that the spec does not record, and the reason behind each decision. Drop: code you read, drafts, tool output."

// HandoffCompact is the handoff as typed into a lead: the compaction lands at the natural boundary
// instead of mid-wake. A session with a stream is asked to compact instead (streamMsg).
const HandoffCompact = "/compact " + handoffInstructions

type leadState struct {
	BlockId string
	TabId   string
	Alive   bool
	State   string
	// Hook is the Claude Code hook behind State, for the held-wake log line
	Hook string
	// NoLead is a dag-holding run that has never had a lead worker, as opposed to one whose lead exited.
	NoLead bool
	// Starting is a lead whose process has not run yet: its controller is absent or still initializing.
	Starting bool
}

// leadStateFn reads the lead's block, whether its process runs and its latest agent state. A var so
// tests can script the lead without a live block.
var leadStateFn = readLeadState

// sendWakeFn hands a wake to the lead's block; text "" presses Enter alone. A var for tests.
var sendWakeFn = sendWake

// typeWakeFn types into the lead's terminal whether or not its mod holds a stream. A var for tests.
var typeWakeFn = typeWake

var wakeNow = func() int64 { return time.Now().UnixMilli() }

// stopLeadFn ends a hung lead's process; its tab stays for the person to read. A var for tests.
var stopLeadFn = blockcontroller.DestroyBlockController

// leadStopWait bounds the wait for stopLeadFn: DestroyBlockController waits on the process with no timeout of its
// own, so a lead that will not die would otherwise hold its run's hand-over for good. A var for tests.
var leadStopWait = 30 * time.Second

// LaunchLeadHook spawns runId's lead with prompt. Wired to wshserver at startup; the default refuses,
// because wsh and the tests link this package without the server.
var LaunchLeadHook = func(ctx context.Context, channelId, runId, prompt string) error {
	return fmt.Errorf("no lead launcher in this process")
}

// launchLeadFn starts runId's first lead with wake as its first message. The spawn creates a tab and starts
// a process, so it runs off the waker lock and settles through leadLaunched. A var for tests.
var launchLeadFn = func(ctx context.Context, channelId, runId, wake string) {
	go func() {
		lctx := context.WithoutCancel(ctx)
		leadLaunched(lctx, channelId, runId, startLead(lctx, channelId, runId, wake))
	}()
}

// relaunchLeadFn brings back an autonomous run's dead lead. A var for tests, set in init: RelaunchLead reaches
// leadDiedLocked, which calls it, and a package-level initializer may not refer back to itself.
var relaunchLeadFn func(ctx context.Context, channelId, runId string) error

func init() {
	relaunchLeadFn = RelaunchLead
}

// SetLaunchLeadForTest replaces the lead launch for tests in other packages and returns the restore.
func SetLaunchLeadForTest(fn func(ctx context.Context, channelId, runId, wake string)) func() {
	old := launchLeadFn
	launchLeadFn = fn
	return func() { launchLeadFn = old }
}

// wakeLine is one judgment line held for a lead. dagID, taskID and runID name the task attempt it is about, by the
// worker's run: a line about an attempt the task has since moved off (a retry, skip, escalate or stop) is dropped
// before it is typed. Empty for a line about no attempt.
type wakeLine struct {
	text                 string
	dagID, taskID, runID string
}

func lineTexts(lines []wakeLine) []string {
	out := make([]string, len(lines))
	for i, l := range lines {
		out[i] = l.text
	}
	return out
}

func untaggedLines(texts []string) []wakeLine {
	out := make([]wakeLine, len(texts))
	for i, t := range texts {
		out[i] = wakeLine{text: t}
	}
	return out
}

type runWake struct {
	channelId string
	lines     []wakeLine
	// quiet is what the lead should read that needs no judgment (a task passed review); it rides on the next
	// wake, after its own lines, and never starts one
	quiet []string
	// caveats is what a passed review could not verify; it rides like quiet but reads ahead of the recaps.
	caveats []string
	blockId string
	tabId   string
	// sentAt is the UnixMilli of the unconfirmed wake, 0 when none is outstanding.
	sentAt int64
	// sent is the unconfirmed wake's text, kept for its retry.
	sent    string
	retried bool
	dead    bool
	told    map[string]bool
	// handoff is a handoff compaction not yet typed.
	handoff bool
	// launching is a first lead still starting; launchLines, launchQuiet and launchCaveats are what it was started
	// with, put back on the queue when the launch fails.
	launching     bool
	launchLines   []wakeLine
	launchQuiet   []string
	launchCaveats []string
	// launchedAt is the UnixMilli its first lead's spawn returned, 0 for a lead the run started with.
	launchedAt int64
	// missed is the judgment a dead lead left unread, kept so a relaunched lead can be told what it missed.
	missed []string
	// autoRelaunches counts the engine's own relaunches of an autonomous run's lead; autoRelaunching is one in flight.
	autoRelaunches  int
	autoRelaunching bool
	// held is why a wake is held for a lead not at its prompt, as last logged; "" once the lead can take one.
	held string
	// heldSince is the UnixMilli the wakes started waiting on a lead that is working (not asking), 0 when none is;
	// heldCPUMs is the lead's process-tree CPU time (ms) then. tickWakes judges the lead hung once LeadHungAfter has
	// passed with the tree idle.
	heldSince int64
	heldCPUMs int64
	// awaitingComplete is a lead sent the run-finished wake whose run has not completed since; wrapIdleSince is the
	// UnixMilli it was first seen at its prompt after that (0 when not), wrapNudged that checkWrapUpLocked reminded it,
	// wrapGaveUp that it handed the lead to the person after the reminder went unheeded too.
	awaitingComplete bool
	wrapIdleSince    int64
	wrapNudged       bool
	wrapGaveUp       bool
	// hangStopping is a hung lead's stop in flight. The hold pauses meanwhile, so the death the stop causes is
	// handed over as the hang, not as a lead that happened to exit.
	hangStopping bool
}

func (rw *runWake) clearHoldClock() {
	rw.heldSince, rw.heldCPUMs = 0, 0
}

// requeueSent takes back the unconfirmed wake: its text is held again, whole, for the next flush, and the handoff
// compaction is queued again as such.
func (rw *runWake) requeueSent() {
	if rw.sent == HandoffCompact {
		rw.handoff = true
	} else if rw.sent != "" {
		rw.lines = append([]wakeLine{{text: rw.sent}}, rw.lines...)
	}
	rw.sentAt, rw.sent, rw.retried = 0, "", false
}

// startHoldClock times a hold from now, with the lead's CPU as the baseline. No reading, no clock: the next flush
// tries again, and a lead whose process is gone takes the not-alive path instead.
func (rw *runWake) startHoldClock(blockId string) {
	if rw.heldSince != 0 {
		return
	}
	if s, ok := childTreeSample(blockId); ok {
		rw.heldSince, rw.heldCPUMs = wakeNow(), s.CPUMs
	}
}

type waker struct {
	lock sync.Mutex
	// runs is keyed by the dag's owning run id.
	runs map[string]*runWake
}

func newWaker() *waker {
	return &waker{runs: make(map[string]*runWake)}
}

var wakes = newWaker()

func (w *waker) runLocked(channelId, runId string) *runWake {
	rw := w.runs[runId]
	if rw == nil {
		rw = &runWake{channelId: channelId, told: make(map[string]bool)}
		w.runs[runId] = rw
	}
	return rw
}

// PostWake hands a judgment event to runId's lead: typed now if the lead can take it, held and joined
// with later events if it is busy.
func PostWake(ctx context.Context, channelId, runId, line string) {
	postWake(ctx, channelId, runId, wakeLine{text: line})
}

// PostTaskWake is PostWake for a line about one attempt of a task of g, the one its worker run runID works: held while
// the lead is busy, it is dropped if the task moves off that run before the lead can take it. Run fb1b4a93: a stall's
// "worker exited" wake reached the lead after its retry had started a new worker, and read as if the new one died.
func PostTaskWake(ctx context.Context, g *waveobj.TaskGroup, taskID, runID, line string) {
	l := wakeLine{text: line}
	if runID != "" {
		l.dagID, l.taskID, l.runID = g.OID, taskID, runID
	}
	postWake(ctx, g.ChannelId, g.RunID, l)
}

func postWake(ctx context.Context, channelId, runId string, line wakeLine) {
	// a done run's lead completed: nobody reads the wake, and a dead or absent lead would be relaunched for it
	if run, err := wstore.GetRun(ctx, channelId, runId); err == nil && run.Status == jarvis.RunStatus_Done {
		return
	}
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead {
		rw.missed = append(rw.missed, line.text)
		appendRunEvent(ctx, channelId, runId, waveobj.RunEventKindLeadWakeFailed, nil, map[string]any{"reason": leadDeadNote, "lines": []string{line.text}})
		return
	}
	rw.lines = append(rw.lines, line)
	wakes.flushLocked(ctx, runId, rw)
}

// wakeDagFn reads a dag for the waker's check of held task lines. A var for tests.
var wakeDagFn = wstore.GetDag

// dropMovedLines drops the held lines about a task attempt the task has since moved off: retried, skipped, escalated
// or stopped, by the lead, the human or the engine. The action was the answer, and the task's status says where it is
// now. A dag that cannot be read keeps its lines: a wake read twice beats one never read.
func dropMovedLines(ctx context.Context, runId string, lines []wakeLine) []wakeLine {
	var dags map[string]*waveobj.TaskGroup
	kept := lines[:0]
	for _, l := range lines {
		if l.runID == "" {
			kept = append(kept, l)
			continue
		}
		if dags == nil {
			dags = map[string]*waveobj.TaskGroup{}
		}
		g, read := dags[l.dagID]
		if !read {
			var err error
			if g, err = wakeDagFn(ctx, l.dagID); err != nil {
				log.Printf("wake: run %s keeps its held lines about dag %s, which it cannot read: %v", runId, l.dagID, err)
				g = nil
			}
			dags[l.dagID] = g
		}
		if g != nil {
			if task := taskByID(g, l.taskID); task == nil || task.RunID != l.runID {
				log.Printf("wake: run %s drops a held wake about task %s's worker run %s, which the task has moved off: %q", runId, l.taskID, l.runID, wakeFact(l.text))
				continue
			}
		}
		kept = append(kept, l)
	}
	return kept
}

// PostQuiet queues a line the lead should read but that needs no judgment: it rides on the next wake instead of
// costing the lead a turn of its own. A dead lead's are dropped; its replacement reads `dag status`.
func PostQuiet(ctx context.Context, channelId, runId, line string) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead {
		return
	}
	rw.quiet = append(rw.quiet, line)
}

// PostCaveat queues what a passed review could not verify. Like a quiet line it never starts a wake, and a dead
// lead's are dropped.
func PostCaveat(ctx context.Context, channelId, runId, line string) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead {
		return
	}
	rw.caveats = append(rw.caveats, line)
}

// composeWake orders a wake by what the lead must act on: its own lines, then the questions, then what passed
// unverified, and the recaps last, where a long run of them cannot push the action out of sight.
func composeWake(lines []string, questions string, caveats, quiet []string) string {
	out := append([]string{}, lines...)
	if questions != "" {
		out = append(out, questions)
	}
	if len(caveats) > 0 {
		out = append(append(out, "Unverified:"), caveats...)
	}
	if len(quiet) > 0 {
		out = append(append(out, "Since your last wake:"), quiet...)
	}
	return strings.Join(out, "\n")
}

// PokeWake re-checks runId's question queue after an ask was raised or came back. A lead given up on
// cannot own a new question, so it goes to the human (G8).
func PokeWake(ctx context.Context, channelId, runId string) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead {
		// a pause relaunches nothing; the resume ends it, and the lead's own status revives or replaces it from there
		if leadPaused(ctx, channelId, runId) {
			return
		}
		if wakes.autoRelaunchLocked(ctx, runId, rw) {
			return
		}
		for oref, p := range leadAsks(runId) {
			forwardAskToUser(ctx, oref, p, leadDeadNote)
		}
		return
	}
	wakes.flushLocked(ctx, runId, rw)
}

// reannounceAsk makes a question the lead was already told about news again, so the next flush wakes the lead for it.
func reannounceAsk(p agentask.PendingAsk) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	delete(wakes.runLocked(p.ChannelId, p.RunId).told, askTold(p))
}

// PostHandoff queues runId's handoff compaction, typed the next time the lead is at its prompt. It is
// delivered like a wake: the compaction's working report confirms it on both harnesses.
func PostHandoff(ctx context.Context, channelId, runId string) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead {
		return
	}
	rw.handoff = true
	wakes.flushLocked(ctx, runId, rw)
}

// NoteLeadStatus feeds agent status events to the adapter. working confirms the outstanding wake and
// revives a lead given up on; a lead back at its prompt gets what was held while it was busy.
func NoteLeadStatus(ctx context.Context, ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if ev == nil || utilfn.ReUnmarshal(&data, ev.Data) != nil || data.ORef == "" {
		return
	}
	oref, err := waveobj.ParseORef(data.ORef)
	if err != nil {
		return
	}
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	for runId, rw := range wakes.runs {
		if oref.OID != rw.blockId && oref.OID != rw.tabId {
			continue
		}
		if data.State == baseds.AgentState_Working {
			if rw.dead {
				wakes.reviveLocked(ctx, runId, rw)
			}
			rw.sentAt, rw.retried = 0, false
			continue
		}
		if atPrompt(data.State) {
			wakes.flushLocked(ctx, runId, rw)
		}
	}
}

// tickWakes retries an unconfirmed wake once and then gives up on the lead. It also flushes anything
// held, which covers an idle status that arrived before the adapter knew the lead's block.
func tickWakes(ctx context.Context) {
	now := wakeNow()
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	for runId, rw := range wakes.runs {
		if rw.sentAt == 0 {
			wakes.flushLocked(ctx, runId, rw)
			wakes.checkHungLocked(ctx, runId, rw, now)
			wakes.checkWrapUpLocked(ctx, runId, rw, now)
			continue
		}
		// the process the wake was typed to is the one the pause ended: it is to be sent again to the reopened lead, not
		// retried as a bare Enter and then counted as a lead that did not answer
		if leadPaused(ctx, rw.channelId, runId) {
			rw.requeueSent()
			continue
		}
		if now-rw.sentAt < WakeConfirmTimeout.Milliseconds() {
			continue
		}
		if rw.retried {
			if rw.sent == HandoffCompact {
				// the compaction is housekeeping: a lead that never ran it still takes its wakes
				log.Printf("wake: run %s's lead never ran its handoff compaction; dropped", runId)
				rw.sentAt, rw.retried = 0, false
				wakes.flushLocked(ctx, runId, rw)
				continue
			}
			wakes.leadDiedLocked(ctx, runId, rw, wakeUnconfirmedNote)
			continue
		}
		rw.retried, rw.sentAt = true, now
		typeWakeFn(rw.blockId, retryText(rw.blockId, rw.sent))
	}
}

// retryText is what an unconfirmed wake's retry types. Typed text is still in the lead's input, so only
// Enter is repeated. A wake the lead's mod was handed left nothing there and may never have run, so it is
// typed whole: a wake read twice beats one never read.
func retryText(blockId, sent string) string {
	if agentctl.Has(blockId) {
		return sent
	}
	return ""
}

// atPrompt reports a lead that can take typed input. A Claude lead left at its prompt reports waiting
// through the idle Notification hook, and run workers skip permission prompts. asking is the lead's own
// question to the human, which typed text would answer; the status alone cannot be trusted to still say
// so, which is why flushLocked also checks leadAsking.
func atPrompt(state string) bool {
	return state == baseds.AgentState_Idle || state == baseds.AgentState_Waiting
}

// leadAsking reports the lead's own question still open in its terminal. Claude Code fires a Notification
// a few seconds into the dialog, and agent-hook reports it as waiting over asking; a wake typed then has
// its Enter pick the dialog's preselected option. The registry entry lasts until the ask is cleared or the
// lead resumes work, whatever order the hook statuses arrive in. An answer claimed for the question is still
// asking: it is typed key by key into the open picker, which stays open until the lead clears the ask.
func leadAsking(blockId string) bool {
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	_, asking := agentask.GlobalRegistry.Get(oref)
	return asking || agentask.GlobalRegistry.AnswerInFlight(oref)
}

// leadPaused reports a run under a pause: its own, a parent's, or its dag's (runUnderPause). A pause ends the lead's
// process on purpose (jarvis.SuspendRunWorker) and the resume reopens it in the same session, so a lead that is not
// running then is not dead, and wakes wait for it. An unreadable run reads as not paused, as runUnderPause reads a dag.
func leadPaused(ctx context.Context, channelId, runId string) bool {
	run, err := wstore.GetRun(ctx, channelId, runId)
	return err == nil && run != nil && runUnderPause(ctx, run)
}

func (w *waker) flushLocked(ctx context.Context, runId string, rw *runWake) {
	if rw.sentAt != 0 || rw.dead || rw.launching || rw.hangStopping {
		return
	}
	rw.lines = dropMovedLines(ctx, runId, rw.lines)
	asks := leadAsks(runId)
	untold := false
	for _, p := range asks {
		if !rw.told[askTold(p)] {
			untold = true
		}
	}
	if len(rw.lines) == 0 && !untold && !rw.handoff {
		rw.clearHoldClock()
		return
	}
	// held, not judged: the lead the pause stopped is reopened by the resume, and a replacement started now would take
	// the run's lead tab from it (run 1cad2fd0: the reopened lead had no run context)
	if leadPaused(ctx, rw.channelId, runId) {
		rw.clearHoldClock()
		return
	}
	st := leadStateFn(ctx, rw.channelId, runId)
	rw.blockId, rw.tabId = st.BlockId, st.TabId
	if st.NoLead {
		rw.clearHoldClock()
		w.launchLocked(ctx, runId, rw, asks, untold)
		return
	}
	if !st.Alive {
		rw.clearHoldClock()
		// the spawn returns before the process runs, so a just-launched lead gets a wake-confirm timeout
		// to start; the next tick looks again
		if st.Starting && wakeNow()-rw.launchedAt < WakeConfirmTimeout.Milliseconds() {
			return
		}
		w.leadDiedLocked(ctx, runId, rw, leadNotRunningNote)
		return
	}
	// a lead started with a first message reads idle from SessionStart before that message runs: a wake typed then
	// waits in its input behind the whole first turn, and is read after what that turn did. Run fb1b4a93's lead,
	// resumed after a restart, retried a stalled task in its first turn and then read the stall's wake, typed 38 s
	// before the retry, as if the new worker had died
	if rw.firstTurnPending(runId, st) {
		rw.clearHoldClock()
		return
	}
	asking := leadAsking(st.BlockId)
	if !atPrompt(st.State) || asking {
		rw.logHeld(runId, st, asking)
		if asking {
			// a lead waiting on a person's answer is never counted as hung
			rw.clearHoldClock()
		} else {
			rw.startHoldClock(st.BlockId)
		}
		return
	}
	rw.held = ""
	rw.clearHoldClock()
	if rw.handoff {
		// alone and first: a wake joined to it would be summarized away before the lead read it, so held
		// lines wait for the idle report that ends the compaction
		sendWakeFn(st.BlockId, HandoffCompact)
		rw.handoff, rw.sentAt, rw.sent, rw.retried = false, wakeNow(), HandoffCompact, false
		appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadWoken, nil, map[string]any{"text": HandoffCompact})
		return
	}
	questions := ""
	if untold {
		questions = questionsLine(asks)
	}
	text := composeWake(lineTexts(rw.lines), questions, rw.caveats, rw.quiet)
	sendWakeFn(st.BlockId, text)
	rw.lines, rw.quiet, rw.caveats, rw.sentAt, rw.sent, rw.retried = nil, nil, nil, wakeNow(), text, false
	rw.noteWrapUpSent(text)
	for _, p := range asks {
		rw.told[askTold(p)] = true
	}
	appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadWoken, nil, map[string]any{"text": text})
}

// firstTurnPending reports a lead whose first message has not begun: started with one (launchedAt) less than
// LeadFirstTurnWait ago, and idle from SessionStart, which a new or resumed Claude Code session reports before that
// message's UserPromptSubmit. Its wakes wait for the turn to end; the flush then drops the lines that turn made stale.
func (rw *runWake) firstTurnPending(runId string, st leadState) bool {
	if rw.launchedAt == 0 || st.Hook != sessionStartHook || !atPrompt(st.State) || wakeNow()-rw.launchedAt >= LeadFirstTurnWait.Milliseconds() {
		return false
	}
	const why = "its first message has not begun (idle from SessionStart since it was started)"
	if rw.held != why {
		rw.held = why
		log.Printf("wake: run %s holds its lead's wake: %s", runId, why)
	}
	return true
}

// checkHungLocked judges a lead whose wakes have waited LeadHungAfter behind its working state. Its process tree is
// read again: CPU used over the window (or a total that fell, a child that exited) means a long command, so the
// clock restarts and the lead is judged one window later; no CPU means it is stuck in one call. A hung lead is
// stopped and handed over as dead, since RelaunchLead only revives a live one, which would hold again. The stop
// waits on the process, so it and the hand-over run off the waker lock (hungLeadStopped retakes it).
func (w *waker) checkHungLocked(ctx context.Context, runId string, rw *runWake, now int64) {
	if rw.heldSince == 0 || rw.dead || rw.hangStopping || now-rw.heldSince < LeadHungAfter.Milliseconds() {
		return
	}
	s, ok := childTreeSample(rw.blockId)
	if !ok {
		rw.clearHoldClock()
		return
	}
	window := now - rw.heldSince
	if delta := s.CPUMs - rw.heldCPUMs; delta < 0 || (delta > 0 && float64(delta) >= IdleCPUShare*float64(window)) {
		rw.heldSince, rw.heldCPUMs = now, s.CPUMs
		return
	}
	// the flush that ran just before this cleared the clock for a question; look once more before killing anything
	if leadAsking(rw.blockId) {
		rw.clearHoldClock()
		return
	}
	channelId, blockId := rw.channelId, rw.blockId
	rw.hangStopping = true
	log.Printf("wake: run %s's lead held its wakes %d min with an idle process tree; stopping block %s and handing the run over", runId, window/60_000, blockId)
	goStage("lead hung "+runId, func() {
		lctx := context.WithoutCancel(ctx)
		if !stopLeadBounded(blockId) {
			log.Printf("wake: stopping run %s's hung lead (block %s) took over %v", runId, blockId, leadStopWait)
		}
		w.hungLeadStopped(lctx, channelId, runId)
	})
}

// stopLeadsInFlight holds, per block, the done channel of a lead stop still under way.
var (
	stopLeadsMu       sync.Mutex
	stopLeadsInFlight = map[string]chan struct{}{}
)

// stopLeadBounded stops the lead's process and reports whether the stop returned within leadStopWait. One that
// does not keeps its goroutine until it does, and a later stop of the same block waits on that one instead of
// starting another: a lead whose stop never returns is judged hung again every LeadHungAfter, and each new stop
// stranded one more goroutine.
func stopLeadBounded(blockId string) bool {
	stopLeadsMu.Lock()
	done, underWay := stopLeadsInFlight[blockId]
	if !underWay {
		done = make(chan struct{})
		stopLeadsInFlight[blockId] = done
		go func() {
			defer func() {
				stopLeadsMu.Lock()
				delete(stopLeadsInFlight, blockId)
				stopLeadsMu.Unlock()
				close(done)
			}()
			stopLeadFn(blockId)
		}()
	}
	stopLeadsMu.Unlock()
	select {
	case <-done:
		return true
	case <-time.After(leadStopWait):
		return false
	}
}

// hungLeadStopped settles a hung lead's stop. A lead whose process is gone is handed over like any dead lead: an
// autonomous run's is replaced, and otherwise its questions go to the person. One still running is not replaced
// beside its process, so its questions go to the person, and the next flush restarts the clock.
func (w *waker) hungLeadStopped(ctx context.Context, channelId, runId string) {
	w.lock.Lock()
	defer w.lock.Unlock()
	rw := w.runLocked(channelId, runId)
	rw.hangStopping = false
	rw.clearHoldClock()
	if rw.dead {
		return
	}
	if leadStateFn(ctx, channelId, runId).Alive {
		log.Printf("wake: run %s's hung lead still runs after the stop; its questions go to the person", runId)
		for oref, p := range leadAsks(runId) {
			forwardAskToUser(ctx, oref, p, leadUnstoppedNote)
		}
		return
	}
	// a pause that landed during the stop ended the process on purpose: the resume reopens the lead, so its wakes stay
	// held (the hold clock is already cleared) and nothing is handed over, as flushLocked reads a paused run
	if leadPaused(ctx, channelId, runId) {
		return
	}
	w.leadDiedLocked(ctx, runId, rw, leadHungNote)
}

// logHeld says once what holds runId's wakes, again only when that changes: the state is in-memory only,
// so this line is all waveapp.log keeps of why a wake waited.
func (rw *runWake) logHeld(runId string, st leadState, asking bool) {
	hook := st.Hook
	if hook == "" {
		hook = "no hook"
	}
	why := fmt.Sprintf("state %q from %s, asking %v", st.State, hook, asking)
	if why == rw.held {
		return
	}
	rw.held = why
	log.Printf("wake: run %s holds its lead's wake: %s", runId, why)
}

// reviveLocked takes back a lead given up on: what it missed is its next wake, and the row tells the
// cockpit it is no longer down. Questions already moved to the human stay with the human.
func (w *waker) reviveLocked(ctx context.Context, runId string, rw *runWake) {
	rw.lines = append(untaggedLines(rw.missed), rw.lines...)
	rw.missed, rw.sentAt, rw.retried, rw.dead = nil, 0, false, false
	rw.clearHoldClock()
	appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadRevived, nil, map[string]any{})
}

// reviveLive takes back runId's lead if it was given up on, wakes it with what it missed, and reports
// whether it did.
func (w *waker) reviveLive(ctx context.Context, channelId, runId string) bool {
	w.lock.Lock()
	defer w.lock.Unlock()
	rw := w.runLocked(channelId, runId)
	if !rw.dead {
		return false
	}
	w.reviveLocked(ctx, runId, rw)
	w.flushLocked(ctx, runId, rw)
	return true
}

// launchLocked starts the first lead of a run submitted with no lead, with the pending events as its first
// message (spec §1, G5). A clean finish is not a judgment: the engine closes a run nobody has to judge
// (MaybeCompleteLeadFreeRun), so run finished alone starts nothing.
func (w *waker) launchLocked(ctx context.Context, runId string, rw *runWake, asks map[string]agentask.PendingAsk, untold bool) {
	if !untold && nothingToLaunchFor(lineTexts(rw.lines)) {
		rw.lines, rw.quiet, rw.caveats, rw.handoff = nil, nil, nil, false
		return
	}
	questions := ""
	if untold {
		questions = questionsLine(asks)
	}
	text := composeWake(lineTexts(rw.lines), questions, rw.caveats, rw.quiet)
	rw.launchQuiet, rw.launchCaveats, rw.quiet, rw.caveats = rw.quiet, rw.caveats, nil, nil
	rw.launching, rw.launchLines, rw.lines = true, rw.lines, nil
	for _, p := range asks {
		rw.told[askTold(p)] = true
	}
	appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadLaunched, nil, map[string]any{"text": text})
	launchLeadFn(ctx, rw.channelId, runId, text)
}

// nothingToLaunchFor reports held lines that say nothing but that the run finished, whatever outcome follows on
// the finished line's later lines, or that the human reran the final stage. A failed final stage is its own wake,
// so it still launches a lead.
func nothingToLaunchFor(lines []string) bool {
	for _, l := range lines {
		if first, _, _ := strings.Cut(l, "\n"); first != runFinishedWake && !strings.HasPrefix(first, finalRerunWakeHead) {
			return false
		}
	}
	return true
}

// leadLaunched settles a launch. A started lead took its first wake as its launch prompt, and events held
// meanwhile are typed once it reports it is at its prompt. A lead that could not be started hands its
// judgment to the human (G8), unless the run is paused: the resume brings the lead back, so the launch's lines go
// back on the queue, its questions are announced again with them, and the next flush after the resume launches again.
func leadLaunched(ctx context.Context, channelId, runId string, err error) {
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	rw.launching = false
	if err != nil {
		rw.lines = append(rw.launchLines, rw.lines...)
		rw.quiet = append(rw.launchQuiet, rw.quiet...)
		rw.caveats = append(rw.launchCaveats, rw.caveats...)
		if leadPaused(ctx, channelId, runId) {
			for _, p := range leadAsks(runId) {
				delete(rw.told, askTold(p))
			}
			rw.clearHoldClock()
		} else {
			wakes.leadDiedLocked(ctx, runId, rw, leadLaunchFailedNote+": "+err.Error())
		}
	} else {
		rw.launchedAt = wakeNow()
	}
	rw.launchLines, rw.launchQuiet, rw.launchCaveats = nil, nil, nil
}

// startLead builds a plan-input lead's launch prompt from its run and dag and hands it to the spawner.
func startLead(ctx context.Context, channelId, runId, wake string) error {
	run, err := wstore.GetRun(ctx, channelId, runId)
	if err != nil {
		return fmt.Errorf("loading run: %w", err)
	}
	g, err := wstore.GetDag(ctx, run.DagORef)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	// the lead reads its own live copy in the landing tree, not a snapshot in some lane
	land := jarvis.LandPath(run)
	return LaunchLeadHook(ctx, channelId, runId, jarvis.PlanLeadPrompt(run.Principles, runId, DocPath(g, land, g.SpecPath), DocPath(g, land, g.PlanPath), g.EffortOID, g.Autonomous, wake))
}

// RelaunchLead brings back a lead that died after its plan was submitted. The replacement is told the
// dag is mid-flight and given what the dead lead missed, not the run's first prompt: a lead that thinks it
// is starting over re-dispatches work. A lead whose process still runs is not replaced: one given up on
// is taken back and woken with what it missed, and any other is refused. A failed spawn leaves the lead
// marked dead, so its judgment keeps going to the human.
func RelaunchLead(ctx context.Context, channelId, runId string) error {
	run, err := wstore.GetRun(ctx, channelId, runId)
	if err != nil {
		return fmt.Errorf("loading run: %w", err)
	}
	if run.DagORef == "" || jarvis.RunningPhaseIndex(*run) < 0 {
		return fmt.Errorf("run %s has no running plan to hand to a lead", runId)
	}
	if leadStateFn(ctx, channelId, runId).Alive {
		if wakes.reviveLive(ctx, channelId, runId) {
			return nil
		}
		return fmt.Errorf("run %s's lead is still running", runId)
	}
	g, err := wstore.GetDag(ctx, run.DagORef)
	if err != nil {
		return fmt.Errorf("loading dag: %w", err)
	}
	return replaceLead(ctx, channelId, runId, func(missed []string) string { return replacementLeadWake(g, missed) })
}

// relaunchLeadFresh launches runId's lead again for a lead whose session has no transcript: it never read its launch
// text, so it gets that text again (the newest lead-launched row's), not a replacement's, and the events it missed
// since ride after it. A run with no such row gets the replacement's text.
func relaunchLeadFresh(ctx context.Context, channelId, runId string) error {
	rows, err := wstore.QueryRunEventsByKind(ctx, channelId, runId, []string{waveobj.RunEventKindLeadLaunched}, 1)
	if err != nil {
		return fmt.Errorf("reading the lead's last launch: %w", err)
	}
	last := ""
	if len(rows) > 0 {
		var d struct {
			Text string `json:"text"`
		}
		if err := json.Unmarshal(rows[0].Detail, &d); err != nil {
			return fmt.Errorf("reading the lead's last launch: %w", err)
		}
		last = d.Text
	}
	if last == "" {
		return RelaunchLead(ctx, channelId, runId)
	}
	return replaceLead(ctx, channelId, runId, func(missed []string) string { return withMissedEvents(last, missed) })
}

// replaceLead starts a new lead for runId with the wake wakeFor builds from what the old one missed. A failed spawn
// leaves the lead marked dead, so its judgment keeps going to the human.
func replaceLead(ctx context.Context, channelId, runId string, wakeFor func(missed []string) string) error {
	missed, err := wakes.beginRelaunch(channelId, runId)
	if err != nil {
		return err
	}
	wake := wakeFor(missed)
	// a phase that still names the dead lead's tab is skipped by EnsureWorkers, which is what spawns the new one
	err = clearLeadTab(ctx, channelId, runId)
	if err == nil {
		err = startLead(ctx, channelId, runId, wake)
	}
	wakes.endRelaunch(ctx, channelId, runId, wake, err)
	return err
}

// LeadExited hands a dag run's lead whose process exited to the waker, which otherwise only notices a dead lead when
// it has a wake to deliver: a dag waiting on the lead (a resubmit after a failed plan review, the report after Final)
// posts none, so run ca080f5c sat 3h50m with no lead and nothing to press. The lead-wake-failed row it writes is what
// offers Relaunch lead; an autonomous run relaunches its lead at once. A dag already done or cancelled, and a lead the
// waker is already replacing, stopping or has given up on, change nothing.
func LeadExited(ctx context.Context, channelId, runId string) {
	run, err := wstore.GetRun(ctx, channelId, runId)
	if err != nil || run.Mode != jarvis.RunMode_Orchestrator || run.DagORef == "" || runUnderPause(ctx, run) {
		return
	}
	g, err := wstore.GetDag(ctx, run.DagORef)
	if err != nil || g.RunID != runId || g.Status == DagStatus_Done || g.Status == DagStatus_Cancelled {
		return
	}
	wakes.lock.Lock()
	defer wakes.lock.Unlock()
	rw := wakes.runLocked(channelId, runId)
	if rw.dead || rw.launching || rw.hangStopping || rw.autoRelaunching {
		return
	}
	wakes.leadDiedLocked(ctx, runId, rw, leadNotRunningNote)
}

func (w *waker) beginRelaunch(channelId, runId string) ([]string, error) {
	w.lock.Lock()
	defer w.lock.Unlock()
	rw := w.runLocked(channelId, runId)
	if rw.launching {
		return nil, fmt.Errorf("run %s's lead is already being started", runId)
	}
	rw.launching = true
	return append([]string{}, rw.missed...), nil
}

func (w *waker) endRelaunch(ctx context.Context, channelId, runId, wake string, err error) {
	w.lock.Lock()
	defer w.lock.Unlock()
	rw := w.runLocked(channelId, runId)
	rw.launching = false
	if err != nil {
		return
	}
	rw.dead, rw.missed, rw.sentAt, rw.retried, rw.launchedAt = false, nil, 0, false, wakeNow()
	rw.clearHoldClock()
	appendRunEvent(ctx, channelId, runId, waveobj.RunEventKindLeadLaunched, nil, map[string]any{"text": wake})
}

// leadRestarted gives a lead the engine just restarted a wake-confirm timeout to come up, as a launched one
// gets: the restart returns before the process runs.
func (w *waker) leadRestarted(channelId, runId string) {
	w.lock.Lock()
	defer w.lock.Unlock()
	w.runLocked(channelId, runId).launchedAt = wakeNow()
}

// replacementLeadWake is a replacement lead's first message: what the dag waits on it for (leadAwaitedWake), or that it
// is running and must not be resubmitted, then what the dead lead missed.
func replacementLeadWake(g *waveobj.TaskGroup, missed []string) string {
	const head = "You are a replacement lead: the lead before you exited while the run was still going. "
	awaited := leadAwaitedWake(g)
	if awaited == "" {
		awaited = "The dag is already running, so do not resubmit the plan or redispatch tasks. Start with `wsh jarvis dag status`."
	}
	return withMissedEvents(head+awaited, missed)
}

// leadAwaitedWake is what a dag that waits on its lead needs a replacement to do, "" when it waits on nothing. A plan
// review that did not pass waits on a resubmit, which "do not resubmit the plan" would forbid; a failed final stage
// waits on a fix plan or the report, worded as its own wake is.
func leadAwaitedWake(g *waveobj.TaskGroup) string {
	if g == nil || g.Status == DagStatus_Done || g.Status == DagStatus_Cancelled {
		return ""
	}
	if pr := g.PlanReview; pr != nil && pr.State == PlanReviewState_Failed {
		read := fmt.Sprintf("The plan review did not pass in round %d: read `wsh jarvis dag status` and `%s`", pr.Round, planReviewFindingsCmd)
		// a light round that found something is answered by a resubmit that dispatches, not by another review
		if PlanReviewRoundLight(pr) && planReviewerFailed(pr.Reviewers) {
			return fmt.Sprintf("The light plan review did not pass: read `wsh jarvis dag status` and `%s`, revise the plan file to answer each finding, and run `wsh jarvis dag submit` again: %s.", planReviewFindingsCmd, lightResubmitRule())
		}
		switch last := PlanReviewLastRound(pr); {
		case last && g.Autonomous:
			return fmt.Sprintf("%s. It was the last round. %s.", read, autonomousPastPlanReview)
		case last:
			return fmt.Sprintf("%s. It was the last round: put it to the human %s.", read, proceedPastPlanReview)
		}
		return read + ", revise the plan if it found something, and run `wsh jarvis dag submit` again."
	}
	if f := g.Final; f != nil && f.State == FinalState_Failed {
		if f.Killed {
			return finalKilledWake(f.Round, g.RunID, f.Detail, g.Autonomous)
		}
		return finalFailedWake(f.Round, g.RunID, f.Detail, f.Round >= MaxFinalRounds, g.Autonomous)
	}
	return ""
}

// withMissedEvents appends the events that arrived while no lead was running to a lead's launch text.
func withMissedEvents(text string, missed []string) string {
	if len(missed) == 0 {
		return text
	}
	return text + "\nEvents that arrived while no lead was running:\n" + strings.Join(missed, "\n")
}

// clearLeadTab drops the run's stale lead tab oref, leaving the tab itself for the human to read.
func clearLeadTab(ctx context.Context, channelId, runId string) error {
	return wstore.UpdateRun(ctx, channelId, runId, func(r *waveobj.Run) error {
		for i := range r.Phases {
			kept := r.Phases[i].WorkerOrefs[:0]
			for _, oref := range r.Phases[i].WorkerOrefs {
				if !strings.HasPrefix(oref, "tab:") {
					kept = append(kept, oref)
				}
			}
			r.Phases[i].WorkerOrefs = kept
		}
		return nil
	})
}

// leadDiedLocked hands the lead's judgment to the human (G8): held events go on the lead-wake-failed
// row, and every question the lead owns moves to the user.
func (w *waker) leadDiedLocked(ctx context.Context, runId string, rw *runWake, reason string) {
	lines := lineTexts(rw.lines)
	rw.missed = append(rw.missed, lines...)
	rw.lines, rw.sentAt, rw.retried, rw.dead, rw.handoff = nil, 0, false, true, false
	// the hold ends with the lead: a replacement must not be stopped for the old one's clock
	rw.clearHoldClock()
	appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadWakeFailed, nil, map[string]any{"reason": reason, "lines": lines})
	if w.autoRelaunchLocked(ctx, runId, rw) {
		return
	}
	for oref, p := range leadAsks(runId) {
		forwardAskToUser(ctx, oref, p, reason)
	}
}

// autoRelaunchLocked brings back an autonomous run's dead lead on the engine's own call, since nobody is at the
// cockpit to relaunch it, and reports whether the lead keeps its questions meanwhile. A lead that dies before its
// plan is submitted, or past MaxAutoRelaunches, is the human's as before. The relaunch takes the waker lock, so it
// runs on its own goroutine.
func (w *waker) autoRelaunchLocked(ctx context.Context, runId string, rw *runWake) bool {
	if rw.autoRelaunching {
		return true
	}
	if rw.autoRelaunches >= MaxAutoRelaunches || !runAutonomousWithDag(ctx, rw.channelId, runId) {
		return false
	}
	rw.autoRelaunches++
	rw.autoRelaunching = true
	channelId := rw.channelId
	goStage("lead relaunch "+runId, func() {
		lctx := context.WithoutCancel(ctx)
		w.autoRelaunched(lctx, channelId, runId, relaunchLeadFn(lctx, channelId, runId))
	})
	return true
}

// autoRelaunched settles an automatic relaunch. One that failed hands the lead's questions to the human (G8).
func (w *waker) autoRelaunched(ctx context.Context, channelId, runId string, err error) {
	w.lock.Lock()
	defer w.lock.Unlock()
	w.runLocked(channelId, runId).autoRelaunching = false
	if err == nil {
		return
	}
	log.Printf("run %s: automatic lead relaunch failed: %v", runId, err)
	for oref, p := range leadAsks(runId) {
		forwardAskToUser(ctx, oref, p, leadLaunchFailedNote+": "+err.Error())
	}
}

// runAutonomousWithDag reports a run whose plan is submitted and whose Approvals are autonomous.
func runAutonomousWithDag(ctx context.Context, channelId, runId string) bool {
	run, err := wstore.GetRun(ctx, channelId, runId)
	if err != nil || run.DagORef == "" {
		return false
	}
	g, err := wstore.GetDag(ctx, run.DagORef)
	return err == nil && jarvis.EffectiveAutonomous(run, g)
}

// leadAsks is runId's lead-owned questions, keyed by the oref each child waits on.
func leadAsks(runId string) map[string]agentask.PendingAsk {
	out := make(map[string]agentask.PendingAsk)
	for oref, p := range agentask.GlobalRegistry.List() {
		if p.RunId == runId && p.Owner == agentask.AskOwner_Lead {
			out[oref] = p
		}
	}
	return out
}

// askTold keys an announcement by miss count too, so an ask back from a failed delivery is news again.
func askTold(p agentask.PendingAsk) string {
	return fmt.Sprintf("%s/%d", p.AskId, p.Misses)
}

func questionsLine(asks map[string]agentask.PendingAsk) string {
	n := 0
	for _, p := range asks {
		n += len(p.Questions)
	}
	noun := "questions"
	if n == 1 {
		noun = "question"
	}
	return fmt.Sprintf("wake: %d %s waiting. wsh jarvis dag asks", n, noun)
}

// forwardAskToUser moves a dag child's question to the human with why, and reports whether it moved.
// An ask answered or replaced in the meantime moves nothing. The identity is written too, because
// `dag forward` can move an ask that never went through the raise (one restored after a restart), and
// an answer that never lands needs its run to come back to.
func forwardAskToUser(ctx context.Context, oref string, p agentask.PendingAsk, note string) bool {
	return moveAskToUser(ctx, oref, p, note, "")
}

// moveAskToUser is forwardAskToUser with who moved it on the row: ForwardedByHuman for a take-over, empty
// when the lead or the engine handed it on, which the note already says.
func moveAskToUser(ctx context.Context, oref string, p agentask.PendingAsk, note, by string) bool {
	moved := agentask.GlobalRegistry.Update(oref, p.AskId, func(cur *agentask.PendingAsk) {
		cur.Owner, cur.Note = agentask.AskOwner_User, note
		cur.ChannelId, cur.RunId, cur.TaskId, cur.DagOID = p.ChannelId, p.RunId, p.TaskId, p.DagOID
	})
	if !moved {
		return false
	}
	publishChildAsk(p)
	detail := map[string]any{
		"taskid": p.TaskId,
		"askid":  p.AskId,
		"note":   truncateText(note, MaxAskSummaryLen),
	}
	if by != "" {
		detail["by"] = by
	}
	appendRunEvent(ctx, p.ChannelId, p.RunId, waveobj.RunEventKindTaskForwarded, nil, detail)
	return true
}

// publishChildAsk tells the run's cockpit that its question queue changed; the card re-reads `dag asks`.
func publishChildAsk(p agentask.PendingAsk) {
	detail, _ := json.Marshal(map[string]string{"taskid": p.TaskId, "askid": p.AskId})
	publishDagEvent(DagEventChildAsk, &waveobj.TaskGroup{OID: p.DagOID, RunID: p.RunId}, string(detail))
}

func readLeadState(ctx context.Context, channelId, runId string) leadState {
	run, err := wstore.GetRun(ctx, channelId, runId)
	if err != nil || run == nil {
		return leadState{}
	}
	tabId := runTabID(run)
	if tabId == "" {
		// a run submitted with a plan and no lead has never had one: its first judgment event starts it
		return leadState{NoLead: run.DagORef != ""}
	}
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if err != nil || tab == nil || len(tab.BlockIds) == 0 {
		return leadState{TabId: tabId}
	}
	st := leadState{BlockId: tab.BlockIds[0], TabId: tabId}
	rs := blockcontroller.GetBlockControllerRuntimeStatus(st.BlockId)
	st.Starting = rs == nil || rs.ShellProcStatus == blockcontroller.Status_Init
	st.Alive = blockRunning(st.BlockId)
	latest := LatestAgentStatus(st.BlockId, tabId)
	st.State, st.Hook = latest.State, latest.Hook
	return st
}

// latestAgentState is the newest state reported for the lead. Hooks report on the block, but a reporter
// may use the tab, so both scopes are read and the later report wins.
func latestAgentState(blockId, tabId string) string {
	return LatestAgentStatus(blockId, tabId).State
}

// LatestAgentStatus is the newest status reported for a block or its tab, zero when there is none.
func LatestAgentStatus(blockId, tabId string) baseds.AgentStatusData {
	var best baseds.AgentStatusData
	scopes := []string{waveobj.MakeORef(waveobj.OType_Block, blockId).String(), waveobj.MakeORef(waveobj.OType_Tab, tabId).String()}
	for _, scope := range scopes {
		// an empty id's oref is "", the scope the broker keeps every event under
		if scope == "" {
			continue
		}
		for _, ev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var d baseds.AgentStatusData
			if utilfn.ReUnmarshal(&d, ev.Data) == nil && d.State != "" && d.Ts >= best.Ts {
				best = d
			}
		}
	}
	return best
}

// SendToSession delivers text to an agent session the way a wake is: over its mod's stream when it holds
// one, typed and submitted otherwise.
func SendToSession(blockId, text string) {
	sendWakeFn(blockId, text)
}

// TypeToSession types text into an agent's terminal and submits it, whatever stream its mod holds.
func TypeToSession(blockId, text string) {
	typeWake(blockId, text)
}

// sendWake delivers a wake: a session whose mod holds a control stream is not typed into at all.
func sendWake(blockId, text string) {
	if overStream(blockId, text, latestAgentState(blockId, "")) {
		return
	}
	typeWake(blockId, text)
}

// typeWake pastes the wake and then presses Enter. Bracketed paste keeps a multi-line wake one message
// instead of relying on how each harness's editor treats a typed newline; the pause mirrors agentask's
// keystroke pacing, since one combined write races the editor. It runs async so the waker lock is
// never held across the pause.
func typeWake(blockId, text string) {
	go func() {
		if text != "" {
			if err := sendBlockInput(blockId, "\x1b[200~"+text+"\x1b[201~"); err != nil {
				log.Printf("wake: typing into block %s: %v", blockId, err)
				return
			}
			time.Sleep(agentask.KeystrokeDelay)
		}
		if err := sendBlockInput(blockId, "\r"); err != nil {
			log.Printf("wake: submitting in block %s: %v", blockId, err)
		}
	}()
}

// overStream hands text to a session whose mod takes it itself, leaving the composer and whatever the
// human is typing in it alone, and reports whether nothing is left to type. A session at its prompt runs
// it as a prompt of its own. One at work has it joined to the running turn, which is what a tell to a
// busy worker is for; a mod older than MidTurn runs it as a prompt once that turn ends.
func overStream(blockId, text, state string) bool {
	if !agentctl.Has(blockId) {
		return false
	}
	if text == "" {
		// the retry's Enter alone: a prompt sent over the stream left nothing in the composer to submit
		return true
	}
	msg := streamMsg(text)
	msg.MidTurn = !atPrompt(state)
	return agentctl.Send(blockId, msg)
}

// streamMsg is text as a session's mod is asked for it: the handoff is a compaction of the session's own,
// which echoes no command into its transcript, and anything else a prompt. The handoff keeps its typed
// text too: the mods are installed per machine, and one older than this message reads only that.
func streamMsg(text string) agentctl.Msg {
	if text == HandoffCompact {
		return agentctl.Msg{Text: text, Compact: handoffInstructions}
	}
	return agentctl.Msg{Text: text}
}

func sendBlockInput(blockId, s string) error {
	return blockcontroller.SendInput(blockId, &blockcontroller.BlockInputUnion{InputData: []byte(s)})
}
