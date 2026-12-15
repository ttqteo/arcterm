// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

const transcriptTailBytes = 64 * 1024

// a hook has 10s in all; the reveal only attaches, so the cockpit answers at once or not at all
const canvasRevealTimeoutMs = 2000

// a design-local board: <project>/.superpowers/design/<topic>/project/<Board>.dc.html. Mirrors BOARD_PATH in
// frontend/app/view/agents/canvasmodel.ts.
var canvasBoardPathRe = regexp.MustCompile(`(?i)^(.+?)[\\/]\.superpowers[\\/]design[\\/]([^\\/]+)[\\/]project[\\/][^\\/]+\.dc\.html$`)

// a brainstorm state file: <project>/.superpowers/brainstorm/<topic>/brainstorm.json. Mirrors
// parseBrainstormPath in frontend/app/view/agents/brainstormmodel.ts.
var brainstormFilePathRe = regexp.MustCompile(`(?i)^(.+?)[\\/]\.superpowers[\\/]brainstorm[\\/]([^\\/]+)[\\/]brainstorm\.json$`)

const brainstormContextText = "You are inside Arc. Also follow the arc:brainstorm skill for this brainstorm: keep its state in .superpowers/brainstorm/<topic>/brainstorm.json, where Arc shows it, instead of long playbacks in the terminal; use arc:design boards instead of the visual companion's server."

const bashDetailMax = 60
const titleMax = 72 // fallback head-text length cap (rune-safe)

// ccHookEvent is the subset of the Claude Code lifecycle-hook stdin payload we use.
type ccHookEvent struct {
	HookEventName    string          `json:"hook_event_name"`
	SessionID        string          `json:"session_id"`
	ToolName         string          `json:"tool_name"`
	ToolUseID        string          `json:"tool_use_id"`
	TranscriptPath   string          `json:"transcript_path"`
	Cwd              string          `json:"cwd"`
	ToolInput        json.RawMessage `json:"tool_input"`
	Source           string          `json:"source"`
	NotificationType string          `json:"notification_type"`
	PermissionMode   string          `json:"permission_mode"`
	Trigger          string          `json:"trigger"`
	// Prompt is what the person submitted, on UserPromptSubmit only
	Prompt string `json:"prompt"`
	// Reason is why a SessionEnd fired: clear, resume, logout, prompt_input_exit, other
	Reason string `json:"reason"`
	// Error is the kind of API error a StopFailure turn ended on: rate_limit, authentication_failed, server_error …
	Error string `json:"error"`
	// Effort is the reasoning effort the turn runs at, after any downgrade for the model; Claude Code sends it on the
	// hooks inside a turn (PreToolUse, PostToolUse, Stop …) for a model that takes effort, and leaves it out elsewhere
	Effort *struct {
		Level string `json:"level"`
	} `json:"effort"`
}

// effortOf is the effort level a hook event carries, lowercased, or "" when it carries none or one Chat cannot name
func effortOf(ev ccHookEvent) string {
	if ev.Effort == nil {
		return ""
	}
	level := strings.ToLower(strings.TrimSpace(ev.Effort.Level))
	if !baseds.IsEffortLevel(level) {
		return ""
	}
	return level
}

// stopFailureRateLimit is the StopFailure error of a turn that hit the usage limit
const stopFailureRateLimit = "rate_limit"

// agentEmission describes what to publish for one hook event. State=="" means no
// parent-state event (a clean no-op).
type agentEmission struct {
	State            string
	Detail           string
	AttachModelTitle bool
	// Ended marks the session's end: claude exited and its shell keeps running
	Ended bool
	// NotificationType is set for the waiting Notification cases only, so the phone can tell a permission
	// prompt from any other wait
	NotificationType string
}

func planEmission(ev ccHookEvent) agentEmission {
	switch ev.HookEventName {
	case "UserPromptSubmit":
		return agentEmission{State: baseds.AgentState_Working, AttachModelTitle: true}
	case "Stop":
		return agentEmission{State: baseds.AgentState_Idle, AttachModelTitle: true}
	case baseds.AgentHook_StopFailure:
		// an API error ended the turn, where no Stop fires: without this the agent read working until the stall check
		if ev.Error == stopFailureRateLimit {
			return agentEmission{State: baseds.AgentState_Idle, Detail: baseds.StopFailureDetail_UsageLimit}
		}
		return agentEmission{State: baseds.AgentState_Idle}
	case "Notification":
		switch ev.NotificationType {
		case "idle_prompt":
			return agentEmission{State: baseds.AgentState_Idle}
		// agent_needs_input is not one: Claude Code sends it when a turn ends and the session waits at its prompt (the
		// agents-view signal), right after Stop has reported idle, so mapping it to waiting showed every finished
		// session as asking until idle_prompt a minute later, and raised a false "Needs you"
		case "permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "":
			return agentEmission{State: baseds.AgentState_Waiting, NotificationType: ev.NotificationType}
		default:
			return agentEmission{}
		}
	case "PostToolUse":
		return agentEmission{State: baseds.AgentState_Working, AttachModelTitle: true}
	case "PermissionRequest":
		// the prompt itself: waiting, with the tool it wants to run (as Codex's PermissionRequest reports it). The
		// request's choices go to the chat card through permissionRaiseFor
		return agentEmission{State: baseds.AgentState_Waiting, Detail: detailForTool(ev.ToolName, ev.ToolInput)}
	case "PreToolUse":
		// a subagent the gate hook puts to the person: the session waits on that dialog, as on a permission prompt,
		// and the key that answers it reads working again (wshserver_promptanswer.go); the chat holds its keys meanwhile
		if subagentNeedsApproval(ev) {
			return agentEmission{State: baseds.AgentState_Waiting, Detail: detailForTool(ev.ToolName, ev.ToolInput)}
		}
		switch ev.ToolName {
		case "Task":
			return agentEmission{State: baseds.AgentState_Working, AttachModelTitle: true}
		case "AskUserQuestion":
			return agentEmission{State: baseds.AgentState_Asking}
		default:
			return agentEmission{State: baseds.AgentState_Working, Detail: detailForTool(ev.ToolName, ev.ToolInput), AttachModelTitle: true}
		}
	case "PreCompact":
		// a compaction is work the session cannot take typed input during, and it confirms a typed /compact.
		// an auto one is inside a turn that already reads working, or a background precompute after the turn
		// ended, which no Stop would close
		if ev.Trigger == "auto" {
			return agentEmission{}
		}
		return agentEmission{State: baseds.AgentState_Working, Detail: baseds.AgentDetail_Compacting}
	case "SessionStart":
		// the session is back at its prompt once the summary lands. an auto-compaction inside a turn reads
		// idle only until that turn's next tool reports working, and a wake typed then queues behind it.
		// a /clear lands at the prompt too, on a new transcript this event carries
		if ev.Source == "compact" || ev.Source == "clear" {
			return agentEmission{State: baseds.AgentState_Idle}
		}
		// a new session waits at its prompt and reports nothing else before its first prompt, so the cockpit kept
		// its launch placeholder, working: Chat showed "Working…" and Stop on a session nothing was sent to. a
		// launch with a prompt reports working from its UserPromptSubmit right after, and its transcript holds
		// no title yet
		if ev.Source == "startup" {
			return agentEmission{State: baseds.AgentState_Idle}
		}
		// a resumed session waits at its prompt and reports nothing else before its next prompt, so the cockpit
		// would show only its launch placeholder, named for the folder. its transcript already holds the title.
		// a --fork-session resume reports source "fork" (Claude Code 2.1.332): left out, a fork never reported in and
		// its row read "resuming…" until its first message
		if ev.Source == "resume" || ev.Source == "fork" {
			return agentEmission{State: baseds.AgentState_Idle, AttachModelTitle: true}
		}
	case "SessionEnd":
		// the shell outlives claude, and nothing else reports that the session is gone: the roster would keep
		// listing it, and a send would be typed into the shell. a /clear or /resume opens the next session in the
		// same claude
		if ev.Reason != "clear" && ev.Reason != "resume" {
			return agentEmission{State: baseds.AgentState_Idle, Ended: true}
		}
	}
	return agentEmission{}
}

func detailForTool(name string, input json.RawMessage) string {
	switch name {
	case "Edit", "Write", "MultiEdit":
		if fp := stringField(input, "file_path"); fp != "" {
			return "editing " + filepath.Base(fp)
		}
	case "Read":
		if fp := stringField(input, "file_path"); fp != "" {
			return "reading " + filepath.Base(fp)
		}
	case "Bash":
		if cmd := stringField(input, "command"); cmd != "" {
			return "running " + truncate(cmd, bashDetailMax)
		}
	}
	return name
}

// claudeHookReport is a report from Claude Code's own lifecycle hooks: not the opencode plugin's (agent), not a
// shadow transcript's (shadow).
func claudeHookReport(agent, shadow string) bool {
	return agent == "claude" && shadow == ""
}

// permissionRaiseFor is the request a Claude PermissionRequest hook queues for the chat's permission card, with
// the tool's input as Claude sent it. oref is the block the status is reported on. A subagent dispatch the gate hook
// puts to the person (subagentNeedsApproval) is raised the same way: the dialog its ask puts up fires PermissionRequest
// like any other (Claude Code 2.1.322, default and auto modes). Its PreToolUse report raises nothing: a second request
// for the one call outlived the dialog (Allow drops one, and the call's PostToolUse is then spent on the answered
// note), and its Allow typed `1` into Claude Code's box, ahead of the next message.
func permissionRaiseFor(ev ccHookEvent, agent, shadow, oref string) (wshrpc.CommandAgentPermissionRaiseData, bool) {
	if ev.HookEventName != "PermissionRequest" || ev.ToolName == "" || !claudeHookReport(agent, shadow) {
		return wshrpc.CommandAgentPermissionRaiseData{}, false
	}
	return wshrpc.CommandAgentPermissionRaiseData{ORef: oref, ToolName: ev.ToolName, ToolInput: ev.ToolInput}, true
}

// toolKeyFor is the tool key a Claude PostToolUse report carries, which retires the permission request that
// granted the tool. agentperm.ToolKey is the one function that keys a call, here and in wavesrv.
func toolKeyFor(ev ccHookEvent, agent, shadow string) string {
	if ev.HookEventName != "PostToolUse" || ev.ToolName == "" || !claudeHookReport(agent, shadow) {
		return ""
	}
	return agentperm.ToolKey(ev.ToolName, ev.ToolInput)
}

// isSubagentDispatch reports whether ev is about to start a subagent: Claude Code's Agent tool, named Task
// before it.
func isSubagentDispatch(ev ccHookEvent) bool {
	return ev.HookEventName == "PreToolUse" && (ev.ToolName == "Agent" || ev.ToolName == "Task")
}

// subagentLedgerDir holds a file per claude session with a line per Agent call its hook saw. A parallel
// batch's hooks all run before any of its subagents has a transcript, so counting the session's
// subagents/ dir would let the whole batch past the cap; the order of the ledger's lines settles it.
func subagentLedgerDir() string {
	return filepath.Join(os.TempDir(), "arc-subagents")
}

// subagentCallAllowed records an Agent call in its session's ledger and reports whether it falls within
// max. A call already recorded keeps its first place. Any failure allows the call: the hook's own
// bookkeeping must never break the turn.
func subagentCallAllowed(dir, sessionID, toolUseID string, max int) bool {
	if sessionID == "" || toolUseID == "" || filepath.Base(sessionID) != sessionID {
		return true
	}
	if os.MkdirAll(dir, 0o755) != nil {
		return true
	}
	path := filepath.Join(dir, sessionID+".log")
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return true
	}
	// one append per call: concurrent hooks interleave whole lines, never parts of one
	_, err = f.WriteString(toolUseID + "\n")
	f.Close()
	if err != nil {
		return true
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return true
	}
	seen := map[string]bool{}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == toolUseID {
			return len(seen) < max
		}
		if line != "" {
			seen[line] = true
		}
	}
	return true
}

// preToolUseDecision is a PreToolUse hook's answer: "deny" or "ask", with the reason claude shows.
func preToolUseDecision(decision, reason string) []byte {
	out, _ := json.Marshal(map[string]any{
		"hookSpecificOutput": map[string]any{
			"hookEventName":            "PreToolUse",
			"permissionDecision":       decision,
			"permissionDecisionReason": reason,
		},
	})
	return out
}

// subagentCapDenial is the PreToolUse decision that refuses an Agent call past jarvis.MaxSubagents.
func subagentCapDenial() []byte {
	return preToolUseDecision("deny", subagentCapReason())
}

// subagentCapReason is what claude is told when the session cap refuses a subagent; wsh tokengate says the same
func subagentCapReason() string {
	return fmt.Sprintf("arcterm caps a session at %d subagents, and this one has dispatched them all. Do the rest of this work yourself, in this session. A plan too big for that is an engine run (`wsh runs start --plan <file>`), not a subagent per task.", jarvis.MaxSubagents)
}

// subagentsDispatched is how many Agent calls the session's ledger holds, each counted once; 0 when it has none
func subagentsDispatched(dir, sessionID string) int {
	if sessionID == "" || filepath.Base(sessionID) != sessionID {
		return 0
	}
	data, err := os.ReadFile(filepath.Join(dir, sessionID+".log"))
	if err != nil {
		return 0
	}
	seen := map[string]bool{}
	for _, line := range strings.Split(string(data), "\n") {
		if line = strings.TrimSpace(line); line != "" {
			seen[line] = true
		}
	}
	return len(seen)
}

// subagentNeedsApproval reports whether an Agent call waits on the person. A subagent rereads its whole
// context on every tool call, so one Explore can spend millions of tokens unseen. An engine run's agents
// run with --dangerously-skip-permissions (bypassPermissions) and nobody to answer, so they are never asked.
func subagentNeedsApproval(ev ccHookEvent) bool {
	return isSubagentDispatch(ev) && ev.PermissionMode != "bypassPermissions"
}

// subagentApprovalAsk is the PreToolUse decision that puts an Agent call to the person, naming what it
// would start.
func subagentApprovalAsk(ev ccHookEvent) []byte {
	var in struct {
		Description  string `json:"description"`
		SubagentType string `json:"subagent_type"`
		Model        string `json:"model"`
		Background   bool   `json:"run_in_background"`
	}
	_ = json.Unmarshal(ev.ToolInput, &in)
	what := in.SubagentType
	if what == "" {
		what = "general-purpose"
	}
	// the payload carries no session model, so an unset one is named as unset: it falls to the type's own
	// model or, failing that, this session's, which is often Opus
	if in.Model != "" {
		what += " on " + in.Model
	} else {
		what += ", no model set"
	}
	if in.Background {
		what += ", in the background"
	}
	if in.Description != "" {
		what = fmt.Sprintf("%q (%s)", in.Description, what)
	}
	reason := "Start a subagent: " + what + "? It rereads its whole context on every tool call, which can cost millions of tokens. arcterm asks before each one."
	if in.Model == "" || strings.Contains(strings.ToLower(in.Model), "opus") {
		reason += " " + subagentModelHint(in.Model)
	}
	return preToolUseDecision("ask", reason)
}

// subagentModelHint names the cheaper model a subagent's work may fit, and how to switch to it from the prompt.
func subagentModelHint(model string) string {
	hint := "Collecting (search, list, grep) fits haiku; code and judging fit sonnet."
	if model == "" {
		hint = "With no model set it runs on its agent type's model, or this session's (often Opus). " + hint
	}
	return hint + " To change it, answer No (or Tab) and name the model."
}

// canvasRevealFor names the canvas an agent just wrote a board of, and the project it sits in, so the
// cockpit attaches it without the agent asking. ok is false for every other event.
func canvasRevealFor(ev ccHookEvent) (address string, cwd string, ok bool) {
	if ev.HookEventName != "PostToolUse" {
		return "", "", false
	}
	switch ev.ToolName {
	case "Write", "Edit", "MultiEdit":
	default:
		return "", "", false
	}
	m := canvasBoardPathRe.FindStringSubmatch(stringField(ev.ToolInput, "file_path"))
	if m == nil || !filepath.IsAbs(m[1]) {
		return "", "", false
	}
	return "canvas:" + m[2], m[1], true
}

// brainstormRevealFor names the brainstorm an agent just wrote the state file of, and the project it sits
// in, so the cockpit attaches it without the agent asking. ok is false for every other event.
func brainstormRevealFor(ev ccHookEvent) (address string, cwd string, ok bool) {
	if ev.HookEventName != "PostToolUse" {
		return "", "", false
	}
	switch ev.ToolName {
	case "Write", "Edit", "MultiEdit":
	default:
		return "", "", false
	}
	m := brainstormFilePathRe.FindStringSubmatch(stringField(ev.ToolInput, "file_path"))
	if m == nil || !filepath.IsAbs(m[1]) {
		return "", "", false
	}
	return "brainstorm:" + m[2], m[1], true
}

// brainstormContextFor reports whether the event is the superpowers brainstorming skill starting, the
// moment the arc:brainstorm skill's instructions are injected beside it.
func brainstormContextFor(ev ccHookEvent) bool {
	if ev.HookEventName != "PostToolUse" || ev.ToolName != "Skill" {
		return false
	}
	switch stringField(ev.ToolInput, "skill") {
	case "superpowers:brainstorming", "brainstorming":
		return true
	}
	return false
}

// skillContextOutput is the hook output that adds the brainstorm context to the turn, "" when the event
// is not a brainstorming skill start, or the agent is a run's: its prompt routes every question through the
// cockpit's ask tool, and arc:brainstorm would ask in the terminal instead.
func skillContextOutput(ev ccHookEvent, runAgent bool) string {
	if runAgent || !brainstormContextFor(ev) {
		return ""
	}
	out, err := json.Marshal(map[string]any{"hookSpecificOutput": map[string]string{
		"hookEventName":     "PostToolUse",
		"additionalContext": brainstormContextText,
	}})
	if err != nil {
		return ""
	}
	return string(out)
}

// the person is waiting on the turn and the hook has 10 s in all: wavesrv's answer is a lookup in its notes and a line of
// text, so it gets 2
const studyPromptTimeoutMs = 2000

// studyHookEnv is what decides whether a hook event gets English study mode's context line, read from the hook's flags
// and environment: the checks the status report makes, and whether the agent is a run's.
type studyHookEnv struct {
	Agent    string // --agent: claude or opencode
	Shadow   string // --shadow: an opencode shadow transcript
	BlockId  string // WAVETERM_BLOCKID
	Service  string // ARC_SERVICE: a claude a service ran
	Nested   bool   // a claude nested in the block's agent
	RunAgent bool   // ARC_RUN_AGENT: an agent an Arc run started; study leaves it alone
}

// studyContextEligible is true for the person's prompt in a claude agent in an arcterm block that is not nested, not a
// service's and not a run's (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, "Who is eligible"). Pure.
func studyContextEligible(ev ccHookEvent, env studyHookEnv) bool {
	return ev.HookEventName == "UserPromptSubmit" &&
		claudeHookReport(env.Agent, env.Shadow) &&
		reportsToBlock(env.BlockId, env.Service) &&
		!env.Nested && !env.RunAgent
}

// studyContextOutput is what UserPromptSubmit prints to add context to the turn: hookSpecificOutput.additionalContext,
// one JSON line. "" when there is no context (study off), so the hook prints nothing. Pure.
func studyContextOutput(ctx string) string {
	if ctx == "" {
		return ""
	}
	type hookOutput struct {
		HookEventName     string `json:"hookEventName"`
		AdditionalContext string `json:"additionalContext"`
	}
	out, err := json.Marshal(struct {
		HookSpecificOutput hookOutput `json:"hookSpecificOutput"`
	}{hookOutput{HookEventName: "UserPromptSubmit", AdditionalContext: ctx}})
	if err != nil {
		return ""
	}
	return string(out)
}

// studyPromptOutput is the stdout of a UserPromptSubmit hook for English study mode: wavesrv's context line for this
// prompt as hook output, or "" when study is off, the agent is not eligible (no ask is made then) or the ask failed. An
// error comes back only for the debug log: a failed ask must not touch the turn. ask is the StudyPrompt rpc.
func studyPromptOutput(ev ccHookEvent, env studyHookEnv, ask func(wshrpc.CommandStudyPromptData) (string, error)) (string, error) {
	if !studyContextEligible(ev, env) {
		return "", nil
	}
	ctx, err := ask(wshrpc.CommandStudyPromptData{BlockId: env.BlockId, Session: ev.SessionID, Prompt: ev.Prompt})
	if err != nil {
		return "", err
	}
	return studyContextOutput(ctx), nil
}

// askStudyPrompt is StudyPrompt over the hook's rpc client.
func askStudyPrompt(data wshrpc.CommandStudyPromptData) (string, error) {
	rtn, err := wshclient.StudyPromptCommand(RpcClient, data, &wshrpc.RpcOpts{Timeout: studyPromptTimeoutMs})
	if err != nil || rtn == nil {
		return "", err
	}
	return rtn.Context, nil
}

func stringField(raw json.RawMessage, field string) string {
	if len(raw) == 0 {
		return ""
	}
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return ""
	}
	if s, ok := m[field].(string); ok {
		return s
	}
	return ""
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// tailLines returns the lines in the last transcriptTailBytes of path. Any error yields nil.
func tailLines(path string) []string {
	lines, _ := tailLinesN(path, transcriptTailBytes)
	return lines
}

// tailLinesN returns the lines in the last n bytes of path, as tailLines does, and whether that is the whole file.
func tailLinesN(path string, n int64) ([]string, bool) {
	lines, whole, err := readTail(path, n)
	if err != nil {
		return nil, true
	}
	return lines, whole
}

// readTailLines returns the lines in the last maxBytes of path, dropping the
// partial leading line that a mid-file read produces.
func readTailLines(path string, maxBytes int64) ([]string, error) {
	lines, _, err := readTail(path, maxBytes)
	return lines, err
}

// readTail returns the lines in the last n bytes of path, less the partial leading line a mid-file read produces,
// and whether they are the whole file.
func readTail(path string, n int64) ([]string, bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, false, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, false, err
	}
	start := int64(0)
	if st.Size() > n {
		start = st.Size() - n
	}
	if _, err := f.Seek(start, io.SeekStart); err != nil {
		return nil, false, err
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, false, err
	}
	lines := strings.Split(string(data), "\n")
	if start > 0 && len(lines) > 0 {
		lines = lines[1:]
	}
	return lines, start == 0, nil
}

func readLastModel(path string) string {
	model := ""
	for _, ln := range tailLines(path) {
		ln = strings.TrimSpace(ln)
		if ln == "" {
			continue
		}
		var rec struct {
			Message struct {
				Model string `json:"model"`
			} `json:"message"`
		}
		// a "<synthetic>" turn (an interrupt, an API error) names no model, so the one before it stands
		if json.Unmarshal([]byte(ln), &rec) == nil && rec.Message.Model != "" && rec.Message.Model != "<synthetic>" {
			model = rec.Message.Model
		}
	}
	return model
}

// readSafeguardSwitch is the switch Claude's safeguards made to this session, nil when they made none or the session
// has left the model they moved it to (a /model pick). Claude Code writes a model_refusal_fallback record scoped
// "session" when a flag moves the whole session; a first flag it answers once on the fallback writes none. The record
// stays where the flag came, so a session on Claude Code's fallback model that misses it in the tail reads the whole
// file, and any other session reads only the tail.
func readSafeguardSwitch(path, model string) *baseds.AgentSafeguardSwitch {
	if model == "" {
		return nil
	}
	lines, whole := tailLinesN(path, transcriptTailBytes)
	sw := lastSafeguardSwitch(lines)
	if sw == nil && !whole && strings.EqualFold(model, council.SafeguardFallback) {
		data, err := os.ReadFile(path)
		if err != nil {
			return nil
		}
		sw = lastSafeguardSwitch(strings.Split(string(data), "\n"))
	}
	if sw == nil || !strings.EqualFold(sw.To, model) {
		return nil
	}
	return sw
}

// lastSafeguardSwitch is the last session-wide model_refusal_fallback record among lines, nil when there is none.
func lastSafeguardSwitch(lines []string) *baseds.AgentSafeguardSwitch {
	for i := len(lines) - 1; i >= 0; i-- {
		if !strings.Contains(lines[i], `"model_refusal_fallback"`) {
			continue
		}
		var rec struct {
			Subtype       string `json:"subtype"`
			Scope         string `json:"scope"`
			OriginalModel string `json:"originalModel"`
			FallbackModel string `json:"fallbackModel"`
			Timestamp     string `json:"timestamp"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(lines[i])), &rec) != nil || rec.Subtype != "model_refusal_fallback" ||
			rec.Scope != "session" || rec.FallbackModel == "" {
			continue
		}
		sw := &baseds.AgentSafeguardSwitch{From: rec.OriginalModel, To: rec.FallbackModel}
		if t, err := time.Parse(time.RFC3339Nano, rec.Timestamp); err == nil {
			sw.Ts = t.UnixMilli()
		}
		return sw
	}
	return nil
}

// compactTailBytes is how far back the SessionStart of a compaction reads for the compaction's boundary record. The
// compaction writes its summary and the files it keeps right after the boundary: 143 KB at the median over 411
// compactions, 386 KB at most, so the usual transcriptTailBytes (64 KB) would miss the boundary most of the time.
const compactTailBytes = 1 << 20

// compactTokensFor is what the SessionStart of a compaction reports a compaction left in the context window, in
// tokens: the postTokens of its boundary record, which Claude Code's own measure reads from before the compaction
// until the next reply. 0 for any other report, a transcript that is not there, or a boundary that names none.
func compactTokensFor(ev ccHookEvent, agent, shadow, transcriptPath string) int {
	if ev.HookEventName != "SessionStart" || ev.Source != "compact" || transcriptPath == "" || !claudeHookReport(agent, shadow) {
		return 0
	}
	lines, err := readTailLines(transcriptPath, compactTailBytes)
	if err != nil {
		return 0
	}
	return lastCompactTokens(lines)
}

// lastCompactTokens is the postTokens of the newest compact_boundary record among lines: what the compaction left in
// the context window. 0 when there is no such record, or the newest names none (an older one is another compaction's).
func lastCompactTokens(lines []string) int {
	for i := len(lines) - 1; i >= 0; i-- {
		if !strings.Contains(lines[i], `"compact_boundary"`) {
			continue
		}
		var rec struct {
			Type            string `json:"type"`
			Subtype         string `json:"subtype"`
			CompactMetadata struct {
				PostTokens int `json:"postTokens"`
			} `json:"compactMetadata"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(lines[i])), &rec) != nil || rec.Type != "system" || rec.Subtype != "compact_boundary" {
			continue
		}
		return max(0, rec.CompactMetadata.PostTokens)
	}
	return 0
}

// readLastTitle returns the last ai-title in the transcript. Claude Code rewrites it every few turns, but one
// big turn (a skill body, an image) can push it past the tail, so a miss there reads the whole file.
func readLastTitle(path string) string {
	lines, whole := tailLinesN(path, transcriptTailBytes)
	if title := lastTitle(lines); title != "" || whole {
		return title
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return lastTitle(strings.Split(string(data), "\n"))
}

func lastTitle(lines []string) string {
	title := ""
	for _, ln := range lines {
		// cheap prefilter: a whole-file read would otherwise unmarshal every multi-KB message
		if !strings.Contains(ln, `"aiTitle"`) {
			continue
		}
		ln = strings.TrimSpace(ln)
		var rec struct {
			Type    string `json:"type"`
			AiTitle string `json:"aiTitle"`
		}
		if json.Unmarshal([]byte(ln), &rec) == nil && rec.Type == "ai-title" && rec.AiTitle != "" {
			title = rec.AiTitle
		}
	}
	return title
}

// userText extracts the human prose from a transcript user record's `content`, which is either a bare
// string or an array of content blocks. Only `text` blocks count; tool_result blocks are skipped, so a
// tool_result-only user turn yields "" (it isn't something the human typed).
func userText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return strings.TrimSpace(s)
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &blocks) == nil {
		parts := make([]string, 0, len(blocks))
		for _, b := range blocks {
			if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
				parts = append(parts, strings.TrimSpace(b.Text))
			}
		}
		return strings.TrimSpace(strings.Join(parts, " "))
	}
	return ""
}

var bashInputRe = regexp.MustCompile(`(?s)^<bash-input>(.*)</bash-input>$`)

// readFirstUserPrompt returns the text of the first user turn the human typed: the session's ask, for the
// head-text fallback when there is no ai-title (Claude Code writes none for a session opened with a slash
// command). Not the latest turn: in a brainstorm that is an answer to the agent. Meta turns (caveats, skill
// bodies) are skipped. A `!` shell run is no prompt: it reads "! <command>" only when no typed prompt follows,
// and its output never counts. Mirrors the title rule in pkg/agentsessions (sessionTitle).
func readFirstUserPrompt(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	r := bufio.NewReader(f)
	shellRun := ""
	for {
		ln, err := r.ReadBytes('\n')
		var rec struct {
			Type    string `json:"type"`
			IsMeta  bool   `json:"isMeta"`
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(ln, &rec) == nil && rec.Type == "user" && !rec.IsMeta {
			txt := userText(rec.Message.Content)
			if m := bashInputRe.FindStringSubmatch(txt); m != nil {
				if shellRun == "" {
					shellRun = "! " + strings.TrimSpace(m[1])
				}
			} else if txt != "" && !strings.HasPrefix(txt, "<bash-stdout>") && !strings.HasPrefix(txt, "<bash-stderr>") {
				return txt
			}
		}
		if err != nil {
			return shellRun
		}
	}
}

// firstPromptTitle is the head-text title of a session with no ai-title: its first prompt. The first
// UserPromptSubmit fires before Claude Code writes that prompt to the transcript, so an empty transcript there
// takes the prompt the event carries: it is the first one. Without it the row fell back to the project name
// between the launch's own title and the ai-title.
func firstPromptTitle(ev ccHookEvent, transcriptPath string) string {
	if t := titleFromPrompt(readFirstUserPrompt(transcriptPath)); t != "" {
		return t
	}
	if ev.HookEventName == "UserPromptSubmit" {
		return titleFromPrompt(ev.Prompt)
	}
	return ""
}

// shadowSessionRecord is the `session` line of an opencode shadow transcript.
type shadowSessionRecord struct {
	Type  string `json:"type"`
	Model string `json:"model"`
	Title string `json:"title"`
}

// readShadowSessionInfo returns the model + title from the last `session` record in an opencode
// shadow transcript (the plugin refreshes it as the session gains a model/title).
func readShadowSessionInfo(path string) (model, title string) {
	for _, ln := range tailLines(path) {
		ln = strings.TrimSpace(ln)
		if ln == "" {
			continue
		}
		var rec shadowSessionRecord
		if json.Unmarshal([]byte(ln), &rec) == nil && rec.Type == "session" {
			if rec.Model != "" {
				model = rec.Model
			}
			if rec.Title != "" {
				title = rec.Title
			}
		}
	}
	return model, title
}

// readShadowFirstUser returns the first `user` record's text in an opencode shadow transcript.
func readShadowFirstUser(path string) string {
	for _, ln := range tailLines(path) {
		ln = strings.TrimSpace(ln)
		if ln == "" {
			continue
		}
		var rec struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		if json.Unmarshal([]byte(ln), &rec) == nil && rec.Type == "user" && strings.TrimSpace(rec.Text) != "" {
			return rec.Text
		}
	}
	return ""
}

func truncateRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

// xmlTagContent returns the trimmed text between <tag>…</tag> in s, or "" if absent.
func xmlTagContent(s, tag string) string {
	open, closeTag := "<"+tag+">", "</"+tag+">"
	i := strings.Index(s, open)
	if i < 0 {
		return ""
	}
	i += len(open)
	j := strings.Index(s[i:], closeTag)
	if j < 0 {
		return ""
	}
	return strings.TrimSpace(s[i : i+j])
}

// unwrapSlashCommand turns Claude Code's transcript encoding of a slash-command turn
//
//	<command-name>/foo</command-name> … <command-args>bar baz</command-args>
//
// into the clean "/foo bar baz" a human would recognize. Returns "" when the prompt isn't a
// slash-command blob, so callers fall through to plain head-text.
func unwrapSlashCommand(prompt string) string {
	name := xmlTagContent(prompt, "command-name")
	if name == "" {
		return ""
	}
	if args := xmlTagContent(prompt, "command-args"); args != "" {
		return name + " " + args
	}
	return name
}

// titleFromPrompt turns a user prompt into a head-text title: the first non-empty line, rune-truncated.
// A slash-command turn (e.g. "/brainstorming design X") is stored XML-wrapped in the transcript, so it
// is unwrapped to "/skill args" first. Empty prompt -> "".
func titleFromPrompt(prompt string) string {
	if cmd := unwrapSlashCommand(prompt); cmd != "" {
		prompt = cmd
	}
	for _, line := range strings.Split(prompt, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		return truncateRunes(line, titleMax)
	}
	return ""
}

var agentHookCmd = &cobra.Command{
	Use:                   "agent-hook",
	Short:                 "Claude Code lifecycle hook: report agent status to the arcterm cockpit",
	Args:                  cobra.NoArgs,
	RunE:                  agentHookRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
	SilenceErrors:         true,
	SilenceUsage:          true,
}

var (
	agentHookAgent  string
	agentHookShadow string
	agentHookState  string
	agentHookGate   bool

	agentHookSkillContext bool
	// agentHookEndConversation is the synchronous PreToolUse hook on Claude's EndConversation tool: it asks the cockpit
	// to close the agent's tab, as the person's own close would
	agentHookEndConversation bool
)

func init() {
	rootCmd.AddCommand(agentHookCmd)
	agentHookCmd.Flags().StringVar(&agentHookAgent, "agent", "claude", "agent identity to stamp (claude | opencode)")
	agentHookCmd.Flags().StringVar(&agentHookShadow, "shadow", "", "opencode shadow transcript path to report as the transcript")
	agentHookCmd.Flags().StringVar(&agentHookState, "state", "", "explicit agent state (opencode path; claude derives it from the hook payload)")
	agentHookCmd.Flags().BoolVar(&agentHookGate, "gate", false, "decide a subagent dispatch (cap, then ask) and report nothing")
	agentHookCmd.Flags().BoolVar(&agentHookSkillContext, "skill-context", false, "print the context a started skill adds to the turn, and report nothing")
	agentHookCmd.Flags().BoolVar(&agentHookEndConversation, "end-conversation", false, "close the agent's tab as it ends its conversation, and report nothing")
}

// endConversationClosesTab says whether an EndConversation call closes its agent's tab. Not in an agent an Arc run
// started: its tab is the run's to close, and a run that lost a task tab would wait on it. Pure.
func endConversationClosesTab(ev ccHookEvent, runAgent string) bool {
	return ev.ToolName == "EndConversation" && runAgent == ""
}

// endConversationClose asks the cockpit to close the tab of the agent that is ending its conversation. The tool only
// stops the chat; left alone the tab stays open with a dead conversation, and the person closes it by hand. Silent: a
// failure is only logged, and the tool goes on either way.
func endConversationClose(ev ccHookEvent) {
	if !endConversationClosesTab(ev, os.Getenv(jarvis.RunAgentEnv)) {
		return
	}
	jwt := os.Getenv(wshutil.WaveJwtTokenVarName)
	if jwt == "" || setupRpcClient(nil, jwt) != nil {
		hookDebugLine("skip: end-conversation close, no rpc client")
		return
	}
	if err := agentsCloseSelfDo(io.Discard, os.Getenv("WAVETERM_BLOCKID"), wshrpc.UiAgentCloseSelfViaEndConversation); err != nil {
		hookDebugLine("end-conversation close failed: " + err.Error())
	}
}

// hookDebugLine appends one diagnostic line to ~/.claude/arc-hook-debug.log when WAVETERM_HOOK_DEBUG
// is set. Best-effort and silent: a lifecycle hook must never write to stdout/stderr or fail the turn.
// The path is home-relative (not data-dir) so logging works even when the JWT/socket is unavailable —
// which is exactly the failure being diagnosed.
func hookDebugLine(msg string) {
	if os.Getenv("WAVETERM_HOOK_DEBUG") == "" {
		return
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	dir := filepath.Join(home, ".claude")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	f, err := os.OpenFile(filepath.Join(dir, "arc-hook-debug.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = f.WriteString(time.Now().Format(time.RFC3339) + " " + msg + "\n")
}

// agentHookRun always returns nil: a hook must never break the agent's turn.
// reportsToBlock says whether an agent hook has a block to report into: it runs inside an arcterm block, and not in a
// service's process tree (ARC_SERVICE), where a Claude the service runs (its page asking Claude, a script) inherits the
// service block's id and would make that block read as an agent, one the sleep regulator then stops. Pure.
func reportsToBlock(blockId, service string) bool {
	return blockId != "" && service == ""
}

func agentHookRun(cmd *cobra.Command, args []string) error {
	if !reportsToBlock(os.Getenv("WAVETERM_BLOCKID"), os.Getenv(wavebase.ArcServiceVarName)) {
		return nil // not inside an arcterm block, or inside a service; near-instant no-op (not logged: not an error)
	}
	// stamped before any rpc: the per-tool hooks run in the background, and wavesrv orders their reports
	// by when the hook started, not by when a slow one got through
	startedTs := time.Now().UnixMilli()
	// The opencode path (--shadow) supplies its state explicitly — the plugin derives it from
	// opencode events. The claude path derives state from the lifecycle-hook payload on stdin.
	ev := ccHookEvent{}
	if agentHookShadow == "" {
		raw, err := io.ReadAll(os.Stdin)
		if err != nil {
			hookDebugLine("skip: read stdin failed")
			return nil
		}
		if json.Unmarshal(raw, &ev) != nil {
			hookDebugLine("skip: unmarshal hook event failed")
			return nil
		}
	}
	// the synchronous gate hook only decides an Agent call; it makes no rpc, so the cap holds while wavesrv
	// is down. stdout carries only this decision. The async per-tool run reports state and skips it.
	if agentHookGate {
		if isSubagentDispatch(ev) && !subagentCallAllowed(subagentLedgerDir(), ev.SessionID, ev.ToolUseID, jarvis.MaxSubagents) {
			os.Stdout.Write(subagentCapDenial())
			hookDebugLine("denied subagent past the cap session=" + ev.SessionID)
		} else if subagentNeedsApproval(ev) {
			os.Stdout.Write(subagentApprovalAsk(ev))
		}
		return nil
	}
	// the synchronous skill hook only adds context to the turn: stdout carries it, and nothing is reported
	if agentHookSkillContext {
		if out := skillContextOutput(ev, os.Getenv(jarvis.RunAgentEnv) != ""); out != "" {
			_, _ = os.Stdout.WriteString(out + "\n")
		}
		return nil
	}
	// a claude nested in the block's agent (a `claude -p` its Bash tool ran) inherits the block's WAVETERM_BLOCKID:
	// its state, transcript path and login are not the agent's
	nested := agentHookShadow == "" && agentobserve.NestedSession()
	if nested {
		hookDebugLine("skip: a claude session nested in another event=" + ev.HookEventName)
		return nil
	}
	if agentHookEndConversation {
		endConversationClose(ev)
		return nil
	}
	em := planEmission(ev)
	if agentHookShadow != "" {
		em = agentEmission{State: agentHookState, AttachModelTitle: true}
	}
	// a claude SessionStart also tells the block which account it runs on
	loginEmail, stampLoginEmail := loginEmailStamp(ev, agentHookAgent, agentHookShadow, os.Getenv("ARC_CLAUDE_ACCOUNT"), claudequota.LoginEmail)
	if em.State == "" && !stampLoginEmail {
		hookDebugLine("skip: no emission for event=" + ev.HookEventName)
		return nil
	}
	jwt := os.Getenv(wshutil.WaveJwtTokenVarName)
	if jwt == "" {
		hookDebugLine("skip: no jwt in env (WAVETERM_BLOCKID set) event=" + ev.HookEventName)
		return nil
	}
	if setupRpcClient(nil, jwt) != nil {
		hookDebugLine("skip: setupRpcClient failed event=" + ev.HookEventName)
		return nil
	}
	envORef, err := resolveBlockArg()
	if err != nil {
		hookDebugLine("skip: resolveBlockArg failed event=" + ev.HookEventName)
		return nil
	}
	transcriptPath := ev.TranscriptPath
	if agentHookShadow != "" {
		transcriptPath = agentHookShadow
	}
	oref := envORef
	if agentHookShadow == "" {
		// a session the Claude daemon hosts reports into the tab attached to it, not the tab that started the daemon
		target, drop := statusTarget(envORef)
		if drop {
			hookDebugLine("skip: daemon-hosted session with no tab attached event=" + ev.HookEventName)
			return nil
		}
		oref = target
	}
	if stampLoginEmail {
		// best-effort like the transcript path below; a nil value clears the key
		_ = wshclient.SetMetaCommand(RpcClient, wshrpc.CommandSetMetaData{
			ORef: *oref,
			Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentLoginEmail: loginEmail},
		}, &wshrpc.RpcOpts{Timeout: 2000})
	}
	if em.State == "" {
		hookDebugLine("stamped login email, no emission for event=" + ev.HookEventName)
		return nil
	}
	if agentHookShadow == "" {
		releaseStaleStatus(envORef, oref, transcriptPath)
	}
	// stamp the transcript path so a gone-worker exit can derive its outcome from the transcript.
	// best-effort: a hook must never fail the turn.
	if transcriptPath != "" {
		_ = wshclient.SetMetaCommand(RpcClient, wshrpc.CommandSetMetaData{
			ORef: *oref,
			Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentTranscriptPath: transcriptPath},
		}, &wshrpc.RpcOpts{Timeout: 2000})
	}
	data := baseds.AgentStatusData{
		ORef:             oref.String(),
		State:            em.State,
		Detail:           em.Detail,
		Agent:            agentHookAgent,
		Cwd:              ev.Cwd,
		TranscriptPath:   transcriptPath,
		Ts:               startedTs,
		Hook:             ev.HookEventName,
		Ended:            em.Ended,
		NotificationType: em.NotificationType,
		ToolKey:          toolKeyFor(ev, agentHookAgent, agentHookShadow),
		Effort:           effortOf(ev),
		// a compaction's size rides the status of the SessionStart that reports it; wavesrv carries it from there
		CompactTokens: compactTokensFor(ev, agentHookAgent, agentHookShadow, transcriptPath),
	}
	if em.AttachModelTitle && transcriptPath != "" {
		if agentHookShadow != "" {
			data.Model, data.Title = readShadowSessionInfo(transcriptPath)
			if data.Title == "" {
				data.Title = titleFromPrompt(readShadowFirstUser(transcriptPath))
			}
		} else {
			data.Model = readLastModel(transcriptPath)
			data.Safeguard = readSafeguardSwitch(transcriptPath, data.Model)
			data.Title = readLastTitle(transcriptPath)
			// no ai-title (a session opened with a slash command) -> the session's first prompt, so
			// the row still gets a head-text summary instead of the bare agent name
			if data.Title == "" {
				data.Title = firstPromptTitle(ev, transcriptPath)
			}
		}
	}
	// a turn that stops on part 1/3 of something waits on a reply, and the cockpit row shows the step until it gets
	// one. Every idle event carries it: the step is transient, so an idle_prompt without it would clear it. A turn that
	// asks "Phần 1/4 ổn chưa?" through AskUserQuestion waits the same way, so the ask carries it too
	// a turn that ended on a git commit is likely the end of the work, so the cockpit offers to close the agent; one that
	// left edits no commit took, or a commit, has work the cockpit offers to ship. A turn whose last message ends on a
	// question waits on a reply as an ask does, and the rail's "asking" jump counts it
	if em.State == baseds.AgentState_Idle && agentHookShadow == "" && transcriptPath != "" {
		data.Step, data.Question = readLastStop(transcriptPath)
		turn := readTurnOutcome(transcriptPath)
		data.Committed, data.Edited, data.Woken, data.Notice = turn.Committed, turn.Edited, turn.Woken, turn.Notice
	} else if em.State == baseds.AgentState_Asking && agentHookShadow == "" {
		data.Step = askStep(ev.ToolInput, transcriptPath)
	}
	_ = publishAgentStatusData(oref, data, 1)
	// after the status, so the waiting it reports is already out when the card's request arrives. Best-effort like
	// the rest: a request that does not reach wavesrv leaves the prompt to be answered in the terminal. A subagent
	// past the session's cap gets the gate's deny, not its dialog, so no PermissionRequest and no card for it
	if raise, ok := permissionRaiseFor(ev, agentHookAgent, agentHookShadow, oref.String()); ok {
		err := wshclient.AgentPermissionRaiseCommand(RpcClient, raise, &wshrpc.RpcOpts{Timeout: agentStatusPublishTimeoutMs})
		if err != nil {
			hookDebugLine("permission raise failed tool=" + raise.ToolName + " err=" + err.Error())
		}
	}
	if address, cwd, ok := canvasRevealFor(ev); ok {
		// best-effort like the rest: a closed cockpit or a topic it refuses must not fail the turn
		_, err := wshclient.UiRevealCommand(RpcClient, wshrpc.CommandUiRevealData{
			Address:       address,
			CallerBlockId: os.Getenv("WAVETERM_BLOCKID"),
			CallerCwd:     cwd,
		}, &wshrpc.RpcOpts{Route: wshutil.RouteId_Cockpit, Timeout: canvasRevealTimeoutMs})
		if err != nil {
			hookDebugLine("canvas reveal failed address=" + address + " err=" + err.Error())
		}
	}
	if address, cwd, ok := brainstormRevealFor(ev); ok {
		_, err := wshclient.UiRevealCommand(RpcClient, wshrpc.CommandUiRevealData{
			Address:       address,
			CallerBlockId: os.Getenv("WAVETERM_BLOCKID"),
			CallerCwd:     cwd,
		}, &wshrpc.RpcOpts{Route: wshutil.RouteId_Cockpit, Timeout: canvasRevealTimeoutMs})
		if err != nil {
			hookDebugLine("brainstorm reveal failed address=" + address + " err=" + err.Error())
		}
	}
	hookDebugLine("published event=" + ev.HookEventName + " state=" + em.State + " oref=" + oref.String())
	// English study mode's context line, as the hook's last act and on stdout only: the person's message is out and the
	// status is published, so a slow or failed ask costs the turn nothing but its 2 s. It goes through this hook, not the
	// arc mod, so the toggle holds when another plugin skips the mod's hooks
	studyEnv := studyHookEnv{
		Agent:    agentHookAgent,
		Shadow:   agentHookShadow,
		BlockId:  os.Getenv("WAVETERM_BLOCKID"),
		Service:  os.Getenv(wavebase.ArcServiceVarName),
		Nested:   nested,
		RunAgent: os.Getenv(jarvis.RunAgentEnv) != "",
	}
	out, err := studyPromptOutput(ev, studyEnv, askStudyPrompt)
	if err != nil {
		hookDebugLine("study prompt failed err=" + err.Error())
	}
	if out != "" {
		_, _ = os.Stdout.WriteString(out + "\n")
		hookDebugLine("study context added session=" + ev.SessionID)
	}
	return nil
}
