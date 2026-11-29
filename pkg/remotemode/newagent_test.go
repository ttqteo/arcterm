// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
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

// newAgentFake is what wshserver would give the hooks: the projects and models the sheet lists, and a create
// that records its calls and, with onCreate, edits the roster the way the new tab's claude would come up.
type newAgentFake struct {
	mu          sync.Mutex
	options     NewAgentOptions
	optionsErr  error
	optionCalls int
	createErr   error
	tab         string
	creates     []newAgentCreate
	onCreate    func(tab string)
}

type newAgentCreate struct {
	req         NewAgentRequest
	projectName string
}

func (f *newAgentFake) createCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.creates)
}

func newAgentTestOptions() NewAgentOptions {
	return NewAgentOptions{
		Projects: []ProjectChoice{
			{Name: "arcterm", Path: `D:\work\arcterm`, LastActive: 1764400000000, Model: "opus"},
			{Name: "notes", Path: `D:\work\notes`, LastActive: 1764300000000},
		},
		Models: []ModelChoice{{Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}},
	}
}

// newAgentTestEnv installs the hooks over a scripted roster and shortens the take wait; it restores all of it
// when the test ends. The roster starts with agents.
func newAgentTestEnv(t *testing.T, agents ...Agent) (*newAgentFake, *handTestRoster) {
	t.Helper()
	_, roster := handTestEnv(t, agents...)
	f := &newAgentFake{options: newAgentTestOptions(), tab: "t-new"}
	prevProjects, prevNew := ProjectsHook, NewAgentHook
	prevWait, prevPoll := newAgentTakeWait, newAgentTakePoll
	ProjectsHook = func(context.Context) (NewAgentOptions, error) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.optionCalls++
		return f.options, f.optionsErr
	}
	NewAgentHook = func(_ context.Context, req NewAgentRequest, projectName string) (string, error) {
		f.mu.Lock()
		f.creates = append(f.creates, newAgentCreate{req, projectName})
		err, tab, on := f.createErr, f.tab, f.onCreate
		f.mu.Unlock()
		if err != nil {
			return "", err
		}
		if on != nil {
			on(tab)
		}
		return tab, nil
	}
	newAgentTakeWait, newAgentTakePoll = 2*time.Second, 5*time.Millisecond
	t.Cleanup(func() {
		ProjectsHook, NewAgentHook = prevProjects, prevNew
		newAgentTakeWait, newAgentTakePoll = prevWait, prevPoll
	})
	return f, roster
}

func TestRemoteNewAgentStartsAndTakesAListedProject(t *testing.T) {
	ctx := context.Background()
	f, roster := newAgentTestEnv(t)
	f.onCreate = func(tab string) { roster.set(handTestClaude(tab)) }
	req := NewAgentRequest{Path: `D:\work\arcterm`, Goal: "fix the flaky test", Model: "sonnet"}

	got, err := remoteNewAgent(ctx, req)
	if err != nil {
		t.Fatalf("remoteNewAgent: %v", err)
	}
	if got != (NewAgentResult{Tab: "t-new", Taken: true}) {
		t.Errorf("result = %+v, want t-new taken with no reason", got)
	}
	if want := []newAgentCreate{{req, "arcterm"}}; !slices.Equal(f.creates, want) {
		t.Errorf("create calls = %+v, want %+v: one, with the listed project's name", f.creates, want)
	}
	if phone, acted, ok := takeTestFlags("t-new"); !ok || !phone || !acted {
		t.Errorf("t-new flags = phone %v, acted %v, handed %v; want a phone take already acted on", phone, acted, ok)
	}
	// leaving the chat does not hand the new agent back: the person asked for it, so it is theirs
	if err := remoteRelease(ctx, "t-new"); err != nil {
		t.Fatal(err)
	}
	if h := takeTestHanded(t); !slices.Equal(h, []string{"t-new"}) {
		t.Errorf("handed after a release = %v, want [t-new]", h)
	}
}

func TestRemoteNewAgentAllowsTheProjectDefaultModel(t *testing.T) {
	f, roster := newAgentTestEnv(t)
	f.onCreate = func(tab string) { roster.set(handTestClaude(tab)) }
	req := NewAgentRequest{Path: `D:\work\notes`, Goal: "list the todos"}
	if _, err := remoteNewAgent(context.Background(), req); err != nil {
		t.Fatalf("a blank model is the project's default, got %v", err)
	}
	if len(f.creates) != 1 || f.creates[0].req.Model != "" || f.creates[0].projectName != "notes" {
		t.Errorf("create calls = %+v", f.creates)
	}
}

func TestRemoteNewAgentWaitsForTheTabToBeEligible(t *testing.T) {
	f, roster := newAgentTestEnv(t)
	// the tab is in the roster at once, but claude's control stream opens a little later
	f.onCreate = func(tab string) {
		roster.set(func() Agent { a := handTestClaude(tab); a.HasStream = false; return a }())
		time.AfterFunc(60*time.Millisecond, func() { roster.edit(tab, func(a *Agent) { a.HasStream = true }) })
	}
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err != nil {
		t.Fatal(err)
	}
	if !got.Taken || got.Tab != "t-new" || got.Reason != "" {
		t.Errorf("result = %+v, want t-new taken once its stream opened", got)
	}
	if n := f.createCount(); n != 1 {
		t.Errorf("create ran %d times while waiting, want once", n)
	}
	if phone, acted, ok := takeTestFlags("t-new"); !ok || !phone || !acted {
		t.Errorf("t-new flags = phone %v, acted %v, handed %v", phone, acted, ok)
	}
}

func TestRemoteNewAgentTabNotInTheRosterYetIsWaitedFor(t *testing.T) {
	f, roster := newAgentTestEnv(t)
	// the roster lists the tab only after a few polls: "its tab is gone" is a refusal to wait out
	f.onCreate = func(tab string) {
		time.AfterFunc(40*time.Millisecond, func() { roster.set(handTestClaude(tab)) })
	}
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err != nil || !got.Taken {
		t.Fatalf("result = %+v, %v; want the tab taken once the roster lists it", got, err)
	}
}

func TestRemoteNewAgentNeverEligibleAnswersNotTaken(t *testing.T) {
	f, roster := newAgentTestEnv(t)
	newAgentTakeWait = 80 * time.Millisecond
	f.onCreate = func(tab string) {
		roster.set(func() Agent { a := handTestClaude(tab); a.HasStream = false; return a }())
	}
	start := time.Now()
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err != nil {
		t.Fatalf("a tab that is made but not taken is no failure: %v", err)
	}
	if got.Taken || got.Tab != "t-new" || got.Reason == "" {
		t.Errorf("result = %+v, want t-new not taken, with the reason", got)
	}
	if !strings.Contains(got.Reason, "exited to its shell") {
		t.Errorf("reason = %q, want the take's own refusal without its %q prefix", got.Reason, "refused: ")
	}
	if strings.HasPrefix(got.Reason, "refused") {
		t.Errorf("reason = %q, the sentinel belongs in no phone text", got.Reason)
	}
	if elapsed := time.Since(start); elapsed < newAgentTakeWait {
		t.Errorf("gave up after %v, before the %v wait", elapsed, newAgentTakeWait)
	}
	if n := f.createCount(); n != 1 {
		t.Errorf("create ran %d times, want once: a second would start a second agent", n)
	}
	if h := takeTestHanded(t); len(h) != 0 {
		t.Errorf("a tab that was never taken is handed over: %v", h)
	}
}

func TestRemoteNewAgentTabNeverInTheRosterSaysItIsStarting(t *testing.T) {
	newAgentTestEnv(t)
	newAgentTakeWait = 40 * time.Millisecond
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	// "its tab is gone" is a take's word for a stranger; for a tab just made the phone is told it is starting
	if want := (NewAgentResult{Tab: "t-new", Reason: "it is still starting"}); err != nil || got != want {
		t.Errorf("result = %+v, %v; want %+v", got, err, want)
	}
}

func TestRemoteNewAgentOtherTakeFailureEndsTheWait(t *testing.T) {
	f, _ := newAgentTestEnv(t)
	var reads int
	var mu sync.Mutex
	AgentsHook = func(context.Context) ([]Agent, error) {
		mu.Lock()
		defer mu.Unlock()
		reads++
		return nil, errors.New("roster down")
	}
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err != nil {
		t.Fatalf("remoteNewAgent: %v", err)
	}
	if got.Taken || got.Tab != "t-new" || !strings.Contains(got.Reason, "roster down") {
		t.Errorf("result = %+v, want t-new not taken, naming the roster failure", got)
	}
	mu.Lock()
	defer mu.Unlock()
	if reads != 1 {
		t.Errorf("the roster was read %d times, want 1: a failure other than a refusal ends the wait", reads)
	}
	if n := f.createCount(); n != 1 {
		t.Errorf("create ran %d times", n)
	}
}

func TestRemoteNewAgentContextEndStopsTheWait(t *testing.T) {
	newAgentTestEnv(t)
	newAgentTakeWait = time.Minute
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
	defer cancel()
	done := make(chan NewAgentResult, 1)
	go func() {
		got, _ := remoteNewAgent(ctx, NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
		done <- got
	}()
	select {
	case got := <-done:
		if got.Taken || got.Tab != "t-new" {
			t.Errorf("result = %+v, want t-new not taken", got)
		}
	case <-time.After(remoteTestTimeout):
		t.Fatal("the wait outlived its context")
	}
}

func TestRemoteNewAgentRefusesWhatTheSheetDidNotList(t *testing.T) {
	cases := []struct {
		name string
		req  NewAgentRequest
	}{
		{"a path that is not listed", NewAgentRequest{Path: `D:\other\place`, Goal: "go"}},
		{"a blank path", NewAgentRequest{Path: "", Goal: "go"}},
		{"a listed path in another case", NewAgentRequest{Path: `d:\WORK\arcterm`, Goal: "go"}},
		{"a model that is not listed", NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go", Model: "gpt-9"}},
		{"a model in another case", NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go", Model: "Opus"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, _ := newAgentTestEnv(t)
			got, err := remoteNewAgent(context.Background(), c.req)
			if !errors.Is(err, ErrNewAgentInput) {
				t.Fatalf("err = %v, want one wrapping ErrNewAgentInput", err)
			}
			if got != (NewAgentResult{}) {
				t.Errorf("result = %+v, want none", got)
			}
			if n := f.createCount(); n != 0 {
				t.Errorf("the create hook ran %d times for a request the sheet never offered", n)
			}
			if h := takeTestHanded(t); len(h) != 0 {
				t.Errorf("handed = %v", h)
			}
		})
	}
}

func TestRemoteNewAgentFailedCreateIsNotAnInputError(t *testing.T) {
	f, _ := newAgentTestEnv(t)
	f.createErr = errors.New("arcterm has no window open on the PC. Open a window there, then press Start agent again.")
	got, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err == nil || errors.Is(err, ErrNewAgentInput) {
		t.Fatalf("err = %v, want a plain error: the phone did nothing wrong", err)
	}
	if err.Error() != f.createErr.Error() {
		t.Errorf("err = %q, want the create's text kept whole: %q", err, f.createErr)
	}
	if got != (NewAgentResult{}) {
		t.Errorf("result = %+v, want none", got)
	}
	if n := f.createCount(); n != 1 {
		t.Errorf("create ran %d times", n)
	}
	if h := takeTestHanded(t); len(h) != 0 {
		t.Errorf("a failed create left %v handed", h)
	}
}

func TestRemoteNewAgentWithoutHooksIsAFailedCreate(t *testing.T) {
	for name, clear := range map[string]func(){
		"no projects hook":  func() { ProjectsHook = nil },
		"no new agent hook": func() { NewAgentHook = nil },
	} {
		t.Run(name, func(t *testing.T) {
			f, _ := newAgentTestEnv(t)
			clear()
			_, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
			if err == nil || errors.Is(err, ErrNewAgentInput) {
				t.Errorf("err = %v, want a plain failure", err)
			}
			if n := f.createCount(); n != 0 {
				t.Errorf("create ran %d times", n)
			}
		})
	}
}

func TestRemoteNewAgentFailingProjectsHookIsAFailedCreate(t *testing.T) {
	f, _ := newAgentTestEnv(t)
	f.optionsErr = errors.New("project list unreadable")
	_, err := remoteNewAgent(context.Background(), NewAgentRequest{Path: `D:\work\arcterm`, Goal: "go"})
	if err == nil || errors.Is(err, ErrNewAgentInput) || !strings.Contains(err.Error(), "project list unreadable") {
		t.Errorf("err = %v, want a plain failure naming why", err)
	}
	if n := f.createCount(); n != 0 {
		t.Errorf("create ran %d times with no list to check against", n)
	}
}

func TestRemoteProjects(t *testing.T) {
	t.Run("answers the hook's options", func(t *testing.T) {
		f, _ := newAgentTestEnv(t)
		f.options.Quota = "5-hour window 72% used, resets at 18:40. This agent starts anyway."
		got, err := remoteProjects(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if len(got.Projects) != 2 || len(got.Models) != 2 || got.Quota != f.options.Quota || got.Projects[0].Name != "arcterm" {
			t.Errorf("remoteProjects = %+v, want what the hook gave", got)
		}
	})
	t.Run("a failing hook is the error", func(t *testing.T) {
		f, _ := newAgentTestEnv(t)
		f.optionsErr = errors.New("project list unreadable")
		if _, err := remoteProjects(context.Background()); err == nil || !strings.Contains(err.Error(), "project list unreadable") {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("no hook is an error", func(t *testing.T) {
		newAgentTestEnv(t)
		ProjectsHook = nil
		if _, err := remoteProjects(context.Background()); err == nil {
			t.Error("remoteProjects with no hook answered nil")
		}
	})
}
