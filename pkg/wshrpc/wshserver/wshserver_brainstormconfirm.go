// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// A brainstorm's agent records the run it was told about in its brainstorm.json; until it does, the cockpit reads the
// builder check as waiting on the person. Run 08b690b9's notice went to the agent's mod stream and never reached its
// session, and nothing said so: the card asked for a review of a run that had landed. So a notice that went out is
// checked against the file, sent once more when the file still does not name the run, and recorded on the run when
// the second goes unrecorded too.

const (
	// brainstormConfirmWait is how long the agent has to record the run after each send: a turn that writes the file
	// takes well under a minute, and a sleeping agent's wake is part of the send.
	brainstormConfirmWait = 3 * time.Minute
	// brainstormConfirmPoll is how often the file is read meanwhile.
	brainstormConfirmPoll = 5 * time.Second
	// brainstormNotRecorded is the run event's error when the agent never wrote the run down.
	brainstormNotRecorded = "the agent did not record the run in its brainstorm.json, after the notice and one resend"
)

// seams the tests script
var (
	// confirmBrainstormRunFn starts the check after a notice went out, off the caller.
	confirmBrainstormRunFn = func(channelId, runId string, b wshrpc.RunQueueBrainstorm) {
		go confirmBrainstormRun(channelId, runId, b)
	}
	// brainstormConfirmSleep and brainstormConfirmNow are the check's clock.
	brainstormConfirmSleep = time.Sleep
	brainstormConfirmNow   = time.Now
	// brainstormRecordedRun reads the run a brainstorm.json records, "" when none.
	brainstormRecordedRun = brainstormRun
	// resendBrainstormRunLine sends the notice again.
	resendBrainstormRunLine = sendBrainstormRunLine
	// brainstormConfirmEvent writes the run event of a notice that never got recorded.
	brainstormConfirmEvent = appendRunEvent
)

// brainstormRunSettled waits up to brainstormConfirmWait for the file to settle the notice: it names runId, or a run
// of its own (another start, or the person's), which is not this check's to change. It reports false when the wait
// ran out with the file naming no run, and true with a reason when the file cannot be read (a brainstorm closed or
// moved): there is nothing left to put the run into.
func brainstormRunSettled(path, runId string) (bool, string) {
	deadline := brainstormConfirmNow().Add(brainstormConfirmWait)
	for {
		got, err := brainstormRecordedRun(path)
		if err != nil {
			return true, "reading it: " + err.Error()
		}
		if got == runId {
			return true, ""
		}
		if got != "" {
			return true, "it names run " + got
		}
		if !brainstormConfirmNow().Before(deadline) {
			return false, ""
		}
		brainstormConfirmSleep(brainstormConfirmPoll)
	}
}

// confirmBrainstormRun checks that the agent told of runId wrote it into b's brainstorm.json, sends the notice once
// more when it has not, and records the run event when the resend goes unrecorded or cannot be sent.
func confirmBrainstormRun(channelId, runId string, b wshrpc.RunQueueBrainstorm) {
	defer func() { panichandler.PanicHandler("brainstorm run confirm", recover()) }()
	if ok, why := brainstormRunSettled(b.Path, runId); ok {
		if why != "" {
			log.Printf("brainstorm run confirm: %s for run %s: %s; left alone", b.Path, runId, why)
		}
		return
	}
	log.Printf("brainstorm run confirm: tab %s has not recorded run %s in %v; sending the notice again", b.Tab, runId, brainstormConfirmWait)
	ctx, cancel := context.WithTimeout(context.Background(), brainstormNoticeTimeout)
	err := resendBrainstormRunLine(ctx, b, runId)
	cancel()
	msg := ""
	if err != nil {
		msg = "resending the notice: " + err.Error()
	} else if ok, why := brainstormRunSettled(b.Path, runId); ok {
		if why != "" {
			log.Printf("brainstorm run confirm: %s for run %s: %s; left alone", b.Path, runId, why)
		}
		return
	} else {
		msg = brainstormNotRecorded
	}
	log.Printf("brainstorm run confirm: tab %s, run %s: %s", b.Tab, runId, msg)
	brainstormConfirmEvent(context.Background(), channelId, runId, runEventKindBrainstormNoticeFailed, nil, map[string]any{"tab": b.Tab, "error": msg})
}
