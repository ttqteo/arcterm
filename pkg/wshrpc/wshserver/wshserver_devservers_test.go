// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/devservers"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// scriptDetached points the detached handlers at their own file, a roster of facts (nil: it can't be read) and a
// process list where only the pids in runs exist, each created when its launch started (a value is its creation time).
func scriptDetached(t *testing.T, facts *agentRosterFacts, runs map[int32]int64) string {
	t.Helper()
	restoreFacts, restorePath, restoreProbe := loadAgentRosterFacts, detachedPath, detachedProbe
	t.Cleanup(func() { loadAgentRosterFacts, detachedPath, detachedProbe = restoreFacts, restorePath, restoreProbe })
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) {
		if facts == nil {
			return nil, errors.New("roster unavailable")
		}
		return facts, nil
	}
	path := filepath.Join(t.TempDir(), "detached.json")
	detachedPath = func() string { return path }
	detachedProbe = func(context.Context) (*devservers.ProcProbe, error) {
		return &devservers.ProcProbe{
			Alive:    func(pid int32) bool { _, ok := runs[pid]; return ok },
			CreateMs: func(pid int32) (int64, bool) { ct, ok := runs[pid]; return ct, ok },
		}, nil
	}
	return path
}

func TestListDetachedCommandRenamesTheOwnerToItsBlocksCurrentName(t *testing.T) {
	agent := agentFacts("tab-a", "renamed since", "blk-a", "claude", "idle")
	path := scriptDetached(t, &agentRosterFacts{Tabs: []agentTabFacts{agent}}, map[int32]int64{300: 1000})
	ws := &WshServer{}
	if err := ws.RecordDetachedCommand(context.Background(), wshrpc.CommandRecordDetachedData{Pid: 300, StartMs: 1000, BlockId: "blk-a", Cmd: "curl big"}); err != nil {
		t.Fatal(err)
	}
	// the stored owner carries the name the block had when it ran
	stored, _ := devservers.DetachedLaunches(path)
	if len(stored) != 1 || stored[0].Owner.Name != "renamed since" {
		t.Fatalf("stored = %+v; record names the block as it is then", stored)
	}
	stored[0].Owner.Name = "old name"
	if err := devservers.RecordDetached(path, stored[0]); err != nil {
		t.Fatal(err)
	}
	// a block arcterm no longer has keeps the name it had, and its launch has stopped
	if err := devservers.RecordDetached(path, devservers.DetachedLaunch{
		Pid: 400, StartMs: 2000, Cmd: "gone", Owner: devservers.ServerOwner{Kind: devservers.OwnerAgent, BlockId: "closed-blk", TabId: "tab-g", Name: "closed"},
	}); err != nil {
		t.Fatal(err)
	}
	rtn, err := ws.ListDetachedCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(rtn.Launches) != 2 {
		t.Fatalf("launches = %+v; want both", rtn.Launches)
	}
	if l := rtn.Launches[0]; l.Pid != 300 || l.StopMs != 0 || l.Owner.Name != "renamed since" || l.Owner.TabId != "tab-a" || l.Owner.Kind != devservers.OwnerAgent || l.Owner.Harness != "claude" {
		t.Fatalf("launches[0] = %+v; want the running launch under its block's current name", l)
	}
	if l := rtn.Launches[1]; l.Pid != 400 || l.StopMs == 0 || l.Owner.Name != "closed" {
		t.Fatalf("launches[1] = %+v; want the stopped launch with the name it was recorded under", l)
	}
}

func TestListDetachedCommandKeepsTheStoredOwnersWhenTheRosterCannotBeRead(t *testing.T) {
	path := scriptDetached(t, nil, map[int32]int64{300: 1000})
	if err := devservers.RecordDetached(path, devservers.DetachedLaunch{
		Pid: 300, StartMs: 1000, Owner: devservers.ServerOwner{Kind: devservers.OwnerAgent, BlockId: "blk-a", TabId: "tab-a", Name: "as recorded"},
	}); err != nil {
		t.Fatal(err)
	}
	rtn, err := (&WshServer{}).ListDetachedCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(rtn.Launches) != 1 || rtn.Launches[0].Owner.Name != "as recorded" {
		t.Fatalf("launches = %+v; want the launch under the stored owner", rtn.Launches)
	}
}

func TestListDetachedCommandStillListsTheStoredLaunchesWhenTheProcessListCannotBeRead(t *testing.T) {
	// no process runs in the script, so a launch would read stopped if the process list had been read
	path := scriptDetached(t, &agentRosterFacts{}, nil)
	detachedProbe = func(context.Context) (*devservers.ProcProbe, error) {
		return nil, errors.New("process table unavailable")
	}
	if err := devservers.RecordDetached(path, devservers.DetachedLaunch{Pid: 300, StartMs: 1000, Cmd: "curl big"}); err != nil {
		t.Fatal(err)
	}
	rtn, err := (&WshServer{}).ListDetachedCommand(context.Background())
	if err != nil {
		t.Fatalf("list returned %v; a failed process read is logged, not returned", err)
	}
	if len(rtn.Launches) != 1 || rtn.Launches[0].Pid != 300 || rtn.Launches[0].StopMs != 0 {
		t.Fatalf("launches = %+v; want the stored launch, not marked stopped", rtn.Launches)
	}
}

func TestListDetachedCommandListsNoneAsAnEmptyList(t *testing.T) {
	scriptDetached(t, &agentRosterFacts{}, nil)
	rtn, err := (&WshServer{}).ListDetachedCommand(context.Background())
	if err != nil || rtn == nil || rtn.Launches == nil || len(rtn.Launches) != 0 {
		t.Fatalf("list = %#v, %v; want an empty list that is not null", rtn, err)
	}
}

func TestDismissDetachedCommandHidesAStoppedLaunchAndRefusesARunningOne(t *testing.T) {
	path := scriptDetached(t, &agentRosterFacts{}, map[int32]int64{301: 1001})
	ws := &WshServer{}
	for _, l := range []devservers.DetachedLaunch{{Pid: 300, StartMs: 1000}, {Pid: 301, StartMs: 1001}} {
		if err := devservers.RecordDetached(path, l); err != nil {
			t.Fatal(err)
		}
	}
	if rtn, err := ws.ListDetachedCommand(context.Background()); err != nil || len(rtn.Launches) != 2 || rtn.Launches[0].StopMs == 0 {
		t.Fatalf("list = %+v, %v; want 300 stopped and 301 running", rtn, err)
	}
	if err := ws.DismissDetachedCommand(context.Background(), wshrpc.CommandDismissDetachedData{Pid: 301, StartMs: 1001}); err == nil {
		t.Fatal("dismissing the running launch returned nil; it must refuse")
	}
	if err := ws.DismissDetachedCommand(context.Background(), wshrpc.CommandDismissDetachedData{Pid: 300, StartMs: 1000}); err != nil {
		t.Fatal(err)
	}
	rtn, err := ws.ListDetachedCommand(context.Background())
	if err != nil || len(rtn.Launches) != 1 || rtn.Launches[0].Pid != 301 {
		t.Fatalf("list after dismiss = %+v, %v; want only the running 301", rtn, err)
	}
	if err := ws.DismissDetachedCommand(context.Background(), wshrpc.CommandDismissDetachedData{Pid: 0, StartMs: 0}); err == nil {
		t.Fatal("dismissing no launch (pid 0) returned nil; a call without a launch is a mistake")
	}
}

func TestMachineHoldersNamesAgentsAndTerminals(t *testing.T) {
	agent := agentFacts("tab-a", "portal", "blk-a", "claude", "working")
	term := agentFacts("tab-t", "dev", "blk-t", "", "")
	stopped := agentFacts("tab-s", "old", "blk-s", "", "")
	stopped.ShellRunning = false
	restoreFacts := loadAgentRosterFacts
	restorePid := consumerBlockPid
	t.Cleanup(func() { loadAgentRosterFacts = restoreFacts; consumerBlockPid = restorePid })
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) {
		return &agentRosterFacts{Tabs: []agentTabFacts{agent, term, stopped}}, nil
	}
	consumerBlockPid = func(blockId string) int { return map[string]int{"blk-a": 20, "blk-t": 30, "blk-s": 40}[blockId] }
	holders, err := readMachineHolders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if h := holders[20]; h.Kind != devservers.OwnerAgent || h.TabId != "tab-a" || h.Name != "portal" || h.Harness != "claude" {
		t.Fatalf("holders[20] = %+v; want the claude agent", h)
	}
	if h := holders[30]; h.Kind != devservers.OwnerTerminal || h.TabId != "tab-t" || h.Name != "dev" {
		t.Fatalf("holders[30] = %+v; want the terminal", h)
	}
	if _, ok := holders[40]; ok {
		t.Fatal("a tab whose shell stopped holds nothing")
	}
}

func TestMachineHoldersNameADetachedLaunchByItsBlock(t *testing.T) {
	agent := agentFacts("tab-a", "dev env", "blk-a", "claude", "idle")
	restoreFacts, restorePid, restorePath := loadAgentRosterFacts, consumerBlockPid, detachedPath
	t.Cleanup(func() { loadAgentRosterFacts, consumerBlockPid, detachedPath = restoreFacts, restorePid, restorePath })
	loadAgentRosterFacts = func(context.Context) (*agentRosterFacts, error) {
		return &agentRosterFacts{Tabs: []agentTabFacts{agent}}, nil
	}
	consumerBlockPid = func(string) int { return 20 }
	path := filepath.Join(t.TempDir(), "detached.json")
	detachedPath = func() string { return path }

	ws := &WshServer{}
	if err := ws.RecordDetachedCommand(context.Background(), wshrpc.CommandRecordDetachedData{Pid: 300, StartMs: 1000, BlockId: "blk-a"}); err != nil {
		t.Fatal(err)
	}
	// a block arcterm no longer has keeps the name it had at launch
	if err := devservers.RecordDetached(path, devservers.DetachedLaunch{
		Pid: 400, StartMs: 2000, Owner: devservers.ServerOwner{Kind: devservers.OwnerAgent, BlockId: "gone", TabId: "tab-g", Name: "closed"},
	}); err != nil {
		t.Fatal(err)
	}
	holders, err := readMachineHolders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if h := holders[300]; h.Kind != devservers.OwnerAgent || h.TabId != "tab-a" || h.Name != "dev env" || !h.Detached {
		t.Fatalf("holders[300] = %+v; want the agent that ran wsh detach", h)
	}
	if h := holders[400]; h.Name != "closed" || !h.Detached {
		t.Fatalf("holders[400] = %+v; want the closed tab's name from the record", h)
	}
	if h := holders[20]; h.Detached || h.TabId != "tab-a" {
		t.Fatalf("holders[20] = %+v; the shell still holds as before", h)
	}
}
