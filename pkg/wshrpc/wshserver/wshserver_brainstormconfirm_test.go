// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// confirmWorld scripts the brainstorm.json the check reads, its clock, the resend and the run events it writes.
type confirmWorld struct {
	now     time.Time
	run     string // what the file records
	readErr error
	// recordAt, when set, is when the agent writes runId into the file
	recordAt  time.Time
	recordRun string
	resends   int
	resendErr error
	// onResend, when set, runs at the resend (the agent takes the second notice)
	onResend func()
	events   []map[string]any
}

func useConfirmWorld(t *testing.T) *confirmWorld {
	t.Helper()
	w := &confirmWorld{now: time.Unix(1_800_000_000, 0)}
	swap(t, &brainstormConfirmNow, func() time.Time { return w.now })
	swap(t, &brainstormConfirmSleep, func(d time.Duration) { w.now = w.now.Add(d) })
	swap(t, &brainstormRecordedRun, func(string) (string, error) {
		if w.readErr != nil {
			return "", w.readErr
		}
		if !w.recordAt.IsZero() && !w.now.Before(w.recordAt) {
			return w.recordRun, nil
		}
		return w.run, nil
	})
	swap(t, &resendBrainstormRunLine, func(context.Context, wshrpc.RunQueueBrainstorm, string) error {
		w.resends++
		if w.onResend != nil {
			w.onResend()
		}
		return w.resendErr
	})
	swap(t, &brainstormConfirmEvent, func(_ context.Context, _, _, kind string, _ *int, detail any) {
		row := map[string]any{"kind": kind}
		for k, v := range detail.(map[string]any) {
			row[k] = v
		}
		w.events = append(w.events, row)
	})
	return w
}

var confirmBrainstorm = wshrpc.RunQueueBrainstorm{Tab: "tab-b", Path: "/p/.superpowers/brainstorm/x/brainstorm.json"}

func TestBrainstormConfirmRecordedRunNeedsNothingMore(t *testing.T) {
	w := useConfirmWorld(t)
	w.recordAt, w.recordRun = w.now.Add(20*time.Second), "run-1"
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if w.resends != 0 || len(w.events) != 0 {
		t.Fatalf("an agent that records the run gets no resend and no event, got %d resends, events %+v", w.resends, w.events)
	}
}

// run 08b690b9: the notice was handed to the mod's stream and never reached the session
func TestBrainstormConfirmResendsANoticeTheAgentNeverRecorded(t *testing.T) {
	w := useConfirmWorld(t)
	w.onResend = func() { w.recordAt, w.recordRun = w.now.Add(10*time.Second), "run-1" }
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if w.resends != 1 {
		t.Fatalf("a notice left unrecorded past the wait is sent once more, got %d resends", w.resends)
	}
	if len(w.events) != 0 {
		t.Fatalf("a resend the agent records leaves no event, got %+v", w.events)
	}
}

func TestBrainstormConfirmRecordsTheRunWhenTheResendGoesUnrecordedToo(t *testing.T) {
	w := useConfirmWorld(t)
	start := w.now
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if w.resends != 1 {
		t.Fatalf("one resend, got %d", w.resends)
	}
	if len(w.events) != 1 || w.events[0]["kind"] != runEventKindBrainstormNoticeFailed || w.events[0]["error"] != brainstormNotRecorded {
		t.Fatalf("an unrecorded resend writes one brainstorm-notice-failed event, got %+v", w.events)
	}
	if got := w.now.Sub(start); got < 2*brainstormConfirmWait || got > 2*brainstormConfirmWait+brainstormConfirmPoll {
		t.Fatalf("the check waits the full wait after each send, waited %v", got)
	}
}

func TestBrainstormConfirmRecordsAResendThatCannotGoOut(t *testing.T) {
	w := useConfirmWorld(t)
	w.resendErr = errors.New("agent \"b\" has a question open in its terminal")
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if len(w.events) != 1 || !strings.Contains(w.events[0]["error"].(string), "question open") {
		t.Fatalf("a resend that fails is recorded with its reason, got %+v", w.events)
	}
}

func TestBrainstormConfirmLeavesAFileNamingAnotherRunAlone(t *testing.T) {
	w := useConfirmWorld(t)
	w.run = "run-other"
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if w.resends != 0 || len(w.events) != 0 {
		t.Fatalf("a brainstorm that names another run is not this check's, got %d resends, events %+v", w.resends, w.events)
	}
}

func TestBrainstormConfirmGivesUpOnAFileItCannotRead(t *testing.T) {
	w := useConfirmWorld(t)
	w.readErr = errors.New("no such file")
	confirmBrainstormRun("ch", "run-1", confirmBrainstorm)
	if w.resends != 0 || len(w.events) != 0 {
		t.Fatalf("a brainstorm that is gone has nothing to record into, got %d resends, events %+v", w.resends, w.events)
	}
}
