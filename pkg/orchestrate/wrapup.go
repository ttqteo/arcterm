// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package orchestrate

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// LeadWrapUpGrace is how long a lead may sit at its prompt after taking the run-finished wake, with its run still open,
// before the engine reminds it to complete. Run 08b690b9's lead wrote its final report as a chat reply and never ran
// `wsh jarvis complete`, so the run read "Wrapping up" for nine hours with nothing to press.
const LeadWrapUpGrace = 10 * time.Minute

// wrapUpReminderHead opens the engine's reminder, so the flush that sends it keeps the run waiting on its completion.
const wrapUpReminderHead = "wake: the run finished and is still open"

// leadNoCompleteNote is the lead-wake-failed row of a lead that ignored the reminder too: the row's Relaunch lead is
// what the person presses.
const leadNoCompleteNote = "lead did not complete the run after the run-finished wake and a reminder"

func wrapUpReminder(idleMin int) string {
	return fmt.Sprintf("%s: you have sat at your prompt %d min since your last turn and the run is not completed. "+
		"A final report written only as a reply completes nothing. Wrap up as your rules say: write the report to a "+
		"file, then run `wsh jarvis complete --report <that file>` (or `wsh jarvis dag submit --round --plan <fix plan>` "+
		"if you meant to start a round).", wrapUpReminderHead, idleMin)
}

// wrapUpRunFn reads the run the reminder is about. A var so tests need no store.
var wrapUpRunFn = func(ctx context.Context, channelId, runId string) (*waveobj.Run, error) {
	return wstore.GetRun(ctx, channelId, runId)
}

// noteWrapUpSent keeps the wrap-up clock in step with what the lead was just sent: a run-finished wake starts it over,
// the reminder keeps it, and any other wake (a round's task events) means the run is working again.
func (rw *runWake) noteWrapUpSent(text string) {
	switch {
	case strings.Contains(text, runFinishedWake):
		rw.awaitingComplete, rw.wrapIdleSince, rw.wrapNudged, rw.wrapGaveUp = true, 0, false, false
	case strings.HasPrefix(text, wrapUpReminderHead):
	default:
		rw.awaitingComplete, rw.wrapIdleSince = false, 0
	}
}

// checkWrapUpLocked reminds a lead that took the run-finished wake and then sat at its prompt LeadWrapUpGrace with its
// run still open, once. A lead that sits as long again is handed to the person on the lead-wake-failed row. Every
// turn the lead works restarts the clock, and so do its own open question and a pause.
func (w *waker) checkWrapUpLocked(ctx context.Context, runId string, rw *runWake, now int64) {
	if !rw.awaitingComplete || rw.wrapGaveUp || rw.sentAt != 0 || rw.dead || rw.launching || rw.hangStopping ||
		len(rw.lines) > 0 {
		return
	}
	run, err := wrapUpRunFn(ctx, rw.channelId, runId)
	if err != nil || run == nil {
		return
	}
	if runTerminal(run.Status) {
		rw.awaitingComplete, rw.wrapIdleSince = false, 0
		return
	}
	if runUnderPause(ctx, run) {
		rw.wrapIdleSince = 0
		return
	}
	st := leadStateFn(ctx, rw.channelId, runId)
	if !st.Alive || !atPrompt(st.State) || leadAsking(st.BlockId) {
		rw.wrapIdleSince = 0
		return
	}
	if rw.wrapIdleSince == 0 {
		rw.wrapIdleSince = now
		return
	}
	idle := now - rw.wrapIdleSince
	if idle < LeadWrapUpGrace.Milliseconds() {
		return
	}
	rw.wrapIdleSince = 0
	if !rw.wrapNudged {
		rw.wrapNudged = true
		text := wrapUpReminder(int(idle / 60_000))
		rw.blockId, rw.tabId = st.BlockId, st.TabId
		log.Printf("wake: run %s's lead sat %d min at its prompt without completing the finished run; reminding it", runId, idle/60_000)
		sendWakeFn(st.BlockId, text)
		rw.sentAt, rw.sent, rw.retried = now, text, false
		appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadWoken, nil, map[string]any{"text": text})
		return
	}
	rw.wrapGaveUp = true
	log.Printf("wake: run %s's lead did not complete the finished run after a reminder; handed to the person", runId)
	appendRunEvent(ctx, rw.channelId, runId, waveobj.RunEventKindLeadWakeFailed, nil, map[string]any{"reason": leadNoCompleteNote, "lines": []string{}})
}
