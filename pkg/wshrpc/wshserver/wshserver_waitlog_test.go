// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

func TestWaitStatusLogLineNamesTheReportBehindAWait(t *testing.T) {
	line := waitStatusLogLine(baseds.AgentState_Working, baseds.AgentStatusData{
		ORef: "block:b1", State: baseds.AgentState_Waiting, Hook: baseds.AgentHook_Notification,
		NotificationType: "permission_prompt", Agent: "claude", Detail: "Claude needs your permission",
	})
	for _, want := range []string{"block:b1", "now waiting", `was "working"`, `hook "Notification"`, `notification "permission_prompt"`} {
		if !strings.Contains(line, want) {
			t.Fatalf("log line %q lacks %q", line, want)
		}
	}
}

func TestWaitStatusLogLineLogsOnlyTheTurnIntoAWait(t *testing.T) {
	asking := baseds.AgentStatusData{ORef: "block:b1", State: baseds.AgentState_Asking}
	if waitStatusLogLine(baseds.AgentState_Asking, asking) != "" {
		t.Fatal("a repeated asking is no transition")
	}
	if waitStatusLogLine(baseds.AgentState_Waiting, asking) == "" {
		t.Fatal("waiting to asking is a transition")
	}
	if waitStatusLogLine(baseds.AgentState_Asking, baseds.AgentStatusData{State: baseds.AgentState_Working}) != "" {
		t.Fatal("working waits on no one")
	}
}

func TestWaitStatusLogLineCutsALongDetail(t *testing.T) {
	line := waitStatusLogLine("", baseds.AgentStatusData{State: baseds.AgentState_Asking, Detail: strings.Repeat("x", 300)})
	if strings.Contains(line, strings.Repeat("x", 81)) {
		t.Fatalf("detail not cut: %q", line)
	}
}
