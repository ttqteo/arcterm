// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

// A Claude turn whose Stop hook never reported left its agent working for good: on 2026-11-13 the hook ran 12.6 s on a
// machine out of RAM and Claude Code killed it at its 10 s timeout, so Chat said "Working…" for 15 minutes and held the
// next message as Queued. Claude Code still writes the turn's end into the transcript (a system turn_duration record,
// after its Stop hooks, a cancelled one included), so wavesrv reads it there: a Claude agent reading working with no
// report for turnEndQuiet gets its transcript's tail checked, and goes idle when the turn ended after its last report.
// Checks repeat every turnEndQuiet while it keeps reading working with no report.

// AgentHook_TranscriptTurnEnd is the Hook of the idle wavesrv reports for a turn its transcript says ended.
const AgentHook_TranscriptTurnEnd = "TranscriptTurnEnd"

// turnEndQuiet is how long an agent reads working with no report before its transcript is checked. Long against a
// Stop hook's 10 s timeout, short against a person looking at a "Working…" that is over.
var turnEndQuiet = 30 * time.Second

// turnEndTailBytes is how much of the transcript (readTranscriptEnd)'s end a check reads: a turn's end and anything after it fit easily.
const turnEndTailBytes = 256 * 1024

var turnEndWatch = struct {
	sync.Mutex
	timers map[string]*time.Timer
}{timers: map[string]*time.Timer{}}

// watchesTurnEnd says whether a published status is a Claude turn's working that its transcript can close: one a
// prompt or a tool reported (a compaction's working ends with no turn_duration), with the transcript it names.
func watchesTurnEnd(data baseds.AgentStatusData) bool {
	if data.State != baseds.AgentState_Working || data.Agent != "claude" || data.TranscriptPath == "" || data.Ts == 0 {
		return false
	}
	switch data.Hook {
	case baseds.AgentHook_UserPromptSubmit, baseds.AgentHook_PreToolUse, baseds.AgentHook_PostToolUse:
		return true
	}
	return false
}

// noteTurnEndWatch arms the turn-end check for a status just published, or drops it: every report of a scope replaces
// the check its last one armed, and only a watched working arms a new one.
func noteTurnEndWatch(ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State == "" {
		return
	}
	for _, scope := range ev.Scopes {
		armTurnEnd(scope, data.Ts, watchesTurnEnd(data))
	}
}

func armTurnEnd(scope string, ts int64, arm bool) {
	turnEndWatch.Lock()
	defer turnEndWatch.Unlock()
	if t := turnEndWatch.timers[scope]; t != nil {
		t.Stop()
		delete(turnEndWatch.timers, scope)
	}
	if arm {
		turnEndWatch.timers[scope] = time.AfterFunc(turnEndQuiet, func() { checkTurnEnd(scope, ts) })
	}
}

// checkTurnEnd idles the scope's agent when it still reads the working that armed the check (ts) and its transcript
// says the turn ended after it; otherwise, still working, it checks again later.
func checkTurnEnd(scope string, ts int64) {
	hist := wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1)
	if len(hist) == 0 {
		return
	}
	var last baseds.AgentStatusData
	if utilfn.ReUnmarshal(&last, hist[0].Data) != nil || last.Ts != ts || !watchesTurnEnd(last) {
		return
	}
	lines, err := readTranscriptEnd(last.TranscriptPath, turnEndTailBytes)
	if err != nil || !turnEndedAfter(lines, last.Ts) {
		armTurnEnd(scope, ts, true)
		return
	}
	log.Printf("agent status: %s read working after its turn ended, idled from its transcript\n", scope)
	publishEvent(context.Background(), wps.WaveEvent{
		Event:   wps.Event_AgentStatus,
		Scopes:  []string{scope},
		Persist: 1,
		Data:    turnEndIdle(last, time.Now().UnixMilli()),
	})
}

// A worker's parent is told when the turn it gave ended (wshserver_workernotice.go), and the current status cannot say
// the turn ended: a new or woken claude reports idle from SessionStart before its first prompt, a mid-turn
// auto-compaction reports a SessionStart idle too, pi re-reports idle on session_info_changed and message_end, and a later
// Notification idle replaces a Stop. So the end is stamped when the idle that ends it is published.

// endsWorkerTurn says cur is the idle that ends a turn, given the report prev it replaces: not a SessionStart (a start, a
// resume, a compaction) nor a compaction's idle from pi (AgentHook_Compaction: a typed /compact reports working, then
// idle), and the report before it was the agent's own (its session id or transcript is set: the
// working placeholder SpawnPlainAgent publishes at the start carries neither, and pi's session_start idle with no hook
// follows it) and was not idle. A working, a waiting and an asking all count as in a turn: one that ends after a denied
// permission goes waiting, then Stop. That covers claude's Stop, StopFailure and TranscriptTurnEnd and pi's
// agent_settled, and the idle a process exit publishes (AgentHook_ProcessExit) after a turn it cut off: the parent is
// told then that the worker stopped (workerNoticeLine), not that its turn ended. Pure.
func endsWorkerTurn(prev, cur baseds.AgentStatusData) bool {
	if cur.State != baseds.AgentState_Idle || cur.Hook == baseds.AgentHook_SessionStart || cur.Hook == baseds.AgentHook_Compaction {
		return false
	}
	if prev.State == "" || prev.State == baseds.AgentState_Idle {
		return false
	}
	return prev.SessionID != "" || prev.TranscriptPath != ""
}

// previousAgentStatus is the report ev's scope retains, which the publish of ev replaces: read it before publishing.
func previousAgentStatus(ev *wps.WaveEvent) (baseds.AgentStatusData, bool) {
	for _, scope := range ev.Scopes {
		for _, last := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var was baseds.AgentStatusData
			if utilfn.ReUnmarshal(&was, last.Data) == nil {
				return was, true
			}
		}
	}
	return baseds.AgentStatusData{}, false
}

// stampsTurnEnd says a worker block's turn ends are stamped: one a parent handed a turn (agent:noticeowed) or told of
// one (agent:noticets), and an orphan (agent:orphants) or one the person acknowledged (agent:orphanack), whose hour close
// must see a turn the person typed into it. Pure.
func stampsTurnEnd(meta waveobj.MetaMapType) bool {
	for _, key := range []string{waveobj.MetaKey_AgentNoticeOwed, waveobj.MetaKey_AgentNoticeTs, waveobj.MetaKey_AgentOrphanTs, waveobj.MetaKey_AgentOrphanAck} {
		if metaMillis(meta, key) > 0 {
			return true
		}
	}
	return false
}

// noteWorkerTurnEnd stamps agent:turnend on a worker's block with the Ts of the idle report that ends a turn (endsWorkerTurn).
// It is called by publishEvent for a report about to be published, which passed the stale and out-of-turn filters, so
// the scope's history still holds the previous one. Only a worker's block is written: a block in the set of worker
// blocks whose meta stampsTurnEnd accepts, the only workers that carry those marks. A machine with no
// worker, and a report that is no turn's end, read nothing. A failed write is logged: that turn's notice then waits for
// the next turn's end.
func noteWorkerTurnEnd(ctx context.Context, ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State != baseds.AgentState_Idle || data.Hook == baseds.AgentHook_SessionStart {
		return
	}
	// seeded here too: a report that comes before the first notice pass must not miss the worker an earlier run left open
	workerBlocksSeed(ctx)
	if !workerBlocksAny() {
		return
	}
	blockId := statusBlockId(ctx, data.ORef)
	if blockId == "" || !workerBlocksHas(blockId) {
		return
	}
	prev, ok := previousAgentStatus(ev)
	if !ok || !endsWorkerTurn(prev, data) {
		return
	}
	meta, err := readBlockMeta(ctx, blockId)
	if err != nil {
		log.Printf("agent workers: reading block %s to stamp the end of its turn: %v\n", blockId, err)
		return
	}
	if !stampsTurnEnd(meta) {
		return
	}
	if err := updateBlockMeta(ctx, blockId, waveobj.MetaMapType{waveobj.MetaKey_AgentTurnEnd: data.Ts}); err != nil {
		log.Printf("agent workers: stamping the end of block %s's turn: %v\n", blockId, err)
	}
}

// turnEndIdle is the idle a transcript's turn end stands in for: the working it ends, idled. Pure.
func turnEndIdle(working baseds.AgentStatusData, now int64) baseds.AgentStatusData {
	return baseds.AgentStatusData{
		ORef:           working.ORef,
		State:          baseds.AgentState_Idle,
		Agent:          working.Agent,
		Model:          working.Model,
		Cwd:            working.Cwd,
		SessionID:      working.SessionID,
		Provider:       working.Provider,
		Title:          working.Title,
		TranscriptPath: working.TranscriptPath,
		Ts:             now,
		Hook:           AgentHook_TranscriptTurnEnd,
	}
}

// Claude Code runs its Stop hook before the turn's last reply is always in the transcript: its session writer flushes
// on a 100 ms timer, the hook starts 30-190 ms after the reply's record, and on a loaded machine the flush lands after
// the hook's idle has been read. A pair then took the line the agent wrote before its last tool call ("Final residual +
// structure check:", pair e801794d 2026-11-26 11:03) for its answer. The turn_duration record comes after the Stop
// hooks, so once it is in the file the reply before it is too.

// stopFlushWait bounds how long after a Claude Stop a reader of its idle waits for the turn's end to reach the
// transcript: past a Stop hook's 10 s timeout, a turn end that never shows (a Stop hook that keeps the turn going) is
// not waited on. It counts from the Stop, so a reader that meets an old Stop (a council seat read at rest) never waits.
var stopFlushWait = 12 * time.Second

// stopFlushPoll is how often the transcript's tail is read while waiting.
var stopFlushPoll = 100 * time.Millisecond

// awaitStopFlush waits, for the idle of a Claude Stop hook, until the transcript shows the turn ended, so the turn's
// last reply is in it. Any other status returns at once (an idle_prompt, a compaction, the transcript's own turn end
// come after the turn's records are written). It reports whether the end was seen. Every reader of a Claude turn's
// reply at its Stop calls it first: the pair, a board forward, a council seat.
func awaitStopFlush(data baseds.AgentStatusData) bool {
	if data.Agent != "claude" || data.Hook != baseds.AgentHook_Stop || data.TranscriptPath == "" || data.Ts == 0 {
		return true
	}
	deadline := time.UnixMilli(data.Ts).Add(stopFlushWait)
	for {
		if lines, err := readTranscriptEnd(data.TranscriptPath, turnEndTailBytes); err == nil && turnEndedAfter(lines, data.Ts) {
			return true
		}
		if !time.Now().Before(deadline) {
			return false
		}
		time.Sleep(stopFlushPoll)
	}
}

// turnEndedAfter reports whether a Claude transcript's tail ends on a finished turn: its last prompt, message or system
// record is the turn_duration Claude Code writes when a turn ends, at sinceMs or later (an older one ended the turn
// before the working report). Pure.
func turnEndedAfter(lines []string, sinceMs int64) bool {
	for i := len(lines) - 1; i >= 0; i-- {
		var rec struct {
			Type      string `json:"type"`
			Subtype   string `json:"subtype"`
			Timestamp string `json:"timestamp"`
		}
		if json.Unmarshal([]byte(lines[i]), &rec) != nil {
			continue
		}
		switch rec.Type {
		case "user", "assistant":
			return false
		case "system":
			if rec.Subtype != "turn_duration" {
				return false
			}
			at, err := time.Parse(time.RFC3339Nano, rec.Timestamp)
			return err == nil && at.UnixMilli() >= sinceMs
		}
	}
	return false
}
