// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The notice a worker's parent is told when the turn it gave ended (spec 2026-12-05-kael-sync-agent-workers-design).
// The run queue's loop calls notifyWorkerParents on every evaluation, as it calls notifyOrigins. A worker's parent marks
// a turn it hands over (agent:noticeowed: wsh agents start, and wsh agents send from the parent); publishEvent stamps
// the end of a finished turn (agent:turnend, wshserver_turnend.go); agentworker.DecideNotice says what to do about the
// two marks and the parent; this pass does it.

const (
	// workerHoldPrefix keys a worker's holds in the origin holds (originHeld), beside the runs'.
	workerHoldPrefix = "worker:"
	// workerOrphanLineMax bounds the first line of an orphan's answer that its attention item shows.
	workerOrphanLineMax = 200
)

// seams the tests script: what the pass reads and calls outside the roster, besides the origin ones it shares
// (deliverAgentMessage, originWake, originWakeEnabled) and the block meta reads and writes (readBlockMeta,
// updateBlockMeta)
var (
	// workerParentTabExists says the tab of a worker's parent is in the store: the roster leaves out a tab whose shell
	// is not running, so it cannot say a parent is gone.
	workerParentTabExists = func(ctx context.Context, tabId string) (bool, error) {
		tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
		if err != nil {
			return false, err
		}
		return tab != nil, nil
	}
	// workerAnswerLine is the first line of a worker's last answer, what `wsh agents read` shows, "" when there is none.
	workerAnswerLine = func(ctx context.Context, row *agentRow) string {
		tpath, err := agentTranscriptPath(ctx, row)
		if err != nil {
			log.Printf("agent workers: finding the transcript of worker %s: %v\n", row.Name, err)
			return ""
		}
		if tpath == "" {
			return ""
		}
		answer, _ := agentsessions.LastAnswer(tpath, row.Harness)
		return firstAnswerLine(answer)
	}
	// the person's Sleep: a compaction first when it pays off, else the sleep itself
	workerSleepAfterCompaction = sleepAfterCompaction
	workerSleep                = sleepAgent
	// settleWorker has the notice pass look at a worker on its next run, after the state that kept it waiting is
	// cleared: it pokes the run queue's loop, which would otherwise come round on its own tick.
	settleWorker = func(context.Context, string) { PokeRunQueue() }
)

// workerHoldKey is the key of a worker's block in the origin holds. A run's id is a uuid, so the two never meet.
func workerHoldKey(blockId string) string { return workerHoldPrefix + blockId }

// forgetWorkerAbsence resets the backoff of a worker whose parent's tab had no agent in the roster.
func forgetWorkerAbsence(key string) {
	originHeldMu.Lock()
	defer originHeldMu.Unlock()
	delete(originAbsences, key)
}

// shortTabId is the tab id as `wsh agents list` prints it: its first 8 characters.
func shortTabId(tabId string) string { return tabId[:min(8, len(tabId))] }

// firstAnswerLine is the first line of an answer that has any text, cut to workerOrphanLineMax characters.
func firstAnswerLine(answer string) string {
	for line := range strings.SplitSeq(answer, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if r := []rune(line); len(r) > workerOrphanLineMax {
			line = strings.TrimSpace(string(r[:workerOrphanLineMax-1])) + "…"
		}
		return line
	}
	return ""
}

// factsTabIsConductor says a tab the roster facts hold is an initiative's conductor (conductor.IsConductorTab on its
// meta). A tab the facts do not hold is not.
func factsTabIsConductor(facts *agentRosterFacts, tabId string) bool {
	for i := range facts.Tabs {
		if tab := facts.Tabs[i].Tab; tab != nil && tab.OID == tabId {
			_, ok := conductor.IsConductorTab(tab.Meta)
			return ok
		}
	}
	return false
}

// workerLabel is what the notice calls a worker: its title, else its name, on one line.
func workerLabel(row *agentRow) string {
	title := strings.TrimSpace(row.Title)
	if title == "" {
		title = row.Name
	}
	return originGoal(title)
}

// workerNoticeLine is what a worker's parent is told, given the worker's agent:turnend: that its turn ended, or, when the
// idle that stamped that end is the exit of its process (its latest status is a ProcessExit with that very Ts), that it
// stopped before the turn ended. A worker that finished its turn and exited after carries the Stop's earlier stamp, so
// its parent hears the turn ended.
func workerNoticeLine(row *agentRow, turnEnd int64) string {
	if row.status.Hook == baseds.AgentHook_ProcessExit && row.status.Ts == turnEnd {
		return agentworker.StoppedNoticeLine(row.TabId, workerLabel(row))
	}
	return agentworker.NoticeLine(row.TabId, workerLabel(row))
}

// markNoticeOwed records that the turn handed to a worker's block at sentAt (unix ms) owes its parent a notice.
func markNoticeOwed(ctx context.Context, blockId string, sentAt int64) error {
	return updateBlockMeta(ctx, blockId, waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: sentAt})
}

// ownWorkersWorking is whether a worker that tab started is working or asking.
func ownWorkersWorking(rows []agentRow, tabId string) bool {
	for i := range rows {
		if rows[i].ParentTab == tabId && (rows[i].State == wshrpc.AgentsState_Working || rows[i].State == wshrpc.AgentsState_Asking) {
			return true
		}
	}
	return false
}

// notifyWorkerParents tells each worker's parent, once, that the turn it gave the worker ended. A pass on a machine with
// no worker reads nothing. Otherwise it reads the roster once, and for each worker row whose block has a notice owed
// asks agentworker.DecideNotice: a worker still working, asking, reading a brainstorm check or running workers of its
// own, and a parent that is working, asking or asleep with wakeorigin off (a conductor parent is woken whatever the
// setting says), are waited on; a parent whose tab exists
// but has no roster row (a shell not running yet, an agent relaunching) is held with backoff as a run's origin is, and
// never orphans the worker; only a tab that no longer exists does. A parent told in this pass counts as working for the
// rest of it, so a second worker's notice waits for the next one rather than landing in the turn the first opened. An
// idle conductor whose context asks for it is compacted first (compactConductorFirst): its notice stays owed while the
// compaction is pending.
func notifyWorkerParents(ctx context.Context) {
	workerBlocksSeed(ctx)
	if !workerBlocksAny() {
		return
	}
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		log.Printf("agent workers: reading the agent roster to tell workers' parents: %v\n", err)
		return
	}
	rows := buildAgentRoster(facts)
	wakeOn := originWakeEnabled()
	told := map[string]bool{} // parent tab ids typed into or woken in this pass
	for i := range rows {
		if ctx.Err() != nil {
			return
		}
		row := &rows[i]
		if row.ParentTab == "" {
			continue
		}
		key := workerHoldKey(row.blockId)
		if originIsHeld(key) {
			continue
		}
		meta, err := readBlockMeta(ctx, row.blockId)
		if err != nil {
			log.Printf("agent workers: reading the marks of worker %s: %v\n", row.Name, err)
			continue
		}
		owed := metaMillis(meta, waveobj.MetaKey_AgentNoticeOwed)
		if owed <= 0 {
			continue
		}
		f := agentworker.NoticeFacts{
			WorkerState:       row.State,
			NoticeOwed:        owed,
			TurnEnd:           metaMillis(meta, waveobj.MetaKey_AgentTurnEnd),
			BrainstormReading: row.brainstormReading,
			OwnWorkersWorking: ownWorkersWorking(rows, row.TabId),
			WakeOrigin:        wakeOn,
		}
		parent := originRow(rows, row.ParentTab)
		if parent != nil {
			f.ParentTabExists, f.ParentInRoster, f.ParentState = true, true, parent.State
			// runs:wakeorigin never keeps a conductor asleep through its workers' notices
			f.WakeOrigin = f.WakeOrigin || factsTabIsConductor(facts, parent.TabId)
			if told[parent.TabId] {
				f.ParentState = wshrpc.AgentsState_Working
			}
		} else {
			exists, err := workerParentTabExists(ctx, row.ParentTab)
			if err != nil {
				// not a gone parent: its tab could not be read, so the worker is asked about again later
				log.Printf("agent workers: reading the tab of worker %s's parent: %v\n", row.Name, err)
				holdAbsentOrigin(key)
				continue
			}
			f.ParentTabExists = exists
		}
		now := originNow()
		switch agentworker.DecideNotice(f) {
		case agentworker.NoticeSend:
			// a conductor whose context has passed its threshold is compacted before any prompt it is sent: the notice
			// stays owed, and goes on a pass after the compaction has landed, as a run's outcome does. The row asked
			// about is the parent's, not the worker's. A sleeping conductor (NoticeWake) has no process to compact.
			if factsTabIsConductor(facts, parent.TabId) && compactConductorFirst(ctx, parent, false) {
				continue
			}
			deliverSystemMessage(parent.blockId, workerNoticeLine(row, f.TurnEnd))
			told[parent.TabId] = true
			finishNotice(ctx, row, key, now, waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: nil, waveobj.MetaKey_AgentNoticeTs: now.UnixMilli()})
		case agentworker.NoticeWake:
			if err := originWake(ctx, parent, workerNoticeLine(row, f.TurnEnd), false); err != nil {
				log.Printf("agent workers: waking %s to tell it worker %s is idle: %v\n", parent.Name, row.Name, err)
				holdOrigin(key, originWakeRetry)
				continue
			}
			told[parent.TabId] = true
			finishNotice(ctx, row, key, now, waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: nil, waveobj.MetaKey_AgentNoticeTs: now.UnixMilli()})
		case agentworker.NoticeOrphan:
			marks := waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: nil, waveobj.MetaKey_AgentOrphanTs: now.UnixMilli()}
			if line := workerAnswerLine(ctx, row); line != "" {
				marks[waveobj.MetaKey_AgentOrphanLine] = line
			}
			finishNotice(ctx, row, key, now, marks)
		case agentworker.NoticeWait:
			if parent == nil && f.ParentTabExists && waitsOnlyOnParent(f) {
				holdAbsentOrigin(key)
			}
		}
	}
}

// waitsOnlyOnParent is whether the worker's own side is done and only its parent's missing roster row holds the notice:
// the notice would go out if the parent were awake and idle.
func waitsOnlyOnParent(f agentworker.NoticeFacts) bool {
	f.ParentInRoster, f.ParentState = true, wshrpc.AgentsState_Idle
	return agentworker.DecideNotice(f) == agentworker.NoticeSend
}

// finishNotice records that the worker's notice (or its orphaning) is dealt with, and puts the worker to sleep at once.
// When the write fails the worker is held out of this process's later passes: the notice may already have been
// sent, and it is never sent twice.
func finishNotice(ctx context.Context, row *agentRow, key string, now time.Time, marks waveobj.MetaMapType) {
	if err := updateBlockMeta(ctx, row.blockId, marks); err != nil {
		log.Printf("agent workers: recording that worker %s's notice was dealt with: %v\n", row.Name, err)
		holdOrigin(key, originHoldForever)
		return
	}
	forgetWorkerAbsence(key)
	sleepWorkerAtOnce(ctx, row, now)
}

// sleepWorkerAtOnce puts a worker whose notice is dealt with to sleep as the person's Sleep does: compacted first when
// that pays off, and the sleep loop sleeps it once the summary lands; else asleep now. A refusal is logged and the
// worker stays up: the loop's 5-minute rule takes it later.
func sleepWorkerAtOnce(ctx context.Context, row *agentRow, now time.Time) {
	if row.State == wshrpc.AgentsState_Sleeping {
		return
	}
	if err := autoSleepRefusal(row); err != nil {
		log.Printf("agent workers: not sleeping worker %s after its notice: %v\n", row.Name, err)
		return
	}
	if rtn := workerSleepAfterCompaction(ctx, row, false, now); rtn != nil {
		if len(rtn.Background) > 0 {
			log.Printf("agent workers: worker %s stays up after its notice, background work still runs: %v\n", row.Name, rtn.Background)
		}
		return
	}
	rtn, err := workerSleep(ctx, row, false)
	switch {
	case err != nil:
		log.Printf("agent workers: sleeping worker %s after its notice: %v\n", row.Name, err)
	case len(rtn.Background) > 0:
		log.Printf("agent workers: worker %s stays up after its notice, background work still runs: %v\n", row.Name, rtn.Background)
	}
}

// The worker blocks: the agent block of every tab `wsh agents start` made, kept in memory so the notice and the hour
// close cost nothing on a machine with no worker. A start adds its block, the close hook removes it, and the passes
// seed the set with the workers an earlier wavesrv left open, until one seed succeeds.
var (
	workerBlocksMu sync.Mutex
	workerBlocks   = map[string]struct{}{}
	// workerBlocksSeedMu serializes the seed's scan; workerBlocksSeeded says one succeeded, after which no call scans
	// again. A scan that failed leaves it false, so the next call tries again.
	workerBlocksSeedMu sync.Mutex
	workerBlocksSeeded bool
	// workerBlocksLoadTabs reads every tab for the seed. A var so tests need no store.
	workerBlocksLoadTabs = func(ctx context.Context) ([]*waveobj.Tab, error) {
		return wstore.DBGetAllObjsByTypeShared[*waveobj.Tab](ctx, waveobj.OType_Tab)
	}
)

// workerBlocksAdd records blockId as a worker's block.
func workerBlocksAdd(blockId string) {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	workerBlocks[blockId] = struct{}{}
}

// workerBlocksRemove forgets blockId; one that was never recorded is no error.
func workerBlocksRemove(blockId string) {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	delete(workerBlocks, blockId)
}

// workerBlocksAny says the set holds a block: the cheap test a pass makes before it reads anything else.
func workerBlocksAny() bool {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	return len(workerBlocks) > 0
}

// workerBlocksHas says blockId is in the set: the test a report makes before it reads the block's meta.
func workerBlocksHas(blockId string) bool {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	_, ok := workerBlocks[blockId]
	return ok
}

// workerBlocksList is a copy of the set, in block id order.
func workerBlocksList() []string {
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	return slices.Sorted(maps.Keys(workerBlocks))
}

// workerBlocksSeed adds every block of every tab whose meta names a parent (agent:parenttab): the workers a wavesrv
// that has since stopped started. It is one scan of the tabs, made until one succeeds: a scan that fails is logged and
// leaves the set as it is, and the next call (the next pass, or the next idle report) scans again, so one failure
// never hides the workers an earlier wavesrv left open for the rest of the process. The workers started since this
// process began are added by their start either way.
func workerBlocksSeed(ctx context.Context) {
	workerBlocksSeedMu.Lock()
	defer workerBlocksSeedMu.Unlock()
	if workerBlocksSeeded {
		return
	}
	tabs, err := workerBlocksLoadTabs(ctx)
	if err != nil {
		log.Printf("agent workers: reading the tabs to find the workers an earlier run left open (tried again on the next pass): %v", err)
		return
	}
	workerBlocksMu.Lock()
	defer workerBlocksMu.Unlock()
	for _, tab := range tabs {
		if agentworker.ParentOf(tab.Meta) == "" {
			continue
		}
		for _, blockId := range tab.BlockIds {
			workerBlocks[blockId] = struct{}{}
		}
	}
	workerBlocksSeeded = true
}
