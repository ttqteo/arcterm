// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"maps"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/shellexec"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestAgentStatusEvent(t *testing.T) {
	ev := AgentStatusEvent("abc", baseds.AgentState_Idle, "codex", 1717000000000)
	if ev.Event != wps.Event_AgentStatus {
		t.Fatalf("event = %q, want %q", ev.Event, wps.Event_AgentStatus)
	}
	if ev.Persist != 1 {
		t.Errorf("persist = %d, want 1", ev.Persist)
	}
	if len(ev.Scopes) != 1 || ev.Scopes[0] != "block:abc" {
		t.Errorf("scopes = %v, want [block:abc]", ev.Scopes)
	}
	data, ok := ev.Data.(baseds.AgentStatusData)
	if !ok {
		t.Fatalf("data type = %T, want baseds.AgentStatusData", ev.Data)
	}
	if data.State != baseds.AgentState_Idle || data.ORef != "block:abc" || data.Agent != "codex" || data.Ts != 1717000000000 {
		t.Errorf("data = %#v, want idle/block:abc/codex/ts", data)
	}
}

func TestIdleOnExitEvent(t *testing.T) {
	// agent session -> idle event carrying the runtime as agent
	meta := waveobj.MetaMapType{"session:agent": "claude"}
	ev := idleOnExitEvent("blk1", nil, meta, 42)
	if ev == nil {
		t.Fatal("agent session should produce an idle event, got nil")
	}
	data := ev.Data.(baseds.AgentStatusData)
	if data.State != baseds.AgentState_Idle || data.ORef != "block:blk1" || data.Agent != "claude" {
		t.Errorf("data = %#v, want idle/block:blk1/claude", data)
	}
	// marked as an exit: a worker killed mid-turn has stopped, which its parent's notice must not call a turn's end
	if data.Hook != baseds.AgentHook_ProcessExit {
		t.Errorf("hook = %q, want %q", data.Hook, baseds.AgentHook_ProcessExit)
	}

	// codex runtime preserved
	if ev := idleOnExitEvent("blk1", nil, waveobj.MetaMapType{"session:agent": "codex"}, 42); ev == nil || ev.Data.(baseds.AgentStatusData).Agent != "codex" {
		t.Errorf("codex runtime not preserved: %#v", ev)
	}

	// plain terminal (no session:agent) -> no emit
	if ev := idleOnExitEvent("blk1", nil, waveobj.MetaMapType{}, 42); ev != nil {
		t.Errorf("non-agent block should emit nothing, got %#v", ev)
	}

	// a block that had a session: the retained exit event names it, so a reload's roster does not read the agent as one
	// that exited before it started (an orchestrator lead keeps its tab and its done controller after its session)
	const path = `C:\Users\me\.claude\projects\p\5eeb3482-d3db.jsonl`
	withPath := waveobj.MetaMapType{waveobj.MetaKey_AgentTranscriptPath: path}
	ev = idleOnExitEvent("blk1", withPath, meta, 42)
	if ev == nil {
		t.Fatal("agent session with a transcript path should produce an idle event, got nil")
	}
	data = ev.Data.(baseds.AgentStatusData)
	if data.TranscriptPath != path {
		t.Errorf("transcript path = %q, want %q", data.TranscriptPath, path)
	}
	if data.State != baseds.AgentState_Idle || data.ORef != "block:blk1" || data.Agent != "claude" || data.Ts != 42 {
		t.Errorf("data = %#v, want idle/block:blk1/claude/42 beside the path", data)
	}

	// a real pre-session exit (no transcript path on the block, or no block read at all) sends what it sent before
	for name, blockMeta := range map[string]waveobj.MetaMapType{
		"no block meta":         nil,
		"empty block meta":      {},
		"empty transcript path": {waveobj.MetaKey_AgentTranscriptPath: ""},
		"another key only":      {waveobj.MetaKey_Cmd: "claude"},
	} {
		ev := idleOnExitEvent("blk1", blockMeta, meta, 42)
		if ev == nil {
			t.Fatalf("%s: agent session should produce an idle event, got nil", name)
		}
		if p := ev.Data.(baseds.AgentStatusData).TranscriptPath; p != "" {
			t.Errorf("%s: transcript path = %q, want none", name, p)
		}
	}

	// a plain terminal stays silent even when its block holds a transcript path
	if ev := idleOnExitEvent("blk1", withPath, waveobj.MetaMapType{}, 42); ev != nil {
		t.Errorf("non-agent block with a transcript path should emit nothing, got %#v", ev)
	}
}

func TestExitHookIsSilentDuringShutdown(t *testing.T) {
	oldHook := AgentOutcomeHook
	AgentOutcomeHook = func(string, int) {}
	t.Cleanup(func() { AgentOutcomeHook = oldHook; shuttingDown.Store(false) })

	if exitHook() == nil {
		t.Fatal("a normal exit must reach the outcome hook")
	}
	shuttingDown.Store(true)
	if exitHook() != nil {
		t.Fatal("an exit caused by server shutdown is not a worker failure")
	}
}

func TestOutputPublishDue(t *testing.T) {
	interval := outputPublishInterval.Milliseconds()
	if !outputPublishDue(0, 5_000) {
		t.Fatal("a block's first output is published")
	}
	if outputPublishDue(5_000, 5_000+interval-1) {
		t.Fatal("output inside the interval is not republished")
	}
	if !outputPublishDue(5_000, 5_000+interval) {
		t.Fatal("output after the interval is republished")
	}
}

// a block's meta once its agent reported a session: the transcript path every harness stamps on its first hook
func sessionBlock(extra waveobj.MetaMapType) waveobj.MetaMapType {
	m := waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_AgentTranscriptPath: `C:\Users\me\.claude\projects\p\5eeb3482-d3db.jsonl`}
	maps.Copy(m, extra)
	return m
}

// an agent tab whose process exits before the agent reported a session is kept, so Chat can say why it died: no
// transcript path, no session in its cmd:args (what main's crash-sleep resumes), and not cmd:closeonexitforce
func TestKeptBeforeSession(t *testing.T) {
	agentTab := waveobj.MetaMapType{"session:agent": "claude"}
	plainTab := waveobj.MetaMapType{}
	// a woken or restored agent names its session in cmd:args before any hook reports a transcript
	resumeArgs := func(cmd, flag string) waveobj.MetaMapType {
		return waveobj.MetaMapType{waveobj.MetaKey_Cmd: cmd, waveobj.MetaKey_CmdArgs: []any{flag, "abc", "--model", "opus"}}
	}
	// codex, agy and opencode stamp their transcript path on a first hook but crashSession reads it for claude and pi only:
	// with a fresh launch's cmd:args that held no session, only the transcript path tells them apart from a session never started
	harnessSession := func(cmd string) waveobj.MetaMapType {
		return waveobj.MetaMapType{waveobj.MetaKey_Cmd: cmd, waveobj.MetaKey_CmdArgs: []any{"fix the bug"}, waveobj.MetaKey_AgentTranscriptPath: "/s/" + cmd + "/rollout.jsonl"}
	}
	tests := []struct {
		name  string
		block waveobj.MetaMapType
		tab   waveobj.MetaMapType
		want  bool
	}{
		{"an agent with no session yet", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_CmdArgs: []any{"fix the bug"}}, agentTab, true},
		{"an agent block with no cmd meta at all", waveobj.MetaMapType{}, agentTab, true},
		{"a claude session with a transcript path", sessionBlock(nil), agentTab, false},
		{"a pi session with a transcript path", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "pi", waveobj.MetaKey_AgentTranscriptPath: "/s/pi.jsonl"}, agentTab, false},
		{"a codex session with a transcript path and no resume args", harnessSession("codex"), agentTab, false},
		{"an agy session with a transcript path and no resume args", harnessSession("agy"), agentTab, false},
		{"an opencode session with a transcript path and no resume args", harnessSession("opencode"), agentTab, false},
		{"claude's resume args alone", resumeArgs("claude", "--resume"), agentTab, false},
		{"codex's resume args alone", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "codex", waveobj.MetaKey_CmdArgs: []any{"resume", "abc"}}, agentTab, false},
		{"a bare --resume names no session", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_CmdArgs: []any{"--resume"}}, agentTab, true},
		{"cmd:closeonexitforce closes it", waveobj.MetaMapType{"cmd:closeonexitforce": true}, agentTab, false},
		{"a plain terminal", waveobj.MetaMapType{}, plainTab, false},
		{"a plain terminal with no session", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude"}, plainTab, false},
	}
	for _, tc := range tests {
		if got := keptBeforeSession(tc.block, tc.tab); got != tc.want {
			t.Errorf("%s: keptBeforeSession(%v, %v) = %v, want %v", tc.name, tc.block, tc.tab, got, tc.want)
		}
	}
}

func TestAgentShouldCloseOnExit(t *testing.T) {
	agentTab := waveobj.MetaMapType{"session:agent": "claude"}
	plainTab := waveobj.MetaMapType{}
	tests := []struct {
		name     string
		block    waveobj.MetaMapType
		tab      waveobj.MetaMapType
		exitCode int
		want     bool
	}{
		{"agent clean exit closes", sessionBlock(nil), agentTab, 0, true},
		{"agent nonzero exit closes", sessionBlock(nil), agentTab, 1, true},
		{"agent keeponexit keeps", sessionBlock(waveobj.MetaMapType{"cmd:keeponexit": true}), agentTab, 0, false},
		{"agent keeponexit keeps on nonzero too", sessionBlock(waveobj.MetaMapType{"cmd:keeponexit": true}), agentTab, 1, false},
		{"agent force closes over keeponexit", sessionBlock(waveobj.MetaMapType{"cmd:keeponexit": true, "cmd:closeonexitforce": true}), agentTab, 1, true},
		// only resume args name its session: closes (or crash-sleeps) as before
		{"agent with only resume args closes", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_CmdArgs: []any{"--resume", "abc"}}, agentTab, 1, true},
		{"codex with a transcript path and no resume args closes on /exit", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "codex", waveobj.MetaKey_AgentTranscriptPath: "/s/codex/rollout.jsonl"}, agentTab, 0, true},
		{"agy with a transcript path and no resume args closes on /exit", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "agy", waveobj.MetaKey_AgentTranscriptPath: "/s/agy/conv.json"}, agentTab, 0, true},
		// no session was ever reported: the tab stays, whatever the exit code
		{"agent exit before a session keeps", waveobj.MetaMapType{}, agentTab, 0, false},
		{"agent nonzero exit before a session keeps", waveobj.MetaMapType{}, agentTab, 1, false},
		{"agent failed start keeps", waveobj.MetaMapType{}, agentTab, startFailedExitCode, false},
		{"agent force closes before a session", waveobj.MetaMapType{"cmd:closeonexitforce": true}, agentTab, 1, true},
		{"plain terminal no flags keeps", waveobj.MetaMapType{}, plainTab, 0, false},
		{"plain closeonexit clean exit closes", waveobj.MetaMapType{"cmd:closeonexit": true}, plainTab, 0, true},
		{"plain closeonexit nonzero keeps", waveobj.MetaMapType{"cmd:closeonexit": true}, plainTab, 1, false},
		{"plain force closes", waveobj.MetaMapType{"cmd:closeonexitforce": true}, plainTab, 1, true},
	}
	for _, tc := range tests {
		got := agentShouldCloseOnExit(tc.block, tc.tab, tc.exitCode)
		if got != tc.want {
			t.Errorf("%s: agentShouldCloseOnExit(%v, %v, %d) = %v, want %v", tc.name, tc.block, tc.tab, tc.exitCode, got, tc.want)
		}
	}
}

// a restart replaces the block's controller before the old process's close-on-exit fires: that exit must not
// delete the block the resumed agent now runs in (a Resume after a Claude account switch closed the agent)
func TestStoppedOnPurpose(t *testing.T) {
	const blockId = "stopped-on-purpose"
	exited := &ShellController{BlockId: blockId}
	setReg := func(c Controller) {
		registryLock.Lock()
		defer registryLock.Unlock()
		if c == nil {
			delete(controllerRegistry, blockId)
		} else {
			controllerRegistry[blockId] = c
		}
	}
	defer setReg(nil)

	setReg(exited)
	if stoppedOnPurpose(blockId, exited) {
		t.Error("the agent's own exit (its controller still the block's) must close it")
	}
	setReg(&ShellController{BlockId: blockId})
	if !stoppedOnPurpose(blockId, exited) {
		t.Error("a restart's replaced controller must keep the block")
	}
	setReg(nil)
	if !stoppedOnPurpose(blockId, exited) {
		t.Error("a destroyed controller (restart in progress, or the block closing) must keep the block")
	}
}

// a launch that never produced a process (CreateProcess refusing an over-long command line, a bad cwd) must
// end like an exit: otherwise the controller reads "init" forever and a worker's run never learns it died
func TestFailedStartEndsLikeAnExit(t *testing.T) {
	oldHook := AgentOutcomeHook
	exited := make(chan int, 1)
	AgentOutcomeHook = func(_ string, exitCode int) { exited <- exitCode }
	t.Cleanup(func() { AgentOutcomeHook = oldHook })

	sc := MakeShellController("tab-1", "block-1", BlockController_Cmd, "").(*ShellController)
	sc.failStart(errors.New("The filename or extension is too long."))

	st := sc.GetRuntimeStatus()
	if st.ShellProcStatus != Status_Done || st.ShellProcExitCode == 0 {
		t.Fatalf("status = %q exit %d, want done with a nonzero exit", st.ShellProcStatus, st.ShellProcExitCode)
	}
	select {
	case code := <-exited:
		if code == 0 {
			t.Fatal("the outcome hook must hear a failing exit code")
		}
	case <-time.After(time.Second):
		t.Fatal("the outcome hook never heard the failed start")
	}
}

// the cockpit shows how long a start has run and when it ended, across a reload, from these stamps
func TestProcStamps(t *testing.T) {
	cc := &captureClient{}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(cc)
	t.Cleanup(func() { wps.Broker.SetClient(prevClient) })
	const subscriber = "proc-stamps"
	wps.Broker.Subscribe(subscriber, wps.SubscriptionRequest{Event: wps.Event_ControllerStatus, AllScopes: true})
	t.Cleanup(func() { wps.Broker.Unsubscribe(subscriber, wps.Event_ControllerStatus) })
	lastEvent := func() BlockControllerRuntimeStatus {
		cc.mu.Lock()
		defer cc.mu.Unlock()
		if len(cc.events) == 0 {
			t.Fatal("no controllerstatus event was published")
		}
		switch data := cc.events[len(cc.events)-1].Data.(type) {
		case BlockControllerRuntimeStatus:
			return data
		case *BlockControllerRuntimeStatus:
			return *data
		default:
			t.Fatalf("event data = %T, want the runtime status", data)
			return BlockControllerRuntimeStatus{}
		}
	}

	sc := MakeShellController("tab-1", "stamps-block", BlockController_Cmd, "").(*ShellController)
	before := time.Now().UnixMilli()
	sc.markRunning(nil)
	running := sc.GetRuntimeStatus()
	if running.ShellProcStartTs < before || running.ShellProcStartTs > time.Now().UnixMilli() || running.ShellProcExitTs != 0 {
		t.Fatalf("running stamps start %d exit %d, want a start stamp from now and no exit", running.ShellProcStartTs, running.ShellProcExitTs)
	}
	if ev := lastEvent(); ev.ShellProcStartTs != running.ShellProcStartTs || ev.ShellProcExitTs != 0 {
		t.Fatalf("running event stamps %d/%d, want %d/0", ev.ShellProcStartTs, ev.ShellProcExitTs, running.ShellProcStartTs)
	}

	sc.markExited(3)
	done := sc.GetRuntimeStatus()
	if done.ShellProcStatus != Status_Done || done.ShellProcExitCode != 3 || done.ShellProcStartTs != running.ShellProcStartTs || done.ShellProcExitTs < done.ShellProcStartTs {
		t.Fatalf("done status %q exit %d stamps start %d exit %d, want done keeping the start and an exit after it", done.ShellProcStatus, done.ShellProcExitCode, done.ShellProcStartTs, done.ShellProcExitTs)
	}
	if ev := lastEvent(); ev.ShellProcStartTs != done.ShellProcStartTs || ev.ShellProcExitTs != done.ShellProcExitTs {
		t.Fatalf("done event stamps %d/%d, want %d/%d", ev.ShellProcStartTs, ev.ShellProcExitTs, done.ShellProcStartTs, done.ShellProcExitTs)
	}

	// a restart runs a new process: its own start, and no exit yet
	sc.markRunning(nil)
	if again := sc.GetRuntimeStatus(); again.ShellProcStartTs < done.ShellProcExitTs || again.ShellProcExitTs != 0 {
		t.Fatalf("restarted stamps start %d exit %d, want a fresh start and no exit", again.ShellProcStartTs, again.ShellProcExitTs)
	}

	// no process ran in a failed start, so it has an end but no start, also after an earlier run's start
	failed := MakeShellController("tab-1", "stamps-failed-block", BlockController_Cmd, "").(*ShellController)
	failed.failStart(errors.New("The filename or extension is too long."))
	st := failed.GetRuntimeStatus()
	if st.ShellProcStartTs != 0 || st.ShellProcExitTs == 0 {
		t.Fatalf("failed start stamps start %d exit %d, want an exit stamp only", st.ShellProcStartTs, st.ShellProcExitTs)
	}
	sc.failStart(errors.New("the restart could not start"))
	if st := sc.GetRuntimeStatus(); st.ShellProcStartTs != 0 || st.ShellProcExitTs == 0 {
		t.Fatalf("a failed restart's stamps start %d exit %d, want the old start dropped and an exit stamp", st.ShellProcStartTs, st.ShellProcExitTs)
	}
}

// insertKeptBlock stores an agent tab (session:agent) and its block, the shape a pre-session exit leaves, and
// registers a controller that has run and exited with code 1. quit makes that exit a quit's kill.
func insertKeptBlock(t *testing.T, tabMeta, blockMeta waveobj.MetaMapType, quit bool) (blockId, tabId string, sc *ShellController) {
	t.Helper()
	ctx := context.Background()
	meta := waveobj.MetaMapType{waveobj.MetaKey_Controller: BlockController_Cmd, waveobj.MetaKey_Connection: remoteConnName}
	maps.Copy(meta, blockMeta)
	tab := &waveobj.Tab{OID: uuid.NewString(), Meta: tabMeta}
	block := &waveobj.Block{OID: uuid.NewString(), ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tab.OID).String(), Meta: meta}
	tab.BlockIds = []string{block.OID}
	if err := wstore.DBInsert(ctx, tab); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, block); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		DestroyBlockController(block.OID)
		wstore.DBDelete(ctx, waveobj.OType_Block, block.OID)
		wstore.DBDelete(ctx, waveobj.OType_Tab, tab.OID)
	})
	sc = MakeShellController(tab.OID, block.OID, BlockController_Cmd, remoteConnName).(*ShellController)
	registerController(block.OID, sc)
	sc.markRunning(nil)
	shuttingDown.Store(quit)
	sc.markExited(1)
	shuttingDown.Store(false)
	t.Cleanup(func() { shuttingDown.Store(false) })
	return block.OID, tab.OID, sc
}

// a remote connection refuses a restart's start, so a restart swaps the controller without running a process
const remoteConnName = "remote-host"

func sameExit(a, b BlockControllerRuntimeStatus) bool {
	return a.ShellProcStatus == Status_Done && a.ShellProcExitCode == b.ShellProcExitCode &&
		a.ShellProcStartTs == b.ShellProcStartTs && a.ShellProcExitTs == b.ShellProcExitTs
}

// an agent tab that exited before it reported a session stays exited when its terminal mounts again (a terminal's
// first layout resyncs without force), also after a wavesrv restart left no controller in memory: only Restart, a
// forced resync, runs it again
func TestResyncKeepsPreSessionExit(t *testing.T) {
	agentTab := waveobj.MetaMapType{"session:agent": "claude"}
	afterSession := waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_AgentTranscriptPath: "/t/s.jsonl"}
	resumeArgsOnly := waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude", waveobj.MetaKey_CmdArgs: []any{"--resume", "abc"}}
	tests := []struct {
		name          string
		blockMeta     waveobj.MetaMapType
		tabMeta       waveobj.MetaMapType
		quit          bool // the exit is a quit's kill
		serverRestart bool
		force         bool
		wantExited    bool
	}{
		{"agent tab exited before a session stays exited", nil, agentTab, false, false, false, true},
		{"restart runs a pre-session exit again", nil, agentTab, false, false, true, false},
		{"agent tab exited after a session restarts", afterSession, agentTab, false, false, false, false},
		{"agent tab with only resume args restarts", resumeArgsOnly, agentTab, false, false, false, false},
		{"plain terminal restarts", nil, waveobj.MetaMapType{}, false, false, false, false},
		{"a pre-session exit stays exited after a wavesrv restart", nil, agentTab, false, true, false, true},
		{"restart runs a pre-session exit again after a wavesrv restart", nil, agentTab, false, true, true, false},
		{"agent tab exited after a session starts after a wavesrv restart", afterSession, agentTab, false, true, false, false},
		{"an agent a quit killed before its session starts after a wavesrv restart", nil, agentTab, true, true, false, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			blockId, tabId, sc := insertKeptBlock(t, tc.tabMeta, tc.blockMeta, tc.quit)
			before := *sc.GetRuntimeStatus()
			if tc.serverRestart {
				DestroyBlockController(blockId)
			}

			// the replacement's refused start is the error a restart returns here; the controller says what happened
			_ = ResyncController(ctx, tabId, blockId, nil, tc.force)

			after := *getController(blockId).GetRuntimeStatus()
			if exited := sameExit(after, before); exited != tc.wantExited {
				t.Fatalf("status = %+v, want exited as it was (%v): %+v", after, tc.wantExited, before)
			}
			if !tc.force {
				return
			}
			if after.ShellProcExitTs != 0 {
				t.Fatalf("a restarted controller keeps the exit stamp: %+v", after)
			}
			stored, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
			if err != nil {
				t.Fatal(err)
			}
			if stored.Meta.HasKey(waveobj.MetaKey_CmdExitTs) {
				t.Fatalf("a restarted block keeps its exit record: %v", stored.Meta)
			}
		})
	}
}

// a non-forced resync of a kept done controller leaves it and its stamps alone, a kept controller in memory is not
// replaced by one built from the record
func TestResyncOfAKeptControllerIsTheSameController(t *testing.T) {
	blockId, tabId, sc := insertKeptBlock(t, waveobj.MetaMapType{"session:agent": "claude"}, nil, false)
	before := *sc.GetRuntimeStatus()
	_ = ResyncController(context.Background(), tabId, blockId, nil, false)
	if getController(blockId) != Controller(sc) {
		t.Fatal("a non-forced resync replaced the kept done controller")
	}
	// Version is the clock at each read, not part of the exit
	after := *sc.GetRuntimeStatus()
	after.Version = before.Version
	if after != before {
		t.Fatalf("status = %+v, want it as it was: %+v", after, before)
	}
}

// the exit of an agent that never reported a session is written to its block, so a wavesrv restart brings it back
// exited instead of relaunching it
func TestPreSessionExitRecord(t *testing.T) {
	ctx := context.Background()
	agentTab := waveobj.MetaMapType{"session:agent": "claude"}
	storedMeta := func(t *testing.T, blockId string) waveobj.MetaMapType {
		t.Helper()
		block, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
		if err != nil {
			t.Fatal(err)
		}
		return block.Meta
	}

	t.Run("a process exit writes its stamps and code", func(t *testing.T) {
		blockId, _, sc := insertKeptBlock(t, agentTab, nil, false)
		st := sc.GetRuntimeStatus()
		meta := storedMeta(t, blockId)
		if !meta.HasKey(waveobj.MetaKey_CmdExitTs) || int64(meta.GetFloat(waveobj.MetaKey_CmdExitTs, 0)) != st.ShellProcExitTs ||
			int64(meta.GetFloat(waveobj.MetaKey_CmdStartTs, 0)) != st.ShellProcStartTs || meta.GetInt(waveobj.MetaKey_CmdExitCode, 0) != 1 {
			t.Fatalf("record = %v, want exitts %d startts %d exitcode 1", meta, st.ShellProcExitTs, st.ShellProcStartTs)
		}
	})

	t.Run("a clean exit is a record too, marked by its exit stamp", func(t *testing.T) {
		blockId, _, sc := insertKeptBlock(t, agentTab, nil, false)
		sc.markRunning(nil)
		sc.markExited(0)
		meta := storedMeta(t, blockId)
		if !meta.HasKey(waveobj.MetaKey_CmdExitTs) || meta.GetInt(waveobj.MetaKey_CmdExitCode, 0) != 0 {
			t.Fatalf("record = %v, want an exit stamp and exit code 0", meta)
		}
	})

	t.Run("a failed start writes its exit stamp and no start stamp", func(t *testing.T) {
		blockId, _, sc := insertKeptBlock(t, agentTab, nil, false)
		sc.failStart(errors.New("The filename or extension is too long."))
		meta := storedMeta(t, blockId)
		st := sc.GetRuntimeStatus()
		if int64(meta.GetFloat(waveobj.MetaKey_CmdExitTs, 0)) != st.ShellProcExitTs || st.ShellProcExitTs == 0 ||
			meta.GetFloat(waveobj.MetaKey_CmdStartTs, 0) != 0 || meta.GetInt(waveobj.MetaKey_CmdExitCode, 0) != startFailedExitCode {
			t.Fatalf("record = %v, want exitts %d, no startts, exitcode %d", meta, st.ShellProcExitTs, startFailedExitCode)
		}
	})

	t.Run("a quit's kill writes no record", func(t *testing.T) {
		blockId, _, _ := insertKeptBlock(t, agentTab, nil, true)
		if meta := storedMeta(t, blockId); meta.HasKey(waveobj.MetaKey_CmdExitTs) {
			t.Fatalf("a quit's kill left a record: %v", meta)
		}
	})

	t.Run("an exit Stop asked for writes no record", func(t *testing.T) {
		// a Restart on a running agent that has no session yet: the old process's exit must not leave a record the
		// restarted agent then runs beside
		blockId, _, sc := insertKeptBlock(t, agentTab, nil, false)
		wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, blockId), waveobj.MetaMapType{waveobj.MetaKey_CmdExitTs: nil, waveobj.MetaKey_CmdExitCode: nil, waveobj.MetaKey_CmdStartTs: nil}, false)
		sc.markRunning(nil)
		sc.WithLock(func() { sc.stopRequested = true })
		sc.markExited(1)
		if meta := storedMeta(t, blockId); meta.HasKey(waveobj.MetaKey_CmdExitTs) {
			t.Fatalf("an exit Stop asked for left a record: %v", meta)
		}
	})

	t.Run("a destroyed controller's exit writes no record", func(t *testing.T) {
		blockId, _, sc := insertKeptBlock(t, agentTab, nil, false)
		wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, blockId), waveobj.MetaMapType{waveobj.MetaKey_CmdExitTs: nil, waveobj.MetaKey_CmdExitCode: nil, waveobj.MetaKey_CmdStartTs: nil}, false)
		sc.WithLock(func() { sc.destroyed = true })
		sc.failStart(errors.New("a start the restart replaced failed late"))
		if meta := storedMeta(t, blockId); meta.HasKey(waveobj.MetaKey_CmdExitTs) {
			t.Fatalf("a replaced controller's failed start left a record: %v", meta)
		}
	})

	t.Run("an agent that reported a session writes no record", func(t *testing.T) {
		blockId, _, _ := insertKeptBlock(t, agentTab, sessionBlock(nil), false)
		if meta := storedMeta(t, blockId); meta.HasKey(waveobj.MetaKey_CmdExitTs) {
			t.Fatalf("an agent with a session left a record: %v", meta)
		}
	})

	t.Run("a plain terminal writes no record", func(t *testing.T) {
		blockId, _, _ := insertKeptBlock(t, waveobj.MetaMapType{}, nil, false)
		if meta := storedMeta(t, blockId); meta.HasKey(waveobj.MetaKey_CmdExitTs) {
			t.Fatalf("a plain terminal left a record: %v", meta)
		}
	})

	t.Run("a record registers a done controller with its stamps, once the controller is gone", func(t *testing.T) {
		blockId, tabId, sc := insertKeptBlock(t, agentTab, nil, false)
		before := *sc.GetRuntimeStatus()
		DestroyBlockController(blockId)
		if err := ResyncController(ctx, tabId, blockId, nil, false); err != nil {
			t.Fatal(err)
		}
		restored, ok := getController(blockId).(*ShellController)
		if !ok || restored == sc {
			t.Fatalf("controller = %T, want a done controller built from the record", getController(blockId))
		}
		if after := *restored.GetRuntimeStatus(); !sameExit(after, before) {
			t.Fatalf("status = %+v, want the record's: %+v", after, before)
		}
	})

	t.Run("a record is not read once the keep rule no longer keeps the block", func(t *testing.T) {
		blockId, tabId, sc := insertKeptBlock(t, agentTab, nil, false)
		DestroyBlockController(blockId)
		// the agent reported a session meanwhile
		wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, blockId), waveobj.MetaMapType{waveobj.MetaKey_AgentTranscriptPath: "/t/s.jsonl"}, false)
		_ = ResyncController(ctx, tabId, blockId, nil, false)
		if got, ok := getController(blockId).(*ShellController); !ok || got == sc || got.GetRuntimeStatus().ShellProcStatus == Status_Done {
			t.Fatalf("controller = %+v, want a restart, not the exited record", got)
		}
	})
}

func TestStartTermSizeFallsBackToTheTerminalsLastSize(t *testing.T) {
	stored := waveobj.TermSize{Rows: 41, Cols: 142}
	block := &waveobj.Block{RuntimeOpts: &waveobj.RuntimeOpts{TermSize: stored}}

	// a worker start names no size (run d94aeda3's resumed lead drew for 24x80 in a 41x142 terminal)
	if got := startTermSize(&waveobj.RuntimeOpts{}, block); got != stored {
		t.Errorf("empty rtOpts: size = %+v, want the block's %+v", got, stored)
	}
	if got := startTermSize(nil, block); got != stored {
		t.Errorf("nil rtOpts: size = %+v, want the block's %+v", got, stored)
	}
	named := waveobj.TermSize{Rows: 30, Cols: 100}
	if got := startTermSize(&waveobj.RuntimeOpts{TermSize: named}, block); got != named {
		t.Errorf("named rtOpts: size = %+v, want %+v", got, named)
	}
}

func TestSendInputKeepsAResizeNoProcessTook(t *testing.T) {
	oldPersist := persistTermSize
	t.Cleanup(func() { persistTermSize = oldPersist })
	var kept []waveobj.TermSize
	persistTermSize = func(blockId string, termSize waveobj.TermSize) error {
		kept = append(kept, termSize)
		return nil
	}

	size := waveobj.TermSize{Rows: 41, Cols: 142}
	if err := SendInput("no-such-block", &BlockInputUnion{TermSize: &size}); err != nil {
		t.Fatalf("a resize-only input for a block with no controller should be quiet, got %v", err)
	}
	if len(kept) != 1 || kept[0] != size {
		t.Errorf("kept sizes = %+v, want [%+v]", kept, size)
	}

	if err := SendInput("no-such-block", &BlockInputUnion{InputData: []byte("x")}); err == nil {
		t.Fatal("input for a block with no controller should report an error")
	}
	if len(kept) != 1 {
		t.Errorf("input with no resize kept a size: %+v", kept)
	}
}

// a terminal that has just started has its controller but not yet its shell's input: its first resize is held for the
// shell (pendingTermSize) and persisted, yet came back as "no shell input chan", a rejected RPC in the terminal that
// opened (seen from the Overview's Terminal button). Data in that window is still refused.
func TestSendInputKeepsAResizeBeforeTheShellAttaches(t *testing.T) {
	const blockId = "starting-shell"
	oldPersist := persistTermSize
	t.Cleanup(func() { persistTermSize = oldPersist })
	persistTermSize = func(string, waveobj.TermSize) error { return nil }
	sc := MakeShellController("tab-1", blockId, BlockController_Shell, "").(*ShellController)
	registryLock.Lock()
	controllerRegistry[blockId] = sc
	registryLock.Unlock()
	t.Cleanup(func() {
		registryLock.Lock()
		delete(controllerRegistry, blockId)
		registryLock.Unlock()
	})

	size := waveobj.TermSize{Rows: 41, Cols: 142}
	if err := SendInput(blockId, &BlockInputUnion{TermSize: &size}); err != nil {
		t.Fatalf("a resize before the shell attaches is held for it, got %v", err)
	}
	if sc.pendingTermSize == nil || *sc.pendingTermSize != size {
		t.Fatalf("pending size = %+v, want %+v", sc.pendingTermSize, size)
	}
	if err := SendInput(blockId, &BlockInputUnion{InputData: []byte("x")}); err == nil {
		t.Fatal("data before the shell attaches has nowhere to go and must report it")
	}
}

func TestSendInputResizeThatCannotBeKeptReportsTheError(t *testing.T) {
	oldPersist := persistTermSize
	t.Cleanup(func() { persistTermSize = oldPersist })
	persistErr := errors.New("store down")
	persistTermSize = func(blockId string, termSize waveobj.TermSize) error { return persistErr }

	size := waveobj.TermSize{Rows: 41, Cols: 142}
	if err := SendInput("no-such-block", &BlockInputUnion{TermSize: &size}); err != persistErr {
		t.Fatalf("err = %v, want the persist error", err)
	}
}

func TestSendInputDataWithoutController(t *testing.T) {
	oldPersist := persistTermSize
	t.Cleanup(func() { persistTermSize = oldPersist })
	persistTermSize = func(blockId string, termSize waveobj.TermSize) error { return nil }

	size := waveobj.TermSize{Rows: 41, Cols: 142}
	err := SendInput("no-such-block", &BlockInputUnion{InputData: []byte("x"), TermSize: &size})
	if err == nil || !strings.Contains(err.Error(), "no controller found") {
		t.Fatalf("err = %v, want the no controller found error", err)
	}
	err = SendInput("no-such-block", &BlockInputUnion{SigName: "SIGINT"})
	if err == nil || !strings.Contains(err.Error(), "no controller found") {
		t.Fatalf("signal err = %v, want the no controller found error", err)
	}
}

// 2026-12-15: a brainstorm answer typed into an agent the sleep loop was compacting was dropped by Claude Code, and the
// loop slept the agent 5 s after the compaction landed. A submit typed into a block is what tells the loop it is in use.
func TestSendInputNotesASubmitThatAProcessTook(t *testing.T) {
	const blockId = "submit-block"
	t.Cleanup(func() { agentctl.ForgetSubmits(nil) })
	sc := MakeShellController("tab-1", blockId, BlockController_Cmd, "").(*ShellController)
	registryLock.Lock()
	controllerRegistry[blockId] = sc
	registryLock.Unlock()
	t.Cleanup(func() {
		registryLock.Lock()
		delete(controllerRegistry, blockId)
		registryLock.Unlock()
	})
	ch := make(chan *BlockInputUnion, 4)
	sc.attachInputCh(ch, waveobj.TermSize{Rows: 24, Cols: 80})

	if err := SendInput(blockId, &BlockInputUnion{InputData: []byte("option B")}); err != nil {
		t.Fatal(err)
	}
	if at := agentctl.LastSubmit(blockId); !at.IsZero() {
		t.Fatalf("typing without Enter noted a submit at %v", at)
	}
	before := time.Now()
	if err := SendInput(blockId, &BlockInputUnion{InputData: []byte("\r")}); err != nil {
		t.Fatal(err)
	}
	if at := agentctl.LastSubmit(blockId); at.Before(before) {
		t.Fatalf("an Enter noted its submit at %v, want after %v", at, before)
	}

	// an Enter no process took is no submit
	if err := SendInput("no-such-block", &BlockInputUnion{InputData: []byte("go on\r")}); err == nil {
		t.Fatal("input for a block with no controller should report an error")
	}
	if at := agentctl.LastSubmit("no-such-block"); !at.IsZero() {
		t.Errorf("a refused Enter noted a submit at %v", at)
	}
}

func TestAResizeSentWhileTheProcessStartsReachesIt(t *testing.T) {
	sc := MakeShellController("tab", "block", BlockController_Cmd, "").(*ShellController)
	start := waveobj.TermSize{Rows: 24, Cols: 80}
	size := waveobj.TermSize{Rows: 41, Cols: 142}

	// run a050adbc's verifier: the cockpit's resize landed 50ms before its pty took input
	if err := sc.SendInput(&BlockInputUnion{TermSize: &size}); err == nil {
		t.Fatal("a resize before the process takes input should still report an error")
	}
	ch := make(chan *BlockInputUnion, 1)
	sc.attachInputCh(ch, start)

	select {
	case ic := <-ch:
		if ic.TermSize == nil || *ic.TermSize != size {
			t.Errorf("queued input = %+v, want a resize to %+v", ic, size)
		}
	default:
		t.Fatalf("the process started at %+v and never heard the terminal's %+v", start, size)
	}
}

func TestAResizeToTheStartSizeIsNotResent(t *testing.T) {
	sc := MakeShellController("tab", "block", BlockController_Cmd, "").(*ShellController)
	size := waveobj.TermSize{Rows: 41, Cols: 142}
	sc.SendInput(&BlockInputUnion{TermSize: &size})

	ch := make(chan *BlockInputUnion, 1)
	sc.attachInputCh(ch, size)
	if len(ch) != 0 {
		t.Errorf("a process started at the held size was resized again: %+v", <-ch)
	}
}

// the filestore opens beside the wstore TestMain made; CacheEnsureDir would not make a db dir again for a second temp
// dir, so it opens once for the tests that start a block's process (they make its term file)
var (
	testFilestoreOnce sync.Once
	testFilestoreErr  error
)

func initTestFilestore(t *testing.T) {
	t.Helper()
	testFilestoreOnce.Do(func() { testFilestoreErr = filestore.InitFilestore() })
	if testFilestoreErr != nil {
		t.Fatal(testFilestoreErr)
	}
}

// fakeProc is a started process the test controls: it runs until it is killed.
type fakeProc struct {
	shellexec.ConnInterface
	gone chan struct{}
	once sync.Once
}

func newFakeProc() *fakeProc { return &fakeProc{gone: make(chan struct{})} }

func (p *fakeProc) shellProc() *shellexec.ShellProc {
	return &shellexec.ShellProc{Cmd: p, CloseOnce: &sync.Once{}, DoneCh: make(chan any)}
}

func (p *fakeProc) KillGraceful(time.Duration)  { p.once.Do(func() { close(p.gone) }) }
func (p *fakeProc) Read([]byte) (int, error)    { <-p.gone; return 0, io.EOF }
func (p *fakeProc) Write(b []byte) (int, error) { return len(b), nil }
func (p *fakeProc) Wait() error                 { <-p.gone; return nil }
func (p *fakeProc) Close() error                { return nil }
func (p *fakeProc) ExitCode() int               { return 0 }
func (p *fakeProc) ExitSignal() string          { return "" }
func (p *fakeProc) SetSize(int, int) error      { return nil }

// stubProcessStart replaces the process start, the one step that needs a real shell, for the test.
func stubProcessStart(t *testing.T, start func() (*shellexec.ShellProc, error)) {
	t.Helper()
	old := startShellProc
	startShellProc = func(context.Context, waveobj.TermSize, string, shellexec.CommandOptsType, string) (*shellexec.ShellProc, error) {
		return start()
	}
	t.Cleanup(func() { startShellProc = old })
}

// fakeProgramMeta is a cmd block that starts with no shell integration, so the stubbed start is all it needs.
func fakeProgramMeta() waveobj.MetaMapType {
	return waveobj.MetaMapType{
		waveobj.MetaKey_Controller: BlockController_Cmd,
		waveobj.MetaKey_Cmd:        "fake-program",
		waveobj.MetaKey_CmdNoWsh:   true,
	}
}

func waitFor(t *testing.T, what string, ch <-chan struct{}) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
	}
}

// A start returns once its process runs or failed to start. A caller that reads the status next (a worker's start,
// a wake, a notice's wake of a sleeping parent) read a start still in flight as stopped and started the block a
// second time, and the first process then ran on under a controller nothing reaches.
func TestStartReturnsRunning(t *testing.T) {
	initTestFilestore(t)

	t.Run("a process that runs", func(t *testing.T) {
		proc := newFakeProc()
		entered, release := make(chan struct{}), make(chan struct{})
		stubProcessStart(t, func() (*shellexec.ShellProc, error) {
			close(entered)
			<-release
			return proc.shellProc(), nil
		})
		blockId, tabId := insertAgentBlock(t, fakeProgramMeta())
		t.Cleanup(func() { DestroyBlockController(blockId) })

		returned := make(chan error, 1)
		go func() { returned <- ResyncController(context.Background(), tabId, blockId, nil, true) }()
		waitFor(t, "the process start to begin", entered)
		select {
		case err := <-returned:
			t.Fatalf("the start returned (%v) while its process was still starting", err)
		case <-time.After(100 * time.Millisecond):
		}
		close(release)
		select {
		case err := <-returned:
			if err != nil {
				t.Fatal(err)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("the start never returned after its process started")
		}
		if st := GetBlockControllerRuntimeStatus(blockId); st == nil || st.ShellProcStatus != Status_Running {
			t.Fatalf("the start returned with the block at %+v, want running", st)
		}
	})

	t.Run("a process that fails to start", func(t *testing.T) {
		stubProcessStart(t, func() (*shellexec.ShellProc, error) {
			time.Sleep(50 * time.Millisecond)
			return nil, errors.New("The filename or extension is too long.")
		})
		blockId, tabId := insertAgentBlock(t, fakeProgramMeta())
		t.Cleanup(func() { DestroyBlockController(blockId) })

		if err := ResyncController(context.Background(), tabId, blockId, nil, true); err != nil {
			t.Fatal(err)
		}
		st := GetBlockControllerRuntimeStatus(blockId)
		if st == nil || st.ShellProcStatus != Status_Done || st.ShellProcExitCode == 0 {
			t.Fatalf("the start returned with the block at %+v, want done with a failing exit", st)
		}
	})
}

// A destroy (a close, a forced restart) takes its controller out of the registry, so a process that starts on it
// afterwards would run where no stop reaches it, beside the block's next one (initiative 6d175339 ran two conductors
// in one tab).
func TestDestroyDuringStartEndsProcess(t *testing.T) {
	initTestFilestore(t)

	t.Run("while its process starts", func(t *testing.T) {
		proc := newFakeProc()
		entered, release := make(chan struct{}), make(chan struct{})
		stubProcessStart(t, func() (*shellexec.ShellProc, error) {
			close(entered)
			<-release
			return proc.shellProc(), nil
		})
		blockId, tabId := insertAgentBlock(t, fakeProgramMeta())
		t.Cleanup(func() { DestroyBlockController(blockId) })

		returned := make(chan error, 1)
		go func() { returned <- ResyncController(context.Background(), tabId, blockId, nil, true) }()
		waitFor(t, "the process start to begin", entered)
		sc, ok := getController(blockId).(*ShellController)
		if !ok {
			t.Fatalf("controller = %T, want the shell controller the resync registered", getController(blockId))
		}
		DestroyBlockController(blockId)
		close(release)
		select {
		case err := <-returned:
			if err != nil {
				t.Fatal(err)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("the start never returned")
		}

		select {
		case <-proc.gone:
		case <-time.After(time.Second):
			t.Fatal("the process its destroyed controller started was left running")
		}
		sc.WithLock(func() {
			if sc.ShellProc != nil {
				t.Error("a destroyed controller adopted the process it started")
			}
			if sc.ProcStatus == Status_Running {
				t.Errorf("a destroyed controller reads %q", sc.ProcStatus)
			}
		})
	})

	t.Run("before its process start begins", func(t *testing.T) {
		starts := 0
		stubProcessStart(t, func() (*shellexec.ShellProc, error) {
			starts++
			return newFakeProc().shellProc(), nil
		})
		blockId, tabId := insertAgentBlock(t, fakeProgramMeta())
		sc := MakeShellController(tabId, blockId, BlockController_Cmd, "").(*ShellController)
		sc.Stop(true, Status_Done, true)

		proc, err := sc.setupAndStartShellProcess(context.Background(), &RunShellOpts{}, fakeProgramMeta())
		if err != nil {
			t.Fatal(err)
		}
		if proc != nil || starts != 0 {
			t.Fatalf("a destroyed controller started a process (returned %v, %d starts)", proc, starts)
		}
	})
}

// holdDoneClient records the events it delivers, in delivery order, and holds the delivery of a done controller status
// until an agent:status arrives or the hold ends. A done held that way lets an idle published at the same time pass it,
// so an idle the exit published before or beside the done status lands first in events.
type holdDoneClient struct {
	mu     sync.Mutex
	events []wps.WaveEvent
	idle   chan struct{}
	once   sync.Once
}

// controllerStatusOf returns an event's controller status, published as a value or a pointer, or nil for another event.
func controllerStatusOf(event wps.WaveEvent) *BlockControllerRuntimeStatus {
	switch data := event.Data.(type) {
	case BlockControllerRuntimeStatus:
		return &data
	case *BlockControllerRuntimeStatus:
		return data
	}
	return nil
}

func (c *holdDoneClient) SendEvent(_ string, event wps.WaveEvent) {
	if _, ok := event.Data.(baseds.AgentStatusData); ok {
		c.once.Do(func() { close(c.idle) })
	} else if st := controllerStatusOf(event); st != nil && st.ShellProcStatus == Status_Done {
		select {
		case <-c.idle:
		case <-time.After(500 * time.Millisecond):
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, event)
}

// An agent whose launch dies before its session must read done before idle: a window that reads the exit's idle row
// first fires "Finished" for a dead launch. The idle goroutine starts after markExited published the done status, so
// it cannot pass that status even while its delivery is held.
func TestExitPublishesDoneBeforeIdle(t *testing.T) {
	initTestFilestore(t)
	proc := newFakeProc()
	stubProcessStart(t, func() (*shellexec.ShellProc, error) { return proc.shellProc(), nil })
	blockId, tabId := insertAgentBlock(t, fakeProgramMeta())
	t.Cleanup(func() { DestroyBlockController(blockId) })
	ctx := context.Background()
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Tab, tabId), waveobj.MetaMapType{"session:agent": "claude"}, false); err != nil {
		t.Fatal(err)
	}
	if err := ResyncController(ctx, tabId, blockId, nil, true); err != nil {
		t.Fatal(err)
	}

	cc := &holdDoneClient{idle: make(chan struct{})}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(cc)
	t.Cleanup(func() { wps.Broker.SetClient(prevClient) })
	const subscriber = "done-before-idle"
	wps.Broker.Subscribe(subscriber, wps.SubscriptionRequest{Event: wps.Event_ControllerStatus, AllScopes: true})
	wps.Broker.Subscribe(subscriber, wps.SubscriptionRequest{Event: wps.Event_AgentStatus, AllScopes: true})
	t.Cleanup(func() {
		wps.Broker.Unsubscribe(subscriber, wps.Event_ControllerStatus)
		wps.Broker.Unsubscribe(subscriber, wps.Event_AgentStatus)
	})

	proc.KillGraceful(0) // the launch dies on its own, before any session
	waitFor(t, "the exit's idle agent:status", cc.idle)

	cc.mu.Lock()
	defer cc.mu.Unlock()
	var order []string
	for _, ev := range cc.events {
		if st := controllerStatusOf(ev); st != nil && st.BlockId == blockId && st.ShellProcStatus == Status_Done {
			order = append(order, "done")
		} else if data, ok := ev.Data.(baseds.AgentStatusData); ok && data.ORef == waveobj.MakeORef(waveobj.OType_Block, blockId).String() && data.State == baseds.AgentState_Idle {
			order = append(order, "idle")
		}
	}
	if len(order) == 0 || order[0] != "done" || !slices.Contains(order, "idle") {
		t.Fatalf("exit events = %v, want the done controller status before the idle agent:status", order)
	}
}

type captureClient struct {
	mu     sync.Mutex
	events []wps.WaveEvent
}

func (c *captureClient) SendEvent(_ string, event wps.WaveEvent) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, event)
}

// A store append can fail under load (the filestore's reload from sqlite outlasts DefaultTimeout). The chunk must
// still reach the live terminal, and the store error must still reach the caller.
func TestFailedAppendStillPublishesChunk(t *testing.T) {
	initTestFilestore(t)

	cc := &captureClient{}
	prevClient := wps.Broker.GetClient()
	wps.Broker.SetClient(cc)
	t.Cleanup(func() { wps.Broker.SetClient(prevClient) })
	const subscriber = "failed-append-publish"
	wps.Broker.Subscribe(subscriber, wps.SubscriptionRequest{Event: wps.Event_BlockFile, AllScopes: true})
	t.Cleanup(func() { wps.Broker.Unsubscribe(subscriber, wps.Event_BlockFile) })

	// no term file was ever made for this block, so the store append fails
	const blockId = "failed-append-block"
	chunk := []byte("output the store could not keep\r\n")
	err := HandleAppendBlockFile(blockId, wavebase.BlockFile_Term, chunk)
	if err == nil {
		t.Fatal("an append to a missing file must return the store error")
	}

	cc.mu.Lock()
	defer cc.mu.Unlock()
	if len(cc.events) != 1 {
		t.Fatalf("published %d events, want 1", len(cc.events))
	}
	ev := cc.events[0]
	if !ev.HasScope(waveobj.MakeORef(waveobj.OType_Block, blockId).String()) {
		t.Errorf("scopes = %v, want the block's oref", ev.Scopes)
	}
	data, ok := ev.Data.(*wps.WSFileEventData)
	if !ok {
		t.Fatalf("data type = %T, want *wps.WSFileEventData", ev.Data)
	}
	if data.FileOp != wps.FileOp_Append || data.FileName != wavebase.BlockFile_Term || data.ZoneId != blockId {
		t.Errorf("data = %#v, want an append to the block's term file", data)
	}
	if data.Data64 != base64.StdEncoding.EncodeToString(chunk) {
		t.Errorf("published data64 = %q, want the chunk", data.Data64)
	}
}

// withSnapshotStore makes the process a snapshot app whose store is base: its scratch dir is base/scratch, beside the
// data dir.
func withSnapshotStore(t *testing.T, base string, snapshot bool) string {
	t.Helper()
	oldData, oldSnapshot := wavebase.DataHome_VarCache, wavebase.Snapshot_VarCache
	wavebase.DataHome_VarCache = filepath.Join(base, "data")
	wavebase.Snapshot_VarCache = snapshot
	t.Cleanup(func() { wavebase.DataHome_VarCache, wavebase.Snapshot_VarCache = oldData, oldSnapshot })
	return wavebase.SnapshotScratchDir()
}

func TestSnapshotStartRefusal(t *testing.T) {
	base := t.TempDir()
	scratch := withSnapshotStore(t, base, true)
	if want := filepath.Join(base, "scratch"); scratch != want {
		t.Fatalf("scratch dir = %q, want %q beside the data dir", scratch, want)
	}
	cases := []struct {
		name string
		cwd  string
		want bool // may start
	}{
		{"the scratch dir itself", scratch, true},
		{"a project inside it", filepath.Join(scratch, "proj", "sub"), true},
		{"no cwd, so the shell's default, the home dir", "", false},
		{"a home-relative path", "~/code/waveterm", false},
		{"a relative path", filepath.Join("proj", "sub"), false},
		{"the snapshot's own store", base, false},
		{"a sibling sharing the scratch prefix", filepath.Join(base, "scratch-other"), false},
		{"a path climbing out of scratch", filepath.Join(scratch, "..", "data"), false},
		{"the store's parent", filepath.Dir(base), false},
	}
	for _, c := range cases {
		err := snapshotStartRefusal(true, scratch, c.cwd)
		if got := err == nil; got != c.want {
			t.Errorf("%s: snapshotStartRefusal(%q) = %v, want may-start %v", c.name, c.cwd, err, c.want)
		}
	}

	err := snapshotStartRefusal(true, scratch, "D:/code/arcterm")
	if err == nil {
		t.Fatal("a real checkout outside scratch must be refused")
	}
	for _, part := range []string{"snapshot store", "D:/code/arcterm", scratch} {
		if !strings.Contains(err.Error(), part) {
			t.Errorf("refusal %q does not name %q", err, part)
		}
	}

	// without ARC_SNAPSHOT nothing is refused, whatever the cwd
	for _, cwd := range []string{"", "~/code/waveterm", base, filepath.Dir(base)} {
		if err := snapshotStartRefusal(false, scratch, cwd); err != nil {
			t.Errorf("guard off: snapshotStartRefusal(%q) = %v, want nil", cwd, err)
		}
	}
}

// a copied block's cwd is a real checkout: the start is refused with the reason (the pane shows it as failed to
// start), and no process is made. Both the pane mounting and the boot's RestoreLiveAgents come through here.
func TestResyncRefusesAProcessOutsideTheSnapshotScratch(t *testing.T) {
	base := t.TempDir()
	withSnapshotStore(t, base, true)
	meta := withMeta(agentMeta("claude", "--resume", "abc"), waveobj.MetaKey_CmdCwd, filepath.Join(base, "checkout"))
	blockId, tabId := insertAgentBlock(t, meta)
	t.Cleanup(func() { DestroyBlockController(blockId) })

	err := ResyncController(context.Background(), tabId, blockId, nil, false)
	if err == nil || !strings.Contains(err.Error(), "snapshot store") {
		t.Fatalf("ResyncController outside the scratch dir = %v, want the snapshot refusal", err)
	}
	status := GetBlockControllerRuntimeStatus(blockId)
	if status == nil || status.ShellProcStatus != Status_Init {
		t.Errorf("status after the refusal = %+v, want a controller still at %q with no process", status, Status_Init)
	}
}
