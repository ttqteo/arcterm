// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/shirou/gopsutil/v4/process"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/brainstormcheck"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/sysmsg"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// the harnesses whose sessions are agents here; a codex or opencode session cannot be messaged. agy is
// typed into like pi (a bracketed paste, then Enter, see orchestrate.typeWake); its TUI's submit key has not
// been confirmed to differ, so the composed input is the same.
var agentHarnesses = map[string]bool{"claude": true, "pi": true, "agy": true}

// agentTabFacts is what the roster reads about one tab before deciding whether it is a live agent.
type agentTabFacts struct {
	Tab          *waveobj.Tab
	BlockId      string // the tab's first block, where its agent runs
	ProjectPath  string // the session's directory, as its repository's main checkout
	ShellRunning bool
	Status       baseds.AgentStatusData
	OpenAsk      bool
	HasStream    bool
	// what a tab whose shell is not running says about being asleep, from its block's meta (applySleepMeta)
	Cmd        string // the block's cmd, a sleeping agent's harness: the exit event that ended its process names none
	Sleeping   int64  // unix ms it was put to sleep; 0 when it was not
	SleepFreed uint64 // the RAM its sleep freed
}

type agentRosterFacts struct {
	Tabs     []agentTabFacts
	Runs     []*waveobj.Run
	Channels []*waveobj.Channel
}

// agentRow is a roster row with what the handlers need beyond what they return.
type agentRow struct {
	wshrpc.AgentInfo
	label     string // the tab's session:label, the name the cockpit shows over the title (a judge's "Judge: <worker>")
	blockId   string
	status    baseds.AgentStatusData
	openAsk   bool
	hasStream bool
	// a builder check or judge Arc runs for this agent is still reading: its result arrives later as a line that opens
	// a turn (brainstormcheck.SessionReading)
	brainstormReading bool
}

// loadAgentRosterFacts gathers every tab and what the roster needs to judge it. A var so tests script it
// without a store or a block controller.
var loadAgentRosterFacts = readAgentRosterFacts

// deliverAgentMessage hands a message to a session. A var so tests need no live session.
var deliverAgentMessage = orchestrate.SendToSession

// deliverSystemMessage hands a session a message arcterm wrote itself (a run's outcome, a worker's notice, a brainstorm
// line), noted first so the study check knows it from what the person typed (pkg/sysmsg).
func deliverSystemMessage(blockId, text string) {
	sysmsg.Note(blockId, text)
	deliverAgentMessage(blockId, text)
}

// blockTranscriptMeta is the transcript path a block's agent hook recorded on it. A var so tests need no block.
var blockTranscriptMeta = readBlockTranscriptMeta

// tabAgentBlock is the block a tab's agent runs in, "" for a tab that is gone. A var so tests need no store.
var tabAgentBlock = readTabAgentBlock

// promptBlock is what decides whether a prompt can reach a block: delivery goes over a mod stream or is typed
// into a running controller, and nothing else. AgentGone is a running controller whose shell has nothing under it:
// the agent that ran there exited without a word (killed; a killed agent fires no end hook and still reads live in
// the roster), and a typed prompt would land at the shell prompt.
type promptBlock struct {
	Stored       bool
	ShellRunning bool
	HasStream    bool
	AgentGone    bool
}

// readPromptBlock reads a block's promptBlock facts. A var so tests need no store or controller.
var readPromptBlock = loadPromptBlock

func loadPromptBlock(ctx context.Context, blockId string) (promptBlock, error) {
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return promptBlock{}, fmt.Errorf("loading block %s: %w", blockId, err)
	}
	rs := blockcontroller.GetBlockControllerRuntimeStatus(blockId)
	pb := promptBlock{
		Stored:       block != nil,
		ShellRunning: rs != nil && rs.ShellProcStatus == blockcontroller.Status_Running,
		HasStream:    agentctl.Has(blockId),
	}
	// a stream carries the prompt to a live session whatever the shell holds, so only a typed delivery is checked
	pb.AgentGone = pb.ShellRunning && !pb.HasStream && shellHoldsNothing(blockId)
	return pb, nil
}

// shellHoldsNothing reports whether a block's process is a shell with no child: the agent it ran is gone. It says
// false whenever it cannot tell (no local pid, a process that is not a shell, the agent itself as the root, a list
// it could not read), so a send is refused only on a reading. Checked on Windows 11 (11-16): PowerShell lists a
// native child, and Git Bash lists one under a forked bash.exe; an MSYS program (`sleep`) run by Git Bash shows no
// child at all, so a block whose agent were one would read as empty, but every harness is a native executable
// (claude.exe, pi's node.exe, agy.exe). A var so tests need no process.
var shellHoldsNothing = func(blockId string) bool {
	pid := blockcontroller.GetBlockControllerPid(blockId)
	if pid <= 0 || !isShellProcess(int32(pid)) {
		return false
	}
	p, err := process.NewProcess(int32(pid))
	if err != nil {
		return false
	}
	kids, err := p.Children()
	// darwin's Children answers nil, nil when it cannot list the processes: only an empty list it read is none
	return err == nil && kids != nil && len(kids) == 0
}

// readAgentRosterFacts reads the tabs, runs and channels shared (wstore's *Shared readers): many polls ask for the
// roster, and only what changed since the last one is decoded. The facts are read-only.
func readAgentRosterFacts(ctx context.Context) (*agentRosterFacts, error) {
	tabs, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Tab](ctx, waveobj.OType_Tab)
	if err != nil {
		return nil, fmt.Errorf("loading tabs: %w", err)
	}
	runs, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Run](ctx, waveobj.OType_Run)
	if err != nil {
		return nil, fmt.Errorf("loading runs: %w", err)
	}
	chans, err := wstore.GetChannelsShared(ctx)
	if err != nil {
		return nil, fmt.Errorf("loading channels: %w", err)
	}
	facts := &agentRosterFacts{Runs: runs, Channels: chans}
	var stopped []string
	for _, tab := range tabs {
		if len(tab.BlockIds) == 0 {
			continue
		}
		blockId := tab.BlockIds[0]
		rs := blockcontroller.GetBlockControllerRuntimeStatus(blockId)
		status := orchestrate.LatestAgentStatus(blockId, tab.OID)
		_, openAsk := agentask.GlobalRegistry.Get(waveobj.MakeORef(waveobj.OType_Block, blockId).String())
		tf := agentTabFacts{
			Tab:          tab,
			BlockId:      blockId,
			ShellRunning: rs != nil && rs.ShellProcStatus == blockcontroller.Status_Running,
			Status:       status,
			OpenAsk:      openAsk,
			HasStream:    agentctl.Has(blockId),
		}
		if !tf.ShellRunning || tf.Status.Title == "" {
			stopped = append(stopped, blockId)
		}
		facts.Tabs = append(facts.Tabs, tf)
	}
	// a slept agent has no process, and the bare idle its exit published carries no cwd or transcript path: its
	// block meta keeps what the row needs. So does an agent whose status has no title yet (one asleep, or one this
	// server has not heard from since it started): the block keeps the last one it reported (agent:title), which
	// another machine's list names it by. One shared read for all of them: a block is decoded only when it changed
	var blocks map[string]*waveobj.Block
	if len(stopped) > 0 {
		blocks, _ = wstore.DBGetObjsShared[*waveobj.Block](ctx, stopped)
	}
	for i := range facts.Tabs {
		tf := &facts.Tabs[i]
		if block := blocks[tf.BlockId]; block != nil {
			applyBlockMeta(tf, block.Meta)
		}
		tf.ProjectPath = jarvis.MainCheckoutCached(tf.Status.Cwd)
	}
	return facts, nil
}

func readTabAgentBlock(ctx context.Context, tabId string) string {
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if err != nil || tab == nil || len(tab.BlockIds) == 0 {
		return ""
	}
	return tab.BlockIds[0]
}

func readBlockTranscriptMeta(ctx context.Context, blockId string) (string, error) {
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return "", fmt.Errorf("loading block %s: %w", blockId, err)
	}
	if block == nil {
		return "", nil
	}
	return block.Meta.GetString(waveobj.MetaKey_AgentTranscriptPath, ""), nil
}

// agentsState folds a session's latest status and its open ask into the three states a caller acts on. The
// ask counts on its own: a Notification a few seconds into a question reports the session as waiting. Waiting
// is a permission prompt or another dialog, which waits on the user as a question does and would take a typed
// message as its answer.
func agentsState(status string, openAsk bool) string {
	switch {
	case openAsk || status == baseds.AgentState_Asking || status == baseds.AgentState_Waiting:
		return wshrpc.AgentsState_Asking
	case status == baseds.AgentState_Idle:
		return wshrpc.AgentsState_Idle
	}
	return wshrpc.AgentsState_Working
}

// applyBlockMeta fills in from a block's meta what its tab's facts lack: the sleep marks of an agent with no
// process, and the title it last reported when its status carries none.
func applyBlockMeta(tf *agentTabFacts, meta waveobj.MetaMapType) {
	if !tf.ShellRunning {
		applySleepMeta(tf, meta)
	}
	if tf.Status.Title == "" {
		tf.Status.Title = strings.TrimSpace(meta.GetString(blockcontroller.MetaKey_AgentTitle, ""))
	}
}

// applySleepMeta reads what a block's meta says about its agent being asleep into tf, and fills in the
// transcript path and cwd the status lacks.
func applySleepMeta(tf *agentTabFacts, meta waveobj.MetaMapType) {
	tf.Cmd = meta.GetString(waveobj.MetaKey_Cmd, "")
	tf.Sleeping = metaMillis(meta, waveobj.MetaKey_AgentSleeping)
	tf.SleepFreed = uint64(max(metaMillis(meta, waveobj.MetaKey_AgentSleepFreed), 0))
	if tf.Status.TranscriptPath == "" {
		tf.Status.TranscriptPath = meta.GetString(waveobj.MetaKey_AgentTranscriptPath, "")
	}
	if tf.Status.Cwd == "" {
		tf.Status.Cwd = meta.GetString(waveobj.MetaKey_CmdCwd, "")
	}
}

// metaMillis is an integer meta value: the store hands numbers back as float64, a value written in this process
// may still be an int64.
func metaMillis(meta waveobj.MetaMapType, key string) int64 {
	switch v := meta[key].(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	case int:
		return int64(v)
	}
	return 0
}

// buildAgentRoster is the live claude, pi and agy agent tabs, ordered by tab id, and the sleeping ones: a slept
// agent has no process but keeps its tab, its terminal output and its conversation. A session that reported its
// end exited back to its shell, where a typed send would land, so a running tab whose latest status is ended is
// not listed; a sleeping tab is decided by its sleep marks, since stopping its process fires that report too. A
// killed agent reports no end and still reads live.
func buildAgentRoster(facts *agentRosterFacts) []agentRow {
	var rows []agentRow
	for _, tf := range facts.Tabs {
		asleep := !tf.ShellRunning && tf.Sleeping > 0
		harness := tf.Status.Agent
		if asleep {
			harness = tf.Cmd
		}
		if (!tf.ShellRunning && !asleep) || !agentHarnesses[harness] {
			continue
		}
		if tf.ShellRunning && tf.Status.Ended {
			continue
		}
		row := agentRow{
			AgentInfo: wshrpc.AgentInfo{
				TabId:       tf.Tab.OID,
				Name:        tf.Tab.Name,
				ProjectPath: tf.ProjectPath,
				Harness:     harness,
				State:       agentsState(tf.Status.State, tf.OpenAsk),
				Cwd:         tf.Status.Cwd,
				Title:       tf.Status.Title,
				ParentTab:   agentworker.ParentOf(tf.Tab.Meta),
			},
			label:             strings.TrimSpace(tf.Tab.Meta.GetString(waveobj.MetaKey_SessionLabel, "")),
			blockId:           tf.BlockId,
			status:            tf.Status,
			openAsk:           tf.OpenAsk,
			hasStream:         tf.HasStream,
			brainstormReading: brainstormcheck.SessionReading(tf.Tab.Meta),
		}
		if asleep {
			row.State, row.SleptAt, row.FreedBytes = wshrpc.AgentsState_Sleeping, tf.Sleeping, tf.SleepFreed
		}
		if run := ownerRun(facts.Runs, tf.Tab.OID); run != nil {
			row.RunId = run.OID
			if run.ProjectPath != "" {
				row.ProjectPath = run.ProjectPath
				// a run started inside a worktree is still its repository's
				if filepath.IsAbs(run.ProjectPath) {
					row.ProjectPath = jarvis.MainCheckoutCached(run.ProjectPath)
				}
			}
		}
		if ch := wstore.MatchChannelAtPath(facts.Channels, row.ProjectPath); ch != nil {
			row.Project = ch.Name
		} else if row.ProjectPath != "" {
			row.Project = path.Base(strings.TrimRight(strings.ReplaceAll(row.ProjectPath, "\\", "/"), "/"))
		}
		rows = append(rows, row)
	}
	slices.SortFunc(rows, func(a, b agentRow) int { return strings.Compare(a.TabId, b.TabId) })
	return rows
}

// ownerRun is the newest run that lists tabId as a phase worker, nil for a session no run started.
func ownerRun(runs []*waveobj.Run, tabId string) *waveobj.Run {
	var owner *waveobj.Run
	for _, run := range runs {
		if runHasWorkerTab(run, tabId) && (owner == nil || run.CreatedTs > owner.CreatedTs) {
			owner = run
		}
	}
	return owner
}

// resolveAgentTab finds the row a caller named by its tab id or a unique prefix of one.
func resolveAgentTab(rows []agentRow, tab string) (*agentRow, error) {
	return resolveAgentTabOn(rows, "", tab)
}

// resolveAgentTabOn is resolveAgentTab for the rows of another machine: its errors name the agent as
// "<machine>:<tab>", as the caller typed it. machine "" is this machine.
func resolveAgentTabOn(rows []agentRow, machine, tab string) (*agentRow, error) {
	tab = strings.TrimSpace(tab)
	if tab == "" {
		return nil, fmt.Errorf("a tab id is required; wsh agents list shows the live agents")
	}
	addr := func(id string) string {
		if machine == "" {
			return id
		}
		return machine + ":" + id
	}
	var matches []*agentRow
	for i := range rows {
		if rows[i].TabId == tab {
			return &rows[i], nil
		}
		if strings.HasPrefix(rows[i].TabId, tab) {
			matches = append(matches, &rows[i])
		}
	}
	switch len(matches) {
	case 0:
		return nil, fmt.Errorf("tab %q is not a live agent session; wsh agents list shows the live agents", addr(tab))
	case 1:
		return matches[0], nil
	}
	names := make([]string, len(matches))
	for i, m := range matches {
		names[i] = fmt.Sprintf("%s (%s)", addr(m.TabId), m.Name)
	}
	return nil, fmt.Errorf("tab %q matches several live agents: %s; use more of the id", addr(tab), strings.Join(names, ", "))
}

// senderTab resolves who is sending from the block wsh runs in, so the caller cannot name itself. The block
// it returns is the tab's agent block, the one the send-back lock knows a target by.
func senderTab(facts *agentRosterFacts, fromORef string) (blockId string, tab *waveobj.Tab, err error) {
	oref, err := waveobj.ParseORef(fromORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		return "", nil, fmt.Errorf("cannot tell who is sending: %q is not a block; wsh agents send runs inside an agent's terminal", fromORef)
	}
	for _, tf := range facts.Tabs {
		if slices.Contains(tf.Tab.BlockIds, oref.OID) {
			return tf.BlockId, tf.Tab, nil
		}
	}
	return "", nil, fmt.Errorf("cannot tell who is sending: block %s is in no tab", oref.OID)
}

func (ws *WshServer) AgentsListCommand(ctx context.Context) (*wshrpc.CommandAgentsListRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rtn := &wshrpc.CommandAgentsListRtnData{Agents: []wshrpc.AgentInfo{}}
	for _, row := range buildAgentRoster(facts) {
		rtn.Agents = append(rtn.Agents, row.AgentInfo)
	}
	return rtn, nil
}

func (ws *WshServer) AgentsSendCommand(ctx context.Context, data wshrpc.CommandAgentsSendData) (*wshrpc.CommandAgentsSendRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rows := buildAgentRoster(facts)
	target, err := resolveAgentTab(rows, data.Tab)
	if err != nil {
		return nil, err
	}
	senderBlock, sender, err := senderTab(facts, data.FromORef)
	if err != nil {
		return nil, err
	}
	if sender.OID == target.TabId {
		return nil, fmt.Errorf("tab %s is your own session; an agent cannot message itself", target.TabId)
	}
	if agentmsg.SendBackLocked(senderBlock, target.blockId) {
		return nil, errors.New(sendLockedText(target.Name))
	}
	if strings.TrimSpace(data.Text) == brainstormcheck.LineApproved {
		if err := refuseUnsettledApproval(facts, target); err != nil {
			return nil, err
		}
	}
	// taken before the delivery: the turn it opens ends after this instant, however fast it ends
	sentAt := time.Now().UnixMilli()
	rtn, err := sendEnvelope(ctx, rows, target, senderBlock, sender.OID, sender.Name, data.Text)
	if err != nil {
		return nil, err
	}
	// a worker owes its parent a notice for the turns the parent hands it, and for no other: the person's own turns and
	// another agent's messages mark nothing
	if target.ParentTab == sender.OID {
		if err := markNoticeOwed(ctx, target.blockId, sentAt); err != nil {
			short := shortTabId(target.TabId)
			return nil, fmt.Errorf("your message reached worker %s, but arming its notice failed: %w; do not send it again, and read its answer with wsh agents wait %s", short, err, short)
		}
	}
	return rtn, nil
}

// refuseUnsettledApproval refuses an agent's `brainstorm: approved` to a brainstorm the pane's Approve would still hold
// back (brainstormcheck.ApproveBlocker, the pane's rule). The brainstorming agent stops on the line whatever its design
// holds, and what was left unsettled then waits on the user: a conductor approved parts its builder answers had turned
// back into guesses. A tab with no brainstorm attached has no design to check, and a file that cannot be read is no
// design either (the pane's own rule already ran for what it could read), so the line passes for both; a file that
// reads but that the pane could not parse is refused, since nothing there can be approved.
func refuseUnsettledApproval(facts *agentRosterFacts, target *agentRow) error {
	file := ""
	for _, tf := range facts.Tabs {
		if tf.Tab.OID == target.TabId {
			file = tf.Tab.Meta.GetString(waveobj.MetaKey_SessionBrainstorm, "")
			break
		}
	}
	if file == "" {
		return nil
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		log.Printf("agents send: not checking agent %q's design before its approve: %v\n", target.Name, err)
		return nil
	}
	blocker, err := brainstormcheck.ApproveBlocker(raw)
	if err != nil {
		return fmt.Errorf("EC-NOT-SETTLED: agent %q's design (%s) cannot be checked before approving: %w. Fix the file, then send %q again; nothing was sent",
			target.Name, file, err, brainstormcheck.LineApproved)
	}
	if blocker != "" {
		return fmt.Errorf("EC-NOT-SETTLED: agent %q's design (%s) is not ready to approve: %s. Settle it, then send %q again; nothing was sent",
			target.Name, file, blocker, brainstormcheck.LineApproved)
	}
	return nil
}

// sendLockedText is the refusal for a send to an agent that messaged the sender this turn.
func sendLockedText(targetName string) string {
	return fmt.Sprintf("agent %q messaged you this turn and reads your reply with wsh agents read, so answer in this turn instead of sending one back", targetName)
}

// slashCommandRe is a message that opens with a command's name, as Claude Code and pi read a typed line: "/effort max",
// "/clear", "/arc:council …". A path ("/d/work/x.md is new") is no command: a slash follows its first word.
var slashCommandRe = regexp.MustCompile(`^/([A-Za-z][\w:.-]*)(?:\s|$)`)

// Pure: the command a message opens with ("effort" for "/effort max"), "" for none.
func slashCommand(text string) string {
	if m := slashCommandRe.FindStringSubmatch(text); m != nil {
		return m[1]
	}
	return ""
}

// slashRefusalText is the refusal for a message that opens with a command. The envelope keeps any message from
// running as a command in the receiver's session, so the receiver got the words and the sender believed them run: on
// 2026-12-12 a lead sent its worker "/effort max", was told it joined the worker's turn, and the worker stayed on high.
func slashRefusalText(targetName, command string) string {
	how := "ask the person to type it in that agent's tab, or say in words what the agent should do"
	switch command {
	case "effort":
		how = "start a worker with wsh agents start --effort <level> or a run with --reasoning <level>; for an agent " +
			"already running, ask the person to pick the effort in its Chat or type /effort in its tab"
	case "model":
		how = "start a worker with wsh agents start --model <model>; for an agent already running, ask the person to " +
			"type /model in its tab"
	}
	return fmt.Sprintf("EC-SLASH-COMMAND: agent %q would get /%s as words, not run it: an agent never runs a command in "+
		"another agent's session, so nothing was sent. To have it done, %s. Words that open with a slash go once another "+
		"word leads them", targetName, command, how)
}

// sendEnvelope is the half of a send both paths share, after the target and the lock are checked: it wraps text in
// the envelope from the sender (envelopeId is the tab id the envelope names, lockKey what the send-back lock knows the
// sender by: the sender's block here, "<machine>:<tab>" for an agent on another machine) and delivers it.
func sendEnvelope(ctx context.Context, rows []agentRow, target *agentRow, lockKey, envelopeId, senderName, text string) (*wshrpc.CommandAgentsSendRtnData, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, fmt.Errorf("the message is empty")
	}
	if command := slashCommand(text); command != "" {
		return nil, errors.New(slashRefusalText(target.Name, command))
	}
	// the envelope's header is one line, and a tab name is whatever the user typed
	senderName = strings.Join(strings.Fields(senderName), " ")
	envelope := agentmsg.Envelope(senderName, envelopeId, text)
	noteSent := func() { agentmsg.NoteSent(lockKey, target.blockId) }
	atRest := target.State == wshrpc.AgentsState_Idle
	refused, done := agentctl.WatchDrop(target.blockId, envelope)
	defer done()
	handedAt := time.Now().UnixMilli()
	if err := deliverToAgent(ctx, rows, target, envelope, noteSent); err != nil {
		return nil, err
	}
	sentTs := time.Now().UnixMilli()
	// a wake returns only once the agent is back with its message
	started := target.State == wshrpc.AgentsState_Sleeping
	if atRest {
		var reason string
		if started, reason = awaitTurnStart(ctx, target.blockId, handedAt, refused); reason != "" {
			agentmsg.Unsent(lockKey, target.blockId)
			return nil, errors.New(refusedText(target.Name, reason))
		}
	}
	return &wshrpc.CommandAgentsSendRtnData{
		TabId:   target.TabId,
		SentTs:  sentTs,
		Started: started,
		// a woken agent starts from rest: the message is its turn, not an addition to one
		MidTurn: target.State != wshrpc.AgentsState_Idle && target.State != wshrpc.AgentsState_Sleeping,
	}, nil
}

// AgentsAssignCommand hands the person's own job to an agent: the typed text as is, with no envelope and no send-back
// lock, since the sender is the person and not another agent. A sleeping agent is woken with it. An engine session and
// an agent with a question open are refused: the first belongs to its run, the second would take the job as an answer.
func (ws *WshServer) AgentsAssignCommand(ctx context.Context, data wshrpc.CommandAgentsAssignData) (*wshrpc.CommandAgentsSendRtnData, error) {
	text := strings.TrimSpace(data.Text)
	if text == "" {
		return nil, fmt.Errorf("the job is empty")
	}
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	rows := buildAgentRoster(facts)
	target, err := resolveAgentTab(rows, data.Tab)
	if err != nil {
		return nil, err
	}
	if target.RunId != "" {
		return nil, fmt.Errorf("agent %q works for run %s; Jarvis never hands work to an engine session", target.Name, target.RunId)
	}
	if target.State == wshrpc.AgentsState_Asking {
		return nil, fmt.Errorf("agent %q has a %s open, and the job would answer it; hand the job over once it is answered", target.Name, agentOpenPrompt(target))
	}
	typeIfRefused(target.blockId, text)
	if err := deliverToAgent(ctx, rows, target, text, nil); err != nil {
		return nil, err
	}
	return &wshrpc.CommandAgentsSendRtnData{
		TabId:   target.TabId,
		SentTs:  time.Now().UnixMilli(),
		MidTurn: target.State != wshrpc.AgentsState_Idle && target.State != wshrpc.AgentsState_Sleeping,
	}, nil
}

// deliverToAgent puts message into target's session, the one path wsh agents send and a council seat's turn take: a
// sleeping agent is woken and given it once it reports in, an awake one is handed it at once. A typed message would
// answer a question open in the agent's terminal, so one with no control stream to carry it is refused. rows is the
// roster target came from, for the check that no other tab runs a sleeper's conversation. noteSent, when set, records
// the send for the send-back lock: ahead of the hand-over to an awake agent, so its answer cannot beat the record, and
// after the wake of a sleeping one, so a wake that failed leaves no lock.
func deliverToAgent(ctx context.Context, rows []agentRow, target *agentRow, message string, noteSent func()) error {
	if target.State == wshrpc.AgentsState_Asking && !target.hasStream {
		return fmt.Errorf("agent %q has a %s open in its terminal, and a typed message would answer it; send again once it is answered", target.Name, agentOpenPrompt(target))
	}
	if target.State == wshrpc.AgentsState_Sleeping {
		if err := heldElsewhere(rows, target); err != nil {
			return err
		}
		if err := wakeAgent(ctx, target, message, false); err != nil {
			return err
		}
		if noteSent != nil {
			noteSent()
		}
		return nil
	}
	// a killed agent reports no end, so the roster still lists it: its shell is read before the message is typed
	if !target.hasStream && shellHoldsNothing(target.blockId) {
		return fmt.Errorf("agent %q: %s", target.Name, agentGoneText(target.blockId))
	}
	if noteSent != nil {
		noteSent()
	}
	deliverAgentMessage(target.blockId, message)
	return nil
}

// agentOpenPrompt names what an asking agent waits on the user for. An open ask is a question; a waiting status
// with no ask is a permission prompt or another dialog, and the status does not say which.
func agentOpenPrompt(row *agentRow) string {
	if !row.openAsk && row.status.State == baseds.AgentState_Waiting {
		return "question or a permission prompt"
	}
	return "question"
}

// AgentPromptCommand hands the cockpit's own prompt to a block's session. A session whose mod holds a
// control stream runs it as a prompt, leaving the composer and the human's draft alone; any other is typed.
func (ws *WshServer) AgentPromptCommand(ctx context.Context, data wshrpc.CommandAgentPromptData) error {
	text := strings.TrimSpace(data.Text)
	if data.BlockId == "" || text == "" {
		return fmt.Errorf("a block id and a prompt are required")
	}
	if err := unreachablePrompt(ctx, data.BlockId); err != nil {
		return err
	}
	typeIfRefused(data.BlockId, text)
	deliverAgentMessage(data.BlockId, text)
	return nil
}

// unreachablePrompt refuses a block delivery cannot reach, which would otherwise fail later in a goroutine
// that only logs: the caller would read the prompt as sent.
func unreachablePrompt(ctx context.Context, blockId string) error {
	pb, err := readPromptBlock(ctx, blockId)
	if err != nil {
		return fmt.Errorf("%w: nothing was sent", err)
	}
	if !pb.Stored {
		return fmt.Errorf("block %s no longer exists: nothing was sent", blockId)
	}
	if !pb.ShellRunning && !pb.HasStream {
		return fmt.Errorf("block %s has no live terminal: nothing was sent", blockId)
	}
	if pb.AgentGone {
		return errors.New(agentGoneText(blockId))
	}
	return nil
}

func agentGoneText(blockId string) string {
	return fmt.Sprintf("block %s is back at its shell prompt, its agent gone (killed, or not started yet): nothing was sent", blockId)
}

func (ws *WshServer) AgentsReadCommand(ctx context.Context, data wshrpc.CommandAgentsReadData) (*wshrpc.CommandAgentsReadRtnData, error) {
	return PeerRead(ctx, data.Tab, nil)
}

// PeerRead is what AgentsReadCommand returns, for the peer listener to serve: one live agent by tab id or unique
// prefix, with its state and last answer, and a page of its prompts and answers when msgs asks for one (a Claude
// session's only: other harnesses answer without).
func PeerRead(ctx context.Context, tab string, msgs *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	target, err := resolveAgentTab(buildAgentRoster(facts), tab)
	if err != nil {
		return nil, err
	}
	tpath, err := agentTranscriptPath(ctx, target)
	if err != nil {
		return nil, err
	}
	rtn := &wshrpc.CommandAgentsReadRtnData{TabId: target.TabId, State: target.State, TranscriptPath: tpath, Harness: target.Harness}
	if tpath != "" {
		rtn.Answer, rtn.AnswerTs = agentsessions.LastAnswer(tpath, target.Harness)
	}
	if msgs != nil && msgs.Before >= 0 && target.Harness == "claude" && strings.HasSuffix(tpath, ".jsonl") {
		page, err := agentsessions.ClaudeTailPage(tpath, msgs.Count,
			agentsessions.PeekCursor{Before: msgs.Before, Answered: msgs.Answered}, agentsessions.PageFullText, msgs.Tasks)
		if err != nil {
			return nil, fmt.Errorf("reading its messages: %w", err)
		}
		rtn.Messages = peekRtn(page)
	}
	return rtn, nil
}

// agentTranscriptPath is where a session's transcript is, "" when nothing says yet: what its status
// reported, else what its hook recorded on the block, else the file its harness names by session id.
func agentTranscriptPath(ctx context.Context, row *agentRow) (string, error) {
	if row.status.TranscriptPath != "" {
		return row.status.TranscriptPath, nil
	}
	tpath, err := blockTranscriptMeta(ctx, row.blockId)
	if err != nil || tpath != "" {
		return tpath, err
	}
	return agentsessions.TranscriptForSession(agentsessions.SessionRoot(row.Harness), row.Harness, row.status.Cwd, row.status.SessionID), nil
}

// noteAgentTurnEnded opens the send-back lock of an agent that is back at its prompt.
func noteAgentTurnEnded(ctx context.Context, ev *wps.WaveEvent) {
	// events arrive over the RPC wire with Data as a raw JSON map, so decode rather than assert.
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil {
		return
	}
	if data.State != baseds.AgentState_Idle && data.State != baseds.AgentState_Waiting {
		return
	}
	if blockId := statusBlockId(ctx, data.ORef); blockId != "" {
		agentmsg.TurnEnded(blockId)
	}
}

// noteAgentInTurn keeps the reporting agent's in-turn mark, which the next boot's restore nudges from, in step
// with its state, and its title on its block, which the next boot's cockpit names it by until it reports.
func noteAgentInTurn(ctx context.Context, ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State == "" {
		return
	}
	if blockId := statusBlockId(ctx, data.ORef); blockId != "" {
		blockcontroller.NoteAgentState(blockId, data.State)
		blockcontroller.NoteAgentReported(blockId)
		blockcontroller.NoteAgentTitle(blockId, data.Title)
	}
}

// statusBlockId is the block an agent:status report is about, "" when its oref names none.
func statusBlockId(ctx context.Context, orefStr string) string {
	oref, err := waveobj.ParseORef(orefStr)
	if err != nil {
		return ""
	}
	switch oref.OType {
	case waveobj.OType_Block:
		return oref.OID
	case waveobj.OType_Tab:
		// a tab-scoped reporter never names its block
		return tabAgentBlock(ctx, oref.OID)
	}
	return ""
}
