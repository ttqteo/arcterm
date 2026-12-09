// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	startWorkerTab   = "cccc9999-tab"
	startWorkerBlock = "c9999999-0000-4000-8000-000000000009"
	startNowMs       = int64(1_700_000_000_000)
	startGiB         = uint64(1) << 30
)

// startRig scripts what AgentsStartCommand reads and calls outside the roster: the parent's block and workspace, the
// machine's memory, the worktree, and the tab start, which it records.
type startRig struct {
	spawns      []jarvis.PlainAgentSpec
	spawnErr    error
	memoryReads int
	worktrees   []string // the cwd each worktree was made from
	removed     []string // the worktrees taken away again
	worktreeErr error
}

// scriptStart makes the caller (agentsTabA, in agentsBlockA) a claude agent with tabMeta and blockMeta, gives the
// machine avail bytes free, and answers a start with the worker's tab. cwd is the parent's directory.
func scriptStart(t *testing.T, tabMeta, blockMeta waveobj.MetaMapType, avail uint64) *startRig {
	t.Helper()
	rig := &startRig{}
	parent := agentFacts(agentsTabA, "lead", agentsBlockA, "claude", baseds.AgentState_Working)
	parent.Tab.Meta = tabMeta
	facts := &agentRosterFacts{Tabs: []agentTabFacts{parent}}
	oldLoad, oldBlock, oldWs, oldMem, oldSpawn, oldWt, oldRm, oldNow :=
		loadAgentRosterFacts, readStartBlockMeta, findStartWorkspace, readStartMemory, jarvis.SpawnPlainAgent,
		createStartWorktree, removeStartWorktree, startNow
	resetWorkerBlocks(t)
	t.Cleanup(func() {
		loadAgentRosterFacts, readStartBlockMeta, findStartWorkspace, readStartMemory, jarvis.SpawnPlainAgent =
			oldLoad, oldBlock, oldWs, oldMem, oldSpawn
		createStartWorktree, removeStartWorktree, startNow = oldWt, oldRm, oldNow
	})
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) { return facts, nil }
	readStartBlockMeta = func(_ context.Context, blockId string) (waveobj.MetaMapType, error) {
		if blockId != agentsBlockA {
			t.Errorf("read the meta of block %s, want the caller's %s", blockId, agentsBlockA)
		}
		return blockMeta, nil
	}
	findStartWorkspace = func(_ context.Context, tabId string) (string, error) {
		if tabId != agentsTabA {
			t.Errorf("looked for the workspace of tab %s, want the caller's %s", tabId, agentsTabA)
		}
		return "ws-1", nil
	}
	readStartMemory = func(context.Context) (uint64, uint64, error) {
		rig.memoryReads++
		return avail, agentworker.DefaultWorkerBytes, nil
	}
	createStartWorktree = func(_ context.Context, _, cwd string) (string, string, string, error) {
		rig.worktrees = append(rig.worktrees, cwd)
		if rig.worktreeErr != nil {
			return "", "", "", rig.worktreeErr
		}
		return "worker/aaaa1111-1", "/trees/aaaa1111-1", filepath.Join("/trees/aaaa1111-1", "sub"), nil
	}
	removeStartWorktree = func(_ context.Context, _, wt string) error {
		rig.removed = append(rig.removed, wt)
		return nil
	}
	startNow = func() time.Time { return time.UnixMilli(startNowMs) }
	jarvis.SpawnPlainAgent = func(_ context.Context, spec jarvis.PlainAgentSpec) (string, string, error) {
		rig.spawns = append(rig.spawns, spec)
		if rig.spawnErr != nil {
			return "", "", rig.spawnErr
		}
		return startWorkerTab, startWorkerBlock, nil
	}
	return rig
}

// a claude lead that asks, working in dir
func askingParent(t *testing.T, dir string) (tabMeta, blockMeta waveobj.MetaMapType) {
	t.Helper()
	return waveobj.MetaMapType{"session:agent": "claude", "session:project": "arcterm"},
		waveobj.MetaMapType{"cmd": "claude", "cmd:cwd": dir, "cmd:args": []string{"--model", "opus", "do the work"},
			"agent:baseargs": []string{"--model", "opus"}}
}

// a claude agent that skips permissions
func skippingParent(t *testing.T, dir string) (tabMeta, blockMeta waveobj.MetaMapType) {
	t.Helper()
	tabMeta, blockMeta = askingParent(t, dir)
	blockMeta["cmd:args"] = []string{"--dangerously-skip-permissions", "--model", "opus", "do the work"}
	blockMeta["agent:baseargs"] = []string{"--dangerously-skip-permissions", "--model", "opus"}
	return tabMeta, blockMeta
}

func startData(prompt string) wshrpc.CommandAgentsStartData {
	return wshrpc.CommandAgentsStartData{Prompt: prompt, FromORef: "block:" + agentsBlockA}
}

func (ws *WshServer) startForTest(data wshrpc.CommandAgentsStartData) (*wshrpc.CommandAgentsStartRtnData, error) {
	return ws.AgentsStartCommand(context.Background(), data)
}

// a run delegates through its plan: a lead, a task worker and a reviewer each carry one of the marks of a run's agent
func TestAgentsStartRefusesARunsAgent(t *testing.T) {
	cases := []struct {
		name  string
		apply func(tab, block waveobj.MetaMapType)
	}{
		{"a lead", func(tab, _ waveobj.MetaMapType) { tab["jarvis:runoref"] = "run:r1" }},
		{"a task worker", func(_, block waveobj.MetaMapType) { block["agent:runid"] = "r1" }},
		{"a reviewer", func(_, block waveobj.MetaMapType) { block["cmd:env"] = map[string]any{"ARC_RUN_AGENT": "1"} }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			tab, block := skippingParent(t, t.TempDir())
			c.apply(tab, block)
			rig := scriptStart(t, tab, block, 8*startGiB)
			_, err := (&WshServer{}).startForTest(startData("do it"))
			if err == nil || !strings.Contains(err.Error(), "plan") {
				t.Fatalf("err = %v, want the refusal that says a run delegates through its plan", err)
			}
			if len(rig.spawns) != 0 || rig.memoryReads != 0 {
				t.Errorf("a refused start read the memory %d times and opened %d tabs", rig.memoryReads, len(rig.spawns))
			}
		})
	}
}

func TestAgentsStartRefusesALooserPermissionMode(t *testing.T) {
	tab, block := askingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("do it")
	data.PermissionMode = agentworker.PermSkip
	_, err := (&WshServer{}).startForTest(data)
	if err == nil || !strings.Contains(err.Error(), "looser") || !strings.Contains(err.Error(), agentworker.PermAsk) {
		t.Fatalf("err = %v, want a refusal that says a worker cannot be looser than its parent and names ask", err)
	}
	if len(rig.spawns) != 0 {
		t.Errorf("a refused start opened %d tabs", len(rig.spawns))
	}
}

func TestAgentsStartAcceptsAStricterPermissionMode(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("do it")
	data.PermissionMode = agentworker.PermAsk
	if _, err := (&WshServer{}).startForTest(data); err != nil {
		t.Fatal(err)
	}
	if len(rig.spawns) != 1 || rig.spawns[0].SkipPermissions {
		t.Fatalf("spawns = %+v, want one worker that asks", rig.spawns)
	}
}

// with no mode named, the worker runs as its parent does
func TestAgentsStartDefaultsToTheParentsPermissionMode(t *testing.T) {
	for _, c := range []struct {
		name   string
		parent func(*testing.T, string) (waveobj.MetaMapType, waveobj.MetaMapType)
		skip   bool
	}{{"a parent that skips", skippingParent, true}, {"a parent that asks", askingParent, false}} {
		t.Run(c.name, func(t *testing.T) {
			tab, block := c.parent(t, t.TempDir())
			rig := scriptStart(t, tab, block, 8*startGiB)
			if _, err := (&WshServer{}).startForTest(startData("do it")); err != nil {
				t.Fatal(err)
			}
			if len(rig.spawns) != 1 || rig.spawns[0].SkipPermissions != c.skip {
				t.Fatalf("spawns = %+v, want SkipPermissions %v", rig.spawns, c.skip)
			}
		})
	}
}

// a pi agent never asks before a tool runs, so it reads as skip: it may start a claude worker that skips, and one it
// starts with no mode named skips too (agentworker.ParentPermission)
func TestAgentsStartFromAPiParentAllowsSkip(t *testing.T) {
	piParent := func(t *testing.T, dir string) (waveobj.MetaMapType, waveobj.MetaMapType) {
		return waveobj.MetaMapType{"session:agent": "pi", "session:project": "arcterm"},
			waveobj.MetaMapType{"cmd": "pi", "cmd:cwd": dir, "cmd:args": []string{"do the work"}}
	}
	for _, mode := range []string{agentworker.PermSkip, ""} {
		t.Run("mode "+mode, func(t *testing.T) {
			tab, block := piParent(t, t.TempDir())
			rig := scriptStart(t, tab, block, 8*startGiB)
			data := startData("do it")
			data.Harness, data.PermissionMode = "claude", mode
			if _, err := (&WshServer{}).startForTest(data); err != nil {
				t.Fatal(err)
			}
			if len(rig.spawns) != 1 || !rig.spawns[0].SkipPermissions {
				t.Fatalf("spawns = %+v, want one claude worker that skips", rig.spawns)
			}
		})
	}
}

// pi never asks before a tool runs, so a pi worker that should ask would act with more permission than its parent: it is
// refused before any worktree or tab, naming why and the claude worker to start instead. A pi worker of a skip parent
// still starts (TestAgentsStartDoesNotCarryTheParentsModelToAnotherHarness).
func TestAgentsStartRefusesAPiWorkerThatShouldAsk(t *testing.T) {
	for _, c := range []struct {
		name   string
		parent func(*testing.T, string) (waveobj.MetaMapType, waveobj.MetaMapType)
		mode   string
	}{
		{"a parent that asks", askingParent, ""},
		{"a parent that asks, naming ask", askingParent, agentworker.PermAsk},
		{"a parent that skips, naming ask", skippingParent, agentworker.PermAsk},
		// its worker would not inherit the narrowed tools
		{"a pi parent with its tools narrowed", func(_ *testing.T, dir string) (waveobj.MetaMapType, waveobj.MetaMapType) {
			return waveobj.MetaMapType{"session:agent": "pi", "session:project": "arcterm"},
				waveobj.MetaMapType{"cmd": "pi", "cmd:cwd": dir, "cmd:args": []string{"--tools", "read", "do the work"}}
		}, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			tab, block := c.parent(t, t.TempDir())
			rig := scriptStart(t, tab, block, 8*startGiB)
			data := startData("do it")
			data.Harness, data.PermissionMode, data.Worktree = "pi", c.mode, true
			_, err := (&WshServer{}).startForTest(data)
			if err == nil || !strings.Contains(err.Error(), "pi never asks") || !strings.Contains(err.Error(), "--harness claude") {
				t.Fatalf("err = %v, want a refusal saying pi never asks and to start a claude worker", err)
			}
			if len(rig.spawns) != 0 || len(rig.worktrees) != 0 || rig.memoryReads != 0 {
				t.Errorf("a refused start read the memory %d times, opened %d tabs and made %d worktrees",
					rig.memoryReads, len(rig.spawns), len(rig.worktrees))
			}
		})
	}
}

func TestAgentsStartRefusesAnUnknownPermissionMode(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("do it")
	data.PermissionMode = "yolo"
	_, err := (&WshServer{}).startForTest(data)
	if err == nil || !strings.Contains(err.Error(), `"yolo"`) {
		t.Fatalf("err = %v, want one naming the mode", err)
	}
	if len(rig.spawns) != 0 {
		t.Errorf("a refused start opened %d tabs", len(rig.spawns))
	}
}

// short memory is refused at once, naming both figures, and nothing is opened (no tab, no worktree)
func TestAgentsStartMemoryRefusalOpensNothing(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 512<<20)
	data := startData("do it")
	data.Worktree = true
	_, err := (&WshServer{}).startForTest(data)
	if err == nil || !strings.Contains(err.Error(), "0.5 GB") || !strings.Contains(err.Error(), "1 GB") {
		t.Fatalf("err = %v, want the refusal naming the free and the needed memory", err)
	}
	if len(rig.spawns) != 0 || len(rig.worktrees) != 0 {
		t.Errorf("a refused start opened %d tabs and made %d worktrees", len(rig.spawns), len(rig.worktrees))
	}
}

func TestAgentsStartRefusesWhatItCannotRun(t *testing.T) {
	cases := []struct {
		name    string
		edit    func(*wshrpc.CommandAgentsStartData)
		wantErr string
	}{
		{"a harness that is neither claude nor pi", func(d *wshrpc.CommandAgentsStartData) { d.Harness = "codex" }, "claude and pi"},
		{"an effort on pi", func(d *wshrpc.CommandAgentsStartData) { d.Harness, d.Effort = "pi", "high" }, "effort"},
		// refused at the start, naming the levels, not left to fail inside claude once its tab is open
		{"an effort level claude does not take", func(d *wshrpc.CommandAgentsStartData) { d.Effort = "turbo" }, "low, medium, high, xhigh, max"},
		{"a model the harness does not take", func(d *wshrpc.CommandAgentsStartData) { d.Harness, d.Model = "pi", "opus" }, "model"},
		{"a relative directory", func(d *wshrpc.CommandAgentsStartData) { d.Cwd = "work/here" }, "absolute"},
		{"a directory that is not there", func(d *wshrpc.CommandAgentsStartData) { d.Cwd = filepath.Join(os.TempDir(), "arc-no-such-dir-4") }, "directory"},
		{"a brief over the limit", func(d *wshrpc.CommandAgentsStartData) { d.Prompt = strings.Repeat("a", 16*1024+1) }, "16384"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			tab, block := skippingParent(t, t.TempDir())
			rig := scriptStart(t, tab, block, 8*startGiB)
			data := startData("do it")
			data.Worktree = true
			c.edit(&data)
			_, err := (&WshServer{}).startForTest(data)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("err = %v, want one naming %q", err, c.wantErr)
			}
			if len(rig.spawns) != 0 || len(rig.worktrees) != 0 {
				t.Errorf("a refused start opened %d tabs and made %d worktrees", len(rig.spawns), len(rig.worktrees))
			}
		})
	}
}

func TestAgentsStartRefusesACallerItCannotPlace(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("do it")
	data.FromORef = "block:ffffffff-0000-4000-8000-00000000ffff"
	if _, err := (&WshServer{}).startForTest(data); err == nil || !strings.Contains(err.Error(), "in no tab") {
		t.Fatalf("err = %v, want the refusal for a block in no tab", err)
	}
	data.FromORef = ""
	if _, err := (&WshServer{}).startForTest(data); err == nil || !strings.Contains(err.Error(), "wsh agents start runs inside an agent's terminal") {
		t.Fatalf("err = %v, want the refusal for no caller", err)
	}
	if len(rig.spawns) != 0 {
		t.Errorf("a refused start opened %d tabs", len(rig.spawns))
	}
}

// a start hands the tab path the parent's mark, the owed notice, the parent's project and workspace, and its own harness
// and model, and records the new block for the notice and close passes
func TestAgentsStartPassesTheMarksAndTheParentsRoute(t *testing.T) {
	dir := t.TempDir()
	tab, block := skippingParent(t, dir)
	rig := scriptStart(t, tab, block, 8*startGiB)
	rtn, err := (&WshServer{}).startForTest(startData("  find the leak  "))
	if err != nil {
		t.Fatal(err)
	}
	if rtn.TabId != startWorkerTab || rtn.Cwd != dir || rtn.Branch != "" {
		t.Errorf("rtn = %+v, want the worker's tab, the parent's directory and no branch", rtn)
	}
	if len(rig.spawns) != 1 {
		t.Fatalf("opened %d tabs, want 1", len(rig.spawns))
	}
	spec := rig.spawns[0]
	if spec.TabMeta[waveobj.MetaKey_AgentParentTab] != agentsTabA {
		t.Errorf("tab meta = %#v, want agent:parenttab %s", spec.TabMeta, agentsTabA)
	}
	if spec.BlockMeta[waveobj.MetaKey_AgentNoticeOwed] != startNowMs {
		t.Errorf("block meta = %#v, want agent:noticeowed %d (the first prompt is the parent's turn)", spec.BlockMeta, startNowMs)
	}
	if spec.WorkspaceId != "ws-1" || spec.ProjectName != "arcterm" || spec.Cwd != dir || spec.Goal != "find the leak" {
		t.Errorf("spec = %+v, want the parent's workspace, project and directory and the trimmed prompt", spec)
	}
	if spec.Harness != "claude" || spec.Model != "opus" || !spec.SkipPermissions || spec.Effort != "" {
		t.Errorf("spec = %+v, want the parent's harness, model and permission mode", spec)
	}
	if got := workerBlocksList(); len(got) != 1 || got[0] != startWorkerBlock {
		t.Errorf("worker blocks = %v, want the new block", got)
	}
	if _, has := spec.BlockMeta[waveobj.MetaKey_CmdEnv]; has {
		t.Errorf("a worker in its parent's own directory carries no env of its own: %#v", spec.BlockMeta)
	}
}

// a worker wavesrv starts gets this build's skills, as one the desk launches does; a failed sync does not stop it
func TestAgentsStartSyncsTheHarnessesBeforeTheTab(t *testing.T) {
	tab, block := askingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	syncs := useSpawnSync(t, errors.New("steering doc is read-only"))
	tabsAtSync := -1
	counted := spawnAgentSync
	spawnAgentSync = func() error { tabsAtSync = len(rig.spawns); return counted() }

	if _, err := (&WshServer{}).startForTest(startData("find the leak")); err != nil {
		t.Fatal(err)
	}
	if *syncs != 1 || tabsAtSync != 0 || len(rig.spawns) != 1 {
		t.Errorf("synced %d times with %d tabs open, then opened %d; want one sync before the one tab", *syncs, tabsAtSync, len(rig.spawns))
	}
}

func TestAgentsStartHonoursTheFlags(t *testing.T) {
	dir, other := t.TempDir(), t.TempDir()
	tab, block := skippingParent(t, dir)
	rig := scriptStart(t, tab, block, 8*startGiB)
	rtn, err := (&WshServer{}).startForTest(wshrpc.CommandAgentsStartData{
		Prompt: "go", FromORef: "block:" + agentsBlockA,
		Model: "sonnet", Effort: "high", PermissionMode: agentworker.PermAsk, Cwd: other,
	})
	if err != nil {
		t.Fatal(err)
	}
	spec := rig.spawns[0]
	if spec.Model != "sonnet" || spec.Effort != "high" || spec.SkipPermissions || spec.Cwd != other || rtn.Cwd != other {
		t.Errorf("spec = %+v rtn = %+v, want the flags' model, effort, mode and directory", spec, rtn)
	}
}

// a pi worker does not take its claude parent's model, which means nothing to pi
func TestAgentsStartDoesNotCarryTheParentsModelToAnotherHarness(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("go")
	data.Harness = "pi"
	if _, err := (&WshServer{}).startForTest(data); err != nil {
		t.Fatal(err)
	}
	if spec := rig.spawns[0]; spec.Harness != "pi" || spec.Model != "" {
		t.Errorf("spec = %+v, want a pi worker on pi's own default model", spec)
	}
}

func TestAgentsStartWorktree(t *testing.T) {
	dir := t.TempDir()
	tab, block := skippingParent(t, dir)
	rig := scriptStart(t, tab, block, 8*startGiB)
	data := startData("go")
	data.Worktree = true
	rtn, err := (&WshServer{}).startForTest(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(rig.worktrees) != 1 || rig.worktrees[0] != dir {
		t.Errorf("worktrees made from %v, want the parent's directory %s", rig.worktrees, dir)
	}
	want := filepath.Join("/trees/aaaa1111-1", "sub")
	if rtn.Branch != "worker/aaaa1111-1" || rtn.Cwd != want || rig.spawns[0].Cwd != want {
		t.Errorf("rtn = %+v spawn cwd %q, want branch worker/aaaa1111-1 and the worktree's directory %s", rtn, rig.spawns[0].Cwd, want)
	}
	// the tree's node_modules link into the main checkout, where pnpm 11 would purge them (jarvis.EngineToolEnv)
	env, _ := rig.spawns[0].BlockMeta[waveobj.MetaKey_CmdEnv].(map[string]any)
	if env["pnpm_config_verify_deps_before_run"] != "false" {
		t.Errorf("block meta = %#v, want the engine's tool env in a linked tree", rig.spawns[0].BlockMeta)
	}
	if _, marked := env[jarvis.RunAgentEnv]; marked {
		t.Errorf("env %#v marks the worker as a run's agent", env)
	}
}

func TestAgentsStartWorktreeFailureOpensNothing(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	rig.worktreeErr = errors.New("--worktree needs a git repository")
	data := startData("go")
	data.Worktree = true
	if _, err := (&WshServer{}).startForTest(data); err == nil || !strings.Contains(err.Error(), "git repository") {
		t.Fatalf("err = %v, want the worktree's own reason", err)
	}
	if len(rig.spawns) != 0 {
		t.Errorf("opened %d tabs after the worktree failed", len(rig.spawns))
	}
}

// a start that fails after its worktree exists takes the worktree away again, and records no worker
func TestAgentsStartFailureRemovesItsWorktree(t *testing.T) {
	tab, block := skippingParent(t, t.TempDir())
	rig := scriptStart(t, tab, block, 8*startGiB)
	rig.spawnErr = errors.New("no pty")
	data := startData("go")
	data.Worktree = true
	if _, err := (&WshServer{}).startForTest(data); err == nil || !strings.Contains(err.Error(), "no pty") {
		t.Fatalf("err = %v, want the tab start's own reason", err)
	}
	if len(rig.removed) != 1 || rig.removed[0] != "/trees/aaaa1111-1" {
		t.Errorf("removed %v, want the worktree the start made", rig.removed)
	}
	if workerBlocksAny() {
		t.Errorf("worker blocks = %v after a failed start", workerBlocksList())
	}
}

// a conductor's start and its worker's are refused while the brakes hold, before the memory is read, a worktree is made
// or a tab opened; a conductor that is let go starts a worker as any agent does
func TestAgentsStartBraked(t *testing.T) {
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	swap(t, &brakeNow, func() time.Time { return time.UnixMilli(startNowMs) })

	cases := []struct {
		name   string
		record *waveobj.EffortConductor
		want   string // "" for a start that goes through
	}{
		{"paused", &waveobj.EffortConductor{HandoffTs: 5, PausedTs: 9}, "EC-CONDUCTOR-PAUSED"},
		{"at the check-in", &waveobj.EffortConductor{HandoffTs: 5, CheckIn: true}, "EC-CONDUCTOR-CHECKIN"},
		{"stopped", &waveobj.EffortConductor{HandoffTs: 5, Stopped: true}, "EC-CONDUCTOR-STOPPED"},
		{"before the usage limit resets", &waveobj.EffortConductor{HandoffTs: 5, UsageUntil: startNowMs + 1}, "EC-CONDUCTOR-USAGE"},
		{"after Resume", &waveobj.EffortConductor{HandoffTs: 5}, ""},
		{"after the usage limit reset", &waveobj.EffortConductor{HandoffTs: 5, UsageUntil: startNowMs}, ""},
	}
	for _, tc := range cases {
		for _, caller := range []string{"the conductor", "its worker"} {
			t.Run(tc.name+", from "+caller, func(t *testing.T) {
				oid := newConductorEffort(t, tc.record)
				w := newTabWorld(t)
				w.conductor("cond", oid)
				w.worker("w1", "cond")
				w.metas[agentsTabA] = w.metas["cond"]
				if caller == "its worker" {
					w.worker(agentsTabA, "w1")
				}
				tab, block := skippingParent(t, t.TempDir())
				rig := scriptStart(t, tab, block, 8*startGiB)
				data := startData("go")
				data.Worktree = true
				_, err := (&WshServer{}).startForTest(data)
				if tc.want == "" {
					if err != nil {
						t.Fatalf("a start that is not braked: %v", err)
					}
					if len(rig.spawns) != 1 {
						t.Fatalf("opened %d tabs, want 1", len(rig.spawns))
					}
					return
				}
				if err == nil || !strings.Contains(err.Error(), tc.want) {
					t.Fatalf("err = %v, want %s", err, tc.want)
				}
				if len(rig.spawns) != 0 || len(rig.worktrees) != 0 || rig.memoryReads != 0 || workerBlocksAny() {
					t.Errorf("a braked start read the memory %d times, made %d worktrees and opened %d tabs", rig.memoryReads, len(rig.worktrees), len(rig.spawns))
				}
			})
		}
	}

	t.Run("an agent no conductor started is not braked", func(t *testing.T) {
		oid := newConductorEffort(t, &waveobj.EffortConductor{HandoffTs: 5, PausedTs: 9})
		w := newTabWorld(t)
		w.conductor("cond", oid)
		w.metas[agentsTabA] = waveobj.MetaMapType{waveobj.MetaKey_SessionEffort: waveobj.OType_Effort + ":" + oid}
		tab, block := skippingParent(t, t.TempDir())
		rig := scriptStart(t, tab, block, 8*startGiB)
		if _, err := (&WshServer{}).startForTest(startData("go")); err != nil {
			t.Fatalf("an ordinary agent's start: %v", err)
		}
		if len(rig.spawns) != 1 {
			t.Fatalf("opened %d tabs, want 1", len(rig.spawns))
		}
	})
}

// a real repository, as the orchestrate worktree tests use: git is a requirement of the project's tests
func TestCreateWorkerWorktree(t *testing.T) {
	repo := filepath.Join(t.TempDir(), "proj")
	if err := os.MkdirAll(filepath.Join(repo, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	git("init", "-q")
	if err := os.WriteFile(filepath.Join(repo, "sub", "f.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	git("add", ".")
	git("commit", "-q", "-m", "first")
	ctx := context.Background()

	branch, wt, cwd, err := createWorkerWorktree(ctx, agentsTabA, filepath.Join(repo, "sub"))
	if err != nil {
		t.Fatal(err)
	}
	if branch != "worker/aaaa1111-1" || wt != gitinfo.WorktreePath(repo, branch) || cwd != filepath.Join(wt, "sub") {
		t.Errorf("got branch %q tree %q cwd %q, want worker/aaaa1111-1, its sibling tree and the same subfolder in it", branch, wt, cwd)
	}
	if _, err := os.Stat(filepath.Join(cwd, "f.txt")); err != nil {
		t.Errorf("the worker's directory does not hold the parent's files: %v", err)
	}
	// a second worker of the same parent takes the next number, never the first's tree
	branch2, wt2, _, err := createWorkerWorktree(ctx, agentsTabA, repo)
	if err != nil {
		t.Fatal(err)
	}
	if branch2 != "worker/aaaa1111-2" || wt2 == wt {
		t.Errorf("second worktree = %q at %q, want worker/aaaa1111-2 in a tree of its own", branch2, wt2)
	}
	if _, _, _, err := createWorkerWorktree(ctx, agentsTabA, t.TempDir()); err == nil || !strings.Contains(err.Error(), "git repository") {
		t.Errorf("err = %v, want the refusal for a directory in no repository", err)
	}
}
