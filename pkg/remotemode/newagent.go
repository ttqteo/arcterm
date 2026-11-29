// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"fmt"
	"math"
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
