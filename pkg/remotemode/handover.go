// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"fmt"
	"log"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Agent is one roster agent as the phone sees it. Status is the hook's raw status, since the roster's
// own state folds waiting into idle.
type Agent struct {
	TabId, BlockId, Name, Project, Harness, TranscriptPath string
	Status                                                 baseds.AgentStatusData
	OpenAsk                                                bool
	// Cwd is the folder the agent works in, "" while it is not known.
	Cwd string
	// Asleep is an agent put to sleep: its process is gone and its conversation resumes on a wake. SleptAt is when.
	Asleep    bool
	SleptAt   int64
	HasStream bool // the arc mod's control stream is open (claude's liveness)
	RunWorker bool
	// RunKey is the group a run worker lists under, RunName the run's name and RunLine the worker's own
	// line ("Review: <task>", the task's label, "Plan reviewer"); all three are "" for an agent no run
	// started.
	RunKey, RunName, RunLine string
	// Ask is the text of the open ask's first question, "" with no ask open.
	Ask string
}

// AgentsHook, TranscriptHook and TranscriptPageHook are set by wshserver, which owns the roster and the
// transcript reader and imports this package. A nil AgentsHook means no agents, so Hand refuses.
//
// TranscriptHook streams the transcript at path into send: first a backlog chunk (Backlog true), then one
// chunk per batch appended. A from below 0 makes the backlog the last 200 lines; otherwise it is the lines
// from byte offset from on. It returns the first error from send or the stream, and nil once ctx is done.
//
// TranscriptPageHook gives the page of up to maxLines complete lines that ends at byte offset before,
// with Cursor the offset of its first line (0 at the file's start).
var (
	AgentsHook         func(ctx context.Context) ([]Agent, error)
	TranscriptHook     func(ctx context.Context, path string, from int64, send func(TranscriptChunk) error) error
	TranscriptPageHook func(path string, before int64, maxLines int) (TranscriptChunk, error)
	// SendHook hands the person's text to the agent in tab as the desk's Chat does, waking one that sleeps first.
	SendHook func(ctx context.Context, tab, text string) error
	// PermissionAnswerHook answers the permission request id of the block oref, allowing its first option or
	// denying it, as the chat's card does; agentperm.ErrNotPending when it is not the prompt the terminal shows.
	PermissionAnswerHook func(ctx context.Context, oref, id string, allow bool) error
)

// EndExited is why a tab has no agent the phone can open: it exited, or its tab was closed.
const EndExited = "exited"

// the phone's states (decision 6 of the plan): the hook's waiting split into a permission prompt and
// any other input
const (
	PhoneWorking    = "working"
	PhoneIdle       = "idle"
	PhonePermission = "permission"
	PhoneInput      = "input"
	PhoneAsking     = "asking"
	PhoneAsleep     = "asleep"
)

const (
	harnessClaude = "claude"
	harnessPi     = "pi"

	// Claude Code's notification_type for a tool permission menu
	notificationPermissionPrompt = "permission_prompt"

	// bounds the roster read behind Status, which has no caller context
	handStatusTimeout = 5 * time.Second
)

// handAwayGraceMs is how long a handed-over tab may fail the roster or eligibility check before its
// hand-over ends as exited. A live claude session was once dropped on a single failed check and was
// eligible again moments later. A var so tests can end a hand-over at once.
var handAwayGraceMs int64 = 15_000

// GoneError is a tab with no agent the phone can open, with why.
type GoneError struct{ Reason string }

func (e *GoneError) Error() string {
	return fmt.Sprintf("the agent is gone (%s)", e.Reason)
}

// handover is one handed-over tab: since when it has failed the check, 0 while it passes.
type handover struct {
	awaySince int64
}

var (
	// handMu guards the hand-overs, and is never held across a hook call
	handMu sync.Mutex
	handed = map[string]*handover{}

	handNow = func() int64 { return time.Now().UnixMilli() }
)

// Openable is the one rule for what the phone can open and drive: a claude or pi session no run started, in a
// terminal block, that is live or asleep.
func Openable(a Agent) error {
	if a.Asleep && !a.RunWorker && a.BlockId != "" && (a.Harness == harnessClaude || a.Harness == harnessPi) {
		return nil
	}
	return Eligible(a)
}

// Eligible is the one rule for what can be handed to the phone from the desk: a live claude or pi session in a
// terminal block that no run started.
func Eligible(a Agent) error {
	if a.RunWorker {
		return fmt.Errorf("%s is a run worker: only a plain agent or a run's lead can be handed to the phone", a.label())
	}
	if a.BlockId == "" {
		return fmt.Errorf("%s has no terminal block to type into", a.label())
	}
	switch a.Harness {
	case harnessClaude:
		if !a.HasStream {
			return fmt.Errorf("%s has exited to its shell: claude is no longer running there", a.label())
		}
	case harnessPi:
		if a.Status.Ended {
			return fmt.Errorf("%s has exited to its shell: pi is no longer running there", a.label())
		}
	default:
		return fmt.Errorf("%s runs %q: only claude and pi agents can be handed to the phone", a.label(), a.Harness)
	}
	return nil
}

func (a Agent) label() string {
	if a.Name != "" {
		return fmt.Sprintf("%q (tab %s)", a.Name, a.TabId)
	}
	return "tab " + a.TabId
}

// PhoneState is the agent's state as the phone words it. A prompt queued in agentperm is a permission wait whichever
// hook reported it: Claude Code's PermissionRequest hook reports waiting with no notification type.
func PhoneState(a Agent) string {
	if a.Asleep {
		return PhoneAsleep
	}
	if a.OpenAsk || a.Status.State == baseds.AgentState_Asking {
		return PhoneAsking
	}
	switch a.Status.State {
	case baseds.AgentState_Waiting:
		if a.Status.Hook == baseds.AgentHook_Notification && a.Status.NotificationType == notificationPermissionPrompt {
			return PhonePermission
		}
		if shownPermission(a) != "" {
			return PhonePermission
		}
		return PhoneInput
	case baseds.AgentState_Working:
		return PhoneWorking
	default:
		return PhoneIdle
	}
}

// Hand turns remote mode on and hands the agent over, but only once the agent is eligible, so a refused
// hand-over starts nothing; when turning on fails nothing is handed.
func Hand(ctx context.Context, data wshrpc.CommandRemoteHandData) (*wshrpc.RemoteStatusData, error) {
	agents, err := handAgents(ctx)
	if err != nil {
		return nil, err
	}
	a, err := handResolve(agents, data)
	if err != nil {
		return nil, err
	}
	if err := Eligible(a); err != nil {
		return nil, err
	}
	remoteMu.Lock()
	err = remoteStartLocked()
	if err == nil {
		handAdd(a)
	}
	publishStatus()
	remoteMu.Unlock()
	if err != nil {
		return nil, err
	}
	return Status(), nil
}

// TakeBack returns a handed-over agent to the desk; remote mode stays on.
func TakeBack(ctx context.Context, data wshrpc.CommandRemoteHandData) (*wshrpc.RemoteStatusData, error) {
	agents, err := handAgents(ctx)
	if err != nil {
		return nil, err
	}
	a, err := handResolve(agents, data)
	if err != nil {
		return nil, err
	}
	handMu.Lock()
	_, ok := handed[a.TabId]
	delete(handed, a.TabId)
	handMu.Unlock()
	if !ok {
		return nil, fmt.Errorf("%s is not handed to the phone", a.label())
	}
	publishStatus()
	return Status(), nil
}

// lookupAgent gives the agent in tab when the phone can open it, and when it entered its state. A tab the roster does
// not list is a *GoneError; one it lists that cannot be driven right now (its control stream dropped, it exited to its
// shell) wraps ErrWrongState, since a live session can fail the check for a moment.
func lookupAgent(ctx context.Context, tab string) (Agent, int64, error) {
	agents, err := handAgents(ctx)
	if err != nil {
		return Agent{}, 0, err
	}
	for _, a := range agents {
		if a.TabId != tab {
			continue
		}
		if err := Openable(a); err != nil {
			return Agent{}, 0, fmt.Errorf("%w: %s", ErrWrongState, err)
		}
		return a, agentSince(a), nil
	}
	return Agent{}, 0, &GoneError{Reason: EndExited}
}

// agentSince is since when the agent waits in the state it shows: its sleep, else its last status report. 0 for one that
// works, whose reports keep coming.
func agentSince(a Agent) int64 {
	switch {
	case a.Asleep:
		return a.SleptAt
	case PhoneState(a) == PhoneWorking:
		return 0
	}
	return a.Status.Ts
}

// handPrune drops every hand-over whose agent has failed the eligibility check for longer than handAwayGraceMs, and
// returns the tabs still handed over, sorted.
func handPrune(ctx context.Context) ([]string, error) {
	handMu.Lock()
	empty := len(handed) == 0
	handMu.Unlock()
	if empty {
		return nil, nil
	}
	agents, err := handAgents(ctx)
	if err != nil {
		return nil, err
	}
	byTab := make(map[string]Agent, len(agents))
	for _, a := range agents {
		byTab[a.TabId] = a
	}
	now := handNow()
	handMu.Lock()
	defer handMu.Unlock()
	for tab, h := range handed {
		a, ok := byTab[tab]
		why := handAwayReason(a, ok)
		switch {
		case why == "" && h.awaySince != 0:
			log.Printf("remote mode: hand-over of tab %s: the agent is back after %dms\n", tab, now-h.awaySince)
			h.awaySince = 0
		case why == "":
		case h.awaySince == 0 && handAwayGraceMs > 0:
			h.awaySince = now
			log.Printf("remote mode: hand-over of tab %s: %s; it ends unless the agent is back within %dms\n", tab, why, handAwayGraceMs)
		case now-h.awaySince >= handAwayGraceMs:
			log.Printf("remote mode: hand-over of tab %s ended: %s\n", tab, why)
			delete(handed, tab)
		}
	}
	return slices.Sorted(maps.Keys(handed)), nil
}

// handAwayReason says why a handed-over tab fails the check, "" when it passes.
func handAwayReason(a Agent, inRoster bool) string {
	if !inRoster {
		return "its tab left the agent roster"
	}
	if err := Eligible(a); err != nil {
		return err.Error()
	}
	return ""
}

// handStatusTabs is Status's view of the hand-overs: pruned silently, since Status runs inside
// publishStatus. When the roster cannot be read, the set stands as it is.
func handStatusTabs() []string {
	ctx, cancel := context.WithTimeout(context.Background(), handStatusTimeout)
	defer cancel()
	tabs, err := handPrune(ctx)
	if err != nil {
		handMu.Lock()
		defer handMu.Unlock()
		return slices.Sorted(maps.Keys(handed))
	}
	return tabs
}

func handAdd(a Agent) {
	handMu.Lock()
	defer handMu.Unlock()
	handed[a.TabId] = &handover{}
}

// handClearOff ends every hand-over.
func handClearOff() {
	handMu.Lock()
	defer handMu.Unlock()
	handed = map[string]*handover{}
}

func handAgents(ctx context.Context) ([]Agent, error) {
	if AgentsHook == nil {
		return nil, nil
	}
	agents, err := AgentsHook(ctx)
	if err != nil {
		return nil, fmt.Errorf("read the agent roster: %w", err)
	}
	return agents, nil
}

// handResolve finds a tab by id or unique prefix; a prefix several tabs share narrows to the eligible
// ones. An empty tab means the agent whose block FromORef names.
func handResolve(agents []Agent, data wshrpc.CommandRemoteHandData) (Agent, error) {
	if tab := strings.TrimSpace(data.Tab); tab != "" {
		return handResolvePrefix(agents, tab)
	}
	if data.FromORef == "" {
		return Agent{}, errors.New("name an agent's tab: there is no calling terminal to hand over")
	}
	o, err := waveobj.ParseORef(data.FromORef)
	if err != nil || o.OType != waveobj.OType_Block {
		return Agent{}, fmt.Errorf("the calling terminal %q is not a block", data.FromORef)
	}
	for _, a := range agents {
		if a.BlockId == o.OID {
			return a, nil
		}
	}
	return Agent{}, errors.New("no agent runs in this terminal: name an agent's tab")
}

func handResolvePrefix(agents []Agent, tab string) (Agent, error) {
	var matches []Agent
	for _, a := range agents {
		if a.TabId == tab {
			return a, nil
		}
		if strings.HasPrefix(a.TabId, tab) {
			matches = append(matches, a)
		}
	}
	if len(matches) > 1 {
		if eligible := slices.DeleteFunc(slices.Clone(matches), func(a Agent) bool { return Eligible(a) != nil }); len(eligible) > 0 {
			matches = eligible
		}
	}
	switch len(matches) {
	case 0:
		return Agent{}, fmt.Errorf("no agent tab matches %q", tab)
	case 1:
		return matches[0], nil
	}
	ids := make([]string, len(matches))
	for i, a := range matches {
		ids[i] = a.TabId
	}
	return Agent{}, fmt.Errorf("tab %q is ambiguous, it matches %s", tab, strings.Join(ids, ", "))
}
