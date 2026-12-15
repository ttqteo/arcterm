// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// a Claude the portfolio service's page ran (ARC_SERVICE set by pkg/services) inherits the service block's id: it must
// not report into it
func TestReportsToBlock(t *testing.T) {
	cases := []struct {
		blockId, service string
		want             bool
	}{
		{"blk-1", "", true},
		{"", "", false},
		{"blk-portfolio", "portfolio", false},
		{"", "portfolio", false},
	}
	for _, c := range cases {
		if got := reportsToBlock(c.blockId, c.service); got != c.want {
			t.Errorf("reportsToBlock(%q, %q) = %v, want %v", c.blockId, c.service, got, c.want)
		}
	}
}

func TestPlanEmission(t *testing.T) {
	tests := []struct {
		name      string
		ev        ccHookEvent
		wantState string
		wantMT    bool // AttachModelTitle
	}{
		{"prompt submit", ccHookEvent{HookEventName: "UserPromptSubmit"}, baseds.AgentState_Working, true},
		{"stop idle", ccHookEvent{HookEventName: "Stop"}, baseds.AgentState_Idle, true},
		{"notification empty type -> waiting", ccHookEvent{HookEventName: "Notification"}, baseds.AgentState_Waiting, false},
		{"notification idle_prompt -> idle", ccHookEvent{HookEventName: "Notification", NotificationType: "idle_prompt"}, baseds.AgentState_Idle, false},
		{"notification permission_prompt -> waiting", ccHookEvent{HookEventName: "Notification", NotificationType: "permission_prompt"}, baseds.AgentState_Waiting, false},
		{"notification elicitation_dialog -> waiting", ccHookEvent{HookEventName: "Notification", NotificationType: "elicitation_dialog"}, baseds.AgentState_Waiting, false},
		{"notification elicitation_url_dialog -> waiting", ccHookEvent{HookEventName: "Notification", NotificationType: "elicitation_url_dialog"}, baseds.AgentState_Waiting, false},
		{"notification agent_needs_input -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "agent_needs_input"}, "", false},
		{"notification auth_success -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "auth_success"}, "", false},
		{"notification agent_completed -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "agent_completed"}, "", false},
		{"notification elicitation_complete -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "elicitation_complete"}, "", false},
		{"notification elicitation_response -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "elicitation_response"}, "", false},
		{"notification quota_auto_resume -> nothing", ccHookEvent{HookEventName: "Notification", NotificationType: "quota_auto_resume_started"}, "", false},
		{"post tool working", ccHookEvent{HookEventName: "PostToolUse"}, baseds.AgentState_Working, true},
		{"pre bash working", ccHookEvent{HookEventName: "PreToolUse", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"ls"}`)}, baseds.AgentState_Working, true},
		{"pre ask -> asking", ccHookEvent{HookEventName: "PreToolUse", ToolName: "AskUserQuestion"}, baseds.AgentState_Asking, false},
		{"pre compact working", ccHookEvent{HookEventName: "PreCompact", Trigger: "manual"}, baseds.AgentState_Working, false},
		{"pre compact auto reports nothing", ccHookEvent{HookEventName: "PreCompact", Trigger: "auto"}, "", false},
		{"session start after a compaction is idle", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, baseds.AgentState_Idle, false},
		{"session start after a clear is idle", ccHookEvent{HookEventName: "SessionStart", Source: "clear"}, baseds.AgentState_Idle, false},
		{"session start on startup is idle at its prompt", ccHookEvent{HookEventName: "SessionStart", Source: "startup"}, baseds.AgentState_Idle, false},
		{"session start on a resume is idle with its title", ccHookEvent{HookEventName: "SessionStart", Source: "resume"}, baseds.AgentState_Idle, true},
		{"session start on a fork is idle like a resume", ccHookEvent{HookEventName: "SessionStart", Source: "fork"}, baseds.AgentState_Idle, true},
		// Task now only keeps the parent "working"; the disk store (not a hook delta) tracks subagents. Where the gate
		// hook asks first (any mode but bypassPermissions) the session waits on that dialog, and the key that answers it
		// reads working again (wshserver_promptanswer.go)
		{"pre task in bypassPermissions -> working", ccHookEvent{HookEventName: "PreToolUse", ToolName: "Task", ToolUseID: "t1", PermissionMode: "bypassPermissions", ToolInput: json.RawMessage(`{"subagent_type":"Explore"}`)}, baseds.AgentState_Working, true},
		{"pre task the gate asks about -> waiting", ccHookEvent{HookEventName: "PreToolUse", ToolName: "Task", ToolUseID: "t1", PermissionMode: "default", ToolInput: json.RawMessage(`{"subagent_type":"Explore"}`)}, baseds.AgentState_Waiting, false},
		{"pre agent the gate asks about -> waiting", ccHookEvent{HookEventName: "PreToolUse", ToolName: "Agent", ToolUseID: "t1", PermissionMode: "acceptEdits", ToolInput: json.RawMessage(`{"subagent_type":"Explore"}`)}, baseds.AgentState_Waiting, false},
		{"subagent stop -> nothing", ccHookEvent{HookEventName: "SubagentStop", ToolUseID: "t1"}, "", false},
		{"unknown event -> nothing", ccHookEvent{HookEventName: "SomeFutureEvent"}, "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			em := planEmission(tt.ev)
			if em.State != tt.wantState {
				t.Fatalf("state = %q, want %q", em.State, tt.wantState)
			}
			if em.AttachModelTitle != tt.wantMT {
				t.Fatalf("attachModelTitle = %v, want %v", em.AttachModelTitle, tt.wantMT)
			}
		})
	}
}

// claude had no end-of-session report, so a session that exited to its shell kept reading as live
func TestPlanEmissionSessionEnd(t *testing.T) {
	for _, reason := range []string{"prompt_input_exit", "logout", "other", ""} {
		em := planEmission(ccHookEvent{HookEventName: "SessionEnd", Reason: reason})
		if em.State != baseds.AgentState_Idle || !em.Ended {
			t.Errorf("reason %q: emission = %+v, want idle and ended", reason, em)
		}
	}
	// a /clear or /resume ends one session and opens the next in the same claude
	for _, reason := range []string{"clear", "resume"} {
		if em := planEmission(ccHookEvent{HookEventName: "SessionEnd", Reason: reason}); em.State != "" || em.Ended {
			t.Errorf("reason %q: emission = %+v, want nothing", reason, em)
		}
	}
	// only a SessionEnd ends a session: the reports a live session makes never carry the flag
	for _, name := range []string{"UserPromptSubmit", "Stop", "StopFailure", "Notification", "PostToolUse", "SessionStart"} {
		if em := planEmission(ccHookEvent{HookEventName: name, Reason: "other", Source: "resume"}); em.Ended {
			t.Errorf("%s: emission = %+v, want no ended flag", name, em)
		}
	}
}

func TestPlanEmissionStopFailure(t *testing.T) {
	// a usage limit ends the turn idle and says so, which pauses the run the worker belongs to (pkg/runpause)
	em := planEmission(ccHookEvent{HookEventName: baseds.AgentHook_StopFailure, Error: "rate_limit"})
	if em.State != baseds.AgentState_Idle || em.Detail != baseds.StopFailureDetail_UsageLimit {
		t.Fatalf("rate_limit: got %+v, want idle with the usage-limit detail", em)
	}
	// any other API error still ends the turn: idle, with no pause
	em = planEmission(ccHookEvent{HookEventName: baseds.AgentHook_StopFailure, Error: "server_error"})
	if em.State != baseds.AgentState_Idle || em.Detail != "" {
		t.Fatalf("server_error: got %+v, want a plain idle", em)
	}
}

func TestPlanEmissionPreCompactSaysCompacting(t *testing.T) {
	em := planEmission(ccHookEvent{HookEventName: "PreCompact", Trigger: "manual"})
	if em.State != baseds.AgentState_Working || em.Detail != baseds.AgentDetail_Compacting {
		t.Fatalf("manual compaction = %+v, want working with detail %q", em, baseds.AgentDetail_Compacting)
	}
	// the compaction's end reads idle with no detail, so "compacting" never outlives it
	em = planEmission(ccHookEvent{HookEventName: "SessionStart", Source: "compact"})
	if em.State != baseds.AgentState_Idle || em.Detail != "" {
		t.Fatalf("after the compaction = %+v, want idle with no detail", em)
	}
}

func TestPlanEmissionPermissionRequest(t *testing.T) {
	tests := []struct {
		name       string
		ev         ccHookEvent
		wantDetail string
	}{
		{"bash", ccHookEvent{HookEventName: "PermissionRequest", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"go test ./..."}`)}, "running go test ./..."},
		{"edit", ccHookEvent{HookEventName: "PermissionRequest", ToolName: "Edit", ToolInput: json.RawMessage(`{"file_path":"/a/b/foo.go"}`)}, "editing foo.go"},
		{"plan", ccHookEvent{HookEventName: "PermissionRequest", ToolName: "ExitPlanMode", ToolInput: json.RawMessage(`{"plan":"x"}`)}, "ExitPlanMode"},
		{"no payload", ccHookEvent{HookEventName: "PermissionRequest"}, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			em := planEmission(tt.ev)
			if em.State != baseds.AgentState_Waiting {
				t.Fatalf("state = %q, want waiting", em.State)
			}
			if em.Detail != tt.wantDetail {
				t.Fatalf("detail = %q, want %q", em.Detail, tt.wantDetail)
			}
			if em.AttachModelTitle {
				t.Fatal("a permission report must not re-read the transcript for the model and title")
			}
		})
	}
}

func TestPermissionRaiseFor(t *testing.T) {
	ev := ccHookEvent{HookEventName: "PermissionRequest", ToolName: "Bash", ToolInput: json.RawMessage(`{"command":"ls"}`)}
	got, ok := permissionRaiseFor(ev, "claude", "", "block:abc")
	if !ok || got.ORef != "block:abc" || got.ToolName != "Bash" || string(got.ToolInput) != `{"command":"ls"}` {
		t.Fatalf("raise = %+v, %v; want the oref, tool and raw input", got, ok)
	}
	for name, c := range map[string]struct {
		ev            ccHookEvent
		agent, shadow string
	}{
		"another event":       {ccHookEvent{HookEventName: "Notification", ToolName: "Bash"}, "claude", ""},
		"no tool name":        {ccHookEvent{HookEventName: "PermissionRequest"}, "claude", ""},
		"not the claude path": {ev, "opencode", ""},
		"a shadow report":     {ev, "claude", "/x/shadow.json"},
	} {
		if _, ok := permissionRaiseFor(c.ev, c.agent, c.shadow, "block:abc"); ok {
			t.Errorf("%s: raised a request", name)
		}
	}
}

// The gate hook's ask puts up Claude Code's dialog, and that dialog fires PermissionRequest like any other (checked on
// Claude Code 2.1.322, default and auto modes), so the PermissionRequest raises the subagent's one request. The
// PreToolUse report raises none: a second request for the same call outlived the dialog, and its Allow typed `1` into
// Claude Code's box.
func TestPermissionRaiseForASubagentTheGateAsksAbout(t *testing.T) {
	input := json.RawMessage(`{"description":"d","subagent_type":"Explore","prompt":"p"}`)
	pre := ccHookEvent{HookEventName: "PreToolUse", ToolName: "Agent", ToolInput: input, PermissionMode: "default"}
	task := pre
	task.ToolName = "Task"
	for name, e := range map[string]ccHookEvent{"Agent": pre, "Task (the tool's old name)": task} {
		if _, ok := permissionRaiseFor(e, "claude", "", "block:abc"); ok {
			t.Errorf("%s: the PreToolUse report raised a request; the dialog's PermissionRequest raises it", name)
		}
	}
	asked := pre
	asked.HookEventName = "PermissionRequest"
	got, ok := permissionRaiseFor(asked, "claude", "", "block:abc")
	if !ok || got.ToolName != "Agent" || string(got.ToolInput) != string(input) {
		t.Fatalf("raise = %+v, %v; want the Agent call raised by its PermissionRequest", got, ok)
	}
}

func TestToolKeyFor(t *testing.T) {
	input := json.RawMessage(`{"command":"ls","description":"list"}`)
	post := ccHookEvent{HookEventName: "PostToolUse", ToolName: "Bash", ToolInput: input}
	want := agentperm.ToolKey("Bash", input)
	if got := toolKeyFor(post, "claude", ""); got != want {
		t.Fatalf("PostToolUse key = %q, want agentperm.ToolKey = %q", got, want)
	}
	// the raise and the report must agree on a reordered input: they are the same call
	reordered := post
	reordered.ToolInput = json.RawMessage(`{"description":"list","command":"ls"}`)
	if toolKeyFor(reordered, "claude", "") != want {
		t.Fatal("key order changed the key")
	}
	for name, c := range map[string]struct {
		ev            ccHookEvent
		agent, shadow string
	}{
		"pre tool":            {ccHookEvent{HookEventName: "PreToolUse", ToolName: "Bash", ToolInput: input}, "claude", ""},
		"stop":                {ccHookEvent{HookEventName: "Stop"}, "claude", ""},
		"no tool name":        {ccHookEvent{HookEventName: "PostToolUse"}, "claude", ""},
		"not the claude path": {post, "opencode", ""},
		"a shadow report":     {post, "claude", "/x/shadow.json"},
	} {
		if got := toolKeyFor(c.ev, c.agent, c.shadow); got != "" {
			t.Errorf("%s: key = %q, want none", name, got)
		}
	}
}

func TestDetailForTool(t *testing.T) {
	tests := []struct {
		name, tool, input, want string
	}{
		{"edit", "Edit", `{"file_path":"/a/b/foo.go"}`, "editing foo.go"},
		{"write", "Write", `{"file_path":"C:\\x\\y\\bar.ts"}`, "editing bar.ts"},
		{"read", "Read", `{"file_path":"/a/baz.md"}`, "reading baz.md"},
		{"bash", "Bash", `{"command":"go test ./..."}`, "running go test ./..."},
		{"edit missing path -> tool name", "Edit", `{}`, "Edit"},
		{"other tool -> name", "Grep", `{"pattern":"x"}`, "Grep"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if strings.Contains(tt.input, `C:\\`) {
				skipUnlessWindows(t)
			}
			if got := detailForTool(tt.tool, json.RawMessage(tt.input)); got != tt.want {
				t.Fatalf("detailForTool(%q) = %q, want %q", tt.tool, got, tt.want)
			}
		})
	}
}

func TestCanvasRevealFor(t *testing.T) {
	post := func(tool, path string) ccHookEvent {
		input, _ := json.Marshal(map[string]string{"file_path": path})
		return ccHookEvent{HookEventName: "PostToolUse", ToolName: tool, ToolInput: input}
	}
	root := t.TempDir()
	design := filepath.Join(root, ".superpowers", "design")
	board := filepath.Join(design, "dag-rail", "project", "Main.dc.html")
	hits := []struct {
		name    string
		ev      ccHookEvent
		address string
	}{
		{"write a board", post("Write", board), "canvas:dag-rail"},
		{"edit a board", post("Edit", board), "canvas:dag-rail"},
		{"forward slashes", post("Write", root+"/.superpowers/design/t/project/States.dc.html"), "canvas:t"},
		{"upper-case extension", post("Write", filepath.Join(design, "t", "project", "Main.DC.HTML")), "canvas:t"},
	}
	for _, c := range hits {
		address, cwd, ok := canvasRevealFor(c.ev)
		if !ok || address != c.address || cwd != root {
			t.Errorf("%s: got (%q, %q, %v), want (%q, %q, true)", c.name, address, cwd, ok, c.address, root)
		}
	}
	pre := post("Write", board)
	pre.HookEventName = "PreToolUse"
	misses := map[string]ccHookEvent{
		"before the write lands":  pre,
		"a read":                  post("Read", board),
		"canvas.json":             post("Write", filepath.Join(design, "t", "project", "canvas.json")),
		"a board outside project": post("Write", filepath.Join(design, "t", "Main.dc.html")),
		"a board in a nested dir": post("Write", filepath.Join(design, "t", "project", "sub", "Main.dc.html")),
		"a board under feedback":  post("Write", filepath.Join(design, "t", "feedback", "Main.dc.html")),
		"an ordinary source file": post("Write", filepath.Join(root, "src", "main.go")),
		"a relative path":         post("Write", filepath.Join(".superpowers", "design", "t", "project", "Main.dc.html")),
		"no file path":            {HookEventName: "PostToolUse", ToolName: "Write"},
	}
	for name, ev := range misses {
		if address, _, ok := canvasRevealFor(ev); ok {
			t.Errorf("%s: revealed %q", name, address)
		}
	}
}

func TestBrainstormRevealFor(t *testing.T) {
	post := func(tool, path string) ccHookEvent {
		input, _ := json.Marshal(map[string]string{"file_path": path})
		return ccHookEvent{HookEventName: "PostToolUse", ToolName: tool, ToolInput: input}
	}
	root := t.TempDir()
	file := filepath.Join(root, ".superpowers", "brainstorm", "consumer-lag-alerts", "brainstorm.json")
	hits := map[string]ccHookEvent{
		"write":           post("Write", file),
		"edit":            post("Edit", file),
		"multiedit":       post("MultiEdit", file),
		"forward slashes": post("Write", root+"/.superpowers/brainstorm/consumer-lag-alerts/brainstorm.json"),
	}
	for name, ev := range hits {
		address, cwd, ok := brainstormRevealFor(ev)
		if !ok || address != "brainstorm:consumer-lag-alerts" || cwd != root {
			t.Errorf("%s: got (%q, %q, %v)", name, address, cwd, ok)
		}
	}
	pre := post("Write", file)
	pre.HookEventName = "PreToolUse"
	misses := map[string]ccHookEvent{
		"before the write lands": pre,
		"a read":                 post("Read", file),
		"another file name":      post("Write", filepath.Join(root, ".superpowers", "brainstorm", "t", "notes.json")),
		"nested under the topic": post("Write", filepath.Join(root, ".superpowers", "brainstorm", "t", "x", "brainstorm.json")),
		"a relative path":        post("Write", filepath.Join(".superpowers", "brainstorm", "t", "brainstorm.json")),
		"no file path":           {HookEventName: "PostToolUse", ToolName: "Write"},
	}
	for name, ev := range misses {
		if address, _, ok := brainstormRevealFor(ev); ok {
			t.Errorf("%s: revealed %q", name, address)
		}
	}
}

func TestBrainstormContextFor(t *testing.T) {
	skill := func(name string) ccHookEvent {
		input, _ := json.Marshal(map[string]string{"skill": name})
		return ccHookEvent{HookEventName: "PostToolUse", ToolName: "Skill", ToolInput: input}
	}
	for _, name := range []string{"superpowers:brainstorming", "brainstorming"} {
		if !brainstormContextFor(skill(name)) {
			t.Errorf("%s: not ok", name)
		}
	}
	pre := skill("superpowers:brainstorming")
	pre.HookEventName = "PreToolUse"
	notSkill := skill("superpowers:brainstorming")
	notSkill.ToolName = "Read"
	for name, ev := range map[string]ccHookEvent{
		"another skill": skill("superpowers:writing-plans"),
		"another tool":  notSkill,
		"pre tool use":  pre,
	} {
		if brainstormContextFor(ev) {
			t.Errorf("%s: ok", name)
		}
	}

	out := skillContextOutput(skill("superpowers:brainstorming"), false)
	var parsed struct {
		HookSpecificOutput struct {
			HookEventName     string `json:"hookEventName"`
			AdditionalContext string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("output is not json: %v", err)
	}
	if parsed.HookSpecificOutput.HookEventName != "PostToolUse" || !strings.Contains(parsed.HookSpecificOutput.AdditionalContext, "arc:brainstorm") {
		t.Errorf("output = %q", out)
	}
	if skillContextOutput(skill("superpowers:writing-plans"), false) != "" {
		t.Error("another skill produced output")
	}
	if skillContextOutput(skill("superpowers:brainstorming"), true) != "" {
		t.Error("a run's agent was sent to arc:brainstorm")
	}
}

func TestDetailForToolBashTruncated(t *testing.T) {
	long := ""
	for i := 0; i < 100; i++ {
		long += "x"
	}
	got := detailForTool("Bash", json.RawMessage(`{"command":"`+long+`"}`))
	if len(got) > len("running ")+60 {
		t.Fatalf("bash detail not truncated: len=%d", len(got))
	}
}

func TestReadLastModelAndTitle(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "transcript.jsonl")
	content := `{"type":"assistant","message":{"model":"claude-sonnet-4-6","content":[]}}
{"type":"ai-title","aiTitle":"First title"}
{"type":"user","message":{"content":"hi"}}
{"type":"assistant","message":{"model":"claude-opus-4-8","content":[]}}
{"type":"ai-title","aiTitle":"Final \"quoted\" title"}
`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readLastModel(path); got != "claude-opus-4-8" {
		t.Fatalf("model = %q, want claude-opus-4-8", got)
	}
	if got := readLastTitle(path); got != `Final "quoted" title` {
		t.Fatalf("title = %q, want Final \"quoted\" title", got)
	}
}

// a "<synthetic>" turn (an interrupt, an API error) names no model: the row keeps the model before it
func TestReadLastModelSkipsSynthetic(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	content := `{"type":"assistant","message":{"model":"claude-opus-5-5","content":[]}}
{"type":"assistant","message":{"model":"<synthetic>","content":[]}}
`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readLastModel(path); got != "claude-opus-5-5" {
		t.Fatalf("model = %q, want claude-opus-5-5", got)
	}
}

const safeguardSwitchRecord = `{"type":"system","subtype":"model_refusal_fallback","content":"Opus 5.5's safeguards flagged this session.","scope":"session","originalModel":"claude-opus-5-5","fallbackModel":"claude-opus-4-8","timestamp":"2026-12-07T05:43:42.000Z"}`

// the safeguards' session switch reads while the session runs on the model it moved to, and not once a /model pick
// left it; a session nothing flagged, or one the record names no fallback for, reads none
func TestReadSafeguardSwitch(t *testing.T) {
	write := func(lines ...string) string {
		path := filepath.Join(t.TempDir(), "t.jsonl")
		if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		return path
	}
	on55 := `{"type":"assistant","message":{"model":"claude-opus-5-5","content":[]}}`
	on48 := `{"type":"assistant","message":{"model":"claude-opus-4-8","content":[]}}`

	moved := write(on55, safeguardSwitchRecord, on48)
	got := readSafeguardSwitch(moved, readLastModel(moved))
	want := &baseds.AgentSafeguardSwitch{From: "claude-opus-5-5", To: "claude-opus-4-8", Ts: time.Date(2026, 12, 7, 5, 43, 42, 0, time.UTC).UnixMilli()}
	if got == nil || *got != *want {
		t.Fatalf("moved session = %+v, want %+v", got, want)
	}
	if back := write(on55, safeguardSwitchRecord, on48, on55); readSafeguardSwitch(back, readLastModel(back)) != nil {
		t.Fatal("a session picked back onto Opus 5.5 still reads the switch")
	}
	if plain := write(on55, on48); readSafeguardSwitch(plain, readLastModel(plain)) != nil {
		t.Fatal("a session nothing flagged reads a switch")
	}
	once := strings.Replace(safeguardSwitchRecord, `"scope":"session"`, `"scope":"message"`, 1)
	if p := write(on55, once, on48); readSafeguardSwitch(p, readLastModel(p)) != nil {
		t.Fatal("a flag answered once on the fallback reads as a session switch")
	}
	if readSafeguardSwitch("/no/such/file", "claude-opus-4-8") != nil {
		t.Fatal("a missing transcript reads a switch")
	}
}

// the record stays where the flag came: a long session on the fallback model past the tail still finds it
func TestReadSafeguardSwitchPastTheTail(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	filler := `{"type":"assistant","message":{"model":"claude-opus-4-8","content":[{"type":"text","text":"` +
		strings.Repeat("x", 1000) + `"}]}}`
	lines := []string{safeguardSwitchRecord}
	for range 2 * transcriptTailBytes / len(filler) {
		lines = append(lines, filler)
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readSafeguardSwitch(path, "claude-opus-4-8"); got == nil || got.To != "claude-opus-4-8" {
		t.Fatalf("switch past the tail = %+v, want one to claude-opus-4-8", got)
	}
}

// a compaction's boundary record, as Claude Code writes it (compactMetadata trimmed to the fields that matter here)
func compactBoundaryRecord(postTokens string) string {
	return `{"type":"system","subtype":"compact_boundary","content":"Conversation compacted","compactMetadata":{"trigger":"manual","preTokens":284425,` +
		postTokens + `"durationMs":39805}}`
}

// the newest compact_boundary record's postTokens is what the compaction left; none, or one with no postTokens, is 0
func TestLastCompactTokens(t *testing.T) {
	older := compactBoundaryRecord(`"postTokens":22950,`)
	newer := compactBoundaryRecord(`"postTokens":14000,`)
	noTokens := compactBoundaryRecord("")
	reply := `{"type":"assistant","message":{"model":"claude-opus-5-5","content":[{"type":"text","text":"ok"}]}}`
	// text that only talks about the record is no record
	talk := `{"type":"user","message":{"content":"the \"compact_boundary\" record holds \"postTokens\":99"}}`
	// a row of another type with the same subtype is not a boundary (cache-core.ts starts over only at a system row)
	notSystem := `{"type":"attachment","subtype":"compact_boundary","compactMetadata":{"postTokens":77}}`
	cases := []struct {
		name  string
		lines []string
		want  int
	}{
		{"the newest of two boundaries", []string{older, reply, newer, reply}, 14000},
		{"one boundary", []string{reply, older}, 22950},
		{"no boundary", []string{reply, reply}, 0},
		{"no lines", nil, 0},
		{"blank lines", []string{"", ""}, 0},
		{"the newest boundary names no postTokens", []string{older, noTokens}, 0},
		{"talk about the record is skipped", []string{newer, talk}, 14000},
		{"a row of another type is skipped", []string{newer, notSystem}, 14000},
		{"a half-written line is skipped", []string{newer, `{"type":"system","subtype":"compact_bound`}, 14000},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := lastCompactTokens(c.lines); got != c.want {
				t.Fatalf("lastCompactTokens = %d, want %d", got, c.want)
			}
		})
	}
}

// a compaction writes its summary and the files it keeps right after the boundary (143 KB at the median over 411
// compactions, 386 KB at most), so the boundary sits well past the usual 64 KB tail when SessionStart reports
func TestCompactTokensForReadsPastTheUsualTail(t *testing.T) {
	filler := `{"type":"user","isCompactSummary":true,"message":{"content":"` + strings.Repeat("s", 4000) + `"}}`
	lines := []string{compactBoundaryRecord(`"postTokens":14000,`)}
	for len(strings.Join(lines, "\n")) < 400*1024 {
		lines = append(lines, filler)
	}
	path := filepath.Join(t.TempDir(), "t.jsonl")
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	compact := ccHookEvent{HookEventName: "SessionStart", Source: "compact"}
	if got := compactTokensFor(compact, "claude", "", path); got != 14000 {
		t.Fatalf("compactTokensFor = %d, want 14000 from a boundary 400 KB before the end", got)
	}
}

// only the SessionStart of a compaction carries the size: a start, a resume, a /clear and every other hook do not,
// and neither does a report that is not Claude Code's own or names no transcript
func TestCompactTokensFor(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	if err := os.WriteFile(path, []byte(compactBoundaryRecord(`"postTokens":14000,`)+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name         string
		ev           ccHookEvent
		agent, shade string
		path         string
		want         int
	}{
		{"SessionStart after a compaction", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, "claude", "", path, 14000},
		{"SessionStart of a start", ccHookEvent{HookEventName: "SessionStart", Source: "startup"}, "claude", "", path, 0},
		{"SessionStart of a resume", ccHookEvent{HookEventName: "SessionStart", Source: "resume"}, "claude", "", path, 0},
		{"SessionStart of a /clear", ccHookEvent{HookEventName: "SessionStart", Source: "clear"}, "claude", "", path, 0},
		{"a Notification", ccHookEvent{HookEventName: "Notification", Source: "compact"}, "claude", "", path, 0},
		{"a Stop", ccHookEvent{HookEventName: "Stop"}, "claude", "", path, 0},
		{"the opencode plugin", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, "opencode", "", path, 0},
		{"a shadow transcript", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, "claude", path, path, 0},
		{"no transcript", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, "claude", "", "", 0},
		{"a transcript that is not there", ccHookEvent{HookEventName: "SessionStart", Source: "compact"}, "claude", "", filepath.Join(t.TempDir(), "gone.jsonl"), 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := compactTokensFor(c.ev, c.agent, c.shade, c.path); got != c.want {
				t.Fatalf("compactTokensFor = %d, want %d", got, c.want)
			}
		})
	}
}

func TestReadLastTitleMissing(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	os.WriteFile(path, []byte(`{"type":"assistant","message":{"model":"m"}}`+"\n"), 0o644)
	if got := readLastTitle(path); got != "" {
		t.Fatalf("title = %q, want empty", got)
	}
	if got := readLastModel("/no/such/file"); got != "" {
		t.Fatalf("model on missing file = %q, want empty", got)
	}
}

func TestReadLastTitleBeyondTail(t *testing.T) {
	// a big turn (a skill body, an image) pushes the last ai-title out of the tail window; the row must keep
	// it rather than fall back to head text
	path := filepath.Join(t.TempDir(), "t.jsonl")
	big := `{"type":"user","isMeta":true,"message":{"content":"` + strings.Repeat("x", transcriptTailBytes) + `"}}`
	content := `{"type":"ai-title","aiTitle":"Brainstorm the panel"}` + "\n" + big + "\n" + `{"type":"user","message":{"content":"yes, A"}}` + "\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readLastTitle(path); got != "Brainstorm the panel" {
		t.Fatalf("title = %q, want the ai-title from before the tail", got)
	}
}

func TestReadFirstUserPrompt(t *testing.T) {
	// the session's ask: meta turns (caveats, skill bodies) and tool_result-only turns are skipped, and later
	// answers to the agent never replace it
	path := filepath.Join(t.TempDir(), "t.jsonl")
	content := strings.Join([]string{
		`{"type":"user","isMeta":true,"message":{"content":"Caveat: local commands"}}`,
		`{"type":"assistant","message":{"content":[]}}`,
		`{"type":"user","message":{"content":[{"type":"tool_result","content":"r"}]}}`,
		`{"type":"user","message":{"content":"<command-name>/arc:brainstorm</command-name>\n<command-args>add more interaction</command-args>"}}`,
		`{"type":"user","isMeta":true,"message":{"content":[{"type":"text","text":"Base directory for this skill: C:\\x"}]}}`,
		`{"type":"user","message":{"content":"Mine by default"}}`,
		`{"type":"user","message":{"content":"brainstorm: approved"}}`,
	}, "\n")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := titleFromPrompt(readFirstUserPrompt(path)); got != "/arc:brainstorm add more interaction" {
		t.Fatalf("title = %q, want the first human prompt", got)
	}
}

// the first UserPromptSubmit comes before the transcript holds the prompt: the event's own prompt names the session,
// so the row never falls back to the project name between the launch title and the ai-title
func TestFirstPromptTitleFromEvent(t *testing.T) {
	dir := t.TempDir()
	empty := filepath.Join(dir, "empty.jsonl")
	if err := os.WriteFile(empty, []byte(`{"type":"system"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	submit := ccHookEvent{HookEventName: "UserPromptSubmit", Prompt: "\n  sao lag vậy\nmore"}
	if got := firstPromptTitle(submit, empty); got != "sao lag vậy" {
		t.Fatalf("empty transcript on submit: title = %q, want the event's prompt", got)
	}
	if got := firstPromptTitle(submit, filepath.Join(dir, "missing.jsonl")); got != "sao lag vậy" {
		t.Fatalf("no transcript file yet: title = %q, want the event's prompt", got)
	}
	// a later prompt never renames the session: the transcript's first one wins
	held := filepath.Join(dir, "held.jsonl")
	if err := os.WriteFile(held, []byte(`{"type":"user","message":{"content":"fix the build"}}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := firstPromptTitle(ccHookEvent{HookEventName: "UserPromptSubmit", Prompt: "and the tests"}, held); got != "fix the build" {
		t.Fatalf("title = %q, want the transcript's first prompt", got)
	}
	// only UserPromptSubmit carries a prompt
	if got := firstPromptTitle(ccHookEvent{HookEventName: "Stop", Prompt: "x"}, empty); got != "" {
		t.Fatalf("Stop on an empty transcript: title = %q, want empty", got)
	}
}

// a session opened with `!`: the shell run names it only until a typed prompt exists, never as raw tags
func TestReadFirstUserPromptShellRun(t *testing.T) {
	shell := []string{
		`{"type":"user","message":{"content":"<bash-input>ls</bash-input>"}}`,
		`{"type":"user","message":{"content":"<bash-stdout>a.go</bash-stdout><bash-stderr></bash-stderr>"}}`,
	}
	write := func(lines ...string) string {
		path := filepath.Join(t.TempDir(), "t.jsonl")
		if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")), 0o644); err != nil {
			t.Fatal(err)
		}
		return path
	}
	if got := titleFromPrompt(readFirstUserPrompt(write(shell...))); got != "! ls" {
		t.Fatalf("no prompt yet: title = %q, want %q", got, "! ls")
	}
	withPrompt := append(append([]string{}, shell...), `{"type":"user","message":{"content":"fix the build"}}`)
	if got := titleFromPrompt(readFirstUserPrompt(write(withPrompt...))); got != "fix the build" {
		t.Fatalf("title = %q, want the typed prompt", got)
	}
	// the output alone is no prompt
	if got := readFirstUserPrompt(write(shell[1])); got != "" {
		t.Fatalf("output alone -> %q, want empty", got)
	}
}

func TestReadFirstUserPromptNone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	os.WriteFile(path, []byte(`{"type":"assistant","message":{"content":"x"}}`+"\n"+`{"type":"user","message":{"content":[{"type":"tool_result","content":"r"}]}}`), 0o644)
	if got := readFirstUserPrompt(path); got != "" {
		t.Fatalf("no human turn -> %q, want empty", got)
	}
	if got := readFirstUserPrompt("/no/such/file"); got != "" {
		t.Fatalf("missing file -> %q, want empty", got)
	}
}

func TestTitleFromPrompt(t *testing.T) {
	tests := []struct{ name, in, want string }{
		{"already-clean text passes through", "/commit stage the diff", "/commit stage the diff"},
		{"first non-empty line only", "\n\n  do the thing  \nsecond line", "do the thing"},
		{"empty -> empty", "   \n  ", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := titleFromPrompt(tt.in); got != tt.want {
				t.Fatalf("titleFromPrompt(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestTitleFromPromptTruncatedByRune(t *testing.T) {
	got := titleFromPrompt(strings.Repeat("x", 200))
	if len([]rune(got)) != titleMax {
		t.Fatalf("truncated rune-len = %d, want %d", len([]rune(got)), titleMax)
	}
}

func TestTitleFromPromptSlashCommand(t *testing.T) {
	// Claude Code stores a slash-command turn as an XML-wrapped string, not clean text —
	// the fallback must unwrap it into a "/skill args" title.
	tests := []struct{ name, in, want string }{
		{"command with args",
			"<command-name>/brainstorming</command-name>\n            <command-message>brainstorming</command-message>\n            <command-args>design the memory tab</command-args>",
			"/brainstorming design the memory tab"},
		{"command without args",
			"<command-name>/brainstorming</command-name>\n            <command-message>brainstorming</command-message>\n            <command-args></command-args>",
			"/brainstorming"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := titleFromPrompt(tt.in); got != tt.want {
				t.Fatalf("titleFromPrompt(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestAgentHookRegistered(t *testing.T) {
	found, _, err := rootCmd.Find([]string{"agent-hook"})
	if err != nil || found == nil || found.Name() != "agent-hook" {
		t.Fatalf("agent-hook not registered: found=%v err=%v", found, err)
	}
}

func TestReadShadowSessionInfoAndFirstUser(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "ses_x.jsonl")
	content := `{"type":"session","id":"ses_x","title":"First title","ts":1}
{"type":"user","text":"fix the flaky test","ts":2}
{"type":"session","id":"ses_x","model":"openai/gpt-5.2-codex","title":"Final title","ts":3}
`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	model, title := readShadowSessionInfo(path)
	if model != "openai/gpt-5.2-codex" {
		t.Fatalf("model = %q, want openai/gpt-5.2-codex (last session record wins)", model)
	}
	if title != "Final title" {
		t.Fatalf("title = %q, want Final title", title)
	}
	if got := readShadowFirstUser(path); got != "fix the flaky test" {
		t.Fatalf("first user = %q, want fix the flaky test", got)
	}
}

func TestAgentHookFlagsRegistered(t *testing.T) {
	cmd, _, err := rootCmd.Find([]string{"agent-hook"})
	if err != nil || cmd == nil {
		t.Fatalf("agent-hook not found: %v", err)
	}
	if cmd.Flags().Lookup("agent") == nil {
		t.Fatal("agent-hook missing --agent flag")
	}
	if cmd.Flags().Lookup("shadow") == nil {
		t.Fatal("agent-hook missing --shadow flag")
	}
	if cmd.Flags().Lookup("state") == nil {
		t.Fatal("agent-hook missing --state flag")
	}
}

func TestHookDebugLine(t *testing.T) {
	home := t.TempDir()
	// os.UserHomeDir reads HOME on unix, USERPROFILE on windows — set both so the test is OS-agnostic.
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	logPath := filepath.Join(home, ".claude", "arc-hook-debug.log")

	// flag unset -> no file written
	t.Setenv("WAVETERM_HOOK_DEBUG", "")
	hookDebugLine("should-not-appear")
	if _, err := os.Stat(logPath); !os.IsNotExist(err) {
		t.Fatalf("log file should not exist when flag unset, stat err = %v", err)
	}

	// flag set -> line appended
	t.Setenv("WAVETERM_HOOK_DEBUG", "1")
	hookDebugLine("branch=no-blockid")
	b, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatalf("reading log: %v", err)
	}
	if !strings.Contains(string(b), "branch=no-blockid") {
		t.Fatalf("log missing message, got %q", string(b))
	}
}

func TestIsSubagentDispatch(t *testing.T) {
	for _, tt := range []struct {
		ev   ccHookEvent
		want bool
	}{
		{ccHookEvent{HookEventName: "PreToolUse", ToolName: "Agent"}, true},
		{ccHookEvent{HookEventName: "PreToolUse", ToolName: "Task"}, true},
		{ccHookEvent{HookEventName: "PostToolUse", ToolName: "Agent"}, false},
		{ccHookEvent{HookEventName: "PreToolUse", ToolName: "Bash"}, false},
	} {
		if got := isSubagentDispatch(tt.ev); got != tt.want {
			t.Errorf("isSubagentDispatch(%+v) = %v, want %v", tt.ev, got, tt.want)
		}
	}
}

// one session once dispatched 96 subagents: past the cap every call is refused, while a call already
// recorded (a re-run hook) keeps its place and another session has its own count
func TestSubagentCallAllowedCapsASession(t *testing.T) {
	dir := t.TempDir()
	for _, id := range []string{"t1", "t2", "t3"} {
		if !subagentCallAllowed(dir, "s1", id, 3) {
			t.Fatalf("call %s is within the cap of 3", id)
		}
	}
	for _, id := range []string{"t4", "t5"} {
		if subagentCallAllowed(dir, "s1", id, 3) {
			t.Fatalf("call %s is past the cap of 3", id)
		}
	}
	if !subagentCallAllowed(dir, "s1", "t2", 3) {
		t.Fatal("a call already recorded keeps its place within the cap")
	}
	if subagentCallAllowed(dir, "s1", "t4", 3) {
		t.Fatal("a refused call stays refused")
	}
	if !subagentCallAllowed(dir, "s2", "t9", 3) {
		t.Fatal("another session has its own count")
	}
}

// the ledger is bookkeeping: a call it cannot record is let through, never refused
func TestSubagentCallAllowedLetsThroughWhatItCannotRecord(t *testing.T) {
	dir := t.TempDir()
	for _, tt := range []struct{ session, toolUse string }{
		{"", "t1"},
		{"s1", ""},
		{"../escape", "t1"},
	} {
		if !subagentCallAllowed(dir, tt.session, tt.toolUse, 0) {
			t.Errorf("session %q tool use %q cannot be recorded and must be allowed", tt.session, tt.toolUse)
		}
	}
}

func TestSubagentCapDenialIsAPreToolUseDeny(t *testing.T) {
	var out struct {
		HookSpecificOutput struct {
			HookEventName            string `json:"hookEventName"`
			PermissionDecision       string `json:"permissionDecision"`
			PermissionDecisionReason string `json:"permissionDecisionReason"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(subagentCapDenial(), &out); err != nil {
		t.Fatalf("denial is not json: %v", err)
	}
	h := out.HookSpecificOutput
	if h.HookEventName != "PreToolUse" || h.PermissionDecision != "deny" {
		t.Fatalf("denial = %+v, want a PreToolUse deny", h)
	}
	for _, want := range []string{fmt.Sprintf("%d subagents", jarvis.MaxSubagents), "wsh runs start --plan"} {
		if !strings.Contains(h.PermissionDecisionReason, want) {
			t.Errorf("reason missing %q: %s", want, h.PermissionDecisionReason)
		}
	}
}

func TestSubagentNeedsApprovalSparesAnEngineRun(t *testing.T) {
	agent := ccHookEvent{HookEventName: "PreToolUse", ToolName: "Agent", ToolUseID: "t1"}
	for _, mode := range []string{"", "default", "auto", "acceptEdits", "plan"} {
		ev := agent
		ev.PermissionMode = mode
		if !subagentNeedsApproval(ev) {
			t.Errorf("mode %q: an Agent call should ask", mode)
		}
	}
	ev := agent
	ev.PermissionMode = "bypassPermissions"
	if subagentNeedsApproval(ev) {
		t.Error("bypassPermissions (an engine run's agent) should not ask")
	}
	if subagentNeedsApproval(ccHookEvent{HookEventName: "PreToolUse", ToolName: "Bash"}) {
		t.Error("a Bash call should not ask")
	}
}

func TestSubagentApprovalAskNamesTheSubagent(t *testing.T) {
	ev := ccHookEvent{
		HookEventName: "PreToolUse",
		ToolName:      "Agent",
		ToolInput:     json.RawMessage(`{"description":"Map facts for agent sleep","subagent_type":"Explore","model":"sonnet","run_in_background":true,"prompt":"..."}`),
	}
	var out struct {
		HookSpecificOutput struct {
			HookEventName            string `json:"hookEventName"`
			PermissionDecision       string `json:"permissionDecision"`
			PermissionDecisionReason string `json:"permissionDecisionReason"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(subagentApprovalAsk(ev), &out); err != nil {
		t.Fatalf("ask is not json: %v", err)
	}
	h := out.HookSpecificOutput
	if h.HookEventName != "PreToolUse" || h.PermissionDecision != "ask" {
		t.Fatalf("ask = %+v, want a PreToolUse ask", h)
	}
	for _, want := range []string{`"Map facts for agent sleep"`, "Explore on sonnet", "in the background"} {
		if !strings.Contains(h.PermissionDecisionReason, want) {
			t.Errorf("reason missing %q: %s", want, h.PermissionDecisionReason)
		}
	}
	if strings.Contains(h.PermissionDecisionReason, "haiku") {
		t.Errorf("a sonnet subagent should get no model hint: %s", h.PermissionDecisionReason)
	}
}

func TestSubagentApprovalAskHintsAModel(t *testing.T) {
	reasonFor := func(input string) string {
		ev := ccHookEvent{HookEventName: "PreToolUse", ToolName: "Agent", ToolInput: json.RawMessage(input)}
		var out struct {
			HookSpecificOutput struct {
				PermissionDecisionReason string `json:"permissionDecisionReason"`
			} `json:"hookSpecificOutput"`
		}
		if err := json.Unmarshal(subagentApprovalAsk(ev), &out); err != nil {
			t.Fatalf("ask is not json: %v", err)
		}
		return out.HookSpecificOutput.PermissionDecisionReason
	}
	unset := reasonFor(`{"description":"Find callers","prompt":"..."}`)
	for _, want := range []string{"general-purpose, no model set", "this session's (often Opus)", "haiku", "sonnet", "answer No (or Tab)"} {
		if !strings.Contains(unset, want) {
			t.Errorf("unset model: reason missing %q: %s", want, unset)
		}
	}
	opus := reasonFor(`{"description":"Find callers","model":"opus","prompt":"..."}`)
	if !strings.Contains(opus, "on opus") || !strings.Contains(opus, "fits haiku") {
		t.Errorf("opus model: reason should name it and hint a cheaper one: %s", opus)
	}
	if strings.Contains(opus, "no model set") {
		t.Errorf("opus model: reason should not call the model unset: %s", opus)
	}
}

func TestEffortOf(t *testing.T) {
	cases := []struct {
		raw  string
		want string
	}{
		{`{"hook_event_name":"PreToolUse","effort":{"level":"high"}}`, "high"},
		{`{"hook_event_name":"Stop","effort":{"level":"XHigh"}}`, "xhigh"},
		{`{"hook_event_name":"SessionStart"}`, ""},
		{`{"hook_event_name":"Stop","effort":{"level":"turbo"}}`, ""},
		{`{"hook_event_name":"Stop","effort":{}}`, ""},
	}
	for _, c := range cases {
		var ev ccHookEvent
		if err := json.Unmarshal([]byte(c.raw), &ev); err != nil {
			t.Fatalf("unmarshal %s: %v", c.raw, err)
		}
		if got := effortOf(ev); got != c.want {
			t.Errorf("effortOf(%s) = %q, want %q", c.raw, got, c.want)
		}
	}
}

// the line study adds to a turn: one JSON object on stdout, hookEventName first as Claude Code's docs show it
func TestStudyContextOutput(t *testing.T) {
	if got := studyContextOutput(""); got != "" {
		t.Fatalf("an empty context must print nothing, got %q", got)
	}
	got := studyContextOutput("The person is practicing English (level Easy).")
	want := `{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"The person is practicing English (level Easy)."}}`
	if got != want {
		t.Fatalf("studyContextOutput =\n%s\nwant\n%s", got, want)
	}
	if strings.Contains(got, "\n") {
		t.Fatalf("the output is one line, got %q", got)
	}
}

// quotes, newlines, angle brackets and non-ASCII text come back out of Claude Code's parse unchanged
func TestStudyContextOutputRoundTrips(t *testing.T) {
	ctx := "Reply in \"plain\" English <short> & clear.\nKeep terms: flaky → ổn định."
	var parsed struct {
		HookSpecificOutput struct {
			HookEventName     string `json:"hookEventName"`
			AdditionalContext string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal([]byte(studyContextOutput(ctx)), &parsed); err != nil {
		t.Fatalf("output is not JSON: %v", err)
	}
	if parsed.HookSpecificOutput.HookEventName != "UserPromptSubmit" {
		t.Errorf("hookEventName = %q, want UserPromptSubmit", parsed.HookSpecificOutput.HookEventName)
	}
	if parsed.HookSpecificOutput.AdditionalContext != ctx {
		t.Errorf("additionalContext = %q, want %q", parsed.HookSpecificOutput.AdditionalContext, ctx)
	}
}

// studyHookEnvOK is an eligible agent: a claude in an arcterm block, not nested, not a run's
func studyHookEnvOK() studyHookEnv {
	return studyHookEnv{Agent: "claude", BlockId: "blk-1"}
}

// asker counts the StudyPrompt calls a hook makes and answers with a fixed context
func studyAsker(context string, err error) (func(wshrpc.CommandStudyPromptData) (string, error), *[]wshrpc.CommandStudyPromptData) {
	var calls []wshrpc.CommandStudyPromptData
	return func(d wshrpc.CommandStudyPromptData) (string, error) {
		calls = append(calls, d)
		return context, err
	}, &calls
}

func TestAgentHookStudyAsksWithTheSessionAndPrompt(t *testing.T) {
	ask, calls := studyAsker("LINE", nil)
	ev := ccHookEvent{HookEventName: "UserPromptSubmit", SessionID: "sess-1", Prompt: "can you check why the build is fail"}
	out, err := studyPromptOutput(ev, studyHookEnvOK(), ask)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if out != studyContextOutput("LINE") {
		t.Fatalf("output = %q, want %q", out, studyContextOutput("LINE"))
	}
	want := wshrpc.CommandStudyPromptData{BlockId: "blk-1", Session: "sess-1", Prompt: "can you check why the build is fail"}
	if len(*calls) != 1 || (*calls)[0] != want {
		t.Fatalf("StudyPrompt calls = %+v, want exactly [%+v]", *calls, want)
	}
}

func TestAgentHookStudyEmptyContextPrintsNothing(t *testing.T) {
	ask, calls := studyAsker("", nil)
	ev := ccHookEvent{HookEventName: "UserPromptSubmit", SessionID: "s", Prompt: "hello there friend"}
	out, err := studyPromptOutput(ev, studyHookEnvOK(), ask)
	if out != "" || err != nil {
		t.Fatalf("study off: got (%q, %v), want nothing", out, err)
	}
	if len(*calls) != 1 {
		t.Fatalf("the hook asks wavesrv once even when the answer is empty, got %d calls", len(*calls))
	}
}

// any error, a timeout above all, leaves the turn as it was: no output, the error for the debug log
func TestAgentHookStudyErrorPrintsNothing(t *testing.T) {
	ask, _ := studyAsker("LINE", errors.New("rpc timeout"))
	ev := ccHookEvent{HookEventName: "UserPromptSubmit", SessionID: "s", Prompt: "hello there friend"}
	out, err := studyPromptOutput(ev, studyHookEnvOK(), ask)
	if out != "" {
		t.Fatalf("a failed ask must print nothing, got %q", out)
	}
	if err == nil || !strings.Contains(err.Error(), "rpc timeout") {
		t.Fatalf("the error must reach the caller for hookDebugLine, got %v", err)
	}
}

// the agents study leaves alone make no RPC at all: a run's agent, a nested claude, a service, opencode, no block,
// and every event but the person's prompt
func TestAgentHookStudyMakesNoRpcWhenNotEligible(t *testing.T) {
	prompt := ccHookEvent{HookEventName: "UserPromptSubmit", SessionID: "s", Prompt: "hello there friend"}
	cases := []struct {
		name string
		ev   ccHookEvent
		env  studyHookEnv
	}{
		{"a run agent", prompt, studyHookEnv{Agent: "claude", BlockId: "blk-1", RunAgent: true}},
		{"a nested claude", prompt, studyHookEnv{Agent: "claude", BlockId: "blk-1", Nested: true}},
		{"a service's claude", prompt, studyHookEnv{Agent: "claude", BlockId: "blk-svc", Service: "portfolio"}},
		{"no block", prompt, studyHookEnv{Agent: "claude"}},
		{"opencode", prompt, studyHookEnv{Agent: "opencode", BlockId: "blk-1"}},
		{"a shadow transcript", prompt, studyHookEnv{Agent: "claude", BlockId: "blk-1", Shadow: "/tmp/ses_x.jsonl"}},
		{"Stop", ccHookEvent{HookEventName: "Stop", SessionID: "s"}, studyHookEnvOK()},
		{"PostToolUse", ccHookEvent{HookEventName: "PostToolUse", SessionID: "s", ToolName: "Bash"}, studyHookEnvOK()},
		{"SessionStart", ccHookEvent{HookEventName: "SessionStart", SessionID: "s"}, studyHookEnvOK()},
	}
	for _, c := range cases {
		ask, calls := studyAsker("LINE", nil)
		out, err := studyPromptOutput(c.ev, c.env, ask)
		if out != "" || err != nil {
			t.Errorf("%s: got (%q, %v), want nothing", c.name, out, err)
		}
		if len(*calls) != 0 {
			t.Errorf("%s: made %d StudyPrompt calls, want none", c.name, len(*calls))
		}
	}
}

// a prompt of any length goes whole: wavesrv classifies it (a long paste is its call, not the hook's)
func TestAgentHookStudyPassesThePromptWhole(t *testing.T) {
	long := strings.Repeat("word ", 5000)
	ask, calls := studyAsker("LINE", nil)
	ev := ccHookEvent{HookEventName: "UserPromptSubmit", SessionID: "s", Prompt: long}
	if _, err := studyPromptOutput(ev, studyHookEnvOK(), ask); err != nil {
		t.Fatal(err)
	}
	if got := (*calls)[0].Prompt; got != long {
		t.Fatalf("prompt was cut: %d bytes sent, want %d", len(got), len(long))
	}
}

// the hook has 10 s in all and the person is waiting on the turn: the ask gets 2
func TestAgentHookStudyAskTimeout(t *testing.T) {
	if studyPromptTimeoutMs != 2000 {
		t.Fatalf("studyPromptTimeoutMs = %d, want 2000", studyPromptTimeoutMs)
	}
}
