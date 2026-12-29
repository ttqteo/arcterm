// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
)

// ChatAgent is one agent as the phone's chat draws it.
type ChatAgent struct {
	Tab     string `json:"tab"`
	Name    string `json:"name"`
	Project string `json:"project"`
	Runtime string `json:"runtime"` // claude | pi
	State   string `json:"state"`   // Phone* constants
	Since   int64  `json:"since"`   // unix ms
	Line    string `json:"line"`
	// ORef is the agent's terminal block as an oref ("block:<id>", "" with no block): the same oref a waiting
	// question carries, so the chat finds the question this agent is asking.
	ORef string `json:"oref"`
	// PermId is, in the permission state, the id of the request the terminal shows (the head of the block's
	// agentperm queue): Approve and Deny name it, so a tap answers that prompt and no newer one. "" when none is queued.
	PermId string `json:"permid,omitempty"`
}

// AgentAction is what the phone asks of an agent. PermId names the permission request an approve or a deny
// answers (ChatAgent.PermId as the phone last read it).
type AgentAction struct {
	Kind   string // Action* constants
	Text   string
	PermId string
}

const (
	ActionSend    = "send"
	ActionStop    = "stop"
	ActionApprove = "approve"
	ActionDeny    = "deny"
)

// ErrWrongState is an action the agent's current phone state does not take; it is wrapped with the state.
var ErrWrongState = errors.New("the agent is not in a state that takes this")

// TranscriptChunk is a run of whole transcript lines and where they sit in the file. Cursor is the byte
// offset of the first line and End the offset just after the last (Backlog marks the stream's first chunk).
// End is not sent in the chunk's JSON: the stream carries it as the event's id, and a page read answers
// with the lines and the cursor alone.
type TranscriptChunk struct {
	Lines   []string `json:"lines"`
	Cursor  int64    `json:"cursor"`
	End     int64    `json:"-"`
	Backlog bool     `json:"backlog"`
}

// StreamSink receives a stream's events; it must be safe for concurrent use, since the transcript tail
// and the state poll send from their own goroutines.
type StreamSink interface {
	Agent(ChatAgent) error
	Lines(TranscriptChunk) error
}

// the keystrokes typed into the agent's terminal (decision 8 of the plan)
const (
	keyEsc        = "\x1b"
	keyEnter      = "\r"
	keyPasteStart = "\x1b[200~"
	keyPasteEnd   = "\x1b[201~"
)

const (
	linePermissionCmdPrefix = "running "
	lineAsking              = "Asking you a question"
)

// package vars so tests can record the keystrokes and shorten the poll
var (
	remoteSendInput  = blockcontroller.SendInput
	remoteStreamPoll = 2 * time.Second
)

// the actions each phone state takes
var actionStates = map[string][]string{
	ActionSend:    {PhoneIdle, PhoneWorking, PhoneInput, PhoneAsleep},
	ActionStop:    {PhoneWorking},
	ActionApprove: {PhonePermission},
	ActionDeny:    {PhonePermission},
}

// agentORef is the agent's terminal block as an oref, "" for an agent with no block.
func agentORef(a Agent) string {
	if a.BlockId == "" {
		return ""
	}
	return "block:" + a.BlockId
}

// shownPermission is the id of the permission request the agent's terminal shows (the head of its block's queue), ""
// with none.
func shownPermission(a Agent) string {
	oref := agentORef(a)
	if oref == "" {
		return ""
	}
	if q := agentperm.GlobalRegistry.Snapshot(oref); len(q) > 0 {
		return q[0].Id
	}
	return ""
}

func chatAgent(a Agent, since int64) ChatAgent {
	state := PhoneState(a)
	permId := ""
	if state == PhonePermission {
		permId = shownPermission(a)
	}
	return ChatAgent{
		Tab:     a.TabId,
		Name:    a.Name,
		Project: a.Project,
		Runtime: a.Harness,
		State:   state,
		Since:   since,
		Line:    agentLine(a, state),
		ORef:    agentORef(a),
		PermId:  permId,
	}
}

// ListedAgent is one roster agent in the phone's project list.
type ListedAgent struct {
	Tab     string `json:"tab"`
	Name    string `json:"name"`
	Project string `json:"project"`
	Runtime string `json:"runtime"`
	State   string `json:"state"` // Phone* constants
	// Since is the agent's last status report (unix ms) while it waits or is idle, 0 while it works: a
	// working agent reports on every tool call, so its last report says nothing about how long it has run.
	Since int64  `json:"since"`
	Line  string `json:"line"`
	// Openable is whether a tap opens the agent: Openable passes for it.
	Openable bool `json:"openable"`
	// PermId is ChatAgent.PermId: the request the row's Approve and Deny answer.
	PermId string `json:"permid,omitempty"`
	// ORef is the agent's terminal block as an oref ("block:<id>", "" with no block), as ChatAgent.ORef is: the key
	// a waiting question is joined to the agent's row by.
	ORef string `json:"oref"`
}

// ListedRun is one run in the phone's Runs section: its live workers, which the phone only shows.
// NeedsYou is set when a worker is asking or needs approval or input, which only the desk can answer.
type ListedRun struct {
	Key      string         `json:"key"`
	Name     string         `json:"name"`
	NeedsYou bool           `json:"needsyou"`
	Workers  []RunWorkerRow `json:"workers"`
}

// RunWorkerRow is one worker of a ListedRun. Label is what the worker is for ("Review: <task>", the task's
// label, "Plan reviewer"), Line what it is doing; State and Since are an agent row's.
type RunWorkerRow struct {
	Tab   string `json:"tab"`
	Label string `json:"label"`
	State string `json:"state"` // Phone* constants
	Line  string `json:"line"`
	Since int64  `json:"since"`
}

// the order of a project's rows in the phone's list: what needs the owner first
var listedStateOrder = map[string]int{
	PhoneAsking: 0, PhonePermission: 1, PhoneInput: 2, PhoneWorking: 3, PhoneIdle: 4, PhoneAsleep: 5,
}

// replyLineMax is the longest idle line, in characters.
const replyLineMax = 160

// agentLive is whether the agent is listed: one asleep, or one whose session still runs, a claude session while the arc mod's control stream
// is open, any other harness until it reports its end. A session that exited to its shell leaves its tab
// open and is not listed.
func agentLive(a Agent) bool {
	return a.Asleep || !a.Status.Ended && !(a.Harness == harnessClaude && !a.HasStream)
}

// needsOwner is a state only the desk can answer: a question, an approval or another input.
func needsOwner(state string) bool {
	return state == PhoneAsking || state == PhonePermission || state == PhoneInput
}

// compareListed orders two rows of the list: by state, then the longest waiting first (a working row's
// Since is 0 and comes last), then by name. Agents asleep are the last to sleep first.
func compareListed(xState, yState string, xSince, ySince int64, xName, yName string) int {
	if d := listedStateOrder[xState] - listedStateOrder[yState]; d != 0 {
		return d
	}
	if xState == PhoneAsleep && yState == PhoneAsleep {
		xSince, ySince = ySince, xSince
	}
	if xSince != ySince {
		if xSince == 0 || (ySince != 0 && xSince > ySince) {
			return 1
		}
		return -1
	}
	return strings.Compare(xName, yName)
}

// runWorker is a RunWorkerRow with the agent's name, which orders it among its run's workers.
type runWorker struct {
	name string
	row  RunWorkerRow
}

type runGroup struct {
	key, name string
	workers   []runWorker
}

// BuildAgentList gives the live roster agents as the phone lists them, sorted by state, then the longest
// waiting first, then by name, and the runs their run workers belong to. A worker is never a row of its
// own: it is listed under its run, which has a row only while a worker is live, one asleep not counting.
func BuildAgentList(agents []Agent) ([]ListedAgent, []ListedRun) {
	out := make([]ListedAgent, 0, len(agents))
	groups := map[string]*runGroup{}
	for _, a := range agents {
		if !agentLive(a) || (a.Asleep && a.RunWorker) {
			continue
		}
		state := PhoneState(a)
		since := agentSince(a)
		if state == PhoneWorking {
			since = 0
		}
		line := listLine(a, state)
		if a.RunWorker {
			key := a.RunKey
			if key == "" {
				key = a.TabId // a worker no run names stands alone
			}
			g := groups[key]
			if g == nil {
				g = &runGroup{key: key}
				groups[key] = g
			}
			if g.name == "" {
				g.name = a.RunName
			}
			g.workers = append(g.workers, runWorker{name: a.Name, row: RunWorkerRow{
				Tab: a.TabId, Label: a.RunLine, State: state, Line: line, Since: since,
			}})
			continue
		}
		permId := ""
		if state == PhonePermission {
			permId = shownPermission(a)
		}
		out = append(out, ListedAgent{
			Tab:      a.TabId,
			Name:     a.Name,
			Project:  a.Project,
			Runtime:  a.Harness,
			State:    state,
			Since:    since,
			Line:     line,
			Openable: Openable(a) == nil,
			PermId:   permId,
			ORef:     agentORef(a),
		})
	}
	slices.SortStableFunc(out, func(x, y ListedAgent) int {
		return compareListed(x.State, y.State, x.Since, y.Since, x.Name, y.Name)
	})
	return out, listedRuns(groups)
}

// listedRuns turns the run groups into rows: a run that needs you first, then by name, then key.
func listedRuns(groups map[string]*runGroup) []ListedRun {
	runs := make([]ListedRun, 0, len(groups))
	for _, g := range groups {
		slices.SortStableFunc(g.workers, func(x, y runWorker) int {
			if d := compareListed(x.row.State, y.row.State, x.row.Since, y.row.Since, x.name, y.name); d != 0 {
				return d
			}
			return strings.Compare(x.row.Tab, y.row.Tab)
		})
		run := ListedRun{Key: g.key, Name: g.name, Workers: make([]RunWorkerRow, len(g.workers))}
		if run.Name == "" {
			run.Name = g.workers[0].name
		}
		for i, w := range g.workers {
			run.Workers[i] = w.row
			run.NeedsYou = run.NeedsYou || needsOwner(w.row.State)
		}
		runs = append(runs, run)
	}
	slices.SortFunc(runs, func(x, y ListedRun) int {
		if x.NeedsYou != y.NeedsYou {
			if x.NeedsYou {
				return -1
			}
			return 1
		}
		if d := strings.Compare(x.Name, y.Name); d != 0 {
			return d
		}
		return strings.Compare(x.Key, y.Key)
	})
	return runs
}

// remoteAgentList reads the roster for BuildList's rows and the Runs section; no roster hook lists none.
func remoteAgentList(ctx context.Context) ([]ListedAgent, []ListedRun, error) {
	if AgentsHook == nil {
		return []ListedAgent{}, []ListedRun{}, nil
	}
	agents, err := AgentsHook(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("read the agents: %w", err)
	}
	rows, runs := BuildAgentList(agents)
	return rows, runs, nil
}

// stateLine is the one-line summary a state carries by itself, "" for a state whose line is the
// transcript's last answer or that has none.
func stateLine(a Agent, state string) string {
	detail := a.Status.Detail
	switch state {
	case PhoneWorking:
		return capitalize(detail)
	case PhonePermission:
		if cmd, ok := strings.CutPrefix(detail, linePermissionCmdPrefix); ok {
			return "Wants to run: " + cmd
		}
		if detail == "" {
			return "Wants approval"
		}
		return "Wants approval: " + detail
	case PhoneAsking:
		// the open ask's first question when the roster carries it, else only that the agent asks
		if a.Ask != "" {
			return a.Ask
		}
		return lineAsking
	}
	return ""
}

// agentLine is an agent's line in its chat: its state line, else (idle, asleep or waiting for input) the first
// sentence of its last reply.
func agentLine(a Agent, state string) string {
	if line := stateLine(a, state); line != "" || state == PhoneWorking {
		return line
	}
	return replyLine(a)
}

// listLine is a listed agent's line: the same as its chat's, except that an agent waiting for
// input shows what its status says when it says anything.
func listLine(a Agent, state string) string {
	if state == PhoneInput {
		if detail := capitalize(strings.TrimSpace(a.Status.Detail)); detail != "" {
			return detail
		}
	}
	return agentLine(a, state)
}

// replyRead reads the last answer of the session at path; a var so a test counts the reads.
var replyRead = agentsessions.LastAnswer

// replyEntry is one transcript's idle line with the size and mod time of the file it was read from.
type replyEntry struct {
	size    int64
	mod     time.Time
	harness string
	line    string
}

// replyCacheMax bounds the cache: past it the cache starts over, which only costs a reread.
const replyCacheMax = 256

var (
	replyMu    sync.Mutex
	replyCache = map[string]replyEntry{}
)

func replyCacheReset() {
	replyMu.Lock()
	defer replyMu.Unlock()
	clear(replyCache)
}

// replyLine is the first sentence of the agent's last reply, "" when it has none. The line is cached by
// transcript path with the file's size and mod time, so the 10 s poll rereads a transcript only when it
// changed.
func replyLine(a Agent) string {
	if a.TranscriptPath == "" {
		return ""
	}
	fi, err := os.Stat(a.TranscriptPath)
	if err != nil {
		replyMu.Lock()
		delete(replyCache, a.TranscriptPath)
		replyMu.Unlock()
		return ""
	}
	replyMu.Lock()
	e, ok := replyCache[a.TranscriptPath]
	replyMu.Unlock()
	if ok && e.size == fi.Size() && e.mod.Equal(fi.ModTime()) && e.harness == a.Harness {
		return e.line
	}
	// read outside the lock: a transcript can be large, and two polls that both miss only read it twice
	answer, _ := replyRead(a.TranscriptPath, a.Harness)
	line := firstSentence(answer)
	replyMu.Lock()
	if len(replyCache) >= replyCacheMax {
		clear(replyCache)
	}
	replyCache[a.TranscriptPath] = replyEntry{size: fi.Size(), mod: fi.ModTime(), harness: a.Harness, line: line}
	replyMu.Unlock()
	return line
}

// firstSentence is the first sentence of the first non-empty line of text, at most replyLineMax characters.
func firstSentence(text string) string {
	for line := range strings.Lines(text) {
		if line = strings.TrimSpace(line); line != "" {
			return capChars(cutSentence(line), replyLineMax)
		}
	}
	return ""
}

// cutSentence ends the line at its first ".", "!" or "?" that is followed by a space or ends the line, so a
// file name (main.go) or a version (v1.2) does not end it, and neither does the number of a list item ("1.").
func cutSentence(line string) string {
	for i, r := range line {
		if r != '.' && r != '!' && r != '?' {
			continue
		}
		rest := line[i+1:]
		if next, _ := utf8.DecodeRuneInString(rest); rest != "" && !unicode.IsSpace(next) {
			continue
		}
		if r == '.' && strings.Trim(line[:i], "0123456789") == "" {
			continue
		}
		return line[:i+1]
	}
	return line
}

// capChars cuts s to at most n characters, the last of a cut one an ellipsis.
func capChars(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return strings.TrimRight(string([]rune(s)[:n-1]), " \t") + "…"
}

func capitalize(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	if n == 0 {
		return s
	}
	return string(unicode.ToUpper(r)) + s[n:]
}

// remoteAct re-reads the agent's state at request time, so a press made stale by the desk is refused
// before anything is typed.
func remoteAct(ctx context.Context, tab string, act AgentAction) error {
	a, _, err := lookupAgent(ctx, tab)
	if err != nil {
		return err
	}
	allowed, ok := actionStates[act.Kind]
	if !ok {
		return fmt.Errorf("unknown action %q", act.Kind)
	}
	if state := PhoneState(a); !slices.Contains(allowed, state) {
		return fmt.Errorf("%w: it is %s", ErrWrongState, state)
	}
	return remoteTypeAct(ctx, a, act)
}

// remoteTypeAct types what the action is into the agent's terminal.
func remoteTypeAct(ctx context.Context, a Agent, act AgentAction) error {
	switch act.Kind {
	case ActionSend:
		return sendMessage(ctx, a, act.Text)
	case ActionStop:
		return typeKeys(a.BlockId, keyEsc)
	case ActionApprove:
		return answerPermission(ctx, a, act, true)
	}
	// deny: the answer types Esc, which picks the menu's "No, and tell Claude what to do differently"
	if err := answerPermission(ctx, a, act, false); err != nil || act.Text == "" {
		return err
	}
	time.Sleep(agentask.KeystrokeDelay)
	return typeMessage(a.BlockId, act.Text)
}

// answerPermission answers the permission request the phone showed, by its id, through the desk's own answer
// (PermissionAnswerHook): only while it is the prompt the terminal shows, so a tap made stale by a newer prompt is
// refused instead of answering that one. A request with no id (none was queued, or an older page sent none) is
// answered at the desk.
func answerPermission(ctx context.Context, a Agent, act AgentAction, allow bool) error {
	if act.PermId == "" || PermissionAnswerHook == nil || a.BlockId == "" {
		return fmt.Errorf("%w: answer this one at the desk", ErrWrongState)
	}
	err := PermissionAnswerHook(ctx, "block:"+a.BlockId, act.PermId, allow)
	if errors.Is(err, agentperm.ErrNotPending) {
		return fmt.Errorf("%w: that prompt was already answered", ErrWrongState)
	}
	return err
}

// remoteSendTimeout bounds one send: a wake waits up to a minute for the agent to report in.
const remoteSendTimeout = 90 * time.Second

// sendMessage gives the agent the person's text. It goes through the desk's own delivery (SendHook), which leaves a
// draft at the desk alone and wakes an agent that sleeps. A slash or ! command to an agent that is awake is typed: only
// its terminal runs one. The send outlives the request, since a phone that locks mid-wake must not leave the agent
// awake with nothing to do; what the desk refuses wraps ErrWrongState with its reason.
func sendMessage(ctx context.Context, a Agent, text string) error {
	command := strings.HasPrefix(text, "/") || strings.HasPrefix(text, "!")
	if SendHook == nil || (command && !a.Asleep) {
		if a.Asleep {
			return errors.New("this computer cannot wake an agent")
		}
		return typeMessage(a.BlockId, text)
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), remoteSendTimeout)
	defer cancel()
	if err := SendHook(ctx, a.TabId, text); err != nil {
		return fmt.Errorf("%w: %s", ErrWrongState, err)
	}
	return nil
}

// typeMessage pastes the text bracketed, so a multi-line message stays one message, then submits it.
func typeMessage(blockId, text string) error {
	if err := typeKeys(blockId, keyPasteStart+text+keyPasteEnd); err != nil {
		return err
	}
	time.Sleep(agentask.KeystrokeDelay)
	return typeKeys(blockId, keyEnter)
}

func typeKeys(blockId, keys string) error {
	if err := remoteSendInput(blockId, &blockcontroller.BlockInputUnion{InputData: []byte(keys)}); err != nil {
		return fmt.Errorf("type into the agent's terminal: %w", err)
	}
	return nil
}

// streamKey is what a ChatAgent is built from, so the poll re-reads the last answer only when a new
// status report arrived rather than on every tick.
type streamKey struct {
	name, project, state, detail, path, perm string
	since, ts                                int64
}

func streamKeyOf(a Agent, since int64) streamKey {
	return streamKey{a.Name, a.Project, PhoneState(a), a.Status.Detail, a.TranscriptPath, shownPermission(a), since, a.Status.Ts}
}

// agentMissing is whether err (lookupAgent's) says the tab has no agent to drive, rather than that the roster could not
// be read.
func agentMissing(err error) bool {
	var gone *GoneError
	return errors.As(err, &gone) || errors.Is(err, ErrWrongState)
}

// waitAgent is lookupAgent, asked again every poll while the agent is missing, for handAwayGraceMs at most.
func waitAgent(ctx context.Context, tab string) (Agent, int64, error) {
	start := handNow()
	for {
		a, since, err := lookupAgent(ctx, tab)
		if !agentMissing(err) {
			return a, since, err
		}
		if handNow()-start >= handAwayGraceMs {
			return Agent{}, 0, &GoneError{Reason: EndExited}
		}
		select {
		case <-ctx.Done():
			return Agent{}, 0, ctx.Err()
		case <-time.After(remoteStreamPoll):
		}
	}
}

// remoteStream sends the agent, then its transcript backlog and appends beside a state poll that sends the
// agent on each change. from is the byte offset a reconnecting page last saw (its Last-Event-ID), or -1 for
// the last 200 lines. It returns a *GoneError once the agent has been missing for longer than handAwayGraceMs, so one
// that drops out for a moment, or whose tab is still starting, keeps its chat, and nil when ctx ends; it never returns
// while the tail is still running.
func remoteStream(ctx context.Context, tab string, from int64, sink StreamSink) error {
	a, since, err := waitAgent(ctx, tab)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	if err := sink.Agent(chatAgent(a, since)); err != nil {
		return err
	}
	key := streamKeyOf(a, since)
	tailDone := make(chan error, 1)
	tailing := false
	defer func() {
		if tailing {
			cancel()
			<-tailDone
		}
	}()
	poll := time.NewTicker(remoteStreamPoll)
	defer poll.Stop()
	away := int64(0) // since when the agent has been missing, 0 while it is there
	for {
		// a path that appears after the hand-over (a session not yet written) starts the tail then
		if !tailing && a.TranscriptPath != "" && TranscriptHook != nil {
			tailing = true
			path := a.TranscriptPath
			go func() { tailDone <- TranscriptHook(ctx, path, from, sink.Lines) }()
		}
		select {
		case <-ctx.Done():
			return nil
		case err := <-tailDone:
			tailing = false
			if err == nil || ctx.Err() != nil {
				return nil
			}
			return fmt.Errorf("tail the transcript of tab %s: %w", tab, err)
		case <-poll.C:
			next, nextSince, err := lookupAgent(ctx, tab)
			if ctx.Err() != nil {
				return nil
			}
			if agentMissing(err) {
				if away == 0 {
					away = handNow()
				}
				if handNow()-away >= handAwayGraceMs {
					return &GoneError{Reason: EndExited}
				}
				continue
			}
			if err != nil {
				log.Printf("remote mode: stream of tab %s: %v\n", tab, err)
				continue
			}
			away = 0
			a = next
			if k := streamKeyOf(a, nextSince); k != key {
				key = k
				if err := sink.Agent(chatAgent(a, nextSince)); err != nil {
					return err
				}
			}
		}
	}
}
