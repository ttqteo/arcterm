// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// closeRig scripts what closing a worker touches outside the roster: the tab's workspace and the tab delete, which it
// records.
type closeRig struct {
	deleted    []string // "<workspace>/<tab>/<recursive>"
	deleteErr  error
	workspace  string
	findErr    error
	workspaces []string // the tabs whose workspace was looked up
}

func scriptClose(t *testing.T) *closeRig {
	t.Helper()
	rig := &closeRig{workspace: "ws-1"}
	swap(t, &findCloseWorkspace, func(_ context.Context, tabId string) (string, error) {
		rig.workspaces = append(rig.workspaces, tabId)
		return rig.workspace, rig.findErr
	})
	swap(t, &closeTab, func(_ context.Context, workspaceId, tabId string, recursive bool) (string, error) {
		rig.deleted = append(rig.deleted, workspaceId+"/"+tabId+"/"+map[bool]string{true: "recursive", false: "tab only"}[recursive])
		return "", rig.deleteErr
	})
	return rig
}

// two agents: the caller (tab A, a lead) and the worker it started (tab B), in the state given. Another agent (tab C)
// is no one's parent.
func closeRoster(t *testing.T, workerState string, workerParent string) *agentRosterFacts {
	t.Helper()
	lead := agentFacts(agentsTabA, "lead", agentsBlockA, "claude", baseds.AgentState_Idle)
	worker := agentFacts(agentsTabB, "scribe", agentsBlockB, "claude", workerState)
	if workerParent != "" {
		worker.Tab.Meta = waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: workerParent}
	}
	other := agentFacts(agentsTabC, "scout", agentsBlockC, "pi", baseds.AgentState_Idle)
	facts := &agentRosterFacts{Tabs: []agentTabFacts{lead, worker, other}}
	scriptAgents(t, facts)
	return facts
}

func closeData(tab string) wshrpc.CommandAgentsCloseData {
	return wshrpc.CommandAgentsCloseData{Tab: tab, FromORef: "block:" + agentsBlockA}
}

func TestAgentsCloseDeletesAnIdleWorkersTab(t *testing.T) {
	rig := scriptClose(t)
	closeRoster(t, baseds.AgentState_Idle, agentsTabA)
	// a unique prefix names the tab, as for every wsh agents command
	if err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData("bbbb2222")); err != nil {
		t.Fatalf("AgentsCloseCommand: %v", err)
	}
	// never recursive: closing a worker must not take the person's window with it
	if want := []string{"ws-1/" + agentsTabB + "/tab only"}; !slices.Equal(rig.deleted, want) {
		t.Fatalf("deleted %v, want %v", rig.deleted, want)
	}
	if !slices.Equal(rig.workspaces, []string{agentsTabB}) {
		t.Errorf("looked for the workspace of %v, want the worker's tab", rig.workspaces)
	}
}

func TestAgentsCloseDeletesASleepingWorkersTab(t *testing.T) {
	rig := scriptClose(t)
	facts := closeRoster(t, baseds.AgentState_Idle, agentsTabA)
	worker := &facts.Tabs[1]
	worker.ShellRunning, worker.Sleeping, worker.Cmd = false, 1_700_000_000_000, "claude"
	if err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(agentsTabB)); err != nil {
		t.Fatalf("AgentsCloseCommand: %v", err)
	}
	if len(rig.deleted) != 1 {
		t.Fatalf("deleted %v, want the sleeping worker's tab", rig.deleted)
	}
}

func TestAgentsCloseRefusesWhatIsNotTheCallersIdleWorker(t *testing.T) {
	cases := []struct {
		name         string
		state        string
		parent       string
		tab          string
		wantInReason string
	}{
		{"another agent's worker", baseds.AgentState_Idle, agentsTabC, agentsTabB, "not a worker you started"},
		{"a tab no agent started", baseds.AgentState_Idle, "", agentsTabC, "not a worker you started"},
		{"the caller's own tab", baseds.AgentState_Idle, "", agentsTabA, "not a worker you started"},
		{"a working worker", baseds.AgentState_Working, agentsTabA, agentsTabB, "wsh agents wait"},
		{"a worker on a permission prompt", baseds.AgentState_Waiting, agentsTabA, agentsTabB, "question or a permission"},
		{"a tab that is not an agent", baseds.AgentState_Idle, agentsTabA, "nope-tab", "not a live agent"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rig := scriptClose(t)
			closeRoster(t, c.state, c.parent)
			err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(c.tab))
			if err == nil || !strings.Contains(err.Error(), c.wantInReason) {
				t.Fatalf("err = %v, want a refusal that says %q", err, c.wantInReason)
			}
			if len(rig.deleted) != 0 || len(rig.workspaces) != 0 {
				t.Fatalf("a refused close still touched the store: deleted %v, workspaces %v", rig.deleted, rig.workspaces)
			}
		})
	}
}

// the roster says a worker is asking while a question is open, whatever its last status was
func TestAgentsCloseRefusesAWorkerWithAQuestionOpen(t *testing.T) {
	rig := scriptClose(t)
	facts := closeRoster(t, baseds.AgentState_Idle, agentsTabA)
	facts.Tabs[1].OpenAsk = true
	err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(agentsTabB))
	if err == nil || !strings.Contains(err.Error(), "question") || len(rig.deleted) != 0 {
		t.Fatalf("err = %v, deleted %v: want a refusal naming the question", err, rig.deleted)
	}
}

func TestAgentsCloseNeedsTheCallerToBeAnAgent(t *testing.T) {
	rig := scriptClose(t)
	closeRoster(t, baseds.AgentState_Idle, agentsTabA)
	data := closeData(agentsTabB)
	data.FromORef = "block:not-in-any-tab"
	err := (&WshServer{}).AgentsCloseCommand(context.Background(), data)
	if err == nil || len(rig.deleted) != 0 {
		t.Fatalf("err = %v, deleted %v: a caller in no tab closes nothing", err, rig.deleted)
	}
}

func TestAgentsCloseSaysWhenTheTabCannotBeDeleted(t *testing.T) {
	t.Run("the delete fails", func(t *testing.T) {
		rig := scriptClose(t)
		rig.deleteErr = errors.New("disk full")
		closeRoster(t, baseds.AgentState_Idle, agentsTabA)
		err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(agentsTabB))
		if err == nil || !strings.Contains(err.Error(), "disk full") || !strings.Contains(err.Error(), "bbbb2222") {
			t.Fatalf("err = %v, want the cause and the worker named", err)
		}
	})
	t.Run("the tab is in no workspace", func(t *testing.T) {
		rig := scriptClose(t)
		rig.workspace = ""
		closeRoster(t, baseds.AgentState_Idle, agentsTabA)
		err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(agentsTabB))
		if err == nil || len(rig.deleted) != 0 {
			t.Fatalf("err = %v, deleted %v: want an error and no delete", err, rig.deleted)
		}
	})
	t.Run("the workspace cannot be read", func(t *testing.T) {
		rig := scriptClose(t)
		rig.findErr = errors.New("db locked")
		closeRoster(t, baseds.AgentState_Idle, agentsTabA)
		err := (&WshServer{}).AgentsCloseCommand(context.Background(), closeData(agentsTabB))
		if err == nil || !strings.Contains(err.Error(), "db locked") {
			t.Fatalf("err = %v, want the cause", err)
		}
	})
}

// ---- the hour close ----

const (
	restNotice = int64(1_700_000_000_000)
	restBlock  = "d0000000-0000-4000-8000-000000000004"
	restTab    = "dddd4444-tab"
)

// restRig scripts closeRestedWorkers: the worker blocks' stored form, which of their processes run, the clock and what
// closeTab was asked to delete. The set is reset for the test.
type restRig struct {
	blocks  map[string]*waveobj.Block
	running map[string]bool
	loads   int
	closed  []string // the tabs closeTab was asked to delete
	failing map[string]error
	now     time.Time
}

func scriptRest(t *testing.T) *restRig {
	t.Helper()
	resetWorkerBlocks(t)
	// the holds are the process's: a failed close in an earlier test must not hold this one's worker
	clearHolds := func() {
		originHeldMu.Lock()
		defer originHeldMu.Unlock()
		for key := range originHeld {
			if strings.HasPrefix(key, workerCloseHoldPrefix) {
				delete(originHeld, key)
			}
		}
	}
	clearHolds()
	t.Cleanup(clearHolds)
	rig := &restRig{blocks: map[string]*waveobj.Block{}, running: map[string]bool{}, failing: map[string]error{}, now: time.UnixMilli(restNotice)}
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) { return nil, nil }
	swap(t, &loadWorkerBlocks, func(_ context.Context, ids []string) (map[string]*waveobj.Block, error) {
		rig.loads++
		out := map[string]*waveobj.Block{}
		for _, id := range ids {
			if b := rig.blocks[id]; b != nil {
				out[id] = b
			}
		}
		return out, nil
	})
	swap(t, &controllerExited, func(blockId string) (bool, int) { return !rig.running[blockId], 0 })
	swap(t, &findCloseWorkspace, func(context.Context, string) (string, error) { return "ws-1", nil })
	swap(t, &closeTab, func(_ context.Context, _, tabId string, _ bool) (string, error) {
		rig.closed = append(rig.closed, tabId)
		return "", rig.failing[tabId]
	})
	swap(t, &originNow, func() time.Time { return rig.now })
	return rig
}

// addRested stores a worker block that went to sleep right after its notice, so it is due an hour on
func (r *restRig) addRested(blockId, tabId string, edit func(meta waveobj.MetaMapType)) {
	meta := waveobj.MetaMapType{
		waveobj.MetaKey_AgentSleeping: float64(restNotice + 1_000),
		waveobj.MetaKey_AgentNoticeTs: float64(restNotice),
		waveobj.MetaKey_AgentTurnEnd:  float64(restNotice - 5_000),
	}
	if edit != nil {
		edit(meta)
	}
	r.blocks[blockId] = &waveobj.Block{OID: blockId, ParentORef: "tab:" + tabId, Meta: meta}
	workerBlocksAdd(blockId)
}

func (r *restRig) hourLater() { r.now = time.UnixMilli(restNotice + 1_000).Add(agentworker.CloseAfter) }

func TestCloseRestedWorkersReadsNothingWithNoWorker(t *testing.T) {
	rig := scriptRest(t)
	closeRestedWorkers(context.Background())
	if rig.loads != 0 || len(rig.closed) != 0 {
		t.Fatalf("an empty set read the store %d times and closed %v", rig.loads, rig.closed)
	}
}

func TestCloseRestedWorkersClosesAWorkerRestedForAnHour(t *testing.T) {
	rig := scriptRest(t)
	rig.addRested(restBlock, restTab, nil)

	rig.now = rig.now.Add(time.Hour - time.Minute) // the notice's age is not the sleep's, and no hour has passed on either
	closeRestedWorkers(context.Background())
	if len(rig.closed) != 0 {
		t.Fatalf("closed %v a minute short of an hour", rig.closed)
	}

	rig.hourLater()
	closeRestedWorkers(context.Background())
	if !slices.Equal(rig.closed, []string{restTab}) {
		t.Fatalf("closed %v, want the rested worker's tab %s", rig.closed, restTab)
	}
}

func TestCloseRestedWorkersLeavesTheOthersAlone(t *testing.T) {
	cases := []struct {
		name string
		edit func(meta waveobj.MetaMapType)
	}{
		{"one the person typed into after its notice", func(m waveobj.MetaMapType) { m[waveobj.MetaKey_AgentTurnEnd] = float64(restNotice + 10) }},
		{"one owed a new notice", func(m waveobj.MetaMapType) { m[waveobj.MetaKey_AgentNoticeOwed] = float64(restNotice + 10) }},
		{"an orphan", func(m waveobj.MetaMapType) { m[waveobj.MetaKey_AgentOrphanTs] = float64(restNotice + 10) }},
		{"one that was never told", func(m waveobj.MetaMapType) { delete(m, waveobj.MetaKey_AgentNoticeTs) }},
		{"one that is awake", func(m waveobj.MetaMapType) { delete(m, waveobj.MetaKey_AgentSleeping) }},
		{"one asleep from before its notice", func(m waveobj.MetaMapType) { m[waveobj.MetaKey_AgentSleeping] = float64(restNotice - 1) }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rig := scriptRest(t)
			rig.addRested(restBlock, restTab, c.edit)
			rig.now = time.UnixMilli(restNotice).Add(10 * agentworker.CloseAfter)
			closeRestedWorkers(context.Background())
			if len(rig.closed) != 0 {
				t.Fatalf("closed %v", rig.closed)
			}
		})
	}
}

// a worker the person woke is awake whatever agent:sleeping still says until it reports in
func TestCloseRestedWorkersLeavesAWorkerWhoseProcessRuns(t *testing.T) {
	rig := scriptRest(t)
	rig.addRested(restBlock, restTab, nil)
	rig.running[restBlock] = true
	rig.hourLater()
	closeRestedWorkers(context.Background())
	if len(rig.closed) != 0 {
		t.Fatalf("closed %v, a worker whose process runs", rig.closed)
	}
}

// the pass reads only the worker blocks: the block it does not know of is never loaded
func TestCloseRestedWorkersLooksOnlyAtTheWorkerBlocks(t *testing.T) {
	rig := scriptRest(t)
	rig.addRested(restBlock, restTab, nil)
	plain := "e0000000-0000-4000-8000-000000000005"
	rig.blocks[plain] = &waveobj.Block{OID: plain, ParentORef: "tab:eeee5555-tab", Meta: rig.blocks[restBlock].Meta}
	rig.hourLater()
	closeRestedWorkers(context.Background())
	if !slices.Equal(rig.closed, []string{restTab}) {
		t.Fatalf("closed %v, want only the worker's tab", rig.closed)
	}
}

// a block the store no longer has is dropped from the set, so the pass stops reading for it
func TestCloseRestedWorkersForgetsABlockThatIsGone(t *testing.T) {
	rig := scriptRest(t)
	workerBlocksAdd(restBlock) // no stored block
	closeRestedWorkers(context.Background())
	if workerBlocksAny() {
		t.Fatalf("the set still holds %v", workerBlocksList())
	}
	if len(rig.closed) != 0 {
		t.Fatalf("closed %v", rig.closed)
	}
}

// a close that fails is logged and tried again later, not on every pass of the 15-second loop
func TestCloseRestedWorkersRetriesAFailedCloseLater(t *testing.T) {
	rig := scriptRest(t)
	rig.addRested(restBlock, restTab, nil)
	rig.failing[restTab] = errors.New("workspace gone")
	rig.hourLater()
	closeRestedWorkers(context.Background())
	closeRestedWorkers(context.Background())
	if len(rig.closed) != 1 {
		t.Fatalf("tried %d times in a row, want 1 with a hold between", len(rig.closed))
	}
	rig.now = rig.now.Add(workerCloseRetry + time.Second)
	delete(rig.failing, restTab)
	closeRestedWorkers(context.Background())
	if len(rig.closed) != 2 {
		t.Fatalf("tried %d times in all, want a second once the hold ran out", len(rig.closed))
	}
}

// one worker that cannot be closed does not keep the next one open
func TestCloseRestedWorkersClosesTheNextAfterAFailure(t *testing.T) {
	rig := scriptRest(t)
	second, secondTab := "f0000000-0000-4000-8000-000000000006", "ffff6666-tab"
	rig.addRested(restBlock, restTab, nil)
	rig.addRested(second, secondTab, nil)
	rig.failing[restTab] = errors.New("boom")
	rig.hourLater()
	closeRestedWorkers(context.Background())
	if !slices.Contains(rig.closed, secondTab) {
		t.Fatalf("closed %v, want the second worker closed too", rig.closed)
	}
}

// ---- the person's Acknowledge ----

// scriptOrphanMarks has readBlockMeta read meta for every block
func scriptOrphanMarks(t *testing.T, meta waveobj.MetaMapType) {
	t.Helper()
	swap(t, &readBlockMeta, func(context.Context, string) (waveobj.MetaMapType, error) { return meta, nil })
}

func TestAgentsAckOrphanClearsBothMarksAndStampsTheAcknowledge(t *testing.T) {
	facts := &agentRosterFacts{Tabs: []agentTabFacts{agentFacts(agentsTabB, "scribe", agentsBlockB, "claude", baseds.AgentState_Idle)}}
	scriptAgents(t, facts)
	scriptOrphanMarks(t, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: float64(restNotice), waveobj.MetaKey_AgentOrphanLine: "done"})
	ackAt := time.UnixMilli(restNotice).Add(20 * time.Minute)
	swap(t, &originNow, func() time.Time { return ackAt })
	var wroteBlock string
	var wrote waveobj.MetaMapType
	swap(t, &updateBlockMeta, func(_ context.Context, blockId string, meta waveobj.MetaMapType) error {
		wroteBlock, wrote = blockId, meta
		return nil
	})
	if err := (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{Tab: agentsTabB}); err != nil {
		t.Fatal(err)
	}
	if wroteBlock != agentsBlockB {
		t.Errorf("wrote to block %q, want the worker's agent block %s", wroteBlock, agentsBlockB)
	}
	if len(wrote) != 3 {
		t.Fatalf("wrote %v, want both marks cleared and the Acknowledge stamped", wrote)
	}
	for _, k := range []string{waveobj.MetaKey_AgentOrphanTs, waveobj.MetaKey_AgentOrphanLine} {
		if v, ok := wrote[k]; !ok || v != nil {
			t.Errorf("mark %s = %v (present %v), want a delete", k, v, ok)
		}
	}
	// the orphan's hour close counts from it (agentworker.DueClose)
	if got := wrote[waveobj.MetaKey_AgentOrphanAck]; got != ackAt.UnixMilli() {
		t.Errorf("agent:orphanack = %v, want the Acknowledge's time %d", got, ackAt.UnixMilli())
	}
}

// a second press, or one on a worker whose mark is already gone, writes nothing: the hour is not moved
func TestAgentsAckOrphanWritesNothingWithNoOrphanMark(t *testing.T) {
	facts := &agentRosterFacts{Tabs: []agentTabFacts{agentFacts(agentsTabB, "scribe", agentsBlockB, "claude", baseds.AgentState_Idle)}}
	scriptAgents(t, facts)
	scriptOrphanMarks(t, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanAck: float64(restNotice)})
	writes := 0
	swap(t, &updateBlockMeta, func(context.Context, string, waveobj.MetaMapType) error { writes++; return nil })
	if err := (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{Tab: agentsTabB}); err != nil {
		t.Fatalf("an already acknowledged orphan: %v, want nil", err)
	}
	if writes != 0 {
		t.Errorf("wrote %d times for an orphan already acknowledged", writes)
	}
}

func TestAgentsAckOrphanFailures(t *testing.T) {
	facts := &agentRosterFacts{Tabs: []agentTabFacts{agentFacts(agentsTabB, "scribe", agentsBlockB, "claude", baseds.AgentState_Idle)}}
	scriptAgents(t, facts)
	scriptOrphanMarks(t, waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: float64(restNotice)})
	writes := 0
	swap(t, &updateBlockMeta, func(context.Context, string, waveobj.MetaMapType) error { writes++; return nil })

	if err := (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{}); err == nil {
		t.Error("an empty tab id was accepted")
	}
	// a tab closed since the row was drawn has nothing left to acknowledge
	if err := (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{Tab: "gone-tab"}); err != nil {
		t.Errorf("a closed tab's acknowledge: %v, want nil: its item is already gone", err)
	}
	if writes != 0 {
		t.Errorf("wrote %d times for no tab", writes)
	}

	swap(t, &updateBlockMeta, func(context.Context, string, waveobj.MetaMapType) error { return errors.New("store down") })
	err := (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{Tab: agentsTabB})
	if err == nil || !strings.Contains(err.Error(), "store down") {
		t.Errorf("err = %v, want the write's cause", err)
	}

	swap(t, &readBlockMeta, func(context.Context, string) (waveobj.MetaMapType, error) { return nil, errors.New("read failed") })
	err = (&WshServer{}).AgentsAckOrphanCommand(context.Background(), wshrpc.CommandAgentsAckOrphanData{Tab: agentsTabB})
	if err == nil || !strings.Contains(err.Error(), "read failed") {
		t.Errorf("err = %v, want the read's cause", err)
	}
}

// an acknowledged orphan was never told a parent (no agent:noticets): it closes an hour after the Acknowledge, which
// came after the sleep it was put to when it became an orphan
func TestCloseRestedWorkersClosesAnAcknowledgedOrphan(t *testing.T) {
	rig := scriptRest(t)
	ack := restNotice + int64(20*time.Minute/time.Millisecond)
	rig.addRested(restBlock, restTab, func(m waveobj.MetaMapType) {
		delete(m, waveobj.MetaKey_AgentNoticeTs)
		m[waveobj.MetaKey_AgentOrphanAck] = float64(ack)
	})

	rig.now = time.UnixMilli(ack).Add(agentworker.CloseAfter - time.Minute)
	closeRestedWorkers(context.Background())
	if len(rig.closed) != 0 {
		t.Fatalf("closed %v a minute short of an hour after the Acknowledge", rig.closed)
	}

	rig.now = time.UnixMilli(ack).Add(agentworker.CloseAfter)
	closeRestedWorkers(context.Background())
	if !slices.Equal(rig.closed, []string{restTab}) {
		t.Fatalf("closed %v, want the acknowledged orphan's tab %s", rig.closed, restTab)
	}
}

// ---- the close hook ----

func TestOnAgentTabCloseDetachesAWorkersChunksAndForgetsItsBlocks(t *testing.T) {
	resetWorkerBlocks(t)
	var detached []string
	swap(t, &detachAgentEverywhere, func(_ context.Context, tabId string) error {
		detached = append(detached, tabId)
		return nil
	})
	swap(t, &readCloseTab, func(context.Context, string) (*waveobj.Tab, error) {
		return &waveobj.Tab{OID: restTab, BlockIds: []string{restBlock, "d0000000-extra"},
			Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}}, nil
	})
	workerBlocksAdd(restBlock)
	workerBlocksAdd("d0000000-extra")
	workerBlocksAdd("another-worker")

	onAgentTabClose(context.Background(), restTab)

	if !slices.Equal(detached, []string{restTab}) {
		t.Errorf("detached %v, want the worker's tab", detached)
	}
	if got := workerBlocksList(); !slices.Equal(got, []string{"another-worker"}) {
		t.Errorf("worker blocks %v, want only the other worker's", got)
	}
}

func TestOnAgentTabCloseLeavesAPlainTabAlone(t *testing.T) {
	resetWorkerBlocks(t)
	calls := 0
	swap(t, &detachAgentEverywhere, func(context.Context, string) error { calls++; return nil })
	swap(t, &readCloseTab, func(context.Context, string) (*waveobj.Tab, error) {
		return &waveobj.Tab{OID: restTab, BlockIds: []string{restBlock}, Meta: waveobj.MetaMapType{"session:agent": "claude"}}, nil
	})
	workerBlocksAdd("another-worker")
	onAgentTabClose(context.Background(), restTab)
	if calls != 0 || !slices.Equal(workerBlocksList(), []string{"another-worker"}) {
		t.Fatalf("a plain tab detached %d times and left the set %v", calls, workerBlocksList())
	}
}

// the hook runs before the delete and must never stop it: a failure is logged, the blocks are forgotten all the same
func TestOnAgentTabCloseSurvivesFailures(t *testing.T) {
	resetWorkerBlocks(t)
	swap(t, &detachAgentEverywhere, func(context.Context, string) error { return errors.New("effort store down") })
	swap(t, &readCloseTab, func(context.Context, string) (*waveobj.Tab, error) {
		return &waveobj.Tab{OID: restTab, BlockIds: []string{restBlock}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: agentsTabA}}, nil
	})
	workerBlocksAdd(restBlock)
	onAgentTabClose(context.Background(), restTab)
	if workerBlocksAny() {
		t.Errorf("the worker's block stayed in the set after a failed detach: %v", workerBlocksList())
	}

	swap(t, &readCloseTab, func(context.Context, string) (*waveobj.Tab, error) { return nil, errors.New("db locked") })
	onAgentTabClose(context.Background(), restTab) // no panic
	swap(t, &readCloseTab, func(context.Context, string) (*waveobj.Tab, error) { return nil, nil })
	onAgentTabClose(context.Background(), restTab) // a tab already gone: no panic
}

// the server's init wires the hook into DeleteTab
func TestAgentTabCloseHookIsSetAtInit(t *testing.T) {
	if wcore.AgentTabCloseHook == nil {
		t.Fatal("wcore.AgentTabCloseHook is not set: a closed worker's workrefs would stay on its chunks")
	}
}

// the whole path on a real store: the worker's tab deleted through wcore.DeleteTab frees its chunk's ref and its block
// in the set, and a plain agent's tab, which no `wsh agents start` made, keeps its ref
func TestOnAgentTabCloseThroughDeleteTabFreesAWorkersChunkRef(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	resetWorkerBlocks(t)
	workerTab, workerBlock := uuid.NewString(), uuid.NewString()
	plainTab, plainBlock := uuid.NewString(), uuid.NewString()
	ws := &waveobj.Workspace{OID: uuid.NewString(), TabIds: []string{workerTab, plainTab}}
	for _, obj := range []waveobj.WaveObj{
		ws,
		&waveobj.Tab{OID: workerTab, BlockIds: []string{workerBlock}, Meta: waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: plainTab}},
		&waveobj.Block{OID: workerBlock, ParentORef: "tab:" + workerTab, Meta: waveobj.MetaMapType{}},
		&waveobj.Tab{OID: plainTab, BlockIds: []string{plainBlock}, Meta: waveobj.MetaMapType{}},
		&waveobj.Block{OID: plainBlock, ParentORef: "tab:" + plainTab, Meta: waveobj.MetaMapType{}},
	} {
		if err := wstore.DBInsert(ctx, obj); err != nil {
			t.Fatalf("DBInsert: %v", err)
		}
	}
	e := &waveobj.Effort{Title: "t", Status: "active", Chunks: []waveobj.EffortChunk{{Label: "c1", Status: "pending"}}}
	if err := effortstore.Create(ctx, e); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{workerTab[:8], plainTab} { // the short form `wsh agents list` prints, and a full id
		err := effortstore.Update(ctx, e.OID, func(e *waveobj.Effort) error {
			return jarvis.ApplyEffortOps(e, []wshrpc.EffortOp{{Op: "attachWork", Chunk: "c1", Kind: "agent", ORef: "agent:" + id}}, "", 1)
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	workerBlocksAdd(workerBlock)

	if _, err := wcore.DeleteTab(ctx, ws.OID, workerTab, false); err != nil {
		t.Fatalf("closing the worker's tab: %v", err)
	}
	got, err := effortstore.Get(ctx, e.OID)
	if err != nil {
		t.Fatal(err)
	}
	var refs []string
	for _, w := range got.Chunks[0].WorkRefs {
		refs = append(refs, w.ORef)
	}
	if want := []string{"agent:" + plainTab}; !slices.Equal(refs, want) {
		t.Errorf("chunk refs %v, want %v: the worker's freed, the plain agent's kept", refs, want)
	}
	if got.Chunks[0].Status != "pending" {
		t.Errorf("chunk status %q, want it kept: pending", got.Chunks[0].Status)
	}
	if workerBlocksAny() {
		t.Errorf("worker blocks %v after the close", workerBlocksList())
	}
	if tab, _ := wstore.DBGet[*waveobj.Tab](ctx, workerTab); tab != nil {
		t.Error("the worker's tab is still stored")
	}

	// closing the plain agent's tab frees nothing: it is no worker
	if _, err := wcore.DeleteTab(ctx, ws.OID, plainTab, false); err != nil {
		t.Fatalf("closing the plain tab: %v", err)
	}
	got, _ = effortstore.Get(ctx, e.OID)
	if len(got.Chunks[0].WorkRefs) != 1 {
		t.Errorf("the plain agent's ref was freed on its close: %+v", got.Chunks[0].WorkRefs)
	}
}
