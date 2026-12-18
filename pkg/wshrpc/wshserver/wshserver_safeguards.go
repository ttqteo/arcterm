// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// When Claude's safeguards stop a reply, Claude Code retries it on its own: it writes a "safeguards stopped the response
// above · continuing once with that noted" notice and a user nudge marked refusalRetry, and goes on, to a fallback model
// (a model_refusal_fallback record) if the retry is flagged too. The turn is in flight the whole time, and no tool call
// runs in it, so the one report that can read as a wait is a Notification: agent-hook maps one with no type to waiting,
// and a judge's worker row said "judge is asking you", Chat drew "Waiting on you in the terminal" and the header said
// asking while it worked (2026-11-27). A Notification wait whose transcript ends on such a record is the turn going on.
// Only the Notification: a PreToolUse (AskUserQuestion, the subagent gate) or a PermissionRequest can fire before its
// tool_use record reaches the file, so a real question could find the nudge last and be misread. For the same reason an
// open question or permission prompt is a real wait, whatever the transcript's last record: the retried reply's tool call
// raises the dialog before its tool_use record is written.

// safeguardsTailBytes is how much of the transcript's end the check reads. The request blobs Claude Code writes after the
// nudge measured p90 66 KB and about 1 MB at most.
const safeguardsTailBytes = 1 << 20

// safeguardsNotice is what every wording of Claude Code's retry notice holds.
const safeguardsNotice = "safeguards stopped the response above"

// safeguardsGoesOn reports whether the last record of a transcript (its lines, oldest first) is part of a safeguards
// auto-continue. Walking back, it skips records that are not user, assistant or system (requests, attachments, titles),
// user records marked isMeta that are not the nudge, and system informational records that are not the notice (plugins
// write those). The first record left decides: the nudge (a user record with refusalRetry), a model_refusal_fallback
// system record and the notice are true; anything else is false. Pure.
func safeguardsGoesOn(lines []string) bool {
	for i := len(lines) - 1; i >= 0; i-- {
		line := strings.TrimSpace(lines[i])
		if line == "" {
			continue
		}
		var rec struct {
			Type         string          `json:"type"`
			Subtype      string          `json:"subtype"`
			IsMeta       bool            `json:"isMeta"`
			RefusalRetry bool            `json:"refusalRetry"`
			Content      json.RawMessage `json:"content"`
		}
		if json.Unmarshal([]byte(line), &rec) != nil {
			continue
		}
		switch rec.Type {
		case "user":
			if rec.RefusalRetry {
				return true
			}
			if rec.IsMeta {
				continue
			}
			return false
		case "system":
			switch rec.Subtype {
			case "model_refusal_fallback":
				return true
			case "informational":
				if strings.Contains(string(rec.Content), safeguardsNotice) {
					return true
				}
				continue
			}
			return false
		case "assistant":
			return false
		}
	}
	return false
}

// safeguardsRetryAsWorking rewrites a Claude Notification wait (waiting or asking) to working when its transcript ends on
// a safeguards auto-continue: the turn is in flight, and the state says so. The report is rewritten, not dropped, and
// keeps its hook and the rest. A session with a question or permission prompt open, or a transcript that cannot be read,
// leaves the report as it is.
func safeguardsRetryAsWorking(ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.Agent != "claude" || data.Hook != baseds.AgentHook_Notification ||
		(data.State != baseds.AgentState_Waiting && data.State != baseds.AgentState_Asking) || data.TranscriptPath == "" {
		return
	}
	if data.ORef != "" && dialogOpen(data.ORef) {
		return
	}
	lines, err := readTranscriptEnd(data.TranscriptPath, safeguardsTailBytes)
	if err != nil || !safeguardsGoesOn(lines) {
		return
	}
	log.Printf("agent status: %s's Notification %s read working: its transcript ends on a safeguards retry\n", data.ORef, data.State)
	data.State = baseds.AgentState_Working
	ev.Data = data
}

// The retry can be flagged too. Claude Code then shows its "Session paused" menu (Switch to Opus 4.8, or edit the prompt
// and retry) when the person's settings ask each time, and writes nothing to the transcript until it is answered: the
// transcript still ends on the nudge, and the agent read working all the while it waited (2026-12-18, 14 minutes). Only
// the screen shows the menu, so the cockpit reads it there (safeguardpausewatch.ts) and says so through
// AgentScreenDialogCommand.

// screenDialogStatus is the waiting a Claude agent reads once the cockpit sees a dialog on its screen, from its retained
// status: only a Notification safeguardsRetryAsWorking rewrote to working, which no other report leaves behind. The
// waiting's hook is AgentHook_ScreenDialog, so the rewrite does not take it back to working, and a key that answers the
// menu reports working again as for any other wait (answeredStatus). Pure.
func screenDialogStatus(last baseds.AgentStatusData, title string, now int64) (baseds.AgentStatusData, bool) {
	if last.Agent != "claude" || last.State != baseds.AgentState_Working || last.Hook != baseds.AgentHook_Notification {
		return last, false
	}
	next := last
	next.State = baseds.AgentState_Waiting
	next.Hook = baseds.AgentHook_ScreenDialog
	next.Detail = title
	next.Usage = nil
	next.ToolKey = ""
	next.Ts = now
	return next, true
}

func (ws *WshServer) AgentScreenDialogCommand(ctx context.Context, data wshrpc.CommandAgentScreenDialogData) error {
	if data.ORef == "" {
		return fmt.Errorf("no oref")
	}
	for _, prev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, data.ORef, 1) {
		var last baseds.AgentStatusData
		if utilfn.ReUnmarshal(&last, prev.Data) != nil {
			continue
		}
		next, ok := screenDialogStatus(last, data.Title, time.Now().UnixMilli())
		if !ok {
			continue
		}
		log.Printf("agent status: %s reads waiting: the cockpit read %q on its screen over a safeguards retry\n", data.ORef, data.Title)
		publishEvent(ctx, wps.WaveEvent{
			Event:   wps.Event_AgentStatus,
			Scopes:  []string{data.ORef},
			Persist: 1,
			Data:    next,
		})
	}
	return nil
}
