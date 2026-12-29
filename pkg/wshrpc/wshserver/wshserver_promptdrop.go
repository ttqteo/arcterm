// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	// turnStartWindow is how long a send watches for the turn it opened. Hooks that run before a prompt take about a
	// second, and longer on a loaded machine.
	turnStartWindow = 10 * time.Second
	turnStartPoll   = 200 * time.Millisecond
)

// AgentPromptDroppedCommand is the mod's word that its session refused a prompt the cockpit sent over the stream.
func (ws *WshServer) AgentPromptDroppedCommand(ctx context.Context, data wshrpc.CommandAgentPromptDroppedData) error {
	oref, err := waveobj.ParseORef(data.ORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		return fmt.Errorf("a dropped prompt needs a block oref, got %q", data.ORef)
	}
	log.Printf("agentctl: block %s refused a prompt (%d bytes): %s\n", oref.OID, len(data.Text), data.Reason)
	agentctl.NoteDrop(oref.OID, data.Text, data.Reason)
	return nil
}

// awaitTurnStart waits for the turn a prompt handed to an idle agent at sentAt opens: started once the agent reports
// work, refused with the session's reason when it would not take the prompt. Neither, after turnStartWindow, means
// nobody knows. A var so tests need no broker.
var awaitTurnStart = waitTurnStart

func waitTurnStart(ctx context.Context, blockId string, sentAt int64, refused <-chan string) (started bool, reason string) {
	deadline := time.After(turnStartWindow)
	tick := time.NewTicker(turnStartPoll)
	defer tick.Stop()
	for {
		select {
		case reason := <-refused:
			return false, reason
		case <-tick.C:
			st := orchestrate.LatestAgentStatus(blockId, "")
			if st.Ts >= sentAt && (st.State == baseds.AgentState_Working || st.State == baseds.AgentState_Asking) {
				return true, ""
			}
		case <-deadline:
			return false, ""
		case <-ctx.Done():
			return false, ""
		}
	}
}

// refusedText is a send's refusal by the target's session.
func refusedText(targetName, reason string) string {
	return fmt.Sprintf("agent %q did not take the message (%s). The person stopped it, so it takes nothing from another agent until they write to it themselves: ask them to, then send again", targetName, reason)
}

// typeIfRefused types a prompt the person themselves sent when the session refuses it from the mod: a stopped session
// waits for its person's input, and this is that. Call it before the delivery.
func typeIfRefused(blockId, text string) {
	refused, done := agentctl.WatchDrop(blockId, text)
	go func() {
		defer func() {
			panichandler.PanicHandler("typeIfRefused", recover())
		}()
		defer done()
		select {
		case <-refused:
			typeToAgent(blockId, text)
		case <-time.After(turnStartWindow):
		}
	}()
}

// typeToAgent types text into the agent's terminal and submits it. A var so tests need no controller.
var typeToAgent = orchestrate.TypeToSession
