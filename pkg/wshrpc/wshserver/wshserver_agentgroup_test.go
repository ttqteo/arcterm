// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"maps"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentgroup"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// agentGroupTestRuntime pins the headless runtime and the OpenRouter key answer for one test, so none of them
// reads the machine's real setting or secret store.
func agentGroupTestRuntime(t *testing.T, runtime string, hasKey bool, keyErr error) {
	t.Helper()
	oldRuntime, oldKey := headlessRuntimeFn, openRouterKeyFn
	headlessRuntimeFn = func() string { return runtime }
	openRouterKeyFn = func() (bool, error) { return hasKey, keyErr }
	t.Cleanup(func() { headlessRuntimeFn, openRouterKeyFn = oldRuntime, oldKey })
}

// agentGroupFakeRunner is what a test puts in agentgroup.RunFn: it answers with reply and err, and counts the calls
// and keeps the last prompt. Every test installs one, so none of them can reach a real model.
type agentGroupFakeRunner struct {
	reply  string
	err    error
	calls  int
	prompt string
}

func agentGroupTestRunner(t *testing.T, reply string, err error) *agentGroupFakeRunner {
	t.Helper()
	fake := &agentGroupFakeRunner{reply: reply, err: err}
	old := agentgroup.RunFn
	agentgroup.RunFn = func(_ context.Context, _ consult.RuntimeSpec, _, prompt string, _ func(string)) (string, error) {
		fake.calls++
		fake.prompt = prompt
		return fake.reply, fake.err
	}
	t.Cleanup(func() { agentgroup.RunFn = old })
	return fake
}

func agentGroupData() wshrpc.CommandAgentGroupData {
	return wshrpc.CommandAgentGroupData{
		Sessions: []wshrpc.AgentGroupSession{{SessionID: "s-1", Title: "Fix the rail", Activity: "Reading"}},
	}
}

func TestAgentGroupCommand_noSessionsGivesAnEmptyMapAndNoError(t *testing.T) {
	// no sessions never reads the runtime or the key, and never calls the model: a key read that fails here must not surface
	agentGroupTestRuntime(t, "openrouter", false, errors.New("the secret store is locked"))
	runner := agentGroupTestRunner(t, `{"s-1": "Rail work"}`, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), wshrpc.CommandAgentGroupData{})
	if err != nil {
		t.Fatal(err)
	}
	if out == nil || out.Labels == nil || len(out.Labels) != 0 || out.Unavailable != "" {
		t.Fatalf("got %#v, want an empty non-nil Labels and no Unavailable", out)
	}
	if runner.calls != 0 {
		t.Fatalf("the runner was called %d times for no sessions", runner.calls)
	}
}

func TestAgentGroupCommand_openrouterWithoutAKeyIsUnavailableAndNeverCallsTheModel(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", false, nil)
	runner := agentGroupTestRunner(t, `{"s-1": "Rail work"}`, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatal(err)
	}
	if out.Unavailable != "nokey" {
		t.Fatalf("Unavailable = %q, want %q", out.Unavailable, "nokey")
	}
	if out.Labels == nil || len(out.Labels) != 0 {
		t.Fatalf("Labels = %#v, want an empty non-nil map", out.Labels)
	}
	if runner.calls != 0 {
		t.Fatalf("the runner was called %d times with no key: the turn must not run", runner.calls)
	}
}

func TestAgentGroupCommand_openrouterWithAKeyReturnsTheLabelsTheModelGave(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", true, nil)
	runner := agentGroupTestRunner(t, "```json\n{\"s-1\": \"Rail work\", \"s-unasked\": \"Invented\"}\n```", nil)
	data := agentGroupData()
	data.Known = []string{"Luận văn"}
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), data)
	if err != nil {
		t.Fatal(err)
	}
	if out.Unavailable != "" {
		t.Fatalf("Unavailable = %q, want none: the turn ran", out.Unavailable)
	}
	if want := map[string]string{"s-1": "Rail work"}; !maps.Equal(out.Labels, want) {
		t.Fatalf("Labels = %v, want %v", out.Labels, want)
	}
	if runner.calls != 1 {
		t.Fatalf("the runner was called %d times, want one call for the batch", runner.calls)
	}
	// the batch and the labels already in use are what the model reads
	for _, want := range []string{"s-1 · Fix the rail · Reading", "Luận văn"} {
		if !strings.Contains(runner.prompt, want) {
			t.Errorf("the prompt does not contain %q:\n%s", want, runner.prompt)
		}
	}
}

func TestAgentGroupCommand_aRuntimeThatNeedsNoKeyStillRunsTheTurn(t *testing.T) {
	// the key only matters on openrouter: a claude runtime must not be reported as keyless, and must reach the model
	agentGroupTestRuntime(t, "claude", false, nil)
	runner := agentGroupTestRunner(t, `{"s-1": "Rail work"}`, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatal(err)
	}
	if out.Unavailable != "" {
		t.Fatalf("Unavailable = %q on the claude runtime, want none", out.Unavailable)
	}
	if runner.calls != 1 || out.Labels["s-1"] != "Rail work" {
		t.Fatalf("got %d runner calls and %v, want the turn to run and place s-1", runner.calls, out.Labels)
	}
}

func TestAgentGroupCommand_aFailedTurnLeavesTheSessionsUnplacedWithoutAnError(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", true, nil)
	agentGroupTestRunner(t, "", errors.New("openrouter: 502 bad gateway"))
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatalf("a failed turn must not fail the command, the rail never waits: %v", err)
	}
	if out.Unavailable != "" || out.Labels == nil || len(out.Labels) != 0 {
		t.Fatalf("got %#v, want an empty non-nil map and no Unavailable: the key is there, the turn failed", out)
	}
}

func TestAgentGroupCommand_aKeyReadErrorLeavesTheSessionsUnplacedWithoutAnError(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", false, errors.New("the secret store is locked"))
	runner := agentGroupTestRunner(t, `{"s-1": "Rail work"}`, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatalf("a key read error must not fail the command, the rail never waits: %v", err)
	}
	if out.Unavailable != "" || out.Labels == nil || len(out.Labels) != 0 {
		t.Fatalf("got %#v, want an empty non-nil map: the key is unknown, not absent", out)
	}
	if runner.calls != 0 {
		t.Fatalf("the runner was called %d times after a key read error", runner.calls)
	}
}
