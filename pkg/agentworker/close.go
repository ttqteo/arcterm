// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// CloseBlocker is the pure rule of `wsh agents close`: "" when the agent whose tab is callerTab may close the worker
// whose tab is tab, else the refusal the caller reads. workerParent is the worker's tab meta agent:parenttab, and state
// is its roster state (wshrpc.AgentsState_*). Whose worker it is comes first, so an agent learns nothing about another
// agent's worker but that it is not its own. A worker that is working, or stopped on a question or a permission, is not
// closed: the first has a turn to finish, the second has the person to answer.
func CloseBlocker(tab, workerParent, callerTab, state string) string {
	short := ShortTab(tab)
	if workerParent == "" || callerTab == "" || workerParent != callerTab {
		return fmt.Sprintf("tab %s is not a worker you started: wsh agents close closes only the workers you started with wsh agents start", short)
	}
	switch state {
	case wshrpc.AgentsState_Working:
		return fmt.Sprintf("worker %s is working: wait for its turn to end with wsh agents wait %s, then close it", short, short)
	case wshrpc.AgentsState_Asking:
		return fmt.Sprintf("worker %s has a question or a permission prompt open for the person: it closes once that is answered", short)
	}
	return ""
}

// CloseFacts is what DueClose reads of one worker's block: its meta, as unix ms, 0 when a key is not set, and whether
// its process runs.
type CloseFacts struct {
	Sleeping   int64 // agent:sleeping: when the worker was put to sleep
	NoticeTs   int64 // agent:noticets: when the last notice reached the parent
	TurnEnd    int64 // agent:turnend: when the worker's last finished turn ended
	NoticeOwed int64 // agent:noticeowed: when the parent handed it a turn that has not been told yet
	OrphanTs   int64 // agent:orphants: when its parent ended and its answer became an item for the person
	OrphanAck  int64 // agent:orphanack: when the person acknowledged that item, which cleared agent:orphants
	// ProcessRunning says the block's process runs. A wake the person made starts it again before the agent reports in
	// and clears agent:sleeping, so a running process is an awake worker whatever its meta still says.
	ProcessRunning bool
}

// DueClose says a worker's tab closes by itself now: it has slept for CloseAfter since its notice was delivered, and
// nothing has touched it since. Every part is read from the block:
//   - it is asleep (agent:sleeping), and its process is not running;
//   - a notice was delivered (agent:noticets), and the sleep began at or after it. The sleep counts, never the notice:
//     a worker the person woke at +55 minutes that went back to sleep with no turn closes an hour after its new sleep;
//   - no turn ended since the notice (agent:turnend not after it). A message, the composer's included, opens a turn
//     that publishes a turn end, so a worker the person typed into is theirs and never closes by this rule;
//   - nothing is owed (agent:noticeowed) and its parent has not ended (agent:orphants): an orphan's answer waits for
//     the person's Acknowledge.
//
// An orphan never gets a notice, so it has a rule of its own: the person's Acknowledge (agent:orphanack) stands in for
// the notice when it is the newer of the two. The orphan was put to sleep when it became one, before the Acknowledge,
// so it closes an hour after the later of its sleep and the Acknowledge, asleep, with no turn ended since the
// Acknowledge and nothing owed.
func DueClose(f CloseFacts, now time.Time) bool {
	switch {
	case f.Sleeping <= 0 || f.ProcessRunning:
		return false
	case f.NoticeOwed > 0 || f.OrphanTs > 0:
		return false
	}
	if f.OrphanAck > f.NoticeTs {
		if f.TurnEnd > f.OrphanAck {
			return false
		}
		return now.UnixMilli()-max(f.Sleeping, f.OrphanAck) >= CloseAfter.Milliseconds()
	}
	switch {
	case f.NoticeTs <= 0 || f.Sleeping < f.NoticeTs:
		return false
	case f.TurnEnd > f.NoticeTs:
		return false
	}
	return now.UnixMilli()-f.Sleeping >= CloseAfter.Milliseconds()
}

// ShortTab is a tab id as `wsh agents list` prints it: its first 8 characters, or all of tabId when it is shorter.
func ShortTab(tabId string) string {
	return tabId[:min(8, len(tabId))]
}
