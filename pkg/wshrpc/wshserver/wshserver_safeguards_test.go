// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// the records Claude Code writes while its safeguards retry a stopped reply (shapes read off a real 2.1.3xx transcript)
const (
	sgPrompt   = `{"type":"user","message":{"role":"user","content":"check this"},"uuid":"u1"}`
	sgNotice   = `{"type":"system","subtype":"informational","level":"notice","isMeta":false,"content":"Opus 5.5's safeguards stopped the response above · continuing once with that noted"}`
	sgNudge    = `{"type":"user","isMeta":true,"refusalRetry":true,"message":{"role":"user","content":"Your response above was stopped by a safety classifier"}}`
	sgRequest  = `{"type":"api-request","sessionId":"s","id":"r1","params":{"x":"` + "yyyyyyyyyyyyyyyy" + `"}}`
	sgPlugin   = `{"type":"system","subtype":"informational","level":"info","isMeta":false,"content":"plugin arc: mod loaded"}`
	sgFallback = `{"type":"system","subtype":"model_refusal_fallback","level":"warning","scope":"session","content":"Opus 5.5's safeguards flagged this session."}`
	sgMeta     = `{"type":"user","isMeta":true,"message":{"role":"user","content":"<system-reminder>x</system-reminder>"}}`
	sgReply    = `{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Done."}]}}`
	sgDuration = `{"type":"system","subtype":"turn_duration","durationMs":1200}`
)

func TestSafeguardsGoesOn(t *testing.T) {
	cases := []struct {
		name  string
		lines []string
		want  bool
	}{
		{"the retry notice last", []string{sgPrompt, sgNotice}, true},
		{"the refusalRetry nudge last", []string{sgPrompt, sgNotice, sgNudge}, true},
		{"the fallback record last", []string{sgPrompt, sgNotice, sgNudge, sgFallback}, true},
		{"requests and a plugin notice after the nudge are skipped", []string{sgPrompt, sgNotice, sgNudge, sgRequest, sgPlugin}, true},
		{"a meta reminder after the nudge is skipped", []string{sgNudge, sgMeta, sgRequest}, true},
		{"blank and half-written lines are skipped", []string{sgNudge, "", "   ", `{"type":"assist`}, true},
		{"a plugin notice after a user prompt", []string{sgPrompt, sgPlugin}, false},
		{"an assistant reply after the nudge", []string{sgNotice, sgNudge, sgReply}, false},
		{"a turn_duration system record after the nudge", []string{sgNudge, sgDuration}, false},
		{"a plain user prompt after the nudge", []string{sgNudge, sgPrompt}, false},
		{"an isMeta user that is not the nudge, then a prompt", []string{sgPrompt, sgMeta}, false},
		{"no lines", nil, false},
		{"empty lines", []string{"", ""}, false},
		{"only records that are neither user, assistant nor system", []string{sgRequest}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := safeguardsGoesOn(c.lines); got != c.want {
				t.Fatalf("safeguardsGoesOn = %v, want %v", got, c.want)
			}
		})
	}
}

// publishNotification sends a claude Notification report naming a transcript through the publish path.
func publishNotification(oref, state, agent, transcript string, ts int64) {
	publishEventStatus(baseds.AgentStatusData{
		ORef: oref, State: state, Agent: agent, Hook: baseds.AgentHook_Notification,
		TranscriptPath: transcript, Ts: ts,
	})
}

func publishEventStatus(data baseds.AgentStatusData) {
	publishEvent(context.Background(), wps.WaveEvent{
		Event:   wps.Event_AgentStatus,
		Scopes:  []string{data.ORef},
		Persist: 1,
		Data:    data,
	})
}

func TestPublishEventSafeguardsRetry(t *testing.T) {
	now := time.Now().UnixMilli()
	cases := []struct {
		name  string
		agent string
		hook  string
		state string
		lines []string
		// path overrides the transcript path with one that is not there
		missing bool
		want    string
	}{
		{"a wait over the retry notice and nudge reads working", "claude", baseds.AgentHook_Notification, baseds.AgentState_Waiting,
			[]string{sgPrompt, sgNotice, sgNudge, sgRequest, sgPlugin}, false, baseds.AgentState_Working},
		{"an asking Notification over the nudge reads working", "claude", baseds.AgentHook_Notification, baseds.AgentState_Asking,
			[]string{sgPrompt, sgNotice, sgNudge}, false, baseds.AgentState_Working},
		{"a wait over the fallback record reads working", "claude", baseds.AgentHook_Notification, baseds.AgentState_Waiting,
			[]string{sgPrompt, sgNotice, sgNudge, sgFallback, sgRequest}, false, baseds.AgentState_Working},
		{"a wait over an assistant reply stays waiting", "claude", baseds.AgentHook_Notification, baseds.AgentState_Waiting,
			[]string{sgNotice, sgNudge, sgFallback, sgReply}, false, baseds.AgentState_Waiting},
		{"a PreToolUse asking with the nudge last stays asking", "claude", baseds.AgentHook_PreToolUse, baseds.AgentState_Asking,
			[]string{sgPrompt, sgNotice, sgNudge}, false, baseds.AgentState_Asking},
		{"a PermissionRequest wait with the nudge last stays waiting", "claude", "PermissionRequest", baseds.AgentState_Waiting,
			[]string{sgPrompt, sgNotice, sgNudge}, false, baseds.AgentState_Waiting},
		{"codex is left as reported", "codex", baseds.AgentHook_Notification, baseds.AgentState_Waiting,
			[]string{sgPrompt, sgNotice, sgNudge}, false, baseds.AgentState_Waiting},
		{"a transcript that is not there leaves the report as it is", "claude", baseds.AgentHook_Notification, baseds.AgentState_Waiting,
			nil, true, baseds.AgentState_Waiting},
	}
	for i, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
			path := filepath.Join(t.TempDir(), "gone.jsonl")
			if !c.missing {
				path = writeTranscript(t, "session", c.lines...)
			}
			publishEventStatus(baseds.AgentStatusData{
				ORef: oref, State: c.state, Agent: c.agent, Hook: c.hook,
				Detail: "waiting detail", NotificationType: "permission_prompt",
				TranscriptPath: path, Ts: now + int64(i),
			})
			got := lastStatus(oref)
			if got.State != c.want {
				t.Fatalf("retained state = %s, want %s", got.State, c.want)
			}
			// only the state is rewritten: the hook and the rest of the report stand
			if got.Hook != c.hook || got.Agent != c.agent || got.Detail != "waiting detail" ||
				got.NotificationType != "permission_prompt" || got.TranscriptPath != path {
				t.Fatalf("retained report changed beyond its state: %+v", got)
			}
		})
	}
}

// the retried reply can call a tool that needs permission, or AskUserQuestion, before its tool_use record reaches the
// file: the Notification then finds the nudge last, and a dialog is open all the same, so the wait stands
func TestPublishEventSafeguardsRetryKeepsAnOpenDialog(t *testing.T) {
	cases := []struct {
		name  string
		state string
		open  func(oref string, now int64)
	}{
		{"a permission prompt held by agentperm", baseds.AgentState_Waiting, func(oref string, now int64) {
			agentperm.GlobalRegistry.Raise(oref, "Bash", []byte(`{"command":"rm -rf build"}`), now)
		}},
		{"an AskUserQuestion held by agentask", baseds.AgentState_Asking, func(oref string, now int64) {
			agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{AskId: "ask-open"})
		}},
	}
	for i, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			agentask.GlobalRegistry = agentask.MakeRegistry()
			agentperm.GlobalRegistry = agentperm.MakeRegistry()
			t.Cleanup(func() {
				agentask.GlobalRegistry = agentask.MakeRegistry()
				agentperm.GlobalRegistry = agentperm.MakeRegistry()
			})
			oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
			now := time.Now().UnixMilli()
			c.open(oref, now)
			path := writeTranscript(t, "session", sgPrompt, sgNotice, sgNudge)
			publishEventStatus(baseds.AgentStatusData{
				ORef: oref, State: c.state, Agent: "claude", Hook: baseds.AgentHook_Notification,
				NotificationType: "permission_prompt", TranscriptPath: path, Ts: now + int64(i),
			})
			if got := lastStatus(oref); got.State != c.state {
				t.Fatalf("retained state = %s, want %s while the dialog is open", got.State, c.state)
			}
		})
	}
}

// a transcript whose first line the 1 MiB read cuts through still reads: the nudge is at its end
func TestPublishEventSafeguardsRetryReadsOnlyTheTail(t *testing.T) {
	oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
	big := `{"type":"api-request","params":{"x":"` + strings.Repeat("z", 2<<20) + `"}}`
	path := writeTranscript(t, "session", sgPrompt, big, sgNotice, sgNudge, sgRequest)
	publishNotification(oref, baseds.AgentState_Waiting, "claude", path, time.Now().UnixMilli())
	if got := lastStatus(oref); got.State != baseds.AgentState_Working {
		t.Fatalf("retained state = %s, want working", got.State)
	}
}

func TestScreenDialogStatus(t *testing.T) {
	retry := baseds.AgentStatusData{ORef: "block:x", Agent: "claude", State: baseds.AgentState_Working,
		Hook: baseds.AgentHook_Notification, NotificationType: "permission_prompt", Title: "the task", Ts: 1}
	next, ok := screenDialogStatus(retry, "Session paused", 50)
	if !ok || next.State != baseds.AgentState_Waiting || next.Hook != baseds.AgentHook_ScreenDialog ||
		next.Detail != "Session paused" || next.Ts != 50 || next.Title != "the task" {
		t.Fatalf("over a rewritten Notification: %+v, %v", next, ok)
	}
	for name, last := range map[string]baseds.AgentStatusData{
		"a tool's working":          {Agent: "claude", State: baseds.AgentState_Working, Hook: baseds.AgentHook_PreToolUse},
		"a turn's idle":             {Agent: "claude", State: baseds.AgentState_Idle, Hook: baseds.AgentHook_Stop},
		"a wait already":            {Agent: "claude", State: baseds.AgentState_Waiting, Hook: baseds.AgentHook_Notification},
		"its own waiting":           {Agent: "claude", State: baseds.AgentState_Waiting, Hook: baseds.AgentHook_ScreenDialog},
		"codex over a Notification": {Agent: "codex", State: baseds.AgentState_Working, Hook: baseds.AgentHook_Notification},
	} {
		if _, ok := screenDialogStatus(last, "Session paused", 50); ok {
			t.Fatalf("%s: changed", name)
		}
	}
}

// 2026-12-18: the retry was flagged too and Claude Code showed "Session paused" with the transcript still on the nudge.
// The cockpit's read of the menu makes the agent wait, the rewrite does not take that back, and the digit that answers
// the menu makes it work again.
func TestAgentScreenDialogCommandOverAFlaggedRetry(t *testing.T) {
	oref := waveobj.MakeORef(waveobj.OType_Block, uuid.NewString()).String()
	path := writeTranscript(t, "session", sgPrompt, sgNotice, sgNudge, sgRequest)
	publishNotification(oref, baseds.AgentState_Waiting, "claude", path, time.Now().UnixMilli())
	if got := lastStatus(oref); got.State != baseds.AgentState_Working {
		t.Fatalf("the menu's Notification read %s, want working (the rewrite)", got.State)
	}
	ws := &WshServer{}
	if err := ws.AgentScreenDialogCommand(context.Background(), wshrpc.CommandAgentScreenDialogData{ORef: oref, Title: "Session paused"}); err != nil {
		t.Fatal(err)
	}
	got := lastStatus(oref)
	if got.State != baseds.AgentState_Waiting || got.Hook != baseds.AgentHook_ScreenDialog || got.Detail != "Session paused" {
		t.Fatalf("after the cockpit read the menu: %+v", got)
	}
	reportPromptAnswered(context.Background(), oref)
	if got := lastStatus(oref); got.State != baseds.AgentState_Working {
		t.Fatalf("after the menu was answered: %s, want working", got.State)
	}
	// a second read of a menu now gone changes nothing: the last report is no rewritten Notification
	if err := ws.AgentScreenDialogCommand(context.Background(), wshrpc.CommandAgentScreenDialogData{ORef: oref, Title: "Session paused"}); err != nil {
		t.Fatal(err)
	}
	if got := lastStatus(oref); got.State != baseds.AgentState_Working {
		t.Fatalf("a read after the answer: %s, want working", got.State)
	}
}
