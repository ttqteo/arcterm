// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentedits"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/workercap"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// `wsh agents start` (spec 2026-12-05-kael-sync-agent-workers-design, "Starting"): the calling agent starts a worker, a
// new agent tab it owns. The token gate is asked by wsh before this call; everything here is a refusal that says why
// and leaves nothing open, then the tab, which jarvis.SpawnPlainAgent opens.

// the seams the tests script: what a start reads and calls outside the roster (loadAgentRosterFacts) and the tab start
// (jarvis.SpawnPlainAgent).
var (
	// readStartBlockMeta is the meta of a block: the caller's launch args, env and directory.
	readStartBlockMeta = func(ctx context.Context, blockId string) (waveobj.MetaMapType, error) {
		block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
		if err != nil {
			return nil, fmt.Errorf("loading block %s: %w", blockId, err)
		}
		if block == nil {
			return nil, nil
		}
		return block.Meta, nil
	}
	// findStartWorkspace is the workspace holding a tab, "" for a tab in none.
	findStartWorkspace = wstore.DBFindWorkspaceForTabId
	// readStartMemory is the free RAM and what one more claude session needs, as GetWorkerCapacityCommand reads them:
	// the learned per-worker figure when there is one, else agentworker.DefaultWorkerBytes.
	readStartMemory = func(ctx context.Context) (avail, need uint64, err error) {
		vm, err := virtualMemory(ctx)
		if err != nil {
			return 0, 0, fmt.Errorf("reading system memory: %w", err)
		}
		c := workercap.Read(vm.Total, vm.Available, workerBlockRunning)
		need = agentworker.DefaultWorkerBytes
		if c.Measured {
			need = c.PerWorker
		}
		return c.Available, need, nil
	}
	// createStartWorktree makes the worker's tree off the parent's HEAD, ready to work in (createWorkerWorktree).
	createStartWorktree = createWorkerWorktree
	// removeStartWorktree takes a tree away again when the start that made it failed; the branch stays.
	removeStartWorktree = orchestrate.RemoveWorktreeKeepBranch
	// startNow is the clock the owed notice is stamped with.
	startNow = time.Now
)

// startParent is the agent that called `wsh agents start`, as the start reads it.
type startParent struct {
	tab         *waveobj.Tab
	blockId     string
	blockMeta   waveobj.MetaMapType
	statusCwd   string // the directory its status reports, for an agent whose block names none
	workspaceId string
}

// loadStartParent resolves the caller from the block wsh ran in (as senderTab does for a send), so it cannot name
// another agent as the parent.
func loadStartParent(ctx context.Context, fromORef string) (*startParent, error) {
	oref, err := waveobj.ParseORef(fromORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		return nil, fmt.Errorf("cannot tell who is starting the worker: %q is not a block; wsh agents start runs inside an agent's terminal", fromORef)
	}
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	p := &startParent{}
	for _, tf := range facts.Tabs {
		if slices.Contains(tf.Tab.BlockIds, oref.OID) {
			p.tab, p.blockId, p.statusCwd = tf.Tab, tf.BlockId, tf.Status.Cwd
			break
		}
	}
	if p.tab == nil {
		return nil, fmt.Errorf("cannot tell who is starting the worker: block %s is in no tab", oref.OID)
	}
	if p.blockMeta, err = readStartBlockMeta(ctx, p.blockId); err != nil {
		return nil, err
	}
	if p.workspaceId, err = findStartWorkspace(ctx, p.tab.OID); err != nil {
		return nil, fmt.Errorf("finding the workspace of your tab: %w", err)
	}
	if p.workspaceId == "" {
		return nil, fmt.Errorf("your tab %s is in no workspace, so a worker has nowhere to open", p.tab.OID)
	}
	return p, nil
}

// harness is the agent's own: its tab's session:agent, else the command its block runs.
func (p *startParent) harness() string {
	if h := p.tab.Meta.GetString(waveobj.MetaKey_SessionAgent, ""); h != "" {
		return h
	}
	return p.blockMeta.GetString(waveobj.MetaKey_Cmd, "")
}

// args is the argv its block launched with. The store hands a list back as []any; one written in this process (a
// block launched since wavesrv started) may still be a []string.
func (p *startParent) args() []string {
	if args, ok := p.blockMeta[waveobj.MetaKey_CmdArgs].([]string); ok {
		return args
	}
	return p.blockMeta.GetStringList(waveobj.MetaKey_CmdArgs)
}

// startRoute is the harness and model of the worker: what the caller named, else the caller's own, resolved through
// the route code `wsh runs start` uses. A model is the caller's own only for the caller's own harness, since a claude
// alias means nothing to pi.
func startRoute(data wshrpc.CommandAgentsStartData, p *startParent) (harness, model string, err error) {
	harness = strings.TrimSpace(data.Harness)
	if harness == "" {
		if harness = p.harness(); harness != "claude" && harness != "pi" {
			return "", "", fmt.Errorf("you run %q, which a worker cannot: only claude and pi can. Pass --harness claude or --harness pi", harness)
		}
	}
	if harness != "claude" && harness != "pi" {
		return "", "", fmt.Errorf("harness %q is not one a worker runs: only claude and pi are", harness)
	}
	if effort := strings.TrimSpace(data.Effort); effort != "" {
		if harness == "pi" {
			return "", "", errors.New("pi takes no effort level: start the worker without --effort, or with --harness claude")
		}
		// refused here, not inside claude once the worker's tab is open
		if !baseds.IsEffortLevel(effort) {
			return "", "", fmt.Errorf("effort level %q is not one claude takes: use one of %s", effort, strings.Join(baseds.EffortLevels, ", "))
		}
	}
	model = strings.TrimSpace(data.Model)
	if model == "" && harness == p.harness() {
		model = agentworker.ModelOf(p.args())
	}
	capability, err := runroute.Resolve(waveobj.RoutePin{Runtime: harness, Model: model})
	if err != nil {
		return "", "", fmt.Errorf("the worker's model: %w; pass --model with one %s takes", err, harness)
	}
	return harness, capability.Model, nil
}

// startPermission is the permission mode of a worker of harness: the one asked for, else the caller's own. A mode looser
// than the caller's is refused, and so is a pi worker that should ask: pi has no permission mode and never asks before a
// tool runs (agentworker.ParentPermission), so it would act with more permission than its parent.
func startPermission(asked, harness string, p *startParent) (string, error) {
	mine := agentworker.ParentPermission(p.harness(), p.args())
	mode := strings.TrimSpace(asked)
	switch mode {
	case "":
		mode = mine
	case agentworker.PermSkip, agentworker.PermAsk:
		if !agentworker.StricterOrEqual(mine, mode) {
			return "", fmt.Errorf("a worker cannot run looser than the agent that starts it: you run with permission mode %s, so --permission-mode %s is refused; use %s",
				mine, mode, agentworker.PermAsk)
		}
	default:
		return "", fmt.Errorf("permission mode %q is unknown: use %s or %s", mode, agentworker.PermSkip, agentworker.PermAsk)
	}
	if harness == "pi" && mode == agentworker.PermAsk {
		return "", fmt.Errorf("a pi worker cannot run in permission mode %s: pi never asks before a tool runs, so it would act with more permission than you; start a claude worker instead (--harness claude)",
			agentworker.PermAsk)
	}
	return mode, nil
}

// startDir is the directory the worker works in before any worktree: --cwd, else the caller's own.
func startDir(asked string, p *startParent) (string, error) {
	dir := strings.TrimSpace(asked)
	if dir == "" {
		dir = p.blockMeta.GetString(waveobj.MetaKey_CmdCwd, "")
	}
	if dir == "" {
		dir = p.statusCwd
	}
	if dir == "" {
		return "", errors.New("your own directory is unknown: pass --cwd")
	}
	if !filepath.IsAbs(dir) {
		return "", fmt.Errorf("--cwd %q is not an absolute path", dir)
	}
	if fi, err := os.Stat(dir); err != nil || !fi.IsDir() {
		return "", fmt.Errorf("--cwd %q is not a directory that exists", dir)
	}
	return dir, nil
}

// AgentsStartCommand starts a worker for the agent that called it.
func (ws *WshServer) AgentsStartCommand(ctx context.Context, data wshrpc.CommandAgentsStartData) (*wshrpc.CommandAgentsStartRtnData, error) {
	parent, err := loadStartParent(ctx, data.FromORef)
	if err != nil {
		return nil, err
	}
	// a conductor's worker, or a worker's, is not started while the person's brakes hold: before any memory read,
	// worktree or tab
	if err := refuseBrakedStart(ctx, parent.tab.OID); err != nil {
		return nil, err
	}
	if agentworker.IsRunAgent(parent.tab.Meta, parent.blockMeta) {
		return nil, errors.New(agentworker.RunAgentRefusal)
	}
	harness, model, err := startRoute(data, parent)
	if err != nil {
		return nil, err
	}
	mode, err := startPermission(data.PermissionMode, harness, parent)
	if err != nil {
		return nil, err
	}
	avail, need, err := readStartMemory(ctx)
	if err != nil {
		return nil, err
	}
	if refusal := agentworker.MemoryRefusal(avail, need); refusal != "" {
		return nil, errors.New(refusal)
	}
	// before the worktree, which a prompt the tab path would refuse must not leave behind
	prompt, err := jarvis.CheckPlainAgentGoal(data.Prompt)
	if err != nil {
		return nil, fmt.Errorf("the worker's prompt: %w", err)
	}
	dir, err := startDir(data.Cwd, parent)
	if err != nil {
		return nil, err
	}

	blockMeta := waveobj.MetaMapType{
		// the first prompt is the parent's turn: the notice is owed once the worker's turn ends
		waveobj.MetaKey_AgentNoticeOwed: startNow().UnixMilli(),
	}
	rtn := &wshrpc.CommandAgentsStartRtnData{Cwd: dir}
	worktree := ""
	if data.Worktree {
		branch, wt, cwd, err := createStartWorktree(ctx, parent.tab.OID, dir)
		if err != nil {
			return nil, err
		}
		worktree, rtn.Branch, rtn.Cwd = wt, branch, cwd
		// the tree's node_modules link into the main checkout, where a pnpm 11 install would purge them: the engine's
		// own tool env (jarvis.EngineToolEnv) is what a run's agents carry for that. It does not mark a run.
		env := make(map[string]any, len(jarvis.EngineToolEnv))
		for k, v := range jarvis.EngineToolEnv {
			env[k] = v
		}
		blockMeta[waveobj.MetaKey_CmdEnv] = env
	}

	project := parent.tab.Meta.GetString(waveobj.MetaKey_SessionProject, "")
	if project == "" {
		project = path.Base(strings.ReplaceAll(rtn.Cwd, "\\", "/"))
	}
	syncBeforeSpawn("agents start")
	tabId, blockId, err := jarvis.SpawnPlainAgent(ctx, jarvis.PlainAgentSpec{
		WorkspaceId:     parent.workspaceId,
		ProjectName:     project,
		Cwd:             rtn.Cwd,
		Goal:            prompt,
		Model:           model,
		Harness:         harness,
		SkipPermissions: harness == "claude" && mode == agentworker.PermSkip,
		Effort:          data.Effort,
		TabMeta:         waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: parent.tab.OID},
		BlockMeta:       blockMeta,
	})
	if err != nil {
		if worktree != "" {
			// uncancelled: an expired ctx is one way for the start to have failed
			if rerr := removeStartWorktree(context.WithoutCancel(ctx), dir, worktree); rerr != nil {
				log.Printf("agents start: removing the worktree %s of a failed start: %v", worktree, rerr)
			}
		}
		return nil, fmt.Errorf("starting the worker: %w", err)
	}
	rtn.TabId = tabId
	workerBlocksAdd(blockId)
	return rtn, nil
}

// createWorkerWorktree gives a worker its own tree off the HEAD of the checkout holding dir, on the next free branch
// worker/<parent tab8>-<n>, with the main checkout's tools linked in as a run's tree gets them. It returns the branch,
// the tree and the worker's directory in it: the same folder below the tree's root that dir is below the checkout's.
// Arc merges nothing: the branch is the parent's to merge or delete.
func createWorkerWorktree(ctx context.Context, parentTab, dir string) (branch, tree, cwd string, err error) {
	co, err := agentedits.CheckoutOf(ctx, dir)
	switch {
	case errors.Is(err, agentedits.ErrNotRepo):
		return "", "", "", fmt.Errorf("--worktree needs a git repository: %s is not in one", dir)
	case errors.Is(err, agentedits.ErrNoCommits):
		return "", "", "", fmt.Errorf("--worktree branches off HEAD, and the repository of %s has no commit yet", dir)
	case err != nil:
		return "", "", "", fmt.Errorf("reading the repository of %s: %w", dir, err)
	}
	branches, err := gitinfo.ListBranches(ctx, co.Root, false)
	if err != nil {
		return "", "", "", fmt.Errorf("listing the branches of %s: %w", co.Root, err)
	}
	names := make([]string, len(branches))
	for i, b := range branches {
		names[i] = b.Name
	}
	taken := func(b string) bool {
		if slices.Contains(names, b) {
			return true
		}
		_, statErr := os.Stat(gitinfo.WorktreePath(co.Root, b))
		return statErr == nil
	}
	branch = agentworker.FreeWorktreeBranch(parentTab, taken)
	tree, err = gitinfo.CreateWorktree(ctx, co.Root, branch)
	if err != nil {
		return "", "", "", fmt.Errorf("creating the worktree for %s: %w", branch, err)
	}
	if _, notLinked, err := orchestrate.PrepareTree(ctx, tree, ""); err != nil {
		if rerr := removeStartWorktree(context.WithoutCancel(ctx), dir, tree); rerr != nil {
			log.Printf("agents start: removing the worktree %s after its tools failed to link: %v", tree, rerr)
		}
		return "", "", "", fmt.Errorf("linking the project's tools into %s: %w", tree, err)
	} else if len(notLinked) > 0 {
		log.Printf("agents start: %s: dependencies not linked: %v", tree, notLinked)
	}
	return branch, tree, filepath.Join(tree, filepath.FromSlash(co.Prefix)), nil
}
