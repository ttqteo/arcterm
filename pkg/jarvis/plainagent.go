// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// plainAgentCmd is the command a plain agent runs: bare `claude`, as the cockpit's own launches do. The desk
// dialog's per-machine command and flags live in the browser's storage and are not reachable from Go.
const plainAgentCmd = "claude"

// PlainAgentSpec is one agent the phone asks wavesrv to open for the person: the same agent the desk's New agent
// dialog starts, not a run worker.
type PlainAgentSpec struct {
	WorkspaceId string
	// ProjectName names the tab and tags it for the roster (session:project).
	ProjectName string
	Cwd         string
	Goal        string
	// Model is a claude model id or alias; empty leaves the choice to claude.
	Model string
}

// PlainAgentArgs is the claude argv for a plain agent: baseArgs is the launch flags (`--model <id>` or nothing,
// never nil), args is baseArgs then the trimmed goal, the shape buildLaunchMeta composes for a claude launch.
func PlainAgentArgs(model, goal string) (args, baseArgs []string) {
	baseArgs = []string{}
	if model = strings.TrimSpace(model); model != "" {
		baseArgs = append(baseArgs, "--model", model)
	}
	args = append([]string{}, baseArgs...)
	if goal = strings.TrimSpace(goal); goal != "" {
		args = append(args, goal)
	}
	return args, baseArgs
}

// plainAgentBlockMeta is the block meta of a plain agent. It mirrors buildLaunchMeta
// (frontend/app/view/agents/launch.ts) for a claude launch and adds nothing a run worker carries
// (makeWorkerBlockMeta): no ARC_RUN_AGENT env, no low priority, no --dangerously-skip-permissions.
func plainAgentBlockMeta(cwd string, args, baseArgs []string) waveobj.MetaMapType {
	if baseArgs == nil {
		// non-nil even when empty: a missing agent:baseargs reads as "launched before resume support"
		baseArgs = []string{}
	}
	return waveobj.MetaMapType{
		waveobj.MetaKey_View:       "term",
		waveobj.MetaKey_Controller: "cmd",
		waveobj.MetaKey_Cmd:        plainAgentCmd,
		waveobj.MetaKey_CmdArgs:    args,
		"agent:baseargs":           baseArgs,
		waveobj.MetaKey_CmdShell:   false,
		// force WAVETERM_JWT into the agent's env, as the desk launch does: a cmd block with no shell never runs the
		// shell-integration bootstrap that would exchange the swap token, and the status reporter would reach the wrong wavesrv
		waveobj.MetaKey_CmdJwt: true,
		waveobj.MetaKey_CmdCwd: cwd,
	}
}

// SpawnPlainAgent opens a plain claude agent in a new tab of the spec's workspace and starts it, returning the tab
// and block ids. It reuses the run worker's tab seams (SpawnRunWorker) but writes the desk's launch meta, so the
// agent is the person's own: it asks before using a tool and carries no run marks. The tab arrives in the app as a
// broadcast workspace update, sent here when the caller's ctx is not already collecting updates. Any failure after
// the tab exists removes it, so a refused start leaves nothing behind. A var so callers' tests stub it.
var SpawnPlainAgent = func(ctx context.Context, spec PlainAgentSpec) (tabId, blockId string, err error) {
	goal := strings.TrimSpace(spec.Goal)
	switch {
	case goal == "":
		return "", "", fmt.Errorf("a goal is required to start an agent")
	case len(goal) > maxInlinePromptBytes:
		return "", "", fmt.Errorf("goal is too long: %d bytes, at most %d", len(goal), maxInlinePromptBytes)
	case strings.TrimSpace(spec.Cwd) == "":
		return "", "", fmt.Errorf("a project folder is required to start an agent")
	case spec.WorkspaceId == "":
		return "", "", fmt.Errorf("a workspace is required to start an agent")
	}
	// the first-run folder-trust prompt would park a headless start forever with nobody to answer it (see
	// SpawnRunWorker); when the trust cannot be registered the start fails visibly, before any tab exists
	if err := ensureClaudeDirTrusted(spec.Cwd); err != nil {
		return "", "", fmt.Errorf("registering claude folder trust for %s: %w", spec.Cwd, err)
	}
	// the deferred broadcast is registered first, so it runs after the failure cleanup below and carries its delete
	if waveobj.ContextGetUpdates(ctx) == nil {
		ctx = waveobj.ContextWithUpdates(ctx)
		defer func() { sendWorkerTabUpdates(waveobj.ContextGetUpdatesRtn(ctx)) }()
	}
	newTab, err := createWorkerTab(ctx, spec.WorkspaceId, spec.ProjectName, false, false)
	if err != nil {
		return "", "", fmt.Errorf("creating the agent's tab: %w", err)
	}
	started := false
	defer func() {
		if started {
			return
		}
		// newTab, not the named result: a failing `return "", "", err` has already cleared tabId by now.
		// Uncancelled, since an expired ctx is one way to fail.
		if _, derr := deleteWorkerTab(context.WithoutCancel(ctx), spec.WorkspaceId, newTab, false); derr != nil {
			log.Printf("removing agent tab %s of a failed start: %v", newTab, derr)
		}
	}()
	tab, err := wstore.DBMustGet[*waveobj.Tab](ctx, newTab)
	if err != nil {
		return "", "", fmt.Errorf("loading the agent's tab: %w", err)
	}
	if len(tab.BlockIds) == 0 {
		return "", "", fmt.Errorf("the agent's tab %s has no block", newTab)
	}
	newBlock := tab.BlockIds[0]

	// tab meta puts the agent in the roster; these keys have no generated constants and the literals match the
	// frontend's launchAgent
	tabMeta := waveobj.MetaMapType{
		"session:agent":   "claude",
		"session:project": spec.ProjectName,
	}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Tab, newTab), tabMeta, false); err != nil {
		return "", "", fmt.Errorf("setting the agent's tab meta: %w", err)
	}
	args, baseArgs := PlainAgentArgs(spec.Model, goal)
	if err := persistWorkerBlockMeta(ctx, newBlock, plainAgentBlockMeta(spec.Cwd, args, baseArgs)); err != nil {
		return "", "", fmt.Errorf("setting the agent's block meta: %w", err)
	}
	if err := startWorkerController(ctx, newTab, newBlock); err != nil {
		return "", "", fmt.Errorf("starting the agent: %w", err)
	}
	started = true
	// the roster keys off agent:status, which otherwise arrives only from the agent's own hooks once it is up
	wps.Broker.Publish(initialWorkerStatusEvent(newBlock, "claude", time.Now().UnixMilli()))
	return newTab, newBlock, nil
}
