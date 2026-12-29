// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"fmt"
	"log"
	"maps"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// plainAgentCmd is the command a plain agent runs: bare `claude`, as the cockpit's own launches do. The desk
// dialog's per-machine command and flags live in the browser's storage and are not reachable from Go.
const plainAgentCmd = "claude"

// PlainAgentSpec is one agent wavesrv opens that is not a run worker: the agent the phone asks for on the person's
// behalf, or a worker another agent started with `wsh agents start`. Both are the same agent the desk's New agent
// dialog starts. A zero value of every field after Model is the phone's launch: claude, asking before it acts.
type PlainAgentSpec struct {
	WorkspaceId string
	// ProjectName names the tab and tags it for the roster (session:project).
	ProjectName string
	Cwd         string
	Goal        string
	// Model is a model id or alias of the harness; empty leaves the choice to it.
	Model string
	// Harness is "claude" or "pi"; empty is claude.
	Harness string
	// SkipPermissions launches claude with --dangerously-skip-permissions. pi has no permission prompts, so it is
	// ignored there.
	SkipPermissions bool
	// Effort is claude's --effort level; empty leaves it to claude. pi has none: a spec that sets it is refused.
	Effort string
	// Resume is a past claude session to reopen instead of starting on a goal: its cmd:args are the ones a woken agent
	// has, so it comes back after a restart too. Goal is then left out.
	Resume string
	// TabMeta and BlockMeta are merged into the new tab's and block's meta before the controller starts. A key the
	// launch itself writes (session:agent, cmd, cmd:args, ...) keeps the launch's value.
	TabMeta, BlockMeta waveobj.MetaMapType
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

// claudePlainAgentArgs is the claude argv for a plain agent as spec asks for it: baseArgs is the launch flags (the skip
// flag, `--model <id>`, `--effort <level>`, each only when asked for; never nil), args is baseArgs then goal, which
// the caller has trimmed and checked. A spec that asks for none of the three gives PlainAgentArgs' result.
func claudePlainAgentArgs(spec PlainAgentSpec, goal string) (args, baseArgs []string) {
	_, modelArgs := PlainAgentArgs(spec.Model, "")
	baseArgs = []string{}
	if spec.SkipPermissions {
		baseArgs = append(baseArgs, "--dangerously-skip-permissions")
	}
	baseArgs = append(baseArgs, modelArgs...)
	if effort := strings.TrimSpace(spec.Effort); effort != "" {
		baseArgs = append(baseArgs, "--effort", effort)
	}
	return append(append([]string{}, baseArgs...), goal), baseArgs
}

// plainAgentLaunch is the command and argv of the agent spec describes, resolved before any tab exists so a spec the
// harness cannot take fails with nothing to clean up. A pi launch is the one a run's pi worker uses (RunWorkerSpecFor),
// minus the run's marks, which the block meta here never carries.
func plainAgentLaunch(spec PlainAgentSpec, goal string) (bin string, args, baseArgs []string, err error) {
	switch spec.Harness {
	case "", "claude":
		if spec.Resume != "" {
			_, baseArgs = claudePlainAgentArgs(spec, "")
			args, _ = blockcontroller.ResumeArgs("claude", spec.Resume, baseArgs)
			return plainAgentCmd, args, baseArgs, nil
		}
		args, baseArgs = claudePlainAgentArgs(spec, goal)
		return plainAgentCmd, args, baseArgs, nil
	case "pi":
		if spec.Resume != "" {
			return "", nil, nil, fmt.Errorf("a pi session cannot be reopened from here")
		}
		if strings.TrimSpace(spec.Effort) != "" {
			return "", nil, nil, fmt.Errorf("pi takes no effort level; start the worker without --effort")
		}
		cap, err := runroute.Resolve(waveobj.RoutePin{Runtime: "pi", Model: strings.TrimSpace(spec.Model)})
		if err != nil {
			return "", nil, nil, fmt.Errorf("the pi worker's model: %w", err)
		}
		worker, ok := RunWorkerSpecFor(cap, "", goal)
		if !ok {
			return "", nil, nil, fmt.Errorf("pi cannot start as a worker here")
		}
		return worker.Bin, worker.Args, worker.BaseArgs, nil
	}
	return "", nil, nil, fmt.Errorf("harness %q cannot be started as an agent: only claude and pi can", spec.Harness)
}

// plainAgentBlockMeta is the block meta of a plain agent. It mirrors buildLaunchMeta
// (frontend/app/view/agents/launch.ts) for a claude launch and adds nothing a run worker carries
// (makeWorkerBlockMeta): no ARC_RUN_AGENT env, no low priority. The launch flags are the caller's args and baseArgs, so
// --dangerously-skip-permissions is there only when the spec asked for it (claudePlainAgentArgs).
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

// CheckPlainAgentGoal is the goal SpawnPlainAgent would start with, trimmed, or the reason it would refuse it: blank,
// or longer than the command line takes. A caller that makes something first (a worktree) asks before it does.
func CheckPlainAgentGoal(goal string) (string, error) {
	goal = strings.TrimSpace(goal)
	switch {
	case goal == "":
		return "", fmt.Errorf("a goal is required to start an agent")
	case len(goal) > maxInlinePromptBytes:
		return "", fmt.Errorf("goal is too long: %d bytes, at most %d", len(goal), maxInlinePromptBytes)
	}
	return goal, nil
}

// SpawnPlainAgent opens a plain claude or pi agent in a new tab of the spec's workspace and starts it, returning the
// tab and block ids. It reuses the run worker's tab seams (SpawnRunWorker) but writes the desk's launch meta, so the
// agent is the person's own: it asks before using a tool unless the spec skips permissions, and carries no run marks
// (no ARC_RUN_AGENT, no low priority). The tab arrives in the app as a
// broadcast workspace update, sent here when the caller's ctx is not already collecting updates. Any failure after
// the tab exists removes it, so a refused start leaves nothing behind. A var so callers' tests stub it.
var SpawnPlainAgent = func(ctx context.Context, spec PlainAgentSpec) (tabId, blockId string, err error) {
	goal := ""
	if spec.Resume == "" {
		if goal, err = CheckPlainAgentGoal(spec.Goal); err != nil {
			return "", "", err
		}
	}
	switch {
	case strings.TrimSpace(spec.Cwd) == "":
		return "", "", fmt.Errorf("a project folder is required to start an agent")
	case spec.WorkspaceId == "":
		return "", "", fmt.Errorf("a workspace is required to start an agent")
	}
	harness := spec.Harness
	if harness == "" {
		harness = "claude"
	}
	bin, args, baseArgs, err := plainAgentLaunch(spec, goal)
	if err != nil {
		return "", "", err
	}
	// the first-run folder-trust prompt would park a headless start forever with nobody to answer it (see
	// SpawnRunWorker); when the trust cannot be registered the start fails visibly, before any tab exists. It is
	// claude's prompt: a pi worker has none.
	if harness == "claude" {
		if err := ensureClaudeDirTrusted(spec.Cwd); err != nil {
			return "", "", fmt.Errorf("registering claude folder trust for %s: %w", spec.Cwd, err)
		}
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
	// frontend's launchAgent. The caller's marks come first, so the launch's own keys win.
	tabMeta := mergePlainAgentMeta(spec.TabMeta, waveobj.MetaMapType{
		"session:agent":   harness,
		"session:project": spec.ProjectName,
	})
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Tab, newTab), tabMeta, false); err != nil {
		return "", "", fmt.Errorf("setting the agent's tab meta: %w", err)
	}
	launchMeta := plainAgentBlockMeta(spec.Cwd, args, baseArgs)
	launchMeta[waveobj.MetaKey_Cmd] = bin
	if err := persistWorkerBlockMeta(ctx, newBlock, mergePlainAgentMeta(spec.BlockMeta, launchMeta)); err != nil {
		return "", "", fmt.Errorf("setting the agent's block meta: %w", err)
	}
	if err := startWorkerController(ctx, newTab, newBlock); err != nil {
		return "", "", fmt.Errorf("starting the agent: %w", err)
	}
	started = true
	// the roster keys off agent:status, which otherwise arrives only from the agent's own hooks once it is up
	wps.Broker.Publish(initialWorkerStatusEvent(newBlock, harness, time.Now().UnixMilli()))
	return newTab, newBlock, nil
}

// mergePlainAgentMeta is the caller's marks with the launch's keys laid over them: a key both name keeps the launch's
// value, so a mark can add to the agent's meta and never change how it starts.
func mergePlainAgentMeta(marks, launch waveobj.MetaMapType) waveobj.MetaMapType {
	merged := make(waveobj.MetaMapType, len(marks)+len(launch))
	maps.Copy(merged, marks)
	maps.Copy(merged, launch)
	return merged
}
