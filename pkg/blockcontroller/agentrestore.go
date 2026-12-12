// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/sysmsg"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Bringing hand-launched agents back after the server restarts. An update or a crash kills wavesrv outright, and
// nothing else restarts an agent: its terminal starts when its pane first fits, the pane mounts only for an agent on
// the roster, and the roster lists only agents with a status, which only a running agent reports. So no agent left
// running ever came back on its own.
//
// An agent block carries agent:live while this server runs its process: set when the process starts, cleared when
// it exits on its own. The next boot relaunches each block still marked, through the session key resume-on-reopen
// baked into its cmd:args (frontend agentresumestore.ts), so the agent reattaches to its session rather than
// replaying its task. Tabs left by older restarts carry no mark and stay as they are.
//
// A restart also cuts off the turn an agent was in. agent:inturn records, as its status changes, that a tracked agent
// is mid-turn; the boot relaunches such an agent with restoreNudge as its first turn, so it carries on with its work
// instead of waiting at its prompt for someone to type "continue".
//
// A Claude agent can also end its turn waiting on a background command it started (a dev app coming up, a build): the
// command's end would wake it. The restart kills that command with the agent, and the resumed session only records it
// stopped, which starts no turn, so the agent sat idle on a wake that never came. The boot reads such an agent's
// transcript and nudges it too, naming the commands that stopped.
//
// A run's agent is marked too. While its run is going the run brings it back (orchestrate.MarkInterruptedRuns); once
// the run is done or cancelled nothing did, yet a quick run's agent stays open for the person to go on talking to: on
// 2026-12-11 one that was answering a question vanished from the tree at an update. The boot now restores such an agent
// like a hand-launched one (runOwnsBlock).
//
// An agent the boot finds marked but cannot bring back (no session in its args, a start that fails) is put to sleep
// on its session instead, so its row stays for a Wake: an agent whose process is dead and that is not asleep is on no
// list the cockpit shows.

// MetaKey_AgentLive holds a token unique to the process start that set it, so the exit of a replaced process
// cannot clear the mark its successor set.
const MetaKey_AgentLive = "agent:live"

// MetaKey_AgentInTurn is true while a tracked agent is mid-turn: working, waiting on a permission, or asking.
const MetaKey_AgentInTurn = "agent:inturn"

// MetaKey_AgentRestoring holds when the boot began bringing a block's agent back (UnixMilli), until the agent reports
// its first status, its process exits, or its start fails. The status a cockpit lists an agent by lives in this
// server's memory, so the server that just started has none for an agent it is restoring: the cockpit reads this mark
// as an idle agent meanwhile (frontend agentsleep.ts rosterStatus), or its first load would drop the agent from the
// split it was a cell of.
const MetaKey_AgentRestoring = "agent:restoring"

// restoringBlocks are the blocks this server marked restoring and has not cleared yet, so a status report costs a map
// read, not a store read.
var restoringBlocks = struct {
	sync.Mutex
	m map[string]bool
}{m: map[string]bool{}}

// markRestoring marks the blocks the boot is about to bring back.
func markRestoring(ctx context.Context, blockIds []string, now time.Time) {
	restoringBlocks.Lock()
	defer restoringBlocks.Unlock()
	for _, blockId := range blockIds {
		oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
		if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentRestoring: now.UnixMilli()}, false); err != nil {
			log.Printf("marking agent block %s restoring: %v\n", blockId, err)
			continue
		}
		restoringBlocks.m[blockId] = true
	}
}

// NoteAgentReported clears a restored agent's restoring mark once it reports a status of its own: the cockpit reads
// that from then on.
func NoteAgentReported(blockId string) {
	clearRestoring(blockId)
}

// clearRestoring removes the restoring mark of a block this server marked; any other block is left alone.
func clearRestoring(blockId string) {
	restoringBlocks.Lock()
	defer restoringBlocks.Unlock()
	if !restoringBlocks.m[blockId] {
		return
	}
	delete(restoringBlocks.m, blockId)
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
	if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentRestoring: nil}, false); err != nil {
		log.Printf("clearing agent block %s restoring mark: %v\n", blockId, err)
	}
}

// restoreNudge is the first turn of an agent the boot brings back mid-turn.
const restoreNudge = "The app restarted while you were working, and your process stopped with it. Check the working tree and your last steps, then carry on where you left off. If you were waiting on the person, for a permission or an answer, ask again."

// restoreNudgeTTL bounds how long after the boot queued a nudge a start still takes it: the restore's own start
// comes within moments, and a start long after (a pane mounting once the restore's start failed) is not that turn.
const restoreNudgeTTL = time.Minute

// a run's worker: while its run owns it, it comes back through its run's Resume or the engine, never here
const metaKeyAgentRunId = "agent:runid"

// the run statuses that leave a run's agent to the person (jarvis.RunStatus_Done, RunStatus_Cancelled: jarvis imports
// this package), as the sleep loop reads them (wshserver runOwnership.owned)
const (
	runStatusDone      = "done"
	runStatusCancelled = "cancelled"
)

// runOwnsBlock reports whether a run still owns the block's agent: one names it (agent:runid) and is neither done nor
// cancelled. A run that cannot be read owns it, so the boot never starts a second worker beside the engine's; a run
// that no longer exists owns nothing.
func runOwnsBlock(ctx context.Context, meta waveobj.MetaMapType) bool {
	runId := meta.GetString(metaKeyAgentRunId, "")
	if runId == "" {
		return false
	}
	run, err := wstore.DBGet[*waveobj.Run](ctx, runId)
	if err != nil {
		log.Printf("reading run %s of an agent block: %v\n", runId, err)
		return true
	}
	return run != nil && run.Status != runStatusDone && run.Status != runStatusCancelled
}

// restoreAgentStagger spaces the boot's relaunches so a restart does not start every agent at once. A var so tests
// can shorten it.
var restoreAgentStagger = 300 * time.Millisecond

// the flag each harness's resume key sits behind, first in cmd:args (launch.ts resumeArgsFor*)
// codex resumes through a subcommand, `codex resume <id>`, which sits where the others put their flag
var agentResumeFlags = map[string]string{"claude": "--resume", "opencode": "-s", "pi": "--session", "agy": "--conversation", "codex": "resume"}

// what a launch's own args may already say about a session, which must not stack under the one a resume adds: the
// flags that take a value, and the bare ones (launch.ts resumeArgsFor*, which this mirrors)
var agentStaleSessionFlags = map[string]struct{ withValue, bare map[string]bool }{
	"claude":   {map[string]bool{"--resume": true}, map[string]bool{"--continue": true}},
	"opencode": {map[string]bool{"-s": true, "--session": true}, map[string]bool{"-c": true, "--continue": true}},
	"pi":       {map[string]bool{"--session": true}, nil},
	"agy":      {map[string]bool{"--conversation": true}, map[string]bool{"-c": true, "--continue": true}},
}

// ResumeArgs is cmd:args that reopen session in a harness: its resume flag and the session first, then the launch
// flags (baseArgs, never the task prompt) with any session of their own dropped. The flag and session lead because
// shouldRestoreAgent bakes on args[0] and args[1], so a woken agent comes back after a crash or an update. False
// when the harness has no resume flag or session is empty.
func ResumeArgs(harness, session string, baseArgs []string) ([]string, bool) {
	flag, ok := agentResumeFlags[harness]
	if !ok || session == "" {
		return nil, false
	}
	return append([]string{flag, session}, StripSessionArgs(harness, baseArgs)...), true
}

// StripSessionArgs is args without any session the harness's launch flags already name. Never nil, so a caller
// writing it into block meta writes an empty list, not a delete. For claude a leading `attach <short id>` (how the
// cockpit's Background Attach opens a session) names the session too and is dropped (launch.ts resumeArgsForClaude).
func StripSessionArgs(harness string, args []string) []string {
	stale := agentStaleSessionFlags[harness]
	kept := make([]string, 0, len(args))
	start := 0
	if harness == "claude" && len(args) > 0 && args[0] == "attach" {
		start = 1
		if hasFlagValue(args, 0) {
			start = 2
		}
	}
	for i := start; i < len(args); i++ {
		switch a := args[i]; {
		case stale.withValue[a]:
			if hasFlagValue(args, i) {
				i++ // its value too
			}
		case stale.bare[a]:
		default:
			kept = append(kept, a)
		}
	}
	return kept
}

// WithModelArg is claude's args with `--model model` in place of any model they already name (`--model x`,
// `--model=x`), last; never nil. A sleep pins a session Claude's safeguards moved to Opus 4.8 to that model, so its
// wake does not resume it on the one that was flagged.
func WithModelArg(args []string, model string) []string {
	kept := make([]string, 0, len(args)+2)
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--model":
			if hasFlagValue(args, i) {
				i++ // its value too
			}
		case strings.HasPrefix(a, "--model="):
		default:
			kept = append(kept, a)
		}
	}
	return append(kept, "--model", model)
}

// hasFlagValue reports whether the flag at args[i] has its value after it. A bare `claude --resume` opens claude's own
// picker, and what follows it is the next flag, not a session.
func hasFlagValue(args []string, i int) bool {
	return i+1 < len(args) && !strings.HasPrefix(args[i+1], "-")
}

// agentAsleep reports whether a block's agent was put to sleep: its controller is gone on purpose, and a server
// relaunch leaves it so.
func agentAsleep(meta waveobj.MetaMapType) bool {
	return meta.GetFloat(waveobj.MetaKey_AgentSleeping, 0) > 0
}

// Pure: whether a block runs an agent whose session can be resumed, so its process is marked live. A run's agent too:
// whether its run still owns it is read when it matters (runOwnsBlock), since a run ends while its agent runs on.
func tracksAgentLive(meta waveobj.MetaMapType) bool {
	if meta.GetString(waveobj.MetaKey_Controller, "") != BlockController_Cmd {
		return false
	}
	_, ok := agentResumeFlags[meta.GetString(waveobj.MetaKey_Cmd, "")]
	return ok
}

// Pure: whether a block the last server left running comes back at boot. Only one whose session key is already in
// its cmd:args: before that, its args still hold the task prompt, and a relaunch would run the task again. runOwned is
// runOwnsBlock's answer: a run that owns its agent brings it back itself.
func shouldRestoreAgent(meta waveobj.MetaMapType, runOwned bool) bool {
	// asleep: a resync would not start it, and a Wake resumes it
	if meta.GetString(MetaKey_AgentLive, "") == "" || !tracksAgentLive(meta) || runOwned || agentAsleep(meta) {
		return false
	}
	return restoreSession(meta) != ""
}

// Pure: the session a block's cmd:args resume, after its harness's resume flag; "" for none, a bare --resume among
// them (claude's picker, which names no session).
func restoreSession(meta waveobj.MetaMapType) string {
	args := meta.GetStringList(waveobj.MetaKey_CmdArgs)
	flag := agentResumeFlags[meta.GetString(waveobj.MetaKey_Cmd, "")]
	if len(args) < 2 || args[0] != flag || !hasFlagValue(args, 0) {
		return ""
	}
	return args[1]
}

// Pure: whether an exited process clears its block's live mark. Not while the server is quitting, which kills
// every agent: those are the ones the next boot brings back.
func shouldClearAgentLive(current, token string, shuttingDown bool) bool {
	return token != "" && current == token && !shuttingDown
}

// Pure: whether a reported state is mid-turn. ok is false for a report with no state (a usage snapshot), which says
// nothing about the turn.
func inTurnForState(state string) (inTurn, ok bool) {
	switch state {
	case baseds.AgentState_Working, baseds.AgentState_Waiting, baseds.AgentState_Asking:
		return true, true
	case baseds.AgentState_Idle:
		return false, true
	}
	return false, false
}

// Pure: cmd:args with nudge as the harness's opening prompt, where a launch puts its task (launch.ts
// buildLaunchMeta): last, behind -i for agy. False for a harness whose positional arg is no prompt (opencode's is a
// project directory).
func withRestoreNudge(harness string, args []string, nudge string) ([]string, bool) {
	switch harness {
	case "claude", "pi", "codex":
		return append(slices.Clone(args), nudge), true
	case "agy":
		return append(slices.Clone(args), "-i", nudge), true
	}
	return args, false
}

type pendingNudge struct {
	at   time.Time
	text string
}

// pendingNudges holds each block's queued nudge and when it was queued, which its next start takes once.
var pendingNudges = struct {
	sync.Mutex
	m map[string]pendingNudge
}{m: map[string]pendingNudge{}}

func queueNudge(blockId, text string, now time.Time) {
	pendingNudges.Lock()
	defer pendingNudges.Unlock()
	pendingNudges.m[blockId] = pendingNudge{at: now, text: text}
}

func queueRestoreNudge(blockId string, now time.Time) {
	queueNudge(blockId, restoreNudge, now)
}

// QueueStartNudge makes text the first turn of the block's next start, the way the boot nudges a restored agent:
// for a respawn that cuts a turn short, such as a Claude account switch's resume. "" queues nothing.
func QueueStartNudge(blockId, text string) {
	if text == "" {
		return
	}
	queueNudge(blockId, text, time.Now())
}

// DropStartNudge forgets a queued nudge whose start failed.
func DropStartNudge(blockId string) {
	takeNudge(blockId, time.Now())
}

// takeNudge is the nudge a block's start owes, "" for none, forgetting it either way.
func takeNudge(blockId string, now time.Time) string {
	pendingNudges.Lock()
	defer pendingNudges.Unlock()
	n, ok := pendingNudges.m[blockId]
	delete(pendingNudges.m, blockId)
	if !ok || now.Sub(n.at) >= restoreNudgeTTL {
		return ""
	}
	return n.text
}

// takeRestoreNudge reports whether a block's start owes a queued nudge, forgetting it either way.
func takeRestoreNudge(blockId string, now time.Time) bool {
	return takeNudge(blockId, now) != ""
}

// restoreStartArgs is the cmd:args a start runs: a Claude resume on the effort its session's last /effort set, and
// with the nudge when one is queued for this block. Only the process gets them; the block keeps its plain resume, so a
// later relaunch does not repeat the nudge. The effort is read here, at every start, not only where a sleep writes its
// args: the boot's restore of a live agent runs args no sleep wrote, and on 2026-12-12 agents slept by 1.18.8 woke
// under 1.18.9 on the launch's effort, not the max each had set.
func restoreStartArgs(blockId string, meta waveobj.MetaMapType, args []string) []string {
	if transcript := restoreTranscript(meta); transcript != "" {
		args = WithSessionEffort(args, transcript)
	}
	nudge := takeNudge(blockId, time.Now())
	if nudge == "" {
		return args
	}
	nudged, ok := withRestoreNudge(meta.GetString(waveobj.MetaKey_Cmd, ""), args, nudge)
	if !ok {
		return args
	}
	// the agent's first turn is arcterm's English, not the person's: the study check passes it over
	sysmsg.Note(blockId, nudge)
	return nudged
}

// inTurnNoted is the in-turn mark each block holds as far as this server knows, so a turn's stream of working
// reports reads and writes the store once, not once a tool. Held across the store write so reports cannot land
// their writes out of order.
var inTurnNoted = struct {
	sync.Mutex
	m map[string]bool
}{m: map[string]bool{}}

// NoteAgentState keeps a tracked agent's in-turn mark in step with a state its reporter sent.
func NoteAgentState(blockId, state string) {
	inTurn, ok := inTurnForState(state)
	if !ok || blockId == "" {
		return
	}
	// a quit's last reports (a SessionEnd) must not clear the mark the next boot nudges from
	if !inTurn && shuttingDown.Load() {
		return
	}
	inTurnNoted.Lock()
	defer inTurnNoted.Unlock()
	if prev, seen := inTurnNoted.m[blockId]; seen && prev == inTurn {
		return
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return
	}
	if !tracksAgentLive(block.Meta) || block.Meta.GetBool(MetaKey_AgentInTurn, false) == inTurn {
		inTurnNoted.m[blockId] = inTurn
		return
	}
	var value any // nil deletes the key
	if inTurn {
		value = true
	}
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
	if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentInTurn: value}, false); err != nil {
		log.Printf("marking agent block %s in turn %v: %v\n", blockId, inTurn, err)
		return
	}
	inTurnNoted.m[blockId] = inTurn
}

// markAgentLive marks a just-started agent process and returns its token, "" when the block is not tracked.
func markAgentLive(blockId string, meta waveobj.MetaMapType) string {
	if !tracksAgentLive(meta) {
		return ""
	}
	token := strconv.FormatInt(time.Now().UnixNano(), 10)
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
	if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentLive: token}, false); err != nil {
		log.Printf("marking agent block %s live: %v\n", blockId, err)
		return ""
	}
	return token
}

// clearAgentLive removes the marks an agent process set, once that process has exited on its own: live, and
// in turn, since a turn ends with its process.
func clearAgentLive(blockId, token string) {
	if token == "" {
		return
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return // closed with its tab
	}
	if !shouldClearAgentLive(block.Meta.GetString(MetaKey_AgentLive, ""), token, shuttingDown.Load()) {
		return
	}
	// a restored agent that exits before it reports is no agent to list as idle
	clearRestoring(blockId)
	inTurnNoted.Lock()
	defer inTurnNoted.Unlock()
	delete(inTurnNoted.m, blockId)
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
	if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentLive: nil, MetaKey_AgentInTurn: nil}, false); err != nil {
		log.Printf("clearing agent block %s live mark: %v\n", blockId, err)
	}
}

// restartAgentBlock starts one restored agent. A var so tests can stub it.
var restartAgentBlock = func(ctx context.Context, tabId, blockId string) error {
	// nil runtime opts: the PTY starts at the block's stored size, and its pane refits it when it mounts
	return ResyncController(ctx, tabId, blockId, nil, false)
}

// Pure: whether a restored agent's relaunch carries restoreNudge: the last server's process was mid-turn.
func shouldNudgeRestore(meta waveobj.MetaMapType) bool {
	return meta.GetBool(MetaKey_AgentInTurn, false)
}

type restoreAgent struct {
	blockId string
	nudge   bool
	session string // the harness and the session its cmd:args resume
	started int64  // when the last server started its process: its live mark
	// the transcript of a Claude session, which names the background commands the restart stopped; "" for none
	transcript string
}

// Pure: the transcript a restored block's session writes, "" when it is not Claude or the path its hook recorded
// is another session's (a resume that forked, a later conversation in the tab).
func restoreTranscript(meta waveobj.MetaMapType) string {
	if meta.GetString(waveobj.MetaKey_Cmd, "") != "claude" {
		return ""
	}
	path := meta.GetString(waveobj.MetaKey_AgentTranscriptPath, "")
	session := restoreSession(meta)
	if path == "" || session == "" || strings.TrimSuffix(filepath.Base(path), ".jsonl") != session {
		return ""
	}
	return path
}

// restoreTailBytes bounds how much of a transcript's end the boot reads for background commands: they start in the
// agent's last turns, and a transcript can run to many MBs. A start cut off by the bound is missed, never a false nudge,
// since the notice that a command finished always comes after its start. A var so tests can shorten it.
var restoreTailBytes int64 = 4 << 20

// readRestoreTail is the complete lines in the last restoreTailBytes of the file at path.
func readRestoreTail(path string) ([]string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	offset := max(st.Size()-restoreTailBytes, 0)
	if _, err := f.Seek(offset, io.SeekStart); err != nil {
		return nil, err
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}
	text := string(data)
	if offset > 0 {
		// the window starts inside a line
		if i := strings.IndexByte(text, '\n'); i >= 0 {
			text = text[i+1:]
		} else {
			text = ""
		}
	}
	var lines []string
	for ln := range strings.SplitSeq(text, "\n") {
		if strings.TrimSpace(ln) != "" {
			lines = append(lines, ln)
		}
	}
	return lines, nil
}

// stoppedBackground is the background commands and Monitors of a restored agent's transcript that had not finished
// when its process stopped: the restart ended them.
func stoppedBackground(transcript string) []string {
	if transcript == "" {
		return nil
	}
	lines, err := readRestoreTail(transcript)
	if err != nil {
		return nil
	}
	return agentsleep.BackgroundRunning(lines)
}

// how many stopped commands a nudge names, and how long each name may run
const (
	nudgeMaxCommands = 5
	nudgeMaxLabel    = 80
)

// Pure: the first turn a restored agent is owed, "" for none. inTurn is an agent cut off mid-turn; background is the
// commands its restart stopped, which an idle agent may have ended its turn waiting on.
func restoreNudgeText(inTurn bool, background []string) string {
	if len(background) == 0 {
		if inTurn {
			return restoreNudge
		}
		return ""
	}
	names := make([]string, 0, nudgeMaxCommands)
	for i, label := range background {
		if i == nudgeMaxCommands {
			names = append(names, fmt.Sprintf("and %d more", len(background)-i))
			break
		}
		label = strings.Join(strings.Fields(label), " ")
		if r := []rune(label); len(r) > nudgeMaxLabel {
			label = string(r[:nudgeMaxLabel]) + "…"
		}
		names = append(names, strconv.Quote(label))
	}
	list := strings.Join(names, ", ")
	if inTurn {
		return restoreNudge + " The restart also stopped your background commands (" + list + "): start again what your work still needs."
	}
	return "The app restarted, and the background commands you started stopped with your process before they finished: " + list + ". If you were waiting on them, start again what your work still needs and carry on. If not, say in one line what stopped and wait for the person."
}

// Pure: one block to restore per session, and the rest. Two tabs on one conversation would run two processes writing
// one transcript: the one cut off mid-turn comes back, else the one started last. Order is kept.
func onePerSession(rs []restoreAgent) (keep, extra []restoreAgent) {
	best := map[string]restoreAgent{}
	for _, r := range rs {
		cur, ok := best[r.session]
		if !ok || r.nudge && !cur.nudge || r.nudge == cur.nudge && r.started > cur.started {
			best[r.session] = r
		}
	}
	for _, r := range rs {
		if best[r.session].blockId == r.blockId {
			keep = append(keep, r)
		} else {
			extra = append(extra, r)
		}
	}
	return keep, extra
}

// RestoreLiveAgents relaunches, one at a time, every agent the last server left running, nudging those it left
// mid-turn to carry on. Every mark is cleared first: it belonged to the last server's processes, and a relaunch sets
// its own.
func RestoreLiveAgents(ctx context.Context) {
	blocks, err := wstore.DBGetAllObjsByType[*waveobj.Block](ctx, waveobj.OType_Block)
	if err != nil {
		log.Printf("listing blocks to restore agents: %v\n", err)
		return
	}
	var restore []restoreAgent
	nudged, slept := 0, 0
	for _, block := range blocks {
		// a restoring mark the last server left (its agent never reported) is stale too
		if block.Meta.GetString(MetaKey_AgentLive, "") == "" && !block.Meta.GetBool(MetaKey_AgentInTurn, false) &&
			!block.Meta.HasKey(MetaKey_AgentRestoring) {
			continue
		}
		oref := waveobj.MakeORef(waveobj.OType_Block, block.OID)
		clear := waveobj.MetaMapType{MetaKey_AgentLive: nil, MetaKey_AgentInTurn: nil, MetaKey_AgentRestoring: nil}
		if _, err := wstore.UpdateObjectMeta(ctx, oref, clear, false); err != nil {
			log.Printf("clearing agent block %s live mark: %v\n", block.OID, err)
		}
		if block.Meta.GetString(MetaKey_AgentLive, "") == "" {
			continue
		}
		runOwned := runOwnsBlock(ctx, block.Meta)
		if !shouldRestoreAgent(block.Meta, runOwned) {
			// left running, and coming back neither here nor through its run: asleep, or it would be on no list
			if marks, ok := sleepOnSessionMarks(block.Meta, time.Now()); ok && !runOwned {
				if _, err := wstore.UpdateObjectMeta(ctx, oref, marks, false); err != nil {
					log.Printf("putting agent block %s to sleep for want of a restore: %v\n", block.OID, err)
				} else {
					slept++
				}
			}
			continue
		}
		started, _ := strconv.ParseInt(block.Meta.GetString(MetaKey_AgentLive, ""), 10, 64)
		restore = append(restore, restoreAgent{
			blockId:    block.OID,
			nudge:      shouldNudgeRestore(block.Meta),
			session:    block.Meta.GetString(waveobj.MetaKey_Cmd, "") + " " + restoreSession(block.Meta),
			started:    started,
			transcript: restoreTranscript(block.Meta),
		})
	}
	restore, extra := onePerSession(restore)
	for _, r := range extra {
		// asleep, so its pane mounting does not start it either; a Wake finds its session running in the other tab
		oref := waveobj.MakeORef(waveobj.OType_Block, r.blockId)
		asleep := waveobj.MetaMapType{waveobj.MetaKey_AgentSleeping: time.Now().UnixMilli()}
		if _, err := wstore.UpdateObjectMeta(ctx, oref, asleep, false); err != nil {
			log.Printf("putting agent block %s to sleep beside another on its session: %v\n", r.blockId, err)
		}
	}
	for _, r := range restore {
		if r.nudge {
			nudged++
		}
	}
	if slept > 0 {
		log.Printf("put %d agents left running by the last server to sleep: none could be restored\n", slept)
	}
	if len(restore) == 0 {
		return
	}
	// before the cockpit connects: its first load must find every agent coming back
	ids := make([]string, len(restore))
	for i, r := range restore {
		ids[i] = r.blockId
	}
	markRestoring(ctx, ids, time.Now())
	log.Printf("restoring %d agents left running by the last server, nudging %d it left mid-turn, %d asleep for a session another runs\n", len(restore), nudged, len(extra))
	go func() {
		defer func() {
			panichandler.PanicHandler("blockcontroller:restore-live-agents", recover())
		}()
		for i, r := range restore {
			if i > 0 {
				time.Sleep(restoreAgentStagger)
			}
			restoreOne(r)
		}
	}()
}

func restoreOne(r restoreAgent) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	tabId, err := wstore.DBFindTabForBlockId(ctx, r.blockId)
	if err != nil {
		clearRestoring(r.blockId)
		return // its tab is gone
	}
	if text := restoreNudgeText(r.nudge, stoppedBackground(r.transcript)); text != "" {
		queueNudge(r.blockId, text, time.Now())
	}
	if err := restartAgentBlock(ctx, tabId, r.blockId); err != nil {
		takeRestoreNudge(r.blockId, time.Now())
		clearRestoring(r.blockId)
		log.Printf("restoring agent block %s: %v; putting it to sleep for a Wake\n", r.blockId, err)
		sleepUnrestored(ctx, r.blockId)
	}
}

// sleepUnrestored puts to sleep, on its session, an agent whose restore failed, so its row stays for a Wake. Through
// SetMeta: the cockpit may already be listening.
func sleepUnrestored(ctx context.Context, blockId string) {
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return
	}
	marks, ok := sleepOnSessionMarks(block.Meta, time.Now())
	if !ok {
		return
	}
	data := wshrpc.CommandSetMetaData{ORef: waveobj.MakeORef(waveobj.OType_Block, blockId), Meta: marks}
	if err := setBlockMeta(data); err != nil {
		log.Printf("putting agent block %s to sleep after its restore failed: %v\n", blockId, err)
	}
}

// setBlockMeta writes meta through SetMeta, so the cockpit hears the block change. A var so tests run without a router.
var setBlockMeta = func(data wshrpc.CommandSetMetaData) error {
	return wshclient.SetMetaCommand(wshclient.GetBareRpcClient(), data, nil)
}
