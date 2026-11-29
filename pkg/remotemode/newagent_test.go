// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestNewAgentQuotaLine(t *testing.T) {
	loc := time.FixedZone("test", 7*3600)
	now := time.Date(2026, 11, 29, 15, 0, 0, 0, loc)
	reset := time.Date(2026, 11, 29, 18, 40, 0, 0, loc).Unix() // epoch seconds, as claudequota gives it
	f := func(v float64) *float64 { return &v }
	r := func(v int64) *int64 { return &v }
	const tail = " This agent starts anyway."
	cases := []struct {
		name  string
		pct   *float64
		reset *int64
		loc   *time.Location
		want  string
	}{
		{"69 percent is under the line", f(69), r(reset), loc, ""},
		{"just under 70 is under the line", f(69.99), r(reset), loc, ""},
		{"70 percent shows", f(70), r(reset), loc, "5-hour window 70% used, resets at 18:40." + tail},
		{"72.4 rounds down", f(72.4), r(reset), loc, "5-hour window 72% used, resets at 18:40." + tail},
		{"90 percent shows", f(90), r(reset), loc, "5-hour window 90% used, resets at 18:40." + tail},
		{"99.6 rounds up to 100", f(99.6), r(reset), loc, "5-hour window 100% used, resets at 18:40." + tail},
		{"the reset is shown in the given zone", f(90), r(reset), time.UTC, "5-hour window 90% used, resets at 11:40." + tail},
		{"a past reset says nothing", f(90), r(now.Unix() - 60), loc, ""},
		{"a reset that is now is not ahead", f(90), r(now.Unix()), loc, ""},
		{"a reset one second ahead shows", f(90), r(now.Unix() + 1), loc, "5-hour window 90% used, resets at 15:00." + tail},
		{"no percentage", nil, r(reset), loc, ""},
		{"no reset", f(90), nil, loc, ""},
		{"no input at all", nil, nil, loc, ""},
	}
	for _, c := range cases {
		if got := NewAgentQuotaLine(c.pct, c.reset, now, c.loc); got != c.want {
			t.Errorf("%s: NewAgentQuotaLine = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestNewAgentQuotaLineWithNoZoneUsesNowsZone(t *testing.T) {
	loc := time.FixedZone("test", -5*3600)
	now := time.Date(2026, 11, 29, 8, 0, 0, 0, loc)
	reset := time.Date(2026, 11, 29, 10, 15, 0, 0, loc).Unix()
	pct := 80.0
	want := "5-hour window 80% used, resets at 10:15. This agent starts anyway."
	if got := NewAgentQuotaLine(&pct, &reset, now, nil); got != want {
		t.Errorf("NewAgentQuotaLine with a nil zone = %q, want %q", got, want)
	}
}

func TestNewAgentWireShapes(t *testing.T) {
	opts := NewAgentOptions{
		Projects: []ProjectChoice{{Name: "waveterm", Path: `D:\work\arcterm`, LastActive: 1764400000000, Model: "opus"}},
		Models:   []ModelChoice{{Id: "opus", Label: "Opus"}},
		Quota:    "",
	}
	want := `{"projects":[{"name":"waveterm","path":"D:\\work\\arcterm","lastactive":1764400000000,"model":"opus"}],"models":[{"id":"opus","label":"Opus"}],"quota":""}`
	got, err := json.Marshal(opts)
	if err != nil || string(got) != want {
		t.Errorf("NewAgentOptions JSON = %s (%v), want %s", got, err, want)
	}

	var req NewAgentRequest
	if err := json.Unmarshal([]byte(`{"path":"D:\\p","goal":"fix it","model":"opus"}`), &req); err != nil {
		t.Fatal(err)
	}
	if req != (NewAgentRequest{Path: `D:\p`, Goal: "fix it", Model: "opus"}) {
		t.Errorf("NewAgentRequest = %+v", req)
	}

	taken, _ := json.Marshal(NewAgentResult{Tab: "tab-n", Taken: true})
	if string(taken) != `{"tab":"tab-n","taken":true}` {
		t.Errorf("a taken result omits the reason: %s", taken)
	}
	notTaken, _ := json.Marshal(NewAgentResult{Tab: "tab-n", Reason: "it is still starting"})
	if string(notTaken) != `{"tab":"tab-n","taken":false,"reason":"it is still starting"}` {
		t.Errorf("a result that was not taken carries the reason: %s", notTaken)
	}
}

func TestNewAgentInputErrorIsTold(t *testing.T) {
	err := fmt.Errorf("%w: the goal is blank", ErrNewAgentInput)
	if !errors.Is(err, ErrNewAgentInput) {
		t.Errorf("a wrapped ErrNewAgentInput must match errors.Is: %v", err)
	}
	if errors.Is(errors.New("the tab could not be made"), ErrNewAgentInput) {
		t.Error("any other error is a failed create, not a bad request")
	}
}

// the hooks wshserver sets and the deps Task 3 wires them into, with the signatures later tasks build on
var (
	_ func(context.Context) (NewAgentOptions, error)                 = ProjectsHook
	_ func(context.Context, NewAgentRequest, string) (string, error) = NewAgentHook
	_ func(context.Context) (NewAgentOptions, error)                 = Deps{}.Projects
	_ func(context.Context, NewAgentRequest) (NewAgentResult, error) = Deps{}.NewAgent
)
