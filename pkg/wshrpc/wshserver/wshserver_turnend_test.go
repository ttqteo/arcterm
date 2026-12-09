// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

func tsLine(typ, subtype string, at time.Time) string {
	if subtype != "" {
		return fmt.Sprintf(`{"type":%q,"subtype":%q,"timestamp":%q}`, typ, subtype, at.UTC().Format(time.RFC3339Nano))
	}
	return fmt.Sprintf(`{"type":%q,"timestamp":%q}`, typ, at.UTC().Format(time.RFC3339Nano))
}

func TestTurnEndedAfter(t *testing.T) {
	since := time.Date(2026, 11, 13, 5, 15, 44, 0, time.UTC)
	end := since.Add(3*time.Minute + 39*time.Second)
	// the 2026-11-13 tail: the turn's last message, the cancelled Stop hook, then the turn's end and bookkeeping
	ended := []string{
		tsLine("assistant", "", end.Add(-17*time.Second)),
		`{"type":"attachment","attachment":{"type":"hook_cancelled","hookEvent":"Stop","timedOut":true}}`,
		tsLine("system", "stop_hook_summary", end),
		tsLine("system", "turn_duration", end),
		`{"type":"file-history-snapshot"}`,
	}
	if !turnEndedAfter(ended, since.UnixMilli()) {
		t.Fatal("a tail ending on turn_duration after the working report is a finished turn")
	}
	if turnEndedAfter(ended, end.Add(time.Second).UnixMilli()) {
		t.Fatal("a turn_duration older than the working report ended an earlier turn")
	}
	next := append(append([]string{}, ended...), tsLine("user", "", end.Add(time.Second)))
	if turnEndedAfter(next, since.UnixMilli()) {
		t.Fatal("a prompt after the turn's end opened the next turn")
	}
	mid := []string{tsLine("user", "", since), tsLine("assistant", "", since.Add(time.Second))}
	if turnEndedAfter(mid, since.UnixMilli()) {
		t.Fatal("a turn with no turn_duration has not ended")
	}
	if turnEndedAfter(nil, 0) {
		t.Fatal("an empty tail has not ended")
	}
}

// a reader at rest (a council seat read before its turn, a board forward on a later report) can meet a Stop from long
// ago whose turn end never reached the transcript: the flush lands within ms of the Stop, so such a read is not held
func TestAwaitStopFlushWaitsOnlyNearItsStop(t *testing.T) {
	swap(t, &stopFlushPoll, time.Millisecond)
	path := filepath.Join(t.TempDir(), "session.jsonl")
	stop := time.Now().Add(-time.Hour)
	if err := os.WriteFile(path, []byte(tsLine("assistant", "", stop)+"\n"+tsLine("user", "", stop.Add(time.Minute))+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	old := baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "claude", Hook: baseds.AgentHook_Stop, TranscriptPath: path, Ts: stop.UnixMilli()}
	start := time.Now()
	if awaitStopFlush(old) {
		t.Fatal("a tail with no turn end after the Stop has not shown it")
	}
	if took := time.Since(start); took > time.Second {
		t.Fatalf("a Stop an hour old held its reader %s, want no wait", took)
	}
}

func TestWatchesTurnEnd(t *testing.T) {
	w := baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", TranscriptPath: "x", Ts: 1, Hook: baseds.AgentHook_PostToolUse}
	if !watchesTurnEnd(w) {
		t.Fatal("a Claude tool's working is watched")
	}
	for name, d := range map[string]baseds.AgentStatusData{
		"idle":       {State: baseds.AgentState_Idle, Agent: "claude", TranscriptPath: "x", Ts: 1, Hook: baseds.AgentHook_Stop},
		"pi":         {State: baseds.AgentState_Working, Agent: "pi", TranscriptPath: "x", Ts: 1, Hook: baseds.AgentHook_PostToolUse},
		"no path":    {State: baseds.AgentState_Working, Agent: "claude", Ts: 1, Hook: baseds.AgentHook_PostToolUse},
		"compaction": {State: baseds.AgentState_Working, Agent: "claude", TranscriptPath: "x", Ts: 1, Hook: "PreCompact"},
	} {
		if watchesTurnEnd(d) {
			t.Fatalf("%s must not be watched", name)
		}
	}
}

// the 2026-11-13 case end to end: a working whose turn ended with no Stop report goes idle from the transcript, and a
// later report in time drops the check
func TestTurnEndIdlesAWorkingWhoseStopNeverReported(t *testing.T) {
	old := turnEndQuiet
	turnEndQuiet = 30 * time.Millisecond
	defer func() { turnEndQuiet = old }()
	ctx := context.Background()

	path := filepath.Join(t.TempDir(), "session.jsonl")
	working := time.Now().Add(-time.Minute)
	tail := strings.Join([]string{
		tsLine("user", "", working),
		tsLine("assistant", "", working.Add(10*time.Second)),
		tsLine("system", "turn_duration", working.Add(20*time.Second)),
	}, "\n") + "\n"
	if err := os.WriteFile(path, []byte(tail), 0o644); err != nil {
		t.Fatal(err)
	}
	oref := blockORef(uuid.NewString())
	publishEvent(ctx, wps.WaveEvent{
		Event:   wps.Event_AgentStatus,
		Scopes:  []string{oref},
		Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Working, Agent: "claude", TranscriptPath: path,
			Ts: working.UnixMilli(), Hook: baseds.AgentHook_UserPromptSubmit, Title: "multi-screen"},
	})
	last := waitStatus(t, oref, func(d baseds.AgentStatusData) bool { return d.State == baseds.AgentState_Idle })
	if last.Hook != AgentHook_TranscriptTurnEnd || last.Title != "multi-screen" || last.TranscriptPath != path {
		t.Fatalf("idle from the transcript: got %+v", last)
	}

	// a turn still running is left working, and a report before the check replaces it
	busy := blockORef(uuid.NewString())
	if err := os.WriteFile(path, []byte(tail+tsLine("user", "", time.Now())+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	publishEvent(ctx, wps.WaveEvent{
		Event:   wps.Event_AgentStatus,
		Scopes:  []string{busy},
		Persist: 1,
		Data: baseds.AgentStatusData{ORef: busy, State: baseds.AgentState_Working, Agent: "claude", TranscriptPath: path,
			Ts: time.Now().UnixMilli(), Hook: baseds.AgentHook_PostToolUse},
	})
	time.Sleep(150 * time.Millisecond)
	if got := lastStatus(busy); got.State != baseds.AgentState_Working {
		t.Fatalf("a turn still running must stay working, got %+v", got)
	}
	armTurnEnd(busy, 0, false)
}

func lastStatus(scope string) baseds.AgentStatusData {
	var d baseds.AgentStatusData
	if hist := wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1); len(hist) > 0 {
		_ = utilfn.ReUnmarshal(&d, hist[0].Data)
	}
	return d
}

func waitStatus(t *testing.T, scope string, ok func(baseds.AgentStatusData) bool) baseds.AgentStatusData {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if d := lastStatus(scope); ok(d) {
			return d
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("status of %s never matched; last %+v", scope, lastStatus(scope))
	return baseds.AgentStatusData{}
}

// turnEndWorld scripts the block meta noteWorkerTurnEnd reads and writes, and counts both.
type turnEndWorld struct {
	meta      map[string]waveobj.MetaMapType
	reads     int
	stamps    map[string]int64 // agent:turnend written, by block id
	writeErr  error
	writeSeen int
}

func newTurnEndWorld(t *testing.T) *turnEndWorld {
	t.Helper()
	resetWorkerBlocks(t)
	workerBlocksLoadTabs = func(context.Context) ([]*waveobj.Tab, error) { return nil, nil }
	w := &turnEndWorld{meta: map[string]waveobj.MetaMapType{}, stamps: map[string]int64{}}
	swap(t, &readBlockMeta, func(_ context.Context, blockId string) (waveobj.MetaMapType, error) {
		w.reads++
		return w.meta[blockId], nil
	})
	swap(t, &updateBlockMeta, func(_ context.Context, blockId string, update waveobj.MetaMapType) error {
		w.writeSeen++
		if w.writeErr != nil {
			return w.writeErr
		}
		if ts, ok := update[waveobj.MetaKey_AgentTurnEnd].(int64); ok {
			w.stamps[blockId] = ts
		}
		return nil
	})
	return w
}

func TestNoteWorkerTurnEnd(t *testing.T) {
	const stopTs = 5000
	claudeWorking := baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl",
		Hook: baseds.AgentHook_UserPromptSubmit, Ts: 100}
	piWorking := baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "pi", SessionID: "p1", TranscriptPath: "/t/p1.jsonl", Ts: 100}
	// what SpawnPlainAgent publishes at the start: no session, no transcript, no hook
	placeholder := baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", Ts: 50}
	idle := func(agent, hook string) baseds.AgentStatusData {
		return baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: agent, SessionID: "s1", TranscriptPath: "/t/s1.jsonl", Hook: hook, Ts: stopTs}
	}
	marked := waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(10)}
	cases := []struct {
		name string
		prev *baseds.AgentStatusData // nil: the scope has no history
		cur  baseds.AgentStatusData
		meta waveobj.MetaMapType
		want int64 // the stamp, 0 for none
	}{
		{"a claude Stop after working", &claudeWorking, idle("claude", baseds.AgentHook_Stop), marked, stopTs},
		{"a claude StopFailure after working", &claudeWorking, idle("claude", baseds.AgentHook_StopFailure), marked, stopTs},
		{"the transcript's turn end after working", &claudeWorking, idle("claude", AgentHook_TranscriptTurnEnd), marked, stopTs},
		{"a pi idle after working has no hook", &piWorking, idle("pi", ""), marked, stopTs},
		{"a claude waiting, then its Stop: a turn that ended after a denied permission",
			&baseds.AgentStatusData{State: baseds.AgentState_Waiting, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl", Hook: baseds.AgentHook_Notification, Ts: 100},
			idle("claude", baseds.AgentHook_Stop), marked, stopTs},
		{"a claude asking, then its Stop",
			&baseds.AgentStatusData{State: baseds.AgentState_Asking, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl", Ts: 100},
			idle("claude", baseds.AgentHook_Stop), marked, stopTs},
		{"a worker whose notice was delivered (noticets only) still stamps", &claudeWorking, idle("claude", baseds.AgentHook_Stop),
			waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeTs: int64(10)}, stopTs},
		// an orphan's hour close must see a turn the person typed into it, before and after the Acknowledge
		{"an orphan stamps", &claudeWorking, idle("claude", baseds.AgentHook_Stop),
			waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(10)}, stopTs},
		{"an acknowledged orphan stamps", &claudeWorking, idle("claude", baseds.AgentHook_Stop),
			waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanAck: int64(10)}, stopTs},
		// a worker killed mid-turn: the exit's idle is the end its parent hears of (as a stop, workerNoticeLine)
		{"a process exit mid-turn", &piWorking, idle("pi", baseds.AgentHook_ProcessExit), marked, stopTs},

		{"a SessionStart startup idle, no report before it", nil, idle("claude", baseds.AgentHook_SessionStart), marked, 0},
		{"a SessionStart resume idle after a working", &claudeWorking, idle("claude", baseds.AgentHook_SessionStart), marked, 0},
		{"a SessionStart idle from a mid-turn compaction", &claudeWorking, idle("claude", baseds.AgentHook_SessionStart), marked, 0},
		// a typed /compact in pi reports working, then idle, both marked as the compaction's: no turn ended
		{"a pi compaction's idle after its working",
			&baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "pi", SessionID: "p1", TranscriptPath: "/t/p1.jsonl", Hook: baseds.AgentHook_Compaction, Ts: 100},
			idle("pi", baseds.AgentHook_Compaction), marked, 0},
		{"a process exit after the turn's own idle", &baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "pi", SessionID: "p1", Ts: 100},
			idle("pi", baseds.AgentHook_ProcessExit), marked, 0},
		{"the working placeholder, then pi's session_start idle (no hook)", &placeholder, idle("pi", ""), marked, 0},
		{"the working placeholder, then a claude SessionStart", &placeholder, idle("claude", baseds.AgentHook_SessionStart), marked, 0},
		{"no report before an idle", nil, idle("pi", ""), marked, 0},
		{"a Notification idle replaces a Stop",
			&baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl", Hook: baseds.AgentHook_Stop, Ts: 100},
			idle("claude", baseds.AgentHook_Notification), marked, 0},
		{"pi re-reports idle after idle", &baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "pi", SessionID: "p1", Ts: 100}, idle("pi", ""), marked, 0},
		{"a working report is no turn's end", &claudeWorking,
			baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", SessionID: "s1", Hook: baseds.AgentHook_PostToolUse, Ts: stopTs}, marked, 0},
		{"a worker with neither mark: nothing owed, nothing delivered", &claudeWorking, idle("claude", baseds.AgentHook_Stop), waveobj.MetaMapType{}, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newTurnEndWorld(t)
			blockId := uuid.NewString()
			workerBlocksAdd(blockId)
			w.meta[blockId] = c.meta
			oref := blockORef(blockId)
			if c.prev != nil {
				prev := *c.prev
				prev.ORef = oref
				wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1, Data: prev})
			}
			cur := c.cur
			cur.ORef = oref
			noteWorkerTurnEnd(context.Background(), &wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1, Data: cur})
			if got := w.stamps[blockId]; got != c.want {
				t.Fatalf("agent:turnend = %d, want %d", got, c.want)
			}
			if c.want == 0 && w.writeSeen != 0 {
				t.Errorf("a report that ends no turn wrote %d times", w.writeSeen)
			}
		})
	}
}

func TestNoteWorkerTurnEndWritesOnlyAWorkersBlock(t *testing.T) {
	w := newTurnEndWorld(t)
	blockId := uuid.NewString()
	oref := blockORef(blockId)
	working := baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Working, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl", Ts: 100}
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1, Data: working})
	stop := wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Idle, Agent: "claude", SessionID: "s1", Hook: baseds.AgentHook_Stop, Ts: 5000}}

	// the set is empty: nothing is read, whatever the report
	noteWorkerTurnEnd(context.Background(), &stop)
	if w.reads != 0 || w.writeSeen != 0 {
		t.Fatalf("with no worker block a report read %d times and wrote %d", w.reads, w.writeSeen)
	}
	// a worker exists, but it is another block: still no meta read for this one
	workerBlocksAdd(uuid.NewString())
	noteWorkerTurnEnd(context.Background(), &stop)
	if w.reads != 0 || w.writeSeen != 0 {
		t.Fatalf("a block outside the worker set was read %d times and written %d", w.reads, w.writeSeen)
	}
	// a worker's own block with a notice owed
	workerBlocksAdd(blockId)
	w.meta[blockId] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(10)}
	noteWorkerTurnEnd(context.Background(), &stop)
	if w.reads != 1 || w.stamps[blockId] != 5000 {
		t.Fatalf("reads %d, stamp %d, want one meta read and the stamp", w.reads, w.stamps[blockId])
	}
}

func TestNoteWorkerTurnEndLogsAFailedWriteAndMovesOn(t *testing.T) {
	w := newTurnEndWorld(t)
	blockId := uuid.NewString()
	oref := blockORef(blockId)
	workerBlocksAdd(blockId)
	w.meta[blockId] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(10)}
	w.writeErr = errors.New("the store is down")
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Working, Agent: "claude", SessionID: "s1", Ts: 100}})
	noteWorkerTurnEnd(context.Background(), &wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Idle, Agent: "claude", SessionID: "s1", Hook: baseds.AgentHook_Stop, Ts: 5000}})
	if w.writeSeen != 1 || len(w.stamps) != 0 {
		t.Fatalf("writes %d, stamps %v, want one failed write and no stamp", w.writeSeen, w.stamps)
	}
}

// publishEvent stamps before it publishes the idle: a notice pass that sees the idle sees the stamp with it
func TestPublishEventStampsAWorkersTurnEndBeforeTheIdleIsPublished(t *testing.T) {
	w := newTurnEndWorld(t)
	blockId := uuid.NewString()
	oref := blockORef(blockId)
	workerBlocksAdd(blockId)
	w.meta[blockId] = waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(10)}
	ctx := context.Background()
	publishEvent(ctx, wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Working, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl",
			Hook: baseds.AgentHook_UserPromptSubmit, Ts: 100}})
	if len(w.stamps) != 0 {
		t.Fatalf("a working report stamped %v", w.stamps)
	}
	publishEvent(ctx, wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Idle, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl",
			Hook: baseds.AgentHook_Stop, Ts: 7000}})
	if w.stamps[blockId] != 7000 {
		t.Fatalf("stamps = %v, want agent:turnend 7000 written by publishEvent", w.stamps)
	}
	// the stamp is not repeated by the idle that follows the Stop a minute later
	publishEvent(ctx, wps.WaveEvent{Event: wps.Event_AgentStatus, Scopes: []string{oref}, Persist: 1,
		Data: baseds.AgentStatusData{ORef: oref, State: baseds.AgentState_Idle, Agent: "claude", SessionID: "s1", TranscriptPath: "/t/s1.jsonl",
			Hook: baseds.AgentHook_Notification, Ts: 67000}})
	if w.stamps[blockId] != 7000 || w.writeSeen != 1 {
		t.Fatalf("stamps = %v after %d writes, want the idle_prompt to leave the stamp alone", w.stamps, w.writeSeen)
	}
}
