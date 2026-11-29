// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
)

// ProjectChoice is one project the phone's New agent sheet lists. LastActive is unix ms; Model is the id of
// the model the project starts with, "" for claude's own default.
type ProjectChoice struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	LastActive int64  `json:"lastactive"`
	Model      string `json:"model"`
}

// ModelChoice is one model the sheet offers.
type ModelChoice struct {
	Id    string `json:"id"`
	Label string `json:"label"`
}

// NewAgentOptions is what the New agent sheet is drawn from: the projects it lists, the models it offers and
// the quota line ("" when there is none to say).
type NewAgentOptions struct {
	Projects []ProjectChoice `json:"projects"`
	Models   []ModelChoice   `json:"models"`
	Quota    string          `json:"quota"`
}

// NewAgentRequest is the phone's ask to start an agent. Path is one of the listed projects' paths, Goal the
// agent's first prompt, and Model a listed model's id or "" for the project's default.
type NewAgentRequest struct {
	Path  string `json:"path"`
	Goal  string `json:"goal"`
	Model string `json:"model"`
}

// NewAgentResult is the new agent's tab and whether the phone has taken it. Reason says why it has not, and
// is left out when it has.
type NewAgentResult struct {
	Tab    string `json:"tab"`
	Taken  bool   `json:"taken"`
	Reason string `json:"reason,omitempty"`
}

// ErrNewAgentInput is a request the phone got wrong (a blank goal, a path or model the sheet did not list,
// a goal over the limit), wrapped with what is wrong; the route answers it 400. Any other error from a
// create is a failed create, answered 500 with the error's text as the reason.
var ErrNewAgentInput = errors.New("the new agent request is not valid")

// ProjectsHook and NewAgentHook are set by wshserver, which owns the project store, the model catalog and the
// tab that starts the agent, and imports this package. A nil hook is a computer that cannot: its route
// answers 501.
//
// ProjectsHook reads what the sheet lists. NewAgentHook starts the agent and returns its tab; projectName is
// the listed project's name for req.Path.
var (
	ProjectsHook func(ctx context.Context) (NewAgentOptions, error)
	NewAgentHook func(ctx context.Context, req NewAgentRequest, projectName string) (tab string, err error)
)

// newAgentMaxGoalBytes is the longest goal a create takes: the goal goes on claude's command line, whose Windows
// limit pkg/jarvis's maxInlinePromptBytes (the same 16 KiB) keeps room under, and claude titles the session from it.
const newAgentMaxGoalBytes = 16 * 1024

// the wait for a new agent's tab to be takeable: claude's control stream opens a few seconds after its tab does,
// and the take is tried every poll until then. Vars so tests shorten them.
var (
	newAgentTakeWait = 60 * time.Second
	newAgentTakePoll = time.Second
)

// newAgentStarting is the reason a new agent's tab gives while the roster does not list it yet.
const newAgentStarting = "it is still starting"

// remoteProjects is Deps.Projects: what the New agent sheet lists, from wshserver's hook. With no hook the
// computer cannot start an agent, and the failure tells the page so.
func remoteProjects(ctx context.Context) (NewAgentOptions, error) {
	if ProjectsHook == nil {
		return NewAgentOptions{}, errors.New("this computer cannot list projects")
	}
	return ProjectsHook(ctx)
}

// remoteNewAgent is Deps.NewAgent: it starts an agent in a project the sheet lists, then takes it to the phone
// the way a tap on its row would and marks the take acted on, since the person asked for this agent: leaving its
// chat must not give it back to the desk.
//
// A path or model that GET /api/projects did not list is refused with ErrNewAgentInput before anything starts, so
// the phone cannot start an agent in an arbitrary folder. Any other error is a failed create, and nothing is
// taken. Once the tab exists the create is never run again: a tab that does not become takeable inside the wait
// still answers with its tab and why, so the phone opens it instead of starting a second agent on the same
// checkout.
func remoteNewAgent(ctx context.Context, req NewAgentRequest) (NewAgentResult, error) {
	if ProjectsHook == nil || NewAgentHook == nil {
		return NewAgentResult{}, errors.New("this computer cannot start an agent")
	}
	opts, err := ProjectsHook(ctx)
	if err != nil {
		return NewAgentResult{}, fmt.Errorf("read the projects: %w", err)
	}
	i := slices.IndexFunc(opts.Projects, func(p ProjectChoice) bool { return p.Path == req.Path })
	if i < 0 {
		return NewAgentResult{}, fmt.Errorf("%w: %q is not one of the listed projects", ErrNewAgentInput, req.Path)
	}
	if req.Model != "" && !slices.ContainsFunc(opts.Models, func(m ModelChoice) bool { return m.Id == req.Model }) {
		return NewAgentResult{}, fmt.Errorf("%w: %q is not one of the listed models", ErrNewAgentInput, req.Model)
	}
	tab, err := NewAgentHook(ctx, req, opts.Projects[i].Name)
	if err != nil {
		return NewAgentResult{}, err
	}
	return newAgentTake(ctx, tab), nil
}

// newAgentTake tries to take the new tab at once and then every newAgentTakePoll until newAgentTakeWait is up.
// A refusal is waited out, since a fresh tab is not in the roster or has no control stream for a few seconds; any
// other failure (the roster cannot be read) ends the wait with its text, and so does ctx.
func newAgentTake(ctx context.Context, tab string) NewAgentResult {
	res := NewAgentResult{Tab: tab, Reason: newAgentStarting}
	deadline := time.NewTimer(newAgentTakeWait)
	defer deadline.Stop()
	poll := time.NewTicker(newAgentTakePoll)
	defer poll.Stop()
	for {
		err := remoteTake(ctx, tab)
		switch {
		case err == nil:
			handMarkActed(tab)
			return NewAgentResult{Tab: tab, Taken: true}
		case !errors.Is(err, ErrRefused):
			res.Reason = err.Error()
			return res
		}
		// a tab just made may not be in the roster yet, so that refusal keeps the "still starting" reason
		if _, reason, _ := strings.Cut(err.Error(), ErrRefused.Error()+": "); reason != takeTabGone {
			res.Reason = reason
		}
		select {
		case <-ctx.Done():
			return res
		case <-deadline.C:
			return res
		case <-poll.C:
		}
	}
}

// newAgentQuotaMinPct is the 5-hour window's use at which the sheet starts saying so.
const newAgentQuotaMinPct = 70

// NewAgentQuotaLine is the sheet's quota line: the 5-hour window's use and when it resets, shown from 70%
// used on while the reset is ahead, "" otherwise. fiveHourPct is the use as 0-100 (not 0-1) and reset an
// epoch in seconds, both as claudequota.Quota gives them; a nil one, a use under 70, or a reset that is not
// after now gives "". The time is shown in loc, or in now's zone when loc is nil. It is information only:
// the agent starts either way.
func NewAgentQuotaLine(fiveHourPct *float64, reset *int64, now time.Time, loc *time.Location) string {
	if fiveHourPct == nil || reset == nil || *fiveHourPct < newAgentQuotaMinPct || *reset <= now.Unix() {
		return ""
	}
	if loc == nil {
		loc = now.Location()
	}
	at := time.Unix(*reset, 0).In(loc)
	return fmt.Sprintf("5-hour window %d%% used, resets at %s. This agent starts anyway.",
		int(math.Round(*fiveHourPct)), at.Format("15:04"))
}
