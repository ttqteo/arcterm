// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"testing"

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

func agentGroupData() wshrpc.CommandAgentGroupData {
	return wshrpc.CommandAgentGroupData{
		Sessions: []wshrpc.AgentGroupSession{{SessionID: "s-1", Title: "Fix the rail", Activity: "Reading"}},
	}
}

func TestAgentGroupCommand_noSessionsGivesAnEmptyMapAndNoError(t *testing.T) {
	// no sessions never reads the runtime or the key: a key read that fails here must not surface
	agentGroupTestRuntime(t, "openrouter", false, errors.New("the secret store is locked"))
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), wshrpc.CommandAgentGroupData{})
	if err != nil {
		t.Fatal(err)
	}
	if out == nil || out.Labels == nil || len(out.Labels) != 0 || out.Unavailable != "" {
		t.Fatalf("got %#v, want an empty non-nil Labels and no Unavailable", out)
	}
}

func TestAgentGroupCommand_openrouterWithoutAKeyIsUnavailable(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", false, nil)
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
}

func TestAgentGroupCommand_openrouterWithAKeyIsAvailable(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", true, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatal(err)
	}
	if out.Unavailable != "" || out.Labels == nil {
		t.Fatalf("got %#v, want an available answer with a non-nil Labels", out)
	}
}

func TestAgentGroupCommand_aRuntimeThatNeedsNoKeyIsAvailable(t *testing.T) {
	// the key only matters on openrouter: a claude runtime must not be reported as keyless
	agentGroupTestRuntime(t, "claude", false, nil)
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatal(err)
	}
	if out.Unavailable != "" {
		t.Fatalf("Unavailable = %q on the claude runtime, want none", out.Unavailable)
	}
}

func TestAgentGroupCommand_aKeyReadErrorLeavesTheSessionsUnplacedWithoutAnError(t *testing.T) {
	agentGroupTestRuntime(t, "openrouter", false, errors.New("the secret store is locked"))
	out, err := (&WshServer{}).AgentGroupCommand(context.Background(), agentGroupData())
	if err != nil {
		t.Fatalf("a key read error must not fail the command, the rail never waits: %v", err)
	}
	if out.Unavailable != "" || out.Labels == nil || len(out.Labels) != 0 {
		t.Fatalf("got %#v, want an empty non-nil map: the key is unknown, not absent", out)
	}
}
