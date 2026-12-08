// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgroup

import (
	"context"
	"errors"
	"maps"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func testSessions() []wshrpc.AgentGroupSession {
	return []wshrpc.AgentGroupSession{
		{SessionID: "s-aaa", Title: "Sửa chương 3 luận văn", Activity: "Editing chapter3.tex"},
		{SessionID: "s-bbb", Title: "Fix rail flicker", Activity: "Running vitest"},
		{SessionID: "s-ccc", Title: "Draft the rebuttal", Activity: ""},
	}
}

func TestBuildPrompt_namesEverySessionAndEveryKnownLabel(t *testing.T) {
	prompt := BuildPrompt(testSessions(), []string{"Luận văn", "Rail work"})
	for _, want := range []string{
		"s-aaa · Sửa chương 3 luận văn · Editing chapter3.tex",
		"s-bbb · Fix rail flicker · Running vitest",
		"s-ccc · Draft the rebuttal",
		"Luận văn",
		"Rail work",
	} {
		if !strings.Contains(prompt, want) {
			t.Errorf("prompt does not contain %q:\n%s", want, prompt)
		}
	}
}

func TestBuildPrompt_noKnownLabelsSaysSo(t *testing.T) {
	prompt := BuildPrompt(testSessions(), nil)
	if !strings.Contains(prompt, "none yet") {
		t.Errorf("a prompt with no known labels should say there are none yet:\n%s", prompt)
	}
}

func TestBuildPrompt_oneLinePerSession(t *testing.T) {
	// a newline in a title or an activity must not turn one session into two lines the model reads as two rows
	prompt := BuildPrompt([]wshrpc.AgentGroupSession{
		{SessionID: "s-1", Title: "two\nline title", Activity: "tab\tand  spaces"},
	}, nil)
	if !strings.Contains(prompt, "s-1 · two line title · tab and spaces") {
		t.Errorf("a session should be one collapsed line:\n%s", prompt)
	}
}

func TestBuildPrompt_boundsALongTitle(t *testing.T) {
	long := strings.Repeat("x", 5000)
	prompt := BuildPrompt([]wshrpc.AgentGroupSession{{SessionID: "s-1", Title: long}}, nil)
	if strings.Contains(prompt, long) {
		t.Errorf("a 5000-rune title should be cut, the prompt is %d bytes", len(prompt))
	}
}

func TestParseLabels_bareFencedAndProseAllGiveTheSameMap(t *testing.T) {
	const body = `{"s-aaa": "Luận văn", "s-bbb": "Rail work", "s-ccc": "Luận văn"}`
	want := map[string]string{"s-aaa": "Luận văn", "s-bbb": "Rail work", "s-ccc": "Luận văn"}
	replies := map[string]string{
		"bare":                      body,
		"fenced":                    "```json\n" + body + "\n```",
		"fenced without a language": "```\n" + body + "\n```",
		"prose around it":           "Here are the groups:\n" + body + "\nHope that helps!",
		"prose with a stray brace":  "I used {braces} in my thinking. " + body,
	}
	for name, reply := range replies {
		got := ParseLabels(reply, testSessions())
		if !maps.Equal(got, want) {
			t.Errorf("%s: got %v, want %v", name, got, want)
		}
	}
}

func TestParseLabels_dropsASessionThatWasNotAsked(t *testing.T) {
	got := ParseLabels(`{"s-aaa": "Luận văn", "s-zzz": "Invented"}`, testSessions())
	want := map[string]string{"s-aaa": "Luận văn"}
	if !maps.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestParseLabels_dropsWhatIsNotALabel(t *testing.T) {
	got := ParseLabels(`{"s-aaa": "  ", "s-bbb": 7, "s-ccc": "  Spaced \n out  "}`, testSessions())
	want := map[string]string{"s-ccc": "Spaced out"}
	if !maps.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestParseLabels_unparseableGivesAnEmptyMapNotNil(t *testing.T) {
	for _, reply := range []string{"", "I could not group these.", "{not json", `["s-aaa", "Luận văn"]`} {
		got := ParseLabels(reply, testSessions())
		if got == nil || len(got) != 0 {
			t.Errorf("reply %q: got %#v, want an empty non-nil map", reply, got)
		}
	}
}

// runnerFn is the shape of consult.Run, which RunFn holds.
type runnerFn = func(ctx context.Context, spec consult.RuntimeSpec, cwd, prompt string, emit func(string)) (string, error)

// withRunner puts a fake in RunFn for one test and restores RunFn and CallTimeout when the test ends.
func withRunner(t *testing.T, fn runnerFn) {
	t.Helper()
	oldRun, oldTimeout := RunFn, CallTimeout
	RunFn = fn
	t.Cleanup(func() { RunFn, CallTimeout = oldRun, oldTimeout })
}

func TestGroup_aRunnersReplyBecomesTheMapAndTheCallIsTheCheapTierWithinTheDeadline(t *testing.T) {
	var gotSpec consult.RuntimeSpec
	var gotPrompt string
	var hasDeadline bool
	calls := 0
	withRunner(t, func(ctx context.Context, spec consult.RuntimeSpec, _, prompt string, _ func(string)) (string, error) {
		calls++
		gotSpec, gotPrompt = spec, prompt
		_, hasDeadline = ctx.Deadline()
		// a fenced reply and a session the batch never asked about: the parser's rules apply to the model's words
		return "```json\n{\"s-aaa\": \"Luận văn\", \"s-bbb\": \"Rail work\", \"s-zzz\": \"Invented\"}\n```", nil
	})

	got := Group(context.Background(), testSessions(), []string{"Rail work"})

	want := map[string]string{"s-aaa": "Luận văn", "s-bbb": "Rail work"}
	if !maps.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
	if calls != 1 {
		t.Errorf("the runner was called %d times, want one call for the whole batch", calls)
	}
	if !hasDeadline {
		t.Error("the runner's context has no deadline: a hung model would hold the rail's batch for ever")
	}
	for _, line := range []string{"s-aaa · Sửa chương 3 luận văn · Editing chapter3.tex", "s-bbb · Fix rail flicker", "Rail work"} {
		if !strings.Contains(gotPrompt, line) {
			t.Errorf("the prompt does not contain %q:\n%s", line, gotPrompt)
		}
	}
	// the tier, not the runtime, is what this call pins: the headless:runtime setting picks the engine
	wantSpec, ok := consult.HeadlessSpecForTier(consult.TierCheap)
	if !ok {
		t.Fatal("the default headless runtime should resolve a spec")
	}
	if gotSpec.Bin != wantSpec.Bin || gotSpec.Model != wantSpec.Model {
		t.Errorf("the runner got spec {Bin %q, Model %q}, want the cheap tier's {Bin %q, Model %q}",
			gotSpec.Bin, gotSpec.Model, wantSpec.Bin, wantSpec.Model)
	}
}

func TestGroup_aRunnerThatErrorsGivesAnEmptyMap(t *testing.T) {
	// the reply that comes with an error is not trusted, however well it parses
	withRunner(t, func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
		return `{"s-aaa": "Luận văn"}`, errors.New("openrouter: 502 bad gateway")
	})
	got := Group(context.Background(), testSessions(), nil)
	if got == nil || len(got) != 0 {
		t.Errorf("got %#v, want an empty non-nil map: a failed turn leaves the sessions unplaced", got)
	}
}

func TestGroup_aRunnerThatBlocksPastTheTimeoutGivesAnEmptyMapInMilliseconds(t *testing.T) {
	withRunner(t, func(ctx context.Context, _ consult.RuntimeSpec, _, _ string, _ func(string)) (string, error) {
		<-ctx.Done() // a runner that honours its context, as consult.Run does, returns only when the deadline passes
		return "", ctx.Err()
	})
	CallTimeout = 20 * time.Millisecond

	start := time.Now()
	got := Group(context.Background(), testSessions(), nil)
	if elapsed := time.Since(start); elapsed > 3*time.Second {
		t.Errorf("Group took %v with a %v timeout: the deadline is not what ends the call", elapsed, CallTimeout)
	}
	if got == nil || len(got) != 0 {
		t.Errorf("got %#v, want an empty non-nil map", got)
	}
}

func TestGroup_anUnparseableReplyGivesAnEmptyMap(t *testing.T) {
	withRunner(t, func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
		return "I could not group these.", nil
	})
	got := Group(context.Background(), testSessions(), nil)
	if got == nil || len(got) != 0 {
		t.Errorf("got %#v, want an empty non-nil map", got)
	}
}

func TestGroup_noSessionsNeverCallsTheRunner(t *testing.T) {
	calls := 0
	withRunner(t, func(context.Context, consult.RuntimeSpec, string, string, func(string)) (string, error) {
		calls++
		return `{"s-aaa": "Luận văn"}`, nil
	})
	got := Group(context.Background(), nil, []string{"Luận văn"})
	if calls != 0 {
		t.Errorf("the runner was called %d times for an empty batch", calls)
	}
	if got == nil || len(got) != 0 {
		t.Errorf("got %#v, want an empty non-nil map", got)
	}
}
