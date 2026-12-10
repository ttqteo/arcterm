// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/sysmsg"
)

func TestAWakeNotesItsNudgeAndNotThePersonsMessageAlone(t *testing.T) {
	const nudge = "Your process crashed mid-turn: carry on where you left off."
	noteWakeNudge("blk-wake-1", nudge+"\n\nplease also run the tests", "please also run the tests")
	if !sysmsg.Is("blk-wake-1", nudge+"\n\nplease also run the tests") {
		t.Fatal("the wake's delivery, nudge first, is not known as arcterm's")
	}
	// an idle wake delivers the person's message alone: nothing is noted
	noteWakeNudge("blk-wake-2", "please run the tests again", "please run the tests again")
	if sysmsg.Is("blk-wake-2", "please run the tests again") {
		t.Fatal("the person's message a wake delivers alone reads as arcterm's")
	}
	// a wake with a nudge and no message notes the nudge
	noteWakeNudge("blk-wake-3", nudge, "")
	if !sysmsg.Is("blk-wake-3", nudge) {
		t.Fatal("a wake's nudge alone is not known as arcterm's")
	}
}

func TestASystemDeliveryIsNotedBeforeItGoes(t *testing.T) {
	prev := deliverAgentMessage
	t.Cleanup(func() { deliverAgentMessage = prev })
	var known bool
	deliverAgentMessage = func(blockId, text string) { known = sysmsg.Is(blockId, text) }
	deliverSystemMessage("blk-sys-1", "Run r-1 ended: done.")
	if !known {
		t.Fatal("the message was not noted by the time it was delivered")
	}
}
